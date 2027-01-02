// 가상 흡연실(폰). 담뱃갑에서 한 개비를 밀어 올리고, 라이터를 열어 불을 붙이고, 입에 대고 "후" 불어요.
// 담배 상태는 폰이 주인이고 큰 화면에는 바뀐 것만 알립니다. 마이크 소리는 여기서만 분석하고 보내거나 저장하지 않습니다.
// 시험: ?demo=1 (방·센서·마이크 없이 단계를 차례로 보여 줌, window.__smokePhone.step(이름))
import { createStage, CIG } from './stage.js';
import { trayPose } from './landing.mjs';
import { snd, unlock, quietUntil } from './sound.js';
import { newCig, light, tick, tap, exhale, stub, BURN } from '/smoke/burn.mjs';
import { BLOW } from '/smoke/blow.mjs';
import { createLoungeMic } from './microphone.mjs';
import { requestMotionPermission } from '/common/motion.js';
import { t, lang, mountSwitcher } from '/common/i18n.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const ROOM = (params.get('room') || '').toUpperCase();
const DEMO = params.has('demo');
// 센서 문턱값(실폰 검증 전)
const FLICK_ACC = 13;     // m/s² (중력 제외) 이보다 세게 톡 치면 털기·뚜껑 열기

// 사전이 있는 언어(en·ja·zh)는 브라우저 자동 번역이 다시 손대지 않게 막습니다.
if (['en', 'ja', 'zh'].includes(lang())) document.body.classList.add('notranslate');
mountSwitcher($('langBox'), { reload: true, compact: true });
$('room').textContent = ROOM ? t('방 {code}', { code: ROOM }) : '';
let stage, graphicsPaused = false;
$('retryGraphics').onclick = () => location.reload();
function showGraphicsError() {
  graphicsPaused = true;
  $('graphicsError').classList.remove('hidden');
}
try { stage = createStage($('cv')); }
catch (error) { showGraphicsError(); console.error(error); }

// ---------- 상태 ----------
let mode = 'gate';          // gate → pack → lighter → smoke → done
let cig = newCig();
let has = false;            // 갑에서 꺼냈는지
const L = { open: 0, openT: 0, flame: 0, on: false, wheel: 0, wheelV: 0, x: -0.36, y: -2.3, sway: 0, swayV: 0, touch: 0 };
let packY = 0, pull = 0, anim = null, stubT = 0;
let tilt = { gamma: 0, beta: 0 }, betaBase = null, gx = 0, gy = 0;
let holdDraw = false, holdBlow = 0, micEnd = null, drawing = false, blowing = false, blowLv = 0, blowFrom = 0, blowPeak = 0, micLv = 0, micState = 'off', demoBlow = 0;

// ---------- 소켓 ----------
let token = null; try { token = localStorage.getItem('pcg-token'); } catch (e) {}
if (!token) { token = Math.random().toString(36).slice(2) + Date.now().toString(36); try { localStorage.setItem('pcg-token', token); } catch (e) {} }
const socket = io({ autoConnect: false, transports: ['websocket', 'polling'], tryAllTransports: true });
let me = null, noRoom = 0, crowd = 0;
const sent = [];
function send(event, data = {}, volatile = false) {
  if (DEMO) { sent.push(event); return; }
  if (!socket.connected || !me) return;
  (volatile ? socket.volatile : socket).emit('c2d', { event, data });
}
const wristRoll = () => Math.max(-45, Math.min(45, tilt.gamma || 0)) / 45;
const snapshot = () => ({ roll: +wristRoll().toFixed(2), has, len: +cig.len.toFixed(3), ash: +cig.ash.toFixed(3), lit: cig.lit, charge: +cig.charge.toFixed(2) });
const sync = () => send('msg', { type: 'state', ...snapshot() });
function message(title, body) { $('msgT').textContent = title; $('msgB').textContent = body || ''; $('msg').classList.remove('hidden'); }
const join = () => socket.emit('join', { role: 'controller', room: ROOM, token });
socket.on('connect', () => { toast(''); join(); });
socket.on('disconnect', () => { if (me && !ended) toast('서버 연결이 끊겼어요. 다시 잇는 중…', 60000); });
socket.on('assigned', (p) => {
  if (!p || p.game !== 'smoke') { const g = p && p.game; location.replace(`${!g || g === 'baseball' ? '/play/' : `/play/${g}/`}?room=${encodeURIComponent((p && p.code) || ROOM)}`); return; }
  me = p; noRoom = 0;
  document.documentElement.style.setProperty('--c', p.color);
  $('me').textContent = p.name; $('msg').classList.add('hidden');
  sync();
});
socket.on('players', (d) => { const mine = me && (d.players || []).find((x) => x.slot === me.slot); if (mine) $('me').textContent = mine.name; });
socket.on('display_status', ({ connected } = {}) => { if (connected) { toast(''); setTimeout(sync, 500); } else toast('큰 화면이 꺼져 있어요. 다시 열리면 이어서 해요.', 60000); });
socket.on('no_room', () => {
  if (noRoom++ < 15) { message(t('방에 다시 연결하는 중'), ''); setTimeout(() => socket.connected && join(), 2000); return; }
  leaveRoom();
  message(t('방을 찾을 수 없어요'), t('큰 화면의 QR을 다시 찍어 주세요.'));
});
socket.on('room_full', () => { leaveRoom(); message(t('20명이 꽉 찼어요'), t('빈자리가 생기면 다시 찍어 주세요.')); });
function leaveRoom() {
  ended = true;
  pauseInput();
  removeEventListener('deviceorientation', onOrientation);
  removeEventListener('devicemotion', onMotion);
  $('graphicsError').classList.add('hidden');
  socket.disconnect();
}
socket.on('replaced', () => {
  leaveRoom();
  message(t('다른 탭에서 열었어요'), t('마지막으로 연 화면에서 조작해요.'));
});
socket.on('room_closed',leaveRoom);
socket.on('room_expired',leaveRoom);
socket.on('room_closed', () => message(t('방이 닫혔어요'), t('큰 화면의 새 QR을 찍어 주세요.')));
socket.on('game_state', (g) => { crowd = (g && g.count) || 0; });
socket.on('cue', (c) => {
  if (!c) return;
  if (c.kind === 'together') toast(t('같이 한 대'), 2600);
  if (c.kind === 'lighter') {
    toast(t('{name} 님이 라이터를 건넸어요', { name: c.from }), 3200);
    if (mode === 'pack' || mode === 'done') { takeNew(); }
    if (mode !== 'lighter' && !cig.lit) toLighter();
  }
});

// ---------- 화면 글 ----------
let toastTimer = 0;
function toast(text, ms = 2200) {
  const el = $('toast'); clearTimeout(toastTimer);
  if (!text) { el.classList.remove('on'); return; }
  el.textContent = t(text); el.classList.add('on'); toastTimer = setTimeout(() => el.classList.remove('on'), ms);
}
let uiKey = '';
function ui() {
  let hint = '', sub = '', btn = '';
  if (mode === 'pack') { hint = '담배를 위로 밀어 꺼내요'; btn = '한 개비 꺼내기'; }
  else if (mode === 'lighter') {
    if (cig.lit) { hint = '뚜껑을 닫아요'; btn = '뚜껑을 닫아요'; }
    else if (L.openT < 0.5) { hint = '뚜껑을 위로 튕겨요'; btn = '뚜껑을 위로 튕겨요'; }
    else if (!L.on) { hint = '롤러를 굴려 불꽃을 내요'; btn = '롤러를 굴려 불꽃을 내요'; }
    else hint = '불꽃을 담배 끝에 대 주세요';
  } else if (mode === 'smoke') { hint = !micEnabled || micState === 'denied' ? '마이크 없이 버튼으로 불어요' : '폰을 입에 대고 후 불어요'; sub = '길게 눌러 한 모금'; }
  else if (mode === 'done') { hint = '잘 쉬었나요?'; sub = '꽁초는 재떨이에 뒀어요'; btn = '한 대 더'; }
  const alone = !DEMO && crowd < 2; // 혼자면 라이터를 건넬 사람이 없어요
  const k = [mode, hint, sub, btn, alone, micState, micEnabled].join('|');
  if (k === uiKey) return; uiKey = k;
  $('hint').textContent = hint ? t(hint) : '';
  if (sub) { const s = document.createElement('small'); s.textContent = t(sub); $('hint').append(s); }
  $('primary').classList.toggle('hidden', !btn); if (btn) $('primary').textContent = t(btn);
  const live = micEnabled && (micState === 'asking' || micState === 'on');
  $('btnMic').classList.toggle('hidden', mode !== 'smoke' || DEMO);
  $('btnMic').setAttribute('aria-pressed', String(live));
  $('btnMic').setAttribute('aria-label', t(live?'마이크 끄기':'마이크 켜기'));
  $('bar').classList.toggle('hidden', mode !== 'smoke');
  if (mode === 'smoke') $('btnPass').classList.toggle('hidden', alone);
}

// ---------- 단계 ----------
function toPack() { mode = 'pack'; cig = newCig(); has = false; pull = 0; anim = null; L.on = false; L.open = L.openT = L.flame = 0; packY = -1; sync(); }
function takeNew() {
  cig = newCig(); has = true; send('take'); sync(); snd.slide();
  const c = stage.cig;
  anim = { t: 0, from: { x: c.position.x, y: c.position.y, r: c.rotation.z } };
  toLighter();
}
function toLighter() {
  mode = 'lighter'; L.on = false; L.open = L.openT = L.flame = 0; L.x = -0.36; L.y = -1.9; L.touch = 0;
  if (!anim) anim = { t: 0, from: { x: stage.cig.position.x, y: stage.cig.position.y, r: stage.cig.rotation.z } };
}
function openLid() { if (mode !== 'lighter' || L.openT) return; L.openT = 1; snd.open(); send('lighter', { open: 1 }); }
function sparkIt() { if (mode !== 'lighter' || L.open < 0.6) return; L.wheelV = 22; snd.spark(); stage.spark(); setTimeout(() => { if (mode === 'lighter' && L.openT) L.on = true; }, 120); }
function closeLid() {
  if (!L.openT) return;
  L.openT = 0; L.on = false; snd.close(); send('lighter', { open: 0 });
  if (cig.lit) setTimeout(() => { if (mode === 'lighter') { mode = 'smoke'; anim = { t: 0, from: { x: stage.cig.position.x, y: stage.cig.position.y, r: stage.cig.rotation.z } }; startMic(); } }, 420);
}
function ignite() { if (cig.lit || !light(cig)) return; cig.heat = 1; snd.catch(); send('light'); sync(); }
function shortAlt() { // 큰 버튼: 지금 단계의 동작
  if (mode === 'lighter') { if (cig.lit) closeLid(); else if (!L.openT) openLid(); else if (!L.on) sparkIt(); }
  else if (mode === 'done') toPack();
  else if (mode === 'pack') takeNew();
}
function tapAsh() {
  if (mode !== 'smoke') return;
  const a = tap(cig);
  if (!a) return;
  stage.dropAsh(a); snd.ash(); send('ash', { len: +cig.len.toFixed(3) }); sync();
}
function stubOut() {
  if (mode !== 'smoke' && !(mode === 'lighter' && (cig.lit || cig.out))) return; // 라이터를 닫기 전에 다 타도 마무리
  mic.stop(); holdDraw = false; holdBlow = 0; endBlow(); drawing = false; send('inhale', { on: 0 });
  L.on = false; L.openT = L.open = 0; stub(cig); has = false; mode = 'done'; stubT = 0; snd.stub(); send('stub'); sync();
}

// ---------- 마이크 ----------
let ended = false;
let micEnabled = $('allowMic').checked;
const mic = createLoungeMic({
  audio: unlock,
  capture: opts => navigator.mediaDevices.getUserMedia(opts),
  session: navigator.audioSession,
  quiet: now => document.hidden || now < quietUntil,
  state: value => { micState = value; },
  sample(level,end) {
    micLv = level;
    if (end) micEnd = end;
    else if (micEnd && performance.now()-micEnd.at>400) micEnd = null;
  }
});
function startMic() {
  if (micEnabled && micState === 'off' && !DEMO && !ended && !graphicsPaused && !document.hidden && mode==='smoke') mic.start();
}
$('allowMic').addEventListener('change', e => { micEnabled=e.target.checked; });
$('btnMic').addEventListener('click', () => {
  if (micState === 'on' || micState === 'asking') {
    micEnabled = false; mic.stop();
  } else {
    micEnabled = true; micState = 'off'; startMic();
  }
  $('allowMic').checked = micEnabled;
});
addEventListener('pagehide',()=>mic.stop());
addEventListener('pageshow',startMic);

// ---------- 내뿜기 ----------
function endBlow() {
  if (!blowing) return;
  blowing = false;
  const dur = performance.now() - blowFrom;
  // 마이크로 분 것은 감지기가 잰 길이를, 버튼은 누른 길이를 씁니다
  const puff = micEnd && performance.now() - micEnd.at < 400 ? micEnd.puff : dur < BLOW.puffMs;
  micEnd = null; busyAt = performance.now();
  send('exhale', { on: 0, dur: Math.round(dur), peak: +blowPeak.toFixed(2), puff: puff ? 1 : 0 });
  sync();
}
let pushAt = 0, poseAt = 0;
function smokeStep(now, dt) {
  const src = Math.max(micLv, demoBlow, holdBlow ? Math.min(0.85, 0.3 + (now - holdBlow) / 1400) : 0);
  if (src > 0.05) {
    if (!blowing) { blowing = true; blowFrom = now; blowPeak = 0; send('exhale', { on: 1 }); }
    blowLv = src; blowPeak = Math.max(blowPeak, src);
    const amt = Math.min(1, 0.5 + cig.charge * 0.5);
    exhale(cig, dt, src);
    if (now - pushAt > 60) { pushAt = now; send('msg_v', { type: 'blow', l: +src.toFixed(2), a: +amt.toFixed(2) }); }
    if (Math.random() < dt * 26 * src) stage.puff((Math.random() - 0.5) * 1.4, -5.2, { vx: (Math.random() - 0.5) * 1.6, vy: 3 + src * 5, size: 0.8, grow: 2.2, alpha: 0.28 * amt + 0.1, life: 1.9 });
  } else { blowLv = 0; endBlow(); }
  // 빨기는 화면을 누르고 있을 때만. 폰을 든 각도로는 불씨가 바뀌지 않아요(불기는 소리로만 판단).
  const want = cig.lit && !blowing && holdDraw;
  if (drawing) busyAt = now;
  if (want !== drawing) { drawing = want; send('inhale', { on: want ? 1 : 0 }); }
  if (drawing && Math.random() < dt * 22) snd.crackle();
}

// ---------- 손짓 ----------
let ptr = null;
const cv = $('cv');
cv.addEventListener('pointerdown', (e) => {
  unlock(); if (ptr) return;
  try { cv.setPointerCapture(e.pointerId); } catch (err) {}
  const w = stage.world(e.clientX, e.clientY);
  ptr = { id: e.pointerId, x0: e.clientX, y0: e.clientY, w0: w, x: e.clientX, y: e.clientY, what: 'none', lx: L.x, ly: L.y };
  if (mode === 'smoke') { ptr.what = 'draw'; holdDraw = true; }
  else if (mode === 'pack') ptr.what = w.y > -4.6 ? 'pull' : 'none';
  else if (mode === 'lighter') {
    const wh = stage.anchor('roller'), rx = w.x - wh.x, ry = w.y - wh.y;
    const top = w.y - (L.y + stage.BH / 2);
    if (!L.openT) ptr.what = Math.abs(w.x - L.x) < 1.5 && Math.abs(w.y - L.y - 0.4) < 2.4 ? 'lid' : 'none';
    else if (!L.on && Math.hypot(rx, ry) < 0.8) ptr.what = 'wheel';
    else if (top > -0.2 && w.x < L.x - 0.3 && cig.lit) ptr.what = 'shut';
    else ptr.what = 'move';
  }
});
cv.addEventListener('pointermove', (e) => {
  if (!ptr || e.pointerId !== ptr.id) return;
  const dx = e.clientX - ptr.x0, dy = e.clientY - ptr.y0, w = stage.world(e.clientX, e.clientY);
  if (ptr.what === 'pull') { pull = Math.max(0, Math.min(2.6, w.y - ptr.w0.y)); if (pull > 1.7) { ptr.what = 'none'; takeNew(); } }
  else if (ptr.what === 'lid' && dy < -34) { ptr.what = 'none'; openLid(); }
  else if (ptr.what === 'wheel') { L.wheel += (e.clientX - ptr.x + e.clientY - ptr.y) * 0.03; if (Math.hypot(dx, dy) > 26) { ptr.what = 'none'; sparkIt(); } }
  else if (ptr.what === 'shut' && dy > 30) { ptr.what = 'none'; closeLid(); }
  else if (ptr.what === 'move' || ptr.what === 'shut') {
    const nx = Math.max(-0.7, Math.min(1.3, ptr.lx + w.x - ptr.w0.x)), ny = Math.max(-3.2, Math.min(2.6, ptr.ly + w.y - ptr.w0.y));
    L.swayV -= (nx - L.x) * 5; L.x = nx; L.y = ny;
    if (L.openT && cig.lit && dy > 120) { ptr.what = 'none'; closeLid(); }
  }
  ptr.x = e.clientX; ptr.y = e.clientY;
});
const up = (e) => {
  if (!ptr || e.pointerId !== ptr.id) return;
  if (ptr.what === 'draw') holdDraw = false;
  if (ptr.what === 'pull' && pull < 1.7) pull = 0;
  if (ptr.what === 'lid' && e.clientY - ptr.y0 < -20) openLid();
  ptr = null;
};
cv.addEventListener('pointerup', up);
for (const ev of ['pointercancel','lostpointercapture']) cv.addEventListener(ev,e=>{
  if (ptr?.id !== e.pointerId) return;
  holdDraw = false; pull = 0; ptr = null;
});
$('primary').addEventListener('click', () => { unlock(); shortAlt(); });
// 입에 대고 불 때 아래 버튼이 입술·턱에 눌릴 수 있어요. 불거나 빤 직후 1초는 건네기를 무시하고, 끄기는 길게 눌러야 해요.
let busyAt = -1e4, stubTimer = 0;
const atLips = () => blowing || drawing || performance.now() - busyAt < 1000;
$('btnAsh').addEventListener('click', tapAsh);
$('btnPass').addEventListener('click', () => { if (!atLips()) send('lighter', { pass: 1 }); });
{
  const b = $('btnStub');
  const stop = () => { clearTimeout(stubTimer); stubTimer = 0; b.classList.remove('on'); };
  b.addEventListener('pointerdown', (e) => { try { b.setPointerCapture(e.pointerId); } catch (err) {} b.classList.add('on'); stubTimer = setTimeout(() => { stop(); stubOut(); }, 600); });
  b.addEventListener('pointerup', () => { if (stubTimer) toast('길게 눌러 비벼 꺼요'); stop(); });
  for (const ev of ['pointercancel', 'lostpointercapture']) b.addEventListener(ev, stop);
  b.addEventListener('keydown', (e) => { if (e.key === 'Enter') stubOut(); });
}
{
  const b = $('btnBlow');
  const stop = () => { holdBlow = 0; b.classList.remove('on'); };
  b.addEventListener('pointerdown', (e) => { unlock(); try { b.setPointerCapture(e.pointerId); } catch (err) {} holdBlow = performance.now(); b.classList.add('on'); });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, stop);
}

// ---------- 센서 ----------
let flickAt = 0;
function onOrientation(e) {
  if (typeof e.beta !== 'number') return;
  tilt = { beta: e.beta, gamma: e.gamma }; // 폰의 금속 반사와 큰 화면의 손목 회전
}
function onMotion(e) {
  const a = e.acceleration; if (!a || a.x == null) return;
  const m = Math.hypot(a.x, a.y, a.z), now = performance.now();
  L.swayV += a.x * 0.06;
  if (m > FLICK_ACC && now - flickAt > 800) {
    flickAt = now;
    if (mode === 'smoke') tapAsh();
    else if (mode === 'lighter' && !L.openT) openLid();
  }
}

// ---------- 들어가기 ----------
$('btnEnter').addEventListener('click', async () => {
  if (mode !== 'gate' || graphicsPaused) return;
  unlock(); try { localStorage.setItem('pcg-smoke-adult', '1'); } catch (e) {}
  if (navigator.wakeLock) navigator.wakeLock.request('screen').catch(() => {});
  $('gate').classList.add('hidden'); toPack();
  if (!DEMO) {
    if (!ROOM) { message(t('방 코드가 없어요'), t('큰 화면의 QR을 찍어 주세요.')); return; }
    message(t('들어가는 중…'), ''); socket.connect();
  }
  if (await requestMotionPermission() === 'granted' && !ended) { addEventListener('deviceorientation', onOrientation); addEventListener('devicemotion', onMotion); }
});
try { if (localStorage.getItem('pcg-smoke-adult') === '1') $('btnEnter').textContent = '들어가기'; } catch (e) {} // 한 번 확인한 폰은 짧게
function pauseInput() {
  mic.stop(); ptr = null; clearTimeout(stubTimer); stubTimer = 0;
  $('btnStub').classList.remove('on'); $('btnBlow').classList.remove('on');
  holdDraw = false; holdBlow = 0; pull = 0; endBlow();
  if (drawing) { drawing = false; send('inhale', { on: 0 }); }
}
cv.addEventListener('webglcontextlost', event => {
  event.preventDefault();
  if (ended) return;
  pauseInput();
  showGraphicsError();
});
cv.addEventListener('webglcontextrestored', () => {
  if (ended || !stage) return;
  try { stage.restore(); }
  catch (error) { console.error(error); return; }
  graphicsPaused = false;
  $('graphicsError').classList.add('hidden');
  startMic();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { pauseInput(); return; }
  if (mode === 'gate' || ended) return;
  if (navigator.wakeLock) navigator.wakeLock.request('screen').catch(() => {});
  unlock(); if (mode === 'smoke') startMic(); // 꺼져 있을 때만 다시 엽니다
});

// ---------- 루프 ----------
const bornAt = performance.now();
let last = bornAt, zeroM = -1, wisp = 0, stateAt = 0;
const lerp = (a, b, k) => a + (b - a) * k;
function frame(now) {
  if (ended) return;
  requestAnimationFrame(frame);
  if (graphicsPaused || document.hidden || mode === 'gate') return;
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const tm = now / 1000, k = 1 - Math.exp(-dt * 10);
  if (mode === 'smoke') smokeStep(now, dt);
  // 타기
  if (cig.lit) {
    const ev = tick(cig, dt, drawing);
    if (ev.fell) { stage.dropAsh(ev.fell); snd.ash(); send('ash', { len: +cig.len.toFixed(3) }); sync(); }
    if (ev.died) { toast('다 탔어요'); stubOut(); }
    if (now - stateAt > 3000) { stateAt = now; sync(); }
  } else cig.heat *= Math.exp(-dt * 3);

  if (has && now - poseAt > 250) { poseAt = now; send('pose', snapshot(), true); }

  // 담배 자리
  const c = stage.cig;
  const roll = wristRoll();
  stage.roll.rotation.y = lerp(stage.roll.rotation.y, roll * 2.2 + Math.sin(tm * 0.5) * 0.08, k);
  let tx = 0, ty = -3.75, tr = 0, tz = -0.09, depth = 0, trayY = -.3;
  if (mode === 'pack') { tx = 0; ty = 1.15 + pull + packY; tr = Math.PI; tz = 0; }
  else if (mode === 'lighter') { tx = 1.12; ty = -3.9; }
  else if (mode === 'done') {
    const length = CIG.FILTER + cig.len*CIG.PAPER + .09 + Math.max(.06,cig.ash*CIG.PAPER);
    const pose = trayPose(length, CIG.R, innerWidth/innerHeight);
    tx = pose.x; ty = pose.y; depth = pose.z;
    tr = pose.angle; tz = pose.pitch; trayY = pose.trayY;
    // Offset the target, so repeated frames don't accumulate vertical drift.
    if (stubT < .7) {
      tx += Math.sin(stubT * 34) * .13;
      ty -= Math.sin(stubT / .7 * Math.PI) * .22;
    } }
  else { tx = roll * 0.22; tr = -roll * 0.05; ty -= Math.max(0, 760 - innerHeight) / 400; } // 낮은 화면에서는 불씨가 안내 글에 가리지 않게 조금 내립니다
  if (anim) {
    anim.t += dt / 0.75;
    const u = Math.min(1, anim.t), s = u * u * (3 - 2 * u);
    c.position.set(lerp(anim.from.x, tx, s), lerp(anim.from.y, ty, s) + Math.sin(u * Math.PI) * 0.7, Math.sin(u * Math.PI) * 1.2);
    c.rotation.z = lerp(anim.from.r, tr, s);
    if (u >= 1) anim = null;
  } else { c.position.set(lerp(c.position.x, tx, mode === 'pack' ? 1 : k), lerp(c.position.y, ty, mode === 'pack' ? 1 : k), lerp(c.position.z,depth,k)); c.rotation.z = lerp(c.rotation.z, tr, mode === 'pack' ? 1 : k); }
  c.rotation.order = 'ZXY';
  c.rotation.x = lerp(c.rotation.x,tz,k);
  c.visible = mode !== 'gate';
  stage.setCig({ len: mode === 'pack' ? 0.74 : cig.len, ash: cig.ash, lit: cig.lit, heat: cig.heat, t: tm });

  // 담뱃갑
  packY = lerp(packY, 0, k);
  stage.pack.visible = mode === 'pack' || (mode === 'lighter' && !!anim);
  const py = mode === 'pack' ? -2.3 + packY : -2.3 - (anim ? anim.t * 9 : 9);
  stage.pack.position.set(0, py, 0);

  // 라이터
  stage.lighter.visible = mode === 'lighter';
  L.open = lerp(L.open, L.openT, 1 - Math.exp(-dt * (L.openT ? 16 : 24)));
  L.flame = lerp(L.flame, L.on && L.open > 0.7 ? 1 : 0, 1 - Math.exp(-dt * 12));
  L.wheel += L.wheelV * dt; L.wheelV *= Math.exp(-dt * 7);
  L.swayV += (-L.sway * 60 - L.swayV * 7 + Math.sin(tm * 3.1) * 0.6 + roll * 8) * dt; L.sway = Math.max(-0.6, Math.min(0.6, L.sway + L.swayV * dt));
  stage.lighter.position.set(L.x, L.y, 0.35);
  if (mode === 'lighter' && L.on && !cig.lit && !anim) {
    // 불꽃(노즐 위 0.2~1.5)이 담배 끝에 닿으면 조금 뒤에 붙습니다
    const f = stage.anchor('flame');
    const near = Math.abs(stage.tip.x - f.x) < 0.55 && stage.tip.y > f.y - 0.05 && stage.tip.y < f.y + 1.5;
    L.touch = near ? L.touch + dt : Math.max(0, L.touch - dt * 2);
    cig.heat = Math.max(cig.heat, L.touch * 0.9);
    if (L.touch > 0.8) ignite();
  }
  if (mode === 'lighter' && !cig.lit) stage.setCig({ len: cig.len, ash: 0, lit: L.touch > 0.15, heat: Math.min(0.8, L.touch), t: tm });

  // 재떨이
  stage.tray.visible = mode === 'done';
  stage.tray.position.set(0, trayY, -0.6);
  if (mode === 'done') stubT += dt;

  // 연기
  wisp += dt * (cig.lit ? 9 : mode === 'done' && stubT < 4 ? 5 : 0);
  while (wisp >= 1) { wisp--; const x = stage.tip.x, y = stage.tip.y + (mode === 'done' ? 0 : cig.ash * CIG.PAPER + .1); stage.puff(x, y, { vy: 1.1, size: 0.14, grow: 0.34, alpha: 0.5, life: 2.6 }); }

  // 반사: 지금 잡고 있는 각도를 천천히 기준으로 삼아 그보다 기운 만큼
  betaBase = betaBase == null ? tilt.beta : lerp(betaBase, tilt.beta, 1 - Math.exp(-dt * 0.4));
  gx = lerp(gx, roll, k); gy = lerp(gy, Math.max(-1, Math.min(1, (tilt.beta - betaBase) / 30)), k);
  stage.update(dt, tm, { open: L.open, wheel: L.wheel, flame: L.flame, sway: L.sway, gx, gy });
  const m = Math.floor((now - bornAt) / 60000);
  if (m !== zeroM) { zeroM = m; $('zero').textContent = m < 1 ? t('진짜 담배 0개비') : t('{m}분째 쉬는 중 · 진짜 담배 0개비', { m }); }
  ui();
}
requestAnimationFrame(frame);

// ---------- 데모(시험·캡처) ----------
const STEPS = {
  pack: () => { $('gate').classList.add('hidden'); toPack(); packY = 0; },
  slide: () => { STEPS.pack(); pull = 1.4; },
  lighter: () => { STEPS.pack(); takeNew(); anim.t = 0.99; },
  open: () => { STEPS.lighter(); openLid(); },
  flame: () => { STEPS.open(); setTimeout(() => sparkIt(), 200); },
  lit: () => { STEPS.flame(); setTimeout(() => { const f = stage.anchor('flame'); L.x += stage.tip.x - f.x; L.y += stage.tip.y - 0.75 - f.y; }, 900); },
  smoke: () => { $('gate').classList.add('hidden'); has = true; cig = newCig(); light(cig); cig.len = 0.8; cig.ash = 0.09; mode = 'smoke'; anim = null; demoBlow = 0; holdDraw = false; },
  draw: () => { STEPS.smoke(); holdDraw = true; },
  blow: () => { STEPS.smoke(); cig.charge = 1; demoBlow = 0.85; },
  ash: () => { STEPS.smoke(); cig.ash = 0.14; setTimeout(tapAsh, 500); },
  stub: () => { STEPS.smoke(); cig.len = 0.25; setTimeout(stubOut, 100); }
};
window.__smokePhone = {
  get state() { return { mode, micState, ...snapshot(), open: L.openT, flame: L.on, drawing, blowing }; },
  sent, send, socket, anchor: (n) => stage.anchor(n),
  step(name) { clearTimeout(auto); demoBlow = 0; holdDraw = false; STEPS[name](); return name; }
};
let auto = 0;
// ?tilt=-1~1: 기울인 모습 캡처용
if (DEMO && params.has('tilt')) tilt = { gamma: 45 * Number(params.get('tilt')), beta: 0 };
if (DEMO && params.get('demo') !== 'hold') {
  const script = [['pack', 2500], ['slide', 1200], ['lighter', 1800], ['open', 1600], ['flame', 2000], ['lit', 4000], ['smoke', 2000], ['draw', 3000], ['blow', 2500], ['ash', 1800], ['stub', 3500]];
  let i = 0;
  const next = () => { demoBlow = 0; holdDraw = false; if (i >= script.length) return; const [n, ms] = script[i++]; STEPS[n](); auto = setTimeout(next, ms); };
  auto = setTimeout(next, 1500);
}
