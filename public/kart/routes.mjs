export const COURSES=[
 {id:'alpine',name:'알프스',title:'ALPINE GP',color:'#ff7047',laps:1},
 {id:'harbor',name:'야간 항구',title:'HARBOR NIGHT',color:'#25dbe8',laps:2},
 {id:'ridge',name:'솔바람 고개',title:'PINE RIDGE',color:'#ffd571',laps:1}
]
// Closed splines start on a flat grid aligned to the existing pit and gantry.
// Resample by arc length to keep all race timing, gates and lap gaps in metres.
const knots={
 harbor:[[0,0],[0,350],[98,495],[474,495],[610,363],[616,85],[450,-30],[280,-55],[218,-211],[377,-315],[626,-328],[706,-508],[545,-625],[112,-614],[-90,-480],[0,-215]],
 ridge:[[0,0],[0,232],[141,381],[320,327],[420,448],[657,491],[788,298],[616,174],[436,191],[325,45],[618,-137],[667,-345],[490,-505],[307,-391],[151,-421],[-55,-328],[0,-155]]
}
export function coursePoints(id,length){
 const way=knots[id],at=i=>way[(way.length+i)%way.length]
 const samples=[]
 let sum=0
 for(let i=0;i<=way.length*120;i++){
  const k=Math.floor(i/120),t=i/120-k
  const [x,y]=[0,1].map(j=>{
   const [a,b,c,d]=[k-1,k,k+1,k+2].map(n=>at(n)[j])
   return b+.5*t*(c-a+t*(2*a-5*b+4*c-d+t*(3*b-3*c+d-a)))
  })
  const prev=samples.at(-1)
  if(prev)sum+=Math.hypot(x-prev.x,y-prev.y)
  samples.push({x,y,sum})
 }
 let i=0
 return Array.from({length:Math.round(length/2)},(_,j)=>{
  const u=j/Math.round(length/2),d=sum*u
  while(samples[i+1].sum<d)i++
  const a=samples[i],b=samples[i+1],t=(d-a.sum)/(b.sum-a.sum)
  const phi=u*2*Math.PI
  const z=id==='ridge'?(1-Math.cos(phi))*(18+9*Math.sin(2*phi)+5*Math.sin(4*phi)):0
  return {x:(a.x+(b.x-a.x)*t)*length/sum,y:(a.y+(b.y-a.y)*t)*length/sum,z,w:id==='harbor'?8.8:8}
 })
}
export function miniMap(points){
 const bounds=k=>{
  const values=points.map(p=>p[k]),min=Math.min(...values),max=Math.max(...values)
  return [(min+max)/2,max-min]
 }
 const [cx,w]=bounds('x'),[cy,h]=bounds('y')
 const scale=Math.min(393/Math.max(w,h),251/Math.min(w,h))
 return p=>h>w?[220-(p.y-cy)*scale,150-(p.x-cx)*scale]:[220+(p.x-cx)*scale,150-(p.y-cy)*scale]
}
