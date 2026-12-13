// Five lines through a gate. Every driver has one slot, so a packed grid gets a fair pickup.
export const ITEMS={
 turbo:{label:'터보',detail:'순간 가속',color:'#ff9b38',path:'M5 8l8 8-8 8m12-16 8 8-8 8'},
 shield:{label:'실드',detail:'방해 1회 방어',color:'#60e5ff',path:'M16 3 27 7v7c0 7-6 12-11 15C11 26 5 21 5 14V7zM11 15l4 4 6-7'},
 foam:{label:'버블',detail:'뒤에 거품 남기기',color:'#cc8fff',path:'M15 9a5 5 0 1 0 10 0 5 5 0 1 0-10 0M4 20a7 7 0 1 0 14 0 7 7 0 1 0-14 0M22 23a3 3 0 1 0 6 0 3 3 0 1 0-6 0'},
 pulse:{label:'펄스',detail:'앞차 감속',color:'#ff567c',path:'M3 17h6l4-12 6 22 4-10h6'},
 bolt:{label:'번개',detail:'선두 상대 감속',color:'#ffe34d',path:'M19 3 6 18h9l-2 11 13-16h-9z'},
 magnet:{label:'자석',detail:'앞차의 속도 흡수',color:'#ff76de',path:'M5 5h7v12a4 4 0 0 0 8 0V5h7v12a11 11 0 0 1-22 0zM5 11h7m8 0h7'},
 wave:{label:'파도',detail:'주변 35m 모두 감속',color:'#639dff',path:'M4 10q3-5 8 0t8 0q4-5 8 0M4 17q3-5 8 0t8 0q4-5 8 0M4 24q3-5 8 0t8 0q4-5 8 0'},
 gust:{label:'역풍',detail:'가까운 뒤차 둘 감속',color:'#6dffa4',path:'M5 11h11a4 4 0 1 0-4-4M3 17h21a4 4 0 1 0-4-4M7 23h10a3 3 0 1 1-3 3'}
}
export function emblem(item){
 const path=ITEMS[item]?.path||'M5 10l11-6 11 6v12l-11 6-11-6zM5 10l11 6 11-6M16 16v12'
 return '<svg aria-hidden="true" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/></svg>'
}
export const gates=[78,433,710,1030,1370,1660,1910,2315,2510,2732,2970,3210,3490,3740,3990]
// Rotate five choices across the road. Even a driver who stays in one lane sees all eight.
const decks=gates.map((_,n)=>[
 n%2?'magnet':'pulse','shield',n%4<2?'gust':'foam',n%8<4?'bolt':'wave','turbo'
])
export const column=(lane,width)=>lane*width*.375
// Offset each driver's display and pickup together so a pack on the racing line
// can counterattack instead of everyone drawing the same item at once.
export const prize=(gate,lane,slot=1)=>decks[gate][(gate+lane+2+(slot-1)%5)%5]
export const progress=(p,length)=>(p.lap-1)*length+p.d

export function collect(p,previous){
 if(p.item||p.done||p.d<previous)return
 const n=gates.findIndex(d=>previous<d&&p.d>=d)
 if(n<0)return
 const width=p.road.at(gates[n]).w
 if(Math.abs(p.offset)>width*.95)return
 const lane=Math.max(-2,Math.min(2,Math.round(p.offset/column(1,width))))
 p.item=prize(n,lane,p.slot)
 p.autoDelay=.65+(p.slot%4)*.18
 p.pickup=.4
}
const hits={
 foam:{duration:1.8,loss:.19},pulse:{duration:1.35,loss:.19},
 bolt:{duration:1.55,loss:.24},magnet:{duration:.95,loss:.1},
 wave:{duration:1.05,loss:.12},gust:{duration:1.15,loss:.13}
}
function disrupt(source,target,item,onHit){
 const blocked=target.shield>0
 if(blocked){
  target.shield=0;target.blocked=.95
 }else{
  const hit=hits[item]
  // Several drivers can use the same gate at once. Refresh drag without stacking speed cuts.
  if(!target.slow)target.speed*=1-hit.loss
  target.slow=Math.max(target.slow,hit.duration)
  target.effect=item
  target.boost=0;target.driftBoost=0;target.blocked=0
  if(item==='magnet'){
   source.boost=Math.max(source.boost,1.4)
   source.slow=0
  }
 }
 onHit?.(source,target,item,blocked)
}
function targets(p,cars,item,length){
 const here=progress(p,length),gap=q=>progress(q,length)-here
 const rivals=cars.filter(q=>q!==p&&!q.done)
 if(item==='wave')return rivals.filter(q=>Math.abs(gap(q))<=35)
 rivals.sort((a,b)=>gap(b)-gap(a))
 if(item==='bolt')return rivals.slice(0,1)
 if(item==='gust')return rivals.filter(q=>gap(q)<0).slice(0,2)
 return rivals.filter(q=>gap(q)>0).slice(-1)
}
export function activate(p,cars,patches,length,onHit){
 if(!p.item||p.done)return false
 const item=p.item
 if(item==='turbo'){
  p.boost=Math.max(p.boost,2.4)
  p.slow=0
 }else if(item==='shield'){
  p.shield=8
  p.slow=0
 }else if(item==='foam'){
  // Drop behind the rear axle. A patch is spent by the first other driver to cross it.
  patches.push({owner:p,d:(p.d-4+length)%length,offset:p.offset,life:8})
 }else if(Object.hasOwn(hits,item)){
  const victims=targets(p,cars,item,length)
  if(victims.length){
   p.pulse=.55;p.cast=item
   for(const target of victims)disrupt(p,target,item,onHit)
  }else{
   p.boost=Math.max(p.boost,1.15)
   p.slow=0
  }
 }else return false
 p.item=''
 return true
}
export function updatePatches(patches,cars,dt,length,onHit){
 for(let i=patches.length-1;i>=0;i--){
  const patch=patches[i]
  patch.life-=dt
  if(patch.life<=0){patches.splice(i,1);continue}
  for(const p of cars){
   if(p===patch.owner||p.done||Math.abs(p.offset-patch.offset)>2.15)continue
   const delta=(p.d-patch.d+length*1.5)%length-length*.5
   if(Math.abs(delta)>1.65)continue
   disrupt(patch.owner,p,'foam',onHit)
   patches.splice(i,1)
   break
  }
 }
}
