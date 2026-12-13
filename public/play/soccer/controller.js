// 동네 축구 컨트롤러. 왼쪽 빈 곳을 눌러 끌면 스틱(뜨는 스틱), 오른쪽에 슛(꾹 누르면 세게)·패스·대시·태클·슬라이딩.
// 센서는 쓰지 않습니다. 스틱은 화면 기준(오른쪽으로 끌면 큰 화면에서도 오른쪽)이라 팀이 바뀌어도 같습니다.
// 폰 → 큰 화면: move {x,y,s}(약 25Hz, 볼라타일), stop(뗌, 반드시 전달), pass/tackle/slide {x,y}, charge(슛 누름), shoot {power}(뗌), sprint {on}, pick {team,pos}
import { haptics } from '/common/haptics.js';
import { createPhoneSettings } from '/common/phone-settings.js';
import { t as T, mountSwitcher } from '/common/i18n.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const ROOM = (params.get('room') || '').toUpperCase();
const DEBUG = params.has('debug');
$('room').textContent = ROOM ? T('방 {code}', { code: ROOM }) : '';
mountSwitcher($('langBox'), { reload: true, compact: true });

// ---------- 조정 값 (실폰 검증 전이라 바뀔 수 있습니다) ----------
const STICK_R = 56; // 스틱이 움직이는 반지름(px)
const DEAD = 0.14; // 이보다 작게 끌면 멈춘 것으로 봄
const MOVE_MS = 40; // 스틱 값을 보내는 간격(약 25Hz)
const CHARGE_FULL_MS = 850; // 슛을 이만큼 누르면 최대 힘(큰 화면과 같은 값)
const SHOOT_MIN = 0.3; // 톡 건드린 슛의 힘
const COLORS = { 1: '#ff5a5f', 2: '#3ab4ff', 3: '#ffc93c', 4: '#5ee07a', 5: '#c77dff', 6: '#ff8fd1', 7: '#3ee6d6', 8: '#ff9b3d', 9: '#b6f03c', 10: '#f4f6fa', 11: '#88a5ff', 12: '#ff965f' };
const TEAM_NAME = ['새벽별', '노을'];
const TEAM_COLOR = ['#2f6fe8', '#ff7a2e'];
const ROLE_NAME = { GK: '골키퍼', DF: '수비', MF: '중원', FW: '공격' };
const PLAY_URL = (g) => (g === 'baseball' ? '/play/' : `/play/${g}/`);
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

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
let me = null;
let state = { phase: 'lobby' };
let stateAt = 0;
let roster = [];
let mode = 'start'; // start | connecting | msg | wait | play
let readyList = [];
let readyInfo = null;
let lastResult = null;
let noRoomTries = 0;
let calSent = false;
let pending = {}; // 방금 누른 선택(서버가 되돌려 주기 전에 먼저 칠함)

function show(id) { for (const v of document.querySelectorAll('.view')) v.classList.toggle('on', v.id === id); }
function message(t, b, btn) {
  mode = 'msg';
  $('msgT').textContent = t;
  $('msgB').textContent = b || '';
  $('btnMsg').classList.toggle('hidden', !btn);
  if (btn) { $('btnMsg').textContent = btn.label; $('btnMsg').onclick = btn.onClick; }
  show('vMsg');
}
function banner(text) {
  $('banner').textContent = text || '';
  $('banner').classList.toggle('hidden', !text);
}

const ps = createPhoneSettings();
ps.attach(socket);
ps.mount($('setBox'));
ps.bindReady($('btnGo'));
haptics.listen(socket, { slot: () => me && me.slot });
function vignette() { const f = $('flash'); f.className = ''; void f.offsetWidth; f.className = 'go'; }

// ================================================================
// 조작: 스틱 · 단추
// ================================================================
const pad = $('pad');
let stick = null; // { id, cx, cy, x, y }
let sprint = false;
let sendTimer = null;
function setKnob(dx, dy) {
  $('stickKnob').style.transform = `translate(${dx}px, ${dy}px)`;
}
function stickVec() {
  if (!stick) return { x: 0, y: 0 };
  let dx = stick.x - stick.cx, dy = stick.y - stick.cy;
  const d = Math.hypot(dx, dy);
  if (d > STICK_R) { dx = (dx / d) * STICK_R; dy = (dy / d) * STICK_R; }
  const m = Math.hypot(dx, dy) / STICK_R;
  setKnob(dx, dy);
  if (m < DEAD) return { x: 0, y: 0 };
  // 끝까지 밀지 않아도 거의 최고 속도가 나게 곡선을 살짝 올림
  const k = Math.min(1, m * 1.25) / m;
  return { x: (dx / STICK_R) * k, y: (dy / STICK_R) * k };
}
function sendMove() {
  if (!stick) return;
  const v = stickVec();
  send('move', { x: +v.x.toFixed(3), y: +v.y.toFixed(3), s: sprint }, true);
}
pad.addEventListener('pointerdown', (e) => {
  if (stick) return;
  e.preventDefault();
  haptics.unlock();
  const r = pad.getBoundingClientRect();
  stick = { id: e.pointerId, cx: e.clientX, cy: e.clientY, x: e.clientX, y: e.clientY };
  try { pad.setPointerCapture(e.pointerId); } catch (err) {}
  const base = $('stickBase');
  base.style.display = 'block';
  base.style.left = `${e.clientX - r.left}px`;
  base.style.top = `${e.clientY - r.top}px`;
  $('padHint').style.display = 'none';
  setKnob(0, 0);
  sendMove();
  clearInterval(sendTimer);
  sendTimer = setInterval(sendMove, MOVE_MS);
});
pad.addEventListener('pointermove', (e) => {
  if (!stick || e.pointerId !== stick.id) return;
  stick.x = e.clientX;
  stick.y = e.clientY;
});
function endStick(e) {
  if (!stick || (e && e.pointerId !== stick.id)) return;
  stick = null;
  clearInterval(sendTimer);
  $('stickBase').style.display = 'none';
  $('padHint').style.display = '';
  send('stop', {});
}
pad.addEventListener('pointerup', endStick);
pad.addEventListener('pointercancel', endStick);

// 방향은 마지막 move 패킷과 상관없이 누른 순간의 스틱에서 구합니다.
const actions = [
  { event: 'pass', button: $('btPass') },
  { event: 'tackle', button: $('btTackle'), duration: .9 },
  { event: 'slide', button: $('btSlide'), duration: 1.8 }
];
function paintDefense() {
  if (mode !== 'play') return;
  const seat = mySeat();
  if (!seat) return;
  const elapsed = state.sim === 'live' ? (performance.now() - stateAt) / 1000 : 0;
  for (const { event, button, duration } of actions) {
    if (!duration) continue;
    const remaining = Math.max(0, (seat[event + 'Cd'] || 0) - elapsed);
    const blocked = remaining > 0 || seat.hasBall || state.ballTeam === seat.team;
    button.setAttribute('aria-disabled', String(blocked));
    button.classList.toggle('cooling', remaining > 0);
    if (remaining > 0) {
      button.querySelector('.timer').textContent = (Math.ceil(remaining * 10) / 10).toFixed(1) + 's';
      button.style.setProperty('--remain', Math.min(1, remaining / duration));
    }
  }
}
// 서버가 알려 준 남은 시간 사이를 보간합니다.
setInterval(paintDefense, 75);
for (const { event, button } of actions) {
  button.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (button.getAttribute('aria-disabled') === 'true') return;
    const v = stickVec();
    button.setPointerCapture(e.pointerId);
    button.classList.add('on');
    haptics.tick();
    send(event, { x: +v.x.toFixed(3), y: +v.y.toFixed(3) });
  });
  button.addEventListener('lostpointercapture', () => button.classList.remove('on'));
}
// 슛(꾹 누르면 세게)
let shootT0 = 0, shootRaf = 0, shootId = null;
function paintShoot() {
  if (!shootT0) return;
  const f = clamp((performance.now() - shootT0) / CHARGE_FULL_MS, 0, 1);
  $('shootFill').style.height = `${f * 100}%`;
  if (f < 1) shootRaf = requestAnimationFrame(paintShoot);
  else if (mode === 'play') haptics.play('great', 1, { noFlash: true, silent: true });
}
$('btShoot').addEventListener('pointerdown', (e) => {
  if (shootT0) return;
  e.preventDefault();
  shootId = e.pointerId;
  try { $('btShoot').setPointerCapture(e.pointerId); } catch (err) {}
  $('btShoot').classList.add('on');
  shootT0 = performance.now();
  haptics.tick();
  send('charge', {});
  paintShoot();
});
function releaseShoot(e) {
  if (!shootT0 || (e && e.pointerId !== shootId)) return;
  const held = performance.now() - shootT0;
  shootT0 = 0;
  cancelAnimationFrame(shootRaf);
  $('shootFill').style.height = '0';
  $('btShoot').classList.remove('on');
  const power = clamp(held / CHARGE_FULL_MS, SHOOT_MIN, 1);
  // 큰 화면은 공 속도를 세기로 보내므로, 확인 신호를 거를 때는 최댓값을 쓰고 진동 길이만 누른 시간에 맞춥니다.
  haptics.play('shot', 1, { pattern: [Math.round(12 + 38 * power)], noTorch: true, noFlash: true, silent: true });
  send('shoot', { power: +power.toFixed(3) });
}
$('btShoot').addEventListener('pointerup', releaseShoot);
$('btShoot').addEventListener('pointercancel', releaseShoot);
// 대시(누르고 있는 동안)
let runId = null;
$('btRun').addEventListener('pointerdown', (e) => {
  if (runId !== null) return;
  e.preventDefault();
  runId = e.pointerId;
  try { $('btRun').setPointerCapture(e.pointerId); } catch (err) {}
  $('btRun').classList.add('on');
  sprint = true;
  haptics.tick();
  send('sprint', { on: true });
});
function endRun(e) {
  if (runId === null || (e && e.pointerId !== runId)) return;
  runId = null;
  sprint = false;
  $('btRun').classList.remove('on');
  send('sprint', { on: false });
}
$('btRun').addEventListener('pointerup', endRun);
$('btRun').addEventListener('pointercancel', endRun);
// 화면을 벗어나거나 숨겨지면 손을 뗀 것으로
document.addEventListener('visibilitychange', () => { if (document.hidden) { endStick(null); endRun(null); releaseShoot(null); } });

// ================================================================
// 화면
// ================================================================
const mySeat = () => (me && state.seats ? state.seats[me.slot] : null);
const myPlan = () => (me && state.plan ? state.plan[me.slot] : null);
function setChips(list) {
  const box = $('waitChips');
  box.innerHTML = '';
  for (const [k, v] of list) { const c = document.createElement('div'); c.className = 'chip'; c.innerHTML = `${k}<b>${v}</b>`; box.appendChild(c); }
}
function paintReadyRow() {
  const box = $('readyRow');
  const st = readyInfo;
  if (!st || !Array.isArray(st.players) || !st.players.length || state.phase === 'playing') { box.classList.add('hidden'); return; }
  const ready = new Set(st.ready || []);
  const away = new Set(st.away || []);
  const waitFor = st.players.filter((s) => !ready.has(s));
  const mine = me && ready.has(me.slot);
  const head = !waitFor.length ? T('모두 준비 완료!') : mine ? T('{names} 기다리는 중', { names: waitFor.map((s) => `${s}P`).join('·') }) : T('준비 {a}/{b}', { a: ready.size, b: st.players.length });
  box.innerHTML = `<span class="rr-h">${head}</span>` + st.players.map((s) =>
    `<span class="rr${ready.has(s) ? ' on' : ''}${away.has(s) ? ' away' : ''}${me && s === me.slot ? ' mine' : ''}" style="--pc:${COLORS[s] || '#fff'}">${s}P${ready.has(s) ? ' ✓' : ''}</span>`).join('');
  box.classList.remove('hidden');
}
function paintPicker() {
  const plan = state.plan || {};
  const cnt = [0, 0];
  for (const v of Object.values(plan)) cnt[v.team]++;
  $('pkA').textContent = T('{n}명', { n: cnt[0] });
  $('pkB').textContent = T('{n}명', { n: cnt[1] });
  const pf = (me && state.prefs && state.prefs[me.slot]) || { team: 'auto', pos: 'auto' };
  const curT = pending.team || pf.team || 'auto';
  const curP = pending.pos || pf.pos || 'auto';
  for (const b of document.querySelectorAll('#pickTeam .pk')) b.classList.toggle('on', b.dataset.t === curT);
  for (const b of document.querySelectorAll('#pickPos .pk')) b.classList.toggle('on', b.dataset.p === curP);
  const mp = myPlan();
  $('pickNote').innerHTML = mp ? T('내 자리 {team} · {role}', { team: `<b>${T(TEAM_NAME[mp.team])}</b>`, role: `<b>${T(ROLE_NAME[mp.role])}</b>` }) : '';
}
function paintTeamTag() {
  const t = $('teamTag');
  const seat = mySeat();
  const mp = myPlan();
  const team = seat ? seat.team : mp ? mp.team : null;
  if (team == null) { t.classList.add('hidden'); document.documentElement.style.setProperty('--team', '#2f6fe8'); return; }
  t.classList.remove('hidden');
  t.textContent = T(TEAM_NAME[team]);
  document.documentElement.style.setProperty('--team', TEAM_COLOR[team]);
}
function showWait() {
  if (mode === 'play') { endStick(null); endRun(null); releaseShoot(null); }
  mode = 'wait';
  const phase = state.phase;
  const mineReady = me && readyList.includes(me.slot);
  const go = $('btnGo');
  go.style.display = '';
  go.disabled = false;
  go.classList.remove('waiting', 'ready');
  const inMatch = phase === 'playing';
  if (phase === 'over') {
    if (lastResult) {
      $('waitT').textContent = T(lastResult.text);
      $('waitB').textContent = `${lastResult.score ? `${lastResult.score[0]} : ${lastResult.score[1]}` : ''}${lastResult.goals ? `\n${T('내 골 {n}', { n: lastResult.goals })}` : ''}`;
    } else { $('waitT').textContent = T('경기 끝'); $('waitB').textContent = ''; }
    go.innerHTML = T('준비');
  } else if (inMatch) {
    $('waitT').textContent = T('구경 중');
    $('waitB').textContent = T('경기가 끝나면 같이 해요');
    go.style.display = 'none';
  } else {
    $('waitT').textContent = T('대기실');
    $('waitB').textContent = T('팀과 포지션은 자동으로 배정돼요. 직접 골라도 돼요.');
    go.innerHTML = T('준비');
  }
  if (mineReady && !inMatch) {
    go.innerHTML = `${T('준비 완료')} ✓<small>${T('다른 사람을 기다려요')}</small>`;
    go.disabled = true;
    go.classList.add('waiting', 'ready');
  }
  const chips = [];
  if (phase === 'over' && lastResult?.passes != null) chips.push([T('패스 성공'), lastResult.passes]);
  if (roster.length) chips.push([T('참가자'), T('{n}명', { n: roster.length })]);
  setChips(chips);
  $('pickBox').style.display = inMatch ? 'none' : '';
  paintPicker();
  paintReadyRow();
  paintTeamTag();
  show('vWait');
}
let lastStatus = '';
function paintPlay() {
  const seat = mySeat();
  if (!seat) return;
  paintTeamTag();
  $('dotA').style.background = TEAM_COLOR[0];
  $('dotB').style.background = TEAM_COLOR[1];
  $('scA').textContent = state.score ? state.score[0] : 0;
  $('scB').textContent = state.score ? state.score[1] : 0;
  $('halfT').textContent = T(state.half === 2 ? '후반' : '전반');
  $('roleB').textContent = seat.role;
  $('numT').textContent = seat.num;
  $('completed').textContent = T('패스 성공 {n}', { n: seat.completed || 0 });
  paintDefense();
  const dir = state.attack ? state.attack[seat.team] : 1;
  $('arrow').textContent = dir > 0 ? '▶' : '◀';
  let st = '';
  if (state.stage === 'intro') st = T('곧 시작해요');
  else if (state.stage === 'end') st = T('경기 끝!');
  else if (state.sim === 'halftime') st = T('하프타임');
  else if (state.sim === 'goal') st = T('골!');
  else if (seat.hasBall) st = T('내 공');
  else if (state.ballTeam != null) st = T(state.ballTeam === seat.team ? '공격' : '수비');
  if (st !== lastStatus) { lastStatus = st; $('status').textContent = st; }
  show('vPlay');
}
function render() {
  if (!me) return;
  if (mode === 'start' || mode === 'connecting' || mode === 'msg') return;
  if (state.phase === 'playing' && mySeat()) { if (mode !== 'play') mode = 'play'; paintPlay(); return; }
  showWait();
}
setInterval(() => {
  if (mode !== 'play' || state.left == null) return;
  const el = (performance.now() - stateAt) / 1000;
  const live = state.sim === 'live' && state.stage === 'play';
  const left = Math.max(0, Math.ceil(state.left - (live ? el : 0)));
  $('timeT').firstChild.nodeValue = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
}, 250);
function keepAwake() { if (navigator.wakeLock) navigator.wakeLock.request('screen').catch(() => {}); }

for (const b of document.querySelectorAll('#pickTeam .pk')) {
  b.addEventListener('click', () => { pending.team = b.dataset.t; haptics.unlock(); haptics.tick(); send('pick', { team: b.dataset.t }); paintPicker(); setTimeout(() => { delete pending.team; paintPicker(); }, 1200); });
}
for (const b of document.querySelectorAll('#pickPos .pk')) {
  b.addEventListener('click', () => { pending.pos = b.dataset.p; haptics.unlock(); haptics.tick(); send('pick', { pos: b.dataset.p }); paintPicker(); setTimeout(() => { delete pending.pos; paintPicker(); }, 1200); });
}

// ================================================================
// 소켓
// ================================================================
function join() {
  mode = 'connecting';
  $('msgT').textContent = T('들어가는 중…');
  $('msgB').textContent = T('큰 화면과 연결하고 있어요.');
  $('btnMsg').classList.add('hidden');
  show('vMsg');
  if (socket.connected) socket.emit('join', { role: 'controller', room: ROOM, token });
  else socket.connect();
}
socket.on('connect', () => { banner(''); socket.emit('join', { role: 'controller', room: ROOM, token }); });
socket.on('disconnect', () => { if (me) banner(T('서버 연결이 끊겼어요. 다시 잇는 중…')); });
socket.on('assigned', (p) => {
  if (!p || p.game !== 'soccer') {
    location.replace(`${PLAY_URL(p && p.game ? p.game : 'baseball')}?room=${encodeURIComponent((p && p.code) || ROOM)}`);
    return;
  }
  me = p;
  noRoomTries = 0;
  document.documentElement.style.setProperty('--slot', p.color);
  $('me').style.setProperty('--slot', p.color);
  document.documentElement.style.setProperty('--c', p.color);
  haptics.config({ color: p.color });
  $('me').textContent = p.name;
  if (!calSent) { calSent = true; send('calibrate', {}); }
  if (mode === 'connecting' || mode === 'msg') mode = 'idle';
  render();
});
socket.on('players', (payload) => { roster = payload && Array.isArray(payload.players) ? payload.players : []; if (mode === 'wait') render(); });
socket.on('ready_state', (st) => { readyInfo = st || null; readyList = st && Array.isArray(st.ready) ? st.ready : []; if (mode === 'wait') render(); });
socket.on('display_status', ({ connected } = {}) => { banner(connected ? '' : T('큰 화면이 꺼져 있어요. 다시 열리면 이어서 해요.')); render(); });
socket.on('no_room', () => {
  if (noRoomTries++ < 15) {
    message(T('방에 다시 연결하는 중'), T('잠시만 기다려 주세요.'));
    setTimeout(() => socket.connected && socket.emit('join', { role: 'controller', room: ROOM, token }), 2000);
    return;
  }
  message(T('방을 찾을 수 없어요'), T('큰 화면의 QR을 다시 찍어 주세요.'));
});
socket.on('room_full', () => message(T('12명이 꽉 찼어요'), T('빈자리가 생기면 다시 찍어 주세요.')));
socket.on('replaced', () => message(T('다른 탭에서 열었어요'), T('마지막으로 연 화면에서 조작해요.')));
socket.on('room_closed', () => message(T('방이 닫혔어요'), T('큰 화면의 새 QR을 찍어 주세요.')));
socket.on('game_state', (s) => {
  const prev = state;
  state = s && typeof s === 'object' ? s : { phase: 'lobby' };
  stateAt = performance.now();
  if (state.phase === 'playing' && prev.phase !== 'playing') { lastResult = null; readyList = []; readyInfo = null; }
  if (state.sim === 'goal' && prev.sim !== 'goal' && mode === 'play') vignette();
  render();
});
socket.on('result', (r) => {
  if (!lastResult && r?.win) {
    vignette();
    haptics.play('perfect', 1, { pattern: [80, 60, 80, 60, 240], noFlash: true, silent: true });
  }
  lastResult = r || null;
  render();
});

$('btnStart').addEventListener('click', () => {
  if (mode !== 'start') return;
  mode = 'connecting';
  $('btnStart').disabled = true;
  keepAwake();
  haptics.unlock();
  if (!ROOM) { message(T('방 코드가 없어요'), T('큰 화면의 QR을 찍어 주세요.')); return; }
  join();
});
$('btnGo').addEventListener('click', () => {
  keepAwake();
  if (me && readyList.includes(me.slot) && state.phase !== 'playing') return;
  if (send('start_game', {})) {
    haptics.tick();
    if (me && !readyList.includes(me.slot)) readyList = [...readyList, me.slot];
    render();
  }
});
document.addEventListener('visibilitychange', () => { if (document.hidden) return; if (mode !== 'start') keepAwake(); render(); });

function debug(t) { if (DEBUG) $('debug').textContent = t; }
if (DEBUG) setInterval(() => debug(`mode ${mode} phase ${state.phase} sim ${state.sim || ''} stick ${stick ? 'on' : 'off'} sprint ${sprint}`), 400);
window.__soccerPhone = { get state() { return state; }, get mode() { return mode; }, get me() { return me; }, send, socket, haptics, ps };
