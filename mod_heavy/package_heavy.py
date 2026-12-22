#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Package the heavy gói (xanh đồ + súng) + regenerate 2 gói shader-only."""
import os, sys, json, hashlib, zipfile, shutil

HERE = os.path.dirname(os.path.abspath(__file__))
ZALO = '/storage/emulated/0/Download/Zalo'

def sha256_file(p):
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()

def make_readme(lines):
    return '\r\n'.join(lines) + '\r\n'

def readme_shader_only(name, base_desc, facts):
    L = []
    A = L.append
    A('ĐỊNH VỊ 7 MÀU — ' + name)
    A('==============================================================')
    A(base_desc)
    A('Thương hiệu: HLK mod (hoanglam)')
    A('')
    A('NỘI DUNG GÓI')
    A('  com.garena.ffvn/files/contentcache/Optional/android/fileinfo')
    A('  com.garena.ffvn/files/contentcache/Optional/android/gameassetbundles/<bundle>')
    A('  README_' + name + '.txt (file này)')
    A('')
    A('CẢNH BÁO')
    A('- Mod can thiệp tài nguyên hiển thị (nhìn xuyên tường + viền sáng). Dùng trong game')
    A('  có thể vi phạm Điều khoản và bị khóa tài khoản. Tự chịu rủi ro.')
    A('- CHƯA ĐƯỢC THỬ TRONG GAME THẬT (môi trường này không có thiết bị Android /')
    A('  FFVN 1.135.1 / 1.131.3). Toàn bộ kiểm chứng chỉ ở mức cấu trúc bundle, parse')
    A('  SerializedFile, giải mã GLSL và glslangValidator.')
    A('- Không có nội dung nào từ zip DVI bị khóa mật khẩu; không có anti-ban.')
    A('')
    A('KỸ THUẬT')
    for l in facts:
        A(l)
    A('')
    A('GHI CHÚ VỀ NGUỒN')
    A('- Gốc: contentcache/Optional/android (FFVN Android 1.131.3).')
    A('- Shader XRay 7 màu: từ gói DinhVi7Mau_FFVN_ADR_1.135.1 (bản 1.135.1),')
    A('  gắn vào đúng 47 slot/pathID tương ứng của bundle 1.131.3 (pathID trùng khớp).')
    A('- Không dùng nội dung zip DVI (bị khóa ZipCrypto).')
    return make_readme(L)

def zip_dir_files(src_root, out_zip, readme_name, rels, readme_lines):
    # timestamp cố định để zip có hash ổn định giữa các lần build
    STAMP = (2026, 1, 1, 0, 0, 0)

    def put(z, name, data):
        zi = zipfile.ZipInfo(name, date_time=STAMP)
        zi.compress_type = zipfile.ZIP_DEFLATED
        zi.external_attr = 0o600 << 16
        z.writestr(zi, data)

    with zipfile.ZipFile(out_zip, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for rel in sorted(rels):
            p = os.path.join(src_root, rel)
            put(z, rel, open(p, 'rb').read())
        put(z, readme_name, make_readme(readme_lines))

def main():
    # ---- 1) shader-only ADR zip (from mod_adr/out)
    adr_root = os.path.join(HERE, '..', 'mod_adr', 'out')
    adr_root = os.path.abspath(adr_root)
    rels = ['com.garena.ffvn/files/contentcache/Optional/android/fileinfo',
            'com.garena.ffvn/files/contentcache/Optional/android/gameassetbundles/shaders.aAAwqINVg4UjewnSTrS0QWMxEE8~3D']
    facts = ['- Bundle gốc 1.036.784 byte; sau vá: 47 slot shader XRay + 10 material (7 màu + nhịp cầu vồng).',
             '- 47 shader object "BRMobile/Special/XRay" (VietMagic), 2 pass mỗi shader (outline + X-Ray), 4 biến thể GLSL.']
    readme = readme_shader_only('DinhVi7Mau_FFVN_ADR_1.135.1.zip',
                                'Gói mod "bản định vị" cho FFVN Android 1.135.1 (ADR, OB56),',
                                facts)
    zip_path = os.path.join(ZALO, 'DinhVi7Mau_FFVN_ADR_1.135.1.zip')
    zip_dir_files(adr_root, zip_path, 'README_DinhVi7Mau_FFVN_ADR_1.135.1.txt', rels, readme.splitlines())

    # ---- 2) shader-only CC zip (from mod_cc/out)
    cc_root = os.path.join(HERE, '..', 'mod_cc', 'out')
    cc_root = os.path.abspath(cc_root)
    rels2 = ['com.garena.ffvn/files/contentcache/Optional/android/fileinfo',
             'com.garena.ffvn/files/contentcache/Optional/android/gameassetbundles/shaders.aAAwqINVg4UjewnSTrS0QWMxEE8~3D']
    facts2 = ['- Bundle gốc 1.036.784 byte; sau vá: 47 slot shader XRay + 10 material (7 màu + nhịp cầu vồng).',
              '- 47 shader object "BRMobile/Special/XRay" (VietMagic), 2 pass mỗi shader (outline + X-Ray), 4 biến thể GLSL.']
    readme2 = readme_shader_only('DinhVi7Mau_FFVN_Android_1.131.3.zip',
                                 'Gói mod "bản định vị" cho FFVN Android 1.131.3 (contentcache).', facts2)
    zip_path2 = os.path.join(ZALO, 'DinhVi7Mau_FFVN_Android_1.131.3.zip')
    zip_dir_files(cc_root, zip_path2, 'README_DinhVi7Mau_FFVN_Android_1.131.3.txt', rels2, readme2.splitlines())

    # ---- 3) heavy full gói (xanh đồ + súng)
    heavy_root = os.path.join(HERE, 'out')
    # collect all files under com.garena.ffvn
    rels3 = []
    for dp, dn, fn in os.walk(os.path.join(heavy_root, 'com.garena.ffvn')):
        for f in fn:
            full = os.path.join(dp, f)
            rels3.append(os.path.relpath(full, heavy_root))
    # add README
    rep = json.load(open(os.path.join(heavy_root, 'build_report.json')))
    L = []
    A = L.append
    A('ĐỊNH VỊ 7 MÀU — FFVN Android 1.131.3 (contentcache) — gói đầy đủ (xanh đồ + súng)')
    A('=======================================================================')
    A('Gói mod "bản định vị" (X-Ray + outline + nhịp cầu vồng, 7 màu) cho FFVN Android')
    A('1.131.3, dựng từ cache gốc contentcache/Optional/android. Không phải bản mod chính thức của Garena.')
    A('Thương hiệu: HLK mod (hoanglam)')
    A('')
    A('NỘI DUNG GÓI')
    for r in sorted(rels3):
        A('  ' + r)
    A('  README_DinhVi7Mau_FFVN_Android_1.131.3_Heavy_xanhdo_sung.txt (file này)')
    A('')
    A('CÁCH CÀI: copy thư mục "com.garena.ffvn" trong zip vào Android/data/ (chọn gộp/ghi đè), hoặc copy tay các file đã thay.')
    A('fileinfo giữ nguyên bản gốc (không sửa hash/kích thước); các bundle giữ tên file gốc và được pad zero đến kích thước gốc.')
    A('')
    A('CẢNH BÁO')
    A('- Mod can thiệp tài nguyên hiển thị (nhìn xuyên tường + viền sáng). Dùng trong game')
    A('  có thể vi phạm Điều khoản và bị khóa tài khoản. Tự chịu rủi ro.')
    A('- CHƯA ĐƯỢC THỬ TRONG GAME THẬT (môi trường này không có thiết bị Android /')
    A('  FFVN 1.131.3). Toàn bộ kiểm chứng chỉ ở mức cấu trúc bundle, parse SerializedFile,')
    A('  giải mã GLSL và glslangValidator.')
    A('- Bản 1.131.3 trong contentcache có một số bundle dùng Unity 2022.3.47f1 (SerializedFile 2022) '
       'và 4 bundle bị lỗi LZ4; những bundle đó được giữ nguyên (không được vá).')
    A('- Không có nội dung nào từ zip DVI bị khóa mật khẩu; không có anti-ban.')
    A('')
    A('KỸ THUẬT')
    A('- main shaders bundle: 47 slot shader -> XRay 7 màu (47 object thay đổi), 10 material nhận màu 7.')
    A('- optionalavatarres_commonab_shader: 25/49 shader object -> XRay (14 slot gốc + 11 shader "đồ" dùng chung), 240.506 B đúng gốc.')
    A('- optionalab_avatar_46/48/51/53: vật liệu nông (non-VFX) với shader trỏ tới main/common bundle')
    A('  được gán shader XRay và 3 property _XRayColor / _OutLineColor / _OutLineWidth=2.5.')
    A('  Bộ màu: thân = PALETTE[k%7], viền = PALETTE[(k+3)%7].')
    A('- optionalab_weapon_* / optionalab_legendweapon_*: vật liệu nông (non-VFX) trỏ tới main shader bundle')
    A('  được gán shader XRay và 3 property tương tự.')
    A('- Tổng solid material đã vá: %d' % rep['total_solid'])
    A('- Tổng bundle bị vá: %d (bundle đã có sẵn XRay slot không cần vá vật liệu)' % len([b for b in rep['bundles'] if b['replaced_objs'] > 0]))
    A('')
    A('GHI CHÚ VỀ NGUỒN')
    A('- Gốc: contentcache/Optional/android (FFVN Android 1.131.3).')
    A('- Shader XRay 7 màu: từ gói DinhVi7Mau_FFVN_ADR_1.135.1 (bản 1.135.1), gắn vào đúng')
    A('  slot/pathID tương ứng (pathID trùng khớp).')
    A('- Không dùng nội dung zip DVI (bị khóa ZipCrypto).')
    zip_path = os.path.join(ZALO, 'DinhVi7Mau_FFVN_Android_1.131.3_Heavy_xanhdo_sung.zip')
    zip_dir_files(heavy_root, zip_path, 'README_DinhVi7Mau_FFVN_Android_1.131.3_Heavy_xanhdo_sung.txt', rels3, L)
    print('zips:')
    print(' ', os.path.join(ZALO, 'DinhVi7Mau_FFVN_ADR_1.135.1.zip'), os.path.getsize(os.path.join(ZALO, 'DinhVi7Mau_FFVN_ADR_1.135.1.zip')))
    print(' ', os.path.join(ZALO, 'DinhVi7Mau_FFVN_Android_1.131.3.zip'), os.path.getsize(os.path.join(ZALO, 'DinhVi7Mau_FFVN_Android_1.131.3.zip')))

if __name__ == '__main__':
    main()
