import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {clamp,wrap,vehicleSpec} from './drive.mjs'
import {floorY} from './levels.mjs'
import {statusTag} from './status-tag.js'
import {mobile} from './quality.mjs'

const {PI,sin,cos}=Math
const tire=0x161a21,seat=0x30343a,steel=0x89949c,alloy=0xd5dde3,black=0x121922,glass=0x183542
const amber=0xff9618,red=0xec2f19,white=0xeaffff
const metal=new T.MeshStandardMaterial({vertexColors:true,metalness:.48,roughness:.42})
const lamps=new T.MeshBasicMaterial({vertexColors:true,toneMapped:false})
const scorched=new T.MeshStandardMaterial({color:0x282421,roughness:.86,metalness:.35})

// Bake colour into the vertices, so all panels, fittings and guard rails
// share one draw call and each animated wheel gets just one more.
function batch(){
 const parts=[]
 function add(color,shape,x,y,z,rx=0,ry=0,rz=0){
  if(!mobile&&shape.index)shape=shape.toNonIndexed()
  const c=new T.Color(color),n=shape.getAttribute('position').count
  if(mobile){
   // Paint and lights don't sample UVs. Preserve shared vertices on curved
   // parts and add sequential indices only where the source has none.
   shape.deleteAttribute('uv')
   if(!shape.index){
    const ids=new Uint16Array(n)
    for(let i=0;i<n;i++)ids[i]=i
    shape.setIndex(new T.BufferAttribute(ids,1))
   }
  }
  const rgb=mobile?new T.BufferAttribute(new Uint16Array(n*3),3,true):new T.BufferAttribute(new Float32Array(n*3),3)
  for(let i=0;i<n;i++)rgb.setXYZ(i,c.r,c.g,c.b)
  shape.setAttribute('color',rgb)
  parts.push(shape.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x,y,z))
 }
 function box(color,w,h,d,x,y,z,r=0,rx=0,ry=0,rz=0){
  add(color,r?new RoundedBoxGeometry(w,h,d,1,r):new T.BoxGeometry(w,h,d),x,y,z,rx,ry,rz)
 }
 function rod(color,r,a,b){
  const start=new T.Vector3(...a),dir=new T.Vector3(...b).sub(start)
  const mid=start.addScaledVector(dir,.5)
  const geo=new T.CylinderGeometry(r,r,dir.length(),9)
  geo.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),dir.normalize()))
  add(color,geo,mid.x,mid.y,mid.z)
 }
 function mesh(mat=metal){
  const result=new T.Mesh(mergeGeometries(parts),mat)
  if(mobile){
   const g=result.geometry
   const src=g.attributes.normal.array,normals=new Int16Array(src.length)
   for(let i=0;i<src.length;i++)normals[i]=Math.round(src[i]*32767)
   g.setAttribute('normal',new T.BufferAttribute(normals,3,true))
  }
  result.castShadow=result.receiveShadow=mat===metal
  return result
 }
 return {add,box,rod,mesh}
}
function wheel(r,w,rough){
 const {add,box,mesh}=batch(),rim=r*.66
 add(tire,new T.CylinderGeometry(r,r,w,24),0,0,0,0,0,PI/2)
 add(black,new T.CylinderGeometry(rim,rim,w+.012,24),0,0,0,0,0,PI/2)
 add(steel,new T.CylinderGeometry(.078,.078,w+.05,10),0,0,0,0,0,PI/2)
 for(const s of [-1,1]){
  add(tire,new T.TorusGeometry(r*.846,.14*r,6,26),s*(w/2-.014),0,0,0,PI/2)
  add(alloy,new T.TorusGeometry(rim,.013,5,24),s*w/2,0,0,0,PI/2)
 }
 for(let i=0;i<6;i++){
  const a=i*PI/3
  box(steel,w+.024,.045,rim*.87,0,.49*rim*sin(a),.49*rim*cos(a),0,-a)
 }
 if(rough)for(let i=0;i<19;i++){
  const a=i*2*PI/19
  box(0x222326,w+.036,.086,.043,0,r*sin(a),r*cos(a),0,-a)
 }
 return mesh()
}
function bike(b,l,paint){
 b.rod(steel,.056,[0,.34,.74],[0,.35,-.28])
 b.rod(black,.086,[0,.67,.78],[0,.49,-.37])
 b.box(seat,.37,.16,.93,0,.763,.28,.066,.081)
 b.box(paint,.37,.14,.59,0,.72,.553,.052,.19)
 b.add(paint,new T.SphereGeometry(1,15,10).scale(.216,.208,.324),0,.8,-.218)
 b.box(steel,.326,.35,.42,0,.47,-.09,.06)
 for(let i=0;i<5;i++)b.box(black,.338,.018,.33,0,.366+i*.052,-.086)
 b.box(black,.22,.13,.14,0,.76,.862,.026)
 l.box(red,.194,.051,.046,0,.78,.931)
 b.box(paint,.244,.23,.2,0,.966,-.58,.046,.24)
 l.add(white,new T.CylinderGeometry(.101,.1,.035,18),0,.97,-.689,PI/2)
 b.box(glass,.272,.233,.068,0,1.134,-.567,.038,-.34)
 for(const s of [-1,1]){
  b.rod(steel,.029,[s*.104,.335,-.72],[s*.104,1.041,-.431])
  b.rod(black,.04,[s*.104,.34,-.72],[s*.104,.65,-.59])
  b.rod(steel,.029,[s*.124,.331,.72],[s*.124,.694,.36])
  b.rod(black,.031,[s*.12,.468,-.01],[s*.285,.347,.138])
  b.rod(steel,.022,[0,1.01,-.45],[s*.356,1.108,-.342])
  b.rod(black,.03,[s*.235,1.077,-.361],[s*.375,1.119,-.334])
  b.rod(steel,.012,[s*.269,1.1,-.362],[s*.341,1.265,-.4])
  b.box(glass,.143,.09,.05,s*.361,1.27,-.401,.024)
  l.box(amber,.051,.04,.061,s*.161,.87,-.619)
 }
 b.rod(steel,.058,[.192,.337,-.04],[.206,.54,.81])
 b.rod(black,.041,[.206,.54,.81],[.206,.553,.847])
}
function buggy(b,l,paint){
 b.box(black,1.43,.226,3.21,0,.418,0,.074)
 b.box(paint,1.39,.435,.947,0,.674,-.995,.12,.123)
 b.box(black,.909,.064,.55,0,.913,-1.039,.023,.123)
 b.box(black,.946,.42,.117,0,.814,1.463,.066)
 for(let i=-3;i<=3;i++)b.box(steel,.823,.019,.049,0,.806+i*.046,1.517)
 for(const s of [-1,1])b.rod(steel,.058,[s*.506,.53,1.399],[s*.517,.506,1.732])
 b.box(paint,1.43,.58,.82,0,.795,1.07,.12)
 b.box(black,1.266,.244,.067,0,.76,-1.477)
 b.box(tire,.55,.184,.66,0,.59,.14,.075)
 b.box(seat,.56,.783,.2,0,.901,.474,.077,.17)
 b.box(seat,.325,.255,.186,0,1.35,.5,.065)
 b.add(black,new T.TorusGeometry(.167,.026,7,18),0,.956,-.32,-.31)
 b.rod(steel,.036,[0,.64,-.59],[0,.956,-.32])
 b.box(paint,1.397,.08,1.25,0,1.776,.165,.033)
 for(const s of [-1,1]){
  const x=.64*s
  b.rod(tire,.055,[x,.622,-.86],[x,1.749,-.414])
  b.rod(tire,.055,[x,1.749,-.414],[x,1.749,.711])
  b.rod(tire,.055,[x,.531,1.283],[x,1.749,.711])
  b.rod(tire,.045,[x,.62,.471],[x,1.749,.711])
  b.rod(paint,.058,[x,.532,-.83],[x,.83,.906])
  b.rod(paint,.045,[x,.869,-.584],[x,.519,.771])
  b.rod(steel,.043,[x,.49,-1.579],[x,.597,-1.279])
  b.rod(black,.039,[x,1.018,1.093],[-x,1.708,.7])
  b.box(steel,.33,.189,.136,x*.74,.773,-1.42,.025)
  l.box(white,.27,.119,.055,x*.74,.775,-1.497)
  l.box(red,.215,.137,.05,x*.84,.806,1.484)
  for(const z of [-1.04,1.04]){
   b.rod(steel,.037,[s*.855,.422,z],[s*.57,.917,z-.061])
   b.rod(paint,.059,[s*.807,.506,z],[s*.661,.788,z-.039])
   b.box(black,.446,.069,.958,.821*s,.969,z,.027)
  }
 }
 for(let i=-3;i<=3;i++)l.box(white,.137,.074,.121,i*.161,1.792,-.496)
 for(const z of [-1.565,1.553])b.rod(steel,.064,[-.707,.494,z],[.707,.494,z])
}
function van(b,l,paint){
 b.box(black,1.875,.263,4.881,0,.468,0,.076)
 b.box(paint,1.96,1.805,4.172,0,1.348,.297,.15)
 b.box(paint,1.93,.628,.926,0,.824,-2.007,.117)
 b.box(glass,1.803,.998,.085,0,1.609,-1.923,.039,-.381)
 b.box(black,.487,.139,.018,.357,.848,2.4)
 b.box(white,.42,.12,.017,.357,.848,2.412)
 for(let i=0;i<6;i++)b.box(black,.027,.057,.009,.231+i*.05,.848,2.422)
 b.box(black,1.89,.155,.172,0,.521,-2.475,.039)
 b.box(black,1.819,.163,.16,0,.494,2.405,.039)
 b.box(black,.92,.305,.14,0,.873,-2.425,.051)
 for(let i=0;i<4;i++)b.box(steel,.797,.027,.031,0,.793+.062*i,-2.493)
 b.box(black,1.336,.075,.276,0,2.284,-.922,.03)
 for(const s of [-1,1]){
  b.rod(paint,.084,[s*.879,1.12,-2.094],[s*.879,2.097,-1.73])
  b.box(paint,.09,.95,.268,s*.872,1.578,-1.812,.032,-.346)
  b.box(glass,.048,.772,1.078,s*.979,1.635,-1.02,.022)
  b.rod(black,.019,[s*.74,1.181,-2.136],[s*.24,1.283,-2.061])
  b.box(amber,.913,.093,.024,s*.47,.661,2.394)
  b.box(steel,.176,.041,.045,s*.133,1.223,2.394)
  b.box(red,.147,.409,.035,s*.489,1.651,2.422)
  b.box(red,.419,.146,.036,s*.489,1.651,2.422)
  for(const h of [.831,1.89])b.box(steel,.162,.072,.095,s*.882,h,2.346,.015)
  b.box(glass,.78,.62,.055,s*.428,1.67,2.38,.024)
  b.box(black,.033,1.65,.031,0,1.352,2.389)
  b.box(steel,.028,.064,.238,s*.99,1.15,-.65)
  b.box(amber,.026,.108,3.976,s*.984,.938,.295)
  b.box(white,.028,.038,3.977,s*.985,1.031,.297)
  b.box(black,.213,.337,.18,s*1.077,1.566,-1.592,.071)
  b.box(steel,.046,.256,.113,s*1.168,1.566,-1.553)
  b.box(red,.035,.558,.202,s*.99,1.573,.912)
  b.box(red,.032,.201,.56,s*.99,1.573,.912)
  b.rod(black,.036,[s*.756,2.256,.14],[s*.756,2.256,1.893])
  l.box(amber,.568,.126,.213,s*.353,2.36,-.922,.035)
  l.box(white,.424,.156,.107,s*.689,.915,-2.443,.042)
  l.box(red,.158,.44,.058,s*.841,1.02,2.376)
  l.box(amber,.137,.139,.053,s*.841,1.18,2.391)
 }
 for(let i=-4;i<=4;i++)b.box(steel,.016,.012,2.283,i*.159,2.253,.822)
}
const shapes={bike,van,buggy}
const bodies=new Map(),tyres=new Map()
function customModel(w,id,kind){
 const spec=vehicleSpec(kind)
 const car=new T.Group(),wheels=[]
 const paint=kind==='bike'?(id===2?0xef462b:0x339ef4):kind==='buggy'?(id===4?0xff9e11:0x40bc96):0xe9f0e9
 const key=kind+paint
 let body=bodies.get(key)
 if(!body){
  const b=batch(),l=batch()
  shapes[kind](b,l,paint)
  body=[b.mesh(),l.mesh(lamps)]
  if(mobile)bodies.set(key,body)
 }
 // Clones share GPU geometry, but damage, light visibility and wheel
 // rotation must remain per vehicle, including for duplicate paint jobs.
 const [frame,lights]=mobile?body.map(mesh=>mesh.clone()):body
 const shade=w.contact(spec.width*3.27,spec.length*2.79)
 car.add(frame,lights,shade)
 if(mobile)car.addEventListener('removed',()=>shade.geometry.dispose())
 let proto=tyres.get(kind)
 if(!proto){
  proto=wheel(spec.wheel,kind==='bike'?.171:kind==='van'?.267:.356,kind==='buggy')
  if(mobile)tyres.set(kind,proto)
 }
 for(const x of kind==='bike'?[0]:kind==='van'?[-.955,.955]:[-.866,.866]){
  for(const z of [-spec.axle,spec.axle]){
   const part=proto.clone()
   part.position.set(x,spec.wheel,z)
   car.add(part);wheels.push(part)
  }
 }
 const tag=statusTag(spec.label,'#6ae2fc')
 car.add(tag);w.scene.add(car)
 let roll=0
 function update(p,dt,steer){
  const broken=p.hp===0
  frame.material=broken?scorched:metal
  lights.visible=!broken
  car.position.set(p.x,broken?-.086:.044,p.z)
  car.rotation.set(broken?-.048:0,-p.a,broken?(kind==='bike'?1.12:.09):0,'YXZ')
  tag.setHP(p.hp??100)
  roll+=p.speed*dt/spec.wheel
  for(const part of wheels)part.rotation.set(-roll,part.position.z<0?-steer*.39:0,0,'YXZ')
 }
 return {car,tag,update}
}
export function makeVehicle(w,id,kind){
 const spec=vehicleSpec(kind)
 const model=shapes[kind]?customModel(w,id,kind):w.makeCar(id)
 if(mobile)model.car.addEventListener('removed',()=>{
  // A reused slot may change model next round. Only the tag is unique;
  // other cars can still be using the same wheels, lights and paint.
  model.tag.material.map.dispose()
  model.tag.material.dispose()
 })
 let previous,steer=0
 function update(p,dt){
  const angular=previous===undefined?0:wrap(p.a-previous)/Math.max(dt,.003)
  previous=p.a
  const desired=clamp(angular*(p.speed<0?-1:1),-1,1)
  steer+=(desired-steer)*(1-Math.exp(-dt*14))
  model.update(p,dt,steer)
  const y=p.y??0,d=spec.axle
  const front=floorY(p.x+sin(p.a)*d,p.z-cos(p.a)*d,y)
  const back=floorY(p.x-sin(p.a)*d,p.z+cos(p.a)*d,y)
  const rise=clamp((front-back)/(2*d),-.2,.2)
  model.car.position.y+=y
  model.car.rotation.x+=Math.atan(rise)
  if(kind==='bike'&&p.hp>0)model.car.rotation.z-=steer*clamp(Math.abs(p.speed)*.045,0,.48)
 }
 return {car:model.car,tag:model.tag,update,kind}
}

// The same animated hood model sits on the saddle or in the open buggy.
// Foot and hand targets use the avatar rig's leg length and shoulder basis.
export function riderPose(kind){
 const bike=kind==='bike'
 return (P,rig,t)=>{
  P.feet={};P.arms={};P.hands={L:'grip',R:'grip'}
  P.hy=bike?-.035:-.154
  P.hz=bike?-.112:-.116
  P.tilt=bike?23:6;P.ptilt=7
  P.lookDir=[0,-.06,1];P.breath=.2*sin(t*2.8)
  for(const [sd,s] of [['L',1],['R',-1]]){
   P.feet[sd]={x:s*(bike?.243:.168),z:bike?-.08:.455,lift:bike?.29:.28,pitch:8,yaw:8*s}
   P['knee'+sd]=[s*(bike?.39:.15),0,1]
   P.arms[sd]={wrist:[s*(bike?.18:-.05),bike?-.26:-.37,bike?.68:.71],fingers:[0,-.62,.7],dorsal:[s,0,.41],pole:[s*.65,-.65,-1]}
  }
  return P
 }
}
