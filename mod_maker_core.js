/* HLK Mod Maker core - FFVN 1.131.3 (XRay 7 mau). Browser + Node. */
(function (root) {
'use strict';
var TD = new TextDecoder('utf-8'), TE = new TextEncoder();
function utf8(b) { return TD.decode(b); }
function dv(u8) { return new DataView(u8.buffer, u8.byteOffset, u8.byteLength); }
function align(p, n) { return (p + n - 1) & ~(n - 1); }
function concat(list) { var n = 0, i; for (i = 0; i < list.length; i++) n += list[i].length; var r = new Uint8Array(n), o = 0; for (i = 0; i < list.length; i++) { r.set(list[i], o); o += list[i].length; } return r; }
function Cur(d, p) { this.d = d; this.p = p || 0; }
Cur.prototype = {
  u8: function () { return this.d[this.p++]; },
  i8: function () { return dv(this.d).getInt8(this.p++); },
  u16: function () { var v = dv(this.d).getUint16(this.p, true); this.p += 2; return v; },
  i16: function () { var v = dv(this.d).getInt16(this.p, true); this.p += 2; return v; },
  u32: function () { var v = dv(this.d).getUint32(this.p, true); this.p += 4; return v; },
  i32: function () { var v = dv(this.d).getInt32(this.p, true); this.p += 4; return v; },
  i64: function () { var v = dv(this.d).getBigInt64(this.p, true); this.p += 8; return v; },
  f32: function () { var v = dv(this.d).getFloat32(this.p, true); this.p += 4; return v; },
  raw: function (n) { var v = this.d.subarray(this.p, this.p + n); this.p += n; return v; },
  cstr: function () { var e = this.d.indexOf(0, this.p); var s = utf8(this.d.subarray(this.p, e)); this.p = e + 1; return s; },
  align: function (n) { this.p = align(this.p, n); }
};
function Out() { this.a = []; this.n = 0; }
Out.prototype = {
  push: function (u8) { this.a.push(u8); this.n += u8.length; },
  u8: function (v) { this.push(Uint8Array.of(v & 255)); },
  u16be: function (v) { var b = new Uint8Array(2); dv(b).setUint16(0, v, false); this.push(b); },
  i32: function (v) { var b = new Uint8Array(4); dv(b).setInt32(0, v, true); this.push(b); },
  i32be: function (v) { var b = new Uint8Array(4); dv(b).setInt32(0, v, false); this.push(b); },
  u32be: function (v) { var b = new Uint8Array(4); dv(b).setUint32(0, v, false); this.push(b); },
  i64: function (v) { var b = new Uint8Array(8); dv(b).setBigInt64(0, BigInt(v), true); this.push(b); },
  i64be: function (v) { var b = new Uint8Array(8); dv(b).setBigInt64(0, BigInt(v), false); this.push(b); },
  f32: function (v) { var b = new Uint8Array(4); dv(b).setFloat32(0, v, true); this.push(b); },
  str: function (s) { var b = TE.encode(s); this.i32(b.length); this.push(b); },
  astr: function (s) { this.str(s); while (this.n % 4) this.u8(0); },
  align: function (n) { while (this.n % n) this.u8(0); },
  bytes: function () { var r = new Uint8Array(this.n), o = 0; for (var i = 0; i < this.a.length; i++) { r.set(this.a[i], o); o += this.a[i].length; } return r; }
};
/* ---------------- LZ4 ---------------- */
function lz4Decompress(src, expected) {
  var dst = new Uint8Array(expected), s = 0, d = 0, n = src.length;
  while (s < n) {
    var token = src[s++], lit = token >> 4, b;
    if (lit === 15) { do { b = src[s++]; lit += b; } while (b === 255); }
    if (s + lit > n) throw new Error('lz4 literal overrun');
    dst.set(src.subarray(s, s + lit), d); s += lit; d += lit;
    if (s >= n) break;
    var off = src[s] | (src[s + 1] << 8); s += 2;
    var ml = token & 15;
    if (ml === 15) { do { b = src[s++]; ml += b; } while (b === 255); }
    ml += 4;
    if (off === 0 || off > d) throw new Error('lz4 bad offset');
    var p = d - off;
    for (var i = 0; i < ml; i++) dst[d++] = dst[p++];
  }
  if (d !== expected) throw new Error('lz4 size mismatch: got ' + d + ' expected ' + expected);
  return dst;
}
function lz4Compress(src) {
  var n = src.length;
  if (n === 0) return Uint8Array.of(0);
  var cap = n + (n >>> 8) + 64, dst = new Uint8Array(cap), d = 0;
  var HB = 16, HSIZE = 1 << HB;
  var head = new Int32Array(HSIZE).fill(-1), prev = new Int32Array(n).fill(-1);
  function rd32(p) { return (src[p]) | (src[p + 1] << 8) | (src[p + 2] << 16) | (src[p + 3] << 24); }
  function hash(v) { return ((v * 2654435761) >>> 0) >>> (32 - HB); }
  var anchor = 0, i = 0, mflimit = n - 12;
  function searchMatch(pos) {
    var h = hash(rd32(pos)), ref = head[h], best = -1, bestLen = 0, depth = 0;
    while (ref >= 0 && pos - ref < 65536 && depth < 64) {
      if (src[ref + bestLen] === src[pos + bestLen] && rd32(ref) === rd32(pos)) {
        var len = 4;
        while (pos + len < n - 5 && src[pos + len] === src[ref + len]) len++;
        if (len > bestLen) { bestLen = len; best = ref; if (len >= 4096) break; }
      }
      ref = prev[ref]; depth++;
    }
    return bestLen >= 4 ? [best, bestLen] : null;
  }
  function insert(pos) { var h = hash(rd32(pos)); prev[pos] = head[h]; head[h] = pos; }
  while (i < mflimit) {
    var m = searchMatch(i); insert(i);
    if (m) {
      var m2 = (i + 1 < mflimit) ? searchMatch(i + 1) : null;
      if (m2 && m2[1] > m[1] + 1) { i++; continue; }
      var len = m[1], ref = m[0];
      var lit = i - anchor, tp = d++, t = (lit >= 15 ? 15 : lit) << 4, ml = len - 4;
      t |= (ml >= 15 ? 15 : ml); dst[tp] = t;
      if (lit >= 15) { var r = lit - 15; while (r >= 255) { dst[d++] = 255; r -= 255; } dst[d++] = r; }
      for (var q = anchor; q < i; q++) dst[d++] = src[q];
      dst[d++] = (i - ref) & 255; dst[d++] = ((i - ref) >> 8) & 255;
      if (ml >= 15) { var r2 = ml - 15; while (r2 >= 255) { dst[d++] = 255; r2 -= 255; } dst[d++] = r2; }
      for (var pp = i + 1; pp < i + len && pp < n; pp++) insert(pp);
      i += len; anchor = i;
    } else i++;
  }
  var lit2 = n - anchor, tp2 = d++, t2 = (lit2 >= 15 ? 15 : lit2) << 4;
  dst[tp2] = t2;
  if (lit2 >= 15) { var r3 = lit2 - 15; while (r3 >= 255) { dst[d++] = 255; r3 -= 255; } dst[d++] = r3; }
  for (var j = anchor; j < n; j++) dst[d++] = src[j];
  return dst.subarray(0, d);
}

/* ---------------- UnityFS ---------------- */
function loadBundle(b) {
  if (!(b instanceof Uint8Array)) throw new Error('bundle bytes required');
  if (utf8(b.subarray(0, 7)) !== 'UnityFS') throw new Error('not UnityFS');
  var v = dv(b), o = 8;
  var ver = v.getUint32(o, false); o += 4;
  var e = b.indexOf(0, o), uv = utf8(b.subarray(o, e)); o = e + 1;
  e = b.indexOf(0, o); var ur = utf8(b.subarray(o, e)); o = e + 1;
  var size = v.getBigInt64(o, false); o += 8;
  var cbi = v.getUint32(o, false), ubi = v.getUint32(o + 4, false), flags = v.getUint32(o + 8, false); o += 12;
  var hdr_end = o;
  if (ver >= 7) o = align(o, 16);
  var bi_pos = (flags & 0x80) ? b.length - cbi : o;
  var raw = b.subarray(bi_pos, bi_pos + cbi);
  var comp = flags & 0x3f, bi;
  if (comp === 0) bi = raw;
  else if (comp === 2 || comp === 3) bi = lz4Decompress(raw, ubi);
  else throw new Error('unsupported blocksInfo compression ' + comp);
  if (bi.length !== ubi) throw new Error('blocksInfo size mismatch');
  var biv = dv(bi), q = 16;
  var nb = biv.getInt32(q, false); q += 4;
  var blocks = [];
  for (var i = 0; i < nb; i++) { blocks.push([biv.getUint32(q, false), biv.getUint32(q + 4, false), biv.getUint16(q + 8, false)]); q += 10; }
  var nn = biv.getInt32(q, false); q += 4;
  var nodes = [];
  for (i = 0; i < nn; i++) {
    var off = biv.getBigInt64(q, false), sz = biv.getBigInt64(q + 8, false), fl = biv.getUint32(q + 16, false); q += 20;
    e = bi.indexOf(0, q); var path = utf8(bi.subarray(q, e)); q = e + 1;
    nodes.push([off, sz, fl, path]);
  }
  var p = bi_pos + cbi;
  if (flags & 0x200) p = align(p, 16);
  var data_start = p, total = 0;
  for (i = 0; i < blocks.length; i++) total += blocks[i][0];
  var stream = new Uint8Array(total), so = 0;
  for (i = 0; i < blocks.length; i++) {
    var us = blocks[i][0], cs = blocks[i][1], fl2 = blocks[i][2];
    var rawb = b.subarray(p, p + cs); p += cs;
    var ct = fl2 & 0x3f, dec;
    if (ct === 0) dec = rawb;
    else if (ct === 2 || ct === 3) dec = lz4Decompress(rawb, us);
    else throw new Error('unsupported block compression ' + ct);
    if (dec.length !== us) throw new Error('block size mismatch');
    stream.set(dec, so); so += us;
  }
  var files = [];
  for (i = 0; i < nodes.length; i++) {
    var st = Number(nodes[i][0]), ln = Number(nodes[i][1]);
    files.push(stream.subarray(st, st + ln));
  }
  return { files: files, info: { ver: ver, uv: uv, ur: ur, size: size, cbi: cbi, ubi: ubi, flags: flags, hdr_end: hdr_end, bi_pos: bi_pos, bi_hash: bi.subarray(0, 16), blocks: blocks, nodes: nodes, data_start: data_start, data_end: p, raw: b } };
}
function rebuildBundle(info, files, opts) {
  opts = opts || {};
  var chunk = opts.chunk || 131072, allowRaw = opts.allowRaw !== false, target = opts.targetSize, i;
  var outNodes = [], streamLen = 0;
  for (i = 0; i < files.length; i++) { outNodes.push([BigInt(streamLen), BigInt(files[i].length), info.nodes[i][2], info.nodes[i][3]]); streamLen += files[i].length; }
  var data = concat(files), blocks = [], comps = [];
  for (var pos = 0; pos < data.length; pos += chunk) {
    var part = data.subarray(pos, pos + chunk), comp = lz4Compress(part);
    if (allowRaw && comp.length >= part.length) { blocks.push([part.length, part.length, 0]); comps.push(part); }
    else { blocks.push([part.length, comp.length, 3]); comps.push(comp); }
  }
  var bi = new Out();
  bi.push(info.bi_hash);
  bi.i32be(blocks.length);
  for (i = 0; i < blocks.length; i++) { bi.u32be(blocks[i][0]); bi.u32be(blocks[i][1]); bi.u16be(blocks[i][2]); }
  bi.i32be(outNodes.length);
  for (i = 0; i < outNodes.length; i++) { bi.i64be(outNodes[i][0]); bi.i64be(outNodes[i][1]); bi.u32be(outNodes[i][2]); bi.push(TE.encode(outNodes[i][3])); bi.u8(0); }
  var biBytes = bi.bytes(), biType = info.flags & 0x3f, cbiData;
  if (biType === 2 || biType === 3) cbiData = lz4Compress(biBytes);
  else if (biType === 0) cbiData = biBytes;
  else throw new Error('unsupported blocksInfo compression ' + biType);
  var out = new Out();
  out.push(info.raw.subarray(0, info.hdr_end));
  if (info.ver >= 7) out.align(16);
  out.push(cbiData);
  if (info.flags & 0x200) out.align(16);
  for (i = 0; i < comps.length; i++) out.push(comps[i]);
  var logical = out.n, bytes = out.bytes(), bv = dv(bytes);
  bv.setBigInt64(30, BigInt(logical), false);
  bv.setUint32(38, cbiData.length, false);
  bv.setUint32(42, biBytes.length, false);
  bv.setUint32(46, info.flags, false);
  if (target != null) {
    if (logical > target) throw new Error('bundle larger than target: ' + logical + ' > ' + target);
    var padded = new Uint8Array(target); padded.set(bytes); bytes = padded;
  }
  return bytes;
}
/* ---------------- SerializedFile v17 ---------------- */
function isSf17(d) { return d.length >= 20 && dv(d).getUint32(8, false) === 17 && d[16] === 0; }
function isSf22(d) { return d.length >= 60 && utf8(d.subarray(48, 59)) === '2018.4.12f1'; }
function parseSf17(d) {
  var v = dv(d);
  var metaSize = v.getUint32(0, false), fileSize = v.getUint32(4, false), ver = v.getUint32(8, false), dataOff = v.getUint32(12, false);
  if (ver !== 17) throw new Error('SF version ' + ver);
  if (d[16] !== 0) throw new Error('big-endian SF17');
  var c = new Cur(d, 20), uv = c.cstr();
  var plat = c.i32(), ett = c.u8(), tc = c.i32(), types = [], t;
  for (t = 0; t < tc; t++) {
    var cid = c.i32(); c.u8(); c.i16();
    if (cid === 114) c.raw(16);
    c.raw(16);
    if (ett) { var nn = c.i32(), ns = c.i32(); c.p += nn * 24 + ns; }
    types.push({ cid: cid });
  }
  var oc = c.i32(), objs = [];
  for (t = 0; t < oc; t++) {
    c.align(4);
    var entry_pos = c.p;
    var pid = c.i64(), bs = c.u32(), bsz = c.u32(), tid = c.i32();
    objs.push({ pathID: pid, start: bs, size: bsz, typeID: tid, entry_pos: entry_pos, cid: types[tid].cid });
  }
  var sc = c.i32();
  for (t = 0; t < sc; t++) { c.i32(); c.align(4); c.i64(); }
  var ec = c.i32(), externals = [];
  for (t = 0; t < ec; t++) {
    var temp = c.cstr(); c.raw(16); var etype = c.i32(); var path = c.cstr();
    externals.push({ temp: temp, etype: etype, path: path });
  }
  c.cstr();
  return { metaSize: metaSize, fileSize: fileSize, dataOff: dataOff, uv: uv, plat: plat, types: types, objects: objs, externals: externals, ett: ett };
}
function sf17Obj(d, sf, i) { var o = sf.objects[i]; return d.subarray(sf.dataOff + o.start, sf.dataOff + o.start + o.size); }
function rebuildSf17(d, sf, replaced) {
  var dataOff = sf.dataOff, n = sf.objects.length;
  var meta = d.slice(20, 20 + sf.metaSize), mv = dv(meta);
  var order = []; for (var i = 0; i < n; i++) order.push(i);
  order.sort(function (a, b) { return sf.objects[a].start - sf.objects[b].start; });
  var out = new Out();
  for (var k = 0; k < n; k++) {
    i = order[k]; var o = sf.objects[i];
    out.align(8);
    var start = out.n, ob = replaced[i] || d.subarray(dataOff + o.start, dataOff + o.start + o.size);
    out.push(ob);
    var ep = o.entry_pos - 20;
    mv.setUint32(ep + 8, start, true);
    mv.setUint32(ep + 12, ob.length, true);
  }
  var newDataOff = align(20 + meta.length, 16);
  var hdr = d.slice(0, 20), hv = dv(hdr);
  hv.setUint32(0, meta.length, false);
  hv.setUint32(4, newDataOff + out.n, false);
  hv.setUint32(12, newDataOff, false);
  var res = new Uint8Array(newDataOff + out.n);
  res.set(hdr, 0); res.set(meta, 20); res.set(out.bytes(), newDataOff);
  return res;
}
/* ---------------- SerializedFile v22 ---------------- */
function parseSf22(d) {
  if (!isSf22(d)) throw new Error('unsupported SF (not 2018.4.12f1)');
  var v = dv(d);
  var metaSize = v.getBigUint64(16, false), fileSize = v.getBigUint64(24, false), dataOff = v.getBigUint64(32, false);
  var c = new Cur(d, 48), uv = c.cstr();
  var plat = c.i32(), ett = c.u8(), tc = c.i32(), types = [], t;
  for (t = 0; t < tc; t++) {
    var cid = c.i32(); c.u8(); c.i16();
    if (cid === 114) c.raw(16);
    c.raw(16);
    var nodeCount = c.i32(), strSize = c.i32();
    c.p += nodeCount * 32 + strSize + 4;
    types.push({ cid: cid });
  }
  var oc = c.i32(); c.align(4);
  var objs = [];
  for (t = 0; t < oc; t++) {
    var pid = c.i64(), bs = c.i64(), bsz = c.i32(), tid = c.i32();
    objs.push({ pathID: pid, start: bs, size: bsz, typeID: tid, cid: types[tid].cid });
  }
  return { metaSize: metaSize, fileSize: fileSize, dataOff: dataOff, uv: uv, plat: plat, types: types, objects: objs, objtable_end: c.p };
}
function parseExt22(d, sf) {
  var c = new Cur(d, sf.objtable_end), t;
  var sc = c.i32();
  for (t = 0; t < sc; t++) { c.i32(); c.align(4); c.i64(); }
  var ec = c.i32(), ex = [];
  for (t = 0; t < ec; t++) {
    var temp = c.cstr(); c.raw(16); var et = c.i32(); var path = c.cstr();
    ex.push({ temp: temp, etype: et, path: path });
  }
  return ex;
}
function objBytesOf(d, sf, i) { var o = sf.objects[i]; var st = Number(o.start), dof = Number(sf.dataOff); return d.subarray(dof + st, dof + st + o.size); }
function rebuildSer22(d, sf, replaced) {
  var dataOff = Number(sf.dataOff), meta = d.slice(0, dataOff), mv = dv(meta);
  var n = sf.objects.length, tableStart = sf.objtable_end - n * 24;
  var order = []; for (var i = 0; i < n; i++) order.push(i);
  order.sort(function (a, b) { return Number(sf.objects[a].start - sf.objects[b].start); });
  var out = new Out();
  for (var k = 0; k < n; k++) {
    i = order[k]; var o = sf.objects[i];
    out.align(4);
    var start = out.n, ob = replaced[i] || d.subarray(dataOff + Number(o.start), dataOff + Number(o.start) + o.size);
    out.push(ob);
    var ep = tableStart + i * 24;
    mv.setBigInt64(ep + 8, BigInt(start), true);
    mv.setInt32(ep + 16, ob.length, true);
  }
  var newLen = dataOff + out.n;
  mv.setBigInt64(24, BigInt(newLen), false);
  var res = new Uint8Array(newLen); res.set(meta, 0); res.set(out.bytes(), dataOff);
  return res;
}
/* ---------------- Material ---------------- */
function astrAl(c) { var n = c.i32(); var s = utf8(c.raw(n)); c.align(4); return s; }
function parseMat17(bb) {
  var c = new Cur(bb), m = {};
  m.name = astrAl(c);
  m.shader = [c.i32(), c.i64()];
  m.keywords = astrAl(c);
  m.lightmapFlags = c.u32();
  m.enableInstancing = !!c.u8(); m.doubleSidedGI = !!c.u8(); c.align(4);
  m.customRenderQueue = c.i32();
  m.stringTagMap = []; for (var i = 0, n = c.i32(); i < n; i++) m.stringTagMap.push([astrAl(c), astrAl(c)]);
  m.disabledPasses = []; for (i = 0, n = c.i32(); i < n; i++) m.disabledPasses.push(astrAl(c));
  function texenv() { return { tex: [c.i32(), c.i64()], scale: [c.f32(), c.f32()], offset: [c.f32(), c.f32()] }; }
  m.texEnvs = []; for (i = 0, n = c.i32(); i < n; i++) m.texEnvs.push([astrAl(c), texenv()]);
  m.floats = []; for (i = 0, n = c.i32(); i < n; i++) m.floats.push([astrAl(c), c.f32()]);
  m.colors = []; for (i = 0, n = c.i32(); i < n; i++) m.colors.push([astrAl(c), [c.f32(), c.f32(), c.f32(), c.f32()]]);
  if (c.p !== bb.length) throw new Error('mat17 trailing ' + c.p + '/' + bb.length);
  return m;
}
function matBytes17(m) {
  var out = new Out();
  function texenv(v) { out.i32(v.tex[0]); out.i64(v.tex[1]); out.f32(v.scale[0]); out.f32(v.scale[1]); out.f32(v.offset[0]); out.f32(v.offset[1]); }
  out.astr(m.name); out.i32(m.shader[0]); out.i64(m.shader[1]); out.astr(m.keywords);
  out.i32(m.lightmapFlags);
  out.u8(m.enableInstancing ? 1 : 0); out.u8(m.doubleSidedGI ? 1 : 0); out.align(4);
  out.i32(m.customRenderQueue);
  out.i32(m.stringTagMap.length); m.stringTagMap.forEach(function (kv) { out.astr(kv[0]); out.astr(kv[1]); });
  out.i32(m.disabledPasses.length); m.disabledPasses.forEach(function (x) { out.astr(x); });
  out.i32(m.texEnvs.length); m.texEnvs.forEach(function (kv) { out.astr(kv[0]); texenv(kv[1]); });
  out.i32(m.floats.length); m.floats.forEach(function (kv) { out.astr(kv[0]); out.f32(kv[1]); });
  out.i32(m.colors.length); m.colors.forEach(function (kv) { out.astr(kv[0]); out.f32(kv[1][0]); out.f32(kv[1][1]); out.f32(kv[1][2]); out.f32(kv[1][3]); });
  return out.bytes();
}
function strarr22(c) { var a = []; for (var i = 0, n = c.i32(); i < n; i++) a.push(astrAl(c)); return a; }
function parseMat22(bb) {
  var c = new Cur(bb), m = {};
  m.name = astrAl(c);
  m.shader = [c.i32(), c.i64()];
  m.validKeywords = strarr22(c);
  m.invalidKeywords = strarr22(c);
  m.lightmapFlags = c.u32();
  m.enableInstancing = !!c.u8(); m.doubleSidedGI = !!c.u8(); c.align(4);
  m.customRenderQueue = c.i32();
  m.stringTagMap = []; for (var i = 0, n = c.i32(); i < n; i++) m.stringTagMap.push([astrAl(c), astrAl(c)]);
  m.disabledPasses = strarr22(c);
  function texenv() { return { tex: [c.i32(), c.i64()], scale: [c.f32(), c.f32()], offset: [c.f32(), c.f32()] }; }
  m.texEnvs = []; for (i = 0, n = c.i32(); i < n; i++) m.texEnvs.push([astrAl(c), texenv()]);
  m.ints = []; for (i = 0, n = c.i32(); i < n; i++) m.ints.push([astrAl(c), c.i32()]);
  m.floats = []; for (i = 0, n = c.i32(); i < n; i++) m.floats.push([astrAl(c), c.f32()]);
  m.colors = []; for (i = 0, n = c.i32(); i < n; i++) m.colors.push([astrAl(c), [c.f32(), c.f32(), c.f32(), c.f32()]]);
  m.stacks = []; for (i = 0, n = c.i32(); i < n; i++) m.stacks.push([astrAl(c), astrAl(c)]);
  if (c.p !== bb.length) throw new Error('mat22 trailing ' + c.p + '/' + bb.length);
  return m;
}
function matBytes22(m) {
  var out = new Out();
  function strarr(a) { out.i32(a.length); a.forEach(function (x) { out.astr(x); }); }
  function texenv(v) { out.i32(v.tex[0]); out.i64(v.tex[1]); out.f32(v.scale[0]); out.f32(v.scale[1]); out.f32(v.offset[0]); out.f32(v.offset[1]); }
  out.astr(m.name); out.i32(m.shader[0]); out.i64(m.shader[1]);
  strarr(m.validKeywords); strarr(m.invalidKeywords);
  out.i32(m.lightmapFlags);
  out.u8(m.enableInstancing ? 1 : 0); out.u8(m.doubleSidedGI ? 1 : 0); out.align(4);
  out.i32(m.customRenderQueue);
  out.i32(m.stringTagMap.length); m.stringTagMap.forEach(function (kv) { out.astr(kv[0]); out.astr(kv[1]); });
  strarr(m.disabledPasses);
  out.i32(m.texEnvs.length); m.texEnvs.forEach(function (kv) { out.astr(kv[0]); texenv(kv[1]); });
  out.i32(m.ints.length); m.ints.forEach(function (kv) { out.astr(kv[0]); out.i32(kv[1]); });
  out.i32(m.floats.length); m.floats.forEach(function (kv) { out.astr(kv[0]); out.f32(kv[1]); });
  out.i32(m.colors.length); m.colors.forEach(function (kv) { out.astr(kv[0]); out.f32(kv[1][0]); out.f32(kv[1][1]); out.f32(kv[1][2]); out.f32(kv[1][3]); });
  out.i32(m.stacks.length); m.stacks.forEach(function (kv) { out.astr(kv[0]); out.astr(kv[1]); });
  return out.bytes();
}
function shaderName(bb) { var c = new Cur(bb); return astrAl(c); }
/* ---------------- domain data ---------------- */
var XRAY_OBJ = Uint8Array.from(atob('CQAAAFZpZXRNYWdpYwAAAAQAAAAIAAAAX01haW5UZXgHAAAAVGV4dHVyZQAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABQAAAHdoaXRlAAAAAgAAAAoAAABfWFJheUNvbG9yAAALAAAAWC1SYXkgQ29sb3IAAAAAAAAAAAAAAAAAAAAAAAAAgD8AAIA/AACAPwAAAAABAAAADQAAAF9PdXRMaW5lV2lkdGgAAAANAAAAT3V0bGluZSBXaWR0aAAAAAAAAAACAAAAAAAAAAAAQEAAAAAAAAAAAAAAAAAAAAAAAQAAAA0AAABfT3V0TGluZUNvbG9yAAAADQAAAE91dGxpbmUgQ29sb3IAAAAAAAAAAAAAAAAAAAAAAIA/AACAPwAAAAAAAIA/AAAAAAEAAAABAAAAAgAAAAEAAAAvBi00GdjMFRijrSynnLzmAQAAAAUAAAAAAAAAAAAAAAAAAAAAAKBACQAAADxub25pbml0PgAAAAAAIEEJAAAAPG5vbmluaXQ+AAAAAACgQAkAAAA8bm9uaW5pdD4AAAAAACBBCQAAADxub25pbml0PgAAAAAAAAAJAAAAPG5vbmluaXQ+AAAAAAAAAAkAAAA8bm9uaW5pdD4AAAAAAHBBCQAAADxub25pbml0PgAAAAAAgD8JAAAAPG5vbmluaXQ+AAAAAAAAAAkAAAA8bm9uaW5pdD4AAAAAAIA/CQAAADxub25pbml0PgAAAAAAAAAJAAAAPG5vbmluaXQ+AAAAAAAAAAkAAAA8bm9uaW5pdD4AAAAAAAAACQAAADxub25pbml0PgAAAAAAcEEJAAAAPG5vbmluaXQ+AAAAAACAPwkAAAA8bm9uaW5pdD4AAAAAAAAACQAAADxub25pbml0PgAAAAAAgD8JAAAAPG5vbmluaXQ+AAAAAAAAAAkAAAA8bm9uaW5pdD4AAAAAAAAACQAAADxub25pbml0PgAAAAAAAAAJAAAAPG5vbmluaXQ+AAAAAABwQQkAAAA8bm9uaW5pdD4AAAAAAIA/CQAAADxub25pbml0PgAAAAAAAAAJAAAAPG5vbmluaXQ+AAAAAACAPwkAAAA8bm9uaW5pdD4AAAAAAAAACQAAADxub25pbml0PgAAAAAAAAAJAAAAPG5vbmluaXQ+AAAAAAAAAAkAAAA8bm9uaW5pdD4AAAAAAHBBCQAAADxub25pbml0PgAAAAAAgD8JAAAAPG5vbmluaXQ+AAAAAAAAAAkAAAA8bm9uaW5pdD4AAAAAAIA/CQAAADxub25pbml0PgAAAAAAAAAJAAAAPG5vbmluaXQ+AAAAAAAAAAkAAAA8bm9uaW5pdD4AAAAAAAAACQAAADxub25pbml0PgAAAAAAcEEJAAAAPG5vbmluaXQ+AAAAAACAPwkAAAA8bm9uaW5pdD4AAAAAAAAACQAAADxub25pbml0PgAAAAAAgD8JAAAAPG5vbmluaXQ+AAAAAAAAAAkAAAA8bm9uaW5pdD4AAAAAAAAACQAAADxub25pbml0PgAAAAAAAAAJAAAAPG5vbmluaXQ+AAAAAABwQQkAAAA8bm9uaW5pdD4AAAAAAIA/CQAAADxub25pbml0PgAAAAAAAAAJAAAAPG5vbmluaXQ+AAAAAACAPwkAAAA8bm9uaW5pdD4AAAAAAAAACQAAADxub25pbml0PgAAAAAAAAAJAAAAPG5vbmluaXQ+AAAAAAAAAAkAAAA8bm9uaW5pdD4AAAAAAHBBCQAAADxub25pbml0PgAAAAAAgD8JAAAAPG5vbmluaXQ+AAAAAAAAAAkAAAA8bm9uaW5pdD4AAAAAAIA/CQAAADxub25pbml0PgAAAAAAAAAJAAAAPG5vbmluaXQ+AAAAAAAAAAkAAAA8bm9uaW5pdD4AAAAAAAAACQAAADxub25pbml0PgAAAAAAcEEJAAAAPG5vbmluaXQ+AAAAAAAAAAAAgD8JAAAAPG5vbmluaXQ+AAAAAAAAAAkAAAA8bm9uaW5pdD4AAAAAAAAACQAAADxub25pbml0PgAAAAAAAEAJAAAAPG5vbmluaXQ+AAAAAAAAAAkAAAA8bm9uaW5pdD4AAAAAAAAACQAAADxub25pbml0PgAAAAAAAAAJAAAAPG5vbmluaXQ+AAAAAAAAAAkAAAA8bm9uaW5pdD4AAAAAAAAACQAAADxub25pbml0PgAAAAAAAAAJAAAAPG5vbmluaXQ+AAAAAAAAAAkAAAA8bm9uaW5pdD4AAAAAAABBCQAAADxub25pbml0PgAAAAAAAAAJAAAAPG5vbmluaXQ+AAAAAAAAAAkAAAA8bm9uaW5pdD4AAAAAAAAACQAAADxub25pbml0PgAAAAAAAEEJAAAAPG5vbmluaXQ+AAAAAAAAAAkAAAA8bm9uaW5pdD4AAAAAAAAACQAAADxub25pbml0PgAAAAAAAAAJAAAAPG5vbmluaXQ+AAAAAAAAQQkAAAA8bm9uaW5pdD4AAAAAAH9DCQAAADxub25pbml0PgAAAAAAf0MJAAAAPG5vbmluaXQ+AAAAAAAAAAkAAAA8bm9uaW5pdD4AAAAAAAAADgAAAHVuaXR5X0ZvZ1N0YXJ0AAAAAAAADAAAAHVuaXR5X0ZvZ0VuZAAAAAAQAAAAdW5pdHlfRm9nRGVuc2l0eQAAAAAJAAAAPG5vbmluaXQ+AAAAAAAAAAkAAAA8bm9uaW5pdD4AAAAAAAAACQAAADxub25pbml0PgAAAAAAAAAJAAAAPG5vbmluaXQ+AAAADgAAAHVuaXR5X0ZvZ0NvbG9yAAD/////5W4AAAEAAAAFAAAAUVVFVUUAAAALAAAAVHJhbnNwYXJlbnQAAAAAAAAAAAAGAAAAAAAAAAQAAAACAAAAAQAAAAAAAAAhAAAAAAAAAAUAAAACAAAAAQAAAAQAAAAhAAAAAAAAAAUAAAACAAAAAQAAAAAAAAAhAAAAAAAAAAUAAAACAAAAAQAAAAQAAAAhAAAAAAAAAAUAAAACAAAAAQAAAAAAAAAhAAAAAAAAAAUAAAACAAAAAQAAAAQAAAAhAAAAAAAAAAUAAAAAAAAABAAAAAIAAAAAAAAAAAAAAAIAAAAAAAAAAAAAAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAUAAAAAAAEAAgADAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAUAAAAAAAEAAgADAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAWMJP74fh1hs2zoEuOHw+LAQAAAAUAAAAAAAAAAAAAAAAAAAAAAKBACQAAADxub25pbml0PgAAAAAAIEEJAAAAPG5vbmluaXQ+AAAAAACgQAkAAAA8bm9uaW5pdD4AAAAAACBBCQAAADxub25pbml0PgAAAAAAAAAJAAAAPG5vbmluaXQ+AAAAAAAAAAkAAAA8bm9uaW5pdD4AAAAAAHBBCQAAADxub25pbml0PgAAAAAAgD8JAAAAPG5vbmluaXQ+AAAAAAAAAAkAAAA8bm9uaW5pdD4AAAAAAIA/CQAAADxub25pbml0PgAAAAAAAAAJAAAAPG5vbmluaXQ+AAAAAAAAAAkAAAA8bm9uaW5pdD4AAAAAAAAACQAAADxub25pbml0PgAAAAAAcEEJAAAAPG5vbmluaXQ+AAAAAACAPwkAAAA8bm9uaW5pdD4AAAAAAAAACQAAADxub25pbml0PgAAAAAAgD8JAAAAPG5vbmluaXQ+AAAAAAAAAAkAAAA8bm9uaW5pdD4AAAAAAAAACQAAADxub25pbml0PgAAAAAAAAAJAAAAPG5vbmluaXQ+AAAAAABwQQkAAAA8bm9uaW5pdD4AAAAAAIA/CQAAADxub25pbml0PgAAAAAAAAAJAAAAPG5vbmluaXQ+AAAAAACAPwkAAAA8bm9uaW5pdD4AAAAAAAAACQAAADxub25pbml0PgAAAAAAAAAJAAAAPG5vbmluaXQ+AAAAAAAAAAkAAAA8bm9uaW5pdD4AAAAAAHBBCQAAADxub25pbml0PgAAAAAAgD8JAAAAPG5vbmluaXQ+AAAAAAAAAAkAAAA8bm9uaW5pdD4AAAAAAIA/CQAAADxub25pbml0PgAAAAAAAAAJAAAAPG5vbmluaXQ+AAAAAAAAAAkAAAA8bm9uaW5pdD4AAAAAAAAACQAAADxub25pbml0PgAAAAAAcEEJAAAAPG5vbmluaXQ+AAAAAACAPwkAAAA8bm9uaW5pdD4AAAAAAAAACQAAADxub25pbml0PgAAAAAAgD8JAAAAPG5vbmluaXQ+AAAAAAAAAAkAAAA8bm9uaW5pdD4AAAAAAAAACQAAADxub25pbml0PgAAAAAAAAAJAAAAPG5vbmluaXQ+AAAAAABwQQkAAAA8bm9uaW5pdD4AAAAAAIA/CQAAADxub25pbml0PgAAAAAAAAAJAAAAPG5vbmluaXQ+AAAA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'), function (ch) { return ch.charCodeAt(0); });
var MAIN_XRAY_PIDS = ["-9100795982958301886", "-7919289929048511156", "-7706366410487681155", "-7339408303987581151", "-7106736734728441084", "-7004811514525122860", "-6752853195891321129", "-6459306806531658896", "-5920383567553540455", "-5218768421193374683", "-5168853197254188432", "-4913963027189738187", "-4682061540934771623", "-4276782135174193143", "-3333330928057165289", "-2647287901542129866", "-2402914596233482413", "-2201932135457296856", "-2030389712589308136", "-1448973888806096987", "-1019189972885584108", "-934991696120657538", "-723329848025175956", "-285044295343334755", "25192581745665058", "620121191737748205", "839317541599106419", "1012005951022822578", "1211870851384695552", "2544576509462487716", "3008973465495415106", "3188242941404455618", "3586539510690888244", "4103501002781238896", "4498569630278472289", "4523168878531498088", "5002262239714730122", "5074095012765464246", "6024171594064492898", "6276975003217442154", "6298710103464477480", "6304401076706122608", "7059652379905184230", "7632719723457429223", "8156564312501016934", "8771220642493824362", "8822911357643875964"].map(function (x) { return BigInt(x); });
var COMMON_XRAY_PIDS = ["-7706366410487681155", "-7339408303987581151", "-6752853195891321129", "-5168853197254188432", "-4682061540934771623", "-3333330928057165289", "-2201932135457296856", "-723329848025175956", "839317541599106419", "1012005951022822578", "3188242941404455618", "3586539510690888244", "6276975003217442154", "8156564312501016934"].map(function (x) { return BigInt(x); });
var SHADER_NAMES = {"-9100795982958301886": "BRMobile/Special/XRay", "-9035108902830936174": "BRMobile/CutOff", "-9026910701870900618": "BRMobile/ArtVFX/Effect_Dissolve_Ice", "-9007693228912274671": "BRMobile/ArtVFX/UIFX/VFX_Advanced", "-8997106950628589213": "BRMobile/Fur", "-8628838832141034920": "BRMobile/ArtUnifromLight/Reflection_BlinnPhong", "-8478029966577821520": "BRMobile/ArtVFX/Hologram", "-8300143392923685275": "BRMobile/ArtVFX/Effect_Cartoon", "-7923361199306356510": "BRMobile/ArtVFX/Effect_2Tex_Emit", "-7919289929048511156": "BRMobile/Special/XRay", "-7709220198674806991": "BRMobile/Diffuse", "-7706366410487681155": "BRMobile/Special/XRay", "-7648380874459134198": "BRMobile/Lobby/Bumped Specular (Custom Lightmap)", "-7456319726778811706": "BRMobile/CutOffTwoSidesColor", "-7344005846864345052": "BRMobile/ArtVFX/Cloth_Dissolve2TexLoopHandsOn3P", "-7339408303987581151": "BRMobile/Special/XRay", "-7106736734728441084": "BRMobile/Special/XRay", "-7004811514525122860": "BRMobile/Special/XRay", "-6752853195891321129": "BRMobile/Special/XRay", "-6459306806531658896": "BRMobile/Special/XRay", "-6375313063198326696": "BRMobile/ArtVFX/MalFunction", "-6270563965509291523": "BRMobile/Special/PickupDiffuse", "-6026104910837093439": "BRMobile/ArtVFX/Effect_2Tex_Dissolve_decal", "-5920383567553540455": "BRMobile/Special/XRay", "-5872325297670611112": "BRMobile/ArtVFX/Effect_ScreenFade", "-5664652606272631681": "BRMobile/DiffuseColor", "-5388386145261749177": "BRMobile/Terrain/4Map2Normal1LightmapGlobalRim_HippoRE", "-5381494253620645623": "BRMobile/AlphaBlendTwoSidesColor", "-5339677376830617823": "lg/Effect_2Tex_Dis_Additive", "-5267951441417683021": "UI/Glass", "-5218768421193374683": "BRMobile/Special/XRay", "-5184199314942601180": "BRMobile/Bumped Specular (UVAnim)", "-5168853197254188432": "BRMobile/Special/XRay", "-5144153974769986392": "BRMobile/FakeWindowBumpSpec", "-5058626917479854697": "BRMobile/ArtVFX/Effect_DissolveFresnelPanU", "-4913963027189738187": "BRMobile/Special/XRay", "-4814203374122363260": "Unlit/Transparent Colored", "-4726425179719287549": "BRMobile/Lobby/Diffuse (Custom Lightmap)", "-4682061540934771623": "BRMobile/Special/XRay", "-4624236391397968036": "BRMobile/Particle/Additive_decal", "-4331561319072659840": "BRMobile/ArtVFX/Effect_ImageSeqFlowMap", "-4276782135174193143": "BRMobile/Special/XRay", "-4171241964067754433": "BRMobile/DiffuseMaskColor", "-4154530581799566842": "BRMobile/ArtVFX/RibbonTrails", "-4146218516961544267": "BRMobile/ArtVFX/DissolvePans", "-3505057722772339092": "BRMobile/ArtVFX/DiffuseMaskAlphaBlend", "-3333330928057165289": "BRMobile/Special/XRay", "-3031719595090146954": "BRMobile/ArtVFX/Effect_Fresnel", "-2885793021519948212": "BRMobile/MatCap/MatCap_HalfLambert", "-2647287901542129866": "BRMobile/Special/XRay", "-2428156779131824689": "BRMobile/ArtVFX/Hair_vfx", "-2402914596233482413": "BRMobile/Special/XRay", "-2201932135457296856": "BRMobile/Special/XRay", "-2100518061103543280": "Hidden/ShadowCasterForPC", "-2074241388561204983": "BRMobile/FakeWindowPolarRotation", "-2030389712589308136": "BRMobile/Special/XRay", "-2011758839161573205": "Unlit/TransparentAlphaSeperate", "-1596360303464866160": "BRMobile/ArtVFX/Effect_Advanced", "-1448973888806096987": "BRMobile/Special/XRay", "-1438580827440221202": "BRMobile/DiffusePanV", "-1437401376476630496": "BRMobile/ArtVFX/Avatar/Skin_Dissolve", "-1220194553357519090": "BRMobile/DiffuseTwoSidesColor", "-1207920594130857939": "BRMobile/AlphaBlendColor", "-1109336298079871230": "BRMobile/Plant/SpeedTreeRampHue_WorldPosRamp", "-1071840675521347683": "BRMobile/Particle/AlphaBlend", "-1019189972885584108": "BRMobile/Special/XRay", "-939216692836093808": "BRMobile/Bumped Specular (Unlit)", "-934991696120657538": "BRMobile/Special/XRay", "-905636281508599772": "Spine/Skeleton", "-723329848025175956": "BRMobile/Special/XRay", "-285044295343334755": "BRMobile/Special/XRay", "-49519599925927102": "BRMobile/NB/Building_Burn", "25192581745665058": "BRMobile/Special/XRay", "174363873095465402": "BRMobile/ParticlesAdditive", "330342519523230076": "BRMobile/ArtVFX/DistortNew", "554789606789987793": "BRMobile/ArtVFX/Effect_FLuid", "620121191737748205": "BRMobile/Special/XRay", "836456116427350965": "BRMobile/AlphaBlendColorDiffuse", "839317541599106419": "BRMobile/Special/XRay", "893500320385684910": "BRMobile/Bumped Specular (Decal)", "933850315165359844": "BRMobile/OnePlaneBoolean", "960716667399522089": "BRMobile/ArtUnifromLight/UniformShadow", "1012005951022822578": "BRMobile/Special/XRay", "1096586328476600333": "BRMobile/ArtVFXObject/Effect_SpecularPanU", "1211870851384695552": "BRMobile/Special/XRay", "1304023185857453668": "BRMobile/ArtVFX/Scroll2Tex_Add", "1326426700897502131": "BRMobile/Avatar/Cloth_FlowOutline", "1464069391648158187": "BRMobile/Bumped Specular (Emissive)", "1509403462873646640": "BRMobile/FurSway", "1552025574220148707": "BRMobile/ArtVFX/Fresnel", "1812728425033534067": "BRMobile/Terrain/RoadSnow", "1813675767442400851": "BRMobile/ArtVFXObject/Effect_BumpedSpecularUVanim", "2169977587886556346": "Hidden/Spine/Skeleton_Clip 2", "2497203188221635835": "BRMobile/ArtVFXObject/Effect_CutOffPanU", "2544576509462487716": "BRMobile/Special/XRay", "2699990779563049093": "BRMobile/NB/Tree_Cartoon", "2756210444661902506": "BRMobile/Bumped Specular (Decal)_TexsChange", "2808188420600785363": "BRMobile/ArtVFX/Cloth_Dissolve2TexLoopHandsOn", "3008973465495415106": "BRMobile/Special/XRay", "3188242941404455618": "BRMobile/Special/XRay", "3256695002432349354": "BRMobile/ArtVFX/DiffuseMaskAlpha", "3504935391519681939": "BRMobile/Bumped Specular", "3533700781990614378": "BRMobile/UnlitBlend/Lighten", "3586539510690888244": "BRMobile/Special/XRay", "4075269574385116870": "BRMobile/Internal/Color", "4103501002781238896": "BRMobile/Special/XRay", "4306781829263684978": "BRMobile/AlphaBlendVertexLit", "4498569630278472289": "BRMobile/Special/XRay", "4523168878531498088": "BRMobile/Special/XRay", "4574083651140609685": "BRMobile/ArtVFX/Effect_2Tex_Dissolve", "4925795290281485147": "BRMobile/ArtVFXObject/Effect_DiffusePanU", "5002262239714730122": "BRMobile/Special/XRay", "5074095012765464246": "BRMobile/Special/XRay", "5266849724489020296": "BRMobile/NB/Rock_Cartoon", "5416705511188829536": "BRMobile/Internal/CastShadowOnly", "5518984230936204898": "BRMobile/ArtVFX/Lit_PerParticle", "5535151704536395474": "BRMobile/VertexLit", "5572883836869302896": "BRMobile/Terrain/4Map2Normal1LightmapGlobalRim_ParadiseSnow", "5691380203591518833": "BRMobile/UnlitCutOffTwoSidesColor", "5858115296128740488": "BRMobile/ArtVFX/Scroll2TexBend", "5890274956527467465": "lg/Effect_Dissolve", "5908125900634458713": "BRMobile/ArtVFX/Effect_Matcap", "6000176837535201695": "BRMobile/ArtVFXObject/Effect_TexTransitionSpecularPanU", "6024171594064492898": "BRMobile/Special/XRay", "6176303638670562741": "BRMobile/ArtVFXObject/Effect_ReflectSpecularUVanim", "6276975003217442154": "BRMobile/Special/XRay", "6298710103464477480": "BRMobile/Special/XRay", "6304401076706122608": "BRMobile/Special/XRay", "6337164326870709673": "BRMobile/ParticlesAlphaBlended", "6368672465741314381": "BRMobile/ArtVFX/UIFX/VFX_Simple", "6517498028284942625": "BRMobile/ArtVFX/UIFX/VFX_RongJie", "6831856860032126211": "BRMobile/ArtVFX/UIFX/VFX_Dissolve", "7059652379905184230": "BRMobile/Special/XRay", "7086531073837455588": "BRMobile/UnlitCutOffTwoSidesColorMask", "7146432734730272451": "BRMobile/Particle/Additive", "7165227724904226424": "BRMobile/Special/Water", "7314700543858284892": "BRMobile/Avatar/CutScene/MaskStencil", "7350253606330738762": "BRMobile/Special/PickupObject", "7562733715703912717": "BRMobile/ArtVFX/Distort(Deprecated)", "7632719723457429223": "BRMobile/Special/XRay", "7655477890141195209": "BRMobile/ArtVFX/Effect_Cartoon3D", "7796715460158179885": "BRMobile/DiffuseColorNoReceiveShadow", "7829645994112320953": "BRMobile/CutOffColor", "8009967136636585461": "BRMobile/CutOffVertexLit", "8156564312501016934": "BRMobile/Special/XRay", "8202074510731077585": "BRMobile/NB/Building_Cartoon", "8226928945473814163": "BRMobile/Bumped Diffuse", "8384730506943621737": "BRMobile/ArtUnifromLight/UniformMetaPass", "8771220642493824362": "BRMobile/Special/XRay", "8822911357643875964": "BRMobile/Special/XRay", "8901864930205853581": "Legacy Shaders/Diffuse", "9018032702758518344": "BRMobile/Horse_Default", "9026648381118478326": "BRMobile/ArtVFX/Effect_Dissolve_Fire"};
var EXTRA_SOLID_SHADERS = ["BRMobile/Fur", "BRMobile/Diffuse", "BRMobile/CutOffTwoSidesColor", "BRMobile/DiffuseColor", "BRMobile/Bumped Specular", "BRMobile/VertexLit", "BRMobile/DiffuseColorNoReceiveShadow", "BRMobile/CutOffColor", "BRMobile/CutOffVertexLit", "BRMobile/Bumped Diffuse", "Legacy Shaders/Diffuse"];
var PALETTE = [[1, 0.12, 0.12], [1, 0.48, 0.04], [1, 0.90, 0.10], [0.12, 1, 0.28], [0.10, 0.72, 1], [0.38, 0.42, 1], [0.76, 0.28, 1]];
var VFX_RE = ['ArtVFX', 'Particle', 'Particles', 'UIFX', 'VFX', 'Scroll', 'DiffuseMask', 'Glow', 'Trail', 'Additive', 'Distort', 'Hologram', 'Fresnel', 'Dissolve', 'Flare', 'Lightning', 'Spark', 'Flash', 'Beam', 'Shine', 'Splash', 'Fire', 'Smoke', 'Energy', 'UI', 'IceWall', 'GlooShield'];
var MAIN_CAB = '1dc8d26be8722a766953ce9d8a444e8c', COMMON_CAB = '88002acb86723c32269b375ebf7fc438';
function isVfx(name) { var n = (name || '').toLowerCase(); for (var i = 0; i < VFX_RE.length; i++) if (n.indexOf(VFX_RE[i].toLowerCase()) >= 0) return true; return false; }
function cabFromPath(path) { if (!path) return null; var parts = path.replace(/\\\\/g, '/').split('/'); for (var i = 0; i < parts.length; i++) { var p = parts[i].toLowerCase(); if (p.indexOf('cab-') === 0 && p.length >= 36) return p.slice(4, 36); } return null; }
function cabOfBundle(info) { for (var i = 0; i < info.nodes.length; i++) { var c = cabFromPath(info.nodes[i][3]); if (c) return c; } return null; }
function setColor(m, name, rgba) { for (var i = 0; i < m.colors.length; i++) if (m.colors[i][0] === name) { m.colors[i][1] = rgba.slice(); return; } m.colors.push([name, rgba.slice()]); }
function setFloat(m, name, v) { for (var i = 0; i < m.floats.length; i++) if (m.floats[i][0] === name) { m.floats[i][1] = v; return; } m.floats.push([name, v]); }
function paletteColor(k, opts) {
  var base = opts.mode === 'solid' ? opts.color : PALETTE[k % 7];
  var inten = opts.intensity == null ? 1 : opts.intensity;
  return [Math.min(1, base[0] * inten), Math.min(1, base[1] * inten), Math.min(1, base[2] * inten), opts.opacity == null ? 1 : opts.opacity];
}
function outlineColor(k, opts) {
  if (opts.mode === 'solid' && opts.outline) return [opts.outline[0], opts.outline[1], opts.outline[2], 1];
  var c = PALETTE[(k + 3) % 7];
  return [c[0], c[1], c[2], 1];
}
/* ---------------- patch pipeline ---------------- */
async function patchFolder(inputs, opts, onProgress) {
  opts = opts || {};
  var report = [], bundles = [], i;
  function prog(done, total, phase) { if (onProgress) onProgress(done, total, phase); }
  for (i = 0; i < inputs.length; i++) {
    var inp = inputs[i], bytes = await inp.read();
    var rec = { path: inp.path, stockSize: bytes.length, status: 'ok', is17: false, shaders: {}, mats: [], error: null, cab: null, replacePids: {}, xrayPid: null };
    try {
      var L = loadBundle(bytes), ser = L.files[0], sf, is17;
      if (isSf17(ser)) { sf = parseSf17(ser); is17 = true; }
      else if (isSf22(ser)) { sf = parseSf22(ser); is17 = false; }
      else throw new Error('unsupported SerializedFile version');
      rec.is17 = is17; rec.cab = cabOfBundle(L.info);
      for (var j = 0; j < sf.objects.length; j++) {
        var o = sf.objects[j];
        if (o.cid === 48) { var ps = o.pathID.toString(), nm = SHADER_NAMES[ps]; if (nm === undefined) { try { nm = shaderName(is17 ? sf17Obj(ser, sf, j) : objBytesOf(ser, sf, j)); } catch (e) { nm = ''; } } rec.shaders[ps] = nm; }
        else if (o.cid === 21) {
          try { var m = is17 ? parseMat17(sf17Obj(ser, sf, j)) : parseMat22(objBytesOf(ser, sf, j)); rec.mats.push({ i: j, name: m.name, fid: m.shader[0], spid: m.shader[1] }); } catch (e) {}
        }
      }
    } catch (e) { rec.status = 'skip'; rec.error = e.message; }
    bundles.push(rec);
    prog(i + 1, inputs.length, 'scan');
  }
  for (i = 0; i < bundles.length; i++) {
    var b = bundles[i];
    if (b.status !== 'ok') continue;
    if (b.cab === MAIN_CAB) {
      for (var k = 0; k < MAIN_XRAY_PIDS.length; k++) { var pk = MAIN_XRAY_PIDS[k]; if (b.shaders[pk.toString()] !== undefined) b.replacePids[pk.toString()] = 1; }
      b.xrayPid = MAIN_XRAY_PIDS[0];
    } else if (b.cab === COMMON_CAB) {
      for (k = 0; k < COMMON_XRAY_PIDS.length; k++) { pk = COMMON_XRAY_PIDS[k]; if (b.shaders[pk.toString()] !== undefined) b.replacePids[pk.toString()] = 1; }
      Object.keys(b.shaders).forEach(function (pid) { if (EXTRA_SOLID_SHADERS.indexOf(b.shaders[pid]) >= 0) b.replacePids[pid] = 1; });
      b.xrayPid = COMMON_XRAY_PIDS[0];
    }
  }
  var byCab = {};
  for (i = 0; i < bundles.length; i++) if (bundles[i].status === 'ok' && bundles[i].cab) byCab[bundles[i].cab] = bundles[i];
  var outputs = [], colorIdx = 0;
  for (i = 0; i < bundles.length; i++) {
    var rec2 = bundles[i];
    if (rec2.status !== 'ok') { report.push({ path: rec2.path, status: 'skip', error: rec2.error }); prog(i + 1, bundles.length, 'build'); continue; }
    var bytes2 = await inputs[i].read();
    var L2 = loadBundle(bytes2), ser2 = L2.files[0];
    var sf2 = rec2.is17 ? parseSf17(ser2) : parseSf22(ser2);
    var ext = rec2.is17 ? sf2.externals.map(function (e) { return e.path; }) : parseExt22(ser2, sf2).map(function (e) { return e.path; });
    var extCab = ext.map(cabFromPath);
    var replaced = {}, nMat = 0, j2;
    if (Object.keys(rec2.replacePids).length) {
      for (j2 = 0; j2 < sf2.objects.length; j2++) {
        var oj = sf2.objects[j2];
        if (oj.cid === 48 && rec2.replacePids[oj.pathID.toString()]) replaced[j2] = XRAY_OBJ;
      }
    }
    for (var mi = 0; mi < sf2.objects.length; mi++) {
      if (sf2.objects[mi].cid !== 21) continue;
      var mm;
      try { mm = rec2.is17 ? parseMat17(sf17Obj(ser2, sf2, mi)) : parseMat22(objBytesOf(ser2, sf2, mi)); } catch (e) { continue; }
      var fid = mm.shader[0], spid = mm.shader[1];
      if (fid === 0) continue;
      var tgtCab = (fid >= 1 && fid <= extCab.length) ? extCab[fid - 1] : null;
      if (!tgtCab) continue;
      var tb = byCab[tgtCab];
      if (!tb || !tb.xrayPid) continue;
      var sname = tb.shaders[spid.toString()] || '';
      if (isVfx(mm.name) || isVfx(sname)) continue;
      if (!tb.replacePids[spid.toString()]) mm.shader = [fid, tb.xrayPid];
      setColor(mm, '_XRayColor', paletteColor(colorIdx, opts));
      setColor(mm, '_OutLineColor', outlineColor(colorIdx, opts));
      setFloat(mm, '_OutLineWidth', opts.outlineWidth == null ? 2.5 : opts.outlineWidth);
      colorIdx++; nMat++;
      replaced[mi] = rec2.is17 ? matBytes17(mm) : matBytes22(mm);
    }
    if (!Object.keys(replaced).length) { report.push({ path: rec2.path, status: 'unchanged', solid: 0 }); prog(i + 1, bundles.length, 'build'); continue; }
    try {
      var newSer = rec2.is17 ? rebuildSf17(ser2, sf2, replaced) : rebuildSer22(ser2, sf2, replaced);
      var nb = null, nbErr = null; var CHUNKS = [131072, 262144, 1048576]; for (var ci2 = 0; ci2 < CHUNKS.length && !nb; ci2++) { try { nb = rebuildBundle(L2.info, [newSer].concat(L2.files.slice(1)), { chunk: CHUNKS[ci2], targetSize: bytes2.length, allowRaw: false }); } catch (e2) { nbErr = e2; } } if (!nb) throw nbErr;
      var V = loadBundle(nb), vsf = rec2.is17 ? parseSf17(V.files[0]) : parseSf22(V.files[0]);
      if (vsf.objects.length !== sf2.objects.length) throw new Error('object count changed');
      for (var vi = 0; vi < vsf.objects.length; vi++) {
        if (replaced[vi]) continue;
        var a = rec2.is17 ? sf17Obj(ser2, sf2, vi) : objBytesOf(ser2, sf2, vi);
        var bb2 = rec2.is17 ? sf17Obj(V.files[0], vsf, vi) : objBytesOf(V.files[0], vsf, vi);
        if (a.length !== bb2.length) throw new Error('untouched size changed ' + '');
        for (var z = 0; z < a.length; z++) if (a[z] !== bb2[z]) throw new Error('untouched object changed at ' + vi);
      }
      outputs.push({ path: rec2.path, bytes: nb });
      report.push({ path: rec2.path, status: 'patched', solid: nMat, replaced: Object.keys(replaced).length, size: nb.length });
    } catch (e) { report.push({ path: rec2.path, status: 'error', error: e.message }); }
    prog(i + 1, bundles.length, 'build');
  }
  return { outputs: outputs, report: report };
}
var api = { loadBundle: loadBundle, rebuildBundle: rebuildBundle, parseSf17: parseSf17, rebuildSf17: rebuildSf17, parseSf22: parseSf22, parseExt22: parseExt22, rebuildSer22: rebuildSer22, parseMat17: parseMat17, matBytes17: matBytes17, parseMat22: parseMat22, matBytes22: matBytes22, shaderName: shaderName, lz4Compress: lz4Compress, lz4Decompress: lz4Decompress, patchFolder: patchFolder, PALETTE: PALETTE, EXTRA_SOLID_SHADERS: EXTRA_SOLID_SHADERS, MAIN_XRAY_PIDS: MAIN_XRAY_PIDS, COMMON_XRAY_PIDS: COMMON_XRAY_PIDS, XRAY_OBJ: XRAY_OBJ };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
root.HLKModMaker = api;
})(typeof self !== 'undefined' ? self : this);
