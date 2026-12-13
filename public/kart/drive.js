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
export class Drive{
 constructor(road,assist=true){
  Object.assign(this,{item:'',autoDelay:0,boost:0,shield:0,slow:0,effect:'',blocked:0,pulse:0,pickup:0,
   drifting:false,charge:0,slip:0,driftBoost:0})
  Object.assign(this,{road,assist,d:-11,offset:3.94,steer:0,heading:0,speed:0,gear:1,rpm:3600,brake:0,throttle:0,kerb:false,grass:false,lateral:0,roll:0,spin:0,shift:0,clock:0,lap:1,invalid:false,last:0,feedback:'',hold:0,sector:1,splits:[],stiffness:0})
 }
 step(dt,gas,brake,turn,demo=false){
  const f=this.road.at(this.d),v=this.speed,v2=v*v,assisted=this.assist||demo
  this.hold-=dt
  this.grass=Math.abs(this.offset)>f.w+.8
  this.kerb=!this.grass&&Math.abs(this.offset)>f.w-.82
  const grip=(16.2+.0046*v2)*(this.grass?.43:this.kerb?.9:1)
  const target=this.road.at(this.d+v*.19).target
  if(demo){turn=0;gas=1;brake=0}
  // The pedal initiates oversteer only on a deliberate turn, never from automatic braking.
  // Heading is the velocity vector. Slip is the angle of the chassis relative to it.
  this.boost=Math.max(0,this.boost-dt);this.driftBoost=Math.max(0,this.driftBoost-dt)
  this.shield=Math.max(0,this.shield-dt);this.slow=Math.max(0,this.slow-dt)
  this.blocked=Math.max(0,this.blocked-dt)
  this.pickup=Math.max(0,this.pickup-dt);this.pulse=Math.max(0,this.pulse-dt)
  const active=this.drifting
  this.drifting=!!brake&&!demo&&!this.grass&&v>(active?8:12)&&Math.abs(turn)>(active?.17:.32)
  if(this.drifting){
   brake=.14
   this.charge=Math.min(1,this.charge+dt*(.56+.59*Math.abs(turn)))
  }else{
   if(active&&!brake&&!this.grass&&v>=8&&this.charge>=.36&&!this.slow){
    this.driftBoost=.3+this.charge*1.06
    this.boost=Math.max(this.boost,this.driftBoost)
   }
   this.charge=0
  }
  this.slip=mix(this.slip,this.drifting?turn*(.26+.115*this.charge):0,1-Math.exp(-dt*(this.drifting?9:6)))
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
  const accel=surge-drag+this.throttle*Math.min(13.5,880/Math.max(v,30))*(this.shift>0?.22:1)-(.49+.00104*v2+(1-this.throttle)*2.6)-this.brake*(24+.00395*v2)-9.81*Math.sin(f.pitch)-(this.grass?4+v*.34:this.kerb?1.3:0)
  this.speed=clamp(v+accel*dt,0,boosted?103:Math.max(95,v-6*dt))
  this.stiffness+=((turn-this.steer)*240-29*this.stiffness)*dt;this.steer+=this.stiffness*dt
  const maxAccel=Math.min(grip,v2*.132),sideSpeed=v*Math.sin(this.heading)
  const help=assisted?f.k*v2*(demo?1:.86)-this.offset*(demo?2.75:1.35):0
  // Rear tyres lose lateral damping while sliding. Countersteering recovers grip smoothly.
  const req=help+(this.steer+this.slip*.53)*maxAccel*(assisted?.9:1.22)-sideSpeed*(2.3+v*.024)*(this.drifting?.72:1)
  const a=clamp(req,-maxAccel,maxAccel)
  this.lateral=mix(this.lateral,a,dt*9)
  let ds=this.speed*Math.cos(this.heading)*dt/Math.max(.6,1-f.k*this.offset)
  let next=this.road.at(this.d+ds)
  this.heading=clamp(this.heading+a*dt/Math.max(1,v)-wrap(next.yaw-f.yaw),-.76,.76)
  this.offset+=Math.sin(this.heading)*this.speed*dt
  const bound=Math.min(next.w+1.94,8.3)
  if(Math.abs(this.offset)>bound){
   const side=Math.sign(this.offset);this.offset=side*(bound-.02);this.heading=-.18*side;this.speed*=.72
  }
  if(Math.abs(this.offset)>next.w+1&&!this.invalid){
   this.invalid=true;this.feedback='트랙 이탈   /   랩 기록 무효';this.hold=3
  }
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
   this.finished=true;this.wasInvalid=this.invalid;this.invalid=false;this.lap++;this.sector=1;this.splits=[]
  }else if(this.sector<3&&this.d>=[1440,2830][this.sector-1]){
   this.splits.push(this.clock);this.sector++
  }
 }
}
