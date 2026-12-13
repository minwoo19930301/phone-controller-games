// Arena effects stay in several consecutive snapshots. Only the owner gets a
// pulse, once per action, even if a single action has several targets.
export function arenaFeedback(){
 let previous,round,seen=0,nextImpact=0,nextCast=0
 return (state,seat)=>{
  const own=state&&!state.keyboard&&state.players.find(p=>p.slot===seat&&!p.bot)
  if(!own){previous=null;return}
  const before=previous
  const currentCar=own.car&&state.cars.find(c=>c.id===own.car)
  previous={...own,wait:state.wait,carHP:currentCar?.hp}
  if(!before||state.round!==round){
   round=state.round
   seen=state.effects.at(-1)?.id??0
   nextImpact=nextCast=0
   return
  }
  if(!before.alive||state.wait)return
  const fresh=state.effects.filter(e=>e.id>seen&&e.slot===seat)
  seen=state.effects.at(-1)?.id??seen
  if(!own.alive)return [85,50,48]
  if(state.phase==='over')return state.winner===seat&&own.rank!==before.rank?[25,45,25,45,80]:undefined
  if(before.wait)return [22,38,48]
  if(own.kills>before.kills)return [22,35,38]
  if(before.car&&before.car!==own.car){
   return state.cars.some(c=>c.id===before.car&&!c.hp)?[65,35,48]:[18]
  }
  if(own.hp<before.hp||own.shield<before.shield||currentCar?.hp<before.carHP){
   if(state.time<nextImpact)return
   nextImpact=state.time+.34
   return [44]
  }
  if(fresh.some(e=>e.type==='heal'||e.type==='shield'))return [14,36,24]
  if(fresh.some(e=>e.type==='take'))return [17,30,12]
  if(own.car!==before.car)return [22,24,15]
  if(own.gear&&state.time>=nextCast){
   const cast=fresh.find(e=>e.type===own.gear)
   if(cast){
    nextCast=state.time+.21
    return cast.target||cast.car?[26]:[12]
   }
  }
  if(own.aim!==before.aim&&own.gear)return [9]
 }
}
