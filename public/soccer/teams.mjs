// 동네 축구: 팀 나누기·자리(포지션) 정하기. 순수 로직이라 Node 시험에서 그대로 부릅니다.
// 폰 최대 10명, 한 팀 5명(GK 1 · DF 2 · MF 1 · FW 1 이 기본 틀). 모자란 자리는 CPU 가 채웁니다.
export const TEAM_SIZE = 5;
export const MAX_PLAYERS = 10;
export const ROLES = ['GK', 'DF', 'MF', 'FW'];
const TEMPLATE = { GK: 1, DF: 2, MF: 1, FW: 1 };
const NUMBERS = { GK: [1, 12], DF: [4, 5, 3, 2, 15], MF: [8, 6, 10, 14, 16], FW: [9, 11, 7, 17, 19] };
export const otherTeam = (t) => (t === 'A' ? 'B' : 'A');

/**
 * 폰들을 두 팀으로 나눕니다. list = [{ slot, team: 'A' | 'B' | 'auto' }]
 * 직접 고른 팀을 먼저 지키되 한 팀은 5명까지, 넘치면 반대 팀으로 갑니다. 'auto' 는 사람이 적은 팀으로(같으면 번갈아).
 * 돌려주는 값 { A: [slot...], B: [slot...] } 는 슬롯 번호 순입니다.
 */
export function assignTeams(list) {
  const out = { A: [], B: [] };
  const rest = [];
  for (const p of [...list].sort((a, b) => a.slot - b.slot)) {
    if (p.team === 'A' || p.team === 'B') {
      const t = out[p.team].length < TEAM_SIZE ? p.team : otherTeam(p.team);
      if (out[t].length < TEAM_SIZE) out[t].push(p.slot);
      else rest.push(p); // 둘 다 가득(11명 이상): 들어갈 자리가 없음
    } else rest.push(p);
  }
  let flip = 0;
  for (const p of rest) {
    if (out.A.length >= TEAM_SIZE && out.B.length >= TEAM_SIZE) break;
    let t;
    if (out.A.length === out.B.length) t = flip++ % 2 === 0 ? 'A' : 'B';
    else t = out.A.length < out.B.length ? 'A' : 'B';
    if (out[t].length >= TEAM_SIZE) t = otherTeam(t);
    out[t].push(p.slot);
  }
  out.A.sort((a, b) => a - b);
  out.B.sort((a, b) => a - b);
  return out;
}

/**
 * 한 팀 5자리를 만듭니다. picks = [{ slot, pos: 'GK'|'DF'|'MF'|'FW'|'auto' }] (사람만).
 * GK 는 한 명뿐(둘째부터는 DF), 사람이 안 고른 자리는 CPU(slot null)가 기본 틀대로 채웁니다.
 * 돌려주는 값은 GK, DF, MF, FW 순 5칸 [{ role, slot, num }].
 */
export function buildTeam(picks) {
  const seats = [];
  const count = { GK: 0, DF: 0, MF: 0, FW: 0 };
  const list = [...picks].sort((a, b) => a.slot - b.slot).slice(0, TEAM_SIZE);
  const autos = [];
  for (const p of list) {
    let pos = ROLES.includes(p.pos) ? p.pos : 'auto';
    if (pos === 'auto') { autos.push(p); continue; }
    if (pos === 'GK' && count.GK >= 1) pos = 'DF';
    seats.push({ role: pos, slot: p.slot });
    count[pos]++;
  }
  // 아무거나 고른 사람: 비어 있는 자리가 가장 많은 필드 포지션부터
  for (const p of autos) {
    let best = 'DF';
    for (const r of ['DF', 'MF', 'FW']) if (TEMPLATE[r] - count[r] > TEMPLATE[best] - count[best]) best = r;
    seats.push({ role: best, slot: p.slot });
    count[best]++;
  }
  // CPU: GK 가 없으면 무조건 GK, 그다음 모자란 자리가 가장 큰 포지션
  while (seats.length < TEAM_SIZE) {
    let best = 'GK';
    if (count.GK > 0) for (const r of ROLES) if (TEMPLATE[r] - count[r] > TEMPLATE[best] - count[best]) best = r;
    seats.push({ role: best, slot: null });
    count[best]++;
  }
  // 사람이 5명인데 아무도 GK 가 아니면 한 명(자동으로 고른 사람 먼저, 없으면 번호가 큰 사람)이 골키퍼를 맡음
  if (count.GK === 0) {
    const pick = [...seats].reverse().find((s) => autos.some((a) => a.slot === s.slot)) || [...seats].sort((a, b) => b.slot - a.slot)[0];
    count[pick.role]--;
    pick.role = 'GK';
    count.GK++;
  }
  seats.sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || (a.slot ?? 99) - (b.slot ?? 99));
  const used = { GK: 0, DF: 0, MF: 0, FW: 0 };
  for (const s of seats) s.num = NUMBERS[s.role][used[s.role]++ % NUMBERS[s.role].length];
  return seats;
}

/** 폰 목록 [{ slot, team, pos }] → { A: 5칸, B: 5칸, teams: assignTeams 결과 } */
export function planMatch(list) {
  const teams = assignTeams(list.map((p) => ({ slot: p.slot, team: p.team })));
  const by = new Map(list.map((p) => [p.slot, p]));
  const mk = (t) => buildTeam(teams[t].map((slot) => ({ slot, pos: by.get(slot).pos })));
  return { A: mk('A'), B: mk('B'), teams };
}
