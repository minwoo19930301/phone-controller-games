// 동네 축구 큰 화면: 새벽별 대 노을, 6 대 6. 폰은 최대 12대, 모자란 자리는 CPU 가 채웁니다.
// 경기 계산(공 물리·선수·CPU·골·아웃·시계)은 sim.mjs, 팀 나누기는 teams.mjs, 3D 는 scene.js, 소리는 sfx.js 가 맡고
// 이 파일은 소켓·대기실·경기 진행·HUD·골 연출(슬로모션 + 리플레이)·결과 화면을 잇습니다.
//
// 흐름: lobby(팀·포지션 고르기, 뒤에서 CPU 끼리 연습 경기) → 모두 준비(폰 start_game) → playing(intro 3초 → 전반 → 하프타임 → 후반 → 종료 휘슬) → over(결과) → 모두 다시 하기
// 폰 → 화면 이벤트: move {x,y,s}(스틱, 볼라타일), stop, pass, tackle, slide, charge(슛 단추 누름), shoot {power}(뗌), sprint {on}, pick {team,pos}
// 시험용 주소 값: ?bots=N&autostart(폰 대신 CPU 가 조종하는 가짜 폰 N명), &fast=4(경기 빠르게), &minutes=0.5(경기 길이 분), &kb(키보드로 1P: WASD·J 패스·K 슛·L 태클·I 슬라이딩·Shift 대시), &seed=
import { createScene, TEAMS } from './scene.js';
import { Match, DIFF, GOAL_SEC, PITCH } from './sim.mjs';
import { planMatch, pickJoinSeat, MAX_PLAYERS, ROLES } from './teams.mjs';
import { sfx } from './sfx.js';
import { createSettings, fields } from '/common/settings.js';
import { sendHaptic } from '/common/haptics.js';
import { t as T, mountSwitcher } from '/common/i18n.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const num = (v, d) => (v !== null && v !== '' && v !== undefined && Number.isFinite(Number(v)) ? Number(v) : d);
const BOTS = clamp(parseInt(params.get('bots'), 10) || 0, 0, MAX_PLAYERS);
const AUTOSTART = params.has('autostart');
const KB = params.has('kb');
const FAST = clamp(num(params.get('fast'), 1), 1, 12);
const SEED = num(params.get('seed'), 0);
const MIN_OVERRIDE = params.get('minutes') ? clamp(num(params.get('minutes'), 3), 0.1, 20) : 0;

// ---------- 조정 값 ----------
const STEP = 1 / 60; // 경기 계산 간격(초)
const INTRO_SEC = 3.6;
const END_SEC = 3.6; // 종료 휘슬 뒤 결과 화면까지
const CELEB_LIVE = 2.2; // 골 뒤 슬로모션(초)
const CELEB_SLOW = 0.45;
const REPLAY_SEC = 3.4; // 골 리플레이로 되돌려 보여 주는 길이(초, 경기 시간)
const REPLAY_RATE = 0.85;
const CHARGE_FULL = 0.85; // 슛 단추를 이만큼(초) 누르면 최대 힘(폰도 같은 값)
const INPUT_STALE_MS = 450;
const ROLE_TEXT = { GK: 'GK', DF: 'DF', MF: 'MF', FW: 'FW' };
const SLOT_COLOR = { 1: '#ff5a5f', 2: '#3ab4ff', 3: '#ffc93c', 4: '#5ee07a', 5: '#c77dff', 6: '#ff8fd1', 7: '#3ee6d6', 8: '#ff9b3d', 9: '#b6f03c', 10: '#f4f6fa', 11: '#88a5ff', 12: '#ff965f' };
const DIFF_LABEL = { easy: '쉬움', normal: '보통', hard: '어려움' };
const headcount = (n, cpu) => (cpu ? T('{n}명 + CPU {c}', { n, c: cpu }) : T('{n}명', { n }));

await Promise.race([
  Promise.all([document.fonts.load('400 64px Anton'), document.fonts.load('900 64px "Pretendard Variable"'), document.fonts.load('800 30px "Pretendard Variable"')]),
  new Promise((r) => setTimeout(r, 2000))
]).catch(() => {});
document.title = T('동네 축구');
const view = createScene($('cv'), { low: params.has('low') });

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
socket.on('connect', () => {
  let saved = null;
  try { saved = params.get('room') || sessionStorage.getItem('pcg-soccer-room'); } catch (e) {}
  socket.emit('join', { role: 'display', game: 'soccer', room: saved });
});
socket.on('room', async (r) => {
  try { sessionStorage.setItem('pcg-soccer-room', r.code); } catch (e) {}
  serverPlayers = r.players || [];
  roomCode = r.code;
  syncRoster();
  if (r.fresh && hadRoom && game.phase !== 'lobby') backToLobby(T('서버가 다시 시작돼서 대기실로 돌아왔어요'));
  hadRoom = true;
  $('code').textContent = r.code;
  $('codeMini').textContent = r.code;
  try {
    const res = await fetch(`/api/qr?room=${r.code}`).then((x) => x.json());
    $('qr').src = res.qr;
    $('qrMini').src = res.qr;
    $('url').textContent = res.url.replace(/^https?:\/\//, '');
    $('warn').classList.toggle('hidden', Boolean(res.secure));
  } catch (e) {}
  renderLobby();
  pushState(true);
});
socket.on('players', (p) => {
  const before = new Set(serverPlayers.map((x) => x.slot));
  serverPlayers = p.players || [];
  for (const pl of serverPlayers) if (!before.has(pl.slot)) sfx.join();
  syncRoster();
  renderLobby();
  if (game.phase === 'playing') {
    for (const pl of serverPlayers) if (pl.connected) seatIn(pl.slot);
    if (match) paintMarks(); // 판 중에 정한 이름도 머리 위에 반영
  }
  pushState(true);
});
socket.on('display_replaced', () => $('replaced').classList.remove('hidden'));
socket.on('start_game', () => startGame());
socket.on('pick', (d) => onPick(d));
socket.on('move', (d) => onMove(d));
socket.on('stop', (d) => onStop(d));
for (const kind of ['pass', 'tackle', 'slide']) socket.on(kind, (d) => onAction(kind, d));
socket.on('charge', (d) => onCharge(d));
socket.on('shoot', (d) => onShoot(d));
socket.on('sprint', (d) => onSprint(d));
socket.on('calibrate', (d) => {
  const P = roster.get(Number(d && d.slot));
  if (P) { P.calibrated = true; renderLobby(); }
});

// ---------- 경기 중 합류 ----------
function paintMarks() {
  view.setMarks(match.players.filter((p) => p.slot != null).map((p) => {
    const P = roster.get(p.slot);
    return { id: p.id, slot: p.slot, color: P.color, name: P.name !== `${p.slot}P` ? P.name : '' };
  }));
}
function unseat(slot) {
  const st = seatOf.get(slot);
  if (!st || !match) return;
  Object.assign(match.players[st.id], { slot: null, human: false, away: false, kickBuf: null });
  seatOf.delete(slot);
  inputs.delete(slot);
  charging.delete(slot);
}
function seatIn(slot) {
  if (!match || seatOf.has(slot)) return;
  const online = new Set(playable().map((p) => p.slot).filter((s) => s !== slot));
  const id = pickJoinSeat(match.players, online);
  if (id == null) return;
  const p = match.players[id];
  if (p.slot != null) unseat(p.slot);
  // 그 선수가 서 있는 자리에서 그대로 이어받습니다(기록은 0부터)
  Object.assign(p, { slot, human: true, away: false, kickBuf: null, hits: { shots: 0, passes: 0, completed: 0, tackles: 0, goals: 0 } });
  seatOf.set(slot, { id: p.id, team: p.team, role: p.role, num: p.num });
  inputs.delete(slot);
  paintMarks();
  setTimeout(() => joinToast(T('{name} 합류', { name: roster.get(slot)?.name || `${slot}P` }) + ` · ${T(TEAMS[p.team].name)} ${p.role}`), 700); // 이름이 온 뒤에
}
let joinToastT = null;
function joinToast(text) {
  const el = $('joinToast');
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(joinToastT);
  joinToastT = setTimeout(() => el.classList.remove('on'), 2600);
}

// ---------- 설정 · 준비 현황 ----------
const settings = createSettings({
  game: 'soccer',
  fields: [
    fields.difficulty(),
    fields.choice('minutes', '경기 시간', [{ value: '2', label: '2분' }, { value: '3', label: '3분' }, { value: '5', label: '5분' }], { default: '3', hotkey: 'm', hint: '전반 후반 합쳐서' })
  ],
  keys: true,
  onChange: () => {
    applyDifficulty();
    renderLobby();
    pushState(true);
  }
});
mountSwitcher($('langBox'), { reload: true, compact: true });
$('hintGo').textContent = T('큰 화면에서 시작을 누르면 바로 시작해요');
$('hintAgain').textContent = T('큰 화면에서 시작을 누르면 바로 시작해요');
settings.attach(socket);
settings.mount($('setBox'));
settings.mount($('setBoxOver'), { compact: true });
let readyNow = new Set();
socket.on('ready_state', (st) => {
  readyNow = new Set(st && Array.isArray(st.ready) ? st.ready : []);
  renderLobby();
});
let diff = 'easy';
function applyDifficulty() {
  if (game.phase === 'playing') return;
  diff = settings.difficulty();
}

// ================================================================
// 참가자 · 팀
// ================================================================
const game = { phase: 'lobby', stage: 'lobby', stageT: 0, seed: SEED || Math.floor(Math.random() * 1e6), halfSec: 90, minutes: 3 };
const roster = new Map(); // slot → { slot, name, color, connected, bot, kb, present, team:'auto'|'A'|'B', pos:'auto'|GK.., calibrated }
let match = null; // 진행 중인 경기(sim)
let demo = null; // 대기실 뒤에서 도는 CPU 연습 경기
let seatOf = new Map(); // slot → { id, team, role, num } (경기 동안 고정)
let lobbyPlan = null;
const inputs = new Map(); // slot → { x, y, s, at }
const charging = new Map(); // slot → 누르기 시작한 시각(ms)

function ensureP(slot) {
  let P = roster.get(slot);
  if (!P) {
    P = { slot, name: `${slot}P`, color: SLOT_COLOR[slot], connected: false, bot: false, kb: false, present: false, team: 'auto', pos: 'auto', calibrated: false };
    roster.set(slot, P);
  }
  return P;
}
function syncRoster() {
  const seen = new Set();
  for (const sp of serverPlayers) {
    const P = ensureP(sp.slot);
    P.present = true;
    P.bot = false;
    P.kb = false;
    P.connected = Boolean(sp.connected);
    P.name = sp.name || P.name;
    P.color = sp.color || P.color;
    seen.add(sp.slot);
  }
  if (KB && !seen.has(1)) { const P = ensureP(1); P.present = true; P.kb = true; P.bot = false; P.connected = true; P.calibrated = true; seen.add(1); }
  for (let s = 1; s <= BOTS; s++) {
    if (seen.has(s)) continue;
    const P = ensureP(s);
    P.present = true;
    P.bot = true;
    P.kb = false;
    P.connected = true;
    P.calibrated = true;
    if (P.pos === 'auto' && !P.botPicked) { P.botPicked = true; P.pos = ['auto', 'FW', 'DF', 'MF'][s % 4]; }
    seen.add(s);
  }
  for (const P of roster.values()) if (!seen.has(P.slot)) { P.present = false; P.connected = false; P.bot = false; }
  refreshPlan();
}
const playable = () => [...roster.values()].filter((p) => p.present && (p.connected || p.bot)).sort((a, b) => a.slot - b.slot);
function refreshPlan() {
  lobbyPlan = planMatch(playable().map((p) => ({ slot: p.slot, team: p.team, pos: p.pos })));
}
function onPick(d) {
  const P = roster.get(Number(d && d.slot));
  if (!P) return;
  if (d.team === 'A' || d.team === 'B' || d.team === 'auto') P.team = d.team;
  if (d.pos === 'auto' || ROLES.includes(d.pos)) P.pos = d.pos;
  if (game.phase === 'playing') { pushState(true); return; } // 경기 중 고른 것은 다음 경기부터
  refreshPlan();
  renderLobby();
  pushState(true);
}

// ================================================================
// 대기실 화면
// ================================================================
function lobbyMessage(text) {
  const m = $('msg');
  m.textContent = T(text);
  m.classList.add('on');
  clearTimeout(lobbyMessage.t);
  lobbyMessage.t = setTimeout(() => m.classList.remove('on'), 3200);
}
let teamsBuilt = false;
function renderLobby() {
  const box = $('teams');
  if (!box) return;
  if (!lobbyPlan) refreshPlan();
  if (!teamsBuilt) {
    teamsBuilt = true;
    box.innerHTML = [0, 1].map((i) => `<div class="tcard" style="--tc:${TEAMS[i].color};--ta:#fff"><h3><span>${T(TEAMS[i].name)}</span><small id="tc-${i}"></small></h3><div class="seats" id="seats-${i}"></div></div>`).join('');
  }
  [['A', 0], ['B', 1]].forEach(([key, i]) => {
    const seats = lobbyPlan[key];
    const humans = seats.filter((s) => s.slot != null).length;
    $(`tc-${i}`).textContent = headcount(humans, seats.length - humans);
    const html = seats.map((s) => {
      if (s.slot == null) return `<div class="seat cpu"><span class="rl">${ROLE_TEXT[s.role]}</span><span class="nm">CPU</span><span class="st">${T('자동으로 채워요')}</span></div>`;
      const P = roster.get(s.slot);
      let st = T('연결됨');
      if (P.bot) st = 'BOT';
      else if (!P.connected) st = T('끊김');
      else if (readyNow.has(s.slot)) st = T('준비 완료');
      else if (P.calibrated) st = T('자리 잡음');
      const pick = P.pos === 'auto' ? '' : '';
      return `<div class="seat human${readyNow.has(s.slot) && !P.bot ? ' rdy' : ''}${!P.connected ? ' away' : ''}" style="--pc:${P.color}"><span class="rl">${ROLE_TEXT[s.role]}</span><span class="nm">${P.name}${pick}</span><span class="st">${st}</span></div>`;
    }).join('');
    if ($(`seats-${i}`).dataset.h !== html) { $(`seats-${i}`).innerHTML = html; $(`seats-${i}`).dataset.h = html; }
  });
  const dt = $('diffOver');
  const d = settings.difficulty();
  dt.textContent = T(DIFF_LABEL[d] || '쉬움');
  dt.dataset.d = d;
}

// ================================================================
// 경기 시작 · 진행
// ================================================================
function showScreen(which) {
  $('lobby').classList.toggle('hidden', which !== 'lobby');
  $('over').classList.toggle('hidden', which !== 'over');
  $('hud').classList.toggle('hidden', which !== 'hud');
}
function defsOf(m) { return m.players.map((p) => ({ id: p.id, team: p.team, role: p.role, num: p.num })); }
function newDemo() {
  demo = new Match({ seed: (Math.random() * 1e6) | 0, difficulty: 'normal', halfSec: 9999 });
}
newDemo();
view.setPlayers(defsOf(demo));

function startGame() {
  if (game.phase === 'playing') return;
  if (!settings.requireAnswered()) return;
  const list = playable();
  if (!list.length) {
    lobbyMessage('폰을 먼저 연결해 주세요. QR을 찍고 들어오면 자리가 생겨요.');
    return;
  }
  sfx.audio();
  applyDifficulty();
  settings.lock(true);
  refreshPlan();
  game.minutes = MIN_OVERRIDE || Number(settings.get('minutes')) || 3;
  game.halfSec = (game.minutes * 60) / 2;
  game.seed = SEED || Math.floor(Math.random() * 1e6);
  match = new Match({ seed: game.seed, difficulty: diff, halfSec: game.halfSec, teams: [lobbyPlan.A, lobbyPlan.B], kickoffTeam: game.seed % 2 });
  seatOf = new Map();
  for (const p of match.players) if (p.slot != null) seatOf.set(p.slot, { id: p.id, team: p.team, role: p.role, num: p.num });
  inputs.clear();
  charging.clear();
  view.setPlayers(defsOf(match));
  paintMarks();
  view.snapCamera(0);
  buf.length = 0;
  prevF = curF = null;
  acc = 0;
  celeb = null;
  game.phase = 'playing';
  game.stage = 'intro';
  game.stageT = 0;
  introStep = -1;
  showScreen('hud');
  $('nameA').textContent = T(TEAMS[0].name);
  $('nameB').textContent = T(TEAMS[1].name);
  $('tmA').style.setProperty('--tc', TEAMS[0].color);
  $('tmB').style.setProperty('--tc', TEAMS[1].color);
  $('scA').textContent = '0';
  $('scB').textContent = '0';
  banner('');
  sfx.crowd(true, 0.4);
  pushState(true);
}

// ---------- 배너 ----------
let bannerT = 0;
function banner(big, sub = '', opts = {}) {
  const el = $('banner');
  if (!big) { el.classList.remove('on'); bannerT = 0; return; }
  const b = $('bnBig');
  b.textContent = big;
  b.className = opts.txt ? 'txt' : '';
  $('bnSub').textContent = sub;
  el.classList.remove('on');
  void el.offsetWidth;
  el.classList.add('on');
  bannerT = opts.sec ?? 2;
}

let introStep = -1;
function introTick() {
  const t = game.stageT;
  const steps = [[0, T('전반 시작'), 'txt'], [1.2, '3', ''], [1.8, '2', ''], [2.4, '1', ''], [3.0, '', '']];
  let idx = -1;
  steps.forEach((s, i) => { if (t >= s[0]) idx = i; });
  if (idx !== introStep) {
    introStep = idx;
    if (idx === 0) { banner(steps[0][1], `${T(TEAMS[0].name)} vs ${T(TEAMS[1].name)}`, { txt: true, sec: 1.2 }); sfx.whistle('short'); }
    else if (idx >= 1 && idx <= 3) { banner(''); const c = $('count'); c.textContent = steps[idx][1]; c.classList.remove('hidden'); c.style.animation = 'none'; void c.offsetWidth; c.style.animation = ''; sfx.count(4 - idx); }
    else if (idx === 4) { $('count').classList.add('hidden'); sfx.count(0); }
  }
  if (t >= INTRO_SEC) {
    $('count').classList.add('hidden');
    game.stage = 'play';
    game.stageT = 0;
    pushState(true);
  }
}

// ================================================================
// 입력(폰 → 큰 화면)
// ================================================================
function seatFor(d) { return seatOf.get(Number(d && d.slot)); }
function onMove(d) {
  const slot = Number(d && d.slot);
  if (!slot) return;
  const o = inputs.get(slot) || { x: 0, y: 0, s: false, at: 0 };
  o.x = clamp(num(d.x, 0), -1, 1);
  o.y = clamp(num(d.y, 0), -1, 1);
  o.s = Boolean(d.s);
  o.at = performance.now();
  inputs.set(slot, o);
}
function onStop(d) {
  const slot = Number(d && d.slot);
  const o = inputs.get(slot);
  if (o) { o.x = 0; o.y = 0; o.at = 0; }
}
function onSprint(d) {
  const slot = Number(d && d.slot);
  const o = inputs.get(slot) || { x: 0, y: 0, s: false, at: 0 };
  o.s = Boolean(d && d.on);
  inputs.set(slot, o);
}
function onAction(kind, d) {
  const st = seatFor(d);
  if (!st || !match || game.stage !== 'play' || celeb) return;
  // A tap can arrive before the volatile stick update. Use the direction
  // sampled at the tap without letting a lost movement packet cause drift.
  if (Number.isFinite(d.x) && Number.isFinite(d.y)) {
    match.setInput(st.id, { mx: clamp(d.x, -1, 1), mz: clamp(d.y, -1, 1), sprint: !!inputs.get(Number(d.slot))?.s });
  }
  match.act(st.id, kind);
}
function onCharge(d) {
  const slot = Number(d && d.slot);
  if (seatOf.has(slot)) charging.set(slot, performance.now());
}
function onShoot(d) {
  const slot = Number(d && d.slot);
  const st = seatOf.get(slot);
  charging.delete(slot);
  if (!st || !match || game.stage !== 'play' || celeb) return;
  match.act(st.id, 'shoot', clamp(num(d.power, 0.6), 0.15, 1));
}
// 키보드(?kb): 1P 를 키보드로
const keys = new Set();
if (KB) {
  addEventListener('keydown', (e) => {
    if (e.repeat) { return; }
    keys.add(e.code);
    if (e.code === 'KeyJ') onAction('pass', { slot: 1 });
    if (e.code === 'KeyL') onAction('tackle', { slot: 1 });
    if (e.code === 'KeyI') onAction('slide', { slot: 1 });
    if (e.code === 'KeyK') onCharge({ slot: 1 });
  });
  addEventListener('keyup', (e) => {
    keys.delete(e.code);
    if (e.code === 'KeyK') { const t0 = charging.get(1); onShoot({ slot: 1, power: t0 ? clamp((performance.now() - t0) / 1000 / CHARGE_FULL, 0.2, 1) : 0.5 }); }
  });
}
function kbInput() {
  if (!KB) return;
  const x = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  const y = (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) - (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0);
  inputs.set(1, { x, y, s: keys.has('ShiftLeft') || keys.has('ShiftRight'), at: performance.now() });
}

// ================================================================
// 한 걸음씩 진행 · 스냅샷 · 보간
// ================================================================
let acc = 0;
let prevF = null, curF = null;
const buf = []; // 골 리플레이용 30Hz 기록
let recToggle = 0;
function snapOf(m) {
  const b = m.ball;
  const now = performance.now();
  return {
    ball: { x: b.x, y: b.y, z: b.z, vx: b.vx, vz: b.vz },
    players: m.players.map((p) => {
      let charge = 0;
      if (p.slot != null && charging.has(p.slot)) charge = clamp((now - charging.get(p.slot)) / 1000 / CHARGE_FULL, 0, 1);
      return { x: p.x, z: p.z, vx: p.vx, vz: p.vz, face: p.face, kickT: p.kickT, slide: p.slide, tackle: p.tackle, receiving: b.passTo === p.id, cele: p.cele, dive: p.dive, diveDir: p.diveDir, charge, hasBall: b.holder === p.id };
    })
  };
}
function lerpFrame(a, b, k) {
  if (!a || k >= 1) return b;
  return {
    ball: { x: a.ball.x + (b.ball.x - a.ball.x) * k, y: a.ball.y + (b.ball.y - a.ball.y) * k, z: a.ball.z + (b.ball.z - a.ball.z) * k, vx: b.ball.vx, vz: b.ball.vz },
    players: b.players.map((p, i) => {
      const q = a.players[i];
      return { ...p, x: q.x + (p.x - q.x) * k, z: q.z + (p.z - q.z) * k };
    })
  };
}
function applyInputs(m) {
  const now = performance.now();
  for (const [slot, st] of seatOf) {
    const p = m.players[st.id];
    const P = roster.get(slot);
    p.away = !P || P.bot || !P.connected;
    if (p.away) continue;
    const raw = inputs.get(slot);
    const fresh = raw && now - raw.at < INPUT_STALE_MS;
    m.setInput(st.id, fresh ? { mx: raw.x, mz: raw.y, sprint: raw.s } : { mx: 0, mz: 0, sprint: false });
  }
}
function runSteps(m, dt, rate, live) {
  acc += dt * rate;
  let n = 0;
  const maxN = 28;
  while (acc >= STEP && n < maxN) {
    if (live) applyInputs(m);
    m.step(STEP);
    if (live) {
      handleEvents(m, m.drain());
      if (m.phase === 'live' && (recToggle ^= 1)) {
        buf.push(snapOf(m));
        if (buf.length > REPLAY_SEC * 30 + 4) buf.shift();
      }
    } else m.drain();
    prevF = curF;
    curF = snapOf(m);
    acc -= STEP;
    n++;
  }
  if (n >= maxN) acc = 0;
}

// ---------- 경기 이벤트 → 소리 · 진동 · 화면 ----------
let lastShotAt = -9;
const nameOf = (id) => {
  const p = match.players[id];
  if (!p) return '';
  return p.slot != null ? roster.get(p.slot)?.name || `${p.slot}P` : T('CPU');
};
function handleEvents(m, evs) {
  for (const e of evs) {
    switch (e.type) {
      case 'kick': {
        sfx.kick(e.power);
        const p = m.players[e.id];
        if (p.slot != null && !p.away) sendHaptic(socket, p.slot, e.kind === 'shoot' ? 'shot' : 'tick', e.power);
        if (e.kind === 'shoot') lastShotAt = performance.now();
        break;
      }
      case 'bounce': sfx.bounce(e.v); break;
      case 'post': sfx.post(); sfx.ooh(); view.shake(0.4); break;
      case 'receive':
      case 'challenge': {
        const player = m.players[e.id];
        if (player?.slot != null && !player.away) sendHaptic(socket, player.slot, e.type === 'receive' ? 'good' : 'tick', .55);
        break;
      }
      case 'tackle': {
        sfx.tackle();
        const a = m.players[e.id], b2 = m.players[e.from];
        if (a.slot != null && !a.away) sendHaptic(socket, a.slot, 'hit', 0.8);
        if (b2?.slot != null && !b2.away) sendHaptic(socket, b2.slot, 'clash', 0.8);
        break;
      }
      case 'save': sfx.save(); sfx.ooh(); break;
      case 'block': sfx.tackle(); break;
      case 'whistle': if (e.kind !== 'start') sfx.whistle(e.kind); break;
      case 'out': {
        if (e.kind === 'goalkick' && performance.now() - lastShotAt < 3000) sfx.aww();
        banner(T(e.kind === 'throw' ? '스로인' : e.kind === 'corner' ? '코너킥' : '골킥'), '', { txt: true, sec: 1.1 });
        break;
      }
      case 'goal': onGoal(m, e); break;
      case 'half':
        banner(T('전반 종료'), `${m.score[0]} : ${m.score[1]}`, { txt: true, sec: 3.6 });
        pushState(true);
        break;
      case 'full':
        game.stage = 'end';
        game.stageT = 0;
        banner(T('경기 끝!'), `${T(TEAMS[0].name)} ${m.score[0]} : ${m.score[1]} ${T(TEAMS[1].name)}`, { txt: true, sec: 3.4 });
        sfx.crowd(true, 0.55);
        pushState(true);
        break;
      default: break;
    }
  }
}
function onGoal(m, e) {
  sfx.goal();
  sfx.whistle('short');
  view.cheer(1);
  view.shake(0.9);
  view.goalNet(Math.sign(m.ball.x) || 1);
  const f = $('flash');
  f.classList.remove('go');
  void f.offsetWidth;
  f.classList.add('go');
  $('scA').textContent = String(m.score[0]);
  $('scB').textContent = String(m.score[1]);
  const who = e.id >= 0 ? m.players[e.id] : null;
  const label = who ? `${T(TEAMS[who.team].name)} · ${nameOf(who.id)} #${who.num}` : T(TEAMS[e.team].name);
  banner('GOAL!', e.own ? T('자책골') : label, { sec: 2.4 });
  for (const p of m.players) {
    if (p.slot != null && !p.away) {
      if (p.team === e.team) sendHaptic(socket, p.slot, p.id === e.id ? 'perfect' : 'success', 1);
      else sendHaptic(socket, p.slot, 'fail', 0.7);
    }
  }
  celeb = FAST > 1 ? null : { t: 0, stage: 'live', frames: null, idx: 0, focusId: e.id >= 0 ? e.id : -1 };
  pushState(true);
}

// ---------- 골 연출: 슬로모션 → 리플레이 ----------
let celeb = null;
function celebTick(dt) {
  const m = match;
  celeb.t += dt;
  if (celeb.stage === 'live') {
    runSteps(m, dt, CELEB_SLOW, true);
    if (celeb.t >= CELEB_LIVE) {
      if (buf.length > 20) {
        celeb.stage = 'replay';
        celeb.frames = buf.slice();
        celeb.idx = 0;
        celeb.t = 0;
        banner('');
        $('replayTag').classList.remove('hidden');
      } else endCeleb();
    }
  } else {
    celeb.idx += dt * 30 * REPLAY_RATE;
    if (celeb.idx >= celeb.frames.length - 1) endCeleb();
  }
}
function endCeleb() {
  celeb = null;
  $('replayTag').classList.add('hidden');
  banner('');
  buf.length = 0;
  if (match.phase === 'goal') match.phaseT = Math.max(match.phaseT, GOAL_SEC);
  view.snapCamera(0);
}

// ================================================================
// 결과
// ================================================================
function showResults() {
  const m = match;
  game.phase = 'over';
  game.stage = 'over';
  const [a, b] = m.score;
  const win = a === b ? -1 : a > b ? 0 : 1;
  banner('');
  $('count').classList.add('hidden');
  $('replayTag').classList.add('hidden');
  $('ovTitle').textContent = win < 0 ? T('무승부') : T('{team} 승리!', { team: T(TEAMS[win].name) });
  $('ovScore').innerHTML = `<i style="background:${TEAMS[0].color}">${a}</i><small>:</small><i style="background:${TEAMS[1].color}">${b}</i>`;
  const humans = m.players.filter((p) => p.slot != null).sort((x, y) => x.slot - y.slot);
  const goalsBy = (p) => p.hits.goals;
  const best = (key) => { let bp = null; for (const p of humans) if (p.hits[key] > 0 && (!bp || p.hits[key] > bp.hits[key])) bp = p; return bp; };
  const cards = [];
  const gk = best('goals'), pk = best('completed'), tk = best('tackles');
  const card = (label, p, val, unit) => p ? `<div class="ov-card" style="--pc:${roster.get(p.slot).color}"><small>${T(label)}</small><b>${roster.get(p.slot).name}</b><span>${T(unit, { n: val })}</span></div>` : '';
  cards.push(card('득점왕', gk, gk && gk.hits.goals, '{n}골'), card('패스왕', pk, pk && pk.hits.completed, '패스 {n}번'), card('태클왕', tk, tk && tk.hits.tackles, '태클 {n}번'));
  $('ovCards').innerHTML = cards.join('');
  const head = ['', '포지션', '골', '슛', '패스', '태클'].map((h) => `<th>${h ? T(h) : ''}</th>`).join('');
  const rows = humans.map((p) => `<tr${p === gk ? ' class="mvp"' : ''}><td><span class="tn" style="--pc:${roster.get(p.slot).color}">${roster.get(p.slot).name}</span><i class="tt" style="background:${TEAMS[p.team].color}"></i></td><td>${ROLE_TEXT[p.role]}</td><td>${goalsBy(p)}</td><td>${p.hits.shots}</td><td>${p.hits.completed}</td><td>${p.hits.tackles}</td></tr>`).join('');
  $('ovTable').innerHTML = humans.length ? `<table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>` : '';
  $('ovTable').style.display = humans.length ? '' : 'none';
  // 끝 장면: 이긴 팀은 앞줄에서 환호, 진 팀은 뒷줄에 서 있음
  m.ball.holder = -1; m.ball.x = 0; m.ball.z = 0; m.ball.y = PITCH.R; m.ball.vx = m.ball.vz = m.ball.vy = 0;
  for (const tm of [0, 1]) {
    const ps = m.players.filter((p) => p.team === tm);
    ps.forEach((p, i) => {
      p.x = -6 + i * 3; p.vx = p.vz = 0; p.face = Math.PI / 2; p.kickT = 0; p.dive = 0;
      p.z = win < 0 ? (tm === 0 ? 3 : -2) : tm === win ? 3.2 : -2.2;
      p.cele = win >= 0 && tm === win ? 99 : 0;
    });
  }
  curF = snapOf(m);
  for (const p of humans) {
    const P = roster.get(p.slot);
    if (!P || P.bot) continue;
    const mine = p.team === win ? 'win' : win < 0 ? 'draw' : 'lose';
    send('result', { text: mine === 'win' ? '우리 팀 승리!' : mine === 'draw' ? '무승부' : '아쉬워요', win: mine === 'win', draw: mine === 'draw', score: [a, b], goals: p.hits.goals, shots: p.hits.shots, passes: p.hits.completed, tackles: p.hits.tackles }, p.slot);
    sendHaptic(socket, p.slot, mine === 'win' ? 'perfect' : 'good', 1);
  }
  settings.lock(false);
  showScreen('over');
  sfx.fanfare();
  pushState(true);
}
function backToLobby(why) {
  game.phase = 'lobby';
  game.stage = 'lobby';
  match = null;
  celeb = null;
  seatOf = new Map();
  settings.lock(false);
  view.setMarks([]);
  newDemo();
  view.setPlayers(defsOf(demo));
  prevF = curF = null;
  showScreen('lobby');
  banner('');
  sfx.crowd(true, 0.15);
  if (why) lobbyMessage(why);
  pushState(true);
}

// ================================================================
// 폰으로 보내는 상태
// ================================================================
let lastPush = 0, pushTimer = null;
function buildState() {
  const m = match;
  const playing = game.phase === 'playing';
  const st = {
    phase: game.phase, stage: game.stage, code: roomCode,
    minutes: game.minutes, settings: settings.forState(playing ? { lite: true } : {}),
    names: [TEAMS[0].name, TEAMS[1].name], colors: [TEAMS[0].color, TEAMS[1].color]
  };
  if (!playing) {
    // 대기실과 결과 화면: 폰이 팀·포지션 고르기를 그리는 데 쓰는 값(다음 경기 기준)
    const plan = {};
    if (lobbyPlan) for (const [key, i] of [['A', 0], ['B', 1]]) for (const s of lobbyPlan[key]) if (s.slot != null) plan[s.slot] = { team: i, role: s.role };
    st.plan = plan;
    st.prefs = {};
    for (const P of roster.values()) if (P.present) st.prefs[P.slot] = { team: P.team, pos: P.pos };
  }
  if (!m || game.phase === 'lobby') return st;
  st.half = m.half;
  st.score = [...m.score];
  st.left = Math.max(0, Math.round(m.halfSec - m.t));
  st.halfSec = m.halfSec;
  st.sim = m.phase;
  st.attack = [m.dir[0], m.dir[1]];
  st.seats = {};
  st.ballTeam = m.holder?.team ?? null;
  for (const [slot, s] of seatOf) {
    const p = m.players[s.id];
    st.seats[slot] = { ...s, hasBall: m.ball.holder === s.id, completed: p.hits.completed,
      tackleCd: +p.tackleCd.toFixed(2), slideCd: +p.slideCd.toFixed(2) };
  }
  return st;
}
function pushState(force) {
  const now = performance.now();
  clearTimeout(pushTimer);
  if (!force && now - lastPush < 150) { pushTimer = setTimeout(() => pushState(true), 150 - (now - lastPush)); return; }
  lastPush = now;
  send('game_state', buildState());
}
setInterval(() => { if (game.phase === 'playing') pushState(false); }, 200);
// 경기장 웅성거림 고리: 소리가 아직 안 풀렸거나 녹음이 덜 받아졌으면 다시 켜 봄
setInterval(() => { sfx.crowdEnsure(game.phase === 'playing' ? 0.4 : 0.15); }, 1000);

// ================================================================
// HUD · 메인 루프
// ================================================================
function fmt(sec) { const s = Math.max(0, Math.ceil(sec)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
let lastHud = '';
function paintHud() {
  const m = match;
  if (!m) return;
  const left = m.halfSec - m.t;
  const key = [fmt(left), m.half, m.dir[0]].join('|');
  if (key === lastHud) return;
  lastHud = key;
  $('clock').textContent = fmt(left);
  $('halfTag').textContent = T(m.half === 1 ? '전반' : '후반');
  $('dirA').textContent = m.dir[0] > 0 ? '▶' : '◀';
  $('dirB').textContent = m.dir[1] > 0 ? '▶' : '◀';
  document.querySelector('.clock').classList.toggle('low', left <= 10 && m.phase === 'live');
}

let last = performance.now();
let demoAcc = 0;
function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  let frame, ctx = { cam: 'lobby' };
  kbInput();
  if (game.phase === 'playing' && match) {
    game.stageT += dt;
    if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) $('banner').classList.remove('on'); }
    if (game.stage === 'intro') {
      introTick();
      frame = curF || (curF = snapOf(match));
      ctx = { cam: 'kickoff' };
    } else if (game.stage === 'end') {
      runSteps(match, dt, 1, true);
      frame = lerpFrame(prevF, curF || snapOf(match), acc / STEP);
      ctx = { cam: 'kickoff', celebrate: true };
      for (const p of match.players) p.cele = match.score[0] === match.score[1] ? 0 : (match.score[0] > match.score[1] ? 0 : 1) === p.team ? 99 : 0;
      if (game.stageT >= END_SEC) showResults();
    } else if (celeb) {
      celebTick(dt);
      if (celeb && celeb.stage === 'replay') {
        const i = Math.floor(celeb.idx);
        frame = lerpFrame(celeb.frames[i], celeb.frames[Math.min(i + 1, celeb.frames.length - 1)], celeb.idx - i);
        ctx = { cam: 'play' };
      } else {
        frame = lerpFrame(prevF, curF || snapOf(match), acc / STEP);
        const who = celeb && celeb.focusId >= 0 ? frame.players[celeb.focusId] : null;
        const fx = who ? (who.x + frame.ball.x) / 2 : frame.ball.x, fz = who ? (who.z + frame.ball.z) / 2 : frame.ball.z;
        ctx = { cam: 'goal', focus: { x: fx, z: fz }, celebrate: true };
      }
    } else {
      runSteps(match, dt, FAST, true);
      frame = lerpFrame(prevF, curF || snapOf(match), acc / STEP);
      ctx = { cam: match.phase === 'kickoff' ? 'kickoff' : match.phase === 'halftime' ? 'kickoff' : 'play' };
      if (match.phase === 'goal') ctx = { cam: 'goal', focus: { x: frame.ball.x, z: frame.ball.z }, celebrate: true };
    }
    paintHud();
  } else if (game.phase === 'over' && match) {
    frame = curF || snapOf(match);
    ctx = { cam: 'kickoff', celebrate: true };
  } else {
    if (demo) { demoAcc += dt; let n = 0; while (demoAcc >= STEP && n < 6) { demo.step(STEP); demo.drain(); demoAcc -= STEP; n++; } if (n >= 6) demoAcc = 0; frame = snapOf(demo); }
    ctx = { cam: 'lobby' };
  }
  if (frame) view.render(frame, dt, ctx);
}

// ================================================================
// 시작
// ================================================================
addEventListener('keydown', (e) => {
  // 시작은 Enter 또는 폰의 준비 투표. 폰이 붙어 있으면 ready.js 가 Enter 를 막고 모두 준비해야 시작합니다.
  if (e.code === 'Enter' && game.phase !== 'playing') startGame();
});
applyDifficulty();
syncRoster();
renderLobby();
sfx.crowd(true, 0.15);
requestAnimationFrame(tick);
if (AUTOSTART && BOTS > 0) setTimeout(() => { if (!serverPlayers.length && game.phase === 'lobby') startGame(); }, 1500);
window.__soccer = {
  game, roster, view, settings, socket, DIFF, PITCH,
  get match() { return match; },
  get demo() { return demo; },
  get diff() { return diff; },
  get celeb() { return celeb; },
  startGame,
  backToLobby, showResults,
  press(slot, k, power) { if (['pass', 'tackle', 'slide'].includes(k)) onAction(k, { slot }); else if (k === 'shoot') onShoot({ slot, power }); },
  move(slot, x, y, s) { onMove({ slot, x, y, s }); },
  hudScore: () => [$('scA').textContent, $('scB').textContent]
};
