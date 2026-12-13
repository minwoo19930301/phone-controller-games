import {incoming,screenHit} from './incoming.mjs'
import {GEAR} from './arena.mjs'
import {viewport} from './viewport.js'
import {makeCover} from './ruin-layout.mjs'
import {colors,$,icon,gear} from './shell.js'
import {dist,clamp,wrap} from './drive.mjs'

export const say=(el,value)=>{const str=String(value);if(el.textContent!==str)el.textContent=str}
export const name=p=>p.bot?'AI '+p.slot:p.slot+'P'
export const carFor=(p,s)=>p.car?s.cars.find(c=>c.id===p.car):null
export function healthColor(hp,vehicle=false){
 return hp<=25?'#ff645a':hp<=50?'#ffbb49':vehicle?'#63deff':'#cdfe4e'
}
function healthRow(row,amount,bar,value,vehicle=false){
 const hp=clamp(Math.ceil(value),0,100)
 say(amount,hp)
 row.style.setProperty('--health',healthColor(hp,vehicle))
 bar.style.width=hp+'%'
}
const remain=(n)=>String(Math.floor(n)).padStart(2,'0')
const time=t=>remain(t/60)+':'+remain(t%60)
function nearest(p,list){let min=Infinity,best;for(const item of list){const d=dist(p,item);if(d<min){best=item;min=d}}return [best,min]}

export function layout(mode,focus,players){
 const {width,height}=viewport
 if(mode!=='grid')return [{slot:focus,x:0,y:0,width,height}]
 const n=players.length
 const cols=width>height?(n<=2?2:n<=4?2:n<=9?3:4):(n<4?1:n<=8?2:3)
 const rows=Math.ceil(n/cols)
 const top=width<=1130?86:60,bottom=width<=height?100:70
 const h=Math.max(20,(height-top-bottom)/rows)
 return players.map((p,i)=>{
  const j=Math.floor(i/cols),k=i%cols
  const w=width/Math.min(cols,n-j*cols)
  const x=Math.round(w*k),y=Math.round(top+h*j)
  return {slot:p.slot,x,y,width:Math.round(w*(k+1))-x,height:Math.round(top+h*(j+1))-y}
 })
}
export function radar(plan){
 const atlas=document.createElement('canvas')
 atlas.width=1520;atlas.height=1990
 const g=atlas.getContext('2d')
 g.scale(2,2);g.translate(380,160)
 g.fillStyle='#15272b';g.fillRect(-380,-160,760,995)
 g.fillStyle='#345d49';g.fillRect(-33,112,53,493)
 const path=pts=>{g.beginPath();for(const [x,z] of pts)g.lineTo(x,z)}
 g.fillStyle='#405154'
 for(const [poly] of plan.buildings){path(poly);g.fill()}
 for(const [line,width] of plan.roads){path(line);g.lineCap='round';g.lineWidth=width;g.strokeStyle='#6a767e';g.stroke()}
 // Paint fixed obstacles once. A slightly wider stroke keeps narrow walls
 // legible when the radar is reduced to a thumbnail.
 g.fillStyle='#beab84'
 for(const {x,z,w,d} of makeCover(plan)){
  g.fillRect(x-w/2-.5,z-d/2-.5,w+1,d+1)
 }
 const ctx=$('map').getContext('2d')
 return (p,s,items,watch)=>{
  const {zone}=s
  const d=p.car?1.03:1.56
  ctx.fillStyle='#142931';ctx.fillRect(0,0,360,360)
  ctx.save();ctx.translate(180,180);ctx.scale(d,d);ctx.translate(-p.x,-p.z)
  ctx.drawImage(atlas,-380,-160,760,995)
  function circle(o,r,col){
   ctx.beginPath();ctx.arc(o.x,o.z,r/d,0,Math.PI*2)
   ctx.fillStyle=col;ctx.fill();ctx.lineWidth=2/d;ctx.strokeStyle='#000a';ctx.stroke()
  }
  ctx.beginPath();ctx.arc(zone.x,zone.z,zone.r,0,Math.PI*2)
  ctx.lineWidth=3/d;ctx.strokeStyle='#58cbff';ctx.stroke()
  for(const item of items.loot)circle(item,5.8,gear[item.type][1])
  for(const car of s.cars)if(!car.driver&&car.hp!==0){
   ctx.fillStyle='#f0f3ff';ctx.fillRect(car.x-2,car.z-3,4,6)
  }
  for(const other of s.players)if(other.alive&&other.slot!==p.slot&&(watch||dist(p,other)<25))circle(other,9,colors[other.slot-1])
  ctx.translate(p.x,p.z);ctx.rotate(p.a);ctx.scale(1/d,1/d)
  ctx.fillStyle='#f6ffad';ctx.beginPath();ctx.moveTo(0,-21);ctx.lineTo(14,15);ctx.lineTo(0,9);ctx.lineTo(-14,15);ctx.closePath();ctx.fill();ctx.stroke()
  ctx.restore()
  ctx.font='800 22px sans-serif';ctx.textAlign='center';ctx.fillStyle='#fff';ctx.fillText('N',180,29)
 }
}
let expires=0,seen=new Set(),oldRound=-1,damagedUntil=0,hitUntil=0,previousHP,handle=-1,oldGear=null,lastBadge
export function toast(s,ms=1750){
 expires=performance.now()+ms;say($('toast'),s)
}
export function scoreboard(s){
 const sorted=s.players.slice().sort((a,b)=>a.rank-b.rank)
 const winner=sorted.find(p=>p.slot===s.winner)
 say($('champ'),winner?name(winner)+'  최후의 생존자':'경기 종료')
 $('ranking').innerHTML=sorted.map(p=>'<div><b>#'+p.rank+'</b><strong style="color:'+colors[p.slot-1]+'">'+name(p)+'</strong><span>'+p.kills+' KO</span><span>'+p.hp+' HP</span></div>').join('')
}
export function update(s,p,data,mode,{phone,playing,watching,hasTouch,drawMap,tagTone}){
 const now=performance.now(),outside=dist(s.zone,p)-s.zone.r
 const hide=mode==='grid'||mode==='drone'||mode==='free'||mode==='broadcast'
 // A keyboard player can detach the camera without leaving their slot.
 // Keep the free camera clear of that slot's prompts, controls and hit flash.
 if(mode==='free')playing=false
 $('toast').hidden=$('damage').hidden=mode==='free'
 if(oldRound!==s.round){
  seen.clear();$('feed').replaceChildren();oldRound=s.round;handle=-1;expires=0;previousHP=null;oldGear=null
 }
 if(handle!==p.slot){
  previousHP=null;damagedUntil=hitUntil=0;handle=p.slot;document.body.style.setProperty('--player',colors[p.slot-1])
 }
 say($('clock'),s.wait||'')
 say($('standing'),s.players.filter(n=>n.alive).length)
 say($('total'),'/ '+s.players.length+' 생존')
 say($('timer'),time(s.time))
 say($('field'),s.players.length===1?'연습':mode==='grid'?'모든 시점':mode==='drone'?'전경':mode==='free'?'자유 시점':playing?'광화문':'중계')
 if(s.wait!==lastBadge&&s.wait>0)tagTone('wait')
 lastBadge=s.wait
 for(const id of ['readout','map','zone'])$(id).hidden=hide
 $('cross').hidden=hide||!playing||!!p.car||!!s.wait
 $('keys').hidden=!playing||hasTouch
 $('controls').hidden=!playing||!hasTouch
 $('watch').hidden=!watching||hide
 if(watching)say($('watch').querySelector('span'),'관전 중  ·  '+name(p))
 if(!hide){
  say($('user'),name(p)+(p.car?'   '+Math.round(Math.abs(p.speed)*3.6)+' km/h':''))
  say($('kills'),p.kills+' KO')
  say($('armor'),p.shield?'보호막 '+p.shield:'')
  healthRow($('vitals'),$('amount'),$('hp'),p.hp)
  $('shield').hidden=!p.shield
  $('shield').style.width=clamp(100*p.shield/50,0,100)+'%'
  const car=carFor(p,s)
  $('carVitals').hidden=!car
  $('kit').hidden=!!car
  if(car)healthRow($('carVitals'),$('carAmount'),$('carHP'),car.hp??100,true)
  const item=p.gear||'none'
  if(oldGear!==item){
   oldGear=item;$('equip').style.color=gear[item][1]
   $('equip').innerHTML=icon(item)+' '+gear[item][0]
  }
  say($('med'),'✚  '+p.heals)
  drawMap(p,s,data,!playing)
  say($('zone'),s.players.length===1?'자유 연습':'안전 구역  '+Math.ceil(s.zone.r)+' m')
 }
 let instruction='',warning=''
 if(playing&&!s.wait){
  const [item,d]=nearest(p,data.loot),[car,dc]=nearest(p,s.cars.filter(c=>c.hp!==0))
  const ready=dc<4.5&&Math.abs(car.speed)<=3
  $('take').classList.toggle('near',d<3.5&&!p.car)
  $('heal').classList.toggle('near',!!p.heals&&p.hp<100&&!p.car)
  $('car').classList.toggle('near',ready&&!p.car)
  say($('car').querySelector('span'),p.car?'하차':ready&&car.driver?'뺏기':'탑승')
  const button=$('fire'),kind=p.car?'car':p.gear||'none'
  if(button.dataset.kind!==kind){
   button.dataset.kind=kind
   button.style.setProperty('--aura',p.car?'#ffb970':p.gear?gear[p.gear][1]:'#d3fa42')
   $('hud').style.setProperty('--gear-color',gear[p.gear]?.[1]||'#d3fa42')
   button.innerHTML=icon(kind==='none'?'fire':kind)+'<span>'+(p.car?'제동':'발사')+'</span><i></i>'
  }
  $('aim').hidden=$('take').hidden=$('heal').hidden=!!p.car
  if(p.car)instruction=Math.abs(p.speed)<3?'정차 중  ·  '+(hasTouch?'하차':'F  내리기'):''
  else if(d<3.5)instruction=(hasTouch?'줍기':'E')+'  ·  '+gear[item.type][0]
  else if(ready)instruction=(hasTouch?'탑승':'F')+'  ·  '+(car.driver?'차량 빼앗기':'차량 탑승')
  else if(!p.gear&&item){
   const [g,m]=nearest(p,data.loot.filter(i=>!['heal','shield'].includes(i.type)))
   if(g){
    const angle=wrap(Math.atan2(g.x-p.x,p.z-g.z)-p.a)
    instruction=(Math.abs(angle)<.44?'↑':Math.abs(angle)>2.6?'↶':angle>0?'→':'←')+'  '+gear[g.type][0]+'   '+Math.ceil(m)+' m'
   }
  }
  if(p.hp+p.shield<previousHP){
   damagedUntil=now+255
  }
  previousHP=p.hp+p.shield
  if(outside>0){
   const angle=wrap(Math.atan2(s.zone.x-p.x,p.z-s.zone.z)-p.a)
   warning=(Math.abs(angle)<.55?'↑':Math.abs(angle)>2.5?'↶':angle>0?'→':'←')+'   안전 구역으로 이동  ·  '+Math.ceil(outside)+' m'
  }
 }
 let lastTrigger
 for(const e of s.effects){
  if(seen.has(e.id))continue
  seen.add(e.id)
  if(e.type==='down'){
   const line=document.createElement('div')
   line.textContent=e.slot===e.target?e.target+'P  구역 이탈':e.slot+'P   KO   '+e.target+'P'
   $('feed').prepend(line);setTimeout(()=>line.remove(),4700)
   while($('feed').childElementCount>4)$('feed').lastChild.remove()
  }
  if(e.slot===p.slot){
   const msg={heal:'HP 회복',shield:'보호막 획득',car:p.car?'차량 탑승':'차량 하차',take:'아이템 획득'}
   if(!hide&&msg[e.type])toast(msg[e.type],950)
   if(e.target&&e.target!==p.slot||e.car&&GEAR[e.type])hitUntil=now+170
   // A burst or arc can tag multiple players with a single cast.
   if(e.healed)toast('체력 +'+e.healed,660)
   if(GEAR[e.type]){
    if(lastTrigger===e.time)continue
    lastTrigger=e.time
   }
   if(e.type===p.gear&&!p.car&&!$('controls').hidden){
    const ring=$('fire').querySelector('i')
    const delay=(GEAR[e.type]?.delay??.3)*1000
    ring?.animate([{opacity:1,transform:'scale(.8)'},{opacity:0,transform:'scale(1.23)'}],delay)
   }
   tagTone(e.type,!!(e.target||e.car))
  }
 }
 if(now>expires)say($('toast'),'')
 $('vitals').classList.toggle('hurt',playing&&now<damagedUntil)
 $('damage').style.opacity=playing&&now<damagedUntil?'.75':warning?'.44':'0'
 $('cross').classList.toggle('hit',now<hitUntil)
 say($('warning'),warning);say($('hint'),instruction)
 for(const n of s.players){
  const car=carFor(n,s),motor=car?'차량 '+Math.ceil(car.hp??100)+' HP':''
  const b=$('p'+n.slot)
  if(b){
   b.classList.toggle('out',!n.alive);b.classList.toggle('current',!hide&&p.slot===n.slot)
   say(b.querySelector('small'),n.alive?n.hp+' HP':'OUT')
   b.querySelector('i').style.width=n.hp+'%'
   b.style.setProperty('--health',healthColor(n.hp))
   let status=b.querySelector('em')
   if(motor&&!status)status=b.appendChild(document.createElement('em'))
   if(status)say(status,motor)
  }
  const cell=$('g'+n.slot)
  if(cell){
   cell.classList.toggle('gone',!n.alive)
   cell.style.setProperty('--health',healthColor(n.hp))
   cell.style.setProperty('--fill',n.hp+'%')
   say(cell.querySelector('small'),n.alive?n.hp+' HP':'OUT  #'+n.rank)
   let status=cell.querySelector('em')
   if(!status)status=cell.querySelector('span').appendChild(document.createElement('em'))
   say(status,n.alive?motor||n.kills+' KO':'')
  }
 }
}

// The direction follows local camera input at frame rate, including a vehicle's
// free look. Network updates supply only fresh damage events and HP.
export function createPlayerOverlay(){
 const ring=$('damageRing'),scope=$('scope'),charge=$('charge'),events=incoming()
 const marks=Array.from({length:4},()=>{
  const el=document.createElement('div')
  el.className='incoming'
  el.innerHTML='<svg viewBox="-100 -100 200 200"><path d="M-48 -69 Q0 -101 48 -69 Q0 -85 -48 -69" fill="#ff261f"/><path d="M-10 -86 L0 -97 L10 -86 L0 -89Z" fill="#fff4de"/></svg>'
  el.hidden=true;ring.append(el)
  return el
 })
 return function draw(s,p,yaw,aiming,now){
  const scoped=!!(p?.gear==='aurora'&&aiming&&!p.car)
  scope.hidden=!scoped
  events.read(s,p,now)
  const left=events.remaining(now)
  charge.hidden=!scoped||!left
  if(!charge.hidden)charge.style.setProperty('--ready',1-left/(GEAR.aurora.delay*1000))
  const hits=events.active(now)
  ring.hidden=!hits.length
  if(ring.hidden)return
  for(const [i,el] of marks.entries()){
   const h=hits[i]
   el.hidden=!h
   if(!h)continue
   const hit=screenHit(h.bearing,yaw,viewport.width,viewport.height)
   el.dataset.side=hit.side
   el.style.opacity=String(clamp((h.time+1050-now)/560,0,1))
   el.style.setProperty('--hx',hit.x.toFixed(2)+'%')
   el.style.setProperty('--hy',hit.y.toFixed(2)+'%')
   el.style.setProperty('--ha',hit.angle.toFixed(4)+'rad')
  }
 }
}
