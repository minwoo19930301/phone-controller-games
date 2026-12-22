// HUE CLASH 폰. 뒤 카메라에서 사람을 찾고(EfficientDet), 조준점 아래 사람의 옷 색 특징값을 큰 화면에 보냅니다.
// 사진·영상은 이 폰에서만 처리합니다. 보내는 것은 특징값(숫자 28개 × 상·하의)과 색 두 개뿐입니다. 판정은 큰 화면이 합니다.
// 폰 → 화면: profile · fire · reload · status(volatile) · team · calibrate · start_game
// 화면 → 폰: game_state · roster · fb · hit · cue · result
// 시험: ?fakecam=1&scene=1&look=0.5,0.4 (카메라 대신 예시 사진) &auto=1 (시작 탭 생략) &debug  window.__ltPhone
import { createPhoneSettings } from '/common/phone-settings.js';
import { createSamples } from '/common/samples.js';
import { t, lang, mountSwitcher } from '/common/i18n.js';
import '/lasertag/i18n.js';
import * as L from '/lasertag/logic.mjs';
import { createArPerson } from '/common/ar-person/ar-person.js';
import { createGun } from './gun.js';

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
function send(event, data, volatile) { if (!socket.connected) return false; (volatile ? socket.volatile : socket).emit('c2d', { event, data }); return true; }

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
function paintBanner() { const text = netText || camText; $('banner').textContent = text ? t(text) : ''; $('banner').classList.toggle('hidden', !text); }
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
let actx = null, smp = null, master = null;
function audio() {
  if (!actx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    actx = new AC(); master = actx.createDynamicsCompressor(); master.connect(actx.destination);
    smp = createSamples(actx, master);
    smp.preload(['scifi/laser-shot', 'gun/shot', 'gun/reload', 'gun/empty', 'gun/impact', 'ui/ding', 'ui/fail', 'ui/success', 'ui/countdown']);
  }
  if (actx.state === 'suspended') actx.resume();
  return actx;
}
function beep(f0, f1, dur, type = 'sawtooth', gain = 0.16) {
  if (!actx || actx.state !== 'running') return;
  const o = actx.createOscillator(), g = actx.createGain(), at = actx.currentTime;
  o.type = type; o.frequency.setValueAtTime(f0, at); o.frequency.exponentialRampToValueAtTime(f1, at + dur);
  g.gain.setValueAtTime(gain, at); g.gain.exponentialRampToValueAtTime(0.001, at + dur);
  o.connect(g); g.connect(master); o.start(at); o.stop(at + dur);
}
const play = (name, opts) => (smp ? smp.play(name, opts) : false);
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
let sensorsOn = false, absolute = false; // absolute: 북쪽 기준 값이 정말 오는 폰(나침반 없는 폰은 안 옵니다)
let tiltArmed = false, lowSince = 0, heading = null, headingOffset = null;
const RD = Math.PI / 180;
// 뒤 카메라가 향하는 방위(자이로 기준, 임의의 북쪽)
function cameraYaw(a, b, g) {
  const ca = Math.cos(a * RD), sa = Math.sin(a * RD), cb = Math.cos(b * RD), sb = Math.sin(b * RD), cg = Math.cos(g * RD), sg = Math.sin(g * RD);
  const x = -(ca * sg + sa * sb * cg), y = -(sa * sg - ca * sb * cg);
  return (Math.atan2(x, y) / RD + 360) % 360;
}
function onOrientation(e) {
  if (e.beta == null) return;
  const now = performance.now();
  if (e.beta > TILT_HIGH) { tiltArmed = true; lowSince = 0; }
  else if (e.beta < TILT_LOW && tiltArmed) { if (!lowSince) lowSince = now; else if (now - lowSince > 220) { tiltArmed = false; doReload(); } }
  if (e.alpha == null) return;
  const yaw = cameraYaw(e.alpha, e.beta, e.gamma || 0);
  if (typeof e.webkitCompassHeading === 'number' && e.webkitCompassHeading >= 0) {
    // iOS: alpha 는 임의 기준이라, 눕혀 들었을 때(값이 믿을 만할 때) 나침반과의 차이를 잡아 둡니다.
    if (Math.abs(e.beta) < 55) headingOffset = (e.webkitCompassHeading - (360 - e.alpha) + 720) % 360;
    heading = headingOffset == null ? null : (yaw + headingOffset) % 360;
  } else if (e.absolute) heading = yaw;
}

// ---------- 카메라·사람 알아보기 (/common/ar-person) ----------
const look = (params.get('look') || '0.5,0.4').split(',').map(Number);
const ap = createArPerson({ video: $('cam'), canvas: $('fake'), fake: FAKE ? { scene: params.get('scene') || 1, look, zoom: Number(params.get('zoom')) || 1.3 } : null });
if (FAKE) { $('fake').classList.remove('hidden'); $('cam').classList.add('hidden'); }
let opening = 0, reopenAt = 0, camDenied = false;
async function openCamera(face) {
  opening++;
  try { await ap.openCamera(face); camDenied = false; } catch (e) { camDenied = e.name === 'NotAllowedError'; throw e; } finally { opening--; reopenAt = performance.now(); }
  $('stage').classList.toggle('mirror', face === 'user' && !FAKE);
  camOk = true;
}
// 둘이서 옷 등록 없이 하는 판에 내가 있는지(큰 화면이 정합니다)
const duel = () => { const mine = me && roster.find((p) => p.s === me.slot); return Boolean(mine && mine.x); };
function syncRoster() {
  const two = duel();
  ap.setRoster(roster.filter((p) => !two || p.x).map((p) => ({ slot: p.s, d: p.d })), { self: me && me.slot, anyPerson: two });
}
// 전화·다른 앱 때문에 카메라가 멈추면 알리고 다시 켭니다.
function watchCamera() {
  if (FAKE || !loaded || !camOk || opening || document.hidden) return;
  if (!ap.cameraStalled) { cameraBanner(''); return; }
  cameraBanner(camDenied ? '카메라가 꺼졌어요. 브라우저 설정에서 허용해 주세요' : '카메라가 멈췄어요. 다시 켜는 중…');
  if (!camDenied && performance.now() - reopenAt > 4000) openCamera(ap.camera.facing).catch(() => {});
}
const personOf = (slot) => (slot == null ? null : roster.find((p) => p.s === slot) || null);

// ---------- 옷 등록 ----------
async function startCapture(self) {
  if (!loaded || capture) return;
  audio();
  try { await openCamera(self ? 'user' : 'environment'); } catch (e) {
    toast('카메라를 바꾸지 못했어요');
    if (self) openCamera('environment').catch(() => {}); // 바꾸려고 뒤 카메라를 이미 놓았습니다
    return;
  }
  const sec = params.has('quick') ? 0.6 : self ? SELF_SEC : CAPTURE_SEC;
  capture = { self, text: '' };
  const mine = capture;
  $('guide').classList.remove('hidden'); $('vWait').classList.add('hidden');
  const got = await ap.register({ seconds: sec, onState: ({ left, visible }) => {
    const text = left > 0 ? t('몸 전체가 보이게 서요 · {n}', { n: left }) : visible ? t('그대로 있어요') : t('사람이 안 보여요. 두세 걸음 떨어져요');
    if (text !== mine.text) { mine.text = text; $('guideT').textContent = text; if (left > 0 && left <= 3) beep(880, 880, 0.08, 'sine', 0.1); }
  } });
  if (got) {
    profile = got; redo = false;
    try { sessionStorage.setItem('pcg-lt-profile', JSON.stringify(profile)); } catch (e) {}
    send('profile', profile);
    if (!play('ui/success', { gain: 0.8 })) beep(660, 1320, 0.2, 'sine');
    toast('옷 등록을 마쳤어요', 2000);
  } else if (!mine.cancelled) toast('등록하지 못했어요. 밝은 곳에서 다시 해 주세요', 2600);
  capture = null;
  $('guide').classList.add('hidden');
  if (self && !FAKE) openCamera('environment').catch(() => {});
  render();
}
function endCapture() { if (capture) capture.cancelled = true; ap.cancelRegister(); }

// ---------- 오버레이 ----------
const ov = $('ov'), og = ov.getContext('2d');
let sparks = [], view = { W: 0, H: 0, dpr: 1 };
function layoutView() {
  const W = innerWidth, H = innerHeight, dpr = Math.min(devicePixelRatio || 1, 2);
  if (ov.width !== Math.round(W * dpr) || ov.height !== Math.round(H * dpr)) { ov.width = Math.round(W * dpr); ov.height = Math.round(H * dpr); }
  view = { W, H, dpr };
}
const screenBox = (b) => ap.toScreen(b, view.W, view.H);
function target() {
  const hit = ap.aim({ pad: L.WEAPONS[my.w].pad });
  return hit ? { ...hit, who: personOf(hit.slot) } : null;
}
function stance(p) {
  if (!p) return 'unknown';
  if (state.mode === 'team' && p.t === myTeam) return 'friend';
  if (p.down) return 'down';
  if (p.prot) return 'shield';
  return 'enemy';
}
function brackets(r, color, len, lw) {
  og.strokeStyle = color; og.lineWidth = lw; og.lineCap = 'round';
  og.beginPath();
  for (const [x, y, dx, dy] of [[r.x, r.y, 1, 1], [r.x + r.w, r.y, -1, 1], [r.x, r.y + r.h, 1, -1], [r.x + r.w, r.y + r.h, -1, -1]]) { og.moveTo(x + dx * len, y); og.lineTo(x, y); og.lineTo(x, y + dy * len); }
  og.stroke();
}
function pill(x, y, text, color, sub) {
  og.font = '900 15px "Pretendard Variable", sans-serif';
  let tw = og.measureText(text).width;
  if (sub) { og.font = '800 11px "Pretendard Variable", sans-serif'; tw = Math.max(tw, og.measureText(sub).width); og.font = '900 15px "Pretendard Variable", sans-serif'; }
  const w = Math.min(view.W - 20, tw + 26), h = sub ? 38 : 26;
  x = clamp(x - w / 2, 8, view.W - w - 8); y = clamp(y - h, 96, view.H - 200);
  og.fillStyle = 'rgba(8,10,22,.78)'; og.beginPath(); og.roundRect(x, y, w, h, 8); og.fill();
  og.fillStyle = color; og.fillRect(x, y + 4, 4, h - 8);
  og.fillStyle = '#fff'; og.textAlign = 'center'; og.textBaseline = 'middle'; og.fillText(text, x + w / 2 + 2, y + 13, w - 14);
  if (sub) { og.font = '800 11px "Pretendard Variable", sans-serif'; og.fillStyle = color; og.fillText(sub, x + w / 2 + 2, y + 28, w - 14); }
}
function draw(now) {
  layoutView();
  og.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  og.clearRect(0, 0, view.W, view.H);
  const playing = state.phase === 'playing' && !$('hud').classList.contains('hidden'); // 옷 등록 중에는 조준 표시를 그리지 않습니다
  const tg = target();
  const registering = capture && ap.registrationTarget();
  for (const tr of ap.tracks) {
    const r = screenBox(tr.box);
    const locked = tg && tg.track === tr;
    const p = playing ? personOf(tr.slot) : null;
    const st = stance(p);
    const color = p ? p.c : 'rgba(255,255,255,.75)';
    const pad = locked ? 2 + Math.sin(now / 90) * 2 : 0;
    const full = { x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2 };
    og.save();
    if (locked && st === 'enemy') { og.shadowColor = color; og.shadowBlur = 16; }
    brackets(full, st === 'friend' ? '#7ef0a0' : st === 'down' ? '#8b93a8' : color, Math.min(26, r.w * 0.24), locked ? 4 : 2);
    og.restore();
    if (playing) {
      const name = p ? p.n : duel() ? t('상대') : tr.why === 'unsure' ? '?' : t('모르는 사람');
      const sub = st === 'friend' ? t('같은 편') : st === 'down' ? t('다운') : st === 'shield' ? t('보호 중') : locked && p ? t(tg.zone === 'torso' ? '몸통 조준' : '팔다리 조준') : !p && tr.why === 'unsure' ? t('비슷해서 헷갈려요') : '';
      pill(r.x + r.w / 2, r.y - 6, name, p ? p.c : '#8b93a8', sub);
    } else if (tr === registering) { og.save(); og.shadowColor = '#57f0ff'; og.shadowBlur = 14; brackets(full, '#57f0ff', 30, 4); og.restore(); }
  }
  // 조준점
  if (playing && my.downUntil <= now) {
    const cx = view.W / 2, cy = view.H / 2;
    const on = tg && tg.who && stance(tg.who) === 'enemy';
    const color = on ? tg.who.c : tg ? '#fff' : 'rgba(255,255,255,.85)';
    const gap = on ? 9 : 14;
    og.save();
    og.shadowColor = '#000'; og.shadowBlur = 4;
    og.strokeStyle = color; og.fillStyle = color; og.lineWidth = on ? 3.5 : 2.2; og.lineCap = 'round';
    og.translate(cx, cy);
    og.beginPath(); og.arc(0, 0, 2.4, 0, 7); og.fill();
    if (my.w === 1) { for (let i = 0; i < 4; i++) { og.beginPath(); og.arc(0, 0, gap + 16, i * Math.PI / 2 + 0.3, i * Math.PI / 2 + 1.27); og.stroke(); } }
    else { for (let i = 0; i < 4; i++) { og.rotate(Math.PI / 2); og.beginPath(); og.moveTo(gap, 0); og.lineTo(gap + (my.w === 2 ? 22 : 11), 0); og.stroke(); } }
    if (on) { og.rotate(Math.PI / 4 + now / 600); for (let i = 0; i < 4; i++) { og.rotate(Math.PI / 2); og.beginPath(); og.moveTo(30, -6); og.lineTo(36, 0); og.lineTo(30, 6); og.stroke(); } }
    og.restore();
    if (hitMark > now) { og.save(); og.translate(cx, cy); og.rotate(Math.PI / 4); og.strokeStyle = hitKill ? '#ff3d5c' : '#fff'; og.lineWidth = 4; for (let i = 0; i < 4; i++) { og.rotate(Math.PI / 2); og.beginPath(); og.moveTo(12, 0); og.lineTo(26, 0); og.stroke(); } og.restore(); }
  }
  // 맞은 자리 불꽃
  sparks = sparks.filter((s) => now - s.at < 620);
  for (const s of sparks) {
    const k = (now - s.at) / 620;
    og.save(); og.globalCompositeOperation = 'lighter'; og.globalAlpha = 1 - k;
    og.strokeStyle = s.color; og.lineWidth = 3; og.lineCap = 'round';
    for (const v of s.bits) { og.beginPath(); og.moveTo(s.x + v.x * k * 70, s.y + v.y * k * 70 + k * k * 40); og.lineTo(s.x + v.x * (k * 70 + 14 * (1 - k)), s.y + v.y * (k * 70 + 14 * (1 - k)) + k * k * 40); og.stroke(); }
    const gr = og.createRadialGradient(s.x, s.y, 0, s.x, s.y, 46 * (1 - k) + 6);
    gr.addColorStop(0, '#fff'); gr.addColorStop(0.35, s.color); gr.addColorStop(1, 'rgba(0,0,0,0)');
    og.fillStyle = gr; og.beginPath(); og.arc(s.x, s.y, 46 * (1 - k) + 6, 0, 7); og.fill();
    og.globalCompositeOperation = 'source-over'; og.font = '900 26px Anton, "Pretendard Variable", sans-serif'; og.textAlign = 'center'; og.lineWidth = 4; og.strokeStyle = 'rgba(0,0,0,.8)';
    og.strokeText(s.text, s.x + 34, s.y - 20 - k * 36); og.fillStyle = '#fff'; og.fillText(s.text, s.x + 34, s.y - 20 - k * 36);
    og.restore();
  }
}
let hitMark = 0, hitKill = false, lastAim = null;
function spark(dmg, color, tag) {
  const p = lastAim || { x: view.W / 2, y: view.H / 2 };
  sparks.push({ x: p.x, y: p.y, at: performance.now(), color, text: `-${dmg}`, bits: Array.from({ length: 14 }, () => { const a = Math.random() * 7, r = 0.5 + Math.random(); return { x: Math.cos(a) * r, y: Math.sin(a) * r }; }) });
  hitMark = performance.now() + 260; hitKill = tag;
}

// ---------- 쏘기·장전 ----------
function statusText(text, color = '#fff', ms = 1100) {
  const el = $('status'); el.textContent = text; el.style.color = color;
  clearTimeout(statusText.t); statusText.t = setTimeout(() => { el.textContent = ''; }, ms);
}
function canAct(now) { return me && state.phase === 'playing' && state.sub !== 'intro' && my.downUntil <= now; }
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
  if (tg && tg.descriptor) { data.z = tg.zone; data.s = tg.size; data.d = tg.descriptor; }
  send('fire', data);
  lastAim = { x: view.W / 2, y: view.H / 2 };
  shotSound(my.w);
  gun.fire(my.w);
  paintHud();
  if (my.ammo[my.w] === 0) setTimeout(() => doReload(), 350);
}
function doReload() {
  const now = performance.now();
  const g = L.WEAPONS[my.w];
  if (!canAct(now) || my.reloadW === my.w || my.ammo[my.w] >= g.mag) return;
  my.reloadW = my.w; my.reloadEnd = now + g.reload;
  send('reload', { w: my.w });
  if (!play('gun/reload', { gain: 0.8 })) beep(300, 700, 0.15, 'triangle');
  gun.reload(g.reload / 1000);
  paintHud();
}
function selectWeapon(i) {
  if (i === my.w || !L.WEAPONS[i]) return;
  my.w = i; my.reloadW = -1;
  gun.select(i);
  if (!play('ui/click', { gain: 0.5 })) beep(500, 900, 0.05, 'sine', 0.08);
  paintHud();
}
$('weapons').innerHTML = L.WEAPONS.map((g, i) => `<button data-w="${i}" style="--w:${WCOL[i]}"><b></b><small></small></button>`).join('');
$('weapons').querySelectorAll('button').forEach((b) => { b.querySelector('b').textContent = t(L.WEAPONS[+b.dataset.w].name); b.addEventListener('pointerdown', (e) => { e.preventDefault(); selectWeapon(+b.dataset.w); }); });
let holding = false;
const fireBtn = $('btnFire');
fireBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); audio(); holding = true; fireBtn.classList.add('press'); fire(); });
for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) fireBtn.addEventListener(ev, () => { holding = false; fireBtn.classList.remove('press'); });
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
  $('btnReload').classList.toggle('busy', busy);
  $('btnReload').classList.toggle('need', !busy && my.ammo[my.w] === 0);
  $('fireArc').style.strokeDashoffset = busy ? 289 * clamp((my.reloadEnd - performance.now()) / g.reload, 0, 1) : 289 * (1 - my.ammo[my.w] / g.mag);
}
function paintTime(now) {
  if (state.phase !== 'playing') return;
  const left = Math.max(0, Math.ceil(((state.left || 0) - (now - stateAt)) / 1000));
  $('clock').textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  const down = my.downUntil > now;
  $('downed').classList.toggle('hidden', !down);
  if (down) $('downT').textContent = Math.ceil((my.downUntil - now) / 1000);
  if (gun) gun.setVisible(!down);
  if (my.reloadW >= 0 && now >= my.reloadEnd) { my.ammo[my.reloadW] = L.WEAPONS[my.reloadW].mag; my.reloadW = -1; paintHud(); }
  if (my.reloadW === my.w) paintHud();
  if (!down && my.safeUntil > now && !$('status').textContent) statusText(t('보호 중'), '#7ef0ff', 400);
}

function render() {
  if (!me || !started || !loaded) return;
  page(null);
  const playing = state.phase === 'playing';
  const two = duel();
  const needReg = !profile && !two;
  if (playing) redo = false;
  const form = !profile || redo;
  // 판 중에 들어온 사람은 옷부터 등록합니다
  const inGame = playing && !needReg;
  $('hud').classList.toggle('hidden', !inGame || Boolean(capture));
  $('gl').classList.toggle('hidden', !inGame || Boolean(capture));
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
$('btnGo').addEventListener('click', () => { keepAwake(); audio(); if (state.phase === 'playing') return; send('start_game', {}); if (me && !readyList.includes(me.slot)) readyList.push(me.slot); render(); });
$('teams').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { myTeam = b.dataset.t; send('team', { team: myTeam }); render(); }));

// ---------- 연결 ----------
function join() {
  if (socket.connected) socket.emit('join', { role: 'controller', room: ROOM, token });
  else socket.connect();
}
const announce = () => { send('calibrate', {}); if (profile) send('profile', profile); };
socket.on('connect', () => { banner(''); if (started) socket.emit('join', { role: 'controller', room: ROOM, token }); });
socket.on('disconnect', () => { if (me) banner('서버 연결이 끊겼어요. 다시 잇는 중…'); });
socket.on('assigned', (p) => {
  if (!p || p.game !== 'lasertag') { location.replace(`${p && p.game && p.game !== 'baseball' ? `/play/${p.game}/` : '/play/'}?room=${encodeURIComponent((p && p.code) || ROOM)}`); return; }
  me = p; noRoomTries = 0;
  syncRoster();
  document.documentElement.style.setProperty('--c', p.color);
  $('me').textContent = p.name;
  if (gun) gun.setColor(p.color);
  announce(); render();
});
socket.on('players', (p) => { const mine = me && p && (p.players || []).find((x) => x.slot === me.slot); if (mine) { me = { ...me, name: mine.name }; $('me').textContent = mine.name; } });
socket.on('ready_state', (st) => { readyInfo = st || null; readyList = st && Array.isArray(st.ready) ? st.ready : []; if (state.phase !== 'playing') render(); });
socket.on('display_status', ({ connected } = {}) => { banner(connected ? '' : '큰 화면이 꺼져 있어요. 다시 열리면 이어서 해요.'); if (connected && me) announce(); });
socket.on('no_room', () => {
  if (noRoomTries++ < 15) { message('방에 다시 연결하는 중', '잠시만 기다려 주세요.'); setTimeout(() => socket.connected && join(), 2000); return; }
  message('방을 찾을 수 없어요', '큰 화면의 QR을 다시 찍어 주세요.');
});
socket.on('room_full', (d) => message(t('{n}명이 꽉 찼어요', { n: (d && d.max) || 20 }), '빈자리가 생기면 다시 찍어 주세요.'));
socket.on('replaced', () => message('다른 탭에서 열었어요', '마지막으로 연 화면에서 조작해요.'));
socket.on('room_closed', () => message('방이 닫혔어요', '큰 화면의 새 QR을 찍어 주세요.'));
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
  if (state.phase !== 'playing') my.downUntil = 0;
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
  if (f.down > 0) my.downUntil = now + f.down;
  else if (my.downUntil) my.downUntil = 0;
  if (f.safe > 0) my.safeUntil = now + f.safe;
  if (f.k === 'hit' || f.k === 'tag') {
    spark(f.dmg, f.color, f.k === 'tag');
    if (f.k === 'tag') { statusText(t('{name} 태그!', { name: f.name }), f.color, 1600); if (!play('ui/ding')) beep(900, 1800, 0.25, 'sine'); }
    else { statusText(f.half ? t('{name} · 헷갈려서 절반', { name: f.name }) : f.name, f.color, 700); if (!play('gun/impact', { gain: 0.8 })) beep(240, 90, 0.08, 'square'); }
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
  if (h.tag) { my.downUntil = performance.now() + h.down; holding = false; $('downBy').textContent = t('{name} 님이 쐈어요', { name: h.name }); if (!play('ui/fail')) beep(400, 80, 0.5, 'triangle'); }
  else statusText(t('{name}에게 맞았어요', { name: h.name }), h.color, 900);
  paintHud();
});
socket.on('cue', (c) => { if (!c || !c.text) return; if (c.kind === 'feed') { const el = document.createElement('span'); el.textContent = t(c.text, c); el.style.setProperty('--c', c.color || '#fff'); $('feed').prepend(el); while ($('feed').children.length > 3) $('feed').lastChild.remove(); setTimeout(() => el.remove(), 4500); } else toast(c.text, 2200, c); });
socket.on('result', (r) => { lastResult = r; render(); });

setInterval(() => {
  const i = ap.info;
  watchCamera();
  if (me) send('status', { fps: Math.round(i.fps), h: heading }, true);
  if (DEBUG) console.log('[lt]', JSON.stringify(i), ap.tracks.length);
}, 1000);

function keepAwake() { if (navigator.wakeLock) navigator.wakeLock.request('screen').catch(() => {}); }
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { holding = false; return; }
  if (!started) return;
  keepAwake();
  // iOS 는 화면이 꺼졌다 돌아오면 영상이 멈춰 있을 수 있습니다.
  if (!FAKE && camOk) openCamera(ap.camera.facing).catch(() => {});
});

function loop(now) {
  layoutView();
  draw(now);
  paintTime(now);
  if (holding) fire();
  if (gun && !$('gl').classList.contains('hidden')) gun.frame(now);
}

async function start() {
  if (started) return;
  started = true;
  keepAwake(); audio();
  // 센서 권한은 탭 안에서 먼저 묻습니다(iOS). 거절해도 장전 버튼으로 할 수 있습니다.
  try { if (window.DeviceOrientationEvent && DeviceOrientationEvent.requestPermission) await DeviceOrientationEvent.requestPermission(); } catch (e) {}
  if (!sensorsOn) {
    sensorsOn = true;
    addEventListener('deviceorientationabsolute', (e) => { if (e.beta != null) absolute = true; onOrientation(e); });
    addEventListener('deviceorientation', (e) => { if (!absolute || typeof e.webkitCompassHeading === 'number') onOrientation(e); });
  }
  if (!ROOM) { message('방 코드가 없어요', '큰 화면의 QR을 찍어 주세요.'); return; }
  page('vLoad');
  try { await openCamera('environment'); } catch (e) {
    started = false;
    const secure = window.isSecureContext;
    message('카메라를 열 수 없어요', !secure ? 'https 주소로 열어야 카메라를 쓸 수 있어요.' : e.name === 'NotAllowedError' ? '브라우저 설정에서 카메라를 허용하고 다시 눌러 주세요.' : '다른 앱이 카메라를 쓰는지 확인해 주세요.', { label: '다시 하기', onClick: () => { page('vStart'); } });
    return;
  }
  try {
    await ap.load((p) => { $('loadI').style.width = `${Math.round(p * 100)}%`; }, { delegate: params.get('delegate') });
    loaded = true;
  } catch (e) {
    started = false;
    console.warn('[lasertag] model', e.message);
    message('사람 찾기를 불러오지 못했어요', '인터넷을 확인하고 다시 눌러 주세요.', { label: '다시 하기', onClick: () => { page('vStart'); } });
    return;
  }
  gun = createGun($('gl'));
  if (me) gun.setColor(me.color);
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
  target, look: (x, y) => { look[0] = x; look[1] = y; }
};
