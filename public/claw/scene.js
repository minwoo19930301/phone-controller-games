import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {finish,environment} from './finish.js'
import { toys, motion, holeX, holeZ, clamp, nearest } from './machine.mjs'

const ball=new T.SphereGeometry(1,18,12), tube=new T.CylinderGeometry(1,1,1,20), cube=new T.BoxGeometry()
const loop=new T.TorusGeometry(1,.055,8,48), point=new T.ConeGeometry(1,1,8)
const {plush:fur,plastic,chrome,felt,glass}=finish()
const lit=new T.MeshBasicMaterial({toneMapped:false})
// 상자는 크기마다 모서리를 둥글린 도형을 만들어 두고 다시 씁니다(모서리에 하이라이트가 맺힙니다).
const boxes=new Map()
function rounded(w,h,d){
 const key=w+','+h+','+d
 let g=boxes.get(key)
 if(!g)boxes.set(key,g=new RoundedBoxGeometry(w,h,d,2,Math.min(.05,Math.min(w,h,d)*.35)))
 return g
}
const color=new T.Color(), temp=new T.Object3D(), proj=new T.Vector3()
const ease=v=>{v=clamp(v,0,1);return v*v*(3-2*v)}
const mix=(a,b,r)=>a+(b-a)*r
function shadowTexture(){
 const canvas=document.createElement('canvas')
 canvas.width=canvas.height=128
 const c=canvas.getContext('2d'),g=c.createRadialGradient(64,64,2,64,64,63)
 g.addColorStop(0,'#291238ef');g.addColorStop(.52,'#2c163db0');g.addColorStop(1,'#25153500')
 c.fillStyle=g;c.fillRect(0,0,128,128)
 return new T.CanvasTexture(canvas)
}
const shade=new T.MeshBasicMaterial({map:shadowTexture(),transparent:true,depthWrite:false,opacity:.8,toneMapped:false})
// Submit one instanced draw per geometry/material. Only moving parts change on each frame.
function batch(scene){
 const pools=new Map(),parent=new T.Object3D()
 function root(x=0,y=0,z=0,rx=0,ry=0,rz=0,scale=1){
  parent.position.set(x,y,z);parent.rotation.set(rx,ry,rz,'YXZ');parent.scale.setScalar(scale);parent.updateMatrix()
 }
 root()
 function put(geom,m,c,x,y,z,w,h=w,d=w,rx=0,ry=0,rz=0){
  const key=geom.id+'/'+m.id
  let mesh=pools.get(key)
  if(!mesh){
   mesh=new T.InstancedMesh(geom,m,geom===ball?2000:450)
   mesh.frustumCulled=false;mesh.count=0;scene.add(mesh);pools.set(key,mesh)
  }
  temp.position.set(x,y,z);temp.rotation.set(rx,ry,rz,'YXZ');temp.scale.set(w,h,d)
  temp.updateMatrix()
  mesh.setMatrixAt(mesh.count,temp.matrix.premultiply(parent.matrix))
  mesh.setColorAt(mesh.count++,color.set(c))
 }
 return {put,root,begin(){root();for(const mesh of pools.values())mesh.count=0},
  end(){for(const mesh of pools.values()){mesh.instanceMatrix.needsUpdate=true;mesh.instanceColor.needsUpdate=true}}}
}
function plush(b,t,x,y,z,tilt=0,size=1){
 const {body:f,detail:a,id}=toys[t.kind],panda=id==='panda',frog=id==='frog',duck=id==='duck'
 const ink='#261835',white='#fffdf3'
 b.root(x,y+.49*size,z,-.72+tilt,t.rotation,tilt*.38,size)
 const oval=(c,...args)=>b.put(ball,fur,c,...args)
 const bead=(c,...args)=>b.put(ball,plastic,c,...args)
 oval(f,0,-.18,0,.329,.282,.292)
 oval(panda?white:a,0,-.213,.163,.237,.186,.149)
 oval(f,0,.09,0,.427,.361,.372)
 for(const s of [-1,1]){
  const trim=panda?a:f
  oval(duck?a:trim,s*.188,-.324,.157,.129,.107,.156)
  oval(trim,s*.31,-.136,.061,.119,.167,.139,0,0,s*.47)
  if(id==='bun'){
   oval(f,s*.174,.498,0,.111,.25,.102,0,0,-s*.21)
   oval('#ffe6df',s*.18,.528,.042,.068,.169,.072,0,0,-s*.21)
  }else if(id==='kitty'){
   b.put(point,fur,f,s*.263,.369,0,.181,.318,.193,0,0,-s*.32)
   b.put(point,fur,'#ffbccc',s*.265,.374,.08,.093,.208,.103,0,0,-s*.32)
  }else if(!duck){
   oval(trim,s*.269,.326,0,.146,.147,.126)
   if(!frog&&!panda)oval(a,s*.269,.332,.054,.101,.095,.091)
  }
  const ex=s*(frog?.25:.168),ey=frog?.36:.112,ez=frog?.17:.342
  if(panda)oval(a,ex,ey,.301,.108,.114,.071,0,0,-s*.32)
  if(frog)oval(white,ex,ey,.126,.088,.082,.067)
  bead(ink,ex,ey,panda?.357:ez,.044,.056,.044)
  b.put(ball,lit,white,ex-.015,ey+.022,(panda?.357:ez)+.037,.014)
  oval('#ff8699',s*.255,.031,.283,.063,.035,.028,0,s*.63)
 }
 if(duck){
  oval(a,0,.024,.37,.122,.06,.084);oval('#ffeb75',-.016,.446,0,.062,.093,.077,0,0,.42)
 }else{
  if(!frog){
   oval(panda?white:a,0,.002,.354,.126,.089,.053)
   bead(ink,0,.036,.406,.043,.028,.022)
  }
  for(const s of [-1,1])oval(ink,s*.03,frog?.062:-.013,frog?.369:.406,.039,.01,.01,0,0,s*.3)
 }
 if(id==='star'){
  b.put(tube,chrome,'#ffb21e',0,.47,.005,.172,.12,.172)
  for(const s of [-1,0,1]){
   b.put(point,chrome,'#ffd23a',s*.109,.567,0,.088,s?.184:.266,.114,0,0,-s*.2)
   oval('#fff7a9',s*.134,s?.655:.71,0,.034)
  }
  bead('#ec286d',0,.493,.172,.053,.057,.03)
 }
}
function cabinet(b){
 const rose='#f56395',mint='#32d2cb',wall='#9c77d6',navy='#403174',cream='#fff1ce'
 const box=(c,x,y,z,w,h,d,m=plastic)=>b.put(rounded(w,h,d),m,c,x,y,z,1,1,1)
 box(navy,0,-.62,.43,12.34,1.09,7.69)
 box(mint,0,-.21,.43,12.43,.18,7.72)
 box(wall,0,-.074,0,11.62,.14,5.8,felt)
 box('#7460bb',0,.85,-3.12,12.3,2.25,.35)
 for(let i=-11;i<=11;i++){
  box(i%2?'#9d86e0':'#baa6fb',i*.52,.98,-2.91,.518,1.96,.044)
  b.put(ball,plastic,i%2?cream:'#ffc5de',i*.52,1.84,-2.83,.32,.32,.15)
  b.put(ball,lit,'#fff9bf',i*.52,1.84,-2.66,.078)
 }
 box(rose,0,2.11,-2.94,12.56,.17,.6)
 box(cream,0,1.42,-2.822,11.98,.052,.1)
 box(rose,0,0,3.6,12.35,.14,1.48)
 box(cream,0,.088,2.867,12.32,.159,.15)
 for(const s of [-1,1]){
  box(mint,s*5.96,.18,.4,.43,.66,7.32)
  box(cream,s*5.96,.525,.4,.32,.038,7.01)
  box(rose,s*5.96,1.11,-2.88,.54,2.22,.62)
  b.put(ball,chrome,'#ffc24d',s*5.96,2.24,-2.88,.27)
  for(let i=0;i<13;i++){
   b.put(tube,chrome,'#ffd36b',s*5.96,.55,i*.48-2.28,.135,.04,.135)
   b.put(ball,lit,i%2?'#fffbce':'#fff7fb',s*5.96,.575,i*.48-2.28,.096)
  }
  // 옆 유리판과 크롬 난간
  b.put(cube,glass,'#ffffff',s*6.14,.98,.42,.035,1.02,6.3)
  b.put(tube,chrome,'#ffffff',s*6.14,1.5,.42,.038,6.34,.038,Math.PI/2)
  for(const z of [-2.73,3.57])b.put(tube,chrome,'#ffffff',s*6.14,.93,z,.048,1.18,.048)
  b.put(tube,chrome,'#f4f7ff',s*4.35,.11,holeZ,.702,.123,.702)
  b.put(tube,chrome,'#ffc648',s*4.35,.18,holeZ,.636,.082,.636)
  b.put(tube,plastic,navy,s*4.35,.229,holeZ,.544,.031,.544)
  b.put(loop,lit,'#fffecb',s*4.35,.245,holeZ,.562,.562,.5,Math.PI/2)
 }
 for(let j=-5;j<=5;j++)b.put(ball,lit,cream,j*.554,.073,3.58,.139,.049,.139)
 box('#b05493',0,.042,4.333,12.39,.186,.17)
 // 앞 유리: 인형을 가리지 않게 투출구 앞 낮은 판으로 둡니다.
 b.put(cube,glass,'#ffffff',0,.33,4.3,12.3,.42,.03)
 b.put(tube,chrome,'#ffffff',0,.555,4.3,.034,12.34,.034,0,0,Math.PI/2)
 b.end()
}
function crane(b,x,y,z,c,grip,small=false){
 const steel='#aebfda',ink='#38274d'
 b.root(x,y,z,0,0,0,small?.8:1)
 b.put(tube,chrome,"#877699",0,3.05,0,.012,6.1,.012)
 b.put(tube,chrome,steel,0,.175,0,.128,.185,.128)
 b.put(tube,chrome,ink,0,.116,0,.22,.074,.22)
 b.put(tube,plastic,c,0,0,0,.248,.169,.248)
 b.put(tube,lit,'#fff5cd',0,-.023,0,.25,.026,.25)
 for(let i=0;i<3;i++){
  const theta=i*Math.PI*2/3+.5,dx=Math.sin(theta),dz=Math.cos(theta)
  const mid=.548-.23*grip,tip=mid+.114-.263*grip
  function arm(x1,y1,x2,y2){
   const r=(x1+x2)/2
   b.put(cube,chrome,steel,r*dx,(y1+y2)/2,r*dz,.089,Math.hypot(x2-x1,y2-y1),.071,Math.atan2(x1-x2,y1-y2),theta)
  }
  arm(.149,-.047,mid,-.36);arm(mid,-.36,tip,-.757)
  b.put(ball,chrome,ink,dx*mid,-.36,dz*mid,.078)
  b.put(ball,plastic,c,dx*tip,-.757,dz*tip,.062,.094,.062)
 }
}
export function createScene(canvas){
 const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.1,60)
 const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true})
 renderer.setPixelRatio(Math.min(1.65,devicePixelRatio))
 renderer.toneMapping=T.NeutralToneMapping
 scene.environment=environment(renderer)
 scene.environmentIntensity=.5
 // scene.environment 를 쓰면 재질별 envMapIntensity 가 무시되어, 반사가 필요한 재질은 envMap 을 직접 겁니다.
 chrome.envMap=glass.envMap=scene.environment
 chrome.envMapIntensity=1.25;glass.envMapIntensity=1.4
 renderer.info.autoReset=false
 scene.add(new T.HemisphereLight(0xfffaff,0xffb7eb,1.05))
 const key=new T.DirectionalLight(0xfff6e5,1.75),rim=new T.DirectionalLight(0xbaf7ff,1.9)
 key.position.set(-4,9,6);rim.position.set(2,5,-6);scene.add(key,rim)
 cabinet(batch(scene))
 const still=batch(scene),active=batch(scene)
 let width,height,version=-1,last=null
 function draw(game,phase,palette,label){
  if(width!==innerWidth||height!==innerHeight){width=innerWidth;height=innerHeight;renderer.setSize(width,height,false)}
  const lobby=phase==='lobby',time=performance.now()/1000,ratio=width/height
  const half=lobby?Math.min(4.6,6/ratio):Math.max(4.86,6.56/ratio)
  camera.left=-half*ratio;camera.right=half*ratio;camera.top=half;camera.bottom=-half
  camera.position.set(lobby?5:0,lobby?10:17,lobby?14:11)
  camera.lookAt(lobby?-1.15:0,lobby?.91:.64,lobby?0:.1)
  camera.updateProjectionMatrix();camera.updateMatrixWorld()
  if(last!==game||version!==game.version){
   version=game.version;last=game;still.begin()
   for(const t of game.prizes){
    if(t.held||t.hidden)continue
    still.root()
    still.put(cube,shade,'#ffffff',t.x,.01,t.z,1.33,.002,1.37)
    plush(still,t,t.x,0,t.z)
   }
   still.end()
  }
  active.begin()
  if(lobby){
   const x=1.32+.64*Math.sin(time*.77),y=3.27+.12*Math.sin(2*time)
   crane(active,x,y,1.7,'#ff467f',1)
   plush(active,{kind:0,rotation:.32},x,y-1.18,1.7,.17+.12*Math.sin(time*2),1.09)
  }else{
   for(const p of game.players.values()){
    const g=p.grab,t=g?game.time-g.at:-1,prize=g?.prize,c=palette(p.slot),many=game.players.size>6
    const {grip,lift,carry,fall,win,release,end}=motion
    const closed=ease((t-grip+.09)/.28)-ease((t-fall+.04)/.18)
    const travel=prize?ease((t-carry)/(fall-carry))-ease((t-release)/(end-release)):0
    const down=ease(t/grip)-ease((t-lift)/(carry-lift))
    const x=mix(p.x,holeX(p.x),travel),z=mix(p.z,holeZ,travel)
    const y=mix(many?1.62:1.94,many?.888:1.02,down)+(prize?.72:0)*(1-down)*ease((end-t)/.6)
    active.root()
    if(!g||!g.claimed){
     active.put(loop,lit,c,x,.34,z,.56,.56,.59,Math.PI/2)
     if(nearest(game.prizes,p))active.put(loop,lit,'#fffed8',x,.33,z,.62,.62,.39,Math.PI/2)
    }
    crane(active,x,y,z,c,closed,many)
    if(prize&&t<win){
     const centering=ease((t-grip)/.17),drop=clamp((t-fall)/(win-fall),0,1)
     plush(active,prize,mix(prize.x,x,centering),Math.max(0,y-(many?.888:1.02))*(1-drop*drop),
       mix(prize.z,z,centering),.17*Math.sin(travel*Math.PI*2),1-drop**4)
    }
    proj.set(x,y+.36,z).project(camera)
    label(p.slot,(proj.x+1)*width/2,(1-proj.y)*height/2)
   }
  }
  active.end();renderer.info.reset();renderer.render(scene,camera)
 }
 window.__claw={stats:()=>({calls:renderer.info.render.calls,tris:renderer.info.render.triangles})}
 return draw
}
