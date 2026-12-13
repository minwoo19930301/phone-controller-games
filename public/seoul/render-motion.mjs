import {dist,wrap} from './drive.mjs'

// A 15 Hz snapshot can span several rendered frames. Spread its motion over
// those frames instead of starting a new ease-in on every step. Prediction
// lasts at most one packet and never feeds back into the room simulation.
export function smooth(previous,raw,dt,cut,time){
 const next={...raw,sample:raw,stamp:time,age:0,vx:0,vz:0}
 if(!previous||cut||previous.car!==raw.car||dist(previous,raw)>6)return next
 const interval=time-previous.stamp
 if(raw.slot&&!raw.car&&raw.alive&&raw.speed>.05){
  if(interval>0&&interval<=.22){
   // Snapshots round the server's 30 Hz clock to hundredths. Keep the
   // fraction of the frame after a packet arrived, even on a 20/24 Hz
   // display where a packet spans alternating one and two frames.
   const elapsed=Math.round(interval*30)/30||interval
   next.age=Math.min(1/15,Math.max(0,previous.age+dt-elapsed))
   const dx=raw.x-previous.sample.x,dz=raw.z-previous.sample.z
   const scale=Math.min(raw.speed/Math.max(.001,Math.hypot(dx,dz)),1/elapsed)
   next.vx=dx*scale;next.vz=dz*scale
  }else if(interval===0){
   next.age=Math.min(1/15,previous.age+dt)
   next.vx=previous.vx;next.vz=previous.vz
  }
 }
 const a=1-Math.exp(-dt*17)
 next.x=previous.x+(raw.x+next.vx*next.age-previous.x)*a
 next.z=previous.z+(raw.z+next.vz*next.age-previous.z)*a
 next.a=previous.a+wrap(raw.a-previous.a)*a
 // The server steers the body along the stick while the camera stays free.
 // Smooth both headings across the same packet span, including ±π crossings.
 if(Number.isFinite(raw.face)&&Number.isFinite(previous.face)){
  next.face=previous.face+wrap(raw.face-previous.face)*a
 }
 return next
}
