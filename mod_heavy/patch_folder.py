#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Tool mod tổng quát: vá XRay 7 màu cho mọi bundle trong một thư mục.

Ví dụ:
  python3 patch_folder.py /sdcard/Download/avatar_all --zip /sdcard/Download/HLK_avatar_xray.zip
  python3 patch_folder.py /sdcard/Download/gloo --out /sdcard/Download/gloo_out --limit 2

Quy tắc:
- Material "nông" (không phải VFX/particle/scroll/glow) trỏ tới bundle shader chính
  hoặc commonab -> gán shader XRay + _XRayColor / _OutLineColor / _OutLineWidth.
- Bundle được dựng lại và zero-pad về ĐÚNG kích thước gốc.
- Bundle không parse được (SF 2022.3.47f1, LZ4 lỗi...) được giữ nguyên và ghi vào report.
"""
import argparse, json, os, sys, zipfile, hashlib, time

HERE = os.path.dirname(os.path.abspath(__file__))
for p in (HERE, os.path.join(HERE, '..', 'mod_adr', 'lib'), os.path.join(HERE, '..', 'mod_cc')):
    if p not in sys.path:
        sys.path.insert(0, p)
import dv_lib
import dv_heavy


def is_unityfs(path):
    try:
        with open(path, 'rb') as f:
            return f.read(8).startswith(b'UnityFS')
    except OSError:
        return False


def sha256(b):
    return hashlib.sha256(b).hexdigest()


def patch_one(path, sh, out_path, rel):
    raw = open(path, 'rb').read()
    rec = dict(file=rel, size=len(raw), status=None, solid=0, replaced=0, error=None)
    try:
        ctx = dv_heavy.load_bundle_ctx(path)
        replaced, matreps, n_solid = dv_heavy.plan_bundle(ctx, sh)
    except Exception as e:
        rec['status'] = 'skipped'
        rec['error'] = '%s: %s' % (type(e).__name__, str(e)[:160])
        return raw, rec
    if not replaced:
        rec['status'] = 'unchanged'
        return raw, rec
    new_ser = dv_heavy.rebuild_ctx_ser(ctx, replaced)
    nb, ni = dv_heavy.rebuild_bundle_fit(ctx['info'], [new_ser] + list(ctx['files'][1:]), target_size=len(raw))
    dv_heavy.verify_bundle(nb, ctx, replaced, matreps, sh)
    rec.update(status='patched', solid=n_solid, replaced=len(replaced), sha256=sha256(nb))
    return nb, rec


def main():
    ap = argparse.ArgumentParser(description='Vá XRay 7 màu cho mọi bundle trong thư mục')
    ap.add_argument('src', help='thư mục chứa bundle (UnityFS)')
    ap.add_argument('--out', help='thư mục ghi kết quả (mặc định: <src>_xray)')
    ap.add_argument('--zip', help='đóng kết quả thành zip')
    ap.add_argument('--limit', type=int, help='chỉ xử lý N bundle đầu (để thử)')
    ap.add_argument('--dry-run', action='store_true', help='chỉ liệt kê, không vá')
    a = ap.parse_args()
    src = os.path.abspath(a.src)
    out = os.path.abspath(a.out) if a.out else src.rstrip('/') + '_xray'
    paths = []
    for dp, dn, fn in os.walk(src):
        for f in sorted(fn):
            p = os.path.join(dp, f)
            if is_unityfs(p):
                paths.append(p)
    paths.sort()
    if a.limit:
        paths = paths[:a.limit]
    print('tìm thấy %d bundle UnityFS trong %s' % (len(paths), src))
    if a.dry_run:
        for p in paths:
            print('  ', os.path.relpath(p, src))
        return
    sh = dv_heavy.Shared()
    os.makedirs(out, exist_ok=True)
    report = []
    t0 = time.time()
    for n, p in enumerate(paths, 1):
        rel = os.path.relpath(p, src)
        dst = os.path.join(out, rel)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        data, rec = patch_one(p, sh, dst, rel)
        with open(dst, 'wb') as f:
            f.write(data)
        report.append(rec)
        print('[%d/%d] %-60s %-9s solid=%-4d replaced=%-4d %s' % (
            n, len(paths), rel[-60:], rec['status'], rec['solid'], rec['replaced'], rec['error'] or ''), flush=True)
    n_ok = sum(1 for r in report if r['status'] == 'patched')
    print('\nxong: %d/%d bundle vá, %d bỏ qua, %d không đổi · %.1fs' % (
        n_ok, len(report), sum(1 for r in report if r['status'] == 'skipped'),
        sum(1 for r in report if r['status'] == 'unchanged'), time.time() - t0))
    rep_path = os.path.join(out, 'patch_report.json')
    with open(rep_path, 'w') as f:
        json.dump(report, f, ensure_ascii=False, indent=1)
    print('report:', rep_path)
    if a.zip:
        zp = os.path.abspath(a.zip)
        with zipfile.ZipFile(zp, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
            for r in report:
                if r['status'] in ('patched', 'unchanged'):
                    p = os.path.join(out, r['file'])
                    zi = zipfile.ZipInfo(r['file'], date_time=(2026, 1, 1, 0, 0, 0))
                    zi.compress_type = zipfile.ZIP_DEFLATED
                    zi.external_attr = 0o600 << 16
                    z.writestr(zi, open(p, 'rb').read())
        print('zip:', zp, os.path.getsize(zp))


if __name__ == '__main__':
    main()
