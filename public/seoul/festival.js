// Shared world-space event effects. No animation state depends on which
// viewport was rendered last. The room owns event timing and field placement.
import * as T from 'three'
import {trafficModels} from './traffic.js'
import {groundY,TUNNEL,buildingAt} from './levels.mjs'
import {busAt} from './bus-route.mjs'

import {mobile,lean} from './quality.mjs'
const {sin,cos,PI}=Math
const TAU=2*PI,clamp=T.MathUtils.clamp
const clock=(s,id)=>s?.event?.id===id
const unit=new T.Object3D()
const dark=0x27324b,mint=0x6cfff1,amber=0xffb94c,snow=0xd9fdff

function effects(scene){
 const pools=[]
 const tint=new T.Color()
 function instances(name,g,n,lit=true,opacity=1){
  const args={transparent:opacity<1,opacity,depthWrite:opacity===1}
  const m=lit?new T.MeshBasicMaterial({...args,toneMapped:false}):new T.MeshStandardMaterial({...args,roughness:.66})
  const mesh=new T.InstancedMesh(g,m,n)
  mesh.name=name
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  mesh.visible=false;mesh.frustumCulled=false
  scene.add(mesh);pools.push(mesh)
  return (color,x,y,z,w,h,d,rx=0,ry=0,rz=0)=>{
   if(mesh.count>=n)return
   unit.position.set(x,y,z);unit.scale.set(w,h,d);unit.rotation.set(rx,ry,rz,'YXZ')
   unit.updateMatrix()
   mesh.setMatrixAt(mesh.count,unit.matrix)
   mesh.setColorAt(mesh.count++,tint.set(color))
  }
 }
 const box=instances('현장 구조물',new T.BoxGeometry(),340,false)
 const line=instances('안내등',new T.BoxGeometry(),512)
 const disk=instances('착지 지점',new T.CylinderGeometry(1,1,1,16),170,false)
 const mist=instances('얼음·에너지',new T.CylinderGeometry(1,1,1,18),230,true,.42)
 const ring=instances('파동',new T.TorusGeometry(1,.041,mobile?3:4,mobile?16:26),168)
 const star=instances('빛 입자',new T.OctahedronGeometry(),290)
 const bulb=instances('경광등',new T.SphereGeometry(1,8,5),140)
 const halo=(c,x,y,z,r)=>ring(c,x,y,z,r,r,r,PI/2)
 function field(f,t){
  const {x,z,r=1,type,id}=f,y=(f.y||0)+.058
  if(type==='ice'){
   const h=(typeof id==='number'?id:0)*.43
   mist(0x8be4ff,x,y,z,r,.052,r,0,h)
   for(let i=-1;i<=1;i++){
    const a=h+i*PI/3
    line(snow,x,y+.032,z,r*.85,.018,.047,0,a)
   }
  }else if(type==='wall'){
   const {w,d,h}=f,wide=w>d,len=Math.max(w,d)
   const panel=(fn,col,u,v,width,height,depth)=>fn(col,x+(wide?u:0),y+v,z+(wide?0:u),width,height,depth,0,wide?0:PI/2)
   panel(box,0x222936,0,h/2,len,h-.03,Math.min(w,d)*.91)
   const n=Math.ceil(len/1.3)
   for(let i=0;i<n;i++){
    const u=len*((i+.5)/n-.5)
    panel(box,i%2?0xb45d2e:0xbe693e,u,h*.52,len/n-.043,h*.78,Math.min(w,d))
    panel(line,amber,u,h*.87,len/n-.101,.051,Math.min(w,d)+.022)
    panel(line,0xffe8bb,u,h*.24,len/n-.16,.123,Math.min(w,d)+.022)
   }
  }else if(type==='portal'){
   const c=f.pair&&id>f.pair?0xffb951:0xa485ff
   halo(c,x,y+.045,z,r)
   mist(c,x,y+1.12,z,r*.72,2.18,r*.72)
   for(let j=0;j<2;j++){
    const a=t*.93+j*PI/2
    ring(j?c:snow,x,y+1.3,z,r*.83,1.27,r,0,a)
    star(snow,x+.82*r*sin(a),y+1.3+sin(t*2+j)*.6,z+.82*r*cos(a),.058,.21,.058)
   }
  }else if(type==='recall'||type==='pad'){
   const pad=type==='pad',c=pad?0xffbb52:mint
   disk(dark,x,y+.085,z,r,.17,r)
   halo(c,x,y+.18,z,r*.94)
   halo(snow,x,y+.19,z,r*.66)
   for(let j=0;j<6;j++){
    const a=j*PI/3+t*.7
    line(c,x+r*.8*sin(a),y+.18,z+r*.8*cos(a),.072,.044,r*.23,0,a)
   }
   const u=(t*1.65)%1
   if(pad){
    for(let side of [-1,1])for(let i=0;i<2;i++){
     line(c,x+side*.19,y+.32+i*.24+u*.32,z,.5,.092,.12,0,0,-side*.58)
    }
   }else{
    star(c,x,y+.99+sin(t*3)*.12,z,.254,.47,.254)
    halo(c,x,y+.22+u,z,r*(1-u*.61))
   }
  }else if(type==='log'){
   const a=f.a??.3
   disk(0x683b24,x,y+.38,z,.37,1.72,.37,PI/2,a)
   for(const side of [-1,1]){
    disk(0xc59564,x+side*sin(a)*.87,y+.38,z+side*cos(a)*.87,.314,.025,.314,PI/2,a)
    ring(amber,x+side*sin(a)*.59,y+.38,z+side*cos(a)*.59,.372,.372,.372,0,a)
   }
  }
 }
 function update(s,t){
  for(const m of pools)m.count=0
  for(const f of s?.fields||[])field(f,t)
  if(clock(s,'blessing')){
   const {x=11.97,z=552.93,r=18}=s.event
   halo(0xffed7c,x,.19,z,r)
   halo(0x64ff9f,x,.16,z,r*.96)
   for(let i=0;i<30;i++){
    const a=i*TAU/30+t*.07,h=.4+(i*.63+t*.73)%2.87
    const u=x+sin(a)*r*.93,v=z+cos(a)*r*.93
    line(0x85ffb5,u,h,v,.54,.128,.127,0,a)
    line(0xfff6b0,u,h,v,.128,.54,.127,0,a)
   }
  }
  if(clock(s,'blackout')){
   for(let i=0;i<26;i++)for(const side of [-1,1]){
    const z=52+i*23,x=26+.027*z+side*13.8
    const hot=sin(t*5+side+i)>.16,c=hot?0xff4526:0x933826
    line(c,x,.27,z,.136,.538,.136)
    bulb(c,x,.625,z,.235,.235,.235)
    mist(c,x,.063,z,hot?1.8:.78,.041,hot?1.8:.78)
   }
  }
  for(const m of pools){
   m.visible=m.count>0
   if(!m.visible)continue
   for(const attr of [m.instanceMatrix,m.instanceColor]){
    attr.clearUpdateRanges()
    attr.addUpdateRange(0,m.count*attr.itemSize);attr.needsUpdate=true
   }
  }
 }
 return update
}

function rainCurtain(){
 let seed=77391
 const rand=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296)
 const trails=[]
 for(let i=0;i<(lean?340:mobile?640:1100);i++){
  const x=rand()*36-18,y=rand()*24,z=rand()*36-18
  trails.push(x,y,z,x+.048,y-.52,z-.026)
 }
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(trails,3))
 const m=new T.ShaderMaterial({uniforms:{time:{value:0}},transparent:true,depthWrite:false,
  vertexShader:`
  uniform float time;
  varying float alpha;
  void main(){
   vec3 v=position;
   float tip=mod(float(gl_VertexID),2.);
   v.y=mod(v.y+.52*tip-time*16.,24.)-.52*tip-12.;
   v.x-=v.y*.037;
   alpha=.49*(1.-smoothstep(7.,18.,length(v)))*(1.-tip*.72);
   gl_Position=projectionMatrix*modelViewMatrix*vec4(v,1.);
  }`,fragmentShader:`
   varying float alpha;
   void main(){gl_FragColor=vec4(.66,.83,1.,alpha);}`
 })
 return new T.LineSegments(g,m)
}

function floodWater(){
 const u={time:{value:0},rise:{value:0}}
 // Surface water follows the sloping roadway up to the warning depth.
 const t=TUNNEL,mid=(t.z1+t.z2)/2
 const length=t.z3-t.z0-2*(t.z1-t.z0)*1.5/t.depth
 const plane=new T.PlaneGeometry(t.w,length,14,128)
 const pos=plane.attributes.position
 for(let i=0;i<pos.count;i++)pos.setZ(i,groundY(t.x,mid-pos.getY(i)))
 const mesh=new T.Mesh(plane,
  new T.ShaderMaterial({uniforms:u,transparent:true,opacity:.87,side:T.DoubleSide,depthWrite:false,
   vertexShader:`
    uniform float time,rise; varying vec2 wave;
    void main(){
     wave=position.xy;
     float lift=sin(wave.y*2.+time*4.5+sin(wave.x*3.5))*.071+sin(wave.x*3.8+time*2.)*.043;
     gl_Position=projectionMatrix*modelViewMatrix*vec4(position.xy,position.z+rise+lift,1.);
    }`,fragmentShader:`
    varying vec2 wave;uniform float time;
    void main(){
     float a=sin(wave.y*3.2+time*6.+sin(wave.x*4.6+time)*1.32);
     float b=cos(wave.x*4.3+sin(wave.y*5.-time*4.));
     float foam=smoothstep(.49,1.,a*b)+smoothstep(3.9,4.85,abs(wave.x))*.48;
     gl_FragColor=vec4(mix(vec3(.026,.24,.31),vec3(.71,.92,.97),foam),.84);
     #include <colorspace_fragment>
    }`}))
 mesh.position.set(t.x,0,mid)
 mesh.rotation.x=-PI/2
 return mesh
}

export function festival(scene,renderer,sky,city){
 const fields=effects(scene),rain=rainCurtain(),water=floodWater()
 const moon=new T.Mesh(new T.SphereGeometry(12,24,16),new T.ShaderMaterial({
  vertexShader:`
   varying vec3 face;
   void main(){
    face=normalMatrix*normal;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
   }`,
  fragmentShader:`
   varying vec3 face;
   void main(){
    vec3 n=normalize(face);
    float maria=sin(n.x*8.+sin(n.y*11.))+cos(n.y*7.+n.x*11.)*.76+sin(n.z*21.+n.x*25.)*.35;
    float glow=.7+.36*smoothstep(-1.,1.,dot(n,normalize(vec3(-.5,.4,.8))));
    gl_FragColor=vec4(mix(vec3(.64,.75,.87),vec3(1.,.96,.85),smoothstep(-.9,.1,maria))*glow,1.);
   }`
 }))
 const bus=new T.Group(),flare=new T.MeshBasicMaterial({color:0xff321b,toneMapped:false})
 bus.name='401 광화문'
 for(const side of [-1,1]){
  const beacon=new T.Mesh(new T.CylinderGeometry(.166,.187,.22,10),flare)
  beacon.position.set(side*.93,3.26,-4.25);bus.add(beacon)
 }
 // A round may never draw a bus. Use its five-second warning to build
 // the model away from the first room render on a phone.
 let loaded=false
 function loadBus(){
  if(loaded)return
  loaded=true
  trafficModels().then(models=>bus.add(models.bus))
 }
 if(!mobile)loadBus()
 for(const m of [moon,rain,water,bus]){m.visible=false;scene.add(m)}
 const hemi=scene.children.find(o=>o.isHemisphereLight)
 const dome=scene.children.find(o=>o.material?.uniforms?.horizon)?.material.uniforms
 const fog=scene.fog
 let mode=null,active,raining=false,lunar=false
 function light(id){
  if(active===id&&mode===sky.mode)return
  if(active)sky.set(sky.mode)
  active=id;mode=sky.mode
  if(!id)return
  const black=id==='blackout',night=black||id==='moon',mist=id==='smog'
  sky.sun.intensity=night?.037:.48
  hemi.intensity=black?.32:night?.76:1.1
  hemi.color.set(night?0x88a4f2:0xb6d6df)
  fog.color.set(black?0x091023:night?0x243465:mist?0xb69f86:0x6d8393)
  fog.density=black?.034:mist?.055:night?.006:.013
  dome.horizon.value.copy(fog.color)
  dome.day.value=night?0:.16
  scene.environmentIntensity=night?.11:.28
  renderer.toneMappingExposure=black?.77:night?1.16:.93
  city.night.value=black?.05:night?1:0
  for(const m of city.glass)m.emissiveIntensity=black?.003:night?.92:.01
 }
 let previous,seen
 function update(s,t){
  const e=s?.event
  fields(s,t)
  light(['blackout','rain','smog','moon'].includes(e?.id)?e.id:null)
  raining=e?.id==='rain';lunar=e?.id==='moon'
  rain.visible=raining;moon.visible=lunar;water.visible=e?.id==='flood'
  rain.material.uniforms.time.value=water.material.uniforms.time.value=t
  if(water.visible)water.material.uniforms.rise.value=.17+1.17*T.MathUtils.smoothstep(s.time-e.at,0,6)
  bus.visible=e?.id==='bus'
  if(mobile&&(bus.visible||s?.upcoming?.id==='bus'))loadBus()
  if(bus.visible){
   if(s.time!==previous){seen=t;previous=s.time}
   const age=clamp(s.time-e.at+Math.min(.1,t-seen),0,20)
   const p=busAt(age),a=busAt(age-.15),b=busAt(age+.15)
   bus.position.set(p.x,p.y+.04,p.z)
   bus.rotation.set(Math.atan((b.y-a.y)/9.45),-p.a,0,'YXZ')
   flare.color.set(sin(t*9)>.1?0xff5126:0x7f1307)
  }
 }
 function follow(camera){
  const p=camera.position
  if(raining){
   rain.visible=p.y>-.38&&!(p.y<4&&buildingAt(p.x,p.z))
   rain.position.copy(p)
  }
  if(lunar){
   moon.position.copy(p).add(unit.position.set(-39,68,-178))
  }
 }
 return {update,follow}
}
