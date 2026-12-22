// 산 넘어 산 진행 규칙(순수 로직, DOM 없음). 큰 화면(game.js)과 시험(scripts/test-chain.mjs)이 같이 씁니다.
// 한 줄(chain)을 처음부터 따라 하고 끝에서 하나를 보탭니다. 사람이 많으면 한 줄을 몇 박씩 나눠 이어 갑니다(seg),
// 그래서 내 차례가 40초 안에 돌아옵니다. 차례가 아닌 사람은 같이 따라 하며 덤 점수를 받습니다(mirror).
import { MOVES, SHAPE_IDS } from './shapes.mjs';

export const MAX_PLAYERS = 20;
export const MODES = ['survival', 'team', 'together'];
export const WAIT_LIMIT = 40; // 초
export const GAP_MS = 800; // 한 박이 끝나고 다음 박까지(판정·효과)
export const HEARTS = { survival: { easy: 3, normal: 2, hard: 2 }, together: { easy: 5, normal: 4, hard: 3 }, team: { easy: 4, normal: 3, hard: 2 } };
export const CAP = { survival: 20, together: 24, team: 14 }; // 이만큼 쌓으면 정상 정복
const WINDOW = { easy: 3000, normal: 2700, hard: 2400 };
export const MIN_WINDOW = 2100;

export const windowMs = (difficulty, lap) => Math.max(MIN_WINDOW, (WINDOW[difficulty] || WINDOW.normal) - lap * 45);
export const beatSec = (difficulty, lap) => (windowMs(difficulty, lap) + GAP_MS) / 1000;

// 한 번에 같이 앞에 서는 사람 수(조는 많아야 네 개)와, 그 조가 이어서 맡는 박 수.
// 40초에는 박 말고도 새 동작 고르기·미리 보기 같은 사이 시간이 들어가므로 박에는 그 가운데 일부(BEAT_BUDGET)만 씁니다.
export const crewSize = (n) => Math.max(1, Math.ceil(n / 4));
// 다 같이·편 대결은 조에서 이만큼이 맞혀야 넘어갑니다. 한 명만 맞혀도 되면 사람이 많을수록 쉬워집니다.
export const needOf = (crew) => Math.ceil(crew * 0.75);
// 둘셋이 한 조라 모두 맞혀야 하는 인원이면 함께 쓰는 하트를 그만큼 더 줍니다
export const sharedHearts = (mode, difficulty, n) => { const c = crewSize(n); return HEARTS[mode][difficulty] + (c > 1 && needOf(c) === c ? c : 0); };
export const SUDDEN_MS = 210000; // 서바이벌이 이만큼 길어지면 막판(하트 하나, 더 빠른 박)
export const beatMs = (m, step) => (step.kind === 'add' ? ADD_WINDOW : windowMs(m.difficulty, step.lap + (m.sudden ? 8 : 0)));
const BEAT_BUDGET = 18;
export function segment(n, difficulty = 'normal', lap = 0) {
  const units = Math.ceil(n / crewSize(n));
  if (units <= 1) return 99;
  return Math.max(1, Math.min(8, Math.floor(BEAT_BUDGET / ((units - 1) * beatSec(difficulty, lap)))));
}

// 화면이 쓰는 사이 시간. 사람이 많으면(7명부터) 줄입니다. 큰 화면과 시험이 같은 값을 씁니다.
export const ADD_WINDOW = 3000;
export function timing(n) {
  const many = n > 6;
  return { readyAtLap: !many, pick: many ? 900 : 1800, preview: many ? 420 : 700, previewAll: many ? 2600 : 3600, previewTail: 300, ok: 450, added: many ? 1100 : 1400, fail: many ? 1200 : 1500 };
}
// 한 박은 여덟 칸(쿵 짝 여섯 칸 동안 하고, 두 칸 동안 판정). 준비 숫자도 같은 빠르기로 셉니다: 3·2·1, 적은 인원은 '준비' 한 칸 더
export const pulseMs = (win) => win / 6;
export const readyPulses = (n) => (n > 6 ? 3 : 4);
export const readyMs = (n, win) => readyPulses(n) * pulseMs(win);
// 줄이 길어져도 미리 보기가 늘어지지 않게 한 칸 시간을 줄입니다
export const previewItem = (n, len) => Math.max(160, Math.min(timing(n).preview, Math.round(timing(n).previewAll / Math.max(1, len))));

export function createMatch({ mode = 'survival', difficulty = 'normal', slots = [], rand = Math.random } = {}) {
  const m = {
    mode, difficulty, rand,
    players: new Map(), // slot -> { slot, hearts, alive, score, steps, team, gone }
    order: [], chains: mode === 'team' ? [[], []] : [[]], cursor: mode === 'team' ? [0, 0] : [0],
    best: [0, 0], teamHearts: [0, 1].map(() => sharedHearts('team', difficulty, slots.length)), hearts: sharedHearts('together', difficulty, slots.length), sudden: false,
    team: 0, crew: [], left: 0, lap: 0, idx: [0, 0], /* idx: 편마다 지금 차례인 자리 */ fails: 0, addFails: 0, over: null, started: slots.length, beat: 0
  };
  for (const s of slots) addPlayer(m, s);
  return m;
}
export function addPlayer(m, slot) {
  const old = m.players.get(slot);
  if (old) { old.gone = false; return old; }
  const team = m.mode === 'team' ? (teamCount(m, 0) <= teamCount(m, 1) ? 0 : 1) : 0;
  const p = { slot, hearts: HEARTS.survival[m.difficulty], alive: true, score: 0, steps: 0, team, gone: false, outAt: 0 };
  if (m.sudden) p.hearts = 1;
  m.players.set(slot, p);
  m.order.push(slot);
  if (m.beat > 0) m.started = Math.max(m.started, [...m.players.values()].filter((q) => !q.gone).length);
  else m.started = m.players.size;
  return p;
}
export function removePlayer(m, slot) {
  const p = m.players.get(slot);
  if (!p) return;
  p.gone = true;
  m.crew = m.crew.filter((s) => s !== slot);
}
const teamCount = (m, t) => [...m.players.values()].filter((p) => p.team === t && !p.gone).length;
export const canLead = (m, p) => p && !p.gone && (m.mode !== 'survival' || p.alive);
const pool = (m) => m.order.filter((s) => { const p = m.players.get(s); return canLead(m, p) && (m.mode !== 'team' || p.team === m.team); });

// 다음 조를 뽑습니다(돌아가며)
function nextCrew(m) {
  const list = pool(m);
  if (!list.length) return [];
  // 편 대결의 조 크기도 두 편을 합친 인원으로 정해야 박 수(segment)와 맞습니다
  const size = Math.min(crewSize([...m.players.values()].filter((p) => canLead(m, p)).length), list.length);
  const k = m.mode === 'team' ? m.team : 0;
  const at = m.cursor[k];
  // cursor 는 order 의 위치라서 사람이 빠지거나 탈락해도 순서가 흔들리지 않습니다
  const out = [];
  for (let i = 0; i < m.order.length && out.length < size; i++) {
    const idx = (at + i) % m.order.length;
    if (list.includes(m.order[idx])) { out.push(m.order[idx]); m.cursor[k] = (idx + 1) % m.order.length; }
  }
  return out;
}

// 다음에 앞에 설 조를 미리 봅니다(진행에는 손대지 않아요). 큰 화면과 폰에 '다음은 누구'를 띄우는 데 씁니다.
export function peekCrew(m) {
  if (m.over) return [];
  const other = 1 - m.team;
  const team = m.mode === 'team' && m.teamHearts[other] > 0 && teamCount(m, other) ? other : m.team;
  return nextCrew({ ...m, team, cursor: m.cursor.slice() });
}
// 서바이벌이 길어지면 모두 하트 하나로(막판). 반환: 바뀌었는지
export function suddenDeath(m) {
  if (m.mode !== 'survival' || m.sudden || m.over) return false;
  m.sudden = true;
  let cut = false;
  for (const p of m.players.values()) if (p.hearts > 1) { p.hearts = 1; cut = true; }
  return cut;
}

export function offers(m, n = 3) {
  const bag = MOVES.slice();
  const last = m.chains[m.team][m.chains[m.team].length - 1];
  const out = [];
  while (out.length < n && bag.length) {
    const id = bag.splice(Math.floor(m.rand() * bag.length), 1)[0];
    if (id !== last) out.push(id);
  }
  return out;
}

// 다음에 할 한 박. { kind: 'repeat'|'add', index, len, motion, leads, newCrew, lapStart, team, offers? }
export function nextStep(m) {
  if (m.over) return null;
  const chain = m.chains[m.team];
  const index = m.idx[m.team];
  let newCrew = false;
  if (!m.crew.length || m.left <= 0) {
    const prev = m.crew.join();
    m.crew = nextCrew(m);
    // 편 대결도 두 편을 합친 인원으로 나눠야 40초 안에 다시 옵니다
    m.left = segment([...m.players.values()].filter((p) => canLead(m, p)).length, m.difficulty, m.lap);
    newCrew = m.crew.join() !== prev;
  }
  if (!m.crew.length) { checkOver(m); return null; }
  m.beat += 1;
  const kind = index >= chain.length ? 'add' : 'repeat';
  return { seq: m.beat, kind, index, len: chain.length, motion: kind === 'repeat' ? chain[index] : null, leads: m.crew.slice(), newCrew, lapStart: index === 0, team: m.team, lap: m.lap, offers: kind === 'add' ? offers(m) : null };
}

function swapTeam(m) {
  const other = 1 - m.team;
  if (m.mode === 'team' && m.teamHearts[other] > 0 && teamCount(m, other)) { m.team = other; m.crew = []; }
}
function endLap(m) {
  m.lap += 1;
  m.idx[m.team] = 0;
  m.fails = 0;
  m.addFails = 0;
  m.crew = [];
  swapTeam(m);
}

// results: Map/obj slot -> { ok, score, id }  (mirror 것도 같이). add 단계에서는 id 가 알아본 새 동작입니다.
export function resolve(m, step, results) {
  const get = (s) => (results instanceof Map ? results.get(s) : results[s]);
  const out = { pass: false, lost: [], out: [], added: null, lapEnd: false, retry: false, mirrors: [], leads: [], teamLost: false, hits: 0, need: 1 };
  const chain = m.chains[step.team];
  const leads = step.leads.filter((s) => { const p = m.players.get(s); return p && !p.gone; });
  for (const p of m.players.values()) {
    if (p.gone || step.leads.includes(p.slot)) continue;
    const r = get(p.slot);
    if (!r || !r.ok) continue;
    const bonus = step.kind === 'add' ? 0 : Math.round(r.score / 5);
    if (bonus) { p.score += bonus; out.mirrors.push({ slot: p.slot, bonus }); }
  }
  if (!leads.length) { m.crew = []; return { ...out, skipped: true }; } // 앞에 선 사람이 나감: 벌 없이 다음 사람

  if (step.kind === 'add') {
    const hit = leads.map((s) => ({ s, r: get(s) })).filter((x) => x.r && x.r.ok && x.r.id).sort((a, b) => b.r.score - a.r.score)[0];
    if (hit) {
      chain.push(hit.r.id);
      out.pass = true; out.added = hit.r.id; out.by = hit.s;
      const p = m.players.get(hit.s);
      p.score += 150; p.steps += 1;
      out.leads.push({ slot: hit.s, ok: true, gain: 150, score: hit.r.score });
    } else if (++m.addFails >= 2) { // 두 번 못 알아보면 제시한 것 중 하나를 넣고 넘어갑니다(벌 없음)
      out.added = step.offers[0]; out.auto = true;
      chain.push(out.added);
    } else { out.retry = true; return out; }
    m.best[step.team] = Math.max(m.best[step.team], chain.length);
    out.lapEnd = true;
    endLap(m);
    checkOver(m);
    return out;
  }

  for (const s of leads) {
    const r = get(s), ok = Boolean(r && r.ok), p = m.players.get(s);
    if (ok) { const gain = 100 + r.score; p.score += gain; p.steps += 1; out.hits += 1; out.leads.push({ slot: s, ok, gain, score: r.score }); }
    else {
      out.leads.push({ slot: s, ok, gain: 0, score: r ? r.score : 0 });
      if (m.mode === 'survival') {
        p.hearts -= 1; out.lost.push(s);
        if (p.hearts <= 0) { p.alive = false; p.outAt = m.beat; out.out.push(s); }
      }
    }
  }
  out.need = m.mode === 'survival' ? 1 : needOf(leads.length);
  out.pass = out.hits >= out.need;
  if (out.pass) {
    m.idx[step.team] = step.index + 1;
    m.left -= 1;
    m.fails = 0;
    m.crew = m.crew.filter((s) => canLead(m, m.players.get(s)));
    if (m.left <= 0) swapTeam(m); // 편 대결은 맡은 박이 끝나면 상대 편 차례(각자 자기 줄을 이어 가요)
  } else {
    if (m.mode === 'together') m.hearts -= 1;
    if (m.mode === 'team') { m.teamHearts[step.team] -= 1; out.teamLost = true; }
    m.fails += 1;
    m.crew = [];
    // 인원이 적으면 다음 사람은 처음부터(원래 놀이), 많으면 틀린 자리부터 이어받습니다
    m.idx[step.team] = pool(m).length <= 3 ? 0 : step.index;
    swapTeam(m); // 틀리면 상대 편 차례
  }
  checkOver(m);
  return out;
}

export function checkOver(m) {
  if (m.over) return m.over;
  const here = [...m.players.values()].filter((p) => !p.gone);
  if (!here.length) m.over = { why: 'empty' };
  else if (m.mode === 'survival') {
    const alive = here.filter((p) => p.alive);
    if (!alive.length) m.over = { why: 'allout' };
    // 잠깐 끊긴 것만으로 끝내지 않게, 누군가 실제로 탈락한 뒤에만 마지막 한 명을 가립니다
    else if (alive.length === 1 && m.started > 1 && [...m.players.values()].some((p) => !p.alive)) m.over = { why: 'last', winner: alive[0].slot };
  } else if (m.mode === 'together') {
    if (m.hearts <= 0) m.over = { why: 'hearts' };
  } else {
    const alive = [0, 1].filter((t) => m.teamHearts[t] > 0 && here.some((p) => p.team === t));
    const solo = !here.some((p) => p.team === 1) || !here.some((p) => p.team === 0);
    if (!alive.length) m.over = { why: 'teams', team: m.best[0] === m.best[1] ? -1 : m.best[0] > m.best[1] ? 0 : 1 };
    else if (alive.length === 1) {
      const t = alive[0];
      if (!solo && m.best[t] > m.best[1 - t]) m.over = { why: 'teams', team: t };
      else m.team = t;
    }
  }
  if (!m.over && Math.max(...m.chains.map((c) => c.length)) >= CAP[m.mode]) m.over = { why: 'summit', team: m.best[0] >= m.best[1] ? 0 : 1 };
  return m.over;
}

export function ranking(m) {
  const list = [...m.players.values()];
  list.sort((a, b) => (m.mode === 'survival' ? Number(b.alive) - Number(a.alive) || (a.alive ? b.hearts - a.hearts : b.outAt - a.outAt) : 0) || b.score - a.score || a.slot - b.slot);
  return list.map((p, i) => ({ slot: p.slot, rank: i + 1, score: p.score, steps: p.steps, alive: p.alive, team: p.team }));
}
export const isShape = (id) => SHAPE_IDS.includes(id);
