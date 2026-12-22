// 큰 화면 3D. 물리 세계(world.mjs)를 읽기만 합니다.
import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {t as tr} from '/common/i18n.js'
import {finish,environment} from './finish.js'
import {build} from './models.js'
import {BOX,toys} from './rules.mjs'
import {PIVOT,KNEE,TIP,ARM} from './world.mjs'

const HALF=BOX.w/2,BACK=-BOX.d/2,EDGE=BOX.d/2,END=BOX.d/2+BOX.trough
const ball=new T.SphereGeometry(1,16,10),tube=new T.CylinderGeometry(1,1,1,18),cube=new T.BoxGeometry()
const temp=new T.Object3D(),matrix=new T.Matrix4(),local=new T.Matrix4(),position=new T.Vector3(),quat=new T.Quaternion()
const one=new T.Vector3(1,1,1),color=new T.Color(),proj=new T.Vector3()
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n))

function pool(scene,geometry,material,capacity,shadow=true){
 const mesh=new T.InstancedMesh(geometry,material,capacity)
 mesh.frustumCulled=false;mesh.count=0;mesh.castShadow=shadow;mesh.receiveShadow=shadow
 scene.add(mesh)
 return mesh
}
function put(mesh,c,x,y,z,sx,sy=sx,sz=sx,rx=0,ry=0,rz=0){
 temp.position.set(x,y,z);temp.rotation.set(rx,ry,rz,'YXZ');temp.scale.set(sx,sy,sz);temp.updateMatrix()
 mesh.setMatrixAt(mesh.count,temp.matrix)
 if(c!==null)mesh.setColorAt(mesh.count,color.set(c))
 mesh.count++
}
const flush=mesh=>{mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true}

function textTexture(text,fill,stroke){
 const c=document.createElement('canvas');c.width=1024;c.height=128
 const g=c.getContext('2d')
 g.font='900 84px "Pretendard Variable", sans-serif';g.textAlign='center';g.textBaseline='middle'
 g.lineWidth=14;g.strokeStyle=stroke;g.lineJoin='round';g.strokeText(text,512,68);g.fillStyle=fill;g.fillText(text,512,68)
 const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=8
 return t
}

function cabinet(scene,m){
 const rose='#f5578c',mint='#28cfc4',wall='#7d5cc0',navy='#2e2068',cream='#fff0c8'
 const boxes=new Map()
 function box(c,x,y,z,w,h,d,material=m.plastic,shadow=true){
  const radius=Math.min(.07,Math.min(w,h,d)*.3)
  const mesh=new T.Mesh(boxes.get(w+','+h+','+d)||new RoundedBoxGeometry(w,h,d,2,radius),material===m.plastic||material===m.felt?material.clone():material)
  boxes.set(w+','+h+','+d,mesh.geometry)
  if(c)mesh.material.color.set(c)
  mesh.position.set(x,y,z);mesh.receiveShadow=shadow;mesh.castShadow=false;scene.add(mesh)
  return mesh
 }
 const lit=new T.MeshBasicMaterial({toneMapped:false})
 const bulbs=pool(scene,ball,lit,200,false),rods=pool(scene,tube,m.chrome,60,false),orbs=pool(scene,ball,m.plastic,60,false)
 // 인형 바닥
 box('#5b45a0',0,-.2,0,BOX.w,.4,BOX.d,m.felt)
 // 뒷벽
 box('#4c3596',0,1.5,BACK-.3,BOX.w+.9,3.2,.3)
 for(let i=-10;i<=10;i++){
  box(i%2?wall:'#9a7be0',i*.572,1.35,BACK-.12,.56,2.7,.06)
  put(orbs,i%2?cream:'#ff9cc4',i*.572,2.72,BACK-.08,.29,.29,.14)
  put(bulbs,'#fff6b0',i*.572,2.72,BACK+.08,.07)
 }
 box(rose,0,3.13,BACK-.22,BOX.w+1.1,.2,.55)
 for(const s of [-1,1]){
  box(mint,s*(HALF+.24),.2,.72,.44,.62,BOX.d+1.6)
  box(cream,s*(HALF+.24),.53,.72,.3,.05,BOX.d+1.5)
  box(rose,s*(HALF+.3),1.55,BACK-.2,.6,3.3,.66)
  put(orbs,'#ffc24d',s*(HALF+.3),3.36,BACK-.2,.3)
  const glass=box(null,s*(HALF+.24),1.35,.55,.05,1.6,BOX.d+.6,m.glass,false)
  glass.renderOrder=5
  put(rods,'#dfe8ff',s*(HALF+.24),2.17,.72,.055,BOX.d+1.6,.055,Math.PI/2)
  for(const z of [EDGE,END+.1])put(rods,'#dfe8ff',s*(HALF+.24),1.35,z,.065,1.75,.065)
  for(let i=0;i<15;i++)put(bulbs,i%2?'#fff3a0':'#ffffff',s*(HALF+.24),.6,BACK+.25+i*.53,.072)
  // 투출구 옆벽
  box(navy,s*(HALF+.12),-1,EDGE+BOX.trough/2,.24,1.9,BOX.trough)
 }
 // 투출구: 낮은 아크릴 벽을 넘기면 아래로 떨어집니다.
 const acrylic=box(null,0,BOX.wall/2,EDGE-.09,BOX.w,BOX.wall,.18,m.acrylic,false)
 acrylic.renderOrder=6
 put(rods,'#ffd36b',0,BOX.wall+.01,EDGE-.09,.075,BOX.w,.075,0,0,Math.PI/2)
 for(let i=-5;i<=5;i++)put(rods,'#ffd36b',i*1.19,BOX.wall/2,EDGE-.09,.022,BOX.wall,.022)
 box(navy,0,-1.05,EDGE+.04,BOX.w,1.8,.08)
 box('#160b35',0,-2.05,EDGE+BOX.trough/2,BOX.w+.5,.2,BOX.trough+.2)
 for(let i=-11;i<=11;i++){
  put(bulbs,i%2?'#ff5ea2':'#6dfff0',i*.52,-.22,EDGE+.1,.06)
  put(bulbs,i%2?'#6dfff0':'#ff5ea2',i*.52,-.04,END-.05,.06)
 }
 box(rose,0,-.95,END+.22,BOX.w+.95,2.1,.4)
 box(cream,0,.13,END+.22,BOX.w+1,.1,.46)
 const sign=new T.Mesh(new T.PlaneGeometry(8,1),new T.MeshBasicMaterial({map:textTexture(tr('▼  여기로 떨어뜨리면 내 것  ▼'),'#fff6c4','#8d1e52'),transparent:true,toneMapped:false}))
 sign.position.set(0,-.72,END+.431);scene.add(sign)
 box('#24164f',0,-2.4,.6,BOX.w+1.2,.6,BOX.d+BOX.trough+1.6,m.plastic,false)
 for(const mesh of [bulbs,rods,orbs])flush(mesh)
}

export function createScene(canvas){
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(30,1,.5,90)
 const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true,powerPreference:'high-performance'})
 renderer.setPixelRatio(Math.min(1.5,devicePixelRatio))
 renderer.toneMapping=T.NeutralToneMapping
 renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap
 scene.environment=environment(renderer)
 scene.environmentIntensity=.34
 const m=finish()
 m.chrome.envMap=scene.environment
 m.chrome.envMapIntensity=1.1
 renderer.info.autoReset=false
 scene.add(new T.HemisphereLight(0xfff7fd,0x6a3f9e,.9))
 const key=new T.DirectionalLight(0xfff4e0,2.1),rim=new T.DirectionalLight(0xb4ecff,1.1)
 key.position.set(-3.5,11,5);rim.position.set(4,4,-6);scene.add(key,rim)
 key.castShadow=true
 key.shadow.mapSize.set(2048,2048)
 Object.assign(key.shadow.camera,{left:-8,right:8,top:7,bottom:-7,near:2,far:24})
 key.shadow.bias=-.0006;key.shadow.normalBias=.035;key.shadow.radius=3
 cabinet(scene,m)

 // 인형: 종류마다 인스턴스 두 벌
 const plush=toys.map((_,kind)=>{
  const g=build(kind)
  return {soft:pool(scene,g.soft,m.plush,130),shine:g.shine&&pool(scene,g.shine,m.gloss,130,false)}
 })
 // 집게: 갈퀴는 물리 갈퀴의 자세를 그대로 씁니다.
 const arm=(a,b)=>new T.CapsuleGeometry(ARM*1.08,Math.hypot(b[0]-a[0],b[1]-a[1]),4,10)
 const upper=pool(scene,arm([0,0],KNEE),m.chrome,48),lower=pool(scene,arm(KNEE,TIP),m.chrome,48)
 const joints=pool(scene,ball,m.chrome,120),tips=pool(scene,ball,m.plastic,48)
 const hubs=pool(scene,tube,m.plastic,48),metals=pool(scene,tube,m.chrome,80,false)
 const lit=new T.MeshBasicMaterial({toneMapped:false})
 const lamps=pool(scene,new T.TorusGeometry(1,.14,8,28),lit,16,false)
 // 조준 안내: 더미 위의 고리와 내려가는 점선. 인형에 가려지지 않게 그립니다.
 const guide=new T.MeshBasicMaterial({toneMapped:false,transparent:true,opacity:.95,depthTest:false,depthWrite:false})
 const rings=pool(scene,new T.TorusGeometry(1,.075,6,44),guide,48,false),dots=pool(scene,ball,guide,420,false)
 const shadowMat=new T.MeshBasicMaterial({color:0x140826,transparent:true,opacity:.3,depthTest:false,depthWrite:false})
 const blobs=pool(scene,new T.CircleGeometry(1,28),shadowMat,16,false)
 rings.renderOrder=9;dots.renderOrder=9;blobs.renderOrder=8
 const confetti=pool(scene,cube,lit,400,false),bits=[]

 // 갈퀴 안의 캡슐 위치(갈퀴 몸체 기준). 세 갈래의 방향마다 한 번씩 계산합니다.
 const shapes=new Map()
 function shapeOf(prong){
  let s=shapes.get(prong.dx)
  if(s)return s
  const {dx,dz}=prong
  const seg=([r1,y1],[r2,y2])=>{
   const dir=new T.Vector3(dx*(r2-r1),y2-y1,dz*(r2-r1)).normalize()
   return new T.Matrix4().compose(new T.Vector3(dx*(r1+r2)/2,(y1+y2)/2,dz*(r1+r2)/2),
    new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),dir),one)
  }
  const at=([r,y],k)=>new T.Matrix4().compose(new T.Vector3(dx*r,y,dz*r),new T.Quaternion(),new T.Vector3(k,k,k))
  shapes.set(prong.dx,s={upper:seg([0,0],KNEE),lower:seg(KNEE,TIP),knee:at(KNEE,ARM*1.35),root:at([0,0],ARM*1.3),tip:at(TIP,ARM*1.35)})
  return s
 }
 function attach(mesh,c,part){
  mesh.setMatrixAt(mesh.count,local.multiplyMatrices(matrix,part))
  mesh.setColorAt(mesh.count++,color.set(c))
 }
 function pose(body){
  const v=body.translation(),q=body.rotation()
  return matrix.compose(position.set(v.x,v.y,v.z),quat.set(q.x,q.y,q.z,q.w),one)
 }

 let width=0,height=0,wasLobby=null,distance=20
 const home=new T.Vector3(),look=new T.Vector3(0,.55,.55),dir=new T.Vector3(0,Math.sin(.77),Math.cos(.77))
 const focus={at:new T.Vector3(),start:-99,next:0}
 // 화면에 기계 전체가 들어오는 거리를 찾습니다.
 function fit(lobby){
  const ratio=width/height
  camera.aspect=ratio;camera.clearViewOffset();camera.updateProjectionMatrix()
  const points=[]
  for(const x of [-HALF-.6,HALF+.6])points.push([x,-1.75,END+.45],[x,3.4,BACK-.3],[x,4.55,0])
  const narrow=lobby&&ratio>1.1
  const limX=narrow?.63:.98,top=narrow?.94:.84,bottom=narrow?-.96:-.8
  let lo=9,hi=70
  for(let i=0;i<26;i++){
   const d=(lo+hi)/2
   camera.position.copy(look).addScaledVector(dir,d);camera.lookAt(look);camera.updateMatrixWorld()
   const ok=points.every(p=>{proj.set(...p).project(camera);return Math.abs(proj.x)<limX&&proj.y<top&&proj.y>bottom})
   if(ok)hi=d;else lo=d
  }
  distance=hi
  if(narrow)camera.setViewOffset(width,height,-width*.17,0,width,height)
  camera.updateProjectionMatrix()
 }
 // 아까운 순간에는 잠깐 다가갑니다. 6초에 한 번만 합니다.
 function push(x,y,z){
  const now=performance.now()/1000
  if(now<focus.next)return false
  focus.at.set(clamp(x,-HALF+1.5,HALF-1.5),y,z);focus.start=now;focus.next=now+6
  return true
 }
 function burst(x){
  for(let i=0;i<60&&bits.length<400;i++){
   bits.push({x,y:.6,z:EDGE+BOX.trough*.5,vx:(Math.random()-.5)*4,vy:4+Math.random()*5,vz:(Math.random()-.6)*3,
    spin:Math.random()*9,life:1.5+Math.random()*.6,c:['#ffdf4d','#ff5e9a','#55f0dc','#ffffff','#9f8bff'][i%5]})
  }
 }
 let last=performance.now()
 function draw(world,{lobby,palette,label}){
  const now=performance.now(),dt=Math.min(.05,(now-last)/1000);last=now
  if(width!==innerWidth||height!==innerHeight||wasLobby!==lobby){
   width=innerWidth;height=innerHeight;wasLobby=lobby;renderer.setSize(width,height,false);fit(lobby)
  }
  const since=now/1000-focus.start
  const k=since>=0&&since<2.2?Math.min(1,since/.55,(2.2-since)/.6):0,ease=k*k*(3-2*k)
  home.copy(look).lerp(focus.at,ease*.8)
  camera.position.copy(home).addScaledVector(dir,distance*(1-ease*.26));camera.lookAt(home);camera.updateMatrixWorld()

  for(const p of plush){p.soft.count=0;if(p.shine)p.shine.count=0}
  for(const prize of world.prizes){
   const p=plush[prize.kind]
   pose(prize.body)
   p.soft.setMatrixAt(p.soft.count++,matrix)
   if(p.shine)p.shine.setMatrixAt(p.shine.count++,matrix)
  }
  for(const p of plush){flush(p.soft);if(p.shine)flush(p.shine)}

  const claws=[upper,lower,joints,tips,hubs,metals,lamps,rings,dots,blobs]
  for(const mesh of claws)mesh.count=0
  for(const p of world.players.values()){
   const c=palette(p.slot),h=p.head.translation()
   put(hubs,c,h.x,h.y+.02,h.z,.27,.24,.27)
   put(metals,'#e9eeff',h.x,h.y+.19,h.z,.15,.13,.15)
   put(metals,'#ffd36b',h.x,h.y-.13,h.z,.2,.05,.2)
   put(metals,'#b9b3d6',h.x,h.y+3.2,h.z,.016,6,.016)
   put(lamps,p.phase==='aim'?'#ffffff':c,h.x,h.y+.15,h.z,.27,.27,.27,Math.PI/2)
   for(const prong of p.prongs){
    const s=shapeOf(prong)
    pose(prong.body)
    attach(upper,'#e3e9ff',s.upper);attach(lower,c,s.lower);attach(joints,'#ffd36b',s.knee);attach(joints,'#e3e9ff',s.root);attach(tips,c,s.tip)
   }
   if(p.phase==='aim'||p.phase==='down'){
    const y=world.surface(h.x,h.z)+.05,pulse=1+.05*Math.sin(now/170)
    put(blobs,null,h.x,y,h.z,.5,.5,.5,-Math.PI/2)
    put(rings,'#1b0b33',h.x,y+.005,h.z,.55*pulse,.55*pulse,.55,Math.PI/2)
    put(rings,c,h.x,y+.02,h.z,.55*pulse,.55*pulse,1.2,Math.PI/2)
    put(dots,'#ffffff',h.x,y+.03,h.z,.085)
    for(let dy=h.y-1.3;dy>y+.12;dy-=.3)put(dots,c,h.x,dy,h.z,.047)
   }
   proj.set(h.x,h.y+.5,h.z).project(camera)
   label(p.slot,(proj.x+1)*width/2,(1-proj.y)*height/2)
  }
  for(const mesh of claws)flush(mesh)

  confetti.count=0
  for(let i=bits.length-1;i>=0;i--){
   const b=bits[i]
   b.life-=dt;b.vy-=11*dt;b.x+=b.vx*dt;b.y+=b.vy*dt;b.z+=b.vz*dt
   if(b.life<=0){bits.splice(i,1);continue}
   put(confetti,b.c,b.x,b.y,b.z,.11,.025,.17,b.spin*b.life,b.spin*b.life*1.7,0)
  }
  flush(confetti)
  renderer.info.reset();renderer.render(scene,camera)
 }
 function screen(x,y,z){
  proj.set(x,y,z).project(camera)
  return [(proj.x+1)*width/2,(1-proj.y)*height/2]
 }
 return {draw,push,burst,screen,stats:()=>({calls:renderer.info.render.calls,tris:renderer.info.render.triangles})}
}
