import test from 'node:test';
import assert from 'node:assert/strict';
import { nextGrid, snapTime, pitchSet, snapPitch } from '../public/orchestra/assist.mjs';

test('곧 올 8분음표에만 맞춤', () => {
  assert.equal(nextGrid(3.2), 3.5);
  assert.equal(nextGrid(3.5), 3.5);
  assert.equal(snapTime(10, 10.08), 10.08);
  assert.equal(snapTime(10, 10.3), 10);
});

test('화음·악보에 있는 음은 그대로, 벗어난 음만 가까운 화음 음으로', () => {
  const parts = { chords: [[0, 4, 60], [0, 4, 64], [0, 4, 67]], melody: [[0, 1, 62]] };
  const chord = pitchSet(parts, ['chords'], 0), written = pitchSet(parts, ['melody'], 0);
  assert.deepEqual([...chord].sort((a, b) => a - b), [0, 4, 7]);
  assert.equal(snapPitch(64, chord, written), 64);
  assert.equal(snapPitch(62, chord, written), 62);
  assert.equal(snapPitch(61, chord, written), 60);
  assert.equal(snapPitch(66, chord, written), 67);
  assert.equal(snapPitch(66, new Set(), written), 66);
});
