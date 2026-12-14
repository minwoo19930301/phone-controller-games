// Animal Hood Girl VTuber VRM0 cast and its bone-fitted animal costumes.
// Source, authors and reproducible conversion instructions in SOURCES.md.
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {makeHuman} from '/common/human.js'
import {createRetarget} from './retarget.js'
import {SPEED} from './arena.mjs'
import {avatars} from './avatars/catalog.js'
import {SKILLS} from './powers.mjs'
import {mobile,lean,limitedDevice} from './quality.mjs'

export const hoodNames=avatars.map(a=>a.label)

// Preserve the baked face colours. A soft two-tone key and a narrow dark
// silhouette keep the costume legible against both sky and paving.
function toon(shader){
 shader.vertexShader='varying vec3 vHoodNormal;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
  #ifdef USE_SKINNING
   vHoodNormal = normalize(transformedNormal);
  #else
   vHoodNormal = normalize(normalMatrix * normal);
  #endif
  #include <begin_vertex>`)
 shader.fragmentShader='varying vec3 vHoodNormal;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
  vec3 N = normalize(vHoodNormal) * (gl_FrontFacing ? 1. : -1.);
  float light = dot(N, vec3(-.35,.55,.76));
  float lit = .67 * smoothstep(.04,.20,light) + .33 * smoothstep(-.4,1.,light);
  outgoingLight *= mix(vec3(.61,.55,.69),vec3(1.07,1.035,1.015),lit);
  outgoingLight *= 1. - .60 * (1. - smoothstep(.0,.23,abs(N.z)));
  #include <opaque_fragment>`)
}
function prepare(mesh,costume=false){
 const old=mesh.material
 const mat=costume?new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}):old
 if(costume){old.dispose();mesh.material=mat}
 mat.toneMapped=false
 if(!costume)mat.color.multiplyScalar(/_SKIN|CLOTH/.test(mat.name)?.77:.91)
 // Pull the hidden waist in under the pleats. The original body and
 // skirt have different thigh weights and overlap on long steps.
 if(/Body_00_SKIN/.test(mat.name)){
  const v=mesh.geometry.attributes.position
  for(let i=0;i<v.count;i++){
   const y=v.getY(i)
   const scale=1-.14*T.MathUtils.smoothstep(y,.8,.87)*(1-T.MathUtils.smoothstep(y,.95,1.04))
   if(scale<1)v.setXYZ(i,v.getX(i)*scale,y,v.getZ(i)*scale)
  }
 }
 if(mat.transparent){
  mat.depthWrite=false
  mat.alphaTest=.045
  mat.forceSinglePass=true
 }
 if(!/Eye|Brow/.test(mat.name))mat.onBeforeCompile=toon
 mesh.castShadow=!mat.transparent
 // All baked body parts use the same model-space origin at the soles.
 // Bound the full stride, including outstretched arms. Otherwise Three
 // freezes the bounds at the first pose or draws every offscreen player.
 if(mesh.isSkinnedMesh)mesh.boundingSphere=new T.Sphere(new T.Vector3(0,.94,0),1.34)
}

// The source hoodie uses an inverted outline. Reuse the merged head
// geometry for one extra pass, including its ears and muzzle.
const ink=new T.MeshBasicMaterial({color:0x241631,side:T.BackSide,toneMapped:false})
ink.onBeforeCompile=shader=>{
 shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>',
  'vec3 transformed = position + normal * .0038;')
}

async function loadAvatar(loader,{slug}){
 const base='/seoul/avatars/'
 const [body,costume]=await Promise.all([
  loader.loadAsync(base+slug+'.glb'),loader.loadAsync(base+'costumes/'+slug+'.glb')
 ])
 const model=body.scene,bones={},faces=[]
 model.traverse(obj=>{
  if(obj.userData.humanoid)bones[obj.userData.humanoid]=obj
  if(!obj.isMesh)return
  prepare(obj)
  if(obj.morphTargetInfluences)faces.push(obj.morphTargetInfluences)
 })
 for(const mesh of [...costume.scene.children]){
  prepare(mesh,true)
  bones[mesh.name].add(mesh)
  if(mesh.name==='head')mesh.add(new T.Mesh(mesh.geometry,ink))
 }
 const tail=bones.hips.children.find(obj=>obj.isMesh&&obj.name==='hips')
 const {relaxed,sharpen}=body.asset.extras
 return {model,bones,faces,tail,relaxed,sharpen,rest:bones.hips.position.clone()}
}

// The full cast holds 138 MiB of decoded WebP pixels before GPU mipmaps.
// Decode directly to phone size, preserving each UV atlas's aspect ratio.
// Some WebViews reject ImageBitmap options. Retry the same embedded blob
// via an image element before GLTFLoader silently drops that material's map.
function boundedTextures(parser){
 const limit=mobile?(lean?192:256):384,bitmaps=parser.textureLoader
 const fallback=new T.ImageLoader(parser.options.manager)
 if(mobile&&bitmaps.isImageBitmapLoader){
  bitmaps.setOptions({premultiplyAlpha:'none',resizeWidth:limit,resizeQuality:'high'})
 }
 parser.textureLoader={
  load(url,done,progress,fail){
   function accept(image){
    if(image.width>limit){
     // Safari versions without bitmap resizing use the same size cap.
     const canvas=document.createElement('canvas')
     canvas.width=limit;canvas.height=Math.round(limit*image.height/image.width)
     const ctx=canvas.getContext('2d')
     if(ctx){
      ctx.drawImage(image,0,0,limit,canvas.height)
      image.close?.()
      image=canvas
     }
    }
    const texture=new T.Texture(image)
    texture.needsUpdate=true
    done(texture)
   }
   const retry=()=>fallback.load(url,accept,progress,fail)
   if(bitmaps.isImageBitmapLoader)bitmaps.load(url,accept,progress,retry)
   else retry()
  }
 }
 return {name:'SeoulPhoneTextures'}
}

// The owner and its echoes share GPU buffers. Drop only the owner's assets,
// after its last echo has been retired; never dispose the global ink pass.
function discard(avatar){
 avatar.detach?.()
 const owned=new Set()
 avatar.model.traverse(m=>{
  if(!m.isMesh||m.material===ink||m.userData.restHead!==undefined)return
  owned.add(m.geometry);owned.add(m.material)
  if(m.material.map)owned.add(m.material.map)
  if(m.skeleton)owned.add(m.skeleton)
 })
 for(const resource of owned){
  resource.dispose()
  if(resource.isTexture)resource.image?.close?.()
 }
}

// Store the latest demand, not every tap. Loading the carousel in sequence
// would otherwise leave a phone finishing all 14 decodes after the user stops.
function phoneCast(loader){
 const cast=[],pending=new Set(),retry=new Map(),recent=new Set()
 cast.proxies=new Map()
 let wanted=[]
 function remember(i){
  recent.delete(i);recent.add(i)
 }
 function trim(){
  const budget=Math.max(wanted.length,lean?3:5)
  for(const i of recent){
   if(recent.size<=budget)break
   if(wanted.includes(i))continue
   discard(cast[i]);delete cast[i];recent.delete(i)
  }
 }
 function withNeighbors(indices){
  const n=avatars.length
  const primary=[...new Set(indices)].filter(i=>avatars[i])
  if(!primary.length)return []
  const c=primary[0]
  const out=[...primary]
  for(const nb of [(c+1)%n,(c-1+n)%n])if(!out.includes(nb))out.push(nb)
  return out
 }
 async function read(i){
  pending.add(i)
  try{
   const actor=await loadAvatar(loader,avatars[i])
   if(wanted.includes(i)){
    cast[i]=actor;remember(i)
   }else discard(actor)
  }catch{
   // A failed remote skin must not drop the whole match. Keep the small
   // animated stand-in and retry while this character is still in range.
   retry.set(i,performance.now()+3500)
  }finally{
   pending.delete(i);trim()
   const next=wanted.find(j=>!cast[j]&&!pending.has(j)&&!(retry.get(j)>performance.now()))
   if(next!=null&&pending.size<(lean?1:2))read(next)
  }
 }
 // Start at most one new decode per displayed frame. Decoding each GLB
 // already expands up to 17 separate images in parallel.
 cast.request=(indices,retain)=>{
  // A pending carousel swap owns two slots, regardless of how many taps
  // arrived. Never evict its visible mesh to make room for a neighbour.
  wanted=retain!=null&&cast[retain]&&!cast[indices[0]]
   ?[indices[0],retain]:withNeighbors(indices)
  for(const i of wanted)if(cast[i])remember(i)
  trim()
  if(pending.size>=(lean?1:2))return
  const next=wanted.find(i=>!cast[i]&&!pending.has(i)&&!(retry.get(i)>performance.now()))
  if(next!=null)read(next)
 }
 cast.first=async i=>{
  const primary=avatars[i]?i:0
  wanted=withNeighbors([primary])
  await read(primary)
 }
 return cast
}

// Desktop keeps one copy of each skin resident for
// simultaneous broadcast views. Phones only wait for their private choice.
export async function loadHoods(onAvatar,initialAvatar){
 const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
 if(mobile){
  loader.register(boundedTextures)
  const cast=phoneCast(loader)
  await cast.first(initialAvatar?.()??0)
  onAvatar?.()
  return cast
 }
 if(limitedDevice(navigator.deviceMemory,navigator.hardwareConcurrency))loader.register(boundedTextures)
 const cast=[]
 let cursor=0
 async function load(){
  while(cursor<avatars.length){
   const n=cursor++
   cast[n]=await loadAvatar(loader,avatars[n])
   onAvatar?.()
  }
 }
 await Promise.all(Array.from({length:3},load))
 return cast
}

// A close opponent must remain visible and animated even if the GLB is
// still in flight. Build this little hood directly on the existing solver
// bones, with no image downloads or duplicate skeleton. All actors share
// its geometry and palette. It is detached when the actual skin arrives.
let bead
const pastels=new Map()
function waitingHood(h,index){
 bead??=new T.SphereGeometry(1,9,6)
 const color=SKILLS[index]?.color||'#c4a3ff'
 function add(parent,c,x,y,z,w,r,d){
  if(!pastels.has(c))pastels.set(c,new T.MeshBasicMaterial({color:c}))
  const mesh=new T.Mesh(bead,pastels.get(c))
  mesh.castShadow=true
  mesh.position.set(x,y,z);mesh.scale.set(w,r,d);parent.add(mesh)
  return mesh
 }
 const b=h.bones,navy=0x302744
 add(b.head,color,0,.06,-.018,.214,.203,.193)
 add(b.head,0xffebdf,0,.037,.085,.156,.134,.113)
 add(b.spine,color,0,.067,0,.18,.29,.132)
 add(b.hips,navy,0,.018,0,.205,.157,.156)
 for(const [sd,s] of [['L',1],['R',-1]]){
  add(b.head,navy,.058*s,.046,.192,.015,.026,.012)
  add(b.head,color,.135*s,.219,-.012,.066,.068,.052)
  add(b['foot'+sd],color,0,-.025,.048,.068,.055,.126)
  for(const [from,to,rad] of [['arm','fore',.077],['fore','hand',.062],['thigh','shin',.083],['shin','foot',.066]]){
   const span=b[to+sd].position
   const limb=add(b[from+sd],from==='arm'?color:navy,span.x/2,span.y/2,span.z/2,rad,span.length()*.62,rad)
   limb.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),span.clone().normalize())
  }
 }
}

// Far below one screen pixel, overlapping transparent face layers shimmer
// as the phone moves. Hide the fine makeup and the duplicate hood outline
// together. Keep the actual face, irises, outfit and full hair silhouette.
function detailPasses(model){
 const fine=[]
 model.traverse(m=>{
  if(m.isMesh&&(m.material===ink||/EyeHighlight|EyeExtra|FaceEyeline|FaceEyelash|FaceBrow|AccessoryNeck/.test(m.material.name)))fine.push(m)
 })
 return fine
}

export function makeHoodGirl(slot,cast){
 const h=makeHuman({tier:'mid',seed:59+slot,pose:'idle',shadowBlob:false,rigOnly:true,
  build:{age:'adult',height:1.705,bodyType:'average'}})
 h.skin.removeFromParent()
 let active,move,waiting,time=slot*1.43
 let fine,small
 h.detail=pixels=>{
  if(!active)return
  // Separate entry/exit thresholds prevent toggling near the boundary.
  const near=pixels>(small?49:40)
  if(small===!near)return
  small=!near
  fine??=detailPasses(active.model)
  for(const mesh of fine)mesh.visible=near
 }
 function detach(){
  if(active){
   h.root.remove(active.model)
   active.detach=null;active=move=fine=null;small=undefined
  }
  if(waiting!=null){
   if(cast.proxies?.get(waiting)===h.skin)cast.proxies.delete(waiting)
   h.skin.removeFromParent()
   h.skin.traverse(o=>{if(o.isBone)for(const m of [...o.children])if(m.geometry===bead)o.remove(m)})
   waiting=null
  }
 }
 h.visibleHood=()=>active?.model||h.skin
 h.detachHood=detach
 h.animateHood=(dt,p)=>{
  const index=p.avatar??(slot-1),next=cast[index]
  if(!next){
   if(waiting!==index){
    detach();waiting=index;waitingHood(h,index);h.root.add(h.skin)
    cast.proxies?.set(index,h.skin)
    h.root.name=hoodNames[index]+' '+slot
   }
   return
  }
  if(next!==active||next.model.parent!==h.root){
   detach();next.detach?.()
   active=next;active.detach=detach
   h.root.name=hoodNames[index]+' '+slot
   h.root.add(active.model)
   active.bones.hips.position.copy(active.rest)
   move=createRetarget(h,active.model,active.bones)
  }
  move(dt,p)
  time+=dt
  const blink=Math.max(0,1-Math.abs(time%(3.4+slot*.17)-.093)/.093)
  const exertion=Math.min(1,(p.speed||0)/SPEED.run)
  if(active.tail){
   active.tail.rotation.y=(.077+.05*exertion)*Math.sin(time*2.6)+.045*exertion*Math.sin(time*10)
   active.tail.rotation.x=.032*Math.sin(time*4.8)
  }
  for(const weights of active.faces){
   // Order defined by bake-avatars.cjs. Relax the eye contours during a blink.
   weights[0]=blink
   weights[1]=(active.sharpen+exertion*.11)*(1-blink)
   weights[2]=(active.relaxed+(p.gear?0:.1))*(1-blink)
   weights[3]=exertion*(.084+.038*Math.sin(time*5))
  }
 }
 return h
}
