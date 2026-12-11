// 마피아 게임(마피아) 순수 규칙: 역할 배분, 밤 처리, 투표 집계, 승리 판정, 봇 선택.
// DOM·three 없이 node 시험이 그대로 불러 쓸 수 있습니다. 난수는 rand()(0~1)를 받아 결정적으로 돌릴 수 있습니다.

export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 10;
export const ROLES = ['mafia', 'doctor', 'police', 'citizen'];
export const ROLE_KO = { mafia: '마피아', doctor: '의사', police: '경찰', citizen: '시민' };

// 인원별 역할 수: 마피아 4~5명 1, 6~8명 2, 9~10명 3. 의사·경찰은 1명씩, 나머지는 시민.
export function roleCounts(n) {
  const count = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, n | 0));
  const mafia = count <= 5 ? 1 : count <= 8 ? 2 : 3;
  return { mafia, doctor: 1, police: 1, citizen: count - mafia - 2 };
}

export function shuffle(arr, rand = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// slots: 참가 자리 번호 배열 → { [slot]: role }
export function assignRoles(slots, rand = Math.random) {
  const c = roleCounts(slots.length);
  const pool = [];
  for (const r of ROLES) for (let i = 0; i < c[r]; i++) pool.push(r);
  const order = shuffle(pool, rand);
  const out = {};
  slots.forEach((s, i) => { out[s] = order[i]; });
  return out;
}

const pickOne = (arr, rand) => (arr.length ? arr[Math.min(arr.length - 1, Math.floor(rand() * arr.length))] : null);

// 마피아 합의: 살아 있는 마피아들이 고른 표 중 가장 많은 쪽. 동률은 무작위, 표가 없으면 null.
export function mafiaConsensus(mafiaVotes, aliveMafia, aliveAll, rand = Math.random) {
  const counts = new Map();
  for (const m of aliveMafia) {
    const t = mafiaVotes[m];
    if (t && aliveAll.includes(t)) counts.set(t, (counts.get(t) || 0) + 1);
  }
  if (!counts.size) return null;
  const max = Math.max(...counts.values());
  const top = [...counts.entries()].filter(([, c]) => c === max).map(([t]) => t).sort((a, b) => a - b);
  return pickOne(top, rand);
}

// 밤 결과. alive: 살아 있는 자리들, roles: 자리→역할.
// mafiaVotes: {마피아자리: 표적}, doctorSave: 살릴 자리, policeCheck: 조사할 자리
export function resolveNight({ alive, roles, mafiaVotes = {}, doctorSave = null, policeCheck = null, rand = Math.random }) {
  const aliveMafia = alive.filter((s) => roles[s] === 'mafia');
  const doctorAlive = alive.some((s) => roles[s] === 'doctor');
  const policeSlot = alive.find((s) => roles[s] === 'police') ?? null;
  const target = mafiaConsensus(mafiaVotes, aliveMafia, alive, rand);
  const save = doctorAlive && doctorSave && alive.includes(doctorSave) ? doctorSave : null;
  const saved = target != null && save === target;
  const killed = target != null && !saved ? target : null;
  let check = null;
  if (policeSlot != null && policeCheck && alive.includes(policeCheck) && policeCheck !== policeSlot) {
    check = { by: policeSlot, target: policeCheck, isMafia: roles[policeCheck] === 'mafia' };
  }
  return { target, saved, killed, check };
}

// 낮 투표 집계. votes: {투표자: 표적 또는 0(기권)}. 죽은 사람의 표·죽은 표적은 세지 않습니다.
// 최다 득표가 한 명일 때만 처형 후보(동률이면 아무도 안 죽음).
export function tallyVotes(votes, alive) {
  const counts = {};
  let skips = 0;
  let cast = 0;
  for (const voter of alive) {
    if (!(voter in votes)) continue;
    const t = votes[voter];
    cast++;
    if (!t || !alive.includes(t) || t === voter) { skips++; continue; }
    counts[t] = (counts[t] || 0) + 1;
  }
  const entries = Object.entries(counts).map(([s, c]) => [Number(s), c]);
  const max = entries.length ? Math.max(...entries.map((e) => e[1])) : 0;
  const top = entries.filter((e) => e[1] === max).map((e) => e[0]).sort((a, b) => a - b);
  return { counts, skips, cast, max, top, tie: top.length > 1, candidate: top.length === 1 ? top[0] : null };
}

// 최후 변론 뒤 찬반. verdicts: {투표자: true(처형)|false(살림)}. 후보 본인은 제외. 찬성이 반대보다 많아야 처형.
export function tallyVerdict(verdicts, alive, target) {
  let yes = 0;
  let no = 0;
  for (const v of alive) {
    if (v === target || !(v in verdicts)) continue;
    if (verdicts[v]) yes++; else no++;
  }
  return { yes, no, execute: yes > no };
}

// 승리 판정: 마피아가 다 죽으면 시민팀, 마피아 수가 나머지 이상이면 마피아팀.
export function checkWin(alive, roles) {
  const m = alive.filter((s) => roles[s] === 'mafia').length;
  const o = alive.length - m;
  if (m === 0) return 'town';
  if (m >= o) return 'mafia';
  return null;
}

// ---------- 봇 ----------
// 봇은 자기 역할 말고는 모릅니다. (경찰 봇은 찾은 마피아를 기억해 표를 모읍니다.)
export function botNightPick(role, me, { alive, roles, mates = [], lastSaved = null }, rand = Math.random) {
  const others = alive.filter((s) => s !== me);
  if (role === 'mafia') return pickOne(others.filter((s) => !mates.includes(s) && roles[s] !== 'mafia'), rand);
  if (role === 'doctor') return pickOne(alive.filter((s) => s !== lastSaved), rand);
  if (role === 'police') return pickOne(others, rand);
  return null;
}

export function botVotePick(role, me, { alive, roles, mates = [], known = {} }, rand = Math.random) {
  const others = alive.filter((s) => s !== me);
  if (role === 'mafia') {
    const pool = others.filter((s) => !mates.includes(s) && roles[s] !== 'mafia');
    return rand() < 0.12 ? 0 : pickOne(pool, rand);
  }
  const caught = others.filter((s) => known[s] === 'mafia');
  if (caught.length) return pickOne(caught, rand);
  const clear = others.filter((s) => known[s] !== 'clear');
  return rand() < 0.1 ? 0 : pickOne(clear.length ? clear : others, rand);
}
