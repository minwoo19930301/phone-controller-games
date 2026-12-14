// A cold start, a change in the player list, and a resize must all respect
// the same draw budget. Never populate every offscreen view in one frame.
export function nextFeeds(boxes,cursor,grid,safe){
 const limit=safe?1:grid?3:boxes.length>4?2:1
 const batch=[]
 for(let i=0;i<Math.min(limit,boxes.length);i++)batch.push(boxes[(cursor+i)%boxes.length])
 return batch
}

export function feedSize({width,height},count,grid,safe){
 const limit=safe?760000:grid?2200000:1450000
 const scale=Math.min(grid?1.2:1.3,(grid?800:560)/Math.max(width,height),
   Math.sqrt(limit/(count*width*height)))
 return [Math.max(1,Math.floor(width*scale)),Math.max(1,Math.floor(height*scale))]
}
