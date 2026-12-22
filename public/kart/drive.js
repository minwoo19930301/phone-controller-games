// Fixed-step, road-relative vehicle simulation. SI units; positive offsets are to the right.
export const LEN=4318, turns=[327,941,1270,2071,2210,2607,2894,3056,3634,3868]
export const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),mix=(a,b,f)=>a+(b-a)*f,wrap=x=>Math.atan2(Math.sin(x),Math.cos(x))
const shifts=[0,89,126,160,202,240,275,307,344]
export class Road{
 constructor(points){
  const n=this.n=points.length,k=n/LEN,at=i=>points[(i+n)%n]
  this.p=points
  for(let i=0;i<n;i++){
   let f=at(i+2),b=at(i-2),p=at(i)
   p.yaw=Math.atan2(f.x-b.x,f.y-b.y);p.pitch=Math.atan((f.z-b.z)*k/4)
  }
  for(let i=0;i<n;i++){
   const p=at(i)
   p.k=wrap(at(i+3).yaw-at(i-3).yaw)*k/6
   p.target=Math.min(93, Math.sqrt(14.1/Math.max(.0015,Math.abs(p.k)-.0038)))
  }
  for(let j=2*n-1;j>=0;j--){
   const p=at(j);p.target=Math.min(p.target,Math.sqrt(at(j+1).target**2+38/k))
  }
 }
 at(d){
  let u=((d%LEN)+LEN)%LEN*this.n/LEN,i=Math.floor(u)%this.n,t=u-Math.floor(u),a=this.p[i],b=this.p[(i+1)%this.n]
  return {x:mix(a.x,b.x,t),y:mix(a.y,b.y,t),z:mix(a.z,b.z,t),w:mix(a.w,b.w,t),yaw:a.yaw+wrap(b.yaw-a.yaw)*t,pitch:mix(a.pitch,b.pitch,t),k:mix(a.k,b.k,t),target:mix(a.target,b.target,t)}
 }
}
// Where a late joiner without a CPU car starts: 9 m behind the trailing car,
// on the same lap count, so it can still finish before the race closes.
export function lateSpot(cars,length=LEN){
 const at=p=>(p.lap-1)*length+p.d
 const tail=cars.reduce((a,b)=>at(b)<at(a)?b:a)
 const total=at(tail)-9
 const lap=Math.max(1,Math.floor(total/length)+1)
 return {d:total-(lap-1)*length,lap,offset:tail.offset>0?-3.4:3.4}
}
// Resolve in road coordinates, using the actual simulation rate of each CPU.
// Race gaps count laps. Bumpers can meet on either side of the timing line.
const progress=p=>(p.lap-1)*LEN+p.d
function impulse(p,x,z){
 const pace=p.pace||1
 const side=p.speed*Math.sin(p.heading)+x/pace
 const forward=Math.max(0,p.speed*Math.cos(p.heading)+z/pace)
 p.speed=Math.min(108,Math.hypot(side,forward))
 p.heading=clamp(Math.atan2(side,forward),-.76,.76)
}
export function updatePack(cars,dt){
 const events=[],running=cars.filter(p=>!p.done)
 const lead=Math.max(...running.map(progress))
 for(const p of cars){
  const gap=lead-progress(p)
  p.catchup=p.done||p.slow||p.grass?0:clamp((gap-4)/110,0,1)
  p.bump=Math.max(0,p.bump-2.8*dt)
 }
 for(let i=0;i<running.length;i++)for(let j=i+1;j<running.length;j++){
  const a=running[i],b=running[j]
  const x=b.offset-a.offset,z=(b.d-a.d+1.5*LEN)%LEN-LEN*.5
  // Rounded bumpers, 2.04 m wide by 5.1 m long. Test the approaching
  // velocity as well so even a boosted kart cannot skip through a slower one.
  const ox=Math.abs(x)-1.14,oz=Math.abs(z)-4.2
  const dx=Math.max(0,ox),dz=Math.max(0,oz),r=Math.hypot(dx,dz)
  const gap=r+Math.min(0,Math.max(ox,oz))-.9
  if(gap>.36){a.contacts.delete(b);b.contacts.delete(a)}
  if(gap>1.5)continue
  const nx=(Math.sign(x)||1)*(r?dx/r:+(ox>=oz))
  const nz=Math.sign(z)*(r?dz/r:+(oz>ox))
  const av=a.speed*(a.pace||1),bv=b.speed*(b.pace||1)
  const close=nx*(av*Math.sin(a.heading)-bv*Math.sin(b.heading))+
              nz*(av*Math.cos(a.heading)-bv*Math.cos(b.heading))
  if(gap>Math.max(0,close*dt))continue
  if(gap<0){
   a.offset+=nx*gap*.5;b.offset-=nx*gap*.5
   // Apply forward separation inside step to preserve gate and lap timing.
   const front=z>0?b:a
   front.nudge=Math.max(front.nudge,-gap*Math.abs(nz))
  }
  if(close<=0)continue
  const hit=close>1&&!a.contacts.has(b)
  const force=close*(hit?.64:.5)
  // A small side kick lets drivers break out of a nose-to-tail queue.
  const side=nx*force+(hit?Math.sign(x||z)*Math.abs(nz)*Math.min(3.8,.2*close):0)
  impulse(a,-side,-nz*force)
  impulse(b,side,nz*force)
  if(hit){
   a.contacts.add(b);b.contacts.add(a)
   const intensity=clamp(.22+close*.052,0,1)
   a.bump=Math.max(a.bump,intensity);b.bump=Math.max(b.bump,intensity)
   events.push({a,b,intensity})
  }
 }
 return events
}
export class Drive{
 constructor(road,assist=true,tuning={}){
  this.tune=tuning
  Object.assign(this,{item:'',autoDelay:0,boost:0,shield:0,slow:0,effect:'',blocked:0,pulse:0,pickup:0,
   drifting:false,charge:0,slip:0,driftBoost:0,driftHold:0,
   catchup:0,bump:0,nudge:0,contacts:new Set()})
  Object.assign(this,{road,assist,d:-11,offset:3.94,steer:0,heading:0,speed:0,gear:1,rpm:3600,brake:0,throttle:0,kerb:false,grass:false,lateral:0,roll:0,spin:0,shift:0,clock:0,lap:1,last:0,sector:1,splits:[],stiffness:0})
 }
 step(dt,gas,brake,turn,demo=false){
  const f=this.road.at(this.d),v=this.speed,v2=v*v,assisted=this.assist||demo
  this.grass=Math.abs(this.offset)>f.w+.8
  this.kerb=!this.grass&&Math.abs(this.offset)>f.w-.82
  const grip=(16.2+.0046*v2)*(this.tune.grip??1)*(this.grass?.52:this.kerb?.9:1)
  const fast=clamp((v-30)/48,0,1)
  if(demo){turn=0;gas=1;brake=0}
  // The pedal initiates oversteer only on a deliberate turn, never from automatic braking.
  // Heading is the velocity vector. Slip is the angle of the chassis relative to it.
  this.boost=Math.max(0,this.boost-dt);this.driftBoost=Math.max(0,this.driftBoost-dt)
  this.shield=Math.max(0,this.shield-dt);this.slow=Math.max(0,this.slow-dt)
  this.blocked=Math.max(0,this.blocked-dt)
  this.pickup=Math.max(0,this.pickup-dt);this.pulse=Math.max(0,this.pulse-dt)
  const active=this.drifting
  // A smaller steering input is deliberate at speed. Bridge brief neutral
  // samples from a phone or keyboard as the driver unwinds the wheel.
  const steering=Math.abs(turn)>(active?.1:.25-.1*fast)
  this.driftHold=steering?.14:Math.max(0,this.driftHold-dt)
  this.drifting=!!brake&&!demo&&!this.grass&&v>(active?8:10)&&(steering||active&&this.driftHold>0)
  if(this.drifting){
   brake=.14+.25*fast
   if(steering)this.charge=Math.min(1,this.charge+dt*(.64+.6*Math.abs(turn)+.38*fast))
  }else{
   if(active&&!brake&&!this.grass&&v>=8&&this.charge>=.36&&!this.slow){
    this.driftBoost=.3+this.charge*1.06
    this.boost=Math.max(this.boost,this.driftBoost)
   }
   this.charge=0
  }
  const driftTurn=turn+Math.sign(turn)*(1-Math.abs(turn))*.2*fast
  this.slip=mix(this.slip,this.drifting?driftTurn*(.29+.11*this.charge):0,1-Math.exp(-dt*(this.drifting?12:6)))
  const bonus=this.grass||this.slow?0:this.catchup
  const limit=this.road.at(this.d+v*(this.drifting?.28:.19)).target
  const target=limit*(limit<65?Math.sqrt(this.tune.grip??1):1+((this.tune.top??1)-1)*clamp((limit-65)/28,0,1))+bonus*clamp((limit-64)*.22,0,6)
  const boosted=this.boost>0&&!brake&&!this.slow&&!this.grass
  if(boosted)gas=1
  if(assisted&&v>target-.5&&(gas||this.drifting)){
   gas*=clamp(target-v,0,1)
   brake=Math.max(brake,clamp((v-target+.42)*.73,0,1))
  }
  this.throttle=mix(this.throttle,brake?0:gas,dt*12);this.brake=mix(this.brake,brake,dt*17)
  this.shift-=dt
  const surge=boosted&&(!assisted||v<target-2||target>=92)?10.8:0
  const drag=this.slow>0?Math.min(11,v*.53):0
  const slideAssist=this.drifting&&assisted
  const trailBrake=slideAssist?clamp((v-target-6)*.65,0,24):0
  const power=mix(this.tune.power??1,(this.tune.top??1)**3,clamp((v-48)/34,0,1))
  const engine=power*this.throttle*(1+.19*bonus)*Math.min(13.5,880/Math.max(v,30))*(this.shift>0?.22:1)
  // Rolling resistance on grass rises with speed. Leave enough traction
  // to steer back under power, even from well beyond the kerbs.
  const resistance=this.grass?4+.56*v+.004*v2:this.kerb?1.3:0
  const accel=surge-drag-trailBrake+engine-(.49+.00104*v2+(1-this.throttle)*2.6)
   -this.brake*(24+.00395*v2)-9.81*Math.sin(f.pitch)-resistance
  this.speed=clamp(v+accel*dt,0,Math.max(boosted?103:95*(this.tune.top??1)+6*bonus,v-6*dt))
  this.stiffness+=((turn-this.steer)*240-29*this.stiffness)*dt;this.steer+=this.stiffness*dt
  // Help the tyres follow the bend only when the driver steers into it.
  // Keep extra grip out of the steering gain to avoid a sudden snap inside.
  const bite=slideAssist&&turn*f.k>0?clamp((Math.abs(f.k)*v2-grip)*.8,0,2*grip):0
  const maxAccel=Math.min(grip,v2*.132),sideSpeed=v*Math.sin(this.heading)
  const centering=demo||this.grass?2.75:1.35+(slideAssist?2.8*fast:0)
  const help=assisted?f.k*v2*(demo||slideAssist?1:.86)-this.offset*centering:0
  // Rear tyres lose lateral damping while sliding. Countersteering recovers grip smoothly.
  const req=help+(this.steer+this.slip*.53)*maxAccel*(assisted?.9:1.22)-sideSpeed*(2.3+v*.024)*(this.drifting?.72:1)
  const a=clamp(req,-maxAccel-bite,maxAccel+bite)
  this.lateral=mix(this.lateral,a,dt*9)
  const ds=this.speed*Math.cos(this.heading)*dt/Math.max(.6,1-f.k*this.offset)+this.nudge
  this.nudge=0
  const next=this.road.at(this.d+ds)
  this.heading=clamp(this.heading+a*dt/Math.max(1,v)-wrap(next.yaw-f.yaw),-.76,.76)
  this.offset+=Math.sin(this.heading)*this.speed*dt
  this.d+=ds
  const kmh=this.speed*3.6
  if(this.shift<0){
   if(this.gear<8&&kmh>shifts[this.gear]){this.gear++;this.shift=.064}
   else if(this.gear>1&&kmh<shifts[this.gear-1]*.87){this.gear--;this.shift=.043}
  }
  this.rpm=mix(this.rpm,Math.max(3700+2400*this.throttle,13600*kmh/shifts[this.gear]),dt*24)
  this.spin=(this.spin+this.speed*dt/.36)%(2*Math.PI)
  if(this.d>=0)this.clock+=this.d<ds?dt*this.d/ds:dt
  this.finished=false
  if(this.d>=LEN){
   this.d-=LEN;this.last=this.clock-dt*this.d/ds;this.clock-=this.last
   this.finished=true;this.wasInvalid=false;this.lap++;this.sector=1;this.splits=[]
  }else if(this.sector<3&&this.d>=[1440,2830][this.sector-1]){
   this.splits.push(this.clock);this.sector++
  }
 }
}
