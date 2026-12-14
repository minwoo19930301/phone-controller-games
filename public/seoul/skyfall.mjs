import {BUILDINGS,buildingAt,floorY} from './levels.mjs'

export const WARNING_SECONDS=6
export const FIRST_IMPACT=100
const round=n=>Math.round(n*100)/100

// One seeded sky per round. Drawing the entire forecast up front keeps paths
// independent of player positions, loot, bots and the order phones reconnect.
export function createSkyfall(seed,bounds){
  let state=(seed^0x97b2c48d)>>>0
  const rand=()=> (state=(Math.imul(1664525,state)+1013904223)>>>0)/4294967296
  const take=list=>list.splice(Math.floor(rand()*list.length),1)[0]
  const buildings=BUILDINGS.slice()
  const times=[FIRST_IMPACT,125,145,163,181,198,214,229,243,260,280]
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
    // A late wave still leaves most of the map untouched. Space the
    // four landings apart in both time and distance, including collapses.
    const count=i<3?3:4
    const bands=Array.from({length:count},(_,k)=>k)
    if(!(i%2)&&buildings.length){
      const b=take(buildings)
      schedule(b.x,b.z,Math.hypot(b.w,b.d)*.5+1,time,b)
      bands.splice(Math.floor((b.z-minZ)*count/d),1)
    }
    while(bands.length){
      const j=count-bands.length,band=take(bands)
      for(let tries=0;tries<12;tries++){
        const x=minX+12+rand()*(w-24),z=minZ+(band+.2+.6*rand())*d/count
        const r=7+rand()*3
        if(buildingAt(x,z,r))continue
        schedule(x,z,r,time+2.5*j)
        break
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
