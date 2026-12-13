import {viewport,syncViewport} from './viewport.js'
import {hoodNames} from './hoods.js'
import {mount,$,colors} from './shell.js'
import {createView} from './view.js'
import {layout,say,radar,update,scoreboard,name,toast} from './hud.js'
import {controls} from '/play/seoul/controller.js'
import {haptics} from '/common/haptics.js'
import {arenaFeedback} from '/play/seoul/feedback.mjs'
import {loadingScreen} from '/play/seoul/entry.js'
import {paint} from './loading.mjs'
import {speaker,soundEnabled} from '/common/sound-output.js'

const phone=location.pathname.startsWith('/play/'),query=new URLSearchParams(location.search)
const hasTouch=phone||matchMedia('(pointer:coarse)').matches
mount(phone)
const loading=loadingScreen(),feedback=arenaFeedback()
function pulse(pattern){
 if(phone&&pattern)haptics.buzz(pattern,{noFlash:true,noTone:true})
}
// A second tab can open a different Pages room and change the shared cookie.
// Keep this room's server number on socket reconnects and QR requests.
const srv=/^\d+$/.test(query.get('srv'))?query.get('srv'):null
const roomKey=srv===null?'seoul-room':'seoul-room-'+srv
const socket=io({query:srv===null?{}:{srv},autoConnect:false,transports:['websocket','polling'],tryAllTransports:true})
let seat=0,code=(query.get('room')||'').toUpperCase().trim()
let roster={seats:[],loaded:[],ready:[],bots:false,phase:'lobby',round:0}
let world,drawMap,ready=false,joined=false,loadPromise,latest=null,arena=null,inputs
let focus=1,mode='lobby',camera=0,cells=[],key='',pending=false,solo=false,choiceAt=0
let warningTimer,clock=0,audio,output,misses=0,afterMatch=0
const me=()=>latest?.players.find(p=>p.slot===(phone?seat:1)&&!p.bot)
const actor=()=>latest?.players.find(p=>p.slot===focus)
const interactive=()=>phone?!latest?.keyboard:!!latest?.keyboard&&(mode==='solo'||mode==='broadcast')
const canPlay=()=>!!(ready&&joined&&latest?.phase==='playing'&&!latest.wait&&interactive()&&me()?.alive&&$('manual').hidden&&!$('confirm').open)
function fitScreen(){
 if(syncViewport(hasTouch&&(phone?!!seat:solo))){
  inputs?.reset()
  world?.resize(cells.length||1)
  key=''
 }
}
fitScreen()
function notice(s){
 say($('notice'),s);$('notice').hidden=false
 clearTimeout(warningTimer);warningTimer=setTimeout(()=>$('notice').hidden=true,2400)
}
function dispatch(data,volatile=false){
 if(!socket.connected||!joined)return
 if(data.type==='heal'&&me()){
  const p=me()
  if(!p.heals||p.hp>=100)toast(!p.heals?'힐팩이 없어요':'HP가 가득 찼어요')
 }
 if(data.type==='car'&&me()&&Math.abs(me().speed)>3&&me().car)toast('감속한 뒤 내리세요')
 if(data.type==='move'&&data.fire&&!me()?.gear)toast('먼저 장비를 주워 주세요',850)
 ;(volatile?socket.volatile:socket).emit('arena',data)
}
function enableAudio(){
 if(!soundEnabled()||!window.AudioContext)return
 if(!audio){audio=new AudioContext();output=speaker(audio)}
 if(audio.state==='suspended')audio.resume().catch(()=>{})
}
function tagTone(type){
 if(!soundEnabled()||!output||audio.state!=='running')return
 const hz={heal:630,shield:810,car:194,take:920,down:105,wreck:76,bump:145,wait:490,prism:830,pulse:343,spark:210,frost:1190,arc:1040,gravity:118,star:1370,bloom:600}[type]
 if(!hz)return
 const o=audio.createOscillator(),g=audio.createGain(),t=audio.currentTime
 o.type=type==='spark'?'triangle':'sine'
 o.frequency.setValueAtTime(hz,t);o.frequency.exponentialRampToValueAtTime(hz*(type==='take'||type==='heal'?1.55:.49),t+.14)
 g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(.061,t+.012);g.gain.exponentialRampToValueAtTime(.0001,t+.16)
 o.connect(g).connect(output);o.start();o.stop(t+.17)
}
addEventListener('pointerdown',enableAudio,{passive:true})
addEventListener('keydown',enableAudio,{passive:true})
addEventListener('pcg-sound-change',e=>{if(e.detail)enableAudio()})
function connection(title,reason='',form=false){
 loading.suspend(form)
 if(phone)$('retry').hidden=form
 $('connect').hidden=false;say($('connection'),title);say($('reason'),reason);$('form').hidden=!form
}
$('retry').onclick=()=>location.reload()
$('form').onsubmit=e=>{
 e.preventDefault()
 const n=$('room').value.toUpperCase().trim()
 if(!/^[A-Z0-9]{4}$/.test(n))return say($('reason'),'영문과 숫자 네 자리를 확인하세요.')
 query.set('room',n);location.search=query.toString()
}
function remember(storage,k,v){
 try{if(v)storage.setItem(k,v);return storage.getItem(k)}catch{return null}
}
const fresh=()=>crypto.randomUUID?.()||Math.random().toString(36).slice(2)+Date.now().toString(36)
let token=fresh()
try{token=remember(localStorage,'pcg-token')||token;remember(localStorage,'pcg-token',token)}catch{}
if(!phone)try{code=remember(sessionStorage,roomKey)||''}catch{}
socket.on('connect',()=>{
 socket.emit('join',phone?{role:'controller',room:code,token}:{role:'display',game:'seoul',room:code})
})
socket.on('room',async r=>{
 code=r.code;joined=true
 try{remember(sessionStorage,roomKey,code)}catch{}
 $('connect').hidden=true;say($('code'),code)
 if(ready)dispatch({type:'loaded'})
 try{
  const d=await (await fetch('/api/qr?room='+encodeURIComponent(code)+(srv===null?'':'&srv='+srv))).json()
  if(d.qr)$('qr').src=d.qr
 }catch{notice('QR 코드 대신 방 코드를 입력해 주세요.')}
})
socket.on('assigned',p=>{
 if(p.game!=='seoul'){socket.disconnect();connection('다른 게임의 방이에요','광화문 중계 화면의 방 코드를 입력하세요.',true);return}
 misses=0;personalAvatar=null;seat=p.slot;joined=true;$('connect').hidden=true
 fitScreen()
 loading.resume()
 if(ready)dispatch({type:'loaded'})
 boot()
})
socket.on('disconnect',()=>{joined=false;feedback(null);inputs.reset();connection('다시 연결 중','연결되면 같은 자리로 돌아갑니다.')})
socket.on('connect_error',()=>connection('서버 연결 중','잠시 후 다시 연결합니다.'))
for(const [event,label] of Object.entries({no_room:'방을 찾을 수 없어요',room_expired:'경기가 만료됐어요',room_full:'10명 모두 참가했어요',room_closed:'방이 닫혔어요',replaced:'다른 기기에서 접속했어요',display_replaced:'다른 화면에서 중계 중입니다'})){
 socket.on(event,()=>{
  if(event==='no_room'&&seat&&++misses<=5){
   const id=socket.id
   setTimeout(()=>{if(socket.connected&&socket.id===id&&!joined)socket.emit('join',{role:'controller',room:code,token})},1800)
   return
  }
  socket.disconnect();joined=false;connection(label,phone?'다른 방 코드를 입력할 수 있어요.':'게임 목록에서 새 경기를 열 수 있습니다.',phone)
 })
}
socket.on('room_closing',()=>notice('방 이용 시간이 곧 끝납니다.'))
socket.on('display_status',m=>{if(!m.connected)notice('중계 화면이 다시 연결될 때까지 기다리고 있어요.')})
socket.on('arena:notice',notice)
let personalAvatar=null,lineup=[]
if(phone){
 $('tools').prepend(haptics.mountToggle())
 $('prevHood').onclick=()=>dispatch({type:'avatar',direction:-1})
 $('nextHood').onclick=()=>dispatch({type:'avatar',direction:1})
 socket.on('arena:avatar',avatar=>{
  if(personalAvatar!==null&&personalAvatar!==avatar)pulse([10])
  personalAvatar=avatar
  refreshLobby()
 })
 $('ready').onclick=()=>{
  if(roster.phase==='lobby')dispatch({type:'ready',enabled:!(roster.ready||[]).includes(seat)})
 }
}else{
 socket.on('arena:lineup',players=>{
  lineup=players
  if(ready&&roster.phase==='lobby')world.lineup(players)
 })
 $('bots').onclick=()=>dispatch({type:'bots',enabled:!roster.bots})
 $('start').onclick=()=>dispatch({type:'start'})
 $('leave').onclick=$('exit').onclick=()=>dispatch({type:'lobby'})
}
function refreshLobby(){
 const {seats,loaded,bots,ready:confirmed=[]}=roster
 const loadedAll=ready&&loaded.includes(0)&&seats.every(n=>loaded.includes(n))
 const finished=loadedAll&&seats.every(n=>confirmed.includes(n))
 $('joinLine').hidden=!ready;$('load').hidden=ready;$('choice').hidden=!ready
 const selected=personalAvatar??seat-1
 if(phone){
  const locked=confirmed.includes(seat)
  if(ready&&roster.phase==='lobby')world.preview(seat,personalAvatar)
  $('cast').hidden=!ready||!seat||personalAvatar===null
  $('cast').classList.toggle('locked',locked)
  $('prevHood').disabled=$('nextHood').disabled=locked
  $('ready').disabled=!joined||personalAvatar===null||!loaded.includes(seat)
  $('ready').setAttribute('aria-pressed',String(locked))
  say($('ready'),locked?'준비 취소':'준비하기')
  say($('hoodName'),hoodNames[selected])
  say($('hoodIndex'),locked?'✓  준비 완료':'내 캐릭터  '+String(selected+1).padStart(2,'0')+' / '+hoodNames.length)
  say($('joinInfo'),locked?'메인 화면에서 경기를 시작하면 입장해요.':'준비하면 메인 화면에 내 캐릭터가 나타나요.')
 }else{
  $('start').disabled=!finished||!joined
  $('bots').setAttribute('aria-pressed',String(bots));say($('bots'),bots?'AI 채우기 켜짐':'AI 채우기 꺼짐')
  $('start').innerHTML=(!bots&&seats.length<2?'연습 시작':'경기 시작')+' <span>↗</span>'
  say($('joinInfo'),!ready?'':!seats.length?'키보드·터치로 바로 플레이':finished?'모두 준비됐어요. 경기를 시작하세요.':'참가자 모두 휴대폰에서 준비를 눌러 주세요.')
 }
 say($('count'),phone?seat+'P '+hoodNames[selected]+'   ·   '+code:'참가 '+seats.length+' / 10')
 say($('wait'),!seats.length?'혼자서도 시작 가능':'준비 '+confirmed.length+' / '+seats.length)
 $('runners').innerHTML=Array.from({length:10},(_,i)=>{
  const n=i+1,state=!seats.includes(n)?'':confirmed.includes(n)?'in ready':loaded.includes(n)?'in':'loading'
  return '<b style="--p:'+colors[i]+'" class="'+state+'">'+n+'</b>'
 }).join('')
 say($('after'),phone?'메인 화면에서 대기실로 돌아갈 때까지 기다려 주세요.':'')
}
socket.on('arena:roster',r=>{
 if(phone&&seat&&ready&&r.phase==='lobby'&&roster.phase==='lobby'&&personalAvatar!==null){
  const confirmed=r.ready.includes(seat)
  if(confirmed!==roster.ready.includes(seat))pulse(confirmed?[15,32,28]:[10])
 }
 roster=r
 if(r.phase==='lobby'||(latest&&latest.round!==r.round)){
  feedback(null)
  latest=null;arena=null;pending=false
  mode='lobby';camera=0;key='';solo=false;fitScreen()
  $('lobby').hidden=false;$('hud').hidden=$('end').hidden=$('home').hidden=true
  $('confirm').close();inputs.reset();document.body.classList.remove('touch')
 }
 refreshLobby()
})
socket.on('arena:map',data=>{
 arena={...data,cover:data.cover??arena?.cover??[]}
 if(world)world.setMap(arena)
})
function switchTo(next){
 if(next===mode)return
 inputs.reset()
 mode=next;camera=0;key='';choiceAt=performance.now()
 if(mode==='free'&&document.activeElement?.tagName==='BUTTON')document.activeElement.blur()
 $('hud').classList.remove('first')
}
function setMode(next){
 if(!latest||phone||latest.phase!=='playing'||(latest.keyboard&&hasTouch))return
 if(next==='solo'&&!latest.keyboard)return
 if(next==='solo'&&!me()?.alive)next='follow'
 switchTo(next)
 if(latest.keyboard&&(next==='solo'||next==='broadcast'))focus=1
 if(next==='director'&&!actor()?.alive)cycle()
}
function choose(n){
 if(!latest||latest.phase!=='playing'||(phone&&interactive()&&me()?.alive))return
 const p=latest.players.find(p=>p.slot===n)
 if(!p?.alive){notice(p?n+'P는 탈락했어요.':n+'P는 참가하지 않았어요.');return}
 switchTo('follow')
 focus=n;key=''
}
function cycle(){
 const list=latest?.players.filter(p=>p.alive)||[]
 if(!list.length)return
 const i=list.findIndex(p=>p.slot===focus)
 focus=list[(i+1)%list.length].slot;choiceAt=performance.now();key=''
}
function startFrame(s){
 solo=!phone&&s.keyboard;fitScreen()
 const own=(phone?!s.keyboard:s.keyboard)?me():null
 mode=own&&(phone||hasTouch)?'solo':phone?'follow':'broadcast'
 focus=(own||s.players.find(p=>p.alive)||s.players[0]).slot
 choiceAt=performance.now();camera=0;key=''
 $('hud').classList.remove('first')
 $('lobby').hidden=$('end').hidden=$('manual').hidden=true
 $('hud').hidden=false
 $('home').hidden=phone
 $('switch').hidden=phone||solo&&hasTouch
 $('solo').hidden=!solo
 for(const id of ['grid','director'])$(id).hidden=solo
 $('ribbon').hidden=phone||solo
 $('hud').classList.toggle('multi',!phone&&!solo)
 document.body.classList.toggle('touch',hasTouch&&(phone||solo))
 $('ribbon').innerHTML=s.players.map(p=>'<button id="p'+p.slot+'" style="--p:'+colors[p.slot-1]+'"><span>'+name(p)+'</span><small></small><i></i></button>').join('')
 for(const p of s.players)$('p'+p.slot).onclick=()=>choose(p.slot)
 inputs.reset()
}
socket.on('arena:state',s=>{
 if(!arena||arena.round!==s.round)return
 const first=!latest||s.round!==latest.round
 const oldCar=me()?.car
 latest=s
 if(!first&&oldCar!==me()?.car)inputs.reset()
 if(!ready)return
 if(first)startFrame(s)
 if(phone&&joined)pulse(feedback(s,seat))
 if(s.phase==='over'){
  afterMatch=0
  scoreboard(s);$('end').hidden=false;$('hud').hidden=true
  $('home').hidden=true;$('confirm').close()
 }
 pending=true
})
function setLayout(){
 const k=[mode,viewport.width,viewport.height,focus,latest?.round].join('/')
 if(key===k)return
 key=k;pending=true
 cells=layout(mode,focus,latest?.players||[])
 for(const n of ['broadcast','solo','director','grid','drone','free'])$(n).classList.toggle('active',n===mode)
 $('air').hidden=mode!=='broadcast'
 $('cameraHelp').hidden=mode!=='free'
 $('ribbon').hidden=phone||solo||mode==='broadcast'||mode==='lobby'
 $('hud').classList.toggle('on-air',mode==='broadcast')
 $('cells').replaceChildren()
 if(mode==='grid'){
  for(const {slot,x,y,width,height} of cells){
   const p=latest.players.find(p=>p.slot===slot)
   const el=document.createElement('div');el.className='cell';el.id='g'+slot
   el.style.cssText='left:'+x+'px;top:'+y+'px;width:'+width+'px;height:'+height+'px;--p:'+colors[slot-1]
   el.innerHTML='<span><b>'+name(p)+'</b><small></small></span>';el.onclick=()=>choose(slot)
   $('cells').append(el)
  }
 }
}
function loop(now){
 const dt=clampStep((now-clock)/1000);clock=now
 if(latest){
  const watching=(phone||solo)&&(!interactive()||!me()?.alive)&&!['free','drone','grid'].includes(mode)
  if(watching&&mode!=='broadcast'&&(!actor()?.alive||mode==='solo')){
   mode='follow';camera=0;$('hud').classList.remove('first')
   if(!actor()?.alive)cycle()
  }
  if(mode==='director'&&(!actor()?.alive||now-choiceAt>8500))cycle()
  if(mode==='follow'&&!actor()?.alive)cycle()
  setLayout()
  if(pending){
   const current=actor(),heading=inputs.heading
   update(latest,mode==='solo'&&!current.car&&Number.isFinite(heading)?{...current,a:heading}:current,arena,mode,{phone,playing:!!(interactive()&&me()?.alive),watching,hasTouch,drawMap,tagTone})
   pending=false
  }
 }else setLayout()
 if(latest?.phase!=='over'||afterMatch++<2)world.draw(latest,cells,mode,dt,camera,inputs.offset,inputs.tilt,inputs.heading,inputs.aiming)
 // Wait for both the server's private avatar and the first rendered frame.
 if(loading.active&&joined&&roster.loaded.includes(seat)&&
    (roster.phase==='lobby'?personalAvatar!==null:latest))loading.finish()
 requestAnimationFrame(loop)
}
const clampStep=dt=>Math.max(.001,Math.min(.1,dt))
function boot(){
 return loadPromise??=(async()=>{
  loading.progress(10,'경기장 불러오는 중',phone?code+'  ·  '+seat+'P 연결 완료':'')
  await paint()
  world=await createView(loading.progress)
  loading.progress(98,'화면 준비 중',latest?'경기 상황을 확인하고 있어요.':'내 캐릭터를 확인하고 있어요.')
  await paint()
  drawMap=radar(world.plan)
  if(arena)world.setMap(arena)
  ready=true;refreshLobby()
  if(!phone&&roster.phase==='lobby')world.lineup(lineup)
  if(latest){
   startFrame(latest)
   if(latest.phase==='over'){
    scoreboard(latest);$('end').hidden=false;$('hud').hidden=true;$('home').hidden=true
   }
   pending=true
  }
  if(joined)dispatch({type:'loaded'})
  requestAnimationFrame(loop)
 })().catch(e=>{
  console.error(e)
  loadError(/webgl/i.test(e.message)?'WebGL 2를 지원하는 브라우저에서 다시 열어 주세요.':'네트워크 연결을 확인한 뒤 다시 불러와 주세요.')
 })
}
function loadError(reason){
 socket.disconnect()
 loading.suspend(true)
 $('retry').hidden=false
 connection('경기장을 불러오지 못했어요',reason)
}
const light=()=>world?.light()
const view=()=>{
 if(solo&&mode==='broadcast')setMode('solo')
 camera=(camera+1)%3
 $('hud').classList.toggle('first',camera===1)
}
inputs=controls({dispatch,view,actor,canPlay,select:choose,mode:setMode,light,toast})
for(const n of ['broadcast','solo','director','grid','drone','free'])$(n).onclick=()=>setMode(n)
$('cycle').onclick=cycle
$('day').onclick=light
$('home').onclick=()=>{inputs.reset();$('confirm').showModal()}
$('stay').onclick=()=>$('confirm').close()
$('tutorial').onclick=$('help').onclick=()=>{inputs.reset();$('manual').hidden=false}
$('close').onclick=()=>$('manual').hidden=true
$('full').onclick=async()=>{
 try{
  if(document.fullscreenElement)await document.exitFullscreen()
  else if(document.documentElement.requestFullscreen){
   await document.documentElement.requestFullscreen()
   if(hasTouch)try{await screen.orientation?.lock?.('landscape')}catch{/* CSS fallback */}
  }
  else notice('브라우저 메뉴에서 홈 화면에 추가하면 전체 화면으로 열 수 있어요.')
 }catch{notice('브라우저에서 전체 화면을 허용해 주세요.')}
}
$('city').addEventListener('webglcontextlost',()=>loadError('그래픽 연결이 끊겼어요. 다시 불러와 주세요.'))
addEventListener('resize',fitScreen)
if(phone&&!/^[A-Z0-9]{4}$/.test(code))connection('광화문 배틀로얄','큰 화면의 방 코드를 입력하세요.',true)
else{
 if(phone)loading.progress(5,'방에 연결하는 중','방 코드  '+code)
 socket.connect()
}
if(!phone)boot()
