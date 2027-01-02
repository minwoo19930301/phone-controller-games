// 보물찾기 순수 로직 시험: 점 따라가기, 자세 풀기, 숨기기 → 다시 찾기, 조준 판정, 직렬화, 점수.  node --test scripts/test-treasure.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { extract, match, apply, mul3, packKey, unpackKey, spotScore } from '../public/treasure/vision.mjs';
import { intrinsics, makePlane, project, aimState, holdStep, camToWorld, upInCamera, pitchDown, upForPitch, tr3, HOLD_MS } from '../public/treasure/pose.mjs';
import { Tracker, pyramid, klt, corners, solvePose, twoPoint, relocate, polish, upAngle, expR, logR, toCam, viewGap, tapHeight, regroundBy, movePose, solid, TURNS } from '../public/treasure/track.mjs';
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
const scene = texture();
const ref = extract(scene, 300);
const near = (a, b, e, msg) => assert.ok(Math.abs(a - b) < e, `${msg || ''} ${a} ≠ ${b}`);

test('점 따라가기: 밀리고 밝기가 바뀐 화면에서도 0.3px 안으로 따라간다', () => {
  const w = 300, h = 200, at = (x, y, g = 1, l = 0) => { const x0 = Math.floor(x), y0 = Math.floor(y), a = x - x0, b = y - y0, s = scene.data, i = y0 * 400 + x0; return g * ((s[i] * (1 - a) + s[i + 1] * a) * (1 - b) + (s[i + 400] * (1 - a) + s[i + 401] * a) * b) + l; };
  const make = (dx, dy, g, l) => ({ w, h, data: Uint8Array.from({ length: w * h }, (_, i) => Math.max(0, Math.min(255, at(40 + (i % w) + dx, 40 + ((i / w) | 0) + dy, g, l)))) });
  const A = pyramid(make(0, 0, 0.7, 20)), B = pyramid(make(7.3, -4.6, 0.6, 35)), pts = corners(A[0], [], 40);
  let ok = 0;
  for (const [x, y] of pts) { const r = klt(A, B, x, y, x, y); if (r && Math.hypot(r[0] - x + 7.3, r[1] - y - 4.6) < 0.3) ok++; }
  assert.ok(pts.length >= 20 && ok >= pts.length * 0.8, `${ok}/${pts.length}`);
});
test('자세 풀기: 틀린 점이 30% 섞여도 맞고, 두 점 + 중력만으로도 후보가 나온다', () => {
  const K = intrinsics(420, 560), R = mul3(expR(0.9, 0.1, 0), expR(0, 0, 0.6)), P = { R, t: [0.1, -0.05, 1.6] }, obs = [];
  for (let i = 0; i < 60; i++) { const X = [rnd() - 0.5, rnd() - 0.5, rnd() * 0.3], c = toCam(P, X); obs.push({ X, u: K.cx + (K.f * c[0]) / c[2] + (i % 3 === 0 ? 40 + rnd() * 80 : 0), v: K.cy + (K.f * c[1]) / c[2], s: 1 }); }
  const Q = solvePose(obs, { R: mul3(expR(0.05, -0.04, 0.03), R), t: [0.14, -0.02, 1.5] }, K, { iters: 25 });
  assert.ok(Math.hypot(...logR(mul3(Q.R, tr3(R)))) < 0.002); Q.t.forEach((v, i) => near(v, P.t[i], 0.004));
  const Rz = [Math.cos(0.7), -Math.sin(0.7), 0, Math.sin(0.7), Math.cos(0.7), 0, 0, 0, 1], t = [0.2, 1.4, -1], q = (X) => { const y = [0, 1, 2].map((i) => Rz[i * 3] * X[0] + Rz[i * 3 + 1] * X[1] + Rz[i * 3 + 2] * X[2] + t[i]); return y.map((v) => v / 1.3); };
  const c = twoPoint([0.3, 0.1, 0], [-0.2, 0.25, 0.2], q([0.3, 0.1, 0]), q([-0.2, 0.25, 0.2]));
  assert.ok(c.some((s) => Math.abs(s.co - Math.cos(0.7)) < 1e-6 && Math.abs(s.si - Math.sin(0.7)) < 1e-6 && Math.abs(s.t[1] - 1.4) < 1e-6));
});
test('다시 찾기: 같은 바닥재가 깔린 다른 곳은 믿지 않고, 돌려 보는 각도는 45도마다 빠짐없다', () => {
  for (const [n, tried] of [[30, 1679], [28, 1911], [20, 485], [25, 1900]]) assert.equal(solid(n, tried), false, `${n}/${tried}`); // 만든 방에서 실제로 나온 헛것
  for (const [n, tried] of [[35, 485], [62, 1960], [264, 2100]]) assert.equal(solid(n, tried), true, `${n}/${tried}`);
  const all = [0, ...TURNS].map((t) => Math.round(((t * 180) / Math.PI + 360) % 360)).sort((a, b) => a - b);
  assert.deepEqual(all, [0, 45, 90, 135, 180, 225, 270, 315]);
});
test('다른 방의 무늬에는 닮은 점이 거의 없다', () => {
  assert.ok(match(ref, extract(texture(), 500)).length < 60);
});
test('지도를 싸서 보내고 풀어도 그대로다, 크기도 작고 깨진 것은 버린다', () => {
  const X = Float32Array.from({ length: ref.n * 3 }, () => (rnd() - 0.5) * 6), P = { R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0.1, 0.2, 1.5] };
  const packed = JSON.parse(JSON.stringify(packKey({ f: ref, X, P }))), back = unpackKey(packed);
  assert.equal(back.f.n, ref.n);
  assert.deepEqual([...back.f.desc.slice(0, 16)], [...ref.desc.slice(0, 16)]);
  X.forEach((v, i) => near(back.X[i], v, 3e-4)); assert.deepEqual(back.P, P);
  assert.ok(JSON.stringify(packed).length * 8 < 150000);
  assert.equal(unpackKey({ ...packed, n: 9999 }), null);
  assert.equal(unpackKey({ ...packed, d: 'AAAA' }), null);
  assert.equal(unpackKey({ ...packed, P: [1] }), null);
});
test('밋밋한 자리는 plain 으로 알려 준다', () => {
  assert.equal(spotScore(extract({ data: new Uint8Array(400 * 300).fill(120), w: 400, h: 300 }, 300), 200, 150).level, 'plain');
  assert.equal(spotScore(ref, 200, 150).level, 'good');
});
test('놓은 평면의 바닥은 누른 점이고, 위는 화면에서도 위다', () => {
  const K = intrinsics(420, 560);
  for (const mode of ['flat', 'wall']) {
    const p = makePlane(K, 250, 330, upForPitch(mode === 'flat' ? 45 : 8), mode), o = project(p, K, [0, 0, 0]);
    assert.ok(Math.hypot(o[0] - 250, o[1] - 330) < 1e-6);
    assert.ok(project(p, K, mode === 'flat' ? [0, 0, 0.2] : [0, 0.2, 0])[1] < 330, `${mode}: 위는 화면에서도 위`);
  }
});
test('방향 센서: 세워 든 폰은 위가 -y, 숙인 각도', () => {
  const level = camToWorld(0, 90, 0);
  near(upInCamera(level)[1], -1, 1e-9);
  near(pitchDown(level), 0, 1e-6);
  near(pitchDown(camToWorld(0, 45, 0)), 45, 1e-6);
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

// ---------- 상자 모서리: 그려 만든 화면으로 숨기고, 다른 쪽에서 다시 찾습니다 ----------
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
test('상자 위에 둔 물건: 둘러본 뒤 다른 쪽에서, 다른 비율의 폰으로 봐도 그 자리에 있다', () => {
  const gray = (s) => ({ w: s.w, h: s.h, data: Uint8Array.from({ length: s.w * s.h }, (_, i) => s.rgba[i * 4]) });
  const feats = (c, img, n) => extract(img, n, 14, upAngle(c.K, c.up)), grav = (c) => ({ map: [0, 0, 1], cam: c.up, s: 0.035 });
  const first = look(420, 560, 0, 50, 0.85), [u, v] = spot(first), pl = makePlane(first.K, u, v, first.up, 'flat'), P0 = { R: pl.R, t: pl.t };
  const T = new Tracker(); let pyr = pyramid(gray(shoot(first))), prev = first;
  T.begin(pyr, first.K, P0, null, corners(pyr[0], [], 130, 24), [0, 0, 1]);
  const caps = [{ f: feats(first, pyr[0], 800), P: P0 }];
  for (let i = 1; i <= 26; i++) { // 옆으로 돌면서 한 걸음 물러섬. 센서 회전도 같이 줌
    const c = look(420, 560, i * 1.7, 50 - i * 0.12, 0.85 + i * 0.006), M = (k) => [k.x, k.y, k.z].flat();
    pyr = pyramid(gray(shoot(c)));
    assert.ok(T.step(pyr, c.K, { D: mul3(M(c), tr3(M(prev))), grav: grav(c) }), `${i}번째 화면에서 놓침`);
    T.refill(c.K, 130); prev = c;
    if (caps.every((k) => viewGap(k.P, T.P).deg > 5)) caps.push({ f: feats(c, pyr[0], 800), P: T.P });
  }
  // 처음에는 넓은 바닥에 끌려가지만, 누른 자리의 높이를 알아내 상자 위로 되돌림
  const h = tapHeight(P0, first.K, T.pts.filter((p) => p.s2 && p.ok > 5 && Math.sqrt(p.s2) < p.rho * 0.06).map((p) => ({ X: p.X, n: 3 })), [0, 0, 1]), g = regroundBy(P0, [0, 0, 1], h);
  const o = toCam(g ? movePose(T.P, g) : T.P, [0, 0, 0]), t = spot(prev);
  near(prev.K.cx + (prev.K.f * o[0]) / o[2], t[0], 12, '따라간 자리 x'); near(prev.K.cy + (prev.K.f * o[1]) / o[2], t[1], 12, '따라간 자리 y');
  assert.ok(caps.length >= 5, `담은 화면 ${caps.length}`);
  const keys = polish(caps, first.K).map((k) => unpackKey(JSON.parse(JSON.stringify(packKey(k)))));
  for (const [w, h, az] of [[420, 560, 44], [315, 560, -14], [560, 315, 25]]) {
    const c = look(w, h, az, 47, 0.95), r = relocate(keys, feats(c, gray(shoot(c)), 900), c.K, { grav: grav(c) });
    assert.ok(r.ok, `${w}x${h} ${az}도 맞은 점 ${r.n}`);
    const p = project(r.P, c.K, [0, 0, 0]), q = spot(c), e = Math.hypot(p[0] - q[0], p[1] - q[1]) / Math.min(w, h);
    assert.ok(e < 0.01, `${w}x${h} ${az}도 어긋남 ${(e * 100).toFixed(1)}%`);
  }
  // 방향 센서가 없는 폰(위쪽을 어림)도 찾는다
  const c = look(420, 560, 20, 48, 0.9), r = relocate(keys, extract(gray(shoot(c)), 900, 14, upAngle(c.K, upForPitch(45))), c.K, {});
  assert.ok(r.ok, `센서 없이 ${r.n}`);
  // 다른 방에서는 찾았다고 하지 않는다
  const other = look(420, 560, 200, 47, 0.95), far = relocate(keys, extract({ ...texture(420, 560) }, 900, 14, upAngle(other.K, other.up)), other.K, { grav: grav(other) });
  assert.equal(far.ok, false, `다른 방 ${far.n}`);
});
test('물건 목록: 모델과 섬네일 파일이 있다', async () => {
  const fs = await import('node:fs');
  assert.ok(ITEMS.length >= 14);
  for (const it of ITEMS) {
    assert.ok(fs.existsSync(new URL(`../public/treasure/thumbs/${it.id}.webp`, import.meta.url)), it.id);
    if (it.glb) assert.ok(fs.existsSync(new URL(`../public/treasure/models/${it.glb}.glb`, import.meta.url)), it.glb);
  }
});
