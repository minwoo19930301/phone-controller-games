// 마르코폴로 게임: 순수 규칙 모음(DOM 없음). 큰 화면(game.js)과 node 시험이 같이 씁니다.
// 낱말 나눠주기, 정답 판정(한국어 정리), 차례 돌리기, 투표 집계, 순위, 폰 기울기 판정, 빨리 맞히기 일정.
import { WORDS, CATEGORY_IDS, CATEGORY_LABEL } from './words.mjs';
export { WORDS, CATEGORY_IDS, CATEGORY_LABEL };

export const MAX_PLAYERS = 10;

// ---------- 난수 ----------
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- 글자 정리 ----------
/** 소문자, 공백·기호 제거. 한글 음절·영문·숫자만 남깁니다. */
export function normalize(s) {
  return String(s == null ? '' : s).normalize('NFC').toLowerCase().replace(/[^0-9a-z가-힣]/g, '');
}

// 문장 앞뒤에 붙는 말(정답은, ~야, ~입니다 ...). 긴 것부터 시도합니다.
const PREFIXES = ['내단어는', '제단어는', '내단어', '단어는', '정답은', '정답', '답은', '나는', '저는', '내가', '제가', '혹시', '아마', '난', '넌'].sort((a, b) => b.length - a.length);
const SUFFIXES = ['입니다', '인가요', '일까요', '이에요', '이예요', '이라고', '맞죠', '맞지', '맞아', '이야', '이죠', '이지', '이니', '이냐', '인가', '일까', '이다', '예요', '라고', '지요', '이', '야', '요', '죠', '지', '다', '냐', '가', '은', '는'].sort((a, b) => b.length - a.length);

/** 한 번 입력에서 나올 수 있는 후보 글자들(원문 + 앞말 뺀 것 + 뒷말 뺀 것). */
export function guessCandidates(text) {
  const n = normalize(text);
  const out = new Set();
  if (!n) return [];
  const heads = [n];
  for (const p of PREFIXES) if (n.length > p.length && n.startsWith(p)) { heads.push(n.slice(p.length)); break; }
  for (const h of heads) {
    out.add(h);
    for (const sfx of SUFFIXES) {
      if (h.length > sfx.length && h.endsWith(sfx)) {
        const base = h.slice(0, -sfx.length);
        out.add(base);
        // 한 번 더(예: 호랑이인가요 -> 호랑이 -> 호랑)
        for (const s2 of SUFFIXES) if (base.length > s2.length && base.endsWith(s2) && s2.length > 1) out.add(base.slice(0, -s2.length));
      }
    }
  }
  return [...out].filter(Boolean);
}

function editDistance1(a, b) {
  // a, b 가 한 글자 이하로만 다른지(교체·끼움·뺌)
  if (a === b) return true;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  let i = 0;
  while (i < la && i < lb && a[i] === b[i]) i++;
  if (la === lb) return a.slice(i + 1) === b.slice(i + 1);
  if (la > lb) return a.slice(i + 1) === b.slice(i);
  return b.slice(i + 1) === a.slice(i);
}

/** 낱말(정답+비슷한 말) 하나의 정리된 이름들 */
export function namesOf(entry) {
  return [entry.word, ...(entry.syn || [])].map(normalize).filter(Boolean);
}

/** text 가 entry 의 정답인지. 비슷한 말도 정답. 말끝·앞말은 무시. 5글자 이상은 한 글자 오타(음성 인식 실수)를 봐줍니다. */
export function matchGuess(entry, text) {
  const names = namesOf(entry);
  const cands = guessCandidates(text);
  for (const c of cands) {
    for (const nm of names) {
      if (c === nm) return true;
      if (nm.length >= 5 && c.length >= 5 && editDistance1(c, nm)) return true;
    }
  }
  return false;
}

/** 채팅 글에 아직 안 맞힌 사람의 낱말이 그대로 들어 있는지(큰 화면이 가려 줄 때 씁니다). 두 글자 이상만 봅니다. */
export function leaksSecret(text, entries) {
  const n = normalize(text);
  if (!n) return false;
  for (const e of entries) for (const nm of namesOf(e)) if (nm.length >= 2 && n.includes(nm)) return true;
  return false;
}

// ---------- 낱말 나눠주기 ----------
/** 고른 분류(비우면 전부)에서 count 개를 겹치지 않게 뽑습니다. 모자라면 쓴 것도 다시 씁니다. */
export function dealWords(count, cats, rng = Math.random, used = new Set()) {
  const want = Array.isArray(cats) && cats.length ? new Set(cats) : null;
  let pool = WORDS.filter((w) => (!want || want.has(w.cat)) && !used.has(w.id));
  if (pool.length < count) pool = WORDS.filter((w) => !want || want.has(w.cat));
  if (pool.length < count) pool = WORDS.slice();
  const a = pool.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  // 같은 판 안에서 정리된 이름이 겹치는 낱말(비슷한 말)은 피합니다.
  const out = [];
  const seen = new Set();
  for (const w of a) {
    const ns = namesOf(w);
    if (ns.some((n) => seen.has(n))) continue;
    ns.forEach((n) => seen.add(n));
    out.push(w);
    if (out.length === count) break;
  }
  return out;
}

// ---------- 차례 ----------
/** after 다음 사람부터 한 바퀴 돌며 아직 안 맞힌 첫 사람. wrapped 는 라운드가 한 바퀴 넘어갔는지. */
export function nextActive(order, solved, after) {
  const n = order.length;
  if (!n) return null;
  let start = after == null ? -1 : order.indexOf(after);
  for (let k = 1; k <= n; k++) {
    const idx = (start + k) % n;
    const slot = order[idx];
    if (!solved.has(slot)) return { slot, wrapped: start >= 0 && start + k >= n };
  }
  return null;
}

/** 한 판이 끝났는지: 한 명 이하 남았거나 라운드를 다 썼거나 시간 제한 */
export function isFinished({ order, solved, round, maxRounds, timeUp = false }) {
  const left = order.filter((s) => !solved.has(s)).length;
  if (order.length >= 2 && left <= 1) return { over: true, why: 'last' };
  if (order.length < 2 && left === 0) return { over: true, why: 'all' };
  if (round > maxRounds) return { over: true, why: 'rounds' };
  if (timeUp) return { over: true, why: 'time' };
  return { over: false };
}

// ---------- 투표 ----------
export const ANSWERS = ['yes', 'no', 'maybe'];
export function tallyVotes(votes) {
  const t = { yes: 0, no: 0, maybe: 0, total: 0, verdict: 'maybe' };
  for (const v of Object.values(votes || {})) { if (ANSWERS.includes(v)) { t[v]++; t.total++; } }
  if (!t.total) return t;
  if (t.yes > t.no && t.yes > t.maybe) t.verdict = 'yes';
  else if (t.no > t.yes && t.no > t.maybe) t.verdict = 'no';
  else t.verdict = 'maybe';
  return t;
}

// ---------- 순위 ----------
/** players: [{ slot, solvedAt: 정답 순번(1부터) 또는 null, wrong }]. 맞힌 순서대로 1위부터, 못 맞힌 사람은 공동 꼴찌(오답이 적은 순으로 줄만 세움). */
export function rankPlayers(players) {
  const solved = players.filter((p) => p.solvedAt != null).sort((a, b) => a.solvedAt - b.solvedAt);
  const rest = players.filter((p) => p.solvedAt == null).sort((a, b) => (a.wrong || 0) - (b.wrong || 0) || a.slot - b.slot);
  const out = solved.map((p, i) => ({ ...p, rank: i + 1 }));
  const restRank = solved.length + 1;
  for (const p of rest) out.push({ ...p, rank: restRank });
  return out;
}

// ---------- 폰 기울기 ----------
/** 화면이 얼마나 위(천장)를 보는지: 1 = 화면이 위를 봄(눕혀 놓고 내려다봄), 0 = 세움, -1 = 화면이 바닥을 봄. deviceorientation 의 beta·gamma(도). */
export function screenUp(beta, gamma) {
  const b = (Number(beta) || 0) * Math.PI / 180;
  const g = (Number(gamma) || 0) * Math.PI / 180;
  return Math.cos(b) * Math.cos(g);
}

// 이마 자세: 화면이 세워지거나 바닥 쪽으로 숙여 있는 상태. 본인이 내려다보는 자세(화면이 위를 향함)면 낱말을 가립니다.
export const FOREHEAD_ENTER = 0.2; // 이보다 낮게(세움~숙임) 기울면 이마 자세 후보
export const FOREHEAD_EXIT = 0.4; // 이보다 위를 보면 바로 숨김
export const FOREHEAD_HOLD_MS = 700; // 이마 자세로 이만큼 가만히 있어야 보여줌(옆으로 휙 지나가며 새는 것 방지)

/** 자세 추적기. 센서 값이 한 번도 안 왔으면 늘 'reading'(숨김). 이마 자세는 일정 시간 유지돼야 켜지고, 벗어나면 바로 꺼집니다. */
export function createPoseTracker(opts = {}) {
  const enter = opts.enter ?? FOREHEAD_ENTER;
  const exit = opts.exit ?? FOREHEAD_EXIT;
  const hold = opts.holdMs ?? FOREHEAD_HOLD_MS;
  let pose = 'reading';
  let since = null;
  return {
    update(up, now) {
      if (!Number.isFinite(up)) return pose;
      if (pose === 'forehead') {
        if (up > exit) { pose = 'reading'; since = null; }
      } else if (up < enter) {
        if (since == null) since = now;
        if (now - since >= hold) pose = 'forehead';
      } else {
        since = null;
      }
      return pose;
    },
    get pose() { return pose; },
    reset() { pose = 'reading'; since = null; }
  };
}

// 빨리 맞히기: 이마에 대고 아래로 숙이면 정답, 위로 젖히면 패스.
export const FLIP_CORRECT = -0.6; // 화면이 바닥 쪽
export const FLIP_PASS = 0.6; // 화면이 천장 쪽
export const FLIP_REARM = 0.3; // 이 안쪽으로 돌아와야 다음 낱말
/** 뒤집기 판정기. update(up) -> 'correct' | 'pass' | null. 한 번 뒤집으면 세웠다가 다시 와야 다음이 나옵니다. */
export function createFlipDetector() {
  let armed = true;
  return {
    update(up) {
      if (!Number.isFinite(up)) return null;
      if (armed) {
        if (up <= FLIP_CORRECT) { armed = false; return 'correct'; }
        if (up >= FLIP_PASS) { armed = false; return 'pass'; }
      } else if (Math.abs(up) <= FLIP_REARM) armed = true;
      return null;
    },
    get armed() { return armed; },
    reset() { armed = true; }
  };
}

// ---------- 빨리 맞히기 ----------
/** 번호 순서대로 번갈아 두 팀으로. 팀이 한 팀뿐이면 한 팀만 합니다. */
export function makeTeams(slots) {
  const s = slots.slice().sort((a, b) => a - b);
  return [s.filter((_, i) => i % 2 === 0), s.filter((_, i) => i % 2 === 1)];
}
/** 팀이 번갈아 한 사람씩 이마에 댑니다. rounds 바퀴 = 큰 팀 인원수 * rounds 번씩. */
export function relaySchedule(slots, rounds = 1) {
  const teams = makeTeams(slots);
  const per = Math.max(teams[0].length, teams[1].length) * Math.max(1, rounds);
  const turns = [];
  for (let k = 0; k < per; k++) {
    for (let t = 0; t < 2; t++) if (teams[t].length) turns.push({ team: t, slot: teams[t][k % teams[t].length] });
  }
  return { teams, turns };
}

// ---------- 봇(시험·시연) ----------
const BOT_QUESTIONS = ['살아 있는 거야?', '먹을 수 있어?', '집에 있어?', '사람이야?', '크기가 커?', '밖에서 볼 수 있어?', '한국에 있어?', '돈 주고 사?', '만질 수 있어?', '움직여?'];
export const botQuestion = (rng) => BOT_QUESTIONS[Math.floor(rng() * BOT_QUESTIONS.length)];
export const botVote = (rng) => { const r = rng(); return r < 0.45 ? 'yes' : r < 0.85 ? 'no' : 'maybe'; };
/** 라운드가 갈수록 정답 확률이 올라갑니다. 틀릴 땐 아무 낱말. */
export function botGuess(entry, rng, round = 1) {
  if (rng() < 0.12 + 0.13 * round) return rng() < 0.3 && entry.syn.length ? entry.syn[0] : entry.word;
  const other = WORDS[Math.floor(rng() * WORDS.length)];
  return other.id === entry.id ? '모르겠다' : other.word;
}
