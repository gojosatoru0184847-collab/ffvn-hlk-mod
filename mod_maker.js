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
  return { mode: mode, color: color, intensity: parseFloat($('#intensity').value), opacity: parseFloat($('#opacity').value), outlineWidth: parseFloat($('#outline').value) };
}
['intensity', 'opacity', 'outline'].forEach(function (id) {
  var el = $('#' + id), out = $('#' + id + 'Out');
  function sync() { out.textContent = parseFloat(el.value).toFixed(id === 'outline' ? 1 : 2); }
  el.addEventListener('input', sync); sync();
});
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

// chon mau bang 1 cham (vong mau + mau tuy chon)
(function () {
  var colorInput = document.getElementById('color');
  var picked = document.getElementById('picked');
  var customSw = document.getElementById('customSw');
  var presetBtns = Array.prototype.slice.call(document.querySelectorAll('#swatches .sw[data-mode]'));
  var PRESETS = presetBtns.filter(function (b) { return b.dataset.mode === 'solid'; }).map(function (b) { return b.dataset.color.toLowerCase(); });
  function setMode(mode) {
    var r = document.querySelector('input[name=mode][value=' + mode + ']');
    if (r) r.checked = true;
  }
  function render() {
    var mode = document.querySelector('input[name=mode]:checked').value;
    var hex = (colorInput.value || '#38cfff').toLowerCase();
    var isPreset = PRESETS.indexOf(hex) >= 0;
    presetBtns.forEach(function (b) {
      var on = b.dataset.mode === 'cycle' ? mode === 'cycle'
        : mode === 'solid' && (b.dataset.color || '').toLowerCase() === hex;
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    customSw.setAttribute('aria-pressed', mode === 'solid' && !isPreset ? 'true' : 'false');
    if (mode === 'cycle') {
      picked.innerHTML = 'Đang chọn: <b>7 màu tự động</b> · đổi màu theo nhịp';
    } else {
      picked.innerHTML = 'Đang chọn: <b>1 màu</b> <span class="dot" style="background:' + hex + '"></span><b>' + hex + '</b>';
    }
  }
  presetBtns.forEach(function (b) {
    b.addEventListener('click', function () {
      var mode = b.dataset.mode;
      setMode(mode);
      if (mode === 'solid' && b.dataset.color) colorInput.value = b.dataset.color;
      render();
    });
  });
  colorInput.addEventListener('input', function () { setMode('solid'); render(); });
  document.getElementById('resetAdv').addEventListener('click', function () {
    [['intensity', 0.8], ['opacity', 0.4], ['outline', 1.2]].forEach(function (p) {
      var el = document.getElementById(p[0]);
      if (!el) return;
      el.value = p[1];
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
  });
  render();
})();
