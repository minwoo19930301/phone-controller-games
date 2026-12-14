import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createArena,MAX_HP,PUNCH_DELAY} from '../public/seoul/arena.mjs'
import {BUILDINGS} from '../public/seoul/levels.mjs'
import {SKILLS} from '../public/seoul/powers.mjs'
import {incoming} from '../public/seoul/incoming.mjs'

const plan=JSON.parse(readFileSync(new URL('../public/seoul/plan.json',import.meta.url)))
const start=[36,132,0],far=[0,113,Math.PI],close=[36,130.6,Math.PI]
const match=(starts=[start,far],extras={})=>createArena(plan,starts.map((_,i)=>i+1),
 {seed:25,bots:false,starts,pickups:[],...extras})
const read=g=>g.snapshot({includeCover:false})
const seat=(g,id=1)=>read(g).players.find(p=>p.slot===id)
function tap(g){
 g.input(1,{fire:true})
 g.input(1,{fire:false})
 g.step(1/30)
}

test('모든 캐릭터가 제자리 점프를 하고 공중 연타로 높이와 시간을 늘릴 수 없다',()=>{
 for(let avatar=0;avatar<SKILLS.length;avatar++){
  const g=match(undefined,{avatars:[avatar]})
  g.action(1,'jump')
  g.step(.3)
  const p=seat(g)
  assert.equal(p.air,'jump')
  assert.ok(p.y>.9&&p.y<1.1)
  assert.equal(p.z,start[1])
  assert.equal(p.cooldown,0)
  g.action(1,'jump')
  tap(g)
  assert.equal(read(g).effects.filter(e=>e.type==='jump').length,1)
  assert.ok(!seat(g).punch)
  g.step(.3)
  assert.equal(seat(g).air,null)
  assert.equal(seat(g).y,0)
 }
})

test('방향 점프는 스틱 방향으로 진행하고 실내 벽, 다른 참가자와 차량을 통과하지 않는다',()=>{
 const east=match()
 east.input(1,{x:1,run:true})
 east.action(1,'jump')
 east.step(.28)
 assert.ok(seat(east).x>38&&seat(east).z===132)
 const g=match([[-54,159.8,-Math.PI/2],far])
 g.input(1,{y:1,run:true})
 g.action(1,'jump')
 g.step(.7)
 assert.ok(seat(g).x>-55&&seat(g).x<-54)
 assert.equal(seat(g).y,0)
 const pair=match([start,close])
 pair.input(1,{y:1,run:true})
 pair.action(1,'jump')
 pair.step(.7)
 assert.ok(seat(pair).z>seat(pair,2).z+.7)
 const car=match([[36,123,0],far])
 car.action(1,'car')
 assert.ok(seat(car).car)
 car.action(1,'jump')
 assert.ok(!seat(car).jumping)
})

test('옥상에서 보통 점프로 떨어지면 기존 낙하 피해를 받는다',()=>{
 const b=BUILDINGS[0]
 const g=match([[b.x+b.w/2-.24,b.z,Math.PI/2,b.h],far])
 g.input(1,{y:1})
 g.action(1,'jump')
 g.step(.22)
 assert.equal(seat(g).level,'fall')
 g.step(1.25)
 assert.equal(seat(g).y,0)
 assert.ok(seat(g).hp<MAX_HP)
})

test('맨손 탭은 한 명에게만 적중하고 재사용 시간과 좌우 모션을 공유한다',()=>{
 const g=match([start,close,[36.8,130.5,Math.PI]])
 const hit=incoming()
 hit.read(read(g),seat(g,2),1)
 tap(g)
 const first=read(g)
 assert.ok(seat(g).punch>0)
 assert.equal(seat(g,2).hp,MAX_HP-1)
 assert.equal(seat(g,3).hp,MAX_HP)
 assert.equal(first.effects.filter(e=>e.type==='punch'&&e.target===2).length,1)
 hit.read(first,seat(g,2),2)
 assert.equal(hit.active(2).length,1)
 tap(g)
 assert.equal(seat(g,2).hp,MAX_HP-1)
 g.step(PUNCH_DELAY)
 tap(g)
 assert.ok(seat(g).punch<0)
 assert.equal(seat(g,2).hp,MAX_HP-2)
 assert.equal(seat(g).ammo,0)
})

test('주먹은 등 뒤, 거리 밖, 다른 층, 실내 벽 뒤와 아군에게 피해를 주지 않는다',()=>{
 for(const [starts,opts={}] of [
  [[start,[36,133,0]]],[[start,[36,129,0]]],
  [[[-52,155,0,11.2],[-52,154,0,0]]],
  [[[-54.4,159.8,-Math.PI/2],[-56,159.8,0]]],
  [[start,far,close],{teams:true}]
 ]){
  const g=match(starts,opts)
  tap(g)
  assert.ok(read(g).players.every(p=>p.hp===MAX_HP))
  assert.equal(read(g).effects.find(e=>e.type==='punch').target,null)
 }
})

test('장비를 주우면 주먹 버튼 입력이 기존 장비로 바뀐다',()=>{
 const g=match([start,close],{pickups:[{type:'pulse',x:36,z:132}]})
 g.step(.1)
 assert.equal(seat(g).gear,'pulse')
 tap(g)
 assert.ok(!seat(g).punch)
 assert.ok(read(g).effects.some(e=>e.type==='pulse'))
})
