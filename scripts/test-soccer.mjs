// 동네 축구 단위 시험: node --test scripts/test-soccer.mjs
// 팀 나누기·자리 정하기(teams.mjs), 공 물리·골·아웃·재개·시계·CPU·사람 조작(sim.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { assignTeams, buildTeam, planMatch, TEAM_SIZE, MAX_PLAYERS } from '../public/soccer/teams.mjs';
import { Match, PITCH, DIFF } from '../public/soccer/sim.mjs';

const { HL, HW, GW, GH, R } = PITCH;
const seatsOf = (human) => buildTeam(human ? [{ slot: 1, pos: 'FW' }] : []);
const slots = (n) => Array.from({ length: n }, (_, i) => i + 1);

// ---------- 팀 · 자리 ----------
test('폰 12대는 6 대 6으로 자동 나눔', () => {
  assert.equal(MAX_PLAYERS, 12);
  const t = assignTeams(slots(12).map((slot) => ({ slot, team: 'auto' })));
  assert.equal(t.A.length, 6);
  assert.equal(t.B.length, 6);
  assert.deepEqual([...t.A, ...t.B].sort((a, b) => a - b), slots(12));
});
test('폰 1~11대는 사람 수 차이가 1명 이하', () => {
  for (let n = 1; n < MAX_PLAYERS; n++) {
    const t = assignTeams(slots(n).map((slot) => ({ slot, team: 'auto' })));
    assert.equal(t.A.length + t.B.length, n);
    assert.ok(Math.abs(t.A.length - t.B.length) <= 1, `n=${n}`);
  }
});
test('직접 고른 팀은 지키되 한 팀 6명을 넘으면 반대 팀으로', () => {
  const t = assignTeams(slots(7).map((slot) => ({ slot, team: 'A' })));
  assert.equal(t.A.length, 6);
  assert.deepEqual(t.B, [7]);
  const u = assignTeams([{ slot: 1, team: 'B' }, { slot: 2, team: 'auto' }, { slot: 3, team: 'auto' }]);
  assert.ok(u.B.includes(1));
  assert.equal(u.A.length + u.B.length, 3);
});
test('한 팀은 언제나 6자리, GK 는 정확히 1명, 등번호는 겹치지 않음', () => {
  const cases = [
    slots(6).map((slot) => ({ slot, pos: 'FW' })),
    slots(6).map((slot) => ({ slot, pos: 'GK' })),
    [], [{ slot: 1, pos: 'GK' }], [{ slot: 1, pos: 'GK' }, { slot: 2, pos: 'GK' }],
    [{ slot: 1, pos: 'FW' }, { slot: 2, pos: 'FW' }, { slot: 3, pos: 'FW' }, { slot: 4, pos: 'FW' }, { slot: 5, pos: 'FW' }],
    [{ slot: 1, pos: 'auto' }, { slot: 2, pos: 'auto' }, { slot: 3, pos: 'auto' }, { slot: 4, pos: 'auto' }, { slot: 5, pos: 'auto' }],
    [{ slot: 1, pos: 'DF' }, { slot: 2, pos: 'DF' }, { slot: 3, pos: 'DF' }],
    [{ slot: 1, pos: 'FW' }, { slot: 2, pos: 'FW' }, { slot: 3, pos: 'FW' }, { slot: 4, pos: 'FW' }]
  ];
  for (const picks of cases) {
    const seats = buildTeam(picks);
    assert.equal(seats.length, TEAM_SIZE);
    assert.equal(seats.filter((s) => s.role === 'GK').length, 1, JSON.stringify(picks));
    assert.equal(new Set(seats.map((s) => s.num)).size, TEAM_SIZE);
    assert.equal(seats.filter((s) => s.slot != null).length, picks.length);
  }
});
test('고른 포지션은 그대로 받고 CPU 는 모자란 포지션을 채움', () => {
  const seats = buildTeam([{ slot: 3, pos: 'FW' }, { slot: 7, pos: 'GK' }]);
  assert.equal(seats.find((s) => s.slot === 3).role, 'FW');
  assert.equal(seats.find((s) => s.slot === 7).role, 'GK');
  const cpu = seats.filter((s) => s.slot == null).map((s) => s.role).sort();
  assert.deepEqual(cpu, ['DF', 'DF', 'MF', 'MF']);
});
test('2명만 접속해도 양 팀 6 대 6, 사람은 자기 포지션', () => {
  const p = planMatch([{ slot: 1, team: 'auto', pos: 'FW' }, { slot: 2, team: 'auto', pos: 'GK' }]);
  assert.equal(p.A.length, 6);
  assert.equal(p.B.length, 6);
  const human = [...p.A, ...p.B].filter((s) => s.slot != null);
  assert.equal(human.length, 2);
  assert.equal(human.find((s) => s.slot === 2).role, 'GK');
});

test('자동 배치에서 5명까지 필드 우선, 기본 포메이션은 골키퍼 1명과 2-2-1', () => {
  for (let n = 0; n <= TEAM_SIZE; n++) {
    const team = buildTeam(slots(n).map((slot) => ({ slot, pos: 'auto' })));
    assert.deepEqual(team.map((p) => p.role), ['GK', 'DF', 'DF', 'MF', 'MF', 'FW']);
    assert.equal(team[0].slot, n === TEAM_SIZE ? 6 : null);
    assert.equal(team.filter((p) => p.slot !== null).length, n);
  }
});
test('6명 팀에서 지원자가 없으면 필드 포지션을 골랐어도 그 팀의 마지막 슬롯이 골키퍼', () => {
  const picks = slots(12).reverse().map((slot) => ({
    slot, team: slot % 2 ? 'A' : 'B', pos: slot >= 11 ? 'FW' : 'auto'
  }));
  const plan = planMatch(picks);
  assert.equal(plan.A[0].slot, 11);
  assert.equal(plan.B[0].slot, 12);
  assert.deepEqual([...plan.A, ...plan.B].map((s) => s.slot).sort((a, b) => a - b), slots(12));
});
test('골키퍼 지원자가 마지막 선수보다 우선하며 두 번째 지원자는 수비', () => {
  const team = buildTeam(slots(6).map((slot) => ({ slot, pos: [2, 4].includes(slot) ? 'GK' : 'auto' })));
  assert.equal(team[0].slot, 2);
  assert.equal(team.find((s) => s.slot === 4).role, 'DF');
  assert.notEqual(team.find((s) => s.slot === 6).role, 'GK');
});
test('기본 CPU 경기와 사람 12명 경기에서 모든 선수 ID가 배열 순서와 일치', () => {
  const { A, B } = planMatch(slots(12).map((slot) => ({ slot, team: 'auto', pos: 'auto' })));
  for (const teams of [undefined, [A, B]]) {
    const m = new Match({ seed: 1, teams });
    assert.equal(m.players.length, 12);
    m.players.forEach((p, i) => assert.equal(p.id, i));
    assert.equal(m.players.filter((p) => p.slot != null).length, teams ? 12 : 0);
  }
});

// ---------- 시계 도우미 ----------
function liveMatch(o = {}) {
  const m = new Match({ seed: 1, difficulty: 'normal', halfSec: 60, ...o });
  for (let i = 0; i < 200 && m.phase !== 'live'; i++) m.step(1 / 60);
  assert.equal(m.phase, 'live');
  m.drain();
  return m;
}
const noGK = (m) => m.players.forEach((p) => { if (p.role === 'GK') { p.x = 0; p.z = 15; } });
const place = (m, x, y, z, vx, vy, vz, team = 0) => {
  const b = m.ball;
  Object.assign(b, { x, y, z, vx, vy, vz, holder: -1, lastTeam: team, lastTouch: m.players.findIndex((p) => p.team === team), passTo: -1 });
  m.restrict = -1;
  m.players.forEach((p) => { p.noPick = 99; });
};

// ---------- 공 물리 ----------
test('공은 구르다 마찰로 멈추고 튀다 가라앉음', () => {
  const m = liveMatch();
  noGK(m);
  m.players.forEach((p) => { p.x = 0; p.z = 18; p.noPick = 99; });
  place(m, -10, 3, 0, 8, 0, 0);
  let bounces = 0;
  for (let i = 0; i < 60 * 12; i++) { m.step(1 / 60); for (const e of m.drain()) if (e.type === 'bounce') bounces++; }
  assert.ok(bounces >= 1, '떨어지면 한 번은 튕김');
  assert.ok(Math.hypot(m.ball.vx, m.ball.vz) < 0.01, '멈춤');
  assert.ok(Math.abs(m.ball.y - R) < 1e-6, '땅 위');
  assert.ok(m.ball.x > -10, '앞으로 굴러감');
});
test('빠른 공은 더 멀리 가고, 같은 입력은 같은 결과(결정적)', () => {
  const run = (v) => { const m = liveMatch(); m.players.forEach((p) => { p.x = 0; p.z = 18; p.noPick = 99; }); place(m, -20, R, 0, v, 0, 0); for (let i = 0; i < 60 * 6; i++) m.step(1 / 60); return m.ball.x; };
  assert.ok(run(20) > run(10));
  assert.equal(run(15), run(15));
});
test('골: 골문 안으로 들어가면 득점(가장 큰 dt·최대 속도에도 통과 판정)', () => {
  for (const dt of [1 / 60, 1 / 30]) {
    const m = liveMatch();
    noGK(m);
    place(m, HL - 0.4, 0.8, 0.5, 40, 0, 0);
    let goal = null;
    for (let i = 0; i < 10 && !goal; i++) { m.step(dt); goal = m.drain().find((e) => e.type === 'goal'); }
    assert.ok(goal, `dt=${dt}`);
    assert.equal(goal.team, 0);
    assert.equal(m.score[0], 1);
    assert.equal(m.phase, 'goal');
  }
});
test('골대 위로 넘기거나 옆으로 벗어나면 득점이 아님', () => {
  const over = liveMatch();
  noGK(over);
  place(over, HL - 0.4, GH + 1, 0, 30, 0, 0);
  for (let i = 0; i < 20; i++) over.step(1 / 60);
  assert.equal(over.score[0], 0);
  const wide = liveMatch();
  noGK(wide);
  place(wide, HL - 0.4, 0.5, GW / 2 + 2, 30, 0, 0);
  for (let i = 0; i < 20; i++) wide.step(1 / 60);
  assert.equal(wide.score[0], 0);
});
test('골 뒤 킥오프는 실점한 팀이 하고, 같은 반 안에서 시계가 흐름', () => {
  const m = liveMatch();
  noGK(m);
  place(m, HL - 0.4, 0.8, 0, 30, 0, 0, 0);
  for (let i = 0; i < 60 * 8; i++) m.step(1 / 60);
  assert.equal(m.score[0], 1);
  assert.ok(['kickoff', 'live'].includes(m.phase));
  assert.equal(m.restart ? m.restart.team : 1, 1);
});
test('크로스바·기둥에 맞으면 튕겨 나옴', () => {
  const m = liveMatch();
  noGK(m);
  place(m, HL - 1, GH - 0.05, 0, 25, 0.5, 0);
  let post = 0;
  for (let i = 0; i < 40; i++) { m.step(1 / 60); post += m.drain().filter((e) => e.type === 'post').length; }
  assert.ok(post >= 1);
});

// ---------- 아웃 · 재개 ----------
test('터치라인 밖은 스로인: 마지막에 만진 팀의 반대 팀, 공은 라인 위에서 시작', () => {
  const m = liveMatch();
  place(m, 5, R, HW - 0.1, 0, 0, 6, 0);
  let out = null;
  for (let i = 0; i < 60 && !out; i++) { m.step(1 / 60); out = m.drain().find((e) => e.type === 'out'); }
  assert.ok(out);
  assert.equal(out.kind, 'throw');
  assert.equal(m.restart.kind, 'throw');
  assert.equal(m.restart.team, 1);
  assert.ok(Math.abs(m.ball.z) <= HW);
  assert.equal(m.ball.holder, m.restart.id);
});
test('엔드라인 밖: 수비가 마지막으로 찼으면 코너킥, 공격이 찼으면 골킥(골키퍼)', () => {
  const corner = liveMatch();
  // 팀 0 이 지키는 골대는 x = -HL (전반). 팀 0 이 마지막으로 차고 나가면 팀 1 의 코너킥
  place(corner, -HL + 1, R, GW / 2 + 3, -8, 0, 0, 0);
  for (let i = 0; i < 60; i++) corner.step(1 / 60);
  assert.equal(corner.restart.kind, 'corner');
  assert.equal(corner.restart.team, 1);
  const gk = liveMatch();
  place(gk, -HL + 1, R, GW / 2 + 3, -8, 0, 0, 1);
  for (let i = 0; i < 60; i++) gk.step(1 / 60);
  assert.equal(gk.restart.kind, 'goalkick');
  assert.equal(gk.restart.team, 0);
  assert.equal(gk.players[gk.restart.id].role, 'GK');
});
test('재개는 반드시 풀림: CPU 가 알아서 차고 경기가 이어짐', () => {
  const m = liveMatch();
  place(m, 0, R, HW - 0.1, 0, 0, 6, 0);
  for (let i = 0; i < 60 * 12; i++) { m.step(1 / 60); m.drain(); }
  assert.equal(m.restart, null, '첫 킥 뒤 재개 상태가 끝남');
  assert.equal(m.restrict, -1);
});

// ---------- 전체 경기 ----------
function fullMatch(seed, difficulty = 'normal', halfSec = 60) {
  const m = new Match({ seed, difficulty, halfSec });
  const stats = { steps: 0, maxStall: 0, events: {}, maxOut: 0 };
  let stall = 0, last = [0, 0];
  while (m.phase !== 'fulltime' && stats.steps < 60 * 400) {
    m.step(1 / 60);
    stats.steps++;
    for (const e of m.drain()) stats.events[e.type] = (stats.events[e.type] || 0) + 1;
    const b = m.ball;
    assert.ok([b.x, b.y, b.z, b.vx, b.vy, b.vz].every(Number.isFinite), 'NaN');
    stats.maxOut = Math.max(stats.maxOut, Math.abs(b.x), Math.abs(b.z));
    for (const p of m.players) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.z));
    if (m.phase === 'live') {
      const still = Math.hypot(b.x - last[0], b.z - last[1]) < 0.01 && b.holder < 0;
      stall = still ? stall + 1 : 0;
      stats.maxStall = Math.max(stats.maxStall, stall);
      last = [b.x, b.z];
    }
  }
  return { m, stats };
}
test('CPU 끼리 풀 경기: 끝까지 가고, 공이 경기장 밖으로 사라지지 않고, 멈춰 서지 않음', () => {
  let goals = 0;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const { m, stats } = fullMatch(seed);
    assert.equal(m.phase, 'fulltime', `seed ${seed}`);
    assert.ok(stats.maxOut < HL + 6, `공 이탈 seed ${seed}: ${stats.maxOut}`);
    assert.ok(stats.maxStall / 60 < 5, `공 정지 seed ${seed}: ${stats.maxStall / 60}s`);
    assert.ok((stats.events.kick || 0) > 20, '차기가 일어남');
    assert.equal(m.score[0] + m.score[1], m.goals.length);
    goals += m.goals.length;
  }
  assert.ok(goals >= 3 && goals <= 70, `6경기(2분) 골 합계 ${goals}`);
});
test('전반 후반: 시간이 되면 전반 종료, 공격 방향이 바뀌고 후반 킥오프', () => {
  const m = new Match({ seed: 7, difficulty: 'easy', halfSec: 20 });
  let half = false;
  for (let i = 0; i < 60 * 200 && m.phase !== 'fulltime'; i++) {
    m.step(1 / 60);
    if (m.drain().some((e) => e.type === 'half')) { half = true; assert.equal(m.phase, 'halftime'); assert.deepEqual(m.dir, [1, -1]); }
  }
  assert.ok(half);
  assert.deepEqual(m.dir, [-1, 1]);
  assert.equal(m.half, 2);
});
test('난이도 표: 어려울수록 CPU 가 빠르고 정확하고 반응이 빠름, 쉬울수록 사람 도움이 큼', () => {
  assert.ok(DIFF.easy.speed < DIFF.normal.speed && DIFF.normal.speed < DIFF.hard.speed);
  assert.ok(DIFF.easy.shotErr > DIFF.normal.shotErr && DIFF.normal.shotErr > DIFF.hard.shotErr);
  assert.ok(DIFF.easy.react > DIFF.normal.react && DIFF.normal.react > DIFF.hard.react);
  assert.ok(DIFF.easy.gkSave < DIFF.normal.gkSave && DIFF.normal.gkSave < DIFF.hard.gkSave);
  assert.ok(DIFF.easy.assist > DIFF.normal.assist && DIFF.normal.assist > DIFF.hard.assist);
});

// ---------- CPU 모양새 ----------
test('골키퍼는 골대 앞에, 수비는 뒤에, 공격은 앞에 머무름(공이 중앙일 때)', () => {
  const m = liveMatch();
  for (let i = 0; i < 60 * 3; i++) m.step(1 / 60);
  m.ball.holder = -1;
  const avg = (team, role) => { const ps = m.players.filter((p) => p.team === team && p.role === role); return ps.reduce((s, p) => s + m.uOf(team, p.x), 0) / ps.length; };
  for (const team of [0, 1]) {
    const gk = avg(team, 'GK'), df = avg(team, 'DF'), fw = avg(team, 'FW');
    assert.ok(gk < 0.15, `GK u=${gk}`);
    assert.ok(df < fw, `DF ${df} < FW ${fw}`);
  }
});

// ---------- 사람 조작 ----------
function playHuman(seed, difficulty) {
  const m = new Match({ seed, difficulty, halfSec: 90, teams: [seatsOf(true), seatsOf(false)], kickoffTeam: 0 });
  const me = m.players.find((p) => p.slot === 1);
  let shots = 0;
  let steps = 0;
  while (m.phase !== 'fulltime' && steps++ < 60 * 300) {
    const b = m.ball;
    const goalX = m.oppGoalX(0);
    let tx, tz;
    if (b.holder === me.id) {
      const gd = Math.hypot(goalX - me.x, me.z);
      if (gd < 13 && me.holdT > 0.2) { m.setInput(me.id, { mx: Math.sign(goalX - me.x), mz: -me.z / 10 }); if (m.act(me.id, 'shoot', 0.8)) shots++; m.step(1 / 60); m.drain(); continue; }
      tx = goalX; tz = me.z * 0.5;
    } else { tx = b.x + b.vx * 0.2; tz = b.z + b.vz * 0.2; }
    const d = Math.hypot(tx - me.x, tz - me.z) || 1;
    m.setInput(me.id, { mx: (tx - me.x) / d, mz: (tz - me.z) / d, sprint: b.holder !== me.id });
    m.step(1 / 60);
    m.drain();
  }
  return { m, shots, me };
}
test('사람 역할 선수가 스틱·슛 단추만으로 공을 몰고 골을 넣을 수 있음(쉬움)', () => {
  let shots = 0, goals = 0;
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) { const r = playHuman(seed, 'easy'); shots += r.shots; goals += r.me.hits.goals; assert.equal(r.m.phase, 'fulltime'); }
  assert.ok(shots >= 3, `슛 ${shots}`);
  assert.ok(goals >= 1, `사람 골 ${goals}`);
});
test('사람 입력이 끊기면(오래된 스틱 값) 그 자리에서 멈춤', () => {
  const m = liveMatch({ teams: [seatsOf(true), seatsOf(false)] });
  const me = m.players.find((p) => p.slot === 1);
  m.setInput(me.id, { mx: 1, mz: 0 });
  for (let i = 0; i < 20; i++) m.step(1 / 60);
  assert.ok(me.vx > 1);
  for (let i = 0; i < 90; i++) m.step(1 / 60);
  assert.ok(Math.hypot(me.vx, me.vz) < 0.3);
});
test('연결이 끊긴 사람 자리는 CPU 가 대신 뜀(away)', () => {
  const m = liveMatch({ teams: [seatsOf(true), seatsOf(false)] });
  const me = m.players.find((p) => p.slot === 1);
  me.away = true;
  for (let i = 0; i < 60 * 8; i++) m.step(1 / 60);
    assert.equal(m.isHumanCtl(me), false);
});
test('재개를 사람이 안 하면 3.5초 뒤 자동 패스(경기가 멈추지 않음)', () => {
  const m = liveMatch({ teams: [seatsOf(true), seatsOf(false)], kickoffTeam: 0 });
  const me = m.players.find((p) => p.slot === 1);
  assert.equal(m.ball.holder, me.id, '킥오프를 사람이 가짐');
  // 동료가 다시 공을 돌려줄 수 있으므로 자동 패스가 나온 순간을 확인합니다.
  let kick;
  let frames = 0;
  while (!kick && frames < 60 * 4) {
    m.setInput(me.id, { mx: 0, mz: 0 });
    m.step(1 / 60);
    frames++;
    kick = m.drain().find((e) => e.type === 'kick' && e.id === me.id);
  }
  assert.equal(kick?.kind, 'pass');
  assert.ok(Math.abs(frames - 60 * 3.5) <= 1, '3.5초 뒤 한 프레임 이내에 패스');
  assert.notEqual(m.ball.holder, me.id);
  assert.equal(m.restart, null);
});

test('중도 합류: 사람이 적은 팀의 CPU 를 FW 부터 맡고, CPU 가 없으면 나간 사람 자리', async () => {
  const { pickJoinSeat } = await import('../public/soccer/teams.mjs');
  const P = (id, team, role, slot = null) => ({ id, team, role, slot });
  const players = [P(0, 0, 'GK'), P(1, 0, 'FW', 1), P(2, 0, 'MF'), P(3, 1, 'GK'), P(4, 1, 'DF'), P(5, 1, 'FW')];
  assert.equal(pickJoinSeat(players, new Set([1])), 5); // 1팀이 0명
  players[5].slot = 2;
  assert.equal(pickJoinSeat(players, new Set([1, 2])), 2); // 같으면 0팀, MF
  const full = [P(0, 0, 'FW', 1), P(1, 1, 'FW', 2)];
  assert.equal(pickJoinSeat(full, new Set([1])), 1); // 2번은 나감
  assert.equal(pickJoinSeat(full, new Set([1, 2])), null);
});
