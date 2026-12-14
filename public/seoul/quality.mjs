// The phone URL is authoritative even with a keyboard or a Bluetooth mouse.
const browser=typeof window!=='undefined'
const nav=browser?window.navigator:{}
export const phone=browser&&location.pathname.startsWith('/play/')
export const mobile=phone||browser&&matchMedia('(pointer:coarse)').matches&&Math.min(innerWidth,innerHeight)<900
export function limitedDevice(memory,cores){
 return !(memory>4&&cores>4)
}
const key='seoul-mobile-safe'
function readSafe(){
 try{return browser&&sessionStorage.getItem(key)==='1'}catch{return false}
}
export function rememberLoss(){
 try{if(mobile)sessionStorage.setItem(key,'1')}catch{}
}
export const recovering=mobile&&readSafe()
const preference='seoul-graphics-saving'
let saving=false
try{saving=phone&&localStorage.getItem(preference)==='1'}catch{}
export const lean=mobile&&(saving||recovering||limitedDevice(nav.deviceMemory,nav.hardwareConcurrency))

// These limits apply to the WebGL backing store. UI, text and touch coordinates
// always use the full CSS viewport, including portrait-locked landscape play.
const profiles=[
 {pixels:225000,dpr:.85,fps:24},
 {pixels:390000,dpr:1.12,fps:30},
 {pixels:720000,dpr:1.55,fps:45}
]
export function resolution(width,height,deviceRatio,level,views=1){
 const cfg=profiles[level]
 const cap=cfg?.pixels??(views>=5?1570000:2220000)
 return Math.min(deviceRatio||1,cfg?.dpr??1.65,Math.sqrt(cap/Math.max(1,width*height)))
}

// Evaluate the actual animation frame cadence, including missed refreshes,
// independently of the intentionally capped draw cadence. Degrade at most
// one step per interval. Avoid allocating larger buffers again during play.
export function frameBudget(start=-1){
 let ceiling=start,level=start,manual=false,previous,deadline,span=0,frames=0
 function reset(){
  previous=deadline=undefined;span=frames=0
 }
 function save(value){
  manual=value
  level=manual?0:ceiling
  reset()
 }
 function lower(){
  ceiling=level=0;reset()
 }
 function draw(now,playing){
  if(level<0)return true
  const delta=now-previous
  previous=now
  if(!(delta>0)||delta>1200){
   deadline=now;span=frames=0
  }else if(playing&&level>0){
   span+=delta;frames++
   if(span>=2600){
    if(span/frames>(level===2?30:44)){
     ceiling=--level;deadline=now
    }
    span=frames=0
   }
  }else span=frames=0
  if(now+.65<deadline)return false
  const interval=1000/(playing?profiles[level].fps:20)
  deadline=Math.max(now-interval*.83,deadline)+interval
  return true
 }
 return {draw,reset,save,lower,get level(){return level},get manual(){return manual}}
}
export const budget=frameBudget(!mobile?-1:recovering||nav.deviceMemory<=2?0:limitedDevice(nav.deviceMemory,nav.hardwareConcurrency)?1:2)

export function toggleSaving(){
 budget.save(!budget.manual)
 try{localStorage.setItem(preference,budget.manual?'1':'0')}catch{}
}
if(saving)budget.save(true)
