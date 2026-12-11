// 마르코폴로 게임 큰 화면: 폰을 이마에 대고 내 낱말을 맞히는 파티 게임. 2~10인.
// 큰 화면이 판을 진행합니다(서버는 전달만). 낱말은 폰마다 따로(d2c slot) 보내고 game_state 에는 절대 싣지 않습니다. 끝나면 results 에서 공개.
// 방식 classic: 차례마다 ask(질문) -> vote(예/아니오/애매) -> reveal -> guess(맞히기). 맞히면 순위 확정, 틀리면 차례 넘김.
// 방식 relay(빨리 맞히기): 팀이 번갈아 한 명이 이마에 대고 숙이면 정답·젖히면 패스, 제한 시간 안에 많이.
// 시험: ?bots=N&autostart=1&fast=4 (봇이 질문·투표·맞히기를 알아서). window.__forehead
import { createSettings, fields } from '/common/settings.js';
import { sendHaptic } from '/common/haptics.js';
import { t, mountSwitcher } from '/common/i18n.js';
import { mountChatFeed } from '/common/chat.js';
import { cleanChat } from '/common/chat-core.mjs';
import {
  MAX_PLAYERS, CATEGORY_IDS, CATEGORY_LABEL, mulberry32, dealWords, matchGuess, leaksSecret, nextActive, isFinished, tallyVotes, rankPlayers,
  relaySchedule, botQuestion, botVote, botGuess, WORDS
} from './logic.mjs';
import { sfx, audio } from './sfx.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const BOTS = clamp(parseInt(params.get('bots'), 10) || 0, 0, MAX_PLAYERS);
const AUTOSTART = params.has('autostart');
const FAST = clamp(Number(params.get('fast')) || 1, 1, 12);
const SEED = params.has('seed') ? Number(params.get('seed')) : null;

// 시간 상수(초). 실제 폰 검증 전 값.
const VOTE_S = 12; // 다른 사람들이 답하는 시간
const REVEAL_S = 2.2; // 투표 결과 보여 주는 시간
const GUESS_S = 15; // 맞히기 시간
const BETWEEN_S = 2.4; // 차례 사이
const RELAY_INTRO_S = 3.5;
const RELAY_BETWEEN_S = 3.5;
const PLAY_CAP_S = 12 * 60; // 방 시간 제한(15분)에 걸리지 않게 이때까지만 새 차례를 시작합니다

await Promise.race([Promise.all([document.fonts.load('400 64px Anton'), document.fonts.load('800 64px "Pretendard Variable"')]), new Promise((r) => setTimeout(r, 1500))]).catch(() => {});
mountSwitcher($('langBox'), { reload: true, compact: true });
const feed = mountChatFeed($('feed'), { max: 8, fadeMs: 25000 });

// ---------- 소켓 ----------
const socket = io({ transports: ['websocket', 'polling'], tryAllTransports: true });
function send(event, data, slot) { if (!socket.connected) return; socket.emit('d2c', slot != null ? { event, slot, data } : { event, data }); }
let roomCode = '';
let serverPlayers = [];
let hadRoom = false;
let readyNow = new Set();
socket.on('connect', () => { let saved = null; try { saved = sessionStorage.getItem('pcg-forehead-room'); } catch (e) {} socket.emit('join', { role: 'display', game: 'forehead', room: saved }); });
socket.on('room', async (r) => {
  try { sessionStorage.setItem('pcg-forehead-room', r.code); } catch (e) {}
  serverPlayers = r.players || []; roomCode = r.code; syncRoster();
  if (r.fresh && hadRoom && game.phase !== 'lobby') backToLobby('서버가 다시 시작돼서 대기실로 돌아왔어요');
  hadRoom = true;
  $('code').textContent = r.code; $('codeMini').textContent = r.code;
  try { const res = await fetch(`/api/qr?room=${r.code}`).then((x) => x.json()); $('qr').src = res.qr; $('qrMini').src = res.qr; $('url').textContent = res.url.replace(/^https?:\/\//, ''); $('warn').classList.toggle('hidden', Boolean(res.secure)); } catch (e) {}
  renderLobby(); pushState(true);
});
let knownSlots = new Set();
socket.on('players', (p) => {
  serverPlayers = p.players || [];
  for (const s of serverPlayers) if (!knownSlots.has(s.slot)) { knownSlots.add(s.slot); if (game.phase === 'lobby') sfx.join(); }
  syncRoster(); renderLobby(); pushState(true);
});
socket.on('display_replaced', () => $('replaced').classList.remove('hidden'));
socket.on('ready_state', (st) => { readyNow = new Set(st && Array.isArray(st.ready) ? st.ready : []); renderLobby(); });
socket.on('start_game', () => startGame());
socket.on('calibrate', (d) => { resendWord(d.slot); pushState(true); });
socket.on('chat', (d) => onChat(d));
socket.on('vote', (d) => onVote(d));
socket.on('pass', (d) => onPass(d));
socket.on('guess_now', (d) => onGuessNow(d));
socket.on('flip', (d) => onFlip(d));
setInterval(() => { if (socket.connected) socket.timeout(2000).emit('ping_rtt', performance.now(), () => {}); }, 4000);

// ---------- 설정 ----------
const settings = createSettings({
  game: 'forehead', keys: true,
  fields: [
    fields.choice('mode', '방식', [{ value: 'classic', label: '마르코폴로 게임', hint: '차례로 질문하고 맞히기' }, { value: 'relay', label: '빨리 맞히기', hint: '숙이면 정답, 젖히면 패스' }], { default: 'classic', hotkey: 'm' }),
    fields.choice('cat', '분류', [{ value: 'all', label: '전체' }, ...CATEGORY_IDS.map((c) => ({ value: c, label: CATEGORY_LABEL[c] }))], { default: 'all', hotkey: 'c' }),
    fields.choice('qtime', '질문 시간', [{ value: '20', label: '20초' }, { value: '30', label: '30초' }, { value: '45', label: '45초' }, { value: '60', label: '60초' }], { default: '30', hotkey: 'q' }),
    fields.choice('rounds', '라운드', [{ value: '3', label: '3라운드' }, { value: '5', label: '5라운드' }, { value: '8', label: '8라운드' }], { default: '5', hotkey: 'r' }),
    fields.choice('rtime', '한 번 숙임 시간', [{ value: '30', label: '30초' }, { value: '60', label: '60초' }, { value: '90', label: '90초' }], { default: '60', hotkey: 't' })
  ],
  onChange: () => { renderLobby(); pushState(true); }
});
settings.attach(socket); settings.mount($('setBox')); settings.mount($('setBoxOver'), { compact: true });

// ---------- 명단 ----------
/** @type {Map<number, any>} */
const roster = new Map();
const game = { phase: 'lobby', mode: 'classic', stage: 'lobby', order: [], turn: 0, round: 1, maxRounds: 5, qtime: 30, rtime: 60, cats: [], t: 0, tMax: 1, clock: 0, startedAt: 0,
  question: null, votes: {}, tally: tallyVotes({}), verdict: null, guessInfo: null, solvedCount: 0, results: null, banner: '', relay: null, rng: Math.random, botAt: {}, used: new Set() };

function mk(slot) { return { slot, name: `${slot}P`, color: '#888', present: false, connected: false, bot: false, entry: null, solvedAt: null, wrong: 0, rank: 0, correct: 0, passes: 0, team: 0 }; }
function syncRoster() {
  const seen = new Set();
  for (const p of serverPlayers) {
    seen.add(p.slot);
    const R = roster.get(p.slot) || mk(p.slot);
    roster.set(p.slot, R);
    Object.assign(R, { name: p.name, color: p.color, present: true, connected: p.connected !== false, bot: false });
  }
  for (const [slot, R] of [...roster]) {
    if (seen.has(slot)) continue;
    if (R.bot) { if (game.phase === 'lobby' || game.phase === 'over') roster.delete(slot); continue; }
    if (game.phase === 'lobby' || game.phase === 'over') roster.delete(slot);
    else R.connected = false;
  }
  if (game.phase === 'lobby' || game.phase === 'over') {
    let need = BOTS;
    for (let s = MAX_PLAYERS; s >= 1 && need > 0; s--) {
      if (seen.has(s)) continue;
      const R = mk(s);
      Object.assign(R, { name: `BOT${s}`, color: BOT_COLORS[s], present: true, connected: true, bot: true });
      roster.set(s, R); need--;
    }
  }
}
const BOT_COLORS = { 1: '#ff5a5f', 2: '#3ab4ff', 3: '#ffc93c', 4: '#5ee07a', 5: '#c77dff', 6: '#ff8fd1', 7: '#3ee6d6', 8: '#ff9b3d', 9: '#b6f03c', 10: '#f4f6fa' };
const P = (slot) => roster.get(slot);
const participants = () => game.order.map((s) => roster.get(s)).filter(Boolean);
const solvedSet = () => new Set(participants().filter((p) => p.solvedAt != null).map((p) => p.slot));
const humans = () => [...roster.values()].filter((p) => p.present && !p.bot);

function toast(msg) { const el = $('toast'); el.textContent = t(msg); el.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => el.classList.add('hidden'), 2600); }

// ---------- 아바타(그림) ----------
const EARS = [
  () => '',
  (c) => `<circle cx="26" cy="46" r="15" fill="${c}"/><circle cx="94" cy="46" r="15" fill="${c}"/><circle cx="26" cy="46" r="8" fill="rgba(0,0,0,.18)"/><circle cx="94" cy="46" r="8" fill="rgba(0,0,0,.18)"/>`,
  (c) => `<path d="M22 56 L26 14 L54 40Z" fill="${c}"/><path d="M98 56 L94 14 L66 40Z" fill="${c}"/>`,
  (c) => `<ellipse cx="42" cy="22" rx="11" ry="26" fill="${c}"/><ellipse cx="78" cy="22" rx="11" ry="26" fill="${c}"/>`,
  (c) => `<rect x="30" y="14" width="6" height="26" fill="#fff"/><circle cx="33" cy="12" r="8" fill="${c}"/><rect x="84" y="14" width="6" height="26" fill="#fff"/><circle cx="87" cy="12" r="8" fill="${c}"/>`
];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function avatar(p, note = '?', mood = 'idle') {
  const c = p.color || '#999';
  const k = p.slot % 5;
  const eyes = mood === 'happy' ? '<path d="M38 88 q8 -10 16 0M66 88 q8 -10 16 0" stroke="#1d1233" stroke-width="5" fill="none" stroke-linecap="round"/>'
    : mood === 'sad' ? '<circle cx="46" cy="88" r="6" fill="#1d1233"/><circle cx="74" cy="88" r="6" fill="#1d1233"/><path d="M38 78 l14 4M82 78 l-14 4" stroke="#1d1233" stroke-width="4" stroke-linecap="round"/>'
      : '<ellipse cx="46" cy="88" rx="7" ry="9" fill="#fff"/><ellipse cx="74" cy="88" rx="7" ry="9" fill="#fff"/><circle cx="47" cy="90" r="4.5" fill="#1d1233"/><circle cx="73" cy="90" r="4.5" fill="#1d1233"/>';
  const mouth = mood === 'happy' ? '<path d="M44 106 q16 20 32 0z" fill="#1d1233"/>' : mood === 'sad' ? '<path d="M46 116 q14 -12 28 0" stroke="#1d1233" stroke-width="5" fill="none" stroke-linecap="round"/>' : (k % 2 ? '<path d="M46 110 q14 10 28 0" stroke="#1d1233" stroke-width="5" fill="none" stroke-linecap="round"/>' : '<ellipse cx="60" cy="113" rx="8" ry="6" fill="#1d1233"/>');
  const len = [...String(note)].length;
  const fs = len <= 1 ? 30 : len <= 3 ? 20 : len <= 5 ? 14 : len <= 8 ? 10.5 : 8.5;
  return `<svg viewBox="0 0 120 140" aria-hidden="true">${EARS[k](c)}<circle cx="60" cy="86" r="46" fill="${c}"/><ellipse cx="60" cy="94" rx="40" ry="36" fill="rgba(255,255,255,.14)"/>${eyes}${mouth}`
    + `<g transform="rotate(-7 60 52)"><rect x="30" y="34" width="60" height="30" rx="4" fill="#ffe66b" stroke="rgba(0,0,0,.18)"/><text x="60" y="${54 + fs * 0.12}" text-anchor="middle" dominant-baseline="middle" font-family="Pretendard Variable, sans-serif" font-weight="900" font-size="${fs}" fill="#1d1233">${esc(note)}</text></g></svg>`;
}

// ---------- 로비 ----------
function renderLobby() {
  const wrap = $('slots');
  wrap.textContent = '';
  const rows = [...roster.values()].filter((p) => p.present).sort((a, b) => a.slot - b.slot);
  for (const p of rows) {
    const d = document.createElement('div');
    const ready = readyNow.has(p.slot);
    d.className = 'slot' + (ready ? ' ready' : '');
    const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = p.color; dot.textContent = p.slot;
    const nm = document.createElement('span'); nm.textContent = p.bot ? 'BOT' : p.name;
    const sm = document.createElement('small'); sm.textContent = t(p.bot ? 'BOT' : ready ? '준비 완료' : p.connected ? '연결됨' : '비어 있음');
    d.append(dot, nm, sm); wrap.append(d);
  }
  if (!rows.length) { const d = document.createElement('div'); d.className = 'slot empty'; d.textContent = t('비어 있음'); wrap.append(d); }
}

// ---------- 시작 ----------
function startGame() {
  audio();
  if (game.phase === 'playing') return;
  syncRoster();
  const present = [...roster.values()].filter((p) => p.present);
  if (!present.length) { toast('폰을 먼저 연결해 주세요. QR을 찍고 준비를 누르면 자리가 생겨요.'); return; }
  // 혼자면 연습 봇을 하나 붙입니다.
  if (present.length < 2) {
    for (let s = MAX_PLAYERS; s >= 1; s--) if (!roster.has(s)) { const R = mk(s); Object.assign(R, { name: `BOT${s}`, color: BOT_COLORS[s], present: true, connected: true, bot: true }); roster.set(s, R); break; }
  }
  settings.lock(true);
  const mode = settings.get('mode') === 'relay' ? 'relay' : 'classic';
  game.mode = mode;
  game.rng = SEED != null ? mulberry32(SEED) : Math.random;
  const cat = settings.get('cat');
  game.cats = cat && cat !== 'all' ? [cat] : [];
  game.qtime = Number(settings.get('qtime')) || 30;
  game.maxRounds = Number(settings.get('rounds')) || 5;
  game.rtime = Number(settings.get('rtime')) || 60;
  game.order = [...roster.values()].filter((p) => p.present).map((p) => p.slot).sort((a, b) => a - b);
  for (const p of participants()) Object.assign(p, { entry: null, solvedAt: null, wrong: 0, rank: 0, correct: 0, passes: 0 });
  game.phase = 'playing'; game.round = 1; game.solvedCount = 0; game.results = null; game.clock = 0; game.startedAt = performance.now();
  game.used = new Set(); game.question = null; game.votes = {}; game.verdict = null; game.guessInfo = null; game.banner = '';
  feed.clear();
  $('lobby').classList.add('hidden'); $('over').classList.add('hidden'); $('hud').classList.remove('hidden');
  if (mode === 'classic') {
    const deck = dealWords(game.order.length, game.cats, game.rng);
    participants().forEach((p, i) => { p.entry = deck[i]; game.used.add(deck[i].id); });
    for (const p of participants()) if (!p.bot) sendWord(p);
    startTurn(game.order[0]);
  } else {
    const sched = relaySchedule(game.order, 1);
    sched.teams.forEach((arr, ti) => arr.forEach((s) => { P(s).team = ti; }));
    game.relay = { teams: sched.teams, turns: sched.turns, idx: -1, scores: [0, 0], cur: null, n: 0 };
    nextRelayTurn();
  }
  pushState(true);
}

function sendWord(p, extra = {}) {
  if (p.bot) return;
  send('word', { word: p.entry ? p.entry.word : null, mode: game.mode, ...extra }, p.slot);
}
function resendWord(slot) {
  const p = P(slot);
  if (!p || game.phase !== 'playing' || !game.order.includes(slot)) return;
  p.connected = true;
  if (game.mode === 'classic') sendWord(p);
  else if (game.relay && game.relay.cur && game.relay.cur.slot === slot && game.stage === 'relay_play') sendWord(p, { n: game.relay.n });
}

// ---------- 일반 방식: 차례 ----------
function setStage(stage, secs) { game.stage = stage; game.t = secs || 0; game.tMax = secs || 1; }
function schedBots(kind) {
  game.botAt = {};
  const at = (lo, hi) => game.clock + lo + game.rng() * (hi - lo); // 시계(game.clock)는 이미 FAST 배로 흐름
  if (kind === 'ask') { const p = P(game.turn); if (p && p.bot) game.botAt[p.slot] = at(1.2, 3.5); }
  if (kind === 'vote') for (const v of voters()) if (v.bot) game.botAt[v.slot] = at(1, 7);
  if (kind === 'guess') { const p = P(game.turn); if (p && p.bot) game.botAt[p.slot] = at(1.5, 4.5); }
}
const voters = () => participants().filter((p) => p.slot !== game.turn && p.connected);

function startTurn(slot) {
  game.turn = slot; game.question = null; game.votes = {}; game.tally = tallyVotes({}); game.verdict = null; game.guessInfo = null; game.banner = '';
  setStage('ask', game.qtime);
  schedBots('ask');
  sfx.turn();
  sendHaptic(socket, slot, 'tick', 1);
  renderStage(); pushState(true);
}
function endTurn(why) {
  // why: 'solved' | 'wrong' | 'pass' | 'timeout' | 'skip'
  const solved = solvedSet();
  const nxt = nextActive(game.order, solved, game.turn);
  const capped = game.clock > PLAY_CAP_S;
  let round = game.round;
  if (nxt && nxt.wrapped) round++;
  const fin = isFinished({ order: game.order, solved, round, maxRounds: game.maxRounds, timeUp: capped && !!nxt && nxt.wrapped });
  if (!nxt || fin.over) { game.round = Math.min(round, game.maxRounds); return finish(fin.why || 'last'); }
  game.round = round;
  startTurn(nxt.slot);
}
function submitQuestion(text, via) {
  const p = P(game.turn);
  addFeed(p, text, via, true);
  game.question = { slot: game.turn, text: cleanChat(text) };
  game.votes = {}; game.tally = tallyVotes({});
  if (!voters().length) return startGuess();
  setStage('vote', VOTE_S); schedBots('vote');
  sfx.pop(); renderStage(); pushState(true);
}
function onVote(d) {
  if (game.phase !== 'playing' || game.stage !== 'vote' || !d) return;
  const v = P(d.slot);
  if (!v || d.slot === game.turn || !['yes', 'no', 'maybe'].includes(d.answer)) return;
  game.votes[d.slot] = d.answer; game.tally = tallyVotes(game.votes);
  sfx.vote(); renderStage(); pushState(true);
  checkAllVoted();
}
function checkAllVoted() { if (voters().every((v) => game.votes[v.slot])) reveal(); }
function reveal() {
  if (game.stage !== 'vote') return;
  game.tally = tallyVotes(game.votes);
  game.verdict = game.tally.total ? game.tally.verdict : 'maybe';
  setStage('reveal', REVEAL_S);
  sfx[game.verdict]();
  renderStage(); pushState(true);
}
function startGuess() {
  setStage('guess', GUESS_S); schedBots('guess');
  renderStage(); pushState(true);
}
function onGuessNow(d) { if (game.phase === 'playing' && game.mode === 'classic' && game.stage === 'ask' && d.slot === game.turn) startGuess(); }
function onPass(d) { if (game.phase === 'playing' && game.mode === 'classic' && game.stage === 'guess' && d.slot === game.turn) { game.banner = '패스'; endTurnSoon('pass'); } }
function submitGuess(text, via) {
  const p = P(game.turn);
  const right = matchGuess(p.entry, text);
  addFeed(p, text, via, true, right);
  if (right) {
    p.solvedAt = ++game.solvedCount;
    const rank = p.solvedAt;
    p.rank = rank;
    game.guessInfo = { slot: p.slot, text: cleanChat(text), right: true };
    sfx.correct();
    sendHaptic(socket, p.slot, 'perfect', 1);
    if (!p.bot) send('cue', { text: '정답!', kind: 'ok', word: p.entry.word, rank }, p.slot);
  } else {
    p.wrong++;
    game.guessInfo = { slot: p.slot, text: cleanChat(text), right: false };
    sfx.wrong();
    sendHaptic(socket, p.slot, 'miss', 1);
    if (!p.bot) send('cue', { text: '틀렸어요', kind: 'bad' }, p.slot);
  }
  endTurnSoon(right ? 'solved' : 'wrong');
}
function endTurnSoon(why) {
  setStage('between', why === 'solved' ? BETWEEN_S + 0.8 : BETWEEN_S);
  game.afterBetween = why;
  renderStage(); pushState(true);
}

// ---------- 빨리 맞히기 ----------
function nextRelayTurn() {
  const R = game.relay;
  R.idx++;
  const capped = game.clock > PLAY_CAP_S;
  if (R.idx >= R.turns.length || (capped && R.idx > 1)) return finish('relay');
  R.cur = R.turns[R.idx]; R.n = 0; R.turnCorrect = 0;
  game.turn = R.cur.slot; game.round = 1; game.maxRounds = 1;
  for (const p of participants()) { p.entry = null; if (!p.bot && p.slot !== game.turn) sendWord(p); }
  setStage('relay_intro', RELAY_INTRO_S);
  sfx.turn(); sendHaptic(socket, game.turn, 'tick', 1);
  renderStage(); pushState(true);
}
function dealRelayWord() {
  const R = game.relay;
  const holder = P(R.cur.slot);
  const [w] = dealWords(1, game.cats, game.rng, game.used);
  game.used.add(w.id);
  holder.entry = w; R.n++;
  sendWord(holder, { n: R.n });
  if (holder.bot) game.botAt = { [holder.slot]: game.clock + (2 + game.rng() * 4) };
}
function startRelayPlay() {
  setStage('relay_play', game.rtime);
  dealRelayWord();
  renderStage(); pushState(true);
}
function onFlip(d) {
  if (game.phase !== 'playing' || game.mode !== 'relay' || game.stage !== 'relay_play' || !game.relay || d.slot !== game.relay.cur.slot) return;
  relayResult(d.result === 'correct');
}
function relayResult(correct) {
  const R = game.relay;
  const holder = P(R.cur.slot);
  if (correct) { R.scores[R.cur.team]++; holder.correct++; R.turnCorrect++; sfx.correct(); sendHaptic(socket, holder.slot, 'success', 1); send('cue', { text: '정답!', kind: 'ok' }, holder.slot); }
  else { holder.passes++; sfx.no(); sendHaptic(socket, holder.slot, 'tick', 1); send('cue', { text: '패스', kind: 'bad' }, holder.slot); }
  game.guessInfo = { slot: holder.slot, text: holder.entry ? holder.entry.word : '', right: correct, relay: true };
  dealRelayWord();
  renderStage(); pushState(true);
}

// ---------- 채팅 ----------
function secretsFor(exceptSlot) { return participants().filter((p) => p.slot !== exceptSlot && p.solvedAt == null && p.entry).map((p) => p.entry); }
function addFeed(p, text, via, own, right) {
  const clean = cleanChat(text);
  if (!clean || !p) return;
  let shown = clean;
  if (game.phase === 'playing' && !right) {
    const secrets = game.mode === 'relay' && game.relay && game.relay.cur ? (P(game.relay.cur.slot).entry ? [P(game.relay.cur.slot).entry] : []) : secretsFor(p.slot);
    if (leaksSecret(clean, secrets)) shown = '🙊 (낱말이 들어 있어서 가렸어요)';
  }
  feed.add({ slot: p.slot, name: p.bot ? `BOT${p.slot}` : p.name, color: p.color, text: shown, via });
}
function onChat(d) {
  if (!d || game.phase !== 'playing') return;
  const p = P(d.slot);
  const text = cleanChat(d.text);
  if (!p || !text) return;
  if (game.mode === 'classic' && d.slot === game.turn) {
    if (game.stage === 'ask') return submitQuestion(text, d.via);
    if (game.stage === 'guess') return submitGuess(text, d.via);
  }
  addFeed(p, text, d.via);
}

// ---------- 끝 ----------
function finish(why) {
  game.phase = 'over'; game.stage = 'over';
  let rows;
  if (game.mode === 'classic') {
    rows = rankPlayers(participants().map((p) => ({ slot: p.slot, solvedAt: p.solvedAt, wrong: p.wrong })));
  } else {
    const sc = game.relay.scores;
    const sorted = participants().slice().sort((a, b) => b.correct - a.correct || a.slot - b.slot);
    let rank = 0, prev = null, i = 0;
    rows = sorted.map((p) => { i++; if (p.correct !== prev) { rank = i; prev = p.correct; } return { slot: p.slot, rank, correct: p.correct, solvedAt: null, wrong: 0 }; });
    game.relayWinner = sc[0] === sc[1] ? -1 : sc[0] > sc[1] ? 0 : 1;
  }
  const of = rows.length;
  game.results = rows.map((r) => {
    const p = P(r.slot);
    p.rank = r.rank;
    return { slot: r.slot, name: p.bot ? `BOT${p.slot}` : p.name, color: p.color, rank: r.rank, word: p.entry ? p.entry.word : '', wrong: r.wrong || 0, correct: r.correct ?? p.correct, solved: p.solvedAt != null, team: p.team, bot: p.bot };
  });
  game.why = why;
  settings.lock(false);
  for (const r of game.results) {
    const p = P(r.slot);
    if (p.bot) continue;
    const mine = game.mode === 'relay' ? `${r.correct}개 맞힘` : r.solved ? `${r.rank}위` : '못 맞혔어요';
    send('result', { text: mine, rank: r.rank, of, word: r.word, mode: game.mode, why }, r.slot);
    sendHaptic(socket, r.slot, r.rank === 1 ? 'perfect' : 'good', 1);
  }
  sfx.fanfare();
  showOver();
  pushState(true);
}
function showOver() {
  $('hud').classList.add('hidden'); $('over').classList.remove('hidden');
  const pod = $('podium'); pod.textContent = '';
  const relay = game.mode === 'relay';
  $('overSub').textContent = relay
    ? (game.relayWinner === -1 ? t('무승부') : t('{team} 승리', { team: t(game.relayWinner === 0 ? 'A팀' : 'B팀') })) + `  ${game.relay.scores[0]} : ${game.relay.scores[1]}`
    : t(game.why === 'last' ? '한 명 빼고 모두 맞혔어요' : game.why === 'rounds' ? '라운드가 끝났어요' : game.why === 'time' ? '시간이 다 됐어요' : '모두 맞혔어요');
  for (const r of game.results) {
    const p = P(r.slot);
    const d = document.createElement('div');
    d.className = 'pr' + (r.rank === 1 ? ' first' : '');
    d.innerHTML = `<span class="rkn">${r.rank}</span>${avatar(p, r.word || '?', r.solved || relay ? 'happy' : 'sad')}<div><div class="pn"></div><div class="pw"></div><div class="pd"></div></div>`;
    d.querySelector('.pn').textContent = r.name;
    d.querySelector('.pw').textContent = relay ? t('{n}개', { n: r.correct }) : r.word;
    d.querySelector('.pd').textContent = relay ? t(r.team === 0 ? 'A팀' : 'B팀') : (r.solved ? t('맞힘') : t('못 맞힘')) + (r.wrong ? ` · ${t('오답 {n}', { n: r.wrong })}` : '');
    pod.append(d);
  }
}
function backToLobby(why) {
  game.phase = 'lobby'; game.stage = 'lobby'; game.results = null; settings.lock(false);
  $('hud').classList.add('hidden'); $('over').classList.add('hidden'); $('lobby').classList.remove('hidden');
  syncRoster(); renderLobby(); pushState(true);
  if (why) toast(why);
}

// ---------- 큰 화면 그리기 ----------
function renderStage() {
  if (game.phase !== 'playing') return;
  const relay = game.mode === 'relay';
  const cur = P(game.turn);
  $('roundPill').textContent = relay ? t('{a}번째 / {b}', { a: game.relay.idx + 1, b: game.relay.turns.length }) : t('라운드 {a}/{b}', { a: Math.min(game.round, game.maxRounds), b: game.maxRounds });
  $('modePill').textContent = t(relay ? '빨리 맞히기' : '마르코폴로 게임');
  // 차례 카드
  const mood = game.stage === 'between' && game.guessInfo ? (game.guessInfo.right ? 'happy' : 'sad') : 'idle';
  const note = relay ? '?' : '?';
  $('turnAv').innerHTML = cur ? avatar(cur, note, mood) : '';
  $('turnName').textContent = cur ? (cur.bot ? `BOT${cur.slot}` : cur.name) : '';
  const subs = { ask: '질문하는 중', vote: '투표 중', reveal: '투표 결과', guess: '맞히는 중', between: game.guessInfo ? (game.guessInfo.right ? '정답!' : '틀렸어요') : '다음 차례', relay_intro: '이마에 폰을 대세요', relay_play: '지금 맞히는 중', relay_between: '시간 끝!' };
  $('turnSub').textContent = t(game.stage === 'between' && !game.guessInfo ? '패스' : subs[game.stage] || '');
  // 질문 말풍선
  const q = game.question;
  $('qbox').classList.toggle('hidden', relay || !q);
  $('qtext').textContent = q ? q.text : '';
  $('tally').classList.toggle('hidden', relay || !q);
  $('barYes').style.width = `${tallyPct('yes')}%`; $('barNo').style.width = `${tallyPct('no')}%`; $('barMaybe').style.width = `${tallyPct('maybe')}%`;
  $('cntYes').textContent = game.tally.yes; $('cntNo').textContent = game.tally.no; $('cntMaybe').textContent = game.tally.maybe;
  // 판정·결과 큰 글자
  const vd = $('verdict');
  let vt = '', vc = '';
  if (!relay && game.stage === 'reveal' && game.verdict) { vt = t({ yes: '예', no: '아니오', maybe: '애매' }[game.verdict]); vc = game.verdict; }
  else if (!relay && game.stage === 'between' && game.guessInfo) { vt = game.guessInfo.right ? t('정답!') : t('틀렸어요'); vc = game.guessInfo.right ? 'ok' : 'bad'; }
  vd.className = 'verdict' + (vt ? ` ${vc}` : ' hidden'); vd.textContent = vt;
  // 빨리 맞히기 팀 점수
  const rl = $('relay');
  rl.classList.toggle('hidden', !relay);
  if (relay) {
    const R = game.relay;
    rl.innerHTML = [0, 1].map((ti) => `<div class="tm${R.cur && R.cur.team === ti ? ' cur' : ''}"><b>${t(ti ? 'B팀' : 'A팀')}</b><div class="sc">${R.scores[ti]}</div><small>${R.teams[ti].map((s) => esc(P(s) ? (P(s).bot ? 'BOT' + s : P(s).name) : s)).join(' · ')}</small></div>`).join('');
  }
  renderGrid();
}
const tallyPct = (k) => (game.tally.total ? Math.round((game.tally[k] / Math.max(1, voters().length)) * 100) : 0);
function renderGrid() {
  const g = $('grid');
  g.textContent = '';
  g.classList.toggle('many', participants().length > 5);
  const relay = game.mode === 'relay';
  for (const p of participants()) {
    const d = document.createElement('div');
    const out = p.solvedAt != null;
    d.className = 'pc' + (p.slot === game.turn ? ' cur' : '') + (out ? ' out' : '') + (!p.connected ? ' off' : '');
    const note = out ? p.entry.word : '?';
    d.innerHTML = avatar(p, note, out ? 'happy' : 'idle') + `<div><span class="nm"></span></div><div class="st"></div>`;
    const nm = d.querySelector('.nm'); nm.textContent = p.bot ? `BOT${p.slot}` : p.name; nm.style.background = p.color;
    d.querySelector('.st').textContent = relay ? `${t(p.team ? 'B팀' : 'A팀')} · ${p.correct}` : out ? t('{n}위로 통과', { n: p.rank }) : p.wrong ? t('오답 {n}', { n: p.wrong }) : '';
    if (out) { const rk = document.createElement('span'); rk.className = 'rk'; rk.textContent = p.rank; d.append(rk); }
    if (game.stage === 'vote' && game.votes[p.slot]) { const v = document.createElement('span'); v.className = 'voted'; v.textContent = '✓'; d.append(v); }
    g.append(d);
  }
}
function renderTimer() {
  if (game.phase !== 'playing') return;
  const secs = Math.max(0, Math.ceil(game.t));
  const tm = $('timer');
  if (tm.textContent !== String(secs)) { tm.textContent = secs; if (secs <= 5 && secs > 0 && (game.stage === 'ask' || game.stage === 'guess' || game.stage === 'relay_play')) sfx.tick(); }
  const ring = $('ring');
  ring.style.setProperty('--p', clamp(game.t / game.tMax, 0, 1));
  ring.style.setProperty('--rc', game.t < 6 ? '#ff6b6b' : '#ffe66b');
}

// ---------- 상태를 폰으로 ----------
function publicPlayers() {
  const o = {};
  for (const p of participants()) o[p.slot] = { name: p.bot ? `BOT${p.slot}` : p.name, color: p.color, bot: p.bot, solved: p.solvedAt != null, rank: p.rank || 0, wrong: p.wrong, team: p.team, correct: p.correct, connected: p.connected };
  return o;
}
function buildState() {
  const over = game.phase === 'over';
  const s = {
    phase: game.phase, mode: game.mode, stage: game.stage, round: game.round, maxRounds: game.maxRounds, turn: game.turn, order: game.order,
    tLeft: Math.max(0, Math.round(game.t * 10) / 10), tMax: game.tMax, players: publicPlayers(),
    question: game.question ? game.question.text : '', tally: game.tally, voted: Object.keys(game.votes).map(Number), verdict: game.verdict,
    guess: game.guessInfo ? { slot: game.guessInfo.slot, right: game.guessInfo.right } : null,
    code: roomCode, settings: settings.forState()
  };
  if (game.mode === 'relay' && game.relay) s.relay = { scores: game.relay.scores, teams: game.relay.teams, cur: game.relay.cur, n: game.relay.n };
  // 낱말은 판이 끝난 뒤에만 공개합니다.
  if (over) s.results = game.results;
  return s;
}
let lastPush = 0, pushTimer = 0;
function pushState(force) {
  const now = performance.now();
  clearTimeout(pushTimer);
  if (!force && now - lastPush < 250) { pushTimer = setTimeout(() => pushState(true), 260); return; }
  lastPush = now;
  send('game_state', buildState());
}

// ---------- 시계 ----------
function skipOrTimeout(why) { endTurn(why); }
let last = performance.now();
let secTick = 0;
function tick(now) {
  const dt = Math.min(0.05, (now - last) / 1000) * FAST;
  last = now;
  if (game.phase === 'playing') {
    game.clock += dt; game.t -= dt;
    const cur = P(game.turn);
    if (game.mode === 'classic') {
      switch (game.stage) {
        case 'ask':
          if (cur && cur.bot && game.botAt[cur.slot] != null && game.clock >= game.botAt[cur.slot]) { delete game.botAt[cur.slot]; submitQuestion(botQuestion(game.rng), 'text'); }
          else if (cur && !cur.bot && !cur.connected && game.t < game.qtime - 3) { game.banner = '연결이 끊겨서 건너뛰어요'; endTurn('skip'); }
          else if (game.t <= 0) endTurn('timeout');
          break;
        case 'vote':
          for (const v of voters()) if (v.bot && !game.votes[v.slot] && game.botAt[v.slot] != null && game.clock >= game.botAt[v.slot]) onVote({ slot: v.slot, answer: botVote(game.rng) });
          if (game.stage === 'vote' && game.t <= 0) reveal();
          break;
        case 'reveal': if (game.t <= 0) startGuess(); break;
        case 'guess':
          if (cur && cur.bot && game.botAt[cur.slot] != null && game.clock >= game.botAt[cur.slot]) { delete game.botAt[cur.slot]; submitGuess(botGuess(cur.entry, game.rng, game.round), 'text'); }
          else if (cur && !cur.bot && !cur.connected) endTurn('skip');
          else if (game.t <= 0) endTurn('timeout');
          break;
        case 'between': if (game.t <= 0) endTurn(game.afterBetween); break;
      }
    } else if (game.relay) {
      const holder = cur;
      switch (game.stage) {
        case 'relay_intro': if (game.t <= 0) startRelayPlay(); break;
        case 'relay_play':
          if (holder && holder.bot && game.botAt[holder.slot] != null && game.clock >= game.botAt[holder.slot]) { relayResult(game.rng() < 0.7); }
          if (game.stage === 'relay_play' && game.t <= 0) { holder.entry = null; sendWord(holder); setStage('relay_between', RELAY_BETWEEN_S); renderStage(); pushState(true); }
          break;
        case 'relay_between': if (game.t <= 0) nextRelayTurn(); break;
      }
    }
    renderTimer();
    secTick += dt;
    if (secTick >= FAST) { secTick = 0; pushState(true); }
  }
  requestAnimationFrame(tick);
}

// ---------- 키보드·시작 ----------
addEventListener('keydown', (e) => { if (e.code === 'Enter' && game.phase !== 'playing') startGame(); });
syncRoster(); renderLobby(); requestAnimationFrame(tick);
if (AUTOSTART && BOTS > 0) setTimeout(() => { if (!serverPlayers.length) startGame(); }, 1500);
window.__forehead = {
  game, roster, settings, startGame, backToLobby, socket, WORDS,
  words: () => participants().map((p) => [p.slot, p.entry && p.entry.word]),
  forceFinish: () => finish('rounds')
};
