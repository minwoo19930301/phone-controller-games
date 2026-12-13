// Three stable rings. Hysteresis keeps a thumb resting on a boundary from
// switching gaits every frame. Vehicles retain proportional steering.
export function thumb(x,y,previous=0,car=false){
 const radius=Math.hypot(x,y),scale=Math.max(radius,1)
 const dx=x/scale,dy=y/scale
 if(radius<.115)return {x:0,y:0,dx:0,dy:0,pace:0}
 const pace=radius>=(previous===3?.76:.84)?3:radius>=(previous>=2?.415:.49)?2:1
 const amount=car?Math.min(1,(radius-.115)/.885):1
 return {x:x/radius*amount,y:y/radius*amount,dx,dy,pace}
}
