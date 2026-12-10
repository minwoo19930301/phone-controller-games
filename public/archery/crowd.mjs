// 양궁 인원별 규칙: 큰 화면(game.js)과 node 시험(scripts/test-archery.mjs)이 함께 씁니다.
// 한 발씩 돌아가며 쏘는 경기라 사람이 늘면 경기 시간이 사람 수만큼 길어집니다.
// 방은 15분이면 닫히므로(server.js ROOM_LIMITS), 5명 이상이면 3엔드로 묶고 한 발 제한 시간을 줄입니다.

export const MAX_PLAYERS = 6; // server.js GAMES.archery.max 와 같은 값
export const CROWD_FROM = 5; // 이 인원부터 큰 모임 규칙
export const ARROWS_PER_END = 3;
export const SHOT_CLOCK = { normal: 40, crowd: 25 }; // 이 시간(초) 안에 당기지 않으면 한 발 포기
export const ARROW_SECONDS = 10; // 한 발 평균 걸리는 시간(겨누기·당기기·비행·결과 2초) 추정치

/** 인원 n, 고른 엔드 수(3 또는 5)로 이번 경기 규칙을 정합니다. */
export function matchRules(n, endsSetting) {
  const crowd = n >= CROWD_FROM;
  const picked = Number(endsSetting) === 5 ? 5 : 3;
  return {
    crowd,
    ends: crowd ? 3 : picked,
    shotClock: crowd ? SHOT_CLOCK.crowd : SHOT_CLOCK.normal
  };
}

/** 경기 길이 추정(분): 엔드 수 × 3발 × 인원 × 한 발 시간 + 엔드 사이 쉬는 시간. */
export function estimateMinutes(n, ends, arrowS = ARROW_SECONDS) {
  const breakS = 2.6 + 3.4; // INTRO_S + ENDBREAK_S
  return (ends * (ARROWS_PER_END * n * arrowS + breakS)) / 60;
}
