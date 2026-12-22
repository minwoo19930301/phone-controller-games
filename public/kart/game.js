// Kart Game uses the existing kart room ID to preserve QR links and reconnections.
import {Drive,Road,LEN,clamp,updatePack,lateSpot} from './drive.js'
import {ITEMS,collect,activate,updatePatches,emblem} from './items.js'
import {garage,selection,spec,KARTS} from './garage.mjs'
import {COURSES,coursePoints,miniMap} from './routes.mjs'
import {World} from './world.js'
import {Motor} from './sound.js'
import {splitCells} from './layout.js'
import {createSettings,fields,PLAYER_COLORS} from '/common/settings.js'
import {createTutorialBoard} from '/common/tutorial-board.js'
import {sendHaptic} from '/common/haptics.js'
import {soundEnabled} from '/common/sound-output.js'
import {mountSwitcher,t} from '/common/i18n.js'
import './i18n.js'

const $=id=>document.getElementById(id), query=new URLSearchParams(location.search)
const time=ms=>Math.floor(ms/60000)+':'+((Math.floor(ms)%60000)/1000).toFixed(3).padStart(6,'0')
const GHOST_S=3
const motor=new Motor(), keys=new Set()
const socket=io({transports:['websocket','polling'],tryAllTransports:true})
let roster=[],ready=new Set(),phase='lobby',sub='',demo=false,road,world,preview,people=[],cars=[],lastPush=0,waiting=false
const choices=new Map(),tracks=new Map()
const keyboardSetup=garage($('garage'),t,choice=>{if(preview)preview.kart=choice.kart})
let preferred=query.get('course')
try{preferred ||= sessionStorage.getItem('kart-course')}catch{}
let circuit=COURSES.find(c=>c.id===preferred)||COURSES[0]
// 한 판이 3분 안에 끝나게 코스마다 바퀴 수를 정합니다(routes.mjs, 한 바퀴 65~80초). 시험용 ?laps=N 이 있으면 그 값.
const lapsOf=course=>clamp(parseInt(query.get('laps'),10)||course.laps,1,9)
let laps=lapsOf(circuit)
let itemMode=false,packRace=false,patches=[]
let clock=0,grid=0,lights=0,carry=0,deadline=Infinity,diff='easy',layout,local=false
const settings=createSettings({game:'kart',keys:false,fields:[
 fields.difficulty({hints:{easy:'자동 가속과 코너 보조',normal:'페달 직접 조작과 코너 보조',hard:'조향과 제동 직접 조작'}}),
 fields.choice('session','주행 모드',[{value:'items',label:'아이템전',tone:'#ffc651'},{value:'race',label:'레이스',tone:'#ff7440'},{value:'time',label:'기록 도전',tone:'#58d9c9'}],{default:'items'})
]})
settings.attach(socket);settings.mount($('setBox'));settings.onChange(()=>push())
createTutorialBoard({mount:$('tutBox')}).attach(socket)
mountSwitcher($('langBox'),{reload:true,compact:true})
$('hint').innerHTML=t('큰 화면에서 시작하면 바로 들어가요')
$('again').innerHTML=t('큰 화면에서 시작하면 바로 들어가요')
const send=(event,data,slot)=>{if(socket.connected)socket.emit('d2c',{event,data,slot})}
function connect(){
 let room=query.get('room')
 try{room ||= sessionStorage.getItem('pcg-kart-room')}catch{}
 socket.emit('join',{role:'display',game:'kart',room:room||null})
}
socket.on('connect',connect)
socket.on('room',async r=>{
 if(r.fresh&&phase!=='lobby'&&!local)home()
 try{sessionStorage.setItem('pcg-kart-room',r.code)}catch{}
 $('code').textContent=$('codeMini').textContent=r.code
 roster=r.players||[];slots();push()
 try{
  const qr=await (await fetch('/api/qr?room='+encodeURIComponent(r.code))).json()
  $('qr').src=$('qrMini').src=qr.qr
  $('url').textContent=qr.url.replace(/^https?:\/\//,'')
 }catch{$('url').textContent=t('회선 연결 중')}
})
socket.on('display_replaced',()=>{home();$('replaced').hidden=false;socket.disconnect()})
socket.on('players',({players})=>{
 roster=players||[]
 if(local&&roster.some(p=>p.connected))home()
 if(phase==='playing'){
  for(const p of roster.filter(p=>p.connected)){
   const known=people.find(h=>h.slot===p.slot)
   if(known){rename(known,p);continue}
   if(deadline===Infinity)join(p)
  }
 }
 slots();push()
})
function rename(car,p){
 const name=identity(p).name
 if(car.name===name)return
 car.name=name
 const label=car.cell?.querySelector('.driver b')
 if(label)label.textContent=name
}
// 중간 참가: 맨 뒤 CPU 차를 이어받고, CPU 차가 없으면 꼴찌 차 뒤에 새 차를 세웁니다. 잠깐 유령이라 부딪히지 않습니다.
function join(p){
 const rest=cars.filter(c=>!c.done)
 if(!rest.length||people.length>=9)return
 let car=order().reverse().find(c=>c.cpu&&!c.done)
 if(car)Object.assign(car,identity(p),{late:sub==='race',cpu:false,bot:!!p.bot,pace:1,assist:diff!=='hard',input:null})
 else{
  car=entrant(p,cars.length)
  if(sub==='race'){Object.assign(car,lateSpot(rest,LEN),{late:true,partial:true});car.speed=Math.min(...rest.map(c=>c.speed))}
  cars.push(car)
 }
 if(sub==='race')car.ghost=GHOST_S
 people.push(car);people.sort((a,b)=>a.slot-b.slot);arrange()
 // 폰이 이름을 보내는 데 잠깐 걸립니다.
 setTimeout(()=>toast(t('{name} 합류',{name:car.name})),900)
}
let toastTimer=0
function toast(text){
 const el=$('toast')
 el.textContent=text;el.hidden=false
 clearTimeout(toastTimer);toastTimer=setTimeout(()=>{el.hidden=true},2800)
}
socket.on('ready_state',s=>{ready=new Set(s?.ready||[]);slots()})
socket.on('start_game',()=>start(false,false))
socket.on('drive',data=>{
 const car=people.find(p=>p.slot===data?.slot)
 if(car)car.input={turn:clamp(Number(data.steer)||0,-1,1),gas:+!!data.gas,brake:+!!data.brake,ts:performance.now()}
})
socket.on('kart_setup',input=>{
 if(phase==='playing'||!roster.some(p=>p.slot===input?.slot&&p.connected))return
 choices.set(input.slot,selection(input))
 slots();push()
})
socket.on('camera',({slot})=>{
 const car=people.find(p=>p.slot===slot)
 if(car){car.view=(car.view+1)%3;push()}
})
function itemHit(source,target,item,blocked){
 if(!source.cpu){
  // A wave can hit several rivals. Keep the successful hit in preference to a shield.
  if(!blocked||!(source.feedbackUntil>clock&&source.hitItem===item&&source.hitSuccess)){
   source.hitItem=item;source.hitSuccess=!blocked;source.feedbackUntil=clock+.85
  }
 }
 if(!target.cpu||!source.cpu)motor.cue(blocked?'crash-2':'rocket',blocked?.24:.34)
}
function useItem(car){
 if(!car||car.ghost>0||!itemMode||sub!=='race'||phase!=='playing')return
 const item=car.item
 if(activate(car,cars.filter(c=>!(c.ghost>0)),patches,LEN,itemHit)&&!car.cpu){
  if(car.boost)motor.cue('boost',.57)
  else if(item==='shield'||item==='foam')motor.cue('item-pickup',.32)
  push()
 }
}
socket.on('use_item',({slot})=>useItem(people.find(p=>p.slot===slot)))
function slots(){
 $('slots').replaceChildren()
 for(const p of roster){
  const tag=document.createElement('span')
  tag.style.setProperty('--c',p.color);tag.classList.toggle('ready',ready.has(p.slot))
  const choice=choices.get(p.slot)
  tag.textContent=p.name+(choice?' · '+t(spec(choice.kart).name):'')+(p.connected?(ready.has(p.slot)?' ✓':''):' …')
  $('slots').append(tag)
 }
 const remote=roster.some(p=>p.connected)
 $('buttons').hidden=$('garage').hidden=remote||!world?.ready
 $('againBtn').hidden=remote;$('again').hidden=!remote
 $('hint').hidden=!remote
 $('join').hidden=local||phase!=='playing'
 $('joinLabel').textContent=t(deadline!==Infinity?'다음 판 참가':'중간 참가')
}
function order(){
 return [...cars].sort((a,b)=>Number(a.late)-Number(b.late)||Number(b.done)-Number(a.done)||(a.done?a.finish-b.finish:(b.lap-a.lap)*LEN+b.d-a.d))
}
function push(){
 const players={},sorted=order()
 for(const p of people)players[p.slot]={rank:sorted.indexOf(p)+1,n:cars.length,lap:Math.min(p.lap,laps),fin:p.done,late:p.late,time:p.finish,best:p.best,speed:Math.round(p.speed*3.6),view:p.view,kart:p.kart,
  item:p.item,drifting:p.drifting,driftBoost:!!p.driftBoost,charge:Math.round(p.charge*100),boost:Math.ceil(p.boost*10)/10,
  bump:p.bump>0,grass:p.grass,catchup:p.catchup>.07,hitItem:p.feedbackUntil>clock?p.hitItem:'',hitSuccess:p.hitSuccess,
  shield:Math.ceil(p.shield),blocked:!!p.blocked,slow:p.slow?p.effect:''}
 send('game_state',{phase,sub,laps,course:circuit.id,players,itemMode,diff:phase==='playing'?diff:settings.difficulty(),settings:settings.forState({lite:phase==='playing'})})
 lastPush=performance.now()
}
const identity=p=>({slot:p.slot,name:p.name||p.slot+'P',color:p.color||PLAYER_COLORS[p.slot]})
function useSetup(slot){
 return local&&slot===1?keyboardSetup.value:selection(choices.get(slot))
}
function entrant(p,i,cpu=false){
 const choice=cpu?{kart:KARTS[i%KARTS.length].id,view:0}:useSetup(p.slot)
 const car=new Drive(road,cpu||diff!=='hard',spec(choice.kart))
 return Object.assign(car,identity(p),choice,{cpu,d:-11-8*i,offset:(i%2?-1:1)*3.94,
  finish:0,best:0,late:false,done:false,bot:!!p.bot,pace:cpu? .83+.04*(i%3):1})
}
function start(useKeyboard=false,watch=false){
 if(phase==='playing'||!$('replaced').hidden)return
 if(!world?.ready){waiting=!useKeyboard;return}
 if(useKeyboard&&roster.some(p=>p.connected))return
 const players=useKeyboard?[{slot:1,bot:watch}]:roster.filter(p=>p.connected)
 if(!players.length)return
 if(soundEnabled())motor.start()
 local=useKeyboard;demo=watch;waiting=false
 if(useKeyboard)for(let i=1;i<=clamp(Number(query.get('bots'))||0,0,8);i++)players.push({slot:i+1,bot:true})
 diff=settings.difficulty()
 people=players.map((p,i)=>entrant(p,i))
 cars=[...people]
 itemMode=settings.get('session')==='items'&&!watch
 patches=[]
 packRace=settings.get('session')!=='time'&&!watch
 if(packRace)while(cars.length<4){
  const i=cars.length
  cars.push(entrant({slot:10+i,name:'CPU '+i,color:['#dfae27','#c4d6dc','#66a865','#cf5ba1'][i]},i,true))
 }
 settings.lock(true)
 phase='playing';sub='countdown';clock=0;grid=0;carry=0;lights=0;deadline=Infinity
 $('lobby').hidden=$('over').hidden=true
 $('lights').hidden=false;$('return').hidden=false
 arrange();slots();push()
}
function home(){
 phase='lobby';sub='';demo=local=waiting=false;people=[];cars=[];keys.clear();patches=[];itemMode=false
 settings.lock(false)
 $('lobby').hidden=false
 $('return').hidden=$('over').hidden=$('lights').hidden=$('join').hidden=true
 $('views').replaceChildren()
 slots();push()
}
function complete(){
 phase='over';sub='';settings.lock(false);$('views').replaceChildren()
 $('over').hidden=false;$('return').hidden=true;$('podium').replaceChildren()
 for(const [idx,p] of order().entries()){
  const row=document.createElement('div')
  row.className='line';row.style.setProperty('--c',p.color)
  const rank=p.late?'–':idx+1
  row.append(String(rank))
  const name=document.createElement('b');name.textContent=p.name;row.append(name)
  row.append(p.done?time(p.finish):p.cpu?'−'+Math.round((laps-p.lap+1)*LEN-p.d)+' m':'DNF')
  $('podium').append(row)
  if(!p.cpu)send('result',{rank:idx+1,finished:p.done,time:p.finish,best:p.best,late:p.late,total:cars.length},p.slot)
 }
 slots();push()
}
function advance(dt,now){
 if(sub==='countdown'){
  grid+=dt
  const n=Math.min(5,Math.floor(grid/.5)+1)
  if(n!==lights){
   lights=n;send('cue',{type:'count',n:6-n});motor.beep(false)
   Array.from($('lights').children).forEach((el,i)=>el.classList.toggle('on',i<n))
  }
  if(grid>3.3){sub='race';$('lights').hidden=true;lights=0;send('cue',{type:'go'});motor.beep(true);push()}
  return
 }
 carry+=dt
 while(carry>=1/120){
  clock+=1/120;carry-=1/120
  if(packRace)for(const {a,b,intensity} of updatePack(cars.filter(c=>!(c.ghost>0)),1/120)){
   if(a.cpu&&b.cpu)continue
   motor.cue(intensity>.58?'crash-1':'crash-2',.34+.46*intensity)
   for(const car of [a,b])if(!car.cpu&&!local)sendHaptic(socket,car.slot,'hit',intensity)
  }
  for(const p of cars){
   if(p.done)continue
   if(p.ghost>0)p.ghost-=1/120
   let {gas=0,turn=0,brake=0,ts=0}=p.input||{}
   const auto=p.cpu||p.bot||(!local&&!roster.some(x=>x.slot===p.slot&&x.connected))
   if(local&&!p.bot&&!p.cpu){
    gas=+(keys.has('ArrowUp')||keys.has('KeyW'))
    turn=Number(keys.has('ArrowRight')||keys.has('KeyD'))-Number(keys.has('ArrowLeft')||keys.has('KeyA'))
    brake=+(keys.has('ArrowDown')||keys.has('KeyS')||keys.has('Space'))
   }else if(now-ts>700){turn=0;brake=0;gas=0}
   if(diff==='easy'&&!brake)gas=1
   const prev=p.d,hadItem=p.item,drift=p.driftBoost,sliding=p.drifting
   p.step(p.pace/120,gas,brake,turn,auto)
   if(itemMode){
    collect(p,prev)
    if(auto&&p.item&&(p.autoDelay-=1/120)<=0)useItem(p)
    if(!auto&&!hadItem&&p.item){
     motor.cue('item-pickup',.36)
     sendHaptic(socket,p.slot,'good',.52)
    }
   }
   if(!auto&&!sliding&&p.drifting)motor.cue(p.speed>48?'skid-1':'skid-2',.28)
   if(!auto&&p.driftBoost>drift){
    motor.cue('boost',.64)
    sendHaptic(socket,p.slot,'great',.7)
   }
   if(p.finished){
    if(!p.partial&&(!p.best||p.last*1000<p.best))p.best=p.last*1000
    p.partial=false
    if(p.lap>laps){
     p.done=true;p.finish=Math.round(1000*(clock-p.clock/p.pace))
     if(!p.cpu){send('cue',{type:'finish'},p.slot);deadline=Math.min(deadline,clock+35);slots()}
    }else if(!p.cpu)send('cue',{type:'lap',lap:p.lap},p.slot)
   }
   if(!p.cpu&&!auto&&p.kerb&&now-(p.hit||0)>550){sendHaptic(socket,p.slot,'tick',.35);p.hit=now}
  }
  if(patches.length)updatePatches(patches,cars.filter(c=>!(c.ghost>0)),1/120,LEN,itemHit)
  if(clock>=Math.min(deadline,laps*300)||people.every(p=>p.done)){
   if(demo)home();else complete()
   break
  }
 }
}
let route,xy
function changeCourse(course){
 if(phase==='playing')return
 circuit=course
 laps=lapsOf(course)
 try{sessionStorage.setItem('kart-course',course.id)}catch{}
 const track=tracks.get(course.id)
 road=track.road;route=track.route;xy=track.xy
 preview=new Drive(road);preview.kart=keyboardSetup.value.kart
 if(world?.ready)world.setTrack(course.id,road)
 for(const b of $('courses').children)b.setAttribute('aria-pressed',String(b.dataset.course===course.id))
 $('distance').textContent=course.title+'   /   4.318 KM   /   '+laps+(laps>1?' LAPS':' LAP')
 $('distance').parentElement.style.setProperty('--course',course.color)
 push()
}
function buildCourses(original){
 for(const course of COURSES){
  const r=new Road(course.id==='alpine'?original:coursePoints(course.id,LEN))
  const convert=miniMap(r.p),path=new Path2D(),outline=[]
  r.p.forEach((p,i)=>{
   if(i%5)return
   const [x,y]=convert(p)
   path.lineTo(x,y)
   if(i%20===0)outline.push(Math.round(x)+','+Math.round(y))
  })
  path.closePath()
  tracks.set(course.id,{road:r,xy:convert,route:path})
  const b=document.createElement('button')
  b.type='button';b.dataset.course=course.id;b.style.setProperty('--theme',course.color)
  b.innerHTML='<svg viewBox="0 0 440 300" aria-hidden="true"><polygon points="'+outline.join(' ')+'" fill="none" stroke="currentColor" stroke-width="21" stroke-linejoin="round"/></svg>'
  b.append(t(course.name));b.onclick=()=>changeCourse(course);b.disabled=true
  $('courses').append(b)
 }
 changeCourse(circuit)
}
function arrange(){
 if(!people.length)return
 layout=splitCells(people.length,innerWidth,innerHeight)
 $('views').replaceChildren()
 for(const [i,p] of people.entries()){
  const cell=p.cell=document.createElement('div'),[x,y,w,h]=layout.players[i]
  cell.className='cell';Object.assign(cell.style,{top:y+'px',left:x+'px',width:w+'px',height:h+'px'})
  cell.style.setProperty('--c',p.color)
  cell.innerHTML='<div class="driver"><b></b><span></span></div><div class="lap"></div><canvas width="440" height="300"></canvas><div class="speed"><b></b><span></span><small>KM/H</small></div><div class="warn"></div><div class="result"></div><div class="pickup"><i></i><strong></strong><kbd>X</kbd></div><div class="effect"></div><div class="drift"><b></b><i></i></div>'
  cell.querySelector('b').textContent=p.name
  p.inventory=cell.querySelector('.pickup')
  p.inventory.hidden=!itemMode
  p.inventory.querySelector('kbd').hidden=!local
  p.gauge=cell.querySelector('.drift')
  p.effectLabel=cell.querySelector('.effect')
  p.map=cell.querySelector('canvas').getContext('2d')
  $('views').append(cell)
 }
 if(layout.board){
  const [x,y,w,h]=layout.board,panel=document.createElement('section')
  panel.style.cssText='position:absolute;display:grid;align-content:center;background:#081220;padding:0 3vw;left:'+x+'px;top:'+y+'px;width:'+w+'px;height:'+h+'px'
  panel.id='standings';$('views').append(panel)
 }
 const box=$('join'),corner=layout.board
 box.classList.toggle('in-board',!!corner)
 // 순위판이 없으면 혼자일 때는 위 가운데, 여럿이면 칸이 만나는 가운데. 9명이면 자리가 없어 숨깁니다.
 box.classList.toggle('mid',!corner&&people.length>1)
 box.classList.toggle('full',people.length>=9)
}
function hud(p,sorted){
 const cell=p.cell,rank=sorted.indexOf(p)+1
 const write=(q,v)=>{const e=cell.querySelector(q);if(e.textContent!==String(v))e.textContent=v}
 write('.driver span','P'+rank+' / '+cars.length+'   ·   LAP '+Math.min(p.lap,laps)+'/'+laps)
 write('.lap',time(p.done?p.finish:clock*1000))
 write('.speed b',p.speed<.1?'N':p.gear)
 write('.speed span',Math.round(p.speed*3.6))
 cell.classList.toggle('contact',p.bump>0&&!p.done)
 cell.classList.toggle('ghost',p.ghost>0)
 write('.warn',p.done?'':p.bump?t('충돌'):p.grass?t('코스 밖 · 감속'):!p.assist&&p.speed>road.at(p.d+.25*p.speed).target+1?'BRAKE':'')
 write('.result',p.done?'P'+rank+'  ·  '+time(p.finish):'')
 if(itemMode){
  const tile=p.inventory,item=ITEMS[p.item]
  if(tile.dataset.item!==p.item){
   tile.dataset.item=p.item
   tile.style.setProperty('--accent',item?.color||'#acbfd1')
   tile.querySelector('i').innerHTML=emblem(p.item)
   write('.pickup strong',item?t(item.label):t('아이템'))
   tile.querySelector('kbd').hidden=!local||!item
  }
  tile.hidden=p.done
  tile.classList.toggle('fresh',!!p.pickup&&!!p.item)
 }
 p.gauge.hidden=!p.drifting||p.done
 if(p.drifting){
  p.gauge.classList.toggle('charged',p.charge>=.36)
  p.gauge.style.setProperty('--fill',(100*p.charge).toFixed(1)+'%')
  write('.drift b',p.charge>=.36?t('놓으면 부스트'):t('드리프트'))
 }
 let effect='',accent
 if(p.blocked){effect=t('방어 성공');accent=ITEMS.shield.color}
 else if(p.slow){effect=t(ITEMS[p.effect].label)+' · '+t('감속');accent=ITEMS[p.effect].color}
 else if(p.feedbackUntil>clock){effect=t(ITEMS[p.hitItem].label)+' · '+t(p.hitSuccess?'명중':'상대가 방어');accent=ITEMS[p.hitItem].color}
 else if(p.boost){effect=t(p.driftBoost?'드리프트 부스트':'터보')+'  '+p.boost.toFixed(1);accent=ITEMS.turbo.color}
 else if(p.shield){effect=t('실드')+'  '+Math.ceil(p.shield);accent=ITEMS.shield.color}
 else if(p.catchup>.07){effect=t('추격 가속');accent='#80f5ce'}
 p.effectLabel.style.color=accent||''
 write('.effect',p.done?'':effect)
 const c=p.map;c.clearRect(0,0,440,300);c.lineJoin='round'
 c.strokeStyle='#070a0dcc';c.lineWidth=15;c.stroke(route);c.strokeStyle='white';c.lineWidth=7;c.stroke(route)
 for(const car of [...cars.filter(r=>r!==p),p]){
  const [x,y]=xy(road.at(car.d))
  c.beginPath();c.arc(x,y,car===p?13:8,0,Math.PI*2);c.strokeStyle='#051024';c.lineWidth=3;c.fillStyle=car.color;c.fill();c.stroke()
 }
}
let last=performance.now(),elapsed=0
function frame(now){
 const dt=clamp((now-last)*.001,0,.15);last=now;elapsed+=dt
 if(phase==='playing')advance(dt,now)
 if(phase==='playing'){
  const sorted=order()
  if(layout.board){
   world.r.setScissorTest(false);world.r.clear()
   const panel=$('standings')
   if(now-lastPush>150||!panel.children.length){
    panel.replaceChildren()
    sorted.forEach((p,i)=>{
     const row=document.createElement('div');row.className='line'
     row.textContent=(i+1)+'   '+p.name+'   '+(p.done?time(p.finish):Math.round(p.speed*3.6)+' KM/H')
     row.style.color=p.color;panel.append(row)
    })
   }
  }
  for(const [i,p] of people.entries()){
   world.viewport(layout.players[i],people.length);world.opponents(cars,p)
   p.finalLap=p.lap===laps
   world.effects(p,cars,patches,elapsed,itemMode)
   world.draw(p,p.view,'race',elapsed,dt,lights)
   hud(p,sorted)
  }
  if(now-lastPush>150)push()
 }else{
  world.viewport([0,0,innerWidth,innerHeight],1);world.opponents([],null);world.effects(null);world.draw(preview,0,'menu',elapsed,dt,0)
 }
 const first=people[0]||preview
 motor.tick({...first,view:first.view||0,dt,paused:phase!=='playing',muted:!soundEnabled()})
 requestAnimationFrame(frame)
}
function keyboard(){start(true,false)}
$('keyboard').onclick=$('againBtn').onclick=keyboard;$('demo').onclick=()=>start(true,true)
$('return').onclick=$('home').onclick=home
// On a normal visit, a display gesture can unlock the engine for phone races.
for(const event of ['pointerdown','keydown'])window.addEventListener(event, e=>{
 if(soundEnabled()&&!e.target.closest?.('#pcg-sound')&&motor.ctx?.state!=='running')motor.start()
})
window.addEventListener('pcg-room-audio',()=>{if(soundEnabled()&&!motor.ctx)motor.start()})
window.addEventListener('pcg-sound-change',e=>{if(e.detail)motor.start()})
window.addEventListener('keydown',e=>{
 if(e.ctrlKey||e.altKey||e.metaKey||e.repeat)return
 if((e.code==='Space'||e.code==='Enter')&&e.target.tagName==='BUTTON' && phase!=='playing')return
 if(e.code==='Space'&&phase==='playing')e.preventDefault()
 keys.add(e.code)
 if(e.code==='Enter'&&phase!=='playing')keyboard()
 if(e.code==='Escape'&&phase==='playing')home()
 if(e.code==='KeyX'&&local&&!demo)useItem(people[0])
 if(e.code==='KeyC'&&people.length===1)people[0].view=(people[0].view+1)%3
})
window.addEventListener('keyup',e=>keys.delete(e.code))
window.addEventListener('blur',()=>keys.clear())
window.addEventListener('resize',()=>{world?.resize();if(phase==='playing')arrange()})
async function init(){
 slots()
 buildCourses((await (await fetch('./line.json')).json()).points)
 world=new World($('cv'),tracks.get('alpine').road)
 await world.load(v=>{$('pct').textContent=Math.round(v*100)+'%';$('loading').querySelector('progress').value=v})
 changeCourse(circuit)
 for(const b of $('courses').children)b.disabled=false
 $('loading').hidden=true;slots()
 if(waiting)start()
 else if(query.has('autostart'))start(true,true)
 requestAnimationFrame(frame)
}
init().catch(e=>{console.error(e);$('loadLabel').textContent=t('코스를 불러오지 못했습니다. 새로고침해 주세요.')})
