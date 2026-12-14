import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {hoodPreview} from '../public/seoul/hood-preview.mjs'
import {frameBudget,initialLevel,limitedDevice,resolution} from '../public/seoul/quality.mjs'

test('메모리를 모르는 기기는 텍스처만 절약하고 해상도는 중간 이상으로 시작한다',()=>{
 for(const [gb,n] of [[undefined,8],[4,12],[8,4],[undefined,undefined],[2,6]])assert.ok(limitedDevice(gb,n))
 assert.equal(limitedDevice(8,8),false)
 assert.equal(initialLevel(undefined,6),2)
 assert.equal(initialLevel(undefined,undefined),2)
 assert.equal(initialLevel(2,8),0)
 assert.equal(initialLevel(4,8),1)
 assert.equal(initialLevel(8,2),1)
 assert.equal(initialLevel(8,8),3)
})

test('가로·세로·고해상도에서 버퍼 상한을 지키며 큰 화면 배율은 유지한다',()=>{
 for(const [width,height] of [[820,398],[390,844],[2048,1536],[360,640],[1920,1080]]){
  for(const [level,limit] of [225000,540000,860000,1240000,1560000].entries()){
   const d=resolution(width,height,3,level)
   assert.ok(Math.floor(d*width)*Math.floor(d*height)<=limit)
   assert.equal(d,resolution(height,width,3,level))
   if(width===820)assert.ok(Math.floor(d*width)*Math.floor(d*height)>limit*.99)
   assert.ok(resolution(width,height,1,level)<=1)
  }
  for(const n of [1,6])assert.equal(resolution(width,height,3,-1,n),
    Math.min(1.65,Math.sqrt((n>4?1570000:2220000)/width/height)))
 }
})

test('60·90·120Hz에서 의도한 프레임 제한이 추가 화질 저하를 유발하지 않는다',()=>{
 for(const hz of [60,90,120]){
  for(const [level,target] of [24,30,30,45].entries()){
   const b=frameBudget(level)
   let frames=0
   for(let i=0;i<hz*10;i++)if(b.draw(1000*i/hz,true))frames++
   assert.equal(b.level,level)
   assert.ok(Math.abs(frames-target*10)<=1,level+' '+hz+' '+frames)
  }
 }
 const desktop=frameBudget()
 for(let i=0;i<110;i++)assert.ok(desktop.draw(i*100,true))
 assert.equal(desktop.level,-1)
})

function simulate(start){
 const b=frameBudget(start)
 let t=0
 b.draw(0,false)
 return {b,play(step,n,playing=true){for(let i=0;i<n;i++)b.draw(t+=step,playing)}}
}

test('로비, 일시적 지연과 화면 복귀로 화질을 내리지 않는다',()=>{
 const {b,play}=simulate(3)
 play(70,400,false);play(16,20);play(900,1);play(16,170);play(3000,1)
 play(50,90)
 assert.equal(b.level,3)
 b.reset();play(16,200)
 assert.equal(b.level,3)
})

test('계속 느릴 때만 한 단계씩 낮추고 안정화 후 천천히 회복한다',()=>{
 const {b,play}=simulate(3)
 play(40,125);assert.equal(b.level,2)
 play(50,100);assert.equal(b.level,1)
 play(80,100);assert.equal(b.level,1)
 play(80,4);assert.equal(b.level,0)
 play(20,650);assert.equal(b.level,0)
 play(20,50);assert.equal(b.level,1)
 play(20,700);assert.equal(b.level,2)
 play(20,700);assert.equal(b.level,3)
 play(20,700);assert.equal(b.level,3)
})

test('고화질과 절약은 고정되며 자동 복귀, 저사양 상한과 그래픽 복구가 우선된다',()=>{
 for(const [start,high,ceiling] of [[0,1,0],[1,2,2],[2,4,3],[3,4,3]]){
  const {b,play}=simulate(start)
  b.select('high');play(90,300);assert.equal(b.level,high)
  b.select('saving');play(16,1200);assert.equal(b.level,0)
  b.select('auto');assert.equal(b.level,start)
  play(16,2000);assert.equal(b.level,ceiling)
  b.lower();b.select('high');b.select('auto');play(16,2000)
  assert.ok(b.safe);assert.equal(b.mode,'saving');assert.equal(b.level,0)
 }
})

test('휴대폰 전용 경량 모델의 압축 스트림, 재질과 움직이는 바퀴가 유효하다',()=>{
 const get=name=>{
  const buf=readFileSync(new URL('../public/seoul/'+name+'.glb',import.meta.url))
  assert.equal(buf.readUInt32LE(8),buf.length)
  return JSON.parse(buf.toString('utf8',20,20+buf.readUInt32LE(12)))
 }
 const tris=j=>j.meshes.flatMap(m=>m.primitives).reduce((sum,p)=>sum+j.accessors[p.indices].count/3,0)
 for(const name of ['coupe','sejong','gate','yi']){
  const full=get(name),lod=get('mobile/'+name)
  assert.ok(tris(lod)>10000&&tris(lod)<tris(full)*.4)
  assert.ok(lod.buffers[0].byteLength<full.buffers[0].byteLength*.3)
  for(const view of lod.bufferViews){
   const data=view.extensions?.EXT_meshopt_compression||view
   assert.ok((data.byteOffset||0)+data.byteLength<=lod.buffers[data.buffer].byteLength)
  }
  if(name==='coupe'){
   assert.equal(lod.nodes.filter(o=>/^Wheel(F|R)(L|R)$/.test(o.name)).length,4)
   assert.ok(lod.materials.some(o=>o.name==='Paint'))
  }else assert.equal(lod.images[0].mimeType,'image/webp')
 }
})

test('원본 모델이 준비될 때까지 이전 캐릭터를 표시하고 연속 선택의 마지막 응답만 반영한다',()=>{
 const preview=hoodPreview(),loaded=new Set([0,1,3]),seen=[]
 const present=index=>{seen.push(index);return loaded.has(index)}
 assert.ok(preview.waiting)
 assert.equal(preview.update(present),false)
 preview.acknowledge(0)
 assert.ok(preview.update(present))
 assert.equal(preview.shown,0)
 assert.ok(!preview.waiting)
 preview.step();preview.step();preview.step()
 assert.ok(preview.waiting)
 preview.acknowledge(1)
 assert.equal(preview.update(present),false)
 preview.acknowledge(3)
 assert.equal(preview.update(present),false)
 preview.acknowledge(5)
 assert.equal(preview.update(present),false)
 assert.ok(preview.waiting)
 assert.equal(preview.shown,0)
 loaded.add(5)
 assert.ok(preview.update(present))
 assert.equal(preview.shown,5)
 assert.ok(!preview.waiting)
 assert.deepEqual(seen,[0,5,5])
})

test('되돌리기와 재접속 뒤에 늦게 도착한 모델을 표시하지 않는다',()=>{
 const preview=hoodPreview(),loaded=new Set([0])
 const present=index=>loaded.has(index)
 preview.acknowledge(0);preview.update(present)
 preview.step();preview.acknowledge(1)
 assert.equal(preview.update(present),false)
 preview.step();preview.acknowledge(0)
 assert.ok(preview.update(present))
 loaded.add(1)
 assert.equal(preview.update(present),false)
 assert.equal(preview.shown,0)
 preview.leave()
 assert.ok(preview.waiting)
 assert.ok(preview.update(present))
 preview.step();preview.reset()
 assert.equal(preview.shown,null)
 assert.equal(preview.update(present),false)
 preview.acknowledge(1)
 assert.ok(preview.update(present))
 assert.equal(preview.shown,1)
 assert.ok(!preview.waiting)
})

test('중계와 분할 화면은 첫 프레임과 복구 직후에도 작은 화면을 차례로 그린다',async()=>{
 const {nextFeeds,feedSize}=await import('../public/seoul/feeds.mjs')
 for(const grid of [false,true])for(const safe of [true,false])for(let count=1;count<=14;count++){
  const boxes=Array.from({length:count},(_,slot)=>({slot,width:1440,height:870}))
  let cursor=0
  const seen=new Set()
  for(let i=0;i<count;i++){
   const batch=nextFeeds(boxes,cursor,grid,safe)
   assert.ok(batch.length>0&&batch.length<=(safe?1:grid?3:2))
   cursor=(cursor+batch.length)%count
   for(const box of batch)seen.add(box.slot)
  }
  assert.equal(seen.size,count)
  const [w,h]=feedSize(boxes[0],count,grid,safe)
  assert.ok(w*h*count<=(safe?760000:grid?2200000:1450000))
  assert.ok(Math.abs(w/h-1440/870)<.02)
 }
})
test('중계 화면의 갱신 빈도는 제한하되 개인 화면은 유지하고 그래픽 복구 시 부하를 줄인다',()=>{
 const budget=frameBudget()
 let drawn=0
 for(let i=0;i<120;i++)if(budget.draw(i*1000/120,true,'broadcast'))drawn++
 assert.equal(drawn,45)
 for(let i=0;i<120;i++)assert.ok(budget.draw(i*1000/120+1000,true,'solo'))
 budget.lower()
 assert.equal(budget.level,2)
 assert.ok(budget.safe)
})

test('개인 시점은 안정적인 60·90·120Hz에서 일정한 간격으로 그린다',()=>{
 for(const [hz,fps] of [[60,60],[90,45],[120,60]]){
  const b=frameBudget(3),samples=[]
  for(let i=0;i<hz*5;i++)if(b.draw(i*1000/hz,true,'solo')&&i>=hz*2)samples.push(i)
  assert.equal(samples.length,fps*3)
  assert.ok(samples.slice(1).every((i,k)=>i-samples[k]===hz/fps))
  assert.equal(b.level,3)
 }
})

test('개인 시점이 밀리면 먼저 프레임을 안정시키고 절약 설정과 복구 모드를 지킨다',()=>{
 const b=frameBudget(3)
 let now=0
 const count=(hz,n)=>{
  let frames=0
  for(let i=0;i<n;i++)if(b.draw(now+=1000/hz,true,'solo'))frames++
  return frames
 }
 count(60,132)
 assert.equal(count(60,60),60)
 count(40,85)
 assert.equal(b.level,3)
 assert.ok(Math.abs(count(60,120)-60)<=1)
 count(60,660)
 assert.equal(count(60,60),60)
 b.select('saving')
 assert.ok(Math.abs(count(60,180)-72)<=1)
 b.lower()
 assert.ok(Math.abs(count(60,180)-72)<=1)
})
