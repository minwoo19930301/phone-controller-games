// 버거 크루 시뮬레이션 단위 시험: node --test scripts/test-burger.mjs
// 규칙(나르기·굽기·조립·계산대·손님·돈·발판·업그레이드), 결정성, 보존(패티·버거·돈이 생기거나 사라지지 않음),
// 그리고 봇이 하루를 통째로 일하는 1·2·4·8인 하루를 봅니다. 숫자 조정은 .work/r6/burger/balance.mjs 보고로 합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSim, stepMovement, conservation, mulberry32, DT } from '../public/burger/sim.mjs';
import { CFG, DIFF, curve, arrivalStep, arrivalTick, priceOf, starTarget, starsFor, openAtStart, pm, sup } from '../public/burger/rules.mjs';
import { RING, ZONE, OBSTACLES, PADS, SPAWNS, staticLayout, findPath, navFree } from '../public/burger/layout.mjs';
import { createArrow, hintFor } from '../public/burger/guide.mjs';
import { kitchenView, MENU, EQUIPMENT, orderMenu, canPack } from '../public/burger/kitchen.mjs';

const bots = (n, profile = 'normal') => Array.from({ length: n }, (_, i) => ({ id: `b${i + 1}`, slot: i + 1, kind: 'bot', profile }));
const players = (n) => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, slot: i + 1, kind: 'player' }));
const W = (sim, id) => sim.state.workers.find((w) => w.id === id);
function place(w, x, z) { w.x = w.px = x; w.z = w.pz = z; w.vx = w.vz = 0; }
function run(sim, secs, inputs = {}, each) {
  const all = [];
  const n = Math.round(secs / DT);
  for (let i = 0; i < n && sim.state.phase !== 'done'; i++) {
    const ev = sim.step(typeof inputs === 'function' ? inputs(sim) : inputs);
    all.push(...ev);
    if (each) each(sim, ev);
  }
  return all;
}
// 스크립트 스틱: 길찾기 격자로 (x, z) 를 향해 끝까지 밉니다
function steer(sim, w, x, z) {
  const p = findPath(sim.nav, w.x, w.z, x, z)[0];
  const dx = p[0] - w.x, dz = p[1] - w.z, d = Math.hypot(dx, dz);
  if (d < 0.05) return { x: 0, y: 0 };
  return { x: dx / d, y: -dz / d };
}
const inRing = (w, id) => Math.hypot(w.x - RING[id].x, w.z - RING[id].z) <= RING[id].r;
function assertConserved(sim, where = '') {
  const c = conservation(sim.state);
  for (const k of ['patty', 'burger', 'money']) assert.ok(Math.abs(c[k].in - c[k].out) < 1e-6, `${k} 보존 깨짐 ${where}: ${JSON.stringify(c[k])}`);
  assert.ok(Math.abs(c.spent.workers - c.spent.drained) < 1e-6, `spent 합 ${JSON.stringify(c.spent)}`);
}

// ===== 1. 결정성 =====
test('같은 씨앗·같은 입력이면 3600걸음 뒤 해시가 같고, 씨앗이 다르면 다름', () => {
  const script = (sim) => ({ p1: { x: Math.sin(sim.state.steps / 40), y: Math.cos(sim.state.steps / 55) } });
  const mk = (seed) => createSim({ seed, dayLength: 240, difficulty: 'normal', workers: [...players(1), { id: 'b2', slot: 2, kind: 'bot' }, { id: 'b3', slot: 3, kind: 'bot' }] });
  const a = mk(7), b = mk(7), c = mk(8);
  for (let i = 0; i < 3600; i++) { a.step(script(a)); b.step(script(b)); c.step(script(c)); }
  assert.equal(a.hash(), b.hash());
  assert.notEqual(a.hash(), c.hash());
});
test('사람 한 명의 스틱을 바꿔도 손님 도착 시각·주문 크기 순서는 같음', () => {
  const arrivals = (stick) => {
    const sim = createSim({ seed: 3, dayLength: 240, difficulty: 'normal', workers: players(2) });
    const out = [];
    run(sim, 40, stick, (s, ev) => { for (const e of ev) if (e.type === 'cust_in' || e.type === 'cust_turnaway') { const c = s.state.customers.find((x) => x.id === e.customer); out.push([s.state.steps, c ? c.order : 0]); } });
    return out;
  };
  const still = arrivals({});
  const moving = arrivals((s) => ({ p1: { x: Math.cos(s.state.steps / 20), y: Math.sin(s.state.steps / 30) } }));
  assert.ok(still.length >= 3);
  assert.deepEqual(moving, still);
});

// ===== 3. 나르기 =====
test('고리 안에서 4개 옮기는 데 0.08 + 3 × 0.11 초(한 걸음 오차)', () => {
  const sim = createSim({ seed: 1, workers: players(1) });
  const w = W(sim, 'p1');
  sim.state.grills[0].timer = -100;
  place(w, RING.G1.x, RING.G1.z);
  const picks = [];
  run(sim, 1, {}, (s, ev) => { for (const e of ev) if (e.type === 'pick') picks.push(s.state.steps); });
  assert.equal(w.carry.owners.length, 4);
  assert.equal(picks.length, 4);
  const took = (picks[3] - 1) * DT; // 고리에 들어간 걸음(1번째 걸음)부터
  assert.ok(Math.abs(took - (0.08 + 3 * 0.11)) <= DT + 1e-9, `걸린 시간 ${took}`);
});
test('한 번에 한 종류만, 들 수 있는 수를 넘지 않음, 다른 종류면 들어갈 때마다 wrong 한 번', () => {
  const sim = createSim({ seed: 1, workers: players(1) });
  const w = W(sim, 'p1');
  place(w, RING.G1.x, RING.G1.z);
  run(sim, 3);
  assert.equal(w.carry.kind, 'patty');
  assert.equal(w.carry.owners.length, CFG.CARRY_LEVELS[0]);
  // 패티를 든 채 버거 나오는 곳: 아무것도 안 집고 wrong 한 번
  place(w, RING.A1out.x, RING.A1out.z);
  let ev = run(sim, 1);
  assert.equal(ev.filter((e) => e.type === 'wrong').length, 1);
  assert.equal(w.carry.kind, 'patty');
  // 계산대 고리: 들어갈 때마다 한 번
  place(w, RING.R1.x, RING.R1.z);
  ev = run(sim, 1);
  place(w, 0, 3); run(sim, 0.2);
  place(w, RING.R1.x, RING.R1.z);
  ev = ev.concat(run(sim, 1));
  assert.equal(ev.filter((e) => e.type === 'wrong' && e.ring === 'R1').length, 2);
});

// ===== 4. 그릴·조립 =====
function stationRate(n, setup, secs = 60) {
  const sim = createSim({ seed: 1, workers: players(n) });
  sim.state.workers.forEach((w, i) => place(w, -9.5 + i * 0.8, 6.0));
  if (setup) setup(sim);
  const g = sim.state.grills[0], isl = sim.state.islands[0];
  g.tray = 0; g.timer = 0; isl.out = []; isl.timer = 0;
  let patties = 0, burgers = 0;
  run(sim, secs, {}, (s, ev) => {
    for (const e of ev) { if (e.type === 'tray' && e.grill === 'G1') patties++; if (e.type === 'assemble' && e.island === 'A1') burgers++; }
    g.tray = 0; while (isl.inBin.length < 12) isl.inBin.push(0); isl.out = [];
  });
  return { patties, burgers };
}
test('그릴 하나 25장/분, 조립대 하나 33개/분(N=1), N=3 은 ×1.3, 센 불·빠른 손이 바꿈', () => {
  const r1 = stationRate(1);
  assert.ok(Math.abs(r1.patties - 25) <= 1, `패티 ${r1.patties}`);
  assert.ok(Math.abs(r1.burgers - 33) <= 1, `버거 ${r1.burgers}`);
  const r3 = stationRate(3);
  assert.ok(Math.abs(r3.patties - 25 * sup(3)) <= 1, `N=3 패티 ${r3.patties}`);
  const h1 = stationRate(1, (s) => s.debugGrant('heat1'));
  assert.ok(Math.abs(h1.patties - 25 / 0.75) <= 1, `센 불 ${h1.patties}`);
  const h2 = stationRate(1, (s) => { s.debugGrant('heat1'); s.debugGrant('heat2'); });
  assert.ok(Math.abs(h2.patties - 25 / 0.54) <= 1, `더 센 불 ${h2.patties}`);
  const a1 = stationRate(1, (s) => s.debugGrant('asm1'));
  assert.ok(Math.abs(a1.burgers - 33.3 / 0.72) <= 1.5, `빠른 손 ${a1.burgers}`);
  const a2 = stationRate(1, (s) => { s.debugGrant('asm1'); s.debugGrant('asm2'); });
  assert.ok(Math.abs(a2.burgers - 33.3 / 0.5) <= 1.5, `더 빠른 손 ${a2.burgers}`);
});
test('쟁반이 차면 그릴이 멈춤(10장)', () => {
  const sim = createSim({ seed: 1, workers: [] });
  run(sim, 60);
  assert.equal(sim.state.grills[0].tray, CFG.TRAY_CAP);
});

// ===== 5. 계산대 =====
test('계산대: 비면 안 팔고, 러너는 자리 지킴이 아님, 사람·계산원이면 0.3초에 하나, 값 = 개수 × 가격', () => {
  const sim = createSim({ seed: 1, workers: players(1) });
  const S = sim.state, R1 = S.registers[0];
  R1.rack.push(1, 1); S.count.openBurgers += 2;
  const p = W(sim, 'p1');
  run(sim, 2);
  assert.equal(S.sales, 0);
  sim.debugGrant('runner1');
  const rn = W(sim, 'runner1');
  place(rn, RING.R1.x, RING.R1.z);
  sim.step({});
  assert.equal(R1.staffed, false);
  place(rn, -9, 5.5);
  place(p, RING.R1.x, RING.R1.z);
  const ev = run(sim, 1.5);
  const takes = ev.filter((e) => e.type === 'take');
  assert.equal(takes.length, 2);
  assert.equal(S.sales, 2 * CFG.PRICE);
  assert.equal(p.stats.counter, 1);
  assert.equal(p.stats.served, 2); // 미리 놓은 버거 둘 다 주인이 slot 1
  assertConserved(sim);
});
test('계산원이 있으면 아무도 없어도 팔고, 치즈 두 장은 값을 8로', () => {
  const sim = createSim({ seed: 1, workers: [] });
  const S = sim.state;
  sim.debugGrant('cashier1'); sim.debugGrant('asm1'); sim.debugGrant('recipe');
  S.registers[0].rack.push(0, 0); S.count.openBurgers += 2;
  run(sim, 1.5);
  assert.equal(S.sales, 2 * CFG.RECIPE_PRICE);
  assertConserved(sim);
});

// ===== 6. 인내심 =====
test('기다림: 손님은 난이도별 인내 뒤 화나서 나감(쉬움 > 보통 > 어려움), 튜토리얼 손님은 첫 판매 전엔 안 나감', () => {
  const angryAt = {};
  for (const d of ['easy', 'normal', 'hard']) {
    const sim = createSim({ seed: 2, difficulty: d, dayLength: 240, workers: [] });
    run(sim, 100, {}, (s, ev) => { for (const e of ev) if (e.type === 'cust_angry' && e.customer === 2 && angryAt[d] == null) angryAt[d] = s.state.t; });
    assert.ok(sim.state.customers.some((c) => c.id === 1 && c.state === 'queue'), '튜토리얼 손님이 그대로');
  }
  assert.ok(Math.abs(angryAt.normal - (CFG.FIRST_ARRIVAL + DIFF.normal.patience)) < 0.1, `보통 ${angryAt.normal}`);
  assert.ok(Math.abs(angryAt.hard - (CFG.FIRST_ARRIVAL + DIFF.hard.patience)) < 0.1, `어려움 ${angryAt.hard}`);
  assert.ok(angryAt.easy > angryAt.normal && angryAt.normal > angryAt.hard);
});
test('넘침 자리에서도 인내가 줄고, 화난 손님의 버거는 상한을 넘어도 진열대로', () => {
  const sim = createSim({ seed: 2, difficulty: 'normal', dayLength: 240, workers: [] });
  const S = sim.state;
  S.pop = 40; // 손님을 몰아서 줄과 넘침 자리를 채움
  let overflowSeen = false;
  run(sim, 20, {}, (s) => { for (const c of s.state.customers) if (c.state === 'overflow' && c.patience < c.patienceMax - 1) overflowSeen = true; });
  assert.ok(overflowSeen, '넘침 자리 인내가 줄어야 함');
  const R1 = S.registers[0];
  while (R1.rack.length < R1.rackCap) R1.rack.push(0);
  const c2 = S.customers.find((c) => c.state === 'queue' && !c.tut);
  c2.gotOwners = [0]; c2.got = 1; c2.patience = 0.01;
  sim.step({});
  assert.equal(R1.rack.length, R1.rackCap + 1);
  assert.equal(c2.state, 'angry');
});

// ===== 7. 도착 =====
test('하루 곡선 적분은 1.0 ± 0.02, 1000일 도착 수는 λ 적분의 3 % 안', () => {
  let integ = 0;
  const K = 10000;
  for (let i = 0; i < K; i++) integ += curve((i + 0.5) / K) / K;
  assert.ok(Math.abs(integ - 1) <= 0.02, `적분 ${integ}`);
  const rng = mulberry32(12345);
  const day = 240, steps = Math.round(day / DT), base = 6.5;
  let count = 0;
  for (let d = 0; d < 1000; d++) for (let s = 0; s < steps; s++) if (arrivalStep(rng, base * curve(s / steps))) count++;
  const expect = 1000 * base * (day / 60) * integ;
  assert.ok(Math.abs(count - expect) / expect < 0.03, `도착 ${count} 기대 ${expect}`);
});

test('흔들린 일정 도착기(리뷰 2): 1000일 평균은 λ 적분의 3 % 안, 하루 손님 수는 95 % 이상이 적분의 ±8 % 안', () => {
  // 혼자 4분 보통 하루의 λ(분당 약 7.6명)를 곡선대로. 걸음마다 동전 던지기(arrivalStep)는 같은 시험에서 ±8 % 안이 절반 남짓
  const day = 240, steps = Math.round(day / DT), base = 7.6;
  let integ = 0;
  for (let s = 0; s < steps; s++) integ += (base * curve(s / steps) / 60) * DT;
  const rng = mulberry32(777);
  let total = 0, inside = 0, insideB = 0;
  for (let d = 0; d < 1000; d++) {
    const clock = { acc: 0, next: 0 };
    let n = 0, nb = 0;
    for (let s = 0; s < steps; s++) { if (arrivalTick(clock, rng, base * curve(s / steps))) n++; if (arrivalStep(rng, base * curve(s / steps))) nb++; }
    total += n;
    if (Math.abs(n - integ) / integ <= 0.08) inside++;
    if (Math.abs(nb - integ) / integ <= 0.08) insideB++;
  }
  assert.ok(Math.abs(total / 1000 - integ) / integ < 0.03, `평균 ${total / 1000} 적분 ${integ}`);
  assert.ok(inside >= 950, `±8 % 안 ${inside}/1000`);
  assert.ok(insideB < inside, `동전 던지기 ${insideB} 보다 좁아야 함`);
});

test('넘침 자리는 6곳이고 인내가 줄 선 손님보다 1.5배 빨리 줄어듦(리뷰 2)', () => {
  const sim = createSim({ seed: 3, difficulty: 'normal', dayLength: 240, workers: [] });
  const S = sim.state;
  S.pop = 40;
  let q = null, o = null;
  run(sim, 25, {}, (s) => {
    for (const c of s.state.customers) {
      if (!c.tut && c.state === 'queue' && !q) q = { c, p0: c.patience, t0: S.t };
      if (c.state === 'overflow' && !o) o = { c, p0: c.patience, t0: S.t };
    }
    assert.ok(s.state.overflow.length === CFG.OVERFLOW && s.state.customers.filter((c) => c.state === 'overflow').length <= CFG.OVERFLOW);
  });
  assert.ok(q && o, '줄과 넘침 자리 손님이 있어야 함');
  // 1초 동안 줄어든 양을 비교(넘침 손님은 그 사이 줄로 옮길 수 있어, 둘 다 그대로인 1초를 찾아 봄)
  let checked = false;
  for (let k = 0; k < 30 && !checked; k++) {
    const qc = S.customers.find((c) => !c.tut && c.state === 'queue'), oc = S.customers.find((c) => c.state === 'overflow');
    if (!qc || !oc) { run(sim, 0.5); continue; }
    const q0 = qc.patience, o0 = oc.patience;
    run(sim, 1);
    if (oc.state === 'overflow' && qc.state === 'queue') {
      const dq = q0 - qc.patience, dov = o0 - oc.patience;
      assert.ok(Math.abs(dov / dq - CFG.OVERFLOW_PATIENCE) < 0.05, `넘침 ${dov} 줄 ${dq}`);
      checked = true;
    }
  }
  assert.ok(checked, '줄·넘침 손님이 1초 동안 그대로인 때가 있어야 함');
});

// ===== 8. 발판 =====
function padSim(n = 1, wallet = 100) {
  const sim = createSim({ seed: 1, workers: players(n), carry: { day: 1, owned: [], wallet } });
  return sim;
}
const padOf = (sim, id) => sim.state.pads.find((p) => p.id === id);
test('발판: 머무는 0.5초 동안은 안 빠지고, 그 뒤 초당 max(값/1.6, 30)', () => {
  const sim = padSim(1, 100);
  const S = sim.state, w = W(sim, 'p1');
  const pad = padOf(sim, 'S1');
  assert.equal(pad.upgrade, 'carry1');
  place(w, pad.x, pad.z);
  run(sim, 0.45);
  assert.equal(pad.paid, 0);
  const ev = run(sim, 1.5);
  const buy = ev.find((e) => e.type === 'buy');
  assert.ok(buy && buy.upgrade === 'carry1');
  assert.equal(w.cap, 6);
  assert.equal(S.wallet, 100 - pad.price);
  const s1 = padOf(sim, 'S1');
  assert.equal(s1.upgrade, 'carry2');
  assert.ok(s1.risingT > 0, '다음 발판이 올라오는 중');
  assert.ok(ev.some((e) => e.type === 'reveal' && e.pad === 'S1'));
  assertConserved(sim);
});
test('발판: 반만 내면 남고, 둘이 서도 빠지는 속도는 하나, 러너·자동 일꾼은 안 삼', () => {
  const sim = padSim(2, 12);
  const S = sim.state;
  const pad = padOf(sim, 'S1'); // N=2 큰 쟁반 15
  assert.equal(pad.price, 15);
  const [a, b] = S.workers;
  place(a, pad.x - 0.3, pad.z); place(b, pad.x + 0.3, pad.z);
  run(sim, 0.5);
  const before = S.wallet;
  sim.step({});
  assert.ok(Math.abs(before - S.wallet - CFG.DRAIN_MIN * DT) < 1e-9, '한 걸음 빠진 돈이 30 × DT');
  run(sim, 1);
  assert.equal(S.wallet, 0);
  assert.ok(Math.abs(pad.paid - 12) < 1e-9);
  place(a, 0, 0); place(b, 1, 0);
  run(sim, 1);
  assert.ok(Math.abs(padOf(sim, 'S1').paid - 12) < 1e-9, '반만 낸 돈이 남음');
  // 자동 일꾼은 서 있어도 안 삼
  S.wallet += 50; S.startWallet += 50;
  sim.setAuto('p1', true);
  sim.debugGrant('runner1');
  const rn = W(sim, 'runner1');
  const spentA = a.stats.spent;
  for (let i = 0; i < 150; i++) { place(a, pad.x, pad.z); place(rn, pad.x + 0.3, pad.z); place(b, 3, 5); sim.step({}); }
  assert.ok(Math.abs(padOf(sim, 'S1').paid - 12) < 1e-9);
  assert.equal(a.stats.spent, spentA);
  assertConserved(sim);
});
test('앞줄 발판(리뷰 2): 셋이 가운데로 계속 밀어도 3초 안에 사고, 최고 속도로 가로지르면 안 빠짐', () => {
  // 셋이 S1 가운데로 스틱을 계속 밂(서로 밀려 1 m/s 넘게 떨림): 예전엔 속도 규칙 때문에 머문 시간이 늘 0
  const sim = padSim(3, 30);
  const S = sim.state;
  const pad = padOf(sim, 'S1');
  const st = [[pad.x - 1.4, pad.z - 0.8], [pad.x + 1.4, pad.z - 0.8], [pad.x, pad.z - 1.5]];
  S.workers.forEach((w, i) => place(w, st[i][0], st[i][1]));
  let bought = null;
  for (let k = 0; k < 30 * 3 && !bought; k++) {
    const inp = {};
    for (const w of S.workers) { const dx = pad.x - w.x, dz = pad.z - w.z, d = Math.hypot(dx, dz) || 1; inp[w.id] = { x: (dx / d) * 0.45, y: (-dz / d) * 0.45 }; }
    for (const e of sim.step(inp)) if (e.type === 'buy') bought = S.t;
  }
  assert.ok(bought && bought <= 3, `산 시각 ${bought}`);
  assertConserved(sim);
  // 최고 속도로 S1 을 가로지름: 0.36초만 위에 있어서 머묾 0.5초가 안 참
  const sim2 = padSim(1, 100);
  const w = W(sim2, 'p1'), p2 = padOf(sim2, 'S1');
  place(w, p2.x - 2.5, p2.z); w.vx = w.speed;
  for (let i = 0; i < 45; i++) sim2.step({ p1: { x: 1, y: 0 } });
  assert.ok(w.x > p2.x + 1, `지나감 ${w.x}`);
  assert.equal(padOf(sim2, 'S1').paid, 0);
  // 서툰 걸음(최고 속도의 70 %)으로 비스듬히 가로질러도 안 빠짐(약 1.4 m, 0.55초 넘게 위에 있음)
  const sim3 = padSim(1, 100);
  const w3 = W(sim3, 'p1'), p3 = padOf(sim3, 'S1');
  place(w3, p3.x - 2.2, p3.z - 0.6);
  const r = CFG.DEAD + 0.7 * (CFG.FULL - CFG.DEAD), a = 0.3;
  let onT = 0;
  for (let i = 0; i < 45; i++) { sim3.step({ p1: { x: r * Math.cos(a), y: -r * Math.sin(a) } }); if (w3.pad === 'S1') onT += DT; }
  assert.ok(w3.x > p3.x + 1 && onT > CFG.DWELL_STRIP, `지나감 ${w3.x},${w3.z} 위에 ${onT}초`);
  assert.equal(padOf(sim3, 'S1').paid, 0);
});
test('건물 발판: 2 m/s 로 지나가면 안 사고, 1초 머물면 사서 길찾기 격자가 바뀜', () => {
  const sim = padSim(1, 300);
  sim.debugGrant('cashier1'); sim.debugGrant('runner1');
  const S = sim.state, w = W(sim, 'p1');
  const pg = padOf(sim, 'P_G2');
  assert.ok(pg, '러너 뒤 두 번째 그릴 발판');
  // 지나가기: x 방향으로 2 m/s
  place(w, pg.x - 1.7, pg.z);
  const r = CFG.DEAD + (2 / w.speed) * (CFG.FULL - CFG.DEAD);
  for (let i = 0; i < 60; i++) { sim.step({ p1: { x: r, y: 0 } }); place(W(sim, 'runner1'), 0, 5.8); }
  assert.ok(w.x > pg.x + 0.7, `지나감 ${w.x}`);
  assert.equal(padOf(sim, 'P_G2').paid, 0);
  assert.equal(w.padT, 0);
  // 머물기
  const blockedBefore = navFree(sim.nav, -6.0, -5.2);
  place(w, pg.x, pg.z);
  const ev = run(sim, 4, {}, (s) => place(W(s, 'runner1'), 0, 5.8));
  assert.ok(ev.some((e) => e.type === 'buy' && e.upgrade === 'grill2'));
  assert.ok(S.grills[1].open);
  assert.equal(blockedBefore, true);
  assert.equal(navFree(sim.nav, -6.0, -5.2), false, '새 그릴 자리가 막힘');
  assert.ok(sim.rings.some((x) => x.id === 'G2'));
  assertConserved(sim);
});
test('가격: 큰 쟁반 10 / 20 / 25 (N = 1 / 3 / 8), pm·sm·하루 길이 배율', () => {
  assert.equal(priceOf('carry1', 1, 240), 10);
  assert.equal(priceOf('carry1', 3, 240), 20);
  assert.equal(priceOf('carry1', 8, 240), 25);
  assert.equal(priceOf('asm1', 3, 240), 110);
  assert.equal(priceOf('cashier1', 8, 240), 125);
  assert.equal(priceOf('cashier1', 1, 120), 25);
  assert.equal(priceOf('cashier1', 1, 360), 65);
  assert.equal(priceOf('speed1', 5, 240), 105); // 40 × pm(5) 2.6 = 104 → 5 단위
});

// ===== 9. 인원별 =====
test('처음부터 열린 시설(N=1,3,4,5,8)과 열린 것은 가진 것으로 침', () => {
  assert.deepEqual(openAtStart(1), ['G1', 'A1', 'R1']);
  assert.deepEqual(openAtStart(3), ['G1', 'A1', 'R1', 'G2']);
  assert.deepEqual(openAtStart(4), ['G1', 'A1', 'R1', 'G2', 'A2']);
  assert.deepEqual(openAtStart(5).sort(), ['A1', 'A2', 'G1', 'G2', 'G3', 'R1', 'R2']);
  for (const n of [1, 3, 4, 5, 8]) {
    const sim = createSim({ seed: 1, workers: players(n) });
    const open = new Set(openAtStart(n));
    for (const g of sim.state.grills) assert.equal(g.open, open.has(g.id));
    for (const i of sim.state.islands) assert.equal(i.open, open.has(i.id));
    for (const r of sim.state.registers) assert.equal(r.open, open.has(r.id));
    assert.ok(!sim.state.pads.some((p) => p.id === 'P_G2') || !open.has('G2'));
  }
  const s5 = createSim({ seed: 1, workers: players(5) });
  s5.debugGrant('cashier1');
  assert.equal(padOf(s5, 'S5').upgrade, 'cashier2');
  const s3 = createSim({ seed: 1, workers: players(3) });
  s3.debugGrant('heat1');
  assert.ok(padOf(s3, 'P_G3'), 'N=3 은 센 불만 있으면 세 번째 그릴');
});

// ===== 10. 별 =====
test('별: 0.35 / 0.65 / 1.0, 화난 손님이 많으면 2개까지, 매출 0 이면 0, 이어서 영업은 목표가 큼', () => {
  const T = starTarget(240, 1, 'normal');
  assert.equal(T, CFG.STAR_K * 4);
  assert.equal(starsFor(0, T, 0, 0), 0);
  assert.equal(starsFor(T * 0.34, T, 0, 10), 0);
  assert.equal(starsFor(T * 0.35, T, 0, 10), 1);
  assert.equal(starsFor(T * 0.65, T, 0, 10), 2);
  assert.equal(starsFor(T * 1.0, T, 0, 10), 3);
  assert.equal(starsFor(T * 1.2, T, 6, 10), 2);
  assert.equal(starsFor(T * 1.2, T, 3, 10), 3);
  const day2 = createSim({ seed: 1, difficulty: 'normal', workers: players(1), carry: { day: 2, owned: ['carry1', 'cashier1'], wallet: 0 } });
  assert.ok(day2.summary().target > T);
  // 문에서 돌아간 손님은 화난 손님 상한에 반만: 화남 0 + 돌려보냄 12 / 받은 10 → (6 / 16) > 0.35 → 2개
  assert.equal(starsFor(T * 1.2, T, 0, 10, 12), 2);
  assert.equal(starsFor(T * 1.2, T, 0, 10, 8), 3);
  // 셋 이상은 1인분 목표가 조금 큼(5명부터 STAR_K_BIG)
  assert.ok(Math.abs(starTarget(240, 5, 'normal') - CFG.STAR_K_BIG * 4 * 5) < 1e-6);
  assert.ok(CFG.STAR_K_BIG > CFG.STAR_K);
  assert.ok(starTarget(240, 3, 'normal') / 3 > starTarget(240, 2, 'normal') / 2);
});

// ===== 11. 합류·이탈 =====
test('중간 합류는 빈 자리에, 자동 일꾼은 일하되 안 사고, 이어받기는 자리·들고 있는 것·기록을 지킴', () => {
  const sim = createSim({ seed: 4, dayLength: 240, difficulty: 'normal', workers: [...players(1), { id: 'b2', slot: 2, kind: 'bot' }] });
  const S = sim.state;
  const p1 = W(sim, 'p1');
  run(sim, 5);
  const late = sim.addWorker({ id: 'p3', slot: 1, kind: 'player' });
  assert.ok(late);
  assert.ok(S.workers.filter((w) => w !== late).every((w) => Math.hypot(w.x - late.x, w.z - late.z) >= 0.5));
  sim.removeWorker('p3');
  sim.setAuto('p1', true);
  S.wallet += 200; S.startWallet += 200;
  const d0 = p1.stats.dist;
  run(sim, 30);
  assert.ok(p1.stats.dist - d0 > 20, '자동 일꾼이 움직임');
  assert.equal(p1.stats.spent, 0);
  const b2 = W(sim, 'b2');
  const snap = { x: b2.x, z: b2.z, n: b2.carry.owners.length, dist: b2.stats.dist };
  const took = sim.takeOver(2, 'p2');
  assert.equal(took, b2);
  assert.equal(b2.kind, 'player');
  assert.equal(b2.id, 'p2');
  assert.deepEqual({ x: b2.x, z: b2.z, n: b2.carry.owners.length, dist: b2.stats.dist }, snap);
  assert.equal(S.workers.filter((w) => w.slot === 2).length, 1);
  assertConserved(sim);
});

// ===== 12. 움직임 =====
test('스틱: 데드존, 60 % 에서 최고 속도, 0.3초 안에 최고 속도', () => {
  const lay = staticLayout();
  const mk = () => ({ id: 'a', x: 0, z: 0, vx: 0, vz: 0, speed: 3.6, heading: 0 });
  let w = mk();
  for (let i = 0; i < 30; i++) stepMovement([w], { a: { x: 0.1, y: 0 } }, lay);
  assert.equal(Math.hypot(w.vx, w.vz), 0);
  w = mk();
  for (let i = 0; i < 9; i++) stepMovement([w], { a: { x: 0.6, y: 0 } }, lay);
  assert.ok(Math.abs(Math.hypot(w.vx, w.vz) - 3.6) < 1e-9, '0.3초 뒤 3.6 m/s');
  w = mk();
  for (let i = 0; i < 30; i++) stepMovement([w], { a: { x: 0, y: 1 } }, lay);
  assert.ok(w.vz < -3.59, '위로 밀면 -z');
  w = mk();
  for (let i = 0; i < 30; i++) stepMovement([w], { a: { x: 0.36, y: 0 } }, lay);
  assert.ok(Math.abs(w.vx - 3.6 * 0.5) < 1e-6, '36 % 는 절반 속도');
});
test('밀려도 시설 상자나 손님 쪽으로 못 들어가고, 겹친 둘은 0.5초 안에 0.05 m 아래로', () => {
  const sim = createSim({ seed: 1, workers: players(2) });
  const [a, b] = sim.state.workers;
  place(a, RING.G1.x, RING.G1.z); place(b, 3.5, -3);
  const inBox = (w) => sim.layout().boxes.some((bx) => w.x > bx[0] - 0.339 && w.x < bx[1] + 0.339 && w.z > bx[2] - 0.339 && w.z < bx[3] + 0.339);
  for (let i = 0; i < 90; i++) {
    sim.step({ p1: { x: 0, y: 1 }, p2: { x: 1, y: 0 } });
    assert.ok(!inBox(a) && !inBox(b));
    assert.ok(b.x <= ZONE.x1 + 1e-9);
  }
  // 둘이 0.3 m 겹친 채 손을 놓음
  const lay = staticLayout();
  const p = { id: 'p', x: 0, z: 0, vx: 0, vz: 0, speed: 3.6 }, q = { id: 'q', x: 0.38, z: 0, vx: 0, vz: 0, speed: 3.6 };
  let t = 0;
  while (2 * 0.34 - Math.hypot(q.x - p.x, q.z - p.z) >= 0.05 && t < 2) { stepMovement([p, q], {}, lay); t += DT; }
  assert.ok(t <= 0.5, `떨어지는 데 ${t}s`);
});

// ===== 13·14. 고리 나눠 갖기 =====
function ringTrio(tray) {
  const sim = createSim({ seed: 1, workers: players(3) });
  const g = sim.state.grills[0];
  g.timer = -100; g.tray = tray; sim.state.count.openPatties += tray - 6;
  sim.state.workers.forEach((w, i) => { const a = (i * 2 * Math.PI) / 3; place(w, RING.G1.x + 0.4 * Math.cos(a), RING.G1.z + 0.4 * Math.sin(a)); });
  run(sim, 1.2);
  return sim.state.workers.map((w) => w.carry.owners.length);
}
test('함께 들어간 셋: 6장이면 2/2/2, 4장이면 2/1/1(먼저·낮은 번호), 조립대 빈칸 4면 2/1/1', () => {
  assert.deepEqual(ringTrio(6), [2, 2, 2]);
  assert.deepEqual(ringTrio(4), [2, 1, 1]);
  const sim = createSim({ seed: 1, workers: players(3) });
  const isl = sim.state.islands[0];
  isl.timer = -100;
  for (let k = 0; k < 8; k++) isl.inBin.push(0);
  sim.state.count.openPatties += 8 + 9;
  sim.state.count.cooked -= 8; // 시험용으로 만든 패티(보존식 맞춤)
  sim.state.workers.forEach((w, i) => { w.carry = { kind: 'patty', owners: [w.slot, w.slot, w.slot] }; const a = (i * 2 * Math.PI) / 3; place(w, RING.A1in.x + 0.4 * Math.cos(a), RING.A1in.z + 0.4 * Math.sin(a)); });
  run(sim, 1.2);
  assert.deepEqual(sim.state.workers.map((w) => 3 - w.carry.owners.length), [2, 1, 1]);
});
test('막다른 길: 조립대 입구가 모두 차면 그릴 고리에서 패티를 쟁반에 되돌리고, 같은 걸음에 집지 않음', () => {
  const sim = createSim({ seed: 1, workers: players(1) });
  const S = sim.state, w = W(sim, 'p1'), g = S.grills[0];
  const isl = S.islands[0];
  isl.timer = -1000;
  while (isl.inBin.length < isl.inCap) isl.inBin.push(0);
  g.tray = 2; g.timer = -100;
  w.carry = { kind: 'patty', owners: [1, 1, 1] };
  S.count.cooked += 12 + 3 - 4; // 시험용 패티(보존식 맞춤)
  place(w, RING.G1.x, RING.G1.z);
  run(sim, 1.5, {}, (s, ev) => {
    const mine = ev.filter((e) => e.worker === 'p1');
    assert.ok(!(mine.some((e) => e.type === 'pick') && mine.some((e) => e.type === 'drop')));
  });
  assert.equal(w.carry.owners.length, 0);
  assert.equal(g.tray, 5);
  assertConserved(sim);
});

// ===== 15. 첫 한 바퀴 =====
test('혼자 한 바퀴(그릴·조립대·버거·계산대): 첫 집기 3초, 첫 결제 12초 안', () => {
  const sim = createSim({ seed: 1, dayLength: 240, difficulty: 'normal', workers: players(1) });
  const S = sim.state, w = W(sim, 'p1');
  let firstPick = null, firstPay = null;
  // 들고 있는 것에 따라 다음 고리로: 버거 2개 이상 → R1, 패티 → A1 입구, 빈손 → 버거가 있으면 A1 출구, 없으면 G1
  const goal = () => {
    if (w.carry.kind === 'burger' && (w.carry.owners.length >= 2 || !S.islands[0].out.length)) return 'R1';
    if (w.carry.kind === 'patty') return 'A1in';
    if (w.carry.kind === 'burger' || S.islands[0].out.length) return 'A1out';
    return 'G1';
  };
  for (let i = 0; i < 450 && firstPay == null; i++) {
    const R = RING[goal()];
    const stick = inRing(w, goal()) && Math.hypot(w.x - R.x, w.z - R.z) < 0.4 ? {} : steer(sim, w, R.x, R.z);
    const ev = sim.step({ p1: stick });
    for (const e of ev) {
      if (e.type === 'pick' && firstPick == null) firstPick = S.t;
      if (e.type === 'pay' && firstPay == null) firstPay = S.t;
    }
  }
  assert.ok(firstPick != null && firstPick <= 3, `첫 집기 ${firstPick}`);
  assert.ok(firstPay != null && firstPay <= 12, `첫 결제 ${firstPay}`);
});

// ===== 15b. 안내 화살표만 따라가는 혼자 한 바퀴(리뷰 1 막힘: 개점 버거를 집으면 화살표가 그릴에 멈춤) =====
// 화살표 쪽으로 곧장(길찾기 없이) 밀기만 하는 초보. 출발 자리 1~8 어디서든 4초 안에 화살표가 든 것을 따라가고, 첫 결제는 12초 안.
test('화살표만 곧장 따라가도 출발 자리 1~8 모두 첫 바퀴가 이어짐(4초 안에 단계 진행 또는 버거를 들면 카운터, 첫 결제 12초)', () => {
  for (let slot = 1; slot <= 8; slot++) {
    const sim = createSim({ seed: 1, dayLength: 240, difficulty: 'normal', workers: [{ id: 'p', slot, kind: 'player' }] });
    const S = sim.state, w = S.workers[0];
    const arrow = createArrow();
    let ok4 = false, firstPay = null;
    for (let i = 0; i < 30 * 14 && firstPay == null; i++) {
      const A = arrow.target(S, DT);
      // 그릴 쪽 화살표가 버거를 든 사람을 붙잡아 두면 안 됨
      if (w.carry.kind === 'burger' && A && A.x === RING.G1.x && A.z === RING.G1.z) assert.fail(`자리 ${slot}: 버거를 들었는데 화살표가 그릴 (${S.t.toFixed(1)}s)`);
      if (S.t <= 4 && (S.tutorial.step >= 1 || (w.carry.kind === 'burger' && A && A.x === RING.R1.x && A.z === RING.R1.z))) ok4 = true;
      let stick = {};
      if (A && Math.hypot(A.x - w.x, A.z - w.z) > 0.4) { const dx = A.x - w.x, dz = A.z - w.z, d = Math.hypot(dx, dz); stick = { p: { x: dx / d, y: -dz / d } }; }
      for (const e of sim.step(stick)) if (e.type === 'pay' && firstPay == null) firstPay = S.t;
    }
    assert.ok(ok4, `자리 ${slot}: 4초 안에 첫 바퀴가 안 이어짐 (단계 ${S.tutorial.step})`);
    assert.ok(firstPay != null && firstPay <= 12, `자리 ${slot}: 첫 결제 ${firstPay}`);
  }
});
test('튜토리얼 단계는 앞으로만 건너뜀: 단계 0 에서 버거를 집으면 3, 결제하면 4', () => {
  const sim = createSim({ seed: 1, dayLength: 240, difficulty: 'normal', workers: players(1) });
  const S = sim.state, w = W(sim, 'p1');
  place(w, RING.A1out.x, RING.A1out.z);
  const ev = run(sim, 0.5);
  assert.equal(w.carry.kind, 'burger');
  assert.equal(S.tutorial.step, 3);
  assert.deepEqual(ev.filter((e) => e.type === 'tutorial').map((e) => e.step), [3]);
  // 그 뒤 패티를 집어도 뒤로 가지 않음
  place(w, RING.R1.x, RING.R1.z); run(sim, 2);
  assert.equal(S.tutorial.step, 4);
  place(w, RING.G1.x, RING.G1.z); run(sim, 1);
  assert.equal(S.tutorial.step, 4);
});
test('안내 줄 9 와 계산대 밀어 주기: 빈 랙이나 계산원 옆에서는 "서 있으면 받아요"가 아니고, 화살표도 빈 랙으로 안 부름', () => {
  const sim = createSim({ seed: 1, dayLength: 240, difficulty: 'normal', workers: players(1) });
  const S = sim.state, w = W(sim, 'p1');
  S.tutorial.done = true; S.tutorial.step = 6; w.loop = 31; // 한 바퀴를 이미 돈 사람
  place(w, RING.R1.x, RING.R1.z); run(sim, 0.2, { p1: { x: 0, y: 0 } });
  const r1 = S.registers[0];
  // 줄은 있고 랙이 빔
  r1.rack.length = 0; while (r1.queue.length < 3) r1.queue.push(999 + r1.queue.length);
  assert.notEqual(hintFor(S, w, new Map())[1], '여기 서 있으면 손님을 받아요');
  // 랙에 버거가 있으면 9
  r1.rack.push(0, 0); S.count.openBurgers += 2;
  assert.equal(hintFor(S, w, new Map())[1], '여기 서 있으면 손님을 받아요');
  // 계산원이 있으면 9 가 아님
  S.cashiers.push({ reg: 'R1' });
  assert.notEqual(hintFor(S, w, new Map())[1], '여기 서 있으면 손님을 받아요');
  S.cashiers.length = 0; r1.rack.length = 0; S.count.openBurgers -= 2;
  // 지키는 사람 없이 빈 랙에 3명: 화살표는 R1 이 아니라 버거 있는 곳(조립대 출구)으로
  place(w, -1, 3);
  const arrow = createArrow();
  let A = null;
  for (let i = 0; i < 30 * 9; i++) { A = arrow.target(S, DT) || A; }
  assert.ok(A, '밀어 주기가 나와야 함');
  assert.ok(!(A.x === RING.R1.x && A.z === RING.R1.z), '빈 랙으로 부르면 안 됨');
  assert.ok(A.x === RING.A1out.x && A.z === RING.A1out.z, `버거 있는 조립대 출구로: ${JSON.stringify(A)}`);
});
test('화살표(리뷰 2): 셋 이상은 첫 결제 뒤 돈·발판만 가리키고, 혼자·둘은 큰 쟁반 뒤 계산원 고용을 먼저', () => {
  for (const n of [1, 4]) {
    const sim = createSim({ seed: 1, difficulty: 'normal', workers: players(n) });
    const S = sim.state, A = createArrow();
    S.tutorial.step = 4; S.cash.C1.amount = 0; S.cash.C1.bundles = [];
    const t4 = A.target(S, DT);
    S.tutorial.step = 5; S.wallet = 0;
    const t5 = A.target(S, DT);
    if (n >= 3) { assert.equal(t4, null, '4단계 돈 없으면 화살표 없음'); assert.equal(t5, null, '5단계 못 사면 화살표 없음'); }
    else { assert.ok(t4 && t5, '혼자는 화살표가 계속 한 바퀴를 돎'); }
    S.wallet = 500;
    const p = A.target(S, DT);
    assert.ok(p && p.pad, '살 수 있으면 발판');
  }
  // 혼자: 큰 쟁반을 산 뒤 지갑이 운동화·계산원 둘 다 되면 계산원 발판으로
  const sim = createSim({ seed: 1, difficulty: 'normal', workers: players(1) });
  const S = sim.state;
  sim.debugGrant('carry1');
  S.wallet = 200; S.tutorial.step = 5;
  const sp = S.pads.find((p) => p.upgrade === 'speed1'), ca = S.pads.find((p) => p.upgrade === 'cashier1');
  assert.ok(sp && ca && sp.price < ca.price, '운동화가 더 쌈');
  const t = createArrow().target(S, DT);
  assert.ok(t && t.pad && Math.hypot(t.x - ca.x, t.z - ca.z) < 1e-6, '계산원 고용 발판을 가리켜야 함');
});

test('다른 종류를 들고 고리를 지나가기만 하면 wrong 없음, 머물면 한 번', () => {
  const sim = createSim({ seed: 1, dayLength: 240, difficulty: 'normal', workers: players(1) });
  const S = sim.state, w = W(sim, 'p1');
  w.carry = { kind: 'patty', owners: [0, 0] }; S.grills[0].tray -= 2;
  // A1 출구 고리를 3.6 m/s 로 가로지름(아래에서 위로, x -3.6)
  place(w, RING.A1out.x + 0.3, 0.2); w.vz = -3.6;
  const ev = run(sim, 0.8, { p1: { x: 0, y: 1 } });
  assert.equal(ev.filter((e) => e.type === 'wrong').length, 0);
  place(w, RING.A1out.x, RING.A1out.z);
  const ev2 = run(sim, 1, { p1: { x: 0, y: 0 } });
  assert.equal(ev2.filter((e) => e.type === 'wrong').length, 1);
  assertConserved(sim);
});
test('사람이 조립대 끝면을 정면으로 밀면 모서리로 미끄러져 지나감(입구 → 출구 2.5초 안)', () => {
  const sim = createSim({ seed: 1, dayLength: 240, difficulty: 'normal', workers: players(1) });
  const S = sim.state, w = W(sim, 'p1');
  for (const z0 of [-1.6, -1.85, -1.3]) {
    place(w, RING.A1in.x, z0);
    let t = 0;
    while (t < 4 && Math.hypot(w.x - RING.A1out.x, w.z - RING.A1out.z) > 0.5) {
      const dx = RING.A1out.x - w.x, dz = RING.A1out.z - w.z, d = Math.hypot(dx, dz);
      sim.step({ p1: { x: dx / d, y: -dz / d } }); t += DT;
    }
    assert.ok(t < 2.5, `z ${z0}: ${t.toFixed(2)}초`);
  }
  // 돈 탁자 오른쪽 끝(모서리 너머가 카운터)에서 위로 밀면 막힌 쪽이 아니라 왼쪽 모서리로 돌아 올라감
  place(w, 4.21, -0.5);
  run(sim, 1.5, { p1: { x: 0, y: 1 } });
  assert.ok(w.z < -2.4, `돈 탁자 아래에서 못 올라감 ${w.x.toFixed(2)},${w.z.toFixed(2)}`);
  // 패티를 들고 입구에 서서 밀면(내려놓는 중) 미끄러지지 않음
  const sim2 = createSim({ seed: 1, dayLength: 240, difficulty: 'normal', workers: players(1) });
  const w2 = W(sim2, 'p1');
  place(w2, RING.A1in.x + 0.4, RING.A1in.z); w2.carry = { kind: 'patty', owners: [0] }; sim2.state.grills[0].tray -= 1;
  sim2.state.islands[0].inBin = Array(12).fill(0); sim2.state.count.openPatties += 12;
  run(sim2, 1, { p1: { x: 1, y: 0 } });
  assert.ok(Math.abs(w2.z - RING.A1in.z) < 0.05, `입구에서 밀려남 ${w2.z}`);
  assertConserved(sim2);
});

// ===== 16. 손님 상한 =====
test('가게 안 손님은 24명까지, 넘치면 문에서 돌아가고 인기도는 그대로', () => {
  const sim = createSim({ seed: 5, dayLength: 240, difficulty: 'normal', workers: players(1) });
  const S = sim.state;
  for (let k = 0; k < CFG.MAX_LIVE - 1; k++) {
    S.customers.push({ id: 1000 + k, look: k, tut: false, state: 'leave', reg: null, qi: -1, spot: -1, seat: -1, order: 1, got: 0, gotOwners: [], patience: 50, patienceMax: 50, x: 9, z: 6, tx: 9, tz: 6, path: [[9, 6.2], [9, 6], [9, 6.2], [9, 6], [9, 6.2]], speed: 0.01, eatT: 0, takeT: 0 });
  }
  S.pop = 30;
  let turned = 0, maxLive = 0;
  run(sim, 6, {}, (s, ev) => {
    maxLive = Math.max(maxLive, s.state.customers.length);
    for (const e of ev) if (e.type === 'cust_turnaway' && e.full) turned++;
  });
  assert.ok(maxLive <= CFG.MAX_LIVE);
  assert.ok(turned > 0);
  assert.equal(S.pop, 30);
  assert.equal(S.angry, 0);
});

// ===== 17. 이어서 영업 =====
test('이어서 영업: 산 것 되살리고 발판 숨기고 지갑을 이어받고 개점 재고를 다시 깜', () => {
  const sim = createSim({ seed: 1, workers: players(1), carry: { day: 2, owned: ['carry1', 'cashier1', 'runner1', 'grill2'], wallet: 55 } });
  const S = sim.state;
  assert.equal(S.day, 2);
  assert.equal(S.wallet, 55);
  assert.equal(S.workers[0].cap, 6);
  assert.ok(S.grills[1].open && S.grills[1].tray === CFG.OPEN_PATTIES);
  assert.equal(S.cashiers.length, 1);
  assert.ok(S.workers.some((w) => w.kind === 'runner'));
  assert.equal(padOf(sim, 'S1').upgrade, 'carry2');
  assert.ok(!S.pads.some((p) => p.id === 'P_G2'));
  assert.equal(S.islands[0].out.length, CFG.OPEN_BURGERS);
  assert.ok(Math.abs(S.pop - (1 + 4 * CFG.POP_STEP)) < 1e-9);
  assertConserved(sim);
  // carryOut: 지갑 + 탁자 돈 + 반만 낸 발판 환불
  S.cash.C1.amount = 7; S.cash.C1.bundles = [7]; S.paid.carry2 = 5;
  assert.equal(sim.carryOut().wallet, 55 + 7 + 5);
});

test('이어서 영업 6일(N=4 봇, 씨앗 1~3): 다 산 뒤에도 목표가 올라 4~6일째 매출/목표 평균 1.3 아래, 넘기는 지갑은 남은 값까지', () => {
  const after = [];
  for (const seed of [1, 2, 3]) {
    let carry = null;
    for (let d = 1; d <= 6; d++) {
      const sim = createSim({ seed: seed * 100 + d, dayLength: 240, difficulty: 'normal', workers: bots(4), carry });
      while (sim.state.phase !== 'done') sim.step({});
      if (d >= 4) after.push(sim.summary().ratio);
      const S = sim.state;
      const out = sim.carryOut();
      const left = Object.keys(S.prices).filter((id) => !S.owned[id] && !['grill2', 'assembly2'].includes(id));
      const capV = left.reduce((m, id) => Math.max(m, S.prices[id]), 0);
      let refund = 0; for (const [id, v] of Object.entries(S.paid)) if (!S.owned[id]) refund += v;
      assert.ok(out.wallet <= capV + refund + 1e-6, `${d}일째 넘기는 지갑 ${out.wallet} > ${capV} + ${refund}`);
      if (!left.length) assert.ok(sim.shopComplete());
      carry = out;
    }
  }
  const avg = after.reduce((a, b) => a + b, 0) / after.length;
  assert.ok(avg < 1.3, `4~6일째 평균 ${avg.toFixed(2)}`);
});
test('발판 보이기: 혼자는 두 번째 계산대가 러너·6번 구매 뒤, 드라이브 스루는 그 뒤. 5명 이상은 드라이브 스루가 4번 구매나 둘째 날부터. 앞줄은 4장까지', () => {
  const s1 = createSim({ seed: 1, workers: players(1) });
  for (const id of ['carry1', 'cashier1', 'speed1', 'carry2']) s1.debugGrant(id);
  assert.ok(!s1.state.pads.some((p) => p.upgrade === 'register2' || p.upgrade === 'drive'));
  s1.debugGrant('runner1');
  assert.ok(!s1.state.pads.some((p) => p.upgrade === 'register2'), '5번째에는 아직');
  s1.debugGrant('speed2');
  assert.ok(s1.state.pads.some((p) => p.upgrade === 'register2'));
  assert.ok(!s1.state.pads.some((p) => p.upgrade === 'drive'));
  const s8 = createSim({ seed: 1, workers: players(8) });
  assert.ok(!s8.state.pads.some((p) => p.upgrade === 'drive'), '8명 첫날 0초에 드라이브 스루 없음');
  for (const id of ['carry1', 'cashier1', 'speed1', 'carry2']) s8.debugGrant(id);
  assert.ok(s8.state.pads.some((p) => p.upgrade === 'drive'));
  const d2 = createSim({ seed: 1, workers: players(8), carry: { day: 2, owned: [], wallet: 0 } });
  assert.ok(d2.state.pads.some((p) => p.upgrade === 'drive'), '둘째 날은 처음부터');
  // 고용 줄은 앞줄 4장 상한에 밀리지 않음: 8명은 계산원 바로 뒤 두 번째 계산원, 다른 넷이 열린 둘째 날 시작에도 S5
  assert.equal(padOf(s8, 'S5') && padOf(s8, 'S5').upgrade, 'cashier2');
  const d3 = createSim({ seed: 1, workers: players(8), carry: { day: 3, owned: ['carry1', 'speed1', 'heat1', 'asm1', 'cashier1'], wallet: 0 } });
  assert.ok(padOf(d3, 'S5'), '둘째 날 시작에 고용 발판이 보여야 함');
  assert.ok(d3.state.pads.filter((p) => !p.building).length <= 4);
  // 봇 하루 내내 앞줄 발판은 4장 이하
  for (const n of [1, 8]) {
    const sim = createSim({ seed: 1, dayLength: 240, difficulty: 'normal', workers: bots(n) });
    let most = 0;
    while (sim.state.phase !== 'done') { sim.step({}); most = Math.max(most, sim.state.pads.filter((p) => !p.building).length); }
    assert.ok(most <= 4, `${n}인 앞줄 ${most}장`);
  }
});

// ===== 업그레이드 효과 전부 =====
test('업그레이드 20개 효과(debugGrant): 쟁반·신발(러너 0.95배)·불·손·직원·시설·고리·값·인기도', () => {
  const sim = createSim({ seed: 1, workers: players(1) });
  const S = sim.state, p = W(sim, 'p1');
  const g = (id) => sim.debugGrant(id);
  g('carry1'); assert.equal(p.cap, 6);
  g('carry2'); assert.equal(p.cap, 8);
  g('carry3'); assert.equal(p.cap, 10);
  g('runner1'); const r1 = W(sim, 'runner1'); assert.ok(r1 && r1.kind === 'runner' && r1.slot === 0);
  assert.equal(r1.cap, 10);
  assert.ok(Math.abs(r1.speed - 3.6 * CFG.RUNNER_SPEED) < 1e-9);
  g('speed1'); assert.equal(p.speed, 4.1); assert.ok(Math.abs(r1.speed - 4.1 * CFG.RUNNER_SPEED) < 1e-9);
  g('speed2'); assert.equal(p.speed, 4.6); assert.ok(Math.abs(r1.speed - 4.6 * CFG.RUNNER_SPEED) < 1e-9);
  g('runner2'); assert.equal(S.workers.filter((w) => w.kind === 'runner').length, 2);
  g('heat1'); assert.equal(S.upgrades.heat, 1); g('heat2'); assert.equal(S.upgrades.heat, 2);
  g('asm1'); assert.equal(S.upgrades.asm, 1); g('asm2'); assert.equal(S.upgrades.asm, 2);
  g('cashier1'); assert.deepEqual(S.cashiers.map((c) => c.reg), ['R1']);
  g('register2'); assert.ok(S.registers[1].open); assert.ok(sim.rings.some((r) => r.id === 'R2'));
  g('cashier2'); assert.deepEqual(S.cashiers.map((c) => c.reg), ['R1', 'R2']);
  g('grill2'); g('grill3'); assert.ok(S.grills.every((x) => x.open));
  g('assembly2'); assert.ok(S.islands[1].open); assert.ok(sim.rings.some((r) => r.id === 'A2in') && sim.rings.some((r) => r.id === 'A2out'));
  g('drive'); assert.ok(S.drive.open); assert.ok(sim.rings.some((r) => r.id === 'DT') && sim.rings.some((r) => r.id === 'C2'));
  g('recipe'); assert.equal(S.price, CFG.RECIPE_PRICE);
  const pop0 = S.pop; g('neon'); assert.ok(Math.abs(S.pop - (pop0 + CFG.NEON_NOW)) < 1e-9);
  assert.equal(S.pads.length, 0, '다 사면 발판이 없음');
  // R2 줄: 두 번째 계산대가 열린 뒤 손님이 짧은 줄로 감
  S.pop = 20;
  run(sim, 15);
  assert.ok(S.registers[1].queue.length > 0, 'R2 에도 줄이 섬');
  assertConserved(sim);
});

// ===== 드라이브 스루 =====
test('드라이브 스루 하루(N=4 봇, 처음부터 열어 둠): 차가 사 가고 1.25배 값이 뭉치로 맞게 C2 에 쌓이고 주워짐, 보존', () => {
  const sim = createSim({ seed: 1, dayLength: 240, difficulty: 'normal', workers: bots(4) });
  const S = sim.state;
  sim.debugGrant('drive');
  let pays = 0, collected = 0;
  while (S.phase !== 'done') {
    const ev = sim.step({});
    for (const e of ev) {
      if (e.type === 'pay' && e.table === 'C2') {
        pays++;
        const added = S.cash.C2.bundles.slice(-e.bundles); // 결제는 그 걸음에서 C2 를 마지막으로 건드림(줍기가 먼저)
        assert.equal(added.reduce((a, b) => a + b, 0), e.amount, '뭉치 합 = 결제액');
        const car = S.drive.cars.find((c) => c.id === e.car);
        assert.equal(e.amount, Math.ceil((car.order * S.price + car.fries * 2 + car.drink) * CFG.CAR_BONUS));
      }
      if (e.type === 'collect' && e.table === 'C2') collected++;
    }
    assertConserved(sim, `드라이브 ${S.t.toFixed(2)}`);
    assert.ok(S.drive.cars.filter((c) => c.state === 'drive' || c.state === 'wait').length <= 3);
  }
  assert.ok(pays >= 3, `차 결제 ${pays}`);
  assert.ok(collected > 0, 'C2 돈을 주움');
});
test('화난 차: 받은 버거는 선반으로(상한 넘어도), 화남·놓침, 보존', () => {
  const sim = createSim({ seed: 3, dayLength: 240, difficulty: 'normal', workers: players(1) });
  const S = sim.state;
  sim.debugGrant('drive');
  S.pop = 1;
  let car = null;
  for (let i = 0; i < 30 * 200 && !car; i++) { sim.step({}); car = S.drive.cars.find((c) => c.state === 'wait'); }
  assert.ok(car, '차가 섬');
  while (S.drive.shelf.length < S.drive.shelfCap) { S.drive.shelf.push(0); S.count.openBurgers++; }
  car.gotOwners.push(S.islands[0].out.pop() ?? 0); car.got = 1; S.servedBurgers++;
  const angry0 = S.angry, served0 = S.servedBurgers;
  car.patience = 0.01;
  const ev = sim.step({});
  assert.ok(ev.some((e) => e.type === 'car_angry' && e.car === car.id));
  assert.equal(S.drive.shelf.length, S.drive.shelfCap + 1);
  assert.equal(S.angry, angry0 + 1);
  assert.equal(S.servedBurgers, served0 - 1);
  assertConserved(sim);
});

// ===== 봇 하루(1·2·4·8인) =====
function botDay(n, seed, opts = {}) {
  const sim = createSim({ seed, dayLength: opts.len || 240, difficulty: opts.diff || 'normal', workers: opts.workers || bots(n, opts.profile) });
  const S = sim.state;
  const overlapT = new Map();
  let maxLive = 0, worstOverlap = 0;
  while (S.phase !== 'done') {
    sim.step(opts.inputs || {});
    if (opts.check !== false) {
      assertConserved(sim, `${n}인 씨앗 ${seed} ${S.t.toFixed(2)}s`);
      maxLive = Math.max(maxLive, S.customers.length);
      for (const w of S.workers) {
        assert.ok(w.carry.owners.length <= w.cap, '들 수 있는 수 초과');
        assert.ok(w.carry.owners.length === 0 ? w.carry.kind === null : w.carry.kind !== null);
        for (const bx of sim.layout().boxes) assert.ok(!(w.x > bx[0] - 0.3 && w.x < bx[1] + 0.3 && w.z > bx[2] - 0.3 && w.z < bx[3] + 0.3), `${w.id} 장애물 안 ${w.x},${w.z}`);
      }
      for (let i = 0; i < S.workers.length; i++) for (let j = i + 1; j < S.workers.length; j++) {
        const a = S.workers[i], b = S.workers[j], k = `${a.id}|${b.id}`;
        const ov = 0.68 - Math.hypot(a.x - b.x, a.z - b.z);
        const t = ov > 0.15 ? (overlapT.get(k) || 0) + DT : 0;
        overlapT.set(k, t); worstOverlap = Math.max(worstOverlap, t);
      }
    }
    if (S.steps > 30 * 700) throw new Error('하루가 안 끝남');
  }
  return { sim, s: sim.summary(), maxLive, worstOverlap };
}
for (const n of [1, 2, 4, 8]) {
  test(`봇 ${n}명 하루(보통, 4분, 씨앗 1~2): 매출 > 0, 별 2개 이상, 보존, 끼임 없음, 바쁨`, () => {
    for (const seed of [1, 2]) {
      const { sim, s, maxLive, worstOverlap } = botDay(n, seed);
      const S = sim.state;
      assert.equal(S.phase, 'done');
      assert.ok(S.closingT <= CFG.CLOSE_GRACE + 1e-6);
      assert.ok(s.sales > 0);
      assert.ok(s.stars >= 2, `${n}인 씨앗 ${seed}: 별 ${s.stars} (매출/목표 ${s.ratio.toFixed(2)})`);
      assert.ok(s.purchases >= 3, `산 것 ${s.purchases}`);
      assert.ok(maxLive <= CFG.MAX_LIVE);
      assert.ok(worstOverlap <= 1, `겹침 ${worstOverlap}s`);
      for (const w of S.workers) {
        const st = s.perWorker[w.id];
        if (w.kind === 'runner') { assert.equal(st.cash, 0); assert.equal(st.spent, 0); assert.equal(st.counter, 0); continue; }
        assert.ok(st.dist >= 150, `${w.id} ${st.dist.toFixed(0)} m 만 걸음`);
        assert.ok((st.idleT + st.starvedT) / S.dayLength < 0.3, `${w.id} 놀림+굶음 ${((st.idleT + st.starvedT) / S.dayLength * 100).toFixed(0)}%`);
      }
      for (const v of Object.values(S.crowdMax)) assert.ok(v <= 3, `원천 고리에 4명 이상 ${v}s`);
    }
  });
}
test('난이도: 쉬움 매출/목표 ≥ 보통 ≥ 어려움(N=2, 씨앗 1~3 평균)', () => {
  const avg = (diff) => [1, 2, 3].reduce((a, seed) => a + botDay(2, seed, { diff, check: false }).s.ratio, 0) / 3;
  const e = avg('easy'), nm = avg('normal'), h = avg('hard');
  assert.ok(e >= nm && nm >= h, `${e} ${nm} ${h}`);
});
test('별은 공짜가 아님: 서툰 봇도 쉬움에서 별 1개 이상, 안 사는 크루는 별 2개까지, 혼자만 일하는 4인 가게는 별 1개 이하, 아무도 안 움직이면 0', () => {
  for (const n of [1, 3]) {
    const { s } = botDay(n, 1, { diff: 'easy', profile: 'clumsy', check: false });
    assert.ok(s.stars >= 1, `서툰 봇 ${n}명 별 ${s.stars}`);
  }
  const lazy = botDay(4, 1, { workers: [{ id: 'b1', slot: 1, kind: 'bot' }, ...players(4).slice(1)], check: false });
  assert.ok(lazy.s.stars <= 1, `혼자 일하는 4인 가게 별 ${lazy.s.stars} (${lazy.s.ratio.toFixed(2)})`);
  // 사지 않는 크루(모두 자동: 나르고 줍고 계산대를 지키지만 안 삼)는 별 2개까지
  for (const n of [2, 4]) for (const seed of [1, 2]) {
    const sim = createSim({ seed, dayLength: 240, difficulty: 'normal', workers: players(n) });
    for (const w of sim.state.workers) sim.setAuto(w.id, true);
    while (sim.state.phase !== 'done') sim.step({});
    const s = sim.summary();
    assert.ok(s.stars <= 2 && s.stars >= 1, `안 사는 ${n}인 씨앗 ${seed}: 별 ${s.stars} (${s.ratio.toFixed(2)})`);
    assert.equal(s.purchases, 0);
  }
  const none = botDay(2, 1, { workers: players(2), check: false });
  assert.equal(none.s.stars, 0);
  assert.equal(none.s.sales, 0);
});
test('2분·6분 하루도 마감 15초 안에 끝남', () => {
  for (const len of [120, 360]) {
    const { sim } = botDay(2, 3, { len, check: false });
    assert.equal(sim.state.phase, 'done');
    assert.ok(sim.state.closingT <= CFG.CLOSE_GRACE + 1e-6);
  }
});

test('감자튀김과 콜라는 동시에 만들 수 있고 같은 주문 중복·가득 찬 보관함·없는 플레이어를 거절한다', () => {
  const sim = createSim({ seed: 2, workers: players(2) });
  const S = sim.state;
  assert.equal(sim.kitchen(3, 'drink'), false);
  assert.equal(sim.kitchen(1, 'toString'), false);
  for (const k of ['fries', 'drink']) {
    assert.equal(sim.kitchen(1, k), true);
    assert.equal(sim.kitchen(2, k), false);
  }
  run(sim, 3);
  assert.equal(S.kitchen.drink.stock, 2 + MENU.drink.batch);
  assert.equal(S.kitchen.fries.stock, 2);
  run(sim, 2);
  assert.equal(S.kitchen.fries.stock, 2 + MENU.fries.batch);
  for (let i = 0; i < 2; i++) {
    for (const k of ['fries', 'drink']) sim.kitchen(2, k);
    run(sim, 5);
  }
  for (const k of ['fries', 'drink']) {
    assert.equal(S.kitchen[k].stock, MENU[k].cap);
    assert.equal(sim.kitchen(1, k), false);
  }
  assertConserved(sim);
});

test('단체 주문은 햄버거 6~10개와 사이드를 기다렸다가 한 번에 결제하고 평판을 올린다', () => {
  const sim = createSim({ seed: 3, workers: players(1) });
  const S = sim.state, c = S.customers[0], r = S.registers[0];
  Object.assign(c, orderMenu(5, 1, 2));
  assert.deepEqual([c.party, c.order, c.fries, c.drink], [true, 8, 4, 8]);
  assert.equal(orderMenu(3, 2, 4, true).order, 10);
  r.rack.push(...Array(c.order).fill(0));
  S.count.openBurgers += c.order;
  place(W(sim, 'p1'), RING.R1.x, RING.R1.z);
  run(sim, 1);
  assert.equal(S.sales, 0);
  assert.equal(r.rack.length, 8);
  assert.equal(kitchenView(S).parties, 1);
  sim.kitchen(1, 'fries');
  sim.kitchen(1, 'drink');
  run(sim, 7.2);
  assert.equal(S.sales, 8 * S.price + 4 * 2 + 8);
  assert.equal(S.kitchen.fries.sold, 4);
  assert.equal(S.kitchen.drink.sold, 8);
  assert.equal(S.reputation, 64);
  assert.equal(kitchenView(S).trend, 1);
  assert.equal(kitchenView(S).parties, 0);
  assertConserved(sim);
});

test('포장 중인 주문의 사이드를 다른 창구에 중복 배정하지 않고, 이탈하면 다시 쓸 수 있다', () => {
  const S = createSim({ seed: 3, workers: players(1) }).state;
  const counter = Object.assign(S.customers[0], { got: 1, fries: 1, drink: 2 });
  const car = { state: 'wait', fries: 1, drink: 1, got: 0 };
  S.drive.cars.push(car);
  assert.equal(canPack(S, counter), true);
  assert.equal(canPack(S, car), false);
  assert.equal(S.kitchen.drink.stock, 2);
  counter.state = 'angry';
  assert.equal(canPack(S, car), true);
  counter.state = 'queue'; counter.got = 0; car.got = 1;
  assert.equal(canPack(S, counter), false);
  assert.equal(S.kitchen.drink.sold, 0);
});

test('결제와 새 손님 입장이 같은 순간에도 먼저 온 대기 손님이 빈칸을 받는다', () => {
  const sim = createSim({ seed: 4, workers: players(1) });
  const S = sim.state, r = S.registers[0];
  S.pop = 40;
  run(sim, 16);
  const first = Math.min(...S.overflow.filter(Boolean));
  assert.ok(Number.isFinite(first));
  S.customers[0].order = 1;
  r.rack.push(0);
  S.count.openBurgers++;
  r.serveT = CFG.SERVE;
  place(W(sim, 'p1'), RING.R1.x, RING.R1.z);
  S.arr.acc = 1.5;
  const events = sim.step({});
  assert.ok(events.some(e => e.type === 'pay'));
  assert.ok(events.some(e => e.type === 'cust_in'));
  assert.equal(r.queue.at(-1), first);
  assert.ok(S.overflow.includes(S.ids.customer));
  assertConserved(sim);
});

test('조리 진행률이 도중에 얻은 장비에 흔들리지 않고 완성 수량은 재고와 일치한다', () => {
  const sim = createSim({ seed: 1, workers: players(1) });
  const S = sim.state;
  assert.ok(sim.kitchen(1, 'fries'));
  run(sim, 1.5);
  const before = kitchenView(S).fries.progress;
  assert.equal(before, 33);
  S.equipment.fryer = true;
  assert.equal(kitchenView(S).fries.progress, before);
  run(sim, 1.5);
  assert.equal(kitchenView(S).fries.progress, 67);
  run(sim, 1.5);
  const after = kitchenView(S).fries;
  assert.equal(after.n, after.cooked + 2);
  assert.equal(after.progress, 0);
  assert.equal(after.seconds, 0);
});

test('패티와 버거는 자기 쟁반만 비우고 제자리에서 다시 담지 않는다. 자리를 비워 자동으로 전환해도 다시 일한다', () => {
  const sim = createSim({ seed: 5, workers: players(2) });
  const S = sim.state, a = W(sim, 'p1'), b = W(sim, 'p2');
  place(a, RING.G1.x, RING.G1.z);
  place(b, RING.A1out.x, RING.A1out.z);
  run(sim, 2);
  const first = a.load;
  assert.equal(sim.kitchen(1, 'discard', first), true);
  assert.equal(sim.kitchen(1, 'discard', first), false);
  assert.equal(b.carry.owners.length, CFG.OPEN_BURGERS);
  assert.equal(sim.kitchen(2, 'discard'), true);
  run(sim, 2);
  assert.equal(a.carry.kind, null);
  assert.equal(b.carry.kind, null);
  assert.equal(S.count.discardedPatty, CFG.CARRY_LEVELS[0]);
  assert.equal(S.count.discardedBurger, CFG.OPEN_BURGERS);
  place(a, 0, 0);
  run(sim, 0.2);
  place(a, RING.G1.x, RING.G1.z);
  run(sim, 2);
  const n = a.carry.owners.length;
  assert.ok(n > 0 && a.load !== first);
  assert.equal(sim.kitchen(1, 'discard', first), false, '전에 버린 쟁반 명령은 같은 종류의 다음 재료를 비우지 않는다');
  assert.equal(a.carry.owners.length, n);
  assert.equal(sim.kitchen(1, 'discard', a.load), true);
  sim.setAuto(a.id, true);
  run(sim, 36);
  assert.ok(S.sales > 0);
  assertConserved(sim);
});

test('높은 평판 가게에 손님이 더 많이 온다. 화난 손님은 평판과 유입률을 낮추며 다음 날로 이어진다', () => {
  const shop = reputation => {
    const sim = createSim({ seed: 4, difficulty: 'normal', workers: players(1), carry: { owned: [], reputation, day: 2, wallet: 0 } });
    run(sim, 39);
    return sim;
  };
  const hi = shop(100), lo = shop(0);
  assert.ok(hi.state.ids.customer > lo.state.ids.customer);
  const S = hi.state, traffic = kitchenView(S).traffic;
  S.customers[1].patience = 0;
  run(hi, 0.1);
  assert.equal(S.reputation, 94);
  assert.equal(kitchenView(S).trend, -1);
  assert.ok(kitchenView(S).traffic < traffic);
  const next = createSim({ seed: 8, workers: players(1), carry: hi.carryOut() });
  assert.equal(next.state.reputation, S.reputation);
});

test('바쁜 가게에 추가 배달 도우미가 두 명 합류하고 사이드 재고는 매출과 일치한다', () => {
  const sim = createSim({ seed: 1, difficulty: 'normal', dayLength: 240, workers: bots(8) });
  const S = sim.state;
  const events = run(sim, 260);
  assert.equal(events.filter(e => e.type === 'helper').length, 2);
  assert.equal(S.helpers, 2);
  assert.ok(kitchenView(S).helpers >= 2);
  assert.ok(S.registers[0].rackCap >= 24 && S.islands[0].outCap >= 24 && CFG.SHELF_CAP >= 16);
  for (const k of ['fries', 'drink']) {
    const tray = S.kitchen[k];
    assert.ok(tray.sold > 0);
    assert.equal(tray.sold + tray.stock, 2 + tray.cooked);
    assert.equal(sim.kitchen(1, k), false);
  }
  assertConserved(sim);
});

test('8인 동시 조리와 양쪽 계산대·차량 주문이 겹쳐도 재고, 실적, 해금은 각 주문을 한 번씩 센다', () => {
  const crew = players(8);
  const sim = createSim({ seed: 8, workers: crew, difficulty: 'hard', dayLength: 120 });
  const S = sim.state, paid = new Set(), devices = [], lanes = new Set();
  sim.debugGrant('drive');
  for (const w of crew) sim.setAuto(w.id, true);
  let revenue = 0;
  run(sim, 150, () => {
    if (S.steps % 30 === 0) for (const action of ['fries', 'drink', 'bell']) {
      const accepted = crew.filter(w => sim.kitchen(w.slot, action));
      assert.ok(accepted.length <= 1, action);
    }
    if (S.steps % 300 === 2) for (const w of crew) sim.kitchen(w.slot, 'discard', W(sim, w.id).load);
    return {};
  }, (_, events) => {
    for (const e of events) {
      if (e.type === 'pay') {
        const ticket = e.reg === 'DT' ? 'car' + e.car : 'customer' + e.customer;
        assert.ok(!paid.has(ticket), ticket);
        paid.add(ticket); lanes.add(e.reg);
        revenue += e.amount;
      }
      if (e.type === 'equipment') devices.push([e.id, paid.size]);
    }
    assert.equal(S.sales, revenue);
    assert.equal(S.servedCustomers, paid.size);
    assert.equal(S.regulars, paid.size);
    for (const k of ['fries', 'drink']) {
      const { stock, sold, cooked } = S.kitchen[k];
      assert.ok(stock >= 0 && stock <= MENU[k].cap);
      assert.equal(stock + sold, 2 + cooked);
    }
    for (const c of [...S.customers, ...S.drive.cars]) if (c.gotOwners.length) assert.ok(canPack(S, c));
    assertConserved(sim);
  });
  assert.equal(S.phase, 'done');
  assert.deepEqual([...lanes].sort(), ['DT', 'R1', 'R2']);
  assert.deepEqual(devices, EQUIPMENT.map(({ id, at }) => [id, at]));
  assert.equal(sim.carryOut().regulars, paid.size);
});

test('홍보 벨로 두 명을 부르면 전 직원이 20초를 기다리고 혼잡할 때는 호출할 수 없다', () => {
  const sim = createSim({ seed: 2, workers: players(2) });
  const S = sim.state;
  assert.equal(sim.kitchen(1, 'bell'), false);
  run(sim, 2.6);
  assert.equal(S.ids.customer, 2);
  assert.equal(sim.kitchen(1, 'bell'), true);
  assert.equal(sim.kitchen(2, 'bell'), false);
  assert.equal(kitchenView(S).bell, 20);
  run(sim, 1.6);
  assert.equal(S.bellOrders, 0);
  assert.deepEqual(S.customers.slice(2, 4).map(c => [c.order, c.drink]), [[1, 1], [1, 1]]);
  run(sim, 20);
  assert.ok(kitchenView(S).full);
  assert.equal(sim.kitchen(2, 'bell'), false);
  const late = createSim({ seed: 2, workers: players(1), dayLength: 4 });
  run(late, 3);
  assert.equal(late.kitchen(1, 'bell'), false);
});

test('봇도 장비 네 개를 얻으며 이튿날에도 튀김·음료·인내·포장 효과가 남는다', () => {
  const sim = createSim({ seed: 2, workers: bots(4), dayLength: 240 });
  const events = run(sim, 270);
  assert.deepEqual(events.filter(e => e.type === 'equipment').map(e => e.id), ['fryer', 'soda', 'pager', 'packer']);
  const next = createSim({ seed: 3, workers: players(1), difficulty: 'normal', carry: sim.carryOut() });
  const S = next.state;
  assert.equal(S.customers[0].patienceMax, DIFF.normal.patience + 12);
  assert.equal(kitchenView(S).equipment, 4);
  assert.ok(next.kitchen(1, 'fries'));
  assert.equal(S.kitchen.fries.remaining, 3.375);
  place(W(next, 'p1'), RING.R1.x, RING.R1.z);
  S.registers[0].rack.push(0, 0);
  S.count.openBurgers += 2;
  assert.equal(run(next, .4).filter(e => e.type === 'take').length, 2);
  run(next, 3.1);
  assert.equal(S.kitchen.fries.cooked, 8);
  assert.equal(S.kitchen.drink.cooked, 6);
  assertConserved(next);
});

test('영업일마다 서로 다른 세 가지 행사가 열리고 빠른 응대 팁이 매출·현금에 들어간다', () => {
  const sim = createSim({ seed: 2, workers: bots(4), dayLength: 240 });
  const events = run(sim, 270);
  assert.deepEqual(events.filter(e => e.type === 'special').map(e => e.special), ['tips', 'express', 'fries']);
  const tips = events.filter(e => e.type === 'pay').reduce((sum, e) => sum + e.tip, 0);
  assert.ok(tips > 0);
  assert.equal(sim.state.tips, tips);
  assertConserved(sim);
});
