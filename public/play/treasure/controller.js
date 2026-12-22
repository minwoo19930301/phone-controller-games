// AR 보물찾기 폰: 숨기기(물건 고르기 → 놓기 → 둘러 담기 → 힌트)와 찾기(카메라로 비춰 찾고 조준을 유지).
// 자리 맞추기는 전부 폰 안에서 합니다. 서버로는 특징점·물건·힌트만 가요(사진은 안 가요).
// 시험: ?fakecam=1&scene=desk|floor|kitchen  → window.__treasurePhone
import { createPhoneSettings } from '/common/phone-settings.js';
import { requestMotionPermission } from '/common/motion.js';
import { t as tr, mountSwitcher } from '/common/i18n.js';
import '/treasure/i18n.js';
import { ITEMS, itemOf, SCALE_MIN, SCALE_MAX } from '/treasure/items.mjs';
import { intrinsics, makePlane, decompose, rotatePose, upInCamera, upForPitch, pitchDown, aimState, holdStep, project, objectAxes } from '/treasure/pose.mjs';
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
let cam = null, stage = null, worker = null;
const anchors = new Map(); // id -> { id, meta }
let asked = 0;
let hider = null; // { step: 'pick'|'place'|'sweep'|'hint'|'done', ... }
let seek = null; // { pose, id, C, at, held, ... }
let busy = false, seq = 0, sentAt = 0;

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
  worker = new Worker('worker.js', { type: 'module' });
  worker.onmessage = ({ data }) => {
    busy = false;
    if (data.type === 'begin') onBegin(data);
    else if (data.type === 'sweep') onSweep(data);
    else if (data.type === 'export') onExport(data);
    else if (data.type === 'find') onFind(data);
  };
  worker.onerror = () => { busy = false; };
  for (const a of anchors.values()) worker.postMessage({ type: 'load', id: a.id, keys: a.keys });
}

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
  Object.assign(hider, { step: 'place', item: id, mode: hider.mode || 'flat', scale: 1, yaw: 0, u: null, v: null, G: null, score: null, count: 0 });
  $('scale').value = 100; $('yaw').value = 0; paintMode();
  $('placeBar').classList.remove('hidden'); $('sweepBar').classList.add('hidden');
  $('placeGuide').textContent = tr('끌어서 옮기고, 두 손가락으로 크기를 바꿔요');
  show('vPlace');
}
$('btnRepick').onclick = () => { if (!hider) return; hider.step = 'pick'; stage?.hide('me'); show('vPick'); };
const paintMode = () => { for (const x of document.querySelectorAll('[data-mode]')) x.classList.toggle('on', x.dataset.mode === hider.mode); };
for (const b of document.querySelectorAll('[data-mode]')) b.onclick = () => { if (hider) { hider.mode = b.dataset.mode; paintMode(); } };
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
  const K = intrinsics(f.w, f.h);
  const u = hider.u ?? f.w / 2, v = hider.v ?? f.h * 0.58;
  const up = f.C ? upInCamera(f.C) : upForPitch(hider.mode === 'wall' ? 5 : 45);
  const plane = makePlane(K, u, v, up, hider.mode);
  // 처음 크기: 0.8m 앞에 있다고 치고 실제 크기를 옮깁니다(크기 손잡이로 0.55~2.4배)
  const size = clamp((itemOf(hider.item).h / 0.8) * plane.dist, 0.14 * plane.dist, 0.55 * plane.dist) * clamp(hider.scale, SCALE_MIN, SCALE_MAX);
  return { K, plane, size, u, v };
}
$('btnPlace').onclick = () => {
  if (!hider || hider.step !== 'place' || !cam) return;
  const f = cam.frame();
  if (!f) return;
  const p = placement(f);
  Object.assign(hider, { step: 'sweep', K: p.K, G: p.plane.G, size: p.size, u: p.u, v: p.v, pose: { R: p.plane.R, t: p.plane.t }, C: f.C, pitch: f.C ? pitchDown(f.C) : null, count: 1, lostAt: 0 });
  busy = true; sentAt = performance.now();
  worker.postMessage({ type: 'begin', rgba: f.rgba, w: f.w, h: f.h, G: p.plane.G, u: p.u, v: p.v });
  $('placeBar').classList.add('hidden'); $('sweepBar').classList.remove('hidden');
  $('placeGuide').textContent = tr('폰을 천천히 좌우, 위아래로 움직여 주세요. 한 걸음 물러서서도 비춰요.');
  paintSweep();
};
// 숨길 물건이 많으면 물건 하나의 전송량을 줄입니다
const manyObjects = () => (state.mode === 'all' ? state.players || 1 : 1) * (state.count || 1);
const MAXKEYS = () => (manyObjects() > 12 ? 4 : manyObjects() > 6 ? 6 : 8);
function onBegin(d) { if (!hider) return; hider.score = d.score; paintSweep(); }
function onSweep(d) {
  if (!hider || hider.step !== 'sweep' || d.seq !== seq) return;
  if (d.ok && d.G) {
    const p = decompose(d.G, hider.K);
    hider.pose = p; hider.C = hider.frameC; hider.lostAt = 0;
  } else if (!hider.lostAt) hider.lostAt = performance.now();
  hider.count = d.count;
  paintSweep();
  if (d.count >= MAXKEYS()) finishSweep();
}
const canFinish = () => Boolean(hider?.score) && hider.score.level !== 'plain' && hider.count >= 3;
function paintSweep() {
  const max = MAXKEYS(), s = hider.score;
  $('dots').innerHTML = Array.from({ length: max }, (_, i) => `<i class="${i < hider.count ? 'on' : ''}"></i>`).join('');
  const q = $('quality');
  if (!s) q.textContent = tr('자리를 살펴보는 중');
  else {
    const bad = s.level === 'plain', lost = !bad && hider.lostAt && performance.now() - hider.lostAt > 1200;
    q.className = `quality ${bad || lost ? 'plain' : s.level}`;
    q.textContent = tr(lost ? (s.repeat && hider.count < 3 ? '똑같은 무늬가 되풀이돼서 헷갈려요. 다른 곳에 다시 놓아요' : '자리를 놓쳤어요. 처음 비춘 쪽을 다시 천천히 비춰요') : s.level === 'good' ? '찾기 좋은 자리예요' : s.level === 'fair' ? '조금 밋밋해요. 더 많이 둘러 담아 주세요' : '너무 밋밋해서 못 찾을 수 있어요. 무늬 있는 곳에 다시 놓아요');
  }
  $('btnSweepDone').disabled = !canFinish();
}
$('btnRedo').onclick = () => { if (hider) choose(hider.item); };
$('btnSweepDone').onclick = () => finishSweep();
function finishSweep() {
  if (!hider || hider.step !== 'sweep' || !canFinish()) return;
  hider.step = 'exporting';
  worker.postMessage({ type: 'export', max: MAXKEYS(), features: manyObjects() > 12 ? 200 : manyObjects() > 6 ? 240 : 300 });
}
function onExport(d) {
  if (!hider || hider.step !== 'exporting') return;
  hider.keys = d.keys;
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
  if (hider.step === 'sweep' && left < 4000) finishSweep();
  else if (hider.step === 'hint' && left < 2500) $('btnSubmit').click();
}
$('btnSubmit').onclick = () => {
  if (!hider || hider.step !== 'hint') return;
  const meta = { item: hider.item, mode: hider.mode, size: Number(hider.size.toPrecision(5)), yaw: Number(hider.yaw.toFixed(3)), pitch: hider.pitch == null ? null : Math.round(hider.pitch), area: hider.area, words: $('words').value.trim().slice(0, 20), level: hider.score.level };
  if (!send('place', { meta, keys: hider.keys })) { toast('연결이 끊겼어요'); return; }
  hider.step = 'sent';
  $('btnSubmit').disabled = true;
  setTimeout(() => { $('btnSubmit').disabled = false; if (hider && hider.step === 'sent') hider.step = 'hint'; }, 4000);
};

// ---------- 찾기 ----------
function startSeek() {
  seek = { id: null, pose: null, C: null, at: 0, held: 0, last: performance.now(), radarUntil: 0, raw: new Map(), used: new Set(), foundWait: new Set() };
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

function onFind(d) {
  if (!seek || d.seq !== seq) return;
  seek.features = d.features; seek.ms = d.ms;
  let best = null;
  for (const r of d.results) {
    // 한 번에 일부 키프레임만 보므로 값을 천천히 식힙니다
    const prev = seek.raw.get(r.id) || { m: 0, raw: 0 };
    seek.raw.set(r.id, { m: Math.max(r.m, prev.m * 0.85), raw: Math.max(r.ok ? 60 : r.raw, prev.raw * 0.85) });
    if (r.ok && (!best || r.inliers > best.inliers)) best = r;
  }
  if (!best) return;
  const pose = decompose(best.G, seek.K);
  const fresh = seek.id === best.id && seek.pose && performance.now() - seek.at < 500;
  if (fresh) { // 살짝 떨리는 것을 줄임
    const old = seek.C && seek.frameC ? rotatePose(seek.pose, seek.C, seek.frameC) : seek.pose;
    const k = 0.65;
    pose.t = pose.t.map((v, i) => old.t[i] + (v - old.t[i]) * k);
  }
  if (seek.id !== best.id) seek.held = 0;
  Object.assign(seek, { id: best.id, pose, C: seek.frameC, at: performance.now(), inliers: best.inliers });
}
function celebrate(points) {
  $('burstT').textContent = tr('찾았어요!');
  $('burstB').textContent = tr('+{n}점', { n: points });
  $('burst').classList.remove('hidden');
  setTimeout(() => $('burst').classList.add('hidden'), 1800);
}

// ---------- 반복 ----------
let lightN = 0, lastF = null;
function tick() {
  requestAnimationFrame(tick);
  const now = performance.now();
  if (!cam || !stage) return;
  const placing = hider && (hider.step === 'place' || hider.step === 'sweep');
  const seeking = seek && state.sub === 'seek';
  if (!placing && !seeking) return;
  if (!lastF || now - lastF.at > (busy ? 120 : 45)) {
    const f = cam.frame();
    if (!f) return;
    lastF = { ...f, at: now };
    if (lightN++ % 4 === 0) stage.matchLight(f.rgba, f.w, f.h);
  }
  const f = lastF;
  const K = intrinsics(f.w, f.h);
  if (stage.kw !== f.w || stage.kh !== f.h) { stage.setIntrinsics(K, 1.5); stage.kw = f.w; stage.kh = f.h; }
  const C = cam.orientation;
  if (busy && now - sentAt > 6000) busy = false;

  if (placing) {
    if (hider.step === 'place') {
      const p = placement({ ...f, C });
      hider.K = p.K;
      stage.place('me', hider.item, { pose: { R: p.plane.R, t: p.plane.t }, size: p.size, yaw: hider.yaw, mode: hider.mode });
    } else {
      if (!busy) {
        busy = true; sentAt = now; hider.frameC = f.C;
        worker.postMessage({ type: 'sweep', rgba: f.rgba, w: f.w, h: f.h, seq: ++seq, max: MAXKEYS() });
        lastF = null;
      }
      const pose = hider.C && C ? rotatePose(hider.pose, hider.C, C) : hider.pose;
      if (hider.lostAt && now - hider.lostAt > 1500) stage.hide('me');
      else stage.place('me', hider.item, { pose, size: hider.size, yaw: hider.yaw, mode: hider.mode });
    }
    $('placeTime').textContent = mmss(leftNow());
  }

  if (seeking) {
    const targets = myTargets();
    if (!busy && targets.length) {
      busy = true; sentAt = now; seek.frameC = f.C; seek.K = K;
      worker.postMessage({ type: 'find', rgba: f.rgba, w: f.w, h: f.h, seq: ++seq, ids: targets.map((o) => o.id) });
      lastF = null;
    }
    const dt = now - seek.last; seek.last = now;
    const a = seek.id != null && anchors.get(seek.id);
    const age = now - seek.at;
    let ring = 0, close = 0;
    if (a && seek.pose && age < 1600 && targets.some((o) => o.id === seek.id) && !seek.foundWait.has(seek.id)) {
      const pose = seek.C && C ? rotatePose(seek.pose, seek.C, C) : seek.pose;
      const aim = aimState(pose, K, a.meta.size, a.meta.mode);
      const e = stage.place('me', a.meta.item, { pose, size: a.meta.size, yaw: a.meta.yaw, mode: a.meta.mode });
      close = closeness(aim);
      // 그림이 아직 안 왔으면 보이지도 않는 물건을 찾은 셈이 되므로 잠깐(4초까지) 기다립니다
      if (e.obj) seek.noModel = 0; else seek.noModel ||= now;
      const h = holdStep(seek.held, seek.noModel && now - seek.noModel < 4000 ? 0 : dt, aim, age);
      seek.held = h.held; ring = h.progress; seek.aim = aim;
      $('seekGuide').textContent = tr(!aim.inView ? '바로 근처예요! 조금만 돌려 봐요' : !aim.big ? '보여요! 더 가까이 가요' : !aim.centered ? '가운데 네모에 담아요' : '그대로 있어요');
      if (h.found) {
        seek.foundWait.add(seek.id);
        send('found', { id: seek.id });
        const id = seek.id;
        setTimeout(() => seek && seek.foundWait.delete(id), 3000);
        seek.held = 0;
      }
    } else {
      stage.hide('me');
      seek.held = Math.max(0, seek.held - dt * 2);
      $('seekGuide').textContent = tr(seek.features !== undefined && seek.features < 60 ? '무늬가 안 보여요. 천천히, 밝은 곳을 비춰요' : '방을 천천히 비춰 보세요');
    }
    $('ring').style.strokeDashoffset = String(289 * (1 - ring));
    $('seekTime').textContent = mmss(leftNow());
    if (seek.radarUntil) {
      if (now > seek.radarUntil) { seek.radarUntil = 0; $('radar').classList.add('hidden'); paintSeek(); }
      else {
        let w = 0;
        for (const o of targets) {
          const x = anchors.get(o.id);
          const s = seek.raw.get(o.id);
          if (x) w = Math.max(w, warmth(s?.m || 0, s?.raw || 0, o.id === seek.id ? close : 0, C && x.meta.pitch != null ? pitchDown(C) - x.meta.pitch : 90));
        }
        $('meter').style.width = `${Math.round(8 + w * 92)}%`;
        $('radarWord').textContent = tr(warmthWord(w));
      }
    }
  }
  stage.render();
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
    anchors.clear(); worker?.postMessage({ type: 'clear' });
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
  worker?.postMessage({ type: 'load', id: a.id, keys: a.keys });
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
  stage = createStage($('gl'), { preserve: FAKE });
  startWorker();
  requestAnimationFrame(tick);
  if (!ROOM) { message('방 코드가 없어요', '큰 화면의 QR을 찍어 주세요.'); return; }
  join();
}
$('btnStart').addEventListener('click', start);
document.addEventListener('visibilitychange', () => { if (!document.hidden && started) { navigator.wakeLock?.request('screen').catch(() => {}); if (cam && !cam.fake) $('video').play().catch(() => {}); } });
if (!window.isSecureContext) $('httpNote').classList.remove('hidden');
mountSwitcher($('langBox'), { reload: true, compact: true });
if (FAKE) {
  window.__treasurePhone = { get state() { return state; }, get me() { return me; }, get hider() { return hider; }, get seek() { return seek; }, get cam() { return cam; }, anchors, choose, start, finishSweep };
  if (params.has('autostart')) start();
}
