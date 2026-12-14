import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {SKILLS,scoutMarks} from '../public/seoul/powers.mjs'
import {createArena} from '../public/seoul/arena.mjs'
import {BUILDINGS,buildingAt,levelHit} from '../public/seoul/levels.mjs'
import {actions,status,reveal} from '../public/seoul/animal-actions.mjs'
import {dist} from '../public/seoul/drive.mjs'

const plan=JSON.parse(readFileSync(new URL('../public/seoul/plan.json',import.meta.url)))
const index=id=>SKILLS.findIndex(s=>s.id===id)
const match=(id,start=[36,132,0],other=[0,113,Math.PI],extras={})=>
  createArena(plan,[1,2],{bots:false,seed:25,starts:[start,other],pickups:[],avatars:[index(id),index('cat')],...extras})
const state=g=>g.snapshot({includeCover:false})
const player=(g,n=1)=>state(g).players.find(p=>p.slot===n)

test('곰이 차 한 대를 함께 옮기며 탑승과 중복 들기를 막고 재입력하면 내려놓는다',()=>{
  const g=match('bear',[36,123,0],[37,123,0],{avatars:[0,0]})
  const car=()=>state(g).cars.find(c=>c.id===1)
  g.action(1,'skill');g.action(2,'skill')
  assert.equal(player(g).carry.car,1)
  assert.notEqual(player(g,2).carry?.car,1)
  assert.equal(car().heldBy,1)
  g.action(1,'car')
  assert.equal(player(g).car,null)
  g.input(1,{y:-1});g.step(.36)
  assert.ok(car().y>2&&car().z>124&&dist(car(),player(g))<.02)
  g.action(1,'skill')
  assert.equal(player(g).carry,null)
  assert.ok(!car().heldBy&&car().y===0&&dist(car(),player(g))>2)
  assert.ok(player(g).cooldown>21&&player(g).skillLeft===0)
})
test('곰이 든 엄폐물은 원본 인덱스를 유지하고 8초 뒤 지면으로 돌아온다',()=>{
  const g=match('bear',[32.8,128,0])
  g.action(1,'skill')
  const i=player(g).carry.cover
  g.input(1,{x:1});g.step(.3)
  const moved=state(g).movedCover
  assert.equal(moved.length,1)
  assert.equal(moved[0].index,i)
  assert.equal(moved[0].heldBy,1)
  assert.ok(moved[0].x>33.5&&moved[0].y>2)
  g.step(7.8)
  assert.equal(player(g).carry,null)
  const released=g.snapshot().cover[i]
  assert.ok(!released.heldBy&&released.y===0&&released.x>33.5)
  const empty=match('bear',[36,132,0])
  empty.action(1,'skill')
  empty.action(1,'skill')
  assert.equal(player(empty).shield,35)
  assert.equal(player(empty).carry,null)
  assert.equal(player(empty).skillLeft,0)
  assert.equal(player(empty).cooldown,22)
})
test('원숭이는 거리 안의 실제 가로등과 건물에 연결하고 착지하면 줄을 거둔다',()=>{
  for(const [start,height] of [[[36,132,0],9],[[-32,155,-Math.PI/2],BUILDINGS[0].h]]){
    const g=match('monkey',start),origin=player(g)
    g.action(1,'skill');g.step(.5)
    assert.equal(player(g).rope.y,height)
    assert.equal(player(g).air,'monkey')
    assert.ok(player(g).y>4&&dist(origin,player(g))>4)
    g.step(.6)
    assert.equal(player(g).rope,null)
    assert.equal(player(g).y,0)
  }
  const g=match('monkey',[0,62,0])
  g.action(1,'skill')
  g.step(.5)
  assert.equal(player(g).rope,null)
  assert.ok(player(g).y>2&&player(g).z<59)
  g.step(.6)
  assert.equal(player(g).y,0)
  assert.ok(player(g).cooldown>0)
})
test('거북이 회전은 접촉한 상대를 밀고 같은 팀원은 밀지 않는다',()=>{
  const g=match('turtle',[36,150,Math.PI],[36,154,0])
  g.action(1,'skill');g.step(.8)
  assert.ok(player(g).z>156&&player(g,2).z>157)
  assert.equal(player(g,2).hp,5)
  const team=createArena(plan,[1,2,3],{bots:false,seed:25,teams:true,avatars:[2,8,8],
    starts:[[36,150,Math.PI],[0,113,0],[36,154,0]],pickups:[]})
  team.action(1,'skill');team.step(.8)
  assert.equal(player(team,3).z,154)
})
test('토끼 2단 점프는 공중에서 한 번만 방향을 바꿔 재도약한다',()=>{
  for(const key of ['skill','jump']){
    const g=match('rabbit')
    g.action(1,'skill');g.step(.38)
    const first=player(g)
    assert.ok(first.jumpReady&&first.y>2.4)
    g.input(1,{x:1});g.action(1,key);g.step(.28)
    assert.ok(!player(g).jumpReady&&player(g).x>38&&player(g).y>5)
    g.action(1,'skill');g.step(.5)
    assert.ok(!player(g).jumping&&player(g).y===0&&player(g).x>42)
    assert.ok(player(g).cooldown<10)
  }
})
test('여우는 주변 환경에 맞춰 둔갑하고 공격 시 다른 은신 효과와 함께 풀린다',()=>{
  for(const [x,z,kind] of [[36,123,'car'],[50,164,'tree'],[12,124,'bin']]){
    const g=match('fox',[x,z,0])
    g.action(1,'skill')
    assert.equal(player(g).disguise,kind)
    assert.ok(player(g).cloaked)
    g.step(6.05)
    assert.ok(!player(g).cloaked&&!player(g).disguise)
  }
  const p={avatar:index('fox'),skillUntil:6,disguise:'car',mods:{box:4,cloak:7,scan:5}}
  assert.equal(status(p,1).disguise,'box')
  reveal(p)
  assert.equal(status(p,1).cloaked,false)
  assert.equal(status(p,1).radar,110)
})
test('펭귄이 지나간 자리에 얼음이 남아 다른 참가자는 스틱을 놓아도 미끄러진다',()=>{
  const g=match('penguin',[36,150,Math.PI],[39,157,Math.PI])
  g.action(1,'skill');g.step(.55)
  const patches=state(g).fields.filter(f=>f.type==='ice')
  assert.ok(player(g).speed>13&&patches.length>=5)
  assert.ok(patches.every(f=>f.slot===1&&f.until-f.at===5))
  g.input(2,{x:1,run:true});g.step(.44)
  const before=player(g,2)
  assert.ok(before.slipping>0)
  g.input(2,{});g.step(.25)
  assert.ok(player(g,2).x<before.x-1&&player(g,2).speed>3)
  g.step(7)
  assert.ok(!state(g).fields.some(f=>f.type==='ice'))
  assert.equal(player(g,2).slipping,0)
})
test('강아지 발자국 신호는 8초 동안 본인의 추적 상태에만 켜진다',()=>{
  const g=match('dog')
  g.action(1,'skill');g.step(1)
  assert.equal(player(g).radar,85)
  assert.equal(player(g).skillLeft,7)
  assert.equal(player(g,2).radar,0)
  g.step(7.1)
  assert.equal(player(g).radar,0)
})
test('기린의 목은 실내와 지하의 천장 높이에 맞춰 올라가고 복귀한다',()=>{
  for(const [x,z,length] of [[36,132,4.6],[-52,155,1.9],[37.5,370,3.6]]){
    const g=match('giraffe',[x,z,0])
    g.action(1,'skill');g.step(.1)
    assert.ok(player(g).neck>0&&player(g).neck<length)
    g.step(.7);assert.equal(player(g).neck,length)
    g.step(8.3);assert.equal(player(g).neck,0)
  }
})
test('플라밍고는 실제 옥상에서 출발해 인접한 다섯 건물 사이를 양방향으로 활공한다',()=>{
  for(const [i,j] of [[0,1],[1,0],[1,2],[2,1],[2,3],[3,2],[3,4],[4,3]]){
    const b=BUILDINGS[i],q=BUILDINGS[j],dx=q.x-b.x,dz=q.z-b.z
    const a=Math.atan2(dx,-dz)
    const start=Math.abs(dx)>Math.abs(dz)?[b.x+Math.sign(dx)*(b.w/2-.2),b.z,a,b.h]:
      [b.x,b.z+Math.sign(dz)*(b.d/2-.2),a,b.h]
    const g=match('flamingo',start)
    g.action(1,'skill');g.input(1,{y:1});g.step(.4)
    assert.equal(player(g).air,'glide')
    g.step(7.5)
    const p=player(g)
    assert.equal(buildingAt(p.x,p.z)?.id,q.id,b.id+' → '+q.id)
    assert.equal(p.y,q.h)
    assert.ok(!p.jumping&&p.hp===5)
  }
})
test('풍선·비눗방울·점프대는 높이와 조작 방식이 달라도 각각 지면에 착지한다',()=>{
  for(const [type,height,slot] of [['balloon',13,1],['bubble',3,2],['pad',16,1]]){
    const g=match('dog',[36,132,0],[36,124,Math.PI],{pickups:[{type,x:36,z:132}]})
    g.step(.1);g.action(1,'power');g.input(slot,{x:1});g.step(1)
    const p=player(g,slot)
    assert.equal(p.air,type)
    assert.ok(p.y>height)
    if(type==='bubble')assert.equal(p.x,36)
    else assert.ok(p.x>38)
    g.step(4.1)
    assert.equal(player(g,slot).y,0)
    assert.equal(player(g,slot).air,null)
  }
})
test('일반 점프와 달 중력 점프는 중복 발동과 천장 통과를 막는다',()=>{
  let event=null
  const p={x:-52,y:0,z:155,a:0,alive:true,avatar:index('cat')}
  const rules=actions({players:[p],event:()=>event,floor:(x,z,r,y)=>!levelHit(x,z,r,y)})
  rules.jump(p,0)
  assert.equal(p.hop.kind,'jump')
  assert.ok(rules.jump(p,.1))
  rules.hop(p,.3)
  assert.ok(p.y>.8&&p.y<1.3)
  rules.hop(p,.7)
  assert.ok(!p.hop&&p.y===0)
  event={id:'moon'}
  rules.jump(p,1)
  assert.equal(p.hop.kind,'moon')
  assert.ok(!rules.launch(p,1.2,'pad'))
  rules.hop(p,1.875)
  assert.ok(p.y>1.5&&p.y<=2.01)
  rules.hop(p,3)
  assert.ok(!p.hop&&p.y===0)
})

test('기린이 확인한 위치는 본인과 같은 편에만 공유하고 돌아서면 마지막 지점에서 6초 후 사라진다',()=>{
 const g=createArena(plan,[1,2,3],{bots:false,teams:true,seed:25,
  starts:[[0,230,0],[0,160,0],[0,185,0]],pickups:[],avatars:[index('giraffe'),index('cat'),index('bear')]})
 const read=slot=>{
  const {players}=state(g)
  return scoutMarks(players.find(p=>p.slot===slot),players)
 }
 assert.deepEqual(read(1),[])
 g.action(1,'skill');g.step(.9)
 const [pin]=read(1)
 assert.equal(read(1).length,1)
 assert.ok(pin.left>5.5&&pin.x===0&&pin.z===160)
 assert.deepEqual(read(3),[pin])
 assert.deepEqual(read(2),[])
 g.input(1,{yaw:Math.PI})
 g.input(2,{y:1,run:true});g.step(.4)
 assert.notEqual(player(g,2).z,pin.z)
 assert.equal(read(1)[0].z,pin.z)
 assert.ok(read(1)[0].left<pin.left)
 g.step(5.7)
 assert.deepEqual(read(1),[])
 assert.deepEqual(read(3),[])
})

test('정찰 중 등 뒤, 건물에 가린 상대와 둔갑한 여우는 새 위치로 표시하지 않는다',()=>{
 for(const [start,end,hidden] of [
  [[0,230,Math.PI],[0,160,0],false],
  [[-52,155,0],[-52,120,0],false],
  [[0,230,0],[0,160,0],true],
  [[0,280,0],[0,110,0],false]
 ]){
  const g=match('giraffe',start,end,{avatars:[index('giraffe'),index('fox')]})
  if(hidden)g.action(2,'skill')
  g.action(1,'skill');g.step(.85)
  assert.ok(player(g).neck>0)
  assert.equal(player(g).scouted,undefined)
 }
})

test('지상 비행은 정지 상태에서 떠올라 스틱으로 방향을 정하며 옥상으로 끌리지 않는다',()=>{
  const g=match('flamingo')
  g.action(1,'skill');g.step(.8)
  const p=player(g)
  assert.equal(p.air,'glide')
  assert.equal(p.z,132)
  assert.ok(p.y>4)
  g.input(1,{y:1});g.step(.4)
  assert.ok(player(g).z<128)
  g.step(1.3)
  assert.equal(player(g).air,null)
  assert.equal(player(g).y,0)
  assert.equal(player(g).hp,5)
})
test('여우는 본체를 숨기고 앞쪽으로 달리는 분신 하나만 4초간 남긴다',()=>{
  const g=match('fox')
  g.action(1,'skill');g.action(1,'skill');g.step(.3)
  const s=state(g)
  assert.ok(player(g).cloaked)
  assert.equal(s.decoys.length,1)
  assert.equal(s.decoys[0].avatar,player(g).avatar)
  assert.ok(s.decoys[0].z<player(g).z-1)
  g.step(3.8)
  assert.equal(state(g).decoys.length,0)
  assert.ok(player(g).cloaked)
})
test('판다는 가까운 아군에게만 회복이나 보호막을 준다',()=>{
  const g=createArena(plan,[1,2,3,4,5],{bots:false,teams:true,seed:25,pickups:[],
   avatars:[index('panda'),index('tiger'),8,8,8],
   starts:[[36,132,0],[36,127,Math.PI],[36,134,0],[39,132,0],[0,113,0]]})
  g.action(2,'skill')
  assert.equal(player(g).hp,4)
  g.action(1,'skill')
  assert.deepEqual([player(g).hp,player(g).shield],[5,0])
  assert.deepEqual(state(g).players.map(p=>p.shield),[0,0,25,0,0])
})
test('호랑이가 도약 도중 상대를 만나면 한 번만 적중하고 제자리에서 멈춘다',()=>{
  const g=match('tiger',[0,150,0],[0,141,Math.PI])
  g.action(1,'skill')
  assert.equal(player(g,2).hp,5)
  g.step(.4)
  assert.equal(player(g,2).hp,4)
  const z=player(g).z
  assert.ok(z<148&&z>145)
  g.step(.7)
  assert.equal(player(g).z,z)
  assert.equal(player(g,2).hp,4)
})
test('펭귄의 빙판에서 같은 팀은 미끄러지지 않고 고양이는 질주로 빠져나온다',()=>{
 const g=createArena(plan,[1,2,3],{bots:false,seed:25,teams:true,
   avatars:[index('penguin'),index('cat'),index('rabbit')],
   starts:[[36,150,Math.PI],[37.1,150,0],[34.9,150,0]],pickups:[]})
 g.action(1,'skill');g.step(.1)
 assert.ok(player(g,2).slipping>0)
 assert.equal(player(g,3).slipping,0)
 g.action(2,'skill');g.step(.1)
 assert.equal(player(g,2).slipping,0)
})

test('호랑이 도약은 엄폐물을 통과하지 않는다',()=>{
  const g=match('tiger',[36,150,0],[36,141,Math.PI])
  g.action(1,'skill');g.step(.5)
  assert.ok(player(g).z>147)
  assert.equal(player(g,2).hp,5)
})
