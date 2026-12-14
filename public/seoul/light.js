import * as T from 'three'
import {imageMap} from './city.js'
import {sunDirection,seoulNow} from './sun.mjs'
import {mobile,lean} from './quality.mjs'
export function lighting(scene,renderer,city,heights){
 const sun=new T.DirectionalLight(0xffebd6,2.8)
 const skyLight=new T.HemisphereLight(0xdde9ff,0xb79377,1.2)
 const low=innerWidth<780
 sun.castShadow=!mobile&&!low
 const sh=sun.shadow
 const resolution=matchMedia('(pointer:coarse)').matches?1024:2048
 sh.mapSize.set(resolution,resolution)
 Object.assign(sh.camera,{near:2,far:520,left:-88,right:88,top:88,bottom:-88})
 sh.camera.updateProjectionMatrix()
 sh.bias=-.00009;sh.normalBias=.037;sh.radius=3
 scene.add(skyLight,sun,sun.target)
 const fog=scene.fog=new T.FogExp2(0xcad8e3,.0018)
 const env=imageMap(mobile?'/seoul/mobile/sky.webp':'/golf/nature/kloppenheim_06_puresky.webp')
 const sky=new T.Mesh(new T.SphereGeometry(2000,48,22),new T.ShaderMaterial({
  side:T.BackSide,depthWrite:false,
  uniforms:{pano:{value:env},light:{value:new T.Vector3()},horizon:{value:new T.Color()},day:{value:1}},
  vertexShader:`varying vec3 ray;
   void main(){ray=position;vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);gl_Position=p.xyww;}`,
  fragmentShader:`varying vec3 ray; uniform sampler2D pano; uniform vec3 light,horizon;uniform float day;
   void main(){
    vec3 d=normalize(ray);
    float zen=max(0.,d.y);
    float a=atan(d.x,d.z)-atan(light.x,light.z);
    vec3 k=texture2D(pano,vec2(.64-a/6.2831853,.201+asin(zen)*.509296)).rgb;
    float dotSun=clamp(dot(light,d),0.,1.);
    vec3 top=mix(vec3(.002,.006,.026),vec3(.095,.285,.61),day);
    vec3 h=mix(horizon,top,smoothstep(0.,.65,zen));
    vec3 col=mix(h,k,day*.57*smoothstep(.0,.19,zen));
    // Warm suspended dust close to the horizon, retaining the mapped sun.
    col=mix(col,horizon,day*.22*(1.-smoothstep(.0,.42,zen)));
    col+=vec3(1.,.7,.34)*(.23*pow(dotSun,8.)+.7*pow(dotSun,90.)+pow(dotSun,1900.)*2.+12.*smoothstep(.99996,.99999,dotSun))*day;
    gl_FragColor=vec4(col,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
   }`
 }))
 sky.renderOrder=-50;sky.frustumCulled=false;scene.add(sky)
 // SRTM is a surface model. Suppress distant low buildings to reveal the true ridgeline.
 const stride=lean?4:mobile?2:1,steps=200/stride
 const terrain=new T.PlaneGeometry(12800,12800,steps,steps).rotateX(-Math.PI/2)
 const pos=terrain.getAttribute('position'),cl=new Float32Array(pos.count*3)
 for(let i=0;i<pos.count;i++){
  const x=pos.getX(i),z=pos.getZ(i),d=Math.hypot(x,z)
  const src=(Math.floor(i/(steps+1))*201+i%(steps+1))*stride
  const ht=Math.max(0,heights[src]-43)
  const blend=T.MathUtils.smoothstep(d,560,1200)
  pos.setY(i,(ht-4)*blend-10*(1-blend))
  const rock=T.MathUtils.smoothstep(ht,220,465)
  const tint=new T.Color(0x355335).lerp(new T.Color(0x918e79),rock).multiplyScalar(.66+(Math.sin(i*345.23)+1)*.23)
  tint.toArray(cl,3*i)
 }
 terrain.setAttribute('color',new T.BufferAttribute(cl,3));terrain.computeVertexNormals()
 const mountain=mobile?null:imageMap('/golf/nature/leafy_grass.webp',60)
 const terrainMat=new T.MeshStandardMaterial({map:mountain,vertexColors:true,roughness:1,color:mobile?new T.Color(.55,.72,.48):new T.Color(6,5,6)})
 terrainMat.onBeforeCompile=shader=>{
  shader.fragmentShader=shader.fragmentShader.replace('#include <fog_fragment>',`
    float range=1.-exp(-.000000065*vFogDepth*vFogDepth);
    gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,clamp(.13+range*.83,0.,1.));`)
 }
 const ridge=new T.Mesh(terrain,terrainMat)
 scene.add(ridge)
 const dir=new T.Vector3()
 const phase=['오후','노을','밤','서울 현재','아침']
 let slot=0
 function set(mode){
  slot=(mode+phase.length)%phase.length
  const date=slot===3?seoulNow():[2026,9,20,[16.32,17.85,20,0,8.2][slot]]
  const p=sunDirection(...date),day=T.MathUtils.smoothstep(p.y,-.16,.15)
  dir.set(p.x,p.y,p.z)
  const amber=1-T.MathUtils.smoothstep(p.y,.02,.57)
  sun.color.set(0xfff1da).lerp(new T.Color(0xff9962),amber)
  sun.intensity=day*(2.55+Math.max(0,p.y)*1.6)
  skyLight.color.set(0x7797cd).lerp(new T.Color(0xd7e2ec),day)
  skyLight.groundColor.set(0x473854).lerp(new T.Color(0xc3afa3),day)
  skyLight.intensity=.61+day*.77
  fog.color.set(0x172649).lerp(new T.Color(0xd5cfc4).lerp(new T.Color(0xffc39c),amber*.83),day)
  fog.density=.00285+(1-day)*.0018
  sky.material.uniforms.light.value.copy(dir)
  sky.material.uniforms.day.value=day
  sky.material.uniforms.horizon.value.copy(fog.color)
  city.night.value=1-day
  for(const m of city.glass)m.emissiveIntensity=.009+1.05*(1-day)
  for(const m of city.foliage)m.color.setScalar(.15+.79*day)
  renderer.toneMappingExposure=.98+.19*(1-day)
  scene.environmentIntensity=.16+.34*day
  const min=Math.round(date[3]*60)
  return {label:phase[slot]+'  '+[Math.floor(min/60),min%60].map(n=>String(n).padStart(2,'0')).join(':'),...p}
 }
 function follow(x,z){
  sun.target.position.set(Math.round(x),0,Math.round(z))
  sun.position.copy(sun.target.position).addScaledVector(dir,230)
 }
 return {sun,set,follow,get mode(){return slot}}
}
