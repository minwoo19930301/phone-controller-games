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
  const buildings=BUILDINGS.slice(),fallen=new Set()
  const times=[FIRST_IMPACT,118,135,150,164,177,189,200,210,219,227,235,243,251,260,270,280,290,300]
  const forecast=[]
  function schedule(x,z,r,at,b){
    if(b&&fallen.has(b.id))b=null
    const y=b?b.h:floorY(x,z)
    const s={id:forecast.length+1,x:round(x),z:round(z),y:round(y),r:round(r),at:round(at)}
    if(b){
      s.building=b.id
      fallen.add(b.id)
      const i=buildings.indexOf(b)
      if(i>=0)buildings.splice(i,1)
    }
    forecast.push(s)
  }
  const {minX,minZ,maxX,maxZ}=bounds
  const w=maxX-minX,d=maxZ-minZ
  for(const [i,time] of times.entries()){
    if(time<251){
      const n=Math.min(32,7+2*i)
      // Vary both the lane and the order. A new landmark is struck every
      // other wave at the latest. Never select a building from a player list.
      if(!(i%2)&&buildings.length){
        const b=take(buildings)
        schedule(b.x,b.z,Math.hypot(b.w,b.d)*.5+1,time,b)
      }
      const bands=Array.from({length:n},(_,k)=>k)
      for(let j=0;j<n;j++){
        const x=minX+6+rand()*(w-12),z=minZ+(take(bands)+.1+.8*rand())*d/n
        const b=buildingAt(x,z)
        if(b&&!fallen.has(b.id)){
          schedule(b.x,b.z,Math.hypot(b.w,b.d)*.5+1,time+3*j/n,b)
        }else schedule(x,z,9+i*.95+rand()*4,time+3*j/n)
      }
    }else{
      // Late volleys wash over every district in a different order. For
      // the last waves the whole field resolves within one simulation tick.
      const cells=Array.from({length:36},(_,j)=>j)
      const span=time<260?3:time<270?1.6:time<280?.75:0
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
