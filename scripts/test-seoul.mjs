import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Driver, district, dist, stages } from '../public/seoul/drive.mjs';
import { seoulNow, sunDirection } from '../public/seoul/sun.mjs';

import { sceneProgress } from '../public/seoul/loading.mjs';
import { arenaFeedback } from '../public/play/seoul/feedback.mjs';

const asset = name => readFileSync(new URL('../public/seoul/' + name, import.meta.url));
const plan = JSON.parse(asset('plan.json'));
const city = district(plan);
const dt = 1 / 60;

test('광화문 지도와 지형, 임무의 기준점이 배포 데이터와 일치한다', () => {
  assert.deepEqual(plan.origin, [126.976815, 37.57595]);
  assert.equal(asset('relief.bin').length, 201 * 201 * Int16Array.BYTES_PER_ELEMENT);
  assert.ok(plan.buildings.length && plan.roads.length && plan.pavement.length);
  for (const [entries, min] of [[plan.buildings, 3], [plan.roads, 2]]) {
    for (const [points, size] of entries) {
      assert.ok(Number.isFinite(size) && size > 0 && points.length >= min);
      assert.ok(points.every(p => p.length === 2 && p.every(Number.isFinite)));
    }
  }
  const [gate, sejong, yi, finish] = stages;
  for (const [stage, [x, z]] of [
    [gate, [0, 0]],
    [sejong, plan.refs['세종대왕동상']],
    [yi, plan.refs['광화문광장 이순신장군 동상']],
  ]) {
    const [sx, , sz] = stage.landmark;
    assert.ok(Math.hypot(x - sx, z - sz) < .1);
    assert.ok(city.hit(x, z));
    assert.ok(stage.foot && !city.hit(stage.x, stage.z));
  }
  assert.ok(city.hit(22, 399.5))  // 가로등
  assert.ok(!city.hit(0,240) && city.hit(0,240,1.045)) // 보행자 광장
  assert.ok(city.hit(...plan.refs['월대']));
  assert.ok(!finish.foot && !city.hit(finish.x, finish.z, 2));
  assert.deepEqual(city.area(finish.x, finish.z), { road: true, name: '세종대로' });
});

test('네 운전자는 서로 다른 자리에서 출발하고 이동, 시점, 임무와 복귀가 독립적이다', () => {
  const drivers = [1, 2, 3, 4].map(slot => new Driver(slot, city));
  for (const d of drivers) {
    assert.deepEqual(city.area(d.x, d.z), { road: true, name: '세종대로' });
    assert.ok(!city.hit(d.x, d.z, 2));
    for (const other of drivers) if (other !== d) assert.ok(dist(d, other) > 3);
  }
  const [a, b, c, d] = drivers;
  const start = { ...a.vehicle }, parked = { ...d.vehicle };
  a.action('mission');
  b.action('camera');
  c.action('enter');
  for (let i = 0; i < 60; ++i) {
    a.step(dt, { y: 1, x: -.4 });
    b.step(dt, { y: -1, x: .5 });
    c.step(dt, { y: 1, run: true });
    d.step(dt);
  }
  assert.ok(a.speed > 5 && a.steer < 0 && a.goal);
  assert.ok(b.speed < -3 && b.steer > 0 && !b.goal);
  assert.deepEqual(drivers.map(p => p.view), [0, 1, 0, 0]);
  assert.ok(!c.car && dist(c, c.vehicle) > 5);
  assert.deepEqual(d.vehicle, parked);
  a.action('enter');
  assert.ok(a.car);
  a.action('reset');
  assert.deepEqual(a.vehicle, start);
  assert.equal(a.speed, 0);
  assert.ok(b.speed < -3 && !c.car);
});

test('차량과 보행자가 궁벽을 통과하지 않고 후진해 빠져나온다', () => {
  const d = new Driver(1, city);
  for (let i = 0; i < 15 * 60; ++i) d.step(dt, { y: 1 });
  assert.equal(d.speed, 0);
  assert.ok(d.z > 5 && d.z < 6 && !city.hit(d.x, d.z));
  const stop = d.z;
  for (let i = 0; i < 60; ++i) d.step(dt, { y: -1 });
  assert.ok(d.speed < 0 && d.z > stop + 1);
  for (let i = 0; i < 60; ++i) d.step(dt, { brake: true });
  d.action('enter');
  assert.ok(!d.car);
  for (let i = 0; i < 180; ++i) d.step(dt, { y: 1, run: true });
  assert.ok(d.z < stop && !city.hit(d.x, d.z) && city.hit(d.x, d.z - .2));
  assert.ok(city.hit(70, 680)); // 일민미술관 내부
  for (const [x, z] of [[-510, 0], [510, 0], [180, -110], [0, 901]]) assert.ok(city.hit(x, z));
});

// Convert a world waypoint to joystick axes each frame, including after a photo turns the view.
function walkTo(d, x, z, radius = .2) {
  const point = { x, z };
  for (let i = 0; i < 60 * 70 && dist(d, point) > radius; ++i) {
    const dx = x - d.x, dz = z - d.z, len = Math.hypot(dx, dz);
    const c = Math.cos(d.a), s = Math.sin(d.a);
    d.step(dt, { x: (dx*c + dz*s)/len, y: (dx*s - dz*c)/len, run: true });
  }
  assert.ok(dist(d, point) <= radius, '도보 접근 실패 ' + [x, z]);
}

test('세종대로에 주차하고 세 곳을 도보로 방문한 뒤 자기 차에 타야 임무가 끝난다', () => {
  const d = new Driver(2, city);
  d.action('mission');
  for (let i = 0; i < 30 * 60 && d.z < 296; ++i) d.step(dt, { y: -1 });
  for (let i = 0; i < 60; ++i) d.step(dt, { brake: true });
  const parked = { ...d.vehicle };
  d.action('enter');
  assert.ok(!d.car);
  assert.ok(dist(d, stages[3]) < stages[3].r);
  for (let i = 0; i < 3; ++i) {
    const { x, z } = stages[i];
    walkTo(d, 28, d.z);
    walkTo(d, 28, z);
    walkTo(d, x, z);
    assert.equal(d.photos, i + 1);
    assert.equal(d.goal, stages[i + 1]);
    d.action('enter');
    assert.ok(!d.car);
  }
  walkTo(d, 28, d.z);
  walkTo(d, 28, parked.z);
  walkTo(d, parked.x, parked.z, 2);
  assert.equal(d.done, 0);
  assert.deepEqual(d.vehicle, parked);
  d.action('enter');
  d.step(dt);
  assert.ok(d.car && d.done > 0 && d.done === d.clock);
  assert.equal(d.goal, null);
  d.action('mission');
  assert.deepEqual([d.photos, d.clock, d.done, d.target], [0, 0, 0, 0]);
  d.action('mission');
  assert.equal(d.goal, null);
});

test('서울 시각의 날짜 경계와 광화문 일조 방향, 계절별 남중 고도가 맞는다', () => {
  assert.deepEqual(seoulNow(Date.UTC(2025, 11, 31, 15, 30)), [2026, 1, 1, .5]);
  assert.deepEqual(seoulNow(Date.UTC(2024, 1, 29, 14, 45)), [2024, 2, 29, 23.75]);
  for (const [month, day, elevation] of [[3, 20, 52], [6, 21, 76], [12, 21, 29]]) {
    const sun = hour => sunDirection(2026, month, day, hour);
    const noon = sun(12.5);
    assert.ok(Math.abs(noon.elevation - elevation) < 1);
    assert.ok(Math.abs(noon.azimuth - 180) < 6 && noon.z > 0);
    assert.ok(sun(9).x > 0 && sun(16).x < 0 && sun(0).y < 0);
    for (const { x, y, z } of [sun(0), sun(9), noon, sun(16)]) {
      assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 1e-10);
    }
  }
});

test('버스 또는 다른 운전자 앞에서 멈추고 후진하거나 옆 차로로 지나갈 수 있다', () => {
  const bus = { x: 36, z: 105, a: 0, radius: 1.36, half: 4.34 };
  const p = new Driver(1, { ...city, actors: [bus] });
  for (let i = 0; i < 4 * 60; ++i) p.step(dt, { y: 1 });
  assert.ok(p.z > bus.z + 7.8 && p.z < bus.z + 8.6);
  assert.equal(p.speed, 0);
  for (let i = 0; i < 60; ++i) p.step(dt, { y: -1 });
  assert.ok(p.speed < -2);
  const q = new Driver(3, { ...city, actors: [p.vehicle] });
  for (let i = 0; i < 3 * 60; ++i) q.step(dt, { y: 1 });
  assert.ok(dist(p, q) > 4.6 && dist(p, q) < 5.25);
  assert.equal(q.speed, 0);
  bus.x += 4;
  for (let i = 0; i < 3 * 60; ++i) p.step(dt, { y: 1 });
  assert.ok(p.z < bus.z);
});

test('광장과 캐릭터를 어느 순서로 불러와도 첫 화면 전에는 완료를 표시하지 않는다', () => {
  for (const mapFirst of [true, false]) {
    const steps = [];
    const p = sceneProgress(14, (value, label, detail) => steps.push({value, label, detail}));
    p.map(.1);
    p.props();
    if (mapFirst) p.map(1);
    for (let i = 0; i < 14; ++i) p.avatar();
    assert.match(steps.at(-1).detail, /14 \/ 14/);
    if (!mapFirst) p.map(1);
    p.stage(.3);
    p.stage(1);
    assert.equal(steps.at(-1).value, 96);
    assert.ok(steps.every(({value}, i) => value > (steps[i - 1]?.value ?? 0) && value < 100));
  }
});

test('내 폰만 시작·장비·조준에 반응하고 겹친 효과와 재접속 기록은 다시 울리지 않는다', () => {
  const pulse = arenaFeedback();
  const player = {slot:2, hp:100, alive:true, aim:false, shield:10, kills:0};
  const s = {players:[player], wait:2, round:1, phase:'playing', time:0, effects:[], cars:[]};
  const read = () => pulse(s, 2);
  assert.equal(read(), undefined);
  s.wait = 0;
  assert.ok(read());
  s.effects.push({id:1, type:'take', slot:1});
  assert.equal(read(), undefined);
  player.gear = 'star';
  s.effects.push({id:2, type:'take', slot:2});
  assert.ok(read());
  assert.equal(read(), undefined);
  player.aim = true;
  assert.deepEqual(read(), [33]);
  s.effects.push({id:3, type:'star', slot:2, target:1}, {id:4, type:'star', slot:2, target:3});
  assert.deepEqual(read(), [32,32,45]);
  assert.equal(read(), undefined);
  s.time = .13;
  s.effects.push({id:5, type:'star', slot:2});
  assert.equal(read(), undefined);
  s.time = .45;
  assert.equal(read(), undefined);
  assert.equal(arenaFeedback()(s, 2), undefined);
  player.car = 4;
  s.cars = [{id:4, hp:75}];
  assert.ok(read());
  s.cars[0].hp -= 20;
  assert.deepEqual(read(), [92]);
  player.car = null;
  s.cars[0].hp = 0;
  assert.ok(read());
  s.time = 1;
  player.shield = 0;
  assert.deepEqual(read(), [92]);
  player.hp -= 10;
  assert.equal(read(), undefined);
  player.alive = false;
  assert.ok(read());
  s.effects.push({id:6, type:'take', slot:2});
  assert.equal(read(), undefined);
  player.alive = true;
  s.round++;
  assert.equal(read(), undefined);
  s.phase = 'over';
  s.winner = 2;
  player.rank = 1;
  assert.ok(read());
  assert.equal(read(), undefined);
  s.keyboard = true;
  assert.equal(read(), undefined);
});

test('폰의 발사와 조준 진동은 즉시 울리고 서버가 보낸 같은 입력은 한 번만 처리한다', () => {
  let now = 0;
  const read = arenaFeedback(() => now);
  const player = {slot:1, hp:100, alive:true, gear:'spark', aim:false, shield:0};
  const s = {round:1, players:[player], effects:[], phase:'playing', wait:0, time:1};
  read(s, 1);
  assert.deepEqual(read.press('aim'), [33]);
  player.aim = true;
  assert.equal(read(s, 1), undefined);
  assert.deepEqual(read.press('fire'), [52]);
  s.effects = [{slot:1, id:1, type:'spark'}];
  now = 80;
  assert.equal(read(s, 1), undefined);
  assert.equal(read.press('fire'), undefined);
  now = 420;
  s.time += .42;
  s.effects = [{slot:1, id:2, type:'spark'}];
  assert.deepEqual(read(s, 1), [42]);
  assert.equal(read(s, 1), undefined);
  assert.ok(read.press('sprint'));
  assert.equal(read.press('sprint'), undefined);
  s.keyboard = true;
  s.round++;
  read(s, 1, true);
  player.hp -= 5;
  assert.deepEqual(read(s, 1, true), [92]);
  player.hp -= 5;
  assert.equal(read(s, 1), undefined);
});

test('같은 오디오 환경은 한 번만 디코딩하고 장비마다 다른 구간과 별도 명중음을 재생한다', async t => {
  const { GEAR } = await import('../public/seoul/arena.mjs');
  const { createArenaImpacts } = await import('data:text/javascript;base64,' + asset('impacts.js').toString('base64'));
  const audio = asset('impact-bank.mp3');
  const starts = [];
  let loads = 0;
  t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(url, '/seoul/impact-bank.mp3');
    ++loads;
    return new Response(audio);
  });
  const gain = () => ({gain:{},connect(){}});
  const context = {
    currentTime: 1,
    decodeAudioData: async bytes => { assert.equal(bytes.byteLength, audio.length); return {}; },
    createGain: gain,
    createBufferSource: () => ({playbackRate:{}, connect(){}, start(...args){ starts.push(args); }})
  };
  const player = createArenaImpacts(context, gain());
  assert.equal(await player.ready, true);
  assert.equal(await createArenaImpacts(context, gain()).ready, true);
  assert.equal(loads, 1);
  for (const name of Object.keys(GEAR)) player(name);
  const offsets = starts.map(([,offset])=>offset);
  assert.equal(new Set(offsets).size, Object.keys(GEAR).length);
  player('spark', {hit:true});
  assert.equal(starts.length, offsets.length + 2);
  const [time,offset] = starts.at(-1);
  assert.ok(time > context.currentTime && !offsets.includes(offset));
});
