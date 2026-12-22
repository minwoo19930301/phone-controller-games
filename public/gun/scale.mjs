// 좀비 건 아케이드: 인원(1~10명)에 따라 바뀌는 난이도 값. DOM·three.js 없이 node 시험(scripts/test-gun-scale.mjs)에서도 읽습니다.
// 목표: 10명일 때 한 사람이 잡아야 하는 좀비와 한 사람이 받는 피해가 혼자 할 때와 비슷하게.
//   예전에는 마릿수가 0.6 + 0.16n 으로만 늘고 좀비 체력·보스 체력도 거의 그대로라, 10명이면 한 사람 몫이 혼자의 1/4 남짓이었습니다.
// 1명일 때 값은 예전과 같게 맞췄습니다(혼자 하는 판의 느낌은 그대로). 난이도(쉬움·보통·어려움)의 배율은 game.js 가 이 위에 곱합니다.
export const MAX_N = 10;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

/**
 * n명 판의 값.
 *  k: 웨이브 마릿수 배율, max: 한꺼번에 나와 있는 최대 마릿수, interval: 새로 나오는 간격(초)
 *  hp: 일반 좀비 체력 배율, bossHp: 보스 기본 체력, coreNeed: 보스 내려치기를 끊는 데 필요한 코어 피해
 *  addsEvery: 보스전 졸개 간격 배율(작을수록 자주), addsPer: 한 번에 나오는 졸개 수, addsCap: 졸개가 더 안 나오는 살아 있는 좀비 수
 *  aim: 조준 보조(자석·끌림·스냅·판정 넓힘) 배율. 여럿이 쏘면 서로 빈 곳을 메워 주므로 줄입니다
 *  revive: 부활 체력 배율, bruteHits: 덩치 한 번에 맞는 사람 수
 */
export function scaleFor(players) {
  const n = clamp(Math.round(Number(players) || 1), 1, MAX_N);
  const m = n - 1;
  return {
    n,
    k: 0.76 * (1 + 0.45 * m),
    max: clamp(7 + 3 * m, 6, 32),
    interval: clamp(1.07 - 0.075 * m, 0.35, 1.15),
    hp: 1 + 0.12 * m,
    bossHp: 920 + 650 * m,
    coreNeed: 140 + 90 * m,
    addsEvery: 1 / (1 + 0.1 * m),
    addsPer: 2 + Math.floor(m / 3),
    addsCap: 9 + 2 * m,
    aim: Math.max(0.4, 1 - 0.07 * m),
    revive: n >= 6 ? 0.8 : 1,
    bruteHits: n >= 6 ? 2 : 1
  };
}

/**
 * 물 사람 고르기: 가장 오래전에 맞은 사람부터(같으면 아무나). 한 사람만 계속 맞거나 누군가 아예 안 맞는 일이 없게 합니다.
 * list: [{ lastHurt }] (lastHurt 가 없으면 아직 안 맞은 사람), count: 몇 명을 물지. 서로 다른 사람을 돌려줍니다.
 */
export function pickBiteTargets(list, count = 1, rand = Math.random) {
  const withKey = list.map((p) => ({ p, k: (Number.isFinite(p.lastHurt) ? p.lastHurt : -1e9) + rand() * 1e-3 }));
  withKey.sort((a, b) => a.k - b.k);
  return withKey.slice(0, Math.max(0, count)).map((x) => x.p);
}

// 경기 중에 들어온 사람은 SPAWN_SAFE_S 초 동안 물리지 않습니다.
export const SPAWN_SAFE_S = 3;
export const biteable = (list, now) => list.filter((p) => now >= (p.safeUntil || 0));
