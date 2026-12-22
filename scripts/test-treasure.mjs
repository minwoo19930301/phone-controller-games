// 보물찾기 순수 로직 시험: 특징 매칭·호모그래피, 자세, 조준 판정, 직렬화, 점수.  node --test scripts/test-treasure.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { extract, locate, apply, mul3, inv3, fitH, sane, packKey, unpackKey, spotScore } from '../public/treasure/vision.mjs';
import { intrinsics, makePlane, decompose, project, aimState, holdStep, camToWorld, upInCamera, pitchDown, rotatePose, upForPitch, HOLD_MS } from '../public/treasure/pose.mjs';
import { findPoints, hidePoints, nextHider, allFound, nobodyLooking, closeness, warmth, warmthWord, rank } from '../public/treasure/logic.mjs';
import { ITEMS } from '../public/treasure/items.mjs';

let seed = 1;
const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
function texture(w = 400, h = 300) { // 크기가 다른 사각형이 겹친 무늬
  const data = new Uint8Array(w * h).fill(128);
  for (let i = 0; i < 700; i++) {
    const x = (rnd() * w) | 0, y = (rnd() * h) | 0, a = 4 + ((rnd() * 22) | 0), b = 4 + ((rnd() * 22) | 0), v = (rnd() * 255) | 0;
    for (let yy = y; yy < Math.min(h, y + b); yy++) data.fill(v, yy * w + x, yy * w + Math.min(w, x + a));
  }
  return { data, w, h };
}
function warp(img, H, gain = 1) {
  const Hi = inv3(H), out = new Uint8Array(img.w * img.h).fill(90);
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    const [u, v] = apply(Hi, x, y);
    if (u >= 0 && v >= 0 && u < img.w - 1 && v < img.h - 1) {
      const x0 = u | 0, y0 = v | 0, tx = u - x0, ty = v - y0, i = y0 * img.w + x0, s = img.data;
      out[y * img.w + x] = Math.min(255, gain * ((s[i] * (1 - tx) + s[i + 1] * tx) * (1 - ty) + (s[i + img.w] * (1 - tx) + s[i + img.w + 1] * tx) * ty));
    }
  }
  return { data: out, w: img.w, h: img.h };
}
const scene = texture();
const ref = extract(scene, 300);
const H = [0.9, 0.12, 18, -0.08, 0.82, 30, 0.00015, 0.0004, 1];

test('비틀고 어둡게 한 화면에서 같은 자리를 2px 안으로 찾는다', () => {
  const r = locate(ref, extract(warp(scene, H, 0.6), 500));
  assert.ok(r.ok, `inliers ${r.inliers}`);
  const a = apply(r.H, 200, 160), b = apply(H, 200, 160);
  assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 2);
});
test('다른 방·같은 무늬의 다른 자리에서는 찾았다고 하지 않는다', () => {
  assert.equal(locate(ref, extract(texture(), 500)).ok, false);
  const half = (right) => ({ ...scene, data: Uint8Array.from(scene.data, (v, i) => ((i % scene.w) >= scene.w / 2) === right ? v : 128) });
  assert.equal(locate(extract(half(false), 300), extract(half(true), 500)).ok, false);
});
test('호모그래피 맞춤과 이상한 변환 거르기', () => {
  const pts = [[10, 10], [300, 20], [280, 250], [30, 220], [150, 130]].map(([x, y]) => [x, y, ...apply(H, x, y)]);
  fitH(pts).forEach((v, i) => assert.ok(Math.abs(v - H[i]) < 1e-6));
  assert.equal(sane(H, 400, 300), true);
  assert.equal(sane([-1, 0, 400, 0, 1, 0, 0, 0, 1], 400, 300), false); // 뒤집힘
  assert.equal(sane([0.1, 0, 0, 0, 0.1, 0, 0, 0, 1], 400, 300), false); // 너무 작음
});
test('특징을 싸서 보내고 풀어도 그대로 찾는다, 크기도 작다', () => {
  const packed = JSON.parse(JSON.stringify(packKey(ref, [1, 0, 0, 0, 1, 0, 0, 0, 1])));
  const back = unpackKey(packed);
  assert.equal(back.n, ref.n);
  assert.deepEqual([...back.desc.slice(0, 16)], [...ref.desc.slice(0, 16)]);
  assert.ok(locate(back, extract(warp(scene, H), 500)).ok);
  assert.ok(JSON.stringify(packed).length * 8 < 150000);
  assert.equal(unpackKey({ ...packed, n: 9999 }), null);
  assert.equal(unpackKey({ ...packed, d: 'AAAA' }), null);
});
test('밋밋한 자리는 plain 으로 알려 준다', () => {
  assert.equal(spotScore(extract({ data: new Uint8Array(400 * 300).fill(120), w: 400, h: 300 }, 300), 200, 150).level, 'plain');
  assert.equal(spotScore(ref, 200, 150).level, 'good');
});
test('놓은 평면을 풀면 같은 자세가 나오고 물건 바닥은 누른 점이다', () => {
  const K = intrinsics(420, 560);
  for (const mode of ['flat', 'wall']) {
    const p = makePlane(K, 250, 330, upForPitch(mode === 'flat' ? 45 : 8), mode);
    const q = decompose(p.G.map((v) => v * -3), K); // 크기·부호가 달라도 같아야 함
    q.R.forEach((v, i) => assert.ok(Math.abs(v - p.R[i]) < 1e-6, `${mode} R${i}`));
    q.t.forEach((v, i) => assert.ok(Math.abs(v - p.t[i]) < 1e-6));
    const o = project(q, K, [0, 0, 0]);
    assert.ok(Math.hypot(o[0] - 250, o[1] - 330) < 1e-6);
    const up = mode === 'flat' ? [0, 0, 0.2] : [0, 0.2, 0];
    assert.ok(project(q, K, up)[1] < 330, `${mode}: 위는 화면에서도 위`);
  }
});
test('방향 센서: 세워 든 폰은 위가 -y, 숙인 각도, 돌아간 만큼 자세 보정', () => {
  const level = camToWorld(0, 90, 0);
  assert.ok(Math.abs(upInCamera(level)[1] + 1) < 1e-9);
  assert.ok(Math.abs(pitchDown(level)) < 1e-6);
  assert.ok(Math.abs(pitchDown(camToWorld(0, 45, 0)) - 45) < 1e-6);
  const K = intrinsics(420, 560), pose = { R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 2] };
  const moved = rotatePose(pose, level, camToWorld(10, 90, 0)); // 왼쪽으로 10도
  assert.ok(project(moved, K, [0, 0, 0])[0] > K.cx + 50, '폰을 왼쪽으로 돌리면 물건은 오른쪽으로');
});
test('조준: 가운데·크게·1초 유지해야 찾은 것, 오래된 매칭은 세지 않는다', () => {
  const K = intrinsics(420, 560);
  const p = makePlane(K, 210, 300, upForPitch(45), 'flat');
  const aim = aimState(p, K, 0.25 * p.dist, 'flat');
  assert.ok(aim.centered && aim.big);
  assert.equal(aimState(p, K, 0.02 * p.dist, 'flat').big, false);
  let held = 0, r;
  for (let t = 0; t < HOLD_MS + 100; t += 100) { r = holdStep(held, 100, aim, 100); held = r.held; }
  assert.ok(r.found);
  assert.equal(holdStep(900, 200, aim, 5000).found, false);
});
test('점수와 차례', () => {
  assert.equal(findPoints(0, 180000, 180000), 260);
  assert.ok(findPoints(1, 10000, 180000) < findPoints(0, 10000, 180000));
  assert.equal(findPoints(5, 0, 180000, 500), 10);
  assert.equal(hidePoints(0, 5), 200);
  assert.equal(hidePoints(5, 5), 0);
  assert.equal(hidePoints(1, 4), 113);
  assert.equal(nextHider([1, 2, 3], new Map([[1, 1]])), 2);
  const objs = [{ owner: 1, found: [{ slot: 2 }] }, { owner: 2, found: [{ slot: 1 }] }];
  assert.equal(allFound(objs, [1, 2]), true);
  assert.equal(allFound(objs, [1, 2, 3]), false);
  assert.equal(allFound([], [1, 2]), false);
  assert.equal(warmth(40, 0, 0, 0), 0); // 다른 방: 각도만 맞아서는 차가움
  assert.ok(warmth(60, 0, 0, 10) < warmth(90, 30, 0, 10) && warmth(0, 0, 1) === 1);
  // 찾는 사람이 모두 나간 판: 숨긴 사람만 남으면 끝낼 수 있어야 함
  assert.equal(nobodyLooking([{ owner: 1, found: [] }], [1]), true);
  assert.equal(nobodyLooking([{ owner: 1, found: [] }], [1, 2]), false);
  assert.equal(nobodyLooking([{ owner: 1, found: [{ slot: 2 }] }, { owner: 2, found: [] }], [1, 2]), false);
  assert.deepEqual(rank(new Map([[1, { score: 5 }], [2, { score: 9 }], [3, { score: 9 }]])).map((p) => [p.slot, p.rank]), [[2, 1], [3, 1], [1, 3]]);
});
test('탐지기는 차가움 → 미지근 → 따뜻 → 뜨거움 → 바로 여기를 차례로 지난다', () => {
  const aim = (off, apparent = 0.2) => ({ off, apparent, big: apparent >= 0.085, centered: off < 0.2 });
  const steps = [warmth(35, 0, 0), warmth(54, 6, 0), warmth(60, 30, closeness(aim(1.1))), warmth(60, 30, closeness(aim(0.5))), warmth(60, 30, closeness(aim(0.1)))];
  assert.deepEqual(steps.map(warmthWord), ['차가워요', '미지근해요', '따뜻해요', '뜨거워요', '바로 여기예요']);
  assert.ok(closeness(aim(0.1, 0.03)) < 0.99, '가운데라도 너무 멀면 바로 여기가 아님');
  assert.equal(closeness(null), 0);
});
test('타일처럼 같은 무늬가 되풀이되는 자리를 알아본다', () => {
  const w = 400, h = 300, data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = ((x / 40) | 0) + ((y / 40) | 0) & 1 ? 200 : 60;
  assert.equal(spotScore(extract({ data, w, h }, 300), 200, 150).repeat, true);
  seed = 77;
  const noise = { data: Uint8Array.from({ length: w * h }, () => rnd() * 255), w, h }; // 같은 곳이 하나도 없는 무늬
  assert.equal(spotScore(extract(noise, 300), 200, 150).repeat, false);
});

// ---------- 상자 모서리: 진짜 워커에 화면을 넣어 숨기고, 다른 쪽에서 다시 찾습니다 ----------
const BOX = { x0: -0.24, x1: 0.24, y0: -0.05, y1: 0.33, h: 0.3 }; // 물건은 상자 윗면의 앞 모서리에서 5cm
const patch = (seed0) => { seed = seed0; return texture(512, 512); };
const lid = patch(11), ground = patch(23), side = patch(37);
const pick = (T, u, v) => T.data[(((v * 400) | 0) & 511) * 512 + (((u * 400) | 0) & 511)];
const norm = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
const crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function look(w, h, az, el, r) { // 상자 위 물건 자리 옆을 보는 카메라
  const A = (az * Math.PI) / 180, E = (el * Math.PI) / 180, T = [0.04, 0.02];
  const pos = [T[0] + Math.sin(A) * Math.cos(E) * r, T[1] - Math.cos(A) * Math.cos(E) * r, Math.sin(E) * r];
  const z = norm([T[0] - pos[0], T[1] - pos[1], -pos[2]]), x = norm(crs(z, [0, 0, 1])), y = crs(z, x);
  return { K: intrinsics(w, h), pos, x, y, z, up: [x[2], y[2], z[2]] };
}
function shoot({ K, pos: q, x: X, y: Y, z: Z }) {
  const data = new Uint8Array(K.w * K.h), rgba = new Uint8ClampedArray(K.w * K.h * 4);
  for (let j = 0; j < K.h; j++) for (let i = 0; i < K.w; i++) {
    const a = (i - K.cx) / K.f, b = (j - K.cy) / K.f, d = [0, 1, 2].map((k) => X[k] * a + Y[k] * b + Z[k]);
    const at = (t) => [q[0] + d[0] * t, q[1] + d[1] * t, q[2] + d[2] * t];
    let t = -(BOX.h + q[2]) / d[2], p = at(t), v = t > 0 ? pick(ground, p[0] + 9, p[1] + 9) : 120;
    if (t <= 0) t = 1e9;
    for (const [axis, wall] of [[1, BOX.y0], [1, BOX.y1], [0, BOX.x0], [0, BOX.x1]]) {
      const s = (wall - q[axis]) / d[axis], g = at(s), o = g[1 - axis], lo = axis ? BOX.x0 : BOX.y0, hi = axis ? BOX.x1 : BOX.y1;
      if (s > 0 && s < t && o > lo && o < hi && g[2] < 0 && g[2] > -BOX.h) { t = s; v = 0.7 * pick(side, o + 9, g[2] + 9); }
    }
    const s = -q[2] / d[2]; p = at(s);
    if (s > 0 && s < t && p[0] > BOX.x0 && p[0] < BOX.x1 && p[1] > BOX.y0 && p[1] < BOX.y1) v = pick(lid, p[0] + 9, p[1] + 9);
    data[j * K.w + i] = v; rgba.fill(v, (j * K.w + i) * 4, (j * K.w + i) * 4 + 3);
  }
  return { w: K.w, h: K.h, rgba };
}
const spot = (c) => { const d = [-c.pos[0], -c.pos[1], -c.pos[2]], dot = (a) => a[0] * d[0] + a[1] * d[1] + a[2] * d[2]; return [c.K.cx + (c.K.f * dot(c.x)) / dot(c.z), c.K.cy + (c.K.f * dot(c.y)) / dot(c.z)]; };
test('상자 모서리에 둔 물건은 옆에서, 다른 비율의 폰으로 봐도 상자 위에 그대로 있다', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../public/play/treasure/worker.js', import.meta.url), 'utf8').replaceAll("'/treasure/", `'${new URL('../public/treasure/', import.meta.url)}`);
  let out = null;
  globalThis.postMessage = (m) => { out = m; };
  globalThis.onmessage = null;
  await import(`data:text/javascript,${encodeURIComponent(src)}`);
  const ask = (data) => { out = null; globalThis.onmessage({ data }); return out; };
  const first = look(420, 560, 0, 50, 0.85), [u, v] = spot(first);
  ask({ type: 'begin', ...shoot(first), G: makePlane(first.K, u, v, first.up, 'flat').G, u, v });
  let count = 1;
  for (const az of [8, 16, 24, 12, 0, -10, -20, -28]) count = ask({ type: 'sweep', ...shoot(look(420, 560, az, 48, 0.87)), seq: 1, max: 6 }).count;
  assert.ok(count >= 3, `키프레임 ${count}`);
  const { keys } = JSON.parse(JSON.stringify(ask({ type: 'export', max: 6, features: 300 })));
  assert.ok(Math.abs(keys[0].z - BOX.h / (0.85 * Math.sin((50 * Math.PI) / 180))) < 0.1, `높이 ${keys[0].z}`);
  ask({ type: 'load', id: 1, keys });
  for (const [w, h, az] of [[420, 560, 34], [315, 560, -36], [560, 315, 20]]) {
    const c = look(w, h, az, 47, 0.95), r = ask({ type: 'find', ...shoot(c), seq: 2, ids: [1] }).results[0];
    assert.ok(r.ok, `${w}x${h} ${az}도`);
    const p = apply(r.G, 0, 0), t = spot(c), e = Math.hypot(p[0] - t[0], p[1] - t[1]) / Math.min(w, h);
    assert.ok(e < 0.03, `${w}x${h} ${az}도 어긋남 ${(e * 100).toFixed(1)}%`);
  }
});
test('물건 목록: 모델과 섬네일 파일이 있다', async () => {
  const fs = await import('node:fs');
  assert.ok(ITEMS.length >= 14);
  for (const it of ITEMS) {
    assert.ok(fs.existsSync(new URL(`../public/treasure/thumbs/${it.id}.webp`, import.meta.url)), it.id);
    if (it.glb) assert.ok(fs.existsSync(new URL(`../public/treasure/models/${it.glb}.glb`, import.meta.url)), it.glb);
  }
});
