// 자리 맞추기 성능 표(시험이 아니라 표를 찍는 도구). 방 사진 3장을 면으로 보고 가상 카메라로 숨긴 뒤, 각도·거리·밝기를 바꿔 다시 찾아 봅니다.
// 사용: node scripts/test-treasure-bench.mjs   (JPEG 를 푸는 데 macOS 의 sips 를 씁니다)
// 주의: 평평한 사진이라 가려짐·흔들림이 없습니다. 실제 방보다 좋게 나오는 상한값입니다. 실제 움직이는 영상 시험은 따로 했습니다.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extract, packKey, unpackKey } from '../public/treasure/vision.mjs';
import { intrinsics, makePlane, project } from '../public/treasure/pose.mjs';
import { pyramid, corners, Tracker, polish, relocate, upAngle, viewGap, TURNS } from '../public/treasure/track.mjs';
import { mul3 } from '../public/treasure/vision.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'treasure', 'scenes');
function loadScene(name, w = 1024) {
  const tmp = path.join(os.tmpdir(), `treasure-${process.pid}-${name}.bmp`);
  execFileSync('sips', ['-s', 'format', 'bmp', '-Z', String(w), path.join(root, `${name}.jpg`), '--out', tmp], { stdio: 'ignore' });
  const b = fs.readFileSync(tmp); fs.unlinkSync(tmp);
  const off = b.readUInt32LE(10), W = b.readInt32LE(18), Hs = b.readInt32LE(22), bpp = b.readUInt16LE(28) / 8, H = Math.abs(Hs), stride = Math.ceil((W * bpp) / 4) * 4, g = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) { const row = off + (Hs > 0 ? H - 1 - y : y) * stride; for (let x = 0; x < W; x++) g[y * W + x] = (b[row + x * bpp + 2] * 77 + b[row + x * bpp + 1] * 150 + b[row + x * bpp] * 29) >> 8; }
  return { data: g, w: W, h: H };
}
let seed = 3;
const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
const norm = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); }, crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const K = intrinsics(420, 560);
/** 면 위 물건 자리(원점)를 az(옆)·el(내려다봄)·r(거리)에서 보는 카메라 */
function look(az, el, r) {
  const A = (az * Math.PI) / 180, E = (el * Math.PI) / 180, pos = [Math.sin(A) * Math.cos(E) * r, -Math.cos(A) * Math.cos(E) * r, Math.sin(E) * r];
  const z = norm([0.03 - pos[0], 0.04 - pos[1], -pos[2]]), x = norm(crs(z, [0, 0, 1])), y = crs(z, x);
  return { pos, x, y, z, up: [x[2], y[2], z[2]] };
}
function shoot(S, c, { gain = 1, noise = 3, blur = 0 } = {}) {
  const out = new Uint8Array(K.w * K.h);
  for (let j = 0; j < K.h; j++) for (let i = 0; i < K.w; i++) {
    const a = (i - K.cx) / K.f, b = (j - K.cy) / K.f, d = [0, 1, 2].map((k) => c.x[k] * a + c.y[k] * b + c.z[k]), t = -c.pos[2] / d[2];
    let v = 120;
    if (t > 0) { // 사진 한 장 = 가로 2.2(폰 높이의 2.2배). 밖은 거울처럼 이어 붙임
      const m = (q, n) => { let k = ((q % (2 * n)) + 2 * n) % (2 * n); if (k >= n) k = 2 * n - 1 - k; return Math.min(n - 2, Math.max(0, k)); };
      const u = m((c.pos[0] + d[0] * t + 1.1) / 2.2 * S.w, S.w), w = m((-(c.pos[1] + d[1] * t) + 0.9) / 2.2 * S.w, S.h), x0 = u | 0, y0 = w | 0, tx = u - x0, ty = w - y0, q = y0 * S.w + x0, s = S.data;
      v = (s[q] * (1 - tx) + s[q + 1] * tx) * (1 - ty) + (s[q + S.w] * (1 - tx) + s[q + S.w + 1] * tx) * ty;
    }
    out[j * K.w + i] = Math.max(0, Math.min(255, v * gain + (rnd() - 0.5) * 2 * noise));
  }
  if (blur) { const c0 = out.slice(); for (let j = 0; j < K.h; j++) for (let i = 0; i < K.w - blur; i++) { let s = 0; for (let k = 0; k < blur; k++) s += c0[j * K.w + i + k]; out[j * K.w + i] = s / blur; } }
  return { data: out, w: K.w, h: K.h };
}
const pix = (c) => { const d = c.pos.map((v) => -v), t = (a) => a[0] * d[0] + a[1] * d[1] + a[2] * d[2]; return [K.cx + (K.f * t(c.x)) / t(c.z), K.cy + (K.f * t(c.y)) / t(c.z)]; };
const grav = (c) => ({ map: [0, 0, 1], cam: c.up, s: 0.035 }), M = (c) => [...c.x, ...c.y, ...c.z];
const T3 = (m) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
function hide(S) { // 옆으로 ±25도 둘러보며 담기
  const first = look(0, 48, 1), [u, v] = pix(first), p = makePlane(K, u, v, first.up, 'flat'), T = new Tracker(), feats = (c, i) => extract(i, 800, 14, upAngle(K, c.up));
  let img = shoot(S, first), pyr = pyramid(img), prev = first, ms = 0, n = 0;
  T.begin(pyr, K, { R: p.R, t: p.t }, null, corners(img, [], 130, 24), [0, 0, 1]);
  const caps = [{ f: feats(first, img), P: T.P }];
  for (let i = 1; i <= 60; i++) {
    const c = look(25 * Math.sin(i * 0.105), 48 + 4 * Math.sin(i * 0.2), 1 + 0.004 * i); img = shoot(S, c);
    const t = performance.now(); pyr = pyramid(img); const r = T.step(pyr, K, { D: mul3(M(c), T3(M(prev))), grav: grav(c) }); T.refill(K, 130); ms += performance.now() - t; n++; prev = c;
    if (r && caps.length < 12 && caps.every((k) => viewGap(k.P, T.P).deg > 5.5)) caps.push({ f: feats(c, img), P: T.P });
  }
  const t = performance.now(), keys = polish(caps, K).slice(0, 8).map((k) => packKey(k));
  return { keys: keys.map(unpackKey), kb: JSON.stringify(keys).length / 1024, map: performance.now() - t, step: ms / n };
}
const names = ['desk', 'floor', 'kitchen'], sets = names.map((n) => { const S = loadScene(n); return { n, S, ...hide(S) }; });
console.log(`이어 따라가기 ${sets.map((s) => s.step.toFixed(1)).join('/')}ms · 지도 만들기 ${sets.map((s) => s.map.toFixed(0)).join('/')}ms · 전송 ${sets.map((s) => s.kb.toFixed(0)).join('/')}KB (이 컴퓨터)`);
function find(s, S, c, photo) { // 폰은 볼 때마다 기준 방향을 하나씩 바꿔 봅니다. 여기서는 한 번에 다 해 봄
  const f = extract(shoot(S, c, photo), 900, 14, upAngle(K, c.up));
  for (const live of [f, ...TURNS.map((t) => f.again(upAngle(K, c.up, t)))]) { const r = relocate(s.keys, live, K, { grav: grav(c), budget: 8, need: 14 }); if (r.ok && r.n >= 14 + r.tried * 0.005) return r; }
  return null;
}
const rows = [...[0, 30, 45, 60, 75, 90, 120, 180].map((a) => [`옆으로 ${a}도`, [a, 45, 1.1]]), ...[25, 35, 60, 72].map((e) => [`내려다봄 ${e}도`, [12, e, 1.1]]), ...[0.6, 1.5, 2, 2.6].map((d) => [`거리 ${d}배`, [12, 46, d]]), ['어둡게 0.3배', [20, 45, 1.1], { gain: 0.3, noise: 6 }], ['흔들림 9px', [20, 45, 1.1], { blur: 9 }]];
for (const [label, [az, el, r], ph] of rows) {
  let ok = 0, all = 0, err = [];
  for (const s of sets) for (const d of [-3, 4]) { const c = look(az + d, el, r), q = find(s, s.S, c, ph); all++; if (!q) continue; const p = project(q.P, K, [0, 0, 0]), t = pix(c), e = Math.hypot(p[0] - t[0], p[1] - t[1]); if (e < 12) ok++; err.push(e); }
  err.sort((a, b) => a - b); console.log(`${label.padEnd(12)} ${ok}/${all}  오차 ${err.length ? err[err.length >> 1].toFixed(1) : '-'}px`);
}
let wrong = 0, tries = 0;
for (const s of sets) for (const o of sets) if (o !== s) for (const az of [0, 40, 80, 120, 160, 200, 240, 280]) { tries++; if (find(s, o.S, look(az, 46, 1.1))) wrong++; }
console.log(`다른 방에서 헛것 ${wrong}/${tries}`);
