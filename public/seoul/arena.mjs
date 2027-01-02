// Room-local simulation. Controllers only submit axes and actions, never positions,
// inventories, scores or claimed hits. Positive X is east, camera yaw zero is north.
import { district, Driver, clamp, dist, wrap, vehicleBody as carBody, vehicleKind } from './drive.mjs'
import { makeCover } from './ruin-layout.mjs'
import {itemActions,sizeOf} from './item-actions.mjs'
import {cityEvents} from './city-events.mjs'
import {SKILLS,isItem,inSmoke} from './powers.mjs'
import {actions,active,hidden,reveal,status} from './animal-actions.mjs'
import {createSkyfall} from './skyfall.mjs'
import {lobbyAt,towerAt,lobbyPoint,outsideRoof} from './lobbies.mjs'
import { BUILDINGS, buildingAt, liftAt, groundY, floorY, levelHit, sightBlocked } from './levels.mjs'

export const BOUNDS = Object.freeze({ minX:-70, maxX:95, minZ:36, maxZ:640 })
export const MAX_PLAYERS=50
export const joinHealth=time=>Math.max(2,MAX_HP-Math.floor((time+1e-7)/60))
export const MAX_HP=5
export const SPEED = Object.freeze({ walk:2.45, jog:4.95, run:8.35 })
export const PUNCH_DELAY=.62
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
const regularGear = Object.keys(GEAR).filter(key=>key!=='aurora')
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
  const ids=Array.from({length:MAX_PLAYERS},(_,i)=>i+1)
  const order=ids.filter(s=>group.has(s)).concat(ids.filter(s=>!group.has(s)))
  return order.indexOf(slot)%2===0?'A':'B'
}
const capacities={spark:22,prism:6,pulse:10,frost:5,arc:6,gravity:5,star:8,aurora:4,bloom:9}
const start = [
  [36,132,0], [15,89,2.7], [40,242,3.1], [0,284,.77], [26,389,-.3],
  [8,438,3.1], [12,586,.4], [35,503,-1.2], [49,187,-2.5], [-25,80,1.44],
  [-39,190,1.55], [-40,256,-3.1], [-27,387,.31], [-48,485,1.24]
]
const parking = [[36,119],[24,222],[42,284],[31,373],[42,455],[32,516],[31,586]]
const supplies = [
  [-35,102],[6,66],[41,63],[61,104],[20,145],[-31,169],[11,183],[28,194],[49,209],
  [-3,219],[10,233],[33,255],[55,267],[10,278],[25,294],[64,306],[-2,314],[46,324],
  [18,340],[-2,362],[27,366],[48,381],[13,396],[2,407],[35,426],[47,451],
  [-5,471],[33,483],[56,492],[3,510],[21,534],[38,564],[-5,582],[46,605],[17,622]
]
// Timing is in seconds. Difficulty changes the NPC's decisions, keeping
// movement caps, line of sight, health and shared resource rules identical.
const botLevels={
  easy:   {grace:18,search:12,pace:1,   react:1.15,memory:1.05,healAt:1,escape:1.2},
  normal: {grace:11,search:7, pace:.72, react:.72, memory:1.7, healAt:2,escape:.85},
  hard:   {grace:7, search:4, pace:.5,  react:.42, memory:2.4, healAt:2,escape:.58}
}
export function createArena(plan, slots, {bots=true, difficulty='normal', seed=Math.floor(Math.random()*4294967296), teams=false, starts, pickups, respawns=1, avatars=[]}={}) {
  if(typeof difficulty!=='string'||!Object.hasOwn(botLevels,difficulty))difficulty='normal'
  const ai=botLevels[difficulty]
  if (!maps.has(plan)) maps.set(plan,district(plan))
  const map=maps.get(plan)
  let randomState=seed>>>0
  const rand=()=> (randomState=(Math.imul(1664525,randomState)+1013904223)>>>0)/4294967296
  const humans=new Set(slots.filter(s=>Number.isInteger(s)&&s>=1&&s<=MAX_PLAYERS))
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
    (levelHit(x,z,r,y,vehicle,collapsed)??map.hit(x,z,r,vehicle))||covered(x,z,r,y)
  const floor=(x,z,r=.4,y=0)=>!solid(x,z,r,y)&&!(y>1&&collapsed.has(buildingAt(x,z)?.id))&&!cars.some(c=>abs(c.y-y)<1.65&&carBody(x,z,c,r))
  const traffic={area:map.area,hit:(x,z,r,c)=>solid(x,z,r,c?.y||0,true),actors:[]}
  // Only explicitly scripted encounters can opt in to the legacy inventory.
  // All live supplies, including event and elimination drops, pass this gate.
  const scripted=Array.isArray(pickups)
  function place(type,x,z,y=0,charges){
    if(!scripted&&type!=='heal'&&!Object.hasOwn(GEAR,type))return
    const item={id:nextId++,type,x:cents(x),z:cents(z),y:cents(y)}
    if(GEAR[type])Object.assign(item,charges||{ammo:capacities[type],reserve:capacities[type]})
    loot.push(item)
    return item
  }
  function park(x,z,a){
    const id=cars.length+1
    cars.push({id,x,z,y:groundY(x,z),kind:vehicleKind(id-1),a,speed:0,hp:100,driver:null,lock:0,bumpAt:0})
  }
  const spawns=starts?start.map((pad,i)=>starts[i]||pad):(authored?start.slice():shuffle(start.slice()).map(([x,z,a])=>{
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
  // Small rooms retain their fourteen-seat AI match. Extra people get
  // street-level starts distributed across the whole district, including
  // players who enter after the match has begun.
  function extendPads(count){
    if(count<=spawns.length)return
    const pool=[]
    for(let z=BOUNDS.minZ+9;z<BOUNDS.maxZ-8;z+=8){
      for(let x=BOUNDS.minX+8;x<BOUNDS.maxX-7;x+=8){
        if(groundY(x,z)!==0||buildingAt(x,z)||lobbyAt(x,z)||!floor(x,z,1.1))continue
        if(supplies.some(([u,v])=>hypot(x-u,z-v)<4))continue
        pool.push({x,z,gap:min(...spawns.map(([u,v])=>hypot(u-x,v-z)))})
      }
    }
    while(spawns.length<count){
      const q=pool.reduce((best,p)=>!best||p.gap>best.gap?p:best,null)
      if(!q || q.gap < 2)throw new RangeError('No open street remains for this spawn')
      const {x,z}=q
      // Face a clear approach. Never spawn looking directly into a wall.
      const heading=bearing(q,{x:20,z:330})
      q.gap=-1
      for(const offset of [0,1,-1,2,-2,3,-3,4]){
        const a=heading+offset*PI/4
        let d=1
        for(;d<=7;d++){
          const u=x+sin(a)*d,v=z-cos(a)*d
          if(groundY(u,v)!==0||!floor(u,v,.65))break
        }
        if(d<=7)continue
        spawns.push(starts?.[spawns.length]||[x,z,a])
        for(const p of pool)p.gap=min(p.gap,hypot(p.x-x,p.z-z))
        break
      }
    }
  }
  extendPads(max(0,...humans))
  function runner(slot,avatar,bot,team,[x,z,a,y=groundY(x,z)]){
    return {
      slot,team,bot,x,y,z,a,face:a,hp:MAX_HP,kills:0,gear:null,heals:0,
      avatar:Number.isInteger(avatar)&&SKILLS[avatar]?avatar:(slot-1)%SKILLS.length,
      item:null,mods:{},buff:null,buffUntil:0,bonusLife:false,skillUntil:0,skillReady:0,hop:null,
      ammo:0,reserve:0,refill:0,ride:null,fall:null,
      respawns:!bot&&respawns?1:0,respawnAt:0,protectedUntil:0,
      car:null,alive:true,shield:0,speed:0,rank:0,readyAt:0,slowUntil:0,healAt:0,
      control:{},inputAt:-1,ignore:0,nextThink:(.7+rand()*.7)*ai.pace,brain:null,
      seekUntil:ai.search*(1+rand()*.9),tap:false,swapAt:0,alertAt:ai.grace
    }
  }
  let fill=bots?max(0,start.length-humans.size):0
  for(let slot=1;slot<=MAX_PLAYERS;slot++){
    if(!humans.has(slot)){
      if(!fill)continue
      fill--
    }
    players.push(runner(slot,avatars[slot-1],!humans.has(slot),teamFor(slot,humans,teams),spawns[slot-1]))
  }
  const bag=[]
  function drawGear(){
    if(!bag.length)bag.push(...shuffle(regularGear.slice()))
    return bag.pop()
  }
  let nextSupply=20,firstScope
  function vacant(q){
    return floor(q.x,q.z,.65,q.y)&&!loot.some(i=>closeHeight(q,i)&&within(q,i,3))&&
      !players.some(p=>p.alive&&within(q,p,5)&&closeHeight(q,p))
  }
  if(scripted){
    for(const item of pickups)place(item.type,item.x,item.z,item.y)
  }else{
    const pool=[]
    const free=(x,z,y)=>floor(x,z,.65,y)&&!covered(x,z,1.05,y)
    for(const [i,[x,z]] of supplies.entries()){
      const y=groundY(x,z)
      if(!free(x,z,y))continue
      if(i%3===2)pool.push({x,z,y})
      else place('heal',x,z,y)
    }
    for(const [x,z] of [[34.4,362],[40.7,378],[54,140],[-14,236],[28,474],[55,540],[-23,116],[45,574],[26,87],[33,312]]){
      const y=groundY(x,z)
      if(free(x,z,y))pool.push({x,z,y})
    }
    // Cover all approaches even with empty seats. Check the whole route
    // once at setup so parked vehicles and cover cannot hide a first find.
    const initial=BUILDINGS.flatMap(b=>b.loot)
    const spaced=(q,gap)=>spawns.every(([x,z])=>dist(q,{x,z})>=gap)&&
      !initial.some(i=>closeHeight(i,q)&&within(i,q,4))&&!loot.some(i=>within(i,q,3))
    for(const [x,z,a] of spawns){
      const side=rand()<.5?1:-1,reach=17.2+rand()*3,offset=.16+rand()*.21
      for(let i=0;i<32;i++){
        const angle=a+side*(i%2?1:-1)*(offset+.07*(i>>1))
        const dx=sin(angle),dz=-cos(angle)
        const q={x:cents(x+dx*reach),z:cents(z+dz*reach),y:0}
        if(!spaced(q,17)||!free(q.x,q.z,0)||groundY(q.x,q.z)!==0)continue
        let d=.5
        while(d<reach&&floor(x+d*dx,z+d*dz,.5,0)&&groundY(x+d*dx,z+d*dz)===0)d+=.5
        if(d>=reach){initial.push(q);break}
      }
    }
    const sites=shuffle(pool.filter(q=>spaced(q,21)))
    for(const [lo,hi] of [[36,150],[150,242],[242,330],[330,408],[408,510],[510,641]]){
      const index=sites.findIndex(q=>q.z>=lo&&q.z<hi)
      if(index>=0)initial.push(...sites.splice(index,1))
    }
    while(initial.length<spawns.length+BUILDINGS.length*2+6&&sites.length)initial.push(sites.pop())
    firstScope=initial[Math.floor(rand()*initial.length)]
    for(const q of initial)place(q===firstScope?'aurora':drawGear(),q.x,q.z,q.y)
    refillSites.push(...shuffle([...sites,...initial]))
  }
  let stage=1
  const get=slot=>players.find(p=>p.slot===slot)
  const contenders=()=>players.filter(p=>p.alive||p.respawnAt)
  const emit=(type,p,to=p,c,extra)=>effects.push({
    id:nextId++,type,time:cents(time),slot:p.slot,target:to.slot||null,
    x:cents(p.x),z:cents(p.z),y:cents(p.y||0),tx:cents(to.x),tz:cents(to.z),ty:cents((to.y||0)+1.18),...(c?{car:c.id}:{}),...extra
  })
  const city=cityEvents({maxHP:MAX_HP,players,loot,cars,place,floor,loseHP,emit,seed})
  const visible=(p,q)=>dist(p,q)<=(city.current?.id==='rain'?44:Infinity)
  const shared={players,smokes,emit,clear,floor,take,loseHP,sameTeam,maxHP:MAX_HP,cars,cover,fields,addField,
    collapsed,changedCover,loot,event:()=>city.current}
  const talent=actions({...shared,visible,decoy:(p,t)=>items.copies(p,t,[0],4)})
  const items=itemActions({...shared,place,talent,seed,solid,visible})
  const detected=(p,q)=>visible(p,q)&&!hidden(q,time)&&!inSmoke(p,q,smokes)
  const currentInput=p=>time-p.inputAt<.45
  const aiming=p=>!!(p.alive&&p.gear&&!p.ride&&!p.fall&&!p.car&&currentInput(p)&&p.control.aim)
  function input(slot,m) {
    const p=get(slot)
    if(!p?.alive || p.bot || phase!=='playing' || !m)return
    // A quick tap can begin and end between two simulation ticks.
    if(m.fire&&!p.control.fire&&!p.car&&!p.ride&&!p.fall&&!p.hop&&!p.refill)p.tap=true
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
    emit(choice.type==='shield'?'shield':'take',p,choice,null,{item:choice.type})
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
      if(p.car)return
      const pace=p.control.walk||aiming(p)?SPEED.walk:p.control.run?SPEED.run:SPEED.jog
      const error=talent.jump(p,time,pace*(time<p.slowUntil ? .48 : 1))
      if(!error)emit('jump',p)
      return error
    }
    if(type==='skill'||scripted&&type==='power'){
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
    if(scripted&&p.item)contents.push(p.item)
    if(!contents.length&&!lost)contents.push('heal')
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
  // Health is five discrete hearts. Only shield and vehicle durability use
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
  // A signed reach drives the same short gesture on both cameras.
  function punchReach(p){
    const left=(p.punchUntil-time)/.38
    return p.hand*cents(sin(PI*min(1,left*.72))**2)
  }
  function punch(p){
    if(active(p,'turtle',time)||active(p,'penguin',time))return
    p.readyAt=time+PUNCH_DELAY
    p.punchUntil=time+.38;p.hand=p.hand===1?-1:1
    p.face=p.a;p.alertAt=time;p.protectedUntil=0
    reveal(p)
    let target,nearest=1.85
    for(const q of players){
      if(q===p||!q.alive||q.car||q.ride||q.fall||sameTeam(p,q)||time<q.protectedUntil||
        active(q,'turtle',time)||!closeHeight(p,q,.86)||!within(p,q,nearest))continue
      if(abs(wrap(bearing(p,q)-p.a))>.95||!detected(p,q)||!clear(p,q))continue
      nearest=dist(p,q);target=q
    }
    emit('punch',p,target||{x:p.x+sin(p.a),z:p.z-cos(p.a),y:p.y})
    if(target)loseHP(target,18,p)
  }
  function tag(p) {
    if(p.mods.chicken>time||p.mods.bubble>time||p.carry||time<p.readyAt||p.car||p.ride||p.fall||p.hop||p.refill)return
    if(!p.gear)return punch(p)
    const skill=GEAR[p.gear]
    if(!skill)return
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
    p.ride={from:p.y,to,until:time+1.8,tower:b.polygon?b:null}
    p.pull=null;p.control={};p.tap=false;p.speed=0
  }
  function beginFall(p){
    p.x=p.fall.x;p.z=p.fall.z;p.speed=0;p.pull=null;p.tap=false
    p.fall.safe=active(p,'flamingo',time)
    if(p.fall.safe){
      const f=p.fall;p.fall=null
      if(!talent.launch(p,time,'glide'))p.fall=f
    }
  }
  function changeLevel(p,dt){
    if(p.hop){
      talent.hop(p,time)
      if(p.fall)beginFall(p)
      return true
    }
    const r=p.ride
    if(r){
      const u=clamp(1-(r.until-time)/1.8,0,1)
      p.y=r.from+(r.to-r.from)*u*u*(3-2*u)
      if(u>=1){
        p.y=r.to;p.ride=null
        // A second rider can arrive at almost the same time.
        if(r.tower){
          // Use a clear landing on the correct floor even when riders enter
          // together from opposite sides of the lift.
          const b=r.tower
          landing:for(let row=0;row<b.d-1.9;row+=.88)for(const lane of [0,-1,1,-2,2]){
            const q=lobbyPoint(b,lane*.8,b.d-1.58-row)
            if(!floor(q.x,q.z,.4,p.y)||Math.abs(floorY(q.x,q.z,p.y)-p.y)>.1)continue
            if(players.some(o=>o!==p&&o.alive&&!o.ride&&closeHeight(o,p)&&within(o,q,.72)))continue
            p.x=q.x;p.z=q.z;break landing
          }
        }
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
        const damage=f.safe?0:f.from-p.y>=13?MAX_HP:heartLoss(round(max(0,f.from-p.y-4)*11))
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
        if((buildingAt(u,v)||lobbyAt(u,v))&&y<1)return false
        items.push(p,u,v,u-p.x,v-p.z)
      }
      if(size<1?!items.tinyStep(p,u,v,time):!floor(u,v,size>1?.9:.4,p.y))return false
      if(p.y-y>1){
        // Clear the ledge and require a free landing before leaving a roof.
        const roof=towerAt(p.x,p.z)
        if(roof&&p.y>=roof.h-.1){
          const {x,z}=outsideRoof(roof,u,v)
          const to=floorY(x,z,p.y)
          if(to>=p.y-1||!floor(x,z,.4,to))return false
          p.fall={from:p.y,to,v:0,x,z}
          return true
        }
        const b=buildingAt(p.x,p.z)
        if(!b||p.y<b.h-.1)return false
        const x=abs(u-b.x)>=b.w/2?b.x+Math.sign(u-b.x)*(b.w/2+.66):u
        const z=abs(v-b.z)>=b.d/2?b.z+Math.sign(v-b.z)*(b.d/2+.66):v
        if(!floor(x,z,.4,y))return false
        p.fall={from:p.y,to:y,v:0,x,z}
      }
      return true
    }
    if(dx&&open(ox+dx,oz))p.x+=dx
    if(!p.fall&&dz&&open(p.x,oz+dz))p.z+=dz
    if(p.fall)return beginFall(p)
    p.y=floorY(p.x,p.z,p.y)
    p.speed=hypot(p.x-ox,p.z-oz)/dt
    p.face=p.speed>.1&&!m.fire&&!(p.punchUntil>time)&&!aiming(p)?Math.atan2(p.x-ox,oz-p.z):p.a
    if(p.ignore && !loot.some(item=>item.id===p.ignore&&within(item,p,3.5)))p.ignore=0
    take(p)
  }

  // A short sidestep can clear a corner that the longer patrol probes miss.
  // Keep the view steady and use regular movement checks for the actual step.
  function sidestep(p) {
    if(p.car||!p.brain?.y||p.speed>.2){p.stuckAt=0;return}
    p.stuckAt ||= time
    if(time-p.stuckAt<ai.escape)return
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
    p.nextThink=time+.12+(.06+rand()*.15)*ai.pace
    if(p.hp<=ai.healAt)useHeal(p)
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
      if(p.tracking!==other.slot)p.reactAt=time+ai.react*(1+rand()*.7)
      p.memory={x:other.x,z:other.z,until:time+ai.memory+rand()*.37}
    }
    p.tracking=other?.slot||null
    const skill=(p.ammo||p.reserve)?GEAR[p.gear]:null
    if(p.gear&&!p.ammo)reload(p)
    const danger=sky.visible.find(s=>s.at>time&&s.at-time<3&&within(p,s,s.r+1))
    const storm=!!danger
    const needHeal=p.heals<1&&(time<p.seekUntil||p.hp<=ai.healAt)
    const reachable=i=>i.id!==p.ignore&&closeHeight(p,i)&&within(p,i,48)&&clear(p,i,.45)
    const gear=!skill&&nearest(loot.filter(i=>GEAR[i.type]&&(i.ammo||i.reserve)&&reachable(i)))
    const supply=!gear&&needHeal&&nearest(loot.filter(i=>i.type==='heal'&&reachable(i)))
    if(!p.patrol||time>=p.patrol.until||dist(p,p.patrol)<3){
      const a=p.a+(rand()-.5)*2.6,r=15+rand()*42
      p.patrol={x:clamp(p.x+sin(a)*r,-60,68),z:clamp(p.z-cos(a)*r,45,630),until:time+3+rand()*5}
    }
    const trail=skill&&p.memory?.until>time?p.memory:null
    // Keep the same destination for a short time when a pickup is behind a
    // corner. A stale location expires and cannot track a moving object.
    if(gear||supply){
      const target=gear||supply
      p.waypoint={x:target.x,z:target.z,until:time+ai.memory}
    }else if(p.waypoint&&(time>=p.waypoint.until||within(p,p.waypoint,2)))p.waypoint=null
    const goal=storm ? {x:p.x+(p.x-danger.x)*2,z:p.z+(p.z-danger.z)*2} : gear || supply || trail || p.waypoint || p.patrol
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
      // A failed input while the previous action is still running should
      // not consume the NPC's next decision window.
      const available=!p.refill&&time>=p.readyAt&&time>=(p.castAt||0)
      const fire=available&&abs(wrap(p.a-angle))<.38&&rand()<.56
      if(fire)p.castAt=time+(1.65+rand()*1.3)*ai.pace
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
    else if(players.length>=2&&(left.length===1||teams&&left.every(p=>sameTeam(p,left[0])))){
      const winner=left.find(p=>p.alive)
      if(winner)finish(winner)
    }
    return phase==='over'
  }

  function openStart(p,joining=false){
    // Prefer an empty start away from live players, the last KO and forecasts.
    let spot,best=-Infinity
    const others=players.filter(v=>v.alive&&v!==p)
    if(joining&&players.length>=spawns.length&&players.length<MAX_PLAYERS)extendPads(MAX_PLAYERS)
    const pads=spawns.length>start.length?spawns:start
    for(const [x,z,a] of shuffle(pads.slice())){
      if(!floor(x,z,.6)||buildingAt(x,z))continue
      // During warm-up the outgoing bot's pad is the one open spot.
      const q={x,z},distance=min(80,joining?Infinity:dist(p,q),...others.map(v=>dist(q,v)))
      if(distance<2||loot.some(i=>within(i,q,2.2)))continue
      const score=distance-(sky.visible.some(s=>s.at>time&&within(q,s,s.r+2))?100:0)
      if(score>best){spot={x,z,a};best=score}
    }
    // A vehicle or an earlier drop may now occupy every original pad.
    if(!spot){
      for(let i=1;i<=10&&!spot;i++)for(const [x,z,a] of pads){
        const q={x:cents(x+sin(a)*i),z:cents(z-cos(a)*i),a}
        if(floor(q.x,q.z,.56)&&groundY(q.x,q.z)===0&&!buildingAt(q.x,q.z)&&
          !others.some(v=>within(q,v,2))&&!loot.some(v=>within(q,v,2.2))){spot=q;break}
      }
    }
    return spot
  }
  function join(slot,avatar){
    if(phase!=='playing'||!Number.isInteger(slot)||slot<1||slot>MAX_PLAYERS||
       !Number.isInteger(avatar)||!SKILLS[avatar])return false
    const old=get(slot)
    if(old&&!old.bot)return false
    const spot=openStart(old,true)
    if(!spot)return false
    // Substitute atomically without eliminating the bot, emitting its loot
    // or resolving a winner in the instant between the two occupants.
    const team=old?.team??(teams?(players.filter(q=>q.team==='A').length>players.length/2?'B':'A'):null)
    const p=runner(slot,avatar,false,team,[spot.x,spot.z,spot.a])
    p.hp=joinHealth(time)
    p.protectedUntil=p.alertAt=time+3
    if(old){
      talent.cancel(old,time)
      items.reset(old)
      if(city.current?.target===slot)delete city.current.target
      if(old.car){
        const car=cars[old.car-1]
        car.driver=null;car.speed=0
      }
      players[players.indexOf(old)]=p
    }else{
      players.push(p)
      players.sort((a,b)=>a.slot-b.slot)
    }
    if(!old||old.rank)for(const q of players)if(q.rank&&(!old||q.rank<old.rank))q.rank++
    humans.add(slot)
    return true
  }
  function revive(p){
    const spot=openStart(p)
    if(!spot){p.respawnAt=time+.3;return}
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

  // Resolve the last standings without a map-wide elimination. Team KOs
  // include eliminated teammates. Only living players contribute health.
  function timeLimit(){
    const groups=new Map()
    for(const p of players){
      const key=p.team||p.slot
      if(!groups.has(key))groups.set(key,{members:[],alive:0,kills:0,hp:0})
      const g=groups.get(key)
      g.members.push(p)
      g.kills+=p.kills
      if(p.alive){g.alive++;g.hp+=p.hp}
    }
    const compare=(a,b)=>b.alive-a.alive||b.kills-a.kills||b.hp-a.hp
    const left=[...groups.values()].filter(g=>g.members.some(p=>p.alive||p.respawnAt)).sort(compare)
    let rank=1
    for(const [i,g] of left.entries()){
      if(i&&compare(g,left[i-1]))rank=i+1
      for(const p of g.members)p.rank=rank
    }
    const top=left[0],won=top?.alive&&(!left[1]||compare(top,left[1]))
    finish(won?top.members.find(p=>p.alive):null)
  }

  function finish(p) {
    phase='over'
    if(p){
      winner=p.slot;winnerTeam=p.team
      for(const q of players){
        if(q===p||sameTeam(q,p))q.rank=1
      }
    }
    for(const q of players)q.speed=0
    for(const c of cars)c.speed=0
  }
  function advance(dt) {
    time+=dt
    while(effects.length&&effects[0].time<time-.4)effects.shift()
    for(let i=smokes.length-1;i>=0;i--)if(time+1e-7>=smokes[i].until)smokes.splice(i,1)
    if(stage===1&&time>=55-1e-7)stage=2
    if(stage===2&&time>=100-1e-7)stage=3
    for(const p of players)if(p.respawnAt&&time>=p.respawnAt)revive(p)
    city.tick(time)
    items.tick(time,dt)
    sky.advance(time,strike)
    if(phase==='over')return
    if(refillAt&&time>=refillAt){
      const site=refillSites.find(q=>q!==firstScope&&vacant(q))
      if(site){place('aurora',site.x,site.z,site.y);refillAt=0;reissued=true}
      else refillAt=time+2
    }
    if(!scripted&&time+1e-7>=nextSupply){
      nextSupply+=20
      // Bound both ground clutter and the size of inventory updates.
      let left=min(3,36-loot.filter(i=>GEAR[i.type]).length)
      for(const q of shuffle(refillSites)){
        if(left<=0)break
        if(!vacant(q))continue
        place(drawGear(),q.x,q.z,q.y)
        left--
      }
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
    if(!result()&&time>=300-1e-7)timeLimit()
  }
  function step(dt) {
    if(!Number.isFinite(dt)||dt<=0||phase==='over')return
    const steps=Math.ceil(min(dt,310)*30)
    for(let i=0;i<steps&&phase==='playing';i++)advance(min(dt,310)/steps)
  }
  function snapshot({includeCover=true}={}) {
    return {
      phase,time:cents(time),winner,teams,winnerTeam,stage,difficulty,joinHP:joinHealth(time),
      ...items.snapshot(time),event:city.current?{...city.current}:null,upcoming:city.upcoming(time),
      smokes:smokes.map(s=>({...s})),
      players:players.map(p=>({
        ...status(p,time),size:sizeOf(p,time),
        mods:Object.fromEntries(Object.entries(p.mods).filter(([,at])=>at>time).map(([key,at])=>[key,cents(at-time)])),
        marked:cents(max(0,(p.markedUntil||0)-time,city.current?.target===p.slot?city.current.until-time:0)),
        slot:p.slot,team:p.team,bot:p.bot,x:cents(p.x),y:cents(p.y),z:cents(p.z),a:precision(p.a),face:precision(p.face),
        ...(p.alive&&!p.gear&&!p.car&&!p.hop&&time<p.punchUntil?{punch:punchReach(p)}:{}),
        jumping:!!p.hop,level:p.hop?'street':p.fall?'fall':p.y<-.15?'tunnel':p.y>1?'roof':(buildingAt(p.x,p.z)||lobbyAt(p.x,p.z))?'inside':'street',
        lift:!!(p.alive&&!p.car&&!p.ride&&!p.fall&&liftAt(p.x,p.z)),riding:p.ride?cents(p.ride.until-time):0,
        ...(p.ride?{liftTo:p.ride.to}:{}),
        ammo:p.ammo,reserve:p.reserve,capacity:capacity(p),reload:cents(max(0,p.refill-time)),
        aim:aiming(p),pitch:p.alive&&currentInput(p)?cents(p.pitch):0,pan:p.alive&&currentInput(p)?cents(p.pan):0,
        respawns:p.respawns,respawnAt:cents(p.respawnAt),protected:cents(max(0,p.protectedUntil-time)),
        hp:Math.ceil(p.hp),maxHP:MAX_HP,shield:p.shield,kills:p.kills,gear:p.gear,heals:p.heals,
        car:p.car,alive:p.alive,rank:p.rank,speed:cents(p.speed)
      })),
      cars:cars.map(c=>({id:c.id,kind:c.kind,...(c.heldBy?{heldBy:c.heldBy}:{}),...(c.taxi?{taxi:true}:{}),hp:c.hp,x:cents(c.x),y:cents(c.y),z:cents(c.z),a:precision(c.a),speed:cents(c.speed),driver:c.driver})),
      loot:loot.map(i=>({...i})),effects:effects.map(e=>({...e})),
      ...(includeCover?{cover:cover.map(b=>({...b}))}:{}),
      strikes:sky.visible.map(s=>({...s})),nextWave:sky.nextWave,
      collapsed:Array.from(collapsed,([id,at])=>({id,at}))
    }
  }
  return {step,input,action,snapshot,join}
}
