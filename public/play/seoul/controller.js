import {$} from '/seoul/shell.js'
import {viewport,localDelta} from '/seoul/viewport.js'
import {thumb} from './motion.mjs'
import {clamp,wrap} from '/seoul/drive.mjs'

// Each gesture captures its own pointer. Steering, panning and activating a skill
// are independent, even when a browser cancels one of the touches.
export function controls({dispatch,view,actor,canPlay,select,mode,light}){
 const held=new Set()
 let stick=thumb(0,0)
 let fire=false,yaw,last=0,tilt=0,offset=0,focus=0
 const panAt=now=>offset*clamp(2.2-(now-focus)/700,0,1)
 function push(urgent=false){
  if(!canPlay())return
  const p=actor()
  if(!p)return
  const key=k=>Number(held.has(k))
  const press=fire||held.has('Space')
  const now=performance.now(),dt=clamp((now-last)*.001,0,.08)
  const turn=key('ArrowRight')-key('ArrowLeft')
  if(turn&&!p.car)yaw=wrap((yaw??p.a)+turn*2.7*dt)
  dispatch({type:'move',x:clamp(stick.x+key('KeyD')-key('KeyA'),-1,1),
   y:clamp(stick.y+key('KeyW')-key('KeyS')+key('ArrowUp')-key('ArrowDown'),-1,1),
   walk:stick.pace===1||held.has('KeyZ'),
   run:stick.pace===3||held.has('ShiftLeft')||held.has('ShiftRight'),
   yaw:p.car?undefined:yaw,pitch:tilt,pan:p.car?panAt(now):0,
   fire:press&&!p.car,brake:press&&!!p.car},!urgent)
  last=now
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
  el.onpointerup=el.onlostpointercapture=el.onpointercancel=e=>{
   if(pointers.get(el)!==e.pointerId)return
   pointers.delete(el);anchors.delete(e.pointerId);up()
  }
 }
 function showStick(radius=0){
  $('knob').style.transform='translate('+stick.dx*radius+'px,'+(-stick.dy*radius)+'px)'
  $('joystick').dataset.pace=stick.pace
  $('gait').textContent=actor()?.car?'운전':['이동','걷기','조깅','전력 질주'][stick.pace]
 }
 function reset(){
  pointers.clear();anchors.clear();held.clear();fire=false
  stick=thumb(0,0);showStick()
  $('fire').classList.remove('pressed')
  tilt=offset=0
  push(true)
  yaw=undefined
 }
 bind('joystick',(e,begin)=>{
  const r=$('joystick').getBoundingClientRect(),radius=r.width*.42
  const [x,y]=localDelta(e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2)
  const prev=stick.pace
  stick=thumb(x/radius,-y/radius,prev,!!actor()?.car)
  showStick(radius)
  if(begin||prev!==stick.pace)push(true)
 },()=>{stick=thumb(0,0);showStick();push(true)})
 const swipe=(e,begin)=>{
  if(!begin&&anchors.has(e.pointerId)){
   const [px,py]=anchors.get(e.pointerId)
   const [dx,dy]=localDelta(e.clientX-px,e.clientY-py)
   const delta=dx*4.4/Math.min(viewport.width,1120)
   const p=actor()
   if(p?.car){offset=wrap(offset+delta);focus=performance.now()}
   else if(p)yaw=wrap((yaw??p.a)+delta)
   tilt=clamp(tilt-dy*1.45/viewport.height,-.68,.56)
  }
  anchors.set(e.pointerId,[e.clientX,e.clientY])
 }
 bind('city',swipe,()=>push(true))
 bind('drag',swipe,()=>push(true))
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
  if(!document.body.classList.contains('phone')){
   const n=e.code.match(/^(?:Digit|Numpad)([0-9])$/)
   if(n){e.preventDefault();select(+n[1]||10);return}
   if(e.code==='Minus'||e.code==='NumpadSubtract'){e.preventDefault();mode('drone');return}
   if(e.code==='Equal'||e.code==='NumpadAdd'){e.preventDefault();mode('free');return}
  }
  if(!canPlay()){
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
 setInterval(()=>{if(!document.hidden)push()},40)
 return {reset,get heading(){return yaw},get tilt(){return tilt},get offset(){return panAt(performance.now())}}
}
