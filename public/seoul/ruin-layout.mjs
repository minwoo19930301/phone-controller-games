// Fixed level dressing, in the same local X/Z coordinates as the game map.
// Each row holds [x, z, span, optional return]. Positive spans run east to
// west and negative ones run north to south. A signed return folds along Z.
// Broken returns are separate, shorter sections so the inside corner stays open.
import {district} from './drive.mjs'

const groups = [
  // Gate approach. Frame the arch and leave room around the lobby camera.
  ['wall', [
    [-46,48,5],[-24,58,-5],[-14,73,5],[3,84,-4],[14,80,5.5,-4],
    [27,59,-5],[49,54,6,4],[67,91,-5],[10,102,4.5,3.5],[-56,99,5]
  ]],
  ['slab', [
    [-57,62,-4],[-35,88,5],[-11,86,-4],[-3,65,4],[24,94,4],
    [38,78,4],[49,96,-5],[63,65,4.5],[-34,119,-4],[7,115,5.3]
  ]],
  ['barrier', [
    [-45,78,4.2],[28,82,-4],[41,109,4],
    [32.8,124.4,3],[70,114,5.1]
  ]],
  ['wreck', [[-55,88,5.3],[55,80,-5.3],[43,118.5,5.3]]],

  // North lawn and junctions. Bend round the excavation pit and the plantings.
  ['wall', [
    [-59,145,5.8,3.8],[-23,143,5,-3.4],[-6,141,-4.5],
    [4,158,4.8],[-39,173,-5.8],[1,182,5],[-5,201,-6],[13,198,5.5],
    [60,182,4.8,4.5],[3,228,5.8,-3.8],[-33,225,-5]
  ]],
  ['slab', [
    [-41,133,4.8],[65,142,4.2],[17,156,-5],[53,162,-4.5],[-8,168,5.2],
    [21,177,4.5],[-53,198,5.7],[57,198,4.8],[-26,202,5],[11,214,-4.6],[60,229,4.5]
  ]],
  ['barrier', [
    [35,146,4.4],[56,132,-4.5],[26,171,3.8],[37,194,4.8],[47,201,3.7],
    [-37,200,4.6],[21,208,-4.5],[38,222,4]
  ]],
  ['wreck', [[17,143,-5.3],[38,166,-5.3],[-29,181,5.3],[39,209,5.3]]],

  // Long stone walk. Keep the central lane in each stretch of the avenue open.
  ['wall', [
    [-58,238,-5],[-38,252,5.8],[-1,247,4.8],[13,242,4.3],[12,265,-5.5],
    [3,270,5,-3.3],[13,282,4.3,3],[-5,299,5.7,4],[2,315,-4.3],
    [-25,324,5.6],[-5,335,-5.3],[24,332,5.2,-3.2],[59,324,5,4.2],[69,284,-5]
  ]],
  ['slab', [
    [59,249,5],[-49,264,-4.5],[1,260,-5.1],[64,274,-5.5],
    [14,302,4.6],[-34,310,5],[-3,317,4.8],[64,340,-4.8]
  ]],
  ['barrier', [
    [23,236,-5.2],[18,252,4],[37.5,253,3.8],[46,257,3.8],[40,271,-4],
    [22,286,5.5],[55,295,-4.1],[41,308,5],[18,321,4.3],[44,335,-5.2]
  ]],
  ['wreck', [[21,269,-5.3],[40.5,232,-5.3],[-44,297,5.3]]],

  // Statue court and south planting islands.
  ['wall', [
    [-28,354,-5],[-6,358,5.7],[16,380,5,-4.3],[2,396,5.7,-3.2],
    [-29,397,5],[-5,419,-5],[14,419,4.8],[-38,424,-4.7],[0,451,5,4],
    [15,452,4.4],[-26,459,-5.6],[-1,477,-5.4],[17,479,5.2,-3.7]
  ]],
  ['slab', [
    [21,354,-4.8],[64,359,5],[-34,374,-4.2],[60,378,-5],[9,406,-4.8],
    [65,410,5.7],[59,441,-4.1],[-34,447,5],[6,465,5],[69,468,5.8]
  ]],
  ['barrier', [
    [42,353,5.1],[26,372,3.8],[43,390,-5],[28,405,4.5],
    [42,418,4.3],[24,438,-4.7],[29,466,4.2],[48,474,-5]
  ]],
  ['wreck', [[43,368,-5.3],[27,426,5.3]]],

  // South end, fountain edge, and return street.
  ['wall', [
    [23,491,4.6],[18,502,-5.5],[-29,501,5],[5,516,-4.3],
    [16,532,4.9,-3.5],[-24,547,-5],[0,557,5.7],[4,570,-4.8],
    [24,574,5,-3.6],[-27,588,-5],[4,601,5.8,-4.5],[18,609,-4.5],[-9,619,5.6]
  ]],
  ['slab', [
    [-4,496,5],[64,500,-5.5],[-36,525,-4.5],
    [63,551,-4.2],[0,585,4.6],[-14,602,-5.6],
    [58,602,5.1],[-34,622,5.4],[38,632,-5]
  ]],
  ['barrier', [
    [26,515,4.6],[47,516,-4.2],[28,541,4],[46,556,4.8],
    [51,579,-5],[29,602,-5.1],[50,617,5.5]
  ]],
  ['wreck', [[48,494,5.3],[26,557,-5.3]]]
]

export function makeCover(plan, city=district(plan)){
  const cover=[]
  const sizes={wall:[1,2.3],slab:[1.45,1.95],barrier:[.95,1.72],wreck:[2.25,2.25]}
  for(const [kind,rows] of groups)for(const [x,z,span,turn] of rows){
    const [thick,height]=sizes[kind]
    const w=span>0?span:thick,d=span>0?thick:-span
    // Vary the top edge without coupling appearance to match loot or AI seeds.
    const variation=Math.abs(Math.round(x*5+z*3))%5
    const tipped=kind==='wreck'&&[55,43,17,-29,39,40.5,27,48].includes(x)
    const h=kind==='wreck'?(tipped?1.94:height):height+(variation-1)*.1
    if(city.hit(x,z,.45))continue
    cover.push({x,z,w,d,h:+h.toFixed(2),kind,...(tipped?{tipped}:null)})
    if(turn)cover.push({kind,x:x+(w-thick)*.5,z:z+(turn+Math.sign(turn)*thick)*.5,
      w:thick,d:Math.abs(turn),h:+(h-.5).toFixed(2)})
  }
  return cover
}
