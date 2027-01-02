// 좀비 건 컨트롤러. 폰이 총입니다.
// 폰을 화면 쪽으로 겨누면 방향(deviceorientation)을 '중앙 맞추기' 때의 자세 기준으로 바꿔 화면 안의 위치(x, y: 0~1)로 보냅니다.
// 큰 방아쇠는 shoot(누른 순간의 조준 위치와 센서 지연 ago 를 같이 보냄)이며 모든 난이도에서 누를 때마다 한 발씩 쏩니다.
// 저절로 장전되지 않습니다: 장전 버튼을 누르거나, 총구를 아래로 까딱 내렸다 올립니다(모든 난이도, reload.mjs).
// 중앙 맞추기는 따로 하지 않습니다: 폰이 잠깐 가만히 있을 때·준비를 누를 때·경기 시작 직전(3-2-1 끝)에 알아서 잡고, '다시 맞추기'는 선택입니다.
// 폰을 리모컨처럼 눕혀 쥐면 윗부분이, 카메라처럼 세워 쥐면 뒷면이 겨누는 방향입니다(맞추는 순간 자세로 자동 판단).
//
// 공통 모듈:
// - phone-settings: 대기 화면의 난이도 알약(큰 화면이 값의 주인)
// - tutorial: 저절로 시작하지 않고, 대기실의 '튜토리얼 다시 하기' 링크를 눌렀을 때만 좀비 쏘기 한 단계
import { haptics } from '/common/haptics.js';
import { torch } from '/common/torch.js';
import { createPhoneSettings } from '/common/phone-settings.js';
import { createTutorial } from '/common/tutorial.js';
import { requestMotionPermission } from '/common/motion.js';
import { t as tr, lang, mountSwitcher } from '/common/i18n.js';
import '/gun/i18n.js';
import { bindPress } from './trigger.mjs';
import { createDipDetector } from './reload.mjs';

const $ = (id) => document.getElementById(id);
const RD = Math.PI / 180;
// 점수 표기: 지금 언어의 자릿점
const LOCALES = { ko: 'ko-KR', en: 'en-US', ja: 'ja-JP', zh: 'zh-CN' };
const nf = (n) => Number(n).toLocaleString(LOCALES[lang()] || 'en-US');
const params = new URLSearchParams(location.search);
const ROOM = (params.get('room') || '').toUpperCase();
const DEBUG = params.has('debug');
$('room').textContent = ROOM ? tr('방 {code}', { code: ROOM }) : '';

// ---------- 조정 값 (실폰 검증 전이라 바뀔 수 있습니다) ----------
const AIM_MS = 33; // aim 전송 간격, 약 30Hz
const RANGE_X = { easy: 16, normal: 18, hard: 26 }; // 중앙에서 좌우로 이 각도(도)를 돌리면 화면 가장자리(낮을수록 살짝만 돌려도)
const RANGE_Y = { easy: 10, normal: 11, hard: 17 }; // 위아래
const SMOOTH = { easy: 0.42, normal: 0.5, hard: 0.55 }; // 보내기 전 한 번 다듬기(0~1, 클수록 빠르게 따라감, 낮으면 손떨림이 덜함)
const STILL_MS = 400; // 이만큼 가만히 있으면 그 자세를 중앙으로 잡음
const STILL_DEV = 0.0014; // 가만히 있다고 보는 흔들림(1-cos, 약 3도)
const CAL_BACK_MS = 120; // 맞추는 순간의 흔들림을 피해 이만큼 전 값부터 씁니다
const CAL_SPAN_MS = 280;
const SENSOR_WAIT_MS = 3000; // 이 시간 안에 동작 센서 값이 없으면 버튼 모드
const MAG = 12;
const COLORS = { 1: '#ff5a5f', 2: '#3ab4ff', 3: '#ffc93c', 4: '#5ee07a', 5: '#c77dff', 6: '#ff8fd1', 7: '#3ee6d6', 8: '#ff9b3d', 9: '#b6f03c', 10: '#f4f6fa' };
const DIFF_LABEL = { easy: '쉬움', normal: '보통', hard: '어려움' };
const PLAY_URL = (g) => (g === 'baseball' ? '/play/' : `/play/${g}/`);

let token = null;
try { token = localStorage.getItem('pcg-token'); } catch (e) {}
if (!token) {
  token = Math.random().toString(36).slice(2) + Date.now().toString(36);
  try { localStorage.setItem('pcg-token', token); } catch (e) {}
}

const socket = io({ autoConnect: false, transports: ['websocket', 'polling'], tryAllTransports: true });
let assigned = false, away = false, finished = false;
let retryTimer, sensorTimer, debugTimer, wakeLock;
const online = () => !finished && !away && !document.hidden && socket.connected && assigned && displayOn;
// 끊긴 동안 보낸 이벤트는 다시 붙을 때 join 보다 먼저 흘러가 버려지므로, 끊겨 있으면 보내지 않습니다.
function send(event, data, volatile) {
  if (!online()) return false;
  (volatile ? socket.volatile : socket).emit('c2d', { event, data });
  return true;
}
const isTouch = navigator.maxTouchPoints > 0 || 'ontouchstart' in window;
let me = null;
let state = { phase: 'lobby' };
let roster = [];
let mode = 'start'; // start | connecting | msg | wait | cal | play | idle | tut
let gotOri = false;
let fallback = false;
let permDenied = false;
let pendingCal = false;
let pendingGo = false; // 센서 확인 중에 누른 준비(확인이 끝나면 이어서 보냄)
let recenterAtStart = false; // 경기 시작 직전(3-2-1)에 자세를 한 번 더 잡음
let noRoomTries = 0;
let helpOn = false;
let displayOn = true;
let readyList = [];
let readyInfo = null; // 서버의 ready_state { ready, players, away, need }

function show(id) {
  for (const v of document.querySelectorAll('.view')) v.classList.toggle('on', v.id === id);
  $('btnRecal').classList.toggle('hidden', !(id === 'vPlay' && gotOri && !fallback));
}
function message(title, b, btn) {
  helpOn = false;
  mode = 'msg';
  $('msgT').textContent = tr(title);
  $('msgB').textContent = b ? tr(b) : '';
  $('btnMsg').classList.toggle('hidden', !btn);
  if (btn) {
    $('btnMsg').textContent = tr(btn.label);
    $('btnMsg').onclick = btn.onClick;
  }
  show('vMsg');
}
function banner(text) {
  $('banner').textContent = text ? tr(text) : '';
  $('banner').classList.toggle('hidden', !text);
}

// 눌렀는데 안 되는 때: 짧은 안내 한 줄 + 틱 (조용히 무시하지 않습니다)
let toastTimer = null;
function toast(text, ms = 1300) {
  const e = $('toast');
  e.textContent = tr(text);
  e.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => e.classList.add('hidden'), ms);
}
function refuse(text) {
  haptics.tick();
  toast(text);
}

// ---------- 공통: 난이도 알약 · 손맛 ----------
const ps = createPhoneSettings();
ps.attach(socket);
ps.mount($('setBox'));
ps.bindReady($('btnGo'));
ps.onChange(() => paintDiff());
const rangeX = () => ps.pick(RANGE_X);
const rangeY = () => ps.pick(RANGE_Y);
const smooth = () => ps.pick(SMOOTH);
function paintDiff() {
  const d = ps.difficulty();
  for (const id of ['dTag']) {
    const e = $(id);
    e.textContent = DIFF_LABEL[d] || '쉬움';
    e.dataset.d = d;
  }
}

// 큰 화면 색 테두리 번쩍(머리·처치·다침·회복).
function vignette(kind) {
  const f = $('flash');
  f.className = '';
  void f.offsetWidth;
  f.className = `go ${kind}`;
}
// 한 번 당길 때 가운데만 반동을 주고 터치 영역은 그대로 둔다. 빈 총은 짧게 좌우로 걸린다.
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let recoil, ignition;
function triggerKick(dry) {
  if (reducedMotion.matches || !['play', 'wait'].includes(mode)) return;
  const part = mode === 'play' ? $('hammer') : $('btnPractice').querySelector('svg');
  if (!part?.animate) return;
  recoil?.cancel();
  ignition?.cancel();
  recoil = part.animate(dry
    ? { transform: ['translateX(0)', 'translateX(-4px)', 'translateX(3px)', 'translateX(0)'] }
    : [
      { transform: 'translateY(0)' },
      { transform: 'translateY(-10px) scale(.93)', offset: .2 },
      { transform: 'translateY(2px) scale(1.02)', offset: .6 },
      { transform: 'translateY(0)' }
    ], { duration: dry ? 120 : 190, easing: 'ease-out' });
  if (!dry && mode === 'play') ignition = $('chamberFlash').animate({ opacity: [.85, 0] }, 145);
}
function feel(kind) {
  switch (kind) {
    case 'shot': triggerKick(false); torch.pulse(); break;
    case 'empty': triggerKick(true); haptics.tick(); break;
    case 'hit': haptics.play('hit', 0.9); break;
    case 'head': haptics.play('strong', 1, { noFlash: true }); vignette('head'); break;
    case 'kill': haptics.buzz([45, 30, 90], { noFlash: true }); vignette('kill'); break;
    case 'hurt': haptics.buzz([120, 50, 200], { noFlash: true }); vignette('hurt'); break;
    case 'down': haptics.buzz([200, 80, 300], { noFlash: true }); vignette('hurt'); break;
    case 'reload': haptics.buzz([20, 40, 20], { noFlash: true }); break;
    case 'medkit': haptics.buzz([40, 30, 40], { noFlash: true }); vignette('heal'); break;
    case 'cal': haptics.buzz([30, 40, 30], { noFlash: true }); vignette('kill'); break;
    case 'cue': haptics.buzz([35], { noFlash: true }); break;
    case 'win': haptics.buzz([80, 60, 80, 60, 240], { noFlash: true }); vignette('kill'); break;
    default: break;
  }
}

// ---------- 작은 벡터·사원수 계산 ----------
function qFromEuler(x, y, z) {
  // three.js 의 'YXZ' 순서와 같습니다.
  const c1 = Math.cos(x / 2), c2 = Math.cos(y / 2), c3 = Math.cos(z / 2);
  const s1 = Math.sin(x / 2), s2 = Math.sin(y / 2), s3 = Math.sin(z / 2);
  return [s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 - s1 * s2 * c3, c1 * c2 * c3 + s1 * s2 * s3];
}
function qRot(q, v) {
  const [x, y, z, w] = q;
  const ix = w * v[0] + y * v[2] - z * v[1];
  const iy = w * v[1] + z * v[0] - x * v[2];
  const iz = w * v[2] + x * v[1] - y * v[0];
  const iw = -x * v[0] - y * v[1] - z * v[2];
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const r4 = (v) => Math.round(v * 10000) / 10000;

// deviceorientation 값을 세계 좌표(위 = +Y)의 방향으로 바꿉니다. 다른 종목과 같은 변환입니다.
// 이 좌표에서 폰 윗부분 = (0,0,-1), 화면 바깥 = (0,1,0) 입니다.
function deviceVectors(alpha, beta, gamma, angle = 0) {
  const q = qFromEuler(beta * RD, alpha * RD, -gamma * RD);
  // DeviceOrientation is relative to the natural orientation of the phone.
  // The upper edge of a landscape screen is one of the two long edges.
  return { top: qRot(q, [Math.sin(angle * RD), 0, -Math.cos(angle * RD)]), face: qRot(q, [0, 1, 0]) };
}

// ---------- 조준 기준(중앙 맞추기) ----------
let basis = null; // { r, u, f, pitch0, back }
// 겨누는 방향: 눕혀 쥐면 폰 윗부분, 세워 쥐면(카메라처럼) 뒷면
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
  return { x: 0.5 + yaw / (2 * rangeX()), y: 0.5 - pitch / (2 * rangeY()), pitch: Math.asin(clamp(v[1], -1, 1)) / RD };
}

// ---------- 센서 ----------
let ori = null;
const oriBuf = [];
let nextAimAt = 0;
let oriCount = 0;
let lastOriT = 0;
const cur = { x: 0.5, y: 0.5 }; // 지금 조준 위치(보내는 값과 같은 것)
const dip = createDipDetector();
function evTime(e) {
  const n = performance.now();
  const ts = e && e.timeStamp;
  return ts > 0 && Math.abs(n - ts) < 1000 ? ts : n;
}
const streaming = () => online() && basis && (state.phase === 'lobby' || state.phase === 'playing') && me &&
  (mode === 'play' || mode === 'wait' || mode === 'idle' || mode === 'tut');
const screenAngle = () => window.screen?.orientation?.angle ?? window.orientation ?? 0;
let orientation = screenAngle();
function rotated() {
  const next = screenAngle();
  if (next === orientation) return;
  orientation = next;
  resetInput();
  if (!fallback) basis = null;
}
function onOrientation(e) {
  if (finished || away || document.hidden || (e.alpha == null && e.beta == null)) return;
  rotated();
  const t = evTime(e);
  oriCount += 1;
  lastOriT = t;
  ori = deviceVectors(e.alpha || 0, e.beta || 0, e.gamma || 0, orientation);
  oriBuf.push({ t, top: ori.top, face: ori.face });
  while (oriBuf.length && oriBuf[0].t < t - 700) oriBuf.shift();
  if (!gotOri) {
    gotOri = true;
    fallback = false;
    sensorsChanged();
  }
  if (!basis && !fallback) autoBasis(t);
  if (fallback || !basis || basis.fake) return;
  const a = aimOf(basis, ori.top, ori.face);
  cur.x = clamp(cur.x + (a.x - cur.x) * smooth(), -0.1, 1.1);
  cur.y = clamp(cur.y + (a.y - cur.y) * smooth(), -0.1, 1.1);
  // 까딱 장전: a.y 는 중앙 기준이라 아래로 뺀 각도 = (0.5 - y) × 2 × rangeY
  if (online() && !reloadingView && (inGame() || practicing()) && (mode === 'play' || mode === 'wait' || mode === 'tut')) {
    if (dip.push(t, (0.5 - a.y) * 2 * rangeY(), rangeY()) === 'reload') doReload('flick');
  } else dip.reset();
  if (streaming() && t >= nextAimAt) {
    nextAimAt = Math.max(nextAimAt + AIM_MS, t + AIM_MS * 0.4);
    send('aim', { x: r4(clamp(cur.x, 0, 1)), y: r4(clamp(cur.y, 0, 1)) }, true);
  }
}
// 폰이 잠깐 가만히 있으면 그 자세를 중앙으로 잡습니다(따로 '중앙 맞추기'를 시키지 않습니다).
function autoBasis(t) {
  if (!me || oriBuf.length < 6 || oriBuf[0].t > t - STILL_MS * 0.8) return;
  const win = oriBuf.filter((o) => o.t >= t - STILL_MS);
  if (win.length < 6) return;
  const mt = norm(win.reduce((a, o) => add(a, o.top), [0, 0, 0]));
  const mf = norm(win.reduce((a, o) => add(a, o.face), [0, 0, 0]));
  for (const o of win) if (1 - dot(o.top, mt) > STILL_DEV || 1 - dot(o.face, mf) > STILL_DEV) return;
  if (captureBasis(true) && mode === 'wait') render();
}
// ---------- 서버까지 왕복 시간 ----------
const rtts = [];
function measureRtt() {
  if (!socket.connected || away || document.hidden || finished) return;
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
const pingTimer = setInterval(measureRtt, 1500);

// ---------- 사격·장전 ----------
let ammoView = MAG; // 화면에 보이는 탄(발사하면 바로 줄이고, 큰 화면 값이 오면 맞춥니다)
let ammoSync = null;
const reloadHint = () => fallback ? tr('장전 버튼을 눌러요') : tr('아래로 까딱하거나 장전 버튼!');
let lastEmptyAt = -1e9; // 폰이 스스로 '찰칵'을 낸 시각(큰 화면의 같은 알림은 한 번만)
let reloadingView = false;
function inGame() {
  return state.phase === 'playing' && myInfo() && !myInfo().down && state.stage !== 'intro' && state.stage !== 'end';
}
const practicing = () => state.phase === 'lobby' && Boolean(me);
function doShoot() {
  if (!online() || !['play', 'wait', 'tut'].includes(mode)) {
    if (!finished && !away && !document.hidden && me && !online()) refuse('연결이 끊겼어요');
    return;
  }
  const live = inGame();
  if (!(live || practicing())) {
    // 튜토리얼을 결과 화면에서 하면 큰 화면에 연습 좀비가 없으니, 누르는 것만으로 연습합니다.
    if (mode === 'tut' && tutStepId() === 'shoot') {
      feel('shot');
      tut.signal('zhit', { offline: true });
      return;
    }
    const info = myInfo();
    if (info && info.down) refuse('쓰러졌어요');
    else if (state.phase === 'playing' && state.stage === 'intro') refuse('곧 시작해요');
    else if (state.phase === 'playing' && state.stage === 'end') refuse('끝났어요');
    else refuse('지금은 쏠 수 없어요');
    return;
  }
  // 센서는 되는데 아직 중앙을 못 잡았으면 지금 겨눈 곳을 중앙으로
  if (!basis && gotOri && !fallback) captureBasis(true);
  // 장전 중 누른 입력이 늦게 도착해 장전 직후에 한 발 나가지 않게 한다.
  if (reloadingView) {
    refuse('장전 중이에요');
    return;
  }
  const now = performance.now();
  // 패드를 옮기고 바로 눌렀다면 33ms 주기의 직전 전송값이 아니라 손가락 위치로 쏜다.
  const at = fallback ? FAKE : cur;
  if (!send('shoot', {
    x: r4(clamp(at.x, 0, 1)), y: r4(clamp(at.y, 0, 1)), pad: fallback,
    ago: Math.max(0, Math.round(now - (lastOriT || now))), rtt: Math.round(rtt())
  })) {
    refuse('연결이 끊겼어요');
    return;
  }
  if (ammoView <= 0) {
    lastEmptyAt = now;
    shout();
    feel('empty');
    return;
  }
  ammoView -= 1;
  drawAmmo();
  feel('shot');
}
function doReload(how = 'button') {
  if (!['play', 'wait', 'tut'].includes(mode) || !(inGame() || practicing())) return;
  if (!online()) {
    if (how !== 'flick' && !finished && !away && !document.hidden) refuse('연결이 끊겼어요');
    return;
  }
  if (ammoView >= MAG && !reloadingView) {
    // 이미 가득: 눌렀는데 아무 일도 없는 것처럼 보이지 않게
    if (how !== 'flick') refuse('탄이 가득 차 있어요');
    return;
  }
  if (reloadingView) {
    if (how !== 'flick') refuse('장전 중이에요');
    return;
  }
  if (!send('reload', {})) {
    refuse('연결이 끊겼어요');
    return;
  }
  // 큰 화면의 답이 오기 전에도 바로 '장전 중'으로 보입니다.
  reloadingView = true;
  drawAmmo();
  clearTimeout(reloadGuard);
  reloadGuard = setTimeout(() => {
    reloadGuard = null;
    const info = myInfo();
    reloadingView = Boolean(info?.reloading);
    drawAmmo();
  }, (Number(state.reloadMs) || 1000) + 900);
  feel('reload');
}
let reloadGuard = null;
// 빈 총을 당겼을 때: 화면 가운데 '장전!' 을 크게 한 번 띄웁니다.
function shout() {
  const e = $('shout');
  e.classList.remove('go');
  void e.offsetWidth;
  e.classList.add('go');
}
let ammoRl = false;
function drawAmmo() {
  const box = $('ammo');
  if (box.childElementCount !== MAG) {
    box.textContent = '';
    for (let i = 0; i < MAG; i++) {
      const p = document.createElement('i');
      p.style.setProperty('--i', String(i));
      box.appendChild(p);
    }
  }
  // 장전 중: 큰 화면이 알려 준 장전 시간(난이도별) 동안 탄이 하나씩 차오릅니다.
  if (reloadingView !== ammoRl) {
    ammoRl = reloadingView;
    if (reloadingView) $('shout').classList.remove('go');
    else if ($('toast').textContent === tr('장전 중이에요')) {
      clearTimeout(toastTimer);
      $('toast').classList.add('hidden');
    }
    box.style.setProperty('--rl', `${Math.round(clamp(Number(state.reloadMs) || 1000, 200, 3000))}ms`);
    box.classList.toggle('rl', reloadingView);
  }
  [...box.children].forEach((e, i) => e.classList.toggle('on', !reloadingView && i < ammoView));
  const empty = ammoView <= 0 && !reloadingView;
  $('btnReload').classList.toggle('need', ammoView <= 3 && !reloadingView);
  $('btnReload').classList.toggle('busy', reloadingView);
  $('rldT').textContent = reloadingView ? tr('장전 중…') : empty ? tr('장전!') : tr('장전');
  $('practiceAmmo').textContent = ammoView + ' / ' + MAG;
  $('btnPracticeReload').textContent = $('rldT').textContent;
  $('btnPracticeReload').classList.toggle('need', empty);
  $('pads').classList.toggle('empty', empty);
  $('pads').classList.toggle('busy', reloadingView);
  $('btnPractice').classList.toggle('busy', reloadingView);
  $('rounds').classList.toggle('low', ammoView <= 3 && !reloadingView);
  $('roundN').textContent = reloadingView ? '–' : String(ammoView).padStart(2, '0');
  $('trigT').textContent = empty ? tr('탄 없음') : tr('발사');
  $('status').classList.toggle('empty', empty);
  if (empty) $('status').textContent = reloadHint();
  else if (reloadingView) $('status').textContent = tr('장전 중…');
}

// ---------- 자세 맞추기 ----------
function openCal() {
  mode = 'cal';
  $('btnReady').classList.remove('hidden');
  $('btnCalCancel').classList.remove('hidden');
  $('calT').textContent = tr('다시 맞추기');
  $('calB').textContent = tr('화면 가운데를 겨누고 눌러요.');
  show('vCal');
}
// 버튼을 누르는 순간의 흔들림을 피해, 조금 전 값의 평균을 기준으로 삼습니다.
function captureBasis(quiet) {
  const t = performance.now();
  let src = oriBuf.filter((o) => o.t >= t - CAL_BACK_MS - CAL_SPAN_MS && o.t <= t - CAL_BACK_MS);
  if (!src.length) src = oriBuf.filter((o) => o.t >= t - 500);
  if (!src.length && ori) src = [{ top: ori.top, face: ori.face }];
  if (!src.length) return false;
  const top = norm(src.reduce((a, o) => add(a, o.top), [0, 0, 0]));
  const face = norm(src.reduce((a, o) => add(a, o.face), [0, 0, 0]));
  basis = makeBasis(top, face);
  cur.x = 0.5;
  cur.y = 0.5;
  dip.reset();
  nextAimAt = 0;
  announceCal();
  if (!quiet) feel('cal');
  debug(`calibrate back=${basis.back} f=${basis.f.map((x) => x.toFixed(2))} pitch0=${(basis.pitch0 / RD).toFixed(0)}`);
  return true;
}
function announceCal() {
  if (!send('calibrate', {})) pendingCal = true;
}

// ---------- 센서 없는 PC: 끌어서 조준, 버튼으로 발사 ----------
let fakeTimer = null;
const FAKE = { x: 0.5, y: 0.5 };
function startFake() {
  if (fakeTimer || !online()) return;
  if (!basis?.fake) {
    basis = { fake: true };
    announceCal();
  }
  fakeTimer = setInterval(() => {
    if (!streaming()) return;
    const moved = cur.x !== FAKE.x || cur.y !== FAKE.y;
    cur.x = FAKE.x;
    cur.y = FAKE.y;
    send('aim', { x: r4(cur.x), y: r4(cur.y) }, true);
    if (moved) drawPadDot();
  }, AIM_MS);
}
function drawPadDot() {
  const dot = $('padDot');
  dot.style.left = `${FAKE.x * 100}%`;
  dot.style.top = `${FAKE.y * 100}%`;
}
// 끌어서 조준하는 판(대기실·경기 중 #pad, 튜토리얼의 작은 화면에도 씁니다)
let drag = null;
function dragAim(el) {
  const owns = (e) => drag?.el === el && drag.id === e.pointerId;
  const set = (e) => {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    FAKE.x = clamp((e.clientX - r.left) / r.width, 0, 1);
    FAKE.y = clamp((e.clientY - r.top) / r.height, 0, 1);
    drawPadDot();
  };
  el.addEventListener('pointerdown', (e) => {
    if (!fallback || !online() || drag || e.button !== 0) return;
    try { el.setPointerCapture(e.pointerId); } catch {}
    drag = { el, id: e.pointerId };
    set(e);
  });
  el.addEventListener('pointermove', (e) => { if (owns(e)) set(e); });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    el.addEventListener(ev, (e) => { if (owns(e)) drag = null; });
  }
}
dragAim($('pad'));
document.addEventListener('keydown', (e) => {
  if (!fallback || !online()) return;
  if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) doShoot(); }
  else if (e.code === 'KeyR' && !e.repeat) doReload('button');
  else if (e.key === 'ArrowLeft') FAKE.x = clamp(FAKE.x - 0.04, 0, 1);
  else if (e.key === 'ArrowRight') FAKE.x = clamp(FAKE.x + 0.04, 0, 1);
  else if (e.key === 'ArrowUp') FAKE.y = clamp(FAKE.y - 0.04, 0, 1);
  else if (e.key === 'ArrowDown') FAKE.y = clamp(FAKE.y + 0.04, 0, 1);
});

// ================================================================
// 연습(튜토리얼): 저절로 시작하지 않고, 대기실의 '튜토리얼 다시 하기'를 눌렀을 때만 '좀비 쏘기' 한 단계
// ================================================================
const el = (tag, cls, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
};
// 그림(200×160). 공통 튜토리얼 그림과 같은 선 스타일(pcgt-*)을 씁니다.
const PH = '<rect x="-17" y="-31" width="34" height="62" rx="7" class="pcgt-ph"/><rect x="-12.5" y="-24.5" width="25" height="46" rx="3" class="pcgt-scr"/><path d="M-5 -28h10" class="pcgt-spk"/>';
const svgArt = (inner) => `<svg class="pcgt-svg" viewBox="0 0 200 160" aria-hidden="true">${inner}</svg>`;
// 조준점을 좀비에 올리고 엄지로 방아쇠
const ART_SHOOT = () => svgArt(
  '<rect x="40" y="8" width="120" height="74" rx="7" class="pcgt-tv"/><path d="M100 82v8M84 92h32" class="pcgt-tvs"/>' +
  '<g fill="#6f9a63"><circle cx="100" cy="30" r="9"/><rect x="90" y="40" width="20" height="28" rx="6"/><rect x="80" y="42" width="8" height="18" rx="4" transform="rotate(-25 84 42)"/><rect x="112" y="42" width="8" height="18" rx="4" transform="rotate(25 116 42)"/></g>' +
  '<circle cx="100" cy="32" r="12" class="pcgt-arrow"/><path d="M100 16v7M100 41v7M84 32h7M109 32h7" class="pcgt-arrow"/>' +
  '<g opacity="0"><animate attributeName="opacity" values="0;1;0;0" keyTimes="0;.12;.3;1" dur="1.2s" repeatCount="indefinite"/>' +
  '<path d="M100 32l-16 -12M100 32l17 -11M100 32l-18 10M100 32l16 12" stroke="#ffd23a" stroke-width="3" stroke-linecap="round"/><circle cx="100" cy="32" r="6" fill="#fff6c9"/></g>' +
  `<g transform="translate(100 128)">${PH.replace('class="pcgt-scr"', 'class="pcgt-scr" style="opacity:.75"')}</g>` +
  '<circle cx="100" cy="134" r="9" class="pcgt-ring"><animate attributeName="r" values="7;13;7" keyTimes="0;.12;1" dur="1.2s" repeatCount="indefinite"/></circle>' +
  '<rect x="112" y="128" width="30" height="18" rx="8" class="pcgt-hand" transform="rotate(-28 112 128)"><animateTransform attributeName="transform" type="rotate" values="-28 112 128;-36 112 128;-28 112 128" keyTimes="0;.12;1" dur="1.2s" repeatCount="indefinite"/></rect>'
);

const tutStepId = () => {
  const c = tut.current();
  return c ? c.id : null;
};
// 큰 화면을 흉내 낸 작은 화면: 내 조준점이 어디 있는지 보여 주고, 버튼 모드에서는 끌어서 조준합니다.
function miniTv(parent, o = {}) {
  const tv = el('div', `gt-tv${o.small ? ' small' : ''}${fallback ? ' drag' : ''}`,
    '<div class="gt-xh"></div><span class="gt-tvlabel">' + tr(fallback ? '끌어서 조준' : '큰 화면') + '</span>');
  parent.appendChild(tv);
  const xh = tv.querySelector('.gt-xh');
  if (fallback) dragAim(tv);
  let raf = 0;
  const loop = () => {
    raf = requestAnimationFrame(loop);
    xh.style.left = `${(clamp(cur.x, 0, 1) * 100).toFixed(2)}%`;
    xh.style.top = `${(clamp(cur.y, 0, 1) * 100).toFixed(2)}%`;
  };
  loop();
  return {
    el: tv,
    pop() { xh.classList.remove('pop'); void xh.offsetWidth; xh.classList.add('pop'); },
    stop() { cancelAnimationFrame(raf); }
  };
}
function compact(stage) {
  const card = stage.closest('.pcgt-card');
  if (card) card.classList.add('gt-compact');
}
let tutTv = null;
function stageShoot(stage) {
  compact(stage);
  if (!basis && gotOri && !fallback) captureBasis(true);
  const wrap = el('div', 'gt-shoot');
  stage.appendChild(wrap);
  tutTv = miniTv(wrap, { small: true });
  const trig = el('button', 'gt-trig', tr('발사'));
  trig.type = 'button';
  const buttons = el('div', 'gt-buttons');
  const reload = el('button', 'ghost', tr('장전'));
  bindPress(trig, doShoot);
  bindPress(reload, doReload);
  buttons.append(trig, reload);
  wrap.appendChild(buttons);
  return () => { if (tutTv) tutTv.stop(); tutTv = drag = null; };
}
const tut = createTutorial({
  key: 'gun',
  socket,
  title: '처음이라 연습해 봐요',
  steps: [
    { id: 'shoot', title: '좀비 쏘기', body: '겨누고 발사! 탄이 비면 아래로 까딱하거나 장전 버튼', svg: ART_SHOOT, waitFor: 'zhit', count: 2, render: stageShoot }
  ],
  onStep: (i, step) => {
    // 쏘기 단계: 큰 화면에 가까이 서 있는 연습 좀비를 세워 달라고 합니다.
    if (step.id === 'shoot') send('msg', { type: 'gun-target' });
  },
  onDone: () => endTut()
});
tut.link($('tutLink'), {
  before: () => {
    if (state.phase === 'playing' || !me) return false;
    enterTut();
    return true;
  }
});
function enterTut() {
  if (fallback) startFake();
  mode = 'tut';
}
function endTut() {
  if (mode === 'tut') mode = 'idle';
  render();
}

// ---------- 화면 상태 ----------
function myInfo() {
  if (!me || !state || !state.players) return null;
  return state.players[me.slot] || state.players[String(me.slot)] || null;
}
function setChips(list, target) {
  const box = $(target);
  box.textContent = '';
  for (const [k, v, cls] of list) {
    const c = document.createElement('span');
    c.className = `chip${cls ? ` ${cls}` : ''}`;
    if (k) c.append(k);
    if (v != null && v !== '') {
      const b = document.createElement('b');
      b.textContent = v;
      c.append(b);
    }
    box.append(c);
  }
}
let lastResult = null;
let cueText = '';
let cueTimer = null;
// 끌어서 조준하는 판(#fallback)을 지금 화면(경기 중 vPlay, 대기실 vWait)으로 옮깁니다. where = null 이면 숨김.
function placeFallback(where) {
  const f = $('fallback');
  if (where === 'vWait') $('vWait').insertBefore(f, $('tutLink'));
  else if (where === 'vPlay' && f.parentElement !== $('vPlay')) $('vPlay').appendChild(f);
  f.classList.toggle('hidden', !where);
  if (where) requestAnimationFrame(drawPadDot);
}
function showPlay(info) {
  mode = 'play';
  const ended = state.stage === 'end';
  placeFallback(fallback && !ended ? 'vPlay' : null);
  $('flickTip').classList.toggle('hidden', fallback);
  $('fallbackHint').textContent = fallbackReason();
  $('score').textContent = nf(info.score || 0);
  const hp = clamp(Number(info.hp ?? 100), 0, 100);
  $('hpT').textContent = String(hp);
  $('hpFill').style.width = `${hp}%`;
  $('hpBar').classList.toggle('low', hp <= 30 && hp > 0);
  drawAmmo();
  $('downOv').classList.toggle('on', Boolean(info.down) && !ended);
  const outcome = $('outcome');
  outcome.classList.toggle('on', ended);
  if (ended) {
    outcome.classList.toggle('good', Boolean(state.victory));
    const title = state.victory ? tr('작전 성공!') : tr('전멸…');
    if (outcome.textContent !== title) outcome.textContent = title;
    $('shout').classList.remove('go');
    $('toast').classList.add('hidden');
  }
  const st = $('status');
  st.className = 'status';
  const combo = info.mult > 1 ? ` · ${tr('콤보 x{m}', { m: info.mult })}` : info.streak >= 3 ? ` · ${tr('{n}연속', { n: info.streak })}` : '';
  if (ended) st.textContent = tr('웨이브 {w}/{n} · 남은 좀비 {k}', { w: state.wave, n: state.waves, k: state.foes ?? 0 });
  else if (info.down) st.textContent = tr('쓰러졌어요');
  else if (state.stage === 'intro') st.textContent = tr('준비!');
  else if (reloadingView) st.textContent = tr('장전 중…');
  else if (cueText) { st.textContent = tr(cueText); st.classList.add('warn'); }
  else if (state.stage === 'move') st.textContent = tr('{stage} · 이동 중', { stage: state.stageName });
  else st.textContent = tr('웨이브 {w}/{n} · 남은 좀비 {k}', { w: state.wave, n: state.waves, k: state.foes ?? 0 }) + combo;
  if (!ended && ammoView <= 0 && !reloadingView && !info.down) {
    st.className = 'status empty';
    st.textContent = reloadHint();
  }
  show('vPlay');
}
// 누가 준비했고 누가 아직인지(폰에도 보여 줍니다)
function paintReadyRow() {
  const box = $('readyRow');
  const st = readyInfo;
  if (!st || !Array.isArray(st.players) || !st.players.length || state.phase === 'playing') {
    box.classList.add('hidden');
    return;
  }
  const ready = new Set(st.ready || []);
  const away = new Set(st.away || []);
  const waitFor = st.players.filter((s) => !ready.has(s));
  const mine = me && ready.has(me.slot);
  const head = !waitFor.length ? tr('모두 준비 완료!') : mine ? tr('{s} 기다리는 중', { s: waitFor.map((s) => `${s}P`).join('·') }) : tr('준비 {a}/{b}', { a: ready.size, b: st.players.length });
  box.innerHTML = `<span class="rr-h">${head}</span>` + st.players.map((s) =>
    `<span class="rr${ready.has(s) ? ' on' : ''}${away.has(s) ? ' away' : ''}${me && s === me.slot ? ' mine' : ''}" style="--pc:${COLORS[s] || '#fff'}">${s}P${ready.has(s) ? ' ✓' : ''}</span>`).join('');
  box.classList.remove('hidden');
}
function showWait(info) {
  mode = 'wait';
  const phase = state.phase;
  const chips = [];
  if (roster.length) chips.push([tr('참가 {n}명', { n: roster.length })]);
  if (fallback) chips.push([tr('조작'), tr('버튼')]);
  const mineReady = me && readyList.includes(me.slot);
  const go = $('btnGo');
  go.style.display = '';
  go.disabled = false;
  go.classList.remove('waiting', 'ready');
  if (phase === 'over') {
    if (info === 'result' && lastResult) {
      $('waitT').textContent = lastResult.rank === 1 ? tr('1위!') : tr('{r}위', { r: lastResult.rank });
      $('waitB').textContent = tr('{s}점 · 처치 {k} · 헤드샷 {h} · 명중률 {a}%', { s: nf(lastResult.score || 0), k: lastResult.kills || 0, h: lastResult.headshots || 0, a: lastResult.accuracy || 0 });
    } else {
      $('waitT').textContent = state.victory ? tr('작전 성공') : tr('작전 종료');
      $('waitB').textContent = '';
    }
    go.textContent = tr('다시 준비');
  } else if (phase === 'playing') {
    $('waitT').textContent = tr('관전 중');
    $('waitB').textContent = tr('지금 판이 끝나면 함께할 수 있어요.');
    go.style.display = 'none';
  } else {
    $('waitT').textContent = tr('대기실');
    $('waitB').textContent = `${tr('큰 화면에서 시작해요')}\n${fallback ? reloadHint() : tr('장전은 직접: 버튼 또는 아래로 까딱')}`;
    go.textContent = tr('준비');
  }
  if (mineReady && phase !== 'playing') {
    go.innerHTML = `${tr('준비 완료 ✓')}<small>${tr('큰 화면에서 시작해요')}</small>`;
    go.disabled = true;
    go.classList.add('waiting', 'ready');
  }
  setChips(chips, 'waitChips');
  paintReadyRow();
  const canCal = gotOri && !fallback;
  $('btnCalLobby').classList.toggle('hidden', !canCal);
  $('btnCalLobby').textContent = tr('다시 맞추기');
  const canPractice = (gotOri || fallback) && phase === 'lobby';
  $('practicePads').classList.toggle('hidden', !canPractice);
  if (canPractice) drawAmmo();
  // 버튼 모드: 대기실에서도 끌어서 조준하는 판을 연습 사격 아래에 둡니다.
  placeFallback(fallback && phase === 'lobby' ? 'vWait' : null);
  $('fallbackHint').textContent = fallbackReason();
  tut.setLinkVisible(phase !== 'playing');
  show('vWait');
}
function render() {
  if (!me) return;
  if (mode === 'start' || mode === 'connecting' || mode === 'msg') return;
  if (mode === 'cal' || mode === 'tut') return;
  const info = myInfo();
  // 버튼 모드는 기준이 정해져 있어 맞추기 없이 바로 준비 완료입니다.
  if (fallback) startFake();
  if (state.phase === 'playing' && info) {
    // 중앙을 아직 못 잡았으면 지금 겨눈 곳으로 조용히 잡습니다(맞추기 화면 없음).
    if (!basis && gotOri && !fallback) captureBasis(true);
    showPlay(info);
    return;
  }
  showWait(state.phase === 'over' && lastResult ? 'result' : info);
}
function fallbackReason() {
  let why = tr('버튼으로 해요.');
  if (!window.isSecureContext) why = tr('https 아니면 버튼으로 해요.');
  else if (permDenied) why = tr('동작 권한이 없어 버튼으로 해요.');
  return isTouch ? why : `${why} ${tr('(Space 발사 · R 장전 · 방향키)')}`;
}
function sensorsChanged() {
  // 센서가 늦게 살아나면 시험 모드를 멈추고, 진짜 자세로 다시 맞추게 합니다.
  if (!fallback) {
    clearInterval(fakeTimer);
    fakeTimer = null;
    if (basis && basis.fake) basis = null;
  }
  if (helpOn && mode === 'msg' && !fallback) {
    helpOn = false;
    join();
    return;
  }
  render();
  if (pendingGo) pressReady();
}
function sensorHelp() {
  // 쓰는 폰에 맞는 한 줄만 보여 줍니다.
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  message('동작 센서를 쓸 수 없어요',
    ios ? 'Safari를 닫고 QR을 다시 찍어 허용해 주세요.' : '주소창 자물쇠 → 사이트 설정 → 동작 센서 허용',
    { label: '버튼으로 할게요', onClick: () => { fallback = true; join(); } });
  helpOn = true;
}
function keepAwake() {
  if (!navigator.wakeLock || wakeLock || finished || away || document.hidden) return;
  const request = wakeLock = navigator.wakeLock.request('screen');
  const released = () => { if (wakeLock === request) wakeLock = null; };
  request.then(lock => lock.addEventListener('release', released, { once: true })).catch(released);
}
function releaseScreen() {
  wakeLock?.then(lock => lock.release()).catch(() => {});
  wakeLock = null;
}
function resetInput() {
  dip.reset();
  drag = ori = null;
  oriBuf.length = 0;
  lastOriT = nextAimAt = 0;
  for (const reset of presses) reset();
  recoil?.cancel(); ignition?.cancel();
}
function pauseControls() {
  resetInput();
  clearInterval(fakeTimer); fakeTimer = null;
  pendingGo = false;
  torch.release();
  releaseScreen();
}
function finishSession() {
  if (finished) return;
  finished = true;
  pauseControls();
  clearTimeout(reloadGuard); reloadGuard = null;
  clearTimeout(retryTimer); clearTimeout(sensorTimer);
  clearTimeout(cueTimer); clearTimeout(toastTimer);
  clearInterval(pingTimer); clearInterval(debugTimer);
  window.removeEventListener('deviceorientation', onOrientation);
  if (tut.isRunning()) tut.cancel();
  socket.disconnect();
}
function unavailable(title, body) {
  finishSession();
  banner('');
  message(title, body);
}

// ---------- 소켓 ----------
function join() {
  if (finished) return;
  // Sensor help can be dismissed after the server already assigned a seat.
  if (assigned && socket.connected) {
    helpOn = false;
    mode = 'idle';
    render();
    if (pendingGo) pressReady();
    return;
  }
  mode = 'connecting';
  $('msgT').textContent = tr('들어가는 중…');
  $('msgB').textContent = tr('큰 화면과 연결하고 있어요.');
  $('btnMsg').classList.add('hidden');
  show('vMsg');
  if (socket.connected) socket.emit('join', { role: 'controller', room: ROOM, token });
  else socket.connect();
}
socket.on('connect', () => {
  clearTimeout(retryTimer);
  assigned = false;
  rtts.length = 0;
  measureRtt();
  banner('');
  socket.emit('join', { role: 'controller', room: ROOM, token });
});
socket.on('disconnect', () => {
  assigned = false;
  clearTimeout(retryTimer);
  if (finished) return;
  pauseControls();
  if (me) banner('서버 연결이 끊겼어요. 다시 잇는 중…');
});
socket.on('assigned', (p) => {
  if (!p || p.game !== 'gun') {
    const code = encodeURIComponent((p && p.code) || ROOM);
    location.replace(`${PLAY_URL(p && p.game ? p.game : 'baseball')}?room=${code}`);
    return;
  }
  // 재접속 때는 방이 보관한 직전 상태가 먼저 오고, 큰 화면이 선수 목록을
  // 받은 뒤 최신 상태를 한 번 더 보냅니다. 그때 실제 남은 탄으로 맞춥니다.
  ammoSync = p.rejoined && p.slot === me?.slot && myInfo() ? 'cache' : 'display';
  me = p;
  assigned = true;
  clearTimeout(retryTimer);
  noRoomTries = 0;
  document.documentElement.style.setProperty('--c', p.color);
  tut.setColor(p.color);
  haptics.config({ color: p.color });
  $('me').textContent = p.name;
  if (pendingCal && basis) pendingCal = !send('calibrate', {});
  if (mode === 'connecting' || (mode === 'msg' && !helpOn)) mode = 'idle';
  render();
});
socket.on('players', (payload) => {
  roster = payload && Array.isArray(payload.players) ? payload.players : [];
  if (mode === 'wait') render();
});
socket.on('ready_state', (st) => {
  readyInfo = st || null;
  readyList = st && Array.isArray(st.ready) ? st.ready : [];
  if (mode === 'wait') render();
});
socket.on('display_status', ({ connected } = {}) => {
  if (connected && !displayOn) ammoSync = 'display';
  displayOn = Boolean(connected);
  if (!displayOn) pauseControls();
  else {
    keepAwake();
    if (pendingCal && basis) pendingCal = !send('calibrate', {});
  }
  banner(connected ? '' : '큰 화면이 꺼져 있어요. 다시 열리면 이어서 해요.');
  render();
});
socket.on('no_room', () => {
  clearTimeout(retryTimer);
  // 서버가 막 다시 떴으면 큰 화면이 같은 코드로 방을 다시 만들 때까지 잠깐 기다립니다.
  if (noRoomTries++ < 15) {
    message('방에 다시 연결하는 중', '잠시만 기다려 주세요.');
    retryTimer = setTimeout(() => !finished && !assigned && socket.connected && socket.emit('join', { role: 'controller', room: ROOM, token }), 2000);
    return;
  }
  unavailable('방을 찾을 수 없어요', '큰 화면의 QR을 다시 찍어 주세요.');
});
socket.on('room_full', (d) => unavailable(tr('{n}명이 꽉 찼어요', { n: (d && d.max) || 10 }), '빈자리가 생기면 다시 찍어 주세요.'));
socket.on('replaced', () => unavailable('다른 탭에서 열었어요', '마지막으로 연 화면에서 조작해요.'));
socket.on('room_closed', () => unavailable('방이 닫혔어요', '큰 화면의 새 QR을 찍어 주세요.'));
socket.on('room_expired', () => unavailable('방이 닫혔어요', '큰 화면의 새 QR을 찍어 주세요.'));

socket.on('game_state', (s) => {
  const prev = state;
  state = s && typeof s === 'object' ? s : { phase: 'lobby' };
  if (state.phase === 'playing' && prev.phase !== 'playing') {
    lastResult = null;
    readyList = [];
    readyInfo = null;
    // 다시 하기 링크로 연습하던 중에 판이 시작되면 연습을 닫고 경기로
    if (tut.isRunning()) {
      tut.cancel();
      mode = 'idle';
    }
  }
  // 경기 시작 직전(3-2-1)에는 화면을 겨누고 있으니, 3-2-1 이 끝나는 순간의 자세를 중앙으로 한 번 더 잡습니다.
  if (state.phase === 'playing' && state.stage === 'intro') recenterAtStart = true;
  else if (recenterAtStart && state.phase === 'playing') {
    recenterAtStart = false;
    if (gotOri && !fallback && basis && !basis.fake) captureBasis(true);
  } else if (state.phase !== 'playing') recenterAtStart = false;
  const info = myInfo();
  const prevInfo = prev.players && me ? prev.players[me.slot] : null;
  if (state.phase !== prev.phase || info?.down !== prevInfo?.down) resetInput();
  // 발사할 때마다 남은 탄은 줄고 누적 발사 수는 늘어 합은 그대로입니다.
  // 장전을 마친 뒤에만 합이 바뀌므로 늦게 온 사격 전 상태와 구별할 수 있습니다.
  const sameMag = ammoSync !== 'display' && info && prevInfo && state.phase === prev.phase && !info.down && !prevInfo.down &&
    (Number.isFinite(info.shots) && Number.isFinite(prevInfo.shots)
      ? info.shots + info.ammo === prevInfo.shots + prevInfo.ammo
      : info.ammo <= prevInfo.ammo);
  if (info?.reloading || !sameMag) {
    clearTimeout(reloadGuard);
    reloadGuard = null;
  }
  if (info && prevInfo && info.down && !prevInfo.down) feel('down');
  if (info) {
    const ammo = clamp(Number(info.ammo ?? MAG), 0, MAG);
    ammoView = sameMag ? Math.min(ammoView, ammo) : ammo;
    reloadingView = Boolean(info.reloading || reloadGuard);
  }
  ammoSync = ammoSync === 'cache' ? 'display' : null;
  render();
});
// 큰 화면의 알림(웨이브 시작·보스 등): 상태 줄에 잠깐 보여 줍니다.
socket.on('cue', (c) => {
  cueText = c && c.text ? String(c.text) : '';
  clearTimeout(cueTimer);
  cueTimer = setTimeout(() => { cueText = ''; if (mode === 'play') render(); }, 2600);
  feel('cue');
  if (mode === 'play') render();
});
// 큰 화면이 판정한 결과: 맞히면 쏠 때보다 세게, 머리·처치는 더 세게 울립니다.
socket.on('hit', (h) => {
  const kind = h && h.kind;
  if (kind === 'hit' || kind === 'head' || kind === 'kill') {
    feel(kind);
    if (tutTv) tutTv.pop();
    if (mode === 'tut' && tutStepId() === 'shoot') tut.signal('zhit', h);
  } else if (kind === 'hurt') feel('hurt');
  else if (kind === 'empty') { if (performance.now() - lastEmptyAt > 400) feel('empty'); }
  else if (kind === 'reload') feel('reload');
  else if (kind === 'medkit') feel('medkit');
});
socket.on('result', (r) => {
  lastResult = r || null;
  if (r && r.rank === 1) feel('win');
  render();
});

// ---------- 버튼 ----------
torch.mountToggle($('torchBox'));
$('btnStart').addEventListener('click', async () => {
  if (mode !== 'start') return;
  if (!ROOM) return unavailable('방 코드가 없어요', '큰 화면의 QR을 찍어 주세요.');
  mode = 'connecting';
  $('btnStart').disabled = true;
  // iPhone 은 탭 안에서, await 전에 화면 꺼짐 방지와 권한을 함께 요청해야 합니다.
  keepAwake();
  haptics.unlock();
  // 한 번의 탭에서 움직임·방향 허락을 같이 묻습니다(허락창이 없는 폰은 바로 granted).
  const perm = await requestMotionPermission();
  if (finished) return;
  permDenied = perm === 'denied';
  window.addEventListener('deviceorientation', onOrientation);
  // 움직임만 거절돼도 방향 센서가 오면 그대로 합니다(안 오면 아래 대기 뒤에 안내).
  join();
  sensorTimer = setTimeout(() => {
    if (gotOri) return;
    if (isTouch && !DEBUG && window.isSecureContext) {
      fallback = true;
      sensorHelp();
      return;
    }
    fallback = true;
    debug('동작 센서 값이 들어오지 않아 버튼으로 해요');
    sensorsChanged();
  }, SENSOR_WAIT_MS);
});
// 준비: 중앙 맞추기 없이 바로 준비 완료입니다(자세는 알아서 잡음). 센서 확인 중에 누르면 확인이 끝나는 대로 이어서 보냅니다.
function pressReady() {
  keepAwake();
  if (me && readyList.includes(me.slot) && state.phase !== 'playing') { pendingGo = false; return; }
  if (!gotOri && !fallback) {
    pendingGo = true;
    haptics.tick();
    toast('센서 확인 중…', 3200);
    return;
  }
  pendingGo = false;
  if (!basis && gotOri && !fallback) captureBasis(true);
  if (send('start_game', {})) {
    haptics.tick();
    // 서버의 ready_state 가 오기 전에 바로 '준비 완료'로 보여 줍니다.
    if (me && !readyList.includes(me.slot)) readyList = [...readyList, me.slot];
    render();
  } else refuse('연결이 끊겼어요');
}
$('btnGo').addEventListener('click', pressReady);
$('btnCalLobby').addEventListener('click', () => openCal());
$('btnRecal').addEventListener('click', () => {
  // 경기 중: 화면을 안 바꾸고 지금 겨눈 곳을 바로 중앙으로
  if (captureBasis()) {
    const st = $('status');
    st.textContent = tr('조준을 다시 맞췄어요');
  }
});
// 선택: 대기실의 '다시 맞추기'(화면 가운데를 겨누고 누르기)
$('btnReady').addEventListener('click', () => {
  if (!gotOri) {
    $('calB').textContent = tr('센서 값이 없어요. 잠시 뒤 다시 눌러요.');
    return;
  }
  if (!captureBasis()) {
    $('calB').textContent = tr('센서 값이 끊겼어요. 다시 눌러요.');
    return;
  }
  mode = 'idle';
  render();
});
$('btnCalCancel').addEventListener('click', () => {
  mode = 'idle';
  render();
});
const presses = [
  ...['btnTrigger', 'btnPractice'].map(id => bindPress($(id), doShoot)),
  ...['btnReload', 'btnPracticeReload'].map(id => bindPress($(id), doReload))
];
function visibility() {
  if (finished || mode === 'start') return;
  if (document.hidden || away) return pauseControls();
  rotated();
  if (online()) keepAwake();
  render();
}
window.addEventListener('blur', resetInput);
window.addEventListener('orientationchange', rotated);
window.screen?.orientation?.addEventListener?.('change', rotated);
document.addEventListener('visibilitychange', visibility);
window.addEventListener('pagehide', (e) => {
  away = true;
  if (!e.persisted) finishSession(); else visibility();
});
window.addEventListener('pageshow', () => { away = false; visibility(); });

if (!window.isSecureContext) $('httpNote').classList.remove('hidden');
// 언어 고르기: 시작 화면에서만 보입니다.
mountSwitcher($('langBox'), { reload: true, compact: true });
paintDiff();

// ---------- 디버그 (&debug) ----------
function debug(t) {
  if (DEBUG) $('debug').textContent = t;
}
if (DEBUG) {
  document.body.classList.add('dbg');
  let lastO = 0;
  debugTimer = setInterval(() => {
    debug(`ori ${(oriCount - lastO) * 2}Hz rtt ${Math.round(rtt())}ms aim ${cur.x.toFixed(2)},${cur.y.toFixed(2)} ` +
      `basis ${basis ? (basis.fake ? 'fake' : basis.back ? 'back' : 'top') : 'N'} mode ${mode} fallback ${fallback ? 'Y' : 'N'} ` +
      `diff ${ps.difficulty()}`);
    lastO = oriCount;
  }, 500);
}
window.__gunPhone = {
  get state() { return state; }, get mode() { return mode; }, get basis() { return basis; }, get fallback() { return fallback; },
  cur, FAKE, doShoot, doReload, onOrientation, deviceVectors, makeBasis, aimOf, captureBasis, tut, ps, haptics, feel
};
