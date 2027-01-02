import {PLAYER_COLORS} from '../common/settings.js'
export const $=id=>document.getElementById(id)
export const colors=['#ff665b','#4db9ff','#ffd445','#6bdf70','#c29afa','#ff8bb8','#30e0ce','#ff993e','#b8f53c','#eeeef4','#88a5ff','#ff965f','#78edbd','#ff77a1']
for (let slot=colors.length+1; PLAYER_COLORS[slot]; slot++) colors.push(PLAYER_COLORS[slot])
export const gear={
 spark:['불꽃 분사기','#ff8040','M13 2C14 9 6 8 9 14L5 11C0 23 20 26 20 14C20 9 16 6 13 2Z M12 20Q9 17 13 13Q17 18 12 20'],
 prism:['빛의 석궁','#db9bff','M5 19L19 5M11 3Q20 4 21 13M11 3L9 15L21 13M8 19L5 16'],
 pulse:['파동구','#63e7ff','M7 4Q-1 12 7 20M17 4Q25 12 17 20M8 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0'],
 frost:['서리 고리','#a0b6ff','M12 2V22M3 7L21 17M21 7L3 17M8 4L12 7L16 4M8 20L12 17L16 20'],
 arc:['번개 부채','#ffe54e','M12 21L2 9Q12-2 22 9L12 21M12 21L7 6M12 21L17 6M12 17L14 10H10L13 3'],
 gravity:['중력 구슬','#a18aff','M5 12a7 7 0 1 0 14 0a7 7 0 1 0-14 0M2 17Q3 12 17 7Q27 4 19 12Q8 21 2 17Z'],
 star:['별빛 왕관','#ff86ca','M3 8L8 13L12 4L16 13L21 8L19 18H5ZM6 21H18M3 4V5M21 4V5'],
 aurora:['극광 저격기','#60ebff','M12 2V7M12 17V22M2 12H7M17 12H22M4 12a8 8 0 1 0 16 0a8 8 0 1 0-16 0M11 12L12 10L13 12L12 14Z'],
 bloom:['생명 연꽃','#67f3a1','M12 20Q1 20 2 10Q12 11 12 20Q23 20 22 10Q12 11 12 20ZM8 12Q7 7 12 3Q17 7 16 12M12 20V15'],
 heal:['힐팩','#60faac','M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z'],
 none:['맨손','#ffffff','M5 15V6a1.5 1.5 0 0 1 3 0V12V4a1.5 1.5 0 0 1 3 0V12V3a1.5 1.5 0 0 1 3 0V12V5a1.5 1.5 0 0 1 3 0V14L19 11Q22 10 21 13L18 19Q12 26 5 16Z']
}
const paths={
 punch:'M5 13V7a2 2 0 0 1 4 0V5a2 2 0 0 1 4 0V6a2 2 0 0 1 4 0V8a2 2 0 0 1 4 0V14L17 19V22H8V19L3 14V11Q3 9 5 9H12Q13 13 8 13M9 7V9M13 5V9M17 6V10',
 full:'M3 9V3H9M15 3H21V9M3 15V21H9M15 21H21V15',
 reload:'M4 10A8 8 0 1 1 5 16M4 4V10H10M12 8V12L15 14',
 lift:'M3 21V3H21V21ZM7 10L12 6L17 10M7 14L12 18L17 14',
 grab:'M3 10L12 5L21 10V19L12 23L3 19ZM3 10L12 15L21 10M12 15V23M9 2L12 5L15 2',
 car:'M3 11L6 5H18L21 11V19H18V17H6V19H3ZM3 11H21M6 14H8M16 14H18',
 aim:'M3 8V3H8M16 3H21V8M21 16V21H16M8 21H3V16M7 12a5 5 0 1 0 10 0a5 5 0 1 0-10 0M11.5 12h1',
 fire:'M12 1V6M12 18V23M1 12H6M18 12H23M4 12a8 8 0 1 0 16 0a8 8 0 1 0-16 0M11 12h2',
 grid:'M3 3H10V10H3ZM14 3H21V10H14ZM3 14H10V21H3ZM14 14H21V21H14Z',
 drone:'M2 8L9 4L15 7L22 3V17L15 21L9 18L2 22ZM9 4V18M15 7V21',
 broadcast:'M3 4H21V16H13L8 21V16H3ZM10 8L15 10L10 12Z',
 live:'M3 5H21V18H3ZM8 21H16M10 9L15 11.5L10 14Z',
 sun:'M7 12a5 5 0 1 0 10 0a5 5 0 1 0-10 0M12 2V4M2 12H4M12 20V22M20 12H22M4 4L6 6M18 18L20 20M4 20L6 18M18 6L20 4',
 back:'M9 4L2 11L9 18M2 11H16Q22 11 21 18',
 close:'M5 5L19 19M5 19L19 5', next:'M8 4L16 12L8 20',
 camera:'M2 6H16V18H2ZM16 10L22 7V17L16 14'
}
export const glyph=path=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+path+'"/></svg>'
export const icon=id=>glyph(paths[id]||gear[id]?.[2])
const abilityButton=(id,key)=>'<button type="button" id="'+id+'" aria-keyshortcuts="'+key+'"><kbd>'+key+'</kbd><i></i><b></b><span></span><small hidden></small></button>'
export function mount(phone){
 document.body.classList.toggle('phone',phone)
 document.body.insertAdjacentHTML('beforeend',`
 <section id="lobby">
  <article>
   <div class="kicker"><i></i> GWANGHWAMUN &nbsp; / &nbsp; SEOUL</div>
   <h1>광화문<br><em>배틀로얄</em></h1>
   <p id="intro">${phone?'왼쪽 아래 스틱으로 이동하고<br>빈 곳을 쓸어 시점을 돌리세요.':'광장 곳곳에서 장비를 모으고<br>무너진 벽 뒤에 숨어 끝까지 살아남으세요.'}</p>
   ${phone?`<div id="skillPreview" hidden aria-live="polite">
    <i id="skillIcon"></i><b id="skillName"></b><span id="skillTiming"></span><span id="skillDescription"></span>
   </div>`:''}
   <div id="load"><span id="loadLabel">광장을 불러오고 있어요</span> <progress max="1" value=".01"></progress></div>
   <div id="joinLine" hidden><span id="count"></span><span id="wait"></span><span id="teamBadge" aria-live="polite" hidden></span></div>
   <div id="runners"></div>
   <div id="choice" hidden>
    ${phone?'<button class="primary" id="ready" aria-pressed="false" disabled>준비하기</button>':`
    <button class="primary" id="start" disabled>경기 시작 ${icon('next')}</button>
    <button id="teams" type="button" aria-pressed="false" title="개인전과 팀전 전환"><span>개인전</span><span>A/B 팀전</span></button>
    <div id="botSettings">
     <button id="bots" type="button" aria-controls="difficulty" aria-pressed="true">AI 켜짐</button>
     <select id="difficulty" aria-label="AI 난이도" title="AI 난이도" hidden>
      <option value="easy">쉬움</option><option value="normal" selected>보통</option><option value="hard">어려움</option>
     </select>
    </div>`}
   </div>
   <p id="joinInfo"></p>
   <button id="tutorial">조작법과 경기 규칙 ↗</button>
  </article>
  ${phone?`<div id="cast" hidden role="group" aria-label="캐릭터 선택">
   <button id="prevHood" aria-label="이전 캐릭터">${icon('next')}</button>
   <div aria-live="polite"><small id="hoodIndex"></small><b id="hoodName"></b></div>
   <button id="nextHood" aria-label="다음 캐릭터">${icon('next')}</button>
  </div>`:'<div id="lineup" aria-label="준비한 선수"></div>'}
  <aside id="join" ${phone?'hidden':''}>
   <div id="paper"><img alt="참가 QR 코드" id="qr"><b id="code">----</b></div>
   <div><strong>휴대폰으로 참가</strong><div>QR을 찍으면 내 시점으로<br>플레이할 수 있어요.</div><small>1–50 PLAYERS</small></div>
  </aside>
 </section>
 <section id="hud" hidden>
  ${phone?'':`<aside id="joinLive" hidden>
   <button id="invite" type="button" aria-expanded="false" aria-controls="liveCard"><span>QR 참가</span> <b id="spots"></b></button>
   <div id="liveCard" hidden><button id="expandQR" type="button" aria-pressed="false" aria-label="참가 QR 크게 보기" title="참가 QR 크게 보기" disabled><img id="liveQR" alt="경기 중 참가 QR 코드" hidden><strong id="liveCode"></strong></button><span id="liveCost"></span></div>
  </aside>`}
  <div id="scope" hidden aria-hidden="true"><div class="scope-lens">
   <svg viewBox="-100 -100 200 200" fill="none" stroke="currentColor">
    <circle r="97" stroke-width=".55"/><circle r="95" stroke-width="1.5" pathLength="240" stroke-dasharray=".25 3.75"/>
    <g stroke-width=".48"><path d="M-97 0H-4M4 0H97M0 -97V-4M0 4V97"/>
     <path d="M-95 0H-55M55 0H95M0 55V95" stroke-width="1.8"/>
     <path d="M-40 -3V3M-30 -2V2M-20 -3V3M-10 -2V2M10 -2V2M20 -3V3M30 -2V2M40 -3V3M-2 10H2M-3 20H3M-2 30H2M-3 40H3"/>
    </g>
    <g stroke="#61eaff" stroke-width="1"><path d="M-18 -91Q0 -94 18 -91M-18 91Q0 94 18 91"/><circle r="2.5" stroke-width=".35"/></g>
   </svg>
   <b>4×</b><i id="charge" hidden></i>
  </div></div>
  <div id="danger" hidden aria-hidden="true"></div><div id="damage"></div><div id="damageRing" hidden aria-hidden="true"></div><div id="cells"></div>
  <div id="air" hidden>
   <svg id="wires" aria-hidden="true"></svg><div id="bubbles"></div>
   <div id="tracked" hidden>
    <div><b id="trackName"></b><span id="trackDetail"></span></div>
    <span id="trackHP"></span><span id="trackKO"></span>
    <button id="trackView" type="button">${icon('camera')} 선수 시점</button>
    <button id="trackBack" type="button" aria-label="전체 중계로 돌아가기" title="전체 중계로 돌아가기">${icon('close')}</button>
   </div>
   <button id="extras" aria-pressed="false" hidden>AI 시점</button>
  </div>
  <div id="cameraHelp" role="status" hidden>
   <span class="flying"><strong><kbd>Esc</kbd> 마우스 해제</strong><span>마우스 회전</span><span>WASD 이동</span><span>Q · E 높이</span><span>휠 앞뒤 이동</span><span>Shift 가속</span></span>
   <span class="paused"><strong>시점 고정</strong><span>경기장 클릭 또는 <kbd>=</kbd> 자유 중계 재개</span></span>
  </div>
  <header id="score"><span id="live"><i></i> LIVE</span><button id="chooseSeat" type="button" disabled aria-controls="seatMenu" aria-expanded="false"><b id="standing">–</b><span id="total">/ – 생존</span></button><time id="timer">00:00</time><span id="stage"></span><span id="field"></span><span id="teamScore" hidden><b class="sideA"></b><b class="sideB"></b></span></header>
  <div id="cityEvent" hidden></div>
  <nav id="switch" hidden>
   <button id="broadcast">${icon('broadcast')}현장 중계</button><button id="solo" hidden>${icon('camera')}직접 플레이</button><button id="director">${icon('live')}자동 추적</button><button id="grid">${icon('grid')}분할</button><button id="drone" title="전경 (−)">${icon('drone')}전경</button><button id="free" title="자유 중계 (=)">${icon('camera')}자유 중계</button>
  </nav>
  <canvas id="map" width="360" height="360"></canvas>
  <div id="zone" role="timer"></div><div id="feed"></div>
  <div id="readout">
    <div id="identity"><b id="user"></b><span id="floor"></span><span id="kills"></span><span id="armor"></span></div>
    <div id="vitals" class="health-row" aria-label="선수 체력">
     <span class="health-label"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 22 2 12C-4 4 6-2 12 5 18-2 28 4 22 12Z"/></svg>HP</span><b id="amount">5</b>
     <div class="tracks"><i id="hp"></i><i id="shield"></i></div><span id="reserve" hidden></span>
    </div>
    <div id="carVitals" class="health-row" aria-label="차량 내구도" hidden>
     <span class="health-label">${icon('car')}<span id="vehicleLabel">차량</span> HP</span><b id="carAmount">100</b>
     <div class="tracks"><i id="carHP"></i></div>
    </div>
    <div id="kit"><span id="equip"></span><span id="ammo" hidden></span><span id="med"></span></div>
  </div>
  <div id="cross"><i></i></div><div id="hint"></div><div id="toast"></div>
  <div id="clock"></div><div id="warning" role="timer"></div>
  <div id="returning" hidden role="timer">
   <b id="returnSeconds"></b><div><strong>초 뒤 자동 부활</strong><span>체력 5칸 · 맨손 · 3초 보호</span></div>
  </div>
  <div id="controls" hidden>
   <div id="drag"></div>
   <div id="joystick" aria-label="이동 스틱"><span id="gait">이동</span><i></i><div id="knob"></div></div>
   <button id="aim" aria-pressed="false" aria-label="조준">${icon('aim')}<span>조준</span></button>
   <button id="fire">${icon('fire')}<span>발사</span></button>
   <button id="take">${icon('grab')}<span>줍기</span></button>
   <button id="car">${icon('car')}<span>탑승</span></button>
   <button id="heal">${icon('heal')}<span>힐팩</span></button>
   <button id="reload" hidden aria-label="장비 재충전">${icon('reload')}<span>충전</span></button>
   <button id="lift" class="near" hidden aria-label="엘리베이터 이용">${icon('lift')}<span>이동</span></button>
   <button id="cam" aria-label="시점 전환">${icon('camera')}</button>
  </div>
  <div id="watch" hidden><button id="watchSeat" type="button" aria-controls="seatMenu" aria-expanded="false"><span></span></button><button id="cycle">다음 선수 ${icon('next')}</button></div>
  <section id="seatMenu" aria-label="관전할 선수 고르기" hidden>
   <header><b>선수 시점</b><div id="seatTeams"><button data-side="" aria-pressed="true">전체</button><button data-side="A">A팀</button><button data-side="B">B팀</button></div>
    <button id="seatClose" type="button" aria-label="선수 목록 닫기">${icon('close')}</button></header>
   <div id="seatList"></div>
  </section>
  <div id="abilities" hidden role="group" aria-label="동물 고유 능력과 점프">
   ${abilityButton('jump','J')}${abilityButton('skill','X')}
  </div>
  <footer id="ribbon" hidden></footer>
  <div id="keys">WASD 이동　 Z 걷기　 Shift 질주　 Q 조준　 Space 발사　 E 줍기　 X 고유 능력　 R 충전　 V 엘리베이터　 H 힐팩　 F 승하차　 C 시점</div>
 </section>
 <nav id="tools">
  ${phone?'<button id="saving" aria-controls="qualityOptions" aria-expanded="false">화질 자동</button><div id="qualityOptions" role="group" aria-label="화질 선택" hidden><button data-quality="auto">자동</button><button data-quality="high">고화질</button><button data-quality="saving">절약</button></div>':''}
  <button id="day" title="조명 전환 (L)">${icon('sun')}<span>오후</span></button>
  <button id="help" aria-label="조작법">?</button>
  <button id="full" aria-label="전체 화면">${icon('full')}</button>
  <button id="home" title="대기실로 돌아가기" hidden>${icon('back')}</button>
 </nav>
 <section class="modal" id="end" hidden>
  <article><div class="kicker">FINAL &nbsp; / &nbsp; GWANGHWAMUN</div>
  <h2 id="champ">경기 종료</h2><div id="teamTotals" hidden></div>
  ${phone?'<div id="myResult" hidden></div>':'<div id="ranking"></div><button id="leave" class="primary">대기실로 돌아가기</button>'}<p id="after"></p></article>
 </section>
 <section class="modal" id="manual" hidden>
  <article><button id="close" aria-label="닫기">${icon('close')}</button>
   <h2>광장에서 살아남기</h2>
   ${phone?'<p>오른쪽 위 화질 버튼에서 선택하세요. <b>자동</b>은 기기 성능에 맞춰 해상도를 조절해요. 선명하게 보려면 <b>고화질</b>, 폰이 뜨겁거나 화면이 끊기면 <b>절약</b>을 선택하세요.</p>':''}
   <p>휴대폰에서 캐릭터를 고르고 준비를 누르세요. 전원이 준비되면 메인 화면에서만 경기를 시작할 수 있어요.</p>
   <p>메인 화면에서 개인전과 A/B 팀전을 전환해요. 팀전에서는 참가자를 두 팀에 고르게 배정해요. 준비한 뒤에도 내 팀이 달라질 수 있으니 화면에서 팀 색과 글자를 확인하세요.</p>
   <p>최대 50명까지 함께하고 같은 동물을 골라도 돼요. AI가 켜져 있으면 14명까지 빈자리를 채워요. 경기 중에도 큰 화면의 QR로 들어와 캐릭터를 고르고 준비하면 바로 참가해요. 시작 후 1분마다 처음 받는 HP가 한 칸씩 줄어 최소 2칸으로 시작해요. 힐팩으로 5칸까지 채울 수 있어요.</p>
   <p><b>1단계 탐색</b>에서 장비와 힐팩을 찾으세요. 경기 시작 55초 후에는 <b>2단계 재보급</b>이 시작되고, 100초가 지나면 <b>3단계 폭격</b>이 시작돼요.</p>
   <p>같은 팀은 화면 밖에서도 방향이 표시돼요. 상대를 조준하면 시야 안에 있는 동안 최대 3초간 적 표시가 떠요. 몸을 숨기면 표시가 사라져요.</p>
   <p>동물마다 <b>고유 능력</b>이 하나씩 있어요. 캐릭터를 고를 때 효과와 재사용 시간을 확인하세요. 경기 중에는 휴대폰 오른쪽의 능력 버튼이나 X 키를 누르세요. 재사용 시간이 지나면 다시 쓸 수 있어요. 차량이나 엘리베이터에 타고 있을 때와 추락 중에는 능력을 쓸 수 없어요.</p>
   <p>경기 시작 20초 후부터 60초마다 도시 이벤트가 바뀌어요. 시작 5초 전 예고가 뜨고 20초간 이어져요. <b>점프</b> 버튼이나 J 키로 언제든 뛸 수 있어요. 달의 중력에서는 더 높이 뛰어요. 현상금 대상은 미니맵에 금색으로 표시돼요. 풍선 축제 때는 하늘에서 힐팩이 내려와요.</p>
   <p>맨손일 때는 가까운 상대를 향해 <b>주먹</b> 버튼이나 스페이스바를 누르세요. 장비와 힐팩은 가까이 가면 자동으로 주워요. 다른 장비로 바꾸려면 줍기를 누르세요. 오른쪽에서 조준을 누르면 시야가 확대돼요. 발사 버튼을 눌러 쏘고, 누른 채로 밀어 방향을 조절하세요. 조준을 다시 누르면 원래 시점으로 돌아가요. 부서진 벽과 버려진 차량 뒤에 숨을 수 있어요.</p>
   <div class="gear-guide">${['spark','prism','pulse','frost','arc','gravity','star','bloom','aurora'].map((id,i)=>`<span style="color:${gear[id][1]}">${icon(id)} ${gear[id][0]} <small>${['연속 불꽃','긴 사거리','에너지 파동','주변 감속','연쇄 번개','주변을 한곳으로','부채꼴 별빛','체력 흡수','4배 확대'][i]}</small></span>`).join('')}</div>
   <p>미니맵의 삼각형은 위층이나 아래층에 있는 대상을 가리켜요. 장비 옆 숫자는 지금 쓸 수 있는 횟수와 예비 횟수예요. 다 쓰면 예비분으로 자동 충전해요. 예비분까지 다 쓰면 새 장비를 찾아보세요. 입구 표시를 따라 건물에 들어가면 엘리베이터에서 옥상과 1층을 오갈 수 있어요.</p>
   <p>출발 지점 근처와 건물 1층, 옥상 등 30곳에 장비가 있어요. 20초마다 최대 3개씩 보충돼요. 첫 장비 중 하나는 극광 저격기예요. 누군가 처음 주우면 35초 뒤 다른 곳에 한 번 더 나타나요. 조준하면 4배로 확대돼요.</p>
   <p><b>첫 폭격은 경기 시작 100초 뒤예요.</b> 6초 전부터 미니맵에 빨간 원이 나타나요. 원 안에 있다면 화살표를 따라 밖으로 이동하세요. 건물 붕괴 경보가 뜨면 즉시 건물에서 나오세요. 5분이 되면 생존 인원, KO 수, 남은 체력 순으로 승부를 가려요. 모두 같으면 무승부예요.</p>
   <p>체력은 5칸이고 힐팩 하나로 한 칸을 회복해요. 붉은 테두리와 화살표가 피해를 받은 방향을 알려 줘요. 위는 앞, 아래는 뒤예요.</p>
   <p><b>부활 기회는 한 번이에요.</b> 쓰러지면 5초 뒤 맨손으로 체력 5칸을 채워 돌아오고 3초간 보호받아요. 기회를 다 쓰고 쓰러지면 다른 선수를 관전해요. AI는 부활하지 않아요.</p>
   <p>선수가 쓰러진 자리에도 장비나 힐팩이 남아요.</p>
   <p>멈춰 있는 차량에 가까이 가면 다른 선수가 탄 차도 빼앗을 수 있어요.</p>
   <p>차에 타면 내 HP 아래에 차량 HP가 표시돼요. 빠르게 달리는 차와 부딪히면 선수와 차량 모두 피해를 입어요. 차량 HP가 0이 되면 자동으로 내리고 차는 폭발해 잔해로 남아요.</p>
   <dl><dt>휴대폰</dt><dd>가로로 들고 빈 곳을 쓸어 시점을 돌려요. 왼쪽 아래 스틱을 살짝 밀면 걷고, 중간은 조깅, 끝까지 밀면 전력 질주해요.</dd>
   <dt>중계 화면</dt><dd>1~9 및 0으로 1~10번 선수를 따라가요. 11~50번은 숫자 두 자리를 이어서 누르세요. −는 전경, =는 자유 중계예요. 자유 중계에서는 마우스를 움직여 방향을 바꾸고 WASD로 이동해요. Q와 E로 높이를 조절해요. Esc로 마우스를 풀고, 경기장을 클릭하거나 =를 누르면 다시 움직일 수 있어요.</dd>
   <dt>W A S D · Z · Shift</dt><dd>이동 · 걷기 · 전력 질주 / 차에서는 조향과 전후진</dd>
   <dt>드래그 · ← →</dt><dd>직접 플레이 시 시점 회전</dd>
   <dt>Q · Space · E · G</dt><dd>조준 전환 · 주먹, 발사 또는 제동 · 줍기 · 장비 내려놓기</dd>
   <dt>R · V</dt><dd>장비 충전 · 엘리베이터 이용</dd>
   <dt>X · J</dt><dd>동물 고유 능력 · 점프</dd>
   <dt>F · H · C</dt><dd>승하차 · 힐팩 · 시점 전환</dd>
   <dt>중계 화면</dt><dd>작은 영상을 누르면 해당 선수를 위에서 따라가요. 같은 영상을 다시 누르면 전체로 돌아가요. AI 시점도 켤 수 있어요. 자동 추적은 교전 중인 선수를 먼저 보여 줘요.</dd>
   <dt>선수 찾기</dt><dd>남은 인원을 눌러 선수 번호나 팀으로 관전할 사람을 고르세요. 휴대폰에서는 관전 중인 선수 이름을 눌러도 돼요.</dd></dl>
   <p>AI를 끄고 혼자 시작하면 연습할 수 있어요. 연습에서도 폭격과 부활 규칙은 같아요.</p>
  </article>
 </section>
 <section id="connect" class="modal" hidden><article>
  <h2 id="connection">방 코드 입력</h2><p id="reason"></p>
  <form id="form"><input id="room" maxlength="4" placeholder="ABCD" autocomplete="off" aria-label="방 코드" required><button class="primary">참가</button></form>
  <button id="retry" class="primary" hidden>다시 불러오기</button> <a href="/">게임 목록으로</a>
 </article></section>
 <dialog id="confirm"><h2>경기를 끝낼까요?</h2><p>모든 참가자가 대기실로 돌아갑니다.</p><button id="stay">계속하기</button> <button id="exit">경기 종료</button></dialog>
 <div id="notice" role="status" hidden></div>
 <div id="credit">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> · <a href="/seoul/SOURCES.md" target="_blank" rel="noopener">출처</a></div>`)
}
