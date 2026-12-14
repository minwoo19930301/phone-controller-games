import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Object3D,Vector3} from 'three'
import {createArena,SPEED,GEAR} from '../public/seoul/arena.mjs'
import {smooth} from '../public/seoul/render-motion.mjs'
import {thumb,footHeading} from '../public/play/seoul/motion.mjs'

const V=(x,y,z)=>new Vector3(x,y,z)
function browser(file){
 const url=new URL('../public/'+file,import.meta.url)
 const three=new URL('../node_modules/three/build/three.module.js',import.meta.url)
 const src=readFileSync(url,'utf8').replaceAll("from 'three'","from '"+three.href+"'")
  .replaceAll("from './arena.mjs'","from '"+new URL('../public/seoul/arena.mjs',import.meta.url).href+"'")
  .replaceAll("from './relics.js'",()=>"from '"+browser('seoul/relics.js')+"'")
  .replaceAll("from './drive.mjs'","from '"+new URL('./drive.mjs',url).href+"'")
  .replaceAll("from './quality.mjs'","from '"+new URL('./quality.mjs',url).href+"'")
 return 'data:text/javascript;base64,'+Buffer.from(src).toString('base64')
}
const {makeHuman}=await import(browser('common/human.js'))
const {createStride}=await import(browser('seoul/stride.js'))
const {createGrip}=await import(browser('seoul/grip.js'))
const {createRetarget}=await import(browser('seoul/retarget.js'))

// Inspect the same rest hierarchy without a browser or texture decoder.
function skeleton(slug){
 const glb=readFileSync(new URL('../public/seoul/avatars/'+slug+'.glb',import.meta.url))
 const json=JSON.parse(glb.subarray(20,20+glb.readUInt32LE(12)))
 const nodes=json.nodes.map(n=>{
  const o=new Object3D()
  o.name=n.name
  if(n.translation)o.position.fromArray(n.translation)
  if(n.rotation)o.quaternion.fromArray(n.rotation)
  return o
 })
 for(const [i,n] of json.nodes.entries())for(const j of n.children||[])nodes[i].add(nodes[j])
 const model=new Object3D()
 for(const i of json.scenes[0].nodes)model.add(nodes[i])
 const bones=Object.fromEntries(json.nodes.flatMap((n,i)=>n.extras?.humanoid?[[n.extras.humanoid,nodes[i]]]:[]))
 return {model,bones}
}
function setup(t,slug='bear'){
 const h=makeHuman({tier:'mid',seed:60,portrait:true,shadowBlob:false,build:{age:'adult',height:1.705,bodyType:'average'}})
 t.after(()=>h.dispose())
 const {model,bones}=skeleton(slug)
 h.root.add(model)
 const stride=createStride(h),hold=createGrip(h),pose=createRetarget(h,model,bones)
 const p={x:0,z:0,a:.87,speed:0,slot:1}
 let time=0
 function step(speed=0,gear,angle=0,fire=false,follow=false){
  const dt=1/60
  time+=dt
  p.speed=speed
  p.gear=gear
  p.x+=Math.sin(p.a-angle)*dt*speed
  p.z-=Math.cos(p.a-angle)*dt*speed
  return render(p,dt,follow?p.a-angle:p.a,{time,effects:fire?[{time,slot:1,type:gear}]:[]})
 }
 function render(p,dt,facing,state){
  h.root.position.set(p.x,p.y||0,p.z)
  h.root.rotation.y=Math.PI-facing
  hold(p,dt,state.time,state)
  stride(p,dt,{facing})
  pose(dt,p)
  h.root.updateMatrixWorld(true)
  return h.params
 }
 step()
 return {step,h,bones,model,render}
}
const sides=[['left','L',1],['right','R',-1]]
test('Hood avatar plants both feet, runs, and keeps sleeves clear of the torso',t=>{
 const {step,h,bones}=setup(t)
 for(const speed of [0,1.7,3.65,6.4,...Object.values(SPEED)]){
  for(let i=0;i<90;i++)step(speed)
  const prev={},samples={L:0,R:0}
  for(let i=0;i<180;i++){
   const {feet}=step(speed)
   for(const [side,sd,s] of sides){
    const ankle=bones[side+'Foot'].getWorldPosition(V())
    if(!feet[sd].lift&&!feet[sd].pitch){
     if(prev[sd]){
      assert.ok(ankle.distanceTo(prev[sd])<.001)
      samples[sd]++
     }
     prev[sd]=ankle
    }else prev[sd]=null
    const chest=h.root.worldToLocal(bones.upperChest.getWorldPosition(V()))
    const elbow=h.root.worldToLocal(bones[side+'LowerArm'].getWorldPosition(V()))
    const wrist=h.root.worldToLocal(bones[side+'Hand'].getWorldPosition(V()))
    const hip=h.root.worldToLocal(bones.hips.getWorldPosition(V()))
    assert.ok((elbow.x-chest.x)*s>.13,'elbow inside torso')
    assert.ok(elbow.y<chest.y+.08,'arm stuck in the bind pose')
    assert.ok(Math.hypot(wrist.x-hip.x,wrist.z-hip.z)>.21,'wrist inside skirt')
   }
  }
  assert.ok(samples.L>0&&samples.R>0,'each foot should make stationary contact at '+speed)
 }
})
test('Knees and ankles travel forward under the hips, including angled runs carrying gear',t=>{
 const {step,h,bones}=setup(t)
 const point=name=>h.root.worldToLocal(bones[name].getWorldPosition(V()))
 for(const gear of [null,'spark'])for(const speed of Object.values(SPEED)){
  for(const angle of [0,.46,-Math.PI/2,Math.PI]){
   const advance=()=>step(speed,gear,angle,false,true)
   for(let i=0;i<70;i++)advance()
   let stride=0,drive=0
   for(let i=0;i<70;i++){
    advance()
    const knee=point('leftLowerLeg').sub(point('rightLowerLeg'))
    const foot=point('leftFoot').sub(point('rightFoot'))
    assert.ok(knee.x>.115&&knee.x<.19,'knees should stay under the hip sockets')
    assert.ok(foot.x>.115&&foot.x<.17,'ankles crossed or splayed')
    stride=Math.max(stride,Math.abs(foot.z))
    drive=Math.max(drive,Math.abs(knee.z))
   }
   assert.ok(stride>.45&&drive>.28,'leg swing lost its fore-aft travel')
  }
 }
})

test('Hips absorb foot contact smoothly as the whole back leans forward with speed',t=>{
 const {step,bones}=setup(t)
 for(const speed of [SPEED.walk,SPEED.jog,SPEED.run]){
  for(let i=0;i<60;i++)step(speed)
  let y=bones.hips.getWorldPosition(V()).y
  for(let i=0;i<120;i++){
   step(speed)
   const hip=bones.hips.getWorldPosition(V()),neck=bones.neck.getWorldPosition(V())
   assert.ok(hip.y>(speed===SPEED.walk?.90:speed===SPEED.jog?.86:.84),'hip dropped too low')
   assert.ok(Math.abs(hip.y-y)<.022,'abrupt rise or drop on contact')
   const lean=neck.sub(hip).angleTo(V(0,1,0))
   if(speed===SPEED.run)assert.ok(lean>.45&&lean<.56,'sprint spine angle')
   else if(speed===SPEED.jog)assert.ok(lean>.23&&lean<.34,'jog spine angle')
   else assert.ok(lean<.10,'torso hunched at low speed')
   y=hip.y
  }
 }
})

test('Retargeted sprint drives the shoulders from the hips while the eyes stay ahead',t=>{
 const {h,bones,step}=setup(t)
 // Use the actual hood rig in the character's forward frame. Pelvis and
 // chest rotations are not additive and each gait includes breathing.
 function pitch(name){
  const v=V(0,1,0).transformDirection(bones[name].matrixWorld).applyQuaternion(h.root.quaternion.clone().invert())
  return Math.atan2(v.z,v.y)*180/Math.PI
 }
 for(const gear of [null,'pulse']){
  for(let i=0;i<60;i++)step(SPEED.run,gear)
  let chest=0,pelvis=0
  for(let i=0;i<180;i++){
   step(SPEED.run,gear)
   chest+=pitch('upperChest')
   pelvis+=pitch('hips')
   assert.ok(Math.abs(pitch('head'))<12,'runner looking down')
  }
  assert.ok(chest/180>34&&chest/180<38,'chest should lean forward about 36 degrees')
  assert.ok(pelvis/180>20&&pelvis/180<24,'hips should support the lean')
 }
})

test('Phone stick through room snapshots moves the hood visibly ahead of the hips with empty and occupied hands',t=>{
 const plan=JSON.parse(readFileSync(new URL('../public/seoul/plan.json',import.meta.url)))
 for(const gear of [null,'pulse'])for(const radius of [.25,.53,1]){
  const sim=createArena(plan,[1],{bots:false,seed:25,starts:[[36,132,Math.PI]],pickups:gear?[{type:gear,x:36,z:132}]:[]})
  const {h,bones,render}=setup(t)
  const stick=thumb(0,radius)
  let p
  // Two rendered frames per room packet. Use the phone's camera heading.
  for(let tick=0;tick<23;tick++){
   sim.input(1,{x:stick.x,y:stick.y,walk:stick.pace===1,run:stick.pace===3,yaw:Math.PI})
   sim.step(1/15)
   const state=sim.snapshot({includeCover:false}),raw=state.players[0]
   for(let i=0;i<2;i++){
    p=smooth(p,raw,1/30,!p,state.time)
    render(p,1/30,footHeading(raw,Math.PI),state)
    if(tick<13)continue
    assert.equal(p.gear,gear)
    assert.equal(p.speed,[0,SPEED.walk,SPEED.jog,SPEED.run][stick.pace])
    const local=b=>h.root.worldToLocal(b.getWorldPosition(V()))
    const offset=local(bones.head).sub(local(bones.hips))
    if(stick.pace===1)assert.ok(offset.z<.05&&offset.y>.48)
    if(stick.pace===2)assert.ok(offset.z>.12&&offset.z<.19&&offset.y<.49)
    if(stick.pace===3)assert.ok(offset.z>.22&&offset.z<.29&&offset.y<.46)
   }
  }
 }
})

test('Hands follow each prop grip when standing or sprinting',t=>{
 const {step,h,bones}=setup(t)
 for(const gear of Object.keys(GEAR)){
  for(const speed of [0,1.7,6.4,...Object.values(SPEED)]){
   for(let i=0;i<180;i++){
    step(speed,gear,i*Math.PI/90,i===80)
    assert.ok(h.grips.R)
    assert.equal(Boolean(h.grips.L),['prism','pulse','gravity','aurora'].includes(gear))
    for(const [side,sd,s] of sides){
     const grip=h.grips[sd]
     if(!grip)continue
     const contact=bones[side+'Hand'].localToWorld(V(-s*.056,-.02,-.003))
     const target=grip.getWorldPosition(V())
     assert.ok(target.distanceTo(contact)<.001,'palm missed '+gear)
     assert.ok(target.distanceTo(bones[side+'MiddleIntermediate'].getWorldPosition(V()))<.032,
      'fingers should wrap around '+gear)
    }
   }
  }
 }
})

test('Every packed avatar retains its bind lengths, faces forward and clears the skirt',async t=>{
 const {avatars}=await import(browser('seoul/avatars/catalog.js'))
 for(const {slug} of avatars){
  const {step,h,bones,model}=setup(t,slug)
  const lengths=Object.entries(bones).filter(([key])=>key!=='hips').map(([,b])=>[b,b.position.length()])
  const facing=h.root.worldToLocal(bones.head.localToWorld(V(0,0,-1)))
  assert.ok(facing.z>.9,slug+' faces backwards')
  assert.ok(model.scale.x===model.scale.y&&model.scale.x===model.scale.z)
  for(const [side,sd,s] of sides){
   const tip=h.root.worldToLocal(bones[side+'MiddleDistal'].getWorldPosition(V()))
   assert.ok(s*tip.x>.18&&Math.hypot(tip.x,tip.z)>.21,slug+' fingers intersect skirt')
  }
  for(let i=0;i<35;i++)step(6.4,'pulse')
  for(const [b,length] of lengths){
   assert.ok(Math.abs(b.quaternion.length()-1)<1e-5,slug+' invalid rotation on '+b.name)
   assert.equal(b.position.length(),length)
  }
 }
})

test('All 14 Animal Hood Girl pairs have valid bone attachments and VRM provenance',async()=>{
 const {avatars}=await import(browser('seoul/avatars/catalog.js'))
 const read=name=>{
  const bytes=readFileSync(new URL('../public/seoul/avatars/'+name+'.glb',import.meta.url))
  assert.equal(bytes.toString('ascii',0,4),'glTF')
  assert.equal(bytes.readUInt32LE(8),bytes.length)
  return JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)))
 }
 assert.equal(new Set(avatars.map(a=>a.slug)).size,14)
 const hashes=new Set()
 for(const {slug,label} of avatars){
  const body=read(slug),hood=read('costumes/'+slug)
  const meta=body.asset.extras
  assert.equal(meta.title,label)
  assert.equal(meta.slug,slug)
  assert.equal(meta.license,'CC0')
  assert.match(meta.sha256,/^[a-f0-9]{64}$/)
  hashes.add(meta.sha256)
  const joints=new Set(body.nodes.map(n=>n.extras?.humanoid))
  assert.ok(hood.nodes.some(n=>n.name==='head'))
  for(const node of hood.nodes)assert.ok(joints.has(node.name),slug+' '+node.name)
  assert.deepEqual(body.meshes[0].extras.targetNames,['Blink','Angry','Fun','A'])
  assert.ok(body.images.length>=14)
  for(const g of [body,hood]){
   for(const view of g.bufferViews){
    const packed=view.extensions?.EXT_meshopt_compression||view
    assert.ok((packed.byteOffset||0)+packed.byteLength<=g.buffers[0].byteLength)
   }
  }
 }
 assert.equal(hashes.size,14)
})
