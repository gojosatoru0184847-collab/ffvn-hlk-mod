#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Đóng gói nhỏ: 4 bundle avatar + commonab đã vá (từ out/ của build_heavy)."""
import sys, os, zipfile, hashlib

HERE = os.path.dirname(os.path.abspath(__file__))
for p in (HERE, os.path.join(HERE, '..', 'mod_adr', 'lib'), os.path.join(HERE, '..', 'mod_cc')):
    if p not in sys.path:
        sys.path.insert(0, p)
import dv_lib
import adr_parse
import build_dinhvi7mau_cc as B

ZALO = '/storage/emulated/0/Download/Zalo'
AVATAR_OUT = os.path.join(HERE, 'out', 'com.garena.ffvn', 'files', 'contentcache', 'Optional', 'android',
                         'optionalavatarres', 'gameassetbundles')
COMMON_SH = 'optionalavatarres_commonab_shader.seYKc3LvmHtTXWdAZcHfkt~2F~2BnRw~3D'
OUTZIP = os.path.join(ZALO, 'DinhVi7Mau_FFVN_Android_1.131.3_avatar_commonab.zip')


def main():
    # count XRay shaders in out commonab
    files, info = dv_lib.load_bundle(open(os.path.join(AVATAR_OUT, COMMON_SH), 'rb').read())
    sf = adr_parse.parse_sf22(files[0])
    n_x = 0
    for i, o in enumerate(sf['objects']):
        if o['cid'] == 48:
            try:
                st = B.shader_info(B.obj_bytes_of(files[0], sf, i), o)
                if st['parsedForm']['name'] == 'BRMobile/Special/XRay':
                    n_x += 1
            except Exception:
                pass
    files_out = sorted(f for f in os.listdir(AVATAR_OUT) if f.startswith('optionalab_avatar_')) + [COMMON_SH]
    lines = []
    A = lines.append
    A('ĐỊNH VỊ 7 MÀU — FFVN Android 1.131.3 (contentcache) — AVATAR + COMMONAB')
    A('======================================================================')
    A('Thương hiệu: HLK mod (hoanglam)')
    A('')
    A('Gồm 5 bundle dùng chung cho nhân vật, đã vá XRay 7 màu:')
    A('  4 bundle avatar (46, 48, 51, 53) + optionalavatarres_commonab_shader.')
    A('  commonab: %d/49 shader object là XRay (14 slot gốc + 11 shader "đồ" bổ sung),' % n_x)
    A('  nhờ đó material nhân vật ở bundle khác (kể cả nhân vật mặc định) cũng hiện XRay.')
    A('')
    A('ĐƯỜNG DẪN CÀI (chỉ FFVN Android 1.131.3, versioninfo 1313_ASTC/1215):')
    A('  Android/data/com.garena.ffvn/files/contentcache/Optional/android/optionalavatarres/gameassetbundles/')
    A('')
    A('Các file giữ đúng kích thước gốc (zero-pad) nên fileinfo gốc không cần sửa.')
    A('Không gồm bundle shaders chính hay bundle vũ khí.')
    A('')
    A('CẢNH BÁO')
    A('- Mod can thiệp hiển thị (X-Ray/outline). Dùng trong game có thể vi phạm Điều khoản')
    A('  và bị khóa tài khoản. Tự chịu rủi ro. Không có anti-ban.')
    A('- CHƯA ĐƯỢC THỬ TRONG GAME THẬT; chỉ kiểm chứng cấu trúc bundle/serialized file,')
    A('  round-trip material và GLSL biên dịch qua glslangValidator.')
    A('- Không chứa nội dung từ zip DVI (zip DVI bị khóa ZipCrypto).')
    A('- Sao lưu 5 file gốc trước khi copy đè.')
    A('')
    A('NỘI DUNG (tên / kích thước / sha256):')
    for f in files_out:
        b = open(os.path.join(AVATAR_OUT, f), 'rb').read()
        A('  %s  %d B  %s' % (f, len(b), hashlib.sha256(b).hexdigest()))
    with zipfile.ZipFile(OUTZIP, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for f in files_out:
            z.write(os.path.join(AVATAR_OUT, f),
                    'com.garena.ffvn/files/contentcache/Optional/android/optionalavatarres/gameassetbundles/' + f)
        z.writestr('README_DinhVi7Mau_FFVN_Android_1.131.3_avatar_commonab.txt', '\r\n'.join(lines) + '\r\n')
    print('commonab XRay shaders:', n_x, '/ 49')
    print('zip', OUTZIP, os.path.getsize(OUTZIP))


if __name__ == '__main__':
    main()
