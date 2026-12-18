const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createLeaderboard, createRateLimit, MAX_ENTRIES } = require('../leaderboard');

const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pcg-lb-')), 'lb.json');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('only known games, finite in-range scores are accepted', () => {
  const lb = createLeaderboard();
  assert.equal(lb.has('fishing'), true);
  assert.equal(lb.has('__proto__'), false);
  assert.equal(lb.has('nope'), false);
  for (const score of [NaN, -1, 0, 1e9, '12abc', null]) assert.equal(lb.submit('fishing', { score }).ok, false);
  assert.equal(lb.submit('nope', { score: 1 }).ok, false);
  assert.equal(lb.submit('fishing', { score: '2.345', name: '1P' }).ok, true);
  assert.equal(lb.list('fishing')[0].score, 2.35);
});

test('names and extras are stripped of markup and clipped; ids are never exposed', () => {
  const lb = createLeaderboard();
  lb.submit('fishing', { id: 'a', score: 1, name: '<img src=x onerror=alert(1)>' + 'x'.repeat(50), fish: '배스"\u0000', other: 'drop' });
  const [e] = lb.list('fishing');
  assert.ok(!/[<>"]/.test(e.name) && e.name.length <= 16);
  assert.equal(e.fish, '배스');
  assert.equal(e.id, undefined);
  assert.equal(e.other, undefined);
});

test('keeps the top 20 sorted by score and merges the same id to its best', () => {
  const lb = createLeaderboard();
  for (let i = 1; i <= 30; i++) lb.submit('fishing', { score: i, name: `${i}P` });
  const list = lb.list('fishing');
  assert.equal(list.length, MAX_ENTRIES);
  assert.equal(list[0].score, 30);
  assert.equal(list.at(-1).score, 11);
  assert.equal(lb.submit('fishing', { score: 5 }).rank, null);
  const one = createLeaderboard();
  one.submit('fishing', { id: 'me', score: 3 });
  one.submit('fishing', { id: 'me', score: 2 });
  one.submit('fishing', { id: 'me', score: 7 });
  assert.deepEqual(one.list('fishing').map((e) => e.score), [7]);
});

test('persists to disk and reloads; falls back to memory when the file cannot be written', async () => {
  const file = tmpFile();
  const a = createLeaderboard({ file, writeDelay: 5 });
  a.submit('fishing', { score: 4.2, name: '2P', fish: '배스' });
  await wait(40);
  const b = createLeaderboard({ file });
  assert.equal(b.list('fishing')[0].score, 4.2);
  const blocked = path.join(file, 'cannot', 'be', 'here.json'); // file 이 디렉터리 자리를 막습니다
  const c = createLeaderboard({ file: blocked, writeDelay: 5 });
  assert.equal(c.submit('fishing', { score: 1 }).ok, true);
  await wait(40);
  assert.equal(c.persistent, false);
  assert.equal(c.list('fishing').length, 1);
});

test('rate limit allows a burst per key and resets after the window', () => {
  let t = 0;
  const allow = createRateLimit({ limit: 3, windowMs: 1000, now: () => t });
  assert.deepEqual([1, 2, 3, 4].map(() => allow('a')), [true, true, true, false]);
  assert.equal(allow('b'), true);
  t = 1000;
  assert.equal(allow('a'), true);
});
