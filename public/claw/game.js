import './i18n.js'
import {createScene} from './scene.js'
import {createWorld} from './world.mjs'
import {durations,levels,toys,random} from './rules.mjs'
import {play} from './audio.js'
import {t} from '/common/i18n.js'

const $=id=>document.getElementById(id)
const scene=createScene($('stage'))
const socket=io({transports:['websocket','polling'],tryAllTransports:true})
let players=[],seats=[],ready=[],world=null,phase='lobby',duration=90,level='normal',solo=false
let RAPIER=null,queued='',broken=false
let previous=performance.now(),lastFrame=0,frames=0,lastTime=-1,sent='',code,finishing=false
const keys=new Set(),badges=new Map(),scores=new Map()
const nameOf=slot=>players.find(p=>p.slot===slot)?.name||seats.find(p=>p.slot===slot)?.name||slot+'P'
const palette=slot=>seats.find(p=>p.slot===slot)?.color||['#ff6283','#3fd8d0','#ffc93c'][slot%3]
function el(parent,tag,content,color){
 const node=document.createElement(tag)
 if(content!==undefined)node.textContent=content
 if(color)node.style.setProperty('--p',color)
 parent.append(node);return node
}
function error(msg=''){
 $('status').textContent=msg;$('status').hidden=!msg
}
function send(event,data,slot){
 if(socket.connected)socket.emit('d2c',{event,data,slot})
}
const round=n=>Math.round(n*100)/100
const roster=()=>!world||phase==='lobby'?[]:[...world.players.values()].map(p=>[p.slot,round(p.x),round(p.z),p.score,p.count,p.phase==='aim'?0:p.held?2:1])
const left=()=>phase==='lobby'||!world?duration:round(world.left)
const board=()=>phase==='lobby'||!world?[]:world.prizes.map(q=>{const v=q.body.translation();return [round(v.x),round(v.z),q.kind]})
// 폰에는 상태가 바뀔 때만 확실히 보내고, 위치는 버려도 되는 'prizes' 로 흘려보냅니다.
function state(){
 const p=roster()
 sent=phase+solo+p.map(r=>r[0]+':'+r[3]+':'+(r[5]>0)).join()
 send('game_state',{phase,duration,solo,left:left(),p,b:board()})
}
function lobby(){
 $('solo').hidden=$('help').hidden=!!players.length||!socket.connected
 $('count').textContent=players.length+' / 14 P'
 $('guests').replaceChildren()
 for(const p of players){
  const seat=el($('guests'),'span',p.name+(ready.includes(p.slot)?' ✓':''),p.color)
  seat.style.opacity=p.connected?1:.45
 }
}
// 판이 도는 중에 들어온 폰을 큰 화면에 잠깐 알립니다.
function joinToast(getName) {
  let box = document.querySelector('.join-toasts');
  if (!box) { box = document.createElement('div'); box.className = 'join-toasts'; document.body.append(box); }
  const row = document.createElement('div');
  // 폰에 저장해 둔 이름은 합류 직후에 따라오므로 잠깐 뒤에 읽어 적습니다.
  setTimeout(() => {
    row.textContent = t('{name} 합류', { name: getName() });
    box.append(row);
    setTimeout(() => row.remove(), 3200);
  }, 700);
}
// 판이 도는 중에 들어온 폰에는 바로 집게를 하나 내줍니다. 나갔다 돌아온 자리는 그대로 이어집니다.
function lateJoin(){
 if(phase!=='playing')return
 // 혼자 연습은 판이 아니라서, 폰이 들어오면 대기실로 돌아갑니다.
 if(solo){if(players.some(p=>p.connected))back();return}
 for(const p of players){
  if(!p.connected||!world.add(p.slot))continue
  seats.push(p);seat(p.slot);joinToast(()=>nameOf(p.slot))
 }
}
function seat(slot){
 const badge=el($('labels'),'b',nameOf(slot),palette(slot));badge.className='label';badges.set(slot,badge)
 const tile=el($('scores'),'div')
 el(tile,'b',nameOf(slot),palette(slot));scores.set(slot,el(tile,'span',world.players.get(slot).score))
}
function updatePlayers(data){
 players=data.players
 lateJoin();rename();lobby();state()
}
// 이름은 판 중간에도 적을 수 있어, 이름표와 점수판을 그때 고칩니다.
function rename(){
 for(const [slot,badge] of badges){
  // 나간 사람의 집게는 흐리게 두어 멈춘 까닭을 알 수 있게 합니다.
  const here=solo||players.some(p=>p.slot===slot&&p.connected)
  badge.style.opacity=scores.get(slot).parentNode.style.opacity=here?1:.45
  badge.firstChild.textContent=nameOf(slot);scores.get(slot).previousSibling.textContent=nameOf(slot)
 }
}
// 대기실에서는 집게 셋이 알아서 뽑는 모습을 보여 줍니다.
const demo=random(Date.now())
let targets=new Map()
function attract(){
 for(const p of world.players.values()){
  if(p.phase!=='aim'){targets.delete(p.slot);continue}
  let goal=targets.get(p.slot)
  if(!goal){
   const q=world.prizes[Math.floor(demo()*world.prizes.length)].body.translation()
   targets.set(p.slot,goal={x:q.x,z:Math.min(q.z,2.5),wait:world.time+.8+demo()*3,until:world.time+6})
  }
  const dx=goal.x-p.x,dz=goal.z-p.z,d=Math.hypot(dx,dz)
  if(d<.15&&world.time>goal.wait||world.time>goal.until){targets.delete(p.slot);world.move(p.slot);world.drop(p.slot)}
  else world.move(p.slot,d<.15?0:dx/Math.max(1,d),d<.15?0:dz/Math.max(1,d))
 }
}
function newWorld(slots,seconds){
 world?.free();targets=new Map()
 world=createWorld(RAPIER,{slots,duration:seconds,level,seed:Date.now()&0x7fffffff})
}
function mode(what){
 phase=what;document.body.dataset.phase=what
 document.querySelector('main').hidden=what==='playing'
 $('hud').hidden=$('late').hidden=what!=='playing';$('labels').hidden=what!=='playing'
 $('intro').hidden=what!=='lobby';$('result').hidden=what!=='over'
 $('exit').hidden=!solo
 lobby();state()
}
socket.on('connect',()=>socket.emit('join',{role:'display',game:'claw',room:sessionStorage.clawRoom}))
socket.on('room',async data=>{
 code=sessionStorage.clawRoom=data.code
 $('room').textContent=$('lateRoom').textContent=code;updatePlayers(data);error()
 try{
  const {qr,url}=await (await fetch('/api/qr?room='+code)).json()
  $('qr').src=$('lateQr').src=qr;$('link').href=url
 }catch{error('QR 연결을 확인하세요')}
})
socket.on('disconnect',()=>{error('서버 연결 중…');lobby()})
socket.on('display_replaced',()=>{socket.disconnect();error('다른 화면에서 열린 방입니다')})
socket.on('players',updatePlayers)
socket.on('ready_state',s=>{ready=s.ready;lobby()})
socket.on('start_game',()=>start(false))
const active=()=>world&&!solo&&phase==='playing'
socket.on('move',p=>{if(active())world.move(p.slot,p.x,p.z)})
socket.on('stop',p=>{if(active())world.move(p.slot)})
socket.on('drop',p=>{if(active())world.drop(p.slot)})
function pick(box,key,value){
 for(const button of $(box).children)button.classList.toggle('on',button.dataset[key]===String(value))
}
$('time').onclick=e=>{
 const next=Number(e.target.dataset.sec)
 if(!durations.includes(next))return
 duration=next;pick('time','sec',next);state();play('tick')
}
$('level').onclick=e=>{
 const next=e.target.dataset.level
 if(!levels[next])return
 level=next;pick('level','level',next);play('tick')
}
function start(practice){
 if(!world){
  if(!broken){queued=practice?'solo':'game';$('loading').textContent='곧 시작해요'}
  return
 }
 if(phase==='playing'||(practice&&players.length))return
 solo=practice;seats=practice?[{slot:1,color:'#ff6283'}]:players.filter(p=>p.connected)
 if(!seats.length)return
 newWorld(seats.map(p=>p.slot),duration)
 $('labels').replaceChildren();$('scores').replaceChildren();$('pops').replaceChildren()
 badges.clear();scores.clear();keys.clear();pops.clear()
 for(const {slot} of seats)seat(slot)
 previous=performance.now();lastTime=-1;finishing=false;mode('playing');play('start')
}
function finish(){
 const list=[...world.players.values()].sort((a,b)=>b.score-a.score||b.count-a.count)
 const top=list.filter(p=>p.score===list[0].score)
 $('winner').textContent=top.length===1?nameOf(top[0].slot)+' · '+top[0].score:'공동 우승'
 if(!list[0].score)$('winner').textContent='아무도 못 뽑았어요'
 $('ranking').replaceChildren();$('ranking').style.setProperty('--rows',Math.min(7,list.length))
 for(const p of list){
  const row=el($('ranking'),'div')
  el(row,'b',nameOf(p.slot),palette(p.slot));el(row,'span',p.count+' ×');el(row,'strong',p.score)
 }
 $('pops').replaceChildren();pops.clear()
 solo=false;mode('over');play('over')
}
function back(){
 solo=false;seats=[];$('labels').replaceChildren();badges.clear()
 newWorld([1,2,3],1e7);mode('lobby')
}
$('solo').onclick=()=>start(true)
$('exit').onclick=$('back').onclick=back
addEventListener('keydown',e=>{
 if(!solo||phase!=='playing')return
 if(e.code==='Space'){e.preventDefault();if(!e.repeat)world.drop(1)}
 if(e.code==='Escape')back()
 keys.add(e.code)
})
addEventListener('keyup',e=>keys.delete(e.code))
addEventListener('blur',()=>keys.clear())
const held=(dir,key)=>Number(keys.has('Arrow'+dir)||keys.has('Key'+key))
function label(slot,x,y){
 const badge=badges.get(slot)
 if(badge){badge.style.left=x+'px';badge.style.top=Math.max(31,y)+'px'}
}
// 말풍선은 세계의 한 점에 붙어 다녀, 카메라가 다가가도 자리가 어긋나지 않습니다.
const pops=new Map()
let sighed=0
function pop(text,point,kind,color,ms){
 const node=el($('pops'),'span',text,color);node.className=kind
 pops.set(node,point);place()
 setTimeout(()=>{node.remove();pops.delete(node)},ms)
}
function place(){
 for(const [node,[x,y,z]] of pops){
  const [sx,sy]=scene.screen(x,y,z)
  node.style.left=Math.max(70,Math.min(innerWidth-90,sx))+'px';node.style.top=Math.max(110,Math.min(innerHeight-110,sy))+'px'
 }
}
function handle(events){
 const played=new Set()
 const sound=type=>{if(!played.has(type)){play(type);played.add(type)}}
 for(const event of events){
  const {type,slot}=event
  if(phase!=='playing')continue
  if(type==='close'||type==='near'){
   sound('aah')
   const prize=world.prizes.find(q=>q.id===event.prize)
   if(prize&&performance.now()-sighed>1500){sighed=performance.now();const v=prize.body.translation();scene.push(v.x,v.y,v.z);pop(t('아…'),[v.x,v.y+.8,v.z],'sigh',undefined,1400)}
  }else if(type==='slip')sound('slip')
  else if(type!=='ready')sound(type)
  if(type==='win'){
   const total=world.players.get(slot).score
   scores.get(slot).textContent=total
   scene.burst(event.x)
   pop(nameOf(slot)+' +'+event.value,[event.x,1.1,3.9],'got',palette(slot),1800)
  }
  if(!solo&&type!=='ready'&&type!=='down')send('cue',{type,value:event.value,strong:event.strong},slot)
 }
}
function tick(now){
 const dt=(now-previous)/1000;previous=now
 if(world){
  if(solo&&phase==='playing')world.move(1,held('Right','D')-held('Left','A'),held('Down','S')-held('Up','W'))
  if(phase==='lobby')attract()
  world.step(dt)
  handle(world.events.splice(0))
  if(phase==='playing'){
   const rest=Math.ceil(world.left)
   if(rest!==lastTime){
    $('clock').textContent=Math.floor(rest/60)+':'+String(rest%60).padStart(2,'0')
    $('clock').classList.toggle('red',rest<=10);lastTime=rest
    if(rest<=5&&rest>0)play('tick')
    finishing=rest===0;$('last').hidden=!finishing
   }
   if(world.over){$('last').hidden=true;finish()}
   else if(sent!==phase+solo+roster().map(r=>r[0]+':'+r[3]+':'+(r[5]>0)).join())state()
   else if(!solo&&now-lastFrame>110){
    lastFrame=now
    send('prizes',{left:left(),p:roster(),...(frames++%5?{}:{b:board()})})
   }
  }
  scene.draw(world,{lobby:phase==='lobby',palette,label})
  place()
 }
 requestAnimationFrame(tick)
}
// 물리 파일은 4MB 가 넘어 느린 인터넷에서 오래 걸립니다. 그동안에도 QR 로 들어올 수 있게 따로 받습니다.
import('./vendor/rapier.mjs').then(async module=>{
 RAPIER=module.default
 await RAPIER.init()
 newWorld([1,2,3],1e7)
 $('loading').hidden=true
 window.__claw={scene,get world(){return world},get phase(){return phase},start,stats:scene.stats}
 previous=performance.now()
 requestAnimationFrame(tick)
 if(queued)start(queued==='solo')
}).catch(e=>{
 broken=true;console.error(e);$('loading').hidden=false
 $('loading').textContent='게임을 못 불러왔어요. 새로 고침해 주세요'
})
