// A ring of non-overlapping viewports around the shared broadcast camera.
// Coordinates, dimensions and the previous layout are all in CSS pixels.
const clamp=(x,low,high)=>Math.max(low,Math.min(x,high))

function ports(width,height,count){
 const top=width>1130?64:width>760&&height>560?106:86
 const bottom=32,space=height-top-bottom
 const inset=56 // The sound control sits above the credits at bottom right.
 const crowded=count>14
 const gap=crowded?clamp(Math.round(Math.min(width,height)*.007),2,9):clamp(Math.round(Math.min(width,height)*.012),4,22)
 const ratio=1.65
 const scale=.205-.045*clamp((count-2)/8,0,1)
 const target=Math.min(width*.27,Math.max(20,height*.45-top)*ratio,Math.sqrt(width*height*16/9)*scale)
 // Try a small set of layouts. Tall displays can fit extra feeds down each
 // side. Short, wide displays need longer rows above and below the action.
 let best=-Infinity,columns,rows,w,h
 // Above the original 14-seat layout, try every split of the required
 // perimeter between rows and columns. More ports would only shrink tiles.
 const pairs=Math.ceil((count+2)/2)
 function consider(x,y){
  // Two spare ports let us avoid covering players at the edge of the frame.
  if(x+y<pairs)return
  const size=Math.min(target,(width-2*inset-(x-1)*gap)/x,ratio*(space-(y+1)*gap)/(y+2))
  const score=crowded?size:size*(1-.024*Math.abs(3-x)-.019*Math.abs(3-y))
  if(score>best){
   best=score;columns=x;rows=y
   w=Math.max(1,Math.floor(size));h=Math.max(1,Math.floor(size/ratio))
   if(crowded)w=Math.min(w,Math.floor(h*1.7))
  }
 }
 if(crowded){
  for(let x=1;x<pairs;x++)consider(x,pairs-x)
 }else{
  for(let x=1;x<=5;x++)for(let y=1;y<=4;y++)consider(x,y)
 }
 const result=[]
 function add(edge,x,y){
  result.push({edge,x:Math.round(x),y:Math.round(y),width:w,height:h})
 }
 // Span the projected play area while keeping the corner controls uncovered.
 const sx=Math.min(1.27*w,(width-2*inset-w)/Math.max(1,columns-1))
 const sy=Math.min(1.33*h,(space-3*h-2*gap)/Math.max(1,rows-1))
 for(let i=0;i<columns;i++){
  const x=(width-w+(2*i-columns+1)*sx)/2
  add('top',x,top)
  add('bottom',x,height-bottom-h)
 }
 const margin=clamp(Math.round(width*.016),6,48)
 for(let i=0;i<rows;i++){
  const y=top+(space-h+(2*i-rows+1)*sy)/2
  add('left',margin,y)
  add('right',width-margin-w,y)
 }
 return result
}

// Minimum-total-length assignment (rectangular Hungarian algorithm). An
// intersecting pair of straight lines can usually be shortened by swapping
// their ends. Solving jointly also avoids pushing the final player far away.
function assign(cost){
 const n=cost.length,m=cost[0].length
 const u=new Float64Array(n+1),v=new Float64Array(m+1)
 const owner=new Int32Array(m+1),via=new Int32Array(m+1)
 const distance=new Float64Array(m+1),used=new Uint8Array(m+1)
 for(let i=1;i<=n;i++){
  owner[0]=i;distance.fill(Infinity);used.fill(0)
  let j=0
  do{
   used[j]=1
   const a=owner[j]
   let delta=Infinity,next=0
   for(let b=1;b<=m;b++)if(!used[b]){
    const d=cost[a-1][b-1]-u[a]-v[b]
    if(d<distance[b]){distance[b]=d;via[b]=j}
    if(distance[b]<delta){delta=distance[b];next=b}
   }
   for(let b=0;b<=m;b++){
    if(used[b]){u[owner[b]]+=delta;v[b]-=delta}
    else distance[b]-=delta
   }
   j=next
  }while(owner[j])
  while(j){owner[j]=owner[via[j]];j=via[j]}
 }
 const indices=new Array(n)
 for(let j=1;j<=m;j++)if(owner[j])indices[owner[j]-1]=j-1
 return indices
}

export function placeBalloons({width,height,players,previous=[]}){
 if(!players.length||!(width>0&&height>0))return []
 const candidates=ports(width,height,players.length)
 const anchors=players.map(p=>({
  slot:p.slot,
  x:Number.isFinite(p.x)?clamp(p.x,0,width):width*.5,
  y:Number.isFinite(p.y)?clamp(p.y,0,height):height*.5
 })).sort((a,b)=>a.slot-b.slot)
 // Occluding any participant is expensive. A small reward for keeping the
 // last port prevents camera shake from constantly shuffling close calls.
 const covered=candidates.map(b=>anchors.some(p=>
  p.x>b.x-10&&p.x<b.x+b.width+10&&p.y>b.y-10&&p.y<b.y+b.height+10
 ))
 const cost=anchors.map(p=>{
  const last=previous.find(b=>b.slot===p.slot)
  return candidates.map((b,i)=>{
   const {x,y,width:w,height:h,edge}=b
   const tx=edge==='left'?x+w:edge==='right'?x:clamp(p.x,x+w*.18,x+w*.82)
   const ty=edge==='top'?y+h:edge==='bottom'?y:clamp(p.y,y+h*.18,y+h*.82)
   const keep=last?.edge===edge&&last.x===x&&last.y===y
   return Math.hypot(p.x-tx,p.y-ty)+(covered[i]?w:0)-(keep?w*.17:0)
  })
 })
 return assign(cost).map((port,i)=>({slot:anchors[i].slot,...candidates[port]}))
}
