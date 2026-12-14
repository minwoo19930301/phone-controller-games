// Room-only rules. The client requests an action, never a duration or target.
import {SKILLS,SCOUT,inSmoke} from './powers.mjs'
import {dist,clamp,wrap} from './drive.mjs'
import {BUILDINGS,ceilingY} from './levels.mjs'
import {flight,canRebound} from './animal-flight.mjs'
import {carrying} from './animal-carry.mjs'

const {abs,sin,cos,max,min,hypot,atan2}=Math
const left=(until,time)=>max(0,Math.round(((until||0)-time)*100)/100)
export const active=(p,id,time)=>p.skillUntil>time+1e-7&&SKILLS[p.avatar].id===id
const modified=(p,id,time)=>p.mods?.[id]>time+1e-7||p.buff===id&&p.buffUntil>time+1e-7
const size=(p,time)=>modified(p,'tiny',time)?1/3:modified(p,'giant',time)?3:1
export const hidden=(p,time)=>active(p,'fox',time)||modified(p,'cloak',time)||modified(p,'box',time)
export function reveal(p){
  if(SKILLS[p.avatar].id==='fox'){p.skillUntil=0;p.disguise=null}
  if(p.mods){delete p.mods.cloak;delete p.mods.box}
  if(p.buff==='cloak'||p.buff==='box'){p.buffUntil=0;p.buff=null}
}
export function status(p,time){
  return {
    ...(p.observations?.size?{scouted:[...p.observations.values()].map(({x,z,until})=>({x,z,left:left(until,time)}))}:{}),
    avatar:p.avatar,skillLeft:left(p.skillUntil,time),cooldown:left(p.skillReady,time),
    item:p.item,buff:p.buffUntil>time+1e-7?p.buff:null,buffLeft:left(p.buffUntil,time),bonusLife:p.bonusLife,
    cloaked:hidden(p,time),sight:active(p,'owl',time)?46:0,
    radar:modified(p,'scan',time)?110:active(p,'dog',time)?85:0,
    disguise:modified(p,'box',time)?'box':active(p,'fox',time)?p.disguise:null,
    air:p.hop?.kind??null,jumpReady:canRebound(p,time),rope:p.hop?.rope??null,
    carry:p.carry??null,neck:p.neck||0,slipping:left(p.slipUntil,time)
  }
}

// These are the avenue lights and garden beds generated in city.js.
const lamps=[],trees=[]
for(let z=98;z<639;z+=33.5)for(const side of [-1,1])
  lamps.push({x:26+.027*z+side*12.4,y:9,z})
for(let z=118;z<590;z+=11.3){
  if(z<153||z>170&&z<195)continue
  trees.push({x:26+.027*z+18.9,z})
  if(z>240&&z<470&&abs(z-338)>27)trees.push({x:26+.027*z-16,z})
}
function disguise(p,cars,cover){
  if(abs(p.y)>.8)return 'bin'
  let result='bin',range=9
  for(const q of [...cars,...cover.filter(b=>b.kind==='wreck'),...trees]){
    if(q.heldBy||q.driver||abs(q.y||0)>.8||dist(p,q)>=range)continue
    result=q.kind?'car':'tree';range=dist(p,q)
  }
  if(p.x>-30&&p.x< -9&&p.z>205&&p.z<552&&range>4)return 'tree'
  return result
}
function sling(p,clear,collapsed){
  const anchors=lamps.map(rope=>({rope}))
  for(const b of BUILDINGS){
    if(collapsed.has(b.id))continue
    const x=clamp(p.x,b.x-b.w/2-.6,b.x+b.w/2+.6)
    const z=clamp(p.z,b.z-b.d/2-.6,b.z+b.d/2+.6)
    anchors.push({rope:{x,y:b.h,z},building:true})
  }
  let best=null,score=-Infinity
  for(const {rope,building} of anchors){
    const d=dist(p,rope)
    if(d<.05||d>28)continue
    const a=atan2(rope.x-p.x,p.z-rope.z),dot=cos(p.a-a)
    const rank=dot-.034*d
    if(rank<=score||!clear(p,rope,0))continue
    let yaw=a
    if(building){
      // Swing past the facade rather than pointing into the wall.
      const side=sin(p.a-a)<0?-1:1
      yaw+=side*atan2(11,max(0,d-2))
    }
    best={rope,yaw,distance:clamp(d+5,11,23),height:min(6,max(3,(rope.y-p.y)*.57))}
    score=rank
  }
  return best
}

export function actions(ctx){
  const {players,smokes,emit,clear,loseHP,sameTeam,maxHP,cars=[],cover=[],
    fields=[],addField,collapsed=new Map()}=ctx
  const {launch,hop,jump}=flight(ctx)
  const {lift,follow,drop}=carrying(ctx,size)
  function claw(p,time){
    let hit=false
    for(const q of players){
      if(q===p||sameTeam(p,q)||!q.alive||q.ride||q.car||q.fall||q.hop||abs(p.y-q.y)>=2||
         time<q.protectedUntil||active(q,'turtle',time)||hidden(q,time))continue
      const d=dist(p,q)
      if(d>6||(q.x-p.x)*sin(p.dashYaw)-(q.z-p.z)*cos(p.dashYaw)<=.38*d||
         inSmoke(p,q,smokes)||!clear(p,q))continue
      loseHP(q,35,p)
      hit=true
    }
    return hit
  }
  function skill(p,time){
    if(p.carry){
      if(time-p.lifted.at<.18)return
      if(!drop(p,time))return '내려놓을 빈 공간이 필요해요'
      return
    }
    if(canRebound(p,time))return jump(p,time)
    if(time+1e-7<p.skillReady||p.car||p.fall||p.ride||p.hop)return
    const {id,duration,cooldown}=SKILLS[p.avatar]
    const near=(q,r)=>q.alive&&!q.ride&&!q.car&&!q.fall&&!q.hop&&abs(p.y-q.y)<2&&dist(p,q)<=r
    const partners=r=>players.filter(q=>p===q||sameTeam(p,q)&&near(q,r)&&clear(p,q))
    let effect,span=duration
    switch(id){
      case 'bear':
        if(!lift(p,time)){
          if(p.shield>=50)return '보호막이 가득 찼어요. 차나 엄폐물 가까이에서 써 보세요'
          p.shield=min(50,p.shield+35)
          effect='보호막 획득';span=0
        }else effect='다시 누르면 내려놓기'
        break
      case 'monkey':{
        const opts=sling(p,clear,collapsed)
        if(!launch(p,time,'monkey',opts||{height:3,distance:11}))return '위쪽이 너무 좁아요'
        effect=opts?'줄을 잡고 이동':'앞으로 멀리뛰기'
        break
      }
      case 'rabbit':
        if(!launch(p,time,'rabbit'))return '앞쪽에 뛸 공간을 확보하세요'
        break
      case 'cat':p.slowUntil=p.slipUntil=0;p.pull=null;p.momentum=null;break
      case 'fox':
        ctx.decoy?.(p,time)
        p.disguise=disguise(p,cars,cover)
        effect='분신 출발 · 6초간 둔갑'
        break
      case 'panda':{
        let healed=0,guarded=0
        for(const q of partners(12)){
          if(q.hp<maxHP){q.hp++;healed++}
          else if(q.shield<50){q.shield=min(50,q.shield+25);guarded++}
        }
        if(!healed&&!guarded)return '체력과 보호막이 모두 가득 찼어요'
        effect=[healed&&healed+'명 회복',guarded&&guarded+'명 보호'].filter(Boolean).join(' · ')
        break
      }
      case 'turtle':
      case 'penguin':
        p.dashYaw=p.a;p.pull=null
        if(id==='turtle')p.bumps=new Map()
        else ice(p,time)
        break
      case 'tiger':
        p.dashYaw=p.a
        p.pouncing=!claw(p,time)
        effect=p.pouncing?'전방으로 도약':'발톱 적중'
        break
      case 'elephant':
        for(let i=smokes.length-1;i>=0;i--){
          const s=smokes[i]
          if(dist(p,s)<=12+s.r&&abs(s.y-p.y)<5)smokes.splice(i,1)
        }
        for(const q of partners(12))q.shield=min(50,q.shield+25)
        break
      case 'flamingo':
        // Preserve the long roof-to-roof glide. A street launch is steered
        // by the stick and never snaps to a roof on the far side of a wall.
        if(p.y<1){
          if(!launch(p,time,'glide',{short:true,height:5,distance:28,duration:2.4}))
            return '날개를 펼 공간이 필요해요'
          effect='스틱으로 비행 · 2.4초'
        }else effect='8초 안에 뛰어내리면 활공'
        p.slowUntil=0;p.pull=null
        break
    }
    if(['bear','tiger','penguin','turtle'].includes(id)){
      p.protectedUntil=0;p.alertAt=time;reveal(p)
    }
    p.skillUntil=time+span;p.skillReady=time+cooldown
    emit('skill',p,p,null,{ability:id,effect})
  }

  function ice(p,time){
    addField?.('ice',p,time,5,1.65)
    p.lastIce={x:p.x,z:p.z}
  }
  function bump(p,time){
    for(const q of players){
      if(q===p||!q.alive||q.hop||q.ride||q.car||q.fall||sameTeam(p,q)||time<q.protectedUntil||
        active(q,'turtle',time)||active(q,'flamingo',time)||time<p.bumps.get(q.slot)||
        abs(p.y-q.y)>1.2||dist(p,q)>1.65||!clear(p,q))continue
      const a=dist(p,q)>.1?atan2(q.x-p.x,p.z-q.z):p.dashYaw
      q.pull={x:q.x+5.1*sin(a),z:q.z-5.1*cos(a),until:time+.61}
      p.bumps.set(q.slot,time+.93)
    }
  }

  // Run once after regular steering and before the arena's collision checks.
  // Ice carries actual previous momentum even when the stick is released.
  function steer(p,time,dt,dx,dz){
    if(p.pouncing&&active(p,'tiger',time)){
      // Leave collision and floor resolution to normal movement.
      return {dx:dt*14*sin(p.dashYaw),dz:-dt*14*cos(p.dashYaw)}
    }
    const turtle=active(p,'turtle',time),penguin=active(p,'penguin',time)
    if(turtle||penguin){
      const limit=dt*(turtle?5.6:2.9),a=hypot(dx,dz)>.001?atan2(dx,-dz):p.a
      p.dashYaw+=clamp(wrap(a-p.dashYaw),-limit,limit)
      const step=dt*(turtle?9.5:13.5)
      return {dx:step*sin(p.dashYaw),dz:-step*cos(p.dashYaw)}
    }
    const onIce=fields.some(f=>f.type==='ice'&&f.until>time&&f.slot!==p.slot&&
      abs(f.y-p.y)<.65&&dist(p,f)<f.r&&!sameTeam(p,players.find(o=>o.slot===f.slot)))
    if(onIce&&!active(p,'flamingo',time)&&!active(p,'cat',time))p.slipUntil=time+.38
    if(time<p.slipUntil){
      const v=p.momentum||{x:dx/dt,z:dz/dt}
      const drag=Math.exp(-dt*(onIce?1.7:4.3))
      dx=drag*v.x*dt+(1-drag)*dx
      dz=drag*v.z*dt+(1-drag)*dz
    }
    p.momentum={x:dx/dt,z:dz/dt}
    return {dx,dz}
  }
  // Sample from the lifted head four times per second. A new sighting
  // refreshes a fixed map pin; losing sight never follows a moving player.
  function survey(p,time){
    if(p.neck<.55||time<p.nextSurvey)return
    p.nextSurvey=time+.25
    const eye={x:p.x,y:p.y+p.neck,z:p.z}
    const dx=sin(p.a),dz=-cos(p.a)
    for(const q of players){
      if(q===p||!q.alive||q.ride||sameTeam(p,q)||hidden(q,time))continue
      const d=dist(p,q)
      if(d>SCOUT.range||(q.x-p.x)*dx+(q.z-p.z)*dz<d*cos(SCOUT.arc))continue
      if(ctx.visible&&!ctx.visible(p,q)||inSmoke(eye,q,smokes)||!clear(eye,q,1.5))continue
      p.observations??=new Map()
      p.observations.set(q.slot,{x:Math.round(q.x*10)/10,z:Math.round(q.z*10)/10,until:time+SCOUT.memory})
    }
  }
  function tick(time,dt){
    for(const p of players){
      if(!p.alive)continue
      if(p.carry){
        if(!active(p,'bear',time)||p.fall||p.ride||heldDestroyed(p))drop(p,time,true)
        else follow(p,time)
      }
      const grounded=!p.ride&&!p.car&&!p.fall&&!p.hop
      if(p.pouncing&&(!grounded||!active(p,'tiger',time)||claw(p,time)))p.pouncing=false
      if(grounded&&active(p,'penguin',time)&&dist(p,p.lastIce)>1.45)ice(p,time)
      if(grounded&&active(p,'turtle',time))bump(p,time)
      if(p.observations?.size)for(const [slot,mark] of p.observations){
        if(mark.until<=time||!players.some(q=>q.slot===slot&&q.alive))p.observations.delete(slot)
      }
      if(active(p,'giraffe',time)&&grounded){
        const room=(ceilingY(p.x,p.z,p.y,collapsed)-p.y)/size(p,time)-1.9
        p.neck=Math.round(max(0,min(4.6,room,(p.neck||0)+dt*9,(p.skillUntil-time)*10))*100)/100
        survey(p,time)
      }else p.neck=0
    }
  }
  const heldDestroyed=p=>p.carry.car&&cars.some(c=>c.id===p.carry.car&&c.hp<=0)
  function cancel(p,time){
    if(p.hop)hop(p,time,true)
    if(p.carry)drop(p,time,true)
    p.skillUntil=0;p.slipUntil=0;p.neck=0
    p.observations?.clear();p.nextSurvey=0
    p.pouncing=false;p.momentum=null;p.bumps=null;p.lastIce=null;p.disguise=null
  }
  return {skill,jump,launch,hop,steer,tick,cancel}
}
