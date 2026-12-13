// Four original enchanted sporting relics. All coordinates are local to the
// character's right fist. The positive Z axis points towards the arena.
import * as T from 'three'

const vec=(x=0,y=0,z=0)=>new T.Vector3(x,y,z)
const X=vec(1),Y=vec(0,1),Z=vec(0,0,1),PI=Math.PI,TAU=2*PI
const {cos,sin}=Math
const data={
 spark:{title:'Phoenix',color:0xff6135,tip:[0,.11,.51],core:[0,.118,.322]},
 prism:{title:'Moon gate',color:0xea79ff,tip:[0,.132,.56],core:[0,.146,.377],pair:true},
 pulse:{title:'Orrery',color:0x21eeff,tip:[0,.165,.684],core:[0,.165,.415],pair:true},
 frost:{title:'Snow blossom',color:0x799dff,tip:[0,.30,.49],core:[0,.29,.35]}
}
const body=(hex,metal=.65,rough=.31,glow=0)=>[new T.Color(hex),metal,rough,glow]
const shine=(hex,n=1.3)=>body(hex,.19,.255,n)
const gold=body(0xf0ac48,.75,.29),brass=body(0x9b5620,.64,.42)
const ink=body(0x121a2b,.53,.4),weave=body(0x2d2c41,.08,.83)
const silver=body(0xc4d7ee,.76,.23),pearl=body(0xf6f0e0,.34,.23)
const bright=shine(0xfff6d2,2.5)
const point=p=>p.isVector3?p:vec(...p)
const pools=new Map()

// A single mesh can mix lacquer, metal, leather, etched light and faceted
// crystals. One material per instance controls the animation of all details.
function enamel(){
 const m=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide})
 const level=m.userData.level={value:0}
 m.onBeforeCompile=s=>{
  s.uniforms.spell=level
  s.vertexShader='attribute vec3 finish; varying vec3 glaze;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n glaze=finish;')
  s.fragmentShader='varying vec3 glaze; uniform float spell;\n'+s.fragmentShader
   .replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\n roughnessFactor=glaze.y;')
   .replace('#include <metalnessmap_fragment>','#include <metalnessmap_fragment>\n metalnessFactor=glaze.x;')
   .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n totalEmissiveRadiance+=diffuseColor.rgb*glaze.z*(1.+spell);')
 }
 return m
}

class Batch{
 constructor(pivot){
  this.pivot=point(pivot)
  this.position=[];this.normal=[];this.color=[];this.finish=[]
 }
 vertex(p,n,m){
  const t=this.pivot
  this.position.push(p.x-t.x,p.y-t.y,p.z-t.z)
  this.normal.push(n.x,n.y,n.z)
  this.color.push(m[0].r,m[0].g,m[0].b);this.finish.push(m[1],m[2],m[3])
 }
 tri(a,b,c,m){
  const n=vec().subVectors(b,a).cross(vec().subVectors(c,a)).normalize()
  this.vertex(a,n,m);this.vertex(b,n,m);this.vertex(c,n,m)
 }
 quad(a,b,c,d,m){this.tri(a,b,c,m);this.tri(a,c,d,m)}
 add(geo,center,m,rot){
  if(rot)geo.applyQuaternion(rot)
  const p=geo.attributes.position,n=geo.attributes.normal
  center=point(center)
  for(let i=0;i<(geo.index?.count||p.count);i++){
   const j=geo.index?geo.index.getX(i):i
   this.vertex(vec().fromBufferAttribute(p,j).add(center),vec().fromBufferAttribute(n,j),m)
  }
  geo.dispose()
 }
 bead(p,s,m,n=0){
  const [x,y,z]=Array.isArray(s)?s:[s,s,s]
  this.add(new T.IcosahedronGeometry(1,n).scale(x,y,z),p,m)
 }
 // A crystal with a stepped collar and long crown.
 gem(p,axis,r,h,m,tip=m,n=6){
  const mid=point(p),u=point(axis).clone().normalize()
  const v=vec().crossVectors(u,Math.abs(u.y)>.92?Z:Y).normalize()
  const w=vec().crossVectors(u,v).normalize()
  const a=mid.clone().addScaledVector(u,-h*.42),b=mid.clone().addScaledVector(u,h*.58)
  const ring=(i,k)=>mid.clone().addScaledVector(u,h*(k?-.13:.04))
   .addScaledVector(v,r*cos(i*TAU/n)*(k?.87:1)).addScaledVector(w,r*sin(i*TAU/n)*(k?.87:1))
  for(let i=0;i<n;i++){
   const c=ring(i,1),d=ring(i+1,1),e=ring(i,0),f=ring(i+1,0)
   this.tri(a,d,c,m);this.quad(c,d,f,e,i%2?tip:m);this.tri(e,f,b,i%3===0?tip:m)
  }
 }
 ring(center,axis,r,width,m,segments=24,section=5,arc=TAU,roll=0){
  const rotation=new T.Quaternion().setFromUnitVectors(Z,point(axis).clone().normalize())
  this.add(new T.TorusGeometry(r,width,section,segments,arc).rotateZ(roll),center,m,rotation)
 }
 link(a,b,r,m,sides=7,top=r){
  a=point(a);b=point(b)
  const diff=vec().subVectors(b,a),rot=new T.Quaternion().setFromUnitVectors(Y,diff.clone().normalize())
  this.add(new T.CylinderGeometry(top,r,diff.length(),sides),a.clone().lerp(b,.5),m,rot)
 }
 line(path,r,m,n=5){
  for(let i=1;i<path.length;i++)this.link(path[i-1],path[i],r,m,n)
 }
 // Swept enamel ribbon. The broad faces, bevels and rim use separate finishes.
 leaf(path,axis,thick,m,rim,edge=ink){
  const pts=path.map(p=>vec(p[0],p[1],p[2])),normal=point(axis).clone().normalize()
  let last
  const bevel=[[.75,1],[-.75,1],[-1,.52],[-1,-.52],[-.75,-1],[.75,-1],[1,-.52],[1,.52]]
  const skins=[m,rim,edge,rim,m,rim,edge,rim]
  for(let i=0;i<path.length;i++){
   const p=pts[i],w=path[i][3]
   const across=vec().subVectors(pts[Math.min(i+1,pts.length-1)],pts[Math.max(0,i-1)]).cross(normal).normalize()
   const section=bevel.map(([s,h])=>p.clone().addScaledVector(across,s*w).addScaledVector(normal,h*Math.min(thick,w*.83)))
   for(let k=0;k<8;k++){
    const j=(k+1)%8
    if(last)this.quad(last[k],last[j],section[j],section[k],skins[k])
    if(i===0)this.tri(p,section[j],section[k],edge)
    if(i===path.length-1)this.tri(p,section[k],section[j],rim)
   }
   last=section
  }
 }
 build(){
  const geo=new T.BufferGeometry()
  for(const name of ['position','normal','color','finish'])geo.setAttribute(name,new T.Float32BufferAttribute(this[name],3))
  geo.computeBoundingSphere()
  return geo
 }
}

function handle(m,trim,light,paired){
 m.link([0,-.105,0],[0,.098,0],.029,weave,9,.032)
 for(let i=0;i<6;i++){
  const y=-.081+.031*i
  m.ring([0,y,0],Y,.030,.0026,ink,9,4)
 }
 for(const s of [-1,1]){
  const y=s*.103
  m.link([0,y-.01,0],[0,y+.01,0],.039,trim,9)
  m.ring([0,y,0],Y,.04,.0035,light,10,4)
 }
 if(paired){
  m.link([0,-.015,.163],[0,-.015,.301],.032,weave,9,.033)
  for(const z of [.17,.185,.295])m.ring([0,-.015,z],Z,.034,.005,trim,12,4)
  m.link([0,.097,.13],[0,-.015,.152],.032,ink,7)
  m.link([0,-.015,.307],[0,.12,.34],.036,ink,7)
 }
}

function phoenix(part){
 const m=part('cuff'),red=body(0xdb2c13,.48,.22),copper=body(0xe35a20,.61,.24)
 const flame=shine(0xff4910,1.56),ember=shine(0xff9d18,1.24)
 handle(m,gold,flame,false)
 m.link([0,.037,-.153],[0,.037,-.076],.111,brass,10,.086)
 for(const [z,r,c] of [[-.15,.106,gold],[-.129,.101,red],[-.116,.096,ember],[-.084,.09,ink]])m.ring([0,.037,z],Z,r,.009,c,12)
 // Set the sun seal into the back of the cuff, visible from the chase camera.
 m.link([0,.037,-.154],[0,.037,-.169],.091,ink,12,.083)
 m.ring([0,.037,-.168],Z,.083,.006,copper,12,4)
 m.ring([0,.037,-.174],Z,.045,.005,ember,12,4)
 m.gem([0,.037,-.181],[0,0,-1],.035,.062,red,flame)
 for(let j=0;j<8;j++){
  const a=j*PI/4
  m.gem([.063*cos(a),.037+.063*sin(a),-.17],[cos(a),sin(a),0],.009,.029,gold,copper,4)
 }
 m.leaf([[0,.101,-.173,.043],[0,.148,-.083,.086],[0,.146,.072,.103],[0,.127,.242,.066],[0,.114,.344,.033]],Y,.046,red,gold,copper)
 m.leaf([[0,.16,-.142,.002],[0,.21,-.075,.029],[0,.210,.029,.047],[0,.19,.133,.031],[0,.141,.274,.002]],Y,.016,ink,brass)
 m.gem([0,.246,-.015],[0,.8,-1],.033,.131,flame,bright)
 m.line([[0,.211,-.07],[0,.228,.016],[0,.207,.12],[0,.161,.235]],.008,ember)
 m.ring([0,.121,.236],Z,.083,.017,gold,14,6)
 m.ring([0,.121,.263],Z,.075,.01,flame,14)
 for(const s of [-1,1]){
  const wing=part('wing'+s,[s*.051,.107,.215])
  for(let j=0;j<3;j++){
   const reach=.129+j*.065
   const h=.115+j*.036
   const path=[[s*.048,h-.018,.251,.023],[s*reach*.81,h,.12,.043],[s*reach,h+.027,.005-j*.025,.035],[s*(reach+.007),h+.063,-.164-j*.025,.002]]
   wing.leaf(path,Y,.024,j===1?copper:red,gold,ink)
   wing.line([[s*reach*.72,h+.022,.127],[s*reach,h+.054,.005-j*.025],[s*(reach+.008),h+.072,-.102-j*.025]],.006,j===1?bright:ember)
  }
  wing.gem([s*.101,.097,.172],[s*.2,0,.8],.036,.173,red,gold)
  wing.bead([s*.102,.153,.181],.024,bright)
 }
 const spirit=part('spirit',data.spark.core)
 spirit.bead(data.spark.core,[.071,.071,.114],ember,1)
 for(let j=-1;j<=1;j++)spirit.gem([j*.044,.122,.374],[j*.28,j===0?.12:-.13,1],.033,j===0?.214:.149,flame,bright)
}

function moon(part){
 const m=part('crescent'),lacquer=body(0x54328c,.57,.22),violet=shine(0xb543ff,1.9),rose=shine(0xff99ea)
 handle(m,gold,violet,true)
 m.leaf([[0,.103,-.168,.005],[0,.124,-.054,.045],[0,.095,.135,.064],[0,.087,.309,.083],[0,.101,.461,.012]],Y,.043,lacquer,gold,ink)
 m.gem([0,.164,-.063],[0,.28,-1],.031,.104,gold,rose)
 m.line([[0,.165,-.065],[0,.143,.125],[0,.136,.305]],.009,rose)
 for(const s of [-1,1]){
  const wing=part('arc'+s,[s*.064,.104,.347])
  const arc=[[.017,.35,.059],[.125,.386,.068],[.259,.371,.047],[.416,.292,.043],[.512,.196,.031],[.568,.072,.003]]
  const path=(dy,dz,scale)=>arc.map(([w,d,r],i)=>[s*w,.109+dy+.027*sin(i*.9),d+dz,r*scale])
  wing.leaf(path(0,0,1),Y,.028,pearl,gold,lacquer)
  wing.leaf(path(.031,-.007,.47),Y,.009,lacquer,violet,brass)
  wing.line(path(.047,-.005,1).slice(0,-1),.0065,rose)
  wing.line(path(0,-.07,1).slice(1,-1),.005,violet)
  wing.gem([s*.35,.102,.232],[s*.91,-.025,-.82],.025,.285,violet,rose)
  wing.bead([s*.123,.172,.385],.035,gold)
  wing.gem([s*.128,.198,.389],[s*.27,.7,.63],.032,.082,violet,bright)
  m.leaf([[s*.021,.151,.11,.011],[s*.067,.166,.194,.034],[s*.122,.189,.247,.001]],Y,.012,pearl,gold)
 }
 const core=part('spirit',data.prism.core)
 core.gem([0,.175,.383],Y,.084,.312,lacquer,violet,7)
 core.gem([0,.174,.308],Y,.025,.16,violet,rose,4)
 core.ring([0,.163,.38],Z,.144,.007,gold,23,5,PI*1.43,-.675)
 core.gem([0,.155,.482],Z,.031,.178,rose,bright)
 for(const s of [-1,1])core.gem([s*.093,.169,.375],Y,.02,.104,violet,bright)
}

function orrery(part){
 const m=part('orbit'),c=data.pulse.core
 const teal=body(0x048789,.55,.23),blue=body(0x123558,.57,.26)
 const neon=shine(0x07ccff,1.86),mint=shine(0x67ffe3)
 handle(m,silver,neon,true)
 m.leaf([[0,.107,-.174,.018],[0,.115,-.13,.075],[0,.116,.054,.085],[0,.090,.215,.082],[0,.049,.362,.042]],Y,.048,blue,silver,ink)
 m.leaf([[0,.133,-.146,.03],[0,.18,-.086,.055],[0,.179,.024,.054],[0,.126,.214,.025]],Y,.016,teal,neon)
 for(let i=0;i<3;i++){
  const z=-.069+.038*i,w=.034-.007*i
  m.line([[-w,.197,z],[0,.197,z+.016],[w,.197,z]],.004,i===0?mint:silver)
 }
 m.gem([0,.17,-.127],[0,.3,-1],.041,.073,neon,bright)
 for(const s of [-1,1]){
  m.leaf([[s*.051,.12,.01,.039],[s*.13,.107,.11,.044],[s*.192,.122,.247,.03],[s*.235,.163,.412,.011]],Y,.028,teal,silver,blue)
  m.line([[s*.084,.127,.035],[s*.132,.139,.115],[s*.192,.154,.25],[s*.224,.164,.388]],.009,mint)
  m.bead([s*.231,.168,.406],.033,silver)
  m.bead([s*.236,.186,.407],.024,neon)
 }
 const clock=part('wheel',c)
 clock.ring(c,Y,.201,.019,silver,32,6)
 clock.ring(c,Y,.217,.006,neon,32)
 for(let i=0;i<12;i++){
  const a=TAU*i/12
  clock.bead([.201*cos(a),.165,.415+.201*sin(a)],i%3===0?.038:.024,i%3===0?blue:teal)
  if(i%3===0)clock.bead([.201*cos(a),.194,.415+.201*sin(a)],.018,mint)
 }
 const orbit=part('satellite',c)
 orbit.ring(c,X,.153,.012,teal,23)
 orbit.ring(c,X,.14,.006,mint,23)
 for(const s of [-1,1]){
  orbit.bead([0,.165+s*.156,.415],.037,gold)
  orbit.bead([0,.165+s*.182,.415],.022,neon)
 }
 const sun=part('spirit',c)
 sun.bead(c,.112,shine(0x009cff,1.14),1)
 for(let i=0;i<6;i++){
  const a=TAU*i/6
  sun.gem([.112*cos(a),.165+sin(a)*.112,.415],[-sin(a),cos(a),0],.025,.114,blue,mint)
 }
 sun.ring(c,Z,.115,.006,bright,27)
 sun.ring(c,Y,.104,.012,blue,21)
}

function snow(part){
 const m=part('stem'),c=data.frost.core
 const navy=body(0x243eb0,.43,.28),ice=body(0x65baff,.27,.12,.48)
 const blue=shine(0x305cff,1.57),white=shine(0xa2efff,1.78)
 handle(m,silver,blue,false)
 m.gem([0,-.15,-.023],[0,-1,-.44],.036,.126,ice,white)
 m.line([[0,.1,0],[0,.15,.129],[0,.132,.25],[0,.118,.333]],.034,navy,9)
 m.gem([0,.157,.021],[0,-.23,-1],.034,.133,navy,blue)
 m.leaf([[0,.112,-.085,.003],[0,.156,.029,.048],[0,.184,.156,.043],[0,.131,.286,.019]],Y,.012,silver,white,navy)
 for(const s of [-1,1]){
  m.leaf([[s*.02,.105,.054,.014],[s*.062,.103,.181,.024],[s*.097,.158,.276,.029],[s*.14,.213,.326,.01]],Y,.018,pearl,gold)
  m.gem([s*.075,.169,.195],[s*.5,.6,-1],.028,.154,ice,blue)
 }
 const rim=part('wheel',c)
 rim.ring(c,Z,.208,.019,navy,36,6)
 rim.ring(c,Z,.226,.007,silver,36)
 rim.ring(c,Z,.188,.006,white,36)
 for(let j=0;j<12;j++){
  const a=j*PI/6,dx=sin(a),dy=cos(a),pos=d=>[d*dx,.29+d*dy,.35]
  if(j%2===0){
   rim.gem(pos(.238),[dx,dy,0],.051,j===0?.232:.145,ice,white)
   rim.bead(pos(.195),.035,silver)
   rim.gem([dx*.22,.29+dy*.22,.312],[0,0,-1],.029,.076,navy,blue)
   rim.gem(pos(.129),[-dx,-dy,0],.012,.145,blue,white)
  }else rim.gem(pos(.205),[dy,-dx,0],.02,.128,navy,gold)
 }
 const bloom=part('spirit',c)
 bloom.gem(c,Y,.072,.252,ice,blue)
 bloom.ring(c,Y,.094,.006,silver,15)
 for(const s of [-1,1])bloom.gem([s*.09,.29,.35],Y,.023,.113,blue,white)
}

const art={spark:phoenix,prism:moon,pulse:orrery,frost:snow}
function prepare(type,fixed=false){
 const key=type+Number(fixed)
 if(pools.has(key))return pools.get(key)
 const parts=new Map()
 function part(name,pivot=[0,0,0]){
  if(fixed){name='miniature';pivot=[0,0,0]}
  if(!parts.has(name))parts.set(name,new Batch(pivot))
  return parts.get(name)
 }
 art[type](part)
 const meshes=[]
 for(const [id,b] of parts)meshes.push({id,pivot:b.pivot,geo:b.build()})
 pools.set(key,meshes)
 return meshes
}
let soft
function shimmer(color){
 if(!soft){
  const size=48,raw=new Uint8Array(size*size*4)
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
   const d=Math.hypot(x+.5-size/2,y+.5-size/2)*2/size
   raw.set([255,255,255,Math.floor(255*Math.max(0,1-d)**2.4)],(size*y+x)*4)
  }
  soft=new T.DataTexture(raw,size,size)
  soft.magFilter=T.LinearFilter;soft.minFilter=T.LinearFilter;soft.needsUpdate=true
 }
 return new T.Sprite(new T.SpriteMaterial({map:soft,transparent:true,color,depthWrite:false,toneMapped:false,blending:T.AdditiveBlending}))
}
export async function loadRelics(){
 for(const kind of Object.keys(art)){
  prepare(kind)
  prepare(kind,true)
 }
}

export function makeRelic(type,{static:fixed=false}={}){
 if(!Object.hasOwn(data,type))throw new TypeError('Unknown arcade relic')
 const spec=data[type],root=new T.Group(),mat=enamel(),pieces={}
 root.name=spec.title
 for(const {id,pivot,geo} of prepare(type,fixed)){
  const mesh=pieces[id]=new T.Mesh(geo,mat)
  mesh.name=id;mesh.position.copy(pivot);mesh.receiveShadow=true
  root.add(mesh)
 }
 const halo=fixed?null:shimmer(spec.color)
 if(halo){halo.position.set(...spec.core);root.add(halo)}
 const tip=vec(...spec.tip)
 const offhand=spec.pair?vec(0,-.015,.245):null
 const {spirit,wheel,satellite}=pieces
 function update(elapsed,burst=0){
  if(fixed)return
  const t=elapsed,f=Math.max(0,Math.min(1,burst)),drift=sin(t*3.52)
  const spring=f*sin(f*PI)
  mat.userData.level.value=.1*drift+f*1.7
  halo.material.opacity=.46+.06*drift+.47*f
  halo.scale.setScalar((type==='spark'?.57:.71)+.22*f)
  spirit.scale.setScalar(1+.039*drift+.255*f)
  spirit.position.y=spec.core[1]+.012*drift
  spirit.position.z=spec.core[2]+.073*spring
  tip.z=spec.tip[2]+.073*spring
  if(type==='spark'){
   spirit.rotation.z=t*2.3
   for(const s of [-1,1]){
    const wing=pieces['wing'+s]
    wing.rotation.z=s*(.042+.05*drift+.39*f)
    wing.rotation.y=-s*(.045+.19*f)
   }
  }else if(type==='prism'){
   spirit.rotation.y=.39*sin(t*1.9)
   for(const s of [-1,1])pieces['arc'+s].rotation.y=s*(.023*drift+.21*f-.18*spring)
  }else if(type==='pulse'){
   spirit.rotation.set(.4,t*1.9,t*.72)
   satellite.rotation.set(t*1.61,t*1.1,.36)
   wheel.rotation.set(.41,t*.82,.46*sin(t*.66))
   wheel.scale.setScalar(1+.16*spring)
  }else{
   spirit.rotation.y=t*1.46
   wheel.rotation.z=t*.32+spring*.75
   wheel.scale.setScalar(1+.14*spring)
  }
 }
 update(0,0)
 function dispose(){
  root.removeFromParent()
  mat.dispose()
  halo?.material.dispose()
 }
 return {root,tip,offhand,update,dispose}
}
