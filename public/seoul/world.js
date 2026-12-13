import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {addPlaza} from './plaza.js'
import {streetFurniture} from './street.js'
import {buildCity} from './city.js'
import {lighting} from './light.js'
import {makeHuman} from '/common/human.js'
const color=id=>[0x126bbd,0xdf4025,0xf8b723,0x1ba491][id-1]
export async function init(canvas,progress){
 const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'})
 renderer.toneMapping=T.ACESFilmicToneMapping;renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap
 renderer.setPixelRatio(Math.min(1.65,devicePixelRatio,Math.sqrt(2660000/innerWidth/innerHeight)))
 renderer.setSize(innerWidth,innerHeight,false)
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(57,innerWidth/innerHeight,.12,7200)
 const manager=new T.LoadingManager(),loader=new GLTFLoader(manager)
 manager.onProgress=(_,n,total)=>progress?.(n/total*.74)
 async function fetchData(f,fmt){const r=await fetch(f); if(!r.ok)throw Error(f);return r[fmt]()}
 const [plan,region,gate,sejong,yi,coupe]=await Promise.all([
  fetchData('./plan.json','json'),fetchData('./relief.bin','arrayBuffer'),...['gate','sejong','yi','coupe'].map(n=>loader.loadAsync('./'+n+'.glb').then(g=>g.scene))
 ])
 const city=buildCity(scene,plan)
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
 // Ground ring is local to the player's viewport.
 const ring=new T.Mesh(new T.RingGeometry(.93,1,80),new T.MeshBasicMaterial({color:0xffad28,transparent:true,opacity:.85,side:T.DoubleSide,depthWrite:false}))
 ring.rotation.x=-Math.PI/2;ring.visible=false;scene.add(ring)
 function beacon(goal,t){
  ring.visible=!!goal
  if(!goal)return
  ring.position.set(goal.x,.21,goal.z)
  ring.scale.setScalar((goal.r||3)*(.96+.04*Math.sin(3*t)))
  ring.material.color.set(goal.r?0xffb426:0x5ed2ff)
 }
 function contact(rx,rz){
  const c=document.createElement('canvas');c.width=c.height=128
  const g=c.getContext('2d'),gr=g.createRadialGradient(64,64,0,64,64,64)
  gr.addColorStop(0,'#000e'); gr.addColorStop(.62,'#000b');gr.addColorStop(1,'#0000')
  g.fillStyle=gr;g.fillRect(0,0,128,128)
  const obj=new T.Mesh(new T.PlaneGeometry(rx,rz),new T.MeshBasicMaterial({map:new T.CanvasTexture(c),transparent:true,depthWrite:false}))
  obj.rotation.x=-Math.PI/2;obj.position.y=.055
  return obj
 }
 // Capture street-level reflections with geometry in the correct direction.
 const cube=new T.WebGLCubeRenderTarget(128,{type:T.HalfFloatType,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter})
 const capture=new T.CubeCamera(1,3900,cube)
 function reflect(x,z){
  const scissor=renderer.getScissorTest(),view=renderer.getViewport(new T.Vector4())
  renderer.setScissorTest(false);renderer.shadowMap.enabled=false
  capture.position.set(x,2.5,z);capture.update(renderer,scene)
  scene.environment=cube.texture
  renderer.shadowMap.enabled=true;renderer.setScissorTest(scissor);renderer.setViewport(view)
 }
 sky.follow(34,128);reflect(37,180)
 progress?.(.94)
 function makeDriver(id){
  const car=coupe.clone(true),wheels=[],glazing=[]
  car.traverse(o=>{
   if(o.isMesh){
    o.castShadow=true;o.receiveShadow=true
    if(o.material.name==='Glass')glazing.push(o)
    if(o.material.name==='Paint'){
     o.material=o.material.clone()
     if(id>1)o.material.color.set(color(id))
     o.material.envMapIntensity=1.55
    }
   }
   if(/^Wheel(F|R)(L|R)$/.test(o.name))wheels.push([o,o.quaternion.clone()])
  })
  const shade=contact(3.65,6.95)
  car.add(shade);scene.add(car)
  const dash=document.createElement('canvas')
  dash.width=960;dash.height=152
  const g=dash.getContext('2d'),map=new T.CanvasTexture(dash)
  map.colorSpace=T.SRGBColorSpace
  const display=new T.Mesh(new T.PlaneGeometry(.817,.135),new T.MeshBasicMaterial({map,toneMapped:false}))
  display.position.set(-.205,.753,-.487);car.add(display)
  let readout=''
  function instruments(p){
   const km=Math.round(Math.abs(p.speed)*3.6),gear=p.speed<-.1?'R':p.speed<.1?'P':'D'+(1+Math.floor(km/25))
   const dir=['N','NE','E','SE','S','SW','W','NW'][((Math.round(p.a*4/Math.PI)%8)+8)%8]
   const line=p.goal?.name||'세종대로'
   const next=km+gear+dir+line
   if(next===readout)return
   readout=next
   g.fillStyle='#051320';g.fillRect(0,0,960,152)
   g.fillStyle='#446379';g.fillRect(0,0,960,3);g.fillRect(0,147,960,3)
   g.fillStyle='#80cff1';g.font='700 32px sans-serif'
   g.fillText('DRIVE',30,52);g.fillText(dir,854,50)
   g.fillStyle='#eefbff';g.font='800 56px sans-serif';g.fillText(gear,30,120)
   g.font='800 86px Race,sans-serif';g.fillText(km,350,103)
   for(let k=0;k<28;k++){
    g.fillStyle=k<4+km%25?(k>22?'#ff673b':'#42caff'):'#203343'
    g.fillRect(160+k*13,119,10,11)
   }
   g.fillStyle='#a7c1d4';g.font='700 24px sans-serif'
   g.fillText('km/h',485,96);g.fillText('SEOUL',622,53)
   g.font='700 34px "Pretendard Variable", sans-serif';g.fillStyle='#fdd592'
   g.fillText(line,622,109,289)
   map.needsUpdate=true
  }
  const figure=makeHuman({tier:'mid',seed:59+id,outfit:{top:{type:'hoodie',color:['#c44729','#2d6395','#efe1b2','#2a8756'][id-1]},bottom:{type:'trousers',color:'#182436'},shoes:'sneakers',accent:'#f9c853'},pose:'idle'})
  figure.root.traverse(o=>{if(o.isMesh)o.castShadow=true})
  scene.add(figure.root)
  function update(p,dt){
   if(p.view===1&&p.car)instruments(p)
   car.position.set(p.vehicle.x,.061,p.vehicle.z)
   car.rotation.y=-p.vehicle.a
   for(const [w,q] of wheels){
    w.quaternion.copy(q)
    if(w.name.startsWith('WheelF'))w.rotateY(-p.steer*.5)
    w.rotateX(-p.rotation)
   }
   figure.root.visible=!p.car
   if(!p.car){
    figure.root.position.set(p.x,.065,p.z);figure.root.rotation.y=Math.PI-p.face
    const motion=p.walk>.25?p.walk>3.5?'run':'walk':'idle'
    if(motion!==figure.motion)figure.pose(motion,0)
    figure.update(dt)
   }
  }
  function remove(){
   scene.remove(car,figure.root);figure.dispose()
   for(const v of [display,shade]){v.material.map.dispose();v.geometry.dispose();v.material.dispose()}
   car.traverse(o=>{if(o.material?.name==='Paint')o.material.dispose()})
  }
  return {car,figure,update,remove,glazing}
 }
 return {scene,camera,renderer,makeDriver,sky,reflect,plan,plaza,globalTime,landmarks,beacon}
}
