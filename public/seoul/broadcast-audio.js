import {speaker,soundEnabled} from '/common/sound-output.js'
import {createArenaImpacts} from './impacts.js'
import {GEAR} from './arena.mjs'

// Two bars per chord. The bass, strings and plucked melody share the same voicing.
const score=[
 [38,57,60,65,76,81], [34,53,57,62,72,77],
 [41,57,60,64,72,79], [36,55,62,64,74,79],
 [38,53,57,64,69,76], [34,53,57,62,72,77],
 [31,53,58,62,70,74], [33,52,55,62,71,76]
]
const hz=n=>440*2**((n-69)/12)
const step=60/112/4
const side=(x=10)=>Math.max(-.55,Math.min(.55,(x-10)/110))
const motifs=[[0,2,0,3,0,4,5,0],[4,0,3,0,2,0,0,3]]
const pickup=new Set(['take','shield','heal'])

function mix(ctx,noise){
 const master=ctx.createGain(),bed=ctx.createGain(),limiter=ctx.createDynamicsCompressor()
 const impact=createArenaImpacts(ctx,limiter)
 const active=new Set()
 limiter.threshold.value=-13;limiter.knee.value=8;limiter.ratio.value=8
 limiter.attack.value=.003;limiter.release.value=.19
 master.gain.value=.7
 bed.connect(limiter);limiter.connect(master).connect(speaker(ctx))

 function voice(source,t,len,level,attack,pan,bus,filter){
  const amp=ctx.createGain()
  amp.gain.setValueAtTime(0,t)
  amp.gain.linearRampToValueAtTime(level,t+attack)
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
 function air(t,hz,len,level,pan=0,attack=.004,bus=limiter){
  const src=ctx.createBufferSource(),filter=ctx.createBiquadFilter()
  src.buffer=noise;src.loop=true
  filter.type='bandpass';filter.frequency.value=hz;filter.Q.value=.82
  voice(src,t,len,level,attack,pan,bus,filter)
 }

 // Schedule just ahead of the 15 Hz snapshots on the audio clock. Skip missed
 // subdivisions after a stall so a delayed packet never triggers a drum roll.
 let cursor=0,next=0
 function music(now,urgent){
  if(!next)next=now
  if(next<now){
   const skipped=Math.ceil((now-next)/step)
   cursor+=skipped;next+=skipped*step
  }
  while(next<now+.35){
   const t=next,i=cursor%16,bar=Math.floor(cursor/16)
   const chord=score[(bar>>1)%score.length],bass=hz(chord[0])
   if(i===0){
    // A passing wash of distant tyres underneath the slow stereo swells.
    air(t,bar%2?330:610,4.3,.15,bar%2?.54:-.54,1.1,bed)
    for(let j=1;j<=3;j++){
     const f=hz(chord[j])
     note(t,f,f*(j%2?1.004:.996),3.8,.049,j===2?-.45:.36,'triangle',.48,bed)
    }
   }
   if(i===0||i===8||i===6&&bar%2||urgent&&i===11){
    note(t,165,43,.36,.30,0,'sine',.003,bed)
    air(t,1600,.06,.09,0,.002,bed)
   }
   if(i===4||i===12){
    note(t,205,142,.21,.115,0,'triangle',.003,bed)
    air(t+.008,1750,.29,.22,-.12,.005,bed)
   }
   if(i%4===2||urgent&&i%2){
    air(t,6200,i===14?.22:.085,i%2?.033:.067,i<8?.28:-.28,.002,bed)
   }
   if(i===0||i===6||i===10||i===14&&bar%2){
    const f=i===10?bass*2:bass
    note(t+.026,f,f,i===0?.87:.52,.19,0,'triangle',.018,bed)
    note(t+.026,f*2,f*2,.29,.059,0,'sine',.012,bed)
   }
   const key=i%2?0:motifs[bar%2][i/2]
   if(key&&(bar%4!==3||urgent)){
    const f=hz(chord[key]),pan=i<8?-.26:.26
    note(t,f,f,.62,.081,pan,'triangle',.012,bed)
    note(t+step*3,f*2,f*2,.43,.021,-pan,'sine',.016,bed)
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
 function win(t){
  bed.gain.setTargetAtTime(0,t,.065)
  stopMotor(t+.4)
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
   else if(p.speed>.75&&preferred(runner))runner=p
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
    air(t,490+speed*440,.81,speed*.25*level,side(driver.x),.18,bed)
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
 return {music,motion,effect,count,win,stop,get now(){return ctx.currentTime+.008}}
}

// Neither display nor controller may open the audio device before a gesture.
function output(){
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
   try{ctx=new Audio()}catch{return}
   noise=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate)
   const samples=noise.getChannelData(0)
   for(let i=0;i<samples.length;i++)samples[i]=Math.random()*2-1
  }
  if(ctx.state!=='running')ctx.resume().catch(()=>{})
  stage??=mix(ctx,noise)
 }
 function current(){
  if(ctx?.state!=='running'||!soundEnabled()||document.hidden)return
  return stage??=mix(ctx,noise)
 }
 return {unlock,quiet,current}
}

// A phone only plays the accepted events for its player.
export function createPlayerAudio(){
 const {unlock,quiet,current}=output()
 function cue(type,hit=false){
  const stage=current()
  if(!stage)return
  if(type==='wait'||type==='go')stage.count(stage.now,type==='wait'?2:0)
  else if(type==='win')stage.win(stage.now)
  else stage.effect({type,x:10,target:hit},stage.now,.85)
 }
 return {unlock,cue,lobby:quiet}
}

export function createBroadcastAudio(){
 const {unlock,quiet,current}=output()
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
  if(over)return stage.win(t)
  stage.music(t,s.zone.r<60)
  stage.motion(s.players,t)
 }
 return {unlock,frame,lobby}
}
