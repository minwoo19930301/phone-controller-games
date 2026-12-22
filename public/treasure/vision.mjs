// 보물찾기 시각 앵커: 특징점(FAST + 방향 BRIEF 256비트), 해밍 매칭, RANSAC 호모그래피, 직렬화.
// DOM 없음. 폰 워커와 node 시험이 같이 씁니다. 사진은 폰 밖으로 나가지 않고 특징점만 나갑니다.

export const DESC_WORDS = 8; // 256비트
const LEVELS = 6, STEP = 1.25, HALF = 15;

export function toGray(rgba, w, h) {
  const g = new Uint8Array(w * h);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
  return { data: g, w, h };
}
export function resize(img, w, h) {
  const out = new Uint8Array(w * h), s = img.data, sw = img.w, sh = img.h;
  const fx = sw / w, fy = sh / h;
  for (let y = 0; y < h; y++) {
    const v = Math.max(0, Math.min(sh - 1.001, (y + 0.5) * fy - 0.5)), y0 = v | 0, ty = v - y0;
    for (let x = 0; x < w; x++) {
      const u = Math.max(0, Math.min(sw - 1.001, (x + 0.5) * fx - 0.5)), x0 = u | 0, tx = u - x0, i = y0 * sw + x0;
      out[y * w + x] = (s[i] * (1 - tx) + s[i + 1] * tx) * (1 - ty) + (s[i + sw] * (1 - tx) + s[i + sw + 1] * tx) * ty + 0.5;
    }
  }
  return { data: out, w, h };
}
function blur(img) { // 5x5 상자 흐림(분리형)
  const { data: s, w, h } = img, t = new Uint16Array(w * h), o = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const r = y * w;
    for (let x = 2; x < w - 2; x++) t[r + x] = s[r + x - 2] + s[r + x - 1] + s[r + x] + s[r + x + 1] + s[r + x + 2];
  }
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    const i = y * w + x;
    o[i] = (t[i - 2 * w] + t[i - w] + t[i] + t[i + w] + t[i + 2 * w]) / 25;
  }
  return { data: o, w, h };
}

// ---------- FAST-9 ----------
const CIRCLE = [[0, -3], [1, -3], [2, -2], [3, -1], [3, 0], [3, 1], [2, 2], [1, 3], [0, 3], [-1, 3], [-2, 2], [-3, 1], [-3, 0], [-3, -1], [-2, -2], [-1, -3]];
function fast(img, th) {
  const { data: s, w, h } = img, off = CIRCLE.map(([x, y]) => y * w + x);
  const score = new Int32Array(w * h), found = [];
  for (let y = HALF + 1; y < h - HALF - 1; y++) {
    for (let x = HALF + 1; x < w - HALF - 1; x++) {
      const i = y * w + x, p = s[i], hi = p + th, lo = p - th;
      const a = s[i + off[0]], b = s[i + off[8]], c = s[i + off[4]], d = s[i + off[12]];
      let nb = (a > hi) + (b > hi) + (c > hi) + (d > hi), nd = (a < lo) + (b < lo) + (c < lo) + (d < lo);
      if (nb < 2 && nd < 2) continue;
      let runB = 0, runD = 0, ok = false;
      for (let k = 0; k < 25; k++) {
        const v = s[i + off[k & 15]];
        runB = v > hi ? runB + 1 : 0;
        runD = v < lo ? runD + 1 : 0;
        if (runB >= 9 || runD >= 9) { ok = true; break; }
      }
      if (!ok) continue;
      let sum = 0;
      for (let k = 0; k < 16; k++) { const df = Math.abs(s[i + off[k]] - p) - th; if (df > 0) sum += df; }
      score[i] = sum;
      found.push(i);
    }
  }
  const out = [];
  for (const i of found) {
    const v = score[i];
    if (v > score[i - 1] && v >= score[i + 1] && v > score[i - w] && v >= score[i + w] && v > score[i - w - 1] && v >= score[i + w + 1] && v > score[i - w + 1] && v >= score[i + w - 1]) {
      out.push({ x: i % w, y: (i / w) | 0, score: v });
    }
  }
  return out;
}
function spread(pts, w, h, n) { // 격자 칸마다 강한 점부터 골라 고르게 퍼지게
  const cell = Math.max(16, Math.round(Math.sqrt((w * h) / Math.max(1, n / 3))));
  const grid = new Map();
  for (const p of pts) {
    const k = ((p.y / cell) | 0) * 1000 + ((p.x / cell) | 0);
    let l = grid.get(k);
    if (!l) grid.set(k, (l = []));
    l.push(p);
  }
  const lists = [...grid.values()];
  for (const l of lists) l.sort((a, b) => b.score - a.score);
  const out = [];
  for (let r = 0; out.length < n; r++) {
    const row = [];
    for (const l of lists) if (l[r]) row.push(l[r]);
    if (!row.length) break;
    row.sort((a, b) => b.score - a.score);
    for (const p of row) { if (out.length >= n) break; out.push(p); }
  }
  return out;
}

// ---------- 방향 + BRIEF ----------
const UMAX = [];
for (let y = 0; y <= HALF; y++) UMAX.push(Math.floor(Math.sqrt(HALF * HALF - y * y)));
function angle(img, x, y) {
  const { data: s, w } = img;
  let m10 = 0, m01 = 0;
  for (let dy = -HALF; dy <= HALF; dy++) {
    const u = UMAX[Math.abs(dy)];
    for (let dx = -u; dx <= u; dx++) { const v = s[(y + dy) * w + x + dx]; m10 += dx * v; m01 += dy * v; }
  }
  return Math.atan2(m01, m10);
}
const ROTS = 30;
const PATTERN = (() => { // 고정 씨앗이라 모든 폰에서 같습니다
  let seed = 20261223;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd());
  const pt = () => { let x, y; do { x = gauss() * 6; y = gauss() * 6; } while (x * x + y * y > 13 * 13); return [x, y]; };
  const base = [];
  for (let i = 0; i < 256; i++) base.push([pt(), pt()]);
  return Array.from({ length: ROTS }, (_, r) => {
    const a = (r / ROTS) * 2 * Math.PI, c = Math.cos(a), sn = Math.sin(a);
    const t = new Int8Array(1024);
    base.forEach(([p, q], i) => {
      t[i * 4] = Math.round(c * p[0] - sn * p[1]); t[i * 4 + 1] = Math.round(sn * p[0] + c * p[1]);
      t[i * 4 + 2] = Math.round(c * q[0] - sn * q[1]); t[i * 4 + 3] = Math.round(sn * q[0] + c * q[1]);
    });
    return t;
  });
})();
function brief(img, x, y, a, out, o) {
  const { data: s, w } = img;
  const t = PATTERN[((Math.round((a / (2 * Math.PI)) * ROTS) % ROTS) + ROTS) % ROTS];
  for (let k = 0; k < 8; k++) {
    let bits = 0;
    for (let b = 0; b < 32; b++) {
      const j = (k * 32 + b) * 4;
      if (s[(y + t[j + 1]) * w + x + t[j]] < s[(y + t[j + 3]) * w + x + t[j + 2]]) bits |= 1 << b;
    }
    out[o + k] = bits;
  }
}

/** 특징점 뽑기. 좌표는 원본 해상도. { n, pts: Float32Array(2n), desc: Uint32Array(8n), w, h } */
export function extract(img, max = 500, threshold = 14) {
  const levels = [];
  let total = 0;
  for (let l = 0; l < LEVELS; l++) {
    const s = STEP ** l, w = Math.round(img.w / s), h = Math.round(img.h / s);
    if (w < 80 || h < 80) break;
    const L = l ? resize(img, w, h) : img;
    levels.push({ img: L, sx: img.w / w, sy: img.h / h, area: w * h });
    total += w * h;
  }
  const pts = [], desc = new Uint32Array(max * 8);
  let n = 0;
  for (const L of levels) {
    const want = Math.round((max * L.area) / total);
    let c = fast(L.img, threshold);
    if (c.length < want) c = fast(L.img, Math.max(6, threshold >> 1)); // 밋밋한 곳은 문턱을 낮춤
    const b = blur(L.img);
    for (const p of spread(c, L.img.w, L.img.h, Math.min(want, max - n))) {
      brief(b, p.x, p.y, angle(L.img, p.x, p.y), desc, n * 8);
      pts.push((p.x + 0.5) * L.sx - 0.5, (p.y + 0.5) * L.sy - 0.5);
      n++;
    }
  }
  return { n, pts: Float32Array.from(pts), desc: desc.slice(0, n * 8), w: img.w, h: img.h };
}

function pop(v) {
  v -= (v >>> 1) & 0x55555555;
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}
export function hamming(a, i, b, j) {
  i *= 8; j *= 8;
  return pop(a[i] ^ b[j]) + pop(a[i + 1] ^ b[j + 1]) + pop(a[i + 2] ^ b[j + 2]) + pop(a[i + 3] ^ b[j + 3]) +
    pop(a[i + 4] ^ b[j + 4]) + pop(a[i + 5] ^ b[j + 5]) + pop(a[i + 6] ^ b[j + 6]) + pop(a[i + 7] ^ b[j + 7]);
}
/** ref 의 점마다 live 에서 가장 가까운 점(비율 검사, 일대일). 거리순 [refIndex, liveIndex, dist] */
export function match(ref, live, maxDist = 68, ratio = 0.85) {
  const taken = new Map();
  for (let i = 0; i < ref.n; i++) {
    let best = 999, second = 999, bj = -1;
    for (let j = 0; j < live.n; j++) {
      const d = hamming(ref.desc, i, live.desc, j);
      if (d < best) {
        // 여러 크기 단계에서 같은 자리가 뽑히면 두 번째 후보로 치지 않습니다
        if (bj < 0 || Math.abs(live.pts[2 * j] - live.pts[2 * bj]) + Math.abs(live.pts[2 * j + 1] - live.pts[2 * bj + 1]) > 6) second = best;
        best = d; bj = j;
      } else if (d < second && Math.abs(live.pts[2 * j] - live.pts[2 * bj]) + Math.abs(live.pts[2 * j + 1] - live.pts[2 * bj + 1]) > 6) second = d;
    }
    if (bj < 0 || best > maxDist || best > ratio * second) continue;
    const prev = taken.get(bj);
    if (!prev || best < prev[2]) taken.set(bj, [i, bj, best]);
  }
  return [...taken.values()].sort((a, b) => a[2] - b[2]);
}

// ---------- 호모그래피 ----------
export function solve(A, b, n) { // 가우스 소거. 실패하면 null
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-10) return null;
    [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
    for (let r = c + 1; r < n; r++) {
      const f = A[r][c] / A[c][c];
      if (!f) continue;
      for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
      b[r] -= f * b[c];
    }
  }
  const x = new Array(n);
  for (let r = n - 1; r >= 0; r--) {
    let v = b[r];
    for (let k = r + 1; k < n; k++) v -= A[r][k] * x[k];
    x[r] = v / A[r][r];
  }
  return x;
}
export const mul3 = (a, b) => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]));
export function inv3(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-14) return null;
  return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map((v) => v / det);
}
export function apply(H, x, y) {
  const w = H[6] * x + H[7] * y + H[8];
  return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
}
/** 대응점 [x,y,u,v] 배열에 맞는 H (ref→live). 정규화 최소제곱. */
export function fitH(pairs) {
  const norm = (ix, iy) => {
    let mx = 0, my = 0, d = 0;
    for (const p of pairs) { mx += p[ix]; my += p[iy]; }
    mx /= pairs.length; my /= pairs.length;
    for (const p of pairs) d += Math.hypot(p[ix] - mx, p[iy] - my);
    const s = Math.SQRT2 / (d / pairs.length || 1);
    return { s, mx, my, T: [s, 0, -s * mx, 0, s, -s * my, 0, 0, 1] };
  };
  const a = norm(0, 1), b = norm(2, 3);
  const M = Array.from({ length: 8 }, () => new Array(8).fill(0)), r = new Array(8).fill(0);
  const add = (row, t) => { for (let i = 0; i < 8; i++) { if (!row[i]) continue; r[i] += row[i] * t; for (let j = 0; j < 8; j++) M[i][j] += row[i] * row[j]; } };
  for (const p of pairs) {
    const x = (p[0] - a.mx) * a.s, y = (p[1] - a.my) * a.s, u = (p[2] - b.mx) * b.s, v = (p[3] - b.my) * b.s;
    add([x, y, 1, 0, 0, 0, -u * x, -u * y], u);
    add([0, 0, 0, x, y, 1, -v * x, -v * y], v);
  }
  const h = solve(M, r, 8);
  if (!h) return null;
  const H = mul3(mul3(inv3(b.T), [...h, 1]), a.T);
  return H.map((v) => v / H[8]);
}
const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
/** 말이 되는 변환인지(뒤집힘·찌그러짐·너무 큰 크기 변화 거르기) */
export function sane(H, w, h) {
  if (!H || H.some((v) => !Number.isFinite(v))) return false;
  const q = [[0.2 * w, 0.2 * h], [0.8 * w, 0.2 * h], [0.8 * w, 0.8 * h], [0.2 * w, 0.8 * h]];
  if (q.some(([x, y]) => H[6] * x + H[7] * y + H[8] <= 0.2)) return false;
  const p = q.map(([x, y]) => apply(H, x, y));
  for (let i = 0; i < 4; i++) if (cross(p[i], p[(i + 1) % 4], p[(i + 2) % 4]) <= 0) return false;
  const area = 0.5 * Math.abs(cross(p[0], p[1], p[2]) + cross(p[0], p[2], p[3]));
  const ratio = area / (0.36 * w * h);
  if (ratio < 0.12 || ratio > 9) return false;
  const len = (i, j) => Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1]) / Math.hypot(q[i][0] - q[j][0], q[i][1] - q[j][1]);
  const s = [len(0, 1), len(1, 2), len(2, 3), len(3, 0)];
  return Math.max(...s) / Math.min(...s) < 3.5;
}
function inliersOf(H, pairs, thr) {
  const out = [], t2 = thr * thr;
  for (const p of pairs) {
    const w = H[6] * p[0] + H[7] * p[1] + H[8];
    if (w <= 0) continue;
    const du = (H[0] * p[0] + H[1] * p[1] + H[2]) / w - p[2], dv = (H[3] * p[0] + H[4] * p[1] + H[5]) / w - p[3];
    if (du * du + dv * dv < t2) out.push(p);
  }
  return out;
}
export function ransac(pairs, w, h, { thr = 3.5, iters = 500, seed = 7 } = {}) {
  if (pairs.length < 8) return null;
  let s = seed >>> 0;
  const rnd = (n) => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296) * n | 0;
  let best = null, bestIn = [];
  let limit = iters;
  for (let it = 0; it < limit; it++) {
    // 거리순으로 정렬돼 있으므로 처음에는 좋은 대응에서 먼저 뽑습니다
    const pool = Math.min(pairs.length, 12 + it);
    const idx = new Set();
    while (idx.size < 4) idx.add(rnd(pool));
    const four = [...idx].map((i) => pairs[i]);
    const A = [], b = [];
    for (const [x, y, u, v] of four) {
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }
    const sol = solve(A, b, 8);
    if (!sol) continue;
    const H = [...sol, 1];
    if (!sane(H, w, h)) continue;
    const inl = inliersOf(H, pairs, thr);
    if (inl.length > bestIn.length) {
      best = H; bestIn = inl;
      const e = inl.length / pairs.length;
      limit = Math.min(iters, Math.max(60, Math.ceil(Math.log(0.01) / Math.log(1 - e ** 4 + 1e-12))));
    }
  }
  if (!best || bestIn.length < 8) return null;
  for (let k = 0; k < 3; k++) {
    const H = fitH(bestIn);
    if (!H || !sane(H, w, h)) break;
    const inl = inliersOf(H, pairs, thr);
    if (inl.length < bestIn.length) break;
    best = H; bestIn = inl;
  }
  return { H: best, inliers: bestIn };
}
function guided(ref, live, H, radius = 9, maxDist = 80) { // 찾은 H 근처에서 한 번 더 짝짓기
  const cell = radius, grid = new Map();
  for (let j = 0; j < live.n; j++) {
    const k = ((live.pts[2 * j + 1] / cell) | 0) * 4096 + ((live.pts[2 * j] / cell) | 0);
    let l = grid.get(k);
    if (!l) grid.set(k, (l = []));
    l.push(j);
  }
  const taken = new Map();
  for (let i = 0; i < ref.n; i++) {
    const [u, v] = apply(H, ref.pts[2 * i], ref.pts[2 * i + 1]);
    if (!(u >= 0 && v >= 0 && u < live.w && v < live.h)) continue;
    let best = maxDist + 1, bj = -1;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const l = grid.get((((v / cell) | 0) + dy) * 4096 + ((u / cell) | 0) + dx);
      if (!l) continue;
      for (const j of l) {
        if (Math.hypot(live.pts[2 * j] - u, live.pts[2 * j + 1] - v) > radius) continue;
        const d = hamming(ref.desc, i, live.desc, j);
        if (d < best) { best = d; bj = j; }
      }
    }
    if (bj < 0) continue;
    const prev = taken.get(bj);
    if (!prev || best < prev[2]) taken.set(bj, [i, bj, best]);
  }
  return [...taken.values()];
}
const toPairs = (ref, live, m) => m.map(([i, j]) => [ref.pts[2 * i], ref.pts[2 * i + 1], live.pts[2 * j], live.pts[2 * j + 1]]);

export const MIN_INLIERS = 16; // 이보다 적으면 못 찾은 것
/** ref 특징이 live 화면 어디에 있는지. { ok, H(ref→live), inliers, raw, m(비율 검사를 통과한 짝 수) } */
export function locate(ref, live, minInliers = MIN_INLIERS) {
  const m = match(ref, live);
  const first = ransac(toPairs(ref, live, m), ref.w, ref.h);
  const raw = first ? first.inliers.length : 0;
  if (!first || raw < 9) return { ok: false, H: null, inliers: raw, raw, m: m.length };
  let H = first.H, inl = first.inliers;
  for (let k = 0; k < 2; k++) {
    const g = toPairs(ref, live, guided(ref, live, H));
    const r = ransac(g, ref.w, ref.h, { thr: 3, iters: 200, seed: 11 + k });
    if (!r || r.inliers.length <= inl.length) break;
    H = r.H; inl = r.inliers;
  }
  // 맞는 점이 한 줄·한 구석에 몰리면 믿지 않습니다
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const p of inl) { x0 = Math.min(x0, p[2]); y0 = Math.min(y0, p[3]); x1 = Math.max(x1, p[2]); y1 = Math.max(y1, p[3]); }
  const wide = (x1 - x0) * (y1 - y0) > 0.03 * live.w * live.h && Math.min(x1 - x0, y1 - y0) > 0.1 * Math.min(live.w, live.h);
  return { ok: inl.length >= minInliers && wide && sane(H, ref.w, ref.h), H, inliers: inl.length, raw, m: m.length };
}

// ---------- 놓을 자리 점수 ----------
/** 물건 자리 근처에 특징이 얼마나 있는지. level: good | fair | plain, repeat: 닮은 무늬가 많음 */
export function spotScore(f, x, y) {
  const R = Math.max(f.w, f.h) * 0.36;
  let near = 0;
  const cells = new Set();
  for (let i = 0; i < f.n; i++) {
    if (Math.hypot(f.pts[2 * i] - x, f.pts[2 * i + 1] - y) < R) near++;
    cells.add((((f.pts[2 * i] / f.w) * 5) | 0) + 5 * (((f.pts[2 * i + 1] / f.h) * 5) | 0));
  }
  // 똑같은 무늬가 되풀이되는 자리(타일·체크): 특징은 많아도 서로 헷갈려 다시 못 찾을 수 있습니다.
  // 양탄자처럼 되풀이돼도 잘 찾는 자리가 있어 막지는 않고, 담다가 놓쳤을 때 까닭을 알려 주는 데만 씁니다
  let twins = 0;
  for (let i = 0; i < f.n; i++) for (let j = 0; j < f.n; j++) {
    if (Math.abs(f.pts[2 * i] - f.pts[2 * j]) + Math.abs(f.pts[2 * i + 1] - f.pts[2 * j + 1]) > 8 && hamming(f.desc, i, f.desc, j) < 40) { twins++; break; }
  }
  const score = Math.round(100 * Math.min(1, (0.6 * near) / 110 + (0.4 * cells.size) / 20));
  const level = near >= 60 && cells.size >= 12 && f.n >= 140 ? 'good' : near >= 25 && f.n >= 70 ? 'fair' : 'plain';
  return { score, level, near, n: f.n, repeat: twins > 0.25 * f.n };
}

// ---------- 직렬화(폰 → 서버 → 폰) ----------
function toB64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
/** z: 물건 면과 넓은 평면의 높이 차이(pose.mjs 의 anchorG) */
export function packKey(f, G, z = 0) {
  const xy = new Uint16Array(f.n * 2);
  for (let i = 0; i < f.n * 2; i++) xy[i] = Math.max(0, Math.min(65535, Math.round(f.pts[i] * 16)));
  return { w: f.w, h: f.h, n: f.n, G: G.map((v) => Number(v.toPrecision(7))), z: Number(z.toFixed(2)), p: toB64(new Uint8Array(xy.buffer)), d: toB64(new Uint8Array(f.desc.buffer, 0, f.n * 32)) };
}
export function unpackKey(k) {
  const n = k && k.n | 0;
  if (!k || n < 1 || n > 600 || !Array.isArray(k.G) || k.G.length !== 9 || !k.G.every(Number.isFinite)) return null;
  const pb = fromB64(k.p), db = fromB64(k.d);
  if (pb.length !== n * 4 || db.length !== n * 32) return null;
  const xy = new Uint16Array(pb.buffer);
  return { w: k.w, h: k.h, n, G: k.G, z: Number.isFinite(k.z) && Math.abs(k.z) < 2 ? k.z : 0, pts: Float32Array.from(xy, (v) => v / 16), desc: new Uint32Array(db.buffer) };
}
