// World coordinates in metres. A low table separates the camera from the booths.
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createCigarette } from '../play/smoke/stage.js';
import { handSurface } from './skin.js';

const paint = (color, roughness = .65, metalness = 0, extra = {}) =>
  new T.MeshStandardMaterial({color, roughness, metalness, ...extra});
const flat = color => new T.MeshBasicMaterial({color});
const mesh = (parent, geo, mat, x, y, z) => {
  const m = new T.Mesh(geo, mat);
  m.position.set(x,y,z);
  parent.add(m);
  return m;
};
const box = (parent, mat, x,y,z, w,h,d,r=0) => mesh(parent, r ?
  new RoundedBoxGeometry(w,h,d,3,r) : new T.BoxGeometry(w,h,d), mat,x,y,z);
const round = (parent, mat, x,y,z, top,bottom,height) =>
  mesh(parent, new T.CylinderGeometry(top,bottom,height,36), mat,x,y,z);

function canvasMap(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'),size);
  const map = new T.CanvasTexture(c);
  map.wrapS=map.wrapT=T.RepeatWrapping;
  map.colorSpace=T.SRGBColorSpace;
  return map;
}

function finish(name, color, repeat, roughness) {
  const load = suffix => {
    const map = new T.TextureLoader().load('/burger/finish/'+name+'-'+suffix+'.webp');
    map.wrapS=map.wrapT=T.RepeatWrapping;
    map.repeat.set(...repeat);
    map.anisotropy=4;
    return map;
  };
  const map=load('Diffuse');
  map.colorSpace=T.SRGBColorSpace;
  return paint(color,roughness,0,{map,normalMap:load('nor_gl'),roughnessMap:load('Rough')});
}

// Small hardware and trim share a draw call per material.
function batch(group) {
  group.updateMatrixWorld();
  const byMaterial = new Map();
  group.traverse(m => {
    if (!m.isMesh) return;
    if (!byMaterial.has(m.material)) byMaterial.set(m.material, []);
    const geo=m.geometry.index?m.geometry.toNonIndexed():m.geometry;
    byMaterial.get(m.material).push(geo.applyMatrix4(m.matrixWorld));
  });
  group.clear();
  for (const [mat,geos] of byMaterial) {
    const m=new T.Mesh(mergeGeometries(geos),mat);
    m.receiveShadow=m.castShadow=!mat.isMeshBasicMaterial;
    group.add(m);
  }
}

// A stitched knit band and turned bezel are readable at single-seat scale.
// All watches use the same dial texture, updated only when a minute changes.
function makeDial() {
  const dial=canvasMap(384,()=>{});
  const g=dial.image.getContext('2d');
  const stops=[[0,'#334b52'],[.44,'#203740'],[.89,'#0b1d23'],[1,'#060b10']];
  let last=-1;
  function tick(time) {
    const minute=(time/60000)|0;
    if(minute===last)return;
    last=minute;
    const d=new Date(time);
    g.setTransform(1,0,0,1,192,192);
    const rad=g.createRadialGradient(-8,-28,3,0,0,192);
    for(const [p,c] of stops)rad.addColorStop(p,c);
    g.fillStyle=rad;
    g.fillRect(-192,-192,384,384);
    const line=(a,r,w,len,col)=>{
      g.save();
      g.rotate(a);g.fillStyle=col;
      g.fillRect(-w/2,-r,w,len);g.restore();
    };
    for(let i=0;i<60;i++){
      const a=i*Math.PI/30;
      line(a,182,i%5?2:6,i%5?9:31,i%5?'#b7c4b7':'#ffebb2');
      if(i%5===0)line(a,145,4,4,'#fbe5af');
    }
    g.fillStyle='#e5ce9a';
    g.beginPath();g.moveTo(-13,-94);g.lineTo(13,-94);g.lineTo(0,-75);g.fill();
    for(const [a,len,w] of [[(d.getHours()+d.getMinutes()/60)*Math.PI/6,95,14],[d.getMinutes()*Math.PI/30,135,9]]){
      line(a,len,w+4,len+16,'#14222b');
      line(a,len,w,len+14,'#e7b576');
      line(a,len-6,w-4,len-16,'#fff5d4');
    }
    g.beginPath();g.arc(0,0,10,0,Math.PI*2);g.fill();
    dial.needsUpdate=true;
  }
  tick(Date.now());
  return {dial,tick};
}

function makeRibbing() {
  const surface=canvasMap(512,(g,n)=>{
    const tex=g.createImageData(n,n);
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      const f=(x%8)/8;
      const ridge=Math.sin(f*Math.PI);
      const stitch=Math.sin(y*.75+Math.abs(f-.5)*5);
      const v=90+ridge*100+stitch*24+Math.random()*26;
      tex.data.set([v,v,v,255],(y*n+x)*4);
    }
    g.putImageData(tex,0,0);
  });
  surface.colorSpace=T.NoColorSpace;
  return surface;
}

// A single warm light diffused by pleated silk. The actual point lights
// illuminate the upholstery and register as reflections on the table.
function silk() {
  const map=canvasMap(512,(g,n)=>{
    const pixels=g.createImageData(n,n);
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      const v=y/n, r=Math.sin(2*Math.PI*x/16);
      const k=.51+.40*Math.sin(v*2.75)+.06*r+.025*Math.random();
      pixels.data.set([300*k,221*k+14,138*k+14,255],(y*n+x)*4);
    }
    g.putImageData(pixels,0,0);
  });
  return new T.MeshBasicMaterial({map,color:new T.Color(1.55,1.34,1.08)});
}

function tableSetting(room,{iron,brass,cloth,leather,contact}) {
  const page=paint(0xb7966a,.84);
  for(const [x,y,z,a,cover] of [[-.60,.788,.02,-.32,cloth],[-.58,.826,.04,-.59,leather]]){
    const book=new T.Group();
    book.position.set(x,y,z);
    book.rotation.y=a;
    room.add(book);
    box(book,page,0,.018,0,.264,.026,.174,.002);
    for(const h of [.003,.033])box(book,cover,0,h,0,.276,.006,.182,.002);
    box(book,cover,0,.018,-.087,.276,.036,.012,.005);
    for(const w of [-.104,-.094,.092])box(book,brass,w,.036,0,.002,.0004,.176);
  }
  contact(-.59,.787,.04,.48,.4);
  const crystal=paint(0xa8c4c8,.09,.63,{transparent:true,opacity:.38,depthWrite:false,
    envMapIntensity:1.9,side:T.DoubleSide});
  const lip=paint(0xeafbf8,.13,.42,{transparent:true,opacity:.67,envMapIntensity:1.55});
  const water=paint(0x8ad0e2,.16,.54,{transparent:true,opacity:.29,depthWrite:false});
  for(const [x,z,fill] of [[-.823,.35,.059],[.844,-.104,.089]]){
    contact(x,.787,z,.28,.27);
    round(room,brass,x,.792,z,.079,.075,.007);
    round(room,iron,x,.796,z,.075,.073,.003);
    mesh(room,new T.CylinderGeometry(.049,.042,.13,16,1,true),crystal,x,.865,z);
    round(room,crystal,x,.803,z,.042,.042,.013);
    round(room,water,x,.808+fill/2,z,.04+fill*.05,.04,fill);
    mesh(room,new T.TorusGeometry(.048,.0017,7,40),lip,x,.93,z).rotation.x=Math.PI/2;
    mesh(room,new T.TorusGeometry(.043,.002,7,40),lip,x,.813,z).rotation.x=Math.PI/2;
  }
}

// Bent palm fronds are cut along the midrib. Independent normals on the
// two leaf halves pick up the pendant light as the camera moves.
function palm(room,{iron,brass,rand,x,y,z,scale}) {
  const pot=new T.Group();
  room.add(pot);
  pot.position.set(x,y,z);pot.scale.setScalar(scale);
  round(pot,iron,0,.266,0,.264,.178,.532);
  round(pot,brass,0,.513,0,.266,.261,.022);
  round(pot,brass,0,.06,0,.194,.196,.026);
  const greens=[0x244934,0x173828,0x516339].map(c=>paint(c,.43,0,{side:T.DoubleSide}));
  const stem=paint(0x54482b,.74);
  for(let j=0;j<19;j++){
    const a=j*2.39996, r=.22+rand()*.51, h=2.08-r*.89+rand()*.24;
    const vec=new T.Vector3(Math.cos(a),0,Math.sin(a));
    const along=new T.Vector3(-vec.z,0,vec.x);
    const origin=vec.clone().multiplyScalar(.12);origin.y=.48;
    const mid=vec.clone().multiplyScalar(.18+r*.38);mid.y=h+.19;
    const end=vec.clone().multiplyScalar(r);end.y=h-r*.43;
    const curve=new T.QuadraticBezierCurve3(origin,mid,end);
    mesh(pot,new T.TubeGeometry(curve,12,.005,5,false),stem,0,0,0);
    const mat=greens[j%3];
    for(let i=0;i<13;i++){
      const t=.44+i*.041;
      const p=curve.getPoint(t);
      const length=(.095+.16*Math.sin(i*.25))*(.85+rand()*.34);
      for(const side of [-1,1]){
        const half=new T.PlaneGeometry(1,1,2,5);
        const pos=half.attributes.position;
        for(let k=0;k<pos.count;k++){
          const u=pos.getX(k)*2,v=pos.getY(k)+.5;
          const q=p.clone().addScaledVector(along,side*length*v*.79)
            .addScaledVector(vec,v*length*.6+u*.022*Math.sin(Math.PI*v));
          q.y+=v*(.056-length*.58*v)+.009*(1-Math.abs(u))*Math.sin(Math.PI*v);
          pos.setXYZ(k,q.x,q.y,q.z);
        }
        half.computeVertexNormals();
        mesh(pot,half,mat,0,0,0);
      }
    }
  }
}

export async function buildLounge(scene, renderer) {
  const room=new T.Group();
  scene.add(room);
  const [model,hdr] = await Promise.all([
    new GLTFLoader().loadAsync('./hand.glb'),
    new HDRLoader().loadAsync('/burger/finish/warm_restaurant.hdr')
  ]);
  hdr.mapping=T.EquirectangularReflectionMapping;
  scene.environment=hdr;
  scene.environmentIntensity=.22;
  scene.background=new T.Color(0x142034);
  scene.fog=new T.FogExp2(0x233449,.033);
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate=false;
  renderer.shadowMap.needsUpdate=true;
  const brass=paint(0xd4a261,.24,.87), iron=paint(0x231d1b,.3,.76);
  const wood=finish('kitchen_wood',0xb88f74,[2,1],.79);
  const floor=finish('herringbone_parquet',0xd1b7a0,[4,5],.77);
  const top=finish('kitchen_wood',0xb78964,[1.55,1],.47);
  const grain=canvasMap(256,(g,n)=>{
    const img=g.createImageData(n,n);
    for(let i=0;i<img.data.length;i+=4){
      const a=136+Math.random()*90;
      img.data.set([a,a,a,255],i);
    }
    g.putImageData(img,0,0);
  });
  const leather=paint(0x562315,.56,0,{bumpMap:grain,bumpScale:.004});
  const dark=paint(0x2a1714,.49), ivory=silk(), rim=flat(new T.Color(2.42,1.91,1.1));
  const lights=[];
  const bloomMap=canvasMap(192,(g,n)=>{
    const r=g.createRadialGradient(n/2,n/2,0,n/2,n/2,n/2);
    for(const [p,c] of [[0,'#ffd88baa'],[.21,'#ffb86b52'],[.48,'#ff873c1c'],[1,'#ff713300']])r.addColorStop(p,c);
    g.fillStyle=r;g.fillRect(0,0,n,n);
  });
  const bloom=new T.MeshBasicMaterial({map:bloomMap,transparent:true,blending:T.AdditiveBlending,depthWrite:false});
  const halo=(x,y,z,w,h)=>mesh(room,new T.PlaneGeometry(w,h),bloom,x,y,z);
  const cloth=paint(0x243730,.96,0,{bumpMap:grain,bumpScale:.002});
  const shadow=canvasMap(128,(g,n)=>{
    const rad=g.createRadialGradient(n/2,n/2,0,n/2,n/2,n/2);
    rad.addColorStop(0,'#000e');rad.addColorStop(.56,'#0009');rad.addColorStop(1,'#0000');
    g.fillStyle=rad;g.fillRect(0,0,n,n);
  });
  const ao = new T.MeshBasicMaterial({map:shadow,transparent:true,depthWrite:false});
  function contact(x,y,z,w,d) {
    mesh(room,new T.PlaneGeometry(w,d),ao,x,y+.002,z).rotation.x=-Math.PI/2;
  }
  box(room,floor,0,-.07,-1,9,.14,10);
  box(room,dark,0,3.55,-1,9,.1,10);
  box(room,wood,0,.29,-4.55,9,.58,.16);
  box(room,wood,0,3.19,-4.55,9,.65,.16);
  for(const s of [-1,1]){
    box(room,wood,s*3.97,1.75,-1,.16,3.5,8);
    box(room,wood,s*3.46,1.75,-4.48,1.08,3.5,.18);
    for(let i=0;i<10;i++)box(room,brass,s*(3.04+i*.093),1.74,-4.369,.009,3.37,.015);
    for(let j=0;j<6;j++)box(room,iron,s*(.52+j*.48),1.73,-4.51,.037,2.5,.08);
    for(const y of [.56,2.86]) box(room,brass,0,y,-4.43,6.08,.03,.14);
  }
  box(room,iron,0,1.7,-4.51,.062,2.5,.11);
  // Staggered towers with individual lit offices behind the mullions.
  let seed=437;
  const rand=()=> (seed=seed*16807%2147483647)/2147483647;
  const offices=[0x141c2a,0x263449,0x334c68,0xffd496,0xb4d8ff,0xffbb68].map(flat);
  for(let row=0;row<3;row++){
    for(let i=-8;i<=8;i++){
      const z=-12-row*6, x=i*2.4+rand(), h=1.25+rand()*3.9+row;
      box(room,offices[row],x,h-6,z,1.6+rand()*.5,12,1.3);
      for(let j=0;j<19;j++)for(let k=0;k<7;k++){
        if(rand()>.48)continue;
        const mat=offices[rand()<.76?2:3+Math.floor(rand()*3)];
        mesh(room,new T.PlaneGeometry(.105+rand()*.055,.12),mat,x+(k-3)*.21,h-.22-j*.31,z+.66);
      }
    }
  }
  for(const s of [-1,1]){
    const sofa=new T.Group();
    room.add(sofa);
    sofa.position.set(s*1.91,0,-1.17); sofa.rotation.y=-s*.57;
    contact(s*1.91,0,-1.17,2.7,2.25);
    box(sofa,dark,0,.24,0,1.69,.28,.97,.08);
    box(sofa,brass,0,.17,0,1.7,.028,.98);
    box(sofa,leather,0,.69,-.35,1.73,.91,.32,.14).rotation.x=-.13;
    for(const q of [-1,1]){
      box(sofa,leather,q*.373,.432,.076,.74,.214,.78,.082);
      box(sofa,leather,q*.805,.54,.04,.24,.58,.98,.115);
      box(sofa,cloth,q*.53,.72,-.035,.43,.44,.21,.094).rotation.set(-.2,0,q*.26);
      for(const j of [-1,1]) round(sofa,brass,q*.71,.103,j*.35,.03,.017,.205);
    }
    for(let i=-5;i<=5;i++){
      box(sofa,leather,i*.138,.84,-.218,.138,.56,.135,.059).rotation.x=-.13;
    }
    const x=s*2.63;
    round(room,brass,x,.89,-2.57,.016,.022,1.78);
    round(room,iron,x,.026,-2.57,.23,.26,.052);
    round(room,ivory,x,1.78,-2.57,.217,.354,.39);
    round(room,brass,x,1.586,-2.57,.354,.355,.016);
    round(room,brass,x,1.974,-2.57,.218,.22,.012);
    halo(x,1.661,-2.19,1.9,1.67);
    lights.push(new T.Vector3(x,1.58,-2.57));
    const lamp=new T.PointLight(0xffac61,6.8,4.5);
    lamp.position.set(x,1.54,-2.55);scene.add(lamp);
    // Two spun-brass pendants with frosted undersides.
    const py=s<0?2.18:2.42;
    round(room,iron,s*1.22,(3.5+py)/2,-.92,.008,.008,3.5-py);
    round(room,brass,s*1.22,py+.095,-.92,.066,.295,.216);
    round(room,rim,s*1.22,py-.016,-.92,.29,.28,.017);
    halo(s*1.22,py-.05,-.61,1.48,.76);
    lights.push(new T.Vector3(s*1.22,py-.05,-.92));
    const pendant=new T.PointLight(0xffc481,4,3.8);
    pendant.position.set(s*1.22,py-.06,-.92);scene.add(pendant);
  }
  // A brass-edged table, faceted catch bowl and a low upholstered bench.
  box(room,cloth,0,.33,-3.46,3.27,.54,.8,.105);
  box(room,cloth,0,.75,-3.8,3.32,.74,.24,.11);
  for(let k=-9;k<=9;k++)box(room,cloth,k*.17,.833,-3.665,.167,.63,.105,.053);
  box(room,top,0,.739,.18,2.36,.095,1.17,.046);
  box(room,brass,0,.702,.18,2.35,.018,1.16,.009);
  for(const s of [-1,1])box(room,iron,s*.91,.353,.18,.09,.705,.92);
  const bowl=new T.Vector3(.59,.88,.05);
  contact(.59,.787,.05,.54,.38);
  round(room,iron,.59,.817,.05,.156,.118,.062);
  mesh(room,new T.TorusGeometry(.142,.015,10,48),brass,.59,.852,.05).rotation.x=Math.PI/2;
  tableSetting(room,{iron,brass,cloth,leather,contact});
  palm(room,{iron,brass,rand,x:1.894,y:0,z:-3.05,scale:1.16});
  palm(room,{iron,brass,rand,x:-1.81,y:0,z:-3.04,scale:.78});
  // Glazing catches the room lights as a soft reflection behind the mullions.
  const glazing=paint(0x637b9a,.17,.64,{transparent:true,opacity:.19,depthWrite:false});
  mesh(room,new T.PlaneGeometry(5.9,2.3),glazing,0,1.71,-4.565);
  for(const s of [-1,1])halo(s*1.98,1.69,-4.56,.52,1.38);
  const vent=new T.Vector3(1.86,3.17,-4.399);
  box(room,iron,vent.x,vent.y,vent.z,.9,.204,.034,.014);
  for(let i=-3;i<=3;i++)box(room,brass,vent.x,vent.y+i*.023,vent.z+.022,.843,.008,.015);
  batch(room);
  const key=new T.DirectionalLight(0xffdfbb,.84);
  key.position.set(-3.6,5.3,3);key.castShadow=true;
  Object.assign(key.shadow.camera,{left:-5,right:5,top:5,bottom:-5,near:.1,far:18});
  key.shadow.mapSize.set(1024,1024);key.shadow.normalBias=.007;
  scene.add(key);
  // The lounge and hands are drawn in different passes. A tight shadow camera
  // follows close-ups without invalidating the much wider, static room map.
  const closeKey=key.clone();
  closeKey.visible=false;
  closeKey.shadow.mapSize.set(768,768);
  closeKey.shadow.bias=-.00013;
  closeKey.shadow.normalBias=.00044;
  closeKey.shadow.radius=2;
  scene.add(closeKey,closeKey.target);
  const focus=closeKey.target.position;
  function lightHands(hands) {
    key.visible=hands.size===0 || hands.size>4;
    closeKey.visible=!key.visible;
    if(key.visible)return;
    focus.set(0,0,0);
    for(const h of hands.values())focus.add(h.root.position);
    focus.multiplyScalar(1/hands.size);
    focus.y+=.071;
    let span=.2;
    for(const h of hands.values())span=Math.max(span,.132+focus.distanceTo(h.root.position));
    const cam=closeKey.shadow.camera;
    Object.assign(cam,{left:-span,right:span,top:span,bottom:-span,near:.05,far:2.7+span*2});
    cam.updateProjectionMatrix();
    closeKey.position.copy(key.position).normalize().multiplyScalar(1.35+span).add(focus);
    renderer.shadowMap.needsUpdate=true;
  }
  function lightRoom() {
    closeKey.visible=false;
    key.visible=true;
  }
  const edge=new T.DirectionalLight(0xa4cbff,1.07);
  edge.position.set(1.2,3,-3.5);scene.add(edge);
  scene.add(new T.HemisphereLight(0xffe8ce,0x736d88,.26));

  const skinTones=[0xd79972,0xb97852,0x935636,0xdfab8b];
  const sleeves=[0x203448,0x63312a,0x384336,0x6d6257];
  const {dial,tick}=makeDial();
  const dialMat=paint(0xffffff,.21,.07,{map:dial,emissiveMap:dial,emissive:0xffffff,emissiveIntensity:.15});
  const ribbing=makeRibbing();
  const steel=paint(0xb4c1c3,.26,.92);
  const surface=handSurface(model.scene);
  const rigs=skinTones.map((color,i)=>{
    const hand=model.scene.clone(true);
    const skin=paint(color,.56,0,{
      vertexColors:true, map:surface, bumpMap:surface, bumpScale:.00071
    });
    skin.color.multiplyScalar(1.17);
    const nails=paint(new T.Color(color).lerp(new T.Color(0xffdfcb),.48),.32,0,{vertexColors:true});
    hand.traverse(m=>{if(m.isMesh)m.material=m.name.startsWith('nail')?nails:skin;});
    const knit=paint(sleeves[i],.92,0,{bumpMap:grain,bumpScale:.00022});
    const rib=paint(sleeves[i],.88,0,{bumpMap:ribbing,bumpScale:.00049});
    const cuff=round(hand,knit,.008,-.159,-.01,.04,.059,.236);
    cuff.rotation.z=.07;
    cuff.name='sleeve';
    const trim=new T.Group();
    const watch=i===0||i===3;
    const edgeY=watch?-.039:-.016;
    round(trim,rib,.004,edgeY-.014,-.004,.037,.041,.028);
    round(trim,knit,.004,edgeY,-.004,.0374,.0375,.0022);
    round(trim,knit,.004,edgeY-.027,-.004,.041,.041,.0026);
    if(watch){
      const strap=paint(i===0?0x352016:0x292826,.54,0,{bumpMap:grain,bumpScale:.00012});
      const metal=i===0?brass:steel;
      round(trim,strap,0,-.020,-.002,.032,.033,.0185).scale.z=.74;
      for(const side of [-1,1]){
        round(trim,strap,0,-.02+side*.009,-.002,.0323,.0333,.0011).scale.z=.74;
        for(const y of [-.028,-.012]){
          box(trim,metal,side*.016,y,.0215,.007,.0025,.005,.0006).rotation.y=side*.18;
        }
      }
      round(trim,metal,0,-.02,.023,.0188,.0188,.0075).rotation.x=Math.PI/2;
      mesh(trim,new T.TorusGeometry(.01755,.0013,8,56),metal,0,-.02,.02645);
      round(trim,metal,0,-.001,.023,.0022,.0021,.00185);
      const face=mesh(hand,new T.CircleGeometry(.01695,64),dialMat,0,-.02,.02682);
      face.name='dial';
    }
    batch(trim);
    hand.add(trim);
    return hand;
  });
  function makeHand(id,variant,flip) {
    const root=rigs[variant].clone(true);
    const {cig,tip,setCig,dispose}=createCigarette();
    const axis=new T.Vector3(-.16,.36,.92).normalize();
    cig.scale.setScalar(.014);
    cig.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),axis);
    cig.position.set(-.0182,.149,-.003).addScaledVector(axis,-.014);
    const face=root.getObjectByName('dial');
    if(flip&&face)face.scale.x=-1;
    const flex=[];
    root.traverse(m=>{
      const i=m.morphTargetDictionary?.release;
      if(i!==undefined)flex.push({weights:m.morphTargetInfluences,i});
    });
    root.add(cig);
    root.traverse(part=>{
      if(part.isMesh && !part.material.transparent)part.castShadow=true;
    });
    root.scale.x=flip?-1:1;
    scene.add(root);
    return {
      root,sleeve:root.getObjectByName('sleeve'),cig,tip3:tip,setCig,tip:{x:0,y:0},id,variant,dispose,
      grip(release){ for(const {weights,i} of flex)weights[i]=release; }
    };
  }
  // Additional rows rest on a narrow, padded rail, matching the banquettes.
  function makeRail(){
    const rail=new T.Group();
    box(rail,leather,0,0,0,1,.072,.022,.009);
    box(rail,brass,0,-.022,.011,1,.003,.001);
    box(rail,top,0,-.031,.011,1,.014,.004,.001);
    scene.add(rail);
    return rail;
  }
  return {makeHand,makeRail,bowl,room,tick,vent,lights,lightHands,lightRoom};
}
