// 탁구 팀전의 순수 계산: 팀 나누기, 라켓 자리, 서브 순서, 승패. DOM 도 import 도 없어 node 에서 시험합니다.
// 팀 번호 0 = A팀(빨강, −z 끝), 1 = B팀(파랑, +z 끝).
export const WIN_POINTS = 11;
export const TEAM = [
  { id: 'A', name: 'A팀', color: '#ff5a5f' },
  { id: 'B', name: 'B팀', color: '#3ab4ff' }
];

/** 홀수 자리 = A팀, 짝수 자리 = B팀(처음 들어올 때의 우선 팀) */
export const parityTeam = (slot) => (slot % 2 === 1 ? 0 : 1);

export function teamCounts(teamOf, slots) {
  const n = [0, 0];
  for (const s of slots) if (teamOf[s] === 0 || teamOf[s] === 1) n[teamOf[s]] += 1;
  return n;
}

/**
 * 방에 있는 자리(slots)에 맞춰 팀 표를 새로 만듭니다(prev 는 바꾸지 않음).
 * - 이미 팀이 있는 사람은 그대로, 나간 자리는 지웁니다.
 * - 새로 온 사람은 인원이 적은 팀, 같으면 자리 번호의 홀짝.
 * - rebalance: 두 팀 차이가 2 이상이면 많은 팀의 뒤 번호를 옮깁니다(점수 사이에만 부르세요).
 */
export function assignTeams(prev, slots, { rebalance = false } = {}) {
  const sorted = [...slots].sort((a, b) => a - b);
  const next = {};
  for (const s of sorted) if (prev[s] === 0 || prev[s] === 1) next[s] = prev[s];
  for (const s of sorted) {
    if (s in next) continue;
    const [a, b] = teamCounts(next, sorted);
    next[s] = a === b ? parityTeam(s) : a < b ? 0 : 1;
  }
  if (rebalance) {
    for (;;) {
      const [a, b] = teamCounts(next, sorted);
      if (Math.abs(a - b) < 2) break;
      const big = a > b ? 0 : 1;
      const mover = sorted.filter((s) => next[s] === big).pop();
      next[mover] = 1 - big;
    }
  }
  return next;
}

/**
 * 같은 편 n 명의 i 번째 라켓이 기다리는 자리.
 * x = 그 선수 기준 오른쪽(+) m, back = 엔드라인 뒤 m. 옆으로 벌리고 앞뒤로 엇갈려 겹치지 않게 합니다.
 */
export function lane(i, n) {
  if (n <= 1) return { x: 0.15, back: 0.42 };
  const span = n === 2 ? 0.9 : n === 3 ? 1.3 : 1.56;
  return { x: -span / 2 + (span * i) / (n - 1), back: i % 2 ? 0.8 : 0.36 };
}

/** 폰의 좌우 값(−1~1)을 반영한 몸의 x. 혼자면 테이블 전체를, 여럿이면 자기 자리 둘레만 움직입니다. */
export function bodyX(i, n, position) {
  const l = lane(i, n);
  if (!Number.isFinite(position)) return l.x;
  const p = Math.max(-1, Math.min(1, position));
  return n <= 1 ? p * 0.9 : l.x + p * 0.36;
}

/** 공이 오는 x(월드)에 가장 가까운 라켓. list = [{ key, x }] */
export function pickLead(ballX, list) {
  let best = null;
  for (const m of list) if (!best || Math.abs(m.x - ballX) < Math.abs(best.x - ballX)) best = m;
  return best ? best.key : null;
}

/** 몇 번째 서브 차례인지: 2점마다, 10:10 부터는 1점마다 */
export function serveTurn(score) {
  const [a, b] = score;
  const deuce = 2 * (WIN_POINTS - 1);
  if (a >= WIN_POINTS - 1 && b >= WIN_POINTS - 1) return WIN_POINTS - 1 + (a + b - deuce);
  return Math.floor((a + b) / 2);
}
/** 서브하는 팀 */
export const serveSide = (score, first) => (first + serveTurn(score)) % 2;
/** 서브하는 팀 안에서 몇 번째 사람인지: 그 팀에 차례가 올 때마다 다음 사람 */
export function serverIndex(score, count) {
  return count > 0 ? Math.floor(serveTurn(score) / 2) % count : 0;
}

export const won = (score) => Math.max(score[0], score[1]) >= WIN_POINTS && Math.abs(score[0] - score[1]) >= 2;

// 판 초반 슬로우 모드: 공과 시간이 SLOW.scale 배로 흐르고 판정 창이 넓어집니다.
// 두 팀 점수 합이 SLOW.points 가 되거나 타구가 SLOW.hits 번 쌓이면, 다음 서브 전에 한 번만 꺼집니다.
export const SLOW = Object.freeze({ scale: 0.6, gain: 1.25, points: 4, hits: 24 });
export const slowOver = (score, hits) => score[0] + score[1] >= SLOW.points || hits >= SLOW.hits;
export const timeScale = (slow) => (slow ? SLOW.scale : 1);
/** 판정 창을 넓힙니다. 링(lead)은 창이 늘어난 만큼 일찍 뜹니다. */
export function slowTiming(tune, slow) {
  if (!slow) return tune;
  const k = SLOW.gain;
  return { window: tune.window * k, lead: tune.lead + tune.window * (k - 1), perfect: tune.perfect * k, good: tune.good * k };
}
