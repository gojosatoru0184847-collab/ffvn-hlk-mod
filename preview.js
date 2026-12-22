/* FFVN Shader Maker — preview.js
 * Trinh xem truoc: WebGL1 (chinh) + Canvas 2D fallback (khi WebGL khong kha dung).
 * Day la MO PHONG theo tham so, KHONG phai GLSL goc cua game.
 */
window.ShaderPreview = (function () {
  'use strict';

  var canvas = null, gl = null, prog = null, ok = false, mode = 'none';
  var ctx2d = null;
  var uni = {}, attr = {};
  var tex = null, customTex = null, hasCustomTex = false, customImg = null;
  var meshes = {}, curMesh = null, curMeshName = '';
  var W = 1, H = 1;
  var rotX = -0.12, rotY = 0.28;
  var dragging = false, lastX = 0, lastY = 0, velY = 0;
  var time = 0, lastNow = 0, frames = 0, fpsT = 0;
  var statCb = null, loseHandler = null, rafOn = false, boundCanvas = null, resizeObs = null, resizeWinBound = false;
  var state = {
    mesh: 'sphere', outline: false, wire: false, cull: 'back', texKind: 0,
    tint: [1, 1, 1], specColor: [1, 1, 1], specInt: 0, shininess: 0.08,
    rimColor: [1, 1, 1], rimPower: 4, rimStrength: 0, fresnel: 0,
    ambient: 0.25, diffFloor: 0, cutoff: 0.5, cutout: 0, dissolve: 0.35, dissolveOn: 0,
    dissolveColor: [1, 0.55, 0.15], holo: 0, matcap: 0, glass: 0, fur: 0, night: 0,
    spectator: 0, spectatorColor: [0, 0, 0], invincible: 0, blended: 0, spin: true,
    blendMode: 'Opaque', alpha: 1, pbr: 0, rainbow: false
  };
  var camDist = 4.35;

  /* =====================================================================
   *  WEBGL
   * ===================================================================== */
  var VS = [
    'attribute vec3 aPos;',
    'attribute vec3 aNormal;',
    'attribute vec2 aUV;',
    'attribute vec3 aCol;',
    'uniform mat4 uModel, uView, uProj;',
    'uniform mat3 uNormalMat;',
    'uniform float uOutline;',
    'varying vec3 vNormal;',
    'varying vec3 vWorld;',
    'varying vec2 vUV;',
    'varying vec3 vCol;',
    'void main(){',
    '  vec3 p = aPos + aNormal * (uOutline * 0.055);',
    '  vec4 wp = uModel * vec4(p, 1.0);',
    '  vWorld = wp.xyz;',
    '  vNormal = normalize(uNormalMat * aNormal);',
    '  vUV = aUV;',
    '  vCol = aCol;',
    '  gl_Position = uProj * uView * wp;',
    '}'
  ].join('\n');

  var FS = [
    '#ifdef GL_FRAGMENT_PRECISION_HIGH',
    'precision highp float;',
    '#else',
    'precision mediump float;',
    '#endif',
    'varying vec3 vNormal;',
    'varying vec3 vWorld;',
    'varying vec2 vUV;',
    'varying vec3 vCol;',
    'uniform vec3 uCam;',
    'uniform float uTime;',
    'uniform float uOutline;',
    'uniform float uWire;',
    'uniform vec3 uTint;',
    'uniform vec3 uSpecColor;',
    'uniform vec3 uRimColor;',
    'uniform vec3 uDissolveColor;',
    'uniform vec3 uSpectatorColor;',
    'uniform float uAmbient, uDiffFloor, uSpecInt, uShininess;',
    'uniform float uRimPower, uRimStrength, uCutoff, uDissolve;',
    'uniform float uCutout, uDissolveOn, uHolo, uFresnelOn, uMatcap;',
    'uniform float uGlass, uFur, uNight, uSpectator, uInvincible;',
    'uniform float uAlpha, uPbr;',
    'uniform float uRainbow;',
    'uniform float uTexKind;',
    'uniform sampler2D uTex;',
    '',
    'vec3 hsv2rgb(vec3 c){',
    '  vec3 p = abs(fract(c.xxx + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);',
    '  return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);',
    '}',
    'float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }',
    'float vnoise(vec2 p){',
    '  vec2 i = floor(p), f = fract(p);',
    '  vec2 u = f * f * (3.0 - 2.0 * f);',
    '  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),',
    '             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);',
    '}',
    'float fbm(vec2 p){',
    '  float s = 0.0, a = 0.5;',
    '  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; }',
    '  return s;',
    '}',
    '',
    'vec3 patternTex(float kind, vec2 uv){',
    '  if (kind > 4.5) return texture2D(uTex, uv).rgb;',
    '  if (kind > 3.5) {',
    '    float g = clamp(uv.y, 0.0, 1.0);',
    '    vec3 a = vec3(0.15, 0.45, 1.0), b = vec3(0.85, 0.25, 0.95), c = vec3(1.0, 0.55, 0.15);',
    '    vec3 col = mix(a, b, smoothstep(0.0, 0.55, g));',
    '    return mix(col, c, smoothstep(0.5, 1.0, g) * 0.8);',
    '  }',
    '  if (kind > 2.5) {',
    '    float w = 0.5 + 0.5 * sin(uv.x * 190.0 + sin(uv.y * 150.0) * 1.6) * sin(uv.y * 170.0);',
    '    float w2 = 0.5 + 0.5 * sin((uv.x + uv.y) * 120.0);',
    '    float weave = 0.72 + 0.16 * w + 0.12 * w2;',
    '    return vec3(0.46, 0.56, 0.78) * weave;',
    '  }',
    '  if (kind > 1.5) {',
    '    float sp = fbm(uv * 26.0) * 0.08;',
    '    vec3 base = mix(vec3(0.93, 0.72, 0.56), vec3(0.80, 0.56, 0.42), uv.y * 0.7 + sp);',
    '    return base + sp * 0.4;',
    '  }',
    '  if (kind > 0.5) {',
    '    vec2 g = floor(uv * 10.0);',
    '    float chk = mod(g.x + g.y, 2.0);',
    '    vec3 col = mix(vec3(0.80, 0.84, 0.93), vec3(0.42, 0.48, 0.62), chk);',
    '    vec2 f = fract(uv * 10.0);',
    '    float line = smoothstep(0.045, 0.0, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)));',
    '    col = mix(col, vec3(1.0, 0.62, 0.25), line * 0.65);',
    '    return col;',
    '  }',
    '  return vec3(0.94, 0.94, 0.95);',
    '}',
    '',
    'void main(){',
    '  if (uOutline > 0.5) { gl_FragColor = vec4(0.015, 0.015, 0.025, 1.0); return; }',
    '  vec3 N = normalize(vNormal);',
    '  if (!gl_FrontFacing) N = -N;',
    '  vec3 V = normalize(uCam - vWorld);',
    '  if (uWire > 0.5) {',
    '    float wl = 0.55 + 0.45 * max(dot(N, V), 0.0);',
    '    gl_FragColor = vec4(vec3(0.25, 0.85, 1.0) * wl, 1.0);',
    '    return;',
    '  }',
    '  vec3 L = normalize(vec3(0.45, 0.62, 0.72));',
    '  vec4 texel = vec4(patternTex(uTexKind, vUV), 1.0);',
    '  if (uCutout > 0.5) {',
    '    float a = 0.56 + 0.44 * fbm(vUV * 13.0 + 5.3);',
    '    if (a < uCutoff) discard;',
    '  }',
    '  float disEdge = 0.0;',
    '  if (uDissolveOn > 0.5) {',
    '    float d = fbm(vUV * 5.0 + vec2(1.7, 9.2));',
    '    if (d < uDissolve) discard;',
    '    disEdge = 1.0 - smoothstep(0.0, 0.055, d - uDissolve);',
    '  }',
    '  float scan = 1.0;',
    '  vec3 albedo = texel.rgb * uTint * vCol;',
    '  if (uHolo > 0.5) {',
    '    scan = 0.62 + 0.38 * smoothstep(0.15, 0.75, sin(vWorld.y * 68.0 + uTime * 5.0) * 0.5 + 0.5);',
    '    float glitch = step(0.975, sin(vWorld.y * 21.0 - uTime * 4.0) * 0.5 + 0.5);',
    '    vec3 holoCol = mix(vec3(0.22, 0.82, 1.0), uTint, 0.55) * (0.72 + 0.28 * sin(vUV.x * 46.0 + uTime * 3.2));',
    '    albedo = mix(albedo, holoCol, 0.68);',
    '    albedo += vec3(0.6, 0.95, 1.0) * glitch * 0.45;',
    '  }',
    '  albedo *= scan;',
    '  if (uSpectator > 0.5) albedo = mix(albedo, uSpectatorColor, 0.74);',
    '  if (uMatcap > 0.5) {',
    '    float band = smoothstep(0.085, 0.02, abs(fract(N.y * 1.35 + N.x * 0.65 + 0.2) - 0.5));',
    '    float shade = 0.52 + 0.48 * smoothstep(-0.8, 0.85, N.y * 0.85 + N.x * 0.4 + 0.1);',
    '    albedo = mix(albedo * shade, vec3(0.86, 0.93, 1.0), band * 0.72);',
    '  }',
    '  if (uFur > 0.5) {',
    '    float stripe = smoothstep(0.42, 0.55, fract(vUV.y * 34.0 + vnoise(vUV * 24.0) * 0.75));',
    '    albedo *= 0.74 + 0.34 * stripe;',
    '  }',
    '  float ndl = dot(N, L);',
    '  float diff = max(ndl, uDiffFloor);',
    '  vec3 col = albedo * (uAmbient * 0.55 + diff * 0.95);',
    '  float fill = max(dot(N, normalize(vec3(-0.55, 0.15, 0.45))), 0.0) * 0.20;',
    '  col += albedo * fill;',
    '  vec3 Hv = normalize(L + V);',
    '  float spec = pow(max(dot(N, Hv), 0.0), uShininess) * uSpecInt;',
    '  col += uSpecColor * spec;',
    '  float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), max(uRimPower, 0.35));',
    '  col += uRimColor * fres * uRimStrength;',
    '  if (uPbr > 0.5) col += vec3(0.30, 0.48, 0.72) * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.2) * 0.45;',
    '  if (uFresnelOn > 0.5) {',
    '    vec3 fc = mix(uRimColor, vec3(0.35, 0.80, 1.0), 0.45);',
    '    col += fc * fres * 1.55;',
    '  }',
    '  col += uDissolveColor * disEdge * 2.2;',
    '  if (uNight > 0.5) col += albedo * (0.58 + 0.22 * sin(uTime * 2.2));',
    '  if (uInvincible > 0.5) col += vec3(1.0, 0.82, 0.38) * (0.22 + 0.34 * fres + 0.14 * sin(uTime * 8.0));',
    '  float alpha = uAlpha;',
    '  if (uGlass > 0.5) alpha = clamp((0.30 + 0.62 * fres + spec * 0.6) * uAlpha, 0.0, 1.0);',
    '  col = col / (1.0 + col * 0.12);',
    '  vec3 o = pow(max(col, 0.0), vec3(0.94));',
    '  if (uRainbow > 0.5) {',
    '    float hue = fract(uTime * 0.14 + (gl_FragCoord.x + gl_FragCoord.y) * 0.0015);',
    '    vec3 c = hsv2rgb(vec3(hue, 0.92, 1.0));',
    '    float lum = dot(o, vec3(0.299, 0.587, 0.114));',
    '    o = clamp(o * 0.30 + c * (0.55 + 0.80 * lum) + vec3(0.05), 0.0, 1.0);',
    '  }',
    '  gl_FragColor = vec4(o, alpha);',
    '}'
  ].join('\n');

  /* ---------------- Geometry ---------------- */
  function buildMesh(pos, nrm, uv, idx, col) {
    var wire = [];
    for (var i = 0; i < idx.length; i += 3) {
      var a = idx[i], b = idx[i + 1], c = idx[i + 2];
      wire.push(a, b, b, c, c, a);
    }
    var vcol;
    if (col && col.length === pos.length) vcol = new Float32Array(col);
    else { vcol = new Float32Array(pos.length); for (i = 0; i < vcol.length; i++) vcol[i] = 1; }
    return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), uv: new Float32Array(uv), col: vcol, idx: new Uint16Array(idx), wire: new Uint16Array(wire), count: idx.length, wcount: wire.length, buffers: null };
  }

  function makeSphere(R, stacks, slices) {
    var pos = [], nrm = [], uv = [], idx = [];
    for (var i = 0; i <= stacks; i++) {
      var v = i / stacks, phi = v * Math.PI;
      var sp = Math.sin(phi), cp = Math.cos(phi);
      for (var j = 0; j <= slices; j++) {
        var u = j / slices, th = u * Math.PI * 2;
        var x = sp * Math.cos(th), y = cp, z = sp * Math.sin(th);
        pos.push(x * R, y * R, z * R); nrm.push(x, y, z); uv.push(u, 1 - v);
      }
    }
    for (i = 0; i < stacks; i++) for (var j2 = 0; j2 < slices; j2++) {
      var a = i * (slices + 1) + j2, b = a + slices + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
    return buildMesh(pos, nrm, uv, idx);
  }

  function makeCapsule(R, halfLen, slices) {
    var rows = [];
    var capSteps = 10, cylSteps = 12, a, t, ang;
    for (a = 0; a <= capSteps; a++) { ang = (a / capSteps) * Math.PI / 2; rows.push({ y: halfLen + Math.cos(ang) * R, r: Math.sin(ang) * R, ny: Math.cos(ang), nr: Math.sin(ang) }); }
    for (t = 1; t < cylSteps; t++) { rows.push({ y: halfLen - (2 * halfLen) * (t / cylSteps), r: R, ny: 0, nr: 1 }); }
    for (a = 0; a <= capSteps; a++) { ang = (a / capSteps) * Math.PI / 2; rows.push({ y: -halfLen - Math.sin(ang) * R, r: Math.cos(ang) * R, ny: -Math.sin(ang), nr: Math.cos(ang) }); }
    var pos = [], nrm = [], uv = [], idx = [];
    var nR = rows.length - 1;
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      for (var j = 0; j <= slices; j++) {
        var u = j / slices, th = u * Math.PI * 2, cs = Math.cos(th), sn = Math.sin(th);
        pos.push(row.r * cs, row.y, row.r * sn);
        nrm.push(row.nr * cs, row.ny, row.nr * sn);
        uv.push(u, 1 - i / nR);
      }
    }
    for (i = 0; i < nR; i++) for (var j2 = 0; j2 < slices; j2++) {
      var p = i * (slices + 1) + j2, q = p + slices + 1;
      idx.push(p, p + 1, q, p + 1, q + 1, q);
    }
    return buildMesh(pos, nrm, uv, idx);
  }

  function makeTorus(R, r, segU, segV) {
    var pos = [], nrm = [], uv = [], idx = [];
    for (var i = 0; i <= segV; i++) {
      var v = i / segV, cv = Math.cos(v * Math.PI * 2), sv = Math.sin(v * Math.PI * 2);
      for (var j = 0; j <= segU; j++) {
        var uu = j / segU, cu = Math.cos(uu * Math.PI * 2), su = Math.sin(uu * Math.PI * 2);
        pos.push((R + r * cv) * cu, r * sv, (R + r * cv) * su);
        nrm.push(cv * cu, sv, cv * su);
        uv.push(uu * 2, v);
      }
    }
    for (i = 0; i < segV; i++) for (var j2 = 0; j2 < segU; j2++) {
      var p = i * (segU + 1) + j2, q = p + segU + 1;
      idx.push(p, q, p + 1, p + 1, q, q + 1);
    }
    return buildMesh(pos, nrm, uv, idx);
  }

  function uploadMesh(m) {
    if (!gl) return;
    if (!m.buffers) {
      function buf(data, target) {
        var b = gl.createBuffer(); gl.bindBuffer(target || gl.ARRAY_BUFFER, b); gl.bufferData(target || gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b;
      }
      m.buffers = { pos: buf(m.pos), nrm: buf(m.nrm), uv: buf(m.uv), col: buf(m.col), idx: buf(m.idx, gl.ELEMENT_ARRAY_BUFFER), wire: buf(m.wire, gl.ELEMENT_ARRAY_BUFFER) };
    }
    curMesh = m;
  }

  /* ---------------- Matrices ---------------- */
  function mat4Perspective(fovy, aspect, near, far) {
    var f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
  }
  function mat4LookAt(eye, center, up) {
    var zx = eye[0] - center[0], zy = eye[1] - center[1], zz = eye[2] - center[2];
    var zl = Math.hypot(zx, zy, zz); zx /= zl; zy /= zl; zz /= zl;
    var xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
    var xl = Math.hypot(xx, xy, xz); xx /= xl; xy /= xl; xz /= xl;
    var yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    return new Float32Array([
      xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
      -(xx * eye[0] + xy * eye[1] + xz * eye[2]), -(yx * eye[0] + yy * eye[1] + yz * eye[2]), -(zx * eye[0] + zy * eye[1] + zz * eye[2]), 1
    ]);
  }
  // R = Ry(ry) * Rx(rx), column-major
  function mat4RotXY(rx, ry) {
    var cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry);
    return new Float32Array([
      cy, 0, -sy, 0,
      sy * sx, cx, cy * sx, 0,
      sy * cx, -sx, cy * cx, 0,
      0, 0, 0, 1
    ]);
  }
  function mat3FromMat4(m) {
    return new Float32Array([m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]]);
  }

  /* ---------------- GL helpers ---------------- */
  function compile(type, src) {
    var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      console.error('Shader compile error:', gl.getShaderInfoLog(s));
      return null;
    }
    return s;
  }

  function makeSolidTex() {
    var t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    tex = t;
  }

  function resizeGL() {
    if (!canvas || !gl || mode !== 'webgl') return;
    var rect = canvas.getBoundingClientRect();
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.max(2, Math.round(rect.width * dpr)), h = Math.max(2, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    W = w; H = h;
    gl.viewport(0, 0, W, H);
    if (prog) {
      var aspect = W / H;
      var fov = aspect < 1 ? 0.72 : 0.58;
      camDist = Math.max(4.35, 2.9 / Math.max(aspect, 0.25));
      if (uni.uProj) gl.uniformMatrix4fv(uni.uProj, false, mat4Perspective(fov, aspect, 0.1, 50));
    }
  }

  function drawPass(isOutline) {
    if (!gl || !curMesh) return;
    var cam = [0, 0.1, camDist];
    var model = mat4RotXY(rotX, rotY);
    var view = mat4LookAt(cam, [0, 0, 0], [0, 1, 0]);
    gl.uniformMatrix4fv(uni.uModel, false, model);
    gl.uniformMatrix4fv(uni.uView, false, view);
    gl.uniformMatrix3fv(uni.uNormalMat, false, mat3FromMat4(model));
    gl.uniform3fv(uni.uCam, cam);
    gl.uniform1f(uni.uTime, time);
    gl.uniform1f(uni.uOutline, isOutline ? (curMeshName === 'character' ? 0.42 : 1) : 0);

    var m = curMesh;
    gl.bindBuffer(gl.ARRAY_BUFFER, m.buffers.pos); gl.enableVertexAttribArray(attr.aPos); gl.vertexAttribPointer(attr.aPos, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, m.buffers.nrm); gl.enableVertexAttribArray(attr.aNormal); gl.vertexAttribPointer(attr.aNormal, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, m.buffers.uv); gl.enableVertexAttribArray(attr.aUV); gl.vertexAttribPointer(attr.aUV, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, m.buffers.col); gl.enableVertexAttribArray(attr.aCol); gl.vertexAttribPointer(attr.aCol, 3, gl.FLOAT, false, 0, 0);

    if (!isOutline && state.wire) {
      gl.uniform1f(uni.uWire, 1);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.buffers.wire);
      gl.drawElements(gl.LINES, m.wcount, gl.UNSIGNED_SHORT, 0);
      return;
    }
    gl.uniform1f(uni.uWire, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.buffers.idx);
    gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0);
  }

  function drawGL() {
    if (!gl || !curMesh) return;
    resizeGL();
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
    gl.disable(gl.BLEND);
    if (state.cull === 'off') gl.disable(gl.CULL_FACE);
    else { gl.enable(gl.CULL_FACE); gl.cullFace(state.cull === 'front' ? gl.FRONT : gl.BACK); }

    var tc = state.tint;
    if (curMeshName === 'character') tc = [tc[0] + (1 - tc[0]) * 0.58, tc[1] + (1 - tc[1]) * 0.58, tc[2] + (1 - tc[2]) * 0.58];
    if (uni.uTint) gl.uniform3fv(uni.uTint, tc);
    if (uni.uSpecColor) gl.uniform3fv(uni.uSpecColor, state.specColor);
    if (uni.uRimColor) gl.uniform3fv(uni.uRimColor, state.rimColor);
    if (uni.uDissolveColor) gl.uniform3fv(uni.uDissolveColor, state.dissolveColor);
    if (uni.uSpectatorColor) gl.uniform3fv(uni.uSpectatorColor, state.spectatorColor);
    gl.uniform1f(uni.uAmbient, state.ambient);
    gl.uniform1f(uni.uDiffFloor, state.diffFloor);
    gl.uniform1f(uni.uSpecInt, state.specInt);
    gl.uniform1f(uni.uShininess, state.shininess);
    gl.uniform1f(uni.uRimPower, state.rimPower);
    gl.uniform1f(uni.uRimStrength, state.rimStrength);
    gl.uniform1f(uni.uCutoff, state.cutoff);
    gl.uniform1f(uni.uDissolve, state.dissolve);
    gl.uniform1f(uni.uCutout, state.cutout ? 1 : 0);
    gl.uniform1f(uni.uDissolveOn, state.dissolveOn ? 1 : 0);
    gl.uniform1f(uni.uHolo, state.holo ? 1 : 0);
    gl.uniform1f(uni.uFresnelOn, state.fresnel ? 1 : 0);
    gl.uniform1f(uni.uMatcap, state.matcap ? 1 : 0);
    gl.uniform1f(uni.uGlass, state.glass ? 1 : 0);
    gl.uniform1f(uni.uFur, state.fur ? 1 : 0);
    gl.uniform1f(uni.uNight, state.night ? 1 : 0);
    gl.uniform1f(uni.uSpectator, state.spectator ? 1 : 0);
    gl.uniform1f(uni.uInvincible, state.invincible ? 1 : 0);
    gl.uniform1f(uni.uAlpha, state.alpha == null ? 1 : state.alpha);
    gl.uniform1f(uni.uPbr, state.pbr ? 1 : 0);
    gl.uniform1f(uni.uRainbow, state.rainbow ? 1 : 0);
    gl.uniform1f(uni.uTexKind, state.texKind);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, hasCustomTex ? customTex : tex);
    gl.uniform1i(uni.uTex, 0);

    var outlineOn = state.outline && !state.wire;
    if (outlineOn) {
      gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT); gl.depthMask(true); gl.disable(gl.BLEND);
      drawPass(true);
      gl.cullFace(gl.BACK);
      if (state.cull === 'off') gl.disable(gl.CULL_FACE);
      else if (state.cull === 'front') gl.cullFace(gl.FRONT);
    }
    var blendMode = state.glass ? 'SrcAlpha OneMinusSrcAlpha' : (state.blendMode || 'Opaque');
    if (state.glass || blendMode !== 'Opaque') {
      gl.enable(gl.BLEND); gl.depthMask(false);
      if (blendMode === 'One One') gl.blendFunc(gl.ONE, gl.ONE);
      else if (blendMode === 'SrcAlpha One') gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      else if (blendMode === 'One OneMinusSrcAlpha') gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      else gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      drawPass(false);
      gl.depthMask(true); gl.disable(gl.BLEND);
    } else {
      drawPass(false);
    }
  }

  /* =====================================================================
   *  CANVAS 2D FALLBACK
   * ===================================================================== */
  var spots = null;
  function getSpots() {
    if (spots) return spots;
    spots = [];
    var seed = 987654321;
    function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
    for (var i = 0; i < 110; i++) {
      spots.push({
        lat: Math.asin(rnd() * 2 - 1), lon: rnd() * Math.PI * 2,
        r: 0.032 + rnd() * 0.06, n: rnd()
      });
    }
    return spots;
  }
  function c01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function mix3(a, b, t) { t = c01(t); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function rgba(c, a) {
    return 'rgba(' + Math.round(c01(c[0]) * 255) + ',' + Math.round(c01(c[1]) * 255) + ',' + Math.round(c01(c[2]) * 255) + ',' + (a == null ? 1 : a) + ')';
  }

  // Chieu mot diem (lat, lon) tren mat cau xoay theo phase ra toa do 2D
  function projPoint(lat, lon, phase, cx, cy, R) {
    var cl = Math.cos(lat), sl = Math.sin(lat), lo = lon + phase;
    return { x: cx + R * cl * Math.sin(lo), y: cy - R * sl, z: cl * Math.cos(lo) };
  }

  function drawGlobeQuad(ctx, cx, cy, R, lat0, lat1, lon0, lon1, phase, colorFn) {
    var a = projPoint(lat0, lon0, phase, cx, cy, R), b = projPoint(lat0, lon1, phase, cx, cy, R);
    var c = projPoint(lat1, lon1, phase, cx, cy, R), d = projPoint(lat1, lon0, phase, cx, cy, R);
    if (a.z <= 0.03 || b.z <= 0.03 || c.z <= 0.03 || d.z <= 0.03) return;
    var z = (a.z + b.z + c.z + d.z) / 4;
    ctx.fillStyle = colorFn(z, (lat0 + lat1) / 2, (lon0 + lon1) / 2);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.closePath(); ctx.fill();
  }

  function drawLatLine(ctx, cx, cy, R, lat, phase, steps) {
    ctx.beginPath();
    var started = false;
    for (var i = 0; i <= steps; i++) {
      var lon = -Math.PI + (i / steps) * Math.PI * 2;
      var p = projPoint(lat, lon, phase, cx, cy, R);
      if (p.z > 0.02) {
        if (!started) { ctx.moveTo(p.x, p.y); started = true; } else ctx.lineTo(p.x, p.y);
      } else started = false;
    }
    ctx.stroke();
  }
  function drawLonLine(ctx, cx, cy, R, lon, phase, steps) {
    ctx.beginPath();
    var started = false;
    for (var i = 0; i <= steps; i++) {
      var lat = -Math.PI / 2 + (i / steps) * Math.PI;
      var p = projPoint(lat, lon, phase, cx, cy, R);
      if (p.z > 0.02) {
        if (!started) { ctx.moveTo(p.x, p.y); started = true; } else ctx.lineTo(p.x, p.y);
      } else started = false;
    }
    ctx.stroke();
  }

  function resize2D() {
    if (!canvas || mode !== '2d') return;
    var rect = canvas.getBoundingClientRect();
    var r = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.max(2, Math.round(rect.width * r)), h = Math.max(2, Math.round(rect.height * r));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    W = w; H = h;
  }

  function draw2D() {
    var ctx = ctx2d; if (!ctx || !canvas) return;
    resize2D();
    if (state.mesh === 'character' && window.FFVNCharacter && window.FFVNCharacter.draw2D) {
      window.FFVNCharacter.draw2D(ctx, W, H, time, rotX, rotY, state, customImg);
      return;
    }
    var w = W, h = H;
    ctx.clearRect(0, 0, w, h);

    var breath = 1 + 0.012 * Math.sin(time * 1.25);
    var R = Math.min(w, h) * 0.295 * breath;
    var cx = w * 0.5, cy = h * 0.49;
    var phase = rotY;
    var t = state.tint;
    var isGlass = !!state.glass;
    var isHolo = !!state.holo;
    var alphaState = state.alpha == null ? 1 : c01(state.alpha);
    var additive = state.blendMode === 'One One';

    // ---- mau sac ----
    var tint = [c01(t[0]), c01(t[1]), c01(t[2])];
    if (isHolo) tint = mix3(tint, [0.20, 0.82, 1.0], 0.62);
    if (state.spectator) tint = mix3(tint, state.spectatorColor, 0.74);
    var amb = Math.max(0, state.ambient);
    var lift = c01(state.diffFloor);
    var lum = Math.max(0.24, Math.min(1.35, 0.40 + amb * 0.42));
    var base = [tint[0] * lum, tint[1] * lum, tint[2] * lum];
    var hi = [Math.min(1, base[0] * 1.25 + 0.30), Math.min(1, base[1] * 1.25 + 0.30), Math.min(1, base[2] * 1.25 + 0.30)];
    if (isHolo) { hi = [0.62, 0.96, 1.0]; base = mix3(base, [0.16, 0.55, 0.72], 0.45); }
    var lo = [base[0] * 0.22, base[1] * 0.22, base[2] * 0.22];
    lo = mix3(lo, [base[0] * 0.88, base[1] * 0.88, base[2] * 0.88], lift * 0.85);
    if (state.night) {
      base = [Math.min(1, base[0] * 1.25 + 0.05), Math.min(1, base[1] * 1.25 + 0.05), Math.min(1, base[2] * 1.25 + 0.05)];
    }
    var rim = state.rimColor;
    var rimA = state.rimStrength + (state.fresnel ? 0.45 : 0);
    var rimCol = state.fresnel ? mix3(rim, [0.35, 0.80, 1.0], 0.45) : rim;

    // diem sang chay theo goc xoay
    var swing = Math.cos(phase * 0.9 + 0.3);
    var hx = cx + (swing * 0.30 - 0.06) * R;
    var hy = cy - 0.36 * R + Math.sin(phase * 1.3) * 0.06 * R + Math.max(-1, Math.min(1, rotX + 0.18)) * 0.14 * R;

    // ---- quang halo phia sau ----
    if (rimA > 0.02 || isHolo || isGlass || state.invincible) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      var haloCol = state.invincible ? [1.0, 0.82, 0.38] : (isHolo ? [0.25, 0.85, 1.0] : rimCol);
      var ha = (state.invincible ? 0.20 : 0.10) + rimA * 0.10;
      var hg = ctx.createRadialGradient(cx, cy, R * 0.72, cx, cy, R * 1.75);
      hg.addColorStop(0, rgba(haloCol, ha)); hg.addColorStop(0.55, rgba(haloCol, ha * 0.35)); hg.addColorStop(1, rgba(haloCol, 0));
      ctx.fillStyle = hg; ctx.fillRect(cx - R * 1.8, cy - R * 1.8, R * 3.6, R * 3.6);
      ctx.restore();
    }

    // ---- bong do duoi chan ----
    ctx.save();
    var sy = cy + R * 1.2;
    ctx.translate(cx, sy); ctx.scale(1, 0.2);
    var shg = ctx.createRadialGradient(0, 0, R * 0.05, 0, 0, R * 1.05);
    shg.addColorStop(0, 'rgba(0,0,0,0.55)'); shg.addColorStop(0.6, 'rgba(0,0,0,0.25)'); shg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = shg; ctx.beginPath(); ctx.arc(0, 0, R * 1.05, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    // ---- outline (ve truoc, nam sau khoi cau) ----
    if (state.outline && !state.wire) {
      ctx.save();
      ctx.fillStyle = 'rgba(3,4,8,0.96)';
      ctx.beginPath(); ctx.arc(cx, cy, R * 1.075, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.07)'; ctx.lineWidth = Math.max(1, R * 0.012);
      ctx.beginPath(); ctx.arc(cx, cy, R * 1.11, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }

    // ---- thanh hinh cau ----
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.closePath();
    ctx.clip();

    if (state.wire) {
      ctx.fillStyle = 'rgba(7,11,22,0.92)'; ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);
      ctx.strokeStyle = 'rgba(79,216,255,0.85)'; ctx.lineWidth = Math.max(1, R * 0.008);
      var wl;
      for (wl = -1.2; wl <= 1.21; wl += 0.4) drawLatLine(ctx, cx, cy, R, wl, phase, 44);
      for (wl = 0; wl < Math.PI * 2; wl += Math.PI / 8) drawLonLine(ctx, cx, cy, R, wl, phase, 36);
      ctx.restore();
      return;
    }

    // gradient nen cua cau
    var bg = ctx.createRadialGradient(hx, hy, R * 0.04, cx, cy, R * 1.16);
    bg.addColorStop(0, rgba(hi)); bg.addColorStop(0.42, rgba(base)); bg.addColorStop(1, rgba(lo));
    var fillA = 1;
    if (isGlass) fillA = 0.30 + 0.62 * alphaState;
    else if (additive) fillA = Math.max(0.30, 0.86 * alphaState);
    else if (state.blended) fillA = 0.28 + 0.72 * alphaState;
    if (additive) ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = fillA;
    ctx.fillStyle = bg; ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);
    ctx.globalAlpha = 1;

    // ---- hoa tiet _MainTex mo phong ----
    var kind = state.texKind | 0;
    if (kind === 1) {
      var latStep = 22 * Math.PI / 180, lonStep = 24 * Math.PI / 180;
      for (var la = -Math.PI / 2 + 0.14; la < Math.PI / 2 - 0.1; la += latStep) {
        var rowI = Math.round((la + Math.PI / 2) / latStep);
        for (var lo2 = 0; lo2 < Math.PI * 2; lo2 += lonStep) {
          var colI = Math.round(lo2 / lonStep);
          var lightCell = (rowI + colI) % 2 === 0;
          drawGlobeQuad(ctx, cx, cy, R, la, la + latStep, lo2, lo2 + lonStep, phase, (function (lc) {
            return function (z) {
              return lc ? 'rgba(255,255,255,' + (0.16 + 0.38 * z) + ')' : 'rgba(14,20,36,' + (0.22 + 0.46 * z) + ')';
            };
          })(lightCell));
        }
      }
      // duong ke o vuong mau cam nhu preview WebGL
      ctx.save();
      ctx.strokeStyle = 'rgba(255,158,64,0.35)'; ctx.lineWidth = Math.max(1, R * 0.01);
      for (var l2 = -Math.PI / 2 + 0.14; l2 < Math.PI / 2; l2 += latStep) drawLatLine(ctx, cx, cy, R, l2, phase, 50);
      for (var l3 = 0; l3 < Math.PI * 2; l3 += lonStep) drawLonLine(ctx, cx, cy, R, l3, phase, 34);
      ctx.restore();
    } else if (kind === 2) {
      ctx.save();
      var sg = ctx.createLinearGradient(cx, cy - R, cx, cy + R);
      sg.addColorStop(0, 'rgba(255,220,190,0.34)'); sg.addColorStop(1, 'rgba(150,92,62,0.38)');
      ctx.fillStyle = sg; ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);
      for (var sb = 0; sb < 9; sb++) {
        var bp = projPoint(-1.0 + sb * 0.25, sb * 1.9, phase, cx, cy, R);
        if (bp.z <= 0.05) continue;
        var br = R * (0.22 + (sb % 3) * 0.06);
        var bg2 = ctx.createRadialGradient(bp.x, bp.y, 0, bp.x, bp.y, br);
        bg2.addColorStop(0, sb % 2 ? 'rgba(255,214,180,0.20)' : 'rgba(128,72,48,0.18)');
        bg2.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = bg2; ctx.beginPath(); ctx.arc(bp.x, bp.y, br, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    } else if (kind === 3) {
      ctx.save();
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = 'rgba(64,84,132,0.55)'; ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);
      for (var f1 = -1.25; f1 <= 1.26; f1 += 0.28) {
        ctx.strokeStyle = 'rgba(200,220,255,0.55)'; ctx.lineWidth = Math.max(1, R * 0.014);
        drawLatLine(ctx, cx, cy, R, f1, phase, 46);
        ctx.strokeStyle = 'rgba(18,26,48,0.5)'; ctx.lineWidth = Math.max(1, R * 0.01);
        drawLatLine(ctx, cx, cy, R, f1 + 0.12, phase, 46);
      }
      for (var f2 = 0; f2 < Math.PI * 2; f2 += Math.PI / 11) {
        ctx.strokeStyle = 'rgba(205,222,255,0.42)'; ctx.lineWidth = Math.max(1, R * 0.012);
        drawLonLine(ctx, cx, cy, R, f2, phase, 32);
      }
      ctx.restore();
    } else if (kind === 4) {
      var nStep = 16 * Math.PI / 180;
      for (var nl = -Math.PI / 2; nl < Math.PI / 2; nl += nStep) {
        var tt = (Math.sin(nl + nStep / 2) + 1) / 2;
        var nc = tt < 0.55 ? mix3([0.15, 0.45, 1.0], [0.85, 0.25, 0.95], tt / 0.55) : mix3([0.85, 0.25, 0.95], [1.0, 0.55, 0.15], (tt - 0.55) / 0.45);
        drawGlobeQuad(ctx, cx, cy, R, nl, nl + nStep, -Math.PI, Math.PI, phase, (function (c3) {
          return function (z) { return rgba(c3, 0.30 + 0.42 * z); };
        })(nc));
      }
    } else if (kind === 5) {
      if (customImg) {
        var iw = customImg.naturalWidth || customImg.width || 1, ih = customImg.naturalHeight || customImg.height || 1;
        var sc = Math.max((2 * R) / iw, (2 * R) / ih);
        var dw = iw * sc, dh = ih * sc;
        var off = Math.sin(phase) * R * 0.35;
        ctx.globalAlpha = 0.92;
        ctx.drawImage(customImg, cx - dw / 2 + off, cy - dh / 2, dw, dh);
        ctx.drawImage(customImg, cx - dw / 2 + off - Math.sign(off || 1) * dw, cy - dh / 2, dw, dh);
        ctx.globalAlpha = 1;
      } else {
        ctx.save(); ctx.globalAlpha = 0.35; ctx.fillStyle = '#6fd6ff';
        for (var q = 0; q < 7; q++) ctx.fillRect(cx - R, cy - R + q * R * 0.3 + Math.sin(time + q) * R * 0.03, 2 * R, R * 0.1);
        ctx.restore();
      }
    }

    // ---- holo scanlines + glitch ----
    if (isHolo) {
      ctx.save();
      var step = Math.max(3, R * 0.055);
      var shift = (time * R * 0.35) % step;
      ctx.fillStyle = 'rgba(170,245,255,0.42)';
      for (var sl = cy - R + shift; sl < cy + R; sl += step) ctx.fillRect(cx - R, sl, 2 * R, step * 0.26);
      var gy = cy - R + ((time * R * 0.55) % (2 * R));
      ctx.fillStyle = 'rgba(225,252,255,0.38)'; ctx.fillRect(cx - R, gy, 2 * R, R * 0.045);
      ctx.fillStyle = 'rgba(90,220,255,0.25)'; ctx.fillRect(cx - R, cy - R + ((time * R * 0.31 + R) % (2 * R)), 2 * R, R * 0.03);
      // sweeping bright column
      var scx = cx + Math.sin(time * 1.6) * R * 0.7;
      var cg = ctx.createLinearGradient(scx - R * 0.16, 0, scx + R * 0.16, 0);
      cg.addColorStop(0, 'rgba(140,240,255,0)'); cg.addColorStop(0.5, 'rgba(190,250,255,0.30)'); cg.addColorStop(1, 'rgba(140,240,255,0)');
      ctx.fillStyle = cg; ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);
      ctx.restore();
    }

    // ---- matcap bands ----
    if (state.matcap) {
      ctx.save();
      ctx.globalAlpha = 0.55; ctx.strokeStyle = '#eaf4ff';
      ctx.lineWidth = R * 0.085;
      ctx.beginPath(); ctx.ellipse(cx + Math.sin(phase) * R * 0.06, cy - R * 0.14, R * 0.76, R * 0.34, -0.38, Math.PI * 1.06, Math.PI * 1.95); ctx.stroke();
      ctx.lineWidth = R * 0.04; ctx.strokeStyle = 'rgba(190,220,255,0.85)';
      ctx.beginPath(); ctx.ellipse(cx - Math.sin(phase) * R * 0.05, cy + R * 0.2, R * 0.86, R * 0.4, -0.38, Math.PI * 0.12, Math.PI * 0.55); ctx.stroke();
      var mg = ctx.createLinearGradient(cx, cy - R, cx, cy + R);
      mg.addColorStop(0, 'rgba(255,255,255,0.18)'); mg.addColorStop(0.45, 'rgba(255,255,255,0)'); mg.addColorStop(1, 'rgba(4,8,20,0.36)');
      ctx.globalAlpha = 1; ctx.fillStyle = mg; ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);
      ctx.restore();
    }

    // ---- fur strokes ----
    if (state.fur) {
      ctx.save();
      ctx.lineCap = 'round';
      for (var f = 0; f < 70; f++) {
        var fal = -1.35 + ((f * 0.618) % 1) * 2.7;
        var flo = f * 2.399;
        var fp = projPoint(fal, flo, phase, cx, cy, R);
        if (fp.z <= 0.08) continue;
        var len = R * (0.06 + 0.08 * ((f * 0.37) % 1));
        ctx.strokeStyle = 'rgba(255,255,255,' + (0.10 + 0.26 * fp.z) + ')';
        ctx.lineWidth = Math.max(1, R * 0.012);
        ctx.beginPath(); ctx.moveTo(fp.x, fp.y); ctx.lineTo(fp.x + Math.sin(phase + f) * len * 0.5, fp.y + len); ctx.stroke();
      }
      ctx.restore();
    }

    // ---- shading: toi goc + sang don ----
    ctx.save();
    var vg = ctx.createRadialGradient(cx - R * 0.2, cy - R * 0.25, R * 0.3, cx + R * 0.15, cy + R * 0.1, R * 1.25);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(0.62, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(2,4,12,0.52)');
    ctx.fillStyle = vg; ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);
    ctx.restore();

    // ---- rim / fresnel ----
    if (rimA > 0.01) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      var rg = ctx.createRadialGradient(cx, cy, R * 0.56, cx, cy, R * 1.02);
      rg.addColorStop(0, rgba(rimCol, 0));
      rg.addColorStop(0.72, rgba(rimCol, Math.min(1, 0.13 * rimA)));
      rg.addColorStop(0.93, rgba(rimCol, Math.min(1, 0.62 * rimA)));
      rg.addColorStop(1, rgba(rimCol, Math.min(1, 0.98 * rimA)));
      ctx.fillStyle = rg; ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);
      ctx.restore();
    }

    // ---- pbr / cubemap sheen ----
    if (state.pbr) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      var pg = ctx.createRadialGradient(cx, cy, R * 0.42, cx, cy, R * 1.02);
      pg.addColorStop(0, 'rgba(70,120,190,0)'); pg.addColorStop(0.72, 'rgba(80,135,205,0.14)'); pg.addColorStop(1, 'rgba(140,190,245,0.42)');
      ctx.fillStyle = pg; ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);
      ctx.restore();
    }

    // ---- specular ----
    if (state.specInt > 0.005) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      var sp = c01(state.specInt * 0.6);
      var spg = ctx.createRadialGradient(hx, hy, 0, hx, hy, R * 0.36);
      spg.addColorStop(0, rgba(state.specColor, 0.95 * sp)); spg.addColorStop(0.35, rgba(state.specColor, 0.42 * sp)); spg.addColorStop(1, rgba(state.specColor, 0));
      ctx.fillStyle = spg; ctx.beginPath(); ctx.ellipse(hx, hy, R * 0.3, R * 0.19, -0.5, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    // ---- glass: vong sang mep + anh sang trong ----
    if (isGlass) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      var gg = ctx.createRadialGradient(cx, cy, R * 0.5, cx, cy, R * 1.02);
      gg.addColorStop(0, 'rgba(150,220,255,0)'); gg.addColorStop(0.8, 'rgba(150,220,255,0.14)'); gg.addColorStop(1, 'rgba(215,245,255,0.55)');
      ctx.fillStyle = gg; ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);
      ctx.strokeStyle = 'rgba(220,245,255,0.35)'; ctx.lineWidth = Math.max(1, R * 0.012);
      ctx.beginPath(); ctx.ellipse(cx, cy, R * 0.86, R, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }

    // ---- cutout + dissolve (duoi dang lo khoet) ----
    var cutT = state.cutout ? c01((state.cutoff - 0.5) * 1.7) : 0;
    var disT = state.dissolveOn ? c01(state.dissolve) * 1.02 : 0;
    if (cutT > 0.001 || disT > 0.001) {
      var sps = getSpots();
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = 'rgba(0,0,0,1)';
      for (var i = 0; i < sps.length; i++) {
        var ho = sps[i];
        var carry = (cutT > 0 && ho.n < cutT * 0.52) || (disT > 0 && ho.n < disT);
        if (!carry) continue;
        var hp = projPoint(ho.lat, ho.lon, phase, cx, cy, R);
        if (hp.z <= 0.06) continue;
        var rr = R * ho.r * (0.55 + 0.6 * hp.z);
        ctx.beginPath(); ctx.arc(hp.x, hp.y, rr, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
      if (disT > 0.001) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (var j = 0; j < sps.length; j++) {
          var h2 = sps[j];
          if (h2.n < disT || h2.n > disT + 0.065) continue;
          var ep = projPoint(h2.lat, h2.lon, phase, cx, cy, R);
          if (ep.z <= 0.06) continue;
          var er = R * (h2.r * 1.75 + 0.02) * (0.55 + 0.6 * ep.z);
          var eg = ctx.createRadialGradient(ep.x, ep.y, 0, ep.x, ep.y, er);
          var dc = state.dissolveColor;
          eg.addColorStop(0, rgba(dc, 0.85)); eg.addColorStop(0.55, rgba(dc, 0.38)); eg.addColorStop(1, rgba(dc, 0));
          ctx.fillStyle = eg; ctx.beginPath(); ctx.arc(ep.x, ep.y, er, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
      }
    }

    // ---- night / invincible overlays ----
    if (state.night) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      var ng = ctx.createRadialGradient(hx, hy, 0, hx, hy, R * 1.3);
      var np = 0.14 + 0.05 * Math.sin(time * 2.2);
      ng.addColorStop(0, rgba(mix3(base, [1, 1, 1], 0.3), np)); ng.addColorStop(1, rgba(base, 0));
      ctx.fillStyle = ng; ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);
      ctx.restore();
    }
    if (state.invincible) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(255,205,90,' + (0.10 + 0.07 * Math.sin(time * 8)) + ')';
      ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);
      ctx.restore();
    }

    ctx.restore(); // het clip

    // vien sang ngoai cua cau (glass / rim)
    ctx.save();
    if (rimA > 0.01) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = rgba(rimCol, Math.min(0.8, 0.22 + rimA * 0.3));
      ctx.lineWidth = Math.max(1, R * 0.022);
      ctx.beginPath(); ctx.arc(cx, cy, R * 1.002, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  }

  /* =====================================================================
   *  LOOP + INIT
   * ===================================================================== */
  function step(now) {
    if (!canvas || document.hidden || canvas.offsetParent === null) { lastNow = now; return; }
    var dt = Math.min(Math.max(now - lastNow, 0) / 1000, 0.1); lastNow = now;
    time += dt;
    if (state.spin && !dragging) rotY += dt * (state.mesh === 'character' ? 0.36 : 0.55);
    if (!dragging && Math.abs(velY) > 0.0001) { rotY += velY; velY *= 0.93; }

    frames++; fpsT += dt;
    if (fpsT >= 0.7) {
      if (statCb) statCb(Math.round(frames / fpsT), mode);
      frames = 0; fpsT = 0;
    }
    if (mode === '2d') draw2D();
    else if (mode === 'webgl') drawGL();
  }

  function ensureLoop() {
    if (rafOn) return;
    rafOn = true;
    requestAnimationFrame(function tick(now) {
      if (!ok) { rafOn = false; return; }
      requestAnimationFrame(tick);
      step(now);
    });
  }

  function onDown(e) {
    dragging = true; lastX = e.clientX; lastY = e.clientY; velY = 0;
    try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
  }
  function onMove(e) {
    if (!dragging) return;
    var dx = e.clientX - lastX, dy = e.clientY - lastY;
    lastX = e.clientX; lastY = e.clientY;
    rotY += dx * 0.0085; velY = dx * 0.004;
    rotX = Math.max(-1.25, Math.min(1.25, rotX + dy * 0.007));
  }
  function onUp() { dragging = false; }
  function ensurePointer() {
    if (!canvas || boundCanvas === canvas) return;
    boundCanvas = canvas;
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('lostpointercapture', onUp);
  }

  function observeResize(cb) {
    if (resizeObs) { resizeObs.disconnect(); resizeObs = null; }
    if (window.ResizeObserver && canvas && canvas.parentElement) {
      resizeObs = new ResizeObserver(function () { cb(); });
      resizeObs.observe(canvas.parentElement);
    }
    if (!resizeWinBound) {
      resizeWinBound = true;
      window.addEventListener('resize', function () { if (mode === 'webgl') resizeGL(); else if (mode === '2d') resize2D(); });
    }
  }

  function start2D() {
    if (!canvas) return false;
    var c2 = null;
    if (mode === 'none') {
      // Chua he tao WebGL context tren canvas nay -> thu 2D truc tiep
      try { c2 = canvas.getContext('2d'); } catch (e) { c2 = null; }
    }
    if (!c2) {
      // Canvas da bi "khoa" boi WebGL context (ke ca khi context lost) -> thay canvas moi
      if (!canvas.parentNode) return false;
      var fresh = document.createElement('canvas');
      fresh.id = canvas.id;
      fresh.className = canvas.className;
      fresh.setAttribute('aria-label', 'Xem truoc mo phong 2D');
      canvas.parentNode.replaceChild(fresh, canvas);
      canvas = fresh;
      try { c2 = canvas.getContext('2d'); } catch (e) { c2 = null; }
    }
    if (!c2) return false;
    ctx2d = c2; gl = null; mode = '2d'; ok = true;
    ensurePointer();
    observeResize(resize2D);
    ensureLoop();
    return true;
  }

  function handleContextLost(ev) {
    if (ev && ev.preventDefault) ev.preventDefault();
    if (mode !== 'webgl') return;
    mode = 'none'; gl = null; ok = false;
    var started = start2D();
    if (!started && statCb) statCb(-1, 'none');
  }

  function init(canvasEl, onStat) {
    canvas = canvasEl; statCb = onStat || null;
    try {
      gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: false }) || canvas.getContext('experimental-webgl', { alpha: true });
    } catch (e) { gl = null; }
    if (!gl) return start2D();
    var vs = compile(gl.VERTEX_SHADER, VS), fs = compile(gl.FRAGMENT_SHADER, FS);
    if (!vs || !fs) { gl = null; return start2D(); }
    prog = gl.createProgram(); gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error('Program link error: [' + gl.getProgramInfoLog(prog) + ']', 'vsLog=' + gl.getShaderInfoLog(vs), 'fsLog=' + gl.getShaderInfoLog(fs));
      gl = null; return start2D();
    }
    gl.useProgram(prog);
    ['aPos', 'aNormal', 'aUV', 'aCol'].forEach(function (n) { attr[n] = gl.getAttribLocation(prog, n); });
    ['uModel', 'uView', 'uProj', 'uNormalMat', 'uCam', 'uTime', 'uOutline', 'uWire', 'uTint', 'uSpecColor', 'uRimColor', 'uDissolveColor', 'uSpectatorColor',
      'uAmbient', 'uDiffFloor', 'uSpecInt', 'uShininess', 'uRimPower', 'uRimStrength', 'uCutoff', 'uDissolve',
      'uCutout', 'uDissolveOn', 'uHolo', 'uFresnelOn', 'uMatcap', 'uGlass', 'uFur', 'uNight', 'uSpectator', 'uInvincible', 'uAlpha', 'uPbr', 'uRainbow', 'uTexKind', 'uTex'
    ].forEach(function (n) { uni[n] = gl.getUniformLocation(prog, n); });

    makeSolidTex();
    meshes.sphere = makeSphere(1.32, 40, 56);
    meshes.capsule = makeCapsule(0.78, 0.82, 44);
    meshes.torus = makeTorus(0.98, 0.46, 64, 26);
    if (window.FFVNCharacter && window.FFVNCharacter.buildMesh) {
      var cm = window.FFVNCharacter.buildMesh();
      meshes.character = buildMesh(cm.pos, cm.nrm, cm.uv, cm.idx, cm.col);
    }

    ok = true; mode = 'webgl';
    if (loseHandler) canvas.removeEventListener('webglcontextlost', loseHandler);
    loseHandler = handleContextLost;
    canvas.addEventListener('webglcontextlost', loseHandler, false);
    ensurePointer();
    observeResize(resizeGL);
    if (!curMeshName) curMeshName = '';
    setMesh(state.mesh || 'sphere');
    resizeGL();
    ensureLoop();
    return true;
  }

  function setMesh(name) {
    if (!gl || mode !== 'webgl') { curMeshName = name || 'sphere'; return; }
    if (!meshes[name]) name = meshes.character ? 'character' : 'sphere';
    if (curMeshName !== name || curMesh !== meshes[name]) {
      curMeshName = name;
      uploadMesh(meshes[name]);
    }
  }

  function update(newState) {
    for (var k in newState) if (Object.prototype.hasOwnProperty.call(newState, k)) state[k] = newState[k];
    if (mode === 'webgl' && gl && state.mesh !== curMeshName) setMesh(state.mesh);
  }

  function uploadCustomImage(img) {
    customImg = img;
    if (!gl) return true;
    if (!customTex) customTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, customTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    hasCustomTex = true;
    return true;
  }
  function clearCustomImage() { hasCustomTex = false; customImg = null; }

  // Chup anh PNG: ve ngay 1 khung (dong bo) roi ghep len nen gradient theo phong nen.
  function snapshot(bgColors) {
    if (!canvas || !ok) return null;
    try {
      if (mode === 'webgl' && gl) { resizeGL(); drawGL(); }
      else if (mode === '2d') { resize2D(); draw2D(); }
      else return null;
      if (!canvas.width || !canvas.height) return null;
      var out = document.createElement('canvas'); out.width = canvas.width; out.height = canvas.height;
      var c = out.getContext('2d');
      if (bgColors && bgColors.length >= 2) {
        var g = c.createLinearGradient(0, 0, out.width, out.height);
        g.addColorStop(0, bgColors[0]); g.addColorStop(1, bgColors[1]); c.fillStyle = g;
      } else c.fillStyle = '#0c1019';
      c.fillRect(0, 0, out.width, out.height);
      c.drawImage(canvas, 0, 0, out.width, out.height);
      return out.toDataURL('image/png');
    } catch (e) { return null; }
  }

  return {
    init: init, update: update, setMesh: setMesh,
    uploadCustomImage: uploadCustomImage, clearCustomImage: clearCustomImage,
    snapshot: snapshot,
    resize: function () { if (mode === 'webgl') resizeGL(); else if (mode === '2d') resize2D(); },
    isReady: function () { return ok; },
    getMode: function () { return mode; }
  };
})();
