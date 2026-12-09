// 골프·퍼팅 난이도 보정: 쉬움이 기본이고 가장 넉넉하며, 어려움은 예전 값 그대로입니다.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  levelOf, shapePower, shapeAngle, nominalSwing, swingDetect, strokeDetect, putt, limitPower,
  shapePutterSpeed, shapePutterFace, assistAim, FACE_SCALE, WIND_MAX
} from '../public/golf/assist.mjs';

test('unknown difficulty falls back to easy', () => {
  assert.equal(levelOf(undefined), 'easy');
  assert.equal(levelOf('normal'), 'normal');
  assert.equal(levelOf('nope'), 'easy');
});

test('hard keeps the old numbers', () => {
  assert.equal(shapePower(500, 1280, 'hard'), 500);
  assert.equal(shapeAngle(12, 'hard'), 12);
  assert.equal(FACE_SCALE.hard, 1);
  assert.equal(WIND_MAX.hard, 4.5);
  assert.deepEqual(swingDetect('hard', false), { back: -60, rate: 250, over: 25, resetD: 20, resetRate: 250, fidgetMs: 0, burst: 0 });
  assert.deepEqual(strokeDetect('hard'), { fwdRate: 25, minPeak: 20, travel: 1.5, rise: 0.8 });
  assert.equal(putt('hard').aim, 0);
  assert.equal(putt('hard').faceK, 0.88);
  assert.equal(putt('hard').cup, 1);
});

test('easy lifts a gentle swing and calms wrist error; normal sits in between', () => {
  const n7 = nominalSwing({ headKmh: 125, lengthM: 0.94 }) // 7번 아이언;
  assert.ok(n7 > 1200 && n7 < 1350, `7I nominal ${n7}`);
  const gentle = n7 * 0.3;
  assert.ok(shapePower(gentle, n7, 'easy') > shapePower(gentle, n7, 'normal'));
  assert.ok(shapePower(gentle, n7, 'normal') > gentle);
  assert.ok(Math.abs(shapePower(n7, n7, 'easy') - n7) < 1e-9, 'a nominal swing stays nominal');
  assert.ok(shapePower(n7 * 5, n7, 'easy') <= n7 * 1.3 + 1e-9, 'harder swings are capped');
  assert.equal(shapeAngle(2.5, 'easy'), 0);
  assert.ok(Math.abs(shapeAngle(30, 'easy')) < Math.abs(shapeAngle(30, 'normal')));
  assert.ok(Math.abs(shapeAngle(30, 'normal')) < Math.abs(shapeAngle(30, 'hard')));
});

test('full-swing detection is the same on every level (lower thresholds caught waggles)', () => {
  const [e, n, h] = ['easy', 'normal', 'hard'].map((l) => swingDetect(l, false));
  assert.deepEqual(e, h);
  assert.deepEqual(n, h);
  assert.equal(e.burst, 0);
  assert.ok(strokeDetect('easy').minPeak < strokeDetect('hard').minPeak);
});

test('a wrist snap with a short backswing does not fly full distance', () => {
  const sw = nominalSwing({ headKmh: 105, lengthM: 0.89 }); // 샌드웨지 정도
  const snap = limitPower(sw * 2.5, sw, 55); // 회전은 2.5배로 튀었지만 백스윙 55도
  assert.ok(snap <= sw * 0.5 + 1e-9, `snap ${snap / sw}`);
  const full = limitPower(sw * 2.5, sw, 170); // 큰 백스윙이어도 보통 세기의 1.1배까지
  assert.ok(full <= sw * 1.1 + 1e-9 && full > sw);
  assert.equal(limitPower(sw * 0.8, sw, 170), sw * 0.8, 'a normal full swing is untouched');
  assert.equal(limitPower(sw * 0.8, sw, 0), sw * 0.8, 'no backswing info, no backswing cap');
  assert.ok(limitPower(sw * 0.9, sw, 105) < sw * 0.9, 'a half swing is capped at about 0.8');
});

test('putting: magnet pulls toward the ideal speed, hard does not', () => {
  assert.equal(shapePutterSpeed(1, 2, 'hard'), 1);
  const easy = shapePutterSpeed(1, 2, 'easy');
  assert.ok(easy > 1 && easy < 2);
  assert.equal(shapePutterSpeed(10, 2, 'easy'), 10, 'a wild stroke is left alone');
  assert.equal(shapePutterFace(1.5, 'easy'), 0);
  assert.equal(shapePutterFace(20, 'easy'), 6);
  assert.equal(assistAim(3, 'hard'), 0);
  assert.equal(assistAim(3, 'easy'), 3);
  assert.ok(assistAim(3, 'normal') > 0 && assistAim(3, 'normal') < 3);
  assert.equal(assistAim(99, 'easy'), 25);
});

// ---------- 세기 보정 설정 · 퍼팅 각도 ----------
import {
  BOOST, BOOST_STEPS, DEFAULT_BOOST, boostOf, boostField, liftToward, assistSwingPower,
  PUTT_ANGLE_K, PUTT_BLEND, puttBack, puttRateFromAngle, blendPutterSpeed, assistPutterSpeed, POWER_FLOOR
} from '../public/golf/assist.mjs';

const near = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;

test('boost setting: four steps, unknown falls back to the default, default keeps the old easy floor', () => {
  assert.deepEqual(BOOST_STEPS, ['off', 'low', 'mid', 'high']);
  assert.equal(boostOf('nope'), DEFAULT_BOOST);
  assert.equal(boostOf(undefined), 'mid');
  assert.equal(BOOST.mid.swing, POWER_FLOOR.easy, 'the default does not make the default difficulty weaker');
  const f = boostField();
  assert.equal(f.key, 'boost');
  assert.equal(f.default, 'mid');
  assert.deepEqual(f.options.map((o) => o.value), BOOST_STEPS);
  assert.deepEqual(f.options.map((o) => o.label), ['끔', '약하게', '보통', '강하게']);
});

test('liftToward is continuous, only lifts the weak side and never overshoots', () => {
  assert.equal(liftToward(0.3, 1, 0), 0.3);
  assert.ok(near(liftToward(0.3, 1, 0.5), 0.65));
  assert.equal(liftToward(1.4, 1, 0.9), 1.4, 'stronger than expected is untouched');
  assert.equal(liftToward(1, 1, 0.9), 1);
  let prev = -1;
  for (let v = 0; v <= 1.5; v += 0.01) {
    const out = liftToward(v, 1, 0.7);
    assert.ok(out > prev, `increasing at ${v}`);
    assert.ok(out <= Math.max(1, v) + 1e-12);
    prev = out;
  }
});

test('full swing: speed drives power smoothly; the backswing cap still stops a wrist flick', () => {
  const n = nominalSwing({ headKmh: 125, lengthM: 0.94 });
  for (const step of BOOST_STEPS) {
    // 큰 백스윙: 30% → 130% 사이에서 계속 늘어납니다(예전에는 1.15배 이상이 모두 1.045배로 같았음).
    let prev = 0;
    for (let r = 0.3; r <= 1.3001; r += 0.05) {
      const p = assistSwingPower(n * r, n, 170, step) / n;
      assert.ok(p > prev + 1e-6, `${step} full backswing r=${r.toFixed(2)} ${p}`);
      prev = p;
    }
    // 반 스윙(75~120도)도 속도가 세기를 바꿉니다: 50% → 130% 엄격 증가(예전 기본은 상한에서 모두 같은 값)
    for (const back of [75, 90, 105, 120]) {
      prev = 0;
      for (let r = 0.5; r <= 1.3001; r += 0.05) {
        const p = assistSwingPower(n * r, n, back, step) / n;
        assert.ok(p > prev + 1e-6, `${step} back ${back} r=${r.toFixed(2)} ${p} <= ${prev}`);
        prev = p;
      }
    }
    // 가장 작은 백스윙(60도, 폰이 잡는 최소)과 그 아래: 손목 스냅은 0.5배에서 멈춥니다.
    for (const back of [40, 55, 60]) {
      prev = 0;
      for (let r = 0.2; r <= 2.5; r += 0.05) {
        const p = assistSwingPower(n * r, n, back, step) / n;
        assert.ok(p >= prev - 1e-12 && p <= 0.5 + 1e-9, `${step} small backswing ${back} r=${r.toFixed(2)} ${p}`);
        prev = p;
      }
    }
    assert.ok(assistSwingPower(n * 2.5, n, 55, step) <= n * 0.5 + 1e-9, 'flick');
    // 백스윙이 커지면 줄지 않습니다
    for (const r of [0.3, 0.7, 1.0, 1.5]) {
      prev = 0;
      for (let back = 40; back <= 200; back += 1) {
        const p = assistSwingPower(n * r, n, back, step) / n;
        assert.ok(p >= prev - 1e-12, `${step} r ${r} back ${back}`);
        prev = p;
      }
    }
  }
  assert.ok(near(assistSwingPower(n * 0.3, n, 170, 'off'), n * 0.3), 'off leaves a weak full swing alone');
  assert.ok(near(assistSwingPower(n * 0.3, n, 170, 'mid'), shapePower(n * 0.3, n, 'easy')), 'mid = old easy at full backswing');
  assert.ok(near(assistSwingPower(n * 1.3, n, 170, 'mid') / n, 1.09), '130% → 1.09 (old easy 1.045)');
  assert.ok(near(assistSwingPower(n * 0.5, n, 0, 'off'), n * 0.5), 'no backswing info, no cap');
  // 큰 백스윙(150도 이상)과 백스윙 정보가 없을 때 기본(보통)은 예전 쉬움보다 약하지 않습니다.
  // 반 스윙은 일부러 다릅니다: 예전에는 상한까지 끌어올려 속도와 상관없이 같았고, 이제는 느리면 덜 나갑니다.
  for (const back of [0, 150, 170, 200]) {
    for (let r = 0.2; r <= 1.0001; r += 0.05) {
      const now = assistSwingPower(n * r, n, back, 'mid');
      const old = limitPower(shapePower(n * r, n, 'easy'), n, back);
      assert.ok(now >= old - 1e-9, `back ${back} r ${r.toFixed(2)}: ${now / n} < old ${old / n}`);
    }
  }
  // 반 스윙이어도 끝까지 세게 휘두른 것은 예전과 같거나 더 나갑니다
  for (const back of [60, 80, 105, 120, 140]) {
    const now = assistSwingPower(n * 1.0, n, back, 'mid');
    const old = limitPower(shapePower(n * 1.0, n, 'easy'), n, back);
    assert.ok(now >= old - 1e-9, `back ${back} full speed`);
  }
});

const RD = Math.PI / 180;
const UNIT = RD * 0.9; // 퍼팅 게임: 도/초 → 퍼터 m/s

test('putting: backstroke angle estimate is about 22 degrees for a 10m flat putt', () => {
  assert.equal(PUTT_ANGLE_K, 8);
  assert.equal(puttRateFromAngle(10), 80);
  const putterFor = (d) => Math.sqrt(2 * 0.549 * d) / 1.2; // 평지 d m 에 필요한 퍼터 속도
  const backFor = (d) => putterFor(d) / UNIT / PUTT_ANGLE_K;
  assert.ok(backFor(10) > 20 && backFor(10) < 24, `10m ${backFor(10)}`);
  assert.ok(backFor(2) > 8 && backFor(2) < 12, `2m ${backFor(2)}`);
  assert.ok(backFor(10) < PUTT_BLEND.maxBack);
});

test('putting: old phones without back keep the gyro speed in the blend', () => {
  for (const back of [undefined, null, '', NaN, 'x']) assert.equal(blendPutterSpeed(1.234, back, UNIT), 1.234);
  assert.equal(puttBack(undefined), null);
  assert.equal(puttBack(0), 0, 'a sent 0 is a real zero backstroke, not a missing value');
  assert.equal(puttBack(-3), 0);
  assert.equal(puttBack(99), PUTT_BLEND.maxBack);
  // 예전 폰(back 없음)은 세기 보정을 다 받습니다
  assert.ok(near(assistPutterSpeed(0.5, 2, 'easy', 'mid', undefined), 1.25));
});

test('putting: blend leans on the angle and survives missing, weak or spiky gyro', () => {
  const a = puttRateFromAngle(20);
  assert.ok(near(blendPutterSpeed(a, 20), a), 'agreeing gyro gives the same value');
  assert.ok(near(blendPutterSpeed(0, 20), a), 'gyro missing → angle');
  assert.ok(near(blendPutterSpeed(NaN, 20), a), 'gyro NaN → angle');
  assert.ok(near(blendPutterSpeed(a * 5, 20), a * (0.6 + 0.4 * 1.8)), 'spike clipped to 1.8x then 40%');
  assert.ok(near(blendPutterSpeed(a * 0.1, 20), a * (0.6 + 0.4 * 0.6)), 'weak gyro clipped to 0.6x');
  assert.ok(near(blendPutterSpeed(a * 1.2, 20), a * 1.08), 'tempo still counts: faster stroke, a bit farther');
  assert.ok(near(blendPutterSpeed(a * 9, 200), blendPutterSpeed(a * 9, PUTT_BLEND.maxBack)), 'back is capped');
  // 백스트로크 없이 톡: 짧고, 자이로가 튀어도 한계가 있습니다
  const pop = blendPutterSpeed(3, 0, UNIT);
  assert.ok(pop <= puttRateFromAngle(PUTT_BLEND.floorBack) * UNIT * 0.4 * 1.8 + 1e-12, `pop ${pop}`);
  assert.ok(near(blendPutterSpeed(0, 20, UNIT), a * UNIT));
});

test('putting: final putter speed never drops when the backstroke or the gyro grows', () => {
  for (const ideal of [0.6, 1.7, 2.6]) {
    for (const level of ['easy', 'normal', 'hard']) {
      for (const step of BOOST_STEPS) {
        const fin = (g, b) => assistPutterSpeed(blendPutterSpeed(g, b, UNIT), ideal, level, step, b);
        for (let g = 0; g <= 3.0001; g += 0.2) {
          let prev = -1;
          for (let b = 0; b <= 40; b += 0.25) {
            const v = fin(g, b);
            assert.ok(v >= prev - 1e-12, `ideal ${ideal} ${level}/${step} gyro ${g.toFixed(1)} back ${b}: ${v} < ${prev}`);
            prev = v;
          }
        }
        for (const b of [0, 1, 3, 5, 8, 15, 25, 40]) {
          let prev = -1;
          // gyro 0 은 '자이로 없음'(각도만)이라 따로 봅니다. 폰은 0.05 아래를 보내지 않습니다.
          for (let g = 0.02; g <= 4; g += 0.02) {
            const v = fin(g, b);
            assert.ok(v >= prev - 1e-12, `ideal ${ideal} ${level}/${step} back ${b} gyro ${g.toFixed(2)}`);
            prev = v;
          }
        }
      }
    }
  }
});

test('putting: weak side is lifted by the boost step, never past ideal; soft still goes clearly shorter', () => {
  const ideal = 2;
  for (const level of ['easy', 'normal', 'hard']) {
    for (const step of BOOST_STEPS) {
      let prev = -1;
      for (let v = 0.05; v <= 8; v += 0.01) {
        const out = assistPutterSpeed(v, ideal, level, step);
        assert.ok(out >= prev - 1e-12, `${level}/${step} non-decreasing at ${v}`);
        assert.ok(Math.abs(out - prev) < 0.05 || prev < 0, `${level}/${step} no jump at ${v.toFixed(2)}: ${prev} → ${out}`);
        if (v < ideal) assert.ok(out <= ideal + 1e-12 && out >= v - 1e-12);
        prev = out;
      }
      // 일부러 약하게(이상 세기의 30%) 친 퍼팅은 거리(속도²)가 끝까지 친 것보다 확실히 짧습니다
      const r = assistPutterSpeed(ideal * 0.3, ideal, level, step) / ideal;
      assert.ok(r * r < 0.65, `${level}/${step} soft distance ratio ${r * r}`);
    }
  }
  assert.equal(assistPutterSpeed(0.5, 2, 'easy', 'off'), 0.5, 'off: weak putt untouched');
  assert.ok(near(assistPutterSpeed(0.5, 2, 'easy', 'mid'), 1.25));
  assert.ok(near(assistPutterSpeed(0.5, 2, 'easy', 'mid', 0), 1.25), 'a pop with no backstroke is lifted too (owner: weak putts were far too weak)');
  assert.ok(near(assistPutterSpeed(0.5, 2, 'easy', 'mid', 10), 1.25), 'a real backstroke: full lift');
  assert.equal(assistPutterSpeed(10, 2, 'easy', 'mid'), 10, 'a wild stroke is left alone');
  assert.ok(near(assistPutterSpeed(2.2, 2, 'easy', 'off'), shapePutterSpeed(2.2, 2, 'easy')), 'up to 1.2x the magnet is as before');
  assert.ok(assistPutterSpeed(3.5, 2, 'easy', 'off') < 3.5 && assistPutterSpeed(3.5, 2, 'easy', 'off') > 3.4, 'near hi the magnet has almost faded');
  assert.equal(assistPutterSpeed(3, 2, 'hard', 'mid'), 3);
});
