#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""FFVN OB56 shader-bundle rainbow-glow patcher (study mod builder).

Pipeline:
  Hologram repacked UnityFS bundle (uncompressed single block)
    -> SerializedFile v17
    -> Shader objects (146) -> compressedBlob (LZ4 chunks per platform)
    -> ShaderProgram: entry table + subprogram records (GLES GLSL text, combined VERTEX/FRAGMENT)
    -> inject rainbow glow block into fragment source of selected shaders
    -> rebuild subprogram / chunk (LZ4 HC) / Shader object / SerializedFile / UnityFS
"""
import ctypes, glob, struct, re, sys, os, hashlib, base64, time
import ufs

# ---------------- LZ4 via liblz4 ----------------
_lib = None
for _cand in glob.glob('/data/user/0/ai.antigem/files/usr/lib/liblz4.so*') + ['liblz4.so.1', 'liblz4.so']:
    try:
        _lib = ctypes.CDLL(_cand); break
    except Exception:
        pass
if _lib is None:
    raise RuntimeError('liblz4 not found')
_lib.LZ4_decompress_safe.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_int, ctypes.c_int]
_lib.LZ4_decompress_safe.restype = ctypes.c_int
_lib.LZ4_compress_HC.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_int, ctypes.c_int, ctypes.c_int]
_lib.LZ4_compress_HC.restype = ctypes.c_int
_lib.LZ4_compressBound.argtypes = [ctypes.c_int]
_lib.LZ4_compressBound.restype = ctypes.c_int


def lz4_dec(src, usize):
    src = bytes(src)
    out = ctypes.create_string_buffer(usize if usize > 0 else 1)
    n = _lib.LZ4_decompress_safe(src, out, len(src), usize)
    if n != usize:
        raise ValueError('LZ4_decompress_safe -> %d, expected %d' % (n, usize))
    return out.raw[:usize]


def lz4_enc_hc(src, level=9):
    src = bytes(src)
    cap = _lib.LZ4_compressBound(len(src))
    out = ctypes.create_string_buffer(cap)
    n = _lib.LZ4_compress_HC(src, out, len(src), cap, level)
    if n <= 0:
        raise ValueError('LZ4_compress_HC failed')
    return out.raw[:n]


# ---------------- helpers ----------------
def p_u32(v):
    return struct.pack('<I', v)


def p_u32arr(a):
    return struct.pack('<i', len(a)) + b''.join(p_u32(x) for x in a)


def align4(n):
    return (n + 3) & ~3


# ---------------- ShaderProgram ----------------
def parse_sub(dec, off, ln, idx=0):
    ver, typ = struct.unpack_from('<ii', dec, off)
    q = off + 20
    if ver >= 201608170:
        q += 4
    nk = struct.unpack_from('<i', dec, q)[0]; q += 4
    for _ in range(nk):
        sl = struct.unpack_from('<i', dec, q)[0]; q = align4(q + 4 + sl)
    lkws = []
    if 201806140 <= ver < 202012090:
        nk = struct.unpack_from('<i', dec, q)[0]; q += 4
        for _ in range(nk):
            sl = struct.unpack_from('<i', dec, q)[0]; q = align4(q + 4 + sl)
    prefix = dec[off:q]
    cl = struct.unpack_from('<i', dec, q)[0]
    code_pos = q + 4
    code = dec[code_pos:code_pos + cl]
    q2 = align4(code_pos + cl)
    trailer = dec[q2:q2 + 32]
    end = q2 + 32
    if end != off + ln:
        raise ValueError('subprogram size mismatch at %d: end=%d entry_end=%d' % (off, end, off + ln))
    return dict(idx=idx, off=off, len=ln, ver=ver, typ=typ, prefix=prefix, code=code, trailer=trailer,
                newcode=code, modified=False)


def parse_chunk(dec):
    """Parse decompressed GLES ShaderProgram chunk.

    The entry table is in lookup order, while subprogram bodies are laid out in a
    different physical order. Returns dict(entries=[(off,len)...], bodies=[...]).
    """
    n = struct.unpack_from('<i', dec, 0)[0]
    if n < 0 or 4 + n * 8 > len(dec):
        raise ValueError('bad subprogram count %d' % n)
    entries = [struct.unpack_from('<ii', dec, 4 + i * 8) for i in range(n)]
    body_start = 4 + n * 8
    seen = {}
    bodies = []
    for k, (off, ln) in enumerate(entries):
        if off in seen:
            if seen[off]['len'] != ln:
                raise ValueError('shared offset with different length %d' % off)
            continue
        p = parse_sub(dec, off, ln, k)
        seen[off] = p
        bodies.append(p)
    bodies.sort(key=lambda p: p['off'])
    if bodies and bodies[0]['off'] != body_start:
        raise ValueError('first body at %d, expected %d' % (bodies[0]['off'], body_start))
    pos = body_start
    for p in bodies:
        if p['off'] != pos:
            raise ValueError('gap before body at %d (expected %d)' % (p['off'], pos))
        pos += p['len']
    if pos != len(dec):
        raise ValueError('chunk tail mismatch: %d != %d' % (pos, len(dec)))
    return dict(entries=entries, bodies=bodies, orig=dec)


def rebuild_chunk(chunk):
    entries = chunk['entries']
    bodies = chunk['bodies']
    n = len(entries)
    pos = 4 + 8 * n
    offmap = {}
    newmap = {}
    out_bodies = []
    for p in bodies:
        code = p['newcode']
        body = p['prefix'] + struct.pack('<i', len(code)) + code + b'\x00' * ((-len(code)) % 4) + p['trailer']
        offmap[p['off']] = pos
        newmap[p['off']] = (pos, len(body))
        pos += len(body)
        out_bodies.append(body)
    out = bytearray(struct.pack('<i', n))
    for off, ln in entries:
        no, nl = newmap.get(off, (off, ln))
        out += struct.pack('<ii', no, nl)
    for b in out_bodies:
        out += b
    assert len(out) == pos
    return bytes(out)


# ---------------- rainbow glow GLSL injection ----------------
GLOW_TEMPLATE = '''    {{
        float _rb_h = fract(_Time.y * 0.14 + (gl_FragCoord.x + gl_FragCoord.y) * 0.0015);
        vec3 _rb_c = clamp(abs(mod(_rb_h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
        vec3 _rb_o = clamp({OUT}.rgb, 0.0, 1.0);
        float _rb_l = dot(_rb_o, vec3(0.299, 0.587, 0.114));
        {OUT}.rgb = clamp(_rb_o * 0.30 + _rb_c * (0.55 + 0.80 * _rb_l) + vec3(0.05), 0.0, 1.0);
    }}
'''
RE_TIME_DECL = re.compile(r'uniform\s+(?:(?:lowp|mediump|highp)\s+)?vec4\s+_Time\s*;')
RE_SVT_DEFINE = re.compile(r'#define\s+([A-Za-z_]\w*)\s+gl_FragData\[0\]')


def inject_glow(code):
    """Inject rainbow-glow post-process into the FRAGMENT main() of a combined GLES GLSL program."""
    t = code.decode('utf-8')
    if '#ifdef FRAGMENT' not in t or '#ifdef VERTEX' not in t:
        raise ValueError('not a combined VERTEX/FRAGMENT GLES program')
    fi = t.index('#ifdef FRAGMENT')
    head, frag = t[:fi], t[fi:]
    if frag.count('return;') != 1 or frag.count('void main()') != 1:
        raise ValueError('unexpected fragment structure (return/main count)')
    m = RE_SVT_DEFINE.search(frag)
    out = m.group(1) if m else 'gl_FragData[0]'
    if not RE_TIME_DECL.search(frag):
        anchor = 'precision highp int;'
        idx = frag.find(anchor)
        if idx >= 0:
            ins = idx + len(anchor)
            frag = frag[:ins] + '\nuniform highp vec4 _Time;' + frag[ins:]
        else:
            m2 = re.search(r'#version\s+100\s*\n', frag)
            if not m2:
                raise ValueError('no #version 100 in fragment')
            ins = m2.end()
            frag = frag[:ins] + 'uniform highp vec4 _Time;\n' + frag[ins:]
    # sanity: no identifier collision
    for nm in ('_rb_h', '_rb_c', '_rb_o', '_rb_l'):
        if re.search(r'\b' + nm + r'\b', head + frag):
            raise ValueError('identifier collision ' + nm)
    ri = frag.index('return;')
    # verify return sits at end of main
    tail_after = frag[ri + len('return;'):].lstrip()
    if not tail_after.startswith('}'):
        raise ValueError('return; not at end of main')
    block = GLOW_TEMPLATE.format(OUT=out)
    frag = frag[:ri] + block + '    ' + frag[ri:]
    return (head + frag).encode('utf-8')


# ---------------- selection ----------------
INCLUDED_PREFIX = ('BRMobile/Avatar/', 'BRMobile/MatCap/', 'BRMobile/ArtVFX/', 'BRMobile/ArtVFXObject/', 'BRMobile/UGC/')
INCLUDED_EXACT = set('''BRMobile/AlphaBlendColor
BRMobile/AlphaBlendColorDiffuse
BRMobile/AlphaBlendTwoSidesColor
BRMobile/AlphaBlendVertexLit
BRMobile/Bumped Diffuse
BRMobile/Bumped Specular (Decal)_TexsChange
BRMobile/Bumped Specular (Emissive)
BRMobile/Bumped Specular (UVAnim)
BRMobile/Bumped Specular (Unlit)
BRMobile/CutOff
BRMobile/CutOffColor
BRMobile/CutOffTwoSidesColor
BRMobile/CutOffVertexLit
BRMobile/Diffuse
BRMobile/DiffuseColor
BRMobile/DiffuseColorNoReceiveShadow
BRMobile/DiffuseMaskColor
BRMobile/DiffusePanV
BRMobile/DiffuseTwoSidesColor
BRMobile/Fur
BRMobile/FurSway
BRMobile/OnePlaneBoolean
BRMobile/UnlitCutOffTwoSidesColor
BRMobile/UnlitCutOffTwoSidesColorMask
BRMobile/VertexLit
BRMobile/Special/ToonOutline
BRMobile/Special/ReflectSpecularEmission
BRMobile/Special/ReflectSpecularTrans
BRMobile/ArtUnifromLight/Reflection_BlinnPhong'''.split())
EXCLUDED = set('''BRMobile/Avatar/CutScene/MaskStencil
BRMobile/ArtVFX/Distort(Deprecated)
BRMobile/ArtVFX/DistortNew
BRMobile/ArtVFX/Effect_ScreenFade
BRMobile/ArtVFX/Effect_ImageSeqFlowMap
BRMobile/ArtVFX/UIFX/VFX_Advanced
BRMobile/ArtVFX/UIFX/VFX_Dissolve
BRMobile/ArtVFX/UIFX/VFX_RongJie
BRMobile/ArtVFX/UIFX/VFX_Simple
BRMobile/ArtVFX/Lit_PerParticle
BRMobile/ArtVFX/RibbonTrails
BRMobile/ArtVFX/MalFunction
BRMobile/ArtVFX/Hologram'''.split())


def is_included(name):
    if name in EXCLUDED:
        return False
    return name in INCLUDED_EXACT or name.startswith(INCLUDED_PREFIX)


# ---------------- bundle / serialized file rebuild ----------------
def rebuild_shader_object(obj_bytes, sh, platforms, offsets, clens, dlens, blob):
    # arrays have the same element counts for single-platform shaders
    parts = [obj_bytes[:sh['platformsPos']],
             p_u32arr(platforms), p_u32arr(offsets), p_u32arr(clens), p_u32arr(dlens),
             struct.pack('<i', len(blob)), blob, b'\x00' * ((-len(blob)) % 4),
             obj_bytes[sh['tailPos']:]]
    return b''.join(parts)


def rebuild_serialized_file(sf, replaced):
    """replaced: dict object_index -> new object bytes. Objects laid out in original physical order."""
    meta = bytearray(sf.data[:sf.dataOff])
    order = sorted(range(len(sf.objects)), key=lambda i: sf.objects[i]['start'])
    data = bytearray()
    for i in order:
        o = sf.objects[i]
        pad = (-len(data)) % 4
        data += b'\x00' * pad
        start = len(data)
        ob = replaced.get(i, sf.obj_bytes(o))
        data += ob
        ep = o['entry_pos']
        struct.pack_into('<II', meta, ep + 8, start, len(ob))
    new_size = sf.dataOff + len(data)
    struct.pack_into('>I', meta, 4, new_size)
    # sanity: metadata size unchanged
    return bytes(meta) + bytes(data), new_size


def rebuild_unityfs(ser_bytes, node_path='CAB-1dc8d26be8722a766953ce9d8a444e8c'):
    n = len(ser_bytes)
    bi = bytearray()
    bi += b'\x00' * 16                                    # hash128
    bi += struct.pack('>i', 1)                            # block count
    bi += struct.pack('>IIH', n, n, 0x40)                 # block: us, cs, flags
    bi += struct.pack('>i', 1)                            # node count
    bi += struct.pack('>qqI', 0, n, 4)                    # node: offset, size, flags
    bi += node_path.encode('utf-8') + b'\x00'
    header = bytearray()
    header += b'UnityFS\x00'
    header += struct.pack('>I', 6)
    header += b'5.x.x\x00' + b'2018.4.11f1\x00'
    total = 50 + len(bi) + n
    header += struct.pack('>qIII', total, len(bi), len(bi), 0x40)
    assert len(header) == 50, len(header)
    return bytes(header) + bytes(bi) + ser_bytes
