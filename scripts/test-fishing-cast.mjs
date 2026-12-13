import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMotionReader } from '../public/common/linear-motion.mjs';
import { castPower, releaseDrop, SHORT_LIFT } from '../public/fishing/casting.mjs';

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
