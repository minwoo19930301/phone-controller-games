import test from 'node:test'
import assert from 'node:assert/strict'
import {machine,nearest,WIDTH,DEPTH,toys,motion} from '../public/claw/machine.mjs'

test('14 simultaneous claws each have a reachable different prize and independent score',()=>{
 const game=machine(Array.from({length:14},(_,i)=>i+1),90,42)
 const targets=new Map()
 for(const [slot,p] of game.players){
  targets.set(slot,nearest(game.prizes,p))
  assert.equal(game.drop(slot),true)
  assert.equal(game.drop(slot),false)
 }
 assert.equal(new Set(targets.values()).size,14)
 game.step(motion.grip+.02)
 assert.equal(game.prizes.filter(t=>t.held).length,14)
 assert.equal(game.frame().p.reduce((s,p)=>s+p[3],0),0)
 game.step(motion.win-motion.grip)
 for(const [slot,target] of targets){
  assert.equal(game.players.get(slot).score,toys[target.kind].points)
  assert.equal(target.hidden,true)
 }
 game.step(1)
 for(const t of targets.values())assert.notEqual(game.prizes[t.id],t)
 assert.equal(game.prizes.filter(t=>t.hidden||t.held).length,0)
 assert.equal(game.events.filter(e=>e.type==='win').length,14)
})
test('contested toys go to the nearest claw exactly once, and a miss releases early',()=>{
 const game=machine([1,2],60,42),a=game.players.get(1),b=game.players.get(2)
 const origin=nearest(game.prizes,a)
 b.x=a.x;b.z=a.z;a.x+=.21
 game.drop(1);game.drop(2);game.step(.58)
 assert.equal(origin.held,2)
 assert.equal(nearest([origin],a),null)
 assert.equal(game.events.filter(e=>e.type==='miss').length,1)
 game.step(.79)
 assert.equal(a.grab,null)
 assert.ok(b.grab)
 game.step(3)
 assert.deepEqual(game.frame().p.map(p=>p[4]),[0,1])
})
test('tied claws are not permanently ordered by seat',()=>{
 const winners=new Set()
 for(let i=1;i<31;i++){
  const game=machine([1,2],60,i),a=game.players.get(1),b=game.players.get(2)
  b.x=a.x;b.z=a.z;game.drop(1);game.drop(2);game.step(.6)
  assert.equal(game.prizes.filter(t=>t.held).length,1)
  winners.add(game.prizes.find(t=>t.held).held)
 }
 assert.equal(winners.size,2)
})
test('a final attempt finishes after time expires while all new attempts are blocked',()=>{
 const game=machine([1,2],60,12)
 game.step(59.99);assert.equal(game.drop(2),true);game.step(.08)
 assert.equal(game.frame().left,0)
 assert.equal(game.over,false)
 assert.equal(game.drop(1),false)
 game.step(3)
 assert.equal(game.over,true)
 assert.equal(game.players.get(2).count,1)
 const f=game.frame();game.step(20);assert.deepEqual(game.frame(),f)
})
test('stale movement stops, stays inside the machine and ignores invalid input',()=>{
 const game=machine([1],60,234),p=game.players.get(1),start=p.x
 game.move(5,1,1);game.move(1,Infinity,NaN);game.step(.12)
 assert.equal(p.x,start)
 game.move(1,9,0);game.step(.99)
 const pos=p.x;assert.ok(pos-start<1.2&&pos-start>.85)
 game.step(1);assert.ok(Math.abs(p.x-pos)<.001)
 for(let i=0;i<49;i++){game.move(1,-1,1);game.step(.2)}
 assert.ok(p.x< -5&&p.x>= -WIDTH/2&&p.z>2&&p.z<=DEPTH/2)
})
test('a claw added mid-round acts at once and leaves other scores alone',()=>{
  const game=machine([1,2],60,7)
  game.drop(1);game.step(motion.end+.1)
  const before=game.players.get(1).score
  assert.equal(game.add(3),true)
  assert.equal(game.add(3),false)
  assert.equal(game.players.get(1).score,before)
  assert.equal(game.drop(3),true)
  game.step(motion.end+.1)
  assert.equal(game.players.get(3).count,1)
})
