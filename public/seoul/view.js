import * as T from 'three'
import {makeHuman} from '/common/cast.js'
import {init} from './world.js'
import {cityLife} from './life.js'
import {district,dist,clamp} from './drive.mjs'
import {props} from './props.js'
import {smooth} from './render-motion.mjs'
import {viewport} from './viewport.js'
import {loadRelics} from './relics.js'
import {createGrip,createFirstPerson} from './grip.js'
import {createStride} from './stride.js'
import {colors,$} from './shell.js'

const lobby={
 players:[[21.13,88.55,3.0],[19.8,87.45,2.94],[21.97,87.12,3.47]].map(([x,z,a],i)=>({slot:i+1,x,z,a,face:a,speed:0,alive:true})),
 cars:[{id:1,x:18.3,z:86.4,speed:0,a:1.02}],
 time:0,round:-1
}
function badge(n,color){
 const c=document.createElement('canvas');c.width=176;c.height=88
 const g=c.getContext('2d')
 g.fillStyle='#0d1718ed';g.beginPath();g.roundRect(0,0,176,78,11);g.fill()
 g.fillStyle=color;g.fillRect(2,4,11,70)
 g.font='900 56px sans-serif';g.textAlign='center';g.fillText(n+'P',88,60)
 const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace
 return new T.Sprite(new T.SpriteMaterial({map,fog:false,depthWrite:false,toneMapped:false}))
}
function runner(w,n){
 const color=colors[n-1]
 const tops=['#bc3f2d','#196499','#e2a02d','#189276','#80509d','#b34079','#217d85','#ca5022','#7b9437','#d2dcdf']
 const human=makeHuman({tier:n===1&&!matchMedia('(pointer:coarse)').matches?'hero':'mid',seed:59+n,kit:'trail',
  outfit:{top:{type:n%3===0?'jersey':'hoodie',color:tops[n-1]},bottom:{type:'trousers',color:['#182230','#242732','#3d4547'][n%3]},shoes:'sneakers',accent:color},pose:'idle'})
 human.root.traverse(m=>{if(m.isMesh)m.castShadow=true})
 const root=new T.Group(),flag=badge(n,color),shade=w.contact(1.4,1.22)
 root.add(human.root,shade,flag);w.scene.add(root)
 const stride=createStride(human),hold=createGrip(human)
 const guard=new T.Mesh(new T.TorusGeometry(.53,.014,5,48),new T.MeshBasicMaterial({color:0x53ceff}))
 guard.rotation.x=-Math.PI/2;guard.position.y=.16;root.add(guard)
 shade.position.y=.017;shade.material.opacity=.52
 function update(p,dt,t,data,cut){
  const plaza=p.z>114&&p.z<604&&p.x> -29&&p.x<Math.min(11+.027*p.z,59.7-.068*p.z)
  root.position.set(p.x,plaza?.034:.018,p.z)
  human.root.rotation.y=Math.PI-p.a
  const tip=hold(p,dt,t,data,cut)
  stride(p,dt,{cut})
  guard.visible=p.shield>0&&!p.car
  human.root.visible=shade.visible=!p.car
  return tip
 }
 return {root,human,flag,update}
}
export async function createView(progress){
 const [w]=await Promise.all([init($('city'),progress),loadRelics()])
 const origins=new Map(),hands=createFirstPerson()
 const {renderer:r,camera:c,scene}=w
 const life=await cityLife(scene),world=district(w.plan),objects=props(scene)
 const drivers=[],vehicles=[],people=new Map(),cars=new Map()
 const sunLamp=new T.SpotLight(0xffe6c3,0,52,.61,.81,1.44)
 scene.add(sunLamp,sunLamp.target)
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
   c.fov=tiny?71:43
   c.position.set(22.53+.37*delta,1.18+.095*Math.sin(elapsed*.25),92.45+delta*.19)
   c.lookAt(tiny?19.7:16.1,tiny?2.92:1.24,80)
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
     if(world.hit(u,v,.1)||cover.some(b=>Math.abs(u-b.x)<b.w*.5+.12&&Math.abs(v-b.z)<b.d*.5+.12&&y<b.h+.6)){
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
  const multiple=cells.length>1
  if(!packet&&active){objects.hide();cover=[]}
  active=!!packet
  if(phase===3&&minute!==Math.floor(Date.now()/60000))changeLight(3)
  elapsed+=dt;lastRound=data.round
  if(rows!==cells.length)resize(cells.length)
  for(const obj of drivers)if(obj)obj.root.visible=false
  for(const obj of vehicles)if(obj)obj.car.visible=false
  const focus=data.players.filter(p=>cells.some(cell=>cell.slot===p.slot))
  const near=(p,d)=>!active||mode==='drone'||focus.some(q=>dist(q,p)<d)
  for(const raw of data.players){
   const id=raw.slot
   const a=drivers[id]??=runner(w,id)
   const p=smooth(people.get(id),raw,dt,cut,data.time)
   if(mode==='solo'&&id===cells[0]?.slot&&!p.car&&Number.isFinite(heading))p.a=heading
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
  w.plaza(elapsed);life(dt,elapsed,focus.length?focus:lobby.players)
  const first=people.get(cells[0]?.slot)||lobby.players[0]
  w.sky.follow(first.x,first.z)
  r.shadowMap.autoUpdate=false;r.shadowMap.needsUpdate=mode!=='drone'
  r.setScissorTest(false);r.setViewport(0,0,viewport.width,viewport.height);r.clear()
  r.setScissorTest(multiple)
  let updated=false
  for(const {x,y,width,height,slot} of cells){
   const eye=people.get(slot)||first,overhead=mode==='drone'
   c.aspect=width/height
   position(overhead?data:eye,mode,multiple?0:view,pan,tilt)
   const held=packet&&!multiple&&!overhead&&view===1&&eye.alive&&!eye.car&&eye.gear
   if(held)origins.set(slot,hands.pose(eye,packet,elapsed,c))
   if(packet&&!updated){objects.update(packet,elapsed,origins);updated=true}
   r.setScissor(x,viewport.height-y-height,width,height);r.setViewport(x,viewport.height-y-height,width,height)
   for(const [model,range] of w.landmarks)model.visible=overhead||dist(eye,model.position)<(multiple?Math.min(198,range):range)
   for(const a of data.players){
    const p=people.get(a.slot),d=dist(eye,p),obj=drivers[a.slot]
    const own=a.slot===slot&&!overhead&&active
    obj.root.visible=p.alive&&(overhead||d<(multiple?65:140))&&!(own&&view===1&&!multiple&&!p.car)
    obj.flag.visible=active&&!own&&(overhead||d<86)
    const size=overhead?clamp(c.position.y*.083,4,34):Math.max(.87,d*.045)
    obj.flag.scale.set(size,size/2,1);obj.flag.position.set(0,overhead?14:2.15+size*.15,0)
   }
   for(const a of data.cars)vehicles[a.id].car.visible=overhead||dist(eye,a)<(multiple?76:164)
   objects.follow(eye.x,eye.z,elapsed,overhead)
   if(sunLamp.intensity){
    sunLamp.position.set(eye.x+2.4*Math.sin(eye.a),eye.car?.81:1.65,eye.z-2.4*Math.cos(eye.a))
    sunLamp.target.position.set(eye.x+14*Math.sin(eye.a),0,eye.z-14*Math.cos(eye.a))
   }
   const haze=scene.fog.density
   if(overhead)scene.fog.density=.00031
   r.render(scene,c)
   if(held)hands.draw(r)
   scene.fog.density=haze
  }
 }
 return {draw,setMap,resize,light:()=>changeLight(phase+1),plan:w.plan}
}
