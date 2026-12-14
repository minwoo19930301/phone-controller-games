// East pavement, Sejong-daero. Metres, -Z north. Geographic anchors from
// OpenStreetMap contributors, https://www.openstreetmap.org/copyright
// The shelter geometry, graphics and banners are original; no photos embedded.
// Shelter reference: https://www.koreatimes.co.kr/southkorea/society/20260113/seoul-commute-disrupted-by-bus-strike-despite-extra-subway-shuttle-service
// Posted route samples: https://allnosun.com/citybus/seoul/stop/01118
import * as T from 'three';
import { buildingAt } from './levels.mjs';
import { addGrove } from '../golf/nature.js';

import {mobile,lean} from './quality.mjs'
import {drawing,signBatch} from './scene-budget.js'

const font = '"Pretendard Variable","Apple SD Gothic Neo",Arial,sans-serif';
const axis = z => 26 + .027*z;
const steel = 0x313e46, zinc = 0x8b9497, stone = 0xb7b4aa, oak = 0x996d45;
const line5 = '#9550c0', jade = '#14676f', yellow = '#ffdb51', white = '#fafbfb';
const faceWest = -Math.PI/2;

// All type, stop diagrams, wayfinding and editorial graphics are generated
// once. Repeated signage is instanced by texture, not by individual glyph.
function printed(w,h,base,draw) {
  const c=drawing(w,h,lean?192:256), canvas=c.canvas;
  const fill=(color,...rect)=>{ c.fillStyle=color; c.fillRect(...rect); };
  const txt=(value,x,y,size,color=white,width=w,weight=780)=>{
    c.font=weight+' '+size+'px '+font;
    c.textAlign='center'; c.textBaseline='middle'; c.fillStyle=color;
    c.fillText(value,x,y,width);
  };
  const disk=(x,y,r,color)=>{
    c.beginPath(); c.arc(x,y,r,0,Math.PI*2); c.fillStyle=color; c.fill();
  };
  fill(base,0,0,w,h);
  draw(fill,txt,disk);
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;
  map.anisotropy=mobile?1:4;
  return new T.MeshStandardMaterial({map,emissiveMap:map,emissive:0xffffff,emissiveIntensity:.24,roughness:.51});
}

function shelterBoards() {
  const stop=printed(1536,160,'#222b30',(r,t)=>{
    t('◀   광화문역2번출구 · KT광화문지사   ▶',768,54,72,white,1490);
    t('Gwanghwamun Station Exit 2    /    KT Gwanghwamun     01–118',768,124,34,'#b5c7ce',1440);
  });
  const routes=printed(1536,768,'#ccd1d4',(r,t,c)=>{
    const ids=['109','606','708','1020','1711','7016','7018','7212'];
    ids.forEach((id,j)=>{
      const x=7+j%4*382, y=8+Math.floor(j/4)*378;
      const col=j<3?'#154ca2':'#37883c';
      r(white,x,y,373,369);r(col,x,y,373,57);
      t(id,x+79,y+32,50);
      t('정류장 안내',x+264,y+30,25);
      for(let k=0;k<4;k++) {
        const yy=y+95+k*52;
        r(col,x+25,yy,319,3);
        for(let i=0;i<9;i++){
          const xx=x+25+i*39;
          c(xx,yy,6,col); c(xx,yy,3,white);
          for(let z=0;z<3;z++)r('#455361',xx-11,yy+13+z*5,16+(i+z+k)%4*2,2);
        }
      }
      r('#e4e9ee',x+12,y+308,348,43);
      t('서울특별시      버스정보안내      120',x+188,y+332,17,'#21364b',328);
    });
  });
  const display=printed(512,192,'#0e1519',(r,t)=>{
    t('109    경복궁     3분',256,50,52,'#ffae28',478);
    t('1711   도착 예정',256,143,50,'#9cec55',474);
    for(let i=0;i<512;i+=4)r('#0004',i,0,1,192);
    for(let i=0;i<192;i+=4)r('#0004',0,i,512,1);
  });
  const poster=printed(512,864,'#e9bf53',(r,t,c)=>{
    c(261,489,181,'#ee7646');
    for(let i=0;i<20;i++){
      const y=580+10*i;
      r('#173d76',0,y,512,2+i*.23);
    }
    for(let i=0;i<4;i++){
      const x=92+104*i;
      r('#f1e8c7',x,495,27,105);
      r('#203649',x-28,473,83,28);r('#203649',x-16,450,59,28);
      r('#203649',x+3,421,19,31);
    }
    t('광화문',256,139,110,'#102f4b');
    t('도시 산책',256,258,89,'#102f4b');
    t('SEOUL   /   CITY WALKS',256,811,29,'#152b43');
  });
  const regular=printed(384,768,'#e6ecec',(r,t,c)=>{
    r('#0e519a',0,0,384,264);c(192,132,100,white);
    t('BUS',192,137,67,'#0e519a');
    t('광화문한국통신',192,335,43,'#152a3e',345);t('KT',192,398,41,'#152a3e');
    t('01–599',192,489,55,'#485867');
    r('#278746',0,570,384,198);
    t('서울 시내버스',192,674,45,white,342);
  });
  return {stop,routes,display,poster,regular};
}

function subwaySign(number) {
  return printed(256,1152,jade,(r,t,c)=>{
    r('#f3f6f4',0,0,256,219); c(128,106,90,yellow);
    t('M',128,86,116,'#182937');r('#182937',71,141,114,12);
    t(''+number,128,318,149,yellow);
    t('출구  EXIT',128,437,37);
    ['광','화','문'].forEach((letter,i)=>t(letter,95,581+126*i,96));
    t('역',95,951,80);
    c(194,560,42,line5);t('5',194,565,67);
    t('Gwanghwamun',128,1074,32,white,228);
  });
}

function avenueFlag(color) {
  return printed(312,856,color,(r,t,c)=>{
    t('SEOUL',156,73,53,white,277);
    c(156,235,103,'#f6bc5f');
    for(let j=0;j<12;j++)r(color,0,247+j*9,312,2+j*.48);
    ['광','화','문'].forEach((v,i)=>t(v,156,431+i*128,105));
    t('GWANGHWAMUN',156,807,28,white,277);
  });
}

export function streetFurniture(scene) {
  const root=new T.Group();
  root.name='EastPavement';
  scene.add(root);
  let seed=761;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const metal = new T.MeshStandardMaterial({metalness:.42,roughness:.36});
  const granite = new T.MeshStandardMaterial({roughness:.88});
  const windows = new T.MeshStandardMaterial({
    color:0x92c3cf,metalness:.23,roughness:.14,transparent:true,opacity:.37,depthWrite:false
  });
  const light = new T.MeshBasicMaterial({color:0xffefbf});
  const paint = new T.MeshStandardMaterial({roughness:.61});
  const cassettes = new Map();
  const cube = new T.BoxGeometry(), quad = new T.PlaneGeometry(), post = new T.CylinderGeometry(.5,.5,1,10);
  const obj = new T.Object3D();
  function add(geo,m,x,y,z,w,h,l,col,ry=0,rx=0,rz=0){
    if(!cassettes.has(m))cassettes.set(m,new Map());
    const byShape=cassettes.get(m);
    if(!byShape.has(geo))byShape.set(geo,[]);
    obj.position.set(x,y,z);
    obj.scale.set(w,h,l);
    obj.rotation.set(rx,ry,rz,'YXZ');
    obj.updateMatrix();
    byShape.get(geo).push([obj.matrix.clone(),col]);
  }
  const box=(x,y,z,w,h,l,col=steel,m=metal,ry=0,rx=0,rz=0)=>add(cube,m,x,y,z,w,h,l,col,ry,rx,rz);
  const rod=(x,y,z,d,h,col=steel)=>add(post,metal,x,y,z,d,h,d,col);
  const sign=(m,x,y,z,w,h,a=faceWest)=>add(quad,m,x,y,z,w,h,1,0xffffff,a);
  const shrub=[], understory=[];
  function seat(x,z,w) {
    if(buildingAt(x,z,2.6))return;
    for(const a of [-1,1]) {
      box(x,.246,z+a*(w/2-.22),.42,.486,.08);
      box(x,.058,z+a*(w/2-.22),.59,.081,.17,zinc);
    }
    for(let j=0;j<5;j++)box(x-.21+j*.105,.501,z,.095,.066,w,oak,paint);
    for(let j=0;j<2;j++)box(x+.251+j*.016,.722+j*.106,z,.063,.096,w,oak,paint);
    for(const a of [-1,1])box(x+.24,.658,z+a*(w/2-.22),.036,.411,.046);
  }

  // Sidewalk targets (50.42,404.55) and (49.77,430.52). Move the glazing
  // back from the road to keep the model's curbs and walking lane clear.
  const boards=shelterBoards();
  {
    const x=52.79, z=404.55;
    box(x-.72,2.94,z,2.34,.116,7.35);
    box(x-.72,3.007,z,2.261,.034,7.274,0x738790);
    for (let i=0;i<5;i++) {
      const zz=z-3.51+1.755*i;
      box(x-.776,2.831,zz,2.296,.083,.083);
      box(x-.743,2.771,zz,1.766,.024,.042,white,light);
    }
    for (const off of [-3.42,-2.28,-.62,1.003,2.501,3.445]) {
      box(x,1.412,z+off,.122,2.824,.091);
      box(x,.057,z+off,.22,.113,.20,zinc);
    }
    // Clear rear wall and wind screen with two frosted visual cues.
    box(x,1.52,z,.049,2.499,6.87,0xffffff,windows);
    box(x-.821,1.51,z-3.441,1.643,2.511,.053,0xffffff,windows);
    for(const y of [1.08,1.177])box(x-.84,y,z-3.445,1.602,.036,.061,0xa7c9cf,paint);
    box(x-.05,2.533,z+.119,.109,.384,4.739);
    sign(boards.stop,x-.112,2.533,z+.119,4.698,.366);
    box(x-.049,1.621,z+.126,.123,1.239,4.745,zinc);
    sign(boards.routes,x-.117,1.619,z+.126,4.631,1.176);
    box(x-.15,1.402,z-2.843,.34,2.58,1.164);
    sign(boards.display,x-.326,2.51,z-2.843,1.053,.351);
    sign(boards.poster,x-.329,1.256,z-2.843,1.046,1.885);
    sign(boards.poster,x+.029,1.31,z-2.843,1.046,1.885,Math.PI/2);
    seat(x-.51,z+.063,4.00);
    for(let i=0;i<7;i++)box(x-1.94,.017,z-3.05+i,.38,.032,.979,0xe8b540,granite);
    box(x-1.758,1.42,z-3.45,.21,2.841,.21);
    for(let i=0;i<5;i++)box(x-1.777,2.303+i*.064,z-3.45,.23,.024,.238,zinc);
    for(const i of [-1,1])box(x-.132,1.489,z+2.544+i*.431,.122,1.82,.045);
  }
  {
    const x=53.48, z=430.52;
    rod(x,1.719,z,.086,3.45);rod(x,.367,z,.157,.732);
    box(x,2.638,z,.121,1.45,.724);
    sign(boards.regular,x-.065,2.638,z,.711,1.421);
    sign(boards.regular,x+.065,2.638,z,.711,1.421,Math.PI/2);
    for(let i=0;i<2;i++){
      rod(x+.439,.412,z-1.562-.566*i,.505,.824,i?0x58656b:0x394b51);
      rod(x+.439,.856,z-1.562-.566*i,.518,.086,zinc);
      rod(x+.439,.901,z-1.562-.566*i,.367,.018,0x18252b);
    }
  }
  // Seoul Metro Line 5. The mapped fourth entrance already has stone walls.
  // Keep this at street level; the station is a landmark, not a traversable tunnel.
  for(const [no,x,z] of [[2,53.04,382.94],[3,66.42,519.50],[4,56.39,582.24]]) {
    const totem=subwaySign(no);
    const tx=x-(no===4?2.53:1.33);
    box(tx,2.194,z,.388,4.39,.384,0xc1c8c9);
    box(tx,.171,z,.508,.341,.504,0x76868a);
    for(let i=0;i<4;i++){
      const a=i*Math.PI/2;
      sign(totem,tx+.199*Math.sin(a),3.419,z+.199*Math.cos(a),.375,1.859,a);
    }
    if(no===4)continue;
    const zz=z+2.769;
    box(x,.022,zz,2.31,.041,5.608,0x242b30,granite);
    for(let j=0;j<15;j++) {
      box(x,.053,z+.143+j*.341,2.233,.023,.28,
        new T.Color(0x92948e).multiplyScalar(Math.max(.04,1-j*.075)).getHex(),granite);
    }
    for(const s of [-1,1]){
      box(x+s*1.10,.21,zz,.168,.422,5.612,stone,granite);
      box(x+s*1.10,.739,zz,.066,.656,5.51,0xffffff,windows);
      box(x+s*1.10,1.071,zz,.089,.065,5.61,zinc);
      for(let i=0;i<5;i++)box(x+s*1.10,.73,z+.06+1.348*i,.068,.803,.067);
    }
    box(x,.532,z+5.57,2.344,1.057,.154,stone,granite);
    box(x,.028,z-.459,2.27,.055,.36,0xefbe45,granite);
    if(no===3){
      for(const i of [-1,1])for(const k of [-1,1])box(x+1.10*i,1.406,zz+2.69*k,.094,2.816,.112);
      box(x,2.834,zz,2.507,.076,5.811,zinc);
      box(x,2.762,zz,2.467,.075,5.798,0x523c6f);
    }
  }

  // The lamp locations are shared with city.js. The upper arms, straps and
  // cloth faces fit over its coloured banner blanks, leaving the left plaza alone.
  const redFlag=avenueFlag('#a13731'), blueFlag=avenueFlag('#164e92');
  for(let z=131.5;z<590;z+=33.5){
    const x=axis(z)+14.6;
    for(const y of [5.01,7.804]) {
      box(x+.597,y,z,1.296,.038,.089,0xa4a6a9);
      box(x,y,z,.239,.112,.209,zinc);
    }
    box(x-2.471,9.023,z,1.14,.111,.417,0x525d64);
    box(x-.532,8.711,z,1.26,.058,.087,zinc,metal,0,0,-.431);
    box(x,2.037,z,.268,.119,.262,zinc);
    rod(x,.088,z,.431,.176);
    const banner=z%2>.9?blueFlag:redFlag;
    for(const s of [-1,1])sign(banner,x+.63,6.404,z+s*.035,1.039,2.767,s>0?0:Math.PI);
  }

  // Vary the planting within low granite curbs. Keep the projected OSM side
  // roads at z 172, 185, 313, 358 and 481 passable.
  function bed(x,z,w,d,low=false) {
    if(buildingAt(x,z,Math.max(w,d)/2+1))return;
    const h=low?.205:.404;
    box(x,h*.5,z,w,h,d,stone,granite);
    box(x,h-.04,z,w+.074,.105,d+.074,0xd1cbbd,granite);
    box(x,h+.014,z,w-.153,.041,d-.141,0x49382a,granite);
    for(let j=0;j<Math.floor(d*w*(lean?.69:mobile?1.03:1.95));j++){
      const offx=(random()-.5)*(w-.32),offz=(random()-.5)*(d-.34);
      const size=.448+random()*.596;
      const item={x:x+offx,y:h+.086,z:z+offz,s:size,r:random()*Math.PI,tint:random()};
      (j%3===0?understory:shrub).push(item);
    }
  }
  for(const z of [144,213,237,259,282,298,326,342,392,417,439,455,502,528,551,567]){
    const x=axis(z);
    bed(x+18.93,z,2.54,7.152,true);
    if(z>180&&z!==502&&z!==567)seat(x+20.874,z,3.19);
    if(z<260||z>370){
      bed(x+25.33,z+1.107,1.74,7.202);
      if(z!==528)bed(70.58,z-.371,2.04,8.633,true);
    }
  }
  for(const z of [129,154,224,250,272,291,338,412,446,464,516,543,561]){
    const x=axis(z);
    if(z!==412)bed(x+15.37,z,1.045,3.351);
    if(z!==561)seat(x+22.698,z,2.611);
  }
  for(const z of [202,373,483]){
    const x=axis(z)+15.981;
    for(const s of [-1,1])for(let i=0;i<2;i++){
      const zz=z+s*(5.61+i*1.74);
      rod(x,.409,zz,.164,.819,steel);
      rod(x,.723,zz,.168,.055,0xffd659);
      rod(x,.844,zz,.166,.049,zinc);
    }
  }
  const panels=mobile?signBatch(root):null;
  const plants=mobile?[addGrove(root,'shrub',shrub.concat(understory))]:[addGrove(root,'shrub',shrub),addGrove(root,'tuft',understory)];
  for(const item of plants)if(item)item.castShadow=true;
  for(const [mat,list] of cassettes)for(const [geometry,entries] of list){
    if(mobile&&geometry===quad&&mat.map){
      for(const [matrix] of entries)panels.add(mat.map,matrix);
      continue;
    }
    const batch=new T.InstancedMesh(geometry,mat,entries.length);
    entries.forEach(([matrix,color],i)=>{
      batch.setMatrixAt(i,matrix);
      if(color!==0xffffff||!mat.map)batch.setColorAt(i,new T.Color(color));
    });
    batch.castShadow=mat===granite||mat===metal;
    batch.receiveShadow=mat!==light;
    batch.computeBoundingSphere();
    root.add(batch);
  }
  panels?.finish();
  return root;
}
