// 카트: 난이도별 보조 표와 자동 코너 브레이크 검사(브라우저 없이).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// public 폴더에는 type: module 이 없어 .js 가 CommonJS 로 읽힙니다. 임시 폴더에 .mjs 로 복사해 불러옵니다.
const dir = mkdtempSync(join(tmpdir(), 'kart-test-'));
const copy = (name) => {
  const src = readFileSync(new URL(`../public/kart/${name}.js`, import.meta.url), 'utf8').replace(/from '\.\/track\.js'/g, "from './track.mjs'");
  writeFileSync(join(dir, `${name}.mjs`), src);
};
copy('track');
copy('physics');
const { createTrack } = await import(pathToFileURL(join(dir, 'track.mjs')).href);
const { ASSIST, K, newKart, placeKart, stepKart, cornerBrake } = await import(pathToFileURL(join(dir, 'physics.mjs')).href);

test('쉬움이 보통보다, 보통이 어려움보다 넉넉하다', () => {
  for (const key of ['center', 'lane', 'wallKeep', 'yawMul']) {
    assert.ok(ASSIST.easy[key] >= ASSIST.normal[key], `easy>=normal ${key}`);
    assert.ok(ASSIST.normal[key] >= ASSIST.hard[key], `normal>=hard ${key}`);
  }
  assert.ok(ASSIST.easy.vmaxMul < ASSIST.normal.vmaxMul && ASSIST.normal.vmaxMul < ASSIST.hard.vmaxMul);
  assert.equal(ASSIST.hard.autoBrake, 0);
  assert.equal(ASSIST.hard.vmaxMul, 1);
});

test('어려움은 최고 속도 그대로, 쉬움은 낮다', () => {
  const track = createTrack();
  const top = (level) => {
    const k = newKart(0, 0, 0, 0);
    placeKart(k, track, 5, 0, 46);
    k.assist = ASSIST[level];
    for (let i = 0; i < 40; i++) stepKart(k, { steer: 0, gas: 1, brake: 0 }, 1 / 60, track, {});
    return k.vf;
  };
  assert.ok(top('hard') > top('easy') + 3);
  assert.ok(top('hard') <= K.VMAX * 1.01);
});

test('자동 코너 브레이크: 어려움(0)은 끄고, 천천히 가면 안 건다', () => {
  const track = createTrack();
  const k = newKart(0, 0, 0, 0);
  placeKart(k, track, 5, 0, 0);
  k.vf = 40;
  assert.equal(cornerBrake(k, track, 0), false);
  k.vf = 5;
  assert.equal(cornerBrake(k, track, ASSIST.easy.autoBrake), false);
});

// ---------- 화면 분할(최대 9명) ----------
copy('layout');
const { splitCells, gridOf, gridSpot, MAX_VIEWS } = await import(pathToFileURL(join(dir, 'layout.mjs')).href);

test('사람 수별 분할: 1, 2x1, 2x2, 3x2, 3x3 이고 남는 칸은 순위판', () => {
  const expect = { 1: [1, 1, false], 2: [2, 1, false], 3: [2, 2, true], 4: [2, 2, false], 5: [3, 2, true], 6: [3, 2, false], 7: [3, 3, true], 8: [3, 3, true], 9: [3, 3, false] };
  assert.equal(MAX_VIEWS, 9);
  for (const [n, [c, r, hasBoard]] of Object.entries(expect)) {
    assert.deepEqual(gridOf(+n), [c, r], `grid ${n}`);
    const { players, board } = splitCells(+n, 1601, 901);
    assert.equal(players.length, +n);
    assert.equal(Boolean(board), hasBoard, `board ${n}`);
  }
});

test('칸이 화면을 빈틈·겹침 없이 덮는다(홀수 픽셀 포함)', () => {
  for (let n = 1; n <= 9; n++) {
    for (const [W, H] of [[1600, 900], [1601, 901], [1366, 768], [1920, 1080]]) {
      const { players, board } = splitCells(n, W, H);
      const rects = board ? [...players, board] : players;
      let area = 0;
      for (const [x, y, w, h] of rects) {
        assert.ok(w > 0 && h > 0 && x >= 0 && y >= 0 && x + w <= W && y + h <= H, `n=${n} ${W}x${H}`);
        area += w * h;
      }
      assert.equal(area, W * H, `n=${n} ${W}x${H} 넓이`);
      for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
        const [a, b] = [rects[i], rects[j]];
        const overlap = a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
        assert.ok(!overlap, `n=${n} 칸 ${i}·${j} 겹침`);
      }
    }
  }
});

test('7명이면 순위판이 마지막 줄 남은 두 칸을 이어 쓴다', () => {
  const { players, board } = splitCells(7, 1500, 900);
  assert.deepEqual(players[6], [0, 600, 500, 300]);
  assert.deepEqual(board, [500, 600, 1000, 300]);
  assert.deepEqual(splitCells(8, 1500, 900).board, [1000, 600, 500, 300]);
  assert.equal(splitCells(12, 1500, 900).players.length, 9, '9명이 끝');
});

test('9대 출발 격자: 모두 곧은 직선 위 도로 안, 서로 겹치지 않는다', () => {
  const track = createTrack();
  const front = track.at(gridSpot(0).s).th;
  const ks = [];
  for (let g = 0; g < MAX_VIEWS; g++) {
    const { s, d } = gridSpot(g);
    assert.ok(s < 0, `${g} 출발선 뒤`);
    assert.ok(Math.abs(d) + 1 < track.halfW, `${g} 도로 안`);
    assert.ok(Math.abs(track.at(s).th - front) < 0.05, `${g} 직선 위(방향 차 ${track.at(s).th - front})`);
    const k = newKart();
    placeKart(k, track, s, d, 0);
    ks.push(k);
  }
  assert.ok(gridSpot(MAX_VIEWS - 1).s > -45, '맨 뒤가 너무 멀지 않음');
  for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < ks.length; j++) {
    assert.ok(Math.hypot(ks[i].x - ks[j].x, ks[i].z - ks[j].z) > 3, `${i}·${j} 간격`);
  }
});
