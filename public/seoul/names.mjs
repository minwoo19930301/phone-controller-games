// 폰에서 적은 이름(있을 때만). 서버 'players' 명단으로 채우고, 없으면 'n P' 자리 이름을 씁니다.
const custom=new Map()
export function setNames(players){
 custom.clear()
 for(const p of players||[])if(p.custom)custom.set(p.slot,p.name)
}
export const seatName=n=>custom.get(n)||n+'P'
export const shortName=(n,max=6)=>{
 const s=seatName(n)
 if(s.length<=max)return s
 const chars=Array.from(s)
 return chars.length>max?chars.slice(0,max).join('')+'…':s
}
// Keep the number visible even when two players use the same name or animal.
export const seatCode=p=>p.team?p.team+p.slot:p.slot+'P'
export function seatLabel(p,max=12){
 const code=seatCode(p)
 if(p.bot)return code+' · AI'
 return custom.has(p.slot)?code+' · '+shortName(p.slot,max):code
}
