/* FFVN Shader Maker — app.js */
(function () {
  'use strict';

  var DATA = window.FFVN_DATA;
  if (!DATA) { document.body.innerHTML = '<p style="padding:24px;color:#fff">Thiếu data.js — hãy chạy tool/build_data.py trước.</p>'; return; }
  var SHADERS = DATA.shaders, MATERIALS = DATA.materials;
  var BY_ID = {};
  SHADERS.forEach(function (s) { BY_ID[s.id] = s; });

  /* ---------------- helpers ---------------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function round(v, d) { var m = Math.pow(10, d == null ? 4 : d); return Math.round(v * m) / m; }
  function fmtNum(v) {
    if (typeof v !== 'number' || !isFinite(v)) return String(v);
    if (Object.is(v, -0) || Math.abs(v) < 1e-6) return '0';
    if (Math.abs(v) >= 1e6 || (Math.abs(v) < 1e-4)) return v.toExponential(3).replace(/e([+-])(\d+)/, 'e$1$2');
    var s = String(round(v, 5));
    return s;
  }
  function clone(v) { return Array.isArray(v) ? v.slice() : v; }
  function hexToRgb(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return [1, 1, 1];
    var n = parseInt(m[1], 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }
  function rgbToHex(rgb) {
    function c(v) { return ('0' + Math.round(clamp(v, 0, 1) * 255).toString(16)).slice(-2); }
    return '#' + c(rgb[0]) + c(rgb[1]) + c(rgb[2]);
  }
  function hslToRgb(h, s, l) {
    function hue2rgb(p, q, t) {
      if (t < 0) t += 1; if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    }
    if (s === 0) return [l, l, l];
    var q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    return [hue2rgb(p, q, h + 1 / 3), hue2rgb(p, q, h), hue2rgb(p, q, h - 1 / 3)];
  }
  function hashStr(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  // mau gan trang / gan xam / gan den -> coi la "nhat" va se duoc to mau tu dong khi o che do Tu dong
  function isBoringColor(c) {
    var mx = Math.max(c[0], c[1], c[2]), mn = Math.min(c[0], c[1], c[2]);
    return (mx - mn) < 0.12 || mx < 0.22;
  }
  function autoColorFor(sh) {
    var h = hashStr(sh.id || 'shader');
    var hue = (h % 360) / 360;
    var sat = 0.60 + ((h >>> 9) % 24) / 100;
    var lig = 0.50 + ((h >>> 15) % 12) / 100;
    return hslToRgb(hue, sat, lig);
  }
  function randomVividHex() {
    return rgbToHex(hslToRgb(Math.random(), 0.72 + Math.random() * 0.16, 0.54 + Math.random() * 0.08));
  }
  function toast(msg) {
    var t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }
  function downloadText(filename, text, mime) {
    var blob = new Blob([text], { type: (mime || 'text/plain') + ';charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click();
    setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 400);
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }).catch(function () { return fallbackCopy(text); });
    }
    return Promise.resolve(fallbackCopy(text));
  }
  function fallbackCopy(text) {
    try {
      var ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); var ok = document.execCommand('copy'); document.body.removeChild(ta); return ok;
    } catch (e) { return false; }
  }
  function b64UrlEnc(str) {
    var b = btoa(unescape(encodeURIComponent(str)));
    return b.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function b64UrlDec(str) {
    str = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
    while (str.length % 4) str += '=';
    return decodeURIComponent(escape(atob(str)));
  }
  function valEq(a, b) {
    if (Array.isArray(a) || Array.isArray(b)) {
      if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
      for (var i = 0; i < a.length; i++) if (Math.abs((Number(a[i]) || 0) - (Number(b[i]) || 0)) > 1e-4) return false;
      return true;
    }
    if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= 1e-5;
    return a === b;
  }
  function fmtVal(p, v) {
    if (p && (p.type === 'Color' || p.type === 'Vector')) return '(' + (v || []).map(fmtNum).join(', ') + ')';
    if (p && (p.type === 'Tex' || p.type === 'Cube')) return '"' + fmtNum(v === undefined ? '' : v) + '"';
    return typeof v === 'number' ? fmtNum(v) : String(v);
  }

  /* ---------------- categories ---------------- */
  // Keyword hệ thống của Unity (tự bật theo môi trường) — chỉ hiển thị, không xuất
  var SYS_KEYWORDS = {
    DIRECTIONAL: 1, POINT: 1, POINT_COOKIE: 1, DIRECTIONAL_COOKIE: 1,
    SHADOWS_SCREEN: 1, SHADOWS_DEPTH: 1, SHADOWS_CUBE: 1, SHADOWS_SHADOWMASK: 1,
    LINEAR_IN_GAMMA: 1, FOG_LINEAR: 1, FOG_EXP2: 1, FOG_LOW_OPTIMIZE: 1, LINEARFOG_ON: 1,
    LIGHTMAP_ON: 1, VERTEXLIGHT_ON: 1, LIGHTPROBE_SH: 1
  };
  function primaryTexName(sh) {
    var names = ['_MainTex', '_Tex', '_MainTexture', '_BaseTex', '_DiffuseTex', '_ColorTex'];
    for (var i = 0; i < names.length; i++) if (sh.propMap[names[i]] && sh.propMap[names[i]].type === 'Tex') return names[i];
    for (var j = 0; j < sh.properties.length; j++) {
      if (sh.properties[j].type === 'Tex' && !/_mask|_normal|_bump|_spec|_cube|_dis|_emission|_emit|_noise|_ramp|_flow|_seam|_detail/i.test(sh.properties[j].name)) return sh.properties[j].name;
    }
    return null;
  }

  var CATS = ['Tất cả', 'Avatar', 'ArtVFX', 'MatCap', 'Fur', 'Vật thể', 'Khác'];
  function categoryOf(id) {
    if (id.indexOf('BRMobile/Avatar/') === 0 || id.indexOf('BRMobile/ArtVFX/Avatar/') === 0) return 'Avatar';
    if (id.indexOf('BRMobile/ArtVFX') === 0) return 'ArtVFX';
    if (id.indexOf('BRMobile/MatCap/') === 0) return 'MatCap';
    if (id === 'BRMobile/Fur' || id.indexOf('BRMobile/Fur') === 0) return 'Fur';
    if (/^BRMobile\/[^\/]+$/.test(id)) return 'Vật thể';
    return 'Khác';
  }
  function shortName(id) {
    return id.replace(/^BRMobile\//, '').replace(/^Legacy Shaders\//, 'Legacy/');
  }
  var BUNDLE_LABEL = { 'shaders': 'Bundle chính', 'optionalavatarres_commonab_shader': 'Avatar', 'optionalpetres_commonab_shader': 'Pet' };

  /* ---------------- normalize properties ---------------- */
  function heuristicRange(n) {
    n = n.toLowerCase();
    if (n.indexOf('cutoff') >= 0) return { min: 0, max: 1, def: 0.5 };
    if (n.indexOf('ambient') >= 0) return { min: 0, max: 8, def: 0.25 };
    if (n.indexOf('diffuse') >= 0 || n.indexOf('diffint') >= 0) return { min: 0, max: 1, def: 0.5 };
    if (n.indexOf('rimpower') >= 0) return { min: -20, max: 20, def: 4 };
    if (n.indexOf('rim') >= 0) return { min: 0, max: 2, def: 1 };
    if (n.indexOf('shininess') >= 0) return { min: 0.03, max: 1, def: 0.078 };
    if (n.indexOf('specularintensity') >= 0 || n.indexOf('specint') >= 0 || n.indexOf('gloss') >= 0) return { min: 0, max: 2, def: 1 };
    if (n.indexOf('normalintensity') >= 0) return { min: 0, max: 2, def: 1 };
    if (n.indexOf('power') >= 0) return { min: 0, max: 8, def: 2 };
    if (n.indexOf('mask') >= 0 || n.indexOf('alpha') >= 0) return { min: 0, max: 1, def: 1 };
    return { min: 0, max: 1, def: 0.5 };
  }
  function normalizeShader(sh) {
    sh.category = categoryOf(sh.id);
    sh.bundles = (sh.bundles || []).filter(function (b, i, arr) { return arr.indexOf(b) === i; });
    sh.propMap = {};
    sh.properties.forEach(function (p) {
      p.min = typeof p.min === 'number' ? p.min : null;
      p.max = typeof p.max === 'number' ? p.max : null;
      p._assumed = false;
      var n = p.name.toLowerCase();
      if (p.type === 'Range') {
        if (p.min == null || p.max == null || !isFinite(p.min) || !isFinite(p.max)) {
          var h = heuristicRange(p.name);
          p.min = h.min; p.max = h.max; if (typeof p.default !== 'number') p.default = h.def;
          p._assumed = true;
        }
        if (p.max <= p.min) { p.max = p.min + 1; p._assumed = true; }
        if (typeof p.default !== 'number' || !isFinite(p.default)) { p.default = p._assumed ? heuristicRange(p.name).def : (p.min + p.max) / 2; p._assumed = true; }
        p.default = clamp(p.default, p.min, p.max);
      } else if (p.type === 'Float' || p.type === 'Int') {
        if (typeof p.default !== 'number' || !isFinite(p.default)) {
          p.default = (n.indexOf('alpha') >= 0 || n.indexOf('mask') >= 0) ? 1 : 0; p._assumed = true;
        }
        if (p.type === 'Int') p.default = Math.round(p.default);
      } else if (p.type === 'Color') {
        if (!Array.isArray(p.default) || p.default.length < 3) {
          p.default = n.indexOf('spectator') >= 0 ? [0, 0, 0, 0] : [1, 1, 1, 1]; p._assumed = true;
        }
        while (p.default.length < 4) p.default.push(1);
        p.default = p.default.slice(0, 4).map(function (x) { return typeof x === 'number' && isFinite(x) ? x : 0; });
      } else if (p.type === 'Tex' || p.type === 'Cube') {
        if (typeof p.default !== 'string') { p.default = p.type === 'Cube' ? 'black' : 'white'; p._assumed = true; }
      } else if (p.type === 'Vector') {
        if (!Array.isArray(p.default)) { p.default = [0, 0, 0, 0]; p._assumed = true; }
        while (p.default.length < 4) p.default.push(0);
        p.default = p.default.slice(0, 4).map(function (x) { return typeof x === 'number' && isFinite(x) ? x : 0; });
      } else {
        if (p.default == null) { p.default = 0; p._assumed = true; }
      }
      sh.propMap[p.name] = p;
    });
    sh._primaryTex = primaryTexName(sh);
    // keyword list
    sh.kwSet = {};
    (sh.keywords || []).forEach(function (k) { sh.kwSet[k.name] = k.count; });
    sh.hasNight = !!sh.kwSet['BRNIGHT_ON'];
    sh.firstPass = null;
    (sh.subShaders || []).some(function (sub) {
      if (sub.passes && sub.passes.length) { sh.firstPass = { sub: sub, pass: sub.passes[0] }; return true; }
      return false;
    });
  }
  SHADERS.forEach(normalizeShader);

  /* ---------------- state ---------------- */
  var S = {
    current: null, view: 'welcome', values: {}, features: null, keywords: new Set(),
    overrides: { cull: '', zwrite: '', ztest: '', blend: '', colormask: '' },
    opts: { spin: true, night: false, spectator: false, outline: false, wire: false, model: 'character', rainbow: false, texKind: 0, dissolve: 0.35, customTexName: '', tintMode: 'auto', tint: '#ff8a3d', env: 0 },
    tab: 'make', query: '', cat: 'Tất cả', side: 'shaders', propQuery: '', onlyModified: false,
    glsl: { idx: 0, part: 'both', wrap: false }, glslVariants: null,
    ov: { sec: 'shaders', q: '', cat: 'Tất cả', glslOnly: false, favOnly: false, kw: '', prop: '', matQ: '', kwQ: '', propQ: '', sortKey: 'id', sortDir: 1, matOpen: {} }
  };

  /* ---------------- phong nen mo phong (env) ---------------- */
  var ENVS = [
    { name: 'dark', label: 'Tối', css: '', cap: ['#141a26', '#0a0d14'] },
    { name: 'studio', label: 'Studio', css: 'radial-gradient(70% 60% at 50% 35%, rgba(255,255,255,.16), transparent 65%), linear-gradient(160deg,#232a36 0%,#2f3947 55%,#161b24 100%)', cap: ['#2f3947', '#161b24'] },
    { name: 'sunset', label: 'Hoàng hôn', css: 'radial-gradient(70% 60% at 50% 45%, rgba(255,140,60,.35), transparent 65%), linear-gradient(160deg,#2a1424 0%,#4a2338 50%,#1a0d18 100%)', cap: ['#4a2338', '#1a0d18'] },
    { name: 'arctic', label: 'Bắc cực', css: 'radial-gradient(70% 60% at 50% 38%, rgba(100,220,255,.25), transparent 65%), linear-gradient(160deg,#071a2b 0%,#0e2f4a 55%,#06121f 100%)', cap: ['#0e2f4a', '#06121f'] },
    { name: 'neon', label: 'Neon', css: 'radial-gradient(60% 50% at 30% 25%, rgba(255,60,200,.28), transparent 65%), radial-gradient(55% 45% at 75% 80%, rgba(60,120,255,.28), transparent 70%), linear-gradient(160deg,#140a2a 0%,#1c1140 55%,#0a0718 100%)', cap: ['#1c1140', '#0a0718'] }
  ];

  /* ---------------- localStorage: yeu thich & gan day ---------------- */
  var LS_FAV = 'ffvn_sm_favs_v1', LS_RECENT = 'ffvn_sm_recent_v1';
  function lsGet(key, fallback) {
    try { var raw = window.localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; } catch (e) { return fallback; }
  }
  function lsSet(key, val) { try { window.localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} }
  var FAVS = (function () {
    var arr = lsGet(LS_FAV, []), o = {};
    if (Array.isArray(arr)) arr.forEach(function (id) { if (BY_ID[id]) o[id] = 1; });
    return o;
  })();
  var RECENT = (function () {
    var arr = lsGet(LS_RECENT, []);
    return Array.isArray(arr) ? arr.filter(function (id) { return !!BY_ID[id]; }).slice(0, 8) : [];
  })();
  function favCount() { return Object.keys(FAVS).length; }
  function toggleFav(id, silent) {
    if (!BY_ID[id]) return;
    if (FAVS[id]) delete FAVS[id]; else FAVS[id] = 1;
    lsSet(LS_FAV, Object.keys(FAVS));
    renderChips(); renderList(); renderSideOverview(); syncFavBtn();
    if (S.view === 'overview' && S.ov.sec === 'shaders') fillOvShaders();
    if (!silent) toast(FAVS[id] ? 'Đã thêm vào yêu thích ★' : 'Đã bỏ khỏi yêu thích');
  }
  function pushRecent(id) {
    if (!BY_ID[id]) return;
    var i = RECENT.indexOf(id); if (i >= 0) RECENT.splice(i, 1);
    RECENT.unshift(id); if (RECENT.length > 8) RECENT.length = 8;
    lsSet(LS_RECENT, RECENT); renderSideOverview();
  }
  function syncFavBtn() {
    var b = $('#favBtn'); if (!b) return;
    var fav = !!(S.current && FAVS[S.current.id]);
    b.classList.toggle('fav', fav);
    b.textContent = fav ? '★' : '☆';
    b.title = fav ? 'Bỏ yêu thích (phím F)' : 'Thêm vào yêu thích (phím F)';
  }

  function findProp() {
    var sh = S.current; if (!sh) return null;
    for (var i = 0; i < arguments.length; i++) {
      var nm = arguments[i];
      if (sh.propMap[nm]) return nm;
    }
    var lower = Array.prototype.map.call(arguments, function (x) { return x.toLowerCase(); });
    for (var j = 0; j < sh.properties.length; j++) {
      if (lower.indexOf(sh.properties[j].name.toLowerCase()) >= 0) return sh.properties[j].name;
    }
    return null;
  }
  function getNum() {
    var n = findProp.apply(null, arguments);
    if (n && typeof S.values[n] === 'number') return S.values[n];
    return null;
  }
  function getColor() {
    var n = findProp.apply(null, arguments);
    if (n && Array.isArray(S.values[n])) return S.values[n].slice(0, 3);
    return null;
  }
  function getColor4() {
    var n = findProp.apply(null, arguments);
    if (n && Array.isArray(S.values[n])) return S.values[n].slice(0, 4);
    return null;
  }

  function computeFeatures(sh) {
    var id = sh.id, low = id.toLowerCase();
    return {
      cartoon: /cartoon|toon/.test(low) || !!findProp('_DiffuseIntensity', '_DiffIntensity'),
      dissolve: /dissolve|erosion|burn|malfunction|\/erosion/.test(low) || !!findProp('_DisTex', '_DissolveTex', '_Dissolve', '_DissolveTex2', '_DissolveMask'),
      holo: /hologram/.test(low),
      fresnel: /fresnel/.test(low) || !!findProp('_FresnelColor', '_FresnelPower', '_Fresnel'),
      matcap: /matcap/.test(low),
      glass: /\/glass$|glass|alphablend|transparent|screenfade|fluid|distort/i.test(low),
      fur: low.indexOf('brmobile/fur') === 0 || /\/fur|fursway/.test(low),
      spec: !!findProp('_SpecularColor', '_Shininess', '_SpecularIntensity', '_SpecGloss', '_SpecularPower', '_SpecularmapGlossA', '_Gloss'),
      rim: !!findProp('_RimColor', '_RimPower'),
      cutout: !!findProp('_Cutoff'),
      night: sh.hasNight,
      spectator: !!findProp('_CharaSpectatorColor'),
      pbr: !!findProp('_MetallicGlossEmission', '_MetallicGlossMap', '_Cubemap', '_CubemapLow'),
      unlit: /unlit|particle|additive/i.test(id),
      ui: /^ui\//i.test(id)
    };
  }

  /* ---------------- sidebar ---------------- */
  function computeCatCounts() {
    var counts = { 'Tất cả': SHADERS.length, '__fav': favCount(), '__recent': RECENT.length };
    SHADERS.forEach(function (s) { counts[s.category] = (counts[s.category] || 0) + 1; });
    return counts;
  }
  function renderChips() {
    var counts = computeCatCounts();
    var labels = { '__fav': '★ Yêu thích', '__recent': '🕘 Gần đây' };
    var html = ['Tất cả', '__fav', '__recent'].map(function (c) {
      return '<button class="chip' + (S.cat === c ? ' active' : '') + (c.indexOf('__') === 0 ? ' chip-special' : '') + '" data-cat="' + esc(c) + '">' + (labels[c] || c) + '<small>' + counts[c] + '</small></button>';
    }).join('');
    html += CATS.filter(function (c) { return c !== 'Tất cả' && counts[c]; }).map(function (c) {
      return '<button class="chip' + (S.cat === c ? ' active' : '') + '" data-cat="' + esc(c) + '">' + esc(c) + '<small>' + counts[c] + '</small></button>';
    }).join('');
    $('#catChips').innerHTML = html;
  }
  function itemHTML(s) {
    var active = S.current && S.current.id === s.id ? ' active' : '';
    var fav = !!FAVS[s.id];
    var tags = '';
    if (s.materials && s.materials.length) tags += '<span class="tag tag-mat" title="Có material mẫu">' + s.materials.length + 'M</span>';
    tags += s.hasGlsl ? '<span class="tag tag-glsl" title="Có GLSL đã biên dịch">GLSL</span>' : '<span class="tag tag-form" title="Chỉ có ParsedForm">Form</span>';
    return '<button class="sh-item' + active + '" data-id="' + esc(s.id) + '"><span class="star' + (fav ? ' fav' : '') + '" role="button" title="' + (fav ? 'Bỏ yêu thích' : 'Thêm vào yêu thích (★)') + '" aria-label="Yêu thích">' + (fav ? '★' : '☆') + '</span><span class="nm">' + esc(shortName(s.id)) + '</span>' + tags + '</button>';
  }
  function shaderMatchesQuery(s, q) {
    if (!q) return true;
    if (s.id.toLowerCase().indexOf(q) >= 0 || shortName(s.id).toLowerCase().indexOf(q) >= 0) return true;
    if (s.category.toLowerCase().indexOf(q) >= 0) return true;
    for (var i = 0; i < s.properties.length; i++) if (s.properties[i].name.toLowerCase().indexOf(q) >= 0) return true;
    for (var j = 0; j < (s.keywords || []).length; j++) if (s.keywords[j].name.toLowerCase().indexOf(q) >= 0) return true;
    return false;
  }
  function getFilteredShaders() {
    var q = S.query.trim().toLowerCase();
    var list = SHADERS.filter(function (s) {
      if (S.cat === '__fav') { if (!FAVS[s.id]) return false; }
      else if (S.cat === '__recent') { if (RECENT.indexOf(s.id) < 0) return false; }
      else if (S.cat !== 'Tất cả' && s.category !== S.cat) return false;
      return shaderMatchesQuery(s, q);
    });
    if (S.cat === '__recent' && !q) list.sort(function (a, b) { return RECENT.indexOf(a.id) - RECENT.indexOf(b.id); });
    return list;
  }
  function renderList() {
    var q = S.query.trim().toLowerCase();
    var box = $('#shaderList');
    var list = getFilteredShaders();
    if (!list.length) {
      var msg = q ? 'Không tìm thấy shader nào khớp “' + esc(S.query) + '”.'
        : S.cat === '__fav' ? 'Chưa có shader yêu thích nào. Bấm ☆ trên một dòng, hoặc phím F khi xem shader.'
        : S.cat === '__recent' ? 'Chưa có lịch sử xem. Hãy mở một shader bất kỳ.'
        : 'Không có shader nào trong nhóm này.';
      box.innerHTML = '<div class="empty-list">' + msg + '</div>'; return;
    }
    var html = '';
    if (q || S.cat === '__fav' || S.cat === '__recent') {
      var head = q ? 'Kết quả' : (S.cat === '__fav' ? '★ Yêu thích' : '🕘 Gần đây');
      html += '<div class="list-head">' + head + '<i></i>' + list.length + '</div>' + list.map(itemHTML).join('');
    } else {
      CATS.forEach(function (cat) {
        if (cat === 'Tất cả') return;
        var group = list.filter(function (s) { return s.category === cat; });
        if (!group.length) return;
        html += '<div class="list-head">' + esc(cat) + '<i></i>' + group.length + '</div>' + group.map(itemHTML).join('');
      });
      var rest = list.filter(function (s) { return CATS.indexOf(s.category) < 0; });
      if (rest.length) html += '<div class="list-head">Khác<i></i>' + rest.length + '</div>' + rest.map(itemHTML).join('');
    }
    box.innerHTML = html;
  }
  function renderMaterials() {
    var box = $('#materialList');
    box.innerHTML = MATERIALS.map(function (m, i) {
      return '<button class="sh-item mat-item" data-mat="' + i + '"><span class="mn">' + esc(m.name) + '</span><span class="ms">→ ' + esc(m.shader) + (m.keywords.length ? ' · ' + esc(m.keywords.join(' ')) : '') + '</span></button>';
    }).join('');
  }

  /* ---------------- select shader ---------------- */
  function defaultValues(sh) {
    var v = {};
    sh.properties.forEach(function (p) { v[p.name] = clone(p.default); });
    return v;
  }
  function showView(view) {
    S.view = view;
    $('#welcome').hidden = view !== 'welcome';
    $('#detail').hidden = view !== 'detail';
    $('#viewOverview').hidden = view !== 'overview';
  }
  function showPane(side) {
    S.side = side;
    $$('.side-tab').forEach(function (x) { x.classList.toggle('active', x.dataset.src === side); });
    $('#paneShaders').hidden = side !== 'shaders';
    $('#paneMaterials').hidden = side !== 'materials';
    $('#paneOverview').hidden = side !== 'overview';
    if (side === 'overview') {
      renderSideOverview();
      $$('.ov-link').forEach(function (b) { b.classList.toggle('active', b.dataset.ov === S.ov.sec); });
    }
  }
  function selectShader(id, opts) {
    var sh = BY_ID[id]; if (!sh) return;
    opts = opts || {};
    if (opts.clearHash !== false) clearShareHash();
    if (S.fullscreen) setFullscreen(false);
    S.current = sh;
    S.values = defaultValues(sh);
    S.keywords = new Set();
    S.overrides = { cull: '', zwrite: '', ztest: '', blend: '', colormask: '' };
    S.propQuery = '';
    S.onlyModified = false;
    S.opts.model = 'character';
    if (S.opts.texKind !== 5) S.opts.texKind = 0;
    S.opts.wire = false;
    S.opts.dissolve = 0.35;
    S.opts.night = false;
    S.opts.spectator = false;
    S.features = computeFeatures(sh);
    S.opts.outline = S.features.cartoon;
    S.tab = 'make';
    S.glsl = { idx: 0, part: 'both', wrap: !!(S.glsl && S.glsl.wrap) };
    S.glslVariants = null;
    showView('detail');
    if (opts.tab) S.tab = opts.tab;
    pushRecent(id);
    renderList();
    renderHeader();
    switchTab(S.tab);
    renderMake();
    renderStructure();
    renderGLSL();
    updatePreview();
    syncFavBtn();
    closeSidebar();
    if (!opts.noScroll) window.scrollTo(0, 0);
  }

  function renderHeader() {
    var sh = S.current;
    var parts = sh.id.split('/');
    var crumb = parts.length > 1 ? parts.slice(0, -1).join(' / ') : 'Shader';
    $('#crumb').textContent = crumb;
    $('#shaderTitle').textContent = parts[parts.length - 1] + (parts.length > 1 ? '  ·  ' + sh.id : '');
    if (parts.length > 1) $('#shaderTitle').textContent = sh.id;
    var passCount = 0, subCount = (sh.subShaders || []).length;
    (sh.subShaders || []).forEach(function (s) { passCount += (s.passes || []).length; });
    var book = [];
    book.push('<span class="meta-chip' + (sh.hasGlsl ? ' cy' : ' pu') + '"><b>' + (sh.hasGlsl ? 'Có GLSL' : 'Chỉ ParsedForm') + '</b></span>');
    book.push('<span class="meta-chip">path_id <b>' + esc(sh.pathId && sh.pathId !== 'None' ? sh.pathId : '—') + '</b></span>');
    (sh.bundles || []).forEach(function (b) {
      book.push('<span class="meta-chip">' + esc(BUNDLE_LABEL[b] || b) + '</span>');
    });
    book.push('<span class="meta-chip">Properties <b>' + sh.properties.length + '</b></span>');
    book.push('<span class="meta-chip">SubShader <b>' + subCount + '</b></span>');
    book.push('<span class="meta-chip">Pass <b>' + passCount + '</b></span>');
    if (sh.variants) book.push('<span class="meta-chip or">Biến thể keyword <b>' + sh.variants.length + '</b></span>');
    if (sh.programCount) book.push('<span class="meta-chip">SubProgram <b>' + sh.programCount + '</b></span>');
    if (sh.fallback) book.push('<span class="meta-chip">Fallback <b>' + esc(sh.fallback) + '</b></span>');
    if (sh.materials && sh.materials.length) book.push('<span class="meta-chip or">Material mẫu <b>' + sh.materials.length + '</b></span>');
    $('#metaRow').innerHTML = book.join('');
  }

  /* ---------------- tabs ---------------- */
  function switchTab(tab) {
    S.tab = tab;
    $$('#tabs .tab').forEach(function (b) { b.classList.toggle('active', b.dataset.tab === tab); });
    $('#tab-make').hidden = tab !== 'make';
    $('#tab-structure').hidden = tab !== 'structure';
    $('#tab-glsl').hidden = tab !== 'glsl';
    if (tab === 'make' && window.ShaderPreview) window.ShaderPreview.resize();
  }

  /* ---------------- MAKE TAB ---------------- */
  function stepFor(min, max) {
    var span = max - min;
    if (span <= 0) return 0.01;
    var raw = span / 200;
    var mag = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
    var n = raw / mag;
    var nice = n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10;
    return nice * mag;
  }
  function isPropModified(p) { return !valEq(S.values[p.name], p.default); }
  function modifiedCount() {
    var sh = S.current; if (!sh) return 0; var n = 0;
    sh.properties.forEach(function (p) { if (isPropModified(p)) n++; });
    return n;
  }
  function updateModifiedUI() {
    var sh = S.current; if (!sh) return;
    var n = modifiedCount(), mc = $('#modCount'); if (mc) mc.textContent = n;
    var b = $('#onlyModified'); if (b) b.classList.toggle('on', !!S.onlyModified);
    $('#propCount').textContent = sh.properties.length + ' properties' + (n ? ' · ' + n + ' đã sửa' : '');
    $$('#propsBox .prop-row').forEach(function (row) {
      var p = sh.propMap[row.dataset.prop]; if (p) row.classList.toggle('modified', isPropModified(p));
    });
  }
  function propRowHTML(p) {
    var v = S.values[p.name];
    var assumed = p._assumed ? '<span class="prop-assumed" title="Giá trị/bounds suy luận vì bundle không lưu">ước lượng</span>' : '';
    var h = '<div class="prop-row' + (isPropModified(p) ? ' modified' : '') + '" data-prop="' + esc(p.name) + '">';
    h += '<div class="prop-head"><span class="prop-name">' + esc(p.display || p.name) + '</span><span class="prop-key">' + esc(p.name) + '</span><span class="prop-type t-' + esc(p.type) + '">' + esc(p.type === 'Tex' ? '2D' : p.type) + '</span>' + assumed + '<button type="button" class="prop-revert" title="Hoàn tác về mặc định" aria-label="Hoàn tác về mặc định">↺</button></div>';
    if (p.raw) h += '<div class="prop-desc">' + esc(p.raw.replace(/\s+/g, ' ')) + '</div>';
    else if (p._assumed) h += '<div class="prop-desc">Không có trong ParsedForm đầy đủ — bounds/mặc định ước lượng theo tên.</div>';
    h += '<div class="prop-ctrl">';
    if (p.type === 'Range') {
      var st = stepFor(p.min, p.max);
      h += '<input type="range" class="rng" min="' + p.min + '" max="' + p.max + '" step="' + st + '" value="' + v + '">';
      h += '<input type="number" class="num" min="' + p.min + '" max="' + p.max + '" step="' + st + '" value="' + fmtNum(v) + '">';
    } else if (p.type === 'Float' || p.type === 'Int') {
      h += '<input type="number" class="num num-wide" step="' + (p.type === 'Int' ? '1' : '0.01') + '" value="' + fmtNum(v) + '">';
    } else if (p.type === 'Color') {
      h += '<input type="color" class="col" value="' + rgbToHex(v) + '">';
      h += '<span class="prop-desc" style="margin:0">A</span><input type="number" class="num alpha-in" min="0" max="1" step="0.05" value="' + fmtNum(v[3]) + '" title="Alpha">';
      h += '<input type="text" class="colhex" value="' + rgbToHex(v).toUpperCase() + '" maxlength="7" spellcheck="false" autocomplete="off" title="Gõ mã màu hex bất kỳ (#RRGGBB)" aria-label="Mã màu hex">';
      h += '<button type="button" class="prop-dice" title="Màu ngẫu nhiên" aria-label="Màu ngẫu nhiên">🎲</button>';
    } else if (p.type === 'Tex' || p.type === 'Cube') {
      h += '<span class="tex-static">' + (p.type === 'Cube' ? 'CUBE' : '2D') + ' · mặc định "' + esc(p.default) + '"</span>';
    } else if (p.type === 'Vector') {
      h += '<div class="vec-grid">' + [0, 1, 2, 3].map(function (i) {
        return '<input type="number" class="num vec" data-i="' + i + '" step="0.01" value="' + fmtNum(v[i]) + '">';
      }).join('') + '</div>';
    } else {
      h += '<input type="number" class="num num-wide" step="0.01" value="' + fmtNum(v) + '">';
    }
    h += '</div></div>';
    return h;
  }
  function renderProps() {
    var sh = S.current; if (!sh) return;
    var q = S.propQuery.trim().toLowerCase();
    var only = S.onlyModified;
    var list = sh.properties.filter(function (p) {
      if (only && !isPropModified(p)) return false;
      if (!q) return true;
      return p.name.toLowerCase().indexOf(q) >= 0 || (p.display || '').toLowerCase().indexOf(q) >= 0;
    });
    var box = $('#propsBox');
    if (!sh.properties.length) { box.innerHTML = '<div class="prop-empty">Shader này không có Property nào trong ParsedForm.</div>'; updateModifiedUI(); return; }
    if (!list.length) {
      box.innerHTML = '<div class="prop-empty">' + (only && !q ? 'Chưa có thuộc tính nào bị sửa so với mặc định. Hãy kéo slider hoặc đổi màu để thử.' : 'Không có property khớp bộ lọc.') + '</div>';
      updateModifiedUI(); return;
    }
    box.innerHTML = list.map(propRowHTML).join('');
    updateModifiedUI();
  }
  function syncPropInputs() {
    var sh = S.current; if (!sh) return;
    $$('#propsBox .prop-row').forEach(function (row) {
      var name = row.dataset.prop, p = sh.propMap[name], v = S.values[name];
      if (!p) return;
      if (p.type === 'Range') {
        var r = $('.rng', row), n = $('.num', row);
        if (r) r.value = v; if (n && document.activeElement !== n) n.value = fmtNum(v);
      } else if (p.type === 'Color') {
        var c = $('.col', row), a = $('.alpha-in', row), hx = $('.colhex', row);
        if (c) c.value = rgbToHex(v); if (a && document.activeElement !== a) a.value = fmtNum(v[3]); if (hx) { hx.classList.remove('bad'); if (document.activeElement !== hx) hx.value = rgbToHex(v).toUpperCase(); }
      } else if (p.type === 'Vector') {
        $$('.vec', row).forEach(function (inp, i) { if (document.activeElement !== inp) inp.value = fmtNum(v[i]); });
      } else if (p.type !== 'Tex' && p.type !== 'Cube') {
        var nn = $('.num', row); if (nn && document.activeElement !== nn) nn.value = fmtNum(v);
      }
    });
  }

  function renderKeywordToggles() {
    var sh = S.current; if (!sh) return;
    var box = $('#kwToggles');
    var html = '';
    var kws = (sh.keywords || []).map(function (k) { return k.name; });
    // them keyword tu material mau (neu co) khong nam trong danh sach
    S.keywords.forEach(function (k) { if (kws.indexOf(k) < 0) kws.push(k); });
    if (!kws.length) { box.innerHTML = '<span class="card-sub">Shader này không có keyword nào.</span>'; return; }
    kws.forEach(function (k) {
      var locked = !!SYS_KEYWORDS[k];
      var on = locked ? (k === 'DIRECTIONAL') : S.keywords.has(k);
      var cnt = sh.kwSet[k];
      var title = locked ? 'Keyword hệ thống của Unity (tự bật theo môi trường) — không xuất vào shaderKeywords' : (cnt ? cnt + ' subprogram' : 'Keyword từ material mẫu');
      html += '<button type="button" class="kw-toggle' + (on ? ' on' : '') + (locked ? ' locked' : '') + '" data-kw="' + esc(k) + '" title="' + esc(title) + '">' + esc(k) + '</button>';
    });
    box.innerHTML = html;
  }
  function renderMatSampleRow() {
    var sh = S.current;
    var row = $('#matSampleRow');
    var mats = MATERIALS.filter(function (m) { return m.shader === sh.id || (m.shaderPathId && m.shaderPathId === sh.pathId); });
    if (!mats.length) { row.hidden = true; return; }
    row.hidden = false;
    $('#matSampleSel').innerHTML = mats.map(function (m, i) {
      return '<option value="' + MATERIALS.indexOf(m) + '">' + esc(m.name) + '</option>';
    }).join('');
  }
  function renderMake() {
    var sh = S.current; if (!sh) return;
    var f = S.features;
    $('#optNight').closest('label').hidden = !f.night;
    $('#wrapSpectator').hidden = !f.spectator;
    $('#dissolveBlock').hidden = !f.dissolve;
    $('#optDissolve').value = S.opts.dissolve;
    $('#dissolveVal').textContent = Number(S.opts.dissolve).toFixed(2);
    $('#optOutline').checked = S.opts.outline;
    $('#optWire').checked = S.opts.wire;
    $('#optSpin').checked = S.opts.spin;
    $('#optNight').checked = S.opts.night;
    $('#optSpectator').checked = S.opts.spectator;
    $('#optRainbow').checked = !!S.opts.rainbow;
    $('#optModel').value = S.opts.model;
    var oe = $('#optEnv'); if (oe) oe.value = String(S.opts.env || 0);
    applyEnvStyles();
    $('#texKind').value = String(S.opts.texKind);
    if ($('#texKindName')) $('#texKindName').textContent = sh._primaryTex || '_MainTex';
    $('#texCustomRow').hidden = S.opts.texKind !== 5;
    $('#texCustomName').textContent = S.opts.customTexName || 'chưa có ảnh';
    $('#noGlslNote').hidden = !!sh.hasGlsl;
    $('#propFilter').value = S.propQuery;
    renderProps();
    renderKeywordToggles();
    renderMatSampleRow();
    renderEffectChips();
    refreshStateSelects();
  }
  function refreshStateSelects() {
    $('#stCull').value = S.overrides.cull;
    $('#stZWrite').value = S.overrides.zwrite;
    $('#stZTest').value = S.overrides.ztest;
    $('#stBlend').value = S.overrides.blend;
    $('#stColorMask').value = S.overrides.colormask;
  }
  function renderEffectChips() {
    var f = S.features, sh = S.current, box = $('#effectChips'), out = [];
    function add(label, cls) { out.push('<span class="fx-chip ' + (cls || '') + '">' + label + '</span>'); }
    if (S.opts.rainbow) add('🌈 Cầu vồng 7 màu · mô phỏng dvi', 'rb');
    if (f.cartoon) add('Cartoon / diffuse sàn', 'or');
    if (f.rim) add('Rim light', '');
    if (f.fresnel) add('Fresnel', '');
    if (f.spec) add('Specular', 'gr');
    if (f.cutout) add('Cutout alpha', 'pu');
    if (f.dissolve) add('Dissolve', 'or');
    if (f.holo) add('Hologram', '');
    if (f.matcap) add('MatCap', 'gr');
    if (f.glass) add('Trong suốt / alpha blend', '');
    if (f.fur) add('Fur shell', 'or');
    if (f.night) add('BRNIGHT_ON', 'pu');
    if (f.spectator) add('Spectator color', 'pu');
    if (f.pbr) add('PBR / cubemap (mô phỏng nhẹ)', 'gr');
    if (f.ui) add('UI / unlit', '');
    else if (f.unlit) add('Unlit / particle', '');
    if (!out.length) out.push('<span class="fx-chip" style="opacity:.6">Không có hiệu ứng đặc trưng — mô phỏng diffuse cơ bản</span>');
    box.innerHTML = out.join('');
  }

  /* ---------------- preview state ---------------- */
  function firstPassState(key) {
    var sh = S.current; if (!sh || !sh.firstPass) return '';
    var st = sh.firstPass.pass.states || {};
    for (var k in st) if (k.toLowerCase() === key && typeof st[k] === 'string') return st[k];
    return '';
  }
  var CULL_ENUM = { 0: 'Off', 1: 'Front', 2: 'Back' };
  var ZTEST_ENUM = { 1: 'Never', 2: 'Less', 3: 'Equal', 4: 'LEqual', 5: 'Greater', 6: 'NotEqual', 7: 'GEqual', 8: 'Always' };
  var BLEND_ENUM = { 0: 'Zero', 1: 'One', 2: 'DstColor', 3: 'SrcColor', 4: 'OneMinusDstColor', 5: 'SrcAlpha', 6: 'OneMinusSrcColor', 7: 'DstAlpha', 8: 'OneMinusDstAlpha', 9: 'SrcAlphaSaturate', 10: 'OneMinusSrcAlpha' };
  function resolveRenderState() {
    var sh = S.current, f = S.features;

    // Cull: state trong text shader > property kiểu _Cull (0 Off / 1 Front / 2 Back) > mặc định
    var rawCull = firstPassState('cull'), cull = null;
    if (/off/i.test(rawCull)) cull = 'Off'; else if (/front/i.test(rawCull)) cull = 'Front'; else if (/back/i.test(rawCull)) cull = 'Back';
    if (!cull) {
      var cullNum = getNum('_Cull', '_MyCullMode', '_CullMode');
      cull = (cullNum != null && CULL_ENUM[Math.round(cullNum)]) || 'Back';
    }

    // ZTest: text > _ZTest (Unity CompareFunction enum) > LEqual
    var ztest = null, zt = firstPassState('ztest');
    if (/never/i.test(zt)) ztest = 'Never';
    else if (/lequal|lessequal/i.test(zt)) ztest = 'LEqual';
    else if (/greater/i.test(zt) && /equal/i.test(zt)) ztest = 'GEqual';
    else if (/greater/i.test(zt)) ztest = 'Greater';
    else if (/always/i.test(zt)) ztest = 'Always';
    else if (/notequal/i.test(zt)) ztest = 'NotEqual';
    else if (/equal/i.test(zt)) ztest = 'Equal';
    else if (/less/i.test(zt)) ztest = 'Less';
    if (!ztest) {
      var ztNum = getNum('_ZTest', '_MyZTest');
      ztest = (ztNum != null && ZTEST_ENUM[Math.round(ztNum)]) || 'LEqual';
    }

    // ZWrite: text > _ZWrite/_ZWrite2 > On
    var zwrite = null, zw = firstPassState('zwrite');
    if (/off/i.test(zw)) zwrite = 'Off'; else if (/\bon\b/i.test(zw)) zwrite = 'On';
    if (!zwrite) {
      var zwNum = getNum('_ZWrite2', '_ZWrite', '_MyZWrite');
      zwrite = zwNum != null ? (zwNum >= 1 ? 'On' : 'Off') : 'On';
    }

    var tags = (sh.firstPass && sh.firstPass.sub && sh.firstPass.sub.tags) || {};
    var ptags = (sh.firstPass && sh.firstPass.pass && sh.firstPass.pass.tags) || {};
    var renderType = tags.RenderType || ptags.RenderType || '';
    var queue = tags.QUEUE || ptags.QUEUE || '';
    var blend = 'Opaque';

    // Blend: text shader > _SourceAlpha/_DestAlpha (hoặc _SourceBlend/_DestBlend, _BlendSrc/_BlendDst)
    var rawBlend = firstPassState('blend');
    if (rawBlend) {
      blend = rawBlend.replace(/^Blend\s+/i, '').trim();
    } else {
      var srcNum = getNum('_SourceAlpha', '_SourceBlend', '_BlendSrc');
      var dstNum = getNum('_DestAlpha', '_DestBlend', '_BlendDst');
      if (srcNum != null && dstNum != null) {
        var srcB = BLEND_ENUM[Math.round(srcNum)], dstB = BLEND_ENUM[Math.round(dstNum)];
        if (srcB && dstB) blend = srcB + ' ' + dstB;
      }
    }
    if (blend === 'Opaque' && (f.glass || /transparent/i.test(renderType) || /transparent/i.test(queue))) {
      blend = 'SrcAlpha OneMinusSrcAlpha';
    }
    if (/additive/i.test(sh.id) && blend === 'Opaque') blend = 'One One';
    if (blend === 'One Zero') blend = 'Opaque';

    if (S.overrides.cull) cull = S.overrides.cull;
    if (S.overrides.ztest) ztest = S.overrides.ztest;
    if (S.overrides.zwrite) zwrite = S.overrides.zwrite;
    if (S.overrides.blend) blend = S.overrides.blend;
    var colorMask = S.overrides.colormask || 'RGBA';
    if (colorMask === 'RGBA (Alpha off)') colorMask = 'RGB';
    return { cull: cull, ztest: ztest, zwrite: zwrite, blend: blend, colorMask: colorMask };
  }
  function buildPreviewState() {
    var sh = S.current, f = S.features, o = S.opts;
    var rawTint = getColor('_Color', '_TintColor', '_MainColor', '_BaseColor', '_DiffColor', '_MatCapColor', '_Color_Tex') || [1, 1, 1];
    var tint;
    if (o.tintMode === 'manual') {
      tint = hexToRgb(o.tint);
    } else {
      tint = [clamp(rawTint[0], 0, 1), clamp(rawTint[1], 0, 1), clamp(rawTint[2], 0, 1)];
      if (isBoringColor(tint)) tint = autoColorFor(sh); // shader mac dinh trang/xam -> to mau song dong cho de nhin
    }
    var ambientRaw = getNum('_Ambientlight', '_AmbientLight');
    var ambient = ambientRaw == null ? 0.28 : 0.12 + clamp(ambientRaw, 0, 8) * 0.22;
    var diffRaw = getNum('_DiffuseIntensity', '_DiffIntensity', '_DiffuseIntensity2');
    var diffFloor = f.cartoon ? clamp(0.16 + (diffRaw == null ? 0.5 : clamp(diffRaw, 0, 3)) * 0.28, 0.14, 0.68) : 0;
    var shinRaw = getNum('_Shininess', '_Glossiness', '_Smoothness');
    var glossRaw = getNum('_Gloss');
    var shinExp = glossRaw != null ? clamp(glossRaw * 1.6, 2, 180) : 4 + clamp(shinRaw == null ? 0.25 : shinRaw, 0, 1) * 170;
    var specInt = 0;
    if (f.spec) {
      var si = getNum('_SpecularIntensity', '_SpecIntensity', '_SpecPower');
      specInt = si == null ? (shinRaw != null ? 1.05 : 0.7) : clamp(si, 0, 3) * 0.75;
    }
    var rimPowerRaw = getNum('_RimPower', '_FresnelPower');
    var rimPower = rimPowerRaw == null ? 3.2 : clamp(rimPowerRaw < 0 ? 1 : rimPowerRaw, 0.6, 10);
    var rimStrength = f.fresnel ? 0.8 : (f.rim ? 0.85 : (f.holo ? 0.55 : 0));
    var rimColor = getColor('_RimColor', '_FresnelColor') || [0.45, 0.8, 1.0];
    var rs = resolveRenderState();
    var mesh;
    if (o.model === 'auto') mesh = sh.id.indexOf('BRMobile/Avatar/') === 0 ? 'character' : ((f.matcap || /reflection|bumped|specular|matcap/i.test(sh.id)) ? 'torus' : 'sphere');
    else mesh = o.model;
    if (mesh === 'character' && !(window.FFVNCharacter && window.FFVNCharacter.buildMesh)) mesh = 'capsule';
    var cull = rs.cull.toLowerCase();
    var glass = f.glass && !f.cutout;
    var alpha = 1;
    var alphaNum = getNum('_Alpha', '_AlphaMask');
    if (alphaNum != null) alpha *= clamp(alphaNum, 0, 1);
    var opacityNum = getNum('_Opacity');
    if (opacityNum != null) alpha *= clamp(opacityNum, 0, 1);
    var tint4 = getColor4('_Color', '_MainColor', '_TintColor');
    if (tint4 && tint4.length > 3) alpha *= clamp(tint4[3], 0, 1);
    return {
      mesh: mesh,
      cull: cull === 'off' ? 'off' : cull,
      wire: !!o.wire,
      outline: !!o.outline,
      spin: !!o.spin,
      texKind: o.texKind,
      tint: [clamp(tint[0], 0, 1), clamp(tint[1], 0, 1), clamp(tint[2], 0, 1)],
      specColor: getColor('_SpecularColor', '_SpecColor') || [1, 1, 1],
      specInt: specInt,
      shininess: shinExp,
      rimColor: [clamp(rimColor[0], 0, 1), clamp(rimColor[1], 0, 1), clamp(rimColor[2], 0, 1)],
      rimPower: rimPower,
      rimStrength: rimStrength,
      fresnel: f.fresnel,
      ambient: ambient,
      diffFloor: diffFloor,
      cutout: f.cutout,
      cutoff: clamp(getNum('_Cutoff') == null ? 0.5 : getNum('_Cutoff'), 0, 1),
      dissolveOn: f.dissolve,
      dissolve: o.dissolve,
      dissolveColor: [1.0, 0.55, 0.15],
      holo: f.holo,
      matcap: f.matcap,
      glass: glass,
      blended: glass || rs.blend !== 'Opaque',
      blendMode: glass ? 'SrcAlpha OneMinusSrcAlpha' : rs.blend,
      alpha: alpha,
      pbr: f.pbr,
      fur: f.fur,
      night: !!o.night,
      spectator: !!o.spectator && f.spectator,
      spectatorColor: getColor('_CharaSpectatorColor') || [0.08, 0.08, 0.1],
      invincible: S.keywords.has('BRCHARA_INVINCIBLE'),
      rainbow: !!o.rainbow
    };
  }
  var previewInited = false, previewOK = false;
  function initPreview() {
    if (previewInited) return;
    previewInited = true;
    var canvas = $('#glCanvas');
    try {
      previewOK = window.ShaderPreview.init(canvas, function (fps, mode) {
        var b = $('#previewFps'); if (!b) return;
        if (mode === '2d') {
          b.textContent = (fps > 0 ? fps + ' FPS · ' : '') + '2D fallback';
          b.title = 'WebGL không khả dụng — đang mô phỏng bằng Canvas 2D';
        } else if (mode === 'webgl') {
          b.textContent = fps + ' FPS · WebGL';
          b.title = 'WebGL';
        } else if (mode === 'none') {
          $('#glCanvas').style.display = 'none';
          $('#stageFallback').hidden = false;
          b.textContent = 'Không khả dụng';
        }
      });
    } catch (e) { console.error(e); previewOK = false; }
    if (!previewOK) {
      canvas.style.display = 'none';
      $('#stageFallback').hidden = false;
      $('#previewFps').textContent = 'WebGL lỗi';
    }
  }
  function updatePreview() {
    if (!S.current) return;
    initPreview();
    var st = buildPreviewState();
    var badge = $('#previewModeBadge');
    if (badge) badge.textContent = S.current.id.split('/').pop() + ' · mô phỏng';
    var ti = $('#optTint'), thx = rgbToHex(st.tint);
    if (ti && ti.value.toLowerCase() !== thx) ti.value = thx;
    var ta = $('#optTintAuto'); if (ta) ta.classList.toggle('on', S.opts.tintMode !== 'manual');
    if (previewOK) window.ShaderPreview.update(st);
  }

  /* ---------------- phong nen, toan man hinh, anh chup ---------------- */
  function applyEnvStyles() {
    var stage = $('#previewStage'); if (!stage) return;
    var env = ENVS[S.opts.env] || ENVS[0];
    stage.style.background = env.css || '';
    stage.setAttribute('data-env', env.name);
  }
  function setFullscreen(on) {
    var stage = $('#previewStage'); if (!stage) return;
    S.fullscreen = !!on;
    stage.classList.toggle('stage-full', !!on);
    document.body.classList.toggle('stage-locked', !!on);
    var b = $('#stageFull');
    if (b) { b.textContent = on ? '✕' : '⛶'; b.title = on ? 'Thoát toàn màn hình (Esc)' : 'Xem toàn màn hình (Esc để thoát)'; b.setAttribute('aria-label', on ? 'Thoát toàn màn hình' : 'Toàn màn hình'); }
    if (window.ShaderPreview && window.ShaderPreview.resize) {
      window.ShaderPreview.resize();
      setTimeout(function () { window.ShaderPreview.resize(); }, 60);
    }
  }
  function takeShot() {
    if (!S.current) return;
    var env = ENVS[S.opts.env] || ENVS[0], url = null;
    try { url = (window.ShaderPreview && window.ShaderPreview.snapshot) ? window.ShaderPreview.snapshot(env.cap) : null; } catch (e) { url = null; }
    if (!url) { toast('Chưa có khung hình để chụp — hãy đợi bản xem trước tải xong'); return; }
    var a = document.createElement('a'); a.href = url; a.download = fileBase() + '_preview.png'; document.body.appendChild(a); a.click();
    setTimeout(function () { document.body.removeChild(a); }, 400);
    toast('Đã lưu ảnh preview: ' + fileBase() + '_preview.png');
  }

  /* ---------------- chia se lien ket / khoi phuc cau hinh ---------------- */
  function clearShareHash() {
    if ((location.hash || '').indexOf('cfg=') < 0) return;
    try { history.replaceState(null, '', location.pathname + location.search); }
    catch (e) { try { location.hash = ''; } catch (e2) {} }
  }
  function roundArr(a, d) { return a.map(function (x) { return round(Number(x) || 0, d == null ? 4 : d); }); }
  function serializeConfig() {
    var sh = S.current, props = {};
    sh.properties.forEach(function (p) { if (isPropModified(p)) props[p.name] = Array.isArray(S.values[p.name]) ? roundArr(S.values[p.name], 4) : S.values[p.name]; });
    var rs = {};
    ['cull', 'zwrite', 'ztest', 'blend', 'colormask'].forEach(function (k) { if (S.overrides[k]) rs[k] = S.overrides[k]; });
    return {
      v: 1, sh: sh.id, p: props,
      kw: Array.from(S.keywords).filter(function (k) { return !SYS_KEYWORDS[k]; }),
      rs: rs,
      o: {
        spin: !!S.opts.spin, night: !!S.opts.night, spectator: !!S.opts.spectator, outline: !!S.opts.outline, wire: !!S.opts.wire,
        model: S.opts.model, rainbow: !!S.opts.rainbow, texKind: S.opts.texKind === 5 ? 0 : S.opts.texKind, dissolve: round(Number(S.opts.dissolve) || 0, 3),
        tintMode: S.opts.tintMode, tint: S.opts.tint, env: S.opts.env || 0
      }
    };
  }
  function buildShareURL() {
    return location.href.split('#')[0] + '#cfg=' + b64UrlEnc(JSON.stringify(serializeConfig()));
  }
  function shareCurrent() {
    if (!S.current) return;
    var enc = b64UrlEnc(JSON.stringify(serializeConfig()));
    try { history.replaceState(null, '', location.href.split('#')[0] + '#cfg=' + enc); }
    catch (e) { try { location.hash = 'cfg=' + enc; } catch (e2) {} }
    var url = location.href.split('#')[0] + '#cfg=' + enc;
    copyText(url).then(function (ok) {
      toast(ok ? 'Đã sao chép liên kết chia sẻ cấu hình' : 'Không copy được — liên kết đã cập nhật trên thanh địa chỉ');
    });
  }
  var RS_ALLOWED = {
    cull: ['Off', 'Back', 'Front'], zwrite: ['On', 'Off'], ztest: ['LEqual', 'Less', 'Greater', 'Always', 'Equal'],
    blend: ['Opaque', 'SrcAlpha OneMinusSrcAlpha', 'One One', 'SrcAlpha One', 'One OneMinusSrcAlpha'],
    colormask: ['RGBA', 'RGB', 'None']
  };
  function cleanOverrides(obj) {
    var out = { cull: '', zwrite: '', ztest: '', blend: '', colormask: '' };
    if (!obj || typeof obj !== 'object') return out;
    Object.keys(out).forEach(function (k) {
      var v = obj[k]; if (typeof v !== 'string') return;
      if (k === 'colormask' && v === 'RGBA (Alpha off)') v = 'RGB';
      if (RS_ALLOWED[k].indexOf(v) >= 0) out[k] = v;
    });
    return out;
  }
  function applyShareOpts(o) {
    if (!o || typeof o !== 'object') return;
    var f = S.features;
    if (typeof o.spin === 'boolean') S.opts.spin = o.spin;
    if (typeof o.night === 'boolean') S.opts.night = o.night && f.night;
    if (typeof o.spectator === 'boolean') S.opts.spectator = o.spectator && f.spectator;
    if (typeof o.outline === 'boolean') S.opts.outline = o.outline;
    if (typeof o.wire === 'boolean') S.opts.wire = o.wire;
    if (['auto', 'sphere', 'capsule', 'torus', 'character'].indexOf(o.model) >= 0) S.opts.model = o.model;
    if (typeof o.rainbow === 'boolean') S.opts.rainbow = o.rainbow;
    if (typeof o.texKind === 'number' && o.texKind >= 0 && o.texKind <= 4) S.opts.texKind = Math.floor(o.texKind);
    if (typeof o.dissolve === 'number' && isFinite(o.dissolve)) S.opts.dissolve = clamp(o.dissolve, 0, 1);
    if (o.tintMode === 'manual' || o.tintMode === 'auto') S.opts.tintMode = o.tintMode;
    if (typeof o.tint === 'string' && /^#[0-9a-f]{6}$/i.test(o.tint)) S.opts.tint = o.tint.toLowerCase();
    if (typeof o.env === 'number' && o.env >= 0 && o.env < ENVS.length) S.opts.env = Math.floor(o.env);
  }
  function applyShareConfig(cfg, silent) {
    if (!cfg || typeof cfg !== 'object' || !BY_ID[cfg.sh]) { if (!silent) toast('Liên kết chia sẻ không hợp lệ hoặc shader không tồn tại'); return false; }
    selectShader(cfg.sh, { noScroll: true, clearHash: false, tab: 'make' });
    var sh = S.current;
    if (cfg.p && typeof cfg.p === 'object') {
      Object.keys(cfg.p).forEach(function (k) {
        var p = sh.propMap[k]; if (!p) return;
        var v = cfg.p[k], def = p.default;
        if (typeof def === 'number' && typeof v === 'number' && isFinite(v)) S.values[k] = p.type === 'Range' ? clamp(v, p.min, p.max) : (p.type === 'Int' ? Math.round(v) : v);
        else if (Array.isArray(def) && Array.isArray(v) && v.length >= 3) {
          var arr = def.slice();
          for (var i = 0; i < Math.min(arr.length, v.length); i++) { var x = Number(v[i]); arr[i] = isFinite(x) ? x : def[i]; }
          S.values[k] = arr;
        }
      });
    }
    S.keywords = new Set((Array.isArray(cfg.kw) ? cfg.kw : []).filter(function (k) { return typeof k === 'string' && !SYS_KEYWORDS[k]; }));
    S.overrides = cleanOverrides(cfg.rs);
    applyShareOpts(cfg.o);
    if (S.opts.night && sh.hasNight) S.keywords.add('BRNIGHT_ON');
    renderMake(); updatePreview(); updateModifiedUI();
    if (!silent) toast('Đã khôi phục cấu hình đã chia sẻ');
    return true;
  }
  function tryLoadHash() {
    var m = /(?:^#|&)cfg=([^&]+)/.exec(location.hash || '');
    if (!m) return false;
    try { return applyShareConfig(JSON.parse(b64UrlDec(m[1])), false); }
    catch (e) { console.warn('Share link decode error', e); toast('Liên kết chia sẻ không đọc được'); return false; }
  }

  /* ---------------- STRUCTURE TAB ---------------- */
  var STATE_LABEL = { cull: 'Cull', ztest: 'ZTest', zwrite: 'ZWrite', offset: 'Offset', blend: 'Blend', blendop: 'BlendOp', colormask: 'ColorMask', alphatomask: 'AlphaToMask', zclip: 'ZClip', lighting: 'Lighting', fog: 'Fog', separatespecular: 'SeparateSpecular', stencil: 'Stencil', usepass: 'UsePass' };
  function tagChips(tags) {
    return Object.keys(tags || {}).map(function (k) { return '<span class="tagkv"><b>' + esc(k) + '</b> ' + esc(tags[k]) + '</span>'; }).join('');
  }
  function renderStructure() {
    var sh = S.current, box = $('#tab-structure');
    var subCount = (sh.subShaders || []).length, passCount = 0;
    (sh.subShaders || []).forEach(function (s) { passCount += (s.passes || []).length; });
    var h = '';
    if (!sh.hasGlsl) {
      h += '<div class="card" style="border-color:rgba(169,130,255,.3);background:rgba(169,130,255,.05)"><b>Shader chỉ có ParsedForm.</b> <span class="card-sub">' + esc(sh.note || 'Bundle avatar/pet không chứa GpuProgram đã biên dịch cho shader này, nên không có GLSL và không có tên biến/thuật toán chi tiết.') + '</span>' + (sh.propsFrom02 ? ' <span class="card-sub">· Properties có bounds/default lấy từ <code>02_CAU_TRUC_CHI_TIET_SHADERS_NHAN_VAT.txt</code>.</span>' : '') + '</div>';
    }
    h += '<div class="card"><div class="card-head"><h3>Tổng quan</h3></div><div class="kv-grid">' +
      '<div class="kv"><span>Shader</span><b class="mono">' + esc(sh.id) + '</b></div>' +
      '<div class="kv"><span>Path ID</span><b class="mono">' + esc(sh.pathId || '—') + '</b></div>' +
      '<div class="kv"><span>Nguồn</span><b>' + (sh.bundles || []).map(function (b) { return esc(BUNDLE_LABEL[b] || b); }).join(' + ') + '</b></div>' +
      '<div class="kv"><span>Fallback</span><b class="mono">' + esc(sh.fallback || '—') + '</b></div>' +
      '<div class="kv"><span>CustomEditor</span><b class="mono">' + esc(sh.customEditor || '—') + '</b></div>' +
      '<div class="kv"><span>SubShader / Pass</span><b>' + subCount + ' / ' + passCount + '</b></div>' +
      '<div class="kv"><span>Properties</span><b>' + sh.properties.length + '</b></div>' +
      '<div class="kv"><span>Biến thể keyword</span><b>' + ((sh.variants || []).length || '—') + '</b></div>' +
      '<div class="kv"><span>SubProgram (gốc)</span><b>' + (sh.programCount || '—') + '</b></div>' +
      '</div></div>';

    // Properties table
    if (sh.properties.length) {
      h += '<div class="card"><div class="card-head"><h3>Properties gốc</h3><span class="card-sub">' + sh.properties.length + ' thuộc tính</span></div><div class="table-wrap"><table class="tbl"><thead><tr><th>Tên</th><th>Hiển thị</th><th>Kiểu</th><th>Mặc định</th><th>Attribute</th></tr></thead><tbody>';
      sh.properties.forEach(function (p) {
        var typ = p.type === 'Range' ? 'Range(' + fmtNum(p.min) + ', ' + fmtNum(p.max) + ')' : (p.type === 'Tex' ? '2D' : p.type);
        var def = Array.isArray(p.default) ? '(' + p.default.map(fmtNum).join(', ') + ')' : (typeof p.default === 'string' ? '"' + p.default + '"' : fmtNum(p.default));
        var attrs = (p.attrs || []).map(function (a) { return '<span class="attr-chip">[' + esc(a) + ']</span>'; }).join('') + (p._assumed ? '<span class="prop-assumed">ước lượng</span>' : '');
        h += '<tr><td class="mono">' + esc(p.name) + '</td><td>' + esc(p.display) + '</td><td>' + esc(typ) + '</td><td class="mono">' + esc(def) + '</td><td>' + (attrs || '<span class="card-sub">—</span>') + '</td></tr>';
      });
      h += '</tbody></table></div></div>';
    }

    // SubShaders
    h += '<div class="card"><div class="card-head"><h3>SubShader &amp; Pass</h3><span class="card-sub">thứ tự ưu tiên từ trên xuống</span></div>';
    if (!subCount) h += '<p class="inline-note">Không đọc được SubShader nào từ file.</p>';
    (sh.subShaders || []).forEach(function (sub, si) {
      h += '<div class="subshader"><div class="ss-head"><span class="ss-title">SubShader[' + si + ']</span>' + (sub.lod != null ? '<span class="ss-lod">LOD ' + esc(sub.lod) + '</span>' : '') + '<div class="tagline">' + tagChips(sub.tags) + '</div></div>';
      (sub.passes || []).forEach(function (p, pi) {
        var states = p.states || {};
        var chips = [];
        Object.keys(states).forEach(function (k) {
          var v = states[k];
          if (v == null || v === '') return;
          chips.push('<span class="state-chip">' + esc(STATE_LABEL[k] || STATE_LABEL[k.toLowerCase()] || k) + ': ' + esc(String(v)) + '</span>');
        });
        if (!chips.length) chips.push('<span class="state-chip none">chưa trích được state (mặc định Unity)</span>');
        var pc = p.progCount || {};
        var progTxt = Object.keys(pc).map(function (k) { return pc[k] + ' ' + k; }).join(' · ');
        h += '<div class="pass"><div class="pass-head"><span class="pass-name">Pass[' + pi + '] ' + (p.name ? '"' + esc(p.name) + '"' : '(không tên)') + '</span>' +
          (p.gpuProgramId != null ? '<span class="pass-id">GpuProgramID ' + esc(p.gpuProgramId) + '</span>' : '') +
          (progTxt ? '<span class="pass-id">· ' + esc(progTxt) + ' subprogram</span>' : '') + '</div>' +
          '<div class="tagline">' + tagChips(p.tags) + '</div>' +
          '<div class="state-chips">' + chips.join('') + '</div></div>';
      });
      h += '</div>';
    });
    h += '<p class="inline-note">Lưu ý: bản dựng lại từ ShaderConverter chỉ ghi Cull / ZWrite / ZTest / Offset trong text shader; Blend, ColorMask, Stencil chỉ có trong <code>02_CAU_TRUC…</code> với 8 shader mẫu. Các shader khác cột Blend/Stencil được suy luận khi xuất file.</p></div>';

    // Keywords
    h += '<div class="card"><div class="card-head"><h3>Keyword (' + (sh.keywords || []).length + ')</h3><span class="card-sub">số lần xuất hiện trong các SubProgram</span></div>';
    if ((sh.keywords || []).length) {
      h += '<div class="kw-cloud">' + sh.keywords.map(function (k) { return '<span class="kw-pill"><b>' + esc(k.name) + '</b><i>×' + k.count + '</i></span>'; }).join('') + '</div>';
    } else h += '<p class="inline-note">Không có keyword nào được ghi trong các SubProgram.</p>';
    h += '</div>';

    // Variants
    if ((sh.variants || []).length) {
      h += '<div class="card"><div class="card-head"><h3>Biến thể keyword (' + sh.variants.length + ')</h3><span class="card-sub">mỗi dòng = 1 tổ hợp keyword đã biên dịch (vp + fp × tier)</span></div>';
      sh.variants.forEach(function (v, i) {
        h += '<div class="variant-row"><span class="card-sub" style="width:26px">#' + (i + 1) + '</span>' + v.keywords.map(function (k) { return '<span class="kw-pill" style="padding:1px 6px"><b>' + esc(k) + '</b></span>'; }).join('') + '<span class="cnt">' + v.count + ' subprogram</span></div>';
      });
      h += '</div>';
    }
    box.innerHTML = h;
  }

  /* ---------------- GLSL TAB ---------------- */
  var HL_RE = /(\/\/[^\n]*)|(#[A-Za-z_]\w*)|(\b(?:attribute|uniform|varying|const|void|return|if|else|for|while|do|break|continue|discard|struct|in|out|inout|precision|invariant|true|false)\b)|(\b(?:float|int|bool|vec2|vec3|vec4|ivec2|ivec3|ivec4|bvec2|bvec3|bvec4|mat2|mat3|mat4|sampler2D|samplerCube|sampler3D|highp|mediump|lowp)\b)|(\b\d+\.?\d*(?:[eE][+-]?\d+)?\b)|([A-Za-z_]\w*)(?=\s*\()/g;
  function highlightGLSL(src) {
    var out = '', last = 0, m;
    HL_RE.lastIndex = 0;
    while ((m = HL_RE.exec(src)) !== null) {
      out += esc(src.slice(last, m.index));
      var cls = m[1] ? 'tok-com' : m[2] ? 'tok-pre' : m[3] ? 'tok-kw' : m[4] ? 'tok-ty' : m[5] ? 'tok-num' : 'tok-fn';
      out += '<span class="' + cls + '">' + esc(m[0]) + '</span>';
      last = m.index + m[0].length;
    }
    out += esc(src.slice(last));
    return out;
  }
  function getGlslVariants() {
    if (S.glslVariants) return S.glslVariants;
    var sh = S.current, map = {}, order = [];
    (sh.programs || []).forEach(function (sp) {
      if (!sp.glsl) return;
      var key = (sp.keywords || []).join('\u0001');
      if (!map[key]) { map[key] = { keywords: sp.keywords || [], vp: null, fp: null }; order.push(key); }
      if (!map[key][sp.program] || (sp.program === 'vp' || sp.program === 'fp')) map[key][sp.program] = sp;
      if (sp.program !== 'vp' && sp.program !== 'fp') map[key][sp.program] = sp;
    });
    var list = order.map(function (k) { return map[k]; });
    list.sort(function (a, b) { return a.keywords.length - b.keywords.length || a.keywords.join(' ').localeCompare(b.keywords.join(' ')); });
    S.glslVariants = list;
    return list;
  }
  function glslTextForCurrent() {
    var list = getGlslVariants();
    if (!list.length) return { text: '', meta: '' };
    var v = list[clamp(S.glsl.idx, 0, list.length - 1)];
    var part = S.glsl.part, chunks = [], meta = [];
    function push(title, sp) {
      if (!sp || !sp.glsl) return;
      chunks.push('// ===== ' + title + ' · Keywords: ' + (v.keywords.length ? v.keywords.join(' ') : '(không có)') + ' · ' + (sp.tier || 'gles') + ' =====\n' + sp.glsl.trim() + '\n');
      meta.push(title + ': ' + sp.glsl.length.toLocaleString('vi-VN') + ' ký tự');
    }
    if (part === 'both' || part === 'vp') push('Program "vp"', v.vp);
    if (part === 'both' || part === 'fp') push('Program "fp"', v.fp);
    // program khác (hiếm)
    ['vp', 'fp'].forEach(function (p) { if (!v[p] && part === 'both') return; });
    return { text: chunks.join('\n'), meta: meta.join(' · '), has: { vp: !!v.vp, fp: !!v.fp }, v: v };
  }
  function renderGLSL() {
    var sh = S.current, box = $('#tab-glsl');
    var list = getGlslVariants();
    if (!list.length) {
      box.innerHTML = '<div class="card"><div class="glsl-empty">' + (sh.hasGlsl ? 'Không có GLSL được nhúng cho shader này.' : 'Shader <b>' + esc(sh.id) + '</b> chỉ có ParsedForm (không kèm chương trình GLSL đã biên dịch trong bundle avatar/pet).<br>Chương trình đầy đủ của các shader này không nằm trong bundle chính <code>shaders.*</code> với cùng tên, nên không thể xem GLSL.') + '</div></div>';
      return;
    }
    var h = '<div class="card"><div class="glsl-toolbar">' +
      '<select id="glslVariantSel">' + list.map(function (v, i) {
        var label = (v.keywords.length ? v.keywords.join(' + ') : '(không keyword)');
        var parts = []; if (v.vp) parts.push('vp'); if (v.fp) parts.push('fp');
        return '<option value="' + i + '"' + (i === S.glsl.idx ? ' selected' : '') + '>' + esc(label) + '  ·  ' + parts.join('+') + '</option>';
      }).join('') + '</select>' +
      '<div class="seg" id="glslSeg"><button data-part="both"' + (S.glsl.part === 'both' ? ' class="on"' : '') + '>Cả hai</button><button data-part="vp"' + (S.glsl.part === 'vp' ? ' class="on"' : '') + '>Vertex (vp)</button><button data-part="fp"' + (S.glsl.part === 'fp' ? ' class="on"' : '') + '>Fragment (fp)</button></div>' +
      '<button class="btn btn-sm" id="glslCopy">Copy</button><button class="btn btn-sm btn-accent" id="glslDownload">Tải .glsl</button>' +
      '<button class="btn btn-sm" id="glslWrap" title="Bật/tắt xuống dòng cho code dài">↩ Xuống dòng</button>' +
      '<button class="btn btn-sm" id="glslAll" title="Tải tất cả biến thể keyword vào một file .txt">⬇ Tất cả biến thể</button>' +
      '</div><div class="glsl-meta" id="glslMeta"></div><div class="codebox" id="glslCode"></div>' +
      '<p class="inline-note">GLSL ES 1.00 đã dịch ngược từ hlslcc (tên biến <code>u_xlat*</code>, <code>hlslcc_mtx4x4…</code>). Mỗi biến thể lưu 1 tier đại diện. Một số shader (vd. Hologram) gộp cả vertex + fragment trong Program "vp".</p></div>';
    box.innerHTML = h;
    refreshGLSLCode();
  }
  function glslAllText() {
    var list = getGlslVariants(), chunks = [];
    list.forEach(function (v, i) {
      chunks.push('// ============================================================\n// Variant #' + (i + 1) + ' · Keywords: ' + (v.keywords.length ? v.keywords.join(' ') : '(không có)') + '\n// ============================================================');
      if (v.vp && v.vp.glsl) chunks.push('// ----- Program "vp" · ' + (v.vp.tier || 'gles') + ' -----\n' + v.vp.glsl.trim());
      if (v.fp && v.fp.glsl) chunks.push('// ----- Program "fp" · ' + (v.fp.tier || 'gles') + ' -----\n' + v.fp.glsl.trim());
      Object.keys(v).forEach(function (k) {
        if (k !== 'keywords' && k !== 'vp' && k !== 'fp' && v[k] && v[k].glsl) chunks.push('// ----- Program "' + k + '" -----\n' + v[k].glsl.trim());
      });
    });
    return chunks.join('\n\n') + '\n';
  }
  function refreshGLSLCode() {
    var res = glslTextForCurrent();
    var codeEl = $('#glslCode'), metaEl = $('#glslMeta');
    if (!codeEl) return;
    var wb = $('#glslWrap'); if (wb) wb.classList.toggle('on', !!S.glsl.wrap);
    codeEl.classList.toggle('wrap', !!S.glsl.wrap);
    if (!res.text) {
      codeEl.innerHTML = '<div class="glsl-empty">Biến thể này không có chương trình ' + (S.glsl.part === 'fp' ? 'fragment (fp)' : S.glsl.part === 'vp' ? 'vertex (vp)' : '') + ' riêng. Hãy thử “Cả hai” hoặc chọn biến thể khác — một số shader gộp vertex + fragment chung trong Program "vp" (có các khối <code>#ifdef VERTEX</code> / <code>#ifdef FRAGMENT</code>).</div>';
      metaEl.textContent = 'Keywords: ' + res.v.keywords.join(' ') + ' · ' + ((res.v.vp ? 'có vp' : '') + (res.v.fp ? ' có fp' : ''));
      return;
    }
    metaEl.textContent = 'Keywords: ' + (res.v.keywords.length ? res.v.keywords.join(' ') : '(không có)') + ' · ' + res.meta + ' · tier: ' + ((res.v.vp && res.v.vp.tier) || (res.v.fp && res.v.fp.tier) || '').trim();
    codeEl.classList.toggle('wrap', !!S.glsl.wrap);
    codeEl.innerHTML = '<pre><code>' + highlightGLSL(res.text) + '</code></pre>';
  }

  /* ---------------- SIDEBAR: tong quan ---------------- */
  var _gstats = null;
  function computeGlobalStats() {
    if (_gstats) return _gstats;
    var kwMap = {}, propMap = {}, passes = 0, subShaders = 0, variants = 0, programs = 0, glsl = 0;
    SHADERS.forEach(function (sh) {
      if (sh.hasGlsl) glsl++;
      subShaders += (sh.subShaders || []).length;
      (sh.subShaders || []).forEach(function (sub) { passes += (sub.passes || []).length; });
      variants += (sh.variants || []).length;
      programs += sh.programCount || 0;
      (sh.keywords || []).forEach(function (k) {
        var e = kwMap[k.name] || (kwMap[k.name] = { name: k.name, shaders: 0, count: 0, sys: !!SYS_KEYWORDS[k.name] });
        e.shaders++; e.count += k.count || 0;
      });
      sh.properties.forEach(function (p) {
        var e = propMap[p.name] || (propMap[p.name] = { name: p.name, shaders: 0, types: {}, sample: p });
        e.shaders++; e.types[p.type] = (e.types[p.type] || 0) + 1;
      });
    });
    _gstats = { kwMap: kwMap, propMap: propMap, passes: passes, subShaders: subShaders, variants: variants, programs: programs, glsl: glsl };
    return _gstats;
  }
  function renderWelcomeStats() {
    var box = $('#heroStats'); if (!box) return;
    var gs = computeGlobalStats();
    var items = [
      [SHADERS.length, 'Shader', ''], [gs.glsl, 'Có GLSL', 'cy'], [MATERIALS.length, 'Material mẫu', 'or'],
      [Object.keys(gs.kwMap).length, 'Keyword', 'gr'], [Object.keys(gs.propMap).length, 'Property', 'pu'], [gs.variants, 'Biến thể GLSL', '']
    ];
    box.innerHTML = items.map(function (it) { return '<div class="hero-stat ' + it[2] + '"><b>' + it[0] + '</b><span>' + it[1] + '</span></div>'; }).join('');
  }
  function renderSideOverview() {
    var favs = SHADERS.filter(function (s) { return FAVS[s.id]; });
    var recents = RECENT.map(function (id) { return BY_ID[id]; }).filter(Boolean);
    var el, gs = computeGlobalStats();
    if ((el = $('#ovLinkShaders'))) el.textContent = SHADERS.length;
    if ((el = $('#ovLinkMats'))) el.textContent = MATERIALS.length;
    if ((el = $('#ovFavCount'))) el.textContent = favs.length;
    if ((el = $('#ovLinkKw'))) el.textContent = Object.keys(gs.kwMap).length;
    if ((el = $('#ovLinkProps'))) el.textContent = Object.keys(gs.propMap).length;
    $$('.ov-link').forEach(function (b) { b.classList.toggle('active', b.dataset.ov === S.ov.sec && S.view === 'overview'); });
    var fb = $('#sideFavList');
    if (fb) fb.innerHTML = favs.length ? favs.map(itemHTML).join('') : '<div class="empty-list">Chưa có yêu thích nào. Bấm ☆ trên một dòng hoặc phím F.</div>';
    var rb = $('#sideRecentList');
    if (rb) rb.innerHTML = recents.length ? recents.map(itemHTML).join('') : '<div class="empty-list">Chưa xem shader nào.</div>';
  }

  /* ---------------- OVERVIEW VIEW ---------------- */
  function openOverview(sec) {
    if (sec) S.ov.sec = sec;
    closeSidebar();
    showView('overview');
    renderOverview();
    showPane('overview');
    renderSideOverview();
    window.scrollTo(0, 0);
  }
  function renderOverview() {
    var gs = computeGlobalStats();
    var mr = $('#ovMetaRow');
    if (mr) mr.innerHTML = [
      '<span class="meta-chip">' + esc(DATA.meta.game) + '</span>',
      '<span class="meta-chip">Dữ liệu dựng <b>' + esc(DATA.meta.built || '—') + '</b></span>',
      '<span class="meta-chip cy">Có GLSL <b>' + gs.glsl + '</b></span>',
      '<span class="meta-chip or">' + SHADERS.length + ' shader</span>',
      '<span class="meta-chip">' + MATERIALS.length + ' material mẫu</span>'
    ].join('');
    var st = $('#ovStats');
    if (st) {
      var cards = [
        [SHADERS.length, 'Shader', ''], [gs.glsl, 'Có GLSL', 'cy'], [SHADERS.length - gs.glsl, 'Chỉ ParsedForm', 'pu'],
        [MATERIALS.length, 'Material mẫu', 'or'], [Object.keys(gs.kwMap).length, 'Keyword khác nhau', 'gr'],
        [Object.keys(gs.propMap).length, 'Property khác nhau', ''], [gs.variants, 'Biến thể keyword', 'or'],
        [gs.subShaders + ' / ' + gs.passes, 'SubShader / Pass', '']
      ];
      st.innerHTML = cards.map(function (c) { return '<div class="ov-stat ' + c[2] + '"><b>' + c[0] + '</b><span>' + c[1] + '</span></div>'; }).join('');
    }
    if (S.ov.sec !== 'shaders' && S.ov.sec !== 'materials' && S.ov.sec !== 'keywords' && S.ov.sec !== 'props') S.ov.sec = 'shaders';
    $$('#ovTabs .tab').forEach(function (b) { b.classList.toggle('active', b.dataset.ovsec === S.ov.sec); });
    if (S.ov.sec === 'materials') fillOvMaterials();
    else if (S.ov.sec === 'keywords') fillOvKeywords();
    else if (S.ov.sec === 'props') fillOvProps();
    else fillOvShaders();
  }

  function ovShaderSortVal(s, key) {
    if (key === 'id') return s.id.toLowerCase();
    if (key === 'category') return s.category;
    if (key === 'glsl') return s.hasGlsl ? 1 : 0;
    if (key === 'props') return s.properties.length;
    if (key === 'passes') { var p = 0; (s.subShaders || []).forEach(function (sub) { p += (sub.passes || []).length; }); return p; }
    if (key === 'variants') return (s.variants || []).length;
    if (key === 'mats') return (s.materials || []).length;
    return 0;
  }
  function getOvShaders() {
    var q = S.ov.q.trim().toLowerCase();
    var list = SHADERS.filter(function (s) {
      if (S.ov.cat !== 'Tất cả' && s.category !== S.ov.cat) return false;
      if (S.ov.glslOnly && !s.hasGlsl) return false;
      if (S.ov.favOnly && !FAVS[s.id]) return false;
      if (S.ov.kw && !(s.kwSet && s.kwSet[S.ov.kw])) return false;
      if (S.ov.prop && !s.propMap[S.ov.prop]) return false;
      if (!q) return true;
      return shaderMatchesQuery(s, q);
    });
    var key = S.ov.sortKey, dir = S.ov.sortDir;
    list.sort(function (a, b) {
      var va = ovShaderSortVal(a, key), vb = ovShaderSortVal(b, key), r;
      if (typeof va === 'number' && typeof vb === 'number') r = va - vb;
      else r = String(va).localeCompare(String(vb), 'vi');
      return r * dir || a.id.localeCompare(b.id);
    });
    return list;
  }
  function fillOvShaders() {
    var body = $('#ovBody');
    var cats = ['Tất cả'].concat(CATS.filter(function (c) { return c !== 'Tất cả'; }));
    var h = '<div class="card"><div class="ov-toolbar">';
    h += '<input type="search" id="ovQ" placeholder="Tìm theo tên, property, keyword…" value="' + esc(S.ov.q) + '" autocomplete="off" spellcheck="false">';
    h += '<select id="ovCat">' + cats.map(function (c) { return '<option value="' + esc(c) + '"' + (S.ov.cat === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select>';
    h += '<label class="ov-check"><input type="checkbox" id="ovGlsl"' + (S.ov.glslOnly ? ' checked' : '') + '><span>Chỉ có GLSL</span></label>';
    h += '<label class="ov-check"><input type="checkbox" id="ovFav"' + (S.ov.favOnly ? ' checked' : '') + '><span>Chỉ yêu thích ★</span></label>';
    if (S.ov.kw) h += '<button type="button" class="chip active" data-ov-clear="kw" title="Bỏ lọc keyword">keyword: ' + esc(S.ov.kw) + ' ✕</button>';
    if (S.ov.prop) h += '<button type="button" class="chip active" data-ov-clear="prop" title="Bỏ lọc property">property: ' + esc(S.ov.prop) + ' ✕</button>';
    h += '<span class="ov-grow"></span><span class="card-sub" id="ovCount"></span>';
    h += '<button class="btn btn-sm" id="ovCsv" title="Tải bảng shader đang hiển thị ra CSV">⬇ CSV</button>';
    h += '</div><div class="table-wrap" id="ovTableBox"></div></div>';
    body.innerHTML = h;
    var qEl = $('#ovQ');
    qEl.addEventListener('input', function () { S.ov.q = qEl.value; renderOvShaderRows(); });
    $('#ovCat').addEventListener('change', function () { S.ov.cat = this.value; renderOvShaderRows(); });
    $('#ovGlsl').addEventListener('change', function () { S.ov.glslOnly = this.checked; renderOvShaderRows(); });
    $('#ovFav').addEventListener('change', function () { S.ov.favOnly = this.checked; renderOvShaderRows(); });
    $('#ovCsv').addEventListener('click', exportOvShadersCsv);
    renderOvShaderRows();
  }
  function renderOvShaderRows() {
    var box = $('#ovTableBox'); if (!box) return;
    var list = getOvShaders();
    var cnt = $('#ovCount'); if (cnt) cnt.textContent = 'Hiển thị ' + list.length + ' / ' + SHADERS.length + ' shader';
    var cols = [
      { label: '★', sort: null, cls: 'center' },
      { label: 'Shader', sort: 'id', cls: '' },
      { label: 'Nhóm', sort: 'category', cls: '' },
      { label: 'GLSL', sort: 'glsl', cls: 'center' },
      { label: 'Props', sort: 'props', cls: 'center' },
      { label: 'Sub/Pass', sort: 'passes', cls: 'center col-sm' },
      { label: 'Biến thể', sort: 'variants', cls: 'center col-sm' },
      { label: 'Material', sort: 'mats', cls: 'center col-sm' },
      { label: 'Keyword', sort: null, cls: 'col-sm' }
    ];
    var head = cols.map(function (c) {
      if (!c.sort) return '<th class="' + c.cls + '">' + c.label + '</th>';
      var arr = S.ov.sortKey === c.sort ? '<span class="arr">' + (S.ov.sortDir > 0 ? '▲' : '▼') + '</span>' : '';
      return '<th class="' + c.cls + ' sortable" data-sort="' + c.sort + '" title="Bấm để sắp xếp">' + c.label + arr + '</th>';
    }).join('');
    if (!list.length) {
      box.innerHTML = '<div class="empty-list">Không có shader nào khớp bộ lọc hiện tại. Thử bỏ lọc keyword/property hoặc đổi từ khoá tìm kiếm.</div>';
      return;
    }
    var rows = list.map(function (s) {
      var passes = 0; (s.subShaders || []).forEach(function (sub) { passes += (sub.passes || []).length; });
      var fav = !!FAVS[s.id];
      var kws = (s.keywords || []).filter(function (k) { return !SYS_KEYWORDS[k.name]; }).slice(0, 4).map(function (k) { return '<span class="kw-pill mini">' + esc(k.name) + '</span>'; }).join('');
      kws = kws ? '<div class="ov-kws">' + kws + '</div>' : '<span class="card-sub">—</span>';
      return '<tr>' +
        '<td class="center"><button type="button" class="ov-star' + (fav ? ' fav' : '') + '" data-id="' + esc(s.id) + '" title="' + (fav ? 'Bỏ yêu thích' : 'Thêm yêu thích') + '" aria-label="Yêu thích">' + (fav ? '★' : '☆') + '</button></td>' +
        '<td><button type="button" class="ov-link-btn ov-open" data-id="' + esc(s.id) + '" title="Mở ' + esc(s.id) + '">' + esc(shortName(s.id)) + '</button><div class="ov-path" title="' + esc(s.id) + '">' + esc(s.id) + '</div></td>' +
        '<td>' + esc(s.category) + '</td>' +
        '<td class="center">' + (s.hasGlsl ? '<span class="tag tag-glsl">GLSL</span>' : '<span class="tag tag-form">Form</span>') + '</td>' +
        '<td class="center">' + s.properties.length + '</td>' +
        '<td class="center col-sm">' + (s.subShaders || []).length + ' / ' + passes + '</td>' +
        '<td class="center col-sm">' + ((s.variants || []).length || '—') + '</td>' +
        '<td class="center col-sm">' + ((s.materials || []).length || '—') + '</td>' +
        '<td class="col-sm">' + kws + '</td>' +
        '</tr>';
    }).join('');
    box.innerHTML = '<table class="tbl ov-tbl ov-tbl-shaders"><thead><tr>' + head + '</tr></thead><tbody>' + rows + '</tbody></table>';
  }
  function csvCell(v) { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function exportOvShadersCsv() {
    var list = getOvShaders();
    var rows = [['id', 'category', 'hasGlsl', 'properties', 'subShaders', 'passes', 'variants', 'materials', 'keywords', 'glslVariants']];
    list.forEach(function (s) {
      var passes = 0; (s.subShaders || []).forEach(function (sub) { passes += (sub.passes || []).length; });
      var kws = (s.keywords || []).map(function (k) { return k.name + '×' + k.count; }).join(' ');
      var gk = []; (s.variants || []).forEach(function (v) { gk.push(v.keywords.join('+') || '(none)'); });
      rows.push([s.id, s.category, s.hasGlsl ? 'yes' : 'no', s.properties.length, (s.subShaders || []).length, passes, (s.variants || []).length, (s.materials || []).length, kws, gk.join(' | ')]);
    });
    var csv = '\ufeff' + rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n') + '\r\n';
    downloadText('ffvn_shaders_' + list.length + '.csv', csv, 'text/csv');
    toast('Đã tải CSV ' + list.length + ' shader');
  }

  function matPropsCounts(m) {
    var o = { num: 0, color: 0, tex: 0, cube: 0, vec: 0 };
    Object.keys(m.props || {}).forEach(function (k) {
      var v = m.props[k];
      if (typeof v === 'number') o.num++;
      else if (v && v.type === 'tex') o.tex++;
      else if (v && v.type === 'cube') o.cube++;
      else if (v && v.type === 'color') o.color++;
      else if (v && v.type === 'vector') o.vec++;
    });
    return o;
  }
  function sampleMaterialExport(m) {
    return {
      format: 'ffvn-shader-maker/material@1',
      name: m.name,
      source: DATA.meta,
      shader: m.shader,
      shaderPathId: m.shaderPathId || null,
      shaderKeywords: (m.keywords || []).slice(),
      customRenderQueue: m.renderQueue == null ? -1 : m.renderQueue,
      renderState: {},
      previewOptions: {},
      savedProperties: JSON.parse(JSON.stringify(m.props || {}))
    };
  }
  function allMaterialsExport() {
    return { format: 'ffvn-shader-maker/materials@1', source: DATA.meta, count: MATERIALS.length, materials: MATERIALS.map(function (m) { return sampleMaterialExport(m); }) };
  }
  function downloadSampleMaterial(i) {
    var m = MATERIALS[i]; if (!m) return;
    var base = m.name.replace(/[^A-Za-z0-9_.-]+/g, '_');
    downloadText(base + '.material.json', JSON.stringify(sampleMaterialExport(m), null, 2), 'application/json');
    toast('Đã tải ' + base + '.material.json');
  }
  function exportAllMaterials() {
    downloadText('ffvn_materials_all.json', JSON.stringify(allMaterialsExport(), null, 2), 'application/json');
    toast('Đã tải ffvn_materials_all.json (' + MATERIALS.length + ' material)');
  }
  function fillOvMaterials() {
    var body = $('#ovBody');
    body.innerHTML = '<div class="card"><div class="ov-toolbar">' +
      '<input type="search" id="ovMatQ" placeholder="Tìm material theo tên, shader, keyword, property…" value="' + esc(S.ov.matQ) + '" autocomplete="off" spellcheck="false">' +
      '<span class="ov-grow"></span><span class="card-sub" id="ovMatCount"></span>' +
      '<button class="btn btn-sm" id="ovMatCopyAll" title="Sao chép JSON toàn bộ material mẫu">Copy JSON</button>' +
      '<button class="btn btn-sm btn-accent" id="ovMatExportAll">⬇ Tải tất cả (.json)</button>' +
      '</div><div id="ovMatList"></div></div>';
    var qEl = $('#ovMatQ');
    qEl.addEventListener('input', function () { S.ov.matQ = qEl.value; renderOvMatList(); });
    renderOvMatList();
  }
  function renderOvMatList() {
    var box = $('#ovMatList'); if (!box) return;
    var q = S.ov.matQ.trim().toLowerCase();
    var indexed = MATERIALS.map(function (m, i) { return { m: m, i: i }; }).filter(function (x) {
      if (!q) return true;
      var m = x.m;
      if (m.name.toLowerCase().indexOf(q) >= 0 || m.shader.toLowerCase().indexOf(q) >= 0) return true;
      if ((m.keywords || []).join(' ').toLowerCase().indexOf(q) >= 0) return true;
      return Object.keys(m.props || {}).some(function (k) { return k.toLowerCase().indexOf(q) >= 0; });
    });
    var cnt = $('#ovMatCount'); if (cnt) cnt.textContent = 'Hiển thị ' + indexed.length + ' / ' + MATERIALS.length + ' material';
    if (!indexed.length) { box.innerHTML = '<div class="empty-list">Không có material nào khớp “' + esc(S.ov.matQ) + '”.</div>'; return; }
    box.innerHTML = indexed.map(function (x) {
      var m = x.m, i = x.i, pc = matPropsCounts(m);
      var keys = Object.keys(m.props || {});
      var rows = keys.map(function (k) {
        var v = m.props[k], t = '', val = '';
        if (typeof v === 'number') { t = 'float'; val = fmtNum(v); }
        else if (v && v.type === 'tex') { t = 'tex'; val = 'scale=(' + (v.scale || [1, 1]).join(', ') + ') offset=(' + (v.offset || [0, 0]).join(', ') + ')'; }
        else if (v && v.type === 'cube') { t = 'cube'; val = String(v.texture || 'black'); }
        else if (v && v.type === 'color') { t = 'color'; val = '(' + (v.value || []).map(fmtNum).join(', ') + ')'; }
        else if (v && v.type === 'vector') { t = 'vector'; val = '(' + (v.value || []).map(fmtNum).join(', ') + ')'; }
        else { t = typeof v; val = JSON.stringify(v); }
        return '<tr><td class="mono">' + esc(k) + '</td><td>' + esc(t) + '</td><td class="mono">' + esc(val) + '</td></tr>';
      }).join('');
      var open = !!S.ov.matOpen[m.name];
      return '<div class="ov-mat" data-mat-name="' + esc(m.name) + '">' +
        '<div class="ov-mat-head">' +
          '<div class="ov-mat-name">' + esc(m.name) + '</div>' +
          (BY_ID[m.shader] ? '<button type="button" class="btn btn-sm ov-open" data-id="' + esc(m.shader) + '" title="Mở shader">Mở shader →</button>' : '<span class="card-sub">' + esc(m.shader) + '</span>') +
          '<button type="button" class="btn btn-sm btn-accent mat-apply" data-mat="' + i + '" title="Mở shader và áp material này">Áp dụng</button>' +
          '<button type="button" class="btn btn-sm mat-dl" data-mat="' + i + '" title="Tải material.json">⬇ .json</button>' +
        '</div>' +
        '<div class="ov-mat-meta"><span class="mono">' + esc(m.shader) + '</span> · ' + esc(BUNDLE_LABEL[m.bundle] || m.bundle || 'bundle') + ' · ' + keys.length + ' property (' + pc.num + ' số' + (pc.color ? ', ' + pc.color + ' màu' : '') + (pc.tex ? ', ' + pc.tex + ' tex' : '') + ')' + ((m.keywords || []).length ? ' · <span class="kw-pill mini">' + esc(m.keywords.join(' + ')) + '</span>' : '') + '</div>' +
        '<details data-mat-name="' + esc(m.name) + '"' + (open ? ' open' : '') + '><summary>Xem ' + keys.length + ' thuộc tính đã lưu</summary><div class="table-wrap"><table class="tbl"><thead><tr><th>Property</th><th>Kiểu</th><th>Giá trị</th></tr></thead><tbody>' + rows + '</tbody></table></div></details>' +
        '</div>';
    }).join('');
  }
  function fillOvKeywords() {
    var body = $('#ovBody');
    body.innerHTML = '<div class="card"><div class="ov-toolbar">' +
      '<input type="search" id="ovKwQ" placeholder="Tìm keyword…" value="' + esc(S.ov.kwQ) + '" autocomplete="off" spellcheck="false">' +
      '<span class="ov-grow"></span><span class="card-sub" id="ovKwCount"></span></div><div class="table-wrap" id="ovKwBox"></div>' +
      '<p class="inline-note">Keyword hệ thống của Unity (DIRECTIONAL, SHADOWS_SCREEN, …) được đánh dấu “hệ thống” và không xuất vào <code>shaderKeywords</code>. Bấm “Lọc shader” để xem các shader dùng keyword đó.</p></div>';
    var qEl = $('#ovKwQ');
    qEl.addEventListener('input', function () { S.ov.kwQ = qEl.value; renderOvKwRows(); });
    renderOvKwRows();
  }
  function renderOvKwRows() {
    var box = $('#ovKwBox'); if (!box) return;
    var gs = computeGlobalStats(), q = S.ov.kwQ.trim().toLowerCase();
    var list = Object.keys(gs.kwMap).map(function (k) { return gs.kwMap[k]; }).filter(function (e) { return !q || e.name.toLowerCase().indexOf(q) >= 0; });
    list.sort(function (a, b) { return b.shaders - a.shaders || b.count - a.count || a.name.localeCompare(b.name); });
    var cnt = $('#ovKwCount'); if (cnt) cnt.textContent = 'Hiển thị ' + list.length + ' / ' + Object.keys(gs.kwMap).length + ' keyword';
    if (!list.length) { box.innerHTML = '<div class="empty-list">Không có keyword nào khớp.</div>'; return; }
    var rows = list.map(function (e) {
      return '<tr><td class="mono">' + esc(e.name) + '</td><td>' + (e.sys ? '<span class="tag tag-form">hệ thống</span>' : '<span class="tag tag-glsl">shader</span>') + '</td>' +
        '<td class="center">' + e.shaders + '</td><td class="center">' + e.count + '</td>' +
        '<td><button type="button" class="btn btn-sm ov-kw-open" data-kw="' + esc(e.name) + '">Lọc shader →</button></td></tr>';
    }).join('');
    box.innerHTML = '<table class="tbl ov-tbl"><thead><tr><th>Keyword</th><th>Loại</th><th class="center">Số shader</th><th class="center">Tổng subprogram</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>';
  }
  function fillOvProps() {
    var body = $('#ovBody');
    body.innerHTML = '<div class="card"><div class="ov-toolbar">' +
      '<input type="search" id="ovPropQ" placeholder="Tìm property (vd: _Color, _Cutoff, _Rim…)" value="' + esc(S.ov.propQ) + '" autocomplete="off" spellcheck="false">' +
      '<span class="ov-grow"></span><span class="card-sub" id="ovPropCount"></span></div><div class="table-wrap" id="ovPropBox"></div>' +
      '<p class="inline-note">Bấm “Lọc shader” để xem các shader có dùng property đó. Giá trị mặc định lấy từ shader đầu tiên gặp.</p></div>';
    var qEl = $('#ovPropQ');
    qEl.addEventListener('input', function () { S.ov.propQ = qEl.value; renderOvPropRows(); });
    renderOvPropRows();
  }
  function renderOvPropRows() {
    var box = $('#ovPropBox'); if (!box) return;
    var gs = computeGlobalStats(), q = S.ov.propQ.trim().toLowerCase();
    var list = Object.keys(gs.propMap).map(function (k) { return gs.propMap[k]; }).filter(function (e) { return !q || e.name.toLowerCase().indexOf(q) >= 0; });
    list.sort(function (a, b) { return b.shaders - a.shaders || a.name.localeCompare(b.name); });
    var cnt = $('#ovPropCount'); if (cnt) cnt.textContent = 'Hiển thị ' + list.length + ' / ' + Object.keys(gs.propMap).length + ' property';
    if (!list.length) { box.innerHTML = '<div class="empty-list">Không có property nào khớp.</div>'; return; }
    var rows = list.map(function (e) {
      var types = Object.keys(e.types).sort().join(', ');
      var p = e.sample;
      return '<tr><td class="mono">' + esc(e.name) + '</td><td>' + esc(types) + '</td><td class="center">' + e.shaders + '</td><td class="mono">' + esc(fmtVal(p, p.default)) + '</td>' +
        '<td><button type="button" class="btn btn-sm ov-prop-open" data-prop="' + esc(e.name) + '">Lọc shader →</button></td></tr>';
    }).join('');
    box.innerHTML = '<table class="tbl ov-tbl"><thead><tr><th>Property</th><th>Kiểu</th><th class="center">Số shader</th><th>Mặc định (ví dụ)</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>';
  }

  /* ---------------- EXPORT ---------------- */
  function activeKeywords() {
    var arr = [];
    S.keywords.forEach(function (k) { if (!SYS_KEYWORDS[k]) arr.push(k); });
    return arr.sort();
  }
  function texNameForExport() {
    var names = ['white', 'checker_grid', 'skin', 'fabric', 'neon_gradient', 'custom_image'];
    return 'procedural:' + (names[S.opts.texKind] || 'white');
  }
  function buildMaterialJSON() {
    var sh = S.current, rs = resolveRenderState();
    var saved = {};
    sh.properties.forEach(function (p) {
      var v = S.values[p.name];
      if (p.type === 'Tex') saved[p.name] = { type: 'tex', pathId: 0, texture: (p.name === (sh._primaryTex || '_MainTex') ? texNameForExport() : (p.default || 'white')), scale: [1, 1], offset: [0, 0] };
      else if (p.type === 'Cube') saved[p.name] = { type: 'cube', texture: p.default || 'black' };
      else if (p.type === 'Color') saved[p.name] = { type: 'color', value: v.map(function (x) { return round(x, 4); }) };
      else if (p.type === 'Vector') saved[p.name] = { type: 'vector', value: v.map(function (x) { return round(x, 5); }) };
      else saved[p.name] = round(Number(v) || 0, 5);
    });
    var kws = activeKeywords();
    return {
      format: 'ffvn-shader-maker/material@1',
      source: DATA.meta,
      shader: sh.id,
      shaderPathId: sh.pathId || null,
      shaderKeywords: kws,
      customRenderQueue: -1,
      renderState: rs,
      previewOptions: { outline: !!S.opts.outline, night: !!S.opts.night && S.features.night, spectator: !!S.opts.spectator, dissolve: S.features.dissolve ? round(S.opts.dissolve, 3) : undefined, baseTexture: texNameForExport(), tint: S.opts.tintMode === 'manual' ? S.opts.tint : undefined },
      savedProperties: saved
    };
  }
  function matTxtName(sh) { return 'FFVN_' + sh.id.replace(/^BRMobile\//, '').replace(/[^A-Za-z0-9]+/g, '_') + '_custom'; }
  function buildMaterialTXT() {
    var sh = S.current, rs = resolveRenderState(), j = buildMaterialJSON();
    var L = [];
    L.push('Material: ' + matTxtName(sh));
    L.push('path_id: 0');
    L.push('shader: ' + sh.id + '  (path_id=' + (sh.pathId || 0) + ')');
    L.push('shaderKeywords: ' + (j.shaderKeywords.length ? j.shaderKeywords.join(' ') : 'None'));
    L.push('customRenderQueue: -1  lightmapFlags: 4');
    L.push('--- SavedProperties ---');
    sh.properties.forEach(function (p) {
      var v = S.values[p.name];
      if (p.type === 'Tex') L.push('tex ' + p.name + ' -> path_id=0 scale=(1.0,1.0) offset=(0.0,0.0)');
      else if (p.type === 'Cube') L.push('cube ' + p.name + ' -> ' + (p.default || 'black'));
      else if (p.type === 'Color') L.push('color ' + p.name + ' = (' + v.map(function (x) { return round(x, 4).toFixed(4).replace(/0+$/, '').replace(/\.$/, '.0'); }).join(', ') + ')');
      else if (p.type === 'Vector') L.push('color ' + p.name + ' = (' + v.map(function (x) { return round(x, 4).toFixed(4).replace(/0+$/, '').replace(/\.$/, '.0'); }).join(', ') + ')');
      else L.push('float ' + p.name + ' = ' + round(Number(v), 5));
    });
    L.push('');
    L.push('# Ghi chu: day la material NHAP (nhap tu FFVN Shader Maker), khong phai file goc trong game.');
    L.push('# renderState (mien phong): ' + JSON.stringify(rs));
    L.push('# baseTexture (mien phong): ' + texNameForExport());
    return L.join('\n') + '\n';
  }
  function cgType(p) {
    if (p.type === 'Tex') return 'sampler2D';
    if (p.type === 'Cube') return 'samplerCUBE';
    if (p.type === 'Color') return 'fixed4';
    if (p.type === 'Vector') return 'float4';
    return 'float';
  }
  function synthPropLine(p) {
    if (p.raw) return p.raw;
    var t = p.type === 'Range' ? 'Range(' + fmtNum(p.min) + ', ' + fmtNum(p.max) + ')' : (p.type === 'Tex' ? '2D' : p.type);
    var def;
    if (p.type === 'Color' || p.type === 'Vector') def = '(' + p.default.map(fmtNum).join(', ') + ')';
    else if (p.type === 'Tex' || p.type === 'Cube') def = '"' + p.default + '"';
    else def = fmtNum(p.default);
    return p.name + ' ("' + String(p.display || p.name).replace(/"/g, "'") + '", ' + t + ') = ' + def;
  }
  function buildShaderLab() {
    var sh = S.current, rs = resolveRenderState(), f = S.features;
    var studyName = 'FFVN Study/' + sh.id.replace(/^BRMobile\//, '').replace(/^(Legacy Shaders|UI|Hidden|Unlit)\//, function (m) { return m.replace(/\//g, '_') + '/'; });
    if (studyName.indexOf('FFVN Study/') !== 0) studyName = 'FFVN Study/' + sh.id;
    var L = [];
    L.push('// ============================================================================');
    L.push('// ' + studyName);
    L.push('// Template ShaderLab/CG sinh boi FFVN Shader Maker (nguon: ' + sh.id + ')');
    L.push('// Day la ban DON GIAN HOA de hoc / thu nghiem trong project Unity cua ban.');
    L.push('// KHONG phai source goc cua game va KHONG dung de ghi de bundle Free Fire.');
    L.push('// Thuoc tinh/chua chua tat ca tinh nang goc (dissolve, PBR, stencil...).');
    L.push('// ============================================================================');
    L.push('Shader "' + studyName + '" {');
    L.push('  Properties {');
    sh.properties.forEach(function (p) { L.push('    ' + synthPropLine(p)); });
    if (!sh.properties.length) L.push('    _Color ("Tint", Color) = (1, 1, 1, 1)');
    L.push('  }');
    L.push('  SubShader {');
    var tags = (sh.firstPass && sh.firstPass.sub && sh.firstPass.sub.tags) || {};
    var q = tags.QUEUE || 'Geometry';
    var rt = tags.RenderType || (/transparent/i.test(q) ? 'Transparent' : 'Opaque');
    L.push('    Tags { "Queue"="' + q + '" "RenderType"="' + rt + '" }');
    L.push('    Pass {');
    L.push('      Name "FORWARD"');
    L.push('      Tags { "LightMode"="ForwardBase" }');
    L.push('      Cull ' + rs.cull);
    L.push('      ZWrite ' + rs.zwrite);
    L.push('      ZTest ' + rs.ztest);
    L.push('      Blend ' + (rs.blend === 'Opaque' ? 'Off' : rs.blend));
    L.push('      ColorMask ' + rs.colorMask);
    L.push('      CGPROGRAM');
    L.push('      #pragma vertex vert');
    L.push('      #pragma fragment frag');
    L.push('      #pragma multi_compile_fwdbase');
    L.push('      #include "UnityCG.cginc"');
    L.push('      #include "Lighting.cginc"');
    L.push('');
    L.push('      struct appdata { float4 vertex : POSITION; float3 normal : NORMAL; float2 uv : TEXCOORD0; };');
    L.push('      struct v2f { float4 pos : SV_POSITION; float2 uv : TEXCOORD0; float3 worldPos : TEXCOORD1; float3 worldNormal : TEXCOORD2; };');
    L.push('');
    // declarations
    var mainTex = (sh.propMap['_MainTex'] && sh.propMap['_MainTex'].type === 'Tex') ? '_MainTex' :
      (sh._primaryTex && sh.propMap[sh._primaryTex] && sh.propMap[sh._primaryTex].type === 'Tex' ? sh._primaryTex : null);
    sh.properties.forEach(function (p) {
      L.push('      ' + cgType(p) + ' ' + p.name + ';');
      if (p.name === mainTex) L.push('      float4 ' + mainTex + '_ST;');
    });
    if (!mainTex) { mainTex = '_MainTex'; L.push('      sampler2D _MainTex; float4 _MainTex_ST;'); }
    L.push('');
    L.push('      v2f vert (appdata v) {');
    L.push('        v2f o;');
    L.push('        o.pos = UnityObjectToClipPos(v.vertex);');
    L.push('        o.worldPos = mul(unity_ObjectToWorld, v.vertex).xyz;');
    L.push('        o.worldNormal = UnityObjectToWorldNormal(v.normal);');
    L.push('        o.uv = TRANSFORM_TEX(v.uv, ' + mainTex + ');');
    L.push('        return o;');
    L.push('      }');
    L.push('');
    var tintN = findProp('_Color', '_TintColor', '_MainColor', '_BaseColor');
    var ambN = findProp('_Ambientlight', '_AmbientLight', '_Ambient');
    var diffN = findProp('_DiffuseIntensity', '_DiffIntensity');
    var rimN = findProp('_RimColor'), rimPN = findProp('_RimPower');
    var specN = findProp('_SpecularColor'), shinN = findProp('_Shininess', '_Glossiness'), specIN = findProp('_SpecularIntensity', '_SpecIntensity');
    var cutN = findProp('_Cutoff');
    var nightKw = S.keywords.has('BRNIGHT_ON');
    L.push('      fixed4 frag (v2f i) : SV_Target {');
    L.push('        float3 N = normalize(i.worldNormal);');
    L.push('        float3 L = normalize(_WorldSpaceLightPos0.xyz);');
    L.push('        float3 V = normalize(_WorldSpaceCameraPos - i.worldPos);');
    L.push('        fixed4 col = tex2D(' + mainTex + ', i.uv);');
    if (tintN) L.push('        col.rgb *= ' + tintN + '.rgb;');
    if (cutN) L.push('        clip(col.a - ' + cutN + ');');
    L.push('        float ndl = dot(N, L);');
    if (diffN) L.push('        float diff = max(ndl, ' + diffN + ');');
    else L.push('        float diff = max(ndl, 0.0);');
    if (ambN) L.push('        float amb = ' + ambN + ';');
    else L.push('        float amb = 0.25;');
    L.push('        float3 lit = col.rgb * (amb * 0.5 + diff * _LightColor0.rgb);');
    if (specN || shinN || specIN) {
      L.push('        float3 H = normalize(L + V);');
      L.push('        float specPow = ' + (shinN ? '4.0 + ' + shinN + ' * 170.0' : '32.0') + ';');
      L.push('        float spec = pow(max(dot(N, H), 0.0), specPow)' + (specIN ? ' * ' + specIN : '') + ';');
      L.push('        lit += ' + (specN ? specN + '.rgb' : 'float3(1, 1, 1)') + ' * spec;');
    }
    if (rimN || rimPN) {
      L.push('        float fres = pow(1.0 - saturate(dot(N, V)), ' + (rimPN ? 'max(' + rimPN + ', 0.5)' : '4.0') + ');');
      L.push('        lit += ' + (rimN ? rimN + '.rgb' : 'float3(1, 1, 1)') + ' * fres;');
    }
    if (nightKw) L.push('        lit += col.rgb * 0.55; // BRNIGHT_ON (mien phong)');
    L.push('        col.rgb = lit;');
    L.push('        return col;');
    L.push('      }');
    L.push('      ENDCG');
    L.push('    }');
    L.push('  }');
    L.push('  FallBack "Diffuse"');
    L.push('}');
    return L.join('\n') + '\n';
  }
  function fileBase() {
    return S.current.id.replace(/^BRMobile\//, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  }
  function mdCell(v) { return String(v == null ? '' : v).replace(/\|/g, '\\|').replace(/\n/g, ' '); }
  function buildReportMD() {
    var sh = S.current, rs = resolveRenderState(), L = [];
    var passes = 0, subCount = (sh.subShaders || []).length;
    (sh.subShaders || []).forEach(function (s) { passes += (s.passes || []).length; });
    var o = S.opts;
    L.push('# FFVN Shader Maker — Báo cáo shader');
    L.push('');
    L.push('- **Shader**: `' + sh.id + '`');
    L.push('- **Nhóm**: ' + sh.category);
    L.push('- **Path ID**: `' + (sh.pathId || '—') + '`');
    L.push('- **Nguồn**: ' + (sh.bundles || []).map(function (b) { return BUNDLE_LABEL[b] || b; }).join(' + '));
    L.push('- **GLSL**: ' + (sh.hasGlsl ? 'có (' + (sh.programCount || 0) + ' subprogram gốc, ' + ((sh.variants || []).length) + ' biến thể keyword)' : 'không — chỉ ParsedForm'));
    L.push('- **SubShader / Pass**: ' + subCount + ' / ' + passes);
    L.push('- **Properties**: ' + sh.properties.length + ' (' + modifiedCount() + ' đã sửa)');
    L.push('- **Material mẫu**: ' + ((sh.materials || []).length || 'không có'));
    L.push('- **Ngày xuất báo cáo**: ' + new Date().toLocaleString('vi-VN'));
    L.push('- **Nguồn dữ liệu**: ' + DATA.meta.game + ' · dựng lúc ' + (DATA.meta.built || '—'));
    L.push('');
    L.push('## Cấu hình đang chỉnh');
    L.push('');
    var kws = activeKeywords();
    L.push('- **Keyword bật (xuất vào shaderKeywords)**: ' + (kws.length ? kws.map(function (k) { return '`' + k + '`'; }).join(', ') : '(không có)'));
    L.push('- **Render state (mô phỏng)**: Cull `' + rs.cull + '` · ZTest `' + rs.ztest + '` · ZWrite `' + rs.zwrite + '` · Blend `' + rs.blend + '` · ColorMask `' + rs.colorMask + '`');
    L.push('- **Preview**: màu ' + (o.tintMode === 'manual' ? 'thủ công `' + o.tint + '`' : 'tự động') + ' · nền `' + (ENVS[o.env] || ENVS[0]).name + '` · dáng `' + o.model + '` · outline ' + (o.outline ? 'bật' : 'tắt') + ' · wire ' + (o.wire ? 'bật' : 'tắt') + (S.features.night ? ' · ban đêm ' + (o.night ? 'bật' : 'tắt') : '') + (S.features.dissolve ? ' · dissolve ' + Number(o.dissolve).toFixed(2) : ''));
    L.push('- **Texture mô phỏng**: `' + texNameForExport() + '`' + (o.texKind === 5 && o.customTexName ? ' (ảnh: ' + o.customTexName + ')' : ''));
    L.push('');
    L.push('## Properties (giá trị hiện tại)');
    L.push('');
    if (!sh.properties.length) L.push('_Shader không có property nào._');
    else {
      L.push('| Property | Hiển thị | Kiểu | Mặc định | Hiện tại | Đã sửa |');
      L.push('|---|---|---|---|---|---|');
      sh.properties.forEach(function (p) {
        var typ = p.type === 'Range' ? 'Range(' + fmtNum(p.min) + ', ' + fmtNum(p.max) + ')' : p.type;
        L.push('| `' + p.name + '` | ' + mdCell(p.display || '') + ' | ' + typ + ' | `' + mdCell(fmtVal(p, p.default)) + '` | `' + mdCell(fmtVal(p, S.values[p.name])) + '` | ' + (isPropModified(p) ? '✅' : '') + ' |');
      });
    }
    L.push('');
    L.push('## SubShader & Pass trích được');
    L.push('');
    if (!subCount) L.push('_Không đọc được SubShader._');
    (sh.subShaders || []).forEach(function (sub, si) {
      L.push('### SubShader[' + si + ']' + (sub.lod != null ? ' · LOD ' + sub.lod : ''));
      if (sub.tags && Object.keys(sub.tags).length) L.push('- Tags: ' + Object.keys(sub.tags).map(function (k) { return k + '=' + sub.tags[k]; }).join(', '));
      (sub.passes || []).forEach(function (p, pi) {
        L.push('- **Pass[' + pi + ']** ' + (p.name ? '`' + p.name + '`' : '(không tên)') + (p.gpuProgramId != null ? ' · GpuProgramID `' + p.gpuProgramId + '`' : ''));
        var st = p.states || {}, keys = Object.keys(st).filter(function (k) { return st[k] != null && st[k] !== ''; });
        if (keys.length) L.push('  - States: ' + keys.map(function (k) { return k + '=' + st[k]; }).join(', '));
        if (p.tags && Object.keys(p.tags).length) L.push('  - Tags: ' + Object.keys(p.tags).map(function (k) { return k + '=' + p.tags[k]; }).join(', '));
      });
    });
    L.push('');
    L.push('## Keyword (' + (sh.keywords || []).length + ')');
    L.push('');
    if ((sh.keywords || []).length) {
      L.push('| Keyword | Số subprogram | Loại |');
      L.push('|---|---|---|');
      sh.keywords.forEach(function (k) { L.push('| `' + k.name + '` | ' + k.count + ' | ' + (SYS_KEYWORDS[k.name] ? 'hệ thống (không xuất)' : 'shader') + ' |'); });
    } else L.push('_Không có keyword._');
    L.push('');
    if ((sh.variants || []).length) {
      L.push('## Biến thể keyword (' + sh.variants.length + ')');
      L.push('');
      sh.variants.forEach(function (v, i) { L.push((i + 1) + '. ' + (v.keywords.length ? v.keywords.map(function (k) { return '`' + k + '`'; }).join(' + ') : '(không keyword)') + ' — ' + v.count + ' subprogram'); });
      L.push('');
    }
    L.push('## Ghi chú trung thực');
    L.push('');
    L.push('- GLSL trong dữ liệu là bản đã biên dịch & dịch ngược (hlslcc), không phải source ShaderLab gốc.');
    L.push('- Bản xem trước là mô phỏng theo tham số, không chạy GLSL gốc của game.');
    L.push('- File `.shader` xuất kèm là template CG đơn giản hoá để học/dùng trong project Unity riêng; không dùng để repack hoặc ghi đè bundle Free Fire.');
    L.push('- Báo cáo sinh bởi FFVN Shader Maker (offline).');
    return L.join('\n') + '\n';
  }
  function doExport(kind) {
    if (!S.current) return;
    var base = fileBase();
    if (kind === 'shaderlab') { downloadText(base + '.shader', buildShaderLab(), 'text/plain'); toast('Đã tải ' + base + '.shader (template Unity)'); }
    else if (kind === 'matjson') { downloadText(base + '.material.json', JSON.stringify(buildMaterialJSON(), null, 2), 'application/json'); toast('Đã tải ' + base + '.material.json'); }
    else if (kind === 'mattxt') { downloadText(base + '.material.txt', buildMaterialTXT(), 'text/plain'); toast('Đã tải ' + base + '.material.txt'); }
    else if (kind === 'report') { downloadText(base + '_report.md', buildReportMD(), 'text/markdown'); toast('Đã tải ' + base + '_report.md'); }
    else if (kind === 'copyjson') {
      copyText(JSON.stringify(buildMaterialJSON(), null, 2)).then(function (ok) { toast(ok ? 'Đã copy JSON material vào clipboard' : 'Không copy được — hãy tải file .json'); });
    }
  }

  /* ---------------- nhap cau hinh / tien ich ---------------- */
  function coercePropValue(p, v) {
    var def = p.default;
    if (typeof def === 'number') {
      var n = typeof v === 'number' ? v : (v && typeof v.value === 'number' ? v.value : parseFloat(v));
      if (!isFinite(n)) return undefined;
      if (p.type === 'Range') n = clamp(n, p.min, p.max);
      if (p.type === 'Int') n = Math.round(n);
      return n;
    }
    if (Array.isArray(def)) {
      if (v && Array.isArray(v.value)) v = v.value;
      if (Array.isArray(v) && v.length >= 3) {
        var arr = def.slice();
        for (var i = 0; i < Math.min(arr.length, v.length); i++) { var x = Number(v[i]); arr[i] = isFinite(x) ? x : def[i]; }
        return arr;
      }
    }
    return undefined;
  }
  function importConfigObj(obj, fileName) {
    if (!obj || typeof obj !== 'object') { toast('File JSON không hợp lệ'); return false; }
    if (obj.sh && (obj.p || obj.o || obj.kw || obj.rs)) {
      var okShare = applyShareConfig(obj, true);
      toast(okShare ? 'Đã nhập cấu hình' + (fileName ? ': ' + fileName : '') : 'Không tìm thấy shader trong file nhập');
      return okShare;
    }
    if (obj.format === 'ffvn-shader-maker/materials@1' && Array.isArray(obj.materials)) {
      obj = obj.materials[0];
      if (!obj) { toast('File không có material nào'); return false; }
    }
    if (obj.material && typeof obj.material === 'object' && !obj.savedProperties) obj = obj.material;
    var sh = (typeof obj.shader === 'string' && BY_ID[obj.shader]) || null;
    if (!sh && obj.shaderPathId != null) sh = SHADERS.filter(function (x) { return x.pathId && String(x.pathId) === String(obj.shaderPathId); })[0] || null;
    if (!sh && typeof obj.shader === 'string') {
      var low = obj.shader.toLowerCase();
      sh = SHADERS.filter(function (x) { return x.id.toLowerCase() === low || shortName(x.id).toLowerCase() === low; })[0] || null;
    }
    if (!sh) { toast('Không tìm thấy shader “' + String(obj.shader || '?') + '” trong dữ liệu'); return false; }
    selectShader(sh.id, { noScroll: true });
    var applied = 0;
    var sp = obj.savedProperties || obj.props || {};
    if (sp && typeof sp === 'object') {
      Object.keys(sp).forEach(function (k) {
        var p = sh.propMap[k] || null;
        if (!p) { var lk = k.toLowerCase(); for (var i = 0; i < sh.properties.length; i++) if (sh.properties[i].name.toLowerCase() === lk) { p = sh.properties[i]; break; } }
        if (!p) return;
        var raw = sp[k];
        if (p.type === 'Tex') {
          if (raw && raw.type === 'tex' && p.name === (sh._primaryTex || '_MainTex') && typeof raw.texture === 'string') {
            var tk = { 'procedural:white': 0, 'procedural:checker_grid': 1, 'procedural:skin': 2, 'procedural:fabric': 3, 'procedural:neon_gradient': 4 }[raw.texture];
            if (tk != null) S.opts.texKind = tk;
          }
          applied++; return;
        }
        if (p.type === 'Cube') { applied++; return; }
        var val = coercePropValue(p, raw);
        if (val !== undefined) { S.values[p.name] = val; applied++; }
      });
    }
    if (Array.isArray(obj.shaderKeywords)) {
      S.keywords = new Set(obj.shaderKeywords.filter(function (k) { return typeof k === 'string' && !SYS_KEYWORDS[k]; }));
      S.opts.night = S.keywords.has('BRNIGHT_ON') && !!S.features.night;
    }
    if (obj.renderState && typeof obj.renderState === 'object') S.overrides = cleanOverrides(obj.renderState);
    var po = obj.previewOptions;
    if (po && typeof po === 'object') {
      var f = S.features;
      if (typeof po.outline === 'boolean') S.opts.outline = po.outline;
      if (typeof po.night === 'boolean') S.opts.night = po.night && f.night;
      if (typeof po.spectator === 'boolean') S.opts.spectator = po.spectator && f.spectator;
      if (typeof po.dissolve === 'number' && isFinite(po.dissolve)) S.opts.dissolve = clamp(po.dissolve, 0, 1);
      if (typeof po.tint === 'string' && /^#[0-9a-f]{6}$/i.test(po.tint)) { S.opts.tintMode = 'manual'; S.opts.tint = po.tint.toLowerCase(); }
    }
    if (S.opts.night && sh.hasNight) S.keywords.add('BRNIGHT_ON');
    renderMake(); updatePreview(); updateModifiedUI();
    toast('Đã nhập ' + (fileName || 'cấu hình') + ' · ' + applied + ' property áp vào shader');
    return true;
  }
  function importConfigFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var obj = null;
      try { obj = JSON.parse(String(reader.result || '')); } catch (e) { toast('Không đọc được JSON: ' + e.message); return; }
      importConfigObj(obj, file.name);
    };
    reader.onerror = function () { toast('Không đọc được file'); };
    reader.readAsText(file);
  }
  function randomizeProps() {
    var sh = S.current; if (!sh) return;
    var changed = 0;
    sh.properties.forEach(function (p) {
      if (p.type === 'Range') {
        var st = stepFor(p.min, p.max), steps = Math.max(1, Math.round((p.max - p.min) / st));
        S.values[p.name] = round(p.min + Math.floor(Math.random() * (steps + 1)) * st, 6);
        changed++;
      } else if (p.type === 'Color') {
        var rgb = hexToRgb(randomVividHex()), cur = S.values[p.name].slice();
        cur[0] = rgb[0]; cur[1] = rgb[1]; cur[2] = rgb[2];
        S.values[p.name] = cur; changed++;
      }
    });
    renderMake(); updatePreview(); updateModifiedUI();
    toast(changed ? 'Đã ngẫu nhiên hoá ' + changed + ' thuộc tính Range/Color' : 'Shader này không có thuộc tính Range/Color để ngẫu nhiên');
  }
  function randomShader() {
    if (!SHADERS.length) return;
    var pool = SHADERS.filter(function (s) { return !S.current || s.id !== S.current.id; });
    var pick = pool[Math.floor(Math.random() * pool.length)] || SHADERS[0];
    selectShader(pick.id);
  }
  function stepShader(dir) {
    if (S.view !== 'detail' || !S.current) return;
    var list = getFilteredShaders();
    if (!list.length) list = SHADERS;
    var idx = -1;
    for (var i = 0; i < list.length; i++) if (list[i].id === S.current.id) { idx = i; break; }
    var next = idx < 0 ? list[0] : list[(idx + dir + list.length) % list.length];
    if (next && next.id !== S.current.id) selectShader(next.id);
  }

  /* ---------------- apply sample material ---------------- */
  function applyMaterial(idx) {
    var m = MATERIALS[idx]; if (!m) return;
    if (!BY_ID[m.shader]) { toast('Không tìm thấy shader ' + m.shader); return; }
    if (!S.current || S.current.id !== m.shader) selectShader(m.shader, { noScroll: true });
    var sh = S.current;
    Object.keys(m.props || {}).forEach(function (k) {
      var p = sh.propMap[k] || null;
      if (!p) {
        var lk = k.toLowerCase();
        for (var i = 0; i < sh.properties.length; i++) if (sh.properties[i].name.toLowerCase() === lk) { p = sh.properties[i]; break; }
      }
      if (!p) return;
      var v = m.props[k], cur = S.values[p.name];
      if (typeof v === 'number' && typeof cur === 'number') S.values[p.name] = p.type === 'Range' ? clamp(v, p.min, p.max) : v;
      else if (v && v.type === 'color' && Array.isArray(cur)) S.values[p.name] = v.value.slice(0, 4).map(function (x) { return clamp(x, -10, 10); });
      else if (v && v.type === 'tex' && p.type === 'Tex' && p.name === (sh._primaryTex || '_MainTex')) {
        if (/skin/i.test(sh.id)) S.opts.texKind = 2;
        else if (/hair|cloth/i.test(sh.id)) S.opts.texKind = 3;
        else if (/reflection|blinn/i.test(sh.id)) S.opts.texKind = 4;
        else S.opts.texKind = 1;
      }
    });
    S.keywords = new Set(m.keywords || []);
    S.opts.night = S.keywords.has('BRNIGHT_ON');
    S.onlyModified = false;
    if (S.features.cartoon) S.opts.outline = true;
    renderMake();
    updatePreview();
    toast('Đã áp material mẫu: ' + m.name);
  }

  /* ---------------- sidebar drawer ---------------- */
  function openSidebar() { $('#sidebar').classList.add('open'); $('#scrim').classList.add('show'); }
  function closeSidebar() { $('#sidebar').classList.remove('open'); $('#scrim').classList.remove('show'); }

  /* ---------------- events ---------------- */
  function bindEvents() {
    // sidebar tabs
    $$('.side-tab').forEach(function (b) {
      b.addEventListener('click', function () {
        var side = b.dataset.src;
        if (side === 'overview') { openOverview(S.ov.sec); }
        else { showPane(side); if (window.innerWidth <= 860) closeSidebar(); }
      });
    });
    // sidebar overview nav + fav/recent lists
    $('#paneOverview').addEventListener('click', function (e) {
      var link = e.target.closest('.ov-link');
      if (link) { openOverview(link.dataset.ov); return; }
      var item = e.target.closest('.sh-item'); if (!item) return;
      if (e.target.closest('.star')) { toggleFav(item.dataset.id); return; }
      selectShader(item.dataset.id);
    });
    // search
    var si = $('#searchInput');
    si.addEventListener('input', function () { S.query = si.value; $('#clearSearch').hidden = !si.value; renderList(); });
    $('#clearSearch').addEventListener('click', function () { si.value = ''; S.query = ''; $('#clearSearch').hidden = true; renderList(); si.focus(); });
    // chips
    $('#catChips').addEventListener('click', function (e) {
      var b = e.target.closest('.chip'); if (!b) return;
      S.cat = b.dataset.cat; renderChips(); renderList();
    });
    // lists
    $('#shaderList').addEventListener('click', function (e) {
      var b = e.target.closest('.sh-item'); if (!b) return;
      if (e.target.closest('.star')) { toggleFav(b.dataset.id); return; }
      selectShader(b.dataset.id);
    });
    $('#materialList').addEventListener('click', function (e) {
      var b = e.target.closest('.mat-item'); if (!b) return;
      applyMaterial(parseInt(b.dataset.mat, 10));
    });
    // welcome + brand + random
    $('#pickFirst').addEventListener('click', function () {
      var id = BY_ID['BRMobile/Avatar/DefaultAvatarCutOff_Cartoon'] ? 'BRMobile/Avatar/DefaultAvatarCutOff_Cartoon' : SHADERS[0].id;
      selectShader(id);
    });
    $('#pickOverview').addEventListener('click', function () { openOverview('shaders'); });
    $('#brandHome').addEventListener('click', function () { closeSidebar(); if (S.fullscreen) setFullscreen(false); showPane('shaders'); showView('welcome'); window.scrollTo(0, 0); });
    $('#randomBtn').addEventListener('click', randomShader);
    // drawer
    $('#menuBtn').addEventListener('click', function () { $('#sidebar').classList.contains('open') ? closeSidebar() : openSidebar(); });
    $('#scrim').addEventListener('click', closeSidebar);
    // help modal
    $('#helpBtn').addEventListener('click', function () { $('#helpModal').hidden = false; });
    $('#helpClose').addEventListener('click', function () { $('#helpModal').hidden = true; });
    $('#helpModal').addEventListener('click', function (e) { if (e.target === $('#helpModal')) $('#helpModal').hidden = true; });

    // tabs
    $('#tabs').addEventListener('click', function (e) {
      var b = e.target.closest('.tab'); if (!b) return; switchTab(b.dataset.tab);
    });
    // overview tabs
    $('#ovTabs').addEventListener('click', function (e) {
      var b = e.target.closest('.tab'); if (!b) return;
      if (S.ov.sec === b.dataset.ovsec) return;
      S.ov.sec = b.dataset.ovsec; renderOverview();
    });
    // overview delegated actions
    $('#viewOverview').addEventListener('click', function (e) {
      var t;
      if ((t = e.target.closest('[data-ov-clear]'))) { S.ov[t.dataset.ovClear] = ''; S.ov.sec = 'shaders'; renderOverview(); return; }
      if ((t = e.target.closest('.ov-star'))) { toggleFav(t.dataset.id); return; }
      if ((t = e.target.closest('.ov-open'))) { selectShader(t.dataset.id); return; }
      if ((t = e.target.closest('th[data-sort]'))) {
        var k = t.dataset.sort; if (S.ov.sortKey === k) S.ov.sortDir *= -1; else { S.ov.sortKey = k; S.ov.sortDir = 1; }
        renderOvShaderRows(); return;
      }
      if ((t = e.target.closest('.ov-kw-open'))) { S.ov.kw = t.dataset.kw; S.ov.sec = 'shaders'; S.ov.q = ''; renderOverview(); return; }
      if ((t = e.target.closest('.ov-prop-open'))) { S.ov.prop = t.dataset.prop; S.ov.sec = 'shaders'; S.ov.q = ''; renderOverview(); return; }
      if ((t = e.target.closest('.mat-apply'))) { applyMaterial(parseInt(t.dataset.mat, 10)); return; }
      if ((t = e.target.closest('.mat-dl'))) { downloadSampleMaterial(parseInt(t.dataset.mat, 10)); return; }
      if ((t = e.target.closest('#ovMatExportAll'))) { exportAllMaterials(); return; }
      if ((t = e.target.closest('#ovMatCopyAll'))) {
        copyText(JSON.stringify(allMaterialsExport(), null, 2)).then(function (ok) { toast(ok ? 'Đã copy JSON ' + MATERIALS.length + ' material mẫu' : 'Không copy được'); });
        return;
      }
    });
    $('#viewOverview').addEventListener('toggle', function (e) {
      var d = e.target;
      if (d && d.matches && d.matches('details[data-mat-name]')) S.ov.matOpen[d.dataset.matName] = d.open;
    }, true);

    // header actions
    $('#favBtn').addEventListener('click', function () { if (S.current) toggleFav(S.current.id); });
    $('#shareBtn').addEventListener('click', shareCurrent);
    $('#prevBtn').addEventListener('click', function () { stepShader(-1); });
    $('#nextBtn').addEventListener('click', function () { stepShader(1); });

    // export menu
    $('#exportBtn').addEventListener('click', function (e) { e.stopPropagation(); $('#exportMenu').hidden = !$('#exportMenu').hidden; });
    document.addEventListener('click', function (e) { if (!e.target.closest('.export-wrap')) $('#exportMenu').hidden = true; });
    $('#exportMenu').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-export]'); if (!b) return;
      $('#exportMenu').hidden = true; doExport(b.dataset.export);
    });
    $$('.export-tile[data-export]').forEach(function (b) { b.addEventListener('click', function () { doExport(b.dataset.export); }); });
    $('#importBtn').addEventListener('click', function () { $('#importFile').click(); });
    $('#importFile').addEventListener('change', function () {
      var f = this.files && this.files[0]; if (!f) return;
      importConfigFile(f); this.value = '';
    });

    // preview stage tools
    $('#stageShot').addEventListener('click', takeShot);
    $('#stageFull').addEventListener('click', function () { setFullscreen(!S.fullscreen); });

    // props box (event delegation)
    var propsBox = $('#propsBox');
    function scheduleSyncInputs() { syncPropInputs(); updateModifiedUI(); }
    propsBox.addEventListener('input', function (e) {
      var row = e.target.closest('.prop-row'); if (!row) return;
      var name = row.dataset.prop, p = S.current.propMap[name]; if (!p) return;
      var t = e.target;
      if (p.type === 'Range') {
        var v = parseFloat(t.value); if (isNaN(v)) return;
        v = clamp(v, p.min, p.max); S.values[name] = v;
        var r = $('.rng', row), n = $('.num', row);
        if (t.classList.contains('rng') && n) n.value = fmtNum(v);
        if (t.classList.contains('num') && r) r.value = v;
      } else if (p.type === 'Color') {
        if (t.classList.contains('col')) {
          var rgb = hexToRgb(t.value); var cur = S.values[name].slice(); cur[0] = rgb[0]; cur[1] = rgb[1]; cur[2] = rgb[2];
          S.values[name] = cur; var hx = $('.colhex', row); if (hx) { hx.value = rgbToHex(cur).toUpperCase(); hx.classList.remove('bad'); }
        } else if (t.classList.contains('alpha-in')) {
          var a = parseFloat(t.value); if (isNaN(a)) return; a = clamp(a, 0, 1);
          S.values[name][3] = a;
        } else if (t.classList.contains('colhex')) {
          var hv = t.value.trim().replace(/^#/, '');
          if (!/^[0-9a-f]{6}$/i.test(hv)) { t.classList.add('bad'); return; }
          t.classList.remove('bad');
          var rgb2 = hexToRgb(hv); var cur2 = S.values[name].slice(); cur2[0] = rgb2[0]; cur2[1] = rgb2[1]; cur2[2] = rgb2[2];
          S.values[name] = cur2; var c2 = $('.col', row); if (c2) c2.value = rgbToHex(cur2);
        } else return;
      } else if (p.type === 'Vector') {
        var i = parseInt(t.dataset.i, 10), x = parseFloat(t.value); if (isNaN(x)) return;
        S.values[name][i] = x;
      } else if (p.type === 'Float' || p.type === 'Int') {
        var num = parseFloat(t.value); if (isNaN(num)) return;
        if (p.type === 'Int') num = Math.round(num);
        S.values[name] = num;
      } else return;
      updatePreview(); updateModifiedUI();
    });
    propsBox.addEventListener('change', function (e) { if (e.target.closest('.prop-row')) scheduleSyncInputs(); });
    propsBox.addEventListener('click', function (e) {
      var row = e.target.closest('.prop-row'); if (!row) return;
      var name = row.dataset.prop, p = S.current.propMap[name]; if (!p) return;
      if (e.target.closest('.prop-revert')) {
        S.values[name] = clone(p.default);
        if (S.onlyModified) renderProps(); else { syncPropInputs(); updateModifiedUI(); }
        updatePreview(); toast('Đã hoàn tác ' + name + ' về mặc định');
      } else if (e.target.closest('.prop-dice')) {
        var rgb3 = hexToRgb(randomVividHex()), cur3 = S.values[name].slice();
        cur3[0] = rgb3[0]; cur3[1] = rgb3[1]; cur3[2] = rgb3[2];
        S.values[name] = cur3;
        syncPropInputs(); updateModifiedUI(); updatePreview();
      }
    });

    $('#propFilter').addEventListener('input', function () { S.propQuery = this.value; renderProps(); });
    $('#onlyModified').addEventListener('click', function () {
      S.onlyModified = !S.onlyModified; renderProps();
      if (S.onlyModified && !modifiedCount()) toast('Chưa có thuộc tính nào bị sửa — hãy kéo slider hoặc đổi màu trước');
    });
    $('#randProps').addEventListener('click', randomizeProps);
    $('#resetProps').addEventListener('click', function () {
      S.values = defaultValues(S.current); S.keywords = new Set(); S.propQuery = ''; S.onlyModified = false; $('#propFilter').value = '';
      S.opts.model = 'character'; S.opts.rainbow = false; if (S.opts.texKind !== 5) S.opts.texKind = 0; S.opts.wire = false;
      S.opts.night = false; S.opts.spectator = false; S.opts.outline = S.features.cartoon; S.opts.dissolve = 0.35;
      S.opts.tintMode = 'auto'; S.opts.tint = '#ff8a3d'; S.opts.spin = true;
      S.overrides = { cull: '', zwrite: '', ztest: '', blend: '', colormask: '' };
      renderMake(); updatePreview(); updateModifiedUI(); toast('Đã đặt lại mặc định shader');
    });

    // material sample in make tab
    $('#applyMatBtn').addEventListener('click', function () {
      var idx = parseInt($('#matSampleSel').value, 10);
      if (isNaN(idx)) return; applyMaterial(idx);
    });

    // preview options
    $('#optSpin').addEventListener('change', function () { S.opts.spin = this.checked; updatePreview(); });
    $('#optNight').addEventListener('change', function () {
      S.opts.night = this.checked;
      if (S.features.night) { if (this.checked) S.keywords.add('BRNIGHT_ON'); else S.keywords.delete('BRNIGHT_ON'); }
      renderKeywordToggles(); updatePreview();
    });
    $('#optSpectator').addEventListener('change', function () { S.opts.spectator = this.checked; updatePreview(); });
    $('#optOutline').addEventListener('change', function () { S.opts.outline = this.checked; updatePreview(); });
    $('#optWire').addEventListener('change', function () { S.opts.wire = this.checked; updatePreview(); });
    $('#optRainbow').addEventListener('change', function () {
      S.opts.rainbow = this.checked; renderEffectChips(); updatePreview();
      toast(this.checked ? 'Bật mô phỏng cầu vồng 7 màu (giống bản mod dvi)' : 'Đã tắt cầu vồng 7 màu');
    });
    $('#optModel').addEventListener('change', function () { S.opts.model = this.value; updatePreview(); });
    $('#optEnv').addEventListener('change', function () { S.opts.env = parseInt(this.value, 10) || 0; applyEnvStyles(); updatePreview(); });
    $('#optTint').addEventListener('input', function () { S.opts.tintMode = 'manual'; S.opts.tint = this.value; updatePreview(); });
    $('#optTintRand').addEventListener('click', function () {
      S.opts.tintMode = 'manual'; S.opts.tint = randomVividHex(); updatePreview();
    });
    $('#optTintAuto').addEventListener('click', function () {
      if (S.opts.tintMode === 'manual') { S.opts.tintMode = 'auto'; updatePreview(); toast('Đang dùng màu tự động theo shader'); }
      else { S.opts.tintMode = 'manual'; S.opts.tint = $('#optTint').value || '#ff8a3d'; updatePreview(); toast('Đã tắt tự động — chọn màu bất kỳ bạn thích'); }
    });
    $('#optDissolve').addEventListener('input', function () { S.opts.dissolve = parseFloat(this.value); $('#dissolveVal').textContent = S.opts.dissolve.toFixed(2); updatePreview(); });

    // texture kind
    $('#texKind').addEventListener('change', function () {
      S.opts.texKind = parseInt(this.value, 10);
      $('#texCustomRow').hidden = S.opts.texKind !== 5;
      if (S.opts.texKind === 5 && !S.opts.customTexName) { toast('Hãy bấm “Chọn ảnh” để nạp ảnh làm họa tiết'); }
      updatePreview();
    });
    $('#texUpload').addEventListener('change', function () {
      var file = this.files && this.files[0]; if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        var img = new Image();
        img.onload = function () {
          if (previewOK) window.ShaderPreview.uploadCustomImage(img);
          S.opts.customTexName = file.name; S.opts.texKind = 5;
          $('#texCustomName').textContent = file.name; $('#texCustomRow').hidden = false; $('#texKind').value = '5';
          updatePreview(); toast('Đã nạp ảnh họa tiết: ' + file.name);
        };
        img.onerror = function () { toast('Không đọc được ảnh này'); };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
      this.value = '';
    });
    $('#clearTex').addEventListener('click', function () {
      if (previewOK) window.ShaderPreview.clearCustomImage();
      S.opts.customTexName = ''; S.opts.texKind = 0; $('#texKind').value = '0'; $('#texCustomRow').hidden = true; updatePreview();
    });

    // keyword toggles
    $('#kwToggles').addEventListener('click', function (e) {
      var b = e.target.closest('.kw-toggle'); if (!b || b.classList.contains('locked')) return;
      var k = b.dataset.kw;
      if (S.keywords.has(k)) S.keywords.delete(k); else S.keywords.add(k);
      if (k === 'BRNIGHT_ON') { S.opts.night = S.keywords.has(k); $('#optNight').checked = S.opts.night; }
      renderKeywordToggles(); updatePreview();
    });

    // render state overrides
    $('#stCull').addEventListener('change', function () { S.overrides.cull = this.value; updatePreview(); });
    $('#stZWrite').addEventListener('change', function () { S.overrides.zwrite = this.value; });
    $('#stZTest').addEventListener('change', function () { S.overrides.ztest = this.value; });
    $('#stBlend').addEventListener('change', function () { S.overrides.blend = this.value; updatePreview(); });
    $('#stColorMask').addEventListener('change', function () { S.overrides.colormask = this.value; });

    // glsl tab events (delegation)
    $('#tab-glsl').addEventListener('change', function (e) {
      if (e.target.id === 'glslVariantSel') { S.glsl.idx = parseInt(e.target.value, 10) || 0; refreshGLSLCode(); }
    });
    $('#tab-glsl').addEventListener('click', function (e) {
      var seg = e.target.closest('#glslSeg button');
      if (seg) {
        S.glsl.part = seg.dataset.part;
        $$('#glslSeg button').forEach(function (x) { x.classList.toggle('on', x === seg); });
        refreshGLSLCode(); return;
      }
      if (e.target.id === 'glslCopy') {
        var res = glslTextForCurrent();
        if (!res.text) { toast('Không có code để copy'); return; }
        copyText(res.text).then(function (ok) { toast(ok ? 'Đã copy GLSL' : 'Không copy được'); });
      }
      if (e.target.id === 'glslDownload') {
        var r2 = glslTextForCurrent();
        if (!r2.text) { toast('Không có code để tải'); return; }
        downloadText(fileBase() + '.glsl', r2.text, 'text/plain'); toast('Đã tải ' + fileBase() + '.glsl');
      }
      if (e.target.id === 'glslWrap') { S.glsl.wrap = !S.glsl.wrap; refreshGLSLCode(); return; }
      if (e.target.id === 'glslAll') {
        var list = getGlslVariants(); if (!list.length) return;
        downloadText(fileBase() + '_all_variants.glsl.txt', glslAllText(), 'text/plain');
        toast('Đã tải tất cả ' + list.length + ' biến thể GLSL');
      }
    });

    // keyboard shortcuts
    document.addEventListener('keydown', function (e) {
      var key = e.key;
      if (key === 'Escape') {
        if (!$('#helpModal').hidden) { $('#helpModal').hidden = true; return; }
        if (S.fullscreen) { setFullscreen(false); return; }
        if (!$('#exportMenu').hidden) { $('#exportMenu').hidden = true; return; }
        closeSidebar(); return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (!$('#helpModal').hidden) return;
      var t = e.target, tag = (t && t.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || (t && t.isContentEditable)) return;
      if (key === '/') {
        e.preventDefault();
        showPane('shaders');
        if (window.innerWidth <= 860) openSidebar();
        var inp = $('#searchInput'); inp.focus(); inp.select();
      } else if (key === '?') { e.preventDefault(); $('#helpModal').hidden = false; }
      else if (key === 'f' || key === 'F') { if (S.current && S.view === 'detail') { e.preventDefault(); toggleFav(S.current.id); } }
      else if (key === 'r' || key === 'R') { e.preventDefault(); randomShader(); }
      else if (key === 'ArrowLeft' || key === '[') { if (S.view === 'detail') { e.preventDefault(); stepShader(-1); } }
      else if (key === 'ArrowRight' || key === ']') { if (S.view === 'detail') { e.preventDefault(); stepShader(1); } }
      else if (key === '1' || key === '2' || key === '3') {
        if (S.view === 'detail') switchTab(key === '1' ? 'make' : key === '2' ? 'structure' : 'glsl');
      }
    });
  }

  /* ---------------- init ---------------- */
  function init() {
    $('#cntShaders').textContent = SHADERS.length;
    $('#cntMaterials').textContent = MATERIALS.length;
    $('#dataPill').textContent = SHADERS.length + ' shader · ' + MATERIALS.length + ' material';
    $('#brandSub').textContent = DATA.meta.game;
    renderChips(); renderList(); renderMaterials();
    renderWelcomeStats(); renderSideOverview();
    bindEvents();
    applyEnvStyles();
    var loaded = false;
    if (location.hash) loaded = tryLoadHash();
    // Mở sẵn shader nhân vật chính để thấy nhân vật 3D ngay khi vào tool (thêm ?welcome=1 để xem trang chủ)
    if (!loaded && !/[?&]welcome=1/.test(location.search || '')) {
      var home = BY_ID['BRMobile/Avatar/DefaultAvatarCutOff_Cartoon'] || SHADERS.filter(function (s) { return s.id.indexOf('BRMobile/Avatar/') === 0; })[0] || SHADERS[0];
      if (home) selectShader(home.id, { noScroll: true, clearHash: false });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
