// 네컷 사진관 칸 나누기 시험: 1~4명은 예전 칸 그대로, 5~10명은 칸이 n개·판 안·안 겹침·비율 적당, '모두 한 장'은 모두 한 번씩.
import test from 'node:test';
import assert from 'node:assert/strict';
import { splitRect, togetherCuts, sheetRows } from '../public/photobooth/layout.mjs';

// 예전(4명까지) splitRect 를 그대로 옮긴 것: 1~4 결과가 바뀌지 않았는지 비교합니다.
function oldSplit(r, n, gap = 10) {
  const R = (x, y, w, h) => ({ x, y, w, h });
  if (n <= 1) return [R(r.x, r.y, r.w, r.h)];
  const portrait = r.h >= r.w;
  const hw = (r.w - gap) / 2;
  const hh = (r.h - gap) / 2;
  if (n === 2) return portrait ? [R(r.x, r.y, r.w, hh), R(r.x, r.y + hh + gap, r.w, hh)] : [R(r.x, r.y, hw, r.h), R(r.x + hw + gap, r.y, hw, r.h)];
  if (n === 3) {
    return portrait
      ? [R(r.x, r.y, r.w, hh), R(r.x, r.y + hh + gap, hw, hh), R(r.x + hw + gap, r.y + hh + gap, hw, hh)]
      : [R(r.x, r.y, hw, r.h), R(r.x + hw + gap, r.y, hw, hh), R(r.x + hw + gap, r.y + hh + gap, hw, hh)];
  }
  return [R(r.x, r.y, hw, hh), R(r.x + hw + gap, r.y, hw, hh), R(r.x, r.y + hh + gap, hw, hh), R(r.x + hw + gap, r.y + hh + gap, hw, hh)];
}

// 실제 컷 크기: 포즈 미션 2×2 칸(세로), 세로 네컷 칸(가로)
const GRID_CUT = { x: 56, y: 56, w: (1200 - 112 - 28) / 2, h: (1800 - 56 - 264 - 28) / 2 };
const STRIP_CUT = { x: 64, y: 64, w: 800 - 128, h: (2400 - 64 - 300 - 26 * 3) / 4 };

test('1~4칸은 예전과 똑같다', () => {
  for (const cut of [GRID_CUT, STRIP_CUT]) for (let n = 1; n <= 4; n++) assert.deepEqual(splitRect(cut, n, 10), oldSplit(cut, n, 10));
});

test('5~10칸: n개, 컷 안, 안 겹침, 너무 납작하지 않음', () => {
  const eps = 1e-6;
  for (const cut of [GRID_CUT, STRIP_CUT]) {
    for (let n = 5; n <= 10; n++) {
      const rs = splitRect(cut, n, 10);
      assert.equal(rs.length, n, `n=${n}`);
      for (const r of rs) {
        assert.ok(r.w > 0 && r.h > 0);
        assert.ok(r.x >= cut.x - eps && r.y >= cut.y - eps && r.x + r.w <= cut.x + cut.w + eps && r.y + r.h <= cut.y + cut.h + eps, `n=${n} 컷 밖`);
        const asp = r.w / r.h;
        assert.ok(asp > 0.45 && asp < 2.2, `n=${n} 비율 ${asp.toFixed(2)}`);
      }
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        const a = rs[i];
        const b = rs[j];
        const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        assert.ok(ox <= eps || oy <= eps, `n=${n} ${i}·${j} 겹침`);
      }
    }
  }
});

test('세로 컷 10명은 3·3·2·2 줄', () => {
  const rs = splitRect(GRID_CUT, 10, 10);
  const rows = new Map();
  for (const r of rs) rows.set(Math.round(r.y), (rows.get(Math.round(r.y)) || 0) + 1);
  assert.deepEqual([...rows.values()], [3, 3, 2, 2]);
});

test('모두 한 장: 4명까지 예전처럼 돌아가며, 5명부터 모두 꼭 한 번', () => {
  assert.deepEqual(togetherCuts([1]), [[1], [1], [1], [1]]);
  assert.deepEqual(togetherCuts([1, 2]), [[1], [2], [1], [2]]);
  assert.deepEqual(togetherCuts([1, 2, 3]), [[1], [2], [3], [1]]);
  assert.deepEqual(togetherCuts([1, 2, 3, 4]), [[1], [2], [3], [4]]);
  assert.deepEqual(togetherCuts([]), [[null], [null], [null], [null]]);
  for (let n = 5; n <= 10; n++) {
    const slots = Array.from({ length: n }, (_, i) => i + 1);
    const cuts = togetherCuts(slots);
    assert.equal(cuts.length, 4);
    assert.deepEqual(cuts.flat().sort((a, b) => a - b), slots, `n=${n}`);
    const sizes = cuts.map((c) => c.length);
    assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, `n=${n} ${sizes}`);
    assert.ok(Math.max(...sizes) <= 3);
  }
  assert.deepEqual(togetherCuts([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]).map((c) => c.length), [3, 3, 2, 2]);
});

test('각자 네컷 판 줄 수', () => {
  assert.equal(sheetRows(1), 1);
  assert.equal(sheetRows(5), 1);
  assert.equal(sheetRows(6), 2);
  assert.equal(sheetRows(10), 2);
});

test('중간 합류: 각자·포즈는 남은 컷 모두, 모두 한 장은 남은 컷 중 한 컷', async () => {
  const { admitSlot } = await import('../public/photobooth/layout.mjs');
  const shots = () => [[1], [2], [1, 2], [2]].map((slots, cut) => ({ cut, slots }));
  const each = shots();
  assert.deepEqual(admitSlot('each', each, 2, 3).map((s) => s.cut), [2, 3]);
  assert.deepEqual(each.map((s) => s.slots), [[1], [2], [1, 2, 3], [2, 3]]);
  const together = shots();
  assert.deepEqual(admitSlot('together', together, 2, 3).map((s) => s.cut), [3]);
  assert.deepEqual(admitSlot('pose', shots(), 4, 3), []);
});
