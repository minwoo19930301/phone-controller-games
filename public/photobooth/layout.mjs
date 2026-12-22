// 네컷 사진관 칸 나누기(가져오는 모듈 없음: 브라우저와 node 시험이 같이 씁니다).
//   splitRect(컷, n, 간격) → n 칸,  togetherCuts(자리들) → '모두 한 장' 네 컷에 누가 들어갈지

const R = (x, y, w, h) => ({ x, y, w, h });
// 사람 얼굴 사진에 알맞은 칸 비율(가로/세로). 칸 안에 이 비율 사진이 얼마나 크게 들어가는지로 줄 수를 고릅니다.
const FACE = 0.85;

/** n 칸을 rows 줄로 고르게(위 줄부터 한 칸씩 더) 나눈 칸 수 */
function rowCounts(n, rows) {
  const base = Math.floor(n / rows);
  const extra = n % rows;
  return Array.from({ length: rows }, (_, i) => base + (i < extra ? 1 : 0));
}

/** 칸 안에 FACE 비율 사진이 들어가는 넓이 */
function faceArea(w, h) {
  return Math.min(w, h * FACE) * Math.min(h, w / FACE);
}

/** 한 컷을 n 칸으로 나눕니다(포즈 미션 콜라주). 세로 컷은 위아래, 가로 컷은 좌우가 먼저입니다. 5칸부터는 줄마다 꽉 채우는 격자입니다. */
export function splitRect(r, n, gap = 10) {
  if (n <= 1) return [R(r.x, r.y, r.w, r.h)];
  const portrait = r.h >= r.w;
  const hw = (r.w - gap) / 2;
  const hh = (r.h - gap) / 2;
  if (n === 2) return portrait ? [R(r.x, r.y, r.w, hh), R(r.x, r.y + hh + gap, r.w, hh)] : [R(r.x, r.y, hw, r.h), R(r.x + hw + gap, r.y, hw, r.h)];
  if (n === 3) {
    return portrait
      ? [R(r.x, r.y, r.w, hh), R(r.x, r.y + hh + gap, hw, hh), R(r.x + hw + gap, r.y + hh + gap, hw, hh)]
      : [R(r.x, r.y, hw, r.h), R(r.x + hw + gap, r.y, hw, hh), R(r.x + hw + gap, r.y + hh + gap, hw, hh)];
  }
  if (n === 4) return [R(r.x, r.y, hw, hh), R(r.x + hw + gap, r.y, hw, hh), R(r.x, r.y + hh + gap, hw, hh), R(r.x + hw + gap, r.y + hh + gap, hw, hh)];
  // 5칸 이상: 줄 수를 1~n 까지 해 보고, 가장 작은 칸에 얼굴이 가장 크게 들어가는 줄 수를 고릅니다(예: 세로 컷 10명 = 3·3·2·2).
  let best = null;
  for (let rows = 1; rows <= n; rows++) {
    const counts = rowCounts(n, rows);
    const h = (r.h - gap * (rows - 1)) / rows;
    if (h <= 0) break;
    let worst = Infinity;
    let odd = false; // 너무 납작하거나 홀쭉한 칸(가로/세로 2 넘게 차이)이 있는지
    for (const k of counts) {
      const w = (r.w - gap * (k - 1)) / k;
      worst = Math.min(worst, faceArea(w, h));
      if (w / h > 2 || h / w > 2.2) odd = true;
    }
    const better = !best || (best.odd && !odd) || (best.odd === odd && worst > best.worst + 1e-6);
    if (better) best = { rows, counts, h, worst, odd };
  }
  const out = [];
  best.counts.forEach((k, row) => {
    const w = (r.w - gap * (k - 1)) / k;
    const y = r.y + row * (best.h + gap);
    for (let c = 0; c < k; c++) out.push(R(r.x + c * (w + gap), y, w, best.h));
  });
  return out;
}

/**
 * '모두 한 장 네컷'의 컷 네 개에 들어갈 자리. 4명까지는 한 컷에 한 명씩 돌아가며(모자라면 다시 처음부터),
 * 5명부터는 모두가 꼭 한 번 나오게 돌아가며 나눕니다(10명 = 3·3·2·2).
 */
export function togetherCuts(slots, cuts = 4) {
  const list = slots && slots.length ? slots : [null];
  if (list.length <= cuts) return Array.from({ length: cuts }, (_, i) => [list[i % list.length]]);
  const out = Array.from({ length: cuts }, () => []);
  list.forEach((s, i) => out[i % cuts].push(s));
  return out;
}

/** 여러 판(각자 네컷)을 몇 줄로 놓을지: 5장까지 한 줄, 그 위로는 두 줄 */
export function sheetRows(n) {
  return n > 5 ? 2 : 1;
}

/**
 * 중간에 들어온 자리를 남은 컷(from 번째부터)에 넣습니다. 넣은 촬영 순서들을 돌려줍니다.
 * 각자 네컷·포즈 미션은 남은 컷 모두, '모두 한 장'은 남은 컷 중 사람이 가장 적은 한 컷.
 */
export function admitSlot(mode, shots, from, slot) {
  let rest = shots.slice(from).filter((s) => !s.slots.includes(slot));
  if (mode === 'together' && rest.length) rest = [rest.reduce((a, b) => (b.slots.length < a.slots.length ? b : a))];
  for (const s of rest) s.slots.push(slot);
  return rest;
}
