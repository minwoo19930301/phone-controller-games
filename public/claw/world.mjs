// 물리 세계. 큰 화면과 node 테스트가 같은 코드를 씁니다(화면 객체도 시간 함수도 없음).
// R 은 초기화가 끝난 rapier 모듈입니다. 같은 seed 와 같은 입력이면 결과가 같습니다.
import {BOX,CHUTE_Z,OPEN,SHUT,timing,speeds,toys,levels,clamp,random,planGrip,gripAt,angleAt,fellThrough,creditFor,slipKind,swingStep,inTrough} from './rules.mjs'

export const STEP=1/60
export const PIVOT=.24,KNEE=[.50,-.56],TIP=[.04,-1.16],ARM=.07
export const TARGET=90
// 레일에 있을 때는 살짝 오므려 둡니다. 14개가 함께 떠 있어도 덜 가립니다.
export const IDLE=-.08
const HOVER=BOX.rail
const G_STATIC=1,G_PRIZE=2,G_CLAW=4
const groups=(member,filter)=>(member<<16)|filter
const aimLimit={x:BOX.w/2-.55,z0:-BOX.d/2+.55,z1:BOX.d/2-.45}

function axisQuat(ax,ay,az,angle){
 const s=Math.sin(angle/2)
 return {x:ax*s,y:ay*s,z:az*s,w:Math.cos(angle/2)}
}
// +y 를 (x,y,z) 방향으로 돌리는 회전
function upTo(x,y,z){
 const n=Math.hypot(x,y,z),ux=x/n,uy=y/n,uz=z/n
 const q={x:uz,y:0,z:-ux,w:1+uy},m=Math.hypot(q.x,q.z,q.w)||1
 return {x:q.x/m,y:0,z:q.z/m,w:q.w/m}
}

export function createWorld(R,{slots=[],duration=90,seed=1,level='normal',fill=TARGET}={}){
 const world=new R.World({x:0,y:-19,z:0})
 world.timestep=STEP
 world.integrationParameters.numSolverIterations=6
 const rand=random(seed),spawnRand=random(seed^0x9e3779b9)
 const L=levels[level]||levels.normal
 const players=new Map(),prizes=[],events=[]
 const tops=[],doubts=[]
 let clock=0,over=false,nextId=1,accumulator=0,frameNo=0,spawnAt=0

 function fixed(hx,hy,hz,x,y,z,friction=.75){
  world.createCollider(R.ColliderDesc.cuboid(hx,hy,hz).setTranslation(x,y,z).setFriction(friction)
   .setCollisionGroups(groups(G_STATIC,G_PRIZE|G_CLAW)))
 }
 const {w:W,d:D,wall,trough}=BOX
 fixed(W/2,.6,D/2,0,-.6,0)
 fixed(.2,4,D/2+trough,-W/2-.2,2,trough/2)
 fixed(.2,4,D/2+trough,W/2+.2,2,trough/2)
 fixed(W/2,4,.2,0,2,-D/2-.2)
 fixed(W/2,wall/2,.09,0,wall/2,D/2-.09,.55)
 fixed(W/2,4,.2,0,2,D/2+trough+.2,.2)

 function pickKind(){
  const stars=prizes.filter(p=>p.kind===6).length
  const total=toys.reduce((s,t,i)=>s+(i===6&&stars>=4?0:t.w),0)
  let n=spawnRand()*total
  for(let i=0;i<toys.length;i++){
   n-=i===6&&stars>=4?0:toys[i].w
   if(n<=0)return i
  }
  return 0
 }
 function spawn(x,y,z,kind=pickKind(),yaw=spawnRand()*6.283,tilt=(spawnRand()-.5)*1.3){
  const t=toys[kind]
  const a=axisQuat(0,1,0,yaw),b=axisQuat(1,0,0,tilt)
  const q={w:a.w*b.w,x:a.w*b.x,y:a.y*b.w,z:-a.y*b.x}
  const body=world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x,y,z).setRotation(q)
   .setLinearDamping(.12).setAngularDamping(1.6))
  for(const part of t.parts){
   const c=part.b?R.ColliderDesc.ball(part.b):R.ColliderDesc.roundCuboid(part.r[0]-part.round,part.r[1]-part.round,part.r[2]-part.round,part.round)
   world.createCollider(c.setTranslation(0,part.y,0).setDensity(part.d*1.05).setFriction(t.f).setRestitution(.04)
    .setCollisionGroups(groups(G_PRIZE,G_STATIC|G_PRIZE|G_CLAW)),body)
  }
  const prize={id:nextId++,kind,body,by:0,byAt:-99,near:-99}
  prizes.push(prize)
  return prize
 }

 // 처음 더미: 뒤에서부터 채우고, 앞벽 가까이 세 곳에는 납작한 쿠션 탑을 세워 둡니다.
 function initialPile(){
  const cols=12,rows=5,towers=[-3.9,0,3.9]
  const spot=(r,c,y)=>spawn((c+.5)*(W-.3)/cols-(W-.3)/2+(spawnRand()-.5)*.2,y+spawnRand()*.2,-D/2+.55+r*1.02+(spawnRand()-.5)*.2)
  const front=[0,1,2,3,4,5,6,7,8,9,10,11].filter(c=>towers.every(x=>Math.abs((c+.5)*(W-.3)/cols-(W-.3)/2-x)>.95))
  for(let i=0;i<fill-9-front.length;i++){
   const layer=Math.floor(i/(cols*rows)),n=i%(cols*rows)
   spot(layer?Math.floor(n/cols)%3:Math.floor(n/cols),n%cols,.55+layer*1.25)
  }
  for(const c of front)spot(5,c,.55)
  for(let i=0;i<100;i++)world.step()
  // 둥근 공 모양은 굴러서 탑에는 납작한 쿠션과 네모 인형만 씁니다.
  for(const x of towers){
   const at=x+(spawnRand()-.5)*.5,z=D/2-.62,turn=()=>(spawnRand()-.5)*.24
   spawn(at,.25,z,4,turn(),0)
   spawn(at+(spawnRand()-.5)*.08,.74,z,4,turn(),0)
   tops.push(spawn(at+(spawnRand()-.5)*.08,1.31,z,3,turn(),0).id)
  }
  for(let i=0;i<130;i++)world.step()
  // 벽을 넘어간 것은 빼고 시작합니다.
  for(let i=prizes.length-1;i>=0;i--)if(inTrough(prizes[i].body.translation().z))remove(prizes[i])
 }
 function remove(prize){
  world.removeRigidBody(prize.body)
  prizes.splice(prizes.indexOf(prize),1)
  for(const p of players.values()){
   if(p.held===prize)p.held=null
  }
 }

 function makeClaw(p){
  const {x,z}=p
  p.head=world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(x,HOVER,z))
  p.hub=world.createCollider(R.ColliderDesc.cylinder(.13,.23).setFriction(.5)
   .setCollisionGroups(groups(G_CLAW,G_PRIZE)),p.head)
  p.prongs=[0,1,2].map(j=>{
   // 갈퀴 하나가 뒤를 향하게 두어 화면에서 셋이 모두 보입니다.
   const a=j*Math.PI*2/3+Math.PI,dx=Math.sin(a),dz=Math.cos(a)
   const body=world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x+dx*PIVOT,HOVER,z+dz*PIVOT)
    .setGravityScale(0).setCanSleep(false).setCcdEnabled(false))
   const cols=[[[0,0],KNEE],[KNEE,TIP]].map(([[r1,y1],[r2,y2]])=>{
    const len=Math.hypot(r2-r1,y2-y1)
    return world.createCollider(R.ColliderDesc.capsule(len/2,ARM)
     .setTranslation(dx*(r1+r2)/2,(y1+y2)/2,dz*(r1+r2)/2)
     .setRotation(upTo(dx*(r2-r1),y2-y1,dz*(r2-r1)))
     .setFriction(.95).setDensity(7).setCollisionGroups(groups(G_CLAW,G_PRIZE|G_STATIC)),body)
   })
   const joint=world.createImpulseJoint(R.JointData.revolute({x:dx*PIVOT,y:0,z:dz*PIVOT},{x:0,y:0,z:0},{x:dz,y:0,z:-dx}),p.head,body,true)
   joint.setContactsEnabled(false)
   joint.setLimits(OPEN-.12,SHUT+.06)
   joint.configureMotorModel(R.MotorModel.ForceBased)
   return {body,joint,dx,dz,cols}
  })
  motor(p,IDLE,9)
 }
 function motor(p,angle,torque){
  if(p.angle===angle&&Math.abs(p.torque-torque)<.05)return
  p.angle=angle;p.torque=torque
  for(const q of p.prongs){
   q.joint.configureMotorPosition(angle,torque*5,torque*.55)
   q.joint.setMotorMaxForce(torque)
  }
 }
 function add(slot){
  if(over||players.has(slot))return false
  const i=players.size,order=[6,2,10,4,8,0,12,5,9,3,11,1,7,13]
  const n=order[i%14]
  const p={slot,x:-5.1+n*(10.2/12)-(n>12?5:0),z:n%2?-.3:1.1,score:0,count:0,tries:0,
   dx:0,dz:0,vx:0,vz:0,sx:0,sz:0,svx:0,svz:0,y:HOVER,last:clock,phase:'aim',t:0,held:null,plan:null,angle:null,torque:0,progress:0}
  p.x=clamp(p.x,-aimLimit.x,aimLimit.x)
  players.set(slot,p);makeClaw(p)
  return true
 }
 function move(slot,x=0,z=0){
  const p=players.get(slot)
  if(!p||over||clock>=duration||!Number.isFinite(x)||!Number.isFinite(z))return
  const m=Math.max(1,Math.hypot(x,z))
  p.dx=x/m;p.dz=z/m;p.last=clock
 }
 function drop(slot){
  const p=players.get(slot)
  if(!p||p.phase!=='aim'||clock>=duration||over)return false
  p.tries++
  p.phase='down';p.t=0;p.dx=p.dz=p.vx=p.vz=0
  p.home={x:p.x,z:p.z};p.plan=planGrip(L,rand);p.held=null;p.gripped=false;p.floor=1.3
  events.push({type:'down',slot})
  return true
 }
 // 시험용: 레일을 곧바로 원하는 곳에 둡니다(흔들림 없음).
 function aim(slot,x,z){
  const p=players.get(slot)
  if(!p||p.phase!=='aim')return
  p.x=clamp(x,-aimLimit.x,aimLimit.x);p.z=clamp(z,aimLimit.z0,aimLimit.z1)
  p.sx=p.sz=p.svx=p.svz=p.vx=p.vz=0
  p.head.setTranslation({x:p.x,y:HOVER,z:p.z},true)
  for(const q of p.prongs){
   q.body.setTranslation({x:p.x+q.dx*PIVOT,y:HOVER,z:p.z+q.dz*PIVOT},true)
   q.body.setRotation({x:0,y:0,z:0,w:1},true)
   q.body.setLinvel({x:0,y:0,z:0},true);q.body.setAngvel({x:0,y:0,z:0},true)
  }
 }

 // 집게 아래 더미의 높이. 화면의 그림자와 내려가는 깊이가 같은 값을 씁니다.
 const probeBall=new R.Ball(.2),noTurn={x:0,y:0,z:0,w:1},down={x:0,y:-1,z:0}
 function surface(x,z){
  const hit=world.castShape({x,y:HOVER,z},noTurn,down,probeBall,0,HOVER+.2,true,undefined,groups(G_CLAW,G_PRIZE))
  return hit?Math.max(0,HOVER-hit.time_of_impact-.2):0
 }

 // 갈퀴 사이에 들려 있는 인형
 function cradled(p){
  const h=p.head.translation()
  let best=null,d=.78
  for(const prize of prizes){
   const v=prize.body.translation()
   if(v.y<h.y-1.75||v.y>h.y+.1||v.y<.95)continue
   const r=Math.hypot(v.x-h.x,v.z-h.z)
   if(r<d){d=r;best=prize}
  }
  return best
 }
 function mark(prize,slot){
  prize.by=slot;prize.byAt=clock
 }
 // 갈퀴나 몸통이 닿은 인형, 그리고 그 인형에 밀린 인형까지 임자를 적습니다.
 function touches(){
  const byHandle=new Map()
  for(const prize of prizes)for(let i=0;i<prize.body.numColliders();i++)byHandle.set(prize.body.collider(i).handle,prize)
  for(const p of players.values()){
   if(p.phase==='aim'||p.phase==='back')continue
   for(const c of [p.hub,...p.prongs.flatMap(q=>q.cols)])world.contactPairsWith(c,other=>{
    const prize=byHandle.get(other.handle)
    if(prize)mark(prize,p.slot)
   })
  }
  for(const prize of prizes){
   if(clock-prize.byAt>3||prize.body.isSleeping())continue
   const v=prize.body.linvel()
   if(v.x*v.x+v.y*v.y+v.z*v.z<.5)continue
   for(let i=0;i<prize.body.numColliders();i++)world.contactPairsWith(prize.body.collider(i),other=>{
    const next=byHandle.get(other.handle)
    if(next&&next!==prize&&next.byAt<prize.byAt-.5)mark(next,prize.by),next.byAt=prize.byAt
   })
  }
 }

 function enter(p,phase){p.phase=phase;p.t=0}
 function lose(p,phase){
  const prize=p.held
  p.held=null
  if(!prize)return
  p.lost={prize,at:clock}
  const z=prize.body.translation().z
  if(inTrough(z))return
  const kind=slipKind(phase,p.progress,z)
  const event={type:kind,slot:p.slot,kind:prize.kind,prize:prize.id}
  if(kind==='close')doubt(prize,event)
  else events.push(event)
 }
 // 벽 가까이에서 놓친 인형은 넘어가서 점수가 되기도 합니다. 안쪽에 멈춘 것을 보고 나서 아깝다고 알립니다.
 function doubt(prize,event){
  if(!doubts.some(d=>d.prize===prize))doubts.push({prize,event,at:clock})
 }
 function settle(){
  for(let i=doubts.length-1;i>=0;i--){
   const {prize,event,at}=doubts[i],age=clock-at
   if(prizes.includes(prize)&&!inTrough(prize.body.translation().z)){
    const v=prize.body.linvel()
    if(age<1.3&&(age<.3||Math.hypot(v.x,v.y,v.z)>.6))continue
    events.push(event)
   }
   doubts.splice(i,1)
  }
 }
 function claw(p){
  p.t+=STEP
  let ax=0,az=0
  if(p.phase==='aim'){
   if(clock-p.last>.32||clock>=duration)p.dx=p.dz=0
   const k=1-Math.exp(-STEP*7),vx=p.vx+(p.dx*speeds.aim-p.vx)*k,vz=p.vz+(p.dz*speeds.aim-p.vz)*k
   ax=(vx-p.vx)/STEP;az=(vz-p.vz)/STEP;p.vx=vx;p.vz=vz
   p.x=clamp(p.x+vx*STEP,-aimLimit.x,aimLimit.x);p.z=clamp(p.z+vz*STEP,aimLimit.z0,aimLimit.z1)
   motor(p,IDLE,9)
  }else if(p.phase==='down'){
   motor(p,OPEN,9)
   const h=p.head.translation()
   if(frameNo%6===0||p.t<STEP*2){
    const top=surface(h.x,h.z)
    p.floor=clamp(top-.2,1.3,HOVER)
   }
   p.y=Math.max(p.floor,p.y-speeds.down*STEP)
   if(p.y<=p.floor+.001)enter(p,'close')
  }else if(p.phase==='close'){
   const k=Math.min(1,p.t/timing.close)
   motor(p,OPEN+(SHUT-OPEN)*k,gripAt(p.plan,'close',p.t))
   if(p.t>=timing.close)enter(p,'hold')
  }else if(p.phase==='hold'){
   motor(p,SHUT,p.plan.full)
   if(p.t>=timing.hold)enter(p,'up')
  }else if(p.phase==='up'){
   motor(p,Math.round(angleAt(p.plan,'up',p.t,L.relax)*40)/40,Math.round(gripAt(p.plan,'up',p.t)*2)/2)
   p.y=Math.min(HOVER,p.y+speeds.up*STEP*Math.min(1,p.t*3))
   if(frameNo%4===0){
    const now=cradled(p)
    if(p.held&&!now)lose(p,'up')
    else if(now){if(!p.held)events.push({type:'grip',slot:p.slot,kind:now.kind,strong:p.plan.strong});p.held=now;p.gripped=true}
   }
   if(p.y>=HOVER-.001){
    if(p.held){enter(p,'travel');p.from={x:p.x,z:p.z};p.progress=0}
    else{if(!p.gripped)events.push({type:'miss',slot:p.slot});enter(p,'back')}
   }
  }else if(p.phase==='travel'){
   motor(p,Math.round(angleAt(p.plan,'travel',p.t,L.relax)*40)/40,Math.round(gripAt(p.plan,'travel',p.t)*2)/2)
   const dist=CHUTE_Z-p.from.z,len=Math.max(.01,dist)
   const k=Math.min(1,p.t*2.2),vz=speeds.travel*k
   az=p.t<.45?speeds.travel*2.2:0
   p.z=Math.min(CHUTE_Z,p.z+vz*STEP);p.progress=1-(CHUTE_Z-p.z)/len
   if(frameNo%4===0){
    const now=cradled(p)
    if(p.held&&!now)lose(p,'travel')
    else if(now)p.held=now
   }
   if(p.z>=CHUTE_Z-.001){az=-speeds.travel*2.5;enter(p,'release')}
  }else if(p.phase==='release'){
   motor(p,p.t<timing.openAt?SHUT:OPEN,p.t<timing.openAt?p.torque:10)
   if(p.t>=timing.release){p.held=null;enter(p,'back')}
  }else if(p.phase==='back'){
   motor(p,p.t<.25?OPEN:IDLE,9)
   p.y=Math.min(HOVER,p.y+speeds.up*STEP)
   const dx=p.home.x-p.x,dz=p.home.z-p.z,d=Math.hypot(dx,dz),go=Math.min(d,speeds.back*STEP)
   if(d>.001){p.x+=dx/d*go;p.z+=dz/d*go}
   if(d<=.02&&p.y>=HOVER-.01&&p.t>.25){enter(p,'aim');p.vx=p.vz=0;events.push({type:'ready',slot:p.slot})}
  }
  ;[p.sx,p.svx]=swingStep(p.sx,p.svx,ax,STEP,L.swing)
  ;[p.sz,p.svz]=swingStep(p.sz,p.svz,az,STEP,L.swing)
  if(p.phase==='down'||p.phase==='close'||p.phase==='hold'){p.svx*=.94;p.svz*=.94}
  p.head.setNextKinematicTranslation({x:clamp(p.x+p.sx,-W/2+.3,W/2-.3),y:p.y,z:clamp(p.z+p.sz,-D/2+.3,D/2+trough-.3)})
 }

 // 빈자리(뒤쪽)를 골라 새 인형을 떨어뜨립니다. 앞쪽에 쌓아 둔 탑은 건드리지 않습니다.
 function refill(){
  if(clock<spawnAt||prizes.length>=fill)return
  let best=null,low=1e9
  for(let i=0;i<8;i++){
   const x=(spawnRand()-.5)*(W-1.4),z=-D/2+.65+spawnRand()*D*.34
   const h=surface(x,z)
   if(h<low){low=h;best={x,z}}
  }
  if(low>1.9)return
  spawn(best.x,3,best.z)
  spawnAt=clock+.45
 }

 function tick(){
  clock+=STEP;frameNo++
  for(const p of players.values())claw(p)
  world.step()
  if(frameNo%5===0)touches()
  for(let i=prizes.length-1;i>=0;i--){
   const prize=prizes[i],v=prize.body.translation()
   if(fellThrough(v.y,v.z)){
    const slot=creditFor(prize,clock),p=players.get(slot)
    if(p&&!over){
     const value=toys[prize.kind].points
     p.score+=value;p.count++
     events.push({type:'win',slot,kind:prize.kind,value,prize:prize.id,x:v.x})
    }
    remove(prize)
   }else if(v.y<-4||Math.abs(v.x)>W||v.z>D/2+trough+1)remove(prize)
   // 벽에 부딪혔다가 안쪽에 남으면 아까운 순간입니다.
   else if(frameNo%6===0&&v.z>D/2-.62&&v.z<D/2+.05&&v.y>wall+.05&&v.y<wall+.9&&clock-prize.byAt<2.5&&clock-prize.near>5){
    const p=players.get(prize.by)
    if(p&&p.held!==prize&&prize.body.linvel().y<-1){prize.near=clock;doubt(prize,{type:'near',slot:p.slot,kind:prize.kind,prize:prize.id})}
   }
  }
  if(frameNo%6===0)settle()
  if(frameNo%12===0&&clock<duration)refill()
  if(clock>=duration&&[...players.values()].every(p=>p.phase==='aim')&&![...prizes].some(q=>inTrough(q.body.translation().z)))over=true
  if(clock>=duration+14)over=true
 }
 function step(dt){
  if(!(dt>0&&Number.isFinite(dt)))return
  accumulator+=Math.min(dt,.1)
  while(accumulator>=STEP-1e-9&&!over){tick();accumulator-=STEP}
 }
 initialPile()
 slots.forEach(add)
 return {players,prizes,events,tops,level:L,world,add,move,drop,aim,step,tick,surface,spawn,remove,cradled,
  free(){world.free()},
  get time(){return clock},get over(){return over},get left(){return Math.max(0,duration-clock)}}
}
