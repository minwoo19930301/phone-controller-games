// 카메라 모형, 평면 자세, 센서 방향, '찾았다' 판정. DOM 없음.
// 카메라 좌표: x 오른쪽, y 아래, z 앞. 평면 좌표: 원점 = 물건 바닥, e3 = 평면 법선(카메라 쪽), G = K [e1 e2 t].
import { mul3, inv3, apply } from './vision.mjs';

export const LONG_FOV = 65; // 폰 후면 카메라의 긴 변 화각(도). 가정값이라 실폰에서 확인이 필요합니다.
export function intrinsics(w, h, fov = LONG_FOV) {
  const f = Math.max(w, h) / 2 / Math.tan((fov * Math.PI) / 360);
  return { f, cx: w / 2, cy: h / 2, w, h };
}
export const Kmat = (K) => [K.f, 0, K.cx, 0, K.f, K.cy, 0, 0, 1];
export const mv = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
export const tr3 = (m) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const sub = (a, b, k = 1) => [a[0] - b[0] * k, a[1] - b[1] * k, a[2] - b[2] * k];
const cols = (a, b, c) => [a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]];

// ---------- 방향 센서 ----------
const RD = Math.PI / 180;
const rx = (a) => [1, 0, 0, 0, Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a)];
const ry = (a) => [Math.cos(a), 0, Math.sin(a), 0, 1, 0, -Math.sin(a), 0, Math.cos(a)];
const rz = (a) => [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0, 0, 0, 1];
/** deviceorientation 값 → 카메라(GL: -z 를 봄) → 세계(y 위) 행렬 */
export function camToWorld(alpha, beta, gamma, screenAngle = 0) {
  return mul3(mul3(mul3(mul3(ry(alpha * RD), rx(beta * RD)), rz(-gamma * RD)), rx(-Math.PI / 2)), rz(-screenAngle * RD));
}
const FLIP = [1, 0, 0, 0, -1, 0, 0, 0, -1];
export const upInCamera = (C) => mv(FLIP, mv(tr3(C), [0, 1, 0]));
/** 아래로 숙인 각도(도). 양수면 내려다봄 */
export const pitchDown = (C) => Math.asin(Math.max(-1, Math.min(1, C[5]))) / RD;
/** 방향 센서가 없을 때: 45도 내려다본다고 칩니다 */
export const upForPitch = (deg) => [0, -Math.cos(deg * RD), -Math.sin(deg * RD)];
/** 마지막 매칭 뒤 폰이 돌아간 만큼 자세를 돌려 줍니다 */
export function rotatePose(pose, Cthen, Cnow) {
  const D = mul3(mul3(FLIP, mul3(tr3(Cnow), Cthen)), FLIP);
  return { R: mul3(D, pose.R), t: mv(D, pose.t) };
}

// ---------- 놓기 ----------
/** 화면의 (u,v) 에 물건 바닥을 두는 평면. mode: 'flat'(바닥·책상) | 'wall'(벽·선반 앞) */
export function makePlane(K, u, v, up, mode = 'flat') {
  up = unit(up);
  const d = [(u - K.cx) / K.f, (v - K.cy) / K.f, 1];
  let e1, e2, n;
  if (mode === 'wall') {
    n = unit(sub([0, 0, 0], sub([0, 0, 1], up, up[2])));
    e2 = up;
    e1 = unit(cross(e2, n));
    if (Math.abs(up[2]) > 0.98) { n = [0, 0, -1]; e2 = [0, -1, 0]; e1 = [1, 0, 0]; }
  } else {
    n = up;
    e1 = unit(sub([1, 0, 0], n, n[0]));
    e2 = cross(n, e1);
  }
  const down = Math.max(0.2, -dot(n, unit(d))) * Math.hypot(d[0], d[1], d[2]);
  const s = 1 / down;
  const t = [d[0] * s, d[1] * s, d[2] * s];
  const R = cols(e1, e2, n);
  return { R, t, dist: Math.hypot(...t), G: mul3(Kmat(K), cols(e1, e2, t)) };
}
/** G = K [r1 r2 t] 를 회전·이동으로 풉니다 */
export function decompose(G, K) {
  const M = mul3(inv3(Kmat(K)), G);
  let a = [M[0], M[3], M[6]], b = [M[1], M[4], M[7]], t = [M[2], M[5], M[8]];
  let k = 2 / (Math.hypot(...a) + Math.hypot(...b));
  if (t[2] * k < 0) k = -k;
  a = a.map((x) => x * k); b = b.map((x) => x * k); t = t.map((x) => x * k);
  // 두 축을 똑같이 벌려 직교로
  const c = unit([a[0] + b[0], a[1] + b[1], a[2] + b[2]]);
  a = unit(a); b = unit(b);
  const n = unit(cross(a, b));
  const p = unit(cross(c, n)); // c 에 수직, 평면 안
  const r1 = unit([c[0] + p[0], c[1] + p[1], c[2] + p[2]]);
  const r2 = unit([c[0] - p[0], c[1] - p[1], c[2] - p[2]]);
  return { R: cols(r1, r2, cross(r1, r2)), t };
}
export const project = (pose, K, X) => {
  const c = mv(pose.R, X);
  const z = c[2] + pose.t[2];
  return z > 0.02 ? [K.cx + (K.f * (c[0] + pose.t[0])) / z, K.cy + (K.f * (c[1] + pose.t[1])) / z, z] : null;
};
/** 물건이 서는 축: 평면 좌표에서의 위·앞 */
export const objectAxes = (mode) => (mode === 'wall' ? { up: [0, 1, 0], front: [0, 0, 1] } : { up: [0, 0, 1], front: [0, -1, 0] });

// ---------- 찾기 ----------
export const HOLD_MS = 1000, FRESH_MS = 700, MIN_APPARENT = 0.085, RETICLE = 0.2;
/** 물건(바닥 원점, 높이 size·폭 size)이 조준 안에 크게 보이는지 */
export function aimState(pose, K, size, mode) {
  const { up } = objectAxes(mode);
  const mid = up.map((v) => v * size * 0.5);
  if (mode === 'wall') mid[2] += size * 0.3;
  const c = project(pose, K, mid);
  if (!c) return { inView: false, centered: false, big: false, apparent: 0, x: 0, y: 0 };
  const apparent = (K.f * size) / c[2] / Math.min(K.w, K.h);
  const off = Math.hypot(c[0] - K.cx, c[1] - K.cy) / Math.min(K.w, K.h);
  return { inView: c[0] >= 0 && c[1] >= 0 && c[0] < K.w && c[1] < K.h, centered: off < RETICLE, big: apparent >= MIN_APPARENT, apparent, x: c[0], y: c[1] };
}
/** 조준을 유지한 시간을 쌓아 갑니다. 최근에 실제로 매칭된 때만 셉니다(센서 추정만으로는 안 됨). */
export function holdStep(held, dt, aim, matchAge) {
  const good = aim.centered && aim.big && matchAge <= FRESH_MS;
  const next = good ? held + Math.min(dt, 120) : Math.max(0, held - dt * 2);
  return { held: next, progress: Math.min(1, next / HOLD_MS), found: next >= HOLD_MS };
}
export { apply, mul3, inv3 };
