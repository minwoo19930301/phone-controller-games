// 철인 3종 규칙·흔들기 판정 시험
import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../public/triathlon/sim.mjs';
import { createShake, createLift } from '../public/triathlon/gesture.mjs';

const DT = 1 / 30;
function solo(profile, seed = 1) {
  const race = L.createRace({ countdown: 0 });
  const r = L.addRacer(race, { slot: 1, cpu: true, profile, seed });
  while (!race.over) L.step(race, DT);
  return { race, r };
}
// 사인파로 폰을 흔든 가속도(중력 섞음). amp m/s², hz
function shakeTrace(amp, hz, secs, noise = 0.3) {
  const det = createShake(), out = [];
  let n = 7;
  for (let i = 0; i < secs * 60; i++) {
    const t = i / 60;
    n = (n * 16807) % 2147483647;
    const j = ((n / 2147483647) - 0.5) * noise;
    const a = amp * Math.sin(2 * Math.PI * hz * t);
    const e = det.feed(t, 0.3 * a + j, 0.95 * a + 9.81 + j, j);
    if (e) out.push({ t, ...e });
  }
  return out;
}

test('실력별 종목 기록(측정값 출력)', () => {
  const rows = {};
  for (const [name, p] of Object.entries(L.PROFILES)) {
    const { r } = solo(p);
    rows[name] = { swim: r.split.swim?.toFixed(1), horse: r.split.horse?.toFixed(1), run: r.split.run?.toFixed(1), total: r.finish?.toFixed(1), fences: r.fenceClean };
  }
  console.log(JSON.stringify(rows));
  assert.ok(+rows.average.total > 150 && +rows.average.total < 200, `평균 ${rows.average.total}`);
  assert.ok(+rows.strong.total < +rows.average.total - 20);
  assert.ok(+rows.strong.total > 140, `잘하는 사람도 2분 20초는 넘게: ${rows.strong.total}`);
  assert.ok(+rows.weak.total > +rows.average.total + 25 && +rows.weak.total < L.LIMIT, `약함 ${rows.weak.total}`);
});

test('수영: 크고 느긋한 물젓기가 잘게 빠른 떨림을 이깁니다', () => {
  const run = (amp, hz) => {
    const tr = shakeTrace(amp, hz, 12);
    const race = L.createRace({ countdown: 0 });
    const r = L.addRacer(race, { slot: 1 });
    let i = 0;
    for (let f = 0; f < 12 * 30; f++) {
      L.step(race, DT);
      while (i < tr.length && tr[i].t <= race.t) { L.stroke(race, r, tr[i].amp, tr[i].gap); i++; }
    }
    return { s: r.s, n: tr.length };
  };
  const big = run(18, 1.3), tiny = run(8, 5);
  assert.ok(big.n >= 13 && big.n <= 17, `큰 젓기 ${big.n}회`);
  assert.ok(big.s > tiny.s * 2.5, `${big.s} vs ${tiny.s}`);
  // 세게 떨어도(가속도는 더 커도) 평범하게 크게 젓는 사람을 못 이깁니다
  const plain = run(12, 1.25), buzz = run(24, 3.4);
  assert.ok(plain.s > buzz.s * 1.3, `${plain.s} vs ${buzz.s}`);
});

test('작은 손떨림은 세지 않습니다', () => {
  assert.equal(shakeTrace(3, 6, 4).length, 0);
});

test('말: 두 손을 다 잡아야 하고, 박자가 맞아야 빠르고, 마구 흔들면 지칩니다', () => {
  const ride = (gap, hands = [true, true]) => {
    const race = L.createRace({ countdown: 0 });
    const r = L.addRacer(race, { slot: 1 });
    r.stage = 'horse'; r.s = L.S_SWIM_END; r.fence = 99;
    L.grip(r, ...hands);
    let next = 0;
    for (let f = 0; f < 20 * 30; f++) {
      L.step(race, DT);
      if (race.t >= next) { L.pump(race, r, 12, gap); next = race.t + gap; }
    }
    return r;
  };
  const beat = ride(L.BEAT), mad = ride(0.22), one = ride(L.BEAT, [true, false]);
  assert.ok(beat.s > mad.s + 40, `${beat.s} ${mad.s}`);
  assert.ok(mad.stam < 0.1 && beat.stam > 0.9);
  assert.equal(one.pumps, 0);
  assert.ok(one.lat < -0.8, '잡은 쪽(왼쪽)으로 쏠림');
});

test('울타리: 제때 들면 넘고, 안 들면 걸립니다', () => {
  for (const jump of [true, false]) {
    const race = L.createRace({ countdown: 0 });
    const r = L.addRacer(race, { slot: 1 });
    r.stage = 'horse'; r.s = L.FENCES[0] - 20; r.v = 6; r.drive = 0.6; L.grip(r, true, true);
    const seen = [];
    let done = false;
    for (let f = 0; f < 200; f++) {
      if (jump && !done && L.fenceEta(r) != null && L.fenceEta(r) < 0.6) { L.lift(race, r); done = true; }
      for (const e of L.step(race, DT)) seen.push(e.type);
    }
    assert.ok(seen.includes(jump ? 'jump' : 'trip'), seen.join());
  }
});

test('달리기: 번갈아 누르기가 한 손가락보다 빠르고, 여러 손가락으로 상한을 못 넘습니다', () => {
  const go = (every, alt, fingers = 1) => {
    const race = L.createRace({ countdown: 0 });
    const r = L.addRacer(race, { slot: 1 });
    r.stage = 'run'; r.s = L.S_HORSE_END;
    let next = 0, foot = 0;
    for (let f = 0; f < 10 * 120; f++) {
      L.step(race, 1 / 120);
      if (race.t >= next) { for (let k = 0; k < fingers; k++) { if (alt) foot = 1 - foot; L.tap(race, r, foot); } next = race.t + every; }
    }
    return r;
  };
  assert.ok(go(0.14, true).s > go(0.14, false).s + 6);
  const sane = go(0.075, true), cheat = go(0.01, true, 5);
  assert.ok(cheat.taps <= sane.taps * 1.15, `${cheat.taps} ${sane.taps}`);
});

test('중간 합류는 맨 뒤 사람 곁에서, 사람이 다 들어오면 곧 끝납니다', () => {
  const race = L.createRace({ countdown: 0 });
  L.addRacer(race, { slot: 1, cpu: true, profile: L.PROFILES.strong });
  L.addRacer(race, { slot: 2, cpu: true, profile: L.PROFILES.weak });
  for (let f = 0; f < 70 * 30; f++) L.step(race, DT);
  const late = L.addRacer(race, { slot: 3 });
  const last = race.racers.get(2);
  assert.equal(late.stage, last.stage);
  assert.ok(Math.abs(late.s - last.s) <= 3.01);
  while (!race.over) L.step(race, DT);
  assert.ok(race.t <= L.LIMIT + 0.1);
  assert.equal(L.standings(race)[0].slot, 1);
});

test('고삐 들어 올리기: 휙 젖히면 한 번, 잔잔한 흔들림은 아님', () => {
  const lf = createLift();
  let n = 0;
  for (let i = 0; i < 120; i++) if (lf.feed(i / 60, 0, 40 * Math.sin(i / 60 * 2 * Math.PI * 1.8), 0)) n++;
  assert.equal(n, 0);
  for (let i = 120; i < 140; i++) if (lf.feed(i / 60, 0, 220, 0)) n++;
  assert.equal(n, 1);
});

test('점프를 아무 때나 눌러 대면 울타리를 다 넘지 못합니다', () => {
  for (const every of [0.3, 0.9, 1.3]) {
    const race = L.createRace({ countdown: 0 });
    const r = L.addRacer(race, { slot: 1 });
    r.stage = 'horse'; r.s = L.S_SWIM_END; L.grip(r, true, true);
    let np = 0, nl = 0;
    while (r.stage === 'horse') {
      L.step(race, DT);
      if (race.t >= np) { L.pump(race, r, 12, L.BEAT); np = race.t + L.BEAT; }
      if (race.t >= nl) { L.lift(race, r); nl = race.t + every; }
    }
    assert.ok(r.fenceClean < 2, `${every}s 마다 누르기: ${r.fenceClean}개 넘음`);
  }
});
