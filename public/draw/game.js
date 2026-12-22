import { createPractice } from './practice.mjs';
import { practiceView, thumbnail } from './practice-view.js';
import { SKETCHES } from './sketches.mjs';
import { speaker, whenSoundReady } from '/common/sound-output.js';
// 그려서 맞혀요 큰 화면. 한 명이 폰으로 제시어를 그리고, 나머지가 채팅(글·말)으로 맞힙니다. 2~10명.
//
// 흐름(phase 는 lobby / playing / over 만 씁니다. 한 판 안의 단계는 game_state.stage):
//   pick   그리는 사람이 폰에서 제시어 3개 중 하나를 고름(12초, 시간이 지나면 자동)
//   draw   그림 그리기(설정: 60/80/100초). 모두 맞히면 2초 뒤 끝
//   reveal 정답과 점수, 완성된 그림(6초) → 다음 사람
// 폰 → 화면: stroke / undo / clear(획, public/draw/strokes.mjs), pick {i}, chat {text, via}, calibrate, start_game
// 화면 → 폰: game_state(비밀 없음), word(그리는 사람에게만: 후보 또는 고른 제시어), cue(개인 안내 "아까워요!" 등), result(최종)
// 정답은 채팅 피드에 낱말 대신 "3P 정답!" 으로만 나옵니다. 한 글자 차이는 그 사람 폰에만 "아까워요!".
// 시험: ?room=ABCD(방 코드 지정) ?bots=N&autostart=1 (봇이 간단한 도형을 그리고 아무 낱말이나 찍음), &fast=4, &seed=7, &draw=20(그리는 시간 초), &rounds=1, window.__draw
import { createSettings, fields, PLAYER_COLORS } from '/common/settings.js';
import { sendHaptic } from '/common/haptics.js';
import { t, mountSwitcher, lang } from '/common/i18n.js';
import { mountChatFeed, cleanChat } from '/common/chat.js';
import { clamp, mulberry32, judgeGuess, hintCells, hintStage, guessScore, drawerScore, rankScores, pickChoices, everyoneGuessed, planGame, drawOrder, pickDrawer, turnSec, GAME_CAP_SEC, MAX_TURNS } from './logic.mjs';
import { newDrawing, applyStroke, applyUndo, applyClear, paintStrokes, botDrawing, PAPER } from './strokes.mjs';
import { WORDS, CATEGORIES, wordsOf } from './words.mjs';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const MAX_PLAYERS = 20; // server.js GAMES.draw.max 와 같아야 합니다
const BOTS = clamp(parseInt(params.get('bots'), 10) || 0, 0, MAX_PLAYERS);
const AUTOSTART = params.has('autostart');
const FAST = clamp(num(params.get('fast'), 1), 1, 12);
const LANG = lang() === 'en' ? 'en' : 'ko'; // 제시어와 정답 판정 언어(화면 언어를 따라갑니다)
const PICK_SEC = 12; // 제시어 고르는 시간
const REVEAL_SEC = 6; // 정답 공개
const ALL_DONE_GRACE = 2; // 모두 맞힌 뒤 기다리는 시간(마지막 점수 연출)
const ABSENT_SEC = 10; // 그리는 사람 폰이 이만큼 끊겨 있으면 그 차례를 끝냅니다
const LONELY_SEC = 20; // 사람이 2명 아래로 이만큼 있으면 판을 마칩니다

if (lang() === 'en') { document.documentElement.classList.add('notranslate'); document.body.classList.add('notranslate'); } // 사전이 있는 영어는 번역 위젯이 옮기지 않게(채팅 글을 다시 번역하려 듭니다)
mountSwitcher($('langBox'), { reload: true, compact: true });
const SLOT_COLOR = (s) => PLAYER_COLORS[s] || `hsl(${Math.round((s * 137.508) % 360)} 100% 60%)`; // 15번부터는 서버 PLAYER_SLOTS 와 같은 식
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ================================================================
// 소리(간단한 합성음. 첫 입력 뒤에 켜집니다)
// ================================================================
let actx = null, output = null;
function chipUpdate() { $('soundChip').classList.toggle('hidden', !actx || actx.state === 'running'); }
function initAudio() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC || actx) return;
  try { actx = new AC(); } catch { return; }
  output = speaker(actx);
  actx.addEventListener('statechange', chipUpdate);
  chipUpdate();
}
// 준비 카운트다운 중 Enter는 공통 코드에서 먼저 처리하므로 대기실에서 출력에 연결합니다.
initAudio();
function audio() {
  initAudio();
  if (actx && actx.state === 'suspended') actx.resume().catch(() => {});
  return actx;
}
for (const ev of ['pointerdown', 'keydown', 'touchstart', 'click']) addEventListener(ev, audio, { passive: true });
function tone(freq, dur, { type = 'sine', gain = 0.12, at = 0, slide = 0 } = {}) {
  if (!actx || actx.state !== 'running') return;
  const o = actx.createOscillator(); const g = actx.createGain();
  const t0 = actx.currentTime + at;
  o.type = type; o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(output); o.start(t0); o.stop(t0 + dur + 0.05);
}
const sfx = {
  join() { tone(660, 0.12, { type: 'triangle' }); tone(880, 0.14, { type: 'triangle', at: 0.09 }); },
  correct() { tone(784, 0.14, { type: 'triangle', gain: 0.16 }); tone(1175, 0.28, { type: 'triangle', gain: 0.16, at: 0.1 }); },
  tick() { tone(1400, 0.05, { type: 'square', gain: 0.05 }); },
  start() {
    whenSoundReady(actx, () => {
      tone(440, 0.12, { type: 'triangle' });
      tone(660, 0.2, { type: 'triangle', at: 0.1 });
    });
  },
  end() { tone(523, 0.16, { type: 'triangle' }); tone(392, 0.3, { type: 'triangle', at: 0.14 }); },
  fanfare() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.26, { type: 'triangle', gain: 0.14, at: i * 0.12 })); }
};

// ================================================================
// 연결
// ================================================================
const socket = io({ transports: ['websocket', 'polling'], tryAllTransports: true });
let serverPlayers = [];
let hadRoom = false;
let roomCode = '';
function send(event, data, slot) {
  if (!socket.connected) return;
  socket.emit('d2c', slot != null ? { event, slot, data } : { event, data });
}
setInterval(() => { if (socket.connected) socket.timeout(2000).emit('ping_rtt', performance.now(), () => {}); }, 4000);

socket.on('connect', () => {
  let saved = null;
  try { saved = sessionStorage.getItem('pcg-draw-room'); } catch (e) { /* 저장소 막힘 */ }
  if (/^[A-Z0-9]{4}$/.test((params.get('room') || '').toUpperCase())) saved = params.get('room').toUpperCase(); // 시험: 방 코드를 정해서 가짜 폰을 붙일 때
  socket.emit('join', { role: 'display', game: 'draw', room: saved });
});
socket.on('room', async (r) => {
  try { sessionStorage.setItem('pcg-draw-room', r.code); } catch (e) { /* 저장소 막힘 */ }
  serverPlayers = r.players || [];
  roomCode = r.code;
  syncRoster();
  if (r.fresh && hadRoom && game.phase !== 'lobby') backToLobby(t('서버가 다시 시작돼서 대기실로 돌아왔어요'));
  hadRoom = true;
  $('code').textContent = r.code; $('codeMini').textContent = r.code;
  try {
    const res = await fetch(`/api/qr?room=${r.code}`).then((x) => x.json());
    $('qr').src = res.qr; $('qrMini').src = res.qr;
    $('url').textContent = res.url.replace(/^https?:\/\//, '');
  } catch (e) { /* QR 없이도 코드는 보입니다 */ }
  renderLobby(); pushState(true);
});
socket.on('players', (p) => {
  const before = new Set(serverPlayers.filter((x) => x.connected).map((x) => x.slot));
  const had = new Set(serverPlayers.map((x) => x.slot));
  serverPlayers = p.players || [];
  for (const pl of serverPlayers) if (pl.connected && !before.has(pl.slot)) sfx.join();
  syncRoster(); renderLobby();
  if (game.phase === 'playing') {
    for (const pl of serverPlayers) if (!had.has(pl.slot)) {
      if (!practice && game.scores[pl.slot] == null) game.scores[pl.slot] = 0; // 바로 맞히기 시작, 다음 차례부터 그림
      setTimeout(() => toast(t('{name} 합류', { name: nameOf(pl.slot) })), 700); // 이름이 온 뒤에
    }
    if (turn) renderTurn();
  }
  pushState(true);
});
socket.on('display_replaced', () => $('replaced').classList.remove('hidden'));
socket.on('start_game', () => startGame());
let readyNow = new Set();
socket.on('ready_state', (st) => { readyNow = new Set(st && Array.isArray(st.ready) ? st.ready : []); renderLobby(); });
socket.on('calibrate', (d) => {
  const s = Number(d && d.slot);
  if (!s) return;
  calibrated.add(s); renderLobby();
  // 다시 붙은 폰(새로고침 포함)에게 지금 그 사람이 알아야 할 비밀(제시어 후보·고른 낱말)을 다시 줍니다
  if (turn && turn.drawer === s) sendWord();
  if (practice && s===practice.slot && practice.drawing && practice.snapshot(now()).step==='draw') {
    send('word',{practiceRestore:practice.drawing,session},s);
  }
  pushState(true);
});
socket.on('pick', (d) => {
  if (practice) practiceAction(d.slot,'pick',d);
  else if (!d?.session) onPick(d);
});
socket.on('chat', (d) => onChat(d));
for (const event of ['stroke','undo','clear']) {
  socket.on(event, d => {
    if (practice) return practiceAction(d.slot,event,d);
    if (d?.session) return;
    if (event==='stroke') onStroke(d);
    else if (okDrawer(d) && (event==='undo'?applyUndo:applyClear)(turn.drawing,d)) dirty=true;
  });
}

// ---------- 설정 ----------
const settings = createSettings({
  game: 'draw',
  keys: true,
  fields: [
    fields.choice('time', '그리는 시간', [{ value: '60', label: '60초' }, { value: '80', label: '80초' }, { value: '100', label: '100초' }], { default: '80', hotkey: 't' }),
    fields.choice('rounds', '바퀴 수', [{ value: '1', label: '1바퀴', hint: '한 사람이 한 번씩 그려요' }, { value: '2', label: '2바퀴' }, { value: '3', label: '3바퀴' }], { default: '1', hotkey: 'r' }),
    fields.choice('cat', '제시어 범주', [{ value: 'all', label: '모두' }, ...CATEGORIES.map((c) => ({ value: c.id, label: c.label }))], { default: 'all', hotkey: 'c' })
  ],
  onChange: () => { renderLobby(); pushState(true); }
});
settings.attach(socket);
settings.mount($('setBox'));
settings.mount($('setBoxOver'), { compact: true });
const drawSecNow = () => num(params.get('draw'), 0) || Number(settings.get('time')) || 80;
const roundsNow = () => num(params.get('rounds'), 0) || Number(settings.get('rounds')) || 1;

// ================================================================
// 자리
// ================================================================
const game = { phase: 'lobby', stage: null, turnNo: 0, scores: {}, drawn: {}, last: 0, history: [], used: new Set(), rng: Math.random, rounds: 1, drawSec: 80, pool: WORDS, results: null, clock: 0, lonely: 0 };
let turn = null;
const roster = new Map();
const calibrated = new Set();
function ensureP(slot) {
  let P = roster.get(slot);
  if (!P) { P = { slot, name: `${slot}P`, color: SLOT_COLOR(slot), present: false, connected: false, bot: false }; roster.set(slot, P); }
  return P;
}
function syncRoster() {
  const seen = new Set();
  for (const sp of serverPlayers) {
    if (sp.slot > MAX_PLAYERS) continue;
    const P = ensureP(sp.slot);
    P.present = true; P.bot = false; P.connected = Boolean(sp.connected);
    P.name = sp.name || P.name; P.color = sp.color || P.color;
    seen.add(sp.slot);
  }
  let need = BOTS;
  for (let s = MAX_PLAYERS; s >= 1 && need > 0; s--) { // 봇은 뒤 번호부터(폰이 앞 번호를 받으니 겹치지 않게)
    if (seen.has(s)) continue;
    const P = ensureP(s);
    P.present = true; P.bot = true; P.connected = true;
    seen.add(s); need -= 1;
  }
  for (const P of roster.values()) if (!seen.has(P.slot)) { P.present = false; P.connected = false; P.bot = false; calibrated.delete(P.slot); }
}
const lobbyList = () => [...roster.values()].filter((p) => p.present).sort((a, b) => a.slot - b.slot);
const activeList = () => lobbyList().filter((p) => p.connected);
const nameOf = (s) => (roster.get(s) ? roster.get(s).name : `${s}P`);

// ================================================================
// 화면 도구
// ================================================================
let toastT = null;
function toast(msg) {
  const el = $('toast'); el.textContent = msg; el.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 2600);
}
let bannerT = null;
function banner(big, small, ms = 1400) {
  const el = $('banner');
  el.querySelector('b').textContent = big; el.querySelector('span').textContent = small || '';
  el.classList.add('on'); clearTimeout(bannerT); bannerT = setTimeout(() => el.classList.remove('on'), ms);
}
const cue = (slot, text, kind, vars) => { const P = roster.get(slot); if (P && !P.bot) send('cue', { text, vars, kind: kind || 'info' }, slot); };
const feedLog = []; // 시험용: 피드에 올린 모든 줄(정답 낱말이 새지 않았는지 확인)
const feed = mountChatFeed($('feed'), { max: 9, fadeMs: 40000 });
function feedAdd(slot, text, via, cls) {
  feedLog.push(`${slot}:${cls || ''}:${text}`); if (feedLog.length > 400) feedLog.shift();
  const P = roster.get(slot) || { name: `${slot}P`, color: SLOT_COLOR(slot) };
  const row = feed.add({ slot, name: P.name, color: P.color, text, via });
  if (row && cls) row.classList.add(cls);
  return row;
}

function renderLobby() {
  $('soloStart').hidden = activeList().length > 0;
  const box = $('slots');
  const list = [];
  for (let s = 1; s <= MAX_PLAYERS; s++) {
    const P = roster.get(s);
    const on = P && P.present;
    const label = !on ? t('비어 있음') : P.bot ? 'BOT' : readyNow.has(s) ? t('준비 완료') : calibrated.has(s) ? t('자리 잡음') : P.connected ? t('연결됨') : t('끊김');
    list.push(`<div class="slot${on ? ' on' : ''}${on && P.bot ? ' bot' : ''}" style="--c:${SLOT_COLOR(s)}"><b>${esc(on ? P.name : `${s}P`)}</b><small>${esc(label)}</small></div>`);
  }
  box.innerHTML = list.join('');
}

// ================================================================
// 그림판
// ================================================================
const paper = $('paper');
const pctx = paper.getContext('2d');
let paperSize = 0;
let dirty = true;
function layoutPaper() {
  const st = document.querySelector('.stage');
  const r = st.getBoundingClientRect();
  const size = Math.max(200, Math.floor(Math.min(r.width, r.height - 8)));
  if (size === paperSize) return;
  paperSize = size;
  const box = $('paperBox');
  box.style.width = `${size}px`; box.style.height = `${size}px`;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  paper.width = Math.round(size * dpr); paper.height = Math.round(size * dpr);
  dirty = true;
}
addEventListener('resize', () => { layoutPaper(); });
function repaint() {
  if (!dirty) return;
  dirty = false;
  paintStrokes(pctx, turn ? turn.drawing.strokes : [], paper.width, PAPER);
}
const okDrawer = (d) => game.phase === 'playing' && turn && turn.stage === 'draw' && Number(d && d.slot) === turn.drawer;
function onStroke(d) { if (okDrawer(d) && applyStroke(turn.drawing, d)) { dirty = true; turn.lastStroke = game.clock; } }

// ================================================================
// 판 흐름
// ================================================================
// The first phone can play both practice modes using the same room as a
// normal match. With no phone connected, the display is the whole game.
let practice = null, session = 0, disconnectedAt = null, mirrorDirty = false;
const now = () => performance.now() * FAST;
const soloView = practiceView($('practice'), {display:true,submit:(event,d)=>{
  if (event==='pick' && d.cmd==='exit') return backToLobby();
  practiceAction(0,event,d);
}});
function practiceSnapshot() {
  return {...practice.snapshot(now()),session};
}
function practiceAction(slot,event,d) {
  if(!practice || d.session!==session) return;
  const changed=practice.action(slot,event,d,now());
  if(changed==='exit') return backToLobby();
  if(changed==='paint') { mirrorDirty=true; return; }
  if(changed) showPractice();
}
function showPractice() {
  const current=practiceSnapshot();
  soloView.show(current,0);
  if(current.step==='review') {
    const good=current.mode==='draw' || current.item.correct;
    if(good) sfx.correct(); else sfx.end();
    if(practice.slot) sendHaptic(socket,practice.slot,good?'success':'warn',.7);
  } else if(current.step==='album') sfx.fanfare();
  else if(current.duration) sfx.start();
  pushState(true);
}
function startPractice(slot) {
  audio();
  game.phase='playing'; game.stage='practice'; turn=null;
  settings.lock(true);
  disconnectedAt=null; mirrorDirty=false;
  session++;
  practice=createPractice({slot,cat:settings.get('cat'),seconds:drawSecNow(),lang:LANG,sketches:SKETCHES,image:thumbnail});
  $('lobby').classList.add('hidden'); $('over').classList.add('hidden'); $('hud').classList.add('hidden');
  showPractice();
}
$('soloStart').addEventListener('click',()=>{
  if (game.phase!=='playing' && activeList().length===0) startGame();
});
function startGame() {
  if (game.phase === 'playing') return;
  const act = activeList();
  if(act.length<2) return startPractice(act[0]?.slot||0);
  audio();
  settings.lock(true);
  game.phase = 'playing'; game.stage = null; game.turnNo = 0; game.scores = {}; game.drawn = {}; game.last = 0; game.history = []; game.used = new Set();
  game.results = null; game.lonely = 0; turn = null;
  const seed = params.get('seed') ? Number(params.get('seed')) >>> 0 : (Date.now() >>> 0);
  game.rng = mulberry32(seed);
  const plan = planGame(act.length, roundsNow(), drawSecNow());
  game.rounds = num(params.get('rounds'), 0) || plan.rounds; game.drawSec = num(params.get('draw'), 0) || plan.sec; game.pickSec = plan.pick;
  if (act.length > MAX_TURNS) toast(t('이번 판은 {n}명이 그려요. 나머지는 다음 판에 먼저', { n: MAX_TURNS }));
  else if (plan.rounds !== roundsNow() || plan.sec !== drawSecNow()) toast(t('인원이 많아 {r}바퀴, {n}초씩 그려요', { r: game.rounds, n: game.drawSec }));
  game.planSec = plan.sec;
  game.order = drawOrder(act.map((p) => p.slot), waiting, game.rng, act.length > MAX_TURNS);
  game.startClock = game.clock;
  game.pool = wordsOf(settings.get('cat')).filter((w) => LANG === 'ko' || w.en);
  for (const P of act) game.scores[P.slot] = 0;
  feed.clear();
  $('lobby').classList.add('hidden'); $('over').classList.add('hidden'); $('hud').classList.remove('hidden');
  layoutPaper();
  sfx.start();
  startTurn();
}
function backToLobby(why) {
  if(practice) {
    practice=null;
    soloView.close();
    if(params.has('practice')) {
      const url=new URL(location.href);
      url.searchParams.delete('practice');
      history.replaceState(history.state,'',url);
    }
  }
  if (game.phase === 'playing' && turn) rememberWaiting();
  game.phase = 'lobby'; game.stage = null; turn = null; dirty = true;
  settings.lock(false);
  $('hud').classList.add('hidden'); $('over').classList.add('hidden'); $('lobby').classList.remove('hidden');
  renderLobby(); pushState(true);
  if (why) toast(why);
}

function startTurn() {
  const act = activeList().map((p) => p.slot);
  for (const s of act) if (game.scores[s] == null) game.scores[s] = 0;
  const drawer = pickDrawer(act, game.drawn, game.order, game.rounds);
  if (drawer == null || act.length < 2) { finish(); return; }
  if (!num(params.get('draw'), 0) && !num(params.get('rounds'), 0)) { // 10분 상한: 남은 시간을 남은 차례로 나눔(판 중에 사람이 늘면 짧아짐)
    const left = Math.min(MAX_TURNS - game.turnNo, act.reduce((a, s) => a + Math.max(0, game.rounds - (game.drawn[s] || 0)), 0));
    const budget = GAME_CAP_SEC - (game.clock - game.startClock);
    const sec = left > 0 ? turnSec(budget, left, game.planSec) : 0;
    if (sec < 15) { finish(); return; }
    game.drawSec = sec; game.pickSec = left > 7 ? 8 : 12;
  }
  game.turnNo += 1; game.last = drawer; game.drawn[drawer] = (game.drawn[drawer] || 0) + 1;
  const choices = pickChoices(game.pool, game.used, 3, game.rng);
  turn = { n: game.turnNo, drawer, choices, word: null, stage: 'pick', t0: game.clock, dur: game.pickSec || PICK_SEC, guessed: new Map(), drawing: newDrawing(game.turnNo), drawerGain: 0,
    endAt: 0, lastHint: '', absent: 0, bot: null, botGuess: new Map(), lastStroke: game.clock, gains: [] };
  game.stage = 'pick';
  dirty = true;
  const D = roster.get(drawer);
  if (D && D.bot) turn.botPickAt = game.clock + 1.2;
  sendWord();
  feedAdd(drawer, t('차례예요'), null, 'sys');
  renderTurn(); pushState(true);
}
function sendWord() {
  if (!turn) return;
  const P = roster.get(turn.drawer);
  if (!P || P.bot) return;
  if (turn.stage === 'pick') send('word', { r: turn.n, choices: turn.choices.map((w) => w[LANG] || w.ko), left: Math.max(0, turn.dur - (game.clock - turn.t0)) * 1000 }, turn.drawer);
  else if (turn.word) send('word', { r: turn.n, word: turn.word[LANG] || turn.word.ko, picked: true }, turn.drawer);
}
function onPick(d) {
  const s = Number(d && d.slot);
  if (!turn || turn.stage !== 'pick' || s !== turn.drawer) return;
  const i = clamp(Number(d.i) | 0, 0, turn.choices.length - 1);
  beginDraw(turn.choices[i]);
}
function beginDraw(w) {
  turn.word = w; game.used.add(w.ko);
  turn.stage = 'draw'; game.stage = 'draw'; turn.t0 = game.clock; turn.dur = game.drawSec; turn.lastStroke = game.clock;
  turn.lastHint = '';
  const D = roster.get(turn.drawer);
  if (D && D.bot) turn.bot = { strokes: botDrawing(game.rng), si: 0, pts: 0, acc: 0 };
  sendWord();
  const guessers = guesserSlots();
  for (const s of guessers) turn.botGuess.set(s, game.clock + 2 + game.rng() * 5);
  sfx.start();
  banner(t('{name} 님이 그려요', { name: nameOf(turn.drawer) }), t('말하거나 써서 맞혀요'), 1100);
  renderTurn(); pushState(true);
}
const guesserSlots = () => activeList().map((p) => p.slot).filter((s) => turn && s !== turn.drawer);
const wordText = () => (turn && turn.word ? turn.word[LANG] || turn.word.ko : '');

function onChat(d) {
  if (practice) return;
  const s = Number(d && d.slot);
  const text = cleanChat(d && d.text);
  if (!s || !text) return;
  if (!roster.has(s)) return;
  const via = d && d.via === 'voice' ? 'voice' : 'text';
  if (game.phase === 'playing' && turn && turn.stage === 'draw') {
    if (s === turn.drawer) { cue(s, '그리는 사람은 말할 수 없어요', 'warn'); return; }
    if (turn.guessed.has(s)) { cue(s, '이미 맞혔어요. 나머지가 맞힐 때까지 기다려요', 'info'); return; }
    const v = judgeGuess(text, wordText(), LANG);
    if (v === 'correct') { onCorrect(s); return; }
    feedAdd(s, text, via, v === 'close' ? 'close' : '');
    if (v === 'close') { cue(s, '아까워요!', 'close'); sendHaptic(socket, s, 'warn', 0.6); }
    return;
  }
  feedAdd(s, text, via);
}
function onCorrect(s) {
  const left = Math.max(0, turn.dur - (game.clock - turn.t0));
  const order = turn.guessed.size;
  const pts = guessScore({ left, total: turn.dur, order });
  const dp = drawerScore(pts);
  turn.guessed.set(s, { pts, order });
  game.scores[s] = (game.scores[s] || 0) + pts;
  game.scores[turn.drawer] = (game.scores[turn.drawer] || 0) + dp;
  turn.drawerGain += dp;
  feedAdd(s, t('정답!'), null, 'ok');
  cue(s, '정답! +{n}점', 'good', { n: pts });
  sendHaptic(socket, s, 'success', 1);
  cue(turn.drawer, '{name} 정답! +{n}점', 'good', { name: nameOf(s), n: dp });
  sendHaptic(socket, turn.drawer, 'good', 0.7);
  sfx.correct();
  floatGain(s, pts); floatGain(turn.drawer, dp);
  renderScore(); pushState(true);
}

function endTurn(why) {
  if (!turn || turn.stage !== 'draw') return;
  turn.stage = 'reveal'; game.stage = 'reveal'; turn.t0 = game.clock; turn.dur = REVEAL_SEC;
  turn.why = why;
  const gains = [...turn.guessed.entries()].map(([s, g]) => ({ slot: s, pts: g.pts })).sort((a, b) => b.pts - a.pts);
  if (turn.drawerGain) gains.push({ slot: turn.drawer, pts: turn.drawerGain, drawer: true });
  turn.gains = gains;
  game.history.push({ n: turn.n, drawer: turn.drawer, word: wordText(), guessed: turn.guessed.size, strokes: JSON.parse(JSON.stringify(turn.drawing.strokes)) });
  feedAdd(turn.drawer, turn.guessed.size ? t('{n}명이 맞혔어요', { n: turn.guessed.size }) : t('아무도 못 맞혔어요'), null, 'sys');
  sfx.end();
  renderTurn(); pushState(true);
}

const waiting = new Set(); // 지난 판에 그려 보지 못한 자리(다음 판에 먼저)
function rememberWaiting() {
  for (const s of Object.keys(game.scores).map(Number)) { if (game.drawn[s]) waiting.delete(s); else waiting.add(s); }
}
const turnsTotal = () => Math.max(game.turnNo, Math.min(MAX_TURNS, activeList().length * game.rounds));
function finish() {
  rememberWaiting();
  game.phase = 'over'; game.stage = null; turn = turn || null;
  const ranks = rankScores(game.scores);
  game.results = {};
  for (const e of ranks) game.results[e.slot] = { rank: e.rank, of: ranks.length, score: e.score };
  for (const e of ranks) {
    const P = roster.get(e.slot);
    if (!P || P.bot) continue;
    send('result', { text: '{rank}위 · {score}점', vars: { rank: e.rank, score: e.score }, rank: e.rank, of: ranks.length, score: e.score }, e.slot);
    sendHaptic(socket, e.slot, e.rank === 1 ? 'perfect' : 'good', 1);
  }
  settings.lock(false);
  $('hud').classList.add('hidden'); $('lobby').classList.add('hidden'); $('over').classList.remove('hidden');
  renderOver(ranks);
  sfx.fanfare();
  pushState(true);
}

// ================================================================
// 그리기 · 맞히기 봇
// ================================================================
function stepBots(dt) {
  if (!turn || turn.stage !== 'draw') return;
  const b = turn.bot;
  if (b) { // 그리는 봇: 점을 조금씩 이어 붙입니다
    const total = b.strokes.reduce((a, s) => a + s.p.length / 2, 0);
    b.acc += (total / (turn.dur * 0.5)) * dt;
    while (b.acc >= 1 && b.si < b.strokes.length) {
      const src = b.strokes[b.si];
      let s = turn.drawing.strokes[b.si];
      if (!s) { s = { c: src.c, w: src.w, e: 0, p: [], d: 0 }; turn.drawing.strokes[b.si] = s; }
      s.p.push(src.p[b.pts * 2], src.p[b.pts * 2 + 1]);
      b.pts += 1; b.acc -= 1; dirty = true;
      if (b.pts >= src.p.length / 2) { s.d = 1; b.si += 1; b.pts = 0; }
    }
  }
  const frac = clamp((game.clock - turn.t0) / turn.dur, 0, 1);
  for (const s of guesserSlots()) {
    const P = roster.get(s);
    if (!P || !P.bot || turn.guessed.has(s)) continue;
    if (!turn.botGuess.has(s)) turn.botGuess.set(s, game.clock + 2 + game.rng() * 5);
    if (game.clock < turn.botGuess.get(s)) continue;
    turn.botGuess.set(s, game.clock + 3 + game.rng() * 6);
    if (game.rng() < 0.12 + 0.55 * frac) onChat({ slot: s, text: wordText(), via: 'text' });
    else {
      const w = game.pool[Math.floor(game.rng() * game.pool.length)];
      onChat({ slot: s, text: w[LANG] || w.ko, via: game.rng() < 0.3 ? 'voice' : 'text' });
    }
  }
}

// ================================================================
// 화면 그리기(머리줄·점수·결과)
// ================================================================
function renderHint(frac) {
  const el = $('hint');
  let html = '';
  if (!turn) html = '';
  else if (turn.stage === 'pick') html = `<span class="cell wait">${esc(t('{name} 님이 제시어를 고르는 중', { name: nameOf(turn.drawer) }))}</span>`;
  else if (turn.stage === 'reveal') html = `<span class="cell word">${esc(wordText())}</span>`;
  else {
    const cells = hintCells(wordText(), frac, LANG);
    const full = [...wordText()];
    html = cells.map((c, i) => (c === ' ' ? '<span class="cell gap"></span>' : c === '_' ? '<span class="cell"></span>' : `<span class="cell ${c === full[i] ? 'show' : 'cho'}">${esc(c)}</span>`)).join('');
    const key = cells.join('');
    if (key === turn.lastHint) return;
    turn.lastHint = key;
  }
  if (el.dataset.k !== html) { el.dataset.k = html; el.innerHTML = html; }
}
function renderTurn() {
  if (game.phase !== 'playing' || !turn) return;
  $('roundN').textContent = `${turn.n}/${turnsTotal()}`;
  const D = roster.get(turn.drawer);
  const who = $('who');
  who.textContent = turn.stage === 'reveal' ? t('정답은') : t(turn.stage === 'pick' ? '{name} 님이 제시어를 고르는 중' : '{name} 그리는 중', { name: nameOf(turn.drawer) });
  who.style.setProperty('--c', D ? D.color : '#fff');
  const fog = $('fog');
  fog.classList.toggle('hidden', turn.stage !== 'pick');
  if (turn.stage === 'pick') {
    $('fogIco').innerHTML = '<svg viewBox="0 0 100 100" fill="none" stroke-linecap="round" stroke-linejoin="round"><g transform="rotate(35 50 50)"><rect x="40" y="6" width="20" height="62" rx="6" fill="#ffd23f" stroke="#fff" stroke-width="4"/><path d="M40 68L50 92 60 68z" fill="#f1c9a0" stroke="#fff" stroke-width="4"/><path d="M45 82l5 10 5-10z" fill="#2b2f4a"/></g></svg>';
    $('fogT').textContent = t('{name} 님이 제시어를 고르는 중', { name: nameOf(turn.drawer) });
    $('fogT').style.color = D ? D.color : '#fff';
    $('fogS').textContent = t('나머지는 잠깐 기다려요');
  }
  const rv = $('reveal');
  rv.classList.toggle('hidden', turn.stage !== 'reveal');
  if (turn.stage === 'reveal') {
    $('rvW').textContent = wordText();
    $('rvGain').innerHTML = turn.gains.length
      ? turn.gains.map((g) => `<span style="--c:${SLOT_COLOR(g.slot)}"><b>${esc(nameOf(g.slot))}</b> +${g.pts}${g.drawer ? ' ✎' : ''}</span>`).join('')
      : `<span class="rv-none">${esc(t('아무도 못 맞혔어요'))}</span>`;
  }
  renderHint(turn.stage === 'draw' ? clamp((game.clock - turn.t0) / turn.dur, 0, 1) : 0);
  renderScore();
}
const scoreEls = new Map();
function renderScore() {
  const box = $('score');
  const slots = new Set([...lobbyList().map((p) => p.slot), ...Object.keys(game.scores).map(Number)]);
  const rows = rankScores(Object.fromEntries([...slots].map((s) => [s, game.scores[s] || 0])));
  for (const [s, el] of scoreEls) if (!slots.has(s)) { el.remove(); scoreEls.delete(s); }
  box.classList.toggle('many', rows.length > 10);
  rows.forEach((r, i) => {
    let el = scoreEls.get(r.slot);
    if (!el) { el = document.createElement('div'); el.innerHTML = '<span class="nm"></span><span class="tag"></span><span class="pts"></span>'; box.appendChild(el); scoreEls.set(r.slot, el); }
    const P = roster.get(r.slot);
    el.style.setProperty('--c', P ? P.color : SLOT_COLOR(r.slot));
    el.style.order = i;
    const isDrawer = turn && turn.stage !== 'reveal' && turn.drawer === r.slot;
    const got = turn && turn.guessed.has(r.slot);
    el.className = `sc${isDrawer ? ' drawer' : ''}${got ? ' got' : ''}${!P || !P.connected ? ' away' : ''}`;
    el.children[0].textContent = P ? P.name : `${r.slot}P`;
    el.children[1].textContent = isDrawer ? '✎' : got ? '✓' : '';
    el.children[2].textContent = String(r.score);
  });
}
function floatGain(slot, pts) {
  const el = scoreEls.get(slot);
  if (!el || !pts) return;
  const g = document.createElement('i'); g.className = 'gain'; g.textContent = `+${pts}`;
  el.appendChild(g); setTimeout(() => g.remove(), 1700);
}
function renderTimer(left, dur) {
  const frac = clamp(dur > 0 ? left / dur : 0, 0, 1);
  $('timerArc').style.strokeDashoffset = String(100 * (1 - frac));
  const sec = Math.ceil(Math.max(0, left));
  if ($('timerN').textContent !== String(sec)) $('timerN').textContent = String(sec);
  $('timer').classList.toggle('low', turn && turn.stage === 'draw' && left <= 10);
}

function renderOver(ranks) {
  $('overTitle').textContent = t('최종 순위');
  $('podium').innerHTML = ranks.map((e) => {
    const P = roster.get(e.slot);
    return `<div class="pd${e.rank === 1 ? ' first' : ''}" style="--c:${P ? P.color : SLOT_COLOR(e.slot)}"><span class="rk">${e.rank}</span><span class="nm">${esc(P ? P.name : `${e.slot}P`)}</span><span class="pts">${e.score}</span></div>`;
  }).join('');
  const g = $('gallery'); g.innerHTML = '';
  g.style.setProperty('--gw', game.history.length <= 4 ? 'clamp(150px, 20vh, 270px)' : game.history.length <= 10 ? 'clamp(120px, 13.5vh, 200px)' : 'clamp(96px, 10vh, 150px)');
  for (const h of game.history) {
    const P = roster.get(h.drawer);
    const card = document.createElement('div');
    card.className = `gcard${h.guessed ? '' : ' nope'}`;
    card.style.setProperty('--c', P ? P.color : SLOT_COLOR(h.drawer));
    const cv = document.createElement('canvas'); cv.width = 360; cv.height = 360;
    paintStrokes(cv.getContext('2d'), h.strokes, 360, PAPER);
    const gt = document.createElement('div'); gt.className = 'gt';
    const nm = document.createElement('i'); nm.textContent = P ? P.name : `${h.drawer}P`;
    const wd = document.createElement('span'); wd.textContent = h.word;
    gt.append(wd, nm);
    card.append(cv, gt); g.appendChild(card);
  }
  $('galleryK').classList.toggle('hidden', !game.history.length);
}

// ================================================================
// 폰에 보내는 상태(비밀 없음)
// ================================================================
function buildState() {
  const base = { phase: game.phase, code: roomCode, lang: LANG, settings: settings.forState({ lite: game.phase === 'playing' }) };
  if (game.phase === 'lobby') return base;
  if (practice) return {...base,stage:'practice',practice:practiceSnapshot()};
  const players = lobbyList().map((p) => ({ slot: p.slot, name: p.name, color: p.color, bot: p.bot, connected: p.connected }));
  if (game.phase === 'over') return Object.assign(base, { players, scores: game.scores, results: game.results, settings: settings.forState() });
  const st = Object.assign(base, { players, scores: game.scores, stage: game.stage, turn: turn ? turn.n : 0, turns: turnsTotal() });
  if (turn) {
    const left = Math.max(0, turn.dur - (game.clock - turn.t0));
    Object.assign(st, {
      drawer: turn.drawer, left: Math.round(left * 1000), dur: turn.dur, r: turn.n, guessed: [...turn.guessed.keys()],
      len: [...wordText()].filter((c) => c !== ' ').length,
      hint: turn.stage === 'draw' ? hintCells(wordText(), clamp((game.clock - turn.t0) / turn.dur, 0, 1), LANG) : null
    });
    if (turn.stage === 'reveal') Object.assign(st, { word: wordText(), gains: turn.gains });
  }
  return st;
}
let lastPush = 0, pushTimer = null;
function pushState(force) {
  const now = performance.now();
  const doIt = () => { lastPush = performance.now(); clearTimeout(pushTimer); pushTimer = null; send('game_state', buildState()); };
  if (force && now - lastPush >= 250) { doIt(); return; }
  if (!pushTimer) pushTimer = setTimeout(doIt, Math.max(30, 250 - (now - lastPush)));
}

// ================================================================
// 시계
// ================================================================
let lastReal = performance.now(), lastSecPush = 0, lastTickSec = -1;
function tick(nowMs) {
  const real = Math.min(0.05, Math.max(0, (nowMs - lastReal) / 1000));
  lastReal = nowMs;
  const dt = real * FAST;
  if(practice) {
    if(practice.slot && !roster.get(practice.slot)?.connected) disconnectedAt ??= nowMs;
    else disconnectedAt=null;
    if(disconnectedAt && nowMs-disconnectedAt>30000) backToLobby();
    else if(practice.tick(now())) showPractice();
    else if(mirrorDirty) {
      soloView.paint(practice.drawing);
      mirrorDirty=false;
    }
  }
  if (game.phase === 'playing' && turn) {
    game.clock += dt;
    const el = game.clock - turn.t0;
    const left = Math.max(0, turn.dur - el);
    const D = roster.get(turn.drawer);
    const away = D && !D.bot && !D.connected;
    turn.absent = away ? turn.absent + dt : 0;
    if (activeList().length < 2) game.lonely += dt; else game.lonely = 0;
    if (game.lonely > LONELY_SEC) finish();
    else if (turn.stage === 'pick') {
      if (turn.botPickAt && game.clock >= turn.botPickAt) beginDraw(turn.choices[Math.floor(game.rng() * turn.choices.length)]);
      else if (left <= 0 || turn.absent > 3) beginDraw(turn.choices[Math.floor(game.rng() * turn.choices.length)]);
    } else if (turn.stage === 'draw') {
      stepBots(dt);
      renderHint(clamp(el / turn.dur, 0, 1));
      const guessers = guesserSlots();
      if (!turn.endAt && everyoneGuessed(guessers, new Set(turn.guessed.keys()))) turn.endAt = game.clock + ALL_DONE_GRACE;
      if (left <= 0 || (turn.endAt && game.clock >= turn.endAt)) endTurn(left <= 0 ? 'time' : 'all');
      else if (turn.absent > ABSENT_SEC) endTurn('absent');
      else if (left <= 5 && Math.ceil(left) !== lastTickSec) { lastTickSec = Math.ceil(left); sfx.tick(); }
      const st = hintStage(el / turn.dur);
      if (st !== turn.hintStage) { turn.hintStage = st; pushState(true); }
    } else if (turn.stage === 'reveal') {
      if (left <= 0) startTurn();
    }
    if (turn) renderTimer(Math.max(0, turn.dur - (game.clock - turn.t0)), turn.dur);
    if (game.clock - lastSecPush >= 1) { lastSecPush = game.clock; pushState(true); renderTurn(); }
  }
  repaint();
  requestAnimationFrame(tick);
}

// ================================================================
// 키보드(시험)
// ================================================================
addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && game.phase !== 'playing') startGame();
});

// ================================================================
// 시작
// ================================================================
syncRoster(); renderLobby(); layoutPaper();
requestAnimationFrame(tick);
if (params.get('practice')==='1') startPractice(0);
else if (AUTOSTART && BOTS >= 2) setTimeout(() => { if (!serverPlayers.length) startGame(); }, 1500);
window.__draw = {
  game, roster, settings, socket, feed, feedLog, startGame, backToLobby, finish, endTurn,
  get turn() { return turn; }, get LANG() { return LANG; }, get dirty() { return dirty; }, state: buildState
};
