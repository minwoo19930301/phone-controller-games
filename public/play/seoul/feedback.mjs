// Respond on the input event, before the network round trip. Reserve server
// feedback for results, auto-pickups and the next pulses of a held action.
const pressPatterns={aim:[33],fire:[52],brake:[42],sprint:[28],camera:[26],empty:[24,40,24]}
export function arenaFeedback(now=()=>performance.now()){
 let previous,round,seen=0,nextImpact=0,nextCast=0
 let aimUntil=0,fireUntil=0,sprintUntil=0
 function press(kind){
  const time=now()
  if(kind==='fire'){
   if(time<fireUntil-200)return
   fireUntil=time+310
  }else if(kind==='aim')aimUntil=time+400
  else if(kind==='sprint'){
   if(time<sprintUntil)return
   sprintUntil=time+750
  }
  return pressPatterns[kind]
 }
 function read(state,seat,solo=false){
  const own=state&&!!state.keyboard===solo&&state.players.find(p=>p.slot===seat&&!p.bot)
  if(!own){previous=null;return}
  const before=previous
  const currentCar=own.car&&state.cars.find(c=>c.id===own.car)
  previous={...own,wait:state.wait,carHP:currentCar?.hp}
  if(!before||state.round!==round){
   round=state.round
   seen=state.effects.at(-1)?.id??0
   nextImpact=nextCast=aimUntil=fireUntil=sprintUntil=0
   return
  }
  if(!before.alive||state.wait)return
  const fresh=state.effects.filter(e=>e.id>seen&&e.slot===seat)
  seen=state.effects.at(-1)?.id??seen
  if(!own.alive)return [135,58,92]
  if(state.phase==='over')return state.winner===seat&&own.rank!==before.rank?[48,48,48,48,135]:undefined
  if(before.wait)return [38,45,80]
  if(own.kills>before.kills)return [45,38,70]
  if(before.car&&before.car!==own.car){
   return state.cars.some(c=>c.id===before.car&&!c.hp)?[110,40,76]:[40]
  }
  if(own.hp<before.hp||own.shield<before.shield||currentCar?.hp<before.carHP){
   if(state.time<nextImpact)return
   nextImpact=state.time+.34
   return [92]
  }
  if(fresh.some(e=>e.type==='heal'||e.type==='shield'))return [36,42,68]
  if(fresh.some(e=>e.type==='take'))return [34,38,46]
  if(own.car!==before.car)return [42,30,38]
  if(own.gear&&state.time>=nextCast){
   const cast=fresh.find(e=>e.type===own.gear)
   if(cast){
    nextCast=state.time+.21
    // An actual hit has a second, distinctive pulse. Misses do not echo
    // the button press. Subsequent casts can vibrate while still held.
    if(cast.target||cast.car)return [32,32,45]
    if(now()>=fireUntil)return [42]
   }
  }
  if(own.aim!==before.aim&&own.gear&&now()>=aimUntil)return pressPatterns.aim
 }
 read.press=press
 return read
}
