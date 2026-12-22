// 볼링 컨트롤러. 터치로는 위치만 바꾸고 회전 센서로만 굴립니다.
import { BowlingSwing } from '/bowling/swing.mjs';
import { haptics } from '/common/haptics.js';
import { createPhoneSettings } from '/common/phone-settings.js';
import { createTutorial } from '/common/tutorial.js';
import { requestMotionPermission, hasRotation, waitForRotation } from '/common/motion.js';
import { t, mountSwitcher } from '/common/i18n.js';

const $ = (id) => document.getElementById(id);
mountSwitcher($('langBox'), { reload: true, compact: true });
const params = new URLSearchParams(location.search);
const ROOM = (params.get('room') || '').toUpperCase();
const DEBUG = params.has('debug');
$('room').textContent = ROOM ? t('방 {code}', { code: ROOM }) : '';

const MISS_HINT_MS = 1200;
const AIM_SNAP = 0.12;
const DIR_SIGN = -1; // deviceorientation.alpha 는 왼쪽으로 돌릴수록 커집니다
const STILL_DPS = 25, STILL_MS = 450; // 이 정도로 가만히 있으면 지금 방향을 정면으로 삼음
const COOLDOWN_MS = 700;
const AIM_MS = 40;
const TURN_LOCK_MS = 200; // 차례 시작 직후 잠깐만 무시
const COLORS = { 1: '#ff5a5f', 2: '#3ab4ff', 3: '#ffc93c', 4: '#5ee07a', 5: '#c77dff', 6: '#ff8fd1' };
const PLAY_URL = (g) => (g === 'baseball' ? '/play/' : `/play/${g}/`);
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const wrap180 = (a) => ((((a + 180) % 360) + 360) % 360) - 180;

let token = null;
try { token = localStorage.getItem('pcg-token'); } catch (e) { /* 저장소 막힘 */ }
if (!token) {
  token = Math.random().toString(36).slice(2) + Date.now().toString(36);
  try { localStorage.setItem('pcg-token', token); } catch (e) { /* 저장소 막힘 */ }
}
const socket = io({ autoConnect: false, transports: ['websocket', 'polling'], tryAllTransports: true });
function send(event, data, volatile) {
  if (!socket.connected) return false;
  (volatile ? socket.volatile : socket).emit('c2d', { event, data });
  return true;
}
let me = null;
let state = { phase: 'lobby' };
let mode = 'start'; // start | connecting | msg | wait | play | idle | tut
let gotMotion = false;
let thrown = false; // 이번 차례에 이미 굴렸는지
let lastHintAt = 0;
let readyList = [], readyInfo = null, roster = [];
let myTurn = null; // 'turn' 이벤트 마지막 값
let aimX = 0;
let lastAimSent = 0;
let lastThrowAt = -1e9;

function show(id) {
  for (const v of document.querySelectorAll('.view')) v.classList.toggle('on', v.id === id);
  $('btnRecal').classList.toggle('hidden', !(id === 'vPlay' && gotMotion && isHard()));
}
function message(t, b, btn) {
  mode = 'msg';
  $('msgT').textContent = t; $('msgB').textContent = b || '';
  $('btnMsg').classList.toggle('hidden', !btn);
  if (btn) { $('btnMsg').textContent = btn.label; $('btnMsg').onclick = btn.onClick; }
  show('vMsg');
}
function banner(text) { $('banner').textContent = text || ''; $('banner').classList.toggle('hidden', !text); }
function flash(color) {
  const f = $('flash');
  f.style.background = `radial-gradient(circle, transparent 40%, ${color || 'var(--c)'})`;
  f.className = ''; void f.offsetWidth; f.className = 'go';
}

const level = () => (ps && ps.difficulty ? ps.difficulty() : 'easy');
const isHard = () => level() === 'hard';
// ---------- 공통 ----------
const ps = createPhoneSettings();
ps.attach(socket);
ps.mount($('setBox'));
ps.bindReady($('btnGo'));
haptics.listen(socket, { slot: () => me && me.slot });

// ---------- 서는 자리 ----------
function paintBall() {
  const pct = 50 + aimX * 42 * 0.92 / 1;
  for (const id of ['ball', 'ballWait']) { const b = $(id); if (b) b.style.left = `${pct}%`; }
}
function setAim(x, silent) {
  aimX = clamp(x, -1, 1);
  paintBall();
  const now = performance.now();
  if (!silent && now - lastAimSent > AIM_MS) { lastAimSent = now; send('aim', { x: Math.round(aimX * 1000) / 1000 }, true); }
}
function dragLane(el) {
  let down = false;
  const set = (e) => {
    const r = el.getBoundingClientRect();
    const v = ((e.clientX - r.left) / r.width - 0.5) / 0.46;
    setAim(Math.abs(v) < AIM_SNAP ? 0 : v);
  };
  el.addEventListener('pointerdown', (e) => { down = true; try { el.setPointerCapture(e.pointerId); } catch (x) { /* 무시 */ } set(e); });
  el.addEventListener('pointermove', (e) => { if (down) set(e); });
  const up = () => { down = false; send('aim', { x: Math.round(aimX * 1000) / 1000 }); };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
}
dragLane($('lane'));
dragLane($('laneWait'));

// ---------- 센서: 스윙 감지 ----------
let yawNow = 0, yawRef = null, gotOri = false;
function onOrientation(e) {
  if (e.alpha == null) return;
  yawNow = e.alpha;
  gotOri = true;
  if (yawRef === null) yawRef = yawNow;
}
const sw = new BowlingSwing();
let stillSince = 0, rateDbg = 0;
let approachSent = 0, approachAt = 0;
function reportApproach(progress) {
  const now = performance.now();
  if (progress === approachSent) return;
  if (progress && progress < 1 && now - approachAt < 40) return;
  if (send('approach', { progress: +progress.toFixed(3) }, progress > 0 && progress < 1)) {
    approachSent = progress;
    approachAt = now;
  }
}
function resetSwing() {
  sw.reset();
  reportApproach(0);
}
function showMotionCue() {
  if (thrown) showSwingCue('굴렸어요!', '', 'idle');
  else if (sw.st === 'fwd') showSwingCue('앞으로 쭉!', '빠르게 휘두를수록 공이 빨라져요', 'live');
  else if (sw.arm) showSwingCue('이제 앞으로!', '빠르게 휘두를수록 공이 빨라져요', 'live');
  else showSwingCue('팔을 뒤로 빼세요', '손목을 곧게 유지하면 직진해요. 마지막에 살짝 돌리면 훅이 걸려요.', 'back');
}
const swingActive = () => {
  if (!socket.connected) return false;
  if (mode === 'tut') return true;
  return mode === 'play' && !thrown && state.phase === 'playing' && state.stage === 'aim' &&
    myTurn && me && state.turn?.slot === me.slot;
};
function onMotion(e) {
  if (!hasRotation(e) || document.hidden) return;
  const rr = e.rotationRate;
  const now = performance.now();
  const stamp = e.timeStamp > 0 && Math.abs(now - e.timeStamp) < 1000 ? e.timeStamp : now;
  rateDbg = Math.hypot(rr.alpha || 0, rr.beta || 0, rr.gamma || 0);
  if (rateDbg < STILL_DPS) {
    if (!stillSince) stillSince = stamp;
    if (stamp - stillSince > STILL_MS && sw.st === 'idle' && gotOri) yawRef = yawNow;
  } else stillSince = 0;
  if (!swingActive() || now - lastThrowAt < COOLDOWN_MS) return;
  const wasArmed = sw.arm, phase = sw.st;
  const out = sw.update(rr, stamp, level());
  if (mode === 'play') {
    reportApproach(out?.release ? 1 : sw.progress);
    if (sw.st !== phase || sw.arm !== wasArmed) showMotionCue();
    if (sw.arm && !wasArmed) { $('readout').textContent = ''; haptics.tick(); }
    if (out?.missed && now - lastHintAt > MISS_HINT_MS) {
      lastHintAt = now;
      $('readout').textContent = t('뒤로 뺐다가 앞으로 휘두르세요.');
    }
  }
  if (out?.release) {
    const yaw = isHard() && gotOri && yawRef !== null ? DIR_SIGN * wrap180(yawNow - yawRef) : 0;
    deliver({ ...out.release, dir: Math.sign(yaw) * Math.max(0, Math.abs(yaw) - 2) });
  }
}
function r2(v) { return Math.round(v * 100) / 100; }
function deliver(d) {
  lastThrowAt = performance.now();
  const data = { speed: r2(d.speed), dir: r2(clamp(d.dir, -40, 40)), spin: r2(d.spin), quality: r2(d.quality), x: Math.round(aimX * 1000) / 1000 };
  haptics.hit(clamp(d.speed / 40, 0.3, 1));
  if (tut.signal('swing', { ...data })) return;
  if (mode === 'tut') return;
  $('readout').textContent = `${data.speed} km/h`;
  thrown = true;
  send('throw', data);
  showSwingCue('굴렸어요!', '', 'idle');
}

// ---------- 튜토리얼 (원할 때만, 한 단계) ----------
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const tut = createTutorial({
  key: 'bowling',
  socket,
  title: '처음이라 연습해 봐요',
  steps: [
    { id: 'swing', title: '휘둘러 굴리기', body: '뒤로 뺐다가 앞으로 휘두르세요.', svg: 'swing', waitFor: 'swing', hint: '뒤로 뺐다가 앞으로!', okText: '좋아요!' }
  ],
  onDone: () => { resetSwing(); if (mode === 'tut') mode = 'idle'; render(); }
});
tut.link($('tutLink'), { before: () => { if (state.phase === 'playing' || !me) return false; mode = 'tut'; return true; } });

// ---------- 화면 ----------
function showSwingCue(t, s, cls) {
  $('swingT').textContent = t; $('swingS').textContent = s || '';
  const b = $('swingCue');
  b.className = `swing-cue ${cls || 'idle'}`;
}
const PIN_UI = (() => { const a = []; for (let r = 0; r < 4; r++) for (let k = 0; k <= r; k++) a.push([42 + (k - r / 2) * 19, 9 + r * 17]); return a; })();
function drawPins(pins) {
  const box = $('pinmap');
  if (!box.childElementCount) PIN_UI.forEach(([x, y]) => { const i = document.createElement('i'); i.style.left = `${x}px`; i.style.top = `${y}px`; box.appendChild(i); });
  [...box.children].forEach((i, k) => i.classList.toggle('off', !(pins ? pins[k] : true)));
}
function showPlay() {
  mode = 'play';
  const tn = state.turn;
  const mine = Boolean(tn && me && tn.slot === me.slot && state.stage === 'aim');
  const sp = state.players && me ? state.players[me.slot] : null;
  drawPins(tn ? tn.pins : null);
  if (sp && sp.pending) {
    $('tTitle').textContent = '다음 판부터';
    $('tSub').textContent = '이번 판이 끝나면 같이 해요';
    showSwingCue('구경 중', '곧 내 차례가 와요', 'idle');
  } else if (tn && me && tn.slot === me.slot) {
    $('tTitle').textContent = mine ? '내 차례!' : '굴리는 중…';
    $('tSub').textContent = t('프레임 {f} / {n} · {b}번째 공', { f: tn.frame, n: state.frames, b: tn.ball });
    if (mine) showMotionCue();
    else showSwingCue('결과를 기다려요', '', 'idle');
  } else if (tn) {
    $('tTitle').textContent = t('{p} 차례', { p: `${tn.slot}P` });
    $('tSub').textContent = t('프레임 {f} / {n}', { f: tn.frame, n: state.frames });
    showSwingCue('기다려요', '내 차례가 오면 알려 줘요', 'idle');
  } else {
    $('tTitle').textContent = '곧 시작해요';
    $('tSub').textContent = '';
    showSwingCue('기다려요', '', 'idle');
  }
  $('laneLbl').textContent = '밀어서 자리 고르기';
  // 점수 요약
  const box = $('mini');
  box.textContent = '';
  for (const s of state.order || []) {
    const p = state.players[s];
    if (!p) continue;
    const d = el('div', me && s === me.slot ? 'me' : '', `<span style="color:${COLORS[s] || '#fff'}">${s}P${p.pending ? ` ${t('(대기)')}` : ''}</span><b>${p.total ?? 0}</b>`);
    box.appendChild(d);
  }
  show('vPlay');
}
function paintReadyRow() {
  const box = $('readyRow');
  const st = readyInfo;
  if (!st || !Array.isArray(st.players) || !st.players.length || state.phase === 'playing') { box.classList.add('hidden'); return; }
  const ready = new Set(st.ready || []);
  const away = new Set(st.away || []);
  const waitFor = st.players.filter((s) => !ready.has(s));
  const mine = me && ready.has(me.slot);
  const head = !waitFor.length ? t('모두 준비 완료!') : mine ? t('{names} 기다리는 중', { names: waitFor.map((s) => `${s}P`).join('·') }) : t('준비 {a}/{b}', { a: ready.size, b: st.players.length });
  box.innerHTML = `<span class="rr-h">${head}</span>` + st.players.map((s) =>
    `<span class="rr${ready.has(s) ? ' on' : ''}${away.has(s) ? ' away' : ''}${me && s === me.slot ? ' mine' : ''}" style="--pc:${COLORS[s] || '#fff'}">${s}P${ready.has(s) ? ' ✓' : ''}</span>`).join('');
  box.classList.remove('hidden');
}
let lastResult = null;
function showWait() {
  mode = 'wait';
  const phase = state.phase;
  const mineReady = me && readyList.includes(me.slot);
  const go = $('btnGo');
  go.style.display = ''; go.disabled = false; go.classList.remove('waiting', 'ready');
  const chips = [];
  if (roster.length) chips.push([t('참가 인원'), t('{n}명', { n: roster.length })]);
  chips.push([t('조작'), t('스윙')]);
  if (phase === 'over') {
    if (lastResult) { $('waitT').textContent = lastResult.rank === 1 ? t('1위!') : t('{n}위', { n: lastResult.rank }); $('waitB').textContent = t('{score}점 · 스트라이크 {x} · 스페어 {s}', { score: lastResult.score, x: lastResult.strikes, s: lastResult.spares }); }
    else { $('waitT').textContent = '경기 끝'; $('waitB').textContent = ''; }
    go.textContent = t('준비');
  } else {
    $('waitT').textContent = '대기실';
    $('waitB').textContent = '';
    go.textContent = t('준비');
  }
  if (mineReady) { go.innerHTML = t('준비 완료 ✓') + '<small>' + t('큰 화면에서 시작하면 바로 들어가요') + '</small>'; go.disabled = true; go.classList.add('waiting', 'ready'); }
  const box = $('waitChips'); box.textContent = '';
  for (const [k, v] of chips) { const c = el('span', 'chip'); c.append(k); const b = document.createElement('b'); b.textContent = v; c.append(b); box.append(c); }
  paintReadyRow();
  $('btnCalLobby').classList.toggle('hidden', !(gotMotion && isHard()));
  tut.setLinkVisible(true);
  paintBall();
  show('vWait');
}
function render() {
  if (!me) return;
  if (mode === 'start' || mode === 'connecting' || mode === 'msg' || mode === 'tut') return;
  if (state.phase === 'playing') { showPlay(); return; }
  showWait();
}
function keepAwake() { if (navigator.wakeLock) navigator.wakeLock.request('screen').catch(() => {}); }

// ---------- 소켓 ----------
function join() {
  mode = 'connecting';
  $('msgT').textContent = '들어가는 중…'; $('msgB').textContent = '큰 화면과 연결하고 있어요.'; $('btnMsg').classList.add('hidden');
  show('vMsg');
  if (socket.connected) socket.emit('join', { role: 'controller', room: ROOM, token });
  else socket.connect();
}
let noRoomTries = 0;
socket.on('connect', () => { banner(''); socket.emit('join', { role: 'controller', room: ROOM, token }); });
socket.on('disconnect', () => { resetSwing(); if (me) banner('서버 연결이 끊겼어요. 다시 잇는 중…'); });
socket.on('assigned', (p) => {
  if (!p || p.game !== 'bowling') { location.replace(`${PLAY_URL(p && p.game ? p.game : 'baseball')}?room=${encodeURIComponent((p && p.code) || ROOM)}`); return; }
  me = p; noRoomTries = 0;
  document.documentElement.style.setProperty('--c', p.color);
  tut.setColor(p.color);
  haptics.config({ color: p.color });
  $('me').textContent = p.name;
  if (mode === 'connecting' || mode === 'msg') mode = 'idle';
  send('calibrate', {});
  render();
});
socket.on('players', (pl) => { roster = pl && Array.isArray(pl.players) ? pl.players : []; if (mode === 'wait') render(); });
socket.on('ready_state', (st) => { readyInfo = st || null; readyList = st && Array.isArray(st.ready) ? st.ready : []; if (mode === 'wait') render(); });
socket.on('display_status', ({ connected } = {}) => { banner(connected ? '' : '큰 화면이 꺼져 있어요. 다시 열리면 이어서 해요.'); render(); });
socket.on('no_room', () => {
  if (noRoomTries++ < 15) { message('방에 다시 연결하는 중', '잠시만 기다려 주세요.'); setTimeout(() => socket.connected && socket.emit('join', { role: 'controller', room: ROOM, token }), 2000); return; }
  message('방을 찾을 수 없어요', '큰 화면의 QR을 다시 찍어 주세요.');
});
socket.on('room_full', (d) => message(t('{n}명이 꽉 찼어요', { n: (d && d.max) || 6 }), '빈자리가 생기면 다시 찍어 주세요.'));
socket.on('replaced', () => message('다른 탭에서 열었어요', '마지막으로 연 화면에서 조작해요.'));
socket.on('room_closed', () => message('방이 닫혔어요', '큰 화면의 새 QR을 찍어 주세요.'));
socket.on('game_state', (s) => {
  const prev = state;
  state = s && typeof s === 'object' ? s : { phase: 'lobby' };
  if (state.phase === 'playing' && prev.phase !== 'playing') {
    lastResult = null; readyList = []; readyInfo = null;
    if (tut.isRunning()) { tut.cancel(); mode = 'idle'; }
  }
  if (state.stage !== 'aim' || state.turn?.slot !== me?.slot || state.phase !== 'playing') {
    thrown = false;
    if (mode !== 'tut') resetSwing();
  }
  if (!(state.turn && me && state.turn.slot === me.slot && state.stage === 'aim')) myTurn = null;
  else if (!myTurn) myTurn = state.turn;
  render();
});
socket.on('turn', (t) => {
  myTurn = t;
  setAim(typeof t.x === 'number' ? t.x : aimX, true);
  resetSwing();
  thrown = false;
  if (gotOri) yawRef = yawNow; // 차례 시작 때 정면을 자동으로 잡음
  lastThrowAt = performance.now() - COOLDOWN_MS + TURN_LOCK_MS; // 막 시작한 차례의 잔동작은 잠깐만 무시
  $('readout').textContent = '';
  render();
});
socket.on('cue', (c) => {
  if (!c) return;
  if (c.kind === 'throw') $('readout').textContent = c.text;
  else if (c.kind === 'strike' || c.kind === 'turkey') { flash('rgba(255,210,60,.7)'); $('readout').textContent = c.text; }
  else if (c.kind === 'spare') { flash('rgba(94,224,122,.6)'); $('readout').textContent = c.text; }
  else if (c.kind === 'turn') flash();
  else if (c.kind === 'aim_warn') { $('readout').textContent = c.text || ''; haptics.tick(); }
  else $('readout').textContent = c.text || '';
});
socket.on('result', (r) => { lastResult = r || null; render(); });

// 회전 센서를 실제로 받을 때만 참가합니다. 권한이 없으면 준비 자리를 차지하지 않습니다.
function sensorHelp(reason) {
  message(t('동작 센서를 확인해 주세요'), t(reason), { label: t('센서 다시 확인'), onClick: connectMotion });
}
async function connectMotion() {
  if (mode !== 'start' && mode !== 'msg') return;
  mode = 'connecting';
  keepAwake(); haptics.unlock();
  if (!ROOM) { message('방 코드가 없어요', '큰 화면의 QR을 찍어 주세요.'); return; }
  if (!window.isSecureContext) return sensorHelp('이 주소는 http라서 폰 동작 센서가 꺼져 있어요. https 주소에서 열어 주세요.');
  const permission = await requestMotionPermission();
  if (permission === 'denied') return sensorHelp('브라우저에서 이 사이트의 동작 및 방향 접근을 허용한 뒤 다시 확인해 주세요.');
  if (permission !== 'granted' || !window.DeviceMotionEvent) return sensorHelp('회전 센서를 지원하는 폰에서 QR을 다시 찍어 주세요.');
  $('msgT').textContent = t('동작 센서 확인 중…');
  $('msgB').textContent = t('폰을 살짝 기울여 주세요.');
  $('btnMsg').classList.add('hidden');
  show('vMsg');
  if (!await waitForRotation()) return sensorHelp('회전값이 없어요. 동작 센서 권한을 확인하고 폰을 살짝 기울여 주세요.');
  gotMotion = true;
  window.addEventListener('deviceorientation', onOrientation);
  window.addEventListener('devicemotion', onMotion);
  join();
}
$('btnStart').addEventListener('click', connectMotion);
$('btnGo').addEventListener('click', () => {
  keepAwake();
  if (mode !== 'wait' || !me || !gotMotion || state.phase === 'playing' || readyList.includes(me.slot)) return;
  if (gotOri) yawRef = yawNow; // 준비를 누를 때 정면을 자동으로 잡음
  if (send('start_game', {})) {
    haptics.tick();
    if (me && !readyList.includes(me.slot)) readyList = [...readyList, me.slot];
    render();
  }
});
function recal() { if (gotOri) { yawRef = yawNow; haptics.buzz([30, 40, 30], { noFlash: true }); $('readout').textContent = '다시 맞췄어요'; } }
$('btnCalLobby').addEventListener('click', recal);
$('btnRecal').addEventListener('click', recal);
document.addEventListener('visibilitychange', () => {
  resetSwing();
  if (!document.hidden) { if (mode !== 'start') keepAwake(); render(); }
});
paintBall();
drawPins(null);
if (DEBUG) {
  document.body.classList.add('dbg');
  setInterval(() => { $('debug').textContent = `rate ${rateDbg.toFixed(0)} sw ${sw.st} yaw ${(yawNow - (yawRef ?? 0)).toFixed(0)} mode ${mode} lv ${level()}`; }, 300);
}
window.__bowlingPhone = {
  get state() { return state; }, get mode() { return mode; }, get motion() { return gotMotion; }, get aimX() { return aimX; },
  setAim, tut, ps, haptics,
  get sw() { return sw; }
};
