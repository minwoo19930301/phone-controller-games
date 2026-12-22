// 인형 모양. 몸통·머리 크기는 rules.mjs 의 물리 모양과 같고, 귀·발 같은 장식만 더합니다.
// 종류마다 봉제 도형 하나, 유광 도형 하나로 합쳐 두고 인스턴스로 그립니다.
import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {toys} from './rules.mjs'

const ball=new T.SphereGeometry(1,18,12),bead=new T.SphereGeometry(1,8,6),cone=new T.ConeGeometry(1,1,10)
const tube=new T.CylinderGeometry(1,1,1,14)
const temp=new T.Object3D(),color=new T.Color()
function piece(list,geometry,c,x,y,z,sx,sy=sx,sz=sx,rx=0,ry=0,rz=0){
 const g=geometry.index?geometry.toNonIndexed():geometry.clone()
 temp.position.set(x,y,z);temp.rotation.set(rx,ry,rz,'YXZ');temp.scale.set(sx,sy,sz);temp.updateMatrix()
 g.applyMatrix4(temp.matrix);color.set(c)
 const count=g.attributes.position.count,colors=new Float32Array(count*3)
 for(let i=0;i<count;i++)color.toArray(colors,i*3)
 g.setAttribute('color',new T.BufferAttribute(colors,3))
 g.clearGroups()
 list.push(g)
}
export function build(kind){
 const {id,body:f,detail:a,parts}=toys[kind]
 const soft=[],shine=[]
 const oval=(...args)=>piece(soft,ball,...args),dot=(...args)=>piece(shine,bead,...args)
 const ink='#221531',white='#fffdf6',pink='#ff7f98'
 // 얼굴: (cx,cy,cz) 는 얼굴 겉면의 가운데
 function face(cy,cz,spread,size=1){
  for(const s of [-1,1]){
   dot(ink,s*spread,cy,cz,.047*size,.06*size,.035*size)
   dot(white,s*spread-.016,cy+.022,cz+.033*size,.016*size)
   oval(pink,s*(spread+.095),cy-.085,cz-.035,.058,.036,.025,0,s*.55)
  }
 }
 function mouth(y,z){
  for(const s of [-1,1])dot(ink,s*.034,y,z,.04,.011,.012,0,0,s*.45)
 }
 if(parts[0].r){
  const [w,h,d]=parts[0].r,round=parts[0].round
  const box=new RoundedBoxGeometry(w*2.04,h*2.04,d*2.04,5,round*1.15)
  piece(soft,box,f,0,0,0,1)
  if(id==='kitty'){
   for(const s of [-1,1]){
    piece(soft,cone,f,s*.21,h+.11,0,.14,.27,.12,0,0,-s*.25)
    piece(soft,cone,'#ffbccc',s*.21,h+.095,.05,.072,.16,.08,0,0,-s*.25)
    oval(a,s*.18,-h+.03,d-.02,.11,.09,.09)
    for(const k of [-1,1])dot(ink,s*.27,-.02+k*.04,d+.012,.075,.007,.007,0,0,s*k*.18)
   }
   face(.06,d+.012,.13);oval(a,0,-.06,d-.005,.11,.075,.06);mouth(-.075,d+.058);dot('#ff6d8d',0,-.035,d+.062,.028,.02,.018)
   oval(f,w+.02,-h+.06,-.12,.08,.08,.2,0,.4)
  }else{
   for(const s of [-1,1]){
    oval(f,s*.21,h+.045,d-.14,.13,.12,.11)
    oval(white,s*.21,h+.065,d-.065,.082,.082,.06)
    dot(ink,s*.21,h+.07,d-.012,.045,.053,.03)
    dot(white,s*.21-.016,h+.092,d+.015,.016)
    oval(f,s*(w-.02),-h+.04,d-.03,.13,.07,.12)
    oval(pink,s*.27,-.005,d+.004,.07,.042,.02)
   }
   oval(a,0,-.085,d-.04,.3,.13,.06)
   for(const s of [-1,0,1])dot(ink,s*.075,.015-Math.abs(s)*-.022,d+.014,.05,.011,.012,0,0,s*.4)
  }
 }else{
  const r=parts[0].b,hr=parts[1].b,hy=parts[1].y,panda=id==='panda',duck=id==='duck'
  const limb=panda?a:f
  oval(f,0,0,0,r*1.03,r*.98,r)
  oval(panda?white:a,0,-.035,r*.54,r*.66,r*.64,r*.52)
  oval(f,0,hy,0,hr*1.14,hr*1.02,hr*1.04)
  for(const s of [-1,1]){
   oval(duck?a:limb,s*r*.55,-r*.78,r*.56,r*.31,r*.25,r*.42)
   if(!duck)oval(a,s*r*.55,-r*.79,r*.96,r*.18,r*.15,r*.05)
   oval(limb,s*r*.9,r*.04,r*.22,r*.25,r*.45,r*.29,0,0,s*.55)
   const top=hy+hr*.85
   if(id==='bun'){
    oval(f,s*hr*.45,top+hr*.6,-.02,hr*.3,hr*.82,hr*.24,0,0,-s*.2)
    oval('#ffe3dc',s*hr*.47,top+hr*.62,hr*.17,hr*.17,hr*.6,hr*.09,0,0,-s*.2)
   }else if(!duck){
    oval(limb,s*hr*.82,top-.02,0,hr*.38,hr*.38,hr*.26)
    if(!panda)oval(a,s*hr*.82,top-.02,hr*.19,hr*.22,hr*.22,hr*.1)
   }
   if(panda)oval(a,s*hr*.42,hy+hr*.1,hr*.9,hr*.27,hr*.33,hr*.15,0,0,-s*.45)
  }
  const fz=panda?hr*1.09:hr*.98
  face(hy+hr*.1,fz,hr*.42,panda?.9:1)
  if(duck){
   oval(a,0,hy-hr*.18,hr*1.03,hr*.46,hr*.2,hr*.3)
   oval('#ffe36b',0,hy+hr*1.08,0,hr*.16,hr*.3,hr*.16,0,0,.45)
  }else{
   oval(panda?white:a,0,hy-hr*.25,hr*.93,hr*.43,hr*.31,hr*.22)
   dot(ink,0,hy-hr*.14,hr*1.14,.048,.033,.026);mouth(hy-hr*.33,hr*1.13)
  }
  if(id==='bun'){oval(white,0,-r*.5,-r*.93,.13,.13,.13);for(const s of [-1,1])oval('#ff3f77',s*.09,r*.77,r*.77,.1,.065,.05,0,0,s*.4);dot('#ff3f77',0,r*.77,r*.8,.05)}
  if(id==='bear')for(const s of [-1,1]){oval('#3fc4b6',s*.11,r*.79,r*.76,.11,.075,.05,0,0,-s*.35);dot('#2aa598',0,r*.79,r*.8,.052)}
  if(id==='star'){
   const y=hy+hr*.95
   piece(shine,tube,'#ffc62e',0,y+.03,0,hr*.55,.11,hr*.55)
   for(let i=0;i<5;i++){
    const t=i*Math.PI*2/5,x=Math.sin(t)*hr*.45,z=Math.cos(t)*hr*.45
    piece(shine,cone,'#ffd748',x,y+.17,z,.064,.2,.064)
    dot('#fff5ae',x,y+.29,z,.038)
   }
   dot('#e8256a',0,y+.035,hr*.56,.055,.058,.035)
   for(const s of [-1,1])oval('#e8306f',s*.12,r*.78,r*.78,.12,.08,.05,0,0,s*.35)
   dot('#ffd748',0,r*.78,r*.82,.056)
  }
 }
 return {soft:mergeGeometries(soft),shine:shine.length?mergeGeometries(shine):null}
}
