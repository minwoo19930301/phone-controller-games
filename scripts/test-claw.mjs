import test from 'node:test'
import assert from 'node:assert/strict'
import RAPIER from '../public/claw/vendor/rapier.mjs'
import {BOX,OPEN,SHUT,timing,levels,random,planGrip,gripAt,angleAt,fellThrough,creditFor,CREDIT,slipKind,swingStep,toys} from '../public/claw/rules.mjs'
import {createWorld} from '../public/claw/world.mjs'
import {stick,upVector,DEAD,FULL} from '../public/claw/tilt.mjs'

await RAPIER.init()
const make=(o={})=>createWorld(RAPIER,{slots:[1],seed:9,...o})
const run=(g,sec)=>{for(let i=0;i<Math.round(sec*60);i++)g.tick()}
const at=(g,q)=>q.body.translation()

test('grip is full at the bottom, fades while lifting and travelling, and the claw opens a little',()=>{
 const plan=planGrip(levels.normal,()=>.5)
 assert.equal(plan.strong,false)
 assert.equal(gripAt(plan,'close',0),plan.full)
 assert.equal(gripAt(plan,'up',0),plan.full)
 assert.ok(gripAt(plan,'up',timing.fade+.2)<plan.full*.4)
 assert.ok(gripAt(plan,'travel',1)<plan.full*.4)
 assert.equal(angleAt(plan,'close',0,levels.normal.relax),SHUT)
 assert.ok(angleAt(plan,'travel',1,levels.normal.relax)<SHUT-.5)
})
test('a strong grab keeps full force and happens rarely',()=>{
 const rand=random(3),plans=Array.from({length:4000},()=>planGrip(levels.normal,rand))
 const strong=plans.filter(p=>p.strong)
 assert.ok(Math.abs(strong.length/4000-levels.normal.strong)<.015)
 assert.ok(Math.abs(gripAt(strong[0],'up',3)-strong[0].full)<1e-9)
 assert.equal(angleAt(strong[0],'travel',1,.7),SHUT)
 assert.ok(levels.easy.strong>levels.normal.strong&&levels.normal.strong>levels.hard.strong)
})
test('only a fall below the chute counts, and credit expires',()=>{
 assert.equal(fellThrough(-2,BOX.d/2+.5),true)
 assert.equal(fellThrough(.2,BOX.d/2+.5),false)
 assert.equal(fellThrough(-2,0),false)
 assert.equal(creditFor({by:4,byAt:10},10+CREDIT-.1),4)
 assert.equal(creditFor({by:4,byAt:10},10+CREDIT+.1),0)
 assert.equal(creditFor({by:0,byAt:-99},0),0)
})
test('slips near the chute read as close calls',()=>{
 assert.equal(slipKind('up',0,-1),'slip')
 assert.equal(slipKind('up',0,BOX.d/2-.5),'close')
 assert.equal(slipKind('travel',.8,0),'close')
 assert.equal(slipKind('travel',.2,0),'slip')
})
test('the cable swings behind a carriage that starts moving and settles again',()=>{
 let s=0,v=0
 for(let i=0;i<30;i++)[s,v]=swingStep(s,v,8,1/60,1)
 assert.ok(s<-.05)
 for(let i=0;i<600;i++)[s,v]=swingStep(s,v,0,1/60,1)
 assert.ok(Math.abs(s)<.01)
})
test('tilt has a dead zone, grows with the angle and maps to screen directions',()=>{
 const flat=upVector(0,0),near=(a,b)=>assert.ok(Math.abs(a-b)<.02,a+' '+b)
 assert.deepEqual(stick(upVector(DEAD-1,0),flat),[0,0])
 const right=stick(upVector(0,FULL),flat);near(right[0],1);near(right[1],0)
 const forward=stick(upVector(-FULL,0),flat);near(forward[0],0);near(forward[1],-1)
 const half=stick(upVector(0,(DEAD+FULL)/2),flat);near(half[0],.5)
 near(stick(upVector(0,60),flat)[0],1)
 // 40도로 세워 든 자세를 중앙으로 삼아도 같게 움직입니다.
 const held=upVector(40,0)
 assert.deepEqual(stick(upVector(40,0),held),[0,0])
 assert.ok(stick(upVector(20,0),held)[1]<-.9)
 assert.ok(stick(upVector(40,25),held)[0]>.5)
 // 가로로 돌려 든 폰(90도)은 기기의 아래쪽(-y)이 화면 오른쪽입니다.
 assert.ok(stick(upVector(20,0),flat,90)[0]>.9)
})
test('a drop runs the whole cycle and returns to aiming, and a second drop waits',()=>{
 const g=make(),p=g.players.get(1),home={x:p.x,z:p.z}
 assert.equal(g.drop(1),true)
 assert.equal(g.drop(1),false)
 run(g,9)
 assert.equal(p.phase,'aim')
 assert.ok(Math.hypot(p.x-home.x,p.z-home.z)<.05)
 assert.equal(g.events[0].type,'down')
 assert.ok(g.events.some(e=>e.type==='ready'))
 g.free()
})
test('a prize pushed over the wall is credited to whoever touched it last, once it falls',()=>{
 const g=make({slots:[1,2]}),q=g.prizes[0]
 q.by=2;q.byAt=g.time
 q.body.setTranslation({x:0,y:1.6,z:BOX.d/2+.7},true);q.body.setLinvel({x:0,y:0,z:0},true)
 g.tick()
 assert.equal(g.players.get(2).score,0)
 run(g,1.5)
 assert.equal(g.players.get(2).score,toys[q.kind].points)
 assert.equal(g.players.get(1).score,0)
 assert.equal(g.prizes.includes(q),false)
 g.free()
})
test('new prizes arrive at the back when the pile is low and leave the front alone',()=>{
 const g=make({slots:[]})
 run(g,3)
 const front=g.prizes.filter(q=>at(g,q).z>1.8).map(q=>[q.id,at(g,q).x,at(g,q).z])
 for(const q of g.prizes.filter(q=>at(g,q).z<0).slice(0,8))g.remove(q)
 const before=g.prizes.length,last=Math.max(...g.prizes.map(q=>q.id))
 run(g,6)
 assert.ok(g.prizes.length>=before+7)
 assert.ok(g.prizes.filter(q=>q.id>last).every(q=>at(g,q).z<1.2))
 for(const [id,x,z] of front){
  const q=g.prizes.find(q=>q.id===id)
  assert.ok(Math.hypot(at(g,q).x-x,at(g,q).z-z)<.15,'front prize moved '+id)
 }
 g.free()
})
test('14 claws fit, a late one joins mid round, and stale input stops',()=>{
 const g=createWorld(RAPIER,{slots:Array.from({length:13},(_,i)=>i+1),seed:4})
 assert.equal(g.add(14),true)
 assert.equal(g.add(14),false)
 assert.equal(g.drop(14),true)
 const p=g.players.get(1),x=p.x
 g.move(1,9,0);run(g,2)
 const moved=p.x-x
 assert.ok(moved>.6&&moved<1.6,String(moved))
 const stop=p.x;run(g,1)
 assert.ok(Math.abs(p.x-stop)<.02)
 g.move(1,Infinity,NaN);g.move(99,1,1)
 g.free()
})
test('the last attempt finishes after time runs out and no new one starts',()=>{
 const g=make({slots:[1,2],duration:5})
 run(g,4.9)
 assert.equal(g.drop(2),true)
 run(g,.2)
 assert.equal(g.left,0)
 assert.equal(g.drop(1),false)
 assert.equal(g.over,false)
 run(g,14)
 assert.equal(g.over,true)
 const time=g.time;g.step(1)
 assert.equal(g.time,time)
 g.free()
})

// 빈 기계에 앞벽 탑 하나(쿠션 둘 위에 네모 인형)를 세웁니다.
function tower(){
 const g=make()
 for(const q of [...g.prizes])g.remove(q)
 const z=BOX.d/2-.62
 g.spawn(0,.25,z,4,0,0);g.spawn(0,.74,z,4,0,0)
 const top=g.spawn(0,1.31,z,3,0,0)
 run(g,2)
 return {g,z,top}
}
test('front towers stand on most seeds and survive 30 idle seconds',()=>{
 let started=0,kept=0
 for(let seed=1;seed<=20;seed++){
  const g=createWorld(RAPIER,{seed})
  const standing=()=>g.tops.filter(id=>{const q=g.prizes.find(p=>p.id===id);return q&&at(g,q).y>1.1&&at(g,q).z>2.1}).length
  const a=standing();run(g,30);started+=a;kept+=standing();g.free()
 }
 assert.ok(started>=48,`${started}/60 towers at the start`)
 assert.ok(kept>=started-3,`${kept}/${started} towers after 30 s`)
})
test('a prize let go above a tower stays on top of it',()=>{
 const {g,z,top}=tower()
 g.remove(top)
 const q=g.spawn(.05,1.75,z,3,0,0)
 run(g,4)
 assert.ok(at(g,q).y>1.1&&at(g,q).z<BOX.d/2,`${at(g,q).y} ${at(g,q).z}`)
 g.free()
})
test('pressing just behind the top of a tower tips it over the wall and scores through real contact',()=>{
 const {g,z,top}=tower()
 assert.equal(top.by,0)
 g.aim(1,0,z-.6);g.drop(1);run(g,12)
 assert.equal(g.prizes.includes(top),false)
 // 탑이 무너지며 아래 쿠션까지 넘어갈 수도 있습니다.
 const win=g.events.find(e=>e.type==='win'&&e.prize===top.id)
 assert.ok(win&&win.slot===1)
 assert.ok(g.players.get(1).score>=toys[3].points)
 g.free()
})
