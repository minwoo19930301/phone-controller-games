// 사람 알아보기 공통 계산: node --test scripts/test-lasertag-arperson.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { aimAt, identifyIn, validDescriptor, lightGain, applyGain, makeDescriptor, similarity, regions, blownOut, bestLift, BACKLIT } from '../public/common/ar-person/person.mjs';
import { createFlow } from '../public/common/ar-person/flow.mjs';
import { createTracker } from '../public/common/ar-person/track.mjs';
import { createSilhouette } from '../public/common/ar-person/silhouette.mjs';

// 브라우저용 .js 라 node 에서는 글로 읽어 모듈로 불러옵니다.
const { download } = await import(`data:text/javascript,${encodeURIComponent(readFileSync(new URL('../public/common/ar-person/detect-core.js', import.meta.url), 'utf8'))}`);
const demo = JSON.parse(readFileSync(new URL('../public/common/ar-person/demo/profiles.json', import.meta.url), 'utf8'));
const roster = demo.map((p, i) => ({ slot: i + 1, d: p.d }));

test('예시 다섯 명은 서로 헷갈리지 않아요', () => {
  demo.forEach((p, i) => {
    assert.ok(validDescriptor(p.d));
    assert.equal(identifyIn(p.d, roster, null).slot, i + 1);
  });
});

test('조준 결과는 화면 가운데 사람이에요', () => {
  const tracks = [{ box: { x: 0, y: 100, w: 80, h: 300 }, d: demo[0].d }, { box: { x: 180, y: 200, w: 120, h: 500 }, d: demo[1].d }];
  const hit = aimAt(tracks, 450, 800, { roster, self: 5 });
  assert.equal(hit.slot, 2);
  assert.equal(hit.confidence, 1);
  assert.equal(hit.zone, 'torso');
  assert.equal(hit.box, tracks[1].box);
  assert.equal(aimAt([tracks[0]], 450, 800, { roster }), null);
  // 내 옷은 후보에서 빠져요
  assert.equal(aimAt(tracks, 450, 800, { roster, self: 2 }).slot, null);
});

test('명단에 등록한 사람이 없으면 헷갈림이 아니라 모르는 사람이에요', () => {
  assert.equal(identifyIn(demo[0].d, [{ slot: 1, d: null }, { slot: 2, d: null }, { slot: 3, d: null }], 1).why, 'stranger');
});

test('받다가 멈추면 기다리지 않고 알려 줘요', async () => {
  const srv = createServer((req, res) => { res.write('abc'); if (req.url === '/ok') setTimeout(() => res.end('def'), 60); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  assert.equal((await download(`${base}/ok`, 6, () => {}, 400)).length, 6);
  await assert.rejects(download(`${base}/hang`, 6, () => {}, 150), (e) => e.stalled === true);
  srv.closeAllConnections(); srv.close();
});

// ---------- 움직임 추적 ----------
const W = 180, H = 320;
const noise = (() => { let v = 9; const t = new Float32Array(1 << 16).map(() => (v = v * 16807 % 2147483647) / 2147483647); return (x, y) => t[((y * 251 + x) % 65536 + 65536) % 65536]; })();
// 이어지는 무늬: 배경(bx, by 만큼 밀림)과 그 앞의 사람(px, py)
const tex = (x, y, k) => { const s = 5, X = Math.floor(x / s), Y = Math.floor(y / s), f = x / s - X, g = y / s - Y; return (noise(X + k, Y) * (1 - f) + noise(X + 1 + k, Y) * f) * (1 - g) + (noise(X + k, Y + 1) * (1 - f) + noise(X + 1 + k, Y + 1) * f) * g; };
function scene(bx, by, person, light = 1) {
  const g = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const inside = person && x > person.x && x < person.x + person.w && y > person.y && y < person.y + person.h;
    g[y * W + x] = Math.min(255, light * (inside ? 40 + 150 * tex(x - person.x, y - person.y, 7000) : 60 + 120 * tex(x - bx, y - by, 0)));
  }
  return g;
}

test('카메라가 돈 만큼과 사람이 걸은 만큼을 따로 재요', () => {
  const flow = createFlow(W, H), box = { x: 60, y: 90, w: 50, h: 160 };
  flow.push(scene(0, 0, box));
  flow.push(scene(-6.5, 2, { ...box, x: 62, y: 91 }, 1.12)); // 밝기도 바뀝니다(자동 노출)
  const cam = flow.camera([box]);
  assert.ok(Math.abs(cam.dx + 6.5) < 0.6 && Math.abs(cam.dy - 2) < 0.6, JSON.stringify(cam));
  const m = flow.motion(box, 160, { dx: cam.dx, dy: cam.dy }, [], cam);
  assert.ok(Math.abs(m.dx - 2) < 0.6 && Math.abs(m.dy - 1) < 0.6, JSON.stringify(m));
  // 옆으로 선 사람은 상자보다 좁아 배경이 섞여도 사람을 따라가요
  const slim = { x: 74, y: 90, w: 24, h: 160 }, wide = { x: 61, y: 90, w: 50, h: 160 };
  const f2 = createFlow(W, H);
  f2.push(scene(0, 0, slim)); f2.push(scene(-5, 0, { ...slim, x: 76 }));
  assert.ok(Math.abs(f2.motion(wide, 160, { dx: -5, dy: 0 }, [], { dx: -5, dy: 0 }).dx - 2) < 0.8);
});

const red = demo[1].d, green = demo[2].d;
const two = [{ slot: 1, d: null }, { slot: 2, d: red }, { slot: 3, d: green }];
const person = (x, d, y = 200, h = 400) => ({ x, y, w: h * 0.32, h, score: 0.9, d });
const seeAs = (b) => ({ d: b.d, cu: '#000000', cl: '#000000' });
const drift = (v) => (box, full, guess) => ({ dx: v(box), dy: 0, s: 1, q: 1, cx: box.x + box.w / 2, cy: box.y + full / 2 });

test('두 사람이 엇갈려도 누구인지 바뀌지 않아요', () => {
  const tk = createTracker();
  tk.size(450, 800); tk.setRoster(two, { self: 1, anyPerson: false });
  let now = 0, a = 20, b = 300;
  for (let i = 0; i < 60; i++, now += 33) {
    a += 5; b -= 5;
    // 겹치는 동안에는 한 상자만 찾고, 움직임도 잃습니다
    const hidden = Math.abs(a - b) < 70;
    tk.advance(now, { dx: 0, dy: 0 }, (box) => (hidden ? null : drift((q) => (Math.abs(q.x - a) < Math.abs(q.x - b) ? 5 : -5))(box, 400)));
    if (i % 3 === 0) tk.observe(hidden ? [person(a, red, 205)] : [person(a, red, 205), person(b, green)], tk.snapshot(), seeAs, now);
  }
  const at = (x) => tk.tracks.find((t) => Math.abs(t.box.x - x) < 40);
  assert.equal(at(a).slot, 2); assert.equal(at(b).slot, 3);
});

test('늦게 온 검출은 그 뒤 움직인 만큼 옮겨서 맞춰요', () => {
  const tk = createTracker();
  tk.size(450, 800); tk.setRoster(two, { self: 1, anyPerson: false });
  tk.observe([person(100, red)], tk.snapshot(), seeAs, 0); tk.observe([person(100, red)], tk.snapshot(), seeAs, 30);
  let x = 100;
  for (let k = 0; k < 6; k++) {
    const old = person(x, red), snap = tk.snapshot();
    for (let i = 0; i < 4; i++) { x += 6; tk.advance(60 + k * 132 + i * 33, { dx: 0, dy: 0 }, drift(() => 6)); }
    tk.observe([old], snap, seeAs, 60 + k * 132 + 132);
  }
  const t = tk.tracks[0];
  assert.ok(Math.abs(t.box.x - x) < 3, `${t.box.x} ${x}`);
});

test('사라진 사람은 곧 놓고, 지나가는 사람은 등록한 사람이 되지 않아요', () => {
  const tk = createTracker();
  tk.size(450, 800); tk.setRoster(two, { self: 1, anyPerson: false });
  for (let i = 0; i < 6; i++) tk.observe([person(150, demo[3].d)], tk.snapshot(), seeAs, i * 80);
  assert.equal(tk.tracks[0].slot, null); assert.equal(tk.tracks[0].why, 'stranger');
  for (let i = 0; i < 12; i++) { tk.advance(480 + i * 33, { dx: 0, dy: 0 }, () => null); if (i % 3 === 0) tk.observe([], tk.snapshot(), seeAs, 480 + i * 33); }
  assert.equal(tk.tracks.length, 0);
});

test('소파에 다리가 가려도 몸통 자리와 거리가 그대로예요', () => {
  const tk = createTracker();
  tk.size(450, 800); tk.setRoster(two, { self: 1, anyPerson: false });
  for (let i = 0; i < 5; i++) tk.observe([person(150, red)], tk.snapshot(), seeAs, i * 80);
  for (let i = 5; i < 10; i++) tk.observe([{ ...person(150, red), h: 210 }], tk.snapshot(), seeAs, i * 80);
  const { box } = tk.tracks[0];
  assert.ok(box.h < 270 && box.tall > 380, JSON.stringify(box));
  assert.equal(regions(box, 450, 800).lower, null);
});

test('어둡고 노란 조명에서도 같은 옷이에요', () => {
  const cloth = (rgb) => { const p = new Uint8ClampedArray(144 * 4); for (let i = 0; i < 144; i++) p.set([...rgb.map((v) => v * (0.9 + 0.2 * noise(i, 3))), 255], i * 4); return p; };
  const room = (rgb) => { const p = new Uint8ClampedArray(400 * 4); for (let i = 0; i < 400; i++) p.set([...rgb.map((v) => v * (0.3 + 1.3 * noise(i, 9))), 255], i * 4); return p; };
  const day = lightGain(room([120, 120, 120])), night = lightGain(room([52, 44, 34]));
  const make = (c, k, gain) => { const f = (rgb) => applyGain(cloth(rgb.map((v, i) => v * k[i])), gain); return makeDescriptor(f(c[0]), f(c[1])); };
  const outfit = [[185, 25, 32], [48, 56, 74]], warm = [0.45, 0.38, 0.3];
  const lit = make(outfit, [1, 1, 1], day);
  assert.ok(similarity(lit, make(outfit, warm, night)) > 0.75);
  assert.ok(similarity(lit, make(outfit, warm, night)) > similarity(lit, make(outfit, warm, [1, 1, 1])) + 0.05);
});

test('윤곽은 옆으로 선 좁은 몸을 따라가고 벽까지 번지지 않아요', () => {
  const s = createSilhouette(), pic = { data: new Uint8ClampedArray(W * H * 4), w: W, h: H }, box = { x: 60, y: 60, w: 64, h: 190, tall: 190 };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const body = Math.abs(x - 98) < 14 && y > 85 && y < 160, legs = Math.abs(x - 98) < 11 && y >= 160 && y < 250, head = Math.hypot(x - 98, y - 74) < 12;
    pic.data.set(body ? [180, 20, 30, 255] : legs ? [40, 50, 70, 255] : head ? [30, 25, 25, 255] : [190, 175, 150, 255], (y * W + x) * 4);
  }
  for (let i = 0; i < 14; i++) box.x += s.update(pic, box);
  assert.ok(Math.abs(box.x + box.w / 2 - 98) < 3, `${box.x + box.w / 2}`); // 옷 쪽으로 상자를 당김
  const r = s.rect(box), at = (x, y) => s.data[Math.floor((y - r.y) / r.h * s.h) * s.w + Math.floor((x - r.x) / r.w * s.w)];
  assert.ok(at(98, 120) > 200 && at(98, 200) > 200);
  assert.ok(at(72, 120) < 60 && at(124, 120) < 60 && at(70, 200) < 60);
});

test('몸 모양 자르기: 가운데 선 사람은 잡고, 빈 장면은 못 찾은 것으로 둡니다', async () => {
  const { cutBody, BW, BH } = await import('../public/common/ar-person/body.mjs');
  const N = 64, m = new Float32Array(N * N), box = { x: 0.35, y: 0.06, w: 0.3, h: 0.88, tall: 0.88 };
  assert.ok(cutBody(m, N, N, box).area < 0.45);
  for (let y = 4; y < 60; y++) for (let x = 23; x < 41; x++) m[y * N + x] = 1;
  const r = cutBody(m, N, N, box);
  assert.equal(r.data.length, BW * BH);
  assert.ok(r.area > 0.9 && Math.abs(r.off) < 0.03);
  assert.ok(r.data[Math.round(BH * 0.4) * BW + (BW >> 1)] > 200);
  assert.equal(r.data[Math.round(BH * 0.4) * BW], 0);
});

test('역광: 어둡게 찍힌 등록자는 알아보고, 모르는 사람은 여전히 모르는 사람이에요', () => {
  const cloth = (r, g, b) => { const p = new Uint8ClampedArray(144 * 4); for (let i = 0; i < p.length; i += 4) p.set([r, g, b, 255], i); return p; };
  const lit = (u, l, k) => makeDescriptor(applyGain(cloth(...u), [k, k, k]), [applyGain(cloth(...l), [k, k, k])]);
  const red = [[150, 22, 34], [60, 70, 110]], blue = [[24, 50, 150], [120, 120, 125]], yellow = [[190, 160, 40], [140, 120, 90]];
  const list = [red, blue].map((c, i) => ({ slot: i + 1, d: lit(...c, 1) })), dim = (c) => c.map((p) => p.map((v) => v * 0.5));
  const scan = (c) => bestLift((k) => lit(...dim(c), k), list.map((p) => p.d));
  for (const [i, c] of [red, blue].entries()) {
    assert.equal(identifyIn(scan(c), list, null, { anyPerson: false }).slot, i + 1);
    assert.ok(similarity(scan(c), list[i].d) > similarity(lit(...dim(c), 1), list[i].d));
    assert.ok(similarity(scan(c), list[i].d) >= 0.72);
  }
  assert.equal(identifyIn(scan(yellow), list, null, { anyPerson: false }).slot, null);
  const scene = new Uint8ClampedArray(400).fill(255); assert.equal(blownOut(scene), 1);
  scene.fill(200); assert.ok(blownOut(scene) < BACKLIT);
});
