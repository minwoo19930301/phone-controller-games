// Five lines through a gate. Every driver has one slot, so a packed grid gets a fair pickup.
export const ITEMS={
 turbo:{label:'터보',detail:'순간 가속',color:'#ff9b38',path:'M5 8l8 8-8 8m12-16 8 8-8 8'},
 shield:{label:'실드',detail:'방해 1회 방어',color:'#60e5ff',path:'M16 3 27 7v7c0 7-6 12-11 15C11 26 5 21 5 14V7zM11 15l4 4 6-7'},
 foam:{label:'버블',detail:'뒤에 거품 남기기',color:'#cc8fff',path:'M15 9a5 5 0 1 0 10 0 5 5 0 1 0-10 0M4 20a7 7 0 1 0 14 0 7 7 0 1 0-14 0M22 23a3 3 0 1 0 6 0 3 3 0 1 0-6 0'},
 pulse:{label:'펄스',detail:'앞차 감속',color:'#ff567c',path:'M3 17h6l4-12 6 22 4-10h6'}
}
export function emblem(item){
 const path=ITEMS[item]?.path||'M5 10l11-6 11 6v12l-11 6-11-6zM5 10l11 6 11-6M16 16v12'
 return '<svg aria-hidden="true" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/></svg>'
}
export const gates=[78,433,710,1030,1370,1660,1910,2315,2510,2732,2970,3210,3490,3740,3990]
const deck=['foam','pulse','turbo','shield']
export const column=(lane,width)=>lane*width*.375
export const prize=(gate,lane)=>deck[(gate+lane+2)%4]
export const progress=(p,length)=>(p.lap-1)*length+p.d

export function collect(p,previous){
 if(p.item||p.done||p.d<previous)return
 const n=gates.findIndex(d=>previous<d&&p.d>=d)
 if(n<0)return
 const width=p.road.at(gates[n]).w
 if(Math.abs(p.offset)>width*.95)return
 const lane=Math.round(p.offset/column(1,width))
 p.item=prize(n,lane)
 p.autoDelay=.65+(p.slot%4)*.18
 p.pickup=.4
}
function disrupt(p,type){
 if(p.shield>0){
  p.shield=0;p.blocked=.95
  return
 }
 p.slow=type==='pulse'?1.35:1.8
 p.effect=type
 p.speed*=.81
 p.boost=0
}
export function activate(p,cars,patches,length){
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
 }else if(item==='pulse'){
  let target=null,gap=Infinity
  for(const q of cars){
   const delta=progress(q,length)-progress(p,length)
   if(q!==p&&!q.done&&delta>0&&delta<gap){gap=delta;target=q}
  }
  if(target){disrupt(target,item);p.pulse=.55}
  else p.boost=Math.max(p.boost,1.15)
 }else return false
 p.item=''
 return true
}
export function updatePatches(patches,cars,dt,length){
 for(let i=patches.length-1;i>=0;i--){
  const patch=patches[i]
  patch.life-=dt
  if(patch.life<=0){patches.splice(i,1);continue}
  for(const p of cars){
   if(p===patch.owner||p.done||Math.abs(p.offset-patch.offset)>2.15)continue
   const delta=(p.d-patch.d+length*1.5)%length-length*.5
   if(Math.abs(delta)>1.65)continue
   disrupt(p,'foam')
   patches.splice(i,1)
   break
  }
 }
}
