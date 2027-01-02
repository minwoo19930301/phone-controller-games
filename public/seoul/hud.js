import {mobile} from './quality.mjs'
import {EVENTS} from './city-events.mjs'
import {incoming,screenHit} from './incoming.mjs'
import {GEAR,MAX_HP,PUNCH_DELAY,BOUNDS} from './arena.mjs'
import {LOBBIES,lobbyAt,lobbyPoint,towerAt} from './lobbies.mjs'
import {BUILDINGS,buildingAt,liftAt} from './levels.mjs'
import {accessible,streetDoors,destination,liftTitle} from './entrances.mjs'
import {WARNING_SECONDS} from './skyfall.mjs'
import {viewport} from './viewport.js'
import {denseGrid} from './feeds.mjs'
import {makeCover} from './ruin-layout.mjs'
import {colors,$,icon,gear,glyph} from './shell.js'
import {seatCode,seatLabel,seatName,shortName} from './names.mjs'
import {standings} from './standings.mjs'
import {SKILLS,SCOUT,scoutMarks,canSpot,showsOnMap} from './powers.mjs'
import {dist,clamp,wrap,vehicleSpec} from './drive.mjs'

export const say=(el,value)=>{const str=String(value);if(el.textContent!==str)el.textContent=str}
const sides={A:'#67dbff',B:'#ff986f'}
export const tint=p=>sides[p.team]||colors[p.slot-1]
export const name=p=>(p.team?p.team+' · ':'')+(p.bot?'AI '+p.slot:seatName(p.slot))
const floors={street:'지상',inside:'실내',roof:'옥상',tunnel:'지하',fall:'낙하'}
const floorOf=p=>p.level||(p.y<-.15?'tunnel':p.y>1?'roof':buildingAt(p.x,p.z)||lobbyAt(p.x,p.z)?'inside':'street')
export const floorLabel=p=>p.riding>0?'층 이동':floors[floorOf(p)]
const sameLevel=(p,q)=>Math.abs((p.y||0)-(q.y||0))<1.25
const range=(p,q)=>Math.hypot(p.x-q.x,p.z-q.z,(p.y||0)-(q.y||0))
const guidanceDistance=28
export function showSkill(avatar){
 const panel=$('skillPreview')
 if(!panel)return
 const skill=SKILLS[avatar]
 panel.hidden=!skill
 if(!skill||panel.dataset.animal===skill.id)return
 panel.dataset.animal=skill.id
 panel.style.setProperty('--ability',skill.color)
 $('skillIcon').innerHTML=glyph(skill.icon)
 say($('skillName'),skill.name)
 say($('skillTiming'),'재사용 '+skill.cooldown+'초')
 say($('skillDescription'),skill.description)
}
const stages=['','탐색','재보급','폭격']
function stageNotice(s){
 const stage=$('stage'),n=s.stage||1
 if(stage.dataset.round===String(s.round)&&Number(stage.dataset.index)===n)return
 if(stage.dataset.round===String(s.round)&&!s.wait){
  if(n===2)toast('2단계  ·  장비 재보급')
  if(n===3)toast('3단계  ·  폭격 시작')
 }
 stage.dataset.round=s.round;stage.dataset.index=n
 say(stage,n+'단계 '+stages[n])
}
function abilityButton(button,ability,blocked,remaining=0,active=''){
 button.hidden=!ability
 if(!ability)return
 const {name,color,icon:shape,description}=ability
 if(button.dataset.name!==name){
  button.dataset.name=name
  button.style.setProperty('--ability',color)
  button.querySelector('i').innerHTML=glyph(shape)
  say(button.querySelector('span'),name)
  button.title=name+' · '+description
 }
 const disabled=!!blocked||remaining>0
 if(button.disabled!==disabled)button.disabled=disabled
 button.classList.toggle('cooling',remaining>0)
 button.classList.toggle('running',!!active)
 say(button.querySelector('b'),remaining>0?'재사용 '+Math.ceil(remaining)+'초':'')
 const badge=button.querySelector('small')
 badge.hidden=!active
 say(badge,active)
}
const jump={name:'점프',color:'#b1c6ff',description:'제자리에서 뛰거나 스틱 방향으로 점프해요.',icon:'M3 20H21M5 10L12 3L19 10M12 4V16'}
function abilities(p,s){
 const skill=SKILLS[p.avatar]
 const blocked=!!s.wait||!!p.car||p.riding>0||p.level==='fall'
 const second=p.jumpReady||!!p.carry
 const left=p.skillLeft>0?'발동 '+Math.ceil(p.skillLeft)+'초':''
 const action=second?{...skill,name:p.carry?'내려놓기':'한 번 더'}:skill
 abilityButton($('skill'),action,blocked||p.jumping&&!p.jumpReady,second?0:p.cooldown,left)
 abilityButton($('jump'),jump,blocked||p.jumping&&!p.jumpReady||p.carry||p.mods?.chicken||p.mods?.bubble)
}
function eventNotice(s,p,playing,phone){
 const panel=$('cityEvent'),e=s.event||s.upcoming
 const badge=$('stage')
 const status=playing&&[p.marked>0&&'위치 공개',p.slipping>0&&'빙판'].find(Boolean)
 panel.hidden=!e&&!status
 if(panel.hidden){panel.dataset.id='';return}
 const info=EVENTS[e?.id],soon=!!s.upcoming&&!s.event
 const left=e?Math.max(1,Math.ceil((e.until??e.at)-s.time)):0
 const text=e?info[0]+' '+(soon?left+'초 전':left+'초'):''
 const key=s.round+'-'+e?.id+'-'+soon
 if(panel.dataset.id!==key&&e&&phone)toast(info[0]+'  ·  '+info[1],2400)
 panel.dataset.id=key;panel.classList.toggle('soon',soon)
 panel.classList.toggle('affected',!!status)
 say(panel,[status,text,e&&!phone&&info[1]].filter(Boolean).join('  ·  '))
 badge.hidden=phone&&!panel.hidden
}
export function teamLobby(roster,slot){
 const {teams,teamBySlot={}}=roster
 const own=teamBySlot[slot],badge=$('teamBadge')
 badge.hidden=!teams&&!slot
 badge.style.setProperty('--team',sides[own]||'var(--lime)')
 say(badge,own?own+'팀':teams?'팀 자동 배정':'개인전')
 const toggle=$('teams')
 if(toggle)toggle.setAttribute('aria-pressed',String(!!teams))
 // Lineup nodes are created when a ready player first appears on the display.
 if(!slot)for(const badge of document.querySelectorAll('#lineup [data-slot]')){
  const n=Number(badge.dataset.slot),side=teamBySlot[n]
  badge.style.setProperty('--p',sides[side]||colors[n-1])
  say(badge.querySelector('b'),side?side+n:shortName(n))
 }
 const seats=$('runners').children
 for(let i=0;i<seats.length;i++){
  const b=seats[i],side=teamBySlot[i+1]
  if(!side)continue
  b.style.setProperty('--p',sides[side])
  say(b,side+(i+1))
  b.title=side+'팀 · '+(i+1)+'P'+(b.classList.contains('ready')?' · 준비 완료':'')
 }
}
export const carFor=(p,s)=>p.car?s.cars.find(c=>c.id===p.car):null
export const healthPercent=hp=>Math.round(10000*clamp(hp/MAX_HP,0,1))/100
export function healthColor(hp,vehicle=false){
 if(!vehicle)return hp<=1?'#ff584e':hp<=3?'#ffb843':'#cdfe4e'
 return hp<=25?'#ff645a':hp<=50?'#ffbb49':'#63deff'
}
function healthRow(row,amount,bar,value,vehicle=false){
 const hp=clamp(Math.ceil(value),0,100)
 say(amount,hp)
 row.style.setProperty('--health',healthColor(hp,vehicle))
 bar.style.width=(vehicle?hp:healthPercent(hp))+'%'
}
const remain=(n)=>String(Math.floor(n)).padStart(2,'0')
const time=t=>remain(t/60)+':'+remain(t%60)
const seconds=t=>(Math.ceil(Math.round(t*100)/10)/10).toFixed(1)+'초'
function nearest(p,list){let min=Infinity,best;for(const item of list){const d=dist(p,item);if(d<min){best=item;min=d}}return [best,min]}

const returning=p=>!p?.alive&&p?.respawnAt>0
const inMatch=p=>p.alive||returning(p)
const returnIn=(p,s)=>Math.max(1,Math.ceil(p.respawnAt-s.time))
const arrows=['↑','↗','→','↘','↓','↙','←','↖']
const directions=['앞','오른쪽 앞','오른쪽','오른쪽 뒤','뒤','왼쪽 뒤','왼쪽','왼쪽 앞']
function bearing(p,to){
 const a=wrap(Math.atan2(to.x-p.x,p.z-to.z)-p.a)
 return (Math.round(a*4/Math.PI)+8)%8
}
function exitPoint(p,b){
 // The lobby opens to the avenue and the south. Roofs also have breaks in
 // the other two parapets. Point beyond the threshold, even at the doorway.
 const exits=[{x:b.door.x+b.side,z:b.z},{x:b.x,z:b.z+b.d/2+1}]
 if(p.y>=b.h-.45)exits.push({x:b.x,z:b.z-b.d/2-1},{x:b.x-b.side*(b.w/2+1),z:b.z})
 return nearest(p,exits)[0]
}
function strikeNotice(s,p,broadcast){
 const active=(s.strikes||[]).filter(q=>q.at>s.time)
 const soonest=active.reduce((t,q)=>Math.min(t,q.at),s.nextWave>0?s.nextWave:Infinity)
 const timer=$('zone'),banner=$('warning')
 const left=soonest-s.time
 const imminent=left>0&&left<=WARNING_SECONDS
 const clock=!Number.isFinite(left)?'':imminent?seconds(left):time(Math.ceil(Math.max(0,left)))
 timer.classList.toggle('urgent',imminent||left<=0)
 let text='',level=''
 if(active.length&&broadcast){
  level='broadcast'
  text='폭격 '+clock+' 전  ·  '+active.length+'곳'
 }else if(active.length&&p?.alive){
  const b=buildingAt(p.x,p.z)
  // A collapsing building takes priority over a closer outdoor blast.
  const collapse=b&&active.find(q=>q.building===b.id)
  const threat=collapse||active.find(q=>dist(p,q)<=q.r)||active.reduce((a,c)=>dist(p,c)-c.r<dist(p,a)-a.r?c:a)
  const margin=dist(p,threat)-threat.r
  const countdown=seconds(threat.at-s.time)
  if(collapse){
   level='escape'
   text=countdown+' 뒤 건물 붕괴  ·  '+arrows[bearing(p,exitPoint(p,b))]+' 즉시 탈출'
  }else if(margin<=0){
   level='escape'
   const away=(bearing(p,threat)+4)%8
   text=countdown+' 뒤 폭격  ·  '+arrows[away]+' '+Math.ceil(1-margin)+'m 대피'
  }else if(margin<30){
   level='near'
   text=directions[bearing(p,threat)]+' '+Math.ceil(margin)+'m  ·  '+countdown+' 뒤 폭격'
  }
 }
 if(banner.dataset.level!==level)banner.dataset.level=level
 // Impacts in one wave are staggered. Avoid two conflicting countdowns.
 say(timer,!clock?'종료 '+time(Math.max(0,Math.ceil(300-s.time))):text||left<=0?'폭격 경보':'폭격 '+clock)
 say(banner,text)
}

export function layout(mode,focus,players){
 const {width,height}=viewport
 if(mode!=='grid')return [{slot:focus,x:0,y:0,width,height}]
 const n=players.length
 const cols=width>height?(n<=2?2:n<=4?2:n<=9?3:4):(n<4?1:n<=8?2:3)
 const rows=Math.ceil(n/cols)
 const top=width<=1130?86:60,bottom=width<=height?100:70
 if(n>14)return denseGrid(players,width,height,width>760&&width<=1130&&height>560?106:top,76)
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
 const scale=mobile?1:2
 atlas.width=760*scale;atlas.height=995*scale
 const g=atlas.getContext('2d')
 g.scale(scale,scale);g.translate(380,160)
 g.fillStyle='#15272b';g.fillRect(-380,-160,760,995)
 g.fillStyle='#345d49';g.fillRect(-33,112,53,493)
 const path=pts=>{g.beginPath();for(const [x,z] of pts)g.lineTo(x,z)}
 g.fillStyle='#405154'
 for(const [poly] of plan.buildings){path(poly);g.fill()}
 for(const [line,width] of plan.roads){path(line);g.lineCap='round';g.lineWidth=width;g.strokeStyle='#6a767e';g.stroke()}
 // Paint fixed obstacles once. A slightly wider stroke keeps narrow walls
 // legible when the radar is reduced to a thumbnail.
 g.fillStyle='#beab84'
 const barriers=makeCover(plan)
 const ctx=$('map').getContext('2d')
 return (p,s,items,watch)=>{
  const scouting=p.neck>.55,marks=scoutMarks(p,s.players)
  const d=p.car?1.03:scouting||marks.length?160/SCOUT.range:p.radar>0?Math.min(1.56,160/p.radar):1.56
  ctx.fillStyle='#142931';ctx.fillRect(0,0,360,360)
  ctx.save();ctx.translate(180,180);ctx.scale(d,d);ctx.translate(-p.x,-p.z)
  ctx.drawImage(atlas,-380,-160,760,995)
  ctx.fillStyle='#beab84'
  const moved=new Map((s.movedCover||[]).map(b=>[b.index,b]))
  for(const [i,b] of barriers.entries()){
   const {x,z,w,d,heldBy}=moved.get(i)||b
   if(!heldBy)ctx.fillRect(x-w/2-.5,z-d/2-.5,w+1,d+1)
  }
  for(const b of BUILDINGS){
   if(dist(b,p)*d>195||!accessible(b,s))continue
   ctx.fillStyle='#a7fd6f40';ctx.fillRect(b.x-b.w/2,b.z-b.d/2,b.w,b.d)
   ctx.strokeStyle='#caff80';ctx.lineWidth=3/d
   ctx.strokeRect(b.x-b.w/2,b.z-b.d/2,b.w,b.d)
  }
  const roof=p.y>1?towerAt(p.x,p.z):null
  for(const l of LOBBIES){
   if(dist(l,p)*d>190)continue
   ctx.beginPath()
   if(roof===l){
    for(const [x,z] of l.polygon)ctx.lineTo(x,z)
   }else for(const [u,v] of [[-l.w/2,0],[l.w/2,0],[l.w/2,l.d],[-l.w/2,l.d]]){
    const q=lobbyPoint(l,u,v)
    ctx.lineTo(q.x,q.z)
   }
   ctx.closePath()
   ctx.fillStyle='#a7fd6f66';ctx.fill();ctx.strokeStyle='#caff80';ctx.lineWidth=3/d;ctx.stroke()
   if(roof===l||lobbyAt(p.x,p.z)===l){
    ctx.fillStyle='#75edff';ctx.fillRect(l.lift.x-6/d,l.lift.z-6/d,12/d,12/d)
   }
  }
  ctx.strokeStyle='#ff4b4f';ctx.lineWidth=4/d
  ctx.strokeRect(BOUNDS.minX,BOUNDS.minZ,BOUNDS.maxX-BOUNDS.minX,BOUNDS.maxZ-BOUNDS.minZ)
  // Bright wedges point through each opening, including the south door.
  for(const door of streetDoors){
   if(dist(door,p)*d>165||!accessible(door.b,s))continue
   ctx.save();ctx.translate(door.x,door.z);ctx.scale(1/d,1/d)
   ctx.rotate(Math.atan2(-door.nx,door.nz))
   ctx.beginPath();ctx.moveTo(0,-8);ctx.lineTo(11,13);ctx.lineTo(-11,13);ctx.closePath()
   ctx.fillStyle='#d9ff76';ctx.fill();ctx.strokeStyle='#11241b';ctx.lineWidth=3;ctx.stroke();ctx.restore()
  }
  if(s.event?.id==='blessing')circle(s.event,s.event.r*d,'#54ffb280')
  if(s.event?.id==='bus')circle(s.event,10,'#33cbff')
  const clouds=s.smokes||[]
  for(const cloud of clouds){
   ctx.beginPath();ctx.arc(cloud.x,cloud.z,cloud.r,0,Math.PI*2)
   ctx.fillStyle='#cfdeff80';ctx.fill()
   ctx.strokeStyle='#dbe7ffbd';ctx.lineWidth=2/d;ctx.stroke()
  }
  if(p.radar>0){
   ctx.beginPath();ctx.arc(p.x,p.z,p.radar,0,Math.PI*2)
   ctx.fillStyle='#3efcd524';ctx.fill()
   ctx.strokeStyle='#79ffe4bd';ctx.lineWidth=4/d;ctx.stroke()
   ctx.beginPath();ctx.arc(p.x,p.z,p.radar*(s.time%1.6)/1.6,0,Math.PI*2)
   ctx.strokeStyle='#79ffe483';ctx.lineWidth=2/d;ctx.stroke()
  }
  if(scouting){
   const yaw=p.a-Math.PI/2
   ctx.beginPath();ctx.moveTo(p.x,p.z);ctx.arc(p.x,p.z,SCOUT.range,yaw-SCOUT.arc,yaw+SCOUT.arc)
   ctx.closePath();ctx.fillStyle='#ffde513b';ctx.fill()
   ctx.strokeStyle='#ffe46fcf';ctx.lineWidth=3/d;ctx.stroke()
  }
  if(p.sight>0){
   const a=p.a-Math.PI/2,arc=Math.acos(.46)
   ctx.beginPath();ctx.moveTo(p.x,p.z);ctx.arc(p.x,p.z,p.sight,a-arc,a+arc)
   ctx.closePath();ctx.fillStyle='#d1adff50';ctx.fill()
  }
  function circle(o,r,col){
   ctx.beginPath();ctx.arc(o.x,o.z,r/d,0,Math.PI*2)
   ctx.fillStyle=col;ctx.fill();ctx.lineWidth=2/d;ctx.strokeStyle='#000a';ctx.stroke()
  }
  for(const ruin of s.collapsed||[]){
   const b=BUILDINGS.find(b=>b.id===ruin.id)
   if(!b)continue
   ctx.fillStyle='#281f1d';ctx.fillRect(b.x-b.w/2,b.z-b.d/2,b.w,b.d)
   ctx.strokeStyle='#cd987c';ctx.lineWidth=2/d;ctx.beginPath()
   for(const sign of [-1,1]){
    ctx.moveTo(b.x-b.w/2,b.z-sign*b.d/2);ctx.lineTo(b.x+b.w/2,b.z+sign*b.d/2)
   }
   ctx.stroke()
  }
  for(const strike of s.strikes||[]){
   const left=strike.at-s.time
   if(left<=0)continue
   ctx.beginPath();ctx.arc(strike.x,strike.z,strike.r,0,Math.PI*2)
   ctx.fillStyle=left<1.5?'#ff331797':'#ff431b68';ctx.fill()
   ctx.lineWidth=6/d;ctx.strokeStyle='#ff4933';ctx.stroke()
   ctx.lineWidth=2/d;ctx.strokeStyle='#ffe4ac';ctx.stroke()
   const b=strike.building&&BUILDINGS.find(b=>b.id===strike.building)
   if(b){
    ctx.fillStyle='#ef3326bb';ctx.fillRect(b.x-b.w/2,b.z-b.d/2,b.w,b.d)
    ctx.strokeRect(b.x-b.w/2,b.z-b.d/2,b.w,b.d)
   }
  }
  function marker(o,color,r){
   if(sameLevel(p,o))return circle(o,r,color)
   // The triangular marker points to a higher or lower floor.
   const a=9/d,h=o.y>p.y?a:-a
   ctx.beginPath();ctx.moveTo(o.x,o.z-h);ctx.lineTo(o.x+a,o.z+h*.65);ctx.lineTo(o.x-a,o.z+h*.65)
   ctx.closePath();ctx.fillStyle=color;ctx.fill();ctx.lineWidth=2/d;ctx.strokeStyle='#000b';ctx.stroke()
  }
  for(const item of items.loot){
   if(!GEAR[item.type]&&item.type!=='heal')continue
   if(!watch&&range(p,item)>(scouting?SCOUT.range:guidanceDistance))continue
   marker(item,gear[item.type][1],item.type==='heal'?7:5.8)
  }
  for(const car of s.cars)if(!car.driver&&car.hp!==0){
   if(!sameLevel(p,car)){marker(car,'#eef5ff',7);continue}
   ctx.fillStyle='#f0f3ff';ctx.fillRect(car.x-2,car.z-3,4,6)
  }
  for(const other of s.players)if(other.alive&&other.slot!==p.slot){
   const ally=p.team&&p.team===other.team
   if(ally&&!watch){
    // A teammate stays visible at the map rim even beyond the current scale.
    const k=Math.min(1,156/(d*dist(other,p)||1))
    const point={x:p.x+(other.x-p.x)*k,z:p.z+(other.z-p.z)*k,y:other.y}
    circle(point,17,'#063036')
    if(sameLevel(p,point))circle(point,12,'#52ffe4')
    else marker(point,'#52ffe4',12)
   }else if(showsOnMap(p,other,clouds)||watch&&canSpot(p,other,clouds)){
    if(other.marked>0){
     const k=Math.min(1,162/(d*Math.max(.1,dist(other,p))))
     const point={x:p.x+(other.x-p.x)*k,z:p.z+(other.z-p.z)*k}
     circle(point,15,'#ffda52');circle(point,8,tint(other))
    }else marker(other,tint(other),ally?12:p.radar>0?13:9)
   }
  }
  for(const mark of marks){
   const dx=mark.x-p.x,dz=mark.z-p.z,k=Math.min(1,151/(d*Math.hypot(dx,dz)||1))
   ctx.save();ctx.translate(p.x+dx*k,p.z+dz*k);ctx.scale(1/d,1/d)
   ctx.globalAlpha=Math.min(1,.24+mark.left*.4)
   ctx.rotate(Math.PI/4);ctx.fillStyle='#ffe668';ctx.strokeStyle='#251706';ctx.lineWidth=4
   ctx.fillRect(-13,-13,26,26);ctx.strokeRect(-13,-13,26,26)
   ctx.fillStyle='#321e18';ctx.fillRect(-5,-5,10,10);ctx.restore()
  }
  ctx.translate(p.x,p.z);ctx.rotate(p.a);ctx.scale(1/d,1/d)
  ctx.lineWidth=2;ctx.strokeStyle='#03141c'
  if(p.cloaked){ctx.strokeStyle='#eedfff';ctx.lineWidth=4}
  ctx.fillStyle=p.cloaked?'#b881f48c':sides[p.team]||'#f6ffad';ctx.beginPath();ctx.moveTo(0,-21);ctx.lineTo(14,15);ctx.lineTo(0,9);ctx.lineTo(-14,15);ctx.closePath();ctx.fill();ctx.stroke()
  ctx.restore()
  ctx.font='800 22px sans-serif';ctx.textAlign='center';ctx.fillStyle='#fff';ctx.fillText('N',180,29)
  if(scouting||marks.length){
   ctx.fillStyle='#141307ed';ctx.fillRect(99,280,162,48)
   ctx.font='900 34px sans-serif';ctx.fillStyle='#ffe678'
   ctx.fillText(marks.length?'정찰 '+marks.length+'명':'정찰 중',180,316)
  }
 }
}
let expires=0,seen=new Set(),oldRound=-1,damagedUntil=0,hitUntil=0,previousHP,handle=-1,oldGear=null
export function toast(s,ms=1750){
 expires=performance.now()+ms;say($('toast'),s)
}
export function scoreboard(s,slot=0){
 const {ordered,title,own,stats,won}=standings(s,slot)
 const heading=$('champ')
 heading.style.color=sides[s.winnerTeam]||''
 say(heading,title)
 const totals=$('teamTotals')
 totals.hidden=!s.teams
 totals.replaceChildren(...stats.map(side=>{
  const el=document.createElement('span')
  el.style.setProperty('--side',sides[side.team])
  el.textContent=side.team+'팀 · 생존 '+side.alive+'명 · '+side.kills+' KO'
  return el
 }))
 function result(p,personal){
  const row=document.createElement('div')
  const rank=document.createElement('b'),who=document.createElement('strong')
  const kills=document.createElement('span'),hp=document.createElement('span')
  row.style.setProperty('--seat',tint(p))
  row.classList.toggle('winner',won(p))
  rank.textContent=p.team?p.team+'팀':p.rank?'#'+p.rank:'–'
  who.textContent=p.bot?'AI '+p.slot:seatName(p.slot)===p.slot+'P'?p.slot+'P':p.slot+'P · '+shortName(p.slot,personal?14:10)
  who.title=seatLabel(p)
  kills.textContent=p.kills+' KO'
  hp.textContent=p.hp+' HP'
  row.append(rank,who,kills,hp)
  return row
 }
 const mine=$('myResult')
 if(mine){
  mine.hidden=!own
  mine.replaceChildren()
  if(own)mine.append(result(own,true))
  return
 }
 const ranking=$('ranking'),columns=ordered.length>32?3:2
 ranking.classList.toggle('large',ordered.length>14)
 ranking.style.setProperty('--cols',columns)
 ranking.style.setProperty('--rows',Math.ceil(ordered.length/columns))
 ranking.replaceChildren(...ordered.map(p=>result(p,false)))
}
export function update(s,p,data,mode,{phone,playing,watching,hasTouch,drawMap,owner}){
 const now=performance.now()
 const hide=mode==='grid'||mode==='drone'||mode==='free'||mode==='broadcast'
 const ride=playing&&!hide&&p?.riding>0?(p.liftTo===0?'↓  1층':'↑  옥상')+'  ·  '+p.riding.toFixed(1)+'초':''
 if($('hud').dataset.lift!==ride)$('hud').dataset.lift=ride
 // The watched player can change while the local participant is waiting.
 const waiting=returning(owner)&&s.phase==='playing'
 $('returning').hidden=!waiting
 if(waiting)say($('returnSeconds'),returnIn(owner,s))
 strikeNotice(s,playing&&!waiting?p:null,hide&&!phone&&!playing&&!waiting)
 // A keyboard player can detach the camera without leaving their slot.
 // Keep the free camera clear of that slot's prompts, controls and hit flash.
 if(mode==='free'||waiting)playing=false
 $('toast').hidden=$('damage').hidden=mode==='free'||waiting
 if(oldRound!==s.round){
  seen.clear();$('feed').replaceChildren();oldRound=s.round;handle=-1;expires=0;previousHP=null;oldGear=null
 }
 if(handle!==p.slot){
  previousHP=null;damagedUntil=hitUntil=0;handle=p.slot;document.body.style.setProperty('--player',tint(p))
 }
 say($('clock'),s.wait||'')
 const crowded=s.players.length>14
 $('hud').classList.toggle('crowded',crowded)
 say($('standing'),s.players.filter(inMatch).length)
 say($('total'),'/ '+s.players.length+' 남음')
 $('teamScore').hidden=!s.teams
 if(s.teams){
  for(const side of ['A','B']){
   const n=s.players.filter(o=>inMatch(o)&&o.team===side).length
   say($('teamScore').querySelector('.side'+side),side+' '+n)
  }
 }
 say($('timer'),time(s.time))
 stageNotice(s)
 $('stage').hidden=false
 eventNotice(s,p,playing,phone)
 say($('field'),s.players.length===1?'연습':mode==='grid'?'모든 시점':mode==='drone'?'전경':mode==='free'?'자유 시점':playing?'광화문':'중계')
 for(const id of ['readout','map','zone'])$(id).hidden=hide||waiting
 $('cross').hidden=hide||!playing||!!p.car||!!s.wait
 $('keys').hidden=!playing||hasTouch
 $('controls').hidden=!playing||!hasTouch
 $('abilities').hidden=!playing
 if(playing)abilities(p,s)
 $('watch').hidden=!watching||hide||!p.alive
 if(watching)say($('watch').querySelector('span'),'관전 중  ·  '+seatLabel(p,8))
 if(!hide&&!waiting){
  say($('user'),(playing?name(p):seatLabel(p,7))+(p.car?'   '+Math.round(Math.abs(p.speed)*3.6)+' km/h':''))
  say($('floor'),floorLabel(p))
  say($('kills'),p.kills+' KO')
  say($('armor'),p.shield?'보호막 '+p.shield:'')
  healthRow($('vitals'),$('amount'),$('hp'),p.hp)
  const reserve=$('reserve')
  reserve.hidden=!!p.bot||!p.alive
  if(!reserve.hidden){
   reserve.classList.toggle('protected',p.protected>0)
   reserve.classList.toggle('spent',!p.respawns&&!(p.protected>0))
   say(reserve,p.protected>0?'보호 '+Math.ceil(p.protected)+'초':p.respawns?'부활 '+p.respawns+'회':'마지막 생명')
  }
  $('shield').hidden=!p.shield
  $('shield').style.width=clamp(100*p.shield/50,0,100)+'%'
  const car=carFor(p,s)
  $('carVitals').hidden=!car
  $('kit').hidden=!!car
  if(car){
   healthRow($('carVitals'),$('carAmount'),$('carHP'),car.hp??100,true)
   say($('vehicleLabel'),vehicleSpec(car).label)
  }
  const item=p.gear||'none'
  if(oldGear!==item){
   oldGear=item;$('equip').style.color=gear[item][1]
   $('equip').innerHTML=icon(item)+' '+gear[item][0]
  }
  say($('med'),'✚  '+p.heals)
  const ammo=$('ammo'),canRefill=p.reserve>0&&p.ammo<p.capacity
  const charging=p.reload>0
  ammo.hidden=$('reload').hidden=!p.gear||!!car||!p.capacity
  if(!ammo.hidden){
   const amount=p.ammo+' / '+p.reserve
   say(ammo,amount)
   ammo.setAttribute('aria-label','남은 횟수 '+p.ammo+', 예비 '+p.reserve+', 최대 '+p.capacity)
   ammo.classList.toggle('empty',!p.ammo)
   $('reload').disabled=charging||!canRefill
   $('reload').classList.toggle('near',!charging&&canRefill&&p.ammo<=Math.ceil(p.capacity*.25))
   say($('reload').querySelector('span'),charging?p.reload.toFixed(1)+'초':'충전')
  }
  const available=(p.lift||p.riding>0)&&accessible(liftAt(p.x,p.z,2.04),s)
  $('lift').hidden=!!car||!available
  $('lift').disabled=p.riding>0
  say($('lift').querySelector('span'),p.riding>0?p.riding.toFixed(1)+'초':destination(p))
  if(available)$('lift').setAttribute('aria-label',p.riding>0?'엘리베이터 이동 중':liftTitle(p))
  drawMap(p,s,data,!playing)
 }
 let instruction=''
 if(playing&&!s.wait){
  const nearby=data.loot.filter(o=>!(o.unlock>s.time)&&sameLevel(p,o)&&
   (o.type==='heal'?p.heals<3:GEAR[o.type]&&
    !(o.type===p.gear&&p.ammo+p.reserve>=o.ammo+o.reserve)))
  const [item,d]=nearest(p,nearby)
  const [car,dc]=nearest(p,s.cars.filter(c=>c.hp>0&&!c.heldBy&&sameLevel(p,c)&&Math.abs(c.speed)<=3&&
   !(p.team&&c.driver&&s.players.some(o=>o.slot===c.driver&&o.team===p.team))))
  const ready=dc<4.5&&!(p.riding>0)&&p.level!=='fall'
  $('take').classList.toggle('near',d<3.5&&!p.car)
  $('take').disabled=d>=3.5||p.riding>0||p.level==='fall'
  $('heal').classList.toggle('near',!!p.heals&&p.hp<MAX_HP&&!p.car)
  $('car').classList.toggle('near',ready&&!p.car)
  $('car').hidden=!p.car&&!ready
  $('car').setAttribute('aria-label',p.car?'하차':ready?vehicleSpec(car).label+' 탑승':'탑승')
  say($('car').querySelector('span'),p.car?'하차':ready&&car.driver?'뺏기':'탑승')
  const button=$('fire'),kind=p.car?'car':p.gear||'punch'
  if(button.dataset.kind!==kind){
   button.dataset.kind=kind
   button.style.setProperty('--aura',p.car?'#ffb970':p.gear?gear[p.gear][1]:'#d3fa42')
   $('hud').style.setProperty('--gear-color',gear[p.gear]?.[1]||'#d3fa42')
   button.innerHTML=icon(kind)+'<span>'+(p.car?'제동':p.gear?'발사':'주먹')+'</span><i></i>'
  }
  $('aim').hidden=!p.gear||!!p.car
  $('take').hidden=$('heal').hidden=!!p.car
  if(p.carry)instruction=hasTouch?'다시 눌러 내려놓기':'X  내려놓기'
  else if(p.air==='glide')instruction=hasTouch?'스틱으로 착지 방향 조절':'WASD로 착지 방향 조절'
  else if(p.car)instruction=Math.abs(p.speed)<3?'정차 중  ·  '+(hasTouch?'하차':'F  내리기'):''
  else if(p.riding>0)instruction='엘리베이터  ·  '+p.riding.toFixed(1)+'초'
  else if(p.reload>0)instruction='충전 중  ·  '+p.reload.toFixed(1)+'초'
  else if(p.lift&&accessible(liftAt(p.x,p.z,2.04),s))instruction=(hasTouch?'':'V  ·  ')+liftTitle(p)
  else if(d<3.5)instruction=(hasTouch?'줍기':'E')+'  ·  '+gear[item.type][0]
  else if(ready)instruction=(hasTouch?'':'F  ·  ')+vehicleSpec(car).label+(car.driver?' 빼앗기':' 탑승')
  else if(!p.gear||p.capacity&&!p.ammo&&!p.reserve){
   if(p.gear)instruction='새 장비를 찾아보세요'
   let closest=null,distance=guidanceDistance
   for(const item of data.loot){
    if(!GEAR[item.type]||item.unlock>s.time||!item.ammo&&!item.reserve)continue
    const m=range(p,item)
    if(m<=distance){closest=item;distance=m}
   }
   if(closest){
    const g=closest,angle=wrap(Math.atan2(g.x-p.x,p.z-g.z)-p.a)
    const floor=floorOf(g)===floorOf(p)?'':floorLabel(g)+' · '
    const bearing=dist(p,g)<1&&floor?(g.y>p.y?'▲':'▼'):Math.abs(angle)<.44?'↑':Math.abs(angle)>2.6?'↶':angle>0?'→':'←'
    instruction=bearing+'  '+floor+gear[g.type][0]+'   '+Math.ceil(distance)+' m'
   }
  }
  $('fire').hidden=!!p.carry
  if(p.carry)for(const id of ['take','heal','aim','car','reload','lift'])$(id).hidden=true
  if(p.hp+p.shield<previousHP){
   damagedUntil=now+255
  }
  previousHP=p.hp+p.shield
 }
 let lastTrigger
 for(const e of s.effects){
  if(seen.has(e.id))continue
  seen.add(e.id)
  if(e.type==='down'||e.headshot||e.type==='revive'){
   const line=document.createElement('div')
   const who=slot=>{
    const player=s.players.find(o=>o.slot===slot)||{slot}
    const el=document.createElement('b')
    el.style.setProperty('--seat',tint(player))
    el.textContent=seatLabel(player,5)
    return el
   }
   const cause={bus:'폭주 버스',flood:'침수',strike:'폭격',collapse:'건물 붕괴',fall:'추락'}[e.reason]||(e.slot===0?'폭격':'')
   if(e.type==='revive'){
    line.append(who(e.slot),'  부활')
    line.className='revived'
    if(e.slot===owner?.slot)toast('부활 완료  ·  3초간 보호',1500)
   }else if(cause){
    line.append(who(e.target||e.slot),'  ·  '+cause)
   }else line.append(who(e.slot),e.headshot?'  헤드샷  ':'   KO   ',who(e.target))
   if(e.type==='down'&&returning(s.players.find(n=>n.slot===(e.target||e.slot))))line.append('  ·  부활 대기')
   if(e.headshot)line.className='critical'
   $('feed').prepend(line);setTimeout(()=>line.remove(),4700)
   while($('feed').childElementCount>4)$('feed').lastChild.remove()
  }
  if(e.slot===p.slot){
   if(playing&&e.type==='skill'){
    const ability=SKILLS.find(q=>q.id===e.ability)
    if(ability)toast(ability.name+'  ·  '+(e.effect||ability.description),1550)
   }
   const msg={heal:'HP 회복',car:p.car?'탈것 탑승':'하차',take:(gear[e.item]?.[0]||'장비')+' 획득',lift:floorLabel(p)+' 도착',fall:'낙하 피해  −'+e.damage+' HP'}
   if(!hide&&msg[e.type])toast(msg[e.type],950)
   if(e.target&&e.target!==p.slot||e.car&&GEAR[e.type])hitUntil=now+170
   // A burst or arc can tag multiple players with a single cast.
   if(!hide&&e.headshot)toast('헤드샷!',850)
   else if(e.healed)toast('체력 +'+e.healed,660)
   if(GEAR[e.type]){
    if(lastTrigger===e.time)continue
    lastTrigger=e.time
   }
   if(e.type===(p.gear||'punch')&&!p.car&&!$('controls').hidden){
    const ring=$('fire').querySelector('i')
    const delay=(GEAR[e.type]?.delay??PUNCH_DELAY)*1000
    ring?.animate([{opacity:1,transform:'scale(.8)'},{opacity:0,transform:'scale(1.23)'}],delay)
   }
  }
 }
 if(now>expires)say($('toast'),'')
 $('vitals').classList.toggle('hurt',playing&&now<damagedUntil)
 $('damage').style.opacity=playing&&now<damagedUntil?'.75':'0'
 $('cross').classList.toggle('hit',now<hitUntil)
 say($('hint'),instruction)
 if($('ribbon').hidden&&mode!=='grid')return
 for(const n of s.players){
  const car=carFor(n,s),motor=car?vehicleSpec(car).label+' '+Math.ceil(car.hp??100)+' HP':''
  const back=returning(n),statusText=back?'부활 '+returnIn(n,s)+'초':n.alive?n.hp+' HP':'OUT'
  const b=$('p'+n.slot)
  if(b){
   const current=!hide&&p.slot===n.slot
   if(crowded){
    const title=seatLabel(n)+' · '+statusText
    if(b.title!==title)b.title=title
    if(current&&!b.classList.contains('current'))b.scrollIntoView({inline:'nearest',block:'nearest'})
   }
   b.classList.toggle('out',!inMatch(n));b.classList.toggle('current',current)
   b.classList.toggle('returning',back)
   say(b.querySelector('small'),statusText)
   b.querySelector('i').style.width=healthPercent(n.hp)+'%'
   b.style.setProperty('--health',healthColor(n.hp))
   let status=b.querySelector('em')
   if(motor&&!status)status=b.appendChild(document.createElement('em'))
   if(status)say(status,motor)
  }
  const cell=$('g'+n.slot)
  if(cell){
   if(crowded){
    if(b&&cell.title!==b.title)cell.title=b.title
    say(cell.querySelector('b'),seatCode(n))
   }
   cell.classList.toggle('gone',!inMatch(n))
   cell.classList.toggle('returning',back)
   cell.style.setProperty('--health',healthColor(n.hp))
   cell.style.setProperty('--fill',healthPercent(n.hp)+'%')
   say(cell.querySelector('small'),statusText+(!inMatch(n)?'  #'+n.rank:''))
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
  // The persistent edge belongs to the local player. Directional flashes
  // still use the short-lived incoming ring above it, even while scoped.
  const danger=$('danger')
  const hp=p?.alive&&s.phase==='playing'&&!s.wait?p.hp:MAX_HP
  if(danger.dataset.hp!==String(hp)){
   danger.dataset.hp=String(hp)
   danger.hidden=hp>=MAX_HP||hp<=0
  }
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
