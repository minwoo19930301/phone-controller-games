import {shortName} from './names.mjs'
import {Vector3} from 'three'
import {colors,$} from './shell.js'
import {hoodNames} from './hoods.js'

export const opening={x:19.65,z:87.6,a:Math.PI}
const pose=(slot,avatar)=>({...opening,slot,avatar,face:opening.a,speed:0,alive:true})

// The phone shows a single private choice. Only confirmed seats reach the
// display. They use the same meshes and idle animations as the match.
export function lobbyStage(){
 const rail=$('lineup'),point=new Vector3()
 const scene={players:[],cars:[],time:0,round:-1}
 let signature=''
 function preview(slot,avatar){
  if(rail)return
  scene.players=slot&&avatar!=null?[pose(slot,avatar)]:[]
 }
 function lineup(list){
  if(!rail)return
  const key=list.map(p=>p.slot+':'+p.avatar).join(',')
  if(key===signature)return
  signature=key
  $('lobby').classList.toggle('assembled',!!list.length)
  rail.replaceChildren()
  const n=list.length,front=n>5?Math.floor(n/2):n
  scene.players=list.map(({slot,avatar},index)=>{
   const player=pose(slot,avatar),back=index>=front
   const col=back?index-front:index,len=back?n-front:front
   const x=(col-(len-1)/2)*(back?1.29:1.09)+(front*2===n?(back?.3:-.25):0)
   player.x+=x
   player.z-=back?2.06:.045*x*x
   player.face=player.a=Math.PI+Math.atan2(x,8)
   player.back=back
   const badge=document.createElement('span'),id=document.createElement('b')
   badge.style.setProperty('--p',colors[slot-1])
   badge.classList.toggle('back',back)
   badge.dataset.slot=slot
   id.textContent=shortName(slot)
   badge.append(id,hoodNames[avatar])
   rail.append(badge)
   return player
  })
 }
 function frame(camera,t){
  const {aspect}=camera,tall=aspect<1,delta=Math.sin(t*.21)
  const n=scene.players.length
  let xOffset=0,yOffset=0
  if(!n){
   camera.fov=tall?66:39
   camera.position.set(21.85+1.3*delta,2.4+.22*Math.sin(t*.19),92.2+.83*delta)
   camera.lookAt(0,tall?13:5,0)
   if(!tall)camera.rotateY(Math.atan(Math.min(.53,aspect*.26)*Math.tan(camera.fov*Math.PI/360)))
  }else if(!rail){
   camera.fov=35
   camera.position.set(opening.x+.18*delta,1.3+.025*Math.sin(t*.25),opening.z+3.66)
   camera.lookAt(opening.x,1.08,opening.z)
   xOffset=-.34
   yOffset=-.075
  }else{
   const two=n>5,columns=two?Math.ceil(n/2):n
   const width=columns*1.12+(two?.38:0)
   camera.fov=36
   const depth=Math.max(two?7.15:6.15,width/((tall?.90:.535)*aspect*2*Math.tan(Math.PI*.1)))
   camera.position.set(opening.x+.18*delta,two?3.86:1.32,opening.z+depth)
   camera.lookAt(opening.x,two?.97:1,opening.z)
   xOffset=tall?0:-.36
   yOffset=tall?.29:two?-.08:-.21
  }
  camera.updateProjectionMatrix()
  camera.projectionMatrix.elements[8]=xOffset
  camera.projectionMatrix.elements[9]=yOffset
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
 }
 function label(camera,people){
  if(!rail||!scene.players.length)return
  camera.updateMatrixWorld()
  for(const [index,p] of scene.players.entries()){
   const position=people.get(p.slot),tag=rail.children[index]
   point.set(position.x,p.back?2.08:-.05,position.z).project(camera)
   tag.style.left=((1+point.x)*50).toFixed(2)+'%'
   tag.style.top=((1-point.y)*50).toFixed(2)+'%'
  }
 }
 return {scene,preview,lineup,frame,label}
}
