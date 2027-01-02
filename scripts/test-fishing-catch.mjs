// 낚시: 새 물고기 종(잉어·참돔·미꾸라지), 멀리 나간 줄 빨리 감기, 무게 범위를 시험합니다.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../public/fishing/logic.js', import.meta.url), 'utf8');
const { SPECIES, MIX, rollWeight, bigness, farReel, fishInfo, laneFracs } = await import(`data:text/javascript;base64,${Buffer.from(src).toString('base64')}`);

test('every species in the mix exists and the mix adds up to 1', () => {
  for (const sp of Object.keys(MIX)) assert.ok(SPECIES[sp], sp);
  const sum = Object.values(MIX).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9, `mix ${sum}`);
  for (const sp of ['crp', 'brm', 'lch']) assert.ok(MIX[sp] > 0, sp);
});

test('weights stay inside each species range; carp and bream are heavy, loach is tiny', () => {
  let seed = 7;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (const sp of Object.keys(SPECIES)) {
    for (let i = 0; i < 200; i++) {
      const w = rollWeight(sp, rand);
      assert.ok(w >= SPECIES[sp].min - 1e-9 && w <= SPECIES[sp].max + 1e-9, `${sp} ${w}`);
    }
  }
  assert.ok(SPECIES.crp.max > SPECIES.lmb.max && SPECIES.brm.min > SPECIES.blg.max);
  assert.ok(SPECIES.lch.max < 0.1);
  assert.equal(bigness('lch', 0.09), 0);
  const carp = fishInfo('crp', 6);
  assert.equal(carp.name, '잉어');
  assert.ok(carp.length > 0.5 && carp.length < 0.9, `carp ${carp.length}`);
});

test('a far line reels in faster, a near one as before', () => {
  assert.equal(farReel(5), 1);
  assert.equal(farReel(10), 1);
  assert.ok(Math.abs(farReel(22) - 2) < 1e-9);
  assert.equal(farReel(40), 2.5);
});

test('10 anglers get 10 distinct lanes inside the screen, evenly spaced', () => {
  for (const n of [8, 9, 10]) {
    const fr = laneFracs(n);
    assert.equal(fr.length, n);
    assert.ok(fr[0] > 0.05 && fr[n - 1] < 0.95, `edges ${fr[0]} ${fr[n - 1]}`);
    for (let i = 1; i < n; i++) assert.ok(Math.abs(fr[i] - fr[i - 1] - 1 / (n + 1)) < 1e-9);
  }
});

test('the big screen, the rig pool and the server all allow 30 anglers', () => {
  const game = readFileSync(new URL('../public/fishing/game.js', import.meta.url), 'utf8');
  const scene = readFileSync(new URL('../public/fishing/scene.js', import.meta.url), 'utf8');
  const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  assert.match(game, /const MAX_ANGLERS = 30;/);
  assert.match(scene, /length: MAX_SEATS/);
  assert.match(server, /fishing: \{[^}]*max: 30,/);
});

const { lakeView, crowdLayout, laneAim, SLOT_COLORS, SEAT_GAP, MAX_SEATS } = await import(`data:text/javascript;base64,${Buffer.from(src).toString('base64')}`);

test('free aiming through 10 players, distinct assigned lanes from 11 through 30', () => {
  assert.equal(crowdLayout(10), null);
  for (const n of [11, 20, 30]) {
    const c = crowdLayout(n);
    assert.equal(c.xs.length, n);
    for (let i = 1; i < n; i++) assert.ok(Math.abs(c.xs[i - 1] - c.xs[i] - SEAT_GAP) < 1e-9);
    assert.ok(Math.abs(c.xs[0]) / (c.depth * Math.tan(27.5 * Math.PI / 180) * 16 / 9) < 0.95);
    assert.ok(Math.abs(c.xs[0]) < 14);
  }
  assert.ok(crowdLayout(30).back > crowdLayout(11).back);
  // a cast at any aim stays inside its own lane, so neighbouring lines never cross
  for (const d of [4, 15, 30]) assert.ok(Math.abs(Math.tan(laneAim(35, d) * Math.PI / 180) * d) < SEAT_GAP / 2);
  assert.equal(new Set(Object.values(SLOT_COLORS)).size, MAX_SEATS);
});

test('the lake starts close and the projected rig size falls with each occupied seat', () => {
  for (const aspect of [9/16, 4/3, 16/9, 21/9]) {
    let previous = lakeView(1, aspect);
    assert.deepEqual(previous, lakeView(0, aspect));
    assert.ok(previous.back < 0 && previous.depth > 0);
    for (let n = 2; n <= MAX_SEATS; n++) {
      const next = lakeView(n, aspect);
      assert.ok(next.depth > previous.depth && next.back > previous.back, n + ' seats');
      assert.equal(Boolean(next.xs), n >= 11);
      previous = next;
    }
  }
});
