import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {GEAR} from '../public/seoul/arena.mjs'
import {SKILLS,ITEMS} from '../public/seoul/powers.mjs'

// Load the browser modules as ESM in this CommonJS package.
const url=name=>new URL('../public/'+name,import.meta.url)
const read=name=>readFileSync(url(name),'utf8')
const esm=src=>'data:text/javascript;base64,'+Buffer.from(src).toString('base64')
const {createPlayerAudio,createBroadcastAudio}=await import(esm(read('seoul/broadcast-audio.js')
 .replace('/common/sound-output.js',esm(read('common/sound-output.js')))
 .replace('./impacts.js',esm(read('seoul/impacts.js')))
 .replace('./arena.mjs',url('seoul/arena.mjs').href)))

class AudioNode {
 connect(destination){
  if(!(destination instanceof AudioNode))throw new TypeError('Invalid audio destination '+destination)
  return destination
 }
}
const param=()=>({
 setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){},setTargetAtTime(){}
})
const node=props=>Object.assign(new AudioNode(),props)
class AudioContext extends EventTarget {
 state='running'
 currentTime=0
 sampleRate=8000
 destination=node()
 starts=0
 sweeps=[]
 createGain(){return node({gain:param()})}
 createDynamicsCompressor(){
  return node({threshold:param(),knee:param(),ratio:param(),attack:param(),release:param()})
 }
 createStereoPanner(){return node({pan:param()})}
 createPeriodicWave(){return {}}
 createBuffer(channels,length){return {getChannelData:()=>new Float32Array(length)}}
 createBufferSource(){return node({playbackRate:param(),start:()=>this.starts++,stop(){}})}
 createOscillator(){
  return node({frequency:param(),setPeriodicWave(){},start:()=>this.starts++,stop(){}})
 }
 createBiquadFilter(){
  const frequency=param()
  frequency.exponentialRampToValueAtTime=end=>this.sweeps.push(end)
  return node({Q:param(),frequency})
 }
}

function unlock(t,create,expectedWarnings=0){
 let ctx
 globalThis.document=new EventTarget()
 globalThis.window=Object.assign(new EventTarget(),{
  AudioContext:class extends AudioContext {constructor(){super();ctx=this}}
 })
 // Exercise the impact fallback while the sample bank is unavailable.
 t.mock.method(globalThis,'fetch',async()=>({ok:false,status:503}))
 const warnings=t.mock.method(console,'warn',()=>{})
 t.after(()=>{
  delete globalThis.document
  delete globalThis.window
  assert.equal(warnings.mock.callCount(),expectedWarnings,
   warnings.mock.calls.map(call=>call.arguments.join(' ')).join('\n'))
 })
 const audio=create()
 assert.equal(ctx,undefined)
 audio.unlock()
 assert.ok(ctx)
 return {audio,ctx,warnings}
}

const effects=[
 ...SKILLS.map(({id})=>({type:'skill',ability:id})),
 ...Object.keys(ITEMS).map(ability=>({type:'power',ability})),
 ...Object.keys(GEAR).map(type=>({type,target:2})),
 ...['strike','revive','down','wreck','bump','take','car','heal','shield'].map(type=>({type}))
]

test('광화문 휴대폰에서 모든 동물 능력과 아이템, 효과음이 유효한 오디오 노드에 연결된다',t=>{
 const {audio,ctx}=unlock(t,createPlayerAudio)
 for(const {type,ability,target} of [...effects,{type:'wait'},{type:'go'},{type:'win'}]){
  const before=ctx.starts
  ctx.sweeps.length=0
  audio.cue(type,!!target,ability)
  assert.ok(ctx.starts>before,ability||type)
  if(ability==='giraffe')assert.deepEqual(ctx.sweeps,[493,493])
 }
 audio.lobby()
})

test('광화문 중계에서 좌우 음향, 건물 붕괴, 주행 및 배경음이 함께 동작한다',t=>{
 const {audio,ctx}=unlock(t,createBroadcastAudio)
 const players=[{slot:1,x:42,alive:true,car:1,speed:16},{slot:2,x:0,alive:true,speed:4}]
 for(const [index,e] of effects.entries()){
  ctx.currentTime++
  const s={round:1,time:ctx.currentTime,phase:'playing',players,wait:0,effects:[]}
  // Schedule the music and footsteps first so they cannot mask a missing cue.
  audio.frame(s)
  const before=ctx.starts
  ctx.sweeps.length=0
  s.effects=[{...e,slot:1,id:index+1,x:42,building:e.type==='strike'}]
  audio.frame(s)
  assert.ok(ctx.starts>before,e.ability||e.type)
  if(e.type==='strike')assert.deepEqual(ctx.sweeps,[140,48,145,145,145,145,145])
  const played=ctx.starts
  audio.frame(s)
  assert.equal(ctx.starts,played)
 }
 audio.lobby()
})

test('기린 효과음 오류가 화면 갱신으로 전파되지 않고 다음 효과음은 재생된다',t=>{
 const {audio,ctx,warnings}=unlock(t,createPlayerAudio,1)
 const failure=new Error('filter unavailable')
 const filter=t.mock.method(ctx,'createBiquadFilter',()=>{throw failure})
 for(let i=0;i<2;i++)assert.doesNotThrow(()=>audio.cue('skill',false,'giraffe'))
 assert.equal(warnings.mock.callCount(),1)
 assert.ok(warnings.mock.calls[0].arguments.includes(failure))
 filter.mock.restore()
 audio.cue('skill',false,'giraffe')
 assert.deepEqual(ctx.sweeps,[493,493])
 audio.lobby()
})
