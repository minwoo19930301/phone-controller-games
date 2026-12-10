// 버거 크루 규칙 숫자(순수 모듈). 명세에서 (T) 표시가 붙은 조정 값은 모두 여기 있습니다.
// 봇 하루 시험(scripts/test-burger.mjs)과 균형 보고(.work/r6/burger/balance.mjs)가 이 값을 판정합니다.

export const DT = 1 / 30; // 고정 시간 간격

export const CFG = {
  // 나르기
  CARRY_LEVELS: [4, 6, 8, 10], // 들 수 있는 개수(업그레이드 0~3단)
  XFER_FIRST: 0.08, // 고리에 들어간 뒤 첫 이동까지
  XFER: 0.11, // 한 개씩 옮기는 간격
  WRONG_DWELL: 0.5, // 다른 종류를 들고 고리에 이만큼 머물러야 wrong(3.6 m/s 로 고리 지름 1.7 m 를 지나는 데 0.47초라 지나가기만 하면 안 냄)
  WRONG_SLOW: 1.0, // 또는 고리 안에서 이 속도(m/s) 아래로 느려지면
  CASH_XFER: 0.035, // 돈 뭉치 줍는 간격
  // 움직임
  SPEEDS: [3.6, 4.1, 4.6], // 최고 속도(운동화·러닝화)
  RUNNER_SPEED: 0.95, // 러너 속도 = 일꾼 속도 × 이 값
  ACCEL: 14, // 목표 속도로 붙는 가속
  BRAKE: 20, // 손을 떼면 서는 감속
  TURN: 12, // 몸 돌리는 속도(rad/s)
  DEAD: 0.12, // 스틱 데드존
  FULL: 0.6, // 스틱 이만큼(60 %) 밀면 최고 속도
  PUSH_K: 8, // 겹친 일꾼끼리 밀어내는 세기(겹침 × 8 /s)
  PUSH_MAX: 2.5, // 밀어내는 최대 속도
  SLIDE_HEADON: 0.35, // 상자 면을 거의 정면(옆 성분이 이 비율 아래)으로 밀면
  SLIDE_SPEED: 0.75, // 가려던 속도의 이 비율로 가까운 모서리 쪽으로 미끄러짐
  // 시설
  COOK: 2.4, // 그릴 한 장 굽는 간격(초, sup(N) 로 나눔)
  TRAY_CAP: 10,
  TRAY_RETURN_OVER: 10, // 조립대 입구가 다 찼을 때 되돌리는 패티는 쟁반 상한을 이만큼 넘어도 받음(쟁반·입구·출구가 모두 차서 패티를 든 채 아무것도 못 하는 막다른 길 방지)
  HEAT_MUL: [1, 0.75, 0.54], // 센 불 단계별 간격 배율
  ASM: 1.8, // 조립 간격
  IN_CAP: 12,
  OUT_CAP: 12,
  ASM_MUL: [1, 0.72, 0.5],
  RACK_CAP: 14,
  SERVE: 0.3, // 계산대에서 버거 하나 건네는 시간
  SHELF_CAP: 8, // 드라이브 스루 선반
  OPEN_PATTIES: 6, // 개점 재고: 그릴 쟁반 패티
  OPEN_BURGERS: 2, // 개점 재고: 조립대 버거
  // 손님
  BASE_BURGERS_PER_MIN: 12.5, // N=1 기본 수요(버거/분). 명세 10.7(손님 6.5명 × 1.65개)에서 균형 보고로 올림
  MAX_LIVE: 24, // 가게 안 손님 최대 수
  QUEUE_LEN: 5,
  OVERFLOW: 6, // 넘침 대기 자리(layout.OVERFLOW 와 같은 수)
  OVERFLOW_PATIENCE: 1.5, // 넘침 자리에서는 인내가 이 배로 빨리 줄어듦(붐비면 눈에 띄게 언짢아지다 화내고 나감)
  ARRIVE_JIT: 0.7, // 도착 간격 흔들림: λ 적분이 0.65~1.35(평균 1) 사이 문턱을 넘을 때마다 한 명(리뷰 2: 걸음마다 동전 던지기는 혼자 하루 손님 수가 27~52 로 흔들려 별이 운이었음)
  FIRST_ARRIVAL: 4, // 첫 일반 손님은 4초에 반드시
  TUTORIAL_ORDER: 2,
  PATIENCE_PER_BURGER: 4,
  WALK_MIN: 1.2, WALK_MAX: 1.6,
  EAT_CHANCE: 0.25, EAT_SEC: 8,
  // 돈
  PRICE: 6, RECIPE_PRICE: 7, // 치즈 두 장: 6 → 7(리뷰 2: 8 이면 N 4 에서 매출 +35 %, 값 대비 가치가 다른 업그레이드의 두 배 넘음)
  POP_START: 1.0, POP_STEP: 0.06, POP_CAP: 1.5, NEON_CAP: 0.25, NEON_NOW: 0.15, POP_FLOOR: 0.8, POP_ANGRY: 0.03,
  // 발판
  PAD_SLOW: 0.6, // 이 속도 이하에서만 머문 시간이 쌓임
  PAD_FAST: 0.8, // 이보다 빠르면 머문 시간 0
  STRIP_SLOW: 1.6, // 앞줄 발판: 실제 이동이 이 속도 이하일 때만 쌓이고, 빨라도 0 으로 되돌리지 않음(내려서야 0). 서로 밀려 1.2 m/s 로 떨려도 사짐(리뷰 2)
  DWELL_STRIP: 0.5, DWELL_BUILD: 1.0,
  DRAIN_TIME: 1.6, DRAIN_MIN: 30, // 초당 max(가격/1.6, 30) 씩 빠짐
  RISE: 1.2, // 다음 발판이 올라오는 시간
  // 드라이브 스루
  CAR_GAP: 34, // 평균 도착 간격(초) / (1 + 0.3 (N - 1))
  CAR_SPEED: 4, CAR_EASE: 0.6,
  CAR_TAKE: 0.25, CAR_BONUS: 1.25, CAR_ORDER_MIN: 3, CAR_ORDER_MAX: 6,
  // 하루
  CLOSE_GRACE: 15, // 문 닫은 뒤 줄 선 손님을 받는 시간
  STAR_K: 90, // 목표 매출 = K × 분 × dem(N평균) × 난이도 × 가게 수준. 1~2명 K = 90
  STAR_K_BIG: 96, // 5명 이상 K(3·4명은 그 사이). 100 이면 8폰 초보 넷·숙련 넷이 쉬움(기본)에서도 별 1개(0.64)라 96
  TURNAWAY_W: 0.5, // 문에서 돌아간 손님은 화난 손님 상한에 반만 셈
  STARS: [0.35, 0.65, 1.0],
  ANGRY_CAP: 0.35, // 화난 손님 비율이 이보다 크면 별 2개까지
  SHOP_LEVEL_K: 0.35, // 이어서 영업: 산 비율만큼 목표를 올림(가게 수준)
  SHOP_DAY_K: 0.15 // 이어서 영업: 하루 지날 때마다 목표를 더 올림(× 산 비율). 다 산 가게가 매일 별 3개로 굴러가지 않게(리뷰 1)
};
// 이어서 영업 목표 배율. ownedFrac = 이 N 에서 발판으로 나오는 업그레이드 중 산 비율, day = 몇째 날
export function shopLevelOf(ownedFrac, day) {
  // 하루 몫도 산 비율에 비례: 가게를 키우는 동안(혼자 2~3일째)은 덜, 다 산 가게는 매일 그만큼 더 올라감
  return 1 + CFG.SHOP_LEVEL_K * ownedFrac + CFG.SHOP_DAY_K * Math.max(0, (day || 1) - 1) * ownedFrac;
}

// 난이도: 수요 배율, 손님·차 인내(초), 목표 배율
export const DIFF = {
  easy: { demand: 0.85, patience: 70, carPatience: 95, target: 0.8 },
  normal: { demand: 1.0, patience: 50, carPatience: 70, target: 1.0 },
  hard: { demand: 1.15, patience: 38, carPatience: 55, target: 1.3 }
};

// 인원 N 에 따른 배율(명세 2.8)
export const dem = (n) => Math.max(1, n); // 수요: 한 사람당 기본 흐름 하나
export const sup = (n) => 1 + 0.15 * (Math.max(1, n) - 1); // 숨은 시설 속도
export const pm = (n) => 1 + 0.4 * (Math.max(1, n) - 1); // 가격
export const sm = (n) => 1 + 0.25 * (Math.max(1, n) - 1); // 고용 가격

// 주문 크기 표(명세 2.3): [크기, 확률]
export function orderTable(n) {
  if (n <= 2) return [[1, 0.5], [2, 0.35], [3, 0.15]];
  if (n <= 4) return [[1, 0.3], [2, 0.35], [3, 0.25], [4, 0.1]];
  return [[2, 0.35], [3, 0.35], [4, 0.2], [5, 0.1]];
}
export const meanOrder = (n) => orderTable(n).reduce((s, [k, p]) => s + k * p, 0);
export function drawOrder(r, n) {
  let acc = 0;
  for (const [k, p] of orderTable(n)) { acc += p; if (r < acc) return k; }
  return orderTable(n).at(-1)[0];
}

// 하루 수요 곡선(평균 1.0): 조용한 개점 → 점심 러시(u 0.4, 1.81) → 쉼 → 저녁 러시(u 0.78, 1.31)
export function curve(u) {
  return 0.69 + 1.12 * Math.exp(-(((u - 0.4) / 0.11) ** 2)) + 0.62 * Math.exp(-(((u - 0.78) / 0.08) ** 2));
}
export const RUSH = { lunch: 1.4, evening: 1.1, eveningAfter: 0.6 };
// 도착 한 걸음: lambda(분당 손님 수)로 이번 DT 에 한 명 오는지(rng 는 0~1 함수)
export function arrivalStep(rng, lambdaPerMin, dt = DT) {
  return rng() < (lambdaPerMin / 60) * dt;
}
// 흔들린 일정 도착기(sim 이 씀). clock = { acc, next }: λ·dt 를 쌓다가 문턱 next 를 넘으면 한 명 오고, 다음 문턱을 새로 뽑습니다.
// 평균 간격은 1/λ 그대로(곡선·인기도가 중간에 바뀌어도 맞음), 하루 손님 수의 흔들림은 동전 던지기보다 훨씬 작음.
export const arrivalGap = (r) => 1 - CFG.ARRIVE_JIT / 2 + CFG.ARRIVE_JIT * r;
export function arrivalTick(clock, rng, lambdaPerMin, dt = DT) {
  if (!(clock.next > 0)) clock.next = arrivalGap(rng());
  clock.acc += (lambdaPerMin / 60) * dt;
  if (clock.acc < clock.next) return false;
  clock.acc -= clock.next;
  clock.next = arrivalGap(rng());
  return true;
}
// 손님 도착률(분당): B(u) / meanOrder(N)
export function lambdaAt(u, nAvg, nNow, diff, pop) {
  const D = DIFF[diff] || DIFF.easy;
  return (CFG.BASE_BURGERS_PER_MIN * dem(nAvg) * D.demand * pop * curve(u)) / meanOrder(nNow);
}

// 하루 길이에 따른 가격 배율(2분 0.55, 4분 1.0, 6분 1.4; 그 사이는 직선)
export function lenScale(dayLength) {
  const m = dayLength / 60;
  if (m <= 2) return Math.max(0.2, 0.55 + (m - 2) * 0.225);
  if (m <= 4) return 0.55 + ((m - 2) / 2) * 0.45;
  return 1.0 + ((m - 4) / 2) * 0.4;
}
const round5 = (v) => Math.round(v / 5) * 5;

// 업그레이드 표(명세 2.6). f: 가격 배율 종류, pad: 발판, pre: 먼저 가져야 하는 것
export const UPGRADES = [
  { id: 'carry1', name: '큰 쟁반', base: 12, f: 'carry', pad: 'S1', pre: [] },
  { id: 'carry2', name: '더 큰 쟁반', base: 60, f: 'pm', pad: 'S1', pre: ['carry1'] },
  { id: 'carry3', name: '특대 쟁반', base: 140, f: 'pm', pad: 'S1', pre: ['carry2'] },
  { id: 'speed1', name: '운동화', base: 40, f: 'pm', pad: 'S2', pre: [] },
  { id: 'speed2', name: '러닝화', base: 110, f: 'pm', pad: 'S2', pre: ['speed1'] },
  { id: 'heat1', name: '센 불', base: 60, f: 'pm', pad: 'S3', pre: [] },
  { id: 'heat2', name: '더 센 불', base: 150, f: 'pm', pad: 'S3', pre: ['heat1'] },
  { id: 'asm1', name: '빠른 손', base: 60, f: 'pm', pad: 'S4', pre: [] },
  { id: 'asm2', name: '더 빠른 손', base: 150, f: 'pm', pad: 'S4', pre: ['asm1'] },
  { id: 'cashier1', name: '계산원 고용', base: 45, f: 'sm', pad: 'S5', pre: [] },
  { id: 'runner1', name: '러너 고용', base: 70, f: 'sm', pad: 'S5', pre: ['cashier1'] },
  { id: 'cashier2', name: '계산원 한 명 더', base: 120, f: 'sm', pad: 'S5', pre: ['register2', 'cashier1'] },
  { id: 'runner2', name: '러너 한 명 더', base: 200, f: 'sm', pad: 'S5', pre: ['runner1'] },
  { id: 'grill2', name: '두 번째 그릴', base: 90, f: 'pm', pad: 'P_G2', pre: [] },
  { id: 'grill3', name: '세 번째 그릴', base: 220, f: 'pm', pad: 'P_G3', pre: ['grill2', 'heat1'] },
  { id: 'assembly2', name: '두 번째 조립대', base: 120, f: 'pm', pad: 'P_A2', pre: ['grill2'] },
  { id: 'register2', name: '두 번째 계산대', base: 140, f: 'pm', pad: 'P_R2', pre: [] },
  { id: 'drive', name: '드라이브 스루', base: 300, f: 'pm', pad: 'P_DT', pre: [] }, // 200 → 300(리뷰 2: 200 이면 N 4 매출 +31 % 로 값 대비 가치가 두 번째 계산대의 두 배)
  { id: 'recipe', name: '치즈 두 장', base: 150, f: 'pm', pad: 'S6', pre: ['asm1'] },
  { id: 'neon', name: '네온 간판', base: 180, f: 'pm', pad: 'S6', pre: ['recipe'] }
];
export const UP = Object.fromEntries(UPGRADES.map((u) => [u.id, u]));
// 발판 줄(한 번에 하나씩 보임). 고용 줄은 N>=5 이면 계산원 두 명이 먼저
export const TRACKS = {
  S1: ['carry1', 'carry2', 'carry3'],
  S2: ['speed1', 'speed2'],
  S3: ['heat1', 'heat2'],
  S4: ['asm1', 'asm2'],
  S5: ['cashier1', 'runner1', 'cashier2', 'runner2'],
  S5_BIG: ['cashier1', 'cashier2', 'runner1', 'runner2'],
  S6: ['recipe', 'neon'],
  P_G2: ['grill2'], P_G3: ['grill3'], P_A2: ['assembly2'], P_R2: ['register2'], P_DT: ['drive']
};
// 시설 업그레이드 ↔ 시설 id
export const BUILD_STATION = { grill2: 'G2', grill3: 'G3', assembly2: 'A2', register2: 'R2', drive: 'DT' };

// 하루 시작 인원으로 처음부터 열린 시설
export function openAtStart(n) {
  const s = ['G1', 'A1', 'R1'];
  if (n >= 3) s.push('G2');
  if (n >= 4) s.push('A2');
  if (n >= 5) s.push('G3', 'R2');
  return s;
}
// 처음부터 열린 시설에 해당하는 업그레이드 id(조건 판단에선 가진 것으로 침)
export function ownedAtStart(n) {
  const open = new Set(openAtStart(n));
  return Object.entries(BUILD_STATION).filter(([, st]) => open.has(st)).map(([id]) => id);
}

export function priceOf(id, n, dayLength) {
  const u = UP[id];
  const ls = lenScale(dayLength);
  if (u.f === 'carry') return Math.max(5, round5(u.base * Math.min(pm(n), 2) * Math.min(ls, 1)));
  const f = u.f === 'sm' ? sm(n) : pm(n);
  return Math.max(5, round5(u.base * f * ls));
}

// 보이는 조건(명세 2.6 "Shown after"). has(id): 가졌거나 처음부터 열림, bought: 산 개수(이어서 영업 포함), day: 몇째 날
export function shownAfter(id, has, bought, n, day = 1) {
  const small = n <= 2;
  switch (id) {
    // 리뷰 1: 혼자·둘은 두 번째 계산대를 지킬 손이 없으니 러너가 온 뒤에, 드라이브 스루도 그 뒤에.
    // 5명 이상은 두 번째 계산대가 처음부터 열려 있어 드라이브 스루가 0초부터 회색으로 서 있었음 → 4번 산 뒤나 둘째 날부터.
    case 'register2': return small ? has('runner1') && bought >= 6 : bought >= 3;
    case 'drive':
      if (n >= 5) return bought >= 4 || day >= 2;
      return small ? has('register2') : has('register2') || bought >= 4;
    case 'speed1': return bought >= 1;
    case 'heat1': case 'asm1': return small ? has('runner1') : bought >= 2;
    case 'grill2': return small ? has('runner1') : bought >= 1;
    case 'cashier2': return has('cashier1') && has('register2');
    case 'runner2': return has('cashier2') || (has('runner1') && bought >= 6);
    case 'grill3': return has('grill2') && has('heat1');
    default: return true; // 나머지는 선행 조건만
  }
}

// 앞줄 능력·직원 발판은 한 번에 이만큼만 보임(하나 사면 다음 것이 올라옴). 건물 발판은 따로(리뷰 1: 혼자 하루에 발판 9장)
export const STRIP_MAX = 4;

// 별 목표 매출의 1인분 상수. 셋 이상이면 봇이 늘 별 3개(1.06~1.14)라서 5명까지 96 으로 조금씩 올림(리뷰 1)
export function starK(nAvg) {
  return CFG.STAR_K + Math.max(0, Math.min(3, nAvg - 2)) * (CFG.STAR_K_BIG - CFG.STAR_K) / 3;
}
// 별 목표 매출
export function starTarget(dayLength, nAvg, diff, shopLevel = 1) {
  const D = DIFF[diff] || DIFF.easy;
  return starK(nAvg) * (dayLength / 60) * dem(nAvg) * D.target * shopLevel;
}
// turnedAway: 문에서 돌아간 손님. 화난 손님 상한(별 2개까지)에 반만 셈(리뷰 1: 줄이 넘쳐도 별에 아무 영향이 없었음)
export function starsFor(sales, target, angry, servedCustomers, turnedAway = 0) {
  if (!(sales > 0)) return 0;
  const ratio = sales / target;
  let s = 0;
  for (const th of CFG.STARS) if (ratio >= th - 1e-9) s++;
  const bad = angry + CFG.TURNAWAY_W * turnedAway;
  const tot = servedCustomers + bad;
  if (tot > 0 && bad / tot > CFG.ANGRY_CAP) s = Math.min(s, 2);
  return s;
}
