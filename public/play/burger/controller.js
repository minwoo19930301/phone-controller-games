// 버거 크루 컨트롤러. 폰 화면 전체가 조이스틱입니다.
// - 엄지가 닿은 곳에 스틱이 나타나고, 끄는 만큼 큰 화면의 내 일꾼이 걷습니다. 집기·내리기·돈 줍기는 가까이 가면 저절로 됩니다.
// - 보내는 것: move {x, y}(-1..1, 오른쪽 +x, 위 +y, 0.01 단위, volatile). 엄지가 데드존(0.12)을 처음 벗어나는 순간 한 번, 그 뒤
//   손가락이 닿아 있는 동안 50 ms 마다(값이 같아도) 보냅니다. 데드존과 "60 % 에서 최고 속도" 곡선은 큰 화면(sim)이 적용하고,
//   폰은 끈 거리 / 52 px 를 그대로(길이 1 이하로 잘라) 보냅니다.
//   stop {} 은 잡은 손가락을 뗄 때, pointercancel, 창이 포커스를 잃을 때, 다시 연결돼 첫 상태를 받을 때 보냅니다.
//   stop {hidden: true} 은 화면이 꺼지거나 다른 앱으로 갈 때(visibilitychange hidden, pagehide) 보냅니다 → 큰 화면이 자동으로 돌립니다.
//   calibrate {} 는 자리를 받을 때, start_game {} 은 준비 버튼.
// - 받는 것: game_state(놀이 중 p[내 자리] = { k, n, load, c, h, auto }, shift, wallet, t, len, closing), cue {text, vars, kind}, result, haptic.
// - 진동은 큰 화면이 보내는 haptic 만 씁니다(집기·내리기 tick, 돈 good, 구매 success, 가득·잘못 warn). 폰이 따로 울리지 않습니다.
// - 시험: ?debug 이면 아래쪽에 보낸 횟수·값이 보입니다. window.__burgerPhone 으로 상태를 볼 수 있습니다. ?tut=1 이면 튜토리얼이 저절로 뜹니다.
import { mountKitchen } from '/burger/kitchen-ui.js';
import { haptics } from '/common/haptics.js';
import { createPhoneSettings } from '/common/phone-settings.js';
import { createTutorial } from '/common/tutorial.js';
import { t, mountSwitcher, lang } from '/common/i18n.js';

const $ = (id) => document.getElementById(id);
// 번역 모듈이 이 페이지 사전(/play/burger/i18n.js)보다 먼저 한 번 훑으면서 정적 글자를 '번역 없음'으로 기억해 두고 다시 보지 않습니다
// (/common/i18n.js 의 일찍 부팅 문제, 볼링 폰 시작 화면도 같음). 그래서 한글 글자 마디를 새 마디로 바꿔 다시 번역되게 합니다.
// 사전이 있는 언어(en·ja·zh)에서는 Google 번역 위젯이 사전 번역을 다시 옮겨 망가뜨리므로(중국어에서 '방 {code}' 가 엉뚱한 말이 되는 등, 볼링 폰도 같음)
// 위젯만 이 페이지를 건너뛰게 합니다(class notranslate 는 위젯만 보고, 사전 번역은 translate="no" 만 봅니다). 그 밖의 언어는 위젯에 맡깁니다.
if (['en', 'ja', 'zh'].includes(lang())) { document.documentElement.classList.add('notranslate'); document.body.classList.add('notranslate'); }
if (lang() !== 'ko') {
  const tw = document.createTreeWalker(document.body, 4);
  const nodes = [];
  for (let n = tw.nextNode(); n; n = tw.nextNode()) if (/[가-힣]/.test(n.nodeValue) && !(n.parentElement && n.parentElement.closest('script,style'))) nodes.push(n);
  for (const n of nodes) n.replaceWith(document.createTextNode(n.nodeValue));
}
document.title = t('버거 크루 컨트롤러');
mountSwitcher($('langBox'), { reload: true, compact: true });
const params = new URLSearchParams(location.search);
const ROOM = (params.get('room') || '').toUpperCase();
const DEBUG = params.has('debug');
$('room').textContent = ROOM ? t('방 {code}', { code: ROOM }) : '';

// ---------- 조정 값 (실폰 검증 전이라 바뀔 수 있습니다) ----------
const TRAVEL = 52; // 손잡이가 움직이는 거리(px). 이만큼 끌면 값이 1
const BASE_R = 68; // 바닥 고리 반지름(136 px 의 반). 고리 가운데는 화면 가장자리에서 이만큼 떨어뜨립니다
const DEAD = 0.12; // 첫 move 를 보내는 문턱(큰 화면의 데드존과 같음)
const FULL = 0.6; // 이 비율에서 최고 속도(큰 화면 곡선과 같음). 폰은 손잡이를 1.08 배로 키우는 데만 씁니다
const SEND_MS = 50; // move 간격(20 Hz)
const CUE_MS = 2400; // 알림 한 줄 보이는 시간
const AUTO_CLEAR_MS = 1500; // 끌고 나서 이 시간 동안은 '자동' 줄을 숨깁니다(화면이 아직 auto 를 보내는 사이)
const BACK_BANNER_MS = 1500;
const COLORS = { 1: '#ff5a5f', 2: '#3ab4ff', 3: '#ffc93c', 4: '#5ee07a', 5: '#c77dff', 6: '#ff8fd1', 7: '#3ee6d6', 8: '#ff9b3d' };
const PLAY_URL = (g) => (g === 'baseball' ? '/play/' : `/play/${g}/`);
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const r2 = (v) => Math.round(v * 100) / 100;

// ---------- 소켓 ----------
let token = null;
try { token = localStorage.getItem('pcg-token'); } catch (e) { /* 저장소 막힘 */ }
if (!token) {
  token = Math.random().toString(36).slice(2) + Date.now().toString(36);
  try { localStorage.setItem('pcg-token', token); } catch (e) { /* 저장소 막힘 */ }
}
const socket = io({ autoConnect: false, transports: ['websocket', 'polling'], tryAllTransports: true });
const sent = { move: 0, stop: 0, hiddenStop: 0, lastMove: null, lastStop: null };
function send(event, data, volatile) {
  if (!socket.connected) return false;
  if (state.phase === 'playing' && (event === 'move' || event === 'stop' || event === 'kitchen')) {
    data = { ...data, shift: state.shift };
  }
  (volatile ? socket.volatile : socket).emit('c2d', { event, data });
  return true;
}

let me = null;
let displayConnected = true;
let awaitingState = false;
let state = { phase: 'lobby' };
let mode = 'start'; // start | connecting | msg | wait | play | tut
let readyList = [], readyInfo = null, roster = [];
let lastResult = null;
let lastDragAt = -1e9;

function show(id) {
  for (const v of document.querySelectorAll('.view')) v.classList.toggle('on', v.id === id);
  document.body.classList.toggle('playing', id === 'vPlay');
}
function message(title, body, btn) {
  mode = 'msg';
  resetControls();
  $('msgT').textContent = title; $('msgB').textContent = body || '';
  $('btnMsg').classList.toggle('hidden', !btn);
  if (btn) { $('btnMsg').textContent = btn.label; $('btnMsg').onclick = btn.onClick; }
  show('vMsg');
}
let bannerText = '';
function banner(text) { bannerText = text || ''; $('banner').textContent = bannerText; $('banner').classList.toggle('hidden', !bannerText); }
function flash(color) {
  const f = $('flash');
  f.style.background = `radial-gradient(circle, transparent 40%, ${color || 'var(--c)'})`;
  f.className = ''; void f.offsetWidth; f.className = 'go';
}
let cueTimer = 0;
function cue(text, kind) {
  const el = $('cue');
  el.textContent = text;
  el.className = `cue on ${kind || ''}`;
  placeCue();
  clearTimeout(cueTimer);
  cueTimer = setTimeout(() => { el.className = `cue ${kind || ''}`; }, CUE_MS);
}
// 놀이 중에는 위 카드 바로 아래, 대기실에서는 머리줄 아래
function placeCue() {
  const el = $('cue');
  if (mode === 'play' && !landscape()) {
    const r = $('card').getBoundingClientRect();
    el.style.top = `${Math.round(r.bottom + 66)}px`;
  } else el.style.top = '';
}
const landscape = () => innerWidth > innerHeight;

// ---------- 공통 모듈 ----------
const ps = createPhoneSettings();
ps.attach(socket);
ps.mount($('setBox'));
ps.bindReady($('btnGo'));
haptics.listen(socket, { slot: () => me && me.slot });

// ---------- 스틱 ----------
// 손가락 하나가 스틱을 잡습니다(pointerId). 다른 손가락은 무시하되 위치는 기억했다가, 잡은 손가락이 먼저 떨어지면
// 그 손가락 밑으로 고리를 옮겨 이어 갑니다(stop 없이).
const safe = (() => {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
  document.body.appendChild(probe);
  return () => { const cs = getComputedStyle(probe); return { t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0 }; };
})();
const stick = (() => {
  const layer = $('stick'), baseEl = $('stickBase'), knobEl = $('stickKnob');
  let owner = null; // 스틱을 잡은 pointerId
  const others = new Map(); // 다른 손가락 pointerId → {x, y}
  let bx = 0, by = 0; // 고리 가운데(화면 px)
  let px = 0, py = 0; // 잡은 손가락 위치
  let vx = 0, vy = 0; // 보내는 값(-1..1, 위가 +)
  let live = false; // 이번 끌기에서 move 를 보내기 시작했는지
  let timer = 0;
  let surfaceEl = null;
  let onMove = null; // 지금 판이 정한 추가 동작(튜토리얼 신호 등)
  const rateLog = []; // 최근 move 보낸 시각(디버그·시험용)

  function limits() {
    const s = safe();
    const w = innerWidth, h = innerHeight;
    return { x0: Math.min(w / 2, BASE_R + s.l), x1: Math.max(w / 2, w - BASE_R - s.r), y0: Math.min(h / 2, BASE_R + s.t), y1: Math.max(h / 2, h - BASE_R - s.b) };
  }
  // 고리 가운데를 허용 범위 안으로(모든 가장자리에서 68 px + 안전 영역). 가장자리 가까이 닿은 손가락은 고리가 안쪽에 놓이고, 그 차이만큼 바로 가장자리 쪽으로 기웁니다(명세 8.1 그대로).
  function clampBase() {
    const L = limits();
    bx = clamp(bx, L.x0, L.x1); by = clamp(by, L.y0, L.y1);
  }
  function compute() {
    let dx = px - bx, dy = py - by;
    const d = Math.hypot(dx, dy);
    if (d > TRAVEL) { // 따라오는 고리: 엄지가 끝을 넘으면 고리가 끌려와 엄지는 늘 끝에 있음 → 반대로 끌면 바로 반대로
      bx += (dx / d) * (d - TRAVEL); by += (dy / d) * (d - TRAVEL);
      clampBase();
      dx = px - bx; dy = py - by;
    }
    let x = dx / TRAVEL, y = -dy / TRAVEL;
    const m = Math.hypot(x, y);
    if (m > 1) { x /= m; y /= m; } // 가장자리에 막힌 고리 때문에 1 을 넘을 수 있어 자릅니다
    vx = r2(x); vy = r2(y);
  }
  function draw() {
    const m = Math.hypot(vx, vy);
    baseEl.style.setProperty('--heading', `${Math.atan2(vx, vy)}rad`);
    baseEl.style.setProperty('--pressure', String(Math.min(1, m / FULL)));
    baseEl.style.transform = `translate3d(${bx - BASE_R}px, ${by - BASE_R}px, 0)`;
    knobEl.style.transform = `translate3d(${bx + vx * TRAVEL - 31}px, ${by - vy * TRAVEL - 31}px, 0) scale(${m >= FULL ? 1.08 : 1})`;
  }
  function sendMove() {
    const data = { x: vx, y: vy };
    if (send('move', data, true)) {
      sent.move++; sent.lastMove = data;
      const now = performance.now(); rateLog.push(now); while (rateLog.length && now - rateLog[0] > 1000) rateLog.shift();
    }
    lastDragAt = performance.now();
    if (tut.isRunning()) tut.signal('move', data);
    if (onMove) onMove(data);
  }
  function update() {
    compute(); draw();
    if (!live && Math.hypot(vx, vy) >= DEAD) {
      live = true;
      sendMove(); // 데드존을 벗어나는 순간 바로 한 번
      timer = setInterval(sendMove, SEND_MS);
      if (mode === 'play') renderPlay();
    }
  }
  function start(e, el, extra) {
    if (!me || awaitingState || !socket.connected || !displayConnected) return;
    if (owner !== null) { others.set(e.pointerId, { x: e.clientX, y: e.clientY }); return; }
    owner = e.pointerId; surfaceEl = el; onMove = extra || null;
    try { el.setPointerCapture(e.pointerId); } catch (x) { /* 가짜 포인터 등 */ }
    px = e.clientX; py = e.clientY; bx = px; by = py; clampBase();
    live = false; vx = vy = 0;
    update();
    layer.classList.add('on');
    if (!wakeLock) keepAwake(); // 화면 켜 두기가 풀려 있을 때만 다시 잡음
  }
  function move(e) {
    if (e.pointerId === owner) { px = e.clientX; py = e.clientY; update(); return; }
    if (others.has(e.pointerId)) others.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }
  function release(e) {
    if (others.has(e.pointerId)) { others.delete(e.pointerId); return; }
    if (e.pointerId !== owner) return;
    if (others.size && e.type !== 'pointercancel') {
      // 다른 손가락이 남아 있으면 그 손가락으로 넘겨 이어 갑니다(stop 없이)
      const [id, p] = others.entries().next().value;
      others.delete(id);
      owner = id; px = p.x; py = p.y; bx = px; by = py; clampBase();
      try { surfaceEl && surfaceEl.setPointerCapture(id); } catch (x) { /* 무시 */ }
      compute(); draw();
      return;
    }
    end();
  }
  // 끝: 손가락 정리, stop 한 번
  function end(hidden, force = false) {
    const had = owner !== null || live;
    clearInterval(timer); timer = 0;
    owner = null; others.clear(); live = false; vx = vy = 0; onMove = null;
    layer.classList.remove('on');
    if (hidden) { if (send('stop', { hidden: true })) { sent.stop++; sent.hiddenStop++; sent.lastStop = { hidden: true }; } return; }
    if ((had || force) && send('stop', {})) { sent.stop++; sent.lastStop = {}; }
  }
  function bind(el, extra) {
    el.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse' && e.button !== 0) return; start(e, el, extra); });
    el.addEventListener('lostpointercapture', (e) => { if (e.pointerId === owner && !document.hidden) { /* pointerup 이 먼저 오면 이미 끝남 */ release(e); } });
    // 손가락을 오래 대고 있어도 돋보기·메뉴·당겨서 새로고침이 뜨지 않게
    for (const ev of ['touchstart', 'touchmove']) el.addEventListener(ev, (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  addEventListener('pointermove', move, { passive: true });
  addEventListener('pointerup', release, { passive: true });
  addEventListener('pointercancel', release, { passive: true });
  return {
    bind, end, start,
    get active() { return owner !== null; }, get live() { return live; }, get v() { return { x: vx, y: vy }; },
    get base() { return { x: bx, y: by }; }, get rate() { return rateLog.length; }, get others() { return others.size; }
  };
})();
stick.bind($('surface'));
stick.bind($('practice'));

// ---------- 튜토리얼 (원할 때만, 한 단계) ----------
function stageDrag(stage) {
  const pad = document.createElement('div');
  pad.className = 'gt-pad';
  pad.textContent = t('여기를 끌어 보세요');
  stage.appendChild(pad);
  stick.bind(pad);
  return () => stick.end();
}
const tut = createTutorial({
  key: 'burger',
  socket,
  title: '처음이라 연습해 봐요',
  steps: [
    { id: 'move', title: '끌어서 움직여요', body: '엄지를 대고 가고 싶은 쪽으로', svg: 'swipe', waitFor: 'move', hint: '끌어 보세요', okText: '좋아요!', render: stageDrag }
  ],
  onDone: () => { if (mode === 'tut') mode = 'wait'; render(); }
});
tut.link($('tutLink'), { before: () => { if (state.phase === 'playing' || !me) return false; mode = 'tut'; return true; } });
// ?tut=1 일 때만 처음 자리를 받은 뒤 한 번 저절로 띄웁니다
let tutAuto = tut.firstTime();
function maybeAutoTutorial() {
  if (!tutAuto || !me || state.phase === 'playing' || tut.isRunning()) return;
  tutAuto = false; mode = 'tut'; tut.run();
}

// ---------- 놀이 화면 ----------
const ICON = {
  patty: '<svg viewBox="0 0 40 40" aria-hidden="true"><ellipse cx="20" cy="24" rx="16" ry="8" fill="#4a2a1c"/><ellipse cx="20" cy="21" rx="16" ry="8" fill="#6b3a26"/><path d="M10 20q10 4 20 0" stroke="#8a4a2c" stroke-width="2" fill="none"/></svg>',
  burger: '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M6 27h28v3a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4z" fill="#f0c27f"/><rect x="5" y="21" width="30" height="6" rx="3" fill="#6b3a26"/><path d="M4 20h32l-3 3H7z" fill="#f7c52b"/><path d="M5 18h30l-2 2H7z" fill="#7dba3c"/><path d="M6 17q14-16 28 0z" fill="#e0a458"/><circle cx="15" cy="12" r="1" fill="#f7e8c8"/><circle cx="21" cy="10" r="1" fill="#f7e8c8"/><circle cx="26" cy="13" r="1" fill="#f7e8c8"/></svg>',
  none: '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M6 26Q8 11 20 11T34 26" fill="#a1bab4"/><path d="M9 24Q12 14 19 14M20 10V7M17 7H23" fill="none" stroke="#e2ebe9" stroke-width="2.6" stroke-linecap="round"/><path d="M2 28H38L33 33H7Z" fill="#6b8f8b"/><path d="M2 28H38" stroke="#cfe0dd" stroke-width="2"/></svg>'
};
const ui = { wallet: null, walletShown: 0, clockCls: '', k: undefined, c: 0, n: -1, full: null, hint: null, hintTimer: 0, auto: null };
function setText(id, s) { const e = $(id); if (e.textContent !== s) e.textContent = s; }
function bump(id) { const e = $(id); e.classList.remove('bump'); void e.offsetWidth; e.classList.add('bump'); }
// 지갑 숫자는 0.25 초 동안 굴려 올립니다
let rollRaf = 0;
function rollWallet(to) {
  if (ui.wallet === null) { ui.wallet = to; ui.walletShown = to; setText('wallet', String(to)); return; }
  if (to === ui.wallet) return;
  const from = ui.walletShown, t0 = performance.now();
  ui.wallet = to;
  cancelAnimationFrame(rollRaf);
  const stepRoll = (now) => {
    const k = Math.min(1, (now - t0) / 250);
    ui.walletShown = Math.round(from + (to - from) * k);
    setText('wallet', String(ui.walletShown));
    if (k < 1) rollRaf = requestAnimationFrame(stepRoll);
  };
  rollRaf = requestAnimationFrame(stepRoll);
}
function fmtClock(sec) { const s = Math.max(0, Math.ceil(sec)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
function paintStack(k, n, c) {
  const box = $('stack');
  if (box.childElementCount !== c) { box.textContent = ''; for (let i = 0; i < c; i++) box.appendChild(document.createElement('i')); }
  [...box.children].forEach((el, i) => { el.className = i < n && k ? `f ${k}` : ''; });
}
const paintKitchen = mountKitchen($('kitchenPhone'), (action, load) => {
  if (state.phase === 'playing' && me && !awaitingState && displayConnected) send('kitchen', { action, load });
});
function resetControls(hidden = false, force = false) {
  stick.end(hidden, force);
  paintKitchen(null); // 버리기 길게 누르기도 함께 취소합니다.
}
function renderPlay() {
  const s = state || {};
  const p = (s.p && me && (s.p[me.slot] || s.p[String(me.slot)])) || null;
  paintKitchen(s.kitchen, p?.n || 0, p?.load);
  // 지갑·시계
  rollWallet(Math.max(0, Math.round(Number(s.wallet) || 0)));
  const len = Number(s.len) || 0, tt = Number(s.t) || 0;
  const closing = Boolean(s.closing);
  const left = len - tt;
  const cls = closing ? 'clock closing' : (len && left <= 30 ? 'clock late' : 'clock');
  if (ui.clockCls !== cls) { $('clock').className = cls; ui.clockCls = cls; }
  setText('clockT', len ? fmtClock(left) : '0:00');
  $('clockT').classList.toggle('hidden', closing);
  $('clockL').classList.toggle('hidden', !closing);
  // 들고 있는 것
  const k = p && (p.k === 'patty' || p.k === 'burger') ? p.k : null;
  const c = clamp(Math.round(Number(p && p.c) || 4), 1, 12);
  const n = clamp(Math.round(Number(p && p.n) || 0), 0, c);
  if (k !== ui.k || c !== ui.c || n !== ui.n) {
    paintStack(k, n, c);
    if (k !== ui.k) $('carryIcon').innerHTML = ICON[k || 'none'];
    setText('carryN', `${n}/${c}`);
    if (ui.n >= 0 && n !== ui.n) bump('carry');
    ui.k = k; ui.c = c; ui.n = n;
  }
  const full = n >= c && n > 0;
  if (full !== ui.full) { $('carry').classList.toggle('full', full); ui.full = full; }
  setText('carryFull', t(full ? '가득' : k === 'burger' ? '버거' : k === 'patty' ? '패티' : '내 쟁반'));
  // 안내 한 줄(큰 화면이 우선순위·1.5초 유지를 정해 보냄). 자동이면 '끌면 다시 내가 움직여요' 를 덧붙이고, 끌자마자 둘 다 숨깁니다.
  const now = performance.now();
  const autoOn = Boolean(p && p.auto) && now - lastDragAt > AUTO_CLEAR_MS;
  let h = p ? (typeof p.h === 'string' ? p.h : '') : '끌어서 움직여요';
  if (p && p.auto && !autoOn && h === '자동으로 일하는 중이에요') h = '';
  if (h !== ui.hint) {
    ui.hint = h;
    const el = $('hint');
    el.classList.add('fade');
    clearTimeout(ui.hintTimer);
    ui.hintTimer = setTimeout(() => { setText('hintT', ui.hint ? t(ui.hint) : ''); el.classList.remove('fade'); }, 140);
  }
  if (autoOn !== ui.auto) { $('hintS').classList.toggle('hidden', !autoOn); ui.auto = autoOn; }
}
function showPlay() {
  if (mode !== 'play') { mode = 'play'; show('vPlay'); placeCue(); }
  renderPlay();
}

// ---------- 대기실·결과 ----------
const STAR = '<svg viewBox="0 0 24 24"><path d="M12 2.5l2.9 6 6.6.8-4.9 4.6 1.3 6.6L12 17.2l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z"/></svg>';
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function chip(k, v) { const c = el('span', 'chip'); c.append(k); const b = document.createElement('b'); b.textContent = v; c.append(b); return c; }
function paintReadyRow() {
  const box = $('readyRow');
  const st = readyInfo;
  if (!st || !Array.isArray(st.players) || !st.players.length || state.phase === 'playing') { box.classList.add('hidden'); return; }
  const ready = new Set(st.ready || []);
  const away = new Set(st.away || []);
  const waitFor = st.players.filter((s) => !ready.has(s));
  const mine = me && ready.has(me.slot);
  const head = !waitFor.length ? t('모두 준비 완료!') : mine ? t('{names} 기다리는 중', { names: waitFor.map((s) => `${s}P`).join('·') }) : t('준비 {a}/{b}', { a: ready.size, b: st.players.length });
  box.textContent = '';
  box.append(el('span', 'rr-h', head));
  for (const s of st.players) {
    const r = el('span', `rr${ready.has(s) ? ' on' : ''}${away.has(s) ? ' away' : ''}${me && s === me.slot ? ' mine' : ''}`, `${s}P${ready.has(s) ? ' ✓' : ''}`);
    r.style.setProperty('--pc', COLORS[s] || '#fff');
    box.append(r);
  }
  box.classList.remove('hidden');
}
// 내 결과: result 이벤트, 없으면(다시 붙은 폰) game_state.results[내 자리]
function myResult() {
  const rs = state && state.results;
  return rs && me ? rs[me.slot] || null : lastResult;
}
function paintResult() {
  const r = state.phase === 'over' ? myResult() : null;
  $('res').classList.toggle('hidden', !r);
  if (!r) return;
  const stars = clamp(Math.round(Number(r.stars) || 0), 0, 3);
  $('resStars').innerHTML = [0, 1, 2].map((i) => `<span class="${i < stars ? 'on' : ''}">${STAR}</span>`).join('');
  setText('resTitle', r.title ? t(r.title) : '');
  const row = $('resRow'); row.textContent = '';
  if (r.sales != null) row.append(chip(t('매출'), String(r.sales)));
  const mine = r.mine || {};
  if (mine.served != null) row.append(chip(t('내가 나른 버거'), String(mine.served)));
  if (mine.counter != null && mine.counter > 0) row.append(chip(t('받은 손님'), String(mine.counter)));
  // 이어서 영업: 다음 날로 안 넘어가는 돈 한 줄(큰 화면과 같은 원문)
  if (r.note) setText('waitB', t(r.note, r.noteVars || {}));
}
function showWait() {
  if (mode !== 'wait') { mode = 'wait'; show('vWait'); stick.end(); }
  const over = state.phase === 'over';
  const mineReady = me && readyList.includes(me.slot);
  const go = $('btnGo');
  go.disabled = false; go.classList.remove('ready');
  setText('waitT', over ? t('영업 끝!') : t('대기실'));
  setText('waitB', over ? '' : t('큰 화면에서 시작하면 바로 들어가요'));
  if (mineReady) { go.innerHTML = ''; go.append(t('준비 완료 ✓'), el('small', '', t('큰 화면에서 시작해요'))); go.disabled = true; go.classList.add('ready'); }
  else go.textContent = over ? t('다시 준비') : t('준비');
  const box = $('waitChips'); box.textContent = '';
  if (roster.length) box.append(chip(t('참가 인원'), t('{n}명', { n: roster.length })));
  box.append(chip(t('조작'), t('끌기')));
  $('practice').classList.toggle('hidden', over); // 결과 화면에서는 연습 칸을 빼서 준비 버튼이 밀리지 않게
  paintResult();
  paintReadyRow();
  tut.setLinkVisible(true);
}
function render() {
  if (!me) return;
  if (mode === 'start' || mode === 'connecting' || mode === 'msg' || mode === 'tut') return;
  if (state.phase === 'playing') { showPlay(); return; }
  showWait();
}
let wakeLock = null; // 화면 켜 두기(풀리면 null)
function keepAwake() {
  if (!navigator.wakeLock || document.hidden || wakeLock) return;
  navigator.wakeLock.request('screen').then((l) => { wakeLock = l; l.addEventListener('release', () => { wakeLock = null; }); }).catch(() => {});
}

// ---------- 소켓 이벤트 ----------
function join() {
  mode = 'connecting';
  $('msgT').textContent = '들어가는 중…'; $('msgB').textContent = '큰 화면과 연결하고 있어요.'; $('btnMsg').classList.add('hidden');
  show('vMsg');
  if (socket.connected) socket.emit('join', { role: 'controller', room: ROOM, token });
  else socket.connect();
}
let noRoomTries = 0;
socket.on('connect', () => { if (bannerText === t('서버 연결이 끊겼어요. 다시 잇는 중…')) banner(''); socket.emit('join', { role: 'controller', room: ROOM, token }); });
socket.on('disconnect', () => {
  awaitingState = true;
  resetControls();
  if (me) banner(t('서버 연결이 끊겼어요. 다시 잇는 중…'));
});
socket.on('assigned', (p) => {
  if (!p || p.game !== 'burger') { location.replace(`${PLAY_URL(p && p.game ? p.game : 'baseball')}?room=${encodeURIComponent((p && p.code) || ROOM)}`); return; }
  awaitingState = true;
  resetControls();
  lastResult = null; lastDragAt = -1e9;
  me = p; noRoomTries = 0;
  document.documentElement.style.setProperty('--c', p.color || COLORS[p.slot] || '#f2b33d');
  tut.setColor(p.color);
  haptics.config({ color: p.color });
  $('me').textContent = p.name || `${p.slot}P`;
  if (mode === 'connecting' || mode === 'msg') mode = 'idle';
  send('calibrate', {});
  setTimeout(maybeAutoTutorial, 400);
  render();
});
socket.on('players', (pl) => { roster = pl && Array.isArray(pl.players) ? pl.players : []; if (mode === 'wait') render(); });
socket.on('ready_state', (st) => { readyInfo = st || null; readyList = st && Array.isArray(st.ready) ? st.ready : []; if (mode === 'wait') render(); });
socket.on('display_status', ({ connected } = {}) => {
  if (displayConnected !== !!connected) { awaitingState = true; resetControls(); }
  displayConnected = !!connected;
  banner(connected ? '' : t('큰 화면이 꺼져 있어요. 다시 열리면 이어서 해요.')); render();
});
socket.on('no_room', () => {
  if (noRoomTries++ < 15) { message('방에 다시 연결하는 중', '잠시만 기다려 주세요.'); setTimeout(() => socket.connected && socket.emit('join', { role: 'controller', room: ROOM, token }), 2000); return; }
  message('방을 찾을 수 없어요', '큰 화면의 QR을 다시 찍어 주세요.');
});
socket.on('room_full', () => message('8명이 꽉 찼어요', '빈자리가 생기면 다시 찍어 주세요.'));
socket.on('replaced', () => message('다른 탭에서 열었어요', '마지막으로 연 화면에서 조작해요.'));
socket.on('room_closed', () => message('방이 닫혔어요', '큰 화면의 새 QR을 찍어 주세요.'));
socket.on('game_state', (s) => {
  const prev = state;
  state = s && typeof s === 'object' ? s : { phase: 'lobby' };
  const opening = state.phase === 'playing' && (prev.phase !== 'playing' || prev.shift !== state.shift);
  // 새 탭이 자리를 넘겨받으면 첫 상태를 받은 뒤에야 어느 영업의 스틱을 멈출지 압니다.
  if (awaitingState || opening || (state.phase !== 'playing' && prev.phase === 'playing')) {
    resetControls(document.hidden, awaitingState);
    awaitingState = false;
  }
  if (opening) {
    lastResult = null; readyList = []; readyInfo = null;
    if (tut.isRunning()) { tut.cancel(); mode = 'idle'; }
    ui.n = -1; ui.hint = null; ui.wallet = null;
  }
  render();
});
socket.on('cue', (c) => {
  if (!c || typeof c.text !== 'string') return;
  cue(t(c.text, c.vars && typeof c.vars === 'object' ? c.vars : undefined), c.kind);
  if (c.kind === 'buy') flash('rgba(94,224,122,.45)');
});
socket.on('result', (r) => { lastResult = r && typeof r === 'object' ? r : null; render(); });

// ---------- 버튼 ----------
// 뒤로 가기 막기: 시작 탭에서 기록을 하나 쌓아 두고, 뒤로 가기가 오면 다시 쌓습니다(안드로이드 가장자리 밀기 포함).
let backTrap = false;
function trapBack() {
  if (backTrap) return;
  backTrap = true;
  try { history.pushState({ pcg: 1 }, ''); } catch (e) { /* 무시 */ }
  addEventListener('popstate', () => {
    try { history.pushState({ pcg: 1 }, ''); } catch (e) { /* 무시 */ }
    stick.end();
    cue(t('뒤로 가기는 막아 뒀어요'), 'warn');
    clearTimeout(cueTimer); cueTimer = setTimeout(() => { $('cue').className = 'cue'; }, BACK_BANNER_MS);
  });
}
$('btnStart').addEventListener('click', () => {
  if (mode !== 'start') return;
  mode = 'connecting'; $('btnStart').disabled = true;
  keepAwake(); haptics.unlock(); trapBack();
  if (!ROOM) { message('방 코드가 없어요', '큰 화면의 QR을 찍어 주세요.'); return; }
  join();
});
$('btnGo').addEventListener('click', () => {
  keepAwake();
  if (!me) return;
  if (readyList.includes(me.slot) && state.phase !== 'playing') return;
  if (send('start_game', {})) {
    haptics.tick();
    if (!readyList.includes(me.slot)) readyList = [...readyList, me.slot];
    render();
  }
});

// ---------- 화면 꺼짐·다른 앱·회전 ----------
// 화면이 꺼지거나 다른 앱으로 가면 pointerup 이 안 올 수 있어 여기서 끊고 stop {hidden} 을 보냅니다(큰 화면이 자동으로 돌림).
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { resetControls(true); return; }
  if (mode !== 'start') keepAwake();
  render();
});
addEventListener('pagehide', () => resetControls(true));
addEventListener('blur', () => { if (stick.active) stick.end(); });
// 돌리면 좌표가 바뀌므로 잡고 있던 스틱을 놓습니다(다시 대면 새로 시작)
const onRotate = () => { resetControls(); placeCue(); };
if (screen.orientation && screen.orientation.addEventListener) screen.orientation.addEventListener('change', onRotate);
else addEventListener('orientationchange', onRotate);
addEventListener('resize', () => { placeCue(); });

if (DEBUG) {
  document.body.classList.add('dbg');
  setInterval(() => {
    const v = stick.v;
    $('debug').textContent = `mode ${mode} phase ${state.phase} slot ${me ? me.slot : '-'} | move ${sent.move} (${stick.rate}/s) stop ${sent.stop} hid ${sent.hiddenStop} | v ${v.x},${v.y} live ${stick.live ? 'Y' : 'N'} others ${stick.others}`;
  }, 300);
}
window.__burgerPhone = {
  get state() { return state; }, get mode() { return mode; }, get me() { return me; }, get sent() { return sent; },
  stick, tut, ps, haptics, send, socket, render
};
