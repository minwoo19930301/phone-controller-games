// A private random stream keeps the draw independent of inputs and bot decisions.
import {busAt} from './bus-route.mjs'
import {dist} from './drive.mjs'
import {groundY,buildingAt} from './levels.mjs'

export const EVENTS={
  blackout:['서울 대정전','비상등을 따라 이동하세요'],
  rain:['폭우','시야가 짧아지고 차량이 미끄러워요'],
  flood:['지하도 침수','터널 양쪽 출구로 대피하세요'],
  bus:['폭주 버스','세종대로와 지하도 중앙을 피하세요'],
  smog:['미세먼지 경보','짙은 황사로 멀리 보기 어려워요'],
  moon:['달의 중력','점프 버튼으로 높이 뛰어요'],
  festival:['풍선 축제','풍선을 따라 힐팩이 내려와요'],
  bounty:['현상금','선두의 위치가 지도에 공개돼요'],
  blessing:['이순신 장군의 가호','동상 주변에서 체력을 회복해요']
}
export function drawDeck(list,seed){
  const deck=[]
  return ()=>{
    if(!deck.length)deck.push(...list)
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    return deck.splice(Math.floor(deck.length*seed/4294967296),1)[0]
  }
}

export function cityEvents({maxHP=5,players,loot,cars,place,floor,loseHP,emit,seed}){
  const draw=drawDeck(Object.keys(EVENTS),seed^0xa21f08cb)
  let at=20,current=null,next=draw()
  const victims=new Set()
  function drop(at){
    // One pack per remaining player keeps small matches uncluttered.
    for(const [i,runner] of players.entries()){
      if(!runner.alive)continue
      for(let n=0;n<40;n++){
        const a=(n+i)*2.4,r=8+n*.45
        const u=Math.round(runner.x+Math.cos(a)*r),v=Math.round(runner.z+Math.sin(a)*r)
        if(!floor(u,v,.8)||groundY(u,v)!==0||buildingAt(u,v,1)||loot.some(q=>dist(q,{x:u,z:v})<2.6))continue
        const item=place('heal',u,v)
        item.unlock=item.dropAt=at+6+i*.55
        break
      }
    }
  }
  function tick(t){
    if(current&&t+1e-7>=current.until)current=null
    if(t+1e-7>=at){
      current={id:next,at,until:at+20}
      if(next==='bounty'){
        const leader=players.filter(p=>p.alive).sort((a,b)=>b.kills-a.kills||b.hp-a.hp||b.shield-a.shield||a.slot-b.slot)[0]
        current.target=leader?.slot
      }
      if(next==='blessing')Object.assign(current,{x:11.97,z:552.93,r:18})
      if(next==='festival')drop(at)
      if(next==='bus')victims.clear()
      // Leave forty seconds of normal play between effects. Keep the final
      // district-wide waves free of competing weather and event warnings.
      at=at>=200?Infinity:at+60
      next=draw()
    }
    const e=current
    if(!e)return
    if(e.id==='bus'){
      Object.assign(e,busAt(t-e.at))
      for(const p of players){
        if(!p.alive||victims.has(p.slot)||Math.abs(p.y-e.y)>2.8||Math.abs(p.x-e.x)>1.85||Math.abs(p.z-e.z)>5.7)continue
        victims.add(p.slot)
        emit('bump',{...e,slot:0},p)
        if(p.car){
          const c=cars[p.car-1]
          c.hp=Math.max(1,c.hp-40);p.driver.speed=c.speed=-4
        }else{
          p.pull={x:p.x+(p.x>e.x?4:-4),z:p.z+2,until:t+.75}
          loseHP(p,35,null,'bus')
        }
      }
    }else if(e.id==='flood'||e.id==='blessing'){
      for(const p of players){
        if(!p.alive)continue
        if(e.id==='flood'&&p.y< -1.5&&t-e.at>=6&&t>=(p.floodAt||0)){
          loseHP(p,35,null,'flood');p.floodAt=t+4
        }else if(e.id==='blessing'&&p.hp<maxHP&&Math.abs(p.y)<1&&dist(p,e)<=e.r&&t>=(p.blessAt||0)){
          p.hp++;p.blessAt=t+2;emit('heal',p)
        }
      }
    }
  }
  return {tick,get current(){return current},upcoming:t=>t>=at-5?{id:next,at}:null}
}
