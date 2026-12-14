import * as T from 'three'
import {SKILLS,ITEMS,canSpot,seesThrough} from './powers.mjs'

const {sin,cos,PI}=Math
const {clamp,smoothstep}=T.MathUtils
const all=[...SKILLS,...Object.entries(ITEMS).map(([id,item])=>({id,...item}))]
const crestRows=Math.ceil(all.length/6)
const palette=new Map(all.map(({id,color},index)=>[id,{index,color:new T.Color(color)}]))
const tau=PI*2
const fract=x=>x-Math.floor(x)

// One sprite atlas for the matching phone/arena crests. White paths are
// coloured by the effect, and keep their dark backing against bright paving.
function crests(mobile){
 const sheet=document.createElement('canvas'),g=sheet.getContext('2d')
 const side=mobile?64:128
 sheet.width=side*6;sheet.height=side*crestRows
 g.scale(side/128,side/128)
 for(const [i,skill] of all.entries()){
  g.save();g.translate(i%6*128,Math.floor(i/6)*128);g.scale(5,5)
  g.translate(.8,.8);g.strokeStyle='#fff';g.lineCap=g.lineJoin='round';g.lineWidth=1.95
  g.stroke(new Path2D(skill.icon));g.restore()
 }
 const map=new T.CanvasTexture(sheet)
 map.flipY=false
 return map
}

// Tiled multi-scale value noise shared by all the drifting smoke lobes.
function vapour(){
 const n=128,data=new Uint8Array(n*n)
 const ease=x=>x*x*(3-2*x)
 let seed=47
 for(let s=4;s<=n;s*=2){
  const grid=Float32Array.from({length:s*s},()=>((seed=Math.imul(1664525,seed)+1013904223)>>>0)/4294967296)
  const at=(x,y)=>grid[(x%s)+(y%s)*s]
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
   const x=i*s/n,y=j*s/n,u=x|0,v=y|0,a=ease(x-u),b=ease(y-v)
   const lo=at(u,v)*(1-a)+at(u+1,v)*a,hi=at(u,v+1)*(1-a)+at(u+1,v+1)*a
   data[j*n+i]+=Math.round((lo*(1-b)+hi*b)*126*4/s)
  }
 }
 const map=new T.DataTexture(data,n,n,T.RedFormat)
 map.wrapS=map.wrapT=T.RepeatWrapping
 map.generateMipmaps=true;map.minFilter=T.LinearMipmapLinearFilter;map.magFilter=T.LinearFilter;map.needsUpdate=true
 return map
}

// One instanced draw for all smoke and one for every active animal effect.
// The reused attributes are rebuilt for each camera's permitted subjects.
function sprites(scene,smoke,mobile){
 const shape=new T.PlaneGeometry(),g=new T.InstancedBufferGeometry()
 g.setIndex(shape.index);g.setAttribute('position',shape.attributes.position)
 const limit=smoke?480:1800
 function attr(name){
  const data=new T.InstancedBufferAttribute(new Float32Array(limit*4),4).setUsage(T.DynamicDrawUsage)
  g.setAttribute(name,data);return data
 }
 const start=attr('startFx'),end=attr('endFx'),color=attr('tintFx')
 const mat=new T.ShaderMaterial({
  depthWrite:false,transparent:true,side:T.DoubleSide,forceSinglePass:true,toneMapped:false,
  uniforms:{tile:{value:smoke?vapour():crests(mobile)},timeFx:{value:0}},
  defines:smoke?{VAPOUR:1}:{CREST_ROWS:crestRows+'.0'},
  vertexShader:`
   attribute vec4 startFx,endFx,tintFx;
   varying vec4 tone,form;
   varying vec2 p;
   void main(){
    p=position.xy*2.;
    vec3 pos=startFx.xyz;
    float r=startFx.w;
    tone=tintFx;
    form=endFx;
    #ifdef VAPOUR
     pos+=vec3(p.x,p.y*.86,0.)*mat3(viewMatrix)*r;
    #else
     if(form.w==-4.)pos+=vec3(p.x*form.x+p.y*form.y,0.,p.x*form.y-p.y*form.x)*r;
     else if(form.w==-1.)pos+=vec3(p.x,0.,p.y)*r;
     else if(form.w==-3.){
      vec3 right=cross(form.xyz-pos,cameraPosition-pos);
      pos=mix(pos,form.xyz,p.y*.5+.5)+right*(r*p.x/max(.00001,length(right)));
     }else pos+=vec3(p,0.)*mat3(viewMatrix)*r;
    #endif
    gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
   }`,
  fragmentShader:`
   uniform sampler2D tile;
   uniform float timeFx;
   varying vec4 tone,form;
   varying vec2 p;
   void main(){
    float d=length(p);
    vec4 col=tone;
    #ifdef VAPOUR
     vec2 q=.54*p+form.xy-vec2(.029,.047)*timeFx;
     float noise=texture2D(tile,q).r*.72+texture2D(tile,2.73*q+vec2(timeFx*.09,0.)).r*.28;
     float body=1.-smoothstep(.23,1.,d+.57*(noise-.48));
     col.rgb*=.57+.56*noise+.28*p.y;
     col.a*=body*(.68+.49*noise);
    #else
     if(form.w==-4.){
      vec2 pad=vec2(abs(p.x),p.y);
      float mark=length((pad-vec2(.14,-.27))*vec2(.85,1.))-.38;
      mark=min(mark,length(pad-vec2(.218,.38))-.19);
      mark=min(mark,length(pad-vec2(.606,.126))-.157);
      col.a*=1.-smoothstep(-.016,.059,mark);
     }else if(form.w==-3.){
      col.a*=(1.-abs(p.x))*(1.-p.y*p.y);
     }else if(form.w==-2.){
      col.a*=pow(max(0.,1.-d),2.)+.61*max(0.,1.-abs(p.x)*12.-abs(p.y))+.61*max(0.,1.-abs(p.y)*12.-abs(p.x));
     }else if(form.w==-1.){
      float w=max(.012,fwidth(d)*.71);
      col.a*=1.-smoothstep(.022,.022+w,abs(d-.93));
     }else{
      float id=form.w;
      vec2 st=(clamp(vec2(p.x,-p.y)*.59,-.49,.49)+.5+vec2(mod(id,6.),floor(id/6.)))/vec2(6.,CREST_ROWS);
      float line=texture2D(tile,st).a*(1.-smoothstep(.74,.85,d));
      col.rgb=mix(vec3(.012,.017,.028),tone.rgb,line+smoothstep(.82,.89,d));
      col.a*=1.-smoothstep(.94,1.,d);
     }
    #endif
    gl_FragColor=col;
    #include <colorspace_fragment>
   }`
 })
 const mesh=new T.Mesh(g,mat)
 mesh.name=smoke?'Rolling smoke':'Animal magic';mesh.frustumCulled=false;mesh.visible=false
 mesh.renderOrder=smoke?7:6;scene.add(mesh)
 let count=0
 function add(x,y,z,size,c,a,kind,u=0,v=0,w=0){
  if(count>=limit||a<=.001||size<=.001)return
  start.setXYZW(count,x,y,z,size)
  end.setXYZW(count,u,v,w,kind)
  color.setXYZW(count,c.r,c.g,c.b,a)
  count++
 }
 function finish(time){
  mat.uniforms.timeFx.value=time
  mesh.visible=count>0
  if(count){
   for(const attr of [start,end,color]){
    attr.clearUpdateRanges();attr.addUpdateRange(0,count*4);attr.needsUpdate=true
   }
  }
  g.instanceCount=count;count=0
 }
 return {add,finish}
}

// Reuse the actual animated skeleton and costume meshes. The owl pass never
// changes a player's skin material, depth state or animation in another feed.
function nightEyes(scene,cast){
 const mat=new T.ShaderMaterial({
  transparent:true,depthTest:false,depthWrite:false,toneMapped:false,
  uniforms:{pulse:{value:0}},
  vertexShader:`
   #include <common>
   #include <skinning_pars_vertex>
   varying float edge;
   void main(){
    #include <beginnormal_vertex>
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    #include <defaultnormal_vertex>
    #include <begin_vertex>
    #include <skinning_vertex>
    #include <project_vertex>
    edge=1.-abs(normalize(transformedNormal).z);
   }`,
  fragmentShader:`
   uniform float pulse;
   varying float edge;
   void main(){
    float glow=smoothstep(.29,.96,edge);
    float line=.5+.5*sin(gl_FragCoord.y*1.43-pulse*4.);
    gl_FragColor=vec4(mix(vec3(.39,.064,.79),vec3(.97,.8,1.),glow),.36+.38*glow+.09*line);
    #include <colorspace_fragment>
   }`
 })
 const cache=new Map()
 function trace(model){
  const group=new T.Group()
  group.name='Night sight';scene.add(group)
  model.traverse(src=>{
   if(!src.isMesh||src.material.transparent||src.material.side===T.BackSide)return
   const echo=src.isSkinnedMesh?new T.SkinnedMesh(src.geometry,mat):new T.Mesh(src.geometry,mat)
   if(src.isSkinnedMesh){
    echo.skeleton=src.skeleton
    echo.bindMatrix.copy(src.bindMatrix);echo.bindMode=src.bindMode
   }
   echo.matrixAutoUpdate=echo.matrixWorldAutoUpdate=false
   echo.matrixWorld=src.matrixWorld
   echo.renderOrder=11
   echo.frustumCulled=false;group.add(echo)
  })
  // A rematch can retire an echo or evict an out-of-range phone skin.
  // Trace meshes borrow the source geometry and skeleton. Unlink only.
  function forget(){
   model.removeEventListener('removed',forget)
   group.removeFromParent()
   cache.delete(model)
  }
  model.addEventListener('removed',forget)
  cache.set(model,group)
  return group
 }
 return (viewer,people,time,runners)=>{
  for(const group of cache.values())group.visible=false
  if(!viewer?.alive||!viewer.sight)return
  mat.uniforms.pulse.value=time
  for(const p of people){
   if(p.disguise||!seesThrough(viewer,p))continue
   const index=p.avatar??p.slot-1
   const model=cast[index]?.model||cast.proxies?.get(index)
   if(model?.parent)(cache.get(model)||trace(model)).visible=true
  }
  for(const {p,model} of runners){
   if(seesThrough(viewer,p))(cache.get(model)||trace(model)).visible=true
  }
 }
}

// Ribbons and glints are drawn in the actor's facing coordinates. Area waves
// use the same world distances as the abilities, even in a distant TV shot.
function burst(add,e,p,t,scale,own){
 const fx=palette.get(e.ability)
 if(!fx)return
 const c=fx.color,id=e.ability
 const x=e.x,y=(e.y??0)+.13,z=e.z,heading=e.heading
 const fade=1-smoothstep(t,.55,1),u=1-(1-t)**3
 const ring=(r,h=.02,a=1)=>add(x,y+h,z,r,c,a*fade,-1)
 const dot=(a,h,r,w=.33)=>add(x+sin(a)*r,y+h,z-cos(a)*r,w,c,fade,-2)
 const ray=(a,h,r,b,j,q,w=.102)=>add(x+sin(a)*r,y+h,z-cos(a)*r,w,c,fade,-3,x+sin(b)*q,y+j,z-cos(b)*q)
 if(!own){
  const s=scale
  add(p.x,(p.y??y)+s*(2.64+.42*u),p.z,.49*s,c,fade,fx.index)
 }
 switch(id){
  case 'bear':
   ring(1.4*u)
   for(let k=0;k<14;k++)ray(k*2.4,.06,1.1,k*2.4,2.21*u,.81,.117)
   break
  case 'monkey':
   for(let k=0;k<13;k++)dot(k*2.4,t*2.3,.49+t,.43)
   break
  case 'turtle':
   for(let j=0;j<6;j++){
    const a=j*tau/6,b=a+tau/6
    ray(a,.14,.96,a,1.33*u,.96)
    ray(a,1.33*u,.96,b,1.33*u,.96)
    ray(a,1.33*u,.96,a,2.01*u,0)
   }
   ring(1.1);break
  case 'rabbit':
   ring(1.65*u)
   for(let j=0;j<11;j++){
    const f=j/10
    dot(heading,2.18*sin(f*PI),5*f,.36)
   }
   break
  case 'fox':case 'cloak':case 'smoke':
   for(let k=0;k<22;k++){
    const a=k*2.4+t*3,r=(.6+.19*(k%5))*u
    ray(a,t*2.6,r,a+.55,t*2.6+.45,r,.15)
    dot(a,t*2.6,r)
   }
   break
  case 'panda':case 'life':
   ring((id==='panda'?10.7:1.8)*u)
   for(let k=0;k<8;k++){
    const a=k*2.4,r=1+u*(k%3),h=t*2.4+k%2*.37
    ray(a,h-.2,r,a,h+.2,r,.095);ray(a-.2/r,h,r,a+.2/r,h,r,.095)
   }
   break
  case 'penguin':
   for(let j=0;j<13;j++){
    const a=heading+PI+(j-6)*.13
    ray(a,.043,.54,a,.13+t*.39,2.1*u,.1)
    dot(a,.13+t*.39,2.1*u,.52)
   }
   break
  case 'owl':
   for(const side of [-1,1])for(let i=0;i<6;i++){
    const a=heading+side*(.59+i*.14)
    ray(a,1.6,1,a,1.52+u*i*.27,1.26+u*i*.76,.18)
    dot(a,1.52+u*i*.27,1.26+u*i*.76,.65)
   }
   break
  case 'cat':
   for(let i=0;i<9;i++){
    const a=heading+PI+(i-4)*.069
    ray(a,.13+i*.16,.34,a,.13+i*.16,.9+u*(i%4+1),.09)
   }
   break
  case 'dog':
   ring(1+u*1.5)
   break
  case 'scan':
   ring(12*u);ring(5*u,.12)
   ray(heading+t*tau,.17,0,heading+t*tau,.17,12*u,.18)
   for(let i=0;i<12;i++)dot(heading+i*PI/6,.18,12*u,.63)
   break
  case 'tiger':
   for(let k=-1;k<=1;k++)for(let j=0;j<9;j++){
    const a=heading+k*.105+(j-4)*.07,h=2.45-j*.226,q=2+u*3+sin(j*PI/9)
    ray(a,h,q,a+.08,h-.23,q+.16,.19)
    dot(a,h,q,.27)
   }
   break
  case 'elephant':
   ring(12.8*u)
   for(let j=0;j<26;j++){
    const a=j*2.4,r=2+j%7,h=2.9+j%3,f=Math.max(0,t-.077)
    ray(a,h*sin(PI*t),r*t,a,h*sin(PI*f),r*f,.14)
    dot(a,h*sin(PI*t),r*t,.4)
   }
   break
  case 'giraffe':
   for(let k=0;k<3;k++)ring(.8+.4*k,t*5+k*.35)
   for(let j=0;j<12;j++)ray(j*2.4,0,.83,j*2.4,t*5,.83,.05)
   break
  default:
   for(let k=0;k<13;k++){
    const a=k*2.4+t
    dot(a,.44+t*1.4,.8+u,.51)
    ray(a,.22+t*1.4,.6+u,a,.44+t*1.4,.8+u,.083)
   }
   ring(.38+u*1.43);break
  case 'flamingo':
   for(let k=0;k<17;k++){
    const a=k*2.4+t*2.1,r=.54+(k%5)*.26,h=(1.-t)*(1.+k%3)
    ray(a,h,r,a+.21,h+.38,r,.19)
    dot(a,h,r)
   }
 }
}

export function createPowerVisuals(scene,cast,mobile){
 const magic=sprites(scene,false,mobile),cloud=sprites(scene,true,mobile),reveal=nightEyes(scene,cast)
 const smokeTint=new T.Color(0x9199a7),haze=new T.Color(0x7e8999)
 const saved=new T.Color(),events=new Map(),visible=new Set(),veil=new T.Vector3()
 const tracks=new Map()
 let packet,time,players,clouds,density,runners
 function frame(data,actors,t,cut,copies){
  runners=copies
  if(!data||cut)tracks.clear()
  if(!data||cut)events.clear()
  packet=data;time=t
  players=data?.players.map(p=>actors.get(p.slot))||[]
  clouds=data?.smokes||[]
  if(!data)return
  // Remember spaced footfalls locally. Never publish a trail to the map,
  // a spectator, or a different player's first-person view.
  if(players.some(p=>SKILLS[p.avatar]?.id==='dog'))for(const p of players){
   let trail=tracks.get(p.slot)
   if(!trail){trail=[];tracks.set(p.slot,trail)}
   while(trail.length&&trail[0].t<data.time-8)trail.shift()
   if(!p.alive||p.air||p.car||p.disguise||p.cloaked)continue
   const last=trail.at(-1)
   if(last&&Math.hypot(p.x-last.x,p.z-last.z)<.77)continue
   const a=last?Math.atan2(p.x-last.x,last.z-p.z):p.a
   trail.push({x:p.x,z:p.z,y:(p.y||0)+.092,c:cos(a),s:sin(a),side:last?-last.side:.127,t:data.time})
   if(trail.length>96)trail.shift()
  }
  for(const e of data.effects){
   if((e.type==='skill'||e.type==='power')&&!events.has(e.id)){
    events.set(e.id,{...e,heading:actors.get(e.slot)?.a??0,start:t-Math.min(.21,data.time-e.time)})
   }
  }
  for(const [id,e] of events)if((t-e.start>1.17&&data.time-e.time>.48)||data.time-e.time>1.45)events.delete(id)
 }
 function smoke(viewer,camera){
  let inside=0
  for(const s of clouds){
   const life=clamp((s.until-packet.time)*3,0,1)
   if(viewer){
    const dist=Math.hypot(viewer.x-s.x,viewer.z-s.z)
    const h=(viewer.y??0)-s.y
    if(h<4.7&&h> -1.6)inside=Math.max(inside,life*(1-smoothstep(dist/s.r,.72,1.06)))
   }
  }
  for(const s of clouds){
   const life=clamp((s.until-packet.time)*3,0,1)
   const range=Math.hypot(camera.position.x-s.x,camera.position.z-s.z)
   // In the cloud, let the depth fog do most of the work. A dense lobe
   // between the player and their chase camera would hide even their feet.
   const n=range>95?8:mobile?14:20
   for(let i=0;i<n;i++){
    const a=i*2.4+time*.078+s.id*.59
    const span=i<4?i*.087:.57+.159*sin(2.18*i)
    const x=s.x+cos(a)*span*s.r,z=s.z+sin(a)*span*s.r
    const h=s.y+1.6+.44*cos(time*.67+i)+.73*sin(i*1.17)
    const radius=s.r*(i<4?.71:.45+.078*sin(i+time*.7))
    const separation=Math.hypot(camera.position.x-x,camera.position.z-z)
    const opacity=viewer?(.86-.57*inside)*smoothstep(separation,1.,5.):.17
    cloud.add(x,h,z,radius,smokeTint,life*opacity,0,fract(i*.323),fract(s.id*.23+i*.46))
   }
  }
  if(inside>0){
   // The sky has a custom atmosphere shader. Put a translucent layer in
   // front of it without covering the player's nearby feet or controls.
   camera.getWorldDirection(veil).multiplyScalar(4.6).add(camera.position)
   cloud.add(veil.x,veil.y+1.4,veil.z,9.5,smokeTint,.52*inside,0,.44,.56)
   scene.fog.color.lerp(haze,inside)
   scene.fog.density=Math.max(density,.205*inside)
  }
  cloud.finish(time)
 }
 function prepare(viewer,camera,first,studio){
  density=scene.fog.density;saved.copy(scene.fog.color)
  visible.clear()
  if(packet){
   smoke(viewer,camera)
   if(viewer?.alive&&viewer.skillLeft>0&&SKILLS[viewer.avatar]?.id==='dog'){
    for(const [slot,trail] of tracks)if(slot!==viewer.slot)for(const m of trail){
     if(Math.hypot(m.x-viewer.x,m.z-viewer.z)>85)continue
     magic.add(m.x+m.c*m.side,m.y,m.z+m.s*m.side,.362,palette.get('dog').color,1-.096*(packet.time-m.t),-4,m.c,m.s)
    }
   }
   for(const p of players){
    if(!p.alive||!canSpot(viewer,p.disguise?{...p,cloaked:false}:p,clouds))continue
    visible.add(p.slot)
    if(p.disguise||packet.decoys?.some(d=>d.slot===p.slot)||first&&p===viewer)continue
    const skill=SKILLS[p.avatar]
    const id=p.skillLeft>0?skill?.id:p.buffLeft>0?p.buff:null
    const fx=palette.get(id)
    if(!fx&&!(p.protected>0))continue
    const c=fx?.color||palette.get('turtle').color
    const scale=(studio?.scales.get(p.slot)||1)*(p.size||1),y=(p.y??0)+.16
    magic.add(p.x,y,p.z,.83*scale,c,.84,-1)
    if(p.carry){
     const a=p.face??p.a
     const end=(p.y||0)+Math.max(2.15,1.93*scale)+(p.carry.car?.16:.04)
     for(const side of [-1,1]){
      const x=p.x+side*cos(a)*.26*scale,z=p.z+side*sin(a)*.26*scale
      magic.add(x,end,z,.39*scale,c,.78,-1)
      magic.add(x,end-.083,z,.68*scale,c,.9,-2)
      magic.add(x,y+1.66*scale,z,.15*scale,c,.95,-3,x,end+.21,z)
     }
    }
    if(p.mods?.reflect>0){
     const col=palette.get('reflect').color
     for(let i=0;i<8;i++){
      const a=i*PI/4+time*1.51,b=a+PI/4
      const r=1.135*scale,h=y+.77*scale+cos(a*2)*.2*scale
      magic.add(p.x+cos(a)*r,h,p.z+sin(a)*r,.077*scale,col,.8,-3,p.x+cos(b)*r,h+.16,p.z+sin(b)*r)
     }
    }
    for(let j=0;j<6;j++){
     const a=j*2.4+time*2.2,r=.68*scale
     const x=p.x+cos(a)*r,z=p.z+sin(a)*r,h=y+fract(j*.31+time*.83)*1.82*scale
     if(id==='cat'||id==='rabbit')magic.add(x,h,z,.077,c,.93,-3,x-sin(p.a)*1.8,h-.18,z+cos(p.a)*1.8)
     else magic.add(x,h,z,.23*scale,c,.96,-2)
    }
   }
   for(const e of events.values()){
    if(!visible.has(e.slot))continue
    const p=players.find(a=>a.slot===e.slot)
    if(p.disguise||packet.decoys?.some(d=>d.slot===e.slot))continue
    burst(magic.add,e,p,clamp((time-e.start)/1.17,0,1),studio?.scales.get(e.slot)||1,viewer===p)
   }
  }else cloud.finish(time)
  magic.finish(time)
  reveal(viewer,players,time,runners)
  return visible
 }
 function restore(){
  reveal(null,players,time)
  scene.fog.color.copy(saved);scene.fog.density=density
 }
 return {frame,prepare,restore}
}
