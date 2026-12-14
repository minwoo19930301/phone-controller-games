// A fictional, weathered version of the square. Local X runs along the
// long side of the server's footprint. Crumbs outside it are ankle-height.
import * as T from 'three'
import {scrapBodies} from './traffic.js'
import {mobile,lean} from './quality.mjs'
const {abs,min,max,sin,cos,PI,floor}=Math
const stone=[0xa49886,0xa39789,0x948776,0xb1a995,0x746d60]
const rust=[0x643c29,0x67432e,0x49372c,0x8f5332]
const chips=[...stone,0x625c51,0x69564a,0xa07657,0x504a43,0x4c4743]
const rangeSeed=n=>()=>((n=(Math.imul(1664525,n)+1013904223)>>>0)/4294967296)
const color=hex=>new T.Color(hex)
function surface(size,paint){
 const c=document.createElement('canvas');c.width=c.height=size
 paint(c.getContext('2d'),size,rangeSeed(258))
 const tex=new T.CanvasTexture(c)
 tex.wrapS=tex.wrapT=T.RepeatWrapping
 tex.colorSpace=T.SRGBColorSpace
 tex.anisotropy=mobile?1:4
 return tex
}
// Aggregate, formwork stains and spidering fractures in one repeating tile.
function concrete(g,n,r){
 g.fillStyle='#dcdad6';g.fillRect(0,0,n,n)
 for(let k=4;k<n;k*=2){
  const t=document.createElement('canvas');t.width=t.height=k
  const ctx=t.getContext('2d'),pix=ctx.createImageData(k,k)
  for(let i=0;i<pix.data.length;i+=4){
   const v=r()*255
   pix.data.set([v,v,v,255],i)
  }
  ctx.putImageData(pix,0,0)
  g.globalCompositeOperation='overlay';g.globalAlpha=k===4?.44:.32
  g.drawImage(t,0,0,n,n)
 }
 g.globalCompositeOperation='source-over';g.globalAlpha=1
 const tex=g.getImageData(0,0,n,n),pixels=tex.data
 for(let i=0;i<pixels.length;i+=4){
  const delta=(r()-.5)*46-(r()<.025?r()*95:0)
  for(let j=0;j<3;j++)pixels[i+j]+=delta
 }
 g.putImageData(tex,0,0)
 for(let i=0;i<185;i++){
  const x=r()*n,y=r()*n,h=22+r()*252
  const stain=g.createLinearGradient(0,y,0,y+h)
  stain.addColorStop(0,'#381d0c20');stain.addColorStop(1,'#69443100')
  g.fillStyle=stain;g.fillRect(x,y,r()**4*40+1,h)
 }
 function split(x,y,a,steps,width){
  for(let j=steps;j>0;j--){
   const angle=a+(r()-.5)*1.85,d=3+r()*10
   const u=x+cos(angle)*d,v=y+sin(angle)*d
   g.lineWidth=.5+width*(j/steps)*r()
   g.strokeStyle='#2d271eb0';g.beginPath();g.moveTo(x,y);g.lineTo(u,v);g.stroke()
   if(width>1.5&&r()<.1)split(u,v,angle+(r()-.5)*2,7,1)
   x=u;y=v
  }
 }
 for(let i=0;i<10;i++)split(r()*n,r()*n,r()*PI*2,12+floor(r()*37),1+r()*3.3)
}
function ground(g,n,r){
 const v=g.createRadialGradient(n/2,n/2,0,n/2,n/2,n*.5)
 v.addColorStop(0,'#17100bef');v.addColorStop(.42,'#1f140ec9')
 v.addColorStop(.65,'#38291654');v.addColorStop(1,'#68422500')
 g.fillStyle=v;g.fillRect(0,0,n,n)
 for(let i=0;i<5500;i++){
  const a=r()*PI*2,q=n*.48*r(),x=n*.5+q*cos(a),y=n*.5+q*sin(a)
  g.fillStyle=r()<.6?'#1a141082':'#ac94755c'
  g.fillRect(x,y,1+r()**6*6,.45+r()**4*4)
 }
}

// Separate structural and fine geometry by street section. Each section is
// a handful of draws, regardless of the number of broken blocks in it.
class Batch{
 p=[];c=[];uv=[];idx=[]
 face(v,tint){
  const offset=this.p.length/3
  const a=v[0],b=v[1],d=v[2]
  const ux=b[0]-a[0],uy=b[1]-a[1],uz=b[2]-a[2]
  const vx=d[0]-a[0],vy=d[1]-a[1],vz=d[2]-a[2]
  const nx=abs(uy*vz-uz*vy),ny=abs(uz*vx-ux*vz),nz=abs(ux*vy-uy*vx)
  const t=color(tint)
  for(const [x,y,z] of v){
   const ao=.62+min(1,y*1.39)*.38
   this.p.push(x,y,z);this.c.push(t.r*ao,t.g*ao,t.b*ao)
   this.uv.push((nx>nz?z:x)*.42,(ny>max(nx,nz)?nx>nz?x:z:y)*.42)
  }
  for(let j=1;j<v.length-1;j++)this.idx.push(offset,offset+j,offset+j+1)
 }
 shadow(points){
  const i=this.p.length/3
  for(const p of points)this.p.push(...p)
  this.idx.push(i,i+1,i+2,i,i+2,i+3)
  this.uv.push(0,0,0,1,1,1,1,0)
 }
 finish(mat,parent,cast){
  if(this.p.length===0)return
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(this.p,3))
  if(this.c.length)g.setAttribute('color',mobile?
   new T.BufferAttribute(Uint8Array.from(this.c,c=>Math.round(min(1,c)*255)),3,true):
   new T.Float32BufferAttribute(this.c,3))
  g.setAttribute('uv',new T.Float32BufferAttribute(this.uv,2))
  g.setIndex(this.idx)
  if(this.c.length){
   g.computeVertexNormals()
   if(mobile){
    const normal=Int8Array.from(g.attributes.normal.array,n=>Math.round(n*127))
    g.setAttribute('normal',new T.BufferAttribute(normal,3,true))
   }
  }
  const m=new T.Mesh(g,mat)
  m.receiveShadow=!!this.c.length;m.castShadow=cast
  parent.add(m)
  return g
 }
}

function construct(group,entry,seed,scrap){
 const {x,z,w,d,h,kind}=entry
 const r=rangeSeed(seed),choose=list=>list[floor(r()*list.length)]
 const l=max(w,d),b=min(w,d),sg=r()<.5?-1:1
 function pt(u,y,v){return w>d?[x+sg*u,y,z+sg*v]:[x+sg*v,y,z-sg*u]}
 const {main,detail}=group
 let draw=main
 function face(points,c){draw.face(points.map(a=>pt(...a)),c)}
 function loft(low,top,tint,shade=.78){
  face(top,color(tint).multiplyScalar(1.12))
  for(let i=0;i<low.length;i++){
   const j=(i+1)%low.length
   face([low[i],low[j],top[j],top[i]],color(tint).multiplyScalar(shade+(1-shade)*r()))
  }
 }
 function box(u,y,v,length,height,width,tint,a=0,tilt=0){
  const make=dy=>[[-1,-1],[-1,1],[1,1],[1,-1]].map(([i,j])=>{
   const dx=i*length/2,dz=j*width/2
   return [u+cos(a)*dx+sin(a)*dz,y+dy+tilt*dx,v+cos(a)*dz-sin(a)*dx]
  })
  loft(make(-height/2),make(height/2),tint,.94)
 }
 // Asymmetric chamfers and a fractured crown break the silhouette.
 function block(u,y,v,length,height,width,tint,wear,tilt=0){
  const sx=length/2,sz=width/2,k=min(sx,sz)*wear
  const ring=(dy,rough)=>[[-sx,-sz+k],[-sx,sz-k],[-sx+k,sz],[sx-k,sz],[sx,sz-k],[sx,-sz+k],[sx-k,-sz],[-sx+k,-sz]].map(([i,j])=>[
   u+i+(r()-.5)*k*.55,y+dy+tilt*i-r()*rough,v+j+(r()-.5)*k*.52
  ])
  loft(ring(0,0),ring(height,min(height*.38,k*.91)),tint,.81)
 }
 function rod(u,y,v,length,tilt){
  const q=.015,angle=tilt+(r()-.5)*.48
  const tint=choose(rust)
  const ring=(up,x)=>[[-q,-q],[-q,q],[q,q],[q,-q]].map(([dx,dz])=>[u+dx+x,y+up,v+dz])
  loft(ring(0,0),ring(length*.65,0),tint)
  loft(ring(length*.65,0),ring(length,angle*length),tint)
 }
 // Keep each phone obstacle on its original pivot and footprint. Large
 // planes and a broken cap replace hundreds of tiny facing bricks.
 function lowWall(){
  const cap=h*.29,n=max(2,Math.round(l/1.13)),pitch=l/n
  block(0,0,0,l,h-cap,b,choose(stone),.13)
  for(let i=0;i<n;i++){
   const u=-l/2+(i+.5)*pitch
   block(u,h-cap-.025,0,pitch-.025,i===0?cap*.54:cap,b,choose(stone),.24,(r()-.5)*.09)
  }
  for(const s of [-1,1])box(0,h-cap-.03,s*b*.5,l-.14,.053,.018,0x615a4f)
 }
 function lowWreck(){
  const paint=choose([0x9d8d7e,0x716e63,0x984e30,0x5e6c70])
  box(0,h*.42,0,l*.97,h*.69,b*.83,paint,0,-.025)
  box(.11,h*.51,-b*.33,l*.62,h*.82,b*.28,0x323638)
  box(.07,h*.52,-b*.464,l*.55,h*.73,.092,paint)
  box(0,h*.49,b*.42,l*.94,h*.58,.14,0x292629)
  for(const u of [-1.48,1.43])for(const y of [.4,h-.4]){
   const ring=(radius,z)=>Array.from({length:8},(_,i)=>[u+cos(i*PI/4)*radius,y+sin(i*PI/4)*radius,z])
   loft(ring(.343,b*.36),ring(.343,b*.493),0x252321)
   face(ring(.167,b*.496),0x6d635c)
  }
  for(const y of [.31,h-.31])box(0,y,b*.459,2.37,.092,.047,choose(rust))
 }
 function brickwork(){
  const courses=4+floor(r()*2),rise=h/courses
  const lean=r()<.5?1:-1
  for(let row=0;row<courses;row++){
   const count=Math.round(l/(.98+r()*.54)),pitch=l/count
   for(let i=0;i<count;i++){
    const last=row===courses-1,edge=(lean>0?i:count-1-i)/count
    const fractured=last&&edge<.5
    const ht=rise*(fractured?.37+r()*.58:1.03)
    block(-l/2+(i+.5)*pitch,row*rise,0,pitch-.012,ht,b,choose(stone),last?.35:.123,last?(r()-.5)*.083:0)
   }
  }
  // Dark, recessed mortar.
  box(0,(h-rise)/2,0,l-.1,h-rise,b-.113,0x4c463c)
 }
 function slab(){
  const slope=(r()<.5?1:-1)*.14
  const height=h-.11
  block(0,0,0,l,height*.67,b,choose(stone),.14)
  block(0,height*.55,0,l*.99,height*.43,b*.975,0xa29f97,.27,slope)
  for(let i=0;i<(mobile?2:6);i++){
   const u=(r()-.5)*l*.87,len=.3+r()*.47
   rod(u,height*.92+u*slope,r()*.35,len,.024)
  }
  if(mobile)return
  draw=detail
  for(const side of [-1,1])for(let j=0;j<3;j++){
   const u=(r()-.5)*l*.85
   box(u,.61,side*b*.496,.022,1.14,.018,0x524637)
  }
 }
 function barricade(){
  const c=choose([0x89877e,0x938572,0x777a74])
  block(0,0,0,l,h*.43,b,c,.13)
  const pitch=l/3
  for(let i=-1;i<=1;i++){
   const top=h*.64*(.9+.1*r())
   block(i*pitch,h*.35,0,pitch-.02,top,b*.76,choose(stone),.16)
  }
  for(const s of [-1,1]){
   const z=s*b*.395,y=h*.68
   box(0,y,z,l-.04,.43,.038,0x292a26)
   // Worn diagonal yellow warning paint over the retaining panel.
   for(let u=-l/2+.09;u<l/2-.48;u+=.55){
    const t=z+s*.024
    face([[u,y-.208,t],[u+.265,y-.208,t],[u+.49,y+.208,t],[u+.225,y+.208,t]],choose([0xd99e39,0xeebe56,0xf2b337]))
   }
   if(mobile)continue
   draw=detail
   for(let i=0;i<35;i++)box((r()-.5)*(l-.18),y+(r()-.5)*.38,z+s*.026,.02+r()*.105,.003+r()*.017,.007,c)
   draw=main
  }
 }
 // A burned delivery van. The cargo panels are ribbed and the wheels,
 // bent frame and dark cabin distinguish it from the usable sports cars.
 function rolled(){
  const model=choose(scrap),roll=sg*(1.47+.28*r())
  const tint=choose([0xa8aca2,0xa15a2e,0x754d42,0x647478])
  const paint=model.name==='taxi'?0xc46b32:tint
  const pitch=r()*.14-.07
  // Bend the nose, sink the roof at one corner, and roll the shell onto
  // either flank. Rebatch triangles with the same soot and stone material.
  for(const mesh of model.children){
   if(mesh.name==='Signs')continue
   const pos=mesh.geometry.attributes.position
   const body=mesh.name==='Body'
   const surface=body?paint:mesh.name==='Brightwork'?0x696156:mesh.name==='Windows'?0x1c2424:0x282627
   for(let i=0;i<pos.count;i+=3){
    const points=[]
    for(let j=i;j<i+3;j++){
     const u=-pos.getZ(j),v=pos.getX(j),height=pos.getY(j)
     const bent=max(0,u-1.46),crush=max(0,height-.85)*max(0,.68-v*sg)
     const dy=height-.76-.4*crush+.15*bent*sin(4*v)
     const side=v*cos(roll)-dy*sin(roll)
     points.push([u-.23*bent*bent+.07*v, .942+v*sin(roll)+dy*cos(roll),side+u*pitch])
    }
    const heat=points[0][0]>1.3?.51:1
    face(points,color(surface).multiplyScalar((.83+r()*.23)*heat))
   }
  }
  box(0,.94,sg*.51,4.14,1.52,.25,0x201d1c)
  for(const y of [.35,1.57])box(0,y,sg*.65,3.4,.1,.09,choose(rust))
  for(const u of [-1.43,1.4])box(u,.92,sg*.62,.16,1.67,.12,0x4d473e)
  box(.15,.74,sg*.67,2.34,.14,.15,0x776559)
  box(-1.53,.79,sg*.69,.72,.37,.23,0x574e40)
 }
 function wreck(){
  const paint=choose([0xaba89d,0x718586,0xaa7146,0x557075,0xa49f8e])
  const trim=0x332f2b,coal=0x221f1d,glass=0x253339
  const nose=l*.5,tail=-nose,cab=nose-1.89,half=b*.465
  box(0,.54,0,l-.18,.39,b*.84,trim)
  box((tail+cab)/2,1.385,0,cab-tail-.09,1.68,b*.96,paint)
  box(cab+.88,.874,0,1.79,.73,b*.9,paint)
  box(cab+.658,1.55,0,1.35,.72,b*.874,glass)
  box(cab+.675,1.93,0,1.47,.099,b*.94,paint,.006,-.022)
  for(const s of [-1,1]){
   const panel=s*b*.488
   box(cab+.07,1.55,half*s,.16,.78,.055,trim)
   box(cab+1.31,1.55,half*s,.105,.78,.055,paint)
   box(cab+1.75,.77,s*.74,.14,.2,.3,s<0?0x665747:0xcab998)
   box(tail+.12,.57,s*.884,.19,.28,.15,0x692b21)
   for(const wheel of [tail+1,cab+1.05]){
    const sides=mobile?8:14
    const ring=(radius,z)=>Array.from({length:sides},(_,i)=>{
     const q=i*PI*2/sides
     return [wheel+radius*cos(q),max(.027,.36+radius*sin(q)),z*s]
    })
    loft(ring(.392,half-.18),ring(.392,half+.094),coal)
    loft(ring(.227,half+.086),ring(.227,half+.108),0x6b5546)
    loft(ring(.079,half+.11),ring(.079,half+.119),trim)
   }
   if(mobile)continue
   draw=detail
   for(let j=0;j<15;j++){
    const u=tail+.14+j*.208
    box(u,1.42,panel,.063,1.47,.045,j>10?0x5d5246:paint)
   }
   box((tail+cab)/2,.71,panel,cab-tail,.105,.062,trim)
   box((tail+cab)/2,1.265,panel+s*.033,cab-tail,.233,.022,choose(rust))
   box(cab+.23,1.097,s*half,.24,.054,.052,coal)
   box(cab+1.18,1.49,s*(half+.07),.088,.22,.139,trim)
   for(let j=0;j<9;j++){
    const u=cab+.24+r()*.93
    const z=half*s
    face([[u-.12,1.86,z],[u+.12,1.86,z],[u,1.58+r()*.22,z]],0x121618)
   }
   draw=main
  }
  box(nose-.065,.49,0,.14,.224,b*.934,trim,0,.14)
  box(nose-.091,.856,0,.053,.37,1.01,coal)
  box(nose-.264,1.246,0,.6,.068,b*.834,choose(rust),-.018,-.22)
  if(mobile)return
  draw=detail
  for(let j=0;j<4;j++)box(nose-.04,.744+j*.071,0,.047,.029,.94,0x6e6355)
  for(const s of [-1,1]){
   box(tail+.025,1.41,s*.61,.081,1.44,.046,trim)
   box(tail+.014,1.04,s*.52,.095,.042,.28,0x7a6651)
  }
 }
 if(kind==='wall')mobile?lowWall():brickwork()
 else if(kind==='slab')slab()
 else if(kind==='wreck')entry.tipped?(mobile?lowWreck():rolled()):wreck()
 else barricade()
 if(!mobile)draw=detail
 // Scatter broken paving near the foot of the structure, then trail off
 // to smaller fragments. The edges remain traversable.
 for(let i=0;i<(lean?3:mobile?6:39);i++){
  const end=i%5===0,side=r()<.5?-1:1,q=r()**2
  const u=end?side*(l/2+.83*q):(r()-.5)*(l+.68)
  const v=end?(r()-.5)*b:side*(b/2+q*1.94)
  const k=(.08+r()**2*.4)*(1-.74*q)
  const y=.018+r()*.036
  const col=choose(chips)
  const a=r()*PI
  const rock=(size,dy)=>Array.from({length:5},(_,j)=>{
   const t=a+j*PI*.4,w=(.58+r()*.45)*size
   return [u+cos(t)*w,y+dy*(.7+.38*r()),v+sin(t)*w*.7]
  })
  loft(rock(k,0),rock(k*.61,k*.6),col,.65)
 }
 for(let i=0;i<(mobile?0:8);i++){
  const u=l*(r()-.5),v=(b*.5+1.2*r())*(i%2===0?-1:1)
  box(u,.067,v,.16+r()*.42,.065+r()*.125,.12+r()*.21,choose(chips),r()*PI,(r()-.5)*.41)
 }
 const a=l*.86+1.33,c=b*.99+1.54
 // Torn material and dry grass accumulate at the seams of the ruins.
 if(!mobile&&kind!=='wreck'){
  for(let cl=0;cl<5;cl++){
   const u=(r()-.5)*l,v=(r()<.5?-1:1)*(b*.5+r()*.53)
   for(let j=0;j<13;j++){
    const q=u+r()*.32-.16,z=v+r()*.22-.11
    const height=.12+r()*.35
    face([[q-.024,.03,z],[q+.025,.026,z],[q+(r()-.54)*.38,height,z+(r()-.5)*.32]],
      choose([0x8c8752,0x797643,0xb7a268,0x6a703c,0xc1ae79]))
   }
  }
 }
 for(let i=0;i<(mobile?0:7);i++){
  const u=(r()-.5)*l*1.32,v=(r()<.5?-1:1)*(b*.5+.52+r()*2.54)
  const length=.05+r()*.19
  box(u,.043,v,length,.009,length*.71,choose([0xab9d88,0x655441,0x6e5942,0xb8b39f]),r()*PI,.068)
 }
 group.contact.shadow([pt(-a,.041,-c),pt(-a,.041,c),pt(a,.041,c),pt(a,.041,-c)])
}

// Billows are built from a single soft density map. World positions are
// shared by the display, phone and individual broadcast cameras.
function dust(scene,anchors){
 const cloud=surface(256,(g,size,r)=>{
  for(let i=0;i<148;i++){
   const q=r()*PI*2,v=r()*.3*size
   const x=128+v*cos(q),y=128+v*sin(q),s=16+38*r()
   const grad=g.createRadialGradient(x,y,0,x,y,s)
   grad.addColorStop(0,'#ffffff50');grad.addColorStop(.46,'#ffffff1d');grad.addColorStop(1,'#ffffff00')
   g.fillStyle=grad;g.fillRect(x-s,y-s,s*2,s*2)
  }
 })
 const r=rangeSeed(628),plumes=[]
 if(mobile)return drift(scene,anchors,cloud,r)
 for(const anchor of anchors){
  const {x,z}=anchor
  const root=new T.Group();root.position.set(x,0,z);scene.add(root)
  const dark=r()<.54
  for(let i=0;i<6;i++){
   const m=new T.SpriteMaterial({map:cloud,depthWrite:false,transparent:true,color:dark?0x4f4945:0x847668})
   const puff=new T.Sprite(m)
   root.add(puff)
  }
  plumes.push({root,anchor,phase:r(),pace:.042+.023*r(),height:9+r()*12})
 }
 function update(t,sun){
  for(const {root,anchor,phase,pace,height} of plumes){
   root.position.set(anchor.x,anchor.y||0,anchor.z)
   for(const [i,o] of root.children.entries()){
    const k=(phase+i/6+t*pace)%1
    const size=1.9+10*k
    o.position.set(k*k*5+sin(t*.37+i)*k,1.48+height*k,cos(t*.43+i)*k)
    o.scale.set(size,size*1.34,1)
    o.material.opacity=(.49-.32*k)*(1-k*k)*min(1,k*11)*min(1,.45+sun*.32)
    o.material.rotation=k*2+i*4
   }
  }
 }
 function follow(p,far,feed){
  for(const {root} of plumes){
   const d=root.position.distanceTo(p)
   root.visible=!far&&d>6&&d<(feed?77:178)
  }
 }
 return {update,follow}
}

// Billboards share one translucent draw. Their positions still track
// raised or relocated wrecks. Each camera gets its own distance test.
function drift(scene,anchors,map,r){
 const plumes=anchors.map(p=>({p,phase:r(),pace:.042+.023*r(),h:9+r()*12,dark:r()<.54}))
 const count=lean?3:4,g=new T.PlaneGeometry(),unit=new T.Object3D(),tint=new T.Color()
 const m=new T.MeshBasicMaterial({map,transparent:true,depthWrite:false})
 m.onBeforeCompile=shader=>{
  shader.vertexShader='varying float fade;\n'+shader.vertexShader
   .replace('#include <project_vertex>',`
    vec4 mvPosition=modelViewMatrix*vec4(instanceMatrix[3].xyz,1.);
    mvPosition.xy+=position.xy*instanceMatrix[0][0]*vec2(1.,1.34);
    float dist=length(mvPosition.xyz);
    fade=instanceMatrix[1][1]*smoothstep(5.,13.,dist)*(1.-smoothstep(72.,136.,dist));
    gl_Position=projectionMatrix*mvPosition;
   `)
  shader.fragmentShader='varying float fade;\n'+shader.fragmentShader
   .replace('#include <map_fragment>','#include <map_fragment>\n diffuseColor.a*=fade;')
 }
 const mesh=new T.InstancedMesh(g,m,count*anchors.length)
 mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
 for(const [i,{dark}] of plumes.entries()){
  tint.setHex(dark?0x4f4945:0x847668)
  for(let j=0;j<count;j++)mesh.setColorAt(i*count+j,tint)
 }
 mesh.frustumCulled=false;mesh.visible=false
 scene.add(mesh)
 return {
  update(t,sun){
   let i=0
   for(const {p,phase,pace,h} of plumes){
    for(let j=0;j<count;j++){
     const k=(phase+j/count+t*pace)%1
     unit.position.set(p.x+k*k*5+sin(t*.37+j)*k,(p.y||0)+1.48+h*k,p.z+cos(t*.43+j)*k)
     unit.scale.set(1.9+10*k,(.61-.32*k)*(1-k*k)*min(1,k*11)*min(1,.45+sun*.32),1)
     unit.updateMatrix();mesh.setMatrixAt(i++,unit.matrix)
    }
   }
   mesh.instanceMatrix.needsUpdate=true
  },
  follow(p,far){mesh.visible=!far}
 }
}

export function ruins(scene,cover){
 const tile=surface(mobile?256:512,concrete)
 const masonry=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,
  map:tile,bumpMap:mobile?null:tile,bumpScale:.033,roughness:.93})
 const gravel=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide,map:tile})
 const shadow=new T.MeshBasicMaterial({map:surface(mobile?128:256,ground),transparent:true,
  opacity:.89,depthWrite:false,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1})
 const sections=new Map(),scrap=mobile?[]:scrapBodies()
 const positions=cover.map(o=>({...o})),pieces=[]
 const parts=['main','detail','contact']
 for(const entry of positions){
  const key=floor(entry.z/60)
  if(!sections.has(key))sections.set(key,{main:new Batch(),detail:new Batch(),contact:new Batch()})
  const section=sections.get(key),from=parts.map(k=>section[k].p.length)
  construct(section,entry,Math.round(entry.x*317+entry.z*1093),scrap)
  pieces.push({section,from,to:parts.map(k=>section[k].p.length)})
 }
 const tiles=[]
 for(const [key,batch] of sections){
  const detail=new T.Group(),main=new T.Group()
  const geometry=[batch.main.finish(masonry,main,true),batch.detail.finish(gravel,detail,false),batch.contact.finish(shadow,main,false)]
  // Retain just the typed GPU buffers, never duplicate the construction arrays.
  for(const key of parts)delete batch[key]
  batch.geometry=geometry
  main.name='잔해 '+key;main.add(detail);scene.add(main)
  tiles.push({main,detail,z:key*60+30,batch})
 }
 for(const car of scrap)for(const m of car.children){
  m.geometry.dispose();m.material.map?.dispose();m.material.dispose()
 }
 // Move only the indexed piece inside its original render batch. A piece
 // may cross a section boundary while being carried, so extend that tile.
 function sync(next){
  if(!next)return
  let moved=false
  for(let i=0;i<positions.length;i++){
   const a=positions[i],b=next[i]
   if(!b)continue
   const dx=b.x-a.x,dy=(b.y||0)-(a.y||0),dz=b.z-a.z
   if(!dx&&!dy&&!dz)continue
   moved=true
   const {section,from,to}=pieces[i]
   for(let j=0;j<parts.length;j++){
    const g=section.geometry[j]
    if(!g||to[j]===from[j])continue
    const attr=g.attributes.position
    for(let k=from[j];k<to[j];k+=3){
     attr.array[k]+=dx;attr.array[k+1]+=dy;attr.array[k+2]+=dz
    }
    // Hidden sectors may not upload for many seconds. Bound pending ranges.
    if(attr.updateRanges.length>=16){
     attr.clearUpdateRanges()
     attr.addUpdateRange(0,attr.array.length)
    }
    attr.addUpdateRange(from[j],to[j]-from[j])
    attr.needsUpdate=true
    g.boundingSphere=null;g.boundingBox=null
   }
   Object.assign(a,{x:b.x,y:b.y||0,z:b.z})
  }
  if(moved){
   for(const {batch} of tiles)batch.extra=0
   positions.forEach(({z},i)=>{
    const {section}=pieces[i]
    section.extra=max(section.extra,abs(z-section.center)-30)
   })
  }
 }
 for(const tile of tiles)tile.batch.center=tile.z
 const plumes=dust(scene,[...positions.filter(b=>b.kind==='wreck'),{x:-21,z:45},{x:31,z:48}])
 return {
  sync,update:plumes.update,
  follow(camera,far,feed,scoped=false){
   const p=camera.position
   for(const t of tiles){
    const distance=abs(t.z-p.z)-(t.batch.extra||0)
    t.main.visible=far||distance<(scoped?300:feed?115:232)
    t.detail.visible=!far&&distance<(scoped?165:feed?53:95)
   }
   plumes.follow(p,far,feed)
  }
 }
}
