// These polygons follow plan.json in counterclockwise order, starting at the
// chosen facade. The game supplies the interior layout and lift locations.
// They stay separate from the five event buildings and their supply tables.
export const LOBBY_CLEARANCE=3.12
export const LOBBY_CEILING=3.48
export const OPENING=4.3

function lobby(id,label,h,w,d,color,shift,index,polygon){
 const [[a,b],[u,v]]=polygon
 const length=Math.hypot(u-a,v-b),tx=(u-a)/length,tz=(v-b)/length
 const nx=tz,nz=-tx,x=(a+u)/2+shift*tx,z=(b+v)/2+shift*tz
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
 const edges=polygon.map(([x,z],i)=>{
  const [nextX,nextZ]=polygon[(i+1)%polygon.length],dx=nextX-x,dz=nextZ-z,length=Math.hypot(dx,dz)
  return {x,z,dx,dz,length,tx:dx/length,tz:dz/length}
 })
 const lift={x:x-nx*(d-1.58),z:z-nz*(d-1.58)}
 const xs=polygon.map(q=>q[0]),zs=polygon.map(q=>q[1])
 const bounds={left:Math.min(...xs),right:Math.max(...xs),near:Math.min(...zs),far:Math.max(...zs)}
 const rails=[]
 for(const e of edges){
  // Mark the edges but leave an opening along long faces of the terrace.
  const gap=e.length>=8?Math.min(5,e.length*.45):0
  const offset=e===edges[0]?shift:0
  for(const side of [-1,1]){
   const size=(e.length-gap)/2-side*offset
   const t=side<0?size/2:e.length-size/2
   rails.push({x:e.x+t*e.tx-.14*e.tz,z:e.z+t*e.tz+.14*e.tx,tx:e.tx,tz:e.tz,w:size})
  }
 }
 return {id,label,a,b,u,v,tx,tz,nx,nz,x,z,w,d,h,blocks,color,shift,index,lift,polygon,edges,rails,bounds}
}
export const LOBBIES=[
 lobby('gallery','세종문화회관 미술관',16.7,11,9.8,0x5db0a1,0,540,
  [[-44.79,444.83],[-43.89,474.55],[-72.03,474.96],[-72.1,445.18],[-73.69,445.18],[-73.74,438.42],[-54.54,438.38],[-54.45,445.08]]),
 lobby('tower','현대해상빌딩',57.0,14,11,0x7293bf,0,11,
  [[-37.49,572.49],[-68.6,573.59],[-78.61,557.33],[-79.26,539.37],[-38.74,537.92]]),
 lobby('office','세광빌딩',38.0,8,6,0xe48b60,0,542,
  [[-37.52,583.04],[-37.01,601.99],[-38.37,602.64],[-53.16,591.11]]),
 lobby('arcade','서쪽 상가',30.0,8,6.4,0xcaa063,0,466,
  [[-55.88,614.92],[-74.83,615.03],[-74.59,606.54],[-62.99,593.92],[-51.14,604.88]]),
 lobby('museum','대한민국역사박물관',32.0,14,10,0x997c67,0,5,
  [[76.21,254.97],[75.46,195.26],[122.33,193.74],[122.62,207.35],[99.2,208.34],[99.78,254.67],[92.54,254.76],[92.56,256.74],[83.51,256.85],[83.48,254.88]]),
 lobby('kyobo','교보생명빌딩',87.1,15.5,10.2,0x297555,-5.6,6,
  [[80.31,599.42],[79.73,506.68],[113.29,506.47],[113.43,528.81],[134.15,528.68],[134.38,565.37],[113.36,565.49],[113.57,599.22]]),
 lobby('kt','KT광화문빌딩',59.4,12.5,9.5,0xba6252,20,9,
  [[76.08,462.89],[74.63,380.06],[78.84,376.8],[108.03,376.3],[111.22,380.55],[112.65,462.71],[109.41,466.04],[80.81,466.54]]),
 lobby('corner','광장 상가',11.6,7.2,7.3,0x955773,.25,471,
  [[-38.95,510.52],[-38.54,529.93],[-49.96,530.33],[-50.64,516.98],[-47.87,516.94],[-43.83,511.54]]),
 lobby('shop','남쪽 상가',14.3,6.4,4.8,0x5282aa,0,935,
  [[-42.34,613.77],[-55.13,614.52],[-50.57,604.9],[-41.93,612.49]])
]
export const lobbyFace=(a,b,u,v)=>LOBBIES.find(l=>l.a===a&&l.b===b&&l.u===u&&l.v===v)
export const lobbyPoint=(l,u,v)=>({x:l.x+u*l.tx-v*l.nx,z:l.z+u*l.tz-v*l.nz})
export function lobbyAt(x,z,r=0){
 if(x> -36+r&&x<74-r||z<190-r||z>616+r)return null
 for(const l of LOBBIES){
  const dx=x-l.x,dz=z-l.z
  if(Math.abs(dx*l.tx+dz*l.tz)>l.w/2+r)continue
  const v=-dx*l.nx-dz*l.nz
  if(v>=-r&&v<=l.d+r)return l
 }
 return null
}
// A tower roof uses its actual polygon, not the rectangle of the room below.
export function towerAt(x,z,r=0){
 if(x> -36+r&&x<74-r||z<190-r||z>616+r)return null
 for(const l of LOBBIES){
  const {left,right,near,far}=l.bounds
  if(x<left-r||x>right+r||z<near-r||z>far+r)continue
  let inside=false
  for(const e of l.edges){
   if((e.z>z)!==(e.z+e.dz>z)&&x<e.x+(z-e.z)*e.dx/e.dz)inside=!inside
   if(!r)continue
   const dx=x-e.x,dz=z-e.z,t=Math.min(e.length,Math.max(0,dx*e.tx+dz*e.tz))
   if((dx-t*e.tx)**2+(dz-t*e.tz)**2<=r*r)return l
  }
  if(inside)return l
 }
 return null
}

export function outsideRoof(l,x,z){
 let gap=Infinity,edge
 for(const e of l.edges){
  const dx=x-e.x,dz=z-e.z,t=Math.min(e.length,Math.max(0,dx*e.tx+dz*e.tz))
  const distance=(dx-t*e.tx)**2+(dz-t*e.tz)**2
  if(distance<gap){gap=distance;edge=e}
 }
 return {x:x+edge.tz*.74,z:z-edge.tx*.74}
}

export function lobbyBlocked(x,z,y,r,height,car){
 if(!car&&y>10){
  const roof=towerAt(x,z,Math.max(.18,r))
  if(roof&&y>=roof.h-.08){
   const dx=x-roof.x,dz=z-roof.z
   const u=dx*roof.tx+dz*roof.tz,v=-dx*roof.nx-dz*roof.nz
   if(y<roof.h+3.25&&Math.abs(u)<1.57+r&&Math.abs(v-roof.d+.28)<.31+r)return true
   if(y>=roof.h+.58)return false
   return roof.rails.some(e=>Math.abs((x-e.x)*e.tx+(z-e.z)*e.tz)<e.w/2+r&&
     Math.abs((x-e.x)*e.tz-(z-e.z)*e.tx)<.095+r)
  }
 }
 // Start the exception a little outside the facade. Otherwise a buffered
 // city polygon would leave a paper-thin obstruction across its open door.
 const l=lobbyAt(x,z,Math.max(r,.16)+.001)
 if(!l)return null
 const dx=x-l.x,dz=z-l.z,u=dx*l.tx+dz*l.tz,v=-dx*l.nx-dz*l.nz
 if(car||y+height>LOBBY_CEILING||v<.28+r&&y+height>LOBBY_CLEARANCE)return true
 return l.blocks.some(b=>y<b.h&&Math.abs(u-b.x)<b.w/2+r&&Math.abs(v-b.z)<b.d/2+r)
}
