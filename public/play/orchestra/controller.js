// 오케스트라 폰: 악기를 하나 골라 내 폰 스피커로 연주합니다.
// 악기를 고르면 폰에서 바로 연주합니다. 대기 중에는 준비 여부와 무관하게
// 내 폰에서만 소리가 나며 큰 화면에서 합주를 시작해야 연주를 전송합니다.
import { haptics } from '/common/haptics.js';
import { createPhoneSettings } from '/common/phone-settings.js';
import { createTutorial } from '/common/tutorial.js';
import { createSynth } from '/common/music/synth.js';
import { getSong, songTitle } from '/common/music/songs.js';
import { mountSwitcher } from '/common/i18n.js';
import { INSTRUMENTS, INST_ORDER, MAX_PLAYERS, ICONS, instrumentFamily, buildPart, GRADE_WORD, JUDGE_LABEL, isSustain, T } from '/orchestra/parts.js';
import { createScore } from '/orchestra/score.js';
import { sampleKit, PHONE_NAMES, orchVoice } from '/orchestra/sounds.js';
import { createInstrument } from './instruments.js';
import { sensors } from './sensors.js';
import { openMic, MIC_SIM } from './audio-in.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const ROOM = (params.get('room') || '').toUpperCase();
const DEBUG = params.has('debug');
const SENSOR_WAIT_MS = 1500;
const PLAY_URL = (g) => (g === 'baseball' ? '/play/' : `/play/${g}/`);
$('room').textContent = ROOM ? T('방 {code}', { code: ROOM }) : '';
mountSwitcher($('langBox'), { reload: true, compact: true }); // 언어 고르기: 시작 화면에서만 보임
if (!window.isSecureContext) $('httpNote').classList.remove('hidden');
$('heroIcons').innerHTML = INST_ORDER.map((k, i) => {
  const outer = i < 14;
  const a = (outer ? i / 14 : (i - 14) / 8) * Math.PI * 2 - Math.PI / 2;
  const radius = outer ? 90 : 51;
  return `<i style="left:${89 + Math.cos(a) * radius}px;top:${89 + Math.sin(a) * radius}px;animation-delay:${(i * 0.2).toFixed(1)}s">${ICONS[k]}</i>`;
}).join('');

let token = null;
try { token = localStorage.getItem('pcg-token'); } catch (e) {}
if (!token) {
  token = Math.random().toString(36).slice(2) + Date.now().toString(36);
  try { localStorage.setItem('pcg-token', token); } catch (e) {}
}
const socket = io({ autoConnect: false, transports: ['websocket', 'polling'], tryAllTransports: true });
function send(event, data, volatile) {
  if (!socket.connected) return false;
  (volatile ? socket.volatile : socket).emit('c2d', { event, data });
  return true;
}

// ───────── 상태 ─────────
let me = null;
let state = { phase: 'lobby' };
let started = false;
let mode = 'start'; // start | connecting | msg | app
let myInst = null;
try { myInst = localStorage.getItem('pcg-orch-inst'); } catch (e) {}
if (!INSTRUMENTS[myInst]) myInst = null;
let instChosen = false; // 이번 방문에서 골랐는지(처음엔 고르는 화면을 한 번 보여 줌)
let picking = false;
let myReady = false;
let noSensor = false;
let noRoomTries = 0;
let showResult = false;
let result = null;
let clip = null;
let lastPhase = null;

// ───────── 소리 ─────────
let synth = null;
const voices = new Map();
let baseVol = 0.9;
// 합주 중에는 큰 화면에서도 같은 음이 나므로 폰은 작게
const FREE_VOL = 0.9, PLAY_VOL = 0.3;
let dyn = 1;
function ensureSynth() {
  if (!synth) {
    if (navigator.audioSession) { try { navigator.audioSession.type = 'playback'; } catch (e) {} }
    synth = createSynth({ volume: baseVol, reverb: 0.7, acoustic: true });
  }
  return synth;
}
function voice(name) {
  ensureSynth();
  // 드럼·지휘 박 소리·캐스터네츠는 실제 녹음 1~3개(고른 악기에 맞게)를 먼저 틀고, 못 받았으면 합성음. 지휘자는 드럼 소리통을 박 딸깍에만 씁니다.
  const sampled = name === 'drums' || name === 'castanets';
  const key = sampled ? `${name}:${myInst}` : name;
  if (!voices.has(key)) {
    // 합주 전용 음색도 큰 화면과 같은 방식으로 만듭니다.
    const v = orchVoice(synth, name, { gain: name === 'drums' ? 1.25 : name === 'castanets' ? 1.2 : name === 'harp' ? 1.15 : 1 });
    const names = sampled ? PHONE_NAMES[myInst === 'castanets' ? 'castanets' : myInst === 'conductor' ? 'conductor' : 'drum'] : null;
    voices.set(key, names ? sampleKit(v, names) : v);
  }
  return voices.get(key);
}
// 마이크: 관악기는 숨소리를 그대로(잡음 억제 끔), 성악은 목소리용(잡음 억제·자동 크기). 고를 때 탭 안에서 미리 엽니다.
let micP = null, micKind = null;
function ensureMic(isVoice) {
  const kind = isVoice ? 'voice' : 'wind';
  if (micP && micKind === kind) return micP;
  if (micP) micP.then((m) => m && m.close()).catch(() => {});
  micKind = kind;
  ensureSynth();
  micP = openMic(synth.ctx, { voice: isVoice }).catch((e) => { debug('마이크 실패 ' + (e && e.name)); return null; });
  return micP;
}

// ───────── 박자(큰 화면 tempo 로 맞춤) ─────────
const clk = { song: false, live: false, b: 0, t: 0, bpm: 100, st: null, pct: null };
function clock() {
  if (!clk.song) return { song: false, beat: 0, bpm: 100, live: false };
  return { song: true, beat: clk.b + ((performance.now() - clk.t) / 1000) * (clk.bpm / 60), bpm: clk.bpm, live: clk.live };
}
function syncTempo(d) {
  if (state.phase !== 'playing' || !d || typeof d.b !== 'number') return;
  const t = performance.now();
  const lat = (Number(d.lat) || 30) + rtt() / 2;
  const est = d.b + (lat / 1000) * (d.bpm / 60);
  const pred = clk.song ? clk.b + ((t - clk.t) / 1000) * (clk.bpm / 60) : est;
  const err = est - pred;
  clk.b = Math.abs(err) > 0.5 || !clk.song ? est : pred + err * 0.3;
  clk.t = t;
  clk.bpm = d.bpm;
  clk.song = true;
  clk.live = d.st === 'live';
  clk.st = d.st;
  clk.pct = d.pct ?? null;
  if (d.dyn) {
    dyn = d.dyn;
    if (synth) synth.setVolume(baseVol * (0.75 + 0.25 * Math.min(1.2, dyn)), 0.2);
  }
  if (inst && inst.setTempo) inst.setTempo(d.pct ?? null);
}

// ───────── 왕복 시간 ─────────
const rtts = [];
function measureRtt() {
  if (!socket.connected) return;
  const t0 = performance.now();
  socket.timeout(2000).emit('ping_rtt', t0, (err) => {
    if (err) return;
    rtts.push(performance.now() - t0);
    if (rtts.length > 7) rtts.shift();
  });
}
function rtt() {
  if (!rtts.length) return 80;
  const s = [...rtts].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}
setInterval(measureRtt, 1500);

// ───────── 설정(각자 난이도) ─────────
const ps = createPhoneSettings({ socket });
ps.attach(socket);
ps.mount($('setBox'), { compact: true });
ps.onChange(() => { partKey = ''; render(); });
haptics.listen(socket, { slot: () => me && me.slot });

function myInfo() {
  if (!me || !state.players) return null;
  return state.players[me.slot] || state.players[String(me.slot)] || null;
}
function myDiff() {
  const info = myInfo();
  if (state.phase === 'playing' && info && info.diff) return info.diff;
  return ps.get('difficulty') || 'easy';
}

// ───────── 악보 ─────────
let part = null, partKey = '';
function currentPart() {
  const song = state.song ? getSong(state.song.id) : null;
  if (!song || !myInst || (state.phase !== 'playing')) { part = null; partKey = ''; return null; }
  const key = `${song.id}|${myInst}|${myDiff()}`;
  if (key !== partKey) {
    partKey = key;
    part = buildPart(song, myInst, myDiff());
    score.setPart(part, song, myInst, me ? me.color : '#ff5a5f', myDiff());
  }
  return part;
}
const score = createScore($('scoreCv'), { compact: true, ahead: 3 });

// ───────── 악기 ─────────
let inst = null, instKey = null, tut = null;
const env = {
  get inst() { return instKey; },
  color: () => (me ? me.color : '#ff5a5f'),
  get synth() { return ensureSynth(); },
  voice,
  song: () => (state.song && state.phase === 'playing' ? getSong(state.song.id) : null),
  part: () => currentPart(),
  diff: () => myDiff(),
  clock,
  // 연습 소리와 몸짓은 준비한 뒤에도 다른 참가자에게 공유하지 않습니다.
  active: () => mode === 'app' && $('vStage').classList.contains('on'),
  send: (...args) => state.phase === 'playing' && send(...args),
  signal: (name, data) => (tut && tut.isRunning() ? tut.signal(name, data) : false),
  noSensor: () => noSensor,
  rtt,
  dyn: () => Math.min(1.25, dyn),
  openMic: (isVoice) => ensureMic(isVoice),
  debug,
  action: (k) => { lastAction = performance.now(); if (k === 'hit' || k === 'key') pulseStage(); },
};
let lastAction = 0;
function pulseStage() {
  const s = $('vStage');
  s.classList.remove('pulse');
  void s.offsetWidth;
  s.classList.add('pulse');
}
function ensureInstrument() {
  if (!myInst) return null;
  if (inst && instKey === myInst) return inst;
  if (inst) { try { inst.destroy(); } catch (e) {} inst.el.remove(); }
  if (tut && tut.isRunning()) tut.cancel();
  instKey = myInst;
  ensureSynth();
  inst = createInstrument(myInst, env);
  document.body.dataset.kind = INSTRUMENTS[myInst].kind;
  document.body.dataset.inst = myInst; // 하프는 가로 화면에 맞춰 위 악보 칸을 줄임(style.css)
  // 탭 없이 센서 악기가 정해진 경우(큰 화면이 정해 줌): 권한 창은 못 띄우지만 센서가 열려 있으면 바로 씁니다
  if (INSTRUMENTS[myInst].motion && !motionAsked) { motionAsked = true; sensors.start(); probeMotion(); }
  $('instArea').textContent = '';
  $('instArea').appendChild(inst.el);
  const label = INSTRUMENTS[myInst].label;
  tut = createTutorial({
    key: `orchestra-${myInst}`,
    socket,
    title: `처음이라 연습해 봐요 · ${label}`,
    steps: inst.tutorial(),
    onStep: (i) => { if (inst && inst.onTutStep) inst.onTutStep(i); },
    onDone: () => { sendInstrument(); render(); },
  });
  return inst;
}
function sendInstrument() {
  if (!myInst || !me) return;
  send('instrument', { inst: myInst, fresh: false });
}

// ───────── 화면 ─────────
function show(id) {
  if (id !== 'vStage' && $('vStage').classList.contains('on')) inst?.release?.();
  for (const v of document.querySelectorAll('.view')) v.classList.toggle('on', v.id === id);
  const docked = id === 'vOver' || (id === 'vStage' && state.phase !== 'playing');
  $('dock').classList.toggle('hidden', !docked);
}
function message(t, b, btn) {
  mode = 'msg';
  $('msgT').textContent = t;
  $('msgB').textContent = b || '';
  $('btnMsg').classList.toggle('hidden', !btn);
  if (btn) { $('btnMsg').textContent = btn.label; $('btnMsg').onclick = btn.onClick; }
  show('vMsg');
}
function banner(text) { $('banner').textContent = text || ''; $('banner').classList.toggle('hidden', !text); }

// 정기 상태 동기화가 오더라도 고르는 손가락 밑의 버튼·스크롤은 그대로 둡니다.
const cards = new Map();
const sectionButtons = [...$('families').querySelectorAll('button')];
$('families').addEventListener('click', e => {
  const button = e.target.closest('[data-family]');
  if (!button || button.getAttribute('aria-pressed') === 'true') return;
  for (const item of sectionButtons) item.setAttribute('aria-pressed', String(item === button));
  for (const [key, card] of cards)
    card.hidden = button.dataset.family !== 'all' && instrumentFamily(key) !== button.dataset.family;
  $('instGrid').scrollTop = 0;
  haptics.tick();
});
function renderPick() {
  if (!cards.size) {
    for (const key of INST_ORDER) {
      const I = INSTRUMENTS[key], card = document.createElement('button');
      card.className = 'card';
      card.dataset.k = key;
      card.type = 'button';
      card.innerHTML = '<i>' + ICONS[key] + '</i><em>' + I.role +
        '</em><span class="who"></span><b>' + I.label + '</b><span>' + I.how + '</span>';
      cards.set(key, card);
      $('instGrid').appendChild(card);
    }
  }
  const holders = new Map();
  for (const [slot, p] of Object.entries(state.players || {})) {
    if (p?.inst && p.connected !== false && Number(slot) !== me?.slot)
      holders.set(p.inst, [...(holders.get(p.inst) || []), p.name || `${slot}P`]);
  }
  // 10명까지는 이름으로, 그보다 많으면 인원수로 보여 줍니다.
  const small = Object.keys(state.players || {}).length <= 10;
  const mine = instChosen && myInst;
  for (const [key, card] of cards) {
    card.classList.toggle('mine', key === mine);
    const who = card.querySelector('.who');
    const names = holders.get(key) || [];
    const n = names.length;
    const text = !n ? '' : !small ? String(n) : n > 1 ? `${names[0]} +${n - 1}` : names[0];
    if (who.dataset.n === text + '|' + n) continue;
    who.dataset.n = text + '|' + n;
    who.textContent = text;
    who.classList.toggle('named', Boolean(n) && small);
    if (n) who.setAttribute('aria-label', T('{n}명 선택', { n }));
    else who.removeAttribute('aria-label');
  }
  $('btnPickBack').classList.toggle('hidden', !mine);
}
$('instGrid').addEventListener('click', (e) => {
  const b = e.target.closest('[data-k]');
  if (!b || (state.phase === 'playing' && myInfo()?.inst)) return;
  showResult = false;
  const k = b.dataset.k;
  if (micP && !INSTRUMENTS[k].mic) { micP.then(m => m?.close()); micP = null; micKind = null; }
  haptics.tick();
  ensureSynth().resume();
  // 마이크가 필요한 악기는 이 탭 안에서 바로 권한을 묻습니다(iPhone).
  if (INSTRUMENTS[k].mic) ensureMic(k === 'voice');
  if (INSTRUMENTS[k].motion) askMotion();
  myInst = k;
  instChosen = true;
  picking = false;
  try { localStorage.setItem('pcg-orch-inst', k); } catch (e) {}
  ensureInstrument();
  sendInstrument();
  preferLandscape();
  // 소리 맛보기
  previewSound(k);
  render();
});
$('btnPickBack').addEventListener('click', () => { picking = false; render(); });
function previewSound(k) {
  const I = INSTRUMENTS[k];
  try {
    if (k === 'drum') { voice('drums').play(38, { vel: 0.8 }); voice('drums').play(36, { vel: 0.7, when: synth.now() + 0.18 }); }
    else if (k === 'castanets') { for (let i = 0; i < 3; i++) voice('castanets').play(85, { when: synth.now() + i * 0.12, vel: 0.8 }); }
    else if (k === 'conductor') voice('drums').play(76, { vel: 0.6 });
    else if (k === 'harp') { const v = voice('harp'); [60, 64, 67, 72, 76].forEach((m, i) => v.play(m, { when: synth.now() + i * 0.07, vel: 0.7 })); }
    else { const v = voice(I.synth); [67, 71, 74].forEach((m, i) => v.play(m + ({ viola: -12, trombone: -24, timpani: -24, piccolo: 24, marimba: -12, celesta: 12, horn: -12, cello: -12, bass: -24, glock: 12, flute: 12 }[k] || 0), { when: synth.now() + i * 0.16, dur: 0.3, vel: 0.6 })); }
  } catch (e) {}
}
$('instChip').addEventListener('click', () => { if (state.phase !== 'playing') { picking = true; render(); } });
$('btnChange').addEventListener('click', () => { if (state.phase !== 'playing') { picking = true; render(); } });
$('btnResults').addEventListener('click', () => {
  showResult = !showResult;
  render();
});
$('btnTutorial').addEventListener('click', () => { if (tut && !tut.isRunning() && state.phase !== 'playing') tut.run(); });

function setReadyButton() {
  const b = $('btnReady');
  b.textContent = T(myReady ? '준비 취소' : '준비');
  b.classList.toggle('done', myReady);
  b.setAttribute('aria-pressed', String(myReady));
  $('dockStatus').textContent = T(myReady ? '준비 완료 · 자유 연습 중' : '내 폰에서만 자유 연습');
  $('btnResults').classList.toggle('hidden', state.phase !== 'over');
  $('btnResults').textContent = T(showResult ? '자유 연습' : '결과 보기');
  $('btnTutorial').classList.toggle('hidden', showResult);
}
// 지원하는 폰에서는 악기를 고르면 가로 화면으로 전환합니다.
// 잠금이 막힌 브라우저도 세로로 계속 연주할 수 있습니다.
async function preferLandscape() {
  if (!navigator.maxTouchPoints || !screen.orientation?.lock) return;
  try {
    if (!document.fullscreenElement && document.fullscreenEnabled)
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    await screen.orientation.lock('landscape');
  } catch { /* 세로 화면의 회전 안내를 유지합니다. */ }
}
$('btnReady').addEventListener('click', () => {
  ensureSynth().resume();
  keepAwake();
  if (state.phase !== 'playing' && send(myReady ? 'unready' : 'start_game', {})) {
    myReady = !myReady;
    render();
  }
});

function render() {
  if (!me || !started) return;
  if (mode !== 'app') return;
  const ph = state.phase;
  if (ph !== lastPhase) {
    if (ph === 'playing' || lastPhase === 'playing') myReady = false;
    lastPhase = ph;
    showResult = false;
  }
  $('instChip').classList.toggle('hidden', !myInst || !instChosen);
  if (myInst && $('instChip').dataset.inst !== myInst) {
    $('instChip').dataset.inst = myInst;
    $('instChipIcon').innerHTML = ICONS[myInst];
    $('instChipName').textContent = INSTRUMENTS[myInst].label;
  }
  const info = myInfo();
  // 악기를 아직 안 고른 중도 참가자에게는 '바꿀 수 없어요' 설정 칸을 숨깁니다.
  $('setBox').classList.toggle('hidden', ph === 'playing' && !info?.inst);
  if (ph === 'playing') {
    if (!info || !info.inst) { renderPick(); show('vPick'); return; }
    if (info.waitingNext) { message('이번 곡이 거의 끝났어요', '악기를 저장했어요. 다음 곡에서 함께 연주해요.'); mode = 'app'; return; }
    if (myInst !== info.inst) { myInst = info.inst; }
    ensureInstrument();
    showStage(true);
    return;
  }
  if (picking || !myInst || !instChosen) {
    renderPick();
    show('vPick');
    return;
  }
  ensureInstrument();
  if (ph === 'over' && showResult) {
    renderOver();
    show('vOver');
  } else {
    showStage(false);
    $('freeTag').querySelector('span').textContent = T(INSTRUMENTS[myInst].how);
  }
  setReadyButton();
}

function showStage(play) {
  show('vStage');
  const s = $('vStage');
  s.classList.toggle('playing', play);
  $('freeTag').classList.toggle('hidden', play);
  $('scoreCv').classList.toggle('hidden', !play);
  if (!play || !combo) $('combo').textContent = '';
  if (play) currentPart();
}

function renderOver() {
  const r = result;
  const song = state.song ? getSong(state.song.id) : null;
  $('ovSong').textContent = song ? `${songTitle(song)} · ${INSTRUMENTS[myInst] ? T(INSTRUMENTS[myInst].label) : ''}` : '';
  if (r) {
    $('ovGrade').textContent = r.grade || '–';
    $('ovWord').textContent = [r.late ? T('중간 참가 · 남은 악보 기준') : '', GRADE_WORD[r.grade] ? T(GRADE_WORD[r.grade]) : ''].filter(Boolean).join(' · ');
    $('ovStats').innerHTML = `<span>정확도<b>${Math.round((r.acc || 0) * 100)}%</b></span><span>PERFECT<b>${r.perfect || 0}</b></span><span>GOOD<b>${r.good || 0}</b></span><span>MISS<b>${r.miss || 0}</b></span><span>최대 콤보<b>${r.maxCombo || 0}</b></span>`;
    $('ovEns').textContent = r.ens ? T(r.ens.partial ? '중간 참가 구간 평가 {grade} · {word}' : '합주 평가 {grade} · {word}', { grade: r.ens.grade, word: GRADE_WORD[r.ens.grade] || '' }) : '';
  } else {
    $('ovGrade').textContent = '–';
    $('ovWord').textContent = '큰 화면에서 결과를 확인해요';
    $('ovStats').innerHTML = '';
    $('ovEns').textContent = '';
  }
  const live = clip && clip.expiresAt > Date.now();
  $('ovDl').classList.toggle('hidden', !live);
  $('ovDlWait').classList.toggle('hidden', live || !(state.rec && state.rec.uploading));
  if (live) {
    $('ovDl').href = clip.url;
    $('ovDl').setAttribute('download', clip.name || 'orchestra.webm');
    const left = Math.max(0, Math.round((clip.expiresAt - Date.now()) / 60000));
    $('ovDlSub').textContent = `${clip.size ? (clip.size / 1048576).toFixed(1) + 'MB · ' : ''}${T('{left}분 뒤 사라져요 · 오래 보관하지 않아요', { left })}`;
  }
}
setInterval(() => { if (state.phase === 'over' && mode === 'app') renderOver(); }, 20000);

// ───────── 판정·연주 표시 ─────────
let combo = 0;
function showJudge(j) {
  const e = $('judge');
  e.className = 'judge';
  void e.offsetWidth;
  e.textContent = JUDGE_LABEL[j] || '';
  e.classList.add('show', j);
}

// ───────── 매 프레임 ─────────
function frame() {
  requestAnimationFrame(frame);
  if (!inst || mode !== 'app' || document.hidden || !env.active()) return;
  const now = performance.now();
  try { inst.frame(now); } catch (e) { console.error(e); }
  if (state.phase === 'playing' && $('vStage').classList.contains('on')) {
    const c = clock();
    score.resize();
    score.draw(c.song ? c.beat : -4, { bpm: c.song ? c.bpm : 100, level: now - lastAction < 200 ? 1 - (now - lastAction) / 200 : 0 });
    const song = env.song();
    if (song && c.song) $('songbar').firstElementChild.style.width = `${Math.max(0, Math.min(100, (c.beat / song.beats) * 100)).toFixed(1)}%`;
  }
}
requestAnimationFrame(frame);

// ───────── 소켓 ─────────
function join() {
  mode = 'connecting';
  message('들어가는 중…', '큰 화면과 연결하고 있어요.');
  mode = 'connecting';
  if (socket.connected) socket.emit('join', { role: 'controller', room: ROOM, token });
  else socket.connect();
}
socket.on('connect', () => { measureRtt(); banner(''); socket.emit('join', { role: 'controller', room: ROOM, token }); });
socket.on('disconnect', () => { if (me) banner('서버 연결이 끊겼어요. 다시 잇는 중…'); });
socket.on('assigned', (p) => {
  if (!p || p.game !== 'orchestra') {
    const code = encodeURIComponent((p && p.code) || ROOM);
    location.replace(`${PLAY_URL(p && p.game ? p.game : 'baseball')}?room=${code}`);
    return;
  }
  me = p;
  noRoomTries = 0;
  document.documentElement.style.setProperty('--c', p.color);
  haptics.config({ color: p.color });
  $('me').textContent = p.name;
  if (mode === 'connecting' || mode === 'msg') mode = 'app';
  if (myInst && instChosen) sendInstrument();
  if (part) score.setPart(part, state.song ? getSong(state.song.id) : null, myInst, p.color, myDiff());
  render();
});
socket.on('ready_state', (st) => {
  myReady = Boolean(me && st && st.ready && st.ready.includes(me.slot));
  if (state.phase !== 'playing') render();
});
socket.on('display_status', ({ connected } = {}) => {
  banner(connected ? '' : '큰 화면이 꺼져 있어요. 다시 열리면 이어서 해요.');
  if (connected && myInst && instChosen) setTimeout(sendInstrument, 300);
});
socket.on('no_room', () => {
  if (noRoomTries++ < 15) {
    message('방에 다시 연결하는 중', '잠시만 기다려 주세요.');
    setTimeout(() => socket.connected && socket.emit('join', { role: 'controller', room: ROOM, token }), 2000);
    return;
  }
  message('방을 찾을 수 없어요', '큰 화면의 QR을 다시 찍어 주세요.');
});
socket.on('room_full', (d) => message(T('{n}명이 꽉 찼어요', { n: (d && d.max) || MAX_PLAYERS }), '빈자리가 생기면 다시 찍어 주세요.'));
socket.on('replaced', () => message('다른 탭에서 열었어요', '마지막으로 연 화면에서 조작해요.'));
socket.on('room_closed', () => message('방이 닫혔어요', '큰 화면의 새 QR을 찍어 주세요.'));

socket.on('game_state', (s) => {
  const prev = state;
  state = s && typeof s === 'object' ? s : { phase: 'lobby' };
  if (state.phase !== 'playing') { clk.song = false; clk.live = false; }
  if (state.phase !== prev.phase) {
    inst?.release?.();
    dyn = 1;
    baseVol = state.phase === 'playing' ? PLAY_VOL : FREE_VOL;
    if (synth) synth.setVolume(baseVol, 0.2);
  }
  if (state.phase === 'playing' && prev.phase !== 'playing') {
    combo = 0;
    result = clip = null;
    partKey = '';
    score.clearMarks();
    picking = false;
    if (tut && tut.isRunning()) tut.cancel();
  }
  // 큰 화면이 정한 내 악기(봇 시험 등)와 다르면 맞춤
  const info = myInfo();
  if (info && info.inst && info.inst !== myInst && state.phase === 'playing') myInst = info.inst;
  if (state.clip && state.clip.url) clip = state.clip;
  if (mode === 'app') render();
  if (state.phase === 'playing' && state.stage === 'intro' && prev.stage !== 'intro') showCount('지휘자가 인사해요', true);
});
socket.on('tempo', (d) => syncTempo(d));
socket.on('cue', (d) => {
  if (!d) return;
  if (d.count != null) {
    showCount(String(d.count));
    const p = myInfo();
    if (p && !p.waitingNext) haptics.tick({ silent: true });
  } else if (d.go) { showCount('시작!', true); setTimeout(() => $('count').classList.add('hidden'), 650); }
  else if (d.text) showCount(d.text, true);
  else if (d.hide) $('count').classList.add('hidden');
});
function showCount(text, small) {
  const c = $('count');
  c.textContent = text;
  c.classList.toggle('small', Boolean(small));
  c.classList.remove('hidden', 'pop');
  void c.offsetWidth;
  c.classList.add('pop');
  clearTimeout(showCount.t);
  showCount.t = setTimeout(() => c.classList.add('hidden'), small ? 2600 : 900);
}
socket.on('judge', (d) => {
  if (!d) return;
  score.mark(d.i, d.j);
  showJudge(d.j);
  combo = d.combo || 0;
  $('combo').textContent = combo >= 3 ? `${combo} COMBO` : '';
  // 타악기·건반·하프·지휘봉은 입력 순간에 이미 울렸습니다.
  if (d.j !== 'miss' && isSustain(myInst)) haptics.play(d.j === 'perfect' ? 'perfect' : 'good', 1, { silent: true, remote: true, noFlash: true });
});
socket.on('result', (r) => {
  if (!result && r?.grade) {
    if (r.grade === 'S') haptics.success();
    else haptics.play('great', 1, { noFlash: true, silent: true });
  }
  result = r || null;
  if (mode === 'app') render();
});
socket.on('clip', (c) => { clip = c && c.url ? c : null; if (mode === 'app' && state.phase === 'over') renderOver(); if (clip) haptics.play('success', 0.6); });

// ───────── 동작 센서(드럼·지휘봉만) ─────────
// 권한은 탭 안에서 묻고, 1.5초 안에 값이 안 오면 센서가 없는 것으로 보고 화면 조작 안내로 넘어갑니다. 화면 조작은 늘 됩니다.
let motionAsked = false;
function probeMotion(ok = true) {
  setTimeout(() => {
    noSensor = !ok || (!sensors.gotMotion && !sensors.gotOrient);
    if (noSensor) debug('동작 센서 값이 없어 화면 조작으로 해요');
  }, SENSOR_WAIT_MS);
}
function askMotion() {
  if (motionAsked) return null;
  motionAsked = true;
  const p = sensors.permission();
  p.then((ok) => probeMotion(ok));
  return p;
}

// ───────── 시작 ─────────
function keepAwake() { if (navigator.wakeLock) navigator.wakeLock.request('screen').catch(() => {}); }
$('btnStart').addEventListener('click', async () => {
  if (started) return;
  started = true;
  $('btnStart').disabled = true;
  haptics.unlock();
  keepAwake();
  ensureSynth().resume();
  if (!ROOM) { message('방 코드가 없어요', '큰 화면의 QR을 찍어 주세요.'); return; }
  join();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { inst?.release?.(); if (synth) synth.allOff(); return; }
  if (started) keepAwake();
  if (synth && synth.ctx.state !== 'running') synth.ctx.resume().catch(() => {});
  render();
});
document.addEventListener('pointerdown', () => { if (synth && synth.ctx.state !== 'running') synth.resume().catch(() => {}); }, { capture: true, passive: true });
document.addEventListener('touchend', () => { if (synth && synth.ctx.state !== 'running') synth.ctx.resume(); }, { passive: true });

// ───────── 디버그·시험 ─────────
function debug(t) { if (DEBUG) $('debug').textContent = t; }
if (DEBUG) {
  setInterval(() => {
    const c = clock();
    debug(`phase ${state.phase}/${state.stage || ''} inst ${myInst} diff ${myDiff()} beat ${c.song ? c.beat.toFixed(2) : '-'} bpm ${Math.round(c.bpm)} rtt ${Math.round(rtt())} sensor ${noSensor ? 'N' : 'Y'} mic ${MIC_SIM ? 'sim' : micKind || '-'} ready ${myReady ? 'Y' : 'N'}`);
  }, 400);
}
window.__orchPhone = {
  get synth() { return synth; }, get state() { return state; }, get me() { return me; }, get inst() { return inst; }, get myInst() { return myInst; }, get part() { return part; },
  get clock() { return clock(); }, get tut() { return tut; }, get clip() { return clip; },
  choose(k) { const b = document.querySelector(`[data-k="${k}"]`); if (b) b.click(); else { myInst = k; instChosen = true; picking = false; ensureInstrument(); sendInstrument(); render(); } },
  ready: () => $('btnReady').click(),
  sensors,
  setNoSensor(v) { noSensor = v; },
};
