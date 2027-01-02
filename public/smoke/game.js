// 가상 흡연실(큰 화면). 낚시처럼 늘 열려 있고(phase 'open') 폰이 들어오면 바로 손이 하나 생깁니다.
// 폰 → 화면: msg {type:'state'|…}, pose, take, light, inhale, exhale, msg_v {type:'blow'}, ash, stub, lighter
// 화면 → 폰: game_state, cue {kind:'lighter'|'together'}
// 시험: ?bots=N(1~20), ?fast=4, window.__smoke
import { createScene, TRAY } from './scene.js';
import { W, H, loungeLayout, nextSeat } from './framing.mjs';
import { newCig, light, tick, stub, exhale } from './burn.mjs';
import { audio, api as sound } from './sfx.js';
import { t, lang, mountSwitcher } from '/common/i18n.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const MAX = 20;
const BOTS = Math.max(0, Math.min(MAX, parseInt(params.get('bots'), 10) || 0));
const FAST = Math.max(1, Math.min(12, parseFloat(params.get('fast')) || 1));
const TOGETHER_S = 8;
const BOT_NAMES = ['민지', '준호', '서연', '도윤', '하은', '지훈', '수아', '현우', '예린', '태민', '나래', '성호', '유나', '재원', '소희', '동현', '가영', '우진', '다인', '시우'];
const BOT_COLORS = ['#ff5a5f', '#3ab4ff', '#ffc93c', '#5ee07a', '#c77dff', '#ff8fd1', '#3ee6d6', '#ff9b3d'];

function sceneFailed(error) {
  console.error(error);
  const panel = $('arrival');
  panel.querySelector('p').textContent = t('3D 화면을 열지 못했어요. 연결과 브라우저의 그래픽 가속 설정을 확인해 주세요.');
  const retry = panel.querySelector('button');
  retry.classList.remove('hidden');
  retry.onclick = () => location.reload();
  panel.classList.remove('hidden');
}
const view = await createScene($('cv')).catch(sceneFailed);
if (!view) throw new Error('Lounge initialization failed');
$('arrival').classList.add('hidden');
$('cv').addEventListener('webglcontextlost', event => {
  event.preventDefault();
  sceneFailed('WebGL context lost');
});
$('cv').addEventListener('webglcontextrestored', () => $('arrival').classList.add('hidden'));
// 사전이 있는 언어(en·ja·zh)는 브라우저 자동 번역이 다시 손대지 않게 막습니다.
if (['en', 'ja', 'zh'].includes(lang())) document.body.classList.add('notranslate');
mountSwitcher($('langBox'), { reload: true, compact: true });

// ---------- 소켓 ----------
let serverPlayers = [], roomCode = '';
const socket = io({ transports: ['websocket', 'polling'], tryAllTransports: true });
function send(event, data, slot) { if (socket.connected) socket.emit('d2c', slot != null ? { event, slot, data } : { event, data }); }
socket.on('connect', () => {
  let saved = null; try { saved = sessionStorage.getItem('pcg-smoke-room'); } catch (e) {}
  socket.emit('join', { role: 'display', game: 'smoke', room: saved });
});
socket.on('room', async (r) => {
  try { sessionStorage.setItem('pcg-smoke-room', r.code); } catch (e) {}
  roomCode = r.code; serverPlayers = r.players || []; $('code').textContent = r.code; sync(); pushState();
  try {
    const res = await fetch(`/api/qr?room=${r.code}`).then((x) => x.json());
    $('qrImg').src = res.qr;
    const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    $('warn').classList.toggle('hidden', Boolean(res.secure) || local);
  } catch (e) {}
});
socket.on('players', (p) => { serverPlayers = p.players || []; sync(); pushState(); });
socket.on('display_replaced', () => $('replaced').classList.remove('hidden'));

// ---------- 사람 ----------
const people = new Map(); // slot → 상태
let bootedAt = performance.now();
let haze = 0, clock = 0;

function makePerson(slot, name, color, bot) {
  const variant = LOOK[(slot - 1) % LOOK.length];
  view.addHand(slot, variant, slot % 2 === 0);
  const el = document.createElement('div');
  el.innerHTML = '<i></i><span></span>'; el.setAttribute('data-i18n', 'off');
  $('labels').append(el);
  const p = { slot, bot, el, cig: newCig(), has: false, drawing: false, blow: 0, blowAt: -9, blowing: false, raise: 0, roll: 0, wrist: 0, flickAt: -9, alpha: 0, wispAcc: 0, plumeAcc: 0, litAt: -99, connected: true, next: 1 + Math.random() * 4, botDo: null, sway: Math.random() * 7 };
  setName(p, name, color);
  people.set(slot, p);
  return p;
}
function setName(p, name, color) {
  p.name = name; p.color = color;
  p.el.lastChild.textContent = name; p.el.firstChild.style.background = color;
}
function drop(p) { view.removeHand(p.slot); p.el.remove(); people.delete(p.slot); }
function sync() {
  const now = new Set(serverPlayers.map((x) => x.slot));
  let joined = null, changed = false;
  for (const s of serverPlayers) {
    let p = people.get(s.slot);
    if (p?.bot) { drop(p); p = null; }
    if (!p) { p = makePerson(s.slot, s.name, s.color, false); joined = p; changed = true; }
    else setName(p, s.name, s.color);
    p.connected = s.connected !== false;
    if (!p.connected) p.drawing = p.blowing = false; // 빨던 중에 끊긴 폰
  }
  for (const p of [...people.values()]) if (!p.bot && !now.has(p.slot)) { drop(p); changed = true; }
  let need = BOTS - [...people.values()].filter((p) => p.bot).length;
  for (let s = MAX; s >= 1 && need > 0; s--) {
    if (people.has(s) || now.has(s)) continue;
    makePerson(s, BOT_NAMES[(s - 1) % BOT_NAMES.length], BOT_COLORS[(s - 1) % 8], true); need--; changed = true;
  }
  if (changed) layout();
  if (joined && performance.now() - bootedAt > 1500) {
    sound.join();
    // 폰이 이름을 보내는 건 들어온 바로 뒤라 잠깐 기다렸다가 부릅니다(바로 쓰면 '5P 님 합류')
    setTimeout(() => people.get(joined.slot) === joined && banner(t('{name} 님 합류', { name: joined.name }), 2500), 500);
  }
  $('empty').classList.toggle('hidden', people.size > 0);
}

// 손 모양은 자리 번호로 정합니다. 누가 나가거나 들어와도 내 손이 남의 손으로 바뀌지 않게(한 줄·두 줄 어느 쪽이든 옆 사람과는 다른 손)
const LOOK = [0, 1, 2, 3, 1, 0, 3, 2];
// 각자 자리와 손 모양을 유지하면서 화면에 들어오는 영역만큼 배치합니다.
let frontHeight;
function layout() {
  const list = [...people.values()].sort((a, b) => a.slot - b.slot);
  const seats = loungeLayout(list.length, innerWidth / innerHeight);
  frontHeight = seats[0]?.height;
  list.forEach((p, i) => {
    const h = view.hands.get(p.slot), seat = seats[i];
    if (!p.seat) {
      p.hx = seat.x; p.hy = seat.y; h.h = seat.height;
      p.labelW = seat.width;
    }
    p.seat = seat;
    h.back = seat.back;
    h.row = seat.row;
  });
}
addEventListener('resize', layout);

// ---------- 폰에서 오는 것 ----------
const of = (d) => (d ? people.get(d.slot) : null);
function applyState(p, d) {
  const c = p.cig;
  if (Number.isFinite(d.roll)) p.roll = Math.min(1, Math.max(-1, d.roll));
  if (typeof d.has === 'boolean') p.has = d.has;
  if (Number.isFinite(d.len)) c.len = Math.min(1, Math.max(0.1, d.len));
  if (Number.isFinite(d.ash)) c.ash = Math.min(0.2, Math.max(0, d.ash));
  if (typeof d.lit === 'boolean') c.lit = d.lit;
  if (Number.isFinite(d.charge)) c.charge = Math.min(1, Math.max(0, d.charge));
}
socket.on('msg', (d) => { const p = of(d); if (p && d.type === 'state') applyState(p, d); });
socket.on('pose', (d) => { const p = of(d); if (p) applyState(p, d); });
socket.on('take', (d) => { const p = of(d); if (!p) return; p.cig = newCig(); p.has = true; });
socket.on('light', (d) => { const p = of(d); if (p) onLight(p); });
socket.on('inhale', (d) => { const p = of(d); if (p) p.drawing = Boolean(d.on); });
socket.on('msg_v', (d) => { const p = of(d); if (!p || d.type !== 'blow') return; p.blow = Math.min(1, Math.max(0, Number(d.l) || 0)); p.amt = Math.min(1, Math.max(0, Number(d.a) || 0)); p.blowAt = clock; });
socket.on('exhale', (d) => {
  const p = of(d); if (!p) return;
  if (d.on) { p.blowing = true; p.blow = Math.max(p.blow, 0.4); p.amt = Math.max(p.amt || 0, 0.4); p.blowAt = clock; sound.breathe(0.4); return; }
  p.blowing = false; p.blowAt = -9;
  if (d.puff) ring(p, Math.min(1, Math.max(0.2, Number(d.peak) || 0.5)));
});
socket.on('ash', (d) => { const p = of(d); if (p) dropAsh(p); });
socket.on('stub', (d) => { const p = of(d); if (p) onStub(p); });
socket.on('lighter', (d) => { const p = of(d); if (p && d.pass) passLighter(p); });
socket.on('calibrate', () => pushState());

// ---------- 일 ----------
let lit = [];
function onLight(p) {
  p.has = true; light(p.cig); p.cig.heat = 1; p.litAt = clock; sound.clink();
  for (let i = 0; i < 14; i++) { const h = view.hands.get(p.slot); view.emit(h.tip.x + (Math.random() - 0.5) * 10, h.tip.y, (Math.random() - 0.5) * 30, -40 - Math.random() * 40, { life: 4 + Math.random() * 2, size: 14, grow: 36, alpha: 0.22, sway: 0.8, delay: Math.random() * 0.5 }); }
  lit = lit.filter((x) => clock - x.at < TOGETHER_S && x.slot !== p.slot && people.has(x.slot));
  lit.push({ slot: p.slot, at: clock });
  if (lit.length >= 2) {
    const names = lit.map((x) => people.get(x.slot).name);
    banner(t('{names} 같이 한 대', { names: names.slice(-3).join(' · ') + (names.length > 3 ? ` +${names.length - 3}` : '') }), 4000);
    for (const x of lit) if (!people.get(x.slot).bot) send('cue', { kind: 'together', n: lit.length }, x.slot);
  }
}
function dropAsh(p) {
  const h = view.hands.get(p.slot); p.cig.ash = 0; p.flickAt = clock; sound.flick();
  for (let i = 0; i < 7; i++) view.emit(h.tip.x + (Math.random() - 0.5) * 24, h.tip.y + Math.random() * 16, (Math.random() - 0.5) * 50, 30 + Math.random() * 60, { life: 1.6, size: 9, grow: 18, alpha: 0.35, sway: 0.3, pull: 0 });
}
function onStub(p) {
  stub(p.cig); p.has = false; p.drawing = false;
  for (let i = 0; i < 12; i++) view.emit(TRAY.x + (Math.random() - 0.5) * 26, TRAY.y, (Math.random() - 0.5) * 12, -20 - Math.random() * 25, { life: 4 + Math.random() * 3, size: 10, grow: 26, alpha: 0.2, sway: 0.7, delay: i * 0.22 });
}
function passLighter(p) {
  const q = nextSeat(people.values(),p);
  if (!q) return;
  view.fly(p.slot, q.slot, () => {
    if (!q.connected || people.get(q.slot) !== q) return;
    sound.clink();
    banner(t('{a} 님이 {b} 님에게 라이터를 건넸어요', { a: p.name, b: q.name }), 2600);
    if (q.bot) { q.botDo = 'light'; q.next = .7; }
    else send('cue', { kind: 'lighter', from: p.name }, q.slot);
  });
}
function mouthOf(p) {
  const h = view.hands.get(p.slot);
  return { x: p.hx + (p.slot % 2 === 0 ? -0.1 : 0.1) * h.w, y: h.y - h.h * 0.74 };
}
function ring(p, peak) {
  const m = mouthOf(p), R = 14 + peak * 10, vx = (W / 2 - m.x) * 0.06 + (Math.random() - 0.5) * 30, vy = -70 - peak * 80;
  for (let i = 0; i < 64; i++) {
    const a = i / 64 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a) * 0.55;
    view.emit(m.x + c * R, m.y + s * R, vx + c * (30 + peak * 26), vy + s * (30 + peak * 26), { life: 5.5, size: 19, grow: 9, alpha: 0.34 + Math.random() * 0.08, sway: 0.12, pull: 0.6 });
  }
  haze = Math.min(1, haze + 0.012);
}
// level 0~1: 세게 불수록 빠르고 멀리, 진하게
function plume(p, level, amount, n) {
  const m = mouthOf(p), lean = (W / 2 - m.x) / W;
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + lean * 0.9 + (Math.random() - 0.5) * (0.5 - level * 0.2);
    const v = (80 + level * 320) * (0.55 + Math.random() * 0.55);
    view.emit(m.x + (Math.random() - 0.5) * 18, m.y + (Math.random() - 0.5) * 14, Math.cos(a) * v, Math.sin(a) * v, {
      life: 5.5 + Math.random() * 3 + level * 1.5, size: 22 + Math.random() * 16, grow: 46 + Math.random() * 40,
      alpha: (0.1 + 0.2 * amount) * (0.7 + Math.random() * 0.6), sway: 0.6 + Math.random() * 0.7, delay: Math.random() * 0.03
    });
  }
}

// ---------- 봇 ----------
function botThink(p, dt) {
  p.next -= dt; if (p.next > 0) return;
  const c = p.cig;
  if (p.botDo === 'light') { p.botDo = null; if (!p.has || c.out) { p.cig = newCig(); p.has = true; } onLight(p); p.next = 3; return; }
  if (!p.has) { p.cig = newCig(); p.has = true; p.next = 1 + Math.random() * 3; return; }
  if (!c.lit) { onLight(p); p.next = 1.5 + Math.random() * 3; return; }
  if (p.drawing) { p.drawing = false; p.botDo = 'blow'; p.next = 0.5 + Math.random() * 1.2; return; }
  if (p.botDo === 'blow') {
    p.botDo = null;
    if (Math.random() < 0.22) { ring(p, 0.5); setTimeout(() => people.has(p.slot) && ring(p, 0.7), 500); c.charge *= 0.4; p.next = 3 + Math.random() * 4; }
    else { p.blow = 0.3 + Math.random() * 0.65; p.botBlow = 0.9 + Math.random() * 1.8; sound.breathe(p.blow); p.next = 4 + Math.random() * 6; }
    return;
  }
  if (c.len < 0.3) { onStub(p); p.next = 3 + Math.random() * 4; return; }
  if (c.ash > 0.09 && Math.random() < 0.6) { dropAsh(p); p.next = 1; return; }
  if (Math.random() < 0.03) passLighter(p);
  p.drawing = true; p.next = 1.4 + Math.random() * 1.8;
}

// ---------- 화면 글 ----------
let bannerTimer = 0;
function banner(text, ms) {
  const el = $('banner'); el.textContent = text; el.classList.add('on');
  clearTimeout(bannerTimer); bannerTimer = setTimeout(() => el.classList.remove('on'), ms);
}
let lastZero = -1;
function updateZero() {
  const m = Math.floor((performance.now() - bootedAt) / 60000);
  if (m === lastZero) return; lastZero = m;
  $('zero').textContent = m < 1 ? t('진짜 담배 0개비') : t('{m}분째 쉬는 중 · 진짜 담배 0개비', { m });
}
let pushedAt = 0;
function pushState() {
  pushedAt = performance.now();
  send('game_state', { phase: 'open', count: people.size, code: roomCode });
}

// ---------- 루프 ----------
let last = performance.now();
const perf = { frames: 0, sum: 0, worst: 0, cpu: 0 };
function frame(now) {
  requestAnimationFrame(frame);
  const real = now - last; last = now;
  const dt = Math.min(0.05, real / 1000) * FAST;
  if (clock > 2) { perf.frames++; perf.sum += real; perf.worst = Math.max(perf.worst, real); }
  const c0 = performance.now();
  view.framePeople(people.size, real / 1000, clock, frontHeight);
  step(dt, 1 - Math.exp(-real * .005));
  view.render(clock, dt, haze * 0.5);
  if (clock > 2) perf.cpu += performance.now() - c0;
}
function step(dt, ease) {
  clock += dt;
  haze *= Math.exp(-dt / 45);
  const blowers = [...people.values()].filter((p) => p.blow > 0.05 && (p.botBlow > 0 || clock - p.blowAt < 0.4)).length;
  const budget = Math.min(1, 5 / Math.max(1, blowers)); // 여럿이 한꺼번에 불면 한 사람 몫을 줄임
  for (const p of people.values()) {
    const h = view.hands.get(p.slot), c = p.cig;
    if (p.bot) { botThink(p, dt); if (c.lit) tick(c, dt, p.drawing); }
    else if (c.lit) c.heat += ((p.drawing ? 1 : 0.3) - c.heat) * Math.min(1, dt * (p.drawing ? 4 : 1.5));
    if (!c.lit) c.heat *= Math.exp(-dt * 3);
    p.alpha += ((p.connected ? 1 : 0.35) - p.alpha) * Math.min(1, dt * 4);
    const up = p.has ? (p.drawing ? 1.34 : 1) : 0;
    p.wrist += ((p.connected && p.has ? p.roll : 0) - p.wrist) * (1 - Math.exp(-dt * 8));
    const flickAge = clock - p.flickAt;
    const flick = flickAge < .5 ? Math.sin(flickAge * 25) * Math.exp(-flickAge * 7) : 0;
    p.raise += (up - p.raise) * Math.min(1, dt * 3);
    const seat = p.seat;
    p.hx += (seat.x - p.hx) * ease;
    p.hy += (seat.y - p.hy) * ease;
    p.labelW += (seat.width - p.labelW) * ease;
    h.h += (seat.height - h.h) * ease;
    h.w = h.h * 2 / 3;
    h.angle = (p.hx / W - .5) * -.16;
    const sw = Math.sin(clock * 0.7 + p.sway);
    h.baseY = p.hy;
    h.x = p.hx + sw * 5 + p.wrist * h.h * .023;
    h.y = p.hy + (1 - Math.min(1, p.raise)) * h.h * 0.2 - Math.max(0, p.raise - 1) * h.h * .21 + Math.sin(clock * 1.1 + p.sway * 2) * 4;
    view.placeHand(h, { len: c.len, ash: c.ash, heat: c.heat, alpha: p.alpha, has: p.has, roll: p.wrist, raise: p.raise, flick }, clock);
    // 끝에서 오르는 실연기
    if (c.lit) {
      p.wispAcc += dt * 9;
      while (p.wispAcc >= 1) {
        p.wispAcc--;
        view.emit(h.tip.x + (Math.random() - 0.5) * 3, h.tip.y - 4, Math.sin(clock * 2.3 + p.sway) * 7, -48, { life: 3.6, size: 8, grow: 17, alpha: 0.46, sway: 0.55, pull: 0.4 });
      }
    }
    // 내뿜기
    const live = p.botBlow > 0 || clock - p.blowAt < 0.4;
    if (p.botBlow > 0) { p.botBlow -= dt; p.amt = Math.min(1, 0.25 + c.charge); exhale(c, dt, p.blow); if (p.botBlow <= 0) p.blow = 0; }
    if (live && p.blow > 0.05) {
      p.plumeAcc += dt * (26 + p.blow * 55) * budget;
      const n = Math.floor(p.plumeAcc); p.plumeAcc -= n;
      if (n) plume(p, p.blow, p.amt ?? 0.5, n);
      haze = Math.min(1, haze + dt * p.blow * 0.02);
    }
    // 이름표
    const at = view.toScreen(p.hx, Math.min(H - 46 / view.view.s, p.hy - h.h * (seat.back ? .113 : .13)));
    p.el.style.left = `${at.x}px`; p.el.style.top = `${at.y}px`; p.el.style.maxWidth = `${p.labelW * view.view.s}px`;
  }
  updateZero();
  if (performance.now() - pushedAt > 5000) pushState();
}

// ---------- 소리 ----------
const vol = $('vol'); vol.value = Math.round(sound.volume * 100);
vol.addEventListener('input', () => sound.setVolume(vol.value / 100));
sound.onState = (s) => $('soundChip').classList.toggle('hidden', s === 'running');
for (const ev of ['pointerdown', 'keydown', 'click', 'touchstart']) addEventListener(ev, audio, { passive: true });
audio();

sync();
requestAnimationFrame(frame);
window.__smoke = {
  game: { phase: 'open' }, people, view, socket, perf,
  stats: () => ({ people: people.size, fps: perf.frames ? +(1000 / (perf.sum / perf.frames)).toFixed(1) : 0, worstMs: +perf.worst.toFixed(1), cpuMs: perf.frames ? +(perf.cpu / perf.frames).toFixed(2) : 0 }),
  allBlow(level = 0.8, sec = 3) { for (const p of people.values()) { p.has = true; if (!p.cig.lit) light(p.cig); p.blow = level; p.botBlow = sec; p.next = sec + 2; p.drawing = false; p.botDo = null; } },
  ringAll() { for (const p of people.values()) ring(p, 0.7); },
  passFrom(slot) { passLighter(people.get(slot)); },
  lightAll() { for (const p of people.values()) onLight(p); },
  reset() { perf.frames = perf.sum = perf.worst = perf.cpu = 0; }
};
