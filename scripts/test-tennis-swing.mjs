import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { measureStroke } from '../public/common/linear-motion.mjs';
import { shotStrength, startsStroke, createStrokeGate } from '../public/tennis/swing.mjs';

const physics = readFileSync(new URL('../public/tennis/physics.js', import.meta.url));
const { aimShot } = await import('data:text/javascript;base64,' + physics.toString('base64'));

function stroke(acceleration, rot = 0, count = 8, length = 120) {
  return Array.from({ length: count + 1 }, (_, i) => ({
    t: i * length / count, rot, linear: acceleration == null ? null : [acceleration, 0, 0]
  }));
}
const force = samples => shotStrength(samples, 'easy', 170, 800);

test('wrist rotation alone, sensor dropout and an isolated acceleration spike cannot make a hit', () => {
  const twist = stroke(0, 1400);
  assert.equal(force(twist), null);
  twist[5].linear[0] = 150;
  assert.equal(force(twist), null);
  assert.equal(startsStroke(twist, 'easy', 170), false);
  twist.at(-1).linear = null;
  assert.equal(startsStroke(twist, 'easy', 170), false);
  assert.equal(force(twist), null);
});

test('a fast wrist with little travel is soft, a straight arm swing can hit hard', () => {
  const soft = force(stroke(5, 1100)), hard = force(stroke(23, 35));
  assert.ok(soft.power < .16 && soft.raw < .25);
  assert.ok(hard.power > .9);
  assert.equal(soft.power, force(stroke(5, 0)).power);
  for (const difficulty of ['easy','normal','hard']) {
    assert.ok(startsStroke(stroke(23, 0), difficulty, 320));
    assert.equal(shotStrength(stroke(23), difficulty, 320, 1300).power, hard.power);
  }
});

test('phone sample rates agree and the braking phase does not erase peak speed', () => {
  const baseline = stroke(12);
  for (const count of [4, 7, 14, 24]) {
    assert.ok(Math.abs(force(stroke(12, 400, count)).power - force(baseline).power) < .001);
  }
  const stop = stroke(-12).map(m => ({ ...m, t:m.t + 135 }));
  assert.equal(measureStroke([...baseline, ...stop]).peak.t, 120);
  assert.equal(measureStroke([baseline[0], baseline.at(-1)]).speed, 0);
});

test('rotation-only devices retain limited power and never trigger overhit', () => {
  const fallback = force(stroke(null, 1500));
  assert.ok(fallback.power > 0 && fallback.power < .5 && fallback.raw < 1);
  assert.equal(force(stroke(null, 85)), null);
});

test('assisted tennis serves and groundstrokes still travel faster on a strong linear swing', () => {
  for (const assist of ['easy', 'normal', 'hard']) for (const serve of [true, false]) {
    const hit = samples => aimShot({ end:0, p:[.6,serve ? 2.7 : 1.1,12], serve, box:'deuce',
      hand:'fore', spin:'none', power:force(samples).power, q:1, err:0, rng:()=>.5, assist });
    const soft = hit(stroke(5, 1100)), hard = hit(stroke(23, 40));
    assert.ok(hard.speed > soft.speed * 1.25, JSON.stringify({assist, serve, soft:soft.speed, hard:hard.speed}));
  }
});

test('braking, sustained motion and gyro spikes do not double-trigger a tennis stroke', () => {
  const gate = createStrokeGate();
  const samples = [], hits = [];
  let t = 0;
  const run = (acceleration, frames, rot = 45) => {
    for (let i = 0; i < frames; i++, t += 16) {
      samples.push({ t, linear: acceleration == null ? null : [acceleration,0,0], rot });
      if (gate(samples, 'normal', { rearDps:150, rearMs:170, trig:230, cool:400 }, true)) hits.push(t);
    }
  };
  run(12, 8);
  run(0, 2);
  run(-12, 8);
  assert.equal(hits.length, 1);
  run(0, 10);
  run(4, 50);
  assert.equal(hits.length, 2);
  run(null, 16);
  run(null, 1, 850);
  assert.equal(hits.length, 2);
  run(null, 2, 850);
  assert.equal(hits.length, 3);
});

// 중도 합류 자리 고르기
{
  const { lateSeat } = await import('../public/tennis/join.mjs');
  const { default: assert } = await import('node:assert/strict');
  const human = (slot) => ({ kind: 'human', slot });
  const cpu = { kind: 'cpu', slot: null };
  const t = (...players) => ({ players });
  assert.deepEqual(lateSeat([t(human(1)), t(cpu)], 2), { team: 1, idx: 0, expand: false });
  assert.deepEqual(lateSeat([t(human(1)), t(human(2))], 3), { team: 0, idx: 1, expand: true });
  assert.deepEqual(lateSeat([t(human(1), human(3)), t(human(2), cpu)], 4), { team: 1, idx: 1, expand: false });
  assert.equal(lateSeat([t(human(1), human(3)), t(human(2), human(4))], 5), null);
  console.log('tennis late seat ok');
}
