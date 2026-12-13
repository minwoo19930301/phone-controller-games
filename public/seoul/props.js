import * as T from 'three'
import {gear} from './shell.js'

const vec=(x,y,z)=>new T.Vector3(x,y,z)
const unit=new T.Object3D()
const matrix=(x,y,z,w,h,d,a=0)=>{
 unit.position.set(x,y,z);unit.scale.set(w,h,d);unit.rotation.set(0,a,0);unit.updateMatrix();return unit.matrix
}
export function glyph(type,color){
 const c=document.createElement('canvas');c.width=c.height=160
 const g=c.getContext('2d')
 g.translate(80,80)
 g.fillStyle='#061718';g.beginPath();g.arc(0,0,72,0,Math.PI*2);g.fill()
 g.lineWidth=6;g.strokeStyle=color;g.stroke()
 g.lineCap=g.lineJoin='round';g.lineWidth=2;g.scale(4.3,4.3);g.translate(-12,-12)
 g.stroke(new Path2D(gear[type][2]))
 const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace
 return map
}
function cases(scene){
 const box=new T.BoxGeometry()
 const dark=new T.MeshStandardMaterial({metalness:.6,roughness:.41})
 const wall=new T.MeshStandardMaterial({roughness:.75,metalness:.22})
 const lit=new T.MeshBasicMaterial({toneMapped:false})
 const batches=new Map()
 function batch(m,n){
  const mesh=new T.InstancedMesh(box,m,n)
  mesh.frustumCulled=false
  mesh.castShadow=m===wall;mesh.receiveShadow=m!==lit
  batches.set(m,mesh);scene.add(mesh)
 }
 batch(wall,140);batch(dark,900);batch(lit,500)
 function boxAt(m,col,...args){
  const mesh=batches.get(m)
  if(mesh.count>=mesh.instanceMatrix.count)return
  mesh.setColorAt(mesh.count,new T.Color(col));mesh.setMatrixAt(mesh.count++,matrix(...args))
 }
 return (cover,loot)=>{
  for(const mesh of batches.values())mesh.count=0
  for(const [i,{x,z,w,d,h}] of cover.entries()){
   const tint=[0x6d7977,0x925039,0x64798b,0x526a65][i%4]
   boxAt(wall,tint,x,h/2,z,w-.04,h,d-.04)
   for(const s of [-1,1]){
    for(const t of [-1,1])boxAt(dark,0x2c3437,x+s*(w/2-.06),h/2,z+t*(d/2-.06),.17,h,.17)
    boxAt(dark,0x272c2d,x,s===1?h-.1:.17,z,w,.19,d)
    boxAt(dark,0x222a2a,x,h*.58,z+s*d*.5,w-.1,.116,.05)
    for(const side of [-1,1]){
     boxAt(lit,0xffc950,x+w*.33*side,h*.58,z+s*(d*.5+.03),.33,.071,.015)
     boxAt(dark,0x3a4343,x+w*.34*side,h*.33,z+s*d*.5,.12,.39,.05)
    }
   }
  }
  for(const {x,z,type} of loot){
   const color=gear[type][1]
   boxAt(wall,type==='heal'?0xbbe1ce:0x27343e,x,.233,z,.78,.38,.56)
   boxAt(dark,0x17272d,x,.39,z,.81,.11,.59)
   boxAt(lit,color,x,.33,z,.83,.059,.60)
   for(const side of [-1,1])boxAt(dark,0x141a20,x+side*.26,.24,z,.07,.44,.59)
   boxAt(lit,color,x,.454,z,.32,.029,.09)
   if(type==='heal')boxAt(lit,color,x,.454,z,.09,.029,.32)
  }
  for(const mesh of batches.values()){
   mesh.instanceMatrix.needsUpdate=true
   if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true
  }
 }
}
export function props(scene){
 const load=cases(scene),drops=new Map()
 const icons={}
 for(const type of Object.keys(gear)){
  icons[type]=new T.SpriteMaterial({map:glyph(type,gear[type][1]),transparent:true,depthWrite:false,toneMapped:false})
 }
 const edge=new T.Mesh(new T.CylinderGeometry(1,1,1,136,1,true),new T.ShaderMaterial({
  transparent:true,depthWrite:false,side:T.DoubleSide,
  vertexShader:'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:`varying vec2 v;void main(){
   float p=1.-smoothstep(0.,.013,v.y);
   float q=1.-smoothstep(.01,.032,abs(fract(v.y*22.)-.5));
   gl_FragColor=vec4(.19,.77,1.,(1.-v.y)*(.16+q*.21)+.57*p);
  }`
 }))
 edge.visible=false;scene.add(edge)
 // Short-lived glowing trail instances for the four arcade abilities.
 const tube=new T.InstancedMesh(new T.CylinderGeometry(1,1,1,6),new T.MeshBasicMaterial({transparent:true,opacity:.88,depthWrite:false,toneMapped:false}),192)
 const burst=new T.InstancedMesh(new T.IcosahedronGeometry(1,0),tube.material,512)
 const wave=new T.InstancedMesh(new T.TorusGeometry(1,.018,5,44).rotateX(Math.PI/2),tube.material,64)
 const fx=[tube,burst,wave]
 for(const m of fx){m.count=0;m.frustumCulled=false;scene.add(m)}
 function mark(o,color,matrix){
  if(o.count>=o.instanceMatrix.count)return
  o.setMatrixAt(o.count,matrix)
  o.setColorAt(o.count++,new T.Color(color))
 }
 const up=vec(0,1,0)
 function update(packet){
  const {zone,time}=packet
  edge.visible=zone.r<350;edge.scale.set(zone.r,35,zone.r);edge.position.set(zone.x,17.5,zone.z)
  for(const mesh of fx)mesh.count=0
  for(const e of packet.effects){
   const {x,z,tx,tz,type}=e,t=Math.max(0,Math.min(1,(time-e.time)*2.5))
   const col=gear[type]?.[1]||'#e8fe7d',s=(1-t)*.058
   const tagged=gear[type]&&type!=='heal'&&type!=='shield'
   if(tagged){
    const from=vec(x,1.26,z),to=vec(tx,1.12,tz)
    const v=to.clone().sub(from),length=v.length()
    if(length>0){
     unit.position.lerpVectors(from,to,.5);unit.scale.set(s*.63,length,s*.63)
     unit.quaternion.setFromUnitVectors(up,v.normalize());unit.updateMatrix()
     mark(tube,col,unit.matrix)
    }
   }
   const count=type==='spark'?20:9
   for(let j=0;j<count;j++){
    const a=j*2.4+e.id,u=(j/count+t*1.4)%1
    const start=type==='spark'?u:1
    const width=type==='spark'?u*.65:.74*t
    const d=type==='spark'?(.045+.22*u)*(1-t):s*2
    mark(burst,j%4?col:0xffffff,matrix(x+(tx-x)*start+Math.cos(a)*width,1.15+Math.sin(a*3)*width+t*.8,z+(tz-z)*start+Math.sin(a)*width,d,d,d))
   }
   if(type==='frost'||!tagged||type==='pulse'){
    const r=.54+t*(type==='frost'?12:1.7)
    mark(wave,col,matrix(x,.2+t*.45,z,r,3,r))
   }
  }
  for(const m of fx)if(m.count){m.instanceMatrix.needsUpdate=true;m.instanceColor.needsUpdate=true}
 }
 function setMap(data){
  load(data.cover,data.loot)
  const left=new Set(data.loot.map(i=>i.id))
  for(const [id,m] of drops)if(!left.has(id)){scene.remove(m);drops.delete(id)}
  for(const {id,x,z,type} of data.loot){
   let m=drops.get(id)
   if(!m){m=new T.Sprite(icons[type]);scene.add(m);drops.set(id,m)}
   m.material=icons[type];m.position.set(x,1.17,z)
  }
 }
 function follow(x,z,t,overview=false){
  for(const [id,m] of drops){
   const d=Math.hypot(x-m.position.x,z-m.position.z)
   m.visible=d<72&&!overview
   m.scale.setScalar(Math.max(.54,.031*d))
   m.position.y=1.12+Math.sin(t*2+id)*.074
  }
 }
 function hide(){
  setMap({cover:[],loot:[]});edge.visible=false
  for(const m of fx)m.count=0
 }
 return {setMap,update,follow,hide}
}
