// Offsets match scripts/seoul/bake-impacts.mjs. One decode per audio context.
const kinds=['spark','prism','pulse','frost','arc','gravity','star','bloom','contact','aurora']
const seconds=1.3
const buffers=new WeakMap()
function load(ctx){
 if(!buffers.has(ctx)){
  const bank=fetch('/seoul/impact-bank.mp3').then(r=>{
   if(!r.ok)throw Error('Audio '+r.status)
   return r.arrayBuffer()
  }).then(bytes=>ctx.decodeAudioData(bytes))
  buffers.set(ctx,bank)
 }
 return buffers.get(ctx)
}

export function createArenaImpacts(ctx,output){
 let bank,backup,sequence=0
 const voices=new Set()
 // Immediately available, short noise impact if the sample is still loading.
 function fallback(){
  if(backup)return backup
  backup=ctx.createBuffer(1,Math.ceil(ctx.sampleRate*.23),ctx.sampleRate)
  const data=backup.getChannelData(0)
  let air=0,low=0
  for(let i=0;i<data.length;i++){
   const t=i/ctx.sampleRate,n=2*Math.random()-1
   air+=.33*(n-air);low+=.036*(n-low)
   data[i]=Math.tanh(1.1*air*Math.exp(-49*t)+3.5*low*Math.exp(-18*t))*.62
  }
  return backup
 }
 function play(index,time,level,pan,rate){
  if(voices.size>=24)voices.values().next().value.cancel(time)
  const src=ctx.createBufferSource(),gain=ctx.createGain()
  src.buffer=bank||fallback()
  src.playbackRate.value=rate
  gain.gain.value=level
  src.connect(gain)
  if(pan&&ctx.createStereoPanner){
   const stereo=ctx.createStereoPanner()
   stereo.pan.value=Math.max(-1,Math.min(1,pan))
   gain.connect(stereo).connect(output)
  }else gain.connect(output)
  const voice={cancel(now){
   voices.delete(voice)
   gain.gain.setTargetAtTime(0,now,.004)
   src.stop(now+.02)
  }}
  voices.add(voice)
  src.onended=()=>voices.delete(voice)
  if(bank)src.start(time,index*seconds,seconds-.03)
  else src.start(time)
 }
 function impact(type,{time=ctx.currentTime,level=1,pan=0,hit=false}={}){
  const index=kinds.indexOf(type)
  if(index<0||level<=0)return
  const rate=[1,.965,1.043,.987,1.018][sequence++%5]
  play(index,time,level,pan,rate)
  if(hit)play(kinds.indexOf('contact'),time+.062,level*.61,pan*.65,rate*.95)
 }
 impact.stop=()=>{for(const voice of voices)voice.cancel(ctx.currentTime)}
 impact.ready=load(ctx).then(b=>{bank=b;return true},()=>false)
 return impact
}
