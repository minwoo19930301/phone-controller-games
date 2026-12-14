// Street, underpass and elevator landings share dimensions with levels.mjs.
// Instanced surfaces and one atlas keep the number of draws independent of building count.
import * as T from 'three'
import { BUILDINGS, TUNNEL, TUNNEL_BLOCKS, LOBBY_HEIGHT, DECK_BOTTOM, buildingAt, inTunnel, groundY } from './levels.mjs'
import { accessible } from './entrances.mjs'
import { LOBBIES,LOBBY_CLEARANCE,LOBBY_CEILING,OPENING,lobbyPoint } from './lobbies.mjs'
import { buildBoundary } from './boundary.mjs'
import { weatherMask } from './weathering.js'
import { createCollapse } from './collapse.js'

import {mobile,lean} from './quality.mjs'
import {drawing} from './scene-budget.js'

function signAtlas(root,owner) {
 const g=drawing(1024,1024,lean?384:512),c=g.canvas,pos=[],uv=[],idx=[],rows=new Map(),owners=[]
 function panel(text,color,x,y,z,w,h,yaw=0,u0=0,u1=1){
  if(!rows.has(text)){
   const i=rows.size
   rows.set(text,i)
   g.save();g.translate(0,128*i)
   g.fillStyle='#14202a';g.fillRect(0,0,1024,128)
   g.fillStyle='#'+new T.Color(color).getHexString()
   g.fillRect(0,0,23,128);g.fillRect(1001,0,23,128)
   g.fillStyle='#eef8ef';g.textBaseline='middle';g.textAlign='center'
   g.font='800 90px "Pretendard Variable", sans-serif'
   if(text.startsWith('↓ 입구 ')){
    g.fillStyle='#d9ff76';g.fillRect(0,0,395,128)
    g.fillStyle='#142517';g.font='900 102px "Pretendard Variable", sans-serif'
    g.fillText('↓ 입구',198,67,364)
    g.fillStyle='#fff';g.font='800 82px "Pretendard Variable", sans-serif'
    g.fillText(text.slice(5),696,66,555)
   }else g.fillText(text,512,66,944)
   g.restore()
  }
  const i=rows.get(text), a=pos.length/3, u=Math.cos(yaw),v=-Math.sin(yaw)
  for(const [dx,dy] of [[-1,-1],[1,-1],[1,1],[-1,1]]){
   pos.push(x+u*w*dx/2,y+h*dy/2,z+v*w*dx/2)
   uv.push(u0+(.5+dx*.499)*(u1-u0),1-(i+.5-dy*.48)/8)
  }
  owners.push(owner())
  idx.push(a,a+1,a+2,a,a+2,a+3)
 }
 function finish(){
  const geo=new T.BufferGeometry(),map=new T.CanvasTexture(c)
  map.colorSpace=T.SRGBColorSpace;map.anisotropy=mobile?1:8
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  geo.setIndex(idx)
  const mesh=new T.Mesh(geo,new T.MeshBasicMaterial({map,toneMapped:false}))
  mesh.name='층별 안내';root.add(mesh)
  return hidden=>{
   let n=0
   for(let i=0;i<idx.length;i++)if(!hidden.has(owners[Math.floor(i/6)]))geo.index.array[n++]=idx[i]
   geo.index.needsUpdate=true
   geo.setDrawRange(0,n)
  }
 }
 return {panel,finish}
}

export function buildLevels(scene,city){
 const root=new T.Group()
 root.name='지하차도·상가';scene.add(root)
 let owner=null
 const banners=signAtlas(root,()=>owner), cut={value:new T.Vector4(0,0,-1,-1)}
 const stone=new T.MeshStandardMaterial({roughness:.83}), metal=new T.MeshStandardMaterial({roughness:.39,metalness:.61})
 const glass=new T.MeshStandardMaterial({roughness:.18,metalness:.65,envMapIntensity:1.5})
 const lamp=new T.MeshBasicMaterial({toneMapped:false})
 const t=TUNNEL, batches=new Map(), unit=new T.Object3D(), cube=new T.BoxGeometry()
 for(const mat of [stone,metal,glass,lamp]){
  mat.onBeforeCompile=shader=>{
   shader.uniforms.clipRoom=cut
   shader.uniforms.cutDeck=city.cutDeck
   shader.uniforms.wearMap=weatherMask()
   shader.vertexShader='varying vec3 levelPos;\n'+shader.vertexShader.replace('#include <project_vertex>',`
    #include <project_vertex>
    levelPos=(instanceMatrix*vec4(transformed,1.)).xyz;
   `)
   shader.fragmentShader='varying vec3 levelPos; uniform sampler2D wearMap; uniform vec4 clipRoom; uniform float cutDeck;\n'+shader.fragmentShader
    .replace('#include <clipping_planes_fragment>',`
     #include <clipping_planes_fragment>
     if(levelPos.y>=${LOBBY_HEIGHT-.01} && all(lessThan(abs(levelPos.xz-clipRoom.xy),clipRoom.zw)))discard;
     if(cutDeck>.5 && levelPos.y> -1.7 && abs(levelPos.x-${t.x})<${t.w/2+.13}
      && levelPos.z>${t.z1-1}. && levelPos.z<${t.z2+1}.)discard;
    `)
   if(mat===stone)shader.fragmentShader=shader.fragmentShader
    .replace('#include <color_fragment>',`
     #include <color_fragment>
     vec2 wallUV=levelPos.xz+levelPos.y*vec2(.6714,.94);
     vec4 grain=texture2D(wearMap,wallUV*.077);
     vec4 dirt=texture2D(wearMap,wallUV*.41);
     diffuseColor.rgb*=.58+.48*grain.b+.28*dirt.a+.11*dirt.b-.44*grain.r;
    `)
    .replace('#include <emissivemap_fragment>',`
     #include <emissivemap_fragment>
     if(levelPos.y<-.15){
      float row=abs(mod(levelPos.z-1.,6.)-3.);
      float x=abs(levelPos.x-${t.x})-2.95;
      float spill=exp(-.26*(x*x+row*row));
      totalEmissiveRadiance+=diffuseColor.rgb*vec3(.72,.9,1.14)*(.16+spill*.36);
     }else if(levelPos.y<3.81){
      totalEmissiveRadiance+=diffuseColor.rgb*vec3(.16,.125,.088);
     }
    `)
  }
 }
 function box(x,y,z,w,h,d,color,mat=stone,rx=0,ry=0,rz=0){
  if(!batches.has(mat))batches.set(mat,[])
  unit.position.set(x,y,z);unit.scale.set(w,h,d)
  unit.rotation.set(rx,ry,rz,'YXZ');unit.updateMatrix()
  batches.get(mat).push([unit.matrix.clone(),new T.Color(color),owner])
 }
 const dark=0x26333c,alum=0x8d999e,amber=0xf5b627,warm=0xffe1a4,ice=0xa0f2fe
 function crate(o){
  const {x,z,w,d,y,h}=o
  box(x,y+h/2,z,w,h,d,0x8c6746)
  for(const side of [-1,1]){
   for(const u of [-1,1]){
    box(x+side*(w/2-.07),y+h/2,z+u*d/2,.125,h,.075,0x594126)
    box(x+side*w*.32,y+h/2,z+u*d/2,.065,h,.105,0x34424b,metal)
   }
   box(x,y+h*.5+side*(h/2-.08),z,w+.04,.16,d+.12,0xc59a66)
   box(x+side*w*.32,y+h+.025,z,.07,.055,d+.11,0x34424b,metal)
   box(x,y+h*.51,z+side*(d/2+.014),w*.27,.25,.02,0xcfc3ab)
  }
 }

 // Two level portions and ramps fitted exactly between the datums.
 function slope(x,z0,z1,w,color,dy=0,thickness=.025){
  const start=groundY(t.x,z0),end=groundY(t.x,z1)
  const tilt=-Math.atan2(end-start,z1-z0)
  box(x,(start+end)/2+dy-thickness/2,(z0+z1)/2,w,thickness,Math.hypot(z1-z0,end-start)+.012,color,stone,tilt)
 }
 for(const [from,to] of [[t.z0,t.z1],[t.z1,t.z2],[t.z2,t.z3]]){
  slope(t.x,from,to,t.w+.08,0x545b62,.024,.24)
  for(const s of [-1,1]){
   slope(t.x+s*.125,from,to,.095,amber,.04)
   slope(t.x+s*3.8,from,to,.135,0xd1d5cf,.043)
   slope(t.x+s*4.42,from,to,.57,0x7c8584,.165,.18)
   // The blue masonry course only begins after the trench is deep enough.
   const first=Math.max(from,t.z0+12),last=Math.min(to,t.z3-12)
   slope(t.x+s*4.725,first,last,.16,0x367d9d,1.34,.37)
   slope(t.x+s*4.723,first,last,.17,0xe4f3e4,1.14,.052)
   for(let z=from+1.4;z<to-.5;z+=3){
    const y=groundY(t.x,z)
    if(y<-.56)box(t.x+s*4.745,y+.49,z,.12,.13,.34,amber,lamp)
   }
  }
 }
 for(const s of [-1,1]){
  // Segmented retaining walls, seams, pillar caps and continuous top rails.
  const x=t.x+s*(t.w/2+.18)
  for(let z=t.z0;z<t.z3;z+=2){
   box(x,-3.5,z+1,.36,7,2.005,0x888c8b)
   box(x-s*.18,-3.5,z+.004,.03,6.99,.039,0x51585e)
  }
  for(const [a,b] of [[t.z0+1,t.z1],[t.z2,t.z3-1]]){
   box(x,.34,(a+b)/2,.43,.69,b-a,0x9a9a94)
   box(x,.95,(a+b)/2,.107,.101,b-a,alum,metal)
   for(let z=a+.5;z<b;z+=2.5){
    box(x,.8,z,.09,.32,.1,dark,metal)
    box(x,.618,z,.45,.103,.45,amber,lamp)
   }
  }
 }
 for(const o of TUNNEL_BLOCKS){
  if(o.kind==='crate')crate(o)
  if(o.kind==='column'){
   box(o.x,o.y+o.h/2,o.z,o.w,o.h,o.d,0x999998)
   for(let i=0;i<4;i++)box(o.x,o.y+.39+i*.32,o.z,o.w+.05,.32,o.d+.035,i%2?amber:dark)
  }
 }
 const mid=(t.z1+t.z2)/2
 box(t.x,DECK_BOTTOM/2,mid,t.w,-DECK_BOTTOM-.02,t.z2-t.z1,0x424c50)
 for(let z=t.z1+2;z<t.z2;z+=6){
  box(t.x,-.78,z,t.w,.56,.33,0x67747e)
  for(const s of [-1,1]){
   const x=t.x+s*2.95
   box(x,-1.11,z,.62,.15,2.85,dark,metal)
   box(x,-1.2,z,.42,.055,2.53,ice,lamp)
   for(const i of [0,1])box(t.x+s*(4.18+i*.22),-.88,z,.137,.156,6.01,i?0xa76039:0x84989e,metal)
  }
 }
 for(const s of [-1,1]){
  const z=s<0?t.z1:t.z2
  box(t.x,.52,z-s*.18,t.w+.64,1.04,.36,0x93989b)
  box(t.x,-.48,z,t.w,.92,.41,dark)
  banners.panel('지하차도   •   B1     ↓',0x24cebb,t.x,-.47,z+s*.22,6.6,.83,s<0?Math.PI:0)
  for(const side of [-1,1]){
   for(let j=0;j<6;j++)box(t.x+side*(3.55+j*.196),-.47,z+s*.225,.108,.8,.036,j%2?amber:dark,lamp,0,0,-.18*side)
   for(let k=0;k<4;k++){
    const v=(s<0?t.z0:t.z3)+s*(1.12+k*.96)
    box(t.x+side*2.1,.048,v,3.65,.018,.189,k%2?0xcdcbad:amber)
   }
  }
 }

 for(const b of BUILDINGS){
  owner=b.id
  const {x,z,w,h,d,side,color}=b,a=w/2,f=d/2
  const yaw=side*Math.PI/2,dx=u=>x+u*side
  // Recessed first floor bounded by the same columns, partitions and returns
  // the server uses. All surface markings are shallow enough to walk over.
  box(x,.081,z,w,.067,d,0x777774)
  for(let i=1;i<d;i+=1.25)box(x,.116,z-f+i,w-.15,.007,.022,0x4b535a)
  for(let i=1;i<w;i+=1.25)box(x-a+i,.116,z,.022,.008,d-.15,0x4b535a)
  for(const o of b.blocks){
   if(o.kind==='crate'){crate(o);continue}
   const Y=o.y+o.h/2
   const tint={wall:0x9b9384,column:0x868682,counter:0x694a37,divider:0x455969,parapet:0x918e89,vent:0x737f85,lift:0x343e48,jamb:0x3e4c59}[o.kind]
   box(o.x,Y,o.z,o.w,o.h,o.d,tint)
   switch(o.kind){
    case 'wall':
    case 'column':
     box(o.x,.18,o.z,o.w+.09,.31,o.d+.09,dark)
     box(o.x,2.88,o.z,o.w+.036,.24,o.d+.036,color)
     if(o.kind==='column')box(o.x,3.5,o.z,o.w+.48,.6,o.d+.48,0xa29f97)
     break
    case 'parapet':
     box(o.x,o.y+o.h,o.z,o.w+.08,.12,o.d+.08,dark,metal)
     break
    case 'counter':
     box(o.x,o.h,o.z,o.w+.26,.14,o.d+.27,0xbdaa8b)
     for(let j=-2;j<=2;j++) box(o.x+j,o.h/2,o.z,.04,o.h,o.d+.09,dark,metal)
     box(o.x+1,o.h+.31,o.z,.7,.44,.08,dark,metal,.19)
     break
    case 'vent':
     box(o.x,o.y+.16,o.z,o.w+.25,.33,o.d+.23,0x4e555c)
     box(o.x,o.y+o.h,o.z,o.w+.08,.15,o.d+.12,alum,metal)
     for(const s of [-1,1]){
      box(o.x,Y,o.z+s*o.d/2,o.w-.25,o.h-.46,.075,dark)
      for(let j=-3;j<=3;j++)box(o.x,Y+j*.16,o.z+s*(o.d/2+.05),o.w-.36,.065,.084,alum,metal)
     }
     break
    case 'lift':
     for(const s of [-1,1]){
      box(o.x+side*(o.w/2+.025),o.y+1.37,o.z+s*.68,.05,2.63,1.31,alum,metal)
      box(o.x+side*(o.w/2+.065),o.y+1.37,o.z+s*1.36,.055,2.69,.044,ice,lamp)
     }
     box(o.x+side*(o.w/2+.6),o.y+3,o.z,1.41,.5,3.42,dark,metal)
     banners.panel(o.y?'↓   1F   로비':'↑   RF   옥상',color,o.x+side*(o.w/2+1.32),o.y+3,o.z,3.1,.48,yaw)
     box(b.lift.x,o.y+.137,z,2.2,.024,2.63,0x235461)
     for(const s of [-1,1]){
      box(b.lift.x,o.y+.163,z+s*1.19,2.1,.018,.061,ice,lamp)
      box(b.lift.x+s*1.025,o.y+.163,z,.061,.018,2.34,ice,lamp)
     }
     break
   }
  }
  // Wayfinding, canopy and lanterns in each building's colour.
  for(const s of [-1,1]){
   box(dx(a+.04),1.66,z+s*2.6,.22,3.32,.26,dark,metal)
   // Light both edges, preserving the five- and four-metre door clearances.
   box(dx(a+.167),1.71,z+s*2.6,.078,3.08,.155,0xd9ff76,lamp)
   box(x+s*2.11,1.66,z+f+.066,.24,3.32,.22,dark,metal)
   box(x+s*2.11,1.71,z+f+.195,.15,3.08,.078,0xd9ff76,lamp)
   for(const step of [0,1,2]){
    box(dx(a+.48+step*.72),.034,z+s*1.78,.48,.03,.16,0xd9ff76,lamp)
    box(x+s*1.45,.034,z+f+.48+step*.72,.16,.03,.48,0xd9ff76,lamp)
   }
   box(dx(a+.062),1.54,z+s*(f+3)*.5,.16,2.05,f-4.05,dark,metal)
   for(let j=0;j<3;j++){
    const zz=z+s*(4.3+(f-4.2)*j/3)
    box(dx(a+.16),1.57,zz,.041,1.79,(f-4.2)/3-.12,0x617580,glass)
   }
   box(x,3.64,z+s*4.3,w-.4,.22,.44,dark)
   box(x,3.5,z+s*4.3,w-2,.06,.17,warm,lamp)
   for(let j=0;j<6;j++){
    box(dx(a-1-j*1.11),.127,z+s*.9,.82,.018,.078,color)
   }
   // Ventilation louvres towards the south entrance.
   for(let j=0;j<8;j++)box(x+s*(a+2.06)/2,1.85+j*.125,z+f+.05,a-3.1,.061,.13,dark,metal)
  }
  box(dx(a+.8),3.46,z,2.44,.3,7.7,dark,metal)
  box(dx(a+1.96),3.49,z,.17,.45,7.86,color)
  box(dx(a+1.68),3.29,z,.14,.044,7.3,warm,lamp)
  // Reuse one of the five building rows on both faces of each building.
  // Together with two lift rows and the tunnel this stays within eight rows.
  const entry='↓ 입구 '+b.id+' '+b.label
  box(x,3.52,z+f+.46,6.57,.29,1.32,dark,metal)
  box(x,3.34,z+f+.9,5.8,.052,.14,warm,lamp)
  banners.panel(entry,color,dx(a+2.08),3.65,z,7.5,1.04,yaw)
  banners.panel(entry,color,x,3.65,z+f+1.14,6.57,1.04)

  // Roof membrane seams, service stripes, exposed drains and a clear route
  // from the roof return to the two interrupted parapets.
  for(let i=1;i<d;i+=2){
   box(x,h+.008,z-f+i,w,.012,.042,0x444c52)
  }
  for(const s of [-1,1]){
   box(dx(-a+3.94),h+.012,z+s*1.48,3.04,.024,.096,amber)
   for(let j=0;j<5;j++)box(dx(-a+6.2+j*.79),h+.013,z+s*.61,.52,.025,.074,0xd6cfac)
   for(let j=0;j<8;j++)box(dx(s*(a-1.77)),h+.018,z+s*2+j*.094,.8,.032,.06,dark,metal)
  }

  // Horizontal spandrels, inset glazing and a variegated grid of lit offices.
  const floors=Math.round((h-LOBBY_HEIGHT)/3.8), rise=(h-LOBBY_HEIGHT)/floors
  box(x,(LOBBY_HEIGHT+h)/2,z,w,h-LOBBY_HEIGHT,d,0x72777a)
  for(let i=0;i<floors;i++){
   const Y=LOBBY_HEIGHT+rise*i
   box(x,Y+.21,z,w+.45,.43,d+.46,dark,metal)
   box(x,Y+.41,z,w+.5,.073,d+.49,alum,metal)
   for(const dir of [-1,1])for(const axis of [0,1]){
    const length=axis?d:w, bays=Math.round(length/2.45), stride=length/bays
    for(let j=0;j<bays;j++){
     const v=(j+.5)*stride-length/2
     const X=axis?x+dir*(a+.06):x+v, Z=axis?z+v:z+dir*(f+.06)
     const face=(width,height,depth,y,c,m)=>box(X,y,Z,axis?depth:width,height,axis?width:depth,c,m)
     face(stride-.19,rise-.96,.114,Y+rise*.53,[0x324556,0x425361,0x607584,0x4b5555][(j*3+i*7+axis)%4],glass)
     face(.068,rise-.96,.145,Y+rise*.53,0x92a2a2,metal)
     if((i*5+j*3+axis+Math.round(x))%7===0)face(stride-.21,.088,.151,Y+rise*.78,0xcaa574,lamp)
    }
   }
  }
  box(x,h-.21,z,w+.51,.42,d+.52,0x888e90)
  box(x,h-.043,z,w+.56,.089,d+.55,0x686f72)
  for(const s of [-1,1])box(dx(a+.22),h-.21,z+s*(f-1.03),.12,.21,1.2,0xf87143,lamp)
 }
 // New street lobbies occupy existing tower footprints. Their furniture,
 // floor lights and walls share the same instanced batches as the other rooms.
 owner=null
 for(const l of LOBBIES){
  const yaw=Math.atan2(-l.tz,l.tx),{w,d,color}=l
  const part=(u,y,v,width,height,depth,col,mat)=>{
   const p=lobbyPoint(l,u,v)
   box(p.x,y,p.z,width,height,depth,col,mat,0,yaw)
  }
  part(0,.065,d/2,w,.09,d,0x9b9992)
  part(0,LOBBY_CEILING+.09,d/2,w,.18,d,0x918e81)
  for(let v=1;v<d;v++)part(0,.112,v,w-.23,.006,.023,0x504d4b)
  for(let u=-w/2+1;u<w/2;u++)part(u,.112,d/2,.02,.006,d,0x504d4b)
  for(const b of l.blocks){
   const tone={desk:0x825943,wall:0xaaa38f,seat:0x436063,column:0x787977}[b.kind]
   // Set the inside lining back from the exterior window plane.
   const inset=b.kind==='wall'&&b.z-b.d/2<.01?.075:0
   part(b.x,b.h/2,b.z+inset/2,b.w,b.h,b.d-inset,tone)
   if(b.kind==='wall'){
    // Keep the exterior skin of the tower, only dress the inside.
    if(b.z<.25)continue
    part(b.x,.22,b.z,b.w+.045,.26,b.d+.045,dark,metal)
    part(b.x,2.64,b.z,b.w+.046,.16,b.d+.046,color)
   }else if(b.kind==='desk'){
    part(b.x,b.h,b.z,b.w+.075,.085,b.d+.075,0xc7ac92)
    part(b.x,1.34,b.z,.73,.45,.075,dark,metal)
    part(b.x,1.34,b.z-.04,.64,.36,.015,color,lamp)
    part(b.x,.93,b.z-.512,b.w-.12,.033,.02,warm,lamp)
   }else if(b.kind==='seat'){
    for(let i=-1;i<=1;i++)part(b.x,.8,b.z+i*b.d/3,b.w,.09,b.d/3-.044,color)
   }
  }
  for(const side of [-1,1]){
   const at=side*(OPENING/2+.095)
   part(at,1.57,-.18,.24,3.14,.46,dark,metal)
   part(at,1.56,-.43,.132,3.04,.046,0xd9ff76,lamp)
   part(at,1.56,.29,.13,3.04,.039,0xd9ff76,lamp)
   part(side*w*.28,LOBBY_CEILING-.045,d*.52,.28,.06,d*.71,warm,lamp)
   part(side*w*.28,.123,d*.54,.071,.013,d*.75,color)
   for(let i=0;i<5;i++)part(side*(w*.23+i*.39),1.61,d-.35,.19,2.55,.16,0x745a44)
  }
  part(0,(LOBBY_CLEARANCE+LOBBY_CEILING)/2,.2,OPENING,LOBBY_CEILING-LOBBY_CLEARANCE,.4,dark)
  part(0,3.51,-.45,5.2,.86,1.03,dark,metal)
  part(0,3.06,-.71,4.6,.058,.157,warm,lamp)
  // Reuse the door and lobby areas of the atlas; no extra texture or draw.
  const face=Math.atan2(l.nx,l.nz),first=BUILDINGS[0]
  const left=lobbyPoint(l,1.49,-.99),right=lobbyPoint(l,-1,-.99)
  banners.panel('↓ 입구 '+first.id+' '+first.label,color,left.x,3.51,left.z,1.98,.77,face,0,.385)
  banners.panel('↑   RF   옥상',color,right.x,3.51,right.z,3,.77,face,.2,.867)

  // The two panels line up with the same walkable lift landing. Keep the
  // car against the rear wall to leave the approach clear in small shops.
  for(const floor of [0,l.h]){
   const front=floor?d-.59:d-.34
   if(floor)part(0,floor+1.625,d-.28,3.14,3.25,.62,dark)
   part(0,floor+1.47,front,2.75,2.94,.08,dark,metal)
   for(const side of [-1,1]){
    part(side*.57,floor+1.32,front-.053,1.11,2.6,.055,alum,metal)
    part(side*1.22,floor+1.34,front-.058,.053,2.68,.09,ice,lamp)
    part(side*1.03,floor+.135,d-1.69,.058,.025,1.89,ice,lamp)
   }
   const sign=lobbyPoint(l,0,front-.109)
   part(0,floor+.118,d-1.69,2.13,.014,1.94,0x275961)
   part(0,floor+.135,d-2.63,2.11,.027,.06,ice,lamp)
   banners.panel(floor?'↓   1F   로비':'↑   RF   옥상',color,sign.x,floor+2.93,sign.z,2.96,.49,face)
  }
  // The guard openings are also used by the room's collision checks.
  for(const r of l.rails){
   const rotation=Math.atan2(-r.tz,r.tx)
   box(r.x,l.h+.25,r.z,r.w,.5,.19,0x828b8e,stone,0,rotation)
   box(r.x,l.h+.54,r.z,r.w,.08,.21,amber,metal,0,rotation)
  }
  for(let run=0;run<d-3;run+=1.1){
   for(const s of [-1,1])part(.77*s,l.h+.026,d-3.1-run,.085,.022,.66,0xd8c293)
  }
 }
 const boundary=buildBoundary(root)
 const visible=[],lighting=[banners.finish()]
 for(const [mat,list] of batches){
  const mesh=new T.InstancedMesh(cube,mat,list.length)
  // Compact only on a change of state, including the shadow pass. The core,
  // cab, roof equipment, lights and glazing all belong to the same owner.
  const group=mat===lamp?lighting:visible
  group.push(hidden=>{
   let i=0
   for(const [matrix,color,id] of list){
    if(hidden.has(id))continue
    mesh.setMatrixAt(i,matrix);mesh.setColorAt(i++,color)
   }
   mesh.count=i
   mesh.instanceMatrix.needsUpdate=mesh.instanceColor.needsUpdate=true
  })
  mesh.name=mat===stone?'건물·통로':mat===metal?'금속':mat===glass?'창호':'유도등'
  mesh.castShadow=mat===stone;mesh.receiveShadow=mat!==lamp
  root.add(mesh)
 }
 const closed=new Set()
 const intact=hidden=>visible.forEach(update=>update(hidden))
 const guideLights=()=>lighting.forEach(update=>update(closed))
 intact(closed);guideLights()
 const animate=createCollapse(root,intact)
 function collapse(packet){
  animate(packet)
  // Turn off directional signs and guide lights as soon as the site's
  // warning starts. Only rebuild the two affected batches on transitions.
  let changed=false
  for(const b of BUILDINGS){
   const off=!accessible(b,packet)
   if(closed.has(b.id)===off)continue
   if(off)closed.add(b.id)
   else closed.delete(b.id)
   changed=true
  }
  if(changed)guideLights()
 }
 return {root,collapse,update(camera,subject){
  boundary.update(subject)
  const eye=camera.position
  const p=subject&&Number.isFinite(subject.x)?subject:eye
  const y=p.y??eye.y,b=buildingAt(p.x,p.z)
  if(b&&y<LOBBY_HEIGHT&&eye.y>LOBBY_HEIGHT){
   cut.value.set(b.x,b.z,b.w/2+.4,b.d/2+.4)
  }else cut.value.set(0,0,-1,-1)
  city.cutDeck.value=y<DECK_BOTTOM&&eye.y>DECK_BOTTOM&&inTunnel(p.x,p.z)?1:0
 }}
}
