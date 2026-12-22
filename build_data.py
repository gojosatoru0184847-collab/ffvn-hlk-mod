#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Trich xuat du lieu shader FFVN 1.135.1 (OB56) -> tool/data.js
Nguon: cac file .shader.txt da trich xuat trong thu muc Shaderffvn.
Chi doc, khong sua file goc.
"""
import os, re, json, sys, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'tool', 'data.js')

STR_RE = re.compile(r'"(?:\\.|[^"\\])*"')

def mask_strings(raw):
    """Thay moi chuoi trong raw bang "" nhung giu nguyen so dong."""
    def rep(m):
        return '""' + '\n' * m.group(0).count('\n')
    return STR_RE.sub(rep, raw)

def parse_tags(line):
    tags = {}
    for k, v in re.findall(r'"([^"]+)"\s*=\s*"([^"]*)"', line):
        tags[k] = v
    return tags

# ---------------- Properties ----------------
PROP_RE = re.compile(r'^((?:\[[^\]]*\]\s*)*)([A-Za-z_][A-Za-z0-9_]*)\s*\(\s*"((?:[^"\\]|\\.)*)"\s*,\s*(.+?)\s*\)\s*=\s*(.+?)\s*(?:\{\s*\})?\s*$')

def num(v):
    try:
        f = float(v)
        if f == int(f) and abs(f) < 1e15:
            return int(f)
        return f
    except Exception:
        return v

def parse_prop_line(line):
    m = PROP_RE.match(line.strip())
    if not m:
        return None
    attr_s, name, display, typ, default = m.groups()
    attrs = re.findall(r'\[([^\]]+)\]', attr_s)
    p = {'name': name, 'display': display, 'attrs': attrs}
    typ = typ.strip()
    mr = re.match(r'Range\s*\(\s*([^,]+)\s*,\s*([^)]+)\s*\)', typ)
    if mr:
        p['type'] = 'Range'
        p['min'] = num(mr.group(1)); p['max'] = num(mr.group(2))
    elif typ in ('2D', '3D', 'Cube', '2DArray'):
        p['type'] = 'Tex' if typ == '2D' else typ
    elif typ == 'Color':
        p['type'] = 'Color'
    elif typ in ('Float', 'Int', 'Integer'):
        p['type'] = 'Int' if typ in ('Int', 'Integer') else 'Float'
    elif typ in ('Vector',):
        p['type'] = 'Vector'
    else:
        p['type'] = typ
    d = default.strip()
    mstr = re.match(r'^"([^"]*)"$', d)
    mvec = re.match(r'^\(\s*([^)]+)\)$', d)
    if mstr:
        p['default'] = mstr.group(1)
    elif mvec:
        p['default'] = [num(x) for x in mvec.group(1).split(',')]
    else:
        p['default'] = num(d)
    p['raw'] = line.strip()
    return p

def parse_properties(raw, start_line, end_line):
    props = []
    for line in raw[start_line:end_line]:
        p = parse_prop_line(line)
        if p:
            props.append(p)
    return props

# ---------------- Programs / SubPrograms ----------------
def parse_glsl_programs(raw, off):
    """raw bat dau ngay sau 'Program "vp" {' ... tra ve (progs, end_index)
    progs = {'vp': [{tier, keywords, glsl}], 'fp': [...]}"""
    progs = {}
    n = len(raw)
    pos = off
    while pos < n:
        m = re.compile(r'\s*(SubProgram|Program)\s+"([^"]*)"\s*\{\s*').match(raw, pos)
        if not m:
            # ket thuc program (gap '}')
            m2 = re.compile(r'\s*\}').match(raw, pos)
            if m2:
                pos = m2.end()
            break
        kind, label = m.group(1), m.group(2)
        pos = m.end()
        if kind == 'Program':
            # nested Program (khong thay trong thuc te) -> bo qua
            continue
        kws = []
        km = re.compile(r'Keywords\s*\{\s*([^}]*)\}\s*').match(raw, pos)
        if km:
            kws = re.findall(r'"([^"]*)"', km.group(1))
            pos = km.end()
        if pos < n and raw[pos] == '"':
            q = raw.find('"', pos + 1)
            if q < 0:
                break
            glsl = raw[pos + 1:q]
            pos = q + 1
        else:
            glsl = ''
        # dong }
        cm = re.compile(r'\s*\}').match(raw, pos)
        if cm:
            pos = cm.end()
        key = 'vp' if 'vp' in progs and False else None
        progs.setdefault(label, []).append({'tier': label, 'keywords': kws, 'glsl': glsl})
    return progs, pos

# ---------------- Main shader parser ----------------
def parse_shader_file(path, bundle):
    raw = open(path, errors='ignore').read()
    lines = raw.splitlines()
    head = '\n'.join(lines[:40])
    def h(regex, default=''):
        m = re.search(regex, head, re.M)
        return m.group(1).strip() if m else default
    name = h(r'^// Shader name : (.+)$')
    path_id = h(r'^// path_id\s*:\s*(-?\d+)')
    fallback = ''
    custom = ''
    mf = re.search(r'^Fallback\s+"([^"]*)"', raw, re.M)
    if mf: fallback = mf.group(1)
    mc = re.search(r'^CustomEditor\s+"([^"]*)"', raw, re.M)
    if mc: custom = mc.group(1)
    sh = {
        'id': name, 'file': os.path.basename(path), 'pathId': path_id,
        'sourceBundle': bundle, 'fallback': fallback, 'customEditor': custom,
        'hasGlsl': False, 'properties': [], 'subShaders': [], 'programs': [],
        'keywords': [], 'variants': [],
    }
    # ParsedForm-only (khong co khoi Shader "...")
    if 'Shader "' not in raw or '\nProperties {' not in raw.replace('\r', ''):
        # thu doc tom tat tu header comment
        ms = re.search(r'^// SubShaders: (\d+)\s+Passes: (\d+)\s+Pass names: (\[.*\])', raw, re.M)
        if ms:
            sh['subShaders'].append({'lod': None, 'tags': {}, 'passes': [
                {'name': '?', 'tags': {}, 'states': {}} for _ in range(int(ms.group(2)))]})
        # properties tu header tom tat (khong co range/default)
        hp = re.search(r'^// Properties \((\d+)\):\n((?://   .*\n)+)', raw, re.M)
        if hp:
            for pl in hp.group(2).splitlines():
                mm = re.match(r'^//   ([A-Za-z_]\w*) \(([^)]+)\) "((?:[^"\\]|\\.)*)" = (.*?)(?: flags=(\d+))?$', pl.strip())
                if mm:
                    pn, pt, pd, pdef, pfl = mm.groups()
                    t = pt.strip()
                    tp = 'Tex' if t == '2D Tex' else ('Float' if t == 'Float' else ('Int' if t == 'Int' else t))
                    d = pdef.strip()
                    mstr = re.match(r'^"([^"]*)"$', d)
                    if mstr: dv = mstr.group(1)
                    else:
                        mi = re.match(r'^\[(.*)\]$', d)
                        if mi:
                            dv = None
                        else:
                            dv = num(d)
                    prop = {'name': pn, 'display': pd, 'attrs': [], 'type': tp, 'default': dv}
                    if tp == 'Range':
                        prop['min'] = 0; prop['max'] = 1; prop['_rangeUnknown'] = True
                    if pfl == '1':
                        prop['attrs'].append('HiddenInInspector?')
                    sh['properties'].append(prop)
        # chu thich engine error neu co
        me = re.search(r'^// (export_shader error:.*)$', raw, re.M)
        if me: sh['note'] = me.group(1)
        return sh

    # Co day du: parse cau truc
    masked = mask_strings(raw)
    mlines = masked.splitlines()
    rlines = lines
    n = len(mlines)
    offs = [0] * (n + 1)
    for i, ln in enumerate(rlines):
        offs[i + 1] = offs[i] + len(ln) + 1

    def close_line(start):
        """Dong dong ngoac tuong ung voi dong start (da mask strings)."""
        depth = 0
        for j in range(start, n):
            depth += mlines[j].count('{') - mlines[j].count('}')
            if depth == 0 and j >= start and ('{' in mlines[start] or j > start):
                if j == start and '{' not in mlines[start]:
                    continue
                return j
        return n - 1

    def parse_tags_idx(idx):
        return parse_tags(rlines[idx])

    def parse_pass_range(ps, pe):
        """ps..pe la cac dong ben trong Pass { ... } (chua tinh dong ngoac ngoai)."""
        p = {'name': '', 'tags': {}, 'states': {}, 'gpuProgramId': None, 'programs': []}
        i = ps
        while i < pe:
            st = mlines[i].strip()
            rs = rlines[i].strip()
            if st.startswith('Program "'):
                typ = re.search(r'"([^"]*)"', rlines[i]).group(1)
                # vi tri sau dau { cua dong Program
                pos = offs[i] + len(rlines[i]) - 1
                while pos < len(raw) and raw[pos] != '{':
                    pos += 1
                pos += 1
                mprogs, endpos = parse_glsl_programs(raw, pos)
                for label, subs_p in mprogs.items():
                    for sp in subs_p:
                        sp['program'] = typ
                    p['programs'].extend(subs_p)
                # nhay den dong dong cua Program
                j = i
                depth = 0
                while j < pe:
                    depth += mlines[j].count('{') - mlines[j].count('}')
                    if depth == 0:
                        break
                    j += 1
                i = j + 1
                continue
            if st.startswith('Name '):
                mm = re.search(r'"([^"]*)"', rlines[i])
                p['name'] = mm.group(1) if mm else ''
            elif st.startswith('Tags {'):
                p['tags'].update(parse_tags_idx(i))
            elif st.startswith('GpuProgramID'):
                try: p['gpuProgramId'] = num(st.split()[1])
                except Exception: pass
            elif st.startswith('UsePass'):
                p['states']['usePass'] = re.findall(r'"([^"]*)"', rlines[i])[0] if '"' in rlines[i] else ''
            elif st.startswith('Fallback'):
                pass
            elif st and st not in ('{', '}'):
                w = st.split()[0]
                if w in ('ZWrite', 'Cull', 'ZTest', 'Offset', 'Blend', 'BlendOp', 'ColorMask', 'AlphaToMask', 'ZClip', 'Lighting', 'Fog', 'SeparateSpecular', 'Stencil'):
                    p['states'][w[0].lower() + w[1:]] = rs
                elif w == 'LOD':
                    p['lod'] = num(st.split()[1]) if len(st.split()) > 1 else None
            i += 1
        return p

    sh['properties'] = []
    subs = []
    i = 0
    while i < n:
        st = mlines[i].strip()
        if st == 'Properties {':
            pe = close_line(i)
            sh['properties'] = parse_properties(rlines, i + 1, pe)
            i = pe + 1
            continue
        if re.match(r'^SubShader\s*\{', st):
            se = close_line(i)
            sub = {'lod': None, 'tags': {}, 'passes': []}
            j = i + 1
            while j < se:
                st2 = mlines[j].strip()
                if st2.startswith('LOD '):
                    try: sub['lod'] = num(st2.split()[1])
                    except Exception: pass
                elif st2.startswith('Tags {'):
                    sub['tags'].update(parse_tags_idx(j))
                elif re.match(r'^Pass\s*\{', st2):
                    pe = close_line(j)
                    sub['passes'].append(parse_pass_range(j + 1, pe))
                    j = pe + 1
                    continue
                j += 1
            subs.append(sub)
            i = se + 1
            continue
        i += 1
    sh['subShaders'] = subs
    for sub in subs:
        for p in sub['passes']:
            cnt = {}
            for sp in p['programs']:
                cnt[sp['program']] = cnt.get(sp['program'], 0) + 1
                sh['programs'].append({'pass': subs.index(sub), **sp})
            p['progCount'] = cnt
            del p['programs']
    sh['hasGlsl'] = any(len(p['glsl']) > 0 for p in sh['programs'])
    # keywords & variants (thong ke day du tu tat ca subprogram)
    all_progs = sh['programs']
    kw_counter = {}
    variants = {}
    for sp in all_progs:
        kws = tuple(sp['keywords'])
        variants[kws] = variants.get(kws, 0) + 1
        for k in kws:
            kw_counter[k] = kw_counter.get(k, 0) + 1
    sh['keywords'] = [{'name': k, 'count': c} for k, c in sorted(kw_counter.items(), key=lambda x: (-x[1], x[0]))]
    vlist = [{'keywords': list(k), 'count': c} for k, c in sorted(variants.items(), key=lambda x: (len(x[0]), x[0]))]
    sh['variants'] = vlist
    sh['programCount'] = len(all_progs)
    # Chon toi da 8 nhom keyword de nhung GLSL (uu tien nhom it keyword nhat + cac keyword dac trung)
    system_kw = {'DIRECTIONAL', 'SHADOWS_SCREEN', 'FOG_LINEAR', 'FOG_EXP2', 'LIGHTMAP_ON', 'VERTEXLIGHT_ON', 'LINEAR_IN_GAMMA', 'SHADOWS_NATIVE'}
    chosen = []
    for v in vlist[:4]:
        if v['keywords'] not in chosen: chosen.append(v['keywords'])
    spec = [v for v in vlist if any(k not in system_kw for k in v['keywords'])]
    spec.sort(key=lambda v: (sum(1 for k in v['keywords'] if k not in system_kw), len(v['keywords']), v['keywords']))
    for v in spec:
        if len(chosen) >= 8: break
        if v['keywords'] not in chosen: chosen.append(v['keywords'])
    # uu tien giu 1 ban duy nhat cho moi (program, keywords): ban tier00 hoac ban khong rong dau tien
    dedup = {}
    for sp in all_progs:
        kws = sp['keywords']
        if kws not in chosen:
            continue
        key = (sp['program'], tuple(kws))
        cur = dedup.get(key)
        if cur is None:
            dedup[key] = sp
        elif (not cur['glsl'] and sp['glsl']) or (cur['tier'] != 'gles hw_tier00 ' and sp['tier'] == 'gles hw_tier00 ' and sp['glsl']):
            dedup[key] = sp
    progs = []
    for sp in dedup.values():
        q = dict(sp)
        q['glsl'] = sp['glsl'][:60000]
        progs.append(q)
    progs.sort(key=lambda x: (x['pass'], x['program'], len(x['keywords']), x['keywords']))
    sh['programs'] = progs
    sh['hasGlsl'] = any(len(p['glsl']) > 0 for p in progs)
    return sh

def main():
    t0 = time.time()
    bundles = {
        'shaders': ('shaders', 'Bundle chính (đầy đủ GLSL)'),
        'optionalavatarres_commonab_shader': ('optionalavatarres_commonab_shader', 'Avatar (ParsedForm)'),
        'optionalpetres_commonab_shader': ('optionalpetres_commonab_shader', 'Pet (ParsedForm)'),
    }
    by_id = {}
    order = []
    stats = {'files': 0, 'subprograms': 0}
    for bkey, (folder, label) in bundles.items():
        d = os.path.join(ROOT, folder)
        if not os.path.isdir(d):
            continue
        for fn in sorted(os.listdir(d)):
            if not fn.endswith('.shader.txt'):
                continue
            stats['files'] += 1
            try:
                sh = parse_shader_file(os.path.join(d, fn), bkey)
            except Exception as e:
                print('ERR', fn, e, file=sys.stderr)
                continue
            sid = sh['id']
            if not sid:
                continue
            stats['subprograms'] += len(sh.get('programs', []))
            if sid in by_id:
                base = by_id[sid]
                base['bundles'].append(bkey)
                # bo sung file ParsedForm neu ban chinh thieu
                if not base['hasGlsl'] and sh['hasGlsl']:
                    bundles_list = base['bundles']
                    sh['bundles'] = bundles_list
                    by_id[sid] = sh
                continue
            sh['bundles'] = [bkey]
            by_id[sid] = sh
            order.append(sid)
    shaders = [by_id[s] for s in order]

    # Bo sung props cho shader ParsedForm-only tu 02_CAU_TRUC (8 shader mau)
    p02 = os.path.join(ROOT, '02_CAU_TRUC_CHI_TIET_SHADERS_NHAN_VAT.txt')
    if os.path.exists(p02):
        txt = open(p02, errors='ignore').read()
        blocks = re.split(r'^-{20,}\nSHADER: ', txt, flags=re.M)[1:]
        extra = {}
        for b in blocks:
            sid = b.split('\n', 1)[0].strip()
            m = re.search(r'PROPERTIES \((\d+)\):\n((?:    .*\n)+)', b)
            if not m: continue
            props = []
            for pl in m.group(2).splitlines():
                mm = re.match(r'^    ([A-Za-z_]\w*) \| ([^|]+) \| "((?:[^"\\]|\\.)*)" \| (.*)$', pl.rstrip())
                if not mm: continue
                pn, pt, pd, rest = mm.groups()
                pd = pd.replace('\\"', '"')
                prop = {'name': pn, 'display': pd, 'attrs': [], 'type': pt.strip()}
                md = re.search(r'defaultTex="([^"]*)"', rest)
                mv = re.search(r'default=\[([^\]]*)\]', rest)
                if pt.strip() == 'Range' and mv:
                    vals = [num(x.strip()) for x in mv.group(1).split(',')]
                    prop['min'] = vals[1]; prop['max'] = vals[2]; prop['default'] = vals[0]
                elif pt.strip() == 'Float' and mv:
                    prop['default'] = num(mv.group(1).split(',')[0].strip())
                elif pt.strip() == 'Color' and mv:
                    prop['default'] = [num(x.strip()) for x in mv.group(1).split(',')]
                elif pt.strip() == '2D' and md:
                    prop['default'] = md.group(1)
                    prop['type'] = 'Tex'
                ma = re.search(r'attrs=\[(.*?)\]\s*$', rest)
                if ma and ma.group(1).strip():
                    try:
                        prop['attrs'] = eval(ma.group(1), {'__builtins__': {}}, {})
                    except Exception:
                        prop['attrs'] = []
                props.append(prop)
            if props:
                extra[sid] = props
        for sh in shaders:
            if not sh['hasGlsl'] and sh['id'] in extra:
                old = {p['name']: p for p in sh['properties']}
                merged = []
                for p in extra[sh['id']]:
                    o = old.get(p['name'], {})
                    q = dict(p)
                    q['attrs'] = o.get('attrs', p.get('attrs', []))
                    merged.append(q)
                sh['properties'] = merged
                sh['propsFrom02'] = True

    # ---- Materials mau ----
    materials = []
    for bkey, (folder, label) in bundles.items():
        md = os.path.join(ROOT, folder, '_materials')
        if not os.path.isdir(md): continue
        for fn in sorted(os.listdir(md)):
            t = open(os.path.join(md, fn), errors='ignore').read()
            mm = re.search(r'^Material: (.*)$', t, re.M)
            ms = re.search(r'^shader: (.*?)\s+\(path_id=(-?\d+)\)', t, re.M)
            mk = re.search(r'^shaderKeywords: (.*)$', t, re.M)
            mq = re.search(r'^customRenderQueue: (-?\d+)', t, re.M)
            mat = {'name': mm.group(1) if mm else fn, 'file': fn,
                   'shader': ms.group(1).strip() if ms else '', 'shaderPathId': ms.group(2) if ms else '',
                   'keywords': [] if (not mk or mk.group(1).strip() == 'None') else [x.strip() for x in mk.group(1).split(',') if x.strip()],
                   'renderQueue': int(mq.group(1)) if mq else -1, 'bundle': bkey, 'props': {}}
            sec = t.split('--- SavedProperties ---')
            if len(sec) > 1:
                for pl in sec[1].splitlines():
                    pl = pl.strip()
                    mt = re.match(r'^tex (\w+) -> path_id=(-?\d+) scale=\(([^)]*)\) offset=\(([^)]*)\)', pl)
                    mf = re.match(r'^float (\w+) = (.*)$', pl)
                    mc = re.match(r'^color (\w+) = \(([^)]*)\)', pl)
                    if mt:
                        mat['props'][mt.group(1)] = {'type': 'tex', 'scale': [num(x) for x in mt.group(3).split(',')], 'offset': [num(x) for x in mt.group(4).split(',')], 'pathId': mt.group(2)}
                    elif mf:
                        mat['props'][mf.group(1)] = num(mf.group(2))
                    elif mc:
                        mat['props'][mc.group(1)] = {'type': 'color', 'value': [num(x.strip()) for x in mc.group(2).split(',')]}
            materials.append(mat)

    # Gan material vao shader tuong ung
    mat_by_shader = {}
    for m in materials:
        mat_by_shader.setdefault(m['shader'], []).append(m['name'])
    for sh in shaders:
        sh['materials'] = mat_by_shader.get(sh['id'], [])
        # gon nhe: bo 'file'/'sourceBundle' trung lap khong can
    data = {
        'meta': {
            'game': 'Free Fire VN (com.garena.ffvn) 1.135.1 / OB56',
            'built': time.strftime('%Y-%m-%d %H:%M'),
            'shaderCount': len(shaders),
            'withGlsl': sum(1 for s in shaders if s['hasGlsl']),
            'materialCount': len(materials),
        },
        'shaders': shaders,
        'materials': materials,
    }
    js = 'window.FFVN_DATA = ' + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ';\n'
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w', encoding='utf-8') as f:
        f.write(js)
    print('OK', data['meta'])
    print('subprograms:', stats['subprograms'], 'data.js bytes:', os.path.getsize(OUT), 'time %.1fs' % (time.time() - t0))

if __name__ == '__main__':
    main()
