// The map, avatar decoders and procedural meshes run concurrently. Count
// finished tasks, not network bytes or time. Leave the final step for a draw.
export function sceneProgress(total,report){
 let map=0,cast=0,props=false,stage=0
 function update(){
  const percent=10+Math.round(24*map+46*cast/total+6*Number(props)+10*stage)
  const label=map<.6?'광화문 지도 불러오는 중':map<1?'건물과 조명 준비 중':
   cast<total?'캐릭터 불러오는 중':!props?'장비 준비 중':'경기장 준비 중'
  report(percent,label,'지도 '+Math.round(map*100)+'%　·　캐릭터 '+cast+' / '+total)
 }
 return {
  map(fraction){map=fraction;update()},
  avatar(){cast++;update()},
  props(){props=true;update()},
  stage(fraction){stage=fraction;update()}
 }
}

// Give the browser a paint between expensive scene construction steps.
// Timers also allow a covered tab to keep loading.
export function paint(){
 if(typeof requestAnimationFrame==='undefined'||document.hidden)return Promise.resolve()
 return new Promise(resolve=>{
  const fallback=setTimeout(resolve,100)
  requestAnimationFrame(()=>{clearTimeout(fallback);setTimeout(resolve,0)})
 })
}
