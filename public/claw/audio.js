import {speaker,whenSoundReady} from '/common/sound-output.js'
let context,noise
export function enable(){
 const Engine=window.AudioContext||window.webkitAudioContext
 if(!Engine)return
 if(!context){context=new Engine();speaker(context)}
 if(context.state!=='running')context.resume().catch(()=>{})
}
addEventListener('pointerdown',enable)
addEventListener('pcg-room-audio',enable)
addEventListener('keydown',enable)
const notes={down:[600,450,300],grip:[660,990],miss:[270,202],slip:[520,390,260],win:[660,831,988,1320,1661],start:[392,523,659,784],tick:[880],over:[784,659,587,523,659,784,1046]}
function beep(pitch,at,length,level,type='triangle'){
 const env=context.createGain(),tone=context.createOscillator()
 tone.type=type;tone.frequency.value=pitch
 env.gain.setValueAtTime(.0001,at);env.gain.exponentialRampToValueAtTime(level,at+.011);env.gain.exponentialRampToValueAtTime(.0001,at+length)
 tone.connect(env);env.connect(speaker(context));tone.start(at);tone.stop(at+length+.02)
}
// 구경꾼의 "아..." : 여러 목소리를 '아' 소리 대역에 통과시키고 음을 내립니다.
function sigh(at){
 const out=context.createGain()
 out.gain.setValueAtTime(.0001,at);out.gain.exponentialRampToValueAtTime(.5,at+.16);out.gain.exponentialRampToValueAtTime(.0001,at+1.3)
 out.connect(speaker(context))
 const formants=[[780,7,.34],[1150,9,.2]].map(([f,q,g])=>{
  const band=context.createBiquadFilter(),gain=context.createGain()
  band.type='bandpass';band.frequency.value=f;band.Q.value=q;gain.gain.value=g
  band.connect(gain);gain.connect(out)
  return band
 })
 for(const base of [196,233,262,311,349,392]){
  const voice=context.createOscillator(),wobble=context.createOscillator(),depth=context.createGain()
  voice.type='sawtooth';voice.frequency.setValueAtTime(base*(1+Math.random()*.03),at);voice.frequency.exponentialRampToValueAtTime(base*.76,at+1.25)
  wobble.frequency.value=4+Math.random()*3;depth.gain.value=base*.012;wobble.connect(depth);depth.connect(voice.frequency)
  for(const f of formants)voice.connect(f)
  const start=at+Math.random()*.08
  voice.start(start);wobble.start(start);voice.stop(at+1.35);wobble.stop(at+1.35)
 }
}
function cheer(at){
 if(!noise){
  noise=context.createBuffer(1,context.sampleRate*1.2,context.sampleRate)
  const d=noise.getChannelData(0)
  for(let i=0;i<d.length;i++)d[i]=(Math.random()*2-1)*(Math.random()<.02?1:.18)
 }
 const src=context.createBufferSource(),band=context.createBiquadFilter(),env=context.createGain()
 src.buffer=noise;band.type='bandpass';band.frequency.value=2200;band.Q.value=.6
 env.gain.setValueAtTime(.0001,at);env.gain.exponentialRampToValueAtTime(.3,at+.1);env.gain.exponentialRampToValueAtTime(.0001,at+1.15)
 src.connect(band);band.connect(env);env.connect(speaker(context));src.start(at)
}
export function play(type){
 if(!context||(!notes[type]&&type!=='aah'))return
 whenSoundReady(context,()=>{
  const at=context.currentTime
  if(type==='aah')return sigh(at)
  if(type==='win')cheer(at)
  notes[type].forEach((pitch,i)=>beep(pitch,at+.08*i,.32,.085,type==='down'?'sine':'triangle'))
 })
}
