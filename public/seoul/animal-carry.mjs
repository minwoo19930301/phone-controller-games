// Bear moves the actual shared body. No proxy is created, so there can
// never be a second copy at the old position or two owners of one car.
import {dist,vehicleSpec} from './drive.mjs'
import {floorY,buildingAt,inTunnel} from './levels.mjs'

const {abs,min,max,hypot,cos,sin,ceil,PI}=Math
function footprint(b){
  if(b.w)return {w:b.w/2,d:b.d/2}
  const s=vehicleSpec(b),c=abs(cos(b.a||0)),a=abs(sin(b.a||0))
  return {w:s.width*c+s.length*a,d:s.width*a+s.length*c}
}
export function carrying({players,cars=[],cover=[],loot=[],changedCover=new Set(),floor,clear},size){
  const held=p=>p.carry.car?cars.find(c=>c.id===p.carry.car):cover[p.carry.cover]
  function follow(p,time){
    const b=held(p)
    b.x=p.x;b.y=p.y+max(2.15,1.93*size(p,time));b.z=p.z
  }
  function lift(p,time){
    const candidates=[]
    for(const b of [...cars,...cover]){
      if(b.heldBy||b.driver||b.hp<=0||abs(b.speed||0)>.5||b.destination||abs((b.y||0)-p.y)>.7)continue
      const {w,d}=footprint(b),dx=b.x-p.x,dz=b.z-p.z
      const gap=hypot(max(abs(dx)-w,0),max(abs(dz)-d,0))
      if(gap>5.8)continue
      const len=dist(p,b)||1,dot=(dx*sin(p.a)-dz*cos(p.a))/len
      candidates.push({b,score:gap-1.3*dot})
    }
    for(const {b} of candidates.sort((a,b)=>a.score-b.score)){
      // Stop the sight line just short of the obstacle itself.
      const {w,d}=footprint(b),dx=b.x-p.x,dz=b.z-p.z
      const t=max(0,1-min((w+.09)/abs(dx),(d+.09)/abs(dz)))
      if(!clear(p,{x:p.x+dx*t,z:p.z+dz*t,y:b.y||0,car:b.id}))continue
      p.carry=b.id?{car:b.id}:{cover:cover.indexOf(b)}
      if(!b.id)changedCover.add(p.carry.cover)
      else b.speed=0
      p.lifted={x:b.x,y:b.y||0,z:b.z,at:time}
      b.heldBy=p.slot
      follow(p,time)
      return true
    }
    return false
  }
  function drop(p,time,forced=false){
    const b=held(p),{w,d}=footprint(b)
    // Test the footprint, not only its centre, against the map, other
    // obstacles, players and supplies. Don't seal a doorway or ramp.
    function valid(x,z,y){
      if(buildingAt(x,z,max(w,d)+1)||inTunnel(x,z,max(w,d)+.3))return false
      const inside=q=>abs((q.y||0)-y)<2.5&&abs(q.x-x)<w+.62&&abs(q.z-z)<d+.62
      if(players.some(q=>q.alive&&inside(q))||loot.some(inside))return false
      const nx=ceil(2*w/.66),nz=ceil(2*d/.66)
      for(let i=0;i<=nx;i++)for(let j=0;j<=nz;j++){
        const u=x+w*(2*i/nx-1),v=z+d*(2*j/nz-1)
        if(!floor(u,v,.36,y)||abs(floorY(u,v,y)-y)>.3)return false
      }
      return true
    }
    function release({x,y,z}){
      Object.assign(b,{x,y,z})
      delete b.heldBy
      p.carry=null;p.lifted=null;p.skillUntil=time
      return true
    }
    const at={x:p.x,y:p.y,z:p.z}
    for(const gap of [1.25,2.6,4.5,...forced?[7,10,14]:[]]){
      for(const step of [0,1,-1,2,-2,3,-3,4]){
        const a=p.a+step*PI/4,dx=sin(a),dz=-cos(a)
        const range=gap+min(w/abs(dx),d/abs(dz))
        const x=p.x+range*dx,z=p.z+range*dz,y=floorY(x,z,p.y)
        if(abs(y-p.y)>.5||!valid(x,z,y)||!clear(at,{x,y,z}))continue
        return release({x,y,z})
      }
    }
    if(!forced)return false
    // Cancellation on a knockout must also work on a crowded street.
    const o=p.lifted
    if(valid(o.x,o.z,o.y))return release(o)
    for(let r=1;r<=12;r++)for(let k=0;k<12;k++){
      const x=o.x+r*cos(k*PI/6),z=o.z+r*sin(k*PI/6)
      if(valid(x,z,o.y))return release({x,z,y:o.y})
    }
    return release(o)
  }
  return {lift,follow,drop}
}
