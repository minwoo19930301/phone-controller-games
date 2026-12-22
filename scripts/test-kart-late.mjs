import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const source = await readFile(new URL('../public/kart/drive.js', import.meta.url), 'utf8');
const { lateSpot, LEN } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

test('a late kart starts behind the trailing car on its lap', () => {
  assert.deepEqual(lateSpot([{ lap: 2, d: 100, offset: 1 }, { lap: 2, d: 50, offset: 2 }]), { d: 41, lap: 2, offset: -3.4 });
  assert.deepEqual(lateSpot([{ lap: 2, d: 4, offset: -2 }]), { d: LEN - 5, lap: 1, offset: 3.4 });
  assert.equal(lateSpot([{ lap: 1, d: 2, offset: 1 }]).lap, 1);
});
