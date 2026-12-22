// 그려서 맞혀요: 순수 규칙(점수, 정답 판정, 힌트, 제시어 고르기, 그리는 순서). DOM 도 import 도 없습니다. 시험: scripts/test-draw.mjs

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** 같은 씨앗이면 같은 수열을 주는 난수 */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// ---------- 한글 ----------
const CHO = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
export const isHangul = (ch) => { const c = ch.charCodeAt(0); return c >= 0xac00 && c <= 0xd7a3; };
export function chosungOf(ch) { return isHangul(ch) ? CHO[Math.floor((ch.charCodeAt(0) - 0xac00) / 588)] : ch; }
/** 글자를 자모 낱개로 풀기('가' → ['ㄱ','ㅏ']). 한글이 아니면 그대로 */
export function jamoOf(str) {
  const out = [];
  for (const ch of String(str)) {
    if (!isHangul(ch)) { out.push(ch); continue; }
    const n = ch.charCodeAt(0) - 0xac00;
    out.push(`c${Math.floor(n / 588)}`, `v${Math.floor((n % 588) / 28)}`);
    if (n % 28) out.push(`f${n % 28}`);
  }
  return out;
}

/** 편집 거리(배열 둘 사이 고치기 횟수). limit 을 넘으면 limit+1 을 돌려줘 일찍 끊습니다. */
export function editDistance(a, b, limit = 99) {
  const n = a.length, m = b.length;
  if (Math.abs(n - m) > limit) return limit + 1;
  let prev = Array.from({ length: m + 1 }, (_, j) => j);
  for (let i = 1; i <= n; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= m; j++) {
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < best) best = v;
    }
    if (best > limit) return limit + 1;
    prev = cur;
  }
  return prev[m];
}

/** 비교용으로 다듬기: 유니코드 정리, 소문자, 띄어쓰기·기호 제거. 한국어 모드는 한글·숫자만, 영어 모드는 알파벳·숫자만 남깁니다. */
export function normalize(s, lang = 'ko') {
  let x = String(s == null ? '' : s).normalize('NFC').toLowerCase();
  x = lang === 'en' ? x.replace(/[^a-z0-9]/g, '') : x.replace(/[^가-힣0-9a-z]/g, '');
  return x;
}
const KO_END = /(이에요|예요|에요|입니다|인가요|인가|이야|이요|이죠|아닌가요|아님|임|요|야)$/;

/**
 * 정답 판정. 'correct' | 'close'(한 글자 차이, 개인에게만 "아까워요") | 'wrong'
 * - 정답이 그대로 들어 있고 군더더기가 적은 말("사과요", "혹시 사과?")도 정답입니다(말로 해도 되게).
 * - 한 글자 음절만 다르거나(3글자 이상), 자모 하나만 다르면 close.
 */
export function judgeGuess(guess, answer, lang = 'ko') {
  const g = normalize(guess, lang);
  const a = normalize(answer, lang);
  if (!g || !a) return 'wrong';
  if (lang === 'en') {
    if (g === a || g === `${a}s` || g === `${a}es`) return 'correct';
    const words = String(guess).toLowerCase().match(/[a-z0-9]+/g) || [];
    const ans = String(answer).toLowerCase().match(/[a-z0-9]+/g) || [];
    if (words.length > 1 && words.length <= 6) {
      if (ans.length === 1 && words.some((w) => w === a || w === `${a}s`)) return 'correct';
      if (ans.length > 1 && g.includes(a) && g.length <= a.length + 12) return 'correct';
    }
    if (a.length >= 4 && editDistance([...g], [...a], 1) === 1) return 'close';
    return 'wrong';
  }
  if (g === a) return 'correct';
  const stripped = g.replace(KO_END, '');
  if (stripped === a) return 'correct';
  if (a.length >= 2 && g.length <= a.length + 4 && g.includes(a)) return 'correct';
  if (g.length < 2) return 'wrong';
  if (a.length >= 3 && editDistance([...g], [...a], 1) === 1) return 'close';
  if (a.length >= 2 && editDistance(jamoOf(g), jamoOf(a), 1) === 1) return 'close';
  return 'wrong';
}

// ---------- 힌트 ----------
/** 경과 비율(0~1)에 따른 힌트 단계: 0 글자 수만 / 1 초성 / 2 한 글자 공개 / 3 두 글자 공개 */
export function hintStage(frac) {
  return frac < 0.34 ? 0 : frac < 0.62 ? 1 : frac < 0.82 ? 2 : 3;
}
/**
 * 화면에 보일 칸들. 숨김 '_', 초성(한국어), 드러난 글자, 띄어쓰기 ' '.
 * 같은 낱말이면 늘 같은 순서로 드러나고(씨앗은 낱말), 낱말을 통째로 드러내지는 않습니다.
 */
export function hintCells(word, frac, lang = 'ko') {
  const chars = [...String(word)];
  const idx = chars.map((c, i) => (c === ' ' ? -1 : i)).filter((i) => i >= 0);
  const stage = hintStage(frac);
  const cells = chars.map((c) => (c === ' ' ? ' ' : '_'));
  if (stage === 0 || !idx.length) return cells;
  const rng = mulberry32(hashStr(word));
  const order = [...idx].sort(() => rng() - 0.5);
  if (lang === 'en') {
    const first = idx[0];
    const reveal = new Set([first]);
    const extra = Math.min(stage - 1, Math.max(0, idx.length - 2));
    for (const i of order) { if (reveal.size >= 1 + extra) break; reveal.add(i); }
    for (const i of reveal) cells[i] = chars[i];
    return cells;
  }
  for (const i of idx) cells[i] = chosungOf(chars[i]);
  const full = Math.min(stage - 1, Math.max(0, idx.length - 1));
  for (let k = 0; k < full; k++) cells[order[k]] = chars[order[k]];
  return cells;
}

// ---------- 점수 ----------
/** 맞힌 사람 점수: 남은 시간 비율이 클수록 높고, 먼저 맞힐수록 덤(order 는 0부터) */
export function guessScore({ left, total, order = 0 }) {
  const frac = clamp(total > 0 ? left / total : 0, 0, 1);
  const base = Math.round(100 + 300 * frac);
  const bonus = [60, 40, 25, 10][order] || 0;
  return base + bonus;
}
/** 그린 사람 점수: 맞힌 사람 한 명마다 그 사람 점수의 40 % */
export function drawerScore(guessPts) { return Math.round(guessPts * 0.4); }
/** 순위(동점은 같은 순위). 돌려주는 값: [{ slot, score, rank }] 점수 내림차순 */
export function rankScores(scores) {
  const list = Object.entries(scores).map(([slot, score]) => ({ slot: Number(slot), score })).sort((a, b) => b.score - a.score || a.slot - b.slot);
  let rank = 0, prev = null;
  list.forEach((e, i) => { if (e.score !== prev) { rank = i + 1; prev = e.score; } e.rank = rank; });
  return list;
}

// ---------- 제시어 · 순서 ----------
/** 제시어 후보 n개. 이미 쓴 낱말(used: 한글 낱말 집합)은 피하고, 다 쓰면 처음부터 다시 */
export function pickChoices(pool, used, n, rng) {
  let avail = pool.filter((w) => !used.has(w.ko));
  if (avail.length < n) { used.clear(); avail = pool.slice(); }
  const out = [];
  while (out.length < n && avail.length) {
    const i = Math.floor(rng() * avail.length);
    out.push(avail.splice(i, 1)[0]);
  }
  return out;
}
/**
 * 다음에 그릴 사람. present: 자리 번호 목록, drawn: { 자리: 그린 횟수 }, last: 방금 그린 자리.
 * 아직 rounds 번을 못 채운 사람 중 가장 적게 그린 사람을, 같으면 last 다음 번호부터 차례로 고릅니다. 모두 채웠으면 null.
 */
export function nextDrawer(present, drawn, last, rounds) {
  const list = [...present].sort((a, b) => a - b);
  const cand = list.filter((s) => (drawn[s] || 0) < rounds);
  if (!cand.length) return null;
  const min = Math.min(...cand.map((s) => drawn[s] || 0));
  const pool = cand.filter((s) => (drawn[s] || 0) === min);
  const after = pool.filter((s) => s > (last || 0));
  return (after.length ? after : pool)[0];
}

export const GAME_CAP_SEC = 600; // 방이 15분이면 닫히므로 한 판은 인원·설정과 상관없이 10분 안
export const MAX_TURNS = 10; // 한 판에 그리는 차례(넘는 사람은 다음 판에 먼저)
const REVEAL = 6;
const pickOf = (turns) => (turns > 7 ? 8 : 12);
/** 남은 시간을 남은 차례로 나눈 그리기 시간(5초 단위, 설정값을 넘지 않음) */
export function turnSec(budget, turns, sec) {
  return Math.min(sec, Math.floor((budget / turns - pickOf(turns) - REVEAL) / 5) * 5);
}
/** 인원에 맞춘 진행: 바퀴 수를 줄이고 차례는 최대 10번, 전체가 GAME_CAP_SEC 안 */
export function planGame(n, rounds, sec) {
  const r = Math.max(1, Math.min(rounds, Math.floor(MAX_TURNS / Math.max(1, n))));
  const turns = Math.min(MAX_TURNS, n * r);
  return { rounds: r, turns, sec: turnSec(GAME_CAP_SEC, turns, sec), pick: pickOf(turns) };
}
/** 그리는 순서: 지난 판에 못 그린 사람이 먼저, 각 무리 안에서는 무작위(shuffle)거나 자리 순 */
export function drawOrder(slots, waiting, rng, shuffle = true) {
  const mix = (list) => {
    const a = [...list].sort((x, y) => x - y);
    if (shuffle) for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  };
  return [...mix(slots.filter((s) => waiting.has(s))), ...mix(slots.filter((s) => !waiting.has(s)))];
}
/** order 를 따르는 다음 차례: 가장 적게 그린 사람 중 앞 순서(판 중에 들어온 사람은 순서 끝) */
export function pickDrawer(present, drawn, order, rounds) {
  const cand = present.filter((s) => (drawn[s] || 0) < rounds);
  if (!cand.length) return null;
  const min = Math.min(...cand.map((s) => drawn[s] || 0));
  const rank = (s) => (order.includes(s) ? order.indexOf(s) : order.length + s);
  return cand.filter((s) => (drawn[s] || 0) === min).sort((a, b) => rank(a) - rank(b))[0];
}

/** 모든 폰이 맞혔는지(그리는 사람 빼고, 자리에 있는 사람 기준). 맞힐 사람이 없으면 false */
export function everyoneGuessed(guessers, guessed) {
  return guessers.length > 0 && guessers.every((s) => guessed.has(s));
}
