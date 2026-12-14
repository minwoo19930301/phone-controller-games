// One server clock and one set of level checks for every airborne action.
// Durations are seconds. Distance is horizontal travel at full stick in metres.
import {BUILDINGS,buildingAt,ceilingY,floorY} from './levels.mjs'
import {clamp,dist} from './drive.mjs'
import {towerAt,outsideRoof} from './lobbies.mjs'

const {sin,cos,atan2,abs,hypot,max,min}=Math
const profiles={
  jump:{height:1,duration:.6,distance:3},
  rabbit:{height:2.6,duration:.8,distance:7},
  monkey:{height:5,duration:1.05,distance:16},
  glide:{height:6,duration:6.6,distance:135},
  pad:{height:20,duration:2.45,distance:20},
  moon:{height:8,duration:1.75,distance:12},
  balloon:{height:22,duration:5,distance:42},
  bubble:{height:4,duration:3,distance:0}
}
const point=p=>({x:p.x,y:p.y,z:p.z})
// The street collision map has 2D lamp footprints. Clear their tops only
// above the real pole heights, keeping the other city walls solid.
function aboveLamp(x,z,y){
  if(y<6.5)return false
  const row=98+33.5*Math.round((z-98)/33.5)
  if(y>9.12&&row>=98&&row<639&&abs(row-z)<.56&&abs(abs(x-26-.027*row)-14.6)<.56)return true
  return [104,198,369,479,605].some(v=>abs(z-v)<.57&&abs(x-26-.027*v-13.7)<.57)
}
export const canRebound=(p,time)=>p.hop?.kind==='rabbit'&&!p.hop.second&&time<p.hop.at+p.hop.duration
function heading(p,time){
  const m=p.control
  if(!m||time-p.inputAt>.45||hypot(m.x||0,m.y||0)<.12)return null
  return p.a+atan2(m.x||0,m.y||0)
}
// Aiming in the general direction of a roof is enough on a small screen.
// The stick can still move the landing point to either side of its centre.
function roofAhead(p,a,collapsed){
  let best=null,score=0
  for(const b of BUILDINGS){
    const d=dist(p,b)
    if(d<20||d>160||collapsed.has(b.id))continue
    const dot=((b.x-p.x)*sin(a)-(b.z-p.z)*cos(a))/d
    if(dot>.77&&dot>score){best=b;score=dot}
  }
  return best
}

export function flight({floor,players,collapsed=new Map(),event=()=>null}){
  const safe=(p,x,z,y)=>floor(x,z,.4,y)&&!players.some(q=>q!==p&&q.alive&&!q.car&&
    abs(q.y-y)<1.45&&hypot(x-q.x,z-q.z)<.78)

  // Public callback for arena events, items and animal actions. Changing the
  // height or duration never bypasses ceilings or the safe landing search.
  function launch(p,time,kind,opts={}){
    const first=p.hop,second=kind==='rabbit'&&canRebound(p,time)
    if(!Object.hasOwn(profiles,kind)||p.car||p.ride||p.fall||p.carry||first&&!second)return false
    const h={...profiles[kind],...opts,kind,at:time,last:time,start:point(p),
      safe:first?.safe??point(p),second,yaw:opts.yaw??heading(p,time)??p.a}
    const roof=ceilingY(p.x,p.z,p.y,collapsed)
    if(kind==='balloon'&&Number.isFinite(roof))return false
    h.height=min(h.height,roof-p.y-1.8)
    if(h.height<.25||h.duration<=0)return false
    if(kind==='glide'){
      h.safe.y=floorY(p.x,p.z,0)
      const target=!opts.short&&roofAhead(p,h.yaw,collapsed)
      if(target){
        h.target=target
        h.yaw=atan2(target.x-p.x,p.z-target.z)
        h.distance=dist(p,target)
        h.duration=h.distance/22
        h.offset=0
      }
    }
    if(kind==='rabbit'&&!second){
      // Don't spend a charge when running straight into an exterior wall.
      const x=p.x+sin(h.yaw),z=p.z-cos(h.yaw)
      if(!floor(x,z,.4,p.y+1.95))return false
    }
    p.hop=h;p.pull=null;p.speed=0
    return true
  }

  function land(p,h,time){
    let {x,z,y}=h.safe
    // The landing site may now contain a car, a new obstacle, or a player.
    if(!safe(p,x,z,y)){
      search:for(const r of [1,2,3.5,5])for(let i=0;i<12;i++){
        const u=x+r*cos(i*Math.PI/6),v=z+r*sin(i*Math.PI/6)
        const ground=floorY(u,v,y)
        if(abs(ground-y)>.55||!safe(p,u,v,ground))continue
        x=u;z=v;y=ground;break search
      }
    }
    Object.assign(p,{x,z,y,hop:null,speed:0})
    if(h.kind==='rabbit'||h.kind==='monkey'||h.kind==='glide')p.skillUntil=time
  }
  function hop(p,time,stop=false){
    const h=p.hop
    if(!h)return
    if(stop){land(p,h,time);return}
    const end=min(time,h.at+h.duration)
    // Substeps prevent a long room tick or a fast glide skipping a wall.
    const count=Math.ceil((end-h.last)*max(60,h.distance/h.duration*4))
    if(count<=0)return
    const dt=(end-h.last)/count
    const aim=heading(p,time),base=h.distance/h.duration
    const regular=h.kind==='jump'
    const stationary=h.kind==='bubble'||(regular||h.short||h.kind==='balloon'||h.kind==='moon')&&aim===null
    if(!h.target&&h.kind!=='monkey'&&aim!==null)h.yaw=aim
    let speed=stationary?0:base
    for(let i=1;i<=count;i++){
      const f=clamp((h.last+dt*i-h.at)/h.duration,0,1)
      let x=p.x+sin(h.yaw)*speed*dt,z=p.z-cos(h.yaw)*speed*dt
      if(h.target){
        if(aim!==null)h.offset=clamp(h.offset+sin(aim-h.yaw)*dt*5,-4,4)
        x=h.start.x+(h.target.x-h.start.x)*f+cos(h.yaw)*h.offset
        z=h.start.z+(h.target.z-h.start.z)*f+sin(h.yaw)*h.offset
      }
      // The base of an arc may change height (a second jump, a roof edge or
      // a sloped ramp). Retain the launch height until passing the apex.
      const target=h.target&&!collapsed.has(h.target.id)?h.target.h:floorY(x,z,p.y)
      // An ordinary jump cannot use the assisted landing of an animal
      // skill to descend a building safely. Hand off to the room's fall.
      const drop=regular&&target<h.start.y-2
      const blend=drop?0:h.target?f:max(0,2*f-1)
      let y=h.start.y+(target-h.start.y)*blend+4*h.height*f*(1-f)
      const ceiling=ceilingY(p.x,p.z,p.y,collapsed)-1.8
      y=min(y,ceiling)
      const blocked=regular?!safe(p,x,z,y):!floor(x,z,.4,y)&&!aboveLamp(x,z,y)
      if(blocked){
        // Allow vertical travel while stopped by a wall. A jump pad can
        // ascend beside a facade, then travel over it once above the roof.
        x=p.x;z=p.z;speed=0
        const blocked=regular?!safe(p,x,z,y):!floor(x,z,.4,y)&&!aboveLamp(x,z,y)
      if(blocked){land(p,h,time);return}
        if(h.target){h.target=null;h.distance=0}
      }
      const ground=floorY(x,z,y)
      if(regular&&ground<h.start.y-2){
        // Clear the same narrow lip as walking off the roof, without
        // dropping into the facade or a parked vehicle.
        const b=buildingAt(h.start.x,h.start.z)
        const roof=towerAt(h.start.x,h.start.z)
        if(roof){
          ;({x,z}=outsideRoof(roof,x,z))
        }else if(b){
          if(abs(x-b.x)>=b.w/2)x=b.x+Math.sign(x-b.x)*(b.w/2+.66)
          if(abs(z-b.z)>=b.d/2)z=b.z+Math.sign(z-b.z)*(b.d/2+.66)
        }
        if((!b&&!roof)||!safe(p,x,z,ground)){
          speed=0;p.y=y
          continue
        }
        p.fall={from:h.start.y,to:ground,v:0,x,z}
        Object.assign(p,{x,z,y,hop:null,speed:0})
        return
      }
      if(abs(ground-floorY(x,z,p.y))>.5&&y<ground-.05){land(p,h,time);return}
      if(safe(p,x,z,ground))h.safe={x,z,y:ground}
      p.x=x;p.z=z;p.y=max(ground,y)
    }
    p.speed=speed;p.face=h.yaw;h.last=end
    if(end>=h.at+h.duration-1e-7)land(p,h,time)
  }

  function jump(p,time,speed=5){
    if(canRebound(p,time)){
      if(time<p.hop.at+.1)return '뛰어오른 뒤 한 번 더 누르세요'
      if(!launch(p,time,'rabbit',{duration:.7}))return '위쪽이 너무 좁아요'
      return
    }
    if(p.hop)return '착지 후 다시 뛸 수 있어요'
    const moon=event()?.id==='moon'
    if(!launch(p,time,moon?'moon':'jump',moon?{}:{distance:speed*profiles.jump.duration}))return '뛸 공간을 확보하세요'
  }
  return {launch,hop,jump}
}
