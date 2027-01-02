import {seatLabel} from './names.mjs'

// Ranks and ties come from the room. In team play show the winning side
// together, then each side's contributors, including eliminated teammates.
export function standings(s,slot=0){
 const ordered=s.players.slice()
 const winner=ordered.find(p=>p.slot===s.winner)
 // A phone that is still choosing an avatar when a match ends may share
 // its reserved seat number with an AI it never took over.
 const own=ordered.find(p=>p.slot===slot&&!p.bot)
 const stats=[]
 if(s.teams){
  const sides=s.winnerTeam==='B'?['B','A']:['A','B']
  ordered.sort((a,b)=>sides.indexOf(a.team)-sides.indexOf(b.team)||b.kills-a.kills||b.hp-a.hp||a.slot-b.slot)
  for(const team of sides){
   const members=ordered.filter(p=>p.team===team)
   stats.push({team,alive:members.filter(p=>p.alive).length,kills:members.reduce((sum,p)=>sum+p.kills,0)})
  }
 }else ordered.sort((a,b)=>(a.rank||Infinity)-(b.rank||Infinity)||a.slot-b.slot)
 const title=s.teams?(s.winnerTeam?s.winnerTeam+'팀 승리':'무승부'):
  winner?seatLabel(winner)+(s.time>=300?'  판정승':'  최후의 생존자'):s.time>=300?'무승부':'경기 종료'
 const won=p=>s.teams?!!s.winnerTeam&&s.winnerTeam===p.team:p.slot===s.winner
 return {ordered,title,own,stats,won}
}
