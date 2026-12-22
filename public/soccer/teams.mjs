// 동네 축구: 팀 나누기·자리(포지션) 정하기. 순수 로직이라 Node 시험에서 그대로 부릅니다.
// 폰 최대 12명, 한 팀 6명(GK 1 · DF 2 · MF 2 · FW 1). 빈자리는 CPU가 채웁니다.
export const TEAM_SIZE = 6;
export const MAX_PLAYERS = TEAM_SIZE * 2;
export const ROLES = ['GK', 'DF', 'MF', 'FW'];
const TEMPLATE = { GK: 1, DF: 2, MF: 2, FW: 1 };
const NUMBERS = { GK: [1, 12], DF: [4, 5, 3, 2, 15], MF: [8, 6, 10, 14, 16], FW: [9, 11, 7, 17, 19] };
export const otherTeam = (t) => (t === 'A' ? 'B' : 'A');

/**
 * 폰들을 두 팀으로 나눕니다. list = [{ slot, team: 'A' | 'B' | 'auto' }]
 * 직접 고른 팀을 먼저 지키되 한 팀은 6명까지, 넘치면 반대 팀으로 갑니다. 'auto' 는 사람이 적은 팀으로(같으면 번갈아).
 * 돌려주는 값 { A: [slot...], B: [slot...] } 는 슬롯 번호 순입니다.
 */
export function assignTeams(list) {
  const out = { A: [], B: [] };
  const rest = [];
  for (const p of [...list].sort((a, b) => a.slot - b.slot)) {
    if (p.team === 'A' || p.team === 'B') {
      const t = out[p.team].length < TEAM_SIZE ? p.team : otherTeam(p.team);
      if (out[t].length < TEAM_SIZE) out[t].push(p.slot);
      else rest.push(p); // 둘 다 가득(13명 이상): 들어갈 자리가 없음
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
 * 한 팀 6자리를 만듭니다. picks = [{ slot, pos: 'GK'|'DF'|'MF'|'FW'|'auto' }] (사람만).
 * 골키퍼 지원자가 없으면 CPU가 맡고, 팀이 전부 사람이면 마지막 슬롯이 맡습니다.
 * 돌려주는 값은 GK, DF, MF, FW 순 6칸 [{ role, slot, num }].
 */
export function buildTeam(picks) {
  const list = [...picks].sort((a, b) => a.slot - b.slot).slice(0, TEAM_SIZE);
  const keeper = list.find((p) => p.pos === 'GK') ?? (list.length === TEAM_SIZE ? list.at(-1) : null);
  const seats = [{ role: 'GK', slot: keeper?.slot ?? null }];
  const count = { DF: 0, MF: 0, FW: 0 };
  const autos = [];
  for (const p of list) {
    if (p === keeper) continue;
    if (!ROLES.includes(p.pos)) { autos.push(p.slot); continue; }
    // 골키퍼를 여러 명이 선택하면 첫 지원자 외에는 수비를 맡습니다.
    const role = p.pos === 'GK' ? 'DF' : p.pos;
    seats.push({ role, slot: p.slot });
    count[role]++;
  }
  // 자동 선택한 사람부터 필드에 배치하고 남는 자리는 CPU가 채웁니다.
  while (seats.length < TEAM_SIZE) {
    let best = 'DF';
    for (const r of ['MF', 'FW']) if (TEMPLATE[r] - count[r] > TEMPLATE[best] - count[best]) best = r;
    seats.push({ role: best, slot: autos.shift() ?? null });
    count[best]++;
  }
  seats.sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || (a.slot ?? 99) - (b.slot ?? 99));
  const used = { GK: 0, DF: 0, MF: 0, FW: 0 };
  for (const s of seats) s.num = NUMBERS[s.role][used[s.role]++ % NUMBERS[s.role].length];
  return seats;
}

/**
 * 경기 중에 들어온 폰이 맡을 선수 id. 접속 중인 사람이 적은 팀의 CPU(FW → MF → DF → GK), 없으면 나간 사람의 선수.
 * players = [{ id, team: 0|1, role, slot }], online = 이미 뛰고 있는 폰 자리 Set
 */
export function pickJoinSeat(players, online) {
  const humans = [0, 1].map((t) => players.filter((p) => p.team === t && p.slot != null && online.has(p.slot)).length);
  const rank = { FW: 0, MF: 1, DF: 2, GK: 3 };
  // 잠깐 끊긴 사람의 자리는 두 팀에 CPU 자리가 하나도 없을 때만 내줍니다.
  for (const free of [(p) => p.slot == null, (p) => p.slot != null && !online.has(p.slot)]) {
    for (const t of humans[1] < humans[0] ? [1, 0] : [0, 1]) {
      const c = players.filter((p) => p.team === t && free(p)).sort((a, b) => rank[a.role] - rank[b.role] || a.id - b.id)[0];
      if (c) return c.id;
    }
  }
  return null;
}

/** 폰 목록 [{ slot, team, pos }] → { A: 6칸, B: 6칸, teams: assignTeams 결과 } */
export function planMatch(list) {
  const teams = assignTeams(list.map((p) => ({ slot: p.slot, team: p.team })));
  const by = new Map(list.map((p) => [p.slot, p]));
  const mk = (t) => buildTeam(teams[t].map((slot) => ({ slot, pos: by.get(slot).pos })));
  return { A: mk('A'), B: mk('B'), teams };
}
