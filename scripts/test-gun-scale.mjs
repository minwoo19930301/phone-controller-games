// 좀비 건 아케이드: 인원(1~10명)에 따른 난이도 값(public/gun/scale.mjs) 검사.
// 목표는 10명일 때 한 사람 몫(잡을 좀비·받는 피해)이 혼자 할 때와 비슷한 것. 1명 값은 예전과 같아야 합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { scaleFor, pickBiteTargets, biteable, MAX_N } from '../public/gun/scale.mjs';

// 예전(8명까지) 공식: 1명 값 비교용
const old = (n) => ({ k: 0.6 + 0.16 * n, max: Math.max(6, Math.min(22, 5 + n * 2)), interval: Math.max(0.45, Math.min(1.15, 1.15 - 0.08 * n)), bossHp: 700 + 220 * n, coreNeed: 120 + 20 * n });
const close = (a, b, eps = 0.011) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);

test('1명 값은 예전 그대로', () => {
  const s = scaleFor(1);
  const o = old(1);
  close(s.k, o.k);
  assert.equal(s.max, o.max);
  close(s.interval, o.interval);
  assert.equal(s.bossHp, o.bossHp);
  assert.equal(s.coreNeed, o.coreNeed);
  assert.equal(s.hp, 1);
  assert.equal(s.aim, 1);
  assert.equal(s.revive, 1);
  assert.equal(s.bruteHits, 1);
  assert.equal(s.addsPer, 2);
  assert.equal(s.addsCap, 9);
  close(s.addsEvery, 1);
});

test('인원은 1~10명으로 자름', () => {
  assert.equal(MAX_N, 10);
  assert.equal(scaleFor(0).n, 1);
  assert.equal(scaleFor(undefined).n, 1);
  assert.equal(scaleFor(14).n, 10);
  assert.deepEqual(scaleFor(14), scaleFor(10));
});

test('값이 인원에 따라 한 방향으로만 바뀜', () => {
  for (let n = 2; n <= MAX_N; n++) {
    const a = scaleFor(n - 1);
    const b = scaleFor(n);
    assert.ok(b.k > a.k && b.hp > a.hp && b.bossHp > a.bossHp && b.coreNeed > a.coreNeed, `n=${n} 늘어남`);
    assert.ok(b.max >= a.max && b.interval <= a.interval && b.aim <= a.aim && b.addsEvery < a.addsEvery, `n=${n}`);
  }
});

test('10명일 때 한 사람 몫이 혼자와 비슷함(잡을 체력 70~130%)', () => {
  const s1 = scaleFor(1);
  const s10 = scaleFor(10);
  // 웨이브 체력 총량 = 마릿수 × 체력. 한 사람 몫 = 총량 / n
  const per1 = s1.k * s1.hp;
  const per10 = (s10.k * s10.hp) / 10;
  const r = per10 / per1;
  assert.ok(r > 0.7 && r < 1.3, `웨이브 한 사람 몫 ${r.toFixed(2)}`);
  const boss = s10.bossHp / 10 / s1.bossHp;
  assert.ok(boss > 0.6 && boss < 1.3, `보스 한 사람 몫 ${boss.toFixed(2)}`);
  // 예전 공식은 10명(8명으로 잘림)에서 한 사람 몫이 1/4 남짓이었음
  assert.ok(old(8).k / 10 / old(1).k < 0.3);
});

test('조준 보조는 0.4 아래로 안 내려가고, 6명부터 덩치가 둘을 침', () => {
  close(scaleFor(10).aim, 0.4);
  assert.equal(scaleFor(5).bruteHits, 1);
  assert.equal(scaleFor(6).bruteHits, 2);
  assert.equal(scaleFor(6).revive, 0.8);
  assert.ok(scaleFor(10).max <= 32);
  assert.ok(scaleFor(10).interval >= 0.35);
});

test('무는 사람: 오래전에 맞은 사람부터, 서로 다른 사람', () => {
  const ps = [{ id: 1, lastHurt: 5 }, { id: 2, lastHurt: 1 }, { id: 3 }, { id: 4, lastHurt: 3 }];
  assert.deepEqual(pickBiteTargets(ps, 1).map((p) => p.id), [3]);
  assert.deepEqual(pickBiteTargets(ps, 2).map((p) => p.id), [3, 2]);
  assert.equal(pickBiteTargets(ps, 9).length, 4);
  assert.equal(pickBiteTargets([], 2).length, 0);
  // 10명이 돌아가며 맞으면 100번 물어 한 사람당 정확히 10번
  const team = Array.from({ length: 10 }, (_, i) => ({ id: i }));
  const hits = new Map();
  for (let t = 0; t < 100; t++) {
    const [p] = pickBiteTargets(team, 1);
    p.lastHurt = t;
    hits.set(p.id, (hits.get(p.id) || 0) + 1);
  }
  assert.deepEqual([...hits.values()], Array(10).fill(10));
});

test('막 들어온 사람은 보호 시간 동안 물리지 않음', () => {
  const list = [{ safeUntil: 13 }, {}];
  assert.deepEqual(biteable(list, 12), [list[1]]);
  assert.deepEqual(biteable(list, 13), list);
});
