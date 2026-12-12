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
