// The phone URL is authoritative even with a keyboard or a Bluetooth mouse.
const browser=typeof window!=='undefined'
const nav=browser?window.navigator:{}
export const phone=browser&&location.pathname.startsWith('/play/')
export const mobile=phone||browser&&matchMedia('(pointer:coarse)').matches&&Math.min(innerWidth,innerHeight)<900

// Be conservative with long-lived textures on unknown hardware. A missing
// memory hint (notably on iOS) says nothing about screen fill rate, though.
export function limitedDevice(memory,cores){
 return !(memory>4&&cores>4)
}
export function initialLevel(memory,cores){
 if(memory>0&&memory<=2)return 0
 if(memory>0&&memory<=4||cores>0&&cores<=2)return 1
 return limitedDevice(memory,cores)?2:3
}
const key='seoul-mobile-safe',preference='seoul-graphics-saving'
function readSafe(){
 try{return browser&&sessionStorage.getItem(key)==='1'}catch{return false}
}
export function rememberLoss(){
 try{if(mobile)sessionStorage.setItem(key,'1')}catch{}
}
export const recovering=mobile&&readSafe()
function readMode(){
 try{
  const saved=phone&&localStorage.getItem(preference)
  if(saved==='1')return 'saving'
  if(saved==='high')return 'high'
 }catch{}
 return 'auto'
}
const preferred=readMode()
export const lean=mobile&&(preferred==='saving'||recovering||limitedDevice(nav.deviceMemory,nav.hardwareConcurrency))

// Only the WebGL store scales. UI, type and input remain in CSS pixels.
const profiles=[
 {pixels:225000,dpr:.85,fps:24,slow:Infinity,stable:32},
 {pixels:540000,dpr:1.36,fps:30,slow:56,stable:27},
 {pixels:860000,dpr:1.75,fps:30,slow:41,stable:23},
 {pixels:1240000,dpr:2,fps:45,slow:34,stable:0},
 {pixels:1560000,dpr:2.25,fps:45}
]
export function resolution(width,height,deviceRatio,level,views=1){
 const cfg=profiles[level]
 const cap=cfg?.pixels??(views>=5?1570000:2220000)
 return Math.min(deviceRatio||1,cfg?.dpr??1.65,Math.sqrt(cap/Math.max(1,width*height)))
}

// Measure RAF independently from the draw cap. Require sustained misses,
// discount shader compilation spikes, then allow a slower, one-step recovery.
// Avoid repeated reallocations when a device is just below the next tier.
export function frameBudget(start=-1){
 let auto=start,level=start,mode='auto',safe=false
 let previous,deadline,span=0,frames=0,slow=0,stable=0
 let pace=30,windowMs=0,ticks=0,retryAt=0
 const ceiling=start>0?Math.min(3,start+1):start
 const high=start===0?1:start===1?2:4
 function reset(){
  previous=deadline=undefined
  pace=30;windowMs=ticks=retryAt=0
  span=frames=slow=stable=0
 }
 function select(next){
  if(start<0||safe||!['auto','saving','high'].includes(next))return
  mode=next
  level=mode==='saving'?0:mode==='high'?high:auto
  reset()
 }
 function lower(){
  safe=true;mode='saving';level=start<0?2:0;reset()
 }
 function sample(delta){
  span+=Math.min(120,delta);frames++
  if(span<1000)return
  const avg=span/frames
  slow=avg>profiles[level].slow?slow+1:0
  stable=avg<profiles[level].stable?stable+1:0
  span=frames=0
  if(slow>=(level===1?8:5))auto--
  else if(stable>=14&&auto<ceiling)auto++
  if(auto!==level){
   level=auto
   slow=stable=0
  }
 }
 // 45 fps on a 60 Hz screen alternates 16 and 33 ms steps. For the
 // player's chase camera, start at an even 30 and only increase when RAF
 // sustains a full second of headroom. Leave memory and pixel caps intact.
 function soloRate(now,delta){
  windowMs+=delta;ticks++
  if(windowMs>=1000){
   const hz=1000*ticks/windowMs
   windowMs=ticks=0
   const target=hz>=86&&hz<=94?45:hz>=57?60:30
   if(target===30&&pace>30)retryAt=now+10000
   if(now>=retryAt)pace=target
   else pace=30
  }
  return pace
 }
 function draw(now,playing,view){
  if(level<0&&(!view||playing&&view!=='grid'&&view!=='broadcast'))return true
  const delta=now-previous
  previous=now
  if(!(delta>0)||delta>1200){
   reset();previous=deadline=now
  }else if(playing&&mode==='auto'&&ceiling>0)sample(delta)
  else span=frames=slow=stable=0
  let rate=playing?(profiles[level]?.fps??45):20
  if(playing&&view==='solo'&&level>=3&&delta>0&&delta<=1200)rate=soloRate(now,delta)
  else {windowMs=ticks=0;pace=30}
  if(now+.65<deadline)return false
  const interval=1000/rate
  deadline=Math.max(now-interval*.83,deadline)+interval
  return true
 }
 return {draw,reset,select,lower,get level(){return level},get mode(){return mode},get safe(){return safe}}
}
export const budget=frameBudget(mobile?initialLevel(nav.deviceMemory,nav.hardwareConcurrency):-1)
if(recovering)budget.lower()
else budget.select(preferred)

export function setQuality(mode){
 budget.select(mode)
 if(budget.safe||!phone)return
 try{localStorage.setItem(preference,budget.mode==='saving'?'1':budget.mode)}catch{}
}
