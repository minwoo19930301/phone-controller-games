import test from 'node:test';
import assert from 'node:assert/strict';
import { muzzleGain, attackProgress } from '../public/gun/feedback.mjs';
import { BITE_POINT, stepAttack, stepBoss } from '../public/gun/scale.mjs';

test('총구 빛은 한 번 번쩍이고 프레임 속도와 무관하게 사라짐', () => {
  assert.equal(muzzleGain(0), 1);
  for (const hz of [20, 30, 60, 90, 120]) {
    let previous = 1;
    for (let i = 1; i < hz / 5; i++) {
      const next = muzzleGain(i / hz);
      assert.ok(next >= 0 && next <= previous);
      previous = next;
    }
    assert.equal(previous, 0);
  }
  assert.equal(muzzleGain(3 / 60), muzzleGain(6 / 120));
});

test('실제 공격 판정에 맞춰 경고가 차고 물고 나면 다음 주기까지 사라짐', () => {
  const z = { state: 'attack', kind: 'walker', swing: true, atkT: 0, biteDone: false };
  assert.equal(attackProgress(z), 0);
  assert.equal(stepAttack(z, BITE_POINT / 2, 1), false);
  assert.equal(attackProgress(z), .5);
  assert.equal(stepAttack(z, BITE_POINT / 2, 1), true);
  assert.equal(attackProgress(z), null);
  assert.equal(stepAttack(z, 1 - BITE_POINT, 1), false);
  assert.equal(attackProgress(z), 0);
});

test('연습, 대기, 걸어오는 중, 피격으로 휘청일 때는 공격 예고를 하지 않음', () => {
  const z = { state: 'attack', kind: 'runner', swing: true, atkT: .2, biteDone: false };
  for (const idle of [{ practice: true }, { swing: false }, { state: 'walk' }, { state: 'dying' }, { stagger: .2 }]) {
    assert.equal(attackProgress({ ...z, ...idle }), null);
  }
});

test('보스가 실제로 힘을 모을 때만 경고하고 코어를 맞혀 저지하면 즉시 해제', () => {
  const z = { state: 'attack', kind: 'boss', hp: 500, maxHp: 500, phase: 0, cool: .01, chargeT: 0, charge: 0, coreDmg: 0, stunned: 0 };
  assert.equal(attackProgress(z), null);
  assert.equal(stepBoss(z, .02, 1, 'hard'), 'charge');
  stepBoss(z, .25, 1, 'hard');
  assert.ok(attackProgress(z) > 0);
  z.coreDmg = 1000;
  assert.equal(stepBoss(z, .01, 1, 'hard'), 'blocked');
  assert.equal(attackProgress(z), null);
});
