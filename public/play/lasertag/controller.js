// HUE CLASH 폰. 뒤 카메라에서 사람을 찾고(EfficientDet), 조준점 아래 사람의 옷 색 특징값을 큰 화면에 보냅니다.
// 사진·영상은 이 폰에서만 처리합니다. 보내는 것은 특징값(숫자 28개 × 상·하의)과 색 두 개뿐입니다. 판정은 큰 화면이 합니다.
// 폰 → 화면: profile · fire · reload · status(volatile) · team · calibrate · start_game
// 화면 → 폰: game_state · roster · fb · hit · cue · result
// 시험: ?fakecam=1&scene=1&look=0.5,0.4 (카메라 대신 예시 사진) &auto=1 (시작 탭 생략) &debug  window.__ltPhone
import { createPhoneSettings } from '/common/phone-settings.js';
import { createEffects } from '/lasertag/audio.mjs';
import { t, lang, mountSwitcher } from '/common/i18n.js';
import '/lasertag/i18n.js';
import * as L from '/lasertag/logic.mjs';
import { createArPerson } from '/common/ar-person/ar-person.js';
import { createGun } from './gun.js';
import { cameraCrop, measureLight, lightField, lightMeter, freshTrack, steadyBox, cameraTilt, aimLock, pinTo, pinAt } from './optics.mjs';

// 사전이 있는 언어(en·ja·zh)는 브라우저 자동 번역이 다시 건드리지 않게 막습니다(번역된 글을 한 번 더 옮겨 깨뜨립니다).
if (['en', 'ja', 'zh'].includes(lang())) document.documentElement.classList.add('notranslate');
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const ROOM = (params.get('room') || '').toUpperCase();
const FAKE = params.has('fakecam');
const DEBUG = params.has('debug');
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const WCOL = ['#57f0ff', '#ffb13d', '#d68bff'];
const CAPTURE_SEC = 4, SELF_SEC = 7; // 찍히는 사람이 자리를 잡는 시간
const TILT_LOW = 38, TILT_HIGH = 58; // 아래로 숙이면 장전(실폰 검증 전)

let token = null;
try { token = localStorage.getItem('pcg-token'); } catch (e) {}
if (!token) { token = Math.random().toString(36).slice(2) + Date.now().toString(36); try { localStorage.setItem('pcg-token', token); } catch (e) {} }
const socket = io({ autoConnect: false, transports: ['websocket', 'polling'], tryAllTransports: true });
let assigned = false, displayOn = true, away = false, paused = false, closed = false;
let retryTimer, wakeLock;
const online = () => assigned && socket.connected && displayOn && !closed && !paused && !document.hidden;
function send(event, data, volatile) { if (!online()) return false; (volatile ? socket.volatile : socket).emit('c2d', { event, data }); return true; }

mountSwitcher($('langBox'), { reload: true, compact: true });
$('room').textContent = ROOM ? t('방 {code}', { code: ROOM }) : '';
const ps = createPhoneSettings();
ps.attach(socket); ps.mount($('setBox'), { compact: true }); ps.bindReady($('btnGo'));

// ---------- 상태 ----------
let me = null, started = false, noRoomTries = 0;
let state = { phase: 'lobby' }, stateAt = 0;
let roster = [];
let readyList = [], readyInfo = null, lastResult = null;
let profile = null; // { d, cu, cl }
try { const p = JSON.parse(sessionStorage.getItem('pcg-lt-profile') || 'null'); if (p && L.validDescriptor(p.d)) profile = p; } catch (e) {}
let myTeam = 'A';
const my = { hp: L.HP, ammo: L.WEAPONS.map((g) => g.mag), w: 0, reloadW: -1, reloadEnd: 0, kills: 0, downUntil: 0, safeUntil: 0, nextShot: 0 };
let gun = null, loaded = false, camOk = false;
let capture = null; // { self, text }
let redo = false; // 옷 다시 찍기를 눌렀지만 아직 새로 찍지 않음(예전 옷은 그대로 씁니다)

// ---------- 안내 ----------
let netText = '', camText = '';
let toastT = null;
function toast(text, ms = 1800, vars) {
  const el = $('toast'); el.textContent = t(text, vars); el.classList.remove('hidden');
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.add('hidden'), ms);
}
function paintBanner() {
  const text = netText || camText;
  $('bannerText').textContent = text ? t(text) : '';
  $('btnCamera').classList.toggle('hidden', Boolean(netText) || !camDenied);
  $('banner').classList.toggle('hidden', !text);
}
function banner(text) { netText = text; paintBanner(); }
function cameraBanner(text) { if (camText !== text) { camText = text; paintBanner(); } }
function page(id) { for (const v of ['vStart', 'vLoad', 'vMsg']) $(v).classList.toggle('hidden', v !== id); if (id) { $('vWait').classList.add('hidden'); $('hud').classList.add('hidden'); } }
function message(title, body, btn) {
  $('msgT').textContent = t(title); $('msgB').textContent = body ? t(body) : '';
  const b = $('btnMsg'); b.classList.toggle('hidden', !btn);
  if (btn) { b.textContent = t(btn.label); b.onclick = btn.onClick; }
  page('vMsg');
}

// ---------- 소리 ----------
const effects = createEffects(['scifi/laser-shot', 'gun/shot', 'gun/reload', 'gun/empty', 'gun/impact', 'ui/ding', 'ui/fail', 'ui/success', 'ui/countdown']);
const { audio, beep, play } = effects;
function shotSound(w) {
  if (w === 0) { if (!play('scifi/laser-shot', { rate: 1.35, gain: 0.7, jitter: 0.04 })) beep(1500, 260, 0.12); }
  else if (w === 1) { if (!play('gun/shot', { rate: 0.78, gain: 0.9 })) beep(420, 60, 0.22, 'square'); beep(180, 50, 0.18, 'square', 0.12); }
  else { if (!play('scifi/laser-shot', { rate: 0.62, gain: 0.9 })) beep(900, 90, 0.4); beep(2600, 180, 0.45, 'triangle', 0.14); }
}

// ---------- 화면 섬광 ----------
let edgeT = null, dirT = null;
function edge(color, ms = 160) {
  const e = $('edge'); e.style.setProperty('--edge', color); e.classList.add('on');
  clearTimeout(edgeT); edgeT = setTimeout(() => e.classList.remove('on'), ms);
}
function hitDirection(deg, color) {
  const d = $('dir'); d.style.setProperty('--edge', color); d.style.transform = `rotate(${deg}deg)`; d.classList.add('on');
  clearTimeout(dirT); dirT = setTimeout(() => d.classList.remove('on'), 900);
}

// ---------- 방향 센서: 장전(숙이기)·맞은 방향(나침반) ----------
let lastYaw, lastTilt;
let sensorsOn = false, absolute = false; // absolute: 북쪽 기준 값이 정말 오는 폰(나침반 없는 폰은 안 옵니다)
let tiltArmed = false, lowSince = 0, heading = null, headingOffset = null;
const RD = Math.PI / 180;
// 뒤 카메라가 향하는 방위(자이로 기준, 임의의 북쪽)
function cameraYaw(a, b, g) {
  const ca = Math.cos(a * RD), sa = Math.sin(a * RD), cb = Math.cos(b * RD), sb = Math.sin(b * RD), cg = Math.cos(g * RD), sg = Math.sin(g * RD);
  const x = -(ca * sg + sa * sb * cg), y = -(sa * sg - ca * sb * cg);
  return (Math.atan2(x, y) / RD + 360) % 360;
}
function onAbsolute(e) {
  if (e.beta != null && online()) absolute = true;
  onOrientation(e);
}
function onRelative(e) {
  if (!absolute || typeof e.webkitCompassHeading === 'number') onOrientation(e);
}
function onOrientation(e) {
  if (e.beta == null || !online()) return;
  const now = performance.now();
  const tilt = cameraTilt(e.beta, e.gamma || 0);
  if (tilt > TILT_HIGH) { tiltArmed = true; lowSince = 0; }
  else if (tilt < TILT_LOW && tiltArmed) { if (!lowSince) lowSince = now; else if (now - lowSince > 220) { tiltArmed = false; doReload(); } }
  else lowSince = 0;
  if (e.alpha == null) return;
  const yaw = cameraYaw(e.alpha, e.beta, e.gamma || 0);
  if (gun && lastYaw != null) gun.sway((yaw - lastYaw + 540) % 360 - 180, tilt - lastTilt);
  lastYaw = yaw; lastTilt = tilt;
  if (typeof e.webkitCompassHeading === 'number' && e.webkitCompassHeading >= 0) {
    // iOS: alpha 는 임의 기준이라, 눕혀 들었을 때(값이 믿을 만할 때) 나침반과의 차이를 잡아 둡니다.
    if (Math.abs(e.beta) < 55) headingOffset = (e.webkitCompassHeading - (360 - e.alpha) + 720) % 360;
    heading = headingOffset == null ? null : (yaw + headingOffset) % 360;
  } else if (e.absolute) heading = yaw;
}

// ---------- 카메라·사람 알아보기 (/common/ar-person) ----------
const look = (params.get('look') || '0.5,0.4').split(',').map(Number);
const ap = createArPerson({ video: $('cam'), canvas: $('fake'), view: $('view'), outline: true, fake: FAKE ? { scene: params.get('scene') || 1, look, zoom: Number(params.get('zoom')) || 1.3 } : null });
if (FAKE) { $('fake').classList.remove('hidden'); $('cam').classList.add('hidden'); }
let opening = 0, cameraTurn = 0, requested = false, reopenAt = 0, camDenied = false;
const sample = document.createElement('canvas'); sample.width = sample.height = 8;
const sampler = sample.getContext('2d', { willReadFrequently: true });
let meter = lightMeter(), light = null, sampleAt = 0, lastSeen = 0;
function sampleCamera(now) {
  if (now < sampleAt || document.hidden) return;
  sampleAt = now + 300;
  const src = ap.camera.el;
  if (camOk && !opening && (src.readyState == null || src.readyState >= 2)) {
    const { w, h } = ap.camera.size();
    const crop = cameraCrop(w, h, innerWidth, innerHeight);
    if (crop) {
      sampler.drawImage(src, crop.x, crop.y, crop.w, crop.h, 0, 0, 8, 8);
      light = measureLight(sampler.getImageData(0, 0, 8, 8).data);
      if (ap.picture) light.field = lightField(ap.picture);
      if (ap.camera.mirrored) light.direction *= -1;
      meter.update(light.level, now);
    }
  }
  const playing = state.phase === 'playing' && !$('hud').classList.contains('hidden');
  if (!playing || ap.tracks.length || my.downUntil > now || state.sub === 'intro') lastSeen = now;
  const tip = $('cameraHint');
  const text = !playing || my.downUntil > now || opening || camText || netText ? ''
    : meter.dark ? t('조명이 어두워요. 밝은 곳으로 이동해 주세요')
      : now - lastSeen > 2200 ? t('화면 가운데에 상대를 맞춰요') : '';
  if (tip.textContent !== text) {
    tip.textContent = text;
    tip.classList.toggle('dim', meter.dark);
  }
}
async function openCamera(face) {
  requested = true;
  if (paused || closed) return false;
  const turn = ++cameraTurn;
  opening = turn;
  camOk = false;
  try {
    await ap.openCamera(face);
    // camera.stop() also cancels a pending getUserMedia request. Ignore
    // that request's eventual resolution, including a late permission error.
    if (turn !== cameraTurn) return false;
    camDenied = false;
  } catch (e) {
    if (turn !== cameraTurn) return false;
    camDenied = e.name === 'NotAllowedError' || e.name === 'SecurityError';
    throw e;
  } finally {
    if (turn === cameraTurn) { opening = 0; reopenAt = performance.now(); }
  }
  meter = lightMeter(); light = null; sampleAt = 0;
  cameraBanner('');
  $('stage').classList.toggle('mirror', face === 'user' && !FAKE);
  camOk = true;
  return true;
}
// 둘이서 옷 등록 없이 하는 판에 내가 있는지(큰 화면이 정합니다)
const duel = () => { const mine = me && roster.find((p) => p.s === me.slot); return Boolean(mine && mine.x); };
function syncRoster() {
  const two = duel();
  ap.setRoster(roster.filter((p) => !two || p.x).map((p) => ({ slot: p.s, d: p.d })), { self: me && me.slot, anyPerson: two });
}
// 전화·다른 앱 때문에 카메라가 멈추면 알리고 다시 켭니다.
function watchCamera() {
  if (FAKE || !loaded || !online() || opening) return;
  if (!camDenied && camOk && !ap.cameraStalled) { cameraBanner(''); return; }
  releaseFire();
  cameraBanner(camDenied ? '카메라가 꺼졌어요. 브라우저 설정에서 허용해 주세요' : '카메라가 멈췄어요. 다시 켜는 중…');
  if (!camDenied && performance.now() - reopenAt > 4000) openCamera(capture?.self ? 'user' : 'environment').catch(() => {});
}
$('btnCamera').onclick = () => {
  if (!opening) openCamera(capture?.self ? 'user' : 'environment').catch(watchCamera);
};
const personOf = (slot) => (slot == null ? null : roster.find((p) => p.s === slot) || null);

// ---------- 옷 등록 ----------
async function startCapture(self) {
  if (!online() || !loaded || capture || opening) return;
  audio();
  try { if (!await openCamera(self ? 'user' : 'environment')) return; } catch (e) {
    toast('카메라를 바꾸지 못했어요');
    if (self) openCamera('environment').catch(() => {}); // 바꾸려고 뒤 카메라를 이미 놓았습니다
    return;
  }
  const sec = params.has('quick') ? 0.6 : self ? SELF_SEC : CAPTURE_SEC;
  capture = { self, text: '' };
  const mine = capture;
  $('guide').classList.remove('hidden'); $('vWait').classList.add('hidden');
  const got = await ap.register({ seconds: sec, onState: ({ left, visible }) => {
    const text = meter.dark ? t('조명이 어두워요. 밝은 곳으로 이동해 주세요')
      : left > 0 ? t('몸 전체가 보이게 서요 · {n}', { n: left }) : visible ? t('그대로 있어요') : t('사람이 안 보여요. 두세 걸음 떨어져요');
    if (text !== mine.text) { mine.text = text; $('guideT').textContent = text; if (left > 0 && left <= 3) beep(880, 880, 0.08, 'sine', 0.1); }
  } });
  if (got && !mine.cancelled && !meter.dark) {
    profile = got; redo = false;
    try { sessionStorage.setItem('pcg-lt-profile', JSON.stringify(profile)); } catch (e) {}
    send('profile', profile);
    if (!play('ui/success', { gain: 0.8 })) beep(660, 1320, 0.2, 'sine');
    toast('옷 등록을 마쳤어요', 2000);
  } else if (!mine.cancelled) toast('등록하지 못했어요. 밝은 곳에서 다시 해 주세요', 2600);
  capture = null;
  $('guide').classList.add('hidden');
  if (self && !FAKE && !paused && !closed) openCamera('environment').catch(() => {});
  render();
}
function endCapture() { if (capture) capture.cancelled = true; ap.cancelRegister(); }

// ---------- 오버레이 ----------
const ov = $('ov'), og = ov.getContext('2d');
let numbers = [], view = { W: 0, H: 0, dpr: 1 };
let projected = new Map(), lastDraw = 0, fallbackShot = null;
function layoutView() {
  const W = innerWidth, H = innerHeight;
  const dpr = Math.min(devicePixelRatio || 1, 2, Math.sqrt(1550000 / (W * H)));
  const compact = W > H && H <= 520 && !$('hud').classList.contains('hidden');
  const header = compact && ($('cameraHint').textContent ? $('cameraHint') : state.mode === 'team' ? $('teamLine') : $('clock'));
  if (view.W === W && view.H === H && view.dpr === dpr && view.header === header) return;
  if (view.W !== W || view.H !== H) projected.clear();
  if (ov.width !== Math.round(W * dpr) || ov.height !== Math.round(H * dpr)) { ov.width = Math.round(W * dpr); ov.height = Math.round(H * dpr); }
  view = { W, H, dpr, header };
  // 작은 가로 화면에서는 노치와 장전·무기 버튼을 뺀 곳에 이름을 붙입니다.
  // 화면 회전이나 HUD 변경 때만 실제 위치를 읽습니다.
  if (compact) {
    view.top = header.getBoundingClientRect().bottom + 6;
    view.weapons = $('weapons').getBoundingClientRect();
    view.reload = $('btnReload').getBoundingClientRect();
    view.fire = $('btnFire').getBoundingClientRect();
  }
}
const screenBox = (b) => ap.toScreen(b, view.W, view.H);
const lock = aimLock();
function target(now = performance.now()) {
  if (!camOk || opening || camDenied || ap.cameraStalled) { lock.clear(); return null; }
  const hit = lock.update((hold, only) => {
    const h = ap.aim({ pad: L.WEAPONS[my.w].pad, hold, only });
    return h && freshTrack(h.track, now, reopenAt, ap.info.ms) ? h : null;
  }, now);
  return hit && { ...hit, who: personOf(hit.slot) };
}
function stance(p) {
  if (!p) return 'unknown';
  if (state.mode === 'team' && p.t === myTeam) return 'friend';
  if (p.down) return 'down';
  if (p.prot) return 'shield';
  return 'enemy';
}
function brackets(r, color, len, lw) {
  og.strokeStyle = color; og.lineWidth = lw; og.lineCap = 'square';
  og.beginPath();
  for (const [x, y, dx, dy] of [[r.x, r.y, 1, 1], [r.x + r.w, r.y, -1, 1], [r.x, r.y + r.h, 1, -1], [r.x + r.w, r.y + r.h, -1, -1]]) { og.moveTo(x + dx * len, y); og.lineTo(x, y); og.lineTo(x, y + dy * len); }
  og.stroke();
}
function pill(x, y, text, color, sub, locked) {
  og.font = '900 15px "Pretendard Variable", sans-serif';
  let tw = og.measureText(text).width;
  if (sub) { og.font = '800 11px "Pretendard Variable", sans-serif'; tw = Math.max(tw, og.measureText(sub).width); og.font = '900 15px "Pretendard Variable", sans-serif'; }
  let w = Math.min(view.W - 20, tw + 26);
  const h = sub ? 38 : 26;
  if (view.header) {
    const { weapons, reload, fire, top } = view;
    const maxY = view.H / 2 - 59 - h;
    if (maxY < top) {
      // 시계와 조준점 사이가 좁으면 조준한 상대 정보를 조준점 옆에 둡니다.
      if (!locked) return;
      x = view.W / 2 + 61;
      w = Math.min(w, fire.left - x - 7);
      if (w < 42) return;
      y = (view.H - h) / 2;
    } else {
      // 가까운 상대의 머리가 화면 위로 걸치면 얼굴 옆으로 비킵니다.
      if (locked && y - h < top && y > -view.H * 0.22 && x + w + 80 < fire.left) x += 72;
      else x = clamp(x - w / 2, weapons.left, fire.right - w);
      y = clamp(y - h, Math.max(top, Math.min(96, maxY)), maxY);
      if (!locked && ((x < weapons.right && y + h >= weapons.top) || (x + w > reload.left && y + h >= reload.top))) return;
    }
  } else {
    x = clamp(x - w / 2, 8, view.W - w - 8); y = clamp(y - h, 96, view.H - 200);
  }
  og.fillStyle = 'rgba(8,10,22,.78)'; og.beginPath(); og.roundRect(x, y, w, h, 3); og.fill();
  og.fillStyle = color; og.fillRect(x, y + 4, 4, h - 8);
  og.fillStyle = '#fff'; og.textAlign = 'center'; og.textBaseline = 'middle'; og.fillText(text, x + w / 2 + 2, y + 13, w - 14);
  if (sub) { og.font = '800 11px "Pretendard Variable", sans-serif'; og.fillStyle = color; og.fillText(sub, x + w / 2 + 2, y + 28, w - 14); }
}
function draw(now) {
  layoutView();
  og.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  og.clearRect(0, 0, view.W, view.H);
  const playing = state.phase === 'playing' && !$('hud').classList.contains('hidden'); // 옷 등록 중에는 조준 표시를 그리지 않습니다
  const tg = playing ? target(now) : null;
  people = [];
  const registering = capture && ap.registrationTarget();
  const dt = (now - lastDraw) / 1000, boxes = new Map(), ms = ap.info.ms;
  lastDraw = now;
  for (const tr of ap.tracks) {
    if (!camOk || opening || camDenied || ap.cameraStalled || !freshTrack(tr, now, reopenAt, ms)) continue;
    // 자리는 지금 보이는 장면 그대로 쓰고, 크기만 부드럽게 바꿉니다.
    const raw = screenBox(tr.box), size = steadyBox(projected.get(tr.id), raw, dt / 3), cx = raw.x + raw.w / 2;
    const r = { x: cx - size.w / 2, y: raw.y, w: size.w, h: size.h };
    r.tall = r.h * (tr.box.tall || tr.box.h) / tr.box.h;
    boxes.set(tr.id, r);
    const locked = tg && tg.track === tr;
    const p = playing ? personOf(tr.slot) : null, st = stance(p);
    if (playing) keepPerson(tr, r, p, st, locked, tg, dt);
    // 둘이서 옷 등록을 건너뛴 경우 중앙의 한 사람만 식별한다.
    if (playing && !locked && (duel() || r.x + r.w < 32 || r.x > view.W - 32)) continue;
    const color = p ? p.c : 'rgba(255,255,255,.75)';
    if (playing) {
      // 윤곽 빛을 못 그리는 폰에서만 네모로 표시합니다.
      if (locked && (!gun || gun.lost)) {
        og.save(); og.shadowColor = '#050a0edb'; og.shadowBlur = 3;
        brackets(r, st === 'friend' ? '#7ef0a0' : st === 'down' ? '#8b93a8' : color, Math.min(26, r.w * 0.24), 2.6);
        og.restore();
      }
      if (!p && (meter.dark || !locked)) continue; // 지나가는 사람에게는 아무것도 붙이지 않습니다
      const name = p ? p.n : duel() ? t('상대') : tr.why === 'unsure' ? '?' : t('모르는 사람');
      const sub = st === 'friend' ? t('같은 편') : st === 'down' ? t('다운') : st === 'shield' ? t('보호 중') : locked && p ? t(tg.zone === 'torso' ? '몸통 조준' : '팔다리 조준') : !p && tr.why === 'unsure' ? t('비슷해서 헷갈려요') : '';
      const range = locked && p ? '  ·  ≈' + L.distanceFor(tg.size).toFixed(1) + ' m' : '';
      pill(r.x + r.w / 2, r.y - Math.max(6, r.tall * 0.035), name, p ? p.c : '#8b93a8', sub + range, locked);
    } else if (tr === registering) { og.save(); og.shadowColor = '#57f0ff'; og.shadowBlur = 14; brackets(r, '#57f0ff', 30, 4); og.restore(); }
  }
  projected = boxes;
  for (const id of glow.keys()) if (!boxes.has(id)) glow.delete(id);
  // A lost or unavailable WebGL context must not prevent camera play.
  if (playing && fallbackShot) {
    const f = fallbackShot, alpha = 1 - (now - f.at) / f.life;
    if (alpha <= 0) fallbackShot = null;
    else {
      og.save(); og.globalAlpha = Math.min(1, alpha);
      og.shadowColor = f.color; og.shadowBlur = 14;
      og.strokeStyle = f.color; og.lineWidth = 4;
      og.beginPath(); og.moveTo(view.W * 0.58, view.H); og.lineTo(view.W / 2, view.H / 2); og.stroke();
      og.strokeStyle = 'white'; og.lineWidth = 1.5; og.stroke(); og.restore();
    }
  }
  // 조준점
  if (playing && my.downUntil <= now) {
    const cx = view.W / 2, cy = view.H / 2;
    const on = tg && tg.who && stance(tg.who) === 'enemy';
    const color = on ? tg.who.c : WCOL[my.w];
    const cool = clamp((my.nextShot - now) / L.WEAPONS[my.w].cool, 0, 1);
    const r = (my.w === 1 ? 30 : my.w === 2 ? 35 : 24) + 8 * cool;
    og.save();
    og.translate(cx, cy);
    og.shadowColor = '#000'; og.shadowBlur = 3;
    og.strokeStyle = on ? color : '#fff'; og.lineWidth = on ? 2.5 : 1.6;
    og.beginPath();
    for (let i = 0; i < 4; i++) {
      og.rotate(Math.PI / 2);
      og.moveTo(8 + cool * 5, 0); og.lineTo(my.w === 2 ? r + 12 : r - 5, 0);
      og.moveTo(r * Math.cos(.18), r * Math.sin(.18));
      og.arc(0, 0, r, .18, Math.PI / 2 - .18);
    }
    og.stroke();
    og.fillStyle = '#fff'; og.beginPath(); og.arc(0, 0, 2.3, 0, Math.PI * 2); og.fill();
    if (cool > 0) {
      og.beginPath(); og.arc(0, 0, r + 11, -Math.PI / 2, Math.PI * (1.5 - 2 * cool));
      og.strokeStyle = color; og.lineWidth = 2.5; og.stroke();
    }
    og.restore();
    if (hitMark > now) { og.save(); og.translate(cx, cy); og.rotate(Math.PI / 4); og.strokeStyle = hitKill ? '#ff3d5c' : '#fff'; og.lineWidth = 2.6; og.shadowColor = '#000'; og.shadowBlur = 3; for (let i = 0; i < 4; i++) { og.rotate(Math.PI / 2); og.beginPath(); og.moveTo(r + 5, 0); og.lineTo(r + 14, 0); og.stroke(); } og.restore(); }
  }
  // 깎은 체력. 맞은 몸을 따라가며 떠오릅니다.
  numbers = numbers.filter((s) => now - s.at < 720);
  for (const s of numbers) {
    const k = (now - s.at) / 720, b = boxes.get(s.id);
    if (b) { const q = pinAt(b, { u: 0.17, v: 0.2 }); s.x = q.x; s.y = q.y; }
    og.save(); og.globalAlpha = Math.min(1, (1 - k) * 2.2);
    const pop = 1 + 0.35 * Math.max(0, 1 - k * 7);
    s.lift = (s.lift || 0) + ((s.up || 0) - (s.lift || 0)) * 0.3;
    og.translate(s.x, s.y - 14 * (1 - (1 - k) ** 2) - s.lift); og.scale(pop, pop);
    og.font = '400 25px Anton, "Pretendard Variable", sans-serif'; og.textAlign = 'left'; og.textBaseline = 'middle';
    og.shadowColor = '#000c'; og.shadowBlur = 5; og.fillStyle = s.color; og.fillRect(0, -10, 3, 20); og.fillStyle = '#fff'; og.fillText(s.text, 9, 1);
    og.restore();
  }
}
// 사람마다 윤곽 빛·보호막·다운 표시의 세기를 부드럽게 바꿉니다.
let glow = new Map(), people = [];
function keepPerson(tr, r, p, st, locked, tg, dt) {
  const g = glow.get(tr.id) || { lock: 0, safe: 0, down: 0 }, k = 1 - Math.exp(-dt * 14);
  glow.set(tr.id, g);
  if (tr.shaky) { g.lock = 0; g.safe *= 0.5; return; }
  g.lock += ((locked && (st === 'enemy' || st === 'unknown') ? (p ? 1 : 0.35) : 0) - g.lock) * k;
  g.safe += ((st === 'shield' ? 1 : 0) - g.safe) * k * 0.5;
  g.down += ((st === 'down' ? 1 : 0) - g.down) * k * 0.4;
  const near = locked || lastShot && lastShot.id === tr.id && performance.now() - lastShot.at < 1600;
  if (!near && g.lock < 0.02 && g.safe < 0.02 && g.down < 0.02) return;
  people.push({ tr, id: tr.id, ...r, color: st === 'friend' ? '#7ef0a0' : p ? p.c : '#dfe8f5', lock: g.lock > 0.02 ? g.lock : 0, safe: g.safe > 0.02 ? g.safe : 0, down: g.down > 0.02 ? g.down : 0,
    dist: L.distanceFor(r.tall / view.H), rank: (locked ? 4 : 0) + (near ? 2 : 0) + r.tall / view.H });
}
// 3D 화면에 넘길 장소와 사람
function world() {
  const list = people.sort((a, b) => b.rank - a.rank).slice(0, 4);
  people = [];
  if (!ap.picture) return null;
  for (const p of list) {
    const m = ap.silhouette(p.tr);
    p.mask = m && { data: m.data, w: m.w, h: m.h, sharp: m.sharp, rect: screenBox(m.rect) };
  }
  const map = screenBox({ x: 0, y: 0, w: ap.frame.w, h: ap.frame.h }), k = map.w / ap.frame.w;
  return { people: list, picture: ap.picture, seq: ap.seq, source: $('view'), map: { ...map, mirrored: ap.camera.mirrored }, shift: { x: ap.shift.x * k, y: ap.shift.y * k } };
}
let hitMark = 0, hitKill = false, lastShot = null; // 마지막으로 쏜 사람 { id(track), at, x, y }
function damage(dmg, color, tag, slot) {
  const tr = slot != null && ap.tracks.find((q) => q.slot === slot && !duel()), id = tr ? tr.id : lastShot && lastShot.id;
  if (id != null) gun?.armour?.(id);
  const s = lastShot || { x: view.W / 2, y: view.H / 2 };
  for (const n of numbers) if (n.id === id) n.up = (n.up || 0) + 24; // 앞선 숫자는 위로 밀려납니다
  numbers.push({ id, x: s.x + 26, y: s.y - 26, at: performance.now(), color, text: String(dmg) });
  hitMark = performance.now() + 220; hitKill = tag;
}

// ---------- 쏘기·장전 ----------
function statusText(text, color = '#fff', ms = 1100) {
  const el = $('status'); el.textContent = text; el.style.color = color;
  clearTimeout(statusText.t); statusText.t = setTimeout(() => { el.textContent = ''; }, ms);
}
function canAct(now) {
  return online() && me && !capture && !opening && camOk && !camDenied && !ap.cameraStalled && !$('hud').classList.contains('hidden')
    && state.phase === 'playing' && state.sub !== 'intro' && my.downUntil <= now;
}
function fire() {
  const now = performance.now();
  if (!canAct(now) || now < my.nextShot) return;
  const g = L.WEAPONS[my.w];
  if (my.reloadW === my.w) return;
  if (my.ammo[my.w] <= 0) { if (!play('gun/empty-click')) beep(200, 120, 0.05, 'square'); doReload(); return; }
  my.nextShot = now + g.cool;
  my.ammo[my.w] -= 1;
  my.reloadW = -1; my.safeUntil = 0;
  const tg = target();
  const data = { w: my.w, z: null, h: heading };
  // v: 여러 장면을 보고 정한 사람. 큰 화면이 특징값과 함께 확인합니다. null 이면 모르는 사람
  if (tg && tg.descriptor) { data.z = tg.zone; data.s = tg.size; data.d = tg.descriptor; if (!duel()) data.v = tg.slot; }
  send('fire', data);
  const end = { x: view.W / 2, y: view.H / 2 }, body = tg && projected.get(tg.track.id);
  if (body) {
    // 겨드랑이나 다리 사이로 빗겨도 빛은 몸 위에서 끝납니다.
    const pin = pinTo({ ...body, tall: body.tall || body.h }, end.x, end.y);
    pin.u = clamp(pin.u, -0.085, 0.085); pin.v = clamp(pin.v, 0.03, 0.93);
    Object.assign(end, pinAt(body, pin), { id: tg.track.id, pin, dist: L.distanceFor(tg.size) });
  }
  lastShot = { ...end, at: now };
  shotSound(my.w);
  if (gun && !gun.lost) gun.fire(my.w, end);
  else fallbackShot = { at: now, life: my.w === 2 ? 360 : 145, color: WCOL[my.w] };
  paintHud();
  if (my.ammo[my.w] === 0) emptyTimer = setTimeout(doReload, 350);
}
function doReload() {
  const now = performance.now();
  const g = L.WEAPONS[my.w];
  if (!canAct(now) || my.reloadW === my.w || my.ammo[my.w] >= g.mag) return;
  my.reloadW = my.w; my.reloadEnd = now + g.reload;
  send('reload', { w: my.w });
  if (!play('gun/reload', { gain: 0.8 })) beep(300, 700, 0.15, 'triangle');
  paintHud();
}
function selectWeapon(i) {
  if (i === my.w || !L.WEAPONS[i]) return;
  clearTimeout(emptyTimer);
  // 큰 화면도 실제로 다른 무기를 쏜 순간에만 진행 중인 장전을 취소합니다.
  my.w = i;
  gun?.select(i);
  if (!play('ui/click', { gain: 0.5 })) beep(500, 900, 0.05, 'sine', 0.08);
  paintHud();
}
$('weapons').innerHTML = L.WEAPONS.map((g, i) => `<button data-w="${i}" style="--w:${WCOL[i]}"><b></b><small></small></button>`).join('');
$('weapons').querySelectorAll('button').forEach((b) => { b.querySelector('b').textContent = t(L.WEAPONS[+b.dataset.w].name); b.addEventListener('pointerdown', (e) => { e.preventDefault(); selectWeapon(+b.dataset.w); }); });
let holding = false, heldPointer = null, emptyTimer = null;
const fireBtn = $('btnFire');
function releaseFire() {
  holding = false; heldPointer = null;
  fireBtn.classList.remove('press');
}
fireBtn.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || holding || !canAct(performance.now())) return;
  e.preventDefault(); audio(); holding = true; heldPointer = e.pointerId;
  if (e.isTrusted) {
    try { fireBtn.setPointerCapture(e.pointerId); }
    catch { releaseFire(); fire(); return; }
  }
  fireBtn.classList.add('press'); fire();
});
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) fireBtn.addEventListener(ev, (e) => {
  if (heldPointer === e.pointerId) releaseFire();
});
addEventListener('blur', releaseFire);
$('btnReload').addEventListener('pointerdown', (e) => { e.preventDefault(); doReload(); });
addEventListener('keydown', (e) => { if (e.target.closest && e.target.closest('input, textarea')) return; if (e.code === 'Space') { e.preventDefault(); fire(); } if (e.code === 'KeyR') doReload(); });

// ---------- HUD ----------
function paintHud() {
  const g = L.WEAPONS[my.w];
  document.documentElement.style.setProperty('--w', WCOL[my.w]);
  $('hpN').textContent = my.hp;
  const hp = $('hpI'); hp.style.width = `${my.hp}%`; hp.classList.toggle('low', my.hp <= 35);
  $('kills').textContent = my.kills;
  $('ammoN').textContent = my.ammo[my.w];
  $('weapons').querySelectorAll('button').forEach((b, i) => { b.classList.toggle('on', i === my.w); b.querySelector('small').textContent = `${my.ammo[i]} / ${L.WEAPONS[i].mag}`; });
  const busy = my.reloadW === my.w;
  gun?.setAmmo(my.w, my.ammo[my.w], g.mag, busy, WCOL[my.w]);
  $('btnReload').classList.toggle('busy', busy);
  $('btnReload').classList.toggle('need', !busy && my.ammo[my.w] === 0);
  $('fireArc').style.strokeDashoffset = 289 * (busy ? reloadRemaining(performance.now()) : 1 - my.ammo[my.w] / g.mag);
}
function reloadRemaining(now) {
  return my.reloadW === my.w ? clamp((my.reloadEnd - now) / L.WEAPONS[my.w].reload, 0, 1) : 0;
}
function paintTime(now) {
  if (state.phase !== 'playing') return;
  const left = Math.max(0, Math.ceil(((state.left || 0) - (now - stateAt)) / 1000));
  $('clock').classList.toggle('low', left <= 15);
  const clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  if ($('clock').textContent !== clock) $('clock').textContent = clock;
  const down = my.downUntil > now;
  $('downed').classList.toggle('hidden', !down);
  if (down) $('downT').textContent = Math.ceil((my.downUntil - now) / 1000);
  if (gun) gun.setVisible(!down);
  if (my.reloadW >= 0 && now >= my.reloadEnd) { my.ammo[my.reloadW] = L.WEAPONS[my.reloadW].mag; my.reloadW = -1; paintHud(); }
  if (my.reloadW === my.w) $('fireArc').style.strokeDashoffset = 289 * reloadRemaining(now);
  if (!down && my.safeUntil > now && !$('status').textContent) statusText(t('보호 중'), '#7ef0ff', 400);
}

function render() {
  if (!me || !started || !loaded || closed) return;
  page(null);
  const playing = state.phase === 'playing';
  const two = duel();
  const needReg = !profile && !two;
  if (playing) redo = false;
  const form = !profile || redo;
  // 판 중에 들어온 사람은 옷부터 등록합니다
  const inGame = playing && !needReg;
  $('hud').classList.toggle('hidden', !inGame || Boolean(capture));
  $('gl').classList.toggle('hidden', !gun || !inGame || Boolean(capture));
  $('vWait').classList.toggle('hidden', inGame || Boolean(capture));
  if (inGame) { paintHud(); return; }
  $('downed').classList.add('hidden');
  const over = state.phase === 'over';
  $('waitT').textContent = over && lastResult ? t(lastResult.text, { rank: lastResult.rank, n: lastResult.kills }) : form ? t('옷 등록') : t('옷 등록 완료');
  $('waitB').textContent = over && lastResult ? t('태그 {k} · 당함 {d}', { k: lastResult.kills, d: lastResult.downs })
    : playing ? t('옷을 등록하면 바로 들어가요')
      : !form ? t('큰 화면에서 시작하면 바로 겨눠요')
        : two ? t('둘이 하면 등록 없이도 돼요') : t('친구에게 폰을 주고 나를 찍어 달라고 해요');
  const sw = $('swatch');
  sw.classList.toggle('none', !profile);
  if (profile) { sw.children[0].style.background = profile.cu; sw.children[1].style.background = profile.cl; }
  $('teams').classList.toggle('hidden', state.mode !== 'team' || playing);
  $('teams').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.t === myTeam));
  $('regRow').classList.toggle('hidden', !form);
  $('btnRedo').classList.toggle('hidden', form);
  const ready = readyList.includes(me.slot);
  const go = $('btnGo');
  go.classList.toggle('hidden', playing || needReg);
  go.classList.toggle('waiting', ready);
  go.textContent = ready ? t('준비 완료 ✓') : over ? t('다시 하기') : t('준비');
  go.disabled = ready;
  $('setBox').classList.toggle('hidden', playing);
  $('readyRow').textContent = !playing && readyInfo && readyInfo.need ? t('준비 {a}/{b}', { a: (readyInfo.ready || []).length, b: readyInfo.need }) : '';
}
$('btnShot').addEventListener('click', () => startCapture(false));
$('btnSelf').addEventListener('click', () => startCapture(true));
$('btnGuideCancel').addEventListener('click', endCapture);
$('btnRedo').addEventListener('click', () => { redo = true; render(); });
$('btnGo').addEventListener('click', () => { if (!online() || state.phase === 'playing') return; keepAwake(); audio(); send('start_game', {}); if (me && !readyList.includes(me.slot)) readyList.push(me.slot); render(); });
$('teams').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { myTeam = b.dataset.t; send('team', { team: myTeam }); render(); }));

// ---------- 연결 ----------
function join() {
  if (closed) return;
  if (socket.connected) socket.emit('join', { role: 'controller', room: ROOM, token });
  else socket.connect();
}
const announce = () => { send('calibrate', {}); if (profile) send('profile', profile); };
socket.on('connect', () => { clearTimeout(retryTimer); banner(''); if (started) join(); });
socket.on('disconnect', () => {
  assigned = false;
  clearTimeout(retryTimer);
  if (me && !closed) banner('서버 연결이 끊겼어요. 다시 잇는 중…');
  updateActivity();
});
socket.on('assigned', (p) => {
  if (!p || p.game !== 'lasertag') { location.replace(`${p && p.game && p.game !== 'baseball' ? `/play/${p.game}/` : '/play/'}?room=${encodeURIComponent((p && p.code) || ROOM)}`); return; }
  me = p; assigned = true; noRoomTries = 0;
  clearTimeout(retryTimer);
  const resuming = paused;
  updateActivity();
  syncRoster();
  document.documentElement.style.setProperty('--c', p.color);
  $('me').textContent = p.name;
  if (gun) gun.setColor(p.color);
  if (!resuming) announce();
  render();
});
socket.on('players', (p) => { const mine = me && p && (p.players || []).find((x) => x.slot === me.slot); if (mine) { me = { ...me, name: mine.name }; $('me').textContent = mine.name; } });
socket.on('ready_state', (st) => { readyInfo = st || null; readyList = st && Array.isArray(st.ready) ? st.ready : []; if (state.phase !== 'playing') render(); });
socket.on('display_status', ({ connected } = {}) => {
  displayOn = Boolean(connected);
  banner(connected ? '' : '큰 화면이 꺼져 있어요. 다시 열리면 이어서 해요.');
  updateActivity();
});
socket.on('no_room', () => {
  clearTimeout(retryTimer);
  if (noRoomTries++ < 15) {
    message('방에 다시 연결하는 중', '잠시만 기다려 주세요.');
    retryTimer = setTimeout(() => socket.connected && !assigned && join(), 2000);
    return;
  }
  unavailable('방을 찾을 수 없어요', '큰 화면의 QR을 다시 찍어 주세요.');
});
socket.on('room_full', (d) => unavailable(t('{n}명이 꽉 찼어요', { n: (d && d.max) || 20 }), '빈자리가 생기면 다시 찍어 주세요.'));
socket.on('replaced', () => unavailable('다른 탭에서 열었어요', '마지막으로 연 화면에서 조작해요.'));
socket.on('room_closed', () => unavailable('방이 닫혔어요', '큰 화면의 새 QR을 찍어 주세요.'));
socket.on('room_expired', () => unavailable('방이 닫혔어요', '큰 화면의 새 QR을 찍어 주세요.'));
socket.on('game_state', (s) => {
  const prev = state;
  state = s && typeof s === 'object' ? s : { phase: 'lobby' };
  stateAt = performance.now();
  if (state.phase === 'playing' && prev.phase !== 'playing') {
    lastResult = null; readyList = []; readyInfo = null;
    my.hp = L.HP; my.ammo = L.WEAPONS.map((g) => g.mag); my.reloadW = -1; my.kills = 0; my.downUntil = 0;
    $('feed').textContent = '';
    if (state.sub === 'intro') toast('주변을 보고 천천히 움직여요', 2800);
  }
  if (state.phase !== 'playing') {
    my.downUntil = 0; clearTimeout(emptyTimer); releaseFire();
  }
  if (prev.sub === 'intro' && state.sub === 'round') statusText(t('시작!'), '#ffe066', 1200);
  const tl = $('teamLine');
  tl.classList.toggle('hidden', state.mode !== 'team');
  if (state.teams) tl.textContent = `A ${state.teams.A} : ${state.teams.B} B · ${t(myTeam === 'A' ? 'A팀' : 'B팀')}`;
  render();
});
socket.on('roster', (d) => {
  roster = d && Array.isArray(d.list) ? d.list : [];
  const mine = me && roster.find((p) => p.s === me.slot);
  if (mine) myTeam = mine.t;
  syncRoster();
  if (state.phase !== 'playing') render();
  else if ($('hud').classList.contains('hidden') !== (!profile && !duel())) render();
});
socket.on('fb', (f) => {
  if (!f) return;
  const now = performance.now();
  my.hp = f.hp; my.kills = f.kills;
  if (f.ammo) my.ammo = f.ammo.slice();
  if (Number.isInteger(f.reloadW)) {
    my.reloadW = f.reloadW;
    my.reloadEnd = now + (f.reload || 0);
  }
  if (f.down > 0) my.downUntil = now + f.down;
  else if (my.downUntil) my.downUntil = 0;
  my.safeUntil = f.safe > 0 ? now + f.safe : 0;
  if (f.k === 'hit' || f.k === 'tag') {
    damage(f.dmg, f.color, f.k === 'tag', f.v);
    if (f.k === 'tag') { statusText(t('{name} 태그!', { name: f.name }), f.color, 1600); if (!play('ui/ding')) beep(900, 1800, 0.25, 'sine'); }
    else {
      // 이름표가 이미 보이면 같은 이름으로 몸을 가리지 않습니다.
      if (f.half || target()?.who?.n !== f.name) {
        statusText(f.half ? t('{name} · 헷갈려서 절반', { name: f.name }) : f.name, f.color, 700);
      }
      if (!play('gun/impact', { gain: 0.8 })) beep(240, 90, 0.08, 'square');
    }
  } else if (f.k === 'miss') {
    const why = { stranger: '모르는 사람이에요', unsure: '옷이 비슷해서 빗나감', friend: '같은 편이에요', down: '이미 다운이에요', shield: '보호 중이에요', away: '연결이 끊긴 사람이에요' }[f.why];
    if (why) statusText(t(why), '#ffd98a', 900);
  }
  paintHud();
});
socket.on('hit', (h) => {
  if (!h) return;
  my.hp = h.hp;
  edge(h.color, h.tag ? 600 : 220);
  if (h.dir != null) hitDirection(h.dir, h.color);
  if (!play('gun/impact', { rate: 0.7, gain: 1 })) beep(150, 50, 0.2, 'square', 0.3);
  beep(320, 90, 0.16, 'square', 0.12);
  if (h.tag) { my.downUntil = performance.now() + h.down; my.reloadW = -1; releaseFire(); clearTimeout(emptyTimer); $('downBy').textContent = t('{name} 님이 쐈어요', { name: h.name }); if (!play('ui/fail')) beep(400, 80, 0.5, 'triangle'); }
  else statusText(t('{name}에게 맞았어요', { name: h.name }), h.color, 900);
  paintHud();
});
socket.on('cue', (c) => { if (!c || !c.text) return; if (c.kind === 'feed') { const el = document.createElement('span'); el.textContent = t(c.text, c); el.style.setProperty('--c', c.color || '#fff'); $('feed').prepend(el); while ($('feed').children.length > 3) $('feed').lastChild.remove(); setTimeout(() => el.remove(), 4500); } else toast(c.text, 2200, c); });
socket.on('result', (r) => { lastResult = r; render(); });

const statusTimer = setInterval(() => {
  if (!online()) return;
  const i = ap.info;
  watchCamera();
  if (me) send('status', { fps: Math.round(i.fps), h: heading }, true);
  if (DEBUG) console.log('[lt]', JSON.stringify(i), ap.tracks.length);
}, 1000);

function keepAwake() {
  if (!navigator.wakeLock || wakeLock || paused || closed || document.hidden) return;
  const request = wakeLock = navigator.wakeLock.request('screen');
  const released = () => { if (wakeLock === request) wakeLock = null; };
  request.then(lock => lock.addEventListener('release', released, { once: true })).catch(released);
}
function releaseScreen() {
  wakeLock?.then(lock => lock.release()).catch(() => {});
  wakeLock = null;
}
function resetControls() {
  releaseFire(); clearTimeout(emptyTimer);
  tiltArmed = absolute = false; lowSince = 0;
  lastYaw = lastTilt = heading = headingOffset = null;
  projected.clear(); lock.clear(); glow.clear(); people = [];
  numbers = []; fallbackShot = null; lastShot = null;
  gun?.clearEffects?.();
}
function updateActivity() {
  if (closed) return;
  const next = Boolean(away || document.hidden || !displayOn || (me && !assigned));
  if (next === paused) return;
  paused = next;
  effects.pause(paused);
  if (paused) {
    resetControls(); releaseScreen(); endCapture();
    cameraTurn++; opening = 0; camOk = false;
    ap.camera.stop();
    return;
  }
  if (!started) return;
  keepAwake();
  if (requested) openCamera('environment').catch(watchCamera);
  if (assigned) announce();
}
function finishSession() {
  if (closed) return;
  closed = true; started = false;
  clearTimeout(retryTimer); clearInterval(statusTimer);
  clearTimeout(edgeT); clearTimeout(dirT); clearTimeout(toastT); clearTimeout(statusText.t);
  removeEventListener('deviceorientationabsolute', onAbsolute);
  removeEventListener('deviceorientation', onRelative);
  resetControls(); releaseScreen(); endCapture();
  cameraTurn++; opening = 0; camOk = false;
  effects.close(); ap.stop(); gun?.dispose();
  socket.disconnect();
}
function unavailable(title, body) {
  finishSession();
  banner(''); cameraBanner('');
  message(title, body);
}
document.addEventListener('visibilitychange', updateActivity);
addEventListener('orientationchange', resetControls);
window.screen?.orientation?.addEventListener?.('change', resetControls);
addEventListener('pagehide', (e) => {
  away = true;
  if (e.persisted) updateActivity(); else finishSession();
});
addEventListener('pageshow', () => { away = false; updateActivity(); });

function loop(now) {
  if (paused || closed || document.hidden || !innerWidth || !innerHeight) return;
  sampleCamera(now);
  draw(now);
  paintTime(now);
  if (holding) fire();
  if (gun && !$('gl').classList.contains('hidden')) gun.frame(now, light, reloadRemaining(now), world());
}

async function start() {
  if (started || closed) return;
  if (!ROOM) return unavailable('방 코드가 없어요', '큰 화면의 QR을 찍어 주세요.');
  started = true;
  updateActivity();
  effects.pause(paused);
  keepAwake(); audio();
  // 센서 권한은 탭 안에서 먼저 묻습니다(iOS). 거절해도 장전 버튼으로 할 수 있습니다.
  try { if (window.DeviceOrientationEvent && DeviceOrientationEvent.requestPermission) await DeviceOrientationEvent.requestPermission(); } catch (e) {}
  if (closed) return;
  if (!sensorsOn) {
    sensorsOn = true;
    addEventListener('deviceorientationabsolute', onAbsolute);
    addEventListener('deviceorientation', onRelative);
  }
  page('vLoad');
  try { await openCamera('environment'); } catch (e) {
    started = false; releaseScreen(); effects.pause(true);
    const secure = window.isSecureContext;
    message('카메라를 열 수 없어요', !secure ? 'https 주소로 열어야 카메라를 쓸 수 있어요.' : e.name === 'NotAllowedError' ? '브라우저 설정에서 카메라를 허용하고 다시 눌러 주세요.' : '다른 앱이 카메라를 쓰는지 확인해 주세요.', { label: '다시 하기', onClick: start });
    return;
  }
  if (closed) return;
  try {
    await ap.load((p) => { $('loadI').style.width = `${Math.round(p * 100)}%`; }, { delegate: params.get('delegate') });
    if (closed) return;
    loaded = true;
  } catch (e) {
    if (closed) return;
    started = false; releaseScreen(); effects.pause(true);
    ap.camera.stop(); camOk = false;
    console.warn('[lasertag] model', e.message);
    message('사람 찾기를 불러오지 못했어요', '인터넷을 확인하고 다시 눌러 주세요.', { label: '다시 하기', onClick: start });
    return;
  }
  try { gun = createGun($('gl')); }
  catch (e) { console.warn('[lasertag] 2D sight', e.message); }
  if (me) gun?.setColor(me.color);
  ap.onFrame(loop);
  ap.start();
  if (FAKE && params.has('me')) profile = (await fetch('/common/ar-person/demo/profiles.json').then((r) => r.json()))[Number(params.get('me'))]; // 시험: 내 옷을 예시 값으로
  join();
  render();
}
$('btnStart').addEventListener('click', start);
if (FAKE && params.has('auto')) start();

window.__ltPhone = {
  start, fire, doReload, selectWeapon, startCapture, socket, send, my,
  ap, get state() { return state; }, get tracks() { return ap.tracks; }, get roster() { return roster; }, get me() { return me; }, get profile() { return profile; },
  get info() { return ap.info; },
  get drawn() { return [...projected.entries()].map(([id, r]) => ({ id, ...r })); },
  target, look: (x, y) => { look[0] = x; look[1] = y; }
};
