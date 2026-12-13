// Animal Hood Girl VTuber VRM0 cast and its bone-fitted animal costumes.
// Source, authors and reproducible conversion instructions in SOURCES.md.
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {makeHuman} from '/common/human.js'
import {createRetarget} from './retarget.js'
import {SPEED} from './arena.mjs'
import {avatars} from './avatars/catalog.js'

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
function phoneTextures(parser){
 const limit=256,bitmaps=parser.textureLoader
 const fallback=new T.ImageLoader(parser.options.manager)
 if(bitmaps.isImageBitmapLoader){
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

// Seats are unique on the server. Keep a single instance per character per
// scene, including across rematches and AI swaps. Bound parallel decodes.
export async function loadHoods(onAvatar){
 const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
 const mobile=matchMedia('(pointer:coarse)').matches
 if(mobile)loader.register(phoneTextures)
 const cast=[]
 let cursor=0
 async function load(){
  while(cursor<avatars.length){
   const n=cursor++
   cast[n]=await loadAvatar(loader,avatars[n])
   onAvatar?.()
  }
 }
 await Promise.all(Array.from({length:mobile?2:3},load))
 return cast
}

export function makeHoodGirl(slot,cast){
 const h=makeHuman({tier:'mid',seed:59+slot,pose:'idle',shadowBlob:false,
  build:{age:'adult',height:1.705,bodyType:'average'}})
 // Only use the game's motion/IK solver. Never display its placeholder mesh.
 h.skin.visible=false
 let active,move,time=slot*1.43
 h.animateHood=(dt,p)=>{
  const index=p.avatar??(slot-1),next=cast[index]
  if(next!==active||next.model.parent!==h.root){
   if(active)h.root.remove(active.model)
   active=next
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
