import test from 'node:test';
import assert from 'node:assert/strict';
import { faceHand, poseAtPeak, strokeSide, validPose, swingPower, handAt, handZoneAt, positionMetres, reachQuality, trackedPosition } from '../public/pingpong/controls.mjs';

test('left/right control clamps to the playable width', () => {
  assert.equal(positionMetres(-2), -0.9);
  assert.equal(positionMetres(2), 0.9);
  assert.equal(positionMetres(null), 0);
});

test('forehand and backhand follow the player position and dominant hand', () => {
  assert.equal(handAt(-0.5, 0, 'right'), 'back');
  assert.equal(handAt(-0.5, 0, 'left'), 'fore');
  assert.equal(handAt(0.5, 0, 'right'), 'fore');
  assert.equal(handAt(0.5, 0, 'left'), 'back');
  assert.equal(handAt(0.2, 0.8, 'right'), 'back');
  assert.equal(handZoneAt(0, 0, 'right'), 'any');
  assert.equal(handZoneAt(0, 0, 'left'), 'any');
});

test('calibrated movement affects reach; automatic mode stays assisted', () => {
  assert.equal(reachQuality(0.8, null, 'normal'), 1);
  assert.equal(reachQuality(0.8, 0.8, 'normal'), 1);
  assert.ok(reachQuality(0.8, -0.3, 'normal') < reachQuality(0.8, -0.3, 'easy'));
  assert.ok(reachQuality(0.8, -0.8, 'hard') < 0.75);
});

test('swing speed separates soft, medium and full strokes with and without acceleration', () => {
  for (const acceleration of [null, 0, 24]) {
    const soft = swingPower(230, acceleration);
    const medium = swingPower(500, acceleration);
    const hard = swingPower(900, acceleration);
    assert.ok(soft < 0.22 && medium > 0.4 && medium < 0.62);
    assert.equal(hard, 1);
    assert.ok(hard - soft > 0.78);
    for (let dps = 150; dps < 900; dps += 10) {
      assert.ok(swingPower(dps + 10, acceleration) >= swingPower(dps, acceleration));
    }
  }
});

test('the measured paddle face survives edge-on jitter and changes only on a clear flip', () => {
  const face = z => [Math.sqrt(1 - z*z), 0, z];
  assert.equal(faceHand(face(0)), 'auto');
  let last = faceHand(face(1));
  for (const z of [.3, -.08, .06, -.18]) {
    last = faceHand(face(z), last);
    assert.equal(last, 'fore');
  }
  last = faceHand(face(-.36), last);
  assert.equal(last, 'back');
  assert.equal(faceHand(face(.17), last), 'back');
  assert.equal(faceHand(face(1), last), 'fore');
  assert.equal(strokeSide(last, 'left'), 1);
  assert.equal(strokeSide(last, 'right'), -1);
  assert.equal(strokeSide('fore', 'left'), -1);
  assert.equal(strokeSide('any', 'right'), 0);
});

test('missing, malformed and parallel paddle axes do not overwrite a valid pose', () => {
  const top = [0,1,0];
  for (const bad of [null, undefined, [0,0], [1,Infinity,0], [NaN,0,1], top, [0,0,0]]) {
    assert.equal(validPose(top, bad), false);
  }
  assert.ok(validPose(top, [.707,0,-.707]));
  assert.equal(faceHand(null, 'back'), 'back');
});

test('the swing uses the face at contact, including a held pose, before the follow-through', () => {
  const samples = [{t:80, hand:'fore'}, {t:101, hand:'back'}, {t:131, hand:'fore'}];
  assert.equal(poseAtPeak(samples, 100).hand, 'back');
  assert.equal(poseAtPeak(samples.slice(0,2), 1400).hand, 'back');
  assert.equal(poseAtPeak(samples, 10), null);
  assert.equal(poseAtPeak([], 100), null);
});

test('easy and normal slide the body toward the ball; hard and automatic mode do not', () => {
  assert.equal(trackedPosition(0.8, null, 'easy'), null);
  assert.equal(trackedPosition(0.8, -0.3, 'hard'), -0.3);
  const easy = trackedPosition(0.8, -0.3, 'easy');
  const normal = trackedPosition(0.8, -0.3, 'normal');
  assert.ok(easy > normal && normal > -0.3);
  // The assist closes part of the gap only, never past the ball, and is capped in metres.
  assert.ok(positionMetres(easy) < 0.8);
  assert.ok(positionMetres(easy) - positionMetres(-0.3) <= 0.5 + 1e-9);
  assert.equal(trackedPosition(-0.5, -0.5 / 0.9, 'easy'), -0.5 / 0.9);
  assert.ok(trackedPosition(5, 0.9, 'easy') <= 1);
  // A far ball that used to be "too far" becomes reachable on easy, still not on hard.
  assert.ok(reachQuality(0.8, -0.3, 'normal') < 0.75);
  assert.ok(reachQuality(0.8, trackedPosition(0.8, -0.3, 'easy'), 'easy') >= 0.95);
  assert.ok(reachQuality(0.8, trackedPosition(0.8, -0.8, 'hard'), 'hard') < 0.75);
});
