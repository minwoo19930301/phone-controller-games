// 마피아 게임 순수 규칙: 역할 배분, 진행 시간, 밤 처리, 투표 집계, 승리 판정, 봇 선택.
// DOM·three 없이 node 시험이 그대로 불러 쓸 수 있습니다. 난수는 rand()(0~1)를 받아 결정적으로 돌릴 수 있습니다.

export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 20;
export const ROLES = ['mafia', 'doctor', 'police', 'soldier', 'reporter', 'citizen'];
export const ROLE_KO = { mafia: '마피아', doctor: '의사', police: '경찰', soldier: '군인', reporter: '기자', citizen: '시민' };
export const ROLE_HINT = {
  mafia: '밤에 한 명을 노려요',
  doctor: '밤마다 한 명을 지켜요',
  police: '밤마다 한 명이 마피아인지 알아봐요',
  soldier: '마피아의 습격을 한 번 버텨요',
  reporter: '딱 한 번, 누군가의 정체를 모두에게 알려요',
  citizen: '토론으로 마피아를 찾아요'
};
export const SOLDIER_FROM = 7; // 특수 직업: 이 인원부터 군인
export const REPORTER_FROM = 13; // 이 인원부터 기자

// 자리 색. 15번부터는 앞 색과 헷갈리지 않고 검은 글자가 읽히는 색으로 따로 골랐습니다(three.js 가 읽을 수 있게 16진수).
const BASE_COLORS = ['#ff5a5f', '#3ab4ff', '#ffc93c', '#5ee07a', '#c77dff', '#ff8fd1', '#3ee6d6', '#ff9b3d', '#b6f03c', '#f4f6fa', '#88a5ff', '#ff965f', '#78edbd', '#ff77a1', '#ead2a4', '#cbbdff', '#a4e7ff', '#ff5fd0', '#3dbd8b', '#c98d5c'];
function hue(h) {
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (0.6 - 0.4 * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return `#${[f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
export const slotColor = (slot) => BASE_COLORS[slot - 1] || hue((slot * 137.508) % 360);
// '1번째' 대신 '첫 번째'로 읽히게(한국어 화면에서만 씁니다)
const ORDINALS = ['', '첫', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열'];
export const koOrdinal = (text) => String(text).replace(/(\d+)번째/g, (m, n) => (ORDINALS[n] ? `${ORDINALS[n]} 번째` : m));

// 인원별 구성: [마피아, 경찰, 의사, 첫날 밤 평화]. scripts/test-mafia-balance.mjs 의 승률표(양 팀 40~60%)로 맞춘 값입니다.
// '첫날 밤 평화'는 첫 번째 밤에 습격이 없다는 뜻입니다(마피아끼리 확인만).
const TABLE = {
  4: [1, 1, 1, false], 5: [1, 1, 1, false], 6: [1, 0, 1, false], 7: [2, 1, 1, true], 8: [2, 1, 1, true],
  9: [2, 1, 1, true], 10: [2, 1, 1, false], 11: [2, 1, 1, false], 12: [3, 2, 1, false], 13: [3, 2, 1, false],
  14: [4, 2, 1, true], 15: [4, 2, 1, true], 16: [4, 2, 1, true], 17: [4, 2, 1, true], 18: [4, 2, 1, false],
  19: [4, 2, 1, false], 20: [5, 3, 1, false]
};
const clampN = (n) => Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, n | 0));
export const peaceFirstNight = (n) => TABLE[clampN(n)][3];

// extras: 특수 직업(군인·기자)을 쓸지
export function roleCounts(n, extras = true) {
  const count = clampN(n);
  const [mafia, police, doctor] = TABLE[count];
  const soldier = extras && count >= SOLDIER_FROM ? 1 : 0;
  const reporter = extras && count >= REPORTER_FROM ? 1 : 0;
  return { mafia, doctor, police, soldier, reporter, citizen: count - mafia - police - doctor - soldier - reporter };
}

// 큰 판에서는 밤에 두 명이 노려집니다(시간 안에 끝나도록).
export const nightKills = (aliveCount) => (aliveCount >= 13 ? 2 : 1);

// 토론 시간. 'auto' 는 작은 판일수록 길게. 13명부터는 낮이 여러 번이라 45초까지만(밤 없는 마지막 재판으로 끝나는 판이 늘지 않게).
export function discussSeconds(choice, n) {
  const cap = n >= 13 ? 45 : 90;
  return Math.min(cap, Number(choice) || (n <= 8 ? 90 : n <= 12 ? 60 : 45));
}

// ---------- 진행 시간(초). 방이 15분에 닫히므로 한 판이 12분 안에 끝나야 합니다. ----------
// 게임 시작 뒤 이 시간이 지나면 다음은 밤 없이 '마지막 재판'. 한 바퀴를 끝까지 다 써도 12분(720초)을 넘지 않게 잡습니다.
export function lastCall({ discuss = 45, defense = false } = {}) {
  const extra = defense ? stageSeconds('defense') + stageSeconds('verdict') : 0;
  const round = stageSeconds('night', { alive: 20 }) + stageSeconds('dawn') + discuss + stageSeconds('vote', { alive: 20 }) + stageSeconds('tally') + stageSeconds('exec') + extra;
  const finale = stageSeconds('day', { final: true }) + stageSeconds('vote') + stageSeconds('tally') + stageSeconds('exec');
  return 720 - round - finale - 10;
}
export function stageSeconds(stage, { alive = 8, discuss = 45, final = false } = {}) {
  const big = alive >= 13;
  switch (stage) {
    case 'roles': return 16;
    case 'night': return big ? 24 : 20;
    case 'dawn': return 7;
    case 'day': return final ? 30 : Math.round(discuss * (alive >= 10 ? 1 : alive >= 6 ? 0.8 : 0.65));
    case 'vote': return big ? 25 : 20;
    case 'tally': return 6;
    case 'defense': return 12;
    case 'verdict': return 10;
    case 'exec': return 5;
    default: return 5;
  }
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
export function assignRoles(slots, rand = Math.random, extras = true) {
  const c = roleCounts(slots.length, extras);
  const pool = [];
  for (const r of ROLES) for (let i = 0; i < c[r]; i++) pool.push(r);
  const order = shuffle(pool, rand);
  const out = {};
  slots.forEach((s, i) => { out[s] = order[i]; });
  return out;
}

const pickOne = (arr, rand) => (arr.length ? arr[Math.min(arr.length - 1, Math.floor(rand() * arr.length))] : null);

// 마피아의 표적 count 명: 표가 많은 순서(동률은 무작위). 모자라면 마피아가 아닌 사람 중에서 무작위로 채웁니다.
// (아무도 안 골라도 판이 멈추지 않게.)
export function mafiaTargets(mafiaVotes, alive, roles, count = 1, rand = Math.random) {
  if (!alive.some((s) => roles[s] === 'mafia')) return [];
  const votes = new Map();
  for (const m of alive) {
    if (roles[m] !== 'mafia') continue;
    const t = mafiaVotes[m];
    if (t && alive.includes(t) && roles[t] !== 'mafia') votes.set(t, (votes.get(t) || 0) + 1);
  }
  const out = shuffle([...votes.keys()].sort((a, b) => a - b), rand).sort((a, b) => votes.get(b) - votes.get(a)).slice(0, count);
  const rest = shuffle(alive.filter((s) => roles[s] !== 'mafia' && !out.includes(s)), rand);
  while (out.length < count && rest.length) out.push(rest.pop());
  return out;
}

// 밤 결과.
// saved: 의사가 지킨 표적, armored: 군인이 버틴 표적, killed: 실제로 죽은 사람들.
// checks: 경찰 조사들, report: 기자 특종(두 번째 밤부터 한 번). peace: 습격 없는 밤.
export function resolveNight({ alive, roles, mafiaVotes = {}, doctorSaves = {}, policeChecks = {}, reporterPick = null, reporterUsed = false, armorUsed = false, day = 1, peace = false, rand = Math.random }) {
  const targets = peace ? [] : mafiaTargets(mafiaVotes, alive, roles, nightKills(alive.length), rand);
  const saves = new Set(alive.filter((s) => roles[s] === 'doctor').map((d) => doctorSaves[d]).filter((t) => t && alive.includes(t)));
  const killed = [], saved = [], armored = [];
  for (const t of targets) {
    if (saves.has(t)) saved.push(t);
    else if (roles[t] === 'soldier' && !armorUsed) armored.push(t);
    else killed.push(t);
  }
  const checks = [];
  for (const by of alive) {
    const target = policeChecks[by];
    if (roles[by] === 'police' && target && alive.includes(target) && target !== by) checks.push({ by, target, isMafia: roles[target] === 'mafia' });
  }
  const reporter = alive.find((s) => roles[s] === 'reporter') ?? null;
  let report = null;
  if (reporter != null && !reporterUsed && day >= 2 && reporterPick && alive.includes(reporterPick) && reporterPick !== reporter) {
    report = { by: reporter, target: reporterPick, role: roles[reporterPick] };
  }
  return { targets, killed, saved, armored, checks, report };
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
// 마지막 재판: 마피아를 쫓아내면 시민팀, 아니면(동률·기권 포함) 마피아팀.
export const finalWinner = (executed, roles) => (executed != null && roles[executed] === 'mafia' ? 'town' : 'mafia');

// ---------- 봇 ----------
// 봇은 자기 역할 말고는 모릅니다. (경찰 봇은 찾은 마피아를 기억해 표를 모읍니다.) 0 은 '넘기기'.
export function botNightPick(role, me, { alive, roles, mates = [], lastSaved = null, day = 1, reporterUsed = false }, rand = Math.random) {
  const others = alive.filter((s) => s !== me);
  if (role === 'mafia') return pickOne(others.filter((s) => !mates.includes(s) && roles[s] !== 'mafia'), rand);
  if (role === 'doctor') return pickOne(alive.filter((s) => s !== lastSaved), rand);
  if (role === 'police') return pickOne(others, rand);
  if (role === 'reporter') return !reporterUsed && day >= 2 && rand() < 0.7 ? pickOne(others, rand) : 0;
  return pickOne(others, rand); // 시민·군인도 똑같이 한 명을 고릅니다(아무 효과 없음)
}

// 지금까지 표를 가장 많이 받은 사람(pool 안에서). 동률이면 먼저 표를 받은 쪽.
function leaderOf(votes, pool) {
  const n = new Map();
  for (const t of Object.values(votes)) if (t && pool.includes(t)) n.set(t, (n.get(t) || 0) + 1);
  let best = null;
  for (const [s, c] of n) if (best == null || c > n.get(best)) best = s;
  return best;
}
// votes: 지금까지 나온 표, accused: 경찰·기자가 모두에게 마피아라고 알린 사람들. 봇도 사람처럼 알려진 사람과 표가 모이는 쪽을 따라갑니다.
export function botVotePick(role, me, { alive, roles, mates = [], known = {}, votes = {}, accused = [] }, rand = Math.random) {
  const others = alive.filter((s) => s !== me);
  if (role === 'mafia') {
    const pool = others.filter((s) => !mates.includes(s) && roles[s] !== 'mafia');
    const lead = leaderOf(votes, pool);
    if (lead && rand() < 0.6) return lead;
    return rand() < 0.12 ? 0 : pickOne(pool, rand);
  }
  const caught = others.filter((s) => known[s] === 'mafia');
  if (caught.length) return pickOne(caught, rand);
  const told = others.filter((s) => accused.includes(s));
  if (told.length && rand() < 0.88) return told[0];
  const clear = others.filter((s) => known[s] !== 'clear');
  const lead = leaderOf(votes, clear);
  if (lead && rand() < 0.6) return lead;
  return rand() < 0.1 ? 0 : pickOne(clear.length ? clear : others, rand);
}
