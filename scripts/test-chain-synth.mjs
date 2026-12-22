// 산 넘어 산 시험용: 사람 손처럼 흔들리는 동작을 만들어 방향 센서 값으로 바꿉니다(시험과 가짜 폰이 같이 씁니다).
// 본보기(shapes.mjs)의 점을 그대로 쓰지 않고 따로 그립니다.
import { createTracker } from '../public/chain/recognize.mjs';

const TAU = Math.PI * 2, RD = Math.PI / 180;
export function rng(seed) {
  let a = seed >>> 0;
  const r = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  r.range = (lo, hi) => lo + (hi - lo) * r();
  r.gauss = (s = 1) => s * Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(TAU * r());
  r.pick = (l) => l[Math.floor(r() * l.length)];
  return r;
}
const poly = (v, r, j = 0.07) => v.map(([x, y]) => [x + r.gauss(j), y + r.gauss(j)]);
const curve = (f, n = 90) => Array.from({ length: n + 1 }, (_, i) => f(i / n));

// 각 동작을 사람이 그리는 꺾은선. closed 는 시작점과 도는 정도를 흔듭니다.
function ideal(id, r) {
  const ring = (v) => { const p = poly(v, r); p.push(p[0].slice()); return { closed: true, p }; };
  const ngon = (n, a0 = 0) => Array.from({ length: n }, (_, i) => [Math.sin(a0 + (i * TAU) / n), -Math.cos(a0 + (i * TAU) / n)]);
  switch (id) {
    case 'circle': { const e = r.gauss(0.05); return { closed: true, p: curve((u) => [Math.sin(u * TAU) * (1 + e * Math.cos(2 * u * TAU)), -Math.cos(u * TAU)]) }; }
    case 'triangle': return ring(ngon(3).map(([x, y]) => [x * 1.05, y]));
    case 'square': return ring([[-1, -0.95], [1, -0.95], [1, 0.95], [-1, 0.95]]);
    case 'star': { const v = ngon(5); return ring([v[0], v[2], v[4], v[1], v[3]]); }
    case 'heart': { // 위 두 개의 둥근 봉우리와 아래 뾰족
      const left = curve((u) => { const a = u * Math.PI; return [-0.5 - 0.5 * Math.cos(a), -0.35 - 0.5 * Math.sin(a)]; }, 20); // -1 → 0 (위로 둥글게)
      const right = curve((u) => { const a = u * Math.PI; return [0.5 - 0.5 * Math.cos(a), -0.35 - 0.5 * Math.sin(a)]; }, 20);
      const p = [...left, ...right.slice(1), [0.8, 0.25], [0, 1], [-0.8, 0.25], left[0].slice()];
      return { closed: true, p };
    }
    case 'eight': {
      const k = r.range(0.75, 1.15);
      // 위 고리: 가운데에서 위로 한 바퀴, 아래 고리: 가운데에서 아래로 반대로 한 바퀴
      const a = curve((u) => { const t = Math.PI + u * TAU; return [0.5 * k * Math.sin(t), -0.5 - 0.5 * Math.cos(t)]; }, 45);
      const b = curve((u) => { const t = -u * TAU; return [0.55 * k * Math.sin(t), 0.5 - 0.5 * Math.cos(t)]; }, 45);
      return { closed: true, p: [...a, ...b.slice(1)] };
    }
    case 'zigzag': return { closed: false, p: poly([[-1.3, 0.55], [-0.65, -0.6], [0, 0.55], [0.65, -0.6], [1.3, 0.55]], r) };
    case 'bolt': return { closed: false, p: poly([[-0.85, -0.85], [0.85, -0.9], [-0.85, 0.85], [0.9, 0.85]], r, 0.09) };
    case 'spiral': { const turns = r.range(2, 2.9); return { closed: false, p: curve((u) => { const a = u * TAU * turns, q = 0.08 + 0.92 * u; return [q * Math.sin(a), -q * Math.cos(a)]; }, 140) }; }
    case 'updown': case 'leftright': {
      const n = r.pick([2, 2, 3, 4]);
      const v = Array.from({ length: n + 1 }, (_, i) => (i % 2 ? [r.gauss(0.09), 1 + r.gauss(0.1)] : [r.gauss(0.09), -1 + r.gauss(0.1)]));
      return { closed: false, p: id === 'updown' ? v : v.map(([x, y]) => [y, x]) };
    }
    default: return null;
  }
}
function dense(p, n = 300) {
  const L = [0];
  for (let i = 1; i < p.length; i++) L.push(L[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
  const out = [];
  let k = 1;
  for (let i = 0; i < n; i++) {
    const s = (L[L.length - 1] * i) / (n - 1);
    while (k < p.length - 1 && L[k] < s) k++;
    const u = (s - L[k - 1]) / (L[k] - L[k - 1] || 1);
    out.push([p[k - 1][0] + (p[k][0] - p[k - 1][0]) * u, p[k - 1][1] + (p[k][1] - p[k - 1][1]) * u]);
  }
  return out;
}

// 사람 같은 동작 한 번. 반환: { dur(ms), at(t) → { yaw, pitch, roll, acc } }
// move: 시작 자리로 옮겨 가는 움직임(앞)과 다 그리고 손을 되돌리는 움직임(뒤)이 창 안에 섞이는 정도(0~1)
export function motion(id, r, { windowMs = 2600, hard = 1, move = 0 } = {}) {
  let delay = r.range(150, 450);
  const plain = id === 'stab' || id === 'twist' || id === 'still';
  const lead = !plain && r() < move * 0.6 ? { ms: r.range(160, 320), hold: r.range(50, 160), x: r.gauss(0.8), y: r.gauss(0.8) } : null;
  const tail = !plain && r() < move * 0.6 ? { ms: r.range(180, 350), hold: r.range(60, 200), x: r.gauss(0.6), y: r.gauss(0.6) } : null;
  const t0 = delay;
  if (lead) delay += lead.ms + lead.hold;
  let moveMs = r.range(1100, 1950);
  if (id === 'star' || id === 'spiral') moveMs = r.range(1500, 2050);
  moveMs = Math.max(800, Math.min(moveMs, windowMs - delay - 60 - (tail ? tail.hold + 120 : 0)));
  const size = r.range(24, 62); // 화면에서 본 지름(도)
  const tilt = clamp(r.gauss(8 * hard), -20, 20) * RD;
  const sx = r.range(0.82, 1.22), sy = r.range(0.82, 1.22);
  const drift = [r.gauss(0.05 * hard), r.gauss(0.05 * hard)];
  const wob = [r.range(0, TAU), r.range(0, TAU), r.range(1.2, 2.6), Math.abs(r.gauss(0.03 * hard))];
  const warp = [r.range(0, TAU), r.range(0, 0.16)];
  const roll0 = r.gauss(5);
  if (id === 'stab' || id === 'twist' || id === 'still') {
    const amp = r.range(140, 260), n = r.pick([1, 1.5, 2]), peak = r.range(13, 28), sm = r.range(3, 9);
    const t1 = delay + r.range(0, 500);
    return {
      at(t) {
        const u = clamp((t - delay) / moveMs, 0, 1);
        const jit = [Math.sin(t / 130 + wob[0]) * 0.7 + r.gauss(0.2), Math.sin(t / 170 + wob[1]) * 0.7 + r.gauss(0.2)];
        if (id === 'still') return { yaw: jit[0], pitch: jit[1], roll: r.gauss(1), acc: r.gauss(0.4) };
        if (id === 'twist') return { yaw: jit[0] * sm * 0.6, pitch: jit[1] * sm * 0.6, roll: roll0 + (amp / 2) * Math.sin(u * n * TAU), acc: r.gauss(0.6) };
        const d = (t - t1) / 90;
        const acc = peak * Math.exp(-d * d) - peak * 0.7 * Math.exp(-(((t - t1 - 230) / 110) ** 2)) + r.gauss(0.6);
        const bump = Math.exp(-(((t - t1) / 260) ** 2));
        return { yaw: jit[0] + bump * sm * 0.6, pitch: jit[1] + bump * sm, roll: roll0 + bump * r.gauss(3), acc };
      }
    };
  }
  let p;
  if (id === 'scribble') { p = []; let x = 0, y = 0; for (let i = 0; i < 14; i++) { x = clamp(x + r.gauss(0.8), -1, 1); y = clamp(y + r.gauss(0.8), -1, 1); p.push([x, y]); } p = { closed: false, p }; }
  else if (id.startsWith('half:')) { const q = ideal(id.slice(5), r); p = { closed: false, p: dense(q.p).slice(0, 165) }; }
  else p = ideal(id, r);
  let pts = dense(p.p);
  if (p.closed) {
    const loop = pts.slice(0, -1), n = loop.length;
    const start = r.pick([0, Math.floor(r() * n)]);
    const cover = r.range(0.93, 1.1);
    const dir = r() < 0.5 ? 1 : -1;
    pts = Array.from({ length: Math.round(n * cover) }, (_, i) => loop[(((start + dir * i) % n) + n) % n]);
  } else if (id !== 'spiral') {
    if (r() < 0.5) pts = pts.map(([x, y]) => [-x, y]);
  } else {
    if (r() < 0.5) pts = pts.slice().reverse();
    if (r() < 0.5) pts = pts.map(([x, y]) => [-x, y]);
  }
  // 모서리를 둥글게
  const w = Math.round(r.range(3, 9));
  pts = pts.map((_, i) => { let x = 0, y = 0, c = 0; for (let j = Math.max(0, i - w); j <= Math.min(pts.length - 1, i + w); j++) { x += pts[j][0]; y += pts[j][1]; c++; } return [x / c, y / c]; });
  const c = Math.cos(tilt), s = Math.sin(tilt);
  return {
    at(t) {
      let u = clamp((t - delay) / moveMs, 0, 1);
      u = clamp(u + warp[1] * Math.sin(u * TAU * 2 + warp[0]) / TAU, 0, 1);
      const i = u * (pts.length - 1), k = Math.min(pts.length - 2, Math.floor(i)), f = i - k;
      let x = pts[k][0] + (pts[k + 1][0] - pts[k][0]) * f, y = pts[k][1] + (pts[k + 1][1] - pts[k][1]) * f;
      x += wob[3] * Math.sin(u * TAU * wob[2] + wob[0]) + drift[0] * u;
      y += wob[3] * Math.sin(u * TAU * wob[2] * 1.3 + wob[1]) + drift[1] * u;
      if (lead && t < delay) { const q = 1 - ease(clamp((t - t0) / lead.ms, 0, 1)); x += lead.x * q; y += lead.y * q; }
      if (tail) { const q = ease(clamp((t - delay - moveMs - tail.hold) / tail.ms, 0, 1)); x += (tail.x - x) * q; y += (tail.y - y) * q; }
      x *= sx; y *= sy;
      const rx = x * c - y * s, ry = x * s + y * c;
      return { yaw: (rx * size) / 2 + r.gauss(0.25), pitch: (-ry * size) / 2 + r.gauss(0.25), roll: roll0 + 14 * Math.sin(u * 3 + wob[0]), acc: r.gauss(1.1) };
    }
  };
}
const ease = (u) => u * u * (3 - 2 * u);
function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }

// yaw/pitch/roll → deviceorientation 값. grip 'flat' 은 지휘봉처럼, 'up' 은 폰을 세워 쥔 자세.
const mul = (a, b) => [0, 1, 2].map((i) => [0, 1, 2].map((j) => a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j]));
const Rx = (a) => [[1, 0, 0], [0, Math.cos(a), -Math.sin(a)], [0, Math.sin(a), Math.cos(a)]];
const Ry = (a) => [[Math.cos(a), 0, Math.sin(a)], [0, 1, 0], [-Math.sin(a), 0, Math.cos(a)]];
const Rz = (a) => [[Math.cos(a), -Math.sin(a), 0], [Math.sin(a), Math.cos(a), 0], [0, 0, 1]];
// base: 가만히 든 각(도). wrist: 몸이 아니라 손목 축으로 돌리는 사람(든 각이 크면 궤적이 휘어집니다). long: 비틀 때 폰의 긴 축으로 돌립니다.
export function toEvent(s, grip, heading = 0, { base = 0, wrist = false, long = false } = {}) {
  // 가리키는 방향(yaw, pitch)과 그 축 둘레의 비틀기(roll)
  const R = Rz(-s.roll * RD);
  let m = wrist ? mul(mul(Ry(heading * RD), Rx(base * RD)), mul(Ry(-s.yaw * RD), Rx(s.pitch * RD)))
    : mul(Ry((-s.yaw + heading) * RD), Rx((s.pitch + base) * RD));
  if (!(long && grip === 'up')) m = mul(m, R);
  if (grip === 'up') m = mul(m, Rx(90 * RD));
  if (long && grip === 'up') m = mul(m, R);
  // m = Ry(alpha)·Rx(beta)·Rz(-gamma)
  const beta = Math.asin(clamp(-m[1][2], -1, 1));
  let alpha, gz;
  if (Math.abs(m[1][2]) < 0.9999) { alpha = Math.atan2(m[0][2], m[2][2]); gz = Math.atan2(m[1][0], m[1][1]); }
  else { alpha = Math.atan2(-m[2][0], m[0][0]); gz = 0; }
  // 내지르는 힘은 가만히 든 각과 상관없이 앞(수평)으로 나갑니다
  const c = Math.cos(base * RD), n = Math.sin(base * RD);
  return { o: { alpha: alpha / RD, beta: beta / RD, gamma: -gz / RD }, a: grip === 'up' ? { x: 0, y: -s.acc * n, z: -s.acc * c } : { x: 0, y: s.acc * c, z: s.acc * -n } };
}
// 창 하나를 센서처럼 뽑아 판정기가 받는 모양으로
export function capture(id, r, { windowMs = 2600, grip, hz, hard = 1, move = 0, posture = 0 } = {}) {
  grip = grip || (r() < 0.6 ? 'flat' : 'up');
  hz = hz || r.pick([30, 60, 60]);
  const m = motion(id, r, { windowMs, hard, move });
  const pose = { base: posture * (grip === 'up' ? r.range(-42, 0) : r.range(-20, 40)), wrist: r() < 0.5, long: id === 'twist' && posture > 0 && r() < 0.5 };
  const tr = createTracker();
  const heading = r.range(0, 360);
  const out = [];
  for (let t = 0; t < windowMs; t += 1000 / hz) {
    const e = toEvent(m.at(t), grip, heading, pose);
    out.push(tr.push(t, e.o, e.a));
  }
  return out;
}
