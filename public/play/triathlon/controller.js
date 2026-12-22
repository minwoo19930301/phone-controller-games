// 철인 3종 폰: 수영은 크게 흔들기(안 되면 쓸기), 말은 양쪽을 눌러 잡고 고삐질(안 되면 손잡이 끌기), 달리기는 두 발 번갈아 누르기.
// 흔들기 판정은 /triathlon/gesture.mjs, 경기 판정은 큰 화면이 합니다. ?debug 로 상태를 봅니다.
import { createShake, createLift } from '/triathlon/gesture.mjs';
import { strokePower, beatQuality, BEAT } from '/triathlon/sim.mjs';
import { createPhoneSettings } from '/common/phone-settings.js';
import { createTutorial } from '/common/tutorial.js';
import { requestMotionPermission } from '/common/motion.js';
import { t, mountSwitcher } from '/common/i18n.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const ROOM = (params.get('room') || '').toUpperCase();
const SENSOR_WAIT_MS = 2000;
mountSwitcher($('langBox'), { reload: true, compact: true });
$('room').textContent = ROOM ? t('방 {code}', { code: ROOM }) : '';

let token = null;
try { token = localStorage.getItem('pcg-token'); } catch (e) {}
if (!token) { token = Math.random().toString(36).slice(2) + Date.now().toString(36); try { localStorage.setItem('pcg-token', token); } catch (e) {} }
const socket = io({ autoConnect: false, transports: ['websocket', 'polling'], tryAllTransports: true });
function send(event, data, volatile) { if (socket.connected) (volatile ? socket.volatile : socket).emit('c2d', { event, data }); }

let me = null, mode = 'start', state = { phase: 'lobby' }, readyList = [], fb = null, last = null, rtt = 80;
let sensor = false, swipeMode = false, noRoom = 0, stage = '';
const ps = createPhoneSettings();
ps.attach(socket);
ps.mount($('setBox'));

// ---------- 화면 ----------
function show(id) { for (const v of ['vStart', 'vMsg', 'vWait', 'vPlay']) $(v).classList.toggle('on', v === id); }
function message(title, body) { mode = 'msg'; $('msgT').textContent = t(title); $('msgB').textContent = t(body); $('horse').classList.remove('on'); show('vMsg'); }
function banner(text) { $('banner').textContent = text ? t(text) : ''; $('banner').classList.toggle('hidden', !text); }
function flash(color) { const f = $('flash'); f.style.background = color; f.animate([{ opacity: 0.45 }, { opacity: 0 }], { duration: 260 }); }
let sayT = 0, sayHold = 0;
function say(text, kind = '', ms = 0) {
  if (!ms && performance.now() < sayHold) return;
  $('say').textContent = text ? t(text) : '';
  $('say').className = `say ${kind}`;
  clearTimeout(sayT);
  if (ms) { sayHold = performance.now() + ms; sayT = setTimeout(() => { $('say').textContent = ''; }, ms); }
}

function render() {
  if (mode === 'start' || mode === 'msg' || mode === 'connecting') return;
  const playing = state.phase === 'playing';
  stage = playing ? (fb ? fb.st : (state.stages && me && state.stages[me.slot]) || 'swim') : '';
  const riding = stage === 'horse';
  $('horse').classList.toggle('on', riding);
  if (riding) layoutHorse();
  if (!playing) {
    show('vWait');
    const mine = me && readyList.includes(me.slot);
    $('btnGo').innerHTML = mine ? `${t('준비 완료 ✓')}<small>${t('큰 화면에서 시작을 눌러요')}</small>` : t(state.phase === 'over' ? '다시 하기' : '준비');
    $('btnGo').disabled = Boolean(mine);
    $('waitT').textContent = state.phase === 'over' && last ? t('{rank}위', { rank: last.rank }) : t('대기실');
    $('waitB').textContent = state.phase === 'over' && last
      ? `${t('{of}명 중', { of: last.of })} · ${last.time ? t('기록 {time}', { time: last.time }) : t('{m}m 남음', { m: last.left })}`
      : t('폰을 크게 저어 수영하고, 말을 몰고, 달려요');
    return;
  }
  show('vPlay');
  const names = { swim: '1. 수영', t1: '갈아타는 중', horse: '2. 말 타기', t2: '갈아타는 중', run: '3. 달리기', done: '골인' };
  $('stName').textContent = t(names[stage] || '');
  $('pSwim').classList.toggle('on', stage === 'swim');
  $('pRun').classList.toggle('on', stage === 'run');
  $('pTrans').classList.toggle('on', stage === 't1' || stage === 't2' || stage === 'done');
  $('turn').className = `turn ${stage === 't1' ? 'side' : stage === 't2' ? 'up' : ''}`; // 폰을 돌려 쥐는 그림
  if (stage === 't1') $('transT').textContent = t('물에서 나와 말에게 가요');
  if (stage === 't2') $('transT').textContent = t('말에서 내려요');
  if (stage === 'done') $('transT').textContent = t('다 들어왔어요. 큰 화면을 봐요');
}

// ---------- 소리(폰) ----------
let actx = null;
function unlockAudio() {
  try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch (e) {}
}
function blip(freq, dur = 0.08, gain = 0.12) {
  if (!actx || actx.state !== 'running') return;
  const o = actx.createOscillator(), g = actx.createGain(), at = actx.currentTime;
  o.type = 'triangle';
  o.frequency.setValueAtTime(freq, at);
  o.frequency.exponentialRampToValueAtTime(freq * 0.5, at + dur);
  g.gain.setValueAtTime(gain, at);
  g.gain.exponentialRampToValueAtTime(0.001, at + dur);
  o.connect(g); g.connect(actx.destination);
  o.start(at); o.stop(at + dur + 0.02);
}

// ---------- 수영 ----------
const swimShake = createShake({ threshold: 4.5 });
let strokeAt = 0, level = 0;
function doStroke(amp, gap) {
  const power = strokePower(amp, gap);
  level = power;
  $('water').style.height = `${8 + power * 84}%`;
  $('pct').textContent = String(Math.round(power * 100));
  if (tut.signal('stroke', { power })) return;
  if (stage !== 'swim') return;
  say(power > 0.6 ? '좋아요' : gap < 0.42 ? '더 천천히, 크게!' : '더 크게!', power > 0.6 ? 'good' : '');
  if (power > 0.45) blip(300 + power * 200, 0.12);
  send('stroke', { a: +amp.toFixed(1), g: Math.round(gap * 1000) });
}
setInterval(() => {
  if (performance.now() - strokeAt > 1100 && level > 0) { level = 0; $('water').style.height = '8%'; $('pct').textContent = '0'; }
}, 200);
// 쓸기: 아래로 한 번 = 한 번 젓기
function swipeCounter(onCycle, axis = () => [0, 1]) {
  let pts = null, ext = 0, start = 0, dir = 0, lastAt = 0;
  return {
    down(e) { pts = e.pointerId; const [ax, ay] = axis(); start = ext = e.clientX * ax + e.clientY * ay; dir = 0; },
    move(e, minPx) {
      if (pts !== e.pointerId) return;
      const [ax, ay] = axis();
      const y = e.clientX * ax + e.clientY * ay;
      if (dir >= 0 && y > ext) { ext = y; dir = 1; }
      else if (dir <= 0 && y < ext) { ext = y; dir = -1; }
      else if (Math.abs(y - ext) > 14) { // 방향이 바뀜
        const len = Math.abs(ext - start);
        if (dir > 0 && len >= minPx) { const now = performance.now() / 1000; onCycle(len, lastAt ? now - lastAt : 1); lastAt = now; }
        start = ext; ext = y; dir = -dir;
      }
    },
    up(e, minPx) {
      if (pts !== e.pointerId) return;
      const len = Math.abs(ext - start);
      if (dir > 0 && len >= minPx) { const now = performance.now() / 1000; onCycle(len, lastAt ? now - lastAt : 1); lastAt = now; }
      pts = null;
    }
  };
}
const swimSwipe = swipeCounter((len, gap) => { strokeAt = performance.now(); doStroke(4 + 18 * Math.min(1, len / ($('pool').clientHeight * 0.65)), gap); });
const pool = $('pool');
pool.addEventListener('pointerdown', (e) => { if (!swipeMode) return; e.preventDefault(); try { pool.setPointerCapture(e.pointerId); } catch (x) {} swimSwipe.down(e); });
pool.addEventListener('pointermove', (e) => swimSwipe.move(e, 40));
for (const ev of ['pointerup', 'pointercancel']) pool.addEventListener(ev, (e) => swimSwipe.up(e, 40));
function setSwipe(on) {
  swipeMode = on;
  $('swimHint').textContent = t(on ? '위아래로 크게 쓸어요' : '폰을 크고 느긋하게 저어요');
  $('btnSwap').textContent = t(on ? '센서 다시 쓰기' : '흔들기 대신 쓸기');
  $('btnSwap').classList.toggle('hidden', on && !sensor);
}
$('btnSwap').addEventListener('click', () => setSwipe(!swipeMode));

// ---------- 말 ----------
const reinShake = createShake({ threshold: 3.5 });
const liftDet = createLift();
const held = { L: new Set(), R: new Set() };
const grips = { L: false, R: false };
const releaseT = { L: 0, R: 0 };
let rot = 0, gammaNow = 0, pull = 0, fenceAt = 0, jumped = false, frantic = 0, pumpAvg = 0, rideCue = null;
function layoutHorse() {
  const h = $('horse');
  const W = window.innerWidth, H = window.innerHeight;
  if (W >= H) rot = 0;
  else if (!grips.L && !grips.R) rot = gammaNow > 30 ? -90 : 90;
  else if (!rot) rot = 90;
  h.style.width = `${rot ? H : W}px`;
  h.style.height = `${rot ? W : H}px`;
  h.style.transform = `translate(-50%, -50%) rotate(${rot}deg)`;
}
addEventListener('resize', () => { if (stage === 'horse' || tutGrip) layoutHorse(); });
let tutGrip = false;
function setGrip(side, on) {
  if (grips[side] === on) return;
  grips[side] = on;
  const el = $(`grip${side}`);
  el.classList.toggle('on', on);
  el.querySelector('small').textContent = t(on ? '잡았어요' : '눌러서 잡기');
  if (tutGrip && grips.L && grips.R) tut.signal('grip', {});
  send('rein', { k: 'grip', l: grips.L ? 1 : 0, r: grips.R ? 1 : 0 });
}
function doPump(amp, gap) {
  pull = 1;
  if (stage !== 'horse' || !grips.L || !grips.R) return;
  send('rein', { k: 'pump', a: +amp.toFixed(1), g: Math.round(gap * 1000), l: 1, r: 1 });
  if (gap < 0.38) frantic = performance.now() + 900;
  else if (beatQuality(gap) > 0.7) { $('horseSay').dataset.good = String(performance.now() + 700); }
}
function doJump(ago = 0) {
  // 울타리 신호가 있을 때만 받습니다(고삐질 흔들림이 점프로 새지 않게)
  const eta = fenceAt ? (fenceAt - performance.now()) / 1000 : null;
  if (stage !== 'horse' || jumped || eta == null || eta > 1.1 || eta < -0.2) return;
  send('rein', { k: 'jump', ago: Math.round(ago + rtt / 2) });
  jumped = true;
  blip(520, 0.2);
  flash('#ffe14a');
}
// 끌기(센서 대신): 두 손잡이를 위아래로. 두 엄지가 따로 세므로 0.25초 안의 것은 한 번으로 합칩니다
let dragAt = 0;
function dragPump(len) {
  if (!swipeMode && sensor) return;
  const now = performance.now();
  if (now - dragAt < 250) return;
  const gap = dragAt ? (now - dragAt) / 1000 : 1;
  dragAt = now;
  doPump(4 + len / 8, gap);
}
const axisNow = () => (rot === 90 ? [-1, 0] : rot === -90 ? [1, 0] : [0, 1]);
for (const side of ['L', 'R']) {
  const el = $(`grip${side}`);
  const sw = swipeCounter((len) => dragPump(len), axisNow);
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try { el.setPointerCapture(e.pointerId); } catch (x) {}
    clearTimeout(releaseT[side]);
    held[side].add(e.pointerId);
    setGrip(side, true);
    sw.down(e);
  });
  el.addEventListener('pointermove', (e) => {
    sw.move(e, 24);
    if ((swipeMode || !sensor) && held[side].has(e.pointerId)) { const [ax, ay] = axisNow(); el.style.setProperty('--pull', `${Math.max(-40, Math.min(40, (e.movementX * ax + e.movementY * ay) * 4))}px`); }
  });
  const up = (e) => {
    if (!held[side].delete(e.pointerId)) return;
    sw.up(e, 24);
    // 잠깐 미끄러진 것은 놓은 것으로 보지 않습니다
    if (!held[side].size) releaseT[side] = setTimeout(() => setGrip(side, false), e.type === 'pointercancel' ? 450 : 180);
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('lostpointercapture', up);
}
$('btnJump').addEventListener('pointerdown', (e) => { e.preventDefault(); doJump(0); });
// 화면에 박자
let beatAt = 0;
function horseFrame(now) {
  requestAnimationFrame(horseFrame);
  if (stage !== 'horse') return;
  if (now - beatAt >= BEAT * 1000) {
    beatAt = now - beatAt > BEAT * 2000 ? now : beatAt + BEAT * 1000;
    const b = $('beat');
    b.classList.remove('tick'); void b.offsetWidth; b.classList.add('tick');
    blip(150, 0.07, 0.16);
  }
  if (!swipeMode && sensor) {
    pull *= 0.92;
    const v = `${Math.sin(pull * Math.PI) * 26}px`;
    $('gripL').style.setProperty('--pull', grips.L ? v : '0px');
    $('gripR').style.setProperty('--pull', grips.R ? v : '0px');
  }
  const el = $('horseSay');
  const eta = fenceAt ? (fenceAt - now) / 1000 : null;
  let text = '', cls = '';
  if (eta != null && eta < -0.5) { fenceAt = 0; jumped = false; }
  if (rideCue && now > rideCue.until) rideCue = null;
  if (eta != null && eta < 1.9 && eta > -0.1 && !jumped) { text = eta < 0.8 ? '지금 들어 올려요!' : '울타리가 와요'; cls = 'alert'; }
  else if (!grips.L || !grips.R) { text = '두 손을 다 잡아요'; cls = 'bad'; }
  else if (rideCue) { text = rideCue.text; cls = rideCue.kind; }
  else if (now < frantic || (fb && fb.stam < 0.25)) { text = '말이 지쳐요'; cls = 'bad'; }
  else if (now < Number(el.dataset.good || 0)) text = '박자 딱!';
  else text = swipeMode || !sensor ? '두 손잡이를 박자에 맞춰 위아래로 밀어요' : '박자에 맞춰 흔들어요';
  const tx = t(text);
  if (el.textContent !== tx) el.textContent = tx;
  el.className = cls;
}
requestAnimationFrame(horseFrame);

// ---------- 달리기 ----------
let nextFoot = 0, lastFootAt = 0;
for (const id of ['footL', 'footR']) {
  const el = $(id);
  const f = Number(el.dataset.f);
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (stage !== 'run') return;
    const now = performance.now();
    if (now - lastFootAt < 45) return; // 두 손가락 동시 누르기는 한 번
    lastFootAt = now;
    if (f !== nextFoot) say('번갈아 눌러야 빨라요', 'bad', 900);
    nextFoot = 1 - f;
    send('tap', { f });
    el.classList.add('hit');
    setTimeout(() => el.classList.remove('hit'), 70);
    $('footL').classList.toggle('next', nextFoot === 0);
    $('footR').classList.toggle('next', nextFoot === 1);
    blip(f ? 190 : 160, 0.04, 0.08);
  });
}

// ---------- 센서 ----------
function onMotion(e) {
  const a = e.accelerationIncludingGravity || e.acceleration;
  if (!a || typeof a.x !== 'number') return;
  if (!sensor) { sensor = true; if (swipeMode) setSwipe(false); }
  if (swipeMode) return;
  const now = performance.now() / 1000;
  if (stage === 'swim' || (tut.isRunning() && !tutGrip)) {
    const s = swimShake.feed(now, a.x, a.y || 0, a.z || 0);
    if (s) { strokeAt = performance.now(); doStroke(s.amp, s.gap); }
  } else if (stage === 'horse') {
    const s = reinShake.feed(now, a.x, a.y || 0, a.z || 0);
    if (s) {
      // 폰을 확 들어 올리는 것도 점프로 봅니다: 평소 고삐질보다 훨씬 센 한 번
      if (pumpAvg && s.amp > Math.max(14, pumpAvg * 1.6)) doJump(80);
      else pumpAvg += (s.amp - pumpAvg) * (pumpAvg ? 0.2 : 1);
      doPump(s.amp, s.gap);
    }
    const r = e.rotationRate;
    if (r && liftDet.feed(now, r.alpha || 0, r.beta || 0, r.gamma || 0)) doJump(60);
  }
}
function onOrient(e) { if (typeof e.gamma === 'number') gammaNow = e.gamma; }

// ---------- 튜토리얼 ----------
const tut = createTutorial({
  key: 'triathlon', socket, title: '처음이라 연습해 봐요',
  steps: [
    { title: '크게 저어 보기', body: '폰을 앞뒤로 크게 흔들어요', svg: 'swing', waitFor: 'stroke', check: (d) => d.power > 0.45 || '더 크게!', okText: '좋아요!',
      render: (box, api) => { const b = document.createElement('button'); b.className = 'primary'; b.textContent = t('젓기'); b.onclick = () => api.ok(); box.appendChild(b); } },
    { title: '양쪽 잡아 보기', body: '화면 양쪽 버튼을 같이 눌러요', svg: 'hold', waitFor: 'grip', okText: '좋아요!',
      render: (box, api) => {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;gap:40px;justify-content:center';
        const on = new Set();
        for (const [k, label] of [['L', '왼쪽 고삐'], ['R', '오른쪽 고삐']]) {
          const b = document.createElement('button');
          b.className = 'primary';
          b.style.cssText = 'width:42%;min-height:90px;padding:8px;font-size:16px;touch-action:none';
          b.textContent = t(label);
          b.onpointerdown = () => { on.add(k); if (on.size === 2) api.ok(); };
          b.onpointerup = b.onpointercancel = () => on.delete(k);
          row.appendChild(b);
        }
        box.appendChild(row);
      } }
  ]
});
tut.link($('tutLink'), { before: () => Boolean(me) && state.phase !== 'playing' });

// ---------- 시작 · 연결 ----------
function keepAwake() { navigator.wakeLock?.request('screen').catch(() => {}); }
document.addEventListener('visibilitychange', () => { if (!document.hidden && mode !== 'start') keepAwake(); });
function join() {
  mode = 'connecting';
  $('msgT').textContent = t('들어가는 중…');
  $('msgB').textContent = t('큰 화면과 연결하고 있어요.');
  show('vMsg');
  if (socket.connected) socket.emit('join', { role: 'controller', room: ROOM, token });
  else socket.connect();
}
$('btnStart').addEventListener('click', async () => {
  if (mode !== 'start') return;
  mode = 'connecting';
  keepAwake();
  unlockAudio();
  const perm = await requestMotionPermission();
  if (perm !== 'denied') { addEventListener('devicemotion', onMotion); addEventListener('deviceorientation', onOrient); }
  if (!ROOM) { message('방 코드가 없어요', '큰 화면의 QR을 찍어 주세요.'); return; }
  join();
  setTimeout(() => { if (!sensor) setSwipe(true); }, SENSOR_WAIT_MS);
});
$('btnGo').addEventListener('click', () => {
  keepAwake(); unlockAudio();
  if (!me || readyList.includes(me.slot)) return;
  send('start_game', {});
  readyList.push(me.slot);
  render();
});
socket.on('connect', () => { banner(''); if (mode !== 'start') socket.emit('join', { role: 'controller', room: ROOM, token }); });
socket.on('disconnect', () => { if (me) banner('서버 연결이 끊겼어요. 다시 잇는 중…'); });
socket.on('assigned', (p) => {
  if (!p || p.game !== 'triathlon') { location.replace(`${p && p.game && p.game !== 'baseball' ? `/play/${p.game}/` : '/play/'}?room=${encodeURIComponent((p && p.code) || ROOM)}`); return; }
  me = p;
  noRoom = 0;
  document.documentElement.style.setProperty('--c', p.color);
  tut.setColor(p.color);
  $('me').textContent = p.name;
  mode = 'in';
  send('calibrate', {});
  send('rein', { k: 'grip', l: grips.L ? 1 : 0, r: grips.R ? 1 : 0 });
  render();
});
socket.on('players', (p) => { const mine = me && p.players.find((x) => x.slot === me.slot); if (mine) $('me').textContent = mine.name; });
socket.on('ready_state', (st) => { readyList = (st && st.ready) || []; if (me) $('readyRow').textContent = st && st.need > 1 ? t('준비 {a}/{b}', { a: st.ready.length, b: st.need }) : ''; render(); });
socket.on('display_status', ({ connected } = {}) => { banner(connected ? '' : '큰 화면이 꺼져 있어요. 다시 열리면 이어서 해요.'); });
socket.on('no_room', () => {
  if (noRoom++ < 15) { message('방에 다시 연결하는 중', '잠시만 기다려 주세요.'); setTimeout(() => socket.connected && socket.emit('join', { role: 'controller', room: ROOM, token }), 2000); return; }
  message('방을 찾을 수 없어요', '큰 화면의 QR을 다시 찍어 주세요.');
});
socket.on('room_full', () => message('10명이 꽉 찼어요', '빈자리가 생기면 다시 찍어 주세요.'));
socket.on('replaced', () => message('다른 탭에서 열었어요', '마지막으로 연 화면에서 조작해요.'));
socket.on('room_closed', () => message('방이 닫혔어요', '큰 화면의 새 QR을 찍어 주세요.'));
socket.on('game_state', (s) => {
  const prev = state;
  state = s || { phase: 'lobby' };
  if (state.phase === 'playing' && prev.phase !== 'playing') {
    last = null; readyList = []; fb = null; nextFoot = 0; fenceAt = 0;
    if (tut.isRunning()) tut.cancel();
    say('곧 출발해요', '', 2500);
  }
  if (state.phase !== 'playing') fb = null;
  tut.setLinkVisible(state.phase !== 'playing');
  render();
});
socket.on('fb', (d) => {
  if (state.phase !== 'playing') return;
  const changed = !fb || fb.st !== d.st;
  fb = d;
  $('rank').innerHTML = `${d.rank}<small>/${d.of}</small>`;
  $('hRank').textContent = t('{rank}위', { rank: d.rank });
  $('prog').style.width = $('hProg').style.width = `${d.p * 100}%`;
  if (d.cd) say(String(d.cd), '', 500);
  if (d.st === 'swim') $('glide').style.opacity = d.glide > 0.4 ? '1' : '0';
  if (d.st === 'horse') {
    $('kmh').textContent = String(Math.round(d.v * 3.6));
    $('stam').style.width = `${d.stam * 100}%`;
    $('stamRow').classList.toggle('low', d.stam < 0.3);
    if (d.fence == null) { fenceAt = 0; jumped = false; }
    else if (!jumped && d.fence > 0) fenceAt = performance.now() + d.fence * 1000 - rtt / 2;
  }
  if (d.st === 'run') {
    $('breath').style.width = `${d.stam * 100}%`;
    $('breathRow').classList.toggle('low', d.stam < 0.3);
    say(d.stam < 0.25 ? '숨이 차요. 막판에 몰아쳐요' : '번갈아 빨리 눌러요', d.stam < 0.25 ? 'bad' : '');
  }
  if (d.st === 'swim' && !d.cd && performance.now() - strokeAt > 1500) say('');
  if (changed) {
    if (d.st === 'horse') { flash('#c98a4a'); liftDet.reset(); reinShake.reset(); beatAt = performance.now(); pumpAvg = 0; rideCue = null; }
    if (d.st === 'run') { flash('#c0472f'); $('footL').classList.add('next'); }
    render();
  }
});
socket.on('cue', (d) => {
  if (!d || !d.text) return;
  if ((d.st || stage) === 'horse') rideCue = { text: d.text, kind: d.kind || '', until: performance.now() + 1600 }; // 말 화면은 say 를 덮습니다
  else say(d.text, d.kind || '', 2200);
  if (d.kind === 'bad') { flash('#ff4030'); blip(120, 0.3, 0.2); }
  else blip(660, 0.15);
});
socket.on('result', (d) => { last = d; render(); });
setInterval(() => { if (socket.connected) { const t0 = performance.now(); socket.timeout(2000).emit('ping_rtt', t0, (err) => { if (!err) rtt = rtt * 0.7 + (performance.now() - t0) * 0.3; }); } }, 3000);

window.__triathlonPhone = { get state() { return state; }, get mode() { return mode; }, get sensor() { return sensor; }, get stage() { return stage; }, get grips() { return grips; }, get fb() { return fb; }, socket, tut, setSwipe };
