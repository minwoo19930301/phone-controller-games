import * as T from 'three'
import {init} from './world.js'
import {cityLife} from './life.js'
import {Driver,district,dist,clamp,wrap,mix} from './drive.mjs'
import {splitCells} from '../kart/layout.js'
import {Motor} from '../kart/sound.js'
import {soundEnabled} from '../common/sound-output.js'
const $=id=>document.getElementById(id),params=new URLSearchParams(location.search)
const socket=io({transports:['websocket','polling'],tryAllTransports:true})
const motor=new Motor(),keys=new Set(),touch=new Map()
const V=(x,y,z)=>new T.Vector3(x,y,z),colors=['#4eafff','#ff6249','#ffcc4c','#54dcaf']
let w,city,life,map,ready=false,roster=[],users=[],playing=false,qrOpen=true,elapsed=0,clock=0,lastPush=0,layout=null
let lights,nextMinute=-1,joinId='',lastMode=-1
const lampTarget=new T.Object3D()
const txt=(el,s)=>{if(el.textContent!==String(s))el.textContent=s}
const message=s=>{$('error').hidden=false;txt($('error'),s)}
socket.on('connect',()=>{
 let room
 try{room=sessionStorage.getItem('seoul-room')}catch{}
 socket.emit('join',{role:'display',game:'seoul',room})
})
socket.on('room',async r=>{
 joinId=r.code;txt($('code'),r.code);roster=r.players||[];sync()
 try{
  sessionStorage.setItem('seoul-room',r.code)
  const res=await fetch('/api/qr?room='+encodeURIComponent(r.code)),d=await res.json()
  if(joinId===r.code)$('qr').src=d.qr
 }catch{message('참가 QR 연결을 확인해 주세요.')}
})
socket.on('players',e=>{roster=e.players||[];sync()})
socket.on('display_replaced',()=>{location.replace('/')})
socket.on('move',e=>{
 const p=users.find(p=>p.slot===e.slot)
 if(p)p.remote={x:e.x,y:e.y,run:!!e.run,brake:!!e.brake,look:e.look,now:performance.now()}
})
socket.on('action',e=>{
 const p=users.find(p=>p.slot===e.slot)
 if(p){p.action(e.type);push()}
})
function push(){
 if(!ready||!socket.connected)return
 const players={}
 for(const p of users)players[p.slot]={car:p.car,speed:Math.abs(p.speed)*3.6,goal:p.goal?.name||'',dist:p.goal?dist(p,p.goal):0,task:!!p.goal}
 socket.emit('d2c',{event:'game_state',data:{players,phase:playing?'playing':'lobby'}})
 lastPush=performance.now()
}
function newPlayer(slot){
 const p=new Driver(slot,city);p.model=w.makeDriver(slot)
 p.eye=new T.Vector3();p.aim=new T.Vector3()
 p.model.update(p,0)
 return p
}
function sync(){
 if(!ready)return
 const active=roster.filter(r=>r.connected).map(r=>r.slot).sort((a,b)=>a-b)
 const slots=active.length?active:[1]
 const next=slots.map(id=>users.find(p=>p.slot===id)||newPlayer(id))
 users.forEach(p=>{if(!next.includes(p))p.model.remove()})
 users=next
 if(active.length){playing=true;qrOpen=false}
 arrange();push()
}
function start(mission=false){
 if(!ready)return
 playing=true;qrOpen=false
 if(mission&&!users[0].goal)users[0].action('mission')
 arrange();push()
}
function home(){
 if(roster.some(p=>p.connected)){location.href='/';return}
 $('how').hidden=true;playing=false;qrOpen=true;users[0].reset();users[0].target=-1;arrange();push()
}
function arrange(){
 if(!ready)return
 const W=innerWidth,H=innerHeight
 w.renderer.setSize(W,H,false)
 const n=users.length
 layout=splitCells(n,W,H)
 if(n===2&&W/H<1.22)layout.players=[[0,0,W,Math.floor(H/2)],[0,Math.floor(H/2),W,Math.ceil(H/2)]]
 if(n===3) {
  layout.players[2][2]=W
  layout.board=null
 }
 $('views').replaceChildren()
 $('tools').classList.toggle('active',playing)
 $('intro').classList.toggle('inline',playing)
 $('intro').hidden=playing&&!qrOpen
 $('touch').hidden=!playing||n!==1||!matchMedia('(pointer:coarse)').matches
 for(const id of ['help','friends','mission'])$(id).hidden=!playing
 if(!playing)return
 for(const [idx,p] of users.entries()){
  const [x,y,width,height]=layout.players[idx]
  const cell=document.createElement('div');cell.className='view'
  cell.style.cssText='left:'+x+'px;top:'+y+'px;width:'+width+'px;height:'+height+'px;--player:'+colors[p.slot-1]
  cell.innerHTML='<div class="place"><strong></strong><div></div></div><canvas class="map" width="440" height="440"></canvas><div class="speed"><span></span><small></small></div><div class="hint"></div><div class="toast"></div><div class="pin"></div>'
  $('views').append(cell)
  const find=s=>cell.querySelector(s)
  p.hud={title:find('strong'),sub:find('.place div'),map:find('canvas').getContext('2d'),speed:find('.speed span'),units:find('small'),hint:find('.hint'),toast:find('.toast'),pin:find('.pin')}
  p.cut=true
 }
}
function atlas(plan){
 const el=document.createElement('canvas');el.width=2400;el.height=2520
 const g=el.getContext('2d')
 g.scale(2,2);g.translate(600,240)
 g.fillStyle='#182932';g.fillRect(-600,-240,1200,1260)
 g.fillStyle='#213f38';g.fillRect(-31,111,50,495);g.fillRect(-147,-115,294,115)
 const path=pts=>{g.beginPath();pts.forEach(([x,z])=>g.lineTo(x,z))}
 for(const [loop] of plan.buildings){path(loop);g.fillStyle='#334652';g.fill()}
 g.lineCap=g.lineJoin='round'
 for(const [line,width] of plan.roads){path(line);g.lineWidth=width;g.strokeStyle='#6d787b';g.stroke()}
 return el
}
function minimap(p){
 const c=p.hud.map
 c.fillStyle='#12202b';c.fillRect(0,0,440,440)
 c.save();c.translate(220,220)
 const f=clamp(1.4-Math.abs(p.speed)*.026,.73,1.4)
 c.scale(f,f)
 c.drawImage(map,-2*(p.x+600),-2*(p.z+240))
 function dot(x,z,r,color){
  c.beginPath();c.arc(2*(x-p.x),2*(z-p.z),r/f,0,2*Math.PI)
  c.fillStyle=color;c.fill();c.strokeStyle='#091320';c.lineWidth=3/f;c.stroke()
 }
 if(p.goal){
  c.setLineDash([9/f,7/f]);c.strokeStyle='#f9c759';c.lineWidth=4/f;c.beginPath();c.moveTo(0,0)
  c.lineTo(2*(p.goal.x-p.x),2*(p.goal.z-p.z));c.stroke();c.setLineDash([])
  dot(p.goal.x,p.goal.z,12,'#ffbb34')
 }
 for(const q of users)if(q!==p)dot(q.x,q.z,12,colors[q.slot-1])
 if(!p.car)dot(p.vehicle.x,p.vehicle.z,13,'#79d3ff')
 c.restore()
 c.save();c.translate(220,220);c.rotate(p.a)
 c.beginPath();c.moveTo(0,-26);c.lineTo(-17,18);c.lineTo(0,11);c.lineTo(17,18);c.closePath()
 c.fillStyle='#fff';c.fill();c.strokeStyle='#091522';c.lineWidth=4;c.stroke();c.restore()
 c.fillStyle='white';c.textAlign='center';c.font='900 26px sans-serif';c.fillText('N',220,35)
}
function hud(p){
 const h=p.hud
 txt(h.title,(users.length>1?p.slot+'P   ·   ':'')+city.area(p.x,p.z).name)
 txt(h.sub,p.goal?'광화문 일주  '+(p.target+1)+'/4   ·   '+p.clock.toFixed(1)+' s':p.car?'서울  /  자유 주행':'서울  /  도보 탐색')
 txt(h.speed,p.car?Math.round(Math.abs(p.speed)*3.6):Math.round(dist(p,p.vehicle)))
 txt(h.units,p.car?(p.speed<-.05?'R  KM/H':'KM/H'):'m  ·  내 차')
 h.toast.hidden=p.ttl<=0;txt(h.toast,p.message)
 const kb=users.length===1
 let hint=p.car?(Math.abs(p.speed)<1.6?(kb?'E   ·   내리기':'내리기'):''):p.near?(kb?'E   ·   차에 타기':'차에 타기'):''
 if(p.goal&&p.car&&p.goal.foot&&dist(p,p.goal)<26)hint='정차 후 걸어서 방문하세요'
 h.hint.hidden=!hint;txt(h.hint,hint)
 const goal=!p.car&&!p.near&&!p.goal?.foot?p.vehicle:p.goal
 h.pin.hidden=!goal
 if(goal){
  const delta=wrap(Math.atan2(goal.x-p.x,p.z-goal.z)-p.a-p.look)
  const mark=goal===p.vehicle?'내 차':p.goal.name+(p.goal.foot?' · 도보':' · 차량')
  const dir=Math.abs(delta)<.28?'↑':Math.abs(delta)>2.63?'↶':delta<0?'←':'→'
  txt(h.pin,dir+'  '+mark+'    '+Math.round(dist(p,goal))+' m')
 }
 minimap(p)
}
const actions={KeyE:'enter',KeyC:'camera',KeyR:'reset',KeyM:'mission'}
function act(type){users[0]?.action(type);push()}
function daylight(n){
 if(!w)return
 const state=w.sky.set(n);$('day').textContent=state.label+'   ☼'
 $('day').title='태양 고도 '+state.elevation.toFixed(1)+'°  ·  방위각 '+state.azimuth.toFixed(1)+'°  (L)'
 if(lights)lights.intensity=state.elevation<9?370:0
 nextMinute=Math.floor(Date.now()/60000)+1
 if(lastMode!==-1)w.reflect(users[0].x,users[0].z)
 lastMode=w.sky.mode
}
$('day').onclick=()=>{if(w)daylight(w.sky.mode+1)}
$('go').onclick=()=>start();$('tour').onclick=()=>start(true)
$('friends').onclick=()=>{qrOpen=!qrOpen;$('intro').hidden=!qrOpen}
$('mission').onclick=()=>act('mission')
$('help').onclick=()=>{$('how').hidden=false}
$('close').onclick=()=>{$('how').hidden=true}
$('return').onclick=home
function unlock(e){if(soundEnabled()&&!e.target.closest?.('#pcg-sound')&&motor.ctx?.state!=='running')motor.start()}
addEventListener('pcg-sound-change',e=>{if(e.detail)motor.start()})
addEventListener('keydown',e=>{
 if(!ready||e.ctrlKey||e.metaKey||e.altKey||e.repeat)return
 unlock(e)
 if(e.code==='Escape'){if(!$('how').hidden)$('how').hidden=true;else if(playing){qrOpen=false;$('intro').hidden=true;$('how').hidden=false}return}
 if(!$('how').hidden)return
 if(e.code==='KeyL')daylight(w.sky.mode+1)
 if(!playing&&['Enter','KeyW','ArrowUp'].includes(e.code)){e.preventDefault();start()}
 if(!playing)return
 if(e.code==='Space'||e.code.startsWith('Arrow'))e.preventDefault()
 if(actions[e.code])act(actions[e.code])
 keys.add(e.code)
})
addEventListener('keyup',e=>keys.delete(e.code))
addEventListener('blur',()=>{keys.clear();touch.clear()})
addEventListener('resize',arrange)
addEventListener('pointerdown',unlock,{capture:true})
for(const b of $('touch').querySelectorAll('button')){
 b.onpointerdown=e=>{
  b.setPointerCapture(e.pointerId)
  if(b.dataset.key)touch.set(e.pointerId,b.dataset.key)
  if(b.dataset.act)act(b.dataset.act)
  b.classList.add('pressed')
 }
 b.onlostpointercapture=e=>{touch.delete(e.pointerId);b.classList.remove('pressed')}
}
let drag
$('city').onpointerdown=e=>{
 if(!playing)return
 $('city').setPointerCapture(e.pointerId);drag=e.clientX
}
$('city').onpointermove=e=>{
 if(drag===undefined)return
 const p=users[0],d=(e.clientX-drag)*.006
 if(p.car)p.look=wrap(p.look-d)
 else p.a-=d
 drag=e.clientX
}
$('city').onlostpointercapture=()=>{drag=undefined}
function input(p,now){
 const phone=p.remote&&now-p.remote.now<600?p.remote:{}
 if(p!==users[0])return phone
 const pressed=k=>keys.has(k)||[...touch.values()].includes(k)
 const y=Number(pressed('KeyW')||pressed('ArrowUp'))-Number(pressed('KeyS')||pressed('ArrowDown'))
 const x=Number(pressed('KeyD')||pressed('ArrowRight'))-Number(pressed('KeyA')||pressed('ArrowLeft'))
 if(!x&&!y&&!keys.has('Space'))return phone
 return {x,y,brake:keys.has('Space'),run:keys.has('ShiftLeft')||keys.has('ShiftRight')||touch.size>0,keys:true}
}
function camera(p,dt){
 const c=w.camera
 const chase=p.car,follow=p.a+p.look
 const scan=p.flash>0&&!chase
 const above=p.view===2
 const range=chase?[7.65,1.05,13.6][p.view]:[4,.18,7.2][p.view]
 const height=chase?[3.12,1.32,6.5][p.view]:[1.98,1.64,3.7][p.view]
 const reach=chase?14:scan?19:8
 const eye=V(p.x-range*Math.sin(follow),height,p.z+range*Math.cos(follow))
 const aim=V(p.x+reach*Math.sin(follow),chase?(p.view===1?1.27:1.05):(scan?5:1.45),p.z-reach*Math.cos(follow))
 if(chase&&p.view===1){
  // Left-hand seat just in front of the headrest. Rotate the gaze, not the seat.
  eye.set(p.x-.38*Math.cos(p.a)-.21*Math.sin(p.a),1.15,p.z-.38*Math.sin(p.a)+.21*Math.cos(p.a))
  aim.set(eye.x+reach*Math.sin(follow),.34,eye.z-reach*Math.cos(follow))
 }
 if(!chase&&p.view!==1){
  for(let t=.08;t<=1;t+=.08){
   if(city.hit(mix(p.x,eye.x,t),mix(p.z,eye.z,t),.17)){
    eye.lerp(V(p.x,1.65,p.z),1-(t-.08));break
   }
  }
 }
 if(!playing){
  const a=elapsed*.165
  const narrow=c.aspect<1
  eye.set(p.x+(narrow?2.7:4.25)+Math.sin(a)*.48,1.42+.11*Math.sin(a*.6),p.z+7.1+.33*Math.cos(a))
  aim.set(p.x-(narrow?1.1:5.1),narrow?2.86:1.40,p.z-4)
 }
 const fade=p.cut||!playing||p.view===1?1:1-Math.exp(-dt*(above?6:11))
 p.eye.lerp(eye,fade);p.aim.lerp(aim,fade);p.cut=false
 c.fov=playing?clamp(55+Math.abs(p.speed)*.29+(c.aspect<1?10:0),52,77):(c.aspect<1?73:46)
 if(playing&&p.view===1)c.fov=Math.max(72,c.fov)
 c.position.copy(p.eye);c.lookAt(p.aim);c.updateProjectionMatrix()
}
function render(now){
 const dt=clamp((now-clock)*.001,0,.095);clock=now;elapsed+=dt
 const r=w.renderer,c=w.camera,n=users.length
 city.actors=life.actors.concat(users.map(p=>p.vehicle))
 for(const p of users)if(!p.car)city.actors.push({x:p.x,z:p.z,a:0,radius:.48,half:0})
 for(const p of users){
  if(playing){
   const inp=input(p,now),steps=Math.ceil(dt*90)
   for(let i=0;i<steps;i++)p.step(dt/steps,inp)
  }
  p.model.update(p,dt)
 }
 const first=users[0]
 const pause=!playing||!first.car||document.hidden
 const v=Math.abs(first.speed),g=1+Math.floor(v/8)
 motor.tick({rpm:1550+v*86+(v%8)*320,speed:first.speed,throttle:clamp(v/19,.06,1),brake:0,gear:g,view:0,dt,paused:pause,muted:!soundEnabled()})
 life(dt,elapsed,users);w.plaza(elapsed)
 if(w.sky.mode===3&&Date.now()>=nextMinute*60000)daylight(3)
 w.landmarks.forEach(([obj,range])=>{obj.visible=users.some(p=>dist(p,obj.position)<range)})
 w.sky.follow(first.x,first.z)
 r.shadowMap.autoUpdate=false;r.shadowMap.needsUpdate=true;r.setScissorTest(n>1)
 for(let i=0;i<n;i++){
  const p=users[i],[x,y,width,height]=layout.players[i]
  r.setScissor(x,innerHeight-y-height,width,height);r.setViewport(x,innerHeight-y-height,width,height)
  c.aspect=width/height;camera(p,dt)
  if(lights.intensity){
   const v=p.vehicle
   lights.position.set(v.x+2.41*Math.sin(v.a),.79,v.z-2.41*Math.cos(v.a))
   lampTarget.position.set(v.x+13*Math.sin(v.a),0,v.z-13*Math.cos(v.a))
  }
  p.model.figure.root.visible=!p.car&&p.view!==1
  if(p.view===1&&p.car)for(const m of p.model.glazing)m.visible=false
  w.beacon(p.goal&&!p.goal.foot&&!p.car?p.vehicle:p.goal,elapsed)
  r.render(w.scene,c)
  for(const m of p.model.glazing)m.visible=true
  p.model.figure.root.visible=!p.car
  if(playing)hud(p)
 }
 if(playing)txt($('mission'),first.goal?'일주 중단':'일주 시작')
 if(now-lastPush>180&&roster.length)push()
 requestAnimationFrame(render)
}
async function boot(){
 w=await init($('city'),value=>document.querySelector('progress').value=value)
 city=district(w.plan);map=atlas(w.plan);life=await cityLife(w.scene)
 lights=new T.SpotLight(0xffebc2,580,48,.66,.67,1.45)
 lights.target=lampTarget;w.scene.add(lights,lampTarget)
 ready=true;sync()
 daylight(clamp(parseInt(params.get('light'),10)||0,0,4))
 $('loading').hidden=true;$('buttons').hidden=false
 if(params.has('play'))start(params.has('mission'))
 clock=performance.now();requestAnimationFrame(render)
}
boot().catch(e=>{console.error(e);message('서울을 불러오지 못했습니다. 페이지를 새로고침해 주세요.')})
