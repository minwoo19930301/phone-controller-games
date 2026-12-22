// 산 넘어 산 동작 판정(순수 로직, DOM 없음).
//   createTracker(): 방향·가속도 값을 화면에서 본 궤적(yaw, pitch 도)·비틀기(roll 도)·앞으로 가속도로 바꿉니다.
//   analyze(samples): 2~3초 한 창의 궤적을 본보기와 비교합니다. judge(result, id, level): 맞았는지와 0~100 점수.
import { SHAPES, SHAPE_IDS } from './shapes.mjs';

const RD = Math.PI / 180;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const N = 48;

// ---------- 방향 → 궤적 ----------
function qFromEuler(x, y, z) {
  const c1 = Math.cos(x / 2), c2 = Math.cos(y / 2), c3 = Math.cos(z / 2);
  const s1 = Math.sin(x / 2), s2 = Math.sin(y / 2), s3 = Math.sin(z / 2);
  return [s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 - s1 * s2 * c3, c1 * c2 * c3 + s1 * s2 * s3];
}
function qRot(q, v) {
  const [x, y, z, w] = q;
  const ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2], iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2];
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// 창마다 새로 만듭니다(첫 값이 기준 자세라서 '중앙 맞추기'가 필요 없고 흘러감도 쌓이지 않습니다).
// 폰을 지휘봉처럼 눕혀 쥐면 윗쪽 끝이, 세워 쥐고 화면을 보면 뒤 카메라 쪽이 가리키는 방향입니다.
export function createTracker() {
  let basis = null, prevSide = null, prevSide2 = null, roll = 0, roll2 = 0, grav = null;
  // 앞서의 옆 방향을 지금 축(p)에 수직으로 옮겨 놓고, 그 사이 돌아간 각(도)
  const spun = (was, now, p) => {
    const d = dot(was, p), a = norm([was[0] - p[0] * d, was[1] - p[1] * d, was[2] - p[2] * d]);
    return Math.atan2(dot(cross(a, now), p), dot(a, now)) / RD;
  };
  return {
    push(t, o, acc, accG) {
      if (!o) return null;
      const q = qFromEuler((o.beta || 0) * RD, (o.alpha || 0) * RD, -(o.gamma || 0) * RD);
      const top = qRot(q, [0, 0, -1]), face = qRot(q, [0, 1, 0]), side = qRot(q, [1, 0, 0]);
      if (!basis) {
        const back = top[1] > 0.72;
        const p0 = back ? [-face[0], -face[1], -face[2]] : top;
        let f = [p0[0], 0, p0[2]];
        if (Math.hypot(f[0], f[2]) < 0.2) f = [-face[0], 0, -face[2]];
        if (Math.hypot(f[0], f[2]) < 0.2) f = [0, 0, -1];
        f = norm(f);
        basis = { back, f, r: norm(cross(f, [0, 1, 0])), pitch0: Math.asin(clamp(p0[1], -1, 1)), yaw: 0 };
      }
      const p = basis.back ? [-face[0], -face[1], -face[2]] : top;
      const yaw = Math.atan2(dot(p, basis.r), dot(p, basis.f)) / RD;
      let dy = yaw - basis.yaw;
      dy -= 360 * Math.round(dy / 360);
      basis.yaw += dy;
      const pitch = (Math.asin(clamp(p[1], -1, 1)) - basis.pitch0) / RD;
      // 비틀기: 가리키는 축 둘레와, 세워 쥐었을 때 폰의 긴 축 둘레를 둘 다 셉니다(사람마다 손잡이처럼 돌리는 축이 달라요)
      const p2 = basis.back ? top : [-face[0], -face[1], -face[2]];
      if (prevSide) { roll += spun(prevSide, side, p); roll2 += spun(prevSide2, side, p2); }
      prevSide = side; prevSide2 = side;
      let lin = acc && Number.isFinite(acc.x) ? [acc.x, acc.y, acc.z] : null;
      if (!lin && accG && Number.isFinite(accG.x)) {
        const g = [accG.x, accG.y, accG.z];
        grav = grav ? grav.map((v, i) => v * 0.85 + g[i] * 0.15) : g;
        lin = g.map((v, i) => v - grav[i]);
      }
      // 찌르기: 폰을 어떤 각도로 들었든 몸 앞쪽(수평)으로 내지른 힘
      const along = lin ? dot(qRot(q, [lin[0], lin[2], -lin[1]]), basis.f) : 0;
      const local = (v) => [dot(v, basis.r), v[1], dot(v, basis.f)];
      return { t, x: basis.yaw, y: -pitch, d: local(p), d2: local(p2), roll, roll2, acc: along };
    }
  };
}

// ---------- 다듬기 ----------
function smooth(pts, win) {
  return pts.map((_, i) => {
    let x = 0, y = 0, n = 0;
    for (let j = Math.max(0, i - win); j <= Math.min(pts.length - 1, i + win); j++) { x += pts[j][0]; y += pts[j][1]; n++; }
    return [x / n, y / n];
  });
}
const length = (p) => { let l = 0; for (let i = 1; i < p.length; i++) l += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return l; };
export function resample(p, n = N) {
  const total = length(p);
  if (total < 1e-6) return Array.from({ length: n }, () => [p[0][0], p[0][1]]);
  const step = total / (n - 1);
  const out = [[p[0][0], p[0][1]]];
  let acc = 0, i = 1, a = p[0];
  while (out.length < n && i < p.length) {
    const b = p[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (acc + d >= step && d > 0) {
      const u = (step - acc) / d;
      a = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
      out.push(a);
      acc = 0;
    } else { acc += d; a = b; i++; }
  }
  while (out.length < n) out.push([p[p.length - 1][0], p[p.length - 1][1]]);
  return out;
}
function bounds(p) {
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const [x, y] of p) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return { x0, x1, y0, y1, w: x1 - x0, h: y1 - y0 };
}
// 가운데를 0, 긴 변을 1 로 맞춥니다(가로세로를 따로 늘리지 않아야 선과 도형이 섞이지 않습니다).
export function normalise(p) {
  const b = bounds(p), s = Math.max(b.w, b.h) || 1, cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
  return p.map(([x, y]) => [(x - cx) / s, (y - cy) / s]);
}
function rotate(p, deg) {
  const c = Math.cos(deg * RD), s = Math.sin(deg * RD);
  return p.map(([x, y]) => [x * c - y * s, x * s + y * c]);
}

// ---------- 본보기 ----------
function cycle(poly, shift, cover) {
  // 닫힌 도형을 shift(0~1) 자리에서 시작해 cover 바퀴만큼 따라갑니다
  const dense = resample(poly, 121).slice(0, 120);
  const count = Math.round(120 * cover);
  const s = Math.round(shift * 120);
  return Array.from({ length: count + 1 }, (_, i) => dense[(s + i) % 120]);
}
// 꺾임: total = 방향이 바뀐 각의 합(도, 바퀴 수를 가릅니다), peak = 그중 가장 많이 꺾인 몇 군데가 차지하는 몫(모서리가 있는지)
export function turning(p) {
  const q = resample(p, 40);
  const a = [];
  for (let i = 2; i < q.length - 2; i++) {
    const u = Math.atan2(q[i][1] - q[i - 2][1], q[i][0] - q[i - 2][0]), v = Math.atan2(q[i + 2][1] - q[i][1], q[i + 2][0] - q[i][0]);
    let d = v - u;
    d -= Math.PI * 2 * Math.round(d / (Math.PI * 2));
    a.push(Math.abs(d) / RD / 2);
  }
  const total = a.reduce((x, y) => x + y, 0);
  const top = a.slice().sort((x, y) => y - x).slice(0, 7).reduce((x, y) => x + y, 0);
  return { total, peak: total ? top / total : 0 };
}
// 도는 방향이 뒤집히는 몫(0~0.5): 동그라미·네모·별은 한쪽으로만 돌고, 하트는 오목한 곳에서, 8자·지그재그는 절반쯤 뒤집힙니다
export function reversal(p) {
  const q = resample(smooth(p, 2), 40);
  let pos = 0, neg = 0;
  for (let i = 2; i < q.length - 2; i++) {
    let d = Math.atan2(q[i + 2][1] - q[i][1], q[i + 2][0] - q[i][0]) - Math.atan2(q[i][1] - q[i - 2][1], q[i][0] - q[i - 2][0]);
    d -= Math.PI * 2 * Math.round(d / (Math.PI * 2));
    if (Math.abs(d) > 2.6) continue; // 되돌아오는 꺾임(위아래·좌우)은 방향을 정할 수 없습니다
    if (d > 0) pos += d; else neg -= d;
  }
  return pos + neg > 0.8 ? Math.min(pos, neg) / (pos + neg) : 0;
}
// 거친 비교용: 점 C 개, 무게중심 0, 크기 1. 가장 잘 맞는 회전각은 내적·외적 합으로 바로 나옵니다.
const C = 16;
function coarse(p) {
  const q = resample(p, C), o = new Float64Array(C * 2);
  let mx = 0, my = 0, e = 0;
  for (const [x, y] of q) { mx += x / C; my += y / C; }
  for (const [x, y] of q) e += (x - mx) ** 2 + (y - my) ** 2;
  e = Math.sqrt(e) || 1;
  q.forEach(([x, y], i) => { o[i * 2] = (x - mx) / e; o[i * 2 + 1] = (y - my) / e; });
  return o;
}
function tangents(p) {
  return p.map((_, i) => {
    const a = p[Math.max(0, i - 2)], b = p[Math.min(p.length - 1, i + 2)];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
  });
}
const TEMPLATES = {};
for (const id of SHAPE_IDS) {
  const S = SHAPES[id];
  const list = [];
  for (const base of [S.pts, ...(S.extra || [])]) {
    const variants = [];
    if (S.closed) for (let k = 0; k < 24; k++) for (const cover of [0.93, 1, 1.1]) variants.push(cycle(base, k / 24, cover));
    else {
      variants.push(base);
      variants.push(base.map(([x, y]) => [-x, y])); // 왼손·반대 방향
      variants.push(base.map(([x, y]) => [x, -y]));
      variants.push(base.map(([x, y]) => [-x, -y]));
    }
    for (const v of variants) {
      for (const dir of [v, v.slice().reverse()]) {
        const r = normalise(resample(dir));
        list.push({ p: r, d: tangents(r), c: coarse(r), len: length(r), rev: reversal(r), ...turning(smooth(r, 1)) }); // 사람은 모서리를 둥글게 그리므로 본보기도 살짝 둥글려 잽니다
      }
    }
  }
  TEMPLATES[id] = list;
}

const TW = 0.11; // 진행 방향 차이의 무게(모서리가 있는 도형과 둥근 도형을 가릅니다)
const cost = (a, da, b, db, i, j) => Math.hypot(a[i][0] - b[j][0], a[i][1] - b[j][1]) + TW * (1 - (da[i][0] * db[j][0] + da[i][1] * db[j][1]));
function flat(a, da, t) {
  let s = 0;
  for (let i = 0; i < N; i++) s += cost(a, da, t.p, t.d, i, i);
  return s / N;
}
function dtw(a, da, t, band = 4) {
  let prev = new Array(N).fill(1e9), cur = new Array(N).fill(1e9);
  for (let i = 0; i < N; i++) {
    cur.fill(1e9);
    for (let j = Math.max(0, i - band); j <= Math.min(N - 1, i + band); j++) {
      const c = cost(a, da, t.p, t.d, i, j);
      if (i === 0 && j === 0) cur[j] = c;
      else cur[j] = c + Math.min(prev[j], j > 0 ? cur[j - 1] : 1e9, j > 0 ? prev[j - 1] : 1e9);
    }
    [prev, cur] = [cur, prev];
  }
  return prev[N - 1] / N;
}

const TILT = 26 * RD; // 기울여 쥔 것을 이만큼까지 되돌려 봅니다
const KEEP = 10;
function shapeDistance(cands, id) {
  const line = id === 'updown' || id === 'leftright'; // 곧은 왕복은 도는 방향이 따로 없습니다
  const top = []; // 거칠게 가장 가까운 짝 몇 개만 DTW 로 다시 잽니다
  let worst = 1e9;
  for (const c of cands) {
    for (const t of TEMPLATES[id]) {
      const A = c.c, B = t.c;
      let dt = 0, cr = 0;
      for (let i = 0; i < C * 2; i += 2) { dt += A[i] * B[i] + A[i + 1] * B[i + 1]; cr += A[i] * B[i + 1] - A[i + 1] * B[i]; }
      const ang = clamp(Math.atan2(cr, dt), -TILT, TILT);
      // 회전한 뒤 남는 차이(두 도형 크기가 1 이라 내적만 있으면 됩니다). 뒤의 벌점과 단위를 맞추려고 0.6 을 곱합니다.
      const d = 0.6 * Math.sqrt(Math.max(0, 2 - 2 * (dt * Math.cos(ang) + cr * Math.sin(ang)))) + c.pen;
      if (d >= worst) continue;
      top.push({ d, c, t, ang });
      top.sort((x, y) => x.d - y.d);
      if (top.length > KEEP) top.pop();
      if (top.length === KEEP) worst = top[KEEP - 1].d;
    }
  }
  let best = 1e9, src = null;
  for (const { c, t, ang } of top) {
    const p = normalise(rotate(c.p, ang / RD)), d = tangents(p), len = length(p);
    const r = len / t.len; // 길이가 크게 다르면(마구 흔든 것, 반만 그린 것) 벌점
    const pen = c.pen + 0.02 * (ang / (22 * RD)) ** 2 + 0.16 * Math.max(0, Math.abs(Math.log(r)) - 0.18)
      + 0.00022 * Math.max(0, Math.abs(c.total - t.total) - 140) + 0.5 * Math.max(0, Math.abs(c.peak - t.peak) - 0.09)
      + (line ? 0 : REV * Math.max(0, Math.abs(c.rev - t.rev) - 0.08));
    const v = dtw(p, d, t) * 0.6 + flat(p, d, t) * 0.4 + pen;
    if (v < best) { best = v; src = c.src; }
  }
  return { d: best, src };
}
const REV = 0.4;

// ---------- 한 창 판정 ----------
const CUT = 0.008; // 멈춘 곳에서 끊어 본 후보의 벌점
// 견줄 때의 가중: 동그라미를 그리면 동그라미와의 거리가 다른 모양의 3분의 1도 안 됩니다. 애매하면 모서리를 둥글린 네모 같은 다른 모양으로 봅니다
const BIAS = { circle: 1.65 };
const meanDir = (l) => norm(l.reduce((m, v) => [m[0] + v[0], m[1] + v[1], m[2] + v[2]], [0, 0, 0]));
// 가리킨 방향이 가운데에서 가장 멀리 벗어난 각의 두 배(도)
const spreadOf = (l, m) => 2 * Math.acos(clamp(Math.min(...l.map((v) => dot(v, m))), -1, 1)) / RD;
export const MIN_EXTENT = 11; // 도. 이보다 작게 그리면 동작으로 치지 않습니다
export const TWIST_DEG = 100, STAB_ACC = 9;

// samples: createTracker 의 결과(또는 터치: {t, x, y} 를 화면 px 로, touch: true)
export function analyze(samples, { touch = false, ids = SHAPE_IDS } = {}) {
  const out = { shape: {}, best: null, extent: 0, roll: 0, roll2: 0, spread: 0, spread2: 0, stab: 0, path: [], reason: null, onset: 0, dur: 0 };
  if (!samples || samples.length < 6) { out.reason = 'still'; return out; }
  const t0 = samples[0].t;
  let lo = 1e9, hi = -1e9, lo2 = 1e9, hi2 = -1e9, peak = 0, trough = 0;
  for (const s of samples) {
    if (s.roll !== undefined) { lo = Math.min(lo, s.roll); hi = Math.max(hi, s.roll); lo2 = Math.min(lo2, s.roll2); hi2 = Math.max(hi2, s.roll2); }
    if (s.acc !== undefined) { peak = Math.max(peak, s.acc); trough = Math.min(trough, s.acc); }
  }
  out.roll = hi > lo ? hi - lo : 0;
  out.stab = Math.max(peak, -trough * 0.8);
  out.roll2 = hi2 > lo2 ? hi2 - lo2 : 0;
  // 궤적을 펴는 두 가지: 몸을 돌리는 사람(좌우각·높이각 그대로)과, 든 각에서 손목만 돌리는 사람(가리킨 곳들의 가운데를 정면으로)
  // 폰을 비스듬히(약 30~65도) 들면 윗끝으로 가리키는지 뒷면으로 가리키는지 알 수 없어 둘 다 봅니다.
  const views = [samples.map((s) => [s.x, s.y])];
  if (samples[0].d) {
    const centred = (dirs, m) => {
      const h = Math.hypot(m[0], m[2]) || 1, r = [m[2] / h, 0, -m[0] / h], u = cross(m, r);
      return dirs.map((d) => [Math.atan2(dot(d, r), dot(d, m)) / RD, -Math.asin(clamp(dot(d, u), -1, 1)) / RD]);
    };
    const d1 = samples.map((s) => s.d), d2 = samples.map((s) => s.d2), m1 = meanDir(d1), m2 = meanDir(d2);
    out.spread = spreadOf(d1, m1);
    out.spread2 = spreadOf(d2, m2);
    if (Math.abs(m1[1]) > 0.2 || d1.some((d) => Math.abs(d[1]) > 0.7)) views.push(centred(d1, m1));
    if (Math.abs(m1[1]) > 0.42) {
      const h = Math.atan2(m2[0], m2[2]);
      views.push(centred(d2, m2), d2.map((d) => { let y = Math.atan2(d[0], d[2]) - h; y -= Math.PI * 2 * Math.round(y / (Math.PI * 2)); return [y / RD, -Math.asin(clamp(d[1], -1, 1)) / RD]; }));
    }
  }
  const win = samples.length > 90 ? 3 : samples.length > 60 ? 2 : 1;
  const raws = views.map((v) => smooth(v, win)), raw = raws[0];
  // 앞뒤로 가만히 있던 부분을 잘라 냅니다
  const half = Math.max(1, Math.min(3, Math.round(50 / Math.max(5, (samples[samples.length - 1].t - t0) / samples.length)))); // 약 0.05초 앞뒤로 잰 빠르기
  const sp = raw.map((p, i) => {
    const j = Math.max(0, i - half), k = Math.min(raw.length - 1, i + half);
    return Math.hypot(raw[k][0] - raw[j][0], raw[k][1] - raw[j][1]) / Math.max(30, samples[k].t - samples[j].t);
  });
  const sorted = sp.slice().sort((a, b) => a - b);
  const th = sorted[Math.floor(sorted.length * 0.9)] * 0.2;
  let a = 0, b = raw.length - 1;
  while (a < b && sp[a] < th) a++;
  while (b > a && sp[b] < th) b--;
  const cut = raw.slice(a, b + 1);
  out.onset = samples[a].t - t0;
  out.dur = samples[b].t - samples[a].t;
  const box = bounds(cut.length ? cut : raw);
  // 머리 위·발밑을 가리키면 좌우각이 부풀기 때문에 보기마다 재서 작은 쪽을 씁니다
  out.extent = Math.min(...raws.map((v) => { const q = bounds(v.slice(a, b + 1)); return Math.max(q.w, q.h); }));
  const keep = (part) => { const q = bounds(part); out.path = resample(part, 32).map(([x, y]) => [x - (q.x0 + q.x1) / 2, y - (q.y0 + q.y1) / 2]); };
  if (cut.length >= 2) keep(cut);
  if (cut.length < 4 || out.extent < (touch ? 50 : MIN_EXTENT)) { out.reason = 'small'; return out; }

  // 시작 자리로 옮기거나 다 그리고 손을 되돌린 움직임: 잠깐 멈춘 곳에서 끊어 봅니다
  const starts = [[a, 0]], ends = [[b, 0]];
  const along = [0];
  for (let i = a + 1; i <= b; i++) along.push(along[along.length - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]));
  const all = along[along.length - 1] || 1, at = (f) => { let i = 0; while (along[i] < all * f) i++; return a + i; };
  const mid = sp.slice(a, b + 1).sort((x, y) => x - y)[Math.floor((b - a) / 2)];
  for (let i = a + 2; i <= b - 2; i++) {
    if (sp[i] > mid * 0.5 || sp[i] > sp[i - 1] || sp[i] > sp[i + 1] || sp[i] > sp[i - 2] || sp[i] >= sp[i + 2]) continue;
    const f = along[i - a] / all;
    if (f > 0.02 && f < 0.45) starts.push([i, CUT]);
    if (f > 0.55 && f < 0.98) ends.push([i, CUT]);
  }
  if (starts.length > 4) starts.splice(1, starts.length - 4);
  if (ends.length > 4) ends.length = 4;
  starts.push([at(0.1), 0.012]);
  ends.push([at(0.9), 0.012]);

  const cands = [];
  const add = (pts, pen) => { const q = resample(pts), p = normalise(q); cands.push({ p, c: coarse(p), pen, src: q, rev: reversal(p), ...turning(p) }); };
  for (const v of raws) {
    for (const [i, p0] of starts) for (const [j, p1] of ends) {
      if (j - i < 6) continue;
      const part = v.slice(i, j + 1), bb = bounds(part), asp = bb.w / (bb.h || 1);
      if (Math.max(bb.w, bb.h) < Math.max(touch ? 40 : MIN_EXTENT * 0.8, out.extent * 0.4)) continue;
      add(part, p0 + p1);
      // 납작하거나 홀쭉하게 그린 도형 펴 보기
      if (asp > 0.55 && asp < 1.8 && Math.abs(Math.log(asp)) > 0.15) add(part.map(([x, y]) => [x / asp, y]), p0 + p1 + 0.022);
    }
  }
  let best = 1e9;
  for (const id of ids) {
    const { d, src } = shapeDistance(cands, id);
    out.shape[id] = d;
    const v = d * (BIAS[id] || 1);
    if (v < best) { best = v; out.best = id; if (src) keep(src); } // 화면에는 가장 잘 맞은 쪽 궤적을 그립니다
  }
  return out;
}

// ---------- 판정 ----------
export const PASS = 60; // 점수가 이 이상이면 통과
const LINE = 0.165; // 보통 난이도의 통과 거리
export const LEVEL = { easy: 1.14, normal: 1, hard: 0.88 };
const toScore = (d, line) => Math.round(clamp(100 - 40 * (d / line) ** 2, 0, 100));

// 비틀기·찌르기는 모양이 아니라 따로 봅니다. 가리키는 곳이 거의 안 움직이면서 돌리거나 내지른 것.
function special(res, level) {
  const k = LEVEL[level] || 1;
  const turn = (roll, spread, need) => (roll >= need && spread < Math.max(34, roll * 0.3) ? clamp(Math.round(60 + (roll - need) * 0.35), 60, 100) : 0);
  const twist = Math.max(turn(res.roll, res.spread, TWIST_DEG / k), turn(res.roll2, res.spread2, (TWIST_DEG * 1.15) / k));
  const stab = !twist && res.stab >= STAB_ACC / k && res.extent < 26 * k && res.roll < 80 ? clamp(Math.round(62 + (res.stab - STAB_ACC / k) * 3), 62, 100) : 0;
  return { twist, stab };
}

// 시킨 동작(id)을 했는지. 반환: { ok, score, saw: 알아본 동작, why }
export function judge(res, id, level = 'normal', { touch = false } = {}) {
  const sp = touch ? { twist: 0, stab: 0 } : special(res, level);
  const spHit = sp.twist ? 'twist' : sp.stab ? 'stab' : null;
  const line = LINE * (LEVEL[level] || 1) * (touch ? 0.95 : 1);
  if (id === 'twist' || id === 'stab') {
    const s = sp[id];
    return { ok: s >= PASS, score: s, saw: spHit || res.best, why: s ? null : id === 'twist' ? 'notwist' : 'nostab' };
  }
  if (spHit) return { ok: false, score: 12, saw: spHit, why: 'other' };
  if (res.reason) return { ok: false, score: 0, saw: null, why: res.reason };
  const d = res.shape[id];
  if (d === undefined) return { ok: false, score: 0, saw: res.best, why: 'other' };
  const near = d * (BIAS[id] || 1) <= res.shape[res.best] * (BIAS[res.best] || 1) * 1.06 + 0.002; // 다른 모양이 확실히 더 가까우면 틀린 것
  let score = toScore(d, line);
  if (!near) score = Math.min(score, PASS - 8);
  return { ok: score >= PASS, score, saw: res.best, why: score >= PASS ? null : near ? 'rough' : 'other' };
}

// 새 동작 고르기: 무엇을 했든 가장 그럴듯한 것. offers 에 있는 것은 조금 더 너그럽게 봅니다.
export function recognise(res, level = 'normal', { touch = false, offers = [] } = {}) {
  const sp = touch ? { twist: 0, stab: 0 } : special(res, level);
  if (sp.twist) return { id: 'twist', score: sp.twist };
  if (sp.stab) return { id: 'stab', score: sp.stab };
  if (res.reason) return { id: null, score: 0 };
  let id = null, best = 1e9;
  for (const [k, d] of Object.entries(res.shape)) {
    const v = d * (offers.includes(k) ? 0.9 : 1) * (BIAS[k] || 1);
    if (v < best) { best = v; id = k; }
  }
  const score = toScore(id ? res.shape[id] * (offers.includes(id) ? 0.9 : 1) : 1e9, LINE * (LEVEL[level] || 1));
  return score >= PASS ? { id, score } : { id: null, score };
}
