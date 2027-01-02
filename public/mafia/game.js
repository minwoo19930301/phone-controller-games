import { speaker, soundEnabled } from '/common/sound-output.js';
// 마피아 게임(마피아) 큰 화면: 진행자 역할을 합니다. 규칙은 logic.mjs, 장면은 scene.js.
// 카메라 방식일 때만: 폰 → 화면 profile(옷 특징값), 화면 → 폰 roster(명단)
// 폰 → 화면: act(밤 행동) vote(투표) verdict(찬반) chat(채팅) seen(역할 확인) calibrate(접속 알림) start_game(준비)
// 화면 → 폰: game_state(공개 상태) you(그 사람만 아는 정보) chat(채팅 줄) check(경찰 조사 결과) result(최종 결과) cue(짧은 안내)
// 시험: ?bots=N&autostart=1 (봇이 알아서 행동) &fast=4(진행 빠르게), window.__mafia
import { createScene } from './scene.js';
import { MIN_PLAYERS, MAX_PLAYERS, ROLES, ROLE_KO, roleCounts, peaceFirstNight, nightKills, stageSeconds, lastCall, discussSeconds, koOrdinal, slotColor, assignRoles, resolveNight, tallyVotes, tallyVerdict, checkWin, finalWinner, botNightPick, botVotePick } from './logic.mjs';
import { createSettings, fields } from '/common/settings.js';
import { sendHaptic } from '/common/haptics.js';
import { t as tr, lang, mountSwitcher } from '/common/i18n.js';
import { mountChatFeed } from '/common/chat.js';
import { cleanChat, chatRateCheck } from '/common/chat-core.mjs';
import { validDescriptor, lookalikes } from '/common/ar-person/person.mjs';
import { nightCue } from './ar-logic.mjs';

const $ = (id) => document.getElementById(id);
const t = (key, vars) => (lang() === 'ko' ? koOrdinal(tr(key, vars)) : tr(key, vars));
const params = new URLSearchParams(location.search);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const rnd = (a, b) => a + Math.random() * (b - a);
const BOTS = clamp(parseInt(params.get('bots'), 10) || 0, 0, MAX_PLAYERS);
const AUTOSTART = params.has('autostart');
const FAST = clamp(Number(params.get('fast')) || 1, 1, 12);

// ---------- 시간표(초)는 logic.mjs 의 stageSeconds. 모두 끝냈으면 아래 최소 시간만 기다립니다. ----------
const T_ROLES_MIN = 5;
const T_NIGHT_MIN = 8; // 모두 골랐어도 이만큼은 밤
const T_DAY_MIN = 10;
const T_VOTE_MIN = 4;

await Promise.race([Promise.all([document.fonts.load('400 64px Anton'), document.fonts.load('800 64px "Pretendard Variable"')]), new Promise((r) => setTimeout(r, 2000))]).catch(() => {});
const view = createScene($('cv'), { low: params.has('low') });
mountSwitcher($('langBox'), { reload: true, compact: true });
const feed = mountChatFeed($('feedBox'), { max: 6, fadeMs: 14000 });

// ---------- 소켓 ----------
const socket = io({ transports: ['websocket', 'polling'], tryAllTransports: true });
function send(event, data, slot) {
  if (!socket.connected) return;
  socket.emit('d2c', slot != null ? { event, slot, data } : { event, data });
}

// ---------- 설정 ----------
const settings = createSettings({
  game: 'mafia',
  keys: false,
  fields: [
    fields.choice('aim', '지목 방식', [{ value: 'list', label: '목록' }, { value: 'ar', label: '카메라(AR)' }], { default: 'list', hint: '카메라는 사람을 겨눠서 골라요. 안 되는 폰은 목록으로 골라요' }),
    fields.choice('discuss', '토론 시간', [{ value: 'auto', label: '자동' }, { value: '30', label: '30초' }, { value: '45', label: '45초' }, { value: '60', label: '1분' }, { value: '90', label: '1분 30초' }], { default: 'auto', hint: '자동은 사람이 적을수록 길어요. 13명부터는 45초까지예요' }),
    fields.toggle('extras', '특수 직업', { on: '켜기', off: '끄기', default: true, hint: '7명부터 군인, 13명부터 기자가 나와요' }),
    fields.toggle('reveal', '죽으면 역할 공개', { on: '공개', off: '비공개', default: true, hint: '쫓겨나거나 희생된 사람의 역할을 알려 줘요' }),
    fields.toggle('defense', '최후 변론', { on: '켜기', off: '끄기', default: false, hint: '가장 많은 표를 받은 사람이 말한 뒤 찬반을 물어요' }),
    fields.toggle('voice', '나레이션 목소리', { on: '켜기', off: '끄기', default: false, hint: '큰 화면이 진행 멘트를 읽어 줘요' }),
    fields.toggle('fill', '봇으로 채우기', { on: '켜기', off: '끄기', default: true, hint: '4명이 안 되면 봇이 빈자리를 채워요' })
  ],
  onChange: () => { renderLobby(); pushState(true); }
});
settings.attach(socket);
settings.mount($('setBox'));
settings.mount($('setBoxOver'), { compact: true });

// ---------- 카메라 지목(AR) ----------
// 폰은 옷 색 특징값만 보냅니다(사진은 폰 밖으로 안 나감). 판정은 각 폰이 하고, 화면은 명단만 나눠 줍니다.
const profiles = new Map(); // slot -> { d, cu, cl }
const arNow = () => (game.phase === 'playing' ? game.ar : settings.get('aim') === 'ar');
let rosterTimer = null;
function sendRoster() {
  if (!arNow()) return;
  clearTimeout(rosterTimer);
  rosterTimer = setTimeout(() => send('roster', { list: [...profiles].filter(([s]) => game.phase !== 'playing' || !game.players[s] || !game.players[s].bot).map(([s, p]) => ({ s, ...p })) }), 150);
}
function onProfile(d) {
  if (!d || !Number.isInteger(d.slot)) return;
  const hex = (c) => (/^#[0-9a-f]{6}$/i.test(c) ? c : '#888888');
  if (validDescriptor(d.d)) profiles.set(d.slot, { d: d.d, cu: hex(d.cu), cl: hex(d.cl) });
  else profiles.delete(d.slot);
  sendRoster();
  renderLobby();
}
// 누가 누구를 지목했는지 모두에게 크게 보여 줍니다(겨누는 모습이 어차피 보이는 방식).
function arShot(from, to, text) {
  const el = document.createElement('div');
  el.className = 'shot';
  el.style.setProperty('--a', game.players[from].color);
  el.style.setProperty('--b', to ? game.players[to].color : '#9fb2b8');
  el.innerHTML = `<span class="pn" translate="no">${esc(nameOf(from))}</span><i></i><span class="pn to" translate="no">${esc(to ? nameOf(to) : t('기권'))}</span>${text ? `<b>${esc(text)}</b>` : ''}`;
  const box = $('arShots');
  box.querySelector(`[data-from="${from}"]`)?.remove();
  el.dataset.from = from;
  box.prepend(el);
  while (box.children.length > 5) box.lastChild.remove();
  setTimeout(() => el.remove(), 7000);
  if (to) view.pose(from, 'point');
  tone(300, 0.1, 'square', 0.05); tone(150, 0.3, 'sine', 0.1, 0.07);
}

// ---------- 소리(아주 작은 합성음) ----------
let actx = null, output = null;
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
function chipUpdate() { $('soundChip').classList.toggle('on', !!actx && actx.state !== 'running'); }
function tone(freq, dur = 0.3, type = 'sine', gain = 0.12, delay = 0) {
  if (!actx || actx.state !== 'running') return;
  const o = actx.createOscillator();
  const g = actx.createGain();
  const t0 = actx.currentTime + delay;
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(output);
  o.start(t0);
  o.stop(t0 + dur + 0.05);
}
const sfx = {
  night() { tone(196, 1.2, 'sine', 0.1); tone(147, 1.6, 'sine', 0.08, 0.2); },
  day() { [523, 659, 784].forEach((f, i) => tone(f, 0.5, 'triangle', 0.09, i * 0.14)); },
  tick() { tone(880, 0.08, 'square', 0.04); },
  kill() { tone(110, 0.9, 'sawtooth', 0.1); tone(82, 1.2, 'sine', 0.12, 0.1); },
  vote() { tone(440, 0.15, 'triangle', 0.08); tone(330, 0.25, 'triangle', 0.08, 0.12); },
  join() { tone(660, 0.12, 'triangle', 0.07); tone(880, 0.16, 'triangle', 0.07, 0.09); },
  win() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.45, 'triangle', 0.1, i * 0.12)); },
  lose() { [392, 330, 262].forEach((f, i) => tone(f, 0.5, 'sawtooth', 0.07, i * 0.18)); }
};

// ---------- 나레이션 ----------
const SPEECH = { ko: 'ko-KR', en: 'en-US', ja: 'ja-JP', zh: 'zh-CN' };
function speak(text) {
  if (!soundEnabled() || !settings.get('voice') || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = SPEECH[lang()] || 'ko-KR';
    u.rate = 0.96;
    u.pitch = 0.9;
    window.speechSynthesis.speak(u);
  } catch (e) { /* 음성이 없는 기기 */ }
}
// 진행 멘트: 한국어 원문 틀(tpl)과 값(vars)을 폰에도 그대로 보냅니다(폰이 자기 언어로 번역).
function narrate(tpl, vars, subTpl, subVars) {
  game.narr = { tpl, vars: vars || null, sub: subTpl ? { tpl: subTpl, vars: subVars || null } : null };
  const main = t(tpl, vars);
  const sub = subTpl ? t(subTpl, subVars) : '';
  $('narrMain').textContent = main;
  $('narrSub').textContent = sub;
  speak(sub ? `${main} ${sub}` : main);
}
let toastTimer = null;
function toast(text, ms = 3200) {
  $('msg').textContent = text;
  $('msg').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('msg').classList.remove('on'), ms);
}

// ---------- 상태 ----------
const game = {
  phase: 'lobby', stage: '', t: 0, dur: 0, day: 0,
  players: {}, order: [], roles: {}, reveal: true, defense: false, discuss: 90,
  night: null, votes: {}, verdicts: {}, candidate: null, tally: null,
  narr: { tpl: '', vars: null, sub: null }, timeline: [], winner: null, seen: new Set(), checks: {}, botKnown: {}, botQ: [], lastSaved: {},
  nightRes: null, lastChat: {}, acted: new Set(), skip: new Set(), clock: 0, final: false, armorUsed: false, reporterUsed: false, exposed: new Set(), comp: null, peace: false
};
const newNight = () => ({ mafia: {}, doctor: {}, police: {}, reporter: null, picks: {} });
let serverPlayers = [];
const awaySince = new Map(); // 자리별로 폰이 끊긴 시각
let roomCode = '';
let hadRoom = false;
let readyNow = new Set();

const aliveList = () => game.order.filter((s) => game.players[s] && game.players[s].alive);
const roleOf = (s) => game.roles[s];
const nameOf = (s) => (game.players[s] ? game.players[s].name : `${s}P`);
const seatName = (s) => (serverPlayers.find((p) => p.slot === s) || {}).name || `${s}P`; // 이번 판 명단에 없는 사람(대기실·관전)
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const isMafia = (s) => roleOf(s) === 'mafia';
const matesOf = (s) => game.order.filter((x) => x !== s && isMafia(x));
const humanSlots = () => game.order.filter((s) => seated(s));
// 이번 판에 역할을 가진 사람(봇 아님)
function seated(s) { const p = game.players[s]; return Boolean(p && !p.bot); }
const spectators = new Set(); // 판 중에 들어온 관전 자리
const watching = () => serverPlayers.filter((p) => p.connected !== false && spectators.has(p.slot) && !seated(p.slot)).map((p) => p.slot);
const present = (s) => { const p = game.players[s]; return p && (p.bot || p.connected); };

// ---------- 방 · 접속 ----------
socket.on('connect', () => {
  let saved = null;
  try { saved = sessionStorage.getItem('pcg-mafia-room'); } catch (e) { /* 저장소 없음 */ }
  if (/^[A-Z0-9]{4}$/.test((params.get('room') || '').toUpperCase())) saved = params.get('room').toUpperCase(); // 시험용: 방 코드 지정
  socket.emit('join', { role: 'display', game: 'mafia', room: saved });
});
setInterval(() => { if (socket.connected) socket.timeout(2000).emit('ping_rtt', performance.now(), () => {}); }, 4000);
socket.on('room', async (r) => {
  try { sessionStorage.setItem('pcg-mafia-room', r.code); } catch (e) { /* 저장소 없음 */ }
  serverPlayers = r.players || [];
  roomCode = r.code;
  if (r.fresh && hadRoom && game.phase !== 'lobby') backToLobby(t('서버가 다시 시작돼서 대기실로 돌아왔어요'));
  hadRoom = true;
  $('code').textContent = r.code;
  $('codeMini').textContent = r.code;
  syncRoster();
  try {
    const res = await fetch(`/api/qr?room=${r.code}`).then((x) => x.json());
    $('qr').src = res.qr;
    $('qrMini').src = res.qr;
    $('url').textContent = res.url.replace(/^https?:\/\//, '');
    $('warn').classList.toggle('hidden', Boolean(res.secure));
  } catch (e) { /* QR 은 없어도 됨 */ }
  renderLobby();
  pushState(true);
});
let knownSlots = new Set();
socket.on('players', (p) => {
  serverPlayers = p.players || [];
  for (const sp of serverPlayers) {
    if (sp.connected !== false) awaySince.delete(sp.slot);
    else if (!awaySince.has(sp.slot)) awaySince.set(sp.slot, performance.now());
  }
  for (const sp of serverPlayers) if (!knownSlots.has(sp.slot)) sfx.join();
  knownSlots = new Set(serverPlayers.map((x) => x.slot));
  for (const s of profiles.keys()) if (game.phase !== 'playing' && !knownSlots.has(s)) profiles.delete(s); // 자리를 새 사람이 쓰면 옷이 섞이지 않게
  sendRoster();
  syncRoster();
  renderLobby();
  if (game.phase === 'playing') renderPlist();
  pushState(true);
});
socket.on('display_replaced', () => $('replaced').classList.remove('hidden'));
socket.on('ready_state', (st) => { readyNow = new Set(st && Array.isArray(st.ready) ? st.ready : []); renderLobby(); });
socket.on('start_game', () => startGame());
socket.on('profile', onProfile);

function syncRoster() {
  for (const sp of serverPlayers) {
    const p = game.players[sp.slot];
    if (p && !p.bot) { p.connected = sp.connected !== false; p.name = sp.name || p.name; }
  }
}

// ---------- 대기실 ----------
const nBotsFor = (humans) => {
  let n = Math.min(BOTS, MAX_PLAYERS - humans);
  if (humans + n < MIN_PLAYERS && settings.get('fill')) n = MIN_PLAYERS - humans;
  return Math.max(0, n);
};
// 이 인원이면 어떤 역할이 몇 명인지(모두에게 공개해도 되는 정보)
function compText(c) {
  return ROLES.filter((r) => c[r]).map((r) => `${t(ROLE_KO[r])} ${c[r]}`).join(' · ');
}
function renderLobby() {
  const el = $('slots');
  const by = new Map(serverPlayers.map((p) => [p.slot, p]));
  let html = '';
  for (let s = 1; s <= MAX_PLAYERS; s++) {
    const p = by.get(s);
    const col = slotColor(s);
    if (p) {
      const rdy = readyNow.has(s);
      html += `<div class="slot on${rdy ? ' rdy' : ''}${p.connected === false ? ' away' : ''}" style="--pc:${col}"><span class="sn" translate="no">${esc(p.name || `${s}P`)}</span>${arNow() && profiles.has(s) ? `<span class="wear"><i style="background:${profiles.get(s).cu}"></i><i style="background:${profiles.get(s).cl}"></i></span>` : ''}</div>`;
    } else html += `<div class="slot" style="--pc:${col}"><span class="sn" translate="no">${s}P</span></div>`;
  }
  el.innerHTML = html;
  const n = serverPlayers.filter((p) => p.connected !== false).length;
  const total = Math.max(MIN_PLAYERS, n + nBotsFor(n));
  $('comp').textContent = `${t('{n}명', { n: total })} · ${compText(roleCounts(total, Boolean(settings.get('extras'))))}`;
  $('hintGo').textContent = `${t('큰 화면에서 시작을 누르면 바로 시작해요')}${n < MIN_PLAYERS ? ` · ${t('4명부터, 모자라면 봇이 채워요')}` : ''}`;
  $('hintAgain').textContent = t('큰 화면에서 시작을 누르면 바로 시작해요');
  const note = $('arNote');
  note.classList.toggle('hidden', !arNow());
  if (arNow()) {
    const here = serverPlayers.filter((p) => p.connected !== false);
    const pair = lookalikes([...profiles].map(([slot, p]) => ({ slot, d: p.d })))[0];
    note.innerHTML = `<b>${t('카메라 지목: 폰에서 서로 옷을 찍어 주세요 {a}/{b}', { a: here.filter((p) => profiles.has(p.slot)).length, b: here.length })}</b>`
      + (pair ? `<span class="warnline">${esc(t('{a} 님과 {b} 님의 옷이 비슷해요', { a: seatName(pair.a), b: seatName(pair.b) }))}</span>` : `<span>${t('건너뛴 사람은 목록으로 골라요. 사진은 폰 밖으로 나가지 않아요')}</span>`);
  }
}

// ---------- 시작 ----------
function startGame() {
  if (game.phase === 'playing') return;
  audio();
  // 나간 사람에게는 역할을 주지 않습니다. 방금(4초 안) 끊긴 폰은 다시 붙을 수 있어 함께 시작합니다.
  const inRoom = serverPlayers.filter((p) => p.slot >= 1 && p.slot <= MAX_PLAYERS);
  const humans = inRoom.filter((p) => p.connected !== false || performance.now() - (awaySince.get(p.slot) ?? 0) < 4000);
  const used = new Set(inRoom.map((p) => p.slot));
  const nBots = nBotsFor(humans.length);
  if (humans.length + nBots < MIN_PLAYERS) {
    toast(t('4명부터 시작할 수 있어요. 봇 채우기를 켜 보세요.'));
    return;
  }
  const botSlots = [];
  for (let s = MAX_PLAYERS; s >= 1 && botSlots.length < nBots; s--) if (!used.has(s)) botSlots.push(s);
  game.players = {};
  for (const p of humans) game.players[p.slot] = { slot: p.slot, name: p.name || `${p.slot}P`, color: slotColor(p.slot), bot: false, connected: p.connected !== false, alive: true };
  botSlots.sort((a, b) => a - b).forEach((s, i) => { game.players[s] = { slot: s, name: t('봇 {n}', { n: i + 1 }), color: slotColor(s), bot: true, connected: true, alive: true }; });
  game.order = Object.keys(game.players).map(Number).sort((a, b) => a - b);
  spectators.clear();
  const extras = Boolean(settings.get('extras'));
  game.roles = assignRoles(game.order, Math.random, extras);
  game.comp = roleCounts(game.order.length, extras);
  game.reveal = Boolean(settings.get('reveal'));
  game.defense = Boolean(settings.get('defense'));
  game.discuss = discussSeconds(settings.get('discuss'), game.order.length);
  game.accused = new Set();
  game.hadHumans = humans.length > 0;
  game.ar = settings.get('aim') === 'ar';
  if (game.ar) sendRoster(); // 새 판의 봇이 물려받은 자리의 옷 값은 빼고 다시 알립니다
  $('arShots').textContent = '';
  game.day = 0;
  game.timeline = [];
  game.winner = null;
  game.seen = new Set();
  game.checks = {};
  game.botKnown = {};
  game.lastSaved = {};
  game.candidate = null;
  game.tally = null;
  game.votes = {};
  game.verdicts = {};
  game.night = newNight();
  game.nightRes = null;
  game.lastChat = {};
  game.clock = 0;
  game.final = false;
  game.armorUsed = false;
  game.reporterUsed = false;
  game.exposed = new Set();
  game.acted = new Set();
  game.skip = new Set();
  game.peace = false;
  settings.lock(true);
  feed.clear();
  game.phase = 'playing';
  $('lobby').classList.add('hidden');
  $('over').classList.add('hidden');
  $('hud').classList.remove('hidden');
  $('join').classList.remove('hidden');
  view.setPlayers(game.order.map((s) => ({ slot: s, name: game.players[s].name, color: game.players[s].color })));
  view.setFiguresOut(true);
  view.setLabelsVisible(true);
  for (const s of game.order) view.setLabel(s, {});
  document.body.classList.toggle('many', game.order.length > 10);
  renderPlist();
  setStage('roles');
  for (const s of humanSlots()) { sendYou(s); sendHaptic(socket, s, 'tick', 1); }
}

function backToLobby(why) {
  game.phase = 'lobby';
  game.stage = '';
  settings.lock(false);
  $('arShots').textContent = '';
  $('board').classList.add('hidden');
  $('hud').classList.add('hidden');
  $('over').classList.add('hidden');
  $('join').classList.add('hidden');
  $('lobby').classList.remove('hidden');
  game.players = {};
  game.order = [];
  view.setPlayers([]);
  view.setPhase('night', { instant: true });
  view.focus(null);
  syncRoster();
  if (why) toast(why, 5000);
  renderLobby();
  pushState(true);
}

// ---------- 단계 진행 ----------
function setStage(name, dur) {
  game.stage = name;
  game.t = 0;
  const al = aliveList();
  game.dur = dur || stageSeconds(name, { alive: al.length, discuss: game.discuss, final: game.final });
  if (game.ar && name === 'verdict') game.dur += 4; // 폰을 들어 지목된 사람을 비춰 볼 시간
  lastSecond = -1;
  $('stageBar').style.setProperty('--remaining', 1);
  game.botQ = [];
  game.cue = '';
  $('arShots').textContent = '';
  const live = name === 'night' || name === 'roles' ? 'night' : 'day';
  view.setPhase(live);
  if (name === 'roles') view.setFiguresOut(true);
  feed.setVisible(name !== 'night');
  view.poseAll('idle');
  $('stageBar').dataset.n = live;
  $('sIcoNight').classList.toggle('hidden', live !== 'night');
  $('sIcoDay').classList.toggle('hidden', live === 'night');
  switch (name) {
    case 'roles':
      cap(t('마피아 게임'));
      narrate('각자 폰에서 역할을 확인하세요.', null, '옆 사람이 보지 않게 꾹 눌러서 보세요.');
      view.focus(null);
      for (const s of game.order) if (game.players[s].bot) game.seen.add(s);
      break;
    case 'night':
      game.day += 1;
      game.night = newNight();
      game.nightRes = null;
      game.acted = new Set();
      game.peace = game.day === 1 && peaceFirstNight(game.order.length);
      cap(t('{n}번째 밤', { n: game.day }));
      sfx.night();
      if (game.ar) narrate('{n}번째 밤이 되었습니다. 모두 폰을 드세요.', { n: game.day }, game.peace ? '첫날 밤은 습격이 없습니다. 천천히 훑으면서 화면을 살짝 눌러 고르세요.' : nightKills(al.length) > 1 ? '오늘 밤은 두 명이 위험합니다. 천천히 훑으면서 화면을 살짝 눌러 고르세요.' : '사람들을 천천히 훑으세요. 고를 때는 멈추지 말고 화면을 살짝 누르세요.');
      else if (game.peace) narrate('{n}번째 밤이 되었습니다. 마을이 잠듭니다.', { n: game.day }, '첫날 밤은 습격이 없습니다. 모두 폰에서 한 명을 고르세요.');
      else if (nightKills(al.length) > 1) narrate('{n}번째 밤이 되었습니다. 마을이 잠듭니다.', { n: game.day }, '마을이 커서 오늘 밤은 두 명이 위험합니다. 모두 폰에서 한 명을 고르세요.');
      else narrate('{n}번째 밤이 되었습니다. 마을이 잠듭니다.', { n: game.day }, '모두 폰에서 한 명을 고르세요.');
      view.focus(null);
      for (const s of al) if (game.players[s].bot) {
        game.botQ.push({ at: rnd(2, 9), fn: () => {
          const role = roleOf(s);
          const pick = botNightPick(role, s, { alive: aliveList(), roles: game.roles, mates: matesOf(s), lastSaved: game.lastSaved[s], day: game.day, reporterUsed: game.reporterUsed }, Math.random);
          doAct(s, pick || 0);
        } });
      }
      for (const s of al) if (game.players[s].bot && isMafia(s) && Math.random() < 0.5) game.botQ.push({ at: rnd(3, 8), fn: () => handleChat(s, t(pickLine(BOT_NIGHT)), 'text') });
      for (const s of humanSlots()) sendYou(s);
      break;
    case 'dawn': {
      const r = game.nightRes;
      const report = r && r.report ? { name: nameOf(r.report.target), role: t(ROLE_KO[r.report.role]) } : null;
      const names = r ? r.killed.map(nameOf).join(', ') : '';
      let tpl = '날이 밝았습니다. 평온한 밤이었습니다.', vars = null, sub = null, subVars = null;
      if (r && r.killed.length) {
        sfx.kill();
        view.focus(r.killed[0], '#ff5a5f');
        tpl = '날이 밝았습니다. 간밤에 {name} 님이 마피아의 습격을 받았습니다.';
        vars = { name: names };
        if (game.reveal) {
          if (r.killed.length > 1) { sub = '정체: {role}'; subVars = { role: r.killed.map((s) => `${nameOf(s)} ${t(ROLE_KO[roleOf(s)])}`).join(', ') }; } else { sub = '정체는 {role}입니다.'; subVars = { role: t(ROLE_KO[roleOf(r.killed[0])]) }; }
        }
      } else {
        sfx.day();
        if (r && (r.saved.length || r.armored.length)) { tpl = '날이 밝았습니다. 누군가 습격에서 살아남았습니다.'; sub = '아무도 죽지 않았습니다.'; }
      }
      if (report) { sub = '특종! {name} 님의 정체는 {role}입니다.'; subVars = report; }
      narrate(tpl, vars, sub, subVars);
      cap(report ? t('기자의 특종') : t('{n}번째 낮', { n: game.day }));
      break;
    }
    case 'day':
      game.skip = new Set(game.order.filter((s) => game.players[s].bot && game.players[s].alive));
      if (game.final) {
        cap(t('마지막 재판'));
        narrate('해가 지기 전 마지막 재판입니다.', null, '이번에 마피아를 쫓아내면 시민팀, 아니면 마피아팀이 이깁니다.');
      } else narrate('토론을 시작합니다.', null, '말로 하거나 채팅으로 이야기하세요.');
      view.focus(null);
      for (const s of al) if (game.players[s].bot && Math.random() < 9 / al.length) {
        game.botQ.push({ at: rnd(3, Math.max(5, game.dur - 5)), fn: () => handleChat(s, t(pickLine(BOT_DAY)), 'text') });
      }
      // 마피아를 찾은 경찰 봇은 모두에게 알립니다.
      for (const s of al) if (game.players[s].bot && roleOf(s) === 'police') {
        const found = al.find((x) => (game.botKnown[s] || {})[x] === 'mafia');
        if (found) game.botQ.push({ at: rnd(4, 8), fn: () => { game.accused.add(found); game.lastChat[s] = undefined; handleChat(s, t('저 경찰이에요. {name} 님이 마피아예요!', { name: nameOf(found) }), 'text'); } });
      }
      break;
    case 'vote':
      game.votes = {};
      if (game.ar) narrate('투표 시간입니다.', null, '가장 수상한 사람을 폰으로 겨누고 이름 단추를 누르세요.');
      else narrate('투표 시간입니다.', null, '폰에서 가장 수상한 사람을 고르세요.');
      sfx.vote();
      for (const s of al) if (game.players[s].bot) {
        game.botQ.push({ at: rnd(3, 13), fn: () => {
          const pick = botVotePick(roleOf(s), s, { alive: aliveList(), roles: game.roles, mates: matesOf(s), known: game.botKnown[s] || {}, votes: game.votes, accused: [...game.accused] }, Math.random);
          doVote(s, pick || 0);
        } });
      }
      break;
    case 'tally': {
      const tv = tallyVotes(game.votes, al);
      game.tally = tv;
      game.candidate = tv.candidate;
      if (tv.candidate) {
        view.focus(tv.candidate, '#ffd23a');
        for (const s of al) if (game.votes[s] === tv.candidate) view.pose(s, 'point');
        narrate('{name} 님이 가장 많은 표를 받았습니다.', { name: nameOf(tv.candidate) }, '{n}표', { n: tv.max });
      } else {
        const tail = game.final ? '마피아팀이 마을을 차지합니다.' : '오늘은 아무도 쫓겨나지 않습니다.';
        narrate(tv.tie ? '표가 갈렸습니다.' : '아무도 지목되지 않았습니다.', null, tail);
      }
      break;
    }
    case 'defense':
      game.verdicts = {};
      view.focus(game.candidate, '#ffd23a');
      narrate('{name} 님, 마지막으로 할 말이 있나요?', { name: nameOf(game.candidate) }, '다른 사람들은 잘 들어 주세요.');
      break;
    case 'verdict':
      game.verdicts = {};
      if (game.ar) narrate('{name} 님을 쫓아낼까요?', { name: nameOf(game.candidate) }, '처형할지 살릴지 폰에서 눌러 주세요.');
      else narrate('{name} 님을 쫓아낼까요?', { name: nameOf(game.candidate) }, '폰에서 찬성이나 반대를 눌러 주세요.');
      for (const s of al) if (game.players[s].bot && s !== game.candidate) game.botQ.push({ at: rnd(1, 6), fn: () => doVerdict(s, Math.random() < (isMafia(game.candidate) ? 0.5 : 0.6)) });
      break;
    case 'exec': {
      const v = game.executed;
      if (v != null) {
        const p = game.players[v];
        view.focus(v, '#ff5a5f');
        sfx.kill();
        if (game.reveal) narrate('{name} 님이 마을에서 쫓겨났습니다.', { name: p.name }, '정체는 {role}입니다.', { role: t(ROLE_KO[roleOf(v)]) });
        else narrate('{name} 님이 마을에서 쫓겨났습니다.', { name: p.name });
      } else if (game.candidate != null) {
        narrate('{name} 님은 마을에 남기로 했습니다.', { name: nameOf(game.candidate) });
        view.focus(game.candidate, '#7ae0a2');
      } else narrate('오늘은 아무도 쫓겨나지 않았습니다.');
      break;
    }
    default: break;
  }
  game.executed = name === 'exec' ? game.executed : null;
  renderStage();
  renderBoard();
  updateLabels();
  renderPlist();
  pushState(true);
}

function cap(text) {
  const el = $('cap');
  el.textContent = text;
  el.classList.remove('hidden');
  el.style.animation = 'none';
  void el.offsetWidth;
  el.style.animation = '';
}

// 단계 줄 아래 글: 살아 있는 수와, 지금 얼마나 했는지. 죽은 사람 역할을 숨기는 판에서는 남은 마피아 수도 숨깁니다.
function subText() {
  const al = aliveList();
  const parts = [t('생존 {a}명', { a: al.length })];
  if (game.reveal) parts.push(t('마피아 {m}명', { m: al.filter(isMafia).length }));
  // 카메라 방식의 밤에는 '몇 명이 골랐는지'도 숨깁니다. 숫자가 오르는 순간 누가 눌렀는지 보입니다.
  if (game.stage === 'night' && !game.ar) parts.push(t('고른 사람 {a}/{b}', { a: al.filter((s) => game.acted.has(s)).length, b: al.length }));
  if (game.stage === 'vote') parts.push(t('투표 {a}/{b}', { a: Object.keys(game.votes).length, b: al.length }));
  if (game.stage === 'day') { const n = al.filter((s) => !game.players[s].bot && game.skip.has(s)).length; if (n) parts.push(t('토론 끝내기 {a}/{b}', { a: n, b: al.filter((s) => !game.players[s].bot).length })); }
  if (game.stage === 'verdict') parts.push(t('찬반 {a}/{b}', { a: Object.keys(game.verdicts).length, b: al.length - 1 }));
  return parts.join(' · ');
}
function renderStage() {
  const st = game.stage;
  const names = { roles: '역할 확인', night: '{n}번째 밤', dawn: '{n}번째 아침', day: '{n}번째 낮 · 토론', vote: '{n}번째 낮 · 투표', tally: '{n}번째 낮 · 개표', defense: '{n}번째 낮 · 최후 변론', verdict: '{n}번째 낮 · 찬반', exec: '{n}번째 낮 · 결과' };
  const fin = { day: '마지막 재판 · 토론', vote: '마지막 재판 · 투표', tally: '마지막 재판 · 개표', exec: '마지막 재판 · 결과' };
  $('stageName').textContent = t((game.final && fin[st]) || names[st] || st, { n: game.day });
  $('stageSub').textContent = subText();
}
// 개표판: 표를 받은 사람을 많은 순서로. 20명이어도 5줄까지만 보입니다.
function renderBoard() {
  const el = $('board');
  const tv = game.tally;
  if (game.stage !== 'tally' || !tv) { el.classList.add('hidden'); return; }
  const rows = Object.entries(tv.counts).map(([s, n]) => [Number(s), n]).sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  const shown = rows.slice(0, 5);
  const rest = rows.slice(5).reduce((a, [, n]) => a + n, 0);
  el.innerHTML = `<h3>${t('개표')}</h3>${shown.map(([s, n]) => `<div class="brow${s === tv.candidate ? ' top' : ''}" style="--pc:${game.players[s].color};--w:${(n / tv.max) * 100}%"><span class="pn" translate="no">${esc(game.players[s].name)}</span><i></i><b>${t('{n}표', { n })}</b></div>`).join('')}${rest || tv.skips ? `<div class="bmore">${[rest && t('그 밖의 표 {n}', { n: rest }), tv.skips && t('기권 {n}', { n: tv.skips })].filter(Boolean).join(' · ')}</div>` : ''}${rows.length ? '' : `<div class="bmore">${t('아무도 지목되지 않음')}</div>`}`;
  el.classList.remove('hidden');
}

function advance() {
  const st = game.stage;
  switch (st) {
    case 'roles': setStage('night'); break;
    case 'night': {
      const al = aliveList();
      const n = game.night;
      const res = resolveNight({ alive: al, roles: game.roles, mafiaVotes: n.mafia, doctorSaves: n.doctor, policeChecks: n.police, reporterPick: n.reporter, reporterUsed: game.reporterUsed, armorUsed: game.armorUsed, day: game.day, peace: game.peace, rand: Math.random });
      game.nightRes = res;
      game.lastSaved = { ...n.doctor };
      if (res.armored.length) game.armorUsed = true;
      if (res.report) { game.reporterUsed = true; game.exposed.add(res.report.target); if (isMafia(res.report.target)) game.accused.add(res.report.target); }
      for (const c of res.checks) {
        (game.checks[c.by] = game.checks[c.by] || {})[c.target] = c.isMafia ? 'mafia' : 'clear';
        const pp = game.players[c.by];
        if (pp && pp.bot) (game.botKnown[c.by] = game.botKnown[c.by] || {})[c.target] = game.checks[c.by][c.target];
      }
      // 결과는 'you' 안에 담아 보냅니다. 폰은 카드를 누른 동안에만 보여 줍니다.
      game.timeline.push({ day: game.day, kind: 'night', killed: res.killed.map((s) => [s, roleOf(s)]), saved: [...res.saved, ...res.armored], report: res.report });
      for (const s of res.killed) kill(s);
      for (const s of humanSlots()) sendYou(s);
      setStage('dawn');
      break;
    }
    case 'dawn': {
      const w = checkWin(aliveList(), game.roles);
      if (w) finish(w); else setStage('day');
      break;
    }
    case 'day': setStage('vote'); break;
    case 'vote': setStage('tally'); break;
    case 'tally':
      if (game.candidate == null) {
        game.timeline.push({ day: game.day, kind: 'vote', none: true, tie: game.tally ? game.tally.tie : false });
        afterDay();
      } else if (game.defense && !game.final) setStage('defense');
      else { game.executed = game.candidate; execute(game.candidate); setStage('exec'); }
      break;
    case 'defense': setStage('verdict'); break;
    case 'verdict': {
      const v = tallyVerdict(game.verdicts, aliveList(), game.candidate);
      if (v.execute) { game.executed = game.candidate; execute(game.candidate); } else { game.executed = null; game.timeline.push({ day: game.day, kind: 'vote', spared: game.candidate }); }
      setStage('exec');
      break;
    }
    case 'exec': afterDay(); break;
    default: break;
  }
}
function afterDay() {
  if (game.final) {
    const last = game.timeline[game.timeline.length - 1];
    finish(finalWinner(last && last.executed ? last.executed : null, game.roles));
    return;
  }
  const w = checkWin(aliveList(), game.roles);
  if (w) { finish(w); return; }
  if (game.clock >= lastCall({ discuss: game.discuss, defense: game.defense })) { game.final = true; setStage('day'); } else setStage('night');
}
function execute(slot) {
  game.timeline.push({ day: game.day, kind: 'vote', executed: slot, role: roleOf(slot) });
  kill(slot);
}
function kill(slot) {
  const p = game.players[slot];
  if (!p || !p.alive) return;
  p.alive = false;
  view.setAlive(slot, false);
  if (seated(slot)) { sendHaptic(socket, slot, 'fail', 1); }
  for (const s of humanSlots()) if (!game.players[s].alive) sendYou(s);
  updateLabels();
  renderPlist();
}

// ---------- 폰에서 오는 행동 ----------
// 밤에는 모든 사람이 한 명을 고르거나 넘깁니다(0). 역할이 없는 행동은 받기만 하고 아무 일도 하지 않습니다.
function doAct(slot, target) {
  const p = game.players[slot];
  if (game.stage !== 'night' || !p || !p.alive) return false;
  if (target && (!game.players[target] || !game.players[target].alive)) return false;
  const role = roleOf(slot);
  game.night.picks[slot] = target;
  game.acted.add(slot);
  if (role === 'mafia') {
    if (target && !isMafia(target)) game.night.mafia[slot] = target; else delete game.night.mafia[slot];
    for (const s of game.order) if (!game.players[s].bot && (isMafia(s) || !game.players[s].alive)) sendYou(s);
  } else {
    if (role === 'doctor') game.night.doctor[slot] = target;
    else if (role === 'police') game.night.police[slot] = target === slot ? 0 : target;
    else if (role === 'reporter') game.night.reporter = target === slot ? 0 : target;
    if (!p.bot) sendYou(slot);
  }
  $('stageSub').textContent = subText();
  pushState();
  return true;
}
// 낮: 토론을 그만하고 투표하자는 뜻. 살아 있는 사람이 모두 누르면 넘어갑니다.
function doSkip(slot) {
  const p = game.players[slot];
  if (game.stage !== 'day' || !p || !p.alive) return false;
  game.skip.add(slot);
  $('stageSub').textContent = subText();
  pushState();
  return true;
}
function doVote(slot, target) {
  const p = game.players[slot];
  if (game.stage !== 'vote' || !p || !p.alive) return false;
  if (target && (!game.players[target] || !game.players[target].alive || target === slot)) return false;
  if (game.ar && game.votes[slot] !== (target || 0)) arShot(slot, target || 0);
  game.votes[slot] = target || 0;
  $('stageSub').textContent = subText();
  pushState();
  return true;
}
function doVerdict(slot, yes) {
  const p = game.players[slot];
  if (game.stage !== 'verdict' || !p || !p.alive || slot === game.candidate) return false;
  if (game.ar && game.verdicts[slot] !== Boolean(yes)) arShot(slot, game.candidate, t(yes ? '처형' : '살리기'));
  game.verdicts[slot] = Boolean(yes);
  $('stageSub').textContent = subText();
  pushState();
  return true;
}
// 폰에서 온 행동은 이번 판에 역할을 가진 사람 것만 받습니다(관전·새 폰은 무시)
socket.on('act', (d) => {
  if (!d || !seated(d.slot)) return;
  if (d.skip) { doSkip(d.slot); return; }
  if (Number.isInteger(d.target)) doAct(d.slot, d.target);
});
socket.on('vote', (d) => { if (d && seated(d.slot)) doVote(d.slot, Number.isInteger(d.target) ? d.target : 0); });
socket.on('verdict', (d) => { if (d && seated(d.slot)) doVerdict(d.slot, d.yes); });
socket.on('seen', (d) => { if (d && seated(d.slot)) game.seen.add(d.slot); });
socket.on('calibrate', (d) => {
  if (!d) return;
  sendRoster();
  if (game.phase !== 'playing') return;
  if (!seated(d.slot) && !spectators.has(d.slot)) {
    spectators.add(d.slot);
    sfx.join();
    setTimeout(() => joinToast(t('{name} 합류 · 관전 중, 다음 판부터 참여', { name: seatName(d.slot) })), 700); // 이름이 온 뒤에
  }
  renderPlist();
  sendYou(d.slot);
  pushState(true);
});
let joinToastTimer = null;
function joinToast(text) {
  const el = $('joinToast');
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(joinToastTimer);
  joinToastTimer = setTimeout(() => el.classList.remove('on'), 3200);
}
socket.on('chat', (d) => {
  if (!d) return;
  if (d.stage === 'night' && game.stage !== 'night' && seated(d.slot) && game.players[d.slot].alive) { // 밤에 쓴 쪽지가 아침에 도착하면 공개하지 않고 버립니다
    send('cue', { text: '밤이 끝나서 쪽지는 보내지 않았어요' }, d.slot);
    return;
  }
  handleChat(d.slot, d.text, d.via === 'voice' ? 'voice' : 'text', true);
});

// ---------- 채팅 ----------
const BOT_DAY = ['저는 시민이에요.', '누가 제일 수상한가요?', '어젯밤 조용했는데요.', '말이 없는 사람이 수상해요.', '저 아니에요!', '경찰 있으면 말해 줘요.', '일단 지켜봐요.', '표가 갈리면 안 돼요.', '저는 아직 모르겠어요.'];
const BOT_NIGHT = ['누구로 할까?', '조용한 사람 어때?', '의사가 누굴까?'];
const pickLine = (arr) => arr[Math.floor(Math.random() * arr.length)];
const sendAllHumans = (event, data, filter) => { for (const s of humanSlots()) if (!filter || filter(s)) send(event, data, s); };

// 채팅 규칙: 낮에는 산 사람이 모두 앞에서(큰 화면 채팅창), 밤에는 마피아끼리만(폰에만), 죽은 사람은 유령 채팅(폰에만).
function handleChat(slot, raw, via, fromPhone) {
  if (game.phase !== 'playing') return;
  // 폰에서 온 말인데 역할이 없는 자리(봇 번호를 받은 새 폰 포함)는 관전자로만 말합니다
  const spec = Boolean(fromPhone) && !seated(slot);
  if (spec && !spectators.has(slot)) return;
  const p = spec ? { name: `${seatName(slot)} (${t('관전')})`, color: slotColor(slot), alive: true } : game.players[slot];
  const text = cleanChat(raw);
  if (!p || !text) return;
  const rc = chatRateCheck(game.lastChat[slot], Date.now());
  if (!rc.ok) return;
  game.lastChat[slot] = rc.state;
  const msg = { slot, name: p.name, color: p.color, text, via };
  if (!p.alive) {
    sendAllHumans('chat', { ...msg, scope: 'ghost' }, (s) => !game.players[s].alive);
    return;
  }
  if (game.stage === 'night') {
    if (spec) { send('cue', { text: '밤에는 말할 수 없어요' }, slot); return; }
    // 누가 마피아인지 티가 나지 않게 모든 폰에 입력칸이 있습니다. 마피아가 아니면 자기에게만 보입니다.
    if (!isMafia(slot)) { if (!p.bot) send('chat', { ...msg, scope: 'memo' }, slot); return; }
    sendAllHumans('chat', { ...msg, scope: 'mafia' }, (s) => isMafia(s) || !game.players[s].alive);
    return;
  }
  feed.add(msg);
  sendAllHumans('chat', { ...msg, scope: 'pub' });
  for (const s of watching()) send('chat', { ...msg, scope: 'pub' }, s);
}

// ---------- 공개 상태 · 개인 정보 ----------
const revealed = (p) => game.phase === 'over' || (!p.alive && game.reveal) || game.exposed.has(p.slot);
function buildState() {
  const players = game.order.map((s) => {
    const p = game.players[s];
    return { slot: s, name: p.name, color: p.color, alive: p.alive, bot: p.bot, role: revealed(p) ? roleOf(s) : null };
  });
  const al = aliveList();
  const st = {
    phase: game.phase, stage: game.stage, day: game.day, dur: game.dur * 1, left: Math.max(0, game.dur - game.t), players,
    narr: game.narr, candidate: game.candidate, code: roomCode, settings: settings.forState({ lite: true }),
    voted: Object.keys(game.votes).length, voters: al.length, verdicted: Object.keys(game.verdicts).length,
    acted: game.ar && game.stage === 'night' ? 0 : al.filter((s) => game.acted.has(s)).length, skipped: al.filter((s) => !game.players[s].bot && game.skip.has(s)).length,
    skippers: al.filter((s) => !game.players[s].bot).length, final: game.final, comp: game.comp
  };
  if (game.stage === 'tally' && game.tally) { st.counts = game.tally.counts; st.skips = game.tally.skips; }
  if (game.phase === 'over') st.result = { winner: game.winner, roles: game.roles };
  if (arNow()) st.ar = true;
  return st;
}
let lastPush = 0;
let pushTimer = null;
function pushState(force) {
  const now = performance.now();
  if (!force && now - lastPush < 250) {
    if (!pushTimer) pushTimer = setTimeout(() => { pushTimer = null; pushState(true); }, 260);
    return;
  }
  lastPush = now;
  send('game_state', game.phase === 'playing' || game.phase === 'over' ? buildState() : { phase: 'lobby', code: roomCode, settings: settings.forState({ lite: true }), ...(arNow() ? { ar: true } : {}) });
}
setInterval(() => { if (game.phase === 'playing') pushState(true); }, 1000);

function sendYou(slot) {
  const p = game.players[slot];
  if (game.phase === 'lobby') return;
  if (!seated(slot)) { send('you', { spectator: true }, slot); return; }
  const role = roleOf(slot);
  const you = {
    spectator: false, role, alive: p.alive, day: game.day, mates: isMafia(slot) ? matesOf(slot) : [],
    picks: isMafia(slot) && game.night ? game.night.mafia : null, checks: role === 'police' ? game.checks[slot] || {} : null,
    pick: game.night && game.stage === 'night' ? game.night.picks[slot] ?? null : null,
    peace: game.peace, kills: nightKills(aliveList().length),
    vote: game.stage === 'vote' ? game.votes[slot] ?? null : null,
    used: (role === 'reporter' && game.reporterUsed) || (role === 'soldier' && game.armorUsed)
  };
  if (!p.alive || game.phase === 'over') you.roles = game.roles;
  send('you', you, slot);
}

// ---------- 화면 그리기 ----------
function updateLabels() {
  for (const s of game.order) {
    const p = game.players[s];
    let sub = '';
    // 큰 판에서는 이름표가 쌓이지 않게, 죽은 사람 역할은 막 밝혀진 때만 붙입니다(명단에는 계속 보임).
    const fresh = (game.stage === 'exec' && game.executed === s) || (game.stage === 'dawn' && game.nightRes && game.nightRes.killed.includes(s));
    if (revealed(p) && (p.alive || fresh || game.order.length <= 10)) sub = t(ROLE_KO[roleOf(s)]);
    else if (game.stage === 'tally' && game.order.length <= 10 && game.tally && game.tally.counts[s]) sub = t('{n}표', { n: game.tally.counts[s] });
    view.setLabel(s, { sub, dead: !p.alive });
  }
}
function renderPlist() {
  const el = $('plist');
  if (game.phase === 'lobby') { el.innerHTML = ''; return; }
  const cnt = game.stage === 'tally' && game.tally ? game.tally.counts : {};
  el.innerHTML = game.order.map((s) => {
    const p = game.players[s];
    const tag = revealed(p) ? `<span class="pr">${t(ROLE_KO[roleOf(s)])}</span>` : !p.connected && !cnt[s] ? `<span class="pr off">${t('자리 비움')}</span>` : '';
    const v = cnt[s] ? `<span class="pv">${cnt[s]}</span>` : '';
    return `<div class="prow${p.alive ? '' : ' dead'}${game.candidate === s && ['tally', 'defense', 'verdict'].includes(game.stage) ? ' cand' : ''}" style="--pc:${p.color}"><span class="pn" translate="no">${esc(p.name)}</span>${tag}${v}</div>`;
  }).join('') + watching().slice(0, 3).map((s) => `<div class="prow watch" style="--pc:${slotColor(s)}"><span class="pn" translate="no">${esc(seatName(s))}</span><span class="pr">${t('관전')}</span></div>`).join('');
}

function finish(winner) {
  game.winner = winner;
  game.phase = 'over';
  game.stage = 'end';
  settings.lock(false);
  view.setPhase('day');
  view.setFiguresOut(true);
  view.focus(null);
  view.poseAll('idle');
  $('board').classList.add('hidden');
  view.setLabelsVisible(false); // 결과 화면 글자 뒤로 이름표가 비치지 않게
  const winRoles = (r) => (winner === 'mafia' ? r === 'mafia' : r !== 'mafia');
  for (const s of game.order) if (winRoles(roleOf(s)) && game.players[s].alive) view.pose(s, 'cheer');
  for (const s of game.order) view.setAlive(s, game.players[s].alive);
  updateLabels();
  const town = winner === 'town';
  narrate(town ? '마피아를 모두 찾아냈습니다. 시민팀 승리!' : '마피아가 마을을 차지했습니다. 마피아팀 승리!');
  sfx.win();
  // 결과 화면
  $('ovTitle').textContent = t(town ? '시민팀 승리' : '마피아팀 승리');
  $('ovLede').textContent = t(town ? '마을을 지켜 냈어요' : '마을이 어둠에 잠겼어요');
  $('ovRoles').innerHTML = game.order.map((s) => {
    const p = game.players[s];
    const won = winRoles(roleOf(s));
    return `<div class="orow${p.alive ? '' : ' dead'}${won ? ' won' : ''}" style="--pc:${p.color}"><span class="pn" translate="no">${esc(p.name)}</span><span class="rl" data-r="${roleOf(s)}">${t(ROLE_KO[roleOf(s)])}</span><span class="win">${won ? '★' : ''}</span></div>`;
  }).join('');
  const rows = game.timeline.flatMap((e) => {
    const when = e.kind === 'night' ? t('밤 {n}', { n: e.day }) : t('낮 {n}', { n: e.day });
    const texts = [];
    if (e.kind === 'night') {
      for (const [s, r] of e.killed) texts.push(t('{name} 님 희생 ({role})', { name: nameOf(s), role: t(ROLE_KO[r]) }));
      for (const s of e.saved) texts.push(t('{name} 님이 살아남았어요', { name: nameOf(s) }));
      if (e.report) texts.push(t('기자 특종: {name} 님은 {role}', { name: nameOf(e.report.target), role: t(ROLE_KO[e.report.role]) }));
      if (!texts.length) texts.push(t('평온한 밤'));
    } else if (e.executed) texts.push(t('{name} 님 추방 ({role})', { name: nameOf(e.executed), role: t(ROLE_KO[e.role]) }));
    else if (e.spared) texts.push(t('{name} 님은 남기로 했어요', { name: nameOf(e.spared) }));
    else texts.push(t(e.tie ? '표가 갈려 아무도 추방 안 됨' : '아무도 지목되지 않음'));
    return texts.map((text) => `<div><i>${when}</i><span>${text.replace(/[<>&]/g, '')}</span></div>`);
  });
  $('over').classList.toggle('big', game.order.length > 10);
  $('ovTime').innerHTML = `<h3>${t('이야기')}</h3>${rows.join('')}`;
  $('ovTime').classList.toggle('hidden', !rows.length);
  $('hud').classList.add('hidden');
  $('join').classList.add('hidden');
  $('over').classList.remove('hidden');
  $('ovTime').scrollTop = $('ovTime').scrollHeight;
  renderLobby();
  for (const s of humanSlots()) {
    const win = winRoles(roleOf(s));
    send('result', { win, winner, role: roleOf(s), text: win ? '우리 팀이 이겼어요!' : '아쉽게 졌어요' }, s);
    sendHaptic(socket, s, win ? 'perfect' : 'miss', 1);
    sendYou(s);
  }
  pushState(true);
}

// ---------- 매 프레임 ----------
let lastTs = performance.now();
let lastSecond = -1;
function frame(ts) {
  view.setInset(game.phase === 'playing' ? Math.round($('plist').offsetWidth * 0.95) : 0);
  const gap = (ts - lastTs) / 1000;
  const real = Math.min(0.05, gap);
  lastTs = ts;
  // 느린 TV에서도 게임 시계는 실제 시간대로 갑니다(화면이 잠깐 멈춘 건 1초까지만 따라잡음).
  if (game.phase === 'playing') step(Math.min(1, gap) * FAST);
  view.tick(real);
  requestAnimationFrame(frame);
}
function earlyDone() {
  const al = aliveList();
  const here = al.filter(present);
  // 카메라 방식: 밤은 누가 언제 골라도 같은 길이(끝나는 때로 티가 나지 않게), 투표와 찬반은 시간 끝까지 바꿀 수 있습니다.
  if (game.ar && ['night', 'vote', 'verdict'].includes(game.stage)) return false;
  if (game.stage === 'roles') return game.t >= T_ROLES_MIN && humanSlots().every((s) => game.seen.has(s) || !present(s));
  if (game.stage === 'night') return game.t >= T_NIGHT_MIN && here.every((s) => game.acted.has(s));
  // 사람이 모두 떨어지고 봇만 남으면 토론을 길게 끌지 않습니다.
  if (game.stage === 'day') return game.t >= T_DAY_MIN && (game.hadHumans || here.some((s) => !game.players[s].bot)) && here.every((s) => game.skip.has(s));
  if (game.stage === 'vote') return game.t >= T_VOTE_MIN && here.every((s) => s in game.votes);
  if (game.stage === 'verdict') return game.t >= 3 && here.filter((s) => s !== game.candidate).every((s) => s in game.verdicts);
  return false;
}
function step(dt) {
  game.t += dt;
  game.clock += dt;
  if (game.ar && game.stage === 'night') {
    const cue = nightCue(game.t, game.dur).name;
    if (cue === 'lower' && game.cue !== cue) { narrate('모두 폰을 내리세요.', null, '곧 날이 밝습니다.'); tone(392, 0.5, 'sine', 0.09); tone(262, 0.8, 'sine', 0.09, 0.22); }
    game.cue = cue;
  }
  for (let i = game.botQ.length - 1; i >= 0; i--) {
    if (game.t >= game.botQ[i].at) { const q = game.botQ.splice(i, 1)[0]; try { q.fn(); } catch (e) { console.error(e); } }
  }
  if (game.t >= game.dur || earlyDone()) { advance(); return; }
  const left = Math.max(0, Math.ceil(game.dur - game.t));
  if (left !== lastSecond) {
    lastSecond = left;
    $('stageBar').style.setProperty('--remaining', Math.min(1, left / game.dur));
    $('stageTime').textContent = String(left);
    $('stageTime').classList.toggle('low', left <= 5 && game.dur > 8);
    if (left <= 5 && left > 0 && game.dur > 8 && ['vote', 'night', 'verdict'].includes(game.stage)) sfx.tick();
  }
}

// ---------- 키보드(시험용) ----------
addEventListener('keydown', (e) => {
  if (e.code === 'Enter' && game.phase !== 'playing') startGame();
  if (e.code === 'KeyN' && game.phase === 'playing' && !e.metaKey) advance();
});

// ---------- 시작 ----------
$('hud').parentElement.querySelector('.join-k').textContent = t('참가');
syncRoster();
renderLobby();
view.setPlayers([]);
view.setPhase('night', { instant: true });
requestAnimationFrame(frame);
if (AUTOSTART && BOTS > 0) setTimeout(() => { if (!serverPlayers.length) startGame(); }, 1500);
window.__mafia = { game, profiles, view, settings, socket, startGame, backToLobby, advance, finish, doAct, doSkip, doVote, doVerdict, handleChat, buildState, FAST, get readyNow() { return readyNow; } };
