// 틀린 그림 찾기 컨트롤러. 폰이 레이저 포인터입니다.
// 이름을 먼저 적고(localStorage 에 기억, 대기실에서 고칠 수 있음) 들어갑니다.
// 조준: 폰을 화면에 겨누면 방향 센서를 '중앙 맞추기' 때의 자세 기준 화면 위치(0~1)로 바꿔 보냅니다(zombie gun 과 같은 변환).
//   센서가 없거나 꺼져 있으면 터치패드(끌어서 점 움직이기)로 합니다. 언제든 아래 버튼으로 바꿀 수 있어요.
// aim 은 약 20Hz(20명 넘으면 10Hz) 로 volatile, 값은 0~1023 정수 두 개입니다(50대가 서버를 막지 않게). 큰 버튼 = mark(누른 순간 조금 전의 조준 위치).
// 판정은 큰 화면이 하고, 결과(하트·점수)는 fb 로 돌아옵니다.
import { createPhoneSettings } from '/common/phone-settings.js';
import { requestMotionPermission } from '/common/motion.js';
import { t as tr, lang, mountSwitcher } from '/common/i18n.js';
import '/spot/i18n.js';
import { quant, cleanName, slotColor, HEARTS, COOLDOWN_MS } from '/spot/logic.mjs';

const $ = (id) => document.getElementById(id);
const RD = Math.PI / 180;
const params = new URLSearchParams(location.search);
const ROOM = (params.get('room') || '').toUpperCase();
const DEBUG = params.has('debug');
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
$('room').textContent = ROOM ? tr('방 {code}', { code: ROOM }) : '';

// ---------- 조정 값 (실폰 검증 전) ----------
const AIM_MS = 50; // 20Hz
const CROWD = 20; // 이보다 많으면 조준을 10Hz 로 보냅니다(무료 서버 CPU 0.1개로 50명을 버티게). 큰 화면이 사이를 부드럽게 잇습니다.
let aimTick = 0;
const RANGE_X = 30; // 중앙에서 좌우로 이 각도(도)를 돌리면 화면 가장자리(화면이 가로로 길어서 넓게)
const RANGE_Y = 12; // 위아래
const SMOOTH = 0.45; // 0~1, 클수록 빨리 따라감
const STILL_MS = 400, STILL_DEV = 0.0014; // 가만히 있으면 그 자세를 중앙으로
const CAL_BACK_MS = 120, CAL_SPAN_MS = 280;
const PRESS_BACK_MS = 90; // 누르는 순간의 손 흔들림을 피해 이만큼 전 위치를 씁니다
const PAD_GAIN = 1.3; // 터치패드: 패드 가로 길이만큼 끌면 화면 가로의 이만큼 움직임
const SENSOR_WAIT_MS = 2500;
const NAME_KEY = 'pcg-spot-name';
const PLAY_URL = (g) => (g === 'baseball' ? '/play/' : `/play/${g}/`);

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
const ps = createPhoneSettings();
ps.attach(socket);
ps.mount($('setBox'));
ps.bindReady($('btnGo'));

// ---------- 상태 ----------
let me = null;
let state = { phase: 'lobby' };
let started = false; // 참가하기를 눌렀는지
let name = '';
let roster = [];
let readyList = [];
let readyInfo = null;
let lastResult = null;
let hearts = HEARTS, score = 0, found = 0;
let dead = false;
let cdUntil = 0;
let displayOnline = true;
let usePad = false; // 터치패드로 조작
let gotOri = false;
let permDenied = false;
let leftAt = 0; // state.left 를 받은 시각
let noRoomTries = 0;
let statusMsg = null; // { text, cls, until }
try { name = cleanName(localStorage.getItem(NAME_KEY) || ''); } catch (e) {}
$('nameIn').value = name;
$('nameEdit').value = name;

function banner(text) {
  const b = $('banner');
  b.textContent = text ? tr(text) : '';
  b.classList.toggle('hidden', !text);
}
let toastT = null;
function toast(text, ms = 1600) {
  const el = $('toast');
  el.textContent = tr(text);
  el.classList.remove('hidden');
  clearTimeout(toastT);
  toastT = setTimeout(() => el.classList.add('hidden'), ms);
}
function flash(color) {
  const f = $('flash');
  f.style.background = color;
  f.classList.add('on');
  setTimeout(() => f.classList.remove('on'), 90);
}
function show(id) {
  for (const v of document.querySelectorAll('.view')) v.classList.toggle('on', v.id === id);
}
function message(title, body, btn) {
  $('msgT').textContent = tr(title);
  $('msgB').textContent = body ? tr(body) : '';
  const b = $('btnMsg');
  b.classList.toggle('hidden', !btn);
  if (btn) { b.textContent = tr(btn.label); b.onclick = btn.onClick; }
  show('vMsg');
}
function myName() { return name || (me ? me.name : ''); }
function paintMe() {
  if (!me) return;
  const col = slotColor(me.slot);
  document.documentElement.style.setProperty('--c', col);
  // 파랑·보라처럼 어두운 자리 색 위에서는 글자를 흰색으로 바꿉니다.
  const lum = [1, 3, 5].reduce((sum, i, k) => sum + (parseInt(col.slice(i, i + 2), 16) / 255) ** 2.2 * [0.2126, 0.7152, 0.0722][k], 0);
  document.documentElement.style.setProperty('--ink', lum < 0.19 ? '#fff' : '#0b0f17');
  $('me').textContent = name || `${me.slot}P`;
  $('flagName').textContent = name || `${me.slot}P`;
}

// ---------- 하트·점수 ----------
const HEART_SVG = '<svg viewBox="0 0 32 32"><path d="M16 28 C8 21 3 16.5 3 11 C3 7 6 4.5 9.5 4.5 C12.5 4.5 14.8 6 16 8.5 C17.2 6 19.5 4.5 22.5 4.5 C26 4.5 29 7 29 11 C29 16.5 24 21 16 28 Z"/></svg>';
function paintHearts(lost) {
  const box = $('hearts');
  if (box.children.length !== HEARTS) box.innerHTML = Array.from({ length: HEARTS }, () => HEART_SVG).join('');
  [...box.children].forEach((s, i) => {
    s.setAttribute('class', i < hearts ? 'on' : 'off');
    if (lost && i === hearts) { s.classList.add('shake'); }
  });
}
function paintScore() { $('score').textContent = score.toLocaleString(); }
function restoreStats(p) {
  if (!p) return;
  hearts = clamp(p.h ?? hearts, 0, HEARTS);
  score = p.s ?? score;
  found = p.f ?? found;
  dead = hearts === 0;
}
function setStatus(text, cls, ms = 1800) { statusMsg = { text, cls, until: performance.now() + ms }; paintStatus(); }
function paintStatus() {
  const el = $('status');
  const now = performance.now();
  if (statusMsg && now < statusMsg.until) { el.textContent = statusMsg.text; el.className = `status ${statusMsg.cls || ''}`; return; }
  if (dead) { el.textContent = tr('하트를 다 잃었어요. 다음 장면에서 다시 해요'); el.className = 'status bad'; return; }
  const s = state;
  if (s.sub === 'intro') { el.textContent = tr('곧 시작해요'); el.className = 'status dim'; return; }
  if (s.sub === 'reveal') { el.textContent = tr('못 찾은 곳을 보여 드려요'); el.className = 'status dim'; return; }
  if (s.sub === 'round') {
    const rem = Math.max(0, Math.ceil((s.left - (now - leftAt)) / 1000));
    el.textContent = `${Math.floor(rem / 60)}:${String(rem % 60).padStart(2, '0')} · ${tr('찾은 차이')} ${s.found} / ${s.total}`;
    el.className = 'status';
    return;
  }
  el.textContent = '';
}
setInterval(paintStatus, 250);

// ---------- 이름 ----------
function saveName(n, fromLobby) {
  const c = cleanName(n);
  name = c;
  try { localStorage.setItem(NAME_KEY, c); } catch (e) {}
  if (me) { paintMe(); if (c) send('name', { n: c }); }
  if (fromLobby) $('nameEdit').value = c;
  else $('nameEdit').value = c;
}
function bindName(inp, fromLobby) {
  inp.addEventListener('input', () => {
    const a = Array.from(inp.value);
    if (a.length > 10) inp.value = a.slice(0, 10).join('');
    if (fromLobby) { clearTimeout(bindName.t); bindName.t = setTimeout(() => saveName(inp.value, true), 450); }
  });
  inp.addEventListener('change', () => saveName(inp.value, fromLobby));
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
}
bindName($('nameIn'), false);
bindName($('nameEdit'), true);

// ---------- 센서(zombie gun 과 같은 변환) ----------
function qFromEuler(x, y, z) {
  const c1 = Math.cos(x / 2), c2 = Math.cos(y / 2), c3 = Math.cos(z / 2);
  const s1 = Math.sin(x / 2), s2 = Math.sin(y / 2), s3 = Math.sin(z / 2);
  return [s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 - s1 * s2 * c3, c1 * c2 * c3 + s1 * s2 * s3];
}
function qRot(q, v) {
  const [x, y, z, w] = q;
  const ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2], iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2];
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
function deviceVectors(alpha, beta, gamma) {
  const q = qFromEuler(beta * RD, alpha * RD, -gamma * RD);
  return { top: qRot(q, [0, 0, -1]), face: qRot(q, [0, 1, 0]) };
}
let basis = null;
const pointer = (b, top, face) => (b.back ? [-face[0], -face[1], -face[2]] : top);
function makeBasis(top, face) {
  const back = top[1] > 0.75;
  const p0 = back ? [-face[0], -face[1], -face[2]] : top;
  let f = [p0[0], 0, p0[2]];
  if (Math.hypot(f[0], f[2]) < 0.2) f = [-face[0], 0, -face[2]];
  if (Math.hypot(f[0], f[2]) < 0.2) f = [0, 0, -1];
  f = norm(f);
  return { r: norm(cross(f, [0, 1, 0])), u: [0, 1, 0], f, pitch0: Math.asin(clamp(p0[1], -1, 1)), back };
}
function aimOf(b, top, face) {
  const p = pointer(b, top, face);
  const v = [dot(p, b.r), dot(p, b.u), dot(p, b.f)];
  const yaw = Math.atan2(v[0], v[2]) / RD;
  const pitch = (Math.asin(clamp(v[1], -1, 1)) - b.pitch0) / RD;
  return { x: 0.5 + yaw / (2 * RANGE_X), y: 0.5 - pitch / (2 * RANGE_Y) };
}
const cur = { x: 0.5, y: 0.5 };
const hist = []; // { t, x, y } 누르는 순간 조금 전 위치를 찾기 위한 기록
let ori = null;
const oriBuf = [];
let oriCount = 0;
function evTime(e) {
  const n = performance.now();
  const ts = e && e.timeStamp;
  return ts > 0 && Math.abs(n - ts) < 1000 ? ts : n;
}
function remember(t) {
  hist.push({ t, x: cur.x, y: cur.y });
  while (hist.length && hist[0].t < t - 600) hist.shift();
}
function onOrientation(e) {
  if (e.alpha == null && e.beta == null) return;
  const t = evTime(e);
  oriCount++;
  ori = deviceVectors(e.alpha || 0, e.beta || 0, e.gamma || 0);
  oriBuf.push({ t, top: ori.top, face: ori.face });
  while (oriBuf.length && oriBuf[0].t < t - 700) oriBuf.shift();
  if (!gotOri) { gotOri = true; usePad = false; paintMode(); }
  if (usePad) return;
  if (!basis) autoBasis(t);
  if (!basis) return;
  const a = aimOf(basis, ori.top, ori.face);
  cur.x = clamp(cur.x + (a.x - cur.x) * SMOOTH, 0, 1);
  cur.y = clamp(cur.y + (a.y - cur.y) * SMOOTH, 0, 1);
  remember(t);
  paintMap();
}
function autoBasis(t) {
  if (!me || oriBuf.length < 6 || oriBuf[0].t > t - STILL_MS * 0.8) return;
  const win = oriBuf.filter((o) => o.t >= t - STILL_MS);
  if (win.length < 6) return;
  const mt = norm(win.reduce((a, o) => add(a, o.top), [0, 0, 0]));
  const mf = norm(win.reduce((a, o) => add(a, o.face), [0, 0, 0]));
  for (const o of win) if (1 - dot(o.top, mt) > STILL_DEV || 1 - dot(o.face, mf) > STILL_DEV) return;
  captureBasis(true);
}
function captureBasis(quiet) {
  const t = performance.now();
  let src = oriBuf.filter((o) => o.t >= t - CAL_BACK_MS - CAL_SPAN_MS && o.t <= t - CAL_BACK_MS);
  if (!src.length) src = oriBuf.filter((o) => o.t >= t - 500);
  if (!src.length && ori) src = [{ top: ori.top, face: ori.face }];
  if (!src.length) return false;
  basis = makeBasis(norm(src.reduce((a, o) => add(a, o.top), [0, 0, 0])), norm(src.reduce((a, o) => add(a, o.face), [0, 0, 0])));
  hist.length = 0; // 보정 전의 위치가 눌렀을 때의 손 떨림 보정에 섞이지 않게 합니다.
  cur.x = 0.5; cur.y = 0.5;
  send('calibrate', {});
  if (!quiet) toast('조준을 다시 맞췄어요');
  paintMap();
  return true;
}

// ---------- 터치패드(끌어서 움직이기: 화면에서 같은 거리로 움직이게 세로는 3배) ----------
const pad = $('pad');
let drag = null;
pad.addEventListener('pointerdown', (e) => {
  if (!usePad || drag || !displayOnline || e.button > 0) return;
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  try { pad.setPointerCapture(e.pointerId); } catch (x) {}
});
pad.addEventListener('pointermove', (e) => {
  if (!drag || drag.id !== e.pointerId || !usePad) return;
  const w = pad.clientWidth || 300;
  cur.x = clamp(cur.x + (e.clientX - drag.x) / w * PAD_GAIN, 0, 1);
  cur.y = clamp(cur.y + (e.clientY - drag.y) / w * PAD_GAIN * 3, 0, 1);
  drag.x = e.clientX; drag.y = e.clientY;
  remember(performance.now());
  paintMap();
});
const dragEnd = e => { if (drag?.id === e.pointerId) drag = null; };
pad.addEventListener('pointerup', dragEnd);
pad.addEventListener('pointercancel', dragEnd);
pad.addEventListener('lostpointercapture', dragEnd);
function paintMap() {
  const d = $('mapDot');
  d.style.left = `${(cur.x * 100).toFixed(1)}%`;
  d.style.top = `${(cur.y * 100).toFixed(1)}%`;
}
function paintMode() {
  pad.classList.toggle('touch', usePad);
  $('btnMode').textContent = tr(usePad ? '센서로' : '터치패드로');
  $('padHint').textContent = usePad ? tr('여기를 끌어서 점을 움직여요') : tr('폰을 화면에 겨눠요');
  $('btnRecal').classList.toggle('hidden', usePad);
}
$('btnMode').addEventListener('click', () => {
  resetPointer();
  if (!usePad) usePad = true;
  else if (gotOri) { usePad = false; basis = null; } else toast('이 폰은 센서가 안 와요');
  paintMode();
});
$('btnRecal').addEventListener('click', () => { if (!captureBasis()) toast('센서 값이 아직 없어요'); });
$('btnCalLobby').addEventListener('click', () => { if (usePad || !gotOri) toast('터치패드로 하는 중이에요'); else if (!captureBasis()) toast('센서 값이 아직 없어요'); });

// ---------- 보내기 ----------
let lastSent = { x: -1, y: -1 }, lastSentAt = 0;
function resetPointer() {
  drag = null;
  hist.length = 0;
  lastSentAt = -Infinity;
  up();
}
setInterval(() => {
  if (!me || !displayOnline || !state.turn || state.phase !== 'playing' || document.hidden) return;
  if (roster.length > CROWD && (aimTick++ & 1)) return; // 사람이 많으면 두 번에 한 번만
  const x = quant(cur.x), y = quant(cur.y);
  const now = performance.now();
  if (x === lastSent.x && y === lastSent.y && now - lastSentAt < 1000) return; // 안 움직이면 1초에 한 번만
  lastSent = { x, y }; lastSentAt = now;
  send('aim', { x, y, turn: state.turn }, true);
}, AIM_MS);

function aimBefore(ms) {
  const t = performance.now() - ms;
  for (let i = hist.length - 1; i >= 0; i--) if (hist[i].t <= t) return hist[i];
  return hist.length ? hist[0] : { x: cur.x, y: cur.y };
}
const btn = $('btnMark');
function doMark() {
  const now = performance.now();
  if (!me || !displayOnline || !state.turn || state.phase !== 'playing' || state.sub !== 'round') return;
  if (dead || now < cdUntil) return;
  const a = usePad ? cur : aimBefore(PRESS_BACK_MS);
  if (!send('mark', { x: quant(a.x), y: quant(a.y), turn: state.turn })) return;
  cdUntil = now + COOLDOWN_MS;
  const cd = $('cd');
  cd.style.transition = 'none';
  cd.style.transform = 'scaleX(1)';
  requestAnimationFrame(() => requestAnimationFrame(() => { cd.style.transition = `transform ${COOLDOWN_MS}ms linear`; cd.style.transform = 'scaleX(0)'; }));
}
btn.addEventListener('pointerdown', (e) => { e.preventDefault(); btn.classList.add('on'); doMark(); });
const up = () => btn.classList.remove('on');
btn.addEventListener('pointerup', up);
btn.addEventListener('pointercancel', up);
btn.addEventListener('pointerleave', up);
addEventListener('keydown', (e) => { if (e.code === 'Space' && !/INPUT/.test(document.activeElement && document.activeElement.tagName)) { e.preventDefault(); doMark(); } });

// ---------- 화면 ----------
function render() {
  if (!me) return;
  if (state.phase === 'playing') {
    show('vPlay');
    paintHearts(false); paintScore(); paintMode(); paintStatus();
    btn.disabled = dead || !displayOnline || !state.turn || state.sub !== 'round';
    return;
  }
  show('vWait');
  const over = state.phase === 'over';
  $('waitT').textContent = over && lastResult ? tr(lastResult.text, { rank: lastResult.rank, score: lastResult.score }) : tr('대기실');
  $('waitB').textContent = over && lastResult ? tr('{n}개 찾았어요', { n: lastResult.found }) : tr('큰 화면에서 시작하면 바로 들어가요');
  const chips = [];
  if (roster.length) chips.push([tr('참가'), tr('{n}명', { n: roster.length })]);
  chips.push([tr('조작'), usePad ? tr('터치패드') : gotOri ? tr('폰 센서') : tr('센서 확인 중')]);
  $('waitChips').innerHTML = chips.map(([k, v]) => `<span class="chip">${k}<b>${v}</b></span>`).join('');
  const ready = me && readyList.includes(me.slot);
  const b = $('btnGo');
  b.classList.toggle('waiting', ready);
  b.innerHTML = ready ? `${tr('준비 완료 ✓')}<small style="display:block;font-size:13px;font-weight:600">${tr('다른 사람을 기다려요')}</small>` : tr(over ? '다시 하기' : '준비');
  b.disabled = Boolean(ready);
  const rr = $('readyRow');
  if (readyInfo && readyInfo.need) {
    rr.classList.remove('hidden');
    rr.textContent = readyInfo.ready && readyInfo.ready.length === readyInfo.need ? tr('모두 준비 완료!') : tr('준비 {a}/{b}', { a: (readyInfo.ready || []).length, b: readyInfo.need });
  } else rr.classList.add('hidden');
  $('btnCalLobby').classList.toggle('hidden', usePad);
}

function join() {
  message('들어가는 중…', '큰 화면과 연결하고 있어요.');
  if (socket.connected) socket.emit('join', { role: 'controller', room: ROOM, token });
  else socket.connect();
}
socket.on('connect', () => { banner(''); if (started) socket.emit('join', { role: 'controller', room: ROOM, token }); });
socket.on('disconnect', () => {
  if (me) banner('서버 연결이 끊겼어요. 다시 잇는 중…');
  resetPointer();
  displayOnline = false;
  btn.disabled = true;
});
socket.on('assigned', (p) => {
  if (!p || p.game !== 'spot') { location.replace(`${PLAY_URL(p && p.game ? p.game : 'baseball')}?room=${encodeURIComponent((p && p.code) || ROOM)}`); return; }
  me = p;
  lastResult = null;
  noRoomTries = 0;
  paintMe();
  if (name) send('name', { n: name });
  if (basis) send('calibrate', {});
  else if (usePad) send('calibrate', {});
  render();
});
socket.on('players', (p) => { roster = p && Array.isArray(p.players) ? p.players : []; if (state.phase !== 'playing') render(); });
socket.on('ready_state', (st) => { readyInfo = st || null; readyList = st && Array.isArray(st.ready) ? st.ready : []; if (state.phase !== 'playing') render(); });
socket.on('display_status', ({ connected } = {}) => {
  displayOnline = Boolean(connected);
  if (!displayOnline) { resetPointer(); btn.disabled = true; }
  banner(connected ? '' : '큰 화면이 꺼져 있어요. 다시 열리면 이어서 해요.');
  if (connected && me && name) send('name', { n: name }); // 큰 화면이 다시 열렸으면 이름을 다시 알려 줍니다
  if (connected && me && (basis || usePad)) send('calibrate', {});
});
socket.on('no_room', () => {
  if (noRoomTries++ < 15) { message('방에 다시 연결하는 중', '잠시만 기다려 주세요.'); setTimeout(() => socket.connected && socket.emit('join', { role: 'controller', room: ROOM, token }), 2000); return; }
  message('방을 찾을 수 없어요', '큰 화면의 QR을 다시 찍어 주세요.');
});
socket.on('room_full', (d) => message(tr('{n}명이 꽉 찼어요', { n: (d && d.max) || 50 }), '빈자리가 생기면 다시 찍어 주세요.'));
socket.on('replaced', () => message('다른 탭에서 열었어요', '마지막으로 연 화면에서 조작해요.'));
socket.on('room_closed', () => message('방이 닫혔어요', '큰 화면의 새 QR을 찍어 주세요.'));
socket.on('game_state', (s) => {
  const prev = state;
  state = s && typeof s === 'object' ? s : { phase: 'lobby' };
  leftAt = performance.now();
  if (state.turn !== prev.turn) {
    resetPointer();
    cdUntil = 0;
    $('cd').style.transform = 'scaleX(0)';
    if (statusMsg?.cls === 'ok' || statusMsg?.cls === 'bad') statusMsg = null;
  }
  if (state.turn && me) restoreStats(state.stats?.[me.slot]);
  if (state.phase === 'over' && state.stats && me) {
    const p = state.stats[me.slot];
    lastResult = p && { text: '{rank}위 · {score}점', rank: p.r, score: p.s, found: p.f };
  }
  if (state.phase === 'playing' && prev.phase !== 'playing') { lastResult = null; readyList = []; readyInfo = null; }
  // 장면 시작 직전(3-2-1)에 화면을 겨누고 있으니 그 자세를 중앙으로 한 번 더 잡습니다.
  if (state.phase === 'playing' && state.sub === 'intro' && prev.sub !== 'intro' && gotOri && !usePad) captureBasis(true);
  render();
});
socket.on('cue', (c) => { if (c && c.text) setStatus(tr(c.text, c), 'dim', 2200); });
socket.on('fb', (f) => {
  if (!state.turn || f?.turn !== state.turn) return;
  restoreStats(f);
  if (f.k === 'hit') { flash('#7ef0a0'); setStatus(`+${f.p} ${tr('찾았어요!')}`, 'ok'); }
  else if (f.k === 'miss') { flash('#ff3d5c'); setStatus(tr('하트가 깨졌어요'), 'bad'); }
  else if (f.k === 'dead') { dead = true; flash('#ff3d5c'); btn.disabled = true; }
  else if (f.k === 'dup') setStatus(tr('이미 찾았어요'), 'dim');
  if (hearts <= 0) { dead = true; btn.disabled = true; }
  paintHearts(f.k === 'miss' || f.k === 'dead');
  paintScore();
  paintStatus();
});
socket.on('result', (r) => { lastResult = r || null; render(); });

// ---------- 버튼 ----------
function pressReady() {
  if (me && readyList.includes(me.slot) && state.phase !== 'playing') return;
  if (!basis && gotOri && !usePad) captureBasis(true);
  if (send('start_game', {})) {
    if (me && !readyList.includes(me.slot)) readyList = [...readyList, me.slot];
    render();
  } else toast('연결이 끊겼어요');
}
$('btnGo').addEventListener('click', pressReady);
$('btnStart').addEventListener('click', async () => {
  if (started) return;
  const n = cleanName($('nameIn').value);
  saveName(n, false);
  started = true;
  $('btnStart').disabled = true;
  if (navigator.wakeLock) navigator.wakeLock.request('screen').catch(() => {});
  // 한 번의 탭에서 움직임·방향 허락을 같이 묻습니다(iPhone 은 탭 안에서 첫 줄이어야 함)
  const perm = await requestMotionPermission();
  permDenied = perm === 'denied';
  window.addEventListener('deviceorientation', onOrientation);
  if (!ROOM) { message('방 코드가 없어요', '큰 화면의 QR을 찍어 주세요.'); return; }
  join();
  setTimeout(() => {
    if (gotOri) return;
    usePad = true;
    paintMode();
    if (me) render();
  }, SENSOR_WAIT_MS);
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) resetPointer();
  else if (started && navigator.wakeLock) navigator.wakeLock.request('screen').catch(() => {});
});
if (!window.isSecureContext) $('httpNote').classList.remove('hidden');
mountSwitcher($('langBox'), { reload: true, compact: true });
paintHearts(false);
paintMap();
paintMode();
if (DEBUG) {
  document.body.classList.add('dbg');
  setInterval(() => { $('debug').textContent = `ori ${oriCount} pad ${usePad} aim ${cur.x.toFixed(2)},${cur.y.toFixed(2)} hearts ${hearts}`; }, 500);
}
window.__spotPhone = { get state() { return state; }, get me() { return me; }, cur, doMark, get hearts() { return hearts; }, get usePad() { return usePad; }, onOrientation, captureBasis };
