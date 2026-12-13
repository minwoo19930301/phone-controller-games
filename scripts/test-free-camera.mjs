import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PerspectiveCamera,Vector3} from 'three'

const source=readFileSync(new URL('../public/seoul/free-camera.js',import.meta.url),'utf8')
const three=new URL('../node_modules/three/build/three.module.js',import.meta.url)
const {createFreeCamera}=await import('data:text/javascript;base64,'+
 Buffer.from(source.replace("'three'","'"+three.href+"'")).toString('base64'))

function rig(){
 const win=new EventTarget()
 const state={active:true,modal:false}
 const doc={defaultView:win,hidden:false,querySelector:()=>state.modal}
 const canvas={
  ownerDocument:doc,clientHeight:720,
  setPointerCapture(id){this.held=id},
  hasPointerCapture(id){return this.held===id},
  releasePointerCapture(){this.held=null}
 }
 const camera=new PerspectiveCamera(51,1.7,.12,7200)
 camera.position.set(0,6,180)
 const free=createFreeCamera(canvas,()=>state.active)
 function send(type,props={},target=canvas){
  const event=Object.assign(new Event(type,{cancelable:true}),props)
  Object.defineProperty(event,'target',{value:target})
  win.dispatchEvent(event)
  return event.defaultPrevented
 }
 const tick=(frames=60,hz=60)=>{for(let i=0;i<frames;i++)free.update(camera,1/hz)}
 return {camera,canvas,free,doc,send,tick,state}
}

test('Free view starts on the current optical axis, then removes the crane offset',()=>{
 const {camera,free,tick}=rig()
 camera.position.set(655,1300,220)
 camera.lookAt(3,0,10)
 const before=camera.clone()
 camera.projectionMatrix.elements[9]=.135
 free.enter(camera)
 free.update(camera,0)
 assert.ok(before.position.equals(camera.position))
 assert.ok(before.quaternion.angleTo(camera.quaternion)<1e-6)
 assert.equal(camera.projectionMatrix.elements[9],.135)
 camera.aspect=.75
 tick()
 assert.equal(camera.projectionMatrix.elements[9],0)
 assert.ok(camera.fov>66)
 const pt=new Vector3(.74,.73,.98)
 assert.ok(pt.distanceTo(pt.clone().unproject(camera).project(camera))<1e-8)
 free.leave()
})

test('Free travel has stable acceleration and Shift boost without diagonal speed gain',()=>{
 function travel(hz,fast,diagonal){
  const {camera,free,send,tick}=rig()
  free.enter(camera)
  const start=camera.position.clone()
  send('keydown',{code:'KeyW'})
  if(fast)send('keydown',{code:'ShiftLeft'})
  if(diagonal)send('keydown',{code:'KeyD'})
  tick(hz,hz)
  send('keyup',{code:'KeyW'})
  send('keyup',{code:'KeyD'})
  tick(hz,hz)
  free.leave()
  assert.ok(camera.position.z<start.z)
  return start.distanceTo(camera.position)
 }
 const normal=travel(30,false,false)
 assert.ok(Math.abs(travel(120,false,true)-normal)<.0001)
 assert.ok(Math.abs(travel(60,true,false)-normal*3)<.0001)
})

test('Dragging and dollying ignore interface controls and release captured pointers',()=>{
 const {camera,free,canvas,send,tick}=rig()
 const drag={pointerId:8,button:0,clientX:120,clientY:180}
 const scroll={deltaY:-100,deltaMode:0}
 assert.equal(send('wheel',scroll),false)
 free.enter(camera)
 assert.equal(send('wheel',{...scroll,ctrlKey:true}),false)
 assert.equal(send('wheel',scroll,{id:'map'}),false)
 assert.equal(send('pointerdown',drag,{id:'help'}),false)
 assert.ok(send('pointerdown',drag))
 assert.equal(canvas.held,8)
 send('pointermove',{...drag,clientX:320,clientY:-120})
 send('pointercancel',drag)
 assert.equal(canvas.held,null)
 send('pointermove',{...drag,clientX:-320})
 tick()
 const aim=camera.getWorldDirection(new Vector3())
 assert.ok(aim.x>0&&aim.y>0)
 const start=camera.position.clone()
 assert.ok(send('wheel',scroll))
 tick()
 assert.ok(camera.position.clone().sub(start).normalize().dot(aim)>.999)
 send('pointerdown',drag)
 free.leave()
 assert.equal(canvas.held,null)
 assert.equal(send('wheel',scroll),false)
})

test('Altitude limits, blur, dialogs and leaving stop local inputs',()=>{
 const {camera,free,send,tick,doc,state}=rig()
 free.enter(camera)
 assert.ok(!send('keydown',{code:'Space',metaKey:true}))
 assert.ok(!send('keydown',{code:'Space'},{closest:()=>true}))
 assert.ok(send('keydown',{code:'Space'}))
 tick(800)
 assert.equal(camera.position.y,1200)
 send('keyup',{code:'Space'})
 send('keydown',{code:'KeyQ'})
 tick(800)
 assert.equal(camera.position.y,.45)
 send('blur')
 send('keydown',{code:'KeyE'})
 tick()
 assert.ok(camera.position.y>1)
 for(const key of ['blur','modal','hidden','inactive','leave']){
  send('keydown',{code:'KeyD'})
  if(key==='blur')send('blur')
  if(key==='modal')state.modal=true
  if(key==='hidden')doc.hidden=true
  if(key==='inactive')state.active=false
  if(key==='leave')free.leave()
  const before=camera.position.clone()
  tick()
  assert.ok(before.equals(camera.position),key)
  state.active=true;doc.hidden=state.modal=false
 }
 assert.equal(send('keydown',{code:'Space'}),false)
})
