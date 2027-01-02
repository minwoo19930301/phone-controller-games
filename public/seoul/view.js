import * as T from 'three'
import {GEAR,MAX_HP} from './arena.mjs'
import {tint} from './hud.js'
import {statusTag} from './status-tag.js'
import {createPlayerMarks} from './player-marks.mjs'
import {sceneProgress,paint} from './loading.mjs'
import {makeHoodGirl,loadHoods,hoodNames} from './hoods.js'
import {createBroadcast} from './broadcast.js'
import {init} from './world.js'
import {createFreeCamera} from './free-camera.js'
import {makeCover} from './ruin-layout.mjs'
import {ruins} from './ruins.js'
import {district,dist,clamp,vehicleSpec} from './drive.mjs'
import {makeVehicle,riderPose} from './vehicles.js'
import {hitWall,ceilingY,floorY} from './levels.mjs'
import {footHeading,viewYaw} from '/play/seoul/motion.mjs'
import {props} from './props.js'
import {createPowerVisuals} from './power-visuals.js'
import {animalMotion,echoCast,hasForm,heightOf,lensSwarm} from './animal-motion.js'
import {SKILLS,canSpot} from './powers.mjs'
import {smooth} from './render-motion.mjs'
import {mobile,phone,budget,resolution} from './quality.mjs'
import {viewport} from './viewport.js'
import {loadRelics} from './relics.js'
import {createGrip,createFirstPerson} from './grip.js'
import {createStride} from './stride.js'
import {colors,$} from './shell.js'
import {lobbyStage,opening} from './lineup.js'
import {seatCode,seatName,shortName} from './names.mjs'

function runner(w,n,cast,decoy=false,source=null){
 const color=colors[n-1]
 const human=makeHoodGirl(n,cast)
 const root=new T.Group(),flag=decoy?null:statusTag(shortName(n,4),color,MAX_HP),shade=w.contact(1.4,1.22)
 const body=new T.Group(),motion=animalMotion(body,human,cast)
 body.add(human.root,shade);root.add(body);if(flag)root.add(flag);w.scene.add(root)
 const stride=createStride(human),hold=createGrip(human)
 const locator=decoy?null:new T.Mesh(new T.RingGeometry(.51,.58,40),new T.MeshBasicMaterial({color,toneMapped:false,side:T.DoubleSide,transparent:true,opacity:.94}))
 if(locator){locator.rotation.x=-Math.PI/2;locator.position.y=.046;root.add(locator)}
 const guard=decoy?null:new T.Mesh(new T.TorusGeometry(.53,.014,5,48),new T.MeshBasicMaterial({color:0x53ceff}))
 if(guard){guard.rotation.x=-Math.PI/2;guard.position.y=.16;body.add(guard)}
 shade.position.y=.017
 let mounted=null,previouslyHidden=false
 function update(p,dt,t,data,cut,vehicle){
  const plaza=p.z>114&&p.z<604&&p.x> -29&&p.x<Math.min(11+.027*p.z,59.7-.068*p.z)
  const ride=vehicle&&(vehicle.kind==='bike'||vehicle.kind==='buggy')?vehicle:null
  root.position.set(p.x,(p.y??0)+(plaza?.034:.018),p.z)
  if(ride)root.rotation.copy(ride.car.rotation)
  else root.rotation.set(0,0,0)
  const facing=p.aim?p.a:(p.face??p.a)
  const pose=motion.begin(p,t,facing,cut)
  if(ride)human.root.rotation.y=Math.PI
  const hidden=!!((p.car&&!ride)||hasForm(p))
  cut||=previouslyHidden
  const tip=hold(p.car||hidden||pose.action?{...p,gear:null}:p,dt,t,data,cut)
  if(!hidden){
   if(ride){
    if(ride!==mounted||cut)human.pose('idle',human.time,{instant:true,samplePose:riderPose(ride.kind)})
    human.update(Math.min(dt,.1))
   }else if(pose.action)human.update(Math.min(dt,.1))
   else stride(p,dt,{cut:cut||!!mounted||pose.reset,facing})
   human.animateHood(dt,pose.action||p.punch?{...p,speed:Math.max(p.speed||0,1.6)}:p)
  }
  previouslyHidden=hidden;mounted=ride
  if(!decoy){
   const hue=tint(p)
   const label=p.bot||seatName(n)===n+'P'?seatCode(p):p.team?p.team+' '+shortName(n,3):shortName(n,4)
   flag.setHP(p.hp??MAX_HP,label,hue)
   locator.material.color.set(hue)
   guard.visible=p.shield>0&&!p.car&&!p.disguise
  }
  shade.visible=!p.car&&!p.air&&!p.jumping
  human.root.visible=!p.car||!!ride
  motion.dress(p,t,data,facing)
  return tip
 }
 function dispose(){
  motion.release()
  root.removeFromParent()
  hold({gear:null},0,0,{},true)
  human.detachHood();human.dispose()
  if(decoy||source){
   // Copies own their bone palettes, while geometry and textures are shared.
   const palettes=new Set()
   for(const a of cast)if(a)a.model.traverse(m=>{if(m.skeleton)palettes.add(m.skeleton)})
   for(const palette of palettes)palette.dispose()
  }
  shade.geometry.dispose() // Contact material and map belong to the world.
  for(const obj of [flag,locator,guard])if(obj){
   if(!obj.isSprite)obj.geometry.dispose()
   obj.material.map?.dispose()
   obj.material.dispose()
  }
 }
 return {slot:n,root,human,flag,locator,source,update,release:motion.release,dispose}
}
export async function createView(progress,initialAvatar){
 const tasks=sceneProgress(mobile?1:hoodNames.length,progress)
 const [w,cast]=await Promise.all([
  init($('city'),tasks.map),loadHoods(tasks.avatar,initialAvatar),loadRelics().then(tasks.props)
 ])
 tasks.stage(.3)
 await paint()
 const stage=lobbyStage(),lobby=stage.scene
 const playerMarks=createPlayerMarks($('hud'),heightOf)
 // Only complete originals are admitted to the private carousel. Keep
 // animating the previous choice while its replacement is being decoded.
 function preview(slot,index){
  const previous=lobby.players[0]
  if(previous&&(previous.slot!==slot||!cast[previous.avatar]))stage.preview(slot,null)
  cast.request?.([index],lobby.players[0]?.avatar)
  if(!cast[index])return false
  stage.preview(slot,index)
  return true
 }
 const origins=new Map(),hands=createFirstPerson(),feedHands=Object.create(null)
 const {renderer:r,camera:c,scene}=w
 const world=district(w.plan),objects=props(scene)
 tasks.stage(.6)
 await paint()
 const abandoned=ruins(scene,makeCover(w.plan,world))
 tasks.stage(1)
 let roaming=false
 const fly=createFreeCamera($('city'),()=>roaming&&$('manual').hidden&&!$('confirm').open&&!$('hud').hidden)
 const mainPose=c.clone()
 // Request pointer lock during the initiating click or keystroke, before RAF.
 function setFreeLook(on){
  if(roaming===on){if(on)fly.resume();return}
  roaming=on
  if(on)fly.enter(mainPose)
  else fly.leave()
 }
 const anchor=new T.Vector3()
 // Use depth along the viewing axis. A tag beside the lens may be several
 // metres from it yet project across the entire screen after a dismount.
 function fitTag(tag,origin,base,size,width,height){
  if(!tag.visible)return
  anchor.copy(origin)
  anchor.y+=base
  anchor.applyMatrix4(c.matrixWorldInverse)
  const depth=-anchor.z
  if(depth<.85){tag.visible=false;return}
  const projection=c.projectionMatrix.elements
  const limit=Math.min(width*.18,height*.22,144)
  size=Math.min(size,limit*2*depth/(height*projection[5]))
  tag.position.y=base+size*.26
  tag.scale.set(size,size*.361,1)
  anchor.y+=size*.26
  anchor.applyMatrix4(c.projectionMatrix)
  const halfWidth=size*projection[0]/(2*depth)
  const halfHeight=size*.361*projection[5]/(2*depth)
  if(Math.abs(anchor.x)+halfWidth>.985||Math.abs(anchor.y)+halfHeight>.96)tag.visible=false
 }
 const collapsed=new Set(),echoes=new Map()
 const drivers=[],vehicles=[],people=new Map(),cars=new Map()
 let lampPower=0
 const sunLamp=new T.SpotLight(0xffe6c3,0,52,.61,.81,1.44)
 scene.add(sunLamp,sunLamp.target)
 let broadcast,feedMode='',lastShadow=-1
 const swarm=lensSwarm(scene)
 const powers=createPowerVisuals(scene,drivers,mobile),shadowCasters=[]
 let lastRound,elapsed=0,phase=0,minute=-1,rows=0,active=false
 function changeLight(mode,reflect=true){
  const sun=w.sky.set(mode)
  phase=w.sky.mode;minute=Math.floor(Date.now()/60000)
  lampPower=sun.elevation<9?470:0
  $('day').querySelector('span').textContent=sun.label
  $('day').title='고도 '+sun.elevation.toFixed(1)+'°  ·  방위각 '+sun.azimuth.toFixed(1)+'°'
  if(reflect)w.reflect(33,154)
 }
 changeLight(0,false)
 // Feed render targets use linear output, unlike the main canvas. Prepare
 // both shader variants before confirming the host is ready so the first
 // broadcast frame doesn't block the room heartbeat on a cold GPU cache.
 if(!mobile&&r.extensions.has('KHR_parallel_shader_compile')){
  await r.compileAsync(scene,c)
  const probe=new T.WebGLRenderTarget(1,1)
  try{
   r.setRenderTarget(probe)
   await r.compileAsync(scene,c)
  }finally{
   r.setRenderTarget(null)
   probe.dispose()
  }
 }
 let quality=budget.level
 function resize(count=1){
  quality=budget.level
  const {width,height}=viewport
  const dpr=resolution(width,height,devicePixelRatio,quality,count)
  if(r.getPixelRatio()!==dpr||r.domElement.width!==Math.floor(width*dpr)||r.domElement.height!==Math.floor(height*dpr)){
   r.setDrawingBufferSize(width,height,dpr)
  }
  rows=count
 }
 function position(p,kind,view,offset,pitch,aiming){
  const tiny=c.aspect<1,car=p?.car
  if(kind==='lobby')return stage.frame(c,elapsed)
  if(kind==='drone'){
   const reach=342
   const horizontal=c.aspect>1
   const h=horizontal?Math.max(128,reach*1.68/c.aspect):Math.max(176,reach*1.72)
   const z=338
   c.position.set(4-(horizontal?.22:.01)*h,h,z+(horizontal?.002:.17)*h)
   c.lookAt(4,0,z);c.fov=70
  }else{
   const close=view===1,wide=view===2
   const yaw=viewYaw(p,undefined,offset),sn=Math.sin(yaw),cs=Math.cos(yaw)
   const base=p.y??0,spec=vehicleSpec(vehicles[car])
   const height=car?spec.height:0
   const stature=car?1:p.size||1
   const neck=(p.neck||0)*stature
   // Ease into a raised chase shot. The same collision ray keeps the
   // higher lens underneath intact roofs and behind the current room wall.
   const skill=SKILLS[p.avatar]
   // Rise with the head, then ease the lens backwards to keep the horizon
   // and the extended neck visible together. Low ceilings limit p.neck.
   const lift=!car&&!close&&skill?.id==='giraffe'&&p.skillLeft>0?
    (Number.isFinite(p.neck)?clamp(p.neck/4.6,0,1):T.MathUtils.smoothstep(Math.min(p.skillLeft,skill.duration-p.skillLeft),0,.42)):0
   // A gentle lateral rise reveals the shoulders on a run. Each runner
   // keeps its own damping history, even in a split-screen broadcast.
   const runner=drivers[p.slot]
   let chase=0
   if(runner&&!close&&!wide&&!car&&!aiming){
    if(!runner.chase||elapsed-runner.chase.at>.4||runner.chase.round!==lastRound)
     runner.chase={at:elapsed,amount:0,landing:0,round:lastRound}
    const lens=runner.chase,dt=Math.min(.1,elapsed-lens.at)
    // Jump height is already interpolated with the avatar. Hold the
    // shoulder offset until the first stride has blended in on landing.
    if(p.air==='jump')lens.landing=elapsed+.24
    if(elapsed>=lens.landing){
     const forward=runner.human.params?.runLean||0
     lens.amount+=(forward-lens.amount)*(1-Math.exp(-dt*8))
    }
    lens.at=elapsed
    chase=lens.amount
   }
   const angle=clamp(pitch-(car?.114:aiming?0:close?.024:wide?.255:.14)-lift*.13,-1.28,1.28)
   const orbit=((wide?6.65:mobile?3.54:4.02)+lift*6.45)*Math.max(.51,stature)*(p.disguise==='car'?1.64:p.disguise==='tree'?1.7:p.carry?1.62:1)
   const pivot=car?height*.77:((mobile&&!wide?1.01:1.34)+.085*chase)*stature+neck*.94+(p.disguise==='tree'?1.56:p.carry?(mobile?.82:.58):0)
   const range=car?(close?.19:wide?11:5.15+spec.length):(close?.12:orbit*Math.cos(angle))
   const y=car?(close?clamp(height*.79,1.4,1.85):wide?5.8:height+1.47):(close?(aiming?1.38:1.6)*stature+neck:Math.max(.28,pivot-orbit*Math.sin(angle)))
   const shift=car||close?0:((mobile?.94:.71)+1.48*lift+.39*chase)*stature
   const back=car&&close?-range:range
   const dx=-back*sn+shift*cs,dz=back*cs+shift*sn
   let slide=1
   if(!close){
    const steps=Math.max(5,Math.ceil(Math.hypot(dx,dz)/.29))
    for(let i=1;i<=steps;i++){
     const f=i/steps
     const u=p.x+dx*f,v=p.z+dz*f
     const h=Math.min(base+pivot+(y-pivot)*f,ceilingY(u,v,base,collapsed)-.26)
     if((hitWall(u,v,h,.15,collapsed)??world.hit(u,v,.15))||cover.some(b=>b.heldBy!==p.slot&&Math.abs(u-b.x)<b.w*.5+.18&&Math.abs(v-b.z)<b.d*.5+.18&&h>(b.y??0)-.15&&h<(b.y??0)+b.h+.34)){
      slide=Math.max(.035,(i-1)/steps);break
     }
    }
   }
   const cx=p.x+dx*slide,cz=p.z+dz*slide
   const cy=base+pivot+(y-pivot)*slide
   c.position.set(cx,Math.min(cy,ceilingY(cx,cz,base,collapsed)-.26),cz)
   const lean=Math.tan(angle)
   c.lookAt(c.position.x+12*sn,c.position.y+12*lean,c.position.z-12*cs)
   const zoom=aiming&&GEAR[p.gear]?.zoom
   c.fov=(aiming?40:close?69:car?56:mobile?51:54)+(tiny?13:0)+6*lift+(p.carry?5:0)+(car?Math.min(11,Math.abs(p.speed)*.34):0)
   if(zoom)c.fov=2*Math.atan(Math.tan((mobile?51:54)*Math.PI/360)/zoom)*180/Math.PI
  }
  c.updateProjectionMatrix()
 }
 let cover=[],movedCover
 function setMap(data){
  cover=data.cover.slice();movedCover=null
  abandoned.sync(cover);objects.setMap(data)
 }
 function draw(packet,cells,mode,dt,view,pan,tilt,heading,localAim=false){
  origins.clear()
  const data=packet||lobby,cut=lastRound!==data.round
  w.levels.collapse(packet)
  collapsed.clear()
  for(const item of data.collapsed||[])collapsed.add(item.id)
  const multiple=cells.length>1,live=mode==='broadcast'&&!!packet
  if(roaming!==(mode==='free'))setFreeLook(mode==='free')
  if(roaming){c.aspect=viewport.width/viewport.height;fly.update(c,dt)}
  const grid=mode==='grid'&&cells.length>2,feeds=grid||live?mode:''
  if(feedMode&&(feeds!==feedMode||cut))broadcast.clear()
  feedMode=feeds
  if(!packet&&active){objects.hide();cover=[]}
  active=!!packet
  if(phase===3&&minute!==Math.floor(Date.now()/60000))changeLight(3)
  elapsed+=dt;lastRound=data.round
  w.festival?.update(packet,elapsed)
  if(packet?.movedCover&&packet.movedCover!==movedCover){
   movedCover=packet.movedCover
   for(const b of movedCover)cover[b.index]=b
   if(movedCover.length)abandoned.sync(cover)
  }
  const views=live?data.players.length+1:cells.length
  if(rows!==views||budget.level!==quality)resize(views)
  for(const obj of drivers)if(obj){obj.release();obj.root.visible=false}
  for(const obj of vehicles)if(obj)obj.car.visible=false
  if(cut&&mobile){
   for(let i=1;i<vehicles.length;i++)if(vehicles[i]&&!data.cars.some(v=>v.id===i)){
    scene.remove(vehicles[i].car);vehicles[i]=null;cars.delete(i)
   }
  }
  const focus=live?data.players.filter(p=>p.alive):data.players.filter(p=>cells.some(cell=>cell.slot===p.slot))
  const near=(p,d)=>!active||live||roaming||mode==='drone'||focus.some(q=>dist(q,p)<d)
  for(const raw of data.cars){
   const i=raw.id,kind=raw.taxi?'sedan':raw.kind
   if(vehicles[i]&&vehicles[i].kind!==kind){
    scene.remove(vehicles[i].car);vehicles[i]=null;cars.delete(i)
   }
   const v=vehicles[i]??=makeVehicle(w,i,kind)
   const p=smooth(cars.get(i),raw,dt,cut,data.time)
   p.y=raw.heldBy?raw.y:floorY(p.x,p.z,raw.y??0)
   cars.set(i,p);v.update(p,dt)
  }
  if(cast.request){
   // Lead walking and vehicle movement beyond the 140 m draw distance.
   // Prioritize this phone, then the closest approaching players. Discard
   // previous-round slots before deciding which skins still need residency.
   if(cut){
    for(const a of drivers)if(a&&!data.players.some(p=>p.slot===a.slot)){
     a.dispose();drivers[a.slot]=null;people.delete(a.slot)
    }
   }
   // The phone carousel manages its own demand, including the retained
   // original. The visible pose alone would cancel the pending request.
   if(packet||!phone){
    const wanted=[]
    for(const a of [data.players,data.decoys||[]])for(const p of a){
     if(p.alive===false||!near(p,182))continue
     const distance=focus.reduce((n,q)=>Math.min(n,dist(q,p)),Infinity)
     wanted.push({index:p.avatar??p.slot-1,distance})
    }
    cast.request(wanted.sort((a,b)=>a.distance-b.distance).map(a=>a.index))
   }
  }
  // A shared character still needs independent animation, blink, neck and
  // hand bones. The first visible seat uses the original, all others share
  // its textures and immutable vertex data, each with its own pose palette.
  const occupiedSkins=new Set()
  for(const raw of data.players){
   const id=raw.slot
   const p=smooth(people.get(id),raw,dt,cut,data.time,mode==='solo'&&id===cells[0]?.slot)
   if(p.car&&cars.has(p.car)){
    // A seat has one transform. The avatar, wheels and camera must not each
    // interpolate their own previous walking/parking coordinates.
    const car=cars.get(p.car)
    p.x=car.x;p.y=car.y;p.z=car.z;p.a=p.face=car.a
   }else if((mode==='solo'||live&&data.keyboard)&&id===cells[0]?.slot&&Number.isFinite(heading)){
    p.face=footHeading(raw,heading);p.a=heading
   }
   people.set(id,p)
   // Stand-ins are for live opponents only, never for the lobby lineup.
   if(!packet&&!cast[p.avatar])continue
   if(p.alive&&near(p,142)){
    const index=p.avatar??id-1
    const source=occupiedSkins.has(index)?cast[index]||null:null
    occupiedSkins.add(index)
    if(drivers[id]&&drivers[id].source!==source){
     drivers[id].dispose()
     drivers[id]=null
    }
    if(!drivers[id]){
     if(source){
      const copy=[]
      copy[index]=echoCast(source)
      drivers[id]=runner(w,id,copy,false,source)
     }else drivers[id]=runner(w,id,cast)
    }
    const a=drivers[id]
    const tip=a.update(p,dt,elapsed,data,cut,vehicles[p.car])
    if(tip)origins.set(id,tip)
   }
  }
  // Pool the three extra rigged runners per avatar. Every decoy receives its
  // own motion samples, but the texture atlas and vertex buffers stay shared.
  for(const echo of echoes.values())echo.actor.root.visible=false
  const copyCounts=new Map(),runners=[]
  for(const raw of data.decoys||[]){
   if(!near(raw,142))continue
   const owner=people.get(raw.slot),index=raw.avatar??owner?.avatar
   if(!owner)continue
   const n=copyCounts.get(raw.slot)||0,key=raw.slot*4+n
   if(n>=3)continue
   copyCounts.set(raw.slot,n+1)
   let echo=echoes.get(key)
   if(!echo||echo.source!==cast[index]){
    echo?.actor.dispose()
    const copy=[]
    if(cast[index])copy[index]=echoCast(cast[index])
    const actor=runner(w,raw.slot,copy,true)
    echo={actor,source:cast[index],model:copy[index]?.model??actor.human.skin}
    echoes.set(key,echo)
   }
   const fresh=cut||echo.id!==raw.id
   const p=smooth(echo.p,{...raw,alive:true,hp:owner.hp,face:raw.a,avatar:index,gear:owner.gear},dt,fresh,data.time)
   echo.actor.update(p,dt,elapsed,data,fresh)
   echo.id=raw.id;echo.p=p;runners.push(echo)
  }
  for(const [key,echo] of echoes)if(!runners.includes(echo)){
   echo.actor.dispose();echoes.delete(key)
  }
  powers.frame(packet,people,elapsed,cut,runners)
  w.plaza(elapsed);abandoned.update(elapsed,w.sky.sun.intensity)
  const first=packet?people.get(cells[0]?.slot)||data.players[0]:lobby.players[0]||opening
  if(feeds)broadcast??=createBroadcast(r)
  const studio=live?broadcast.prepare(data,people,c,dt,elapsed):null
  const point=roaming?c.position:studio||first
  w.sky.follow(point.x,point.z)
  r.shadowMap.autoUpdate=false
  r.shadowMap.needsUpdate=r.shadowMap.enabled&&mode!=='drone'&&(!feeds||cut||elapsed-lastShadow>=1/15)
  if(r.shadowMap.needsUpdate)lastShadow=elapsed
  r.setScissorTest(false);r.setViewport(0,0,viewport.width,viewport.height);r.clear()
  r.setScissorTest(multiple&&!grid)
  let updated=false
  function paint({x,y,width,height,slot},entry){
   const high=live&&!entry,overhead=mode==='drone'
   const eye=roaming?c.position:high?studio:packet?people.get(slot)||first:first
   const aiming=!!(packet&&!high&&!roaming&&!overhead&&!eye.car&&eye.gear&&eye.alive&&
    (mode==='solo'?localAim:eye.aim))
   const viewer=packet&&!high&&!roaming&&!overhead?eye:null
   const raised=viewer?.skillLeft>0&&SKILLS[viewer.avatar]?.id==='giraffe'
   const pov=entry||aiming?1:multiple||high||roaming||raised?0:view
   if(!high&&!roaming){
    c.aspect=width/height
    const local=mode==='solo'||entry&&data.keyboard&&slot===1
    position(overhead?data:eye,mode,pov,local?pan:eye.pan||0,local?tilt:eye.pitch||0,aiming)
    if(!packet)stage.label(c,people)
   }
   c.updateMatrixWorld()
   w.levels?.update(c,eye)
   // Remember the main lens before the small first-person feeds reuse it.
   if(!entry&&(!multiple||slot===cells[0].slot))mainPose.copy(c,false)
   const scoped=aiming&&!!GEAR[eye.gear]?.zoom
   const held=packet&&!overhead&&pov===1&&eye.alive&&!eye.car&&(eye.gear||eye.punch||!entry)&&!scoped&&!hasForm(eye)&&!eye.carry&&!eye.rope
   // Each feed is drawn to its own texture immediately. Reuse the same
   // gloves for matching equipment and aim poses across all fifty seats.
   const grip=held&&(entry?(feedHands[eye.gear+':'+!!eye.aim]??=createFirstPerson()):hands)
   if(held){
    const tip=grip.pose(eye,packet,elapsed,c)
    if(!entry&&tip)origins.set(slot,tip)
   }
   if(packet&&!updated){objects.update(packet,elapsed,origins);updated=true}
   if(!entry&&!grid){
    r.setScissor(x,viewport.height-y-height,width,height);r.setViewport(x,viewport.height-y-height,width,height)
   }
   for(const [model,range] of w.landmarks)model.visible=high||overhead||roaming||dist(eye,model.position)<(mobile?Math.min(320,range):entry||multiple?Math.min(220,range):range)
   const visible=powers.prepare(viewer,c,pov===1,high?studio:null)
   if(!entry)playerMarks(mode==='solo'&&!multiple&&packet?{
    viewer,packet,people,cars,visible,camera:c,width,height,aiming,scoped,world,cover,collapsed
   }:null)
   // Use this viewport's projected height, not a global distance setting.
   // Keep the lobby, focused owner and zoom views at full character detail.
   const projection=active&&!aiming?height*.86*c.projectionMatrix.elements[5]:Infinity
   for(const a of data.players){
    const p=people.get(a.slot),d=dist(eye,p),obj=drivers[a.slot]
    if(!obj||!packet&&!cast[p.avatar])continue
    const own=a.slot===slot&&!overhead&&!high&&!roaming&&active
    const featured=high&&studio.visible.has(a.slot)
    obj.root.scale.setScalar(featured?studio.scales.get(a.slot):1)
    obj.locator.visible=featured&&!p.car&&!p.disguise
    obj.root.visible=(!active||visible.has(a.slot))&&p.alive&&(high||overhead||roaming||d<(!scoped&&(multiple||entry)?65:140))&&!(own&&pov===1)
    // A split-screen frame shares its first sun shadow map. Do not bake
    // somebody's silhouette into another feed when they cannot be seen.
    if(obj.root.visible&&(live||multiple)&&r.shadowMap.needsUpdate&&
       (p.cloaked||packet?.smokes?.length&&data.players.some(q=>!canSpot(q,p,packet.smokes)))){
     obj.root.traverseVisible(m=>{if(m.castShadow){m.castShadow=false;shadowCasters.push(m)}})
    }
    const range=c.position.distanceTo(obj.root.position)
    if(obj.root.visible)obj.human.detail(own?Infinity:projection*(p.size||1)*obj.root.scale.y/range)
    obj.flag.visible=active&&!p.disguise&&!p.cloaked&&!copyCounts.has(p.slot)&&mode!=='solo'&&!own&&!featured&&!entry&&!scoped&&(overhead||roaming||d<(high?36:86))
    const size=clamp(range*(mobile?.176:.113),1.07,overhead?42:54)
    fitTag(obj.flag,obj.root.position,overhead?14:heightOf(p)+.18,size,width,height)
   }
   for(const {actor,p} of runners){
    actor.root.visible=canSpot(viewer,p,data.smokes)&&(high||overhead||roaming||dist(eye,p)<(entry||multiple?65:140))
    actor.root.scale.setScalar(high?studio.scales.get(p.slot)||1:1)
    if(actor.root.visible)actor.human.detail(projection*actor.root.scale.y/c.position.distanceTo(actor.root.position))
   }
   for(const a of data.cars){
    const {car,tag}=vehicles[a.id]
    car.visible=(high||overhead||roaming||dist(eye,a)<(!scoped&&(multiple||entry)?76:164))&&!(pov===1&&eye.car===a.id)
    car.scale.setScalar(high&&studio.visible.has(a.driver)?studio.scales.get(a.driver):1)
    const range=c.position.distanceTo(car.position)
    tag.visible=!entry&&!high&&!overhead&&!a.driver&&!a.heldBy&&a.hp>0&&range<(a.hp<100?38:22)
    const size=clamp(range*(mobile?.158:.1),1,3.6)
    fitTag(tag,car.position,vehicleSpec(a).height,size,width,height)
   }
   objects.follow(eye.x,eye.z,elapsed,scoped||overhead||high&&studio.distance>90)
   // Changing the number of lights invalidates every lit shader between
   // the overhead view and the individual cameras. Keep a fixed light set.
   sunLamp.intensity=roaming||high||overhead?0:lampPower
   if(sunLamp.intensity){
    sunLamp.position.set(eye.x+2.4*Math.sin(eye.a),(eye.y??0)+(eye.car?.81:1.65),eye.z-2.4*Math.cos(eye.a))
    sunLamp.target.position.set(eye.x+14*Math.sin(eye.a),eye.y??0,eye.z-14*Math.cos(eye.a))
   }
   const haze=scene.fog.density
   if(overhead||high||roaming&&c.position.y>105)scene.fog.density=.00031
   abandoned.follow(c,high&&studio.distance>70||overhead||roaming&&c.position.y>76,!!entry,scoped)
   swarm(c,pov===1&&viewer?.mods?.bees>0,elapsed)
   w.festival?.follow(c)
   r.render(scene,c)
   if(held)grip.draw(r)
   scene.fog.density=haze
   for(const m of shadowCasters)m.castShadow=true
   shadowCasters.length=0
   powers.restore()
  }
  if(grid)broadcast.composite(paint,budget.safe,cells)
  else for(const cell of cells)paint(cell)
  if(live){
   for(const p of data.players)drivers[p.slot]?.root.scale.setScalar(1)
   for(const a of data.cars)vehicles[a.id].car.scale.setScalar(1)
   broadcast.composite(paint,budget.safe)
  }
 }
 function restoreGraphics(){
  broadcast?.clear()
  r.shadowMap.enabled=false
  resize(rows||1)
 }
 return {draw,setMap,setFreeLook,restoreGraphics,resize,preview,lineup:stage.lineup,light:()=>changeLight(phase+1),plan:w.plan}
}
