import * as T from 'three'
import {LEN} from './drive.js'

// A distant, continuous ridgeline. Each strip shares its seam and uses the
// slope to mix tree cover with sunlit rock and patches of late snow.
function highlands(){
 const positions=[],colors=[],indices=[]
 const gravel=new T.Color(0x726963),trees=new T.Color(0x21382f),snow=new T.Color(0xf6efe3)
 const n=480,rings=46
 for(let j=0;j<=rings;j++)for(let i=0;i<=n;i++){
  const a=(i%n)/n*Math.PI*2,u=j/rings
  const texture=Math.sin(a*17+2*u)*16+Math.sin(a*29-u*8)*15+Math.sin(a*83+u*8)*7+Math.cos(a*197-u*27)*6
  const peak=.7+.18*Math.sin(5*a)+.11*Math.cos(13*a)+.07*Math.cos(21*a)
  const range=855+u*880+72*Math.sin(4*a)
  const ridge=Math.max(0,1-Math.abs(u-.7-.08*Math.sin(9*a))/.49)
  const h=-38+ridge*(445*peak+texture*1.6)+texture*.7
  positions.push(320+range*Math.sin(a),h,range*Math.cos(a))
  const color=trees.clone().lerp(gravel,T.MathUtils.smoothstep(h+texture,45,230))
  color.lerp(snow,T.MathUtils.smoothstep(h+texture*1.2,275,342)).multiplyScalar(1+texture*.008)
  colors.push(...color.toArray())
  const v=j*(n+1)+i
  if(i&&j)indices.push(v-1,v,v-n-2,v-n-2,v,v-n-1)
 }
 const geometry=new T.BufferGeometry()
 geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
 geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
 geometry.setIndex(indices);geometry.computeVertexNormals()
 return new T.Mesh(geometry,new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:1}))
}

function skyDome(night){
 const geometry=new T.SphereGeometry(1950,36,20)
 const material=new T.ShaderMaterial({
  side:T.BackSide,depthWrite:false,uniforms:{night:{value:night}},
  vertexShader:`varying vec3 ray;
  void main(){
   ray=(modelMatrix*vec4(position,1.)).xyz-cameraPosition;
   gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
   gl_Position.z=gl_Position.w*.999999;
  }`,
  fragmentShader:`varying vec3 ray;
  uniform bool night;
  void main(){
   vec3 d=normalize(ray);
   float h=smoothstep(.0,.48,d.y);
   vec3 warm=mix(vec3(1.35,.68,.32),vec3(.18,.35,.56),h);
   vec3 blue=mix(vec3(.072,.115,.23),vec3(.002,.006,.028),h);
   float radius=length(d-normalize(vec3(-.29,.23,-1.)));
   vec3 color=night?blue:warm;
   color+=(night?vec3(.23,.38,.75):vec3(1.,.69,.28))*(exp(-radius*7.)+3.*(1.-smoothstep(.028,.03,radius)));
   gl_FragColor=vec4(color,1.);
   #include <tonemapping_fragment>
   #include <colorspace_fragment>
  }`
 })
 const dome=new T.Mesh(geometry,material);dome.position.x=300;dome.renderOrder=-1
 return dome
}

// Build broad strips from the same road frames that the race samples. In
// particular, the kerbs and joins of the last corner have no timing seam.
export function landscape(id,road,tx){
 const night=id==='harbor',root=new T.Group()
 const lit=(color,options={})=>new T.MeshStandardMaterial({color,roughness:.8,...options})
 const flat=color=>new T.MeshBasicMaterial({color,toneMapped:false})
 const point=(p,d,h)=>[p.x+Math.cos(p.yaw)*d,p.z+h,-p.y+Math.sin(p.yaw)*d]
 function mesh(g,m){
  const o=new T.Mesh(g,m)
  o.receiveShadow=true;root.add(o)
  return o
 }
 function strip(x1,h1,x2,h2,mat,repeat=1,step=3,alternating=false){
  const pos=[],uv=[],indices=[],n=Math.ceil(LEN/step)
  for(let i=0;i<=n;i++){
   const d=LEN*i/n,f=road.at(d),a=i*2
   pos.push(...point(f,x1,h1),...point(f,x2,h2))
   uv.push(x1/repeat,d/repeat,x2/repeat,d/repeat)
   if(i&&(!alternating||i%2))indices.push(a-2,a-1,a,a,a-1,a+1)
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  g.setIndex(indices);g.computeVertexNormals()
  return mesh(g,mat)
 }
 root.add(skyDome(night))
 const w=road.at(0).w
 const asphalt=lit(0xffffff,{map:tx.Asphalt,normalMap:tx.AsphaltNormal,normalScale:new T.Vector2(.43,.43),roughness:night?.43:.8})
 asphalt.color.setScalar(night?2.9:3.8)
 strip(-w,0,w,0,asphalt,7)
 const line=lit(0xfff9dc),kerb=lit(night?0x168499:0xd64028),stripe=flat(night?0x5efffd:0xffde5f)
 const verge=lit(night?0x8da0a6:0xa7b86b,{map:night?tx.Concrete:tx.Grass})
 const barrier=lit(0x92a4af,{map:tx.Concrete,side:T.DoubleSide})
 for(const s of [-1,1]){
  const band=(d1,d2,h,m,repeat=1,step=3,skip=false)=>strip(s>0?d1:-d2,h,s>0?d2:-d1,h,m,repeat,step,skip)
  band(w-.22,w,.022,line)
  band(w,w+.95,.035,kerb)
  band(w,w+.95,.049,line,1,3,true)
  band(w+.95,night?32:60,-.08,verge,9)
  band(w+1,w+1.28,.008,stripe)
  band(w-2.7,w-2.59,.018,line,1,9,true)
  const edge=night?14:16
  strip(s*edge,-.12,s*edge,.78,barrier,4)
  band(edge-.22,edge+.22,.8,barrier)
  strip(s*(edge-.05),.55,s*(edge-.05),.7,new T.MeshBasicMaterial({color:night?0x54eafd:0xe04719,side:T.DoubleSide}),1,4,true)
 }
 let seed=night?1024:1025
 const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
 const cube=new T.BoxGeometry()
 function batch(geom,mat,instances,shade=false){
  const o=new T.InstancedMesh(geom,mat,instances.length),t=new T.Object3D()
  instances.forEach(([xyz,sx,sy,sz,ry=0,color],i)=>{
   t.position.set(...xyz);t.rotation.y=ry;t.scale.set(sx,sy,sz);t.updateMatrix()
   o.setMatrixAt(i,t.matrix)
   if(color)o.setColorAt(i,new T.Color(color))
  })
  o.castShadow=o.receiveShadow=shade
  root.add(o)
 }
 const white=[],black=[],pools=[]
 for(let a=0;a<20;a++)for(let b=0;b<3;b++){
  const block=[[(a-9.5)*w/10,.012,(b-1)*.7],w/10,.02,.7]
  ;((a+b)%2?white:black).push(block)
 }
 const beams=[],amber=[],posts=[],trunks=[]
 for(let d=0;d<LEN;d+=night?32:64){
  const f=road.at(d)
  for(const s of [-1,1]){
   if(d<90||d>LEN-100)continue
   posts.push([point(f,s*15.1,4.1),.21,8.6,.21,-f.yaw])
   beams.push([point(f,s*13.6,8.36),3.4,.13,.24,-f.yaw])
   white.push([point(f,s*12.45,8.24),1.4,.17,.68,-f.yaw])
   if(night)pools.push([point(f,s*7,.024),17,.01,22,-f.yaw])
   amber.push([point(f,s*13.72,1.1),.4,1,.4,-f.yaw])
  }
 }
 batch(cube,flat(0xfffbe4),white)
 batch(cube,flat(0x1b252d),black)
 batch(cube,lit(0x485768),posts,true)
 batch(cube,lit(0x6c787e),beams)
 batch(cube,flat(0xff8231),amber)
 const terrain=mesh(new T.PlaneGeometry(4800,4800),night?lit(0x12455e,{metalness:.72,roughness:.17}):lit(0x475530,{map:tx.Grass}))
 terrain.position.set(350,-3,0);terrain.rotation.x=-Math.PI/2
 const distant=(x,z,min)=>!road.p.some((p,i)=>i%5===0&&Math.abs(p.x-x)<min&&Math.abs(p.y+z)<min)
 if(night){
  const halo=document.createElement('canvas');halo.width=halo.height=128
  const ctx=halo.getContext('2d'),glow=ctx.createRadialGradient(64,64,0,64,64,64)
  glow.addColorStop(0,'#6cbfff46');glow.addColorStop(.65,'#418deb1b');glow.addColorStop(1,'#4089ff00')
  ctx.fillStyle=glow;ctx.fillRect(0,0,128,128)
  batch(new T.PlaneGeometry().rotateX(-Math.PI/2),new T.MeshBasicMaterial({
   map:new T.CanvasTexture(halo),blending:T.AdditiveBlending,transparent:true,depthWrite:false
  }),pools)
  // Glass façades with individually lit windows and rooftop beacons.
  const canvas=document.createElement('canvas');canvas.width=256;canvas.height=512
  const c=canvas.getContext('2d')
  c.fillStyle='#091527';c.fillRect(0,0,256,512)
  for(let j=0;j<512;j+=12){
   c.fillStyle='#1f3248';c.fillRect(0,j,256,1)
   for(let i=0;i<256;i+=12){
    c.fillStyle=random()<.64?'#182d43':random()>.5?'#6caccb':'#f2bd77'
    c.fillRect(i+2,j+3,8,6)
   }
  }
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace
  const city=[],caps=[],beacons=[]
  for(let i=0;i<330;i++){
   const x=random()*1950-560,z=random()*1970-970
   if(!distant(x,z,94))continue
   const h=30+random()**2*206,w=18+random()*34
   city.push([[x,h/2-4,z],w,h,w])
   caps.push([[x,h-4,z],w+.3,1.15,w+.3,0,random()<.5?0x2c8aaf:0xf98157])
   beacons.push([[x,h-2,z],1.2,3.5,1.2])
  }
  batch(cube,new T.MeshBasicMaterial({map,toneMapped:false}),city)
  batch(cube,flat(0xffffff),caps)
  batch(cube,flat(0xff493b),beacons)
  const pylons=[],cables=[]
  for(let d=130;d<=360;d+=100){
   const f=road.at(d)
   pylons.push([point(f,0,26),34,1,1.5,-f.yaw])
   for(const s of [-1,1]){
    pylons.push([point(f,s*16,17),2,37,2,-f.yaw])
    for(let j=-4;j<=4;j++)if(j){
     const ends=[point(f,s*15.8,33),point(road.at(d+10*j),s*15.8,.75)].map(v=>new T.Vector3(...v))
     cables.push(...ends)
    }
   }
  }
  batch(cube,lit(0xa1b8d0,{emissive:0x28446a}),pylons,true)
  root.add(new T.LineSegments(new T.BufferGeometry().setFromPoints(cables),new T.LineBasicMaterial({color:0x8bd4ff})))
 }else{
  const trees=[],rock=[]
  root.add(highlands())
  for(let d=100;d<LEN-106;d+=4.5){
   const p=road.at(d)
   for(const s of [-1,1]){
    const offset=s*(18+random()*39),h=7+random()*15
    const [x,y,z]=point(p,offset,h*.4)
    if(!distant(x,z,15))continue
    if(d%33<10&&distant(x,z,33))rock.push([[x,p.z-5,z],8+random()*10,7+random()*9,12,random()*6])
    trunks.push([[x,y,z],.47,h,.46])
    trees.push([[x,y+h*.2,z],h*.27,h*.95,1,random()*Math.PI,random()>.5?0x99bd82:0x557b59])
   }
  }
  batch(cube,lit(0x352516),trunks)
  batch(new T.DodecahedronGeometry(1,1),lit(0x60594c,{map:tx.Gravel}),rock,true)
  const pine=new T.MeshBasicMaterial({map:tx.Pine,alphaTest:.36,side:T.DoubleSide})
  batch(new T.PlaneGeometry(),pine,trees)
  batch(new T.PlaneGeometry(),pine,trees.map(([p,a,b,c,r,color])=>[p,a,b,c,r+Math.PI/2,color]))
 }
 return root
}
