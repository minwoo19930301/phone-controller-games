// One opaque body and one moving accent per visible power. The scene caches
// these meshes by type; a respawn shares their geometry and materials.
import * as T from 'three'

const {sin,cos,PI}=Math
const gold=0xfbb958,ivory=0xfff3d9,ink=0x101929
const lacquer=new T.MeshStandardMaterial({vertexColors:true,metalness:.38,roughness:.32})
const light=new T.MeshBasicMaterial({vertexColors:true,toneMapped:false})

function part(){
 const points=[],colors=[],normals=[],indices=[],paint=new T.Color()
 function add(g,color,x=0,y=0,z=0){
  const base=points.length/3
  const {position,normal}=g.attributes
  paint.set(color)
  for(let i=0;i<position.count;i++){
   points.push(x+position.getX(i),y+position.getY(i),z+position.getZ(i))
   colors.push(paint.r,paint.g,paint.b)
   normals.push(normal.getX(i),normal.getY(i),normal.getZ(i))
  }
  for(let j=0;j<(g.index?.count??position.count);j++)indices.push(base+(g.index?.getX(j)??j))
  g.dispose()
 }
 function line(color,r,...vertices){
  const path=new T.CatmullRomCurve3(vertices.map(v=>new T.Vector3(...v)))
  add(new T.TubeGeometry(path,vertices.length*2,r,5,false),color)
 }
 function relief(shape,color,depth,bevel,z){
  add(new T.ExtrudeGeometry(shape,{depth,bevelSize:bevel,bevelThickness:bevel,bevelSegments:1,curveSegments:5}),color,0,0,z)
 }
 function gem(x,y,z,w,h,color){
  add(new T.OctahedronGeometry().scale(w,h,w),color,x,y,z)
 }
 function mesh(material){
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(points,3))
  g.setAttribute('normal',new T.Float32BufferAttribute(normals,3))
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  g.setIndex(indices)
  return new T.Mesh(g,material)
 }
 return {add,line,relief,gem,mesh}
}

function cloak(body,accent,hue){
 // A pointed cowl with a deep empty visor, swept hems and a brooch.
 const hood=new T.Shape()
 hood.moveTo(-.28,-.22)
 hood.bezierCurveTo(-.11,-.02,-.25,.26,.055,.324)
 hood.bezierCurveTo(.245,.205,.15,-.012,.28,-.22)
 hood.lineTo(.165,-.185);hood.lineTo(.115,-.27);hood.lineTo(.031,-.23)
 hood.lineTo(-.062,-.3);hood.lineTo(-.134,-.192)
 body.relief(hood,hue,.139,.018,-.091)
 const opening=new T.Shape()
 opening.moveTo(-.146,.029);opening.quadraticCurveTo(-.115,.17,.01,.213)
 opening.quadraticCurveTo(.155,.149,.14,.021)
 opening.quadraticCurveTo(0,-.117,-.146,.029)
 body.relief(opening,ink,.034,.012,.061)
 for(const s of [-1,1]){
  body.line(0x34305c,.023,[s*.032,-.071,.06],[s*.105,-.124,.075],[s*.158,-.202,.055])
  body.line(gold,.009,[s*.008,.227,.08],[s*.121,.13,.082],[s*.166,.022,.084],[s*.029,-.066,.085])
  accent.line(ivory,.012,[s*.036,.052,.112],[s*.066,.062,.114],[s*.091,.083,.11])
  accent.gem(s*.24,.11,.035,.018,.055,hue)
 }
 body.gem(0,-.086,.098,.051,.064,gold)
 accent.gem(0,-.086,.124,.033,.04,ivory)
}

function scan(body,accent,hue){
 // A brass radar dial. The beam and its fading fan rotate about the face.
 body.add(new T.CylinderGeometry(.302,.263,.116,16).rotateX(PI/2),ink)
 body.add(new T.TorusGeometry(.28,.021,5,24),hue,0,0,.057)
 body.add(new T.TorusGeometry(.15,.006,4,24),0x6e9c98,0,0,.064)
 for(let i=0;i<16;i++){
  const a=i*PI/8,major=i%4===0
  body.add(new T.BoxGeometry(major?.035:.014,major?.078:.035,.028).rotateZ(a),major?gold:ivory,-sin(a)*.258,cos(a)*.258,.082)
 }
 for(const [x,y] of [[-.085,.133],[.134,.047],[.038,-.113]])body.gem(x,y,.086,.029,.029,hue)
 for(let i=0;i<7;i++){
  const color=new T.Color(ink).lerp(hue,(i+1)*.09)
  accent.add(new T.CircleGeometry(.223,3,(i-7)*.155,.158),color,0,0,.075)
 }
 accent.add(new T.BoxGeometry(.233,.014,.01),ivory,.116,0,.094)
 accent.gem(0,0,.096,.035,.035,hue)
}

function smoke(body,accent,hue){
 // Enamel cloud vessel, with two curled trails and airy faceted puffs.
 body.add(new T.CylinderGeometry(.18,.107,.132,12),0x314051,0,-.157)
 body.add(new T.CylinderGeometry(.124,.159,.045,12),gold,0,-.24)
 body.add(new T.CylinderGeometry(.184,.193,.037,12),gold,0,-.087)
 for(const s of [-1,1]){
  body.add(new T.TorusGeometry(.051,.016,5,10),gold,s*.18,-.129,0)
  body.gem(s*.089,-.153,.14,.031,.043,hue)
 }
 body.gem(0,-.153,.157,.033,.057,ivory)
 accent.line(hue,.026,[-.067,-.076,0],[-.068,.009,.021],[-.192,.098,0],[-.142,.171,0],[-.093,.13,.02])
 accent.line(ivory,.033,[.028,-.079,0],[.101,.019,.026],[.02,.123,.02],[.066,.223,.03],[.168,.224,.028])
 for(const [x,y,z,r] of [[.174,.169,0,.071],[-.045,.25,-.015,.084],[-.138,.28,0,.046],[.037,.32,.013,.033]]){
  accent.add(new T.IcosahedronGeometry(r,0),hue,x,y,z)
 }
}

function life(body,accent,hue){
 const heart=new T.Shape()
 heart.moveTo(0,-.206)
 heart.bezierCurveTo(-.03,-.168,-.257,-.011,-.172,.112)
 heart.bezierCurveTo(-.121,.189,-.039,.146,0,.087)
 heart.bezierCurveTo(.039,.146,.121,.189,.172,.112)
 heart.bezierCurveTo(.257,-.011,.03,-.168,0,-.206)
 body.relief(heart,hue,.133,.034,-.07)
 body.line(ivory,.014,[-.15,.043,.1],[-.12,.105,.101],[-.075,.108,.1])
 for(const s of [-1,1]){
  for(let i=0;i<3;i++){
   const x=.344-i*.032,y=.112-i*.077
   const wing=new T.Shape()
   wing.moveTo(s*.145,y-.121)
   wing.quadraticCurveTo(s*(x-.025),y-.143,s*x,y)
   wing.quadraticCurveTo(s*(x-.077),y-.047,s*.151,y-.042)
   accent.relief(wing,i===1?0xffd486:ivory,.03,.007,-.043)
  }
 }
 accent.add(new T.TorusGeometry(.114,.016,5,20).rotateX(1.2),gold,0,.259,.015)
}

const build={cloak,scan,smoke,life}
export function powerModel(type,color){
 const model=new T.Group(),body=part(),accent=part()
 const hue=new T.Color(color)
 if(build[type])build[type](body,accent,hue)
 else souvenir(type,body,accent,hue)
 model.add(body.mesh(lacquer),accent.mesh(light))
 model.name='power-'+type
 return model
}

export function posePower(model,type,t){
 const [body,accent]=model.children
 if(!build[type]){
  accent.position.y=.009*sin(t*3)
  if(type==='rewind')accent.rotation.z=t*1.38
  if(type==='portal'||type==='pad'||type==='magnet')accent.position.y=.042*sin(t*3.3)
  if(type==='bees')accent.scale.x=1+.16*sin(t*17)
  if(type==='tiny'||type==='giant')body.scale.setScalar(1+.19*sin(t*2.3))
  if(type==='swap'||type==='reflect')accent.position.x=.035*sin(t*2.6)
  if(type==='balloon'||type==='lucky')model.rotation.z=.16*sin(t*1.58)
  return
 }
 if(type==='scan')accent.rotation.z=-t*2.42
 if(type==='life'){
  const beat=(cos(t*5)+1)*.5
  body.scale.setScalar(1+.14*beat**6)
  accent.position.y=.021*sin(t*5)
 }
 if(type==='smoke'){
  accent.position.y=.018*sin(t*2.6)
  accent.rotation.z=.126*sin(t*2.2)
 }
 if(type==='cloak'){
  model.rotation.z=.12*sin(t*1.9)
  accent.scale.x=.93+.085*sin(t*3)
 }
}

// Compact, tactile souvenirs: all details are merged into the same two
// batches used by the original powers. Front is positive Z.
function souvenir(type,b,m,c){
 const red=0xf94b52,navy=0x163052
 const box=(p,color,x,y,z,w,h,d,a=0)=>p.add(new T.BoxGeometry(w,h,d).rotateZ(a),color,x,y,z)
 const ball=(p,color,x,y,z,w,h=w,d=w)=>p.add(new T.SphereGeometry(1,10,7).scale(w,h,d),color,x,y,z)
 const ring=(p,color,x,y,z,r,w,arc=2*PI,roll=0)=>p.add(new T.TorusGeometry(r,w,5,24,arc).rotateZ(roll),color,x,y,z)
 const arrow=(p,color,x,y,z,a,l=.36)=>{
  const s=sin(a),k=cos(a)
  box(p,color,x,y,z,l,.057,.066,a)
  p.add(new T.ConeGeometry(.105,.144,4).rotateZ(a-PI/2),color,x+k*l*.55,y+s*l*.55,z)
 }
 switch(type){
  case 'clone':
   for(const s of [-1,1,0]){
    const p=s?b:m,y=s?.03:-.065,z=s?-.1:.082
    ball(p,s?c:ivory,s*.196,y+.135,z,.083)
    p.add(new T.CylinderGeometry(.064,.124,.194,8),s?c:ivory,s*.196,y-.076,z)
    ring(b,gold,s*.196,y+.135,z,.103,.009)
   }
   break
  case 'box':case 'trap':
   box(b,type==='box'?0xad713b:c,0,-.04,0,.464,.411,.36)
   box(b,c,0,.155,0,.509,.088,.404)
   box(m,ivory,0,-.026,0,.072,.458,.413)
   if(type==='box'){
    for(const s of [-1,1])box(b,navy,s*.135,.004,.184,.079,.026,.019)
    box(m,ink,.135,-.126,.191,.141,.048,.017)
   }else for(const s of [-1,1]){
    m.add(new T.TorusGeometry(.075,.027,4,12).scale(1,.73,1).rotateZ(s*.5),ivory,s*.08,.236,0)
   }
   break
  case 'swap':
   for(const s of [-1,1])arrow(s>0?b:m,s>0?c:ivory,0,s*.107,0,s>0?0:PI,.42)
   break
  case 'rewind':
   b.add(new T.CylinderGeometry(.248,.262,.09,24).rotateX(PI/2),navy)
   ring(b,c,0,0,.055,.26,.037,1.73*PI,PI)
   b.add(new T.ConeGeometry(.08,.13,4),gold,-.26,.025,.05)
   m.line(ivory,.021,[.097,-.072,.102],[0,0,.102],[0,.171,.102])
   m.gem(0,0,.102,.046,.04,gold)
   break
  case 'balloon':
   for(const s of [-1,1,0]){
    const y=s?.083:.174
    ball(b,s<0?gold:s?0x41cff7:c,s*.142,y,s?-.039:.059,.127,.158,.118)
    ball(m,ivory,s*.142-.041,y+.066,s?.063:.16,.022,.043,.013)
    b.line(ivory,.007,[s*.142,y-.13,0],[s*.061,-.138,0],[0,-.27,0])
   }
   m.gem(0,-.22,0,.043,.06,gold)
   break
  case 'reflect':{
   const sh=new T.Shape()
   sh.moveTo(0,.27);sh.lineTo(.245,.191);sh.quadraticCurveTo(.21,-.146,0,-.281)
   sh.quadraticCurveTo(-.21,-.146,-.245,.191)
   b.relief(sh,navy,.077,.023,-.037)
   for(const s of [-1,1])b.line(c,.023,[0,.273,.061],[s*.244,.178,.061],[s*.17,-.11,.061],[0,-.28,.061])
   arrow(m,ivory,0,.028,.098,0,.22)
   break
  }
  case 'magnet':
   ring(b,c,0,-.03,0,.186,.073,PI,PI)
   for(const s of [-1,1]){
    box(b,s<0?red:0x55aaff,s*.186,.061,0,.14,.19,.128)
    box(m,ivory,s*.186,.212,0,.14,.093,.128)
   }
   m.gem(0,.11,0,.031,.08,gold)
   break
  case 'bubble':
   for(const [x,y,r] of [[-.052,-.034,.206],[.179,.148,.107],[-.202,.211,.056]]){
    ball(b,c,x,y,0,r)
    ring(m,0xc3f7ff,x,y,.01,r,.011)
    ring(m,ivory,x,y,r*.78,r*.65,.015,.82,1.86)
   }
   break
  case 'wall':
   for(let j=0;j<4;j++)for(let i=0;i<3;i++){
    box((i+j)%3?b:m,(i+j)%3?c:0xf2c3a1,(i-1)*.178+.036*(j%2?1:-1),(j-1.5)*.117,0,.165,.105,.154)
   }
   break
  case 'chicken':
   ball(b,ivory,0,-.04,0,.199,.223,.17)
   for(const s of [-1,1]){
    ball(m,ink,.073*s,.034,.158,.02,.032,.019)
    ball(b,c,.183*s,-.061,0,.078,.096,.103)
    ball(b,red,.062*s,.189,0,.049,.063,.041)
    box(b,gold,s*.072,-.257,.023,.073,.034,.092)
   }
   ball(b,red,0,.211,0,.053,.078,.043)
   m.add(new T.ConeGeometry(.059,.084,4).rotateX(PI/2),gold,0,-.034,.194)
   break
  case 'portal':
   for(const s of [-1,1]){
    b.add(new T.TorusGeometry(.167,.028,5,24).scale(.72,1.52,1).rotateY(s*.38),s<0?c:gold,s*.159,0,0)
    m.gem(s*.16,0,0,.039,.082,s<0?gold:c)
   }
   break
  case 'pad':
   for(const s of [-1,1])b.add(new T.CylinderGeometry(.246,.263,.069,12),s<0?navy:c,0,s*.098-.066,0)
   for(let j=0;j<3;j++)b.add(new T.TorusGeometry(.164,.014,4,16).rotateX(PI/2),gold,0,-.115+.047*j,0)
   arrow(m,c,0,.196,0,PI/2,.124)
   break
  case 'taxi':
   box(b,c,0,-.067,0,.558,.185,.302)
   box(b,c,0,.061,0,.376,.138,.282)
   box(b,navy,0,.061,.145,.326,.112,.019)
   box(m,ivory,0,.176,0,.152,.06,.096)
   for(const s of [-1,1]){
    b.add(new T.CylinderGeometry(.083,.083,.328,10).rotateX(PI/2),ink,s*.158,-.16,0)
    ball(m,ivory,s*.201,-.04,.154,.046,.026,.016)
   }
   break
  case 'log':
   b.add(new T.CylinderGeometry(.163,.164,.476,12).rotateZ(1.07),0x845234)
   for(const s of [-1,1]){
    m.add(new T.CylinderGeometry(.132,.132,.015,12).rotateZ(1.07),c,s*.211,-s*.116,0)
    b.add(new T.TorusGeometry(.165,.016,4,16).rotateX(PI/2).rotateZ(1.07),gold,s*.115,-s*.063,0)
   }
   break
  case 'tiny':case 'giant':{
   const scale=type==='tiny'?.56:1
   ball(b,c,0,.125*scale,0,.099*scale)
   b.add(new T.CylinderGeometry(.078*scale,.132*scale,.238*scale,9),c,0,-.085*scale,0)
   for(const s of [-1,1])arrow(m,gold,s*.187,s*.146,.044,Math.atan2(s,s)+(type==='tiny'?PI:0),.126)
   break
  }
  case 'recall':
   b.add(new T.CylinderGeometry(.16,.06,.382,8),navy,0,-.064,0)
   ball(b,c,0,.126,0,.192)
   ring(m,ivory,0,.119,.166,.063,.018)
   m.gem(0,-.242,0,.061,.083,gold)
   break
  case 'bees':
   ball(b,gold,0,0,0,.17,.22,.147)
   for(const s of [-1,1]){
    ball(m,ivory,s*.177,.061,-.056,.151,.088,.033)
    ball(b,ink,.053*s,.103,.12,.022,.027,.021)
    b.add(new T.CylinderGeometry(.17,.163,.057,12),ink,0,.061*s-.04,0)
   }
   m.gem(0,-.214,0,.032,.071,gold)
   break
  case 'lucky':
   box(b,c,0,0,0,.427,.427,.427)
   for(const side of [-1,1])for(const k of [-1,1]){
    ball(m,ivory,side*.129,k*.129,.213,.038)
    ball(m,ivory,side*.14,.213,k*.135,.038)
    ball(m,ivory,side*.213,.128*k,.121*k,.038)
   }
   ball(m,ivory,0,0,.213,.042)
   break
 }
}


// Shared basket, canopy and suspension lines, combined into a single draw.
export function cargoBalloon(){
 const shape=part()
 for(let j=0;j<12;j++){
  const shell=new T.SphereGeometry(1,2,9,j*PI/6,PI/6).scale(1.18,1.51,1.18)
  shape.add(shell,[0xff4979,0xffdf64,0xff8137,0xfff1cb][j%4],0,4.26,0)
 }
 for(const x of [-1,1])for(const z of [-1,1]){
  shape.line(0xffe3a7,.023,[.42*x,.44,.42*z],[.49*x,1.9,.49*z],[.63*x,3.41,.63*z])
  shape.add(new T.BoxGeometry(.108,.617,.108),ink,.42*x,.31,.42*z)
 }
 shape.add(new T.BoxGeometry(.94,.54,.94),0xedad41,0,.28,0)
 shape.add(new T.BoxGeometry(.995,.071,.995),ivory,0,.41,0)
 shape.add(new T.CylinderGeometry(.446,.345,.32,10),0x9f3024,0,2.83,0)
 const model=shape.mesh(lacquer)
 model.name='풍선 보급품'
 return model
}
