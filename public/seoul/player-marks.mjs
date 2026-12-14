import {Vector3} from 'three'
import {buildingLabel} from './entrances.mjs'
import {clamp,dist,vehicleBody,vehicleSpec} from './drive.mjs'
import {sightBlocked} from './levels.mjs'
import {canSpot,inSmoke} from './powers.mjs'

const visibility={rain:44,smog:26,blackout:32}

// Test only a reticle candidate or a still-recent badge. Use the actual camera
// and the same floors, street outline and moving obstacles as the rendered view.
function unobstructed({camera,cover,packet,cars,viewer,world,collapsed},point,player){
 const from=camera.position
 if(inSmoke(from,point,packet.smokes))return false
 const dx=point.x-from.x||1e-8,dz=point.z-from.z||1e-8,dy=point.y-from.y
 function crosses(b){
  const x0=(b.x-b.w/2-from.x)/dx,x1=(b.x+b.w/2-from.x)/dx
  const z0=(b.z-b.d/2-from.z)/dz,z1=(b.z+b.d/2-from.z)/dz
  const near=Math.max(0,Math.min(x0,x1),Math.min(z0,z1))
  const far=Math.min(1,Math.max(x0,x1),Math.max(z0,z1))
  if(near>far)return false
  const a=from.y+dy*near,c=from.y+dy*far
  return Math.min(a,c)<(b.y||0)+b.h&&Math.max(a,c)>(b.y||0)
 }
 if(cover.some(crosses)||packet.fields?.some(b=>b.type==='wall'&&crosses(b)))return false
 const steps=Math.ceil(Math.max(Math.hypot(dx,dz),Math.abs(dy))/.36)
 for(let i=1;i<steps;i++){
  const t=i/steps,x=from.x+dx*t,z=from.z+dz*t,y=from.y+dy*t
  if(sightBlocked(x,z,y,collapsed)??world.hit(x,z,.12))return false
  for(const raw of packet.cars){
   if(raw.id===player.car||raw.id===viewer.car)continue
   const car=cars.get(raw.id)
   if(car&&y>car.y&&y<car.y+vehicleSpec(car).height&&vehicleBody(x,z,car))return false
  }
 }
 return true
}

// Each phone owns its short-lived badges. No input, map pin or target is sent
// to the room, and switching to a feed or losing sight forgets the observation.
export function playerLabels(heightOf){
 const recent=new Map(),point=new Vector3(),screen=new Vector3(),head=new Vector3()
 let owner,round
 return (frame,now=performance.now())=>{
  const {viewer,packet}=frame||{}
  if(!viewer?.alive||packet.wait||packet.phase!=='playing'){
   recent.clear()
   return []
  }
  if(owner!==viewer.slot||round!==packet.round)recent.clear()
  owner=viewer.slot;round=packet.round
  const {width,height,camera,people,cars,visible,aiming,scoped}=frame
  const labels=[],cx=width/2,cy=height/2
  for(const p of packet.players){
   const other=people.get(p.slot)
   if(!other?.alive||p.slot===owner)continue
   const ally=!!viewer.team&&viewer.team===other.team
   const distance=dist(viewer,other)
   const car=cars.get(other.car)
   if(!ally){
    if(!aiming&&!(recent.get(p.slot)>now))continue
    if(distance>=Math.min(car?164:140,visibility[packet.event?.id]??Infinity)||
       !visible.has(p.slot)||other.disguise||!canSpot(viewer,other,packet.smokes)||
       packet.decoys?.some(d=>d.slot===p.slot))continue
   }
   const top=car?Math.max(heightOf(other),vehicleSpec(car).height):heightOf(other)
   point.set(other.x,(other.y||0)+top*.65,other.z)
   screen.copy(point).applyMatrix4(camera.matrixWorldInverse)
   const behind=screen.z>=0,right=screen.x>=0
   screen.applyMatrix4(camera.projectionMatrix)
   const dx=screen.x*cx,dy=-screen.y*cy
   const inside=!behind&&screen.z>=-1&&screen.z<=1&&Math.abs(dx)<cx&&Math.abs(dy)<cy&&
    (!scoped||Math.hypot(dx,dy)<Math.min(height*.47,width*.46))
   let x=cx+dx,y=cy+dy,arrow=''
   if(!inside){
    if(!ally)continue
    // Keep direction signs clear of the map, stick and action buttons.
    x=right?width*.75:width*.21
    y=height*.42
    arrow=behind?(right?'↘':'↙'):Math.abs(screen.y)>Math.abs(screen.x)?(dy<0?'↑':'↓'):(right?'→':'←')
   }else{
    head.set(other.x,(other.y||0)+top,other.z).project(camera)
    const headY=cy-head.y*cy
    if(!ally){
     // Require the local aim control and the centre of the display on
     // the projected figure. Merely facing a rival never creates a badge.
     const scale=Math.max(0,y-headY)
     const centred=aiming&&Math.abs(dx)<=Math.max(5,scale*(car?1.45:.55))&&
       headY<=cy+5&&y+1.7*scale>=cy-5
     if(!centred&&!(recent.get(p.slot)>now))continue
     if(!unobstructed(frame,point,other))continue
     if(centred)recent.set(p.slot,now+3000)
    }
    x=clamp(x,40,width-40)
    y=clamp(headY-20,41,height*.76)
   }
   labels.push({slot:p.slot,x,y,arrow,ally,text:ally?'아군 '+Math.round(distance)+'m':'적군'})
  }
  for(const slot of recent.keys())if(!labels.some(a=>!a.ally&&a.slot===slot))recent.delete(slot)
  // Stack coincident allies rather than hiding a second teammate behind the first.
  const placed=[]
  for(const label of labels){
   if(label.ally){
    const start=label.y,sign=start<cy?1:-1
    while(placed.some(q=>Math.abs(label.x-q.x)<76&&Math.abs(label.y-q.y)<25))label.y+=sign*26
   }
   placed.push(label)
  }
  return labels
 }
}

export function createPlayerMarks(hud,heightOf){
 const labels=playerLabels(heightOf),nodes=new Map()
 const layer=document.createElement('div')
 layer.className='player-marks';layer.setAttribute('aria-hidden','true')
 hud.querySelector('#scope').after(layer)
 return frame=>{
  const shown=labels(frame)
  if(frame?.viewer?.alive&&!frame.packet.wait&&frame.packet.phase==='playing'){
   const guide=buildingLabel(frame)
   if(guide){
    // People have priority over signage. Try a higher row if occupied.
    const gap=guide.text.startsWith('입구')?80:118
    const clear=()=>!shown.some(q=>Math.abs(q.x-guide.x)<gap&&Math.abs(q.y-guide.y)<27)
    if(!clear())guide.y-=29
    if(guide.y>=22&&clear())shown.push(guide)
   }
  }
  for(const {slot,x,y,arrow,ally,text} of shown){
   let node=nodes.get(slot)
   if(!node){
    node=document.createElement('span');nodes.set(slot,node);layer.append(node)
   }
   const caption=arrow?arrow+' '+text:text
   if(node.textContent!==caption)node.textContent=caption
   const style=(slot==='building'?'building':ally?'ally':'rival')+(arrow?' edge':'')
   if(node.className!==style)node.className=style
   if(node.hidden)node.hidden=false
   node.style.transform='translate3d('+Math.round(x)+'px,'+Math.round(y)+'px,0) translate(-50%,-50%)'
  }
  for(const [slot,node] of nodes)if(!node.hidden&&!shown.some(a=>slot===a.slot))node.hidden=true
 }
}
