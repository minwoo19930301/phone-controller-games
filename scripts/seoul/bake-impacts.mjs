// node scripts/seoul/bake-impacts.mjs   (requires ffmpeg with libmp3lame)
// All recordings below are existing CC0 assets, credited in public/common/sfx/CREDITS.md.
// Mix offline so phones decode one file and never build a reverb in the render loop.
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {readFileSync} from 'node:fs'
import {dirname,resolve} from 'node:path'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../../public')
const credits=readFileSync(resolve(root,'common/sfx/CREDITS.md'),'utf8').split('\n')
const sr=44100,slot=Math.round(sr*1.3)
const cache=new Map()
function recording(key){
 if(cache.has(key))return cache.get(key)
 if(!credits.some(line=>line.includes('`'+key+'.mp3`')&&line.includes('| CC0 |')))throw Error(key)
 const bytes=execFileSync('ffmpeg',['-v','error','-i',resolve(root,'common/sfx/'+key+'.mp3'),
  '-af','highpass=f=46','-ac','1','-ar',String(sr),'-f','f32le','-'])
 const samples=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4)
 let peak=0
 for(const v of samples)peak=Math.max(peak,Math.abs(v))
 const start=Math.max(0,samples.findIndex(v=>Math.abs(v)>peak*.08)-64)
 const data=samples.slice(start).map(v=>v/peak)
 cache.set(key,data)
 return data
}
// clip, level, speed, start in ms, length in ms, high-frequency damping
const layers={
 spark:[['kart/rocket',.88,.74,0,270],['burger/sizzle-burst-1',.53,.6,12,285],['gun/shot-1',.41,.73,0,100,.48],['kart/explosion',.6,1.34,5,225,.24]],
 prism:[['swing/bow-release-1',1,.86,0,380],['ball/bat-crack-2',.64,1.14,3,140],['swing/swoosh-heavy-2',.67,1.1,14,270],['swing/arrow-thud-2',.46,.78,112,340]],
 pulse:[['gun/shot-2',.91,.8,0,520],['kart/explosion',.9,1.02,10,690,.54],['perc/big-drum-1',.41,1.07,4,410],['bowling/ball-drop',.46,.94,85,400]],
 frost:[['gun/shot-1',.71,.93,0,320],['bowling/pins-hit-1',.74,1.65,7,640],['burger/sizzle-burst-3',.58,1.27,42,410],['bowling/pin-single',.4,1.78,157,390]],
 arc:[['gun/shot-3',.77,1.18,0,275],['scifi/sizzle',.82,.77,10,360],['perc/clap',.72,.77,56,170],['gun/shot-2',.52,1.3,99,230,.64]],
 gravity:[['kart/explosion',1,.71,0,900],['gun/shot-3',.91,.65,0,620,.62],['perc/big-drum-2',.5,.76,15,630],['swing/swoosh-heavy-1',.84,.57,124,750]],
 star:[['ball/bat-crack-3',.88,.91,0,280],['gun/shot-2',.8,1.28,7,320],['swing/bow-release-2',.71,1.05,43,400],['gun/shot-1',.6,1.34,89,220]],
 bloom:[['gun/shot-1',.8,.71,0,380,.56],['water/splash-big',.67,.89,9,490],['swing/swoosh-heavy-1',.66,1.22,55,400],['kart/crash-2',.71,.8,119,350]],
 contact:[['kart/crash-1',1,.88,0,280],['gun/impact-1',.87,.74,4,340],['swing/arrow-thud-1',.57,.8,14,330]],
 // A split crack, a deep rolling body and a crystalline tail.
 aurora:[['ball/bat-crack-1',1,1.18,0,145],['gun/shot-3',.99,.78,3,470],['perc/big-drum-2',.49,.92,16,460],['kart/explosion',.83,.88,25,910,.44],['swing/swoosh-heavy-1',.6,1.28,77,520],['bowling/pin-single',.33,1.62,128,470]]
}
const output=new Float32Array(slot*2*Object.keys(layers).length)
for(const [index,[name,parts]] of Object.entries(layers).entries()){
 const dry=new Float32Array(slot)
 for(const [key,gain,rate,ms,len,lp=1] of parts){
  const pcm=recording(key),n=Math.min(Math.floor((pcm.length-1)/rate),Math.round(len*sr/1000))
  let filtered=0
  for(let i=0;i<n;i++){
   const x=i*rate,a=Math.floor(x)
   filtered+=lp*(pcm[a]+(pcm[a+1]-pcm[a])*(x-a)-filtered)
   dry[i+Math.round(ms*sr/1000)]+=filtered*gain*Math.min(1,i/24,(n-i)/(n*.25))
  }
 }
 // Outdoor reflections. Preserve a centred direct sound and stagger the
 // high-cut echoes across the stereo field; no pitched oscillator sweep.
 const offset=index*slot*2
 let seed=3481+index,energy=0
 for(const v of dry)energy+=v*v
 const scale=(name==='spark'?.071:.098)/Math.sqrt(energy/slot)
 for(let side=0;side<2;side++){
  const wet=new Float32Array(slot)
  for(let j=0;j<54;j++){
   const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
   const t=.041+.011*j+rand()*.019,delay=Math.round(t*sr)
   const weight=(j<3?.26:.125)*Math.exp(-t*5.7)*(rand()>.5?1:-1)
   let low=0
   for(let i=delay;i<slot;i++){
    low+=(dry[i-delay]-low)*(.42/(1+5*t))
    wet[i]+=low*weight
   }
  }
  for(let i=0;i<slot;i++){
   const x=scale*(dry[i]+wet[i])
   output[offset+i*2+side]=.66*Math.tanh(x*1.95)*Math.min(1,Math.max(0,(slot-i-.08*sr)/(.12*sr)))
  }
 }
}
execFileSync('ffmpeg',['-v','error','-y','-f','f32le','-ar',String(sr),'-ac','2','-i','-',
 '-codec:a','libmp3lame','-b:a','160k',resolve(root,'seoul/impact-bank.mp3')],{input:Buffer.from(output.buffer)})
