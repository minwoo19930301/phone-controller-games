// Room-only rules. A phone requests a slot action; the room determines the
// avatar, nearby players, usable inventory and remaining time for that slot.
import {SKILLS,ITEMS,isItem,inSmoke} from './powers.mjs'
import {dist} from './drive.mjs'
import {floorY,buildingAt} from './levels.mjs'

const {abs,sin,cos,max,min,hypot}=Math
const left=(until,time)=>max(0,Math.round((until-time)*100)/100)
export const active=(p,id,time)=>p.skillUntil>time+1e-7&&SKILLS[p.avatar].id===id
export const hidden=(p,time)=>active(p,'fox',time)||p.buff==='cloak'&&p.buffUntil>time+1e-7
export function reveal(p){
  if(SKILLS[p.avatar].id==='fox')p.skillUntil=0
  if(p.buff==='cloak'){p.buffUntil=0;p.buff=null}
}
export function status(p,time){
  return {
    avatar:p.avatar,skillLeft:left(p.skillUntil,time),cooldown:left(p.skillReady,time),
    item:p.item,buff:p.buffUntil>time+1e-7?p.buff:null,buffLeft:left(p.buffUntil,time),bonusLife:p.bonusLife,
    cloaked:hidden(p,time),sight:active(p,'owl',time)?46:0,
    radar:p.buff==='scan'&&p.buffUntil>time+1e-7?110:active(p,'dog',time)?85:0
  }
}

export function actions({players,smokes,emit,clear,floor,take,loseHP,sameTeam,maxHP}){
  let cloudId=0
  function fog(p,time,r,duration){
    smokes.push({id:++cloudId,x:p.x,y:p.y,z:p.z,r,until:time+duration})
  }
  function power(p,time){
    const key=p.item
    if(!isItem(key)||p.buffUntil>time+1e-7||key==='life'&&p.bonusLife)return
    const {duration}=ITEMS[key]
    if(key==='life'){p.bonusLife=true;p.respawns++}
    if(key==='smoke')fog(p,time,7.5,duration)
    p.buff=duration?key:null;p.buffUntil=time+duration;p.item=null
    emit('power',p,p,null,{ability:key})
  }
  const occupied=(p,x,z,y)=>players.some(q=>q!==p&&q.alive&&!q.car&&abs(q.y-y)<1.45&&hypot(x-q.x,z-q.z)<.78)
  // Validate the whole parabolic arc before leaving the ground. Never hop
  // between floors, through buildings or through the roof of an underpass.
  function launch(p,time,duration){
    const sx=sin(p.a),sz=-cos(p.a)
    for(const length of [6.8,5.4,4.2,3.1]){
      const dx=length*sx,dz=length*sz
      let open=true
      for(let i=1;i<=36;i++){
        const f=i/36,x=p.x+dx*f,z=p.z+dz*f
        if(abs(floorY(x,z,p.y)-p.y)>.12||buildingAt(x,z,.38)||
           !floor(x,z,.39,p.y+8.5*f*(1-f))||i===36&&occupied(p,x,z,p.y)){open=false;break}
      }
      if(!open)continue
      p.hop={x:p.x,y:p.y,z:p.z,dx,dz,at:time,duration}
      p.pull=null
      return true
    }
    return false
  }
  function hop(p,time,stop=false){
    const h=p.hop
    const f=stop?0:min(1,(time-h.at)/h.duration)
    p.x=h.x+h.dx*f;p.z=h.z+h.dz*f;p.y=h.y+8.5*f*(1-f)
    p.speed=hypot(h.dx,h.dz)/h.duration
    if(f>=1||stop){
      // A car or another player may have moved into the landing space.
      for(let i=0;i<=32;i++){
        const t=f*(1-i/32),x=h.x+h.dx*t,z=h.z+h.dz*t
        if(!floor(x,z,.4,h.y)||occupied(p,x,z,h.y))continue
        p.x=x;p.z=z;break
      }
      p.hop=null;p.speed=0
    }
  }
  function skill(p,time){
    if(time+1e-7<p.skillReady)return
    const {id,duration,cooldown}=SKILLS[p.avatar]
    const near=(q,r)=>q.alive&&!q.ride&&!q.car&&!q.fall&&!q.hop&&abs(p.y-q.y)<2&&dist(p,q)<=r
    const partners=r=>players.filter(q=>p===q||sameTeam(p,q)&&near(q,r)&&clear(p,q))
    const rivals=r=>players.filter(q=>q!==p&&!sameTeam(p,q)&&near(q,r)&&time>=q.protectedUntil&&
        !active(q,'turtle',time)&&!hidden(q,time)&&!inSmoke(p,q,smokes)&&clear(p,q))
    switch(id){
      case 'bear':
        for(const q of rivals(8)){
          if(active(q,'flamingo',time))continue
          const scale=5/max(.1,dist(p,q))
          q.pull={x:q.x+(q.x-p.x)*scale,z:q.z+(q.z-p.z)*scale,until:time+.68}
        }
        break
      case 'monkey':
        if(!take(p,false,14))return '가져올 수 있는 아이템이 14m 안에 없어요'
        for(let n=0;n<2;n++)if(!take(p,false,14))break
        break
      case 'rabbit':
        if(!launch(p,time,duration))return '평지에서 앞쪽에 뛸 공간을 확보하세요'
        break
      case 'fox':fog(p,time,3.8,2.4);break
      case 'panda':{
        const group=partners(10).filter(q=>q.hp<maxHP)
        if(!group.length)return '주변 팀원과 내 체력이 모두 가득 찼어요'
        for(const q of group)q.hp=min(maxHP,q.hp+1)
        break
      }
      case 'penguin':
        for(const q of rivals(10))if(!active(q,'flamingo',time))q.slowUntil=max(q.slowUntil,time+duration)
        break
      case 'tiger':
        for(const q of rivals(6))if((q.x-p.x)*sin(p.a)-(q.z-p.z)*cos(p.a)>.38*dist(p,q))loseHP(q,35,p)
        break
      case 'elephant':
        for(let i=smokes.length-1;i>=0;i--){
          const s=smokes[i]
          if(dist(p,s)<=12+s.r&&abs(s.y-p.y)<5)smokes.splice(i,1)
        }
        for(const q of partners(12))q.shield=min(50,q.shield+25)
        break
      case 'flamingo':p.slowUntil=0;p.pull=null;break
    }
    if(['bear','tiger','penguin'].includes(id)){
      p.protectedUntil=0;p.alertAt=time;reveal(p)
    }
    p.skillUntil=time+duration;p.skillReady=time+cooldown
    emit('skill',p,p,null,{ability:id})
  }
  return {skill,power,hop}
}
