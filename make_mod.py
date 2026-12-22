#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Một lệnh dựng lại gói mod "Định Vị 7 Màu" (HLK mod).

Mặc định: dựng lại gói đầy đủ 1.131.3 rồi đóng cả 3 zip.

  python3 tool/make_mod.py                # build heavy + đóng zip
  python3 tool/make_mod.py --zip-only     # chỉ đóng zip từ out/ hiện có
  python3 tool/make_mod.py --build-only   # chỉ build heavy, không đóng zip
"""
import argparse, os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
HEAVY = os.path.join(HERE, 'mod_heavy')

def run(script, *args):
    cmd = [sys.executable, os.path.join(HEAVY, script)] + list(args)
    print('$', ' '.join(cmd), flush=True)
    subprocess.run(cmd, check=True)

def main():
    ap = argparse.ArgumentParser(description='Dựng lại gói mod Định Vị 7 Màu')
    g = ap.add_mutually_exclusive_group()
    g.add_argument('--zip-only', action='store_true', help='chỉ đóng zip từ out/ có sẵn')
    g.add_argument('--build-only', action='store_true', help='chỉ build heavy, không đóng zip')
    a = ap.parse_args()
    if not a.zip_only:
        run('build_heavy.py')
    if not a.build_only:
        run('package_heavy.py')
    print('Xong. Zip nằm trong /storage/emulated/0/Download/Zalo/')

if __name__ == '__main__':
    main()
