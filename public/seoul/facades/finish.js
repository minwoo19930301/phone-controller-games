// Material scans are documented in CREDITS.md. One batch per facade family.
// The unscaled UV spans one bay by one storey. Its integer part is the room ID.
import * as T from 'three'

const skins=[
 // stone map, opaque colour, glazing, pier width, sill, lintel, centre rail
 [0,0x839798,0x264452,.048,.115,.905,.016],
 [1,0xe4d6c2,0x435365,.123,.285,.926,.028],
 [2,0x52636b,0x153544,.027,.090,.950,.019],
 [0,0xa59984,0x25353c,.077,.186,.920,.027],
 [1,0x9c9797,0x385664,.192,.259,.895,.024],
 [0,0xc6b79f,0x322f2d,.176,.246,.876,.024],
 [1,0x774a42,0x214154,.021,.445,.945,.011],
 [0,0xe7e4d8,0x88a2aa,.015,.115,.934,.013]
]

export function surfaceMaps(imageMap){
 return ['exterior_wall_cladding_03','granite_tile_04','concrete_tile_facade'].map(name=>{
  const url='/seoul/facades/'+name+'-'
  return {
   map:imageMap(url+'Diffuse.webp',1),
   normalMap:imageMap(url+'nor_gl.webp',1,true),
   roughnessMap:imageMap(url+'Rough.webp',1,true)
  }
 })
}

export function cladding(k,textures,night,rooms,wearMap){
 const [stone,tone,tint,...opening]=skins[k]
 const wall=new T.MeshStandardMaterial({
  ...textures[stone],normalScale:new T.Vector2(.34,.34),side:T.DoubleSide,roughness:.94
 })
 wall.name='Seoul • '+k
 wall.onBeforeCompile=shader=>{
  Object.assign(shader.uniforms,{
   wallNight:night,roomImage:{value:rooms},wearMap,
   finish:{value:new T.Color(tone).multiplyScalar([1.92,3.7,21][stone])},
   glazing:{value:new T.Color(tint)},
   aperture:{value:new T.Vector4(...opening)},
   bayType:{value:k}
  })
  shader.vertexShader='varying vec3 buildingPoint; varying vec2 wallPoint;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
   #include <begin_vertex>
   buildingPoint=position;
   // Project in metres along the wall. Offset parallel streets separately.
   wallPoint=vec2(dot(position.xz,vec2(normal.z,-normal.x)),position.y+dot(position.xz,normal.xz)*.7);`)
  shader.fragmentShader=`
   uniform float wallNight;
   uniform sampler2D roomImage;
   uniform sampler2D wearMap;
   varying vec2 wallPoint;
   uniform float bayType;
   uniform vec3 finish;
   uniform vec3 glazing;
   uniform vec4 aperture;
   varying vec3 buildingPoint;
   float roomHash(vec2 uv){
    vec3 p=fract(vec3(uv.xyx)*vec3(.1031,.1030,.0973));
    p+=dot(p,p.yzx+33.33);
    return fract((p.x+p.y)*p.z);
   }
   float stroke(float d,float w,float aa){return 1.-smoothstep(w-aa,w+aa,abs(d));}
  `+shader.fragmentShader
  shader.fragmentShader=shader.fragmentShader
    .replace('#include <map_fragment>',`
     #include <map_fragment>
     vec2 cell=fract(vMapUv),aa=clamp(fwidth(vMapUv)*.53,vec2(.0004),vec2(.12));
     vec2 edge=min(cell,1.-cell);
     vec2 id=floor(vMapUv)+vec2(bayType*21.,7.);
     float chance=roomHash(id);
     float unit=roomHash(floor(id*vec2(.333,1.)));
     float shadeChoice=roomHash(id+71.);
     float damp=clamp(buildingPoint.y*.148,0.,1.);
     float street=1.-step(1.,vMapUv.y);
     vec4 ap=mix(aperture,vec4(.04,.066,.925,.021),street);
     float cavity=smoothstep(ap.x-aa.x,ap.x+aa.x,edge.x)*
        smoothstep(ap.y-aa.y,ap.y+aa.y,cell.y)*(1.-smoothstep(ap.z-aa.y,ap.z+aa.y,cell.y));
     float mullion=stroke(.5-cell.x,ap.w,aa.x);
     float transom=stroke(.752-cell.y,.013,aa.y);
     float gasket=max(stroke(edge.x-ap.x,.012,aa.x),stroke(min(cell.y-ap.y,ap.z-cell.y),.013,aa.y));
     float spans=max(transom,mullion);
     float pane=cavity*(1.-max(spans,gasket));
     float rim=max(spans,gasket)*cavity;
     float occlusion=smoothstep(.0,.11,min(edge.x-ap.x,ap.z-cell.y));
     float collar=1.-stroke(cell.y-.984,.019,aa.y)*.36;
     float sunshade=step(.59,shadeChoice)*step(1.,vMapUv.y)*smoothstep(chance-.02,chance+.02,cell.y);
     float blades=.82+.18*sin(cell.y*265.)*(1.-smoothstep(.006,.02,aa.y));
     vec3 slab=diffuseColor.rgb*finish*(.92+.14*chance)*collar;
     vec3 windowTint=glazing*(.52+.42*chance)*(.55+.45*occlusion);
     vec3 frame=vec3(.075,.091,.10)+vec3(.042)*stroke(cell.x-.49,.003,aa.x);
     if(bayType==7. && vMapUv.y>=2. && vMapUv.y<7.) {
       float fluting=.75+.22*cos(cell.x*43.98)*(1.-smoothstep(.012,.091,aa.x));
       pane*=.13;
       slab=vec3(.78,.8,.76)*fluting*collar;
       rim*=.15;
     }
     // Group damage over several adjacent storeys. Finer rain streaks
     // run down from fractured panes over the stone beam underneath.
     vec4 stain=texture2D(wearMap,wallPoint*vec2(.014,.010));
     vec4 streak=texture2D(wearMap,wallPoint*vec2(.28,.04));
     float soot=smoothstep(.49,.70,stain.b+.30*(streak.b-.5)+.05*(1.-damp));
     float worn=smoothstep(.34,.80,streak.b);
     slab*=vec3(1.,.97,.91)*(.98-.20*worn-.15*streak.r);
     frame*=1.-.53*soot;
     vec3 facade=mix(mix(slab,frame,rim),mix(windowTint,vec3(.18,.165,.135)*blades,.62*sunshade),pane);
     facade*=mix(vec3(1.),vec3(.27,.23,.20),soot);
     // Glints are limited to the slivers of glass left around a dark bay.
     // Clearing pane here also removes the old reflections and night light.
     vec2 halfCell=vec2(fract(cell.x*2.),cell.y);
     float torn=min(min(halfCell.x,1.-halfCell.x),min(cell.y-ap.y,ap.z-cell.y));
     float bite=torn+(streak.b-.5)*.79+(streak.a-.5)*.16;
     float damaged=smoothstep(.52,.72,stain.b+.20*(chance-.5)+.045*street);
     float hole=pane*damaged*smoothstep(.052,.164,bite);
     float shard=stroke(.104-bite,.018,.019+aa.y)*pane*damaged;
     facade=mix(facade,vec3(.009,.011,.013)*(.8+.8*chance),hole);
     diffuseColor.rgb=(facade+vec3(.09,.121,.132)*shard)*(.63+.37*damp);
     pane*=(1.-hole)*(1.-.66*soot);
    `)
    .replace('#include <roughnessmap_fragment>',`
     #include <roughnessmap_fragment>
     roughnessFactor=mix(clamp(roughnessFactor,.43,.97),.104+.053*chance,pane);
    `)
    .replace('#include <metalnessmap_fragment>',`
     float metalnessFactor=.06+pane*.50+rim*.34;
    `)
    .replace('#include <normal_fragment_maps>',`
     vec3 panelNormal=normal;
     #include <normal_fragment_maps>
     // Smooth reflected scenery curves across each slightly bowed IGU.
     vec3 warp=mat3(viewMatrix)*vec3((cell.x-.5)*.012,(cell.y-.5)*.019,(chance-.5)*.009);
     normal=normalize(mix(normal,panelNormal+warp,pane));
    `)
    .replace('#include <emissivemap_fragment>',`
     vec3 reflection=inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
     float hemisphere=smoothstep(-.08,.44,reflection.y);
     float horizon=sin(reflection.x*14.+reflection.z*8.);
     vec3 skyColour=mix(vec3(.018,.029,.034),vec3(.114,.181,.253),hemisphere)*(.81+.19*horizon);
     float depth=clamp(dot(normal,normalize(vViewPosition)),.08,1.);
     float fresnel=.50+.65*pow(1.-depth,3.);
     float activeRoom=smoothstep(.58,.62,unit+.16*street);
     float glow=activeRoom*(.45+.35*chance)*(.42+.58*occlusion);
     vec3 lamp=mix(vec3(1.,.51,.21),vec3(.44,.68,.92),step(.69,chance));
     float lampStrip=stroke(cell.y-.789,.015,aa.y)*smoothstep(.17,.2,edge.x);
     vec3 inside=lamp*glow*(.56+.68*cell.y+lampStrip)*(1.-.72*sunshade);
     // Parallax through a glazed storefront, clipped at the interior reveals.
     vec3 sight=normalize(buildingPoint-cameraPosition);
     vec3 outward=inverseTransformDirection(panelNormal,viewMatrix);
     vec3 lateral=cross(vec3(0,1,0),outward);
     vec2 recess=vec2(-dot(sight,lateral),sight.y)/max(.3,depth);
     vec2 back=cell+vec2(.23,.16)*recess;
     vec2 stencil=abs(back-.5);
     float reveal=1.-smoothstep(.46,.52,max(stencil.x,stencil.y));
     float index=floor(unit*4.);
     vec2 room=vec2(mod(index,2.),floor(index*.5));
     vec3 decor=texture2D(roomImage,(room+clamp(back,.008,.992))*.5).rgb;
     float ground=1.-step(1.,vMapUv.y);
     float blinds=step(.27,chance)*step(vMapUv.y,2.);
     inside+=mix(vec3(.063,.065,.063),decor,reveal)*max(blinds*.37,ground)*(.76+.23*chance);
     float tower=roomHash(floor(vec2(reflection.x,reflection.z)*9.));
     float skyline=1.-smoothstep(tower*.22-.015,tower*.22+.015,reflection.y);
     vec2 mirrored=fract(vec2(reflection.x*.74+reflection.z,reflection.y)*29.);
     float reflectedGlass=step(.19,mirrored.x)*step(.39,mirrored.y);
     skyColour*=mix(1.,.4+.38*reflectedGlass,skyline);
     totalEmissiveRadiance+=pane*(skyColour*fresnel*(1.-wallNight)+inside*(.052+street*.58+wallNight*.86));

    `)
 }
 return wall
}

// Four recessed interior back walls, projected with the viewer's angle.
// Shared by every building and used only on the lower two levels.
export function shopAtlas(canvas){
 return canvas(1024,1024,g=>{
  let n=291
  const random=()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296)
  const col=palette=>palette[Math.floor(random()*palette.length)]
  const rect=(x,y,w,h,c)=>{g.fillStyle=c;g.fillRect(x,y,w,h)}
  for(let k=0;k<4;k++){
   g.save();g.translate(k%2*512,Math.floor(k/2)*512)
   g.beginPath();g.rect(0,0,512,512);g.clip()
   const cool=k===1||k===2
   rect(0,0,512,512,cool?'#899497':'#946743')
   rect(0,0,512,75,cool?'#3e494f':'#4f3522')
   const tile=g.createLinearGradient(0,370,0,512)
   tile.addColorStop(0,'#24282b');tile.addColorStop(1,cool?'#b6bcb9':'#b79b79')
   rect(0,370,512,142,tile)
   if(k===0){
    for(let i=0;i<14;i++)rect(i*38,75,6,301,'#5e3c29')
    for(let i=0;i<3;i++){
     rect(31+162*i,126,126,94,'#161e20');rect(37+162*i,131,114,83,'#283136')
     for(let j=0;j<10;j++)rect(46+i*162,140+j*7,random()*83+19,2,'#bdb38e')
    }
    rect(0,298,512,110,'#896647')
    for(let i=0;i<60;i++)rect(i*9,298,2,109,'#48382d')
    rect(0,293,512,10,'#39322d');rect(0,303,512,3,'#ffdeb3')
    for(let i=0;i<6;i++){
     rect(45+i*24,273,18,19,'#f5f0e7')
     rect(255+i*18,225+6*random(),17,62,'#323334')
    }
   } else if(k===1){
    for(let i=0;i<4;i++){
     rect(5+i*133,100,115,235,'#2f434f')
     rect(12+i*133,110,97,130,'#c0cecd')
     for(let j=0;j<15;j++)rect(12+i*133,110+j*8,97,2,'#6a8185')
    }
    rect(0,333,512,58,'#43484a');rect(0,325,512,10,'#d4cfbc')
    for(let i=0;i<3;i++){
     rect(i*195+21,257,78,56,'#252729');rect(i*195+59,312,5,13,'#353336')
     rect(i*195+98,306,61,87,'#232829');rect(i*195+123,381,12,46,'#282826')
    }
   } else if(k===2) {
    for(let i=0;i<4;i++){
     rect(i*143,75,3,295,'#607071')
     rect(i*143+15,156,108,107,'#b5b6af')
     rect(i*143+18,159,102,101,'#1d4349')
     rect(i*143+23,164,89,89,col(['#d95846','#478590','#d6a455','#24333b']))
    }
    for(let i=0;i<4;i++){
     rect(i*154+25,344,82,71,'#303639')
     for(let j=0;j<53;j++){
      g.fillStyle=col(['#253b32','#4a5941','#516b49'])
      g.beginPath();g.ellipse(i*154+66+random()*99-50,269+random()*81,9,27,random()*5,0,Math.PI*2);g.fill()
     }
    }
   } else {
    const colours=['#263a46','#a9755c','#cbc8b4','#769185','#ecd8bc','#814834']
    for(let i=0;i<6;i++){
     const y=138+i*47
     for(let j=0;j<56;j++){
      const h=18+random()*26
      rect(j*9,y-h,8,h,col(colours))
     }
     rect(0,y,512,6,'#503628');rect(0,y+5,512,2,'#d2ac75')
    }
    for(let i=0;i<3;i++)rect(i*176+72,75,9,304,'#704e35')
    rect(0,365,512,37,'#563827')
   }
   for(const x of [88,262,439]){
    rect(x-8,0,14,88,'#252529');rect(x-40,80,82,9,'#fff7cc')
    const wash=g.createRadialGradient(x,94,0,x,94,172)
    wash.addColorStop(0,'#fff6d891');wash.addColorStop(1,'#fff6d800')
    rect(x-165,70,330,193,wash)
   }
   g.restore()
  }
 })
}

// Original exhibition art. No commercial artwork or advertisement photography.
export function publicArt(base,canvas,box,trim,night){
 const label=(g,t,x,y,size,colour,weight=800)=>{
  g.fillStyle=colour
  g.font=weight+' '+size+'px "Pretendard Variable",sans-serif'
  g.fillText(t,x,y)
 }
 function billboard(x,y,z,w,h,yaw,map,digital=false){
  const n=new T.Vector3(Math.sin(yaw),0,Math.cos(yaw))
  box(x-n.x*.24,y,z-n.z*.24,w+.34,h+.36,.32,digital?0x161c23:0x474944,yaw,trim)
  const m=new T.MeshStandardMaterial({map,roughness:.59,emissiveMap:map,emissive:0xffffff,emissiveIntensity:digital ? .84 : .16})
  if(digital){
   m.onBeforeCompile=shader=>{
    shader.uniforms.boardNight=night
    shader.fragmentShader='uniform float boardNight;\n'+shader.fragmentShader.replace('#include <emissivemap_fragment>',`
     #include <emissivemap_fragment>
     // Static failed LED modules, with no animation or flashing.
     vec2 moduleID=floor(vMapUv*vec2(49.,17.));
     vec2 rel=moduleID-vec2(43.,5.);
     float chip=fract(sin(dot(moduleID,vec2(12.7,23.1)))*532.37);
     float screenPower=step(.025,chip)*step(9.6,length(rel)+4.5*chip);
     totalEmissiveRadiance*=screenPower*(.32-.12*boardNight);
     diffuseColor.rgb=mix(vec3(.013,.017,.02),diffuseColor.rgb,screenPower*.73);
    `)
   }
  }
  const p=new T.Mesh(new T.PlaneGeometry(w,h),m)
  p.position.set(x,y,z);p.rotation.y=yaw;base.add(p)
 }
 const screen=canvas(1536,560,(g,w,h)=>{
  const space=g.createRadialGradient(910,255,0,910,255,810)
  space.addColorStop(0,'#7d2b81');space.addColorStop(.54,'#102e64');space.addColorStop(1,'#041627')
  g.fillStyle=space;g.fillRect(0,0,w,h)
  // Work from back to front so the varying widths give a twisted band of light.
  for(let j=0;j<4;j++){
   for(let i=0;i<115;i++) {
    const y=j%2===0?i*1.36:-i*1.6
    const ramp=g.createLinearGradient(360,0,1490,0)
    const alpha=(i/115)**.5
    ramp.addColorStop(0,'rgba(35,93,219,'+alpha+')')
    ramp.addColorStop(.4,'rgba(20,232,245,'+alpha+')')
    ramp.addColorStop(.66,'rgba(245,110,208,'+alpha+')')
    ramp.addColorStop(.93,'rgba(250,187,98,'+alpha+')')
    ramp.addColorStop(1,'rgba(223,108,86,'+alpha+')')
    g.strokeStyle=ramp;g.lineWidth=i%6===0?2.7:1.15
    const yy=110+j*91
    g.beginPath();g.moveTo(483,645+y)
    g.bezierCurveTo(819+y,160-y,701,yy-y,1015,yy+75)
    g.bezierCurveTo(1363,yy+227+y,1386-y,67,1660,-50+y);g.stroke()
   }
  }
  label(g,'SEOUL    /    GWANGHWAMUN',68,88,23,'#99d6ff')
  label(g,'빛의',61,236,108,'#fff',960)
  label(g,'물결',61,344,108,'#fff',960)
  label(g,'RIPPLES OF LIGHT',68,404,30,'#ffdfae')
  label(g,'도심 미디어 아트전',68,503,24,'#d3e8ff',590)
  g.fillStyle='#03102222'
  for(let y=0;y<h;y+=3)g.fillRect(0,y,w,.5)
 })
 billboard(74.17,19.45,420.6,58,20.5,-Math.PI/2-.017,screen,true)
 const history=canvas(440,896,(g,w,h)=>{
  g.fillStyle='#eeece0';g.fillRect(0,0,w,h)
  label(g,'대한민국역사박물관',37,65,27,'#3f4245',700)
  label(g,'기록의',31,190,90,'#21364c',900)
  label(g,'시간',32,293,90,'#21364c',900)
  label(g,'일상 속 작은 역사를 만나다',39,360,25,'#3f4757',600)
  for(let j=0;j<5;j++){
   g.fillStyle=['#d5cdbc','#86afb9','#cf7454','#a03035','#263859'][j]
   g.beginPath();g.moveTo(-10,h);g.lineTo(-10,492+j*64)
   g.bezierCurveTo(75,371+j*65,200,690+j*42,451,467+j*78)
   g.lineTo(451,h);g.fill()
  }
  label(g,'특별 기획전',40,845,32,'white')
 })
 billboard(74.53,18.33,211.5,10.7,21.6,-Math.PI/2-.013,history)
 const page=canvas(1152,410,(g,w,h)=>{
  g.fillStyle='#e6e9e0';g.fillRect(0,0,w,h)
  g.fillStyle='#f3b18b';g.beginPath();g.arc(981,185,107,0,2*Math.PI);g.fill()
  for(let j=0;j<3;j++){
   g.fillStyle=['#99afa8','#4c8278','#225353'][j]
   g.beginPath();g.moveTo(370+j*100,416)
   g.bezierCurveTo(853,260+j*32,904,333+j*38,1182,166+j*85);g.lineTo(1182,416);g.fill()
  }
  label(g,'광화문에서',42,68,28,'#1c595a')
  label(g,'볕이 드는 페이지마다',39,183,69,'#272e29')
  label(g,'서울의 내일이 피어난다',39,276,69,'#272e29')
 })
 billboard(78.47,14.7,550.1,36.4,12.85,-Math.PI/2-.006,page)
 for(const [i,z] of [349,399].entries()){
  const poster=canvas(384,896,(g,w,h)=>{
   g.fillStyle=i?'#1c393b':'#501726';g.fillRect(0,0,w,h)
   for(let j=0;j<49;j++){
    g.strokeStyle=i?'#d2b377':'#eca98b'
    g.lineWidth=1.3
    g.beginPath();g.ellipse(194,492,j*3.82,256,j*.012-.32,0,2*Math.PI);g.stroke()
   }
   label(g,i?'봄의 서곡':'실내악',29,101,70,'#fff')
   label(g,i?'OVERTURE':'CHAMBER',32,181,41,'#f0c6a1')
   label(g,'세종문화회관',32,837,34,'#f1daaf')
  })
  billboard(-40.6,12.35,z,6.84,15.98,Math.PI/2,poster)
 }
}
