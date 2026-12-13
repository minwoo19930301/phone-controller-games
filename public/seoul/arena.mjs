// Room-local simulation. Controllers only submit axes and actions, never positions,
// inventories, scores or claimed hits. Positive X is east, camera yaw zero is north.
import { district, Driver, clamp, dist, wrap } from './drive.mjs'
import { makeCover } from './ruin-layout.mjs'

export const BOUNDS = Object.freeze({ minX:-70, maxX:78, minZ:36, maxZ:640 })
export const GEAR = Object.freeze({
  spark: { name:'불꽃 분사기', range:18, power:9, delay:.14, arc:.86, count:3 },
  prism: { name:'빛의 석궁', range:80, power:39, delay:.99, arc:.31, count:1 },
  pulse: { name:'파동구', range:41, power:23, delay:.46, arc:.52, count:1 },
  frost: { name:'서리 고리', range:27, power:19, delay:.65, arc:Math.PI, count:10 }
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
const carBody = (x,z,c,r) => {
  const dx=x-c.x, dz=z-c.z
  if (abs(dx)>3+r || abs(dz)>3+r) return false
  return abs(dx*cos(c.a)+dz*sin(c.a))<1.04+r && abs(dz*cos(c.a)-dx*sin(c.a))<2.34+r
}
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
const zoneStages = [[0,365],[24,365],[69,175],[85,175],[126,54],[141,54],[171,13],[188,0]]
function radius(t) {
  for(let i=1;i<zoneStages.length;i++){
    const [end,b]=zoneStages[i]
    if (t<=end) {
      const [begin,a]=zoneStages[i-1]
      return a+(b-a)*(t-begin)/(end-begin)
    }
  }
  return 0
}

export function createArena(plan, slots, {bots=true, seed=1}={}) {
  if (!maps.has(plan)) maps.set(plan,district(plan))
  const map=maps.get(plan)
  let randomState=seed>>>0
  const rand=()=> (randomState=(Math.imul(1664525,randomState)+1013904223)>>>0)/4294967296
  const humans=new Set(slots.filter(s=>Number.isInteger(s)&&s>=1&&s<=10))
  const players=[], loot=[], cover=makeCover(plan,map), effects=[]
  const cars=parking.map(([x,z],i)=>({id:i+1,x,z,a:i%2?PI-.028:-.028,speed:0,hp:100,driver:null,lock:0,bumpAt:0}))
  let time=0, winner=null, phase='playing', nextId=1
  const zone={x:14,z:296,r:365}

  const solid=(x,z,r)=>outside(x,z,r)||map.hit(x,z,r)||cover.some(b=>box(x,z,b,r))
  const floor=(x,z,r=.4)=>!solid(x,z,r)&&!cars.some(c=>carBody(x,z,c,r))
  const traffic={area:map.area,hit:solid,actors:[]}
  function place(type,x,z){
    const item={id:nextId++,type,x:cents(x),z:cents(z)}
    loot.push(item)
    return item
  }
  const offset=Math.floor(rand()*keys.length)
  for(let slot=1;slot<=10;slot++){
    const [x,z,a]=start[slot-1]
    // Every start offers a visible pickup six metres ahead. All ten remain usable
    // even with only two humans, so routes through vacant starts still pay off.
    place(keys[(slot-1+offset)%keys.length],x+sin(a)*6,z-cos(a)*6)
    if(!humans.has(slot)&&!bots)continue
    players.push({
      slot,bot:!humans.has(slot),x,z,a,face:a,hp:100,kills:0,gear:null,heals:0,
      car:null,alive:true,shield:0,speed:0,rank:0,readyAt:0,slowUntil:0,healAt:0,
      control:{},inputAt:-1,ignore:0,nextThink:.7+rand()*.7,brain:null,
      seekUntil:12+rand()*11,tap:false,swapAt:0,alertAt:18
    })
  }
  for(const [i,[x,z]] of supplies.entries()){
    const type=i%3===0?'heal':i%3===1?'shield':keys[(Math.floor(i/3)+offset)%keys.length]
    if(floor(x,z,.7))place(type,x,z)
  }
  const practice=players.length<2
  const get=slot=>players.find(p=>p.slot===slot)
  const alive=()=>players.filter(p=>p.alive)
  const emit=(type,p,to=p,c)=>effects.push({
    id:nextId++,type,time:cents(time),slot:p.slot,target:to.slot||null,
    x:cents(p.x),z:cents(p.z),tx:cents(to.x),tz:cents(to.z),...(c?{car:c.id}:{})
  })
  const currentInput=p=>time-p.inputAt<.45
  function input(slot,m) {
    const p=get(slot)
    if(!p?.alive || p.bot || phase!=='playing' || !m)return
    // A quick tap can begin and end between two simulation ticks.
    if(m.fire&&!p.control.fire&&p.gear&&!p.car)p.tap=true
    if(!p.car&&Number.isFinite(m.yaw))p.a=wrap(m.yaw)
    // Camera-only offsets never steer the participant or vehicle.
    p.pitch=Number.isFinite(m.pitch)?clamp(m.pitch,-.68,.56):0
    p.pan=p.car&&Number.isFinite(m.pan)?clamp(m.pan,-PI,PI):0
    p.control={walk:!!m.walk,x:steering(m.x),y:steering(m.y),turn:steering(m.turn),run:!!m.run,fire:!!m.fire,brake:!!m.brake}
    p.inputAt=time
  }
  function clear(from,to) {
    const length=dist(from,to)
    for(const b of cover){
      if(abs(b.x-from.x)>length+3 || abs(b.z-from.z)>length+3)continue
      const dx=to.x-from.x||1e-8,dz=to.z-from.z||1e-8
      const x0=(b.x-b.w/2-from.x)/dx,x1=(b.x+b.w/2-from.x)/dx
      const z0=(b.z-b.d/2-from.z)/dz,z1=(b.z+b.d/2-from.z)/dz
      if(max(0,min(x0,x1),min(z0,z1))<=min(1,max(x0,x1),max(z0,z1)))return false
    }
    const nearCars=cars.filter(c=>c.id!==from.car && c.id!==to.car && within(from,c,length+3))
    const steps=Math.ceil(length/.85)
    for(let i=1;i<steps;i++){
      const x=from.x+(to.x-from.x)*i/steps,z=from.z+(to.z-from.z)*i/steps
      if(map.hit(x,z,.18) || nearCars.some(c=>carBody(x,z,c,0)))return false
    }
    return true
  }

  function drop(p) {
    if(!p.gear||p.car)return
    p.ignore=place(p.gear,p.x,p.z).id
    p.gear=null
  }
  function take(p,manual=false){
    if(p.car)return
    let best=manual?3.5:2,choice
    for(const item of loot){
      const {type}=item
      if(!within(p,item,best))continue
      if(type==='heal' && p.heals>=3)continue
      if(type==='shield' && p.shield>=50)continue
      if(GEAR[type] && (manual ? type===p.gear : p.gear||p.ignore===item.id))continue
      if(!clear(p,item))continue
      best=dist(p,item)
      choice=item
    }
    if(!choice)return
    loot.splice(loot.indexOf(choice),1)
    if(choice.type==='heal') p.heals++
    else if(choice.type==='shield')p.shield=50
    else {
      drop(p)
      p.gear=choice.type
    }
    emit(choice.type==='shield'?'shield':'take',p,choice)
  }
  function leave(p,forced=false){
    const c=cars[p.car-1]
    if(!c||(!forced&&abs(c.speed)>3))return false
    const open=(x,z)=>floor(x,z)&&!players.some(v=>v!==p&&v.alive&&within(v,{x,z},.9))
    let exit
    for(const [side,back] of [[-1.9,0],[1.9,0],[-1.9,1],[1.9,1],[0,3.4],[0,-3.4]]){
      const x=c.x+cos(c.a)*side-sin(c.a)*back,z=c.z+sin(c.a)*side+cos(c.a)*back
      if(open(x,z)){
        exit={x,z};break
      }
    }
    // Wrecks stay solid. If both doors are pinned, search progressively
    // wider rings for the nearest open landing instead of spawning inside.
    if(forced&&!exit){
      for(let r=1.8;!exit&&r<=32;r+=.6){
        const n=Math.ceil(2*PI*r/.7)
        for(let k=0;k<n;k++){
          const x=c.x+r*cos(k*2*PI/n),z=c.z+r*sin(k*2*PI/n)
          if(open(x,z)){exit={x,z};break}
        }
      }
    }
    if(!exit)return false
    c.driver=null;c.speed=0
    Object.assign(p,exit,{car:null,speed:0,driver:null,face:p.a,pitch:0,pan:0})
    return true
  }
  function car(p){
    if(p.car){
      if(leave(p))emit('car',p)
      return
    }
    const c=cars.find(c=>c.hp>0&&within(p,c,4.5)&&abs(c.speed)<=3&&c.lock<=time&&clear(p,{...c,car:c.id}))
    if(!c)return
    if(c.driver!==null&&!leave(get(c.driver)))return
    c.driver=p.slot;c.speed=0;c.lock=time+2
    p.driver=new Driver(p.slot,traffic)
    Object.assign(p.driver,{x:c.x,z:c.z,a:c.a,vehicle:c})
    Object.assign(p,{x:c.x,z:c.z,a:c.a,face:c.a,car:c.id,speed:0,pitch:0,pan:0})
    emit('car',p)
  }
  function useHeal(p) {
    if(p.heals&&p.hp<100&&time>=p.healAt&&!p.car){
      p.hp=min(p.hp+45,100);p.heals--;p.healAt=time+1
      emit('heal',p)
    }
  }
  function action(slot,type){
    const p=get(slot)
    if(!p?.alive || p.bot || phase!=='playing')return
    if(type==='take'||type==='drop'){
      if(time<p.swapAt)return
      p.swapAt=time+.15
      if(type==='take')take(p,true)
      else drop(p)
    }
    if(type==='heal')useHeal(p)
    if(type==='car')car(p)
  }
  function down(p,source) {
    if(p.car)leave(p,true)
    p.rank=alive().length
    p.alive=false;p.hp=0;p.speed=0
    if(source)source.kills++
    drop(p)
    if(p.heals)place('heal',p.x,p.z)
    p.heals=0
    emit('down',source||p,p)
  }
  function loseHP(q,amount,source){
    const blocked=min(q.shield,amount)
    q.shield-=blocked
    q.hp-=amount-blocked
    if(q.hp<=0)down(q,source)
  }
  function dent(c,amount,source){
    if(!c.hp)return
    c.hp=max(0,c.hp-amount)
    if(c.hp)return
    if(c.driver!==null)leave(get(c.driver),true)
    c.speed=0
    emit('wreck',{slot:source.slot,x:c.x,z:c.z},c,c)
  }
  function impact(p,car,contact,loss){
    // Only the speed lost at contact counts. A car pushing against the
    // same obstacle cannot keep dealing damage while the stick is held.
    if(!contact||loss<=8||time<car.bumpAt)return
    const wear=round((loss-5)*3.2)
    car.bumpAt=time+.85
    if(contact.slot){
      const q=get(contact.slot)
      if(!q.alive||q===p||q.car)return
      emit('bump',p,q,car)
      loseHP(q,min(100,round((loss-6)*5)),p)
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
    if(!skill||time<p.readyAt||p.car)return
    p.readyAt=time+skill.delay*(p.bot ? 2.25 : 1)
    p.alertAt=time
    const candidates=[]
    for(const q of players) {
      if(q===p||!q.alive||p.bot&&!q.bot&&q.alertAt>time||!within(p,q,skill.range))continue
      const diff=abs(wrap(bearing(p,q)-p.a))
      if(diff>skill.arc||!clear(p,q))continue
      candidates.push({q,c:q.car?cars[q.car-1]:null,weight:diff+dist(p,q)/skill.range*.25})
    }
    // Occupied cars already have a single candidate above. An empty car
    // can receive a direct hit but never steals aim assist from a player.
    for(const c of cars){
      if(!c.hp||c.driver!==null||!within(p,c,skill.range))continue
      const diff=abs(wrap(bearing(p,c)-p.a))
      if(p.gear!=='frost'&&diff>min(skill.arc,Math.atan2(1.12,dist(p,c))))continue
      if(!clear(p,{x:c.x,z:c.z,car:c.id}))continue
      candidates.push({c,weight:5+diff+dist(p,c)/skill.range*.25})
    }
    if(!candidates.length){
      // A miss still leaves a short-lived effect, ending at the scenery.
      let x=p.x,z=p.z
      for(let s=.6;s<=skill.range;s+=.6) {
        x=p.x+s*sin(p.a);z=p.z-s*cos(p.a)
        if(solid(x,z,.15)||cars.some(c=>carBody(x,z,c,0)))break
      }
      emit(p.gear,p,{x,z})
      return
    }
    candidates.sort((a,b)=>a.weight-b.weight)
    const amount=round(skill.power*(p.bot ? .56 : 1))
    for(const {q,c} of candidates.slice(0,skill.count)) {
      emit(p.gear,p,c||q,c)
      if(c)dent(c,amount,p)
      else{
        if(p.gear==='frost')q.slowUntil=time+.85
        loseHP(q,amount,p)
      }
    }
  }

  function move(p,dt,m) {
    if(p.car){
      const driver=p.driver,previous=driver.speed
      driver.step(dt,m)
      const {x,z,a,speed}=driver
      Object.assign(p,{x,z,a,face:a,speed})
      driver.vehicle.speed=speed
      impact(p,driver.vehicle,driver.contact,abs(previous-speed))
      return
    }
    p.a=wrap(p.a+dt*(m.turn||0)*2.7)
    const target=(m.walk?1.7:m.run?6.4:3.65)*(time<p.slowUntil ? .48 : 1)
    const rate=min(target,p.speed+dt*24)
    const x=m.x||0,y=m.y||0,scale=rate*dt/max(1,hypot(x,y))
    const dx=(x*cos(p.a)+y*sin(p.a))*scale,dz=(x*sin(p.a)-y*cos(p.a))*scale
    const ox=p.x,oz=p.z
    const open=(u,v)=>floor(u,v)&&!players.some(q=>q!==p&&q.alive&&!q.car&&within(q,{x:u,z:v},.68))
    if(dx&&open(ox+dx,oz))p.x+=dx
    if(dz&&open(p.x,oz+dz))p.z+=dz
    p.speed=hypot(p.x-ox,p.z-oz)/dt
    p.face=p.speed>.1&&!m.fire?Math.atan2(dx,-dz):p.a
    if(p.ignore && !loot.some(item=>item.id===p.ignore&&within(item,p,3.5)))p.ignore=0
    take(p)
  }

  // Bots share the same geometry and inventory rules. They only make decisions
  // a few times per second. A staggered cadence avoids per-tick path queries.
  function think(p) {
    if(time<p.nextThink)return p.brain||{}
    p.nextThink=time+.18+rand()*.15
    if(p.hp<57)useHeal(p)
    const nearest=list=>{
      let result,best=Infinity
      for(const v of list){
        const d=dist(p,v)
        if(d<best){result=v;best=d}
      }
      return result
    }
    const other=nearest(players.filter(q=>q!==p&&q.alive&&(q.bot||q.alertAt<=time)))
    const skill=GEAR[p.gear]
    const storm=dist(p,zone)>max(2,zone.r-10)
    const gear=!skill&&nearest(loot.filter(i=>GEAR[i.type]&&i.id!==p.ignore))
    const supply=skill && (time<p.seekUntil||p.hp<60) && nearest(loot.filter(i=>
      i.type==='shield'&&p.shield<15 || i.type==='heal'&&p.heals<1))
    const goal=storm ? zone : gear || supply || other || zone
    const distance=dist(p,goal)
    if(p.car){
      const delta=wrap(bearing(p,goal)-p.a)
      const stop=distance<50||abs(delta)>.9||time>=p.stopAt||time>=p.checkAt&&abs(p.speed)<1
      if(stop&&abs(p.speed)<=3)leave(p)
      if(p.car)return p.brain={x:clamp(delta*2,-1,1),y:stop?0:1,brake:stop}
    }else if(skill&&distance>100&&time>=(p.retryCar||0)&&cars.some(c=>c.hp>0&&!c.driver&&within(p,c,4.3))){
      p.retryCar=time+12
      car(p)
      if(p.car){
        p.stopAt=time+6;p.checkAt=time+1
        return p.brain={x:0,y:1}
      }
    }
    const engage=skill&&other&&time>p.seekUntil&&within(p,other,skill.range*.94)&&clear(p,other)
    if(engage&&!storm){
      p.a=bearing(p,other)
      const side=sin(time*2+p.slot)>.05?1:-1
      const y=dist(p,other)>skill.range*.75 ? .64 : .04
      return p.brain={x:.52*side,y,fire:rand()>.23}
    }
    const aim=bearing(p,goal),side=p.slot%2?1:-1
    // Look ahead around barriers, using a consistent side to avoid oscillation.
    for(const delta of [0,.57,-.57,1.14,-1.14,1.67,-1.67,2.35,-2.35,PI]){
      const turn=aim+delta*side
      let free=true
      for(let s=.8;s<=min(distance+.8,4.05);s+=.8){
        const x=p.x+sin(turn)*s,z=p.z-cos(turn)*s
        if(!floor(x,z,.54)){free=false;break}
      }
      if(free){p.a=wrap(turn);break}
    }
    return p.brain={y:distance>.8?1:0,run:true,fire:!!engage}
  }

  function finish(p) {
    phase='over'
    if(p){p.rank=1;winner=p.slot;p.speed=0}
    for(const c of cars)c.speed=0
  }
  function advance(dt) {
    time+=dt
    if(!practice)zone.r=radius(time)
    while(effects.length&&effects[0].time<time-.4)effects.shift()
    traffic.actors=cars.concat(players.filter(p=>p.alive&&!p.car).map(p=>({slot:p.slot,x:p.x,z:p.z,a:p.a,half:0,radius:.43})))
    const firing=[]
    for(const p of players) {
      if(!p.alive)continue
      const m=p.bot?think(p):currentInput(p)?p.control:{brake:true}
      move(p,dt,m)
      if(m.fire||p.tap)firing.push(p)
      p.tap=false
    }
    // Rotate simultaneous activations to avoid giving the first slot permanent priority.
    if(firing.length>1)firing.push(...firing.splice(0,Math.floor(rand()*firing.length)))
    for(const p of firing)if(p.alive)tag(p)
    if(practice)return
    // Settle the outermost players first if several leave the arena on the same tick.
    const exposed=alive().filter(p=>dist(zone,p)>zone.r).sort((a,b)=>dist(zone,b)-dist(zone,a))
    for(const p of exposed){
      if(alive().length===1)break
      p.hp-=dt*(zone.r>100?5:zone.r>20?9:17)
      if(p.hp<=0)down(p,null)
    }
    const standing=alive()
    if(standing.length===1)finish(standing[0])
  }
  function step(dt) {
    if(!Number.isFinite(dt)||dt<=0||phase==='over')return
    const steps=Math.ceil(min(dt,210)*30)
    for(let i=0;i<steps&&phase==='playing';i++)advance(min(dt,210)/steps)
  }
  function snapshot({includeCover=true}={}) {
    return {
      phase,time:cents(time),winner,
      players:players.map(p=>({
        slot:p.slot,bot:p.bot,x:cents(p.x),z:cents(p.z),a:cents(p.a),face:cents(p.face),
        pitch:p.alive&&currentInput(p)?cents(p.pitch):0,pan:p.alive&&currentInput(p)?cents(p.pan):0,
        hp:Math.ceil(p.hp),shield:p.shield,kills:p.kills,gear:p.gear,heals:p.heals,
        car:p.car,alive:p.alive,rank:p.rank,speed:cents(p.speed)
      })),
      cars:cars.map(c=>({id:c.id,hp:c.hp,x:cents(c.x),z:cents(c.z),a:cents(c.a),speed:cents(c.speed),driver:c.driver})),
      loot:loot.map(i=>({...i})),effects:effects.map(e=>({...e})),
      ...(includeCover?{cover:cover.map(b=>({...b}))}:{}),
      zone:{...zone,r:cents(zone.r)}
    }
  }
  return {step,input,action,snapshot}
}
