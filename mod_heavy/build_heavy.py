#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Build heavy "Dinh Vi 7 Mau" (xanh đồ + súng) gói cho FFVN Android 1.131.3
từ cache contentcache/Optional/android. Xem dv_heavy.py."""
import sys, os, json, hashlib, time, shutil, struct
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import dv_heavy
import dv_lib

ZALO = '/storage/emulated/0/Download/Zalo'
SRC = os.path.join(ZALO, 'contentcache', 'Optional', 'android')
OUTROOT = os.path.join(HERE, 'out', 'com.garena.ffvn', 'files', 'contentcache', 'Optional', 'android')
REPORT = os.path.join(HERE, 'out', 'build_report.json')

MAIN_BUNDLE = 'shaders.aAAwqINVg4UjewnSTrS0QWMxEE8~3D'
MAIN_SRC = os.path.join(SRC, 'gameassetbundles', MAIN_BUNDLE)
COMMON_SH = 'optionalavatarres_commonab_shader.seYKc3LvmHtTXWdAZcHfkt~2F~2BnRw~3D'
AVATAR_DIR = os.path.join(SRC, 'optionalavatarres', 'gameassetbundles')
GEN_DIR = os.path.join(SRC, 'gameassetbundles')

def copy_file(src, dst):
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    shutil.copyfile(src, dst)

def build_one(path, sh, stats):
    """Load bundle at path, plan patches, rebuild padded to stock size, verify, write out."""
    raw = open(path, 'rb').read()
    ctx = dv_heavy.load_bundle_ctx(path)
    replaced, matreps, n_solid = dv_heavy.plan_bundle(ctx, sh)
    note = ''
    if replaced:
        new_ser = dv_heavy.rebuild_ctx_ser(ctx, replaced)
        new_files = [new_ser] + list(ctx['files'][1:])
        nb, ni = dv_heavy.rebuild_bundle_fit(ctx['info'], new_files, target_size=len(raw))
        rep = dv_heavy.verify_bundle(nb, ctx, replaced, matreps, sh)
        dst = os.path.join(OUTROOT, os.path.relpath(path, SRC))
        copy_file(path, dst)  # placeholder to create dirs; then overwrite below
        with open(dst, 'wb') as f:
            f.write(nb)
        stats['bundles'].append(dict(file=os.path.basename(path), sfver=('v17' if ctx['is17'] else 'v22'),
                                      objs=len(ctx['sf']['objects']), mats=len(ctx['sf']['objects'] and [o for o in ctx['sf']['objects'] if o['cid'] == 21]),
                                      solid_mats=n_solid, replaced_objs=len(replaced),
                                      target_size=len(raw), logical=len(nb), fit='ok'))
        stats['total_solid'] += n_solid
        for r in matreps:
            stats['mat_reports'].append(r)
    else:
        copy_file(path, os.path.join(OUTROOT, os.path.relpath(path, SRC)))
        stats['bundles'].append(dict(file=os.path.basename(path), sfver=('v17' if ctx['is17'] else 'v22'),
                                      objs=len(ctx['sf']['objects']), mats=0, solid_mats=0,
                                      replaced_objs=0, target_size=len(raw), logical=len(raw), fit='copied'))
    return ctx

def main():
    sh = dv_heavy.Shared()
    stats = dict(bundles=[], mat_reports=[], total_solid=0)
    # clean output
    if os.path.exists(os.path.join(HERE, 'out')):
        shutil.rmtree(os.path.join(HERE, 'out'))
    os.makedirs(OUTROOT, exist_ok=True)
    # 1) fileinfo (stock)
    copy_file(os.path.join(SRC, 'fileinfo'), os.path.join(OUTROOT, 'fileinfo'))
    # 2) main shaders bundle from mod_cc/out (đã vá 47 slot XRay + 10 material)
    src_main = os.path.join(HERE, '..', 'mod_cc', 'out', 'com.garena.ffvn', 'files', 'contentcache', 'Optional', 'android', 'gameassetbundles', MAIN_BUNDLE)
    copy_file(src_main, os.path.join(OUTROOT, 'gameassetbundles', MAIN_BUNDLE))
    # 3) weapon / legendweapon bundles
    for f in sorted(os.listdir(GEN_DIR)):
        if f.startswith(('optionalab_weapon_', 'optionalab_legendweapon_')):
            try:
                build_one(os.path.join(GEN_DIR, f), sh, stats)
            except ValueError as e:
                print('SKIP', f, e)
            except Exception as e:
                print('ERROR', f, type(e).__name__, str(e)[:120])
    # 4) avatar bundles (4 present)
    for f in sorted(os.listdir(AVATAR_DIR)):
        if f.startswith('optionalab_avatar_'):
            try:
                build_one(os.path.join(AVATAR_DIR, f), sh, stats)
            except Exception as e:
                print('ERROR avatar', f, type(e).__name__, str(e)[:120])
    # 5) commonab_shader: replace 14 XRay slot shader objects
    common_path = os.path.join(AVATAR_DIR, COMMON_SH)
    raw = open(common_path, 'rb').read()
    ctx = dv_heavy.load_bundle_ctx(common_path)
    replaced, n = dv_heavy.patch_shader_objects_to_xray(ctx, sh)
    print('commonab: replaced shader objects', n, 'of', sum(1 for o in ctx['sf']['objects'] if o['cid'] == 48))
    if replaced:
        new_ser = dv_heavy.rebuild_ctx_ser(ctx, replaced)
        new_files = [new_ser] + list(ctx['files'][1:])
        nb, ni = dv_heavy.rebuild_bundle_fit(ctx['info'], new_files, target_size=len(raw))
        dv_heavy.verify_bundle(nb, ctx, replaced, [], sh)
        dst = os.path.join(OUTROOT, 'optionalavatarres', 'gameassetbundles', COMMON_SH)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        with open(dst, 'wb') as f:
            f.write(nb)
        print('commonab rebuilt: ser %d -> %d, bundle %d (stock %d)' % (len(ctx['ser']), len(new_ser), len(nb), len(raw)))
    else:
        copy_file(common_path, os.path.join(OUTROOT, 'optionalavatarres', 'gameassetbundles', COMMON_SH))
    # report
    report = dict(total_solid=stats['total_solid'],
                  bundles=stats['bundles'],
                  mat_reports=stats['mat_reports'],
                  main_bundle=MAIN_BUNDLE,
                  commonab=COMMON_SH,
                  elapsed_note='built from contentcache 1.131.3')
    with open(REPORT, 'w') as f:
        json.dump(report, f, ensure_ascii=False, indent=1)
    print('total solid materials:', stats['total_solid'])
    print('bundles:', len(stats['bundles']))
    for b in stats['bundles']:
        print('  %-52s objs=%-5d solid=%-4d replaced=%-3d fit=%s' % (b['file'][:52], b['objs'], b['solid_mats'], b['replaced_objs'], b['fit']))

if __name__ == '__main__':
    main()
