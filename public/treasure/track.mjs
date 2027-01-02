// 물건이 자리에 붙어 있게 하는 부분. DOM 없음(워커와 node 시험이 같이 씀).
// 1) 화면에서 화면으로 점을 따라가고(KLT) 2) 점마다 깊이를 조금씩 알아내면서 카메라 자세를 풀고
// 3) 숨길 때 만든 점 지도에 지금 화면을 다시 맞춥니다(중력 방향을 알면 두 점만으로 자세 후보를 만듦).
// 좌표: 지도 = 물건 바닥이 원점인 평면 좌표(e3 = 면의 법선, 길이 단위 = 놓을 때 폰과 면 사이의 거리), 카메라 = x 오른쪽, y 아래, z 앞.
import { mul3, match, hamming } from './vision.mjs';
import { mv, tr3 } from './pose.mjs';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const crossV = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// ---------- 회전 ----------
export function expR(x, y, z) {
  const t = Math.hypot(x, y, z);
  if (t < 1e-9) return [1, -z, y, z, 1, -x, -y, x, 1];
  const a = x / t, b = y / t, c = z / t, s = Math.sin(t), k = 1 - Math.cos(t), q = 1 - k;
  return [q + a * a * k, a * b * k - c * s, a * c * k + b * s, a * b * k + c * s, q + b * b * k, b * c * k - a * s, a * c * k - b * s, b * c * k + a * s, q + c * c * k];
}
export function logR(R) {
  const c = Math.max(-1, Math.min(1, (R[0] + R[4] + R[8] - 1) / 2)), t = Math.acos(c), k = t < 1e-6 ? 0.5 : t / (2 * Math.sin(t) || 1e-9);
  return [(R[7] - R[5]) * k, (R[2] - R[6]) * k, (R[3] - R[1]) * k];
}
function ortho(R) { // 쌓인 계산 오차를 털어 냄
  const a = unit([R[0], R[1], R[2]]), b0 = [R[3], R[4], R[5]], d = dot(a, b0), b = unit([b0[0] - a[0] * d, b0[1] - a[1] * d, b0[2] - a[2] * d]), c = crossV(a, b);
  return [...a, ...b, ...c];
}
export const camCenter = (P) => mv(tr3(P.R), [-P.t[0], -P.t[1], -P.t[2]]);
export const toCam = (P, X) => { const c = mv(P.R, X); return [c[0] + P.t[0], c[1] + P.t[1], c[2] + P.t[2]]; };
export const invPose = (P) => { const R = tr3(P.R); return { R, t: mv(R, [-P.t[0], -P.t[1], -P.t[2]]) }; };
export const mulPose = (A, B) => { const t = mv(A.R, B.t); return { R: mul3(A.R, B.R), t: [t[0] + A.t[0], t[1] + A.t[1], t[2] + A.t[2]] }; };

// ---------- 그림 피라미드 ----------
export function pyramid(img, levels = 4) {
  const out = [img];
  for (let l = 1; l < levels; l++) {
    const s = out[l - 1], w = s.w >> 1, h = s.h >> 1, d = new Uint8Array(w * h), a = s.data;
    for (let y = 0; y < h; y++) for (let x = 0, i = y * 2 * s.w, o = y * w; x < w; x++, i += 2, o++) d[o] = (a[i] + a[i + 1] + a[i + s.w] + a[i + s.w + 1] + 2) >> 2;
    out.push({ data: d, w, h });
  }
  return out;
}
/** 화면이 얼마나 또렷한지(흔들리면 작아짐) */
export function sharpness(img) {
  const { data: s, w, h } = img;
  let sum = 0, n = 0;
  for (let y = 3; y < h - 3; y += 3) for (let x = 3; x < w - 3; x += 3) { const i = y * w + x, a = s[i + 1] - s[i - 1], b = s[i + w] - s[i - w]; sum += Math.min(2500, a * a + b * b); n++; }
  return Math.sqrt(sum / n);
}

// ---------- 점 따라가기(KLT) ----------
const HW = 4, WN = 2 * HW + 1, TN = WN + 2;
const tpl = new Float32Array(TN * TN), T0 = new Float32Array(WN * WN), GX = new Float32Array(WN * WN), GY = new Float32Array(WN * WN);
/** a 의 (x,y) 무늬를 b 에서 찾습니다. (gx,gy) 는 예상 자리. 결과 [x, y, 어긋남] 또는 null */
export function klt(A, B, x, y, gx, gy, top = A.length - 1, bottom = 0) {
  let vx = gx - x, vy = gy - y, err = 0;
  for (let l = top; l >= bottom; l--) {
    const k = 1 / (1 << l), a = A[l], b = B[l], w = a.w, h = a.h, sa = a.data, sb = b.data;
    const px = (x + 0.5) * k - 0.5, py = (y + 0.5) * k - 0.5;
    const x0 = Math.floor(px) - HW - 1, y0 = Math.floor(py) - HW - 1, fx = px - Math.floor(px), fy = py - Math.floor(py);
    if (x0 < 0 || y0 < 0 || x0 + TN >= w - 1 || y0 + TN >= h - 1) { if (l === bottom) return null; continue; }
    const c00 = (1 - fx) * (1 - fy), c10 = fx * (1 - fy), c01 = (1 - fx) * fy, c11 = fx * fy;
    for (let j = 0, o = 0; j < TN; j++) for (let i = 0, q = (y0 + j) * w + x0; i < TN; i++, q++, o++) tpl[o] = sa[q] * c00 + sa[q + 1] * c10 + sa[q + w] * c01 + sa[q + w + 1] * c11;
    let mt = 0, mx = 0, my = 0;
    for (let j = 0, o = 0; j < WN; j++) for (let i = 0, q = (j + 1) * TN + 1; i < WN; i++, q++, o++) {
      const g = (tpl[q + 1] - tpl[q - 1]) * 0.5, e = (tpl[q + TN] - tpl[q - TN]) * 0.5;
      T0[o] = tpl[q]; GX[o] = g; GY[o] = e; mt += tpl[q]; mx += g; my += e;
    }
    const N = WN * WN; mt /= N; mx /= N; my /= N;
    let gxx = 0, gxy = 0, gyy = 0;
    for (let o = 0; o < N; o++) { T0[o] -= mt; GX[o] -= mx; GY[o] -= my; gxx += GX[o] * GX[o]; gxy += GX[o] * GY[o]; gyy += GY[o] * GY[o]; }
    const det = gxx * gyy - gxy * gxy, eig = (gxx + gyy - Math.sqrt((gxx - gyy) ** 2 + 4 * gxy * gxy)) / 2;
    if (eig < N * 0.35) { if (l === bottom) return null; continue; }
    let ux = vx * k, uy = vy * k;
    for (let it = 0; it < 10; it++) {
      const qx = px + ux, qy = py + uy, bx = Math.floor(qx) - HW, by = Math.floor(qy) - HW, tx = qx - Math.floor(qx), ty = qy - Math.floor(qy);
      if (!(bx >= 0 && by >= 0 && bx + WN < w - 1 && by + WN < h - 1)) { if (l === bottom) return null; break; }
      const d00 = (1 - tx) * (1 - ty), d10 = tx * (1 - ty), d01 = (1 - tx) * ty, d11 = tx * ty;
      let ex = 0, ey = 0, mb = 0;
      err = 0;
      for (let j = 0, o = 0; j < WN; j++) for (let i = 0, q = (by + j) * w + bx; i < WN; i++, q++, o++) {
        const v = sb[q] * d00 + sb[q + 1] * d10 + sb[q + w] * d01 + sb[q + w + 1] * d11, e = T0[o] - v;
        mb += v; ex += e * GX[o]; ey += e * GY[o]; tpl[o] = v; // 기울기 평균이 0 이라 밝기 차이는 저절로 빠짐
      }
      mb /= N;
      const sx = (gyy * ex - gxy * ey) / det, sy = (gxx * ey - gxy * ex) / det;
      ux += sx; uy += sy;
      if (sx * sx + sy * sy < 0.0009) { if (l === bottom) { for (let o = 0; o < N; o++) err += Math.abs(T0[o] - tpl[o] + mb); err /= N; } break; }
      if (it === 9 && l === bottom) { if (sx * sx + sy * sy > 0.04) return null; for (let o = 0; o < N; o++) err += Math.abs(T0[o] - tpl[o] + mb); err /= N; }
    }
    vx = ux / k; vy = uy / k;
  }
  return [x + vx, y + vy, err];
}

// ---------- 자세 풀기 ----------
function solve6(A, b) { // 촐레스키
  const L = new Float64Array(36), x = new Float64Array(6);
  for (let i = 0; i < 6; i++) for (let j = 0; j <= i; j++) {
    let s = A[i * 6 + j];
    for (let k = 0; k < j; k++) s -= L[i * 6 + k] * L[j * 6 + k];
    if (i === j) { if (s <= 1e-12) return null; L[i * 7] = Math.sqrt(s); } else L[i * 6 + j] = s / L[j * 7];
  }
  for (let i = 0; i < 6; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= L[i * 6 + k] * x[k]; x[i] = s / L[i * 7]; }
  for (let i = 5; i >= 0; i--) { let s = x[i]; for (let k = i + 1; k < 6; k++) s -= L[k * 6 + i] * x[k]; x[i] = s / L[i * 7]; }
  return x;
}
/**
 * 점(X → 화면 u,v)들에 맞는 자세. obs: [{ X, u, v, s(픽셀 오차), dr(깊이 불확실 방향, 지도 좌표), w }]
 * prior: { R, sr } 센서로 예상한 회전, grav: { map, cam, s } 위쪽 방향
 */
export function solvePose(obs, P0, K, { prior = null, grav = null, iters = 8, tprior = null, cut = 2.5 } = {}) {
  let R = P0.R, t = P0.t;
  const A = new Float64Array(36), b = new Float64Array(6);
  for (let it = 0; it < iters; it++) {
    A.fill(0); b.fill(0);
    for (const o of obs) {
      const X = o.X, x = R[0] * X[0] + R[1] * X[1] + R[2] * X[2] + t[0], y = R[3] * X[0] + R[4] * X[1] + R[5] * X[2] + t[1], z = R[6] * X[0] + R[7] * X[1] + R[8] * X[2] + t[2];
      if (z < 0.03) continue;
      const a = K.f / z, c = -a * x / z, d = -a * y / z, ru = o.u - K.cx - a * x, rv = o.v - K.cy - a * y, s2 = o.s * o.s;
      let wuu = 1 / s2, wvv = wuu, wuv = 0;
      if (o.dr) { // 깊이를 아직 모르는 만큼 그 방향의 어긋남은 덜 믿음
        const D = o.dr, dx = R[0] * D[0] + R[1] * D[1] + R[2] * D[2], dy = R[3] * D[0] + R[4] * D[1] + R[5] * D[2], dz = R[6] * D[0] + R[7] * D[1] + R[8] * D[2];
        const ju = a * dx + c * dz, jv = a * dy + d * dz, q = 1 / (s2 * (s2 + ju * ju + jv * jv));
        wuu -= ju * ju * q; wvv -= jv * jv * q; wuv = -ju * jv * q;
      }
      const chi = wuu * ru * ru + 2 * wuv * ru * rv + wvv * rv * rv, w = (o.w || 1) / (1 + chi / (cut * cut)) ** (it > 2 ? 2 : 1);
      const j0 = [c * y, a * z - c * x, -a * y, a, 0, c], j1 = [-a * z + d * y, -d * x, a * x, 0, a, d];
      for (let i = 0; i < 6; i++) {
        const p = w * (wuu * j0[i] + wuv * j1[i]), q = w * (wuv * j0[i] + wvv * j1[i]);
        b[i] += p * ru + q * rv;
        for (let j = 0; j <= i; j++) A[i * 6 + j] += p * j0[j] + q * j1[j];
      }
    }
    if (prior) {
      const e = logR(mul3(prior.R, tr3(R))), w = 1 / (prior.sr * prior.sr);
      for (let i = 0; i < 3; i++) { A[i * 7] += w; b[i] += w * e[i]; }
    }
    if (tprior) { const w = 1 / (tprior.s * tprior.s); for (let i = 0; i < 3; i++) { A[(i + 3) * 7] += w; b[i + 3] += w * (tprior.t[i] - t[i]); } }
    if (grav) {
      const g = mv(R, grav.map), m = grav.cam, w = 1 / (grav.s * grav.s), r = [m[0] - g[0], m[1] - g[1], m[2] - g[2]];
      const J = [[0, g[2], -g[1]], [-g[2], 0, g[0]], [g[1], -g[0], 0]]; // ω × g
      for (let k = 0; k < 3; k++) for (let i = 0; i < 3; i++) { b[i] += w * J[k][i] * r[k]; for (let j = 0; j <= i; j++) A[i * 6 + j] += w * J[k][i] * J[k][j]; }
    }
    for (let i = 0; i < 6; i++) A[i * 7] += 1e-6;
    const x = solve6(A, b);
    if (!x) return null;
    const E = expR(x[0], x[1], x[2]), nt = mv(E, t);
    R = mul3(E, R); t = [nt[0] + x[3], nt[1] + x[4], nt[2] + x[5]];
    if (Math.abs(x[0]) + Math.abs(x[1]) + Math.abs(x[2]) + Math.abs(x[3]) + Math.abs(x[4]) + Math.abs(x[5]) < 1e-5) break;
  }
  if (![...R, ...t].every(Number.isFinite)) return null;
  return { R: ortho(R), t };
}
/** 화면에서 벗어난 거리(픽셀) */
export function reproj(P, K, X, u, v) {
  const c = toCam(P, X);
  return c[2] < 0.03 ? 1e9 : Math.hypot(K.cx + (K.f * c[0]) / c[2] - u, K.cy + (K.f * c[1]) / c[2] - v);
}

// ---------- 점 고르기 ----------
/** 비어 있는 칸에서 가장 뚜렷한 모서리(가장 작은 고윳값) */
export function corners(img, taken, want, cell = 28, border = 14, box = null, min = 1500) {
  const { data: s, w, h } = img, cw = Math.ceil(w / cell), ch = Math.ceil(h / cell), full = new Uint8Array(cw * ch), out = [];
  for (const p of taken) full[((p[1] / cell) | 0) * cw + ((p[0] / cell) | 0)] = 1;
  for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) {
    if (full[cy * cw + cx] || (box && Math.hypot((cx + 0.5) * cell - box[0], (cy + 0.5) * cell - box[1]) > box[2])) continue;
    let best = 0, bx = 0, by = 0;
    for (let y = Math.max(border, cy * cell); y < Math.min(h - border, (cy + 1) * cell); y += 3) for (let x = Math.max(border, cx * cell); x < Math.min(w - border, (cx + 1) * cell); x += 3) {
      let a = 0, b = 0, c = 0;
      for (let j = -3; j <= 3; j += 2) for (let i = -3; i <= 3; i += 2) { const q = (y + j) * w + x + i, gx = s[q + 1] - s[q - 1], gy = s[q + w] - s[q - w]; a += gx * gx; b += gx * gy; c += gy * gy; }
      const e = (a + c - Math.sqrt((a - c) ** 2 + 4 * b * b)) / 2;
      if (e > best) { best = e; bx = x; by = y; }
    }
    if (best > min) out.push([bx, by, best]);
  }
  return out.sort((a, b) => b[2] - a[2]).slice(0, want);
}

// ---------- 이어 따라가기 ----------
const S0 = 0.9; // 따라간 점의 픽셀 오차
export class Tracker {
  constructor() { this.reset(); }
  reset() { this.pts = []; this.P = null; this.prev = null; this.C = null; this.lost = 0; this.up = [0, 0, 1]; this.quality = 0; this.nextId = 1; this.frames = 0; }
  /** 처음 놓은 화면: 면 위에 있다고 치고 시작. o: 물건 바닥의 화면 자리 */
  begin(pyr, K, P, C, feats, up) {
    this.reset();
    this.loose = Boolean(up) && up[2] !== 1; // 선반 앞면은 어림이라 깊이를 덜 믿고 시작
    Object.assign(this, { P, prev: pyr, C, up: up || [0, 0, 1] });
    const o = toCam(P, [0, 0, 0]), tap = [K.cx + (K.f * o[0]) / o[2], K.cy + (K.f * o[1]) / o[2], K.w * 0.17];
    this.seed(corners(pyr[0], [], 36, 12, 14, tap, 260), K); // 물건은 바로 그 자리의 면에 붙어야 하므로 둘레에는 희미한 무늬까지 촘촘히
    this.seed(feats.filter((p) => Math.hypot(p[0] - tap[0], p[1] - tap[1]) > tap[2]), K);
    this.first = P;
  }
  /** 화면 점들을 지도 점으로 만듭니다. 깊이는 먼저 '물건이 놓인 면 위'라고 보고, 움직이면서 고쳐 갑니다 */
  seed(list, K) {
    const o = camCenter(this.P), Rt = tr3(this.P.R), made = [], c0 = Math.hypot(...this.P.t);
    for (const [u, v] of list) {
      const d = mv(Rt, [(u - K.cx) / K.f, (v - K.cy) / K.f, 1]);
      let rho = -d[2] / o[2], s; // 면(z=0)과 만나는 깊이의 역수
      if (o[2] > 0.02 && rho > 0.12 / c0) {
        const X = [o[0] + d[0] / rho, o[1] + d[1] / rho], far = Math.hypot(X[0], X[1]) / c0;
        s = rho * Math.min(0.5, this.loose ? 0.12 + far * 0.9 : 0.05 + far * 0.6); // 물건에서 멀수록 다른 면일 수 있음
      } else { rho = 0.35 / c0; s = 0.35 / c0; }
      const p = { id: this.nextId++, o, d, rho, s2: s * s, u, v, X: null, dr: null, ok: 0, bad: 0, age: 0, wide: 0, fixed: false };
      this.place(p);
      this.pts.push(p); made.push(p);
    }
    return made;
  }
  place(p) {
    const r = Math.max(p.rho, 0.01), s = Math.sqrt(p.s2);
    p.X = [p.o[0] + p.d[0] / r, p.o[1] + p.d[1] / r, p.o[2] + p.d[2] / r];
    const k = s / (r * r);
    p.dr = [p.d[0] * k, p.d[1] * k, p.d[2] * k];
  }
  /**
   * 지도에서 다시 찾은 자리를 넣습니다. 찾는 동안 화면이 몇 장 지나갔으므로, 그때 화면(then)에서 지금 화면으로 한 번에 건너뜁니다.
   * 지금까지 따라오던 자세가 있으면 그 움직임을 예상으로 씁니다. 실패하면 원래대로 둡니다.
   */
  relock({ P, list, pyr, pose, C }, K, now, { D = null, grav = null, up = null } = {}) {
    const old = { pts: this.pts, P: this.P, prev: this.prev, lost: this.lost, vel: this.vel, quality: this.quality, C: this.C };
    const had = Boolean(old.P) && !old.lost;
    if (up) this.up = up;
    this.P = P; this.prev = pyr; this.lost = 0; this.C = C || this.C;
    this.pts = list.map((m) => ({ id: this.nextId++, X: m.X, dr: null, s2: 0, s: 1.1, u: m.u, v: m.v, ok: 3, bad: 0, age: 9, fixed: true }));
    const pred = pyr === now ? P : had && pose ? mulPose(mulPose(old.P, invPose(pose)), P) : null;
    const r = pyr === now ? { P } : this.step(now, K, { D, grav, pred });
    if (!r) { Object.assign(this, old); return false; }
    this.vel = had ? old.vel : null;
    // 새로 심어 뒀던 점은 새 자세와 맞는 것만 남김(새 자세로 처음부터 다시 심는 편이 안전)
    if (had) for (const p of old.pts) if (!p.fixed && p.s2 && reproj(this.P, K, p.X, p.u, p.v) < 4 && this.pts.every((q) => Math.abs(q.u - p.u) + Math.abs(q.v - p.v) > 10)) this.pts.push(p);
    if (pyr === now) { this.prev = now; this.quality = 1; }
    return true;
  }
  /** 새 화면 하나. C: 센서 방향(카메라→세계), D: 센서로 본 앞 화면 → 이 화면 회전(카메라 좌표) */
  step(pyr, K, { D = null, grav = null, C = null, pred = null } = {}) {
    if (!this.P || !this.prev) { this.prev = pyr; return null; }
    this.frames++;
    const Pp = pred || (D ? { R: mul3(D, this.P.R), t: mv(D, this.P.t) } : this.vel && this.lost === 0 ? mulPose(this.vel, this.P) : this.P);
    const obs = [], live = [];
    for (const p of this.pts) {
      const c = toCam(Pp, p.X), c1 = toCam(this.P, p.X);
      // 예상 자리: 지금 점 자리 + 자세 변화가 만드는 이동
      let gu = p.u, gv = p.v;
      if (c[2] > 0.05 && c1[2] > 0.05) { gu += K.f * (c[0] / c[2] - c1[0] / c1[2]); gv += K.f * (c[1] / c[2] - c1[1] / c1[2]); }
      const r = klt(this.prev, pyr, p.u, p.v, gu, gv);
      if (!r || r[2] > 16) { p.gone = true; continue; }
      const back = klt(pyr, this.prev, r[0], r[1], p.u, p.v, 1);
      if (!back || Math.hypot(back[0] - p.u, back[1] - p.v) > 1.2) { p.gone = true; continue; }
      p.nu = r[0]; p.nv = r[1];
      obs.push({ X: p.X, u: r[0], v: r[1], s: p.s || S0, dr: p.dr, w: p.w || 1 }); live.push(p);
    }
    const n0 = this.pts.length;
    this.prev = pyr;
    if (C) this.C = C;
    if (obs.length < 8) return this.fail(D);
    const P = solvePose(obs, Pp, K, { prior: D && !pred ? { R: Pp.R, sr: 0.01 + 0.4 * Math.hypot(...logR(D)) } : null, grav });
    if (!P) return this.fail(D);
    let inl = 0, x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, sum = 0;
    for (let i = 0; i < live.length; i++) {
      const p = live[i], o = obs[i], c = toCam(P, p.X);
      p.u = p.nu; p.v = p.nv; p.age++;
      if (c[2] < 0.05) { p.bad += 2; continue; }
      const ru = p.u - K.cx - (K.f * c[0]) / c[2], rv = p.v - K.cy - (K.f * c[1]) / c[2];
      let e = Math.hypot(ru, rv);
      if (p.dr) {
        const D3 = mv(P.R, p.dr), a = K.f / c[2], ju = a * (D3[0] - (c[0] * D3[2]) / c[2]), jv = a * (D3[1] - (c[1] * D3[2]) / c[2]), jj = ju * ju + jv * jv, sm = 1.6 * 1.6;
        // 깊이 방향 성분을 뺀 어긋남만 틀린 점의 증거
        const g = (ju * ru + jv * rv) / (sm + jj), sp = p.s2;
        e = Math.hypot(ru - ju * g * (jj > 0 ? 1 : 0), rv - jv * g);
        if (e < 3 && Math.abs(g) < 3) { p.rho = Math.max(0.01, p.rho - g * Math.sqrt(sp)); p.s2 = Math.max((p.rho * 0.004) ** 2, (sp * sm) / (sm + jj)); this.place(p); } else if (Math.abs(g) >= 3) { if (e < 3 && p.wide < 3) { p.wide++; p.s2 = Math.min((p.rho * 0.6) ** 2, p.s2 * 6); this.place(p); } else p.bad++; } // 시선 방향으로만 어긋남 = 깊이를 잘못 짐작한 것
      }
      if (e < 3) { inl++; p.ok++; if (p.bad > 0) p.bad -= 0.5; sum += e; x0 = Math.min(x0, p.u); x1 = Math.max(x1, p.u); y0 = Math.min(y0, p.v); y1 = Math.max(y1, p.v); } else p.bad++;
    }
    this.pts = this.pts.filter((p) => !p.gone && p.bad < 3);
    const area = ((x1 - x0) * (y1 - y0)) / (K.w * K.h);
    this.stat = { n: n0, live: live.length, inl, area, res: sum / Math.max(1, inl) };
    if (inl < 8 || inl < live.length * 0.4 || area < 0.015) return this.fail(D);
    this.vel = mulPose(P, invPose(this.P)); this.vel.t = this.vel.t.map((v) => v * 0.8);
    this.P = P; this.lost = 0; this.quality = Math.min(1, inl / 30) * Math.min(1, area / 0.08);
    return { P, inl, area };
  }
  fail(D) { // 놓친 화면: 센서로 돌아간 만큼만 돌려 둠
    this.lost++;
    if (D) this.P = { R: mul3(D, this.P.R), t: mv(D, this.P.t) };
    this.quality = 0;
    this.pts = this.pts.filter((p) => !p.gone);
    return null;
  }
  /** 점이 줄면 빈 곳에 새로 심습니다 */
  tracks() { return this.pts.filter((p) => p.ok > 2 && !p.bad).map((p) => ({ id: p.id, u: p.u, v: p.v, X: p.X })); }
  refill(K, want = 110) {
    const n = this.pts.length;
    if (n >= want * 0.75 || this.lost) return 0;
    return this.seed(corners(this.prev[0], this.pts.map((p) => [p.u, p.v]), want - n), K).length;
  }
}

// ---------- 지도에서 지금 자리 찾기 ----------
/** 화면의 (u,v) 에서 위쪽이 향하는 각도(특징점을 읽는 기준 방향). up: 카메라 좌표의 위쪽 */
export const upAngle = (K, up, add = 0) => (u, v) => { const x = (u - K.cx) / K.f, y = (v - K.cy) / K.f; return Math.atan2(up[1] - y * up[2], up[0] - x * up[2]) + add; };
/** 숨긴 쪽과 다른 편에서 볼 때 바닥 무늬가 돌아가 보이는 각도들. 볼 때마다 하나씩 더 시험합니다 */
export const TURNS = [1, -1, 2, -2, 3, -3, 4].map((k) => (k * Math.PI) / 4); // 45도 간격(60도로 하면 그 사이 각도에서 못 찾음)
/** 우연히 닮은 것이 아니라고 믿을 만한지. 같은 나무무늬·타일이 있는 다른 곳은 26점이나 2%를 넘지 못했습니다(만든 방 네 곳으로 잼) */
export const solid = (n, tried) => n >= 26 && n >= tried * 0.02;
/** 위쪽 방향을 z 로 보내는 회전 */
function upright(g) { const z = unit(g), a = Math.abs(z[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0], x = unit(crossV(a, z)), y = crossV(z, x); return [...x, ...y, ...z]; }
/** 위쪽 방향을 알 때 두 점으로 자세를 풂(돌림 1 + 이동 3). 답은 최대 둘 */
export function twoPoint(X1, X2, q1, q2) {
  const dz = X1[2] - X2[2], dx = X1[0] - X2[0], dy = X1[1] - X2[1], L = dx * dx + dy * dy, out = [];
  if (L < 1e-6) return out;
  const swap = Math.abs(q1[2]) < Math.abs(q2[2]);
  // λ1 q1 - λ2 q2 의 높이 = dz, 수평 길이² = L
  const [a, b, s] = swap ? [q2, q1, -1] : [q1, q2, 1], z = dz * s;
  if (Math.abs(a[2]) < 1e-4) return out;
  // λa = (z + λb b.z) / a.z
  const k = b[2] / a[2], m = z / a[2], px = a[0] * k - b[0], py = a[1] * k - b[1], cx = a[0] * m, cy = a[1] * m;
  const A = px * px + py * py, B = 2 * (px * cx + py * cy), C = cx * cx + cy * cy - L, D = B * B - 4 * A * C;
  if (D < 0 || A < 1e-12) return out;
  for (const e of [1, -1]) {
    const lb = (-B + e * Math.sqrt(D)) / (2 * A), la = m + lb * k;
    if (lb < 0.03 || la < 0.03) continue;
    const l1 = swap ? lb : la, vx = s * (px * lb + cx), vy = s * (py * lb + cy);
    const c = (dx * vx + dy * vy) / L, n = (dx * vy - dy * vx) / L, h = Math.hypot(c, n) || 1, co = c / h, si = n / h;
    out.push({ co, si, t: [q1[0] * l1 - (co * X1[0] - si * X1[1]), q1[1] * l1 - (si * X1[0] + co * X1[1]), q1[2] * l1 - X1[2]] });
  }
  return out;
}
function count(P, K, pairs, thr) {
  const R = P.R, t = P.t, t2 = thr * thr; let n = 0;
  for (const p of pairs) {
    const X = p.X, z = R[6] * X[0] + R[7] * X[1] + R[8] * X[2] + t[2];
    if (z < 0.05) continue;
    const du = K.cx + (K.f * (R[0] * X[0] + R[1] * X[1] + R[2] * X[2] + t[0])) / z - p.u, dv = K.cy + (K.f * (R[3] * X[0] + R[4] * X[1] + R[5] * X[2] + t[1])) / z - p.v;
    if (du * du + dv * dv < t2) n++;
  }
  return n;
}
let seedN = 7;
const rnd = (n) => (((seedN = (Math.imul(seedN, 1664525) + 1013904223) >>> 0) / 4294967296) * n) | 0;
function ransacPose(pairs, K, grav, start) { // pairs 는 닮은 순서
  let best = null, bn = 0, limit = grav ? 600 : 220;
  const Am = grav && upright(grav.map), Ac = grav && upright(grav.cam), Act = grav && tr3(Ac);
  if (grav) for (const p of pairs) { p.g = mv(Am, p.X); p.q = mv(Ac, [(p.u - K.cx) / K.f, (p.v - K.cy) / K.f, 1]); }
  for (let it = 0; it < limit; it++) {
    const pool = Math.min(pairs.length, 8 + (it >> 1));
    let cand = [];
    if (grav) {
      const a = pairs[rnd(pool)], b = pairs[rnd(pool)];
      if (a === b || Math.hypot(a.u - b.u, a.v - b.v) < 20) continue;
      cand = twoPoint(a.g, b.g, a.q, b.q).map((s) => ({ R: mul3(Act, mul3([s.co, -s.si, 0, s.si, s.co, 0, 0, 0, 1], Am)), t: mv(Act, s.t) }));
    } else { // 방향 센서가 없으면: 숨길 때의 자세에서 네 점으로 풀어 봄
      const pick = new Set(); while (pick.size < 4) pick.add(rnd(pool));
      const P = solvePose([...pick].map((i) => ({ ...pairs[i], s: 3 })), start, K, { iters: 7, cut: 1e3 });
      if (P) cand = [P];
    }
    for (const P of cand) {
      const n = count(P, K, pairs, grav ? 9 : 6);
      if (n > bn) { bn = n; best = P; const e = n / pairs.length; limit = Math.min(limit, Math.max(40, it + Math.ceil(Math.log(0.005) / Math.log(1 - e ** (grav ? 2 : 4) + 1e-9)))); }
    }
  }
  return best && { P: best, n: bn };
}
/** 자세 P 로 지도 점을 화면에 옮겨 놓고 그 둘레에서 닮은 점을 다시 짝지음 */
export function project2(keys, live, P, K, radius = 9, maxDist = 78) {
  const cell = Math.max(8, radius), grid = new Map();
  for (let j = 0; j < live.n; j++) { const k = ((live.pts[2 * j + 1] / cell) | 0) * 4096 + ((live.pts[2 * j] / cell) | 0); (grid.get(k) || grid.set(k, []).get(k)).push(j); }
  const taken = new Map(), R = P.R, t = P.t;
  let tried = 0;
  for (const key of keys) for (let i = 0; i < key.f.n; i++) {
    const a = key.X[3 * i], b = key.X[3 * i + 1], c = key.X[3 * i + 2], z = R[6] * a + R[7] * b + R[8] * c + t[2];
    if (z < 0.05) continue;
    const u = K.cx + (K.f * (R[0] * a + R[1] * b + R[2] * c + t[0])) / z, v = K.cy + (K.f * (R[3] * a + R[4] * b + R[5] * c + t[1])) / z;
    if (!(u >= 0 && v >= 0 && u < K.w && v < K.h)) continue;
    tried++;
    let bd = maxDist + 1, bj = -1;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) for (const j of grid.get((((v / cell) | 0) + dy) * 4096 + ((u / cell) | 0) + dx) || []) {
      if (Math.hypot(live.pts[2 * j] - u, live.pts[2 * j + 1] - v) > radius) continue;
      const d = hamming(key.f.desc, i, live.desc, j);
      if (d < bd) { bd = d; bj = j; }
    }
    if (bj < 0) continue;
    const pr = taken.get(bj);
    if (!pr || bd < pr.d) taken.set(bj, { X: [a, b, c], u: live.pts[2 * bj], v: live.pts[2 * bj + 1], d: bd });
  }
  return { pairs: [...taken.values()], tried };
}
const NEED_RATE = 0.012;
function settle(keys, live, P, K, grav) {
  let list = null, tried = 0;
  for (const r of [12, 8, 6]) {
    const g = project2(keys, live, P, K, r, r > 6 ? 78 : 66);
    tried = g.tried;
    if (g.pairs.length < 8) return null;
    const Q = solvePose(g.pairs.map((p) => ({ ...p, s: r / 5 })), P, K, { grav, iters: 8 });
    if (!Q) return null;
    P = Q; list = g.pairs;
  }
  list = list.filter((p) => reproj(P, K, p.X, p.u, p.v) < 3);
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const p of list) { x0 = Math.min(x0, p.u); x1 = Math.max(x1, p.u); y0 = Math.min(y0, p.v); y1 = Math.max(y1, p.v); }
  const area = ((x1 - x0) * (y1 - y0)) / (K.w * K.h);
  return { P, list, n: list.length, tried, area };
}
/** keys: [{ f, X(Float32Array 3n), P }]. order: 볼 차례. 결과 { ok, P, list, n, raw, m } */
export function relocate(keys, live, K, { grav = null, order = null, budget = 8, near = null, need = 15 } = {}) {
  if (near) { // 이미 따라가는 중: 예상 자세 둘레에서만 확인
    const s = settle(keys, live, near, K, grav);
    if (s && s.n >= need && s.area > 0.02) return { ok: true, ...s, raw: s.n, m: s.n, used: 0 };
  }
  let best = null, raw = 0, m = 0, used = 0;
  for (const i of order || keys.map((_, k) => k)) {
    if (used >= budget) break;
    used++;
    const key = keys[i], mt = match(key.f, live, 70, 0.88);
    m = Math.max(m, mt.length);
    if (mt.length < 8) continue;
    const r = ransacPose(mt.map(([a, b]) => ({ X: [key.X[3 * a], key.X[3 * a + 1], key.X[3 * a + 2]], u: live.pts[2 * b], v: live.pts[2 * b + 1] })), K, grav, key.P);
    if (!r) continue;
    raw = Math.max(raw, r.n);
    if (r.n < 7) continue;
    const s = settle(keys, live, r.P, K, grav);
    if (s && s.area > 0.02 && (!best || s.n > best.n)) { best = { ...s, k: i }; if (s.n > 40) break; }
  }
  // 맞아야 할 점에 견줘 맞은 점이 너무 적으면 우연
  const ok = Boolean(best) && best.n >= need && best.n > best.tried * NEED_RATE;
  return { ok, P: null, list: [], n: 0, ...(best || {}), raw: Math.max(raw, best?.n || 0), m, used };
}

// ---------- 숨길 때 지도 만들기 ----------
/** 두 자세에서 물건 자리를 보는 방향·거리가 얼마나 다른지 */
export function viewGap(Pa, Pb) {
  const a = camCenter(Pa), b = camCenter(Pb), la = Math.hypot(...a), lb = Math.hypot(...b);
  return { deg: (Math.acos(Math.max(-1, Math.min(1, dot(a, b) / (la * lb)))) * 180) / Math.PI, zoom: Math.abs(Math.log(lb / la)) };
}
/** 담아 둔 화면들끼리 짝을 지어 특징점마다 깊이를 정합니다. caps: [{ f, P }] → [{ f, X, P }] */
export function buildMap(caps, K, top = 320, use = 1e9, mates = 6, links = null) {
  const info = caps.map((c) => {
    const n = Math.min(use, c.f.n), step = c.f.n / n, ids = Array.from({ length: n }, (_, q) => Math.floor(q * step)), nx = new Float64Array(n), ny = new Float64Array(n);
    ids.forEach((a, q) => { nx[q] = (c.f.pts[2 * a] - K.cx) / K.f; ny[q] = (c.f.pts[2 * a + 1] - K.cy) / K.f; });
    return { o: camCenter(c.P), Rt: tr3(c.P.R), ids, nx, ny };
  });
  const n = caps.length, band = 3 / K.f;
  // 화면마다 가까운 화면 몇 장과만 짝을 지음
  const near = caps.map((_, i) => caps.map((_, j) => j).filter((j) => j !== i).sort((a, b) => viewGap(caps[i].P, caps[a].P).deg - viewGap(caps[i].P, caps[b].P).deg).slice(0, mates));
  return caps.map((c, i) => {
    const { f, P } = c, { o, Rt, ids, nx, ny } = info[i], keep = [], Xs = [], ds = [];
    for (let q = 0; q < ids.length; q++) {
      const a = ids[q], d = mv(Rt, [nx[q], ny[q], 1]), hyp = [];
      const rp = -d[2] / o[2];
      if (o[2] > 0 && rp > 0) hyp.push(rp);
      const seen = [];
      for (const j of near[i]) {
        const g = caps[j].f, Pj = caps[j].P, G = info[j], A = mv(Pj.R, d), oj = toCam(Pj, o); // 점(ρ) = A + ρ·oj (동차)
        const L = crossV(A, oj), lm = band * Math.hypot(L[0], L[1]), l0 = L[0], l1 = L[1], l2 = L[2], gx = G.nx, gy = G.ny;
        let bd = 62, bb = -1, br = 0;
        for (let e0 = 0; e0 < gx.length; e0++) {
          const u = gx[e0], v = gy[e0];
          if (Math.abs(l0 * u + l1 * v + l2) > lm) continue;
          const b = G.ids[e0];
          // (A + ρ oj) 의 화면 자리 = (u,v): 두 식의 최소제곱
          const a1 = oj[0] - u * oj[2], a2 = oj[1] - v * oj[2], c1 = u * A[2] - A[0], c2 = v * A[2] - A[1], q = a1 * a1 + a2 * a2;
          const rho = q > 1e-12 ? (a1 * c1 + a2 * c2) / q : 0, z = A[2] + rho * oj[2];
          if (z < 0.05 || rho < -0.01) continue;
          const e = (Math.hypot(a1 * rho - c1, a2 * rho - c2) / z) * K.f;
          if (e > 3) continue;
          const h = hamming(f.desc, a, g.desc, b);
          if (h < bd) { bd = h; bb = b; br = rho; }
        }
        if (bb < 0) continue;
        const u = g.pts[2 * bb], v = g.pts[2 * bb + 1], sens = (K.f * Math.hypot(oj[0] * A[2] - oj[2] * A[0], oj[1] * A[2] - oj[2] * A[1])) / (A[2] + br * oj[2]) ** 2; // px / ρ
        seen.push({ j, u, v, rho: br, sens }); if (sens * Math.max(br, 0.1) > 6) hyp.push(br);
      }
      if (!seen.length) continue;
      const err = (rho, s) => { const r = Math.max(rho, 0.01); return reproj(caps[s.j].P, K, [o[0] + d[0] / r, o[1] + d[1] / r, o[2] + d[2] / r], s.u, s.v); };
      let best = 0, rho = 0;
      for (const h of hyp) { let sc = 0; for (const s of seen) { const e = err(h, s); if (e < 4) sc += 1 - (e / 4) ** 2 * 0.6; } if (sc > best) { best = sc; rho = h; } }
      const good = seen.filter((s) => err(rho, s) < 4);
      if (!good.length) continue;
      let wr = 0, ww = 0;
      for (const s of good) { wr += s.rho * s.sens ** 2; ww += s.sens ** 2; }
      if (ww > 0) rho = wr / ww;
      rho = Math.max(rho, 0.02);
      const rel = 2 / (Math.sqrt(ww) * rho); // 깊이의 상대 오차
      if (rel > 0.2 || (good.length < 2 && n > 3)) continue;
      keep.push(a); Xs.push(o[0] + d[0] / rho, o[1] + d[1] / rho, o[2] + d[2] / rho); ds.push(good.length);
      if (links) links.push({ X: [o[0] + d[0] / rho, o[1] + d[1] / rho, o[2] + d[2] / rho], obs: [{ c: i, u: f.pts[2 * a], v: f.pts[2 * a + 1] }, ...good.map((s) => ({ c: s.j, u: s.u, v: s.v }))] });
    }
    if (keep.length > top) { // 여러 화면에서 확인된 점부터
      const by = keep.map((_, q) => q).sort((a, b) => ds[b] - ds[a] || a - b).slice(0, top).sort((a, b) => a - b), X2 = by.flatMap((q) => Xs.slice(q * 3, q * 3 + 3)), k2 = by.map((q) => keep[q]), d2 = by.map((q) => ds[q]);
      keep.splice(0, keep.length, ...k2); Xs.splice(0, Xs.length, ...X2); ds.splice(0, ds.length, ...d2);
    }
    const k = keep.length, pts = new Float32Array(k * 2), desc = new Uint32Array(k * 8);
    keep.forEach((a, q) => { pts[2 * q] = f.pts[2 * a]; pts[2 * q + 1] = f.pts[2 * a + 1]; desc.set(f.desc.subarray(a * 8, a * 8 + 8), q * 8); });
    return { f: { n: k, pts, desc, w: f.w, h: f.h }, X: Float32Array.from(Xs), P, sup: ds };
  });
}
/** 화면들의 자세와 점을 한꺼번에 맞춥니다(묶음 조정). 첫 화면은 고정. links: [{ X, obs: [{ c, u, v }] }] */
export function bundle(caps, links, K, iters = 8) {
  const n = caps.length - 1, D = n * 6;
  if (n < 1 || links.length < 30) return false;
  let lam = 1e-3, prev = Infinity;
  const cost = (poses, pts) => { let c = 0; links.forEach((l, i) => { for (const o of l.obs) { const e = reproj(poses[o.c], K, pts[i], o.u, o.v), r = Math.min(50, e) / 1.5; c += Math.log(1 + (r * r) / 6); } }); return c; };
  let P = caps.map((c) => c.P), X = links.map((l) => l.X);
  prev = cost(P, X);
  for (let it = 0; it < iters; it++) {
    const A = new Float64Array(D * D), b = new Float64Array(D), store = [];
    for (let i = 0; i < links.length; i++) {
      const V = new Float64Array(9), g = [0, 0, 0], W = [];
      for (const o of links[i].obs) {
        const Pc = P[o.c], R = Pc.R, c = toCam(Pc, X[i]);
        if (c[2] < 0.05) continue;
        const [x, y, z] = c, a = K.f / z, p = -a * x / z, q = -a * y / z, ru = o.u - K.cx - a * x, rv = o.v - K.cy - a * y, r2 = (ru * ru + rv * rv) / 2.25, w = 1 / 2.25 / (1 + r2 / 6);
        const U0 = [a * R[0] + p * R[6], a * R[1] + p * R[7], a * R[2] + p * R[8]], U1 = [a * R[3] + q * R[6], a * R[4] + q * R[7], a * R[5] + q * R[8]];
        for (let k = 0; k < 3; k++) { g[k] += w * (U0[k] * ru + U1[k] * rv); for (let m = 0; m < 3; m++) V[k * 3 + m] += w * (U0[k] * U0[m] + U1[k] * U1[m]); }
        if (!o.c) continue;
        const j0 = [p * y, a * z - p * x, -a * y, a, 0, p], j1 = [-a * z + q * y, -q * x, a * x, 0, a, q], s = (o.c - 1) * 6, w18 = new Float64Array(18);
        for (let k = 0; k < 6; k++) { b[s + k] += w * (j0[k] * ru + j1[k] * rv); for (let m = 0; m < 6; m++) A[(s + k) * D + s + m] += w * (j0[k] * j0[m] + j1[k] * j1[m]); for (let m = 0; m < 3; m++) w18[k * 3 + m] = w * (j0[k] * U0[m] + j1[k] * U1[m]); }
        W.push([s, w18]);
      }
      for (let k = 0; k < 3; k++) V[k * 4] += lam * V[k * 4] + 1e-4;
      const [m0, m1, m2, , m4, m5, , , m8] = V, c0 = m4 * m8 - m5 * m5, c1 = m2 * m5 - m1 * m8, c2 = m1 * m5 - m2 * m4, det = m0 * c0 + m1 * c1 + m2 * c2;
      if (!(Math.abs(det) > 1e-18)) { store.push(null); continue; }
      const I = [c0 / det, c1 / det, c2 / det, c1 / det, (m0 * m8 - m2 * m2) / det, (m1 * m2 - m0 * m5) / det, c2 / det, (m1 * m2 - m0 * m5) / det, (m0 * m4 - m1 * m1) / det];
      const Ig = mv(I, g);
      const Y = W.map(([s, w]) => { const y = new Float64Array(18); for (let k = 0; k < 6; k++) for (let m = 0; m < 3; m++) y[k * 3 + m] = w[k * 3] * I[m] + w[k * 3 + 1] * I[3 + m] + w[k * 3 + 2] * I[6 + m]; for (let k = 0; k < 6; k++) b[s + k] -= w[k * 3] * Ig[0] + w[k * 3 + 1] * Ig[1] + w[k * 3 + 2] * Ig[2]; return y; });
      for (let u = 0; u < W.length; u++) for (let v = 0; v < W.length; v++) { const s = W[u][0], t = W[v][0], y = Y[u], w = W[v][1]; for (let k = 0; k < 6; k++) for (let m = 0; m < 6; m++) A[(s + k) * D + t + m] -= y[k * 3] * w[m * 3] + y[k * 3 + 1] * w[m * 3 + 1] + y[k * 3 + 2] * w[m * 3 + 2]; }
      store.push({ I, g, W });
    }
    for (let i = 0; i < D; i++) A[i * D + i] = A[i * D + i] * (1 + lam) + 1e-3;
    // 촐레스키
    let okA = true;
    for (let i = 0; i < D && okA; i++) for (let j = 0; j <= i; j++) { let s = A[i * D + j]; for (let k = 0; k < j; k++) s -= A[i * D + k] * A[j * D + k]; if (i === j) { if (s <= 0) { okA = false; break; } A[i * D + i] = Math.sqrt(s); } else A[i * D + j] = s / A[j * D + j]; }
    if (!okA) { lam *= 10; continue; }
    const x = new Float64Array(D);
    for (let i = 0; i < D; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= A[i * D + k] * x[k]; x[i] = s / A[i * D + i]; }
    for (let i = D - 1; i >= 0; i--) { let s = x[i]; for (let k = i + 1; k < D; k++) s -= A[k * D + i] * x[k]; x[i] = s / A[i * D + i]; }
    const nP = P.map((p, c) => { if (!c) return p; const s = (c - 1) * 6, E = expR(x[s], x[s + 1], x[s + 2]), t = mv(E, p.t); return { R: ortho(mul3(E, p.R)), t: [t[0] + x[s + 3], t[1] + x[s + 4], t[2] + x[s + 5]] }; });
    const nX = X.map((q, i) => { const z = store[i]; if (!z) return q; const g = [...z.g]; for (const [s, w] of z.W) for (let m = 0; m < 3; m++) for (let k = 0; k < 6; k++) g[m] -= w[k * 3 + m] * x[s + k]; const d = mv(z.I, g); return [q[0] + d[0], q[1] + d[1], q[2] + d[2]]; });
    const c = cost(nP, nX);
    if (c < prev) { const gain = (prev - c) / prev; P = nP; X = nX; prev = c; lam = Math.max(1e-6, lam * 0.2); if (gain < 1e-4) break; } else { lam *= 8; if (lam > 1e3) break; }
  }
  caps.forEach((c, i) => { c.P = P[i]; }); links.forEach((l, i) => { l.X = X[i]; });
  return true;
}
/** 누른 자리 둘레 점들의 높이. list: [{ X, n(믿음) }]. 넓은 면이 아니라 누른 바로 그 자리의 면을 찾습니다(작은 상자 위에 놓았을 때) */
export function tapHeight(P0, K, list, up, need = 0.3) {
  const tap = toCam(P0, [0, 0, 0]), tu = K.cx + (K.f * tap[0]) / tap[2], tv = K.cy + (K.f * tap[1]) / tap[2], near = [];
  for (const l of list) {
    const c = toCam(P0, l.X); if (c[2] < 0.05) continue;
    const d = Math.hypot(K.cx + (K.f * c[0]) / c[2] - tu, K.cy + (K.f * c[1]) / c[2] - tv), h = dot(l.X, up);
    if (d < K.w * 0.2 && h > -3 && h < 0.6) near.push([h, d, Math.min(5, l.n)]);
  }
  // 가까운 점이 드문 밋밋한 면이면 조금 넓게 봄
  const ds = near.map((x) => x[1]).sort((a, b) => a - b), sg = Math.max(K.w * 0.045, Math.min(K.w * 0.11, ds[7] || K.w * 0.11));
  for (const x of near) x[1] = Math.exp(-((x[1] / sg) ** 2) / 2) * x[2];
  if (near.length < 5) return null;
  let best = 0, h = 0, all = 0;
  for (const [, w] of near) all += w;
  // 비탈길·내리막이면 어림한 높이와 크게 다를 수 있음. 다만 멀리 벗어난 높이는 증거가 더 많아야 믿음(상 끝 너머로 보이는 바닥)
  for (const [c] of near) {
    let s = 0, m = 0; const tol = 0.025 * (1 + Math.max(0, -c) * 2);
    for (const [z, w] of near) if (Math.abs(z - c) < tol) { s += w; m += w * z; }
    const k = s * (Math.abs(c) < 0.35 ? 1 : 0.6); if (k > best) { best = k; h = m / s; }
  }
  return best < 3 || best < all * need ? null : h; // 둘레 점이 적거나 높이가 제각각이면 모름
}
/** 물건 바닥을 높이 h 인 면으로 옮기는 좌표 바꿈. 첫 화면에서 보이는 자리와 크기는 그대로입니다 */
export function regroundBy(P0, up, h) {
  if (h == null) return null;
  const o = camCenter(P0), f = h / dot(o, up);
  if (Math.abs(f) < 1e-4 || f > 0.5) return null;
  return { base: o.map((v) => v * f), s: 1 / (1 - f) };
}
export const movePose = (P, g) => { const t = mv(P.R, g.base); return { R: P.R, t: P.t.map((v, i) => (v + t[i]) * g.s) }; };
function reground(caps, links, up, K, need, live) {
  const h = tapHeight(caps[0].P, K, links.map((l) => ({ X: l.X, n: l.obs.length })), up, need) ?? live, g = regroundBy(caps[0].P, up, h);
  if (!g) return null;
  for (const c of caps) c.P = movePose(c.P, g);
  for (const l of links) l.X = l.X.map((v, i) => (v - g.base[i]) * g.s);
  return { ...g, h };
}
/** 숨기기를 마칠 때 한 번: 자세·점을 다듬고 화면마다의 지도를 만듭니다 */
export function polish(caps, K, { up = [0, 0, 1], flat = true, rounds = 2, need = 0.3, live = null } = {}) {
  let shift = 0;
  const moved = [], movePt = (X, gs) => gs.reduce((p, g) => p.map((v, i) => (v - g.base[i]) * g.s), X);
  for (let r = 0; r < rounds; r++) {
    const links = [], ids = new Map();
    // 따라간 점은 여러 화면에 걸쳐 1px 안으로 맞은 짝
    caps.forEach((c, i) => { for (const t of c.tr || []) { const l = ids.get(t.id) || { X: r ? movePt(t.X, moved) : t.X, obs: [] }; l.obs.push({ c: i, u: t.u, v: t.v }); ids.set(t.id, l); } });
    const own = [...ids.values()].filter((l) => l.obs.length >= 2);
    buildMap(caps, K, 1e9, 420, 6, links);
    const strong = links.filter((l) => l.obs.length >= 3), use = [...own, ...(strong.length > 150 ? strong : links)];
    bundle(caps, use, K, r ? 6 : 10);
    if (flat) { const g = reground(caps, use, up, K, need, r ? null : live); if (g) { shift += g.h; moved.push(g); } }
  }
  const map = buildMap(caps, K);
  map.shift = shift;
  return map;
}
