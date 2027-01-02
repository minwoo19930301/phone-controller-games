// HUE CLASH 단위 시험: node --test scripts/test-lasertag.mjs
// 옷 그림은 합성(천 색 + 주름 + 배경 섞임)이고, 등록할 때와 쏠 때의 조명·카메라를 다르게 만듭니다.
// 실제 옷·실제 조명 결과는 아니므로 숫자는 실폰 검증을 대신하지 않습니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../public/lasertag/logic.mjs';

const rng = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const between = (R, a, b) => a + (b - a) * R();

// 사람들이 흔히 입는 색. 비슷한 것(검정·남색·회색·청바지)을 일부러 많이 넣었습니다.
const TOPS = [[200, 30, 40], [225, 180, 40], [20, 140, 110], [30, 70, 170], [105, 45, 140], [235, 235, 232], [28, 28, 30], [35, 45, 80], [130, 132, 136], [225, 110, 40], [230, 120, 160], [90, 100, 60], [120, 180, 225], [120, 35, 45], [205, 185, 150], [60, 150, 60]];
const BOTTOMS = [[40, 55, 90], [28, 28, 30], [185, 165, 130], [120, 122, 126], [225, 225, 222], [90, 120, 165], [75, 60, 45]];
const outfit = (R) => ({ top: TOPS[Math.floor(R() * TOPS.length)], bottom: BOTTOMS[Math.floor(R() * BOTTOMS.length)] });
const light = (R, hard = 1) => ({ gain: between(R, 1 - 0.3 * hard, 1 + 0.2 * hard), warm: between(R, -0.1, 0.1) * hard, gamma: between(R, 1 - 0.12 * hard, 1 + 0.15 * hard), sat: between(R, 1 - 0.15 * hard, 1 + 0.12 * hard), shade: between(R, 0, 0.3) * hard });

function cloth(R, rgb, lit, n = 240) {
  const out = new Uint8ClampedArray(n * 4);
  const bg = [between(R, 60, 190), between(R, 70, 190), between(R, 50, 180)];
  for (let i = 0; i < n; i++) {
    const base = R() < 0.04 ? bg : rgb; // 가장자리에 섞이는 배경
    const fold = 1 + (R() - 0.5) * 0.28 - lit.shade * (i / n);
    const c = base.map((v, k) => 255 * Math.pow(Math.max(0, v * fold * lit.gain * (k === 0 ? 1 + lit.warm : k === 2 ? 1 - lit.warm : 1)) / 255, lit.gamma));
    const mean = (c[0] + c[1] + c[2]) / 3;
    for (let k = 0; k < 3; k++) out[i * 4 + k] = mean + (c[k] - mean) * lit.sat + (R() - 0.5) * 14;
    out[i * 4 + 3] = 255;
  }
  return out;
}
const see = (R, o, lit) => L.makeDescriptor(cloth(R, o.top, lit), cloth(R, o.bottom, lit));
// 로비처럼: 여러 프레임 평균
const register = (R, o, lit) => L.averageDescriptors([0, 1, 2, 3, 4].map(() => see(R, o, lit)));

function trial(n, { rounds = 600, hard = 1, distinct = false, seed = 7 } = {}) {
  const R = rng(seed + n);
  let right = 0, wrong = 0, miss = 0, half = 0, strangerHit = 0;
  for (let t = 0; t < rounds; t++) {
    const room = light(R, hard);
    const people = [];
    let guard = 0;
    while (people.length < n) {
      const o = outfit(R);
      const d = register(R, o, room);
      // 로비 경고를 따라 겹치는 옷을 바꾼 경우
      if (distinct && guard++ < 400 && people.some((p) => L.similarity(p.d, d) >= L.LOOKALIKE)) continue;
      people.push({ slot: people.length + 1, o, d });
    }
    const shooter = 0;
    const target = 1 + Math.floor(R() * (n - 1));
    const lit = light(R, hard);
    const res = L.identify(see(R, people[target].o, lit), people.filter((_, i) => i !== shooter), { anyPerson: n === 2 });
    if (res.slot == null) miss++;
    else if (res.slot === people[target].slot) { right++; if (res.conf < 1) half++; } else wrong++;
    if (L.identify(see(R, outfit(R), lit), people.slice(1), { anyPerson: n === 2 }).slot != null) strangerHit++;
  }
  const pct = (v) => +(100 * v / rounds).toFixed(1);
  return { n, right: pct(right), half: pct(half), miss: pct(miss), wrong: pct(wrong), stranger: pct(strangerHit) };
}

test('혼동률 표: 2·4·8·12명', () => {
  const rows = [];
  for (const distinct of [false, true]) for (const n of [2, 4, 8, 12]) rows.push({ 옷: distinct ? '경고 따름' : '아무 옷', ...trial(n, { distinct }) });
  console.table(rows);
  assert.equal(rows[0].right, 100);
  for (const r of rows.filter((x) => x.옷 === '경고 따름')) {
    assert.ok(r.wrong <= 6, `${r.n}명 엉뚱한 사람 ${r.wrong}%`);
    assert.ok(r.right >= (r.n <= 4 ? 80 : 60), `${r.n}명 맞힘 ${r.right}%`);
  }
});

test('같은 옷이면 아무에게도 피해를 주지 않아요', () => {
  const R = rng(3), o = { top: [35, 45, 80], bottom: [28, 28, 30] }, room = light(R);
  const res = L.identify(see(R, o, room), [{ slot: 2, d: register(R, o, room) }, { slot: 3, d: register(R, o, room) }]);
  assert.equal(res.slot, null);
  assert.equal(res.why, 'unsure');
  assert.equal(L.lookalikes([{ slot: 2, d: register(R, o, room) }, { slot: 3, d: register(R, o, room) }]).length, 1);
});

test('특징값은 몇 백 바이트예요', () => {
  const R = rng(4);
  assert.ok(JSON.stringify(see(R, outfit(R), light(R))).length < 400);
  assert.ok(L.validDescriptor(see(R, outfit(R), light(R))));
  assert.ok(!L.validDescriptor({ u: [1, 2], l: null }));
});

test('조명 따라가기는 처음 옷에서 멀리 가지 않아요', () => {
  const R = rng(5), lit = light(R, 0);
  const first = see(R, { top: [200, 30, 40], bottom: [40, 55, 90] }, lit);
  const other = see(R, { top: [20, 140, 110], bottom: [185, 165, 130] }, lit);
  let cur = first;
  for (let i = 0; i < 60; i++) cur = L.adapt(cur, other, first);
  assert.ok(L.similarity(cur, first) >= 0.88);
});

test('조준 부위와 거리', () => {
  const box = { x: 100, y: 100, w: 100, h: 300 };
  assert.equal(L.pickTarget([box], 150, 220, 720, 1280).zone, 'torso');
  assert.equal(L.pickTarget([box], 150, 360, 720, 1280).zone, 'limb');
  assert.equal(L.pickTarget([box], 400, 220, 720, 1280), null);
  // 아래가 잘린 가까운 사람은 전체 키를 더 크게 봅니다
  assert.ok(L.regions({ x: 0, y: 700, w: 400, h: 580 }, 720, 1280).full > 1000);
  assert.equal(L.regions({ x: 0, y: 700, w: 400, h: 580 }, 720, 1280).lower, null);
  assert.ok(L.damageFor(0, 'torso', 3) > L.damageFor(0, 'limb', 3));
  assert.ok(L.damageFor(1, 'torso', 2) > L.damageFor(1, 'torso', 6));
  assert.equal(L.damageFor(2, 'torso', 2), L.damageFor(2, 'torso', 20));
});

function setup(mode = 'ffa', n = 3) {
  const R = rng(9), lit = light(R, 0);
  const fits = [[[200, 30, 40], [40, 55, 90]], [[225, 180, 40], [185, 165, 130]], [[20, 140, 110], [28, 28, 30]], [[105, 45, 140], [225, 225, 222]]];
  const m = L.createMatch({ mode, durationMs: 60000 });
  const look = [];
  for (let i = 0; i < n; i++) {
    look.push(see(R, { top: fits[i][0], bottom: fits[i][1] }, lit));
    L.addPlayer(m, i + 1, { team: i % 2 ? 'B' : 'A', d: look[i], protect: false });
  }
  return { m, look, shot: (i, w = 0) => ({ w, zone: 'torso', size: 0.5, d: look[i] }) };
}

test('태그하면 점수가 오르고 잠깐 뒤 다시 살아나요', () => {
  const { m, shot } = setup();
  let now = 0, res;
  for (let i = 0; i < 5; i++) res = L.fire(m, 1, shot(1), (now += 400));
  assert.equal(res.k, 'tag');
  assert.equal(m.players.get(1).kills, 1);
  assert.equal(L.fire(m, 2, shot(0), now + 400).k, 'ignore'); // 다운 중에는 못 쏴요
  assert.equal(L.fire(m, 1, shot(1), now + 400).why, 'down');
  L.tick(m, now + L.RESPAWN_MS);
  assert.equal(m.players.get(2).hp, L.HP);
  assert.equal(L.fire(m, 1, shot(1), now + L.RESPAWN_MS + 100).why, 'shield');
});

test('탄약·장전·연사 간격', () => {
  const { m, shot } = setup();
  let now = 0;
  for (let i = 0; i < 3; i++) L.fire(m, 1, shot(1, 2), (now += 1600));
  assert.equal(L.fire(m, 1, shot(1, 2), (now += 1600)).k, 'empty');
  assert.ok(L.reload(m, 1, 2, now));
  assert.equal(L.fire(m, 1, shot(1, 2), now + 100).k, 'reloading');
  L.tick(m, now + L.WEAPONS[2].reload);
  assert.equal(m.players.get(1).ammo[2], 3);
  assert.equal(L.fire(m, 3, shot(0), 100).k, 'hit');
  assert.equal(L.fire(m, 3, shot(0), 150).k, 'ignore');
});

test('팀전은 같은 편을 못 맞혀요', () => {
  const { m, shot } = setup('team', 4);
  assert.equal(L.fire(m, 1, shot(2), 10).why, 'friend');
  assert.equal(L.fire(m, 1, shot(1), 500).k, 'hit');
});

test('두 명이면 옷 등록이 없어도 맞아요, 셋 이상이면 모르는 사람은 빗나가요', () => {
  const m = L.createMatch();
  L.addPlayer(m, 1, { protect: false }); L.addPlayer(m, 2, { protect: false });
  assert.equal(L.fire(m, 1, { w: 0, zone: 'torso', size: 0.5 }, 10).k, 'hit');
  const { m: m3 } = setup();
  const R = rng(11);
  assert.equal(L.fire(m3, 1, { w: 0, zone: 'torso', size: 0.5, d: see(R, { top: [230, 120, 160], bottom: [90, 120, 165] }, light(R, 0)) }, 10).k, 'miss');
});

test('방에 셋이 있고 둘만 등록했으면 모르는 옷은 빗나가요', () => {
  const R = rng(21), lit = light(R, 0);
  const red = see(R, { top: [200, 30, 40], bottom: [40, 55, 90] }, lit), yellow = see(R, { top: [225, 180, 40], bottom: [185, 165, 130] }, lit);
  const stranger = see(R, { top: [105, 45, 140], bottom: [225, 225, 222] }, lit);
  const m = L.createMatch();
  m.anyPerson = false; // 큰 화면이 방 인원(3명)을 보고 정한 값
  L.addPlayer(m, 1, { d: red, protect: false }); L.addPlayer(m, 2, { d: yellow, protect: false });
  assert.equal(L.fire(m, 1, { w: 0, zone: 'torso', size: 0.5, d: stranger }, 10).k, 'miss');
  assert.equal(L.fire(m, 1, { w: 0, zone: 'torso', size: 0.5, d: yellow }, 500).victim, 2);
  m.anyPerson = true; // 방에 둘만 남으면 아무 사람이나
  assert.equal(L.fire(m, 1, { w: 0, zone: 'torso', size: 0.5, d: stranger }, 1000).victim, 2);
});

test('폰이 장전을 마치고 쏜 첫 발은 조금 일찍 와도 버려지지 않아요', () => {
  const { m, shot } = setup();
  let now = 0;
  for (let i = 0; i < 3; i++) L.fire(m, 1, shot(1, 2), (now += 1600));
  assert.ok(L.reload(m, 1, 2, now));
  const end = now + L.WEAPONS[2].reload;
  assert.equal(L.fire(m, 1, shot(1, 2), end - L.RELOAD_EARLY_MS - 1).k, 'reloading');
  assert.notEqual(L.fire(m, 1, shot(1, 2), end - 60).k, 'reloading');
  assert.equal(m.players.get(1).ammo[2], 2);
  L.tick(m, end + 1);
  assert.equal(m.players.get(1).ammo[2], 2); // 늦게 다시 채워지지 않아요
});

test('옷을 안 보고 쏴도 되는 판', () => {
  const who = (d, here, playing) => ({ d: d ? {} : null, here, playing });
  assert.equal(L.isDuel([who(0, true), who(0, true)]), true);
  assert.equal(L.isDuel([who(1, true), who(1, true)]), true);
  assert.equal(L.isDuel([who(1, true), who(1, true), who(1, true)]), false);
  // 셋이 하다가 한 폰이 잠깐 잠기면: 그 사람을 쏜 것이 남은 사람에게 들어가면 안 돼요
  assert.equal(L.isDuel([who(1, true, true), who(1, true, true), who(1, false, true)]), false);
  // 등록 없이 둘이 하는 중에 셋째가 QR만 찍었으면 그대로, 옷을 등록하면 모두 등록해요
  assert.equal(L.isDuel([who(0, true, true), who(0, true, true), who(0, true, false)]), true);
  assert.equal(L.isDuel([who(0, true, true), who(0, true, true), who(1, true, false)]), false);
  assert.equal(L.isDuel([who(0, true, true), who(0, true, true), who(1, false, true)]), true);
});

test('폰이 여러 번 보고 정한 사람을 함께 봐요', () => {
  const { m, look } = setup();
  const shot = (v, d = look[1]) => ({ w: 0, zone: 'torso', size: 0.5, d, v });
  assert.equal(L.fire(m, 1, shot(2), 0).victim, 2);
  assert.equal(L.fire(m, 1, shot(null), 400).victim, 2); // 방금 들어와 폰이 아직 모르지만 옷이 뚜렷하게 같아요
  const near = { u: look[1].u.map((x, i) => Math.round(x * 0.45 + (i === 24 ? 140 : 0))), l: look[1].l }; // 비슷하지만 다른 옷
  const like = L.similarity(near, look[1]);
  assert.ok(like > L.MATCH_MIN && like < 0.82, String(like));
  assert.equal(L.fire(m, 1, shot(null, near), 800).k, 'miss'); // 폰이 모르는 사람이라고 하면 피해를 주지 않아요
  assert.equal(L.fire(m, 1, shot(3), 1200).victim, 2); // 특징값과 전혀 다른 사람을 우기면 듣지 않아요
  assert.equal(L.fire(m, 1, shot(undefined), 1600).victim, 2); // 예전 폰
});
