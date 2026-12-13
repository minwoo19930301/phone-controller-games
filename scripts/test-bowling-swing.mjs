import test from 'node:test';
import assert from 'node:assert/strict';
import { BowlingSwing } from '../public/bowling/swing.mjs';

// One smooth angular stroke, with the energy in the swing plane separated
// from roll around the phone's long axis. All times below are milliseconds.
const pulse = (t, start, duration) => t < start || t > start + duration ? 0 :
  Math.sin(Math.PI * (t - start) / duration);

function replay({
  hz = 60, peak = 360, level = 'normal', grip = 0, twist = () => 0,
  back = t => -210 * pulse(t, 0, 450),
  forward = t => peak * pulse(t, 550, 380),
  lateral = () => 0, drop = () => false, resetAt = Infinity
} = {}) {
  const sw = new BowlingSwing();
  const rolls = [], trace = [];
  for (let i = 0; i < 2.1 * hz; i++) {
    const t = i * 1000 / hz;
    if (t >= resetAt) { sw.reset(); resetAt = Infinity; }
    if (drop(t)) continue;
    const v = back(t) + forward(t);
    const out = sw.update({
      alpha: v * Math.cos(grip),
      gamma: v * Math.sin(grip) + lateral(t),
      beta: twist(t, i)
    }, t, level);
    trace.push({ t, stage: sw.st, progress: sw.progress });
    if (out?.release) rolls.push({ ...out.release, t });
  }
  return { rolls, trace };
}

const noRoll = opts => assert.deepEqual(replay({ level: 'easy', ...opts }).rolls, []);
function roll(opts) {
  const { rolls } = replay(opts);
  assert.equal(rolls.length, 1);
  return rolls[0];
}

test('a lift, a small up/down adjustment, and rapid isolated jolts never roll', () => {
  for (const hz of [20, 30, 60, 120]) {
    noRoll({ hz, back: () => 0, peak: 750 });
    noRoll({ hz, forward: () => 0 });
    noRoll({ hz, back: t => -190 * pulse(t, 0, 125) });
    noRoll({ hz, forward: t => 275 * pulse(t, 550, 120) });
    noRoll({ hz, back: t => t === 200 ? -900 : 0 });
    noRoll({ hz, forward: t => t === 700 ? 1100 : 0 });
    noRoll({ hz, back: t => -280 * pulse(t, 0, 360), peak: -350 });
    noRoll({ hz, forward: () => 0, lateral: t => 480 * pulse(t, 550, 400) });
    noRoll({ hz, back: () => 0, peak: 0, twist: t => 380 * Math.sin(t * .01) });
  }
});

test('timeout, sensor interruption and changing turns cannot release a partial swing', () => {
  noRoll({ forward: t => 420 * pulse(t, 1200, 330) });
  noRoll({ forward: t => t >= 550 && t <= 1550 ? 320 : 0 });
  noRoll({ resetAt: 500 });
  noRoll({ drop: t => t >= 430 && t <= 600 });
  noRoll({ peak: 115 });
  noRoll({ back: t => t % 2 ? NaN : Infinity });
});

test('approach advances on the backswing and reverses into one forward release after peak speed', () => {
  const { trace, rolls } = replay();
  assert.equal(rolls.length, 1);
  assert.ok(rolls[0].t > 740 && rolls[0].t < 930);
  assert.ok(trace.some(p => p.stage === 'back' && p.progress > 0 && p.progress <= .45));
  assert.ok(trace.some(p => p.stage === 'fwd' && p.progress > .7));
  assert.ok(trace.every(p => p.progress >= 0 && p.progress < 1));
  assert.equal(trace.at(-1).progress, 0);
  assert.equal(replay({forward: () => 0}).trace.at(-1).progress, 0);
});

test('both grips and low or high sampling rates preserve the speed range', () => {
  for (const level of ['easy', 'normal', 'hard']) {
    for (const hz of [20, 30, 60, 90, 120]) {
      for (const grip of [0, Math.PI / 3, Math.PI / 2, Math.PI]) {
        const speeds = [190, 360, 550, 760].map(peak => roll({ hz, level, grip, peak }).speed);
        assert.ok(speeds[0] >= 16 && speeds[0] < 19);
        assert.ok(speeds.every((s, i) => !i || s - speeds[i - 1] > 5));
        assert.equal(speeds.at(-1), 40);
      }
    }
  }
});

test('straight is exactly zero despite jitter, a wrist spike or early wrist rotation', () => {
  for (const hz of [20, 30, 60, 120]) {
    for (const twist of [
      () => 0, () => -24, (t, i) => i % 2 ? 95 : -95,
      t => t < 650 ? 170 : 0, t => t === 800 ? 900 : 0
    ]) assert.equal(roll({ hz, twist, lateral: t => 8 * Math.sin(t) }).spin, 0);
  }
});

test('a slightly tilted grip does not curve a fast straight swing', () => {
  for (const hz of [20, 30, 60, 120]) {
    const tilt = t => .1 * (-210 * pulse(t, 0, 450) + 680 * pulse(t, 550, 380));
    assert.equal(roll({ hz, peak: 680, twist: tilt }).spin, 0);
    assert.ok(roll({ hz, peak: 680, twist: t => tilt(t) + (t >= 700 ? 90 : 0) }).spin > .1);
  }
});

test('small intentional late twists give gradual, symmetric hook independent of speed', () => {
  for (const level of ['easy', 'normal', 'hard']) {
    for (const hz of [20, 30, 60, 120]) {
      const bend = rate => roll({ hz, level, twist: t => t >= 700 ? rate : 0 });
      const small = bend(60), medium = bend(115), full = bend(245);
      assert.ok(small.spin > 0 && small.spin < .25);
      assert.ok(medium.spin > small.spin && medium.spin < .7);
      assert.equal(medium.spin, -bend(-115).spin);
      assert.equal(full.spin, 1);
      assert.equal(small.speed, full.speed);
    }
  }
});
