// 보물찾기 특징점: FAST + 방향 BRIEF 256비트, 해밍 매칭, 놓을 자리 점수, 지도 직렬화. 자세를 푸는 일은 track.mjs.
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
  const [o0, , , , o4, , , , o8, , , , o12] = off;
  for (let y = HALF + 1; y < h - HALF - 1; y++) {
    for (let x = HALF + 1, i = y * w + x; x < w - HALF - 1; x++, i++) {
      const p = s[i], hi = p + th, lo = p - th, a = s[i + o0], b = s[i + o8];
      if (a <= hi && a >= lo && b <= hi && b >= lo) continue; // 이어진 9점은 마주 보는 두 점 중 하나를 꼭 지남
      const c = s[i + o4], d = s[i + o12];
      if (c <= hi && c >= lo && d <= hi && d >= lo) continue;
      const nb = (a > hi) + (b > hi) + (c > hi) + (d > hi), nd = (a < lo) + (b < lo) + (c < lo) + (d < lo);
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

/** 어두운 곳의 카메라 입자가 얼마나 거친지(밋밋한 칸의 이웃 차이) */
export function graininess(img) {
  const { data: s, w, h } = img, cells = [];
  for (let y = 8; y < h - 40; y += 40) for (let x = 8; x < w - 40; x += 40) { let a = 0, n = 0; for (let j = 0; j < 32; j += 3) for (let i = 0; i < 32; i += 3) { const q = (y + j) * w + x + i; a += Math.abs(4 * s[q] - s[q - 1] - s[q + 1] - s[q - w] - s[q + w]); n++; } cells.push(a / n); }
  cells.sort((a, b) => a - b); return cells[cells.length >> 2] / 3.6;
}
/** 특징점 뽑기. 좌표는 원본 해상도. { n, pts: Float32Array(2n), desc: Uint32Array(8n), w, h }
 *  turn(x, y): 무늬를 읽는 기준 방향. 중력이 화면에서 향하는 쪽을 주면 다른 각도에서도 훨씬 잘 맞습니다(없으면 밝기 중심) */
export function extract(img, max = 500, threshold = 14, turn = null, from = 0) {
  const levels = [], soft = graininess(img) > 3.2; // 입자가 거칠면 다듬은 그림에서 모서리를 찾음(입자를 무늬로 보지 않게)
  let total = 0;
  for (let l = from; l < LEVELS; l++) {
    const s = STEP ** l, w = Math.round(img.w / s), h = Math.round(img.h / s);
    if (w < 80 || h < 80) break;
    const L = l ? resize(img, w, h) : img;
    levels.push({ img: L, sx: img.w / w, sy: img.h / h, area: w * h });
    total += w * h;
  }
  const pts = [], spots = [];
  for (const L of levels) {
    const want = Math.round((max * L.area) / total);
    const b = blur(L.img), g = soft ? b : L.img;
    let c = fast(g, soft ? threshold >> 1 : threshold);
    if (c.length < want) c = fast(g, soft ? 4 : Math.max(6, threshold >> 1)); // 밋밋한 곳은 문턱을 낮춤
    for (const p of spread(c, L.img.w, L.img.h, Math.min(want, max - spots.length))) {
      const x = (p.x + 0.5) * L.sx - 0.5, y = (p.y + 0.5) * L.sy - 0.5;
      spots.push([b, L.img, p.x, p.y]); pts.push(x, y);
    }
  }
  const n = spots.length, P = Float32Array.from(pts);
  const read = (turn) => { const desc = new Uint32Array(n * 8); spots.forEach(([b, g, x, y], i) => brief(b, x, y, turn ? turn(P[2 * i], P[2 * i + 1]) : angle(g, x, y), desc, i * 8)); return desc; };
  // again(turn): 같은 점의 무늬를 다른 기준 방향으로 다시 읽음(바닥 무늬를 반대편에서 볼 때)
  return { n, pts: P, desc: read(turn), w: img.w, h: img.h, again: (t) => ({ n, pts: P, desc: read(t), w: img.w, h: img.h }) };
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
  const taken = new Map(), R = ref.desc, L = live.desc, pts = live.pts, n = live.n;
  for (let i = 0; i < ref.n; i++) {
    const o = i * 8, r0 = R[o], r1 = R[o + 1], r2 = R[o + 2], r3 = R[o + 3], r4 = R[o + 4], r5 = R[o + 5], r6 = R[o + 6], r7 = R[o + 7];
    let best = 999, second = 999, bj = -1;
    for (let j = 0, q = 0; j < n; j++, q += 8) {
      let d = pop(r0 ^ L[q]) + pop(r1 ^ L[q + 1]) + pop(r2 ^ L[q + 2]);
      if (d >= second) continue; // 이미 두 번째보다 멀면 더 볼 것 없음
      d += pop(r3 ^ L[q + 3]) + pop(r4 ^ L[q + 4]) + pop(r5 ^ L[q + 5]) + pop(r6 ^ L[q + 6]) + pop(r7 ^ L[q + 7]);
      if (d >= second) continue;
      // 여러 크기 단계에서 같은 자리가 뽑히면 두 번째 후보로 치지 않습니다
      const same = bj >= 0 && Math.abs(pts[2 * j] - pts[2 * bj]) + Math.abs(pts[2 * j + 1] - pts[2 * bj + 1]) <= 6;
      if (d < best) { if (!same) second = best; best = d; bj = j; } else if (!same) second = d;
    }
    if (bj < 0 || best > maxDist || best > ratio * second) continue;
    const prev = taken.get(bj);
    if (!prev || best < prev[2]) taken.set(bj, [i, bj, best]);
  }
  return [...taken.values()].sort((a, b) => a[2] - b[2]);
}

// ---------- 3x3 행렬 ----------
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
/** 화면 한 장의 지도(특징점 무늬 + 지도 좌표의 3D 자리 + 그때 자세). 사진은 들어 있지 않습니다 */
export function packKey({ f, X, P }) {
  let m = 0.001;
  for (let i = 0; i < f.n * 3; i++) m = Math.max(m, Math.abs(X[i]));
  const s = m / 32000, q = Int16Array.from(X.subarray(0, f.n * 3), (v) => Math.round(v / s));
  return { n: f.n, s: Number(s.toPrecision(7)), P: [...P.R, ...P.t].map((v) => Number(v.toFixed(5))), x: toB64(new Uint8Array(q.buffer)), d: toB64(new Uint8Array(f.desc.buffer, f.desc.byteOffset, f.n * 32)) };
}
export function unpackKey(k) {
  const n = k && k.n | 0;
  if (!k || n < 1 || n > 600 || !(k.s > 0) || !Array.isArray(k.P) || k.P.length !== 12 || !k.P.every(Number.isFinite)) return null;
  const xb = fromB64(k.x), db = fromB64(k.d);
  if (xb.length !== n * 6 || db.length !== n * 32) return null;
  return { f: { n, desc: new Uint32Array(db.buffer) }, X: Float32Array.from(new Int16Array(xb.buffer), (v) => v * k.s), P: { R: k.P.slice(0, 9), t: k.P.slice(9) } };
}
