#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Minimal UnityFS + SerializedFile (v17, Unity 2018.4) Shader reader for FFVN study mods."""
import struct, io, sys, base64, hashlib

# ---------------- LZ4 block ----------------
def lz4_decompress(src, usize=None):
    src = bytes(src)
    out = bytearray()
    i = 0
    n = len(src)
    while i < n:
        token = src[i]; i += 1
        lit = token >> 4
        if lit == 15:
            while True:
                b = src[i]; i += 1; lit += b
                if b != 255: break
        if lit:
            out += src[i:i+lit]; i += lit
        if i >= n: break
        if i + 2 > n: raise ValueError('lz4 truncated offset')
        off = src[i] | (src[i+1] << 8); i += 2
        if off == 0: raise ValueError('lz4 bad offset 0 at %d' % i)
        ml = (token & 15) + 4
        if (token & 15) == 15:
            while True:
                b = src[i]; i += 1; ml += b
                if b != 255: break
        start = len(out) - off
        if start < 0: raise ValueError('lz4 offset before start at %d' % i)
        # overlapping copy
        for j in range(ml):
            out.append(out[start + j])
    if usize is not None and len(out) != usize:
        raise ValueError('lz4 size mismatch: got %d expected %d' % (len(out), usize))
    return bytes(out)

def lz4_literal(src):
    """Produce a valid LZ4 block consisting only of literal runs (no matches)."""
    src = bytes(src)
    out = bytearray()
    i = 0
    n = len(src)
    if n == 0:
        return bytes([0])
    while i < n:
        chunk = src[i:i+ (255*255 + 15)]
        i += len(chunk)
        ln = len(chunk)
        if ln < 15:
            out.append(ln << 4)
        else:
            out.append(0xF0)
            rem = ln - 15
            while rem >= 255:
                out.append(255); rem -= 255
            out.append(rem)
        out += chunk
    return bytes(out)

# ---------------- UnityFS ----------------
class Bundle:
    def __init__(self, data):
        self.data = bytes(data)
        self.hdr = {}
        self.blocks = []
        self.nodes = []
        self._parse()

    def _parse(self):
        b = self.data; o = 0
        def cstr():
            nonlocal o
            e = b.index(b'\0', o); s = b[o:e].decode('utf-8', 'replace'); o = e + 1; return s
        sig = cstr()
        if sig != 'UnityFS': raise ValueError('not UnityFS: %r' % sig)
        ver = struct.unpack_from('>I', b, o)[0]; o += 4
        uv = cstr(); ur = cstr()
        size = struct.unpack_from('>q', b, o)[0]; o += 8
        cbi, ubi, flags = struct.unpack_from('>III', b, o); o += 12
        self.hdr = dict(sig=sig, ver=ver, uv=uv, ur=ur, size=size, cbi=cbi, ubi=ubi, flags=flags, hdr_end=o)
        if ver >= 7:
            o = (o + 15) & ~15
        self.bi_pos = o
        if flags & 0x80:
            bi_pos = len(b) - cbi
        else:
            bi_pos = o
        comp = flags & 0x3F
        raw = b[bi_pos:bi_pos+cbi]
        if comp == 0:
            bi = raw
        elif comp == 1:
            import lzma
            bi = lzma.decompress(raw)  # likely raw lzma stream property issues; not needed for known bundles
        elif comp in (2, 3):
            bi = lz4_decompress(raw, ubi)
        else:
            raise ValueError('unsupported blocksInfo compression %d' % comp)
        q = 0
        bihash = bi[q:q+16]; q += 16
        nb = struct.unpack_from('>i', bi, q)[0]; q += 4
        blocks = []
        for i in range(nb):
            us, cs, fl = struct.unpack_from('>IIH', bi, q); q += 10
            blocks.append(dict(us=us, cs=cs, flags=fl))
        nn = struct.unpack_from('>i', bi, q)[0]; q += 4
        nodes = []
        for i in range(nn):
            off, sz, fl = struct.unpack_from('>qqI', bi, q); q += 20
            e = bi.index(b'\0', q); path = bi[q:e].decode('utf-8', 'replace'); q = e + 1
            nodes.append(dict(offset=off, size=sz, flags=fl, path=path))
        self.blocks = blocks; self.nodes = nodes
        after_bi = bi_pos + cbi
        if flags & 0x200:
            o = (after_bi + 15) & ~15
        else:
            o = after_bi
        # read blocks
        data = bytearray()
        p = o
        for i, blk in enumerate(blocks):
            ctype = blk['flags'] & 0x3F
            raw = b[p:p+blk['cs']]; p += blk['cs']
            if ctype == 0:
                dec = raw
            elif ctype in (2, 3):
                dec = lz4_decompress(raw, blk['us'])
            else:
                raise ValueError('unsupported block compression %d' % ctype)
            if len(dec) != blk['us']: raise ValueError('block size mismatch')
            data += dec
        self.blocks_data = bytes(data)
        self.data_start = o
        self.files = []
        for nd in nodes:
            self.files.append(self.blocks_data[nd['offset']:nd['offset']+nd['size']])
        # bounds check
        expect_end = self.data_start + sum(x['cs'] for x in blocks)
        self.data_end = expect_end
        self.need_padding = bool(flags & 0x200)
        self.bi_tail_pos = o

# ---------------- Cursor / SerializedFile ----------------
class Cur:
    def __init__(self, data, pos=0, base=0):
        self.d = data; self.p = pos; self.base = base
    def tell(self): return self.p - self.base
    def abs(self): return self.p
    def need(self, n):
        if self.p + n > len(self.d): raise ValueError('read past end at %d (+%d) len %d' % (self.tell(), n, len(self.d) - self.base))
    def u8(self): self.need(1); v = self.d[self.p]; self.p += 1; return v
    def s8(self): v = self.u8(); return v - 256 if v >= 128 else v
    def u16(self): self.need(2); v = struct.unpack_from('<H', self.d, self.p)[0]; self.p += 2; return v
    def i16(self): self.need(2); v = struct.unpack_from('<h', self.d, self.p)[0]; self.p += 2; return v
    def i32(self): self.need(4); v = struct.unpack_from('<i', self.d, self.p)[0]; self.p += 4; return v
    def u32(self): self.need(4); v = struct.unpack_from('<I', self.d, self.p)[0]; self.p += 4; return v
    def i64(self): self.need(8); v = struct.unpack_from('<q', self.d, self.p)[0]; self.p += 8; return v
    def f32(self): self.need(4); v = struct.unpack_from('<f', self.d, self.p)[0]; self.p += 4; return v
    def raw(self, n): self.need(n); v = self.d[self.p:self.p+n]; self.p += n; return v
    def align(self, a=4):
        t = self.tell()
        r = t % a
        if r: self.p += a - r
    def astr(self):
        n = self.i32()
        if n < 0 or n > 50000000: raise ValueError('bad string len %d at %d' % (n, self.tell()))
        s = bytes(self.d[self.p:self.p+n]).decode('utf-8', 'replace')
        self.p += n
        self.align(4)
        return s
    def u32arr(self): return [self.u32() for _ in range(self.i32())]
    def u16arr(self):
        n = self.i32(); v = list(struct.unpack_from('<%dH' % n, self.d, self.p)); self.p += 2*n; return v
    def u8arr(self):
        n = self.i32(); self.need(n); v = bytes(self.d[self.p:self.p+n]); self.p += n; return v
    def strarr(self): return [self.astr() for _ in range(self.i32())]
    def pptr(self): return (self.i32(), self.i64())

class SerFile:
    def __init__(self, data):
        self.data = bytes(data)
        self._parse()

    def _parse(self):
        d = self.data
        metaSize, fileSize, ver, dataOff = struct.unpack_from('>IIII', d, 0)
        endian = d[16]
        self.metaSize = metaSize; self.fileSize = fileSize; self.ver = ver; self.dataOff = dataOff; self.endian = endian
        if endian != 0: raise ValueError('big-endian metadata not implemented')
        c = Cur(d, 20)
        self.unityVersion = c.astr() if False else None
        # cstr
        e = d.index(b'\0', c.p); self.unityVersion = d[c.p:e].decode(); c.p = e + 1
        self.targetPlatform = c.i32()
        self.enableTypeTree = c.u8()
        tc = c.i32()
        self.types = []
        for _ in range(tc):
            cid = c.i32(); stripped = c.u8(); sti = c.i16(); oldhash = c.raw(16)
            if cid == 114: sid = c.raw(16)
            nn = c.i32(); sbs = c.i32(); nstart = c.p
            c.p = nstart + nn * 24
            sb = c.raw(sbs)
            self.types.append(dict(cid=cid, stripped=stripped, sti=sti, hash=oldhash, sb=sb, nn=nn))
        c.align(4)
        oc = c.i32()
        self.obj_table_pos = c.tell()
        self.objects = []
        for _ in range(oc):
            c.align(4)
            entry_pos = c.p
            pid = c.i64(); bs = c.u32(); bsz = c.u32(); tid = c.i32()
            self.objects.append(dict(pathID=pid, start=bs, size=bsz, typeID=tid, entry_pos=entry_pos, cid=self.types[tid]['cid']))
        sc = c.i32()
        self.scripts = []
        for _ in range(sc):
            a = c.i32(); c.align(4); b = c.i64(); self.scripts.append((a, b))
        ec = c.i32(); self.externals = []
        for _ in range(ec):
            # cstr temp
            e = d.index(b'\0', c.p); c.p = e + 1
            guid = c.raw(16); etype = c.i32()
            e = d.index(b'\0', c.p); path = d[c.p:e].decode('utf-8', 'replace'); c.p = e + 1
            self.externals.append((guid, etype, path))
        rc = c.i32()
        for _ in range(rc):
            # ref types — skip (should be 0 usually)
            raise ValueError('refTypes not implemented')
        e = d.index(b'\0', c.p); self.userInformation = d[c.p:e].decode('utf-8', 'replace'); c.p = e + 1
        self.meta_end = c.tell()

    def obj_bytes(self, o):
        s = self.dataOff + o['start']
        return self.data[s:s+o['size']]

# ---------------- Shader (Unity 2018.4) ----------------
class ShaderParser:
    def __init__(self, data, info=None):
        self.d = data; self.info = info or {}
        self.c = Cur(data)
        self.parse()

    def parse_floatval(self):
        v = self.c.f32(); s = self.c.astr(); return (v, s)

    def parse_tagmap(self):
        n = self.c.i32()
        return [(self.c.astr(), self.c.astr()) for _ in range(n)]

    def parse_vecparam(self):
        name = self.c.i32(); idx = self.c.i32(); arr = self.c.i32(); typ = self.c.s8(); dim = self.c.s8(); self.c.align()
        return (name, idx, arr, typ, dim)

    def parse_matparam(self):
        name = self.c.i32(); idx = self.c.i32(); arr = self.c.i32(); typ = self.c.s8(); rows = self.c.s8(); self.c.align()
        return (name, idx, arr, typ, rows)

    def parse_texparam(self):
        name = self.c.i32(); idx = self.c.i32(); samp = self.c.i32(); ms = self.c.u8(); dim = self.c.s8(); self.c.align()
        return (name, idx, samp, ms, dim)

    def parse_bufbind(self):
        return (self.c.i32(), self.c.i32())

    def parse_structparam(self):
        name = self.c.i32(); idx = self.c.i32(); arr = self.c.i32(); ssize = self.c.i32()
        vecs = [self.parse_vecparam() for _ in range(self.c.i32())]
        mats = [self.parse_matparam() for _ in range(self.c.i32())]
        return (name, idx, arr, ssize, vecs, mats)

    def parse_cbuffer(self):
        name = self.c.i32()
        mats = [self.parse_matparam() for _ in range(self.c.i32())]
        vecs = [self.parse_vecparam() for _ in range(self.c.i32())]
        structs = [self.parse_structparam() for _ in range(self.c.i32())]
        size = self.c.i32()
        return (name, mats, vecs, structs, size)

    def parse_params(self):
        vecs = [self.parse_vecparam() for _ in range(self.c.i32())]
        mats = [self.parse_matparam() for _ in range(self.c.i32())]
        texs = [self.parse_texparam() for _ in range(self.c.i32())]
        bufs = [self.parse_bufbind() for _ in range(self.c.i32())]
        cbs = [self.parse_cbuffer() for _ in range(self.c.i32())]
        cbb = [self.parse_bufbind() for _ in range(self.c.i32())]
        uavs = [(self.c.i32(), self.c.i32(), self.c.i32()) for _ in range(self.c.i32())]
        samplers = [(self.c.u32(), self.c.i32()) for _ in range(self.c.i32())]
        return dict(vec=vecs, mat=mats, tex=texs, buf=bufs, cb=cbs, cbb=cbb, uav=uavs, smp=samplers)

    def parse_subprogram(self):
        c = self.c
        sp = {}
        sp['blobIndex'] = c.u32()
        # channels
        ch = [(c.s8(), c.s8()) for _ in range(c.i32())]; c.align()
        sp['channels'] = ch; sp['sourceMap'] = c.u32()
        sp['keywords'] = c.u16arr(); c.align(4)
        sp['tier'] = c.s8(); sp['gpuType'] = c.s8(); c.align(4)
        sp['params'] = self.parse_params()
        sp['requirements'] = c.i32()
        return sp

    def parse_program(self):
        c = self.c
        subs = [self.parse_subprogram() for _ in range(c.i32())]
        return subs

    def parse_state(self):
        c = self.c
        st = {}
        st['name'] = c.astr()
        rt = []
        for i in range(8):
            row = [self.parse_floatval() for _ in range(7)]
            rt.append(row)
        st['rtBlend'] = rt
        st['rtSeparate'] = bool(c.u8()); c.align()
        st['zClip'] = self.parse_floatval()
        st['zTest'] = self.parse_floatval()
        st['zWrite'] = self.parse_floatval()
        st['culling'] = self.parse_floatval()
        st['offsetFactor'] = self.parse_floatval()
        st['offsetUnits'] = self.parse_floatval()
        st['alphaToMask'] = self.parse_floatval()
        st['stencilOp'] = [self.parse_floatval() for _ in range(4)]
        st['stencilOpFront'] = [self.parse_floatval() for _ in range(4)]
        st['stencilOpBack'] = [self.parse_floatval() for _ in range(4)]
        st['stencilReadMask'] = self.parse_floatval()
        st['stencilWriteMask'] = self.parse_floatval()
        st['stencilRef'] = self.parse_floatval()
        st['fogStart'] = self.parse_floatval()
        st['fogEnd'] = self.parse_floatval()
        st['fogDensity'] = self.parse_floatval()
        st['fogColor'] = ([self.parse_floatval() for _ in range(4)], c.astr())
        st['fogMode'] = c.i32()
        st['gpuProgramID'] = c.i32()
        st['tags'] = self.parse_tagmap()
        st['lod'] = c.i32()
        st['lighting'] = bool(c.u8()); c.align()
        return st

    def parse_pass(self):
        c = self.c
        p = {}
        n = c.i32(); p['nameIndices'] = [(c.astr(), c.i32()) for _ in range(n)]
        p['type'] = c.i32()
        p['state'] = self.parse_state()
        p['programMask'] = c.u32()
        p['prog'] = {}
        for nm in ['vp', 'fp', 'gp', 'hp', 'dp']:
            p['prog'][nm] = self.parse_program()
        p['hasInstancing'] = bool(c.u8()); p['hasProceduralInstancing'] = bool(c.u8()); c.align()
        p['useName'] = c.astr(); p['name'] = c.astr(); p['texName'] = c.astr()
        p['tags'] = self.parse_tagmap()
        return p

    def parse_shader(self):
        c = self.c
        sh = {}
        sh['name'] = c.astr()
        pf = {}
        # propInfo
        n = c.i32(); props = []
        for _ in range(n):
            nm = c.astr(); desc = c.astr(); attrs = c.strarr(); typ = c.i32(); flags = c.u32()
            defv = [c.f32() for _ in range(4)]
            dname = c.astr(); tdim = c.i32()
            props.append(dict(name=nm, desc=desc, attrs=attrs, type=typ, flags=flags, defv=defv, defName=dname, texDim=tdim))
        pf['props'] = props
        # subshaders
        nss = c.i32(); subshaders = []
        for _ in range(nss):
            np = c.i32(); passes = [self.parse_pass() for _ in range(np)]
            ss_tags = self.parse_tagmap(); ss_lod = c.i32()
            subshaders.append(dict(passes=passes, tags=ss_tags, lod=ss_lod))
        pf['subShaders'] = subshaders
        pf['name'] = c.astr(); pf['customEditor'] = c.astr(); pf['fallback'] = c.astr()
        nd = c.i32(); pf['dependencies'] = [(c.astr(), c.astr()) for _ in range(nd)]
        pf['disableNoSubshadersMessage'] = bool(c.u8()); c.align()
        sh['parsedForm'] = pf
        # platforms and blobs
        sh['platformsPos'] = c.tell()
        sh['platforms'] = c.u32arr()
        sh['offsetsPos'] = c.tell()
        sh['offsets'] = c.u32arr()
        sh['clenPos'] = c.tell()
        sh['compressedLengths'] = c.u32arr()
        sh['dlenPos'] = c.tell()
        sh['decompressedLengths'] = c.u32arr()
        sh['blobLenPos'] = c.tell()
        nblob = c.i32(); sh['blobSize'] = nblob
        sh['blobPos'] = c.tell()
        sh['compressedBlob'] = bytes(c.raw(nblob))
        c.align(4)
        sh['tailPos'] = c.tell()
        ndep = c.i32(); sh['shaderDeps'] = [c.pptr() for _ in range(ndep)]
        ntex = c.i32(); sh['nonModTextures'] = [(c.astr(), c.pptr()) for _ in range(ntex)]
        sh['isBaked'] = bool(c.u8()); c.align()
        sh['_end'] = c.tell()
        sh['_size'] = len(self.d)
        return sh

    def parse(self):
        self.shader = self.parse_shader()


def find_shader_objs(sf):
    return [o for o in sf.objects if o['cid'] == 48]

if __name__ == '__main__':
    path = sys.argv[1]
    data = open(path, 'rb').read()
    bun = Bundle(data)
    print('BUNDLE', bun.hdr, 'blocks', len(bun.blocks), 'nodes', [(n['path'], n['size']) for n in bun.nodes])
    for i, f in enumerate(bun.files):
        print('FILE', i, len(f), f[:8])
        sf = SerFile(f)
        print(' objects', len(sf.objects), 'types', [(t['cid'], t['nn']) for t in sf.types], 'meta_end', sf.meta_end, 'metaSize', sf.metaSize)
        for o in find_shader_objs(sf):
            try:
                sp = ShaderParser(sf.obj_bytes(o), o)
                s = sp.shader
                print('  SHADER', o['pathID'], repr(s['name']), 'size', o['size'], 'parsed', s['_end'], 'platforms', s['platforms'], 'offs', s['offsets'], 'clen', s['compressedLengths'], 'dlen', s['decompressedLengths'], 'blob', s['blobSize'], 'subs', sum(len(p['prog'][k]) for ss in s['parsedForm']['subShaders'] for p in ss['passes'] for k in p['prog']))
            except Exception as e:
                print('  SHADER ERROR', o['pathID'], 'size', o['size'], type(e).__name__, e)
                break
