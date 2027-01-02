// AR 보물찾기 폰: 숨기기(물건 고르기 → 놓기 → 둘러 담기 → 힌트)와 찾기(카메라로 비춰 찾고 조준을 유지).
// 자리 맞추기는 전부 폰 안에서 합니다. 서버로는 특징점·물건·힌트만 가요(사진은 안 가요).
// 화면: 카메라 한 장을 잡아 그림 카드에 올려 두고(keep) → 워커가 그 장의 자세를 풀면 → 바로 그 장과 물건을 같이 그립니다(compose).
// 시험: ?fakecam=1&scene=desk|floor|kitchen  → window.__treasurePhone
import { createPhoneSettings } from '/common/phone-settings.js';
import { requestMotionPermission } from '/common/motion.js';
import { t as tr, mountSwitcher } from '/common/i18n.js';
import '/treasure/i18n.js';
import { ITEMS, itemOf, SCALE_MIN, SCALE_MAX } from '/treasure/items.mjs';
import { intrinsics, makePlane, upInCamera, upForPitch, pitchDown, aimState, holdStep } from '/treasure/pose.mjs';
import { HINT_COST, AREAS, warmth, warmthWord, closeness } from '/treasure/logic.mjs';
import { createStage } from '/treasure/stage3d.js';
import { loadItem } from '/treasure/models.js';
import { realCamera, fakeCamera } from './camera.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const ROOM = (params.get('room') || '').toUpperCase();
const FAKE = params.has('fakecam');
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const PLAY_URL = (g) => (g === 'baseball' ? '/play/' : `/play/${g}/`);
$('roomT').textContent = ROOM ? tr('방 {code}', { code: ROOM }) : '';

let token = null;
try { token = FAKE ? params.get('token') : localStorage.getItem('pcg-token'); } catch (e) {}
if (!token) {
  token = Math.random().toString(36).slice(2) + Date.now().toString(36);
  try { if (!FAKE) localStorage.setItem('pcg-token', token); } catch (e) {}
}
const socket = io({ autoConnect: false, transports: ['websocket', 'polling'], tryAllTransports: true });
const send = (event, data) => { if (!socket.connected) return false; socket.emit('c2d', { event, data }); return true; };
const ps = createPhoneSettings();
ps.attach(socket);
ps.mount($('setBox'));
ps.bindReady($('btnGo'));

// ---------- 상태 ----------
let me = null, started = false, noRoomTries = 0;
let state = { phase: 'lobby' };
let stateAt = 0;
let readyList = [], readyInfo = null, lastResult = null;
let cam = null, stage = null, tracker = null, finder = null;
const anchors = new Map(); // id -> { id, meta }
let asked = 0;
let hider = null; // { step: 'pick'|'place'|'sweep'|'hint'|'done', ... }
let seek = null; // { id, held, alpha, raw, ... }
let busy = false, seq = 0, sentAt = 0;
const frames = new Map(); // seq -> { C, K, w, h, t }
let view = null; // 지금 화면에 보이는 장
let dbg = null;

function banner(text) { const b = $('banner'); b.textContent = text ? tr(text) : ''; b.classList.toggle('hidden', !text); }
let toastT = 0;
function toast(text, vars, ms = 2200) { const el = $('toast'); el.textContent = tr(text, vars); el.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.add('hidden'), ms); }
function show(id) {
  for (const v of document.querySelectorAll('.view')) v.classList.toggle('on', v.id === id);
  const ar = id === 'vPlace' || id === 'vSeek';
  document.body.classList.toggle('ar', ar);
  document.body.classList.toggle('seek', id === 'vSeek');
}
function message(title, body, btn) {
  $('msgT').textContent = tr(title); $('msgB').textContent = body ? tr(body) : '';
  const b = $('btnMsg'); b.classList.toggle('hidden', !btn);
  if (btn) { b.textContent = tr(btn.label); b.onclick = btn.onClick; }
  show('vMsg');
}
const mmss = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const leftNow = () => Math.max(0, (state.left || 0) - (performance.now() - stateAt));

// ---------- 워커 ----------
function startWorker() {
  const make = () => new Worker('worker.js' + (params.has('fov') ? location.search : ''), { type: 'module' });
  tracker = make(); finder = make();
  const { port1, port2 } = new MessageChannel();
  tracker.postMessage({ type: 'role', role: 'track', port: port1 }, [port1]);
  finder.postMessage({ type: 'role', role: 'look', port: port2 }, [port2]);
  tracker.onmessage = ({ data }) => { if (data.type === 'pose') onPose(data); else if (data.type === 'retry') retryPlace(); };
  finder.onmessage = ({ data }) => { if (data.type === 'seen') onSeen(data); else if (data.type === 'spot') onSpot(data); else if (data.type === 'map') onMap(data); };
  tracker.onerror = finder.onerror = (e) => { busy = false; console.error('[treasure worker]', e.message); };
  for (const a of anchors.values()) loadAnchor(a);
}
const loadAnchor = (a) => finder?.postMessage({ type: 'load', id: a.id, keys: a.keys, up: a.meta.mode === 'wall' ? [0, 1, 0] : [0, 0, 1], g: a.meta.g !== false });

// ---------- 화면 고르기 ----------
function myHideTurn() { return state.phase === 'playing' && state.sub === 'hide' && me && (state.hiders || []).includes(me.slot) && !(state.done || []).includes(me.slot); }
const myTargets = () => (state.objects || []).filter((o) => me && o.owner !== me.slot && !o.found.includes(me.slot));

function showEyes(closed) { $('eyeShut').classList.toggle('hidden', !closed); $('eyeOpen').classList.toggle('hidden', closed); show('vEyes'); }
function render() {
  if (!me) return;
  if (state.phase !== 'playing') { hider = null; seek = null; renderWait(); return; }
  if (state.sub === 'hide') {
    if (myHideTurn()) {
      if (!hider || hider.step === 'done') startHide();
      show(hider.step === 'pick' ? 'vPick' : hider.step === 'hint' || hider.step === 'sent' ? 'vHint' : 'vPlace');
      return;
    }
    const mine = (state.done || []).includes(me.slot);
    showEyes(true);
    $('eyesT').textContent = tr(mine ? '잘 숨겼어요' : '눈을 감아요');
    $('eyesB').textContent = tr(mine ? '다른 사람이 숨기는 동안 눈을 감고 기다려요.' : state.hiderName ? '{name} 님이 숨기는 중이에요.' : '다른 사람이 숨기는 중이에요.', { name: state.hiderName });
    return;
  }
  hider = null;
  if (state.sub === 'ready') {
    const mine = (state.objects || []).some((o) => o.owner === me.slot);
    showEyes(!mine);
    $('eyesT').textContent = tr(mine ? '폰을 내리고 물러나요' : '아직 눈을 감고 있어요');
    $('eyesB').textContent = tr(mine ? '다 숨겼어요. 곧 찾기 시작해요.' : '숨긴 사람이 물러나면 바로 시작해요.');
    return;
  }
  if (state.sub === 'seek') {
    if (!myTargets().length) {
      showEyes(false);
      const own = (state.objects || []).every((o) => o.owner === me.slot);
      $('eyesT').textContent = tr(own ? '들키지 않게 지켜보세요' : '다 찾았어요!');
      $('eyesB').textContent = own ? tr('내 물건은 {a}명이 찾았어요', { a: new Set((state.objects || []).flatMap((o) => o.found)).size }) : tr('큰 화면에서 다른 사람을 응원해요.');
      return;
    }
    if (!seek) startSeek();
    show('vSeek'); paintSeek();
    return;
  }
  showEyes(false);
  $('eyesT').textContent = tr('결과를 보는 중');
  $('eyesB').textContent = tr('큰 화면을 봐 주세요.');
}

function renderWait() {
  show('vWait');
  const over = state.phase === 'over' && lastResult;
  $('waitT').textContent = over ? tr('{rank}위', { rank: lastResult.rank }) : tr('대기실');
  $('waitScore').classList.toggle('hidden', !over);
  if (over) $('waitScore').textContent = tr('{n}점', { n: lastResult.score });
  $('waitB').textContent = tr(over ? '찾은 물건 {n}개' : '큰 화면에서 시작하면 바로 들어가요', over ? { n: lastResult.found } : {});
  const ready = readyList.includes(me.slot);
  const b = $('btnGo');
  b.textContent = tr(ready ? '준비 완료 ✓' : state.phase === 'over' ? '다시 하기' : '준비');
  b.disabled = ready;
  const rr = $('readyRow');
  rr.classList.toggle('hidden', !(readyInfo && readyInfo.need));
  if (readyInfo && readyInfo.need) rr.textContent = tr('준비 {a}/{b}', { a: (readyInfo.ready || []).length, b: readyInfo.need });
}

// ---------- 숨기기 ----------
function startHide() {
  hider = { step: 'pick', nth: ((state.objects || []).filter((o) => o.owner === me.slot).length) + 1 };
  paintPick();
}
function paintPick() {
  $('pickT').textContent = (state.count || 1) > 1 ? tr('{n}번째 물건을 골라요 ({m}개)', { n: hider.nth, m: state.count }) : tr('숨길 물건을 골라요');
}
$('grid').innerHTML = '';
for (const it of ITEMS) {
  const b = document.createElement('button');
  b.className = 'item';
  b.innerHTML = `<img src="/treasure/thumbs/${it.id}.webp" alt="" loading="lazy"><span></span>`;
  b.querySelector('span').textContent = tr(it.name);
  b.onclick = () => choose(it.id);
  $('grid').append(b);
}
function choose(id) {
  if (!hider) return;
  tracker?.postMessage({ type: 'stop' });
  Object.assign(hider, { step: 'place', item: id, where: hider.where || 'desk', scale: 1, yaw: 0, u: null, v: null, score: null, count: 0, warn: '', keys: null, nudged: false, span: 0, fade: 1 });
  $('scale').value = 100; $('yaw').value = 0; paintMode();
  $('placeBar').classList.remove('hidden'); $('sweepBar').classList.add('hidden');
  show('vPlace');
}
$('btnRepick').onclick = () => { if (!hider) return; hider.step = 'pick'; stage?.hide('me'); show('vPick'); };
// 놓는 곳. 눈높이 선반은 윗면이 안 보이므로 폰을 마주 보는 면에 세웁니다.
// 폰과 그 면 사이의 거리(m)를 보통 자세로 어림해 물건을 진짜 크기로 그립니다
const WHERE = { floor: { mode: 'flat', far: 1.25 }, desk: { mode: 'flat', far: 0.62 }, wall: { mode: 'wall', far: 0.8 } };
const paintMode = () => { hider.mode = WHERE[hider.where].mode; $('placeGuide').textContent = tr(hider.where === 'wall' ? '물건 밑을 선반 바닥에 맞춰 놓아요' : '끌어서 옮기고, 두 손가락으로 크기를 바꿔요'); for (const x of document.querySelectorAll('[data-mode]')) x.classList.toggle('on', x.dataset.mode === hider.where); };
for (const b of document.querySelectorAll('[data-mode]')) b.onclick = () => { if (hider) { hider.where = b.dataset.mode; paintMode(); } };
$('scale').oninput = (e) => { if (hider) hider.scale = e.target.value / 100; };
$('yaw').oninput = (e) => { if (hider) hider.yaw = (e.target.value * Math.PI) / 180; };

// 끌기·두 손가락: 화면 좌표를 영상 좌표로(object-fit: cover)
const fingers = new Map();
let pinch = null;
function toVideo(e) {
  const r = $('touch').getBoundingClientRect(), K = hider.K;
  const s = Math.max(r.width / K.w, r.height / K.h);
  return [(e.clientX - r.left - (r.width - K.w * s) / 2) / s, (e.clientY - r.top - (r.height - K.h * s) / 2) / s];
}
$('touch').addEventListener('pointerdown', (e) => {
  if (!hider || hider.step !== 'place' || !hider.K) return;
  fingers.set(e.pointerId, toVideo(e));
  try { $('touch').setPointerCapture(e.pointerId); } catch (x) {}
});
$('touch').addEventListener('pointermove', (e) => {
  if (!fingers.has(e.pointerId) || !hider || hider.step !== 'place') return;
  const prev = fingers.get(e.pointerId), p = toVideo(e);
  fingers.set(e.pointerId, p);
  if (fingers.size === 1) {
    hider.u = clamp((hider.u ?? hider.K.w / 2) + p[0] - prev[0], hider.K.w * 0.12, hider.K.w * 0.88);
    hider.v = clamp((hider.v ?? hider.K.h * 0.58) + p[1] - prev[1], hider.K.h * 0.2, hider.K.h * 0.8);
  } else {
    const [a, b] = [...fingers.values()];
    const d = Math.hypot(a[0] - b[0], a[1] - b[1]), an = Math.atan2(b[1] - a[1], b[0] - a[0]);
    if (pinch) {
      hider.scale = clamp(hider.scale * (d / pinch.d || 1), SCALE_MIN, SCALE_MAX);
      hider.yaw -= an - pinch.an;
      $('scale').value = Math.round(hider.scale * 100);
    }
    pinch = { d, an };
  }
});
for (const ev of ['pointerup', 'pointercancel']) $('touch').addEventListener(ev, (e) => { fingers.delete(e.pointerId); pinch = null; });

/** 놓는 중: 지금 화면과 중력으로 평면을 만듭니다 */
function placement(f) {
  const K = f.K, u = hider.u ?? f.w / 2, v = hider.v ?? f.h * 0.56;
  const up = f.C ? upInCamera(f.C) : upForPitch(hider.mode === 'wall' ? 5 : 45);
  const plane = makePlane(K, u, v, up, hider.mode);
  const size = (itemOf(hider.item).h / WHERE[hider.where].far) * clamp(hider.scale, SCALE_MIN, SCALE_MAX);
  return { K, plane, size, u, v };
}
$('btnPlace').onclick = () => {
  if (!hider || hider.step !== 'place' || !view) return;
  const p = placement(view);
  Object.assign(hider, { step: 'sweep', K: p.K, size: p.size, u: p.u, v: p.v, g: Boolean(view.C), pitch: view.C ? pitchDown(view.C) : null, count: 1, lostAt: 0, sweepAt: performance.now(), mark: view.mark });
  tracker.postMessage({ type: 'begin', seq: view.seq, P: { R: p.plane.R, t: p.plane.t }, up: mapUp(hider.mode), u: p.u, v: p.v, size: p.size, wall: hider.mode === 'wall' });
  $('placeBar').classList.add('hidden'); $('sweepBar').classList.remove('hidden');
  $('btnSweepDone').textContent = tr('완료');
  $('placeGuide').textContent = tr('물건을 보면서 옆으로 한두 걸음 돌아 주세요. 한 걸음 물러서서도 비춰요.');
  paintSweep();
};
const mapUp = (mode) => (mode === 'wall' ? [0, 1, 0] : [0, 0, 1]);
function retryPlace() { if (hider?.step === 'sweep') { choose(hider.item); toast('한 번 더 눌러 주세요'); } }
// 숨길 물건이 많으면 물건 하나의 전송량을 줄입니다
const manyObjects = () => (state.mode === 'all' ? state.players || 1 : 1) * (state.count || 1);
const MAXKEYS = () => (manyObjects() > 12 ? 4 : manyObjects() > 6 ? 6 : 8);
function onSpot(d) { if (!hider || hider.step !== 'sweep') return; hider.score = d.score; paintSweep(); }
// 앞뒤로만 움직이면 깊이를 알 수 없으므로 옆으로 10도는 돌아야 함(시간이 다 됐을 때만 봐줌)
const canFinish = () => Boolean(hider?.score) && hider.count >= 3 && (hider.span >= 10 || leftNow() < 6000);
const WARN = { front: '앞에 가리는 물건이 있어요. 탁 트인 자리에 다시 놓으면 더 진짜 같아요', inside: '그 자리에 다른 물건이 있어요. 빈자리에 다시 놓아 주세요' };
let sweepKey = '';
function paintSweep() {
  const max = MAXKEYS(), s = hider.score, lost = hider.lostAt && performance.now() - hider.lostAt > 700;
  const key = [hider.step, hider.count, canFinish(), s?.level, lost, hider.warn, max].join();
  if (key === sweepKey) return;
  sweepKey = key;
  $('dots').innerHTML = Array.from({ length: max }, (_, i) => `<i class="${i < hider.count ? 'on' : ''}"></i>`).join('');
  const q = $('quality');
  const [cls, text] = hider.step === 'weak' ? ['plain', '다시 찾기 어려운 자리예요. 무늬나 물건이 많은 곳을 골라 주세요']
    : hider.step === 'exporting' ? ['good', '자리를 기억하는 중']
    : !s ? ['', '자리를 살펴보는 중']
    : lost ? ['plain', s.repeat && hider.count < 3 ? '똑같은 무늬가 되풀이돼서 헷갈려요. 다른 곳에 다시 놓아요' : '자리를 놓쳤어요. 처음 비춘 쪽을 다시 천천히 비춰요']
    : s.level === 'plain' ? ['plain', '너무 밋밋해서 못 찾을 수 있어요. 무늬 있는 곳에 다시 놓아요']
    : hider.warn ? ['fair', WARN[hider.warn]]
    : s.level === 'good' ? ['good', '찾기 좋은 자리예요'] : ['fair', '조금 밋밋해요. 더 많이 둘러 담아 주세요'];
  q.className = `quality ${cls}`; q.textContent = tr(text);
  $('btnSweepDone').disabled = hider.step === 'exporting' || (hider.step !== 'weak' && !canFinish());
}
$('btnRedo').onclick = () => { if (hider) choose(hider.item); };
$('btnSweepDone').onclick = () => { if (hider?.step === 'weak') toHint(); else finishSweep(); };
function finishSweep() {
  if (!hider || hider.step !== 'sweep' || !canFinish()) return;
  hider.step = 'exporting'; hider.sweepMs = Math.round(performance.now() - hider.sweepAt);
  tracker.postMessage({ type: 'stop' });
  finder.postMessage({ type: 'finish', h: hider.rise || null, max: MAXKEYS(), up: mapUp(hider.mode), features: manyObjects() > 12 ? 200 : manyObjects() > 6 ? 240 : 320 });
  paintSweep();
}
function onMap(d) { // 담은 화면으로 만든 지도 + 스스로 다시 찾아 본 결과
  if (!hider || hider.step !== 'exporting') return;
  hider.test = d;
  if (!d.keys) { choose(hider.item); toast('자리를 기억하지 못했어요. 다시 놓아 주세요', null, 3500); return; }
  hider.keys = d.keys;
  if ((d.tries < 3 || d.points < 200 || d.hit / d.tries < 0.5) && leftNow() > 25000) { hider.step = 'weak'; $('btnSweepDone').textContent = tr('그래도 숨기기'); paintSweep(); return; }
  toHint();
}
function toHint() {
  hider.step = 'hint';
  stage?.hide('me');
  hider.area = '';
  $('words').value = '';
  $('areas').innerHTML = '';
  for (const a of AREAS) {
    const b = document.createElement('button');
    b.className = 'chip'; b.textContent = tr(a);
    b.onclick = () => { hider.area = a; for (const x of $('areas').children) x.classList.toggle('on', x === b); };
    $('areas').append(b);
  }
  show('vHint');
}
// 시간이 다 되면 담아 둔 것을 그대로 냅니다. 힌트를 쓰다가 물건까지 잃지 않게
function hideDeadline() {
  if (!hider || state.sub !== 'hide' || stateAt === 0) return;
  const left = leftNow();
  if (hider.step === 'sweep' && left < 5000) finishSweep();
  else if (hider.step === 'weak' && left < 4000) toHint();
  else if (hider.step === 'hint' && left < 2500) $('btnSubmit').click();
}
$('btnSubmit').onclick = () => {
  if (!hider || hider.step !== 'hint') return;
  const meta = { item: hider.item, mode: hider.mode, size: Number(hider.size.toPrecision(5)), yaw: Number(hider.yaw.toFixed(3)), pitch: hider.pitch == null ? null : Math.round(hider.pitch), g: hider.g, area: hider.area, words: $('words').value.trim().slice(0, 20), level: hider.score.level };
  if (!send('place', { meta, keys: hider.keys })) { toast('연결이 끊겼어요'); return; }
  hider.step = 'sent';
  $('btnSubmit').disabled = true;
  setTimeout(() => { $('btnSubmit').disabled = false; if (hider && hider.step === 'sent') hider.step = 'hint'; }, 4000);
};

// ---------- 찾기 ----------
function startSeek() {
  seek = { id: null, held: 0, alpha: 0, last: performance.now(), radarUntil: 0, raw: new Map(), used: new Set(), foundWait: new Set(), sent: '' };
}
function paintSeek() {
  const targets = myTargets();
  $('seekCount').textContent = tr('남은 보물 {n}개', { n: targets.length });
  const set = (id, cost, on) => { const b = $(id); b.querySelector('small').textContent = tr('{n}점', { n: -cost }); b.disabled = !on; };
  set('hRadar', HINT_COST.radar, seek && performance.now() > seek.radarUntil);
  set('hArea', HINT_COST.area, targets.some((o) => canHint('area', o)));
  set('hSide', HINT_COST.side, targets.some((o) => canHint('side', o)));
}
// 숨긴 사람이 힌트를 안 남겼거나 방향 센서가 없으면 그 힌트는 팔지 않습니다
function canHint(kind, o) {
  const a = anchors.get(o.id);
  return Boolean(a) && (kind === 'area' ? Boolean(a.meta.area || a.meta.words) : kind === 'side' ? a.meta.pitch != null && Boolean(cam?.orientation) : true);
}
function hintTarget(kind) {
  const list = myTargets().filter((o) => canHint(kind, o));
  list.sort((a, b) => (seek.raw.get(b.id)?.m || 0) - (seek.raw.get(a.id)?.m || 0));
  return list[0] && anchors.get(list[0].id);
}
function useHint(kind) {
  const a = hintTarget(kind);
  if (!a || !seek) return;
  const key = kind === 'radar' ? `radar${Math.floor(performance.now() / 1000)}` : `${kind}:${a.id}`;
  if (!seek.used.has(key)) { send('hint', { kind, id: a.id }); seek.used.add(key); }
  const name = tr(itemOf(a.meta.item).name);
  if (kind === 'radar') { seek.radarUntil = performance.now() + 20000; $('radar').classList.remove('hidden'); }
  else if (kind === 'area') toast('{name}: {hint}', { name, hint: [a.meta.area ? tr(a.meta.area) : '', a.meta.words].filter(Boolean).join(' · ') }, 5000);
  else {
    const d = a.meta.pitch - pitchDown(cam.orientation);
    toast(d > 12 ? '{name}: 폰을 더 숙여 보세요' : d < -12 ? '{name}: 폰을 더 들어 보세요' : '{name}: 숙인 각도는 맞아요. 다른 곳을 비춰요', { name }, 4000);
  }
  paintSeek();
}
$('hRadar').onclick = () => useHint('radar');
$('hArea').onclick = () => useHint('area');
$('hSide').onclick = () => useHint('side');

function onSeen(d) { // 알아보기 워커가 화면 한 장을 지도와 맞춰 본 결과(탐지기용)
  if (!seek) return;
  seek.features = d.features; seek.ms = d.ms;
  for (const r of d.raws) {
    // 한 번에 일부만 보므로 값을 천천히 식힙니다
    const prev = seek.raw.get(r.id) || { m: 0, raw: 0 };
    seek.raw.set(r.id, { m: Math.max(r.m, prev.m * 0.85), raw: Math.max(r.ok ? 60 : r.raw, prev.raw * 0.85) });
  }
}
function celebrate(points) {
  $('burstT').textContent = tr('찾았어요!');
  $('burstB').textContent = tr('+{n}점', { n: points });
  $('burst').classList.remove('hidden');
  setTimeout(() => $('burst').classList.add('hidden'), 1800);
}

// ---------- 반복 ----------
const placingNow = () => Boolean(hider) && ['place', 'sweep', 'weak', 'exporting'].includes(hider.step) && myHideTurn();
const seekingNow = () => Boolean(seek) && state.phase === 'playing' && state.sub === 'seek' && myTargets().length > 0;
let grabbed = 0;
function tick() { // 새 카메라 화면이 왔고 앞 장이 끝났을 때만 일합니다(30fps, 발열)
  requestAnimationFrame(tick);
  if (!cam || !stage || document.hidden || !(placingNow() || seekingNow())) return;
  const now = performance.now();
  if (busy && now - sentAt > 1500) busy = false;
  if (busy || !cam.fresh()) return;
  const f = cam.frame();
  if (!f) return;
  const n = ++seq, K = intrinsics(f.w, f.h), [vw, vh] = cam.size();
  stage.keep(cam.el, n, vw, vh);
  if (stage.kw !== f.w || stage.kh !== f.h) { stage.setIntrinsics(K); stage.kw = f.w; stage.kh = f.h; }
  const fr = { seq: n, C: f.C, K, w: f.w, h: f.h, t: now, mark: dbg?.probe?.(f) };
  frames.set(n, fr); frames.delete(n - 8);
  if (grabbed++ % 5 === 0) stage.sense(f.rgba, f.w, f.h, K, f.C, spot);
  if (seekingNow()) {
    const ids = myTargets().filter((o) => anchors.has(o.id) && !seek.foundWait.has(o.id)).map((o) => o.id), key = ids.join();
    if (key !== seek.sent) { seek.sent = key; tracker.postMessage({ type: 'seek', ids, sizes: Object.fromEntries(ids.map((i) => [i, anchors.get(i).meta.size])) }); }
  }
  busy = true; sentAt = now;
  tracker.postMessage({ type: 'frame', seq: n, rgba: f.rgba.buffer, w: f.w, h: f.h, C: f.C, turns: cam.turns(), t: f.t || now, rest: 100 }, [f.rgba.buffer]);
}
let spot = null, lastTime = '';
const setTime = (el) => { const t = mmss(leftNow()); if (t !== lastTime) { lastTime = t; $(el).textContent = t; } };
function onPose(d) {
  busy = false;
  const f = frames.get(d.seq);
  if (!f || !stage) return;
  if (d.C) f.C = d.C; // 이 화면을 찍은 순간의 방향(센서 시간 차이를 맞춘 값)
  const now = performance.now();
  let alpha = 0;
  dbg && (dbg.last = d);
  if (placingNow()) {
    const me = { size: hider.size, yaw: hider.yaw, mode: hider.mode };
    if (hider.step === 'place') {
      const p = placement(f);
      hider.K = p.K; hider.size = p.size; alpha = 1;
      stage.place('me', hider.item, { ...me, pose: { R: p.plane.R, t: p.plane.t }, size: p.size });
      spot = [p.u / f.w, p.v / f.h];
    } else if (hider.step === 'sweep') {
      if (d.id !== 'me') { stage.compose(d.seq, 'me', 0, f.C); view = f; return; }
      hider.count = Math.max(hider.count, d.count); hider.warn = d.warn; hider.span = d.span; hider.rise = d.h;
      if (d.ok) hider.lostAt = 0; else hider.lostAt ||= now;
      hider.fade = clamp((hider.fade ?? 1) + (d.ok ? 0.2 : -0.12), 0, 1); alpha = hider.fade;
      if (d.P) stage.place('me', hider.item, { ...me, pose: d.P }); else alpha = 0;
      paintSweep();
      if (!canFinish() && !hider.nudged && now - hider.sweepAt > 4500) { hider.nudged = true; $('placeGuide').textContent = tr('제자리에서 돌리기만 하면 자리를 못 외워요. 옆으로 한 걸음 옮겨 주세요.'); }
      if (hider.count >= MAXKEYS() && canFinish() && now - hider.sweepAt > 2500) finishSweep();
    }
    setTime('placeTime');
  } else if (seekingNow()) alpha = seekStep(d, f, now);
  stage.compose(d.seq, 'me', alpha, f.C, hider?.step === 'place');
  view = f;
}
function seekStep(d, f, now) {
  const targets = myTargets(), dt = Math.min(200, now - seek.last); seek.last = now;
  if (d.id != null) { if (seek.id !== d.id) { seek.held = 0; seek.alpha = 0; } seek.id = d.id; }
  const a = seek.id != null && anchors.get(seek.id);
  if (d.near >= 6) seek.nearAt = now;
  if (d.hops !== seek.hops) { seek.hops = d.hops; seek.alpha = 0; }
  const real = Boolean(d.ok && d.sure >= 2 && d.age < 1700 && !d.cover && d.q > 0.35 && now - (seek.nearAt || -1e9) < 350); // 지도와 최근에 맞춰 봤고, 물건 바로 둘레가 지금 보이는 자리만 믿음
  let ring = 0, close = 0, say = '';
  if (a && d.P && targets.some((o) => o.id === seek.id) && !seek.foundWait.has(seek.id)) {
    seek.alpha = clamp(seek.alpha + (real ? dt / 160 : -dt / (d.ok ? 150 : 90)), 0, 1);
    const e = stage.place('me', a.meta.item, { pose: d.P, size: a.meta.size, yaw: a.meta.yaw, mode: a.meta.mode });
    const aim = aimState(d.P, f.K, a.meta.size, a.meta.mode);
    if (real) close = closeness(aim);
    // 그림이 아직 안 왔으면 보이지도 않는 물건을 찾은 셈이 되므로 잠깐(4초까지) 기다립니다
    if (e.obj) seek.noModel = 0; else seek.noModel ||= now;
    const h = holdStep(seek.held, seek.noModel && now - seek.noModel < 4000 ? 0 : dt, aim, real ? 0 : 9999);
    seek.held = h.held; ring = h.progress; seek.aim = aim;
    // 어디 있는지는 말해 주지 않습니다. 스스로 가운데에 담았을 때만 알려 줌
    seek.aimed = real && aim.centered ? (seek.aimed || 0) + dt : 0;
    if (ring > 0.4) say = '그대로 있어요'; else if (seek.aimed > 900 && !aim.big) say = '조금 더 가까이 가 봐요';
    if (aim.inView) spot = [aim.x / f.w, aim.y / f.h];
    if (h.found) {
      const id = seek.id;
      seek.foundWait.add(id);
      send('found', { id });
      setTimeout(() => seek && seek.foundWait.delete(id), 3000);
      seek.held = 0;
    }
  } else { stage.hide('me'); seek.alpha = 0; seek.held = Math.max(0, seek.held - dt * 2); spot = null; }
  say ||= seek.features !== undefined && seek.features < 90 ? '무늬가 안 보여요. 천천히, 밝은 곳을 비춰요' : '방을 천천히 비춰 보세요';
  if (say !== seek.said) { seek.said = say; $('seekGuide').textContent = tr(say); }
  const arc = Math.max(0, (ring - 0.22) / 0.78); // 스치듯 지나갈 때는 티 내지 않음
  if (arc !== seek.arc) { seek.arc = arc; $('ring').style.strokeDashoffset = String(289 * (1 - arc)); $('ring').style.opacity = arc > 0 ? 1 : 0; }
  setTime('seekTime');
  if (seek.radarUntil) {
    if (now > seek.radarUntil) { seek.radarUntil = 0; $('radar').classList.add('hidden'); paintSeek(); }
    else {
      let w = 0;
      for (const o of targets) {
        const x = anchors.get(o.id), s = seek.raw.get(o.id);
        if (x) w = Math.max(w, warmth(s?.m || 0, s?.raw || 0, o.id === seek.id ? close : 0, f.C && x.meta.pitch != null ? pitchDown(f.C) - x.meta.pitch : 90));
      }
      $('meter').style.width = `${Math.round(8 + w * 92)}%`;
      const word = tr(warmthWord(w)); if ($('radarWord').textContent !== word) $('radarWord').textContent = word;
    }
  }
  return seek.alpha;
}

// ---------- 연결 ----------
function needAnchors() {
  if (!me || state.phase !== 'playing' || !['ready', 'seek'].includes(state.sub)) return;
  const need = (state.objects || []).filter((o) => o.owner !== me.slot && !anchors.has(o.id)).map((o) => o.id);
  if (need.length && performance.now() - asked > 2500) { asked = performance.now(); send('pick', { need }); }
}
function join() {
  message('들어가는 중…', '큰 화면과 연결하고 있어요.');
  if (socket.connected) socket.emit('join', { role: 'controller', room: ROOM, token });
  else socket.connect();
}
socket.on('connect', () => { banner(''); if (started) socket.emit('join', { role: 'controller', room: ROOM, token }); });
socket.on('disconnect', () => { if (me) banner('서버 연결이 끊겼어요. 다시 잇는 중…'); });
socket.on('assigned', (p) => {
  if (!p || p.game !== 'treasure') { location.replace(`${PLAY_URL(p && p.game ? p.game : 'baseball')}?room=${encodeURIComponent((p && p.code) || ROOM)}`); return; }
  me = p; noRoomTries = 0;
  document.documentElement.style.setProperty('--c', p.color);
  for (const el of document.querySelectorAll('.meName')) el.textContent = p.name;
  render();
});
socket.on('players', (p) => {
  const mine = p?.players?.find((x) => me && x.slot === me.slot);
  if (mine) for (const el of document.querySelectorAll('.meName')) el.textContent = mine.name;
});
socket.on('ready_state', (st) => { readyInfo = st || null; readyList = st && Array.isArray(st.ready) ? st.ready : []; if (me && state.phase !== 'playing') renderWait(); });
socket.on('display_status', ({ connected } = {}) => banner(connected ? '' : '큰 화면이 꺼져 있어요. 다시 열리면 이어서 해요.'));
socket.on('no_room', () => {
  if (noRoomTries++ < 15) { message('방에 다시 연결하는 중', '잠시만 기다려 주세요.'); setTimeout(() => socket.connected && socket.emit('join', { role: 'controller', room: ROOM, token }), 2000); return; }
  message('방을 찾을 수 없어요', '큰 화면의 QR을 다시 찍어 주세요.');
});
socket.on('room_full', (d) => message(tr('{n}명이 꽉 찼어요', { n: (d && d.max) || 20 }), '빈자리가 생기면 다시 찍어 주세요.'));
socket.on('replaced', () => message('다른 탭에서 열었어요', '마지막으로 연 화면에서 조작해요.'));
socket.on('room_closed', () => message('방이 닫혔어요', '큰 화면의 새 QR을 찍어 주세요.'));
socket.on('game_state', (s) => {
  const prev = state;
  state = s && typeof s === 'object' ? s : { phase: 'lobby' };
  stateAt = performance.now();
  if (state.phase === 'playing' && (prev.phase !== 'playing' || prev.round !== state.round)) {
    lastResult = null; readyList = []; hider = null; seek = null;
    anchors.clear(); finder?.postMessage({ type: 'clear' }); tracker?.postMessage({ type: 'stop' }); lastTime = '';
    stage?.hide('me'); $('radar').classList.add('hidden');
  }
  if (hider && state.sub === 'hide' && me) { // 내 물건이 접수되면 다음 물건
    const n = (state.objects || []).filter((o) => o.owner === me.slot).length;
    if (hider.step === 'sent' && n >= hider.nth) { toast('숨겼어요'); $('btnSubmit').disabled = false; hider = null; }
  }
  render();
  needAnchors();
});
socket.on('anchor', (a) => {
  if (!a || typeof a.id !== 'number' || !a.meta || !Array.isArray(a.keys) || anchors.has(a.id)) return;
  anchors.set(a.id, a);
  loadAnchor(a);
  loadItem(a.meta.item).catch(() => {}); // 발견한 순간 바로 보이게 미리 받아 둠
  if (seek) paintSeek();
});
socket.on('fb', (f) => {
  if (!f) return;
  if (f.k === 'found') { celebrate(f.points); seek && (seek.id = null); }
  else if (f.k === 'bad') toast(f.text);
});
socket.on('cue', (c) => { if (c && c.text && me) toast(c.text, c); });
socket.on('result', (r) => { lastResult = r || null; if (state.phase !== 'playing') render(); });
setInterval(() => {
  needAnchors(); hideDeadline();
  $('hintTime').textContent = mmss(leftNow());
  if (state.phase === 'playing' && (state.sub === 'hide' || state.sub === 'ready')) $('eyesTime').textContent = mmss(leftNow());
  else if (state.sub === 'seek') $('eyesTime').textContent = mmss(leftNow());
  else $('eyesTime').textContent = '';
}, 300);

// ---------- 시작 ----------
$('btnGo').addEventListener('click', () => {
  if (!me || readyList.includes(me.slot)) return;
  if (send('start_game', {})) { readyList = [...readyList, me.slot]; renderWait(); } else toast('연결이 끊겼어요');
});
async function start() {
  if (started) return;
  started = true;
  $('btnStart').disabled = true;
  const motion = FAKE ? Promise.resolve('granted') : requestMotionPermission(); // iPhone 은 탭 안에서 바로 불러야 함
  navigator.wakeLock?.request('screen').catch(() => {});
  await motion;
  try {
    if (FAKE) { $('video').classList.add('hidden'); $('fake').classList.remove('hidden'); cam = await fakeCamera($('fake'), params.get('scene') || 'desk'); }
    else cam = await realCamera($('video'));
  } catch (e) {
    started = false; $('btnStart').disabled = false;
    message('카메라를 켜지 못했어요', '브라우저 설정에서 카메라를 허락해 주세요.', { label: '다시 해보기', onClick: () => { show('vStart'); } });
    return;
  }
  stage = createStage($('gl'), { preserve: FAKE, antialias: false });
  startWorker();
  requestAnimationFrame(tick);
  if (!ROOM) { message('방 코드가 없어요', '큰 화면의 QR을 찍어 주세요.'); return; }
  join();
}
$('btnStart').addEventListener('click', start);
document.addEventListener('visibilitychange', () => { if (!document.hidden && started) { navigator.wakeLock?.request('screen').catch(() => {}); if (cam && !cam.fake) $('video').play().catch(() => {}); } });
if (!window.isSecureContext) $('httpNote').classList.remove('hidden');
mountSwitcher($('langBox'), { reload: true, compact: true });
if (FAKE || params.has('debug')) {
  dbg = window.__treasurePhone = { get state() { return state; }, get me() { return me; }, get hider() { return hider; }, get seek() { return seek; }, get cam() { return cam; }, get stage() { return stage; }, get view() { return view; }, shown: () => view?.mark, anchors, choose, start, finishSweep };
  if (params.has('autostart')) start();
}
