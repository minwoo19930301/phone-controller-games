import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

const load = name => readFileSync(new URL('../public/kart/' + name, import.meta.url));
const moduleOf = name => import('data:text/javascript;base64,' + load(name).toString('base64'));
const { Road, Drive, LEN } = await moduleOf('drive.js');
const { ITEMS, gates, column, prize, collect, activate, updatePatches } = await moduleOf('items.js');
const road = new Road(JSON.parse(load('line.json')).points);
const car = (d,lap = 1) => Object.assign(new Drive(road), { d, lap, speed:60, slot:1 });
function use(source,item,rivals) {
  source.item = item;
  const impacts = [];
  assert.equal(activate(source, [source,...rivals], [], LEN, (...args) => impacts.push(args)), true);
  assert.equal(source.item, '');
  return impacts;
}

test('게이트마다 서로 다른 공격 세 개와 실드, 터보가 있고 한 차선에서도 전 종류가 나온다', () => {
  const lanes = [-2,-1,0,1,2];
  for (const [n,d] of gates.entries()) {
    const row = new Set(lanes.map(lane => prize(n,lane)));
    assert.equal(row.size, 5);
    assert.ok(row.has('shield') && row.has('turbo'));
    for (const side of [-1,1]) {
      const p = car(d);
      p.offset = side * road.at(d).w * .949;
      collect(p,d-.1);
      assert.equal(p.item, prize(n,side*2));
    }
  }
  for (const lane of lanes) {
    const all = gates.map((d,n) => {
      const p = car(d);
      p.offset = column(lane,road.at(d).w);
      collect(p,d-.1);
      assert.equal(p.item, prize(n,lane));
      return p.item;
    });
    assert.deepEqual(new Set(all), new Set(Object.keys(ITEMS)));
  }
});

test('번개는 완주한 차를 제외하고 가장 앞선 상대에게 떨어진다', () => {
  const me = car(LEN-14), ahead = car(LEN-1), first = car(18,2);
  const done = Object.assign(car(50,2), {done:true});
  assert.deepEqual(use(me,'bolt',[ahead,done,first]), [[me,first,'bolt',false]]);
  assert.ok(first.speed < 60 && first.slow && !ahead.slow && !done.slow);
  assert.deepEqual(use(first,'bolt',[me,done,ahead]), [[first,ahead,'bolt',false]]);
  assert.equal(first.cast, 'bolt');
});

test('자석은 가까운 앞차의 가속을 빼앗고, 실드에 막히면 가속을 얻지 못한다', () => {
  const me = car(130), near = car(134), far = car(200), behind = car(129);
  near.shield = 5;
  near.boost = 2;
  const rivals = [far,behind,near];
  assert.deepEqual(use(me,'magnet',rivals), [[me,near,'magnet',true]]);
  assert.ok(!me.boost && near.boost && near.blocked && !near.shield);
  assert.deepEqual(use(me,'magnet',rivals), [[me,near,'magnet',false]]);
  assert.ok(me.boost && near.slow && !near.boost && !far.slow && !behind.slow);
});

test('역풍은 직전 바퀴의 뒤차까지 포함해 가까운 두 대만 감속한다', () => {
  const me = car(20,2), near = car(5,2), next = car(LEN-9), far = car(LEN-30), ahead = car(50,2);
  const impacts = use(me,'gust',[far,next,ahead,near]);
  assert.deepEqual(impacts.map(args => args[1]), [near,next]);
  assert.ok(near.slow && next.slow && !far.slow && !ahead.slow);
});

test('파도는 앞뒤 35m 이내에 한 번씩 적용되며 실드와 중복 감속을 개별 처리한다', () => {
  const me = car(LEN-10), behind = car(LEN-45), ahead = car(25,2), far = car(26,2), shield = car(2,2);
  shield.shield = 4;
  const impacts = use(me,'wave',[behind,ahead,far,shield]);
  assert.deepEqual(impacts.map(([,q,,blocked]) => [q,blocked]), [[behind,false],[ahead,false],[shield,true]]);
  assert.ok(behind.slow && ahead.slow && !shield.slow && !far.slow && !me.slow);
  const speed = behind.speed;
  use(me,'wave',[behind]);
  assert.equal(behind.speed,speed);
});

test('공격 대상이 없으면 짧은 부스트를 받고 버블도 실제 충돌할 때만 방어를 알린다', () => {
  const me = car(85), other = car(81);
  for (const item of ['bolt','magnet','gust','wave','pulse']) {
    me.boost = 0;
    assert.deepEqual(use(me,item,[]), []);
    assert.ok(me.boost > 0 && me.boost < 2.4);
  }
  const patches = [], impacts = [], hit = (...args) => impacts.push(args);
  me.item = 'foam';
  other.shield = 4;
  activate(me,[me,other],patches,LEN,hit);
  assert.equal(impacts.length,0);
  updatePatches(patches,[me,other],1/120,LEN,hit);
  assert.deepEqual(impacts,[[me,other,'foam',true]]);
});

test('선두와 추격자 모두 실드로 공격을 한 번만 막고, 다음 피격 때는 방어 표시가 사라진다', () => {
  for (const item of ['bolt','magnet','gust','wave','pulse']) {
    const me = car(120), target = car(item === 'gust' ? 110 : 130);
    use(target,'shield',[me]);
    assert.deepEqual(use(me,item,[target]), [[me,target,item,true]]);
    assert.ok(!target.shield && target.blocked && !target.slow && target.speed === 60);
    assert.deepEqual(use(me,item,[target]), [[me,target,item,false]]);
    assert.ok(!target.blocked && target.slow && target.speed < 60);
    assert.equal(target.effect, item);
  }
});

test('같은 길로 달리는 다섯 명의 개인 화면과 실제 획득 아이템이 일치하고 서로 다르다', () => {
  const drivers = [1,2,3,4,5].map(slot => Object.assign(car(gates[0]), { slot, offset:0 }));
  for (const p of drivers) {
    collect(p, p.d-.1);
    assert.equal(p.item, prize(0,0,p.slot));
  }
  assert.deepEqual(drivers.map(p=>p.item), ['gust','bolt','turbo','pulse','shield']);
});
