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
 build[type](body,accent,new T.Color(color))
 model.add(body.mesh(lacquer),accent.mesh(light))
 model.name='power-'+type
 return model
}

export function posePower(model,type,t){
 const [body,accent]=model.children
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
