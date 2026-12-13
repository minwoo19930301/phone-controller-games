// Room-local simulation. Controllers only submit axes and actions, never positions,
// inventories, scores or claimed hits. Positive X is east, camera yaw zero is north.
import { district, Driver, clamp, dist, wrap, vehicleBody as carBody, vehicleKind } from './drive.mjs'
import { makeCover } from './ruin-layout.mjs'
import { BUILDINGS, buildingAt, liftAt, groundY, floorY, levelHit, sightBlocked } from './levels.mjs'

export const BOUNDS = Object.freeze({ minX:-70, maxX:78, minZ:36, maxZ:640 })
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

export function createArena(plan, slots, {bots=true, seed=1, teams=false, starts=start, pickups}={}) {
  if (!maps.has(plan)) maps.set(plan,district(plan))
  const map=maps.get(plan)
  let randomState=seed>>>0
  const rand=()=> (randomState=(Math.imul(1664525,randomState)+1013904223)>>>0)/4294967296
  const humans=new Set(slots.filter(s=>Number.isInteger(s)&&s>=1&&s<=10))
  const players=[], loot=[], cover=makeCover(plan,map), effects=[]
  const cars=parking.map(([x,z],i)=>({id:i+1,x,z,y:groundY(x,z),kind:vehicleKind(i),a:i%2?PI-.028:-.028,speed:0,hp:100,driver:null,lock:0,bumpAt:0}))
  let time=0, winner=null, winnerTeam=null, phase='playing', nextId=1
  const zone={x:14,z:296,r:365}

  const covered=(x,z,r,y)=>cover.some(b=>box(x,z,b,r)&&y<(b.y||0)+b.h&&y+1.55>(b.y||0))
  const solid=(x,z,r,y=0,vehicle=false)=>outside(x,z,r)||
    (levelHit(x,z,r,y,vehicle)??map.hit(x,z,r))||covered(x,z,r,y)
  const floor=(x,z,r=.4,y=0)=>!solid(x,z,r,y)&&!cars.some(c=>abs(c.y-y)<1.65&&carBody(x,z,c,r))
  const traffic={area:map.area,hit:(x,z,r,c)=>solid(x,z,r,c?.y||0,true),actors:[]}
  function place(type,x,z,y=0,charges){
    const item={id:nextId++,type,x:cents(x),z:cents(z),y:cents(y)}
    if(GEAR[type])Object.assign(item,charges||{ammo:capacities[type],reserve:capacities[type]})
    loot.push(item)
    return item
  }
  for(let slot=1;slot<=10;slot++){
    const [x,z,a,y=groundY(x,z)]=starts[slot-1]||start[slot-1]
    if(!humans.has(slot)&&!bots)continue
    players.push({
      slot,team:teamFor(slot,humans,teams),bot:!humans.has(slot),x,y,z,a,face:a,hp:100,kills:0,gear:null,heals:0,
      ammo:0,reserve:0,refill:0,ride:null,fall:null,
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
    const shuffle=list=>{
      for(let i=list.length-1;i>0;i--){
        const at=Math.floor(rand()*(i+1))
        const value=list[at]
        list[at]=list[i];list[i]=value
      }
      return list
    }
    const pool=[]
    const free=(x,z,y)=>floor(x,z,.65,y)&&!covered(x,z,1.05,y)
    for(const [i,[x,z]] of supplies.entries()){
      const y=groundY(x,z)
      if(!free(x,z,y))continue
      if(i%3===2)pool.push({x,z,y})
      else place(i%3===0?'heal':'shield',x,z,y)
    }
    for(const b of BUILDINGS)for(const spot of b.loot)pool.push(spot)
    for(const [x,z] of [[34.4,362],[40.7,378],[54,140],[-14,236],[28,474],[55,540],[-23,116],[45,574],[26,87],[33,312]]){
      const y=groundY(x,z)
      if(free(x,z,y))pool.push({x,z,y})
    }
    // Six initial finds across the full district. Four late arrivals move towards
    // the centre with the circle. Every location is used at most once per round.
    const sites=shuffle(pool.filter(q=>start.every(([x,z])=>dist(q,{x,z})>=17)))
    const bag=shuffle(keys.slice())
    const choose=(matches,at=0)=>{
      let i=sites.findIndex(matches)
      if(i<0)return
      const [q]=sites.splice(i,1)
      const type=bag.pop()||keys[Math.floor(rand()*keys.length)]
      if(at)later.push({...q,at,type})
      else place(type,q.x,q.z,q.y)
    }
    for(const [lo,hi] of [[36,150],[150,242],[242,330],[330,408],[408,510],[510,641]]){
      choose(q=>q.z>=lo&&q.z<hi)
    }
    for(const [at,reach] of [[22,245],[43,175],[64,130],[86,88]])choose(q=>dist(q,zone)<reach,at)
    for(const q of shuffle(sites).slice(0,9))place('ammo',q.x,q.z,q.y)
  }
  const practice=players.length<2
  const get=slot=>players.find(p=>p.slot===slot)
  const alive=()=>players.filter(p=>p.alive)
  const emit=(type,p,to=p,c,extra)=>effects.push({
    id:nextId++,type,time:cents(time),slot:p.slot,target:to.slot||null,
    x:cents(p.x),z:cents(p.z),y:cents(p.y||0),tx:cents(to.x),tz:cents(to.z),ty:cents((to.y||0)+1.18),...(c?{car:c.id}:{}),...extra
  })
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
    for(const b of cover){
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
      if((sightBlocked(x,z,y)??map.hit(x,z,.12)) ||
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
    p.ignore=place(p.gear,p.x,p.z,p.y,{ammo:p.ammo,reserve:p.reserve}).id
    p.ammo=p.reserve=p.refill=0
    p.gear=null;p.control.aim=false
  }
  function take(p,manual=false){
    if(p.car)return
    let best=manual?3.5:2,choice
    for(const item of loot){
      const {type}=item
      if(!within(p,item,best)||!closeHeight(p,item))continue
      if(type==='ammo'&&(!p.gear||p.reserve>=capacity(p)*3))continue
      if(type==='heal' && p.heals>=3)continue
      if(type==='shield' && p.shield>=50)continue
      if(GEAR[type] && (manual ? type===p.gear&&p.ammo+p.reserve>=item.ammo+item.reserve :
        p.ignore===item.id||p.gear&&(p.ammo+p.reserve>0||!item.ammo&&!item.reserve)))continue
      if(!clear(p,item,.45))continue
      best=dist(p,item)
      choice=item
    }
    if(!choice)return
    loot.splice(loot.indexOf(choice),1)
    if(choice.type==='heal') p.heals++
    else if(choice.type==='shield')p.shield=50
    else if(choice.type==='ammo')p.reserve=min(capacity(p)*3,p.reserve+capacity(p))
    else {
      drop(p)
      p.gear=choice.type
      p.ammo=choice.ammo;p.reserve=choice.reserve
    }
    if(!p.ammo)reload(p)
    emit(choice.type==='shield'?'shield':'take',p,choice)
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
    const c=cars.find(c=>c.hp>0&&closeHeight(p,c)&&within(p,c,4.5)&&abs(c.speed)<=3&&c.lock<=time&&clear(p,{...c,car:c.id}))
    if(!c)return
    if(c.driver!==null&&(sameTeam(p,get(c.driver))||!leave(get(c.driver))))return
    c.driver=p.slot;c.speed=0;c.lock=time+2
    p.control={};p.pull=null;p.refill=0
    p.driver=new Driver(p.slot,traffic)
    Object.assign(p.driver,{x:c.x,y:c.y,z:c.z,a:c.a,vehicle:c})
    Object.assign(p,{x:c.x,y:c.y,z:c.z,a:c.a,face:c.a,car:c.id,speed:0,pitch:0,pan:0})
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
    if(p.ride||p.fall)return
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
    if(p.car)leave(p,true)
    if(p.ride){p.y=p.ride.from;p.ride=null}
    if(p.fall){p.y=p.fall.to;p.fall=null}
    p.rank=alive().length
    p.alive=false;p.hp=0;p.speed=0
    if(source)source.kills++
    drop(p)
    if(p.heals)place('heal',p.x,p.z,p.y)
    p.heals=0
    emit('down',source||p,p,null,reason?{reason}:undefined)
  }
  function loseHP(q,amount,source){
    if(!q.alive||sameTeam(q,source))return
    const blocked=min(q.shield,amount)
    q.shield-=blocked
    q.hp-=amount-blocked
    if(q.hp<=0)down(q,source)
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
    // Only the speed lost at contact counts. A car pushing against the
    // same obstacle cannot keep dealing damage while the stick is held.
    if(!contact||loss<=8||time<car.bumpAt)return
    const wear=round((loss-5)*3.2)
    car.bumpAt=time+.85
    if(contact.slot){
      const q=get(contact.slot)
      if(!q.alive||q===p||q.car||sameTeam(p,q)||!closeHeight(p,q,2))return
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
    if(!skill||time<p.readyAt||p.car||p.ride||p.fall||p.refill)return
    if(!p.ammo){reload(p);return}
    p.ammo--
    if(!p.ammo)reload(p)
    p.readyAt=time+skill.delay*(p.bot ? 2.25 : 1)
    p.alertAt=time
    const type=p.gear,focus=aiming(p)&&type!=='frost'
    const range=focus?(skill.focusedRange??skill.range*1.2):skill.range
    const arc=skill.arc*(focus?.38:1)
    const available=q=>q!==p&&q.alive&&!q.ride&&!sameTeam(p,q)&&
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
        if(diff>.006+Math.atan2(c?1.05:.48,d))return
      }else if(diff>arc)return
      // Resolve the reticle in the avatar's vertical frame. A broad assisted
      // match can earn a normal tag, never a precision bonus.
      const rise=(target.y||0)-p.y
      const viewHeight=1.38 + Math.tan(p.pitch||0)*d-rise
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
        if((sightBlocked(x,z,ty)??map.hit(x,z,.15))||covered(x,z,.05,ty)||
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
      if(!c&&type==='bloom'&&p.hp<100){
        const loss=min(q.hp,max(0,amount-q.shield))
        const healed=min(100-p.hp,Math.floor(loss*.5))
        if(healed>0){p.hp+=healed;extra={...extra,healed:cents(healed)}}
      }
      emit(type,p,c||q,c,extra)
      if(c)dent(c,amount,p)
      else{
        if(type==='frost')q.slowUntil=time+.85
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
        other.pull={...center,until:time+.38}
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
    if(!b||p.car||p.ride||p.fall)return
    const to=p.y>1?0:b.h
    p.ride={from:p.y,to,until:time+1.8}
    p.pull=null;p.control={};p.tap=false;p.speed=0
  }
  function changeLevel(p,dt){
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
        const damage=round(max(0,f.from-p.y-4)*11)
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
      const driver=p.driver,previous=driver.speed
      driver.step(dt,m)
      const {x,z,a,speed}=driver
      const y=floorY(x,z,p.y)
      driver.y=driver.vehicle.y=y
      Object.assign(p,{x,y,z,a,face:a,speed})
      driver.vehicle.speed=speed
      impact(p,driver.vehicle,driver.contact,abs(previous-speed))
      return
    }
    p.a=wrap(p.a+dt*(m.turn||0)*2.7)
    const target=(m.walk||aiming(p)?SPEED.walk:m.run?SPEED.run:SPEED.jog)*(time<p.slowUntil ? .48 : 1)
    const rate=min(target,p.speed+dt*24)
    const x=m.x||0,y=m.y||0,scale=rate*dt/max(1,hypot(x,y))
    let dx=(x*cos(p.a)+y*sin(p.a))*scale,dz=(x*sin(p.a)-y*cos(p.a))*scale
    if(p.pull&&time<p.pull.until){
      // Apply the pull through ordinary movement checks, never teleport.
      const k=min(1,dt*SPEED.run/max(.01,dist(p,p.pull)))
      dx=.35*dx+(p.pull.x-p.x)*k
      dz=.35*dz+(p.pull.z-p.z)*k
    }
    const ox=p.x,oz=p.z
    const open=(u,v)=>{
      const y=floorY(u,v,p.y)
      if(players.some(q=>q!==p&&q.alive&&!q.car&&!q.ride&&abs(q.y-y)<1.3&&within(q,{x:u,z:v},.68)))return false
      if(y-p.y>.45||!floor(u,v,.4,p.y))return false
      if(p.y-y>1){
        // Clear the ledge and require a free landing before leaving a roof.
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
    if(p.fall){
      p.x=p.fall.x;p.z=p.fall.z;p.speed=0;p.pull=null;p.tap=false
      return
    }
    p.y=floorY(p.x,p.z,p.y)
    p.speed=hypot(p.x-ox,p.z-oz)/dt
    p.face=p.speed>.1&&!m.fire&&!aiming(p)?Math.atan2(p.x-ox,oz-p.z):p.a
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
    const visible=q=>{
      if(q===p||!q.alive||q.ride||sameTeam(p,q)||(!q.bot&&q.alertAt>time))return false
      const d=dist(p,q)
      if(d>48||d>4&&abs(wrap(bearing(p,q)-p.a))>1.04)return false
      return clear(p,q)
    }
    const other=nearest(players.filter(visible))
    // Memory stores a position, never a live reference to an unseen player.
    if(other){
      if(p.tracking!==other.slot)p.reactAt=time+.44+rand()*.52
      p.memory={x:other.x,z:other.z,until:time+1.4+rand()*.8}
    }
    p.tracking=other?.slot||null
    const skill=(p.ammo||p.reserve)?GEAR[p.gear]:null
    if(p.gear&&!p.ammo)reload(p)
    const storm=dist(p,zone)>max(2,zone.r-10)
    const finds=loot.filter(i=>i.id!==p.ignore&&closeHeight(p,i)&&within(p,i,48)&&
      (!GEAR[i.type]||i.ammo+i.reserve)&&clear(p,i,.45))
    const gear=!skill&&nearest(finds.filter(i=>GEAR[i.type]||p.gear&&i.type==='ammo'))
    const supply=skill && (time<p.seekUntil||p.hp<60||!p.reserve) && nearest(finds.filter(i=>
      i.type==='shield'&&p.shield<15 || i.type==='heal'&&p.heals<1||i.type==='ammo'&&!p.reserve))
    if(!p.patrol||time>=p.patrol.until||dist(p,p.patrol)<3||p.speed<.03){
      const a=rand()*PI*2,r=15+rand()*42
      p.patrol={x:clamp(p.x+sin(a)*r,-60,68),z:clamp(p.z+cos(a)*r,45,630),until:time+3+rand()*5}
    }
    const trail=skill&&p.memory?.until>time?p.memory:null
    const goal=storm ? zone : gear || supply || trail || p.patrol
    const distance=dist(p,goal)
    if(p.car){
      const delta=wrap(bearing(p,goal)-p.a)
      const stop=distance<50||abs(delta)>.9||time>=p.stopAt||time>=p.checkAt&&abs(p.speed)<1
      if(stop&&abs(p.speed)<=3)leave(p)
      if(p.car)return p.brain={x:clamp(delta*2,-1,1),y:stop?0:1,brake:stop}
    }else if(skill&&distance>44&&time>=(p.retryCar||0)&&cars.some(c=>c.hp>0&&!c.driver&&within(p,c,4.3))){
      p.retryCar=time+12
      car(p)
      if(p.car){
        p.stopAt=time+6;p.checkAt=time+1
        return p.brain={x:0,y:1}
      }
    }
    const engage=skill&&other&&time>=p.reactAt&&time>p.seekUntil&&within(p,other,skill.range*.94)
    if(engage&&!storm){
      p.a=wrap(bearing(p,other)+(rand()-.5)*.25)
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
        if(!floor(x,z,.54,p.y)){free=false;break}
      }
      if(free){p.a=wrap(turn);break}
    }
    return p.brain={y:distance>.8?1:0,run:true,fire:!!engage}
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
    if(!practice)zone.r=radius(time)
    while(later.length&&time>=later[0].at){
      const q=later.shift()
      if(floor(q.x,q.z,.4,q.y))place(q.type,q.x,q.z,q.y)
    }
    while(effects.length&&effects[0].time<time-.4)effects.shift()
    traffic.actors=cars.concat(players.filter(p=>p.alive&&!p.car).map(p=>({slot:p.slot,x:p.x,z:p.z,y:p.y,a:p.a,half:0,radius:.43})))
    const firing=[]
    for(const p of players) {
      if(!p.alive)continue
      updateReload(p)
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
      const survivors=alive()
      if(survivors.length===1||teams&&survivors.every(v=>sameTeam(v,survivors[0])))break
      p.hp-=dt*(zone.r>100?5:zone.r>20?9:17)
      if(p.hp<=0)down(p,null)
    }
    const standing=alive()
    if(standing.length<=1||teams&&standing.every(v=>sameTeam(v,standing[0])))finish(standing[0])
  }
  function step(dt) {
    if(!Number.isFinite(dt)||dt<=0||phase==='over')return
    const steps=Math.ceil(min(dt,210)*30)
    for(let i=0;i<steps&&phase==='playing';i++)advance(min(dt,210)/steps)
  }
  function snapshot({includeCover=true}={}) {
    return {
      phase,time:cents(time),winner,teams,winnerTeam,
      players:players.map(p=>({
        slot:p.slot,team:p.team,bot:p.bot,x:cents(p.x),y:cents(p.y),z:cents(p.z),a:precision(p.a),face:precision(p.face),
        level:p.fall?'fall':p.y<-.15?'tunnel':p.y>1?'roof':buildingAt(p.x,p.z)?'inside':'street',
        lift:!!(p.alive&&!p.car&&!p.ride&&!p.fall&&liftAt(p.x,p.z)),riding:p.ride?cents(p.ride.until-time):0,
        ammo:p.ammo,reserve:p.reserve,capacity:capacity(p),reload:cents(max(0,p.refill-time)),
        aim:aiming(p),pitch:p.alive&&currentInput(p)?cents(p.pitch):0,pan:p.alive&&currentInput(p)?cents(p.pan):0,
        hp:Math.ceil(p.hp),shield:p.shield,kills:p.kills,gear:p.gear,heals:p.heals,
        car:p.car,alive:p.alive,rank:p.rank,speed:cents(p.speed)
      })),
      cars:cars.map(c=>({id:c.id,kind:c.kind,hp:c.hp,x:cents(c.x),y:cents(c.y),z:cents(c.z),a:precision(c.a),speed:cents(c.speed),driver:c.driver})),
      loot:loot.map(i=>({...i})),effects:effects.map(e=>({...e})),
      ...(includeCover?{cover:cover.map(b=>({...b}))}:{}),
      zone:{...zone,r:cents(zone.r)}
    }
  }
  return {step,input,action,snapshot}
}
