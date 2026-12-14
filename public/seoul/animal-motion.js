import * as T from 'three'
import {clone} from 'three/addons/utils/SkeletonUtils.js'
import {costume,prismBubble} from './animal-costumes.js'
import {scrapBodies} from './traffic.js'
import {SKILLS} from './powers.mjs'

const {sin,cos,PI}=Math,up=new T.Vector3(0,1,0)
let parked
export const skillOf=p=>p?.skillLeft>0?SKILLS[p.avatar]?.id:null
export const hasForm=p=>p?.disguise||p?.mods?.chicken||skillOf(p)==='turtle'
export const heightOf=p=>p.car?1.95:((hasForm(p)?p.disguise==='tree'?4.4:p.disguise==='car'?1.67:1.32:skillOf(p)==='penguin'?.8:1.91)+(p.neck||0))*(p.size||1)

// The source VRM meshes share textures and geometry. Each runner needs its
// own bone palette, blink weights, pose solver and walk cycle.
export function echoCast(source){
 const model=clone(source.model),bones={},faces=[],palettes=new Map()
 // SkeletonUtils clones the same palette once for each material primitive.
 // Merge identical palettes within this echo, never across different poses.
 model.traverse(obj=>{
  if(obj.isSkinnedMesh){
   const key=obj.skeleton.boneInverses
   if(palettes.has(key))obj.skeleton=palettes.get(key)
   else palettes.set(key,obj.skeleton)
  }
  if(obj.userData.humanoid)bones[obj.userData.humanoid]=obj
  if(obj.morphTargetInfluences)faces.push(obj.morphTargetInfluences)
 })
 const extension=bones.neck.children.find(m=>m.userData.restHead!==undefined)
 if(extension){
  bones.head.position.y=extension.userData.restHead
  bones.neck.remove(extension)
 }
 const tail=bones.hips.children.find(o=>o.isMesh&&o.name==='hips')
 return {...source,model,bones,faces,tail,detach:null}
}

function motion(p){
 if(p.carry)return 'lift'
 if(p.rope)return 'swing'
 if(p.air==='glide')return 'fly'
 if(p.jumping||p.air)return 'leap'
 if(skillOf(p)==='penguin')return 'slide'
 return ''
}
function actionPose(kind,current){
 return (P,rig,t)=>{
  const lift=kind==='lift',slide=kind==='slide',swing=kind==='swing'
  P.arms={};P.feet={};P.hands={}
  P.hy=lift?-.045:slide?-.015:-.125
  P.hz=slide?0:-.016;P.ptilt=1;P.tilt=swing?-16:lift?-6:2
  P.lookDir=slide?[0,.97,.57]:[0,.04,1]
  const w=sin(t*11),stride=lift?Math.min(1,(current().speed||0)/3):0
  for(const [sd,s] of [['L',1],['R',-1]]){
   const raised=slide?.045:lift?.15*stride*Math.max(0,s*w):.235+.123*s*sin(t*6)
   P.feet[sd]={x:s*(slide?.116:.135),z:slide?.05:lift?.32*s*w*stride:-.146+.17*s*cos(t*6),
    lift:raised,pitch:lift?5:26,yaw:s*5}
   P['knee'+sd]=[s*.15,0,1]
   const reach=lift?[s*.24,.962,.102]:swing?[-s*.18,.938,.22]:slide?[s*.414,-.14,-.087]:[s*.51,.078*s*w,.11]
   P.arms[sd]={wrist:reach,fingers:[.05,lift||swing?.54:-.2,1],dorsal:[s,0,.17],pole:[s*.64,.02,-1]}
   P.hands[sd]=swing?'grip':null
  }
  return P
 }
}

export function animalMotion(body,human,cast){
 let last='',current
 const parts=new Map(),direction=new T.Vector3(),otherHand=new T.Vector3()
 function part(name,tag=name){
  if(!parts.has(tag)){
   const m=name==='car'?(parked??=scrapBodies()[0]).clone():name==='bubble'?prismBubble():costume(name)
   body.add(m);parts.set(tag,m)
  }
  const m=parts.get(tag)
  m.visible=true
  return m
 }
 let head,rest=0,collar
 function release(){
  if(head){head.position.y=rest;head=null}
  if(collar)collar.removeFromParent()
 }
 function begin(p,t,facing,cut){
  release()
  for(const m of parts.values())m.visible=false
  current=p
  const kind=motion(p),slide=kind==='slide'
  body.scale.setScalar(p.car?1:p.size||1)
  human.root.position.set(0,0,0)
  if(slide)human.root.position.set(-sin(facing)*.86,.302,cos(facing)*.86)
  human.root.rotation.set(slide?1.505:kind==='fly'?.49:0,PI-facing,slide?.04*sin(t*9):0,'YXZ')
  if(kind&&(kind!==last||cut))human.pose('idle',human.time,{instant:true,samplePose:actionPose(kind,()=>current)})
  const reset=last!==kind
  last=kind
  return {action:!!kind,reset}
 }
 function dress(p,t,packet,facing){
  const skill=skillOf(p),mods=p.mods||{}
  const face=PI-facing
  const form=p.disguise==='box'?'parcel':p.disguise||((mods.chicken>0)?'chicken':skill==='turtle'?'carapace':null)
  if(form&&!p.car){
   human.root.visible=false
   const obj=part(form)
   obj.rotation.set(0,form==='carapace'?t*14:form==='chicken'?face:form==='car'?PI:0,0)
   if(form==='chicken')obj.position.y=.03+.087*Math.abs(sin(t*(p.speed>0?13:3)))
   if(form==='carapace')obj.rotation.z=.048*sin(10*t)
  }
  if(p.car||p.disguise)return
  if(!form&&p.neck>0&&cast[p.avatar]){
   const {bones,model}=cast[p.avatar]
   head=bones.head;rest=head.position.y
   head.position.y+=p.neck/model.scale.y
   collar??=costume('neck')
   collar.userData.restHead=rest
   if(collar.parent!==bones.neck)bones.neck.add(collar)
   collar.position.set(0,0,0)
   collar.scale.set(1,head.position.y,1);collar.visible=true
  }
  if(p.rope&&!form){
   const v=part('vine')
   const leftHand=cast[p.avatar]?.bones.leftHand||human.bones.handL
   const rightHand=cast[p.avatar]?.bones.rightHand||human.bones.handR
   leftHand.getWorldPosition(v.position)
   rightHand.getWorldPosition(otherHand)
   body.worldToLocal(v.position.lerp(otherHand,.5))
   body.worldToLocal(direction.set(p.rope.x,p.rope.y,p.rope.z)).sub(v.position)
   v.scale.y=direction.length();v.quaternion.setFromUnitVectors(up,direction.normalize())
  }
  if(!form&&(p.air==='glide'||skill==='flamingo')){
   const open=p.air==='glide'
   for(const side of [-1,1]){
    const wing=part('wing','wing'+side)
    wing.position.set(-sin(facing)*.23-cos(facing)*side*.135,open?1.015:1.25,cos(facing)*.23-sin(facing)*side*.135)
    wing.rotation.set(open?.04:-.08,face+(open?0:side*.54),side*(open?-.096+.192*sin(t*6):-.92+.045*sin(t*4)),'YXZ')
    wing.scale.set(side*(open?1.12:.73),open?1:.69,1)
   }
  }
  if(mods.balloon>0||p.air==='balloon'){
   const balloon=part('balloon')
   balloon.position.set(0,2.17,0);balloon.rotation.z=.098*sin(t*3)
  }
  if(mods.bubble>0||mods.reflect>0||p.air==='bubble'){
   const shell=part('bubble')
   shell.position.y=.99;shell.scale.setScalar(1.16+.04*cos(t*5))
  }
  if(mods.magnet>0){
   const m=part('magnet');m.position.set(-sin(facing)*.34,1.07,.34*cos(facing));m.rotation.y=face
  }
  if(mods.bees>0)for(let j=0;j<9;j++){
   const bee=part('bee','bee'+j),a=t*(3.9+j%3)+2.39*j
   bee.position.set(.64*sin(a),1.48+.42*cos(2.4*a),.66*cos(a));bee.rotation.set(.33*sin(a),a+PI*.5,.48*cos(a))
  }
  if(packet.event?.id==='bounty'&&packet.event.target===p.slot){
   const crown=part('crown')
   crown.position.y=heightOf(p)/(p.size||1)+.15+sin(t*3)*.045;crown.rotation.y=t*1.6
  }
 }
 return {begin,dress,release}
}


// First-person hands use their own camera. Keep the swarm in the actual
// eye's frustum, including a zoomed view, and never in the next player's feed.
export function lensSwarm(scene){
 const flies=new T.Group()
 flies.name='First-person swarm'
 scene.add(flies)
 return (camera,active,t)=>{
  flies.visible=!!active
  if(!active)return
  if(!flies.children.length)for(let j=0;j<7;j++){
   const bee=costume('bee');bee.castShadow=bee.receiveShadow=false;flies.add(bee)
  }
  flies.position.copy(camera.position);flies.quaternion.copy(camera.quaternion)
  const size=Math.tan(camera.fov*PI/360)
  flies.children.forEach((bee,j)=>{
   const a=t*(2.12+j*.135)+2.4*j
   const d=.57+.14*sin(a*.77)
   bee.position.set(cos(a)*(.57+.16*sin(a*.78))*camera.aspect*d*size,sin(a*1.92)*.71*d*size,-d)
   bee.rotation.set(.27*sin(5*a),a,cos(t*5+j)*.81)
   bee.scale.setScalar(d*size*(.54+.17*sin(j*4+t)))
  })
 }
}
