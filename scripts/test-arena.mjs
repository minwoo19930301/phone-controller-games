import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createArena, GEAR } from '../public/seoul/arena.mjs'
import { district, dist, wrap } from '../public/seoul/drive.mjs'

const plan=JSON.parse(readFileSync(new URL('../public/seoul/plan.json',import.meta.url)))
const city=district(plan)
const make=(slots=[1,2],seed=456)=>createArena(plan,slots,{bots:false,seed})
const all=Array.from({length:10},(_,i)=>i+1)
const get=(a,slot=1)=>a.snapshot().players.find(p=>p.slot===slot)
function advance(a,slot,m,ticks){
  for(let i=0;i<ticks;i++){a.input(slot,m);a.step(.05)}
  a.input(slot,{})
}
// Use the same normalized controls as the phones. No test-only teleport or health API.
function walk(a,slot,x,z) {
  for(let i=0;i<250;i++) {
    const p=get(a,slot),dx=x-p.x,dz=z-p.z,d=Math.hypot(dx,dz)
    if(d<.3){a.input(slot,{});return}
    const c=Math.cos(p.a),s=Math.sin(p.a)
    a.input(slot,{x:(dx*c+dz*s)/d,y:(dx*s-dz*c)/d,run:true})
    a.step(.05)
  }
  assert.fail('walking blocked at '+JSON.stringify(get(a,slot)))
}
function face(a,slot,other) {
  for(let i=0;i<36;i++) {
    const p=get(a,slot),q=get(a,other)
    const d=wrap(Math.atan2(q.x-p.x,p.z-q.z)-p.a)
    if(Math.abs(d)<.02){a.input(slot,{});return}
    a.input(slot,{turn:d/.135})
    a.step(.05)
  }
  assert.fail('turn failed')
}

test('모든 참가자는 빈손으로 시작하고, 앞으로 이동하면 각자 첫 장비를 줍는다',()=>{
  const a=make([...all,2,0,11,NaN])
  const s=a.snapshot()
  assert.equal(s.players.length,10)
  assert.ok(s.players.every(p=>!p.bot&&p.hp===100&&p.shield===0&&p.gear===null&&!p.car))
  assert.ok(s.loot.every(i=>!city.hit(i.x,i.z,.35)))
  assert.ok(s.loot.every(i=>!s.cover.some(b=>Math.abs(i.x-b.x)<b.w/2&&Math.abs(i.z-b.z)<b.d/2)))
  assert.ok(s.cars.every(c=>c.id>0&&!city.hit(c.x,c.z,1.04)))
  a.action(1,'take')
  assert.equal(get(a).gear,null)
  for(let i=0;i<32;i++){
    for(const slot of all)a.input(slot,{y:1})
    a.step(.05)
  }
  const ready=a.snapshot()
  assert.ok(ready.players.every(p=>GEAR[p.gear]))
  assert.equal(ready.loot.length,s.loot.length-10)
  assert.equal(new Set(ready.players.map(p=>p.gear)).size,4)
  assert.equal(s.players[0].gear,null)
  a.action(1,'drop')
  a.step(.25)
  assert.equal(get(a).gear,null)
  a.action(1,'take')
  assert.equal(get(a).gear,ready.players[0].gear)
  assert.ok(ready.players.every(p=>p.kills===0))
})

test('가짜 상태값은 무시하고 입력이 끊기면 멈춘다',()=>{
  const a=make([3])
  assert.deepEqual(a.snapshot().players.map(p=>p.slot),[3])
  a.input(3,{x:NaN,turn:Infinity,y:99,hp:8,gear:'prism',slot:1,car:7})
  a.step(2)
  const p=get(a,3)
  assert.equal(p.hp,100)
  assert.ok(!p.gear&&!p.car&&p.speed===0)
  assert.ok(Number.isFinite(p.x)&&Number.isFinite(p.a))
  a.step(180)
  assert.deepEqual(get(a,3),p)
  assert.equal(a.snapshot().phase,'playing')
})

test('태그의 시야와 장애물, 빠른 탭, 탈락 순위, 획득물, 종료 상태가 일치한다',()=>{
  const a=make()
  walk(a,1,36,126)
  assert.equal(get(a).gear,'prism')
  walk(a,2,17.56,94.42)
  walk(a,2,36,107)
  face(a,1,2)
  const gear=get(a,2).gear
  a.input(1,{fire:true})
  a.input(1,{fire:false})
  a.step(.05)
  assert.ok(a.snapshot().effects.some(e=>e.type==='prism'&&e.target===null))
  assert.equal(get(a,2).hp,100) // Parked coupe blocks the tag.
  walk(a,2,24,111)
  face(a,1,2)
  assert.ok(gear)
  advance(a,1,{fire:true},90)
  const end=a.snapshot()
  assert.equal(end.phase,'over')
  assert.equal(end.winner,1)
  assert.equal(get(a).kills,1)
  assert.equal(get(a,2).rank,2)
  assert.ok(!get(a,2).alive&&!get(a,2).gear)
  assert.ok(end.loot.some(i=>i.type===gear&&dist(i,get(a,2))<.1))
  a.input(2,{run:true,y:1})
  a.action(1,'drop')
  a.step(12)
  assert.deepEqual(a.snapshot(),end)
})

test('회복팩은 피해를 입은 뒤 한 번 소모하고 방어막은 체력보다 먼저 닳는다',()=>{
  const a=make()
  walk(a,1,36,126)
  walk(a,2,26,132)
  walk(a,2,20,145)
  assert.equal(get(a,2).shield,50)
  face(a,1,2)
  advance(a,1,{fire:true},2)
  assert.deepEqual([get(a,2).hp,get(a,2).shield],[100,11])
  walk(a,2,20,137)
  walk(a,2,30,135)
  walk(a,2,60,121)
  walk(a,2,61,104)
  walk(a,2,60,120)
  assert.equal(get(a,2).heals,1)
  a.action(2,'heal')
  assert.equal(get(a,2).heals,1)
  face(a,1,2)
  advance(a,1,{fire:true},22)
  assert.ok(get(a,2).hp<100)
  const hp=get(a,2).hp
  a.action(2,'heal')
  a.action(2,'heal')
  assert.deepEqual([get(a,2).hp,get(a,2).heals],[Math.min(100,hp+45),0])
})

test('정차한 차량을 다른 참가자가 가져갈 수 있고 재탈취 유예와 승하차 조건이 있다',()=>{
  const a=make()
  walk(a,1,36,123)
  walk(a,2,33,118)
  a.action(1,'car')
  assert.equal(get(a).car,1)
  a.action(2,'car')
  assert.equal(get(a).car,1)
  a.step(2.2)
  a.action(2,'car')
  assert.equal(get(a,2).car,1)
  assert.equal(a.snapshot().cars[0].driver,2)
  assert.equal(get(a).car,null)
  assert.ok(!city.hit(get(a).x,get(a).z))
  advance(a,2,{y:1},18)
  assert.ok(get(a,2).speed>3)
  a.action(2,'car')
  assert.equal(get(a,2).car,1)
  advance(a,2,{brake:true},15)
  a.action(2,'car')
  assert.equal(get(a,2).car,null)
  assert.equal(a.snapshot().cars[0].driver,null)
})

test('인원 충원과 자기장 축소, 남은 한 명의 우승, 새 경기 상태를 확인한다',()=>{
  const a=make([1,4])
  const s=a.snapshot()
  a.step(64)
  assert.ok(a.snapshot().zone.r<s.zone.r)
  a.step(150)
  assert.equal(a.snapshot().winner,4)
  const b=createArena(plan,[1],{bots:true,seed:3})
  b.step(9)
  assert.equal(b.snapshot().players.filter(p=>p.bot).length,9)
  assert.ok(b.snapshot().players.some(p=>p.bot&&p.gear))
  b.step(210)
  const over=b.snapshot()
  assert.equal(over.players.filter(p=>p.alive).length,1)
  assert.equal(over.winner,over.players.find(p=>p.alive).slot)
  assert.deepEqual(over.players.map(p=>p.rank).sort((x,y)=>x-y),all)
  assert.deepEqual(make([1,4]).snapshot(),s)
})

test('빈 화면 시점 변경은 이동과 독립이고 걷기, 조깅, 질주 속도는 방향에 무관하다',()=>{
  const a=make([1]),before=get(a)
  advance(a,1,{yaw:Math.PI*4+.6},3)
  assert.equal(get(a).a,.6)
  assert.equal(dist(get(a),before),0)
  advance(a,1,{yaw:NaN},2)
  assert.equal(get(a).a,.6)
  for(const [m,speed] of [[{walk:true},1.7],[{},3.65],[{run:true},6.4]]){
    advance(a,1,{...m,x:1,y:1},7)
    assert.equal(get(a).speed,speed)
  }
  a.step(.04)
  assert.equal(get(a).speed,0)
})

test('중계용 상하 시선과 차 안의 둘러보기는 독립적이며 조작 중단과 승하차 때 초기화된다',()=>{
  const a=make([1])
  const view=()=>[get(a).pitch,get(a).pan]
  assert.deepEqual(view(),[0,0])
  a.input(1,{pitch:-2,pan:2})
  assert.deepEqual(view(),[-.68,0])
  a.input(1,{pitch:NaN,pan:'0.1'})
  assert.deepEqual(view(),[0,0])
  walk(a,1,36,123)
  a.input(1,{pitch:.2})
  a.action(1,'car')
  assert.equal(get(a).car,1)
  assert.deepEqual(view(),[0,0])
  const before=a.snapshot().cars[0]
  a.input(1,{pitch:3,pan:81,yaw:1})
  a.step(.08)
  assert.deepEqual(view(),[.56,3.14])
  assert.deepEqual(a.snapshot().cars[0],before)
  a.input(1,{pitch:-.12,pan:-1.47})
  assert.deepEqual(view(),[-.12,-1.47])
  a.step(.5)
  assert.deepEqual(view(),[0,0])
  a.input(1,{pitch:.12,pan:2})
  a.action(1,'car')
  assert.equal(get(a).car,null)
  assert.deepEqual(view(),[0,0])
})
