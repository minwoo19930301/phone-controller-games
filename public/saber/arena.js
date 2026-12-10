// 광선검 인원별 규칙(DOM·three 없이 node 에서도 시험할 수 있게 따로 둡니다).
//  - 1~4명: 예전처럼 스테이션마다 화면을 나눕니다(split).
//  - 5~10명: 한 공간(shared)에 1.7m 간격으로 나란히 서고, 큰 화면은 뒤에서 내려다보는 카메라 하나로 그립니다.
//    한 공간이라 사람마다 다른 슬로우는 끄고(세상이 하나), 대신 판정 창을 15% 넓힙니다.
//  - 8명부터는 난이도를 한 단계 올립니다(쉬움→보통, 보통→어려움, 어려움은 피해 ×1.2·판정 좁게 = '어려움+').

export const MAX_SABER = 10;
export const SHARED_MIN = 5;
export const ARC_GAP = 1.7; // 한 공간에서 옆 사람과의 간격(m)
export const BUMP_AT = 8; // 이 인원부터 난이도 한 단계 위
export const DRONE_CAP = 18; // 한 공간에 동시에 떠 있는 드론 상한(성능)
export const WIDEN = 1.15; // 한 공간(슬로우 없음)에서 판정 창 배율

export const isShared = (n) => n >= SHARED_MIN;

/** n명이 한 공간에 설 때 x 위치(가운데 0, 왼쪽부터) */
export function arcX(n) {
  const out = [];
  for (let k = 0; k < n; k++) out.push(+((k - (n - 1) / 2) * ARC_GAP).toFixed(3));
  return out;
}
/** 한 공간 자리 k(0~9)의 x. 판 도중 들어온 사람도 같은 표를 씁니다(10자리 고정, 가운데부터 채움). */
export const SEAT_X = arcX(MAX_SABER);
/** 처음 n명이 앉는 자리 번호(가운데 정렬): n=5 → [2..6] */
export function seatsFor(n) {
  const first = Math.floor((MAX_SABER - n) / 2);
  return Array.from({ length: n }, (_, k) => first + k);
}

const UP = { easy: 'normal', normal: 'hard', hard: 'hard' };
/** 고른 난이도 + 인원 → 실제 난이도. plus 는 어려움에서 한 번 더 올린 것 */
export function effLevel(base, n) {
  const b = UP[base] ? base : 'normal';
  if (n < BUMP_AT) return { level: b, plus: false, bumped: false };
  return { level: UP[b], plus: b === 'hard', bumped: true };
}

/** 드론 훈련 값(DRONE_LEVEL 한 줄)에 인원 보정을 겁니다. */
export function tuneDrone(L, n, plus) {
  const o = { ...L };
  if (plus) {
    o.dmg = +(o.dmg * 1.2).toFixed(3);
    o.hitR = +(o.hitR * 0.9).toFixed(3);
  }
  if (isShared(n)) {
    o.preMs = Math.round(o.preMs * WIDEN);
    o.postMs = Math.round(o.postMs * WIDEN);
    o.slow = 1;
    o.maxDrones = droneCap(L.maxDrones, n);
  }
  return o;
}
/** 로봇 검투 값(DUEL_LEVEL 한 줄)에 인원 보정을 겁니다. */
export function tuneDuel(L, n, plus) {
  const o = { ...L };
  if (plus) {
    o.dmgIn = Math.round(o.dmgIn * 1.2);
    o.pre = Math.round(o.pre * 0.9);
    o.post = Math.round(o.post * 0.9);
  }
  if (isShared(n)) {
    o.pre = Math.round(o.pre * WIDEN);
    o.post = Math.round(o.post * WIDEN);
    o.slow = 1;
  }
  return o;
}
/** 한 사람 몫 드론 수. 한 공간 전체 = min(18, max × (1 + 0.55(n−1))) 을 n 으로 나눕니다(최소 1). */
export function droneCap(maxDrones, n) {
  if (!isShared(n)) return maxDrones;
  const total = Math.min(DRONE_CAP, maxDrones * (1 + 0.55 * (n - 1)));
  return Math.max(1, Math.min(maxDrones, Math.round(total / n)));
}
