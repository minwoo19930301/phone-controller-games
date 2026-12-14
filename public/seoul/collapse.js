// A single Blender Bullet bake is shared by all five sites. A moving shell
// costs one skinned draw. After settling it becomes a single static mesh.
import * as T from 'three'
import {BUILDINGS} from './levels.mjs'
import {weatherMask} from './weathering.js'
import {mobile,lean} from './quality.mjs'

const settle=4,fade=5.4
const ramp=(a,b,t)=>T.MathUtils.smoothstep(t,a,b)
const random=seed=>()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)

function masonry(){
 const m=new T.MeshStandardMaterial({vertexColors:true,roughness:.95})
 m.onBeforeCompile=shader=>{
  shader.uniforms.aggregate=weatherMask()
  shader.vertexShader='attribute float finish; varying float skinFinish; varying vec2 rubbleUV;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
   #include <begin_vertex>
   rubbleUV=uv; skinFinish=finish;
  `)
  shader.fragmentShader='varying float skinFinish; varying vec2 rubbleUV; uniform sampler2D aggregate;\n'+shader.fragmentShader
   .replace('#include <roughnessmap_fragment>',`
    #include <roughnessmap_fragment>
    if(skinFinish>0.)roughnessFactor=skinFinish==2.?.32:.59;
   `)
   .replace('#include <color_fragment>',`
    #include <color_fragment>
    vec4 grain=texture2D(aggregate,rubbleUV*.18);
    vec4 chips=texture2D(aggregate,rubbleUV*.68);
    diffuseColor.rgb *= .45+.62*grain.b+.34*chips.a+.16*chips.b-.43*grain.r;
   `)
 }
 return m
}

function decode(buffer){
 const head=new DataView(buffer)
 const count=head.getUint16(4,true),frames=head.getUint16(6,true),n=head.getUint32(8,true)
 const peak=head.getFloat32(12,true)
 if(head.getUint32(0)!==0x42524331||16+n*12+count*frames*14!==buffer.byteLength)throw Error('Unexpected collapse bake')
 const geo=new T.BufferGeometry(),positions=new Float32Array(n*3),uv=new Float32Array(n*2)
 const fitting=new Uint8Array(n),colors=new Float32Array(n*3),ids=new Uint16Array(n*4),weights=new Uint8Array(n*4)
 const c=new T.Color()
 for(let i=0;i<n;i++){
  const at=16+i*12,bone=head.getUint16(at+6,true)
  const x=head.getInt16(at,true)/1024,y=head.getInt16(at+2,true)/1024,z=head.getInt16(at+4,true)/1024
  positions.set([x,y,z],i*3)
  uv.set([x+y*.68+bone*.43,z+y*.87],i*2)
  c.setHex(head.getUint32(at+8)>>>8).toArray(colors,i*3)
  ids[i*4]=bone;weights[i*4]=255;fitting[i]=head.getUint8(at+11)
 }
 geo.setAttribute('position',new T.BufferAttribute(positions,3))
 geo.setAttribute('color',new T.BufferAttribute(colors,3))
 geo.setAttribute('uv',new T.BufferAttribute(uv,2))
 geo.setAttribute('finish',new T.BufferAttribute(fitting,1))
 geo.setAttribute('skinIndex',new T.BufferAttribute(ids,4))
 geo.setAttribute('skinWeight',new T.BufferAttribute(weights,4,true))
 geo.computeVertexNormals()
 const data=new Int16Array(buffer,16+n*12)
 const rot=new T.Quaternion()
 function pose(bones,time){
  const frame=Math.min(frames-1,time*15),k=Math.floor(frame),u=frame-k
  for(let i=0;i<count;i++){
   const p=(k*count+i)*7,q=p+(k===frames-1?0:count*7)
   const bone=bones[i]
   const axis=j=>(data[p+j]+u*(data[q+j]-data[p+j]))/1024
   bone.position.set(axis(0),axis(1),axis(2))
   bone.quaternion.fromArray(data,p+3).normalize().slerp(rot.fromArray(data,q+3).normalize(),u)
  }
 }
 const bones=()=>Array.from({length:count},()=>new T.Bone())
 const end=bones(),v=new T.Vector3(),finalGeo=new T.BufferGeometry()
 pose(end,settle)
 const finalPosition=positions.slice()
 for(let i=0;i<n;i++){
  const b=end[ids[i*4]]
  v.fromArray(positions,i*3).applyQuaternion(b.quaternion).add(b.position).toArray(finalPosition,i*3)
 }
 finalGeo.setAttribute('position',new T.BufferAttribute(finalPosition,3))
 finalGeo.setAttribute('color',geo.attributes.color)
 finalGeo.setAttribute('uv',geo.attributes.uv)
 finalGeo.setAttribute('finish',geo.attributes.finish)
 finalGeo.computeVertexNormals()
 function shell(material){
  const rig=bones(),m=new T.SkinnedMesh(geo,material)
  m.add(...rig)
  m.bind(new T.Skeleton(rig))
  m.boundingSphere=new T.Sphere(new T.Vector3(0,7,0),20)
  return m
 }
 return {shell,pose,finalGeo,peak}
}

// Permanent crushed masonry and bent steel amongst the larger fallen sheets.
function aggregate(){
 const rng=random(487),pos=[],col=[],tex=[]
 const chip=new T.IcosahedronGeometry(1).attributes.position,rod=new T.BoxGeometry().toNonIndexed().attributes.position
 const count=lean?160:mobile||matchMedia('(pointer:coarse)').matches?220:390
 const v=new T.Vector3(),obj=new T.Object3D(),color=new T.Color()
 for(let i=0;i<count;i++){
  const steel=i%11===1,shape=steel?rod:chip
  const x=rng()*2-1,z=rng()*2-1
  const mass=1-.52*Math.max(Math.abs(x),Math.abs(z))
  const size=i<160?.52+rng()*.95:.12+rng()*.34
  obj.position.set(x*8.95,(steel?.83:rng()*.58)*mass,z*11.55)
  if(steel)obj.scale.set(2+rng()*2,.068,.089)
  else obj.scale.set(size,size*(.24+rng()*.28),size*(.4+rng()*.54))
  obj.rotation.set(rng()*.82-.41,rng()*6,.6*rng()-.3)
  obj.updateMatrix()
  color.setHex(steel?0x553a2a:[0x87847a,0x928874,0x625f5d,0x504e4a,0x686865,0xafaa9b][i%6])
  for(let j=0;j<shape.count;j++){
   v.fromBufferAttribute(shape,j).applyMatrix4(obj.matrix)
   pos.push(T.MathUtils.clamp(v.x,-9.5,9.5),Math.min(1.31,v.y),T.MathUtils.clamp(v.z,-12,12))
   tex.push(v.x+.71*v.y,v.z+.92*v.y)
   const shade=.42+.53*T.MathUtils.smoothstep(v.y,0,.78)
   col.push(color.r*shade,color.g*shade,color.b*shade)
  }
 }
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
 g.setAttribute('color',new T.Float32BufferAttribute(col,3))
 g.setAttribute('uv',new T.Float32BufferAttribute(tex,2))
 g.setAttribute('finish',new T.BufferAttribute(new Uint8Array(pos.length/3),1))
 g.computeVertexNormals()
 return g
}

// Camera-facing billows work for the main view and every spectator inset.
function plumeTexture(){
 const canvas=document.createElement('canvas')
 canvas.width=canvas.height=128
 const g=canvas.getContext('2d'),rng=random(780)
 for(let i=0;i<220;i++){
  const angle=rng()*6.283,r=Math.sqrt(rng())*43
  const x=64+r*Math.sin(angle),y=64+r*Math.cos(angle),size=5+rng()*16
  const paint=g.createRadialGradient(x,y,0,x,y,size)
  paint.addColorStop(0,'rgba(255,255,255,.33)')
  paint.addColorStop(1,'rgba(255,255,255,0)')
  g.fillStyle=paint;g.fillRect(x-size,y-size,size*2,size*2)
 }
 return new T.CanvasTexture(canvas)
}

function cloud(map,b){
 const count=lean?12:mobile||matchMedia('(pointer:coarse)').matches?18:30
 const rng=random(843+b.id.charCodeAt(0)),geo=new T.InstancedBufferGeometry()
 const quad=new T.PlaneGeometry()
 geo.index=quad.index;geo.attributes=quad.attributes;geo.instanceCount=count
 const data=[],drift=[]
 for(let i=0;i<count;i++){
  const x=rng()*2-1,z=rng()*2-1,top=i%3===0
  data.push(x*b.w*.46,top?b.h*(.34+rng()*.59):.1,z*b.d*.46,top?rng()*.48:.25+rng()*1.1)
  drift.push(x*4+rng(),top?1.1:4+rng()*4,z*4,top?3.7+rng()*3:6+rng()*6)
 }
 geo.setAttribute('start',new T.InstancedBufferAttribute(new Float32Array(data),4))
 geo.setAttribute('drift',new T.InstancedBufferAttribute(new Float32Array(drift),4))
 const material=new T.ShaderMaterial({
  depthWrite:false,transparent:true,uniforms:{grain:{value:map},clock:{value:0}},
  vertexShader:`
   attribute vec4 start,drift;
   uniform float clock;
   varying vec2 coord;
   varying float density;
   void main(){
    float t=clamp((clock-start.w)*.25,0.,1.);
    coord=uv;
    density=.62*smoothstep(0.,.08,t)*(1.-smoothstep(.24,1.,t));
    vec4 eye=modelViewMatrix*vec4(start.xyz+drift.xyz*sqrt(t),1.);
    eye.xy+=position.xy*drift.w*(.35+1.1*sqrt(t));
    gl_Position=projectionMatrix*eye;
   }`,
  fragmentShader:`
   uniform sampler2D grain;
   varying vec2 coord;
   varying float density;
   void main(){
    float a=texture2D(grain,coord).a*density;
    vec3 color=mix(vec3(.18,.143,.106),vec3(.58,.51,.42),coord.y);
    gl_FragColor=vec4(color,a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
   }`
 })
 geo.boundingSphere=new T.Sphere(new T.Vector3(0,6,0),30)
 return new T.Mesh(geo,material)
}

export function createCollapse(root,intact){
 const fragments=new Map(),hidden=new Set()
 let asset,bed,map,mat,requested=false
 function preload(){
  requested=true
  fetch('/seoul/collapse.bin').then(r=>r.arrayBuffer()).then(bytes=>{asset=decode(bytes)})
   .catch(()=>{}) // The stone pile still marks the blocked footprint offline.
 }
 if(!mobile)preload()
 // A hidden skinned mesh still walks its bone hierarchy on scene updates.
 // Release its live rig after the shared static ruin has taken over.
 function retire(site){
  if(!mobile||!site.rig)return
  site.rig.removeFromParent()
  site.rig.skeleton.dispose()
  site.rig=null
 }
 function make(b){
  mat??=masonry();map??=plumeTexture();bed??=aggregate()
  const group=new T.Group(),base=new T.Mesh(bed,mat),dust=cloud(map,b)
  group.position.set(b.x,.035,b.z)
  group.name='붕괴 '+b.id
  group.rotation.y=b.side<0?Math.PI:0
  base.scale.set(b.w/19,1,b.d/24)
  base.receiveShadow=true
  group.add(base,dust);root.add(group)
  const site={group,base,dust}
  fragments.set(b.id,site)
  return site
 }
 return function collapse(packet){
  // No building can fall before the last stage. Keep the decode buffers
  // out of mobile startup; allow a generous lead before the first cue.
  if(!requested&&(packet?.time>=75||packet?.collapsed?.length||packet?.strikes?.length))preload()
  let changed=false
  for(const b of BUILDINGS){
   const entry=packet?.collapsed?.find(c=>c.id===b.id)
   const age=entry?packet.time-entry.at:-1
   let site=fragments.get(b.id)
   if(age<0){
    if(hidden.delete(b.id)){retire(site);site.group.visible=false;site.last=-1;changed=true}
    continue
   }
   if(!hidden.has(b.id)){hidden.add(b.id);changed=true}
   site??=make(b)
   const t=Math.min(age,fade)
   if(t===site.last&&site.asset===asset)continue
   site.last=t;site.asset=asset
   site.group.visible=true
   site.base.visible=!asset||t>.46
   site.base.scale.y=asset?Math.max(.01,ramp(.46,1.9,t)):1
   site.dust.visible=t<fade
   site.dust.material.uniforms.clock.value=t
   if(!asset)continue
   const active=t<settle
   if(!active)retire(site)
   if(site.rig)site.rig.visible=active
   if(site.ruin)site.ruin.visible=!active
   if(active&&!site.rig){
    site.rig=asset.shell(mat)
    site.group.add(site.rig)
   }else if(!active&&!site.ruin){
    site.ruin=new T.Mesh(asset.finalGeo,mat)
    site.group.add(site.ruin)
   }
   const m=active?site.rig:site.ruin
   m.castShadow=m.receiveShadow=true
   if(active)asset.pose(m.skeleton.bones,t)
   // Compress the settling rubble to the same 1.35m obstacle on every floor plan.
   const compressed=ramp(1.46,3.8,t)
   m.scale.set(b.w/19,T.MathUtils.lerp(b.h/14,1.315/asset.peak,compressed),b.d/24)
  }
  if(changed)intact(hidden)
 }
}
