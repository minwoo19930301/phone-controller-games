// 씨앗을 고정한 자동 플레이로 난이도별 뽑기 성공률을 잽니다. 화면과 같은 world.mjs 를 그대로 돌립니다.
//  node scripts/test-claw-sim.mjs            # 검사(40초 안)
//  RATES_ONLY=1 N=200 node scripts/test-claw-sim.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads'
import {random,BOX,levels,toys} from '../public/claw/rules.mjs'
import {createWorld} from '../public/claw/world.mjs'
import RAPIER from '../public/claw/vendor/rapier.mjs'

// 두 가지 사람. 보통 사람은 눈에 띄는 인형을 아무거나 고르고 조준이 빗나갑니다(표준편차 0.32).
// 잘하는 사람은 투출구에 가깝고 위에 드러난 가벼운 인형을 고르고 조준이 정확합니다(0.09).
export const bots={
 average:{sigma:.32,pick:(list,rand)=>list[Math.floor(rand()*Math.min(30,list.length))]},
 good:{sigma:.09,pick:(list,rand)=>{
  const score=q=>{const v=q.body.translation();return v.z*.55+v.y*.8-(q.kind===5?1.2:0)-(q.kind===6?.3:0)-(Math.abs(v.x)>5.2?.5:0)}
  return [...list].sort((a,b)=>score(b)-score(a))[Math.floor(rand()*4)]
 }},
}
export function play({level,bot,seed,tries,claws=6}){
 const g=createWorld(RAPIER,{slots:Array.from({length:claws},(_,i)=>i+1),seed,level,duration:1e6})
 const rand=random(seed*7+1),B=bots[bot]
 const gauss=()=>Math.sqrt(-2*Math.log(rand()+1e-9))*Math.cos(6.283185*rand())
 let started=0,wins=0,done=0,slips=0,grips=0,steps=0
 while(done<tries&&steps<60*900){
  for(const p of g.players.values()){
   if(p.phase!=='aim'||started>=tries||p.wait>g.time)continue
   const busy=[...g.players.values()].filter(o=>o!==p&&o.phase!=='aim')
   const list=g.prizes.filter(q=>{const v=q.body.translation();return v.z<BOX.d/2-.15&&v.y<2.4&&!busy.some(o=>Math.hypot(o.x-v.x,o.z-v.z)<1)}).sort((a,b)=>b.body.translation().y-a.body.translation().y)
   const t=B.pick(list,rand).body.translation()
   g.aim(p.slot,t.x+gauss()*B.sigma,t.z+gauss()*B.sigma);g.drop(p.slot);started++
  }
  g.tick();steps++
  for(const e of g.events.splice(0)){
   if(e.type==='win')wins++
   if(e.type==='grip')grips++
   if(e.type==='slip'||e.type==='close')slips++
   if(e.type==='ready'){done++;g.players.get(e.slot).wait=g.time+.5}
  }
 }
 const state=g.prizes.map(q=>{const v=q.body.translation();return [q.id,Math.round(v.x*1000),Math.round(v.y*1000),Math.round(v.z*1000)].join()}).join(';')
 g.free()
 return {wins,tries:started,grips,slips,state}
}

if(!isMainThread){
 await RAPIER.init()
 parentPort.postMessage(play(workerData))
}else{
 const run=job=>new Promise((resolve,reject)=>{
  const w=new Worker(new URL(import.meta.url),{workerData:job})
  w.once('message',resolve);w.once('error',reject)
 })
 async function pool(jobs){
  const out=Array(jobs.length);let next=0
  await Promise.all(Array.from({length:Math.max(2,os.availableParallelism()-2)},async()=>{
   while(next<jobs.length){const i=next++;out[i]=await run(jobs[i])}
  }))
  return out
 }
 test('seeded win rates: average player about 1 in 5 on normal, good player clearly more',{timeout:120000},async()=>{
  const N=Number(process.env.N||75),seeds=[11,23,37,59]
  const jobs=[]
  for(const level of Object.keys(levels))for(const bot of Object.keys(bots))for(const seed of seeds)jobs.push({level,bot,seed,tries:N})
  const out=await pool(jobs),rate={}
  jobs.forEach((j,i)=>{
   const r=rate[j.level+' '+j.bot]||={wins:0,tries:0,grips:0,slips:0}
   for(const k in r)r[k]+=out[i][k]
  })
  for(const [k,r] of Object.entries(rate)){
   r.rate=r.wins/r.tries
   console.log(`# ${k.padEnd(15)} ${(r.rate*100).toFixed(1)}%  (${r.wins}/${r.tries}, 들어올림 ${(r.grips/r.tries*100).toFixed(0)}%, 놓침 ${(r.slips/r.tries*100).toFixed(0)}%)`)
  }
  if(process.env.RATES_ONLY)return
  const between=(k,a,b)=>assert.ok(rate[k].rate>=a&&rate[k].rate<=b,`${k} ${rate[k].rate}`)
  between('normal average',.16,.26)
  between('normal good',.30,.55)
  between('easy average',.21,.36)
  between('hard average',.08,.19)
  for(const level of Object.keys(levels))assert.ok(rate[level+' good'].rate>rate[level+' average'].rate*1.35,level)
  assert.ok(rate['easy average'].rate>rate['normal average'].rate&&rate['normal average'].rate>rate['hard average'].rate)
 })
 test('the same seed and inputs give the same world',{timeout:60000},async()=>{
  const [a,b]=await pool([0,1].map(()=>({level:'normal',bot:'average',seed:5,tries:12})))
  assert.deepEqual(a,b)
 })
}
