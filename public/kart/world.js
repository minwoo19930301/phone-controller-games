const asset = name => new URL(name, import.meta.url).href
import * as T from 'three'
import {spec} from './garage.mjs'
import {landscape} from './landscapes.js'
import {raceEffects} from './effects.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {HDRLoader} from 'three/addons/loaders/HDRLoader.js'
import {mix,clamp,wrap} from './drive.js'
const V=(...p)=>new T.Vector3(...p)
const Y=V(0,1,0)
const rot=(angle,pitch=0,tilt=0)=>new T.Quaternion().setFromEuler(new T.Euler(pitch,-angle,tilt,'YXZ'))
const loc=(f,x,z=0)=>V(f.x+Math.cos(f.yaw)*x,f.z+z,-f.y+Math.sin(f.yaw)*x)
function canvasTexture(w,h){
 const el=document.createElement('canvas');el.width=w;el.height=h
 const t=new T.CanvasTexture(el);t.colorSpace=T.SRGBColorSpace;return t
}
function contact(w,l,alpha){
 const t=canvasTexture(128,128),c=t.image.getContext('2d'),g=c.createRadialGradient(64,64,3,64,64,64)
 g.addColorStop(0,'black');g.addColorStop(.47,'#000d');g.addColorStop(.78,'#0005');g.addColorStop(1,'#0000')
 c.fillStyle=g;c.fillRect(0,0,128,128)
 const o=new T.Mesh(new T.PlaneGeometry(w,l),new T.MeshBasicMaterial({map:t,transparent:true,opacity:alpha,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-3,toneMapped:false}))
 o.rotation.x=-Math.PI/2;return o
}
function surface(m,tx){
 const n=m.name
 if(n.startsWith('Pine')||n==='Wire'){
  const p=n!=='Wire'
  const t=p?tx.Pine:tx.Wire
  t.anisotropy=2
  const b=new T.MeshBasicMaterial({map:t,color:m.color,alphaTest:p?.26:0,transparent:!p,depthWrite:p,opacity:p?1:.75,side:T.DoubleSide,alphaToCoverage:p})
  b.color.multiplyScalar(p?.76:.18)
  return b
 }
 if(tx[n]){
  m.map=tx[n]
  if(n==='Grass'){
   m.color.setRGB(.54,.97,.55)
   m.onBeforeCompile=s=>{
    s.uniforms.canopy={value:tx.canopy}
    s.vertexShader='varying vec3 lawn;\n'+s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n lawn = position;')
    s.fragmentShader='varying vec3 lawn; uniform sampler2D canopy;\n'+s.fragmentShader.replace('#include <map_fragment>',`
      #include <map_fragment>
      vec2 ground = vec2(lawn.x,-lawn.z);
      float shade = texture2D(canopy, (ground+vec2(512.,900.))/2048.).r;
      float meadow = texture2D(map,ground/174.).r;
      diffuseColor.rgb *= max(.14,shade)*(.62+meadow*2.);
      diffuseColor.rgb *= mix(vec3(1.),vec3(.5,.69,.85),1.-shade);
    `)
   }
  }
  if(n==='Gravel')m.color.setRGB(.87,.78,.68)
  if(n==='Asphalt'){
   m.normalMap=tx.AsphaltNormal;m.normalScale.set(.44,.44)
   m.color.setRGB(3.5,4.08,4.37);m.roughness=.67
   m.onBeforeCompile=s=>{
    s.fragmentShader=s.fragmentShader.replace('#include <map_fragment>',`
      #include <map_fragment>
      float lane=vMapUv.x*5.0;
      float sx=lane+sin(vMapUv.y*.089)*.68+sin(vMapUv.y*.294)*.12;
      float grain=texture2D(map,vMapUv*.342+vec2(.24)).r;
      float mottling=texture2D(map,vec2(vMapUv.x*5.,vMapUv.y*.097)).g;
      float wear=exp(-pow(abs(abs(sx)-.82)*.97,2.));
      float joint=1.-smoothstep(.005,.03,abs(mod(lane+2.,4.7)-2.35));
      float fade=smoothstep(4.,7.,abs(lane));
      diffuseColor.rgb*=.91+clamp((grain-.01)*9.+(mottling-.01)*8.,-.18,.3)-.2*wear-.32*joint+.15*fade;
     `).replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\n roughnessFactor = clamp(.72-.095*wear+mottling*2.2,.4,.86);')
   }
  }
 }
 if(n==='Rubber'||n==='Joint'){
  m.transparent=true;m.depthWrite=false;m.opacity=n==='Joint'?.24:.43
  m.color.setRGB(.018,.02,.024);m.roughness=.74
 }
 if(['Chalk','Kerb','Joint','White','Rubber','Indigo'].includes(n)){
  m.polygonOffset=true;m.polygonOffsetFactor=-1;m.polygonOffsetUnits=-1
 }
 return m
}
export class World{
 constructor(canvas,road){
  this.road=road;this.scene=new T.Scene();this.cam=new T.PerspectiveCamera(52,1,.10,2800)
  this.r=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance',alpha:false})
  this.r.shadowMap.enabled=true;this.r.shadowMap.type=T.PCFSoftShadowMap
  this.r.toneMapping=T.ACESFilmicToneMapping;this.r.toneMappingExposure=1.095
  this.scene.fog=new T.FogExp2(0x8e9fac,.00083)
  this.lights=[];this.speedFov=0
  this.high=true;this.resize()
 }
 resize(){
  this.r.setPixelRatio(Math.min(devicePixelRatio,this.multi?1:this.high?1.55:1,Math.sqrt((this.high?3700000:1350000)/innerWidth/innerHeight)))
  this.r.setSize(innerWidth,innerHeight,false);this.cam.aspect=innerWidth/innerHeight;this.cam.updateProjectionMatrix()
 }
 async load(progress){
  const manager=new T.LoadingManager()
  manager.onProgress=(u,n,l)=>progress(Math.min(.94,n/Math.max(l,14)))
  const glb=new GLTFLoader(manager),tex=new T.TextureLoader(manager),tx={}
  const files=['Asphalt','AsphaltNormal','Concrete','Grass','Gravel','Wire','Pine']
  const [{scene:track},{scene:buildings},{scene:car},sky]=await Promise.all([
   ...['track','venues','car'].map(n=>glb.loadAsync(asset(n+'.glb'))),new HDRLoader(manager).loadAsync(asset('textures/Sky.hdr')),
   ...files.map(async n=>{
    const t=await tex.loadAsync(asset('textures/'+n+(['Wire','Pine'].includes(n)?'.png':'.jpg')))
    t.flipY=false;t.wrapS=t.wrapT=T.RepeatWrapping;t.anisotropy=Math.min(this.r.capabilities.getMaxAnisotropy(),12)
    if(n!=='AsphaltNormal')t.colorSpace=T.SRGBColorSpace;tx[n]=t
   })])
  const shade=await (await fetch(asset('textures/Canopy.bin'))).arrayBuffer()
  tx.canopy=new T.DataTexture(new Uint8Array(shade),2048,2048,T.RedFormat)
  tx.canopy.magFilter=T.LinearFilter;tx.canopy.minFilter=T.LinearMipmapLinearFilter;tx.canopy.generateMipmaps=true;tx.canopy.needsUpdate=true
  sky.mapping=T.EquirectangularReflectionMapping
  const s=this.scene;s.background=sky;s.environment=sky;s.backgroundIntensity=.89;s.environmentIntensity=.68
  s.backgroundRotation.y=1.13;s.environmentRotation.y=1.13
  this.textures=tx
  this.tracks=new Map([['alpine',track]])
  this.stands=[]
  s.add(track,buildings,car)
  const memo=new Map()
  track.traverse(o=>{
   if(!o.isMesh)return
   if(o.name.includes('Meadow')){
    const vertices=o.geometry.attributes.position
    for(let i=0;i<vertices.count;i++){
     const x=vertices.getX(i),z=-vertices.getZ(i)
     const edge=Math.max(0,-425-x,x-1340,-860-z,z-1040)
     if(edge>0)vertices.setY(i,vertices.getY(i)-Math.min(edge*.92,430))
    }
   }
   const old=o.material
   if(!memo.has(old))memo.set(old,surface(old,tx))
   o.material=memo.get(old);const n=old.name
   o.receiveShadow=true;o.castShadow=['Midnight','Concrete','Rail','Post','Papaya'].includes(n)
   if(!['Wire','Pine','PineB','PineC'].includes(n))o.material.shadowSide=T.DoubleSide
  })
  for(const [name,x,z] of [['Pit',33,-14],['Stand',-24,-20],['Gantry',0,34]]){
   const o=buildings.getObjectByName(name)
   o.position.set(x,z*.01,-z);o.rotation.x=.01
   if(name==='Stand'){
    for(let [i,off] of [[-174,-25],[548,-50],[820,-43],[1472,-55],[2020,-80],[3760,-80]]) {
     const copy=o.clone(),f=this.road.at(i)
     copy.getObjectByName('Skybox')?.removeFromParent()
     copy.position.copy(loc(f,off,-.12));copy.quaternion.copy(rot(f.yaw,f.pitch))
     if(i>0){copy.scale.set(.83,.76,.76);copy.position.y-=2}
     buildings.add(copy);this.stands.push(copy)
    }
   }
  }
  buildings.traverse(o=>{
   if(!o.isMesh)return
   o.castShadow=o.receiveShadow=true
   if(o.material.name.startsWith('StartLens'))this.lights[+o.material.name.slice(-1)-1]=o.material
  })
  car.traverse(o=>{if(o.isMesh){o.castShadow=o.receiveShadow=true;o.material.envMapIntensity=1.42}})
  this.car=car
  this.wheels=['WheelFL','WheelFR','WheelRL','WheelRR'].map(n=>car.getObjectByName(n))
  this.steer=car.getObjectByName('Steering')
  this.pillar=car.getObjectByName('Pillar')
  this.driver=car.getObjectByName('Driver')
  // One wide rear camera serves both mirror glasses, with a separate crop on each.
  this.rear=new T.PerspectiveCamera(33,4.5,.45,1050)
  this.rt=new T.WebGLRenderTarget(648,144,{type:T.HalfFloatType})
  this.mirrors=[]
  for(const side of [-1,1]){
   const g=new T.PlaneGeometry(.162,.058),uv=g.attributes.uv
   for(let i=0;i<uv.count;i++)uv.setX(i,(side===-1?1:.57)-uv.getX(i)*.57)
   const o=new T.Mesh(g,new T.MeshBasicMaterial({map:this.rt.texture,color:0xcedee8}))
   o.position.set(side*.529,.801,-.0537);car.add(o);this.mirrors.push(o)
  }
  this.screen=canvasTexture(256,128)
  const dash=new T.Mesh(new T.PlaneGeometry(.113,.056),new T.MeshBasicMaterial({map:this.screen,toneMapped:false}))
  dash.position.set(0,.02,.025);this.steer.add(dash)
  const shadow=contact(3.3,7.6,.85);car.add(shadow);shadow.position.y=.019
  for(const w of this.wheels){
   const t=contact(.82,1.15,.93);t.position.copy(w.position);t.position.y=.016;car.add(t)
  }
  const sun=this.sun=new T.DirectionalLight(0xffe5c6,3.19)
  this.skyLight=new T.HemisphereLight(0xdfeeff,0x937a64,.62)
  s.add(sun,sun.target,this.skyLight)
  sun.castShadow=true;const sh=sun.shadow
  sh.mapSize.set(3072,3072)
  Object.assign(sh.camera,{left:-39,right:39,top:39,bottom:-39,near:1,far:230})
  sh.camera.updateProjectionMatrix();sh.normalBias=.022;sh.bias=-.00016;sh.radius=2
  this.sunVector=V(-62,64,-39)
  this.frame=0;this.rivals=[];this.basePaint=new Map()
  // Paint catches broad reflections of the pit building and grandstand at the grid.
  const probe=new T.WebGLCubeRenderTarget(256,{type:T.HalfFloatType,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter})
  const capture=new T.CubeCamera(.22,600,probe)
  capture.position.set(3.94,.66,11)
  sun.position.copy(this.sunVector);car.visible=false;s.add(capture)
  capture.update(this.r,s);car.visible=true;s.remove(capture)
  this.paint=new Set()
  car.traverse(o=>{
   if(o.isMesh&&['APX_Petrol','APX_Vermilion','APX_Verdigris','APX_Ink','APX_Visor','APX_Titanium'].includes(o.material.name))this.paint.add(o.material)
  })
  for(const m of this.paint)this.basePaint.set(m,m.color.clone())
  this.probe=probe.texture
  this.pitEnv=false
  this.effects=raceEffects(s,{at:d=>this.road.at(d)},loc,rot)
  this.ready=true
 }
 setTrack(id,road){
  if(this.course===id)return
  this.course=id;this.road=road
  if(!this.tracks.has(id)){
   const track=landscape(id,road,this.textures)
   this.tracks.set(id,track)
   this.scene.add(track)
  }
  for(const [name,track] of this.tracks)track.visible=id===name
  for(const obj of this.stands)obj.visible=id==='alpine'
  const night=id==='harbor',ridge=id==='ridge'
  this.scene.fog.color.set(night?0x193056:ridge?0xbbafa1:0x8e9fac)
  this.scene.fog.density=night?.00138:ridge?.00071:.00083
  this.scene.backgroundIntensity=night?.032:ridge?.71:.89
  this.scene.environmentIntensity=night?.36:.68
  this.skyLight.color.set(night?0x8ebdff:0xdfeeff)
  this.sun.color.set(night?0x7babff:ridge?0xffc38b:0xffe5c6)
  this.sunVector.set(-62,ridge?33:64,night?34:-39)
 }
 // Other entrants share geometry. The player's car remains the high detail cockpit rig.
 opponents(racers,own){
  for(const obj of this.rivals)obj.visible=false
  let count=0
  if(!own){for(const [m,c] of this.basePaint)m.color.copy(c);return}
  for(const p of racers){
   if(p===own||p.done)continue
   const delta=(p.d-own.d+6477)%4318-2159
   if(delta>185||delta< -14)continue
   let obj=this.rivals[count++]
   if(!obj){
    obj=this.car.clone()
    obj.userData.paint=[]
    obj.traverse(o=>{
     if(!o.isMesh)return
     if(['APX_Petrol','APX_Verdigris','APX_Vermilion'].includes(o.material.name)){
      o.material=o.material.clone();o.material.envMap=null
      obj.userData.paint.push(o.material)
     }
    })
    this.scene.add(obj);this.rivals.push(obj)
   }
   obj.visible=true
   for(const m of obj.userData.paint)m.color.set(m.name==='APX_Vermilion'?spec(p.kart).accent:p.color).multiplyScalar(.72)
   obj.getObjectByName('Driver').visible=true
   obj.getObjectByName('Pillar').visible=true
   const f=this.road.at(p.d)
   obj.position.copy(loc(f,p.offset,.015));obj.quaternion.copy(rot(f.yaw+p.heading+p.slip,f.pitch))
   for(const n of ['WheelFL','WheelFR','WheelRL','WheelRR'])obj.getObjectByName(n).rotation.x=-p.spin
  }
  for(const [m,c] of this.basePaint){
   if(m.name==='APX_Petrol'||m.name==='APX_Verdigris'){
    if(racers.length>1)m.color.set(own.color).multiplyScalar(.65)
    else m.color.copy(c)
   }
  }
 }
 viewport(rect,count){
  const [x,y,w,h]=rect
  const multi=count>1
  if(multi!==this.multi){this.multi=multi;this.resize()}
  this.r.setScissorTest(multi)
  this.r.setViewport(x,innerHeight-y-h,w,h)
  this.r.setScissor(x,innerHeight-y-h,w,h)
  this.r.shadowMap.enabled=count<=2
  this.cam.aspect=w/h;this.cam.updateProjectionMatrix()
 }
 dash(d){
  const c=this.screen.image.getContext('2d')
  c.fillStyle='#091218';c.fillRect(0,0,256,128);c.fillStyle='#f6f5ee';c.textAlign='center'
  c.font='bold 83px Arial';c.fillText(d.speed<.1?'N':d.gear,128,96)
  c.font='bold 27px monospace';c.fillText(Math.round(d.speed*3.6).toString().padStart(3,'0'),42,71)
  c.fillStyle='#00e4cb';c.font='bold 16px monospace';c.fillText('KM/H',43,90);c.fillText('LAP',208,55)
  c.fillStyle='#fff';c.font='bold 31px monospace';c.fillText(d.done?d.lap-1:d.lap,210,88)
  for(let i=0;i<16;i++){c.fillStyle=i>(d.rpm-3100)*.00148?'#233330':i<7?'#60e953':i<13?'#ff5316':'#59aaff';c.fillRect(8+15*i,5,12,10)}
  this.screen.needsUpdate=true
 }
 draw(d,view,mode,t,dt,lights){
  const {cam,road,car,sun}=this,menu=mode==='menu',cock=view===2&&!menu
  for(const m of this.paint)if(m.name==='APX_Vermilion')m.color.set(spec(d.kart).accent)
  const atPit=this.course==='alpine'&&(menu||d.d<125||d.d>4110)
  if(atPit!==this.pitEnv){
   this.pitEnv=atPit
   for(const m of this.paint){m.envMap=atPit?this.probe:null;m.envMapIntensity=atPit?1.42:1.1;m.needsUpdate=true}
  }
  const f=road.at(d.d),r=d.speed/93,bump=(d.kerb?.042:d.grass?.052:.006)*r*Math.sin(t*89)
  const q=rot(f.yaw+d.heading+d.slip,f.pitch+bump*.065,-d.lateral*.00093)
  car.position.copy(loc(f,d.offset,.006+bump+(d.kerb?.039:0)));car.quaternion.copy(q)
  this.driver.visible=!cock;this.pillar.visible=!cock||!!this.solidHalo
  let angle=clamp(Math.atan(f.k*3.56)*(d.assist?.88:.3)+d.steer*.11-d.slip*.68,-.17,.17)
  this.steer.rotation.z=-angle*7
  for(let i=0;i<4;i++)this.wheels[i].rotation.set(-d.spin,i<2?-angle:0,0,'YXZ')
  if(cock&&(this.multi||this.frame%2===0))this.dash(d)
  this.lights.forEach((m,i)=>{m.emissive.set(i<lights?0xff0900:0x110000);m.emissiveIntensity=i<lights?6:.15})
  const local=(x,y,z)=>V(x,y,z).applyQuaternion(q).add(car.position)
  const wide=cam.aspect>1
  let fov
  if(menu){
   let p=t*.18
   cam.position.copy(local(-5.2-.42*Math.cos(p),1.2+.27*Math.sin(p),-5.47+.67*Math.sin(p)))
   cam.lookAt(local(wide?1.28:.26,wide?.71:-.64,wide?-1.12:.35))
   fov=wide?Math.max(36,63/cam.aspect):Math.max(46,51/cam.aspect)
  }else{
   if(view===0){
    const behind=road.at(d.d-7.7),ahead=road.at(d.d+12+r*5)
    const yaw=f.yaw+.22*wrap(behind.yaw-f.yaw)+d.heading*.54
    const base=car.position.clone().add(V(-Math.sin(yaw)*7.46,2.13-f.pitch*7.46,Math.cos(yaw)*7.46))
    base.y=Math.max(base.y,behind.z+1.55)
    cam.position.copy(base)
    const target=local(0,.68,-4.9);target.lerp(loc(ahead,d.offset*.55,.75),.17)
    cam.lookAt(target);cam.rotateZ(-d.lateral*.00097)
    fov=47+8*r
   }else if(view===1){
    cam.position.copy(local(0,1.47,.79));cam.quaternion.copy(q).multiply(rot(.12*wrap(road.at(d.d+12).yaw-f.yaw),-.14-d.brake*.013))
    fov=62+r*6
   }else{
    cam.position.copy(local(-.04,.915-bump*.2,.466));cam.quaternion.copy(q).multiply(rot(.18*wrap(road.at(d.d+12).yaw-f.yaw),-.057-.017*d.brake))
    fov=65+r*5
   }
   if(cam.aspect<1.2)fov+=12
   d.surgeFov=mix(d.surgeFov||0,d.boost?7:0,1-Math.exp(-dt*6))
   fov+=d.surgeFov
  }
  if(Math.abs(cam.fov-fov)>.012){cam.fov=fov;cam.updateProjectionMatrix()}
  sun.intensity=this.course==='harbor'?1.6:menu?3.7:3.19;sun.target.position.copy(menu?car.position:local(0,0,-12));sun.position.copy(sun.target.position).add(this.sunVector)
  if(menu)sun.position.set(-30,56,-70)
  for(const m of this.mirrors)m.visible=cock&&!this.multi
  if(cock&&!this.multi&&this.frame%(this.high?2:4)===0){
   car.visible=false
   this.rear.position.copy(local(0,.99,1.66))
   this.rear.lookAt(local(0,.94,17))
   this.r.shadowMap.autoUpdate=false;this.r.setRenderTarget(this.rt)
   this.r.render(this.scene,this.rear);this.r.setRenderTarget(null);this.r.shadowMap.autoUpdate=true
   car.visible=true
  }
  this.frame++;this.r.render(this.scene,cam)
 }
}
