import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Driver,wrap,vehicleSpec,vehicleKind,vehicleBody} from '../public/seoul/drive.mjs'
import {createArena} from '../public/seoul/arena.mjs'
import {thumb,easePan,footHeading,viewYaw} from '../public/play/seoul/motion.mjs'

const plan=JSON.parse(readFileSync(new URL('../public/seoul/plan.json',import.meta.url)))
const near=(x,y,tol=1e-5)=>assert.ok(Math.abs(x-y)<tol,`${x} != ${y}`)
function drive(kind,road=true,actors=[]){
 const d=new Driver(1,{area:()=>({road}),hit:()=>false,actors})
 d.x=d.z=d.a=0
 Object.assign(d.vehicle,{kind,x:0,z:0,a:0,y:0})
 return d
}
function advance(d,n,move){
 for(let i=0;i<n;i++)d.step(1/60,move)
 return d
}

test('조이스틱 전진 도중 방향을 바꾸면 같은 틱에 실제 이동, 카메라와 몸이 함께 돈다',()=>{
 const a=createArena(plan,[1],{bots:false,starts:[[36,380,0,-6]],pickups:[]})
 const stick=thumb(0,.95)
 let previous=a.snapshot().players[0]
 for(const angle of [0,.5,1.1,Math.PI/2,Math.PI-.03,-Math.PI+.03,-.8,0]){
  a.input(1,{x:stick.x,y:stick.y,run:stick.pace===3,yaw:angle})
  a.step(.1)
  const p=a.snapshot().players[0],dx=p.x-previous.x,dz=p.z-previous.z
  assert.ok(Math.hypot(dx,dz)>.09)
  near(wrap(Math.atan2(dx,-dz)-angle),0,.043)
  near(wrap(footHeading(p,angle)-angle),0,.001)
  near(wrap(viewYaw(p)-angle),0,.001)
  previous=p
 }
})
test('보행의 옆걸음과 차량의 자유 시점을 분리하고 가만히 두면 정면으로 복귀한다',()=>{
 const p={a:1,face:1+Math.PI/2,speed:3.6}
 near(viewYaw(p,.35),.35)
 near(footHeading(p,.35),.35+Math.PI/2)
 const car={...p,car:2,pan:.64}
 near(viewYaw(car,-2),1.64)
 near(easePan(.64,1750,true),.64)
 near(easePan(.64,1075),.32)
 near(viewYaw(car,0,easePan(.64,1800)),1)
})
test('차종별 가속과 선회가 다르고 버기는 비포장에서도 구동력을 유지한다',()=>{
 const roster=Array.from({length:7},(_,i)=>vehicleKind(i))
 assert.equal(roster[0],'sedan')
 assert.equal(new Set(roster).size,4)
 const results={}
 for(const kind of new Set(roster)){
  const d=advance(drive(kind),60,{y:1})
  const speed=d.speed
  advance(d,20,{x:1,y:1})
  results[kind]={speed,turn:d.a}
  advance(d,150,{brake:true})
  near(d.speed,0)
  const spec=vehicleSpec(kind)
  assert.ok(spec.label.length&&spec.width>0&&spec.length>spec.width)
 }
 assert.ok(results.bike.speed>results.buggy.speed&&results.buggy.speed>results.sedan.speed&&results.sedan.speed>results.van.speed)
 assert.ok(results.bike.turn>results.sedan.turn&&results.sedan.turn>results.van.turn)
 assert.ok(advance(drive('buggy',false),200,{y:1}).speed>2*advance(drive('sedan',false),200,{y:1}).speed)
})
test('같은 평면 위의 좁은 오토바이와 큰 밴을 구분하고 지하차도 위의 차와 부딪히지 않는다',()=>{
 const van={kind:'van',x:0,z:-7,a:0,y:0,speed:0}
 assert.equal(vehicleBody(.84,-7,van),true)
 assert.equal(vehicleBody(.84,-7,{...van,kind:'bike'}),false)
 const d=advance(drive('bike',true,[van]),95,{y:1})
 near(d.speed,0)
 assert.ok(d.z>van.z)
 const under=drive('bike',true,[van])
 under.vehicle.y=-6
 advance(under,95,{y:1})
 assert.ok(under.z<van.z&&under.speed>0)
})

test('걷기와 운전에서 전후진 손떨림을 펴고 경계를 지나면 조향이 부드럽게 살아난다',()=>{
 for(const car of [true,false])for(const y of [.44,-.44,1,-1])for(const side of [-1,1]){
  const read=ratio=>thumb(side*ratio*Math.abs(y),y,0,car)
  const centered=read(.049)
  assert.equal(centered.x,0)
  assert.equal(centered.dx,0)
  assert.equal(Math.sign(centered.y),Math.sign(y))
  const expected=car?Math.min(1,(Math.hypot(.049*y,y)-.115)/.885):1
  near(Math.abs(centered.y),expected)
  near(read(.05001).x,0,.000001)
  assert.ok(side*read(.10).x>0)
  near(read(.14999).x,read(.15001).x,.00004)
  near(read(.31).x/read(.31).y,side*Math.sign(y)*.31)
 }
})
