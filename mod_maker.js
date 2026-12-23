/* HLK Mod Maker UI - static, offline. */
(function () {
'use strict';
var $ = function (s) { return document.querySelector(s); };
var folder = $('#folder'), run = $('#run'), bar = $('#bar'), status = $('#status'), result = $('#result');
var files = [];

/* ---------- CRC32 + ZIP ---------- */
var CRC_T = (function () { var t = new Uint32Array(256); for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; } return t; })();
function crc32(u8) { var c = 0xFFFFFFFF; for (var i = 0; i < u8.length; i++) c = CRC_T[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function concat(list) { var n = 0, i; for (i = 0; i < list.length; i++) n += list[i].length; var r = new Uint8Array(n), o = 0; for (i = 0; i < list.length; i++) { r.set(list[i], o); o += list[i].length; } return r; }
async function deflateRaw(u8) {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    var stream = new Blob([u8]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch (e) { return null; }
}
var DOS_TIME = 0, DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;
async function makeZip(entries) {
  var enc = new TextEncoder(), parts = [], central = [], offset = 0;
  for (var e = 0; e < entries.length; e++) {
    var ent = entries[e], name = enc.encode(ent.name), crc = crc32(ent.bytes), data = ent.bytes, method = 0;
    var comp = await deflateRaw(ent.bytes);
    if (comp && comp.length < ent.bytes.length) { data = comp; method = 8; }
    var lh = new Uint8Array(30 + name.length), v = new DataView(lh.buffer);
    v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(6, 0x0800, true); v.setUint16(8, method, true);
    v.setUint16(10, DOS_TIME, true); v.setUint16(12, DOS_DATE, true);
    v.setUint32(14, crc, true); v.setUint32(18, data.length, true); v.setUint32(22, ent.bytes.length, true);
    v.setUint16(26, name.length, true); lh.set(name, 30);
    parts.push(lh, data);
    var ch = new Uint8Array(46 + name.length), w = new DataView(ch.buffer);
    w.setUint32(0, 0x02014b50, true); w.setUint16(4, 20, true); w.setUint16(6, 20, true); w.setUint16(8, 0x0800, true); w.setUint16(10, method, true);
    w.setUint16(12, DOS_TIME, true); w.setUint16(14, DOS_DATE, true);
    w.setUint32(16, crc, true); w.setUint32(20, data.length, true); w.setUint32(24, ent.bytes.length, true);
    w.setUint16(28, name.length, true); w.setUint32(42, offset, true); ch.set(name, 46);
    central.push(ch);
    offset += lh.length + data.length;
  }
  var cd = concat(central), end = new Uint8Array(22), ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, entries.length, true); ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cd.length, true); ev.setUint32(16, offset, true);
  return new Blob(parts.concat([cd, end]), { type: 'application/zip' });
}

/* ---------- UI ---------- */
function setProgress(pct, txt) { bar.style.width = Math.max(0, Math.min(100, pct)) + '%'; if (txt != null) status.textContent = txt; }
function optsFromUi() {
  var mode = document.querySelector('input[name=mode]:checked').value;
  var hex = $('#color').value.replace('#', '');
  var color = [parseInt(hex.slice(0, 2), 16) / 255, parseInt(hex.slice(2, 4), 16) / 255, parseInt(hex.slice(4, 6), 16) / 255];
  var o = { mode: mode, color: color, intensity: parseFloat($('#intensity').value), opacity: parseFloat($('#opacity').value), outlineWidth: parseFloat($('#outline').value) };
  var same = $('#outlineSame');
  if (mode === 'solid' && same && same.checked) o.outline = color.slice();
  return o;
}
folder.addEventListener('change', async function () {
  var all = Array.from(folder.files || []);
  files = [];
  var pickTitle = $('#pickTitle'), pickSub = $('#pickSub'), pickBox = $('#pickBox');
  var firstPath = (all[0] && all[0].webkitRelativePath) || '';
  var topName = firstPath ? firstPath.split('/')[0] : 'Thư mục đã chọn';
  pickTitle.textContent = 'Đang quét ' + topName + '…';
  pickSub.textContent = all.length + ' file';
  setProgress(0, 'Đang lọc ' + all.length + ' file…');
  for (var i = 0; i < all.length; i++) {
    var f = all[i];
    try {
      var head = new Uint8Array(await f.slice(0, 8).arrayBuffer());
      if (head.length >= 7 && String.fromCharCode.apply(null, head.slice(0, 7)) === 'UnityFS') files.push(f);
    } catch (e) {}
    if (i % 50 === 0) setProgress(0, 'Đang lọc ' + (i + 1) + '/' + all.length + '…');
  }
  run.disabled = files.length === 0;
  if (files.length > 0) {
    pickTitle.textContent = topName + ' · ' + files.length + ' bundle';
    pickSub.textContent = all.length + ' file · sẵn sàng vá';
    pickBox.classList.add('done');
  } else {
    pickTitle.textContent = topName + ' · không có bundle UnityFS';
    pickSub.textContent = 'Chọn đúng thư mục contentcache/Optional/android';
    pickBox.classList.remove('done');
  }
  setProgress(0, files.length ? 'Sẵn sàng: ' + files.length + ' bundle UnityFS (trong ' + all.length + ' file).' : 'Không tìm thấy bundle UnityFS trong thư mục đã chọn.');
});
run.addEventListener('click', async function () {
  run.disabled = true;
  result.innerHTML = '';
  var opts = optsFromUi();
  var inputs = files.map(function (f) {
    return { path: f.webkitRelativePath || f.name, read: async function () { return new Uint8Array(await f.arrayBuffer()); } };
  });
  var t0 = performance.now();
  try {
    var res = await window.HLKModMaker.patchFolder(inputs, opts, function (done, total, phase) {
      var pct = phase === 'scan' ? (done / total) * 45 : 45 + (done / total) * 55;
      setProgress(pct, (phase === 'scan' ? 'Đang đọc/kiểm tra ' : 'Đang vá ') + done + '/' + total + ' bundle…');
    });
    setProgress(100, 'Đang đóng ZIP…');
    var lines = ['HLK Mod Maker - bao cao vá bundle', 'Thoi gian: ' + new Date().toISOString(), 'Tuy chon: ' + JSON.stringify(opts), ''];
    var counts = {};
    res.report.forEach(function (r) {
      counts[r.status] = (counts[r.status] || 0) + 1;
      var extra = r.status === 'patched' ? ' solid=' + r.solid + ' replaced=' + r.replaced : (r.error ? ' ' + r.error : '');
      lines.push(r.status.toUpperCase() + '  ' + r.path + extra);
    });
    lines.push('', 'Tong: ' + JSON.stringify(counts), 'Bundle trong zip: ' + res.outputs.length);
    var entries = res.outputs.map(function (o) { return { name: o.path, bytes: o.bytes }; });
    entries.push({ name: 'HLK_patch_report.txt', bytes: new TextEncoder().encode(lines.join('\n')) });
    var blob = await makeZip(entries);
    var url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = 'HLK_Mod_1.131.3_' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.zip';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
    var secs = ((performance.now() - t0) / 1000).toFixed(1);
    setProgress(100, 'Xong sau ' + secs + 's: vá ' + (counts.patched || 0) + ' bundle, ' + (counts.unchanged || 0) + ' không đổi, ' + (counts.skip || 0) + ' bỏ qua, ' + (counts.error || 0) + ' lỗi.');
    var rows = ['<div class="report">' + lines.join('\n').replace(/[<>&]/g, function (c) { return { '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]; }) + '</div>'];
    result.innerHTML = rows.join('');
  } catch (e) {
    setProgress(0, 'Lỗi: ' + (e && e.message ? e.message : e));
    result.innerHTML = '<div class="report">LỖI: ' + String(e && e.stack || e) + '</div>';
  } finally { run.disabled = false; }
});
})();

// ===== chon mau + xem truoc + tinh chinh =====
(function () {
  var COLORS = [
    ['#38cfff', 'Xanh dương'], ['#ff4d4d', 'Đỏ'], ['#ff9a2e', 'Cam'], ['#f5c451', 'Vàng'], ['#4dff7a', 'Lục'], ['#2ee6c8', 'Ngọc'], ['#a855f7', 'Tím'],
    ['#ff6bd6', 'Hồng'], ['#ffffff', 'Trắng'], ['#9dff3d', 'Xanh neon'], ['#3b82f6', 'Xanh biển'], ['#ff3b7b', 'Hồng đỏ'], ['#c9d4e0', 'Bạc'], ['#d97bff', 'Tím hồng']
  ];
  var PRESETS = {
    diumat: { i: 0.8, o: 0.4, w: 1.2 },
    vua: { i: 1.0, o: 0.55, w: 1.6 },
    ruc: { i: 1.3, o: 0.85, w: 2.4 },
    toigian: { i: 0.9, o: 0.25, w: 0.6 }
  };
  var PV_CYCLE = ['#ff4d4d', '#38cfff', '#a855f7'];

  var colorInput = document.getElementById('color');
  var grid = document.getElementById('colorGrid');
  var rainbowBtn = document.getElementById('rainbowBtn');
  var customSw = document.getElementById('customSw');
  var customDot = document.getElementById('customDot');
  var customTxt = document.getElementById('customTxt');
  var picked = document.getElementById('picked');
  var preview = document.getElementById('preview');
  var pvCur = document.getElementById('pvCur');
  var pvCurTxt = document.getElementById('pvCurTxt');
  var pvChars = Array.prototype.slice.call(preview.querySelectorAll('.pv-c'));
  var sliders = {
    intensity: document.getElementById('intensity'),
    opacity: document.getElementById('opacity'),
    outline: document.getElementById('outline')
  };
  var outlineSame = document.getElementById('outlineSame');
  var presetBtns = Array.prototype.slice.call(document.querySelectorAll('[data-preset]'));

  var swBtns = COLORS.map(function (c) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'csw';
    b.style.setProperty('--c', c[0]);
    b.dataset.color = c[0];
    b.title = c[1];
    b.setAttribute('aria-label', c[1]);
    b.setAttribute('aria-pressed', 'false');
    grid.appendChild(b);
    return b;
  });

  function setMode(mode) {
    var r = document.querySelector('input[name=mode][value=' + mode + ']');
    if (r) r.checked = true;
  }
  function colorName(hex) {
    for (var i = 0; i < COLORS.length; i++) if (COLORS[i][0] === hex) return COLORS[i][1];
    return null;
  }
  function checkPreset() {
    var key = null;
    Object.keys(PRESETS).forEach(function (k) {
      var p = PRESETS[k];
      if (Math.abs(p.i - parseFloat(sliders.intensity.value)) < 0.001 &&
          Math.abs(p.o - parseFloat(sliders.opacity.value)) < 0.001 &&
          Math.abs(p.w - parseFloat(sliders.outline.value)) < 0.001) key = k;
    });
    presetBtns.forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.preset === key ? 'true' : 'false'); });
  }
  function render() {
    var mode = document.querySelector('input[name=mode]:checked').value;
    var hex = (colorInput.value || '#38cfff').toLowerCase();
    var name = colorName(hex);
    var isCustom = mode === 'solid' && !name;

    rainbowBtn.setAttribute('aria-pressed', mode === 'cycle' ? 'true' : 'false');
    swBtns.forEach(function (b) {
      b.setAttribute('aria-pressed', mode === 'solid' && b.dataset.color === hex ? 'true' : 'false');
    });
    customSw.setAttribute('aria-pressed', isCustom ? 'true' : 'false');
    customDot.style.background = hex;
    customTxt.textContent = isCustom ? 'Màu khác: ' + hex : '＋ Màu khác — chọn mã màu bất kỳ';

    if (mode === 'cycle') {
      picked.innerHTML = 'Đang chọn: <b>7 màu tự động</b> · đổi màu theo nhịp';
    } else {
      picked.innerHTML = 'Đang chọn: <b>' + (name || 'Màu tùy chọn') + '</b> <span class="dot" style="background:' + hex + '"></span>' + hex;
    }

    var inten = parseFloat(sliders.intensity.value);
    var alpha = parseFloat(sliders.opacity.value);
    var width = parseFloat(sliders.outline.value);
    preview.style.setProperty('--pv-o', Math.max(0.12, Math.min(0.95, 0.15 + alpha * 0.72)).toFixed(2));
    preview.style.setProperty('--pv-w', (width * 1.15).toFixed(2));
    preview.style.setProperty('--pv-b', (0.62 + inten * 0.48).toFixed(2));
    preview.classList.toggle('cycle', mode === 'cycle');
    pvCur.classList.toggle('rainbow', mode === 'cycle');
    if (mode === 'cycle') {
      pvChars.forEach(function (g, idx) { g.style.setProperty('--pv', PV_CYCLE[idx % PV_CYCLE.length]); });
      pvCur.style.removeProperty('--c');
      pvCurTxt.textContent = '7 màu';
    } else {
      pvChars.forEach(function (g) { g.style.setProperty('--pv', hex); });
      pvCur.style.setProperty('--c', hex);
      pvCurTxt.textContent = name || hex;
    }
    checkPreset();
  }

  rainbowBtn.addEventListener('click', function () { setMode('cycle'); render(); });
  swBtns.forEach(function (b) {
    b.addEventListener('click', function () { setMode('solid'); colorInput.value = b.dataset.color; render(); });
  });
  colorInput.addEventListener('input', function () { setMode('solid'); render(); });

  function syncOut(id) {
    var out = document.getElementById(id + 'Out');
    if (out) out.textContent = parseFloat(sliders[id].value).toFixed(id === 'outline' ? 1 : 2);
  }
  function setSlider(id, val) { sliders[id].value = val; syncOut(id); }
  Object.keys(sliders).forEach(function (id) {
    sliders[id].addEventListener('input', function () { syncOut(id); render(); });
    syncOut(id);
  });
  outlineSame.addEventListener('change', render);
  presetBtns.forEach(function (b) {
    b.addEventListener('click', function () {
      var p = PRESETS[b.dataset.preset];
      if (!p) return;
      setSlider('intensity', p.i);
      setSlider('opacity', p.o);
      setSlider('outline', p.w);
      render();
    });
  });
  document.getElementById('resetAll').addEventListener('click', function () {
    setMode('cycle');
    colorInput.value = '#38cfff';
    var p = PRESETS.diumat;
    setSlider('intensity', p.i);
    setSlider('opacity', p.o);
    setSlider('outline', p.w);
    outlineSame.checked = false;
    render();
  });
  render();
})();
