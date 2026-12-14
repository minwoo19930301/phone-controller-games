// All coordinates in metres. X is east. Negative Z is north.
import * as T from 'three'
import {surfaceMaps,cladding,shopAtlas,publicArt} from './facades/finish.js'
import {weatherMask,weatherFloor} from './weathering.js'
import {buildingAt,TUNNEL} from './levels.mjs'
import {LOBBIES,lobbyFace,LOBBY_CLEARANCE,OPENING} from './lobbies.mjs'
import {addGrove} from '../golf/nature.js'
import {mobile,lean} from './quality.mjs'
import {drawing,signBatch,phoneWalls,phoneGrove} from './scene-budget.js'
const PI=Math.PI, C=v=>new T.Color(v)
export const imageMap=(path,tile=1,linear=false)=>{
 const map=new T.TextureLoader().load(path)
 map.wrapS=map.wrapT=T.RepeatWrapping;map.anisotropy=lean?2:mobile?4:8;map.repeat.set(tile,tile)
 if(!linear)map.colorSpace=T.SRGBColorSpace
 return map
}
function canvas(w,h,draw){
 const g=drawing(w,h),c=g.canvas;draw(g,w,h)
 const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.wrapS=t.wrapT=T.RepeatWrapping;t.anisotropy=lean?1:mobile?2:8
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
 wall(x,z,x2,z2,y,height,c,u=1,v=1,u0=0,v0=0){
  const i=this.positions.length/3
  this.point(x,y,z,u0,v0,c);this.point(x,y+height,z,u0,v,c)
  this.point(x2,y+height,z2,u,v,c);this.point(x2,y,z2,u,v0,c)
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
 const panels=mobile?signBatch(base):null
 const stone=new T.MeshStandardMaterial({roughness:.84}),steel=new T.MeshStandardMaterial({metalness:.48,roughness:.36})
 const glow=new T.MeshBasicMaterial(),flat=new T.MeshStandardMaterial({roughness:.91})
 const trim=new T.MeshStandardMaterial({metalness:.58,roughness:.34})
 const roofExtras=new T.MeshStandardMaterial({roughness:.76})
 function box(x,y,z,w,h,d,color,yaw=0,mat=stone,roll=0){
  if(mobile&&(mat===trim||mat===roofExtras))mat=steel
  if(!boxes.has(mat))boxes.set(mat,[])
  boxes.get(mat).push([x,y,z,w,h,d,color,yaw,roll])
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
  m.position.set(x,y,z);m.rotation.y=yaw;base.add(m);return m
 }
 // Street paving with a contiguous curb edge around the union of the carriageways.
 const concrete=imageMap(lean?'/seoul/mobile/pavement.webp':'/burger/finish/concrete_tiles_02-Diffuse.webp',.23)
 const grout=mobile?null:imageMap('/burger/finish/concrete_tiles_02-nor_gl.webp',.23,true)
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
 const asp=imageMap(lean?'/seoul/mobile/asphalt.webp':'/burger/finish/clean_asphalt-Diffuse.webp',.17)
 const norm=mobile?null:imageMap('/burger/finish/clean_asphalt-nor_gl.webp',.17,true)
 const rough=mobile?null:imageMap('/burger/finish/clean_asphalt-Rough.webp',.17,true)
 const pavement=new T.MeshStandardMaterial({map:asp,normalMap:norm,roughnessMap:rough,normalScale:new T.Vector2(.27,.27),roughness:.95,color:0xe2e2e2})
 // Pool the light from the two rows of street lamps at pavement level.
 const night={value:0},wearMap=weatherMask(),cutDeck={value:0}
 flat.defines.ROAD_PAINT=1
 for(const mat of [pavement,paving.material,flat]){
  mat.onBeforeCompile=shader=>{
   shader.uniforms.night=night
   weatherFloor(shader)
   // Cut the actual paving, asphalt and paint together. The centre remains a
   // second, traversable street above the tunnel for ground-level cameras.
   const t=TUNNEL
   shader.uniforms.cutDeck=cutDeck
   shader.fragmentShader='uniform float cutDeck;\n'+shader.fragmentShader.replace('#include <clipping_planes_fragment>',`
    #include <clipping_planes_fragment>
    if(abs(surface.x-${t.x})<${t.w/2} && surface.z>${t.z0}. && surface.z<${t.z3}.
        && (surface.z<${t.z1}. || surface.z>${t.z2}. || cutDeck>.5)) discard;
   `)
   shader.fragmentShader='uniform float night;\n'+shader.fragmentShader
    .replace('#include <emissivemap_fragment>',`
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
 const textures=mobile?null:surfaceMaps(imageMap)
 const rooms=mobile?null:shopAtlas(canvas)
 const roofs=new Batch(),wallSets=Array.from({length:mobile?1:8},()=>new Batch()),glass=[]
 const illuminated=new T.MeshStandardMaterial({roughness:.4,emissive:0xffdca1})
 glass.push(illuminated)
 const detailRand=seeded(1139)
 const roofSites=new Set(LOBBIES.map(l=>l.index))
 for(const [index,[outline,h,name]] of plan.buildings.entries()){
  const area=outline.reduce((sum,[x,z],i)=>{
   const [u,v]=outline[(i+1)%outline.length]
   return sum+x*v-z*u
  },0)
  // Face normals point outwards even when a footprint arrived clockwise.
  const loop=area>0?outline:outline.slice().reverse()
  const xs=loop.map(p=>p[0]),zs=loop.map(p=>p[1])
  const x=(Math.min(...xs)+Math.max(...xs))/2,z=(Math.min(...zs)+Math.max(...zs))/2
  const ex=Math.max(...xs)-Math.min(...xs),ez=Math.max(...zs)-Math.min(...zs)
  const near=mobile?Math.abs(x)<120&&z>5&&z<690:Math.abs(x)<172||Math.abs(z-637)<80
  const hero=name.includes('KT')?2:name.includes('교보')?6:name.includes('대한민국역사')?7:name.includes('세종문화')?5:null
  const k=hero??Math.floor(rand()*6)
  const tone=C(hero===null?pick([0xfffdfa,0xf0ebe6,0xcfdae0,0xbecad5,0xc4bfb8,0xf2f4fc]):0xffffff)
  if(mobile)tone.multiply(C([0x889799,0xb8afa4,0x606e76,0xab9b87,0xb2aba9,0xc6b79f,0x8a544a,0xe7dfd2][k]))
  const count=Math.max(1,Math.round(h/(k===7?4:3.78)))
  const level=h/count
  for(let j=0;j<loop.length;j++){
   const [a,b]=loop[j],[u,v]=loop[(j+1)%loop.length],len=Math.hypot(u-a,v-b)
   if(len<.01)continue
   const bays=Math.max(1,Math.round(len/[2.4,2.65,2.92,2.1,2.64,3.42,2.06,3.03][k]))
   const material=k===6&&Math.abs(v-b)<8?2:k
   const facade=wallSets[mobile?0:material],lobby=lobbyFace(a,b,u,v)
   if(lobby){
    // Split the original textured face, preserving continuous window UVs.
    // Do not leave closed shop glass or a decorative post over the opening.
    const half=OPENING/2,offset=half/len
    const left=lobby.x-half*lobby.tx,start=lobby.z-half*lobby.tz
    const right=lobby.x+half*lobby.tx,end=lobby.z+half*lobby.tz
    const mid=.5+lobby.shift/len
    const lo=bays*(mid-offset),hi=bays*(mid+offset)
    facade.wall(a,b,left,start,-.05,h+.05,tone,lo,count)
    facade.wall(left,start,right,end,LOBBY_CLEARANCE,h-LOBBY_CLEARANCE,tone,hi,count,lo,count*(LOBBY_CLEARANCE+.05)/(h+.05))
    facade.wall(right,end,u,v,-.05,h+.05,tone,bays,count,hi)
   }else facade.wall(a,b,u,v,-.05,h+.05,tone,bays,count)
   if(!near||h<=11||len<5)continue
   const tx=(u-a)/len,tz=(v-b)/len,nx=tz,nz=-tx,angle=Math.atan2(-tz,tx)
   const part=(s,y,q,w,height,depth,col,mat=trim)=>
    box(a+tx*s+nx*q,y,b+tz*s+nz*q,w,height,depth,col,angle,mat)
   part(len*.5,h-.28,.10,len+.25,.61,.6,0x999c9a,stone)
   part(len*.5,level,.23,len+.19,.41,1.05,0x626b72,steel)
   const street=Math.abs(x)<135&&z>20&&z<710&&len>9&&
      ((x>0?nx<-.3:nx>.3)||Math.abs(nz)>.85)
   if(!street||mobile&&hero===null)continue
   const step=len/bays
   const pier=[0x738589,0xada592,0x51656e,0xa69983,0x7b7878,0x9c9279,0x643a32,0xd9d9d3][k]
   const span=k===2||k===7?1:2
   for(let f=0;f<=bays;f+=span){
    const lift=lobby&&Math.abs(f*step-len*.5-lobby.shift)<OPENING*.5+.24?level:0
    part(f*step,(h+lift)*.5,.04,k===2?.17:.29,h-lift,k===7?.56:.33,pier)
    if(!lift)part(f*step,level/2,.15,.38,level,.38,0x625f58)
   }
   if(k===7||k===2||k===6||k===5){
    for(let f=2;f<count;f++){
     part(len*.5,level*f,k===7?.5:.14,len+.27,k===7?.22:.14,k===7?1.3:.46,pier)
     if(k===6)part(len*.5,level*(f+.408),.125,len,.083,.22,0x412820)
    }
   }
   // Recessed main doors, projecting metal canopy, handles and lit soffit.
   if(len>14&&!lobby){
    const mid=len*.5, width=Math.min(11.7,len*.51)
    part(mid,.12,.58,width+.96,.22,1.4,0x9c978f)
    part(mid,.07,1.62,width+1.27,.13,.76,0xb3aca4)
    part(mid,level-.37,1.35,width,.16,2.94,0x344650)
    part(mid,level-.27,2.79,width+.12,.29,.12,0x6a777c)
    part(mid,level-.469,2.52,width-.43,.04,.085,0xe6d5b3,illuminated)
    for(const side of [-1,1]){
     part(mid+side*(width*.5-.32),level*.46,2.52,.138,level-.66,.138,0x47505a)
     part(mid+side*1.31,1.52,.2,.13,2.81,.16,0x373f44)
     part(mid+side*.175,1.43,.33,.045,.91,.052,0xc6b595)
    }
    part(mid,1.56,.16,2.64,2.75,.055,0x20313a)
    part(mid,1.56,.22,.034,2.75,.062,0x8f9292)
    part(mid,2.92,.195,2.95,.125,.29,0x454d55)
   }
  }
  roofs.patch(loop,[],h,C(pick([0x7b8480,0x999c97,0x9e9a91,0x63797a])),.1)
  if(!roofSites.has(index)&&h>13&&ex>11&&ez>9){
   box(x,h+1.4,z,ex*.34,2.8,ez*.32,0x868b87)
   if(near&&!mobile){
    box(x+1,h+4.9,z,.12,5,.12,0x697070,0,steel)
    box(x+1,h+7.4,z,.21,.24,.21,0xe54e39,0,glow)
    box(x,h+2.85,z,ex*.34+.5,.2,ez*.32+.5,0x566568,0,roofExtras)
    if(Math.abs(x)<150){
     for(let row=0;row<2;row++){
      const fanX=x+(row?1:-1)*Math.min(2.1,ex*.08)
      box(fanX,h+3.4,z,2.06,.97,2.04,0xa2a79e,0,roofExtras)
      box(fanX,h+3.92,z,1.82,.11,1.8,0x283438,0,roofExtras)
      for(let i=0;i<5;i++)box(fanX+i*.34-.68,h+4,z,.091,.058,1.78,0x818784,0,roofExtras)
     }
     const shaft=detailRand()*3+1.8
     box(x-1.4,h+3+shaft/2,z+1.32,.14,shaft,.14,0x676f74,0,roofExtras)
    }
   }
  }
 }
 roofs.finish(base,mobile?new T.MeshLambertMaterial():new T.MeshStandardMaterial({...textures[1],normalScale:new T.Vector2(.3,.3),color:new T.Color(2,2,2)}))
 wallSets.forEach((walls,k)=>{
  const m=mobile?phoneWalls(night,wearMap):cladding(k,textures,night,rooms,wearMap)
  glass.push(m);walls.finish(base,m,true)
 })
 // Sejong Center's deeply recessed front colonnade, overhang and granite stairs.
 for(let i=0;i<14;i++)box(-43.8+i*.52,1.37-i*.103,374,.57,2.8-i*.2,68,0xa8a498)
 for(let i=0;i<15;i++){
  const z=340+i*4.86
  box(-41.6,11,z,1.45,18,1.13,0xcbbda1);box(-42.1,21.1,z,2.8,3,1.54,0xb6a88a)
 }
 box(-44.9,24,374,12,2,79,0xafa28a);box(-44.9,26,374,13,.52,80,0x8a7b62)
 sign('세 종 문 화 회 관',-38.75,24,374,26,2.25,PI/2,'#63543d','#fff0bb')
 sign('대한민국역사박물관',74.61,29.5,234,22.4,2.49,-PI/2-.013,'#424d57')
 sign('교보문고',77.3,6.45,552,16,2.38,-PI/2,'#203843','#f8f3dc')
 publicArt(base,canvas,box,trim,night)
 // Stone ribs, ceiling beams and the shadow gap behind the theatre colonnade.
 for(let i=0;i<15;i++){
  const z=340+i*4.86
  for(let d=0;d<4;d++)box(-40.835,11.08,z-.409+.27*d,.114,17.82,.12,0x958875)
  box(-41.65,20.75,z,4.98,.38,1.94,0x716352)
  box(-40.41,21.59,z,2.35,.72,2.15,0xc1b292)
  box(-41.4,22.18,z,5.4,.46,2.68,0x9e8f75)
 }
 box(-44.04,12.65,374,.62,20,72,0x353536,0,stone)
 for(let i=0;i<51;i++)box(-43.58,12.65,339+i*1.42,.11,19.86,.128,0x8d816b,0,trim)
 for(let i=0;i<4;i++)box(-44.5,25.36+i*.18,374,13.4,.095,80,0xb4a688)
 // Bronze rails at the top of the steps, foyer lanterns and entrance recesses.
 const foyer=new T.MeshStandardMaterial({color:0x7295a3,metalness:.33,roughness:.2,emissive:0x94703f})
 glass.push(foyer)
 for(let j=0;j<14;j++){
  const z=342.43+4.86*j
  box(-43.24,5.45,z,.18,5.55,4.33,0xcfc2a9,0,foyer)
  for(const side of [-1,1]){
   box(-43.09,5.45,z+side*1.34,.14,5.59,.12,0x9e8667,0,trim)
   box(-42.96,4.49,z+side*.19,.11,1.17,.05,0xf2e2b2,0,trim)
  }
  box(-43.09,5.45,z,.14,5.59,.07,0x826844,0,trim)
  box(-43.08,6.25,z,.14,.131,4.39,0x8b765f,0,trim)
  box(-42.33,8.28,z,2.45,.34,4.45,0xb09875)
  box(-41.28,8.04,z,.28,.094,3.46,0xe0d8bd,0,illuminated)
  box(-43.24,14.8,z,.21,11.79,.14,0x745d41,0,trim)
 }
 for(const z of [342,355,367,381,393,406]){
  box(-40.42,2.381,z,7.51,.078,.078,0xb39a65,0,trim,-Math.atan(.203/.52))
  for(let j=0;j<14;j+=3)box(-43.8+j*.52,3.27-j*.203,z,.055,.94,.055,0xad996b,0,trim)
 }
 box(-38.61,22.69,374,.38,.14,78,0xe1ae6d,0,illuminated)
 box(-38.66,23.15,374,.51,.28,78,0xb2a685)

 // Garden ribbon west of Sejong-daero with a stone walking spine down the centre.
 const trees=[],greens=new Batch(),plants={oak:[],canopy:[],redpine:[],pine:[],gorse:[]}
 function tree(x,z,h,k='oak'){
  const scale={oak:8.8,canopy:8.1,redpine:10.3,pine:12.6,gorse:2.06}
  if(buildingAt(x,z,2.4))return
  if(mobile){trees.push({x,z,h,kind:k,r:rand()*PI,tint:rand()});return}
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
 greens.finish(base,mobile?new T.MeshLambertMaterial({color:0x758461}):new T.MeshStandardMaterial({map:imageMap('/golf/nature/leafy_grass.webp',.22),roughness:1}))
 const foliage=mobile?[phoneGrove(base,trees)]:[]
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
  // Two failed crossarm brackets. Rotate the entire assembly about the
  // pole and keep the dark signal heads, lenses and name panel attached.
  const drop=z===104?.15:z===479?.096:0
  const c=Math.cos(drop),s=Math.sin(drop)
  const head=(u,y)=>[x-u*c-y*s,6.26-u*s+y*c]
  box(...head(5.6,0),z,11.4,.2,.21,0x596065,0,steel,drop)
  for(const i of [3,9]){
   box(...head(i,-.17),z,2.04,.56,.37,0x161b1c,0,stone,drop)
   for(let j=0;j<4;j++)box(...head(i+.68-j*.45,-.17),z+.2,.298,.29,.06,
     !drop&&j===1&&z!==369?0xd29133:0x222829,0,glow,drop)
  }
  sign('세종대로',...head(5.9,.01),z+.14,3.1,.86,0,'#154395','#fff','Sejong-daero').rotation.z=drop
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
 if(mobile){
  // Include all flat exhibition art and traffic signs, after the damaged
  // signs have received their final rotation.
  for(const o of base.children.slice()){
   if(o.geometry?.type!=='PlaneGeometry'||!o.material.map?.isCanvasTexture)continue
   const {width,height}=o.geometry.parameters
   o.scale.set(width,height,1);o.updateMatrix()
   panels.add(o.material.map,o.matrix);base.remove(o)
   o.geometry.dispose();o.material.dispose()
  }
  panels.finish()
 }
 for(const [m,list] of boxes){
  // Paving edges already have upright faces in the curb batch. Only the
  // top face of each road marking or curb cap can be seen from the street.
  const geometry=mobile&&m===flat?new T.PlaneGeometry().rotateX(-PI/2).translate(0,.5,0):new T.BoxGeometry()
  const mesh=new T.InstancedMesh(geometry,m,list.length)
  list.forEach(([x,y,z,w,h,d,color,yaw,roll],i)=>{
   unit.position.set(x,y,z);unit.scale.set(w,h,d);unit.rotation.set(0,yaw,roll);unit.updateMatrix()
   mesh.setMatrixAt(i,unit.matrix);mesh.setColorAt(i,C(color))
  })
  mesh.receiveShadow=m!==glow;mesh.castShadow=m===steel||m===stone;base.add(mesh)
 }
 return {base,foliage,glass,night,cutDeck}
}
