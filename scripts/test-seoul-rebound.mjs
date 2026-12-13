import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Driver,vehicleSpec,wrap} from '../public/seoul/drive.mjs'

const {sin,cos,abs,PI}=Math
const floor=(x,z,r)=>z<r
const kinds=['sedan','van','buggy','bike']
function vehicle(kind,speed,x,z,a=0,hit=floor,actors=[]){
 const driver=new Driver(1,{hit,actors,area:()=>({road:true})})
 Object.assign(driver.vehicle,{kind,x,z,a,y:0})
 return Object.assign(driver,{speed,x,z,a})
}
function advance(d,dt,input={}){
 d.step(dt,input)
 const spec=vehicleSpec(d.vehicle)
 for(const t of [-spec.axle,0,spec.axle]){
  assert.ok(!d.city.hit(d.x+t*sin(d.a),d.z-t*cos(d.a),spec.radius,d.vehicle),
   d.vehicle.kind+' crossed an obstacle')
 }
 assert.equal(d.vehicle.x,d.x)
 assert.equal(d.vehicle.z,d.z)
 assert.equal(d.vehicle.a,d.a)
}
test('정면충돌 직후 반동이 있고 충격은 반동을 합산하지 않는다',()=>{
 for(const kind of kinds){
  const s=vehicleSpec(kind),edge=s.axle+s.radius
  const d=vehicle(kind,18,0,edge+.08)
  advance(d,1/30)
  assert.equal(d.contact,'wall')
  assert.ok(d.impactSpeed>17&&d.impactSpeed<18)
  assert.ok(d.speed< -4&&d.speed>=-6)
  const z=d.z
  advance(d,1/30)
  assert.equal(d.contact,null)
  assert.equal(d.impactSpeed,0)
  assert.ok(d.z>z+.1)
  for(let i=0;i<30;i++)advance(d,1/30,{y:-1})
  assert.ok(d.speed< -3&&d.z>edge+3)
 }
})
test('비스듬한 벽을 타고 미끄러지며 진행방향과 속도를 유지한다',()=>{
 for(const hz of [15,30,60,120])for(const phi of [0,.31,.77])for(const side of [-1,1]){
  const nx=sin(phi),nz=cos(phi),s=vehicleSpec('sedan')
  const base=s.radius+s.axle*cos(.99)+.06
  const d=vehicle('sedan',18,nx*base,nz*base,side*.99-phi,(x,z,r)=>nx*x+nz*z<r)
  let peak=0
  for(let i=0;i<hz;i++){
   advance(d,1/hz)
   peak=Math.max(peak,d.impactSpeed)
  }
  assert.ok(peak>9&&peak<10.5)
  assert.ok(d.speed>12&&d.speed<14)
  assert.ok(side*(d.x*nz-d.z*nx)>13)
  assert.ok(abs(wrap(d.a+phi-side*PI/2))<.025)
 }
})
test('가속을 누른 채 정차해도 저속 반동이 반복되지 않고 조향으로 빠져나온다',()=>{
 for(const side of [-1,1]){
  const s=vehicleSpec('sedan')
  const d=vehicle('sedan',18,0,s.axle+s.radius+.08)
  for(let i=0;i<60;i++)advance(d,1/30,{y:1})
  assert.equal(d.speed,0)
  for(let i=0;i<60;i++)advance(d,1/30,{y:1,x:side})
  assert.ok(d.x*side>5&&d.speed>8)
 }
})
test('후진 충돌은 앞으로 튕기고 고속 오토바이도 얇은 기둥을 통과하지 않는다',()=>{
 const s=vehicleSpec('sedan')
 const d=vehicle('sedan',-8,0,s.axle+s.radius+.08,PI)
 advance(d,1/30)
 assert.ok(d.speed>1&&d.z>s.axle+s.radius)
 const bike=vehicle('bike',42,0,1.5,0,(x,z,r)=>Math.hypot(x,z)<r+.015)
 advance(bike,.12)
 assert.equal(bike.contact,'wall')
 assert.ok(bike.z>1.15&&bike.speed<0)
})
test('주차된 밴과의 정면 및 측면 접촉, 다른 높이의 차량을 구분한다',()=>{
 const van={x:0,z:0,a:0,y:0,kind:'van',speed:0}
 const open=()=>false
 const d=vehicle('bike',20,0,4,0,open,[van])
 advance(d,1/30)
 assert.equal(d.contact,van)
 assert.ok(d.speed<0&&d.z>3.85)
 const graze=vehicle('bike',16,1.94,1,-.4,open,[van])
 advance(graze,1/30)
 assert.equal(graze.contact,van)
 assert.ok(graze.speed>13&&graze.x>=1.59&&graze.z<.6)
 const under=vehicle('bike',20,0,4,0,open,[van])
 under.vehicle.y=-6
 for(let i=0;i<12;i++)advance(under,1/30)
 assert.ok(under.z<0&&under.speed>15&&!under.contact)
})
