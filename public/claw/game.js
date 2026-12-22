import './i18n.js'
import {createScene} from './scene.js'
import {machine,durations} from './machine.mjs'
import {play} from './audio.js'
import {t} from '/common/i18n.js'

const $=id=>document.getElementById(id)
const draw=createScene($('stage'))
const socket=io({transports:['websocket','polling'],tryAllTransports:true})
let players=[],seats=[],ready=[],game=machine([]),phase='lobby',duration=90,solo=false
let previous=performance.now(),lastFrame=0,version=-1,lastTime=-1,code
const keys=new Set(),badges=new Map(),scores=new Map()
const nameOf=slot=>players.find(p=>p.slot===slot)?.name||seats.find(p=>p.slot===slot)?.name||slot+'P'
const palette=slot=>seats.find(p=>p.slot===slot)?.color||'#ff618b'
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
function state(){
 version=game.version
 send('game_state',{phase,duration,solo,board:game.prizes.map(t=>[t.id,t.x,t.z,t.kind,!!(t.hidden||t.held)]),...game.frame()})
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
  if(!p.connected||!game.add(p.slot))continue
  seats.push(p);seat(p.slot);joinToast(()=>nameOf(p.slot))
 }
}
function seat(slot){
 const badge=el($('labels'),'b',nameOf(slot),palette(slot));badge.className='label';badges.set(slot,badge)
 const tile=el($('scores'),'div')
 el(tile,'b',nameOf(slot),palette(slot));scores.set(slot,el(tile,'span',game.players.get(slot).score))
}
function updatePlayers(data){
 players=data.players
 lateJoin();rename();lobby();state()
}
// 이름은 판 중간에도 적을 수 있어, 이름표와 점수판을 그때 고칩니다.
function rename(){
 for(const [slot,badge] of badges){
  badge.firstChild.textContent=nameOf(slot);scores.get(slot).previousSibling.textContent=nameOf(slot)
 }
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
socket.on('move',p=>{if(!solo&&phase==='playing')game.move(p.slot,p.x,p.z)})
socket.on('stop',p=>{if(!solo&&phase==='playing')game.move(p.slot)})
socket.on('drop',p=>{if(!solo&&phase==='playing')game.drop(p.slot)})
$('time').onclick=e=>{
 const next=Number(e.target.dataset.sec)
 if(!durations.includes(next))return
 duration=next
 for(const button of $('time').children)button.classList.toggle('on',button===e.target)
 state();play('tick')
}
function start(practice){
 if(phase==='playing'||(practice&&players.length))return
 solo=practice;seats=practice?[{slot:1,color:'#ff6283'}]:players.filter(p=>p.connected)
 if(!seats.length)return
 game=machine(seats.map(p=>p.slot),duration)
 $('labels').replaceChildren();$('scores').replaceChildren()
 badges.clear();scores.clear();keys.clear()
 for(const {slot} of seats){
  seat(slot)
 }
 previous=performance.now();lastTime=-1;mode('playing');play('start')
}
function finish(){
 const list=[...game.players.values()].sort((a,b)=>b.score-a.score)
 const top=list.filter(p=>p.score===list[0].score)
 $('winner').textContent=top.length===1?nameOf(top[0].slot)+' · '+top[0].score:'공동 우승'
 $('ranking').replaceChildren();$('ranking').style.setProperty('--rows',Math.min(7,list.length))
 for(const p of list){
  const row=el($('ranking'),'div')
  el(row,'b',nameOf(p.slot),palette(p.slot));el(row,'span',p.count+' ×');el(row,'strong',p.score)
 }
 solo=false;mode('over');play('over')
}
function back(){solo=false;game=machine([],duration);mode('lobby')}
$('solo').onclick=()=>start(true)
$('exit').onclick=$('back').onclick=back
addEventListener('keydown',e=>{
 if(!solo||phase!=='playing')return
 if(e.code==='Space'){e.preventDefault();if(!e.repeat)game.drop(1)}
 if(e.code==='Escape')back()
 keys.add(e.code)
})
addEventListener('keyup',e=>keys.delete(e.code))
addEventListener('blur',()=>keys.clear())
const held=(dir,key)=>Number(keys.has('Arrow'+dir)||keys.has('Key'+key))
function label(slot,x,y){
 const style=badges.get(slot).style
 style.left=x+'px';style.top=Math.max(31,y)+'px'
}
function tick(now){
 const dt=(now-previous)/1000;previous=now
 if(phase==='playing'){
  if(solo)game.move(1,held('Right','D')-held('Left','A'),held('Down','S')-held('Up','W'))
  game.step(dt)
  const left=Math.max(0,Math.ceil(duration-game.time))
  if(left!==lastTime){
   $('clock').textContent=Math.floor(left/60)+':'+String(left%60).padStart(2,'0')
   $('clock').classList.toggle('red',left<=10);lastTime=left
   if(left<=5&&left>0)play('tick')
  }
  const played=new Set()
  for(const event of game.events.splice(0)){
   if(!played.has(event.type)){play(event.type);played.add(event.type)}
   if(!solo)send('cue',event,event.slot)
   if(event.type==='win'){
    scores.get(event.slot).textContent=game.players.get(event.slot).score
    const bonus=el(badges.get(event.slot),'i','+'+event.value)
    setTimeout(()=>bonus.remove(),950)
   }
  }
  if(game.over)finish()
  else if(version!==game.version)state()
  else if(!solo&&now-lastFrame>64){send('prizes',game.frame());lastFrame=now}
 }
 draw(game,phase,palette,label)
 requestAnimationFrame(tick)
}
requestAnimationFrame(tick)
