// 탁구 큰 화면: 테이블 하나에서 A팀 대 B팀. 타이밍 판정, 위치 보정, CPU, 중계 화면 HUD, 소켓, 시험용 봇.
// 서버는 방과 이벤트만 중계하고 판정은 모두 여기서 합니다.
// 난이도(쉬움·보통·어려움)는 공통 settings 모듈이 들고, 경기 시작 때 TUNE 으로 바꿔 씁니다.
import * as THREE from 'three';
import { createScene } from './scene.js';
import { WIN_POINTS, TEAM, assignTeams, lane, bodyX, pickLead, serveSide, serverIndex, won, slowOver, slowTiming, timeScale } from './teams.mjs';
import { TABLE, BALL_R, SERVE, serveToss, serveTiming, clamp, fwdOf, rightOf, simulate, sampleFlight, flightEnd, aimShot, planContact, lateContactTime } from './physics.js';
import { createHud } from './hud.js';
import { sfx, audio } from './sfx.js';
import { createSettings, fields, DIFF_LABEL } from '/common/settings.js';
import { createTutorialBoard } from '/common/tutorial-board.js';
import { sendHaptic } from '/common/haptics.js';
import '/pingpong/i18n.js';
import { t, mountSwitcher } from '/common/i18n.js';
import { TRIGGER_DPS, positionMetres, trackedPosition, handAt, handZoneAt, reachQuality, validPose, faceHand, strokeSide } from './controls.mjs';

const GRACE_MS = 230; // 판정 창이 닫힌 뒤, 늦게 도착하는 스윙을 기다리는 실제 시간
// 난이도별 보정. 어려움 = 예전 그대로(판정 창 ±0.12초, 조준이 좌우를 정함, 실수 확률 그대로, CPU 그대로).
// 쉬움(기본)은 타점과 방향을 넉넉히 보정합니다. 보통은 예전 쉬움 정도로 봐주고, 포핸드/백핸드는 어느 쪽이든 인정합니다.
// 정확한 방향은 떨어지는 곳을 살짝만 옮깁니다.
//   window: 판정 창(경기 초, ±), perfect/good: 판정 글자 기준, lead: 타점 몇 초 전부터 링·'지금!'
//   assist: physics.aimShot 보정(nudge = 조준이 옮기는 비율, risk/pressure = 네트·아웃 확률 배율)
//   earlyFree: 창보다 이른 스윙은 헛스윙 대신 연습 스윙, replace: 공에 닿기 전 더 잘 맞춘 스윙으로 바꿈,
//   rescue: 늦게 휘둘러 공이 지나갔어도 칠 수 있던 마지막 순간에 맞힘,
//   hand: 반대 손(포핸드 공을 백핸드로)일 때 — soft 조금 약해짐(handQ 1 이면 그대로), strict 많이 약해짐
//   retoss: 서브 토스를 놓쳤을 때 실점 없이 다시 던질 수 있는 횟수
//   cpu: CPU 실수 확률·세기·회전
//   rally: 긴 랠리(쉬움·보통) — 한 점 안에서 from 번째 타구부터 한 번 칠 때마다 실수 확률이 per 씩 붙습니다(CPU 포함).
//     보정 덕에 둘 다 거의 다 넣으면 한 점이 끝나지 않아(봇끼리 90초에 158타·1점) 경기가 늘어지기 때문입니다. 어려움은 예전 그대로.
// 쉬움·보통은 폰의 알림을 보고 한 번 휘두르면 판정 안에 들어오도록 창이 열리기 0.12~0.14초 전에 알립니다.
// 창을 넓힐 때는 lead 도 같은 만큼 늘려 이 간격을 지킵니다(쉬움 0.4→0.44, 보통 0.3→0.33).
// 기울여서 좌우를 정하는 폰은 몸 위치를 잴 수 없으므로, 쉬움·보통은 몸이 공 쪽으로 일부 따라갑니다(controls.mjs 의 trackedPosition).
const TUNE = {
  easy: {
    window: 0.44, perfect: 0.09, good: 0.22, lead: 0.56,
    assist: { nudge: 0.05, risk: 0.05, pressure: 0.08 },
    earlyFree: true, replace: true, rescue: true, hand: 'soft', handQ: 1, retoss: 3, rally: { from: 8, per: 0.03 },
    cpu: { miss: 0.26, smashMiss: 0.45, heavyMiss: 0.2, smash: 0.1, q: [0.3, 0.75], power: [0.25, 0.6], spinAmt: [0.1, 0.4] }
  },
  normal: {
    window: 0.33, perfect: 0.07, good: 0.16, lead: 0.47,
    assist: { nudge: 0.1, risk: 0.12, pressure: 0.15 },
    earlyFree: true, replace: true, rescue: true, hand: 'soft', handQ: 1, retoss: 2, rally: { from: 8, per: 0.025 },
    cpu: { miss: 0.2, smashMiss: 0.4, heavyMiss: 0.16, smash: 0.2, q: [0.35, 0.8], power: [0.25, 0.65], spinAmt: [0.15, 0.5] }
  },
  hard: {
    window: 0.12, perfect: 0.03, good: 0.07, lead: 0.48,
    assist: null,
    earlyFree: false, replace: false, rescue: false, hand: 'strict', handQ: 0.55, retoss: 1, rally: null,
    cpu: { miss: 0.08, smashMiss: 0.3, heavyMiss: 0.12, smash: 0.5, q: [0.5, 0.95], power: [0.3, 0.8], spinAmt: [0.3, 0.9] }
  }
};
const HAND_KO = { fore: '포핸드', back: '백핸드' };
// 두 팀 모두 사람일 때 아무도 휘두르지 않은 점수가 이만큼 이어지면(둘 다 자리를 떴거나 연결이 끊김) 경기를 끝냅니다.
// 둘 다 서브를 못 치면 받는 쪽이 계속 점수를 얻어 듀스가 끝나지 않기 때문입니다.
const DEAD_POINTS = 4;
// 연결된 사람이 하나도 없으면 다음 서브를 미루고 기다리다가, 이 시간이 지나면 경기를 접습니다.
const EMPTY_WAIT_MS = 45000;
// 늦게 친 공의 타점이 이보다 낮아지지 않게 당깁니다(공 중심, 테이블 위 m).
// 서브는 이보다 낮으면 자기 코트에 먼저 튀게 칠 수 없고, 랠리는 테이블 판 높이 아래에서 치면 리턴이 판을 뚫습니다.
const LATE_MIN_H = { serve: SERVE.minH, rally: BALL_R + 0.03 };
const SLOT_COLORS = ['#ff5a5f', '#3ab4ff', '#ffc93c', '#5ee07a', '#c77dff', '#ff8fd1', '#3ee6d6', '#ff9b3d'];
const MAX_PLAYERS = SLOT_COLORS.length;
const SLOT_INFO = Object.fromEntries(SLOT_COLORS.map((color, i) => [i + 1, { name: `${i + 1}P`, color }]));
const CPU_COLOR = '#d7dde6';
const SPIN_LABEL = { top: '드라이브!', back: '커트', side: '사이드 스핀', smash: '스매시!', none: '' };
const REASON = {
  net: ['네트에 걸렸어요', '상대 공이 네트에 걸렸어요'],
  out: ['아웃', '상대 공이 아웃'],
  own: ['내 코트에 떨어졌어요', '상대 실수'],
  fault: ['서브 실수', '상대 서브 실수'],
  serveMiss: ['서브 실패', '상대 서브 실패'],
  missed: ['못 받았어요', '상대가 못 받았어요']
};

const $ = (id) => document.getElementById(id);
mountSwitcher($('langBox'), { reload: true, compact: true });
// CSS ::after 글자('연결 끊김')는 번역이 안 되므로 변수로 넘깁니다(언어를 바꾸면 페이지가 새로 열립니다).
document.documentElement.style.setProperty('--t-away', JSON.stringify(t('연결 끊김')));
document.title = t('탁구');
const params = new URLSearchParams(location.search);
const BOTS = clamp(parseInt(params.get('bots'), 10) || 0, 0, MAX_PLAYERS);
const AUTOSTART = params.has('autostart');
const BOT_WRONG = clamp(Number(params.get('botwrong')) || 0, 0, 1); // 시험: 봇이 반대 손으로 치는 비율
const num = (v, d) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : d);
const DBG_CAM = ((c) => ((c.length === 6 || c.length === 7) && c.every(Number.isFinite) ? c : null))((params.get('cam') || '').split(',').map(Number));

// 캔버스에 글자를 그리기 전에 글꼴을 기다립니다(최대 2초).
await Promise.race([
  Promise.all([document.fonts.load('400 64px Anton'), document.fonts.load('800 64px "Pretendard Variable"')]),
  new Promise((r) => setTimeout(r, 2000))
]).catch(() => {});
const view = createScene($('cv'));
const hud = createHud($('views'));

// ---------- 난이도(대기실에서 고르고, 이 화면 브라우저에 기억) ----------
const settings = createSettings({
  game: 'pingpong',
  fields: [fields.difficulty()],
  onChange: () => {
    renderLobby();
    pushState();
  }
});
settings.mount($('setBox'));
settings.mount($('setBoxOver'), { compact: true });
const board = createTutorialBoard({ mount: $('tutDock') });
// 연습 칸이 떠 있는 동안 대기실·결과 화면 아래를 그 높이만큼 비웁니다(칸이 글자를 가리지 않게).
function syncDock() {
  const h = board.el.hidden ? 0 : Math.ceil(board.el.getBoundingClientRect().height);
  document.body.classList.toggle('dock-on', h > 0);
  document.body.style.setProperty('--dock-h', `${h}px`);
}
new MutationObserver(syncDock).observe(board.el, { attributes: true, attributeFilter: ['hidden'], childList: true, subtree: true });
if (window.ResizeObserver) new ResizeObserver(syncDock).observe(board.el);
// 경기에 쓰는 값(시작할 때 정해서 경기 중에는 바뀌지 않음)
function applySettings() {
  game.diff = settings.difficulty();
  game.tune = TUNE[game.diff] || TUNE.easy;
}
// ================================================================
// 연결
// ================================================================
const socket = io({ transports: ['websocket', 'polling'], tryAllTransports: true });
let serverPlayers = [];
const rtts = [];
function displayRtt() {
  if (!rtts.length) return 40;
  const s = [...rtts].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}
setInterval(() => {
  if (!socket.connected) return;
  const t0 = performance.now();
  socket.timeout(2000).emit('ping_rtt', t0, (err) => {
    if (err) return;
    rtts.push(performance.now() - t0);
    if (rtts.length > 7) rtts.shift();
  });
}, 1500);
function send(event, data, slot) {
  if (!socket.connected) return;
  socket.emit('d2c', slot != null ? { event, slot, data } : { event, data });
}

socket.on('connect', () => {
  let saved = null;
  try { saved = sessionStorage.getItem('pcg-pingpong-room'); } catch (e) {}
  socket.emit('join', { role: 'display', game: 'pingpong', room: saved });
});
let hadRoom = false; // 이 페이지가 이미 방을 받은 적이 있는지(처음 받는 방은 언제나 새 방이라 fresh 입니다)
socket.on('room', async (r) => {
  try { sessionStorage.setItem('pcg-pingpong-room', r.code); } catch (e) {}
  serverPlayers = r.players || [];
  // 서버가 다시 떠서 방이 새로 만들어졌으면 폰들이 예전 자리 번호를 못 돌려받을 수 있어(들어온 순서대로 다시 배정)
  // 진행 중이던 경기는 이어 갈 수 없습니다. 대기실로 돌아갑니다(골프와 같음).
  // 처음 받는 방은 빼고 봅니다(?bots=N&autostart 는 방을 받기 전에 경기를 시작할 수 있습니다).
  if (r.fresh && hadRoom && game.phase !== 'lobby') backToLobby('서버가 다시 시작돼서 대기실로 돌아왔어요');
  hadRoom = true;
  $('code').textContent = r.code;
  $('codeLive').textContent = r.code;
  try {
    const res = await fetch(`/api/qr?room=${r.code}`).then((x) => x.json());
    $('qr').src = res.qr;
    $('qrLive').src = res.qr;
    $('url').textContent = res.url.replace(/^https?:\/\//, '');
    $('warn').classList.toggle('hidden', Boolean(res.secure));
  } catch (e) {}
  renderLobby();
  pushState();
});
socket.on('players', (p) => {
  const before = new Set(serverPlayers.map((x) => x.slot));
  serverPlayers = p.players || [];
  for (const pl of serverPlayers) if (!before.has(pl.slot)) {
    sfx.join();
    game.joined.push(pl.slot);
  }
  for (const slot of before) if (!serverPlayers.some((pl) => pl.slot === slot)) delete game.poses[slot];
  rosterChanged();
  for (const s of [...game.ready]) if (!serverPlayers.some((x) => x.slot === s)) game.ready.delete(s);
  renderLobby();
  pushState();
});
socket.on('display_replaced', () => $('replaced').classList.remove('hidden'));
settings.attach(socket);
board.attach(socket);
// 서버가 세는 준비 현황(누가 아직 준비 전인지 대기실 칸에 보여 줍니다)
let readyState = null;
socket.on('ready_state', (st) => {
  readyState = st && Array.isArray(st.ready) ? st : null;
  renderLobby();
});
// 연습(튜토리얼) 소식이 오면 칸의 '연습 중' 표시를 바꿉니다(판이 먼저 그려지도록 한 박자 뒤).
socket.on('tutorial', () => setTimeout(renderLobby, 30));
socket.on('start_game', () => startGame());
socket.on('swing', (d) => {
  // 이전 컨트롤러의 고정 세기 버튼 입력은 받지 않습니다.
  if (Number.isFinite(d?.rotPeak) && d.rotPeak >= TRIGGER_DPS.easy) onSwing(d, false);
});
socket.on('pose', (d) => onPose(d));
socket.on('calibrate', (d) => onCalibrate(d));

// 대기실 참가자: 폰(서버 자리) + ?bots=N 시험용 봇(빈 자리부터 채움)
function lobbyPlayers() {
  const list = serverPlayers.map((p) => ({ ...p, bot: false }));
  let need = BOTS;
  for (let s = 1; s <= MAX_PLAYERS && need > 0; s++) {
    if (list.some((p) => p.slot === s)) continue;
    list.push({ slot: s, name: SLOT_INFO[s].name, color: SLOT_INFO[s].color, connected: true, bot: true });
    need -= 1;
  }
  return list.sort((a, b) => a.slot - b.slot);
}
function playerInfo(slot) {
  return serverPlayers.find((p) => p.slot === slot) || { slot, ...SLOT_INFO[slot], connected: false };
}

// ================================================================
// 경기 상태
// ================================================================
const game = {
  phase: 'lobby', // lobby | playing | over
  matches: [], // 테이블은 하나입니다(대기실에서는 시연 경기)
  teamOf: {}, // slot -> 0(A팀) | 1(B팀)
  joined: [], // 방금 들어와 '합류' 알림을 띄울 자리
  poses: {}, // slot -> { s, fc, hand, dominantHand, position }
  ready: new Set(), // 준비(기준 맞춤)를 누른 자리
  overAt: 0,
  log: [], // 최근 득점 기록(디버그)
  diff: 'normal', // 이번 경기 난이도(시작할 때 settings 에서 가져옴)
  tune: TUNE.normal,
  stats: {} // slot -> { hits, perfect, miss, wrongHand, assisted } 결과 화면·시험용
};
applySettings();

// 이름은 폰에서 적은 것(없으면 '3P'). 화면에는 10글자까지만 씁니다. 라켓 손잡이 배지는 좁아서 자리 이름(badge)을 씁니다.
const shortName = (name) => { const c = [...String(name).trim()]; return c.length > 10 ? `${c.slice(0, 9).join('')}…` : c.join(''); };
const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const human = (p) => ({ kind: 'human', slot: p.slot, badge: p.slotName || `${p.slot}P`, name: shortName(p.name), color: p.color, bot: Boolean(p.bot), key: `p${p.slot}` });
const cpu = (key, color = CPU_COLOR) => ({ kind: 'cpu', slot: null, name: 'CPU', color, bot: false, key });

function newMatch(sides, demo) {
  const m = {
    sides, demo, // sides[팀] = 지금 테이블에 선 사람(또는 CPU) 목록
    pads: {}, // key -> 라켓 움직임
    score: [0, 0], first: demo ? Math.round(Math.random()) : 0,
    state: 'intro', waitReal: performance.now() + (demo ? 900 : 2400),
    clock: { gt: 0, hist: [], scale: 1 },
    slow: !demo, hitTotal: 0, emptySince: 0,
    flight: null, evIdx: 0, rally: null, plan: null, retoss: 0, toss0: null, server: 0, serverKey: null,
    winner: null, lastShot: null, announced: false,
    swung: false, deadRun: 0, abandoned: false
  };
  syncPads(m);
  prepareServe(m);
  return m;
}

const sideOf = (m, key) => (m.sides[0].some((x) => x.key === key) ? 0 : 1);
const memberOf = (m, key) => m.sides[0].find((x) => x.key === key) || m.sides[1].find((x) => x.key === key) || null;
function humanBySlot(slot) {
  const m = game.matches[0];
  if (!m || m.demo) return null;
  for (const side of [0, 1]) {
    const pl = m.sides[side].find((x) => x.kind === 'human' && x.slot === slot);
    if (pl) return { m, side, pl };
  }
  return null;
}

// ---------- 라켓 자리 ----------
// 같은 편이 여럿이면 자리(lane)를 나눠 서므로, 손·거리 판정에 쓰는 몸 위치도 그 자리를 기준으로 바꿉니다.
function spot(m, pl) {
  const side = sideOf(m, pl.key);
  const i = Math.max(0, m.sides[side].findIndex((x) => x.key === pl.key));
  return { side, i, n: m.sides[side].length };
}
function bodyPosition(m, pl) {
  const position = controlFor(pl).position;
  const { i, n } = spot(m, pl);
  return n > 1 ? bodyX(i, n, position) / 0.9 : position;
}
function homeX(m, pl) {
  const { side, i, n } = spot(m, pl);
  return bodyX(i, n, controlFor(pl).position) * rightOf(side);
}
function homePos(side, i, n) {
  const l = lane(i, n);
  return [rightOf(side) * l.x, TABLE.y + 0.36, -fwdOf(side) * (TABLE.halfL + l.back)];
}
function syncPads(m) {
  const keep = new Set();
  for (const side of [0, 1]) {
    m.sides[side].forEach((pl, i) => {
      keep.add(pl.key);
      if (!m.pads[pl.key] || m.pads[pl.key].side !== side) m.pads[pl.key] = newPad(side, i, m.sides[side].length);
    });
  }
  for (const k of Object.keys(m.pads)) if (!keep.has(k)) delete m.pads[k];
}

// ---------- 팀과 참가 ----------
// 연결된 사람끼리 팀을 맞춥니다. 끊긴 사람은 예전 팀을 그대로 갖고 돌아옵니다.
function refreshTeams(rebalance) {
  const list = lobbyPlayers();
  const next = assignTeams(game.teamOf, list.filter((p) => p.connected).map((p) => p.slot), { rebalance });
  for (const p of list) if (!p.connected && game.teamOf[p.slot] != null) next[p.slot] = game.teamOf[p.slot];
  game.teamOf = next;
}
const teamHumans = (side) => lobbyPlayers().filter((p) => p.connected && game.teamOf[p.slot] === side);
// 테이블에 선 사람을 명단에 맞춥니다. 사람이 없는 팀은 CPU 가 섭니다.
// boundary 가 아니면(공이 살아 있으면) CPU 는 이번 점수가 끝날 때까지 남고, 새 사람은 바로 옆에 섭니다.
function syncMembers(m, boundary) {
  if (m.demo) return;
  for (const side of [0, 1]) {
    const old = m.sides[side];
    // 경기 중에 이름을 바꿔도 따라갑니다.
    const list = teamHumans(side).map((p) => Object.assign(old.find((x) => x.kind === 'human' && x.slot === p.slot) || human(p), { name: shortName(p.name), bot: Boolean(p.bot) }));
    const bot = old.find((x) => x.kind === 'cpu');
    if (!list.length) list.push(bot || cpu(`cpu${TEAM[side].id}`));
    else if (bot && !boundary) list.push(bot);
    m.sides[side] = list;
  }
  syncPads(m);
  syncTable();
}
function rosterChanged() {
  // 대기실에서는 바로 인원을 맞추고, 경기 중에는 점수 사이에만 옮깁니다. 결과 화면에서는 옮기지 않습니다(승패 표시가 뒤집힘).
  refreshTeams(game.phase === 'lobby');
  const joined = game.joined.splice(0);
  const m = game.matches[0];
  if (game.phase !== 'playing' || !m || m.demo || m.state === 'over') return;
  const boundary = m.state === 'intro' || m.state === 'point';
  syncMembers(m, boundary);
  // 이름은 들어온 직후에 따로 도착하므로, 알림은 잠깐 뒤에 그때 이름으로 띄웁니다.
  for (const slot of joined) setTimeout(() => {
    const ent = game.phase === 'playing' ? humanBySlot(slot) : null;
    if (ent) hud.join(t('{name} 합류 · {team}', { name: ent.pl.name, team: t(TEAM[ent.side].name) }), TEAM[ent.side].color);
  }, 600);
  repairPlan(m);
}
// 선수가 들고 나서 지금 점수의 서브·타점 계획이 어긋나면 고칩니다.
function repairPlan(m) {
  if (m.state === 'intro') {
    prepareServe(m);
    return;
  }
  if (m.state === 'toss' && !m.sides[m.server].some((x) => x.key === m.serverKey)) {
    m.state = 'intro';
    m.waitReal = performance.now() + 900;
    prepareServe(m);
    return;
  }
  const p = m.plan;
  if (!p || p.decided) return;
  const on = new Set(m.sides[p.side].map((x) => x.key));
  if (p.swing && !on.has(p.swing.key)) p.swing = null;
  if (p.kind === 'serve') return;
  const next = [...on].filter((k) => !p.eligible.has(k) && memberOf(m, k).kind === 'human');
  if (on.has(p.lead) && !next.length && [...p.eligible].every((k) => on.has(k))) return;
  const swing = p.swing;
  // CPU 가 맡은 공은 그대로 CPU 가 칩니다(새로 온 사람은 다음 공부터).
  if (p.cpu && on.has(p.lead)) return;
  setPlan(m, p.side, p, p.kind, p.info);
  m.plan.swing = swing;
}
// 실제 시각과 테이블 시각 사이를 보간해 늦게 도착한 폰 스윙을 원래 프레임에 적용합니다.
// 긴 프레임은 tick()에서 최대 50ms로 제한하므로 시각 기록은 유지합니다.
function toGame(m, realMs) {
  const h = m.clock.hist;
  if (!h.length) return m.clock.gt;
  const last = h[h.length - 1];
  if (realMs >= last[0]) return last[1] + ((realMs - last[0]) / 1000) * m.clock.scale;
  if (realMs <= h[0][0]) return h[0][1] - ((h[0][0] - realMs) / 1000) * m.clock.scale;
  let lo = 0;
  let hi = h.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (h[mid][0] <= realMs) lo = mid;
    else hi = mid;
  }
  const a = h[lo];
  const b = h[hi];
  const f = (realMs - a[0]) / Math.max(1e-6, b[0] - a[0]);
  return a[1] + (b[1] - a[1]) * f;
}

// ---------- 서브 ----------
function prepareServe(m) {
  m.server = serveSide(m.score, m.first);
  const s = m.server;
  const list = m.sides[s];
  const pl = list[serverIndex(m.score, list.length)];
  m.serverKey = pl.key;
  const lat = (0.1 + Math.random() * 0.22) * strokeSide('fore', controlFor(pl).dominantHand);
  // 서브하는 사람의 자리에서 띄웁니다. 너무 끝에서 띄우면 서브 길이 없어 안쪽으로 당깁니다.
  const { i, n } = spot(m, pl);
  const x = n > 1 ? clamp(lane(i, n).x * 0.6 + lat * 0.5, -0.45, 0.45) : lat;
  m.toss0 = [rightOf(s) * x, TABLE.y + 0.1, -fwdOf(s) * (TABLE.halfL + 0.08)];
  m.flight = m.flight && m.clock.gt < flightEnd(m.flight) ? m.flight : null;
  m.rally = null;
  m.plan = null;
  m.swung = false; // 이번 점수 동안 사람이 한 번이라도 휘둘렀는지
  m.rallyHits = 0; // 이번 점수의 타구 수(서브 포함)
}
function startToss(m) {
  const s = m.server;
  const toss = serveToss(m.toss0, m.clock.gt);
  m.flight = toss.flight;
  m.evIdx = m.flight.events.length; // 토스는 규칙 판정 대상이 아님
  m.state = 'toss';
  m.rally = null;
  setPlan(m, s, toss, 'serve', {});
  if (!m.demo) {
    const pl = memberOf(m, m.serverKey);
    if (pl.kind === 'human') hud.note(t(m.retoss ? '{name} 다시 토스해요' : '{name} 서브', { name: pl.name }), 1600);
  }
}

// ---------- 타점 계획 ----------
// 받는 팀 누구든 칠 수 있습니다(서브는 서브 차례인 사람만). 공에 가장 가까운 라켓(lead)이 다가갑니다.
function setPlan(m, side, plan, kind, info) {
  const list = m.sides[side].filter((x) => kind !== 'serve' || x.key === m.serverKey);
  const humans = list.filter((x) => x.kind === 'human');
  const able = humans.length ? humans : list;
  const lead = pickLead(plan.p[0], able.map((x) => ({ key: x.key, x: homeX(m, x) })));
  const pl = memberOf(m, lead);
  const base = slowTiming(kind === 'serve' ? serveTiming(game.tune) : game.tune, m.slow);
  const p = {
    timing: { ...(kind === 'serve' ? serveTiming(game.tune) : game.tune), ...base },
    side, t: plan.t, p: plan.p, apexH: plan.apexH || 0, kind, info, decided: false, swing: null, cued: false, cues: {}, closeReal: null,
    eligible: new Set(able.map((x) => x.key)), lead,
    human: humans.length > 0, cpu: !humans.length, botAt: null, botSwing: null, cpuSwing: null, cpuMiss: false
  };
  // 칠 손: 탁구채가 기다리는 쪽(공이 몸 왼쪽이면 백핸드). 가운데 근처 공은 어느 손이든 됩니다.
  p.hand = handFor(m, side, p.p, pl);
  p.zone = handZone(m, side, p.p, pl);
  if (pl.bot) {
    // 봇: 좋은 타이밍(가끔 실수)과 무작위 스핀으로 폰과 같은 길(onSwing)을 탑니다.
    // ?botwrong=0.3 이면 그 비율만큼 반대 손으로 칩니다(손 판정 시험용).
    const r = Math.random();
    const err = r < 0.07 ? (Math.random() < 0.5 ? -1 : 1) * (0.13 + Math.random() * 0.08) : clamp(gauss() * 0.055, -0.115, 0.115);
    p.botAt = plan.t + err;
    p.botSwing = randomSwing(kind === 'serve', p);
    p.botSwing.hand = Math.random() < BOT_WRONG ? (p.hand === 'fore' ? 'back' : 'fore') : p.hand;
  }
  // 받기 어려운 공(스매시·강한 회전)은 사람도 실수 위험이 조금 늘어납니다(쉬움·보통은 aimShot 이 줄여 줌).
  const heavyIn = info.w ? Math.hypot(info.w[0], info.w[1], info.w[2]) > 430 : false;
  p.pressure = (info.smash ? 0.08 : 0) + (heavyIn ? 0.03 : 0);
  if (p.cpu) {
    // CPU 세기는 난이도를 따릅니다(어려움 = 예전 CPU). 대기실 시연 경기는 예전 그대로.
    const C = (m.demo ? TUNE.hard : game.tune).cpu;
    p.cpuMiss = kind !== 'serve' && Math.random() < C.miss + (info.smash ? C.smashMiss : 0) + (heavyIn ? C.heavyMiss : 0);
    p.cpuSwing = cpuSwing(m, p, C);
  }
  m.plan = p;
}
function gauss() {
  return (Math.random() + Math.random() + Math.random() + Math.random() - 2) / 0.577;
}
function randomSwing(serve, p) {
  const r = Math.random();
  const spin = r < 0.32 ? 'top' : r < 0.52 ? 'back' : r < 0.68 ? 'side' : 'none';
  const high = (p.apexH || 0) >= 0.24;
  return {
    power: high && Math.random() < 0.6 ? 0.9 + Math.random() * 0.1 : serve ? 0.25 + Math.random() * 0.55 : 0.4 + Math.random() * 0.5,
    spin, spinAmt: 0.35 + Math.random() * 0.6, side: Math.random() < 0.5 ? -1 : 1, aim: (Math.random() - 0.5) * 36
  };
}
function cpuSwing(m, p, C) {
  const rnd = (a) => a[0] + Math.random() * (a[1] - a[0]);
  let q = rnd(C.q);
  const r = Math.random();
  const spin = r < 0.3 ? 'top' : r < 0.45 ? 'back' : r < 0.55 ? 'side' : 'none';
  let power = p.kind === 'serve' ? 0.2 + Math.random() * 0.6 : rnd(C.power);
  if (p.kind !== 'serve' && p.apexH >= 0.24 && Math.random() < C.smash) {
    power = 0.9 + Math.random() * 0.1;
    q = Math.max(q, 0.8);
  }
  return {
    power, spin, spinAmt: rnd(C.spinAmt), spinSide: Math.random() < 0.5 ? -1 : 1, aim: (Math.random() - 0.5) * 36,
    hand: handFor(m, p.side, p.p, memberOf(m, p.lead)), q, err: (Math.random() < 0.5 ? -1 : 1) * (1 - q) * TUNE.hard.window
  };
}
// 타점이 몸 왼쪽이면 백핸드
function controlFor(pl) {
  return pl && pl.kind === 'human' && !pl.bot ? game.poses[pl.slot] || {} : {};
}
function handFor(m, side, pos, pl) {
  return handAt(pos[0] * rightOf(side), bodyPosition(m, pl), controlFor(pl).dominantHand);
}
// 포핸드·백핸드를 따질 공인지: 몸 가운데(경계 −0.1m 둘레 ±0.14m)로 오는 공은 어느 손으로 쳐도 됩니다.
function handZone(m, side, pos, pl) {
  return handZoneAt(pos[0] * rightOf(side), bodyPosition(m, pl), controlFor(pl).dominantHand);
}

function updatePlan(m, p, now) {
  const gt = m.clock.gt;
  const lead = memberOf(m, p.lead);
  p.hand = handFor(m, p.side, p.p, lead);
  p.zone = handZone(m, p.side, p.p, lead);
  if (p.human && p.t - gt < p.timing.lead) {
    p.cued = true;
    // 칠 수 있는 사람 모두의 폰에 '지금!'과 각자의 칠 손을 알려 줍니다. 가운데 공은 아무 손이나(any).
    for (const key of p.eligible) {
      const pl = memberOf(m, key);
      if (!pl || pl.kind !== 'human' || pl.bot) continue;
      const zone = handZone(m, p.side, p.p, pl);
      const last = p.cues[key];
      if (last && (last.zone === zone || now - last.at < 150 || p.t - gt <= 0.04)) continue;
      send('cue', { kind: p.kind === 'serve' ? 'serve' : 'incoming', hand: handFor(m, p.side, p.p, pl), zone }, pl.slot);
      p.cues[key] = { zone, at: now };
    }
  }
  if (p.botAt != null && gt >= p.botAt) {
    p.botAt = null;
    const b = p.botSwing;
    onSwing({ slot: lead.slot, power: b.power, ago: 0, rtt: 0, spin: b.spin, spinAmt: b.spinAmt, side: b.side, aim: b.aim, hand: b.hand }, true);
    if (p.decided || m.plan !== p) return;
  }
  if (p.cpu && gt >= p.t) {
    p.decided = true;
    if (p.cpuMiss) startStroke(m, p.lead, p.t, 'none', handFor(m, p.side, p.p, lead), p.p);
    else doHit(m, p.side, { ...p.cpuSwing, key: p.lead }, p.t, p);
    return;
  }
  if (p.swing && gt >= p.t) {
    p.decided = true;
    doHit(m, p.side, p.swing, p.t, p);
    return;
  }
  if (p.human && gt >= p.t + p.timing.window) {
    if (p.closeReal == null) p.closeReal = now + GRACE_MS;
    else if (now >= p.closeReal) {
      p.decided = true;
      onMiss(m, p, 'none');
    }
  }
}
// ---------- 스윙(폰 센서·시험용 봇) ----------
function readSwing(d) {
  return {
    power: clamp(num(d.power, 0.6), 0, 1),
    spin: ['top', 'back', 'side'].includes(d.spin) ? d.spin : 'none',
    spinAmt: clamp(num(d.spinAmt, 0.6), 0, 1),
    spinSide: num(d.side, 1) < 0 ? -1 : 1,
    aim: clamp(num(d.aim, 0), -45, 45),
    hand: d.hand === 'back' || d.hand === 'fore' ? d.hand : 'auto',
    position: Object.hasOwn(d, 'position') ? (Number.isFinite(d.position) ? clamp(d.position, -1, 1) : null) : undefined,
    dominantHand: d.dominantHand === 'left' || d.dominantHand === 'right' ? d.dominantHand : null
  };
}
const statOf = (slot) => (game.stats[slot] = game.stats[slot] || { hits: 0, perfect: 0, miss: 0, wrong: 0, assisted: 0 });

function onSwing(d, local) {
  if (game.phase !== 'playing' || !d) return;
  const ent = humanBySlot(Number(d.slot));
  if (!ent) return;
  const { m, side, pl } = ent;
  // 봇 자리에 나중에 들어온 폰의 스윙은 무시합니다.
  if (pl.bot && !local) return;
  m.swung = true; // 누군가 테이블에 있다는 표시(아무도 안 치는 경기 끝내기에 씀)
  const now = performance.now();
  // 폰에서 휘두른 순간 = 도착 시각 − 센서 측정 시간 − 폰 왕복/2 − 화면 왕복/2
  const lag = local ? 0 : num(d.ago, 0) + num(d.rtt, 80) / 2 + displayRtt() / 2;
  const G = toGame(m, now - lag);
  const sw = { ...readSwing(d), key: pl.key };
  const p = m.plan;
  if (!p || p.side !== side || !p.eligible.has(pl.key) || p.decided || (m.state !== 'toss' && m.state !== 'rally')) {
    idleSwing(m, pl.key, sw);
    return;
  }
  const T = game.tune;
  const W = p.timing.window;
  const err = G - p.t;
  // 링이 뜨기 훨씬 전의 스윙은 연습 스윙으로 봅니다.
  if (err < -(p.timing.lead + 0.08)) {
    idleSwing(m, pl.key, sw);
    return;
  }
  if (p.swing) {
    // 보정(쉬움·보통): 공에 닿기 전이면 더 잘 맞춘 스윙(같은 편 누구든)으로 바꿉니다. 백스윙이 먼저 잡혀도 이어진 앞스윙이 칩니다.
    if (T.replace && m.clock.gt < p.t && Math.abs(err) <= W && Math.abs(err) < Math.abs(p.swing.err)) {
      p.swing = { ...sw, err, q: 1 - Math.abs(err) / W, replaced: true };
    } else if (p.swing.key !== pl.key) idleSwing(m, pl.key, sw);
    return;
  }
  if (Math.abs(err) <= W) {
    p.swing = { ...sw, err, q: 1 - Math.abs(err) / W };
    // 지연 때문에 이미 타점을 지났으면 휘두른 순간으로 맞춰 바로 칩니다.
    if (m.clock.gt >= p.t) {
      p.decided = true;
      const serve = m.state === 'toss';
      const minY = TABLE.y + (serve ? LATE_MIN_H.serve : LATE_MIN_H.rally);
      let th = lateContactTime(m.flight, m.evIdx, p.t, clamp(G, p.t, m.clock.gt), minY);
      // 보정(쉬움·보통): 휘두르기 전에 공이 이미 두 번째로 튀었어도, 칠 수 있던 마지막 순간에 맞힙니다.
      if (th == null && T.rescue) {
        th = lastHittable(m, p, G, minY);
        if (th != null) p.swing.rescued = true;
      }
      // 그래도 못 치면 늦은 헛스윙입니다. 미뤄 둔 그 사건은 다음 프레임에 규칙대로 처리됩니다(친 팀 득점).
      if (th == null) onMiss(m, p, 'late', sw);
      else doHit(m, side, p.swing, th, p);
    }
    return;
  }
  // 창 밖의 스윙. 같은 편이 더 있으면 한 사람의 헛스윙으로 공을 버리지 않습니다.
  if ((err < 0 && T.earlyFree) || p.eligible.size > 1) {
    idleSwing(m, pl.key, sw);
    if (!pl.bot && now - ((p.noteAt ||= {})[pl.key] || 0) > 700) {
      p.noteAt[pl.key] = now;
      const word = err < 0 ? '조금 빨라요' : '조금 늦어요';
      hud.call(side, pl.name, t(word), 'meh', 900);
      send('result', { text: `${word} · 다시`, parts: [word, '다시'], good: false, kind: 'early' }, pl.slot);
    }
  } else {
    p.decided = true;
    onMiss(m, p, err < 0 ? 'early' : 'late', sw);
  }
}
// 타점(p.t) 뒤, 다음 사건(두 번째 바운드·바닥·네트) 바로 앞까지 중 공이 minY 위에 있던 가장 늦은 순간(휘두른 순간 G 를 넘지 않게)
function lastHittable(m, p, G, minY) {
  const evs = m.flight.events;
  let tEnd = flightEnd(m.flight);
  for (let k = m.evIdx; k < evs.length; k++) {
    if (evs[k].t > p.t && evs[k].type !== 'netcord') {
      tEnd = evs[k].t - 0.012;
      break;
    }
  }
  if (tEnd <= p.t) return p.t;
  return lateContactTime(m.flight, m.evIdx, p.t, Math.min(G, tEnd), minY);
}
function idleSwing(m, key, sw) {
  const pad = m.pads[key];
  if (!pad || pad.stroke) return;
  const hand = sw.hand === 'auto' ? pad.hand : sw.hand;
  startStroke(m, key, m.clock.gt, sw.spin, hand, null);
}

function onMiss(m, p, why, sw) {
  const key = sw ? sw.key : p.lead;
  const now = performance.now();
  const lead = memberOf(m, key);
  if (why !== 'none' && lead) startStroke(m, key, m.clock.gt, sw ? sw.spin : 'none', sw && sw.hand !== 'auto' ? sw.hand : handFor(m, p.side, p.p, lead), null);
  // 아무도 안 휘둘렀으면 칠 수 있던 사람 모두, 헛스윙이면 휘두른 사람
  const who = (why === 'none' ? [...p.eligible].map((k) => memberOf(m, k)) : [lead]).filter((x) => x && x.kind === 'human');
  if (who.length && !m.demo) {
    const late = why === 'early' ? '빨라요' : why === 'late' ? '늦어요' : '';
    hud.call(p.side, why === 'none' ? '' : who[0].name, [t(why === 'none' ? '놓쳤어요' : '헛스윙'), late && t(late)].filter(Boolean).join(' · '), 'miss', 1300);
    for (const pl of who) {
      statOf(pl.slot).miss += 1;
      if (!pl.bot) send('result', { text: why === 'none' ? '놓쳤어요' : `헛스윙 · ${late}`, parts: why === 'none' ? ['놓쳤어요'] : ['헛스윙', late], good: false, kind: 'miss' }, pl.slot);
    }
    sfx.whiff();
  }
  if (m.state === 'toss') {
    // 서브 토스를 놓치면 한 번은 다시 토스하고, 두 번째는 실점입니다.
    if (m.retoss < (game.tune.retoss ?? 1)) {
      m.retoss += 1;
      m.state = 'intro';
      m.plan = null;
      m.waitReal = now + 1400;
    } else {
      m.retoss = 0;
      point(m, 1 - p.side, 'serveMiss');
    }
  }
}
// ---------- 타구 ----------
function doHit(m, side, sw, th, p) {
  const T = game.tune;
  const serve = m.state === 'toss';
  const st = sampleFlight(m.flight, th);
  const pl = memberOf(m, sw.key) || memberOf(m, p.lead) || m.sides[side][0];
  const human = pl.kind === 'human' && !m.demo;
  // 큰 동작 판정: 포핸드 공을 백핸드로(또는 반대로) 쳤는지. 가운데 공(any)과 손을 가릴 수 없는 스윙(auto)은 따지지 않습니다.
  // 감지한 면은 그대로 쓰고, 어려움에서만 리턴 방향에 따른 감점을 적용합니다.
  const control = controlFor(pl);
  const where = spot(m, pl);
  let position = sw.position !== undefined ? sw.position : control.position;
  // 여럿이 설 때는 자기 자리를 기준으로 한 몸 위치
  if (where.n > 1) position = bodyX(where.i, where.n, position) / 0.9;
  const dominantHand = sw.dominantHand || control.dominantHand;
  const ballRight = st.p[0] * rightOf(side);
  const zone = handZoneAt(ballRight, position, dominantHand);
  const want = handAt(ballRight, position, dominantHand);
  let q = sw.q;
  // 쉬움·보통은 몸이 공 쪽으로 일부 따라간 위치로 거리를 잽니다. 포핸드/백핸드 판정(zone)은 폰이 정한 위치 그대로 둡니다.
  const tracked = human ? trackedPosition(ballRight, position, game.diff) : position;
  // 같은 편이 여럿이면 자리에서 먼 공을 쳐도 크게 깎지 않습니다(맞힌 사람이 임자).
  const reach = !human ? 1 : where.n > 1 ? Math.max(0.85, reachQuality(ballRight, tracked, game.diff)) : reachQuality(ballRight, tracked, game.diff);
  q *= reach;
  let wrong = null;
  if (human && T.hand === 'strict' && !serve && zone !== 'any' && sw.hand !== 'auto' && sw.hand !== zone) {
    wrong = zone;
    q *= T.handQ;
  }
  const hand = sw.hand === 'auto' || !human ? want : sw.hand;
  const smash = !serve && sw.power > 0.85 && q > 0.7 && (p.apexH || 0) >= 0.24;
  // 긴 랠리(쉬움·보통): 타구가 쌓일수록 실수 확률이 조금씩 붙습니다. 시연 경기는 빼고 봅니다.
  m.rallyHits = (m.rallyHits || 0) + 1;
  m.hitTotal += 1;
  sfx.rally(m.rallyHits);
  const R = !m.demo && T.rally ? T.rally : null;
  const fatigue = R ? clamp((m.rallyHits - R.from) * R.per, 0, 0.45) : 0;
  const shot = aimShot({
    side, p: st.p, q, err: sw.err, power: sw.power, aim: sw.aim, spin: sw.spin, spinAmt: sw.spinAmt,
    spinSide: sw.spinSide, hand, smash, serve, pressure: p.pressure || 0, fatigue,
    assist: human && T.assist ? { ...T.assist, win: p.timing.window } : null
  });
  // 늦게 맞춘 서브도 휴대폰 입력 지연 때문에 첫 바운드를 건너뛰지 않습니다.
  const t0 = serve ? Math.max(th, m.clock.gt - 0.04) : th;
  m.flight = simulate(st.p, shot.v, shot.w, { t0 });
  m.evIdx = 0;
  m.rally = { hitter: side, serve, phase: serve ? 'own' : 'toRecv' };
  m.state = 'rally';
  m.plan = null;
  if (serve) m.retoss = 0;
  const kmh = Math.round(Math.hypot(...shot.v) * 3.6);
  m.lastShot = { side, name: pl.name, key: pl.key, kmh, power: sw.power, serve, kind: shot.kind, outcome: shot.outcome, w: shot.w, q, hand, wrong, rescued: Boolean(sw.rescued), rally: m.rallyHits };
  // 받는 쪽의 타점을 미리 계산합니다(비행이 정해져 있어 예측과 실제가 같습니다).
  const recv = 1 - side;
  const evs = m.flight.events;
  let plan = null;
  if (serve) {
    if (evs[0] && evs[0].type === 'table' && evs[0].side === side) plan = planContact(m.flight, recv, 1);
  } else {
    plan = planContact(m.flight, recv, 0);
  }
  if (plan) setPlan(m, recv, plan, 'incoming', { smash, w: shot.w });
  const contact = st.p.slice();
  if (human && where.n === 1 && Number.isFinite(tracked)) {
    const bodyX = positionMetres(tracked) * rightOf(side);
    contact[0] = clamp(contact[0], bodyX - 0.45, bodyX + 0.45);
  }
  startStroke(m, pl.key, t0, shot.kind, hand, contact, dominantHand);
  view.flash(st.p, smash || q > 0.88);
  if (!m.demo) sfx.hit(sw.power, smash);
  if (human) {
    const e = Math.abs(sw.err);
    const perfect = e <= p.timing.perfect && !wrong && reach >= 0.75;
    const good = e <= p.timing.good;
    const qLabel = reach < 0.75 ? '공과 멀어요' : perfect ? 'PERFECT' : good ? 'GOOD' : sw.err < 0 ? '빨라요' : '늦어요';
    const spinLabel = SPIN_LABEL[shot.kind] || '';
    const cls = perfect ? 'perfect' : good ? 'good' : 'meh';
    // 내가 친 손과 공이 온 위치를 함께 보여 줍니다.
    const handLabel = sw.hand === 'auto' ? '' : HAND_KO[hand];
    const handNote = wrong ? t('{hand} · {wrong} 쪽 공', { hand: HAND_KO[hand], wrong: HAND_KO[wrong] }) : handLabel && t(handLabel);
    hud.call(side, `${pl.name} · ${t(qLabel)}`, [handNote, t(spinLabel), `${kmh} km/h`].filter(Boolean).join(' · '), `${cls} ${shot.kind}${wrong && !spinLabel ? ' hand' : ''}`, 1300);
    const S = statOf(pl.slot);
    S.hits += 1;
    if (perfect) S.perfect += 1;
    if (wrong) S.wrong += 1;
    if (sw.rescued) S.assisted += 1;
    if (!pl.bot) {
      // 폰으로는 한국어 원문 조각(parts)을 보냅니다. 폰이 자기 언어로 옮겨 붙입니다.
      const partsKo = [qLabel, wrong ? '{hand} · {wrong} 쪽 공' : handLabel, spinLabel].filter(Boolean);
      const data = { text: [qLabel, wrong ? `${HAND_KO[hand]} · ${HAND_KO[wrong]} 쪽 공` : handLabel, spinLabel].filter(Boolean).join(' · '), parts: partsKo, vars: wrong ? { hand: HAND_KO[hand], wrong: HAND_KO[wrong] } : undefined, good: good && !wrong && reach >= 0.75, kind: 'hit', hand, power: sw.power, kmh };
      if (shot.kind !== 'none') data.spin = shot.kind;
      if (wrong) data.wrong = wrong;
      send('result', data, pl.slot);
      // 맞힌 폰을 진동(폰도 휘두르는 순간 스스로 울리고, 220ms 안의 같은 진동은 한 번만 울립니다)
      sendHaptic(socket, pl.slot, smash || sw.power > 0.85 ? 'strong' : 'hit', 0.3 + 0.7 * sw.power);
    }
  }
  if (!m.demo && m.rallyHits >= 10 && m.rallyHits % 5 === 0 && shot.outcome === 'in') hud.note(t('랠리 {n}회!', { n: m.rallyHits }), 1000);
}

// ---------- 규칙(이벤트) ----------
function processEvents(m, upto, rules) {
  if (!m.flight) return;
  const evs = m.flight.events;
  while (m.evIdx < evs.length && evs[m.evIdx].t <= upto) {
    const e = evs[m.evIdx++];
    if (!m.demo || rules) playEventSound(m, e);
    if (rules && m.state === 'rally') onEvent(m, e);
  }
}
function playEventSound(m, e) {
  if (m.demo) return;
  // 네트 앞에서 잘게 튀는 공이 소리를 연달아 내지 않게 합니다.
  const now = performance.now();
  if (now - (m.lastSound || 0) < 70) return;
  m.lastSound = now;
  if (e.type === 'table') sfx.bounce();
  else if (e.type === 'net' || e.type === 'netcord') sfx.net();
  else if (e.type === 'floor') sfx.floor();
}
function onEvent(m, e) {
  const r = m.rally;
  if (!r) return;
  const h = r.hitter;
  if (e.type === 'netcord') return;
  if (e.type === 'net') {
    if (r.phase === 'recv') point(m, h, 'missed');
    else point(m, 1 - h, r.serve && r.phase === 'own' ? 'fault' : 'net');
    return;
  }
  if (e.type === 'table') {
    if (r.phase === 'own') {
      if (e.side === h) r.phase = 'toRecv';
      else point(m, 1 - h, 'fault');
    } else if (r.phase === 'toRecv') {
      if (e.side === 1 - h) r.phase = 'recv';
      else point(m, 1 - h, r.serve ? 'fault' : 'own');
    } else if (r.phase === 'recv') {
      point(m, h, 'missed');
    }
    return;
  }
  if (e.type === 'floor') {
    if (r.phase === 'recv') point(m, h, 'missed');
    else point(m, 1 - h, r.serve ? 'fault' : 'out');
  }
}

function point(m, winner, why) {
  if (m.state === 'point' || m.state === 'over') return;
  m.score[winner] += 1;
  game.log.push(`${TEAM[winner].id} ${why} ${m.score.join(':')} last=${m.lastShot ? `${m.lastShot.name}/${m.lastShot.kind}/${m.lastShot.outcome}` : '-'}`);
  if (game.log.length > 60) game.log.shift();
  m.plan = null;
  m.state = 'point';
  const now = performance.now();
  m.waitReal = now + 1900;
  view.setScore(m.score[0], m.score[1], true);
  if (won(m.score)) m.winner = winner;
  else if (!m.demo && m.sides.every((list) => list.every((pl) => pl.kind === 'human'))) {
    // 사람끼리: 아무도 휘두르지 않은 점수가 이어지면 그만둡니다(끝없는 듀스 방지).
    m.deadRun = m.swung ? 0 : m.deadRun + 1;
    if (m.deadRun >= DEAD_POINTS) markAbandoned(m);
  }
  if (m.demo) return;
  let humanWon = false;
  for (const side of [0, 1]) {
    for (const pl of m.sides[side]) {
      if (pl.kind !== 'human') continue;
      const good = side === winner;
      if (good) humanWon = true;
      const me = m.score[side];
      const op = m.score[1 - side];
      const reason = REASON[why][good ? 1 : 0];
      if (!pl.bot) send('result', { text: good ? `득점! ${me} : ${op}` : `실점 · ${reason} ${me} : ${op}`, reason, me, op, good, kind: 'point' }, pl.slot);
    }
  }
  hud.toast(t('{team} 득점!', { team: t(TEAM[winner].name) }), t('{reason} · {me} : {op}', { reason: REASON[why][1], me: m.score[0], op: m.score[1] }), TEAM[winner].color);
  // 녹음이 틀어졌으면(true) 환호·탄식이 이미 들어 있으니 합성 박수는 생략
  if (!sfx.point(humanWon)) sfx.clap(humanWon ? 16 : 6);
  pushState();
}

// 칠 사람이 남아 있는 쪽: 봇이거나 폰이 연결된 사람(봇은 서버 명단에 없어서 따로 봅니다)
const isLive = (pl) => pl.kind === 'human' && (pl.bot || playerInfo(pl.slot).connected);
const anyLive = () => lobbyPlayers().some((p) => p.connected);

// 중간에 그만둔 경기: 앞선 팀이 이깁니다. 동점이면 아직 사람이 남은 팀, 그것도 못 가리면 승자 없음(중단).
function markAbandoned(m) {
  m.abandoned = true;
  if (m.score[0] !== m.score[1]) m.winner = m.score[0] > m.score[1] ? 0 : 1;
  else {
    const live = [0, 1].filter((side) => m.sides[side].some(isLive));
    m.winner = live.length === 1 ? live[0] : null;
  }
}

function finishMatch(m, now) {
  m.state = 'over';
  m.plan = null;
  m.overAt = now;
  if (m.demo) return;
  const title = m.winner == null ? t('경기 중단') : t('{team} 승리!', { team: t(TEAM[m.winner].name) });
  hud.banner(title, `${m.score[0]} : ${m.score[1]}`, m.winner == null ? '#dfe6ef' : TEAM[m.winner].color);
  if (m.winner != null && m.sides[m.winner].some((pl) => pl.kind === 'human')) {
    sfx.win();
    sfx.clap(40, 'short');
  } else if (!sfx.lose()) sfx.clap(40);
  game.overAt = now + 3200;
  pushState();
}

// ================================================================
// 라켓 움직임(위치 보정 + 스윙 동작 + 폰 자세)
// ================================================================
function newPad(side, i, n) {
  const at = homePos(side, i, n);
  return { side, base: at.slice(), pos: at.slice(), stroke: null, q: new THREE.Quaternion(), qInit: false, hand: 'fore', poseQ: new THREE.Quaternion() };
}
// 선수 기준(r 오른쪽, u 위, f 앞) → 테이블 좌표
const toWorld = (side, v) => [v[0] * rightOf(side), v[1], v[2] * fwdOf(side)];

// 스윙 궤적(타점 기준 오프셋, 포핸드. 백핸드는 좌우 반전)
const STROKES = {
  none: { back: [0.2, -0.04, -0.12], end: [-0.26, 0.16, 0.3] },
  top: { back: [0.16, -0.18, -0.08], end: [-0.22, 0.36, 0.2] },
  back: { back: [0.1, 0.17, -0.08], end: [-0.06, -0.2, 0.3] },
  side: { back: [0.27, 0.0, -0.06], end: [-0.34, 0.05, 0.18] },
  smash: { back: [0.16, 0.3, -0.14], end: [-0.2, -0.34, 0.34] }
};
// 맞는 면의 법선(포핸드 기준, 선수 좌표)
const CONTACT_N = {
  none: [-0.2, 0.06, 1],
  top: [-0.15, -0.62, 1],
  back: [-0.08, 0.85, 1],
  side: [-0.8, 0.04, 1],
  smash: [-0.05, -0.5, 1]
};
const PRE = 0.13; // 백스윙 → 타점(경기 초)
const FOLLOW = 0.24; // 타점 → 끝(경기 초)
const RECOVER = 0.32;

const _m4 = new THREE.Matrix4();
const _vx = new THREE.Vector3();
const _vy = new THREE.Vector3();
const _vz = new THREE.Vector3();
// 블레이드 위 방향 s, 빨강 면 법선 fc(테이블 좌표) → 라켓 회전
function quatFrom(s, fc, out) {
  _vy.set(s[0], s[1], s[2]).normalize();
  _vz.set(fc[0], fc[1], fc[2]);
  _vz.addScaledVector(_vy, -_vz.dot(_vy));
  if (_vz.lengthSq() < 1e-6) _vz.set(0, 0, 1).addScaledVector(_vy, -_vy.z);
  _vz.normalize();
  _vx.crossVectors(_vy, _vz);
  return out.setFromRotationMatrix(_m4.makeBasis(_vx, _vy, _vz));
}
// 기본 자세(폰 자세가 없을 때): 손, 단계(a: −1 백스윙, 0 타점, 1 끝), 스윙 종류
function strokeOrient(side, hand, kind, a, out) {
  const n = CONTACT_N[kind] || CONTACT_N.none;
  let s;
  let face;
  if (a <= 0) {
    const t = a + 1; // 0 → 1
    s = [mix(-0.15, -0.45, t), mix(0.9, 0.78, t), mix(0.32, 0.2, t)];
    face = [mix(0.25, n[0], t), mix(n[1] * 0.4, n[1], t), 1];
  } else {
    s = [mix(-0.45, -0.8, a), mix(0.78, 0.55, a), mix(0.2, -0.05, a)];
    face = [mix(n[0], -0.75, a), n[1] * (1 - a * 0.3), mix(1, 0.6, a)];
  }
  return orientFor(side, hand, s, face, out);
}
const READY = { s: [-0.34, 0.86, 0.22], face: [-0.62, 0.1, 0.8] };
function orientFor(side, hand, s, face, out) {
  if (hand === 'back') {
    // 백핸드: 좌우를 뒤집고, 검정 면이 공을 향하므로 빨강 면 법선은 반대
    s = [s[0] * 0.6 - 0.45, s[1] * 0.75, s[2]];
    face = [face[0], -face[1], -face[2]];
  }
  return quatFrom(toWorld(side, s), toWorld(side, face), out);
}
function mix(a, b, t) {
  return a + (b - a) * t;
}
const ease = (t) => t * t * (3 - 2 * t);

function startStroke(m, key, t0, kind, hand, base, dominantHand = 'right') {
  const pad = m.pads[key];
  if (!pad) return;
  pad.stroke = { t0, kind: STROKES[kind] ? kind : 'none', hand: hand || 'fore', dominantHand, base: base ? base.slice() : null, from: pad.pos.slice(), qFrom: pad.q.clone() };
}
function strokeOffset(st, a, side) {
  const S = STROKES[st.kind];
  const flip = strokeSide(st.hand, st.dominantHand);
  const back = [S.back[0] * flip, S.back[1], S.back[2]];
  const end = [S.end[0] * flip, S.end[1], S.end[2]];
  // 2차 베지어: 백스윙(a=−1) → 타점(a=0) → 끝(a=1)
  const t = (a + 1) / 2;
  const c = [-0.5 * (back[0] + end[0]), -0.5 * (back[1] + end[1]), -0.5 * (back[2] + end[2])];
  const o = [0, 1, 2].map((k) => (1 - t) * (1 - t) * back[k] + 2 * (1 - t) * t * c[k] + t * t * end[k]);
  return toWorld(side, o);
}

const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
function updatePaddles(m, dtR, now) {
  const gt = m.clock.gt;
  for (const side of [0, 1]) m.sides[side].forEach((pl, i) => {
    const pad = m.pads[pl.key];
    const n = m.sides[side].length;
    const control = controlFor(pl);
    const manual = Number.isFinite(control.position);
    const p = m.plan;
    let target = homePos(side, i, n);
    // 공의 위치는 타점 보정에만 씁니다. 어느 면을 들고 있는지는 폰이 결정합니다.
    const measured = control.hand === 'fore' || control.hand === 'back' ? control.hand : null;
    if (measured) pad.hand = measured;
    const offset = (amount) => amount * strokeSide(pad.hand, control.dominantHand);
    if (n > 1) target[0] = bodyX(i, n, control.position) * rightOf(side);
    else if (manual) target[0] = positionMetres(control.position) * rightOf(side);
    else if (measured) target[0] = (offset(0.15) + 0.10 * control.s[0]) * rightOf(side);
    // 공을 맡은 라켓(휘두른 사람, 없으면 가장 가까운 사람)만 공 쪽으로 갑니다.
    if (p && p.side === side && !p.decided && pl.key === (p.swing ? p.swing.key : p.lead)) {
      pad.hand = measured || handFor(m, side, p.p, pl);
      const off = toWorld(side, [offset(0.17), 0.01, 0.0]);
      const desiredX = p.p[0] + off[0];
      // 들어오는 공 쪽으로 몸이 따라간 만큼 라켓도 더 멀리 뻗습니다(어려움은 따라가지 않음).
      const bx = positionMetres(trackedPosition(p.p[0] * rightOf(side), control.position, game.diff)) * rightOf(side);
      target = [manual && n === 1 ? clamp(desiredX, bx - 0.4, bx + 0.4) : desiredX, p.p[1] + off[1], p.p[2] + off[2]];
      // 미리 아는 스윙(CPU·봇)은 백스윙부터 보여 줍니다.
      const known = p.cpu ? (p.cpuMiss ? 'none' : p.cpuSwing.spin) : p.botSwing && p.botAt != null ? p.botSwing.spin : null;
      const at = p.cpu ? p.t : p.botAt;
      if (known && at != null && gt >= at - PRE && (!pad.stroke || pad.stroke.t0 !== at)) {
        const smashy = p.cpu && p.cpuSwing && p.cpuSwing.power > 0.85 && p.apexH >= 0.24;
        startStroke(m, pl.key, at, smashy ? 'smash' : known, pad.hand, p.p);
      }
    } else if (m.state === 'intro' && m.serverKey === pl.key && m.toss0) {
      pad.hand = measured || 'fore';
      const off = toWorld(side, [offset(0.13), 0, 0]);
      target = [m.toss0[0] + off[0], m.toss0[1] + 0.08, m.toss0[2] + off[2]];
    }
    const k = 1 - Math.exp(-dtR / 0.085);
    for (let i = 0; i < 3; i++) pad.base[i] += (target[i] - pad.base[i]) * k;

    // 위치와 기본 회전
    let pos = pad.base;
    const qDef = _qa;
    orientFor(side, pad.hand, READY.s, READY.face, qDef);
    const st = pad.stroke;
    if (st) {
      const dt = gt - st.t0;
      const base = st.base || pad.base;
      if (dt < -PRE) {
        // 아직 백스윙 전
      } else if (dt <= FOLLOW) {
        const a = dt < 0 ? dt / PRE : dt / FOLLOW;
        const o = strokeOffset(st, a, side);
        const sp = [base[0] + o[0], base[1] + o[1], base[2] + o[2]];
        // 백스윙 들어갈 때와 사람이 친 순간(타점으로 순간 이동)은 짧게 섞습니다.
        const w = dt < 0 ? clamp((a + 1) / 0.45, 0, 1) : st.base && dt < 0.012 ? clamp(dt / 0.012, 0, 1) : 1;
        pos = w >= 1 ? sp : [mix(pad.pos[0], sp[0], w), mix(pad.pos[1], sp[1], w), mix(pad.pos[2], sp[2], w)];
        strokeOrient(side, st.hand, st.kind, a, qDef);
      } else if (dt <= FOLLOW + RECOVER) {
        const r = ease((dt - FOLLOW) / RECOVER);
        const o = strokeOffset(st, 1, side);
        const sp = [base[0] + o[0], base[1] + o[1], base[2] + o[2]];
        pos = [mix(sp[0], pad.base[0], r), mix(sp[1], pad.base[1], r), mix(sp[2], pad.base[2], r)];
        strokeOrient(side, st.hand, st.kind, 1, _qb);
        qDef.slerpQuaternions(_qb, qDef.clone(), r);
      } else {
        pad.stroke = null;
      }
    }
    pad.pos = pos;
    // 폰 자세가 들어오면 라켓 방향은 폰을 그대로 따릅니다(위치는 보정).
    let qT = qDef;
    // 정지한 폰은 방향 이벤트가 끊겨도 마지막 유효 자세를 유지합니다.
    if (control.s && control.fc) {
      quatFrom(toWorld(side, control.s), toWorld(side, control.fc), pad.poseQ);
      qT = pad.poseQ;
    }
    if (!pad.qInit) {
      pad.q.copy(qT);
      pad.qInit = true;
    } else {
      pad.q.slerp(qT, 1 - Math.exp(-dtR / (control.s ? 0.022 : 0.035)));
    }
  });
}

// ================================================================
// 폰 자세·준비
// ================================================================
function onPose(d) {
  const slot = Number(d && d.slot);
  if (!SLOT_INFO[slot]) return;
  const prev = game.poses[slot] || {};
  const pose = { ...prev };
  if (Object.hasOwn(d, 'position')) pose.position = Number.isFinite(d.position) ? clamp(d.position, -1, 1) : null;
  if (d.dominantHand === 'left' || d.dominantHand === 'right') pose.dominantHand = d.dominantHand;
  if (validPose(d.s, d.fc)) {
    Object.assign(pose, { s: d.s, fc: d.fc, hand: faceHand(d.fc, prev.hand) });
  }
  game.poses[slot] = pose;
}
function onCalibrate(d) {
  const slot = Number(d && d.slot);
  if (!SLOT_INFO[slot]) return;
  // Reset orientation only. A player's independently calibrated movement and
  // handedness must survive re-centering the racket during play.
  const current = game.poses[slot];
  if (current) game.poses[slot] = { position: current.position, dominantHand: current.dominantHand };
  const ent = humanBySlot(slot);
  if (ent && ent.m.pads[ent.pl.key]) ent.m.pads[ent.pl.key].qInit = false;
  game.ready.add(slot);
  if (ent && game.phase === 'playing') hud.note(t('{name} 준비 완료', { name: ent.pl.name }));
  renderLobby();
}

// ================================================================
// 경기 시작·끝
// ================================================================
function startDemo() {
  const bot = (side, i) => cpu(`d${TEAM[side].id}${i}`, SLOT_INFO[side + 1 + i * 2].color);
  game.matches = [newMatch([[bot(0, 0), bot(0, 1)], [bot(1, 0), bot(1, 1)]], true)];
  syncTable();
}
function syncTable() {
  const m = game.matches[0];
  if (!m) return;
  view.setPaddles([...m.sides[0], ...m.sides[1]].map((pl) => ({ key: pl.key, color: pl.color, label: pl.kind === 'cpu' ? 'CPU' : pl.badge })));
  view.setNames(t(TEAM[0].name), TEAM[0].color, t(TEAM[1].name), TEAM[1].color);
  view.setScore(m.score[0], m.score[1], false);
}

function startGame() {
  if (game.phase === 'playing') {
    // 경기 중 Enter·폰 시작: 칠 사람이 하나도 없으면(모두 연결 끊김) 경기를 접고 결과로 넘어갑니다.
    const m = game.matches[0];
    if (m.state !== 'over' && !anyLive()) {
      markAbandoned(m);
      finishMatch(m, performance.now());
      endGame();
    }
    return;
  }
  const list = lobbyPlayers().filter((p) => p.connected);
  if (!list.length) {
    lobbyMessage(t('폰을 먼저 연결해 주세요. QR을 찍고 참가하기를 누르면 자리가 생겨요.'));
    return;
  }
  audio();
  applySettings();
  settings.lock(true);
  board.hide(true);
  game.stats = {};
  game.joined = [];
  refreshTeams(true);
  const sides = [0, 1].map((side) => {
    const humans = teamHumans(side).map(human);
    return humans.length ? humans : [cpu(`cpu${TEAM[side].id}`)];
  });
  game.matches = [newMatch(sides, false)];
  game.phase = 'playing';
  game.overAt = 0;
  game.log.length = 0;
  syncTable();
  hud.clear();
  hud.note(t('슬로우 모드로 시작해요'), 2200);
  $('lobby').classList.add('hidden');
  $('joinLive').classList.remove('hidden');
  $('over').classList.add('hidden');
  sfx.start();
  sfx.ambience(true);
  pushState();
}

// 경기를 버리고 대기실로(서버 재시작 등). 대기실 시연 경기를 다시 돌립니다.
function backToLobby(why) {
  sfx.ambience(false);
  game.phase = 'lobby';
  game.overAt = 0;
  game.poses = {};
  game.teamOf = {};
  game.ready.clear();
  settings.lock(false);
  board.hide(false);
  refreshTeams(true);
  startDemo();
  hud.clear();
  $('lobby').classList.remove('hidden');
  $('joinLive').classList.add('hidden');
  $('over').classList.add('hidden');
  if (why) lobbyMessage(t(why));
  renderLobby();
  pushState();
}

function endGame() {
  game.phase = 'over';
  $('joinLive').classList.add('hidden');
  // 결과 화면에서는 다음 판 난이도를 바꿀 수 있습니다.
  settings.lock(false);
  board.hide(false);
  const m = game.matches[0];
  const rows = [];
  for (const side of [0, 1]) for (const pl of m.sides[side]) if (pl.kind === 'human') rows.push({ pl, side, st: statOf(pl.slot), win: m.winner === side });
  rows.sort((a, b) => (b.win - a.win) || a.side - b.side || b.st.hits - a.st.hits);
  const box = $('podium');
  box.innerHTML = '';
  box.classList.toggle('many', rows.length > 3);
  const head = document.createElement('div');
  head.className = 'teamline';
  head.innerHTML = `<span style="color:${TEAM[0].color}">${t(TEAM[0].name)}</span><b>${m.score[0]} : ${m.score[1]}</b><span style="color:${TEAM[1].color}">${t(TEAM[1].name)}</span>`;
  box.appendChild(head);
  rows.forEach((r, i) => {
    const e = document.createElement('div');
    e.className = 'r' + (r.win ? ' win' : '');
    e.style.setProperty('--c', r.pl.color);
    e.style.animationDelay = `${0.15 + i * 0.08}s`;
    e.innerHTML = `<span class="who">${esc(r.pl.name)}</span>` +
      `<span class="team" style="color:${TEAM[r.side].color}">${t(TEAM[r.side].name)}</span>` +
      `<span class="res">${t(r.win ? '승' : m.winner == null ? '중단' : '패')}</span>` +
      `<span class="num"><b>${r.st.hits}</b><span>${t('타구 · PERFECT {n}', { n: r.st.perfect })}</span></span>`;
    box.appendChild(e);
  });
  hud.clear();
  $('overMeta').textContent = t('FINAL · {diff}', { diff: DIFF_LABEL[game.diff] || '보통' });
  $('over').classList.remove('hidden');
  sfx.ambience(false);
  sfx.clap(50, 'long');
  pushState();
}

function statePlayers() {
  const out = {};
  const m = game.matches[0];
  const live = game.phase !== 'lobby' && m && !m.demo;
  const ended = live && m.state === 'over';
  for (const p of lobbyPlayers()) {
    // 끝난 판은 실제로 뛴 팀으로 보여 줍니다.
    const played = ended ? [0, 1].find((s) => m.sides[s].some((x) => x.kind === 'human' && x.slot === p.slot)) : undefined;
    const side = played ?? game.teamOf[p.slot];
    if (side == null) continue;
    const info = { team: TEAM[side].id, opp: TEAM[1 - side].name, score: [0, 0], serving: false, teamServing: side === 0 };
    if (ended && played == null) { info.score = null; info.done = true; } // 결과 화면에서 들어온 폰
    else if (live) {
      const server = memberOf(m, m.serverKey);
      info.score = [m.score[side], m.score[1 - side]];
      info.teamServing = m.state !== 'over' && m.server === side;
      info.serving = info.teamServing && server?.slot === p.slot;
      info.server = server ? server.name : '';
      info.done = m.state === 'over';
    }
    out[p.slot] = info;
  }
  return out;
}
function pushState() {
  const m = game.matches[0];
  send('game_state', { phase: game.phase, players: statePlayers(), slow: game.phase === 'playing' && Boolean(m?.slow), settings: settings.forState(), diff: game.diff });
}

// ================================================================
// 대기실 화면
// ================================================================
function renderLobby() {
  const box = $('slots');
  if (!box) return;
  box.innerHTML = '';
  const list = lobbyPlayers();
  const practicing = board.practicing();
  for (let s = 1; s <= MAX_PLAYERS; s++) {
    const p = list.find((x) => x.slot === s);
    const e = document.createElement('div');
    // 준비는 서버가 세는 값(ready_state), 연습 중은 튜토리얼 판, 자세 맞춤은 calibrate 로 압니다.
    const rdy = Boolean(p && (p.bot || (readyState && readyState.ready.includes(s))));
    const prac = Boolean(p && !p.bot && practicing.includes(s));
    e.className = 'slot' + (p ? ' on' : '') + (p && !p.connected ? ' away' : '') + (rdy ? ' ready' : '') + (prac ? ' prac' : '') + (p && p.bot ? ' bot' : '');
    if (p) {
      e.style.setProperty('--c', p.color);
      const tag = t(p.bot ? 'BOT' : rdy ? '준비 완료 ✓' : prac ? '연습 중' : game.ready.has(s) ? '자세 맞춤 · 준비 전' : '준비 전');
      const side = game.teamOf[s];
      const team = side == null ? '' : `<em style="background:${TEAM[side].color}">${t(TEAM[side].name)}</em>`;
      e.innerHTML = `${team}<b>${esc(shortName(p.name))}</b><small>${tag}</small>`;
    } else {
      e.textContent = t('{s}P 비어 있음', { s });
    }
    box.appendChild(e);
  }
  const pairs = $('pairs');
  if (pairs) {
    const names = (side) => list.filter((p) => p.connected && game.teamOf[p.slot] === side).map((p) => shortName(p.name)).join(', ') || 'CPU';
    if (!list.some((p) => p.connected)) pairs.textContent = t('테이블 하나에서 A팀 대 B팀. 최대 8명, 사람이 없는 팀은 CPU 가 칩니다.');
    else pairs.textContent = `${t(TEAM[0].name)}: ${names(0)}  vs  ${t(TEAM[1].name)}: ${names(1)}`;
  }
}
let msgTimer = null;
function lobbyMessage(text) {
  const e = $('msg');
  e.textContent = text;
  e.classList.add('on');
  clearTimeout(msgTimer);
  msgTimer = setTimeout(() => e.classList.remove('on'), 2600);
}

// ================================================================
// 카메라: 대기실은 천천히 도는 전경, 경기 중에는 옆 위에서 보는 중계 화면 하나
// ================================================================
function overviewCam(now) {
  const a = now / 1000 * 0.07 + 2.2;
  return { pos: [Math.sin(a) * 6.4, 3.6 + Math.sin(a * 0.6) * 0.5, Math.cos(a) * 6.4], look: [0, 0.6, 0], fov: 50 };
}
// −x 쪽에서 보므로 A팀(−z)이 화면 왼쪽, B팀(+z)이 오른쪽입니다(점수판과 같은 순서).
// 가로 화각 64°를 지켜 양 팀이 늘 다 보이게 합니다.
function broadcastCam(aspect) {
  const fov = (2 * Math.atan(Math.tan((32 * Math.PI) / 180) / aspect) * 180) / Math.PI;
  return { pos: [-4.3, 3.5, 0], look: [0, 0.62, 0], fov: clamp(fov, 34, 70) };
}

// ================================================================
// 매 프레임
// ================================================================
const trailBuf = [];
const _st = { p: [0, 0, 0], v: [0, 0, 0], w: [0, 0, 0] };
// 연결된 사람이 없으면 다음 서브를 미룹니다. true 면 이번 프레임은 진행하지 않습니다.
function holdForPlayers(m, now) {
  if (m.demo || anyLive()) {
    m.emptySince = 0;
    return false;
  }
  if (!m.emptySince) m.emptySince = now;
  else if (now - m.emptySince > EMPTY_WAIT_MS) {
    markAbandoned(m);
    finishMatch(m, now);
  }
  return true;
}
// 점수 사이: 팀 인원을 맞추고, 슬로우 모드를 끌 때가 됐으면 끕니다(점수는 그대로).
function betweenPoints(m, now) {
  if (m.demo) return 600;
  const before = { ...game.teamOf };
  refreshTeams(true);
  syncMembers(m, true);
  for (const s of Object.keys(game.teamOf)) {
    const side = game.teamOf[s];
    if (before[s] != null && before[s] !== side) hud.join(t('{name} → {team}', { name: shortName(playerInfo(Number(s)).name), team: t(TEAM[side].name) }), TEAM[side].color);
  }
  if (m.slow && slowOver(m.score, m.hitTotal)) {
    m.slow = false;
    hud.slowOff(t('슬로우 모드 오프'), t('이제 정상 속도예요'));
    return 2000;
  }
  return 600;
}
function updateMatch(m, now, dtR) {
  const c = m.clock;
  c.scale = timeScale(m.slow);
  const dt = dtR * c.scale;
  c.gt += dt;
  c.hist.push([now, c.gt]);
  while (c.hist.length > 2 && now - c.hist[0][0] > 6000) c.hist.shift();

  if (m.state === 'intro') {
    if (now >= m.waitReal && !holdForPlayers(m, now)) {
      if (!m.toss0) prepareServe(m);
      startToss(m);
    }
  } else if (m.state === 'toss' || m.state === 'rally') {
    const p = m.plan;
    // 받는 사람 판정이 남아 있으면 타점 뒤의 사건(두 번째 바운드·바닥)은 미룹니다.
    const upto = p && !p.decided ? Math.min(c.gt, p.t) : c.gt;
    if (m.state === 'rally') processEvents(m, upto, true);
    if (m.plan && !m.plan.decided && (m.state === 'toss' || m.state === 'rally')) updatePlan(m, m.plan, now);
    if (m.state === 'rally' && (!m.plan || m.plan.decided)) processEvents(m, c.gt, true);
  } else if (m.state === 'point') {
    processEvents(m, c.gt, false);
    if (now >= m.waitReal) {
      if (m.winner != null || m.abandoned) finishMatch(m, now);
      else if (!holdForPlayers(m, now)) {
        const wait = betweenPoints(m, now);
        m.state = 'intro';
        m.waitReal = now + wait;
        prepareServe(m);
        pushState();
      }
    }
  } else if (m.state === 'over' && m.demo && now - m.overAt > 3500) {
    // 대기실 시연 경기는 끝나면 다시 시작합니다.
    Object.assign(m, newMatch(m.sides, true));
    view.setScore(0, 0, true);
  }
  updatePaddles(m, dtR, now);

  // 공
  let ball = null;
  if (m.flight && c.gt <= flightEnd(m.flight) && m.state !== 'over') {
    sampleFlight(m.flight, c.gt, _st);
    trailBuf.length = 0;
    const span = 0.06;
    const t0 = Math.max(m.flight.t0, c.gt - span);
    const N = 14;
    for (let i = 0; i < N; i++) trailBuf.push(sampleFlight(m.flight, t0 + ((c.gt - t0) * i) / (N - 1)).p.slice());
    const w = _st.w;
    const wm = Math.hypot(w[0], w[1], w[2]);
    ball = { visible: true, pos: _st.p.slice(), trail: c.gt - m.flight.t0 > 0.004 ? trailBuf.slice() : [], spinAxis: w, spinAngle: wm * dt * 0.035 };
  } else if (m.state === 'intro' && m.toss0) {
    ball = { visible: true, pos: [m.toss0[0], m.toss0[1] + Math.sin(now / 260) * 0.006, m.toss0[2]], trail: [] };
  }
  view.setBall(ball);
  for (const key of Object.keys(m.pads)) view.posePaddle(key, m.pads[key].pos, m.pads[key].q);
}

function drawHud(m) {
  const server = memberOf(m, m.serverKey);
  hud.score({
    a: t(TEAM[0].name), b: t(TEAM[1].name), ca: TEAM[0].color, cb: TEAM[1].color, s0: m.score[0], s1: m.score[1],
    serve: m.state === 'over' ? -1 : m.server, server: server ? `${t('서브')} · ${server.name}` : '', slow: m.slow ? t('슬로우 모드') : ''
  });
  // 라켓마다 이름표
  const tags = [];
  for (const side of [0, 1]) for (const pl of m.sides[side]) {
    const pad = m.pads[pl.key];
    const pr = view.project([pad.pos[0], pad.pos[1] + 0.2, pad.pos[2]]);
    if (!pr || pr.behind) continue;
    tags.push({ key: pl.key, x: pr.x, y: pr.y, name: pl.name, color: pl.color, team: TEAM[side].color, away: pl.kind === 'human' && !pl.bot && !playerInfo(pl.slot).connected });
  }
  hud.tags(tags);
  const p = m.plan;
  if (p && p.human && !p.decided && p.cued && m.flight) {
    const st = sampleFlight(m.flight, m.clock.gt);
    const pr = view.project(st.p);
    if (pr && !pr.behind) {
      const left = clamp((p.t - m.clock.gt) / p.timing.lead, 0, 1);
      // 링 아래 작은 글씨로 칠 손(포핸드/백핸드)을 알려 줍니다. 가운데 공(any)은 '아무 손'.
      const label = game.diff !== 'hard' ? '' : t(p.kind === 'serve' ? '서브' : p.zone === 'any' ? '아무 손이나' : HAND_KO[p.zone]);
      const dominant = controlFor(memberOf(m, p.lead)).dominantHand;
      hud.ring({ x: pr.x, y: pr.y, ball: pr.r, R: pr.r + 2 + left * window.innerHeight * 0.1, p: left, after: m.clock.gt > p.t, color: TEAM[p.side].color, label, side: p.kind === 'serve' ? 0 : strokeSide(p.zone, dominant) });
    } else hud.ring(null);
  } else hud.ring(null);
}

let last = performance.now();
function tick() {
  const now = performance.now();
  const dtR = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  const m = game.matches[0];
  updateMatch(m, now, dtR);
  if (game.phase === 'playing' && game.overAt && now >= game.overAt) endGame();

  const aspect = window.innerWidth / Math.max(1, window.innerHeight);
  const cam = game.phase === 'playing' ? broadcastCam(aspect) : overviewCam(now);
  // 개발용: ?cam=x,y,z,lx,ly,lz[,fov] 로 카메라를 고정해 같은 자리에서 모형을 비교합니다(없으면 아무것도 바뀌지 않음)
  if (DBG_CAM) Object.assign(cam, { pos: DBG_CAM.slice(0, 3), look: DBG_CAM.slice(3, 6), fov: DBG_CAM[6] || cam.fov });
  view.update(dtR);
  view.render(cam);

  // HUD
  hud.show(game.phase === 'playing');
  if (game.phase === 'playing') drawHud(game.matches[0]);
  requestAnimationFrame(tick);
}

// ================================================================
// 큰 화면의 Enter는 시작만 담당합니다.
window.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') startGame();
});

sfx.preload(); // 대기실에서 이 종목의 녹음을 미리 받아 둡니다
startDemo();
refreshTeams(true);
renderLobby();
requestAnimationFrame(tick);
// ?bots=N&autostart: 폰 없이 봇만으로 바로 시작(시험용).
if (AUTOSTART && BOTS > 0) {
  setTimeout(() => {
    if (game.phase === 'lobby' && !serverPlayers.length) startGame();
  }, 1200);
}

// 디버그: 콘솔에서 상태 보기
window.__pp = {
  game, view, hud, toGame, lobbyPlayers, startGame, endGame, backToLobby, TUNE, settings, board,
  get WINDOW() { return game.tune.window; },
  stats: () => game.stats,
  lastShot: () => game.matches[0]?.lastShot
};
