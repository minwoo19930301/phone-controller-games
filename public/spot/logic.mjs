// 틀린 그림 찾기 순수 규칙(화면·테스트 공용, DOM 없음).
// 좌표는 사진 한 장 기준 0..1(가로 비율)입니다. 차이 영역은 타원 { x, y, rx, ry }(r 만 있으면 원): 반지름은 사진 가로 길이에 대한 비율이고,
// 세로 거리는 사진 비율(h/w)을 곱해 같은 단위로 맞춰 잽니다. 판정은 A·B 어느 쪽 사진에서 눌러도 같은 좌표로 처리합니다.

export const MAX_PLAYERS = 50;
export const HEARTS = 3;
export const COOLDOWN_MS = 700; // 누른 뒤 이 시간 동안은 다시 못 누름(연타 방지)
export const BASE_POINTS = 100;
export const BONUS_POINTS = 50; // 남은 시간 비율만큼 더 얹는 점수
export const MIN_HIT_R = 0.02; // 너무 작은 차이도 이 정도 반지름은 맞게 봐줌

// 난이도: hitMul 맞는 범위 배율, slop 추가 여유(가로 비율), hintAfter 쉬움에서 힌트가 뜨는 대기 시간(초, 0=없음)
export const DIFF = {
  easy: { hitMul: 1.6, slop: 0.012, hintAfter: 18 },
  normal: { hitMul: 1.25, slop: 0.005, hintAfter: 0 },
  hard: { hitMul: 1.0, slop: 0, hintAfter: 0 }
};
export const diffCfg = (level) => DIFF[level] || DIFF.hard;

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

// ---------- 좌표 압축(폰 → 화면, 20Hz × 50대가 서버를 막지 않게 0..1023 정수 두 개) ----------
export const QMAX = 1023;
export const quant = (v) => Math.round(clamp(Number(v) || 0, 0, 1) * QMAX);
export const dequant = (q) => clamp(Number(q) || 0, 0, QMAX) / QMAX;

// ---------- 이름 ----------
export const NAME_MAX = 10;
export function cleanName(s, fallback = '') {
  const t = Array.from(String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>&"'`\\]/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, NAME_MAX).join('').trim();
  return t || fallback;
}

// ---------- 색: 50명이 서로 다른 형광색 ----------
// 후보(색상 3도 간격 × 밝기 3단계)에서 이미 고른 색과 Lab 거리가 가장 먼 색을 차례로 고릅니다(결정적).
function hslToRgb(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const f = (n) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return [f(0), f(8), f(4)].map((v) => Math.round(v * 255));
}
function rgbToLab([r, g, b]) {
  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const R = lin(r), G = lin(g), B = lin(b);
  const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047, Y = 0.2126 * R + 0.7152 * G + 0.0722 * B, Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
}
const labDist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
let paletteCache = null;
export function neonPalette(n = MAX_PLAYERS) {
  if (paletteCache && paletteCache.length >= n) return paletteCache.slice(0, n);
  const cands = [];
  for (let h = 0; h < 360; h += 3) for (const l of [0.5, 0.6, 0.7]) {
    const rgb = hslToRgb(h, 1, l);
    cands.push({ rgb, lab: rgbToLab(rgb), h });
  }
  const picked = [cands.find((c) => c.h === 0 && c.lab[0] > 50) || cands[0]];
  const minD = cands.map((c) => labDist(c.lab, picked[0].lab));
  while (picked.length < Math.max(n, MAX_PLAYERS)) {
    let bi = 0;
    for (let i = 1; i < cands.length; i++) if (minD[i] > minD[bi]) bi = i;
    picked.push(cands[bi]);
    for (let i = 0; i < cands.length; i++) minD[i] = Math.min(minD[i], labDist(cands[i].lab, cands[bi].lab));
  }
  paletteCache = picked.map((c) => `#${c.rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`);
  return paletteCache.slice(0, n);
}
export const slotColor = (slot) => neonPalette(MAX_PLAYERS)[(clamp(Math.floor(slot) || 1, 1, MAX_PLAYERS)) - 1];
export function minPaletteDistance(n = MAX_PLAYERS) {
  const labs = neonPalette(n).map((hex) => rgbToLab([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))));
  let m = Infinity;
  for (let i = 0; i < labs.length; i++) for (let j = i + 1; j < labs.length; j++) m = Math.min(m, labDist(labs[i], labs[j]));
  return m;
}

// ---------- 판정 ----------
/** 차이 영역 하나의 실제로 맞는 가로·세로 반지름(둘 다 사진 가로 길이 비율). rx·ry 가 없으면 원 r 로 봅니다. */
export const regionRadii = (d) => ({ rx: d.rx || d.r || 0.03, ry: d.ry || d.r || 0.03 });
// 시험용 참가자도 실제 포인터와 같은 A | B 좌표와 타원 반경을 사용합니다.
export function botAim(d, aspect, rng = Math.random) {
  const { rx, ry } = regionRadii(d);
  const pic = rng() < 0.5 ? 0 : 1;
  return {
    x: (pic + d.x + (rng() - 0.5) * rx * 0.8) / 2,
    y: d.y + (rng() - 0.5) * ry * 0.45 / aspect
  };
}
export function hitRadii(d, cfg) {
  const { rx, ry } = regionRadii(d);
  return { rx: Math.max(rx, MIN_HIT_R) * cfg.hitMul + cfg.slop, ry: Math.max(ry, MIN_HIT_R) * cfg.hitMul + cfg.slop };
}
/** 타원 안이면 0..1 (작을수록 중심에 가까움), 밖이면 -1 */
function ellipseDist(d, nx, ny, aspect, cfg) {
  const { rx, ry } = hitRadii(d, cfg);
  const a = (nx - d.x) / rx, b = ((ny - d.y) * aspect) / ry;
  const q = a * a + b * b;
  return q <= 1 ? q : -1;
}

/** 차이 자체를 눌렀다면 옆 차이의 여유 범위보다 우선. 같은 범위에선 미발견 → 가까운 순. */
export function hitTest(diffs, found, nx, ny, aspect, cfg) {
  let best = -1;
  let bestKey = Infinity;
  for (let i = 0; i < diffs.length; i++) {
    const q = ellipseDist(diffs[i], nx, ny, aspect, cfg);
    if (q < 0) continue;
    const { x, y } = diffs[i];
    const { rx, ry } = regionRadii(diffs[i]);
    const inside = ((nx - x) / rx) ** 2 + ((ny - y) * aspect / ry) ** 2 <= 1;
    const key = (inside ? 0 : 4) + (found?.[i] ? 2 : 0) + q;
    if (key < bestKey) { bestKey = key; best = i; }
  }
  return best;
}

/** 화면 전체(A | B 나란히)의 0..1 x 를 사진 번호와 사진 안 좌표로 */
export function splitStage(x, y) {
  const pic = x < 0.5 ? 0 : 1;
  return { pic, nx: clamp(pic ? (x - 0.5) * 2 : x * 2, 0, 1), ny: clamp(y, 0, 1) };
}

// ---------- 한 장면(라운드) ----------
export function createRound(scene, { durationMs = 90000, level = 'hard', startAt = 0 } = {}) {
  const diffs = scene.diffs || [];
  return {
    sceneId: scene.id, diffs, aspect: scene.h && scene.w ? scene.h / scene.w : 2 / 3,
    found: diffs.map(() => null), // { slot, at, points, nx, ny }
    players: new Map(), startAt, durationMs, level, cfg: diffCfg(level), over: false, reason: null, dups: 0, misses: 0
  };
}
export function ensurePlayer(round, slot) {
  let p = round.players.get(slot);
  if (!p) {
    p = { slot, hearts: HEARTS, score: 0, found: 0, nextAt: 0, dead: false };
    round.players.set(slot, p);
  }
  return p;
}
export const remainingMs = (round, now) => Math.max(0, round.startAt + round.durationMs - now);
export const foundCount = (round) => round.found.reduce((n, f) => n + (f ? 1 : 0), 0);

/** 누르기. 결과 kind: 'hit' | 'dup' | 'miss' | 'cooldown' | 'dead' | 'over' | 'early' */
export function mark(round, slot, x, y, now) {
  const p = ensurePlayer(round, slot);
  if (round.over || now >= round.startAt + round.durationMs) return { kind: 'over', p };
  if (now < round.startAt) return { kind: 'early', p };
  if (p.dead) return { kind: 'dead', p };
  if (now < p.nextAt) return { kind: 'cooldown', p };
  p.nextAt = now + COOLDOWN_MS;
  const { pic, nx, ny } = splitStage(x, y);
  // 여유 범위가 두 군데에 걸쳐도 똑같은 점을 여러 정답으로 세지 않습니다.
  // A·B로 나뉜 10비트 좌표는 같은 그림 위치라도 가로 한 칸이 어긋날 수 있습니다.
  const repeat = round.found.findIndex(f => f && Math.abs(nx - f.nx) <= 1 / QMAX + 1e-9 && Math.abs(ny - f.ny) < .5 / QMAX);
  if (repeat !== -1) { round.dups++; return { kind: 'dup', idx: repeat, pic, p }; }
  const idx = hitTest(round.diffs, round.found, nx, ny, round.aspect, round.cfg);
  if (idx >= 0 && round.found[idx]) { round.dups++; return { kind: 'dup', idx, pic, p }; }
  if (idx >= 0) {
    const frac = round.durationMs > 0 ? remainingMs(round, now) / round.durationMs : 0;
    const points = BASE_POINTS + Math.round(BONUS_POINTS * frac);
    round.found[idx] = { slot, at: now, points, nx, ny };
    p.score += points;
    p.found += 1;
    return { kind: 'hit', idx, pic, points, p };
  }
  round.misses++;
  p.hearts -= 1;
  if (p.hearts <= 0) { p.hearts = 0; p.dead = true; }
  return { kind: 'miss', pic, p, broke: true };
}

// 공개 단계에 들어가면 이번 장면의 점수도 이미 totals에 들어 있습니다.
export function playerStats(round, totals, slot) {
  const p = round?.players.get(slot);
  const t = totals.get(slot);
  return {
    h: p?.hearts ?? HEARTS,
    s: (t?.score ?? 0) + (round?.over ? 0 : p?.score ?? 0),
    f: (t?.found ?? 0) + (round?.over ? 0 : p?.found ?? 0)
  };
}

/** 끝났는지. activeSlots = 아직 참여 중인 자리들(전원이 하트를 다 잃으면 일찍 끝냅니다) */
export function checkEnd(round, now, activeSlots = null) {
  if (round.over) return round.reason;
  if (foundCount(round) >= round.diffs.length) return finish(round, 'all');
  if (now >= round.startAt + round.durationMs) return finish(round, 'time');
  if (activeSlots && activeSlots.length) {
    const alive = activeSlots.some((s) => { const p = round.players.get(s); return !p || !p.dead; });
    if (!alive) return finish(round, 'dead');
  }
  return null;
}
function finish(round, reason) { round.over = true; round.reason = reason; return reason; }

/** 순위: 점수 → 찾은 수 → 하트 순. 같으면 공동 순위 */
export function rankPlayers(list) {
  const a = [...list].sort((p, q) => q.score - p.score || q.found - p.found || (q.slot < p.slot ? 1 : -1));
  let rank = 0;
  return a.map((p, i) => {
    if (i === 0 || p.score !== a[i - 1].score || p.found !== a[i - 1].found) rank = i + 1;
    return { ...p, rank };
  });
}

/** 장면 고르기(겹치지 않게 count 개) */
export function pickScenes(scenes, count, rng = Math.random) {
  const pool = [...scenes];
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  return pool.slice(0, Math.max(1, Math.min(count, pool.length)));
}

/** 장면을 다 보기 전에는 새 장면부터. 한 바퀴 돌 때는 오래 전에 본 순서로 채웁니다. */
export function nextScenes(scenes, count, collection, history, rng = Math.random) {
  const pool = scenes.filter(s => collection === 'art' ? s.gallery : collection === 'photo' ? !s.gallery : true);
  const seen = new Map(history.map((id, i) => [id, i]));
  const order = s => seen.get(s.id) ?? -1;
  return pickScenes(pool, pool.length, rng).sort((a, b) => order(a) - order(b)).slice(0, Math.max(1, count));
}

/** 쉬움 힌트: 아직 못 찾은 차이 하나 근처(영역 반지름 안쪽 어딘가). 정확한 중심은 피합니다. */
export function hintFor(round, rng = Math.random) {
  const open = round.diffs.map((d, i) => ({ d, i })).filter(({ i }) => !round.found[i]);
  if (!open.length) return null;
  const { d, i } = open[Math.floor(rng() * open.length)];
  const a = rng() * Math.PI * 2;
  const off = Math.max(regionRadii(d).rx, regionRadii(d).ry) * (0.5 + rng() * 0.6);
  return { idx: i, x: clamp(d.x + Math.cos(a) * off, 0, 1), y: clamp(d.y + Math.sin(a) * off / round.aspect, 0, 1), r: Math.max(Math.max(regionRadii(d).rx, regionRadii(d).ry) * 3, 0.08) };
}
