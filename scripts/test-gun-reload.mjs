// 좀비 건 장전 동작(public/play/gun/reload.mjs): 만든 센서 흔적으로, 겨누는 중에는 안 걸리고 까딱 동작은 잡히는지.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDipDetector } from '../public/play/gun/reload.mjs';

const RANGE = { easy: 10, normal: 11, hard: 17 };
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const ease = (u) => u * u * (3 - 2 * u);
/** segments: [목표 높이(도), 걸리는 ms] 를 이어 붙인 흔적에 손떨림·방아쇠 흔들림을 얹습니다. */
function trace(segments, { hz = 30, start = 0, noise = 1, jolt = 0, rand = seeded(1) } = {}) {
  const out = [];
  let t = 0;
  let from = start;
  let joltUntil = 0;
  let joltBy = 0;
  for (const [to, ms] of segments) {
    const t0 = t;
    while (t < t0 + ms) {
      if (jolt && t > joltUntil && rand() < 0.08) {
        joltUntil = t + 90;
        joltBy = -jolt * rand();
      }
      const p = from + (to - from) * ease(Math.min(1, (t - t0) / ms));
      out.push({ t, p: p + (rand() - 0.5) * 2 * noise + (t < joltUntil ? joltBy : 0) });
      t += 1000 / hz;
    }
    from = to;
  }
  return out;
}
function count(tr, rangeY) {
  const d = createDipDetector();
  return tr.filter((s) => d.push(s.t, s.p, rangeY) === 'reload').length;
}

test('겨누기(화면 끝에서 끝까지 빠르게, 지나침·방아쇠 흔들림)는 장전이 아님', () => {
  for (const [diff, r] of Object.entries(RANGE)) {
    for (const hz of [20, 30, 60]) {
      const rand = seeded(hz + r);
      const seg = [];
      // 2분 동안 화면 안팎(끝보다 6도 지나침)을 휙휙
      for (let ms = 0; ms < 120000;) {
        const d = 90 + rand() * 400;
        seg.push([(rand() * 2 - 1) * (r + 6), d]);
        ms += d;
      }
      assert.equal(count(trace(seg, { hz, noise: 1.5, jolt: 7, rand }), r), 0, `${diff} ${hz}Hz`);
      // 위 끝과 아래 끝을 가장 빠르게 오가기
      const sweep = [];
      for (let i = 0; i < 60; i++) sweep.push([i % 2 ? r + 5 : -(r + 5), 140]);
      assert.equal(count(trace(sweep, { hz, jolt: 6 }), r), 0, `${diff} ${hz}Hz 왕복`);
    }
  }
});

test('까딱 내렸다 올리면 한 번만 장전(깊이·빠르기 여러 가지)', () => {
  for (const r of Object.values(RANGE)) {
    for (const hz of [20, 30, 60]) {
      let ok = 0;
      let total = 0;
      for (const depth of [45, 55, 70, 85]) {
        for (const ms of [140, 200, 280, 360]) {
          for (const from of [-r * 0.6, 0, r * 0.8]) {
            total += 1;
            const n = count(trace([[from, 500], [-depth, ms], [-depth, 60], [from, ms], [from, 600]], { hz, start: from }), r);
            assert.ok(n <= 1, '두 번 걸리면 안 됨');
            ok += n;
          }
        }
      }
      assert.ok(ok / total >= 0.97, `${hz}Hz 인식 ${ok}/${total}`);
    }
  }
});

test('폰을 내려놓기(돌아오지 않음)·천천히 내렸다 올리기·얕은 까딱은 장전이 아님', () => {
  for (const r of Object.values(RANGE)) {
    assert.equal(count(trace([[0, 500], [-75, 250], [-75, 3000], [0, 600]]), r), 0, '내려놓기');
    assert.equal(count(trace([[0, 500], [-60, 1600], [0, 1600]]), r), 0, '천천히');
    assert.equal(count(trace([[0, 500], [-22, 180], [0, 180], [0, 600]]), r), 0, '얕게');
  }
});

test('연달아 두 번 까딱하면 두 번', () => {
  const seg = [[0, 400], [-60, 220], [0, 220], [0, 900], [-60, 220], [0, 220], [0, 400]];
  assert.equal(count(trace(seg), 17), 2);
});

test('잠금이나 센서 공백 이후 첫 샘플은 이전에 내린 총구의 장전 동작을 완성하지 않음', () => {
  for (const r of Object.values(RANGE)) {
    for (const gap of [751, 3000, 60000]) {
      const dip = createDipDetector();
      dip.push(0, 0, r);
      dip.push(120, -42, r);
      assert.equal(dip.push(120 + gap, 0, r), null);
      dip.push(240 + gap, -48, r);
      assert.equal(dip.push(380 + gap, -5, r), 'reload');
    }
  }
});

import { bindPress } from '../public/play/gun/trigger.mjs';

test('길게 누르기와 합성 click은 추가 발사하지 않고, 빠른 개별 탭은 모두 전달', async () => {
  const button = new EventTarget();
  const classes = new Set();
  button.classList = { add: (c) => classes.add(c), remove: (c) => classes.delete(c) };
  let shots = 0;
  bindPress(button, () => { shots++; });
  const press = (key = 0) => button.dispatchEvent(Object.assign(new Event('pointerdown'), { button: key }));
  const release = () => {
    button.dispatchEvent(new Event('pointerup'));
    button.dispatchEvent(new Event('click'));
  };
  press();
  await new Promise((resolve) => setTimeout(resolve, 400));
  release();
  assert.equal(shots, 1);
  assert.ok(!classes.has('on'));
  for (let i = 0; i < 11; i++) { press(); release(); }
  press(2);
  assert.equal(shots, 12);
});

test('두 손가락 입력은 각각 한 발, 취소·잠금 후 이전 누름이나 떼기가 새 입력을 만들지 않음', () => {
  const button = new EventTarget();
  const classes = new Set();
  button.classList = { add: c => classes.add(c), remove: c => classes.delete(c) };
  let shots = 0;
  const reset = bindPress(button, () => shots++);
  const emit = (type, pointerId) => button.dispatchEvent(Object.assign(new Event(type), { pointerId, button: 0 }));
  emit('pointerdown', 1);
  emit('pointerdown', 2);
  emit('pointercancel', 1);
  assert.ok(classes.has('on'));
  emit('pointerdown', 2);
  assert.equal(shots, 2);
  reset();
  assert.ok(!classes.has('on'));
  emit('pointerup', 2);
  emit('click', 2);
  assert.equal(shots, 2);
  emit('pointerdown', 2);
  assert.equal(shots, 3);
  emit('lostpointercapture', 2);
  assert.ok(!classes.has('on'));
});
