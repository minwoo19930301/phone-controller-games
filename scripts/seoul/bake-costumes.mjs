/**
 * Offline rebuild with Node 24+ from a trusted local checkout of
 * flam-ing/animal-hood-girl-vtuber @ 722d97162d9e0deb3469cdc2257b3ce4b8d78ae8.
 * No TypeScript or VTuber application runtime is copied into public/.
 *
 * npm install --prefix .work/vrm/costumes --no-save --ignore-scripts three@0.185.1 typescript@5.9.3 meshoptimizer@0.20.0 @pixiv/three-vrm@3.5.5
 * node scripts/seoul/bake-costumes.mjs .work/vrm/upstream
 */
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { registerHooks, createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const source = pathToFileURL(resolve(process.argv[2] ?? '.work/vrm/upstream') + '/')
const deps = new URL('../../.work/vrm/costumes/package.json', import.meta.url)
const require = createRequire(deps)
const ts = require('typescript')
const { MeshoptSimplifier: simplify, MeshoptEncoder: codec } = require('meshoptimizer')
await Promise.all([simplify.ready, codec.ready])
simplify.useExperimentalFeatures = true // simplifyWithAttributes in 0.20
const output = new URL('../../public/seoul/avatars/costumes/', import.meta.url)
mkdirSync(output, { recursive: true })

// The upstream builder uses Vite's extensionless TS and JSON imports. Resolve
// only the offline builder's dependencies here, leaving the game's Three alone.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'three' || specifier.startsWith('three/') || specifier === '@pixiv/three-vrm') {
      return next(specifier, { ...context, parentURL: deps.href })
    }
    if (context.parentURL?.startsWith(source.href) && specifier.startsWith('.')) {
      if (specifier.endsWith('.json')) return next(specifier, context)
      if (!specifier.endsWith('.ts')) specifier += '.ts'
    }
    return next(specifier, context)
  },
  load(url, context, next) {
    if (!url.startsWith(source.href)) return next(url, context)
    if (url.endsWith('.json')) return next(url, { ...context, importAttributes: { type: 'json' } })
    const text = readFileSync(new URL(url), 'utf8')
    const compilerOptions = { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
    return { format: 'module', source: ts.transpileModule(text, { compilerOptions }).outputText, shortCircuit: true }
  },
})

const THREE = await import('three')
const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
const { mergeGeometries, mergeVertices } = await import('three/addons/utils/BufferGeometryUtils.js')
const { createMingo } = await import(new URL('src/model/index.ts', source))
const { AVATAR_CATALOG } = await import(new URL('src/model/animals/registry.ts', source))

// The only image operations in this pass are unused VRM textures and the
// temporary cheek FX canvas. Don't decode or export either of them.
globalThis.self = globalThis
globalThis.createImageBitmap = async () => ({ width: 1, height: 1 })
const context2D = {
  createRadialGradient: () => ({ addColorStop() {} }),
  fillRect() {},
}
globalThis.document = { createElement: () => ({ getContext: () => context2D }) }

// Keep the upstream VRM plugin, bone normalization, face measurements, hood
// sizing, animal builders and attachments intact. Only load from local files.
let humanoid
GLTFLoader.prototype.loadAsync = async function (url) {
  assert.match(url, /^\.\/models\/[a-z]+\.vrm$/)
  const file = readFileSync(new URL('public/' + url, source))
  const gltf = await this.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.length), '')
  const { meta } = gltf.parser.json.extensions.VRM
  assert.equal(meta.licenseName, 'CC0')
  assert.equal(meta.violentUssageName, 'Allow')
  const vrm = gltf.userData.vrm
  assert.equal(vrm.meta.metaVersion, '0')
  humanoid = vrm.humanoid
  return gltf
}

function piece(mesh, worldToBone) {
  const { geometry, material } = mesh
  const color = material.uniforms?.uBase?.value ?? material.color
  assert(color?.isColor, 'Unexpected costume shader')
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', geometry.attributes.position.clone())
  g.setAttribute('normal', geometry.attributes.normal.clone())
  const n = g.attributes.position.count
  const colors = new THREE.Uint16BufferAttribute(new Uint16Array(4 * n), 4, true)
  for (let i = 0; i < n; i++) colors.setXYZW(i, color.r, color.g, color.b, 1)
  g.setAttribute('color', colors)
  g.setIndex(geometry.index?.clone() ?? Array.from({ length: n }, (_, i) => i))
  const matrix = worldToBone.clone().multiply(mesh.matrixWorld)
  if (matrix.determinant() < 0) {
    const a = g.index.array
    for (let i = 0; i < a.length; i += 3) [a[i], a[i + 1]] = [a[i + 1], a[i]]
  }
  return g.applyMatrix4(matrix)
}

// The VTuber pack offsets its straight tail chains to the side, so they
// clear the body in a frontal camera. A free camera can see the gap. Use
// the source segments' measured lengths, radii and palette on a continuous
// centreline starting inside the pelvis. Coordinates are fractions of the
// chain length in hip space (+Z back), then rescaled to preserve arc length.
const tailProfiles = {
  monkey: {
    path: [[.14, -.01, .23], [.42, .08, .42], [.51, .31, .5], [.4, .44, .39],
      [.29, .38, .29], [.32, .27, .34], [.4, .32, .41]],
    width: [1, .9, .86, .81, .78, .76, .72],
  },
  fox: {
    path: [[.09, -.025, .26], [.33, .02, .5], [.51, .19, .63], [.53, .47, .72], [.47, .59, .83]],
    width: [.7, 1, 1.7, 2.25, 2.3, 1.78, .95, .12],
  },
  cat: {
    path: [[.05, -.02, .21], [.19, .04, .38], [.28, .21, .46], [.32, .46, .42],
      [.29, .6, .51], [.23, .62, .61]],
    width: [1.05, 1, 1, 1, .9, .86, .8],
  },
  dog: {
    path: [[.14, .015, .25], [.4, .15, .44], [.44, .36, .42], [.29, .43, .24], [.2, .31, .18]],
    width: [.8, .92, 1.18, 1.55, 1.4, 1.12, .68],
  },
  tiger: {
    path: [[.08, -.045, .26], [.27, -.16, .44], [.41, -.21, .59],
      [.48, -.15, .76], [.45, .01, .85], [.37, .09, .8]],
    width: [1.2, 1.1, 1.07, 1.05, 1, 1, .9],
  },
}

function fitTail(root, slug) {
  const pieces = []
  root.getObjectByName('strand').traverseVisible(m => {
    if (m.isMesh && m.material.uniforms?.uBase) pieces.push(m)
  })
  assert.equal(pieces.length, 7)
  const boxes = pieces.map(m => {
    m.geometry.computeBoundingBox()
    return m.geometry.boundingBox
  })
  const length = boxes.reduce((s, b) => s + b.max.y - b.min.y, 0)
  const radius = boxes[0].max.x
  const { path, width } = tailProfiles[slug]
  const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(), ...path.map(p => new THREE.Vector3(...p))])
  const scale = length / curve.getLength()
  for (const point of curve.points) point.multiplyScalar(scale).add(new THREE.Vector3(0, 0, .042))
  curve.updateArcLengths()

  const steps = 56, sides = 12
  const g = new THREE.TubeGeometry(curve, steps, 1, sides, false)
  const { position, normal } = g.attributes
  const point = new THREE.Vector3()
  for (let i = 0; i <= steps; i++) {
    const u = i / steps, k = u * (width.length - 1), a = Math.min(width.length - 2, Math.floor(k))
    const cap = Math.max(0, (u - .94) / .06)
    const r = radius * THREE.MathUtils.lerp(width[a], width[a + 1], k - a) * Math.sqrt(Math.max(0, 1 - cap * cap))
    const center = curve.getPointAt(u)
    for (let j = 0; j <= sides; j++) {
      const v = i * (sides + 1) + j
      point.fromBufferAttribute(normal, v).multiplyScalar(r).add(center)
      position.setXYZ(v, point.x, point.y, point.z)
    }
  }
  g.deleteAttribute('uv')
  const smooth = mergeVertices(g, 1e-6)
  smooth.computeVertexNormals()
  // Color per face before indexing again to retain crisp tip and ring edges.
  const painted = smooth.toNonIndexed()
  const colors = new THREE.Uint16BufferAttribute(new Uint16Array(4 * painted.attributes.position.count), 4, true)
  for (let i = 0; i < steps; i++) {
    const stripe = slug === 'tiger' && i >= 15 && i % 11 < 3
    const part = stripe || (slug === 'fox' && i >= .75 * steps) ? pieces.at(-1) : pieces[Math.floor(7 * i / steps)]
    const color = part.material.uniforms.uBase.value
    for (let j = 0; j < 6 * sides; j++) colors.setXYZW(i * 6 * sides + j, color.r, color.g, color.b, 1)
  }
  painted.setAttribute('color', colors)
  return mergeVertices(painted, 1e-6)
}

function costume(slug) {
  const meshes = new Map()
  const bones = Object.entries(humanoid.normalizedHumanBones)
  const joints = new Set(bones.map(([, bone]) => bone.node))
  for (const [name, { node }] of bones) {
    // Undo the world-space VRM0 half-turn and place each part in raw bind
    // space. The game can then add the mesh directly to its named joint.
    const inverse = humanoid.getRawBoneNode(name).matrixWorld.clone().invert()
    const parts = []
    for (const child of node.children) {
      if (joints.has(child) || child.name === 'fx') continue
      if (name === 'hips' && child.name === 'tail') {
        parts.push(fitTail(child, slug))
        continue
      }
      child.traverseVisible(mesh => {
        // Discard inverted duplicate outline hulls for the in-game material.
        if (!mesh.isMesh || mesh.material.uniforms?.uW) return
        const g = piece(mesh, inverse)
        if (child.name === 'hoodStrings') {
          // In upper-chest space the collar is 6–8 cm behind the hanging
          // string. Bend only the upper portion back into the neckline.
          const { position: p, normal: n } = g.attributes
          for (let i = 0; i < p.count; i++) {
            const t = THREE.MathUtils.clamp((p.getY(i) + .006) / .108, 0, 1)
            p.setZ(i, p.getZ(i) + .085 * t * t)
            n.setY(i, n.getY(i) - n.getZ(i) * .17 * t / .108)
          }
          g.normalizeNormals()
        }
        parts.push(g)
      })
    }
    if (!parts.length) continue
    const geometry = mergeVertices(mergeGeometries(parts), 1e-6)
    assert(geometry.attributes.position.array.every(Number.isFinite))
    assert(geometry.attributes.normal.array.every(Number.isFinite))

    // Keep color boundaries and the face opening. Weight the source normals
    // while targeting an absolute geometric error of 0.6 mm on the bind pose.
    const { position, normal } = geometry.attributes
    const scale = simplify.getScale(position.array, 3)
    const indices = Uint32Array.from(geometry.index.array)
    const [triangles, error] = simplify.simplifyWithAttributes(
      indices, position.array, 3, normal.array, 3, [0.007, 0.007, 0.007],
      3 * Math.round(indices.length / 15), 0.0006 / scale, ['LockBorder'],
    )
    assert(error * scale < 0.000601, 'Costume reduction exceeded 0.6 mm tolerance')
    meshes.set(name, { attributes: geometry.attributes, triangles })
  }
  assert(meshes.has('head'), 'Missing hood')
  return meshes
}

// The avatar GLBs and these rigid accessories share the viewer's meshopt
// decoder. Leave positions and normals as floats for ordinary Three materials.
function encode(meshes) {
  const ext = 'EXT_meshopt_compression'
  const doc = {
    asset: { version: '2.0', generator: 'Seoul / VRM0 costumes' },
    scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], bufferViews: [], accessors: [],
    extensionsUsed: [ext], extensionsRequired: [ext],
    materials: [{ doubleSided: true, pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.93 } }],
  }
  let total = 0, decoded = 0
  const blobs = []
  const pad = n => (4 - n % 4) % 4
  function accessor(array, size, options = {}) {
    const count = array.length / size
    const byteStride = size * array.BYTES_PER_ELEMENT
    const mode = size === 1 ? 'TRIANGLES' : 'ATTRIBUTES'
    const bytes = codec.encodeGltfBuffer(new Uint8Array(array.buffer), count, byteStride, mode)
    const meta = { buffer: 0, byteOffset: total, byteLength: bytes.length, byteStride, count, mode }
    blobs.push(bytes, Buffer.alloc(pad(bytes.length)))
    total += bytes.length + pad(bytes.length)
    const view = { buffer: 1, byteOffset: decoded, byteLength: array.byteLength, extensions: { [ext]: meta } }
    decoded += array.byteLength + pad(array.byteLength)
    const bufferView = doc.bufferViews.push(view) - 1
    const type = size === 1 ? 'SCALAR' : 'VEC' + size
    const componentType = array instanceof Float32Array ? 5126 : 5123
    return doc.accessors.push({ bufferView, type, count, componentType, ...options }) - 1
  }
  for (const [name, { attributes, triangles }] of meshes) {
    // reorderMesh mutates the indices. Use the same compact vertex order
    // across all attributes and trim every unused vertex after simplification.
    const [remap, count] = codec.reorderMesh(triangles, true, true)
    assert(count > 0 && count < 65536)
    const positions = new Float32Array(3 * count)
    const normals = new Float32Array(3 * count)
    const colors = new Uint16Array(4 * count)
    const min = [Infinity, Infinity, Infinity], max = min.map(n => -n)
    remap.forEach((to, from) => {
      if (to >= count) return
      for (let c = 0; c < 3; c++) {
        // A 1/32768 m grid bounds the rounding error to 16 microns per axis.
        const p = Math.round(attributes.position.array[from * 3 + c] * 32768) / 32768
        positions[to * 3 + c] = p
        min[c] = Math.min(min[c], p)
        max[c] = Math.max(max[c], p)
        normals[to * 3 + c] = Math.round(attributes.normal.array[from * 3 + c] * 4096) / 4096
      }
      colors.set(attributes.color.array.subarray(4 * from, 4 * from + 4), to * 4)
    })
    const primitive = {
      indices: accessor(Uint16Array.from(triangles), 1), material: 0,
      attributes: {
        POSITION: accessor(positions, 3, { min, max }),
        NORMAL: accessor(normals, 3),
        COLOR_0: accessor(colors, 4, { normalized: true }),
      },
    }
    const mesh = doc.meshes.push({ primitives: [primitive] }) - 1
    doc.scenes[0].nodes.push(doc.nodes.push({ name, mesh }) - 1)
  }
  doc.buffers = [{ byteLength: total }, { byteLength: decoded, extensions: { [ext]: { fallback: true } } }]
  const json = Buffer.from(JSON.stringify(doc)), size = json.length + pad(json.length)
  const words = (...values) => Buffer.from(new Uint32Array(values).buffer)
  return Buffer.concat([
    words(0x46546c67, 2, 28 + size + total, size, 0x4e4f534a), json, Buffer.alloc(pad(json.length), 32),
    words(total, 0x004e4942), ...blobs,
  ])
}

for (const { slug } of AVATAR_CATALOG) {
  const avatar = createMingo(slug)
  await avatar.ready
  avatar.root.updateMatrixWorld(true)
  const meshes = costume(slug)
  const glb = encode(meshes)
  writeFileSync(new URL(slug + '.glb', output), glb)
  console.log(slug, glb.byteLength, [...meshes].map(([name, m]) => name + '=' + m.triangles.length / 3).join(' '))
}
