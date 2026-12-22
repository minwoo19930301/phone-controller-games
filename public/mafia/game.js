import { speaker, soundEnabled } from '/common/sound-output.js';
// 마피아 게임(마피아) 큰 화면: 진행자 역할을 합니다. 규칙은 logic.mjs, 장면은 scene.js.
// 폰 → 화면: act(밤 행동) vote(투표) verdict(찬반) chat(채팅) seen(역할 확인) calibrate(접속 알림) start_game(준비)
// 화면 → 폰: game_state(공개 상태) you(그 사람만 아는 정보) chat(채팅 줄) check(경찰 조사 결과) result(최종 결과) cue(짧은 안내)
// 시험: ?bots=N&autostart=1 (봇이 알아서 행동) &fast=4(진행 빠르게), window.__mafia
import { createScene } from './scene.js';
import { MIN_PLAYERS, MAX_PLAYERS, ROLE_KO, assignRoles, resolveNight, tallyVotes, tallyVerdict, checkWin, botNightPick, botVotePick } from './logic.mjs';
import { createSettings, fields, PLAYER_COLORS } from '/common/settings.js';
import { sendHaptic } from '/common/haptics.js';
import { t, lang, mountSwitcher } from '/common/i18n.js';
import { mountChatFeed } from '/common/chat.js';
import { cleanChat, chatRateCheck } from '/common/chat-core.mjs';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const rnd = (a, b) => a + Math.random() * (b - a);
const BOTS = clamp(parseInt(params.get('bots'), 10) || 0, 0, MAX_PLAYERS);
const AUTOSTART = params.has('autostart');
const FAST = clamp(Number(params.get('fast')) || 1, 1, 12);

// ---------- 시간표(초) ----------
const T_ROLES = 16; // 역할 확인
const T_ROLES_MIN = 5; // 모두 확인했어도 이만큼은 기다림
const T_NIGHT = 30; // 밤
const T_NIGHT_MIN = 12; // 모두 골랐어도 이만큼은 밤(누가 능력자인지 새어 나가지 않게)
const T_DAWN = 7; // 아침 발표
const T_VOTE = 30; // 투표
const T_VOTE_MIN = 5;
const T_TALLY = 7; // 투표 결과
const T_DEFENSE = 15; // 최후 변론
const T_VERDICT = 12; // 찬반
const T_EXEC = 7; // 처형·방면 발표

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
    fields.choice('discuss', '토론 시간', [{ value: '60', label: '1분' }, { value: '90', label: '1분 30초' }, { value: '150', label: '2분 30초' }, { value: '240', label: '4분' }], { default: '90' }),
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
  night: { mafia: {}, doctor: null, police: null }, votes: {}, verdicts: {}, candidate: null, tally: null,
  narr: { tpl: '', vars: null, sub: null }, timeline: [], winner: null, seen: new Set(), checks: {}, botKnown: {}, botQ: [], lastSaved: null,
  nightRes: null, lastChat: {}, hadKill: false
};
let serverPlayers = [];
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
  for (const sp of serverPlayers) if (!knownSlots.has(sp.slot)) sfx.join();
  knownSlots = new Set(serverPlayers.map((x) => x.slot));
  syncRoster();
  renderLobby();
  if (game.phase === 'playing') renderPlist();
  pushState(true);
});
socket.on('display_replaced', () => $('replaced').classList.remove('hidden'));
socket.on('ready_state', (st) => { readyNow = new Set(st && Array.isArray(st.ready) ? st.ready : []); renderLobby(); });
socket.on('start_game', () => startGame());

function syncRoster() {
  for (const sp of serverPlayers) {
    const p = game.players[sp.slot];
    if (p && !p.bot) { p.connected = sp.connected !== false; p.name = sp.name || p.name; }
  }
}

// ---------- 대기실 ----------
function renderLobby() {
  const el = $('slots');
  const by = new Map(serverPlayers.map((p) => [p.slot, p]));
  let html = '';
  for (let s = 1; s <= MAX_PLAYERS; s++) {
    const p = by.get(s);
    const col = PLAYER_COLORS[s];
    if (p) {
      const rdy = readyNow.has(s);
      html += `<div class="slot on${rdy ? ' rdy' : ''}" style="--pc:${col}"><span class="sn">${esc(p.name || `${s}P`)}</span><span>${t(rdy ? '준비 완료' : p.connected === false ? '자리 비움' : '연결됨')}</span></div>`;
    } else html += `<div class="slot" style="--pc:${col}"><span class="sn">${s}P</span><span>${t('비어 있음')}</span></div>`;
  }
  el.innerHTML = html;
  const n = serverPlayers.length;
  $('hintGo').innerHTML = `${t('큰 화면에서 시작을 누르면 바로 시작해요')} · ${t('{n}명', { n })}${n < MIN_PLAYERS ? ` (${t('4명부터, 모자라면 봇이 채워요')})` : ''}`;
  $('hintAgain').innerHTML = `${t('큰 화면에서 시작을 누르면 바로 시작해요')}`;
}

// ---------- 시작 ----------
function startGame() {
  if (game.phase === 'playing') return;
  audio();
  const humans = serverPlayers.filter((p) => p.slot >= 1 && p.slot <= MAX_PLAYERS);
  const used = new Set(humans.map((p) => p.slot));
  let nBots = Math.min(BOTS, MAX_PLAYERS - humans.length);
  if (humans.length + nBots < MIN_PLAYERS && settings.get('fill')) nBots = MIN_PLAYERS - humans.length;
  if (humans.length + nBots < MIN_PLAYERS) {
    toast(t('4명부터 시작할 수 있어요. 봇 채우기를 켜 보세요.'));
    return;
  }
  const botSlots = [];
  for (let s = MAX_PLAYERS; s >= 1 && botSlots.length < nBots; s--) if (!used.has(s)) botSlots.push(s);
  game.players = {};
  for (const p of humans) game.players[p.slot] = { slot: p.slot, name: p.name || `${p.slot}P`, color: p.color || PLAYER_COLORS[p.slot], bot: false, connected: p.connected !== false, alive: true };
  for (const s of botSlots) game.players[s] = { slot: s, name: `${s}P`, color: PLAYER_COLORS[s], bot: true, connected: true, alive: true };
  game.order = Object.keys(game.players).map(Number).sort((a, b) => a - b);
  spectators.clear();
  game.roles = assignRoles(game.order, Math.random);
  game.reveal = Boolean(settings.get('reveal'));
  game.defense = Boolean(settings.get('defense'));
  game.discuss = Number(settings.get('discuss')) || 90;
  game.day = 0;
  game.timeline = [];
  game.winner = null;
  game.seen = new Set();
  game.checks = {};
  game.botKnown = {};
  game.lastSaved = null;
  game.candidate = null;
  game.tally = null;
  game.votes = {};
  game.verdicts = {};
  game.night = { mafia: {}, doctor: null, police: null };
  game.nightRes = null;
  game.lastChat = {};
  settings.lock(true);
  feed.clear();
  game.phase = 'playing';
  $('lobby').classList.add('hidden');
  $('over').classList.add('hidden');
  $('hud').classList.remove('hidden');
  $('join').classList.remove('hidden');
  view.setPlayers(game.order.map((s) => ({ slot: s, name: game.players[s].name, color: game.players[s].color })));
  view.setFiguresOut(true);
  for (const s of game.order) view.setLabel(s, {});
  renderPlist();
  setStage('roles', T_ROLES);
  for (const s of humanSlots()) { sendYou(s); sendHaptic(socket, s, 'tick', 1); }
}

function backToLobby(why) {
  game.phase = 'lobby';
  game.stage = '';
  settings.lock(false);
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
  game.dur = dur;
  lastSecond = -1;
  $('stageBar').style.setProperty('--remaining', 1);
  game.botQ = [];
  const al = aliveList();
  const night = name === 'night' || name === 'roles';
  const live = (name === 'night') ? 'night' : name === 'roles' ? 'night' : 'day';
  view.setPhase(live);
  if (name === 'roles') view.setFiguresOut(true);
  feed.setVisible(name !== 'night');
  view.poseAll('idle');
  $('stageBar').dataset.n = live === 'night' ? 'night' : 'day';
  $('sIcoNight').classList.toggle('hidden', live !== 'night');
  $('sIcoDay').classList.toggle('hidden', live === 'night');
  void night;
  switch (name) {
    case 'roles':
      cap(t('마피아 게임'));
      narrate('각자 폰에서 역할을 확인하세요.', null, '옆 사람이 보지 않게 꾹 눌러서 보세요.');
      view.focus(null);
      for (const s of game.order) if (game.players[s].bot) game.seen.add(s);
      break;
    case 'night':
      game.day += 1;
      game.night = { mafia: {}, doctor: null, police: null };
      game.nightRes = null;
      cap(t('{n}번째 밤', { n: game.day }));
      sfx.night();
      narrate('{n}번째 밤이 되었습니다. 마을이 잠듭니다.', { n: game.day }, '마피아는 희생자를, 의사는 지킬 사람을, 경찰은 조사할 사람을 고르세요.');
      view.focus(null);
      for (const s of al) if (game.players[s].bot && ['mafia', 'doctor', 'police'].includes(roleOf(s))) {
        game.botQ.push({ at: rnd(2, 10), fn: () => {
          const pick = botNightPick(roleOf(s), s, { alive: aliveList(), roles: game.roles, mates: matesOf(s), lastSaved: game.lastSaved }, Math.random);
          if (pick) doAct(s, pick);
        } });
      }
      for (const s of al) if (game.players[s].bot && isMafia(s) && Math.random() < 0.7) game.botQ.push({ at: rnd(3, 8), fn: () => handleChat(s, t(pickLine(BOT_NIGHT)), 'text') });
      for (const s of humanSlots()) sendYou(s);
      break;
    case 'dawn': {
      const r = game.nightRes;
      if (r && r.killed) {
        const p = game.players[r.killed];
        sfx.kill();
        view.focus(r.killed, '#ff5a5f');
        if (game.reveal) narrate('날이 밝았습니다. 간밤에 {name} 님이 마피아의 습격을 받았습니다.', { name: p.name }, '정체는 {role}입니다.', { role: t(ROLE_KO[roleOf(r.killed)]) });
        else narrate('날이 밝았습니다. 간밤에 {name} 님이 마피아의 습격을 받았습니다.', { name: p.name });
      } else if (r && r.saved) {
        sfx.day();
        narrate('날이 밝았습니다. 의사가 습격당한 사람을 살려 냈습니다.', null, '아무도 죽지 않았습니다.');
      } else {
        sfx.day();
        narrate('날이 밝았습니다. 평온한 밤이었습니다.');
      }
      cap(t('{n}번째 낮', { n: game.day }));
      break;
    }
    case 'day':
      narrate('토론을 시작합니다.', null, '말로 하거나 채팅으로 이야기하세요.');
      view.focus(null);
      for (const s of al) if (game.players[s].bot) {
        const n = 1 + Math.floor(Math.random() * 3);
        for (let i = 0; i < n; i++) game.botQ.push({ at: rnd(4, Math.max(6, dur - 6)), fn: () => handleChat(s, t(pickLine(BOT_DAY)), 'text') });
      }
      break;
    case 'vote':
      game.votes = {};
      narrate('투표 시간입니다.', null, '폰에서 가장 수상한 사람을 고르세요.');
      sfx.vote();
      for (const s of al) if (game.players[s].bot) {
        game.botQ.push({ at: rnd(3, 16), fn: () => {
          const pick = botVotePick(roleOf(s), s, { alive: aliveList(), roles: game.roles, mates: matesOf(s), known: game.botKnown[s] || {} }, Math.random);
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
      } else if (tv.tie) {
        narrate('표가 갈렸습니다.', null, '오늘은 아무도 쫓겨나지 않습니다.');
      } else {
        narrate('아무도 지목되지 않았습니다.', null, '오늘은 아무도 쫓겨나지 않습니다.');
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
      narrate('{name} 님을 쫓아낼까요?', { name: nameOf(game.candidate) }, '폰에서 찬성이나 반대를 눌러 주세요.');
      for (const s of al) if (game.players[s].bot && s !== game.candidate) game.botQ.push({ at: rnd(1, 7), fn: () => doVerdict(s, Math.random() < (isMafia(game.candidate) ? 0.5 : 0.6)) });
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

function renderStage() {
  const st = game.stage;
  const names = { roles: '역할 확인', night: '{n}번째 밤', dawn: '{n}번째 아침', day: '{n}번째 낮 · 토론', vote: '{n}번째 낮 · 투표', tally: '{n}번째 낮 · 개표', defense: '{n}번째 낮 · 최후 변론', verdict: '{n}번째 낮 · 찬반', exec: '{n}번째 낮 · 결과' };
  $('stageName').textContent = t(names[st] || st, { n: game.day });
  $('stageSub').textContent = t(`생존 {a}명 · 마피아 {m}명`, { a: aliveList().length, m: game.order.filter((s) => isMafia(s) && game.players[s].alive).length });
}

function advance() {
  const st = game.stage;
  switch (st) {
    case 'roles': setStage('night', T_NIGHT); break;
    case 'night': {
      const al = aliveList();
      const res = resolveNight({ alive: al, roles: game.roles, mafiaVotes: game.night.mafia, doctorSave: game.night.doctor, policeCheck: game.night.police, rand: Math.random });
      game.nightRes = res;
      if (game.night.doctor != null) game.lastSaved = game.night.doctor;
      if (res.check) {
        const c = res.check;
        game.checks[c.target] = c.isMafia ? 'mafia' : 'clear';
        const pp = game.players[c.by];
        if (pp && pp.bot) { (game.botKnown[c.by] = game.botKnown[c.by] || {})[c.target] = game.checks[c.target]; }
        else if (seated(c.by)) send('check', { target: c.target, isMafia: c.isMafia, day: game.day }, c.by);
      }
      game.timeline.push({ day: game.day, kind: 'night', killed: res.killed, saved: res.saved ? res.target : null, role: res.killed ? roleOf(res.killed) : null });
      if (res.killed) kill(res.killed);
      setStage('dawn', T_DAWN);
      break;
    }
    case 'dawn': {
      const w = checkWin(aliveList(), game.roles);
      if (w) finish(w); else setStage('day', game.discuss);
      break;
    }
    case 'day': setStage('vote', T_VOTE); break;
    case 'vote': setStage('tally', T_TALLY); break;
    case 'tally':
      if (game.candidate == null) { game.timeline.push({ day: game.day, kind: 'vote', none: true, tie: game.tally ? game.tally.tie : false }); afterDay(); }
      else if (game.defense) setStage('defense', T_DEFENSE);
      else { game.executed = game.candidate; execute(game.candidate); setStage('exec', T_EXEC); }
      break;
    case 'defense': setStage('verdict', T_VERDICT); break;
    case 'verdict': {
      const v = tallyVerdict(game.verdicts, aliveList(), game.candidate);
      if (v.execute) { game.executed = game.candidate; execute(game.candidate); } else { game.executed = null; game.timeline.push({ day: game.day, kind: 'vote', spared: game.candidate }); }
      setStage('exec', T_EXEC);
      break;
    }
    case 'exec': afterDay(); break;
    default: break;
  }
}
function afterDay() {
  const w = checkWin(aliveList(), game.roles);
  if (w) finish(w); else setStage('night', T_NIGHT);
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
function doAct(slot, target) {
  const p = game.players[slot];
  if (game.stage !== 'night' || !p || !p.alive) return false;
  const role = roleOf(slot);
  const tg = game.players[target];
  if (!tg || !tg.alive) return false;
  if (role === 'mafia') {
    if (isMafia(target)) return false;
    game.night.mafia[slot] = target;
    for (const s of game.order) if (!game.players[s].bot && (isMafia(s) || !game.players[s].alive)) sendYou(s);
  } else if (role === 'doctor') game.night.doctor = target;
  else if (role === 'police') { if (target === slot) return false; game.night.police = target; } else return false;
  return true;
}
function doVote(slot, target) {
  const p = game.players[slot];
  if (game.stage !== 'vote' || !p || !p.alive) return false;
  if (target && (!game.players[target] || !game.players[target].alive || target === slot)) return false;
  game.votes[slot] = target || 0;
  pushState();
  return true;
}
function doVerdict(slot, yes) {
  const p = game.players[slot];
  if (game.stage !== 'verdict' || !p || !p.alive || slot === game.candidate) return false;
  game.verdicts[slot] = Boolean(yes);
  pushState();
  return true;
}
// 폰에서 온 행동은 이번 판에 역할을 가진 사람 것만 받습니다(관전·새 폰은 무시)
socket.on('act', (d) => { if (d && seated(d.slot) && Number.isInteger(d.target) && !doAct(d.slot, d.target)) send('cue', { text: '지금은 고를 수 없어요' }, d.slot); });
socket.on('vote', (d) => { if (d && seated(d.slot)) doVote(d.slot, Number.isInteger(d.target) ? d.target : 0); });
socket.on('verdict', (d) => { if (d && seated(d.slot)) doVerdict(d.slot, d.yes); });
socket.on('seen', (d) => { if (d && seated(d.slot)) game.seen.add(d.slot); });
socket.on('calibrate', (d) => {
  if (!d) return;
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
socket.on('chat', (d) => { if (d) handleChat(d.slot, d.text, d.via === 'voice' ? 'voice' : 'text', true); });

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
  const p = spec ? { name: `${seatName(slot)} (${t('관전')})`, color: PLAYER_COLORS[slot], alive: true } : game.players[slot];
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
    if (!isMafia(slot)) { if (!p.bot) send('cue', { text: '밤에는 말할 수 없어요' }, slot); return; }
    sendAllHumans('chat', { ...msg, scope: 'mafia' }, (s) => isMafia(s) || !game.players[s].alive);
    return;
  }
  feed.add(msg);
  sendAllHumans('chat', { ...msg, scope: 'pub' });
  for (const s of watching()) send('chat', { ...msg, scope: 'pub' }, s);
}

// ---------- 공개 상태 · 개인 정보 ----------
const revealed = (p) => game.phase === 'over' || (!p.alive && game.reveal);
function buildState() {
  const players = game.order.map((s) => {
    const p = game.players[s];
    return { slot: s, name: p.name, color: p.color, alive: p.alive, bot: p.bot, role: revealed(p) ? roleOf(s) : null };
  });
  const al = aliveList();
  const st = {
    phase: game.phase, stage: game.stage, day: game.day, dur: game.dur * 1, left: Math.max(0, game.dur - game.t), players,
    narr: game.narr, candidate: game.candidate, code: roomCode, settings: settings.forState({ lite: true }),
    voted: Object.keys(game.votes).length, voters: al.length, verdicted: Object.keys(game.verdicts).length
  };
  if (game.stage === 'tally' && game.tally) { st.counts = game.tally.counts; st.skips = game.tally.skips; }
  if (game.phase === 'over') st.result = { winner: game.winner, roles: game.roles };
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
  send('game_state', game.phase === 'playing' || game.phase === 'over' ? buildState() : { phase: 'lobby', code: roomCode, settings: settings.forState({ lite: true }) });
}
setInterval(() => { if (game.phase === 'playing') pushState(true); }, 1000);

function sendYou(slot) {
  const p = game.players[slot];
  if (game.phase === 'lobby') return;
  if (!seated(slot)) { send('you', { spectator: true }, slot); return; }
  const you = { spectator: false, role: roleOf(slot), alive: p.alive, mates: isMafia(slot) ? matesOf(slot) : [], picks: isMafia(slot) ? game.night.mafia : null, checks: roleOf(slot) === 'police' ? game.checks : null };
  if (!p.alive || game.phase === 'over') you.roles = game.roles;
  send('you', you, slot);
}

// ---------- 화면 그리기 ----------
function updateLabels() {
  for (const s of game.order) {
    const p = game.players[s];
    let sub = '';
    if (game.phase === 'over') sub = t(ROLE_KO[roleOf(s)]);
    else if (!p.alive && game.reveal) sub = t(ROLE_KO[roleOf(s)]);
    else if (game.stage === 'tally' && game.tally && game.tally.counts[s]) sub = t('{n}표', { n: game.tally.counts[s] });
    view.setLabel(s, { sub, dead: !p.alive });
  }
}
function renderPlist() {
  const el = $('plist');
  if (game.phase === 'lobby') { el.innerHTML = ''; return; }
  const cnt = game.stage === 'tally' && game.tally ? game.tally.counts : {};
  el.innerHTML = game.order.map((s) => {
    const p = game.players[s];
    const role = revealed(p) ? `<span class="pr">${t(ROLE_KO[roleOf(s)])}</span>` : p.bot ? '<span class="pr bot">BOT</span>' : `<span class="pr">${t(p.connected ? '연결됨' : '자리 비움')}</span>`;
    const v = cnt[s] ? `<span class="pv">${cnt[s]}</span>` : '';
    return `<div class="prow${p.alive ? '' : ' dead'}${game.candidate === s && ['tally', 'defense', 'verdict'].includes(game.stage) ? ' cand' : ''}" style="--pc:${p.color}"><span class="pn">${esc(p.name)}</span>${role}${v}</div>`;
  }).join('') + watching().map((s) => `<div class="prow watch" style="--pc:${PLAYER_COLORS[s]}"><span class="pn">${esc(seatName(s))}</span><span class="pr">${t('관전')}</span></div>`).join('');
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
    return `<div class="orow${p.alive ? '' : ' dead'}" style="--pc:${p.color}"><span class="pn">${esc(p.name)}</span>${p.bot ? '<span>BOT</span>' : ''}<span class="rl" data-r="${roleOf(s)}">${t(ROLE_KO[roleOf(s)])}</span><span class="win">${won ? '★' : ''}</span></div>`;
  }).join('');
  const rows = game.timeline.map((e) => {
    const when = e.kind === 'night' ? t('밤 {n}', { n: e.day }) : t('낮 {n}', { n: e.day });
    let text;
    if (e.kind === 'night') {
      if (e.killed) text = t('{name} 님 희생 ({role})', { name: nameOf(e.killed), role: t(ROLE_KO[e.role]) });
      else if (e.saved) text = t('의사가 {name} 님을 살렸어요', { name: nameOf(e.saved) });
      else text = t('평온한 밤');
    } else if (e.executed) text = t('{name} 님 추방 ({role})', { name: nameOf(e.executed), role: t(ROLE_KO[e.role]) });
    else if (e.spared) text = t('{name} 님은 남기로 했어요', { name: nameOf(e.spared) });
    else text = t(e.tie ? '표가 갈려 아무도 추방 안 됨' : '아무도 지목되지 않음');
    return `<div><i>${when}</i><span>${text.replace(/[<>&]/g, '')}</span></div>`;
  });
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
  const real = Math.min(0.05, (ts - lastTs) / 1000);
  lastTs = ts;
  if (game.phase === 'playing') step(real * FAST);
  view.tick(real);
  requestAnimationFrame(frame);
}
function earlyDone() {
  const al = aliveList();
  if (game.stage === 'roles') return game.t >= T_ROLES_MIN && humanSlots().every((s) => game.seen.has(s) || !present(s));
  if (game.stage === 'night') {
    if (game.t < T_NIGHT_MIN) return false;
    const actors = al.filter((s) => present(s) && ['mafia', 'doctor', 'police'].includes(roleOf(s)));
    return actors.every((s) => (isMafia(s) ? game.night.mafia[s] : roleOf(s) === 'doctor' ? game.night.doctor : game.night.police) != null);
  }
  if (game.stage === 'vote') return game.t >= T_VOTE_MIN && al.filter(present).every((s) => s in game.votes);
  if (game.stage === 'verdict') return game.t >= 3 && al.filter((s) => present(s) && s !== game.candidate).every((s) => s in game.verdicts);
  return false;
}
function step(dt) {
  game.t += dt;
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
syncRoster();
renderLobby();
view.setPlayers([]);
view.setPhase('night', { instant: true });
requestAnimationFrame(frame);
if (AUTOSTART && BOTS > 0) setTimeout(() => { if (!serverPlayers.length) startGame(); }, 1500);
window.__mafia = { game, view, settings, socket, startGame, backToLobby, advance, doAct, doVote, doVerdict, handleChat, buildState, FAST, get readyNow() { return readyNow; } };
