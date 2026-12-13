import * as T from 'three'
import {ITEMS,gates,column,prize} from './items.js'
import {LEN} from './drive.js'

// Reuse the same small pool for every viewport. No textures or geometry are built mid-lap.
function paintTile(draw){
 const cv=document.createElement('canvas')
 cv.width=cv.height=256
 const g=cv.getContext('2d')
 draw(g)
 const tex=new T.CanvasTexture(cv)
 tex.colorSpace=T.SRGBColorSpace
 return tex
}
function medallion({color,path}){
 return paintTile(g=>{
  g.translate(128,128)
  g.lineJoin=g.lineCap='round'
  const edge=new Path2D()
  for(let i=0;i<6;i++)edge.lineTo(101*Math.sin(i*Math.PI/3),-101*Math.cos(i*Math.PI/3))
  edge.closePath()
  g.shadowColor=color;g.shadowBlur=24
  g.fillStyle='#08131e';g.fill(edge)
  g.lineWidth=10;g.strokeStyle=color;g.stroke(edge)
  g.shadowBlur=0
  const grad=g.createLinearGradient(0,-96,0,91)
  grad.addColorStop(0,color+'aa');grad.addColorStop(.5,color+'19');grad.addColorStop(1,color+'50')
  g.fillStyle=grad;g.fill(edge)
  g.scale(.86,.86);g.strokeStyle='#ffffffe3';g.lineWidth=2;g.stroke(edge)
  g.scale(5.1,5.1);g.translate(-16,-16);g.lineWidth=3.1;g.strokeStyle='#fff'
  g.stroke(new Path2D(path))
 })
}
function opacityMap(smoke=false){
 return paintTile(g=>{
  const grad=g.createRadialGradient(128,128,0,128,128,127)
  grad.addColorStop(0,smoke?'#ffffffda':'#fff')
  grad.addColorStop(.55,smoke?'#ffffff43':'#ffffff87')
  grad.addColorStop(1,'#ffffff00')
  g.fillStyle=grad;g.fillRect(0,0,256,256)
 })
}
export function raceEffects(scene,road,loc,rot){
 const disc=opacityMap(),puff=opacityMap(true)
 const materials={}
 for(const [k,v] of Object.entries(ITEMS)){
  materials[k]=new T.MeshBasicMaterial({map:medallion(v),transparent:true,depthWrite:false,toneMapped:false,side:T.DoubleSide})
 }
 const add=o=>{o.visible=false;scene.add(o);return o}
 const plane=new T.PlaneGeometry(1,1)
 const light=(color,map=disc)=>new T.MeshBasicMaterial({color,map,transparent:true,depthWrite:false,toneMapped:false,blending:T.AdditiveBlending})
 const floors=Array.from({length:5},()=>add(new T.Mesh(plane,light(0xffffff))))
 const signs=floors.map(()=>add(new T.Mesh(plane,materials.turbo)))
 // Ground patches use a ring of iridescent bubbles and a translucent centre.
 const bubbles=paintTile(g=>{
  const c=g.createRadialGradient(128,128,0,128,128,123)
  c.addColorStop(0,'#5518be69');c.addColorStop(.78,'#ad6effaa');c.addColorStop(1,'#dfdcff00')
  g.fillStyle=c;g.fillRect(0,0,256,256)
  for(let i=0;i<49;i++){
   const a=i*2.4,r=Math.sqrt(i)*15,x=128+r*Math.sin(a),y=128+r*Math.cos(a),s=8+i%11
   const b=g.createRadialGradient(x-s*.36,y-s*.33,0,x,y,s)
   b.addColorStop(0,'#fff');b.addColorStop(.3,'#e3b6ff');b.addColorStop(.72,'#ab23e4cc');b.addColorStop(1,'#efe2ffdb')
   g.beginPath();g.arc(x,y,s,0,Math.PI*2);g.fillStyle=b;g.fill()
  }
 })
 const mat=new T.MeshBasicMaterial({map:bubbles,depthWrite:false,transparent:true,toneMapped:false})
 const spots=Array.from({length:24},()=>add(new T.Mesh(plane,mat)))
 const ring=new T.RingGeometry(.956,1,48).rotateX(-Math.PI/2)
 const shells=new T.SphereGeometry(1,24,12)
 const guard=new T.ShaderMaterial({
  transparent:true,depthWrite:false,blending:T.AdditiveBlending,
  vertexShader:`varying float edge;
   void main(){
    vec4 v=modelViewMatrix*vec4(position,1.);
    edge=1.-max(0.,dot(normalize(normalMatrix*normal),normalize(-v.xyz)));
    gl_Position=projectionMatrix*v;
   }`,
  fragmentShader:`varying float edge;
   void main(){gl_FragColor=vec4(.14,.77,1.,.07+.8*pow(edge,2.));}`
 })
 const strike=paintTile(g=>{
  g.shadowColor=ITEMS.bolt.color;g.shadowBlur=15;g.lineJoin='round'
  const flash=new Path2D('M154 -4 91 103 156 81 109 166 143 151 128 255M111 70 182 45 199 5M126 138 60 169 35 202')
  for(const [color,width] of [[ITEMS.bolt.color,13],['#fff',5]]){
   g.strokeStyle=color;g.lineWidth=width;g.stroke(flash)
  }
 })
 const lightning=new T.MeshBasicMaterial({map:strike,transparent:true,depthWrite:false,toneMapped:false})
 const flare=light(0xff8438),glint=light(0xfffcaa)
 const pool=Array.from({length:9},()=>{
  const ripple=new T.MeshBasicMaterial({toneMapped:false,transparent:true,depthWrite:false,side:T.DoubleSide})
  return {
   shell:add(new T.Mesh(shells,guard)),pulse:add(new T.Mesh(ring,ripple)),echo:add(new T.Mesh(ring,ripple)),
   badge:add(new T.Mesh(plane,materials.pulse)),bolt:add(new T.Mesh(plane,lightning)),
   tail:add(new T.Mesh(plane,flare)),core:add(new T.Mesh(plane,glint)),glow:add(new T.Mesh(plane,light(0xffffff)))
  }
 })
 const smoke=Array.from({length:16},()=>add(new T.Mesh(plane,new T.MeshBasicMaterial({map:puff,color:0xbebbb7,depthWrite:false,transparent:true}))))
 const rubber=paintTile(g=>{
  const fade=g.createLinearGradient(0,0,0,256)
  fade.addColorStop(0,'#ffffff82');fade.addColorStop(.18,'#fff');fade.addColorStop(1,'#ffffff00')
  g.fillStyle=fade
  for(let i=0;i<64;i++){
   g.globalAlpha=(.7+.26*Math.sin(i*592))*Math.min(1,i/5,(64-i)/5)
   g.fillRect(i*4,0,4,256)
  }
 })
 const roadmark=new T.MeshBasicMaterial({map:rubber,color:0x10151c,opacity:.67,transparent:true,depthWrite:false})
 const tireMarks=Array.from({length:2},()=>add(new T.Mesh(plane,roadmark)))
 for(const strip of tireMarks)strip.renderOrder=-1
 const hide=arr=>{for(const o of arr)o.visible=false}
 function flat(o,f,x,y,w,h,along=0,yaw=0){
  o.visible=true
  o.position.copy(loc(f,x,y));o.quaternion.copy(rot(f.yaw+yaw,f.pitch))
  if(along)o.translateZ(along)
  o.rotateX(-Math.PI/2);o.scale.set(w,h,1)
 }
 return function show(p,cars,patches,t,items){
  hide(floors);hide(signs);hide(spots);hide(smoke);hide(tireMarks)
  for(const set of pool)hide(Object.values(set))
  if(!p||p.done)return
  if(items){
   // A gate disappears only for the driver who has just crossed it.
   const index=gates.findIndex(d=>d>p.d)
   const n=index<0?0:index,gate=gates[n],distance=(gate-p.d+LEN)%LEN
   if(distance<175&&(index>=0||!p.finalLap)){
    const point=road.at(gate)
    // Lower the signs onto their lane markers before the onboard camera reaches them.
    const approach=Math.min(1,Math.max(0,(distance-.8)/(p.view?7:3)))
    const size=approach*approach*(3-2*approach)
    for(let i=0;i<5;i++){
     const x=column(i-2,point.w),key=prize(n,i-2,p.slot)
     const o=signs[i],floor=floors[i]
     o.material=materials[key];o.visible=size>.01
     o.position.copy(loc(point,x,.06+size*(1.18+.12*Math.sin(t*4+i*.57))))
     o.quaternion.copy(rot(point.yaw,point.pitch));o.scale.setScalar(2.07*size)
     flat(floor,point,x,.05,2.8,4)
     floor.material.color.set(ITEMS[key].color)
    }
   }
   let used=0
   for(const q of patches){
    const d=(q.d-p.d+LEN*1.5)%LEN-LEN*.5
    if(used>=spots.length||d>145||d< -10)continue
    const scale=Math.min(1,q.life*2)
    flat(spots[used++],road.at(q.d),q.offset,.064,3.65*scale,3.8*scale)
   }
  }
  let i=0
  for(const q of cars){
   const distance=(q.d-p.d+LEN*1.5)%LEN-LEN*.5
   // A rear kart can be between the chase camera and the player. Keep the
   // vehicle visible, but never draw its shield, strike or badge across our view.
   if(q.done||distance>145||distance< -1.8)continue
   if(!q.shield&&!q.boost&&!q.slow&&!q.pulse&&!q.blocked)continue
   const fx=pool[i++],f=road.at(q.d)
   if(q.shield||q.blocked){
    const s=fx.shell
    s.visible=true;s.position.copy(loc(f,q.offset,.52));s.quaternion.copy(rot(f.yaw+q.heading+q.slip,f.pitch))
    s.scale.set(1.47,1.27,3.24).multiplyScalar(1+.025*Math.sin(t*7)+q.blocked*.3)
   }
   if(q.boost){
    const v=.94+.08*Math.sin(t*49)
    flat(fx.tail,f,q.offset,.24,1.02,4.48*v,3.5,q.heading+q.slip)
    flat(fx.core,f,q.offset,.26,.45,3.4*v,3.1,q.heading+q.slip)
   }
   if(q.pulse||q.slow){
    // Direction, radius and colour distinguish a cast from a hit, even in split-screen.
    const cast=q.pulse>0,item=cast?q.cast:q.effect,phase=cast?1-q.pulse/.55:(t*1.9)%1
    const wave=fx.pulse,pose=rot(f.yaw,f.pitch)
    wave.material.color.set(ITEMS[item].color)
    wave.material.opacity=cast?Math.min(.94,q.pulse*5):.8
    wave.visible=true;wave.position.copy(loc(f,q.offset,.45))
    wave.quaternion.copy(pose)
    wave.scale.setScalar(cast?1.4+phase*6.6:1.69+.2*Math.sin(t*12))
    if(item==='wave'||item==='magnet'||item==='gust'){
     const echo=fx.echo
     echo.visible=true;echo.quaternion.copy(pose);echo.position.copy(wave.position)
     if(item==='wave'){
      wave.scale.setScalar(cast?2+phase*33:2+phase)
      echo.scale.setScalar(wave.scale.x*.75)
     }else if(item==='magnet'){
      wave.scale.setScalar(5-3.6*phase)
      echo.scale.setScalar(5-3.6*((phase+.5)%1))
     }else{
      wave.scale.set(3.5,1,.85);echo.scale.copy(wave.scale)
      wave.translateZ(phase*9-3);echo.translateZ(phase*9-5)
     }
    }
    if(q.slow){
     fx.glow.material.color.set(ITEMS[q.effect].color)
     flat(fx.glow,f,q.offset,.085,4,7)
     if(q.effect==='bolt'&&q.slow>1.12){
      const flash=fx.bolt
      flash.visible=true
      if(q===p&&p.view){
       // In the onboard cameras land the strike on a front wheel, clear of the driver's sightline.
       flash.position.copy(loc(f,q.offset,.02));flash.quaternion.copy(rot(f.yaw+q.heading+q.slip,f.pitch))
       flash.translateX(-1.48);flash.translateZ(-1.9);flash.translateY(1.85)
       flash.scale.set(1.65,3.7,1)
      }else{
       flash.position.copy(loc(f,q.offset,4.25));flash.quaternion.copy(pose)
       flash.scale.set(3.8+.4*Math.sin(t*48),7.6,1)
      }
     }
     if(q!==p&&distance>2){
      const badge=fx.badge
      badge.visible=true;badge.material=materials[q.effect]
      badge.position.copy(loc(f,q.offset,2+.12*Math.sin(t*8)))
      badge.quaternion.copy(pose);badge.scale.setScalar(1.4)
     }
    }
   }
  }
  const gain=Math.min(1,Math.abs(p.slip)*4.5)
  if(gain>.1){
   const yaw=p.heading+p.slip,frame=road.at(p.d),smokeRotation=rot(frame.yaw,frame.pitch)
   for(const side of [-1,1]){
    const x=p.offset+side*.81-1.67*Math.sin(yaw)
    flat(tireMarks[side<0?0:1],road.at(p.d-1.62),x,.041,.31,4.2*gain,1.82*gain,p.heading)
    for(let j=0;j<8;j++){
     const a=(t*2.82+j*.125)%1,d=a*5.62
     const o=smoke[(side<0?0:8)+j]
     o.visible=true
     o.position.copy(loc(road.at(p.d-1.68-d),x+side*a*.67-d*Math.sin(p.heading),.19+a*.95))
     o.quaternion.copy(smokeRotation);o.scale.setScalar(.6+1.87*a);o.material.opacity=(1-a)*.46*gain
    }
   }
  }
 }
}
