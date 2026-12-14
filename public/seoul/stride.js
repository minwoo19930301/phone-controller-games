// Motion is measured in the displayed player's frame (+X left, +Z forward).
// Clock the legs from distance, so uneven snapshot delivery won't make a foot
// glide across the pavement. The base rig supplies the two-link IK and toe roll.
import {SPEED} from './arena.mjs'

const {sin,cos,PI,abs,hypot,exp}=Math
const clamp=x=>Math.min(1,Math.max(0,x))
const mix=(a,b,t)=>a+(b-a)*t
function smooth(a,b,x){
 const t=clamp((x-a)/(b-a))
 return t*t*(3-2*t)
}
const sides=[['L',1],['R',-1]]

export function createStride(human){
 let jab=0
 let prev,phase=.25,speed=0,dx=0,dz=1,travel=0,turn=0,load=0,drive=0
 const options={instant:true,samplePose}

 function samplePose(P,rig,t){
  const k=rig.S.legS,w=rig.S.k
  const jog=smooth(SPEED.walk,3.65,speed),run=smooth(3.65,SPEED.run,speed)
  const moving=smooth(.035,.83,speed)
  const sideways=abs(dx),back=Math.max(0,-dz),front=Math.max(0,dz)
  const pivot=Math.abs(turn)*(1-moving)
  const contact=mix(.605,.36,jog)-.156*run
  // Shorter plant for lateral shuffles keeps the ankles from crossing.
  const duty=Math.min(contact, k*(.82-.06*jog-(.62-.06*jog)*sideways-.154*back)/Math.max(.01,travel))
  // Keep mid-stance on the same beat while the contact window shrinks.
  const stepPhase=(phase+.75+.5*duty)%1
  const beat=stepPhase*2*PI
  const reach=travel*duty/2
  // Carrying gear widens the standing stance, not the running lanes.
  // During a stride the knees track straight ahead beneath the hips.
  const width=w*mix(.113+.026*load,.072-.01*jog+(.18-.076*sideways)*sideways,moving)
  const weight=cos(beat-PI*duty)
  const lead=cos(beat+(.5-duty)*PI)
  const swing=moving*lead*(dz+.42*sideways)
  const breath=sin(t*2.16+.3*sin(t*.47))
  const still=(1-moving)*(1-pivot)
  P.feet={}
  P.arms={}
  P.gaitPh=phase
  P.runLean=drive
  P.hip=dx*dz*35*moving-(7+4*jog+2*run-4*drive)*swing-9*turn-5*load
  P.sh=-P.hip+(6+6*jog+2*run)*swing*(1-.77*load)+5*load
  P.hx=w*(weight*(.029-.016*jog)*moving+.013*still*sin(t*1.39))
  P.hz=w*(-.006-.022*load+.014*moving*dz-.038*drive)
  // Pass over a long support leg when walking. On a run, compress on
  // landing, then drive the hips up between contacts.
  P.hy=k*(-.014-.012*load-.018*moving-.017*jog+.006*run-.039*drive
   +(.025-.052*jog-.007*run)*(2*weight*weight-1)*moving+.003*breath*still)
  P.pside=(2.4+1.4*jog)*weight*moving
  // The chase lens sees the hood and shoulders, not the chest angle
  // alone. Hinge from the hips and lower into the stride as speed builds.
  // Keep the eyes ahead of the torso instead of looking at the ground.
  P.ptilt=3+(2+front)*jog+16*drive
  P.tilt=2+2*load+(1.5+4*jog*front+(28.5-1.5*load)*drive)*moving
  P.side=-(3+6*jog)*dx*moving-1.9*weight*moving+1.1*still*sin(t*1.39+.5)
  P.breath=breath*(.56+.64*jog)
  P.headPitch=8*drive
  P.lookDir=[.08*dx*moving+.019*still*sin(t*.88),-.008+.012*breath,1]

  for(const [sd,s] of sides){
   const q=(stepPhase+(s<0?.5:0))%1
   const u=clamp((q-duty)/(1-duty))
   const arc=sin(u*PI)
   // In stance the foot travels at precisely -root velocity. During recovery
   // extend that tangent briefly at each end, then pass the support foot.
   const recovery=u-.146*jog*arc*dz
   const along=reach-travel*Math.min(q,duty)+2*reach*smooth(0,1,recovery)
    -Math.min(.43-.15*sideways,travel*(1-duty))*u*(1-u)*(1-2*u)
    -k*(.027*moving+.053*jog)*dz
   const stride=moving*(1-.60*sideways)
   const heel=mix(14,4,jog)*stride, toe=(30+10*jog+6*run)*stride
   const landing=mix(-heel,toe*.61,back)
   const push=mix(toe,-heel,back)
   const pitch=q<duty
    ?landing*(1-smooth(0,.21,q/duty))+push*smooth(.62,1,q/duty)
    :mix(push,landing,smooth(.16,.92,u))+(12+16*jog)*dz*moving*smooth(0,.24,u)*(1-smooth(.24,.66,u))
   const lift=k*(arc**1.48*moving*(.079+(.109+.102*run)*jog*(1-.58*back))*(1+.46*jog*cos(u*PI))+.06*pivot*arc)
   const lane=s*(width+w*.007*arc*moving)
   P.feet[sd]={
    x:lane+dx*along,
    z:dz*along+s*(.047*still+.081*load*(1-.87*moving)+(.04*sideways-.087*dx*dz)*moving)+.058*s*turn*lead,
    lift,pitch,yaw:s*(9-7.5*moving)+dx*moving*14-turn*13*lead
   }
   P['knee'+sd]=[s*mix(.12+.14*load,.021-.019*jog,moving)+dx*.24*moving,.06,1]

   // Counter-swing with a bending elbow and a small delay at the wrist.
   const pump=-s*swing,up=moving*(.12+.46*jog+.19*run)
   // The arm targets are chest-relative. Rotate both swings partly back
   // to world vertical so the trailing elbow stays below the shoulder.
   const leadArm=drive*Math.max(0,pump)
   const upper=-.135-.165*up+(.35+.25*jog+.12*run)*pump+.25*drive+.13*leadArm
   const fore=upper+.39+1.5*up+.13*pump+.072*s*moving*sin(beat)
   // The grip layer takes the free arm via IK only for two-handed props.
   const carry=load*(s<0?1:.12)
   const x=s*(.105-.14*Math.max(0,pump)+.05*sideways*moving)
   const y=-.5*cos(upper)-.47*cos(fore)
   const z=.5*sin(upper)+.47*sin(fore)
   P['clav'+sd]=[pump*4,-6+up*4+breath*.62]
   P.arms[sd]={
    wrist:[mix(x,-s*.09,carry),mix(y,-.54,carry),mix(z,s>0?.78:.59,carry)],
    fingers:[s*.04,mix(-cos(fore),0,carry),mix(sin(fore),1,carry)],
    dorsal:[s,0,.41],pole:[s*(.37+.24*carry+.29*leadArm),-.38,-1]
   }
  }
  if(jog>.3)P.hands={L:'fist',R:'fist'}
  if(jab){
   // Layer the cartoon punch over the stride, preserving both foot plants.
   const sd=jab>0?'R':'L',arm=P.arms[sd],f=abs(jab)
   P.sh+=jab*18
   P.tilt+=3.5*f
   arm.wrist=[mix(arm.wrist[0],jab>0?.08:-.08,f),mix(arm.wrist[1],-.04,f),mix(arm.wrist[2],.98,f)]
   arm.fingers=[0,0,1]
   P.hands??={}
   P.hands[sd]='fist'
  }
  if(load>.45)P.hands.R='grip'
  return P
 }

 return function stride(p,dt,{cut=false,facing=p.a}={}){
  const x=p.x,z=p.z,a=facing,gear=p.gear?1:0
  jab=gear?0:p.punch||0
  dt=Math.max(0,dt)
  // A busy phone can render only every third packet. The UI caps dt at
  // 100 ms, so use the server span to distinguish a sprint from a cut.
  const span=prev&&dt>=.1?Math.max(dt,Math.min(.22,p.stamp-prev.stamp||0)):dt
  const reset=!prev||cut||dt>.25||p.car||p.alive===false||hypot(x-prev.x,z-prev.z)>Math.max(.75,12*span)
  if(reset){
   phase=.25; speed=travel=turn=dx=drive=0;dz=1;load=gear
  }else if(dt>0){
   const mx=x-prev.x,mz=z-prev.z,dist=hypot(mx,mz)
   const yaw=Math.atan2(sin(a-prev.a),cos(a-prev.a))
   const follow=1-exp(-dt*16)
   load=mix(load,gear,follow)
   turn=mix(turn,Math.max(-1,Math.min(1,yaw/dt/3.4)),follow)
   if(dist>.0001){
    const blend=speed<.09?1:1-exp(-dt*21)
    dx=mix(dx,(-mx*cos(a)-mz*sin(a))/dist,blend)
    dz=mix(dz,(mx*sin(a)-mz*cos(a))/dist,blend)
   }
   // Use the reported speed to filter packet cadence without ignoring stops
   // at walls. Keep a single phase through all gait changes.
   const target=Math.max(0,Math.min(SPEED.run,p.speed??dist/dt,dist/dt*2.4))
   speed+=Math.max(-dt*34,Math.min(dt*28,(target-speed)*follow))
   // Ease the lean as the runner accelerates or turns into a shuffle.
   const forward=smooth(SPEED.walk,2*SPEED.jog-SPEED.walk,speed)*Math.max(0,dz)
   drive=mix(drive,forward,1-exp(-dt*10))
   const cadence=(.66+.37*Math.min(SPEED.walk,speed)+.102*Math.max(0,speed-SPEED.walk)
    +.25*abs(dx)+.13*Math.max(0,-dz))/Math.sqrt(human.rig.S.legS)
   travel=speed/cadence
   // Avoid skipping a step on a late snapshot or an abrupt camera swipe.
   const advance=Math.min(.48,1.9*span*cadence,dist/Math.max(.44,travel))
   const pivot=Math.min(dt*1.9,abs(yaw)*.34)*(1-smooth(.08,.85,speed))
   phase=(phase+advance+pivot)%1
  }
  prev=p.car||p.alive===false?null:{x,z,a,stamp:p.stamp}
  const motion=speed>2.72?'run':speed>.11||abs(turn)>.1?'walk':'idle'
  if(human.motion!==motion||reset)human.pose(motion,human.time,options)
  human.update(Math.min(dt,.1))
 }
}
