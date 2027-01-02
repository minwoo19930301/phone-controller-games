// HUE CLASH 규칙: 피해·탄약·부활 판정. 사람 알아보기(옷 색 특징값·조준)는 /common/ar-person/person.mjs 입니다.
// DOM 이 없는 순수 함수라 폰·큰 화면·node 시험이 같이 씁니다. 사진은 어디에도 저장하거나 보내지 않습니다.

import { identify, similarity, adapt, validDescriptor, distanceFor, MARGIN, MATCH_MIN } from '../common/ar-person/person.mjs';
export { BINS, rgbToHsv, histogram, meanColor, makeDescriptor, averageDescriptors, validDescriptor, similarity, MATCH_MIN, MARGIN, LOOKALIKE, identify, lookalikes, suggestColor, adapt, regions, pickTarget, distanceFor, identifyIn, aimAt } from '../common/ar-person/person.mjs';

export const MAX_PLAYERS = 20;
export const HP = 100;
export const RESPAWN_MS = 6000;
export const PROTECT_MS = 3000; // 부활 직후 보호(쏘면 바로 풀립니다)
export const WEAPONS = [
  { id: 'pulse', name: '펄스', mag: 12, cool: 320, reload: 1300, dmg: 20, near: 6, far: 16, floor: 0.5, pad: 0.04 },
  { id: 'burst', name: '스캐터', mag: 4, cool: 900, reload: 1900, dmg: 46, near: 2.5, far: 7, floor: 0.15, pad: 0.14 },
  { id: 'lance', name: '랜스', mag: 3, cool: 1500, reload: 2400, dmg: 55, near: 30, far: 40, floor: 1, pad: 0 }
];
export const RELOAD_EARLY_MS = 250; // 폰이 장전을 마치고 쏜 첫 발이 네트워크 차이로 조금 일찍 와도 받습니다
export const LIMB = 0.6; // 팔다리는 몸통 피해의 60%

export function damageFor(w, zone, dist, conf = 1) {
  const g = WEAPONS[w];
  if (!g || (zone !== 'torso' && zone !== 'limb')) return 0;
  const k = dist <= g.near ? 1 : dist >= g.far ? g.floor : 1 - (1 - g.floor) * (dist - g.near) / (g.far - g.near);
  return Math.max(1, Math.round(g.dmg * k * (zone === 'limb' ? LIMB : 1) * conf));
}

// 옷 색을 안 보고 '보이는 사람 = 상대'로 해도 되는 판인지. people: [{ d, here: 연결됨, playing: 판에 있음 }]
export function isDuel(people) {
  const here = people.filter((p) => p.here);
  if (here.length === 2) {
    // 옷을 등록한 사람이 잠깐 끊긴 것뿐이면 그 사람을 쏜 것이 남은 상대에게 들어가면 안 됩니다.
    return !people.some((p) => !p.here && p.d) || here.every((p) => !p.d);
  }
  // 등록 없이 하던 둘의 판은 나중에 온 사람이 옷을 등록할 때까지 그대로 이어집니다.
  const pair = here.filter((p) => p.playing);
  return pair.length === 2 && pair.some((p) => !p.d) && here.every((p) => p.playing || !p.d);
}

// ---------- 판 ----------
export function createMatch({ mode = 'ffa', durationMs = 180000, now = 0 } = {}) {
  return { mode, start: now, end: now + durationMs, players: new Map(), teamScore: { A: 0, B: 0 } };
}
export function addPlayer(m, slot, { team = 'A', d = null, now = 0, protect = true } = {}) {
  let p = m.players.get(slot);
  if (p) { if (d) { p.d = d; p.d0 = d; } return p; }
  p = { slot, team, d, d0: d, hp: HP, ammo: WEAPONS.map((g) => g.mag), reloadW: -1, reloadEnd: 0, nextShot: 0, downUntil: 0, safeUntil: protect ? now + PROTECT_MS : 0, kills: 0, downs: 0, score: 0, shots: 0, hits: 0, away: false };
  m.players.set(slot, p);
  return p;
}
export const isDown = (p, now) => p.downUntil > now;
export function tick(m, now) {
  const events = [];
  for (const p of m.players.values()) {
    if (p.reloadW >= 0 && now >= p.reloadEnd) { p.ammo[p.reloadW] = WEAPONS[p.reloadW].mag; p.reloadW = -1; events.push({ k: 'loaded', slot: p.slot }); }
    if (p.downUntil && now >= p.downUntil) { p.downUntil = 0; p.hp = HP; p.ammo = WEAPONS.map((g) => g.mag); p.safeUntil = now + PROTECT_MS; events.push({ k: 'respawn', slot: p.slot }); }
  }
  return events;
}
export function reload(m, slot, w, now) {
  const p = m.players.get(slot);
  if (!p || !WEAPONS[w] || isDown(p, now) || p.reloadW === w || p.ammo[w] >= WEAPONS[w].mag) return false;
  p.reloadW = w; p.reloadEnd = now + WEAPONS[w].reload;
  return true;
}

const SURE = 0.82;
// 폰은 여러 장면을 이어 보고 정한 사람(v)을 같이 보냅니다. 한 번 본 특징값보다 믿을 만하지만, 특징값과 너무 다르면 쓰지 않습니다.
function decide(d, v, others, two) {
  const id = identify(d, others.filter((q) => two || q.d).map((q) => ({ slot: q.slot, d: q.d })), { anyPerson: two });
  if (two || v === undefined) return id;
  // 폰이 아직 모르겠다고 해도(방금 화면에 들어온 사람) 옷이 뚜렷하게 같으면 인정합니다. 지나가는 사람은 이만큼 닮지 않습니다.
  if (v === null) return id.conf === 1 && id.score >= SURE ? id : { slot: null, conf: 0, why: id.why || 'stranger' };
  if (id.slot === v) return id;
  const p = others.find((q) => q.slot === v && q.d), score = p && d ? similarity(d, p.d) : 0;
  if (!p || score < 0.5 || (id.score || 0) - score > 0.15) return id;
  return { slot: v, conf: score >= MATCH_MIN ? 1 : 0.5, why: null, score, gap: 0 };
}

// shot: { w, zone: 'torso'|'limb'|null, size: 사람 키/화면 높이, d: 본 사람의 특징값, v: 폰이 알아본 자리(없으면 특징값만) }
export function fire(m, slot, shot, now) {
  const p = m.players.get(slot);
  const w = Number(shot && shot.w);
  const g = WEAPONS[w];
  if (!p || !g) return { k: 'ignore' };
  if (now >= m.end) return { k: 'ignore' };
  if (isDown(p, now)) return { k: 'ignore' };
  if (p.reloadW === w) {
    if (now < p.reloadEnd - RELOAD_EARLY_MS) return { k: 'reloading' };
    p.ammo[w] = g.mag; p.reloadW = -1;
  }
  if (p.ammo[w] <= 0) return { k: 'empty' };
  if (now < p.nextShot) return { k: 'ignore' };
  // 네트워크가 몰려 두 발이 붙어 와도 버려지지 않게 간격은 70%만 따집니다.
  p.nextShot = now + g.cool * 0.7;
  p.ammo[w] -= 1;
  if (p.reloadW >= 0) p.reloadW = -1; // 무기를 바꿔 쏘면 장전은 취소
  p.shots += 1;
  p.safeUntil = 0;
  if (shot.zone !== 'torso' && shot.zone !== 'limb') return { k: 'miss', why: 'nobody' };
  // '둘이면 아무 사람이나'는 방에 있는 사람 수로 정합니다(큰 화면이 m.anyPerson 에 넣음). 셋이 있는데 둘만 등록한 판에 켜지면 안 됩니다.
  const two = m.anyPerson ?? m.players.size === 2;
  const others = [...m.players.values()].filter((q) => q.slot !== slot && !(two && q.away));
  const d = validDescriptor(shot.d) ? shot.d : null;
  const id = decide(d, shot.v, others, two);
  if (id.slot == null) return { k: 'miss', why: id.why };
  const v = m.players.get(id.slot);
  if (v.away) return { k: 'miss', why: 'away', victim: v.slot };
  if (m.mode === 'team' && v.team === p.team) return { k: 'miss', why: 'friend', victim: v.slot };
  if (isDown(v, now)) return { k: 'miss', why: 'down', victim: v.slot };
  if (now < v.safeUntil) return { k: 'miss', why: 'shield', victim: v.slot };
  const dist = distanceFor(Number(shot.size) || 0.4);
  const dmg = Math.min(v.hp, damageFor(w, shot.zone, dist, id.conf));
  v.hp -= dmg;
  p.hits += 1;
  p.score += dmg;
  if (d && !two && id.conf === 1 && id.gap >= MARGIN * 1.5) v.d = adapt(v.d, d, v.d0);
  const down = v.hp <= 0;
  if (down) {
    v.downUntil = now + RESPAWN_MS; v.downs += 1; v.reloadW = -1;
    p.kills += 1; p.score += 50;
    if (m.mode === 'team') m.teamScore[p.team] += 1;
  }
  return { k: down ? 'tag' : 'hit', victim: v.slot, dmg, hp: v.hp, zone: shot.zone, dist, half: id.conf < 1 };
}

export function ranking(m) {
  const list = [...m.players.values()].sort((a, b) => b.kills - a.kills || b.score - a.score || a.downs - b.downs || a.slot - b.slot);
  let rank = 0, prev = null;
  return list.map((p, i) => {
    const key = `${p.kills}|${p.score}|${p.downs}`;
    if (key !== prev) { rank = i + 1; prev = key; }
    return { slot: p.slot, team: p.team, rank, kills: p.kills, downs: p.downs, score: p.score, shots: p.shots, hits: p.hits };
  });
}
export function winningTeam(m) {
  if (m.teamScore.A !== m.teamScore.B) return m.teamScore.A > m.teamScore.B ? 'A' : 'B';
  const sum = (t) => [...m.players.values()].filter((p) => p.team === t).reduce((a, p) => a + p.score, 0);
  const a = sum('A'), b = sum('B');
  return a === b ? null : a > b ? 'A' : 'B';
}
