// 산 넘어 산: 동작 판정(사람 같은 가짜 동작의 통과·오인 비율)과 진행 규칙.
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, judge, recognise } from '../public/chain/recognize.mjs';
import { MOVES } from '../public/chain/shapes.mjs';
import * as L from '../public/chain/logic.mjs';
import { capture, rng } from './test-chain-synth.mjs';

test('맞는 동작은 거의 통과하고 틀린 동작은 거의 막혀요(작은 표본 지키미)', () => {
  const r = rng(77), N = 16;
  const wrong = new Map();
  for (const id of MOVES) {
    let ok = 0;
    for (let i = 0; i < N; i++) {
      const res = analyze(capture(id, r));
      for (const want of MOVES) {
        const j = judge(res, want, 'normal');
        if (want === id) ok += j.ok ? 1 : 0;
        else if (j.ok) wrong.set(`${id}>${want}`, (wrong.get(`${id}>${want}`) || 0) + 1);
      }
    }
    assert.ok(ok / N >= 0.87, `${id} 통과 ${ok}/${N}`);
  }
  const total = [...wrong.values()].reduce((a, b) => a + b, 0);
  assert.ok(total / (MOVES.length * (MOVES.length - 1) * N) < 0.02);
  for (const [k, v] of wrong) assert.ok(v / N <= 0.2, `${k} ${v}/${N}`);
});
test('비스듬히 들거나, 시작 자리로 옮기고 손을 되돌려도 대부분 알아봐요', () => {
  const r = rng(41), N = 8;
  let ok = 0;
  for (const id of MOVES) for (let i = 0; i < N; i++) ok += judge(analyze(capture(id, r, { move: 1, posture: 1 })), id).ok ? 1 : 0;
  assert.ok(ok / (MOVES.length * N) > 0.9, `${ok}/${MOVES.length * N}`);
});
test('가만히 있거나 마구 흔들면 통과하지 않아요', () => {
  const r = rng(5);
  let pass = 0, n = 0;
  for (const id of ['still', 'scribble']) for (let i = 0; i < 12; i++) {
    const res = analyze(capture(id, r));
    for (const want of MOVES) { n++; if (judge(res, want).ok) pass++; }
  }
  assert.ok(pass / n < 0.03, `${pass}/${n}`);
});
test('새 동작은 한 동작을 알아봐요', () => {
  const r = rng(9);
  let ok = 0;
  for (const id of MOVES) for (let i = 0; i < 4; i++) ok += recognise(analyze(capture(id, r))).id === id ? 1 : 0;
  assert.ok(ok / (MOVES.length * 4) > 0.9, `${ok}`);
});


// 모두 맞히거나 정해진 사람만 틀리게 해서 판을 끝까지 돌립니다
function play(mode, n, okOf = () => true, max = 600, seed = 3, hook, difficulty = 'normal') {
  const r = rng(seed);
  const m = L.createMatch({ mode, difficulty, slots: Array.from({ length: n }, (_, i) => i + 1), rand: r });
  const led = new Map(), last = new Map();
  let t = 0, worst = 0, previewed = -1, failed = true;
  for (let k = 0; k < max && !m.over; k++) {
    if (hook) hook(m, k);
    const st = L.nextStep(m);
    if (!st) break;
    const res = new Map();
    for (const s of [...m.players.keys()]) res.set(s, { ok: okOf(s, st, r), score: 80, id: st.kind === 'add' ? st.offers[0] : st.motion });
    // 큰 화면(game.js)과 같은 순서로 시간을 셉니다
    const T = L.timing(m.players.size), len = m.chains[st.team].length;
    let pre = 0, readied = false;
    if (difficulty === 'normal' && st.lapStart && len && previewed !== st.lap) { previewed = st.lap; pre += len * L.previewItem(m.players.size, len) + T.previewTail; readied = true; }
    if (readied || st.seq === 1 || failed || (st.lapStart && T.readyAtLap)) pre += L.readyMs(m.players.size, L.beatMs(m, st));
    if (st.kind === 'add') pre += T.pick;
    for (const s of st.leads) {
      if (st.newCrew && last.has(s)) worst = Math.max(worst, t - last.get(s));
      led.set(s, (led.get(s) || 0) + 1);
    }
    const out = L.resolve(m, st, res);
    failed = !out.pass && !out.added;
    const win = L.beatMs(m, st);
    t += (pre + (out.added || failed ? win + 350 + (out.added ? T.added : T.fail) : Math.max(win + 450 + T.ok, L.pulseMs(win) * 8))) / 1000;
    for (const s of st.leads) last.set(s, t);
  }
  return { m, led, worst };
}
test('혼자서: 줄이 자라고, 틀리면 처음부터, 하트가 다 떨어지면 끝', () => {
  const a = play('survival', 1, () => true);
  assert.equal(a.m.over.why, 'summit');
  assert.equal(a.m.chains[0].length, L.CAP.survival);
  const b = play('survival', 1, (s, st) => st.kind === 'add' || st.len < 2);
  assert.equal(b.m.over.why, 'allout');
});
test('여럿: 마지막 한 명이 남으면 끝', () => {
  const a = play('survival', 3, (s) => s === 2);
  assert.deepEqual(a.m.over, { why: 'last', winner: 2 });
});
test('20명: 모두 앞에 서 보고, 기다림이 길지 않아요', () => {
  const a = play('together', 20, () => true, 300);
  assert.equal(a.led.size, 20);
  assert.ok(a.worst <= L.WAIT_LIMIT, `together ${a.worst}`);
  const b = play('team', 8, () => true, 200);
  assert.equal(b.led.size, 8);
  assert.ok(b.worst <= 40, `team ${b.worst}`);
});
test('사이 시간까지 세도 내 차례가 40초 안에 돌아와요(1~20명)', () => {
  const worst = {};
  for (const d of ['easy', 'normal', 'hard']) for (let n = 2; n <= 20; n++) {
    const a = play('together', n, () => true, 600, 3, undefined, d);
    worst[`${d} ${n}`] = Math.round(a.worst);
  }
  if (process.env.WAITS) console.log(JSON.stringify(worst));
  for (const n of [4, 8, 13, 20]) worst[`team ${n}`] = Math.round(play('team', n).worst);
  if (process.env.WAITS) console.log('team', JSON.stringify(Object.entries(worst).filter(([k]) => k.startsWith('team'))));
  const over = Object.entries(worst).filter(([, v]) => v > L.WAIT_LIMIT);
  assert.deepEqual(over, []);
});
test('사람이 많다고 쉬워지지 않아요: 조에서 넉넉히 맞혀야 넘어가고, 혼자일 때보다 오래 버티지 못해요', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(L.needOf), [1, 2, 3, 3, 4]);
  const m = L.createMatch({ mode: 'together', slots: Array.from({ length: 20 }, (_, i) => i + 1) });
  m.chains[0].push('circle');
  const st = L.nextStep(m), hearts = m.hearts;
  const out = L.resolve(m, st, Object.fromEntries(st.leads.map((s, i) => [s, { ok: i < 3, score: 80 }])));
  assert.equal(out.pass, false);
  assert.equal(m.hearts, hearts - 1);
  const avg = (n) => { let t = 0; for (let k = 1; k <= 30; k++) t += play('together', n, (s, q, r) => q.kind === 'add' || r() < 0.88, 400, k).m.best[0]; return t / 30; };
  const solo = avg(1);
  for (const n of [5, 8, 12, 20]) { const a = avg(n); assert.ok(a < solo * 1.35, `${n}명 ${a} / 혼자 ${solo}`); assert.ok(a > 3, `${n}명 ${a}`); }
});
test('다음 조 미리 보기는 진행을 바꾸지 않고 실제 다음 조와 같아요', () => {
  for (const mode of ['together', 'team']) {
    const m = L.createMatch({ mode, slots: [1, 2, 3, 4, 5, 6, 7, 8, 9] });
    let said = null;
    for (let k = 0; k < 40 && !m.over; k++) {
      const before = m.crew.join();
      const st = L.nextStep(m);
      if (said && st.leads.join() !== before) assert.equal(st.leads.join(), said);
      said = L.peekCrew(m).join();
      L.resolve(m, st, Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((s) => [s, { ok: true, score: 80, id: st.kind === 'add' ? st.offers[0] : null }])));
    }
  }
});
test('서바이벌 막판: 하트가 하나로 줄고, 먼저 떨어진 사람이 아래 순위예요', () => {
  const m = L.createMatch({ slots: [1, 2, 3], difficulty: 'easy' });
  assert.ok(L.suddenDeath(m));
  assert.ok([...m.players.values()].every((p) => p.hearts === 1));
  assert.equal(L.suddenDeath(m), false);
  m.chains[0].push('circle');
  for (let k = 0; k < 2; k++) { const st = L.nextStep(m); L.resolve(m, st, {}); }
  assert.deepEqual(L.ranking(m).map((p) => p.slot), [3, 2, 1]);
});
test('편 대결: 긴 줄을 만든 편이 이겨요', () => {
  const a = play('team', 4, (s, st, r) => (st.team === 0 ? true : r() < 0.4), 600);
  assert.equal(a.m.over.team, 0);
});
test('들어오면 줄 끝에, 나가면 벌 없이 넘어가요', () => {
  const a = play('survival', 3, () => true, 40, 3, (m, k) => {
    if (k === 5) L.addPlayer(m, 9);
    if (k === 9) L.removePlayer(m, 2);
  });
  assert.ok(a.led.get(9) > 0);
  assert.equal(a.m.players.get(1).hearts, 2);
  const m = L.createMatch({ slots: [1, 2] });
  const st = L.nextStep(m);
  L.removePlayer(m, st.leads[0]);
  const out = L.resolve(m, st, {});
  assert.ok(out.skipped);
  assert.equal(L.nextStep(m).leads[0], 2);
});
