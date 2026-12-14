import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PerspectiveCamera} from 'three'
import {district} from '../public/seoul/drive.mjs'
import {BUILDINGS,levelHit} from '../public/seoul/levels.mjs'
import {entrances,buildingLabel,accessible,destination} from '../public/seoul/entrances.mjs'
import {playerLabels} from '../public/seoul/player-marks.mjs'
import {showsOnMap,scoutMarks} from '../public/seoul/powers.mjs'

const world=district(JSON.parse(readFileSync(new URL('../public/seoul/plan.json',import.meta.url))))
function fixture(){
 const viewer={x:0,y:0,z:230,slot:1,team:'A',alive:true}
 const rival={...viewer,z:220,slot:2,team:'B'}
 const friend={...viewer,z:220,x:3,slot:3}
 const camera=new PerspectiveCamera(40,2,.05,900)
 camera.position.set(0,1.38,230)
 camera.updateMatrixWorld()
 const packet={phase:'playing',round:1,players:[viewer,rival,friend],cars:[],smokes:[]}
 const frame={camera,width:800,height:400,viewer,packet,world,visible:new Set([1,2,3]),
  people:new Map(packet.players.map(p=>[p.slot,p])),cars:new Map(),cover:[],collapsed:new Set()}
 const labels=playerLabels(()=>1.91)
 return {viewer,rival,friend,frame,packet,labels,opponent:(now=0)=>labels(frame,now).find(a=>!a.ally)}
}

test('only a deliberate on-screen observation reveals a rival, for at most three seconds',()=>{
 const {frame,rival,opponent}=fixture()
 assert.equal(opponent(),undefined)
 frame.aiming=true
 rival.x=2
 assert.equal(opponent(),undefined)
 rival.x=0
 assert.equal(opponent(80)?.text,'적군')
 frame.aiming=false
 rival.x=2
 assert.equal(opponent(3079)?.slot,2)
 assert.equal(opponent(3080),undefined)
})

test('cover, smoke, disguise, decoys, camera changes and round changes forget the badge immediately',()=>{
 const variants=[
  ({frame})=>{frame.cover=[{x:0,z:225,w:2,d:1,h:2}]},
  ({packet})=>{packet.fields=[{type:'wall',x:0,z:225,w:2,d:1,h:2}]},
  ({packet,frame})=>{const car={x:0,z:225,y:0,a:0,kind:'van',id:4};packet.cars=[car];frame.cars.set(4,car)},
  ({packet})=>{packet.smokes=[{x:0,y:0,z:225,r:2}]},
  ({packet})=>{packet.decoys=[{slot:2}]},
  ({rival})=>{rival.disguise='tree'},
  ({rival})=>{rival.cloaked=true},
  ({rival})=>{rival.z=232},
  ({rival})=>{rival.x=20},
  ({rival})=>{rival.alive=false},
  ({frame})=>{frame.visible.delete(2)},
  ({frame,rival})=>{frame.scoped=true;rival.x=4},
  ({rival,packet})=>{packet.event={id:'rain'};rival.z=180},
  ({viewer})=>{viewer.alive=false},
  ({packet})=>{packet.round++},
  ({packet})=>{packet.wait=true},
  ({labels})=>labels(null),
 ]
 for(const change of variants){
  const f=fixture()
  f.frame.aiming=true
  assert.ok(f.opponent())
  f.frame.aiming=false
  change(f)
  assert.equal(f.opponent(10),undefined,String(change))
  Object.assign(f.rival,{x:0,z:220,alive:true,disguise:null,cloaked:false})
  Object.assign(f.packet,{fields:[],decoys:[],smokes:[],cars:[],wait:false})
  f.frame.cover=[];f.frame.visible.add(2);f.viewer.alive=true
  assert.equal(f.opponent(20),undefined,String(change))
 }
})

test('actual city geometry and a playable lobby wall suppress the badge',()=>{
 const {frame,rival,opponent}=fixture()
 frame.aiming=true
 assert.ok(opponent())
 // The large landmark on the avenue is represented in district().
 for(const [x,z,end] of [[8.61,349,325],[-49,150,140]]){
  frame.viewer.x=rival.x=x
  frame.viewer.z=z;rival.z=end
  frame.camera.position.set(x,1.38,z);frame.camera.updateMatrixWorld()
  assert.equal(opponent(),undefined)
 }
})

test('only visible allies get a single small marker without ranges or edge arrows',()=>{
 const {frame,friend,viewer,labels,packet}=fixture()
 const car={kind:'van',id:1,x:3,z:220,y:0,a:0}
 packet.cars.push(car);frame.cars.set(1,car);friend.car=1
 const [mark]=labels(frame)
 assert.ok(mark.ally&&!mark.text&&!mark.arrow)
 friend.z=270
 assert.deepEqual(labels(frame),[])
 friend.z=220
 frame.cover=[{x:1.5,z:225,w:3,d:1,h:4}]
 assert.deepEqual(labels(frame),[])
 frame.cover=[];frame.visible.delete(3)
 assert.deepEqual(labels(frame),[])
 frame.visible.add(3);friend.x=20
 assert.deepEqual(labels(frame),[])
 friend.x=3
 viewer.team=friend.team=null
 assert.deepEqual(labels(frame),[])
})

test('proximity creates no minimap leak and scout snapshots never track a moving rival',()=>{
 const {viewer,rival,friend,packet}=fixture()
 assert.equal(showsOnMap(viewer,rival,[]),false)
 assert.equal(showsOnMap(viewer,friend,[]),true)
 assert.equal(showsOnMap({...viewer,radar:25},rival,[]),true)
 assert.equal(showsOnMap(viewer,{...rival,marked:1},[]),true)
 friend.scouted=[{x:rival.x,z:rival.z,left:5}]
 rival.x=9
 assert.deepEqual(scoutMarks(viewer,packet.players),[{x:0,z:220,left:5}])
 assert.equal(showsOnMap(viewer,rival,[]),false)
})

test('the ten entrance labels point to actual gaps on both sides of all five buildings',()=>{
 const {frame,viewer}=fixture()
 const {camera}=frame
 assert.equal(entrances.length,10)
 for(const b of BUILDINGS){
  const doors=entrances.filter(d=>d.b===b)
  assert.equal(doors.length,2)
  for(const d of doors){
   assert.equal(levelHit(d.x,d.z,.42,0),false)
   viewer.x=d.x+d.nx*30;viewer.z=d.z+d.nz*30
   camera.position.set(viewer.x,1.5,viewer.z)
   camera.lookAt(d.x,1.5,d.z);camera.updateMatrixWorld()
   const label=buildingLabel(frame)
   assert.equal(label?.text,'입구 30m',b.id+' '+d.nx)
   assert.ok(Math.abs(label.x-400)<1)
   assert.equal(buildingLabel({...frame,aiming:true}),undefined)
   camera.lookAt(viewer.x+d.nx,1.5,viewer.z+d.nz);camera.updateMatrixWorld()
   // Turning away can now reveal a different tower on the other side.
   assert.notEqual(buildingLabel(frame)?.site,b.id)
  }
 }
})

test('lift directions follow the current floor and yield to the button when in reach',()=>{
 const {frame,viewer}=fixture()
 for(const b of BUILDINGS){
  for(const y of [0,b.h]){
   Object.assign(viewer,{x:b.x,z:b.z,y,lift:false})
   const expected=y?'1층':'옥상'
   assert.equal(destination(viewer),expected)
   assert.ok(buildingLabel(frame)?.text.startsWith(y?'엘리베이터 ↓ 1층':'엘리베이터 ↑ 옥상'))
   viewer.lift=true
   assert.equal(buildingLabel(frame),undefined)
  }
 }
})

test('a building warning immediately takes its signs and both landing guides out of service',()=>{
 const {frame,viewer,packet}=fixture()
 const b=BUILDINGS[0]
 viewer.x=b.x;viewer.z=b.z
 packet.time=100
 assert.ok(buildingLabel(frame))
 packet.strikes=[{building:b.id,at:104}]
 assert.equal(accessible(b,packet),false)
 assert.equal(accessible(BUILDINGS[1],packet),true)
 assert.equal(buildingLabel(frame),undefined)
 packet.strikes=[]
 packet.collapsed=[{id:b.id,at:104}]
 packet.time=110;viewer.y=b.h
 assert.equal(buildingLabel(frame),undefined)
 packet.collapsed=[]
 assert.ok(buildingLabel(frame))
})
