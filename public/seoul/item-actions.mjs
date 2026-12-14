// All placement and inventory changes are authoritative on the room clock.
import {ITEMS,isItem,inSmoke} from './powers.mjs'
import {dist,vehicleBody} from './drive.mjs'
import {active,hidden,reveal} from './animal-actions.mjs'
import {groundY,floorY,buildingAt,ceilingY} from './levels.mjs'
import {drawDeck} from './city-events.mjs'

const {sin,cos,abs,min,max,hypot,round}=Math
const pos=p=>({x:p.x,y:p.y,z:p.z})
const ahead=(p,d,a=p.a)=>({x:p.x+sin(a)*d,z:p.z-cos(a)*d,y:p.y})
const close=(p,q,r)=>abs(p.y-q.y)<1.45&&dist(p,q)<r
const timed=(p,key,t)=>p.mods[key]>t+1e-7
export const sizeOf=(p,t)=>timed(p,'tiny',t)?1/3:timed(p,'giant',t)?3:1

export function itemActions({players,cars,cover,changedCover,fields,addField,smokes,place,loot,floor,clear,
  sameTeam,emit,talent,seed,solid,collapsed,visible}){
  let serial=0
  const decoys=[],traps=new Map(),history=new Map()
  const bonus=drawDeck(['clone','scan','reflect','magnet','log','tiny','giant','cloak'],seed^0xab91)
  const occupied=(o,ignore,r=.8)=>players.some(q=>q.alive&&q!==ignore&&close(q,o,r))
  function safe(o,p,r=.46){
    return abs(floorY(o.x,o.z,o.y)-o.y)<.4&&floor(o.x,o.z,r,o.y)&&!occupied(o,p)
  }
  function nearby(p,q){
    if(safe(q,p))return q
    for(let i=0;i<60;i++){
      const o=ahead(q,.75+i*.067,i*2.4)
      if(safe(o,p))return o
    }
  }
  function relocate(p,o){
    Object.assign(p,pos(o),{speed:0,pull:null,tap:false})
  }
  function foe(p,q,t,r){
    return q!==p&&q.alive&&!q.ride&&!q.hop&&!q.fall&&!q.car&&!q.carry&&!sameTeam(p,q)&&
      q.protectedUntil<=t&&!active(q,'turtle',t)&&!hidden(q,t)&&!inSmoke(p,q,smokes)&&
      dist(p,q)<=r&&visible(p,q)&&abs(p.y-q.y)<3&&clear(p,q)
  }
  function facing(p,t,r){
    let best,cost=Infinity
    for(const q of players){
      if(!foe(p,q,t,r))continue
      const d=dist(p,q),dot=((q.x-p.x)*sin(p.a)-(q.z-p.z)*cos(p.a))/max(.01,d)
      const score=d/r+.9*(1-dot)
      if(dot>.84&&score<cost){cost=score;best=q}
    }
    return best
  }
  function modify(p,key,t){p.mods[key]=t+ITEMS[key].duration}
  function buff(p,t){
    const entries=Object.entries(p.mods).filter(([key,at])=>at>t+1e-7&&!['bees','chicken','bubble'].includes(key))
    const [key,until]=entries.sort((a,b)=>b[1]-a[1])[0]||[null,0]
    p.buff=key;p.buffUntil=until
  }
  function copies(p,t,angles=[-1.33,0,1.33],duration=7){
    for(const angle of angles){
      const a=p.a+angle
      decoys.push({id:++serial,...pos(p),slot:p.slot,avatar:p.avatar,team:p.team,a,until:t+duration,speed:7.4})
    }
  }
  function wall(p,t){
    const sideways=abs(cos(p.a))>.707
    for(const d of [3,2.5,3.7,4.5]){
      const o=ahead(p,d),w=sideways?5:.6,depth=sideways?.6:5
      if(!clear(p,o))continue
      let ok=true
      for(let k=-2.25;k<=2.25;k+=.45){
        const pt={...o,x:o.x+(sideways?k:0),z:o.z+(sideways?0:k)}
        if(!safe(pt,p,.41)){ok=false;break}
      }
      if(!ok)continue
      addField('wall',p,t,12,2.5,{...o,w,d:depth,h:2.8})
      return true
    }
  }
  function portal(p,t){
    for(const a of [0,.38,-.38,.8,-.8])for(let d=34;d>=9;d-=2){
      const end=ahead(p,d,p.a+a)
      if(!safe(end,p,1.05))continue
      const first=addField('portal',p,t,14,1.35)
      const last=addField('portal',p,t,14,1.35,{...end,pair:first.id})
      first.pair=last.id
      p.exitDoor=first.id
      return true
    }
  }
  function taxi(p,t){
    if(abs(p.y)>.1||buildingAt(p.x,p.z))return
    for(const diff of [0,.5,-.5,1,-1,1.57,-1.57,Math.PI]){
      const a=p.a+diff
      let distance=0
      for(let d=3.6;d<=20;d+=.4){
        const q=ahead(p,d,a)
        if(occupied(q,p,2.8)||[-1.4,0,1.4].some(v=>{
          const o=ahead(q,v,a)
          return !floor(o.x,o.z,1.14)||groundY(o.x,o.z)!==0||buildingAt(o.x,o.z,1.2)
        }))break
        distance=d
      }
      if(distance<7)continue
      const target=ahead(p,3.6,a)
      cars.push({id:cars.length+1,...ahead(p,distance,a),a:a+Math.PI,hp:100,speed:9,kind:'sedan',
        driver:null,taxi:true,destination:target,bumpAt:0,lock:t+.25})
      return true
    }
  }
  function fit(p,t){
    if(timed(p,'giant',t)&&!p.hop&&!p.fall&&!p.car&&
        (p.ride||ceilingY(p.x,p.z,p.y,collapsed)-p.y<5||!floor(p.x,p.z,.87,p.y))){
      delete p.mods.giant
      buff(p,t)
    }
  }
  function power(p,t){
    if(timed(p,'recall',t)){
      const anchor=fields.find(f=>f.slot===p.slot&&f.type==='recall')
      const target=anchor&&nearby(p,anchor)
      if(!target)return '귀환 지점에 공간이 없어요'
      relocate(p,target);anchor.until=t;delete p.mods.recall;buff(p,t)
      emit('power',p,p,null,{ability:'recall'})
      return
    }
    const key=p.item
    if(!isItem(key)||p.buffUntil>t+1e-7||key==='life'&&p.bonusLife)return
    let target=p,extra
    const positive=k=>{
      if(k==='clone')copies(p,t)
      modify(p,k,t)
    }
    switch(key){
      case 'life':p.bonusLife=true;p.respawns++;break
      case 'smoke':
        smokes.push({id:++serial,...pos(p),r:7.5,until:t+ITEMS.smoke.duration})
        modify(p,key,t);break
      case 'swap':case 'bubble':case 'chicken':{
        target=facing(p,t,key==='swap'?32:24)
        if(!target)return '정면 '+(key==='swap'?32:24)+'m 안에 보이는 상대가 필요해요'
        if(key==='swap'){
          // A tiny player can stand under a car or closer to a wall than
          // the other participant. Check both destinations before moving either.
          if(!floor(target.x,target.z,.4,target.y)||!floor(p.x,p.z,.4,p.y))
            return '상대와 자리를 바꿀 공간이 부족해요'
          const start=pos(p)
          relocate(p,target);relocate(target,start);fit(target,t)
        }else{
          if(key==='bubble'&&!talent.launch(target,t,'bubble',{duration:3,distance:0}))return '위쪽이 막혀 있어요'
          if(key==='chicken'){reveal(target);target.skillUntil=0;target.tap=false}
          modify(target,key,t)
        }
        reveal(p);p.protectedUntil=0;break
      }
      case 'rewind':{
        const past=history.get(p)?.findLast(v=>v.at<=t-5+1e-6)
        if(!past)return '5초 전 기록이 생기면 사용할 수 있어요'
        const q=nearby(p,past)
        if(!q)return '5초 전 위치가 막혀 있어요'
        relocate(p,q);p.hp=past.hp;break
      }
      case 'balloon':
        if(!talent.launch(p,t,'balloon'))return '하늘이 열린 곳에서 사용하세요'
        break
      case 'wall':if(!wall(p,t))return '앞쪽에 장벽을 세울 공간이 필요해요'
        break
      case 'portal':if(!portal(p,t))return '다른 방향으로 문을 열어 보세요'
        break
      case 'pad':addField('pad',p,t,16,1.35);break
      case 'taxi':if(!taxi(p,t))return '넓은 도로에서 택시를 불러 보세요'
        break
      case 'trap':{
        const q=[3,2,1,0].map(n=>ahead(p,n)).find(o=>safe(o,p)&&clear(p,o))
        if(!q)return '보급품을 놓을 공간이 필요해요'
        const bait=place('heal',q.x,q.z,q.y)
        traps.set(bait.id,p);break
      }
      case 'giant':
        if(ceilingY(p.x,p.z,p.y,collapsed)-p.y<5||!safe(p,p,.9))return '넓고 높은 공간이 필요해요'
        positive(key);break
      case 'recall':addField('recall',p,t,10,1);positive(key);break
      case 'bees':{
        const targets=players.filter(q=>foe(p,q,t,16))
        if(!targets.length)return '주변 16m 안에 상대가 없어요'
        for(const q of targets)modify(q,key,t)
        reveal(p);p.protectedUntil=0;break
      }
      case 'lucky':{
        const combo=[]
        while(combo.length<2){
          const k=bonus()
          if(combo.includes(k)||k==='giant'&&(combo.includes('tiny')||!safe(p,p,.9)||ceilingY(p.x,p.z,p.y,collapsed)-p.y<5)
            ||k==='tiny'&&combo.includes('giant'))continue
          combo.push(k);positive(k)
        }
        extra={combo};break
      }
      default:positive(key)
    }
    p.item=null;buff(p,t)
    emit('power',p,target,null,{ability:key,...extra})
  }
  function trap(item,p,t){
    const owner=traps.get(item.id)
    if(!owner)return false
    if(owner===p||sameTeam(owner,p))return 'friend'
    if(t===undefined)return true
    p.markedUntil=t+5
    traps.delete(item.id)
    emit('power',owner,p,null,{ability:'trap'})
    return true
  }
  function defend(q,source,t){
    if(!source?.alive||q.car)return
    if(timed(q,'log',t)&&!q.ride&&!q.fall&&!q.hop&&!q.carry){
      for(const sign of [1,-1])for(const d of [5,3,2]){
        const o=ahead(q,d,q.a+sign*Math.PI/2)
        if(!safe(o,q))continue
        addField('log',q,t,3,.5);relocate(q,o)
        delete q.mods.log;buff(q,t)
        emit('power',q,q,null,{ability:'log'})
        return 'log'
      }
    }
    if(timed(q,'reflect',t)){
      emit('power',q,source,null,{ability:'reflect'})
      return 'reflect'
    }
  }
  function push(p,x,z,dx,dz){
    if(!dx&&!dz)return
    for(const [i,b] of cover.entries()){
      if(b.heldBy||abs(b.x-x)>b.w/2+.94||abs(b.z-z)>b.d/2+.94||abs(p.y-(b.y||0))>1)continue
      const u=b.x+dx*1.08,v=b.z+dz*1.08
      // Test the leading edge without counting the block against itself.
      let open=true
      for(const s of [-1,0,1]){
        const x=dx?u+Math.sign(dx)*(b.w/2+.13):u+s*(b.w/2-.12)
        const z=dz?v+Math.sign(dz)*(b.d/2+.13):v+s*(b.d/2-.12)
        if(!floor(x,z,.12,p.y)||occupied({x,z,y:p.y},p,.75)||abs(floorY(x,z,p.y)-p.y)>.2){open=false;break}
      }
      if(open){b.x=u;b.z=v;changedCover.add(i)}
    }
  }
  function tinyStep(p,x,z,t){
    if(solid(x,z,.14,p.y)||cars.some(c=>abs(c.y-p.y)<1.65&&(c.driver||c.speed)&&vehicleBody(x,z,c,.14)))return false
    if(floor(x,z,.43,p.y))p.lastOpen={x,z,y:p.y}
    return true
  }
  function animate(t,dt){
    for(let i=decoys.length-1;i>=0;i--){
      const d=decoys[i]
      if(t>=d.until){decoys.splice(i,1);continue}
      const o=ahead(d,d.speed*dt)
      if(floor(o.x,o.z,.39,o.y)&&abs(floorY(o.x,o.z,o.y)-d.y)<.4){
        Object.assign(d,o,{y:floorY(o.x,o.z,o.y)})
      }else d.a+=1.37
    }
    for(const c of cars){
      if(!c.destination)continue
      const d=dist(c,c.destination),step=min(d,dt*9),o=ahead(c,step)
      if(d<=.01||!c.hp||c.heldBy||c.driver||occupied(ahead(o,2),null,1.25)||
        cars.some(v=>v!==c&&close(v,o,3.25))||solid(o.x,o.z,1.12,c.y,true)){
        c.speed=0;c.destination=null
      }else Object.assign(c,o)
    }
  }
  function tick(t,dt){
    for(let i=fields.length-1;i>=0;i--)if(fields[i].until<=t+1e-7)fields.splice(i,1)
    animate(t,dt)
    for(const p of players){
      if(!p.alive)continue
      if(p.mods.tiny&&!timed(p,'tiny',t)&&!p.hop&&!p.car&&!p.ride&&!p.fall&&!floor(p.x,p.z,.4,p.y)){
        const q=nearby(p,p)||p.lastOpen
        if(q)relocate(p,q)
      }
      for(const key in p.mods)if(!timed(p,key,t))delete p.mods[key]
      buff(p,t)
      fit(p,t)
      if(!history.has(p))history.set(p,[])
      const h=history.get(p)
      if(!h.length||t-h.at(-1).at>=.09){
        // While airborne or riding, remember the nearest usable floor. A
        // rewind must not place someone inside a parked car or between levels.
        const at=p.hop?.safe||p
        const y=p.ride?p.ride.from:p.fall?p.fall.to:at.y
        h.push({x:at.x,y,z:at.z,at:t,hp:p.hp})
      }
      while(h.length&&h[0].at<t-5.3)h.shift()
      if(p.fall||p.car||p.ride||p.hop)continue
      if(timed(p,'magnet',t))for(const i of loot){
        const d=dist(p,i)
        if(d<1.25||d>16||abs(p.y-i.y)>1.2||i.unlock>t||i.id===p.ignore||!clear(p,i,.5))continue
        const k=min(.98,dt*18/d)
        i.x=round((i.x+(p.x-i.x)*k)*100)/100;i.z=round((i.z+(p.z-i.z)*k)*100)/100
        i.y=floorY(i.x,i.z,p.y)
      }
      if(p.carry||timed(p,'chicken',t))continue
      if(p.exitDoor&&!fields.some(f=>f.id===p.exitDoor&&close(p,f,f.r+.5)))p.exitDoor=0
      for(const f of fields){
        if(!close(p,f,f.r))continue
        if(f.type==='portal'&&!p.exitDoor){
          const end=fields.find(v=>v.id===f.pair),q=end&&nearby(p,end)
          if(q){relocate(p,q);fit(p,t);p.exitDoor=end.id;emit('power',p,p,null,{ability:'portal'});break}
        }
        if(f.type==='pad'&&p.pad!==f.id&&talent.launch(p,t,'pad')){
          p.pad=f.id;break
        }
      }
      if(p.pad&&!fields.some(f=>f.id===p.pad&&close(p,f,f.r+.5)))p.pad=0
    }
  }
  function reset(p){
    history.delete(p)
    for(const f of fields)if(f.slot===p.slot&&f.type==='recall')f.until=0
    p.mods={};p.markedUntil=p.pad=p.exitDoor=0;p.lastOpen=null
  }
  function snapshot(t){
    return {fields:fields.map(f=>({...f})),decoys:decoys.map(d=>({...d})),
      movedCover:Array.from(changedCover,index=>({index,...cover[index]}))}
  }
  return {copies,power,trap,defend,push,tinyStep,tick,reset,snapshot}
}
