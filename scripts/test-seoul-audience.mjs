import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Object3D,Vector3} from 'three'
import {clone} from 'three/addons/utils/SkeletonUtils.js'
import {broadcastBatch, nextCameraSlot, nextFeeds} from '../public/seoul/feeds.mjs'
import {standings} from '../public/seoul/standings.mjs'
import {seatCode, seatLabel, setNames, shortName} from '../public/seoul/names.mjs'

const players = Array.from({length:50},(_,i)=>({
 slot:i+1, team:i%2?'B':'A', alive:i>3, hp:i>3?5:0, kills:i%4,
}))

test('a repeated costume faces the same way as its first player after clone and retarget',async t=>{
 const browser=async file=>{
  const src=readFileSync(new URL('../public/'+file,import.meta.url),'utf8')
   .replaceAll("from 'three'","from '"+import.meta.resolve('three')+"'")
  return import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'))
 }
 const {makeHuman}=await browser('common/human.js')
 const {createRetarget}=await browser('seoul/retarget.js')
 const human=makeHuman({tier:'mid',seed:60,pose:'idle',shadowBlob:false,rigOnly:true})
 t.after(()=>human.dispose())
 const glb=readFileSync(new URL('../public/seoul/avatars/bear.glb',import.meta.url))
 const {nodes}=JSON.parse(glb.subarray(20,20+glb.readUInt32LE(12)))
 const original=new Object3D()
 // Use the same local bind offsets read by the solver, without textures.
 for(const {extras,translation} of nodes){
  if(!extras?.humanoid)continue
  const joint=new Object3D()
  joint.name=extras.humanoid
  if(translation)joint.position.fromArray(translation)
  original.add(joint)
 }
 for(let i=0;i<3;i++){
  const model=i?clone(original):original
  const bones=Object.fromEntries(model.children.map(b=>[b.name,b]))
  createRetarget(human,model,bones)
  const forward=new Vector3(0,0,-1).applyQuaternion(model.quaternion)
  assert.ok(forward.z>.999,'costume copy '+i+' unexpectedly faces backwards')
 }
})

test('50 feeds refresh in at most 28 frames, with extra draws for the tracked seat inside the same budget',()=>{
 for(const selected of [1,23,50]){
  const seen=new Set()
  let cursor=0
  for(let frame=0;frame<28;frame++){
   const result=broadcastBatch(players,cursor,false,false,selected,frame)
   cursor=result.cursor
   const slots=result.batch.map(p=>p.slot)
   assert.equal(slots.length,2)
   assert.notEqual(slots[0],slots[1])
   if(frame%5===0)assert.ok(slots.includes(selected))
   slots.forEach(n=>seen.add(n))
  }
  assert.equal(seen.size,50)
 }
})

test('grid, low graphics, smaller rooms and dropped seats preserve round robin draw order',()=>{
 for(const [boxes,grid,safe,selected] of [
  [players,true,false,50],[players,false,true,50],[players,true,true,50],
  [players.slice(0,14),false,false,12],[players.slice(0,49),false,false,50],
  [players,false,false,null],[[],false,false,1],
 ]){
  const result=broadcastBatch(boxes,49,grid,safe,selected,5)
  assert.deepEqual(result.batch,nextFeeds(boxes,49,grid,safe))
  assert.equal(result.cursor,boxes.length?(49+result.batch.length)%boxes.length:0)
 }
})

test('director prioritizes live action and manual cycling always advances to the next live player',()=>{
 const events=[
  {slot:41,type:'punch',target:0},{slot:31,type:'fall',target:31},
  {slot:0,type:'down',target:23},{slot:1,type:'down',target:2},
 ]
 assert.equal(nextCameraSlot(players,50,events),5)
 assert.equal(nextCameraSlot(players,50),5)
 assert.equal(nextCameraSlot(players,1),5)
 assert.equal(nextCameraSlot([{slot:4,alive:false,respawnAt:23}],1),null)
 events.push({slot:9,target:14,type:'punch'})
 assert.equal(nextCameraSlot(players,50,events),9)
 events.push({slot:39,target:8,type:'prism',headshot:true})
 assert.equal(nextCameraSlot(players,50,events),39)
 events.push({slot:24,target:2,type:'down'},{slot:50,target:1,type:'down'})
 assert.equal(nextCameraSlot(players,50,events),24)
 assert.equal(nextCameraSlot(players,24),25)
})

test('team standings show the whole winning side first, including eliminated teammates and their KOs',()=>{
 const s={players,teams:true,winnerTeam:'B'}
 const {ordered,won,stats,own,title}=standings(s,2)
 assert.equal(title,'B팀 승리')
 assert.deepEqual(ordered.slice(0,25).map(p=>p.team),Array(25).fill('B'))
 assert.equal(ordered[0].kills,3)
 assert.equal(ordered.length,50)
 assert.equal(own,players[1])
 assert.ok(won(own)&&!own.alive)
 assert.ok(!won(players[0]))
 assert.deepEqual(stats,[{team:'B',alive:23,kills:49},{team:'A',alive:23,kills:24}])
 assert.equal(players[0].slot,1)
 assert.equal(standings({...s,winnerTeam:null}).won(players[0]),false)
})

test('individual standings keep room ranks, no winner is invented for a tie',()=>{
 const ranked=players.map((p,i)=>({...p,team:null,rank:50-i}))
 const s={players:ranked,teams:false,time:300,winner:50}
 const {ordered,title,own}=standings(s,51)
 assert.equal(title,'50P  판정승')
 assert.equal(ordered[0].slot,50)
 assert.equal(own,undefined)
 assert.equal(standings({...s,winner:null}).title,'무승부')
 assert.equal(standings({...s,players:[{...ranked[0],bot:true}]},1).own,undefined)
})

test('numbers identify repeated names, team codes and bots without splitting surrogate pairs',()=>{
 const name='선수🎮게임'
 setNames([1,49].map(slot=>({slot,name,custom:true})))
 try{
  assert.equal(shortName(1,3),'선수🎮…')
  assert.equal(seatCode(players[49]),'B50')
  assert.equal(seatLabel(players[0],3),'A1 · 선수🎮…')
  assert.equal(seatLabel(players[48],3),'A49 · 선수🎮…')
  assert.equal(seatLabel({...players[48],bot:true}),'A49 · AI')
  assert.equal(seatLabel({slot:10}),'10P')
 }finally{setNames([])}
})
