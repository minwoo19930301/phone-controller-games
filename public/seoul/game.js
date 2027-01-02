import {setNames,seatName,seatLabel} from './names.mjs'
import {createAudience} from './audience.js'
import {nextCameraSlot} from './feeds.mjs'
import {budget,rememberLoss,setQuality,mobile} from './quality.mjs'
import {unpackFrame} from './frame.mjs'
import {MAX_HP,MAX_PLAYERS,GEAR} from './arena.mjs'
import {viewport,syncViewport} from './viewport.js'
import {hoodNames} from './hoods.js'
import {hoodPreview} from './hood-preview.mjs'
import {mount,$,colors} from './shell.js'
import {createView} from './view.js'
import {showSkill,teamLobby,tint,createPlayerOverlay,layout,say,radar,update,scoreboard,name,toast} from './hud.js'
import {controls} from '/play/seoul/controller.js'
import {viewYaw} from '/play/seoul/motion.mjs'
import {loadingScreen} from '/play/seoul/entry.js'
import {paint} from './loading.mjs'
import {createBroadcastAudio,createPlayerAudio} from './broadcast-audio.js'

const phone=location.pathname.startsWith('/play/'),query=new URLSearchParams(location.search)
const hasTouch=phone||matchMedia('(pointer:coarse)').matches
mount(phone)
const audience=createAudience(phone,choose)
const playerOverlay=createPlayerOverlay()
const loading=loadingScreen()
const sound=phone?createPlayerAudio():createBroadcastAudio()
// A second tab can open a different Pages room and change the shared cookie.
// Keep this room's server number on socket reconnects and QR requests.
const srv=/^\d+$/.test(query.get('srv'))?query.get('srv'):null
const roomKey=srv===null?'seoul-room':'seoul-room-'+srv
const socket=io({query:srv===null?{}:{srv},autoConnect:false,transports:['websocket','polling'],tryAllTransports:true})
let seat=0,code=(query.get('room')||'').toUpperCase().trim()
let roster={seats:[],loaded:[],ready:[],bots:true,difficulty:'normal',phase:'lobby',round:0}
let world,drawMap,ready=false,joined=false,loadPromise,latest=null,arena=null,inputs
let focus=1,mode='lobby',camera=0,cells=[],key='',pending=false,solo=false,choiceAt=0
let graphicsLost=false,warningTimer,clock=0,misses=0,afterMatch=0
const me=()=>latest?.players.find(p=>p.slot===(phone?seat:1)&&!p.bot)
const actor=()=>latest?.players.find(p=>p.slot===focus)
const entering=()=>phone&&roster.phase==='playing'&&roster.waiting?.includes(seat)
const selecting=()=>roster.phase==='lobby'||entering()
const ownsSeat=s=>phone?!s?.keyboard||seat!==1:!!s?.keyboard
const interactive=()=>phone?ownsSeat(latest)&&!entering():!!latest?.keyboard&&(mode==='solo'||mode==='broadcast')
const canPlay=()=>!!(ready&&joined&&!graphicsLost&&(!mobile||!document.hidden)&&latest?.phase==='playing'&&!latest.wait&&interactive()&&me()?.alive&&$('manual').hidden&&!$('confirm').open)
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
  if(!p.heals||p.hp>=MAX_HP)toast(!p.heals?'힐팩이 없어요':'HP가 가득 찼어요')
 }
 if(data.type==='car'&&me()&&Math.abs(me().speed)>3&&me().car)toast('감속한 뒤 내리세요')
 ;(volatile?socket.volatile:socket).emit('arena',data)
}
// Touch browsers can defer activation until release. A display must also
// unlock on keyboard start or a click after rejoining a match.
for(const event of ['pointerdown','pointerup','touchend','click','keydown'])addEventListener(event,sound.unlock,{capture:true,passive:true})
addEventListener('pcg-sound-change',e=>{if(e.detail)sound.unlock()})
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
 setNames(r.players)
 try{remember(sessionStorage,roomKey,code)}catch{}
 $('connect').hidden=!graphicsLost;say($('code'),code)
 if(ready)dispatch({type:'loaded'})
 try{
  const d=await (await fetch('/api/qr?room='+encodeURIComponent(code)+(srv===null?'':'&srv='+srv))).json()
  if(!d.qr)throw Error('QR unavailable')
  $('liveQR').onload=()=>{$('expandQR').disabled=false;$('liveQR').hidden=false}
  $('qr').src=d.qr;$('liveQR').src=d.qr
 }catch{notice('QR 코드 대신 방 코드를 입력해 주세요.')}
})
socket.on('assigned',p=>{
 if(p.game!=='seoul'){socket.disconnect();connection('다른 게임의 방이에요','광화문 중계 화면의 방 코드를 입력하세요.',true);return}
 // 다른 게임에서 적어 둔 이름이 있으면 그대로 씁니다(서울은 따로 묻지 않습니다).
 try{const n=localStorage.getItem('pcg_player_name');if(n)socket.emit('set_name',{name:n})}catch{}
 misses=0;preview.reset();seat=p.slot;joined=true;$('connect').hidden=!graphicsLost
 fitScreen()
 loading.resume()
 if(ready)dispatch({type:'loaded'})
 boot()
})
socket.on('disconnect',()=>{joined=false;sound.lobby();inputs.reset();connection('다시 연결 중','연결되면 같은 자리로 돌아갑니다.')})
socket.on('connect_error',()=>connection('서버 연결 중','잠시 후 다시 연결합니다.'))
for(const [event,label] of Object.entries({no_room:'방을 찾을 수 없어요',room_expired:'경기가 만료됐어요',room_full:'50명 모두 참가했어요',room_closed:'방이 닫혔어요',replaced:'다른 기기에서 접속했어요',display_replaced:'다른 화면에서 중계 중입니다'})){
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
const preview=hoodPreview()
let lineup=[]
if(phone){
 function step(direction){
  if(!joined||!socket.connected||!selecting()||roster.ready.includes(seat))return
  preview.step()
  refreshLobby()
  dispatch({type:'avatar',direction})
 }
 $('prevHood').onclick=()=>step(-1)
 $('nextHood').onclick=()=>step(1)
 socket.on('arena:avatar',avatar=>{
  preview.acknowledge(avatar)
  refreshLobby()
 })
 $('ready').onclick=()=>{
  const locked=roster.ready.includes(seat)
  if(selecting()&&(locked||!preview.waiting))dispatch({type:'ready',enabled:!locked})
 }
}else{
 socket.on('arena:lineup',players=>{
  lineup=players
  if(ready&&roster.phase==='lobby'){world.lineup(players);teamLobby(roster,0)}
 })
 $('invite').onclick=()=>{
  const open=$('liveCard').hidden
  $('liveCard').hidden=!open
  $('invite').setAttribute('aria-expanded',String(open))
 }
 $('teams').onclick=()=>dispatch({type:'teams',enabled:!roster.teams})
 $('difficulty').onchange=e=>dispatch({type:'difficulty',level:e.target.value})
 $('bots').onclick=()=>dispatch({type:'bots',enabled:!roster.bots})
 $('start').onclick=()=>dispatch({type:'start'})
 $('leave').onclick=$('exit').onclick=()=>dispatch({type:'lobby'})
}
function refreshLobby(){
 const {seats,loaded,bots,ready:confirmed=[]}=roster
 const loadedAll=ready&&loaded.includes(0)&&seats.every(n=>loaded.includes(n))
 const finished=loadedAll&&seats.every(n=>confirmed.includes(n))
 $('joinLine').hidden=!ready;$('load').hidden=ready;$('choice').hidden=!ready
 const selected=preview.shown??preview.requested??Math.max(0,seat-1)%hoodNames.length
 if(phone){
  const locked=confirmed.includes(seat),late=entering()
  const waiting=preview.waiting&&!locked
  $('cast').setAttribute('aria-busy',String(waiting))
  $('cast').hidden=!ready||!seat||preview.requested===null
  $('cast').classList.toggle('locked',locked)
  $('prevHood').disabled=$('nextHood').disabled=locked
  $('ready').disabled=!joined||waiting||preview.requested===null||!loaded.includes(seat)
  $('ready').setAttribute('aria-pressed',String(locked))
  say($('ready'),locked?'준비 취소':waiting?'불러오는 중…':late?'준비하고 참가':'준비하기')
  say($('hoodName'),hoodNames[selected])
  if(ready&&seat&&preview.requested!==null)showSkill(selected)
  const status=preview.choosing||preview.requested===null?'선택 중…':hoodNames[preview.requested]+' 로딩 중…'
  say($('hoodIndex'),locked?'✓  준비 완료':waiting?status:'내 캐릭터  '+String(selected+1).padStart(2,'0')+' / '+hoodNames.length)
  say($('joinInfo'),late?'지금 참가하면 '+roster.joinHP+' HP로 시작해요.':locked?'메인 화면에서 경기를 시작하면 입장해요.':'준비하면 메인 화면에 내 캐릭터가 나타나요.')
 }else{
  const spots=roster.joinableCount||0
  // 판이 도는 동안에는 QR 을 처음부터 펼쳐 둡니다(접으면 그 판에는 접힌 채).
  const wasHidden=$('joinLive').hidden
  $('joinLive').hidden=roster.phase!=='playing'||!spots
  if(wasHidden&&!$('joinLive').hidden){$('liveCard').hidden=false;$('invite').setAttribute('aria-expanded','true')}
  if($('joinLive').hidden){
   if($('joinLive').classList.contains('enlarged'))audience.shrink()
   $('liveCard').hidden=true
   $('invite').setAttribute('aria-expanded','false')
  }
  say($('spots'),spots+'자리')
  say($('liveCode'),code)
  say($('liveCost'),'지금 참가 · '+(roster.joinHP??MAX_HP)+' HP')
  $('teams').setAttribute('aria-pressed',String(!!roster.teams))
  $('start').disabled=!finished||!joined
  $('bots').setAttribute('aria-pressed',String(bots));say($('bots'),bots?'AI 켜짐':'빈자리 AI 꺼짐')
  $('difficulty').hidden=!bots
  $('difficulty').value=roster.difficulty||'normal'
  $('start').innerHTML=(!bots&&seats.length<2?'연습 시작':'경기 시작')+' <span>↗</span>'
  say($('joinInfo'),!ready?'':!seats.length?'키보드·터치로 바로 플레이':finished?'모두 준비됐어요. 경기를 시작하세요.':'참가자 모두 휴대폰에서 준비를 눌러 주세요.')
 }
 say($('count'),phone?seat+'P '+hoodNames[selected]+'   ·   '+code:'참가 '+seats.length+' / '+MAX_PLAYERS)
 say($('wait'),entering()?'중도 참가 · '+roster.joinHP+' HP':!seats.length?'혼자서도 시작 가능':'준비 '+confirmed.length+' / '+seats.length)
 const shown=Math.min(MAX_PLAYERS,Math.max(10,Math.ceil(Math.max(0,...seats)/10)*10))
 $('runners').classList.toggle('large',shown>10)
 $('runners').innerHTML=Array.from({length:shown},(_,i)=>{
  const n=i+1,state=!seats.includes(n)?'':confirmed.includes(n)?'in ready':loaded.includes(n)?'in':'loading'
  return '<b style="--p:'+colors[i]+'" class="'+state+'">'+n+'</b>'
 }).join('')
 say($('after'),phone?'전체 순위는 큰 화면에서 확인하세요.':'')
 teamLobby(roster,phone?seat:0)
}
socket.on('arena:roster',r=>{
 roster=r
 if(phone&&(!selecting()||r.ready.includes(seat)&&preview.choosing))preview.leave()
 if(selecting()||(latest&&latest.round!==r.round)){
  sound.lobby()
  latest=null;arena=null;pending=false
  audience.reset()
  mode='lobby';camera=0;key='';solo=false;fitScreen()
  $('lobby').hidden=false;$('hud').hidden=$('end').hidden=$('home').hidden=true
  $('confirm').close();inputs.reset();document.body.classList.remove('touch')
 }
 refreshLobby()
})
socket.on('arena:map',data=>{
 // A reconnect during a server rollout can still deliver an older map.
 const loot=data.loot.filter(o=>o.type==='heal'||Object.hasOwn(GEAR,o.type))
 arena={...data,loot,cover:data.cover??arena?.cover??[]}
 if(world)world.setMap(arena)
})
function switchTo(next){
 audience.close()
 world?.setFreeLook(next==='free')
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
 if(p?.respawnAt){notice(n+'P는 부활 대기 중이에요.');return}
 if(!p?.alive){notice(p?n+'P는 탈락했어요.':n+'P는 참가하지 않았어요.');return}
 switchTo('follow')
 focus=n;key=''
}
function cycle(){
 const next=nextCameraSlot(latest?.players||[],focus,mode==='director'?latest.effects:[])
 if(next===null)return
 focus=next;choiceAt=performance.now();key=''
}
function startFrame(s){
 solo=!phone&&s.keyboard;fitScreen()
 const own=ownsSeat(s)?me():null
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
 syncParticipants(s)
 inputs.reset()
}
let participants=''
function syncParticipants(s){
 const ids=s.players.map(p=>p.slot+(p.bot?'b':'p')+(p.team||'')).join('/')
 if(participants===ids)return
 participants=ids;key=''
 $('ribbon').replaceChildren(...s.players.map(p=>{
  const b=document.createElement('button')
  b.id='p'+p.slot;b.style.setProperty('--p',tint(p))
  b.innerHTML='<span></span><small></small><i></i>'
  b.firstElementChild.textContent=s.players.length>14?seatLabel(p,4):name(p)
  b.onclick=()=>choose(p.slot)
  return b
 }))
}
socket.on('players',p=>{
 setNames(p.players)
 participants=''
})
// 큰 화면: 경기 중에 사람이 들어오면 잠깐 알립니다.
function announce(previous,s){
 if(phone||!previous||previous.round!==s.round)return
 const before=new Set(previous.players.filter(p=>!p.bot).map(p=>p.slot))
 const fresh=s.players.filter(p=>!p.bot&&!before.has(p.slot)).map(p=>p.slot)
 if(fresh.length)setTimeout(()=>toast(fresh.map(seatName).join(', ')+' 합류',2800),900)
}
socket.on('arena:state',packet=>{
 const s=unpackFrame(packet)
 if(entering()||!arena||arena.round!==s.round)return
 const first=!latest||s.round!==latest.round
 const previous=me()
 announce(latest,s)
 latest=s
 if(!first&&previous?.car!==me()?.car&&interactive())inputs.reset(previous)
 if(!ready)return
 if(first)startFrame(s)
 else if(ownsSeat(s)&&previous?.alive!==me()?.alive){
  if(me()?.alive){
   focus=me().slot;key=''
   switchTo('solo')
  }
  inputs.reset()
 }
 if(!first)syncParticipants(s)
 sound.frame(s,phone?me():null)
 if(s.phase==='over'){
  afterMatch=0
  audience.reset()
  scoreboard(s,phone&&ownsSeat(s)?seat:0)
  $('end').hidden=false;$('hud').hidden=true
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
   el.style.cssText='left:'+x+'px;top:'+y+'px;width:'+width+'px;height:'+height+'px;--p:'+tint(p)
   el.innerHTML='<span><b></b><small></small></span>';el.onclick=()=>choose(slot)
   el.querySelector('b').textContent=name(p)
   $('cells').append(el)
  }
 }
}
function loop(now){
 // Queue before invoking HUD or renderer code so an isolated bad frame
 // cannot permanently stop the controller while the match continues.
 requestAnimationFrame(loop)
 if(graphicsLost||document.hidden||!budget.draw(now,latest?.phase==='playing'&&!latest.wait,mode))return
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
  const own=mode==='solo'&&interactive()&&latest.phase==='playing'&&!latest.wait&&me()?.alive?me():null
  const yaw=viewYaw(own,inputs.heading,inputs.offset)
  playerOverlay(latest,own,yaw,inputs.aiming,now)
  if(pending){
   const current=actor()
   const shown=current?{...current,a:own?yaw:viewYaw(current)}:current
   update(latest,shown,arena,mode,{owner:ownsSeat(latest)?me():null,phone,playing:!!(interactive()&&me()?.alive),watching,hasTouch,drawMap})
   audience.update(latest,mode,watching,focus)
   pending=false
  }
 }else setLayout()
 if(phone&&!latest&&selecting()&&preview.waiting&&
    preview.update(index=>world.preview(seat,index)))refreshLobby()
 if(latest?.phase!=='over'||afterMatch++<(budget.safe?MAX_PLAYERS:Math.ceil(MAX_PLAYERS/2)))world.draw(latest,cells,mode,dt,camera,inputs.offset,inputs.tilt,inputs.heading,inputs.aiming)
 // Wait for both the server's private avatar and the first rendered frame.
 if(loading.active&&joined&&roster.loaded.includes(seat)&&
    (selecting()?!preview.waiting:latest))loading.finish()
}
const clampStep=dt=>Math.max(.001,Math.min(.1,dt))
function boot(){
 return loadPromise??=(async()=>{
  loading.progress(10,'경기장 불러오는 중',phone?code+'  ·  '+seat+'P 연결 완료':'')
  await paint()
  world=await createView(loading.progress,()=>preview.requested??Math.max(0,seat-1)%hoodNames.length)
  loading.progress(98,'화면 준비 중',latest?'경기 상황을 확인하고 있어요.':'내 캐릭터를 확인하고 있어요.')
  await paint()
  drawMap=radar(world.plan)
  if(arena)world.setMap(arena)
  ready=true;refreshLobby()
  if(!phone&&roster.phase==='lobby'){world.lineup(lineup);teamLobby(roster,0)}
  if(latest){
   startFrame(latest)
   if(latest.phase==='over'){
    scoreboard(latest,phone&&ownsSeat(latest)?seat:0)
    $('end').hidden=false;$('hud').hidden=true;$('home').hidden=true
   }
   pending=true
  }
  if(joined&&!graphicsLost)dispatch({type:'loaded'})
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
function showQuality(){
 if(!phone)return
 const button=$('saving'),options=$('qualityOptions')
 button.setAttribute('aria-expanded','false')
 options.hidden=true
 say(button,{auto:'화질 자동',high:'고화질',saving:'화질 절약'}[budget.mode])
 for(const option of options.children)option.setAttribute('aria-pressed',String(option.dataset.quality===budget.mode))
}
if(phone){
 const button=$('saving'),options=$('qualityOptions')
 showQuality()
 button.onclick=()=>{
  if(budget.safe)return notice('화면 복구 후에는 이 탭에서 절약 모드로 유지해요.')
  options.hidden=!options.hidden
  button.setAttribute('aria-expanded',String(!options.hidden))
 }
 for(const option of options.children)option.onclick=()=>{
  setQuality(option.dataset.quality)
  showQuality()
  notice({auto:'자동  ·  화면이 부드러워지면 화질도 다시 올라가요.',saving:'절약  ·  해상도와 초당 프레임을 낮춰요.',high:'고화질  ·  해상도를 높게 유지해요.'}[budget.mode])
 }
 document.addEventListener('pointerdown',e=>{
  if(!options.hidden&&!button.contains(e.target)&&!options.contains(e.target))showQuality()
 },true)
 document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!options.hidden){showQuality();button.focus()}
 })
}
document.addEventListener('visibilitychange',()=>{budget.reset();clock=0})
// Three restores its own WebGL objects on this same canvas. Keep the socket
// joined while it does so, including the seat and most recent server frame.
$('city').addEventListener('webglcontextlost',e=>{
 e.preventDefault()
 graphicsLost=true;inputs.reset();budget.lower();rememberLoss();showQuality()
 $('retry').hidden=false
 connection('화면을 복구하고 있어요','경기는 계속 진행 중이에요. 복구가 늦어지면 다시 불러와 주세요.')
})
$('city').addEventListener('webglcontextrestored',()=>{
 if(!graphicsLost)return
 requestAnimationFrame(()=>{
  if($('city').getContext('webgl2')?.isContextLost())return
  world?.restoreGraphics()
  graphicsLost=false;clock=0;pending=!!latest;afterMatch=0
  if(!phone)$('retry').hidden=true
  if(!joined)return
  $('connect').hidden=true
  if(!ready){loading.resume();return}
  if(!roster.loaded.includes(seat))dispatch({type:'loaded'})
  notice('화면 복구 완료  ·  가벼운 화질로 계속합니다.')
 })
})
addEventListener('resize',fitScreen)
if(phone&&!/^[A-Z0-9]{4}$/.test(code))connection('광화문 배틀로얄','큰 화면의 방 코드를 입력하세요.',true)
else{
 if(phone)loading.progress(5,'방에 연결하는 중','방 코드  '+code)
 socket.connect()
}
if(!phone)boot()
