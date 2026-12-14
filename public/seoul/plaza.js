// Gwanghwamun Square. Metres in the same local frame as plan.json.
// Photographic references, dimensions and approximations in scripts/seoul/statues.md.
import * as T from 'three'
import {buildingAt} from './levels.mjs'
import {weatherFloor} from './weathering.js'

import {mobile,lean} from './quality.mjs'
import {drawing} from './scene-budget.js'

function print(w,h,draw){
 const g=drawing(w,h),c=g.canvas
 draw(g,w,h)
 const map=new T.CanvasTexture(c)
 map.wrapS=map.wrapT=T.RepeatWrapping
 map.colorSpace=T.SRGBColorSpace;map.anisotropy=mobile?1:8
 return map
}

export function addPlaza(scene){
 const root=new T.Group();root.name='광화문광장';scene.add(root)
 let seed=1392
 const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
 const pick=list=>list[Math.floor(rand()*list.length)]
 const batch=new Map(),unit=new T.Object3D()
 const stone=new T.MeshStandardMaterial({roughness:.78})
 const metal=new T.MeshStandardMaterial({metalness:.64,roughness:.3})
 const glass=new T.MeshStandardMaterial({color:0x8baab2,transparent:true,opacity:.28,depthWrite:false,roughness:.09,metalness:.58})
 function put(geometry,material,cast=true){
  const list=[];batch.set(list,{geometry,material,cast})
  return (x,y,z,w,h,d,color,yaw=0,tilt=0)=>{
   unit.position.set(x,y,z);unit.scale.set(w,h,d)
   unit.rotation.set(tilt,yaw,0,'YXZ');unit.updateMatrix()
   list.push([unit.matrix.clone(),new T.Color(color)])
  }
 }
 const box=put(new T.BoxGeometry(),stone)
 const border=mobile?box:put(new T.BoxGeometry(),stone,false)
 const steel=put(new T.BoxGeometry(),metal)
 const windowPane=put(new T.BoxGeometry(),glass,false)
 const drum=put(new T.CylinderGeometry(.5,.5,1,24),stone)
 const ring=put(new T.CylinderGeometry(.5,.5,1,24),metal)
 const foliage=put(new T.IcosahedronGeometry(.5,0),stone,false)
 function panel(x,y,z,w,h,name,eng){
  const map=print(768,256,(c,W,H)=>{
   c.fillStyle='#353b3b';c.fillRect(0,0,W,H)
   c.fillStyle='#c49a58';c.fillRect(26,32,8,192)
   c.fillStyle='#f6f3e8';c.font='bold 78px sans-serif';c.fillText(name,62,117,650)
   c.fillStyle='#e6d7bf';c.font='42px sans-serif';c.fillText(eng,66,191,665)
  })
  const m=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshStandardMaterial({map}))
  m.position.set(x,y,z);root.add(m)
 }
 // Flat strips follow the street rather than using a single rectangular ground decal.
 function strip(name,rows,map,y,roughness,metalness,bump=0){
  const pos=[],uv=[],idx=[]
  for(const [left,right,z,u0,u1,v] of rows){
   const i=pos.length/3
   if(i)idx.push(i-2,i,i-1,i-1,i,i+1)
   pos.push(left,y,z,right,y,z);uv.push(u0,v,u1,v)
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  geo.setIndex(idx);geo.computeVertexNormals()
  const mat=new T.MeshStandardMaterial({map,roughness,metalness,polygonOffset:true,polygonOffsetFactor:-.35,polygonOffsetUnits:-1})
  if(bump&&!mobile){mat.bumpMap=map;mat.bumpScale=bump}
  const mesh=new T.Mesh(geo,mat);mesh.name=name;mesh.receiveShadow=true;root.add(mesh)
  return mesh
 }
 function grit(g,w,h,amount){
  const im=g.getImageData(0,0,g.canvas.width,g.canvas.height),data=im.data
  for(let i=0;i<data.length;i+=4){
   const d=(rand()+rand()-1)*amount
   data[i]+=d;data[i+1]+=d;data[i+2]+=d
  }
  g.putImageData(im,0,0)
 }
 const slab=print(1024,1024,(g,w,h)=>{
  g.fillStyle='#625f59';g.fillRect(0,0,w,h)
  for(let j=0;j<16;j++)for(let i=-1;i<8;i++){
   const x=i*128+(j%2)*64,z=j*64
   const v=Math.floor(162+rand()*21-(j===0||j===15?30:0))
   g.fillStyle='rgb('+(v+2)+','+v+','+(v-5)+')'
   g.fillRect(x+1,z+1,127,63)
   g.fillStyle='#ffffff40';g.fillRect(x+1,z+1,126,1)
   g.fillStyle='#2d313724';g.fillRect(x+1,z+63,127,1)
   for(let k=0;k<14;k++){
    g.fillStyle=rand()<.5?'#442d1b06':'#ffffff09'
    g.beginPath();g.ellipse(x+rand()*128,z+rand()*64,3+rand()*17,3+rand()*7,rand(),0,Math.PI*2);g.fill()
   }
  }
  grit(g,w,h,26)
 })
 const east=z=>Math.min(11+.027*z,59.7-.068*z)
 const stops=[114,205,320,410,492,512.63,558,604]
 const paving=strip('화강석 판석',stops.map(z=>[-29,east(z),z,-29/10,east(z)/10,-z/10]),slab,.028,.74,0,.06)
 paving.material.onBeforeCompile=weatherFloor
 const grate=print(64,512,(g,w,h)=>{
  g.fillStyle='#636467';g.fillRect(0,0,w,h)
  g.fillStyle='#252a2c'
  for(let i=0;i<h;i+=16)g.fillRect(6,i+2,52,9)
  g.fillStyle='#a7a4a0';g.fillRect(29,0,5,h);g.fillRect(0,0,w,4)
 })
 for(const side of [0,1]){
  strip('배수로',stops.map(z=>{
   const x=side?east(z)-.54:-7.92
   return [x-.105,x+.105,z,0,1,-z/1.68]
  }),grate,.043,.43,.61)
 }
 // Inlaid granite and bronze lines delineate the broad north-south pedestrian spine.
 for(const s of [-1,1])for(const [dx,w,colour] of [[0,.47,0x807f7b],[.38,.055,0xc8ad7e],[.51,.12,0x767478]]){
  for(const [a,b] of [[114,127.3],[179,328],[345,544],[584,604]]){
   if(s<0&&a===179)continue
   const z=(a+b)/2
   border(3.42+z*.0154+s*(8.45+dx),.033,z,w,.012,b-a,colour,.0154)
  }
 }
 // History Waterway, a 212 m sequence of years. Dates are typeset at runtime.
 const dates=print(256,1638,(g,w,h)=>{
  g.fillStyle='#545554';g.fillRect(0,0,w,h)
  for(let j=0;j<21;j++){
   g.fillStyle='#c9bfa9';g.fillRect(0,j*78,w,2)
   g.fillStyle='#c8bfab80'
   for(let i=0;i<5;i++)g.fillRect(18+i*11,j*78+59,1,7)
  }
  grit(g,w,h,25)
 })
 const channelX=-6.05,start=180,end=start+212
 const flow=print(128,512,(g,w,h)=>{
  g.fillStyle='#3d696a';g.fillRect(0,0,w,h)
  for(let i=0;i<900;i++){
   g.fillStyle=pick(['#c7e4e624','#32565a40','#d6e5f412'])
   g.fillRect(rand()*w,rand()*h,5+rand()*48,rand()*2)
  }
 })
 strip('역사물길', [start,end].map(z=>[channelX-.77,channelX+.77,z,0,1,-z/6]),flow,.049,.14,.39,.09)
 strip('연표', [start,end].map(z=>[channelX+.85,channelX+2,z,0,1,-30*(z-start)/212]),dates,.049,.58,.05)
 const font=print(512,256,(g,w,h)=>{
  g.fillStyle='#ede5ce';g.font='50px Georgia,serif';g.textAlign='center'
  for(let i=0;i<10;i++)g.fillText(String(i),32+64*(i%8),Math.floor(i/8)*64+51)
 })
 const letters=[],uv=[]
 for(let i=0;i<630;i++){
  const z=start+(i+.45)*212/630
  const year=String(1392+i)
  for(let j=0;j<4;j++){
   const n=Number(year[j]),x=channelX+.96+j*.092,u=n%8/8,v=1-Math.floor(n/8)/4
   for(const [a,b] of [[0,0],[0,1],[1,1],[1,1],[1,0],[0,0]]){
    letters.push(x+a*.18,.052,z-.087+b*.18);uv.push(u+a/8,v-b/4)
   }
  }
 }
 const labelGeo=new T.BufferGeometry()
 labelGeo.setAttribute('position',new T.Float32BufferAttribute(letters,3))
 labelGeo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
 const labelMesh=new T.Mesh(labelGeo,new T.MeshBasicMaterial({map:font,alphaTest:.27,color:0xa9a598}))
 root.add(labelMesh)
 for(const side of [-1,1])border(channelX+side*.805,.053,(start+end)/2,.09,.05,212,0x85837e)
 for(let z=186;z<end;z+=17){
  for(let j=-2;j<=2;j++)border(channelX,.067,z+j*.49,1.88,.062,.47,0xbab4a7)
 }
 // Column group at the north side of Sejong's pedestal.
 const brass=print(1536,640,(g,w,h)=>{
  g.fillStyle='#b88c5b';g.fillRect(0,0,w,h)
  for(let j=0;j<1500;j++){
   g.fillStyle=pick(['#cca5771a','#55402b09','#b67d4c19'])
   g.beginPath();g.ellipse(rand()*w,rand()*h,10+rand()*50,7+rand()*63,rand(),0,6.29);g.fill()
  }
  const words=['훈 민 정 음','나랏말이 중국과 달라 한자와 서로 통하지 않으므로','백성이 말하고자 하는 바가 있어도','제 뜻을 펴지 못하는 이가 많다','이를 가엾게 여겨 스물여덟 글자를 만드니','누구나 쉽게 익혀 날마다 편히 쓰게 하고자 한다']
  g.textAlign='center'
  words.forEach((line,j)=>{
   g.font=(j===0?'bold 40':'27')+'px serif'
   for(const x of [w*.25,w*.75]){
    const y=105+j*85
    g.fillStyle='#fde2a9';g.fillText(line,x+1,y+2,585)
    g.fillStyle='#6b4327';g.fillText(line,x,y,585)
   }
  })
  grit(g,w,h,26)
 })
 const inscribed=put(new T.CylinderGeometry(.5,.5,1,36,1,true),new T.MeshStandardMaterial({
  map:brass,bumpMap:mobile?null:brass,bumpScale:.12,metalness:.64,roughness:.44
 }))
 for(const side of [-1,1])for(let i=0;i<3;i++){
  const z=313.8+i*5,x=8.61+(z-336.48)*.022+side*4.7
  box(x,.12,z,1.43,.158,1.43,0x979693,.022)
  drum(x,1.93,z,1.04,3.6,1.04,0xb0aea6)
  inscribed(x,2.49,z,1.059,1.39,1.059,0xffffff,.022)
  for(const y of [.24,1.8,3.18])ring(x,y,z,1.07,.042,1.07,0x836441)
 }
 // Garden margins and slatted seats follow the seven terraces in city.js.
 const leaf=print(256,256,(g,w,h)=>{
  g.lineCap='round'
  for(let i=0;i<100;i++){
   const x0=120+(rand()-.5)*93,x1=128+(rand()-.5)*238,y=10+rand()*130
   const v=170+Math.floor(rand()*85)
   g.strokeStyle='#989483';g.fillStyle='rgb('+v+','+v+','+(v-13)+')'
   g.lineWidth=2.5
   g.beginPath();g.moveTo(x0,264);g.quadraticCurveTo(x0+rand()*7,y+54,x1,y);g.stroke()
   for(let j=0;j<7;j++){
    const t=.14+j*.14,xx=x0+t*t*(x1-x0),yy=y+(1-t)*(264-y-60*t)
    g.beginPath();g.ellipse(xx,yy,4,11,(x1-x0)*.007+(j%2-.5)*1.45,0,Math.PI*2);g.fill()
   }
  }
 })
 const flower=print(128,128,(g,w,h)=>{
  for(let i=0;i<33;i++){
   const x=22+rand()*86,y=24+rand()*85
   g.strokeStyle='#70805d';g.lineWidth=2;g.beginPath();g.moveTo(x,y);g.lineTo(64,130);g.stroke()
   g.fillStyle=pick(['#fff2f3','#edded7','#ebebcf','#ffdfdb','#fff'])
   for(let j=0;j<5;j++){
    g.beginPath();g.ellipse(x+Math.sin(j*1.26)*5,y+Math.cos(j*1.26)*5,4,4,0,0,Math.PI*2);g.fill()
   }
   g.fillStyle='#efd286';g.beginPath();g.arc(x,y,3,0,Math.PI*2);g.fill()
  }
 })
 const plants=map=>{
  const geo=new T.PlaneGeometry()
  const n=geo.getAttribute('normal')
  for(let i=0;i<4;i++)n.setXYZ(i,0,1,0)
  const mat=new T.MeshStandardMaterial({map,side:T.DoubleSide,alphaTest:.38,roughness:.91})
  mat.onBeforeCompile=shader=>{
   shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_begin>',
     '#include <normal_fragment_begin>\nnormal *= faceDirection;')
  }
  return put(geo,mat,false)
 }
 const frond=plants(leaf),bouquet=plants(flower)
 function flowerBed(x,z,w,d){
  if(buildingAt(x,z,Math.max(w,d)/2))return
  box(x,.157,z,w,.263,d,0x9d9991)
  border(x,.29,z,w-.2,.016,d-.2,0x544633)
  for(let j=0;j<Math.floor(w*d*(lean?1.45:mobile?2.7:6.5));j++){
   const a=x+(rand()-.5)*(w-.35),b=z+(rand()-.5)*(d-.35),h=.28+rand()*.56
   const tint=pick([0x748437,0x7d9649,0x64763b,0x99a956]),yaw=rand()*6
   for(const turn of [0,Math.PI/2])frond(a,.27+h*.5,b,.74,h,1,tint,yaw+turn)
   if(rand()<.46){
    const color=pick([0xcab976,0xddd5bd,0xbe7896,0xcb727a])
    for(const turn of [0,Math.PI/2])bouquet(a,.24+h*.91,b,.26,.25,1,color,yaw+turn)
   }
  }
 }
 for(let i=0;i<7;i++){
  const z=225+51*i
  for(const dz of [-13,0,13]){
   const b=z+dz
   for(let k=0;k<7;k++)box(-9.19+k*.13,.624,b,.113,.039,4.5,pick([0x9d6a40,0xb27e52,0xa37249,0xb48154]))
   for(const off of [-1.91,0,1.91])steel(-9.17,.76,b+off,.058,.72,.064,0x313332)
   for(let k=0;k<3;k++)box(-9.12,.818+k*.118,b,.05,.102,4.45,0xaa7546)
  }
  for(const s of [-1,1]){
   flowerBed(-14,z+19.4*s,7.55,1.38)
   flowerBed(-9.1,z+6.5*s,1.55,6)
  }
 }
 for(const s of [-1,1]){
  for(let i=0;i<4;i++){
   const z=134.6+12.5*i,x=-2+13*s
   box(x,.24,z,1,.42,8.5,0x98958e)
   for(let j=-3;j<=3;j++)box(x+.142*j,.47,z,.129,.06,8.6,0xad7c53)
  }
  flowerBed(-2+8*s,126.6,9.96,1.24)
 }
 for(let z=135;z<489;z+=22.6){
  if((z<179&&z>151)||Math.abs(z-337)<22)continue
  flowerBed(east(z)-1.91,z,1.51,6.55)
 }
 // SAHEONBU excavation display. Recess is suggested with darker masonry and a low glass rail.
 const rx=-20.7,rz=188.8
 border(rx,.041,rz,13.5,.02,13.8,0x695d4c)
 for(let i=0;i<180;i++){
  const x=rx+(rand()-.5)*12.7,z=rz+(rand()-.5)*13
  foliage(x,.06,z,.14+rand()*.64,rand()*.21,.14+rand()*.6,pick([0x887967,0x968471,0x877c70]),rand()*6)
 }
 for(let j=0;j<4;j++)for(let k=0;k<13;k++){
  const x=rx-5+.74*k,z=rz+4.97-j*2.33
  if(k>7&&j>1)continue
  box(x,.13,z,.71,.20+rand()*.2,.72,pick([0x979084,0xb0a695,0xa9a093,0x83827f]),rand()*.1)
  if(k%5===0)drum(x,.322,z,.69,.287,.69,0xaca79d)
 }
 for(let j=0;j<3;j++)for(let k=0;k<15;k++){
  const a=(k+j*.5)*Math.PI*2/15
  box(rx+3.38+Math.sin(a)*1.15,.155+j*.225,rz-2.5+Math.cos(a)*1.15,.46,.218,.44,pick([0x9c9386,0x807868,0xaba090]),a)
 }
 drum(rx+3.38,.092,rz-2.5,2.07,.083,2.07,0x252821)
 for(const s of [-1,1]){
  for(let i=0;i<9;i++){
   steel(rx+6.75*s,.54,rz-6.9+i*1.725,.058,1,.058,0x646b6d)
   steel(rx-6.75+i*1.6875,.54,rz+6.9*s,.058,1,.058,0x646b6d)
  }
  steel(rx+6.75*s,1.04,rz,.075,.071,13.8,0x4d5252)
  steel(rx,1.04,rz+6.9*s,13.5,.071,.075,0x4d5252)
  windowPane(rx+6.75*s,.55,rz,.029,.93,13.8,0xffffff)
  windowPane(rx,.55,rz+6.9*s,13.5,.93,.029,0xffffff)
 }
 box(rx+4,.77,rz+7.1,2.46,.844,.182,0x373c3b)
 panel(rx+4,.77,rz+7.196,2.38,.795,'사헌부 문터','Saheonbu Gate Site')
 // Myeongnyang fountain. Seven ranks of nineteen jets and two outer arcs.
 const cx=11.97,cz=571.7
 const wet=strip('명량분수',[cz-11.5,cz+11.5].map(z=>[cx-6.37,cx+6.37,z,(cx-6.37)/10,(cx+6.37)/10,-z/10]),slab,.044,.19,.29,.025)
 wet.material.color.setHex(0xa2acac)
 const points=[],attrs=[]
 const disc=put(new T.CylinderGeometry(.5,.5,1,mobile?7:12),metal,false)
 function nozzle(x,z,arc){
  if(!mobile)disc(x,.052,z,.265,.015,.265,0xc4c6c3)
  disc(x,.062,z,.17,.01,.17,0x3e484b)
  if(!mobile)disc(x,.069,z,.064,.01,.064,0x90989a)
  const phase=(z-cz)*.51+(x-cx)*.27
  const droplets=lean?18:mobile?34:107
  for(let k=0;k<droplets;k++){
   points.push(x,.073,z);attrs.push((k+rand())/droplets,phase,rand(),arc)
  }
 }
 for(let j=-9;j<=9;j++)for(let k=-3;k<=3;k++)nozzle(cx+1.24*k,cz+j*1.07,0)
 for(const side of [-1,1])for(let j=-13;j<=13;j++){
  nozzle(cx+side*(5.91-.009*j*j),cz+j*.845,-side)
 }
 const sprays=new T.BufferGeometry()
 sprays.setAttribute('position',new T.Float32BufferAttribute(points,3))
 sprays.setAttribute('jets',new T.Float32BufferAttribute(attrs,4))
 sprays.boundingSphere=new T.Sphere(new T.Vector3(cx,1,cz),15)
 const clock={value:0}
 const water=new T.ShaderMaterial({
  uniforms:{clock},transparent:true,depthWrite:false,
  vertexShader:`
   uniform float clock;
   attribute vec4 jets;
   varying float power;
   void main(){
    float t=fract(clock*(.72+.07*jets.z)+jets.x);
    float wave=.5+.5*sin(clock*1.24+jets.y);
    float lift=4.*t*(1.-t);
    float h=.17+wave*wave*1.72+.38*abs(jets.w);
    float spread=t*t*(.042+.65*jets.z*jets.z);
    float angle=jets.z*87.+jets.x+clock*1.26;
    vec3 p=position+vec3(jets.w*1.43*t+spread*cos(angle),h*lift*(.94+.09*jets.z),spread*sin(angle));
    vec4 v=modelViewMatrix*vec4(p,1.);
    power=(.85-.44*t)*(.66+jets.z*.44)*(1.-smoothstep(88.,170.,-v.z));
    gl_PointSize=clamp((20.+spread*31.)*projectionMatrix[1][1]/max(.1,-v.z),1.,19.);
    gl_Position=projectionMatrix*v;
   }`,
  fragmentShader:`
   varying float power;
   void main(){
    float r=length(gl_PointCoord-.5);
    float a=(1.-smoothstep(.15,.5,r))*power;
    gl_FragColor=vec4(vec3(.68,.91,1.12)+power,a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
   }`
 })
 root.add(new T.Points(sprays,water))
 for(const [list,{geometry,material,cast}] of batch){
  if(!list.length)continue
  const mesh=new T.InstancedMesh(geometry,material,list.length)
  list.forEach(([matrix,color],i)=>{mesh.setMatrixAt(i,matrix);mesh.setColorAt(i,color)})
  mesh.castShadow=cast;mesh.receiveShadow=true;root.add(mesh)
 }
 return elapsed=>{
  clock.value=elapsed
  flow.offset.y=(elapsed*.21)%1
 }
}
