// Rebuild mobile LODs from the published game assets with gltfpack 0.24
// (npm install --prefix .work/mobile/tools --no-save gltfpack@0.24.0) and
// libwebp's cwebp. Set GLTFPACK to use an alternate local binary.
import {execFileSync} from 'node:child_process'
import {mkdirSync,readFileSync,writeFileSync,rmSync,mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'

process.chdir(fileURLToPath(new URL('../../',import.meta.url)))
const out='public/seoul/mobile',pack=process.env.GLTFPACK||'.work/mobile/tools/node_modules/.bin/gltfpack'
mkdirSync(out,{recursive:true})
for(const [source,name,w,h] of [
 ['golf/nature/kloppenheim_06_puresky','sky',1024,320],
 ['golf/nature/oak','oak',384,401],
 ['burger/finish/clean_asphalt-Diffuse','asphalt',512,512],
 ['burger/finish/concrete_tiles_02-Diffuse','pavement',512,512]
]){
 execFileSync('cwebp',['-quiet','-q','84','-resize',w,h,'public/'+source+'.webp','-o',out+'/'+name+'.webp'])
}
for(const [name,ratio] of [['gate',.34],['sejong',.22],['yi',.25],['coupe',.19]]){
 const file=out+'/'+name+'.glb'
 const source='public/seoul/'+name+'.glb'
 const tmp=mkdtempSync(tmpdir()+'/seoul-lod-')
 try{
  const vehicle=name==='coupe'
  const input=vehicle?batchCar(source,tmp+'/batched.glb'):source
  execFileSync(pack,['-i',input,'-o',file,'-kn','-km','-cc','-si',ratio,'-se',vehicle?.009:.025,'-sv',...vehicle?[]:['-sa']])
 }finally{rmSync(tmp,{recursive:true})}
 const data=readFileSync(file)
 const doc=JSON.parse(data.toString('utf8',20,20+data.readUInt32LE(12)))
 if(doc.images?.length)encodeAtlas(file,data,doc)
 const tris=doc.meshes.flatMap(m=>m.primitives).reduce((s,p)=>s+doc.accessors[p.indices].count/3,0)
 console.log(name,tris,'triangles',readFileSync(file).length,'bytes')
}

// Replace the single embedded material atlas. gltfpack puts it before the
// meshopt streams in buffer 0. Buffer 1 describes the decoded vertex data.
function encodeAtlas(file,data,doc){
 const img=doc.images[0],v=doc.bufferViews[img.bufferView]
 if(doc.images.length!==1||v.byteOffset!==0||v.buffer!==0||doc.textures.length!==1)throw Error(file)
 const align=n=>(n+3)&~3
 const source=data.subarray(28+data.readUInt32LE(12))
 const tmp=mkdtempSync(tmpdir()+'/seoul-atlas-')
 let packed
 try{
  writeFileSync(tmp+'/source.jpg',source.subarray(0,v.byteLength))
  packed=execFileSync('cwebp',['-quiet','-resize','512','0','-q','83',tmp+'/source.jpg','-o','-'])
 }finally{rmSync(tmp,{recursive:true})}
 const delta=align(packed.length)-align(v.byteLength)
 const buffer=Buffer.concat([packed,Buffer.alloc(align(packed.length)-packed.length),source.subarray(align(v.byteLength))])
 v.byteLength=packed.length
 for(const b of doc.bufferViews){
  if(b!==v&&b.buffer===0)b.byteOffset+=delta
  const stream=b.extensions?.EXT_meshopt_compression
  if(stream?.buffer===0)stream.byteOffset+=delta
 }
 doc.buffers[0].byteLength+=delta
 img.mimeType='image/webp'
 const t=doc.textures[0]
 t.extensions={...t.extensions,EXT_texture_webp:{source:t.source}}
 delete t.source
 for(const set of [doc.extensionsUsed,doc.extensionsRequired])set.push('EXT_texture_webp')
 writeGLB(file,data,doc,buffer)
}

// Paint and windows keep their materials. Vertex-colour all the smaller
// fixed details so the exporter can batch them. Each wheel stays animated.
function batchCar(source,file){
 const data=readFileSync(source)
 const doc=JSON.parse(data.toString('utf8',20,20+data.readUInt32LE(12)))
 const parts=[data.subarray(28+data.readUInt32LE(12))]
 const body=doc.materials.push({name:'Trim',pbrMetallicRoughness:{metallicFactor:.19,roughnessFactor:.56}})-1
 for(const mesh of doc.meshes)for(const p of mesh.primitives){
  const mat=doc.materials[p.material]
  if(mat.name==='Glass'||mat.name==='Paint')continue
  const color=mat.pbrMetallicRoughness.baseColorFactor.slice(0,3).map(v=>Math.round(255*v))
  const count=doc.accessors[p.attributes.POSITION].count
  const bytes=Buffer.alloc(count*4,Buffer.from([...color,255]))
  const view=doc.bufferViews.push({buffer:0,byteOffset:doc.buffers[0].byteLength,byteLength:bytes.length,target:34962})-1
  p.attributes.COLOR_0=doc.accessors.push({bufferView:view,componentType:5121,count,type:'VEC4',normalized:true})-1
  p.material=body
  parts.push(bytes)
  doc.buffers[0].byteLength+=bytes.length
 }
 writeGLB(file,data,doc,Buffer.concat(parts))
 return file
}
function writeGLB(file,data,doc,buffer){
 const align=n=>(n+3)&~3
 const str=Buffer.from(JSON.stringify(doc))
 const header=Buffer.alloc(20),binary=Buffer.alloc(8)
 data.copy(header,0,0,20)
 header.writeUInt32LE(28+align(str.length)+buffer.length,8)
 header.writeUInt32LE(align(str.length),12)
 binary.writeUInt32LE(buffer.length)
 binary.write('BIN',4)
 writeFileSync(file,Buffer.concat([header,str,Buffer.alloc(align(str.length)-str.length,32),binary,buffer]))
}
