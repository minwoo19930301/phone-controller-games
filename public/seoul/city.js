// All coordinates in metres. X is east. Negative Z is north.
import * as T from 'three'
import {addGrove} from '../golf/nature.js'
const PI=Math.PI, C=v=>new T.Color(v)
export const imageMap=(path,tile=1,linear=false)=>{
 const map=new T.TextureLoader().load(path)
 map.wrapS=map.wrapT=T.RepeatWrapping;map.anisotropy=8;map.repeat.set(tile,tile)
 if(!linear)map.colorSpace=T.SRGBColorSpace
 return map
}
function canvas(w,h,draw){
 const c=document.createElement('canvas');c.width=w;c.height=h;draw(c.getContext('2d'),w,h)
 const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.wrapS=t.wrapT=T.RepeatWrapping;t.anisotropy=8
 return t
}
function seeded(n){return ()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296)}
// One indexed batch per material. Avoid a draw call per level or road.
class Batch {
 positions=[];uv=[];idx=[];colors=[]
 point(x,y,z,u,v,c){this.positions.push(x,y,z);this.uv.push(u,v);this.colors.push(c.r,c.g,c.b)}
 patch(loop,holes,y,c,scale=1){
  const at=this.positions.length/3, convert=p=>p.map(([x,z])=>new T.Vector2(x,z))
  const outlines=[loop,...holes].map(convert)
  const triangles=T.ShapeUtils.triangulateShape(outlines[0],outlines.slice(1))
  for(const ring of outlines)for(const {x,y:z} of ring)this.point(x,y,z,x*scale,-z*scale,c)
  for(const [a,b,d] of triangles)this.idx.push(at+a,at+d,at+b)
 }
 wall(x,z,x2,z2,y,height,c,u=1,v=1){
  const i=this.positions.length/3
  this.point(x,y,z,0,0,c);this.point(x,y+height,z,0,v,c)
  this.point(x2,y+height,z2,u,v,c);this.point(x2,y,z2,u,0,c)
  this.idx.push(i,i+1,i+2,i,i+2,i+3)
 }
 finish(s,mat,cast=false){
  if(!this.idx.length)return
  const g=new T.BufferGeometry()
  for(const [name,val,size] of [['position',this.positions,3],['uv',this.uv,2],['color',this.colors,3]])g.setAttribute(name,new T.Float32BufferAttribute(val,size))
  g.setIndex(this.idx);g.computeVertexNormals()
  mat.vertexColors=true
  const o=new T.Mesh(g,mat);o.castShadow=cast;o.receiveShadow=true;s.add(o)
  return o
 }
}
export function buildCity(scene,plan) {
 const rand=seeded(416),pick=a=>a[Math.floor(rand()*a.length)]
 const base=new T.Group();scene.add(base)
 const boxes=new Map(),unit=new T.Object3D()
 const stone=new T.MeshStandardMaterial({roughness:.84}),steel=new T.MeshStandardMaterial({metalness:.48,roughness:.36})
 const glow=new T.MeshBasicMaterial(),flat=new T.MeshStandardMaterial({roughness:.91})
 function box(x,y,z,w,h,d,color,yaw=0,mat=stone){
  if(!boxes.has(mat))boxes.set(mat,[])
  boxes.get(mat).push([x,y,z,w,h,d,color,yaw])
 }
 function sign(text,x,y,z,w,h,yaw,bg='#145342',color='#fff',sub=''){
  const map=canvas(768,Math.max(88,Math.round(768*h/w)),(g,W,H)=>{
   g.fillStyle=bg;g.fillRect(0,0,W,H)
   g.lineWidth=Math.max(2,H*.022);g.strokeStyle=color;g.strokeRect(6,6,W-12,H-12)
   g.fillStyle=color;g.textAlign='center';g.textBaseline='middle';g.font='800 '+H*(sub?.435:.59)+'px "Pretendard Variable", sans-serif'
   g.fillText(text,W/2,H*(sub?.366:.53),W*.91)
   if(sub){g.font='600 '+H*.22+'px Arial';g.fillText(sub,W/2,H*.746,W*.87)}
  })
  const m=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshStandardMaterial({map,roughness:.6,emissiveMap:map,emissive:0xffffff,emissiveIntensity:.25}))
  m.position.set(x,y,z);m.rotation.y=yaw;base.add(m)
 }
 // Street paving with a contiguous curb edge around the union of the carriageways.
 const concrete=imageMap('/burger/finish/concrete_tiles_02-Diffuse.webp',.23)
 const grout=imageMap('/burger/finish/concrete_tiles_02-nor_gl.webp',.23,true)
 const ground=new Batch(),roads=new Batch(),curb=new Batch()
 ground.patch([[-680,-360],[680,-360],[680,1150],[-680,1150]],[],0,C(0xfafafa))
 const paving=ground.finish(base,new T.MeshStandardMaterial({map:concrete,normalMap:grout,normalScale:new T.Vector2(.48,.48),roughness:.83}))
 for(const [loop,...holes] of plan.pavement){
  roads.patch(loop,holes,.014,C(0xffffff))
  for(const ring of [loop,...holes])for(let j=0;j<ring.length;j++){
   const [x,z]=ring[j],[u,v]=ring[(j+1)%ring.length]
   const d=Math.hypot(u-x,v-z)
   if(d<.05)continue
   curb.wall(x,z,u,v,.016,.115,C(0x838383),d,1)
   if(d>1.5)box((x+u)*.5,.076,(z+v)*.5,d,.138,.24,0xbbbab0,Math.atan2(z-v,u-x),flat)
  }
 }
 const asp=imageMap('/burger/finish/clean_asphalt-Diffuse.webp',.17)
 const norm=imageMap('/burger/finish/clean_asphalt-nor_gl.webp',.17,true)
 const rough=imageMap('/burger/finish/clean_asphalt-Rough.webp',.17,true)
 const pavement=new T.MeshStandardMaterial({map:asp,normalMap:norm,roughnessMap:rough,normalScale:new T.Vector2(.27,.27),roughness:.95,color:0xe2e2e2})
 // Pool the light from the two rows of street lamps at pavement level.
 const night={value:0}
 for(const mat of [pavement,paving.material,flat]){
  mat.onBeforeCompile=shader=>{
   shader.uniforms.night=night
   shader.vertexShader='varying vec3 surface;\n'+shader.vertexShader.replace('#include <project_vertex>',`
    #include <project_vertex>
    surface=transformed;
    #ifdef USE_INSTANCING
     surface=(instanceMatrix*vec4(surface,1.)).xyz;
    #endif`)
   shader.fragmentShader='varying vec3 surface; uniform float night;\n'+shader.fragmentShader.replace('#include <emissivemap_fragment>',`
    #include <emissivemap_fragment>
    if(night>.001 && surface.z>73. && surface.z<661.){
     float x=abs(surface.x-26.-.027*surface.z)-12.16;
     float z=mod(surface.z-98.+16.75,33.5)-16.75;
     totalEmissiveRadiance+=night*diffuseColor.rgb*vec3(1.56,1.02,.59)*exp(-.008*x*x-.01*z*z);
    }`)
  }
 }
 roads.finish(base,pavement)
 curb.finish(base,new T.MeshStandardMaterial({side:T.DoubleSide}))
 // White lane dashes, double yellow, zebra crossings and stopping lines.
 const white=0xe7e3d7, yellow=0xf7ad22
 function stripe(x,z,u,v,size,color){
  const d=Math.hypot(u-x,v-z)
  if(d<.04)return
  box((x+u)/2,.023,(z+v)/2,d,.009,size,color,Math.atan2(z-v,u-x),flat)
 }
 for(const [line,width,lanes,one,name,major] of plan.roads){
  if(lanes<2)continue
  let len=0
  for(let i=1;i<line.length;i++){
   const [x,z]=line[i-1],[u,v]=line[i],d=Math.hypot(u-x,v-z)
   if(d<.1)continue
   const dx=(u-x)/d,dz=(v-z)/d
   const paint=(off,start,end,wide,col)=>stripe(x-dz*off+dx*start,z+dx*off+dz*start,x-dz*off+dx*end,z+dx*off+dz*end,wide,col)
   if(major&&d>6){
    for(const side of [-1,1])paint(side*(width/2-.37),.12,d-.12,.12,side===-1&&one?yellow:white)
   }
   for(let j=1;j<lanes;j++){
    const off=width*(j/lanes-.5)
    if(!one && Math.abs(off)<.3)paint(off,0,d,.145,yellow)
    else for(let s=-(len%8);s<d;s+=8)if(s+3.35>0)paint(off,Math.max(s,0),Math.min(d,s+3.35),.146,white)
   }
   len+=d
  }
 }
 const axis=z=>26+.027*z
 const xwalk=(x,z,angle,w)=>{
  for(let s=-w/2;s<w/2;s+=1.05)box(x+s*Math.cos(angle),.035,z-s*Math.sin(angle),.5,.01,5.15,white,angle,flat)
  for(const side of [-1,1])box(x+side*6*Math.sin(angle),.036,z+side*6*Math.cos(angle),w,.012,.36,white,angle,flat)
 }
 for(const z of [107,202,373,483,603])xwalk(z>600?33:axis(z),z,.027,24)
 xwalk(-6,637,-PI/2-.02,29);xwalk(76,637,-PI/2,29);xwalk(29,662,0,28)
 const paintArrow=(x,z,a)=>{
  const dx=-Math.sin(a),dz=-Math.cos(a)
  stripe(x,z,x+dx*4,z+dz*4,.23,white)
  for(const sign of [-1,1])stripe(x+dx*4,z+dz*4,x+dx*2.4+dz*.66*sign,z+dz*2.4-dx*.66*sign,.24,white)
 }
 for(const z of [130,227,395,501])for(let lane=0;lane<3;lane++){
  paintArrow(axis(z)+1.6+3.3*lane,z,.027)
  paintArrow(axis(z-44)-1.5-3.3*lane,z-44,PI+.027)
 }
 // City blocks use the source footprint, with height or floor count where present.
 function facade(k,night){
  return canvas(1024,1024,g=>{
   const c=seeded(1229+k)
   g.fillStyle=night?'#000':['#a2acae','#d8d4c9','#68808a','#d4c6aa','#999697','#d4c9ab'][k]
   g.fillRect(0,0,1024,1024)
   for(let j=0;j<8;j++)for(let i=0;i<12;i++){
    const x=i*85.33,y=j*128,gap=[3,10,3,11,5,14][k],h=[116,78,119,94,86,66][k]
    const wide=85.33-gap*2,top=y+10
    const win=c(),blind=c(),lit=c()
    if(night){
     if(lit>.62){g.fillStyle=lit>.88?'#ffdc91':'#8c9699';g.fillRect(x+gap,top,wide,h)}
     continue
    }
    g.fillStyle='rgba(15,24,27,.5)';g.fillRect(x+gap-2,top-3,wide+4,h+6)
    const grad=g.createLinearGradient(x,top,x,top+h)
    grad.addColorStop(0,['#52687a','#334752','#244350','#424d59','#3b4b51','#384c56'][k]);grad.addColorStop(.72,win>.55?'#91a0a5':'#6b899a')
    grad.addColorStop(1,'#415060');g.fillStyle=grad;g.fillRect(x+gap,top,wide,h)
    if(blind>.52){g.fillStyle='rgba(183,185,171,.48)';g.fillRect(x+gap,top,wide,h*win)}
    g.fillStyle='#2c3639';g.fillRect(x+gap,top,wide,4);g.fillRect(x+gap,top+h*.7,wide,2)
    if(k%2){g.fillRect(x+42,top,2,h);g.fillStyle='#dddacc';g.fillRect(x+gap-5,top,3,h)}
    g.fillStyle='#fff3';g.fillRect(x+gap,top+h-2,wide,2)
   }
  })
 }
 const roofs=new Batch(),wallSets=Array.from({length:6},()=>new Batch()),glass=[]
 for(const [loop,h,name] of plan.buildings){
  const xs=loop.map(p=>p[0]),zs=loop.map(p=>p[1])
  const x=(Math.min(...xs)+Math.max(...xs))/2,z=(Math.min(...zs)+Math.max(...zs))/2
  const ex=Math.max(...xs)-Math.min(...xs),ez=Math.max(...zs)-Math.min(...zs)
  const near=Math.abs(x)<172 || Math.abs(z-637)<80
  let k=name.includes('KT')?2:name.includes('교보')?1:name.includes('세종문화')?5:Math.floor(rand()*6)
  const tone=C(pick([0xfffdfa,0xf0ebe6,0xcfdae0,0xbecad5,0xc4bfb8,0xf2f4fc]))
  const count=Math.max(1,Math.round(h/3.75))
  for(let j=0;j<loop.length;j++){
   const [a,b]=loop[j],[u,v]=loop[(j+1)%loop.length],len=Math.hypot(u-a,v-b)
   if(len<.01)continue
   wallSets[k].wall(a,b,u,v,-.05,h+.05,tone,Math.max(1,Math.round(len/2.55))/12,count/8)
   if(near && h>13 && len>6){
    const angle=Math.atan2(b-v,u-a)
    box((a+u)/2,h-.28,(b+v)/2,len+.25,.61,.6,0x999c9a,angle)
    box((a+u)/2,4.5,(b+v)/2,len+.28,.39,1.1,0x6b7071,angle,steel)
    if(Math.abs(x)<130&&len>15){
     const n=Math.ceil(len/(k===2?2.8:5.3))
     for(let f=0;f<n;f++)box(a+(u-a)*f/n,h/2,b+(v-b)*f/n,.42,h,.48,k===2?0x778389:0xc5c3ba,angle)
    }
   }
  }
  roofs.patch(loop,[],h,C(pick([0x7b8480,0x999c97,0x9e9a91,0x63797a])))
  if(h>13 && ex>11 && ez>9){
   box(x,h+1.4,z,ex*.34,2.8,ez*.32,0x868b87)
   if(near){box(x+1,h+4.9,z,.12,5,.12,0x697070,0,steel);box(x+1,h+7.4,z,.21,.24,.21,0xe54e39,0,glow)}
  }
 }
 roofs.finish(base,new T.MeshStandardMaterial())
 wallSets.forEach((walls,k)=>{
  const m=new T.MeshStandardMaterial({side:T.DoubleSide,map:facade(k,false),emissiveMap:facade(k,true),emissive:0xffd09a,emissiveIntensity:0,roughness:k===2?.22:.45,metalness:k%2?.19:.4})
  glass.push(m); walls.finish(base,m,true)
 })
 // Sejong Center's deeply recessed front colonnade, overhang and granite stairs.
 for(let i=0;i<14;i++)box(-43.8+i*.52,1.37-i*.103,374,.57,2.8-i*.2,68,0xa8a498)
 for(let i=0;i<15;i++){
  const z=340+i*4.86
  box(-41.6,11,z,1.45,18,1.13,0xcbbda1);box(-42.1,21.1,z,2.8,3,1.54,0xb6a88a)
 }
 box(-44.9,24,374,12,2,79,0xafa28a);box(-44.9,26,374,13,.52,80,0x8a7b62)
 sign('세 종 문 화 회 관',-38.75,24,374,26,2.25,PI/2,'#63543d','#fff0bb')
 sign('대한민국역사박물관',74.8,28.2,232,30,3.4,-PI/2,'#424d57')
 sign('교보문고',77.3,8.1,552,16,3,-PI/2,'#203843','#f8f3dc')
 sign('오늘의 서울',74.1,21,421,32,17,-PI/2,'#325885','#faf0bc','SEOUL   /   CITY OF LIGHT')
 // Garden ribbon west of Sejong-daero with a stone walking spine down the centre.
 const greens=new Batch(),plants={oak:[],canopy:[],redpine:[],pine:[],gorse:[]}
 function tree(x,z,h,k='oak'){
  const scale={oak:8.8,canopy:8.1,redpine:10.3,pine:12.6,gorse:2.06}
  plants[k].push({x,y:.04,z,s:h/scale[k],r:rand()*PI,tint:rand()})
 }
 function bed(x,z,w,d){
  greens.patch([[x-w/2,z-d/2],[x+w/2,z-d/2],[x+w/2,z+d/2],[x-w/2,z+d/2]],[],.058,C(0xb6c584))
  for(const off of [-1,1])box(x+w/2*off,.09,z,.25,.18,d,0x999387)
 }
 bed(-2,153,25,51)
 for(let i=0;i<7;i++){
  const z=225+i*51
  bed(-19,z,18,40)
  for(let j=0;j<13;j++)tree(-25+rand()*13,z-18+rand()*36,4.6+rand()*5,pick(['canopy','oak','redpine']))
  for(let j=0;j<20;j++)tree(-27+rand()*16,z-20+rand()*40,.55+rand()*1.04,'gorse')
  for(let j=0;j<3;j++){
   box(-8.8,.29,z-13+j*13,.89,.54,4.35,0x988375)
   box(-8.8,.58,z-13+j*13,.93,.06,4.5,0xa37648)
  }
 }
 for(let z=118;z<590;z+=11.3){
  if(z<153 || (z>170&&z<195))continue
  tree(axis(z)+18.4+rand(),z,6+rand()*3,pick(['oak','canopy','redpine']))
  if(z>240&&z<470&&Math.abs(z-338)>27)tree(axis(z)-16,z,4.1+rand()*1.8,'oak')
 }
 for(let i=0;i<245;i++){
  const x=rand()*740-370,z=-16-rand()*163
  if(Math.abs(x)>42)tree(x,z,7+rand()*10,pick(['pine','redpine','oak']))
 }
 for(const [x,z] of plan.trees)if(Math.abs(x)>75)tree(x,z,4+rand()*5,'oak')
 for(const z of [612,660])for(let x=-430;x<460;x+=15)if(Math.abs(x)>82)tree(x,z+rand()*2,5+rand()*3,'canopy')
 greens.finish(base,new T.MeshStandardMaterial({map:imageMap('/golf/nature/leafy_grass.webp',.22),roughness:1}))
 const foliage=[]
 for(const [kind,list] of Object.entries(plants)){
  const o=addGrove(base,kind,list)
  if(o){o.castShadow=kind!=='gorse';foliage.push(o.material)}
 }
 // Avenue luminaires, Korean street name panels and 4-aspect signal heads.
 for(let z=98;z<639;z+=33.5)for(const side of [-1,1]){
  const x=axis(z)+side*14.6
  box(x,4.5,z,.149,9,.149,0x4a5056,0,steel)
  box(x,1,z,.245,2,.245,0x49545a,0,steel)
  box(x-side*1.17,9,z,2.55,.108,.12,0x6f7879,0,steel)
  box(x-side*2.44,8.92,z,.97,.09,.35,0xffe4ab,0,glow)
  box(x+side*.63,6.4,z,1.05,2.85,.064,z%2>.9?0x255395:0x9b4934)
 }
 for(const z of [104,198,369,479,605]){
  const x=axis(z)+13.7
  box(x,3.16,z,.21,6.32,.21,0x525961,0,steel)
  box(x-5.6,6.26,z,11.4,.2,.21,0x596065,0,steel)
  for(const i of [3,9]){
   box(x-i,6.09,z,2.04,.56,.37,0x161b1c)
   for(let j=0;j<4;j++)box(x-i-.68+j*.45,6.09,z+.2,.298,.29,.06,j===3?0x21ff94:0x283536,0,glow)
  }
  sign('세종대로',x-5.9,6.27,z+.14,3.1,.86,0,'#154395','#fff','Sejong-daero')
 }
 for(const [x,z,text,sub] of [[34,151,'← 사직로    율곡로 →','Sajik-ro                  Yulgok-ro'],[42,545,'↑ 광화문    시청 ↓','Gwanghwamun           City Hall']]){
  box(x+10,3.7,z,.29,7.4,.29,0x7d8589,0,steel);box(x+3.2,7.4,z,13.8,.24,.24,0x858b89,0,steel)
  sign(text,x,6.97,z+.16,8.6,2.1,0,'#155e49','#ffffff',sub)
 }
 // Rows of low granite bollards along the square.
 for(let z=122;z<604;z+=4)if(![202,373,483].some(v=>Math.abs(z-v)<6)){
  const x=axis(z)-13.1-(z>490?(z-490)*.061:0)
  box(x,.43,z,.2,.86,.2,0x494947,0,steel)
  box(x,.74,z,.22,.09,.22,0xffca45)
 }
 for(const [m,list] of boxes){
  const mesh=new T.InstancedMesh(new T.BoxGeometry(),m,list.length)
  list.forEach(([x,y,z,w,h,d,color,yaw],i)=>{
   unit.position.set(x,y,z);unit.scale.set(w,h,d);unit.rotation.y=yaw;unit.updateMatrix()
   mesh.setMatrixAt(i,unit.matrix);mesh.setColorAt(i,C(color))
  })
  mesh.receiveShadow=m!==glow;mesh.castShadow=m===steel||m===stone;base.add(mesh)
 }
 return {base,foliage,glass,night}
}
