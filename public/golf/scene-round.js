// 코스와 공 위치를 바꿔 가며 한 홀을 끝까지 플레이하는 화면.
import * as THREE from 'three';
import { makeGolfer } from './golfer.js';
import { CLUBS as BAG } from './clubs.js';
import { makeGolfBag, makeGolfCart, makeHoleSign, makeTeePeg, TEE_PEG_H } from './tee-props.js';
import { makeGolfBall } from './course-props.js';
import { makeCaddie } from './caddie.js';
// 코스 품질: 기본은 PC 에서 high(지형 결·그림자·나무 밀도 최대, 환경 조명), 느린 기기는 medium. ?q=low|medium|high 로 고정할 수 있습니다.
const QS=new URLSearchParams(location.search);
const LEVEL=['high','medium','low'].includes(QS.get('q'))?QS.get('q'):((navigator.hardwareConcurrency||4)>=8&&(navigator.deviceMemory===undefined||navigator.deviceMemory>=8)&&!/Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)?'high':'medium');
// 개발용: ?cam=x,y,z,lx,ly,lz[,fov] 로 카메라 위치와 보는 점을 고정합니다(스크린샷 비교용). 없으면 아무것도 바뀌지 않습니다.
const PIN_CAM=QS.has('cam')?QS.get('cam').split(',').map(Number):null;
const PIN_OK=!!PIN_CAM&&PIN_CAM.length>=6&&PIN_CAM.every(Number.isFinite);
export const CLUBS = Object.fromEntries(BAG.map(c => [c.id.toLowerCase(), {...c, len:c.lengthM}]));
const RD=Math.PI/180;
const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
export function createScene(canvas, firstHole, firstCourse, difficulty='normal') {
  const renderer=new THREE.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});
  renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.3));
  renderer.toneMapping=THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  const scene=new THREE.Scene(), camera=new THREE.PerspectiveCamera(42,1,.05,6500);
  let hole,course,courseView,tee,ballAt=V(),target=V(0,0,1),aim=0,trail=null,markGroup=new THREE.Group();
  scene.add(markGroup);
  // 공: 딤플 법선·클리어코트(course-props.js). 반지름은 예전 그대로(.043, 화면에서 잘 보이게 키운 값)
  const sphere=makeGolfBall(.043);scene.add(sphere);
  const line=new THREE.Line(new THREE.BufferGeometry(),new THREE.LineDashedMaterial({color:0xffffff,dashSize:1,gapSize:.8,transparent:true,opacity:.8}));scene.add(line);
  let golfer=null,color='#ff5a5f',club='7i',shaft=V(.06,-.78,.62).normalize(),face=V(1,0,0),align=new THREE.Quaternion();
  const focus=V(),cam=V(),look=V();let previous=performance.now(),lastMode='';
  function resize(){const w=innerWidth,h=innerHeight;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix()}
  addEventListener('resize',resize);resize();
  // 티 옆 소품: 골프백은 공을 따라다니고(캐디백), 카트와 홀 안내판은 티에 둡니다
  const bag=makeGolfBag(color),cart=makeGolfCart(),peg=makeTeePeg();let sign=null;
  scene.add(bag,cart,peg);
  // 캐디(공통 사람 키트): 골프백 옆에 서서 골퍼를 봅니다. 그림만 있는 사람(판정과 무관)
  const caddie=makeCaddie({tier:LEVEL==='high'?'hero':'mid'});scene.add(caddie.root);
  const put=(o,x,z,ry)=>{o.position.set(x,hole.height(x,z),z);o.rotation.y=ry};
  // 공에서 홀 쪽 단위 벡터 t 와 그 왼쪽(골퍼가 서는 쪽) 단위 벡터 l
  function axes(x,z){const p=hole.aimFrom(x,z),dx=p.x-x,dz=p.z-z,L=Math.hypot(dx,dz)||1,tx=dx/L,tz=dz/L;return{tx,tz,lx:tz,lz:-tx}}
  function dressTee(){
    const a=axes(tee.x,tee.z);
    // 물·벙커·OB 를 피해 자리를 고릅니다(없으면 숨김)
    const spot=(o,cands,ry)=>{o.visible=false;for(const [u,v] of cands){const x=tee.x+a.lx*u+a.tx*v,z=tee.z+a.lz*u+a.tz*v,sf=hole.surface(x,z);if(sf==='water'||sf==='ob'||sf==='bunker'||sf==='green')continue;put(o,x,z,ry);o.visible=true;return}};
    spot(cart,[[8.2,-1.5],[9.5,-6],[7,-10],[-8.5,-4]],Math.atan2(a.tx,a.tz)+.3);
    if(sign){scene.remove(sign);sign.userData.dispose()}
    sign=makeHoleSign({no:(course.holes?course.holes.indexOf(hole):0)+1,par:hole.par,meters:hole.distToPin(tee.x,tee.z),name:course.name||''});
    scene.add(sign);spot(sign,[[5.6,3.4],[6.5,0],[5,-4]],Math.atan2(-a.lx-a.tx*.35,-a.lz-a.tz*.35));
  }
  function setHole(h,c,d='normal'){
    if(courseView)courseView.dispose();
    hole=h;course=c;courseView=h.build(scene,{level:LEVEL,renderer});
    renderer.toneMappingExposure=courseView.exposure;tee=courseView.setTee(d);dressTee();setBall(tee.x,tee.z);
    setTrail(null);setMarkers([]);courseView.update(0,camera);
  }
  function setBall(x,z){
    const onTee=hole.surface(x,z)==='tee';
    ballAt.set(x,hole.height(x,z)+.0214+(onTee?TEE_PEG_H-.006:0),z);sphere.position.copy(ballAt);
    peg.visible=onTee;if(onTee)peg.position.set(x,hole.height(x,z),z);
    // 골프백: 골퍼 등 뒤쪽에 세웁니다. 그린·벙커·물 위면 반대편, 그래도 안 되면 숨김
    const a=axes(x,z);bag.visible=false;caddie.root.visible=false;
    const okAt=(px,pz)=>{const sf=hole.surface(px,pz);return!(sf==='green'||sf==='bunker'||sf==='water'||sf==='ob')};
    for(const [u,v] of [[3.4,2.3],[3.4,-2.2],[4.8,.4],[-3.6,-2]]){
      const bx=x+a.lx*u+a.tx*v,bz=z+a.lz*u+a.tz*v;
      if(!okAt(bx,bz))continue;
      put(bag,bx,bz,Math.atan2(-a.lx*Math.sign(u),-a.lz*Math.sign(u)));bag.visible=true;
      // 캐디는 백 바깥쪽 옆에 서서 골퍼(공 옆 약 1m)를 봅니다
      const gx=x+a.lx*Math.sign(u),gz=z+a.lz*Math.sign(u),look=V(gx,hole.height(x,z)+1.45,gz);
      for(const [du,dv] of [[.8,-.8],[.8,.75],[1.3,0]]){
        const cu=u+du*Math.sign(u),cx=x+a.lx*cu+a.tx*(v+dv),cz=z+a.lz*cu+a.tz*(v+dv);
        if(!okAt(cx,cz))continue;
        caddie.place(cx,hole.height(cx,cz),cz,gx,gz,look);caddie.root.visible=true;break;
      }
      break;
    }
    setAim(aim);
  }
  function setGolfer(c,id){
    if(golfer)golfer.dispose();color=c||color;club=id||club;bag.userData.setColor(color);
    golfer=makeGolfer({color});golfer.setClub(club.toUpperCase());scene.add(golfer.root);placeGolfer();
  }
  function placeGolfer(){if(golfer)golfer.placeAtBall(ballAt,target,hole.height(ballAt.x,ballAt.z));}
  function setAim(deg=0,dist){
    aim=deg;const p=hole.aimFrom(ballAt.x,ballAt.z),dx=p.x-ballAt.x,dz=p.z-ballAt.z;
    const theta=Math.atan2(dx,dz)-deg*RD;target.set(Math.sin(theta),0,Math.cos(theta));
    const len=Math.min(dist||Math.hypot(dx,dz),100),pts=[];
    for(let i=0;i<=50;i++){const x=ballAt.x+target.x*len*i/50,z=ballAt.z+target.z*len*i/50;pts.push(x,hole.height(x,z)+.12,z)}
    line.geometry.dispose();line.geometry=new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute(pts,3));line.computeLineDistances();placeGolfer();
  }
  function setTrail(pts,c){if(trail){scene.remove(trail);trail.geometry.dispose();trail.material.dispose();trail=null}if(!pts)return;
    trail=new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts.filter((_,i)=>i%3===0).map(p=>V(...p))),new THREE.LineBasicMaterial({color:c||'#fff'}));scene.add(trail)}
  function setMarkers(items){markGroup.clear();for(const m of items){const mesh=new THREE.Mesh(new THREE.CylinderGeometry(.3,.3,.04,16),new THREE.MeshBasicMaterial({color:m.color}));mesh.position.set(m.x,hole.height(m.x,m.z)+.04,m.z);markGroup.add(mesh)}}
  function address(s){const basis=V(s[2],s[1],s[0]).normalize();align.setFromUnitVectors(basis,golfer.addressFor(club.toUpperCase()).shaft);golfer.resetSwing();}
  function pose(s,f){shaft.set(s[2],s[1],s[0]).normalize().applyQuaternion(align);face.set(f[2],f[1],f[0]).normalize().applyQuaternion(align);golfer.poseFromClub(shaft,undefined,{local:true,face})}
  function resetSwing(){if(golfer)golfer.pose('address')}
  function frame(now,v){const dt=Math.min(.05,(now-previous)/1000);previous=now;
    if(golfer){if(v.waggle)golfer.pose('waggle');golfer.update(dt)}
    caddie.update(dt);
    if(v.ball)sphere.position.set(...v.ball);else sphere.position.copy(ballAt);
    line.visible=v.mode==='aim';if(courseView)courseView.update(dt,camera);
    const b=sphere.position,at=ballAt,behind=V(-target.x,0,-target.z),side=V(-target.z,0,target.x);
    let dest,poi;
    if(v.mode==='flight'||v.mode==='land'){const d=Math.max(10,Math.min(36,b.distanceTo(at)*.28));dest=b.clone().addScaledVector(behind,d).add(V(0,Math.max(5,d*.4),0));poi=b.clone();}
    // Face the golfer from the ball side, at a slight down-the-line angle.
    // The previous opposite side looked into the golfer's back and hid the
    // hands, club and address posture throughout the swing.
    else if(v.mode==='swing'){dest=at.clone().addScaledVector(side,3.8).addScaledVector(behind,1.2).add(V(0,1.75,0));poi=at.clone().addScaledVector(side,-.2).add(V(0,.9,0));}
    else if(v.mode==='green'){dest=V(hole.pin.x+15,hole.pinHeight()+20,hole.pin.z-25);poi=V(hole.pin.x,hole.pinHeight(),hole.pin.z)}
    else {dest=at.clone().addScaledVector(behind,7.95).addScaledVector(side,-1.28).add(V(0,2.55,0));poi=at.clone().addScaledVector(target,Math.min(15,hole.distToPin(at.x,at.z))).add(V(0,.48,0));}
    dest.y=Math.max(dest.y,hole.height(dest.x,dest.z)+1.2);
    // Aim looks far down the fairway; carrying that target into the close-up
    // puts the golfer outside the frame on slower phones. Cut to the address
    // view when starting the swing, then continue smoothing within each view.
    if(v.cut||!cam.lengthSq()||(v.mode==='swing'&&lastMode!=='swing')){cam.copy(dest);look.copy(poi)}else{cam.lerp(dest,1-Math.exp(-dt*4));look.lerp(poi,1-Math.exp(-dt*4))}
    lastMode=v.mode;
    camera.position.copy(cam);camera.lookAt(look);
    if(PIN_OK){camera.position.set(PIN_CAM[0],PIN_CAM[1],PIN_CAM[2]);camera.lookAt(PIN_CAM[3],PIN_CAM[4],PIN_CAM[5]);if(PIN_CAM[6]>0)camera.fov=PIN_CAM[6];}
    camera.updateProjectionMatrix();if(compiled)renderer.render(scene,camera);
  }
  function project(x,y,z){const p=V(x,y,z).project(camera);return{x:(p.x*.5+.5)*innerWidth,y:(-p.y*.5+.5)*innerHeight,on:p.z<1}}
  setHole(firstHole,firstCourse,difficulty);setGolfer(color,club);
  // 처음 셰이더(코스·골퍼·캐디)는 비동기로 컴파일하고 끝난 뒤부터 그립니다. 첫 그림에서 메인 스레드가 몇 초씩 멈춰 방 코드 연결이 늦어지지 않게
  let compiled=false;
  renderer.compileAsync(scene,camera).catch(()=>{}).finally(()=>{compiled=true});
  return {frame,setHole,setBall,setGolfer,address,pose,resetSwing,setAim,setTrail,setMarkers,project,getPhi:()=>golfer?.swingU ?? 0};
}
