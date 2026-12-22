/* FFVN Shader Maker — character.js
 * Nhân vật 3D mô phỏng (low-poly, dựng 100% từ khối hình học cơ bản — KHÔNG phải model gốc của game),
 * cầm súng trường, kèm trình vẽ 3D phần mềm cho Canvas 2D fallback.
 * Dùng chung mesh cho WebGL (preview.js) và Canvas 2D.
 */
window.FFVNCharacter = (function () {
  'use strict';

  /* =====================================================================
   *  Ma trận 4x4 (column-major)
   * ===================================================================== */
  function m4mul(a, b) {
    var o = new Array(16), c, r, k, s;
    for (c = 0; c < 4; c++) for (r = 0; r < 4; r++) {
      s = 0; for (k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
    return o;
  }
  function m4T(x, y, z) { return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]; }
  function m4S(x, y, z) { return [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1]; }
  function m4RX(a) { var c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; }
  function m4RY(a) { var c = Math.cos(a), s = Math.sin(a); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; }
  function m4RZ(a) { var c = Math.cos(a), s = Math.sin(a); return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; }
  // T * Ry * Rx * Rz * S
  function place(x, y, z, rx, ry, rz, sx, sy, sz) {
    return m4mul(m4T(x, y, z), m4mul(m4RY(ry || 0), m4mul(m4RX(rx || 0), m4mul(m4RZ(rz || 0), m4S(sx, sy, sz)))));
  }
  // Ma trận pháp tuyến = transpose(inverse(3x3 của M)), column-major
  function invT3(m) {
    var a00 = m[0], a10 = m[1], a20 = m[2], a01 = m[4], a11 = m[5], a21 = m[6], a02 = m[8], a12 = m[9], a22 = m[10];
    var c00 = a11 * a22 - a12 * a21, c01 = -(a10 * a22 - a12 * a20), c02 = a10 * a21 - a11 * a20;
    var c10 = -(a01 * a22 - a02 * a21), c11 = a00 * a22 - a02 * a20, c12 = -(a00 * a21 - a01 * a20);
    var c20 = a01 * a12 - a02 * a11, c21 = -(a00 * a12 - a02 * a10), c22 = a00 * a11 - a01 * a10;
    var det = a00 * c00 + a01 * c01 + a02 * c02;
    if (Math.abs(det) < 1e-14) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
    var id = 1 / det;
    return [c00 * id, c10 * id, c20 * id, c01 * id, c11 * id, c21 * id, c02 * id, c12 * id, c22 * id];
  }
  function vnorm(a) { var l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  function vcross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }

  /* =====================================================================
   *  Bộ gom hình học
   * ===================================================================== */
  var pos = [], nrm = [], uv = [], col = [], idx = [];
  var YOFF = 0.03; // căn giữa theo trục Y

  function addGeo(g, M, color) {
    var base = pos.length / 3, N = invT3(M), i, x, y, z, nx, ny, nz, tx, ty, tz, l;
    for (i = 0; i < g.pos.length; i += 3) {
      x = g.pos[i]; y = g.pos[i + 1]; z = g.pos[i + 2];
      pos.push(M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13], M[2] * x + M[6] * y + M[10] * z + M[14]);
      nx = g.nrm[i]; ny = g.nrm[i + 1]; nz = g.nrm[i + 2];
      tx = N[0] * nx + N[3] * ny + N[6] * nz; ty = N[1] * nx + N[4] * ny + N[7] * nz; tz = N[2] * nx + N[5] * ny + N[8] * nz;
      l = Math.hypot(tx, ty, tz) || 1;
      nrm.push(tx / l, ty / l, tz / l);
      col.push(color[0], color[1], color[2]);
    }
    for (i = 0; i < g.uv.length; i += 2) uv.push(g.uv[i], g.uv[i + 1]);
    for (i = 0; i < g.idx.length; i++) idx.push(base + g.idx[i]);
  }

  /* ---------------- Khối cơ bản ---------------- */
  function sphereGeo(slices, stacks) {
    var p = [], n = [], u = [], ix = [], i, j;
    for (i = 0; i <= stacks; i++) {
      var v = i / stacks, phi = v * Math.PI, sp = Math.sin(phi), cp = Math.cos(phi);
      for (j = 0; j <= slices; j++) {
        var uu = j / slices, th = uu * Math.PI * 2;
        var x = sp * Math.cos(th), y = cp, z = sp * Math.sin(th);
        p.push(x, y, z); n.push(x, y, z); u.push(uu, 1 - v);
      }
    }
    for (i = 0; i < stacks; i++) for (j = 0; j < slices; j++) {
      var a = i * (slices + 1) + j, b = a + slices + 1;
      ix.push(a, a + 1, b, a + 1, b + 1, b);
    }
    return { pos: p, nrm: n, uv: u, idx: ix };
  }
  var SPH_CACHE = {};
  function ell(cx, cy, cz, rx, ry, rz, color, o) {
    o = o || {};
    var sl = o.slices || 10, st = o.stacks || 6, key = sl + 'x' + st;
    var g = SPH_CACHE[key] || (SPH_CACHE[key] = sphereGeo(sl, st));
    addGeo(g, place(cx, cy + YOFF, cz, o.rx || 0, o.ry || 0, o.rz || 0, rx, ry, rz), color);
  }

  var BOX_GEO = (function () {
    var faces = [
      { n: [0, 0, 1], v: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]] },
      { n: [0, 0, -1], v: [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]] },
      { n: [1, 0, 0], v: [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]] },
      { n: [-1, 0, 0], v: [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]] },
      { n: [0, 1, 0], v: [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]] },
      { n: [0, -1, 0], v: [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]] }
    ];
    var p = [], n = [], u = [], ix = [];
    faces.forEach(function (f, fi) {
      f.v.forEach(function (v, vi) { p.push(v[0], v[1], v[2]); n.push(f.n[0], f.n[1], f.n[2]); u.push(vi === 1 || vi === 2 ? 1 : 0, vi >= 2 ? 1 : 0); });
      var b = fi * 4; ix.push(b, b + 1, b + 2, b, b + 2, b + 3);
    });
    return { pos: p, nrm: n, uv: u, idx: ix };
  })();
  function box(cx, cy, cz, hx, hy, hz, color, o) {
    o = o || {};
    addGeo(BOX_GEO, place(cx, cy + YOFF, cz, o.rx || 0, o.ry || 0, o.rz || 0, hx, hy, hz), color);
  }
  function addBoxM(M, color) { addGeo(BOX_GEO, M, color); }

  function capsuleGeo(r, halfLen, slices, capSteps, cylSteps) {
    var rows = [], a, t, ang;
    for (a = 0; a <= capSteps; a++) { ang = (a / capSteps) * Math.PI / 2; rows.push({ y: halfLen + Math.cos(ang) * r, r: Math.sin(ang) * r, ny: Math.cos(ang), nr: Math.sin(ang) }); }
    for (t = 1; t < cylSteps; t++) rows.push({ y: halfLen - (2 * halfLen) * (t / cylSteps), r: r, ny: 0, nr: 1 });
    for (a = 0; a <= capSteps; a++) { ang = (a / capSteps) * Math.PI / 2; rows.push({ y: -halfLen - Math.sin(ang) * r, r: Math.cos(ang) * r, ny: -Math.sin(ang), nr: Math.cos(ang) }); }
    var p = [], n = [], u = [], ix = [], i, j, nR = rows.length - 1;
    for (i = 0; i < rows.length; i++) {
      var row = rows[i];
      for (j = 0; j <= slices; j++) {
        var uu = j / slices, th = uu * Math.PI * 2, cs = Math.cos(th), sn = Math.sin(th);
        p.push(row.r * cs, row.y, row.r * sn); n.push(row.nr * cs, row.ny, row.nr * sn); u.push(uu, 1 - i / nR);
      }
    }
    for (i = 0; i < nR; i++) for (j = 0; j < slices; j++) {
      var q = i * (slices + 1) + j, w = q + slices + 1;
      ix.push(q, q + 1, w, q + 1, w + 1, w);
    }
    return { pos: p, nrm: n, uv: u, idx: ix };
  }
  // Xương/ống dạng capsule nối 2 điểm
  function limb(p0, p1, r, color, opt) {
    opt = opt || {};
    var dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2], L = Math.hypot(dx, dy, dz) || 0.001;
    var y = [dx / L, dy / L, dz / L];
    var ref = Math.abs(y[2]) > 0.92 ? [0, 1, 0] : [0, 0, 1];
    var x = vnorm(vcross(ref, y)), z = vcross(x, y);
    var mid = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2 + YOFF, (p0[2] + p1[2]) / 2];
    var half = Math.max(L / 2 - r * 0.55, 0.001);
    var M = [x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, mid[0], mid[1], mid[2], 1];
    addGeo(capsuleGeo(r, half, opt.slices || 7, opt.cap || 2, opt.cyl || 2), M, color);
  }

  function torusGeo(R, r, segU, segV) {
    var p = [], n = [], u = [], ix = [], i, j;
    for (i = 0; i <= segV; i++) {
      var v = i / segV, cv = Math.cos(v * Math.PI * 2), sv = Math.sin(v * Math.PI * 2);
      for (j = 0; j <= segU; j++) {
        var uu = j / segU, cu = Math.cos(uu * Math.PI * 2), su = Math.sin(uu * Math.PI * 2);
        p.push((R + r * cv) * cu, r * sv, (R + r * cv) * su); n.push(cv * cu, sv, cv * su); u.push(uu * 2, v);
      }
    }
    for (i = 0; i < segV; i++) for (j = 0; j < segU; j++) {
      var q = i * (segU + 1) + j, w = q + segU + 1;
      ix.push(q, w, q + 1, q + 1, w, w + 1);
    }
    return { pos: p, nrm: n, uv: u, idx: ix };
  }

  // Thân áo dạng "loft" theo các vòng ellipse xếp tầng
  function loft(rings, slices, color) {
    var base = pos.length / 3, nR = rings.length, i, j, ring, th, c, s, x, y, z;
    var cnt = nR * (slices + 1);
    for (i = 0; i < nR; i++) {
      ring = rings[i];
      for (j = 0; j <= slices; j++) {
        th = (j / slices) * Math.PI * 2; c = Math.cos(th); s = Math.sin(th);
        x = ring.rx * c + (ring.x || 0); y = ring.y + YOFF; z = ring.rz * s + (ring.z || 0);
        pos.push(x, y, z); nrm.push(0, 0, 0); uv.push(j / slices, 1 - i / (nR - 1)); col.push(color[0], color[1], color[2]);
      }
    }
    function addTri(la, lb, lc) {
      var ga = base + la, gb = base + lb, gc = base + lc;
      idx.push(ga, gb, gc);
      var ax = pos[ga * 3], ay = pos[ga * 3 + 1], az = pos[ga * 3 + 2];
      var ux = pos[gb * 3] - ax, uy = pos[gb * 3 + 1] - ay, uz = pos[gb * 3 + 2] - az;
      var vx = pos[gc * 3] - ax, vy = pos[gc * 3 + 1] - ay, vz = pos[gc * 3 + 2] - az;
      var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      nrm[ga * 3] += nx; nrm[ga * 3 + 1] += ny; nrm[ga * 3 + 2] += nz;
      nrm[gb * 3] += nx; nrm[gb * 3 + 1] += ny; nrm[gb * 3 + 2] += nz;
      nrm[gc * 3] += nx; nrm[gc * 3 + 1] += ny; nrm[gc * 3 + 2] += nz;
    }
    for (i = 0; i < nR - 1; i++) for (j = 0; j < slices; j++) {
      var a = i * (slices + 1) + j, b = (i + 1) * (slices + 1) + j;
      addTri(a, b, a + 1); addTri(a + 1, b, b + 1);
    }
    for (i = base; i < base + cnt; i++) {
      var nx = nrm[i * 3], ny = nrm[i * 3 + 1], nz = nrm[i * 3 + 2], l = Math.hypot(nx, ny, nz) || 1;
      nrm[i * 3] = nx / l; nrm[i * 3 + 1] = ny / l; nrm[i * 3 + 2] = nz / l;
    }
  }

  /* =====================================================================
   *  Bảng màu & phụ kiện
   * ===================================================================== */
  var C = {
    jacket: [0.88, 0.90, 0.95], sleeve: [0.72, 0.76, 0.84], pants: [0.24, 0.28, 0.38], knee: [0.12, 0.13, 0.18],
    boot: [0.11, 0.12, 0.16], sole: [0.04, 0.04, 0.06], belt: [0.10, 0.10, 0.14], glove: [0.12, 0.13, 0.18],
    skin: [0.96, 0.74, 0.58], hair: [0.13, 0.11, 0.10], eyeW: [0.95, 0.96, 1.0], eyeB: [0.03, 0.04, 0.07],
    mask: [0.12, 0.13, 0.18], maskTrim: [0.30, 0.34, 0.42], accent: [1.0, 0.48, 0.14], accent2: [0.20, 0.72, 1.0],
    gun: [0.20, 0.22, 0.28], gunMid: [0.28, 0.31, 0.38], gunDark: [0.07, 0.08, 0.11], gunLight: [0.42, 0.46, 0.55],
    mag: [0.92, 0.42, 0.12]
  };

  /* ---------------- Thân, hông, chân ---------------- */
  loft([
    { y: -0.13, rx: 0.17, rz: 0.12 },
    { y: -0.05, rx: 0.235, rz: 0.155 },
    { y: 0.06, rx: 0.245, rz: 0.165 },
    { y: 0.19, rx: 0.285, rz: 0.19 },
    { y: 0.33, rx: 0.345, rz: 0.212 },
    { y: 0.43, rx: 0.345, rz: 0.20 },
    { y: 0.50, rx: 0.255, rz: 0.165 },
    { y: 0.545, rx: 0.115, rz: 0.095 }
  ], 18, C.jacket);

  // chi tiết áo: khóa kéo, phù hiệu, balo sau lưng, cổ áo
  box(0, 0.335, 0.198, 0.016, 0.10, 0.02, C.accent2);
  box(0, 0.10, 0.166, 0.016, 0.075, 0.016, C.accent2);
  box(-0.175, 0.345, 0.19, 0.05, 0.042, 0.02, C.accent, { rz: 0.14 });
  box(0.27, 0.29, 0.148, 0.036, 0.05, 0.018, C.gunMid, { ry: 0.6 });
  box(0, 0.29, -0.245, 0.195, 0.20, 0.075, C.sleeve);
  box(0, 0.37, -0.30, 0.115, 0.065, 0.04, C.gunMid);
  addGeo(torusGeo(0.142, 0.048, 14, 5), place(0, 0.532 + YOFF, 0.0, 0, 0, 0, 1.15, 0.8, 1.0), C.sleeve);

  // hông + thắt lưng
  ell(0, -0.15, 0.0, 0.275, 0.16, 0.17, C.pants, { slices: 10, stacks: 6 });
  addGeo(torusGeo(0.235, 0.042, 14, 5), place(0, -0.035 + YOFF, 0.0, 0, 0, 0, 1, 0.9, 0.78), C.belt);
  box(0, -0.035, 0.213, 0.055, 0.042, 0.018, C.gunLight);
  box(-0.215, -0.075, 0.105, 0.05, 0.068, 0.042, C.sleeve, { ry: 0.55, rz: 0.08 });
  box(0.215, -0.075, 0.105, 0.05, 0.068, 0.042, C.sleeve, { ry: -0.55, rz: -0.08 });

  // chân
  [-1, 1].forEach(function (s) {
    var hip = [s * 0.14, -0.16, 0.0], knee = [s * 0.19, -0.525, 0.02], ankle = [s * 0.20, -1.0, 0.0];
    limb(hip, knee, 0.145, C.pants, { slices: 8, cap: 2, cyl: 2 });
    limb(knee, ankle, 0.112, C.pants, { slices: 8, cap: 2, cyl: 2 });
    ell(s * 0.19, -0.535, 0.105, 0.085, 0.075, 0.05, C.knee, { slices: 7, stacks: 4 });
    limb([s * 0.20, -1.0, 0.0], [s * 0.20, -1.13, 0.02], 0.135, C.boot, { slices: 8, cap: 1, cyl: 1 });
    ell(s * 0.20, -1.155, 0.06, 0.13, 0.085, 0.215, C.boot, { slices: 8, stacks: 5 });
    box(s * 0.20, -1.23, 0.06, 0.125, 0.032, 0.21, C.sole);
  });

  // vai
  ell(-0.365, 0.43, 0.0, 0.145, 0.135, 0.14, C.jacket, { slices: 8, stacks: 5 });
  ell(0.365, 0.43, 0.0, 0.145, 0.135, 0.14, C.jacket, { slices: 8, stacks: 5 });

  /* ---------------- Đầu, tóc, mặt nạ ---------------- */
  limb([0, 0.50, 0], [0, 0.655, 0.01], 0.082, C.skin, { slices: 8, cap: 1, cyl: 1 });
  ell(0, 0.835, 0.02, 0.205, 0.23, 0.205, C.skin, { slices: 12, stacks: 8 });
  ell(-0.208, 0.82, 0.01, 0.032, 0.055, 0.04, C.skin, { slices: 6, stacks: 4 });
  ell(0.208, 0.82, 0.01, 0.032, 0.055, 0.04, C.skin, { slices: 6, stacks: 4 });
  // tóc
  ell(0, 0.925, -0.015, 0.228, 0.185, 0.228, C.hair, { slices: 10, stacks: 6 });
  ell(0.01, 1.055, 0.045, 0.13, 0.105, 0.12, C.hair, { slices: 8, stacks: 5, rx: -0.25 });
  ell(-0.11, 0.985, 0.155, 0.105, 0.062, 0.08, C.hair, { slices: 7, stacks: 5, rz: 0.35, rx: 0.2 });
  ell(0.03, 1.0, 0.175, 0.09, 0.055, 0.07, C.hair, { slices: 7, stacks: 5, rz: -0.15 });
  ell(0.125, 0.975, 0.145, 0.075, 0.055, 0.07, C.hair, { slices: 7, stacks: 5, rz: -0.4 });
  // mắt, lông mày
  [-1, 1].forEach(function (s) {
    ell(s * 0.078, 0.862, 0.198, 0.05, 0.034, 0.028, C.eyeW, { slices: 8, stacks: 4 });
    ell(s * 0.07, 0.858, 0.222, 0.026, 0.029, 0.02, C.eyeB, { slices: 6, stacks: 4 });
    box(s * 0.085, 0.918, 0.203, 0.06, 0.015, 0.018, C.hair, { rz: s * 0.24 });
  });
  // mặt nạ + chi tiết
  ell(0, 0.745, 0.115, 0.168, 0.092, 0.125, C.mask, { slices: 10, stacks: 5 });
  box(-0.06, 0.735, 0.23, 0.03, 0.025, 0.016, C.maskTrim);
  box(0.06, 0.735, 0.23, 0.03, 0.025, 0.016, C.maskTrim);
  box(0, 0.793, 0.218, 0.10, 0.008, 0.012, C.accent);

  /* ---------------- Súng trường (local X = hướng nòng) ---------------- */
  var gEx = vnorm([0.84, -0.40, 0.20]);
  var gEz = vnorm(vcross(gEx, [0, 1, 0]));
  var gEy = vnorm(vcross(gEz, gEx));
  var gC = [0.17, 0.16, 0.35];
  var GM0 = [gEx[0], gEx[1], gEx[2], 0, gEy[0], gEy[1], gEy[2], 0, gEz[0], gEz[1], gEz[2], 0, gC[0], gC[1], gC[2], 1];
  var GM = m4mul(m4T(0, YOFF, 0), GM0);
  function gunBox(lx, ly, lz, hx, hy, hz, color, rxl, ryl, rzl) {
    addBoxM(m4mul(GM, place(lx, ly, lz, rxl || 0, ryl || 0, rzl || 0, hx, hy, hz)), color);
  }
  function gunCyl(lx, ly, lz, r, len, color, axis) {
    var M = place(lx, ly, lz, 0, 0, axis === 'x' ? -Math.PI / 2 : 0, 1, 1, 1);
    addGeo(capsuleGeo(r, Math.max(len / 2 - r * 0.35, 0.001), 8, 2, 2), m4mul(GM, M), color);
  }
  function gunPt(lx, ly, lz) {
    return [
      GM0[0] * lx + GM0[4] * ly + GM0[8] * lz + gC[0],
      GM0[1] * lx + GM0[5] * ly + GM0[9] * lz + gC[1],
      GM0[2] * lx + GM0[6] * ly + GM0[10] * lz + gC[2]
    ];
  }
  // thân súng
  gunBox(0, 0, 0, 0.27, 0.07, 0.046, C.gun);
  gunBox(0.01, 0.088, 0, 0.19, 0.024, 0.032, C.gunDark);
  gunBox(-0.05, 0.126, 0, 0.035, 0.03, 0.028, C.gunMid);
  gunBox(0.375, 0.10, 0, 0.018, 0.035, 0.02, C.gunMid);
  gunBox(-0.02, 0.035, 0.058, 0.035, 0.014, 0.02, C.gunLight);
  // ốp lót tay + dải phát sáng
  gunBox(0.35, 0.018, 0, 0.155, 0.055, 0.044, C.gunMid);
  gunBox(0.35, -0.03, 0, 0.12, 0.016, 0.048, C.accent2);
  gunBox(0.33, -0.085, 0, 0.032, 0.06, 0.03, C.gunDark, 0, 0, 0.12);
  // nòng + đầu nòng
  gunCyl(0.47, 0.012, 0, 0.026, 0.46, C.gunDark, 'x');
  gunCyl(0.70, 0.012, 0, 0.038, 0.095, C.gunDark, 'x');
  // báng súng
  gunBox(-0.40, -0.025, 0, 0.14, 0.052, 0.03, C.gunDark, 0, 0, 0.08);
  gunBox(-0.545, -0.065, 0, 0.028, 0.095, 0.036, C.gun);
  gunBox(-0.36, 0.03, 0, 0.08, 0.028, 0.034, C.gunMid);
  // tay cầm, cò, băng đạn, laser
  gunBox(-0.13, -0.125, 0, 0.042, 0.095, 0.034, C.gunDark, 0, 0, -0.32);
  gunBox(-0.045, -0.085, 0, 0.05, 0.012, 0.022, C.gunDark);
  gunBox(0.05, -0.155, 0, 0.05, 0.13, 0.038, C.mag, 0, 0, 0.26);
  gunBox(0.05 + 0.033, -0.283, 0, 0.056, 0.018, 0.042, C.gunDark, 0, 0, 0.26);
  gunBox(0.43, -0.058, 0.012, 0.042, 0.02, 0.034, C.accent);

  /* ---------------- Tay cầm súng ---------------- */
  var handR = gunPt(-0.125, -0.135, 0.015);
  var handL = gunPt(0.33, -0.072, 0.03);
  var shoulderR = [-0.365, 0.43, 0.0], shoulderL = [0.365, 0.43, 0.0];
  var elbowR = [-0.34, 0.10, 0.17], elbowL = [0.50, 0.12, 0.17];
  limb(shoulderR, elbowR, 0.10, C.jacket, { slices: 8, cap: 2, cyl: 2 });
  limb(elbowR, handR, 0.09, C.sleeve, { slices: 8, cap: 2, cyl: 2 });
  ell(elbowR[0], elbowR[1], elbowR[2], 0.095, 0.095, 0.095, C.sleeve, { slices: 7, stacks: 4 });
  ell(handR[0], handR[1], handR[2], 0.085, 0.078, 0.085, C.glove, { slices: 7, stacks: 4 });
  limb(shoulderL, elbowL, 0.10, C.jacket, { slices: 8, cap: 2, cyl: 2 });
  limb(elbowL, handL, 0.09, C.sleeve, { slices: 8, cap: 2, cyl: 2 });
  ell(elbowL[0], elbowL[1], elbowL[2], 0.095, 0.095, 0.095, C.sleeve, { slices: 7, stacks: 4 });
  ell(handL[0], handL[1], handL[2], 0.085, 0.078, 0.085, C.glove, { slices: 7, stacks: 4 });

  /* =====================================================================
   *  buildMesh + faces cho trình vẽ 2D
   * ===================================================================== */
  var DATA = null;
  function buildData() {
    if (DATA) return DATA;
    var faces = [];
    for (var i = 0; i < idx.length; i += 3) {
      var a = idx[i], b = idx[i + 1], c = idx[i + 2];
      var za = pos[a * 3 + 2], zb = pos[b * 3 + 2], zc = pos[c * 3 + 2];
      faces.push({
        a: a, b: b, c: c,
        r: (col[a * 3] + col[b * 3] + col[c * 3]) / 3,
        g: (col[a * 3 + 1] + col[b * 3 + 1] + col[c * 3 + 1]) / 3,
        bl: (col[a * 3 + 2] + col[b * 3 + 2] + col[c * 3 + 2]) / 3,
        u: (uv[a * 2] + uv[b * 2] + uv[c * 2]) / 3,
        v: (uv[a * 2 + 1] + uv[b * 2 + 1] + uv[c * 2 + 1]) / 3
      });
    }
    DATA = { pos: pos, nrm: nrm, uv: uv, col: col, idx: idx, faces: faces };
    return DATA;
  }
  function buildMesh() {
    var d = buildData();
    return { pos: d.pos.slice(), nrm: d.nrm.slice(), uv: d.uv.slice(), col: d.col.slice(), idx: d.idx.slice() };
  }

  /* =====================================================================
   *  TRÌNH VẼ 3D PHẦN MỀM CHO CANVAS 2D FALLBACK
   * ===================================================================== */
  function c01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function mixc(a, b, t) { t = c01(t); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function rgbaC(c, a) { return 'rgba(' + Math.round(c01(c[0]) * 255) + ',' + Math.round(c01(c[1]) * 255) + ',' + Math.round(c01(c[2]) * 255) + ',' + (a == null ? 1 : a) + ')'; }
  function hsv(h, s, v) {
    h = ((h % 1) + 1) % 1;
    var i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
    switch (i % 6) { case 0: return [v, t, p]; case 1: return [q, v, p]; case 2: return [p, v, t]; case 3: return [p, q, v]; case 4: return [t, p, v]; default: return [v, p, q]; }
  }
  function smoothstep(a, b, x) { var t = c01((x - a) / (b - a)); return t * t * (3 - 2 * t); }

  var RD = null;
  function renderData() {
    if (RD) return RD;
    var d = buildData(), n = d.pos.length / 3, faces = d.faces, nf = faces.length, i;
    var r = {
      n: n, nf: nf, pos: d.pos, nrm: d.nrm, faces: faces,
      wx: new Float32Array(n), wy: new Float32Array(n), wz: new Float32Array(n),
      sx: new Float32Array(n), sy: new Float32Array(n), dep: new Float32Array(n),
      fz: new Float32Array(nf), fr: new Uint8Array(nf), fg: new Uint8Array(nf), fb: new Uint8Array(nf),
      hCut: new Float32Array(nf), hDis: new Float32Array(nf)
    };
    for (i = 0; i < nf; i++) {
      var f = faces[i];
      r.hCut[i] = Math.abs(Math.sin((i + 1) * 12.9898 + f.u * 78.233 + f.v * 37.719) * 43758.5453) % 1;
      r.hDis[i] = Math.abs(Math.sin((i + 1) * 4.1414 + f.u * 35.13 + f.v * 91.7) * 24634.6345) % 1;
    }
    RD = r;
    return r;
  }
  var LIGHT = vnorm([0.45, 0.62, 0.72]);
  var FILL = vnorm([-0.55, 0.15, 0.45]);

  function draw2D(ctx, w, h, time, rotX, rotY, st, customImg) {
    var R = renderData(), faces = R.faces, pos = R.pos, i, k;
    var aspect = w / Math.max(1, h);
    var cx = w * 0.5, cy = h * 0.52;
    var S = Math.min(h * 0.355, w * 0.335);
    var camZ = Math.max(4.35, 2.9 / Math.max(aspect, 0.25)), camY = 0.08;
    var cyR = Math.cos(rotY), syR = Math.sin(rotY), cxR = Math.cos(rotX), sxR = Math.sin(rotX);

    // ---- biến đổi đỉnh ----
    for (i = 0; i < R.n; i++) {
      var x0 = pos[i * 3], y0 = pos[i * 3 + 1], z0 = pos[i * 3 + 2];
      var y1 = cxR * y0 - sxR * z0, z1 = sxR * y0 + cxR * z0;
      var x2 = cyR * x0 + syR * z1, z2 = -syR * x0 + cyR * z1;
      R.wx[i] = x2; R.wy[i] = y1; R.wz[i] = z2;
      var dz = camZ - z2; if (dz < 0.25) dz = 0.25;
      var pf = camZ / dz;
      R.sx[i] = cx + x2 * pf * S;
      R.sy[i] = cy - (y1 - camY) * pf * S;
      R.dep[i] = dz;
    }

    // ---- trạng thái shader ----
    var tint = [c01(st.tint[0]), c01(st.tint[1]), c01(st.tint[2])];
    // Trên mô hình nhân vật, màu tint chỉ pha nhẹ (color grade) để giữ màu da / tóc / đồ / súng
    if (st.mesh === 'character') tint = mixc(tint, [1, 1, 1], 0.58);
    var specC = st.specColor || [1, 1, 1], rimC0 = st.rimColor || [1, 1, 1];
    var amb = Math.max(0, st.ambient || 0), floorD = c01(st.diffFloor || 0);
    var shin = Math.max(1, st.shininess || 8), specI = Math.max(0, st.specInt || 0);
    var rimPow = Math.max(0.35, st.rimPower || 4), rimStr = Math.max(0, st.rimStrength || 0) + (st.fresnel ? 0.55 : 0);
    var rimUse = st.fresnel ? mixc(rimC0, [0.35, 0.80, 1.0], 0.45) : rimC0;
    var isGlass = !!st.glass, isHolo = !!st.holo, isRainbow = !!st.rainbow, isNight = !!st.night, isSpec = !!st.spectator;
    var disT = st.dissolveOn ? c01(st.dissolve) * 1.0 : 0, cutT = st.cutout ? c01((st.cutoff - 0.5) * 1.7) : 0;
    var alphaState = st.alpha == null ? 1 : c01(st.alpha);
    var cull = st.cull || 'back';
    var spectatorC = st.spectatorColor || [0, 0, 0], disC = st.dissolveColor || [1, 0.55, 0.15];
    // vẽ 2 mặt chỉ cần cho vật trong suốt / lưới; vật đặc đóng kín thì mặt sau bị mặt trước che
    var allowBack = cull === 'off' && (isGlass || !!st.blended || alphaState < 0.99 || !!st.wire);
    var sil = new Path2D(), edgePath = null, ord = [];
    var dMin = camZ - 1.35, dMax = camZ + 1.35, NL = 44, layers = [], li0;
    for (li0 = 0; li0 < NL; li0++) layers.push([]);

    // ---- duyệt mặt: cull, chiếu sáng, màu, sắp xếp ----
    for (var fi = 0; fi < R.nf; fi++) {
      var f = faces[fi];
      var ia = f.a, ib = f.b, ic = f.c;
      var ux = R.wx[ib] - R.wx[ia], uy = R.wy[ib] - R.wy[ia], uz = R.wz[ib] - R.wz[ia];
      var vx = R.wx[ic] - R.wx[ia], vy = R.wy[ic] - R.wy[ia], vz = R.wz[ic] - R.wz[ia];
      var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      var nl = Math.hypot(nx, ny, nz); if (nl < 1e-9) continue;
      nx /= nl; ny /= nl; nz /= nl;
      var mx = (R.wx[ia] + R.wx[ib] + R.wx[ic]) / 3, my = (R.wy[ia] + R.wy[ib] + R.wy[ic]) / 3, mz = (R.wz[ia] + R.wz[ib] + R.wz[ic]) / 3;
      var vvx = -mx, vvy = camY - my, vvz = camZ - mz, vvl = Math.hypot(vvx, vvy, vvz) || 1;
      vvx /= vvl; vvy /= vvl; vvz /= vvl;
      var ndv0 = nx * vvx + ny * vvy + nz * vvz;
      var front = ndv0 > 0;
      if (cull === 'back' && !front) continue;
      if (cull === 'front' && front) continue;
      if (cull === 'off' && !front && !allowBack) continue;
      if (ndv0 < 0) { nx = -nx; ny = -ny; nz = -nz; ndv0 = -ndv0; }
      // khoét lỗ cutout / dissolve theo từng mặt
      if (cutT > 0.001 && R.hCut[fi] < cutT * 0.5) continue;
      if (disT > 0.001 && R.hDis[fi] < disT) continue;

      var ndv = ndv0;
      // silhouette (chỉ mặt hướng ra trước để winding đồng nhất)
      if (front) { sil.moveTo(R.sx[ia], R.sy[ia]); sil.lineTo(R.sx[ib], R.sy[ib]); sil.lineTo(R.sx[ic], R.sy[ic]); sil.closePath(); }

      // albedo
      var ar = f.r * tint[0], ag = f.g * tint[1], ab = f.bl * tint[2];
      if (isSpec) { ar += (spectatorC[0] - ar) * 0.74; ag += (spectatorC[1] - ag) * 0.74; ab += (spectatorC[2] - ab) * 0.74; }
      if (isHolo) {
        var scan = 0.62 + 0.38 * smoothstep(0.15, 0.75, Math.sin(my * 68 + time * 5) * 0.5 + 0.5);
        var hc = [mixc([0.22, 0.82, 1.0], tint, 0.55)[0] * (0.72 + 0.28 * Math.sin(f.u * 46 + time * 3.2)),
                  mixc([0.22, 0.82, 1.0], tint, 0.55)[1] * (0.72 + 0.28 * Math.sin(f.u * 46 + time * 3.2)),
                  mixc([0.22, 0.82, 1.0], tint, 0.55)[2] * (0.72 + 0.28 * Math.sin(f.u * 46 + time * 3.2))];
        var gl = Math.sin(my * 21 - time * 4) * 0.5 + 0.5 > 0.975 ? 1 : 0;
        ar = (ar * scan) * 0.32 + hc[0] * 0.68 + 0.6 * gl * 0.45;
        ag = (ag * scan) * 0.32 + hc[1] * 0.68 + 0.95 * gl * 0.45;
        ab = (ab * scan) * 0.32 + hc[2] * 0.68 + 1.0 * gl * 0.45;
      }
      if (st.matcap) {
        var band = smoothstep(0.085, 0.02, Math.abs((ny * 1.35 + nx * 0.65 + 0.2 + 10) % 1 - 0.5));
        var shade = 0.52 + 0.48 * smoothstep(-0.8, 0.85, ny * 0.85 + nx * 0.4 + 0.1);
        ar = (ar * shade) * (1 - band * 0.72) + 0.86 * band * 0.72;
        ag = (ag * shade) * (1 - band * 0.72) + 0.93 * band * 0.72;
        ab = (ab * shade) * (1 - band * 0.72) + 1.0 * band * 0.72;
      }
      if (st.fur) {
        var stripe = smoothstep(0.42, 0.55, (f.v * 34) % 1);
        var fm = 0.74 + 0.34 * stripe; ar *= fm; ag *= fm; ab *= fm;
      }
      if (isNight) { var nb = 0.58 + 0.22 * Math.sin(time * 2.2); ar += (f.r * tint[0]) * nb; ag += (f.g * tint[1]) * nb; ab += (f.bl * tint[2]) * nb; }
      var ndl = nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2];
      var diff = Math.max(ndl, floorD);
      var fill = Math.max(0, nx * FILL[0] + ny * FILL[1] + nz * FILL[2]) * 0.20;
      var lit = amb * 0.55 + diff * 0.95 + fill;
      var cr = ar * lit, cg = ag * lit, cb = ab * lit;
      // specular
      if (specI > 0.005) {
        var hx = LIGHT[0] + vvx, hy = LIGHT[1] + vvy, hz = LIGHT[2] + vvz, hl = Math.hypot(hx, hy, hz) || 1;
        var ndh = Math.max(0, (nx * hx + ny * hy + nz * hz) / hl);
        var sp = Math.pow(ndh, shin) * specI;
        cr += specC[0] * sp; cg += specC[1] * sp; cb += specC[2] * sp;
      }
      // rim / fresnel
      var fres = Math.pow(1 - c01(ndv), rimPow);
      if (rimStr > 0.001 || isHolo || isGlass) {
        cr += rimUse[0] * fres * rimStr; cg += rimUse[1] * fres * rimStr; cb += rimUse[2] * fres * rimStr;
      }
      if (st.pbr) { var pb = Math.pow(1 - c01(ndv), 2.2) * 0.45; cr += 0.30 * pb; cg += 0.48 * pb; cb += 0.72 * pb; }
      if (st.invincible) { var iv = 0.22 + 0.34 * fres + 0.14 * Math.sin(time * 8); cr += 1.0 * iv; cg += 0.82 * iv; cb += 0.38 * iv; }

      // tonemap + gamma
      cr = cr / (1 + cr * 0.12); cg = cg / (1 + cg * 0.12); cb = cb / (1 + cb * 0.12);
      cr = Math.pow(Math.max(cr, 0), 0.94); cg = Math.pow(Math.max(cg, 0), 0.94); cb = Math.pow(Math.max(cb, 0), 0.94);

      // cầu vồng 7 màu: đúng công thức inject dvi (o*0.30 + rainbow*(0.55+0.80*lum) + 0.05)
      if (isRainbow) {
        var psx = (R.sx[ia] + R.sx[ib] + R.sx[ic]) / 3, psy = (R.sy[ia] + R.sy[ib] + R.sy[ic]) / 3;
        var hue = (time * 0.14 + (psx + (h - psy)) * 0.0015) % 1; if (hue < 0) hue += 1;
        var rb = hsv(hue, 0.92, 1.0);
        var lum = 0.299 * cr + 0.587 * cg + 0.114 * cb;
        cr = Math.min(1, cr * 0.30 + rb[0] * (0.55 + 0.80 * lum) + 0.05);
        cg = Math.min(1, cg * 0.30 + rb[1] * (0.55 + 0.80 * lum) + 0.05);
        cb = Math.min(1, cb * 0.30 + rb[2] * (0.55 + 0.80 * lum) + 0.05);
      }

      R.fz[fi] = (R.dep[ia] + R.dep[ib] + R.dep[ic]) / 3;
      R.fr[fi] = Math.min(255, Math.round(cr * 15) * 17);
      R.fg[fi] = Math.min(255, Math.round(cg * 15) * 17);
      R.fb[fi] = Math.min(255, Math.round(cb * 15) * 17);
      ord.push(fi);
      var lix = Math.floor((R.fz[fi] - dMin) / (dMax - dMin) * NL);
      layers[lix < 0 ? 0 : lix >= NL ? NL - 1 : lix].push(fi);
      if (disT > 0.001 && R.hDis[fi] < disT + 0.05) {
        if (!edgePath) edgePath = new Path2D();
        edgePath.moveTo(R.sx[ia], R.sy[ia]); edgePath.lineTo(R.sx[ib], R.sy[ib]); edgePath.lineTo(R.sx[ic], R.sy[ic]); edgePath.closePath();
      }
    }

    // ---- vẽ ----
    ctx.clearRect(0, 0, w, h);
    var rigY = cy + S * 0.02;
    var rimA = rimStr + (st.fresnel ? 0.45 : 0);

    // quầng sáng sau lưng
    if (rimA > 0.02 || isHolo || isGlass || st.invincible || isRainbow) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      var hcol = st.invincible ? [1.0, 0.82, 0.38] : (isHolo ? [0.25, 0.85, 1.0] : rimUse);
      var ha = (st.invincible ? 0.20 : 0.10) + rimA * 0.10;
      var hg = ctx.createRadialGradient(cx, rigY, S * 0.70, cx, rigY, S * 2.1);
      hg.addColorStop(0, rgbaC(hcol, ha)); hg.addColorStop(0.55, rgbaC(hcol, ha * 0.35)); hg.addColorStop(1, rgbaC(hcol, 0));
      ctx.fillStyle = hg; ctx.fillRect(cx - S * 2.2, rigY - S * 2.2, S * 4.4, S * 4.4);
      if (isRainbow) {
        for (var q = 0; q < 7; q++) {
          var aq = time * 0.55 + q * Math.PI * 2 / 7;
          var qx = cx + Math.cos(aq) * S * 0.95, qy = rigY + Math.sin(aq) * S * 1.05;
          var rc = hsv((q / 7 + time * 0.14) % 1, 0.92, 1.0);
          var rg = ctx.createRadialGradient(qx, qy, 0, qx, qy, S * 0.95);
          rg.addColorStop(0, rgbaC(rc, 0.20)); rg.addColorStop(0.5, rgbaC(rc, 0.08)); rg.addColorStop(1, rgbaC(rc, 0));
          ctx.fillStyle = rg; ctx.fillRect(qx - S, qy - S, S * 2, S * 2);
        }
      }
      ctx.restore();
    }

    // bóng đổ dưới chân
    ctx.save();
    ctx.translate(cx, cy + S * 1.235);
    ctx.scale(1, 0.22);
    var shg = ctx.createRadialGradient(0, 0, S * 0.05, 0, 0, S * 0.78);
    shg.addColorStop(0, 'rgba(0,0,0,0.58)'); shg.addColorStop(0.6, 'rgba(0,0,0,0.26)'); shg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = shg; ctx.beginPath(); ctx.arc(0, 0, S * 0.78, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    // outline (vỏ đen phía sau, phóng nhẹ quanh tâm)
    if (st.outline && !st.wire) {
      ctx.save();
      ctx.translate(cx, rigY); ctx.scale(1.055, 1.055); ctx.translate(-cx, -rigY);
      ctx.fillStyle = 'rgb(4,5,9)'; ctx.fill(sil);
      ctx.restore();
    }

    // chế độ lưới
    if (st.wire) {
      ctx.save();
      ctx.fillStyle = 'rgba(7,11,22,0.86)'; ctx.fill(sil);
      ctx.beginPath();
      for (var wi = 0; wi < ord.length; wi++) {
        var wf = faces[ord[wi]];
        ctx.moveTo(R.sx[wf.a], R.sy[wf.a]); ctx.lineTo(R.sx[wf.b], R.sy[wf.b]);
        ctx.lineTo(R.sx[wf.c], R.sy[wf.c]); ctx.closePath();
      }
      ctx.strokeStyle = 'rgba(86,214,255,0.55)'; ctx.lineWidth = Math.max(0.6, S * 0.005); ctx.stroke();
      ctx.restore();
      return;
    }

    // vẽ theo lớp độ sâu (xa → gần); trong mỗi lớp gộp các tam giác cùng màu vào 1 lần fill
    var additive = st.blendMode === 'One One';
    var alpha = alphaState;
    if (isGlass) alpha = Math.max(0, Math.min(1, 0.34 + 0.58 * alphaState));
    else if (st.blended) alpha = Math.max(0, Math.min(1, 0.32 + 0.68 * alphaState));
    ctx.save();
    ctx.globalCompositeOperation = additive ? 'lighter' : 'source-over';
    ctx.globalAlpha = alpha;
    for (var li = NL - 1; li >= 0; li--) {
      var lay = layers[li]; if (!lay.length) continue;
      var buckets = {}, keys = [], bi, kk, fi2, fc2;
      for (bi = 0; bi < lay.length; bi++) {
        fi2 = lay[bi]; kk = (R.fr[fi2] << 16) | (R.fg[fi2] << 8) | R.fb[fi2];
        if (buckets[kk]) buckets[kk].push(fi2); else { buckets[kk] = [fi2]; keys.push(kk); }
      }
      for (bi = 0; bi < keys.length; bi++) {
        kk = keys[bi]; var grp = buckets[kk];
        ctx.fillStyle = 'rgb(' + ((kk >> 16) & 255) + ',' + ((kk >> 8) & 255) + ',' + (kk & 255) + ')';
        ctx.beginPath();
        for (var gi = 0; gi < grp.length; gi++) {
          fc2 = faces[grp[gi]];
          ctx.moveTo(R.sx[fc2.a], R.sy[fc2.a]); ctx.lineTo(R.sx[fc2.b], R.sy[fc2.b]); ctx.lineTo(R.sx[fc2.c], R.sy[fc2.c]); ctx.closePath();
        }
        ctx.fill();
      }
    }
    ctx.restore();

    // viền sáng tan biến (dissolve)
    if (edgePath) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = rgbaC(disC, 0.72 * alphaState);
      ctx.fill(edgePath);
      ctx.restore();
    }

    // ---- hiệu ứng phủ bên trong silhouette ----
    ctx.save();
    ctx.clip(sil);
    ctx.globalCompositeOperation = additive ? 'lighter' : 'source-over';
    ctx.globalAlpha = 1;
    drawOverlays2D(ctx, w, h, time, cx, cy, rigY, S, hsv, st, {
      tint: tint, base: [0.5 * tint[0], 0.5 * tint[1], 0.5 * tint[2]], specC: specC, rimUse: rimUse, rimA: rimA,
      alphaState: alphaState, additive: additive, isGlass: isGlass, isHolo: isHolo, isRainbow: isRainbow, isNight: isNight,
      specI: specI, disT: disT, cutT: cutT, customImg: customImg, R: R, faces: faces, ord: ord
    });
    ctx.restore();

    // viền sáng ngoài silhouette
    if (rimA > 0.01 || isHolo || isGlass || isRainbow) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      var strokeStyle;
      if (isRainbow) {
        if (ctx.createConicGradient) {
          strokeStyle = ctx.createConicGradient(time * 0.9, cx, rigY);
          for (var cs = 0; cs <= 7; cs++) strokeStyle.addColorStop(cs / 7, rgbaC(hsv((cs / 7 + time * 0.14) % 1, 0.92, 1.0), 0.85));
        } else {
          strokeStyle = ctx.createLinearGradient(cx - S, rigY - S, cx + S, rigY + S);
          for (var ls = 0; ls <= 7; ls++) strokeStyle.addColorStop(ls / 7, rgbaC(hsv((ls / 7 + time * 0.14) % 1, 0.92, 1.0), 0.85));
        }
        ctx.lineWidth = Math.max(1.5, S * 0.028); ctx.globalAlpha = 0.8;
      } else {
        strokeStyle = rgbaC(isHolo ? [0.45, 0.92, 1.0] : rimUse, Math.min(0.8, 0.22 + rimA * 0.3));
        ctx.lineWidth = Math.max(1, S * 0.016);
      }
      ctx.strokeStyle = strokeStyle; ctx.lineJoin = 'round'; ctx.stroke(sil);
      ctx.restore();
    }
  }

  function drawOverlays2D(ctx, w, h, time, cx, cy, rigY, S, hsv, st, E) {
    var x0 = cx - S * 0.80, y0 = rigY - S * 1.32, bw = S * 1.95, bh = S * 2.68;
    var kind = st.texKind | 0, i, g;

    // ---- họa tiết _MainTex mô phỏng ----
    if (kind === 1) {
      ctx.save(); ctx.globalCompositeOperation = 'source-over';
      var cell = S * 0.185, off = (time * 0.0) % 1;
      var ix0 = Math.floor(x0 / cell), iy0 = Math.floor(y0 / cell), ix1 = Math.ceil((x0 + bw) / cell), iy1 = Math.ceil((y0 + bh) / cell);
      for (var iy = iy0; iy < iy1; iy++) for (var ix = ix0; ix < ix1; ix++) {
        ctx.fillStyle = ((ix + iy) & 1) ? 'rgba(255,255,255,0.16)' : 'rgba(8,14,30,0.28)';
        ctx.fillRect(ix * cell, iy * cell, cell + 0.5, cell + 0.5);
      }
      ctx.strokeStyle = 'rgba(255,158,64,0.34)'; ctx.lineWidth = Math.max(1, S * 0.010);
      ctx.beginPath();
      for (ix = ix0; ix <= ix1; ix++) { ctx.moveTo(ix * cell, y0); ctx.lineTo(ix * cell, y0 + bh); }
      for (iy = iy0; iy <= iy1; iy++) { ctx.moveTo(x0, iy * cell); ctx.lineTo(x0 + bw, iy * cell); }
      ctx.stroke();
      ctx.restore();
    } else if (kind === 2) {
      ctx.save(); ctx.globalCompositeOperation = 'source-over';
      g = ctx.createRadialGradient(cx, rigY - S * 0.5, S * 0.1, cx, rigY, S * 1.45);
      g.addColorStop(0, 'rgba(255,222,184,0.30)'); g.addColorStop(0.55, 'rgba(220,160,120,0.18)'); g.addColorStop(1, 'rgba(120,66,44,0.30)');
      ctx.fillStyle = g; ctx.fillRect(x0, y0, bw, bh);
      ctx.restore();
    } else if (kind === 3) {
      ctx.save(); ctx.globalCompositeOperation = 'source-over';
      var stepF = S * 0.072;
      ctx.lineWidth = Math.max(1, S * 0.011);
      ctx.strokeStyle = 'rgba(215,230,255,0.20)'; ctx.beginPath();
      for (var fx = x0; fx < x0 + bw; fx += stepF) { ctx.moveTo(fx, y0); ctx.lineTo(fx, y0 + bh); }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(205,224,255,0.16)'; ctx.beginPath();
      for (var fy = y0; fy < y0 + bh; fy += stepF * 1.1) { ctx.moveTo(x0, fy); ctx.lineTo(x0 + bw, fy); }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(10,18,38,0.22)'; ctx.beginPath();
      for (fx = x0 + stepF * 0.5; fx < x0 + bw; fx += stepF) { ctx.moveTo(fx, y0); ctx.lineTo(fx, y0 + bh); }
      for (fy = y0 + stepF * 0.55; fy < y0 + bh; fy += stepF * 1.1) { ctx.moveTo(x0, fy); ctx.lineTo(x0 + bw, fy); }
      ctx.stroke();
      ctx.restore();
    } else if (kind === 4) {
      ctx.save(); ctx.globalCompositeOperation = 'source-over';
      g = ctx.createLinearGradient(0, rigY - S * 1.25, 0, rigY + S * 1.25);
      g.addColorStop(0, 'rgba(38,115,255,0.42)'); g.addColorStop(0.38, 'rgba(120,60,240,0.30)');
      g.addColorStop(0.68, 'rgba(217,64,242,0.34)'); g.addColorStop(1, 'rgba(255,140,38,0.44)');
      ctx.fillStyle = g; ctx.fillRect(x0, y0, bw, bh);
      ctx.restore();
    } else if (kind === 5) {
      ctx.save(); ctx.globalCompositeOperation = 'source-over';
      if (E.customImg) {
        var iw = E.customImg.naturalWidth || E.customImg.width || 1, ih = E.customImg.naturalHeight || E.customImg.height || 1;
        var th = S * 1.25, tw = th * iw / ih;
        var shift = Math.sin(time * 0.5) * S * 0.18;
        for (var tx = x0 - tw + (shift % tw); tx < x0 + bw; tx += tw) ctx.drawImage(E.customImg, tx, y0, tw, bh);
      } else {
        ctx.strokeStyle = 'rgba(111,214,255,0.34)'; ctx.lineWidth = S * 0.075;
        ctx.beginPath();
        for (var sx2 = x0 - bh; sx2 < x0 + bw; sx2 += S * 0.22) { ctx.moveTo(sx2, y0 + bh); ctx.lineTo(sx2 + bh * 0.75, y0); }
        ctx.stroke();
      }
      ctx.restore();
    }

    // ---- quét hologram ----
    if (E.isHolo) {
      ctx.save(); ctx.globalCompositeOperation = 'source-over';
      var stepH = Math.max(3, S * 0.052), shiftH = (time * S * 0.30) % stepH;
      ctx.fillStyle = 'rgba(170,245,255,0.36)';
      for (var sy2 = y0 + shiftH; sy2 < y0 + bh; sy2 += stepH) ctx.fillRect(x0, sy2, bw, stepH * 0.26);
      var gy = y0 + ((time * S * 0.50) % bh);
      ctx.fillStyle = 'rgba(225,252,255,0.34)'; ctx.fillRect(x0, gy, bw, S * 0.05);
      ctx.fillStyle = 'rgba(90,220,255,0.24)'; ctx.fillRect(x0, y0 + ((time * S * 0.28 + bh * 0.4) % bh), bw, S * 0.032);
      var scx = cx + Math.sin(time * 1.6) * S * 0.62;
      g = ctx.createLinearGradient(scx - S * 0.17, 0, scx + S * 0.17, 0);
      g.addColorStop(0, 'rgba(140,240,255,0)'); g.addColorStop(0.5, 'rgba(190,250,255,0.30)'); g.addColorStop(1, 'rgba(140,240,255,0)');
      ctx.fillStyle = g; ctx.fillRect(x0, y0, bw, bh);
      ctx.restore();
    }

    // ---- matcap bands ----
    if (st.matcap) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      var mg = ctx.createLinearGradient(0, y0, 0, y0 + bh);
      mg.addColorStop(0, 'rgba(255,255,255,0.14)'); mg.addColorStop(0.45, 'rgba(255,255,255,0)'); mg.addColorStop(1, 'rgba(4,8,20,0.20)');
      ctx.fillStyle = mg; ctx.fillRect(x0, y0, bw, bh);
      ctx.restore();
    }

    // ---- lông / fur ----
    if (st.fur) {
      ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineCap = 'round'; ctx.lineWidth = Math.max(1, S * 0.010);
      ctx.beginPath();
      for (i = 0; i < 46; i++) {
        var fx3 = cx + Math.sin(i * 2.399) * S * 0.52, fy3 = rigY - S * 1.05 + ((i * 0.618) % 1) * S * 2.15;
        var fl = S * 0.06;
        ctx.moveTo(fx3, fy3); ctx.lineTo(fx3 + Math.sin(time * 1.5 + i) * fl * 0.5, fy3 + fl);
      }
      ctx.stroke(); ctx.restore();
    }

    // ---- PBR sheen ----
    if (st.pbr) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      g = ctx.createRadialGradient(cx + S * 0.05, rigY - S * 0.1, S * 0.35, cx + S * 0.05, rigY - S * 0.1, S * 1.15);
      g.addColorStop(0, 'rgba(70,120,190,0)'); g.addColorStop(0.72, 'rgba(80,135,205,0.13)'); g.addColorStop(1, 'rgba(140,190,245,0.36)');
      ctx.fillStyle = g; ctx.fillRect(x0, y0, bw, bh);
      ctx.restore();
    }

    // ---- specular glint ----
    if (specAmt(E) > 0.005) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      var sp = c01(E.specI * 0.55);
      var hx2 = cx - S * 0.20 + Math.sin(time * 0.7) * S * 0.05, hy2 = rigY - S * 0.48;
      g = ctx.createRadialGradient(hx2, hy2, 0, hx2, hy2, S * 0.40);
      g.addColorStop(0, rgbaC(E.specC, 0.55 * sp)); g.addColorStop(0.35, rgbaC(E.specC, 0.22 * sp)); g.addColorStop(1, rgbaC(E.specC, 0));
      ctx.fillStyle = g; ctx.fillRect(x0, y0, bw, bh);
      ctx.restore();
    }

    // ---- glass ----
    if (E.isGlass) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      g = ctx.createRadialGradient(cx, rigY, S * 0.45, cx, rigY, S * 1.15);
      g.addColorStop(0, 'rgba(150,220,255,0)'); g.addColorStop(0.78, 'rgba(150,220,255,0.12)'); g.addColorStop(1, 'rgba(215,245,255,0.46)');
      ctx.fillStyle = g; ctx.fillRect(x0, y0, bw, bh);
      ctx.strokeStyle = 'rgba(225,248,255,0.30)'; ctx.lineWidth = S * 0.085;
      ctx.beginPath(); ctx.moveTo(cx - S * 0.75, rigY + S * 0.2); ctx.lineTo(cx - S * 0.05, rigY - S * 1.05); ctx.stroke();
      ctx.lineWidth = S * 0.03;
      ctx.beginPath(); ctx.moveTo(cx - S * 0.52, rigY + S * 0.05); ctx.lineTo(cx + S * 0.05, rigY - S * 0.9); ctx.stroke();
      ctx.restore();
    }

    // ---- ban đêm ----
    if (E.isNight) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      var hx3 = cx - S * 0.25, hy3 = rigY - S * 0.5;
      g = ctx.createRadialGradient(hx3, hy3, 0, hx3, hy3, S * 1.4);
      var np = 0.10 + 0.04 * Math.sin(time * 2.2);
      g.addColorStop(0, rgbaC(E.tint, np)); g.addColorStop(1, rgbaC(E.tint, 0));
      ctx.fillStyle = g; ctx.fillRect(x0, y0, bw, bh);
      ctx.restore();
    }

    // ---- invincible ----
    if (st.invincible) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(255,205,90,' + (0.09 + 0.06 * Math.sin(time * 8)) + ')';
      ctx.fillRect(x0, y0, bw, bh);
      ctx.restore();
    }

    // ---- cầu vồng 7 màu: dải sáng + quét sáng ----
    if (E.isRainbow) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      g = ctx.createLinearGradient(x0, 0, x0 + bw, 0);
      for (i = 0; i <= 7; i++) g.addColorStop(i / 7, rgbaC(hsv(((i / 7) + time * 0.14) % 1, 0.92, 1.0), 0.16));
      ctx.fillStyle = g; ctx.fillRect(x0, y0, bw, bh);
      var rbx = cx + Math.sin(time * 0.85) * S * 0.7;
      g = ctx.createLinearGradient(rbx - S * 0.38, 0, rbx + S * 0.38, 0);
      g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,255,255,0.22)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.fillRect(x0, y0, bw, bh);
      ctx.restore();
    }
  }
  function specAmt(E) { return Math.max(0, E.specI || 0); }

  return { buildMesh: buildMesh, draw2D: draw2D };
})();
