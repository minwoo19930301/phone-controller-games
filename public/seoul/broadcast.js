import {seatCode,seatLabel,shortName} from './names.mjs'
import * as T from 'three'
import {hoodNames} from './hoods.js'
import {heightOf} from './animal-motion.js'
import {SKILLS} from './powers.mjs'
import {colors,$,gear,icon} from './shell.js'
import {carFor,healthPercent,healthColor,name,tint,floorLabel} from './hud.js'
import {placeBalloons} from './balloons.mjs'
import {broadcastBatch,feedSize} from './feeds.mjs'
import {viewport} from './viewport.js'
import {clamp,wrap,vehicleSpec} from './drive.mjs'
import {ceilingY} from './levels.mjs'

const {sin,cos,tan,PI}=Math
const v=new T.Vector3()

// Fit the surviving human players into the open centre of the broadcast.
// With one subject, follow from above and behind instead of framing empty map.
function crane(){
 let x,y,z,distance,yaw,elevation,previous
 return function frame(camera,group,dt,cut,tracking){
  const {width,height}=viewport,aspect=width/height
  const single=group.length===1,hero=group[0]
  const loX=Math.min(...group.map(p=>p.x)),hiX=Math.max(...group.map(p=>p.x))
  const loZ=Math.min(...group.map(p=>p.z)),hiZ=Math.max(...group.map(p=>p.z))
  const aim=single?hero.a:aspect>=1?-1.43:0
  const transition=cut||x===undefined||previous!==single
  const alpha=transition?1:1-Math.exp(-dt*(single?6:2.9))
  if(transition)yaw=aim
  yaw+=wrap(aim-yaw)*alpha
  const lead=single?(hero.car?4:tracking?1.1:1.4):0
  const tx=(loX+hiX)*.5+sin(yaw)*lead,tz=(loZ+hiZ)*.5-cos(yaw)*lead
  x=transition?tx:x+(tx-x)*alpha
  z=transition?tz:z+(tz-z)*alpha
  const heights=group.map(p=>p.y||0)
  const ty=(Math.min(...heights)+Math.max(...heights))*.5
  y=transition?ty:y+(ty-y)*alpha
  const ceiling=single&&!hero.riding?ceilingY(hero.x,hero.z,hero.y):Infinity
  const lift=single?.62:Math.min(1.12,.73+Math.hypot(hiX-loX,hiZ-loZ)*.0028)
  elevation=transition?lift:elevation+(lift-elevation)*alpha
  previous=single
  const fov=single?49:43,half=tan(fov*PI/360)
  let desired=single?(hero.car?17:tracking?8.5:10.3):15
  for(const p of group){
   const lateral=(p.x-x)*cos(yaw)+(p.z-z)*sin(yaw)
   const depth=(p.x-x)*sin(yaw)-(p.z-z)*cos(yaw)
   const dy=(p.y||0)-y
   const spanX=aspect>=1?.51:.43
   const spanY=aspect<1?.56:tracking&&!hero.car?(height<510?.37:.52):height<510?.22:.35
   desired=Math.max(desired,Math.max(
    (Math.abs(lateral)+1.7)/(half*aspect*spanX),
    (Math.abs(depth)*sin(elevation)+Math.abs(dy)*cos(elevation)+1.1)/(half*spanY))-depth*cos(elevation)+dy*sin(elevation))
  }
  distance=transition?desired:Math.max(.95*desired,distance+(desired-distance)*alpha)
  if(Number.isFinite(ceiling))distance=Math.min(distance,hero.car?7:3.5)
  camera.aspect=aspect;camera.fov=fov
  camera.position.set(x-sin(yaw)*distance*cos(elevation),Math.min(ceiling-.26,y+.8+distance*sin(elevation)),z+cos(yaw)*distance*cos(elevation))
  camera.lookAt(x,y+.8,z)
  camera.updateProjectionMatrix()
  // Offset the optical centre into the clear space below the broadcast tools.
  camera.projectionMatrix.elements[9]=single?0:height<510?.22:width<=1130?.135:.075
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
  camera.updateMatrixWorld()
  return {x,y,z,a:yaw,distance,scale:clamp(distance*half*(aspect<1?.054:.084),1,39)}
 }
}

function activity(p,data,entry){
 if(data.wait)return '준비'
 let recent
 for(const e of data.effects)if(e.slot===p.slot)recent=e
 if(recent&&entry.id!==recent.id){
  entry.id=recent.id
  const ability=recent.type==='skill'?SKILLS.find(k=>k.id===recent.ability):null
  entry.label=ability?ability.name:recent.headshot?'헤드샷!':({lift:'도착',fall:'착지',heal:'HP 회복',car:p.car?'승차':'하차',take:(gear[recent.item]?.[0]||'장비')+' 획득',down:'KO'})[recent.type]||(gear[recent.type]&&gear[recent.type][0]+' 발동')
  entry.expires=recent.time+.8
 }
 if(entry.expires>data.time&&entry.label)return entry.label
 if(p.disguise)return '변신 중'
 if(p.carry)return '들고 이동'
 if(p.air==='glide')return '활공 중'
 if(p.cloaked)return '은신 중'
 if(p.sight>0)return '밤눈'
 if(p.skillLeft>0&&SKILLS[p.avatar])return SKILLS[p.avatar].name
 if(p.riding>0)return '층 이동'
 if(p.reload>0)return '충전 중'
 if(p.level==='fall')return '낙하'
 if(p.car)return Math.abs(p.speed)<.6?vehicleSpec(carFor(p,data)).label:Math.round(Math.abs(p.speed)*3.6)+' km/h'
 if(p.aim)return '조준 중'
 if(p.speed>.2)return p.speed>6?'전력 질주':p.speed>3.4?'조깅':'걷기'
 return p.gear?gear[p.gear][0]:'대기'
}
function label(node,s){if(node.textContent!==s)node.textContent=s}
function newBubble(slot,select){
 const button=document.createElement('button'),pin=document.createElement('div')
 const line=document.createElementNS('http://www.w3.org/2000/svg','path')
 const tint=colors[slot-1]
 line.setAttribute('stroke',tint)
 $('wires').append(line)
 button.className='pov waiting';pin.className='anchor'
 button.id='pov'+slot;button.dataset.slot=slot
 button.style.setProperty('--tint',tint);pin.style.setProperty('--tint',tint)
 button.innerHTML='<i></i><b></b><span class="aim"></span><span class="action"></span><strong></strong><span class="meter"></span><span class="motor" hidden>'+icon('car')+'<span></span></span>'
 button.onclick=()=>select(slot)
 pin.textContent=slot+'P'
 $('bubbles').append(pin,button)
 return {line,pin,button,tail:button.querySelector('i'),name:button.querySelector('b'),action:button.querySelector('.action'),hp:button.querySelector('strong'),
  motor:button.querySelector('.motor'),power:button.querySelector('.motor span'),meter:button.querySelector('.meter')}
}
function decorate(entry,b,p,anchor,selected,data,crowded){
 const {button,pin,line,tail}=entry
 const {x,y,width:w,height:h}=b
 if(entry.box!==b){
  entry.box=b
  Object.assign(button.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'})
 }
 button.classList.toggle('small',w<174)
 button.classList.toggle('mini',w<115)
 button.classList.toggle('tiny',w<79)
 if(entry.selected!==selected){
  entry.selected=selected
  button.setAttribute('aria-pressed',String(selected))
 }
 const title=seatLabel(p)+(selected?' · 전체 중계로 돌아가기':' 따라가기')
 if(button.title!==title){button.title=title;button.setAttribute('aria-label',title)}
 const car=carFor(p,data)
 const who=name(p),color=tint(p)
 if(entry.color!==color){
  entry.color=color
  for(const el of [pin,button])el.style.setProperty('--tint',color)
  line.setAttribute('stroke',color)
 }
 label(pin,p.team?p.team+p.slot:p.bot?p.slot+'P':shortName(p.slot))
 const detail=p.level&&p.level!=='street'?floorLabel(p):hoodNames[p.avatar??(p.slot-1)]
 const short=w<40?String(p.slot):seatCode(p)
 label(entry.name,crowded&&w<115?short:car&&w<174||w<116?who:who+'  '+detail)
 label(entry.hp,p.hp+' HP')
 if(entry.hpValue!==p.hp){
  if(p.hp<entry.hpValue)entry.hurtUntil=data.time+.7
  entry.hpValue=p.hp
  button.style.setProperty('--health',healthColor(p.hp))
  entry.meter.style.width=healthPercent(p.hp)*.88+'%'
 }
 const hurt=entry.hurtUntil>data.time
 if(entry.hurt!==hurt){
  entry.hurt=hurt
  pin.classList.toggle('under-fire',hurt)
  button.classList.toggle('under-fire',hurt)
 }
 entry.motor.hidden=!car
 if(car){
  const hp=Math.ceil(car.hp??100)
  label(entry.power,hp+' HP')
  entry.motor.style.color=healthColor(hp,true)
 }
 if(!crowded||w>=115||selected){
  const status=activity(p,data,entry)
  if(!crowded||w>=115)label(entry.action,status)
  if(selected){
   const card=$('tracked')
   if(card.dataset.slot!==String(p.slot))card.dataset.slot=p.slot
   card.style.setProperty('--seat',color)
   label($('trackName'),seatLabel(p,9))
   const item=gear[p.gear]?.[0]
   label($('trackDetail'),[detail,item&&item!==status?item:'',status].filter(Boolean).join(' · '))
   label($('trackKO'),p.kills+' KO')
   label($('trackHP'),p.hp+' HP')
   $('trackHP').style.color=healthColor(p.hp)
  }
 }
 const u=clamp(anchor.x,20,viewport.width-20)
 const below=y>anchor.base+18&&Math.abs(x+w*.5-u)<w*.84
 const v=clamp(below?anchor.base+14:anchor.y,76,viewport.height-35)
 pin.style.transform='translate('+Math.round(u)+'px,'+Math.round(v)+'px)'
 pin.hidden=!anchor.inside
 // In a large room, reveal the name and leader line only on demand.
 // The other players keep their exact map positions as compact markers.
 const show=anchor.inside&&(!crowded||selected||button.matches(':hover,:focus-visible'))
 pin.classList.toggle('tracking',show)
 line.style.display=show?'':'none'
 if(!show){tail.hidden=true;return}
 // Choose the closest facing edge, including when a player runs past the
 // corner of a speech bubble between two layout updates.
 const dx=u-(x+w/2),dy=v-(y+h/2),side=Math.abs(dx)*h>Math.abs(dy)*w
 const ox=side?(dx>0?w:0):clamp(u-x,.18*w,.82*w)
 const oy=side?clamp(v-y,.18*h,.82*h):(dy>0?h:0)
 const tx=x+ox,ty=y+oy
 const angle=Math.atan2(v-ty,u-tx)
 tail.style.left=(ox/w*100)+'%';tail.style.top=(oy/h*100)+'%';tail.style.transform='rotate('+angle+'rad)'
 tail.hidden=Math.hypot(v-ty,u-tx)<22
 line.setAttribute('d','M'+tx.toFixed(1)+' '+ty.toFixed(1)+' L'+u.toFixed(1)+' '+v.toFixed(1))
}

// Store the small views in GPU textures. The shared map and people are animated
// once per frame, and each first-person camera renders on a rotating schedule.
function compositor(renderer){
 const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,0,2)
 camera.position.z=1
 const material=new T.ShaderMaterial({
  uniforms:{rounded:{value:true},feed:{value:null},size:{value:new T.Vector2()}},
  depthTest:false,depthWrite:false,
  vertexShader:'varying vec2 xy; void main(){ xy=uv; gl_Position=vec4(position.xy,0.,1.); }',
  fragmentShader:`uniform sampler2D feed;
   uniform vec2 size;
   uniform bool rounded;
   varying vec2 xy;
   void main(){
    float r=min(17.,size.y*.13);
    vec2 q=abs(xy-.5)*size-size*.5+r;
    if(rounded&&length(max(q,vec2(0.)))>r) discard;
    gl_FragColor=texture2D(feed,xy);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
   }`
 })
 const quad=new T.Mesh(new T.PlaneGeometry(2,2),material)
 scene.add(quad)
 const floating=renderer.extensions.has('EXT_color_buffer_float')
 function target(b,entry,count,grid,safe){
  const [w,h]=feedSize(b,count,grid,safe)
  if(!entry.buffer)entry.buffer=new T.WebGLRenderTarget(w,h,{type:floating?T.HalfFloatType:T.UnsignedByteType})
  entry.buffer.setSize(w,h)
  return entry.buffer
 }
 function display(layout,entries,grid){
  material.uniforms.rounded.value=!grid
  const auto=renderer.autoClear
  renderer.setScissorTest(false);renderer.autoClear=false
  for(const b of layout){
   const item=entries.get(b.slot)
   if(!item.buffer)continue
   material.uniforms.feed.value=item.buffer.texture
   material.uniforms.size.value.set(b.width,b.height)
   renderer.setViewport(b.x,viewport.height-b.y-b.height,b.width,b.height)
   renderer.render(scene,camera)
  }
  material.uniforms.feed.value=null
  renderer.autoClear=auto
  renderer.setViewport(0,0,viewport.width,viewport.height)
 }
 return {target,display}
}

export function createBroadcast(renderer){
 const frame=crane(),entries=new Map(),screen=compositor(renderer)
 let layout=[],round,selected=0,includeAI=false,cursor=0,key='',lastLayout=-1,wasSelected=0
 let feedFrame=0
 const select=slot=>{if(layout.length>1)selected=selected===slot?0:slot}
 $('trackBack').onclick=()=>{selected=0}
 $('extras').onclick=()=>{
  includeAI=!includeAI
  $('extras').setAttribute('aria-pressed',String(includeAI))
 }
 function release(slot){
  const item=entries.get(slot)
  item.buffer?.dispose()
  item.button?.remove();item.pin?.remove();item.line?.remove()
  entries.delete(slot)
 }
 function clear(){
  for(const slot of entries.keys())release(slot)
  cursor=selected=wasSelected=feedFrame=0;layout=[];key='';round=undefined
  $('tracked').hidden=true
 }
 function prepare(data,people,camera,dt,t){
  const cut=round!==data.round||key===''
  if(cut){clear();round=data.round}
  const live=data.players.filter(p=>p.alive)
  const humans=live.filter(p=>!p.bot)
  const subjects=(includeAI||!humans.length?live:humans).map(p=>people.get(p.slot))
  $('extras').hidden=humans.length===0||humans.length===live.length
  if(!subjects.some(p=>p.slot===selected)||subjects.length===1)selected=0
  // Everyone can be waiting for a return at once. Keep framing their last
  // locations while the first-person feeds are offline.
  const group=selected?[people.get(selected)]:subjects.length?subjects:data.players
  const pose=frame(camera,group,dt,cut||selected!==wasSelected,!!selected)
  const scales=new Map()
  // In a distant group shot the figures double as animated map markers.
  // Cap their size by neighbour separation so two nearby runners stay distinct.
  for(const p of subjects){
   let scale=pose.scale
   if(scale>1){
    let nearest=Infinity
    for(const q of subjects)if(q!==p){
     const dx=p.x-q.x,dz=p.z-q.z
     nearest=Math.min(nearest,dx*dx+dz*dz)
    }
    scale=Math.min(scale,Math.max(1,Math.sqrt(nearest)*.84))
   }
   scales.set(p.slot,p.car?clamp(scale*.55,1,10):scale)
  }
  pose.scales=scales
  const changed=wasSelected!==selected
  wasSelected=selected
  const {width,height}=viewport,anchors=new Map()
  const visible=new Set(subjects.map(p=>p.slot))
  for(const slot of entries.keys())if(!visible.has(slot))release(slot)
  for(const p of subjects){
   if(!entries.has(p.slot))entries.set(p.slot,newBubble(p.slot,select))
   const scale=scales.get(p.slot)
   const base=(1-v.set(p.x,p.y||0,p.z).project(camera).y)*height/2
   v.set(p.x,(p.y||0)+(p.car?1.75:heightOf(p)+.21)*scale,p.z).project(camera)
   anchors.set(p.slot,{slot:p.slot,base,x:(v.x+1)*width/2,y:(1-v.y)*height/2-11,
    inside:!selected||selected===p.slot||Math.abs(v.x)<.49&&Math.abs(v.y)<.43&&Math.abs(v.z)<1})
  }
  const signature=[width,height,...visible].join('/')
  if(signature!==key||!selected&&t-lastLayout>.35){
   layout=placeBalloons({width,height,players:[...anchors.values()],previous:layout})
   if(signature!==key){
    const bottom=layout.find(b=>b.edge==='bottom')
    $('tracked').style.bottom=(bottom?height-bottom.y+9:48)+'px'
   }
   if(signature!==key&&subjects.length>14){
    const row=layout.find(b=>b.edge==='top'),side=layout.find(b=>b.edge==='left')
    $('hud').style.setProperty('--pov-top',(row?row.y+row.height:106)+7+'px')
    $('hud').style.setProperty('--pov-left',(side?side.x+side.width:0)+9+'px')
   }
   if(subjects.length===1&&width>760){
    const b=layout[0]
    b.x=width-b.width-Math.round(width*.035)
    b.y=Math.max(width>1130?64:height>560?106:86,Math.round(height*.15))
   }
   key=signature;lastLayout=t
  }
  const crowded=subjects.length>14
  $('air').classList.toggle('crowded',crowded)
  if(changed){
   $('tracked').hidden=!selected
   if(selected){
    cursor=layout.findIndex(b=>b.slot===selected)
    feedFrame=0
   }
  }
  for(const b of layout){
   const p=people.get(b.slot),entry=entries.get(b.slot)
   decorate(entry,b,p,anchors.get(p.slot),selected===p.slot,data,crowded)
  }
  $('air').classList.toggle('single',subjects.length===1)
  return {...pose,visible}
 }
 function composite(draw,safe,cells){
  const boxes=cells||layout,grid=!!cells
  if(!boxes.length)return
  if(grid){
   const seats=new Set(boxes.map(b=>b.slot))
   for(const slot of entries.keys())if(!seats.has(slot))release(slot)
   for(const slot of seats)if(!entries.has(slot))entries.set(slot,{})
  }
  const pass=broadcastBatch(boxes,cursor,grid,safe,selected,feedFrame++)
  cursor=pass.cursor
  try{
   for(const box of pass.batch){
    const entry=entries.get(box.slot)
    renderer.setRenderTarget(screen.target(box,entry,boxes.length,grid,safe))
    draw(box,grid?undefined:entry)
    entry.button?.classList.remove('waiting')
   }
  }finally{
   renderer.setRenderTarget(null)
  }
  screen.display(boxes,entries,grid)
 }
 return {prepare,composite,clear}
}
