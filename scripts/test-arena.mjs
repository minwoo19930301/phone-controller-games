import { incoming, screenHit } from '../public/seoul/incoming.mjs'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createArena, GEAR } from '../public/seoul/arena.mjs'
import { levelHit } from '../public/seoul/levels.mjs'
import { makeCover } from '../public/seoul/ruin-layout.mjs'
import { district, dist, wrap } from '../public/seoul/drive.mjs'

const plan=JSON.parse(readFileSync(new URL('../public/seoul/plan.json',import.meta.url)))
const city=district(plan)
// Small authored encounters keep each ability test independent of the live
// randomized supply distribution, still using normal walk, take and drop.
function make(slots=[1,2],seed=2501){
  const type=({2501:'prism',701:'arc',1101:'gravity',1260:'star',1501:'aurora',1701:'bloom'})[seed] || 'prism'
  return createArena(plan,slots,{bots:false,respawns:0,seed,pickups:[
    {x:36,z:126,type},{x:17.56,z:94.42,type:seed===1701?'spark':'pulse'},
    {x:20,z:145,type:'shield'},{x:61,z:104,type:'heal'}
  ]})
}
const all=Array.from({length:14},(_,i)=>i+1)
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

test('모든 참가자는 빈손으로 시작하고, 출발점 앞에 고정 장비가 없다',()=>{
  const a=createArena(plan,[...all,2,0,15,NaN],{bots:false})
  const s=a.snapshot()
  assert.equal(s.players.length,14)
  assert.ok(s.players.every(p=>!p.bot&&p.hp===5&&p.shield===0&&p.gear===null&&!p.car))
  assert.ok(s.loot.every(i=>!(levelHit(i.x,i.z,.35,i.y)??city.hit(i.x,i.z,.35))))
  assert.ok(s.loot.every(i=>!s.cover.some(b=>Math.abs(i.x-b.x)<b.w/2&&Math.abs(i.z-b.z)<b.d/2)))
  assert.ok(s.cars.every(c=>c.id>0&&!city.hit(c.x,c.z,1.04)))
  a.action(1,'take')
  assert.equal(get(a).gear,null)
  for(let i=0;i<32;i++){
    for(const slot of all)a.input(slot,{y:1})
    a.step(.05)
  }
  const ready=a.snapshot()
  assert.ok(ready.players.every(p=>!p.gear))
  const kits=s.loot.filter(i=>GEAR[i.type])
  assert.equal(kits.length,30)
  assert.ok(kits.every(i=>s.players.every(p=>dist(p,i)>=16.99)))
  assert.ok(kits.every(i=>ready.loot.some(q=>q.id===i.id)))
  assert.ok(ready.players.every(p=>p.kills===0))
})

test('폐허 배치는 대기실과 경기에서 같고 모든 시작점에 통로와 엄폐물이 있다',()=>{
  const {cover,loot,players,cars}=createArena(plan,all).snapshot()
  assert.deepEqual(cover,makeCover(plan))
  assert.deepEqual(cover,make([1],8913).snapshot().cover)
  assert.deepEqual(new Set(cover.map(b=>b.kind)),new Set(['wall','slab','barrier','wreck']))
  assert.ok(loot.some(i=>i.type==='heal'))
  assert.ok(loot.every(i=>i.type==='heal'||GEAR[i.type]))
  const gap=(x,z,b)=>Math.max(Math.abs(b.x-x)-b.w/2,Math.abs(b.z-z)-b.d/2)
  for(const b of cover){
    assert.ok(b.h>=1.6&&b.h<=3&&Math.max(b.w,b.d)<=6)
    assert.ok(loot.every(i=>gap(i.x,i.z,b)>1))
    assert.ok(cars.every(c=>gap(c.x,c.z,b)>3))
    for(let u=-b.w/2;u<=b.w/2;u+=.5)for(let v=-b.d/2;v<=b.d/2;v+=.5){
      assert.ok(!city.hit(b.x+u,b.z+v,.25))
    }
  }
  // A continuous lane remains wide enough for a car between junctions.
  for(let z=95;z<=630;z+=.5){
    const x=26+.027*z
    assert.ok(!city.hit(x,z,1.045))
    assert.ok(cover.every(b=>gap(x,z,b)>1.7))
  }
  for(const p of players){
    const sides=new Set()
    for(const b of cover){
      const dx=b.x-p.x,dz=b.z-p.z
      const forward=dx*Math.sin(p.a)-dz*Math.cos(p.a)
      const side=dx*Math.cos(p.a)+dz*Math.sin(p.a)
      if(dist(p,b)<20&&forward>0&&Math.abs(side)<forward*1.2)sides.add(Math.sign(side))
      for(let k=0;k<=7;k++)assert.ok(gap(p.x+k*Math.sin(p.a),p.z-k*Math.cos(p.a),b)>1)
    }
    assert.deepEqual(sides,new Set([-1,1]),'빈 출발 지점 '+p.slot)
  }
})

test('같은 엄폐물이 이동과 태그를 막고 옆으로 돌아갈 수 있다',()=>{
  const a=make()
  walk(a,1,36,126)
  walk(a,2,30,123)
  face(a,1,2)
  advance(a,1,{fire:true},1)
  assert.equal(get(a,2).hp,5)
  assert.ok(a.snapshot().effects.some(e=>e.type==='prism'&&e.target===null))
  const b=a.snapshot().cover.find(v=>v.kind==='barrier'&&v.z<126&&v.z>122&&Math.abs(v.x-36)<6)
  walk(a,2,b.x,b.z-1.5)
  advance(a,2,{yaw:Math.PI,y:1,run:true},20)
  const q=get(a,2)
  const edge=b.z-b.d/2
  assert.ok(q.z<edge&&q.z>edge-.65&&q.speed===0)
  walk(a,2,30,q.z)
  walk(a,2,30,126)
  face(a,1,2)
  advance(a,1,{fire:true},1)
  assert.ok(get(a,2).hp<5)
})

test('가짜 상태값은 무시하고 입력이 끊기면 멈춘다',()=>{
  const a=make([3])
  assert.deepEqual(a.snapshot().players.map(p=>p.slot),[3])
  a.input(3,{x:NaN,turn:Infinity,y:99,hp:8,gear:'prism',slot:1,car:7})
  a.step(2)
  const p=get(a,3)
  assert.equal(p.hp,5)
  assert.ok(!p.gear&&!p.car&&p.speed===0)
  assert.ok(Number.isFinite(p.x)&&Number.isFinite(p.a))
  a.step(75) // Check the idle player before the second event marks the leader.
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
  assert.equal(get(a,2).hp,5) // Parked coupe blocks the tag.
  walk(a,2,26,111)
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
  assert.deepEqual([get(a,2).hp,get(a,2).shield],[5,11])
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
  assert.ok(get(a,2).hp<5)
  const hp=get(a,2).hp
  a.action(2,'heal')
  a.action(2,'heal')
  assert.deepEqual([get(a,2).hp,get(a,2).heals],[Math.min(5,hp+1),0])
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

test('인원 충원과 폭격, 남은 한 명의 우승, 새 경기 상태를 확인한다',()=>{
  const a=make([1,4])
  const s=a.snapshot()
  a.step(64)
  assert.deepEqual(a.snapshot().strikes,[])
  assert.equal(a.snapshot().nextWave,100)
  a.step(236)
  assert.equal(a.snapshot().phase,'over')
  assert.ok(a.snapshot().time<=300)
  const b=createArena(plan,[1],{bots:true,seed:3})
  b.step(9)
  assert.equal(b.snapshot().players.filter(p=>p.bot).length,13)
  assert.ok(b.snapshot().players.some(p=>p.bot&&p.gear))
  b.step(300)
  const over=b.snapshot()
  assert.equal(over.phase,'over')
  const leaders=over.players.filter(p=>p.rank===1)
  assert.ok(leaders.length&&leaders.every(p=>p.alive))
  assert.equal(over.winner,leaders.length===1?leaders[0].slot:null)
  assert.ok(over.players.every(p=>all.includes(p.rank)))
  assert.deepEqual(make([1,4]).snapshot(),s)
})

// Script only the starting positions and normal controller inputs. Let the
// server clock run the actual city events, collapses and final standings.
const pair=[[36,132,0],[36,130.6,Math.PI]]
const apart=[[36,126,0],[38,129,0]]
const timed=(teams=false,starts=[...pair,...apart])=>createArena(plan,all.slice(0,starts.length),
  {seed:155,bots:false,teams,starts,respawns:0,pickups:[]})
function atLimit(a){
  a.step(299.95-a.snapshot().time)
  const before=a.snapshot()
  assert.equal(before.time,299.95)
  assert.equal(before.phase,'playing')
  assert.equal(before.winner,null)
  assert.ok(before.players.filter(p=>p.alive).length>1)
  a.step(.05)
  const end=a.snapshot()
  assert.equal(end.time,300)
  assert.equal(end.phase,'over')
  assert.deepEqual(end.players.map(p=>p.alive),before.players.map(p=>p.alive))
  a.step(.5)
  assert.deepEqual(a.snapshot(),end)
  return end
}

test('300초에 KO·체력이 같으면 모두 생존한 채 공동 1위로 무승부가 된다',()=>{
  for(const teams of [false,true]){
    const s=atLimit(timed(teams))
    assert.equal(s.winner,null)
    assert.equal(s.winnerTeam,null)
    assert.equal(s.players.length,4)
    assert.ok(s.players.every(p=>p.alive&&p.kills===0&&p.hp===5&&p.rank===1))
  }
})

test('개인전 300초 판정은 체력보다 KO를 우선하고 나머지 동점자는 순위를 공유한다',()=>{
  const a=timed()
  a.step(296.15)
  advance(a,2,{fire:true},1)
  advance(a,1,{fire:true},75)
  const end=atLimit(a)
  assert.equal(end.winner,1)
  assert.equal(end.winnerTeam,null)
  assert.deepEqual(end.players.map(p=>[p.alive,p.kills,p.hp,p.rank]),[
    [true,1,4,1],[false,0,0,4],[true,0,5,2],[true,0,5,2]
  ])
})

test('팀전 300초 판정은 생존 인원이 많은 팀이 상대의 KO가 더 많아도 이긴다',()=>{
  // Two members of A stay inside different buildings until they collapse.
  const a=timed(true,[...pair,[-52,155,0],apart[0],[-45,305,0],apart[1]])
  advance(a,1,{fire:true},75)
  const end=atLimit(a)
  const living=end.players.filter(p=>p.alive)
  assert.deepEqual(living.map(p=>[p.team,p.kills]),[['A',1],['B',0],['B',0]])
  assert.equal(end.winnerTeam,'B')
  assert.ok(living.some(p=>p.team==='B'&&p.slot===end.winner))
  assert.ok(end.players.every(p=>p.rank===(p.team==='B'?1:2)))
})

test('팀전 300초에 생존 수가 같으면 탈락한 팀원의 KO도 합산하고 그 다음에 체력을 비교한다',()=>{
  const a=timed(true,[[-45,305,0],[-45,303.6,Math.PI],...pair])
  advance(a,1,{fire:true},75)
  a.step(296.15)
  advance(a,4,{fire:true},1)
  const byKO=atLimit(a)
  assert.deepEqual(byKO.players.map(p=>[p.alive,p.kills,p.hp]),[
    [false,1,0],[false,0,0],[true,0,4],[true,0,5]
  ])
  assert.equal(byKO.winner,3)
  assert.equal(byKO.winnerTeam,'A')
  const b=timed(true)
  advance(b,2,{fire:true},1)
  const byHP=atLimit(b)
  assert.ok(byHP.players.every(p=>p.alive&&p.kills===0))
  assert.deepEqual(byHP.players.map(p=>p.hp),[4,5,5,5])
  assert.equal(byHP.winnerTeam,'B')
})

test('빈 화면 시점 변경은 이동과 독립이고 걷기, 조깅, 질주 속도는 방향에 무관하다',()=>{
  const a=make([1]),before=get(a)
  advance(a,1,{yaw:Math.PI*4+.6},3)
  assert.equal(get(a).a,.6)
  assert.equal(dist(get(a),before),0)
  advance(a,1,{yaw:NaN},2)
  assert.equal(get(a).a,.6)
  for(const [m,speed] of [[{walk:true},2.45],[{},4.95],[{run:true},8.35]]){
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

test('탑승자 대신 차량의 HP가 줄고, 파괴된 차량은 재탑승할 수 없는 장애물이 된다',()=>{
  const a=make()
  const {cover,...frame}=a.snapshot()
  assert.ok(cover.length>0)
  assert.deepEqual(a.snapshot({includeCover:false}),frame)
  assert.ok(frame.cars.every(c=>c.hp===100))
  walk(a,1,36,126)
  walk(a,2,33,118)
  a.action(2,'car')
  for(const hp of [61,22,0]){
    advance(a,1,{fire:true},1)
    const {cars,effects}=a.snapshot(),c=cars[0]
    assert.equal(c.hp,hp)
    assert.equal(get(a,2).hp,5)
    assert.ok(effects.some(e=>e.car===c.id&&e.type==='prism'&&e.target===null))
    const explosions=effects.filter(e=>e.type==='wreck')
    if(hp){
      assert.equal(c.driver,2)
      assert.equal(explosions.length,0)
      a.step(1)
    }else{
      assert.equal(c.driver,null)
      assert.equal(c.speed,0)
      assert.equal(get(a,2).car,null)
      assert.ok(dist(get(a,2),c)>1.5)
      assert.equal(explosions.length,1)
      const e=explosions[0]
      assert.deepEqual([e.x,e.z,e.car,e.slot],[c.x,c.z,1,1])
    }
  }
  a.step(1)
  a.action(2,'car')
  assert.equal(get(a,2).car,null)
  advance(a,2,{y:1,yaw:Math.PI/2},20)
  assert.ok(dist(get(a,2),a.snapshot().cars[0])>1.3)
  advance(a,1,{fire:true},1)
  assert.equal(a.snapshot().cars[0].hp,0)
  assert.ok(!a.snapshot().effects.some(e=>e.type==='wreck'))
  assert.equal(make().snapshot().cars[0].hp,100)
})

test('차량 충돌은 속도에 따라 한 번만 태그하고 저속 접촉은 피해를 주지 않는다',()=>{
  const losses=[]
  for(const z of [115,108,99]){
    const a=make()
    walk(a,1,36,123)
    a.action(1,'car')
    walk(a,2,36,z)
    const bumps=new Set()
    for(let i=0;i<55;i++){
      advance(a,1,{y:1},1)
      for(const e of a.snapshot().effects.filter(e=>e.type==='bump')){
        assert.deepEqual([e.slot,e.target,e.car],[1,2,1])
        bumps.add(e.id)
      }
    }
    const victim=get(a,2),car=a.snapshot().cars[0]
    assert.ok(dist(victim,car)<3.4)
    assert.equal(bumps.size,z===115?0:1)
    losses.push(5-victim.hp)
    advance(a,1,{y:1},40)
    assert.equal(get(a,2).hp,victim.hp)
    assert.equal(a.snapshot().cars[0].hp,car.hp)
    assert.equal(get(a).hp,5)
  }
  assert.ok(losses[0]===0&&losses[1]>0&&losses[2]>losses[1])
})

test('주차 중 입은 피해는 탑승 후에도 유지되고 충돌로 파괴되면 안전하게 내린다',()=>{
  const a=make([1])
  walk(a,1,36,126)
  advance(a,1,{fire:true},21)
  assert.equal(a.snapshot().cars[0].hp,22)
  walk(a,1,36,123)
  a.action(1,'car')
  assert.equal(get(a).car,1)
  assert.equal(a.snapshot().cars[0].hp,22)
  for(let i=0;i<60&&get(a).car;i++)advance(a,1,{x:-.15,y:1},1)
  const p=get(a),s=a.snapshot()
  assert.ok(p.alive&&!p.car&&p.hp===5)
  assert.ok(!city.hit(p.x,p.z,.35))
  assert.ok(s.cover.every(b=>Math.abs(p.x-b.x)>b.w/2+.35||Math.abs(p.z-b.z)>b.d/2+.35))
  assert.equal(s.cars[0].hp,0)
  assert.equal(s.cars[0].driver,null)
  assert.ok(s.effects.some(e=>e.type==='wreck'&&e.car===1))
})

test('AI 경기도 각 차량의 HP와 운전자 상태를 유지한다',()=>{
  const a=createArena(plan,[],{seed:3})
  for(let i=0;i<300;i++){
    a.step(1)
    const s=a.snapshot({includeCover:false})
    for(const c of s.cars){
      assert.ok(c.hp>=0&&c.hp<=100)
      if(c.hp===0)assert.ok(c.driver===null&&c.speed===0)
      assert.equal(s.players.find(p=>p.car===c.id)?.slot??null,c.driver)
    }
    if(s.phase==='over')break
  }
  assert.equal(a.snapshot().phase,'over')
})

// Route four players into the open lane. Each seed gives the first slot a
// different pickup, and every effect still has to pass the normal server checks.
function cluster(seed){
  const a=make([1,2,9,10],seed)
  walk(a,1,36,126)
  walk(a,1,28,126)
  walk(a,1,28,114)
  walk(a,2,17.56,94.42)
  walk(a,2,28,100)
  walk(a,9,48,106)
  walk(a,9,32,100)
  walk(a,10,-5,95)
  walk(a,10,24,100)
  face(a,1,2)
  return a
}

test('번개 부채는 한 번 맞힌 상대를 건너뛰고 가까운 두 명에게 차례로 이어진다',()=>{
  const a=cluster(701)
  advance(a,1,{fire:true,aim:true},1)
  const tags=a.snapshot().effects.filter(e=>e.type==='arc')
  assert.deepEqual(tags.map(e=>e.hop||0),[0,1,2])
  assert.deepEqual(new Set(tags.map(e=>e.target)),new Set([2,9,10]))
  assert.deepEqual(tags.map(e=>get(a,e.target).hp),[4,4,4])
  for(let i=1;i<3;i++){
    assert.equal(tags[i].slot,1)
    assert.deepEqual([tags[i].x,tags[i].z],[tags[i-1].tx,tags[i-1].tz])
  }
})

test('중력 구슬은 같은 중심으로 주위 참가자를 당겼다가 놓아준다',()=>{
  const a=cluster(1101)
  advance(a,1,{fire:true},1)
  const tags=a.snapshot().effects.filter(e=>e.type==='gravity')
  assert.equal(tags.length,3)
  const center={x:tags[0].cx,z:tags[0].cz}
  assert.deepEqual([1,2,9,10].map(slot=>get(a,slot).hp),[5,4,4,4])
  a.step(.5)
  for(const {target,tx,tz,cx,cz} of tags){
    assert.deepEqual({x:cx,z:cz},center)
    assert.ok(dist(get(a,target),center)+2<dist({x:tx,z:tz},center))
    assert.equal(get(a,target).speed,0)
  }
})

test('별빛 왕관은 조준할 때 범위가 좁아진다',()=>{
  const a=cluster(1260)
  const hp=()=>[2,9,10].map(slot=>get(a,slot).hp)
  advance(a,1,{fire:true},1)
  assert.deepEqual(hp(),[4,4,4])
  a.step(.55)
  advance(a,1,{fire:true,aim:true},1)
  assert.deepEqual(hp(),[3,4,4])
})

test('생명 연꽃은 보호막을 제외한 피해만 흡수하고 체력 한도를 넘지 않는다',()=>{
  const a=make([1,2],1701)
  walk(a,1,36,126)
  walk(a,2,17.56,94.42)
  walk(a,2,26,132)
  walk(a,2,20,145)
  walk(a,2,26,132)
  face(a,2,1)
  advance(a,2,{fire:true},2)
  assert.equal(get(a).hp,4)
  face(a,1,2)
  for(const [shield,hp,healed] of [[35,4,0],[20,4,0],[5,4,0],[0,5,1],[0,5,0]]){
    advance(a,1,{fire:true},1)
    const hit=a.snapshot().effects.find(e=>e.type==='bloom')
    assert.equal(hit.target,2)
    assert.deepEqual([get(a,2).shield,get(a).hp,hit.healed||0],[shield,hp,healed])
    a.step(.45)
  }
})

test('조준은 장비가 있을 때만 켜지고 옆으로 움직여도 시선을 유지한다',()=>{
  const a=make([1])
  a.input(1,{aim:true})
  assert.equal(get(a).aim,false)
  walk(a,1,36,126)
  for(let i=0;i<5;i++){
    a.input(1,{x:1,aim:true,run:true,yaw:0})
    a.step(.05)
  }
  assert.deepEqual([get(a).aim,get(a).speed,get(a).face],[true,2.45,0])
  a.step(.5)
  assert.equal(get(a).aim,false)
  walk(a,1,36,123)
  a.input(1,{aim:true})
  a.action(1,'car')
  assert.equal(get(a).car,1)
  a.input(1,{aim:true})
  assert.equal(get(a).aim,false)
  a.action(1,'car')
  assert.equal(get(a).aim,false)
  a.input(1,{aim:true})
  a.action(1,'drop')
  assert.equal(get(a).aim,false)
})

test('조준 중 위로 빗나가면 지상 상대를 태그하지 않고 기본 시점의 조준 보정은 유지한다',()=>{
  const a=make()
  walk(a,1,36,126)
  walk(a,2,26,132)
  face(a,1,2)
  advance(a,1,{fire:true,aim:true,pitch:.4},1)
  assert.equal(get(a,2).hp,5)
  assert.ok(a.snapshot().effects.find(e=>e.type==='prism').ty>2)
  a.step(1)
  advance(a,1,{fire:true,pitch:.4},1)
  assert.equal(get(a,2).hp,4)
})

test('정면을 조준하면 기본 사거리보다 먼 상대에게 닿는다',()=>{
  const a=make([1,2],1701)
  walk(a,1,36,126)
  walk(a,1,28,128)
  walk(a,2,17.56,94.42)
  walk(a,2,28,100)
  face(a,1,2)
  const d=dist(get(a),get(a,2))
  assert.ok(d>GEAR.bloom.range&&d<GEAR.bloom.range*1.2)
  advance(a,1,{fire:true},1)
  assert.equal(get(a,2).hp,5)
  a.step(GEAR.bloom.delay)
  advance(a,1,{aim:true,fire:true},1)
  assert.equal(get(a,2).hp,4)
})

test('피격 방향을 화면 비율과 회전에 맞춰 표시하고 같은 이벤트는 한 번만 반영한다',()=>{
  const h=incoming(),p={slot:2,car:11},s={round:1,effects:[]}
  h.read(s,p,0)
  const hit={id:1,slot:1,target:2,x:22,z:5,tx:0,tz:5,type:'pulse'}
  s.effects.push(hit)
  h.read(s,p,20)
  h.read(s,p,50)
  const [a]=h.active(60)
  assert.equal(a.time,20)
  assert.equal(h.active(60).length,1)
  const right=screenHit(a.bearing,0,850,350)
  assert.equal(right.side,'right')
  assert.equal(right.x,100)
  assert.equal(screenHit(a.bearing,Math.PI/2,850,350).side,'front')
  assert.equal(screenHit(a.bearing,-Math.PI/2,850,350).side,'back')
  assert.equal(screenHit(a.bearing,Math.PI,850,350).side,'left')
  for(let i=0;i<8;i++){
    const {x,y}=screenHit(i*Math.PI/4,0,811,375)
    assert.ok(x>=-.001&&x<=100.001&&y>=-.001&&y<=100.001)
    assert.ok(Math.min(x,y,100-x,100-y)<.001)
  }
  s.effects.push({...hit,id:2,target:3},{...hit,id:3,slot:2})
  h.read(s,p,1000)
  assert.equal(h.active(1070).length,0)
  s.effects.push({...hit,id:4,target:null,car:11})
  h.read(s,{slot:2},1100)
  assert.equal(h.active(1100).length,1)
  h.read({...s,round:2},p,1150)
  assert.deepEqual(h.active(1150),[])
})

test('극광은 조준 시 한 명에게만 적용되고 재충전 중에는 다시 발동하지 않는다',()=>{
  const a=cluster(1501)
  const p=get(a), q=get(a,2)
  assert.equal(p.gear,'aurora')
  const yaw=Math.atan2(q.x-p.x,p.z-q.z)
  advance(a,1,{fire:true,aim:true,yaw},1)
  assert.deepEqual([2,9,10].map(i=>get(a,i).hp),[3,5,5])
  const h=incoming()
  h.read({...a.snapshot(),effects:[]},p,0)
  h.read(a.snapshot(),p,40)
  assert.equal(h.remaining(140),1550)
  advance(a,1,{fire:true,aim:true,yaw},12)
  assert.equal(get(a,2).hp,3)
  assert.equal(h.remaining(1690),0)
})
