import {speaker,soundEnabled,whenSoundReady} from '/common/sound-output.js'
import {createArenaImpacts} from './impacts.js'
import {GEAR} from './arena.mjs'

// A D pedal under shifting, unresolved bowed intervals. A rest in the upper
// voice leaves the low room tone exposed before each new swell.
const bows=[45,45,46,46,45,44,44,0,45,45,45,46,46,44,45,0]
const pulses=[[],[0],[0,9],[0,6,11]]
const hz=n=>440*2**((n-69)/12)
const step=60/76/4
const pickup=new Set(['take','shield','heal'])

function mix(ctx,noise,personal){
 // A controller hears its own actions at center, wherever it is on the map.
 const side=(x=10)=>personal?0:Math.max(-.55,Math.min(.55,(x-10)/110))
 const master=ctx.createGain(),bed=ctx.createGain(),limiter=ctx.createDynamicsCompressor()
 const impact=createArenaImpacts(ctx,limiter)
 const active=new Set()
 limiter.threshold.value=-13;limiter.knee.value=8;limiter.ratio.value=8
 limiter.attack.value=.003;limiter.release.value=.19
 master.gain.value=.7
 bed.connect(limiter);limiter.connect(master).connect(speaker(ctx))

 function voice(source,t,len,level,attack,pan,bus,filter,hold=0){
  const amp=ctx.createGain()
  amp.gain.setValueAtTime(0,t)
  amp.gain.linearRampToValueAtTime(level,t+attack)
  if(hold)amp.gain.linearRampToValueAtTime(level*.82,t+hold)
  amp.gain.exponentialRampToValueAtTime(.0001,t+len)
  if(filter)source.connect(filter).connect(amp)
  else source.connect(amp)
  if(pan&&ctx.createStereoPanner){
   const stereo=ctx.createStereoPanner()
   stereo.pan.value=pan
   amp.connect(stereo).connect(bus)
  }else amp.connect(bus)
  active.add(source)
  source.onended=()=>active.delete(source)
  if(filter){
   offset=(offset+.147)%1.75
   source.start(t,offset)
  }else source.start(t)
  source.stop(t+len+.005)
 }
 function note(t,hz,end,len,level,pan=0,type='sine',attack=.006,bus=limiter){
  const o=ctx.createOscillator()
  o.type=type
  o.frequency.setValueAtTime(hz,t)
  if(hz!==end)o.frequency.exponentialRampToValueAtTime(end,t+len*.65)
  voice(o,t,len,level,attack,pan,bus)
 }
 let offset=0
 function air(t,hz,len,level,pan=0,attack=.004,{bus=limiter,end=hz}={}){
  const src=ctx.createBufferSource(),filter=ctx.createBiquadFilter()
  src.buffer=noise;src.loop=true
  filter.type='bandpass';filter.frequency.value=hz;filter.Q.value=.82
  if(end!==hz){
   filter.frequency.setValueAtTime(hz,t)
   filter.frequency.exponentialRampToValueAtTime(end,t+len*.82)
  }
  voice(src,t,len,level,attack,pan,bus,filter)
 }

 // Keep the score quieter on each controller so personal cues stand out.
 let strings,score
 function bow(t,pitch,pan,level,drift,duration){
  const src=ctx.createOscillator(),f=hz(pitch)
  src.setPeriodicWave(strings)
  src.frequency.setValueAtTime(f*(1-drift),t)
  src.frequency.exponentialRampToValueAtTime(f*(1+drift),t+duration)
  voice(src,t,duration,level,duration*.29,pan,score,null,duration*.66)
 }
 // Schedule just ahead of the 15 Hz snapshots. Skip missed subdivisions on
 // the audio clock so a late packet never replays a cluster of pulses.
 let cursor=0,next=0
 function music(now,elapsed){
  if(!score){
   const partials=Float32Array.of(0,1,.42,.19,.22,.06,.09,.05,.025,.018)
   strings=ctx.createPeriodicWave(new Float32Array(partials.length),partials)
   const veil=ctx.createBiquadFilter()
   veil.type='lowpass';veil.frequency.value=1050;veil.Q.value=-3
   score=ctx.createGain();score.gain.value=personal?.25:.5
   score.connect(veil).connect(bed)
   next=now
  }
  const phase=elapsed>=189?3:elapsed>=95?2:elapsed>=48?1:0
  if(next<now){
   const skipped=Math.ceil((now-next)/step)
   cursor+=skipped;next+=skipped*step
  }
  while(next<now+.35){
   const t=next,i=cursor%16,bar=Math.floor(cursor/16)
   const upper=bows[bar%bows.length],pan=bar%2?.47:-.47
   if(i===0){
    // Overlapping bows drift past each other in stereo, with a narrow band
    // of air that rises from the floor then dies away into the next bar.
    bow(t,38,pan*.42,.063,.006*Math.sign(pan),step*34)
    if(upper)bow(t+.23,upper,-pan,.039,.009,step*31)
    const rising=bar%3===1
    air(t,rising?190:460,step*28,.091,pan,step*12,{bus:score,end:rising?740:180})
    if(bar%4===0){
     note(t,73,49,2.7,.096,0,'sine',.11,score)
     air(t,128,2.8,.135,-pan,.19,{bus:score})
    }
   }
   // Close the space above the drone with a quiet semitone and, near the
   // last barrage, a pair of beating harmonics that never quite resolve.
   if(i===5&&upper&&(phase>=2||bar%4===2)){
    bow(t,bar%4<2?49:51,pan,.021+phase*.003,-.005,step*26)
    if(phase===3)bow(t+.17,57,-pan,.015,.003,step*21)
   }
   // A muffled double pulse replaces percussion. Leave a breath at phrase
   // endings; the last barrage keeps advancing through those gaps.
   if(pulses[phase].includes(i)&&(upper||phase===3)){
    const level=i===0?.086:.062
    note(t,105,61,.51,level,0,'sine',.024,score)
    note(t,196,132,.34,level*.36,pan*.25,'sine',.028,score)
    if(i===0||phase===3&&i===11)note(t+.21,92,65,.34,level*.55,0,'sine',.02,score)
   }
   cursor++;next+=step
  }
 }

 // Inharmonic decays, a broad initial crack and a softer reflected tap.
 function metal(t,base,pan,level){
  air(t,2600,.145,level*.57,pan,.002)
  for(const ratio of [1,1.64,2.73,4.22]){
   const f=base*ratio
   note(t,f,f*.98,.54/ratio,level*.21/ratio,pan)
  }
  air(t+.047,1170,.21,level*.33,-pan)
 }
 function count(t,wait){
  const root=wait?92+(3-wait)*14:73
  note(t,root*2.15,root,.85,.32,0,'triangle')
  metal(t,260,0,.64)
  if(wait)air(t+.16,870,.84,.25,0,.68)
  else{
   air(t,1420,1.8,.34)
   note(t,146,49,1.48,.28)
  }
 }
 function finish(t,won=true){
  bed.gain.setTargetAtTime(0,t,.065)
  stopMotor(t+.4)
  if(!won)return
  air(t,2800,1.7,.24,.22,.04)
  note(t,173,65,1.45,.33)
  for(const [i,root] of [38,45,50].entries()){
   const at=t+i*.32
   note(at,hz(root),hz(root),1.95,.25,0,'triangle',.036)
   metal(at,hz(root+12),i===1?-.35:.35,.41)
   for(const n of [root+12,root+19,root+24]){
    const f=hz(n)
    note(at,f*.995,f,1.32,.13,-.25,'triangle',.065)
    note(at,f*1.008,f,1.73,.105,.25,'triangle',.09)
   }
  }
  note(t+.73,hz(66),hz(66),2.54,.14,0,'triangle',.16)
 }
 function effect(e,t,level){
  const pan=side(e.x),type=e.type
  if(GEAR[type]){
   impact(type,{time:t,level,pan,hit:!!(e.target||e.car)})
  }else if(type==='skill'||type==='power'){
   const key=e.ability
   if(['bear','tiger','turtle'].includes(key)){
    air(t,490,.53,.65*level,pan,.014,{end:83})
    note(t,137,45,.41,.24*level,pan,'triangle')
    if(key==='turtle')metal(t+.025,190,pan,.42*level)
   }else if(['owl','dog','scan','giraffe'].includes(key)){
    const f=key==='owl'?370:493
    for(const delay of [0,.155]){
     note(t+delay,f,f*.82,.45,.105*level,pan,'sine',.05)
     air(t+delay,f*2,.42,.19*level,pan,.038,{end:f})
    }
   }else if(['panda','life','flamingo'].includes(key)){
    for(const [i,n] of [50,57,62].entries())note(t+i*.084,hz(n),hz(n),.81,.088*level,pan,'triangle',.05)
   }else{
    const fade=['fox','cloak','smoke'].includes(key)
    air(t,fade?1250:310,fade?1.16:.43,.58*level,-pan,.055,{end:fade?142:1720})
    air(t+.064,285,.64,.42*level,pan,.036,{end:90})
   }
  }else if(type==='strike'){
   const weight=e.building?1.25:1
   air(t,920,.26,.64*level,pan,.008,{end:140})
   note(t,103,31,1.15,.29*level*weight,pan,'sine')
   air(t+.04,172,1.6,.91*level*weight,pan,.05,{end:48})
   if(e.building)for(let j=0;j<5;j++)air(t+.27+j*.22,740-j*75,.94,.34*level,pan,.12,{end:145})
  }else if(type==='jump'){
   air(t,340,.26,.41*level,pan,.025,{end:1450})
   note(t,145,247,.22,.102*level,pan,'triangle')
  }else if(type==='punch'){
   air(t,490,.21,.73*level,pan,.031,{end:1950})
   if(e.target){
    note(t+.047,264,77,.22,.38*level,pan,'triangle')
    air(t+.045,1240,.15,.66*level,pan,.003,{end:220})
   }
  }else if(type==='hurt'){
   air(t,1080,.28,.59*level,pan,.006,{end:175})
   note(t,214,72,.31,.29*level,pan,'triangle')
  }else if(type==='lift'){
   note(t,659,659,.51,.086*level,pan)
   note(t+.14,493,493,.61,.083*level,pan)
  }else if(type==='revive'){
   note(t,164,246,.44,.11,pan)
   note(t+.18,329,330,.62,.085,pan)
  }else if(type==='down'||type==='wreck'||type==='bump'){
   const len={down:1.15,wreck:1.6,bump:.55}[type]
   note(t,147,42,len,.4*level,pan,'triangle')
   air(t,340,len,.93*level,pan)
   metal(t,type==='wreck'?118:206,pan,.79*level)
   if(type==='down'){
    air(t+.05,550,.66,.37,-pan,.24)
    note(t+.24,116,57,.93,.24,pan,'triangle')
   }
   if(type==='wreck')metal(t+.164,290,-pan,.53)
  }else if(type==='car'||type==='take'){
   metal(t,type==='car'?220:465,pan,.76*level)
   metal(t+.086,type==='car'?130:310,pan,.64*level)
   note(t+.09,153,72,type==='car'?.45:.21,.24*level,pan,'triangle')
  }else if(type==='heal'||type==='shield'){
   air(t,680,.55,.33*level,pan,.11)
   air(t+.09,2300,.67,.27*level,-pan,.16)
   if(type==='shield')metal(t+.08,360,pan,.79*level)
   else for(const n of [57,64])note(t,hz(n),hz(n),.96,.116*level,pan,'triangle',.17)
  }
 }

 // One shared motor and one pair of footsteps keep the mix legible at ten seats.
 let motor,stride=0,foot=0,road=0
 function stopMotor(t){
  motor?.osc.stop(t)
  motor=null
 }
 function motion(players,t){
  let runner,driver
  for(const p of players){
   if(!p.alive)continue
   const preferred=q=>!q||(q.bot!==p.bot?!p.bot:Math.abs(p.speed)>Math.abs(q.speed))
   if(p.car){if(preferred(driver))driver=p}
   else if(p.speed>.75&&!p.jumping&&!p.riding&&p.level!=='fall'&&preferred(runner))runner=p
  }
  if(runner&&t>=stride){
   const speed=Math.min(1,runner.speed/8),pan=side(runner.x)+(foot++%2?.09:-.09)
   const level=(runner.bot?.5:1)*(.7+speed*.3)
   note(t,foot%2?185:166,76,.22,.18*level,pan,'triangle')
   air(t+.01,720+speed*780,.19,.28*level,pan)
   stride=t+.37-speed*.19
  }
  if(driver&&!motor){
   const gain=ctx.createGain(),osc=ctx.createOscillator()
   gain.gain.value=0
   const harmonics=Float32Array.of(0,.85,.3,.47,.11,.19,.09,.06)
   osc.setPeriodicWave(ctx.createPeriodicWave(new Float32Array(harmonics.length),harmonics))
   osc.connect(gain).connect(bed);osc.start(t)
   motor={gain,osc}
  }
  if(motor){
   const speed=driver?Math.min(1,Math.abs(driver.speed)/32):0
   const level=driver?(driver.bot?.5:1):0
   motor.osc.frequency.setTargetAtTime(53+speed*106+2*Math.sin(17*t),t,.09)
   motor.gain.gain.setTargetAtTime((.06+speed*.087)*level,t,.065)
   if(speed>.08&&t>=road){
    air(t,490+speed*440,.81,speed*.25*level,side(driver.x),.18,{bus:bed})
    road=t+.2
   }
   if(!driver)stopMotor(t+.33)
  }
 }
 function stop(){
  const t=ctx.currentTime
  master.gain.setTargetAtTime(0,t,.012)
  master.gain.setValueAtTime(0,t+.09)
  for(const source of active)source.stop(t+.09)
  impact.stop()
  stopMotor(t+.09)
 }
 return {music,motion,effect,count,finish,stop,get now(){return ctx.currentTime+.008}}
}

// Audio is optional. A driver or cue failure must never interrupt rendering
// or the next network snapshot. Report once per output and keep later cues.
function protectAudio(){
 let reported=false
 return fn=>(...args)=>{
  try{return fn(...args)}catch(error){
   if(!reported)console.warn('Seoul audio unavailable',error)
   reported=true
  }
 }
}

// Neither display nor controller may open the audio device before a gesture.
function output(personal=false){
 let ctx,noise,stage
 function quiet(){
  stage?.stop()
  stage=null
 }
 function restore(){
  if(ctx&&!document.hidden&&soundEnabled())unlock()
 }
 document.addEventListener('visibilitychange',()=>document.hidden?quiet():restore())
 window.addEventListener('pagehide',quiet)
 window.addEventListener('pageshow',restore)
 window.addEventListener('pcg-sound-change',()=>{if(!soundEnabled())quiet()})
 function unlock(){
  const Audio=window.AudioContext||window.webkitAudioContext
  if(!Audio||!soundEnabled()||document.hidden)return
  if(!ctx||ctx.state==='closed'){
   quiet()
   // Use the same playback session as the other phone instruments on iOS.
   const session=personal&&window.navigator?.audioSession
   if(session)try{session.type='playback'}catch{}
   try{ctx=new Audio()}catch{return}
   noise=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate)
   const samples=noise.getChannelData(0)
   for(let i=0;i<samples.length;i++)samples[i]=Math.random()*2-1
  }
  if(ctx.state!=='running')ctx.resume().catch(()=>{})
  stage??=mix(ctx,noise,personal)
 }
 function current(){
  if(ctx?.state!=='running'||!soundEnabled()||document.hidden)return
  return stage??=mix(ctx,noise,personal)
 }
 const protect=protectAudio()
 // Keep discrete events briefly while a touch resumes the device. Never
 // queue a stream of movement updates or replay a cue from an old graph.
 function cue(play){
  if(!ctx||ctx.state==='closed'||!soundEnabled()||document.hidden)return
  const graph=stage??=mix(ctx,noise,personal)
  whenSoundReady(ctx,protect(()=>{
   if(graph===stage&&!document.hidden)play(graph,graph.now)
  }))
 }
 return {unlock:protect(unlock),quiet:protect(quiet),current,cue,protect}
}

// Read the phone owner's authoritative state independently of the HUD.
// When spectating, never switch the player's personal audio to a rival.
export function createPlayerAudio(){
 const {unlock,quiet,current,cue,protect}=output(true)
 let round,slot,wait,hp,cast,seen=0,over=false
 function lobby(){
  quiet()
  round=slot=wait=hp=cast=undefined
  seen=0;over=false
 }
 function frame(s,p){
  if(!p||s.keyboard&&p.slot===1||s.phase==='lobby')return lobby()
  if(slot!==undefined&&(round!==s.round||slot!==p.slot))lobby()
  if(over)return
  round=s.round;slot=p.slot
  if(wait!==s.wait&&(s.wait||s.time<.5))cue((stage,t)=>stage.count(t,s.wait))
  wait=s.wait
  if(wait)return
  if(p.alive&&p.hp<hp)cue((stage,t)=>stage.effect({type:'hurt'},t,1))
  hp=p.hp
  for(const e of s.effects){
   if(e.id<=seen)continue
   seen=e.id
   if(e.slot!==slot&&!(e.type==='down'&&e.target===slot))continue
   // A single action may produce several target records in one tick.
   if(GEAR[e.type]&&e.time!=null){
    if(cast===e.time)continue
    cast=e.time
   }
   cue((stage,t)=>stage.effect(e,t,.85))
  }
  if(s.phase==='over'){
   over=true
   return cue((stage,t)=>stage.finish(t,s.winner===slot||!!s.teams&&s.winnerTeam===p.team))
  }
  const stage=current()
  if(!stage)return
  const t=stage.now
  stage.motion([p],t)
  stage.music(t,s.time)
 }
 return {unlock,frame:protect(frame),lobby}
}

export function createBroadcastAudio(){
 const {unlock,quiet,current,protect}=output()
 let round,wait,over,seen=0,lastCue={}
 function lobby(){
  quiet()
  round=wait=undefined
  over=false;seen=0;lastCue={}
 }
 function frame(s){
  if(!s||s.phase==='lobby')return lobby()
  if(round!==undefined&&round!==s.round)lobby()
  round=s.round
  if(over)return
  const changed=wait!==s.wait,events=s.effects.filter(e=>e.id>seen)
  wait=s.wait;over=s.phase==='over'
  seen=events.at(-1)?.id??seen
  const stage=current()
  if(!stage)return
  const t=stage.now
  if(changed&&(wait||s.time<.5))stage.count(t,wait)
  if(wait)return
  // Prioritize human cues. Shared IDs persist across snapshots, and one
  // activation can produce several records for different targets.
  const human=e=>!s.players.find(p=>p.slot===e.slot)?.bot
  events.sort((a,b)=>Number(human(b))-Number(human(a)))
  for(const e of events){
   const group=GEAR[e.type]?'cast':pickup.has(e.type)?'pickup':e.type
   const prior=lastCue[group],player=human(e)
   if(t<prior?.until&&(!player||prior.player))continue
   lastCue[group]={player,until:t+(group==='cast'?.095:.2)}
   stage.effect(e,t,player?1:.72)
  }
  if(over)return stage.finish(t)
  stage.music(t,s.time)
  stage.motion(s.players,t)
 }
 return {unlock,frame:protect(frame),lobby}
}
