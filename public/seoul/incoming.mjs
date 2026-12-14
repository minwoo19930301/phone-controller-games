import {GEAR} from './arena.mjs'
import {wrap} from './drive.mjs'

const sides=['front','front-right','right','back-right','back','back-left','left','front-left']
export function screenHit(bearing,yaw,width,height){
 const angle=wrap(bearing-yaw),x=Math.sin(angle),y=-Math.cos(angle)
 // Project the ray onto the actual landscape rectangle, even if the phone's
 // browser is portrait-locked. The chevron itself stays on a circular path.
 const size=Math.max(Math.abs(x)/width,Math.abs(y)/height)
 return {angle,x:50+50*x/(width*size),y:50+50*y/(height*size),
  side:sides[(Math.round(angle*4/Math.PI)+8)%8]}
}
export function incoming(){
 let last=0,round,slot,car,until=0
 const hits=[]
 function read(s,p,now){
  const reset=!p||round!==s.round||slot!==p.slot
  if(reset){
   hits.length=0;until=0;slot=p?.slot;round=s.round;last=0;car=null
  }
  for(const e of s.effects){
   if(e.id<=last)continue
   last=e.id
   if(reset)continue
   if(e.slot===slot){
    if(GEAR[e.type]?.zoom)until=now+GEAR[e.type].delay*1000
    continue
   }
   if(!GEAR[e.type]&&e.type!=='bump'&&e.type!=='punch')continue
   // A car impact identifies the struck runner by target, not the attacking car.
   if(e.target!==slot&&!(GEAR[e.type]&&e.car&&(e.car===p.car||e.car===car)))continue
   const dx=e.x-e.tx,dz=e.tz-e.z
   if(!(Math.hypot(dx,dz)>.01))continue
   const bearing=Math.atan2(dx,dz)
   // Store the origin at impact. Turning the camera moves the cue, moving
   // the opponent later never discloses their new position.
   const same=hits.findIndex(h=>Math.abs(wrap(h.bearing-bearing))<.32)
   if(same>=0)hits.splice(same,1)
   hits.unshift({bearing,time:now})
   if(hits.length>4)hits.pop()
  }
  car=p?.car
  if(p?.gear!=='aurora')until=0
 }
 function active(now){
  while(hits.length&&now-hits.at(-1).time>=1050)hits.pop()
  return hits
 }
 return {read,active,remaining:now=>Math.max(0,until-now)}
}
