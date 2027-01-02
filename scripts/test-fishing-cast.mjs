import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMotionReader } from '../public/common/linear-motion.mjs';
import { castPower, releaseDrop, SHORT_LIFT, readCastMotion, alignCastMotion } from '../public/fishing/casting.mjs';

const movement = (a, t = 0) => Array.from({length:14}, (_,i) => ({t:t + i*10, linear:[0,0,a]}));

test('a small rise and dip can place the lure nearby without confusing a hookset', () => {
  assert.ok(SHORT_LIFT <= 8 && releaseDrop(9, false, 24) <= 7);
  assert.ok(releaseDrop(60, true, 22) > 35);
  assert.equal(castPower([], 0, 100, 10, 1150), .012);
});

test('an angular flick stays short, an arm swing travels far, independent of wrist rotation', () => {
  const short = castPower(movement(0), 0, 100, 65, 1500);
  const gentle = castPower(movement(4.5), 0, 100, 45, 980);
  const medium = castPower(movement(13), 0, 100, 45, 440);
  const far = castPower(movement(23), 0, 100, 45, 85);
  assert.ok(short < gentle && gentle < .08 && medium > .35 && medium < .75 && far > .95);
  assert.equal(far, castPower(movement(23), 0, 100, 12, 1300));
  assert.ok(castPower([], 0, 100, 65, 1000) < .6);
});

test('lifting the rod and motion after release cannot turn a gentle cast into a long one', () => {
  const samples = [...movement(40, -150), ...movement(.4), ...movement(40, 170)];
  assert.equal(castPower(samples, 0, 100, 75, 1100), .012);
});

test('rotating the phone under gravity alone gives zero translation for either sensor sign', () => {
  for (const sign of [1,-1]) {
    const motion = createMotionReader((q, [x,y,z]) => [x,y*q.cos-z*q.sin,y*q.sin+z*q.cos]);
    for (let i=0; i<=12; i++) {
      const q = {cos: Math.cos(i/4), sin:Math.sin(i/4)};
      const g = { x:0, y:9.81*q.cos*sign, z:-9.81*q.sin*sign };
      const result = motion.read({accelerationIncludingGravity:g}, q, i ? 900 : 0);
      assert.ok(Math.hypot(...result.linear) < 1e-6);
    }
  }
});

test('moderate short sweeps give a consistent mid-range cast at different sensor rates', () => {
  for (const step of [8, 16, 33, 50, 80]) {
    const samples = [];
    for (let t = 12; t <= 105; t += step) samples.push({ t, linear: [0, 0, 11] });
    const power = castPower(samples, 0, 90, 45, 380);
    assert.ok(power > .35 && power < .55, step + ' ms: ' + power);
  }
});

test('forward effort survives a late release, but a single spike or reversed pair stays short', () => {
  const sample = (t, z) => ({ t, linear: [0, 0, z] });
  const cast = data => castPower(data, 0, 250, 42, 320);
  assert.ok(cast([sample(5, 12), sample(40, 11), sample(59, 10), sample(75, -12)]) > .35);
  assert.equal(cast([sample(100, 0), sample(135, 35), sample(170, 0)]), .012);
  assert.equal(cast([sample(100, 19), sample(140, -19)]), .012);
  assert.equal(cast([sample(100, 19), sample(240, 19)]), .012);
  assert.equal(cast([sample(100, 19), { ...sample(133, 19), local: true }]), .012);
});

test('the same curved sweep works across sample rates and every callback offset', () => {
  for (const gap of [8, 16, 25, 33, 40, 50, 60, 67, 83]) {
    for (let offset = 0; offset < gap; offset++) {
      const data = [];
      for (let t = -420 + offset; t < 240; t += gap) {
        const z = t > 0 && t < 160 ? Math.sin(Math.PI * t / 160) : 0;
        data.push({ t, linear: [0, 0, 11.5 * z] });
      }
      const power = castPower(data, 0, 109, 42, 380);
      assert.ok(power > .27 && power < .55, `gap ${gap}, offset ${offset}, power ${power}`);
      const gentle = data.map(m => ({ t: m.t, linear: [0, 0, m.linear[2] * .3] }));
      assert.ok(castPower(gentle, 0, 109, 42, 380) < .06);
    }
  }
});

test('zero placeholders use the raw sensor with either gravity sign and preserve rotation-only placement', () => {
  for (const sign of [1, -1]) {
    for (const accel of [0, 11]) {
      const reader = createMotionReader((q, [x, y, z]) => [x, y*q.sin+z*q.cos, z*q.sin-y*q.cos]);
      const samples = [];
      for (let t = -100; t <= 160; t += 20) {
        const rad = t < 0 ? 0 : t / 200, sin = Math.sin(rad), cos = Math.cos(rad);
        const a = t < 0 ? 0 : accel;
        const event = {
          acceleration: { x: 0, y: 0, z: 0 },
          accelerationIncludingGravity: { x: 0, y: sign * (9.81*sin+a*cos), z: sign * (9.81*cos-a*sin) }
        };
        samples.push({ t, ...readCastMotion(reader, event, { sin, cos }, t < 0 ? 0 : 385) });
      }
      const power = castPower(samples, 0, 100, 45, 385);
      assert.ok(accel ? power > .35 : power < .06);
    }
  }
});

test('without acceleration the phone needs a controlled return, not just speed or a large lift', () => {
  const reader = createMotionReader((_q, v) => v);
  const data = movement(0).map(({ t }) => ({ t, ...readCastMotion(reader, { acceleration: {x:0,y:0,z:0} }, {}, 0) }));
  assert.equal(castPower(data, 0, 67, 60, 900), .012);
  assert.equal(castPower(data, 0, 120, 12, 400), .012);
  assert.equal(castPower(data, 0, 210, 55, 135), .012);
  const medium = castPower(data, 0, 100, 42, 380);
  assert.ok(medium > .35 && medium < .55);
});

test('motion interpolation follows the short arc through heading wrap and skips an absent raw sensor', () => {
  const q = [0, 0, 0, 1];
  const reader = createMotionReader((pose, v) => {
    assert.ok(Math.abs(pose[3]) > .9999 && pose.every(Number.isFinite));
    return v;
  });
  const gravity = { x: 0, y: 9.81, z: 0 };
  const blank = { x: 0, y: 0, z: 0 };
  const samples = alignCastMotion(reader, [
    { t: 0, rot: 0, accelerationIncludingGravity: gravity },
    { t: 20, rot: 250, accelerationIncludingGravity: gravity },
    { t: 35, rot: 250, accelerationIncludingGravity: blank }
  ], [{ t: 0, q }, { t: 40, q: q.map(x => -x) }]);
  assert.deepEqual(samples[1].linear, [0, 0, 0]);
  assert.equal(samples[2].linear, null);
});

test('rotation-only callbacks are not braking samples; a reversal, real zero or long gap still stops a stroke', () => {
  const at = (t, z) => ({ t, linear: z == null ? null : [0, 0, z] });
  const pair = (end, middle = null, sign = 1) => castPower(
    [at(10, 11), at(30, middle), at(end, 11*sign)], 0, 110, 42, 350);
  assert.ok(pair(50) > .35);
  assert.equal(pair(50, 0), .012);
  assert.equal(pair(50, null, -1), .012);
  assert.equal(pair(140), .012);
});
