import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Driver,vehicleSpec,wrap,district} from '../public/seoul/drive.mjs'
import {createArena,BOUNDS} from '../public/seoul/arena.mjs'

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
test('가속한 정면 충돌은 한 번 튕기고 조향 쪽으로 흐르며 저속으로도 빠져나온다',()=>{
 for(const kind of kinds)for(const hz of [15,30,60,120])for(const side of [-1,1])for(const speed of [0,18]){
  const s=vehicleSpec(kind)
  const d=vehicle(kind,speed,0,s.axle+s.radius+.08)
  let contact=false
  for(let i=0;i<2*hz;i++){
   advance(d,1/hz,{y:1,x:contact?0:side})
   if(!contact&&d.contact){
    contact=true
    if(speed)assert.ok(d.impactSpeed>15)
   }
  }
  assert.ok(contact&&d.x*side>5&&d.speed>6,kind+' '+hz+' '+side+' '+speed)
 }
})
test('모서리와 짧은 엄폐물은 자동으로 열린 쪽을 찾고 가속하는 동안 벽을 통과하지 않는다',()=>{
 for(const kind of kinds)for(const angle of [0,.22,-.4]){
  const s=vehicleSpec(kind)
  const corner=vehicle(kind,18,0,s.axle+s.radius+.08,angle,(x,z,r)=>z<r||x+r>2.5)
  const block=vehicle(kind,18,0,s.axle+s.radius+.08,angle,(x,z,r)=>abs(x)<2+r&&abs(z+.45)<.45+r)
  for(let i=0;i<90;i++){
   advance(corner,1/30,{y:1})
   advance(block,1/30,{y:1})
  }
  assert.ok(corner.x< -8&&corner.speed>8)
  assert.ok(block.z< -8&&block.speed>8)
 }
})
test('실제 경기에서 광화문 북쪽 경계와 월대가 만나는 모서리에 닿아도 차가 빠져나온다',()=>{
 const plan=JSON.parse(readFileSync(new URL('../public/seoul/plan.json',import.meta.url)))
 const city=district(plan)
 const game=createArena(plan,[1],{seed:1,bots:false,starts:[[36,123,0]],pickups:[]})
 game.action(1,'car')
 let corner=false,car
 for(let i=0;i<300;i++){
  game.input(1,{y:1})
  game.step(1/30)
  car=game.snapshot({includeCover:false}).cars[0]
  assert.equal(car.driver,1)
  const spec=vehicleSpec(car)
  for(const d of [-spec.axle,0,spec.axle]){
   const x=car.x+d*sin(car.a),z=car.z-d*cos(car.a)
   // Round-trip positions are quantized to centimetres.
   assert.ok(z>=BOUNDS.minZ+spec.radius-.01&&!city.hit(x,z,spec.radius-.01,true))
  }
  if(car.z<38&&car.x<20)corner=true
 }
 assert.ok(corner&&car.z>41&&car.speed>4)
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
