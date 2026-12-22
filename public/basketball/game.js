import { createMatch, seatPlayers, DT, clamp, pointsAt } from './sim.mjs';
import { makeCourt } from './scene.js';
import { createSettings, fields } from '/common/settings.js';
import { t, mountSwitcher } from '/common/i18n.js';
import { sound, unlock } from './sound.js';

const $=id=>document.getElementById(id);
const params=new URLSearchParams(location.search);
const socket=io({transports:['websocket','polling'],tryAllTransports:true});
let seats=Array(10).fill(0), users=[], ready=new Set(), code='', connected=new Set(), phase='lobby';
let match=createMatch(), inputs={}, lastPush=0, cue='', cueUntil=0, acc=0;
let view=null;
const name=team=>team?'B':'A';
const who=slot=>users.find(p=>p.slot===slot)?.name||slot+'P';
const clock=v=>Math.floor(Math.ceil(v)/60)+':'+String(Math.ceil(v)%60).padStart(2,'0');
const settings=createSettings({
  game:'basketball',keys:true, fields:[
    fields.difficulty({default:'normal'}),
    fields.choice('minutes','경기 시간',[{value:'2',label:'2분'},{value:'3',label:'3분'},{value:'5',label:'5분'}],{default:'3',hotkey:'m'})
  ],onChange:()=>push()
});
settings.attach(socket);
settings.mount($('settings'),{compact:true});
mountSwitcher($('lang'),{reload:true,compact:true});
function send(event,data) { if(socket.connected)socket.emit('d2c',{event,data}); }
function snapshot() {
  const s=match.state, live=phase==='playing';
  return {phase,code,seats,score:s.score,seconds:Math.ceil(s.time),stage:s.phase,team:s.team,
    ball:s.ball.owner,clock:Math.ceil(s.possession),settings:settings.forState(live?{lite:true}:{}),
    players:s.players.map(p=>[Math.round(p.stamina*100),Math.ceil(p.cd*10),p.pts,pointsAt(p),p.assists,p.blocks+p.steals])};
}
function push(){ if(code){send('game_state',snapshot());lastPush=performance.now();} }
function list() {
  $('teams').replaceChildren();
  for(const team of [0,1]) {
    const row=document.createElement('div');row.className='team';
    const head=document.createElement('span');head.textContent=name(team);row.append(head);
    for(const n of seats.slice(team*5,team*5+5)) {
      const chip=document.createElement('span');
      chip.className=!n||!connected.has(n)?'cpu':ready.has(n)?'ok':'';
      chip.textContent=!n?'AI':!connected.has(n)?who(n)+' ·':who(n)+(ready.has(n)?' ✓':'');
      row.append(chip);
    }
    $('teams').append(row);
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
// 머리 위 이름표에 쓸 이름
function label() { for(const p of match.state.players)p.label=p.slot?who(p.slot):''; }
function sync(next,move) {
  const before=new Set(seats);
  users=next || [];
  connected=new Set(users.filter(p=>p.connected).map(p=>p.slot));
  seats=seatPlayers(seats,users.map(p=>p.slot),move);
  for(const key of Object.keys(inputs))if(!connected.has(+key))delete inputs[key];
  match.roster(seats,connected);
  label();
  // 경기 중에 새로 자리를 받은 폰은 AI 선수를 바로 넘겨받습니다. 다시 붙은 폰은 자리가 그대로라 알리지 않습니다.
  if(phase==='playing')for(const n of seats)if(n&&connected.has(n)&&!before.has(n))joinToast(()=>who(n));
  list();push();
}
socket.on('connect',()=>{
  let room;
  try{room=sessionStorage.getItem('pcg-basketball-room');}catch{}
  socket.emit('join',{role:'display',game:'basketball',room});
});
socket.on('room',async r=>{
  if(code && r.fresh && r.code!==code) {
    phase='lobby';match=createMatch();settings.lock(false);
    $('lobby').hidden=false;$('hud').hidden=true;$('headline').textContent=t('농구');
  }
  code=r.code;
  try{sessionStorage.setItem('pcg-basketball-room',code);}catch{}
  $('code').textContent=$('miniCode').textContent=code;
  if(view)$('status').textContent='';
  sync(r.players);
  try {
    const qr=await fetch('/api/qr?room='+encodeURIComponent(code)).then(r=>r.json());
    if(r.code!==code)return;
    $('qr').src=$('miniQR').src=qr.qr;
    $('url').textContent=qr.url.replace(/^https?:\/\//,'');
  } catch { $('url').textContent=t('QR을 불러오지 못했어요'); }
});
socket.on('players',d=>sync(d.players));
socket.on('pick',d=>{if(phase!=='playing'&&connected.has(d?.slot))sync(users,d);});
socket.on('ready_state',st=>{ready=new Set(st.ready);list();});
socket.on('disconnect',()=>{$('status').textContent=t('서버에 다시 연결하고 있어요');inputs={};});
socket.on('display_replaced',()=>{$('status').textContent=t('다른 화면에서 열었어요');});
socket.on('start_game',()=>{
  if(phase==='playing'||!connected.size)return;
  unlock();
  match=createMatch({seconds:Number(settings.get('minutes'))*60,seed:Date.now(),difficulty:settings.difficulty()});
  phase='playing';inputs={};acc=0;cue='';cueUntil=0;
  settings.lock(true);match.roster(seats,connected);label();
  $('lobby').hidden=true;$('hud').hidden=false;
  push();drawHud();
});
const safe=v=>Number.isFinite(v)?clamp(v,-1,1):0;
for(const kind of ['move','stop','pass','shoot','sprint','defend'])socket.on(kind,d=>{
  if(phase!=='playing'||!connected.has(d?.slot))return;
  const n=d.slot,id=seats.indexOf(n);
  if(id<0)return;
  if(kind==='stop'){delete inputs[n];return;}
  if(kind==='move'||kind==='sprint') {
    const v=inputs[n]||{x:0,y:0};
    if(kind==='move'){v.x=safe(d.x);v.y=safe(d.y);}
    v.s=Boolean(kind==='sprint'?d.on:d.s);v.at=performance.now();inputs[n]=v;
    return;
  }
  match.action(id,kind,{x:safe(d.x),y:safe(d.y),power:safe(d.power)});
  push();
});
function end() {
  const s=match.state,[a,b]=s.score;
  phase='over';settings.lock(false);ready.clear();
  $('hud').hidden=true;$('lobby').hidden=false;
  $('headline').classList.add('over');
  $('headline').textContent=a===b?t('무승부'):t('{team}팀 승리',{team:a>b?'A':'B'});
  const top=s.players.reduce((x,y)=>x.pts>y.pts?x:y);
  $('subtitle').textContent='A  '+a+'  —  '+b+'  B'+(top.pts?'  ·  '+(top.slot?who(top.slot):name(top.team)+' AI')+' '+t('{n}점',{n:top.pts}):'');
  list();send('result',snapshot());push();
}
function drawHud(){
  const s=match.state,p=s.players[s.ball.owner];
  $('sa').textContent=s.score[0];$('sb').textContent=s.score[1];
  $('clock').textContent=clock(s.time);
  $('shot').textContent=String(Math.ceil(s.possession)).padStart(2,'0');
  $('shot').classList.toggle('low',s.possession<6);
  const side=s.team?'◀  B':'A  ▶';
  const holder=p?(p.slot&&!p.cpu?who(p.slot):'AI '+(p.lane+1)):'';
  $('focus').textContent=side+'   '+t('공격')+(holder?'   ·   '+holder:'');
  $('focus').style.borderColor=s.team?'var(--orange)':'var(--blue)';
  const prefix=s.lastShooter===null?'':name(s.players[s.lastShooter].team);
  $('cue').textContent=s.phase==='ready'?Math.ceil(s.pause):s.note==='score'?prefix+'   +'+s.lastPoints:
    s.note==='clock'?t('24초 초과 · 공격 교대'):performance.now()<cueUntil?cue:'';
}
const low=params.has('low');
await Promise.race([document.fonts.load('400 32px Anton'),new Promise(resolve=>setTimeout(resolve,1400))]).catch(()=>{});
try{view=makeCourt($('court'),{low});}catch(err){
  $('status').textContent=t('3D 화면을 열 수 없어요. 브라우저의 그래픽 가속을 켜 주세요.');
  throw err;
}
if(code)$('status').textContent='';
let prev=performance.now(),lastCrowd=0;
function loop(now) {
  const elapsed=(now-prev)/1000;prev=now;
  if(phase==='playing') {
    acc+=Math.min(.5,elapsed);
    for(const slot of Object.keys(inputs))if(now-inputs[slot].at>450)delete inputs[slot];
    if(now-lastCrowd>500){sound('ambience');lastCrowd=now;}
    while(acc>=DT && phase==='playing') {
      const s=match.state,count=Math.ceil(s.pause);
      for(const e of match.step(inputs)) {
        sound(e.type);
        if(['block','steal','rebound'].includes(e.type)) {
          cue=name(e.team)+'  ·  '+t({block:'블록',steal:'스틸',rebound:'리바운드'}[e.type]);cueUntil=now+700;
        }
        if(e.type==='end')end();
      }
      if(s.phase==='ready' && count!==Math.ceil(s.pause))sound('tick');
      acc-=DT;
    }
    drawHud();
    if(now-lastPush>125)push();
  }
  view.draw(match.state,Math.min(.075,elapsed),phase==='playing'?(params.get('camera')==='close'?'close':'play'):'lobby');
  requestAnimationFrame(loop);
}
window.__basketball={socket,view,snapshot,get match(){return match;}};
requestAnimationFrame(loop);
