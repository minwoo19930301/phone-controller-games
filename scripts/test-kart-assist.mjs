import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

const load = name => readFileSync(new URL('../public/kart/' + name, import.meta.url));
const moduleOf = name => import('data:text/javascript;base64,' + load(name).toString('base64'));
const { Road, Drive, LEN } = await moduleOf('drive.js');
const { splitCells, MAX_VIEWS } = await moduleOf('layout.js');
const road = new Road(JSON.parse(load('line.json')).points);
const tick = 1 / 120;

test('노면의 위치, 폭, 기울기와 코너 감속 목표가 결승선에서 이어진다', () => {
  assert.equal(LEN, 4318);
  for (let d = -30; d < LEN; d += 3.5) {
    const p = road.at(d);
    assert.ok(Object.values(p).every(Number.isFinite));
    assert.ok(p.w > 3 && p.target > 0);
    assert.deepEqual(road.at(d + LEN), p);
  }
});

test('도움 주행으로 두 바퀴를 연속 완주하고 랩과 구간을 초기화한다', () => {
  const car = new Drive(road);
  let fastest = 0, crossings = 0;
  for (let i = 0; i < 120 * 260 && crossings < 2; ++i) {
    car.step(tick, 1, 0, 0, true);
    fastest = Math.max(fastest, car.speed);
    if (car.finished) {
      ++crossings;
      assert.ok(car.last > 55 && car.last < 130);
      assert.equal(car.wasInvalid, false);
      assert.equal(car.sector, 1);
      assert.equal(car.splits.length, 0);
      assert.ok(car.clock >= 0 && car.clock < tick);
    }
  }
  assert.equal(car.lap, 3);
  assert.ok(fastest > 65);
});

test('같은 방에서 두 플레이어의 페달과 조향 입력이 별개로 처리된다', () => {
  const a = new Drive(road, false), b = new Drive(road, false);
  for (let i = 0; i < 360; ++i) {
    a.step(tick, 1, 0, i > 310 ? -.6 : 0);
    b.step(tick, Number(i < 150), Number(i >= 150), 0);
  }
  assert.ok(a.speed > 30 && b.speed < .01);
  assert.ok(a.steer < -.5 && b.steer === 0);
  assert.ok(a.d > b.d);
});

test('1~9명 분할 화면에서 잔여 공간은 순위표로 채우고 칸은 겹치지 않는다', () => {
  assert.equal(MAX_VIEWS, 9);
  for (let i = 1; i <= MAX_VIEWS; i++) {
    const { players, board } = splitCells(i, 1365, 769);
    assert.equal(players.length, i);
    const rects = board ? [...players, board] : players;
    assert.equal(rects.reduce((area, [,,w,h]) => area+w*h, 0), 1365*769);
    rects.forEach(([x,y,w,h], index) => {
      for (const [a,b,c,d] of rects.slice(index+1)) {
        assert.ok(a >= x+w || b >= y+h || a+c <= x || b+d <= y);
      }
    });
  }
});

const { ITEMS, gates, column, prize, collect, activate, updatePatches } = await moduleOf('items.js');
function carAt(d, offset = 0, speed = 34) {
  return Object.assign(new Drive(road), { d, offset, speed });
}

test('직진 제동은 감속하고 조향 제동은 양쪽으로 미끄러진 뒤 페달을 떼면 가속한다', () => {
  const stop = carAt(22), slow = carAt(22, 0, 8);
  const left = carAt(22), right = carAt(22);
  for (let i = 0; i < 85; ++i) {
    stop.step(tick, 0, 1, 0);
    slow.step(tick, 0, 1, .8);
    left.step(tick, 0, 1, -.8);
    right.step(tick, 0, 1, .8);
  }
  assert.ok(stop.speed < 15 && !stop.charge && !stop.slip);
  assert.ok(!slow.drifting && !slow.charge);
  assert.ok(left.speed > stop.speed && left.offset < -1 && right.offset > 1);
  assert.ok(left.drifting && left.slip < -.22 && right.slip > .22 && right.charge > .65);
  const control = Object.assign(carAt(right.d), right, { drifting: false, charge: 0 });
  for (let i = 0; i < 60; i++) {
    right.step(tick, 1, 0, 0);
    control.step(tick, 1, 0, 0);
  }
  assert.ok(!right.drifting && right.driftBoost > 0 && right.charge === 0);
  assert.ok(right.speed > control.speed + 3 && right.slip < .025);
  for (let i = 0; i < 150; i++) right.step(tick, 1, 0, 0);
  assert.equal(right.boost, 0);
});

test('짧은 브레이크와 코너 자동 감속만으로는 드리프트 보너스를 얻지 못한다', () => {
  const p = carAt(22);
  for (let i = 0; i < 16; ++i) p.step(tick, 0, 1, 1);
  p.step(tick, 1, 0, 0);
  assert.equal(p.boost, 0);
  const assisted = carAt(320, 0, 50);
  assisted.step(tick, 1, 0, .8);
  assert.ok(assisted.brake > 0 && !assisted.drifting);
});

test('아이템 게이트는 선택한 차선에 따라 한 칸만 채우고 획득물은 한 번만 사용할 수 있다', () => {
  const prizes = new Set();
  for (let lane = -2; lane <= 2; ++lane) {
    const p = carAt(gates[0]+.2, column(lane, road.at(gates[0]).w));
    collect(p, gates[0]-.4);
    assert.equal(p.item, prize(0, lane));
    prizes.add(p.item);
    p.d = gates[1]+.2;
    collect(p, gates[1]-.4);
    assert.equal(p.item, prize(0, lane));
    assert.ok(activate(p, [p], [], LEN));
    assert.equal(p.item, '');
    assert.equal(activate(p, [p], [], LEN), false);
  }
  assert.deepEqual(prizes, new Set(Object.keys(ITEMS)));
  const outside = carAt(gates[0]+.2, 8);
  collect(outside, gates[0]-.1);
  assert.equal(outside.item, '');
});

test('펄스는 가장 가까운 앞차에만 적용되며 실드는 1회 막고 사라진다', () => {
  const p = carAt(LEN-8), leader = carAt(15), near = carAt(LEN-1), behind = carAt(LEN-28);
  leader.lap = 2;
  const cars = [p, leader, near, behind], patches = [];
  const use = (driver, item) => {
    driver.item = item;
    assert.ok(activate(driver, cars, patches, LEN));
  };
  use(near, 'shield');
  use(p, 'pulse');
  assert.ok(!near.shield && near.blocked && !near.slow);
  use(p, 'pulse');
  assert.ok(near.slow && near.speed < p.speed && !behind.slow && !leader.slow);
  use(near, 'turbo');
  assert.ok(!near.slow && near.boost);
  use(leader, 'pulse');
  assert.ok(leader.boost && !p.slow);
});

test('거품은 출발선 경계에서도 설치 차량과 옆 차선을 보호하고 첫 진입 후 소멸한다', () => {
  const p = carAt(2), q = carAt(LEN-2, 4), patches = [];
  p.item = 'foam';
  activate(p, [p, q], patches, LEN);
  p.d = LEN-2;
  updatePatches(patches, [p, q], tick, LEN);
  assert.ok(!p.slow && !q.slow && patches.length === 1);
  q.offset = 0;
  updatePatches(patches, [p, q], tick, LEN);
  assert.ok(q.slow && q.effect === 'foam' && patches.length === 0);
  p.item = 'foam';
  activate(p, [p], patches, LEN);
  updatePatches(patches, [p], 9, LEN);
  assert.equal(patches.length, 0);
});

test('아홉 대가 아이템을 연속 사용해도 전원 정상 완주한다', () => {
  const cars = Array.from({ length: 9 }, (_, n) =>
    Object.assign(carAt(-11-8*n, n%2 ? -3.94 : 3.94, 0), {slot:n+1, used:0}));
  const patches = [];
  for (let i = 0; i < 120*130 && cars.some(c=>!c.done); i++) {
    for (const c of cars) {
      if (c.done) continue;
      const prev = c.d;
      c.step(tick, 1, 0, 0, true);
      collect(c, prev);
      if (c.item && (c.autoDelay-=tick)<=0 && activate(c, cars, patches, LEN)) c.used++;
      if (c.finished)c.done=true;
    }
    updatePatches(patches, cars, tick, LEN);
  }
  assert.ok(cars.every(c=>c.done && !c.wasInvalid && c.used === gates.length));
});
