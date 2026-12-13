import * as T from 'three'

const {sin,cos,PI}=Math
const tau=PI*2,vec=(x,y,z)=>new T.Vector3(x,y,z)
const up=vec(0,1,0),ivory=0xfff4d8,ink=0x212035,brass=0xffb638
const enamel=new T.MeshStandardMaterial({vertexColors:true,roughness:.55,metalness:.09})
const templates=new Map()

// Merge the facets, inlays and piping of a moving part into a single draw.
// Repeated summons share immutable geometry; only their poses are per actor.
function sculpt(build){
 const xyz=[],rgb=[],normals=[],idx=[],paint=new T.Color()
 function add(geo,color,x=0,y=0,z=0){
  const base=xyz.length/3,{position:v,normal:n}=geo.attributes
  paint.set(color)
  for(let i=0;i<v.count;i++){
   xyz.push(x+v.getX(i),y+v.getY(i),z+v.getZ(i))
   normals.push(n.getX(i),n.getY(i),n.getZ(i));rgb.push(paint.r,paint.g,paint.b)
  }
  for(let i=0;i<(geo.index?.count??v.count);i++)idx.push(base+(geo.index?.getX(i)??i))
  geo.dispose()
 }
 const ball=(color,x,y,z,w,h=w,d=w,a=0)=>add(new T.SphereGeometry(1,12,8).scale(w,h,d).rotateZ(a),color,x,y,z)
 const box=(color,x,y,z,w,h,d,a=0)=>add(new T.BoxGeometry(w,h,d).rotateY(a),color,x,y,z)
 const tube=(color,x,y,z,r,h,b=r,n=14)=>add(new T.CylinderGeometry(r,b,h,n),color,x,y,z)
 function line(color,a,b,r,end=r){
  const v=vec(...b).sub(vec(...a)),q=new T.Quaternion().setFromUnitVectors(up,v.clone().normalize())
  add(new T.CylinderGeometry(end,r,v.length(),7).applyQuaternion(q),color,...vec(...a).addScaledVector(v,.5).toArray())
 }
 build({add,ball,box,tube,line})
 const geo=new T.BufferGeometry()
 for(const [name,data] of [['position',xyz],['normal',normals],['color',rgb]])geo.setAttribute(name,new T.Float32BufferAttribute(data,3))
 geo.setIndex(idx)
 const mesh=new T.Mesh(geo,enamel)
 mesh.castShadow=mesh.receiveShadow=true
 return mesh
}

function carapace({add,tube,ball}){
 ball(0x143e38,0,.51,0,.78,.48,.78)
 tube(0xffd77b,0,.37,0,.845,.132,.861,32)
 tube(0xbf683e,0,.34,0,.86,.044,.861,32)
 tube(0x3d986c,0,.929,0,.278,.112,.337,6)
 tube(0x7ad99d,0,.99,0,.196,.018,.227,6)
 for(let i=0;i<6;i++){
  const a=tau*i/6+PI/6
  const plate=new T.CylinderGeometry(.254,.323,.115,6).rotateY(PI/6).rotateZ(-.46).translate(.46,.767,0).rotateY(a)
  add(plate,i%2?0x58c98f:0x289973)
  add(new T.CylinderGeometry(.128,.195,.038,6).rotateY(PI/6).rotateZ(-.46).translate(.51,.823,0).rotateY(a),0x8fe5ac)
  ball(ivory,.77*cos(a),.516,-.77*sin(a),.054)
 }
}

function wing({ball,line}){
 line(0xff87a4,[0,0,0],[.52,.32,-.14],.118,.08)
 for(let i=0;i<10;i++){
  const u=i/9,x=.33+u*.67,y=.05+u*.33,z=-.27+u*.2
  const a=-.39-u*.55
  ball(0x4a2942,x+.09,y-.09,z,.082,.39-.105*u,.048,a-PI/2)
  ball(i%2?0xfd729b:0xee4b80,x,y,z+.054,.102,.38-.085*u,.054,a-PI/2)
  ball(i%2?0xffacbe:0xff94b3,x-.10,y+.084,z+.076,.088,.245,.058,a-PI/2)
  ball(0xffc8cc,x-.11,y+.098,z-.067,.079,.267,.057,a-PI/2)
 }
}
function neck({tube,ball}){
 tube(0xffcc66,0,.5,0,.081,1,.124)
 for(let j=0;j<9;j++){
  const a=j*2.4,r=.114-j*.005
  for(const side of [-1,1])ball(0x9f5b32,r*cos(a)*side,.076+j*.104,r*sin(a)*side,.038,.038,.038)
  ball(0x9f562b,0,.083+j*.106,r,.028,.06,.05)
 }
}
function bee({ball,line}){
 ball(ink,0,0,0,.1,.094,.145)
 for(const z of [-.072,.032])ball(brass,0,0,z,.106,.102,.056)
 ball(ink,0,.008,.114,.086)
 for(const k of [-1,1]){
  ball(0xc4f8ff,k*.085,.085,-.025,.106,.052,.044,k*.7)
  ball(ivory,k*.041,.032,.181,.021)
  line(ink,[0,.074,.12],[k*.047,.138,.14],.007)
 }
}
function chicken({ball,tube,line}){
 ball(ivory,0,.43,-.04,.37,.37,.44)
 ball(ivory,0,.688,.225,.263,.273,.259)
 tube(0xfe6328,0,.521,.46,.056,.115,.017)
 for(let j=0;j<3;j++)ball(0xeb3b35,0,.96-j*.015,.29-.098*j,.047,.12-.015*j,.061)
 line(0xffb327,[0,.65,.43],[0,.62,.61],.103,.01)
 for(const k of [-1,1]){
  ball(ink,k*.141,.738,.426,.045)
  ball(0xffffff,k*.15,.757,.457,.013)
  ball(0xffc098,k*.192,.67,.38,.038,.021,.046)
  ball(0xf5cc94,k*.318,.412,-.06,.121,.164,.283)
  line(0xf99524,[k*.107,.2,0],[k*.107,.061,0],.03)
  for(const j of [-1,0,1])line(0xffac35,[k*.107,.061,0],[k*.107+j*.082,.032,.17],.023,.012)
  ball(0xf4c899,k*.095,.602,-.4,.107,.214,.10,k*.33)
 }
}
function parcel({box}){
 box(0xc68b53,0,.578,0,1.16,1.136,1.08)
 box(0xd79a5d,0,1.148,0,1.165,.026,1.09)
 box(0xe9c48a,0,.6,0,.135,1.14,1.105)
 for(const k of [-1,1]){
  box(0xf9ebc8,.285,.61,k*.544,.352,.216,.016)
  for(let j=0;j<10;j++)box(0x503936,.165+j*.027,.63,k*.554,j%3?.011:.022,.107,.006)
  box(0x583c2c,k*.581,.838,0,.008,.085,.34)
  box(0xb77c4b,k*.579,.187,0,.01,.012,1.062)
 }
}
function balloon({ball,tube,line}){
 for(let j=0;j<3;j++){
  const k=j-1,x=k*.369,y=.88-(j%2?.06:.25),z=j===1?.128:-.12
  const c=[0xff5265,0xffb327,0x39c4f5][j]
  ball(c,x,y,z,.334,.421,.337,-k*.23)
  tube(c,x,y-.414,z,.021,.088,.067)
  line(0xfde7bc,[0,-.28,0],[x,y-.397,z],.013)
  ball(0xfff8e8,x-.173,y+.18,z+.219,.034,.081,.037,-.51)
 }
}
function vine({line,ball}){
 line(0x775332,[0,0,0],[0,1,0],.032)
 for(let i=0;i<20;i++){
  const a=i*1.47,b=a+1.47
  line(0xbfe37c,[.031*sin(a),i*.05,.031*cos(a)],[.031*sin(b),(i+1)*.05,.031*cos(b)],.013)
 }
 for(const side of [-1,1])ball(0x38a364,.072*side,.89,0,.112,.008,.056)
}

const models={carapace,wing,neck,bee,chicken,parcel,balloon,vine,bin,tree,crown,magnet}
export function costume(name){
 if(!templates.has(name))templates.set(name,sculpt(models[name]))
 const part=templates.get(name).clone()
 part.name=name
 return part
}

function bin({box,tube,ball}){
 tube(0x46575c,0,.545,0,.412,1.06,.35,20)
 tube(0x17212a,0,1.08,0,.437,.084,.433,20)
 tube(0x62828a,0,1.25,0,.35,.36,.421,20)
 tube(0x223038,0,1.44,0,.365,.04,.365,20)
 for(let j=0;j<14;j++){
  const a=j*tau/14
  box(0x344348,.38*sin(a),.56,.38*cos(a),.028,.82,.047,a)
 }
 for(const side of [-1,1]){
  box(0x132026,0,1.247,side*.372,.38,.17,.071)
  box(0xd9e4df,0,.81,side*.408,.2,.156,.011)
  ball(0x29736e,0,.81,side*.418,.06,.06,.01)
 }
}
function tree({line,add}){
 line(0x624637,[0,.024,0],[0,3.5,0],.2,.078)
 for(let i=0;i<19;i++){
  const a=i*2.4,k=.41+.89*(i%5)/4,h=2.6+i%6*.39
  const x=k*cos(a),z=k*sin(a)
  line(0x674730,[0,1.46+i%3*.41,0],[x,h,z],.058,.023)
  add(new T.IcosahedronGeometry(1,1).scale(.93,.88,.84).rotateY(a),
    [0x4a723e,0x637f3c,0x507339,0x779441,0x395c31][i%5],x,h,z)
 }
}
function crown({tube,ball,add}){
 tube(brass,0,.012,0,.208,.105,.189,24)
 tube(0xffe5a2,0,-.034,0,.203,.027,.195,24)
 for(let j=0;j<7;j++){
  const a=j*tau/7
  add(new T.ConeGeometry(.097,.191,4).rotateY(a),0xffc13f,.151*sin(a),.144,.151*cos(a))
  ball(0xfff2b6,.151*sin(a),.238,.151*cos(a),.031)
  ball(0x9c2854,.198*sin(a),.033,.198*cos(a),.027)
 }
}
function magnet({tube,ball,box,add}){
 add(new T.TorusGeometry(.31,.093,9,18,PI),0xd8244e,0,.14,0)
 for(const k of [-1,1]){
  tube(0xd8244e,k*.308,0,0,.092,.29)
  box(0xd1f1ff,k*.308,-.195,0,.174,.134,.17)
  ball(0x303444,k*.3,0,.09,.029)
 }
}
const film=new T.ShaderMaterial({
 transparent:true,depthWrite:false,toneMapped:false,side:T.FrontSide,
 vertexShader:`
  varying vec3 N,V;
  void main(){
   vec4 p=modelViewMatrix*vec4(position,1.);
   N=normalMatrix*normal;V=-p.xyz;
   gl_Position=projectionMatrix*p;
  }`,
 fragmentShader:`
  varying vec3 N,V;
  void main(){
   vec3 n=normalize(N);
   float edge=1.-abs(dot(n,normalize(V)));
   vec3 hue=.55+.45*cos(vec3(.1,1.6,3.6)+edge*8.+n.y*2.);
   float shine=pow(max(0.,dot(n,normalize(vec3(-.48,.75,.5)))),58.);
   gl_FragColor=vec4(mix(hue,vec3(1.),shine),.071+.76*edge*edge+.76*shine);
   #include <colorspace_fragment>
  }`
})
const orb=new T.SphereGeometry(1,32,18)
export function prismBubble(){
 const mesh=new T.Mesh(orb,film)
 mesh.name='Prism bubble';mesh.renderOrder=5
 return mesh
}
