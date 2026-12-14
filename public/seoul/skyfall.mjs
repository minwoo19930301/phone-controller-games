import {BUILDINGS,buildingAt,floorY} from './levels.mjs'

export const WARNING_SECONDS=4.5
export const FIRST_IMPACT=100
const round=n=>Math.round(n*100)/100

// One seeded sky per round. Drawing the entire forecast up front keeps paths
// independent of player positions, loot, bots and the order phones reconnect.
export function createSkyfall(seed,bounds){
  let state=(seed^0x97b2c48d)>>>0
  const rand=()=> (state=(Math.imul(1664525,state)+1013904223)>>>0)/4294967296
  const take=list=>list.splice(Math.floor(rand()*list.length),1)[0]
  const buildings=BUILDINGS.slice()
  const times=[FIRST_IMPACT,125,145,163,181,198,214,229,243,260,280,300]
  const forecast=[]
  function schedule(x,z,r,at,b){
    const y=b?b.h:floorY(x,z)
    const s={id:forecast.length+1,x:round(x),z:round(z),y:round(y),r:round(r),at:round(at)}
    if(b)s.building=b.id
    forecast.push(s)
  }
  const {minX,minZ,maxX,maxZ}=bounds
  const w=maxX-minX,d=maxZ-minZ
  for(const [i,time] of times.entries()){
    if(time<260){
      const n=4+i
      // Reserve collapses for alternate waves. An outdoor impact cannot
      // accidentally demolish another landmark in the same volley.
      if(!(i%2)&&buildings.length){
        const b=take(buildings)
        schedule(b.x,b.z,Math.hypot(b.w,b.d)*.5+1,time,b)
      }
      const bands=Array.from({length:n},(_,k)=>k)
      for(let j=0;j<n;j++){
        const x=minX+6+rand()*(w-12),z=minZ+(take(bands)+.1+.8*rand())*d/n
        const r=7+i*.65+rand()*3
        if(!buildingAt(x,z,r))schedule(x,z,r,time+3*j/n)
      }
    }else{
      // Late volleys wash over every district in a different order. For
      // the last waves the whole field resolves within one simulation tick.
      const cells=Array.from({length:36},(_,j)=>j)
      const span=time<280?3:0
      for(let j=0;j<36;j++){
        const k=take(cells)
        schedule(minX+(k%3+.5)*w/3+rand()*3-1.5,
          minZ+(Math.floor(k/3)+.5)*d/12+rand()*3-1.5,39,time+span*j/36)
      }
    }
  }
  forecast.sort((a,b)=>a.at-b.at)
  let aired=0,landed=0,wave=0
  const visible=[]
  function advance(time,onImpact){
    while(wave<times.length&&times[wave]<=time)wave++
    while(aired<forecast.length&&forecast[aired].at<=time+WARNING_SECONDS)visible.push(forecast[aired++])
    while(visible.length&&visible[0].at<time-2.7)visible.shift()
    while(landed<forecast.length&&forecast[landed].at<=time){
      if(onImpact(forecast[landed++])===false)break
    }
  }
  return {advance,visible,get nextWave(){return times[wave]??0}}
}
