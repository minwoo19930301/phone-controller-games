import {$} from '/seoul/shell.js'
import {viewport,localDelta} from '/seoul/viewport.js'
import {GEAR} from '/seoul/arena.mjs'
import {thumb,easePan,viewYaw} from './motion.mjs'
import {clamp,wrap} from '/seoul/drive.mjs'

// Each gesture captures its own pointer. Steering, panning and activating a skill
// are independent, even when a browser cancels one of the touches.
export function controls({dispatch,view,actor,canPlay,select,mode,light,toast}){
 const held=new Set()
 let stick=thumb(0,0),pending=0
 let tens=0,pickTimer=0
 function cancelPick(){
  clearTimeout(pickTimer)
  tens=pickTimer=0
 }
 function pick(digit,shift){
  const prefix=tens
  cancelPick()
  if(prefix){select(10*prefix+digit);return}
  if(shift&&digit>=1&&digit<=4){select(10+digit);return}
  // Delay a single digit only if it can begin a seat number in this room.
  if(digit&&Array.from($('ribbon').children).some(b=>Math.floor(Number(b.id.slice(1))/10)===digit)){
   tens=digit
   pickTimer=setTimeout(()=>{cancelPick();select(digit)},500)
  }else select(digit||10)
 }
 let fire=false,aim=false,yaw,last=0,tilt=0,offset=0,focus=0
 const focusSpeed=()=>aim?.45/(GEAR[actor()?.gear]?.zoom??1):1
 const panAt=now=>easePan(offset,now-focus,anchors.size>0)
 function setAim(enabled){
  aim=enabled
  if(stick.pace)showPace()
  $('hud').classList.toggle('aiming',aim)
  $('aim').setAttribute('aria-pressed',String(aim))
  $('aim').querySelector('span').textContent=aim?'해제':'조준'
 }
 function toggleAim(){
  if(!canPlay()||actor()?.car)return
  if(!actor()?.gear){toast('장비를 주운 뒤 조준할 수 있어요',1000);return}
  if($('hud').classList.contains('on-air'))mode('solo')
  setAim(!aim)
  push(true)
 }
 // Flush the final sample too, even when it followed the heartbeat by a
 // few milliseconds. Stick and camera always travel in the same packet.
 function changed(){
  const delay=16-(performance.now()-last)
  if(delay<=0)push()
  else if(!pending)pending=setTimeout(()=>push(),delay)
 }
 function push(urgent=false){
  if(pending){clearTimeout(pending);pending=0}
  if(!canPlay())return
  const p=actor()
  if(!p)return
  if(aim&&(!p.gear||p.car))setAim(false)
  const key=k=>Number(held.has(k))
  const press=fire||held.has('Space')
  const now=performance.now(),dt=clamp((now-last)*.001,0,.08)
  const turn=key('ArrowRight')-key('ArrowLeft')
  if(turn&&!p.car)yaw=wrap((yaw??p.a)+turn*2.7*focusSpeed()*dt)
  dispatch({type:'move',x:clamp(stick.x+key('KeyD')-key('KeyA')+(p.car?turn:0),-1,1),
   y:clamp(stick.y+key('KeyW')-key('KeyS')+key('ArrowUp')-key('ArrowDown'),-1,1),
   walk:stick.pace===1||held.has('KeyZ'),
   run:stick.pace===3||held.has('ShiftLeft')||held.has('ShiftRight'),
   yaw:p.car?undefined:yaw,pitch:tilt,pan:p.car?panAt(now):0,
   aim,fire:press&&!p.car,brake:press&&!!p.car},!urgent)
  last=now
 }
 const pointers=new Map(),anchors=new Map()
 function bind(id,update,up){
  const el=$(id)
  el.onpointerdown=e=>{
   if(e.button!==0||pointers.has(el)||!canPlay())return
   e.preventDefault()
   pointers.set(el,e.pointerId);el.setPointerCapture(e.pointerId)
   update(e,true)
  }
  el.onpointermove=e=>{if(pointers.get(el)===e.pointerId)update(e,false)}
  el.onpointerup=el.onlostpointercapture=el.onpointercancel=e=>{
   if(pointers.get(el)!==e.pointerId)return
   if(anchors.has(e.pointerId))focus=performance.now()
   pointers.delete(el);anchors.delete(e.pointerId);up()
  }
 }
 function showStick(radius=0){
  $('knob').style.transform='translate('+stick.dx*radius+'px,'+(-stick.dy*radius)+'px)'
  showPace()
 }
 function showPace(){
  const pace=aim&&stick.pace?1:stick.pace
  $('joystick').dataset.pace=pace
  $('gait').textContent=actor()?.car?'운전':['이동','걷기','조깅','전력 질주'][pace]
 }
 function reset(previousVehicle=null){
  cancelPick()
  // Clear the old heading before sending the first on-foot packet. The
  // caller passes a previous vehicle only on an actual dismount.
  const p=actor()
  yaw=previousVehicle?.car&&!p?.car?wrap(viewYaw(previousVehicle,undefined,panAt(performance.now()))):undefined
  pointers.clear();anchors.clear();held.clear();fire=false;setAim(false)
  stick=thumb(0,0);showStick()
  $('fire').classList.remove('pressed')
  tilt=offset=0
  push(true)
 }
 bind('joystick',(e,begin)=>{
  const r=$('joystick').getBoundingClientRect(),radius=r.width*.42
  const [x,y]=localDelta(e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2)
  const prev=stick.pace
  stick=thumb(x/radius,-y/radius,prev,!!actor()?.car)
  showStick(radius)
  if(begin||prev!==stick.pace)push(true)
  else changed()
 },()=>{stick=thumb(0,0);showStick();push(true)})
 const swipe=(e,begin)=>{
  // Restart from the eased pan, never from an old, already centred swipe.
  if(begin&&actor()?.car){offset=panAt(performance.now());focus=performance.now()}
  if(!begin&&anchors.has(e.pointerId)){
   const [px,py]=anchors.get(e.pointerId)
   const [dx,dy]=localDelta(e.clientX-px,e.clientY-py)
   const sensitivity=focusSpeed()
   const delta=dx*4.4*sensitivity/Math.min(viewport.width,1120)
   const p=actor()
   if(p?.car){offset=wrap(offset+delta);focus=performance.now()}
   else if(p)yaw=wrap((yaw??p.a)+delta)
   tilt=clamp(tilt-dy*1.45*sensitivity/viewport.height,-.68,.56)
   changed()
  }
  anchors.set(e.pointerId,[e.clientX,e.clientY])
 }
 bind('aim',(e,begin)=>{
  if(begin)toggleAim()
  if(aim)swipe(e,begin)
 },()=>push(true))
 // Keyboard activation without duplicating the pointer's click.
 $('aim').onclick=e=>{if(!e.detail)toggleAim()}
 $('city').oncontextmenu=e=>{if(canPlay())e.preventDefault()}
 $('city').addEventListener('pointerdown',e=>{
  if(e.pointerType==='mouse'&&e.button===2&&!$('hud').classList.contains('on-air'))toggleAim()
 })
 bind('city',(e,begin)=>{
  if(begin&&aim)fire=true
  swipe(e,begin)
  if(begin)push(true)
 },()=>{fire=false;push(true)})
 bind('drag',swipe,()=>push(true))
 bind('fire',(e,begin)=>{
  if(begin){
   fire=true;$('fire').classList.add('pressed')
   push(true)
  }
  swipe(e,begin)
 },()=>{fire=false;$('fire').classList.remove('pressed');push(true)})
 for(const id of ['take','heal','car','reload','lift'])$(id).onclick=()=>{if(canPlay())dispatch({type:id})}
 function ability(id){
  if(!canPlay()||$(id).disabled||$('abilities').hidden)return
  dispatch({type:id})
 }
 for(const id of ['skill','jump']){
  // Start immediately, including when the other thumb is running or turning.
  bind(id,(_,begin)=>{if(begin)ability(id)},()=>{})
  $(id).onclick=e=>{if(!e.detail)ability(id)}
 }
 $('cam').onclick=()=>{if(canPlay()){setAim(false);view();push(true)}}
 const keys={KeyF:'car',KeyE:'take',KeyH:'heal',KeyG:'drop',KeyR:'reload',KeyV:'lift'}
 addEventListener('pointerdown',cancelPick)
 addEventListener('keydown',e=>{
  const n=e.code.match(/^(?:Digit|Numpad)([0-9])$/)
  if(!n)cancelPick()
  if(e.altKey||e.ctrlKey||e.metaKey||e.repeat||e.target.tagName==='INPUT'||$('confirm').open)return
  if(e.code==='Escape'){if(!$('manual').hidden)$('manual').hidden=true;else if(!$('home').hidden){e.preventDefault();$('home').click()}return}
  if(!$('manual').hidden)return
  if(e.code==='KeyL')light()
  if(e.code==='Enter'&&!$('lobby').hidden&&$('start')&&!$('start').disabled){e.preventDefault();$('start').click();return}
  if($('hud').hidden)return
  if(!document.body.classList.contains('phone')){
   if(n){e.preventDefault();pick(Number(n[1]),e.shiftKey);return}
   if(e.code==='Minus'||e.code==='NumpadSubtract'){e.preventDefault();mode('drone');return}
   if(e.code==='Equal'||e.code==='NumpadAdd'){e.preventDefault();mode('free');return}
  }
  if(!canPlay()){
   if(e.code==='KeyV')mode('grid')
   if(e.code==='KeyB')mode('director')
   return
  }
  if(e.code==='KeyJ'){ability('jump');return}
  if(e.code==='KeyQ'){toggleAim();return}
  if(e.code==='KeyX'){ability('skill');return}
  if(e.code==='KeyC'){setAim(false);view()}
  if(keys[e.code])dispatch({type:keys[e.code]})
  if(e.code==='Space'||e.code.startsWith('Arrow'))e.preventDefault()
  held.add(e.code);push(true)
 })
 addEventListener('keyup',e=>{held.delete(e.code);push(true)})
 addEventListener('blur',reset)
 addEventListener('pagehide',reset)
 document.addEventListener('visibilitychange',()=>{if(document.hidden)reset()})
 $('controls').oncontextmenu=e=>e.preventDefault()
 setInterval(()=>{if(!document.hidden&&performance.now()-last>=32)push()},40)
 return {reset,get aiming(){return aim},get heading(){return yaw},get tilt(){return tilt},get offset(){return panAt(performance.now())}}
}
