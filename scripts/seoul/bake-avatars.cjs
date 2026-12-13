// node scripts/seoul/bake-avatars.cjs <animal-hood-girl-vtuber checkout> <directory containing node_modules/meshoptimizer@0.20>
// Requires cwebp. Keep the author's actual VRM0 character, bind pose and textures.
// Only pack geometry drawn by the game. No tracking data or VTuber application.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const {execFileSync} = require('node:child_process')
const {createHash} = require('node:crypto')
const [source, tools = '.'] = process.argv.slice(2)
const {MeshoptEncoder: codec} = require(require.resolve('meshoptimizer', {paths:[path.resolve(tools)]}))
const destination = path.resolve(__dirname, '../../public/seoul/avatars')
const catalog = JSON.parse(fs.readFileSync(path.join(source, 'shared/avatar-catalog.json')))
const ext = 'EXT_meshopt_compression', webp = 'EXT_texture_webp', unlit = 'KHR_materials_unlit'
const expressions = ['Blink', 'Angry', 'Fun', 'A']
const pad = n => (4 - (n % 4)) % 4
const uints = (...n) => Buffer.from(new Uint32Array(n).buffer)
const linear = v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4
const textureCache = new Map()
function bake(avatar) {
  const raw = fs.readFileSync(path.join(source, 'public', avatar.modelUrl))
  const end = 20 + raw.readUInt32LE(12)
  const g = JSON.parse(raw.subarray(20,end)), vrm = g.extensions.VRM
  assert.equal(vrm.meta.licenseName,'CC0')
  assert.equal(vrm.meta.violentUssageName,'Allow')
  const bytes = i => {
    const v = g.bufferViews[i], at = end + 8 + (v.byteOffset || 0)
    return raw.subarray(at, at + v.byteLength)
  }
  const array = (i,type) => {
    const a = g.accessors[i], data = bytes(a.bufferView)
    assert(!a.sparse && !a.byteOffset && !g.bufferViews[a.bufferView].byteStride)
    return new type(data.buffer, data.byteOffset, data.byteLength / type.BYTES_PER_ELEMENT)
  }
  const {nodes, skins, scenes, scene} = g
  const info = {slug:avatar.slug, title:avatar.label, license:vrm.meta.licenseName,
    sha256:createHash('sha256').update(raw).digest('hex'), relaxed:avatar.expressionBias?.relaxed || 0,
    sharpen:Math.min(.2, avatar.eyeSharpen + (avatar.expressionBias?.angry || 0))}
  const out = {asset:{version:'2.0', generator:'Seoul / VRM0 packer', extras:info},
    nodes, skins, scenes, scene, meshes:[], materials:[], images:[], textures:[],
    extensionsUsed:[ext,webp,unlit], extensionsRequired:[ext,webp], bufferViews:[], accessors:[]}
  for (const {bone,node} of vrm.humanoid.humanBones) nodes[node].extras = {humanoid:bone}
  const chunks = []
  let total = 0, fallback = 0
  function put(data) {
    const range = {buffer:0, byteOffset:total, byteLength:data.byteLength}
    chunks.push(data, Buffer.alloc(pad(data.byteLength)))
    total += data.byteLength + pad(data.byteLength)
    return range
  }
  function accessor(values, type, componentType, dim, bounds=false) {
    const count = values.length / dim, byteStride = dim * values.BYTES_PER_ELEMENT
    const data = new Uint8Array(values.buffer, values.byteOffset, values.byteLength)
    const mode = type === 'SCALAR' ? 'TRIANGLES' : 'ATTRIBUTES'
    const encoded = codec.encodeGltfBuffer(data, count, byteStride, mode)
    const view = {buffer:1, byteOffset:fallback, byteLength:data.byteLength,
      extensions:{[ext]:{...put(encoded),byteStride,count,mode}}}
    fallback += data.byteLength + pad(data.byteLength)
    const record = {bufferView:out.bufferViews.push(view)-1,type,count,componentType}
    if (bounds) {
      record.min = [Infinity, Infinity, Infinity]; record.max = record.min.map(v => -v)
      values.forEach((x,i) => {
        record.min[i%3] = Math.min(x,record.min[i%3])
        record.max[i%3] = Math.max(x,record.max[i%3])
      })
    }
    return out.accessors.push(record)-1
  }
  for (const skin of skins) {
    skin.inverseBindMatrices = accessor(array(skin.inverseBindMatrices,Float32Array),'MAT4',5126,16)
  }
  const materials = new Map()
  function material(i) {
    if (materials.has(i)) return materials.get(i)
    const m = g.materials[i], props = vrm.materialProperties[i]
    const image = g.images[g.textures[props.textureProperties._MainTex].source]
    const original = bytes(image.bufferView)
    const size = /Face_00_SKIN|Tops/.test(m.name) ? 768 : /Body|HAIR|Iris|Eyeline|Brow|Eyelash/.test(m.name) ? 512 : 256
    const key = createHash('sha256').update(original).digest('hex') + size
    if (!textureCache.has(key)) {
      const factor = Math.min(1,size / Math.max(original.readUInt32BE(16),original.readUInt32BE(20)))
      const dims = [16,20].map(i => Math.round(original.readUInt32BE(i)*factor))
      textureCache.set(key,execFileSync('cwebp',['-quiet','-q','91','-resize',...dims,'-o','-','--','-'].map(String),{input:original}))
    }
    const bufferView = out.bufferViews.push(put(textureCache.get(key)))-1
    const source = out.images.push({bufferView,mimeType:'image/webp'})-1
    const index = out.textures.push({extensions:{[webp]:{source}}})-1
    // VRM0 _Color contains the custom hair dyes. Legacy PBR factors still
    // describe the donor, which would render the same dark hair for every girl.
    const rgb = props.vectorProperties._Color.slice(0,3).map(linear)
    const pbrMetallicRoughness = {baseColorTexture:{index},baseColorFactor:[...rgb,1]}
    const mat = {name:m.name, doubleSided:m.doubleSided,alphaMode:m.alphaMode,
      pbrMetallicRoughness,extensions:{[unlit]:{}}}
    if (m.alphaMode==='MASK') mat.alphaCutoff = props.floatProperties._Cutoff || .5
    materials.set(i, out.materials.push(mat)-1)
    return materials.get(i)
  }
  for (const [id,mesh] of g.meshes.entries()) {
    const primitives = [], groups = new Map()
    for (const p of mesh.primitives) {
      if (avatar.hiddenMaterials.some(h => g.materials[p.material].name.toLowerCase().includes(h.toLowerCase()))) continue
      const key = p.material + '/' + JSON.stringify(p.attributes)
      if (!groups.has(key)) groups.set(key, {p, indices:[]})
      const a = g.accessors[p.indices]
      groups.get(key).indices.push(...array(p.indices,a.componentType===5125?Uint32Array:Uint16Array))
    }
    for (const {p, indices} of groups.values()) {
      // Remap each draw to only its used vertices, including the same subset
      // of every expression and joint weight array.
      const remap = new Map(), compact = Uint16Array.from(indices, old => {
        if (!remap.has(old)) remap.set(old, remap.size)
        return remap.get(old)
      })
      assert(remap.size < 65536)
      function attribute(i,position) {
        const {type,componentType} = g.accessors[i], dim = Number(type.at(-1))
        const src = array(i, componentType === 5126 ? Float32Array : Uint16Array)
        const dst = new src.constructor(remap.size * dim)
        for (const [from,to] of remap) for (let j=0;j<dim;j++) dst[to*dim+j] = src[from*dim+j]
        return accessor(dst,type,componentType,dim,position)
      }
      const part = {indices:accessor(compact,'SCALAR',5123,1),material:material(p.material),attributes:{}}
      for (const [name,i] of Object.entries(p.attributes)) part.attributes[name] = attribute(i,name==='POSITION')
      if (id === 0) part.targets = expressions.map(name => {
        const {index} = vrm.blendShapeMaster.blendShapeGroups.find(b => b.name===name).binds[0]
        return {POSITION:attribute(p.targets[index].POSITION,true)}
      })
      primitives.push(part)
    }
    out.meshes.push({name:mesh.name,primitives,...(id===0?{extras:{targetNames:expressions}}:{})})
  }
  out.buffers = [{byteLength:total},{byteLength:fallback,extensions:{[ext]:{fallback:true}}}]
  const json = Buffer.from(JSON.stringify(out)), length = json.length + pad(json.length)
  const glb = Buffer.concat([uints(0x46546c67,2,28+length+total,length,0x4e4f534a),json,
    Buffer.alloc(pad(json.length),32),uints(total,0x004e4942),...chunks])
  fs.writeFileSync(path.join(destination, avatar.slug + '.glb'),glb)
  console.log(avatar.slug,glb.length)
}
async function run() {
  await codec.ready
  fs.mkdirSync(destination,{recursive:true})
  catalog.forEach(bake)
  fs.writeFileSync(path.join(destination,'catalog.js'),
    '// Generated by scripts/seoul/bake-avatars.cjs\nexport const avatars = '+
    JSON.stringify(catalog.map(({slug,label}) => ({slug,label})),null,2)+'\n')
}
run().catch(e => {console.error(e);process.exitCode=1})
