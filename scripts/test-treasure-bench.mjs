// 시각 앵커 성능 측정(시험이 아니라 표를 찍는 도구). 방 사진 3장을 평면으로 보고 가상 카메라를 돌려 가며 잽니다.
// 사용: node scripts/test-treasure-bench.mjs [--quick]   (JPEG 를 푸는 데 macOS 의 sips 를 씁니다)
// 주의: 평평한 사진을 비틀어 만든 시야라 시차·흔들림이 없습니다. 실제 방보다 좋게 나오는 상한값입니다.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extract, locate, apply, mul3, inv3, packKey, resize } from '../public/treasure/vision.mjs';
import { intrinsics, Kmat, makePlane, upForPitch } from '../public/treasure/pose.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'treasure', 'scenes');
export function loadScene(name, w = 640) {
  const tmp = path.join(os.tmpdir(), `treasure-${process.pid}-${name}.bmp`);
  execFileSync('sips', ['-s', 'format', 'bmp', '-Z', String(w), path.join(root, `${name}.jpg`), '--out', tmp], { stdio: 'ignore' });
  const b = fs.readFileSync(tmp);
  fs.unlinkSync(tmp);
  const off = b.readUInt32LE(10), W = b.readInt32LE(18), Hs = b.readInt32LE(22), bpp = b.readUInt16LE(28) / 8, H = Math.abs(Hs);
  const stride = Math.ceil((W * bpp) / 4) * 4, g = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    const row = off + (Hs > 0 ? H - 1 - y : y) * stride;
    for (let x = 0; x < W; x++) g[y * W + x] = (b[row + x * bpp + 2] * 77 + b[row + x * bpp + 1] * 150 + b[row + x * bpp] * 29) >> 8;
  }
  return { data: g, w: W, h: H };
}
let seed = 3;
const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
export function warp(img, H, { gain = 1, lift = 0, noise = 3 } = {}) {
  const Hi = inv3(H), { w, h, data: s } = img, out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [u, v] = apply(Hi, x, y);
    let val = 90;
    if (u >= 0 && v >= 0 && u < w - 1 && v < h - 1) {
      const x0 = u | 0, y0 = v | 0, tx = u - x0, ty = v - y0, i = y0 * w + x0;
      val = (s[i] * (1 - tx) + s[i + 1] * tx) * (1 - ty) + (s[i + w] * (1 - tx) + s[i + w + 1] * tx) * ty;
    }
    out[y * w + x] = Math.max(0, Math.min(255, val * gain + lift + (rnd() - 0.5) * 2 * noise));
  }
  return { data: out, w, h };
}
const rot = (axis, deg) => {
  const [x, y, z] = axis, c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180), k = 1 - c;
  return [c + x * x * k, x * y * k - z * s, x * z * k + y * s, y * x * k + z * s, c + y * y * k, y * z * k - x * s, z * x * k - y * s, z * y * k + x * s, c + z * z * k];
};
/** 45도 내려다본 기준 시야에서 az(좌우로 돌아가기)·el(더 내려다보기)·roll·거리 배율만큼 움직인 시야의 H */
export function viewH(K, plane, { az = 0, el = 0, roll = 0, dist = 1 } = {}) {
  const Q = mul3(rot([0, 0, 1], az), rot([1, 0, 0], el));
  const R = mul3(plane.R, Q), t = plane.t;
  let G = mul3(Kmat(K), [R[0], R[1], t[0] * dist, R[3], R[4], t[1] * dist, R[6], R[7], t[2] * dist]);
  if (roll) { const c = Math.cos(roll * Math.PI / 180), s = Math.sin(roll * Math.PI / 180); G = mul3([c, -s, K.cx - c * K.cx + s * K.cy, s, c, K.cy - s * K.cx - c * K.cy, 0, 0, 1], G); }
  return { G, H: mul3(G, inv3(plane.G)) };
}

export function setup(name, scenes) {
  const img = scenes[name];
  const K = intrinsics(img.w, img.h);
  const plane = makePlane(K, img.w * 0.5, img.h * 0.55, upForPitch(45), 'flat');
  const key = (v) => { const { H } = viewH(K, plane, v); return { f: extract(warp(img, H), 300), H }; };
  return { img, K, plane, key };
}
export const SWEEP = [{}, { az: -25 }, { az: 25 }, { el: 14 }, { el: -14 }, { dist: 1.45 }, { az: -45 }, { az: 45 }];

function trial(S, kfs, view, photo = {}) {
  const { H } = viewH(S.K, S.plane, view);
  const live = extract(warp(S.img, H, photo), 500);
  const center = [S.img.w * 0.5, S.img.h * 0.55];
  const truth = apply(H, ...center);
  let best = null;
  for (const k of kfs) {
    const r = locate(k.f, live);
    if (r.ok && (!best || r.inliers > best.r.inliers)) best = { r, k };
  }
  if (!best) return { found: false, wrong: false };
  const p = apply(mul3(best.r.H, best.k.H), ...center);
  const err = Math.hypot(p[0] - truth[0], p[1] - truth[1]);
  return { found: err < S.img.w * 0.025, wrong: err >= S.img.w * 0.025, err };
}


// ---------- 높낮이가 있는 자리(시차) ----------
// 사진 위 칸칸이 상자 모양으로 솟아 있다고 치고, 시야마다 그 높이만큼 다르게 보이게 그립니다.
export function warpRelief(img, K, plane, view, height, { blurPx = 0, cover = 0 } = {}) {
  const { G } = viewH(K, plane, view);
  const hs = [0, height / 2, height];
  const inv = hs.map((h) => { // 높이 h 평면 → 이 시야
    const Gk = Kmat(K), M = mul3(inv3(Gk), G);
    const a = [M[0], M[3], M[6]], b = [M[1], M[4], M[7]];
    let r3 = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const l = Math.hypot(...r3), s = Math.hypot(...a) / l; r3 = r3.map((v) => v * s * Math.sign(plane.R[2] * r3[0] + plane.R[5] * r3[1] + plane.R[8] * r3[2] || 1));
    const Gh = mul3(Gk, [M[0], M[1], M[2] + h * r3[0], M[3], M[4], M[5] + h * r3[1], M[6], M[7], M[8] + h * r3[2]]);
    return inv3(Gh);
  });
  const level = (u, v) => { // 기준 사진 위 칸의 높이(가운데 물건 자리는 평평)
    if (Math.hypot(u - img.w * 0.5, v - img.h * 0.55) < img.w * 0.14) return 0;
    const c = ((u / 90) | 0) * 7 + ((v / 90) | 0) * 13;
    return c % 5 === 0 ? 2 : c % 3 === 0 ? 1 : 0;
  };
  const { w, data: s } = img, H = img.h, out = new Uint8Array(w * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < w; x++) {
    let val = 90;
    for (let k = 2; k >= 0; k--) { // 높은 것부터(가림)
      const [px, py] = apply(inv[k], x, y); // 평면 좌표
      const [u, v] = apply(plane.G, px, py);
      if (u >= 0 && v >= 0 && u < w - 1 && v < H - 1 && level(u, v) === k) { val = s[(v | 0) * w + (u | 0)]; break; }
      if (k === 0 && u >= 0 && v >= 0 && u < w - 1 && v < H - 1) val = s[(v | 0) * w + (u | 0)];
    }
    out[y * w + x] = val;
  }
  if (blurPx) { const c = out.slice(); for (let y = 0; y < H; y++) for (let x = 0; x < w - blurPx; x++) { let a = 0; for (let k = 0; k < blurPx; k++) a += c[y * w + x + k]; out[y * w + x] = a / blurPx; } }
  if (cover) for (let y = 0; y < H; y++) for (let x = 0; x < w * cover; x++) out[y * w + x] = 60 + ((x * 7 + y * 3) % 23);
  return { data: out, w, h: H };
}
function hardTable(sets) {
  console.log('\n거의 평평한 바닥에 낮은 상자들이 있는 경우(시차 시험으로는 약함)·흔들림·가림 (키프레임 8장, 사진 3장 × 좌우 15·35도 = 6번)');
  const rows = [['상자 4cm', 0.05, {}], ['상자 12cm', 0.15, {}], ['상자 24cm', 0.3, {}], ['흔들림 5px', 0, { blurPx: 5 }], ['흔들림 11px', 0, { blurPx: 11 }], ['40% 가림', 0, { cover: 0.4 }], ['65% 가림', 0, { cover: 0.65 }]];
  for (const [label, height, opt] of rows) {
    let ok = 0, total = 0, errs = [];
    for (const s of sets) {
      const { img, K, plane } = s.S;
      const kfs = SWEEP.map((v) => ({ f: extract(warpRelief(img, K, plane, v, height), 300), H: viewH(K, plane, v).H }));
      for (const az of [15, -35]) {
        const view = { az, el: 3, roll: 4 };
        const live = extract(warpRelief(img, K, plane, view, height, opt), 500);
        const c = [img.w * 0.5, img.h * 0.55], truth = apply(viewH(K, plane, view).H, ...c);
        let best = null;
        for (const k of kfs) { const r = locate(k.f, live); if (r.ok && (!best || r.inliers > best.r.inliers)) best = { r, k }; }
        total++;
        if (best) { const p = apply(mul3(best.r.H, best.k.H), ...c), e = Math.hypot(p[0] - truth[0], p[1] - truth[1]); if (e < img.w * 0.04) ok++; errs.push(e); }
      }
    }
    errs.sort((a, b) => a - b);
    console.log(`${label.padEnd(12)} ${ok}/${total}   오차 중앙값 ${errs.length ? errs[errs.length >> 1].toFixed(1) : '-'}px  최대 ${errs.length ? errs[errs.length - 1].toFixed(1) : '-'}px`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const quick = process.argv.includes('--quick');
  const names = ['desk', 'floor', 'kitchen'];
  const scenes = Object.fromEntries(names.map((n) => [n, loadScene(n)]));
  const sets = names.map((n) => { const S = setup(n, scenes); return { n, S, one: [S.key({})], all: SWEEP.map((v) => S.key(v)) }; });
  const table = (title, views, photos = [{}]) => {
    console.log(`\n${title}`);
    for (const [label, view] of views) {
      let a = 0, b = 0, w = 0, total = 0, errs = [];
      for (const s of sets) for (const ph of photos) {
        // 시야가 정확히 키프레임과 겹치지 않게 조금 어긋내서 잽니다
        const v = { ...view, roll: (view.roll || 0) + 4, el: (view.el || 0) + 2 };
        const r1 = trial(s.S, s.one, v, ph), r2 = trial(s.S, s.all, v, ph);
        a += r1.found; b += r2.found; w += r2.wrong; total++;
        if (r2.found) errs.push(r2.err);
      }
      errs.sort((x, y) => x - y);
      console.log(`${label.padEnd(12)} 키프레임 1장 ${a}/${total}   8장 ${b}/${total}   잘못 놓임 ${w}   오차 중앙값 ${errs.length ? errs[errs.length >> 1].toFixed(1) : '-'}px/640`);
    }
  };
  const angles = quick ? [0, 30, 50] : [0, 10, 20, 30, 40, 50, 60, 70];
  table('좌우로 돌아간 각도', angles.flatMap((a) => (a ? [[`+${a}도`, { az: a }], [`-${a}도`, { az: -a }]] : [['0도', {}]])));
  table('위아래 각도(기준 45도에서 더 내려다봄 +)', (quick ? [-20, 20] : [-25, -20, -10, 10, 20, 30]).map((e) => [`${e > 0 ? '+' : ''}${e}도`, { el: e }]));
  table('거리 배율', (quick ? [0.7, 1.6] : [0.6, 0.75, 1.25, 1.6, 2, 2.5]).map((d) => [`${d}배`, { dist: d }]));
  table('화면 돌림', (quick ? [30] : [15, 45, 90, 180]).map((r) => [`${r}도`, { roll: r }]));
  for (const [label, ph] of [['어둡게 0.35배', { gain: 0.35, noise: 6 }], ['어둡게 0.6배', { gain: 0.6 }], ['밝게 1.5배', { gain: 1.5, lift: 10 }], ['잡음 ±14', { noise: 14 }]]) table(label, [['15도', { az: 15 }]], [ph]);

  // 틀린 곳: 다른 방, 그리고 같은 사진의 다른 절반(같은 바닥·같은 물건 종류, 다른 자리)
  const half = (img, right) => ({ ...img, data: Uint8Array.from(img.data, (v, i) => ((i % img.w) >= img.w / 2) === right ? v : 128) });
  let tries = 0, hits = 0, same = 0, sameHits = 0, maxIn = 0;
  for (const s of sets) {
    const left = { ...s.S, img: half(s.S.img, false) };
    const kl = SWEEP.map((v) => ({ f: extract(warp(left.img, viewH(left.K, left.plane, v).H), 300) }));
    const others = names.filter((n) => n !== s.n).map((n) => [scenes[n], s.all, false]).concat([[half(s.S.img, true), kl, true]]);
    for (const [o, kfs, isSame] of others) {
      for (const az of quick ? [0, 20] : [-40, -20, 0, 20, 40]) for (const dist of quick ? [1] : [0.8, 1.3]) {
        const live = extract(warp(o, viewH(s.S.K, s.S.plane, { az, dist }).H), 500);
        for (const k of kfs) {
          const r = locate(k.f, live);
          maxIn = Math.max(maxIn, r.raw);
          if (isSame) { same++; sameHits += r.ok; } else { tries++; hits += r.ok; }
        }
      }
    }
  }
  console.log(`\n오인식: 다른 방 ${hits}/${tries}, 같은 사진의 다른 절반 ${sameHits}/${same} (틀린 화면에서 위치까지 맞은 점 최대 ${maxIn}, 문턱 16)`);
  if (!quick) hardTable(sets);
  const t0 = performance.now();
  const live = extract(sets[0].S.img, 500);
  const t1 = performance.now();
  for (const k of sets[0].all) locate(k.f, live);
  console.log(`속도(이 컴퓨터): 특징 뽑기 ${(t1 - t0).toFixed(0)}ms, 키프레임 1장 맞추기 ${((performance.now() - t1) / 8).toFixed(1)}ms`);
  console.log(`물건 하나의 전송 크기(키프레임 8장): ${(JSON.stringify(sets[0].all.map((k) => packKey(k.f, sets[0].S.plane.G))).length / 1024).toFixed(0)} KB`);
}
