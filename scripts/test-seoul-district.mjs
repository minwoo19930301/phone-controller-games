import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createArena,GEAR,teamFor,BOUNDS} from '../public/seoul/arena.mjs'
import {createSkyfall} from '../public/seoul/skyfall.mjs'
import {dist} from '../public/seoul/drive.mjs'
import {BUILDINGS,TUNNEL} from '../public/seoul/levels.mjs'

const plan=JSON.parse(readFileSync(new URL('../public/seoul/plan.json', import.meta.url)))
const seats=Array.from({length:14},(_,i)=>i+1)
const match=(starts,pickups=[],teams=false)=>createArena(plan,seats.slice(0,starts.length),{bots:false,starts,pickups,teams,respawns:0})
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

test('난입은 준비한 시점의 매 60초에 시작 체력 한 칸씩, 최저 두 칸을 적용한다',()=>{
  for(const [time,hp] of [[0,5],[59.99,5],[60,4],[119.99,4],[120,3],[180,2],[240,2]]){
    const g=createArena(plan,[1],{seed:1,bots:false,teams:true,starts:[[36,132,0]],pickups:[]})
    g.step(time)
    const before=g.snapshot()
    assert.equal(before.joinHP,hp)
    assert.equal(g.join(1,0),false)
    assert.equal(g.join(51,0),false)
    assert.equal(g.join(14,14),false)
    assert.equal(g.join(14,0),true)
    const next=g.snapshot(),added=player(g,14)
    assert.deepEqual(next.players[0],before.players[0])
    assert.equal(next.time,before.time)
    assert.equal(added.hp,hp)
    assert.equal(added.maxHP,5)
    assert.equal(added.team,'B')
    assert.equal(added.protected,3)
    assert.ok(!added.bot&&added.alive&&!added.gear&&added.avatar===0)
    assert.equal(g.join(14,1),false)
    g.step(.5)
    assert.ok(player(g,14).protected<3)
    g.step(310)
    assert.equal(g.snapshot().phase,'over')
    assert.equal(g.join(3,0),false)
  }
})

test('봇을 같은 팀 신규 참가자로 교체해도 다른 참가자와 경기 상태가 그대로 유지된다',()=>{
  const game=createArena(plan,[1],{seed:90,teams:true})
  game.step(4)
  const s=game.snapshot()
  assert.ok(s.players.at(-1).bot)
  assert.ok(game.join(14,s.players[0].avatar))
  const next=game.snapshot(),guest=next.players.at(-1)
  assert.equal(next.players.length,14)
  assert.equal(next.phase,'playing')
  assert.deepEqual(next.players.slice(0,-1),s.players.slice(0,-1))
  assert.equal(guest.team,s.players.at(-1).team)
  assert.equal(guest.avatar,s.players[0].avatar)
  assert.ok(!guest.bot&&guest.alive&&!guest.kills&&!guest.gear&&guest.protected>0)
  assert.deepEqual(next.loot,s.loot)
  assert.deepEqual(next.effects,s.effects)
})

test('장비는 20초마다 세 개씩 36개까지 보충되고, 남은 횟수는 버리거나 바꿔도 보존된다',()=>{
  const game=createArena(plan,[1],{bots:false,seed:241})
  const count=()=>game.snapshot().loot.filter(i=>GEAR[i.type]).length
  assert.equal(count(),30)
  for(const [elapsed,n] of [[19.9,30],[.1,33],[19.9,33],[.1,36],[40,36]]){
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
  // Festival prizes can land after the single authored refill was picked up.
  assert.equal(game.snapshot().loot.filter(i=>!i.dropAt).length,0)
})
test('서버가 머리 판정을 구분하고 팀원에게는 피해를 주지 않는다',()=>{
  for(const [teams,slot,critical] of [[false,2,true],[false,2,false],[true,3,true]]){
    const game=match([[36,132,0],[36,126,Math.PI],[29,117,0]], [kit(36,132)],teams)
    if(slot===3){
      const friend=match([[36,132,0],[29,117,0],[36,126,Math.PI]], [kit(36,132)],true)
      friend.step(.05);press(friend,.04)
      assert.equal(player(friend,3).hp,5)
      assert.equal(friend.snapshot().effects.some(e=>e.headshot),false)
      continue
    }
    game.step(.05)
    press(game,critical?.04:0)
    assert.equal(player(game,2).hp,critical?3:4)
    assert.equal(game.snapshot().effects.some(e=>e.headshot),critical)
  }
})
test('A/B는 연결 순서에 영향받지 않고 한 팀만 남으면 생존자가 여럿이어도 끝난다',()=>{
  assert.deepEqual([4,1,9,2].map(n=>teamFor(n,[9,1,2,4],true)),['A','A','B','B'])
  assert.equal(teamFor(1,[1,2],false),null)
  const game=match([[36,132,0],[36,126,Math.PI],[29,117,0]], [kit(36,132)],true)
  game.step(.05);move(game,{fire:true},5.3)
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
    assert.ok(player(game).hp<5)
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

test('라운드에 따라 출발점과 주차 위치가 바뀌며 16대가 출발로를 막지 않는다',()=>{
  const initial=seed=>createArena(plan,seats,{seed}).snapshot({includeCover:false})
  const first=initial(1)
  assert.deepEqual(first,initial(1))
  assert.notDeepEqual(first.players,initial(2).players)
  assert.notDeepEqual(first.cars,initial(2).cars)
  for(let seed=1;seed<=32;seed++){
    const {players,cars,loot}=initial(seed)
    assert.equal(cars.length,16)
    const gear=loot.filter(i=>GEAR[i.type])
    assert.equal(gear.length,30)
    for(const p of players){
      const nearby=gear.filter(q=>q.y===0&&dist(p,q)<=20.21)
      assert.ok(nearby.length&&nearby.every(q=>dist(p,q)>=17))
    }
    for(const b of BUILDINGS)for(const site of b.loot){
      assert.ok(gear.some(q=>q.y===site.y&&dist(q,site)<.01))
    }
    assert.ok(players.every(p=>p.hp===5&&!p.car&&!p.gear))
    for(const car of cars){
      assert.equal(car.hp,100)
      assert.ok(players.every(p=>dist(p,car)>9))
      assert.ok(cars.every(c=>c===car||dist(c,car)>9.98))
    }
  }
})

test('열네 명 모두 출발 지점에서 가장 가까운 장비까지 막힘 없이 달려가 줍고 빈자리는 다시 채워진다',()=>{
  for(const seed of [1,7,26,42]){
    const game=createArena(plan,seats,{seed,bots:false})
    const {players,loot}=game.snapshot()
    const kits=loot.filter(i=>GEAR[i.type])
    const headings=players.map(p=>{
      const q=kits.filter(i=>!i.y).sort((a,b)=>dist(a,p)-dist(b,p))[0]
      return Math.atan2(q.x-p.x,p.z-q.z)
    })
    for(let i=0;i<30;i++){
      for(const p of players)game.input(p.slot,{yaw:headings[p.slot-1],y:1,run:true})
      game.step(.1)
    }
    assert.ok(game.snapshot().players.every(p=>p.gear))
    const count=()=>game.snapshot().loot.filter(i=>GEAR[i.type]).length
    assert.equal(count(),16)
    game.step(17)
    assert.equal(count(),19)
  }
})

test('5칸 체력과 탈락 보상은 빈손과 장비 소지자 모두에게 적용되고 보상은 착지 후 수집된다',()=>{
  for(const equipped of [false,true]){
    const pickups=[kit(36,132)]
    if(equipped)pickups.push(kit(36,126,'spark'))
    const game=match([[36,132,0],[36,126,Math.PI],[37.6,126,0]],pickups)
    game.step(.05)
    const ammo=player(game,2).ammo
    for(const hp of [4,3,2,1,0]){
      press(game)
      assert.equal(player(game,2).hp,hp)
      if(hp)game.step(.95)
    }
    const reward=game.snapshot().loot.find(item=>item.from===2)
    assert.ok(reward&&reward.unlock>reward.born)
    assert.ok(dist(reward,player(game,2))<.1)
    if(equipped)assert.equal(reward.ammo,ammo)
    else assert.equal(reward.type,'heal')
    game.step(.5)
    game.action(3,'take')
    assert.equal(game.snapshot().loot.length,1)
    game.step(.4)
    assert.equal(game.snapshot().loot.length,0)
    const p=player(game,3)
    if(equipped)assert.deepEqual([p.gear,p.ammo],['spark',ammo])
    else assert.equal(p.heals,1)
    assert.ok(game.snapshot().effects.some(e=>e.type==='take'&&e.slot===3&&e.item===reward.type))
  }
})

test('AI는 걷는 동안 한 틱 만에 뒤돌지 않고 제한된 회전 속도로 시선을 옮긴다',()=>{
  const game=createArena(plan,[],{seed:54})
  const dt=1/30
  let before=game.snapshot().players,turned=0
  for(let i=0;i<600;i++){
    game.step(dt)
    const next=game.snapshot({includeCover:false}).players
    for(const [idx,p] of next.entries()){
      const q=before[idx]
      if(!p.alive||q.car||p.car)continue
      const diff=p.a-q.a
      const delta=Math.abs(Math.atan2(Math.sin(diff),Math.cos(diff)))
      assert.ok(delta<=1.46*dt+.0002)
      turned+=delta
    }
    before=next
  }
  assert.ok(turned>5)
})

test('극광 저격기는 시작할 때 1개, 최초 획득 35초 뒤 다른 위치에 한 번만 추가된다',()=>{
  const scopes=g=>g.snapshot().loot.filter(i=>i.type==='aurora')
  for(let seed=0;seed<32;seed++)assert.equal(scopes(createArena(plan,seats,{seed})).length,1)
  // This seed keeps a straight, unobstructed path to the initial pickup.
  const g=createArena(plan,[1],{bots:false,seed:7})
  const [site]=scopes(g),p=player(g)
  const yaw=Math.atan2(site.x-p.x,p.z-site.z)
  for(let i=0;i<55&&!player(g).gear;i++)move(g,{yaw,y:1,run:true},.1)
  assert.equal(player(g).gear,'aurora')
  assert.equal(GEAR.aurora.zoom,4)
  g.step(34.5)
  assert.equal(scopes(g).length,0)
  g.step(.6)
  assert.equal(scopes(g).length,1)
  const [next]=scopes(g)
  assert.ok(dist(site,next)>2)
  g.step(52)
  assert.deepEqual(scopes(g),[next])
})

test('첫 폭격은 100초, 6초 전부터 위치를 예고하고 모든 실내와 옥상을 무너뜨린다',()=>{
  const options={seed:155,bots:false,starts:[[-45,305,0],[-45,305,0,15.2],[-21,305,-1.57]],
    pickups:[kit(-45,305),kit(-45,305,'pulse',15.2)]}
  const g=createArena(plan,[1,2,3],options)
  g.step(93.9)
  assert.equal(g.snapshot().nextWave,100)
  assert.equal(g.snapshot().strikes.length,0)
  g.step(.2)
  const prediction=g.snapshot().strikes.find(q=>q.building==='B')
  assert.equal(prediction.at,100)
  assert.equal(prediction.y,15.2)
  g.step(5.8)
  assert.ok(g.snapshot().players.every(p=>p.alive))
  assert.deepEqual(g.snapshot().collapsed,[])
  g.step(.2)
  const s=g.snapshot()
  assert.deepEqual(s.collapsed,[{id:'B',at:100}])
  assert.equal(s.phase,'playing')
  assert.ok(s.players.slice(0,2).every(p=>!p.alive&&p.respawnAt>104.9&&p.rank===0))
  assert.equal(s.effects.filter(e=>e.reason==='collapse').length,2)
  assert.ok(s.loot.length>=2&&s.loot.every(i=>!i.y&&(Math.abs(i.x+45)>=9||Math.abs(i.z-305)>=13)))
  move(g,{run:true,y:1},3,3)
  assert.ok(player(g,3).x>=-35.61)
  assert.equal(player(g,3).lift,false)
  g.step(2.1)
  assert.ok(g.snapshot().players.slice(0,2).every(p=>p.hp===5&&p.alive&&p.protected>2&&p.respawns===0&&!p.gear))
  assert.ok(dist(player(g,1),player(g,2))>2)
  g.step(3.1)
  assert.equal(player(g,1).protected,0)
  g.step(204)
  const end=g.snapshot()
  assert.equal(end.phase,'over')
  assert.equal(end.time,300)
  assert.equal(end.winner,null)
  assert.ok(end.players.every(p=>p.alive&&p.rank===1))
  assert.equal(createArena(plan,seats,options).snapshot().collapsed.length,0)
})

test('폭격은 매판 달라지되 마지막까지 시간과 위치가 겹치지 않고 피할 여유가 있다',()=>{
  const weather=seed=>{
    const sky=createSkyfall(seed,BOUNDS),strikes=[]
    sky.advance(301,q=>{strikes.push(q)})
    return strikes
  }
  const list=weather(443)
  assert.deepEqual(list,weather(443))
  assert.notDeepEqual(list,weather(444))
  assert.deepEqual(list.flatMap(s=>s.building?[s.building]:[]).sort(),BUILDINGS.map(b=>b.id))
  const times=list.filter(s=>s.building).map(s=>s.at)
  assert.deepEqual(times,[100,145,181,214,243])
  for(let seed=0;seed<80;seed++){
    const series=weather(seed)
    assert.equal(series.at(-1).at,287.5)
    assert.equal(series.filter(s=>s.at>=280).length,4)
    for(const [i,q] of series.entries()){
      if(!q.building)assert.ok(q.r<=10)
      if(!i)continue
      assert.ok(q.at-series[i-1].at>=2.5)
      // At most three simultaneous six-second warnings. Even overlapping
      // warnings leave an escape lane between the outer edges.
      const nearby=series.slice(0,i).filter(other=>q.at-other.at<=6)
      assert.ok(nearby.length<=2)
      assert.ok(nearby.every(other=>dist(q,other)>q.r+other.r+10))
    }
  }
})

test('비행기는 경보가 없는 동안에도 중계와 폰에서 같은 경로를 따르고 경기가 끝나면 사라진다',async()=>{
  const {Scene,PerspectiveCamera}=await import('three')
  const src=readFileSync(new URL('../public/seoul/aerial.js',import.meta.url),'utf8')
    .replace("'three'","'"+import.meta.resolve('three')+"'")
    .replace("'three/addons/utils/BufferGeometryUtils.js'","'"+import.meta.resolve('three/addons/utils/BufferGeometryUtils.js')+"'")
    .replace('./skyfall.mjs',new URL('../public/seoul/skyfall.mjs',import.meta.url).href)
  const {aerial}=await import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'))
  const scene=new Scene(),view=aerial(scene),plane=scene.getObjectByName('Skyfall · airliner')
  assert.ok(plane.isMesh&&!plane.visible)
  view.update({time:4,strikes:[]},9)
  const start=plane.position.clone()
  assert.ok(plane.visible)
  const lens=new PerspectiveCamera(51,820/398,.12,7200)
  lens.position.set(6,1.7,328)
  lens.rotation.x=-.14
  lens.updateMatrixWorld()
  const pixel=start.clone().project(lens)
  assert.ok(Math.abs(pixel.x)<.5&&pixel.y>0&&pixel.y<.97)
  view.update({time:5,strikes:[]},10)
  assert.ok(plane.position.distanceTo(start)>35)
  const s={id:1,at:100,x:0,z:110,r:8}
  view.update({time:94,strikes:[s]},118)
  assert.ok(plane.position.distanceTo(start)<.001)
  const warning=scene.getObjectByName('Skyfall · warning')
  assert.ok(warning.visible)
  assert.equal(warning.geometry.instanceCount,1)
  view.update({time:103,strikes:[]},127)
  assert.ok(plane.visible&&!warning.visible)
  view.hide()
  assert.ok(!plane.visible)
})

test('팀원의 부활 대기 중에는 승패를 정하지 않고 한 번 복귀한 뒤에는 남은 목숨이 없다',()=>{
  const g=createArena(plan,[1,2,3],{seed:35,teams:true,bots:false,starts:[[36,132,0],[36,126,Math.PI],[29,117,0]],pickups:[kit(36,132)]})
  g.step(.05);move(g,{fire:true},5.3)
  assert.equal(g.snapshot().phase,'playing')
  assert.ok(player(g,2).respawnAt>g.snapshot().time)
  g.step(5)
  const p=player(g,2)
  assert.ok(p.alive&&p.hp===5&&p.team==='B'&&!p.gear&&p.protected>0)
  assert.equal(p.respawns,0)
  assert.equal(p.respawnAt,0)
  g.step(305)
  assert.equal(g.snapshot().phase,'over')
  assert.ok(g.snapshot().winnerTeam)
})

test('50인 개인전과 25대25 팀전은 거리와 보행 공간을 확보한 위치에서 출발한다',()=>{
  const all=Array.from({length:50},(_,i)=>i+1)
  for(const seed of [1,13,27,52,101,1234]){
    const teams=seed%2===0
    const g=createArena(plan,all,{teams,seed})
    const {players}=g.snapshot()
    assert.equal(players.length,50)
    if(teams)assert.equal(players.filter(p=>p.team==='A').length,25)
    assert.ok(players.every(p=>!p.bot&&p.avatar>=0&&p.avatar<14&&p.level==='street'))
    for(const p of players) {
      assert.ok(players.every(q=>p===q||dist(p,q)>10))
      g.input(p.slot,{y:1})
    }
    g.step(.5)
    for(const [index,p] of g.snapshot().players.entries())assert.ok(dist(p,players[index])>.6)
  }
})
test('기본 14인 경기에도 50번째 참가자까지 중도 합류할 수 있다',()=>{
  const g=createArena(plan,[1],{teams:true,seed:91})
  for(let slot=2;slot<=50;slot++)assert.equal(g.join(slot,(slot-1)%14),true)
  const {players}=g.snapshot()
  assert.equal(players.length,50)
  assert.equal(players.filter(p=>p.team==='B').length,25)
  assert.ok(players.every(p=>!p.bot))
})

import {packFrame,unpackFrame} from '../public/seoul/frame.mjs'
test('50인 중계 패킷은 직전 프레임 없이도 개인 동작과 장비, 팀을 복구한다',()=>{
  const all=Array.from({length:50},(_,i)=>i+1)
  const game=createArena(plan,all,{teams:true,seed:7})
  game.input(1,{fire:true})
  game.input(28,{pitch:.27,y:1,run:true})
  game.step(.05)
  const {cover,loot,...frame}=game.snapshot()
  const packed=JSON.stringify(packFrame(frame))
  assert.ok(packed.length<JSON.stringify(frame).length*.42)
  assert.deepEqual(unpackFrame(JSON.parse(packed)),JSON.parse(JSON.stringify(frame)))
  assert.equal(unpackFrame(frame),frame)
})

test('50인 중계는 이동 중에도 빈 슬롯과 선택 동작, 자동차 소유권을 구별한다',()=>{
  const slots=Array.from({length:50},(_,i)=>i+1)
  const game=createArena(plan,slots,{teams:true,seed:27})
  let total=0, compressed=0
  for(let tick=0;tick<65;tick++){
    for(const i of slots){
      game.input(i,{yaw:i+.02*tick,pitch:Math.sin(i*tick)*.2,run:i%3===0,
        fire:i%7===0,x:Math.sin(i+tick)*.5,y:.95})
      if((i+tick)%35===0) game.action(i,'jump')
    }
    game.step(1/15)
    const {loot,...frame}=game.snapshot({includeCover:false})
    const full=JSON.stringify(frame), packet=JSON.stringify(packFrame(frame))
    total+=full.length
    compressed+=packet.length
    // Intentionally skip updates and decode out of sequence.
    if(tick%7===0)assert.deepEqual(unpackFrame(JSON.parse(packet)),JSON.parse(full))
  }
  assert.ok(compressed/total<.25, 'busy match should average under 25% of the full snapshot')
  const frame={players:slots.map(slot=>({slot,alive:true,vehicle:null,mods:{}})),cars:slots.slice(0,12).map(id=>({id,hp:99}))}
  frame.players[0].liftTo=null
  frame.players[1].liftTo=8
  frame.players[49].vehicle=2
  frame.players[38].mods={bubble:4.5}
  frame.cars[1].heldBy=50
  frame.cars[6].taxi=true
  const expanded=unpackFrame(JSON.parse(JSON.stringify(packFrame(frame))))
  assert.deepEqual(expanded,frame)
  assert.notEqual(expanded.players[2].mods,expanded.players[3].mods)
  const old={common:{alive:true},players:[{slot:1},{slot:2}]}
  assert.deepEqual(unpackFrame(old),{players:[{slot:1,alive:true},{slot:2,alive:true}]})
})
