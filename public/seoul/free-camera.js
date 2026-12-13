import {Euler,Vector3,MathUtils} from 'three'

const {clamp}=MathUtils
const pitchLimit=Math.PI/2-.001
const movement=new Set(['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE','Space','ControlLeft','ControlRight','ShiftLeft','ShiftRight'])

// Display only. Camera coordinates are in metres, dt in seconds.
export function createFreeCamera(canvas,isActive){
 const doc=canvas.ownerDocument,win=doc.defaultView
 const keys=new Set(),rotation=new Euler(0,0,0,'YXZ')
 const eye=new Vector3(),velocity=new Vector3(),command=new Vector3(),forward=new Vector3()
 const low=new Vector3(),high=new Vector3()
 let events,drag,hover,yaw,pitch,targetYaw,targetPitch,dolly,fov,offset
 let paused=false,locked=false,requesting=false
 const available=()=>events&&isActive()&&!doc.hidden&&!doc.querySelector('dialog[open],.modal:not([hidden])')
 const active=()=>!paused&&available()
 const surface=e=>e.target===canvas||e.target.id==='drag'
 const speed=()=>Math.min(185,9+eye.y*.65)
 function setBounds(){
  low.set(-520,.45,-245).min(eye)
  high.set(520,1200,1020).max(eye)
 }
 function release(){
  if(!drag)return
  const {element,id}=drag
  drag=null
  if(element.hasPointerCapture(id))element.releasePointerCapture(id)
 }
 function reset(){
  release()
  hover=null
  keys.clear()
  velocity.set(0,0,0)
  dolly=0
  targetPitch=pitch;targetYaw=yaw
 }
 function unlock(){
  if(doc.pointerLockElement===canvas)doc.exitPointerLock()
 }
 function pause(){
  paused=true
  reset()
  canvas.dataset.freeLook='paused'
  unlock()
 }
 // Browsers may consume Escape rather than delivering a keydown. Listen to
 // the lock itself too, including a grant that races a switch to another view.
 function lockChanged(){
  requesting=false
  hover=null
  if(doc.pointerLockElement===canvas){
   if(!active()){unlock();return}
   locked=true
   canvas.dataset.freeLook='locked'
  }else{
   doc.removeEventListener('pointerlockchange',lockChanged)
   doc.removeEventListener('pointerlockerror',lockChanged)
   if(locked&&events&&!paused)pause()
   locked=false
  }
 }
 function resume(){
  if(!available())return
  paused=false
  hover=null
  if(doc.pointerLockElement===canvas||requesting)return
  canvas.dataset.freeLook='hover'
  if(!canvas.requestPointerLock||doc.pointerLockElement||win.matchMedia?.('(any-pointer: fine)').matches===false)return
  requesting=true
  doc.addEventListener('pointerlockchange',lockChanged)
  doc.addEventListener('pointerlockerror',lockChanged)
  // Denial (including an early retry after Esc) leaves hover look available.
  try{canvas.requestPointerLock()?.catch(()=>{if(requesting)lockChanged()})}
  catch{lockChanged()}
 }
 function keydown(e){
  if(!available()||e.defaultPrevented||e.isComposing)return
  if(e.code==='Escape'){
   e.stopImmediatePropagation()
   if(!paused)pause()
   return
  }
  if(paused)return
  // Ctrl by itself descends. Chords belong to the browser and operating system.
  if(e.altKey||e.metaKey||(e.ctrlKey&&!e.code.startsWith('Control'))){
   keys.clear()
   return
  }
  if(!movement.has(e.code)||e.target.isContentEditable||
     e.target.closest?.('input,textarea,select,[role="textbox"]'))return
  if(e.code==='Space'&&e.target.closest?.('button,a[href]'))return
  if(!e.repeat)keys.add(e.code)
  if(e.code==='Space')e.preventDefault()
 }
 function down(e){
  if(!available()||!surface(e)||drag||e.button!==0||e.ctrlKey||e.metaKey)return
  if(paused)resume()
  if(e.pointerType==='mouse')return
  e.preventDefault()
  e.target.setPointerCapture(e.pointerId)
  drag={id:e.pointerId,element:e.target,x:e.clientX,y:e.clientY}
 }
 function turn(dx,dy){
  const rate=2.1/Math.max(300,canvas.clientHeight)
  targetYaw+=dx*rate
  targetPitch=clamp(targetPitch-dy*rate,-pitchLimit,pitchLimit)
 }
 function move(e){
  if(!active()||doc.pointerLockElement===canvas)return
  if(e.pointerType==='mouse'){
   if(!surface(e)||drag){hover=null;return}
   if(hover)turn(e.clientX-hover.x,e.clientY-hover.y)
   hover={x:e.clientX,y:e.clientY}
  }else if(drag&&e.pointerId===drag.id){
   turn(e.clientX-drag.x,e.clientY-drag.y)
   drag.x=e.clientX;drag.y=e.clientY
  }
 }
 function wheel(e){
  if(!active()||!surface(e)||e.ctrlKey||e.altKey||e.metaKey||!e.deltaY)return
  e.preventDefault()
  const unit=e.deltaMode===1?16:e.deltaMode===2?canvas.clientHeight:1
  const scale=speed()*(e.shiftKey?2:1)
  dolly=clamp(dolly-clamp(e.deltaY*unit,-240,240)*.002*scale,-scale,scale)
 }
 function leave(){
  events?.abort();events=null
  reset()
  locked=false
  unlock()
  delete canvas.dataset.freeLook
 }
 function enter(camera){
  leave()
  eye.copy(camera.position)
  // A tall broadcast can start outside the normal flying volume. Admit that
  // exact shot without a jump, then tighten the limits on the way back in.
  setBounds()
  camera.getWorldDirection(forward)
  yaw=targetYaw=Math.atan2(forward.x,-forward.z)
  pitch=targetPitch=Math.asin(clamp(forward.y,-1,1))
  fov=camera.fov;offset=camera.projectionMatrix.elements[9]
  events=new AbortController()
  const listen=(event,fn)=>win.addEventListener(event,fn,{signal:events.signal,capture:true,passive:false})
  listen('keydown',keydown)
  listen('keyup',e=>keys.delete(e.code))
  listen('pointerdown',down)
  listen('pointermove',move)
  listen('pointerout',()=>{hover=null})
  // Pointer lock supplies relative motion even at the edge of the monitor.
  listen('mousemove',e=>{
   if(doc.pointerLockElement===canvas&&active())turn(e.movementX,e.movementY)
  })
  for(const event of ['pointerup','pointercancel','lostpointercapture']){
   listen(event,e=>{if(e.pointerId===drag?.id)release()})
  }
  listen('wheel',wheel)
  // Capture would also catch blur on the button used to resume the camera.
  win.addEventListener('blur',pause,{signal:events.signal})
  for(const event of ['pagehide','visibilitychange'])listen(event,pause)
  resume()
 }
 function update(camera,dt){
  if(!events)return
  if(!paused&&!available())pause()
  dt=clamp(dt,0,.1)
  const turn=1-Math.exp(-23*dt)
  yaw+=(targetYaw-yaw)*turn
  pitch+=(targetPitch-pitch)*turn
  camera.quaternion.setFromEuler(rotation.set(pitch,-yaw,0))
  // WASD pans parallel to the square, even from directly above. Wheel
  // travel follows the optical axis, so it can descend toward the subject.
  const side=Number(keys.has('KeyD'))-Number(keys.has('KeyA'))
  const ahead=Number(keys.has('KeyW'))-Number(keys.has('KeyS'))
  const up=keys.has('KeyE')||keys.has('Space')
  const down=keys.has('KeyQ')||keys.has('ControlLeft')||keys.has('ControlRight')
  const fast=keys.has('ShiftLeft')||keys.has('ShiftRight')
  const s=Math.sin(yaw),c=Math.cos(yaw)
  command.set(side*c+ahead*s,up-down,side*s-ahead*c).normalize().multiplyScalar(speed()*(fast?3:1))
  // Integrate the easing curve, keeping acceleration independent of frame rate.
  const ramp=1-Math.exp(-14*dt)
  eye.addScaledVector(velocity,ramp/14).addScaledVector(command,dt-ramp/14)
  velocity.lerp(command,ramp)
  forward.set(0,0,-1).applyQuaternion(camera.quaternion)
  eye.addScaledVector(forward,dolly*ramp).clamp(low,high)
  dolly*=1-ramp
  setBounds()
  camera.position.copy(eye)
  fov+=((camera.aspect<1?67:58)-fov)*(1-Math.exp(-6*dt))
  camera.fov=fov
  camera.updateProjectionMatrix()
  offset*=1-ramp
  if(Math.abs(offset)>.0001){
   camera.projectionMatrix.elements[9]=offset
   camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
  }
  camera.updateMatrixWorld()
 }
 return {enter,update,leave,resume}
}
