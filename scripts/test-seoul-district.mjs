import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createArena,GEAR,teamFor} from '../public/seoul/arena.mjs'
import {dist} from '../public/seoul/drive.mjs'
import {BUILDINGS,TUNNEL} from '../public/seoul/levels.mjs'

const plan=JSON.parse(readFileSync(new URL('../public/seoul/plan.json', import.meta.url)))
const seats=[1,2,3,4,5,6,7,8,9,10]
const match=(starts,pickups=[],teams=false)=>createArena(plan,seats.slice(0,starts.length),{bots:false,starts,pickups,teams})
const player=(game,n=1)=>game.snapshot({includeCover:false}).players.find(p=>p.slot===n)
const move=(game,input,seconds,n=1)=>{
  while(seconds>1e-7){
    const dt=Math.min(seconds,.1)
    game.input(n,input)
    game.step(dt)
    seconds-=dt
  }
  game.input(n,{})
}
const kit=(x,z,type='prism',y=0)=>({x,z,type,y})
const press=(game,pitch=0,slot=1)=>{
  game.input(slot,{fire:true,aim:true,pitch})
  game.step(.05)
  game.input(slot,{})
}

test('장비는 6곳에서 시작하고 한 번씩만 추가되며 탄수는 버리거나 바꿔도 보존된다',()=>{
  const game=createArena(plan,[1],{bots:false,seed:241})
  const count=()=>game.snapshot().loot.filter(i=>GEAR[i.type]).length
  assert.equal(count(),6)
  for(const [elapsed,n] of [[20,6],[3,7],[21,8],[21,9],[22,10],[144,10]]){
    game.step(elapsed)
    assert.equal(count(),n)
  }
  const m=match([[36,132,Math.PI]], [kit(36,132)])
  m.step(.05)
  const cap=player(m).capacity
  assert.ok(cap>0)
  press(m)
  assert.equal(player(m).ammo,cap-1)
  m.action(1,'drop')
  m.step(.25)
  assert.equal(player(m).gear,null)
  assert.equal(m.snapshot().loot[0].ammo,cap-1)
  m.action(1,'take')
  assert.equal(player(m).ammo,cap-1)
  m.action(1,'reload')
  press(m)
  assert.ok(player(m).reload>0)
  m.step(1.6)
  assert.deepEqual([player(m).ammo,player(m).reserve],[cap,cap-1])
  move(m,{fire:true},34)
  assert.equal(player(m).ammo+player(m).reserve,0)
  m.action(1,'drop')
  m.step(.25)
  m.action(1,'take')
  press(m)
  assert.equal(player(m).ammo+player(m).reserve,0)
  assert.equal(m.snapshot().effects.filter(e=>GEAR[e.type]).length,0)
})
test('빈 장비는 충전팩 1개로 한 번만 재충전할 수 있다',()=>{
  const game=match([[36,132,0]], [kit(36,132),kit(36,126,'ammo')])
  game.step(.05)
  move(game,{fire:true},32)
  assert.equal(player(game).ammo+player(game).reserve,0)
  move(game,{y:1},1.25)
  assert.ok(player(game).reload>0)
  game.step(2)
  assert.equal(player(game).ammo,player(game).capacity)
  assert.equal(player(game).reserve,0)
  assert.equal(game.snapshot().loot.length,0)
})
test('서버가 머리 판정을 구분하고 팀원에게는 피해를 주지 않는다',()=>{
  for(const [teams,slot,critical] of [[false,2,true],[false,2,false],[true,3,true]]){
    const game=match([[36,132,0],[36,126,Math.PI],[29,117,0]], [kit(36,132)],teams)
    if(slot===3){
      const friend=match([[36,132,0],[29,117,0],[36,126,Math.PI]], [kit(36,132)],true)
      friend.step(.05);press(friend,.04)
      assert.equal(player(friend,3).hp,100)
      assert.equal(friend.snapshot().effects.some(e=>e.headshot),false)
      continue
    }
    game.step(.05)
    press(game,critical?.04:0)
    assert.equal(player(game,2).hp,critical?34:61)
    assert.equal(game.snapshot().effects.some(e=>e.headshot),critical)
  }
})
test('A/B는 연결 순서에 영향받지 않고 한 팀만 남으면 생존자가 여럿이어도 끝난다',()=>{
  assert.deepEqual([4,1,9,2].map(n=>teamFor(n,[9,1,2,4],true)),['A','A','B','B'])
  assert.equal(teamFor(1,[1,2],false),null)
  const game=match([[36,132,0],[36,126,Math.PI],[29,117,0]], [kit(36,132)],true)
  game.step(.05);move(game,{fire:true},3.3)
  const f=game.snapshot()
  assert.equal(f.phase,'over')
  assert.equal(f.winnerTeam,'A')
  assert.deepEqual(f.players.filter(p=>p.alive).map(p=>p.team),['A','A'])
})
test('다섯 건물의 현관과 엘리베이터 왕복, 옥상 가장자리의 높이별 낙하 피해',()=>{
  for(const b of BUILDINGS){
    const game=match([[b.door.x+b.side*1.1,b.door.z,0]])
    const walkToLift=()=>{
      for(let i=0;i<90&&!player(game).lift;i++)move(game,{x:-b.side},.08)
      assert.ok(player(game).lift,b.id+' lobby')
      assert.equal(player(game).level,'inside')
    }
    walkToLift()
    for(const level of ['roof','inside','roof']){
      game.action(1,'lift')
      assert.ok(player(game).riding>0)
      game.step(1.95)
      assert.equal(player(game).level,level)
      assert.equal(player(game).y,level==='roof'?b.h:0)
      assert.equal(player(game).riding,0)
    }
    for(let i=0;i<90&&player(game).level==='roof';i++)move(game,{x:b.side,run:true},.08)
    assert.equal(player(game).level,'fall',b.id+' ledge')
    game.step(2)
    assert.equal(player(game).y,0)
    assert.ok(player(game).hp<100)
    assert.equal(player(game).alive,b.h<14)
  }
})
test('지하와 지상은 같은 평면 좌표에서도 충돌이나 습득을 공유하지 않는다',()=>{
  const {x,z0,z1,z2,z3,depth}=TUNNEL
  const ground=match([[x,z0-1,Math.PI],[x,(z1+z2)/2,0,0]],[kit(x,(z1+z2)/2,'pulse',0)])
  const travel=target=>{
    for(let i=0;i<150&&player(ground).z<target;i++)move(ground,{run:true,y:1},.1)
    assert.ok(player(ground).z>=target,JSON.stringify(player(ground)))
  }
  travel(z1+3)
  assert.equal(player(ground).y,-depth)
  assert.equal(player(ground).level,'tunnel')
  travel((z1+z2)/2+.7)
  assert.equal(player(ground).gear,null)
  assert.equal(player(ground,2).gear,'pulse')
  assert.equal(player(ground,2).y,0)
  travel(z3+1)
  assert.equal(player(ground).y,0)
})
test('CPU는 멀리 떨어진 폰의 위치를 바꿔도 같은 조건에서 같은 경로로 순찰한다',()=>{
  const make=x=>createArena(plan,[1,2,3,4,5,6,7,8,9],{seed:25,starts:[[x,585,0]],pickups:[]})
  const a=make(20),b=make(56)
  for(let i=0;i<31;i++){
    a.step(1);b.step(1)
    assert.equal(dist(player(a,10),player(b,10)),0)
  }
})
