// Indices match avatars/catalog.js. All durations use the room clock in seconds.
export const SKILLS=Object.freeze([
  ['bear','곰의 포효','주변 8m 안의 상대를 밀어내요.',0,23,'#ffc272','M12 9a3 3 0 1 0 .01 6A3 3 0 0 0 12 9M6 6Q1 12 6 18M18 6Q23 12 18 18M9 5Q12 2 15 5M9 19Q12 22 15 19'],
  ['monkey','긴팔 낚아채기','앞이 트인 14m 안의 아이템을 최대 3개 끌어와요.',0,18,'#ffd066','M3 14Q3 21 10 21Q17 21 17 14V7M12 10L17 4L22 10M3 3H9V9H3Z'],
  ['turtle','등껍질','4초 동안 상대의 공격과 충돌 피해를 막아요.',4,32,'#58e6af','M2 12L7 4H17L22 12L17 20H7ZM7 4L10 9H14L17 4M2 12H8L10 9M22 12H16L14 9M7 20L10 15H14L17 20M8 12L10 15M16 12L14 15'],
  ['rabbit','깡충 뛰기','앞으로 뛰어 낮은 장애물을 넘어요.',.76,11,'#ffc1ef','M2 18Q12 -7 22 18M15 15L22 18L21 10M3 21H8M16 21H21'],
  ['fox','여우 둔갑','5초 동안 모습을 감추고 발동 자리에 안개를 남겨요.',5,32,'#ff9964','M3 3L9 8H15L21 3L20 15L12 21L4 15ZM7 12L10 14M17 12L14 14M11 18H13'],
  ['panda','대나무 쉼터','나와 주변 10m 안의 팀원이 체력을 한 칸 회복해요.',0,40,'#a8f48c','M12 21V9Q12 3 21 3Q21 13 12 13M12 17Q3 17 3 8Q12 8 12 17M4 4H9M6.5 1.5V6.5'],
  ['penguin','빙판 마법','주변 10m 안의 상대를 4초 동안 느리게 해요.',4,24,'#93dfff','M12 2V22M3 7L21 17M3 17L21 7M9 4L12 7L15 4M9 20L12 17L15 20M4 10L8 10L7 5M17 19L16 14H20'],
  ['owl','밤눈','6초 동안 전방 46m 안의 상대를 벽 너머로 봐요.',6,30,'#c8a3ff','M2 6L12 10L22 6V12Q22 17 16 17L12 21L8 17Q2 17 2 12ZM7 10a2 2 0 1 0 .01 4A2 2 0 0 0 7 10M17 10a2 2 0 1 0 .01 4A2 2 0 0 0 17 10'],
  ['cat','순간 질주','스틱을 살짝 밀어도 3초 동안 전력 질주보다 빨라져요.',3,17,'#78f1ff','M3 5H14L8 12H3M3 19H10L21 7M14 7H21V14M2 16H6'],
  ['dog','냄새 추적','8초 동안 85m 안의 숨은 상대까지 지도에 표시해요.',8,27,'#ffcc78','M4 4L10 7L7 14L3 11ZM20 4L14 7L17 14L21 11ZM7 14V17Q12 23 17 17V14M10 13H14L12 16Z'],
  ['tiger','호랑이 발톱','정면 6m 안의 상대에게 마법으로 한 칸 피해를 줘요.',0,24,'#ff9158','M3 20Q4 8 10 4L5 18ZM9 21Q10 9 16 3L11 19ZM15 20Q16 9 22 4L17 18Z'],
  ['elephant','코끼리 물보라','주변 연막을 걷고 나와 12m 안의 팀원에게 보호막을 줘요.',0,35,'#9fcbff','M12 21Q0 20 12 3Q24 20 12 21ZM3 11L1 7M21 11L23 7M6 7L5 4M18 7L19 4'],
  ['giraffe','높은 시야','9초 동안 높은 곳에서 엄폐물 너머를 둘러봐요.',9,21,'#ffda69','M12 22V4M6 10L12 4L18 10M2 17L6 13M18 13L22 17M3 20H21'],
  ['flamingo','깃털 균형','12초 동안 추락 피해와 밀려남, 감속을 무시해요.',12,25,'#ff95be','M3 21L16 8M7 17Q4 11 12 5Q17 1 22 3Q22 10 17 12H14L15 14Q13 18 7 17']
].map(([id,name,description,duration,cooldown,color,icon])=>Object.freeze({id,name,description,duration,cooldown,color,icon})))

export const ITEMS=Object.freeze({
  cloak:{name:'투명화',description:'7초간 모습을 감춰요. 공격하거나 탈것에 타면 풀려요.',duration:7,color:'#cc9bff',icon:'M3 3L21 21M8 6Q16 3 22 12L19 16M5 8L2 12Q8 21 17 17M10 10A3 3 0 0 0 14 14'},
  scan:{name:'지도 탐지',description:'9초간 110m 안의 상대가 지도에 보여요.',duration:9,color:'#66fbdd',icon:'M12 12L19 5M21 10A9 9 0 1 1 14 3M17 11A5 5 0 1 1 13 7M12 11V13'},
  smoke:{name:'연막',description:'9초간 주변을 연기로 가려요.',duration:9,color:'#a5cdff',icon:'M6 18Q-1 16 4 10Q4 3 11 6Q17 1 19 10Q25 14 19 18ZM7 21H17M7 12Q8 9 11 10'},
  life:{name:'추가 목숨',description:'이번 경기의 부활 기회를 한 번 더 얻어요.',duration:0,color:'#ff729a',icon:'M12 21L3 12Q-1 2 8 4L12 7L16 4Q25 2 21 12ZM12 10V16M9 13H15'}
})
export const isItem=key=>Object.hasOwn(ITEMS,key)
const friend=(a,b)=>a.slot===b.slot||!!a.team&&a.team===b.team
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z,(a.y||0)-(b.y||0))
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
  return friend(viewer,target)||viewer.radar>0&&distance(viewer,target)<=viewer.radar||
    distance(viewer,target)<25&&canSpot(viewer,target,clouds)
}
