import test from 'node:test';
import assert from 'node:assert/strict';
import { WIN_POINTS, assignTeams, teamCounts, lane, bodyX, pickLead, serveTurn, serveSide, serverIndex, won, SLOW, slowOver, slowTiming, timeScale } from '../public/pingpong/teams.mjs';

const all = [1, 2, 3, 4, 5, 6, 7, 8];

test('slots alternate between team A and team B, up to four a side', () => {
  const t = assignTeams({}, all);
  assert.deepEqual(all.map((s) => t[s]), [0, 1, 0, 1, 0, 1, 0, 1]);
  assert.deepEqual(teamCounts(t, all), [4, 4]);
  assert.deepEqual(teamCounts(assignTeams({}, [1]), [1]), [1, 0]);
  assert.deepEqual(teamCounts(assignTeams({}, [1, 3]), [1, 3]), [1, 1]);
});

test('a mid-match join goes to the smaller team and nobody else moves', () => {
  const before = assignTeams({}, [1, 2, 3]);
  const after = assignTeams(before, [1, 2, 3, 5]);
  assert.equal(after[5], 1);
  for (const s of [1, 2, 3]) assert.equal(after[s], before[s]);
  assert.equal(assignTeams({}, [1])[1], 0);
});

test('leaving keeps seats until a point boundary rebalances the teams', () => {
  const before = assignTeams({}, [1, 2, 3, 4, 5]);
  const left = assignTeams(before, [1, 3, 5]);
  assert.deepEqual([left[1], left[3], left[5]], [0, 0, 0]);
  const even = assignTeams(left, [1, 3, 5], { rebalance: true });
  assert.deepEqual([even[1], even[3], even[5]], [0, 0, 1]);
});

test('team scoring goes to eleven and must be won by two', () => {
  assert.equal(WIN_POINTS, 11);
  assert.equal(won([10, 0]), false);
  assert.equal(won([11, 9]), true);
  assert.equal(won([11, 10]), false);
  assert.equal(won([12, 10]), true);
  assert.equal(won([13, 15]), true);
});

test('serve changes team every two points and every point from 10:10', () => {
  const sides = [[0, 0], [1, 0], [1, 1], [2, 1], [2, 2]].map((s) => serveSide(s, 0));
  assert.deepEqual(sides, [0, 0, 1, 1, 0]);
  assert.equal(serveSide([0, 0], 1), 1);
  assert.deepEqual([[10, 10], [11, 10], [11, 11], [12, 11]].map((s) => serveTurn(s)), [10, 11, 12, 13]);
});

test('the server rotates within the team each time the team gets the serve back', () => {
  const seen = [];
  for (let p = 0; p < 20; p += 4) seen.push(serverIndex([p / 2, p / 2], 3));
  assert.deepEqual(seen, [0, 1, 2, 0, 1]);
  assert.equal(serverIndex([1, 1], 3), 0); // the other team's first server
  assert.equal(serverIndex([5, 3], 1), 0);
  assert.equal(serverIndex([5, 3], 0), 0);
});

test('paddle lanes never overlap and the closest paddle takes the ball', () => {
  for (const n of [1, 2, 3, 4]) {
    const spots = Array.from({ length: n }, (_, i) => lane(i, n));
    for (let i = 1; i < n; i++) assert.ok(spots[i].x - spots[i - 1].x >= 0.45);
  }
  assert.equal(bodyX(0, 1, 1), 0.9);
  assert.equal(bodyX(0, 4, null), lane(0, 4).x);
  assert.equal(pickLead(0.5, [{ key: 'a', x: -0.45 }, { key: 'b', x: 0.45 }]), 'b');
  assert.equal(pickLead(0, []), null);
});

test('a match opens in slow motion with wider swing windows and switches off once', () => {
  assert.equal(timeScale(true), 0.6);
  assert.equal(timeScale(false), 1);
  assert.equal(slowOver([2, 1], 5), false);
  assert.equal(slowOver([2, 2], 0), true);
  assert.equal(slowOver([0, 0], SLOW.hits), true);
  const tune = { window: 0.44, lead: 0.56, perfect: 0.09, good: 0.22 };
  const slow = slowTiming(tune, true);
  assert.ok(slow.window > tune.window && slow.good > tune.good);
  // the ring still opens the same margin ahead of the window
  assert.ok(Math.abs(slow.lead - slow.window - (tune.lead - tune.window)) < 1e-9);
  assert.equal(slowTiming(tune, false), tune);
});
