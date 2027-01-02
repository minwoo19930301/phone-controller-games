// 좀비 건 아케이드 큰 화면: 최대 10명이 한 화면(1인칭, 레일 위)에서 같이 쏘는 라이트건 슈터.
// 폰을 겨누면(aim) 자기 색 조준점이 움직이고, 방아쇠(shoot)를 누르면 그 순간의 조준점에서 광선을 쏴 좀비를 맞힙니다.
// 판정은 전부 여기서 하고, 서버는 중계만 합니다. 카메라는 구역(거리 → 쇼핑몰 → 주차장)을 따라 정해진 길로 앞으로 가고,
// 멈춰 설 때마다 웨이브가 몰려옵니다. 마지막 웨이브는 보스입니다.
// 난이도(쉬움·보통·어려움)는 대기실·결과 화면에서 고르고(키보드 D, 폰의 알약 버튼), 판 중에는 잠급니다.
// 처음 하는 폰의 연습(튜토리얼) 진행은 대기실 칸으로 보여 줍니다.
import * as THREE from 'three';
import { createScene, STAGE_Z } from './scene.js';
import { KINDS, HALF_W } from './models.js';
import { sfx, audio, stopAudio } from './sfx.js';
import { createSettings, fields, DIFF_LABEL } from '/common/settings.js';
import { createTutorialBoard } from '/common/tutorial-board.js';
import { t as tr, lang, mountSwitcher } from '/common/i18n.js';
import './i18n.js';
import { attackProgress } from './feedback.mjs';
import {
  scaleFor, pickBiteTargets, biteable, SPAWN_SAFE_S, MAX_N, MAX_HP, MAG, DMG_CORE, DIFF, STOPS, BOT_SKILL, AIM_HELP, SPAWN_NEAR, SPAWN_FAR,
  makeWave, stepSpawn, queued, zombieStats, damageOf, stepAttack, stepBoss, bossAdds
} from './scale.mjs';

const $ = (id) => document.getElementById(id);
// 점수 표기: 지금 언어의 자릿점
const LOCALES = { ko: 'ko-KR', en: 'en-US', ja: 'ja-JP', zh: 'zh-CN' };
const nf = (n) => Number(n).toLocaleString(LOCALES[lang()] || 'en-US');
const params = new URLSearchParams(location.search);
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const num = (v, d) => (v !== null && v !== '' && v !== undefined && Number.isFinite(Number(v)) ? Number(v) : d);
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const BOTS = clamp(parseInt(params.get('bots'), 10) || 0, 0, MAX_N);
const AUTOSTART = params.has('autostart');
const MOUSE = params.has('mouse'); // 센서 없는 PC 시험: 마우스가 1P(사람)를 움직임
const FAST = clamp(parseInt(params.get('fast'), 10) || 1, 1, 8);
let SKILL = BOT_SKILL[params.get('skill')] || BOT_SKILL.average; // ?skill=poor|average|good|expert (봇 실력)
let lite = false; // 균형 측정용: 보이는 몸의 움직임을 건너뜁니다
let botForm = 1; // 균형 측정용: 팀마다 다른 손 풀린 정도(맞힐 확률·연사 배율)

// ---------- 규칙과 조정 값 ----------
const PTS = { body: 10, head: 30, core: 40, headKill: 100, crate: 50 };
const COMBO_STEP = 6; // 이만큼 연속 명중할 때마다 배율 +1
const COMBO_MAX = 5;
const INTRO_S = 3.4;
const CLEAR_S = 2.0;
const END_S = 3.4;
const LOST_WAIT_S = 15; // 남은 사람이 모두 끊겼을 때 다시 붙기를 기다리는 시간
const TRAVEL_SPEED = 6.5; // 레일 이동 속도(m/s)
const CAM_Y = 1.62;

// ---------- 난이도 ----------
// 값(난이도 표·인원 배율·웨이브 편성·좀비와 보스 규칙)은 scale.mjs 에 모았습니다.
let diff = 'easy';
let D = DIFF.easy;
const SLOT_INFO = {
  1: { name: '1P', color: '#ff5a5f' }, 2: { name: '2P', color: '#3ab4ff' }, 3: { name: '3P', color: '#ffc93c' }, 4: { name: '4P', color: '#5ee07a' },
  5: { name: '5P', color: '#c77dff' }, 6: { name: '6P', color: '#ff8fd1' }, 7: { name: '7P', color: '#3ee6d6' }, 8: { name: '8P', color: '#ff9b3d' },
  9: { name: '9P', color: '#b6f03c' }, 10: { name: '10P', color: '#f4f6fa' }
};
const STAGE_NAMES = ['폐허가 된 거리', '버려진 쇼핑몰', '지하 주차장'];
const START_POS = { x: 0, z: 4 };
const progress = $('waveProgress');
const steps = STOPS.map(() => progress.appendChild(document.createElement('i')));
function waveProgress(index) {
  if (progress.dataset.wave === String(index)) return;
  progress.dataset.wave = String(index);
  $('waveName').textContent = `WAVE ${index + 1}/${steps.length}`;
  steps.forEach((step, i) => { step.className = i < index ? 'past' : i === index ? 'current' : ''; });
}

// 글꼴을 기다린 뒤(캔버스 글자) 장면을 만듭니다.
await Promise.race([
  Promise.all([document.fonts.load('400 64px Anton'), document.fonts.load('800 64px "Pretendard Variable"')]),
  new Promise((r) => setTimeout(r, 2000))
]).catch(() => {});
const view = createScene($('cv'));
const camera = view.camera;

// ================================================================
// 연결
// ================================================================
const socket = io({ transports: ['websocket', 'polling'], tryAllTransports: true });
let serverPlayers = [];
let hadRoom = false;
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
  try { saved = sessionStorage.getItem('pcg-gun-room'); } catch (e) {}
  socket.emit('join', { role: 'display', game: 'gun', room: saved });
});
socket.on('room', async (r) => {
  try { sessionStorage.setItem('pcg-gun-room', r.code); } catch (e) {}
  serverPlayers = r.players || [];
  syncRoster();
  // 서버가 다시 떠서 방이 새로 만들어졌으면 하던 판은 이어 갈 수 없으니 대기실로 돌아갑니다.
  if (r.fresh && hadRoom && game.phase !== 'lobby') backToLobby(tr('서버가 다시 시작됐어요'));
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
  pushState(true);
});
socket.on('room_expired', stopAudio);
socket.on('display_replaced', () => {
  stopAudio();
  $('replaced').classList.remove('hidden');
});
socket.on('start_game', () => startGame());
socket.on('aim', (d) => onAim(d, false));
socket.on('shoot', (d) => onShoot(d, false));
socket.on('reload', (d) => onReload(d));
socket.on('calibrate', (d) => onCalibrate(d));

// ---------- 난이도(공통 설정) · 연습 현황 · 준비 현황 ----------
// 값의 주인은 이 화면입니다(localStorage 'pcg-settings-gun'). 폰의 알약 버튼·키보드 D 로 바꾸고, 판 중에는 잠급니다.
const settings = createSettings({
  game: 'gun',
  fields: [fields.difficulty({
    hints: { easy: '장전만 챙기면 해볼 만해요', normal: '달려오면 머리를 노려요', hard: '작고 빠른 무리 · 조준 보조 없음' }
  })],
  onChange: () => {
    applyDifficulty();
    renderLobby();
    pushState(true);
  }
});
settings.attach(socket);
settings.mount($('setBox'));
settings.mount($('setBoxOver'), { compact: true });
// 대기실과 결과 화면(바로 다시 하기) 양쪽에 연습 칸을 둡니다.
const boards = [createTutorialBoard({ mount: $('tutBox') }), createTutorialBoard({ mount: $('tutBoxOver') })];
for (const b of boards) b.attach(socket);
const practicing = new Map(); // slot → 연습 중인 단계 제목
socket.on('tutorial', (d) => {
  const s = Number(d && d.slot);
  if (!s) return;
  if (d.done) practicing.delete(s);
  else practicing.set(s, String(d.title || ''));
  renderLobby();
});
// 나간 사람의 연습 표시는 지웁니다.
socket.on('players', (p) => {
  const here = new Set((p && p.players ? p.players : []).map((x) => Number(x.slot)));
  for (const s of [...practicing.keys()]) if (!here.has(s)) practicing.delete(s);
});
let readyNow = new Set();
socket.on('ready_state', (st) => {
  readyNow = new Set(st && Array.isArray(st.ready) ? st.ready : []);
  renderLobby();
});
// 폰 튜토리얼의 '쏘기' 단계: 그 사람 앞 가까이에 천천히 걷는 연습 좀비를 세워 줍니다.
socket.on('msg', (d) => {
  if (d && d.type === 'gun-target') practiceTargets();
});
function applyDifficulty() {
  // 판 중에는 시작할 때 정한 값을 그대로 씁니다(설정도 잠겨 있음).
  if (game.phase === 'playing') return;
  diff = settings.difficulty();
  D = DIFF[diff] || DIFF.easy;
}

// ================================================================
// 선수(자리)
// ================================================================
const game = {
  phase: 'lobby', // lobby | playing | over
  stage: 'intro', // intro | move | fight | clear | end (playing 안에서)
  stopIdx: -1,
  stageT: 0,
  gt: 0, // 판 안의 시간(초)
  wave: null, // 지금 웨이브 { queue, nextSpawn, max, interval, bossDone }
  victory: false,
  zombies: [],
  crates: [],
  results: [],
  lastCount: 0
};
const cam = { x: START_POS.x, z: START_POS.z, fromX: 0, fromZ: 0, toX: 0, toZ: 0, t: 0, dur: 1, bob: 0, shake: 0, yaw: 0 };
// 개발용: ?cam=x,y,z,lx,ly,lz[,fov] 로 카메라를 고정해 같은 자리에서 모형을 비교합니다(없으면 cam.pin 이 null 이라 아무것도 바뀌지 않습니다).
const _pin = (params.get('cam') || '').split(',').map(Number);
cam.pin = params.has('cam') && (_pin.length === 6 || _pin.length === 7) && _pin.every(Number.isFinite) ? _pin : null;
const roster = new Map(); // slot → P (한 번 만들면 계속 씁니다)

function newP(slot) {
  const info = SLOT_INFO[slot];
  return {
    slot, name: info.name, color: info.color, bot: false, present: false, connected: false, play: false, local: false,
    hp: MAX_HP, score: 0, kills: 0, headshots: 0, shots: 0, hits: 0, streak: 0, bestStreak: 0, down: false, downs: 0,
    ammo: MAG, reloading: false, reloadStart: 0, calibrated: false,
    aim: { x: 0.5, y: 0.5 }, shown: { x: 0.5, y: 0.5 }, hist: [], aimAt: 0,
    el: null, ui: null, card: null,
    botTarget: null, botNext: 0, botNextShot: 0, botEmptyAt: 0, botWander: rnd(0, 6), dryAt: -9,
    lastSent: '', lockKey: null
  };
}
function ensureP(slot) {
  let P = roster.get(slot);
  if (!P) {
    P = newP(slot);
    roster.set(slot, P);
  }
  return P;
}
// 서버가 알려 준 자리 + 봇(?bots=N) + 마우스 시험 선수를 합칩니다.
function syncRoster() {
  const seen = new Set();
  let raceRosterChanged = false;
  const joined = [];
  for (const sp of serverPlayers) {
    const P = ensureP(sp.slot);
    const newcomer = !P.present || P.bot || P.local;
    P.present = true;
    P.bot = false;
    P.local = false;
    if (P.connected !== Boolean(sp.connected)) P.hist.length = 0;
    P.connected = Boolean(sp.connected);
    if (sp.name && sp.name !== P.name) {
      P.name = sp.name;
      if (P.ui) P.ui.el.querySelector('.tag').textContent = P.name;
      if (P.play && game.phase === 'playing') raceRosterChanged = true; // 점수 카드 다시 그리기
    }
    P.color = sp.color || P.color;
    if ((newcomer || !P.play) && sp.connected && game.phase === 'playing' && game.stage !== 'end') {
      joined.push(P.name);
      P.safeUntil = game.gt + SPAWN_SAFE_S; // 들어오자마자 물리지 않게
      if (P.ui) { P.ui.el.remove(); P.ui = null; }
      Object.assign(P, { play:true, hp:MAX_HP, score:0, kills:0, headshots:0, shots:0, hits:0,
        streak:0, bestStreak:0, down:false, downs:0, ammo:MAG, reloading:false, calibrated:false });
      raceRosterChanged = true;
    }
    seen.add(sp.slot);
  }
  let need = BOTS;
  if (MOUSE && !seen.has(1)) {
    const P = ensureP(1);
    P.present = true; P.bot = false; P.local = true; P.connected = true;
    seen.add(1);
    need = Math.max(0, need - 1);
  }
  for (let s = 1; s <= MAX_N && need > 0; s++) {
    if (seen.has(s)) continue;
    const P = ensureP(s);
    P.present = true; P.bot = true; P.connected = true; P.local = false;
    seen.add(s);
    need -= 1;
  }
  for (const P of roster.values()) {
    if (!seen.has(P.slot)) {
      if (P.play && game.phase === 'playing') raceRosterChanged = true;
      P.present = false;
      P.connected = false;
      P.bot = false;
      P.local = false;
      P.calibrated = false;
      P.play = false;
    }
  }
  // 대기실에서 새로 들어온 폰의 조준점을 바로 띄우고, 나간 폰의 조준점은 치웁니다.
  syncXh();
  if (raceRosterChanged) buildCards();
  if (joined.length) joinToast(tr('{name} 합류', { name: joined.join(' · ') }));
}
const lobbyList = () => [...roster.values()].filter((p) => p.present).sort((a, b) => a.slot - b.slot);
const players = () => [...roster.values()].filter((p) => p.play).sort((a, b) => a.slot - b.slot);
const aliveTargets = () => players().filter((p) => !p.down && p.connected);
// 지금 판의 인원 값(scale.mjs). 대기실·연습·결과 화면은 1명 값(조준 보조를 줄이지 않음)으로 둡니다.
const scaleNow = () => scaleFor(game.phase === 'playing' ? players().length : 1);
const mult = (P) => clamp(1 + Math.floor(P.streak / COMBO_STEP), 1, COMBO_MAX);

// ================================================================
// 폰 입력
// ================================================================
function onAim(d, local) {
  if (!d) return;
  const P = roster.get(Number(d.slot));
  if (!P || !P.present || (P.bot && !local)) return;
  setAim(P, num(d.x, 0.5), num(d.y, 0.5));
}
function setAim(P, x, y) {
  const now = performance.now();
  P.aim.x = clamp(x, 0, 1);
  P.aim.y = clamp(y, 0, 1);
  P.aimAt = now;
  P.hist.push({ t: now, x: P.aim.x, y: P.aim.y });
  while (P.hist.length > 2 && P.hist[0].t < now - 1200) P.hist.shift();
}
// 그 순간(t)에 화면에 보이던 조준점 위치
function aimAt(P, t) {
  const h = P.hist;
  if (!h.length) return null;
  if (t <= h[0].t) return h[0];
  for (let i = h.length - 1; i > 0; i--) {
    if (h[i - 1].t <= t) {
      const a = h[i - 1];
      const b = h[i];
      const u = b.t > a.t ? clamp((t - a.t) / (b.t - a.t), 0, 1) : 1;
      return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
    }
  }
  return h[h.length - 1];
}
function onShoot(d, local) {
  if (!d) return;
  const P = roster.get(Number(d.slot));
  if (!P || !P.present || !P.connected || (P.bot && !local)) return;
  const now = performance.now();
  // 방아쇠를 누른 순간 = 도착 시각 − 센서 측정 시간 − 폰 왕복/2 − 화면 왕복/2. 그때 화면에 보이던 조준점을 씁니다.
  const lag = local ? 0 : clamp(num(d.ago, 0), 0, 400) + clamp(num(d.rtt, 80), 0, 800) / 2 + displayRtt() / 2;
  // 터치 패드에는 센서 지연이 없다. 마지막 aim 패킷 이후 옮긴 위치도 이번 발에 반영한다.
  const pad = d.pad === true;
  let pos = local || pad ? null : aimAt(P, now - lag);
  if (!pos || now - P.aimAt > 1500) pos = { x: clamp(num(d.x, P.aim.x), 0, 1), y: clamp(num(d.y, P.aim.y), 0, 1) };
  if (pad) setAim(P, pos.x, pos.y);
  fire(P, pos.x, pos.y);
}
function onReload(d) {
  const P = roster.get(Number(d && d.slot));
  if (!P || !P.present || !P.connected || P.bot || !canShoot()) return;
  startReload(P);
}
function onCalibrate(d) {
  const P = roster.get(Number(d && d.slot));
  if (!P) return;
  P.calibrated = true;
  P.hist.length = 0;
  P.aim.x = P.shown.x = 0.5;
  P.aim.y = P.shown.y = 0.5;
  setAim(P, 0.5, 0.5);
  if (P.ui) pulse(P, 'fire');
  renderLobby();
  pushState(true);
}

// ================================================================
// 조준점 · 선수 카드 · 글자(DOM)
// ================================================================
const el = (tag, cls, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
};
function buildXh(P) {
  const e = el('div', `xh${P.slot > 4 ? ' dash' : ''}`);
  e.style.setProperty('--c', P.color);
  // 번호표는 자리마다 링 둘레의 다른 곳(36도씩)에 붙어서, 10개가 겹쳐도 읽을 수 있습니다.
  const ang = ((-90 + (P.slot - 1) * 36) * Math.PI) / 180;
  const tx = Math.cos(ang) * 40;
  const ty = Math.sin(ang) * 40;
  const ticks = [[36, 3, 36, 13], [36, 59, 36, 69], [3, 36, 13, 36], [59, 36, 69, 36]]
    .map(([a, b, c, d]) => `<line class="tick-bg" x1="${a}" y1="${b}" x2="${c}" y2="${d}"/>`).join('') +
    [[36, 3, 36, 13], [36, 59, 36, 69], [3, 36, 13, 36], [59, 36, 69, 36]]
      .map(([a, b, c, d]) => `<line class="tick" x1="${a}" y1="${b}" x2="${c}" y2="${d}"/>`).join('');
  // 조준 자석이 과녁을 잡으면 네 귀퉁이 꺾쇠(lk)가 조여 들어옵니다.
  const lock = 'M8 20V8H20M52 8H64V20M64 52V64H52M20 64H8V52';
  e.innerHTML =
    `<svg viewBox="0 0 72 72"><g class="lk"><path class="lk-bg" d="${lock}"/><path class="lk-fg" d="${lock}"/></g>` +
    `<circle class="ring-bg" cx="36" cy="36" r="22"/><circle class="ring" cx="36" cy="36" r="22"/>` +
    `<circle class="rld" cx="36" cy="36" r="22" pathLength="100" stroke-dasharray="0 100"/>${ticks}<circle class="pip" cx="36" cy="36" r="3.2"/></svg>` +
    `<svg class="hm" viewBox="0 0 40 40"><path d="M6 6L15 15M34 6L25 15M6 34L15 25M34 34L25 25" fill="none"/></svg>` +
    `<div class="tag" style="left:${tx.toFixed(1)}px;top:${ty.toFixed(1)}px">${P.name}</div><div class="ammo"></div>`;
  $('xhs').appendChild(e);
  return {
    el: e, rld: e.querySelector('.rld'), ammo: e.querySelector('.ammo'), cls: new Set(), timers: {}
  };
}
function pulse(P, cls, ms = 130) {
  const u = P.ui;
  if (!u) return;
  u.el.classList.remove(cls);
  void u.el.offsetWidth;
  u.el.classList.add(cls);
  clearTimeout(u.timers[cls]);
  u.timers[cls] = setTimeout(() => u.el.classList.remove(cls), ms);
}
function syncXh() {
  const want = game.phase === 'lobby' || (game.phase === 'playing' && game.stage !== 'end');
  for (const P of roster.values()) {
    const show = want && P.present && (game.phase === 'lobby' || P.play);
    if (show && !P.ui) P.ui = buildXh(P);
    else if (!show && P.ui) {
      P.ui.el.remove();
      P.ui = null;
    }
  }
}
function updateXh(P, dt, now) {
  const u = P.ui;
  if (!u) return;
  // 보이는 조준점 = 폰이 보낸 조준 + 조준 자석(난이도). 쏠 때도 같은 계산을 써서 보이는 곳에 맞습니다.
  const a = P.down ? { x: P.aim.x, y: P.aim.y, lock: null } : assistAim(P.aim.x, P.aim.y, P);
  const k = 1 - Math.exp(-dt * 30);
  P.shown.x += (a.x - P.shown.x) * k;
  P.shown.y += (a.y - P.shown.y) * k;
  u.el.style.transform = `translate(${(P.shown.x * innerWidth).toFixed(1)}px,${(P.shown.y * innerHeight).toFixed(1)}px)`;
  const locked = Boolean(a.lock && a.w > 0.12);
  if (u.locked !== locked) {
    u.el.classList.toggle('lock', locked);
    u.locked = locked;
  }
  const reloading = P.reloading;
  u.el.classList.toggle('reloading', reloading);
  u.el.classList.toggle('empty', P.ammo <= 0 && !reloading && !P.down);
  // 큰 '장전!' 은 빈 총을 당긴 직후 1초만(여럿이면 과녁을 가리므로), 그 뒤에는 작은 표시.
  u.el.classList.toggle('shout', game.gt - P.dryAt < 1);
  u.el.classList.toggle('down', P.down);
  if (reloading) u.rld.setAttribute('stroke-dasharray', `${clamp(((game.gt * 1000 - P.reloadStart) / D.reload) * 100, 0, 100).toFixed(1)} 100`);
  const txt = P.down ? tr('쓰러짐') : reloading ? tr('장전') : P.ammo <= 0 ? tr('장전!') : P.ammo <= 3 ? `${P.ammo}` : '';
  if (u.ammo.textContent !== txt) u.ammo.textContent = txt;
}

function buildCards() {
  const box = $('cards');
  box.innerHTML = '';
  for (const P of players()) {
    const c = el('div', 'card');
    c.style.setProperty('--c', P.color);
    let pips = '';
    for (let i = 0; i < MAG; i++) pips += '<i></i>';
    c.innerHTML =
      `<div class="top"><span class="nm">${P.name}${P.bot ? '<small>BOT</small>' : ''}</span><span class="sc">0</span></div>` +
      `<div class="hpbar"><i></i></div><div class="pips">${pips}</div>` +
      `<div class="meta"><span class="st"></span><b class="cb"></b></div>`;
    box.appendChild(c);
    P.card = {
      el: c, sc: c.querySelector('.sc'), hp: c.querySelector('.hpbar'), hpi: c.querySelector('.hpbar i'), pips: c.querySelector('.pips'),
      pipEls: [...c.querySelectorAll('.pips i')], st: c.querySelector('.st'), cb: c.querySelector('.cb'), last: {}
    };
  }
  // 7명 이상이면 카드를 줄이고, 좁은 화면에서는 두 줄로 놓습니다(style.css 의 .cards.many).
  box.classList.toggle('many', box.childElementCount > 6);
  renderNTag();
}
function updateCards() {
  for (const P of players()) {
    const c = P.card;
    if (!c) continue;
    const L = c.last;
    const sc = nf(P.score);
    if (L.sc !== sc) { c.sc.textContent = sc; L.sc = sc; }
    const hp = Math.ceil(P.hp);
    if (L.hp !== hp) {
      c.hpi.style.width = `${hp}%`;
      c.hp.classList.toggle('low', hp <= 30 && hp > 0);
      L.hp = hp;
    }
    const ammoKey = `${P.ammo}${P.reloading ? 'r' : ''}`;
    if (L.ammo !== ammoKey) {
      c.pips.classList.toggle('rld', P.reloading);
      c.pipEls.forEach((p, i) => p.classList.toggle('on', !P.reloading && i < P.ammo));
      L.ammo = ammoKey;
    }
    const down = P.down;
    if (L.down !== down) { c.el.classList.toggle('down', down); L.down = down; }
    const ended = game.stage === 'end';
    const st = ended ? (down ? tr('쓰러짐') : '') : down ? tr('쓰러짐 · 다음 웨이브에 부활') : P.reloading ? tr('장전 중') : P.ammo <= 0 ? tr('장전!') : '';
    if (L.st !== st) { c.st.textContent = st; L.st = st; }
    const empty = !ended && !down && !P.reloading && P.ammo <= 0;
    if (L.empty !== empty) { c.el.classList.toggle('empty', empty); L.empty = empty; }
    const cb = mult(P) > 1 ? tr('x{m} 콤보', { m: mult(P) }) : P.streak >= 3 ? tr('{n} 연속', { n: P.streak }) : '';
    if (L.cb !== cb) { c.cb.textContent = cb; L.cb = cb; }
  }
}
function cardHurt(P) {
  if (!P.card) return;
  const e = P.card.el;
  e.classList.remove('hurt');
  void e.offsetWidth;
  e.classList.add('hurt');
}

const _v = new THREE.Vector3();
function floater(text, cls, P, world) {
  const box = $('floaters');
  if (box.childElementCount > 70) return;
  _v.copy(world).project(camera);
  if (_v.z > 1) return;
  const d = el('div', `fl ${cls || ''}`);
  d.textContent = text;
  d.style.setProperty('--c', P ? P.color : '#fff');
  d.style.left = `${((_v.x + 1) / 2) * innerWidth + rnd(-14, 14)}px`;
  d.style.top = `${((1 - _v.y) / 2) * innerHeight - 20}px`;
  box.appendChild(d);
  setTimeout(() => d.remove(), 950);
}
let bannerTimer = null;
function banner(title, sub, cls = '', ms = 1800) {
  const b = $('banner');
  b.className = `banner ${cls}`;
  b.querySelector('b').textContent = title;
  b.querySelector('span').textContent = sub || '';
  void b.offsetWidth;
  b.classList.add('on');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => b.classList.remove('on'), ms);
}
function showCount(text, go) {
  const c = $('count');
  c.textContent = text;
  c.classList.toggle('go', Boolean(go));
  c.classList.remove('pop');
  void c.offsetWidth;
  c.classList.add('on', 'pop');
  if (go) setTimeout(() => c.classList.remove('on'), 700);
}
let hurtAt = -9;
function hurtFlash() {
  // 여럿이 계속 물려도 화면이 내내 붉지 않게: 1초에 한 번, 인원이 많으면 옅게.
  if (game.gt - hurtAt < 1) return;
  hurtAt = game.gt;
  const h = $('hurt');
  h.style.setProperty('--hurt', String(Math.max(0.45, 1 - 0.07 * (players().length - 1))));
  h.classList.remove('go');
  void h.offsetWidth;
  h.classList.add('go');
}
let msgTimer = null;
function lobbyMessage(t) {
  const m = $('msg');
  m.textContent = t;
  m.classList.add('on');
  clearTimeout(msgTimer);
  msgTimer = setTimeout(() => m.classList.remove('on'), 3600);
}
let joinTimer = 0;
function joinToast(text) {
  const m = $('joinToast');
  m.textContent = text;
  m.classList.add('on');
  clearTimeout(joinTimer);
  joinTimer = setTimeout(() => m.classList.remove('on'), 3200);
}
// 자리 칸은 한 번 만들고 글자·상태만 바꿉니다(들어올 때만 튀어나오는 효과가 나도록).
const slotEls = [];
function renderLobby() {
  const box = $('slots');
  if (!box) return;
  if (!slotEls.length) {
    for (let s = 1; s <= MAX_N; s++) {
      const d = el('div', 'slot', `<b>${SLOT_INFO[s].name}</b><small>${tr('비어 있음')}</small>`);
      d.style.setProperty('--c', SLOT_INFO[s].color);
      box.appendChild(d);
      slotEls.push({ d, b: d.querySelector('b'), sm: d.querySelector('small') });
    }
  }
  const list = lobbyList();
  $('playerCount').textContent = list.length + ' / ' + MAX_N;
  for (let s = 1; s <= MAX_N; s++) {
    const { d, b, sm } = slotEls[s - 1];
    const P = list.find((p) => p.slot === s);
    const nm = P ? P.name : SLOT_INFO[s].name;
    if (b.textContent !== nm) b.textContent = nm;
    let txt = tr('비어 있음');
    if (P) {
      if (P.bot) txt = 'BOT';
      else if (practicing.has(s)) txt = tr('연습 중');
      else if (readyNow.has(s)) txt = tr('준비 완료');
      else if (P.calibrated) txt = tr('조준 완료');
      else txt = tr('연결됨');
      if (!P.connected && !P.bot) txt += ` · ${tr('끊김')}`; // 끊긴 사람 표시(예전엔 CSS 글자였습니다)
    }
    d.classList.toggle('on', Boolean(P));
    d.classList.toggle('away', Boolean(P && !P.connected));
    d.classList.toggle('cal', Boolean(P && (P.calibrated || P.bot)));
    d.classList.toggle('rdy', Boolean(P && !P.bot && readyNow.has(s)));
    d.classList.toggle('prac', Boolean(P && !P.bot && practicing.has(s)));
    if (sm.textContent !== txt) sm.textContent = txt;
  }
  // 판 중 위쪽 띠의 난이도 표시(결과 화면의 표시는 끝난 판의 난이도라 showResults 에서 정합니다)
  const t = $('diffTag');
  t.textContent = DIFF_LABEL[diff] || '보통';
  t.dataset.d = diff;
  renderNTag();
}
// 2명 이상이 하는 판이면 난이도 옆에 'n명 난이도' 를 붙입니다(인원에 맞춰 좀비가 늘고 세짐).
function renderNTag() {
  const e = $('nTag');
  if (!e) return;
  const n = game.phase === 'playing' ? scaleNow().n : 1;
  const txt = n >= 2 ? tr('{n}명 난이도', { n }) : '';
  if (e.textContent !== txt) e.textContent = txt;
  e.classList.toggle('hidden', !txt);
}

// ================================================================
// 사격
// ================================================================
const raycaster = new THREE.Raycaster();
const _ndc = new THREE.Vector2();
const _oc = new THREE.Vector3();
function raySphere(o, d, c, r) {
  _oc.subVectors(c, o);
  const tca = _oc.dot(d);
  const d2 = _oc.lengthSq() - tca * tca;
  const r2 = r * r;
  if (d2 > r2) return -1;
  const thc = Math.sqrt(r2 - d2);
  const t = tca - thc;
  if (t > 0.05) return t;
  return tca + thc > 0.05 ? tca + thc : -1;
}
function castRay(x, y) {
  _ndc.set(x * 2 - 1, -(y * 2 - 1));
  raycaster.setFromCamera(_ndc, camera);
  const o = raycaster.ray.origin;
  const d = raycaster.ray.direction;
  let best = null;
  const hitbox = D.hitbox * scaleNow().aim;
  for (const zb of game.zombies) {
    if (zb.state === 'dying' || zb.state === 'dead') continue;
    for (const sp of zb.spheres) {
      const t = raySphere(o, d, sp.p, sp.r * (1 + hitbox) + 0.03 * zb.size);
      if (t < 0) continue;
      // 머리·코어는 몸통과 겹칠 때 우선합니다.
      const eff = sp.part === 'body' ? t : t - 0.45 * zb.size;
      if (!best || eff < best.eff) best = { eff, t, zb, part: sp.part, crate: null };
    }
  }
  for (const cr of game.crates) {
    const t = raySphere(o, d, cr.pos, 0.55);
    if (t > 0 && (!best || t < best.eff)) best = { eff: t, t, zb: null, part: 'crate', crate: cr };
  }
  if (best) best.point = new THREE.Vector3().copy(o).addScaledVector(d, best.t);
  return best;
}

// ---------- 조준 도움(자석) ----------
// 화면 좌표(0~1) 근처에서 가장 가까운 과녁(좀비의 머리·몸·코어, 구급상자)을 찾습니다.
// 거리는 화면 높이 기준이고, 과녁이 화면에서 보이는 크기(반지름)만큼 빼서 '가장자리까지의 거리'로 잽니다.
// prefer: 바로 전에 잡고 있던 과녁. 조금 더 멀어도 놓지 않고(1.3배), 같은 거리면 그쪽을 고릅니다(두 과녁 사이에서 떨지 않게).
const _sp = new THREE.Vector3();
function nearestTarget(x, y, radius, prefer) {
  if (!(radius > 0)) return null;
  const asp = innerWidth / innerHeight;
  const k = 1 / (2 * Math.tan((camera.fov * Math.PI) / 360));
  let best = null;
  const test = (p, r, part, key) => {
    _sp.copy(p).project(camera);
    if (_sp.z > 1 || _sp.z < -1) return;
    const sx = (_sp.x + 1) / 2;
    const sy = (1 - _sp.y) / 2;
    if (sx < -0.05 || sx > 1.05 || sy < -0.05 || sy > 1.05) return;
    const pr = (r * k) / Math.max(0.5, camera.position.distanceTo(p));
    const d = Math.max(0, Math.hypot((sx - x) * asp, sy - y) - pr);
    const held = prefer != null && key === prefer;
    if (d > (held ? radius * 1.3 : radius)) return;
    // 머리·코어는 같은 거리라면 조금 더 끌리게
    const score = d - (part === 'body' ? 0 : pr * 0.3) - (held ? radius * 0.18 : 0);
    if (!best || score < best.score) best = { sx, sy, d, score, part, key };
  };
  for (const zb of game.zombies) {
    if (zb.state === 'dying' || zb.state === 'dead') continue;
    zb.spheres.forEach((s, i) => test(s.p, s.r, s.part, `${zb.id}:${i}`));
  }
  for (const cr of game.crates) test(cr.pos, 0.45, 'crate', `c:${cr.t0}`);
  return best;
}
// 조준점을 과녁 쪽으로 끌어당긴 위치. 가까울수록 세게(난이도의 pull 까지) 끌립니다. w = 이번에 끌린 정도.
// 끌린 위치 = 과녁 + (폰 조준 − 과녁) × (1 − w) 이라, 과녁 위에서는 조준점이 덜 움직여 '달라붙는' 느낌이 납니다.
function assistAim(x, y, P) {
  // 여럿이 하는 판은 조준 보조를 줄입니다(scale.mjs 의 aim). 대기실 연습은 그대로.
  const aimK = scaleNow().aim;
  const magnet = D.magnet * aimK;
  const t = magnet > 0 ? nearestTarget(x, y, magnet, P ? P.lockKey : null) : null;
  if (P) P.lockKey = t ? t.key : null;
  if (!t) return { x, y, lock: null, w: 0 };
  const w = D.pull * aimK * clamp((1 - t.d / magnet) * 1.4, 0, 1);
  return { x: x + (t.sx - x) * w, y: y + (t.sy - y) * w, lock: t, w };
}

function startReload(P) {
  if (P.reloading || P.down || P.ammo >= MAG) return;
  P.reloading = true;
  P.reloadStart = game.gt * 1000; // 게임 시간(화면이 느려져도 규칙은 같게)
  if (!P.bot) sfx.reload();
  if (!P.bot) send('hit', { kind: 'reload' }, P.slot);
  pushState();
}

function canShoot() {
  if (game.phase === 'lobby') return true;
  return game.phase === 'playing' && (game.stage === 'move' || game.stage === 'fight' || game.stage === 'clear');
}
// 화면 아래 플레이어 위치에서 광점을 향해 한 번만 번쩍인다.
// 조준 보정 뒤의 실제 판정 좌표를 써서 명중 지점과 빛이 일치한다.
function shotRay(P, x, y) {
  if (lite || !P.ui) return;
  const active = game.phase === 'lobby' ? lobbyList() : players();
  const origin = (active.indexOf(P) + 1) / (active.length + 1);
  view.muzzleFlash(P.color, origin);
  const dx = (x - origin) * innerWidth, dy = (y - 1) * innerHeight;
  const ray = el('i', 'shot-ray');
  ray.style.setProperty('--c', P.color);
  ray.style.left = `${origin * 100}%`;
  ray.style.width = `${Math.hypot(dx, dy)}px`;
  ray.style.transform = `rotate(${Math.atan2(dy, dx)}rad)`;
  $('effects').prepend(ray);
  ray.animate([{ opacity: 1 }, { opacity: 0.85, offset: 0.2 }, { opacity: 0 }], { duration: 140, fill: 'forwards' })
    .onfinish = () => ray.remove();
}

function fire(P, x, y) {
  if (!canShoot() || P.down) return;
  if (game.phase === 'playing' && !P.play) return;
  // 폰이 보낸 개별 탭은 같은 프레임에 도착해도 각각 한 발로 처리한다.
  if (P.reloading) return;
  if (P.ammo <= 0) {
    // 빈 총: 찰칵 소리와 '장전!' 표시만 냅니다. 폰 동작이나 장전 버튼으로 직접 장전해야 합니다.
    P.dryAt = game.gt;
    sfx.empty();
    pulse(P, 'dry', 420);
    if (!P.bot) send('hit', { kind: 'empty' }, P.slot);
    return;
  }
  P.ammo -= 1;
  P.shots += 1;
  sfx.shot(P.slot);
  pulse(P, 'fire');
  // 조준 자석으로 끌린 곳을 쏘고, 그래도 빗나갔는데 아주 가까이에 과녁이 있으면(쉬움·보통) 그 과녁을 맞힙니다.
  // 봇은 맞힐 확률 안에 조준 도움이 이미 들어 있어 자석·스냅을 쓰지 않습니다(시뮬레이션과 같게).
  const a = P.bot ? { x, y } : assistAim(x, y, P);
  let hit = castRay(a.x, a.y);
  const snap = P.bot ? 0 : D.snap * scaleNow().aim;
  if (!hit && snap > 0) {
    const t = nearestTarget(a.x, a.y, snap);
    if (t) hit = castRay(t.sx, t.sy);
  }
  if (hit) {
    _sp.copy(hit.point).project(camera);
    shotRay(P, (_sp.x + 1) / 2, (1 - _sp.y) / 2);
  } else shotRay(P, a.x, a.y);
  const playing = game.phase === 'playing';
  if (!hit) {
    // 빗나감: 연속 명중이 끊기고, 먼 곳에 작은 불꽃
    if (playing && P.streak > 0) P.streak = 0;
    _v.copy(raycaster.ray.direction).multiplyScalar(14).add(raycaster.ray.origin);
    view.sparks.emit(_v, 6, { color: '#ffffff', color2: P.color, speed: 2, life: 0.25, size: 0.07, hot: 2.2, gravity: 2 });
  } else if (hit.part === 'crate') {
    hitCrate(P, hit);
  } else {
    hitZombie(P, hit.zb, hit.part, hit.point);
  }
  pushState();
}

function hitCrate(P, hit) {
  const cr = hit.crate;
  game.crates = game.crates.filter((c) => c !== cr);
  view.remove(cr.m);
  view.sparks.emit(cr.pos, 40, { color: '#7dffb0', color2: '#ffffff', speed: 4, life: 0.8, size: 0.08, hot: 2.4, gravity: 3 });
  sfx.medkit();
  P.hits += 1;
  if (game.phase !== 'playing') return;
  const heal = D.heal;
  P.hp = Math.min(MAX_HP, P.hp + heal);
  P.score += PTS.crate;
  floater(`HP +${heal}`, 'kill', P, cr.pos);
  if (!P.bot) send('hit', { kind: 'medkit' }, P.slot);
}

function bloodAt(point, P, n, power, size) {
  view.blood.emit(point, n, { color: '#7a0c14', color2: P.color, speed: 3.2 * power * size, life: 0.8, size: 0.075 * size, gravity: 8 * size });
  view.sparks.emit(point, Math.ceil(n * 0.4), { color: '#ffffff', color2: P.color, speed: 2.6 * size, life: 0.22, size: 0.06 * size, hot: 2.6, gravity: size });
}

function hitZombie(P, zb, part, point) {
  const playing = game.phase === 'playing';
  const cfg = zb.cfg;
  const dmg = part === 'head' ? cfg.head : part === 'core' ? DMG_CORE : cfg.body;
  zb.hp -= dmg;
  zb.flinch = Math.min(1, zb.flinch + (zb.kind === 'boss' ? 0.1 : zb.kind === 'brute' ? 0.4 : 1));
  zb.flashT = 0.12;
  zb.flashColor = P.color;
  zb.lastHitBy = P.slot;
  zb.dmgBy[P.slot] = (zb.dmgBy[P.slot] || 0) + dmg;
  if (zb.kind === 'boss' && part === 'core') zb.coreDmg += dmg;
  if (zb.state === 'walk' && zb.kind !== 'boss') zb.stagger = Math.max(zb.stagger, part === 'head' ? 0.45 : 0.22);
  bloodAt(point, P, part === 'head' ? 18 : 10, part === 'head' ? 1.3 : 1, zb.size);
  view.splat(point, P.color, rnd(0.5, 0.9) * (zb.kind === 'boss' ? 1.8 : 1) * zb.size, false);
  if (part === 'head') sfx.head();
  else sfx.hit();
  pulse(P, part === 'head' || part === 'core' ? 'head' : 'hit', 420);
  P.hits += 1;
  const killed = zb.hp <= 0;
  if (playing) {
    P.streak += 1;
    P.bestStreak = Math.max(P.bestStreak, P.streak);
    const m = mult(P);
    const base = part === 'head' ? PTS.head : part === 'core' ? PTS.core : PTS.body;
    let pts = base * m;
    if (part === 'head') P.headshots += 1;
    if (killed) {
      pts += cfg.pts * m + (part === 'head' ? PTS.headKill * m : 0);
      P.kills += 1;
    }
    P.score += pts;
    floater(part === 'head' ? `HEAD +${pts}` : part === 'core' ? `CORE +${pts}` : `+${pts}`, killed ? 'kill' : part === 'body' ? '' : 'head', P, point);
    if (!P.bot) send('hit', { kind: killed ? 'kill' : part === 'head' || part === 'core' ? 'head' : 'hit', combo: m }, P.slot);
  } else if (!P.bot) {
    // 대기실 연습: 맞힌 폰도 진동하고, 처음 하는 사람의 튜토리얼 '쏘기' 단계가 이걸로 넘어갑니다.
    send('hit', { kind: killed ? 'kill' : part === 'head' || part === 'core' ? 'head' : 'hit', practice: true }, P.slot);
  }
  if (killed) killZombie(zb, P, part, point);
}

// ================================================================
// 좀비
// ================================================================
const _w = new THREE.Vector3();
let zid = 0;
let biting = 0;
let biteCap = 3;
// 같은 시선 위에 줄지어 나오지 않도록 새 좀비가 설 거리에서 앞사람과의 가로 간격을 비교합니다.
function openSpawnX(half, distance) {
  const [left, right] = viewSpan(distance);
  let bestX = cam.x, widest = -1;
  for (let i = 0; i < 5; i++) {
    const x = rnd(Math.max(-half, left), Math.min(half, right));
    let gap = Infinity;
    for (const other of game.zombies) {
      if (!hostile(other)) continue;
      const p = other.model.root.position;
      const aligned = cam.x + (p.x - cam.x) * distance / (cam.z - p.z);
      gap = Math.min(gap, Math.abs(x - aligned));
    }
    if (gap >= 0.9) return x;
    if (gap > widest) { widest = gap; bestX = x; }
  }
  return bestX;
}
function spawnZombie(kind, o = {}) {
  const cfg = KINDS[kind];
  const stageI = stageIndexAt(cam.z);
  const half = HALF_W[stageI];
  const S = scaleNow();
  const z = o.z ?? cam.z - rnd(SPAWN_NEAR, SPAWN_FAR);
  const x = o.x ?? openSpawnX(half, cam.z - z);
  const st = zombieStats(kind, S.n, diff, game.stopIdx, Boolean(o.practice));
  const size = st.size ?? 1;
  const model = view.makeZombie(kind, size);
  const zb = {
    id: ++zid, kind, cfg, model, size, state: 'walk', hp: st.hp, maxHp: st.hp,
    speed: st.speed, stop: st.stop, biteEvery: st.biteEvery, offX: o.offX ?? rnd(-2.6, 2.6),
    atkT: 0, biteDone: false, swing: false, stagger: 0, flinch: 0, flashT: 0, flashColor: '#fff', dyingT: 0, deadT: 0,
    wob: rnd(0, 6), lastHitBy: 0, dmgBy: {}, spheres: [], practice: Boolean(o.practice),
    // 보스: 약점 공격 준비
    charge: 0, chargeT: 0, cool: 3, coreDmg: 0, stunned: 0, phase: 0, nextGroan: rnd(1, 6)
  };
  if (zb.practice) {
    zb.stop = o.stop ?? 9 + rnd(0, 6);
    zb.speed = o.speed ?? rnd(0.45, 0.8);
  }
  model.root.position.set(x, 0, z);
  const r = model.radii;
  const sp = (part, anchor, rad) => ({ part, anchor, r: rad, p: new THREE.Vector3() });
  zb.spheres.push(sp('head', model.anchors.head, r.head), sp('body', model.anchors.chest, r.chest), sp('body', model.anchors.hip, r.hip));
  if (model.anchors.core) zb.spheres.push(sp('core', model.anchors.core, D.coreR * model.scale));
  model.root.updateMatrixWorld(true);
  syncSpheres(zb);
  view.add(model.root);
  game.zombies.push(zb);
  if (!zb.practice) sfx.groan(kind === 'boss' ? 0.55 : kind === 'brute' ? 0.7 : rnd(0.85, 1.25), kind === 'boss' ? 0.2 : 0.05);
  return zb;
}
function removeZombie(zb) {
  view.remove(zb.model.root);
  if (zb.model.recycle) zb.model.recycle();
  game.zombies = game.zombies.filter((z) => z !== zb);
}
const hostile = (zb) => !zb.practice && (zb.state === 'walk' || zb.state === 'attack');

function killZombie(zb, P, part, point) {
  zb.state = 'dying';
  zb.dyingT = 0;
  const big = zb.kind === 'brute' || zb.kind === 'boss';
  sfx.die(big, zb.kind === 'boss');
  if (part === 'head' && zb.kind !== 'boss') {
    zb.model.hideHead();
    bloodAt(zb.spheres[0].p, P, 30, 1.6, zb.size);
  }
  bloodAt(point, P, big ? 40 : 14, big ? 1.6 : 1, zb.size);
  _w.set(zb.model.root.position.x, 0, zb.model.root.position.z);
  view.splat(_w, P.color, (big ? 3.2 : 1.6) * zb.size, true, 9);
  if (zb.kind === 'boss') bossDown(zb, P);
}

// 무는 사람: 가장 오래전에 맞은 사람부터(아무나 고르면 인원이 많을수록 한 사람이 받는 피해가 1/n 로 줄어 너무 쉬웠습니다).
// 6명 이상이면 덩치는 한 번에 두 사람을 칩니다.
function bite(zb) {
  const targets = aliveTargets();
  if (!targets.length) return;
  const count = zb.kind === 'brute' ? scaleNow().bruteHits : 1;
  const open = biteable(targets, game.gt);
  if (!open.length) return;
  const dmg = damageOf(zb.kind, scaleNow().n, diff, game.stopIdx);
  for (const P of pickBiteTargets(open, count)) damagePlayer(P, dmg);
  sfx.bite();
}
function damagePlayer(P, dmg) {
  if (P.down || game.phase !== 'playing' || game.gt < (P.safeUntil || 0)) return;
  P.lastHurt = game.gt;
  P.taken = (P.taken || 0) + Math.min(P.hp, dmg); // 받은 피해(인원별 난이도 확인용)
  P.hp = Math.max(0, P.hp - dmg);
  P.streak = 0;
  cam.shake = Math.min(1, cam.shake + 0.5);
  hurtFlash();
  sfx.hurt();
  cardHurt(P);
  if (!P.bot) send('hit', { kind: 'hurt' }, P.slot);
  const _p = _w.set(P.shown.x * 2 - 1, -(P.shown.y * 2 - 1), 0.9).unproject(camera);
  floater(`${P.name} -${Math.ceil(dmg)}`, 'kill', P, _p);
  if (P.hp <= 0) {
    P.down = true;
    P.downs += 1;
    P.reloading = false;
    banner(tr('{p} 쓰러짐', { p: P.name }), '', 'bad', 1500);
  }
  pushState(true);
}

function stageIndexAt(z) {
  if (z > STAGE_Z[1]) return 0;
  if (z > STAGE_Z[2]) return 1;
  return 2;
}

// 카메라 앞 d(m) 에서 화면에 온전히 보이는 x 범위
const FRONT_MIN = { walker: 1.6, runner: 1.6, brute: 2.4 };
function viewSpan(d) {
  const half = Math.tan((camera.fov * Math.PI) / 360) * camera.aspect * d * 0.84;
  const mid = cam.x - cam.x * 0.7 * Math.min(1, d / 12); // 카메라가 길 가운데를 살짝 봅니다
  return [mid - half, mid + half];
}
function updateZombie(zb, dt, gdt) {
  const m = zb.model;
  const root = m.root;
  const pos = root.position;
  zb.flashT = Math.max(0, zb.flashT - dt);
  m.flash(zb.flashColor, 0.64 * (zb.flashT / 0.12) ** 1.5);
  zb.flinch = Math.max(0, zb.flinch - dt * 4);
  if (zb.state === 'dying' || zb.state === 'dead') {
    zb.dyingT += dt;
    const u = clamp(zb.dyingT / (zb.kind === 'boss' ? 1.4 : 0.55), 0, 1);
    const e = 1 - (1 - u) * (1 - u);
    m.body.rotation.x = -e * (Math.PI / 2) * 0.96;
    m.body.position.y = -e * 0.12 * m.scale;
    pos.z -= dt * (1 - u) * 0.6 * zb.size; // 맞은 방향으로 밀려남
    m.animate(dt, { speed: 0, atk: -1, flinch: 0, dead: zb.dyingT, lite });
    if (zb.dyingT > 0.7) zb.state = 'dead';
    if (zb.state === 'dead') {
      zb.deadT += dt;
      if (zb.deadT > 1.6) pos.y -= dt * 0.55 * zb.size;
      if (zb.deadT > 3.2) {
        removeZombie(zb);
        return;
      }
    }
    syncSpheres(zb);
    return;
  }
  const tx = zb.practice || zb.kind === 'boss' ? cam.x + zb.offX : clamp(cam.x + zb.offX, ...viewSpan(zb.stop));
  const tz = cam.z - zb.stop;
  let dx = tx - pos.x;
  let dz = tz - pos.z;
  const dist = Math.hypot(dx, dz);
  let moving = false;
  zb.swing = false;
  zb.stagger = Math.max(0, zb.stagger - dt);
  zb.stunned = Math.max(0, zb.stunned - dt);
  if (zb.state === 'walk') {
    if (dist < 0.2 || pos.z >= tz - 0.05) {
      zb.state = zb.practice ? 'walk' : 'attack';
      zb.atkT = zb.kind === 'boss' ? 0 : rnd(0, 0.4);
      zb.biteDone = false;
    } else if (zb.stagger <= 0 && zb.stunned <= 0) {
      const sp = zb.speed;
      dx /= dist;
      dz /= dist;
      pos.x += dx * sp * dt + Math.sin(game.gt * 0.9 + zb.wob) * 0.25 * dt;
      pos.z += dz * sp * dt;
      moving = true;
    }
  } else if (zb.state === 'attack') {
    // 카메라가 멀어졌으면 다시 따라 걷습니다.
    if (pos.z < tz - 1.2) zb.state = 'walk';
    else if (zb.kind === 'boss') bossAttack(zb, dt);
    // 한꺼번에 팔을 휘두르는 수에는 한도가 있고, 나머지는 뒤에서 차례를 기다립니다(연습 좀비는 물지 않음).
    else if (zb.stagger <= 0 && biting++ < biteCap) {
      zb.swing = true;
      if (stepAttack(zb, dt, zb.biteEvery)) bite(zb);
    }
  }
  // 겹침 풀기(서로 밀어냄)
  for (const o of game.zombies) {
    if (o === zb || o.state === 'dying' || o.state === 'dead') continue;
    const ox = pos.x - o.model.root.position.x;
    const oz = pos.z - o.model.root.position.z;
    const rr = (zb.cfg.radius * zb.size + o.cfg.radius * o.size) * 0.36;
    const d2 = ox * ox + oz * oz;
    if (d2 < rr * rr && d2 > 1e-5) {
      const d = Math.sqrt(d2);
      const push = ((rr - d) / d) * 0.5 * Math.min(1, dt * 8);
      pos.x += ox * push;
      pos.z += oz * push;
    }
  }
  const half = HALF_W[stageIndexAt(pos.z)];
  pos.x = clamp(pos.x, -half - 0.6, half + 0.6);
  // 서로 밀치다 카메라 뒤나 화면 옆 바깥으로 나가면 보이지 않는 채로 물기만 해서, 가까운 좀비는 늘 화면 안에 세웁니다.
  if (!zb.practice && zb.kind !== 'boss') {
    pos.z = Math.min(pos.z, cam.z - FRONT_MIN[zb.kind]);
    const d = cam.z - pos.z;
    if (d < 6) pos.x = clamp(pos.x, ...viewSpan(d));
  }
  root.rotation.y = Math.atan2(cam.x - pos.x, Math.max(0.5, cam.z - pos.z)) * 0.8;
  const spd = moving ? clamp(zb.speed / 3.6, 0.1, 1) : 0.05;
  m.animate(dt, {
    speed: spd, atk: zb.swing ? zb.atkT : -1, flinch: zb.flinch, dead: 0,
    charge: zb.charge, lite
  });
  zb.nextGroan -= dt;
  if (zb.nextGroan <= 0) {
    zb.nextGroan = rnd(5, 11);
    if (!zb.practice && game.phase === 'playing' && Math.random() < 0.45) sfx.groan(zb.kind === 'brute' ? 0.7 : rnd(0.8, 1.3), 0.03);
  }
  syncSpheres(zb);
}
// getWorldPosition 이 필요한 윗뼈만 새로 고칩니다(몸 전체 행렬은 그릴 때 한 번만 계산).
function syncSpheres(zb) {
  // 빠른 러너는 숙이고 달릴 때 간이 뼈대와 실제 머리가 어긋납니다.
  // 거리에 따라 모델이 교체되므로 매번 현재 보이는 몸을 기준으로 판정합니다.
  if (zb.kind === 'runner' || zb.kind === 'walker') {
    const h = lite ? null : zb.model.human;
    const fallback = zb.model.anchors;
    zb.spheres[0].anchor = h ? h.socket('head') : fallback.head;
    zb.spheres[1].anchor = h ? h.bones.chest : fallback.chest;
    zb.spheres[2].anchor = h ? h.bones.hips : fallback.hip;
  }
  for (const s of zb.spheres) s.anchor.getWorldPosition(s.p);
}

// 공격이 임박했을 때만 머리 위에 작은 경고가 차오른다. 동시 공격 수만큼만 만들어 재사용한다.
const attackMarks = [];
function updateAttackMarks() {
  let used = 0;
  if (!lite && game.phase === 'playing' && game.stage === 'fight') {
    for (const zb of game.zombies) {
      const p = attackProgress(zb);
      if (p === null) continue;
      const head = zb.spheres[0];
      _sp.copy(head.p);
      _sp.y += head.r * 1.18;
      _sp.project(camera);
      if (_sp.z > 1 || Math.abs(_sp.x) > 1.05) continue;
      let mark = attackMarks[used++];
      if (!mark) {
        const node = el('div', 'attack-mark',
          '<svg viewBox="0 0 40 46"><circle cx="20" cy="20" r="17"/>' +
          '<circle class="arc" cx="20" cy="20" r="17" pathLength="100" transform="rotate(-90 20 20)"/>' +
          '<path d="M17 10h6l-1 13h-4zM18 26h4v4h-4zM14 39h12l-6 6z"/></svg>');
        $('effects').appendChild(node);
        mark = { node, arc: node.querySelector('.arc') };
        attackMarks.push(mark);
      }
      const x = clamp((1 + _sp.x) * innerWidth / 2, 22, innerWidth - 22);
      const y = Math.max(53, (1 - _sp.y) * innerHeight / 2);
      if (mark.node.hidden) mark.node.hidden = false;
      mark.node.classList.toggle('danger', p >= 0.63);
      mark.node.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) scale(${(0.82 + p * 0.24).toFixed(2)})`;
      mark.arc.setAttribute('stroke-dasharray', `${Math.round(p * 100)} 100`);
    }
  }
  for (; used < attackMarks.length; used++) {
    const mark = attackMarks[used];
    if (!mark.node.hidden) mark.node.hidden = true;
  }
}

// ---------- 보스 ----------
function bossAttack(zb, dt) {
  const n = scaleNow().n;
  const ev = stepBoss(zb, dt, n, diff);
  if (ev === 'phase') {
    banner(tr('보스가 화났어요!'), tr('졸개가 몰려와요'), 'bad', 1700);
    sfx.alarm(true);
    cam.shake = 0.8;
    for (const k of bossAdds(n, true, game.zombies.filter(hostile).length)) spawnZombie(k);
  } else if (ev === 'charge') {
    sfx.alarm(true);
    banner(tr('코어를 쏴요!'), '', 'warn', 1600);
    send('cue', { text: '코어를 쏴요!' });
  } else if (ev === 'blocked') {
    zb.flinch = 1;
    banner(tr('저지!'), '', 'good', 1100);
    sfx.boom();
  } else if (ev === 'slam') {
    // 내려치기: 살아 있는 모두가 맞음
    sfx.boom();
    cam.shake = 1;
    const dmg = damageOf('boss', n, diff);
    for (const P of aliveTargets()) damagePlayer(P, dmg);
  }
}
function bossDown(zb, P) {
  // 기여한 만큼 보너스를 나눕니다.
  const total = Object.values(zb.dmgBy).reduce((a, b) => a + b, 0) || 1;
  for (const [slot, dmg] of Object.entries(zb.dmgBy)) {
    const Q = roster.get(Number(slot));
    if (Q) Q.score += Math.round(3000 * (dmg / total));
  }
  // 남은 좀비도 함께 쓰러뜨립니다.
  for (const o of game.zombies) {
    if (o !== zb && hostile(o)) {
      o.hp = 0;
      o.state = 'dying';
      o.dyingT = 0;
      bloodAt(o.spheres[1].p, P, 12, 1, o.size);
    }
  }
  game.wave.queue.length = 0;
  sfx.boom();
}

// ================================================================
// 웨이브 · 레일
// ================================================================
// 인원에 따른 마릿수·체력 같은 값은 scale.mjs 의 scaleFor 에 모았습니다.
function startWave(i) {
  const st = STOPS[i];
  game.wave = makeWave(i, scaleNow().n, diff, game.gt);
  game.stage = 'fight';
  game.stageT = 0;
  if (st.crate) {
    const m = view.makeMedkit();
    const pos = new THREE.Vector3(cam.x + rnd(-1.6, 1.6), 1.35, cam.z - rnd(8, 11));
    m.position.copy(pos);
    view.add(m);
    game.crates.push({ m, pos, t0: game.gt });
  }
  sfx.wave();
  banner(st.boss ? tr('보스 출현') : `WAVE ${i + 1}`, '', st.boss ? 'bad' : 'warn', 1500);
  send('cue', { text: st.boss ? '보스 출현!' : `웨이브 ${i + 1}` });
  pushState(true);
}
function beginMove(toIdx) {
  const st = STOPS[toIdx];
  cam.fromX = cam.x;
  cam.fromZ = cam.z;
  cam.toX = st.x;
  cam.toZ = st.z;
  cam.t = 0;
  cam.dur = Math.max(1.8, Math.abs(cam.fromZ - cam.toZ) / TRAVEL_SPEED);
  game.stopIdx = toIdx;
  game.stage = 'move';
  game.stageT = 0;
  const prev = toIdx > 0 ? STOPS[toIdx - 1].stage : -1;
  if (st.stage !== prev) {
    banner(`STAGE ${st.stage + 1}`, tr(STAGE_NAMES[st.stage]), '', 2600);
    sfx.alarm();
  }
  pushState(true);
}
function waveClear() {
  game.stage = 'clear';
  game.stageT = 0;
  for (const c of game.crates) view.remove(c.m);
  game.crates = [];
  const revived = [];
  for (const P of players()) {
    if (P.down) {
      P.down = false;
      P.hp = Math.round(D.revive * scaleNow().revive);
      revived.push(P.name);
    } else if (P.connected) {
      P.hp = Math.min(MAX_HP, P.hp + D.rest);
      P.score += 200;
    }
  }
  sfx.clear();
  const last = game.stopIdx >= STOPS.length - 1;
  if (last) {
    victory();
    return;
  }
  banner('CLEAR', revived.length ? tr('{p} 부활!', { p: revived.join(' ') }) : '+200', 'good', 1700);
  send('cue', { text: 'CLEAR' });
  pushState(true);
}
function victory() {
  game.victory = true;
  game.stage = 'end';
  game.stageT = 0;
  $('floaters').replaceChildren();
  syncXh();
  for (const P of players()) if (!P.down) P.score += Math.round(P.hp * 5);
  banner(tr('작전 성공!'), '', 'outcome good', 3000);
  sfx.win();
  pushState(true);
}
function defeat() {
  game.victory = false;
  game.stage = 'end';
  game.stageT = 0;
  $('floaters').replaceChildren();
  syncXh();
  for (const zb of game.zombies) if (hostile(zb)) zb.stunned = 99;
  banner(tr('전멸...'), '', 'outcome bad', 3000);
  sfx.lose();
  pushState(true);
}

function updateWave() {
  const w = game.wave;
  if (!w) return;
  const alive = game.zombies.filter(hostile);
  const st = STOPS[game.stopIdx];
  const gap = w.queue[0] === '|';
  const kind = stepSpawn(w, game.gt, alive.length);
  if (kind) spawnZombie(kind, kind === 'boss' ? { x: cam.x * 0.5, z: cam.z - 30, offX: 0 } : {});
  // 숨 돌리기가 시작되면 다음 무리를 알립니다.
  if (gap && w.queue[0] !== '|') {
    banner(tr('또 몰려와요!'), '', 'warn', 1500);
    sfx.alarm();
  }
  // 보스전: 졸개가 계속 나옴
  if (st.boss && game.gt >= w.nextAdd && alive.some((z) => z.kind === 'boss')) {
    const S = scaleNow();
    const adds = bossAdds(S.n, false, alive.length + (kind ? 1 : 0));
    if (adds.length) {
      w.nextAdd = game.gt + D.adds * S.addsEvery;
      for (const k of adds) spawnZombie(k);
    }
  }
  // 이번 틱에 마지막 좀비가 막 나왔을 수 있어 다시 셉니다(안 그러면 산 채로 남아 다음 웨이브에 카메라 뒤에서 물었습니다).
  if (!queued(w) && !game.zombies.some(hostile) && game.stageT > 1) waveClear();
  if (game.stage !== 'fight') return;
  if (aliveTargets().length) game.lostAt = null;
  else if (players().length && players().every((p) => p.down)) defeat();
  else {
    // 서 있는 사람이 모두 끊겼거나(화면 잠금 등) 나갔으면 잠깐 기다려 줍니다.
    if (game.lostAt == null) game.lostAt = game.gt;
    if (game.gt - game.lostAt > LOST_WAIT_S) {
      if (players().length) defeat();
      else backToLobby();
    }
  }
}

// ================================================================
// 봇(시험용 ?bots=N, 대기실 시연): 사람과 같은 길(setAim / fire)로 쏩니다.
// ================================================================
function botThink(P, dt, now) {
  if (P.down) return;
  const t = game.gt;
  // 빈 총: 사람처럼 알아채고 장전 동작을 하는 시간이 걸립니다.
  if (P.ammo <= 0 && !P.reloading) {
    if (!P.botEmptyAt) P.botEmptyAt = t + SKILL.notice;
    else if (t >= P.botEmptyAt) {
      P.botEmptyAt = 0;
      startReload(P);
    }
  }
  const list = game.zombies.filter((z) => z.state === 'walk' || z.state === 'attack');
  const lost = P.botTarget && !list.includes(P.botTarget);
  if (!P.botTarget || lost) {
    const sorted = list.map((z) => ({ z, d: Math.abs(z.model.root.position.z - cam.z) })).sort((a, b) => a.d - b.d);
    // 사람이 많으면 과녁을 넓게 나눠 잡습니다.
    P.botTarget = sorted.length ? sorted[Math.floor(Math.random() * Math.min(2 + scaleNow().n, sorted.length))].z : null;
    // 다음 과녁으로 옮기는 시간은 쏘는 간격 뒤에 더해집니다(시뮬레이션과 같게).
    if (P.botTarget) P.botNext = Math.max(P.botNext, t) + SKILL.swap * rnd(0.6, 1.4);
  }
  // 조준점이 어디로 가야 하는지
  let tx = 0.5 + Math.sin(now * 0.0009 + P.botWander) * 0.3;
  let ty = 0.5 + Math.cos(now * 0.0012 + P.botWander * 2) * 0.12;
  const crate = game.crates.length && list.length < 4 ? game.crates[0] : null;
  const T = P.botTarget;
  let part = 1;
  if (crate) {
    _v.copy(crate.pos).project(camera);
    tx = (_v.x + 1) / 2;
    ty = (1 - _v.y) / 2;
  } else if (T) {
    if (P.botPartFor !== T) {
      P.botPartFor = T;
      P.botHead = Math.random() < SKILL.head;
    }
    const core = T.kind === 'boss' && T.chargeT > 0;
    // 몸은 골반 쪽(가슴을 겨누면 머리 판정이 겹침). 보스는 졸개에 덜 가리는 가슴.
    part = core && Math.random() < 0.9 ? 3 : P.botHead ? 0 : T.kind === 'boss' ? 1 : 2;
    const sp = T.spheres[Math.min(part, T.spheres.length - 1)] || T.spheres[0];
    _v.copy(sp.p).project(camera);
    if (_v.z < 1) {
      tx = (_v.x + 1) / 2;
      ty = (1 - _v.y) / 2;
    }
  }
  const k = 1 - Math.exp(-dt * 11);
  setAim(P, P.aim.x + (tx - P.aim.x) * k, P.aim.y + (ty - P.aim.y) * k);
  if ((T || crate) && !P.reloading && t >= P.botNext) {
    P.botNext = t + (SKILL.cadence * rnd(0.7, 1.3)) / botForm;
    // 맞힐 확률만큼 과녁을 정확히, 아니면 옆으로 빗나가게 쏩니다.
    const far = crate || T.kind === 'boss' ? 0 : Math.max(0, cam.z - T.model.root.position.z - 9) * 0.012;
    const hit = Math.random() < Math.min(0.97, Math.min(0.95, SKILL.hit * botForm) + AIM_HELP[diff] * scaleNow().aim) - far;
    const miss = hit ? 0 : (Math.random() < 0.5 ? -1 : 1) * rnd(0.1, 0.18);
    fire(P, hit ? tx : clamp(tx + miss, 0, 1), hit ? ty : clamp(ty - 0.14, 0, 1));
    if (game.phase === 'playing' && part !== 3) P.botHead = Math.random() < SKILL.head;
  }
  if (!T && !crate && P.ammo < MAG - 4 && !P.reloading) startReload(P);
}

// ================================================================
// 마우스·키보드 시험
// ================================================================
let mouseP = null;
function localP() {
  return [...roster.values()].find((p) => p.local) || null;
}
window.addEventListener('mousemove', (e) => {
  const P = localP();
  if (P) setAim(P, e.clientX / innerWidth, e.clientY / innerHeight);
});
window.addEventListener('mousedown', (e) => {
  audio();
  const P = localP();
  if (P && e.button === 0) fire(P, P.aim.x, P.aim.y);
});
window.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    if (game.phase !== 'playing') startGame();
    return;
  }
  const P = localP();
  if (e.code === 'KeyR' && !e.repeat && P) startReload(P);
  if (e.code === 'Space' && P) {
    e.preventDefault();
    if (!e.repeat) fire(P, P.aim.x, P.aim.y);
  }
});

// ================================================================
// 판 시작·진행·끝
// ================================================================
function resetCamera() {
  cam.x = START_POS.x;
  cam.z = START_POS.z;
  cam.shake = 0;
}
function clearField() {
  for (const zb of [...game.zombies]) removeZombie(zb);
  for (const c of game.crates) view.remove(c.m);
  game.crates = [];
  game.wave = null;
}
// ---------- 대기실 연습 사격장 ----------
// 대기실 가운데 빈 곳(#range)이 화면 가로에서 차지하는 범위(0~1). 대기실이 접혀 있거나 안 보이면 화면 가운데.
function rangeBand() {
  const r = $('range');
  if (r && !$('lobby').classList.contains('hidden')) {
    const b = r.getBoundingClientRect();
    if (b.width > 120) return { a: b.left / innerWidth, b: b.right / innerWidth };
  }
  return { a: 0.3, b: 0.7 };
}
// 화면 가로 위치 sx(0~1)에 보이는, 카메라에서 dist(m) 앞의 x 좌표(대기실 카메라는 거의 정면을 봅니다)
function worldXAt(sx, dist) {
  const half = Math.tan((camera.fov * Math.PI) / 360) * camera.aspect;
  return cam.x + (sx * 2 - 1) * half * dist;
}
// 연습 좀비 하나: 사격장 안의 먼 곳에서 나와(fromD) 사격장 안의 가까운 곳(stop)까지 걸어와 섭니다.
function spawnRangeZombie(kind, o = {}) {
  const { a, b } = rangeBand();
  const m = Math.min(0.06, (b - a) * 0.2); // 가장자리는 좀비 몸 폭만큼 비움
  const at = (u) => a + m + (b - a - 2 * m) * clamp(u, 0, 1);
  const u = o.u ?? Math.random();
  const fromD = o.fromD ?? rnd(20, 28);
  const stop = o.stop ?? rnd(9, 15);
  return spawnZombie(kind, {
    practice: true, x: worldXAt(at(u + rnd(-0.15, 0.15)), fromD), z: cam.z - fromD, stop, speed: o.speed,
    offX: worldXAt(at(u), stop) - cam.x
  });
}
function startPractice() {
  clearField();
  for (let i = 0; i < 4; i++) spawnRangeZombie(i % 2 ? 'walker' : 'runner', { u: (i + 0.5) / 4, fromD: rnd(14, 20) });
}
// 튜토리얼 '쏘기' 단계용: 사격장 가운데 가까이에 아주 천천히 걷다 멈춰 서는 연습 좀비를 둘까지 채웁니다.
function practiceTargets() {
  if (game.phase !== 'lobby') return;
  const near = game.zombies.filter((z) => z.practice && z.state === 'walk' && cam.z - z.model.root.position.z < 14).length;
  for (let i = near; i < 2; i++) spawnRangeZombie('walker', { u: i % 2 ? rnd(0.58, 0.8) : rnd(0.2, 0.42), fromD: rnd(10.5, 12), stop: rnd(7.5, 8.6), speed: 0.4 });
}
function startGame() {
  if (game.phase === 'playing') return;
  const list = lobbyList().filter((p) => p.connected);
  if (!list.length) {
    lobbyMessage(tr('QR을 찍고 들어와 주세요.'));
    return;
  }
  audio();
  // 난이도는 시작할 때 정한 값으로 판 끝까지 갑니다.
  applyDifficulty();
  settings.lock(true);
  for (const b of boards) b.hide(true);
  clearField();
  for (const P of roster.values()) {
    P.play = list.includes(P);
    P.hp = MAX_HP;
    P.score = 0;
    P.kills = 0;
    P.headshots = 0;
    P.shots = 0;
    P.hits = 0;
    P.streak = 0;
    P.bestStreak = 0;
    P.down = false;
    P.downs = 0;
    P.lastHurt = undefined;
    P.safeUntil = 0;
    P.taken = 0;
    P.ammo = MAG;
    P.reloading = false;
    P.botTarget = null;
  }
  resetCamera();
  game.phase = 'playing';
  view.zombieIdle(false);
  game.stage = 'intro';
  game.stopIdx = -1;
  game.stageT = 0;
  game.gt = 0;
  game.lastCount = 0;
  game.victory = false;
  game.lostAt = null;
  game.results = [];
  $('lobby').classList.add('hidden');
  $('over').classList.add('hidden');
  $('join').classList.remove('hidden');
  $('topbar').classList.remove('hidden');
  $('msg').classList.remove('on');
  buildCards();
  syncXh();
  pushState(true);
}

function showResults() {
  game.phase = 'over';
  view.zombieIdle(true);
  const rows = players().sort((a, b) => b.score - a.score || b.kills - a.kills);
  game.results = rows.map((P, k) => ({ slot: P.slot, rank: k + 1, score: P.score, kills: P.kills, headshots: P.headshots, hp: P.hp }));
  const box = $('podium');
  box.innerHTML = '';
  $('overEyebrow').textContent = game.victory ? 'MISSION COMPLETE' : 'MISSION FAILED';
  $('diffOver').textContent = DIFF_LABEL[diff] || '보통';
  $('diffOver').dataset.d = diff;
  $('overTitle').textContent = game.victory ? tr('작전 성공') : tr('작전 실패');
  rows.forEach((P, k) => {
    const acc = P.shots ? Math.round((P.hits / P.shots) * 100) : 0;
    const e = el('div', `r${P.down ? ' ko' : ''}`);
    e.style.setProperty('--c', P.color);
    e.style.animationDelay = `${0.1 + k * 0.08}s`;
    e.innerHTML = `<span class="rank">${k + 1}</span><span class="who">${P.name}${P.bot ? '<small>BOT</small>' : ''}</span>` +
      `<span class="num"><b>${P.kills}</b><span>처치</span></span>` +
      `<span class="num"><b>${P.headshots}</b><span>헤드샷</span></span>` +
      `<span class="num"><b>${acc}%</b><span>명중률</span></span>` +
      `<span class="num"><b>${P.bestStreak}</b><span>최고 연속</span></span>` +
      `<span class="num big"><b>${nf(P.score)}</b><span>점수</span></span>`;
    box.appendChild(e);
    if (!P.bot) {
      send('result', {
        text: `${k + 1}위 · ${P.score}점`, rank: k + 1, of: rows.length, score: P.score, kills: P.kills,
        headshots: P.headshots, accuracy: acc, win: game.victory
      }, P.slot);
    }
  });
  clearField();
  settings.lock(false);
  for (const b of boards) b.hide(false);
  renderLobby();
  $('over').classList.remove('hidden');
  $('join').classList.add('hidden');
  $('topbar').classList.add('hidden');
  $('cards').innerHTML = '';
  $('count').classList.remove('on');
  syncXh();
  pushState(true);
}
function backToLobby(why) {
  for (const P of roster.values()) P.play = false;
  game.phase = 'lobby';
  view.zombieIdle(true);
  game.stage = 'intro';
  settings.lock(false);
  for (const b of boards) b.hide(false);
  applyDifficulty();
  clearField();
  resetCamera();
  $('over').classList.add('hidden');
  $('join').classList.add('hidden');
  $('topbar').classList.add('hidden');
  $('cards').innerHTML = '';
  $('count').classList.remove('on');
  $('lobby').classList.remove('hidden');
  startPractice();
  syncXh();
  renderLobby();
  if (why) lobbyMessage(why);
  pushState(true);
}

// ---------- 폰으로 보내는 상태 ----------
let pushTimer = null;
let lastPush = 0;
function statePlayers() {
  const out = {};
  const list = game.phase === 'playing' ? players() : lobbyList().filter((p) => p.connected);
  for (const P of list) {
    out[P.slot] = {
      hp: Math.ceil(P.hp), score: P.score, ammo: P.ammo, mag: MAG, reloading: P.reloading, down: P.down, streak: P.streak, mult: mult(P),
      kills: P.kills, shots: P.shots, calibrated: P.calibrated
    };
  }
  return out;
}
function buildState() {
  const st = STOPS[Math.max(0, game.stopIdx)];
  return {
    phase: game.phase,
    stage: game.phase === 'playing' ? game.stage : null,
    stageName: STAGE_NAMES[st ? st.stage : 0],
    wave: Math.max(0, game.stopIdx) + 1,
    waves: STOPS.length,
    foes: game.zombies.filter(hostile).length + queued(game.wave),
    victory: game.victory,
    difficulty: diff,
    reloadMs: D.reload, // 폰의 탄창 차오르는 모습에 씀
    players: statePlayers(),
    // 판 중에는 자주 보내므로 항목 정의(fields)는 빼고 값만 보냅니다(폰이 마지막 정의를 기억).
    settings: settings.forState({ lite: game.phase === 'playing' })
  };
}
function pushState(force) {
  const now = performance.now();
  if (!force && now - lastPush < 220) {
    if (!pushTimer) pushTimer = setTimeout(() => { pushTimer = null; pushState(true); }, 230);
    return;
  }
  clearTimeout(pushTimer);
  pushTimer = null;
  lastPush = now;
  send('game_state', buildState());
}

// ================================================================
// 한 프레임
// ================================================================
let last = performance.now();
let hudT = 0;
const _look = new THREE.Vector3();
function tick() {
  requestAnimationFrame(tick);
  const now = performance.now();
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  // 시험용 ?fast=N: 봇 판을 N배 빨리 돌려 균형을 확인합니다(그리기는 한 번).
  for (let i = 0; i < FAST; i++) step(dt, now);
  updateAttackMarks();
  view.render();
  hud(dt);
}
function step(dt, now) {
  game.gt += dt;
  game.stageT += dt;

  // ----- 판 진행 -----
  if (game.phase === 'playing') {
    if (game.stage === 'intro') {
      const left = INTRO_S - game.stageT;
      const n = Math.ceil(left - 0.4);
      if (n !== game.lastCount && n >= 1 && n <= 3) {
        game.lastCount = n;
        showCount(String(n));
        sfx.count();
      }
      if (game.stageT >= INTRO_S) {
        showCount('GO!', true);
        sfx.go();
        beginMove(0);
      }
    } else if (game.stage === 'move') {
      cam.t += dt;
      const u = clamp(cam.t / cam.dur, 0, 1);
      const e = u * u * (3 - 2 * u);
      cam.x = cam.fromX + (cam.toX - cam.fromX) * e;
      cam.z = cam.fromZ + (cam.toZ - cam.fromZ) * e;
      if (u >= 1) startWave(game.stopIdx);
    } else if (game.stage === 'fight') {
      updateWave();
    } else if (game.stage === 'clear') {
      if (game.stageT >= CLEAR_S) beginMove(game.stopIdx + 1);
    } else if (game.stage === 'end') {
      if (game.stageT >= END_S) showResults();
    }
  } else {
    // 대기실·결과: 연습 좀비를 채워 둡니다.
    if (game.phase === 'lobby') {
      const alive = game.zombies.filter((z) => z.practice && z.state === 'walk').length;
      if (alive < 3 && Math.random() < dt * 0.8) spawnRangeZombie(Math.random() < 0.4 ? 'runner' : 'walker');
    }
  }

  // ----- 카메라 -----
  const moving = game.phase === 'playing' && game.stage === 'move';
  cam.bob += dt * (moving ? 8 : 1.4);
  cam.shake = Math.max(0, cam.shake - dt * 2.2);
  const bobY = moving ? Math.sin(cam.bob) * 0.04 : Math.sin(cam.bob) * 0.008;
  const bobX = moving ? Math.cos(cam.bob * 0.5) * 0.03 : 0;
  const sh = cam.shake * cam.shake;
  camera.position.set(cam.x + bobX + (Math.random() - 0.5) * sh * 0.25, CAM_Y + bobY + (Math.random() - 0.5) * sh * 0.25, cam.z);
  _look.set(cam.x * 0.3, 1.45, cam.z - 12);
  camera.lookAt(_look);
  if (cam.pin) {
    // 개발용 고정 카메라(?cam=). 안개·조명 분위기는 여전히 레일 위치(cam.z)를 따릅니다.
    const q = cam.pin;
    camera.position.set(q[0], q[1], q[2]);
    camera.lookAt(q[3], q[4], q[5]);
    if (q[6] > 0 && camera.fov !== q[6]) {
      camera.fov = q[6];
      camera.updateProjectionMatrix();
    }
  }
  camera.updateMatrixWorld();

  // ----- 좀비 -----
  biting = 0;
  biteCap = scaleNow().biters;
  for (const zb of [...game.zombies]) updateZombie(zb, dt, dt);
  if (game.phase === 'lobby' || game.phase === 'over') {
    // 연습 좀비는 맞으면 새로 나오게 두고, 오래 서 있게 둡니다.
  }
  for (const c of game.crates) {
    c.m.position.set(c.pos.x, c.pos.y + Math.sin(game.gt * 2 + c.t0) * 0.12, c.pos.z);
    c.m.rotation.y = Math.sin(game.gt * 1.2) * 0.4;
    c.pos.y = 1.35 + Math.sin(game.gt * 2 + c.t0) * 0.12;
    c.m.userData.halo.scale.setScalar(1 + 0.12 * Math.sin(game.gt * 5));
    c.m.userData.halo.lookAt(camera.position);
  }

  // ----- 선수(재장전·봇·조준점) -----
  for (const P of roster.values()) {
    if (!P.present) continue;
    if (P.reloading && game.gt * 1000 - P.reloadStart >= D.reload) {
      P.reloading = false;
      P.ammo = MAG;
      pushState();
    }
    if (P.bot && (game.phase === 'lobby' || (game.phase === 'playing' && P.play)) && canShoot()) botThink(P, dt, now);
    updateXh(P, dt, now);
  }

  // ----- 화면 -----
  view.update(dt, cam.z);
}
function hud(dt) {
  hudT += dt;
  if (hudT > 0.1) {
    hudT = 0;
    if (game.phase === 'playing') {
      updateCards();
      const st = STOPS[Math.max(0, game.stopIdx)];
      $('stageName').textContent = `${st.stage + 1} · ${tr(STAGE_NAMES[st.stage])}`;
      waveProgress(Math.max(0, game.stopIdx));
      const left = game.zombies.filter(hostile).length + queued(game.wave);
      $('foeLeft').textContent = String(left);
    }
  }
}

// 판 안에서 상태를 주기적으로 밀어 줍니다(폰의 점수·체력 표시).
setInterval(() => { if (game.phase === 'playing') pushState(); }, 400);

syncRoster();
renderLobby();
startPractice();
syncXh();
requestAnimationFrame(tick);
// 폰 준비는 선택입니다.
for (const id of ['hintReady', 'hintAgain']) if ($(id)) $(id).textContent = tr('큰 화면에서 시작하면 바로 들어가요');
// 언어 고르기: 대기실에서만 보입니다(바꾸면 새로 고쳐 3D 간판 글자도 다시 그립니다).
mountSwitcher($('langBox'), { reload: true, compact: true });
applyDifficulty();
renderLobby();
// ?autostart 는 봇·마우스 시험 전용입니다. 폰이 한 대라도 들어와 있으면 자동으로 시작하지 않습니다.
if (AUTOSTART && (BOTS > 0 || MOUSE)) setTimeout(() => { if (!serverPlayers.length) startGame(); }, 1500);

// 디버그: 콘솔에서 상태 보기·조작
function skipToWave(i) {
  clearField();
  game.stopIdx = clamp(i, 0, STOPS.length - 1);
  const st = STOPS[game.stopIdx];
  cam.x = st.x;
  cam.z = st.z;
  if (game.phase !== 'playing') startGame();
  game.stage = 'fight';
  startWave(game.stopIdx);
}
window.__gun = {
  game, roster, cam, view, startGame, backToLobby, showResults, skipToWave, spawnZombie, fire, onAim, onShoot, onReload, onCalibrate,
  setAim, displayRtt, STOPS, players, aimAt, settings, boards, assistAim, nearestTarget, practiceTargets, rangeBand, worldXAt, spawnRangeZombie,
  victory, defeat, DIFF,
  get D() { return D; },
  get diff() { return diff; },
  step, // 균형 측정: 그리지 않고 규칙만 돌립니다
  setBots(skill, form = 1, light = false) { lite = light; SKILL = BOT_SKILL[skill] || SKILL; botForm = form; },
  constants: { MAG, DMG_CORE, STOPS, KINDS, DIFF }
};
