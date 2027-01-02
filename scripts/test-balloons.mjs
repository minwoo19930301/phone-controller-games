import test from 'node:test'
import assert from 'node:assert/strict'
import {placeBalloons} from '../public/seoul/balloons.mjs'

const overlap=(a,b)=>a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y
const range=n=>Array.from({length:n},(_,i)=>i)
const points=(n,x,y)=>range(n).map(i=>({slot:i+1,x,y}))
const screen={width:1440,height:870}

test('One through fifty speech bubbles fit around a clear central play area, even in a single cluster',()=>{
 const sizes=[[3840,2160],[3440,1440],[1920,1080],[1440,870],[1280,720],[1024,768],[844,390],[568,320],[390,844],[320,568]]
 for(const [width,height] of sizes){
  const center={x:width*.31,y:height*.45,width:width*.38,height:height*.22}
  for(let n=1;n<=50;n++){
   const players=points(n,width/2,height/2)
   const cells=placeBalloons({width,height,players})
   assert.deepEqual(cells.map(b=>b.slot),players.map(p=>p.slot))
   for(const [i,b] of cells.entries()){
    assert.ok(['top','bottom','left','right'].includes(b.edge))
    assert.ok([b.x,b.y,b.width,b.height].every(Number.isInteger))
    assert.ok(b.x>=0&&b.y>=64&&b.x+b.width<=width&&b.y+b.height<=height-32)
    assert.ok(b.width/b.height>1.52&&b.width/b.height<1.75)
    assert.ok(!overlap(b,center))
    assert.ok(!overlap(b,{x:width-50,y:height-50,width:38,height:38}))
    assert.ok(cells.slice(0,i).every(c=>!overlap(b,c)))
   }
  }
 }
})

test('Layout ignores packet order, resists minor jitter and follows players across the screen',()=>{
 const players=[{slot:10,x:375,y:422},{slot:3,x:1065,y:422}]
 const previous=placeBalloons({...screen,players})
 assert.deepEqual(previous.map(b=>b.edge),['right','left'])
 assert.deepEqual(placeBalloons({...screen,players:players.slice().reverse()}),previous)
 const moved=players.map(p=>({...p,x:screen.width-p.x}))
 assert.deepEqual(placeBalloons({...screen,players:moved,previous}).map(b=>b.edge),['left','right'])
 const cluster=points(10,720,435)
 const initial=placeBalloons({...screen,players:cluster})
 cluster.forEach(p=>{p.x+=3*Math.cos(p.slot);p.y+=3*Math.sin(p.slot)})
 assert.deepEqual(placeBalloons({...screen,players:cluster,previous:initial}),initial)
})

test('Changing rosters and view sizes discard obsolete slots without modifying prior rectangles',()=>{
 const players=points(10,720,435)
 const previous=placeBalloons({...screen,players})
 previous.forEach(Object.freeze)
 const survivors=players.filter(p=>p.slot%2===1)
 const cells=placeBalloons({width:390,height:844,players:survivors,previous})
 assert.deepEqual(cells.map(c=>c.slot),[1,3,5,7,9])
 for(const b of cells)assert.ok(b.x+b.width<=390&&b.y+b.height<=812)
 assert.deepEqual(placeBalloons({...screen,players:[],previous}),[])
})

test('Desktop feed widths scale with participant count and allow readable labels',()=>{
 for(const [count,target] of [[2,.205],[10,.16]]){
  const cells=placeBalloons({width:1920,height:1080,players:points(count,960,540)})
  assert.ok(cells.every(b=>Math.abs(b.width/1920-target)<.01))
 }
})

test('Inward speech tails do not cross for players spread throughout the broadcast',()=>{
 const sign=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)
 const crosses=(a,b,c,d)=>sign(a,b,c)*sign(a,b,d)<0&&sign(c,d,a)*sign(c,d,b)<0
 const clamp=(v,min,max)=>Math.max(min,Math.min(max,v))
 const players=[[.40,.61],[.36,.37],[.53,.49],[.65,.32],[.32,.55],[.71,.66],[.68,.48],[.51,.39],[.48,.54],[.55,.65]]
  .map(([x,y],i)=>({slot:i+1,x:x*screen.width,y:y*screen.height}))
 const cells=placeBalloons({...screen,players})
 const tails=cells.map(({edge,x,y,width:w,height:h},i)=>({
  x:edge==='left'?x+w:edge==='right'?x:clamp(players[i].x,x+w*.18,x+w*.82),
  y:edge==='top'?y+h:edge==='bottom'?y:clamp(players[i].y,y+h*.18,y+h*.82)
 }))
 for(let i=0;i<players.length;i++)for(let j=0;j<i;j++){
  assert.ok(!crosses(players[i],tails[i],players[j],tails[j]))
 }
})

test('A fifty-player broadcast keeps high seats stable and drops stale slots after a resize',()=>{
 const players=points(50,720,435)
 const previous=placeBalloons({...screen,players})
 assert.ok(previous.every(b=>b.width>=80))
 const moved=players.map(p=>({...p,x:p.x+Math.cos(p.slot),y:p.y+Math.sin(p.slot)})).reverse()
 assert.deepEqual(placeBalloons({...screen,players:moved,previous}),previous)
 const survivors=moved.filter(p=>p.slot>39)
 const reduced=placeBalloons({width:390,height:844,players:survivors,previous})
 assert.deepEqual(reduced.map(b=>b.slot),range(11).map(i=>i+40))
})

test('Dense split-screen rows fill the available area evenly at 15–50 seats',async()=>{
 const {denseGrid}=await import('../public/seoul/feeds.mjs')
 for(const [width,height,top] of [[1920,1080,60],[1024,768,106],[568,320,86],[320,568,86]]){
  for(let n=15;n<=50;n++){
   const players=points(n,0,0)
   const cells=denseGrid(players,width,height,top,76)
   assert.deepEqual(cells.map(b=>b.slot),players.map(p=>p.slot))
   assert.equal(cells.reduce((n,b)=>n+b.width*b.height,0),width*(height-top-76))
   for(const [i,b] of cells.entries()){
    assert.ok(b.width>=32&&b.height>=30)
    assert.ok(b.x>=0&&b.y>=top&&b.x+b.width<=width&&b.y+b.height<=height-76)
    assert.ok(cells.slice(0,i).every(c=>!overlap(b,c)))
   }
  }
 }
})
