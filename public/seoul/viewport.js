// The renderer, HUD and gestures all use the same landscape coordinate space.
// In a portrait-locked browser the complete play surface rotates clockwise.
export const viewport={width:innerWidth,height:innerHeight,rotated:false}

export function syncViewport(player){
 const rotated=player&&innerHeight>innerWidth
 const width=rotated?innerHeight:innerWidth,height=rotated?innerWidth:innerHeight
 const changed=rotated!==viewport.rotated||width!==viewport.width||height!==viewport.height
 Object.assign(viewport,{width,height,rotated})
 const b=document.body
 b.classList.toggle('rotated',rotated)
 b.classList.toggle('landscape',player)
 b.style.setProperty('--sw',width+'px')
 b.style.setProperty('--sh',height+'px')
 return changed
}

export function localDelta(x,y){return viewport.rotated?[y,-x]:[x,y]}
