import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Group,PerspectiveCamera} from 'three'
import {district} from '../public/seoul/drive.mjs'
import {BOUNDS,createArena} from '../public/seoul/arena.mjs'
import {LOBBIES,lobbyAt,towerAt,lobbyFace,lobbyPoint,LOBBY_CEILING,OPENING} from '../public/seoul/lobbies.mjs'
import {buildBoundary,WALL_RANGE} from '../public/seoul/boundary.mjs'
import {streetDoors,buildingLabel} from '../public/seoul/entrances.mjs'
import {makeCover} from '../public/seoul/ruin-layout.mjs'
import {
  BUILDINGS, TUNNEL as t, DECK_BOTTOM, LOBBY_HEIGHT,
  floorY, groundY, levelHit, buildingAt, liftAt, sightBlocked, ceilingY, hitWall
} from '../public/seoul/levels.mjs'

const plan=JSON.parse(readFileSync(new URL('../public/seoul/plan.json',import.meta.url)))
const map=district(plan),cover=makeCover(plan,map)
function canMove(x,z,y,r=.4,car=false){
  if(levelHit(x,z,r,y,car)??map.hit(x,z,r)) return false
  return !cover.some(b=>Math.abs(b.x-x)<b.w/2+r && Math.abs(b.z-z)<b.d/2+r && y<b.h && y+1.8>0)
}

test('양방향 지하차도에서 전륜과 후륜이 두 경사면과 지하 구간을 통과한다',()=>{
  for(const side of [-1,1]){
    let y=0
    const x=t.x+1.35*side
    for(let i=0;i<=(t.z3-t.z0+8)*10;i++){
      const z=side>0?t.z0-4+i*.1:t.z3+4-i*.1
      for(const axle of [-1.65,0,1.65])assert.ok(canMove(x,z+axle,y,1.18,true),[x,z,y,axle].join())
      const next=floorY(x,z,y)
      assert.equal(next,groundY(x,z))
      assert.ok(Math.abs(next-y)<.02)
      y=next
    }
    assert.equal(y,0)
  }
})

test('횡단보도와 지하층의 높이·시야·난간 충돌을 분리한다',()=>{
  const z=(t.z1+t.z2)/2
  assert.equal(floorY(t.x,z,0),0)
  assert.equal(floorY(t.x,z,-t.depth),-t.depth)
  assert.equal(ceilingY(t.x,z,-t.depth),DECK_BOTTOM)
  assert.equal(ceilingY(t.x,z,0),Infinity)
  assert.equal(sightBlocked(t.x,z,-.28),true)
  assert.equal(sightBlocked(t.x,z,-4),false)
  assert.equal(sightBlocked(t.x,z,1.6),false)
  assert.equal(hitWall(t.x,z,-.55,.2),true)
  assert.equal(levelHit(t.x,t.z1,.4,0),true)
  assert.equal(levelHit(t.x,t.z1,.4,-t.depth),false)
  for(let x=t.x-7;x<t.x+7;x+=.25)assert.ok(canMove(x,z,0))
})

test('상가 5동의 두 입구, 엘리베이터, 옥상과 보급품에 통로가 있다',()=>{
  assert.equal(BUILDINGS.length,5)
  for(const b of BUILDINGS){
    assert.equal(buildingAt(b.x,b.z),b)
    assert.equal(liftAt(b.lift.x,b.lift.z),b)
    assert.equal(liftAt(b.door.x,b.door.z),null)
    assert.equal(ceilingY(b.x,b.z),LOBBY_HEIGHT)
    assert.equal(ceilingY(b.x,b.z,b.h),Infinity)
    assert.equal(sightBlocked(b.x,b.z,b.h-.1),true)
    assert.equal(hitWall(b.x,b.z,1.6),false)
    assert.equal(levelHit(b.x,b.z,.5,0,true),true)
    assert.equal(levelHit(b.door.x,b.z-4,.4),true)
    for(const y of [0,b.h]){
      for(let u=-b.w/2+3.8;u<=b.w/2+2.5;u+=.2){
        assert.ok(canMove(b.x+u*b.side,b.z,y),b.id)
      }
      for(let v=0;v<=b.d/2+2;v+=.2)assert.ok(canMove(b.x,b.z+v,y),b.id)
      assert.equal(floorY(b.lift.x,b.lift.z,y),y)
    }
    for(const q of b.loot)assert.ok(canMove(q.x,q.z,q.y,.65),b.id)
  }
})

test('광장의 추가 엄폐물은 출발 통로와 입구를 가리지 않는다',()=>{
  assert.ok(cover.length>=200)
  for(const [x,z,a,b] of [[36,132,20,145],[-25,80,-35,102]]){
    for(let i=0;i<=100;i++)assert.ok(canMove(x+(a-x)*i/100,z+(b-z)*i/100,0))
  }
})

test('고층 건물 아홉 곳의 실제 외벽을 열고 보행·차량·카메라·시야를 같은 로비 치수로 판정한다',()=>{
  assert.equal(LOBBIES.length,9)
  assert.equal(streetDoors.filter(d=>d.tower).length,9)
  for(const l of LOBBIES){
    const footprint=plan.buildings.find(([polygon])=>polygon.some(([x,z],i)=>{
      const [u,v]=polygon[(i+1)%polygon.length]
      return lobbyFace(x,z,u,v)===l||lobbyFace(u,v,x,z)===l
    }))
    assert.equal(footprint,plan.buildings[l.index],l.label)
    assert.equal(footprint[1],l.h)
    assert.equal(l.polygon.length,footprint[0].length)
    assert.ok(l.polygon.every(([x,z])=>footprint[0].some(q=>q[0]===x&&q[1]===z)))
    const inside=lobbyPoint(l,0,3)
    assert.ok(map.hit(inside.x,inside.z,0))
    assert.equal(lobbyAt(inside.x,inside.z),l)
    assert.equal(buildingAt(inside.x,inside.z),null)
    assert.equal(liftAt(l.lift.x,l.lift.z),l)
    assert.equal(ceilingY(inside.x,inside.z),LOBBY_CEILING)
    assert.ok(hitWall(inside.x,inside.z,LOBBY_CEILING))
    for(let depth=-7;depth<l.d-.7;depth+=.05){
      const {x,z}=lobbyPoint(l,0,depth)
      assert.ok(canMove(x,z,0),l.label+' '+depth)
      assert.ok(!(sightBlocked(x,z,1.4)??map.hit(x,z,.12)))
      assert.ok(!(hitWall(x,z,1.75,.15)??map.hit(x,z,.15)))
    }
    assert.ok(!canMove(l.x,l.z,0,.5,true))
    const jamb=lobbyPoint(l,OPENING/2+.44,.07)
    assert.equal(canMove(jamb.x,jamb.z,0),false)
    assert.equal(sightBlocked(jamb.x,jamb.z,1.55),true)
    for(const b of l.blocks){
      const {x,z}=lobbyPoint(l,b.x,b.z)
      assert.equal(canMove(x,z,0),false)
    }
  }
})

test('실제 방에서 아홉 로비를 거쳐 옥상까지 왕복하고 같은 문으로 나온다',()=>{
  for(const l of LOBBIES){
    const start=lobbyPoint(l,0,-5),yaw=Math.atan2(-l.nx,l.nz)
    const game=createArena(plan,[1],{bots:false,starts:[[start.x,start.z,yaw]],pickups:[],seed:24})
    const camera=new PerspectiveCamera(51,2,.12,7200)
    const view=viewer=>{
      camera.position.set(viewer.x+3*l.nx,viewer.y+1.55,viewer.z+3*l.nz)
      camera.lookAt(l.lift.x,viewer.y+1.2,l.lift.z);camera.updateMatrixWorld()
      return buildingLabel({viewer,packet:{},camera,width:820,height:398})
    }
    const current=()=>game.snapshot().players[0]
    const ticks=Math.round((5+l.d-1.58)/4.95*20)+1
    const move=(direction,n=ticks)=>{
      for(let i=0;i<n;i++){
        game.input(1,{x:0,y:direction,yaw})
        game.step(.05)
      }
      return current()
    }
    const entry=view({...lobbyPoint(l,0,-9),y:0})
    assert.equal(entry.site,l.id,l.label)
    assert.match(entry.text,/옥상.*입구/)
    const indoor=move(1)
    assert.equal(indoor.level,'inside',l.label)
    assert.equal(indoor.lift,true,l.label)
    game.action(1,'lift');game.step(.9)
    assert.equal(current().liftTo,l.h)
    assert.ok(current().riding>0)
    game.step(1)
    const roof=current()
    assert.equal(roof.level,'roof')
    assert.equal(roof.y,l.h)
    assert.equal(roof.lift,true)
    assert.equal(towerAt(roof.x,roof.z),l)
    assert.equal(ceilingY(roof.x,roof.z,l.h),Infinity)
    assert.equal(floorY(roof.x,roof.z,l.h),l.h)
    assert.equal(levelHit(roof.x,roof.z,.4,l.h),false)
    assert.ok(roof.x<BOUNDS.maxX&&roof.x>BOUNDS.minX)
    game.action(1,'lift');game.step(1.9)
    assert.equal(current().level,'inside')
    assert.equal(move(-1).level,'street')
  }
})

test('옥상 난간·승강기와 머리 위 공간은 서로 다른 높이에서 판정된다',()=>{
 for(const l of LOBBIES){
  const band=l.rails[0]
  assert.equal(levelHit(band.x,band.z,.2,l.h),true)
  assert.equal(sightBlocked(band.x,band.z,l.h+1.5),false)
  const shaft=lobbyPoint(l,0,l.d-.28)
  assert.ok(hitWall(shaft.x,shaft.z,l.h+1.5))
  assert.equal(sightBlocked(shaft.x,shaft.z,l.h+4),false)
  const centre=lobbyPoint(l,0,1.2)
  assert.equal(sightBlocked(centre.x,centre.z,l.h+1.5),false)
  assert.equal(sightBlocked(centre.x,centre.z,l.h-2),true)
 }
})

test('두 사람이 동시에 옥상으로 올라가도 출구에서 겹치지 않는다',()=>{
 const b=LOBBIES.find(l=>l.id==='kyobo')
 const starts=[-.65,.65].map(u=>{const q=lobbyPoint(b,u,b.d-1.58);return [q.x,q.z,0]})
 const g=createArena(plan,[1,2],{bots:false,starts,pickups:[]})
 for(const slot of [1,2])g.action(slot,'lift')
 g.step(2)
 const [a,c]=g.snapshot().players
 assert.ok(a.level==='roof'&&c.level==='roof')
 assert.ok(Math.hypot(a.x-c.x,a.z-c.z)>.71)
})

test('반투명 경계 벽 네 면은 방의 이동 한계와 같고 가까운 참가자 시점에서만 보인다',()=>{
  const {mesh,update}=buildBoundary(new Group())
  const {minX,maxX,minZ,maxZ}=BOUNDS
  const points=mesh.geometry.attributes.position
  assert.equal(points.count,16)
  for(const [i,[x,z]] of [[minX,minZ],[maxX,minZ],[maxX,maxZ],[minX,maxZ]].entries()){
    assert.equal(points.getX(i*4),x)
    assert.equal(points.getZ(i*4),z)
  }
  assert.ok(mesh.material.transparent&&!mesh.material.depthWrite)
  for(const [x,z] of [[minX+2,265],[maxX-1,265],[0,minZ+4],[0,maxZ-1]]){
    update({x,z,alive:true})
    assert.equal(mesh.visible,true)
  }
  update({x:minX+WALL_RANGE,z:260,alive:true})
  assert.equal(mesh.visible,false)
  update({x:minX+1,z:260,alive:false})
  assert.equal(mesh.visible,false)
  update(null)
  assert.equal(mesh.visible,false)
})


test('새 옥상마다 광장 쪽 가장자리로 접근하고 열린 틈으로 나가면 낙하가 시작된다',()=>{
 for(const b of LOBBIES){
  const start=lobbyPoint(b,0,1.35),a=Math.atan2(b.nx,-b.nz)
  const g=createArena(plan,[1],{bots:false,starts:[[start.x,start.z,a,b.h]],pickups:[]})
  for(let i=0;i<10;i++){
   g.input(1,{x:0,y:1,yaw:a})
   g.step(.05)
  }
  assert.equal(g.snapshot().players[0].level,'fall',b.id)
 }
})
