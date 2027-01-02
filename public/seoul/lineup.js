import {shortName} from './names.mjs'
import {Vector3} from 'three'
import {colors,$} from './shell.js'
import {hoodNames} from './hoods.js'

export const opening={x:19.65,z:87.6,a:Math.PI}
// The east side of the approach has a lamp and a concrete slab in the
// middle of a five-row group. Use the open western carriageway for it.
const assembly={x:-21,z:104,spacing:1.58,depth:4.35}
const pose=(slot,avatar)=>({...opening,slot,avatar,face:opening.a,speed:0,alive:true})

// The phone shows a single private choice. Only confirmed seats reach the
// display. They use the same meshes and idle animations as the match.
export function lobbyStage(){
 const rail=$('lineup'),point=new Vector3()
 let rows=1,columns=1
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
  const large=n>14
  rows=large?Math.ceil(n/10):n>5?2:1
  columns=Math.ceil(n/rows)
  rail.classList.toggle('large',large)
  scene.players=list.map(({slot,avatar},index)=>{
   const player=pose(slot,avatar),row=Math.floor(index/columns),back=large?row>0:index>=front
   const col=back?index-front:index,len=back?n-front:front
   const count=Math.min(columns,n-row*columns)
   const x=large?(index%columns-(count-1)/2)*assembly.spacing:(col-(len-1)/2)*(back?1.29:1.09)+(front*2===n?(back?.3:-.25):0)
   player.x=(large?assembly:opening).x+x
   player.z=large?assembly.z-row*assembly.depth:opening.z-(back?2.06:.045*x*x)
   player.face=player.a=Math.PI+Math.atan2(x,large?16:8)
   player.back=!large&&back
   const badge=document.createElement('span'),id=document.createElement('b')
   badge.style.setProperty('--p',colors[slot-1])
   badge.classList.toggle('back',player.back)
   badge.dataset.slot=slot
   id.textContent=shortName(slot)
   badge.append(id,large?'':hoodNames[avatar])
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
  }else if(n>14){
   const middle=assembly.z-(rows-1)*assembly.depth/2
   // Longer lens keeps rows close in scale and leaves a clear strip for
   // the seat number at the feet, above the next player's hood.
   const distance=Math.max(43+rows*2.2,columns*assembly.spacing/((tall?.89:.50)*aspect*.39)+5)
   camera.fov=18
   camera.position.set(assembly.x,1+distance*.72,middle+distance)
   camera.lookAt(assembly.x,1,middle)
   xOffset=tall?0:-.36
   yOffset=tall?.28:-.30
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
