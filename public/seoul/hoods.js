// The costume is built around the runner's head, chest and hip anchors.
// The underlying skeleton stays identical to the one used by stride and grip.
import * as T from 'three'
import {makeHuman} from '/common/human.js'
import {colors} from './shell.js'

export const hoodNames=['여우','토끼','곰','개구리','고양이','아기돼지','공룡','호랑이','병아리','판다']
const hair=['#5a2927','#252c5a','#6b3619','#43254d','#e3a6c4','#803c2b','#172949','#5b263a','#8c652c','#211937']
const eyes=['#862d1d','#3478a7','#97530f','#436a48','#81377a','#7c3344','#1f7678','#a04c16','#765134','#593d5e']
const complexions=['#ffddc2','#ffe5d3','#dd9871','#fbb98a','#ffdac3','#ffcdb0','#b47955','#ffdec3','#efb595','#ffe2cf']
const ink='#28192b',milk='#fff5de',blush='#ff9e9d',coal='#2a2341'
const {sin,cos,PI}=Math
const V=(...p)=>new T.Vector3(...p),color=c=>new T.Color(c)
const shade=(c,v)=>color(c).multiplyScalar(v)
const pastel=(c,v)=>color(c).lerp(color(milk),v)
const sides=[-1,1]
const shapes=new Map()

// Two frames in a hand-painted UV atlas. Switching the eye pose is a texture
// transform and never requires rebuilding the geometry or uploading an image.
function portrait(n){
 const c=document.createElement('canvas')
 c.width=512;c.height=1024
 const g=c.getContext('2d')
 function oval(x,y,w,h,fill,a=0){
  g.beginPath();g.ellipse(x,y,w,h,a,0,PI*2);g.fillStyle=fill;g.fill()
 }
 function line(path,stroke,width){
  g.lineCap='round';g.strokeStyle=stroke;g.lineWidth=width;g.stroke(new Path2D(path))
 }
 for(let k=0;k<2;k++){
  g.save();g.translate(256,k*512+256)
  const grad=g.createRadialGradient(0,21,99,0,0,262)
  grad.addColorStop(0,complexions[n]);grad.addColorStop(.7,complexions[n]);grad.addColorStop(1,'#bb7266')
  g.fillStyle=grad;g.fillRect(-256,-256,512,512)
  for(const d of sides){
   g.save();g.scale(d,1)
   const pink=g.createRadialGradient(134,76,3,134,76,68)
   pink.addColorStop(0,'#ff5f6ca9');pink.addColorStop(1,'#ff787000')
   g.save();g.translate(0,28);g.scale(1,.64);oval(134,76,70,70,pink);g.restore()
   for(let j=0;j<3;j++)line('M'+(115+14*j)+' 79l6 -13','#ffcfb9',3)
   line('M50 -53 Q88 -79 132 -54',hair[n],10)
   if(k)line('M50 27 Q92 -18 143 25',ink,11)
   else{
    const ir=g.createLinearGradient(0,-34,0,64)
    ir.addColorStop(.1,'#271932');ir.addColorStop(.67,eyes[n]);ir.addColorStop(1,'#ffb569')
    oval(94,11,48,53,'#fff5f4')
    oval(91,11,39,53,ink);oval(91,10,34,49,ir)
    oval(90,0,23,35,'#1d1730')
    line('M43 11 C45 -46 120 -69 144 -5 L157 -15',ink,11)
    line('M131 -23 L143 -36',ink,7)
    line('M52 47 Q62 60 74 60','#a15456',4)
    oval(92-d*17,-14,12,15,'white')
    oval(94+d*16,23,6,7,'#fff4d9')
    oval(90,48,12,3,'#ffe7bd')
   }
   g.restore()
  }
  if(n%2)line('M-29 125 Q0 151 29 125','#9c3e47',8)
  else{
   const p=new Path2D('M-32 121 Q0 130 32 121 Q26 161 0 162 Q-26 161 -32 121')
   g.fillStyle='#812e42';g.fill(p)
   oval(0,149,19,9,'#ff8389')
  }
  oval(0,68,8,4,'#bc5e5391');oval(-3,57,5,3,'#fff0cb')
  g.restore()
 }
 const map=new T.CanvasTexture(c)
 map.repeat.y=.5;map.offset.y=.5;map.colorSpace=T.SRGBColorSpace
 return map
}

// Merge all stuffed details belonging to each moving part into one draw.
class Plush{
 constructor(){
  this.pos=[];this.rgb=[];this.idx=[]
 }
 piece(geo,c,p,r,rot=[0,0,0],shape){
  const start=this.pos.length/3,attr=geo.attributes.position
  const q=new T.Quaternion().setFromEuler(new T.Euler(...rot))
  const v=new T.Vector3(),tint=color(c),size=V(...r),center=V(...p)
  for(let i=0;i<attr.count;i++){
   v.fromBufferAttribute(attr,i)
   const ao=.92+.08*v.y
   if(shape)shape(v)
   v.multiply(size).applyQuaternion(q).add(center)
   this.pos.push(v.x,v.y,v.z)
   this.rgb.push(ao*tint.r,ao*tint.g,ao*tint.b)
  }
  for(let i=0;i<geo.index.count;i++)this.idx.push(start+geo.index.getX(i))
 }
 oval(c,p,r,rz=0,shape,n=10){
  // Retain the full silhouette budget on large shapes only.
  if(n===10&&Math.max(...r)<.016)n=8
  if(n===14)n=12
  if(!shapes.has(n))shapes.set(n,new T.SphereGeometry(1,n,n===10?7:Math.ceil(n*.60)))
  this.piece(shapes.get(n),c,p,r,Array.isArray(rz)?rz:[0,0,rz],shape)
 }
 piping(c,p,r,t,rot=[0,0,0]){
  const geo=new T.TorusGeometry(1,t,6,36)
  this.piece(geo,c,p,r,rot)
  geo.dispose()
 }
 seam(c,points,r){
  const geo=new T.TubeGeometry(new T.CatmullRomCurve3(points.map(p=>V(...p))),10,r,5,false)
  this.piece(geo,c,[0,0,0],[1,1,1])
  geo.dispose()
 }
 build(parent,name,material){
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(this.pos,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(this.rgb,3))
  geo.setIndex(this.idx);geo.computeVertexNormals()
  const m=new T.Mesh(geo,material)
  m.name=name;m.castShadow=true;parent.add(m)
  return m
 }
}
const tip=v=>{
 const w=1-.59*v.y
 v.x*=w;v.z*=w
}
const lock=v=>{
 const w=1+.63*v.y
 v.x*=w;v.z*=w;v.z-=.18*v.y*v.y
}
function cowl(n,main,b){
 const trim=pastel(main,.63),dark=shade(main,.57)
 b.oval(main,[0,.029,-.023],[.264,.258,.223],0,v=>{
  if(v.z>.58&&v.y<.53)v.z=.58+(v.z-.58)*.32
 },32)
 b.piping(dark,[0,-.026,.121],[.204,.172,.188],.145)
 b.piping(trim,[0,-.026,.146],[.195,.166,.185],.116)
 b.oval(hair[n],[0,-.027,.124],[.192,.161,.094],0,null,22)
 b.oval(hair[n],[0,.08,.174],[.136,.045,.068],0,null,20)
 // Bound seams on the back of the hood, with a small racing loop.
 for(const s of sides){
  const pts=[]
  for(let i=0;i<13;i++){
   const a=-.68+i*.16
   pts.push([s*.113*cos(a),.029+.258*sin(a),-.024-.202*cos(a)])
  }
  b.seam(shade(main,.73),pts,.003)
 }
 b.oval(dark,[0,.235,-.156],[.022,.031,.01],[.79,0,0])
 b.oval(milk,[0,.241,-.16],[.012,.017,.009],[.79,0,0])
 // Fringe and layered cheek locks with coloured hairpins.
 for(const s of sides){
  const x=s*.158
  const length=[.123,.165,.097,.126,.17,.115,.119,.098,.146,.101][n]
  b.oval(hair[n],[x,.044-length,.188],[.031,length,.038],s*.08,lock,14)
  b.oval(shade(hair[n],1.26),[s*.142,-.048,.197],[.019,.093,.028],s*.07,lock)
  if(n%3===1){
   b.oval(hair[n],[s*.17,-.11,.122],[.05,.18,.04],s*.09,lock,14)
   b.oval(shade(hair[n],1.41),[s*.177,-.108,.145],[.013,.146,.022],s*.09,lock)
  }
  if(n%3===0){
   b.oval(hair[n],[s*.196,-.145,.118],[.046,.124,.04],s*.18,lock,14)
   b.oval(trim,[s*.196,-.12,.118],[.053,.018,.052])
  }
 }
 for(let j=0;j<7;j++){
  const i=j-3,x=i*.045
  const h=.056+.007*cos(2.5*i+n)+.006*(1+cos(i*1.8-n*2))
  const y=.063-.008*Math.abs(i)+.012*sin(i*.4+n)*sin(n*2.8)
  const rot=-.45+.13*i+.39*(n%3)
  b.oval(shade(hair[n],1+.12*sin(i*2)),[x,y,.226-x*x*2.85],[.031,h,.025],rot,lock,14)
  if(Math.abs(i)<=2)b.oval(shade(hair[n],1.48),[x-.008,y+.006,.249-x*x*2.85],[.007,.01,.003],rot,lock,8)
 }
 for(let j=0;j<2;j++)b.oval(j?milk:main,[(n%2?1:-1)*.138,.017+j*.016,.222],[.025,.004,.006],(n%2?1:-1)*.45)
}
function animal(n,main,b){
 const dark=shade(main,.54),trim=pastel(main,.54)
 const bear=n===2||n===9,tiger=n===7,cat=n===4,fox=n===0,pig=n===5
 for(const s of sides){
  if(n===3){
   b.oval(main,[s*.126,.236,0],[.085,.083,.081],0,null,16)
   b.oval(milk,[s*.126,.243,.049],[.062,.063,.04])
   b.oval(ink,[s*.126,.247,.079],[.033,.041,.019])
   b.oval('white',[s*.126-.009,.262,.096],[.009,.011,.005])
  }else if(n===1){
   const center=[s*.114,.334,-.01]
   b.oval(main,center,[.064,.17,.045],-s*(.21+s*.09),null,16)
   b.oval('#ffb7c4',[center[0],center[1]+.009,.018],[.041,.13,.019],-s*(.21+s*.09),null,14)
  }else if(fox||cat||pig){
   const z=cat?-.014:0,a=-s*(pig?.97:.5)
   b.oval(pig?dark:main,[s*.164,.238,z],[.079,.128,.054],a,tip,16)
   b.oval(pig?trim:blush,[s*.168,.247,z+.029],[.05,.088,.031],a,tip,14)
  }else if(bear||tiger){
   b.oval(n===9?coal:main,[s*.166,.227,-.013],[.087,.084,.061],0,null,16)
   b.oval(n===9?ink:dark,[s*.166,.227,.027],[.056,.054,.031])
   b.oval(n===9?'#534265':trim,[s*.166,.229,.041],[.042,.042,.019])
  }else if(n===8){
   b.oval('#ef8824',[s*.031,.291,0],[.019,.057,.023],-s*.48)
   b.oval(trim,[s*.231,.046,.015],[.045,.1,.105],s*.14)
  }else{
   b.oval(milk,[s*.116,.23,.047],[.035,.087,.043],-s*.37,tip)
  }
  const x=s*(bear?.091:.102)
  if(n!==3){
   if(fox||n===9)b.oval(n===9?coal:milk,[x,.184,.097],[.057,.042,.043],s*.56)
   b.oval(ink,[x,.191,.129],[.015,.022,.013])
   b.oval('white',[x-.004,.199,.141],[.004,.005,.004])
   b.oval(blush,[s*.137,.164,.102],[.023,.011,.015],-s*.34)
  }
  if(tiger||cat){
   for(let i=0;i<3;i++)b.oval(tiger?coal:dark,[s*(.216-i*.014),.01+i*.055,.095],[.043,.012,.021],s*.17,tip)
  }
  if(n===6)for(let i=0;i<2;i++)b.oval(milk,[s*(.068+i*.042),.136,.171],[.018,.028,.017],0,lock)
 }
 if(n===3)b.seam(ink,[[-.068,.191,.146],[0,.174,.16],[.068,.19,.146]],.006)
 else if(n===8){
  b.oval('#ff9120',[0,.173,.165],[.06,.025,.055])
  b.oval('#bc562a',[0,.16,.169],[.047,.019,.045])
 }else if(pig||n===6){
  b.oval(pig?blush:trim,[0,.171,.158],[.063,.039,.04])
  for(const s of sides)b.oval(ink,[s*.024,.178,.194],[.008,.012,.007])
 }else{
  for(const s of sides)b.oval(milk,[s*.024,.165,.156],[.04,.036,.04])
  b.oval(n===1?blush:ink,[0,.183,.191],[.024,.015,.017],0,lock)
  for(const s of sides)b.seam(ink,[[0,.175,.194],[s*.011,.162,.196],[s*.027,.168,.196]],.003)
 }
 if(tiger||cat){
  for(let i=-1;i<=1;i++)b.oval(tiger?coal:dark,[i*.04,.253,.079],[.012,.033,.016],[.59,0,0],lock)
 }
 if(n===6)for(let i=0;i<5;i++){
  const a=.27+i*.45
  b.oval('#ffd474',[0,.029+.272*cos(a),-.023-.25*sin(a)],[.042,.076,.069],[-a,0,0],tip)
 }
}
// Tailored streetwear, contrasting shoulder straps and a padded paw pouch.
function rucksack(b,main){
 const trim=pastel(main,.62),dark=shade(main,.6)
 const cushion=v=>{
  for(const a of ['x','y','z'])v[a]=Math.sign(v[a])*Math.pow(Math.abs(v[a]),.69)
 }
 for(const s of sides){
  const x=s*.123
  b.seam(coal,[[x,-.138,-.12],[x,.115,-.103],[x,.178,-.014],[x,.114,.028]],.022)
 }
 b.oval(coal,[0,-.044,-.14],[.142,.182,.089],0,cushion,18)
 b.oval(dark,[0,-.045,-.165],[.135,.174,.086],0,cushion,18)
 b.oval(main,[0,-.09,-.221],[.114,.096,.058],0,cushion,18)
 b.seam(coal,[[-.108,-.035,-.241],[0,-.017,-.263],[.108,-.035,-.241]],.006)
 b.oval('#ffdd75',[.08,-.045,-.263],[.01,.024,.008],.28)
 b.oval(trim,[0,-.129,-.277],[.042,.028,.008],0,lock)
 for(let j=0;j<4;j++){
  const a=(j-1.5)*.64
  b.oval(trim,[.061*sin(a),-.125+.061*cos(a),-.275],[.012,.017,.01],-a*.55)
 }
 b.oval(trim,[0,.044,-.243],[.045,.013,.008])
}
function plume(b,n,main){
 const light=pastel(main,.56)
 if(n===0||n===6||n===8){
  b.oval(main,[.045,-.119,-.147],[.091,.208,.102],[.82,.05,.23],lock,16)
  b.oval(n===6?'#ffbd54':milk,[.094,-.222,-.266],[.069,.115,.077],[.78,.03,.37],lock,14)
 }else if(n===7||n===4){
  const path=[[0,0,0],[.045,-.156,-.151],[.148,-.256,-.193],[.227,-.192,-.154],[.212,-.091,-.129]]
  b.seam(main,path,.036)
  for(const [i,p] of path.slice(1).entries())b.oval(i===3?milk:coal,p,[.041,.044,.041])
 }else if(n===5){
  b.seam(light,Array.from({length:15},(_,i)=>[.044*sin(i),.043*cos(i),-i*.011]),.017)
 }else{
  b.oval(n===1||n===9?milk:light,[0,-.012,-.052],[.071,.071,.071],0,null,14)
 }
}
// Print and topstitch in bind space so both the shoulder bands and their
// buckles follow the shirt through twists, arm lifts and backpack movement.
function streetwear(h,main){
 const material=h.skin.material.clone()
 material.onBeforeCompile=shader=>{
  shader.uniforms.trimColor={value:color(main)}
  shader.vertexShader='varying vec3 flatPattern;\n'+shader.vertexShader
    .replace('#include <begin_vertex>','#include <begin_vertex>\n flatPattern=position;')
  shader.fragmentShader=`
   uniform vec3 trimColor;
   varying vec3 flatPattern;
   float edge(float d,float w,float feather){
    return 1.-smoothstep(w-feather,w+feather,d);
   }
  `+shader.fragmentShader.replace('#include <color_fragment>',`
   #include <color_fragment>
   vec3 pos=vec3(abs(flatPattern.x),flatPattern.yz);
   float soft=clamp(length(fwidth(pos))*.42,.0007,.012);
   vec3 gum=vec3(.022,.017,.053),cream=vec3(1.,.92,.765);
   vec3 panel=diffuseColor.rgb;
   if(pos.y>.82&&pos.x<.23){
    if(pos.y<.917){
     panel=mix(panel,trimColor*.63,.88);
     panel=mix(panel,cream,.65*edge(abs(pos.y-.877),.004,soft));
    }
    if(pos.z>.0){
     float strap=abs(pos.x-(.112+.027*smoothstep(1.22,1.43,pos.y)+.069*smoothstep(-1.18,-1.04,-pos.y)));
     float upper=smoothstep(1.023,1.08,pos.y);
     float buckle=edge(abs(pos.y-1.237),.019,soft);
     panel=mix(panel,gum,upper*edge(strap,.02+.005*buckle,soft));
     panel=mix(panel,trimColor*.65,upper*edge(strap,.01,soft));
     panel=mix(panel,cream,.85*buckle*edge(strap,.017,soft));
     panel=mix(panel,gum,edge(abs(pos.y-1.237),.008,soft)*edge(strap,.012,soft));
     vec2 p=pos.xy-vec2(0.,1.16);
     float badge=length(p);
     panel=mix(panel,cream,edge(badge,.065,soft));
     panel=mix(panel,gum,edge(badge,.058,soft));
     float paw=length((p-vec2(.007,-.018))*vec2(.83,1.));
     paw=min(paw,length(p-vec2(.012,.018))+.011);
     paw=min(paw,length(p-vec2(.035,.002))+.012);
     panel=mix(panel,cream,edge(paw,.022,soft));
     float seam=abs(pos.x+.37*(pos.y-.935)-.108);
     if(pos.y>.936&&pos.y<1.033)panel=mix(panel,cream,.75*edge(seam,.004,soft));
    }
   }else if(pos.x>=.23){
    float distanceAlong=dot(pos.xy-vec2(.164,1.383),vec2(.643,-.766));
    float cuffs=edge(abs(distanceAlong-.496),.029,soft);
    panel=mix(panel,gum,cuffs*.9);
    panel=mix(panel,cream,edge(abs(distanceAlong-.493),.007,soft));
    panel=mix(panel,cream,edge(abs(distanceAlong-.192),.019,soft));
    panel=mix(panel,cream,edge(abs(distanceAlong-.24),.009,soft));
   }else if(pos.y<.14){
    if(pos.y<.028)panel=mix(panel,gum,.83);
    else if(pos.z<.042)panel=mix(panel,trimColor,.89);
    if(pos.y>.063&&pos.z>.0&&pos.z<.092&&abs(pos.x-.085)<.033){
     panel=mix(panel,gum,edge(abs(mod(pos.z,.026)-.013),.004,soft));
    }
   }
   diffuseColor.rgb=panel;
  `)
 }
 h.skin.material=material
 return material
}
function tailor(h){
 const geo=h.skin.geometry,{position:p,skinIndex,color:tints}=geo.attributes
 const sampled=shade(h.spec.colors.top,.86),cloth=new T.Color()
 const k=h.rig.S.k,sh=h.rig.BIND.armL,hand=h.rig.BIND.handL
 for(let i=0;i<p.count;i++){
  const bone=h.skeleton.bones[skinIndex.getX(i)].name
  const x=p.getX(i),y=p.getY(i),z=p.getZ(i),s=x<0?-1:1
  if(/^(arm|fore|twist|delt)/.test(bone)){
   const t=(sh.y-y)/(sh.y-hand.y)
   const swell=.36*sin(Math.max(0,Math.min(1,t))*PI)
   const center=sh.x+t*(hand.x-sh.x)
   p.setXYZ(i,x+swell*(x-s*center),y,z+swell*(z-sh.z))
  }else if(/^(chest|spine|hips)/.test(bone)){
   const swell=.15*sin(Math.max(0,Math.min(1,(y/k-.88)/.52))*PI)
   const hem=Math.max(0,1-Math.abs(y-.885)*5.4)
   const fold=y>1.21&&z<-.088?.84:1
   cloth.fromBufferAttribute(tints,i)
   const pocket=y>.897&&y<1.05&&z>.03&&Math.abs(cloth.r-sampled.r)+Math.abs(cloth.g-sampled.g)+Math.abs(cloth.b-sampled.b)<1e-5
   p.setXYZ(i,x*(1+swell+.071*hem),y,z*(1+swell+.175*hem)*fold+(pocket?.012:0))
  }else if(/^(foot|toe)/.test(bone)){
   const center=h.rig.BIND.footL.x
   p.setXYZ(i,x+.24*(x-s*center),y*1.12,z*1.09)
  }
 }
 geo.computeBoundingSphere()
}

// Bend only the unsupported part of the ears. A little off-axis light on
// the pile softens the silhouette, especially against the bright sky.
function fleece(){
 const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.78,emissive:0xffffff,emissiveIntensity:.009})
 const spring=new T.Vector2()
 mat.onBeforeCompile=shader=>{
  shader.uniforms.spring={value:spring}
  shader.vertexShader='uniform vec2 spring; varying vec3 textile;\n'+shader.vertexShader
   .replace('#include <begin_vertex>',`
    #include <begin_vertex>
    textile=position;
    float loose=max(position.y-.242,0.);
    transformed.xz+=spring*loose*smoothstep(0.,.12,loose);
   `)
  shader.fragmentShader='varying vec3 textile;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
   vec2 fibre=vec2(textile.x+textile.z*.68,textile.y-textile.z*.77);
   float pitch=min(1.,length(fwidth(fibre))*125.);
   float nap=cos(836.*fibre.x)*cos(817.*fibre.y);
   float sheen=pow(1.-max(0.,dot(normal,normalize(vViewPosition))),2.);
   outgoingLight*=1.+nap*.079*(1.-pitch);
   outgoingLight+=(diffuseColor.rgb+vec3(.035,.031,.034))*.19*sheen;
   #include <opaque_fragment>
  `)
 }
 return {mat,spring}
}

export function makeHoodGirl(slot){
 const n=slot-1,main=colors[n]
 const h=makeHuman({tier:'mid',seed:59+slot,pose:'idle',portrait:true,shadowBlob:false,
  build:{age:'adult',height:1.705,bodyType:'average'},
  skin:complexions[n],outfit:{top:{type:'hoodie',color:main},bottom:{type:'tracksuit',color:n===9?'#25243c':'#33304e'},
   gloves:{side:'both',color:coal},accent:main,shoes:{type:'sneakers',color:milk}}})
 h.root.name=hoodNames[n]+' '+slot
 tailor(h)
 const clothing=streetwear(h,main)
 const {mat,spring}=fleece()
 const head=new T.Group()
 h.socket('head').add(head)
 head.position.y=.035
 const hat=new Plush()
 cowl(n,main,hat);animal(n,main,hat)
 const hood=hat.build(head,'Animal hood',mat)
 const faceGeo=new T.SphereGeometry(1,28,18)
 const {position:pos,uv}=faceGeo.attributes
 for(let i=0;i<pos.count;i++){
  const x=pos.getX(i),y=pos.getY(i)
  uv.setXY(i,.5+x*.49,.5+y*.49)
  pos.setX(i,x*(1+Math.min(0,y)*.15))
 }
 faceGeo.computeVertexNormals()
 const map=portrait(n)
 const faceMat=new T.MeshStandardMaterial({map,roughness:.77,emissive:0xffffff,emissiveMap:map,emissiveIntensity:.28})
 const face=new T.Mesh(faceGeo,faceMat)
 face.position.set(0,-.034,.15);face.scale.set(.172,.15,.108)
 head.add(face)
 const back=new Plush(),fluff=new Plush()
 rucksack(back,main);plume(fluff,n,main)
 const bag=back.build(h.bones.chest,'Paw pack',mat)
 const tail=fluff.build(h.bones.hips,'Plush tail',mat)
 tail.position.set(0,-.06,-.121)
 let t=.73*n
 h.animateHood=(dt,p)=>{
  t+=dt
  const run=Math.min(1,Math.abs(p.speed||0)/6.4)
  const beat=(h.params?.gaitPh||0)*PI*2
  map.offset.y=((t+.9)%(3.42+.07*n))<.11?0:.5
  spring.set(.06*sin(2.9*t)+.14*sin(beat)*run,-.07*cos(2.35*t)-(.29+.14*sin(2*beat))*run)
  tail.rotation.y=.31*sin(t*2.16)+.42*sin(beat)*run
  tail.rotation.x=.07*sin(t*3.44)+.22*cos(beat*2)*run-.36*run
  head.rotation.z=.017*sin(t*1.72)+.032*sin(beat)*run
  head.rotation.x=.012*cos(t*1.54)+.039*cos(beat*2)*run
 }
 const dispose=h.dispose
 h.dispose=()=>{
  for(const mesh of [bag,tail,hood,face])mesh.geometry.dispose()
  clothing.dispose();map.dispose();mat.dispose();faceMat.dispose();dispose()
 }
 return h
}
