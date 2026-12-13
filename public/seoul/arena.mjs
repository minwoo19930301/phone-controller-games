// Room-local simulation. Controllers only submit axes and actions, never positions,
// inventories, scores or claimed hits. Positive X is east, camera yaw zero is north.
import { district, Driver, clamp, dist, wrap, vehicleBody as carBody, vehicleKind } from './drive.mjs'
import { makeCover } from './ruin-layout.mjs'
import {itemActions,sizeOf} from './item-actions.mjs'
import {cityEvents,drawDeck} from './city-events.mjs'
import {ITEMS,SKILLS,isItem,inSmoke} from './powers.mjs'
import {actions,active,hidden,reveal,status} from './animal-actions.mjs'
import {createSkyfall} from './skyfall.mjs'
import { BUILDINGS, buildingAt, liftAt, groundY, floorY, levelHit, sightBlocked } from './levels.mjs'

export const BOUNDS = Object.freeze({ minX:-70, maxX:78, minZ:36, maxZ:640 })
export const MAX_HP=3
export const SPEED = Object.freeze({ walk:2.45, jog:4.95, run:8.35 })
export const GEAR = Object.freeze({
  spark: { name:'불꽃 분사기', range:18, power:9, delay:.14, arc:.86, count:3 },
  prism: { name:'빛의 석궁', range:80, power:39, delay:.99, arc:.31, count:1 },
  pulse: { name:'파동구', range:41, power:23, delay:.46, arc:.52, count:1 },
  frost: { name:'서리 고리', range:27, power:19, delay:.65, arc:Math.PI, count:10 },
  arc: { name:'번개 부채', range:36, power:26, delay:.62, arc:.47, count:3, jump:12 },
  gravity: { name:'중력 구슬', range:46, power:32, delay:.89, arc:.41, count:10, radius:6.5 },
  star: { name:'별빛 왕관', range:29, power:20, delay:.54, arc:.72, count:5 },
  aurora: { name:'극광 저격기', range:55, focusedRange:132, zoom:4, power:64, delay:1.65, arc:.072, count:1 },
  bloom: { name:'생명 연꽃', range:25, power:15, delay:.39, arc:.61, count:1 }
})
const { sin, cos, hypot, abs, min, max, round, PI } = Math
const maps = new WeakMap()
const keys = Object.keys(GEAR)
const steering = v => typeof v === 'number' && Number.isFinite(v) ? clamp(v,-1,1) : 0
const cents = n => round(n*100)/100
const bearing = (from,to) => Math.atan2(to.x-from.x,from.z-to.z)
const outside = (x,z,r=0) => x-r<BOUNDS.minX || x+r>BOUNDS.maxX || z-r<BOUNDS.minZ || z+r>BOUNDS.maxZ
const within = (a,b,r) => abs(a.x-b.x)<=r && abs(a.z-b.z)<=r && dist(a,b)<=r
const box = (x,z,b,r) => abs(x-b.x)<b.w/2+r && abs(z-b.z)<b.d/2+r
const closeHeight=(a,b,dy=1.25)=>abs((a.y||0)-(b.y||0))<dy
const sameTeam=(p,q)=>!!p?.team && p.team===q?.team
const precision = a=>round(a*10000)/10000
// Team order is independent of join timing. Missing human seats are filled last.
export function teamFor(slot,slots,teams){
  if(!teams)return null
  const group=new Set(slots)
  const ids=Array.from({length:10},(_,i)=>i+1)
  const order=ids.filter(s=>group.has(s)).concat(ids.filter(s=>!group.has(s)))
  return order.indexOf(slot)%2===0?'A':'B'
}
const capacities={spark:22,prism:6,pulse:10,frost:5,arc:6,gravity:5,star:8,aurora:4,bloom:9}
const start = [
  [36,132,0], [15,89,2.7], [40,242,3.1], [0,284,.77], [26,389,-.3],
  [8,438,3.1], [12,586,.4], [35,503,-1.2], [49,187,-2.5], [-25,80,1.44]
]
const parking = [[36,119],[24,222],[42,284],[31,373],[42,455],[32,516],[31,586]]
const supplies = [
  [-35,102],[6,66],[41,63],[61,104],[20,145],[-31,169],[11,183],[28,194],[49,209],
  [-3,219],[10,233],[33,255],[55,267],[10,278],[25,294],[64,306],[-2,314],[46,324],
  [18,340],[-2,362],[27,366],[48,381],[13,396],[2,407],[35,426],[47,451],
  [-5,471],[33,483],[56,492],[3,510],[21,534],[38,564],[-5,582],[46,605],[17,622]
]
export function createArena(plan, slots, {bots=true, seed=Math.floor(Math.random()*4294967296), teams=false, starts, pickups, respawns=1, avatars=[]}={}) {
  if (!maps.has(plan)) maps.set(plan,district(plan))
  const map=maps.get(plan)
  let randomState=seed>>>0
  const rand=()=> (randomState=(Math.imul(1664525,randomState)+1013904223)>>>0)/4294967296
  const humans=new Set(slots.filter(s=>Number.isInteger(s)&&s>=1&&s<=10))
  const players=[], loot=[], cover=makeCover(plan,map), effects=[]
  const shuffle=list=>{
    for(let i=list.length-1;i>0;i--){
      const at=Math.floor(rand()*(i+1))
      ;[list[i],list[at]]=[list[at],list[i]]
    }
    return list
  }
  // Scripted practice encounters keep their authored positions. Live games
  // draw new seats and parking places from the same seed on every round.
  const authored=!!(starts||pickups)
  const cars=[],smokes=[],fields=[],changedCover=new Set()
  function addField(type,p,at,duration,r,extra){
    const field={id:nextId++,type,slot:p.slot,x:p.x,z:p.z,y:p.y,r,at,until:at+duration,...extra}
    fields.push(field)
    return field
  }
  let time=0, winner=null, winnerTeam=null, phase='playing', nextId=1
  const sky=createSkyfall(seed,BOUNDS),collapsed=new Map()
  let refillAt=0,reissued=false,lastImpact=-1
  const refillSites=[]

  const covered=(x,z,r,y)=>{
    const hit=b=>box(x,z,b,r)&&y<(b.y||0)+b.h&&y+1.55>(b.y||0)
    return cover.some(hit)||fields.some(f=>f.type==='wall'&&hit(f))
  }
  const solid=(x,z,r,y=0,vehicle=false)=>outside(x,z,r)||
    (levelHit(x,z,r,y,vehicle,collapsed)??map.hit(x,z,r))||covered(x,z,r,y)
  const floor=(x,z,r=.4,y=0)=>!solid(x,z,r,y)&&!(y>1&&collapsed.has(buildingAt(x,z)?.id))&&!cars.some(c=>abs(c.y-y)<1.65&&carBody(x,z,c,r))
  const traffic={area:map.area,hit:(x,z,r,c)=>solid(x,z,r,c?.y||0,true),actors:[]}
  function place(type,x,z,y=0,charges){
    const item={id:nextId++,type,x:cents(x),z:cents(z),y:cents(y)}
    if(GEAR[type])Object.assign(item,charges||{ammo:capacities[type],reserve:capacities[type]})
    loot.push(item)
    return item
  }
  function park(x,z,a){
    const id=cars.length+1
    cars.push({id,x,z,y:groundY(x,z),kind:vehicleKind(id-1),a,speed:0,hp:100,driver:null,lock:0,bumpAt:0})
  }
  const spawns=starts|| (authored?start:shuffle(start.slice()).map(([x,z,a])=>{
    // Slide within the protected spawn corridor without facing a solid wall.
    const back=rand()*2.5
    const u=cents(x-sin(a)*back),v=cents(z+cos(a)*back)
    for(let i=0;i<=7;i+=.5){
      const tx=u+i*sin(a),tz=v-i*cos(a)
      if(solid(tx,tz,.5,0)||covered(tx,tz,1.08,0))return [x,z,a]
    }
    const sides=new Set()
    for(const b of cover){
      const dx=b.x-u,dz=b.z-v,f=dx*sin(a)-dz*cos(a),r=dx*cos(a)+dz*sin(a)
      if(f>0&&abs(r)<f*1.2&&hypot(dx,dz)<20)sides.add(Math.sign(r))
    }
    return sides.size===2?[u,v,a]:[x,z,a]
  }))
  if(authored)parking.forEach(([x,z],i)=>park(x,z,i%2?PI-.028:-.028))
  else {
    // Leave an uninterrupted through lane, including both tunnel entrances.
    // Test the long van footprint even for the smaller vehicles.
    const available=(x,z)=>{
      if(cars.some(c=>within(c,{x,z},10))||covered(x,z,3.2,0))return false
      if(start.some(([sx,sz])=>hypot(sx-x,sz-z)<12))return false
      for(const dz of [-2.7,-1.5,0,1.5,2.7]){
        if(solid(x,z+dz,1.24,0,true)||groundY(x,z+dz)!==0)return false
      }
      return true
    }
    const bands=Array.from({length:16},(_,i)=>72+34*i)
    const spots=z=>shuffle([-10,-7,-4.8,5.2,8,10.5].flatMap(dx=>
      [-12,-6,0,6,12].map(dz=>[cents(26+.027*(z+dz)+dx),z+dz])))
    const addOne=z=>{
      const next=spots(z).find(([x,v])=>available(x,v))
      if(next)park(...next,(rand()<.5?PI:0)-.028+(rand()-.5)*.12)
    }
    for(const z of shuffle(bands))addOne(z)
    for(const z of shuffle(bands))if(cars.length<16)addOne(z)
  }
  for(let slot=1;slot<=10;slot++){
    const [x,z,a,y=groundY(x,z)]=spawns[slot-1]||start[slot-1]
    if(!humans.has(slot)&&!bots)continue
    players.push({
      slot,team:teamFor(slot,humans,teams),bot:!humans.has(slot),x,y,z,a,face:a,hp:MAX_HP,kills:0,gear:null,heals:0,
      avatar:Number.isInteger(avatars[slot-1])&&SKILLS[avatars[slot-1]]?avatars[slot-1]:slot-1,
      item:null,mods:{},buff:null,buffUntil:0,bonusLife:false,skillUntil:0,skillReady:0,hop:null,
      ammo:0,reserve:0,refill:0,ride:null,fall:null,
      respawns:humans.has(slot)&&respawns?1:0,respawnAt:0,protectedUntil:0,
      car:null,alive:true,shield:0,speed:0,rank:0,readyAt:0,slowUntil:0,healAt:0,
      control:{},inputAt:-1,ignore:0,nextThink:.7+rand()*.7,brain:null,
      seekUntil:12+rand()*11,tap:false,swapAt:0,alertAt:18
    })
  }
  const later=[]
  if(pickups){
    // Authored scenarios use the same item and inventory rules as random matches.
    for(const item of pickups)place(item.type,item.x,item.z,item.y)
  }else{
    const pool=[]
    const free=(x,z,y)=>floor(x,z,.65,y)&&!covered(x,z,1.05,y)
    for(const [i,[x,z]] of supplies.entries()){
      const y=groundY(x,z)
      if(!free(x,z,y))continue
      if(i%3===2)pool.push({x,z,y})
      else place(rand()<.5?'heal':'shield',x,z,y)
    }
    for(const b of BUILDINGS)for(const spot of b.loot)pool.push(spot)
    for(const [x,z] of [[34.4,362],[40.7,378],[54,140],[-14,236],[28,474],[55,540],[-23,116],[45,574],[26,87],[33,312]]){
      const y=groundY(x,z)
      if(free(x,z,y))pool.push({x,z,y})
    }
    // Six initial finds and four late arrivals across the full district.
    const sites=shuffle(pool.filter(q=>spawns.every(([x,z])=>dist(q,{x,z})>=17)))
    const bag=shuffle(keys.slice())
    // Keep one scope in the first draw without preferring any given district.
    const scope=bag.indexOf('aurora')
    if(scope<bag.length-6){
      const index=bag.length-1-(seed>>>0)%6
      bag[scope]=bag[index];bag[index]='aurora'
    }
    const choose=(matches,at=0)=>{
      let i=sites.findIndex(matches)
      if(i<0)return
      const [q]=sites.splice(i,1)
      const type=bag.pop()||keys.filter(k=>k!=='aurora')[Math.floor(rand()*(keys.length-1))]
      if(at)later.push({...q,at,type})
      else place(type,q.x,q.z,q.y)
    }
    for(const [lo,hi] of [[36,150],[150,242],[242,330],[330,408],[408,510],[510,641]]){
      choose(q=>q.z>=lo&&q.z<hi)
    }
    while(bag.length>keys.length-6&&sites.length)choose(()=>true)
    for(const at of [22,43,64,86])choose(()=>true,at)
    shuffle(sites)
    for(const q of sites.slice(0,9))place('ammo',q.x,q.z,q.y)
    refillSites.push(...sites.slice(9),...pool.filter(q=>!sites.includes(q)))
  }
  const nextPower=drawDeck(Object.keys(ITEMS),seed^0x635f00d)
  let stage=1,supplyRound=0,nextSupply=55
  function supplyPowers(){
    // One per starting district. Repeat the draw independently of the
    // simulation so movement, pickups and AI timing cannot bias the result.
    let state=(seed^Math.imul(++supplyRound,0x924ad7b1))>>>0
    const random=()=> (state=(Math.imul(1664525,state)+1013904223)>>>0)/4294967296
    for(const [x,z,yaw] of spawns){
      const type=nextPower()
      candidate:for(let i=0;i<90;i++){
        const a=yaw+(random()-.5)*(i<30?1.45:2*PI)
        const d=stage===1?7.5+random()*6:14+random()*20
        const q={x:cents(x+sin(a)*d),z:cents(z-cos(a)*d)}
        if(!floor(q.x,q.z,.75)||groundY(q.x,q.z)!==0||buildingAt(q.x,q.z,1)||covered(q.x,q.z,1.1,0))continue
        if(players.some(p=>p.alive&&within(p,q,4))||loot.some(item=>within(item,q,3))||
            [...later,...refillSites].some(item=>within(item,q,2)))continue
        if(stage===1){
          if(!clear({x,z},q,.9))continue
          for(let r=.5;r<d;r+=.5)if(!floor(x+sin(a)*r,z-cos(a)*r,.54))continue candidate
        }
        place(type,q.x,q.z)
        break
      }
    }
  }
  if(!authored)supplyPowers()
  const practice=players.length<2
  const get=slot=>players.find(p=>p.slot===slot)
  const contenders=()=>players.filter(p=>p.alive||p.respawnAt)
  const emit=(type,p,to=p,c,extra)=>effects.push({
    id:nextId++,type,time:cents(time),slot:p.slot,target:to.slot||null,
    x:cents(p.x),z:cents(p.z),y:cents(p.y||0),tx:cents(to.x),tz:cents(to.z),ty:cents((to.y||0)+1.18),...(c?{car:c.id}:{}),...extra
  })
  const city=cityEvents({players,loot,cars,place,floor,loseHP,emit,seed,starts:spawns})
  const visible=(p,q)=>dist(p,q)<=({rain:44,smog:26,blackout:32}[city.current?.id]??Infinity)
  const shared={players,smokes,emit,clear,floor,take,loseHP,sameTeam,maxHP:MAX_HP,cars,cover,fields,addField,
    collapsed,changedCover,loot,event:()=>city.current}
  const talent=actions(shared)
  const items=itemActions({...shared,place,talent,seed,solid,visible})
  const detected=(p,q)=>visible(p,q)&&!hidden(q,time)&&!inSmoke(p,q,smokes)
  const currentInput=p=>time-p.inputAt<.45
  const aiming=p=>!!(p.alive&&p.gear&&!p.ride&&!p.fall&&!p.car&&currentInput(p)&&p.control.aim)
  function input(slot,m) {
    const p=get(slot)
    if(!p?.alive || p.bot || phase!=='playing' || !m)return
    // A quick tap can begin and end between two simulation ticks.
    if(m.fire&&!p.control.fire&&p.gear&&!p.car&&!p.ride&&!p.fall&&!p.refill)p.tap=true
    if(!p.car&&Number.isFinite(m.yaw))p.a=wrap(m.yaw)
    // Pitch selects targets in focus mode. Neither offset steers movement.
    p.pitch=Number.isFinite(m.pitch)?clamp(m.pitch,-.68,.56):0
    p.pan=p.car&&Number.isFinite(m.pan)?clamp(m.pan,-PI,PI):0
    p.control={aim:!!m.aim&&!!p.gear&&!p.car,walk:!!m.walk,x:steering(m.x),y:steering(m.y),turn:steering(m.turn),run:!!m.run,fire:!!m.fire,brake:!!m.brake}
    p.inputAt=time
  }
  function clear(from,to,height=1.18) {
    const length=dist(from,to)
    const dx=to.x-from.x||1e-8,dz=to.z-from.z||1e-8
    const begin=(from.y||0)+1.38,end=(to.y||0)+height
    for(const b of fields.length?cover.concat(fields.filter(f=>f.type==='wall')):cover){
      if(abs(b.x-from.x)>length+3 || abs(b.z-from.z)>length+3)continue
      const x0=(b.x-b.w/2-from.x)/dx,x1=(b.x+b.w/2-from.x)/dx
      const z0=(b.z-b.d/2-from.z)/dz,z1=(b.z+b.d/2-from.z)/dz
      const near=max(0,min(x0,x1),min(z0,z1)),far=min(1,max(x0,x1),max(z0,z1))
      if(near<=far){
        const a=begin+(end-begin)*near,c=begin+(end-begin)*far
        if(min(a,c)<(b.y||0)+b.h&&max(a,c)>(b.y||0))return false
      }
    }
    const nearCars=cars.filter(c=>c.id!==from.car && c.id!==to.car && within(from,c,length+3))
    const steps=Math.ceil(max(length,abs(end-begin))/.36)
    for(let i=1;i<steps;i++){
      const t=i/steps,x=from.x+dx*t,z=from.z+dz*t,y=begin+(end-begin)*t
      if((sightBlocked(x,z,y,collapsed)??map.hit(x,z,.12)) ||
         nearCars.some(c=>y>c.y&&y<c.y+1.58&&carBody(x,z,c,0)))return false
    }
    return true
  }

  const capacity=p=>capacities[p.gear]||0
  function reload(p){
    if(p.gear&&!p.car&&!p.refill&&p.reserve>0&&p.ammo<capacity(p))p.refill=time+1.45
  }
  function updateReload(p){
    if(!p.refill||time<p.refill)return
    const n=min(capacity(p)-p.ammo,p.reserve)
    p.ammo+=n;p.reserve-=n;p.refill=0
  }
  function drop(p) {
    if(!p.gear||p.car)return
    const item=place(p.gear,p.x,p.z,p.y,{ammo:p.ammo,reserve:p.reserve})
    p.ignore=item.id
    p.ammo=p.reserve=p.refill=0
    p.gear=null;p.control.aim=false
    return item
  }
  function take(p,manual=false,range){
    if(p.car||p.mods.chicken>time)return
    let best=range??(manual?3.5:2),choice
    for(const item of loot){
      const {type}=item
      if((item.unlock??0)>time||!within(p,item,best)||!closeHeight(p,item))continue
      if(isItem(type)&&(p.item||p.bot||type==='life'&&p.bonusLife))continue
      if(type==='ammo'&&(!p.gear||p.reserve>=capacity(p)*3))continue
      if(type==='heal'){
        const bait=items.trap(item,p)
        if(bait==='friend'||!bait&&p.heals>=3)continue
      }
      if(type==='shield' && p.shield>=50)continue
      if(GEAR[type] && (manual ? type===p.gear&&p.ammo+p.reserve>=item.ammo+item.reserve :
        p.ignore===item.id||p.gear&&(p.ammo+p.reserve>0||!item.ammo&&!item.reserve)))continue
      if(!clear(p,item,.45))continue
      best=dist(p,item)
      choice=item
    }
    if(!choice)return
    loot.splice(loot.indexOf(choice),1)
    if(items.trap(choice,p,time))return true
    if(isItem(choice.type))p.item=choice.type
    else if(choice.type==='heal') p.heals++
    else if(choice.type==='shield')p.shield=50
    else if(choice.type==='ammo')p.reserve=min(capacity(p)*3,p.reserve+capacity(p))
    else {
      drop(p)
      if(choice.type==='aurora'&&!refillAt&&!reissued&&refillSites.length)refillAt=time+35
      p.gear=choice.type
      p.ammo=choice.ammo;p.reserve=choice.reserve
    }
    if(!p.ammo)reload(p)
    emit(choice.type==='shield'?'shield':'take',p,choice,null,isItem(choice.type)?{item:choice.type}:undefined)
    return true
  }
  function leave(p,forced=false){
    const c=cars[p.car-1]
    if(!c||(!forced&&abs(c.speed)>3))return false
    const open=(x,z)=>floor(x,z,.4,c.y)&&abs(floorY(x,z,c.y)-c.y)<1.2&&
      !players.some(v=>v!==p&&v.alive&&closeHeight(c,v)&&within(v,{x,z},.9))
    let exit
    for(const [side,back] of [[-1.9,0],[1.9,0],[-1.9,1],[1.9,1],[0,3.4],[0,-3.4]]){
      const x=c.x+cos(c.a)*side-sin(c.a)*back,z=c.z+sin(c.a)*side+cos(c.a)*back
      if(open(x,z)){
        exit={x,z,y:floorY(x,z,c.y)};break
      }
    }
    // Wrecks stay solid. If both doors are pinned, search progressively
    // wider rings for the nearest open landing instead of spawning inside.
    if(forced&&!exit){
      for(let r=1.8;!exit&&r<=32;r+=.6){
        const n=Math.ceil(2*PI*r/.7)
        for(let k=0;k<n;k++){
          const x=c.x+r*cos(k*2*PI/n),z=c.z+r*sin(k*2*PI/n)
          if(open(x,z)){exit={x,z,y:floorY(x,z,c.y)};break}
        }
      }
    }
    if(!exit)return false
    c.driver=null;c.speed=0
    const yaw=wrap(p.a+(p.pan||0))
    Object.assign(p,exit,{car:null,speed:0,driver:null,a:yaw,face:yaw,pitch:0,pan:0,control:{}})
    return true
  }
  function car(p){
    if(p.car){
      if(leave(p))emit('car',p)
      return
    }
    const c=cars.find(c=>c.hp>0&&!c.heldBy&&!c.destination&&closeHeight(p,c)&&within(p,c,4.5)&&abs(c.speed)<=3&&c.lock<=time&&clear(p,{...c,car:c.id}))
    if(!c)return
    if(c.driver!==null&&(sameTeam(p,get(c.driver))||!leave(get(c.driver))))return
    reveal(p)
    c.driver=p.slot;c.speed=0;c.lock=time+2
    p.control={};p.pull=null;p.refill=0
    p.driver=new Driver(p.slot,traffic)
    Object.assign(p.driver,{x:c.x,y:c.y,z:c.z,a:c.a,vehicle:c})
    Object.assign(p,{x:c.x,y:c.y,z:c.z,a:c.a,face:c.a,car:c.id,speed:0,pitch:0,pan:0})
    emit('car',p)
  }
  function useHeal(p) {
    if(p.heals&&p.hp<MAX_HP&&time>=p.healAt&&!p.car){
      p.hp=min(p.hp+1,MAX_HP);p.heals--;p.healAt=time+1
      emit('heal',p)
    }
  }
  function action(slot,type){
    const p=get(slot)
    if(!p?.alive || p.bot || phase!=='playing')return
    if(p.ride||p.fall||p.mods.chicken>time||p.mods.bubble>time)return
    if(p.carry&&type!=='skill')return '짐을 먼저 내려놓으세요'
    if(p.hop&&!(p.hop.kind==='rabbit'&&(type==='skill'||type==='jump')))return
    if(type==='jump'){
      if(!p.car&&(city.current?.id==='moon'||p.hop?.kind==='rabbit'))return talent.jump(p,time)
      return
    }
    if(type==='skill'||type==='power'){
      if(p.car)return '차에서 내린 뒤 사용할 수 있어요'
      return type==='skill'?talent.skill(p,time):items.power(p,time)
    }
    if(type==='reload')reload(p)
    if(type==='lift')useLift(p)
    if(type==='take'||type==='drop'){
      if(time<p.swapAt)return
      p.swapAt=time+.15
      if(type==='take')take(p,true)
      else drop(p)
    }
    if(type==='heal')useHeal(p)
    if(type==='car')car(p)
  }
  function down(p,source,reason) {
    talent.cancel(p,time)
    items.reset(p)
    if(p.car)leave(p,true)
    if(p.ride){p.y=p.ride.from;p.ride=null}
    if(p.fall){p.y=p.fall.to;p.fall=null}
    p.rank=p.respawns?0:contenders().length
    if(p.respawns){p.respawns--;p.respawnAt=time+5}
    p.tap=false;p.control={};p.pull=null;p.shield=0
    p.alive=false;p.hp=0;p.speed=0
    if(source)source.kills++
    // Even a player eliminated empty-handed leaves a collectible. Give the
    // marker a short airborne phase before automatic collection is possible.
    const lost=drop(p)
    const mark=item=>Object.assign(item,{born:cents(time),unlock:cents(time+.78),from:p.slot})
    if(lost)mark(lost)
    const contents=Array(p.heals).fill('heal')
    if(p.item)contents.push(p.item)
    if(!contents.length&&!lost)contents.push(rand()<.5?'heal':'shield')
    for(const [i,type] of contents.entries()){
      let x=p.x,z=p.z
      if(lost||i)for(let j=0;j<8;j++){
        const a=(i*2.4+j*.785)+p.a,u=p.x+sin(a)*1.22,v=p.z+cos(a)*1.22
        if(floor(u,v,.33,p.y)&&abs(floorY(u,v,p.y)-p.y)<.45&&
          !loot.some(o=>closeHeight(o,p)&&within(o,{x:u,z:v},.85))&&clear(p,{x:u,z:v,y:p.y},.45)){
          x=u;z=v;break
        }
      }
      mark(place(type,x,z,floorY(x,z,p.y)))
    }
    p.heals=0;p.item=null;p.skillUntil=p.buffUntil=0;p.buff=null
    emit('down',source||p,p,null,reason?{reason}:undefined)
  }
  // Health is three discrete hearts. Only shield and vehicle durability use
  // the old damage scale.
  function heartLoss(amount){return amount>=100?3:amount>=55?2:amount>0?1:0}
  function loseHP(q,amount,source,reason,reflected=false){
    if(!q.alive||time<q.protectedUntil||sameTeam(q,source)||source&&active(q,'turtle',time))return
    if(source&&!reflected){
      const reaction=items.defend(q,source,time)
      if(reaction==='reflect')loseHP(source,amount,q,'reflect',true)
      if(reaction)return
    }
    const blocked=min(q.shield,amount)
    q.shield-=blocked
    if(amount<=blocked||time<(q.graceUntil||0))return
    q.hp-=heartLoss(amount-blocked)
    q.graceUntil=time+.46
    if(q.hp<=0)down(q,source,reason)
  }
  function dent(c,amount,source){
    if(!c.hp||c.driver&&sameTeam(source,get(c.driver))&&c.driver!==source.slot)return
    c.hp=max(0,c.hp-amount)
    if(c.hp)return
    if(c.driver!==null)leave(get(c.driver),true)
    c.speed=0
    emit('wreck',{slot:source.slot,x:c.x,y:c.y,z:c.z},c,c)
  }
  function impact(p,car,contact,loss){
    // Only the approach speed normal to the surface counts. Pushing against the
    // same obstacle cannot keep dealing damage while the stick is held.
    if(!contact||loss<=8||time<car.bumpAt)return
    const wear=round((loss-5)*3.2)
    car.bumpAt=time+.85
    if(contact.slot){
      const q=get(contact.slot)
      if(!q.alive||q===p||q.car||sameTeam(p,q)||!closeHeight(p,q,2))return
      emit('bump',p,q,car)
      loseHP(q,min(100,round((loss-6)*6.5)),p)
      dent(car,round(wear*.35),p)
    }else{
      if(contact!=='wall'){
        contact.bumpAt=time+.85
        dent(contact,wear,p)
      }
      dent(car,wear,p)
    }
  }
  function tag(p) {
    const skill=GEAR[p.gear]
    if(p.mods.chicken>time||p.mods.bubble>time||p.carry||!skill||time<p.readyAt||p.car||p.ride||p.fall||p.hop||p.refill)return
    if(!p.ammo){reload(p);return}
    p.ammo--
    if(!p.ammo)reload(p)
    p.readyAt=time+skill.delay*(p.bot ? 2.25 : 1)
    reveal(p)
    p.alertAt=time;p.protectedUntil=0
    const type=p.gear,focus=aiming(p)&&type!=='frost'
    const range=focus?(skill.focusedRange??skill.range*1.2):skill.range
    const arc=skill.arc*(focus?.38:1)
    const available=q=>q!==p&&q.alive&&!q.ride&&time>=q.protectedUntil&&!sameTeam(p,q)&&detected(p,q)&&!active(q,'turtle',time)&&
      (!p.bot||(q.bot||q.alertAt<=time)&&p.tracking===q.slot)
    const candidates=[]
    function consider(q,c){
      const target=q||c
      if(!within(p,target,range))return
      const d=dist(p,target),angle=wrap(bearing(p,target)-p.a),diff=abs(angle)
      // Hip fire assists across the full fan. Focus favours screen centre
      // and still allows for the size of a nearby character in the reticle.
      if(focus&&skill.zoom){
        // At high magnification only select avatars under the centre marker.
        if(diff>.006+Math.atan2(c?1.05:.48*sizeOf(q,time),d))return
      }else if(diff>arc)return
      // Resolve the reticle in the avatar's vertical frame. A broad assisted
      // match can earn a normal tag, never a precision bonus.
      const rise=(target.y||0)-p.y
      const viewHeight=(1.38*sizeOf(p,time) + Math.tan(p.pitch||0)*d-rise)/(q?sizeOf(q,time):1)
      if(focus && abs(viewHeight-1.15)>(skill.zoom?.85+.006*d:1+.11*d))return
      if(!focus && abs(rise)>2.1+.34*d)return
      const headshot=focus&&!p.bot&&!c&&skill.count===1&&viewHeight>=1.48&&
        viewHeight<=1.84&&abs(Math.sin(angle)*d)<.22
      if(!q&&type!=='frost'&&diff>Math.atan2(1.12,d))return
      if(!clear(p,q||{x:c.x,y:c.y,z:c.z,car:c.id},headshot?1.62:1.18))return
      const weight=(q?0:5)+diff+d/range*(focus?.025:.25)
      candidates.push({q,c,angle,weight,headshot})
    }
    for(const q of players)if(available(q))consider(q,q.car?cars[q.car-1]:null)
    // A parked car never steals assist from a player. Occupied cars are
    // already represented by the driver's candidate.
    for(const c of cars)if(c.hp&&c.driver===null)consider(null,c)
    const fan=type==='star'?{yaw:cents(p.a),arc:cents(arc)}:undefined
    if(!candidates.length){
      // A miss still leaves a short-lived effect, ending at the scenery.
      let x=p.x,z=p.z,ty=p.y+1.38
      for(let s=.6;s<=range;s+=.6) {
        x=p.x+s*sin(p.a);z=p.z-s*cos(p.a)
        if(focus)ty=p.y+1.38+s*Math.tan(p.pitch)
        if((sightBlocked(x,z,ty,collapsed)??map.hit(x,z,.15))||covered(x,z,.05,ty)||
           cars.some(c=>ty>=c.y&&ty<=c.y+1.58&&carBody(x,z,c,0)))break
      }
      emit(type,p,{x,z},null,{...fan,ty:cents(ty)})
      return
    }
    candidates.sort((a,b)=>a.weight-b.weight)
    const power=skill.power*(p.bot ? .56 : 1)
    function hit({q,c,headshot},scale=1,extra){
      if(headshot){scale*=1.7;extra={...extra,headshot:true,ty:cents(q.y+1.62)}}
      const amount=round(power*scale*(skill.zoom&&!focus?.55:1))
      // Only actual vitality lost can return to the owner.
      if(!c&&!q.mods.log&&!q.mods.reflect&&type==='bloom'&&p.hp<MAX_HP&&time>=(q.graceUntil||0)&&amount>q.shield){
        const healed=min(MAX_HP-p.hp,1)
        p.hp+=healed;extra={...extra,healed:cents(healed)}
      }
      emit(type,p,c||q,c,extra)
      if(c)dent(c,amount,p)
      else{
        if(type==='frost'&&!active(q,'flamingo',time))q.slowUntil=max(q.slowUntil,time+.85)
        loseHP(q,amount,p)
      }
    }
    const first=candidates[0]
    if(first.c&&(type==='arc'||type==='gravity'))hit(first)
    else if(type==='arc'){
      hit(first)
      const seen=new Set([first.q])
      let from=first.q
      for(let hop=1;hop<skill.count;hop++){
        let nearest,d=skill.jump
        for(const q of players){
          if(!available(q)||q.car||seen.has(q)||!within(from,q,d)||!clear(from,q))continue
          nearest=q;d=dist(from,q)
        }
        if(!nearest)break
        seen.add(nearest)
        hit({q:nearest},.8**hop,{hop,x:cents(from.x),z:cents(from.z),y:cents(from.y)})
        from=nearest
      }
    }else if(type==='gravity'){
      const q=first.q,k=min(.5,2.8/max(.01,dist(p,q)))
      const center={x:q.x+(p.x-q.x)*k,z:q.z+(p.z-q.z)*k,y:q.y}
      const well={cx:cents(center.x),cz:cents(center.z)}
      for(const other of players){
        if(!available(other)||other.car||!closeHeight(other,q,2)||!within(center,other,skill.radius)||!clear(center,other))continue
        if(!active(other,'flamingo',time))other.pull={...center,until:time+.38}
        hit({q:other},q===other?1:.62,well)
      }
    }else if(type==='star'){
      // One tag per spoke, with the brightest central star worth more.
      const used=new Set()
      for(const target of candidates){
        const spoke=clamp(round(target.angle*skill.count/(2*arc)),-2,2)
        if(used.has(spoke))continue
        used.add(spoke)
        hit(target,spoke===0?1.35:1,fan)
      }
    }else for(const target of candidates.slice(0,skill.count))hit(target)
  }

  function useLift(p){
    const b=liftAt(p.x,p.z)
    if(!b||collapsed.has(b.id)||p.car||p.ride||p.fall)return
    const to=p.y>1?0:b.h
    p.ride={from:p.y,to,until:time+1.8}
    p.pull=null;p.control={};p.tap=false;p.speed=0
  }
  function changeLevel(p,dt){
    if(p.hop){talent.hop(p,time);return true}
    const r=p.ride
    if(r){
      const u=clamp(1-(r.until-time)/1.8,0,1)
      p.y=r.from+(r.to-r.from)*u*u*(3-2*u)
      if(u>=1){
        p.y=r.to;p.ride=null
        // A second rider can arrive at almost the same time.
        const b=buildingAt(p.x,p.z)
        if(b)for(const gap of [0,.95,1.9,2.85,3.8]){
          const x=p.x+b.side*gap
          if(floor(x,p.z,.4,p.y)&&!players.some(q=>q!==p&&q.alive&&closeHeight(q,p)&&within(q,{x,z:p.z},.71))){
            p.x=x;break
          }
        }
        emit('lift',p)
      }
      return true
    }
    if(p.fall){
      const f=p.fall
      f.v+=dt*15
      p.y-=f.v*dt
      if(p.y<=f.to){
        p.y=f.to;p.fall=null
        const damage=f.safe?0:heartLoss(round(max(0,f.from-p.y-4)*11))
        emit('fall',p,p,null,{damage})
        p.hp-=damage
        if(p.hp<=0)down(p,null,'fall')
      }
      return true
    }
    return false
  }
  function move(p,dt,m) {
    if(changeLevel(p,dt))return
    if(p.car){
      const driver=p.driver
      driver.step(dt,city.current?.id==='rain'?{...m,wet:true}:m)
      const {x,z,a,speed}=driver
      const y=floorY(x,z,p.y)
      driver.y=driver.vehicle.y=y
      Object.assign(p,{x,y,z,a,face:a,speed})
      driver.vehicle.speed=speed
      impact(p,driver.vehicle,driver.contact,driver.impactSpeed)
      return
    }
    if(p.bot){
      // A decision chooses a heading, it never teleports the spectator camera.
      const err=wrap((p.heading??p.a)-p.a)
      const rate=clamp(err*3.5,-1.46,1.46)
      p.spin=(p.spin||0)+clamp(rate-(p.spin||0),-dt*5.8,dt*5.8)
      p.a=wrap(p.a+p.spin*dt)
    }else p.a=wrap(p.a+dt*(m.turn||0)*2.7)
    const sprint=active(p,'cat',time)
    const target=(p.mods.box>time?1.6:sprint?13.2:m.walk||aiming(p)?SPEED.walk:m.run?SPEED.run:SPEED.jog)*(time<p.slowUntil ? .48 : 1)
    const rate=min(target,p.speed+dt*(sprint?90:24))
    const facing=p.bot?Math.max(0,cos(wrap((p.heading??p.a)-p.a))):1
    const x=m.x||0,y=(m.y||0)*facing,scale=rate*dt/max(sprint?.045:1,hypot(x,y))
    let dx=(x*cos(p.a)+y*sin(p.a))*scale,dz=(x*sin(p.a)-y*cos(p.a))*scale
    if(p.pull&&time<p.pull.until){
      // Apply the pull through ordinary movement checks, never teleport.
      const k=min(1,dt*SPEED.run/max(.01,dist(p,p.pull)))
      dx=.35*dx+(p.pull.x-p.x)*k
      dz=.35*dz+(p.pull.z-p.z)*k
    }
    const ox=p.x,oz=p.z
    ;({dx,dz}=talent.steer(p,time,dt,dx,dz))
    const size=sizeOf(p,time)
    const open=(u,v)=>{
      const y=floorY(u,v,p.y)
      if(players.some(q=>q!==p&&q.alive&&!q.car&&!q.ride&&abs(q.y-y)<1.3&&within(q,{x:u,z:v},.68)))return false
      if(y-p.y>.45)return false
      if(size>1){
        if(buildingAt(u,v)&&y<1)return false
        items.push(p,u,v,u-p.x,v-p.z)
      }
      if(size<1?!items.tinyStep(p,u,v,time):!floor(u,v,size>1?.9:.4,p.y))return false
      if(p.y-y>1){
        // Clear the ledge and require a free landing before leaving a roof.
        const b=buildingAt(p.x,p.z)
        if(!b||p.y<b.h-.1)return false
        const x=abs(u-b.x)>=b.w/2?b.x+Math.sign(u-b.x)*(b.w/2+.66):u
        const z=abs(v-b.z)>=b.d/2?b.z+Math.sign(v-b.z)*(b.d/2+.66):v
        if(!floor(x,z,.4,y))return false
        p.fall={from:p.y,to:y,v:0,x,z,safe:active(p,'flamingo',time)}
      }
      return true
    }
    if(dx&&open(ox+dx,oz))p.x+=dx
    if(!p.fall&&dz&&open(p.x,oz+dz))p.z+=dz
    if(p.fall){
      p.x=p.fall.x;p.z=p.fall.z;p.speed=0;p.pull=null;p.tap=false
      if(p.fall.safe){
        const f=p.fall;p.fall=null
        if(!talent.launch(p,time,'glide'))p.fall=f
      }
      return
    }
    p.y=floorY(p.x,p.z,p.y)
    p.speed=hypot(p.x-ox,p.z-oz)/dt
    p.face=p.speed>.1&&!m.fire&&!aiming(p)?Math.atan2(p.x-ox,oz-p.z):p.a
    if(p.ignore && !loot.some(item=>item.id===p.ignore&&within(item,p,3.5)))p.ignore=0
    take(p)
  }

  // A short sidestep can clear a corner that the longer patrol probes miss.
  // Keep the view steady and use regular movement checks for the actual step.
  function sidestep(p) {
    if(p.car||!p.brain?.y||p.speed>.2){p.stuckAt=0;return}
    p.stuckAt ||= time
    if(time-p.stuckAt<1.2)return
    p.stuckAt=0
    let best=0,escape
    for(let i=0;i<16;i++){
      const a=i*PI/8,dx=sin(a),dz=-cos(a)
      for(let j=1;j<=8;j++){
        const x=p.x+j*.2*dx,z=p.z+j*.2*dz
        if(!floor(x,z,.4,p.y)||players.some(q=>q!==p&&q.alive&&!q.car&&closeHeight(p,q)&&within(q,{x,z},.7)))break
        if(j>best){best=j;escape=a}
      }
      if(best===8)break
    }
    if(best){
      p.heading=p.a
      p.detour=0
      return {x:sin(escape-p.a),y:cos(escape-p.a)}
    }
  }

  // Bots share the same geometry and inventory rules. They only make decisions
  // a few times per second. A staggered cadence avoids per-tick path queries.
  function think(p) {
    if(time<p.nextThink)return p.brain||{}
    p.nextThink=time+.18+rand()*.15
    if(p.hp<=1)useHeal(p)
    const escape=sidestep(p)
    if(escape)return p.brain=escape
    const nearest=list=>{
      let result,best=Infinity
      for(const v of list){
        const d=dist(p,v)
        if(d<best){result=v;best=d}
      }
      return result
    }
    const visible=q=>{
      if(q===p||!q.alive||q.ride||sameTeam(p,q)||(!q.bot&&q.alertAt>time))return false
      const d=dist(p,q)
      if(d>34||d>3&&abs(wrap(bearing(p,q)-p.a))>.84)return false
      return detected(p,q)&&clear(p,q)
    }
    const seen=players.filter(visible)
    const other=seen.find(q=>q.slot===p.tracking)||nearest(seen)
    // Memory stores a position, never a live reference to an unseen player.
    if(other){
      if(p.tracking!==other.slot)p.reactAt=time+1.15+rand()*.8
      p.memory={x:other.x,z:other.z,until:time+1.05+rand()*.37}
    }
    p.tracking=other?.slot||null
    const skill=(p.ammo||p.reserve)?GEAR[p.gear]:null
    if(p.gear&&!p.ammo)reload(p)
    const danger=sky.visible.find(s=>s.at>time&&s.at-time<3&&within(p,s,s.r+1))
    const storm=!!danger
    const finds=loot.filter(i=>!isItem(i.type)&&i.id!==p.ignore&&closeHeight(p,i)&&within(p,i,48)&&
      (!GEAR[i.type]||i.ammo+i.reserve)&&clear(p,i,.45))
    const gear=!skill&&nearest(finds.filter(i=>GEAR[i.type]||p.gear&&i.type==='ammo'))
    const supply=skill && (time<p.seekUntil||p.hp<=1||!p.reserve) && nearest(finds.filter(i=>
      i.type==='shield'&&p.shield<15 || i.type==='heal'&&p.heals<1||i.type==='ammo'&&!p.reserve))
    if(!p.patrol||time>=p.patrol.until||dist(p,p.patrol)<3){
      const a=p.a+(rand()-.5)*2.6,r=15+rand()*42
      p.patrol={x:clamp(p.x+sin(a)*r,-60,68),z:clamp(p.z-cos(a)*r,45,630),until:time+3+rand()*5}
    }
    const trail=skill&&p.memory?.until>time?p.memory:null
    const goal=storm ? {x:p.x+(p.x-danger.x)*2,z:p.z+(p.z-danger.z)*2} : gear || supply || trail || p.patrol
    const distance=dist(p,goal)
    if(p.car){
      const delta=wrap(bearing(p,goal)-p.a)
      const stop=distance<50||abs(delta)>.9||time>=p.stopAt||time>=p.checkAt&&abs(p.speed)<1
      if(stop&&abs(p.speed)<=3)leave(p)
      if(p.car)return p.brain={x:clamp(delta*2,-1,1),y:stop?0:1,brake:stop}
    }else if(skill&&distance>44&&time>=(p.retryCar||0)&&cars.some(c=>c.hp>0&&!c.driver&&within(p,c,4.3)&&abs(wrap(c.a-p.a))<.6)){
      p.retryCar=time+12
      car(p)
      if(p.car){
        p.stopAt=time+6;p.checkAt=time+1
        return p.brain={x:0,y:1}
      }
    }
    const engage=skill&&other&&time>=p.reactAt&&time>p.seekUntil&&within(p,other,skill.range*.79)
    if(engage&&!storm){
      const angle=bearing(p,other)
      if(time>=(p.adjustAt||0)){
        p.adjustAt=time+.85+rand()*.6
        p.error=(rand()-.5)*.56
      }
      p.heading=angle+p.error
      const fire=abs(wrap(p.a-angle))<.38&&time>=(p.castAt||0)&&rand()<.56
      if(fire)p.castAt=time+1.65+rand()*1.3
      const y=dist(p,other)>skill.range*.6?.45:0
      return p.brain={x:.24*sin(time*.96+p.slot),y,fire}
    }
    const aim=bearing(p,goal),side=p.slot%2?1:-1
    // Look ahead around barriers, using a consistent side to avoid oscillation.
    for(const delta of [0,.57,-.57,1.14,-1.14,1.67,-1.67,2.35,-2.35,PI]){
      const turn=aim+delta*side
      let free=true
      for(let s=.8;s<=min(distance+.8,4.05);s+=.8){
        const x=p.x+sin(turn)*s,z=p.z-cos(turn)*s
        if(!floor(x,z,.54,p.y)){free=false;break}
      }
      if(free){
        if(!p.detour||time>=p.detour||storm&&abs(wrap(turn-p.heading))<.4){
          p.heading=wrap(turn)
          if(abs(delta)>.6)p.detour=time+.85
        }
        break
      }
    }
    return p.brain={y:distance>.8?1:0,run:storm||!!gear}
  }

  function result(){
    const left=contenders()
    if(!left.length)finish(null)
    else if(!practice&&(left.length===1||teams&&left.every(p=>sameTeam(p,left[0])))){
      const winner=left.find(p=>p.alive)
      if(winner)finish(winner)
    }
    return phase==='over'
  }

  function revive(p){
    // Prefer an empty start away from live players, the last KO and forecasts.
    let spot,best=-Infinity
    for(const [x,z,a] of shuffle(start.slice())){
      if(!floor(x,z,.6)||buildingAt(x,z))continue
      const q={x,z},distance=min(80,dist(p,q),...players.filter(v=>v.alive).map(v=>dist(q,v)))
      if(distance<2||loot.some(i=>within(i,q,2.2)))continue
      const score=distance-(sky.visible.some(s=>s.at>time&&within(q,s,s.r+2))?100:0)
      if(score>best){spot={x,z,a};best=score}
    }
    // A vehicle or an earlier drop may now occupy every original pad.
    if(!spot){
      for(let i=1;i<=10&&!spot;i++)for(const [x,z,a] of start){
        const q={x:cents(x+sin(a)*i),z:cents(z-cos(a)*i),a}
        if(floor(q.x,q.z,.56)&&groundY(q.x,q.z)===0&&!buildingAt(q.x,q.z)&&
          !players.some(v=>v.alive&&within(q,v,2))&&!loot.some(v=>within(q,v,2.2))){spot=q;break}
      }
      if(!spot){p.respawnAt=time+.3;return}
    }
    Object.assign(p,spot,{face:spot.a,y:0,speed:0,pitch:0,pan:0,gear:null,ammo:0,reserve:0,
      hp:MAX_HP,alive:true,shield:0,heals:0,protectedUntil:time+3,alertAt:time+3,
      graceUntil:0,slowUntil:0,readyAt:0,refill:0,ignore:0,respawnAt:0,rank:0,control:{},inputAt:-1})
    emit('revive',p)
  }

  function clearRubble(b){
    // Lower roof/lobby items to reachable points around the rubble perimeter.
    for(const item of loot){
      if(buildingAt(item.x,item.z)!==b)continue
      for(let j=0;j<48;j++){
        const a=(j+item.id)*2.4,x=cents(b.x+cos(a)*(b.w*.5+1.2+j*.1)),z=cents(b.z+sin(a)*(b.d*.5+1.2+j*.1))
        if(!floor(x,z,.53)||buildingAt(x,z)||loot.some(i=>i!==item&&within(i,{x,z},.9)))continue
        Object.assign(item,{x,z,y:0});break
      }
    }
  }

  function strike(s){
    const b=BUILDINGS.find(o=>o.id===s.building)
    if(b)collapsed.set(b.id,s.at)
    const source={...s,slot:0}
    // The visual timeline includes every strike. Coalesce matching audio
    // cues instead of sending dozens of identical effects on a single tick.
    if(s.building||time-lastImpact>.19){
      emit('strike',source,s,null,{building:s.building})
      lastImpact=time
    }
    // Resolve a volley in impact order, independent of seat ordering.
    const victims=players.filter(p=>p.alive&&within(p,s,s.r)).sort((p,q)=>dist(s,p)-dist(s,q))
    for(const c of cars)if(c.hp&&within(c,s,s.r))dent(c,time>=251?100:70,source)
    for(const p of victims){
      const buried=b&&buildingAt(p.x,p.z)===b
      if(buried)down(p,null,'collapse')
      else if(time>=p.protectedUntil){
        const fatal=dist(p,s)<s.r*.54||time>=189
        if(fatal)down(p,null,'strike')
        else loseHP(p,64,null,'strike')
      }
      if(result())break
    }
    if(b)clearRubble(b)
    return phase!=='over'
  }

  function finish(p) {
    phase='over'
    if(p){
      winner=p.slot;winnerTeam=p.team
      for(const q of players){
        if(q===p||sameTeam(q,p))q.rank=1
        q.speed=0
      }
    }
    for(const c of cars)c.speed=0
  }
  function advance(dt) {
    time+=dt
    while(effects.length&&effects[0].time<time-.4)effects.shift()
    for(let i=smokes.length-1;i>=0;i--)if(time+1e-7>=smokes[i].until)smokes.splice(i,1)
    if(stage===1&&time>=55-1e-7)stage=2
    if(!authored&&time>=nextSupply-1e-7&&nextSupply<=220){supplyPowers();nextSupply+=55}
    if(stage===2&&time>=100-1e-7)stage=3
    for(const p of players)if(p.respawnAt&&time>=p.respawnAt)revive(p)
    city.tick(time)
    items.tick(time,dt)
    sky.advance(time,strike)
    if(phase==='over')return
    if(refillAt&&time>=refillAt){
      const site=refillSites.find(q=>floor(q.x,q.z,.45,q.y)&&
        !loot.some(i=>closeHeight(q,i)&&within(q,i,2))&&!players.some(p=>p.alive&&within(q,p,4)))
      if(site){place('aurora',site.x,site.z,site.y);refillAt=0;reissued=true}
      else refillAt=time+2
    }
    while(later.length&&time>=later[0].at){
      const q=later.shift()
      if(floor(q.x,q.z,.4,q.y))place(q.type,q.x,q.z,q.y)
    }
    traffic.actors=cars.filter(c=>!c.heldBy).concat(players.filter(p=>p.alive&&!p.car&&!(p.mods.tiny>time)).map(p=>({slot:p.slot,x:p.x,z:p.z,y:p.y,a:p.a,half:0,radius:.43})))
    const firing=[]
    for(const p of players) {
      if(!p.alive)continue
      updateReload(p)
      const m=p.bot?think(p):currentInput(p)?p.control:{brake:true}
      move(p,dt,m)
      if(m.fire||p.tap)firing.push(p)
      if(p.bot&&m.fire)m.fire=false // A decision triggers one action, even at low tick rates.
      p.tap=false
    }
    // Rotate simultaneous activations to avoid giving the first slot permanent priority.
    if(firing.length>1)firing.push(...firing.splice(0,Math.floor(rand()*firing.length)))
    talent.tick(time,dt)
    for(const p of firing)if(p.alive)tag(p)
    result()
  }
  function step(dt) {
    if(!Number.isFinite(dt)||dt<=0||phase==='over')return
    const steps=Math.ceil(min(dt,310)*30)
    for(let i=0;i<steps&&phase==='playing';i++)advance(min(dt,310)/steps)
  }
  function snapshot({includeCover=true}={}) {
    return {
      phase,time:cents(time),winner,teams,winnerTeam,stage,
      ...items.snapshot(time),event:city.current?{...city.current}:null,upcoming:city.upcoming(time),
      smokes:smokes.map(s=>({...s})),
      players:players.map(p=>({
        ...status(p,time),size:sizeOf(p,time),
        mods:Object.fromEntries(Object.entries(p.mods).filter(([,at])=>at>time).map(([key,at])=>[key,cents(at-time)])),
        marked:cents(max(0,(p.markedUntil||0)-time,city.current?.target===p.slot?city.current.until-time:0)),
        slot:p.slot,team:p.team,bot:p.bot,x:cents(p.x),y:cents(p.y),z:cents(p.z),a:precision(p.a),face:precision(p.face),
        jumping:!!p.hop,level:p.hop?'street':p.fall?'fall':p.y<-.15?'tunnel':p.y>1?'roof':buildingAt(p.x,p.z)?'inside':'street',
        lift:!!(p.alive&&!p.car&&!p.ride&&!p.fall&&liftAt(p.x,p.z)),riding:p.ride?cents(p.ride.until-time):0,
        ammo:p.ammo,reserve:p.reserve,capacity:capacity(p),reload:cents(max(0,p.refill-time)),
        aim:aiming(p),pitch:p.alive&&currentInput(p)?cents(p.pitch):0,pan:p.alive&&currentInput(p)?cents(p.pan):0,
        respawns:p.respawns,respawnAt:cents(p.respawnAt),protected:cents(max(0,p.protectedUntil-time)),
        hp:Math.ceil(p.hp),shield:p.shield,kills:p.kills,gear:p.gear,heals:p.heals,
        car:p.car,alive:p.alive,rank:p.rank,speed:cents(p.speed)
      })),
      cars:cars.map(c=>({id:c.id,kind:c.kind,...(c.heldBy?{heldBy:c.heldBy}:{}),...(c.taxi?{taxi:true}:{}),hp:c.hp,x:cents(c.x),y:cents(c.y),z:cents(c.z),a:precision(c.a),speed:cents(c.speed),driver:c.driver})),
      loot:loot.map(i=>({...i})),effects:effects.map(e=>({...e})),
      ...(includeCover?{cover:cover.map(b=>({...b}))}:{}),
      strikes:sky.visible.map(s=>({...s})),nextWave:sky.nextWave,
      collapsed:Array.from(collapsed,([id,at])=>({id,at}))
    }
  }
  return {step,input,action,snapshot}
}
