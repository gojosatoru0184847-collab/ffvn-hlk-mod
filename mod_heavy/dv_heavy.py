#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Shared helpers cho heavy "Dinh Vi 7 Mau" (xanh đồ + súng) gói FFVN 1.131.3.

Pipeline:
  - main shaders bundle (contentcache) -> copy từ mod_cc/out (đã vá 47 slot XRay + 10 material)
  - optionalavatarres_commonab_shader -> thay 14 slot shader XRay bằng object XRay (từ mod_adr/out)
  - optionalab_avatar_* (46,48,51,53) -> vật liệu nông (non-VFX) với shader trỏ tới
    main/common shader bundle được: shader pid -> XRay pid (giữ pid nếu đã là XRay),
    thêm _XRayColor / _OutLineColor / _OutLineWidth=2.5 theo bảng 7 màu (body=PALETTE[k%7],
    outline=PALETTE[(k+3)%7]).
  - optionalab_weapon_* / optionalab_legendweapon_* -> cùng quy tắc với target MAIN.
Bundle đầu ra được pad zero về đúng kích thước gốc (giữ fileinfo hợp lệ).
"""
import sys, os, struct, collections

HERE = os.path.dirname(os.path.abspath(__file__))
for p in (os.path.join(HERE, '..', 'mod_adr', 'lib'),
          '/storage/emulated/0/Download/Zalo/Shaderffvn/tool/mod_cc'):
    if p not in sys.path:
        sys.path.insert(0, p)
import dv_lib
import adr_parse
import build_dinhvi7mau_cc as B

ZALO = '/storage/emulated/0/Download/Zalo'

# 47 slot XRay của bản 1.131.3 (pathID trùng với 1.135.1)
XRAY_INDICES = [0, 10, 12, 16, 18, 19, 20, 21, 25, 33, 35, 38, 41, 47, 55, 58, 60, 61,
                 64, 67, 74, 76, 79, 81, 85, 90, 92, 96, 98, 110, 114, 115, 119, 121,
                 123, 124, 127, 128, 140, 142, 143, 144, 151, 159, 165, 170, 171]

# 7 màu (body / outline tương phản)
PALETTE = [('Do',   (1.00, 0.12, 0.12, 1.0)),
           ('Cam',  (1.00, 0.48, 0.04, 1.0)),
           ('Vang', (1.00, 0.90, 0.10, 1.0)),
           ('Luc',  (0.12, 1.00, 0.28, 1.0)),
           ('Lam',  (0.10, 0.72, 1.00, 1.0)),
           ('Cham', (0.38, 0.42, 1.00, 1.0)),
           ('Tim',  (0.76, 0.28, 1.00, 1.0))]
OUTLINE_WIDTH = 2.5

MAIN_CAB_ID = '1dc8d26be8722a766953ce9d8a444e8c'
COMMON_CAB_ID = '88002acb86723c32269b375ebf7fc438'

VFX_RE = ('ArtVFX', 'Particle', 'Particles', 'UIFX', 'VFX', 'Scroll', 'DiffuseMask',
          'Glow', 'Trail', 'Additive', 'Distort', 'Hologram', 'Fresnel', 'Dissolve',
          'Flare', 'Lightning', 'Spark', 'Flash', 'Beam', 'Shine', 'Splash', 'Fire',
          'Smoke', 'Energy', 'UI')


def is_vfx(name):
    n = (name or '').lower()
    return any(w.lower() in n for w in VFX_RE)


def ext_target(path):
    p = (path or '').lower()
    if MAIN_CAB_ID in p:
        return 'MAIN'
    if COMMON_CAB_ID in p:
        return 'COMMON'
    if 'library' in p:
        return 'BUILTIN'
    return 'OTHER'


def is_sf17(ser):
    return len(ser) >= 20 and struct.unpack_from('>I', ser, 8)[0] == 17 and ser[16] == 0


def load_sf_files(raw):
    """Load UnityFS bundle; return (files, info)."""
    return dv_lib.load_bundle(raw)


def parse_sf_ser(ser):
    if is_sf17(ser):
        return dv_lib.parse_sf17(ser), True
    if ser[48:59] == b'2018.4.12f1':
        return adr_parse.parse_sf22(ser), False
    raise ValueError('unsupported SF version: %r' % ser[48:60])


def sf17_obj(d, sf, i):
    return dv_lib.sf17_obj(d, sf, i)


def parse_mat_of(ser, sf, is17, i):
    if is17:
        bb = sf17_obj(ser, sf, i)
        return dv_lib.parse_mat17(bb)
    bb = B.obj_bytes_of(ser, sf, i)
    return B.parse_mat(bb)


def mat_bytes_of(m, is17):
    if is17:
        return dv_lib.mat_bytes17(m)
    return B.mat_bytes(m)


def add_xray_props(m, k):
    body = PALETTE[k % len(PALETTE)][1]
    outline = PALETTE[(k + 3) % len(PALETTE)][1]
    dv_lib.set_color(m, '_XRayColor', body)
    dv_lib.set_color(m, '_OutLineColor', outline)
    dv_lib.set_float(m, '_OutLineWidth', OUTLINE_WIDTH)


class Shared:
    """Shared shader maps: XRay pids, XRay object bytes, shader names."""

    def __init__(self):
        self._load()

    def _load(self):
        # main stock shaders bundle (contentcache)
        raw = open(os.path.join(ZALO, 'contentcache', 'Optional', 'android', 'gameassetbundles',
                                 'shaders.aAAwqINVg4UjewnSTrS0QWMxEE8~3D'), 'rb').read()
        files, info = dv_lib.load_bundle(raw)
        ser = files[0]
        sf = adr_parse.parse_sf22(ser)
        self.main_sh_name = {}
        for i, o in enumerate(sf['objects']):
            if o['cid'] == 48:
                st = B.shader_info(B.obj_bytes_of(ser, sf, i), o)
                self.main_sh_name[o['pathID']] = st['parsedForm']['name']
        self.main_xray_pids = set(sf['objects'][i]['pathID'] for i in XRAY_INDICES)
        # donor XRay object bytes (mod_adr/out)
        dpath = os.path.join(ZALO, 'Shaderffvn', 'tool', 'mod_adr', 'out', 'com.garena.ffvn',
                              'files', 'contentcache', 'Optional', 'android', 'gameassetbundles',
                              'shaders.aAAwqINVg4UjewnSTrS0QWMxEE8~3D')
        dfiles, dinfo = dv_lib.load_bundle(open(dpath, 'rb').read())
        dser = dfiles[0]
        dsf = adr_parse.parse_sf22(dser)
        self.xray_bytes = {}
        for i in XRAY_INDICES:
            o = dsf['objects'][i]
            pid = o['pathID']
            assert pid in self.main_xray_pids, (pid, 'XRay pid not in main')
            self.xray_bytes[pid] = B.obj_bytes_of(dser, dsf, i)
        # commonab_shader (contentcache)
        cpath = os.path.join(ZALO, 'contentcache', 'Optional', 'android', 'optionalavatarres',
                              'gameassetbundles', 'optionalavatarres_commonab_shader.seYKc3LvmHtTXWdAZcHfkt~2F~2BnRw~3D')
        cfiles, cinfo = dv_lib.load_bundle(open(cpath, 'rb').read())
        cser = cfiles[0]
        csf = adr_parse.parse_sf22(cser)
        self.common_sh_name = {}
        for i, o in enumerate(csf['objects']):
            if o['cid'] == 48:
                st = B.shader_info(B.obj_bytes_of(cser, csf, i), o)
                self.common_sh_name[o['pathID']] = st['parsedForm']['name']
        self.common_xray_pids = set(p for p in self.main_xray_pids if p in self.common_sh_name)
        # deterministic remap target: first XRay pid (by index order)
        self.main_xray_pid = sf['objects'][XRAY_INDICES[0]]['pathID']
        if self.common_xray_pids:
            self.common_xray_pid = sorted(self.common_xray_pids)[0]
        else:
            raise RuntimeError('no XRay pids in commonab_shader')

    # -- convenience --
    def xray_pid_for(self, tgt):
        if tgt == 'MAIN':
            return self.main_xray_pid
        return self.common_xray_pid


def load_bundle_ctx(path):
    raw = open(path, 'rb').read()
    files, info = dv_lib.load_bundle(raw)
    ser = files[0]
    sf, is17 = parse_sf_ser(ser)
    if is17:
        ext = [e[3] for e in sf['externals']]
    else:
        ext = [e['path'] for e in dv_lib.parse_ext22(ser, sf)]
    return dict(raw=raw, files=files, info=info, ser=ser, sf=sf, is17=is17, ext=ext)


def plan_bundle(ctx, sh, stats=None):
    """Plan patches for a bundle (v6 SF17 or v22 SF22).

    Returns (replaced, matreps, n_solid) where:
      replaced: {obj_idx: new object bytes}
      matreps: list of report dicts for materials that received XRay props
    """
    ser, sf, is17, ext = ctx['ser'], ctx['sf'], ctx['is17'], ctx['ext']
    replaced = {}
    matreps = []
    k = 0
    n_solid = 0
    for i, o in enumerate(sf['objects']):
        if o['cid'] != 21:
            continue
        m = parse_mat_of(ser, sf, is17, i)
        fid, spid = m['shader']
        # resolve target bundle
        if fid == 0:
            tgt = 'SELF'
        elif 1 <= fid <= len(ext):
            tgt = ext_target(ext[fid - 1])
        else:
            tgt = None
        sname = None
        if tgt == 'MAIN':
            sname = sh.main_sh_name.get(spid)
        elif tgt == 'COMMON':
            sname = sh.common_sh_name.get(spid)
        elif tgt == 'SELF':
            # self-contained shader: sname cannot be resolved cheaply (v17/v22 parsers);
            # decide by material name only
            pass
        if is_vfx(m['name']) or is_vfx(sname):
            continue
        # solid material
        if tgt in ('MAIN', 'COMMON'):
            xray_set = sh.main_xray_pids if tgt == 'MAIN' else sh.common_xray_pids
            if spid not in xray_set:
                # remap shader to an XRay pid in the target bundle
                m['shader'] = (fid, sh.xray_pid_for(tgt))
            # verify pid now XRay
            newpid = m['shader'][1]
            assert newpid in (sh.main_xray_pids if tgt == 'MAIN' else sh.common_xray_pids), (newpid, tgt)
            add_xray_props(m, k)
            nb = mat_bytes_of(m, is17)
            replaced[i] = nb
            matreps.append(dict(mat_idx=i, name=m['name'], target=tgt, shader_pid=newpid,
                                 action='remap' if spid not in xray_set else 'keep_xray',
                                 body_rgb=PALETTE[k % len(PALETTE)][1],
                                 outline_rgb=PALETTE[(k + 3) % len(PALETTE)][1]))
            k += 1
            n_solid += 1
        elif tgt == 'SELF':
            # find self-contained shader object
            sidx = None
            for j, oo in enumerate(sf['objects']):
                if oo['cid'] == 48 and oo['pathID'] == spid:
                    sidx = j
                    break
            if sidx is not None and spid in sh.xray_bytes:
                replaced[sidx] = sh.xray_bytes[spid]
                add_xray_props(m, k)
                nb = mat_bytes_of(m, is17)
                replaced[i] = nb
                matreps.append(dict(mat_idx=i, name=m['name'], target='SELF', shader_pid=spid,
                                     action='self_xray', body_rgb=PALETTE[k % len(PALETTE)][1],
                                     outline_rgb=PALETTE[(k + 3) % len(PALETTE)][1]))
                k += 1
                n_solid += 1
            # else: leave untouched (rare)
    return replaced, matreps, n_solid


# shader "đồ" dùng chung trong commonab: thay bằng XRay để mọi material nhân vật
# (kể cả nhân vật mặc định ở bundle avatar không có trong máy) đều hiện XRay.
# KHÔNG đưa VFX/particle/UI vào đây (quad XRay sẽ phủ kín màn hình).
EXTRA_SOLID_SHADERS = (
    'BRMobile/Fur',
    'BRMobile/Diffuse',
    'BRMobile/CutOffTwoSidesColor',
    'BRMobile/DiffuseColor',
    'BRMobile/Bumped Specular',
    'BRMobile/VertexLit',
    'BRMobile/DiffuseColorNoReceiveShadow',
    'BRMobile/CutOffColor',
    'BRMobile/CutOffVertexLit',
    'BRMobile/Bumped Diffuse',
    'Legacy Shaders/Diffuse',
)


def patch_shader_objects_to_xray(ctx, sh, stats=None):
    """For commonab_shader: replace XRay-slot shader objects and solid shared shaders."""
    ser, sf = ctx['ser'], ctx['sf']
    replaced = {}
    n = 0
    for i, o in enumerate(sf['objects']):
        if o['cid'] == 48 and o['pathID'] in sh.xray_bytes:
            replaced[i] = sh.xray_bytes[o['pathID']]
            n += 1
    # extra solid shaders (by name) -> generic XRay object bytes
    generic = sh.xray_bytes[sh.main_xray_pid]
    n_extra = 0
    for i, o in enumerate(sf['objects']):
        if o['cid'] != 48 or i in replaced:
            continue
        st = B.shader_info(B.obj_bytes_of(ser, sf, i), o)
        if st['parsedForm']['name'] in EXTRA_SOLID_SHADERS:
            replaced[i] = generic
            n_extra += 1
    return replaced, n + n_extra


def rebuild_ctx_ser(ctx, replaced):
    """Rebuild SerializedFile from replaced object bytes. Returns new ser (bytes)."""
    ser, sf = ctx['ser'], ctx['sf']
    is17 = ctx['is17']
    if is17:
        new_ser, _, _ = dv_lib.rebuild_sf17(ser, sf, replaced)
    else:
        new_ser, _ = B.rebuild_ser22(ser, sf, replaced)
    return new_ser


def rebuild_bundle_fit(info, files, target_size, chunk_seq=((131072, 12), (131072, 9), (65536, 12), (262144, 12), (131072, 12))):
    """Rebuild UnityFS and pad to target_size. files: new node files."""
    for chunk, lvl in chunk_seq:
        try:
            nb, ni = dv_lib.rebuild_bundle(info, files, chunk=chunk, level=lvl,
                                           target_size=target_size, allow_raw_blocks=True)
        except Exception:
            continue
        if len(nb) <= target_size:
            return nb, ni
    raise RuntimeError('cannot fit bundle into %d bytes' % target_size)


def verify_bundle(nb, orig_ctx, replaced, matreps, sh):
    """Reload rebuilt bundle and verify structure. Returns report dict."""
    files2, info2 = dv_lib.load_bundle(nb)
    assert len(files2) == len(orig_ctx['files']), 'node count mismatch'
    for j in range(len(files2)):
        if replaced and j == 0:
            expected_ser = rebuild_ctx_ser(orig_ctx, replaced)
            assert files2[j] == expected_ser, ('node 0 (SerializedFile) mismatch')
        else:
            assert files2[j] == orig_ctx['files'][j], ('node %d changed' % j)
    ser2 = files2[0]
    sf2, is17 = parse_sf_ser(ser2)
    assert len(sf2['objects']) == len(orig_ctx['sf']['objects']), 'object count mismatch'
    orig_pids = [o['pathID'] for o in orig_ctx['sf']['objects']]
    new_pids = [o['pathID'] for o in sf2['objects']]
    assert orig_pids == new_pids, 'pathID order changed'
    for i in range(len(sf2['objects'])):
        bb2 = sf17_obj(ser2, sf2, i) if is17 else B.obj_bytes_of(ser2, sf2, i)
        if i in replaced:
            assert bb2 == replaced[i], ('replaced object %d mismatch' % i)
        else:
            bb0 = sf17_obj(orig_ctx['ser'], orig_ctx['sf'], i) if is17 else B.obj_bytes_of(orig_ctx['ser'], orig_ctx['sf'], i)
            assert bb2 == bb0, ('untouched object %d changed' % i)
    for r in matreps:
        i = r['mat_idx']
        bb = sf17_obj(ser2, sf2, i) if is17 else B.obj_bytes_of(ser2, sf2, i)
        m = parse_mat_of(ser2, sf2, is17, i)
        d = dict(m['colors'])
        for got, want in ((d['_XRayColor'], r['body_rgb']), (d['_OutLineColor'], r['outline_rgb'])):
            assert all(abs(a - b) < 1e-6 for a, b in zip(got, want)), ('color mismatch at %d: %r vs %r' % (i, got, want))
        assert abs(dict(m['floats'])['_OutLineWidth'] - OUTLINE_WIDTH) < 1e-6, ('_OutLineWidth mismatch at %d' % i)
        assert m['shader'][1] == r['shader_pid'], ('material shader pid mismatch at %d' % i)
    return dict(ok=True, objects=len(sf2['objects']))
