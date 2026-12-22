// The big screen owns one machine. Phones submit direction and a single drop,
// never a prize, a position or a score.
export const WIDTH=11,DEPTH=5.5,COLS=10,ROWS=5,REACH=.59
export const toys=[
 {id:'bun',name:'딸기 토끼',body:'#ff99b9',detail:'#fff0db',points:100},
 {id:'bear',name:'쿠키 곰',body:'#d99158',detail:'#ffdda2',points:100},
 {id:'duck',name:'레몬 오리',body:'#ffcf46',detail:'#ff883b',points:100},
 {id:'kitty',name:'포도 고양이',body:'#aea0f6',detail:'#f9ebff',points:100},
 {id:'frog',name:'멜론 개구리',body:'#78dcaa',detail:'#daf7a6',points:100},
 {id:'panda',name:'블루 판다',body:'#e8f7ff',detail:'#354d7a',points:150},
 {id:'star',name:'왕관 곰',body:'#ffb019',detail:'#fff4b8',points:300},
]
export const durations=[60,90,120]
export const clamp=(n,a,b)=>Math.max(a,Math.min(b,n))
export const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
const round=n=>Math.round(n*100)/100
export const motion={grip:.55,lift:.79,carry:1.24,fall:1.89,win:2.2,release:2.36,end:2.9}
export const holeX=x=>x<0?-4.35:4.35
export const holeZ=DEPTH/2+.57
export function nearest(toys,p){
 let best=REACH,target=null
 for(const t of toys){
  if(!t||t.held||t.hidden)continue
  const d=distance(t,p)
  if(d<=best){best=d;target=t}
 }
 return target
}

export function machine(slots,duration=90,seed=Date.now()){
 let rng=seed>>>0
 const rand=()=>(rng=(Math.imul(rng,1664525)+1013904223)>>>0)/4294967296
 const players=new Map(),prizes=[],events=[]
 let clock=0,version=0,over=false
 function refill(i){
  const r=Math.floor(i/COLS),c=i%COLS
  const specials=prizes.filter(t=>t.kind===6&&!t.hidden).length
  const kind=specials<3&&((!clock&&[7,22,46].includes(i))||(clock&&rand()<.17))?6:Math.floor(rand()*6)
  prizes[i]={id:i,x:round((c+.5)*WIDTH/COLS-WIDTH/2+(rand()-.5)*.19),
   z:round((r+.5)*DEPTH/ROWS-DEPTH/2+(rand()-.5)*.16),kind,rotation:round((rand()-.5)*1.15),born:clock}
  version++
 }
 for(let i=0;i<ROWS*COLS;i++)refill(i)
 // 판 중간에 들어온 사람도 같은 방식으로 다음 시작 자리를 받습니다.
 function add(slot){
  if(over||players.has(slot))return false
  const p=prizes[(players.size*17+14)%prizes.length]
  players.set(slot,{slot,x:p.x,z:p.z,score:0,count:0,dx:0,dz:0,vx:0,vz:0,last:clock,grab:null})
  return true
 }
 slots.forEach(add)
 function move(slot,x=0,z=0){
  const p=players.get(slot)
  if(!p||over||clock>=duration||!Number.isFinite(x)||!Number.isFinite(z))return
  const m=Math.max(1,Math.hypot(x,z))
  p.dx=x/m;p.dz=z/m;p.last=clock
 }
 function drop(slot){
  const p=players.get(slot)
  if(!p||p.grab||clock>=duration||over)return false
  p.vx=p.vz=p.dx=p.dz=0
  p.grab={at:clock,prize:null,claimed:false,scored:false}
  events.push({type:'down',slot})
  return true
 }
 function tick(dt){
  clock+=dt
  for(const t of prizes)if(t.hidden&&clock>=t.respawn)refill(t.id)
  const closing=[]
  for(const p of players.values()){
   const g=p.grab
   if(g){
    if(!g.claimed&&clock-g.at>=motion.grip)closing.push(p)
    continue
   }
   if(clock>=duration)continue
   if(clock-p.last>.32)p.dx=p.dz=0
   const a=1-Math.exp(-dt*24)
   p.vx+=(p.dx*3.38-p.vx)*a;p.vz+=(p.dz*3.38-p.vz)*a
   p.x=clamp(p.x+p.vx*dt,-WIDTH/2+.31,WIDTH/2-.31)
   p.z=clamp(p.z+p.vz*dt,-DEPTH/2+.31,DEPTH/2-.31)
  }
  // Two claws can close on the same toy in the same simulation step. The
  // nearest centre wins. Break exact ties independently of seat number.
  const attempts=closing.map(p=>{
   const toy=nearest(prizes,p)
   return {p,toy,d:toy?distance(toy,p):Infinity,tie:rand()}
  })
  for(const {p,toy} of attempts.sort((a,b)=>a.d-b.d||a.tie-b.tie)){
   p.grab.claimed=true
   if(toy&&!toy.held){
    toy.held=p.slot;p.grab.prize=toy;version++
    events.push({type:'grip',slot:p.slot,kind:toy.kind})
   }else events.push({type:'miss',slot:p.slot})
  }
  for(const p of players.values()){
   const g=p.grab
   if(!g)continue
   const t=clock-g.at
   if(g.prize&&!g.scored&&t>=motion.win){
    const toy=g.prize,value=toys[toy.kind].points
    p.score+=value;p.count++;g.scored=true
    toy.hidden=true;toy.held=0;toy.respawn=clock+.75;version++
    events.push({type:'win',slot:p.slot,kind:toy.kind,value})
   }
   if(t>=(g.prize?motion.end:motion.carry))p.grab=null
  }
  if(clock>=duration&&![...players.values()].some(p=>p.grab))over=true
 }
 function step(dt){
  if(!(dt>0&&Number.isFinite(dt)))return
  const frames=Math.ceil(Math.min(dt,duration+4)*60)
  for(let i=0;i<frames&&!over;i++)tick(Math.min(dt,duration+4)/frames)
 }
 function frame(){
  return {left:Math.max(0,round(duration-clock)),v:version,
   p:[...players.values()].map(p=>[p.slot,round(p.x),round(p.z),p.score,p.count,p.grab?round(clock-p.grab.at):-1,p.grab?.prize?.id??-1])}
 }
 return {players,prizes,events,add,move,drop,step,frame,get time(){return clock},get version(){return version},get over(){return over}}
}
