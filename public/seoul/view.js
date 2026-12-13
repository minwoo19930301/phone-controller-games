import * as T from 'three'
import {statusTag} from './status-tag.js'
import {makeHoodGirl,loadHoods} from './hoods.js'
import {createBroadcast} from './broadcast.js'
import {init} from './world.js'
import {createFreeCamera} from './free-camera.js'
import {makeCover} from './ruin-layout.mjs'
import {ruins} from './ruins.js'
import {district,dist,clamp} from './drive.mjs'
import {props} from './props.js'
import {smooth} from './render-motion.mjs'
import {viewport} from './viewport.js'
import {loadRelics} from './relics.js'
import {createGrip,createFirstPerson} from './grip.js'
import {createStride} from './stride.js'
import {colors,$} from './shell.js'

// Only a phone gets a character preview. The host camera travels over
// the empty square until the room starts, even for keyboard practice.
const opening={x:21.13,z:88.55,a:3}
const preview=(slot=0,avatar=null)=>({
 players:slot&&avatar!==null?[{...opening,slot,avatar,face:3,speed:0,alive:true}]:[],
 cars:[],time:0,round:-1
})
function runner(w,n,cast){
 const color=colors[n-1]
 const human=makeHoodGirl(n,cast)
 const root=new T.Group(),flag=statusTag(n+'P',color),shade=w.contact(1.4,1.22)
 root.add(human.root,shade,flag);w.scene.add(root)
 const stride=createStride(human),hold=createGrip(human)
 const locator=new T.Mesh(new T.RingGeometry(.51,.58,40),new T.MeshBasicMaterial({color,toneMapped:false,side:T.DoubleSide,transparent:true,opacity:.94}))
 locator.rotation.x=-Math.PI/2;locator.position.y=.046;root.add(locator)
 const guard=new T.Mesh(new T.TorusGeometry(.53,.014,5,48),new T.MeshBasicMaterial({color:0x53ceff}))
 guard.rotation.x=-Math.PI/2;guard.position.y=.16;root.add(guard)
 shade.position.y=.017;shade.material.opacity=.52
 function update(p,dt,t,data,cut){
  const plaza=p.z>114&&p.z<604&&p.x> -29&&p.x<Math.min(11+.027*p.z,59.7-.068*p.z)
  root.position.set(p.x,plaza?.034:.018,p.z)
  human.root.rotation.y=Math.PI-p.a
  const tip=hold(p,dt,t,data,cut)
  stride(p,dt,{cut});human.animateHood(dt,p)
  flag.setHP(p.hp??100)
  guard.visible=p.shield>0&&!p.car
  human.root.visible=shade.visible=!p.car
  return tip
 }
 return {root,human,flag,locator,update}
}
export async function createView(progress){
 const [w,,cast]=await Promise.all([init($('city'),progress),loadRelics(),loadHoods()])
 let lobby=preview()
 const origins=new Map(),hands=createFirstPerson(),feedHands=[]
 const {renderer:r,camera:c,scene}=w
 const world=district(w.plan),objects=props(scene)
 const abandoned=ruins(scene,makeCover(w.plan,world))
 let roaming=false
 const fly=createFreeCamera($('city'),()=>roaming&&$('manual').hidden&&!$('confirm').open&&!$('hud').hidden)
 const mainPose=c.clone()
 const drivers=[],vehicles=[],people=new Map(),cars=new Map()
 const sunLamp=new T.SpotLight(0xffe6c3,0,52,.61,.81,1.44)
 scene.add(sunLamp,sunLamp.target)
 let broadcast,wasLive=false
 const mobile=matchMedia('(pointer:coarse)').matches
 let lastRound,elapsed=0,phase=0,minute=-1,ratio=0,rows=0,active=false
 function changeLight(mode,reflect=true){
  const sun=w.sky.set(mode)
  phase=w.sky.mode;minute=Math.floor(Date.now()/60000)
  sunLamp.intensity=sun.elevation<9?470:0
  $('day').querySelector('span').textContent=sun.label
  $('day').title='고도 '+sun.elevation.toFixed(1)+'°  ·  방위각 '+sun.azimuth.toFixed(1)+'°'
  if(reflect)w.reflect(33,154)
 }
 changeLight(0,false)
 function resize(count=1){
  const dpr=Math.min(mobile?1.3:1.65,devicePixelRatio,Math.sqrt((mobile?910000:count>=5?1570000:2220000)/viewport.width/viewport.height))
  if(ratio!==dpr){ratio=dpr;r.setPixelRatio(dpr)}
  r.setSize(viewport.width,viewport.height,false);rows=count
 }
 function position(p,kind,view,offset,pitch){
  const tiny=c.aspect<1,car=p?.car
  if(kind==='lobby'){
   const delta=Math.sin(elapsed*.21)
   if(lobby.players.length){
    c.fov=37
    c.position.set(21.5+.24*delta,1.38+.035*Math.sin(elapsed*.25),91.29+delta*.07)
    c.lookAt(opening.x,1.22,opening.z)
    c.rotateY(Math.atan(Math.min(.56,c.aspect*.28)*Math.tan(c.fov*Math.PI/360)))
   }else{
    c.fov=tiny?66:39
    c.position.set(21.85+1.3*delta,2.4+.22*Math.sin(elapsed*.19),92.2+.83*delta)
    c.lookAt(0,tiny?13:5,0)
    if(!tiny)c.rotateY(Math.atan(Math.min(.53,c.aspect*.26)*Math.tan(c.fov*Math.PI/360)))
   }
  }else if(kind==='drone'){
   const v=p.zone
   const reach=clamp(v.r+25,66,342)
   const horizontal=c.aspect>1
   const h=horizontal?Math.max(128,reach*1.68/c.aspect):Math.max(176,reach*1.72)
   const z=v.z+42*clamp((v.r-140)/195,0,1)
   c.position.set(v.x-(horizontal?.22:.01)*h,h,z+(horizontal?.002:.17)*h)
   c.lookAt(v.x,0,z);c.fov=70
  }else{
   const close=view===1,wide=view===2
   const yaw=p.a+(car?offset:0),sn=Math.sin(yaw),cs=Math.cos(yaw)
   const angle=pitch-(car?.114:close?.024:wide?.255:.14)
   const orbit=wide?6.65:4.19
   const range=car?(close?2.48:wide?11:7.4):(close?.12:orbit*Math.cos(angle))
   const y=car?(close?1.45:wide?5.8:2.85):(close?1.6:Math.max(.28,1.34-orbit*Math.sin(angle)))
   const shift=car||close?0:.71
   const back=car&&close?-range:range
   const dx=-back*sn+shift*cs,dz=back*cs+shift*sn
   let slide=1
   if(!close){
    for(let f=.11;f<=1;f+=.09){
     const u=p.x+dx*f,v=p.z+dz*f
     if(world.hit(u,v,.1)||cover.some(b=>Math.abs(u-b.x)<b.w*.5+.18&&Math.abs(v-b.z)<b.d*.5+.18&&1.34+(y-1.34)*f<b.h+.34)){
      slide=Math.max(.07,f-.11);break
     }
    }
   }
   c.position.set(p.x+dx*slide,y,p.z+dz*slide)
   const lean=Math.tan(angle)
   c.lookAt(c.position.x+12*sn,c.position.y+12*lean,c.position.z-12*cs)
   c.fov=(close?69:car?56:54)+(tiny?13:0)+(car?Math.min(11,Math.abs(p.speed)*.34):0)
  }
  c.updateProjectionMatrix()
 }
 let cover=[]
 function setMap(data){cover=data.cover;objects.setMap(data)}
 function draw(packet,cells,mode,dt,view,pan,tilt,heading){
  origins.clear()
  const data=packet||lobby,cut=lastRound!==data.round
  const multiple=cells.length>1,live=mode==='broadcast'&&!!packet
  if(roaming!==(mode==='free')){
   roaming=mode==='free'
   if(roaming)fly.enter(mainPose)
   else fly.leave()
  }
  if(roaming){c.aspect=viewport.width/viewport.height;fly.update(c,dt)}
  if(wasLive&&!live)broadcast.clear()
  wasLive=live
  if(!packet&&active){objects.hide();cover=[]}
  active=!!packet
  if(phase===3&&minute!==Math.floor(Date.now()/60000))changeLight(3)
  elapsed+=dt;lastRound=data.round
  const views=live?data.players.length+1:cells.length
  if(rows!==views)resize(views)
  for(const obj of drivers)if(obj)obj.root.visible=false
  for(const obj of vehicles)if(obj)obj.car.visible=false
  const focus=live?data.players.filter(p=>p.alive):data.players.filter(p=>cells.some(cell=>cell.slot===p.slot))
  const near=(p,d)=>!active||live||roaming||mode==='drone'||focus.some(q=>dist(q,p)<d)
  for(const raw of data.players){
   const id=raw.slot
   const a=drivers[id]??=runner(w,id,cast)
   const p=smooth(people.get(id),raw,dt,cut,data.time)
   if((mode==='solo'||live&&data.keyboard)&&id===cells[0]?.slot&&!p.car&&Number.isFinite(heading))p.a=heading
   people.set(id,p)
   if(p.alive&&near(p,142)){
    const tip=a.update(p,dt,elapsed,data,cut)
    if(tip)origins.set(id,tip)
   }
  }
  for(const raw of data.cars){
   const i=raw.id,v=vehicles[i]??=w.makeCar(i),p=smooth(cars.get(i),raw,dt,cut,data.time)
   cars.set(i,p);v.update(p,dt)
  }
  w.plaza(elapsed);abandoned.update(elapsed,w.sky.sun.intensity)
  const first=packet?people.get(cells[0]?.slot)||data.players[0]:lobby.players[0]||opening
  if(live)broadcast??=createBroadcast(r)
  const studio=live?broadcast.prepare(data,people,c,dt,elapsed):null
  const point=roaming?c.position:studio||first
  w.sky.follow(point.x,point.z)
  r.shadowMap.autoUpdate=false;r.shadowMap.needsUpdate=mode!=='drone'
  r.setScissorTest(false);r.setViewport(0,0,viewport.width,viewport.height);r.clear()
  r.setScissorTest(multiple)
  let updated=false
  function paint({x,y,width,height,slot},entry){
   const high=live&&!entry,overhead=mode==='drone'
   const eye=roaming?c.position:high?studio:packet?people.get(slot)||first:first
   const pov=entry?1:multiple||high||roaming?0:view
   if(!high&&!roaming){
    c.aspect=width/height
    position(overhead?data:eye,mode,pov,entry?(eye.pan||0):pan,entry?(eye.pitch||0):tilt)
   }
   // Remember the main lens before the small first-person feeds reuse it.
   if(!entry&&(!multiple||slot===cells[0].slot))mainPose.copy(c,false)
   const held=packet&&!overhead&&pov===1&&eye.alive&&!eye.car&&eye.gear
   const grip=held&&(entry?(feedHands[slot]??=createFirstPerson()):hands)
   if(held){
    const tip=grip.pose(eye,packet,elapsed,c)
    if(!entry)origins.set(slot,tip)
   }
   if(packet&&!updated){objects.update(packet,elapsed,origins);updated=true}
   if(!entry){
    r.setScissor(x,viewport.height-y-height,width,height);r.setViewport(x,viewport.height-y-height,width,height)
   }
   for(const [model,range] of w.landmarks)model.visible=high||overhead||roaming||dist(eye,model.position)<(entry||multiple?Math.min(220,range):range)
   for(const a of data.players){
    const p=people.get(a.slot),d=dist(eye,p),obj=drivers[a.slot]
    const own=a.slot===slot&&!overhead&&!high&&!roaming&&active
    const featured=high&&studio.visible.has(a.slot)
    obj.root.scale.setScalar(featured?studio.scales.get(a.slot):1)
    obj.locator.visible=featured&&!p.car
    obj.root.visible=p.alive&&(high||overhead||roaming||d<(multiple||entry?65:140))&&!(own&&pov===1&&!p.car)
    const range=c.position.distanceTo(obj.root.position)
    obj.flag.visible=active&&!own&&!featured&&!entry&&(overhead||roaming||d<(high?36:86))
    const size=clamp(range*(mobile?.176:.113),1.07,overhead?42:54)
    obj.flag.scale.set(size,size*.361,1)
    obj.flag.position.set(0,overhead?14:2.09+size*.24,0)
   }
   for(const a of data.cars){
    const {car,tag}=vehicles[a.id]
    car.visible=(high||overhead||roaming||dist(eye,a)<(multiple||entry?76:164))&&!(pov===1&&eye.car===a.id)
    car.scale.setScalar(high&&studio.visible.has(a.driver)?studio.scales.get(a.driver):1)
    const range=c.position.distanceTo(car.position)
    tag.visible=!entry&&!high&&!overhead&&!a.driver&&a.hp>0&&range<(a.hp<100?38:22)
    const size=clamp(range*(mobile?.158:.1),1,3.6)
    tag.scale.set(size,size*.361,1)
    tag.position.y=1.53+size*.26
   }
   objects.follow(eye.x,eye.z,elapsed,overhead||high&&studio.distance>90)
   sunLamp.visible=!roaming&&!high&&!overhead
   if(sunLamp.intensity&&sunLamp.visible){
    sunLamp.position.set(eye.x+2.4*Math.sin(eye.a),eye.car?.81:1.65,eye.z-2.4*Math.cos(eye.a))
    sunLamp.target.position.set(eye.x+14*Math.sin(eye.a),0,eye.z-14*Math.cos(eye.a))
   }
   const haze=scene.fog.density
   if(overhead||high||roaming&&c.position.y>105)scene.fog.density=.00031
   abandoned.follow(c,high&&studio.distance>70||overhead||roaming&&c.position.y>76,!!entry)
   r.render(scene,c)
   if(held)grip.draw(r)
   scene.fog.density=haze
  }
  for(const cell of cells)paint(cell)
  if(live){
   for(const p of data.players)drivers[p.slot].root.scale.setScalar(1)
   for(const a of data.cars)vehicles[a.id].car.scale.setScalar(1)
   broadcast.composite(paint)
  }
 }
 return {draw,setMap,resize,preview:(slot,avatar)=>{lobby=preview(slot,avatar)},light:()=>changeLight(phase+1),plan:w.plan}
}
