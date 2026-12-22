// 폰에서 적은 이름(있을 때만). 서버 'players' 명단으로 채우고, 없으면 'n P' 자리 이름을 씁니다.
const custom=new Map()
export function setNames(players){
 custom.clear()
 for(const p of players||[])if(p.custom)custom.set(p.slot,p.name)
}
export const seatName=n=>custom.get(n)||n+'P'
export const shortName=(n,max=6)=>{const s=seatName(n);return s.length>max?s.slice(0,max)+'…':s}
