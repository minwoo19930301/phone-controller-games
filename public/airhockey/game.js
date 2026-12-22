// 에어하키 큰 화면: 방·대기실, 판 고르기(1명: CPU 상대, 2명: 1:1 직사각형 판, 3~10명: 정N각형 판 개인전), 물리 진행, 골·점수, 폰 입력 보간, CPU·시험용 봇, HUD.
// 서버는 방과 이벤트만 중계하고 판정은 모두 여기서 합니다.
import { createScene } from './scene.js';
import { RINK, createSim, tuneSim, addMallet, placePuck, step, aiTarget, padRegionOf, homeOf, clamp,
  polyGeom, puckCountFor, seatPad, seatTrap, seatServe, seatToWorld, worldToSeat, seatOfPoint, clampSeat, aiTargetPoly } from './physics.js';
import { sfx, audio, setHum, setQuiet, preloadSamples } from './sfx.js';

import { createSettings, fields, DIFF_LABEL, PLAYER_COLORS } from '/common/settings.js';
import { createTutorialBoard } from '/common/tutorial-board.js';
import { t, mountSwitcher } from '/common/i18n.js';
// 대기실에서 이 종목 녹음을 미리 받고, 소리가 꺼져 있으면 안내 칩을 띄웁니다.
preloadSamples();
document.addEventListener('visibilitychange', () => { if (document.hidden) setHum(0); });

const TARGET = 7; // 7점 먼저(2명까지)
const MAX = 10; // 서버 GAMES.airhockey.max 와 같게
const SLOT_INFO = {};
for (let s = 1; s <= MAX; s++) SLOT_INFO[s] = { name: `${s}P`, color: PLAYER_COLORS[s] || '#ffffff' };
// 3명 이상: 정N각형 판 개인전. 3분 경기, 끝날 때 1등이 같으면 서든데스(다음 골로 1등이 갈릴 때까지).
// 순위 = 넣은 골 − 먹은 골, 같으면 덜 먹은 사람. 마지막으로 친 사람이 득점, 골문 주인이 실점(자책골은 득점 없음).
const FFA_MS = 180000;
const FFA_GOAL_PAUSE = 1300; // 골 뒤 그 퍽이 먹은 사람 앞에 다시 나오기까지(다른 퍽은 계속 움직임)
const FFA_STALL_MS = 2500; // 아무도 못 닿는 가운데에서 거의 멈춘 퍽은 이 시간 뒤 누군가에게 밀어 줍니다
const FFA_HOLD_MS = 8000; // 한 사람 영역에 느린 퍽이 계속 있으면(8초 룰) 다른 사람에게 넘깁니다
// 사람 수에 따른 퍽 개수(난이도·속도): 4명까지 1개, 5~7명 2개, 8~10명 3개
const CPU_COLOR = '#b07bff';
const GOAL_PAUSE = 1900; // 골 뒤 쉬는 시간(ms)
const SERVE_MS = 700; // 퍽이 다시 나오는 연출
const RULE_MS = 8000; // 한쪽에 너무 오래 머물면 넘깁니다(8초 룰)
const HIT_GAP = 70; // 폰 진동 이벤트 최소 간격(ms)
const SKILL = {
  cpu: { maxV: 2.55, aimErr: 0.07, defErr: 0.085, aggro: 0.65, think: 0.1 },
  bot: { maxV: 3.0, aimErr: 0.06, defErr: 0.07, aggro: 0.75, think: 0.085 },
  auto: { maxV: 2.0, aimErr: 0.1, defErr: 0.11, aggro: 0.4, think: 0.12 }, // 연결이 끊긴 사람 자리 자동 수비
  demo: { maxV: 2.7, aimErr: 0.07, defErr: 0.08, aggro: 0.7, think: 0.09 },
  partner: { maxV: 2.35, aimErr: 0.08, defErr: 0.1, aggro: 0.6, think: 0.11 } // 사람과 같은 팀인 CPU(3명일 때): 난이도와 상관없이 든든하게
};
// 난이도. 어려움은 예전 그대로입니다. 보통은 예전 '쉬움' 값이고, 쉬움(기본)은 그보다 퍽이 더 느리고 골문이 더 넓고 겨냥 도움이 크고 상대 CPU 가 더 굼뜹니다.
// assist: 사람이 상대 쪽으로 친 퍽을 골문 쪽으로 꺾어 주는 비율(physics.js assistAim). 벽 맞혀 꺾어 넣기는 그대로 살립니다.
const DIFF = {
  easy: { goal: 0.48, maxPuck: 3.8, friction: 0.4, assist: 0.8, lift: 34, cpu: { maxV: 1.3, aimErr: 0.2, defErr: 0.24, aggro: 0.3, think: 0.2 } },
  normal: { goal: 0.42, maxPuck: 4.3, friction: 0.3, assist: 0.5, lift: 26, cpu: { maxV: 1.65, aimErr: 0.14, defErr: 0.17, aggro: 0.4, think: 0.16 } },
  hard: { goal: RINK.GOAL, maxPuck: 6.5, friction: 0.14, assist: 0, lift: 0, cpu: SKILL.cpu }
};
const DIFF_TONE = { easy: '#5ee07a', normal: '#8fd8ff', hard: '#ff7a59' };

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const BOTS = clamp(parseInt(params.get('bots'), 10) || 0, 0, MAX);
const AUTOSTART = params.has('autostart'); // 봇만 있고 폰이 없을 때만(모두 준비 규칙)
const num = (v, d = 0) => (v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
const kmh = (v) => Math.round(v * 3.6);

// 캔버스에 글자를 그리기 전에 글꼴을 기다립니다(최대 2초).
await Promise.race([
  Promise.all([document.fonts.load('400 64px Anton'), document.fonts.load('800 64px "Pretendard Variable"')]),
  new Promise((r) => setTimeout(r, 2000))
]).catch(() => {});
const view = createScene($('cv'));

// ================================================================
// 연결
// ================================================================
const socket = io({ transports: ['websocket', 'polling'], tryAllTransports: true });
let serverPlayers = [];
// 난이도: 큰 화면이 값을 갖고(이 화면 localStorage 에 기억) 폰 대기실·키보드 D 로 바꿉니다. 경기 중에는 잠급니다.
const settings = createSettings({
  game: 'airhockey',
  fields: [fields.difficulty()],
  onChange: () => {
    applyDifficulty();
    renderLobby();
    pushState();
  }
});
settings.attach(socket);
const diffCfg = () => DIFF[settings.difficulty()] || DIFF.easy;
// 연습(튜토리얼) 현황: 대기실에는 칸 안에, 결과 화면에서는 아래 가운데에 띄웁니다.
const lobbyBoard = createTutorialBoard({ mount: $('tutBox') });
lobbyBoard.attach(socket);
const overBoard = createTutorialBoard({ position: 'bottom' });
overBoard.attach(socket);
overBoard.hide(true);
let hadRoom = false; // 이 화면이 이미 방을 받은 적이 있는지(다시 연결된 경우만 fresh 를 '서버 재시작'으로 봅니다)
let autoStarted = false;
function send(event, data, slot) {
  if (!socket.connected) return;
  socket.emit('d2c', slot != null ? { event, slot, data } : { event, data });
}
socket.on('connect', () => {
  let saved = null;
  try { saved = sessionStorage.getItem('pcg-airhockey-room'); } catch (e) {}
  socket.emit('join', { role: 'display', game: 'airhockey', room: saved });
});
socket.on('room', async (r) => {
  try { sessionStorage.setItem('pcg-airhockey-room', r.code); } catch (e) {}
  serverPlayers = r.players || [];
  // 서버가 다시 떠서 방이 새로 만들어졌으면 진행 중이던 경기는 이어 갈 수 없으니 대기실로 돌아갑니다.
  if (r.fresh && hadRoom && game.phase !== 'lobby') backToLobby(t('서버가 다시 시작돼서 대기실로 돌아왔어요'));
  hadRoom = true;
  if (AUTOSTART && BOTS > 0 && !autoStarted && !serverPlayers.length) {
    autoStarted = true;
    setTimeout(() => startGame(), 1200);
  }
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
  pushState();
});
socket.on('players', (p) => {
  const before = new Set(serverPlayers.map((x) => x.slot));
  serverPlayers = p.players || [];
  for (const pl of serverPlayers) if (!before.has(pl.slot)) sfx.join();
  if (game.phase === 'playing') renameEnts();
  // 시험용 봇 자리에 진짜 폰이 들어오면 그 폰이 이어받습니다.
  if (game.phase === 'playing') {
    for (const e of game.ents) {
      if (e.kind === 'bot' && serverPlayers.some((x) => x.slot === e.slot && x.connected)) {
        e.kind = 'human';
        e.finger = null;
        e.input.samples.length = 0;
        renderTags();
      }
    }
    // Replace a free CPU seat without recreating the simulation or score. (N각형 판에는 CPU 자리가 없습니다)
    for (const p of game.ffa ? [] : serverPlayers.filter((x) => x.connected)) {
      if (game.ents.some((e) => e.slot === p.slot)) continue;
      const e = game.ents.find((x) => x.kind === 'cpu');
      if (!e) continue; // A full singles match remains intact until next game.
      Object.assign(e, { kind: 'human', slot: p.slot, name: p.name, color: p.color, label: String(p.slot), finger: null, manualUntil: 0 });
      e.input.samples.length = 0;
      e.m.assist = diffCfg().assist;
      game.stats[p.slot] = game.stats[p.slot] || { goals: 0, hits: 0, top: 0, own: 0 };
      game.teams = teamInfo(game.ents);
      view.setMallets(game.ents.map((x) => ({ id: x.id, color: x.color, label: x.label })));
      view.setTeams(game.teams[0].color, game.teams[1].color, game.teams[0].name, game.teams[1].name);
      renderTags(); updateBoards(); renderHud();
      toastJoin([p]);
    }
    // 자리가 없는 새 사람: 퍽이 멈춰 있으면 바로, 아니면 다음 골에 판을 다시 짭니다.
    const late = joiners().filter((p) => !before.has(p.slot));
    if (late.length && canReshape() && !(game.sub === 'countdown' || game.sub === 'serve' ? reshape() : false)) {
      note(t('{name} 님은 다음 골부터 함께해요', { name: late.map((p) => p.name).join(' · ') }), 2600);
    }
  }
  renderLobby();
  pushState();
});
socket.on('display_replaced', () => $('replaced').classList.remove('hidden'));
// 모두 준비 현황(서버): 대기실 자리 칸에 "준비 완료 ✓ / 준비 대기 / 연습 중" 을 보입니다.
socket.on('ready_state', (st) => {
  game.ready = new Set((st && st.ready) || []);
  renderLobby();
});
socket.on('tutorial', () => renderLobby());
// 경기 시작은 서버의 start_game(들어온 사람이 모두 준비)으로만 합니다. 폰이 없을 때만 Enter(시험)로 시작합니다.
socket.on('start_game', () => startGame());
socket.on('move', (d) => onMove(d));

// 대기실 참가자: 폰(서버 자리) + ?bots=N 시험용 봇(빈 자리부터 채움)
function lobbyPlayers() {
  const list = serverPlayers.map((p) => ({ ...p, bot: false }));
  let need = BOTS;
  for (let s = 1; s <= MAX && need > 0; s++) {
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
  sub: 'demo', // demo | countdown | live | goal | serve | final
  demo: true,
  sim: null,
  ents: [], // 말렛 주인: { id, slot, kind: human|bot|cpu, team: 0|1, side, lane, color, name, label, m, ai, input, pad }
  teams: [],
  score: [0, 0],
  stats: {},
  subAt: 0,
  subUntil: 0,
  count: 0,
  drop: null,
  serveSide: 1,
  rule: { half: null, since: 0 },
  winner: null,
  lastGoal: null,
  allGoneSince: null,
  touch: { last: null, team: [null, null] }, // 퍽을 놓은 뒤 마지막으로 친 말렛(전체·팀별)
  ready: new Set(), // 준비를 누른 자리(서버 ready_state)
  level: 'normal', // 이번 경기 난이도
  // N각형 판 개인전
  ffa: false,
  pts: [], // 자리마다 { goals, conc }
  pk: [], // 퍽마다 { st: live|gone|serve, until, seat, drop, slowSince, holdSeat, holdSince }
  clockEnd: 0, // 경기 끝 시각(performance.now 기준), 시작 전 0
  clockLeft: FFA_MS, // 3, 2, 1 뒤에 흐를 남은 시간
  reshapeAt: 0, // N각형 판: 골 뒤에 새 사람을 넣을 시각
  sudden: false
};
function resetTouch() {
  game.touch = { last: null, team: [null, null] };
}

// 사람 수에 따라 판을 고릅니다. 1명: 아래 vs CPU, 2명: 1:1(직사각형 판), 3~10명: 정N각형 판 개인전(자리 하나에 한 사람, CPU 없음).
// N각형 판의 자리 0 은 화면 아래, 그다음은 시계 방향입니다.
function makeTeams(list) {
  if (list.length >= 3) {
    return list.slice(0, MAX).map((p, i) => ({
      team: i, seat: i, side: i, lane: 'full', slot: p.slot,
      kind: p.bot ? 'bot' : 'human', name: p.name, color: p.color, label: String(p.slot)
    }));
  }
  const P = list.slice(0, 2);
  const seats = [[0, 'full'], [1, 'full']];
  const out = [];
  seats.forEach(([team, lane], i) => {
    const p = P[i];
    out.push({
      team, lane, side: team === 0 ? 1 : -1,
      slot: p ? p.slot : null,
      kind: p ? (p.bot ? 'bot' : 'human') : 'cpu',
      name: p ? p.name : 'CPU',
      color: p ? p.color : CPU_COLOR,
      label: p ? String(p.slot) : 'C'
    });
  });
  return out;
}
function teamInfo(seats) {
  if (seats.length >= 3) return seats.map((s) => ({ side: 'seat', color: s.color, name: s.name, members: [s] }));
  return [0, 1].map((t) => {
    const mem = seats.filter((s) => s.team === t);
    return { side: t === 0 ? 'bottom' : 'top', color: mem[0].color, name: mem.map((m) => m.name).join(' · '), members: mem };
  });
}

// CPU 실력: 상대 팀 CPU 는 난이도를 따르고, 사람과 같은 팀인 CPU(3명일 때 빈자리)는 늘 든든하게 둡니다.
function cpuSkill(seat, seats) {
  const withHuman = seats.some((o) => o !== seat && o.team === seat.team && o.kind !== 'cpu');
  return withHuman ? SKILL.partner : diffCfg().cpu;
}
function buildMatch(seats, demo) {
  const d = diffCfg();
  const ffa = seats.length >= 3;
  const sim = createSim(d, ffa ? { n: seats.length, pucks: puckCountFor(seats.length) } : {});
  if (ffa) view.setPoly(sim.geo, seats.map((s) => s.color));
  else {
    view.setPoly(null);
    view.setGoal(sim.goal);
  }
  game.ffa = ffa;
  const ents = seats.map((s, i) => {
    const m = addMallet(sim, i, s.side, s.lane);
    // 사람(시험용 봇 포함)이 친 퍽만 겨냥 도우미를 받습니다. N각형 판은 겨냥 도우미가 없습니다(골문이 여러 개라).
    m.assist = !demo && !ffa && s.kind !== 'cpu' ? d.assist : 0;
    const skill = demo ? SKILL.demo : s.kind === 'cpu' ? cpuSkill(s, seats) : s.kind === 'bot' ? SKILL.bot : SKILL.auto;
    return {
      ...s, id: i, m,
      ai: { ...skill, state: '', next: 0, err: 0, aimX: 0, bank: 0 },
      skill,
      pad: ffa ? seatPad(sim.geo) : padRegionOf(s.side, s.lane),
      input: { samples: [], offset: null, offsetAt: 0, jitter: 8, lastAt: 0 },
      finger: null, // 봇·키보드의 가상 손가락(패드 0..1)
      manualUntil: 0,
      lastHitSent: 0,
      awaySince: null
    };
  });
  game.sim = sim;
  game.ents = ents;
  game.teams = teamInfo(seats);
  // 지난 경기(마지막 골·데모 골)의 퍽 떨어짐 연출과 8초 룰 기록을 지웁니다.
  game.drop = null;
  game.rule = { half: null, since: performance.now() };
  view.setMallets(ents.map((e) => ({ id: e.id, color: e.color, label: e.label })));
  if (!ffa) view.setTeams(game.teams[0].color, game.teams[1].color, game.teams[0].name, game.teams[1].name);
}

function startDemo() {
  game.demo = true;
  game.phase = 'lobby';
  game.sub = 'demo';
  game.score = [0, 0];
  setQuiet(true);
  const seats = [
    { team: 0, lane: 'full', side: 1, slot: null, kind: 'cpu', name: '1P', color: SLOT_INFO[1].color, label: '1' },
    { team: 1, lane: 'full', side: -1, slot: null, kind: 'cpu', name: '2P', color: SLOT_INFO[2].color, label: '2' }
  ];
  buildMatch(seats, true);
  placePuck(game.sim, 0, 0.3);
  game.sim.puck.live = true;
  updateBoards();
}

function startGame() {
  if (game.phase === 'playing') return;
  const list = lobbyPlayers().filter((p) => p.connected);
  if (!list.length) {
    lobbyMessage(t('폰을 먼저 연결해 주세요. QR을 찍고 참가하기를 누르면 자리가 생겨요.'));
    return;
  }
  if (!settings.requireAnswered()) return;
  settings.lock(true);
  lobbyBoard.hide(true);
  overBoard.hide(true);
  game.level = settings.difficulty();
  audio();
  setQuiet(false);
  game.demo = false;
  game.phase = 'playing';
  game.score = [0, 0];
  game.winner = null;
  game.lastGoal = null;
  game.allGoneSince = null;
  game.stats = {};
  for (const p of list) game.stats[p.slot] = { goals: 0, hits: 0, top: 0, own: 0, conc: 0 };
  buildMatch(makeTeams(list), false);
  if (game.ffa) {
    const n = game.ents.length;
    game.pts = game.ents.map(() => ({ goals: 0, conc: 0 }));
    game.score = game.ents.map(() => 0);
    game.sudden = false;
    game.clockEnd = 0;
    game.clockLeft = FFA_MS;
    placeFfaPucks(n);
  } else {
    for (const e of game.ents) {
      const h = homeOf(e.side, e.lane);
      e.m.x = e.m.tx = h.x;
      e.m.z = e.m.tz = h.z;
    }
    // 첫 퍽은 가운데에 놓고 3, 2, 1 뒤에 풀어 줍니다(먼저 치는 쪽이 공격).
    placePuck(game.sim, 0, 0);
    resetTouch();
    game.sim.puck.live = false;
  }
  game.reshapeAt = 0;
  setSub('countdown', 3200);
  game.count = 4;
  callout(t('준비'), game.ffa ? t('{n}명 개인전 · 퍽 {k}개 · 3분', { n: game.ents.length, k: game.sim.pucks.length }) : `${game.teams[0].name}  vs  ${game.teams[1].name}`, 'ready', 780);
  $('lobby').classList.add('hidden');
  $('over').classList.add('hidden');
  $('hud').classList.remove('hidden');
  $('hud').classList.toggle('ffa', game.ffa);
  $('join').classList.remove('hidden');
  renderTags();
  renderGoalTags();
  clockShown = '';
  updateBoards();
  renderHud();
  setHum(0.05);
  pushState();
}

// 첫 퍽들은 서로 다른 사람 앞(영역 안)에 놓고 3, 2, 1 뒤에 풀어 줍니다. 가운데는 아무도 못 닿습니다.
function placeFfaPucks(n) {
  const order = game.ents.map((e) => e.seat).sort(() => Math.random() - 0.5);
  game.pk = game.sim.pucks.map((p, i) => {
    servePlace(p, order[i % n]);
    return { st: 'wait', until: 0, seat: order[i % n], drop: null, slowSince: 0, holdSeat: -1, holdSince: 0 };
  });
}

// 폰에서 이름을 바꾸면 판에 있는 이름표·점수판도 따라갑니다.
function renameEnts() {
  let changed = false;
  for (const e of game.ents) {
    const p = e.slot != null && serverPlayers.find((x) => x.slot === e.slot);
    if (p && p.name && p.name !== e.name) { e.name = p.name; changed = true; }
  }
  if (!changed) return;
  game.teams = teamInfo(game.ents);
  if (!game.ffa) view.setTeams(game.teams[0].color, game.teams[1].color, game.teams[0].name, game.teams[1].name);
  renderTags(); renderGoalTags(); updateBoards(); renderHud();
}

// ---------- 경기 중 합류 ----------
// 아직 판에 자리가 없는 폰(들)
function joiners() {
  return serverPlayers.filter((p) => p.connected && !game.ents.some((e) => e.slot === p.slot));
}
function canReshape() {
  return game.phase === 'playing' && !game.demo && game.sub !== 'final';
}
// 사람 수만큼 판을 다시 짭니다(직사각형 → N각형, N각형 → N+1각형). 있던 사람의 골·실점·기록과 남은 시간은 그대로입니다.
function reshape() {
  game.reshapeAt = 0;
  const add = joiners();
  if (!add.length || !canReshape()) return false;
  const old = game.ents.filter((e) => e.kind !== 'cpu');
  if (old.length + add.length < 3) return false; // CPU 자리는 'players' 에서 바로 이어받습니다
  const carry = new Map(old.map((e) => [e.slot, game.ffa
    ? { ...game.pts[e.id] }
    : { goals: game.score[e.team], conc: game.score[1 - e.team] }]));
  const left = game.ffa && game.clockEnd ? Math.max(1000, game.clockEnd - performance.now()) : game.ffa ? game.clockLeft : FFA_MS;
  const sudden = game.ffa && game.sudden;
  buildMatch(makeTeams([
    ...old.map((e) => ({ slot: e.slot, name: e.name, color: e.color, bot: e.kind === 'bot' })),
    ...add.map((p) => ({ ...p, bot: false }))
  ]), false);
  for (const p of add) game.stats[p.slot] = game.stats[p.slot] || { goals: 0, hits: 0, top: 0, own: 0, conc: 0 };
  game.pts = game.ents.map((e) => carry.get(e.slot) || { goals: 0, conc: 0 });
  game.score = game.pts.map((p) => p.goals);
  game.sudden = sudden;
  game.clockEnd = 0;
  game.clockLeft = left;
  placeFfaPucks(game.ents.length);
  setSub('countdown', 2400);
  game.count = 4;
  ruleNote(null);
  ffaHoldNote(null);
  $('hud').classList.add('ffa');
  renderTags();
  renderGoalTags();
  clockShown = '';
  renderHud();
  toastJoin(add);
  pushState();
  return true;
}
function toastJoin(list) {
  note(t('{name} 님 합류', { name: list.map((p) => p.name).join(' · ') }), 2600);
}

function backToLobby(why) {
  settings.lock(false);
  renderGoalTags(true);
  ruleNote(null);
  ffaHoldNote(null);
  lobbyBoard.hide(false);
  overBoard.hide(true);
  $('hud').classList.add('hidden');
  $('join').classList.add('hidden');
  $('over').classList.add('hidden');
  $('lobby').classList.remove('hidden');
  note('');
  setHum(0);
  startDemo();
  renderTags();
  renderLobby();
  if (why) lobbyMessage(why);
  pushState();
}

function endGame() {
  game.phase = 'over';
  game.sub = 'over';
  // 결과 화면에서는 다음 판 난이도를 바꿀 수 있습니다(폰 대기 화면·키보드 D).
  settings.lock(false);
  overBoard.hide(false);
  setHum(0);
  $('hud').classList.add('hidden');
  $('tags').classList.add('off');
  note('');
  ruleNote(null);
  ffaHoldNote(null);
  if (game.ffa) {
    endGameFfa();
    return;
  }
  const w = game.winner;
  const T = game.teams;
  $('podium').classList.remove('ffa');
  $('overTitle').textContent = t('{name} 승리', { name: T[w].name });
  $('overTitle').style.setProperty('--c', T[w].color);
  $('overScore').innerHTML = `<b style="color:${T[0].color}">${game.score[0]}</b><i>:</i><b style="color:${T[1].color}">${game.score[1]}</b>`;
  const rows = game.ents.map((e) => ({ e, st: e.slot != null ? game.stats[e.slot] : null, win: e.team === w }));
  rows.sort((a, b) => (b.win - a.win) || ((b.st ? b.st.goals : -1) - (a.st ? a.st.goals : -1)) || ((b.st ? b.st.top : 0) - (a.st ? a.st.top : 0)));
  const box = $('podium');
  box.innerHTML = '';
  rows.forEach((r, i) => {
    const el = document.createElement('div');
    el.className = 'r' + (r.win ? ' win' : '');
    el.style.setProperty('--c', r.e.color);
    el.style.animationDelay = `${0.15 + i * 0.12}s`;
    const st = r.st || { goals: 0, hits: 0, top: 0 };
    el.innerHTML = `<span class="rank">${i + 1}</span><span class="who">${r.e.name}</span>` +
      `<span class="res">${t(r.win ? '승' : '패')}</span>` +
      `<span class="num"><b>${r.st ? st.goals : '-'}</b><span>${t('골')}</span></span>` +
      `<span class="num"><b>${r.st ? st.hits : '-'}</b><span>${t('타격')}</span></span>` +
      `<span class="num"><b>${r.st && st.top ? kmh(st.top) : '-'}</b><span>${t('최고 km/h')}</span></span>`;
    box.appendChild(el);
  });
  $('over').classList.remove('hidden');
  sfx.win();
  pushState();
}

// N각형 판 결과: 순위표(최대 10줄). 골 · 실점 · 득실 · 타격 · 최고 속도
function endGameFfa() {
  const rank = ffaRank();
  const w = rank[0];
  game.winner = w.id;
  $('overTitle').textContent = t('{name} 승리', { name: w.name });
  $('overTitle').style.setProperty('--c', w.color);
  const pw = game.pts[w.id];
  $('overScore').innerHTML = `<b style="color:${w.color}">${signed(pw.goals - pw.conc)}</b><i>·</i><small>${t('{n}명 개인전', { n: game.ents.length })}</small>`;
  const box = $('podium');
  box.innerHTML = '';
  box.classList.add('ffa');
  rank.forEach((e, i) => {
    const pt = game.pts[e.id];
    const st = game.stats[e.slot] || { goals: 0, hits: 0, top: 0 };
    const el = document.createElement('div');
    el.className = 'r' + (i === 0 ? ' win' : '');
    el.style.setProperty('--c', e.color);
    el.style.animationDelay = `${0.1 + i * 0.07}s`;
    el.innerHTML = `<span class="rank">${i + 1}</span><span class="who">${e.name}</span>` +
      `<span class="num"><b>${pt.goals}</b><span>${t('골')}</span></span>` +
      `<span class="num"><b>${pt.conc}</b><span>${t('실점')}</span></span>` +
      `<span class="num diff"><b>${signed(pt.goals - pt.conc)}</b><span>${t('득실')}</span></span>` +
      `<span class="num"><b>${st.hits}</b><span>${t('타격')}</span></span>` +
      `<span class="num"><b>${st.top ? kmh(st.top) : '-'}</b><span>${t('최고 km/h')}</span></span>`;
    box.appendChild(el);
  });
  renderGoalTags(true);
  $('over').classList.remove('hidden');
  sfx.win();
  pushState();
}
const signed = (v) => (v > 0 ? `+${v}` : String(v));
// 순위: 득실(골 − 실점) 큰 순, 같으면 실점 적은 순, 그다음 골 많은 순
function ffaRank() {
  return game.ents.slice().sort((a, b) => {
    const A = game.pts[a.id];
    const B = game.pts[b.id];
    return (B.goals - B.conc) - (A.goals - A.conc) || A.conc - B.conc || B.goals - A.goals || a.seat - b.seat;
  });
}
// 1등이 혼자인지(득실·실점이 둘 다 같으면 공동 1등)
function ffaLeaderAlone() {
  const r = ffaRank();
  if (r.length < 2) return true;
  const A = game.pts[r[0].id];
  const B = game.pts[r[1].id];
  return A.goals - A.conc !== B.goals - B.conc || A.conc !== B.conc;
}

function setSub(sub, ms) {
  game.sub = sub;
  game.subAt = performance.now();
  game.subUntil = game.subAt + (ms || 0);
}

// ================================================================
// 폰 입력: move { x, y (0..1, 화면 기준 패드 안 위치), t (폰 시각 ms) }
// 폰 시각과 도착 시각의 차이로 시계를 맞추고, 조금 늦춰서 표본 사이를 보간합니다(네트워크 떨림 숨기기).
// ================================================================
function entBySlot(slot) {
  return game.ents.find((e) => e.slot === slot && e.kind !== 'cpu');
}
function onMove(d) {
  if (game.demo || game.phase !== 'playing' || !d) return;
  const ent = entBySlot(Number(d.slot));
  if (!ent) return;
  const x = clamp(num(d.x, 0.5), 0, 1);
  const y = clamp(num(d.y, 0.5), 0, 1);
  const now = performance.now();
  const t = num(d.t, now);
  const inp = ent.input;
  const off = now - t;
  // 가장 빨리 도착한 표본 기준(최솟값)으로 시계를 맞추되, 천천히 풀어 줘서 경로가 바뀌어도 따라갑니다.
  if (inp.offset != null) inp.offset += (now - inp.offsetAt) * 0.02;
  if (inp.offset == null || off < inp.offset || Math.abs(off - inp.offset) > 1500) {
    if (inp.offset != null && Math.abs(off - inp.offset) > 1500) inp.samples.length = 0;
    inp.offset = off;
  }
  inp.offsetAt = now;
  const late = Math.max(0, off - inp.offset);
  inp.jitter += (late - inp.jitter) * 0.08;
  const r = ent.pad;
  const lt = t + inp.offset;
  const last = inp.samples[inp.samples.length - 1];
  if (last && lt <= last.lt) return; // 순서가 뒤바뀐 표본은 버림
  let wx = r.x0 + x * (r.x1 - r.x0);
  let wz = r.z0 + y * (r.z1 - r.z0);
  // N각형 판: 패드는 내 자리 좌표(u, v)라 세계 좌표로 돌립니다.
  if (game.ffa) [wx, wz] = seatToWorld(game.sim.geo, ent.seat, wx, wz);
  inp.samples.push({ lt, x: wx, z: wz });
  if (inp.samples.length > 16) inp.samples.shift();
  inp.lastAt = now;
}
// 보간된 손가락 위치 → 말렛 목표
function inputTarget(ent, now) {
  const inp = ent.input;
  const s = inp.samples;
  if (!s.length) return null;
  const buf = clamp(inp.jitter * 1.3 + 10, 10, 60);
  const tp = now - buf;
  if (tp <= s[0].lt) return s[0];
  for (let i = s.length - 1; i >= 0; i--) {
    if (s[i].lt <= tp) {
      const a = s[i];
      const b = s[i + 1];
      if (b) {
        const u = (tp - a.lt) / Math.max(1, b.lt - a.lt);
        return { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u };
      }
      // 마지막 표본 뒤: 직전 속도로 조금만(30ms) 내다봅니다.
      const p = s[i - 1];
      if (!p || now - inp.lastAt > 120) return a;
      const ahead = Math.min(30, tp - a.lt);
      const dt = Math.max(1, a.lt - p.lt);
      return { x: a.x + ((a.x - p.x) / dt) * ahead, z: a.z + ((a.z - p.z) / dt) * ahead };
    }
  }
  return s[s.length - 1];
}

// 가상 손가락(봇·키보드·마우스)을 폰과 같은 move 로 보냅니다.
function fingerMove(ent, fx, fy, latency) {
  const data = { slot: ent.slot, x: fx, y: fy, t: performance.now() };
  if (latency > 0) setTimeout(() => onMove(data), latency);
  else onMove(data);
}
function toPad(ent, x, z) {
  const r = ent.pad;
  if (game.ffa) [x, z] = worldToSeat(game.sim.geo, ent.seat, x, z);
  return [clamp((x - r.x0) / (r.x1 - r.x0), 0, 1), clamp((z - r.z0) / (r.z1 - r.z0), 0, 1)];
}

// ================================================================
// CPU·봇·자동 수비
// ================================================================
let botClock = 0;
// botDt: 봇이 손가락을 움직일 차례면 지난 뒤 흐른 시간(초), 아니면 0
function think(now, botDt) {
  const sim = game.sim;
  for (const e of game.ents) {
    let mode = e.kind;
    if (game.demo) mode = 'cpu';
    if (mode === 'human') {
      const info = playerInfo(e.slot);
      if (!info.connected) {
        if (!e.awaySince) e.awaySince = now;
        // 연결이 끊긴 지 2.5초가 지나면 그 자리는 자동으로 막습니다.
        if (now - e.awaySince > 2500) mode = 'auto';
      } else {
        e.awaySince = null;
      }
    }
    if (mode === 'bot' && now < e.manualUntil) continue;
    if (mode === 'cpu' || mode === 'auto') {
      const skill = game.demo ? SKILL.demo : mode === 'auto' ? SKILL.auto : e.skill;
      if (now >= e.ai.next) {
        Object.assign(e.ai, { maxV: skill.maxV, aimErr: skill.aimErr, defErr: skill.defErr, aggro: skill.aggro });
        e.ai.next = now + skill.think * 1000 * (0.8 + Math.random() * 0.4);
        const t = game.ffa ? aiTargetPoly(sim, e.m, e.ai) : aiTarget(sim, e.m, e.ai);
        e.m.tx = t.x;
        e.m.tz = t.z;
      }
      e.m.maxV = skill.maxV;
      e.input.samples.length = 0;
      continue;
    }
    if (mode === 'bot') {
      // 봇: 같은 판단으로 손가락을 움직이고 40Hz 로 move 를 보냅니다(지연 15~45ms 흉내).
      if (!botDt) continue;
      if (now >= e.ai.next) {
        e.ai.next = now + e.skill.think * 1000 * (0.8 + Math.random() * 0.4);
        e.ai.goal = game.ffa ? aiTargetPoly(sim, e.m, e.ai) : aiTarget(sim, e.m, e.ai);
      }
      if (!e.finger) e.finger = { x: e.m.x, z: e.m.z };
      const g = e.ai.goal || { x: e.m.x, z: e.m.z };
      const dt = Math.min(0.06, botDt);
      const dx = g.x - e.finger.x;
      const dz = g.z - e.finger.z;
      const dl = Math.hypot(dx, dz);
      const mv = e.skill.maxV * dt;
      if (dl > mv) {
        e.finger.x += (dx / dl) * mv;
        e.finger.z += (dz / dl) * mv;
      } else {
        e.finger.x = g.x;
        e.finger.z = g.z;
      }
      const [fx, fy] = toPad(e, e.finger.x, e.finger.z);
      fingerMove(e, fx, fy, 15 + Math.random() * 30);
    }
  }
}

// ================================================================
// 매 프레임: 입력 → 물리 → 사건(타격·벽·골)
// ================================================================
function updateInputs(now) {
  for (const e of game.ents) {
    if (e.kind === 'cpu' || game.demo) continue;
    if (e.kind === 'human' && e.awaySince && now - e.awaySince > 2500) continue;
    const t = inputTarget(e, now);
    if (t) {
      e.m.tx = t.x;
      e.m.tz = t.z;
    }
    e.m.maxV = 9;
  }
}

function strength(rel) {
  return clamp(rel / 5, 0.05, 1);
}
// '강슛' 기준: 이 판 퍽 최고 속도의 78%(어려움 5.1m/s, 쉬움 3.4m/s)
const fastShot = () => (game.sim ? game.sim.maxPuck : 6.5) * 0.78;

function handleEvents(events, now) {
  for (const ev of events) {
    if (ev.type === 'hit') {
      const e = game.ents[ev.id];
      const q = strength(ev.rel);
      if (!game.ffa) {
        game.touch.last = e.id;
        game.touch.team[e.team] = e.id;
      }
      sfx.hit(q, ev.x);
      view.hitFx(ev.x, ev.z, e.color, q);
      if (game.demo) continue;
      if (e.slot != null && game.stats[e.slot]) {
        const st = game.stats[e.slot];
        st.hits += 1;
        st.top = Math.max(st.top, ev.shot != null ? ev.shot : ev.speed); // 상한 전 타구 속도(모두 23km/h 로 같아지지 않게)
        // 친 폰만 진동합니다(폰은 이 신호로 진동·번쩍·딸깍 소리). 세게 친 슛은 더 굵게.
        if (now - e.lastHitSent > HIT_GAP && e.kind === 'human') {
          e.lastHitSent = now;
          send('hit', { strength: +q.toFixed(2), strong: ev.speed > fastShot() }, e.slot);
        }
      }
      if (ev.speed > fastShot()) speedFlash(ev.speed, e);
    } else if (ev.type === 'wall') {
      const q = clamp(ev.speed / 5, 0.05, 1);
      sfx.wall(q, ev.x);
      view.wallFx(ev.x, ev.z, q);
    } else if (ev.type === 'post') {
      sfx.post(clamp(ev.speed / 5, 0.1, 1), ev.x);
    } else if (ev.type === 'goal') {
      if (game.ffa) onGoalFfa(ev, now);
      else onGoal(ev, now);
    }
  }
}

function onGoal(ev, now) {
  const into = ev.side; // +1: 아래 골문(아래 팀이 먹음)
  const scoring = into > 0 ? 1 : 0;
  game.drop = { t0: now, x: ev.x, z: ev.z, into };
  if (game.demo) {
    view.goalFx(scoring === 0 ? 'A' : 'B', into, game.teams[scoring].color);
    game.score[scoring] += 1;
    if (game.score[scoring] >= TARGET) game.score = [0, 0];
    updateBoards(scoring === 0 ? 'A' : 'B');
    setSub('goal', 1600);
    game.serveSide = into;
    return;
  }
  // 득점자: 넣은 팀에서 마지막으로 친 사람. 상대 말렛에 맞고 굴절돼 들어가도 그 사람 골입니다.
  // 넣은 팀이 퍽을 한 번도 안 건드렸으면 마지막으로 친 사람의 자책골입니다.
  const shooterId = game.touch.team[scoring];
  const lastId = game.touch.last;
  const shooter = shooterId != null ? game.ents[shooterId] : null;
  const own = !shooter && lastId != null;
  const by = shooter || (lastId != null ? game.ents[lastId] : null);
  const deflected = Boolean(shooter && lastId != null && game.ents[lastId].team !== scoring);
  game.score[scoring] += 1;
  if (by && by.slot != null && game.stats[by.slot]) {
    if (own) game.stats[by.slot].own += 1;
    else game.stats[by.slot].goals += 1;
  }
  const T = game.teams[scoring];
  const final = game.score[scoring] >= TARGET;
  game.lastGoal = { team: scoring, by: by ? by.slot : null, own };
  view.goalFx(scoring === 0 ? 'A' : 'B', into, T.color);
  sfx.goal(final);
  const who = own ? t('{name} 자책골', { name: by.name }) : by ? t(deflected ? '{name} 득점 · 굴절' : '{name} 득점', { name: by.name }) : t('{name} 득점', { name: T.name });
  callout(final ? 'WIN' : 'GOAL!', final ? t('{name} 승리!', { name: T.name }) : who, final ? 'win' : 'goal', final ? 3000 : 1700, T.color);
  send('goal', { scorer: own ? null : by ? by.slot : null, team: scoring, own, score: game.score.slice(), final });
  updateBoards(scoring === 0 ? 'A' : 'B');
  renderHud(scoring);
  game.serveSide = into;
  if (final) {
    game.winner = scoring;
    setSub('final', 3000);
  } else {
    setSub('goal', GOAL_PAUSE);
  }
  pushState();
}

// N각형 판 골: 그 퍽만 골문 홈으로 떨어지고, 잠깐 뒤 먹은 사람 앞에 다시 나옵니다. 다른 퍽은 계속 움직입니다.
function onGoalFfa(ev, now) {
  const owner = game.ents[ev.seat];
  const by = ev.by != null ? game.ents[ev.by] : null;
  const own = Boolean(by && by.id === owner.id);
  const scorer = by && !own ? by : null;
  const pk = game.pk[ev.pi];
  if (pk) {
    const f = game.sim.geo.seats[ev.seat];
    pk.st = 'gone';
    pk.until = now + FFA_GOAL_PAUSE;
    pk.seat = owner.seat; // 먹은 사람에게 다시 줍니다
    pk.drop = { t0: now, x: ev.x, z: ev.z, nx: f.nx, nz: f.nz };
    pk.slowSince = 0;
    pk.holdSince = 0;
  }
  game.pts[owner.id].conc += 1;
  if (owner.slot != null && game.stats[owner.slot]) game.stats[owner.slot].conc += 1;
  if (scorer) {
    game.pts[scorer.id].goals += 1;
    game.score[scorer.id] += 1;
    if (scorer.slot != null && game.stats[scorer.slot]) game.stats[scorer.slot].goals += 1;
  } else if (own && owner.slot != null && game.stats[owner.slot]) {
    game.stats[owner.slot].own += 1;
  }
  view.goalFxPoly(owner.seat, scorer ? scorer.color : owner.color);
  sfx.goal(false);
  const sub = scorer ? t('{a} → {b}', { a: scorer.name, b: owner.name }) : own ? t('{name} 자책골', { name: owner.name }) : t('{name} 실점', { name: owner.name });
  callout('GOAL!', sub, 'goal', 1200, scorer ? scorer.color : owner.color);
  if (joiners().length) game.reshapeAt = now + FFA_GOAL_PAUSE;
  send('goal', { ffa: true, scorer: scorer ? scorer.slot : null, conceded: owner.slot, own, pts: ffaPtsBySlot() });
  renderHud(scorer ? scorer.id : null);
  renderGoalTags();
  if (game.sudden && ffaLeaderAlone()) ffaFinish();
  pushState();
}
function ffaPtsBySlot() {
  const out = {};
  for (const e of game.ents) if (e.slot != null) out[e.slot] = { goals: game.pts[e.id].goals, conc: game.pts[e.id].conc };
  return out;
}
function ffaFinish() {
  if (game.sub === 'final') return;
  const w = ffaRank()[0];
  game.winner = w.id;
  for (const p of game.sim.pucks) p.live = false;
  callout('WIN', t('{name} 승리!', { name: w.name }), 'win', 3000, w.color);
  sfx.goal(true);
  setSub('final', 3000);
  pushState();
}
// 퍽을 자리 seat 앞(그 사람 영역 가운데쯤)에 놓습니다. 다른 퍽이 같은 자리에 있으면 옆으로 비킵니다.
function servePlace(p, seat) {
  const G = game.sim.geo;
  const sv = seatServe(G);
  let u = (Math.random() - 0.5) * 0.12;
  for (const q of game.sim.pucks) {
    if (q === p) continue;
    const [qu, qv] = worldToSeat(G, seat, q.x, q.z);
    if (Math.abs(qv - sv.v) < 0.15 && Math.abs(qu - u) < 0.14) u += qu > u ? -0.2 : 0.2;
  }
  const [x, z] = seatToWorld(G, seat, u, sv.v);
  placePuck(game.sim, x, z, p);
  p.live = false;
}
// N각형 판 진행: 퍽마다 다시 나오기, 시계, 멈춘 퍽 처리
function ffaTick(now) {
  if (game.reshapeAt && now >= game.reshapeAt && reshape()) return;
  const G = game.sim.geo;
  game.pk.forEach((pk, i) => {
    const p = game.sim.pucks[i];
    if (pk.st === 'gone' && now >= pk.until) {
      servePlace(p, pk.seat);
      pk.st = 'serve';
      pk.until = now + SERVE_MS;
      pk.drop = null;
      sfx.serve();
    } else if (pk.st === 'serve' && now >= pk.until) {
      p.live = true;
      pk.st = 'live';
      pk.slowSince = 0;
      pk.holdSince = 0;
    }
    if (pk.st !== 'live' || !p.live) return;
    // 멈춘 퍽: 가운데(아무 영역 밖)는 2.5초, 한 사람 영역 안은 8초 뒤 다른 사람에게 밀어 줍니다.
    const sp = Math.hypot(p.vx, p.vz);
    const k = seatOfPoint(G, p.x, p.z);
    // 그 자리 말렛이 닿을 수 있는 곳인지(영역 안으로 자른 점과 퍽 사이가 말렛+퍽 반지름보다 가까움)
    const [cx, cz] = clampSeat(G, k, p.x, p.z);
    const reach = Math.hypot(cx - p.x, cz - p.z) < RINK.MR + RINK.PR + 0.01;
    if (sp < (reach ? 1.2 : 0.5)) {
      if (!pk.slowSince || pk.holdSeat !== (reach ? k : -1)) {
        pk.slowSince = now;
        pk.holdSeat = reach ? k : -1;
      }
      const lim = reach ? FFA_HOLD_MS : FFA_STALL_MS;
      if (reach && now - pk.slowSince > lim - 5000) ffaHoldNote(game.ents[k], lim - (now - pk.slowSince));
      if (now - pk.slowSince > lim) {
        let to = Math.floor(Math.random() * (G.n - (reach ? 1 : 0)));
        if (reach && to >= k) to += 1;
        const [tx, tz] = seatToWorld(G, to, 0, seatServe(G).v);
        const dx = tx - p.x;
        const dz = tz - p.z;
        const dl = Math.hypot(dx, dz) || 1;
        const go = Math.min(2.4, 1.0 + dl * 0.9);
        p.vx = (dx / dl) * go;
        p.vz = (dz / dl) * go;
        p.lastTouch = null;
        pk.slowSince = 0;
        view.hitFx(p.x, p.z, '#ffffff', 0.5);
        sfx.whistle();
        if (reach) note(t('8초가 지나 퍽이 다른 사람에게 넘어갔어요'), 2000);
        ffaHoldNote(null);
      }
    } else {
      if (pk.slowSince && pk.holdSeat >= 0) ffaHoldNote(null);
      pk.slowSince = 0;
    }
  });
  // 시계: 3분이 끝나면 1등이 혼자일 때 끝, 아니면 서든데스
  if (game.sub === 'live' && game.clockEnd && now >= game.clockEnd && !game.sudden) {
    if (ffaLeaderAlone()) ffaFinish();
    else {
      game.sudden = true;
      callout(t('서든데스'), t('다음 골로 1등이 갈리면 끝나요'), 'ready', 2200, '#ffd23a');
      sfx.whistle();
      pushState();
    }
  }
}
let holdShown = null;
function ffaHoldNote(e, left) {
  if (!e) {
    if (holdShown) {
      $('rule').classList.remove('on');
      holdShown = null;
    }
    return;
  }
  holdShown = e.id;
  const el = $('rule');
  el.classList.add('on');
  el.textContent = t('{name} · {n}초 안에 쳐 내세요', { name: e.name, n: Math.max(0, Math.ceil(left / 1000)) });
}

function serve() {
  if (reshape()) return;
  // 골을 먹은 쪽에 퍽을 놓습니다. 2:2 면 그 팀의 두 레인 중 하나에.
  const s = game.serveSide;
  const doubles = game.ents.length > 2;
  const x = doubles ? (Math.random() < 0.5 ? -1 : 1) * 0.22 : (Math.random() - 0.5) * 0.12;
  placePuck(game.sim, x, s * 0.42);
  resetTouch();
  game.sim.puck.live = false;
  game.drop = null;
  setSub('serve', SERVE_MS);
  sfx.serve();
  if (!game.demo) pushState();
}

function updateRule(now) {
  const p = game.sim.puck;
  if (!p.live) {
    game.rule.half = null;
    return;
  }
  // 느린 퍽이 한쪽 반(또는 가운데 줄 위)에 계속 머무는 시간을 잽니다.
  const slow = Math.hypot(p.vx, p.vz) < 1.2;
  const half = !slow ? null : Math.abs(p.z) < RINK.PR ? 0 : Math.sign(p.z);
  if (half === null || half !== game.rule.half) {
    game.rule.half = half;
    game.rule.since = now;
    if (!game.demo) ruleNote(null);
    return;
  }
  const left = RULE_MS - (now - game.rule.since);
  if (!game.demo) ruleNote(left);
  if (left <= 0) {
    // 상대 쪽으로 넘깁니다(가운데 줄 위에 멈춰 있었으면 아무 쪽으로나).
    const to = half === 0 ? (Math.random() < 0.5 ? -1 : 1) : -half;
    placePuck(game.sim, (Math.random() - 0.5) * 0.2, to * 0.42);
    resetTouch();
    game.sim.puck.live = true;
    game.rule.half = null;
    game.rule.since = now;
    view.hitFx(game.sim.puck.x, game.sim.puck.z, '#ffffff', 0.5);
    if (!game.demo) {
      sfx.whistle();
      ruleNote(null);
      note(t(half === 0 ? '가운데에 멈춘 퍽을 다시 놓았어요' : '8초가 지나 퍽이 상대 쪽으로 넘어갔어요'), 2200);
    }
  }
}

// 모든 폰이 오래 끊기면 대기실로
function watchPlayers(now) {
  if (game.demo || game.phase !== 'playing') return;
  const humans = game.ents.filter((e) => e.kind === 'human');
  if (!humans.length) return;
  if (humans.some((e) => playerInfo(e.slot).connected)) {
    game.allGoneSince = null;
    return;
  }
  if (!game.allGoneSince) game.allGoneSince = now;
  if (now - game.allGoneSince > 20000) backToLobby(t('모든 폰의 연결이 끊겨 대기실로 돌아왔어요'));
}

let last = performance.now();
let hudClock = 0;
let puckClock = 0;
function tick() {
  const now = performance.now();
  const dtR = Math.min(0.05, Math.max(0.0005, (now - last) / 1000));
  last = now;
  const sim = game.sim;

  // 시험 조작(키보드)
  keyboardDrive(dtR);
  // CPU 판단은 매 프레임 확인(자체 간격이 있음), 봇 손가락은 40Hz 로 움직입니다.
  botClock += dtR;
  let botDt = 0;
  if (botClock >= 0.025) {
    botDt = botClock;
    botClock = 0;
  }
  think(now, botDt);
  updateInputs(now);
  watchPlayers(now);

  // 진행 단계
  if (game.sub === 'countdown') {
    const left = game.subUntil - now;
    const n = Math.ceil(left / 800);
    if (n !== game.count && n >= 0) {
      game.count = n;
      if (n > 0 && n <= 3) {
        callout(String(n), '', 'count', 700);
        sfx.count(false);
      }
    }
    if (left <= 0) {
      callout('GO!', '', 'count', 900);
      sfx.count(true);
      if (game.ffa) {
        for (const p of sim.pucks) p.live = true;
        for (const pk of game.pk) pk.st = 'live';
        game.clockEnd = now + game.clockLeft;
      } else sim.puck.live = true;
      setSub('live');
      game.rule.half = null;
      game.rule.since = now;
      pushState();
    }
  } else if (game.ffa && !game.demo) {
    if (game.sub === 'live') ffaTick(now);
    else if (game.sub === 'final' && now >= game.subUntil) endGame();
  } else if (game.sub === 'goal' && now >= game.subUntil) {
    serve();
  } else if (game.sub === 'serve' && now >= game.subUntil) {
    sim.puck.live = true;
    setSub(game.demo ? 'demo' : 'live');
    game.rule.since = now;
    if (!game.demo) pushState();
  } else if (game.sub === 'final' && now >= game.subUntil) {
    endGame();
  }

  const events = [];
  step(sim, dtR, events);
  handleEvents(events, now);
  if (!game.ffa && (game.sub === 'live' || game.sub === 'demo')) updateRule(now);

  // 그림
  for (const e of game.ents) {
    const away = e.kind === 'human' && e.awaySince && now - e.awaySince > 2500;
    view.poseMallet(e.id, e.m.x, e.m.z, e.m.vx, e.m.vz, away);
  }
  const p = sim.puck;
  if (game.ffa) {
    if (game.phase === 'over') view.setPucks([]);
    else view.setPucks(sim.pucks.map((q, i) => puckView(q, game.pk[i], now)));
  } else if (game.drop) {
    // 골문 홈으로 미끄러져 떨어지는 퍽
    const u = clamp((now - game.drop.t0) / 420, 0, 1);
    const z = game.drop.z + game.drop.into * u * 0.06;
    view.setPuck({ visible: u < 1, x: game.drop.x, z, y: -0.06 * u * u, angle: p.angle, speed: 0, scale: 1 });
  } else if (game.sub === 'serve') {
    const u = clamp((now - game.subAt) / SERVE_MS, 0, 1);
    const s = u < 0.7 ? (u / 0.7) * 1.15 : 1.15 - ((u - 0.7) / 0.3) * 0.15;
    view.setPuck({ visible: true, x: p.x, z: p.z, angle: p.angle, speed: 0, scale: Math.max(0.01, s), jump: true });
  } else if (game.phase === 'over') {
    view.setPuck(null);
  } else {
    view.setPuck({ visible: true, x: p.x, z: p.z, angle: p.angle, speed: Math.hypot(p.vx, p.vz) });
  }
  view.frame(now, dtR, game.phase === 'playing' ? 'play' : game.phase === 'over' ? 'over' : 'lobby');

  // 폰 패드에 퍽 위치를 보여 줍니다(초당 20번, 세계 좌표 · 모든 폰에 같은 값).
  puckClock += dtR;
  if (puckClock >= 0.05 && game.phase === 'playing' && game.ffa) {
    puckClock = 0;
    // N각형 판: 퍽 여러 개를 [x, z, live] 로. 폰이 자기 자리 좌표로 돌려 그립니다.
    send('puck', { list: sim.pucks.map((q, i) => [+q.x.toFixed(3), +q.z.toFixed(3), q.live ? 1 : 0, game.pk[i] && game.pk[i].st === 'gone' ? 0 : 1]) }, null);
  } else if (puckClock >= 0.05 && game.phase === 'playing' && !game.drop) {
    puckClock = 0;
    send('puck', { x: +p.x.toFixed(3), z: +p.z.toFixed(3), live: Boolean(p.live) }, null);
  }

  // HUD(초당 30번이면 충분)
  hudClock += dtR;
  if (game.phase === 'playing') {
    placeTags();
    placeGoalTags();
    if (hudClock > 0.033) {
      hudClock = 0;
      renderSpeed(game.ffa ? Math.max(...sim.pucks.map((q) => (q.live ? Math.hypot(q.vx, q.vz) : 0))) : Math.hypot(p.vx, p.vz));
      if (game.ffa) renderClock(now);
    }
  }
  requestAnimationFrame(tick);
}

// N각형 판 퍽 하나의 그림 상태(골문 홈으로 떨어짐 · 다시 나오는 연출 · 보통)
function puckView(q, pk, now) {
  if (!pk) return { visible: true, x: q.x, z: q.z, angle: q.angle, speed: Math.hypot(q.vx, q.vz) };
  if (pk.st === 'gone') {
    if (!pk.drop) return null;
    const u = clamp((now - pk.drop.t0) / 420, 0, 1);
    if (u >= 1) return null;
    return { visible: true, x: pk.drop.x + pk.drop.nx * u * 0.06, z: pk.drop.z + pk.drop.nz * u * 0.06, y: -0.06 * u * u, angle: q.angle, speed: 0, scale: 1 };
  }
  if (pk.st === 'serve') {
    const u = clamp(1 - (pk.until - now) / SERVE_MS, 0, 1);
    const s = u < 0.7 ? (u / 0.7) * 1.15 : 1.15 - ((u - 0.7) / 0.3) * 0.15;
    return { visible: true, x: q.x, z: q.z, angle: q.angle, speed: 0, scale: Math.max(0.01, s), jump: true };
  }
  return { visible: true, x: q.x, z: q.z, angle: q.angle, speed: Math.hypot(q.vx, q.vz) };
}

// ================================================================
// 상태 보내기
// ================================================================
function stateTeams() {
  return game.teams.map((t) => ({ name: t.name, color: t.color, side: t.side }));
}
function statePlayers() {
  const out = {};
  let seats = null;
  if (game.phase === 'lobby') {
    seats = makeTeams(lobbyPlayers().filter((p) => p.connected));
  } else {
    seats = game.ents;
  }
  const teams = teamInfo(seats);
  if (seats.length >= 3) {
    // N각형 판: 패드 영역은 내 자리 좌표(u = x, v = z, 내 골문이 아래). frame 으로 퍽을 내 자리 좌표로 돌립니다.
    const G = game.ffa && game.phase !== 'lobby' && game.sim.geo ? game.sim.geo : polyGeom(seats.length, diffCfg().goal);
    const trap = seatTrap(G);
    for (const s of seats) {
      if (s.slot == null) continue;
      const f = G.seats[s.seat];
      // 큰 화면에서 내 골문 방향(시계): 아래 = 6시
      let hour = Math.round((Math.atan2(f.nx, -f.nz) / (2 * Math.PI)) * 12);
      hour = ((hour % 12) + 12) % 12 || 12;
      out[s.slot] = {
        ffa: true, team: s.seat, seat: s.seat, n: seats.length, side: 'bottom', lane: 'full', region: seatPad(G), trap,
        frame: { nx: +f.nx.toFixed(5), nz: +f.nz.toFixed(5), tx: +f.tx.toFixed(5), tz: +f.tz.toFixed(5) }, hour,
        mates: [], opp: '', oppColor: '#ffffff', teamColor: s.color
      };
    }
    return out;
  }
  for (const s of seats) {
    if (s.slot == null) continue;
    const mates = seats.filter((o) => o.team === s.team && o !== s).map((o) => o.name);
    out[s.slot] = {
      team: s.team, side: s.side > 0 ? 'bottom' : 'top', lane: s.lane, region: padRegionOf(s.side, s.lane),
      mates, opp: teams[1 - s.team].name, oppColor: teams[1 - s.team].color, teamColor: teams[s.team].color
    };
  }
  return out;
}
function pushState() {
  const stats = {};
  for (const [s, v] of Object.entries(game.stats)) stats[s] = { goals: v.goals, hits: v.hits, top: kmh(v.top) };
  send('game_state', {
    phase: game.phase,
    sub: game.demo ? 'idle' : game.sub,
    score: game.score.slice(),
    target: TARGET,
    rink: { w: RINK.W, l: RINK.L, mr: RINK.MR, pr: RINK.PR, goal: game.sim ? game.sim.goal : diffCfg().goal },
    difficulty: game.phase === 'playing' ? game.level : settings.difficulty(),
    lift: (DIFF[game.phase === 'playing' ? game.level : settings.difficulty()] || DIFF.easy).lift, // 폰 말렛을 엄지 위로 띄우는 픽셀(어려움 0)
    settings: settings.forState(),
    teams: game.phase === 'lobby' ? [] : stateTeams(),
    players: statePlayers(),
    winner: game.phase === 'over' ? game.winner : null,
    stats,
    ffa: ffaState()
  });
}
// N각형 판 요약(폰 점수 줄·결과에 씀). 직사각형 판이면 null
function ffaState() {
  if (game.phase === 'lobby') {
    const n = lobbyPlayers().filter((p) => p.connected).length;
    return n >= 3 ? { lobby: true, n, pucks: puckCountFor(n), sec: FFA_MS / 1000 } : null;
  }
  if (!game.ffa || !game.sim || !game.sim.geo) return null;
  const G = game.sim.geo;
  const rank = ffaRank();
  return {
    n: G.n, apo: +G.apo.toFixed(4), edge: +G.edge.toFixed(4), inner: +G.inner.toFixed(4), goal: +G.goal.toFixed(4), pucks: game.sim.pucks.length,
    left: game.clockEnd ? Math.max(0, Math.round(game.clockEnd - performance.now())) : game.clockLeft,
    sudden: game.sudden,
    seats: game.ents.map((e) => ({ slot: e.slot, name: e.name, color: e.color, goals: game.pts[e.id].goals, conc: game.pts[e.id].conc, rank: rank.indexOf(e) + 1 })),
    winner: game.phase === 'over' && game.winner != null ? game.ents[game.winner].slot : null
  };
}

// ================================================================
// 화면 글자
// ================================================================
function updateBoards(hl) {
  const T = game.teams;
  if (!T.length || game.ffa) return;
  view.setScore(game.score[0], game.score[1], T[0].color, T[1].color, short(T[0].name), short(T[1].name), hl || null);
  if (hl) setTimeout(() => {
    if (game.teams === T) view.setScore(game.score[0], game.score[1], T[0].color, T[1].color, short(T[0].name), short(T[1].name), null);
  }, 1500);
}
const short = (n) => n.replace(/ · /g, '·');

function renderHud(bump) {
  const T = game.teams;
  if (!T.length) return;
  if (game.ffa) {
    renderFfaBar(bump);
    return;
  }
  for (const i of [0, 1]) {
    const el = $(i === 0 ? 'tA' : 'tB');
    el.style.setProperty('--c', T[i].color);
    $(i === 0 ? 'nA' : 'nB').textContent = T[i].name;
    const sc = $(i === 0 ? 'sA' : 'sB');
    sc.textContent = game.score[i];
    if (bump === i) {
      sc.classList.remove('on');
      void sc.offsetWidth;
      sc.classList.add('on');
    }
  }
  const mp = game.score.some((s) => s === TARGET - 1);
  $('sbMid').textContent = t(mp ? '매치 포인트' : '{n}점 선승', { n: TARGET });
  $('sbMid').classList.toggle('mp', mp);
  $('sbMode').textContent = game.ents.length > 2 ? '2 VS 2' : game.ents.some((e) => e.kind === 'cpu') ? 'VS CPU' : '1 VS 1';
  const lv = $('sbLv');
  lv.style.setProperty('--lv', DIFF_TONE[game.level] || '#8fd8ff');
  lv.lastChild.textContent = DIFF_LABEL[game.level] || '보통';
}

// N각형 판 위쪽 띠: 남은 시간 + 사람마다 칩(순위 · 이름 · 득실). 칩 순서는 자리 순서 그대로(눈으로 찾기 쉽게)
function renderFfaBar(bump) {
  const box = $('ffaChips');
  const rank = ffaRank();
  box.innerHTML = '';
  for (const e of game.ents) {
    const pt = game.pts[e.id];
    const r = rank.indexOf(e) + 1;
    const el = document.createElement('div');
    el.className = 'fc' + (r === 1 ? ' lead' : '') + (bump === e.id ? ' on' : '');
    el.style.setProperty('--c', e.color);
    el.innerHTML = `<i>${r}</i><span>${e.name}</span><b>${signed(pt.goals - pt.conc)}</b>`;
    box.appendChild(el);
  }
  const lv = $('ffaLv');
  lv.style.setProperty('--lv', DIFF_TONE[game.level] || '#8fd8ff');
  lv.lastChild.textContent = `${t('{n}명 개인전', { n: game.ents.length })} · ${t('퍽 {k}개', { k: game.sim.pucks.length })} · ${DIFF_LABEL[game.level] || '보통'}`;
}
let clockShown = '';
function renderClock(now) {
  let txt;
  if (game.sudden) txt = t('서든데스');
  else {
    const left = game.clockEnd ? Math.max(0, game.clockEnd - now) : game.clockLeft;
    const sec = Math.ceil(left / 1000);
    txt = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  }
  if (txt === clockShown) return;
  clockShown = txt;
  const el = $('ffaClock');
  el.textContent = txt;
  el.classList.toggle('sd', game.sudden);
  el.classList.toggle('low', !game.sudden && game.clockEnd > 0 && game.clockEnd - now < 10000);
}
// 골문마다 주인 이름과 실점 수(판 바깥쪽에)
const goalTagEls = [];
function renderGoalTags(hide) {
  const box = $('gtags');
  if (hide || !game.ffa || game.demo) {
    box.innerHTML = '';
    goalTagEls.length = 0;
    return;
  }
  if (goalTagEls.length !== game.ents.length) {
    box.innerHTML = '';
    goalTagEls.length = 0;
    for (const e of game.ents) {
      const el = document.createElement('div');
      el.className = 'gtag';
      el.style.setProperty('--c', e.color);
      el.innerHTML = '<b></b><span></span>';
      box.appendChild(el);
      goalTagEls.push(el);
    }
  }
  game.ents.forEach((e, i) => {
    const el = goalTagEls[i];
    el.querySelector('b').textContent = e.name;
    el.querySelector('span').textContent = t('실점 {n}', { n: game.pts[e.id] ? game.pts[e.id].conc : 0 });
  });
}
function placeGoalTags() {
  if (!game.ffa || !goalTagEls.length) return;
  const G = game.sim.geo;
  game.ents.forEach((e, i) => {
    const [x, z] = seatToWorld(G, e.seat, 0, G.apo + 0.2);
    const pt = view.project(x, RINK.TOP, z);
    goalTagEls[i].style.transform = `translate(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px) translate(-50%, -50%)`;
  });
}

let speedTop = 0;
function renderSpeed(v) {
  const k = kmh(v);
  $('spdV').textContent = k;
  $('spdBar').style.transform = `scaleX(${clamp(v / (game.sim ? game.sim.maxPuck : 6.5), 0, 1).toFixed(3)})`;
  if (v > speedTop) speedTop = v;
}
let fastTimer = null;
function speedFlash(v, e) {
  const el = $('speed');
  el.classList.remove('fast');
  void el.offsetWidth;
  el.classList.add('fast');
  el.style.setProperty('--c', e.color);
  $('spdTag').textContent = t('{name} 강슛!', { name: e.name });
  clearTimeout(fastTimer);
  fastTimer = setTimeout(() => el.classList.remove('fast'), 1300);
  sfx.fast();
}

// 말렛 위 이름표
const tagEls = new Map();
function renderTags() {
  const box = $('tags');
  box.innerHTML = '';
  box.classList.remove('off');
  tagEls.clear();
  if (game.demo) return;
  for (const e of game.ents) {
    const el = document.createElement('div');
    el.className = 'tag' + (e.kind === 'cpu' ? ' cpu' : '');
    el.style.setProperty('--c', e.color);
    el.innerHTML = `<b>${e.name}</b><span></span>`;
    box.appendChild(el);
    tagEls.set(e.id, el);
  }
}
function placeTags() {
  const now = performance.now();
  for (const e of game.ents) {
    const el = tagEls.get(e.id);
    if (!el) continue;
    const pt = view.project(e.m.x, RINK.TOP + 0.1, e.m.z);
    el.style.transform = `translate(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px) translate(-50%, -100%)`;
    let st = '';
    if (e.kind === 'human' && e.awaySince) st = t(now - e.awaySince > 2500 ? '연결 끊김 · 자동' : '연결 끊김');
    else if (e.kind === 'bot') st = now < e.manualUntil ? t('키보드') : 'BOT';
    const sp = el.querySelector('span');
    if (sp.textContent !== st) sp.textContent = st;
    el.classList.toggle('away', Boolean(e.kind === 'human' && e.awaySince));
  }
}

let callTimer = null;
function callout(main, sub, kind, ms, color) {
  const el = $('call');
  el.className = `call ${kind || ''}`;
  if (color) el.style.setProperty('--c', color);
  $('callMain').textContent = main;
  $('callSub').textContent = sub || '';
  void el.offsetWidth;
  el.classList.add('on');
  clearTimeout(callTimer);
  callTimer = setTimeout(() => el.classList.remove('on'), ms || 1500);
}
let noteTimer = null;
function note(text, ms) {
  const el = $('note');
  el.textContent = text;
  el.classList.toggle('on', Boolean(text));
  clearTimeout(noteTimer);
  if (text && ms) noteTimer = setTimeout(() => el.classList.remove('on'), ms);
}
let ruleShown = false;
let ruleSent = -1;
function ruleNote(left) {
  const el = $('rule');
  // 폰에도 알립니다(폰만 보는 사람이 갑자기 퍽이 넘어가서 놀라지 않게). 초가 바뀔 때만 보냅니다.
  const sec = left == null || left > 5000 ? -1 : Math.max(0, Math.ceil(left / 1000));
  if (sec !== ruleSent) {
    ruleSent = sec;
    send('rule', { sec });
  }
  if (left == null || left > 5000) {
    if (ruleShown) {
      el.classList.remove('on');
      ruleShown = false;
    }
    return;
  }
  ruleShown = true;
  el.classList.add('on');
  el.textContent = t('{n}초 안에 쳐 내세요', { n: Math.max(0, Math.ceil(left / 1000)) });
}
let msgTimer = null;
function lobbyMessage(t) {
  const e = $('msg');
  e.textContent = t;
  e.classList.add('on');
  clearTimeout(msgTimer);
  msgTimer = setTimeout(() => e.classList.remove('on'), 2800);
}

// ================================================================
// 대기실
// ================================================================
function renderLobby() {
  const box = $('slots');
  box.innerHTML = '';
  const list = lobbyPlayers();
  const practicing = new Set(lobbyBoard.practicing());
  box.classList.toggle('many', MAX > 4);
  for (let s = 1; s <= MAX; s++) {
    const p = list.find((x) => x.slot === s);
    const e = document.createElement('div');
    const ready = p && !p.bot && p.connected && game.ready.has(s);
    const prac = p && !p.bot && p.connected && !ready && practicing.has(s);
    e.className = 'slot' + (p ? ' on' : '') + (p && !p.connected ? ' away' : '') + (p && p.bot ? ' bot' : '') + (ready ? ' ready' : '') + (prac ? ' prac' : '');
    if (p) {
      e.style.setProperty('--c', p.color);
      const st = p.bot ? 'BOT' : t(!p.connected ? '연결 끊김' : ready ? '준비 완료 ✓' : prac ? '연습 중' : '준비 대기');
      e.innerHTML = `<b>${p.name}</b><small>${st}</small>`;
    } else {
      e.textContent = t('{n}P 비어 있음', { n: s });
    }
    box.appendChild(e);
  }
  const conn = list.filter((p) => p.connected);
  const pairs = $('pairs');
  if (!conn.length) {
    pairs.textContent = '';
  } else if (conn.length >= 3) {
    const n = Math.min(MAX, conn.length);
    pairs.innerHTML = `<span style="color:#ffd23a">${t('{n}명 개인전 · {n}각형 판', { n })}</span> <i>·</i> ${t('퍽 {k}개', { k: puckCountFor(n) })} <i>·</i> ${t('3분, 골 − 실점 순위')}`;
  } else {
    const T = teamInfo(makeTeams(conn));
    pairs.innerHTML = `<span style="color:${T[0].color}">${t('아래쪽 {name}', { name: T[0].name })}</span> <i>vs</i> <span style="color:${T[1].color}">${t('위쪽 {name}', { name: T[1].name })}</span>`;
  }
}

// ================================================================
// 시험 조작: Enter 시작, WASD = 아래쪽 첫 자리, 방향키 = 위쪽 첫 자리, 마우스로 판 위 끌기
// ================================================================
const keys = new Set();
window.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    if (game.phase !== 'playing') startGame();
    return;
  }
  if (/^(KeyW|KeyA|KeyS|KeyD|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|ShiftLeft|ShiftRight)$/.test(e.code)) {
    keys.add(e.code);
    if (e.code.startsWith('Arrow')) e.preventDefault();
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());
function keyEnt(team) {
  if (game.ffa) return game.ents.filter((e) => e.kind !== 'cpu')[team] || null;
  return game.ents.find((e) => e.team === team && e.kind !== 'cpu') || null;
}
let kbSend = 0;
function keyboardDrive(dt) {
  if (game.demo || game.phase !== 'playing' || !keys.size) return;
  kbSend += dt;
  const fast = keys.has('ShiftLeft') || keys.has('ShiftRight');
  const sp = (fast ? 3.6 : 2.2) * dt;
  for (const [team, up, dn, lf, rt] of [[0, 'KeyW', 'KeyS', 'KeyA', 'KeyD'], [1, 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']]) {
    const dx = (keys.has(rt) ? 1 : 0) - (keys.has(lf) ? 1 : 0);
    const dz = (keys.has(dn) ? 1 : 0) - (keys.has(up) ? 1 : 0);
    if (!dx && !dz) continue;
    const e = keyEnt(team);
    if (!e) continue;
    if (!e.finger || performance.now() > e.manualUntil + 400) e.finger = { x: e.m.x, z: e.m.z };
    e.manualUntil = performance.now() + 1500;
    const l = Math.hypot(dx, dz);
    if (game.ffa) {
      [e.finger.x, e.finger.z] = clampSeat(game.sim.geo, e.seat, e.finger.x + (dx / l) * sp, e.finger.z + (dz / l) * sp);
    } else {
      e.finger.x = clamp(e.finger.x + (dx / l) * sp, e.pad.x0, e.pad.x1);
      e.finger.z = clamp(e.finger.z + (dz / l) * sp, e.pad.z0, e.pad.z1);
    }
    if (kbSend >= 0.025) {
      const [fx, fy] = toPad(e, e.finger.x, e.finger.z);
      fingerMove(e, fx, fy, 0);
    }
  }
  if (kbSend >= 0.025) kbSend = 0;
}
let dragEnt = null;
let dragId = null;
$('cv').addEventListener('pointerdown', (ev) => {
  audio();
  if (game.demo || game.phase !== 'playing') return;
  const hit = view.pickTable(ev.clientX, ev.clientY);
  if (!hit) return;
  if (game.ffa) {
    const e = game.ents[seatOfPoint(game.sim.geo, hit.x, hit.z)];
    if (!e || e.kind === 'cpu') return;
    dragEnt = e;
  } else {
    const side = hit.z >= 0 ? 1 : -1;
    const cand = game.ents.filter((e) => e.kind !== 'cpu' && e.side === side);
    if (!cand.length) return;
    dragEnt = cand.find((e) => hit.x >= e.pad.x0 && hit.x <= e.pad.x1) || cand[0];
  }
  dragId = ev.pointerId;
  $('cv').setPointerCapture(ev.pointerId);
  dragTo(ev);
});
function dragTo(ev) {
  if (!dragEnt || ev.pointerId !== dragId) return;
  const hit = view.pickTable(ev.clientX, ev.clientY);
  if (!hit) return;
  dragEnt.manualUntil = performance.now() + 1500;
  const [fx, fy] = toPad(dragEnt, hit.x, hit.z);
  fingerMove(dragEnt, fx, fy, 0);
}
$('cv').addEventListener('pointermove', dragTo);
const endDrag = (ev) => {
  if (ev.pointerId === dragId) {
    dragEnt = null;
    dragId = null;
  }
};
$('cv').addEventListener('pointerup', endDrag);
$('cv').addEventListener('pointercancel', endDrag);

// 난이도가 바뀌면(대기실·결과 화면) 골문 폭을 3D 테이블에 바로 보이고, 돌고 있는 데모 판에도 적용합니다.
function applyDifficulty() {
  const d = diffCfg();
  view.setGoal(d.goal);
  if (game.sim && game.phase !== 'playing') tuneSim(game.sim, d);
}

// 대기실·결과 화면이 낮은 화면(브라우저 막대가 있는 720p TV 등)에서 잘리지 않게, 넘치면 그만큼 통째로 줄입니다.
// 연습 칸·변경 알림이 생기고 없어질 때마다 높이가 바뀌므로 크기 관찰로 다시 맞춥니다.
function fitScreen(sel, reserveTop, reserveBottom) {
  const el = document.querySelector(sel);
  if (!el) return;
  const refit = () => {
    if (!el.offsetParent && !el.getClientRects().length) return; // 숨어 있으면 다음에
    const z = Number(el.style.zoom) || 1;
    const natural = el.getBoundingClientRect().height / z;
    const avail = window.innerHeight - reserveTop - reserveBottom;
    const want = clamp(avail / Math.max(1, natural), 0.62, 1);
    if (Math.abs(want - z) < 0.01) return;
    el.style.zoom = want >= 0.995 ? '' : want.toFixed(3);
  };
  if (window.ResizeObserver) new ResizeObserver(() => requestAnimationFrame(refit)).observe(el);
  window.addEventListener('resize', refit);
  refit();
}

// ================================================================
// 시작
// ================================================================
fitScreen('#lobby .lobby', 74, 24);
fitScreen('#over .over', 74, 24);
$('kbTest').classList.toggle('hidden', !BOTS);
$('keysHelp').classList.toggle('hidden', !BOTS); // 키 안내는 시험(봇) 모드에서만
settings.mount($('setBox'));
settings.mount($('overSet'), { compact: true });
// 언어 고르기: 대기실 오른쪽 위(경기 중에는 대기실과 함께 숨음). 바꾸면 3D 판 글자까지 새로 그리려고 새로 고칩니다.
mountSwitcher($('langBox'), { reload: true, compact: true });
document.title = t('에어하키');
startDemo();
renderLobby();
requestAnimationFrame(tick);

// 디버그: 콘솔에서 상태 보기·조작
window.__airhockey = {
  game, view, onMove, startGame, endGame, backToLobby, lobbyPlayers, pushState, settings, lobbyBoard, overBoard, DIFF,
  /** 시험: 난이도 바꾸기('easy'|'normal'|'hard'). 대기실·결과 화면에서만 */
  setDifficulty: (lv) => settings.set('difficulty', lv),
  ffaRank, puckCountFor,
  /** 시험: N각형 판에서 퍽 하나를 자리 seat 의 골문으로(by: 마지막으로 친 말렛 id, 없으면 null) */
  forceGoalFfa(seat = 0, by = null, pi = 0) {
    if (game.phase !== 'playing' || !game.ffa) return;
    const G = game.sim.geo;
    const p = game.sim.pucks[pi];
    const [x, z] = seatToWorld(G, seat, 0, G.apo - 0.2);
    placePuck(game.sim, x, z, p);
    const f = G.seats[seat];
    p.vx = f.nx * 3;
    p.vz = f.nz * 3;
    p.lastTouch = by;
    p.live = true;
    if (game.pk[pi]) game.pk[pi].st = 'live';
  },
  /** 시험: 남은 시간(ms) 바꾸기 */
  setClock(ms) {
    if (game.ffa && game.clockEnd) game.clockEnd = performance.now() + ms;
  },
  forceGoal(team = 0) {
    if (game.phase !== 'playing') return;
    const p = game.sim.puck;
    placePuck(game.sim, 0, team === 0 ? -0.9 : 0.9);
    p.vz = team === 0 ? -3 : 3;
    p.live = true;
  }
};
