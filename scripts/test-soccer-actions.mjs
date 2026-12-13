// node --test scripts/test-soccer-actions.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { Match, PITCH } from '../public/soccer/sim.mjs';

function advance(m, frames) {
  for (let i = 0; i < frames; i++) m.step(1 / 60);
}

// 실제 6 대 6 경기에서 해당 상황에 관여할 선수만 중앙에 배치한다.
function scenario() {
  const m = new Match({ seed: 12 });
  m.startPlay();
  m.drain();
  m.restrict = -1;
  m.restart = null;
  const [, left, , mid, runner, forward, , , , , , opponent] = m.players;
  for (const p of m.players) {
    p.human = true;
    p.imm = 0;
    p.x = -28 + p.id * 2;
    p.z = 17;
    p.stunT = 8; // 해당 연습에서 제외
  }
  function place(p, x, z, face = 0) { Object.assign(p, { x, z, face, stunT: 0 }); }
  function hold(p) { m.giveBall(p); p.imm = 0; }
  place(forward, 0, 0);
  hold(forward);
  return { m, left, mid, runner, forward, opponent, place, hold };
}

test('짧은 패스부터 40m 땅볼까지 동료가 멈추지 않은 공을 받고 한 번만 성공으로 기록한다', () => {
  for (const distance of [3, 8, 14, 22, 30, 34, 40]) {
    const { m, forward, mid, place, hold } = scenario();
    place(forward, -distance / 2, 0);
    place(mid, distance / 2, 0);
    hold(forward);
    assert.ok(m.act(forward.id, 'pass'));
    assert.equal(m.ball.passTo, mid.id);
    assert.equal(forward.hits.completed, 0);
    let speed;
    for (let i = 0; i < 220 && !m.holder; i++) {
      speed = Math.hypot(m.ball.vx, m.ball.vz);
      m.step(1 / 60);
      assert.equal(m.ball.y, PITCH.R);
    }
    assert.equal(m.holder, mid, distance + 'm');
    assert.ok(speed > 6 && speed < 11);
    assert.equal(m.ball.passTo, -1);
    advance(m, 30);
    assert.equal(forward.hits.passes, 1);
    assert.equal(forward.hits.completed, 1);
    assert.deepEqual(m.drain().filter(e => e.type === 'receive'), [{ type: 'receive', from: forward.id, id: mid.id }]);
  }
});

test('새로 누른 스틱 방향, 열린 길, 가까운 후방 동료 순으로 조준한다', () => {
  const { m, forward, mid, runner, opponent, left, place } = scenario();
  place(mid, 10, 0);
  place(runner, 0, 10);
  place(left, -3, -1);
  const target = () => m.pickPassTarget(forward, m.humanAim(forward));
  assert.equal(target(), mid);
  m.setInput(forward.id, { mx: 0, mz: 1 });
  assert.equal(target(), runner);
  place(opponent, 0, 5);
  place(mid, 8, 10);
  assert.equal(target(), mid);
  place(mid, -17, -3);
  assert.equal(target(), left);
  m.act(forward.id, 'pass');
  assert.equal(m.ball.passTo, left.id);
});

test('동료가 없어도 스틱으로 찬 공은 정상 속도로 나간다', () => {
  const { m, forward } = scenario();
  m.setInput(forward.id, { mx: 0, mz: -1 });
  m.act(forward.id, 'pass');
  assert.equal(m.ball.passTo, -1);
  assert.ok(m.ball.vz < -12);
  assert.equal(m.act(forward.id, 'pass'), false, '연타로 이미 찬 공을 다시 차지 못함');
  assert.equal(forward.hits.passes, 1);
});

test('막 출발한 사람, 이미 뛰는 사람, CPU 모두 달리는 앞쪽에서 패스를 받는다', () => {
  for (const [human, speed] of [[true, 0], [true, 6.3], [false, 6.3]]) {
    const { m, forward, runner, place } = scenario();
    place(runner, 16, -6);
    runner.human = human;
    runner.vz = speed;
    m.setInput(runner.id, { mx: 0, mz: 1 });
    m.act(forward.id, 'pass');
    assert.ok(m.ball.passZ > runner.z + 3);
    for (let i = 0; i < 150 && !m.holder; i++) {
      if (human) m.setInput(runner.id, { mx: 0, mz: 1 });
      m.step(1 / 60);
    }
    assert.equal(m.holder, runner);
    assert.equal(forward.hits.completed, 1);
  }
});

test('킥오프를 미리 누르면 패스가 한 번만 나가며 그 전에는 뺏을 수 없다', () => {
  const m = new Match();
  const kicker = m.players[m.restart.id];
  kicker.human = true;
  advance(m, 40);
  m.act(kicker.id, 'pass');
  assert.equal(m.act(11, 'slide'), false);
  advance(m, 20);
  assert.equal(kicker.hits.passes, 1);
  assert.equal(m.restart, null);
  assert.ok(m.ball.passTo >= 0);
});

test('받기 직전 패스를 누르면 미리 겨눈 방향으로 원터치 패스한다', () => {
  const { m, forward, mid, left, place } = scenario();
  place(mid, 10, 0);
  place(left, 10, 10);
  m.act(forward.id, 'pass');
  advance(m, 29);
  assert.ok(!m.holder && m.ball.x < 8);
  m.setInput(mid.id, { mx: 0, mz: 1 });
  m.act(mid.id, 'pass');
  m.setInput(mid.id, { mx: 0, mz: 0 });
  advance(m, 26);
  assert.equal(m.ball.passTo, left.id);
  assert.equal(forward.hits.completed, 1);
  advance(m, 80);
  assert.equal(m.holder, left);
  assert.equal(mid.hits.completed, 1);
});

test('상대가 패스 경로에 들어오면 가로채고 성공 기록은 남지 않는다', () => {
  const { m, forward, mid, opponent, place } = scenario();
  place(mid, 15, 0);
  m.act(forward.id, 'pass');
  advance(m, 8);
  place(opponent, 7, 0);
  advance(m, 45);
  assert.equal(m.holder, opponent);
  assert.equal(forward.hits.completed, 0);
  assert.equal(m.ball.passTo, -1);
  assert.equal(m.drain().some(e => e.type === 'receive'), false);
});

test('서서 태클은 가까이 있는 공 쪽으로 발을 뻗고, 연타해도 탈취는 한 번이다', () => {
  const { m, forward, opponent, place } = scenario();
  place(opponent, 0.58, -1.3);
  assert.equal(m.act(forward.id, 'tackle'), false);
  assert.ok(m.act(opponent.id, 'tackle'));
  assert.equal(m.holder, opponent);
  assert.equal(opponent.tackle, 0.3);
  assert.ok(forward.stunT > 0);
  for (let i = 0; i < 25; i++) {
    assert.equal(m.act(opponent.id, i % 2 ? 'slide' : 'tackle'), false);
    m.step(1 / 60);
  }
  assert.equal(opponent.hits.tackles, 1);
  assert.equal(opponent.tackle, 0);
  assert.ok(opponent.tackleCd > 0);
  assert.deepEqual(m.drain().map(e => [e.type, e.kind]), [['challenge', 'tackle'], ['tackle', 'tackle']]);
});

test('슬라이딩은 떨어진 공으로 미끄러져 가서 닿을 때 뺏는다', () => {
  const { m, forward, opponent, place } = scenario();
  place(opponent, 4.5, 0.5);
  m.setInput(opponent.id, { mx: -1, mz: 0 });
  assert.ok(m.act(opponent.id, 'slide'));
  assert.equal(opponent.slide, 0.58);
  assert.equal(m.holder, forward);
  advance(m, 5);
  assert.equal(m.holder, forward);
  assert.ok(opponent.x < 4);
  advance(m, 24);
  assert.equal(m.holder, opponent);
  assert.ok(opponent.x < 2.2);
  assert.equal(opponent.hits.tackles, 1);
  assert.ok(m.drain().some(e => e.kind === 'slide' && e.type === 'tackle'));
});

test('공을 받은 직후 보호 시간에 뻗은 발은 실패하며 그 뒤 연타도 막힌다', () => {
  const { m, forward, opponent, place } = scenario();
  place(opponent, 1.8, 0);
  m.giveBall(forward);
  assert.equal(m.act(opponent.id, 'tackle'), true);
  advance(m, 28);
  assert.equal(m.holder, forward);
  assert.equal(m.act(opponent.id, 'tackle'), false);
  advance(m, 28);
  assert.equal(m.act(opponent.id, 'tackle'), true);
  assert.equal(m.holder, opponent);
});

test('반대쪽으로 슬라이딩하면 빗나가고, 두 동작 모두 회복 시간이 필요하다', () => {
  const { m, forward, opponent, place } = scenario();
  place(opponent, 1.55, 0);
  m.setInput(opponent.id, { mx: 1, mz: 0 });
  assert.ok(m.act(opponent.id, 'slide'));
  for (let i = 0; i < 48; i++) {
    assert.equal(m.act(opponent.id, 'tackle'), false);
    assert.equal(m.act(opponent.id, 'slide'), false);
    m.step(1 / 60);
  }
  assert.equal(m.holder, forward);
  assert.ok(opponent.x > 4.3 && opponent.x < 4.9);
  assert.equal(opponent.hits.tackles, 0);
  advance(m, 16);
  assert.equal(opponent.tackleCd, 0);
  assert.ok(opponent.slideCd > 0);
  advance(m, 50);
  assert.equal(opponent.slideCd, 0);
});

test('대시는 달리기보다 서서히 빨라지고 해제 시 부드럽게 감속한다', () => {
  const { m, mid, place } = scenario();
  place(mid, -10, -5);
  function run(sprint) { m.setInput(mid.id, { mx: 1, mz: 0, sprint }); m.step(1 / 60); return mid.vx; }
  assert.ok(run(false) < 0.4);
  for (let i = 0; i < 30; i++) run(false);
  const normal = mid.vx;
  assert.ok(run(true) < normal + 0.1);
  for (let i = 0; i < 30; i++) run(true);
  const top = mid.vx;
  assert.ok(top > normal * 1.1 && top < normal * 1.2);
  assert.ok(run(false) > top - 0.1);
  for (let i = 0; i < 25; i++) run(false);
  assert.equal(mid.vx, normal);
});

test('모의 경기에서 공격수가 패스한 횟수와 실제 연결 이벤트 수가 일치한다', t => {
  let attempts = 0, completed = 0, receives = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const m = new Match({ seed, halfSec: 60 });
    const p = m.players.find(q => q.team === 0 && q.role === 'FW');
    p.human = true;
    for (let tick = 0; tick < 16000 && m.phase !== 'fulltime'; tick++) {
      const owns = m.holder === p;
      const dx = owns ? m.dir[p.team] : m.ball.x - p.x, dz = owns ? 0 : m.ball.z - p.z;
      const d = Math.hypot(dx, dz) || 1;
      m.setInput(p.id, { mx: dx / d, mz: dz / d, sprint: !owns });
      if (owns && p.holdT > 0.3) m.act(p.id, 'pass');
      m.step(1 / 60);
      for (const e of m.drain()) if (e.type === 'receive' && e.from === p.id) receives++;
    }
    assert.equal(m.phase, 'fulltime');
    attempts += p.hits.passes;
    completed += p.hits.completed;
  }
  t.diagnostic('8경기 공격수 패스 ' + completed + '/' + attempts + ' 성공');
  assert.equal(completed, receives);
  assert.ok(attempts >= 60 && completed >= attempts * 0.7 && completed < attempts);
});
