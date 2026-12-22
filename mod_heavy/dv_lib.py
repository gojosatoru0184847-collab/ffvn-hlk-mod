#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Helpers for the heavy "Dinh Vi 7 Mau" (X-Ray) FFVN 1.131.3 builder.

Supports the two UnityFS layouts found in contentcache/Optional/android:
  - UnityFS v6, Unity 2018.4.11f1, flags 0x43, SerializedFile v17 (avatar/weapon/pet/UGC bundles)
  - UnityFS v8, Unity 2018.4.12f1 / 2022.3.47f1, flags 0x243, SerializedFile v22
Materials use the 2018.4 layout (uncompiled m_ShaderKeywords string, aligned strings).
"""
import sys, os, struct

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'mod_adr', 'lib'))
import adr_parse, ufs, ffmod          # noqa: E402

# ---------------------------------------------------------------------------
# UnityFS generic load / rebuild
# ---------------------------------------------------------------------------
def load_bundle(b):
    """Load a UnityFS bundle (v6 or v8). Returns (files, info)."""
    if isinstance(b, str):
        b = open(b, 'rb').read()
    assert b[:8] == b'UnityFS\0', 'not UnityFS'
    o = 8
    ver = struct.unpack_from('>I', b, o)[0]; o += 4
    e = b.index(b'\0', o); uv = b[o:e].decode(); o = e + 1
    e = b.index(b'\0', o); ur = b[o:e].decode(); o = e + 1
    size = struct.unpack_from('>q', b, o)[0]; o += 8
    cbi, ubi, flags = struct.unpack_from('>III', b, o); o += 12
    hdr_end = o
    if ver >= 7:
        o = (o + 15) & ~15
    bi_pos = len(b) - cbi if (flags & 0x80) else o
    raw = b[bi_pos:bi_pos + cbi]
    comp = flags & 0x3f
    if comp == 0:
        bi = raw
    elif comp in (2, 3):
        bi = ufs.lz4_decompress(raw, ubi)
    elif comp == 1:
        import lzma
        bi = lzma.decompress(raw)
    else:
        raise ValueError('unsupported blocksInfo compression %d' % comp)
    assert len(bi) == ubi, (len(bi), ubi)
    q = 16
    nb = struct.unpack_from('>i', bi, q)[0]; q += 4
    blocks = []
    for _ in range(nb):
        us, cs, fl = struct.unpack_from('>IIH', bi, q); q += 10
        blocks.append((us, cs, fl))
    nn = struct.unpack_from('>i', bi, q)[0]; q += 4
    nodes = []
    for _ in range(nn):
        off, sz, fl = struct.unpack_from('>qqI', bi, q); q += 20
        e = bi.index(b'\0', q); path = bi[q:e].decode('utf-8', 'replace'); q = e + 1
        nodes.append((off, sz, fl, path))
    p = bi_pos + cbi
    if flags & 0x200:
        p = (p + 15) & ~15
    data_start = p
    stream = bytearray()
    for us, cs, fl in blocks:
        rawb = b[p:p + cs]; p += cs
        ct = fl & 0x3f
        if ct == 0:
            dec = rawb
        elif ct in (2, 3):
            dec = ufs.lz4_decompress(rawb, us)
        else:
            raise ValueError('unsupported block compression %d' % ct)
        assert len(dec) == us, ('block size', len(dec), us)
        stream += dec
    files = [bytes(stream[off:off + sz]) for off, sz, fl, path in nodes]
    info = dict(ver=ver, uv=uv, ur=ur, size=size, cbi=cbi, ubi=ubi, flags=flags,
                hdr_end=hdr_end, bi_pos=bi_pos, bi_hash=bi[:16], blocks=blocks, nodes=nodes,
                data_start=data_start, data_end=p, raw=b)
    return files, info


def rebuild_bundle(info, files, chunk=131072, level=9, target_size=None, allow_raw_blocks=True):
    """Rebuild UnityFS from new node files (same node order). Returns (bundle, new_info).

    v8 (>=7): header | align16 | compressed blocksInfo | align16 | blocks
    v6:       header | compressed blocksInfo | blocks
    Header `size` = logical built size; if target_size is given the file is zero-padded to it.
    """
    raw = info['raw']; ver = info['ver']; flags = info['flags']
    # rebuild decompressed stream sequentially by nodes
    stream = bytearray(); nodes = []
    for (off, sz, fl, path), data in zip(info['nodes'], files):
        off_new = len(stream)
        stream += data
        nodes.append((off_new, len(data), fl, path))
    blocks = []; comps = []
    for pos in range(0, len(stream), chunk):
        part = bytes(stream[pos:pos + chunk])
        comp = ffmod.lz4_enc_hc(part, level)
        if allow_raw_blocks and len(comp) >= len(part):
            blocks.append((len(part), len(part), 0)); comps.append(part)
        else:
            blocks.append((len(part), len(comp), 3)); comps.append(comp)
    bi = bytearray(info['bi_hash'])
    bi += struct.pack('>i', len(blocks))
    for us, cs, fl in blocks:
        bi += struct.pack('>IIH', us, cs, fl)
    bi += struct.pack('>i', len(nodes))
    for off, sz, fl, path in nodes:
        bi += struct.pack('>qqI', off, sz, fl) + path.encode('utf-8') + b'\0'
    bi_comp_type = flags & 0x3f
    if bi_comp_type == 3:
        cbi_data = ffmod.lz4_enc_hc(bytes(bi), level)
    elif bi_comp_type == 2:
        cbi_data = ffmod.lz4_enc_hc(bytes(bi), level)
    elif bi_comp_type == 0:
        cbi_data = bytes(bi)
    else:
        raise ValueError('unsupported blocksInfo compression %d' % bi_comp_type)
    hdr = bytearray(raw[:info['hdr_end']])
    out = bytearray(hdr)
    if ver >= 7:
        out += b'\x00' * ((-len(out)) % 16)
    out += cbi_data
    if flags & 0x200:
        out += b'\x00' * ((-len(out)) % 16)
    data_start = len(out)
    out += b''.join(comps)
    logical = len(out)
    struct.pack_into('>q', out, 30, logical)
    struct.pack_into('>III', out, 38, len(cbi_data), len(bi), flags)
    if target_size is not None:
        assert logical <= target_size, ('bundle larger than target', logical, target_size)
        out += b'\x00' * (target_size - logical)
    new_info = dict(ver=ver, uv=info['uv'], ur=info['ur'], size=logical, cbi=len(cbi_data), ubi=len(bi),
                    flags=flags, hdr_end=info['hdr_end'], bi_pos=info['hdr_end'] if ver < 7 else (info['hdr_end'] + 15) & ~15,
                    bi_hash=info['bi_hash'], blocks=blocks, nodes=nodes, data_start=data_start,
                    data_end=logical, raw=bytes(out), logical=logical, target_size=target_size,
                    bi_size=len(bi), cbi_size=len(cbi_data))
    return bytes(out), new_info


# ---------------------------------------------------------------------------
# SerializedFile v17 (Unity 2018.4.11f1)
# ---------------------------------------------------------------------------
def parse_sf17(d):
    metaSize, fileSize, ver, dataOff = struct.unpack_from('>IIII', d, 0)
    assert ver == 17, ver
    assert d[16] == 0, 'big-endian SF17 not supported'
    c = ufs.Cur(d, 20)
    e = d.index(b'\0', c.p); uv = d[c.p:e].decode(); c.p = e + 1
    plat = c.i32(); ett = c.u8(); tc = c.i32()
    types = []
    for _ in range(tc):
        cid = c.i32(); stripped = c.u8(); sti = c.i16()
        script_id = c.raw(16) if cid == 114 else None
        oldhash = c.raw(16)
        nodes = []; sb = b''
        if ett:
            nn = c.i32(); ns = c.i32()
            nodes = [struct.unpack_from('<HBBIIiii', d, c.p + i * 24) for i in range(nn)]
            c.p += nn * 24
            sb = d[c.p:c.p + ns]; c.p += ns
        types.append(dict(cid=cid, stripped=stripped, sti=sti, script_id=script_id, hash=oldhash, nodes=nodes, sb=sb))
    oc = c.i32()
    objs = []
    for _ in range(oc):
        c.align(4)
        entry_pos = c.p
        pid = c.i64(); bs = c.u32(); bsz = c.u32(); tid = c.i32()
        objs.append(dict(pathID=pid, start=bs, size=bsz, typeID=tid, entry_pos=entry_pos, cid=types[tid]['cid']))
    sc = c.i32()
    scripts = []
    for _ in range(sc):
        a = c.i32(); c.align(4); b = c.i64(); scripts.append((a, b))
    ec = c.i32(); externals = []
    for _ in range(ec):
        e = d.index(b'\0', c.p); temp = d[c.p:e].decode(); c.p = e + 1
        guid = c.raw(16); etype = c.i32()
        e = d.index(b'\0', c.p); path = d[c.p:e].decode('utf-8', 'replace'); c.p = e + 1
        externals.append((temp, guid, etype, path))
    e = d.index(b'\0', c.p); userinfo = d[c.p:e].decode('utf-8', 'replace'); c.p = e + 1
    return dict(metaSize=metaSize, fileSize=fileSize, dataOff=dataOff, uv=uv, plat=plat, types=types, objects=objs,
                objtable_end=c.tell(), externals=externals, meta_end=c.p, userinfo=userinfo, scripts=scripts, ett=ett)


def rebuild_sf17(d, sf, replaced):
    """Replace object payloads (dict idx -> bytes), keep metadata, re-lay data 8-aligned."""
    data_off = sf['dataOff']
    n = len(sf['objects'])
    meta = bytearray(d[20:20 + sf['metaSize']])
    order = sorted(range(n), key=lambda i: sf['objects'][i]['start'])
    data = bytearray()
    for i in order:
        o = sf['objects'][i]
        data += b'\x00' * ((-len(data)) % 8)
        start = len(data)
        ob = replaced.get(i)
        if ob is None:
            ob = d[data_off + o['start']:data_off + o['start'] + o['size']]
        data += ob
        ep = o['entry_pos'] - 20
        struct.pack_into('<I', meta, ep + 8, start)
        struct.pack_into('<I', meta, ep + 12, len(ob))
    new_data_off = (20 + len(meta) + 15) & ~15
    hdr = bytearray(d[:20])
    new_file_size = new_data_off + len(data)
    struct.pack_into('>I', hdr, 0, len(meta))
    struct.pack_into('>I', hdr, 4, new_file_size)
    struct.pack_into('>I', hdr, 12, new_data_off)
    out = bytes(hdr) + bytes(meta) + b'\x00' * (new_data_off - 20 - len(meta)) + bytes(data)
    return out, new_file_size, new_data_off


def sf17_obj(d, sf, i):
    o = sf['objects'][i]
    return d[sf['dataOff'] + o['start']:sf['dataOff'] + o['start'] + o['size']]


# ---------------------------------------------------------------------------
# Material (Unity 2018.4 layout: v17 and v22 share this payload layout)
# ---------------------------------------------------------------------------
def _astr_al(c):
    n = c.i32()
    s = bytes(c.d[c.p:c.p + n]).decode('utf-8', 'replace'); c.p += n
    c.align(4)
    return s


def _astr_raw(c):
    n = c.i32()
    s = bytes(c.d[c.p:c.p + n]).decode('utf-8', 'replace'); c.p += n
    return s


def parse_mat17(bb):
    c = ufs.Cur(bb); m = {}
    m['name'] = _astr_al(c)
    m['shader'] = (c.i32(), c.i64())
    m['keywords'] = _astr_al(c)
    m['lightmapFlags'] = c.u32()
    m['enableInstancing'] = bool(c.u8()); m['doubleSidedGI'] = bool(c.u8()); c.align(4)
    m['customRenderQueue'] = c.i32()
    m['stringTagMap'] = [(_astr_al(c), _astr_al(c)) for _ in range(c.i32())]
    m['disabledPasses'] = [_astr_al(c) for _ in range(c.i32())]
    def texenv():
        return dict(tex=(c.i32(), c.i64()), scale=(c.f32(), c.f32()), offset=(c.f32(), c.f32()))
    m['texEnvs'] = [(_astr_al(c), texenv()) for _ in range(c.i32())]
    m['floats'] = [(_astr_al(c), c.f32()) for _ in range(c.i32())]
    m['colors'] = [(_astr_al(c), (c.f32(), c.f32(), c.f32(), c.f32())) for _ in range(c.i32())]
    assert c.tell() == len(bb), ('mat17 trailing', c.tell(), len(bb))
    return m


def mat_bytes17(m):
    out = bytearray()
    def al():
        while len(out) % 4:
            out.append(0)
    def astr(s):
        b = s.encode('utf-8'); out.extend(struct.pack('<i', len(b))); out.extend(b); al()
    astr(m['name']); out.extend(struct.pack('<iq', *m['shader'])); astr(m['keywords'])
    out.extend(struct.pack('<I', m['lightmapFlags']))
    out.extend(bytes([1 if m['enableInstancing'] else 0, 1 if m['doubleSidedGI'] else 0])); al()
    out.extend(struct.pack('<i', m['customRenderQueue']))
    out.extend(struct.pack('<i', len(m['stringTagMap'])))
    for k, v in m['stringTagMap']:
        astr(k); astr(v)
    out.extend(struct.pack('<i', len(m['disabledPasses'])))
    for x in m['disabledPasses']:
        astr(x)
    out.extend(struct.pack('<i', len(m['texEnvs'])))
    for k, v in m['texEnvs']:
        astr(k); out.extend(struct.pack('<iq', *v['tex'])); out.extend(struct.pack('<4f', *v['scale'], *v['offset']))
    out.extend(struct.pack('<i', len(m['floats'])))
    for k, v in m['floats']:
        astr(k); out.extend(struct.pack('<f', v))
    out.extend(struct.pack('<i', len(m['colors'])))
    for k, v in m['colors']:
        astr(k); out.extend(struct.pack('<4f', *v))
    return bytes(out)


# ---------------------------------------------------------------------------
# v22 helpers (reuse mod_cc builder primitives)
# ---------------------------------------------------------------------------
def parse_ext22(d, sf):
    c = ufs.Cur(d, sf['objtable_end'])
    sc = c.i32(); scripts = []
    for _ in range(sc):
        a = c.i32(); c.align(4); b = c.i64(); scripts.append((a, b))
    ec = c.i32(); ex = []
    for _ in range(ec):
        e = d.index(b'\0', c.p); temp = d[c.p:e].decode(); c.p = e + 1
        guid = c.raw(16); et = c.i32()
        e = d.index(b'\0', c.p); path = d[c.p:e].decode('utf-8', 'replace'); c.p = e + 1
        ex.append(dict(temp=temp, guid=guid, etype=et, path=path))
    return ex


def cab_from_path(path):
    """Extract 32-hex CAB id (lower) from an external archive path."""
    if not path:
        return None
    for part in path.replace('\\', '/').split('/'):
        if part.lower().startswith('cab-') and len(part) >= 36:
            return part[4:36].lower()
    return None


def set_color(m, name, rgba):
    for i, (k, _) in enumerate(m['colors']):
        if k == name:
            m['colors'][i] = (name, tuple(float(x) for x in rgba)); return
    m['colors'].append((name, tuple(float(x) for x in rgba)))


def set_float(m, name, val):
    for i, (k, _) in enumerate(m['floats']):
        if k == name:
            m['floats'][i] = (name, float(val)); return
    m['floats'].append((name, float(val)))
