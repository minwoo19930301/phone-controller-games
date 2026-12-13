import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {district} from '../public/seoul/drive.mjs'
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
