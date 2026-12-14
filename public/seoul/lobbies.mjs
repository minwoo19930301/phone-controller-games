// Street-level rooms cut into selected plan.json facades. These have no
// roof, elevator, supply table or scheduled collapse. Interior dimensions
// are authored for the game, the edges are the original footprint vertices.
export const LOBBY_CLEARANCE=3.12
export const LOBBY_CEILING=3.48
export const OPENING=4.3

function lobby(id,label,a,b,u,v,w,d,color){
 const length=Math.hypot(u-a,v-b),tx=(u-a)/length,tz=(v-b)/length
 const nx=tz,nz=-tx,x=(a+u)/2,z=(b+v)/2
 const blocks=[]
 const add=(kind,x,z,w,d,h=LOBBY_CEILING)=>blocks.push({kind,x,z,w,d,h})
 const edge=(w-OPENING)/2
 for(const s of [-1,1]){
  add('wall',s*(w/2-.13),d/2,.26,d)
  add('wall',s*(w-edge)/2,.14,edge,.28)
 }
 add('wall',0,d-.13,w,.26)
 add('desk',w*.24,d*.65,w*.29,1.02,1.05)
 add('seat',-w/2+.87,d*.49,.99,d*.38,.79)
 if(w>10){
  for(const s of [-1,1])add('column',s*(w/2-1.1),d-1.15,.7,.7)
 }
 return {id,label,a,b,u,v,tx,tz,nx,nz,x,z,w,d,blocks,color}
}
export const LOBBIES=[
 lobby('gallery','미술관',-44.79,444.83,-43.89,474.55,11,9.8,0x5db0a1),
 lobby('tower','현대해상',-37.49,572.49,-68.6,573.59,14,11,0x7293bf),
 lobby('office','세광빌딩',-37.52,583.04,-37.01,601.99,8,6,0xe48b60),
 lobby('arcade','상가',-55.88,614.92,-74.83,615.03,8,6.4,0xcaa063)
]
export const lobbyFace=(a,b,u,v)=>LOBBIES.find(l=>l.a===a&&l.b===b&&l.u===u&&l.v===v)
export const lobbyPoint=(l,u,v)=>({x:l.x+u*l.tx-v*l.nx,z:l.z+u*l.tz-v*l.nz})
export function lobbyAt(x,z,r=0){
 if(x> -36+r||z<448-r||z>616+r)return null
 for(const l of LOBBIES){
  const dx=x-l.x,dz=z-l.z
  if(Math.abs(dx*l.tx+dz*l.tz)>l.w/2+r)continue
  const v=-dx*l.nx-dz*l.nz
  if(v>=-r&&v<=l.d+r)return l
 }
 return null
}
export function lobbyBlocked(x,z,y,r,height,car){
 // Start the exception a little outside the facade. Otherwise a buffered
 // city polygon would leave a paper-thin obstruction across its open door.
 const l=lobbyAt(x,z,Math.max(r,.16)+.001)
 if(!l)return null
 const dx=x-l.x,dz=z-l.z,u=dx*l.tx+dz*l.tz,v=-dx*l.nx-dz*l.nz
 if(car||y+height>LOBBY_CEILING||v<.28+r&&y+height>LOBBY_CLEARANCE)return true
 return l.blocks.some(b=>y<b.h&&Math.abs(u-b.x)<b.w/2+r&&Math.abs(v-b.z)<b.d/2+r)
}
