import * as T from 'three'
import {mobile,budget,resolution} from './quality.mjs'
import {viewport} from './viewport.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {statusTag} from './status-tag.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {addPlaza} from './plaza.js'
import {streetFurniture} from './street.js'
import {buildCity} from './city.js'
import {buildLevels} from './level-view.js'
import {paint} from './loading.mjs'
import {lighting} from './light.js'
import {festival} from './festival.js'
const color=id=>[0x126bbd,0xdf4025,0xf8b723,0x1ba491,0xc9cdd1,0x61457d,0x172834][id-1]
export async function init(canvas,progress){
 const renderer=new T.WebGLRenderer({canvas,antialias:!mobile,powerPreference:mobile?'low-power':'high-performance'})
 renderer.toneMapping=T.ACESFilmicToneMapping;renderer.shadowMap.enabled=!mobile;renderer.shadowMap.type=T.PCFSoftShadowMap
 // Allocate directly at the final landscape dimensions, even before
 // the room map arrives. Never allocate a full native-resolution phone frame.
 renderer.setDrawingBufferSize(viewport.width,viewport.height,resolution(viewport.width,viewport.height,devicePixelRatio,budget.level))
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(57,innerWidth/innerHeight,.12,7200)
 const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
 let completed=0
 async function fetchData(f,fmt){const r=await fetch('/seoul/'+f); if(!r.ok)throw Error(f);return r[fmt]()}
 const [plan,region,gate,sejong,yi,coupe]=await Promise.all([
  fetchData('./plan.json','json'),fetchData('./relief.bin','arrayBuffer'),...['gate','sejong','yi','coupe'].map(n=>loader.loadAsync('/seoul/'+(mobile?'mobile/':'')+n+'.glb').then(g=>g.scene))
 ].map(task=>task.then(value=>{progress?.(++completed/10);return value})))
 await paint()
 const city=buildCity(scene,plan),levels=buildLevels(scene,city)
 progress?.(.75)
 await paint()
 const plaza=addPlaza(scene)
 streetFurniture(scene).traverse(m=>{
  if(m.name==='shrub'||m.name==='tuft')city.foliage.push(m.material)
 })
 const landmarks=[],monuments=[]
 const sky=lighting(scene,renderer,city,new Int16Array(region))
 for(const [object,x,z] of [[gate,0,0],[sejong,...plan.refs['세종대왕동상']],[yi,...plan.refs['광화문광장 이순신장군 동상']]]){
  object.position.set(x,.055,z);object.rotation.y=.022
  landmarks.push([object,object===gate?850:375])
  object.traverse(o=>{
   if(!o.isMesh)return
   o.castShadow=o.receiveShadow=true
   const m=o.material
   if(!m.emissive||monuments.includes(m))return
   if(mobile)m.metalness=Math.min(.37,m.metalness)
   // Keep texture and vertex-painted details under the warm architectural wash.
   m.onBeforeCompile=shader=>{
    shader.uniforms.wash=city.night
    shader.fragmentShader='uniform float wash;\n'+shader.fragmentShader.replace('#include <emissivemap_fragment>',`
     #include <emissivemap_fragment>
     float facet=clamp(dot(normal,mat3(viewMatrix)*normalize(vec3(.35,-.35,.92))),0.,1.);
     totalEmissiveRadiance+=wash*diffuseColor.rgb*vec3(1.16,.75,.4)*(.31+facet);
    `)
   }
   monuments.push(m)
  })
  scene.add(object)
 }
 const globalTime=sky.set(0)
 const events=festival(scene,renderer,sky,city)
 let taxiRoof
 function roofSign(){
  if(!taxiRoof){
   const c=document.createElement('canvas');c.width=256;c.height=90
   const g=c.getContext('2d')
   g.fillStyle='#ffdf52';g.fillRect(0,0,256,90)
   g.fillStyle='#091b2e';g.font='900 76px sans-serif';g.textAlign='center'
   g.fillText('TAXI',128,73)
   const map=new T.CanvasTexture(c)
   map.colorSpace=T.SRGBColorSpace
   taxiRoof=new T.Mesh(new T.BoxGeometry(.69,.22,.19),new T.MeshBasicMaterial({map,toneMapped:false}))
   taxiRoof.position.set(0,1.633,.045)
  }
  return taxiRoof.clone()
 }
 const contacts=new Map()
 function contact(rx,rz){
  const opacity=rx===1.4?.52:1
  if(!contacts.has(opacity)){
   const c=document.createElement('canvas');c.width=c.height=mobile?64:128
   const g=c.getContext('2d')
   if(mobile)g.scale(.5,.5)
   const gr=g.createRadialGradient(64,64,0,64,64,64)
   gr.addColorStop(0,'#000e');gr.addColorStop(.62,'#000b');gr.addColorStop(1,'#0000')
   g.fillStyle=gr;g.fillRect(0,0,128,128)
   contacts.set(opacity,new T.MeshBasicMaterial({map:new T.CanvasTexture(c),transparent:true,depthWrite:false,opacity}))
  }
  const obj=new T.Mesh(new T.PlaneGeometry(rx,rz),contacts.get(opacity))
  obj.rotation.x=-Math.PI/2;obj.position.y=.055
  return obj
 }
 // Capture street-level reflections with geometry in the correct direction.
 const cube=!mobile&&renderer.extensions.has('EXT_color_buffer_float')&&new T.WebGLCubeRenderTarget(128,{type:T.HalfFloatType,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter})
 const capture=cube&&new T.CubeCamera(1,3900,cube)
 function reflect(x,z){
  if(!capture||budget.safe)return
  const scissor=renderer.getScissorTest(),view=renderer.getViewport(new T.Vector4())
  renderer.setScissorTest(false);renderer.shadowMap.enabled=false
  capture.position.set(x,2.5,z);capture.update(renderer,scene)
  scene.environment=cube.texture
  renderer.shadowMap.enabled=true;renderer.setScissorTest(scissor);renderer.setViewport(view)
 }
 progress?.(.9)
 await paint()
 sky.follow(34,128);reflect(37,180)
 progress?.(1)
 function makeCar(id){
  const car=coupe.clone(true),wheels=[],finish=[]
  const tag=statusTag('차량','#6ae2fc')
  const burned=new T.MeshStandardMaterial({color:0x2b2724,metalness:.36,roughness:.9})
  let broken=false
  car.traverse(o=>{
   if(o.isMesh){
    o.castShadow=true;o.receiveShadow=true
    if(mobile)o.material.metalness=Math.min(.32,o.material.metalness)
    if(o.material.name==='Paint'){
     o.material=o.material.clone()
     if(id>1)o.material.color.set(color(id))
     o.material.envMapIntensity=1.55
    }
   }
   if(o.isMesh)finish.push([o,o.material])
   if(/^Wheel(F|R)(L|R)$/.test(o.name))wheels.push([o,o.quaternion.clone()])
  })
  const shade=contact(3.65,6.95)
  car.add(shade,tag);scene.add(car)
  let roll=0,sign
  const paint=finish.filter(([,m])=>m.name==='Paint').map(([,m])=>[m,m.color.clone()])
  if(mobile)car.addEventListener('removed',()=>{
   for(const [material] of paint)material.dispose()
   shade.geometry.dispose();burned.dispose()
  })
  function update(p,dt) {
   if(p.taxi&&!sign){
    sign=roofSign();car.add(sign)
   }
   if(sign){
    sign.visible=!!p.taxi&&p.hp>0
    for(const [m,original] of paint)if(p.taxi)m.color.set(0xffa917);else m.color.copy(original)
   }
   tag.setHP(p.hp??100)
   if(broken!==(p.hp===0)){
    broken=p.hp===0
    for(const [mesh,material] of finish)mesh.material=broken?burned:material
   }
   car.position.set(p.x,broken?-.066:.057,p.z)
   car.rotation.set(broken?-.047:0,-p.a,broken?.032:0,'YXZ')
   roll+=p.speed*dt/.352
   for(const [wheel,q] of wheels)wheel.quaternion.copy(q).multiply(spin.setFromAxisAngle(axis,-roll))
  }
  const axis=new T.Vector3(1,0,0),spin=new T.Quaternion()
  return {car,tag,update}
 }
 return {scene,camera,renderer,levels,makeCar,sky,reflect,plan,plaza,globalTime,landmarks,contact,festival:events}
}
