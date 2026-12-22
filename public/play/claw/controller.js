// 인형 뽑기 폰. 기울여서 집게를 옮기고 큰 버튼으로 내립니다. 센서가 없으면 패드로 바뀝니다.
import '/claw/i18n.js'
import {BOX,toys} from '/claw/rules.mjs'
import {tracker,upVector} from '/claw/tilt.mjs'
import {play} from '/claw/audio.js'
import {requestMotionPermission} from '/common/motion.js'
import {t} from '/common/i18n.js'
const $=id=>document.getElementById(id)
const socket=io({transports:['websocket','polling'],tryAllTransports:true})
const room=new URLSearchParams(location.search).get('room')
const token=sessionStorage.clawToken ||= crypto.randomUUID?.()||Date.now()+'-'+Math.random()
const ctx=$('map').getContext('2d')
const SENSOR_WAIT=2500
let slot=0,slotName='…',color='#ff9ab7',phase='lobby',ready=false,assigned=false,haveDisplay=false,solo=false
let board=[],claws=[],duration=90,left=90,code=0,playing=false
let cueText='',cueUntil=0,cueTone=''
// 센서
const mustAsk=typeof window.DeviceOrientationEvent?.requestPermission==='function'
let want='tilt',granted=!mustAsk,denied=false,up=null,waitFrom=performance.now()
const hand=tracker()
let tilt=[0,0],drag=[0,0],pointer=null,sending=false,lastSend=0
const angle=()=>screen.orientation?.angle??window.orientation??0
// 폰을 가만히 두면 값이 새로 안 올 수 있어, 한 번이라도 왔으면 기울이기로 봅니다.
const tilting=()=>want==='tilt'&&!!up

function transmit(event,data={}){
 if(socket.connected&&assigned&&haveDisplay)socket.emit('c2d',{event,data})
}
function status(msg=''){
 $('status').textContent=msg?t(msg):'';$('status').hidden=!msg
}
function onOrientation(e){
 if(e.beta==null||e.gamma==null)return
 up=upVector(e.beta,e.gamma)
 tilt=hand.read(up,performance.now(),angle())
}
addEventListener('deviceorientation',onOrientation)
function recalibrate(quiet){
 if(!up){if(!quiet)cue('센서 값이 아직 없어요','bad');return}
 hand.center(up);tilt=[0,0]
 if(!quiet){cue('지금 자세를 중앙으로 맞췄어요','good');play('tick')}
}
// iOS 는 탭(click) 안에서 물어야 합니다.
let asking=false
async function ask(){
 if(granted||asking)return
 asking=true
 const answer=await requestMotionPermission()
 asking=false
 granted=answer==='granted';denied=!granted
 waitFrom=performance.now();paint()
}
if(mustAsk)addEventListener('click',ask,{capture:true,once:true})
$('enable').onclick=ask
const turned=()=>{hand.turned(performance.now());tilt=[0,0]}
screen.orientation?.addEventListener?.('change',turned)
addEventListener('orientationchange',turned)

socket.on('connect',()=>socket.emit('join',{role:'controller',room,token}))
socket.on('assigned',p=>{
 slot=p.slot;color=p.color;assigned=true
 slotName=p.name
 document.documentElement.style.setProperty('--p',color)
 status();paint()
})
socket.on('display_status',p=>{
 haveDisplay=p.connected;status(p.connected?'':'큰 화면 연결 중…')
 if(!p.connected)release()
})
socket.on('disconnect',()=>{assigned=false;release();status('서버 연결 중…')})
socket.on('no_room',()=>status('새 QR 코드를 찍어주세요'))
socket.on('room_full',()=>status('방이 가득 찼어요'))
socket.on('ready_state',s=>{ready=s.ready.includes(slot);paint()})
$('ready').onclick=()=>{play('tick');ask();transmit(ready?'unready':'start_game')}

function cue(text,tone='',ms=1700){
 cueText=text;cueTone=tone;cueUntil=performance.now()+ms;paint()
}
const cues={
 grip:['잡았어요!','good'],slip:['미끄러졌어요','bad'],close:['거의 다 왔어요','warm'],near:['거의 다 왔어요','warm'],miss:['헛잡았어요','bad']
}
socket.on('cue',e=>{
 if(e.type==='win'){
  play('win');cue(t('+{n}점 뽑았어요!',{n:e.value}),'win',2600)
  return
 }
 if(!cues[e.type])return
 const [text,tone]=cues[e.type]
 play(e.type==='close'||e.type==='near'?'aah':e.type)
 // 방금 뽑은 축하는 다른 알림이 덮지 않습니다.
 if(cueTone==='win'&&performance.now()<cueUntil)return
 cue(e.type==='grip'&&e.strong?'꽉 잡았어요!':text,tone,tone==='warm'?2200:1700)
})

function frame(s){
 if(s.p)claws=s.p
 if(s.b)board=s.b
 left=s.left
 const mine=solo?null:claws.find(p=>p[0]===slot)
 playing=phase==='playing'&&!!mine
 code=mine?.[5]??0
 $('score').textContent=mine?.[3]??0
 const sec=Math.ceil(phase==='lobby'?duration:left)
 $('timer').textContent=Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0')
 paint();draw()
}
socket.on('game_state',s=>{
 if(!s.b)return
 solo=s.solo;duration=s.duration
 if(phase!==s.phase){
  cueUntil=0;release()
  if(s.phase==='playing'){play('start');hand.center(up);tilt=[0,0];waitFrom=performance.now()}
  if(s.phase==='over')play('over')
 }
 phase=s.phase
 if(phase!=='playing'){claws=[];board=s.b}
 frame(s)
})
socket.on('prizes',frame)

// 큰 화면 이름표와 같은 이름을 적습니다(이름은 공통 이름 창이 이 폰에 저장해 둡니다).
function ownName(){try{return localStorage.getItem('pcg_player_name')}catch{return ''}}
function paint(){
 const now=performance.now(),useTilt=tilting()
 const waiting=want==='tilt'&&granted&&!up&&now-waitFrom<SENSOR_WAIT
 const name=ownName()||slotName
 if($('seat').textContent!==name)$('seat').textContent=name
 $('main').dataset.playing=playing?'1':'0'
 $('ready').hidden=phase==='playing'||!assigned
 $('ready').textContent=t(ready?'준비 취소':'준비')
 $('ready').classList.toggle('on',ready)
 $('pad').classList.toggle('touch',!useTilt)
 $('pad').setAttribute('data-mode',useTilt?'tilt':'pad')
 $('drop').hidden=!playing
 $('drop').disabled=!playing||code>0||left<=0
 $('mode').textContent=t(useTilt?'패드로 바꾸기':'기울이기로 바꾸기')
 $('recal').hidden=!useTilt
 $('enable').hidden=granted||useTilt||want!=='tilt'||denied
 $('hint').textContent=t(useTilt?'폰을 기울여요':waiting?'센서를 기다려요':'여기를 끌어요')
 let text,tone=''
 if(now<cueUntil){text=t(cueText);tone=cueTone}
 else if(phase==='over'){text=t('끝났어요! 큰 화면에서 순위를 봐요')}
 else if(phase!=='playing')text=t(ready?'큰 화면에서 시작해요':'벽 너머로 떨어뜨리면 내 것이에요')
 else if(!playing)text=t('다음 판에 참가해요')
 else if(left<=0)text=t('시간이 다 됐어요')
 else if(code===2)text=t('들어 올렸어요…')
 else if(code===1)text=t('집게가 움직여요')
 else if(want==='tilt'&&denied)text=t('센서를 쓸 수 없어 패드로 해요')
 else if(want==='tilt'&&!useTilt&&!waiting&&granted)text=t('센서가 안 와서 패드로 해요')
 else text=t(useTilt?'폰을 기울여 조준하고 내려요':'패드로 조준하고 내려요')
 if($('message').textContent!==text)$('message').textContent=text
 $('message').className=tone
}
function draw(){
 const c=ctx,W=$('map').width,H=$('map').height,x0=-BOX.w/2,z0=-BOX.d/2,depth=BOX.d+BOX.trough,k=W/BOX.w
 const X=x=>(x-x0)*k,Z=z=>(z-z0)*(H/depth)
 c.fillStyle='#5b45a0';c.fillRect(0,0,W,H)
 c.fillStyle='#160b35';c.fillRect(0,Z(BOX.d/2),W,H-Z(BOX.d/2))
 c.fillStyle='#ffd36b';c.fillRect(0,Z(BOX.d/2)-7,W,8)
 c.fillStyle='#fff6c4';c.font='900 26px sans-serif';c.textAlign='center';c.textBaseline='middle'
 c.fillText('▼ ▼ ▼',W/2,(Z(BOX.d/2)+H)/2)
 for(const [x,z,kind] of board){
  c.beginPath();c.arc(X(x),Z(z),kind===5?.46*k:.37*k,0,7)
  c.fillStyle=toys[kind].body;c.fill()
  if(kind===6){c.fillStyle='#fff';c.font=`900 ${.42*k}px sans-serif`;c.fillText('★',X(x),Z(z))}
 }
 const mine=claws.find(p=>p[0]===slot)
 if(!mine||phase!=='playing')return
 const x=X(mine[1]),z=Z(mine[2])
 for(const [width,style,r] of [[14,'#180b33',.56],[7,color,.56],[4,'#fff',.2]]){
  c.beginPath();c.arc(x,z,r*k,0,7);c.lineWidth=width;c.strokeStyle=style;c.stroke()
 }
 c.lineWidth=5;c.strokeStyle='#fff';c.setLineDash([9,9]);c.beginPath();c.moveTo(x,z+.62*k);c.lineTo(x,Z(BOX.d/2));c.stroke();c.setLineDash([])
}
$('drop').onpointerdown=e=>{
 if(!playing||$('drop').disabled)return
 e.preventDefault();$('drop').disabled=true;code=1
 quiet();transmit('drop');play('down');cue('내려가요','')
}
function padMove(e){
 if(e.pointerId!==pointer)return
 const r=$('pad').getBoundingClientRect(),x=e.clientX-r.left-r.width/2,z=e.clientY-r.top-r.height/2
 const d=Math.hypot(x,z),radius=r.width*.3,m=Math.max(d,radius)
 drag=d<radius*.12?[0,0]:[x/m,z/m]
}
// 집게가 움직이는 동안에는 보내기만 멈춥니다. 대고 있던 엄지는 집게가 돌아오면 바로 다시 듣습니다.
function quiet(){
 if(sending){sending=false;transmit('stop')}
}
function release(){
 pointer=null;drag=[0,0];quiet()
}
$('pad').onpointerdown=e=>{
 if(pointer!==null||tilting())return
 e.preventDefault();pointer=e.pointerId
 try{$('pad').setPointerCapture(pointer)}catch{}
 padMove(e)
}
$('pad').onpointermove=padMove
for(const event of ['pointercancel','lostpointercapture','pointerup'])$('pad').addEventListener(event,e=>{if(e.pointerId===pointer)release()})
$('mode').onclick=()=>{
 const toPad=tilting()
 release();want=toPad?'pad':'tilt'
 if(!toPad){
  hand.center(up);tilt=[0,0];waitFrom=performance.now();ask()
  if(denied)cue('센서를 쓸 수 없어 패드로 해요','bad')
 }
 play('tick');paint()
}
$('recal').onclick=()=>recalibrate(false)
addEventListener('blur',release);document.addEventListener('visibilitychange',release)
setInterval(()=>{
 const vector=tilting()?tilt:drag
 const knob=$('pad').clientWidth*.3
 $('knob').style.transform=`translate(${vector[0]*knob}px,${vector[1]*knob}px)`
 $('pad').classList.toggle('active',!!(vector[0]||vector[1]))
 if(!playing||code>0||left<=0||document.hidden){quiet();return}
 if(vector[0]||vector[1]){
  sending=true;transmit('move',{x:Math.round(vector[0]*100)/100,z:Math.round(vector[1]*100)/100})
 }else quiet()
},50)
setInterval(paint,200)
paint();draw()
window.__clawPhone={onOrientation,recalibrate,get mode(){return tilting()?'tilt':'pad'},get tilt(){return tilt},get playing(){return playing}}
