import {aerial} from './aerial.js'
import * as T from 'three'
import {makeRelic} from './relics.js'
import {gear} from './shell.js'
import {isItem} from './powers.mjs'
import {powerModel,posePower,cargoBalloon} from './power-pickups.js'
import {GEAR} from './arena.mjs'
import {lean,mobile,phone} from './quality.mjs'

const vec=(x,y,z)=>new T.Vector3(x,y,z)
const unit=new T.Object3D()
const matrix=(x,y,z,w,h,d,a=0)=>{
 unit.position.set(x,y,z);unit.scale.set(w,h,d);unit.rotation.set(0,a,0);unit.updateMatrix();return unit.matrix
}
export function glyph(type,color){
 const c=document.createElement('canvas');c.width=c.height=lean?80:mobile?112:160
 const g=c.getContext('2d')
 if(mobile)g.scale(c.width/160,c.height/160)
 g.translate(80,80)
 const special=isItem(type)
 g.fillStyle=special?'#13162a':'#061718';g.beginPath()
 if(special){
  for(let i=0;i<6;i++)g.lineTo(75*sin(i*PI/3),75*cos(i*PI/3))
  g.closePath()
 }else g.arc(0,0,72,0,Math.PI*2)
 g.fill();g.lineWidth=special?8:6;g.strokeStyle=color;g.stroke()
 if(special){
  g.lineWidth=4;g.strokeStyle='#ffdf89'
  for(const side of [-1,1]){
   g.beginPath();g.moveTo(-19,side*62);g.lineTo(0,side*73);g.lineTo(19,side*62);g.stroke()
  }
  g.strokeStyle=color
 }
 g.lineCap=g.lineJoin='round';g.lineWidth=2;g.scale(4.3,4.3);g.translate(-12,-12)
 g.stroke(new Path2D(gear[type][2]))
 const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace
 return map
}
function cases(scene){
 const box=new T.BoxGeometry()
 const dark=new T.MeshStandardMaterial({metalness:.6,roughness:.41})
 const wall=new T.MeshStandardMaterial({roughness:.75,metalness:.22})
 const lit=new T.MeshBasicMaterial({toneMapped:false})
 const batches=new Map()
 function batch(m,n){
  const mesh=new T.InstancedMesh(box,m,n)
  mesh.frustumCulled=false;mesh.count=0
  mesh.castShadow=m===wall;mesh.receiveShadow=m!==lit
  batches.set(m,mesh);scene.add(mesh)
 }
 batch(wall,180);batch(dark,540);batch(lit,540)
 function boxAt(m,col,...args){
  const mesh=batches.get(m)
  if(mesh.count>=mesh.instanceMatrix.count)return
  mesh.setColorAt(mesh.count,new T.Color(col));mesh.setMatrixAt(mesh.count++,matrix(...args))
 }
 return loot=>{
  for(const mesh of batches.values())mesh.count=0
  for(const {x,y=0,z,type} of loot){
   const color=gear[type][1]
   if(isItem(type)){
    // A low diamond-shaped seal replaces the ordinary rectangular case.
    boxAt(dark,0x171c30,x,y+.116,z,.71,.14,.71,PI/4)
    boxAt(lit,color,x,y+.176,z,.725,.048,.725,PI/4)
    boxAt(dark,0x253048,x,y+.212,z,.61,.054,.61,PI/4)
    continue
   }
   boxAt(wall,type==='heal'?0xbbe1ce:type==='ammo'?0x9f672b:0x27343e,x,y+.233,z,.78,.38,.56)
   boxAt(dark,0x17272d,x,y+.39,z,.81,.11,.59)
   boxAt(lit,color,x,y+.33,z,.83,.059,.60)
   for(const side of [-1,1])boxAt(dark,0x141a20,x+side*.26,y+.24,z,.07,.44,.59)
   boxAt(lit,color,x,y+.454,z,.32,.029,.09)
   if(type==='heal')boxAt(lit,color,x,y+.454,z,.09,.029,.32)
  }
  for(const mesh of batches.values()){
   mesh.instanceMatrix.needsUpdate=true
   if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true
  }
 }
}
function aidShape(){
 const plus=new T.Shape()
 for(const [i,[x,y]] of [[-.25,1],[.25,1],[.25,.25],[1,.25],[1,-.25],[.25,-.25],[.25,-1],[-.25,-1],[-.25,-.25],[-1,-.25],[-1,.25],[-.25,.25]].entries()){
  if(i)plus.lineTo(x,y);else plus.moveTo(x,y)
 }
 return plus
}
// Batch all transients across every player. One draw per shape per viewport,
// with no new textures or scene objects made when a tag lands.
function particles(scene) {
 const batches=[]
 function batch(geometry,max,style,fromCamera=false,glow=false){
  const rgba=new T.InstancedBufferAttribute(new Float32Array(max*4),4).setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('tint',rgba)
  const material=new T.ShaderMaterial({
   transparent:true,depthWrite:false,toneMapped:false,side:style==='field'?T.DoubleSide:T.FrontSide,
   blending:glow?T.AdditiveBlending:T.NormalBlending,
   vertexShader:`
    attribute vec4 tint;
    varying vec4 hue;
    varying vec2 p;
    varying vec3 n;
    void main(){
     hue=tint;
     p=uv*2.-1.;
     mat4 m=modelViewMatrix*instanceMatrix;
     vec4 q=${fromCamera?'m[3]+vec4(position.xy*vec2(instanceMatrix[0].x,instanceMatrix[1].y),0.,0.)':'m*vec4(position,1.)'};
     ${glow?'hue.a*=smoothstep(.23,1.5,-q.z);':''}
     n=normalMatrix*mat3(instanceMatrix)*normal;
     gl_Position=projectionMatrix*q;
    }`,
   fragmentShader:`
    varying vec4 hue;
    varying vec2 p;
    varying vec3 n;
    void main(){
     vec4 v=hue;
     ${({
      glow:'float a=max(0.,1.-length(p)); v.a*=a*a*(a+.28);',
      field:'float y=.5+p.y*.5; v.a*=pow(1.-y,2.)*(.48+.52*pow(.5+.5*cos(28.*p.y),6.));',
      ice:'v.rgb*=.71+.29*abs(dot(normalize(n),normalize(vec3(-.55,.83,.36))));',
      bubble:'float f=1.-abs(normalize(n).z); v.a*=(.08+.7*f*f+.22*smoothstep(.87,1.,cos(p.y*48.)));',
      streak:'v.a*=1.-pow(abs(p.y),3.);',
      halo:'v.a*=1.-smoothstep(.4,1.,abs(p.y));'
     })[style]||''}
     gl_FragColor=v;
     #include <colorspace_fragment>
    }`
  })
  const mesh=new T.InstancedMesh(geometry,material,max)
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  mesh.frustumCulled=false;mesh.count=0;mesh.renderOrder=glow?4:3
  scene.add(mesh)
  batches.push([mesh,rgba])
  return (m,col,a=1)=>{
   const j=mesh.count
   if(a<=0||j>=max)return
   rgba.setXYZW(j,col.r,col.g,col.b,a)
   mesh.setMatrixAt(j,m);mesh.count++
  }
 }
 const shine=batch(new T.PlaneGeometry(),880,'glow',true,true)
 const ray=batch(new T.CylinderGeometry(1,1,1,5,1,true),860,'streak')
 const crystal=batch(new T.OctahedronGeometry(),1152,'ice')
 const ring=batch(new T.TorusGeometry(1,.034,3,lean?20:32),260,'halo')
 const field=batch(new T.CylinderGeometry(.39,.21,1,18,1,true),72,'field')
 const shell=batch(new T.SphereGeometry(1,16,12),32,'bubble')
 const cross=batch(new T.ShapeGeometry(aidShape()),140,'flat',true)
 const up=vec(0,1,0),front=vec(0,0,1),delta=vec(0,0,0)
 function beam(ax,ay,az,bx,by,bz,width,col,opacity){
  delta.set(bx-ax,by-ay,bz-az)
  const len=delta.length()
  if(len<.002)return
  unit.position.set((ax+bx)/2,(ay+by)/2,(az+bz)/2)
  unit.quaternion.setFromUnitVectors(up,delta.multiplyScalar(1/len))
  unit.scale.set(width,len,width);unit.updateMatrix()
  ray(unit.matrix,col,opacity)
 }
 function hoop(x,y,z,r,col,opacity,axis=up){
  unit.position.set(x,y,z);unit.scale.setScalar(r)
  unit.quaternion.setFromUnitVectors(front,axis);unit.updateMatrix()
  ring(unit.matrix,col,opacity)
 }
 function shard(x,y,z,r,h,a,col,opacity){
  unit.position.set(x,y,z);unit.scale.set(r,h,r)
  unit.rotation.set(Math.cos(a)*.35,a,Math.sin(a)*.4)
  unit.updateMatrix()
  crystal(unit.matrix,col,opacity)
 }
 function glow(x,y,z,r,col,opacity){
  shine(matrix(x,y,z,r,r,1),col,opacity)
 }
 function finish(){
  for(const [mesh,rgba] of batches){
   mesh.visible=mesh.count>0
   if(!mesh.visible)continue
   for(const attr of [mesh.instanceMatrix,rgba]){
    attr.clearUpdateRanges()
    attr.addUpdateRange(0,mesh.count*attr.itemSize)
    attr.needsUpdate=true
   }
  }
 }
 function begin(){for(const [m] of batches)m.count=0}
 return {begin,finish,beam,hoop,shard,glow,shell,cross,field}
}
const {sin,cos,PI}=Math
const TAU=PI*2
const white=new T.Color(0xfffdf2),gold=new T.Color(0xffdc53),ember=new T.Color(0xff4015)
const lilac=new T.Color(0x924cff),aqua=new T.Color(0x0dceff),snow=new T.Color(0xd6fbff)
const colors=Object.fromEntries(Object.entries(gear).map(([type,meta])=>[type,new T.Color(meta[1])]))
const duration={aurora:.41,spark:.35,prism:.37,pulse:.5,frost:.65,arc:.38,gravity:.68,star:.49,bloom:.57,down:.81,heal:1,shield:.84,guard:.37,car:.43,take:.47,bump:.48,wreck:1.34}
const frac=x=>x-Math.floor(x)
function animate(scene){
 const fx=particles(scene)
 const {beam,hoop,shard,glow}=fx
 const events=new Map(),protection=new Map()
 let round
 const forward=vec(0,0,0)
 function arc(e,t,col,owner){
  const {ox:x,oy:y,oz:z,tx,tz,id}=e
  const startY=e.y??0,endY=e.ty??(startY+1.18)
  const base=endY-(e.headshot?1.62:1.18)
  const vx=tx-x,vy=endY-y,vz=tz-z
  forward.set(vx,vy,vz)
  const len=forward.length()
  if(len<.01)return
  forward.multiplyScalar(1/len)
  const nx=forward.z,nz=-forward.x,fade=1-t
  const q=Math.min(1,t*4.9),hx=x+q*vx,hy=y+q*vy,hz=z+q*vz
  glow(x,y,z,e.type==='aurora'?.163:.82+fade*.4,col,Math.pow(fade,4))
  if(e.type==='spark'){
   // An advancing crest, with cooler curled wisps up top and a bright core.
   const back=Math.max(0,(t-.4)*1.45)
   const count=e.first?25:10
   for(let i=0;i<count;i++){
    const j=i/count,k=q-(q-back)*j,a=TAU*frac(i*.618+id*.43)+3*t
    const width=(.075+.47*k)*(.6+.4*sin(2*i))*(.75+.25*fade)
    const r=width*(.55+.75*frac(i*.739+id*.387))
    const px=x+vx*k+nx*cos(a)*width,pz=z+vz*k+nz*cos(a)*width
    const py=y+vy*k+sin(a)*width+t*t*(.3+k*.78)+.13*cos(t*5+i*.32)
    const warm=i%3===0?gold:ember
    glow(px,py,pz,1+r*2.2,warm,fade*(i%3 ? .52 : .33))
    const tail=Math.min(.23,len*.042)
    beam(px-nx*.04,py,pz,px+forward.x*tail,py+r*.85,pz+forward.z*tail,.24*r+.019,warm,Math.sqrt(fade))
    shard(px,py,pz,r*.55,r*.76,a,i%5===2?gold:col,fade)
    if(i%3===0)shard(px+nx*width,py+.44+sin(a)*.35,pz+nz*width,.034,.091,a,gold,fade)
   }
  }else if(e.type==='aurora'){
   // The near section stays thread-thin so a zoomed camera can see through
   // the trail. Distant facets catch the light from the overhead camera.
   const edge=Math.min(1,t*17),split=Math.min(edge,6/len)
   const endX=x+vx*edge,endY=y+vy*edge,endZ=z+vz*edge
   const midX=x+vx*split,midY=y+vy*split,midZ=z+vz*split
   beam(x,y,z,midX,midY,midZ,.0038,col,.56*fade*fade)
   beam(midX,midY,midZ,endX,endY,endZ,.035,white,fade*fade)
   beam(midX,midY,midZ,endX,endY,endZ,.062,col,.52*fade*fade)
   for(let i=0;i<8;i++){
    const k=(i+1)*edge/9
    if(k<=split)continue
    const a=2.4*i+id+t*2,b=.06+.33*t
    const px=x+k*vx+nx*cos(a)*b,py=y+k*vy+sin(a)*b,pz=z+k*vz+nz*cos(a)*b
    const trail=Math.min(1.55,len*.06)*fade
    beam(px,py,pz,px+forward.x*trail,py+forward.y*trail,pz+forward.z*trail,.019,i%2?lilac:col,fade)
    glow(px,py,pz,.69,col,.46*fade)
   }
   if(e.target||e.car){
    const radius=.23+.64*(1-fade**3)
    hoop(endX,endY,endZ,radius,col,.9*fade,forward)
    for(let i=0;i<4;i++){
     const a=i*PI/2+.785,u=nx*cos(a),v=sin(a),w=nz*cos(a)
     beam(endX+radius*u*.64,endY+radius*v*.64,endZ+radius*w*.64,
      endX+radius*u*1.4,endY+radius*v*1.4,endZ+radius*w*1.4,.032,snow,fade)
    }
   }
  }else if(e.type==='prism'){
   // Twin violet contours spiral around a short-lived axial flash.
   const onset=Math.min(1,t*12),a=x+onset*vx,b=y+onset*vy,c=z+onset*vz
   beam(x,y,z,a,b,c,.042,white,fade*fade)
   beam(x,y,z,a,b,c,.079,lilac,.58*fade)
   for(let side=0;side<2;side++){
    let ax=x,ay=y,az=z
    for(let i=1;i<=16;i++){
     const k=i/16,j=side*PI+k*TAU*1.8-t*5,width=(.06+.16*sin(PI*k))*fade
     const bx=x+k*(a-x)+cos(j)*nx*width,by=y+k*(b-y)+sin(j)*width,bz=z+k*(c-z)+cos(j)*nz*width
     beam(ax,ay,az,bx,by,bz,.026,col,fade)
     if(i%2===1)glow(bx,by,bz,.7,lilac,fade*.55)
     ax=bx;ay=by;az=bz
    }
   }
   for(let i=0;i<4;i++){
    const k=frac(.22*i+t)
    hoop(x+k*vx,y+k*vy,z+k*vz,.12+.38*Math.sin(k*PI),col,fade,forward)
   }
  }else if(e.type==='pulse'){
   const f=Math.min(1,t*3.65),a=x+vx*f,b=y+vy*f,c=z+vz*f
   const size=.27*fade
   shard(a,b,c,size,size*1.36,9*t,snow,fade)
   glow(a,b,c,1.9,aqua,fade)
   for(let i=0;i<9;i++){
    const k=f-i*.095
    if(k<=0)break
    const radius=(.14+.5*Math.sin(PI*k))*(1-i*.061)
    hoop(x+k*vx,y+k*vy,z+k*vz,radius,i%2?col:snow,fade*(1-i*.09),forward)
    glow(x+k*vx,y+k*vy,z+k*vz,.98,col,fade*.46)
   }
   hoop(tx,base+.15,tz,.25+t*2.4,col,fade)
  }else if(e.type==='arc'){
   // Each jump starts at the last hit, with a brief travelling delay.
   const onset=Math.min(1,t*9),flash=fade*(.79+.21*cos(43*t))
   let ax=x,ay=y,az=z
   const count=Math.min(21,Math.max(6,Math.ceil(len*1.5)))
   for(let i=1;i<=count;i++){
    const k=i/count,w=Math.min(.36,len*.055)*sin(PI*k)*fade
    const a=i*2.81+id+Math.floor(t*6)*.91
    const bx=x+k*vx+nx*w*sin(a),by=y+k*vy+w*cos(a*1.27),bz=z+k*vz+nz*w*sin(a)
    beam(ax,ay,az,bx,by,bz,.058,col,.61*flash)
    beam(ax,ay,az,bx,by,bz,.022,white,flash)
    if(i%3===1){
     glow(bx,by,bz,1.19,col,flash*.73)
     beam(bx,by,bz,bx+w*3*nx,by+.49*sin(a),bz+w*3*nz,.018,col,flash)
    }
    ax=bx;ay=by;az=bz
    if(k>=onset)break
   }
  }else if(e.type==='gravity'){
   const cx=e.cx??tx,cz=e.cz??tz,cy=endY
   const s=Math.min(1,6*t),u=x+(cx-x)*s,v=z+(cz-z)*s,h=y+(cy-y)*s
   if(e.first){
    const size=.23+.74*sin(Math.PI*t)
    fx.shell(matrix(u,h,v,size,size,size),lilac,fade)
    hoop(u,h,v,size*1.05,col,fade,forward)
    glow(u,h,v,size*2.74,lilac,.58*fade)
    for(let i=0;i<22;i++){
     const a=i*2.4+t*6,q=frac(i*.743+t),r=.32+3.26*(1-q)**2
     const px=u+r*cos(a),pz=v+r*sin(a),py=h+.52*sin(a*1.7)
     beam(px,py,pz,u+r*cos(a+.32),py+.06,v+r*sin(a+.32),.035,i%3?col:white,fade)
     shard(px,py,pz,.059,.144,a,i%2?col:lilac,fade)
    }
    for(let i=0;i<3;i++)hoop(cx,base+.18+.23*i,cz,.11+6.4*fade**(2+i),i?col:lilac,fade)
   }
   if(e.target)beam(tx,endY,tz,cx,cy,cz,.083,col,fade*.76)
  }else if(e.type==='star'){
   if(e.first){
    for(let i=-2;i<=2;i++){
     const a=e.yaw+i*e.arc*.4,r=Math.min(7,len)*q
     const u=x+sin(a)*r,v=z-cos(a)*r,h=y+r*forward.y+.34*sin(q*PI)
     beam(x,y,z,u,h,v,.024,col,fade)
     shard(u,h,v,.071,.175,a,white,fade)
     glow(u,h,v,.87,col,fade)
    }
   }
   // Trace a faceted five-pointed star in the travelling wavefront.
   const r=(.22+.41*t)*Math.sqrt(fade)
   let ax=hx,ay=hy+r,az=hz
   for(let i=1;i<=10;i++){
    const a=i*PI/5,d=i%2?r*.43:r
    const bx=hx+nx*sin(a)*d,by=hy+cos(a)*d,bz=hz+nz*sin(a)*d
    beam(ax,ay,az,bx,by,bz,.042,i%2?white:col,fade)
    ax=bx;ay=by;az=bz
   }
   glow(hx,hy,hz,2.3,col,fade)
  }else if(e.type==='bloom'){
   // A flowering vine grows outwards. Only confirmed healing returns.
   let ax=x,ay=y,az=z
   for(let i=1;i<=17;i++){
    const k=i/17,a=k*10+t*3,w=.21*sin(k*PI)
    const bx=x+vx*k+nx*w*cos(a),by=y+vy*k+w*sin(a),bz=z+vz*k+nz*w*cos(a)
    beam(ax,ay,az,bx,by,bz,.038,col,fade)
    if(i%2===1)shard(bx,by,bz,.07,.183,a,i%3?col:gold,fade)
    ax=bx;ay=by;az=bz
    if(k>=q)break
   }
   if(e.healed&&owner?.alive&&t>.19){
    const k=(t-.19)/.81
    for(let i=0;i<4;i++){
     const f=Math.max(0,Math.min(1,1.5*k-i*.15)),a=2*PI*f+i*PI*.5
     const u=tx+(owner.x-tx)*f+.26*cos(a),v=tz+(owner.z-tz)*f+.26*sin(a),h=base+((owner.y??0)-base)*f+.98+.69*sin(PI*f)+.19*sin(a)
     glow(u,h,v,1.09,col,.82)
     fx.cross(matrix(u,h,v,.12,.12,1),i%2?white:col,Math.min(1,fade*6))
    }
   }
  }else{
   // Frozen constellations spread out on the ground at the avatar's feet.
   if(e.first){
    for(let i=0;i<2;i++)hoop(e.x,startY+.16+.21*i,e.z,.6+Math.sqrt(t)*(4+i*2),i?col:snow,fade)
    for(let i=0;i<18;i++){
     const a=i*TAU/18+id,r=(1+2.7*Math.sqrt(t))*(i%2 ? .86 : 1)
     const h=(i%2 ? .34 : .81)*sin(t*PI)
     const u=e.x+cos(a)*r,v=e.z+sin(a)*r
     shard(u,startY+.18+h*.5,v,.137*fade,h,a,i%2?snow:col,fade)
     glow(u,startY+.35,v,1.13,col,.82*fade)
    }
   }
   for(let i=0;i<14;i++){
    const k=(i+.5)/14,a=i*2.39+t*3
    const h=.163*fade,u=x+vx*k+cos(a)*nx*.23,v=z+vz*k+cos(a)*nz*.23
    shard(u,startY+(base-startY)*k+.25+.82*(1-k)+sin(a)*.18,v,h*.47,h,a,snow,fade)
    if(i%2===0)glow(u,startY+(base-startY)*k+.7,v,.78,col,fade*.45)
   }
  }
  if(e.target){
   // Bright spokes mark a confirmed tag. Misses only get the travelling trail.
   const hit=1-Math.pow(fade,3)
   glow(tx,endY+.02,tz,1.6+hit,col,fade)
   hoop(tx,endY-.04,tz,.14+hit*.69,white,fade,forward)
   for(let j=0;j<11;j++){
    const a=j*2.4+id,r=.2+hit*(.54+frac(j*.571)*.44)
    const u=cos(a),v=sin(a),w=sin(a*1.73)
    beam(tx+u*r*.52,endY-.05+w*r*.52,tz+v*r*.52,tx+u*r,endY-.05+w*r,tz+v*r,.032,j%3?col:white,fade)
   }
  }
 }
 function special(e,t,p){
  const {type,id}=e
  const source=e.y??0,target=e.ty==null?source:e.ty-1.18
  const base=type==='wreck'?source:type==='bump'?target:p?.y??source
  const x=p?.x??e.x,z=p?.z??e.z,fade=1-t,col=colors[type]||gold
  if(type==='wreck'){
   const {x,z}=e
   const shock=1-fade**4
   glow(x,base+1.08,z,9.8,ember,fade**3)
   glow(x,base+1.35,z,6.7,white,fade**6)
   hoop(x,base+.14,z,.4+shock*4.7,gold,fade**4)
   for(let i=0;i<27;i++){
    const a=id+i*2.4,l=frac(i*.617)
    const r=shock*(.33+l*2),y=base+.63+.6*l+t*(2.32+l*2.62)
    const u=x+r*sin(a)+t*t,v=z+r*cos(a)
    glow(u,y,v,(1.56+l*2.11)*(1-.55*t),i%3?ember:gold,fade**2)
   }
   for(let i=0;i<42;i++){
    const a=id+i*2.39,l=frac(i*.723),s=1+frac(i*.418)*5.4
    const u=x+sin(a)*s*t,v=z+cos(a)*s*t
    const y=base+.96+t*(4.6+9*l)-t*t*15
    if(y<base+.07)continue
    shard(u,y,v,.053*fade,.119*fade,a,i%2?gold:ember,fade)
    beam(u,y,v,u-.3*fade*sin(a),y-(.8-t)*.67,v-.3*fade*cos(a),.019,gold,fade)
   }
  }else if(type==='bump'){
   for(let i=0;i<13;i++){
    const a=i*2.399,r=.21+1.6*t
    shard(e.tx+cos(a)*r,base+.65+sin(i)*t+t,e.tz+sin(a)*r,.052*fade,.119*fade,a,gold,fade)
   }
   glow(e.tx,base+1,e.tz,2.5,white,fade**2)
  }else if(type==='heal'){
   glow(x,base+1,z,2.6,col,.77*fade)
   for(let i=0;i<9;i++){
    const q=frac(t+i/9),a=q*TAU+i*2.1
    const size=(.08+.056*sin(i*2.3))*sin(q*PI)
    fx.cross(matrix(x+cos(a)*.59,base+.22+1.84*q,z+sin(a)*.59,size,size,1),col,Math.sqrt(fade))
   }
   hoop(x,base+.23+t*1.68,z,.62,col,fade)
  }else if(type==='guard'){
   // Only pulse the shield when the simulation confirms absorption.
   const r=.83+.23*t
   fx.shell(matrix(x,base+1,z,r,1.11*r,r),aqua,fade)
   hoop(x,base+1+.52*t,z,r,snow,fade)
   if(e.broken){
    for(let i=0;i<13;i++){
     const a=i*2.39,radius=r+t*.57
     shard(x+cos(a)*radius,base+1+.79*sin(a*1.41)-t*t*.43,z+sin(a)*radius,.053*fade,.145*fade,a,aqua,fade)
    }
   }
  }else if(type==='shield'){
   const r=.91+.27*sin(PI*t)
   fx.shell(matrix(x,base+1,z,r,1.08*r,r),col,fade)
   hoop(x,base+.14+1.85*t,z,Math.sin(t*PI)*r,snow,Math.sqrt(fade))
  }else if(type==='down'){
   for(let i=0;i<29;i++){
    const a=i*2.39+id,r=t*(.5+.75*frac(i*.471)),h=base+frac(i*.381)*1.84+t*1.13
    shard(x+cos(a)*r,h,z+sin(a)*r,.074*fade,.113*fade,a,i%3?aqua:white,fade)
   }
   hoop(x,base+.16,z,.34+t*1.11,aqua,fade)
   glow(x,base+1,z,1.6,aqua,fade)
  }else if(type==='take'){
   for(let i=0;i<9;i++){
    const a=i*TAU/9+t*4,r=.48*fade
    const u=e.tx*fade+x*t+cos(a)*r,v=e.tz*fade+z*t+sin(a)*r,h=target*fade+base*t+.45+1.03*t+.12*sin(a*2)
    shard(u,h,v,.045,.087,a,gold,fade)
    glow(u,h,v,.44,white,fade*.5)
   }
  }else if(type==='car')hoop(x,base+.142,z,1+1.7*t,white,fade)
 }
 function reset(){
  events.clear();protection.clear()
  fx.begin();fx.finish()
 }
 function step(packet,elapsed,origins,drops,focus){
  if(round!==packet.round){reset();round=packet.round}
  const age=elapsed??packet.time
  for(const p of packet.players){
   if(protection.get(p.slot)>p.shield){
    events.set(-p.slot,{slot:p.slot,type:'guard',time:packet.time,start:age,broken:p.shield===0,x:p.x,y:p.y,z:p.z})
   }
   protection.set(p.slot,p.shield)
  }
  const first=new Set()
  for(const e of packet.effects){
   if(!Object.hasOwn(duration,e.type)||events.has(e.id))continue
   const origin=origins?.get(e.slot)
   const valid=!e.hop&&origin&&Math.hypot(origin.x-e.x,origin.z-e.z,origin.y-(e.y??0)-1.2)<3
   const token=e.slot+'-'+e.time
   events.set(e.id,{...e,start:age-Math.min(.19,Math.max(0,packet.time-e.time)),first:!first.has(token),
    ox:valid?origin.x:e.x,oy:valid?origin.y:(e.y??0)+1.2,oz:valid?origin.z:e.z})
   first.add(token)
  }
  fx.begin()
  for(const [id,e] of events){
   // Local time fills the gaps between packets. Resuming a backgrounded
   // tab must also retire trails which have already ended on the server.
   const t=Math.max(0,age-e.start,packet.time-e.time)/duration[e.type]
   if(t>=1){
    // Retain expired IDs while old network frames can still contain them.
    if(packet.time-e.time>.42)events.delete(id)
    continue
   }
   if(GEAR[e.type]){
    const delay=(e.hop||0)*.13
    if(t>=delay)arc(e,(t-delay)/(1-delay),colors[e.type],e.healed&&packet.players.find(p=>p.slot===e.slot))
   }else special(e,t,packet.players.find(p=>p.slot===(e.type==='down'?e.target:e.slot)))
  }
  for(const c of packet.cars){
   if(c.hp>32||c.hp===undefined)continue
   const strength=c.hp===0?1:.42
   const front=c.kind==='bike'?.36:1.46
   const x=c.x+sin(c.a)*front,z=c.z-cos(c.a)*front
   for(let j=0;j<4;j++){
    const t=frac(age*1.32+j*.25)
    glow(x+sin(j*3.7)*.4,(c.y??0)+.93+t*strength,z+.28*cos(j),strength*(1.35-t),j%2?gold:ember,.8*(1-t))
   }
  }
  for(const {x,y,z,type,id,born} of drops.values()){
   // Decorative shimmer is smaller than the marker at this range. Keep
   // airborne drops, ground cases, rewards and all player effects intact.
   if(focus&&born==null&&(x-focus.x)**2+(z-focus.z)**2>focus.limit)continue
   const col=colors[type],q=frac(age*.84+id*.43)
   if(born!=null){
    const life=packet.time-born
    if(life<2.6){
     const lift=1+Math.sin(Math.min(1,life/.78)*PI)*1.07
     const intensity=1-Math.max(0,life-.78)/1.82
     beam(x,y+.48,z,x,y+lift+.98,z,.024,col,intensity)
     hoop(x,y+lift,z,.47,col,intensity)
     glow(x,y+lift,z,1.52,col,.62*intensity)
    }
   }
   if(isItem(type)){
    const a=id+age*1.17
    for(let i=0;i<3;i++){
     const angle=a+i*TAU/3,h=frac(q+i/3)
     shard(x+.38*cos(angle),y+.29+h*.94,z+.38*sin(angle),.032,.079,angle,col,sin(PI*h))
    }
    hoop(x,y+.25,z,.262+q*.34,col,.84*(1-q))
    glow(x,y+1,z,1.52,col,.34)
    continue
   }
   fx.field(matrix(x,y+.97,z,1,.98,1),col,.45)
   hoop(x,y+.48,z,.238,col,.91)
   hoop(x,y+.105,z,.513+q*.31,col,.86*(1-q))
   glow(x,y+.65,z,1.23,col,.39)
  }
  fx.finish()
 }
 return {step,reset}
}
function miniature(type){
 if(isItem(type))return powerModel(type,colors[type])
 const preview=new T.Group()
 if(type==='ammo'){
  // Floating energy stack with three illuminated cells.
  const metal=new T.MeshStandardMaterial({color:0x263638,metalness:.48,roughness:.36})
  const core=new T.MeshStandardMaterial({color:colors.ammo,emissive:colors.ammo,emissiveIntensity:.68})
  preview.add(new T.Mesh(new T.BoxGeometry(.495,.51,.13),metal))
  const slot=new T.BoxGeometry(.36,.091,.167)
  for(const y of [-.14,0,.14]){
   const cell=new T.Mesh(slot,core)
   cell.position.y=y;preview.add(cell)
  }
 }else if(type==='heal'||type==='shield'){
  const shape=type==='heal'?aidShape():new T.Shape()
  if(type==='shield'){
   shape.moveTo(0,1);shape.lineTo(.84,.68);shape.lineTo(.78,-.09)
   shape.quadraticCurveTo(.74,-.61,0,-1)
   shape.quadraticCurveTo(-.74,-.61,-.78,-.09);shape.lineTo(-.84,.68)
  }
  const geo=new T.ExtrudeGeometry(shape,{depth:.21,bevelSize:.09,bevelThickness:.12,bevelSegments:2})
  geo.center()
  const mat=new T.MeshStandardMaterial({color:colors[type],emissive:colors[type],emissiveIntensity:.48,roughness:.21,metalness:.42})
  preview.add(new T.Mesh(geo,mat));preview.scale.setScalar(.224)
 }else{
  const {root}=makeRelic(type,{static:true})
  root.position.sub(new T.Box3().setFromObject(root).getCenter(vec(0,0,0)))
  preview.add(root);preview.scale.setScalar(.81)
 }
 return preview
}
export function props(scene){
 const load=cases(scene),drops=new Map()
 const icons={}
 function icon(type){
  return icons[type]??=new T.SpriteMaterial({map:glyph(type,gear[type][1]),transparent:true,depthWrite:false,toneMapped:false})
 }
 function previewFor(type){
  if(!models.has(type))models.set(type,miniature(type))
  return models.get(type).clone()
 }
 if(!mobile)for(const type of Object.keys(gear))icon(type)
 const skyfall=aerial(scene)
 const visual=animate(scene),models=new Map()
 let balloon,lastTime=0,focus=null
 function showMarker(item){
  item.marker=new T.Sprite(icon(item.type))
  item.marker.renderOrder=5
  scene.add(item.marker)
 }
 function showPreview(item){
  item.preview=previewFor(item.type)
  scene.add(item.preview)
 }
 function groundBoxes(){
  load(Array.from(drops.values()).filter(item=>!item.air))
 }
 function update(packet,elapsed,origins){
  skyfall.update(packet,elapsed??packet.time)
  lastTime=packet.time
  let landed=false
  for(const item of drops.values()){
   if(item.air){
    const left=Math.max(0,item.dropAt-lastTime)
    item.y=item.base+left*3.35
    item.air.position.set(item.x,item.y,item.z)
    item.air.rotation.y=(elapsed??lastTime)*.45+item.id
    if(!left){scene.remove(item.air);item.air=null;landed=true}
   }
   item.life=item.born==null?Infinity:Math.max(0,packet.time-item.born)
  }
  if(landed)groundBoxes()
  visual.step(packet,elapsed,origins,drops,focus)
 }
 function setMap(data){
  const left=new Map(data.loot.map(i=>[i.id,i.type]))
  for(const [id,item] of drops){
   if(left.get(id)===item.type)continue
   if(item.air)scene.remove(item.air)
   if(item.marker)scene.remove(item.marker)
   if(item.preview)scene.remove(item.preview)
   drops.delete(id)
  }
  for(const {id,x,y=0,z,type,born,dropAt} of data.loot){
   let item=drops.get(id)
   if(!item){
    item={id,x,z,type,power:isItem(type)}
    drops.set(id,item)
    // On phones a map update must not allocate every model and 2D canvas
    // in the district. Both are created on entering their visible range.
    if(!mobile){showMarker(item);showPreview(item)}
   }
   item.x=x;item.y=item.base=y;item.z=z;item.born=born;item.dropAt=dropAt
   if(dropAt>lastTime&&!item.air){
    balloon??=cargoBalloon()
    item.air=balloon.clone()
    scene.add(item.air)
   }else if(item.air&&!(dropAt>lastTime)){
    scene.remove(item.air);item.air=null
   }
  }
  groundBoxes()
 }
 function follow(x,z,t,overview=false){
  // Re-evaluate for each split-screen camera. Distant drops use a single glyph.
  if(phone&&!overview){
   focus??={limit:(lean?98:135)**2}
   focus.x=x;focus.z=z
  }else focus=null
  for(const item of drops.values()){
   const {id}=item,d=Math.hypot(x-item.x,z-item.z)
   const reward=item.born!=null,power=item.power
   const nearby=d<(reward?36:power?29:22)&&!overview
   const visible=overview&&(item.air||reward&&item.life<3)?d<155:d<(power?92:reward?84:72)&&!overview
   if(!visible){
    if(item.marker)item.marker.visible=false
    if(item.preview)item.preview.visible=false
    continue
   }
   if(!item.marker)showMarker(item)
   if(nearby&&!item.preview)showPreview(item)
   const {marker,preview}=item
   marker.visible=true
   if(preview)preview.visible=nearby
   const lift=reward?Math.sin(Math.min(1,item.life/.78)*PI)*1.07+.28:0
   const bob=lift+sin(t*2.35+id)*.068
   marker.position.set(item.x,item.y+(power?1.91:1.72)+bob,item.z)
   marker.scale.setScalar(overview?4.6:power?Math.max(.64,.041*d):Math.max(reward?.6:.47,.029*d))
   if(nearby){
    preview.position.set(item.x,item.y+1.02+bob,item.z)
    const support=!GEAR[item.type]
    const yaw=support?Math.atan2(x-item.x,z-item.z)+.52*sin(t*1.32+id):t*1.32+id
    preview.rotation.set(.13*sin(t+id),yaw,.09*cos(t*1.2))
    if(power)posePower(preview,item.type,t+id)
   }
  }
 }
 function hide(){
  setMap({cover:[],loot:[]});skyfall.hide();visual.reset();lastTime=0;focus=null
 }
 return {setMap,update,follow,hide}
}
