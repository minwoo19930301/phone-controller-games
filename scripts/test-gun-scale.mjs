// 좀비 건 아케이드 규칙(public/gun/scale.mjs)과 균형 시뮬레이션(scripts/test-gun-sim.mjs) 검사.
// 단발·수동 장전 기준으로 진행 웨이브, 승률, 숙련도와 인원에 따른 차이를 함께 봅니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  scaleFor, buildQueue, stepSpawn, makeWave, queued, damageOf, stepBoss, bossAdds, zombieStats,
  pickBiteTargets, biteable, DIFF, STATS, STOPS, MAX_N, MAX_ALIVE
} from '../public/gun/scale.mjs';
import { measure } from './test-gun-sim.mjs';

const fixed = () => 0.5;
const levels = ['easy', 'normal', 'hard'];

test('인원은 1~10명으로 자름', () => {
  assert.equal(MAX_N, 10);
  assert.equal(scaleFor(0).n, 1);
  assert.equal(scaleFor(undefined).n, 1);
  assert.deepEqual(scaleFor(14), scaleFor(10));
});

test('인원이 늘면 모든 값이 세지고, 마릿수×체력은 인원보다 빨리 늘어남', () => {
  for (let n = 2; n <= MAX_N; n++) {
    const a = scaleFor(n - 1);
    const b = scaleFor(n);
    assert.ok(b.k > a.k && b.hp > a.hp && b.speed > a.speed && b.bossHp > a.bossHp && b.coreNeed > a.coreNeed && b.biters >= a.biters, `n=${n}`);
    assert.ok(b.max >= a.max && b.interval <= a.interval && b.biteK < a.biteK && b.runnerShare >= a.runnerShare && b.phases >= a.phases && b.extraBrute >= a.extraBrute, `n=${n}`);
  }
  const t = scaleFor(10);
  assert.equal(t.max, 40, '화면에 한꺼번에 40마리까지');
  assert.ok(t.k * t.hp > 10 * scaleFor(1).k * scaleFor(1).hp);
  const count = (n) => buildQueue(4, n, 'normal', fixed).filter((k) => k !== '|').length;
  assert.ok(count(10) > 6 * count(1), `${count(1)} → ${count(10)}`);
});

test('웨이브는 몰아치기 사이에 숨 돌리는 틈이 있음', () => {
  const w = makeWave(6, 4, 'normal', 0, fixed);
  assert.equal(w.queue.filter((k) => k === '|').length, STOPS[6].surges - 1);
  const total = queued(w);
  let t = 0;
  let alive = 0;
  let spawned = 0;
  let longest = 0;
  let last = 0;
  while (w.queue.length && t < 300) {
    t += 0.05;
    if (stepSpawn(w, t, alive, fixed)) {
      spawned += 1;
      longest = Math.max(longest, t - last);
      last = t;
    }
    alive = 0;
  }
  assert.equal(spawned, total);
  assert.ok(longest >= 3, `틈 ${longest.toFixed(1)}초`);
});

test('첫 무리가 1초 안에 함께 등장하고, 꽉 차면 대기열과 다음 무리를 보존함', () => {
  for (const [n, totals] of [[1, [6, 8, 9]], [10, [47, 51, 58]]]) {
    const waves = levels.map((d) => makeWave(0, n, d, 10, fixed));
    assert.deepEqual(waves.map((w) => w.total), totals);
    for (const w of waves) {
      let live = 0;
      for (let frame = 0; frame <= 60; frame++) if (stepSpawn(w, 10 + frame / 60, live, fixed)) live++;
      assert.ok(live >= w.pack, `${n}명 선발대 ${live}/${w.pack}`);
      for (let t = 12; t <= 80; t++) if (stepSpawn(w, t, live, fixed)) live++;
      assert.equal(live, Math.min(w.max, w.total));
      assert.equal(queued(w), w.total - live);
      if (n === 10) {
        assert.equal(live, MAX_ALIVE);
        assert.equal(stepSpawn(w, 81, live, fixed), null);
        assert.ok(stepSpawn(w, 82, live - 1, fixed));
      }
    }
  }
});

test('작아진 실전 좀비만 4웨이브까지 체력 증가, 러너는 헤드샷 한 발', () => {
  for (const diff of levels) {
    for (let n = 1; n <= MAX_N; n++) {
      for (const kind of ['walker', 'runner']) {
        const range = zombieStats(kind, n, diff, 0, true, fixed);
        assert.equal(range.size, 1);
        assert.equal(range.hp, Math.round(STATS[kind].hp * DIFF[diff].hp));
        const wave = STOPS.map((_, i) => zombieStats(kind, n, diff, i, false, fixed));
        assert.ok(wave[0].size < 1);
        assert.ok(wave[3].hp > wave[0].hp);
        for (let i = 1; i < wave.length; i++) {
          assert.ok(wave[i].hp >= wave[i - 1].hp);
          assert.ok(wave[i].hp <= wave[3].hp);
        }
        if (kind === 'runner') assert.ok(wave[3].hp <= STATS.runner.head);
      }
      for (const kind of ['brute', 'boss']) assert.equal(zombieStats(kind, n, diff, 8).size, 1);
    }
  }
  const bullets = (i) => Math.ceil(zombieStats('walker', 1, 'hard', i).hp / STATS.walker.body);
  assert.equal(bullets(0), 3);
  assert.equal(bullets(3), 4);
});

test('보스의 정기 소환과 분노가 겹쳐도 생존 수 상한을 넘지 않음', () => {
  for (let n = 1; n <= MAX_N; n++) {
    const cap = scaleFor(n).addsCap;
    for (let live = 1; live <= MAX_ALIVE; live++) {
      const regular = bossAdds(n, false, live).length;
      assert.ok(regular <= Math.max(0, cap - live));
      const burst = bossAdds(n, true, live + regular).length;
      assert.ok(live + regular + burst <= MAX_ALIVE);
    }
    assert.equal(bossAdds(n, false, cap - 1).length, 1);
    assert.equal(bossAdds(n, true, MAX_ALIVE - 1).length, 1);
  }
});

test('보스는 인원이 많을수록 여러 번 화냄', () => {
  for (const [n, want] of [[1, 1], [10, 3]]) {
    const zb = { hp: 1000, maxHp: 1000, phase: 0, cool: 99, chargeT: 0, charge: 0, coreDmg: 0, stunned: 0 };
    let got = 0;
    for (zb.hp = 1000; zb.hp > 0; zb.hp -= 10) if (stepBoss(zb, 0.05, n, 'normal') === 'phase') got += 1;
    assert.equal(got, want, `${n}명`);
  }
});

test('난이도가 높을수록 좀비가 많고 튼튼하고 빠르며 자주 묾', () => {
  const [e, m, h] = [DIFF.easy, DIFF.normal, DIFF.hard];
  for (const [a, b] of [[e, m], [m, h]]) {
    for (const key of ['speed', 'count', 'hp', 'maxK', 'slam', 'dmg']) assert.ok(b[key] >= a[key], key);
    for (const key of ['bite', 'interval', 'hitbox', 'magnet', 'pull', 'snap', 'size']) assert.ok(b[key] <= a[key], key);
  }
  // 인원별 보정과 반올림을 마친 실제 편성과 체력을 확인합니다.
  for (let n = 1; n <= MAX_N; n++) {
    for (let i = 0; i < STOPS.length; i++) {
      const ordered = (f) => {
        const [a, b, c] = levels.map(f);
        assert.ok(a <= b && b <= c, `${n}명 W${i + 1} ${a}/${b}/${c}`);
      };
      ordered((diff) => makeWave(i, n, diff, 0, fixed).total);
      for (const kind of ['walker', 'runner']) ordered((diff) => zombieStats(kind, n, diff, i, false, fixed).hp);
    }
  }
});

test('한 번 물려 죽는 일은 없고, 뒤 웨이브가 더 약하지 않음', () => {
  for (const d of Object.keys(DIFF)) {
    assert.equal(DIFF[d].load.length, MAX_N);
    for (let n = 1; n <= MAX_N; n++) {
      for (let w = 0; w < STOPS.length; w++) {
        assert.ok(damageOf('walker', n, d, w) <= 22 && damageOf('brute', n, d, w) <= 40, `${d} ${n}명 ${w}`);
        if (w) assert.ok(damageOf('walker', n, d, w) >= damageOf('walker', n, d, w - 1));
      }
    }
  }
});

test('단발 사격 시뮬레이션에서 난이도별 진행 거리와 승률을 구분하고 팀 인원 효과를 제한', () => {
  const ns = [1, 4, 10];
  const got = {};
  for (const diff of ['easy', 'normal', 'hard']) got[diff] = ns.map((n) => measure({ diff, n, games: 250 }));
  const msg = JSON.stringify(got);
  for (let i = 0; i < ns.length; i++) {
    const easy = got.easy[i], normal = got.normal[i], hard = got.hard[i];
    assert.ok(easy.win > 0.12 && easy.win < 0.35 && easy.wave >= 6, msg);
    // 평균 팀은 보통과 어려움에서 모두 전멸할 수 있어, 어느 구간에서 막히는지도 비교합니다.
    assert.ok(normal.win < 0.08 && normal.wave >= 4 && normal.wave < 6, msg);
    assert.ok(hard.win < 0.03 && hard.wave >= 2 && hard.wave < 4, msg);
    assert.ok(easy.wave > normal.wave + 1 && normal.wave > hard.wave + 1, msg);
    const good = measure({ diff: 'normal', n: ns[i], skill: 'good', games: 120 });
    const expert = measure({ diff: 'hard', n: ns[i], skill: 'expert', games: 120 });
    assert.ok(good.win > normal.win + 0.05 && good.wave > normal.wave + 1.5, JSON.stringify({ normal, good }));
    assert.ok(expert.win > 0.03 && expert.win < 0.8 && expert.wave >= 6, JSON.stringify({ hard, expert }));
  }
  for (const list of Object.values(got)) for (let i = 1; i < list.length; i++) assert.ok(list[i].win <= list[i - 1].win + 0.06, msg);
});

test('가만히 있는 사람이 있으면 팀이 무너짐', () => {
  const team = { diff: 'normal', n: 4, games: 200, skill: 'good' };
  const all = measure(team).win;
  const idle = measure({ ...team, idle: 1 }).win;
  assert.ok(idle < all * 0.4, `${all} → ${idle}`);
  assert.equal(measure({ diff: 'easy', n: 1, games: 20, idle: 1 }).wave, 1);
});

test('무는 사람: 오래전에 맞은 사람부터, 서로 다른 사람', () => {
  const ps = [{ id: 1, lastHurt: 5 }, { id: 2, lastHurt: 1 }, { id: 3 }, { id: 4, lastHurt: 3 }];
  assert.deepEqual(pickBiteTargets(ps, 1).map((p) => p.id), [3]);
  assert.deepEqual(pickBiteTargets(ps, 2).map((p) => p.id), [3, 2]);
  assert.equal(pickBiteTargets(ps, 9).length, 4);
  assert.equal(pickBiteTargets([], 2).length, 0);
});

test('막 들어온 사람은 보호 시간 동안 물리지 않음', () => {
  const list = [{ safeUntil: 13 }, {}];
  assert.deepEqual(biteable(list, 12), [list[1]]);
  assert.deepEqual(biteable(list, 13), list);
});
