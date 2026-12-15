import {t} from '/common/i18n.js';
import {speaker} from '/common/sound-output.js';
const $=id=>document.getElementById(id);
const room=(new URLSearchParams(location.search).get('room')||'').toUpperCase();
let token;
try{token=localStorage.getItem('pcg-token');}catch{}
if(!token) {
  token=Math.random().toString(36).slice(2)+Date.now().toString(36);
  try{localStorage.setItem('pcg-token',token);}catch{}
}
const socket=io({autoConnect:false,transports:['websocket','polling'],tryAllTransports:true});
let me=null,s={phase:'lobby'},ready=[],ctx,bus;
function tone(freq){
  if(!ctx||ctx.state!=='running')return;
  const osc=ctx.createOscillator(),gain=ctx.createGain(),now=ctx.currentTime;
  osc.frequency.setValueAtTime(freq,now);osc.frequency.exponentialRampToValueAtTime(freq*.48,now+.14);
  gain.gain.setValueAtTime(.075,now);gain.gain.exponentialRampToValueAtTime(.0001,now+.17);
  osc.connect(gain);gain.connect(bus);osc.start(now);osc.stop(now+.2);
}
function send(event,data={},volatile=false) {
  if(!socket.connected||!me)return;
  (volatile?socket.volatile:socket).emit('c2d',{event,data});
}
const banner=msg=>{$('banner').textContent=msg?t(msg):'';$('banner').hidden=!msg;};
function enter(){
  if(!room){banner('큰 화면의 QR을 다시 찍어 주세요.');return;}
  const Audio=window.AudioContext||window.webkitAudioContext;
  if(Audio&&!ctx){ctx=new Audio();bus=speaker(ctx);}
  ctx?.resume().catch(()=>{});
  $('joinBtn').disabled=true;$('joinHint').textContent=t('방에 연결하고 있어요');
  socket.connect();
}
$('joinBtn').onclick=enter;
socket.on('connect',()=>socket.emit('join',{role:'controller',room,token}));
socket.on('assigned',p=>{
  if(p.game!=='basketball'){location.replace('/play/'+encodeURIComponent(p.game)+'/?room='+encodeURIComponent(room));return;}
  me=p;banner('');send('calibrate');render();
});
socket.on('ready_state',d=>{ready=d.ready;render();});
socket.on('display_status',d=>banner(d.connected?'':'서버에 다시 연결하고 있어요'));
socket.on('disconnect',()=>{reset();banner('서버에 다시 연결하고 있어요');});
socket.on('connect_error',()=>banner('서버에 다시 연결하고 있어요'));
for(const event of ['no_room','room_full','replaced','room_closed'])socket.on(event,()=>{
  reset();me=null;
  socket.disconnect();
  $('join').hidden=false;$('play').hidden=$('wait').hidden=true;
  $('joinBtn').disabled=false;
  $('joinHint').textContent=t(event==='room_full'?'10명이 꽉 찼어요':event==='replaced'?'다른 화면에서 열었어요':'방을 찾을 수 없어요');
  banner('큰 화면의 QR을 다시 찍어 주세요.');
});
socket.on('game_state',next=>{
  if(s.phase!==next.phase){reset();ready=[];}
  if(me && next.phase==='playing'&&next.ball!==s.ball&&next.seats[next.ball]===me.slot)tone(510);
  s=next;render();
});
for(const team of ['A','B'])$('pick'+team).onclick=()=>{tone(320);send('pick',{team});};
$('ready').onclick=()=>{
  if(s.phase==='playing'||!me)return;
  tone(575);
  send(ready.includes(me.slot)?'unready':'start_game');
};
function render(){
  if(!me)return;
  const live=s.phase==='playing',id=s.seats?.indexOf(me.slot)??-1;
  const team=id>=5?'B':'A',owned=s.ball===id;
  document.documentElement.style.setProperty('--active',team==='A'?'var(--blue)':'var(--red)');
  $('join').hidden=true;$('wait').hidden=live;$('play').hidden=!live;
  if(!live){
    const done=ready.includes(me.slot),over=s.phase==='over';
    $('myRoom').textContent=room;
    $('waitTitle').textContent=over?'A '+s.score.join(' – ')+' B':me.slot+'P   ·   '+team;
    $('waitHint').textContent=done?t('큰 화면에서 시작해요'):over?t('경기 종료')+' · '+me.slot+'P   '+t('{n}점',{n:s.players?.[id]?.[2]||0}):t('선택한 팀을 바꿀 수 있어요');
    for(const [key,start] of [['A',0],['B',5]]){
      const btn=$('pick'+key),n=(s.seats||[]).slice(start,start+5).filter(Boolean).length;
      btn.classList.toggle('active',team===key);btn.querySelector('small').textContent=n+'/5';
      btn.disabled=done||n>=5&&key!==team;
    }
    $('ready').classList.toggle('done',done);$('ready').textContent=t(done?'준비 완료':'준비');
    return;
  }
  const stats=s.players[id]||[100,0,0,2],attack=s.team===(team==='A'?0:1);
  $('me').textContent=me.slot+'P · '+team;
  $('score').textContent='A '+s.score.join(' – ')+' B';
  $('left').textContent=Math.floor(s.seconds/60)+':'+String(s.seconds%60).padStart(2,'0');
  $('call').textContent=(team==='A'?'▶ ':'◀ ')+t('골대 방향')+'   ·   '+(owned?t('공을 가졌어요')+'   '+t('{n}점',{n:stats[3]}):t(attack?'공격':'수비'));
  $('energy').style.width=stats[0]+'%';
  $('defend').classList.toggle('busy',stats[1]>0);
  $('steal').textContent=stats[1]?(stats[1]/10).toFixed(1):t('스틸 · 블록');
  $('pass').querySelector('b').textContent=t(attack&&!owned?'패스 요청':'패스');
  $('shotHint').textContent=t('눌렀다 떼기');
}
let stick=null,x=0,y=0,sprint=false,timer=0,charge=0;
const held=new Map();
function move(){
  if(s.phase!=='playing')return;
  send('move',{x,y,s:sprint},true);
  if(!timer)timer=setInterval(()=>send('move',{x,y,s:sprint},true),45);
}
function stopIdle(){
  if(!stick&&!sprint){clearInterval(timer);timer=0;send('stop');}
  else move();
}
const area=$('area'),base=$('base'),knob=$('knob');
area.onpointerdown=e=>{
  if(stick)return;
  area.setPointerCapture(e.pointerId);
  const r=area.getBoundingClientRect();
  stick={id:e.pointerId,x:e.clientX,y:e.clientY};
  base.style.left=(e.clientX-r.left)+'px';base.style.top=(e.clientY-r.top)+'px';
};
area.onpointermove=e=>{
  if(stick?.id!==e.pointerId)return;
  const dx=e.clientX-stick.x,dy=e.clientY-stick.y;
  const r=Math.max(30,base.offsetWidth*.32),len=Math.max(r,Math.hypot(dx,dy));
  x=dx/len;y=-dy/len;
  knob.style.transform='translate('+x*r+'px,'+(-y*r)+'px)';move();
};
function center(){
  x=y=0;stick=null;
  knob.style.transform='';base.style.left=base.style.top='';
}
for(const ev of ['pointerup','pointercancel','lostpointercapture'])area.addEventListener(ev,e=>{
  if(stick?.id!==e.pointerId)return;
  center();stopIdle();
});
for(const key of ['pass','defend','shoot','sprint']){
  const btn=$(key);
  btn.onpointerdown=e=>{
    if(held.has(key)||s.phase!=='playing')return;
    btn.setPointerCapture(e.pointerId);btn.classList.add('down');held.set(key,e.pointerId);
    if(key==='sprint'){sprint=true;send('sprint',{on:true});move();}
    else if(key==='shoot')charge=performance.now();
    else {send(key,{x,y});tone(key==='pass'?290:195);}
  };
  for(const ev of ['pointerup','pointercancel','lostpointercapture'])btn.addEventListener(ev,e=>{
    if(held.get(key)!==e.pointerId)return;
    held.delete(key);btn.classList.remove('down');
    if(key==='sprint'){sprint=false;send('sprint',{on:false});stopIdle();}
    if(key==='shoot'&&ev==='pointerup'){
      send('shoot',{power:Math.max(.28,Math.min(1,(performance.now()-charge)/800))});tone(360);
    }
  });
}
function reset(){
  center();clearInterval(timer);timer=0;sprint=false;
  for(const k of held.keys())$(k).classList.remove('down');
  held.clear();send('stop');
}
window.addEventListener('blur',reset);
window.addEventListener('pagehide',reset);
document.addEventListener('visibilitychange',()=>{if(document.hidden)reset();});
