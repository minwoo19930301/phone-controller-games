import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cameraCrop, measureLight, lightMeter, freshTrack, steadyBox, gripPose, cameraTilt, lightField, aimLock, pinTo, pinAt } from '../public/play/lasertag/optics.mjs';

test('Landscape roll keeps a forward-facing rear lens above the reload threshold', () => {
  for (const [beta, gamma] of [[90, 0], [0, -90], [0, 90], [180, 90], [-180, -90]]) {
    assert.ok(Math.abs(cameraTilt(beta, gamma) - 90) < 1e-6);
  }
  for (const [beta, gamma] of [[25, 0], [0, -25]]) {
    assert.ok(Math.abs(cameraTilt(beta, gamma) - 25) < 1e-6);
  }
});

test('Light metering follows the visible camera crop on rotation', () => {
  assert.equal(cameraCrop(0, 0, 390, 844), null);
  assert.deepEqual(cameraCrop(1280, 720, 640, 360), { x: 0, y: 0, w: 1280, h: 720 });
  assert.deepEqual(cameraCrop(1280, 720, 360, 720), { x: 460, y: 0, w: 360, h: 720 });
  assert.deepEqual(cameraCrop(720, 1280, 720, 360), { x: 0, y: 460, w: 720, h: 360 });
});

test('Black frames retain soft edge light without swinging the key toward sensor noise', () => {
  const rgba = new Uint8ClampedArray(8 * 8 * 4);
  const black = measureLight(rgba);
  assert.equal(black.level, 0);
  assert.equal(black.direction, 0);
  assert.ok(black.power > 0.16 && black.rim >= 0.8);
  for (let i = 0; i < 64; i++) if (i % 8 >= 4) rgba.set([2, 2, 2, 255], i * 4);
  const noisy = measureLight(rgba);
  assert.ok(noisy.direction > 0 && noisy.direction < 0.03);
  let last = black;
  for (let i = 1; i <= 255; i++) {
    const light = measureLight(rgba.fill(i));
    assert.ok(light.power >= last.power && light.power - last.power < 0.01);
    assert.ok(light.rim >= last.rim && light.rim - last.rim < 0.01);
    if (i >= 70) {
      assert.ok(Math.abs(light.power - Math.min(1.43, 0.16 + i / 168)) < 1e-6);
      assert.equal(light.rim, 0.44 + light.power * 0.68);
    }
    last = light;
  }
});

test('Camera light samples preserve the colour cast and left/right balance', () => {
  const rgba = new Uint8ClampedArray(8 * 8 * 4);
  for (let i = 0; i < 64; i++) rgba.set([90, 112, 176, 255], i * 4);
  const { r, g, b, level, direction } = measureLight(rgba);
  assert.deepEqual([r, g, b], [90, 112, 176]);
  assert.ok(Math.abs(level - (90 * .213 + 112 * .715 + 176 * .072)) < 1e-6);
  assert.equal(direction, 0);
  for (let i = 0; i < 64; i++) if (i % 8 >= 4) rgba.set([244, 246, 245, 255], i * 4);
  assert.ok(measureLight(rgba).direction > .3);
});

test('A brief dark sweep or borderline light does not flash the camera warning', () => {
  const meter = lightMeter();
  assert.equal(meter.update(12, 0), false);
  assert.equal(meter.update(11, 800), false);
  assert.equal(meter.update(46, 860), false);
  assert.equal(meter.update(13, 1000), false);
  assert.equal(meter.update(16, 1900), true);
  assert.equal(meter.update(38, 2020), true);
  assert.equal(meter.update(63, 2100), false);
});

test('Old camera boxes never win a lock after a switch or a detection stall', () => {
  const track = { seen: 1200 };
  assert.equal(freshTrack(track, 1240, 1210, 10), false);
  assert.equal(freshTrack(track, 1300, 100, 10), true);
  assert.equal(freshTrack(track, 1500, 100, 10), false);
  assert.equal(freshTrack(track, 1500, 100, 204), true);
  assert.equal(freshTrack(track, 1810, 100, 510), false);
});

test('Small framing jitters are smoothed without lag on a sharp pan', () => {
  const prev = Object.freeze({ x: 80, y: 220, w: 180, h: 428 });
  const next = Object.freeze({ ...prev, x: 85, y: 221 });
  const projected = steadyBox(prev, next, 1 / 60);
  assert.ok(projected.x > prev.x && projected.x < next.x);
  const far = { ...prev, x: 196 };
  assert.equal(steadyBox(prev, far, 1 / 60), far);
  assert.equal(steadyBox(prev, next, 0.22), next);
});

test('The blaster bore points through the reticle as the camera turns', () => {
  for (const aspect of [320 / 568, 390 / 844, 844 / 390]) {
    for (const sway of [-0.02, 0, 0.02]) {
      const { x, y, pitch, yaw, scale } = gripPose(aspect, 5.7, sway, -sway);
      const height = 0.035 * scale;
      const forward = -(y + height * Math.cos(pitch)) / Math.sin(pitch);
      const aim = x + Math.sin(yaw) * (height * Math.sin(pitch) - forward * Math.cos(pitch));
      assert.ok(forward > 0 && Math.abs(aim) < 1e-6);
    }
  }
});

test('The scene light is read from where the picture is bright', () => {
  const w = 90, h = 160, data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(x < 25 && y < 40 ? [255, 236, 190, 255] : [60, 66, 72, 255], (y * w + x) * 4);
  const f = lightField({ data, w, h });
  assert.ok(f.x < -0.5 && f.y > 0.5, JSON.stringify(f));
  assert.ok(f.key[0] > f.key[2] && f.contrast > 2);
  assert.ok(f.low > 50 && f.grain < 0.03);
  data.fill(0);
  const dark = lightField({ data, w, h });
  assert.ok(Number.isFinite(dark.x) && dark.grain > f.grain); // Low light footage is noisy, so is the blaster.
});

test('A lock survives a shaky hand but moves on when the aim really does', () => {
  const lock = aimLock(), a = { track: { id: 1 } }, b = { track: { id: 2 } };
  assert.equal(lock.update(() => a, 0), a);
  assert.equal(lock.update((hold) => (hold === 1 ? a : null), 50), a);
  // Somebody crosses in front for a few frames.
  const cross = (hold, only) => (only ? a : b);
  assert.equal(lock.update(cross, 100), a);
  assert.equal(lock.update(cross, 150), a);
  assert.equal(lock.update(cross, 200), b);
  assert.equal(lock.update(() => null, 230), null);
  assert.equal(lock.id, 2);
  lock.update(() => null, 600);
  assert.equal(lock.id, null);
});

test('A point pinned to the body follows it closer and further away', () => {
  const pin = pinTo({ x: 100, y: 200, w: 80, h: 300, tall: 300 }, 150, 290);
  assert.deepEqual(pinAt({ x: 100, y: 200, w: 80, h: 300, tall: 300 }, pin), { x: 150, y: 290 });
  const far = pinAt({ x: 20, y: 50, w: 40, h: 90, tall: 150 }, pin); // Legs hidden behind a sofa.
  assert.ok(Math.abs(far.x - 45) < 1e-9 && Math.abs(far.y - 95) < 1e-9);
});
