import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {frameBudget,limitedDevice,resolution} from '../public/seoul/quality.mjs'

test('메모리 정보가 없는 휴대폰도 보수적인 화질로 시작한다',()=>{
 for(const [gb,n] of [[undefined,8],[4,12],[8,4],[undefined,undefined],[2,6]])assert.ok(limitedDevice(gb,n))
 assert.equal(limitedDevice(8,8),false)
})

test('가로·세로·고해상도에서 버퍼 상한을 지키며 큰 화면 배율은 유지한다',()=>{
 for(const [width,height] of [[820,398],[390,844],[2048,1536],[360,640],[1920,1080]]){
  for(const [level,limit] of [225000,390000,720000].entries()){
   const d=resolution(width,height,3,level)
   assert.ok(Math.floor(d*width)*Math.floor(d*height)<=limit)
   assert.equal(d,resolution(height,width,3,level))
  }
  for(const n of [1,6])assert.equal(resolution(width,height,3,-1,n),
    Math.min(1.65,Math.sqrt((n>4?1570000:2220000)/width/height)))
 }
})

test('60·90·120Hz에서 의도한 프레임 제한이 추가 화질 저하를 유발하지 않는다',()=>{
 for(const hz of [60,90,120]){
  for(const [level,target] of [24,30,45].entries()){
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

test('한 번의 지연이나 화면 복귀는 무시하고 지속 지연에 두 단계로 대응한다',()=>{
 const b=frameBudget(2)
 let t=0
 const play=(step,n)=>{for(let i=0;i<n;i++)b.draw(t+=step,true)}
 play(16,20);play(300,1);play(16,170);play(3000,1)
 assert.equal(b.level,2)
 play(40,68);assert.equal(b.level,1)
 b.save(true);assert.equal(b.level,0)
 b.save(false);assert.equal(b.level,1)
 play(60,47);assert.equal(b.level,0)
 play(16,300);assert.equal(b.level,0)
 const restored=frameBudget(2)
 restored.lower();restored.save(true);restored.save(false);assert.equal(restored.level,0)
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
