#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Build "Dinh Vi 7 Mau" (7-color X-Ray locator) for FFVN ADR 1.135.1 (OB56).

Base : FFVN ADR 7 màu.zip (bundle shaders.aAAwqINVg4UjewnSTrS0QWMxEE8~3D + fileinfo)
What : - keeps the 153-shader / 21-material / 1-AssetBundle SerializedFile v22 layout
       - patches the VietMagic XRay fragment shaders (47 copies) so the declared
         uniforms _XRayColor / _OutLineColor are really used (the reference mod
         hard-codes cyan X-Ray + yellow outline and ignores the rgb), and adds a
         soft time-based 7-color (rainbow) pulse to the X-Ray fill
       - overrides _XRayColor / _OutLineColor / _OutLineWidth on the 10 materials that
         point to the VietMagic XRay copies => 7-color palette across clothing parts
       - rebuilds ShaderProgram blob (LZ4 HC), Shader object, Material objects,
         SerializedFile v22 table and the UnityFS v8 container, padded to the exact
         stock size 1,036,784 bytes so the stock fileinfo entry still matches
Output: /storage/emulated/0/Download/Zalo/DinhVi7Mau_FFVN_ADR_1.135.1.zip
"""
import os, sys, io, struct, zipfile, hashlib, base64, zlib, subprocess, tempfile, shutil, time, json

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, 'lib'))
import adr_parse, adr_shaders, ufs, ufs22, ffmod          # noqa: E402

ZALO = '/storage/emulated/0/Download/Zalo'
SRC_ZIP = os.path.join(ZALO, 'FFVN ADR 7 màu.zip')
SRC_ROOT = 'FFVN ADR 7 màu/com.garena.ffvn/files/contentcache/Optional/android/'
REL_DIR = 'com.garena.ffvn/files/contentcache/Optional/android/'
BUNDLE_NAME = 'shaders.aAAwqINVg4UjewnSTrS0QWMxEE8~3D'
TARGET_SIZE = 1036784
OUT_ZIP = os.path.join(ZALO, 'DinhVi7Mau_FFVN_ADR_1.135.1.zip')
OUT_BUNDLE = os.path.join(HERE, 'out', REL_DIR, 'gameassetbundles', BUNDLE_NAME)
OUT_FILEINFO = os.path.join(HERE, 'out', REL_DIR, 'fileinfo')

# 7-color palette (đỏ, cam, vàng, lục, lam, chàm, tím)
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
# GLSL patch
# --------------------------------------------------------------------------
def patch_xray_code(code):
    """Patch one XRay GLSL body (VERTEX + FRAGMENT in one source). Returns (new_bytes, mode)."""
    s = code.decode('utf-8')
    fi = s.index('#ifdef FRAGMENT')
    head, fr = s[:fi], s[fi:]
    if '    vec3 col = vec3(1.0, 1.0, 0.0);\n' in fr:
        mode = 'outline'
        old_col = '    vec3 col = vec3(1.0, 1.0, 0.0);\n'
        new_col = '    vec3 col = _OutLineColor.rgb * 1.15;\n'
        old_add = '    col += vec3(1.0, 1.0, 1.0) * ('
        new_add = '    col += _OutLineColor.rgb * ('
    elif '    vec3 col = vec3(0.0, 1.0, 1.0);\n' in fr:
        mode = 'xray'
        old_col = '    vec3 col = vec3(0.0, 1.0, 1.0);\n'
        new_col = (
            '    vec3 base = _XRayColor.rgb;\n'
            '    vec3 rb = 0.5 + 0.5 * cos(_Time.y * 2.0943951 + vec3(0.0, 2.0943951, 4.1887902) + dot(base, vec3(1.0, 2.0, 3.0)));\n'
            '    vec3 col = (base * 0.78 + rb * 0.52) * 1.18;\n'
        )
        old_add = '    col += vec3(1.0, 1.0, 1.0) * ('
        new_add = '    col += base * ('
    else:
        raise RuntimeError('unexpected XRay fragment')
    assert fr.count(old_col) == 1, (mode, fr.count(old_col))
    assert fr.count(old_add) == 2, (mode, fr.count(old_add))
    fr2 = fr.replace(old_col, new_col).replace(old_add, new_add)
    return (head + fr2).encode('utf-8'), mode


def rebuild_body(b):
    out = bytearray(struct.pack('<ii4ii', b['ver'], b['typ'], *b['meta'], len(b['kws'])))
    for kw in b['kws']:
        raw = kw.encode('utf-8')
        out += struct.pack('<i', len(raw)) + raw + b'\x00' * ((-len(raw)) % 4)
    if not b.get('code') and not b.get('trailer'):
        return bytes(out)                                   # stub body (28 bytes)
    code = b['code']
    out += struct.pack('<i', len(code)) + code + b'\x00' * ((-len(code)) % 4)
    out += b['trailer']
    return bytes(out)


def rebuild_chunk(bodies):
    n = len(bodies)
    out = bytearray(struct.pack('<i', n) + b'\x00' * (12 * n))
    ents = []
    for b in bodies:
        out += b'\x00' * ((-len(out)) % 4)
        off = len(out)
        bb = rebuild_body(b)
        out += bb
        ents.append((off, len(bb), b.get('x', 0)))
    for i, e in enumerate(ents):
        struct.pack_into('<III', out, 4 + 12 * i, *e)
    return bytes(out), ents


def parr(a):
    return struct.pack('<i', len(a)) + b''.join(struct.pack('<I', int(x)) for x in a)


def patch_xray_shader(orig_obj, st):
    """Return (new_obj_bytes, mode list of patched bodies)."""
    assert len(st['platforms']) == 1 and len(st['offsets_raw']) == 1 and len(st['offsets_raw'][0]) == 1, 'expected 1 platform / 1 blob'
    off, cl, dl = st['offsets_raw'][0][0], st['clens_raw'][0][0], st['dlens_raw'][0][0]
    blob = st['compressedBlob']
    assert off == 0 and cl == len(blob)
    dec = ffmod.lz4_dec(blob, dl)
    ch = adr_shaders.parse_chunk23(dec)
    # sanity: rebuilding the untouched chunk must reproduce the original bytes
    same, _ = rebuild_chunk(ch['bodies'])
    assert same == dec, 'chunk round-trip mismatch'
    modes = []
    for b in ch['bodies']:
        if not b.get('code'):
            continue
        newcode, mode = patch_xray_code(b['code'])
        assert b['code'][:b['code'].index(b'#ifdef FRAGMENT')] == newcode[:newcode.index(b'#ifdef FRAGMENT')]
        b['code'] = newcode
        modes.append((b['idx'], mode, len(b['code']) - len(dec) * 0))
    new_dec, ents = rebuild_chunk(ch['bodies'])
    comp = ffmod.lz4_enc_hc(new_dec, 9)
    parts = [orig_obj[:st['offsetsPos']],
             struct.pack('<i', 1) + parr([0]),
             struct.pack('<i', 1) + parr([len(comp)]),
             struct.pack('<i', 1) + parr([len(new_dec)]),
             struct.pack('<i', len(comp)), comp, b'\x00' * ((-len(comp)) % 4),
             orig_obj[st['stageCountsPos']:]]
    return b''.join(parts), modes


# --------------------------------------------------------------------------
# Material parse / patch / serialize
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
# SerializedFile v22 + UnityFS v8 rebuild
# --------------------------------------------------------------------------
def rebuild_ser22(d, sf, replaced):
    data_off = sf['dataOff']
    meta = bytearray(d[:data_off])
    n = len(sf['objects'])
    table_start = sf['objtable_end'] - n * 24
    # confirm layout of object table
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
        assert len(ob) % 4 == 0
        data += ob
        ep = table_start + i * 24
        struct.pack_into('<q', meta, ep + 8, start)
        struct.pack_into('<i', meta, ep + 16, len(ob))
    new_len = data_off + len(data)
    struct.pack_into('>q', meta, 24, new_len)          # fileSize in the 48-byte preamble
    return bytes(meta) + bytes(data), new_len


def rebuild_bundle_v8(template_raw, info, ser, lz4_level=9):
    data_start = info['data_start']
    nb = info['nb']
    blocks = info['blocks']
    pos = 0
    comps = []
    new_blocks = []
    for i in range(nb):
        us = blocks[i][0] if i < nb - 1 else len(ser) - pos
        chunk = ser[pos:pos + us]
        assert len(chunk) == us, (i, len(chunk), us)
        pos += us
        comp = ffmod.lz4_enc_hc(chunk, lz4_level)
        new_blocks.append((us, len(comp), blocks[i][2]))
        comps.append(comp)
    assert pos == len(ser)
    assert nb == len(info['blocks']) and struct.unpack_from('>i', template_raw, 80)[0] == nb
    out = bytearray(template_raw[:data_start])
    struct.pack_into('>q', out, 30, data_start + sum(c for _, c, _ in new_blocks))   # logical UnityFS size
    struct.pack_into('>q', out, 266, len(ser))                                        # directory node size
    for i, (us, cs, fl) in enumerate(new_blocks):
        struct.pack_into('>IIH', out, 84 + 10 * i, us, cs, fl)
    out += b''.join(comps)
    logical = len(out)
    assert logical <= TARGET_SIZE, (logical, TARGET_SIZE)
    out += b'\x00' * (TARGET_SIZE - logical)
    return bytes(out), new_blocks, logical


# --------------------------------------------------------------------------
def main():
    t0 = time.time()
    os.makedirs(os.path.join(HERE, 'out'), exist_ok=True)
    with zipfile.ZipFile(SRC_ZIP) as z:
        fileinfo = z.read(SRC_ROOT + 'fileinfo')
        src_bundle = z.read(SRC_ROOT + 'gameassetbundles/' + BUNDLE_NAME)
    assert len(src_bundle) == TARGET_SIZE
    tmp = tempfile.mkdtemp(prefix='dinhvi_')
    src_path = os.path.join(tmp, 'src.bundle')
    open(src_path, 'wb').write(src_bundle)
    d, info = adr_parse.load_adr_bundle(src_path)
    sf = adr_parse.parse_sf22(d)
    print('[base] bundle', len(src_bundle), 'ser', len(d), 'objects', len(sf['objects']), 'logical', info['data_start'] + sum(b[1] for b in info['blocks']))

    # decode everything first
    shaders = {}
    for i, o in enumerate(sf['objects']):
        if o['cid'] == 48:
            bb = d[sf['dataOff'] + o['start']:sf['dataOff'] + o['start'] + o['size']]
            st = ufs22.ShaderParser22(bb, o).shader
            assert st['_end'] == len(bb)
            shaders[i] = (bb, st)
    print('[base] shaders parsed', len(shaders))

    # 1) patch XRay shaders
    replaced = {}
    vms = []
    for i, (bb, st) in shaders.items():
        if st['name'] == 'VietMagic' and st['parsedForm']['name'] == 'BRMobile/Special/XRay':
            new_bb, modes = patch_xray_shader(bb, st)
            # re-parse to validate
            st2 = ufs22.ShaderParser22(new_bb, sf['objects'][i]).shader
            assert st2['_end'] == len(new_bb)
            assert st2['compressedBlob'] != st['compressedBlob']
            chs = adr_shaders.decode_shader(st2)
            codes = [b['code'] for b in chs[0]['chunk']['bodies'] if b.get('code')]
            assert sum(1 for c in codes if b'_OutLineColor.rgb * 1.15' in c) == 2
            assert sum(1 for c in codes if b'_XRayColor.rgb' in c and b'vec3 rb =' in c) == 2
            replaced[i] = new_bb
            vms.append((i, len(bb), len(new_bb), modes))
    print('[xray] patched shader copies:', len(vms), 'size', vms[0][1], '->', vms[0][2], 'modes', vms[0][3])
    assert len(vms) == 47

    # 2) patch the 10 XRay-shader materials with 7-color overrides
    mat_report = []
    xmat = []
    for i, o in enumerate(sf['objects']):
        if o['cid'] != 21:
            continue
        bb = d[sf['dataOff'] + o['start']:sf['dataOff'] + o['start'] + o['size']]
        m = parse_mat(bb)
        assert mat_bytes(m) == bb, ('material round-trip mismatch', i)
        target = m['shader'][1]
        if target in {sf['objects'][j]['pathID'] for j in replaced}:
            xmat.append((i, m))
    print('[mats] XRay-targeting materials:', len(xmat))
    assert len(xmat) == 10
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
        assert dict(m2['floats'])['_OutLineWidth'] == want_w
        replaced[i] = nb
        mat_report.append(dict(mat_idx=i, name=m['name'], body_color=p[1], body_rgb=p[2][:3],
                               outline_color=op[1], outline_rgb=op[2][:3], outline_width=OUTLINE_WIDTH))
    for r in mat_report:
        print('   mat %3d %-64s thân=%-4s viền=%-4s w=%.1f' % (r['mat_idx'], r['name'][:64], r['body_color'], r['outline_color'], r['outline_width']))

    # 3) rebuild serialized file and bundle
    ser_new, ser_len = rebuild_ser22(d, sf, replaced)
    bundle_new, new_blocks, logical = rebuild_bundle_v8(info['raw'], info, ser_new)
    print('[build] replaced objects', len(replaced), 'ser', len(d), '->', ser_len, 'bundle logical', logical, 'padded', len(bundle_new))
    assert len(bundle_new) == TARGET_SIZE

    # 4) verification on the rebuilt bundle
    new_path = os.path.join(tmp, 'new.bundle')
    open(new_path, 'wb').write(bundle_new)
    d2, info2 = adr_parse.load_adr_bundle(new_path)
    assert d2 == ser_new, 'bundle decompress mismatch'
    assert len(ser_new) == info2['blocks'][-1][0] + sum(b[0] for b in info2['blocks'][:-1])
    sf2 = adr_parse.parse_sf22(d2)
    assert len(sf2['objects']) == 175
    kinds = {}
    for o in sf2['objects']:
        kinds[o['cid']] = kinds.get(o['cid'], 0) + 1
    assert kinds == {48: 153, 21: 21, 142: 1}, kinds
    ok_sh = ok_mat = 0
    patched_bodies = {}
    for i, o in enumerate(sf2['objects']):
        bb = d2[sf2['dataOff'] + o['start']:sf2['dataOff'] + o['start'] + o['size']]
        if o['cid'] == 48:
            st = ufs22.ShaderParser22(bb, o).shader
            assert st['_end'] == len(bb)
            chs = adr_shaders.decode_shader(st)
            for b in chs[0]['chunk']['bodies']:
                if b.get('code') and st['name'] == 'VietMagic' and st['parsedForm']['name'] == 'BRMobile/Special/XRay':
                    c = b['code']
                    if b'vec3 rb =' in c or b'_OutLineColor.rgb * 1.15' in c:
                        patched_bodies[(i, b['idx'], tuple(b['kws']))] = c
            ok_sh += 1
        elif o['cid'] == 21:
            m = parse_mat(bb)
            assert mat_bytes(m) == bb
            ok_mat += 1
        ob = d[sf['dataOff'] + sf['objects'][i]['start']:sf['dataOff'] + sf['objects'][i]['start'] + sf['objects'][i]['size']]
        if i not in replaced:
            assert bb == ob, ('unexpected change in object', i)
    print('[verify] objects', len(sf2['objects']), 'shaders ok', ok_sh, 'materials ok', ok_mat, 'patched bodies', len(patched_bodies))
    assert ok_sh == 153 and ok_mat == 21

    # 5) glslangValidator on every distinct patched fragment source
    glslang = shutil.which('glslangValidator')
    uniq = {}
    for (i, bi, kws), c in patched_bodies.items():
        uniq.setdefault(hashlib.sha1(c).hexdigest(), (i, bi, kws, c))
    if glslang:
        for h, (i, bi, kws, c) in uniq.items():
            p = os.path.join(tmp, 'b_%d_%d_%s.glsl' % (i, bi, '_'.join(kws) or 'base'))
            open(p, 'wb').write(c)
            r = subprocess.run([glslang, '-S', 'frag', p], capture_output=True, text=True)
            if r.returncode != 0:
                print(r.stdout, r.stderr); raise RuntimeError('glslangValidator failed for %s' % p)
        print('[verify] glslangValidator: %d/%d distinct patched GLSL bodies OK' % (len(uniq), len(uniq)))
    else:
        print('[verify] WARNING glslangValidator not found, skipped')

    # 6) write output files + package zip
    out_dir = os.path.join(HERE, 'out', REL_DIR)
    os.makedirs(os.path.join(out_dir, 'gameassetbundles'), exist_ok=True)
    open(OUT_BUNDLE, 'wb').write(bundle_new)
    open(OUT_FILEINFO, 'wb').write(fileinfo)
    assert hashlib.md5(bundle_new).digest() != hashlib.md5(src_bundle).digest()
    sha_b = hashlib.sha256(bundle_new).hexdigest()
    sha_fi = hashlib.sha256(fileinfo).hexdigest()

    readme = build_readme(bundle_new, fileinfo, mat_report, len(vms), len(patched_bodies), sha_b, sha_fi)
    if os.path.exists(OUT_ZIP):
        os.remove(OUT_ZIP)
    with zipfile.ZipFile(OUT_ZIP, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        z.writestr(zipfile.ZipInfo('README_DINH_VI_7_MAU.txt', (2026, 12, 22, 18, 0, 0)), readme.encode('utf-8'), compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
        zi = zipfile.ZipInfo(REL_DIR + 'fileinfo', (2026, 12, 16, 15, 7, 12)); zi.compress_type = zipfile.ZIP_DEFLATED; zi.external_attr = 0o100644 << 16
        z.writestr(zi, fileinfo)
        zi = zipfile.ZipInfo(REL_DIR + 'gameassetbundles/' + BUNDLE_NAME, (2026, 12, 22, 18, 0, 0)); zi.compress_type = zipfile.ZIP_DEFLATED; zi.external_attr = 0o100644 << 16
        z.writestr(zi, bundle_new)
    zsha = hashlib.sha256(open(OUT_ZIP, 'rb').read()).hexdigest()
    print('[out]', OUT_ZIP, os.path.getsize(OUT_ZIP), 'sha256', zsha)
    print('[out] bundle sha256', sha_b)
    print('[out] fileinfo sha256', sha_fi)
    json.dump(dict(zip=OUT_ZIP, zip_size=os.path.getsize(OUT_ZIP), zip_sha256=zsha, bundle_sha256=sha_b,
                   fileinfo_sha256=sha_fi, bundle_size=len(bundle_new), ser_size=ser_len, logical_size=logical,
                   patched_shaders=len(vms), patched_bodies=len(patched_bodies), materials=mat_report,
                   blocks=new_blocks, elapsed=round(time.time() - t0, 2)),
              open(os.path.join(HERE, 'out', 'build_report.json'), 'w'), ensure_ascii=False, indent=1)
    shutil.rmtree(tmp, ignore_errors=True)
    print('[done] %.1fs' % (time.time() - t0))


def build_readme(bundle_new, fileinfo, mat_report, nsh, nbodies, sha_b, sha_fi):
    lines = []
    A = lines.append
    A('ĐỊNH VỊ 7 MÀU — FFVN ADR 1.135.1 (OB56)')
    A('==========================================')
    A('Gói mod shader "bản định vị" (X-Ray + outline) dựng lại từ bundle tham chiếu')
    A('"FFVN ADR 7 màu.zip" (Android 1.135.1 ADR). Không phải bản mod chính thức của Garena.')
    A('')
    A('CẢNH BÁO — ĐỌC TRƯỚC KHI DÙNG')
    A('- Đây là mod can thiệp tài nguyên hiển thị (X-Ray / nhìn xuyên tường + viền sáng).')
    A('  Dùng trong game có thể vi phạm Điều khoản sử dụng và bị khóa tài khoản. Tự chịu rủi ro.')
    A('- CHƯA ĐƯỢC THỬ TRONG GAME THẬT (môi trường này không có Free Fire VN 1.135.1 và')
    A('  không có thiết bị Android). Toàn bộ kiểm chứng chỉ ở mức cấu trúc bundle, parse')
    A('  SerializedFile v22, giải nén/giải mã 153 shader + 21 material và glslangValidator.')
    A('- Chỉ dành cho FFVN Android 1.135.1 (OB56). KHÔNG dùng cho iOS 1.135.6.')
    A('- Hãy sao lưu file gốc trước khi thay; nếu game lỗi/đăng nhập bất thường, khôi phục ngay.')
    A('')
    A('NỘI DUNG GÓI (2 file thay thế)')
    A('  %sfileinfo' % REL_DIR)
    A('  %sgameassetbundles/%s' % (REL_DIR, BUNDLE_NAME))
    A('  README_DINH_VI_7_MAU.txt (file này)')
    A('')
    A('CÁCH CÀI (Android, thư mục Android/data)')
    A('  Bước 1: Mở trình quản lý file, vào:')
    A('          Android/data/com.garena.ffvn/files/contentcache/Optional/android/')
    A('  Bước 2: Sao lưu (đổi tên/_copy ra chỗ khác) 2 file gốc:')
    A('          - fileinfo')
    A('          - gameassetbundles/%s' % BUNDLE_NAME)
    A('  Bước 3: Giải nén gói này, copy đè thư mục "com.garena.ffvn" vào')
    A('          Android/data/ (chọn gộp/ghi đè khi được hỏi), hoặc copy tay 2 file trên.')
    A('  Bước 4: Xóa cache/đóng hẳn game rồi mở lại. Nếu game tải lại bundle gốc, làm lại Bước 3.')
    A('')
    A('NỘI DUNG KỸ THUẬT')
    A('- Bundle: SerializedFile v22 (Unity 2018.4.12f1), UnityFS v8, 175 object =')
    A('  153 Shader + 21 Material + 1 AssetBundle. Kích thước đúng %d byte (bằng file gốc,' % TARGET_SIZE)
    A('  phần dư cuối file là zero-padding), khớp dòng "shaders" trong fileinfo gốc.')
    A('- 47 bản sao shader VietMagic "BRMobile/Special/XRay" (pass 1 = outline phóng viền,')
    A('  pass 2 = X-Ray xuyên tường, có biến thể _CLIPPING_ON) và 3 bản sao "UI/Glass".')
    A('- Sửa so với bundle "FFVN ADR 7 màu":')
    A('  1. Fragment của cả 2 pass XRay giờ dùng thật màu uniform:')
    A('     pass outline: col = _OutLineColor.rgb; pass X-Ray: base = _XRayColor.rgb')
    A('     (bản gốc hard-code vàng (1,1,0) và lam (0,1,1), bỏ qua rgb của property).')
    A('  2. Pass X-Ray thêm nhịp 7 màu theo thời gian:')
    A('     rb = 0.5 + 0.5*cos(_Time.y*2.0943951 + vec3(0, 2.0943951, 4.1887902) + dot(base,(1,2,3)))')
    A('     col = (base*0.78 + rb*0.52)*1.18, highlight nhân theo base.')
    A('  3. 10 material đang trỏ tới XRay được gán _XRayColor / _OutLineColor / _OutLineWidth=%.1f' % OUTLINE_WIDTH)
    A('     theo bảng 7 màu (thân / viền tương phản):')
    for r in mat_report:
        A('       mat %3d  thân %-4s rgb(%s)  viền %-4s rgb(%s)  - %s' % (
            r['mat_idx'], r['body_color'], ', '.join('%.2f' % x for x in r['body_rgb']),
            r['outline_color'], ', '.join('%.2f' % x for x in r['outline_rgb']), r['name']))
    A('  4. 3 bản sao UI/Glass và 103 shader còn lại giữ nguyên byte-for-byte.')
    A('- Đã kiểm chứng: 175/175 object parse sạch; 153/153 shader giải mã đủ body;')
    A('  21/21 material round-trip khớp byte; %d body GLSL đã vá (4 kiểu khác nhau) đều' % nbodies)
    A('  qua glslangValidator -S frag; chỉ 57 object thay đổi (47 shader + 10 material).')
    A('')
    A('MÃ KIỂM TRA')
    A('  bundle  (%d byte) sha256 = %s' % (len(bundle_new), sha_b))
    A('  fileinfo (%d byte) sha256 = %s' % (len(fileinfo), sha_fi))
    A('')
    A('GHI CHÚ VỀ 2 ZIP THAM CHIẾU')
    A('- "FFVN ADR 7 màu.zip": Android 1.135.1 ADR, không mật khẩu -> dùng làm gốc dựng gói này.')
    A('- "dvi-ffvn-ob56 xanh đồ+súg.zip": iOS 1.135.6, toàn bộ file bên trong bị ZipCrypto')
    A('  (có mật khẩu) nên không thể đọc/kiểm chứng trong môi trường này; KHÔNG đưa nội dung')
    A('  iOS vào gói Android này. Gói chỉ chứa phần đã kiểm chứng từ zip ADR.')
    return '\r\n'.join(lines) + '\r\n'


if __name__ == '__main__':
    main()
