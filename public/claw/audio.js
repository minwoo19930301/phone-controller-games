import {speaker,whenSoundReady} from '/common/sound-output.js'
let context
export function enable(){
 const Engine=window.AudioContext||window.webkitAudioContext
 if(!Engine)return
 if(!context){context=new Engine();speaker(context)}
 if(context.state!=='running')context.resume().catch(()=>{})
}
addEventListener('pointerdown',enable)
addEventListener('pcg-room-audio',enable)
addEventListener('keydown',enable)
const notes={down:[600,450,300],grip:[660,990],miss:[270,202],win:[660,831,988,1320],start:[392,523,659,784],tick:[880],over:[784,659,587,523,659,784,1046]}
export function play(type){
 if(!context||!notes[type])return
 whenSoundReady(context,()=>notes[type].forEach((pitch,i)=>{
  const t=context.currentTime+.08*i,env=context.createGain(),tone=context.createOscillator()
  tone.type=type==='down'?'sine':'triangle';tone.frequency.value=pitch
  env.gain.setValueAtTime(.0001,t);env.gain.exponentialRampToValueAtTime(.085,t+.011);env.gain.exponentialRampToValueAtTime(.0001,t+.32)
  tone.connect(env);env.connect(speaker(context));tone.start(t);tone.stop(t+.34)
 }))
}
