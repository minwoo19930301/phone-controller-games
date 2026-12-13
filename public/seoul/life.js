import * as T from 'three'
import {trafficModels} from './traffic.js'
import {makeHuman} from '/common/human.js'
import {dist,clamp} from './drive.mjs'
const colors=['#a7afb3','#f3ede8','#354754','#606768','#15181e','#689490','#c5ad90','#ceb588']
export async function cityLife(scene) {
 const models=await trafficModels(),cars=[],people=[]
 // Right-hand traffic in the two mapped carriageways, including the arc of Sajik-ro.
 const south=[[-513,-13],[-390,17],[-145,32],[-97,38],[-40,76],[11,91],[22,112],[26,262],[30,466],[23,601],[22,656],[20,751],[24,944]]
 const north=[[36,945],[33,711],[33.6,638],[41,526],[42,472],[35,253],[30,109],[33,83],[135,54],[236,21],[321,17],[538,50]]
 const curveEast=[[-528,739],[-431,668],[-350,655],[-115,647],[34,644],[190,645],[415,648],[530,649]]
 const curveWest=[[529,630],[69,629],[-106,630],[-190,639],[-375,640],[-460,659],[-525,711]]
 function traffic(pts,count,pace,offset){
  const path=new T.CatmullRomCurve3(pts.map(([x,z])=>new T.Vector3(x,.055,z)))
  const len=path.getLength()
  const lane=[]
  for(let k=0;k<count;k++){
   const kind=k%7===0?'bus':(k%4===1?'taxi':'sedan')
   const o=models[kind].clone()
   const body=o.getObjectByName('Body')
   if(body&&kind==='sedan'){body.material=body.material.clone();body.material.color.set(colors[k%colors.length])}
   o.traverse(m=>{if(m.isMesh)m.castShadow=m.receiveShadow=true})
   scene.add(o)
   const radius=kind==='bus'?1.36:1.14,half=kind==='bus'?4.34:1.36
   lane.push({path,len,pace,t:(k/count+offset)%1,o,step:0,kind,half,radius})
  }
  for(const [i,m] of lane.entries()){
   m.ahead=lane[(i+1)%lane.length]
   cars.push(m)
  }
 }
 traffic(south,15,11,.05);traffic(north,12,13,.046)
 traffic(curveEast,10,13,.11);traffic(curveWest,11,12.5,.78)
 const tracks=[[.8,62,19,62],[-37,62,-4,62],[-12,59,5,59],[55,124,53,154],[0,155,0,110],[16,125,19,184],[-4,224,12,220],[1,301,1,223],[64,321,60,258],[-3,345,-3,389],[18,344,20,431],[-14,361,-41,360],[17,567,14,591],[64,394,62,452],[17,581,-2,580],[-2,412,-3,537],[48,98,54,103],[0,107,-42,113],[0,363,12,365],[-18,619,-62,619]]
 for(const [i,line] of tracks.entries()){
  const figure=makeHuman({tier:'far',seed:145+i*11,outfit:{top:{type:['hoodie','shirt','polo','jersey'][i%4],color:colors[i%colors.length]},bottom:{type:'trousers',color:i%3?'#34333a':'#354359'},shoes:'sneakers'},pose:'walk'})
  figure.root.traverse(o=>{if(o.isMesh)o.castShadow=true})
  scene.add(figure.root)
  people.push({line,figure,k:i*.31})
 }
 const tmp=new T.Vector3(),forward=new T.Vector3()
 const actors=[]
 function step(dt,elapsed,players){
  actors.length=0
  const roadUsers=players.flatMap(p=>p.car?[p]:[p,p.vehicle])
  const active=(p,r)=>players.some(u=>dist(u,p)<r)
  for(const m of cars){
   const {path,pace,len,o,kind}=m
   path.getPointAt(m.t,tmp);path.getTangentAt(m.t,forward)
   o.visible=active(tmp,205)
   if(o.visible){
    const pause=roadUsers.some(p=>{
     const dx=p.x-tmp.x,dz=p.z-tmp.z,l=dx*forward.x+dz*forward.z
     return l>-2 && l<(kind==='bus'?12:9) && Math.abs(dx*forward.z-dz*forward.x)<m.radius+1.18
    })
    const distance=((m.ahead.t-m.t+1)%1)*len
    const room=distance-(m.half+m.radius+m.ahead.half+m.ahead.radius+1)
    const target=pause?0:clamp(room/7,0,1)
    m.step+=(target-m.step)*Math.min(1,dt*6)
    m.x=tmp.x;m.z=tmp.z;m.a=Math.atan2(forward.x,-forward.z);m.speed=pace*m.step
    actors.push(m)
    o.position.copy(tmp);o.rotation.y=Math.atan2(-forward.x,-forward.z)
   }else m.step=1
   m.t=(m.t+dt*pace*m.step/len)%1
  }
  for(const {line:[a,b,c,d],figure,k} of people){
   const h=Math.hypot(c-a,d-b),t=(elapsed*(1.21+k%1*.37)/h+k)%2,p=t<1?t:2-t
   figure.root.position.set(a+(c-a)*p,.068,b+(d-b)*p)
   figure.root.visible=active(figure.root.position,136)
   if(figure.root.visible){
    actors.push({x:figure.root.position.x,z:figure.root.position.z,a:0,radius:.48,half:0})
    figure.root.rotation.y=Math.atan2(c-a,d-b)+(t<1?0:Math.PI)
    figure.update(dt)
   }
  }
 }
 step.actors=actors
 return step
}
