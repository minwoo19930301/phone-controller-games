// Fictional, playable additions to the square. Coordinates are metres in plan.json's
// local frame. The renderer and simulation read these same bounds and floor heights.
import {lobbyAt,towerAt,lobbyBlocked,LOBBY_CEILING} from './lobbies.mjs'
export const TUNNEL = Object.freeze({x:37.5, w:9.6, z0:294, z1:340, z2:400, z3:446, depth:6})
const t = TUNNEL
export const LOBBY_HEIGHT = 3.8
export const DECK_BOTTOM = -.5
const inside = (x,z,b,r=0) => Math.abs(x-b.x) < b.w/2+r && Math.abs(z-b.z) < b.d/2+r
const block = (kind,x,z,w,d,h,y=0) => ({kind,x,z,w,d,h,y})

function building(id,label,x,z,w,d,h,color) {
  const a=w/2,b=d/2, side=x<0?1:-1
  const door={x:x+side*a,z}, lift={x:x-side*(a-3.8),z}
  const blocks=[]
  const add=(kind,u,v,width,depth,height,base)=>blocks.push(block(kind,x+side*u,z+v,width,depth,height,base))
  // Two wide openings. Keep the path from the street straight to the lift.
  add('wall',-a+.2,0,.4,d,LOBBY_HEIGHT)
  add('wall',0,-b+.2,w,.4,LOBBY_HEIGHT)
  for(const s of [-1,1]){
    add('wall',a-.2,s*(b+2.5)/2,.4,b-2.5,LOBBY_HEIGHT)
    add('wall',s*(a+2)/2,b-.2,a-2,.4,LOBBY_HEIGHT)
    add('column',s*(a-4.1),s*(b-4.5),.82,.82,LOBBY_HEIGHT)
    add('crate',s*(a-2.4),-s*(b-4.4),2.54,1.54,1.55)
    add('vent',s*(a-3.6),-s*(b-4.3),3.5,2.32,1.86,h)
    // The central breaks in the parapets allow an exit over the edge.
    for(const end of [-1,1]){
      add('parapet',s*(a-1.6),end*(b-.29),3,.44,1.02,h)
      add('parapet',end*(a-.29),s*(b-2.15),.44,3.9,.98,h)
    }
  }
  add('counter',0,-4.2,5.2,1.1,1.28)
  add('divider',-3.2,4.8,.47,3.7,2.14)
  for(const base of [0,h]){
    add('lift',-a+1.45,0,2.68,3.42,3.25,base)
    for(const s of [-1,1])add('jamb',-a+3.43,s*1.56,1.32,.3,3.2,base)
  }
  const loot=[{x,z:z-7,y:0},{x:x+side*2.9,z:z+2.3,y:h}]
  return {id,label,x,z,w,d,h,side,door,lift,loot,blocks,color}
}

export const BUILDINGS = [
  building('A','한빛 기록관',-52,155,20,24,11.2,0x079c9b),
  building('B','느티 공방',-45,305,18,26,15.2,0xd67931),
  building('C','새벽 스튜디오',65,330,18,24,11.2,0x317ce3),
  building('D','별빛 상가',63,449,19,22,15.2,0xca4366),
  building('E','마루 도서관',-24,552,18,20,11.2,0x43854b)
]
export const TUNNEL_BLOCKS = []
for(const s of [-1,1]){
  for(const z of [348,370,392])
    TUNNEL_BLOCKS.push(block('column',t.x+s*4.48,z,.65,1.18,5.5,-t.depth))
  TUNNEL_BLOCKS.push(block('crate',t.x+s*3.97,370+s*13,1.5,2.84,1.58,-t.depth))
  for(const [from,to] of [[t.z0+1,t.z1],[t.z2,t.z3-1]])
    TUNNEL_BLOCKS.push(block('rail',t.x+s*(t.w/2+.16),(from+to)/2,.32,to-from,.96))
  TUNNEL_BLOCKS.push(block('rail',t.x, s<0?t.z1+.18:t.z2-.18,t.w+.64,.36,1.04))
}

export function buildingAt(x,z,r=0){
  for(const b of BUILDINGS) if(inside(x,z,b,r)) return b
  return null
}
export function liftAt(x,z,r=2){
  const b=buildingAt(x,z)||lobbyAt(x,z)
  return b && Math.hypot(x-b.lift.x,z-b.lift.z)<=r ? b : null
}
export function inTunnel(x,z,r=0){
  return Math.abs(x-t.x)<t.w/2+r && z>t.z0-r && z<t.z3+r
}
export function groundY(x,z){
  if(!inTunnel(x,z)) return 0
  return -t.depth*Math.min(1,(z-t.z0)/(t.z1-t.z0),(t.z3-z)/(t.z3-t.z2))
}
export function floorY(x,z,y=0){
  const b=buildingAt(x,z)
  if(b && y>=b.h-.45) return b.h
  const roof=y>10&&towerAt(x,z)
  if(roof&&y>=roof.h-.45)return roof.h
  if(z>=t.z1 && z<=t.z2 && y>=DECK_BOTTOM) return 0
  return groundY(x,z)
}
export function ceilingY(x,z,y=0,collapsed){
  const l=lobbyAt(x,z)
  if(l&&y<l.h-.45)return LOBBY_CEILING
  const b=buildingAt(x,z)
  if(b && !collapsed?.has(b.id) && y<b.h-.45) return LOBBY_HEIGHT
  if(y<DECK_BOTTOM && inTunnel(x,z) && z>=t.z1 && z<=t.z2) return DECK_BOTTOM
  return Infinity
}

// null delegates to the original city. The level-aware paths are deliberately
// separate: a car on the bridge and a runner in the underpass may share X,Z.
function obstacle(x,z,y,r,height,car,collapsed){
  const b=buildingAt(x,z,r)
  if(b){
    if(collapsed?.has(b.id))return y<1.35
    if(y+height<0 || (y+height>LOBBY_HEIGHT && y<b.h-.08) || car) return true
    return b.blocks.some(o=>y<o.y+o.h && y+height>o.y && inside(x,z,o,r))
  }
  if(!inTunnel(x,z,.4+r)) return lobbyBlocked(x,z,y,r,height,car)
  const below=y<DECK_BOTTOM
  const beneathDeck=z>t.z1-r && z<t.z2+r
  if(below && beneathDeck && y+height>DECK_BOTTOM) return true
  if(below && Math.abs(x-t.x)>=t.w/2-r) return true
  return TUNNEL_BLOCKS.some(o=>y<o.y+o.h && y+height>o.y && inside(x,z,o,r))
}
export function levelHit(x,z,r=.4,y=0,car=false,collapsed){
  return obstacle(x,z,y,r,car?2.25:1.78,car,collapsed)
}
export function hitWall(x,z,y,r=.2,collapsed){
  if(y-r<floorY(x,z,y)-.08) return true
  return obstacle(x,z,y-r,r,2*r,false,collapsed)
}
export function sightBlocked(x,z,y,collapsed){
  if(y<floorY(x,z,y)-.08) return true
  return obstacle(x,z,y,0,.001,false,collapsed)
}
