// A cold start, a change in the player list, and a resize must all respect
// the same draw budget. Never populate every offscreen view in one frame.
export function nextFeeds(boxes,cursor,grid,safe){
 const limit=safe?1:grid?3:boxes.length>4?2:1
 const batch=[]
 for(let i=0;i<Math.min(limit,boxes.length);i++)batch.push(boxes[(cursor+i)%boxes.length])
 return batch
}

// With 50 feeds a full pass can take 25 frames. Give the camera being
// followed one of the existing two draws, at most every fifth frame.
// Advance past only the ordinary draws, so nobody loses their turn.
export function broadcastBatch(boxes,cursor,grid,safe,selected,frame){
 const batch=nextFeeds(boxes,cursor,grid,safe)
 let used=batch.length
 if(selected&&!grid&&!safe&&boxes.length>14&&frame%5===0&&!batch.some(b=>b.slot===selected)){
  const priority=boxes.find(b=>b.slot===selected)
  if(priority)batch[--used]=priority
 }
 return {batch,cursor:boxes.length?(cursor+used)%boxes.length:0}
}

// The automatic director cuts at its usual interval. A live exchange in
// this packet takes precedence over an idle player. Manual cycling passes
// no events and always moves one seat forward.
export function nextCameraSlot(players,current,effects=[]){
 const live=players.filter(p=>p.alive)
 if(!live.length)return null
 const index=live.findIndex(p=>p.slot===current)
 let next=live[(index+1)%live.length].slot,score=0
 for(const e of effects){
  if(!e.target||e.slot===e.target||e.slot===current)continue
  const actor=live.find(p=>p.slot===e.slot)
  if(!actor)continue
  const action=(e.type==='down'?6:e.headshot?4:2)+(actor.bot?0:1)
  if(action>=score){next=e.slot;score=action}
 }
 return next
}

export function feedSize({width,height},count,grid,safe){
 const limit=safe?760000:grid?2200000:1450000
 const scale=Math.min(grid?1.2:1.3,(grid?800:560)/Math.max(width,height),
   Math.sqrt(limit/(count*width*height)))
 return [Math.max(1,Math.floor(width*scale)),Math.max(1,Math.floor(height*scale))]
}

// Evenly distribute extra seats among the rows, so the final few players
// don't get distorted, full-width feeds. Round shared edges just once.
export function denseGrid(players,width,height,top,bottom){
 const count=players.length,space=Math.max(1,height-top-bottom)
 const rows=Math.max(1,Math.min(count,Math.round(Math.sqrt(count*space*1.6/width))))
 const cells=[]
 for(let row=0;row<rows;row++){
  const first=Math.round(row*count/rows),cols=Math.round((row+1)*count/rows)-first
  const y=top+Math.round(row*space/rows),h=top+Math.round((row+1)*space/rows)-y
  for(let col=0;col<cols;col++){
   const x=Math.round(col*width/cols)
   cells.push({slot:players[first+col].slot,x,y,width:Math.round((col+1)*width/cols)-x,height:h})
  }
 }
 return cells
}
