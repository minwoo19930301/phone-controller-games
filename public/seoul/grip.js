import * as T from 'three'
import {makeRelic} from './relics.js'
import {clamp} from './drive.mjs'
import {SPEED} from './arena.mjs'

// Hold the same prop in all views. Its grip supplies wrist targets to the
// animated skeleton and the moving tip anchors the corresponding particles.
export function createGrip(human){
 const pivot=new T.Group(),right=new T.Object3D(),left=new T.Object3D()
 const tip=new T.Vector3()
 right.rotation.y=-Math.PI/2
 left.rotation.y=Math.PI/2
 pivot.add(right,left)
 human.root.add(pivot)
 const k=human.rig.S.k
 let current,relic,weight=0,lastCast=-Infinity
 function equip(type){
  current=type
  relic?.dispose()
  relic=type?makeRelic(type):null
  human.grips=relic?{R:right,L:relic.offhand?left:null}:null
  if(relic)pivot.add(relic.root)
  if(relic?.offhand)left.position.copy(relic.offhand)
  human.ik('armR',relic?right:null,[-.6,-.94,-.8]).hand('R',relic?'grip':null)
  human.ik('armL',relic?.offhand?left:null,[.52,-.91,-.78]).hand('L',relic?.offhand?'grip':null)
 }
 return function hold(p,dt,t,data,cut){
  if(cut||current!==p.gear)lastCast=-Infinity
  if(current!==p.gear)equip(p.gear)
  if(!relic||p.car)return
  for(const e of data.effects||[])if(e.type===p.gear&&e.slot===p.slot)lastCast=Math.max(lastCast,e.time)
  const age=Math.max(0,data.time-lastCast)
  const flash=Math.exp(-age*10)
  const ready=p.aim?1:clamp(1-(age-.34)*2.4,0,1)
  weight=cut?ready:weight+(ready-weight)*(1-Math.exp(-dt*24))
  const fast=clamp(p.speed/SPEED.run,0,1)*(1-weight)
  const sway=Math.sin(t*(2.55+fast*7))*.007
  const two=!!relic.offhand
  pivot.position.set((two?-.104:-.269)+sway,(1.205+.103*weight-.091*fast+sway*1.3)*k,
   (two?.199:.358)+.063*weight-.045*flash-.028*fast)
  pivot.rotation.set(.13+.28*fast-.19*weight-.105*flash,(two?.31:.09)-.06*weight,-.11+.076*weight+sway)
  relic.update(t,flash)
  return relic.root.localToWorld(tip.copy(relic.tip))
 }
}

// A separate foreground layer avoids near-plane cuts and keeps the prop
// visible at extreme pitch without changing the third-person pose.
export function createFirstPerson(){
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(63,1,.02,3)
 const key=new T.DirectionalLight(0xfff4db,2.4)
 key.position.set(-2,3,1)
 scene.add(key,new T.HemisphereLight(0xcce6ff,0xbb9064,1.74))
 // Make one vertex-coloured mesh per glove, including the sleeve, seams,
 // cuff bands, padding and fingers. The supporting hand mirrors the mesh.
 const grip=new T.Group()
 scene.add(grip)
 const cloth=new T.MeshStandardMaterial({vertexColors:true,roughness:.72,metalness:.1})
 function gloveGeometry(){
  const pos=[],normal=[],colors=[],indices=[]
  const dark=0x171d28,slate=0x304354,steel=0x61798c,stitch=0xe0a763
  function append(geo,color){
   const base=pos.length/3,rgb=new T.Color(color)
   pos.push(...geo.attributes.position.array)
   normal.push(...geo.attributes.normal.array)
   for(const i of geo.index.array)indices.push(i+base)
   for(let i=0;i<geo.attributes.position.count;i++)colors.push(rgb.r,rgb.g,rgb.b)
   geo.dispose()
  }
  function pad(x,y,z,sx,sy,sz,tint,rx=0,ry=0){
   append(new T.SphereGeometry(1,10,7).scale(sx,sy,sz).rotateX(rx).rotateY(ry).translate(x,y,z),tint)
  }
  const axis=new T.Vector3(-.24,-.59,-.79).normalize()
  const rot=new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),axis)
  function band(d,length,w,end,tint){
   const v=axis.clone().multiplyScalar(d)
   append(new T.CylinderGeometry(end,w,length,12).applyQuaternion(rot).translate(v.x-.017,v.y,v.z),tint)
  }
  band(.242,.337,.066,.097,slate)
  band(.093,.066,.069,.074,dark)
  band(.089,.026,.071,.074,steel)
  band(.094,.009,.074,.075,stitch)
  band(.133,.013,.075,.077,dark)
  band(.191,.043,.079,.084,dark)
  band(.197,.009,.084,.085,steel)
  pad(-.02,-.008,-.019,.058,.068,.063,dark,-.32)
  pad(-.059,-.005,-.021,.024,.055,.043,slate,-.32)
  for(let i=0;i<4;i++){
   const y=.042-i*.026,z=.016-i*.004
   pad(-.022,y,z,.049,.016,.036,slate,0,.34)
   pad(.022,y,z,.028,.015,.042,dark,0,-.46)
   pad(-.058,y,z+.009,.018,.013,.022,steel)
  }
  pad(.012,.028,-.048,.047,.026,.025,slate,.35,-.32)
  pad(.041,.042,-.02,.022,.023,.041,dark,.12,.36)
  const geo=new T.BufferGeometry()
  geo.setIndex(indices)
  for(const [key,a] of Object.entries({position:pos,normal,color:colors}))
   geo.setAttribute(key,new T.Float32BufferAttribute(a,3))
  return geo
 }
 const right=new T.Mesh(gloveGeometry(),cloth),left=right.clone()
 left.scale.x=-1
 left.rotation.set(-.54,-.86,0)
 grip.add(right,left)
 // Offsets are in camera space. Keep a clear centre and leave room for
 // the lower right action pad on narrower landscape screens.
 const poses={
  aurora:{size:.59,x:.211,y:-.304,pitch:.106,yaw:.315,roll:-.08},
  spark:{size:.57,x:.122,y:-.25,pitch:.099,yaw:.67,roll:.06},
  prism:{size:.54,x:.124,y:-.276,pitch:.076,yaw:.48,roll:.14},
  pulse:{size:.58,x:.166,y:-.282,pitch:.15,yaw:.438,roll:-.08},
  frost:{size:.51,x:.172,y:-.316,pitch:.232,yaw:.168,roll:.18},
  arc:{size:.51,x:.151,y:-.29,pitch:.17,yaw:.28,roll:.08},
  gravity:{size:.61,x:.167,y:-.300,pitch:.159,yaw:.366,roll:-.13},
  star:{size:.56,x:.169,y:-.304,pitch:.13,yaw:.278,roll:.11},
  bloom:{size:.58,x:.164,y:-.324,pitch:.146,yaw:.283,roll:.04}
 }
 let current,relic,focus=0,lastTime
 const tip=new T.Vector3()
 function pose(p,packet,t,c){
  if(p.gear!==current){
   current=p.gear;relic?.dispose()
   relic=current?makeRelic(current):null
   if(relic){
    grip.add(relic.root)
    right.position.set(0,0,0);right.rotation.set(0,0,0)
    left.rotation.set(-.54,-.86,0)
    left.visible=!!relic.offhand
    if(left.visible)left.position.copy(relic.offhand)
   }
  }
  camera.aspect=c.aspect;camera.updateProjectionMatrix()
  if(!relic){
   // Mirror the original sleeves at the bottom of the lens. The signed
   // reach comes from an accepted action, so spectator feeds match.
   focus=0;lastTime=t
   left.visible=true
   grip.rotation.set(0,Math.PI,0)
   grip.position.set(0,0,0)
   grip.scale.setScalar(.74)
   const sway=.014*Math.sin(t*11)*clamp(p.speed/SPEED.run,0,1)
   function hand(mesh,side){
    const f=Math.max(0,side*(p.punch||0))
    const x=Math.min(.30,c.aspect*.19)
    mesh.position.set(-side*x*(1-.8*f),-.24+side*sway+.14*f,.50+.13*f)
    mesh.rotation.set(-.17*f,side*.10,-side*(.16+.30*f))
   }
   hand(right,1);hand(left,-1)
   return
  }
  let strength=0
  for(const event of packet.effects)if(event.slot===p.slot&&event.type===current)strength=Math.max(strength,Math.exp(-10*Math.max(0,packet.time-event.time)))
  const dt=lastTime===undefined?.5:Math.max(0,t-lastTime)
  lastTime=t
  focus+=((p.aim?1:0)-focus)*(1-Math.exp(-dt*20))
  const moving=clamp(p.speed/SPEED.run,0,1),sway=Math.sin(t*10)*moving*(1-.8*focus)
  const cfg=poses[current],fit=clamp(c.aspect/2,.6,1)
  grip.scale.setScalar(cfg.size*fit)
  grip.position.set(
   cfg.x*fit-.133*(1-fit)+.007*sway-.068*focus*fit,
   cfg.y+.089*(1-fit)-.01*sway+.004*Math.sin(3*t)-.035*focus,
   -.518+.021*strength-.04*focus
  )
  grip.rotation.set(cfg.pitch-.032*strength,Math.PI+cfg.yaw*(1-.52*focus),cfg.roll*(1-.67*focus)+.03*sway,'YXZ')
  relic.update(t,strength)
  relic.root.localToWorld(tip.copy(relic.tip))
  tip.y*=Math.tan(c.fov*Math.PI/360)/Math.tan(camera.fov*Math.PI/360)
  tip.x*=Math.tan(c.fov*Math.PI/360)/Math.tan(camera.fov*Math.PI/360)
  return tip.applyQuaternion(c.quaternion).add(c.position)
 }
 function draw(r){
  const auto=r.autoClear
  r.autoClear=false;r.clearDepth();r.render(scene,camera);r.autoClear=auto
 }
 return {pose,draw}
}
