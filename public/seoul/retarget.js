// VRoid's raw VRM0 bind pose faces -Z, arms horizontal and palms down.
// Solve in the game's character frame (+Z forward, +X left). Convert back
// only when writing the local rotations. Never stretch a skinned bone.
import {Vector3, Quaternion, Matrix4} from 'three'

const V=(x,y,z)=>new Vector3(x,y,z), Q=()=>new Quaternion()
const X=V(1,0,0),Y=V(0,1,0),rad=Math.PI/180
const yaw=Q().setFromAxisAngle(Y,Math.PI),identity=Q()
const torso=['hips','spine','chest','neck','head']
const kneeForward=[0,0,1]
function write(bone,q){
 bone.quaternion.set(-q.x,q.y,-q.z,q.w)
}

export function createRetarget(human,model,bones){
 const {rig,bones:src}=human
 const b=bones
 // Measure to the crown of the hair, excluding each costume's ears.
 const height=b.hips.position.y+b.spine.position.y+b.chest.position.y+
  b.upperChest.position.y+b.neck.position.y+b.head.position.y+.229
 const scale=rig.S.height/height
 // A clone of the +Z-facing source can store the same rotation as
 // (−π, 0, −π). Overwriting Y alone turns repeated costumes backwards.
 model.rotation.set(0,Math.PI,0)
 model.scale.setScalar(scale)
 const offset=bone=>bone.position.clone().applyQuaternion(yaw).multiplyScalar(scale)
 const hipRest=offset(b.hips),hip=V(),shoulders=V()
 const spine=offset(b.spine),chest=offset(b.chest),upper=offset(b.upperChest)
 const spineQ=Q(),chestQ=Q(),tmp=V(),rel=Q()
 const basis=new Matrix4(),x=V(),y=V(),z=V()
 function frame(q,dir,normal){
  x.copy(dir).normalize()
  z.crossVectors(x,normal).normalize()
  y.crossVectors(z,x)
  return q.setFromRotationMatrix(basis.makeBasis(x,y,z))
 }

 // Use the actual segment axes, including the slight bend in the T-pose.
 function limb(a,f,end,hinge){
  const u=offset(f),v=offset(end),l=u.length(),r=v.length()
  const restA=frame(Q(),u,hinge).invert(),restF=frame(Q(),v,hinge).invert()
  const dir=V(),bend=V(),axis=V(),up=V(),lo=V(),qa=Q(),qf=Q(),twistQ=Q()
  const lowerAxis=v.clone().normalize()
  return {reach:l+r,solve(parent,origin,target,pole,wrist){
   dir.subVectors(target,origin)
   const dist=Math.min(l+r-.00005,Math.max(Math.abs(l-r)+.00005,dir.length()))
   dir.normalize()
   axis.crossVectors(pole,dir).normalize()
   bend.crossVectors(dir,axis)
   const along=(l*l-r*r+dist*dist)/(2*dist)
   up.copy(dir).multiplyScalar(along).addScaledVector(bend,Math.sqrt(Math.max(0,l*l-along*along)))
   lo.copy(dir).multiplyScalar(dist).sub(up)
   frame(qa,up,axis).multiply(restA)
   frame(qf,lo,axis).multiply(restF)
   if(wrist){
    // Share pronation between forearm and wrist, keeping the elbow fixed.
    rel.copy(qf).invert().multiply(wrist)
    const twist=rel.x*lowerAxis.x+rel.y*lowerAxis.y+rel.z*lowerAxis.z
    twistQ.set(lowerAxis.x*twist,lowerAxis.y*twist,lowerAxis.z*twist,rel.w)
    if(twistQ.lengthSq()>1e-6)qf.multiply(rel.identity().slerp(twistQ.normalize(),.44))
   }
   write(a,rel.copy(parent).invert().multiply(qa))
   write(f,rel.copy(qa).invert().multiply(qf))
   if(wrist)write(end,rel.copy(qf).invert().multiply(wrist))
   return qf
  }}
 }

 function side(name,sd,s){
  const bone=key=>b[name+key],source=key=>src[key+sd]
  const thigh=bone('UpperLeg'),shin=bone('LowerLeg'),foot=bone('Foot'),toe=bone('Toes')
  // The six VRoid skirt panels are already weighted to the thighs and
  // their children, so the hip and knee solution also drives the hem.
  const leg=limb(thigh,shin,foot,X)
  const thighOff=offset(thigh),toeOff=offset(toe)
  const ankleY=hipRest.y+thighOff.y+offset(shin).y+offset(foot).y
  const heel=V(0,-ankleY,-.056*scale)
  const socket=V(),ankle=V(),knee=V(),yawQ=Q(),footQ=Q()
  function plant(pose){
   const f=pose.feet[sd],pitch=f.pitch||0
   yawQ.setFromAxisAngle(Y,(f.yaw||0)*rad)
   footQ.copy(yawQ).multiply(rel.setFromAxisAngle(X,pitch*rad))
   const pivot=pitch<0?heel:toeOff
   ankle.set(f.x,ankleY+(f.lift||0),f.z+rig.BIND['foot'+sd].z)
    .add(tmp.copy(pivot).applyQuaternion(yawQ)).sub(tmp.copy(pivot).applyQuaternion(footQ))
   socket.copy(thighOff).applyQuaternion(src.hips.quaternion)
   // Both ankles keep the stride generator's world contacts. Lower the
   // pelvis, if necessary, before solving either leg.
   const dx=hip.x+socket.x-ankle.x,dz=hip.z+socket.z-ankle.z
   const room=Math.sqrt(Math.max(0,(leg.reach*.994)**2-dx*dx-dz*dz))
   hip.y=Math.min(hip.y,ankle.y+room-socket.y)
   knee.fromArray(pose['knee'+sd]||kneeForward)
  }
  function step(){
   const lower=leg.solve(src.hips.quaternion,socket.add(hip),ankle,knee)
   write(foot,rel.copy(lower).invert().multiply(footQ))
   write(toe,rel.copy(footQ).invert().multiply(yawQ))
  }

  const clav=bone('Shoulder'),arm=bone('UpperArm'),fore=bone('LowerArm'),hand=bone('Hand')
  const shoulderOff=offset(clav),armOff=offset(arm)
  const chain=limb(arm,fore,hand,V(0,-s,0))
  const clavQ=Q(),armQ=Q(),foreQ=Q(),handQ=Q()
  const shoulder=V(),wrist=V(),pole=V()
  const bind=rig.REST['arm'+sd].dir
  const toBind=Q().setFromUnitVectors(V(s,0,0),bind),fromBind=toBind.clone().invert()
  // In the original neutral pose the palm faces the leg, the thumb
  // rests beside the index finger, and the fingertips point down.
  const relaxedHand=frame(Q(),V(.08,-s*.98,s*.15),V(s*.9,0,.44))
  const fingers=[]
  for(const [key,part] of Object.entries({thumb:'Thumb',index:'Index',middle:'Middle',ring:'Ring',pinky:'Little'})){
   for(const [i,segment] of ['Proximal','Intermediate','Distal'].entries()){
    const neutral=key==='thumb'?Q().setFromAxisAngle(Y,s*[.13,.21,.25][i]):null
    fingers.push([bone(part+segment),source(key+(i+1)).quaternion,neutral])
   }
  }
  const gripOff=V(s*.056,-.02,.003).multiplyScalar(scale)
  const frameInv=new Matrix4()
  function reach(rest,blend){
   clavQ.multiplyQuaternions(chestQ,source('clav').quaternion)
   armQ.multiplyQuaternions(clavQ,source('arm').quaternion)
   foreQ.multiplyQuaternions(armQ,source('fore').quaternion)
   handQ.multiplyQuaternions(foreQ,source('hand').quaternion).multiply(toBind)
   shoulder.copy(shoulderOff).applyQuaternion(chestQ).add(shoulders)
   const grip=human.grips?.[sd]
   if(grip){
    rest=0
    grip.updateWorldMatrix(true,false)
    frameInv.copy(human.root.matrixWorld).invert()
    wrist.setFromMatrixPosition(grip.matrixWorld).applyMatrix4(frameInv)
     .sub(tmp.copy(gripOff).applyQuaternion(handQ))
    // The avatar has shorter arms. Bring the clavicle forward when an
    // off-hand contact would otherwise fall beyond the fingertips.
    const shoulderDir=tmp.copy(armOff).applyQuaternion(clavQ)
    const goal=pole.subVectors(wrist,shoulder)
    const gap=goal.distanceTo(shoulderDir)-chain.reach*.985
    if(gap>0){
     const d=goal.length(),r=armOff.length()
     const alpha=Math.acos(Math.min(1,(d*d+r*r-(chain.reach*.985)**2)/(2*d*r)))
     const rotate=Math.min(.95,goal.angleTo(shoulderDir)-alpha)
     rel.setFromUnitVectors(shoulderDir.normalize(),goal.normalize())
     clavQ.premultiply(armQ.identity().rotateTowards(rel,rotate))
    }
    shoulder.add(tmp.copy(armOff).applyQuaternion(clavQ))
    pole.set(s*.73,-.87,-.65)
   }else{
    shoulder.add(tmp.copy(armOff).applyQuaternion(clavQ))
    pole.copy(bind).applyQuaternion(armQ)
    wrist.copy(shoulder).addScaledVector(pole,chain.reach*.51)
     .addScaledVector(tmp.copy(bind).applyQuaternion(foreQ),chain.reach*.49)
    // The skirt flares below the hips. Widen a low swing and retain the
    // bend in the elbow, then release the constraint as the hand rises.
    const height=Math.max(0,wrist.y-hip.y)
    const gap=.244*scale-.32*height-.31*Math.abs(wrist.z-hip.z)
    const shift=Math.max(0,gap-s*(wrist.x-hip.x))
    wrist.x+=s*shift
    wrist.y+=.29*shift
    pole.x+=s*(.115+shift/chain.reach)
    if(rest>0){
     const wx=hip.x+(s*.201+.005)*scale,wz=hip.z+(.102+.01*s)*scale
     const drop=Math.sqrt(Math.max(0,(chain.reach*.992)**2-(wx-shoulder.x)**2-(wz-shoulder.z)**2))
     wrist.lerp(tmp.set(wx,shoulder.y-drop,wz),rest)
     pole.lerp(tmp.set(s*.21,-.1,-1),rest)
     handQ.slerp(relaxedHand,rest)
    }
   }
   write(clav,rel.copy(chestQ).invert().multiply(clavQ))
   chain.solve(clavQ,shoulder,wrist,pole,handQ)
   for(const [finger,q,neutral] of fingers){
    rel.copy(fromBind).multiply(q).multiply(toBind)
    if(rest>0)rel.slerp(neutral||identity,neutral?rest:.43*rest)
    // Stride changes the free hand from relaxed to a fist in one
    // sample. Ease that change but keep equipped grips in contact.
    if(grip||blend===1)write(finger,rel)
    else finger.quaternion.slerp(rel.set(-rel.x,rel.y,-rel.z,rel.w),blend)
   }
  }
  return {plant,step,reach}
 }
 const left=side('left','L',1),right=side('right','R',-1)
 let rest
 return function retarget(dt=0,p={}){
  const idle=Math.max(0,1-Math.abs(p.speed||0)/1.5)
  const blend=rest===undefined?1:1-Math.exp(-19*dt)
  rest=rest===undefined?idle:rest+(idle-rest)*blend
  hip.copy(src.hips.position).sub(rig.BIND.hips).add(hipRest)
  // The source solver lowers its pelvis to fit its own shorter legs.
  // Start at the authored gait height and fit the avatar's legs once.
  hip.y=hipRest.y+human.params.hy
  left.plant(human.params)
  right.plant(human.params)
  b.hips.position.copy(hip).applyQuaternion(yaw).divideScalar(scale)
  for(const key of torso)write(b[key],src[key].quaternion)
  spineQ.multiplyQuaternions(src.hips.quaternion,src.spine.quaternion)
  chestQ.multiplyQuaternions(spineQ,src.chest.quaternion)
  shoulders.copy(hip).add(tmp.copy(spine).applyQuaternion(src.hips.quaternion))
   .add(tmp.copy(chest).applyQuaternion(spineQ)).add(tmp.copy(upper).applyQuaternion(chestQ))
  left.step()
  right.step()
  left.reach(rest,blend)
  right.reach(rest,blend)
 }
}
