// 카메라에 비친 방에서 빛을 얻습니다. 폰을 움직이는 동안 본 것을 둥근 주변 그림(위가 하늘)에 모아 반사와 조명으로 씁니다.
// 못 본 쪽은 화면의 흰 물건·바닥 밝기로 어림한 고른 빛으로 채웁니다. 방향이 분명하지 않으면 머리 위의 부드러운 빛으로 둡니다.
const W = 128, H = 64;
const LIN = Float32Array.from({ length: 256 }, (_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export function createRoomLight(THREE, pmrem) {
  const dir = new Float32Array(W * H * 3), env = new Float32Array(W * H * 3), conf = new Float32Array(W * H), solid = new Float32Array(H);
  for (let y = 0; y < H; y++) {
    const la = ((y + 0.5) / H - 0.5) * Math.PI; solid[y] = Math.cos(la);
    for (let x = 0; x < W; x++) { const lo = ((x + 0.5) / W - 0.5) * 2 * Math.PI, i = (y * W + x) * 3; dir[i] = Math.cos(la) * Math.cos(lo); dir[i + 1] = Math.sin(la); dir[i + 2] = Math.cos(la) * Math.sin(lo); }
  }
  const data = new Float32Array(W * H * 4), tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.FloatType);
  tex.mapping = THREE.EquirectangularReflectionMapping; tex.colorSpace = THREE.LinearSRGBColorSpace; tex.minFilter = tex.magFilter = THREE.NearestFilter; tex.wrapS = THREE.RepeatWrapping;
  let rt = null, bakedAt = -1e9, splatAt = -1e9, bakedKey = 0, first = true;
  const E = [0.5, 0.5, 0.5], floor = [0.2, 0.2, 0.2];
  const state = { sun: new THREE.Vector3(0.22, 1, 0.2).normalize(), color: new THREE.Color(1, 1, 1), power: 0.5, cast: 0.2, share: 0.28, shutter: 0.4, soft: 0.9, noise: 0.02, black: [0.02, 0.02, 0.02], E, floor };
  const aim = new THREE.Vector3().copy(state.sun);
  const out = { state, texture: null, sense };

  function stats(px, w, h, spot, k) {
    const hist = new Uint32Array(256); let n = 0;
    for (let y = 4; y < h - 12; y += 6) for (let x = 4; x < w - 4; x += 6) { const i = (y * w + x) * 4; hist[(px[i] * 54 + px[i + 1] * 183 + px[i + 2] * 19) >> 8]++; n++; }
    const pct = (p) => { let s = 0; for (let i = 0; i < 256; i++) { s += hist[i]; if (s >= n * p) return i; } return 255; };
    const lo = pct(0.01), mid = pct(0.5), hi = pct(0.95);
    // 흰 물건의 색 = 빛의 색
    let r = 0, g = 0, b = 0, c = 0, dr = 0, dg = 0, db = 0, dc = 0;
    for (let y = 4; y < h - 12; y += 6) for (let x = 4; x < w - 4; x += 6) {
      const i = (y * w + x) * 4, l = (px[i] * 54 + px[i + 1] * 183 + px[i + 2] * 19) >> 8;
      if (l >= hi - 14 && l <= 250) { r += LIN[px[i]]; g += LIN[px[i + 1]]; b += LIN[px[i + 2]]; c++; }
      if (l <= lo + 3) { dr += px[i]; dg += px[i + 1]; db += px[i + 2]; dc++; }
    }
    if (!c) { r = g = b = LIN[hi]; c = 1; }
    r /= c; g /= c; b /= c;
    // 물건이 놓인 면의 색(물건 바로 앞쪽 띠)
    let fr = 0, fg = 0, fb = 0, fc = 0; const sx = (spot ? spot[0] : 0.5) * w, sy = (spot ? spot[1] : 0.6) * h, R = w * 0.16;
    for (let y = Math.max(2, sy - R * 0.3); y < Math.min(h - 12, sy + R); y += 5) for (let x = Math.max(2, sx - R); x < Math.min(w - 2, sx + R); x += 5) { const i = ((y | 0) * w + (x | 0)) * 4; fr += LIN[px[i]]; fg += LIN[px[i + 1]]; fb += LIN[px[i + 2]]; fc++; }
    if (fc) { fr /= fc; fg /= fc; fb /= fc; } else { fr = fg = fb = LIN[mid]; }
    // 방에 들어온 빛의 양: 흰 물건은 빛의 85%쯤을 되비춥니다. 면이 너무 어둡게 셈되면(흰 것이 창문·조명이면) 낮춥니다
    const white = lum(r, g, b), surf = Math.max(0.004, lum(fr, fg, fb)), sat = clamp((Math.max(r, g, b) / Math.max(1e-4, Math.min(r, g, b)) - 1.35) / 0.9, 0, 1), e = clamp((white / (0.82 - 0.52 * sat)) * (hi > 249 ? 1.2 : 1), surf / 0.92, surf / 0.16); // 하얗게 날아간 화면은 실제로 더 밝음
    const tint = [r, g, b].map((v) => clamp(1 + (v / white - 1) * (1 - sat), 0.75, 1.25)); // 가장 밝은 곳이 나무색처럼 진하면 흰 물건이 없는 것 → 빛은 흰색으로 봄
    const held = k < 1 && e < lum(...E) && surf > lum(...floor) * 0.8 ? 0.12 : 1; // 어두운 바닥만 비추는 동안 물건까지 어두워지지 않게(노출이 줄어든 것이 아니면 빛은 그대로)
    for (let i = 0; i < 3; i++) { E[i] += (e * (0.3 + 0.7 * tint[i]) - E[i]) * k * held; floor[i] += ([fr, fg, fb][i] - floor[i]) * k; }
    const m0 = dc ? [dr / dc, dg / dc, db / dc] : [lo, lo, lo], mg = (m0[0] + m0[1] + m0[2]) / 3, m = m0.map((v) => (v + mg * 2) / 3); // 카메라의 가장 어두운 색(색은 조금만)
    for (let i = 0; i < 3; i++) state.black[i] += (clamp(m[i] / 255 - 0.01, 0, 0.055) - state.black[i]) * k;
    // 입자와 초점: 이웃 점과의 차이로 어림
    const g8 = (i) => (px[i] * 54 + px[i + 1] * 183 + px[i + 2] * 19) / 256, flat = []; let d1 = 0, d2 = 0;
    const bw = (w - 20) / 9, bh = (h - 30) / 12;
    for (let by = 0; by < 12; by++) for (let bx = 0; bx < 9; bx++) { // 가장 밋밋한 칸의 거친 정도 = 카메라 입자(나뭇결 같은 무늬를 입자로 보지 않게)
      let s = 0, n = 0;
      for (let y = (9 + by * bh) | 0; y < 9 + (by + 1) * bh; y += 5) for (let x = (9 + bx * bw) | 0; x < 9 + (bx + 1) * bw; x += 4) {
        const i = (y * w + x) * 4, v = g8(i), q = g8(i + 4);
        if (v > 10 && v < 246) { s += Math.abs(4 * v - g8(i - 12) - g8(i + 12) - g8(i - w * 12) - g8(i + w * 12)); n++; }
        const e2 = Math.abs(g8(i + 8) - v); if (e2 > 14) { d1 += Math.abs(q - v); d2 += e2; }
      }
      if (n > 40) flat.push(s / n);
    }
    flat.sort((p, q) => p - q);
    const sigma = flat.length > 8 ? flat[flat.length >> 4] / (0.8 * 4.47) : 1;
    state.noise += (clamp((sigma / 255) * 2.5, 0.01, mid < 60 ? 0.1 : mid < 110 ? 0.035 : 0.022) /* 밝은 곳에서는 폰 카메라 입자가 작음 */ - state.noise) * k;
    if (d2 > 200) state.soft += (clamp(0.65 + (0.6 - d1 / d2) * 9.5, 0.6, 2.4) - state.soft) * k;
    state.shutter += ((mid < 60 ? 0.75 : mid < 110 ? 0.5 : 0.35) - state.shutter) * k;
  }
  function splat(px, w, h, K, C) {
    let sum = 0, old = 0;
    const hit = [];
    for (let i = 0; i < W * H; i++) {
      const x = dir[3 * i], y = dir[3 * i + 1], z = dir[3 * i + 2];
      const cz = -(C[2] * x + C[5] * y + C[8] * z); if (cz < 0.2) continue;
      const u = K.cx + (K.f * (C[0] * x + C[3] * y + C[6] * z)) / cz, v = K.cy - (K.f * (C[1] * x + C[4] * y + C[7] * z)) / cz;
      if (u < 3 || v < 3 || u > w - 4 || v > h - 12) continue;
      let r = 0, g = 0, b = 0;
      for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) { const q = ((clamp(v + a * 4, 0, h - 1) | 0) * w + (clamp(u + c * 4, 0, w - 1) | 0)) * 4, l = Math.max(px[q], px[q + 1], px[q + 2]), hot = l > 244 ? 1 + (l - 244) * 0.4 : 1; r += LIN[px[q]] * hot; g += LIN[px[q + 1]] * hot; b += LIN[px[q + 2]] * hot; }
      r /= 9; g /= 9; b /= 9;
      const edge = clamp(Math.min(u, w - u, v, h - v) / (w * 0.12), 0.05, 1);
      hit.push(i, r, g, b, edge);
      if (conf[i] > 0.5) { sum += lum(r, g, b); old += lum(env[3 * i], env[3 * i + 1], env[3 * i + 2]); }
    }
    // 자동 노출이 바뀌면 예전에 본 쪽도 같은 비율로 맞춤
    if (old > 0.5 && sum > 0.5) { const k = clamp(sum / old, 0.5, 2); if (Math.abs(k - 1) > 0.04) for (let i = 0; i < env.length; i++) env[i] *= k; }
    for (let q = 0; q < hit.length; q += 5) { const i = hit[q], a = conf[i] < 0.05 ? 1 : 0.45 * hit[q + 4]; for (let c = 0; c < 3; c++) env[3 * i + c] += (hit[q + 1 + c] - env[3 * i + c]) * a; conf[i] = Math.max(conf[i], hit[q + 4]); }
  }
  function solveSun() {
    // 위쪽에서 본 밝은 곳 + 반들거리는 바닥에 비친 밝은 곳(거울 방향)
    const fl = lum(...floor), base = lum(...E); let x = 0, y = 0, z = 0, s = 0;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const q = j * W + i; if (conf[q] < 0.1) continue;
      const l = lum(env[3 * q], env[3 * q + 1], env[3 * q + 2]), dy = dir[3 * q + 1];
      const over = dy > 0.05 ? Math.max(0, l - base * 1.3) : dy < -0.25 ? 0.25 * Math.max(0, l - Math.max(fl * 3, base * 1.15)) : 0;
      if (!over) continue;
      const a = over * solid[j]; x += dir[3 * q] * a; y += Math.abs(dy) * a; z += dir[3 * q + 2] * a; s += a;
    }
    const seen = s / (W * H * 0.02 * Math.max(0.05, base)), k = clamp(seen, 0, 1); // 근거가 얼마나 있는지
    aim.set(0.22, 1, 0.2).normalize().multiplyScalar(1 - k * 0.85);
    if (s > 0) { const l = Math.hypot(x, y, z) || 1; aim.x += (x / l) * k; aim.y += Math.max(0.45, y / l) * k; aim.z += (z / l) * k; }
    aim.normalize();
    state.sun.lerp(aim, first ? 1 : 0.35).normalize();
    state.share += (0.26 + 0.26 * k - state.share) * (first ? 1 : 0.35);
  }
  function bake() {
    const amb = 1 - state.share;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const q = j * W + i, y = dir[3 * q + 1], c = conf[q], up = clamp(y * 2.2 + 0.5, 0, 1);
      // 천장 쪽은 고르게 밝고, 큰 조명 하나가 은은하게(반사에 보임)
      const d = Math.max(0, dir[3 * q] * state.sun.x + y * state.sun.y + dir[3 * q + 2] * state.sun.z), lamp = d > 0.93 ? 3.2 * clamp((d - 0.93) / 0.03, 0, 1) : 0;
      for (let k = 0; k < 3; k++) { const fill = floor[k] * 0.8 * (1 - up) + E[k] * (0.72 + 0.4 * up * y + lamp) * amb * 1.12 * up; data[4 * q + k] = env[3 * q + k] * c * (y > 0 ? 1 : 1) + fill * (1 - c); }
      data[4 * q + 3] = 1;
    }
    tex.needsUpdate = true;
    const r = pmrem.fromEquirectangular(tex, rt); rt = r; out.texture = r.texture;
  }
  function sense(px, w, h, K, C, spot, renderer) {
    const now = performance.now();
    stats(px, w, h, spot, first ? 1 : 0.18);
    state.color.setRGB(...E.map((v) => v / Math.max(...E)));
    state.power = Math.PI * Math.max(...E) * state.share; state.cast = clamp(state.share * 0.85, 0.1, 0.5);
    if (C && now - splatAt > 300) { splatAt = now; splat(px, w, h, K, C); solveSun(); }
    const key = lum(...E) * 40 + lum(...floor) * 40 + state.sun.x * 6 + state.sun.z * 6;
    if (first || (now - bakedAt > 1300 && Math.abs(key - bakedKey) > 0.6) || now - bakedAt > 5000) { const t = renderer.getRenderTarget(); bakedAt = now; bakedKey = key; bake(); renderer.setRenderTarget(t); }
    first = false;
  }
  return out;
}
