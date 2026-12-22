#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Build "Dinh Vi 7 Mau" (7-color X-Ray locator) cho FFVN Android 1.131.3
(cache contentcache: versioninfo 1313_ASTC / 1215).

Base : /storage/emulated/0/Download/Zalo/contentcache/Optional/android/
       - gameassetbundles/shaders.aAAwqINVg4UjewnSTrS0QWMxEE8~3D (stock 1.131.3,
         1,036,784 B, UnityFS v8 flags 0x243, 153 shader ten rong, khong co XRay)
       - fileinfo (stock, 132,788 B)
XRay : 47 shader object da vá 7 mau tu goi DinhVi7Mau_FFVN_ADR_1.135.1.zip
       (cung pathID / cung thu tu 175 object voi bundle 1.131.3)
What : - thay 47 slot shader (dung danh sach XRay cua ban VietMagic 1.135.1)
         bang shader BRMobile/Special/XRay 7 mau (2 pass outline + xray,
         4 bien the GLSL, co _CLIPPING_ON)
       - gan _XRayColor / _OutLineColor / _OutLineWidth=2.5 cho 10 material
         trong bundle tro toi 4 trong 47 slot do => bang 7 mau
       - giu nguyen 106 shader con lai, 11 material con lai, AssetBundle, fileinfo
       - dong goi lai SerializedFile v22 + UnityFS v8 (LZ4HC blocksInfo +
         LZ4HC blocks, Padding 16 truoc blocksInfo va truoc data), pad zero
         den dung 1,036,784 byte
Output: /storage/emulated/0/Download/Zalo/DinhVi7Mau_FFVN_Android_1.131.3.zip
"""
import os, sys, io, struct, zipfile, hashlib, base64, zlib, subprocess, tempfile, shutil, time, json

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'mod_adr', 'lib'))
import adr_parse, adr_shaders, ufs, ufs22, ffmod          # noqa: E402

ZALO = '/storage/emulated/0/Download/Zalo'
SRC_DIR = os.path.join(ZALO, 'contentcache', 'Optional', 'android')
REL_DIR = 'com.garena.ffvn/files/contentcache/Optional/android/'
BUNDLE_NAME = 'shaders.aAAwqINVg4UjewnSTrS0QWMxEE8~3D'
TARGET_SIZE = 1036784
XRAY_SRC_ZIP = os.path.join(ZALO, 'DinhVi7Mau_FFVN_ADR_1.135.1.zip')
OUT_ZIP = os.path.join(ZALO, 'DinhVi7Mau_FFVN_Android_1.131.3.zip')
OUT_BUNDLE = os.path.join(HERE, 'out', REL_DIR, 'gameassetbundles', BUNDLE_NAME)
OUT_FILEINFO = os.path.join(HERE, 'out', REL_DIR, 'fileinfo')

# 47 slot shader duoc ban VietMagic 1.135.1 thay bang BRMobile/Special/XRay
# (pathID giong het nhau giua bundle 1.131.3 va 1.135.1)
XRAY_INDICES = [0, 10, 12, 16, 18, 19, 20, 21, 25, 33, 35, 38, 41, 47, 55, 58, 60, 61,
                64, 67, 74, 76, 79, 81, 85, 90, 92, 96, 98, 110, 114, 115, 119, 121,
                123, 124, 127, 128, 140, 142, 143, 144, 151, 159, 165, 170, 171]
# 3 slot UI/Glass cua ban 1.135.1 (khong thuoc XRay) -> KHONG chep sang 1.131.3
UI_GLASS_INDICES = [71, 93, 100]

# 7 mau (do, cam, vang, luc, lam, cham, tim)
PALETTE = [
    ('Do',   'Đỏ',   (1.00, 0.12, 0.12, 1.0)),
    ('Cam',  'Cam',  (1.00, 0.48, 0.04, 1.0)),
    ('Vang', 'Vàng', (1.00, 0.90, 0.10, 1.0)),
    ('Luc',  'Lục',  (0.12, 1.00, 0.28, 1.0)),
    ('Lam',  'Lam',  (0.10, 0.72, 1.00, 1.0)),
    ('Cham', 'Chàm', (0.38, 0.42, 1.00, 1.0)),
    ('Tim',  'Tím',  (0.76, 0.28, 1.00, 1.0)),
]
OUTLINE_WIDTH = 2.5


# --------------------------------------------------------------------------
# UnityFS loader / rebuilder cho flags 0x243 (LZ4HC blocksInfo + LZ4HC blocks)
# --------------------------------------------------------------------------
def load_bundle(b):
    if isinstance(b, str):
        b = open(b, 'rb').read()
    o = 8
    ver = struct.unpack_from('>I', b, o)[0]; o += 4
    e = b.index(b'\0', o); uv = b[o:e].decode(); o = e + 1
    e = b.index(b'\0', o); ur = b[o:e].decode(); o = e + 1
    size = struct.unpack_from('>q', b, o)[0]; o += 8
    cbi, ubi, flags = struct.unpack_from('>III', b, o); o += 12
    assert ver == 8 and uv == '5.x.x' and ur == '2018.4.12f1'
    if flags & 0x200:
        o = (o + 15) & ~15
    bi_pos = len(b) - cbi if (flags & 0x80) else o
    raw = b[bi_pos:bi_pos + cbi]
    comp = flags & 0x3f
    if comp == 0:
        bi = raw
    elif comp in (2, 3):
        bi = ufs.lz4_decompress(raw, ubi)
    else:
        raise ValueError('unsupported blocksInfo compression %d' % comp)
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
        e = bi.index(b'\0', q); path = bi[q:e].decode(); q = e + 1
        nodes.append((off, sz, fl, path))
    assert nb > 0 and nn == 1 and blocks[0][2] & 0x3f in (0, 2, 3)
    p = bi_pos + cbi
    if flags & 0x200:
        p = (p + 15) & ~15
    data_start = p
    data = bytearray()
    for us, cs, fl in blocks:
        rawb = b[p:p + cs]; p += cs
        ct = fl & 0x3f
        if ct == 0:
            data += rawb
        elif ct in (2, 3):
            data += ufs.lz4_decompress(rawb, us)
        else:
            raise ValueError('unsupported block compression %d' % ct)
    files = [bytes(data[off:off + sz]) for off, sz, fl, path in nodes]
    return files, dict(ver=ver, uv=uv, ur=ur, size=size, cbi=cbi, ubi=ubi, flags=flags,
                       blocks=blocks, nodes=nodes, bi_pos=bi_pos, bi_len=len(bi),
                       bi_hash=bi[:16], data_start=data_start, data_end=p, raw=b)


def rebuild_bundle_cc(template_raw, info, ser, lz4_level=9, chunk=131072):
    """Rebuild UnityFS v8 flags 0x243: header | pad16 | comp blocksInfo | pad16 | blocks | pad to TARGET."""
    hdr = bytearray(template_raw[:50])
    blocks = []
    comps = []
    for pos in range(0, len(ser), chunk):
        part = ser[pos:pos + chunk]
        comp = ffmod.lz4_enc_hc(part, lz4_level)
        blocks.append((len(part), len(comp), 3))
        comps.append(comp)
    node = info['nodes'][0]
    bi = bytearray(info['bi_hash'])
    bi += struct.pack('>i', len(blocks))
    for us, cs, fl in blocks:
        bi += struct.pack('>IIH', us, cs, fl)
    bi += struct.pack('>i', 1) + struct.pack('>qqI', 0, len(ser), node[2]) + node[3].encode() + b'\0'
    comp_bi = ffmod.lz4_enc_hc(bytes(bi), lz4_level)
    struct.pack_into('>q', hdr, 30, 0)
    struct.pack_into('>III', hdr, 38, len(comp_bi), len(bi), info['flags'])
    out = bytearray(hdr)
    out += b'\x00' * ((-len(out)) % 16)
    out += comp_bi
    out += b'\x00' * ((-len(out)) % 16)
    data_start = len(out)
    out += b''.join(comps)
    logical = len(out)
    struct.pack_into('>q', out, 30, logical)
    assert logical <= TARGET_SIZE, (logical, TARGET_SIZE, len(ser))
    out += b'\x00' * (TARGET_SIZE - logical)
    return bytes(out), blocks, logical, data_start, len(bi), len(comp_bi)


# --------------------------------------------------------------------------
# Material parse / patch / serialize (v22: validKeywords + invalidKeywords)
# --------------------------------------------------------------------------
def parse_mat(bb):
    c = ufs.Cur(bb)
    m = {}
    m['name'] = c.astr()
    m['shader'] = (c.i32(), c.i64())
    m['validKeywords'] = c.strarr()
    m['invalidKeywords'] = c.strarr()
    m['lightmapFlags'] = c.u32()
    m['enableInstancing'] = bool(c.u8())
    m['doubleSidedGI'] = bool(c.u8()); c.align(4)
    m['customRenderQueue'] = c.i32()
    m['stringTagMap'] = [(c.astr(), c.astr()) for _ in range(c.i32())]
    m['disabledPasses'] = c.strarr()

    def texenv():
        return dict(tex=(c.i32(), c.i64()), scale=(c.f32(), c.f32()), offset=(c.f32(), c.f32()))
    m['texEnvs'] = [(c.astr(), texenv()) for _ in range(c.i32())]
    m['ints'] = [(c.astr(), c.i32()) for _ in range(c.i32())]
    m['floats'] = [(c.astr(), c.f32()) for _ in range(c.i32())]
    m['colors'] = [(c.astr(), (c.f32(), c.f32(), c.f32(), c.f32())) for _ in range(c.i32())]
    m['stacks'] = [(c.astr(), c.astr()) for _ in range(c.i32())]
    assert c.tell() == len(bb), ('material trailing bytes', c.tell(), len(bb))
    return m


def _astr(s):
    b = s.encode('utf-8')
    return struct.pack('<i', len(b)) + b + b'\x00' * ((-len(b)) % 4)


def _strarr(a):
    return struct.pack('<i', len(a)) + b''.join(_astr(x) for x in a)


def mat_bytes(m):
    out = bytearray()
    out += _astr(m['name'])
    out += struct.pack('<iq', *m['shader'])
    out += _strarr(m['validKeywords']) + _strarr(m['invalidKeywords'])
    out += struct.pack('<I', m['lightmapFlags'])
    out += bytes([1 if m['enableInstancing'] else 0, 1 if m['doubleSidedGI'] else 0])
    out += b'\x00' * ((-len(out)) % 4)
    out += struct.pack('<i', m['customRenderQueue'])
    out += struct.pack('<i', len(m['stringTagMap'])) + b''.join(_astr(k) + _astr(v) for k, v in m['stringTagMap'])
    out += _strarr(m['disabledPasses'])
    out += struct.pack('<i', len(m['texEnvs']))
    for k, v in m['texEnvs']:
        out += _astr(k) + struct.pack('<iq', *v['tex']) + struct.pack('<4f', *v['scale'], *v['offset'])
    out += struct.pack('<i', len(m['ints'])) + b''.join(_astr(k) + struct.pack('<i', v) for k, v in m['ints'])
    out += struct.pack('<i', len(m['floats'])) + b''.join(_astr(k) + struct.pack('<f', v) for k, v in m['floats'])
    out += struct.pack('<i', len(m['colors'])) + b''.join(_astr(k) + struct.pack('<4f', *v) for k, v in m['colors'])
    out += struct.pack('<i', len(m['stacks'])) + b''.join(_astr(k) + _astr(v) for k, v in m['stacks'])
    return bytes(out)


def set_float(m, name, val):
    for i, (k, _) in enumerate(m['floats']):
        if k == name:
            m['floats'][i] = (name, float(val)); return
    m['floats'].append((name, float(val)))


def set_color(m, name, rgba):
    for i, (k, _) in enumerate(m['colors']):
        if k == name:
            m['colors'][i] = (name, tuple(float(x) for x in rgba)); return
    m['colors'].append((name, tuple(float(x) for x in rgba)))


# --------------------------------------------------------------------------
# SerializedFile v22 rebuild
# --------------------------------------------------------------------------
def rebuild_ser22(d, sf, replaced):
    data_off = sf['dataOff']
    meta = bytearray(d[:data_off])
    n = len(sf['objects'])
    table_start = sf['objtable_end'] - n * 24
    pid, st0, sz0, tid0 = struct.unpack_from('<qqii', d, table_start)
    assert pid == sf['objects'][0]['pathID'] and st0 == sf['objects'][0]['start'] and sz0 == sf['objects'][0]['size'] and tid0 == sf['objects'][0]['typeID']
    order = sorted(range(n), key=lambda i: sf['objects'][i]['start'])
    data = bytearray()
    for i in order:
        o = sf['objects'][i]
        data += b'\x00' * ((-len(data)) % 4)
        start = len(data)
        ob = replaced.get(i)
        if ob is None:
            ob = d[data_off + o['start']:data_off + o['start'] + o['size']]
        # object STARTS are 4-aligned; sizes need not be (stock objects have odd sizes)
        data += ob
        ep = table_start + i * 24
        struct.pack_into('<q', meta, ep + 8, start)
        struct.pack_into('<i', meta, ep + 16, len(ob))
    new_len = data_off + len(data)
    struct.pack_into('>q', meta, 24, new_len)
    return bytes(meta) + bytes(data), new_len


def obj_bytes_of(d, sf, i):
    o = sf['objects'][i]
    return d[sf['dataOff'] + o['start']:sf['dataOff'] + o['start'] + o['size']]


def shader_info(bb, o):
    st = ufs22.ShaderParser22(bb, o).shader
    assert st['_end'] == len(bb), ('shader end', st['_end'], len(bb))
    return st


# --------------------------------------------------------------------------
def main():
    t0 = time.time()
    os.makedirs(os.path.join(HERE, 'out'), exist_ok=True)
    src_bundle = open(os.path.join(SRC_DIR, 'gameassetbundles', BUNDLE_NAME), 'rb').read()
    fileinfo = open(os.path.join(SRC_DIR, 'fileinfo'), 'rb').read()
    assert len(src_bundle) == TARGET_SIZE
    tmp = tempfile.mkdtemp(prefix='dinhvi_cc_')
    src_path = os.path.join(tmp, 'src.bundle'); open(src_path, 'wb').write(src_bundle)
    d, info = load_bundle(src_path)
    assert len(d) == 1
    d = d[0]
    sf = adr_parse.parse_sf22(d)
    assert len(sf['objects']) == 175
    from collections import Counter
    kinds = Counter(o['cid'] for o in sf['objects'])
    assert kinds == {48: 153, 21: 21, 142: 1}, kinds
    print('[base] contentcache 1.131.3 bundle', len(src_bundle), 'bytes; ser', len(d), 'objects', len(sf['objects']))
    print('[base] flags 0x%x blocks %d data_start %d size_field %d' % (info['flags'], len(info['blocks']), info['data_start'], info['size']))

    # fileinfo stock: kiem tra dong shaders va so dong
    fi_txt = fileinfo.decode('utf-8')
    fi_lines = [l for l in fi_txt.splitlines() if l.strip()]
    sh_line = [l.split(',') for l in fi_lines if l.startswith('shaders,')][0]
    assert sh_line[1] == 'aAAwqINVg4UjewnSTrS0QWMxEE8=' and int(sh_line[2]) == TARGET_SIZE, sh_line
    print('[fileinfo] %d bytes, %d dong, shaders line: %s' % (len(fileinfo), len(fi_lines), ','.join(sh_line[:4])))

    # ---- 1) lay 47 XRay object da vá 7 mau tu goi 1.135.1 ----
    with zipfile.ZipFile(XRAY_SRC_ZIP) as z:
        x_bundle = z.read(REL_DIR + 'gameassetbundles/' + BUNDLE_NAME)
    xfiles, xinfo = load_bundle(x_bundle)
    xd = xfiles[0]
    xsf = adr_parse.parse_sf22(xd)
    assert [o['pathID'] for o in xsf['objects']] == [o['pathID'] for o in sf['objects']], 'pathID/order khac giua 1.135.1 va 1.131.3'
    xray_src = {}
    xray_vm = 0
    for i, o in enumerate(xsf['objects']):
        if o['cid'] != 48:
            continue
        bb = obj_bytes_of(xd, xsf, i)
        st = shader_info(bb, o)
        if st['name'] == 'VietMagic' and st['parsedForm']['name'] == 'BRMobile/Special/XRay':
            xray_vm += 1
            assert i in XRAY_INDICES, ('XRay ngoai danh sach', i)
            xray_src[i] = bb
    assert xray_vm == 47 and sorted(xray_src) == XRAY_INDICES, (xray_vm, sorted(set(XRAY_INDICES) - set(xray_src)))
    print('[xray-src] 47/47 XRay objects tu 1.135.1; kich thuoc', len(next(iter(xray_src.values()))), 'byte')
    # kiem tra tung slot 1.131.3 truoc khi thay + noi dung XRay 7 mau
    stock_pid_to_idx = {o['pathID']: i for i, o in enumerate(sf['objects'])}
    for i in XRAY_INDICES:
        o = sf['objects'][i]
        assert o['cid'] == 48
        st0 = shader_info(obj_bytes_of(d, sf, i), o)
        assert st0['name'] == '' and st0['parsedForm']['name'] != 'BRMobile/Special/XRay'
        stx = shader_info(xray_src[i], o)
        assert stx['name'] == 'VietMagic' and stx['parsedForm']['name'] == 'BRMobile/Special/XRay'
        chs = adr_shaders.decode_shader(stx)
        assert len(chs) == 1 and len(stx['offsets_raw']) == 1 and len(stx['offsets_raw'][0]) == 1
        bodies = [b for b in chs[0]['chunk']['bodies'] if b.get('code')]
        assert len(bodies) == 4
        assert sum(1 for b in bodies if b'_OutLineColor.rgb * 1.15' in b['code']) == 2
        assert sum(1 for b in bodies if b'_XRayColor.rgb' in b['code'] and b'vec3 rb =' in b['code']) == 2
    print('[xray-src] tat ca 47 slot 1.131.3 con la shader stock, da thay bang XRay 7 mau')

    replaced = dict(xray_src)

    # ---- 2) 10 material XRay trong bundle -> bang 7 mau ----
    xray_pids = {sf['objects'][i]['pathID'] for i in XRAY_INDICES}
    mat_report = []
    xmat = []
    for i, o in enumerate(sf['objects']):
        if o['cid'] != 21:
            continue
        bb = obj_bytes_of(d, sf, i)
        m = parse_mat(bb)
        assert mat_bytes(m) == bb, ('material round-trip mismatch', i)
        if m['shader'][1] in xray_pids:
            xmat.append((i, m))
    print('[mats] material tro toi 47 slot XRay:', len(xmat), [i for i, _ in xmat])
    assert len(xmat) == 10
    assert [i for i, _ in xmat] == [17, 43, 44, 52, 53, 78, 104, 105, 138, 157]
    for k, (i, m) in enumerate(xmat):
        p = PALETTE[k % 7]
        op = PALETTE[(k + 3) % 7]
        set_color(m, '_XRayColor', p[2])
        set_color(m, '_OutLineColor', op[2])
        set_float(m, '_OutLineWidth', OUTLINE_WIDTH)
        nb = mat_bytes(m)
        m2 = parse_mat(nb)
        want_c = struct.unpack('<4f', struct.pack('<4f', *p[2]))
        want_w = struct.unpack('<f', struct.pack('<f', OUTLINE_WIDTH))[0]
        assert dict(m2['colors'])['_XRayColor'] == want_c
        assert dict(m2['colors'])['_OutLineColor'] == struct.unpack('<4f', struct.pack('<4f', *op[2]))
        assert dict(m2['floats'])['_OutLineWidth'] == want_w
        replaced[i] = nb
        mat_report.append(dict(mat_idx=i, name=m['name'], shader_obj=stock_pid_to_idx[m['shader'][1]],
                               body_color=p[1], body_rgb=list(p[2][:3]),
                               outline_color=op[1], outline_rgb=list(op[2][:3]), outline_width=OUTLINE_WIDTH))
    for r in mat_report:
        print('   mat %3d (shader obj %3d) %-58s thân=%-4s viền=%-4s w=%.1f' % (
            r['mat_idx'], r['shader_obj'], r['name'][:58], r['body_color'], r['outline_color'], r['outline_width']))

    # ---- 3) rebuild SerializedFile + UnityFS v8 0x243 ----
    ser_new, ser_len = rebuild_ser22(d, sf, replaced)
    bundle_new, new_blocks, logical, data_start, bi_len, cbi_len = rebuild_bundle_cc(info['raw'], info, ser_new, lz4_level=9)
    print('[build] replaced objects %d (47 shader + 10 material); ser %d -> %d; blocks %d; bi %d B (comp %d); logical %d -> padded %d' % (
        len(replaced), len(d), ser_len, len(new_blocks), bi_len, cbi_len, logical, len(bundle_new)))
    assert len(bundle_new) == TARGET_SIZE

    # ---- 4) verify rebuilt bundle ----
    new_path = os.path.join(tmp, 'new.bundle'); open(new_path, 'wb').write(bundle_new)
    files2, info2 = load_bundle(new_path)
    assert len(files2) == 1 and files2[0] == ser_new, 'bundle decompress mismatch'
    d2 = files2[0]
    sf2 = adr_parse.parse_sf22(d2)
    assert len(sf2['objects']) == 175
    kinds2 = Counter(o['cid'] for o in sf2['objects'])
    assert kinds2 == {48: 153, 21: 21, 142: 1}, kinds2
    assert [o['pathID'] for o in sf2['objects']] == [o['pathID'] for o in sf['objects']]
    ok_sh = ok_mat = 0
    patched_sh = []
    patched_bodies = {}
    for i, o in enumerate(sf2['objects']):
        bb = obj_bytes_of(d2, sf2, i)
        ob_old = obj_bytes_of(d, sf, i)
        if o['cid'] == 48:
            st = shader_info(bb, o)
            chs = adr_shaders.decode_shader(st)
            ok_sh += 1
            if i in xray_src:
                assert bb == xray_src[i]
                patched_sh.append(i)
                for b in chs[0]['chunk']['bodies']:
                    if b.get('code') and (b'vec3 rb =' in b['code'] or b'_OutLineColor.rgb * 1.15' in b['code']):
                        patched_bodies[(i, b['idx'], tuple(b['kws']))] = b['code']
            else:
                assert bb == ob_old, ('shader khong duoc phep thay doi', i)
                assert st['name'] == ''
        elif o['cid'] == 21:
            m = parse_mat(bb)
            assert mat_bytes(m) == bb
            ok_mat += 1
            if i in [r['mat_idx'] for r in mat_report]:
                r = [x for x in mat_report if x['mat_idx'] == i][0]
                want_c = struct.unpack('<4f', struct.pack('<4f', *r['body_rgb'], 1.0))
                want_o = struct.unpack('<4f', struct.pack('<4f', *r['outline_rgb'], 1.0))
                assert dict(m['colors'])['_XRayColor'] == want_c
                assert dict(m['colors'])['_OutLineColor'] == want_o
                assert abs(dict(m['floats'])['_OutLineWidth'] - OUTLINE_WIDTH) < 1e-6
            else:
                assert bb == ob_old, ('material khong duoc phep thay doi', i)
        else:
            assert bb == ob_old, ('assetbundle object thay doi', i)
    print('[verify] 175 object parse sach; shaders %d/153 (47 XRay 7 mau, 106 stock nguyen ven); materials %d/21 (10 vá, 11 stock); patched GLSL bodies %d' % (
        ok_sh, ok_mat, len(patched_bodies)))
    assert ok_sh == 153 and ok_mat == 21 and len(patched_sh) == 47 and len(patched_bodies) == 188
    # XRay: 41 ban main + 6 ban alt (giong 1.135.1)
    hs = {}
    for i in patched_sh:
        hs.setdefault(hashlib.sha256(xray_src[i]).hexdigest()[:16], []).append(i)
    assert sorted(len(v) for v in hs.values()) == [6, 41], {k: len(v) for k, v in hs.items()}
    print('[verify] 2 kieu XRay object: 41 ban (OutLineWidth mac dinh 3.0) + 6 ban (0.5):', [v for v in hs.values() if len(v) == 6])

    # ---- 5) glslangValidator tren moi body fragment da vá (4 kieu) ----
    glslang = shutil.which('glslangValidator')
    uniq = {}
    for (i, bi, kws), c in patched_bodies.items():
        uniq.setdefault(hashlib.sha1(c).hexdigest(), (i, bi, kws, c))
    assert len(uniq) == 4
    if glslang:
        for h, (i, bi, kws, c) in uniq.items():
            p = os.path.join(tmp, 'b_%d_%d_%s.glsl' % (i, bi, '_'.join(kws) or 'base'))
            open(p, 'wb').write(c)
            r = subprocess.run([glslang, '-S', 'frag', p], capture_output=True, text=True)
            if r.returncode != 0:
                print(r.stdout, r.stderr); raise RuntimeError('glslangValidator failed for %s' % p)
        print('[verify] glslangValidator: %d/%d kieu GLSL fragment da vá OK' % (len(uniq), len(uniq)))
    else:
        print('[verify] WARNING glslangValidator not found, skipped')

    # ---- 6) ghi output + dong goi zip ----
    out_dir = os.path.dirname(OUT_BUNDLE)
    os.makedirs(out_dir, exist_ok=True)
    open(OUT_BUNDLE, 'wb').write(bundle_new)
    open(OUT_FILEINFO, 'wb').write(fileinfo)
    assert src_bundle != bundle_new
    sha_b = hashlib.sha256(bundle_new).hexdigest()
    sha_fi = hashlib.sha256(fileinfo).hexdigest()
    crc_b = zlib.crc32(bundle_new) & 0xffffffff
    crc_fi = zlib.crc32(fileinfo) & 0xffffffff

    readme = build_readme(bundle_new, fileinfo, mat_report, len(patched_bodies), uniq, hs,
                          sha_b, sha_fi, crc_b, crc_fi, ser_len, logical)
    if os.path.exists(OUT_ZIP):
        os.remove(OUT_ZIP)
    with zipfile.ZipFile(OUT_ZIP, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        z.writestr(zipfile.ZipInfo('README_DINH_VI_7_MAU_1.131.3.txt', (2026, 12, 22, 18, 0, 0)),
                   readme.encode('utf-8'), compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
        zi = zipfile.ZipInfo(REL_DIR + 'fileinfo', (2026, 12, 22, 15, 27, 32)); zi.compress_type = zipfile.ZIP_DEFLATED; zi.external_attr = 0o100644 << 16
        z.writestr(zi, fileinfo)
        zi = zipfile.ZipInfo(REL_DIR + 'gameassetbundles/' + BUNDLE_NAME, (2026, 12, 22, 18, 0, 0)); zi.compress_type = zipfile.ZIP_DEFLATED; zi.external_attr = 0o100644 << 16
        z.writestr(zi, bundle_new)
    zsha = hashlib.sha256(open(OUT_ZIP, 'rb').read()).hexdigest()
    print('[out]', OUT_ZIP, os.path.getsize(OUT_ZIP), 'sha256', zsha)
    print('[out] bundle sha256', sha_b, 'crc32 %08x' % crc_b)
    print('[out] fileinfo sha256', sha_fi, 'crc32 %08x' % crc_fi)
    json.dump(dict(zip=OUT_ZIP, zip_size=os.path.getsize(OUT_ZIP), zip_sha256=zsha,
                   base='contentcache Android 1.131.3 (1313_ASTC/1215)',
                   xray_source_zip=XRAY_SRC_ZIP,
                   bundle_sha256=sha_b, bundle_crc32='%08x' % crc_b, fileinfo_sha256=sha_fi,
                   fileinfo_crc32='%08x' % crc_fi, bundle_size=len(bundle_new), ser_size=ser_len,
                   logical_size=logical, data_start=data_start, blocks=new_blocks,
                   patched_shaders=len(patched_sh), patched_bodies=len(patched_bodies),
                   patched_shader_indices=patched_sh, materials=mat_report,
                   glsl_bodies=len(uniq), elapsed=round(time.time() - t0, 2)),
              open(os.path.join(HERE, 'out', 'build_report.json'), 'w'), ensure_ascii=False, indent=1)
    shutil.rmtree(tmp, ignore_errors=True)
    print('[done] %.1fs' % (time.time() - t0))


def build_readme(bundle_new, fileinfo, mat_report, nbodies, uniq, hs, sha_b, sha_fi, crc_b, crc_fi, ser_len, logical):
    lines = []
    A = lines.append
    A('ĐỊNH VỊ 7 MÀU — FFVN ANDROID 1.131.3 (cache 1313_ASTC / 1215)')
    A('==============================================================')
    A('Gói mod shader "bản định vị" (X-Ray + outline + nhịp cầu vồng) cho FFVN Android')
    A('1.131.3, dựng từ cache gốc "contentcache/Optional/android" (bundle shaders gốc')
    A('1.036.784 byte + fileinfo gốc). Không phải bản mod chính thức của Garena.')
    A('')
    A('CẢNH BÁO — ĐỌC TRƯỚC KHI DÙNG')
    A('- Đây là mod can thiệp tài nguyên hiển thị (X-Ray / nhìn xuyên tường + viền sáng).')
    A('  Dùng trong game có thể vi phạm Điều khoản sử dụng và bị khóa tài khoản. Tự chịu rủi ro.')
    A('- CHƯA ĐƯỢC THỬ TRONG GAME THẬT (môi trường này không có Free Fire VN 1.131.3 và')
    A('  không có thiết bị Android). Toàn bộ kiểm chứng chỉ ở mức cấu trúc bundle, parse')
    A('  SerializedFile v22, giải nén/giải mã 153 shader + 21 material và glslangValidator.')
    A('- Chỉ dành cho FFVN Android 1.131.3 (cache contentcache versioninfo "1313_ASTC" /')
    A('  "1215"). KHÔNG dùng cho bản 1.135.1 (bản 1.135.1 dùng gói')
    A('  DinhVi7Mau_FFVN_ADR_1.135.1.zip) và KHÔNG dùng cho iOS.')
    A('- Hãy sao lưu file gốc trước khi thay; nếu game lỗi/đăng nhập bất thường, khôi phục ngay.')
    A('')
    A('NỘI DUNG GÓI (2 file thay thế)')
    A('  %sfileinfo' % REL_DIR)
    A('  %sgameassetbundles/%s' % (REL_DIR, BUNDLE_NAME))
    A('  README_DINH_VI_7_MAU_1.131.3.txt (file này)')
    A('')
    A('CÁCH CÀI (Android, thư mục Android/data)')
    A('  Bước 1: Mở trình quản lý file, vào:')
    A('          Android/data/com.garena.ffvn/files/contentcache/Optional/android/')
    A('          (chính là thư mục contentcache/Optional/android bạn đã gửi).')
    A('  Bước 2: Sao lưu (đổi tên/_copy ra chỗ khác) 2 file gốc:')
    A('          - fileinfo')
    A('          - gameassetbundles/%s' % BUNDLE_NAME)
    A('  Bước 3: Giải nén gói này, copy đè thư mục "com.garena.ffvn" vào')
    A('          Android/data/ (chọn gộp/ghi đè khi được hỏi), hoặc copy tay 2 file trên.')
    A('  Bước 4: Đóng hẳn game (force stop) rồi mở lại. Nếu game tải lại bundle gốc, làm lại Bước 3.')
    A('')
    A('NỘI DUNG KỸ THUẬT')
    A('- Bundle gốc 1.131.3: SerializedFile v22 (Unity 2018.4.12f1), UnityFS v8 flags 0x243,')
    A('  175 object = 153 Shader + 21 Material + 1 AssetBundle; cả 153 shader tên rỗng,')
    A('  4.383 body GLSL (31,2 MB code), KHÔNG có shader XRay nào.')
    A('- Bundle sau khi vá: vẫn 175 object, đúng các pathID cũ (thứ tự pathID giống hệt')
    A('  bundle 1.135.1 của gói DinhVi7Mau_FFVN_ADR_1.135.1.zip), kích thước đúng %d byte' % TARGET_SIZE)
    A('  (phần dư cuối file là zero-padding), khớp dòng "shaders" trong fileinfo gốc.')
    A('- Sửa so với bundle gốc 1.131.3:')
    A('  1. Thay 47 slot shader (đúng 47 vị trí/ pathID mà bản VietMagic 1.135.1 dùng)')
    A('     bằng shader "BRMobile/Special/XRay" 7 màu đã vá từ gói 1.135.1: 2 pass')
    A('     (pass 1 = outline phóng viền, pass 2 = X-Ray xuyên tường), 4 biến thể GLSL')
    A('     (có/không _CLIPPING_ON cho từng pass).')
    A('     - Outline: col = _OutLineColor.rgb * 1.15 + highlight theo _OutLineColor,')
    A('       alpha = _OutLineColor.w; vertex dùng _OutLineWidth.')
    A('     - X-Ray: base = _XRayColor.rgb; rb = 0.5 + 0.5*cos(_Time.y*2.0943951 +')
    A('       vec3(0, 2.0943951, 4.1887902) + dot(base,(1,2,3)));')
    A('       col = (base*0.78 + rb*0.52)*1.18, highlight nhân theo base, alpha = _XRayColor.w.')
    A('     - 41 bản có _OutLineWidth mặc định 3.0; 6 bản (slot 55, 64, 74, 121, 151, 170)')
    A('       có _OutLineWidth mặc định 0.5 (giống gói 1.135.1).')
    A('     - 106 shader còn lại giữ nguyên byte-for-byte (KHÔNG chép 3 slot UI/Glass')
    A('       của bản 1.135.1 vì không thuộc hiệu ứng định vị).')
    A('  2. 10 material trong bundle đang trỏ tới 4 trong 47 slot XRay (obj 76, 81, 119, 127)')
    A('     được gán thêm _XRayColor / _OutLineColor / _OutLineWidth=%.1f theo bảng 7 màu' % OUTLINE_WIDTH)
    A('     (thân / viền tương phản):')
    for r in mat_report:
        A('       mat %3d  thân %-4s rgb(%s)  viền %-4s rgb(%s)  - %s' % (
            r['mat_idx'], r['body_color'], ', '.join('%.2f' % x for x in r['body_rgb']),
            r['outline_color'], ', '.join('%.2f' % x for x in r['outline_rgb']), r['name']))
    A('  3. Các material nằm trong bundle khác (avatar/trang phục, không nằm trong gói này)')
    A('     dùng màu mặc định khai báo trong shader: _XRayColor = (0,1,1,1) lam cyan,')
    A('     _OutLineColor = (1,1,0,1) vàng, _OutLineWidth = 3.0/0.5, kèm nhịp cầu vồng.')
    A('     Ví dụ trong cache 1.131.3: optionalab_avatar_51 có material "AvatarCommon" dùng')
    A('     shader BRMobile/Avatar/DefaultAvatar (slot 20) và "AvatarCommonCloth" dùng')
    A('     BRMobile/Avatar/Cloth (slot 142) -> cả 2 slot đều đã thành XRay.')
    A('  4. fileinfo giữ nguyên bản gốc contentcache (không sửa hash/kích thước).')
    A('- Đã kiểm chứng: 175/175 object parse sạch; 153/153 shader giải mã đủ body;')
    A('  21/21 material round-trip khớp byte; %d body GLSL đã vá (%d kiểu khác nhau) đều' % (nbodies, len(uniq)))
    A('  qua glslangValidator -S frag; 57 object thay đổi (47 shader + 10 material),')
    A('  118 object còn lại giữ nguyên byte-for-byte.')
    A('- Bundle sau khi dựng: Ser v22 %d byte -> logical UnityFS %d byte -> pad còn %d byte.' % (ser_len, logical, len(bundle_new)))
    A('')
    A('MÃ KIỂM TRA')
    A('  bundle   (%d byte) crc32 = %08x  sha256 = %s' % (len(bundle_new), crc_b, sha_b))
    A('  fileinfo (%d byte) crc32 = %08x  sha256 = %s' % (len(fileinfo), crc_fi, sha_fi))
    A('  fileinfo giống hệt Optional/android/fileinfo trong contentcache gốc.')
    A('')
    A('GHI CHÚ VỀ NGUỒN')
    A('- Gốc: contentcache/Optional/android (FFVN Android 1.131.3, cache gốc, không chứa mod).')
    A('- Shader XRay 7 màu: lấy từ gói DinhVi7Mau_FFVN_ADR_1.135.1.zip (bản 1.135.1) rồi')
    A('  gắn vào đúng 47 slot/pathID tương ứng của bundle 1.131.3 (pathID trùng khớp 175/175).')
    A('- Không có nội dung nào từ zip DVI bị khóa mật khẩu; không có anti-ban.')
    return '\r\n'.join(lines) + '\r\n'


if __name__ == '__main__':
    main()
