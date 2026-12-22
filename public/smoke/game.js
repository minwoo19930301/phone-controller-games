// 가상 흡연실(큰 화면). 낚시처럼 늘 열려 있고(phase 'open') 폰이 들어오면 바로 손이 하나 생깁니다.
// 폰 → 화면: msg {type:'state'|…}, pose, take, light, inhale, exhale, msg_v {type:'blow'}, ash, stub, lighter
// 화면 → 폰: game_state, cue {kind:'lighter'|'together'}
// 시험: ?bots=N(1~20), ?fast=4, window.__smoke
import { createScene, W, H, FAN, TRAY } from './scene.js';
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

const view = await createScene($('cv'));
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
  const variant = (slot - 1) % 4;
  view.addHand(slot, variant, slot % 2 === 0);
  const el = document.createElement('div');
  el.innerHTML = '<i></i><span></span>'; el.setAttribute('data-i18n', 'off');
  $('labels').append(el);
  const p = { slot, bot, el, cig: newCig(), has: false, drawing: false, blow: 0, blowAt: -9, blowing: false, raise: 0, alpha: 0, wispAcc: 0, plumeAcc: 0, litAt: -99, connected: true, next: 1 + Math.random() * 4, botDo: null, sway: Math.random() * 7 };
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
// 손 자리: 8명까지는 한 줄, 넘으면 뒷줄(작고 어둡게)과 앞줄
function layout() {
  const list = [...people.values()].sort((a, b) => a.slot - b.slot);
  const n = list.length;
  const rows = n <= 9 ? [list] : [list.filter((_, i) => i % 2 === 1), list.filter((_, i) => i % 2 === 0)];
  rows.forEach((row, r) => {
    const back = rows.length === 2 && r === 0;
    const hh = n <= 3 ? 620 : n <= 6 ? 560 : n <= 9 ? 480 : back ? 350 : 390;
    const gap = Math.min(n <= 3 ? 500 : 330, (W - 150) / row.length);
    row.forEach((p, i) => {
      const h = view.hands.get(p.slot);
      view.setLook(h, LOOK[(p.slot - 1) % LOOK.length], (i + r) % 2 === 1);
      p.hx = W / 2 + (i - (row.length - 1) / 2) * gap + (rows.length === 2 ? (back ? -gap * 0.22 : gap * 0.22) : 0);
      p.hy = back ? H - 290 + (i % 2) * 12 : H + 30 + (i % 2) * 14;
      h.h = hh; h.w = hh * 2 / 3; h.z = back ? 1 + i * 0.01 : 2 + i * 0.01;
      h.dim = back ? 0.66 : 0.9; h.fade = back ? 0.56 : 0.96;
      h.angle = ((p.hx - W / 2) / W) * -0.16;
      p.labelW = Math.max(56, gap * 0.86);
      p.back = back;
    });
  });
}

// ---------- 폰에서 오는 것 ----------
const of = (d) => (d ? people.get(d.slot) : null);
function applyState(p, d) {
  const c = p.cig;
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
  const h = view.hands.get(p.slot); p.cig.ash = 0; sound.flick();
  for (let i = 0; i < 7; i++) view.emit(h.tip.x + (Math.random() - 0.5) * 24, h.tip.y + Math.random() * 16, (Math.random() - 0.5) * 50, 30 + Math.random() * 60, { life: 1.6, size: 9, grow: 18, alpha: 0.35, sway: 0.3, pull: 0 });
}
function onStub(p) {
  stub(p.cig); p.has = false; p.drawing = false;
  for (let i = 0; i < 12; i++) view.emit(TRAY.x + (Math.random() - 0.5) * 26, TRAY.y, (Math.random() - 0.5) * 12, -20 - Math.random() * 25, { life: 4 + Math.random() * 3, size: 10, grow: 26, alpha: 0.2, sway: 0.7, delay: i * 0.22 });
}
function passLighter(p) {
  const list = [...people.values()].filter((x) => x.connected).sort((a, b) => a.hx - b.hx);
  if (list.length < 2) return;
  const i = list.indexOf(p), q = list[(i + 1) % list.length];
  view.fly({ ...view.hands.get(p.slot).tip }, { ...view.hands.get(q.slot).tip });
  sound.clink();
  banner(t('{a} 님이 {b} 님에게 라이터를 건넸어요', { a: p.name, b: q.name }), 2600);
  if (q.bot) { q.botDo = 'light'; q.next = 1.4; } else send('cue', { kind: 'lighter', from: p.name }, q.slot);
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
  step(dt);
  view.render(clock, dt, haze * 0.5);
  perf.cpu += performance.now() - c0;
}
function step(dt) {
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
    const up = p.has ? (p.drawing ? 1.25 : 1) : 0;
    p.raise += (up - p.raise) * Math.min(1, dt * 3);
    const sw = Math.sin(clock * 0.7 + p.sway);
    h.x = p.hx + sw * 5;
    h.y = p.hy + (1 - Math.min(1, p.raise)) * h.h * 0.2 - Math.max(0, p.raise - 1) * 130 + Math.sin(clock * 1.1 + p.sway * 2) * 4;
    view.placeHand(h, { len: c.len, ash: c.ash, heat: c.heat, alpha: p.alpha, has: p.has ? 1 : 0 }, clock);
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
    const at = view.toScreen(p.hx, Math.min(H - 52, h.y - h.h * (p.back ? 0.22 : 0.13)));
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
