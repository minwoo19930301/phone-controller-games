export const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),mix=(a,b,t)=>a+(b-a)*t
export const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a))
const {sin,cos,hypot,abs}=Math
export const dist=(a,b)=>hypot(a.x-b.x,a.z-b.z)
// Half dimensions are in metres. The room, HUD and camera use one roster.
const fleet=['sedan','bike','van','buggy','sedan','bike','buggy']
const vehicles={
 sedan:{label:'승용차',width:1.04,length:2.34,height:1.52,radius:1.045,axle:1.42,wheel:.352,power:9.8,limit:38,reverse:9,braking:24,turn:1,response:10,rough:1.27,drag:.009},
 bike:{label:'오토바이',width:.42,length:1.12,height:1.34,radius:.43,axle:.72,wheel:.332,power:13.7,limit:42,reverse:4,braking:28,turn:1.37,response:15,rough:1.41,drag:.008},
 van:{label:'구조 밴',width:1.1,length:2.61,height:2.42,radius:1.12,axle:1.55,wheel:.39,power:7.5,limit:26,reverse:7,braking:19,turn:.76,response:7,rough:1.13,drag:.011},
 buggy:{label:'오프로드 버기',width:1.03,length:1.79,height:1.89,radius:1.03,axle:1.04,wheel:.422,power:11.4,limit:31,reverse:8,braking:25,turn:1.14,response:12,rough:.32,drag:.012}
}
export const vehicleKind=i=>fleet[i%fleet.length]??'sedan'
export const vehicleSpec=c=>vehicles[typeof c==='string'?c:c?.kind]??vehicles.sedan
export function vehicleBody(x,z,c,r=0){
 const dx=x-c.x,dz=z-c.z
 if(abs(dx)>3+r||abs(dz)>3+r)return false
 const s=vehicleSpec(c),sn=sin(c.a),cs=cos(c.a)
 return abs(dx*cs+dz*sn)<s.width+r&&abs(dz*cs-dx*sn)<s.length+r
}
function segmentDistance(px,pz,x,z,u,v){
 const a=u-x,b=v-z,t=clamp(((px-x)*a+(pz-z)*b)/Math.max(.000001,a*a+b*b),0,1)
 return hypot(px-x-t*a,pz-z-t*b)
}
function touches(x,z,loop,r){
 let inRing=false
 for(let i=0,j=loop.length-1;i<loop.length;j=i++){
  const [u,v]=loop[i],[a,b]=loop[j]
  if(segmentDistance(x,z,a,b,u,v)<r)return true
  if((v>z)!==(b>z)&&x<(a-u)*(z-v)/(b-v)+u)inRing=!inRing
 }
 return inRing
}
const key=(x,z)=>Math.floor(x/36)+1000*Math.floor(z/36)
export function district(plan){
 const walls=new Map(),streets=new Map()
 function index(store,poly,entry){
  const xx=poly.map(p=>p[0]),zz=poly.map(p=>p[1])
  for(let i=Math.floor((Math.min(...xx)-12)/36);i<=Math.floor((Math.max(...xx)+12)/36);i++)
   for(let j=Math.floor((Math.min(...zz)-12)/36);j<=Math.floor((Math.max(...zz)+12)/36);j++){
    const id=i+j*1000
    if(!store.has(id))store.set(id,[])
    store.get(id).push(entry)
   }
 }
 const wall=p=>index(walls,p,p)
 for(const [poly] of plan.buildings)wall(poly)
 function block(x,z,w,h){wall([[x-w,z-h],[x+w,z-h],[x+w,z+h],[x-w,z+h]])}
 block(0,-61,141,64);block(1,30,15.55,26.7)
 block(8.61,336.5,6.75,7);block(12,554.5,4.61,4.8)
 for(const x of [5,9,13])block(x,350.5,1.16,1.16)
 block(-41,374,4,35)
 // Above-ground structures at metro exits, shelters and avenue lamps.
 for(const [x,z] of [[53.04,382.94],[66.42,519.5]])block(x,z+2.77,1.19,2.9)
 block(52.79,404.55,.2,3.48);block(53.48,430.52,.29,.31)
 for(let z=98;z<639;z+=33.5)for(const side of [-1,1])block(26+.027*z+14.6*side,z,.15,.15)
 for(const z of [104,198,369,479,605])block(26+.027*z+13.7,z,.16,.16)
 for(const [a,w,,,n] of plan.roads){
  for(let i=1;i<a.length;i++)index(streets,[a[i-1],a[i]],[...a[i-1],...a[i],w/2,n])
 }
 const area=(x,z)=>{
  let closest=Infinity,name='광화문 일대'
  for(const [a,b,c,d,r,n] of streets.get(key(x,z))||[]){
   const delta=segmentDistance(x,z,a,b,c,d)-r
   if(delta<closest){closest=delta;name=n||'도심 골목'}
  }
  if(closest>.2&&x<24&&x>-35&&z>99&&z<615)name='광화문광장'
  if(z<64&&abs(x)<77)name='광화문 월대'
  return {road:closest<.8,name}
 }
 function hit(x,z,r=.29){
  if(abs(x)>504||z< -106||z>899)return true
  // Bollards on the perimeter of the pedestrian square allow people to pass.
  if(r>=1 && x> -35-r && z>112-r && z<602+r && x<12.9+.027*z-Math.max(0,z-490)*.061+r)return true
  for(const loop of walls.get(key(x,z))||[])if(touches(x,z,loop,r))return true
  return false
 }
 return {area,hit}
}
export const stages=[
 {name:'광화문',x:2.5,z:62,r:8,foot:true,landmark:[0,9,0]},
 {name:'세종대왕 동상',x:9,z:362,r:8,foot:true,landmark:[8.61,5,336.48]},
 {name:'이순신 장군 동상',x:12,z:582,r:8,foot:true,landmark:[12,8,552.93]},
 {name:'세종대로',x:34,z:298,r:14,foot:false}
]
// A swept footprint sampled along the car centreline against nearby road users.
// A vehicle can back out of an overlap after joining, respawning or turning.
function closingIn(driver,old){
 const {x,z,a}=driver,own=vehicleSpec(driver.vehicle)
 for(const q of driver.city.actors||[]){
  if(driver.vehicle===q||Math.abs(x-q.x)>11||Math.abs(z-q.z)>11)continue
  if(abs((q.y??0)-(driver.vehicle.y??0))>2.15)continue
  const other=vehicleSpec(q)
  const r=q.radius??other.radius,half=q.half??other.axle
  const sx=half*sin(q.a),sz=half*cos(q.a)
  const gap=(px,pz,ang,d)=>segmentDistance(px+d*sin(ang),pz-d*cos(ang),q.x-sx,q.z+sz,q.x+sx,q.z-sz)
  for(const d of [-own.axle,0,own.axle]){
   const ahead=gap(x,z,a,d)
   if(ahead<r+own.radius+.04&&ahead<gap(driver.vehicle.x,driver.vehicle.z,old,d)-1e-7)return q
  }
 }
}
export class Driver{
 constructor(slot,city){
  this.slot=slot;this.city=city
  this.steer=this.rotation=this.walk=this.clock=this.done=0
  this.view=0;this.target=-1;this.message='';this.ttl=0;this.photos=0;this.reset()
 }
 reset(){
  const x=this.slot%2?36.4:32.92,z=129+Math.floor((this.slot-1)/2)*8
  this.vehicle={x,z,a:-.033};this.x=x;this.z=z;this.a=this.face=-.033
  this.speed=this.steer=this.look=this.walk=0;this.car=true;this.cut=true
 }
 get goal(){return stages[this.target]||null}
 say(text,seconds=2.2){this.message=text;this.ttl=seconds}
 get near(){return dist(this,this.vehicle)<4.5}
 action(type){
  if(type==='reset'){this.reset();this.say('세종대로에서 다시 출발합니다');return}
  if(type==='camera'){this.view=(this.view+1)%3;this.look=0;this.cut=true;return}
  if(type==='mission'){
   if(this.goal){this.target=-1;this.say('자유 탐색');return}
   this.target=0;this.clock=this.photos=this.done=0;this.say('광화문 앞 표시 지점까지 이동하세요');return
  }
  if(type!=='enter')return
  if(this.car){
   if(abs(this.speed)>2.2){this.say('정차한 뒤 내릴 수 있어요');return}
   for(const side of [-1,1]){
    const x=this.x+cos(this.a)*side*1.78,z=this.z+sin(this.a)*side*1.78
    if(this.city.hit(x,z,.33))continue
    this.x=x;this.z=z;this.speed=this.walk=0;this.car=false
    this.face=this.a;this.cut=true;this.look=0;return
   }
   this.say('차 옆에 공간이 필요해요')
  }else if(this.near){
   Object.assign(this,this.vehicle);this.car=true;this.cut=true;this.look=this.walk=0
  }else this.say('내 차까지 '+Math.round(dist(this,this.vehicle))+' m')
 }
 step(dt,input={}){
  // Publish the actual collision to the room for this simulation step only.
  this.contact=null
  this.ttl-=dt;this.flash=Math.max(0,(this.flash||0)-dt)
  const x=clamp(+input.x||0,-1,1),y=clamp(+input.y||0,-1,1)
  const prevX=this.x,prevZ=this.z
  if(this.car){
   const road=this.city.area(this.x,this.z).road,v=this.speed,spec=vehicleSpec(this.vehicle)
   this.look+=clamp(+input.look||0,-1,1)*dt*2.5
   const drag=.54+spec.drag*v*v+(road?0:abs(v)*spec.rough)
   const force=input.brake?spec.braking:y*v<0?spec.braking*2/3:drag
   const coast=Math.sign(v)*Math.max(0,abs(v)-dt*force)
   this.speed=input.brake||y*v<0?coast:clamp(coast+y*dt*(y>0?spec.power:5.9),-spec.reverse,spec.limit)
   this.steer=mix(this.steer,x,1-Math.exp(-dt*spec.response))
   const old=this.a
   this.a=wrap(this.a+this.steer*dt*spec.turn*clamp(this.speed/(4.5+.55*abs(v)+.027*v*v),-1.35,1.35))
   const sinA=sin(this.a),cosA=cos(this.a),ds=this.speed*dt
   this.x+=ds*sinA;this.z-=ds*cosA
   if([-spec.axle,0,spec.axle].some(d=>this.city.hit(this.x+d*sinA,this.z-d*cosA,spec.radius,this.vehicle))){
    this.contact='wall'
    this.x=prevX;this.z=prevZ;this.a=old;this.speed=0
    if(abs(v)>2)this.say('후진해서 빠져나오세요',1.5)
   }else{
    const q=ds&&closingIn(this,old)
    if(q){
     this.contact=q
     this.x=prevX;this.z=prevZ;this.a=old
     const along=(q.speed||0)*cos(old-q.a)
     this.speed=v*along>0?Math.sign(v)*Math.min(abs(v),abs(along)):0
     if(abs(v-this.speed)>4)this.say(q.half===0?'보행자에게 양보하세요':'차량 간격을 두세요',1.35)
    }else this.rotation+=ds/spec.wheel
   }
   Object.assign(this.vehicle,{x:this.x,z:this.z,a:this.a})
   if(!input.look && abs(this.speed)>1.5)this.look*=Math.exp(-dt*1.65)
  }else{
   this.a+=clamp(+input.look||0,-1,1)*dt*2.5
   if(input.keys)this.a+=x*dt*2.36
   const lateral=input.keys?0:x
   const v=(input.run?6.35:2.65)/Math.max(1,hypot(lateral,y))
   const dx=(y*sin(this.a)+lateral*cos(this.a))*dt*v
   const dz=(-y*cos(this.a)+lateral*sin(this.a))*dt*v
   const can=(x,z)=>!this.city.hit(x,z)&&hypot(x-this.vehicle.x,z-this.vehicle.z)>1.36
   if(can(this.x+dx,this.z))this.x+=dx
   if(can(this.x,this.z+dz))this.z+=dz
   this.walk=hypot(this.x-prevX,this.z-prevZ)/dt
   if(this.walk>.2)this.face+=wrap(Math.atan2(dx,-dz)-this.face)*Math.min(1,dt*15)
  }
  if(this.goal){
   this.clock+=dt
   if(dist(this,this.goal)<this.goal.r&&this.car!==this.goal.foot){
    if(!this.car){
     this.photos++;this.flash=1.5
     const [x,,z]=this.goal.landmark
     this.a=this.face=Math.atan2(x-this.x,this.z-z)
     this.cut=true
     this.say(this.goal.name+' 방문  ·  '+this.photos+'/3')
    }
    if(++this.target===stages.length){
     this.done=this.clock;this.target=-1
     this.say('광화문 일주 완료   '+this.done.toFixed(1)+'초',8)
    }
   }
  }
 }
}
