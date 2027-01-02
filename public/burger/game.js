// 버거 크루 큰 화면: 1~8명이 폰 엄지로 일꾼을 끌어 움직이며 함께 버거 가게를 꾸립니다(협동, 순위 없음).
// 폰 → 화면: move{x,y}(volatile, 20 Hz), stop{hidden?}, kitchen{action,load?}, calibrate, start_game(모두 준비 표).
// 영업 중 move·stop·kitchen에는 현재 영업을 구분하는 shift를 붙입니다.
// 화면 → 폰: game_state(놀이 중 250 ms 마다), cue{text, vars, kind}, result{...}, haptic(sendHaptic).
// 규칙은 전부 sim.mjs(순수, 30 Hz 고정 걸음). 이 파일은 연결·자리·설정·흐름·HUD·떠 있는 표·결과·진동만 맡고, 그림은 scene.js 에 넘깁니다.
// 시험: ?bots=N&autostart (폰이 없을 때만), &fast=K(걸음 K배), &daysec=초, &seed=S, &difficulty=hard, &clumsy, &cam=x,y,z,lx,ly,lz[,fov], window.__burger.
import { createScene } from './scene.js';
import { createSim, stepMovement, DT } from './sim.mjs';
import { CFG, UP, dem, openAtStart, starTarget } from './rules.mjs';
import { staticLayout, SPAWNS, STATIONS } from './layout.mjs';
import { createArrow, createHints } from './guide.mjs';
import { sfx, audio } from './sfx.js';
import { createSettings, fields, PLAYER_COLORS } from '/common/settings.js';
import { createTutorialBoard } from '/common/tutorial-board.js';
import { sendHaptic } from '/common/haptics.js';
import { t, mountSwitcher, lang } from '/common/i18n.js';

import { kitchenView, EQUIPMENT, SPECIALS } from './kitchen.mjs';
import { mountKitchen, ticketSides } from './kitchen-ui.js';

const $ = (id) => document.getElementById(id);
// 사전이 있는 언어(en·ja·zh)는 사전이 다 옮기므로 Google 번역 위젯이 사전 번역을 다시 옮기지 않게 이 페이지를 건너뛰게 합니다(폰 controller.js 와 같은 방법).
if (['en', 'ja', 'zh'].includes(lang())) { document.documentElement.classList.add('notranslate'); document.body.classList.add('notranslate'); }
const params = new URLSearchParams(location.search);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const num = (v, d) => (v !== null && v !== '' && v !== undefined && Number.isFinite(Number(v)) ? Number(v) : d);
const MAX_PLAYERS = 8; // 서버 max 와 같아야 함
const BOTS = clamp(parseInt(params.get('bots'), 10) || 0, 0, MAX_PLAYERS);
const AUTOSTART = params.has('autostart');
let FAST = clamp(num(params.get('fast'), 1), 1, 12);
const DAYSEC = params.get('daysec') ? clamp(num(params.get('daysec'), 240), 20, 600) : 0; // 0 이면 설정값
const CLUMSY = params.has('clumsy');
const STALE_MS = 500; // move 가 이보다 오래 안 오면 손을 뗀 것으로 봄(stop 을 놓쳤을 때만)
const PING_GAP_MS = 1500; // 이만큼 입력이 없다가 다시 끌면 "나 여기" 신호
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

// 아이콘(작은 인라인 SVG, 이모지 대신)
const ICON = {
  burger: '<svg viewBox="0 0 24 24"><path d="M3 11c0-4.5 4-7 9-7s9 2.5 9 7z" fill="#e0a458"/><rect x="2.5" y="12" width="19" height="3" rx="1.5" fill="#6b3a26"/><path d="M3 15.5h18l-1.5 2.5H4.5z" fill="#f7c52b"/><path d="M3.5 18.5h17a2.5 2.5 0 0 1-2.5 2.5H6a2.5 2.5 0 0 1-2.5-2.5z" fill="#f0c27f"/><g fill="#f7e8c8"><ellipse cx="9" cy="7.5" rx="1" ry=".55"/><ellipse cx="13" cy="6.5" rx="1" ry=".55"/><ellipse cx="15.5" cy="8.6" rx="1" ry=".55"/></g></svg>',
  patty: '<svg viewBox="0 0 24 24"><ellipse cx="12" cy="14" rx="9.5" ry="4.2" fill="#4a2a1c"/><ellipse cx="12" cy="12.4" rx="9.5" ry="4.2" fill="#6b3a26"/><path d="M6 11.4l3 2M10 10.6l3 2.2M14 10.4l3 2" stroke="#3a2015" stroke-width="1.1" stroke-linecap="round"/></svg>',
  coin: '<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="17" fill="#e8b84a" stroke="#a8761d" stroke-width="3"/><circle cx="20" cy="20" r="11" fill="none" stroke="#f7dc8e" stroke-width="2.5"/></svg>',
  cross: '<svg viewBox="0 0 28 28"><ellipse cx="14" cy="15" rx="9" ry="4" fill="#6b3a26"/><path d="M5 5l18 18M23 5L5 23" stroke="#e5533d" stroke-width="3.2" stroke-linecap="round"/></svg>'
};

// 업그레이드를 산 순간 폰과 화면에 띄울 한 문장(사전에 한 줄씩)
const BUY_CUE = {
  carry1: '큰 쟁반을 샀어요', carry2: '더 큰 쟁반을 샀어요', carry3: '특대 쟁반을 샀어요',
  speed1: '운동화를 샀어요', speed2: '러닝화를 샀어요',
  heat1: '그릴 불이 세졌어요', heat2: '그릴 불이 더 세졌어요', asm1: '조립이 빨라졌어요', asm2: '조립이 더 빨라졌어요',
  cashier1: '계산원이 왔어요', cashier2: '계산원이 한 명 더 왔어요', runner1: '러너가 왔어요', runner2: '러너가 한 명 더 왔어요',
  grill2: '두 번째 그릴 완성!', grill3: '세 번째 그릴 완성!', assembly2: '두 번째 조립대 완성!', register2: '두 번째 계산대 완성!',
  drive: '드라이브 스루를 열었어요', recipe: '치즈가 두 장 들어가요', neon: '네온 간판이 켜졌어요'
};
// 결과 칭호(모두 좋은 말, 하루 안에서 겹치지 않게)
const TITLES = [
  ['버거 장인', 'burgers'], ['패티 운반왕', 'patties'], ['배달 왕', 'served'], ['친절한 점원', 'counter'], ['수금 담당', 'cash'], ['큰손', 'spent'],
  ['발 빠른 일꾼', 'dist'], ['든든한 일꾼', 'busy'], ['가게 지킴이', 'ringT'], ['첫 손님 담당', 'firstSale'], ['쟁반 달인', 'maxStack']
];
const FALLBACK_TITLE = '오늘의 크루';

// 글꼴을 기다린 뒤(캔버스 글자) 장면을 만듭니다.
await Promise.race([
  Promise.all([document.fonts.load('400 64px Anton'), document.fonts.load('800 64px "Pretendard Variable"')]),
  new Promise((r) => setTimeout(r, 2000))
]).catch(() => {});
const view = createScene($('cv'), { low: params.has('low') });
mountSwitcher($('langBox'), { reload: true, compact: true });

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
  try { saved = sessionStorage.getItem('pcg-burger-room'); } catch (e) { /* 저장소 막힘 */ }
  socket.emit('join', { role: 'display', game: 'burger', room: saved });
});
socket.on('room', async (r) => {
  try { sessionStorage.setItem('pcg-burger-room', r.code); } catch (e) { /* 저장소 막힘 */ }
  serverPlayers = r.players || [];
  roomCode = r.code;
  syncRoster();
  if (r.fresh && hadRoom && game.phase !== 'lobby') backToLobby(t('서버가 다시 시작돼서 대기실로 돌아왔어요'));
  hadRoom = true;
  $('code').textContent = r.code;
  $('codeMini').textContent = r.code;
  try {
    const res = await fetch(`/api/qr?room=${r.code}`).then((x) => x.json());
    $('qr').src = res.qr; $('qrMini').src = res.qr;
    $('url').textContent = res.url.replace(/^https?:\/\//, '');
    // http 경고(폰 동작 센서)는 이 게임과 상관없음: 폰은 끌기만 쓰고 센서를 안 씀. 그래서 늘 숨김.
  } catch (e) { /* QR 없이도 코드는 보임 */ }
  renderLobby();
  pushState(true);
});
socket.on('players', (p) => {
  const before = new Set(serverPlayers.filter((x) => x.connected).map((x) => x.slot));
  serverPlayers = p.players || [];
  for (const pl of serverPlayers) if (pl.connected && !before.has(pl.slot)) { sfx.join(); joinedAt.set(pl.slot, performance.now()); }
  syncRoster();
  renderLobby();
  pushState(true);
});
socket.on('display_replaced', () => $('replaced').classList.remove('hidden'));
socket.on('start_game', () => startGame());
socket.on('calibrate', (d) => { const s = Number(d && d.slot); if (s) { calibrated.add(s); renderLobby(); } });
function acceptsInput(d) {
  const p = roster.get(d?.slot);
  if (!p?.connected || p.bot) return false;
  return game.phase === 'playing' ? d.shift === game.shift && isHuman(d.slot)
    : game.phase === 'lobby' && d.shift === undefined;
}
socket.on('move', (d) => { if (acceptsInput(d)) onMove(d); });
socket.on('stop', (d) => { if (acceptsInput(d)) onStop(d); });
const paintKitchen = mountKitchen($('kitchenBoard'));
let kitchenAt = 0;
socket.on('kitchen', d => {
  if (game.phase !== 'playing' || !sim || !acceptsInput(d)) return;
  if (d.action === 'discard' && !Number.isInteger(d.load)) return;
  if (!['fries', 'drink', 'discard', 'bell'].includes(d.action) || !sim.kitchen(d.slot, d.action, d.load)) return;
  if (d.action === 'discard') send('cue', { text: '쟁반을 비웠어요', kind: 'info' }, d.slot);
  if (d.action === 'bell') {
    cueAll('홍보 벨 · 손님 두 명이 와요', null, 'info');
    toast(t('홍보 벨 · 손님 두 명이 와요'));
  }
  pushState(true);
});

// ---------- 설정(난이도·영업 시간·이어서 영업) ----------
const settings = createSettings({
  game: 'burger',
  keys: true,
  fields: [
    fields.difficulty({ default: 'normal', hints: { easy: '손님이 느긋해요', normal: '손님이 적당히 기다려요', hard: '손님이 금방 떠나요' } }),
    fields.choice('day', '영업 시간', [{ value: '2', label: '짧게 2분' }, { value: '4', label: '보통 4분' }, { value: '6', label: '길게 6분' }], { default: '4', hotkey: 't' }),
    fields.choice('cont', '이어서 영업', [{ value: '1', label: '켜기', hint: '산 것을 다음 날로 가져가요' }, { value: '0', label: '끄기', hint: '매일 새 가게로 시작해요' }], { default: '1', hotkey: 'c' })
  ],
  onChange: () => {
    if (game.phase !== 'playing' && String(settings.get('cont')) !== '1') run = null; // 끄면 다음 날은 처음 가게
    renderLobby(); pushState(true);
  }
});
settings.attach(socket);
settings.mount($('setBox'));
settings.mount($('setBoxOver'), { compact: true });
const boards = [createTutorialBoard({ mount: $('tutBox') }), createTutorialBoard({ mount: $('tutBoxOver') })];
for (const b of boards) b.attach(socket);
const practicing = new Map();
socket.on('tutorial', (d) => {
  const s = Number(d && d.slot);
  if (!s) return;
  if (d.done) practicing.delete(s); else practicing.set(s, String(d.title || ''));
  renderLobby();
});
let readyNow = new Set();
socket.on('ready_state', (st) => { readyNow = new Set(st && Array.isArray(st.ready) ? st.ready : []); renderLobby(); });
// ?difficulty= 는 공통 설정 모듈이 처음 값으로 이미 넣으므로 설정 값만 봅니다(대기실에서 D 로 바꾼 값과 하루가 어긋나지 않게)
const diffNow = () => settings.difficulty();
const dayLenNow = () => DAYSEC || (Number(settings.get('day')) || 4) * 60;
const contOn = () => String(settings.get('cont')) === '1';

// ================================================================
// 자리·상태
// ================================================================
const session = Date.now().toString(36);
let shiftSeq = 0;
const game = { phase: 'lobby', results: null, seed: 1, day: 1, diff: 'easy', dayLen: 240, startN: 1 };
let sim = null;
let run = null; // 이어서 영업: { carry, days, total, len }
const roster = new Map(); // slot → { slot, name, color, present, connected, bot }
const calibrated = new Set();
const joinedAt = new Map();
const input = {}; // slot → { x, y, at }
const lastMoveAt = new Map(); // slot → 마지막 move 시각
const practice = new Map(); // 대기실 연습: slot → 이동 상태
const SLOT_COLOR = (s) => PLAYER_COLORS[s] || '#ffffff';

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
  for (const P of roster.values()) if (!P.connected || P.bot) {
    if (!input[P.slot]?.key) input[P.slot] = null;
    lastMoveAt.delete(P.slot);
  }
  if (game.phase === 'playing' && sim) syncSimWorkers();
  syncPractice();
}
const lobbyList = () => [...roster.values()].filter((p) => p.present).sort((a, b) => a.slot - b.slot);
const workerOfSlot = (slot) => (sim ? sim.state.workers.find((w) => w.slot === slot && w.kind !== 'runner') : null);

// 놀이 중 폰이 들어오고 나갈 때: 봇 자리는 넘겨받고, 새 자리는 출근, 끊긴 자리는 자동
function syncSimWorkers() {
  for (const pl of serverPlayers) {
    if (pl.slot > MAX_PLAYERS) continue;
    const id = `p${pl.slot}`;
    const w = workerOfSlot(pl.slot);
    if (!w) {
      if (pl.connected) {
        sim.addWorker({ id, slot: pl.slot, kind: 'player' });
        view.ping(pl.slot);
        cueAll('{name} 님이 출근했어요', { name: pl.name || `${pl.slot}P` }, 'info');
        setTimeout(() => toast(t('{name} 합류', { name: roster.get(pl.slot)?.name || `${pl.slot}P` })), 700); // 이름이 온 뒤에
      }
    } else if (w.kind === 'bot' && pl.connected) {
      sim.takeOver(pl.slot, id);
      view.ping(pl.slot);
    }
  }
  // 재접속 명단에서 아예 빠진 자리도 자동으로 일합니다. 다시 끌어야 수동으로 바뀝니다.
  for (const w of sim.state.workers) if (w.kind === 'player' && !w.auto) {
    const p = roster.get(w.slot);
    if (!p?.connected || p.bot) sim.setAuto(w.id, true);
  }
}

// ---------- 입력 ----------
function onMove(d) {
  const s = Number(d && d.slot);
  if (!s) return;
  const now = performance.now();
  const prev = lastMoveAt.get(s) || 0;
  input[s] = { x: clamp(Number(d.x) || 0, -1, 1), y: clamp(Number(d.y) || 0, -1, 1), at: now };
  lastMoveAt.set(s, now);
  if (now - prev >= PING_GAP_MS) view.ping(s);
  if (sim && game.phase === 'playing') {
    const w = sim.state.workers.find((x) => x.slot === s && x.kind === 'player');
    if (w && w.auto) sim.setAuto(w.id, false);
  }
  if (game.phase !== 'playing' && !practice.has(s)) syncPractice();
}
function onStop(d) {
  const s = Number(d && d.slot);
  if (!s) return;
  input[s] = null;
  if (d && d.hidden && sim && game.phase === 'playing') {
    const w = sim.state.workers.find((x) => x.slot === s && x.kind === 'player');
    if (w) sim.setAuto(w.id, true);
  }
}
// 키보드(시험): 화살표로 첫 사람 자리(없으면 1번)를 움직입니다. WASD 는 안 씀(D 는 난이도).
const keys = new Set();
function keySlot() {
  const human = lobbyList().find((p) => !p.bot && p.connected);
  return human ? human.slot : 1;
}
function keyInput() {
  const x = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
  const y = (keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0);
  const s = keySlot();
  if (x || y) { const r = Math.hypot(x, y); input[s] = { x: x / r, y: y / r, at: performance.now() + 1e9, key: true }; }
  else if (input[s] && input[s].key) input[s] = null;
}

// ================================================================
// 대기실 연습: 들어온 폰마다 출발 자리에 일꾼이 서고 stepMovement 로만 걷습니다(돈·손님·시계 없음)
// ================================================================
function syncPractice() {
  if (game.phase === 'playing') { practice.clear(); return; }
  const want = new Set(lobbyList().filter((p) => !p.bot && p.connected).map((p) => p.slot));
  for (const s of [...practice.keys()]) if (!want.has(s)) practice.delete(s);
  for (const s of want) {
    if (practice.has(s)) continue;
    const [x, z] = SPAWNS[(s - 1) % SPAWNS.length];
    practice.set(s, { id: `p${s}`, slot: s, x, z, px: x, pz: z, vx: 0, vz: 0, pushX: 0, pushZ: 0, speed: CFG.SPEEDS[0], heading: 0, color: SLOT_COLOR(s) });
    view.ping(s);
  }
}
let practiceAcc = 0;
function stepPractice(rdt) {
  if (!practice.size) return;
  practiceAcc += Math.min(0.1, rdt);
  const n = Math.max(1, lobbyList().length);
  const layout = staticLayout(new Set(openAtStart(n)));
  const list = [...practice.values()];
  const now = performance.now();
  while (practiceAcc >= DT) {
    practiceAcc -= DT;
    const inputs = {};
    for (const w of list) { const i = input[w.slot]; if (i && now - i.at <= STALE_MS) inputs[w.id] = { x: i.x, y: i.y }; }
    stepMovement(list, inputs, layout, DT);
  }
}
const practicingMove = (s) => performance.now() - (lastMoveAt.get(s) || 0) < 1500;

// ================================================================
// 하루 시작·끝
// ================================================================
function startGame() {
  if (game.phase === 'playing') return;
  const list = lobbyList().filter((p) => p.present);
  const phones = list.filter((p) => !p.bot);
  if (!phones.some((p) => p.connected) && !list.some((p) => p.bot)) { toast(t('폰을 먼저 연결해 주세요. QR을 찍고 들어오면 자리가 생겨요.')); return; }
  audio();
  settings.lock(true);
  for (const b of boards) b.hide(true);
  const workers = list.map((P) => (P.bot ? { id: `b${P.slot}`, slot: P.slot, kind: 'bot', profile: CLUMSY ? 'clumsy' : 'normal' } : { id: `p${P.slot}`, slot: P.slot, kind: 'player' }));
  game.diff = diffNow();
  game.dayLen = dayLenNow();
  game.seed = params.get('seed') ? Number(params.get('seed')) >>> 0 : BOTS ? 1 : (Date.now() >>> 0);
  if (run && (!contOn() || run.len !== game.dayLen)) run = null;
  const carry = run ? run.carry : null;
  sim = createSim({ seed: game.seed, dayLength: game.dayLen, difficulty: game.diff, workers, carry });
  for (const P of phones) if (!P.connected) { const w = workerOfSlot(P.slot); if (w) sim.setAuto(w.id, true); }
  game.day = sim.state.day;
  game.shift = session + '-' + ++shiftSeq;
  game.startN = sim.state.n0;
  game.phase = 'playing'; game.results = null;
  hud.reset();
  hints.clear(); haptic.clear(); wrongAt.clear(); flashes.wrong.clear(); flashes.max.clear();
  arrow.reset();
  for (const k of Object.keys(input)) if (!input[k] || !input[k].key) input[k] = null;
  practice.clear();
  view.beginDay(sim);
  for (const P of list) view.ping(P.slot);
  acc = 0;
  $('lobby').classList.add('hidden');
  $('over').classList.add('hidden');
  $('hud').classList.remove('hidden');
  sfx.dayStart();
  showBanner(game.day > 1 ? t('{d}일째 영업', { d: game.day }) : 'BURGER CREW', t('문을 열었어요'));
  pushState(true);
}

function assignTitles(crew) {
  const keyVal = (w, k) => {
    const s = w.stats;
    if (k === 'busy') return game.dayLen - s.idleT;
    if (k === 'firstSale') return s.firstSale ? 1 : 0;
    return s[k] || 0;
  };
  const scores = new Map();
  for (const w of crew) {
    const list = TITLES.map(([title, k]) => {
      const avg = crew.reduce((a, x) => a + keyVal(x, k), 0) / crew.length;
      const v = keyVal(w, k);
      let sc = k === 'firstSale' ? (v ? 2 : 0) : avg > 0 ? v / avg : 0;
      if (v <= 0) sc = 0;
      return { title, sc };
    }).sort((a, b) => b.sc - a.sc);
    scores.set(w, list);
  }
  const taken = new Set();
  const out = new Map();
  const order = [...crew].sort((a, b) => scores.get(b)[0].sc - scores.get(a)[0].sc || a.slot - b.slot);
  for (const w of order) {
    const pick = scores.get(w).find((x) => x.sc > 0 && !taken.has(x.title));
    const title = pick ? pick.title : FALLBACK_TITLE;
    if (pick) taken.add(title);
    out.set(w.slot, title);
  }
  return out;
}

function loadBest() { try { return JSON.parse(localStorage.getItem('pcg-burger-best')) || {}; } catch (e) { return {}; } }
function saveBest(b) { try { localStorage.setItem('pcg-burger-best', JSON.stringify(b)); } catch (e) { /* 저장소 막힘 */ } }

// 결과 화면이 화면보다 길면(8명 카드 + 설정 줄, 1280×720 등) 위 가운데를 기준으로 줄여서 다 보이게
function fitOver() {
  const o = document.querySelector('#over .over');
  if (!o || $('over').classList.contains('hidden')) return;
  o.style.transform = ''; o.style.alignSelf = '';
  // 위 76 px 은 '모두 준비' 띠 자리(#over padding-top), 아래 16 px
  const k = Math.min(1, (innerHeight - 92) / Math.max(1, o.offsetHeight), (innerWidth - 32) / Math.max(1, o.offsetWidth));
  o.style.transformOrigin = 'top center';
  o.style.transform = k < 0.999 ? `scale(${k.toFixed(3)})` : '';
  o.style.alignSelf = k < 0.999 ? 'start' : ''; // 줄일 때는 위에 붙여야 위쪽이 화면 밖으로 안 나감
}
addEventListener('resize', fitOver);

const DROP_NOTE = '남은 돈 {n}은 다음 날로 넘어가지 않아요';
function showResults() {
  if (game.phase !== 'playing' || !sim) return;
  game.phase = 'over';
  const S = sim.state;
  const s = sim.summary();
  const crew = S.workers.filter((w) => w.kind !== 'runner').sort((a, b) => a.slot - b.slot);
  const titles = assignTitles(crew);
  game.results = {};
  // 기록(첫날만 첫날 기록과 비교, 이어서 영업은 연속 기록)
  const best = loadBest();
  best.day1 = best.day1 || {}; best.run = best.run || {};
  const lenKey = String(Math.round(game.dayLen / 60));
  let rec = '';
  if (game.day === 1) {
    const b = best.day1[lenKey];
    if (s.sales <= 0) rec = b ? t('최고 기록 {best}', { best: b.sales }) : ''; // 매출 0 은 기록이 아님
    else if (!b || s.sales > b.sales) { best.day1[lenKey] = { sales: s.sales, stars: s.stars, served: s.served, players: crew.length, at: Date.now() }; rec = t('새 기록!'); }
    else rec = t('최고 기록 {best}', { best: b.sales });
  }
  if (contOn()) {
    const prevTotal = run && run.len === game.dayLen ? run.total : 0;
    const total = prevTotal + s.sales;
    run = { carry: sim.carryOut(), days: game.day, total, len: game.dayLen };
    const b = best.run[lenKey];
    if (game.day > 1) {
      // 매출이 하나도 없던 달리기는 기록이 아님(첫날 기록과 같은 규칙, 리뷰 2: '최고 연속 영업 3일 · 0')
      if (total > 0 && (!b || game.day > b.days || (game.day === b.days && total > b.total))) best.run[lenKey] = { days: game.day, total, at: Date.now() };
      const r = best.run[lenKey];
      rec = r ? t('최고 연속 영업 {days}일 · {total}', { days: r.days, total: r.total }) : '';
    }
  } else run = null;
  saveBest(best);
  // 이어서 영업: 다음 날로 넘어가는 지갑에는 상한이 있음(아직 안 산 것 중 가장 비싼 값). 넘지 못한 돈은 결과 화면과 폰에 한 줄로 알림(리뷰 2)
  const dropped = run && run.carry ? Math.max(0, Math.floor(run.carry.dropped || 0)) : 0;

  $('overTitle').textContent = game.day > 1 ? t('{d}일째 영업 끝!', { d: game.day }) : t('영업 끝!');
  $('oSales').textContent = t('매출 {sales}', { sales: s.sales });
  $('oSold').textContent = t('버거 {n} · 감자튀김 {f} · 콜라 {d}', { n: s.served, f: S.kitchen.fries.sold, d: S.kitchen.drink.sold });
  $('oCust').textContent = t('손님 {a}명 · 놓친 손님 {b}명 · 평판 {r}', { a: s.servedCustomers, b: s.lost, r: S.reputation });
  $('oRec').textContent = rec;
  const stars = [...$('oStars').children];
  stars.forEach((i) => i.classList.remove('on'));
  stars.forEach((i, k) => { if (k < s.stars) setTimeout(() => { i.classList.add('on'); sfx.ding(k); }, 500 + k * 350); });
  setTimeout(() => { if (s.stars >= 2) sfx.fanfare(); else sfx.sting(); }, 600 + s.stars * 350);

  const box = $('cards');
  box.innerHTML = '';
  const maxOf = (k) => Math.max(1, ...crew.map((w) => w.stats[k] || 0));
  const mx = { served: maxOf('served'), counter: maxOf('counter'), cash: maxOf('cash'), spent: maxOf('spent') };
  crew.forEach((w, k) => {
    const st = w.stats;
    const P = roster.get(w.slot) || { name: `${w.slot}P`, color: SLOT_COLOR(w.slot) };
    const mine = { patties: st.patties, burgers: st.burgers, served: st.served, counter: st.counter, cash: Math.round(st.cash), spent: Math.round(st.spent) };
    const title = titles.get(w.slot) || FALLBACK_TITLE;
    const r = { text: '별 {n}개', vars: { n: s.stars }, stars: s.stars, sales: s.sales, served: s.served, mine, title }; // 폰으로 가는 글은 한국어 원문
    if (dropped > 0) { r.note = DROP_NOTE; r.noteVars = { n: dropped }; }
    game.results[w.slot] = r;
    const card = el('div', 'card');
    card.style.setProperty('--c', P.color || SLOT_COLOR(w.slot));
    card.style.animationDelay = `${0.15 + k * 0.07}s`;
    const row = (label, v, m) => `<div class="row"><span>${label}</span><span class="bar"><i style="width:${Math.round((100 * v) / m)}%"></i></span><b data-i18n="off">${v}</b></div>`;
    card.innerHTML = `<div class="ch"><b>${P.name || `${w.slot}P`}</b>${w.kind === 'bot' ? '<small>BOT</small>' : ''}</div><div class="tt">${title}</div>` +
      row('배달한 버거', mine.served, mx.served) + row('받은 손님', mine.counter, mx.counter) + row('주운 돈', mine.cash, mx.cash) + row('쓴 돈', mine.spent, mx.spent);
    box.appendChild(card);
    if (w.kind === 'player') {
      send('result', r, w.slot);
      sendHaptic(socket, w.slot, s.stars >= 2 ? 'perfect' : 'good', 1);
    }
  });
  $('again').textContent = contOn()
    ? (sim.shopComplete() ? t('가게를 다 꾸몄어요! 큰 화면에서 시작하면 {d}일째, 이어서 영업을 끄면 새 가게예요', { d: game.day + 1 }) : t('큰 화면에서 {d}일째 영업을 시작해요', { d: game.day + 1 }))
    : t('큰 화면에서 시작을 누르면 바로 시작해요');
  $('oDrop').textContent = dropped > 0 ? t(DROP_NOTE, { n: dropped }) : '';
  settings.lock(false);
  for (const b of boards) b.hide(false);
  $('over').classList.remove('hidden');
  fitOver();
  setTimeout(fitOver, 300);
  $('hud').classList.add('hidden');
  view.setMode('over');
  labels.clear();
  sfx.stopLoops();
  syncPractice();
  renderLobby();
  pushState(true);
}

function backToLobby(why) {
  game.phase = 'lobby';
  sim = null; run = null; game.results = null;
  settings.lock(false);
  for (const b of boards) b.hide(false);
  $('lobby').classList.remove('hidden');
  $('over').classList.add('hidden');
  $('hud').classList.add('hidden');
  view.setMode('lobby');
  labels.clear();
  $('vig').style.setProperty('--dusk', '0');
  sfx.stopLoops();
  syncPractice();
  if (why) toast(why);
  renderLobby();
  pushState(true);
}

// ================================================================
// 사건 → 소리·진동·문구·화살표
// ================================================================
const haptic = (() => {
  const lastTick = new Map(), cashAt = new Map();
  return {
    clear() { lastTick.clear(); cashAt.clear(); },
    tick(slot, now) { if (now - (lastTick.get(slot) || 0) >= 120) { lastTick.set(slot, now); sendHaptic(socket, slot, 'tick', 0.6); } },
    cash(slot, now) { const prev = cashAt.get(slot) || 0; cashAt.set(slot, now); if (now - prev > 400) sendHaptic(socket, slot, 'good', 0.8); },
    send(slot, kind, s = 1) { sendHaptic(socket, slot, kind, s); }
  };
})();
const isHuman = (slot) => { const w = workerOfSlot(slot); return Boolean(w && w.kind === 'player'); };
function cueAll(text, vars, kind = 'info') { send('cue', vars ? { text, vars, kind } : { text, kind }); }
const flashes = { max: new Map(), wrong: new Map() }; // worker id → 끝나는 시각
const wrongAt = new Map(); // slot → { at, kind }

function handleEvents(evts) {
  const now = performance.now();
  const S = sim.state;
  for (const e of evts) {
    switch (e.type) {
      case 'pick': case 'drop':
        if (e.slot && isHuman(e.slot)) haptic.tick(e.slot, now);
        break;
      case 'collect':
        hud.floatAdd(e.amount);
        if (e.slot && isHuman(e.slot)) haptic.cash(e.slot, now);
        break;
      case 'full':
        flashes.max.set(e.worker, now + 1000);
        if (e.slot && isHuman(e.slot)) haptic.send(e.slot, 'warn', 0.7);
        break;
      case 'wrong': {
        flashes.wrong.set(e.worker, now + 1000);
        const w = S.workers.find((x) => x.id === e.worker);
        wrongAt.set(e.slot, { at: S.t, kind: w ? w.carry.kind : null });
        if (e.slot && isHuman(e.slot)) haptic.send(e.slot, 'warn', 0.8);
        break;
      }
      case 'buy': {
        const text = BUY_CUE[e.upgrade] || '';
        if (text) { cueAll(text, null, 'buy'); toast(t(text)); }
        for (const s of e.slots || []) { if (isHuman(s)) haptic.send(s, 'success', 1); hud.chipBuy(s); }
        pushState(true);
        break;
      }
      case 'rush':
        if (e.which === 'lunch') { cueAll('점심 손님이 몰려와요', null, 'info'); toast(t('점심 손님이 몰려와요')); }
        else { cueAll('저녁 손님이 와요', null, 'info'); toast(t('저녁 손님이 와요')); }
        break;
      case 'helper': toast(t('배달 도우미가 합류했어요')); break;
      case 'special': {
        const label = SPECIALS[e.special].label;
        cueAll(label, null, 'info');
        toast(t(label));
        break;
      }
      case 'equipment': {
        const label = EQUIPMENT.find(device => device.id === e.id).cue;
        cueAll(label, null, 'buy');
        toast(t(label));
        break;
      }
      case 'last30': cueAll('30초 남았어요', null, 'warn'); toast(t('30초 남았어요'), 'warn'); break;
      case 'closing': cueAll('곧 문을 닫아요', null, 'warn'); toast(t('곧 문을 닫아요'), 'warn'); pushState(true); break;
      case 'staff': break;
      default: break;
    }
  }
  sfx.events(evts, S);
}

// ---------- 안내 화살표(첫 한 바퀴 + 그 뒤 살짝 밀어 주기)와 폰 안내 한 줄: guide.mjs(순수, Node 시험) ----------
const arrow = createArrow();
const hints = (() => { const H = createHints(); return { clear: () => H.clear(), get: (S, w) => H.get(S, w, wrongAt) }; })();

// ================================================================
// HUD
// ================================================================
const hud = (() => {
  let shownWallet = 0, lastWalletTxt = '', lastTime = '', lastLbl = '', lastOrders = '', lastSold = '', lastU = -1;
  const lit = [false, false, false];
  let chipEls = new Map();
  let floatAcc = 0, floatAt = 0, floatEl = null, floatSum = 0, floatLast = 0, lastMissed = -1;
  return {
    reset() {
      shownWallet = sim ? sim.state.wallet : 0; lastWalletTxt = ''; lit.fill(false);
      for (const tk of document.querySelectorAll('.meter .tick')) tk.classList.remove('lit');
      $('chips').innerHTML = ''; chipEls = new Map(); floatAcc = 0; floatEl = null; $('walletFloats').innerHTML = ''; lastMissed = -1;
      $('missedPill').classList.add('hidden');
    },
    floatAdd(v) { floatAcc += v; },
    chipBuy(slot) { const c = chipEls.get(slot); if (c) { c.d.classList.remove('buy'); void c.d.offsetWidth; c.d.classList.add('buy'); } },
    update(rdt) {
      if (!sim) return;
      const S = sim.state;
      shownWallet += (S.wallet - shownWallet) * Math.min(1, rdt / 0.08);
      if (Math.abs(S.wallet - shownWallet) < 0.5) shownWallet = S.wallet;
      const wt = String(Math.floor(shownWallet + 1e-6));
      if (wt !== lastWalletTxt) { $('walletN').textContent = wt; lastWalletTxt = wt; }
      const now = performance.now();
      if (now - kitchenAt >= 100) { kitchenAt = now; paintKitchen(kitchenView(S)); }
      // 돈 뭉치를 한 번에 줍는 동안에는 숫자 하나가 계속 올라감(+6, +12, +18). 0.7초 동안 새로 안 들어오면 떠오르며 사라짐
      if (floatAcc > 0 && now - floatAt > 90) {
        floatAt = now;
        if (!floatEl || now - floatLast > 700) {
          floatSum = 0;
          floatEl = el('i', '', '');
          $('walletFloats').appendChild(floatEl);
        }
        floatSum += floatAcc; floatAcc = 0; floatLast = now;
        floatEl.textContent = `+${Math.round(floatSum)}`;
        floatEl.classList.remove('tick'); void floatEl.offsetWidth; floatEl.classList.add('tick');
        const w = $('wallet'); w.classList.remove('bump'); void w.offsetWidth; w.classList.add('bump');
      }
      if (floatEl && now - floatLast > 700 && !floatEl.classList.contains('go')) {
        const f = floatEl; floatEl = null;
        f.classList.add('go'); setTimeout(() => f.remove(), 650);
      }
      const u = clamp(S.t / S.dayLength, 0, 1);
      if (Math.abs(u - lastU) > 0.002) { lastU = u; $('daybar').style.setProperty('--u', `${(u * 100).toFixed(1)}%`); }
      const left = Math.max(0, Math.ceil(S.dayLength - S.t));
      const tt = S.phase === 'open' ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : '0:00';
      if (tt !== lastTime) { $('dayTime').textContent = tt; lastTime = tt; $('dayTime').classList.toggle('last', S.phase === 'open' && left <= 30); }
      const lbl = S.phase === 'open' ? '영업 중' : '마감 중';
      if (lbl !== lastLbl) { $('dayLbl').textContent = t(lbl); $('dayLbl').classList.toggle('closing', lbl !== '영업 중'); lastLbl = lbl; }
      let owed = 0;
      for (const c of S.customers) if (c.state === 'queue' || c.state === 'overflow') owed += c.order - c.got;
      for (const c of S.drive.cars) if (c.state === 'drive' || c.state === 'wait') owed += c.order - c.got;
      const ot = t('주문 {n}개', { n: owed });
      if (ot !== lastOrders) { $('ordersTxt').textContent = ot; lastOrders = ot; $('ordersPill').classList.toggle('hot', owed > 10 * dem(sim.nAvg())); }
      const st = t('버거 {n}개', { n: S.servedBurgers });
      if (st !== lastSold) { $('soldTxt').textContent = st; lastSold = st; }
      // 놓친 손님(화나서 간 손님 + 문에서 돌아간 손님): 생길 때만 보이고 늘 때마다 살짝 튐
      if (S.lost !== lastMissed) {
        const mp = $('missedPill');
        mp.classList.toggle('hidden', S.lost <= 0);
        $('missedTxt').textContent = t('놓친 손님 {n}', { n: S.lost });
        if (lastMissed >= 0 && S.lost > lastMissed) { mp.classList.remove('bump'); void mp.offsetWidth; mp.classList.add('bump'); }
        lastMissed = S.lost;
      }
      // 저녁 쪽 가장자리 노을빛(.vig)
      const dk = clamp((u - 0.45) / 0.55, 0, 1);
      $('vig').style.setProperty('--dusk', (dk * dk * (3 - 2 * dk)).toFixed(3));
      const target = starTarget(S.dayLength, sim.nAvg(), S.difficulty, S.shopLevel);
      const ratio = target > 0 ? S.sales / target : 0;
      $('meterFill').style.width = `${Math.min(100, ratio * 100).toFixed(1)}%`;
      const ticks = document.querySelectorAll('.meter .tick');
      CFG.STARS.forEach((th, i) => { if (!lit[i] && ratio >= th) { lit[i] = true; ticks[i].classList.add('lit'); sfx.ding(i); } });
      // 아래 칩: 색 점, 이름, 든 것과 개수, 자동
      const crew = S.workers.filter((w) => w.kind !== 'runner').sort((a, b) => a.slot - b.slot);
      const seen = new Set();
      for (const w of crew) {
        seen.add(w.slot);
        let c = chipEls.get(w.slot);
        if (!c) {
          const P = roster.get(w.slot);
          const d = el('div', 'chip', `<i class="cd"></i><b>${P ? P.name : `${w.slot}P`}</b><span class="ci"></span><span class="ca hidden">자동</span>`);
          d.style.setProperty('--c', SLOT_COLOR(w.slot));
          $('chips').appendChild(d);
          c = { d, ci: d.querySelector('.ci'), ca: d.querySelector('.ca'), key: '' };
          chipEls.set(w.slot, c);
        }
        const nm = roster.get(w.slot)?.name, b = c.d.querySelector('b');
        if (nm && b.textContent !== nm) b.textContent = nm;
        const n = w.carry.owners.length;
        const key = `${w.carry.kind}|${n}|${w.auto}`;
        if (key !== c.key) {
          c.key = key;
          c.ci.innerHTML = w.carry.kind ? `${ICON[w.carry.kind]}<span data-i18n="off">${n}</span>` : '';
          c.ca.classList.toggle('hidden', !w.auto);
        }
      }
      for (const [s, c] of chipEls) if (!seen.has(s)) { c.d.remove(); chipEls.delete(s); }
    }
  };
})();

// ================================================================
// 떠 있는 표(발판 가격, 손님 말풍선, 이름표, MAX, 잘못 든 것, + 뭉치)
// ================================================================
const labels = (() => {
  const box = $('labels');
  const pool = new Map(); // key → { e, used, ... }
  function get(key, make) {
    let L = pool.get(key);
    if (!L) { L = make(); L.key = key; box.appendChild(L.e); pool.set(key, L); }
    L.used = true;
    return L;
  }
  function place(L, p, dy = 0, scale = 1) {
    if (!p || !p.visible) { if (L.vis !== false) { L.e.style.display = 'none'; L.vis = false; } return; }
    if (L.vis === false) { L.e.style.display = ''; L.vis = true; }
    const w = L.w || (L.w = L.e.offsetWidth), h = L.h || (L.h = L.e.offsetHeight);
    L.e.style.transform = `translate3d(${(p.x - w / 2).toFixed(1)}px, ${(p.y - h + dy).toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
  }
  const setText = (node, txt, L, k) => { if (L[k] !== txt) { L[k] = txt; node.textContent = txt; L.w = 0; } };
  return {
    clear() { for (const L of pool.values()) L.e.remove(); pool.clear(); },
    update() {
      for (const L of pool.values()) L.used = false;
      if (!sim || game.phase !== 'playing') { this.clear(); return; }
      const S = sim.state;
      const now = performance.now();
      // 발판: 이름(번역) + 남은 값(숫자만) + 진행 막대
      const padBoxes = [];
      const a0 = view.project(0, 0, 5.4), a1 = view.project(2.2, 0, 5.4);
      const padW = Math.max(70, Math.round(Math.abs(a1.x - a0.x) - 4));
      for (const p of S.pads) {
        const L = get(`pad:${p.id}`, () => {
          const e = el('div', 'lbl-pad', `<span class="pn"></span><span class="pp">${ICON.coin}<b data-i18n="off"></b></span><span class="bar"><i></i></span>`);
          return { e, pn: e.querySelector('.pn'), pb: e.querySelector('.pp b'), bar: e.querySelector('.bar i') };
        });
        setText(L.pn, t(UP[p.upgrade].name), L, 'nameT');
        const left = Math.max(0, Math.ceil(p.price - p.paid));
        setText(L.pb, String(left), L, 'priceT');
        const fr = p.price > 0 ? p.paid / p.price : 0;
        if (L.fr !== fr) { L.fr = fr; L.bar.style.width = `${(fr * 100).toFixed(1)}%`; }
        const poor = S.wallet + 1e-6 < p.price - p.paid;
        if (L.poor !== poor) { L.poor = poor; L.e.classList.toggle('poor', poor); L.e.classList.toggle('ok', !poor); }
        const rise = p.risingT > 0 ? 1 - p.risingT / CFG.RISE : 1;
        // 이름·가격표는 판 위(뒤쪽) 가장자리 밖에 세움(아이콘을 안 가리고, 아래 칩 띠와도 안 겹침). 폭은 앞줄 발판 간격(2.2 m)만큼만
        if (padW !== L.padW) { L.padW = padW; L.e.style.setProperty('--padw', `${padW}px`); L.w = 0; L.h = 0; }
        // 누가 발판 위·1 m 안에 서 있으면 이름만 흐리게(값은 그대로). 리뷰 2: 이름표가 발판 이름 위에 얹혀 '러너 3P' 로 읽혔음
        const near = S.workers.some((w) => w.kind !== 'runner' && Math.abs(w.x - p.x) < 1.65 && Math.abs(w.z - p.z) < 1.65);
        if (L.near !== near) { L.near = near; L.e.classList.toggle('near', near); }
        const pp = view.project(p.x, 0.02, p.z - 0.72);
        place(L, pp, 0, 0.6 + 0.4 * rise);
        if (pp && pp.visible && L.w) padBoxes.push({ x0: pp.x - L.w / 2, x1: pp.x + L.w / 2, y0: pp.y - L.h, y1: pp.y });
      }
      // 손님 말풍선: 남은 개수와 인내 고리. 줄 맨 앞 두 명과 단체 손님만 숫자를 보이고(겹치면 뒤 사람은 점), 그 뒤·넘침 자리 손님은 인내 고리 점만(리뷰 1)
      const bubs = [];
      for (const c of S.customers) {
        if (c.state !== 'queue' && c.state !== 'overflow') continue;
        const L = get(`c:${c.id}`, () => {
          const e = el('div', 'lbl-bub', `<span class="ring"><i>${ICON.burger}</i></span><b data-i18n="off"></b>${ticketSides(c)}`);
          e.classList.toggle('party', !!c.party);
          return { e, ring: e.querySelector('.ring'), b: e.querySelector('b') };
        });
        setText(L.b, `x${c.order - c.got}`, L, 'nT');
        const pr = c.tut && !S.firstSale ? 1 : clamp(c.patience / c.patienceMax, 0, 1);
        const pq = Math.round(pr * 50) / 50;
        if (L.pq !== pq) { L.pq = pq; L.ring.style.setProperty('--p', pq); L.e.classList.toggle('warn', pq < 0.4 && pq >= 0.2); L.e.classList.toggle('mad', pq < 0.2); }
        const head = c.state === 'queue' && (c.qi <= 1 || c.party) && !c.path.length;
        bubs.push({ L, p: view.headOf(`c${c.id}`), rank: head ? Math.min(1, c.qi) : 9 });
      }
      bubs.sort((a, b) => a.rank - b.rank);
      const taken = [];
      for (const B of bubs) {
        let dot = B.rank > 1 || !B.p;
        if (!dot) for (const r of taken) if (Math.abs(r.x - B.p.x) < 118 && Math.abs(r.y - B.p.y) < 30) { dot = true; break; }
        if (B.L.dot !== dot) { B.L.dot = dot; B.L.e.classList.toggle('bdot', dot); B.L.w = 0; B.L.h = 0; }
        if (!dot) taken.push(B.p);
        place(B.L, B.p, -2, dot ? 1 : 0.92);
      }
      for (const c of S.drive.cars) {
        if (c.state !== 'drive' && c.state !== 'wait') continue;
        const L = get(`car:${c.id}`, () => {
          const e = el('div', 'lbl-bub car', `<span class="ring"><i>${ICON.burger}</i></span><b data-i18n="off"></b>${ticketSides(c)}`);
          e.classList.toggle('party', !!c.party);
          return { e, ring: e.querySelector('.ring'), b: e.querySelector('b') };
        });
        setText(L.b, `x${c.order - c.got}`, L, 'nT');
        const pq = Math.round(clamp(c.patience / c.patienceMax, 0, 1) * 50) / 50;
        if (L.pq !== pq) { L.pq = pq; L.ring.style.setProperty('--p', pq); L.e.classList.toggle('warn', pq < 0.4 && pq >= 0.2); L.e.classList.toggle('mad', pq < 0.2); }
        place(L, view.project(c.x + 0.2, 2.2, c.z), 0, 1);
      }
      // 이름표(겹치면 아래 것을 색 점으로), MAX, 잘못 든 것
      const tags = [];
      const maxes = [];
      for (const w of S.workers) {
        if (w.kind === 'runner') continue;
        const p = view.headOf(`s${w.slot}`);
        if (!p) continue;
        const P = roster.get(w.slot);
        const L = get(`tag:${w.slot}`, () => {
          const e = el('div', 'lbl-tag', `<span data-i18n="off"></span><small class="hidden">자동</small>`);
          e.style.setProperty('--c', SLOT_COLOR(w.slot));
          return { e, nm: e.querySelector('span'), au: e.querySelector('small') };
        });
        setText(L.nm, P ? P.name : `${w.slot}P`, L, 'nmT');
        if (L.auto !== w.auto) { L.auto = w.auto; L.au.classList.toggle('hidden', !w.auto); L.w = 0; }
        const me = view.pinged(w.slot);
        if (L.me !== me) { L.me = me; L.e.classList.toggle('me', me); }
        tags.push({ L, p, w });
        const top = view.stackTopOf(`s${w.slot}`);
        if ((flashes.max.get(w.id) || 0) > now) {
          const M = get(`max:${w.slot}`, () => ({ e: el('div', 'lbl-max', 'MAX') }));
          M.e.setAttribute('data-i18n', 'off');
          maxes.push({ M, p: top ? view.project(top.x, top.y + 0.25, top.z) : p });
        }
        if ((flashes.wrong.get(w.id) || 0) > now) {
          const W = get(`wrong:${w.slot}`, () => ({ e: el('div', 'lbl-wrong', ICON.cross) }));
          place(W, p, -26, 1);
        }
      }
      // MAX 표끼리 겹치면 나중 것을 22 px 씩 위로(리뷰 1)
      const placedMax = [];
      for (const X of maxes) {
        if (!X.p) { place(X.M, X.p); continue; }
        const q = { x: X.p.x, y: X.p.y, visible: X.p.visible };
        for (let k = 0; k < 6; k++) { if (!placedMax.some((r) => Math.abs(r.x - q.x) < 50 && Math.abs(r.y - q.y) < 22)) break; q.y -= 22; }
        placedMax.push(q);
        place(X.M, q, 0, 1);
      }
      // 발판 이름·가격표와 겹치면 이름표를 그 위로 올림(같은 충돌 처리, 리뷰 2). 올린 자리로 이름표끼리 겹침을 봄
      for (const A of tags) {
        let dy = 0;
        const tw = (A.L.w || 40) / 2, th = A.L.h || 24;
        for (const b of padBoxes) if (A.p.x + tw > b.x0 && A.p.x - tw < b.x1 && A.p.y + dy > b.y0 && A.p.y + dy - th < b.y1) dy = b.y0 - A.p.y - 3;
        A.dy = dy; A.y = A.p.y + dy;
      }
      tags.sort((a, b) => b.y - a.y); // 아래(앞) 것부터
      for (let i = 0; i < tags.length; i++) {
        const A = tags[i];
        let hidden = false;
        for (let j = i + 1; j < tags.length; j++) {
          const B = tags[j];
          if (Math.abs(A.p.x - B.p.x) < 40 && Math.abs(A.y - B.y) < 20) { hidden = true; break; }
        }
        // 앞쪽(화면 아래) 것이 작아짐: 겹치면 위 것이 이름을 지킵니다
        const dotNow = hidden && !A.L.me;
        if (A.L.dot !== dotNow) { A.L.dot = dotNow; A.L.e.classList.toggle('dot', dotNow); A.L.w = 0; A.L.h = 0; }
        place(A.L, A.p, A.dy, 1);
      }
      // 돈 더미가 48 뭉치를 넘으면 + 배지
      for (const tb of ['C1', 'C2']) {
        const nB = S.cash[tb].bundles.length;
        if (nB <= 48) continue;
        const L = get(`plus:${tb}`, () => ({ e: el('div', 'lbl-plus', '') }));
        L.e.setAttribute('data-i18n', 'off');
        setText(L.e, `+${nB - 48}`, L, 'txt');
        const st = STATIONS[tb];
        place(L, view.project(st.x, st.top + 0.62, st.z), 0, 1);
      }
      for (const [k, L] of pool) if (!L.used) { L.e.remove(); pool.delete(k); }
    }
  };
})();

// ================================================================
// 대기실 그리기
// ================================================================
const slotEls = [];
function renderLobby() {
  const box = $('slots');
  if (!slotEls.length) {
    for (let s = 1; s <= MAX_PLAYERS; s++) {
      const d = el('div', 'slot', `<b>${s}P</b><small>비어 있음</small>`);
      d.style.setProperty('--c', SLOT_COLOR(s));
      box.appendChild(d);
      slotEls.push({ d, nm: d.querySelector('b'), sm: d.querySelector('small') });
    }
  }
  const list = lobbyList();
  for (let s = 1; s <= MAX_PLAYERS; s++) {
    const { d, nm, sm } = slotEls[s - 1];
    const P = list.find((p) => p.slot === s);
    const label = P ? P.name : `${s}P`;
    if (nm.textContent !== label) nm.textContent = label;
    let txt = '비어 있음';
    if (P) {
      if (P.bot) txt = 'BOT';
      else if (practicing.has(s) || practicingMove(s)) txt = '연습 중';
      else if (readyNow.has(s)) txt = '준비 완료';
      else if (calibrated.has(s)) txt = '자리 잡음';
      else txt = '연결됨';
    }
    d.classList.toggle('on', Boolean(P));
    d.classList.toggle('away', Boolean(P && !P.connected));
    d.classList.toggle('cal', Boolean(P && (calibrated.has(s) || P.bot)));
    d.classList.toggle('rdy', Boolean(P && !P.bot && readyNow.has(s)));
    d.classList.toggle('prac', Boolean(P && !P.bot && (practicing.has(s) || practicingMove(s))));
    if (sm.dataset.k !== txt) { sm.dataset.k = txt; sm.textContent = t(txt); }
  }
}

// ================================================================
// 폰에 상태 보내기
// ================================================================
function buildState() {
  // 놀이 중에는 중복되는 players 목록을 빼고 주방 재고를 공유합니다(폰은 자리 목록을 server 의 players 사건으로 받음)
  const base = game.phase === 'playing' ? { phase: game.phase, code: roomCode } : { phase: game.phase, code: roomCode, players: lobbyList().filter((p) => !p.bot).map((p) => ({ slot: p.slot, name: p.name, color: p.color, connected: p.connected })) };
  if (game.phase === 'over') return Object.assign(base, { results: game.results, day: game.day, settings: settings.forState() });
  if (game.phase !== 'playing' || !sim) return Object.assign(base, { settings: settings.forState() });
  const S = sim.state;
  const target = starTarget(S.dayLength, sim.nAvg(), S.difficulty, S.shopLevel);
  const p = {};
  for (const w of S.workers) {
    if (w.kind === 'runner') continue;
    p[w.slot] = { k: w.carry.kind, n: w.carry.owners.length, load: w.load, c: w.cap, h: hints.get(S, w), auto: w.auto };
  }
  return Object.assign(base, {
    closing: S.phase !== 'open', t: +S.t.toFixed(1), len: S.dayLength, wallet: Math.floor(S.wallet), sales: S.sales, served: S.servedBurgers,
    stars: +(target > 0 ? S.sales / target : 0).toFixed(2), day: S.day, shift: game.shift, p, kitchen: kitchenView(S), settings: settings.forState({ lite: true })
  });
}
let lastPush = 0, pushTimer = null;
function pushState(force) {
  const now = performance.now();
  if (!force && now - lastPush < 250) {
    if (!pushTimer) pushTimer = setTimeout(() => { pushTimer = null; pushState(true); }, 250 - (now - lastPush));
    return;
  }
  lastPush = now;
  send('game_state', buildState());
}

// ================================================================
// 배너·토스트
// ================================================================
let toastTm = null;
function toast(text, kind) {
  const m = $('toast');
  m.textContent = text;
  m.classList.toggle('warn', kind === 'warn');
  m.classList.add('on');
  clearTimeout(toastTm);
  toastTm = setTimeout(() => m.classList.remove('on'), 1800);
}
let bannerTm = null;
function showBanner(a, b) {
  const B = $('banner');
  B.querySelector('b').textContent = a;
  B.querySelector('span').textContent = b || '';
  B.classList.remove('on'); void B.offsetWidth; B.classList.add('on');
  clearTimeout(bannerTm);
  bannerTm = setTimeout(() => B.classList.remove('on'), 2200);
}

// ================================================================
// 주 루프: 고정 30 Hz 걸음(acc += min(0.1, 실제 dt) × FAST), 그림은 보간
// ================================================================
let acc = 0, last = performance.now(), slowT = 0, lobbyT = 0;
const perf = { tickMs: 0, frames: 0 };
function tick(now) {
  const t0 = performance.now();
  const rdt = Math.max(0, Math.min(0.1, (now - last) / 1000)); // 첫 프레임에 now 가 last 보다 앞설 수 있음(음수 dt 로 화살표가 번쩍)
  last = now;
  keyInput();
  if (game.phase === 'playing' && sim) {
    acc += rdt * FAST;
    let guard = 0;
    while (acc >= DT && sim.state.phase !== 'done' && guard++ < 60) {
      acc -= DT;
      const inputs = {};
      const nowMs = performance.now();
      for (const w of sim.state.workers) {
        if (w.kind !== 'player') continue;
        const i = input[w.slot];
        if (i && nowMs - i.at <= STALE_MS) inputs[w.id] = { x: i.x, y: i.y };
      }
      const evts = sim.step(inputs);
      if (evts.length) { view.onEvents(evts, sim.state); handleEvents(evts); }
    }
    if (sim.state.phase === 'done') { view.update(rdt, sim.state, 1); showResults(); }
    else {
      const S = sim.state;
      view.setArrow(arrow.target(S, rdt * FAST));
      view.update(rdt, S, clamp(acc / DT, 0, 1));
      hud.update(rdt);
      labels.update();
      slowT += rdt;
      if (slowT >= 0.25) { slowT = 0; pushState(true); }
    }
  } else {
    stepPractice(rdt);
    view.update(rdt, null, 1, [...practice.values()]);
    lobbyT += rdt;
    if (lobbyT > 0.5) { lobbyT = 0; renderLobby(); }
  }
  sfx.frame(game.phase === 'playing' && sim ? sim.state : null, rdt, game.phase === 'playing' && sim ? 'play' : game.phase === 'over' ? 'over' : 'lobby');
  view.render();
  perf.tickMs = perf.tickMs * 0.95 + (performance.now() - t0) * 0.05;
  perf.frames++;
  requestAnimationFrame(tick);
}

// ---------- 키보드 ----------
window.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { if (game.phase !== 'playing') startGame(); return; }
  if (e.key.startsWith('Arrow')) { keys.add(e.key); e.preventDefault(); }
});
window.addEventListener('keyup', (e) => { keys.delete(e.key); });
window.addEventListener('blur', () => keys.clear());

// ================================================================
// 시작
// ================================================================
syncRoster();
renderLobby();
view.setMode('lobby');
requestAnimationFrame(tick);
if (AUTOSTART && BOTS > 0) setTimeout(() => { if (!serverPlayers.length) startGame(); }, 1500);

window.__burger = {
  game, roster, view, settings, startGame, backToLobby, showResults, socket, perf,
  get sim() { return sim; },
  get fast() { return FAST; }, set fast(v) { FAST = clamp(Number(v) || 1, 1, 12); },
  testMove(slot, x, y) { input[slot] = { x, y, at: performance.now() + 1e9 }; lastMoveAt.set(slot, performance.now()); },
  testStop(slot) { input[slot] = null; },
  state: () => (sim ? sim.state : null),
  buildState
};
