// Three stable rings. Hysteresis keeps a thumb resting on a boundary from
// switching gaits every frame. Vehicles retain proportional steering.
export function thumb(x,y,previous=0,car=false){
 const radius=Math.hypot(x,y)
 if(radius<.115)return {x:0,y:0,dx:0,dy:0,pace:0}
 // Centre tiny sideways wobble without changing gait or throttle. Blend
 // steering back to the unmodified stick between 5% and 15% of fore/aft.
 if(Math.abs(x)<Math.abs(y)*.15){
  const t=Math.max(0,(Math.abs(x/y)-.05)/.10)
  x*=t*t*(3-2*t)
  const gain=radius/Math.hypot(x,y)
  x=x===0?0:x*gain
  y*=gain
 }
 const scale=Math.max(radius,1),dx=x/scale,dy=y/scale
 const pace=radius>=(previous===3?.62:.71)?3:radius>=(previous>=2?.30:.38)?2:1
 const amount=car?Math.min(1,(radius-.115)/.885):1
 return {x:x/radius*amount,y:y/radius*amount,dx,dy,pace}
}

// All angles are clockwise from north. Walking turns the player, whereas
// looking around from a seat only offsets the lens from the vehicle heading.
export function viewYaw(player,yaw,pan=player?.pan??0){
 if(!player)return 0
 return player.car?player.a+pan:Number.isFinite(yaw)?yaw:player.a
}
export function easePan(offset,elapsedMs,dragging=false){
 if(dragging||elapsedMs<=680)return offset
 const t=Math.min(1,(elapsedMs-680)/790)
 return offset*(1-t*t*(3-2*t))
}
export function footHeading(player,cam){
 const face=player.face??player.a
 return player.aim||player.speed<.1?cam:cam+Math.atan2(Math.sin(face-player.a),Math.cos(face-player.a))
}
