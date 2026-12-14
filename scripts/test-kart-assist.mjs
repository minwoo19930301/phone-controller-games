import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

const load = name => readFileSync(new URL('../public/kart/' + name, import.meta.url));
const moduleOf = name => import('data:text/javascript;base64,' + load(name).toString('base64'));
const { Road, Drive, LEN, updatePack } = await moduleOf('drive.js');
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

test('고속에서 약한 조향으로 드리프트하고 핸들을 먼저 풀어도 가속할 수 있다', () => {
  for (const side of [-1, 1]) {
    const p = carAt(22, 0, 80);
    for (let i = 0; i < 46; i++) p.step(tick, 0, 1, side*.2);
    assert.ok(p.drifting && p.charge >= .36 && side*p.slip > .08);
    const charge = p.charge;
    for (let i = 0; i < 10; i++) p.step(tick, 0, 1, 0);
    assert.equal(p.charge, charge);
    p.step(tick, 1, 0, 0);
    assert.ok(p.driftBoost && !p.drifting);
  }
  const stop = carAt(22, 0, 80);
  for (let i = 0; i < 480; i++) stop.step(tick, 0, 1, .06);
  assert.equal(stop.speed, 0);
  assert.ok(!stop.drifting && !stop.charge && !stop.boost);
});

test('과속으로 첫 코너에 진입해도 조향과 제동으로 감속하며 드리프트를 유지한다', () => {
  const p = carAt(290, 0, 75);
  for (let i = 0; i < 120; i++) {
    p.step(tick, 0, 1, 1);
    assert.ok(p.drifting && !p.grass);
  }
  assert.ok(p.speed < 35 && p.d > 327 && p.charge === 1);
  p.step(tick, 1, 0, 0);
  assert.ok(p.driftBoost > 1);
});

test('코스 밖에서 튕기지 않고 저속으로 주행하다 복귀하며 랩을 인정한다', () => {
  const p = carAt(22, 8.6, 52);
  p.assist = false;
  p.heading = .12;
  p.step(tick, 1, 0, 0);
  assert.ok(p.grass && p.heading > 0 && p.offset > 8.6 && p.speed > 51);
  for (let i = 0; i < 720; i++) p.step(tick, 1, 0, 0);
  assert.ok(p.grass && p.offset > 10 && p.speed > 8 && p.speed < 20);
  for (let i = 0; i < 480 && p.grass; i++) p.step(tick, 1, 0, -1);
  assert.ok(!p.grass && Math.abs(p.offset) < 8.3);
  const outside = carAt(LEN-.1, -13, 30);
  outside.clock = 80;
  outside.step(tick, 1, 0, 0);
  assert.ok(outside.grass && outside.finished && outside.last > 80);
  assert.equal(outside.wasInvalid, false);
});

test('결승선 너머 추돌도 감지하며 앞차에 속도를 전달하고 관통하지 않는다', () => {
  const rear = carAt(LEN-4, 0, 102), front = carAt(1.4, 0, 7);
  front.lap = 2;
  const cars = [rear, front];
  const events = updatePack(cars, tick);
  assert.equal(events.length, 1);
  assert.equal(events[0].a, rear);
  assert.equal(events[0].b, front);
  assert.ok(events[0].intensity > 0 && events[0].intensity <= 1);
  assert.ok(rear.bump && front.bump && rear.speed < front.speed);
  for (let i = 0; i < 60; ++i) {
    for (const p of cars) p.step(tick, 1, 0, 0);
    assert.equal(updatePack(cars, tick).length, 0);
    assert.ok((front.lap-rear.lap)*LEN+front.d-rear.d >= 5);
  }
  assert.ok(!rear.bump && !front.bump);
});

test('옆면 접촉은 양쪽을 밀어내고 지속 접촉, 완주 차량에는 중복 충격을 주지 않는다', () => {
  const a = carAt(100, -1), b = carAt(100, 1);
  a.heading = .16;
  b.heading = -.16;
  const cars = [a, b];
  assert.equal(updatePack(cars, tick).length, 1);
  assert.ok(a.heading < 0 && b.heading > 0 && b.offset-a.offset > 2);
  a.heading = .16;
  b.heading = -.16;
  assert.equal(updatePack(cars, tick).length, 0);
  b.done = true;
  a.heading = .16;
  assert.equal(updatePack(cars, tick).length, 0);
  assert.equal(a.heading, .16);
});

test('선두와의 누적 격차로 추격 가속을 정하고 방해 효과 중에는 보정을 끈다', () => {
  const far = carAt(LEN-82), near = carAt(44), leader = carAt(61), done = carAt(188);
  near.lap = leader.lap = done.lap = 2;
  done.done = true;
  const cars = [far, leader, done, near];
  updatePack(cars, tick);
  assert.ok(far.catchup === 1 && near.catchup > 0 && near.catchup < far.catchup);
  assert.equal(leader.catchup, 0);
  const solo = carAt(far.d);
  for (let i = 0; i < 240; ++i) {
    updatePack(cars, tick);
    for (const p of [solo, far, near, leader]) p.step(tick, 1, 0, 0);
  }
  assert.ok(far.speed > solo.speed+3);
  far.slow = 1;
  updatePack(cars, tick);
  assert.equal(far.catchup, 0);
});

test('9대가 밀집 주행해도 서로 겹치지 않고 추월하며 완주한다', () => {
  const cars = Array.from({length:9}, (_, n) => carAt(-11-8*n, n%2 ? -3.94 : 3.94, 0));
  let contacts = 0;
  const finishers = [];
  for (let i = 0; i < 120*130 && finishers.length < cars.length; i++) {
    contacts += updatePack(cars, tick).length;
    for (const p of cars) {
      if (p.done) continue;
      p.step(tick, 1, 0, 0, true);
      if (p.finished) {
        p.done = true;
        finishers.push(p);
      }
    }
    for (let j = 1; j < cars.length; j++) for (let k = 0; k < j; k++) {
      const a = cars[j], b = cars[k];
      if (!a.done && !b.done && Math.abs(a.offset-b.offset) < 1.6) {
        assert.ok(Math.abs(a.d-b.d) > 4.2);
      }
    }
  }
  assert.ok(contacts > 0 && finishers.length === 9);
  assert.ok(finishers.some((p, i) => p !== cars[i]));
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
  assert.equal(prizes.size, 5);
  for (let gate = 1; gate < gates.length; gate++) {
    const lanes = [-2, -1, 0, 1, 2].map(lane => prize(gate, lane));
    assert.equal(new Set(lanes).size, 5);
    for (const item of lanes) prizes.add(item);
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

test('세 트랙은 다른 길을 따르며 네 가지 카트 모두 도움 주행으로 3바퀴를 완주한다', async () => {
  const { COURSES,coursePoints,miniMap }=await import('../public/kart/routes.mjs');
  const { KARTS,selection }=await import('../public/kart/garage.mjs');
  assert.deepEqual(selection({kart:'random',view:9}), {kart:'vector',view:0});
  const configs = new Set();
  for (const {id} of COURSES) {
    const r=id==='alpine'?road:new Road(coursePoints(id,LEN));
    const project=miniMap(r.p);
    configs.add(JSON.stringify(r.at(LEN/2)));
    for(const p of r.p){
      const [x,y]=project(p);
      assert.ok(x>12 && x<428 && y>12 && y<288);
    }
    const times=[];
    for (const kart of KARTS) {
      const car=new Drive(r,true,kart);
      for(let i=0;i<120*360 && car.lap<=3;i++)car.step(tick,1,0,0,true);
      assert.equal(car.lap,4,id+' / '+kart.id);
      assert.ok(car.last>45 && car.last<110);
      times.push(car.last);
    }
    assert.equal(new Set(times).size,4);
  }
  assert.equal(configs.size,3);
});
