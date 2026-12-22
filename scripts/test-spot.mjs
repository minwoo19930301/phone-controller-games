// 틀린 그림 찾기 순수 규칙 테스트: node --test scripts/test-spot.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  HEARTS, COOLDOWN_MS, MAX_PLAYERS, quant, dequant, cleanName, neonPalette, slotColor, minPaletteDistance,
  hitTest, splitStage, diffCfg, createRound, mark, checkEnd, rankPlayers, pickScenes, hintFor, foundCount, ensurePlayer
} from '../public/spot/logic.mjs';

const scene = { id: 't', w: 1600, h: 1067, diffs: [{ id: 1, x: 0.3, y: 0.4, r: 0.03 }, { id: 2, x: 0.7, y: 0.6, r: 0.03 }, { id: 3, x: 0.72, y: 0.62, r: 0.03 }] };
const mk = (o = {}) => createRound(scene, { durationMs: 60000, startAt: 1000, ...o });

test('quant/dequant round trip and clamp', () => {
  assert.equal(quant(0), 0); assert.equal(quant(1), 1023); assert.equal(quant(-3), 0); assert.equal(quant(9), 1023);
  assert.ok(Math.abs(dequant(quant(0.4321)) - 0.4321) < 0.001);
  assert.equal(quant(NaN), 0);
});

test('cleanName trims, limits to 10 chars, strips markup', () => {
  assert.equal(cleanName('  민우  '), '민우');
  assert.ok(!/[<>&]/.test(cleanName('<script>&')));
  assert.equal(Array.from(cleanName('가나다라마바사아자차카타')).length, 10);
  assert.equal(cleanName('', '7P'), '7P');
  assert.equal(cleanName('😀😀😀😀😀😀😀😀😀😀😀😀').length, 20);
});

test('palette: 50 distinct valid colors', () => {
  const p = neonPalette(50);
  assert.equal(p.length, 50);
  assert.equal(new Set(p).size, 50);
  for (const c of p) assert.match(c, /^#[0-9a-f]{6}$/);
  assert.ok(minPaletteDistance(50) > 10, 'min Lab distance ' + minPaletteDistance(50));
  assert.equal(slotColor(1), p[0]); assert.equal(slotColor(50), p[49]); assert.equal(slotColor(99), p[49]);
});

test('hitTest uses aspect-corrected distance and radius tolerance', () => {
  const a = 1067 / 1600;
  const hard = diffCfg('hard'), easy = diffCfg('easy');
  assert.equal(hitTest(scene.diffs, null, 0.3, 0.4, a, hard), 0);
  assert.equal(hitTest(scene.diffs, null, 0.3 + 0.029, 0.4, a, hard), 0);
  assert.equal(hitTest(scene.diffs, null, 0.3 + 0.05, 0.4, a, hard), -1);
  assert.equal(hitTest(scene.diffs, null, 0.3 + 0.05, 0.4, a, easy), 0);
  // 세로는 비율을 곱해 가로와 같은 단위: dy 0.04 -> 0.027
  assert.equal(hitTest(scene.diffs, null, 0.3, 0.44, a, hard), 0);
  assert.equal(hitTest(scene.diffs, null, 0.3, 0.5, a, hard), -1);
});

test('elliptical regions: long thin objects are hit along their length only', () => {
  const a = 2 / 3, hard = diffCfg('hard');
  const diffs = [{ id: 1, x: 0.5, y: 0.5, rx: 0.1, ry: 0.02 }];
  assert.equal(hitTest(diffs, null, 0.58, 0.5, a, hard), 0);
  assert.equal(hitTest(diffs, null, 0.5, 0.5 + 0.05 / a, a, hard), -1);
  assert.equal(hitTest(diffs, null, 0.5, 0.5 + 0.015 / a, a, hard), 0);
});

test('overlapping regions prefer the unfound one', () => {
  const a = 1067 / 1600;
  const found = [null, { slot: 1 }, null];
  assert.equal(hitTest(scene.diffs, found, 0.71, 0.61, a, diffCfg('hard')), 2);
});

test('splitStage maps both pictures to the same coords', () => {
  const l = splitStage(0.15, 0.4), r = splitStage(0.65, 0.4);
  assert.equal(l.pic, 0); assert.equal(r.pic, 1);
  assert.ok(Math.abs(l.nx - 0.3) < 1e-9 && Math.abs(r.nx - 0.3) < 1e-9);
  assert.equal(splitStage(0.5, 0.1).pic, 1);
});

test('mark: first finder scores, later finder gets nothing and loses no heart', () => {
  const r = mk();
  const x = 0.3 / 2, y = 0.4; // A 사진의 0.3
  const a = mark(r, 1, x, y, 2000);
  assert.equal(a.kind, 'hit'); assert.ok(a.points > 100 && a.points <= 150);
  const b = mark(r, 2, 0.5 + 0.3 / 2, y, 2000); // B 사진에서 같은 곳
  assert.equal(b.kind, 'dup'); assert.equal(r.players.get(2).score, 0); assert.equal(r.players.get(2).hearts, HEARTS);
  assert.equal(foundCount(r), 1);
});

test('time bonus shrinks as time runs out', () => {
  const r1 = mk(), r2 = mk();
  const early = mark(r1, 1, 0.15, 0.4, 1000).points;
  const late = mark(r2, 1, 0.15, 0.4, 60900).points;
  assert.ok(early > late && late >= 100);
});

test('miss breaks a heart, 3 misses grey the player out until the next scene', () => {
  const r = mk();
  let t = 2000;
  for (let i = 0; i < 3; i++) { const m = mark(r, 5, 0.9, 0.9, t); assert.equal(m.kind, 'miss'); t += COOLDOWN_MS; }
  const p = r.players.get(5);
  assert.equal(p.hearts, 0); assert.ok(p.dead);
  assert.equal(mark(r, 5, 0.15, 0.4, t + 1).kind, 'dead');
  const r2 = mk(); // 다음 장면: 새로 3개
  assert.equal(ensurePlayer(r2, 5).hearts, HEARTS);
});

test('cooldown blocks quick repeat presses and does not cost a heart', () => {
  const r = mk();
  assert.equal(mark(r, 1, 0.9, 0.9, 2000).kind, 'miss');
  assert.equal(mark(r, 1, 0.9, 0.9, 2000 + COOLDOWN_MS - 1).kind, 'cooldown');
  assert.equal(r.players.get(1).hearts, HEARTS - 1);
  assert.equal(mark(r, 1, 0.9, 0.9, 2000 + COOLDOWN_MS).kind, 'miss');
});

test('no marking before start or after the round ended', () => {
  const r = mk();
  assert.equal(mark(r, 1, 0.15, 0.4, 500).kind, 'early');
  checkEnd(r, 1000 + 60000);
  assert.equal(mark(r, 1, 0.15, 0.4, 62000).kind, 'over');
});

test('round ends: all found / time up / everybody dead', () => {
  const r = mk();
  mark(r, 1, 0.15, 0.4, 2000); mark(r, 2, 0.5 + 0.35, 0.6, 2000); mark(r, 3, 0.5 + 0.36, 0.62, 2000);
  assert.equal(foundCount(r), 3);
  assert.equal(checkEnd(r, 2100), 'all');
  const t = mk();
  assert.equal(checkEnd(t, 30000), null);
  assert.equal(checkEnd(t, 61000), 'time');
  const d = mk();
  let at = 2000;
  for (let i = 0; i < 3; i++) { mark(d, 1, 0.95, 0.95, at); mark(d, 2, 0.95, 0.95, at); at += COOLDOWN_MS; }
  assert.equal(checkEnd(d, at, [1, 2]), 'dead');
  const d2 = mk(); mark(d2, 1, 0.95, 0.95, 2000);
  assert.equal(checkEnd(d2, 2100, [1, 2]), null); // 2번은 아직 살아 있음
});

test('rankPlayers: score, then found, ties share rank', () => {
  const out = rankPlayers([{ slot: 1, score: 100, found: 1 }, { slot: 2, score: 250, found: 2 }, { slot: 3, score: 100, found: 1 }, { slot: 4, score: 0, found: 0 }]);
  assert.deepEqual(out.map((p) => [p.slot, p.rank]), [[2, 1], [1, 2], [3, 2], [4, 4]]);
});

test('pickScenes picks unique scenes', () => {
  const list = Array.from({ length: 8 }, (_, i) => ({ id: 's' + i }));
  const p = pickScenes(list, 5);
  assert.equal(p.length, 5); assert.equal(new Set(p.map((s) => s.id)).size, 5);
  assert.equal(pickScenes(list, 50).length, 8);
});

test('hintFor points near an unfound difference only', () => {
  const r = mk();
  mark(r, 1, 0.15, 0.4, 2000);
  for (let i = 0; i < 30; i++) { const h = hintFor(r); assert.ok(h.idx === 1 || h.idx === 2); }
  mark(r, 1, 0.5 + 0.35, 0.6, 2800); mark(r, 1, 0.5 + 0.36, 0.62, 3600);
  assert.equal(hintFor(r), null);
});

test('settings: 50 players max', () => { assert.equal(MAX_PLAYERS, 50); });

test('shipped manifest is sane (if present)', { skip: !fs.existsSync(new URL('../public/spot/scenes/manifest.json', import.meta.url)) }, () => {
  const m = JSON.parse(fs.readFileSync(new URL('../public/spot/scenes/manifest.json', import.meta.url)));
  assert.ok(m.scenes.length >= 8);
  for (const s of m.scenes) {
    assert.ok(s.diffs.length >= 6 && s.diffs.length <= 12, s.id);
    for (const d of s.diffs) assert.ok(d.x >= 0 && d.x <= 1 && d.y >= 0 && d.y <= 1 && d.rx > 0.005 && d.rx < 0.2 && d.ry > 0.005 && d.ry < 0.2, s.id);
    assert.ok(fs.existsSync(new URL(`../public/spot/scenes/${s.id}/a.jpg`, import.meta.url)));
    assert.ok(fs.existsSync(new URL(`../public/spot/scenes/${s.id}/b.jpg`, import.meta.url)));
  }
});
