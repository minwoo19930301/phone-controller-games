// Indices match avatars/catalog.js. All durations use the room clock in seconds.
export const SKILLS=Object.freeze([
  ['bear','번쩍 들기','가까운 차나 엄폐물을 들고 다시 누르면 내려놔요. 들 것이 없으면 보호막을 얻어요.',8,22,'#ffc272','M12 9a3 3 0 1 0 .01 6A3 3 0 0 0 12 9M6 6Q1 12 6 18M18 6Q23 12 18 18M9 5Q12 2 15 5M9 19Q12 22 15 19'],
  ['monkey','줄 타기','가로등이나 건물에 줄을 걸고 날아가요. 빈터에서는 앞으로 멀리 뛰어요.',1.05,15,'#ffd066','M3 14Q3 21 10 21Q17 21 17 14V7M12 10L17 4L22 10M3 3H9V9H3Z'],
  ['turtle','회전 등껍질','3.4초간 몸을 보호하며 부딪힌 상대를 튕겨내요.',3.4,23,'#58e6af','M2 12L7 4H17L22 12L17 20H7ZM7 4L10 9H14L17 4M2 12H8L10 9M22 12H16L14 9M7 20L10 15H14L17 20M8 12L10 15M16 12L14 15'],
  ['rabbit','두 번 깡충','점프 중 방향을 바꾸고 한 번 더 뛰어요.',1.5,11,'#ffc1ef','M2 18Q12 -7 22 18M15 15L22 18L21 10M3 21H8M16 21H21'],
  ['fox','여우 둔갑','분신을 달려 보내고 6초간 차나 나무, 쓰레기통으로 변신해요.',6,31,'#ff9964','M3 3L9 8H15L21 3L20 15L12 21L4 15ZM7 12L10 14M17 12L14 14M11 18H13'],
  ['panda','대나무 쉼터','나와 12m 안의 팀원은 체력 한 칸을 회복해요. 체력이 가득 차면 대신 보호막을 얻어요.',0,40,'#a8f48c','M12 21V9Q12 3 21 3Q21 13 12 13M12 17Q3 17 3 8Q12 8 12 17M4 4H9M6.5 1.5V6.5'],
  ['penguin','배로 쌩쌩','배로 미끄러지며 5초 동안 상대만 미끄러지는 얼음길을 만들어요.',2.5,20,'#93dfff','M12 2V22M3 7L21 17M3 17L21 7M9 4L12 7L15 4M9 20L12 17L15 20M4 10L8 10L7 5M17 19L16 14H20'],
  ['owl','밤눈','6초 동안 전방 46m 안의 상대를 벽 너머로 봐요.',6,30,'#c8a3ff','M2 6L12 10L22 6V12Q22 17 16 17L12 21L8 17Q2 17 2 12ZM7 10a2 2 0 1 0 .01 4A2 2 0 0 0 7 10M17 10a2 2 0 1 0 .01 4A2 2 0 0 0 17 10'],
  ['cat','순간 질주','감속과 끌어당김을 풀고 3초간 질주해요. 빙판에서도 미끄러지지 않아요.',3,17,'#78f1ff','M3 5H14L8 12H3M3 19H10L21 7M14 7H21V14M2 16H6'],
  ['dog','발자국 추적','8초간 다른 참가자의 발자국을 따라갈 수 있어요.',8,27,'#ffcc78','M4 4L10 7L7 14L3 11ZM20 4L14 7L17 14L21 11ZM7 14V17Q12 23 17 17V14M10 13H14L12 16Z'],
  ['tiger','호랑이 발톱','정면 6m 안의 상대에게 한 칸 피해를 줘요. 멀리 있으면 앞으로 뛰어들어요.',.4,18,'#ff9158','M3 20Q4 8 10 4L5 18ZM9 21Q10 9 16 3L11 19ZM15 20Q16 9 22 4L17 18Z'],
  ['elephant','코끼리 물보라','주변 연막을 걷고 나와 12m 안의 팀원에게 보호막을 줘요.',0,35,'#9fcbff','M12 21Q0 20 12 3Q24 20 12 21ZM3 11L1 7M21 11L23 7M6 7L5 4M18 7L19 4'],
  ['giraffe','쭉쭉 정찰','9초간 멀리 있는 보급품을 찾아요. 발견한 상대는 6초간 팀 지도에 표시돼요.',9,21,'#ffda69','M12 22V4M6 10L12 4L18 10M2 17L6 13M18 13L22 17M3 20H21'],
  ['flamingo','날개 활공','지상에서 날아올라 스틱으로 짧게 날아요. 옥상에서는 8초 안에 뛰어내리면 멀리 활공해요.',8,23,'#ff95be','M3 21L16 8M7 17Q4 11 12 5Q17 1 22 3Q22 10 17 12H14L15 14Q13 18 7 17']
].map(([id,name,description,duration,cooldown,color,icon])=>Object.freeze({id,name,description,duration,cooldown,color,icon})))

export const ITEMS=Object.freeze({
  cloak:{name:'투명화',description:'7초간 모습을 감춰요. 공격하거나 탈것에 타면 풀려요.',duration:7,color:'#cc9bff',icon:'M3 3L21 21M8 6Q16 3 22 12L19 16M5 8L2 12Q8 21 17 17M10 10A3 3 0 0 0 14 14'},
  scan:{name:'지도 탐지',description:'9초간 110m 안의 상대가 지도에 보여요.',duration:9,color:'#66fbdd',icon:'M12 12L19 5M21 10A9 9 0 1 1 14 3M17 11A5 5 0 1 1 13 7M12 11V13'},
  smoke:{name:'연막',description:'9초간 주변을 연기로 가려요.',duration:9,color:'#a5cdff',icon:'M6 18Q-1 16 4 10Q4 3 11 6Q17 1 19 10Q25 14 19 18ZM7 21H17M7 12Q8 9 11 10'},
  clone:{name:'분신술',description:'나와 똑같은 분신 셋이 7초 동안 흩어져 달려요.',duration:7,color:'#72e5fb',icon:'M8 20V16Q8 12 12 12Q16 12 16 16V20ZM12 5a3 3 0 1 0 .01 6A3 3 0 1 0 12 5M5 9Q0 8 4 4M6 12Q1 12 2 18H5M19 9Q24 8 20 4M18 12Q23 12 22 18H19'},
  box:{name:'상자 변신',description:'10초간 상자로 위장해 천천히 이동해요. 공격하면 풀려요.',duration:10,color:'#f2bd7d',icon:'M3 7L12 3L21 7V17L12 21L3 17ZM3 7L12 11L21 7M12 11V21M8 5L16 9V13'},
  swap:{name:'자리 교환',description:'정면 32m 안에 보이는 상대와 자리를 바꿔요.',duration:0,color:'#59e1bf',icon:'M2 7H21L16 2M22 17H3L8 22'},
  rewind:{name:'되감기',description:'5초 전의 위치와 체력으로 돌아가요.',duration:0,color:'#82bcff',icon:'M3 11A9 9 0 1 1 5 18M3 5V11H9M12 7V13L16 15'},
  balloon:{name:'풍선 비행',description:'풍선에 매달려 날아올라 스틱으로 착지할 곳을 정해요.',duration:0,color:'#ff89ab',icon:'M12 18C1 11 5 2 12 2S23 11 12 18L10 20H14L12 18V22M9 6L8 9'},
  reflect:{name:'반사 방패',description:'3초간 받은 공격을 상대에게 되돌려요.',duration:3,color:'#a7c5ff',icon:'M12 2L21 6Q21 17 12 22Q3 17 3 6ZM8 11H16M12 7L8 11L12 15'},
  magnet:{name:'자석',description:'4초간 16m 안에 보이는 아이템을 끌어와요.',duration:4,color:'#ff7f85',icon:'M3 3H9V14A3 3 0 0 0 15 14V3H21V14A9 9 0 0 1 3 14ZM3 8H9M15 8H21'},
  bubble:{name:'비눗방울',description:'정면 24m 안의 상대를 방울에 가둬 공중에 띄워요.',duration:3,color:'#6ceaff',icon:'M10 7a7 7 0 1 0 .01 14A7 7 0 1 0 10 7M18 2a3 3 0 1 0 .01 6A3 3 0 1 0 18 2M6 14Q6 11 9 11'},
  wall:{name:'즉석 장벽',description:'앞쪽에 12초간 유지되는 엄폐물을 세워요.',duration:0,color:'#ffa178',icon:'M2 5H22V20H2ZM2 10H22M2 15H22M7 5V10M17 5V10M12 10V15M7 15V20M17 15V20'},
  chicken:{name:'닭 변신',description:'정면 24m 안의 상대를 5초 동안 달아날 수만 있는 닭으로 바꿔요.',duration:5,color:'#ffcb63',icon:'M4 20Q2 12 8 9Q5 5 10 6Q11 1 14 5Q20 2 18 8L22 12L17 13Q15 21 4 20ZM13 10V11'},
  portal:{name:'차원문',description:'발밑과 앞쪽에 14초간 누구나 오갈 수 있는 문을 열어요.',duration:0,color:'#a78aff',icon:'M9 3C1 3 1 21 9 21M15 3C23 3 23 21 15 21M6 12H17L13 8M17 12L13 16'},
  pad:{name:'점프대',description:'밟으면 옥상 높이까지 튀어 오르는 발판을 16초간 설치해요.',duration:0,color:'#9ef581',icon:'M2 20H22M4 16L20 13L4 10M6 7L12 2L18 7M12 2V10'},
  taxi:{name:'택시 호출',description:'빈 도로에서 부르면 택시가 근처에 와서 멈춰요.',duration:0,color:'#ffda60',icon:'M3 11L6 6H18L21 11V18H3ZM3 11H21M6 14V15M18 14V15M9 6V3H15V6M6 18V21M18 18V21'},
  log:{name:'바꿔치기',description:'12초 안에 한 번, 맞는 순간 통나무를 남기고 옆으로 피해요.',duration:12,color:'#d29a70',icon:'M5 8L16 3Q22 2 22 12L11 20M6 8Q11 8 11 16Q11 23 5 19Q1 16 2 11Q3 8 6 8M6 13L7 16M11 10L17 7'},
  trap:{name:'가짜 보급품',description:'상대가 주우면 5초간 모두에게 위치가 드러나는 미끼를 놓아요.',duration:0,color:'#ff86c8',icon:'M3 11H21V21H3ZM2 7H22V11H2ZM12 7Q3 6 6 3Q10 0 12 7Q14 0 18 3Q21 6 12 7V21'},
  tiny:{name:'소인화',description:'9초간 키가 ⅓로 줄어 주차된 차 밑도 통과해요.',duration:9,color:'#b1ed97',icon:'M3 3L9 9M3 9H9V3M21 21L15 15M21 15H15V21M12 11V13'},
  giant:{name:'거대화',description:'9초간 몸집이 3배가 되고 걸으며 장애물을 밀어내요.',duration:9,color:'#ff9671',icon:'M9 9L2 2V9M2 2H9M15 15L22 22H15M22 22V15M4 17L7 20M17 4L20 7'},
  recall:{name:'귀환 장치',description:'발밑에 표식을 남기고 10초 안에 다시 누르면 돌아와요.',duration:10,color:'#5bd9e7',icon:'M12 21C11 19 4 13 4 9A8 8 0 0 1 20 9C20 13 13 19 12 21ZM12 6a3 3 0 1 0 .01 6A3 3 0 0 0 12 6'},
  bees:{name:'벌떼',description:'주변 16m 안에 보이는 상대의 시야를 5초간 방해해요.',duration:5,color:'#ffcf52',icon:'M4 14Q4 9 12 9Q20 9 20 14Q20 20 12 20Q4 20 4 14M9 10V19M14 10V19M12 9C2 9 6 -3 12 9C18 -3 22 9 12 9M20 14H23'},
  lucky:{name:'럭키박스',description:'서로 어울리는 무작위 특수 효과 두 가지가 동시에 발동해요.',duration:0,color:'#ff9cef',icon:'M4 3H20L21 20H3ZM7 7V8M17 7V8M12 11V12M7 16V17M17 16V17'},
  life:{name:'추가 목숨',description:'이번 경기의 부활 기회를 한 번 더 얻어요.',duration:0,color:'#ff729a',icon:'M12 21L3 12Q-1 2 8 4L12 7L16 4Q25 2 21 12ZM12 10V16M9 13H15'}
})
export const isItem=key=>Object.hasOwn(ITEMS,key)
const friend=(a,b)=>a.slot===b.slot||!!a.team&&a.team===b.team
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z,(a.y||0)-(b.y||0))
export const SCOUT=Object.freeze({range:135,arc:Math.PI/4,memory:6})
// These are last observations, never a lookup of the rival's current position.
export function scoutMarks(viewer,players){
  if(!viewer)return []
  const marks=[]
  for(const owner of players){
    if(!owner.scouted?.length||!friend(viewer,owner))continue
    for(const mark of owner.scouted)marks.push(mark)
  }
  return marks
}
export function inSmoke(a,b,clouds){
  if(!clouds?.length||distance(a,b)<1.8)return false
  const dx=b.x-a.x,dz=b.z-a.z
  return clouds.some(s=>{
    const t=Math.max(0,Math.min(1,((s.x-a.x)*dx+(s.z-a.z)*dz)/(dx*dx+dz*dz||1)))
    const h=(a.y||0)*(1-t)+(b.y||0)*t-s.y
    return h<4.7&&h> -1.6&&Math.hypot(a.x+dx*t-s.x,a.z+dz*t-s.z)<s.r
  })
}
export function canSpot(viewer,target,clouds){
  return !viewer||!target||friend(viewer,target)||(!target.cloaked&&!inSmoke(viewer,target,clouds))
}
export function seesThrough(viewer,target){
  if(!viewer?.sight||!target?.alive||target.cloaked||friend(viewer,target)||distance(viewer,target)>viewer.sight)return false
  const dx=target.x-viewer.x,dz=target.z-viewer.z
  return dx*Math.sin(viewer.a)-dz*Math.cos(viewer.a)>=.46*Math.hypot(dx,dz)
}
export function showsOnMap(viewer,target,clouds){
  if(!target.alive)return false
  // Proximity alone never gives a live map position. Scout snapshots are separate.
  return target.marked>0||friend(viewer,target)||viewer.radar>0&&distance(viewer,target)<=viewer.radar
}
