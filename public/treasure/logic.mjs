// 점수·차례·힌트 규칙. DOM 없음.
export const HIDE_LIMIT_MS = 150000, READY_MS = 8000, REVEAL_MS = 9000;
export const HINT_COST = { radar: 30, area: 15, side: 20 };
export const ORDER_BONUS = [60, 40, 20];

/** 찾은 사람 점수. order: 그 물건을 몇 번째로 찾았는지(0부터) */
export function findPoints(order, leftMs, totalMs, hintCost = 0) {
  const speed = Math.round(100 * Math.max(0, Math.min(1, leftMs / totalMs)));
  return Math.max(10, 100 + (ORDER_BONUS[order] || 0) + speed - hintCost);
}
/** 숨긴 사람 점수: 아무도 못 찾으면 200, 아니면 못 찾은 비율만큼 */
export function hidePoints(foundBy, seekers) {
  if (!seekers) return 0;
  if (!foundBy) return 200;
  return Math.round(150 * Math.max(0, 1 - foundBy / seekers));
}
/** 다음에 숨길 사람: 가장 적게 숨긴 사람, 같으면 번호 순 */
export function nextHider(slots, hidCount) {
  return [...slots].sort((a, b) => (hidCount.get(a) || 0) - (hidCount.get(b) || 0) || a - b)[0] ?? null;
}
/** 자리를 알아본 뒤 물건이 조준 가운데에 얼마나 가까운지. 화면 밖 멀리 0.3 → 가운데에 크게 1 */
export function closeness(aim) {
  if (!aim) return 0;
  if (aim.centered && aim.big) return 1;
  const near = Math.max(0, 1 - Math.max(0, aim.off - 0.2)), size = Math.min(1, aim.apparent / 0.085);
  return 0.3 + 0.62 * near * size;
}
/** 탐지기 따뜻함 0~1. m: 비슷해 보이는 특징 짝 수(다른 방에서도 40개 안팎), raw: 그중 위치까지 맞는 수,
 *  pitchDiff: 지금 숙인 각도와 숨길 때의 차이(도). 각도만 맞아서는 올라가지 않습니다. close: closeness() 값(자리를 못 알아봤으면 0) */
export function warmth(m, raw, close, pitchDiff = 90) {
  if (close) return close;
  const see = Math.max(0, Math.min(1, Math.max((m - 44) / 56, raw / 60)));
  const tilt = Math.max(0, 1 - Math.abs(pitchDiff) / 45);
  return see > 0 ? Math.min(0.92, see * 0.82 + tilt * 0.1) : 0;
}
export const warmthWord = (w) => (w >= 0.99 ? '바로 여기예요' : w > 0.55 ? '뜨거워요' : w > 0.28 ? '따뜻해요' : w > 0.12 ? '미지근해요' : '차가워요');
/** 판의 끝: 모든 물건을 찾을 수 있는 사람이 다 찾았는지 */
export function allFound(objects, seekerSlots) {
  return objects.length > 0 && objects.every((o) => {
    const can = seekerSlots.filter((s) => s !== o.owner);
    return can.length > 0 && can.every((s) => o.found.some((f) => f.slot === s));
  });
}
/** 이제 찾을 사람이 아무도 없는지(남은 물건마다 접속한 사람이 주인뿐이거나 이미 찾음) */
export const nobodyLooking = (objects, slots) => objects.every((o) => slots.every((s) => s === o.owner || o.found.some((f) => f.slot === s)));
export function rank(totals) {
  const list = [...totals].map(([slot, v]) => ({ slot, ...v })).sort((a, b) => b.score - a.score || a.slot - b.slot);
  let r = 0, prev = null;
  list.forEach((p, i) => { if (p.score !== prev) { r = i + 1; prev = p.score; } p.rank = r; });
  return list;
}
export const AREAS = ['바닥 쪽', '책상·식탁', '선반·수납장', '소파·침대 근처', '창가', '문 근처', '구석'];
export const HEIGHTS = ['무릎 아래', '허리쯤', '가슴 위'];
