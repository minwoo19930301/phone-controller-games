// 오케스트라 공용 모듈: 악기 정의, 곡에서 악기별 악보 만들기(난이도별로 줄이기), 판정 창, 밸브·현 표기, 아이콘.
// 큰 화면(/orchestra/)과 폰(/play/orchestra/)이 똑같이 씁니다. DOM 을 쓰지 않습니다.
//
// 악보 음 하나: { i, b(박), d(길이 박), m(midi), v(세기), fill: [[박차, 길이, midi, 세기], ...], ... }
//  - 쉬움·보통은 빠른 음을 묶어 '앞 음'의 fill 로 넣습니다. 화면에는 남은 음만 보이고, 소리는 fill 까지 이어서 냅니다
//    (관·현·성악은 부는/긋는/부르는 동안 음높이가 저절로 따라가고, 피아노는 한 번 누르면 묶인 음까지 이어서 칩니다).
//  - 트럼펫·호른: valves(1=1번, 2=2번, 4=3번 밸브의 합), 바이올린: str(0=G 1=D 2=A 3=E), 캐스터네츠: roll, 지휘: dir·n,
//    하프: str(0~4 = 1~5번 줄). 하프 줄 다섯 개의 음은 그때그때 화음(chordAt)에서 저절로 고릅니다(harpStrings).
import { bpmAt, chordAt } from '/common/music/songs.js';

export const INSTRUMENTS = {
  viola: { key: 'viola', label: '비올라', part: 'harmony', synth: 'viola', kind: 'bow', role: '중저음', how: '활을 길게 그어요', strings: ['C','G','D','A'], open: [48,55,62,69] },
  trombone: { key: 'trombone', label: '트롬본', part: 'bass', synth: 'trombone', kind: 'wind', role: '저음', how: '불며 슬라이드 이동', mic: true },
  timpani: { key: 'timpani', label: '팀파니', part: 'drums', synth: 'timpani', kind: 'strike', role: '리듬', how: '아래로 톡', motion: true },
  piccolo: { key: 'piccolo', label: '피콜로', part: 'melody', synth: 'piccolo', kind: 'wind', woodwind: true, role: '높은 선율', how: '살짝 불며 키 누르기', mic: true },
  clarinet: { key: 'clarinet', label: '클라리넷', part: 'harmony', synth: 'clarinet', kind: 'wind', woodwind: true, role: '화음', how: '살짝 불며 키 누르기', mic: true },
  oboe: { key: 'oboe', label: '오보에', part: 'melody', synth: 'oboe', kind: 'wind', woodwind: true, role: '선율', how: '살짝 불며 키 누르기', mic: true },
  marimba: { key: 'marimba', label: '마림바', part: 'chords', synth: 'marimba', kind: 'keys', role: '화음', how: '음판을 톡톡 쳐요' },
  celesta: { key: 'celesta', label: '첼레스타', part: 'harmony', synth: 'celesta', kind: 'keys', role: '맑은 화음', how: '건반을 눌러요' },
  conductor: { key: 'conductor', label: '지휘자', part: null, synth: null, kind: 'baton', role: '빠르기·셈여림', how: '박자를 저어요', motion: true },
  cello: { key: 'cello', label: '첼로', part: 'harmony', synth: 'cello', kind: 'bow', role: '중저음', how: '활을 길게 그어요', strings: ['C','G','D','A'], open: [36,43,50,57] },
  bass: { key: 'bass', label: '더블베이스', part: 'bass', synth: 'bass', kind: 'bow', role: '저음', how: '박자에 맞춰 그어요', strings: ['E','A','D','G'], open: [28,33,38,43] },
  flute: { key: 'flute', label: '플루트', part: 'melody', synth: 'flute', kind: 'wind', woodwind: true, role: '높은 선율', how: '살짝 불며 키 누르기', mic: true },
  glock: { key: 'glock', label: '글로켄슈필', part: 'chords', synth: 'glock', kind: 'keys', role: '맑은 화음', how: '음판을 톡톡 쳐요' },
  violin: { key: 'violin', label: '바이올린', part: 'melody', synth: 'violin', kind: 'bow', role: '선율', how: '화면을 문질러요', strings: ['G','D','A','E'], open: [55,62,69,76] },
  piano: { key: 'piano', label: '피아노', part: 'melody', synth: 'piano', kind: 'keys', role: '선율', how: '건반을 눌러요' },
  organ: { key: 'organ', label: '오르간', part: 'harmony', synth: 'organ', kind: 'keys', role: '화음', how: '건반을 꾹 눌러요', hold: true },
  harp: { key: 'harp', label: '하프', part: 'harp', synth: 'harp', kind: 'harp', role: '화음', how: '줄을 뜯어요', landscape: true },
  voice: { key: 'voice', label: '성악가', part: 'melody', synth: 'choir', kind: 'voice', role: '선율', how: '노래해요', mic: true },
  trumpet: { key: 'trumpet', label: '트럼펫', part: 'melody', synth: 'trumpet', kind: 'wind', role: '선율', how: '불며 밸브', mic: true },
  horn: { key: 'horn', label: '호른', part: 'harmony', synth: 'horn', kind: 'wind', role: '화음', how: '불며 밸브', mic: true },
  drum: { key: 'drum', label: '드럼', part: 'drums', synth: 'drums', kind: 'strike', role: '리듬', how: '아래로 톡', motion: true },
  castanets: { key: 'castanets', label: '캐스터네츠', part: 'perc', synth: 'castanets', kind: 'tap', role: '장단', how: '손목을 탁!', motion: true },
};
export const INST_ORDER = [
  'conductor', 'voice', 'violin', 'viola', 'cello', 'bass', 'harp',
  'flute', 'piccolo', 'clarinet', 'oboe', 'trumpet', 'horn', 'trombone',
  'piano', 'organ', 'celesta', 'glock', 'marimba', 'timpani', 'drum', 'castanets',
];
// Display order and family filters share one source. Tuned bars use the
// keyboard controls but belong with percussion in the instrument picker.
export function instrumentFamily(inst) {
  const kind = INSTRUMENTS[inst]?.kind;
  if (kind === 'bow' || kind === 'harp') return 'strings';
  if (kind === 'wind') return 'winds';
  if (kind === 'keys' && !['glock', 'marimba'].includes(inst)) return 'keys';
  if (kind === 'baton' || kind === 'voice') return 'leads';
  return 'percussion';
}
/** 한 방에 들어올 수 있는 사람 수(server.js GAMES.orchestra.max 와 같게) */
export const MAX_PLAYERS = 50;
export const SUSTAIN_KINDS = ['wind', 'bow', 'voice'];
export const isSustain = (inst) => INSTRUMENTS[inst] && SUSTAIN_KINDS.includes(INSTRUMENTS[inst].kind);

export const DIFFS = ['easy', 'normal', 'hard'];
export const DIFF_LABEL = { easy: '쉬움', normal: '보통', hard: '어려움' };
const pickD = (diff, t) => (diff in t ? t[diff] : t.normal);

// ───────── 판정 창(초): [PERFECT, GOOD] ─────────
// 쉬움(기본)은 아주 넉넉하게, 보통은 예전 쉬움 정도, 어려움은 예전 그대로(원래 리듬 게임 수준)입니다.
const WIN = {
  tap: { easy: [0.14, 0.3], normal: [0.1, 0.22], hard: [0.045, 0.1] },
  sustain: { easy: [0.22, 0.45], normal: [0.16, 0.34], hard: [0.075, 0.16] },
  baton: { easy: [0.22, 0.45], normal: [0.17, 0.36], hard: [0.085, 0.18] },
};
export function windowFor(inst, diff) {
  const k = INSTRUMENTS[inst] ? INSTRUMENTS[inst].kind : 'tap';
  const t = k === 'baton' ? WIN.baton : SUSTAIN_KINDS.includes(k) ? WIN.sustain : WIN.tap;
  return pickD(diff, t);
}
/** 성악가 음정 허용 폭(반음, 옥타브는 따지지 않음) */
export const PITCH_TOL = { easy: 4, normal: 3, hard: 0.85 };
/** 성악가 보정 세기(1 = 목표 음으로 완전히 맞춤) */
export const VOICE_FIX = { easy: 1, normal: 1, hard: 0.45 };
/** 점수: PERFECT 1, GOOD 0.6, MISS 0 */
export const POINTS = { perfect: 1, good: 0.6, miss: 0 };
export const JUDGE_LABEL = { perfect: 'PERFECT', good: 'GOOD', miss: 'MISS' };

export function gradeOf(acc) {
  if (acc >= 0.92) return 'S';
  if (acc >= 0.8) return 'A';
  if (acc >= 0.65) return 'B';
  if (acc >= 0.45) return 'C';
  return 'D';
}
export const GRADE_WORD = { S: '기립 박수', A: '앙코르!', B: '멋진 합주', C: '조금 더 맞춰 봐요', D: '다음엔 더 잘할 거예요' };

// ───────── 트럼펫·호른 밸브(실제 C 트럼펫 운지) ─────────
// 1번 밸브 = 1, 2번 = 2, 3번 = 4. 0 은 개방(아무것도 안 누름).
const VALVE_CHART = {
  54: 7, 55: 5, 56: 6, 57: 3, 58: 1, 59: 2, 60: 0, 61: 7, 62: 5, 63: 6, 64: 3, 65: 1, 66: 2, 67: 0, 68: 6, 69: 3, 70: 1, 71: 2,
  72: 0, 73: 3, 74: 1, 75: 2, 76: 0, 77: 1, 78: 2, 79: 0, 80: 6, 81: 3, 82: 1, 83: 2, 84: 0,
};
function fold(m, lo, hi) {
  let x = m;
  while (x < lo) x += 12;
  while (x > hi) x -= 12;
  return x;
}
export function valvesFor(m) { return VALVE_CHART[fold(Math.round(m), 54, 84)] ?? 0; }
/** 누른 밸브로 낼 수 있는 음 중 target 에 가장 가까운 음(입술로 배음을 고르는 셈). 맞게 눌렀으면 target 그대로. */
export function pitchForValves(mask, target) {
  if (valvesFor(target) === mask) return target;
  let best = target, bd = 99;
  for (const [k, v] of Object.entries(VALVE_CHART)) {
    if (v !== mask) continue;
    for (const o of [-24, -12, 0, 12]) {
      const m = Number(k) + o;
      const d = Math.abs(m - target);
      if (d < bd && d > 0) { bd = d; best = m; }
    }
  }
  return best;
}
export function valveLabel(mask) {
  if (!mask) return '○';
  return [1, 2, 3].filter((k) => mask & (1 << (k - 1))).join('·');
}
// 연습(곡 없음)일 때 밸브 → 음: 트럼펫 둘째 배음 줄(G4 개방)
export const FREE_VALVE_NOTE = { 0: 67, 2: 66, 1: 65, 3: 64, 6: 63, 5: 62, 7: 61, 4: 64 };

// B♭ 테너 트롬본. 맞는 배음에서 반음씩 낮추는 슬라이드 7단(첫 포지션은 0).
const PARTIALS = [46, 53, 58, 62, 65, 68, 70, 72];
export function slideFor(m) {
  const note = fold(Math.round(m), 40, 72);
  return PARTIALS.find(x => x >= note) - note;
}
export const slidePitch = (pos, target) => target + slideFor(target) - pos;

// 플루트용 세 키. 아래에서부터 한 개씩 손을 떼며 올라가는 간이 운지.
export const FLUTE_NOTES = [84, 83, 81, 79, 77, 76, 74, 72];
export function fluteKeys(m) {
  const target = 72 + ((Math.round(m) % 12) + 12) % 12;
  if (target === 72) return m < 84 ? 7 : 0;
  return FLUTE_NOTES.reduce((best, v, k) => Math.abs(v-target) < Math.abs(FLUTE_NOTES[best]-target) ? k : best, 0);
}
export function flutePitch(mask, target) {
  const want = fluteKeys(target);
  return target + FLUTE_NOTES[mask] - FLUTE_NOTES[want];
}

// 현악기 종류별 실제 울리는 개방현의 음높이. 기본값은 바이올린입니다.
export const STRINGS = INSTRUMENTS.violin.strings;
export const OPEN_STRING = INSTRUMENTS.violin.open;
export function stringFor(m, inst = 'violin') {
  const open = INSTRUMENTS[inst].open;
  return m < open[1] ? 0 : m < open[2] ? 1 : m < open[3] ? 2 : 3;
}

// ───────── 계이름 ─────────
const SOLFA = ['도', '도♯', '레', '미♭', '미', '파', '파♯', '솔', '솔♯', '라', '시♭', '시'];
const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'B♭', 'B'];
/** 번역 함수(i18n 모듈이 올라와 있으면 t, 없으면 원문에 값만 채움). Node 시험에서도 불러올 수 있게 전역으로 찾습니다. */
export const T = (ko, vars) => {
  const f = globalThis.PCG && globalThis.PCG.t;
  if (f) return f(ko, vars);
  return vars ? String(ko).replace(/\{(\w+)\}/g, (all, k) => (k in vars ? String(vars[k]) : all)) : String(ko);
};
export const solfa = (m) => T(SOLFA[((Math.round(m) % 12) + 12) % 12]);
export const noteName = (m) => NAMES[((Math.round(m) % 12) + 12) % 12] + (Math.floor(Math.round(m) / 12) - 1);

// ───────── 지휘 무늬 ─────────
// 박 위치(4분음표 박)와 지휘봉이 움직이는 방향. 6/8 은 두 박(점4분)으로 젓습니다.
export const PATTERNS = {
  '4/4': [[0, 'down'], [1, 'left'], [2, 'right'], [3, 'up']],
  '3/4': [[0, 'down'], [1, 'right'], [2, 'up']],
  '2/4': [[0, 'down'], [1, 'up']],
  '6/8': [[0, 'down'], [1.5, 'up']],
};
export const patternOf = (song) => PATTERNS[(song && song.timeSig ? song.timeSig.join('/') : '4/4')] || PATTERNS['4/4'];
export const DIR_ARROW = { down: '↓', left: '←', right: '→', up: '↑' };
export const DIR_KO = { down: '아래로', left: '왼쪽으로', right: '오른쪽으로', up: '위로' };
/** 쉬움·보통은 방향을 따지지 않습니다. 어려움만 정확한 방향이어야 합니다. */
export function dirOk(want, got, diff) {
  if (diff !== 'hard' || !want) return true;
  return want === got;
}

// ───────── 악보 만들기 ─────────
// 남길 음 사이 최소 간격: 박과 초 둘 다 봅니다(빠른 곡에서도 쉬움이 너무 빽빽하지 않게).
const GAP_BEATS = { easy: 1.5, normal: 1, hard: 0.24 };
const GAP_SEC = { easy: 1.1, normal: 0.85, hard: 0.11 };
function minGap(song, b, diff) {
  const bpm = bpmAt(song, b);
  return Math.max(pickD(diff, GAP_BEATS), (pickD(diff, GAP_SEC) * bpm) / 60) - 1e-6;
}
// 쉬움·보통은 정박 위의 음을 먼저 남깁니다(엇박 음은 앞 음에 묶임).
function onGrid(b, diff) {
  if (diff === 'hard') return true;
  return Math.abs(b - Math.round(b)) < 1e-3;
}

function thin(src, song, diff, { grid = true } = {}) {
  const kept = [];
  for (const n of src) {
    const last = kept[kept.length - 1];
    const tooSoon = last && n.b - last.b < minGap(song, last.b, diff);
    const offGrid = grid && last && !onGrid(n.b, diff) && n.b - last.b < 2;
    if (last && (tooSoon || offGrid)) {
      last.fill.push([round4(n.b - last.b), n.d, n.m, n.v]);
      last.end = Math.max(last.end, n.b + n.d);
      continue;
    }
    kept.push({ ...n, fill: [], end: n.b + n.d });
  }
  for (let i = 0; i < kept.length; i++) {
    const k = kept[i];
    const nb = i + 1 < kept.length ? kept[i + 1].b : Infinity;
    k.d = round4(Math.max(0.25, Math.min(nb - k.b, k.end - k.b)));
    delete k.end;
  }
  return kept;
}
const round4 = (x) => Math.round(x * 10000) / 10000;

function pitchedNotes(song, inst, diff) {
  const I = INSTRUMENTS[inst];
  let src = (song.parts[I.part] || []).map(([b, d, m, v]) => ({ b, d, m, v: v ?? 0.8 }));
  // 같은 박에 여러 음이 있으면(화음) 가장 높은 음 하나만
  const byB = new Map();
  for (const n of src) { const k = Math.round(n.b * 1000); const p = byB.get(k); if (!p || n.m > p.m) byB.set(k, n); }
  src = [...byB.values()].sort((a, b) => a.b - b.b);
  // 악기 음역에 맞춥니다
  const range = {
    viola: [48, 81], trombone: [40, 72], piccolo: [74, 103], clarinet: [50, 89], oboe: [58, 91], marimba: [45, 84], celesta: [60, 96],
    cello: [36, 72], bass: [28, 55], flute: [60, 96], glock: [79, 103], trumpet: [54, 84], horn: [45, 74], violin: [55, 93], voice: [48, 84], piano: [36, 96], organ: [48, 84] }[inst] || [36, 96];
  const med = median(src.map((n) => n.m));
  let shift = ({ piccolo: 24, celesta: 12, marimba: -12, cello: -12, bass: -12, flute: 12, glock: 24 })[inst] || 0;
  while (med + shift > range[1] - 4) shift -= 12;
  while (med + shift < range[0] + 4) shift += 12;
  src = src.map((n) => ({ ...n, m: fold(n.m + shift, range[0], range[1]) }));
  const notes = diff === 'hard' && inst !== 'piano' ? thin(src, song, 'hard', { grid: false }) : thin(src, song, diff);
  for (const n of notes) {
    if (I.kind === 'wind') n.valves = inst === 'trombone' ? slideFor(n.m) : I.woodwind ? fluteKeys(n.m) : valvesFor(n.m);
    if (I.kind === 'bow') n.str = stringFor(n.m, inst);
  }
  // 피아노 어려움: 마디 첫 박의 긴 음에 화음 한 음을 더합니다(두 건반 같이 누르기)
  if (inst === 'piano' && diff === 'hard') {
    const extra = [];
    for (const n of notes) {
      const pos = n.b % song.barLen;
      if (pos > 1e-3 || n.d < 1) continue;
      const c = chordAt(song, n.b);
      if (!c) continue;
      const tones = c.ivs.map((iv) => (c.root + iv) % 12);
      let best = null;
      for (let m = n.m - 3; m >= n.m - 9; m--) if (tones.includes(((m % 12) + 12) % 12)) { best = m; break; }
      if (best != null) extra.push({ b: n.b, d: n.d, m: best, v: n.v * 0.8, fill: [], chord: true });
    }
    notes.push(...extra);
    notes.sort((a, b) => a.b - b.b || b.m - a.m);
  }
  return notes;
}
function median(a) { if (!a.length) return 64; const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; }

// 드럼: 킥·스네어·탐·심벌 가운데 한 박에 하나. 하이햇은 빼고, 너무 성기면 마디 첫 박을 채웁니다.
const DRUM_RANK = { 49: 6, 57: 6, 38: 5, 40: 5, 36: 4, 35: 4, 48: 3, 50: 3, 47: 3, 45: 3, 43: 3, 41: 3, 37: 2 };
function drumNotes(song, diff) {
  const byB = new Map();
  for (const [b, d, m, v] of song.parts.drums || []) {
    if (!DRUM_RANK[m]) continue;
    const k = Math.round(b * 1000);
    const p = byB.get(k);
    if (!p || DRUM_RANK[m] > DRUM_RANK[p.m]) byB.set(k, { b, d, m, v: v ?? 0.8 });
  }
  let src = [...byB.values()].sort((a, b) => a.b - b.b);
  src = fillSparse(src, song, diff, 36);
  return thin(src, song, diff).map((n) => ({ ...n, fill: [] }));
}
function castanetNotes(song, diff) {
  let src = (song.parts.perc || []).map(([b, d, m, v]) => ({ b, d, m: 85, v: v ?? 0.8 }));
  src = fillSparse(src, song, diff, 85, true);
  // 어려움: 짧은 사이에 몰린 음(3개 이상, 0.75박 안)은 '굴리기' 하나로
  if (diff === 'hard') {
    const out = [];
    for (let i = 0; i < src.length; i++) {
      let j = i;
      while (j + 1 < src.length && src[j + 1].b - src[i].b <= 0.75 && src[j + 1].b - src[j].b <= 0.3) j++;
      if (j - i >= 2) { out.push({ ...src[i], d: round4(src[j].b - src[i].b + 0.25), roll: true }); i = j; } else out.push(src[i]);
    }
    src = out;
  }
  return thin(src, song, diff).map((n) => ({ ...n, fill: [] }));
}
// 마디마다 한 음도 없으면 채웁니다(자장가처럼 북이 거의 없는 곡에서도 할 일이 있게).
function fillSparse(src, song, diff, m, offbeat = false) {
  const bars = Math.ceil(song.beats / song.barLen);
  const have = new Set(src.map((n) => Math.floor(n.b / song.barLen + 1e-6)));
  const add = [];
  const ts = (song.timeSig || [4, 4]).join('/');
  const pat = offbeat ? ({ '4/4': [1, 3], '3/4': [1, 2], '2/4': [1], '6/8': [1.5] }[ts] || [1]) : [0];
  for (let k = 0; k < bars; k++) {
    if (have.has(k)) continue;
    for (const p of pat) {
      const b = k * song.barLen + p;
      if (b < song.beats - 0.5) add.push({ b, d: 0.5, m, v: 0.7 });
    }
  }
  return src.concat(add).sort((a, b) => a.b - b.b);
}
function batonNotes(song, diff) {
  const pat = patternOf(song);
  const out = [];
  const bars = Math.ceil(song.beats / song.barLen);
  for (let k = 0; k < bars; k++) {
    pat.forEach(([off, dir], idx) => {
      if (diff !== 'hard' && idx !== 0) return; // 쉬움·보통은 마디 첫 박만
      const b = k * song.barLen + off;
      if (b >= song.beats - 0.01) return;
      out.push({ b, d: diff !== 'hard' ? song.barLen : pat[idx + 1] ? pat[idx + 1][0] - off : song.barLen - off, m: 0, v: 0.8, dir, n: idx + 1, fill: [] });
    });
  }
  return out;
}

// ───────── 하프: 줄 다섯 개를 화음에 맞춰 저절로 고르기 ─────────
// 피아노 어려움의 화음 음처럼 곡의 화음(chordAt)을 그대로 씁니다. 화음마다 가장 낮은 줄(1번)을 앞 화음의 1번 줄과 가깝게 두고,
// 그 위로 화음 음을 차례로 쌓아 1~5번 줄을 만듭니다(낮은 음 → 높은 음). 화음이 없는 곳은 곡 조의 으뜸화음, 곡이 없으면 5음 음계.
export const HARP_N = 5;
export const HARP_FREE = [60, 62, 64, 67, 69]; // 연습(곡 없음): 도 레 미 솔 라, 아무 줄이나 뜯어도 어울림
const KEY_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** 'D' 'Am' 'F#m' 'Bb' → { root, ivs } */
export function keyChord(key) {
  const m = /^([A-G])([#b]?)(m?)/.exec(String(key || 'C'));
  if (!m) return { root: 0, ivs: [0, 4, 7] };
  const root = (KEY_PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12) % 12;
  return { root, ivs: m[3] ? [0, 3, 7] : [0, 4, 7] };
}
/** 화음 하나 → 다섯 줄 음(오름차순). prevLow: 앞 화음의 1번 줄(가깝게 이어지게) */
export function voiceHarp(chord, prevLow = 57) {
  let pcs = [...new Set(chord.ivs.map((iv) => (chord.root + iv) % 12))];
  if (pcs.length > 4) pcs = pcs.filter((p) => p !== (chord.root + 7) % 12);
  let low = null, best = 1e9;
  for (let m = 50; m <= 64; m++) {
    if (!pcs.includes(m % 12)) continue;
    // 앞 줄과 가깝게, 그러면서 너무 낮거나 높아지지 않게(57 근처), 같으면 으뜸음을 바닥에
    const cost = Math.abs(m - prevLow) + Math.abs(m - 57) * 0.35 + (m % 12 === chord.root ? -0.6 : 0);
    if (cost < best) { best = cost; low = m; }
  }
  const out = [low];
  for (let m = low + 1; out.length < HARP_N && m < low + 40; m++) if (pcs.includes(m % 12)) out.push(m);
  return out;
}
const harpCache = new WeakMap();
/** 곡 전체의 하프 줄 계획: [{ beat, dur, strings }] (화음 순서대로, 앞 화음과 가깝게 이어서) */
export function harpPlan(song) {
  if (!song) return [];
  let plan = harpCache.get(song);
  if (plan) return plan;
  plan = [];
  let prevLow = 57;
  for (const c of song.chordTrack || []) {
    const strings = voiceHarp(c, prevLow);
    prevLow = strings[0];
    plan.push({ beat: c.beat, dur: c.dur, strings });
  }
  if (!plan.length) plan.push({ beat: 0, dur: song.beats || 1e9, strings: voiceHarp(keyChord(song.key)) });
  harpCache.set(song, plan);
  return plan;
}
/** 지금 박의 하프 줄 다섯 음(1번 → 5번, 낮은 음 → 높은 음). 곡이 없으면 HARP_FREE */
export function harpStrings(song, beat) {
  if (!song) return HARP_FREE.slice();
  const plan = harpPlan(song);
  let k = 0;
  // 화음이 바뀌기 조금 전(0.12박)부터 다음 화음 줄로 바꿔, 박에 딱 맞춰 뜯어도 새 화음이 나게 합니다
  for (let i = 0; i < plan.length; i++) if (plan[i].beat <= beat + 0.12) k = i; else break;
  const p = plan[k];
  // 곡 앞(첫 화음 전)·화음 없음(N) 구간: 가장 가까운 화음을 그대로 둡니다
  return p.strings.slice();
}
const HARP_STEP = { easy: 1, normal: 1, hard: 0.5 };
// 1→5→1 로 오르내리는 펼침화음. 화음이 바뀌면 1번 줄부터 다시
const ARP = [0, 1, 2, 3, 4, 3, 2, 1];
function harpNotes(song, diff) {
  const plan = harpPlan(song);
  const step = pickD(diff, HARP_STEP);
  const src = [];
  for (const p of song.chordTrack && song.chordTrack.length ? plan : []) {
    let k = 0;
    for (let b = p.beat; b < p.beat + p.dur - 1e-6 && b < song.beats - 0.5; b += step) {
      const str = ARP[k++ % ARP.length];
      src.push({ b: round4(b), d: step, m: p.strings[str], v: 0.75, str });
    }
  }
  return thin(src, song, diff).map((n) => ({ ...n, fill: [] }));
}

/** 곡·악기·난이도 → 그 사람이 따라 할 악보 */
export function buildPart(song, inst, diff = 'easy') {
  const I = INSTRUMENTS[inst];
  if (!song || !I) return { inst, diff, notes: [], lo: 60, hi: 72, sustain: false };
  let notes;
  if (I.kind === 'baton') notes = batonNotes(song, diff);
  else if (I.kind === 'strike') {
    notes = drumNotes(song, diff);
    // 팀파니는 현재 화음의 근음에 조율합니다.
    if (inst === 'timpani') for (const n of notes) n.m = 36 + (chordAt(song, n.b)?.root ?? keyChord(song.key).root) % 12;
  }
  else if (I.kind === 'tap') notes = castanetNotes(song, diff);
  else if (I.kind === 'harp') notes = harpNotes(song, diff);
  else notes = pitchedNotes(song, inst, diff);
  notes.forEach((n, i) => { n.i = i; });
  let lo = 127, hi = 0;
  for (const n of notes) {
    if (!n.m) continue;
    lo = Math.min(lo, n.m); hi = Math.max(hi, n.m);
    for (const f of n.fill) { lo = Math.min(lo, f[2]); hi = Math.max(hi, f[2]); }
  }
  if (lo > hi) { lo = 60; hi = 72; }
  return { inst, diff, notes, lo, hi, sustain: isSustain(inst), songId: song.id, barLen: song.barLen };
}

/** 지금 박에 울려야 할 음(관·현·성악이 소리를 내는 동안 따라갈 음높이). rest = 쉼표 구간이면 true */
export function targetAt(part, beat) {
  const ns = part.notes;
  if (!ns.length) return null;
  let lo = 0, hi = ns.length - 1, k = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (ns[mid].b <= beat + 0.06) { k = mid; lo = mid + 1; } else hi = mid - 1; }
  if (k < 0) return { m: ns[0].m, note: ns[0], rest: true, next: ns[0] };
  // 피아노 화음 음은 건너뜁니다
  while (k > 0 && ns[k].chord) k--;
  const n = ns[k];
  let m = n.m;
  for (const f of n.fill) if (n.b + f[0] <= beat + 0.06) m = f[2];
  let nextIndex = k + 1;
  while (ns[nextIndex]?.chord) nextIndex++;
  const next = ns[nextIndex] || null;
  const rest = beat > n.b + n.d + 0.05;
  return { m: rest && next ? next.m : m, note: n, rest, next };
}

/** 피아노 쉬움·보통: 남긴 음 하나를 누르면 묶인 음까지 이어서(박 기준) */
export function fillOf(note) { return note && note.fill ? note.fill : []; }

/** CD 고르기 칩: 별(1~10)과 음 수(선율 피아노 기준) */
const statCache = new Map();
export function chartStats(song, diff, inst = 'piano') {
  const key = song.id + '|' + diff + '|' + inst;
  if (statCache.has(key)) return statCache.get(key);
  const p = buildPart(song, inst, diff);
  const sec = song.lengthSec || 60;
  const nps = p.notes.length / sec;
  const stars = Math.max(1, Math.min(10, Math.round(nps * 2.6 + (diff === 'hard' ? 2.2 : diff === 'normal' ? 1 : 0))));
  const r = { stars, count: p.notes.length };
  statCache.set(key, r);
  return r;
}

// ───────── 아이콘(64×64, 선은 currentColor) ─────────
const S = (inner) => `<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
const SOFT = 'fill="currentColor" fill-opacity=".18" stroke="none"';
export const ICONS = {
  viola: S('<g transform="rotate(26 32 32)"><path d="M32 6v37M27 10h10m-10 5h10M31 22C13 22 23 32 23 35S14 42 19 51Q31 61 45 51C50 42 41 39 41 35S51 22 33 22Z M26 36l-2 6m15-6-2 6m-8 7h6"/></g><path d="M9 19 54 50"/>'),
  trombone: S('<g transform="rotate(-24 32 32)"><path d="M5 27h46a5 5 0 0 1 0 10H9a8 8 0 0 0 0 16h12q7 0 14 6V43q-7 6-14 6H9M19 27v10M28 27v10M5 24v6"/></g>'),
  timpani: S('<ellipse cx="32" cy="30" rx="23" ry="6"/><path d="M9 30a23 19 0 0 0 46 0M20 47l-3 9m27-9 3 9M20 9l14 20M45 9 30 29"/><circle cx="20" cy="9" r="4"/><circle cx="45" cy="9" r="4"/>'),
  piccolo: S('<g transform="rotate(-42 32 32)"><rect x="8" y="28" width="48" height="9" rx="3"/><path d="M12 27v10m8-10v10m29-10v10M26 28h18" stroke-width="4"/><circle cx="30" cy="33" r="2"/><circle cx="38" cy="33" r="2"/></g>'),
  clarinet: S('<g transform="rotate(32 32 32)"><path d="M32 3v7l-4 6v29l-4 12h16l-4-12V16l-4-6M26 18h12M25 43h14M36 25h5v13h-5M31 24h2m-2 6h2m-2 6h2"/></g>'),
  oboe: S('<g transform="rotate(-30 32 32)"><path d="M32 4v13m-4 0h8v30l2 11H26l2-11ZM36 23h5v16h-5m-9 7h10m-11-5h-4V27h5m4 0h2m-2 6h2m-2 6h2"/></g>'),
  marimba: S('<path d="M6 29h52M9 32v24m46-24v24M17 33v17m8-17v14m8-14v11m8-11v8m7-8v5M20 8l16 16M45 8 29 24"/><path stroke-width="5" d="M10 25h5m5 0h5m5 0h5m5 0h5m5 0h5"/>'),
  celesta: S('<path d="M9 36V15h46v21M6 36h52v7H6ZM13 43v13m38-13v13M23 36v7m9-7v7m9-7v7M32 19v12m-6-6h12m-10-4 8 8m-8 0 8-8"/>'),
  cello: S(`<path d="M28 19C12 16 14 29 20 32Q9 40 15 48Q28 58 41 48Q47 40 36 32C42 29 44 16 28 19Z" ${SOFT}/><path d="M28 19C12 16 14 29 20 32Q9 40 15 48Q28 58 41 48Q47 40 36 32C42 29 44 16 28 19ZM28 6V31M24 9h8m-8 36h8M28 53v7M21 35l-1 5m15-5 1 5M47 11l9 41"/>`),
  bass: S(`<path d="M31 14C22 24 14 24 20 33C5 47 20 54 31 54S57 47 42 33C48 24 40 24 31 14Z" ${SOFT}/><path d="M31 14C22 24 14 24 20 33C5 47 20 54 31 54S57 47 42 33C48 24 40 24 31 14ZM31 5V47M26 6h10m-10 5h10m-10 34h10M31 54v6m-8-25-2 6m18-6 2 6"/>`),
  flute: S(`<g transform="rotate(-38 32 32)"><rect x="3" y="28" width="58" height="9" rx="3" ${SOFT}/><rect x="3" y="28" width="58" height="9" rx="3"/><path d="M15 29v6m38-6v6"/><ellipse cx="9" cy="29" rx="4" ry="3"/><circle cx="25" cy="28" r="3"/><circle cx="35" cy="28" r="3"/><circle cx="45" cy="28" r="3"/></g>`),
  glock: S(`<path d="M7 18V48M17 20V46M27 22V44M37 24V42M47 26V40M57 28V38" stroke-width="6"/><path d="M15 55 47 9"/><circle cx="49" cy="7" r="4" fill="currentColor"/>`),
  conductor: S(`<path d="M44 52c7-4 11-11 11-19" stroke-dasharray="1 5" stroke-width="2.4"/><path d="M14 50 47 15"/><path d="M10 55l8-8" stroke-width="7"/><circle cx="48" cy="14" r="3.2" fill="currentColor" stroke="none"/><path d="M52 8l2-3M55 13h3M44 7l-1-3" stroke-width="2"/>`),
  violin: S(`<g transform="rotate(-38 32 33)"><path d="M32 24c-7 0-10 3-10 7 0 3 3 4 3 6 0 2-4 3-4 7 0 5 4 8 11 8s11-3 11-8c0-4-4-5-4-7 0-2 3-3 3-6 0-4-3-7-10-7z" ${SOFT}/><path d="M32 24c-7 0-10 3-10 7 0 3 3 4 3 6 0 2-4 3-4 7 0 5 4 8 11 8s11-3 11-8c0-4-4-5-4-7 0-2 3-3 3-6 0-4-3-7-10-7z"/><path d="M32 24V8"/><circle cx="32" cy="6.5" r="2.4"/><path d="M27.5 36c1 1.5 1 4 0 5.5M36.5 36c-1 1.5-1 4 0 5.5" stroke-width="2"/><path d="M29 47h6" stroke-width="2.4"/></g><path d="M10 50 56 20" stroke-width="2.2"/>`),
  piano: S(`<rect x="6" y="18" width="52" height="30" rx="4" ${SOFT}/><rect x="6" y="18" width="52" height="30" rx="4"/><path d="M16.4 18v30M26.8 18v30M37.2 18v30M47.6 18v30" stroke-width="2"/><path d="M13 18v15h7V18M23.5 18v15h6.5V18M40 18v15h7V18" fill="currentColor" stroke-width="1.5"/>`),
  voice: S(`<rect x="23" y="7" width="18" height="28" rx="9" ${SOFT}/><rect x="23" y="7" width="18" height="28" rx="9"/><path d="M23 17h18M23 24h18" stroke-width="2"/><path d="M16 29c0 10 7 16 16 16s16-6 16-16"/><path d="M32 45v10M23 56h18"/>`),
  trumpet: S(`<path d="M37 33c8 0 13-4 21-11v24c-8-7-13-11-21-11z" ${SOFT}/><path d="M4 33h4M8 30v6"/><path d="M8 33h29"/><path d="M37 33c8 0 13-4 21-11v24c-8-7-13-11-21-11"/><path d="M15 33v7a4 4 0 0 0 4 4h14a4 4 0 0 0 4-4v-7" stroke-width="2.4"/><path d="M20 23v10M26 23v10M32 23v10" stroke-width="3.4"/><path d="M18 21h4M24 21h4M30 21h4" stroke-width="2.6"/>`),
  horn: S(`<circle cx="28" cy="35" r="15" ${SOFT}/><circle cx="28" cy="35" r="15"/><circle cx="28" cy="35" r="8" stroke-width="2.4"/><path d="M40 26c5-4 9-9 12-16 3 5 6 8 9 9-7 2-12 5-16 11"/><path d="M13 35H5" stroke-width="2.4"/><path d="M24 22v-5M30 22v-5" stroke-width="2.4"/>`),
  drum: S(`<ellipse cx="32" cy="38" rx="21" ry="7" ${SOFT}/><ellipse cx="32" cy="38" rx="21" ry="7"/><path d="M11 38v11c0 4 9 7 21 7s21-3 21-7V38"/><path d="M18 43l5 11M29 45l1 11M40 45l-1 11M48 42l-4 11" stroke-width="2"/><path d="M12 8l20 26M52 8 34 33" stroke-width="3.4"/><circle cx="12" cy="8" r="2.6" fill="currentColor" stroke="none"/><circle cx="52" cy="8" r="2.6" fill="currentColor" stroke="none"/>`),
  organ: S(`<path d="M10 30V14M17 30V9M24 30V12M31 30V6M38 30V12M45 30V9M52 30V14" stroke-width="4"/><rect x="6" y="30" width="52" height="24" rx="3" ${SOFT}/><rect x="6" y="30" width="52" height="24" rx="3"/><path d="M6 40h52" stroke-width="2"/><path d="M14 40v14M22 40v14M30 40v14M38 40v14M46 40v14" stroke-width="1.6"/>`),
  harp: S(`<path d="M14 56 12 10c10 0 16 4 22 10s14 9 20 8L48 56z" ${SOFT}/><path d="M12 10l2 46h34"/><path d="M12 10c10 0 16 4 22 10s14 9 20 8"/><path d="M14 56 54 28" stroke-width="5"/><path d="M19 14v38M25 16v33M31 19v28M37 24v19M43 27v12" stroke-width="1.6"/>`),
  castanets: S(`<path d="M8 36c0-9 7-15 15-15 7 0 12 5 12 11 0 8-7 14-15 14-7 0-12-4-12-10z" ${SOFT}/><path d="M8 36c0-9 7-15 15-15 7 0 12 5 12 11 0 8-7 14-15 14-7 0-12-4-12-10z"/><path d="M29 30c0-9 7-15 15-15 7 0 12 5 12 11 0 8-7 14-15 14" /><path d="M14 36c2-5 6-8 11-8" stroke-width="2"/><path d="M33 13c3-6 9-7 12-3" stroke-width="2"/><path d="M47 47l3 3M52 42l4 1M42 50l0 4" stroke-width="2.2"/>`),
};
