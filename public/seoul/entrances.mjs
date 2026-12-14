import {Vector3} from 'three'
import {BUILDINGS,buildingAt} from './levels.mjs'
import {LOBBIES,lobbyAt} from './lobbies.mjs'
import {clamp,dist} from './drive.mjs'

// Both gaps are part of the collision layout. The normal points out of the
// doorway, so a label never asks a visitor to walk through a building's back.
export const entrances=BUILDINGS.flatMap(b=>[
 {b,...b.door,nx:b.side,nz:0},
 {b,x:b.x,z:b.z+b.d/2,nx:0,nz:1}
])
export const streetDoors=entrances.concat(LOBBIES.map(b=>({b,x:b.x,z:b.z,nx:b.nx,nz:b.nz,groundOnly:true})))
export const accessible=(b,s)=>!!b&&!s?.collapsed?.some(q=>q.id===b.id)&&
 !s?.strikes?.some(q=>q.building===b.id&&q.at>=s.time)
export const destination=p=>p.y>1?'1층':'옥상'
export const liftTitle=p=>'엘리베이터 '+(p.y>1?'↓ ':'↑ ')+destination(p)

const projected=new Vector3()
export function buildingLabel({camera,width,height,viewer:p,packet,aiming}){
 if(aiming||p.car||p.carry||p.riding>0||p.lift||p.y<-.15||p.level==='fall')return
 const room=lobbyAt(p.x,p.z),inside=room||buildingAt(p.x,p.z)
 let text,x,y,arrow='',distance=55
 function project(door,top){
  projected.set(door.x,top,door.z).applyMatrix4(camera.matrixWorldInverse)
  const right=projected.x>0
  if(projected.z>=0)return right?'↘':'↙'
  projected.applyMatrix4(camera.projectionMatrix)
  if(Math.abs(projected.x)>1||!inside&&Math.abs(projected.y)>1)return right?'→':'←'
  x=(1+projected.x)*width/2
  y=(1-projected.y)*height/2-21
  return ''
 }
 if(inside){
  if(!accessible(inside,packet))return
  if(room&&dist(p,room)<2)return
  const target=room||inside.lift
  arrow=project(target,(p.y>1&&!room?inside.h:0)+3.1)
  if(arrow){x=width*(arrow==='←'||arrow==='↙'?.29:.71);y=height*.3}
  text=(room?'출구':liftTitle(p))+' '+Math.ceil(dist(p,target))+'m'
 }else{
  for(const door of streetDoors){
   const d=dist(p,door)
   if(d>=distance||d<2||(p.x-door.x)*door.nx+(p.z-door.z)*door.nz<0||!accessible(door.b,packet))continue
   if(project(door,4.2))continue
   distance=d
   text=(door.groundOnly?'1층 입구 ':'입구 ')+Math.ceil(d)+'m'
  }
 }
 if(!text)return
 const top=x>width*.32&&x<width*.68?23:55
 return {slot:'building',arrow,text,x:clamp(x,width*.2,width*.76),y:clamp(y,top,height*.4)}
}
