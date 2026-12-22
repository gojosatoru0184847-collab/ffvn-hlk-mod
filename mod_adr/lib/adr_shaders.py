#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Extract shaders & GLSL from FFVN 1.135.1 ADR-format shader bundle (SerializedFile v22 + new ShaderProgram)."""
import struct, adr_parse, ufs22, ffmod

def load(path):
    d, info = adr_parse.load_adr_bundle(path)
    sf = adr_parse.parse_sf22(d)
    return d, sf

def parse_body23(dec, off, ln):
    end = off + ln
    q = off
    if ln == 0:
        return dict(off=off, len=0, empty=True)
    ver = struct.unpack_from('<i', dec, q)[0]; q += 4
    if ver != 202012090:
        raise ValueError('unexpected body version 0x%x' % ver)
    typ = struct.unpack_from('<i', dec, q)[0]; q += 4
    meta = struct.unpack_from('<4i', dec, q); q += 16
    nk = struct.unpack_from('<i', dec, q)[0]; q += 4
    kws = []
    for _ in range(nk):
        kl = struct.unpack_from('<i', dec, q)[0]; q += 4
        raw = dec[q:q+kl]; q += kl
        q += (-kl) % 4
        kws.append(raw.rstrip(b'\0').decode('utf8', 'replace'))
    if q == end and nk == 0:
        # stub program (vertex stage marker): no code payload
        return dict(off=off, len=ln, ver=ver, typ=typ, meta=meta, kws=kws, code=b'', trailer=b'', empty=True)
    cl = struct.unpack_from('<i', dec, q)[0]; q += 4
    code = dec[q:q+cl]; q += cl
    q += (-cl) % 4
    trailer = dec[q:q+8]; q += 8
    if q != end:
        raise ValueError('body end mismatch off=%#x len=%d parsed_end=%#x want=%#x nk=%d cl=%d' % (off, ln, q, end, nk, cl))
    return dict(off=off, len=ln, ver=ver, typ=typ, meta=meta, kws=kws, code=code, trailer=trailer, empty=False)

def parse_chunk23(dec):
    n = struct.unpack_from('<i', dec, 0)[0]
    ents = [struct.unpack_from('<III', dec, 4+12*i) for i in range(n)]
    bodies = []
    for i, (off, ln, x) in enumerate(ents):
        b = parse_body23(dec, off, ln); b['idx'] = i; b['x'] = x
        bodies.append(b)
    return dict(n=n, entries=ents, bodies=bodies)

def parse_bodies_from_blobs(decs):
    """decs: list of decompressed blobs for one platform.
    Single blob = header table + bodies. Multi blob = blob0 index triples (off,size,blobIdx) + concatenated bodies in blobs 1..n."""
    if len(decs) == 1:
        return parse_chunk23(decs[0])
    idx = decs[0]
    n = struct.unpack_from('<i', idx, 0)[0]
    if 4 + 12 * n != len(idx):
        raise ValueError('bad multi-blob index: n=%d len=%d' % (n, len(idx)))
    entries = [struct.unpack_from('<III', idx, 4 + 12*i) for i in range(n)]
    bodies = []
    for i, (off, ln, bi) in enumerate(entries):
        src = decs[bi]
        if off + ln > len(src):
            raise ValueError('blob %d slice %d+%d out of range %d' % (bi, off, ln, len(src)))
        b = parse_body23(src, off, ln); b['idx'] = i; b['x'] = bi; b['blob'] = bi
        bodies.append(b)
    return dict(n=n, entries=entries, bodies=bodies, multi=True)

def decode_shader(s):
    """Decode a ShaderParser22 dict into list of (blob_index_platform, decs, parsed_chunk)."""
    blob = s['compressedBlob']
    plat_chunks = []
    for offs, cls, dls in zip(s['offsets_raw'], s['clens_raw'], s['dlens_raw']):
        decs = []
        for off, cl, dl in zip(offs, cls, dls):
            if dl == 0:
                decs.append(b''); continue
            decs.append(ffmod.lz4_dec(blob[off:off+cl], dl))
        ch = parse_bodies_from_blobs(decs)
        plat_chunks.append(dict(decs=decs, chunk=ch))
    return plat_chunks

def load_all(path):
    """Return list of dicts: idx, object, st (ShaderParser22 dict), shader (parsedForm + raw), chunks."""
    d, sf = load(path)
    out = []
    for i, o in enumerate(sf['objects']):
        if o['cid'] != 48:
            continue
        bb = adr_parse.shader_obj_bytes(d, sf, i)
        st = ufs22.ShaderParser22(bb, o).shader
        chs = decode_shader(st)
        out.append(dict(idx=i, obj=o, st=st, shader=st['parsedForm'], chunks=chs))
    return d, sf, out

if __name__ == '__main__':
    import sys
    path = sys.argv[1] if len(sys.argv) > 1 else '/data/user/0/ai.antigem/files/usr/tmp/opencode/zipinspect/z1/FFVN ADR 7 màu/com.garena.ffvn/files/contentcache/Optional/android/gameassetbundles/shaders.aAAwqINVg4UjewnSTrS0QWMxEE8~3D'
    d, sf, shaders = load_all(path)
    ok = bad = 0; tb = tc = 0; multi = 0
    for sh in shaders:
        try:
            if len(sh['chunks']) > 1 or (sh['chunks'] and sh['chunks'][0]['chunk'].get('multi')): multi += 1
            for pc in sh['chunks']:
                for b in pc['chunk']['bodies']:
                    tb += 1
                    if not b.get('empty'): tc += len(b['code'])
            ok += 1
        except Exception as e:
            bad += 1; print('ERR', sh['idx'], sh['st']['name'], type(e).__name__, e)
    print('shaders', len(shaders), 'ok', ok, 'bad', bad, 'bodies', tb, 'code bytes', tc, 'multi-shaders', multi)
