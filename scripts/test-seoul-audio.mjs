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
 ...['jump','punch','strike','revive','down','wreck','bump','take','car','heal','shield'].map(type=>({type}))
]

function phone(){
 const owner={slot:2,alive:true,hp:3,speed:0}
 const players=[{slot:1,alive:true,hp:3,speed:8},owner]
 const s={round:1,time:2,phase:'playing',players,wait:0,effects:[]}
 let id=0
 function emit(e){
  s.effects.push({slot:owner.slot,time:s.time,...e,id:++id})
 }
 return {owner,s,emit}
}

test('광화문 휴대폰에서 모든 동물 능력과 아이템, 효과음이 한 번씩 재생된다',t=>{
 const {audio,ctx}=unlock(t,createPlayerAudio)
 const {s,owner,emit}=phone()
 audio.frame(s,owner)
 for(const e of [...effects,{type:'lift'}]){
  const before=ctx.starts
  ctx.sweeps.length=0
  s.time++
  emit(e)
  audio.frame(s,owner)
  assert.ok(ctx.starts>before,e.ability||e.type)
  if(e.ability==='giraffe')assert.deepEqual(ctx.sweeps,[493,493])
  const played=ctx.starts
  if(GEAR[e.type])emit({...e,target:3})
  audio.frame(s,owner)
  assert.equal(ctx.starts,played)
 }
 audio.lobby()
})

test('휴대폰은 내 발걸음·차량·피해만 들려주고 관전 대상을 따라가지 않는다',t=>{
 const {audio,ctx}=unlock(t,createPlayerAudio)
 const {s,owner,emit}=phone()
 audio.frame(s,owner)
 const idle=ctx.starts
 assert.ok(idle>0,'경기 중 배경음')
 emit({slot:1,type:'take'})
 s.players[0].car=1
 owner.speed=8;owner.jumping=true
 audio.frame(s,owner)
 assert.equal(ctx.starts,idle)
 owner.jumping=false
 audio.frame(s,owner)
 const steps=ctx.starts
 assert.ok(steps>idle)
 owner.car=2
 audio.frame(s,owner)
 const motor=ctx.starts
 assert.ok(motor>steps)
 owner.hp--
 audio.frame(s,owner)
 const hurt=ctx.starts
 assert.ok(hurt>motor)
 owner.alive=false
 emit({slot:1,type:'down',target:owner.slot})
 audio.frame(s,owner)
 const down=ctx.starts
 assert.ok(down>hurt)
 emit({slot:1,type:'skill',ability:'giraffe'})
 audio.frame(s,owner)
 assert.equal(ctx.starts,down)
 audio.lobby()
})

test('프레임 지연과 상관없이 휴대폰 카운트다운·시작·승리음은 각각 한 번씩 재생된다',t=>{
 const {audio,ctx}=unlock(t,createPlayerAudio)
 const {s,owner}=phone()
 s.time=0
 for(const wait of [3,2,1,0,0]){
  if(!wait&&!s.wait){s.phase='over';s.winner=owner.slot}
  s.wait=wait
  const before=ctx.starts
  audio.frame(s,owner)
  const played=ctx.starts
  assert.ok(played>before)
  audio.frame(s,owner)
  assert.equal(ctx.starts,played)
 }
 audio.lobby()
})

test('휴대폰 소리가 재개될 때 최근 동작만 한 번 재생하고 숨김·이전 경기 효과음은 버린다',t=>{
 const {audio,ctx}=unlock(t,createPlayerAudio)
 const {s,owner,emit}=phone()
 const resume=()=>{ctx.state='running';ctx.dispatchEvent(new Event('statechange'))}
 ctx.state='interrupted'
 emit({type:'skill',ability:'giraffe'})
 audio.frame(s,owner)
 audio.frame(s,owner)
 assert.equal(ctx.starts,0)
 resume()
 assert.deepEqual(ctx.sweeps,[493,493])
 const heard=ctx.starts
 document.hidden=true
 document.dispatchEvent(new Event('visibilitychange'))
 emit({type:'take'})
 audio.frame(s,owner)
 document.hidden=false
 document.dispatchEvent(new Event('visibilitychange'))
 ctx.state='suspended'
 emit({type:'heal'})
 audio.frame(s,owner)
 audio.lobby()
 resume()
 assert.equal(ctx.starts,heard)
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
 const {s,owner,emit}=phone()
 audio.frame(s,owner)
 ctx.sweeps.length=0
 function giraffe(){
  emit({type:'skill',ability:'giraffe'})
  audio.frame(s,owner)
 }
 const failure=new Error('filter unavailable')
 const filter=t.mock.method(ctx,'createBiquadFilter',()=>{throw failure})
 for(let i=0;i<2;i++)assert.doesNotThrow(giraffe)
 assert.equal(warnings.mock.callCount(),1)
 assert.ok(warnings.mock.calls[0].arguments.includes(failure))
 filter.mock.restore()
 giraffe()
 assert.deepEqual(ctx.sweeps,[493,493])
 audio.lobby()
})
