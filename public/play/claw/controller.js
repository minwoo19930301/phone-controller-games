import '/claw/i18n.js'
import {WIDTH,DEPTH,toys,nearest} from '/claw/machine.mjs'
import {play} from '/claw/audio.js'
const $=id=>document.getElementById(id)
const socket=io({transports:['websocket','polling'],tryAllTransports:true})
const room=new URLSearchParams(location.search).get('room')
const token=sessionStorage.clawToken ||= crypto.randomUUID?.()||Date.now()+'-'+Math.random()
const ctx=$('board').getContext('2d')
const floor=document.createElement('canvas')
floor.width=990;floor.height=495
let slot=0,color,phase='lobby',ready=false,playing=false,board=[],pointer=null,dir=[0,0],last=0
let cueUntil=0,duration=90,haveDisplay=false,assigned=false
function status(msg=''){
 $('status').textContent=msg;$('status').hidden=!msg
}
function transmit(event,data={}){
 if(socket.connected&&assigned&&haveDisplay)socket.emit('c2d',{event,data})
}
socket.on('connect',()=>socket.emit('join',{role:'controller',room,token}))
socket.on('assigned',p=>{
 slot=p.slot;color=p.color;assigned=true
 $('seat').textContent=p.name
 document.documentElement.style.setProperty('--p',color)
})
socket.on('display_status',p=>{
 haveDisplay=p.connected;status(p.connected?'':'큰 화면 연결 중…')
 if(!p.connected)stop()
})
socket.on('disconnect',()=>{assigned=false;stop();status('서버 연결 중…')})
socket.on('no_room',()=>status('새 QR 코드를 찍어주세요'))
socket.on('room_full',()=>status('방이 가득 찼어요'))
socket.on('ready_state',s=>{
 ready=s.ready.includes(slot);renderReady()
})
function renderReady(){
 $('ready').hidden=phase==='playing'||!assigned
 $('ready').textContent=ready?'준비 취소':'준비'
 $('ready').classList.toggle('on',ready)
 if(phase!=='playing')$('message').textContent=ready?'큰 화면에서 시작해요':'인형을 조준하고 뽑기를 누르세요'
}
$('ready').onclick=()=>{play('tick');transmit(ready?'unready':'start_game')}
function ellipse(c,col,x,y,w,h=w){
 c.beginPath();c.ellipse(x,y,w,h,0,0,Math.PI*2);c.fillStyle=col;c.fill()
}
function drawFloor(){
 const c=floor.getContext('2d')
 c.fillStyle='#65529d';c.fillRect(0,0,floor.width,floor.height)
 for(let i=0;i<50;i++){
  c.fillStyle=i%2===Math.floor(i/10)%2?'#9078c3':'#8671bc'
  c.fillRect(i%10*99,Math.floor(i/10)*99,98,98)
 }
 for(const p of board){
  if(p.hidden)continue
  const {id,body,detail}=toys[p.kind],panda=id==='panda'
  c.save();c.translate((p.x+WIDTH/2)*90,(p.z+DEPTH/2)*90)
  ellipse(c,'#27153370',0,7,41,32)
  for(const s of [-1,1]){
   if(id!=='duck')ellipse(c,panda?detail:body,s*22,-23,12,id==='bun'?23:12)
   if(!panda)ellipse(c,detail,s*22,-23,6,id==='bun'?15:6)
  }
  ellipse(c,body,0,0,39,32)
  for(const s of [-1,1]){
   if(panda)ellipse(c,detail,s*15,-3,10,12)
   ellipse(c,'#281435',s*15,-3,4.7,5.9)
   ellipse(c,'#fffff8',s*15-1,-5,1.9)
   ellipse(c,'#ff848e',s*24,7,5,3)
  }
  ellipse(c,id==='duck'?detail:'#401939',0,5,id==='duck'?13:5,id==='duck'?6:3)
  if(id==='star'){
   c.fillStyle='#fff3a7';c.strokeStyle='#9b5208';c.lineWidth=3;c.beginPath()
   for(const [x,y] of [[-18,-22],[-22,-40],[-10,-34],[0,-48],[10,-34],[22,-40],[18,-22]])c.lineTo(x,y)
   c.closePath();c.fill();c.stroke()
  }
  c.restore()
 }
}
function draw(p){
 ctx.drawImage(floor,0,0)
 if(!p)return
 const x=(p[1]+WIDTH/2)*90,y=(p[2]+DEPTH/2)*90
 const locked=nearest(board,{x:p[1],z:p[2]})
 ctx.save();ctx.translate(x,y)
 ctx.beginPath();ctx.arc(0,0,46,0,Math.PI*2)
 ctx.lineWidth=13;ctx.strokeStyle='#23133c';ctx.stroke()
 ctx.lineWidth=7;ctx.strokeStyle=locked?'#fff3a5':color;ctx.stroke()
 for(let i=0;i<4;i++){
  ctx.rotate(Math.PI/2);ctx.fillStyle='#1a0b35';ctx.fillRect(-7,-67,14,33)
  ctx.fillStyle='white';ctx.fillRect(-4,-65,8,29)
 }
 ctx.restore()
}
socket.on('game_state',s=>{
 if(!s.board)return
 if(phase!==s.phase){
  cueUntil=0;stop()
  if(s.phase==='playing')play('start')
  if(s.phase==='over')play('over')
 }
 phase=s.phase;duration=s.duration
 board=s.board.map(([id,x,z,kind,hidden])=>({id,x,z,kind,hidden}))
 drawFloor();renderReady();frame(s)
})
socket.on('prizes',frame)
function frame(s){
 const mine=s.solo?null:s.p.find(p=>p[0]===slot)
 playing=phase==='playing'&&!!mine&&s.left>0
 const left=phase==='lobby'?duration:Math.ceil(s.left)
 $('timer').textContent=Math.floor(left/60)+':'+String(left%60).padStart(2,'0')
 $('score').textContent=mine?.[3]??0
 $('drop').hidden=$('pad').hidden=!playing
 $('drop').disabled=!playing||mine[5]>=0
 if(phase==='playing'&&performance.now()>cueUntil){
  const str=!mine?'다음 판에 참가해요':mine[5]>=0?'집게 이동 중':'인형을 조준하고 뽑기를 누르세요'
  if($('message').textContent!==str)$('message').textContent=str
 }
 draw(mine)
}
socket.on('cue',e=>{
 play(e.type)
 if(e.type==='win'||e.type==='miss'){
  cueUntil=performance.now()+1050
  $('message').textContent=e.type==='win'?'+'+e.value:'다시 도전!'
 }
})
$('drop').onpointerdown=e=>{
 if(!playing||$('drop').disabled)return
 e.preventDefault();$('drop').disabled=true;transmit('drop')
}
function move(e){
 if(e.pointerId!==pointer)return
 const r=$('pad').getBoundingClientRect(),x=e.clientX-r.left-r.width*.5,z=e.clientY-r.top-r.height*.5
 const d=Math.hypot(x,z),radius=r.width*.28,m=Math.max(d,radius)
 dir=d<radius*.09?[0,0]:[x/m,z/m]
 $('knob').style.transform='translate('+dir[0]*radius+'px,'+dir[1]*radius+'px)'
 if(performance.now()-last>30)update()
}
function update(){
 if(pointer===null||!playing)return
 last=performance.now();transmit('move',{x:dir[0],z:dir[1]})
}
function stop(e){
 if(pointer===null||e?.pointerId!=null&&pointer!==e.pointerId)return
 pointer=null;dir=[0,0];$('knob').style.transform='';transmit('stop')
}
$('pad').onpointerdown=e=>{
 if(pointer!==null||!playing)return
 e.preventDefault();pointer=e.pointerId;$('pad').setPointerCapture(pointer);move(e);update()
}
$('pad').onpointermove=move
for(const event of ['pointercancel','lostpointercapture','pointerup'])$('pad').addEventListener(event,stop)
addEventListener('blur',stop);document.addEventListener('visibilitychange',stop)
setInterval(()=>{if(performance.now()-last>68)update()},50)
