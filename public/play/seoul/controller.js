import {$} from '/seoul/shell.js'
import {clamp} from '/seoul/drive.mjs'

// Each gesture captures its own pointer. Steering, panning and activating a tag
// are independent, even when a browser cancels one of the touches.
export function controls({dispatch,view,actor,canPlay,select,mode,light}){
 const held=new Set()
 const stick={x:0,y:0}
 let fire=false,yaw=0,last=0,tilt=0,offset=0,focus=0
 function push(urgent=false){
  if(!canPlay())return
  const p=actor()
  if(!p)return
  const key=k=>Number(held.has(k))
  const press=fire||held.has('Space')
  const dt=clamp((performance.now()-last)*.001,.03,.08)
  const turn=clamp(yaw/(2.7*dt),-1,1)
  yaw-=turn*2.7*dt
  dispatch({type:'move',x:clamp(stick.x+key('KeyD')-key('KeyA'),-1,1),
   y:clamp(stick.y+key('KeyW')-key('KeyS')+key('ArrowUp')-key('ArrowDown'),-1,1),
   run:!!(key('ShiftLeft')||key('ShiftRight')||Math.hypot(stick.x,stick.y)>.73),
   turn:clamp(turn+key('ArrowRight')-key('ArrowLeft'),-1,1),fire:press&&!p.car,brake:press&&!!p.car},!urgent)
  last=performance.now()
 }
 const pointers=new Map(),anchors=new Map()
 function bind(id,update,up){
  const el=$(id)
  el.onpointerdown=e=>{
   if(pointers.has(el)||!canPlay())return
   e.preventDefault()
   pointers.set(el,e.pointerId);el.setPointerCapture(e.pointerId)
   update(e,true)
  }
  el.onpointermove=e=>{if(pointers.get(el)===e.pointerId)update(e,false)}
  el.onlostpointercapture=el.onpointercancel=e=>{
   if(pointers.get(el)!==e.pointerId)return
   pointers.delete(el);anchors.delete(e.pointerId);up()
  }
 }
 function reset(){
  pointers.clear();anchors.clear();held.clear();fire=false;stick.x=stick.y=0;yaw=tilt=offset=0
  $('fire').classList.remove('pressed');$('knob').style.transform=''
  push(true)
 }
 bind('joystick',e=>{
  const r=$('joystick').getBoundingClientRect(),radius=r.width*.38
  const x=(e.clientX-r.left-r.width/2)/radius,y=(r.top+r.height/2-e.clientY)/radius,l=Math.max(1,Math.hypot(x,y))
  stick.x=x/l;stick.y=y/l
  $('knob').style.transform='translate('+stick.x*radius+'px,'+(-stick.y*radius)+'px)'
 },()=>{stick.x=stick.y=0;$('knob').style.transform='';push(true)})
 const swipe=(e,begin)=>{
  if(!begin&&anchors.has(e.pointerId)){
   const [dx,dy]=anchors.get(e.pointerId)
   const sensitivity=4.4/Math.min(innerWidth,970),d=(e.clientX-dx)*sensitivity
   if(actor()?.car){offset=clamp(offset-d,-3.12,3.12);focus=performance.now()}
   else yaw=clamp(yaw-d,-.85,.85)
   tilt=clamp(tilt+(e.clientY-dy)*sensitivity*.53,-.48,.42)
  }
  anchors.set(e.pointerId,[e.clientX,e.clientY])
 }
 bind('city',swipe,()=>{})
 bind('drag',swipe,()=>{})
 bind('fire',(e,begin)=>{
  if(begin){fire=true;$('fire').classList.add('pressed');push(true)}
  swipe(e,begin)
 },()=>{fire=false;$('fire').classList.remove('pressed');push(true)})
 for(const id of ['take','heal','car'])$(id).onclick=()=>{if(canPlay())dispatch({type:id})}
 $('cam').onclick=view
 const keys={KeyF:'car',KeyE:'take',KeyH:'heal',KeyG:'drop'}
 addEventListener('keydown',e=>{
  if(e.altKey||e.ctrlKey||e.metaKey||e.repeat||e.target.tagName==='INPUT'||$('confirm').open)return
  if(e.code==='Escape'){if(!$('manual').hidden)$('manual').hidden=true;else if(!$('home').hidden)$('home').click();return}
  if(!$('manual').hidden)return
  if(e.code==='KeyL')light()
  if(e.code==='Enter'&&!$('lobby').hidden&&!$('start').hidden){e.preventDefault();$('start').click();return}
  if($('hud').hidden)return
  if(!canPlay()){
   if(/^Digit/.test(e.code))select(+e.key||10)
   if(e.code==='KeyV')mode('grid')
   if(e.code==='KeyB')mode('director')
   return
  }
  if(e.code==='KeyC')view()
  if(keys[e.code])dispatch({type:keys[e.code]})
  if(e.code==='Space'||e.code.startsWith('Arrow'))e.preventDefault()
  held.add(e.code);push(true)
 })
 addEventListener('keyup',e=>{held.delete(e.code);push(true)})
 addEventListener('blur',reset)
 addEventListener('pagehide',reset)
 document.addEventListener('visibilitychange',()=>{if(document.hidden)reset()})
 $('controls').oncontextmenu=e=>e.preventDefault()
 setInterval(()=>{if(!document.hidden)push()},42)
 return {reset,get tilt(){return tilt},get offset(){return offset*clamp(2.2-(performance.now()-focus)/700,0,1)}}
}
