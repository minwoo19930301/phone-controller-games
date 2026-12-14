// Original enchanted sporting relics. All coordinates are local to the
// character's right fist. The positive Z axis points towards the arena.
import * as T from 'three'
import {mobile} from './quality.mjs'

const vec=(x=0,y=0,z=0)=>new T.Vector3(x,y,z)
const X=vec(1),Y=vec(0,1),Z=vec(0,0,1),PI=Math.PI,TAU=2*PI
const {cos,sin}=Math
const data={
 aurora:{title:'Aurora',color:0x60ebff,tip:[0,.17,1.046],core:[0,.17,.61],pair:true},
 spark:{title:'Phoenix',color:0xff6135,tip:[0,.11,.51],core:[0,.118,.322]},
 prism:{title:'Moon gate',color:0xea79ff,tip:[0,.132,.56],core:[0,.146,.377],pair:true},
 pulse:{title:'Orrery',color:0x21eeff,tip:[0,.165,.684],core:[0,.165,.415],pair:true},
 frost:{title:'Snow blossom',color:0x799dff,tip:[0,.30,.49],core:[0,.29,.35]},
 arc:{title:'Thunder fan',color:0xffe54e,tip:[0,.385,.39],core:[0,.305,.275]},
 gravity:{title:'Eclipse',color:0xa18aff,tip:[0,.224,.62],core:[0,.224,.396],pair:true},
 star:{title:'Star crown',color:0xff86ca,tip:[0,.328,.45],core:[0,.328,.293]},
 bloom:{title:'Jade lotus',color:0x67f3a1,tip:[0,.255,.468],core:[0,.255,.328]}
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
  this.indices=mobile?[]:null
 }
 vertex(p,n,m,emit=true){
  if(this.indices&&emit)this.indices.push(this.position.length/3)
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
  if(this.indices&&geo.index){
   // Preserve the generator's shared vertices (notably for torus rings)
   // without welding flat facets that intentionally have distinct normals.
   const start=this.position.length/3,v=vec(),normal=vec()
   for(let i=0;i<p.count;i++)this.vertex(v.fromBufferAttribute(p,i).add(center),normal.fromBufferAttribute(n,i),m,false)
   for(let i=0;i<geo.index.count;i++)this.indices.push(start+geo.index.getX(i))
  }else for(let i=0;i<(geo.index?.count||p.count);i++){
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
  if(this.indices){
   geo.setIndex(this.indices)
   geo.setAttribute('position',new T.Float32BufferAttribute(this.position,3))
   geo.setAttribute('normal',new T.BufferAttribute(Int16Array.from(this.normal,v=>Math.round(v*32767)),3,true))
   geo.setAttribute('color',new T.BufferAttribute(Uint16Array.from(this.color,v=>Math.round(v*65535)),3,true))
   geo.setAttribute('finish',new T.Float16BufferAttribute(Uint16Array.from(this.finish,T.DataUtils.toHalfFloat),3))
  }else for(const name of ['position','normal','color','finish'])geo.setAttribute(name,new T.Float32BufferAttribute(this[name],3))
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

function thunderFan(part){
 const m=part('frame'),c=data.arc.core
 const lemon=shine(0xffde25),amber=body(0xff9228,.41,.23,.15),jade=body(0x054247,.45,.31)
 handle(m,gold,lemon,false)
 m.line([[0,.09,0],[0,.116,.109],[0,.079,.19]],.033,jade,9)
 m.gem([0,.076,.18],Z,.068,.175,brass,gold,10)
 m.ring([0,.076,.135],Z,.05,.009,gold,15)
 m.bead([0,.076,.123],.032,lemon)
 // Pleat the gilded paper along alternating raised ribs.
 const fan=part('wheel',[0,.076,.18])
 function pleat(i,r,offset=0){
  const a=(i-6)*.201
  return [r*sin(a),.076+r*.87*cos(a),.18+r*.48*cos(a)+(i%2?.019:-.019)+offset]
 }
 for(let i=0;i<=12;i++){
  const tip=pleat(i,.38)
  fan.link(pleat(i,.04),tip,i%2?.004:.009,i%2?brass:gold,5)
  if(i%2===0){
   fan.gem(tip,[sin((i-6)*.201),cos((i-6)*.201),.24],.019,.093,lemon,bright,4)
   fan.link(pleat(i,.17,-.014),pleat(i,.335,-.014),.005,lemon,4)
  }
  if(i===12)continue
  for(const [a,b,col] of [[.097,.192,jade],[.192,.203,gold],[.203,.321,i%2?amber:pearl],[.321,.335,lemon],[.335,.367,ink]]){
   fan.quad(...[[i,a],[i+1,a],[i+1,b],[i,b]].map(args=>point(pleat(...args))),col)
  }
 }
 const spirit=part('spirit',c)
 spirit.leaf([[.056,.47,.32,.003],[-.062,.308,.24,.037],[.038,.312,.24,.034],[-.042,.156,.159,.001]],Z,.014,lemon,gold,bright)
}

function eclipse(part){
 const m=part('cradle'),c=data.gravity.core
 const indigo=body(0x33216c,.77,.19),violet=shine(0x6a3aff,2),lilac=shine(0xb796ff)
 handle(m,silver,violet,true)
 m.leaf([[0,.112,-.126,.018],[0,.11,.019,.092],[0,.108,.153,.058],[0,.081,.32,.083]],Y,.038,indigo,silver,ink)
 for(const s of [-1,1]){
  m.leaf([[s*.03,.097,.216,.038],[s*.12,.079,.314,.054],[s*.21,.115,.382,.027],[s*.25,.25,.432,.002]],Z,.031,indigo,silver)
  m.gem([s*.058,.154,.072],[s*.43,.23,-1],.026,.178,violet,lilac)
 }
 const core=part('spirit',c)
 core.bead(c,.139,body(0x060411,.07,.83),2)
 core.ring(c,Z,.143,.014,violet,32)
 core.ring(c,Z,.159,.006,bright,32)
 // A tilted, broken disc of stardust spins around the dark centre.
 const disk=part('wheel',c)
 for(let i=0;i<5;i++){
  const r=.181+i*.024
  disk.ring(c,Y,r,i%2?.009:.005,[lilac,violet,silver,violet,lilac][i],22,4,PI*1.44,i*2.39)
 }
 const moons=part('satellite',c)
 for(let i=0;i<7;i++){
  const a=i*TAU/7,p=[.263*cos(a),c[1]+.018*sin(a*2),c[2]+.263*sin(a)]
  moons.gem(p,[sin(a),.22,-cos(a)],i%2?.026:.037,.112,indigo,lilac,5)
  moons.bead([p[0],p[1]+.035,p[2]],.014,bright)
 }
}

function crown(part){
 const m=part('sceptre'),c=data.star.core
 const rose=body(0xd72d65,.41,.25),pink=shine(0xff297c),silk=shine(0xffc2ed)
 handle(m,gold,pink,false)
 m.leaf([[0,.113,-.048,.041],[0,.104,.103,.06],[0,.074,.241,.051],[0,.099,.34,.025]],Y,.032,rose,gold)
 m.gem([0,.144,.026],[0,.55,-1],.037,.117,pink,silk)
 const rim=part('wheel',[0,.151,c[2]])
 for(const [h,r,w,col] of [[.107,.111,.023,rose],[.116,.142,.016,gold],[.143,.154,.023,rose],[.161,.163,.009,silk]]){
  rim.ring([0,h,c[2]],Y,r,w,col,24)
 }
 for(let i=0;i<10;i++){
  const a=i*PI/5,u=sin(a),v=cos(a)
  const xyz=(r,h)=>[r*u,h,c[2]+r*v]
  const h=i%2?.252:.303
  rim.leaf([[...xyz(.153,.136),.052],[...xyz(.171,.199),.046],[...xyz(.217,h),.002]],[u,0,v],.012,gold,pearl,rose)
  rim.bead(xyz(.185,.2),.019,pink)
  rim.gem(xyz(.217,h),Y,.019,.07,rose,silk,4)
 }
 const spirit=part('spirit',c)
 const star=i=>{
  const a=i*PI/5,r=i%2?.065:.153
  return vec(sin(a)*r,c[1]+cos(a)*r,c[2])
 }
 for(let i=0;i<10;i++){
  const a=star(i),b=star(i+1)
  for(const s of [-1,1])spirit.tri(a,b,vec(0,c[1],c[2]+s*.056),i%2?pink:silk)
  spirit.link(a,b,.008,gold,5)
 }
}

function lotus(part){
 const m=part('vine'),c=data.bloom.core
 const leaf=body(0x02685b,.43,.32),jade=body(0x0bbf75,.33,.18,.3)
 const mint=shine(0x4fffa2,1.12),honey=shine(0xff9b10)
 handle(m,gold,mint,false)
 m.line([[0,.096,0],[0,.151,.133],[0,.149,.266],[0,.213,.353]],.028,leaf,9)
 for(const s of [-1,1]){
  m.leaf([[0,.098,0,.008],[s*.091,.118,.076,.058],[s*.158,.181,.041,.053],[s*.184,.213,-.061,.002]],Y,.017,leaf,gold,jade)
  m.line([[0,.126,.008],[s*.09,.137,.076],[s*.159,.20,.04],[s*.184,.213,-.06]],.004,mint)
 }
 // Nested whorls of overlapping petals curl back from the centre.
 for(let j=0;j<2;j++){
  const petals=part(j?'satellite':'wheel',c)
  for(let i=0;i<8;i++){
   const a=(i+j*.5)*PI/4,u=sin(a),v=cos(a)
   const pointOnPetal=(r,h,w)=>[u*r,c[1]+h,c[2]+v*r,w]
   petals.leaf([
    pointOnPetal(.018,-.076,.014),pointOnPetal(.102,-.057,.056),
    pointOnPetal(.17-j*.04,.012+j*.047,.069),
    pointOnPetal(.218-j*.097,.087+j*.076,.038),
    pointOnPetal(.273-j*.15,.113+j*.09,.001)
   ],[u,0,v],.019,j?pearl:jade,j?mint:gold,leaf)
  }
 }
 const heart=part('spirit',c)
 heart.gem(c,Y,.071,.233,honey,bright,8)
 heart.bead([0,c[1]+.091,c[2]-.091],.049,honey,1)
 for(let i=0;i<6;i++){
  const a=i*PI/3
  heart.bead([.071*cos(a),c[1]+.056,c[2]+.071*sin(a)],.023,mint)
 }
}

function aurora(part){
 const m=part('astrolabe'),c=data.aurora.core
 const dusk=body(0x223b64,.69,.22),jade=body(0x0b6679,.54,.24)
 const ray=shine(0x36ecff,1.76),iris=shine(0x9476ff,1.05),mint=shine(0x97ffe4,1.1)
 handle(m,gold,ray,true)
 // Long, split enamel ribbons curve around a floating crystal.
 m.leaf([[0,.12,-.176,.006],[0,.122,-.065,.079],[0,.118,.129,.074],[0,.095,.338,.036],[0,.162,.51,.002]],Y,.038,dusk,gold,jade)
 m.gem([0,.116,-.105],[0,0,-1],.043,.195,jade,ray,8)
 for(const s of [-1,1]){
  const ribbon=[[s*.023,.13,-.115,.008],[s*.085,.13,.025,.046],[s*.061,.14,.261,.037],
   [s*.121,.162,.437,.064],[s*.138,.174,.629,.031],[s*.084,.191,.908,.002]]
  m.leaf(ribbon,X,.018,pearl,gold,dusk)
  m.leaf(ribbon.map(([x,y,z,w])=>[x+s*.018,y,z,w*.63]),X,.009,jade,silver)
  m.line(ribbon.slice(1,-1).map(([x,y,z])=>[x+s*.026,y,z]),.006,ray)
  m.gem([s*.117,.149,.413],[s*.14,.02,-1],.032,.264,dusk,iris)
  m.gem([s*.133,.161,.621],[s*-.15,.06,1],.022,.23,ray,bright)
  m.line([[s*.064,.161,.037],[s*.096,.228,.029],[s*.086,.30,.067]],.018,gold,6)
 }
 // A star map set in a blue cabochon, framed by gilded meridians.
 const eye=[0,.276,.058]
 m.ring(eye,Z,.094,.024,dusk,28,7)
 m.ring([0,.276,.038],Z,.097,.007,gold,28)
 m.ring([0,.276,.036],Z,.077,.005,ray,28)
 m.bead(eye,[.084,.084,.038],body(0x072a70,.26,.13,.5),2)
 for(let i=0;i<8;i++){
  const a=i*PI/4,u=cos(a),v=sin(a)
  m.gem([u*.1,.276+v*.1,.033],[u,v,0],.008,i%2?.018:.043,gold,bright,4)
  m.bead([u*.053,.276+v*.053,.024],i%2?.003:.005,mint)
 }
 m.gem([0,.276,.018],Y,.01,.083,mint,bright,4)
 m.gem([0,.276,.018],X,.008,.055,ray,bright,4)
 const wheel=part('wheel',c)
 wheel.ring(c,Z,.186,.01,gold,28)
 wheel.ring(c,Z,.168,.004,mint,28,4)
 for(let i=0;i<4;i++){
  const a=i*PI/2,u=cos(a),v=sin(a)
  wheel.gem([u*.187,c[1]+v*.187,c[2]],[u,v,0],.023,.111,dusk,ray)
  wheel.ring(c,Z,.199,.006,ray,6,4,.88,a+.32)
 }
 const satellite=part('satellite',c)
 satellite.ring(c,Z,.127,.008,iris,23,4)
 for(const s of [-1,1])satellite.gem([s*.128,c[1],c[2]],Z,.022,.15,iris,bright)
 const spirit=part('spirit',c)
 spirit.gem(c,Z,.075,.751,ray,iris,8)
 spirit.gem([0,c[1],.424],[0,0,-1],.039,.229,jade,mint)
 spirit.ring(c,Z,.077,.009,silver,16)
}

const art={aurora,spark:phoenix,prism:moon,pulse:orrery,frost:snow,arc:thunderFan,gravity:eclipse,star:crown,bloom:lotus}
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
 // Controller sessions may never encounter most kinds. Keep their startup
 // independent of the size of the catalog, and build each encountered kind once.
 if(mobile)return
 for(const kind of Object.keys(art)){
  prepare(kind)
  prepare(kind,true)
 }
}

export function makeRelic(type,{static:fixed=false}={}){
 if(!Object.hasOwn(data,type))throw new TypeError('Unknown arcade relic')
 const spec=data[type],root=new T.Group(),mat=enamel(),pieces={}
 root.name=spec.title
 // The mobile preview uses the same buffers as the held model, with each
 // part at its authored rest transform. No second merged copy per type.
 for(const {id,pivot,geo} of prepare(type,fixed&&!mobile)){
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
  }else if(type==='aurora'){
   spirit.rotation.z=t*1.71
   spirit.scale.z=1+.24*spring
   tip.z=spec.tip[2]+.178*spring
   tip.y=spirit.position.y
   wheel.rotation.z=t*.59-.74*spring
   wheel.scale.setScalar(1+.23*spring)
   satellite.rotation.z=-t*1.68+spring
   satellite.position.z=spec.core[2]+.18+.046*drift+.092*spring
  }else if(type==='prism'){
   spirit.rotation.y=.39*sin(t*1.9)
   for(const s of [-1,1])pieces['arc'+s].rotation.y=s*(.023*drift+.21*f-.18*spring)
  }else if(type==='pulse'){
   spirit.rotation.set(.4,t*1.9,t*.72)
   satellite.rotation.set(t*1.61,t*1.1,.36)
   wheel.rotation.set(.41,t*.82,.46*sin(t*.66))
   wheel.scale.setScalar(1+.16*spring)
  }else if(type==='arc'){
   wheel.rotation.z=.055*drift+.27*spring
   wheel.scale.x=.95+.05*drift+.23*f
   spirit.rotation.z=wheel.rotation.z
  }else if(type==='gravity'){
   spirit.rotation.z=t*.63
   wheel.rotation.set(.14+.12*drift,t*1.8,.37,'ZXY')
   satellite.rotation.set(.14+.12*drift,-t*1.6,.37,'ZXY')
   wheel.scale.setScalar(1-.38*spring)
   satellite.scale.setScalar(1-.35*spring)
  }else if(type==='star'){
   spirit.rotation.z=.23*sin(t*2.1)+spring*1.25
   spirit.rotation.y=.37*sin(t*1.54)
   wheel.rotation.y=t*.76
   spirit.position.y+=.062*spring
  }else if(type==='bloom'){
   spirit.rotation.y=t*2.1
   wheel.rotation.set(-.86,t*.37,0)
   satellite.rotation.set(-.86,-t*.44,0)
   wheel.scale.set(1+.18*f,1-.32*f,1+.18*f)
   satellite.scale.set(1+.32*f,1-.23*f,1+.32*f)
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
