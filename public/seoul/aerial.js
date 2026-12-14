import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {WARNING_SECONDS} from './skyfall.mjs'

// A seamless tile shared by flame, dust and ground marks. Baking six octaves
// once keeps the close-up mobile fragment shaders inexpensive.
function turbulence(){
 const size=128,data=new Uint8Array(size*size)
 const fade=t=>t*t*(3-2*t)
 let seed=841
 for(let n=4;n<=size;n*=2){
  const grid=Float32Array.from({length:n*n},()=>((seed=Math.imul(1664525,seed)+1013904223)>>>0)/4294967296)
  const cell=(x,y)=>grid[(x%n)+(y%n)*n]
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
   const u=x*n/size,v=y*n/size,i=u|0,j=v|0,s=fade(u-i),t=fade(v-j)
   const upper=cell(i,j)*(1-s)+cell(i+1,j)*s,lower=cell(i,j+1)*(1-s)+cell(i+1,j+1)*s
   data[y*size+x]+=Math.round((upper*(1-t)+lower*t)*126*4/n)
  }
 }
 const map=new T.DataTexture(data,size,size,T.RedFormat)
 map.wrapS=map.wrapT=T.RepeatWrapping
 map.generateMipmaps=true;map.minFilter=T.LinearMipmapLinearFilter;map.magFilter=T.LinearFilter
 map.needsUpdate=true
 return map
}

// A single time source across the main broadcast and all picture-in-picture views.
const vertex=/* glsl */`
 uniform float clock;
 attribute vec4 site;
 attribute vec2 cue;
 varying vec2 p;
 varying vec4 info;
 varying vec3 tint;
 float randAt(float v){return fract(sin(v*37.23+cue.y*3.1)*4375.32);}
 vec3 pointAt(float age,float i){
  float a=cue.y+i*2.4;
  vec2 ray=vec2(cos(a),sin(a));
  if(age<0.){
   float h=-age*(59.+4.9*age);
   vec2 lean=vec2(cos(cue.y),sin(cue.y))*h*.32;
   float span=min(1.,h*.063)*step(.5,i);
   vec2 swirl=vec2(cos(a+age*2.),sin(a+age*2.))*span;
   return site.xyz+vec3(lean.x,h,lean.y)+vec3(swirl.x,span*randAt(i)*2.,swirl.y)*(.8+randAt(i+1.)*2.4);
  }
  float rise=6.+randAt(i)*14.;
  vec2 drift=ray*(.28+.91*randAt(i+1.))*min(22.,site.w)*(1.-exp(-1.8*age));
  return site.xyz+vec3(drift.x,.22+age*(rise-10.8*age),drift.y);
 }
 void main(){
  float t=clock-cue.x;
  float i=float(gl_InstanceID % COPIES);
  float r=site.w;
  float range=distance(site.xyz,cameraPosition);
  gl_Position=vec4(2.,2.,2.,1.);
  p=position.xy*2.;
  info=vec4(t,cue.y,0.,1.);
  tint=vec3(1.);
  vec3 pos=site.xyz;
  #if COPIES > 1
   if(range>185.&&i>=FAR_COUNT)return;
  #endif
  // BODY
  gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
 }`

const fragment=/* glsl */`
 uniform sampler2D grain;
 varying vec2 p;
 varying vec4 info;
 varying vec3 tint;
 float noiseAt(vec2 xy){return texture2D(grain,xy).r;}
 float ring(float r,float center,float width){
  float aa=max(.002,fwidth(r)*.68);
  return 1.-smoothstep(width,width+aa,abs(r-center));
 }
 vec3 fire(float f){
  return mix(mix(vec3(.58,.018,.002),vec3(1.,.25,.008),smoothstep(.04,.6,f)),vec3(1.,.94,.57),smoothstep(.57,.98,f));
 }
 void main(){
  float t=info.x;
  vec4 rgba;
  // BODY
  gl_FragColor=rgba;
  #include <colorspace_fragment>
 }`

// One shared aircraft for all cameras. Bake the livery and lights into the
// vertices so an entire pass adds just one opaque draw, even on a phone.
function airliner(){
 const parts=[]
 const white=0xe8edf2,navy=0x1f3951,coral=0xff512c
 function paint(shape,tint){
  const p=shape.getAttribute('position'),rgb=new Float32Array(3*p.count)
  const c=new T.Color()
  for(let i=0;i<p.count;i++){
   c.set(typeof tint==='function'?tint(p.getY(i),p.getZ(i)):tint).toArray(rgb,i*3)
  }
  shape.setAttribute('color',new T.BufferAttribute(rgb,3))
  parts.push(shape)
 }
 // Local nose is -Z. Radius profiles keep a rounded nose and a slender tail.
 function hull(profile,color,x=0,y=0,z=0){
  const points=profile.map(([r,u])=>new T.Vector2(r,u))
  paint(new T.LatheGeometry(points,12).rotateX(Math.PI/2).translate(x,y,z),color)
 }
 hull([[0,-24],[1.9,-23],[3.2,-20],[3.5,-16],[3.5,10],[2.75,15],[.8,22],[0,23]],
  (y,z)=>y<-.5?navy:y<.45?coral:z>15?navy:white)
 paint(new T.SphereGeometry(1,12,6).scale(2.75,1.55,2.4).translate(0,1.35,-20),0x142639)
 // Shear a closed slab to taper the wing from root to tip.
 function foil(side,span,z0,z1,root,tip,rise,y,color){
  const g=new T.BoxGeometry(1,1,1),p=g.getAttribute('position')
  for(let i=0;i<p.count;i++){
   const f=p.getX(i)+.5
   p.setXYZ(i,span*f,y+rise*f+p.getY(i)*(1.5-f),z0+(z1-z0)*f+p.getZ(i)*(root+(tip-root)*f))
  }
  if(!side)g.rotateZ(Math.PI/2)
  if(side===-1)g.rotateZ(Math.PI).translate(0,2*y,0)
  g.computeVertexNormals()
  paint(g,color)
 }
 for(const side of [-1,1]){
  foil(side,27,-1,11,11,3,0,.7,0xa3b5c8)
  foil(side,10,17,21,6,2,0,1,coral)
  const x=side*11
  paint(new T.BoxGeometry(1.2,3,4).translate(x,-.7,2),navy)
  hull([[0,-4],[2.15,-4],[2.24,-3],[1.95,2],[1.28,4],[0,4]],(_,z)=>z< -2?navy:coral,x,-2.15)
  paint(new T.SphereGeometry(.73,6,4).translate(side*27,.7,11),
   side<0?new T.Color(8,.12,.02):new T.Color(.06,6,4))
 }
 foil(0,10,16,21,10,4,0,0,coral)
 const plane=new T.Mesh(mergeGeometries(parts),new T.MeshLambertMaterial({vertexColors:true,fog:false}))
 plane.name='Skyfall · airliner';plane.visible=false
 // A banked figure eight clears the towers, sweeps past the gate, and
 // crosses the avenue. Its shared clock never depends on the viewer's yaw.
 return {plane,fly(t){
  const a=(t-4)*Math.PI*2/45,s=Math.sin(a),c=Math.cos(a)
  const dx=406*Math.cos(2*a),dz=462*s
  plane.position.set(14+406*s*c,118-30*c,338-462*c)
  plane.rotation.set(Math.atan2(30*s,Math.hypot(dx,dz)),Math.atan2(-dx,-dz),-.54*c,'YXZ')
  plane.visible=true
 }}
}

export function aerial(scene){
 const {plane,fly}=airliner()
 scene.add(plane)
 const max=8,small=globalThis.matchMedia?.('(pointer:coarse)').matches
 const sites=new Float32Array(max*4),times=new Float32Array(max*2)
 const uniforms={clock:{value:0},grain:{value:turbulence()}}
 const batches=[]
 const quad=new T.PlaneGeometry()
 function layer(name,shape,copies,far,order,vert,frag,add=false){
  const geometry=new T.InstancedBufferGeometry()
  geometry.setIndex(shape.index)
  for(const [key,attribute] of Object.entries(shape.attributes))geometry.setAttribute(key,attribute)
  for(const [key,array,size] of [['site',sites,4],['cue',times,2]]){
   geometry.setAttribute(key,new T.InstancedBufferAttribute(array,size,false,copies).setUsage(T.DynamicDrawUsage))
  }
  const material=new T.ShaderMaterial({
   transparent:true,depthWrite:false,toneMapped:false,uniforms,
   side:shape===quad?T.DoubleSide:T.FrontSide,forceSinglePass:true,
   blending:add?T.AdditiveBlending:T.NormalBlending,
   defines:{COPIES:copies,FAR_COUNT:far+'.0',WARNING:WARNING_SECONDS.toFixed(2)},
   vertexShader:vertex.replace('// BODY',vert),fragmentShader:fragment.replace('// BODY',frag)
  })
  const mesh=new T.Mesh(geometry,material)
  mesh.name='Skyfall · '+name;mesh.visible=false;mesh.frustumCulled=false;mesh.renderOrder=order
  scene.add(mesh);batches.push({mesh,copies})
 }

 // A projected shadow glides towards the predicted impact as the inner rim
 // contracts. The outer line stays fixed at the actual gameplay radius.
 layer('warning',quad,1,1,1,`
  p*=1.09;
  pos+=vec3(p.x*r,.16,p.y*r);
 `,`
  float d=length(p);
  if(d>1.09)discard;
  float n=noiseAt(p*.86+info.y);
  if(t<0.){
   float u=clamp(1.+t/WARNING,0.,1.);
   float beat=.5+.5*cos(6.283*(u*3.+u*u*4.));
   float a=atan(p.y,p.x);
   float bands=smoothstep(.24,.47,abs(fract(a*1.91+.5)-.5));
   float rim=ring(d,.99,.014)+.84*ring(d,.911,.009)*bands;
   float wave=ring(d,1.-u,.013)*(.72+.28*beat);
   float spokes=ring(d,.77+.19*abs(fract(a*1.91)-.5),.019)*(1.-bands);
   vec2 offset=vec2(cos(info.y),sin(info.y))*(-.59*t/WARNING);
   float shadow=1.-smoothstep(.018,.46-u*.24,length(p-offset)+(n-.5)*.04);
   float glow=1.-smoothstep(.0,.16,abs(d-.96));
   float light=clamp(rim+wave+spokes,0.,1.);
   vec3 c=mix(vec3(.82,.052,.004),vec3(.019,.006,.005),shadow);
   c=mix(c,vec3(1.,.38+.34*beat,.058),light);
   float opacity=(.19+.13*u+.085*beat+.11*n)*step(d,1.)+.58*glow+.59*shadow+.73*light;
   rgba=vec4(c,min(opacity,.96)*smoothstep(0.,.06,u));
  }else{
   float front=1.04*(1.-exp(-6.*t));
   float wave=ring(d,front,.033+.027*n)*(1.-smoothstep(.16,.71,t));
   float heat=(1.-smoothstep(.08,1.2,t))*(1.-smoothstep(.01,.81,d+.42*(n-.5)));
   float ash=(1.-smoothstep(.06,.81,d+.54*(n-.5)))*(1.-smoothstep(1.5,2.7,t));
   rgba=vec4(mix(vec3(.041,.018,.012),fire(.49+.6*n),min(1.,heat+wave)),min(.95,.59*ash+.82*wave+.8*heat));
  }
 `)

 // View-facing tapered ribbons visible from both street and crane angles.
 layer('trails',quad,small?8:13,3,2,`
  if((t<0.&&i>3.)||t>=.61)return;
  vec3 head=pointAt(t,i);
  float core=t<0.&&i<.5?1.:0.;
  float span=t<0.?mix(.18,.92,core):min(t,.135);
  float s=uv.y;
  vec3 tail=pointAt(t-span,i);
  vec3 side=cross(tail-head,cameraPosition-head);
  side=length(side)>.0001?normalize(side):vec3(1.,0.,0.);
  float size=t<0.?mix(.48,clamp(r*.14,1.95,3.1),core):.27;
  pos=mix(head,tail,s)+side*p.x*size*(1.+s*.51);
  p.y=s;
  info.w=smoothstep(.5,4.,distance(pos,cameraPosition));
 `,`
  float n=noiseAt(vec2(p.x*.31,p.y*2.3-t*1.65)+info.y);
  float x=abs(p.x+(n-.5)*.57*p.y);
  float flame=1.-smoothstep(0.,1.,x+p.y*.64-.44*(n-.5));
  float alpha=(1.-smoothstep(.16,1.,p.y))*min(1.,flame*1.75);
  float warmth=1.-smoothstep(.33,.9,p.y+.45*(n-.5));
  vec3 color=mix(vec3(.153,.105,.082),fire(flame),warmth);
  rgba=vec4(color,alpha*info.w*(t<0.?1.:1.-smoothstep(.2,.61,t)));
 `)

 layer('fragments',new T.IcosahedronGeometry(1),small?12:22,4,2,`
  if((t<0.&&i>3.)||t>1.92)return;
  vec3 head=pointAt(t,i);
  if(t>=0.&&head.y<=site.y)return;
  float size=t<0.?(i<.5?clamp(r*.063,.9,1.8):.22):.085+.24*randAt(i+2.);
  float a=cue.y+i+t*6.,b=t*3.+i*1.3;
  vec3 v=position*vec3(.8,1.33,.79);
  v.xy=mat2(cos(a),sin(a),-sin(a),cos(a))*v.xy;
  v.yz=mat2(cos(b),sin(b),-sin(b),cos(b))*v.yz;
  pos=head+v*size;
  float facet=.5+.45*normal.y;
  float heat=t<0.?1.:1.-smoothstep(.04,.98,t+.39*randAt(i));
  tint=mix(vec3(.064,.048,.041)*(.47+facet),vec3(1.,.12+.57*facet,.014+.19*facet),heat);
 `,`
  rgba=vec4(tint,1.);
 `)

 layer('dust',quad,small?10:16,6,3,`
  if(t<0.)return;
  float a=cue.y+i*2.4,f=randAt(i),rise=randAt(i+1.);
  float u=1.-exp(-3.4*t);
  float spread=(.19+.6*f)*r*u*step(1.5,i);
  pos+=vec3(cos(a)*spread+t*t*.52,(.09+.28*rise)*r*u+t*1.34,sin(a)*spread);
  float size=(.16+.22*rise)*r*(.26+.95*u+.15*t);
  float fade=smoothstep(.42,size*1.4,distance(cameraPosition,pos));
  pos+=vec3(p.x,p.y,0.)*mat3(viewMatrix)*size;
  info.z=f;
  info.w=fade*(1.-smoothstep(1.04+.42*f,2.7,t));
 `,`
  float n=noiseAt(p*.53+vec2(info.y+info.z,p.y*.15+t*.15));
  float radius=length(p);
  float cloud=1.-smoothstep(.18,1.,radius+(n-.5)*.69);
  float heat=1.-smoothstep(.0,.88,t+info.z*.23+n*.32+radius*.1);
  vec3 dust=mix(vec3(.058,.045,.042),vec3(.5,.38,.28),clamp(n+.33*p.y,0.,1.));
  rgba=vec4(mix(dust,fire(.62+.56*heat-.44*n),heat),cloud*info.w*(.58+.33*heat));
 `)

 // Bright core, reflected glow and a low, flickering warning for players
 // looking at the street rather than the sky above their heads.
 layer('flare',quad,2,2,4,`
  if(t>=.65)return;
  float foot=step(.5,i);
  float size=t<0.?mix(clamp(r*.5,7.,13.),3.4,foot):r*(1.1+t);
  if(t<0.&&i<.5)pos=pointAt(t,0.);
  else pos.y+=t<0.?1.5:r*.16;
  if(t>=0.&&i>.5)return;
  info.z=foot;
  info.w=smoothstep(.6,size*.75,distance(pos,cameraPosition));
  pos+=vec3(p.x,p.y,0.)*mat3(viewMatrix)*size;
 `,`
  float d=length(p);
  if(t<0.&&info.z>.5){
   float wake=1.-smoothstep(.0,.14,abs(p.x));
   float flicker=.56+.26*cos(t*12.);
   rgba=vec4(1.,.28,.022,(wake*flicker+.4)*(1.-smoothstep(.0,1.,length(p*vec2(1.5,1.))))*info.w);
  }else{
   float glow=1.-smoothstep(0.,1.,d);
   float star=1.-smoothstep(.0,.062,abs(p.y));
   float intensity=t<0.?.69:1.-smoothstep(.02,.65,t);
   rgba=vec4(fire(1.-d*1.8),glow*(glow+.4*star)*intensity*info.w);
  }
 `,true)

 let lastPacket=-1,lastFrame=0,previous
 function clearStrikes(){
  for(const {mesh} of batches)mesh.visible=false
  previous=null
 }
 function hide(){
  plane.visible=false;lastPacket=-1;clearStrikes()
 }
 function update(packet,elapsed){
  const {time,strikes}=packet
  // Extrapolate between snapshots, but never rewind the falling core when
  // packets jitter or replay an impact when a delayed packet catches up.
  if(lastPacket<0||time<lastPacket)uniforms.clock.value=time
  if(time!==lastPacket){lastPacket=time;lastFrame=elapsed}
  const estimate=time+Math.min(.1,Math.max(0,elapsed-lastFrame))
  uniforms.clock.value=Math.max(uniforms.clock.value,estimate)
  fly(uniforms.clock.value)
  if(!strikes?.length){if(previous)clearStrikes();return}
  if(previous===strikes)return
  previous=strikes
  const count=Math.min(max,strikes.length)
  for(let i=0;i<count;i++){
   const {x,y=0,z,r,at,id}=strikes[i]
   sites[4*i]=x;sites[4*i+1]=y;sites[4*i+2]=z;sites[4*i+3]=r
   times[2*i]=at;times[2*i+1]=(Number(id)||x+z)*2.39996%6.283
  }
  for(const {mesh,copies} of batches){
   const g=mesh.geometry
   g.instanceCount=count*copies
   mesh.visible=true
   for(const a of [g.attributes.site,g.attributes.cue]){
    a.clearUpdateRanges();a.addUpdateRange(0,count*a.itemSize);a.needsUpdate=true
   }
  }
 }
 return {update,hide}
}
