// 산 넘어 산 컨트롤러. 박이 오면 그 시간 동안 방향·가속도를 모아, 끝날 때 폰에서 바로 판정해 보냅니다(recognize.mjs).
// 센서가 없으면 화면에 손가락으로 그립니다(찌르기·비틀기는 단추).
import { createPhoneSettings } from '/common/phone-settings.js';
import { requestMotionPermission, waitForSensor } from '/common/motion.js';
import { createTutorial } from '/common/tutorial.js';
import { t as tr, mountSwitcher } from '/common/i18n.js';
import '/chain/i18n.js';
import { createTracker, analyze, judge, recognise } from '/chain/recognize.mjs';
import { NAMES, COLORS, iconSvg } from '/chain/shapes.mjs';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const ROOM = (params.get('room') || '').toUpperCase();
$('room').textContent = ROOM ? tr('방 {code}', { code: ROOM }) : '';
const COLS = ['#ff5a5f', '#3ab4ff', '#ffc93c', '#5ee07a', '#c77dff', '#ff8fd1', '#3ee6d6', '#ff9b3d', '#b6f03c', '#f4f6fa', '#88a5ff', '#ff965f', '#78edbd', '#ff77a1'];
const colorOf = (s) => COLS[s - 1] || `hsl(${Math.round((s * 137.508) % 360)} 100% 65%)`;
const moveName = (id) => tr(NAMES[id] || '');

let token = null;
try { token = localStorage.getItem('pcg-token'); } catch (e) {}
if (!token) { token = Math.random().toString(36).slice(2) + Date.now().toString(36); try { localStorage.setItem('pcg-token', token); } catch (e) {} }

const socket = io({ autoConnect: false, transports: ['websocket', 'polling'], tryAllTransports: true });
const send = (event, data, volatile) => { if (socket.connected) (volatile ? socket.volatile : socket).emit('c2d', { event, data }); };
const ps = createPhoneSettings();
ps.attach(socket);
ps.mount($('setBox'));
ps.bindReady($('btnGo'));
mountSwitcher($('langBox'), { reload: true, compact: true });

let me = null, state = { phase: 'lobby' }, started = false, readyList = [], lastResult = null, noRoom = 0;
let sensor = false; // 방향 센서가 오는지(아니면 터치)
let turn = null; // 지금 받은 turn
let win = null; // 모으는 중인 창
let previewT = [];
let total = 0, soon = false; // soon: 바로 다음이 내 차례

const show = (id) => { for (const v of document.querySelectorAll('.view')) v.classList.toggle('on', v.id === id); };
function message(title, body) { $('msgT').textContent = tr(title); $('msgB').textContent = body ? tr(body) : ''; show('vMsg'); }
function banner(text) { $('banner').textContent = text ? tr(text) : ''; $('banner').classList.toggle('hidden', !text); }
let toastT = null;
function toast(text) { const el = $('toast'); el.textContent = text; el.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.add('hidden'), 1800); }

// ---------- 센서 ----------
let lastAcc = null, lastAccG = null;
window.addEventListener('devicemotion', (e) => {
  const a = e.acceleration, g = e.accelerationIncludingGravity;
  // 다음 방향 값까지의 사이에서 가장 센 값을 남깁니다(찌르기의 짧은 봉우리를 놓치지 않게)
  if (a && a.x != null && (!lastAcc || Math.hypot(a.x, a.y, a.z) > Math.hypot(lastAcc.x, lastAcc.y, lastAcc.z))) lastAcc = { x: a.x, y: a.y, z: a.z };
  if (g && g.x != null) lastAccG = { x: g.x, y: g.y, z: g.z };
});
window.addEventListener('deviceorientation', (e) => {
  if (e.alpha == null && e.beta == null) return;
  if (!sensor) { sensor = true; if (win) { win.touch = false; win.samples = []; } paintTools(); }
  if (!win || win.touch) return;
  const s = win.tracker.push(performance.now(), e, lastAcc, lastAccG);
  lastAcc = null;
  if (s) win.samples.push(s);
});

// ---------- 그리기 판 ----------
const cv = $('cv'), g = cv.getContext('2d');
let drawn = []; // 마지막 창의 궤적(그려 두기)
let drawCol = '#fff';
function paint() {
  const w = cv.clientWidth, h = cv.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
  if (!w || !h) return;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  let pts = drawn;
  if (win) {
    pts = win.samples.map((s) => [s.x, s.y]);
    if (!win.touch && pts.length) { // 센서 궤적은 판 가운데에 맞춰 그립니다
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const k = Math.min(w, h) * 0.7 / Math.max(30, x1 - x0, y1 - y0);
      pts = pts.map(([x, y]) => [w / 2 + (x - (x0 + x1) / 2) * k, h / 2 + (y - (y0 + y1) / 2) * k]);
    }
  }
  if (pts.length < 2) return;
  g.lineCap = 'round'; g.lineJoin = 'round';
  g.shadowColor = drawCol; g.shadowBlur = 16; g.strokeStyle = drawCol; g.lineWidth = 8;
  g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
  const [hx, hy] = pts[pts.length - 1];
  g.fillStyle = '#fff'; g.beginPath(); g.arc(hx, hy, 8, 0, 7); g.fill();
  g.shadowBlur = 0;
}
let drawing = false;
const at = (e) => { const r = cv.getBoundingClientRect(); return { t: performance.now(), x: e.clientX - r.left, y: e.clientY - r.top }; };
$('pad').addEventListener('pointerdown', (e) => {
  if (!win || !win.touch) return;
  drawing = true;
  win.samples.push(at(e));
  try { $('pad').setPointerCapture(e.pointerId); } catch (x) {}
});
$('pad').addEventListener('pointermove', (e) => { if (drawing && win && win.touch) win.samples.push(at(e)); });
for (const k of ['pointerup', 'pointercancel']) $('pad').addEventListener(k, () => {
  if (!drawing) return;
  drawing = false;
  // 손을 떼면 바로 판정(한 붓 그리기)
  if (win && win.touch && win.samples.length > 8) finishWindow();
});
function paintTools() { $('tools').classList.toggle('hidden', sensor || !turn || turn.k !== 'beat'); }
for (const [id, move] of [['btnStab', 'stab'], ['btnTwist', 'twist']]) $(id).addEventListener('click', () => { if (win && win.touch) { win.special = move; finishWindow(); } });

// ---------- 창 ----------
function startWindow(msg, onDone) {
  endWindow();
  win = { msg, onDone, touch: !sensor, samples: [], tracker: createTracker(), t0: performance.now(), len: msg.win, sent: 0, special: null };
  lastAcc = null;
  drawn = [];
  drawCol = '#fff';
  $('mark').classList.add('hidden');
  win.timer = setTimeout(() => finishWindow(), msg.win);
}
function endWindow() { if (win) { clearTimeout(win.timer); win = null; } drawing = false; }
function finishWindow() {
  const w = win;
  if (!w) return;
  endWindow();
  const res = analyze(w.samples, { touch: w.touch });
  // 화면에 남길 궤적
  if (w.touch) drawn = w.samples.map((s) => [s.x, s.y]);
  else if (res.path.length) {
    const k = Math.min(cv.clientWidth, cv.clientHeight) * 0.7 / Math.max(30, res.extent);
    drawn = res.path.map(([x, y]) => [cv.clientWidth / 2 + x * k, cv.clientHeight / 2 + y * k]);
  }
  w.onDone(w, res);
}
const sendPath = (w, res) => res.path.map(([x, y]) => (w.touch ? [Math.round(x / 4), Math.round(y / 4)] : [Math.round(x * 10) / 10, Math.round(y * 10) / 10]));
function judgeBeat(w, res) {
  const m = w.msg, level = state.diff || 'normal';
  let out;
  if (m.kind === 'add') {
    const got = w.special ? { id: w.special, score: 80 } : recognise(res, level, { touch: w.touch, offers: m.offers || [] });
    out = { ok: Boolean(got.id), score: got.score, id: got.id, saw: got.id };
  } else if (w.special) out = { ok: w.special === m.target, score: w.special === m.target ? 80 : 12, saw: w.special };
  else out = judge(res, m.target, level, { touch: w.touch });
  send('motion', { seq: m.seq, ok: out.ok, score: out.score, id: out.id || null, saw: out.saw || null, why: out.why || null, p: sendPath(w, res) });
  drawCol = out.ok ? '#9dffb8' : '#ff8a94';
  const why = { still: '안 움직였어요', small: '더 크게 그려요', rough: '조금 더 또렷하게', notwist: '손목을 크게 돌려요', nostab: '앞으로 더 힘껏' }[out.why];
  if (m.kind === 'add') mark(out.ok, out.ok ? moveName(out.id) : tr('한 번 더!'), out.ok ? tr('좋아요!') : tr('알아보지 못했어요'));
  else mark(out.ok, out.ok ? String(out.score) : '✕', out.ok ? tr(out.score >= 88 ? '완벽해요!' : out.score >= 74 ? '좋아요!' : '통과!') : why ? tr(why) : out.saw ? tr('{move}처럼 보였어요', { move: moveName(out.saw) }) : tr('아깝다!'));
  $('goal').innerHTML = '';
}
function mark(ok, big, small) {
  const el = $('mark');
  $('markB').textContent = big;
  $('markS').textContent = small || '';
  $('markB').style.fontSize = big.length > 4 ? '44px' : '';
  el.className = `mark ${ok ? 'ok' : 'no'}`;
  void el.offsetWidth;
  el.classList.add('go');
}

// ---------- 차례 ----------
function role(title, sub, lead) {
  $('roleT').textContent = title;
  $('roleS').textContent = sub || '';
  $('role').classList.toggle('lead', Boolean(lead));
  $('pad').classList.toggle('lead', Boolean(lead));
}
function goal(html) { $('goal').innerHTML = html; }
const icon = (id, label) => `${iconSvg(id)}<em style="color:${COLORS[id]}">${label}</em>`;
function clearPreview() { previewT.forEach(clearTimeout); previewT = []; }
function onTurn(d) {
  if (!me || !d) return;
  turn = d;
  clearPreview();
  const lead = (d.leads || []).includes(me.slot);
  const who = (d.names || []).join(' · ');
  soon = !lead && (d.next || []).includes(me.slot);
  $('role').classList.toggle('soon', soon);
  $('offers').classList.add('hidden');
  $('mark').classList.add('hidden');
  paintTools();
  if (d.k === 'preview') {
    endWindow(); drawn = [];
    role(lead ? tr('내 차례!') : tr('{name} 차례', { name: who }), tr('잘 봐 두세요'), lead);
    (d.list || []).forEach((id, i) => previewT.push(setTimeout(() => goal(icon(id, `${i + 1}. ${moveName(id)}`)), i * d.ms)));
  } else if (d.k === 'ready') {
    endWindow(); drawn = [];
    role(lead ? tr('내 차례!') : tr('{name} 차례', { name: who }), lead ? tr(sensor ? '폰을 지휘봉처럼 잡아요' : '손가락으로 그릴 준비를 해요') : tr('같이 따라 하면 덤 점수'), lead);
    goal(`<span class="q ready">${tr('준비')}</span><em>${d.kind === 'add' ? tr('새 동작 하나') : tr('{n}번째 동작부터', { n: d.index + 1 })}</em>`);
  } else if (d.k === 'pick') {
    endWindow(); drawn = [];
    role(lead ? tr('새 동작을 골라요') : tr('{name} 차례', { name: who }), lead ? tr('곧 그려요. 아는 동작은 다 돼요') : tr('새 동작을 고르는 중'), lead);
    goal(`<span class="q">+</span>`);
    if (lead) {
      const box = $('offers');
      box.innerHTML = d.offers.map((id) => `<button data-id="${id}">${iconSvg(id)}${moveName(id)}</button>`).join('');
      box.classList.remove('hidden');
      for (const b of box.children) b.onclick = () => { for (const c of box.children) c.classList.toggle('on', c === b); send('pick', { id: b.dataset.id }); goal(icon(b.dataset.id, moveName(b.dataset.id))); };
    }
  } else if (d.k === 'beat') {
    if (d.kind === 'add' && !lead) { endWindow(); drawn = []; role(tr('{name} 차례', { name: who }), tr(soon ? '다음은 내 차례!' : '새 동작을 지켜봐요'), false); goal('<span class="q">…</span>'); return; }
    role(d.kind === 'add' ? tr('지금 그려요!') : lead ? tr('내 차례! 지금!') : tr('같이 따라 해요'),
      (d.kind === 'add' ? tr('새 동작 하나') : tr('{n}번째 동작', { n: d.index + 1 })) + (soon ? ` · ${tr('다음은 내 차례!')}` : ''), lead);
    if (d.kind === 'add') { const on = $('offers').querySelector('.on'); if (!on) goal('<span class="q">+</span>'); if (lead) $('offers').classList.remove('hidden'); }
    else goal(d.show ? icon(d.target, moveName(d.target)) : `<span class="q">?</span><em>${tr('기억해서!')}</em>`);
    startWindow(d, judgeBeat);
    if (!sensor) toast(tr('손가락으로 한 번에 그려요'));
  }
}

// ---------- 화면 ----------
function paintStat() {
  const row = (state.players || []).find((p) => p[0] === (me && me.slot));
  $('stat').classList.toggle('hidden', !row);
  if (!row) return;
  total = row[1];
  $('score').textContent = total.toLocaleString();
  const h = Math.max(0, row[2]);
  $('hearts').innerHTML = '<svg viewBox="0 0 32 32"><path fill="#ff5470" d="M16 28C8 21 3 16.500 3 11c0-4 3-6.500 6.500-6.500 3 0 5.300 1.500 6.500 4 1.200-2.500 3.500-4 6.500-4C26 4.500 29 7 29 11c0 5.500-5 10-13 17z"/></svg>×' + h;
  if (!row[3]) role(tr('탈락!'), tr('따라 하면 덤 점수는 계속 받아요'), false);
}
function render() {
  if (!me) return;
  if (state.phase === 'playing') { show('vPlay'); paintStat(); paintTools(); return; }
  endWindow(); clearPreview(); turn = null;
  $('stat').classList.add('hidden');
  show('vWait');
  const over = state.phase === 'over';
  $('waitT').textContent = over && lastResult ? tr('{rank}위 · {score}점', lastResult) : tr('대기실');
  $('waitB').textContent = over && lastResult ? tr('{n}동작 성공', { n: lastResult.steps }) : tr('큰 화면에서 시작하면 바로 들어가요');
  $('waitChips').innerHTML = `<span class="chip">${tr('조작')}<b>${tr(sensor ? '폰 동작' : '손가락 그리기')}</b></span>`;
  const ready = readyList.includes(me.slot);
  const b = $('btnGo');
  b.classList.toggle('waiting', ready);
  b.textContent = tr(ready ? '준비 완료 ✓' : over ? '다시 하기' : '준비');
}

socket.on('connect', () => { banner(''); if (started) socket.emit('join', { role: 'controller', room: ROOM, token }); });
socket.on('disconnect', () => { if (me) banner('서버 연결이 끊겼어요. 다시 잇는 중…'); });
socket.on('assigned', (p) => {
  if (!p || p.game !== 'chain') { location.replace(`/play/${p && p.game && p.game !== 'baseball' ? `${p.game}/` : ''}?room=${encodeURIComponent((p && p.code) || ROOM)}`); return; }
  me = p; noRoom = 0;
  document.documentElement.style.setProperty('--c', colorOf(me.slot));
  $('me').textContent = me.custom ? me.name : `${me.slot}P`;
  send('calibrate', {});
  render();
});
socket.on('players', (p) => {
  const mine = p && p.players && me && p.players.find((x) => x.slot === me.slot);
  if (mine) $('me').textContent = mine.custom ? mine.name : `${me.slot}P`;
});
socket.on('ready_state', (st) => { readyList = st && Array.isArray(st.ready) ? st.ready : []; if (state.phase !== 'playing') render(); });
socket.on('display_status', ({ connected } = {}) => banner(connected ? '' : '큰 화면이 꺼져 있어요. 다시 열리면 이어서 해요.'));
socket.on('no_room', () => {
  if (noRoom++ < 15) { message('방에 다시 연결하는 중', '잠시만 기다려 주세요.'); setTimeout(() => socket.connected && socket.emit('join', { role: 'controller', room: ROOM, token }), 2000); return; }
  message('방을 찾을 수 없어요', '큰 화면의 QR을 다시 찍어 주세요.');
});
socket.on('room_full', () => message('20명이 꽉 찼어요', '빈자리가 생기면 다시 찍어 주세요.'));
socket.on('replaced', () => message('다른 탭에서 열었어요', '마지막으로 연 화면에서 조작해요.'));
socket.on('room_closed', () => message('방이 닫혔어요', '큰 화면의 새 QR을 찍어 주세요.'));
socket.on('game_state', (s) => {
  const prev = state;
  state = s && typeof s === 'object' ? s : { phase: 'lobby' };
  if (state.phase === 'playing' && prev.phase !== 'playing') { lastResult = null; readyList = []; role(tr('곧 시작해요'), tr(sensor ? '폰을 지휘봉처럼 잡아요' : '손가락으로 그릴 준비를 해요'), false); goal(''); drawn = []; $('mark').classList.add('hidden'); $('offers').classList.add('hidden'); }
  render();
});
socket.on('turn', onTurn);
socket.on('fb', (f) => {
  if (!f || !me) return;
  if (f.out) role(tr('탈락!'), tr('따라 하면 덤 점수는 계속 받아요'), false);
  else if (f.lead && !f.gain && !f.added && !f.retry) role(tr('아깝다!'), tr(state.mode === 'survival' || !f.pass ? '하트가 하나 줄었어요' : '그래도 함께 넘어갔어요'), true);
  else if (f.lead && f.gain && f.pass === false) role(`+${f.gain}`, tr('나는 맞혔는데 조가 못 넘었어요'), true);
  else if (f.gain) role(`+${f.gain}`, f.lead ? tr('산을 하나 넘었어요') : tr('덤 점수') + (soon ? ` · ${tr('다음은 내 차례!')}` : ''), f.lead);
});
socket.on('result', (r) => { lastResult = r; if (state.phase !== 'playing') render(); });

// ---------- 연습 ----------
const tut = createTutorial({
  key: 'chain', socket,
  steps: [{
    title: '동그라미를 그려 봐요', body: '폰을 지휘봉처럼 잡고 허공에 크게 한 번', svg: 'hold', waitFor: 'motion', okText: '좋아요!',
    render: (stage, api) => {
      const b = document.createElement('button');
      b.className = 'tutbtn'; b.textContent = tr('누르고 바로 그려요');
      let tm = null;
      b.onclick = () => {
        const tracker = createTracker(), samples = [];
        const on = (e) => { const s = tracker.push(performance.now(), e, lastAcc, lastAccG); if (s) samples.push(s); };
        window.addEventListener('deviceorientation', on);
        b.textContent = tr('그리는 중…');
        tm = setTimeout(() => {
          window.removeEventListener('deviceorientation', on);
          b.textContent = tr('누르고 바로 그려요');
          if (!sensor) { api.ok(tr('센서가 없으면 손가락으로 그려요')); return; }
          if (judge(analyze(samples), 'circle', 'easy').ok) api.ok(); else api.fail(tr('조금 더 크게 둥글게'));
        }, 2600);
      };
      stage.appendChild(b);
      return () => clearTimeout(tm);
    }
  }]
});
tut.link($('tutLink'));

async function begin() {
  if (started) return;
  started = true;
  const perm = await requestMotionPermission();
  if (perm === 'granted') sensor = (await waitForSensor(1500)) || sensor;
  try { await navigator.wakeLock.request('screen'); } catch (e) {}
  if (tut.firstTime()) await tut.run();
  message('들어가는 중…', '큰 화면과 연결하고 있어요.');
  socket.connect();
}
$('btnStart').addEventListener('click', begin);
document.addEventListener('visibilitychange', async () => { if (!document.hidden && started) { try { await navigator.wakeLock.request('screen'); } catch (e) {} } });

let lastTrace = 0;
function frame(now) {
  if (win) {
    const u = Math.min(1, (performance.now() - win.t0) / win.len);
    $('bar').style.transform = `scaleX(${u})`;
    $('goal').classList.toggle('dim', win.samples.length > 12 && Boolean($('goal').querySelector('.q')) && u > 0.15);
    if (turn && turn.leads.includes(me.slot) && now - lastTrace > 80 && win.samples.length) {
      lastTrace = now;
      const s = win.samples[win.samples.length - 1];
      send('trace', { seq: turn.seq, x: win.touch ? Math.round(s.x / 4) : Math.round(s.x * 10) / 10, y: win.touch ? Math.round(s.y / 4) : Math.round(s.y * 10) / 10 }, true);
    }
  } else { $('bar').style.transform = 'scaleX(0)'; $('goal').classList.remove('dim'); }
  paint();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.__pc = { get state() { return state; }, get me() { return me; }, get sensor() { return sensor; }, begin, onTurn };
if (params.has('auto')) begin();
