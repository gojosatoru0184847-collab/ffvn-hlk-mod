/* Oracle test: mod_maker_core.js vs patch_folder.py (Python). */
const fs = require('fs'), path = require('path');
const core = require('./mod_maker_core.js');
const SRC = process.argv[2] || '/data/user/0/ai.antigem/files/usr/tmp/web_tool_test/src';
const PY = process.argv[3] || '/data/user/0/ai.antigem/files/usr/tmp/web_tool_test/py_out';
let fails = 0;
function ok(cond, msg) { if (cond) console.log('  OK  ' + msg); else { fails++; console.log('  FAIL ' + msg); } }
function eqBytes(a, b) { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; }

(async () => {
  // LZ4 self round-trip
  const rnd = new Uint8Array(70000); for (let i = 0; i < rnd.length; i++) rnd[i] = (i * 7 + (i >> 3)) & 255;
  const comp = core.lz4Compress(rnd), back = core.lz4Decompress(comp, rnd.length);
  ok(eqBytes(rnd, back), 'LZ4 tự nén/giải nén round-trip (' + rnd.length + ' -> ' + comp.length + ')');

  const names = fs.readdirSync(SRC).filter(f => !f.startsWith('.')).sort();
  const inputs = names.map(n => ({ path: n, read: async () => new Uint8Array(fs.readFileSync(path.join(SRC, n))) }));
  const res = await core.patchFolder(inputs, { mode: 'cycle', intensity: 1, opacity: 1, outlineWidth: 2.5 });
  const byPath = {};
  res.outputs.forEach(o => byPath[o.path] = o.bytes);
  console.log('JS report:', res.report.map(r => r.path.slice(0, 40) + ':' + r.status + (r.solid ? ' solid=' + r.solid : '')).join(' | '));

  for (const n of names) {
    const stock = new Uint8Array(fs.readFileSync(path.join(SRC, n)));
    const js = byPath[n];
    ok(!!js && js.length === stock.length, n.slice(0, 40) + ': giữ đúng kích thước gốc ' + stock.length);
    if (!js) continue;
    const L = core.loadBundle(js);
    const S = core.loadBundle(stock);
    const is17 = core.parseSf17 && (() => { try { core.parseSf17(L.files[0]); return true; } catch (e) { return false; } })();
    const jsSf = is17 ? core.parseSf17(L.files[0]) : core.parseSf22(L.files[0]);
    const stSf = is17 ? core.parseSf17(S.files[0]) : core.parseSf22(S.files[0]);
    ok(jsSf.objects.length === stSf.objects.length, n.slice(0, 40) + ': số object giữ nguyên');
    // untouched objects must match stock
    let changed = 0, bad = 0;
    for (let i = 0; i < jsSf.objects.length; i++) {
      const a = is17 ? core.parseSf17 && (() => { const o = stSf.objects[i]; return S.files[0].subarray(stSf.dataOff + o.start, stSf.dataOff + o.start + o.size); })()
                     : (() => { const o = stSf.objects[i]; const s = Number(o.start), dof = Number(stSf.dataOff); return S.files[0].subarray(dof + s, dof + s + o.size); })();
      const b = is17 ? (() => { const o = jsSf.objects[i]; return L.files[0].subarray(jsSf.dataOff + o.start, jsSf.dataOff + o.start + o.size); })()
                     : (() => { const o = jsSf.objects[i]; const s = Number(o.start), dof = Number(jsSf.dataOff); return L.files[0].subarray(dof + s, dof + s + o.size); })();
      if (eqBytes(a, b)) continue;
      changed++;
      // changed objects must be XRay shaders or materials with the 3 props
      const m = jsSf.objects[i];
      if (m.cid === 48) { if (!eqBytes(b, core.XRAY_OBJ)) bad++; }
      else if (m.cid === 21) {
        try { const mm = is17 ? core.parseMat17(b) : core.parseMat22(b); const cd = Object.fromEntries(mm.colors), fd = Object.fromEntries(mm.floats);
          if (!('_XRayColor' in cd) || !('_OutLineColor' in cd) || !('_OutLineWidth' in fd)) bad++; } catch (e) { bad++; }
      } else bad++;
    }
    ok(bad === 0, n.slice(0, 40) + ': ' + changed + ' object đổi, tất cả hợp lệ (XRay shader / material 3 props)');
    // avatar_46 oracle: must equal Python output exactly
    const pyPath = path.join(PY, n);
    if (n.startsWith('optionalab_avatar_') && fs.existsSync(pyPath)) {
      const py = new Uint8Array(fs.readFileSync(pyPath));
      const P = core.loadBundle(py);
      ok(eqBytes(L.files[0], P.files[0]), n.slice(0, 40) + ': SerializedFile GIỐNG HỆT bản Python');
    }
    if (n.startsWith('optionalavatarres_commonab')) {
      const xr = jsSf.objects.filter((o, i) => { const b = L.files[0].subarray(Number(o.start) + Number(jsSf.dataOff), Number(o.start) + Number(jsSf.dataOff) + o.size); return o.cid === 48 && eqBytes(b, core.XRAY_OBJ); });
      ok(xr.length === 25, n.slice(0, 40) + ': 25 shader object là XRay (thực tế ' + xr.length + ')');
    }
  }
  console.log(fails ? '\nFAILED: ' + fails : '\nALL TESTS PASSED');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
