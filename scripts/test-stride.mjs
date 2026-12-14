import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Vector3} from 'three'
import {smooth} from '../public/seoul/render-motion.mjs'
import {SPEED} from '../public/seoul/arena.mjs'

// Load the browser ESM with the same skeleton and IK solver used in the game.
async function browserModule(file){
 const three=new URL('../node_modules/three/build/three.module.js',import.meta.url).href
 const src=readFileSync(new URL('../public/'+file,import.meta.url),'utf8')
  .replaceAll("from 'three'", "from '"+three+"'")
  .replaceAll("from './arena.mjs'","from '"+new URL('../public/seoul/arena.mjs',import.meta.url).href+"'")
 return import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'))
}
const {makeHuman}=await browserModule('common/human.js')
const {createStride}=await browserModule('seoul/stride.js')

function player(t,a=.67){
 const h=makeHuman({tier:'mid',seed:60})
 t.after(()=>h.dispose())
 const p={x:0,z:0,a,speed:0}
 const stride=createStride(h)
 const bone=name=>h.bones[name].getWorldPosition(new Vector3())
 function step(speed,angle=0,dt=1/60,cut=false){
  p.speed=speed
  p.x+=Math.sin(p.a-angle)*dt*speed
  p.z-=Math.cos(p.a-angle)*dt*speed
  h.root.position.set(p.x,0,p.z)
  h.root.rotation.y=Math.PI-p.a
  stride(p,dt,{cut})
  return h.params
 }
 step(0)
 return {h,p,step,bone,stride}
}

test('Both feet plant during the walk, jog and sprint, with distinct cadence and flight time',t=>{
 const {h,step,bone}=player(t)
 let lastHz=0,lastLift=0
 for(const speed of [SPEED.walk,SPEED.jog,SPEED.run]){
  for(let i=0;i<90;i++)step(speed)
  let phase=h.params.gaitPh,cycles=0,peak=0,air=0
  const prev={},samples={L:0,R:0}
  for(let i=0;i<180;i++){
   const {feet,gaitPh}=step(speed)
   cycles+=(gaitPh-phase+1)%1
   phase=gaitPh
   peak=Math.max(peak,feet.L.lift)
   if(feet.L.lift>0&&feet.R.lift>0)air++
   for(const sd of ['L','R']){
    const foot=feet[sd]
    const pos=bone('foot'+sd)
    assert.ok(foot.lift>=0&&pos.y>.05)
    // Heel roll and toe off change the ankle pivot, test flat stance only.
    if(!foot.lift&&!foot.pitch){
     if(prev[sd]){
      assert.ok(pos.distanceTo(prev[sd])<.001,'planted ankle slid')
      samples[sd]++
     }
     prev[sd]=pos
    }else prev[sd]=null
   }
  }
  assert.ok(samples.L>2&&samples.R>2)
  assert.ok(cycles/3>lastHz+.2&&cycles/3<2.35)
  assert.ok(peak>lastLift+.04)
  assert.ok(speed===SPEED.walk?air===0:air>20)
  lastHz=cycles/3;lastLift=peak
 }
})

test('Facing stays independent of lateral and reverse steps, including with a carried item',t=>{
 const {h,p,bone,step}=player(t,Math.PI)
 for(const angle of [Math.PI/2,-Math.PI/2,Math.PI]){
  p.gear='spark'
  for(let i=0;i<100;i++)step(3.65,angle)
  let plants=0
  for(let i=0;i<90;i++){
   const f=h.params.feet.L
   assert.ok(f.x>h.params.feet.R.x)
   const pos=bone('footL')
   const {feet,arms}=step(3.65,angle)
   const next=feet.L
   assert.ok(arms.R.wrist[2]>.55)
   if(!f.lift&&!next.lift){
    const delta=angle===Math.PI?next.z-f.z:(f.x-next.x)*Math.sin(angle)
    assert.ok(delta>.05)
    plants++
    if(!f.pitch&&!next.pitch)assert.ok(pos.distanceTo(bone('footL'))<.001)
   }
  }
  assert.ok(plants>5)
 }
})

test('Forward lean builds with speed, eases out on a reversal and resets on a cut',t=>{
 const {p,step}=player(t)
 for(const gear of [null,'pulse']){
  p.gear=gear
  let tilt
  for(const [speed,angle,lo,hi] of [
   [SPEED.walk,0,3,6],[SPEED.jog,0,21,24],[SPEED.run,0,35,37],
   [SPEED.run,Math.PI,3,6],[SPEED.run,Math.PI/2,3,6],[SPEED.run,0,35,37],[0,0,1,5]
  ]){
   for(let i=0;i<90;i++){
    const next=step(speed,angle).tilt
    if(tilt!==undefined)assert.ok(Math.abs(next-tilt)<6,'chest snapped during direction change')
    tilt=next
   }
   assert.ok(tilt>lo&&tilt<hi,'unexpected lean at '+speed+' facing '+angle)
  }
  const reset=step(0,0,1/60,true)
  assert.ok(reset.tilt<=4&&reset.ptilt===3)
 }
})

test('Continuous phase through changes in speed, rest, turns in place and cuts',t=>{
 const {h,p,step}=player(t)
 let ph=h.params.gaitPh
 for(const speed of [SPEED.walk,SPEED.jog,SPEED.run,SPEED.jog,SPEED.walk,0]){
  for(let i=0;i<75;i++){
   const {gaitPh}=step(speed)
   const advance=(gaitPh-ph+1)%1
   assert.ok(advance<.077,'phase skipped')
   ph=gaitPh
  }
 }
 assert.equal(h.motion,'idle')
 assert.equal(h.params.feet.R.lift,0)
 assert.equal(h.params.feet.L.lift,0)
 let rise=0
 for(let i=0;i<70;i++){
  p.a+=.05
  const {feet}=step(0)
  rise=Math.max(rise,feet.L.lift,feet.R.lift)
 }
 assert.ok(rise>.04)
 p.x+=30
 const {feet}=step(0,0,1/60,true)
 assert.equal(feet.L.lift+feet.R.lift,0)
 for(const {quaternion:q} of Object.values(h.bones))assert.ok(q.toArray().every(Number.isFinite))
})

test('Interpolated 15 Hz snapshots keep a flat planted ankle stationary at 60 Hz',t=>{
 const {h,p,bone,stride}=player(t,0)
 p.speed=3.65
 let raw=0,samples=0,last,rendered,frame
 for(let i=0;i<300;i++){
  if(i%4===0){
   raw-=p.speed/15
   frame={...p,slot:1,z:raw,alive:true}
  }
  rendered=smooth(rendered,frame,1/60,false,Math.floor(i/4)/15)
  if(i>90)assert.ok(Math.abs((p.z-rendered.z)*60-p.speed)<.01)
  p.z=rendered.z
  h.root.position.z=p.z
  stride(p,1/60)
  const foot=h.params.feet.L
  if(i>90&&!foot.pitch&&!foot.lift){
   const pos=bone('footL')
   if(last){
    assert.ok(pos.distanceTo(last)<.001)
    samples++
   }
   last=pos
  }else last=null
 }
 assert.ok(samples>=5)
 // A stale speed alone cannot keep the player running into a wall.
 for(let i=0;i<60;i++)stride(p,1/60)
 assert.equal(h.motion,'idle')
})

test('Diagonal footwork leaves clearance between the ankles at full and intermediate speeds',t=>{
 const {step,bone}=player(t,0)
 for(const speed of [1.7,3.65,6.4,...Object.values(SPEED)]){
  for(const angle of [-2.1,-1.05,-.54,.54,1.05,2.1]){
   step(0,0,1/60,true)
   for(let i=0;i<100;i++){
    step(speed,angle)
    const L=bone('footL'),R=bone('footR')
    assert.ok(L.distanceTo(R)>.115,'ankles intersect')
   }
  }
 }
})

test('Stale frames coast for one packet at most, then stop. Cuts reset history.',()=>{
 const raw={slot:1,x:0,z:0,a:3.13,alive:true,speed:6.4}
 let p=smooth(null,raw,1/60,true,0)
 const next={...raw,x:6.4/15,a:-3.13}
 for(let i=0;i<100;i++)p=smooth(p,next,1/60,false,1/15)
 assert.ok(p.x<=2*6.4/15&&p.x>next.x)
 assert.ok(p.a>3.13)
 const cut=smooth(p,raw,1/60,true,0)
 assert.equal(cut.x,0)
 assert.equal(cut.vx,0)
})

test('Rounded server packets keep a steady sprint on low and uneven phone frame rates',t=>{
 const cents=n=>Math.round(n*100)/100
 for(const fps of [5,6,12,20,24,30]){
  const {h,stride}=player(t,0)
  let prev,phase
  for(let i=0;i<fps*4;i++){
   const time=Math.floor(i*15/fps)/15,dt=Math.min(.1,1/fps)
   const raw={slot:1,x:0,z:cents(-SPEED.run*time),a:0,speed:SPEED.run,alive:true}
   const frame=smooth(prev,raw,dt,false,cents(time))
   stride(frame,dt)
   const ph=h.params.gaitPh
   if(i>=fps){
    assert.equal(h.motion,'run','sprint reset at '+fps+' fps')
    const advance=(ph-phase+1)%1
    assert.ok(advance>0&&advance<.5,'skipped a step')
    if(fps>=10){
     assert.ok(Math.abs((prev.z-frame.z)/dt-SPEED.run)<.14,'packet judder at '+fps+' fps')
     assert.ok(advance/dt>2.12&&advance/dt<2.34,'sprint cadence changed at '+fps+' fps')
    }
   }
   prev=frame;phase=ph
  }
 }
})

test('Body turns across ±π without turning the camera or altering network snapshots',()=>{
 const raw={slot:1,x:0,z:0,a:.4,face:3.13,speed:SPEED.run,alive:true}
 let p=smooth(null,raw,1/60,true,0)
 const next={...raw,face:-3.13,z:.5}
 for(let i=0;i<24;i++){
  const prev=p
  p=smooth(prev,next,1/60,false,1/15)
  assert.equal(p.a,raw.a)
  assert.ok(p.face>prev.face&&p.face-prev.face<.01)
 }
 assert.equal(next.face,-3.13)
 assert.equal(smooth(p,raw,1/60,true,0).face,raw.face)
})
