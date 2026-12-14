import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

// 브라우저용 ES 모듈의 원본을 Node 테스트에서 그대로 실행합니다.
const read = (name) => readFileSync(new URL(`../public/fishing/${name}.js`, import.meta.url), 'utf8');
const moduleURL = (s) => 'data:text/javascript;base64,' + Buffer.from(s).toString('base64');
const logic = moduleURL(read('logic'));
const { SPECIES, BIG_KG, RARITY_NAMES, ASSIST, rollWeight, formatKg, fishInfo, newFight, stepFight, botReel } = await import(logic);
const { createPond, NOTICE_R } = await import(moduleURL(read('fishai').replace('./logic.js', logic)));
const catalog = Object.values(SPECIES);
function random(seed) {
  return () => (seed = seed * 16807 % 2147483647) / 2147483647;
}

test('24종 이름과 등급이 조과표·휴대폰의 모든 낚시 사전에 등록된다', async () => {
  assert.equal(catalog.length, 24);
  const { dicts } = await import(moduleURL(read('i18n').replace(/^import .*;$/gm, '').replace('register(dicts);', 'export { dicts };')));
  for (const sp of catalog) {
    assert.ok(NOTICE_R[sp.id] > 0);
    assert.ok(RARITY_NAMES[sp.rarity]);
    const low = fishInfo(sp.id, sp.min);
    const high = fishInfo(sp.id, sp.max);
    assert.equal(low.rarity, sp.rarity);
    assert.ok(low.length > 0 && low.length < high.length && low.power < high.power);
    assert.ok(Number(formatKg(sp.min)) > 0, sp.name);
  }
  assert.equal(formatKg(0.02), '0.02');
  for (const lang of ['en', 'ja', 'zh']) {
    for (const name of [...catalog.map((sp) => sp.name), ...RARITY_NAMES]) {
      assert.ok(dicts[lang][name], lang + ' ' + name);
    }
  }
});

test('12마리 호수에도 모든 종이 자연 등장하고 어종별 체중·대물 수를 지킨다', () => {
  const rand = random(911);
  const seen = new Set();
  let variety = 0;
  for (let i = 0; i < 120; i++) {
    const pond = createPond({ rand, count: 12 });
    assert.equal(pond.fish.length, 12);
    assert.ok(pond.fish.filter((f) => f.w >= BIG_KG).length <= 3);
    assert.ok(pond.fish.filter((f) => f.info.rarity === 3).length <= 1);
    variety += new Set(pond.fish.map((f) => f.sp)).size;
    for (const f of pond.fish) {
      const sp = SPECIES[f.sp];
      assert.ok(f.w >= sp.min && f.w <= sp.max, sp.id);
      seen.add(f.sp);
    }
  }
  assert.equal(seen.size, catalog.length);
  assert.ok(variety / 120 >= 8);
  // 대물 자리가 꽉 찬 경우에도 체중 하한을 지켜야 합니다.
  for (const sp of catalog) {
    const w = rollWeight(sp.id, () => 0.999, false);
    assert.ok(w >= sp.min && w < BIG_KG, sp.id);
  }
});

test('군영 어종은 선두가 잡히면 다른 개체를 따라가고 수면·바닥 어종은 다른 수심에서 헤엄친다', () => {
  for (const id of ['ayu', 'blg']) {
    const pond = createPond({ rand: random(9001), count: 3 });
    for (const f of [...pond.fish]) pond.take(f);
    const lead = pond.spawn(id, null, { x: 0, z: 10 });
    assert.ok(pond.fish.length > 1);
    assert.ok(pond.fish.every((f) => f.school === lead.school && f.sp === id));
    pond.hook(lead, 1);
    pond.update(1 / 30, 1, []);
    assert.equal(pond.fish.filter((f) => f.leader && f.mode === 'roam').length, 1);
  }
  const pond = createPond({ rand: random(82), count: 0 });
  const top = pond.spawn('aro', 1, { x: 0, z: 24 });
  const bottom = pond.spawn('cat', 1, { x: 0, z: 24 });
  assert.ok(top.y > bottom.y + 1);
});

test('강제 입질 없이 전 어종이 찌에 접근하고 쉬움에서 두 번 이상 예신한다', () => {
  const rand = random(777);
  for (const sp of catalog) {
    let caught = false;
    for (let trial = 0; trial < 10 && !caught; trial++) {
      const pond = createPond({ count: 0, assist: ASSIST.easy, rand });
      const fish = pond.spawn(sp.id, (sp.min + sp.max) / 2, { x: 0, z: 15 });
      const lures = [{ slot: 1, active: true, land: 1, twitch: 0, x: 0, z: 18 }];
      for (let n = 0; n < 900 && !caught; n++) {
        for (const e of pond.update(1 / 30, n / 30, lures)) {
          if (e.type !== 'bite') continue;
          assert.equal(e.fish, fish);
          assert.ok(fish.nibsDone >= ASSIST.easy.nibMin);
          caught = true;
        }
      }
    }
    assert.ok(caught, sp.id);
  }
});

test('모든 난이도에서 최대 크기 물고기도 장력을 보며 감으면 잡을 수 있다', () => {
  const rand = random(22);
  for (const sp of catalog) {
    for (const assist of Object.values(ASSIST)) {
      const state = newFight(fishInfo(sp.id, sp.max), 24, 0, 1, rand, assist);
      for (let i = 0; i < 1800 && !state.out; i++) {
        const omega = botReel(state, 1, rand);
        const events = stepFight(state, 1 / 30, { omega, tilt: -Math.sign(state.latVel) }, rand);
        if (!sp.jump) assert.ok(!events.includes('jump'));
      }
      assert.equal(state.out, 'landed', sp.id);
    }
  }
});

test('광각 화면에서도 새로 들어온 물고기는 물가에 갇히지 않고 호수에 진입한다', () => {
  const rand = random(107);
  for (const sp of catalog) {
    const pond = createPond({ count: 0, rand, inView: () => true });
    const fish = pond.spawn(sp.id);
    for (let i = 0; i < 30 * 30 && fish.mode === 'enter'; i++) pond.update(1 / 30, i / 30, []);
    assert.equal(fish.mode, 'roam', sp.id);
  }
});
