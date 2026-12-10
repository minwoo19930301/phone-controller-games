// 버거 크루 일꾼 AI·하루 균형 시험(명세 12.2): node --test scripts/test-burger-ai.mjs
// 봇만 일하는 하루를 여러 씨앗·인원으로 돌려 별·구매·놀림·끼임·첫 고용·이어서 영업을 봅니다.
// 그리고 리뷰 2 막힘(혼자 봇·자동 일꾼이 꽉 찬 랙 옆에서 버거를 든 채 남은 하루 내내 'hold')을 씨앗 1~20, 4분·6분으로 봅니다.
// 하루 결과는 한 번만 돌려 여러 시험이 같이 씁니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSim, DT } from '../public/burger/sim.mjs';
import { CFG } from '../public/burger/rules.mjs';

const bots = (n, profile = 'normal') => Array.from({ length: n }, (_, i) => ({ id: `b${i + 1}`, slot: i + 1, kind: 'bot', profile }));

// 하루 한 번(봇만). 걸음마다 겹침·장애물·'hold' 막힘을 같이 셈
const memo = new Map();
function botDay(n, seed, { diff = 'normal', len = 240, profile = 'normal', auto = false, carry = null } = {}) {
  const key = JSON.stringify([n, seed, diff, len, profile, auto, carry]);
  if (memo.has(key)) return memo.get(key);
  const workers = auto ? Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, slot: i + 1, kind: 'player' })) : bots(n, profile);
  const sim = createSim({ seed, dayLength: len, difficulty: diff, workers, carry });
  const S = sim.state;
  if (auto) for (const w of S.workers) sim.setAuto(w.id, true);
  const overlapT = new Map();
  let worstOverlap = 0, inBox = null, holdRun = {}, worstHold = 0, firstHire = null;
  const boxes = () => sim.layout().boxes;
  while (S.phase !== 'done') {
    for (const e of sim.step({})) if (e.type === 'buy' && firstHire === null && /^(cashier|runner)/.test(e.upgrade)) firstHire = S.t / len;
    for (const w of S.workers) for (const bx of boxes()) if (!inBox && w.x > bx[0] - 0.3 && w.x < bx[1] + 0.3 && w.z > bx[2] - 0.3 && w.z < bx[3] + 0.3) inBox = `${w.id} ${w.x.toFixed(2)},${w.z.toFixed(2)}`;
    for (let i = 0; i < S.workers.length; i++) for (let j = i + 1; j < S.workers.length; j++) {
      const a = S.workers[i], b = S.workers[j], k = `${a.id}|${b.id}`;
      const t = 0.68 - Math.hypot(a.x - b.x, a.z - b.z) > 0.15 ? (overlapT.get(k) || 0) + DT : 0;
      overlapT.set(k, t); worstOverlap = Math.max(worstOverlap, t);
    }
    // 막힘: 'hold' 인 채로, 줄·랙 버거가 있는데 아무도 안 지키는 계산대가 있는 시간이 이어짐
    const open = S.registers.some((r) => r.open && r.queue.length && r.rack.length && !r.staffed);
    for (const w of S.workers) {
      holdRun[w.id] = w.task && w.task.type === 'hold' && open ? (holdRun[w.id] || 0) + DT : 0;
      worstHold = Math.max(worstHold, holdRun[w.id]);
    }
    if (S.steps > 30 * (len + 60)) throw new Error('하루가 안 끝남');
  }
  const r = { sim, S, s: sim.summary(), worstOverlap, inBox, worstHold, firstHire };
  memo.set(key, r);
  return r;
}
const badRatio = (s) => { const bad = s.angry + CFG.TURNAWAY_W * s.turnedAway; return bad / Math.max(1, s.servedCustomers + bad); };
const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;

// ===== 12.2.1 봇 하루: 별 2~3, 3번 이상 삼, 화난 비율 0.35 아래 =====
for (const n of [1, 2, 3, 4, 5, 8]) {
  test(`12.2.1 봇 ${n}명 하루(보통 4분, 씨앗 1~5): 별 2~3, 구매 3번 이상, 놓친 비율 0.35 아래`, () => {
    for (let seed = 1; seed <= 5; seed++) {
      const { s } = botDay(n, seed);
      assert.ok(s.stars >= 2, `N ${n} 씨앗 ${seed}: 별 ${s.stars} (매출/목표 ${s.ratio.toFixed(2)})`);
      assert.ok(s.purchases >= 3, `N ${n} 씨앗 ${seed}: 산 것 ${s.purchases}`);
      assert.ok(badRatio(s) < CFG.ANGRY_CAP, `N ${n} 씨앗 ${seed}: 놓친 비율 ${badRatio(s).toFixed(2)}`);
    }
  });
}

// ===== 12.2.2 난이도 순서 =====
test('12.2.2 쉬움 매출/목표 ≥ 보통 ≥ 어려움(N 1·4, 씨앗 1~3 평균)', () => {
  for (const n of [1, 4]) {
    const r = (d) => avg([1, 2, 3].map((seed) => botDay(n, seed, { diff: d }).s.ratio));
    const e = r('easy'), m = r('normal'), h = r('hard');
    assert.ok(e >= m - 1e-9 && m >= h - 1e-9, `N ${n}: 쉬움 ${e.toFixed(2)} 보통 ${m.toFixed(2)} 어려움 ${h.toFixed(2)}`);
  }
});

// ===== 12.2.3 서툰 봇 =====
test('12.2.3 서툰 봇(씨앗 1~5): N 1·3·8 쉬움·보통 별 1개 이상, N 3 쉬움 별 2개', () => {
  for (const n of [1, 3, 8]) for (const diff of ['easy', 'normal']) for (let seed = 1; seed <= 5; seed++) {
    const { s } = botDay(n, seed, { diff, profile: 'clumsy' });
    assert.ok(s.stars >= 1, `서툰 N ${n} ${diff} 씨앗 ${seed}: 별 ${s.stars} (${s.ratio.toFixed(2)})`);
    if (n === 3 && diff === 'easy') assert.ok(s.stars >= 2, `서툰 N 3 쉬움 씨앗 ${seed}: 별 ${s.stars} (${s.ratio.toFixed(2)})`);
  }
});

// ===== 12.2.4 바쁨, 12.2.6 끼임 없음 =====
test('12.2.4·12.2.6 N 1·3·8(씨앗 1~5): 놀림+굶음 20 % 아래, 원천 고리 4명 이상 3초 넘게 없음, 150 m 이상 걸음, 장애물 안 없음, 0.15 m 넘는 겹침 1초 아래', () => {
  for (const n of [1, 3, 8]) for (let seed = 1; seed <= 5; seed++) {
    const { S, s, worstOverlap, inBox } = botDay(n, seed);
    assert.equal(inBox, null, `N ${n} 씨앗 ${seed}: 장애물 안 ${inBox}`);
    assert.ok(worstOverlap <= 1, `N ${n} 씨앗 ${seed}: 겹침 ${worstOverlap.toFixed(2)}s`);
    for (const v of Object.values(S.crowdMax)) assert.ok(v <= 3, `N ${n} 씨앗 ${seed}: 원천 고리에 4명 이상 ${v.toFixed(1)}s`);
    for (const w of S.workers) {
      if (w.kind === 'runner') continue;
      const st = s.perWorker[w.id];
      assert.ok(st.dist >= 150, `N ${n} 씨앗 ${seed} ${w.id}: ${st.dist.toFixed(0)} m`);
      const idle = (st.idleT + st.starvedT) / S.dayLength;
      assert.ok(idle < 0.2, `N ${n} 씨앗 ${seed} ${w.id}: 놀림+굶음 ${(idle * 100).toFixed(0)} %`);
    }
  }
});

// ===== 12.2.5 혼자 첫 고용 =====
test('12.2.5 혼자 봇(보통·쉬움 4분, 씨앗 1~10): 첫 고용이 하루 0.45 전', () => {
  for (const diff of ['normal', 'easy']) for (let seed = 1; seed <= 10; seed++) {
    const { firstHire } = botDay(1, seed, { diff });
    assert.ok(firstHire !== null && firstHire < 0.45, `${diff} 씨앗 ${seed}: 첫 고용 ${firstHire === null ? '없음' : firstHire.toFixed(2)}`);
  }
});

// ===== 12.2.7 러너·자동 =====
test('12.2.7 러너는 돈을 안 줍고·계산대를 안 지키고·안 사며, 자동 일꾼은 안 삼', () => {
  for (const n of [1, 4]) {
    const { S, s } = botDay(n, 2);
    const runners = S.workers.filter((w) => w.kind === 'runner');
    for (const w of runners) { const st = s.perWorker[w.id]; assert.equal(st.cash, 0); assert.equal(st.counter, 0); assert.equal(st.spent, 0); }
  }
  const { S } = botDay(1, 3, { auto: true });
  assert.equal(S.purchases, 0);
  assert.equal(S.workers[0].stats.spent, 0);
});

// ===== 12.2.8 2분·6분 =====
test('12.2.8 2분·6분 하루도 끝나고 마감은 15초 안', () => {
  for (const len of [120, 360]) for (const n of [1, 4]) {
    const { S } = botDay(n, 1, { len });
    assert.equal(S.phase, 'done');
    assert.ok(S.closingT <= CFG.CLOSE_GRACE + 1e-6, `${len}s N ${n}: 마감 ${S.closingT.toFixed(1)}s`);
  }
});

// ===== 12.2.9 이어서 영업 사흘 =====
test('12.2.9 혼자 사흘 이어서 영업(씨앗 1~5): 셋째 날까지 드라이브 스루나 두 번째 그릴을 5번 중 3번 이상', () => {
  let ok = 0;
  const notes = [];
  for (let seed = 1; seed <= 5; seed++) {
    let carry = null, owned = [];
    for (let d = 1; d <= 3; d++) {
      const { sim } = botDay(1, seed * 10 + d, { carry });
      carry = sim.carryOut();
      owned = carry.owned;
    }
    if (owned.includes('drive') || owned.includes('grill2')) ok++;
    notes.push(`${seed}:${owned.length}`);
  }
  assert.ok(ok >= 3, `셋째 날까지 ${ok}/5 (${notes.join(' ')})`);
});

// ===== 리뷰 2 막힘: 꽉 찬 랙 옆 'hold' =====
for (const mode of ['bot', 'auto']) {
  test(`리뷰 2 막힘: 혼자 ${mode === 'bot' ? '봇' : '자동 일꾼'}(보통·쉬움, 4분·6분, 씨앗 1~20)이 줄·랙 버거가 있는 빈 계산대를 두고 10초 넘게 기다리지 않음`, () => {
    for (const diff of ['normal', 'easy']) for (const len of [240, 360]) for (let seed = 1; seed <= 20; seed++) {
      const { worstHold, s } = botDay(1, seed, { diff, len, auto: mode === 'auto' });
      assert.ok(worstHold <= 10, `${diff} ${len}s 씨앗 ${seed}: ${worstHold.toFixed(1)}초 (별 ${s.stars})`);
      assert.ok(s.stars >= 1, `${diff} ${len}s 씨앗 ${seed}: 별 ${s.stars} (${s.ratio.toFixed(2)})`);
    }
  });
}
