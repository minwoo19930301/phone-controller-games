// 틀린 그림 찾기 큰 화면: 최대 50명이 폰으로 자기 색 레이저 점을 움직여 두 사진(A 원본, B 바뀐 것)의 다른 곳을 찾습니다.
// 폰 → 화면: aim(volatile, 0~1023 정수 두 개) · mark(누른 순간의 좌표) · name · calibrate · start_game. 조준·누르기에 현재 장면의 turn을 붙입니다.
// 화면 → 폰: game_state(장면·남은 시간·찾은 수) · fb(그 폰의 하트·점수·판정) · cue(짧은 알림) · result.
// 판정은 전부 여기서 합니다(logic.mjs). 서버는 중계만 합니다.
// 시험 주소: ?bots=N&autostart  (N 대의 가짜 폰이 돌아다니며 가끔 찾고, 가끔 틀립니다)  &fast=4 (시간 4배)  &scenes=3 &time=60 &difficulty=easy &scene=beach
// window.__spot 으로 상태를 볼 수 있습니다.
import { createSettings, fields, DIFF_LABEL } from '/common/settings.js';
import { t as tr, lang, mountSwitcher } from '/common/i18n.js';
import './i18n.js';
import { sfx, audio } from './sfx.js';
import { drawPictures, pictureLayout } from './gallery.mjs';
import * as L from './logic.mjs';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const num = (v, d) => (v !== null && v !== '' && v !== undefined && Number.isFinite(Number(v)) ? Number(v) : d);
const MAX = L.MAX_PLAYERS;
const BOTS = clamp(parseInt(params.get('bots'), 10) || 0, 0, MAX);
const AUTOSTART = params.has('autostart');
const FAST = clamp(num(params.get('fast'), 1), 1, 12);

// ---------- 조정 값 ----------
const INTRO_MS = 3200; // 장면 시작 전 안내(점은 움직여 볼 수 있고 누르기는 아직 안 됩니다)
const REVEAL_MS = 4800; // 장면이 끝난 뒤 못 찾은 곳을 보여 주는 시간
const REVEAL_ALL_MS = 3000; // 다 찾았을 땐 짧게
const FINAL_PAUSE_MS = 600;
const DOT_LERP = 14; // 점이 폰 값을 따라가는 속도(1/초). 20Hz 로 들어오는 값을 부드럽게 이어 줍니다.
const DOT_LERP_CROWD = 9; // 20명이 넘으면 폰이 10Hz 로 보내므로 조금 더 느슨하게 이어서 계단처럼 보이지 않게 합니다.
const HINT_SHOW_MS = 3200;
const BOT_NAMES = ['봇하나', '봇둘', '봇셋', '봇넷', 'Alex', 'Mina', 'Jun', 'Sora', 'Kai', 'Yuri', 'Leo', 'Nari', 'Ben', 'Hana', 'Noah', 'Doyun', 'Ella', 'Sam', 'Rin', 'Tae'];

// ---------- 상태 ----------
const game = {
  phase: 'lobby', // lobby | playing | over  (큰 화면·폰이 아는 공용 이름)
  sub: null, // intro | round | reveal
  subAt: 0, subLen: 0,
  idx: 0, scenes: [], round: null, level: 'hard', roundMs: 90000, totals: new Map(), // slot -> { score, found }
  lastFindAt: 0, hint: null, nextHintAt: 0, results: []
};
let simNow = 0; // 시험용 배속(fast)을 반영한 게임 시계(ms)
const roster = new Map(); // slot -> { slot, name, color, bot, connected, x, y, tx, ty, calibrated }
const names = new Map(); // slot -> 폰이 보낸 이름
let serverPlayers = [];
let readyNow = new Set();
let roomCode = '';
let hadRoom = false;
let manifest = null;
const effects = []; // 하트 깨짐·펄스·떠오르는 글자
const foundMarks = []; // 이번 장면에서 찾은 곳 { idx, slot, at }
let upcoming = null;
const displayId = Date.now().toString(36);
let turnNumber = 0;
let starting = false;
let historyIds = [];
try {
  const ids = JSON.parse(localStorage.getItem('pcg-spot-seen'));
  if (Array.isArray(ids)) historyIds = ids;
} catch {}

// ---------- 설정 ----------
const settings = createSettings({
  game: 'spot', keys: true,
  fields: [
    fields.difficulty({ default: 'hard', hints: { easy: '힌트가 떠요 · 넉넉하게', normal: '힌트 없이 · 조금 넉넉하게', hard: '힌트 없이 · 정확하게' } }),
    fields.choice('time', '제한 시간', [{ value: '60', label: '60초' }, { value: '90', label: '90초' }, { value: '120', label: '120초' }], { default: '90', hotkey: 't' }),
    fields.choice('rounds', '장면 수', [{ value: '3', label: '3장면' }, { value: '5', label: '5장면' }, { value: '8', label: '8장면' }], { default: '5', hotkey: 'r' }),
    fields.choice('collection', '그림 종류', [{ value: 'all', label: '전체' }, { value: 'photo', label: '사진 12장' }, { value: 'art', label: '명화 100점' }], { hotkey: 'c' })
  ],
  onChange: () => { renderLobby(); pushState(true); }
});
const diffNow = () => settings.difficulty();

// ---------- 연결 ----------
await Promise.race([Promise.all([document.fonts.load('400 64px Anton'), document.fonts.load('800 24px "Pretendard Variable"')]), new Promise((r) => setTimeout(r, 2000))]).catch(() => {});
mountSwitcher($('langBox'), { reload: true, compact: true });
const socket = io({ transports: ['websocket', 'polling'], tryAllTransports: true });
function send(event, data, slot) {
  if (!socket.connected) return;
  socket.emit('d2c', slot != null ? { event, slot, data } : { event, data });
}
settings.attach(socket);
settings.mount($('setBox'));
settings.mount($('setBoxOver'), { compact: true });
setInterval(() => { if (socket.connected) socket.timeout(2000).emit('ping_rtt', performance.now(), () => {}); }, 4000);

socket.on('connect', () => {
  let saved = null;
  try { saved = sessionStorage.getItem('pcg-spot-room'); } catch (e) {}
  socket.emit('join', { role: 'display', game: 'spot', room: saved });
});
socket.on('room', async (r) => {
  try { sessionStorage.setItem('pcg-spot-room', r.code); } catch (e) {}
  serverPlayers = r.players || [];
  roomCode = r.code;
  syncRoster();
  if (r.fresh && hadRoom && game.phase !== 'lobby') backToLobby(tr('서버가 다시 시작돼서 대기실로 돌아왔어요'));
  hadRoom = true;
  $('code').textContent = r.code;
  $('codeMini').textContent = r.code;
  try {
    const res = await fetch(`/api/qr?room=${r.code}`).then((x) => x.json());
    $('qr').src = res.qr;
    $('qrMini').src = res.qr;
    $('url').textContent = res.url.replace(/^https?:\/\//, '');
    $('warn').classList.toggle('hidden', Boolean(res.secure));
  } catch (e) {}
  renderLobby();
  pushState(true);
});
socket.on('players', (p) => {
  const before = new Set(serverPlayers.map((x) => x.slot));
  serverPlayers = (p && p.players) || [];
  const joined = serverPlayers.filter((x) => !before.has(x.slot));
  if (joined.length) sfx.join();
  syncRoster();
  // 이름은 들어온 직후에 따로 오므로 잠깐 뒤에 알립니다
  if (game.phase === 'playing') for (const x of joined) setTimeout(() => toast(tr('{name} 합류', { name: slotName(x.slot) })), 700);
  renderLobby();
  pushState(true);
});
socket.on('display_replaced', () => $('replaced').classList.remove('hidden'));
socket.on('ready_state', (st) => { readyNow = new Set(st && Array.isArray(st.ready) ? st.ready : []); renderLobby(); });
socket.on('start_game', () => startGame());
socket.on('name', (d) => {
  const n = L.cleanName(d && d.n);
  if (!n || !d.slot) return;
  names.set(d.slot, n);
  const e = roster.get(d.slot);
  if (e) { e.name = n; flagCache.delete(d.slot); }
  renderLobby();
});
socket.on('calibrate', (d) => { const e = d && roster.get(d.slot); if (e) { e.calibrated = true; renderLobby(); } });
function pointerOwner(d) {
  const e = d && roster.get(d.slot);
  if (!e?.connected || e.bot || !game.round || d.turn !== game.round.turn) return;
  if (![d.x, d.y].every(v => Number.isInteger(v) && v >= 0 && v <= L.QMAX)) return;
  return e;
}
socket.on('aim', (d) => {
  const e = pointerOwner(d);
  if (!e) return;
  e.tx = L.dequant(d.x);
  e.ty = L.dequant(d.y);
  e.lastAim = performance.now();
});
socket.on('mark', (d) => {
  const e = pointerOwner(d);
  if (!e || game.sub !== 'round') return;
  const x = L.dequant(d.x), y = L.dequant(d.y);
  e.tx = x; e.ty = y; e.x = x; e.y = y; // 누른 자리에 점을 맞춤
  handleMark(d.slot, x, y);
});

// ---------- 참가자 ----------
const slotName = (s) => names.get(s) || (serverPlayers.find((p) => p.slot === s) || {}).name || `${s}P`;
function syncRoster() {
  const humans = new Map(serverPlayers.map((p) => [p.slot, p]));
  for (const [s, e] of roster) {
    if (e.bot) { if (humans.has(s)) roster.delete(s); continue; }
    const p = humans.get(s);
    if (!p) { if (game.phase === 'playing') { e.connected = false; continue; } roster.delete(s); names.delete(s); flagCache.delete(s); continue; }
    e.connected = p.connected !== false;
    e.name = slotName(s);
  }
  for (const [s, p] of humans) {
    if (!roster.has(s)) roster.set(s, { slot: s, name: slotName(s), color: L.slotColor(s), bot: false, connected: p.connected !== false, x: 0.5, y: 0.5, tx: 0.5, ty: 0.5, calibrated: false, lastAim: 0 });
  }
  // 가짜 폰: 비어 있는 자리를 뒤에서부터 채웁니다(사람은 앞 번호부터 앉습니다).
  const humansN = [...roster.values()].filter((e) => !e.bot).length;
  let need = Math.min(BOTS, MAX - humansN) - [...roster.values()].filter((e) => e.bot).length;
  for (let s = MAX; s >= 1 && need > 0; s--) {
    if (roster.has(s)) continue;
    roster.set(s, { slot: s, name: BOT_NAMES[s % BOT_NAMES.length] + (s > BOT_NAMES.length ? s : ''), color: L.slotColor(s), bot: true, connected: true, x: Math.random(), y: Math.random(), tx: 0.5, ty: 0.5, calibrated: true, skill: 0.03 + Math.random() * 0.2, wait: Math.random() * 2, seek: null });
    need--;
  }
  while (need < 0) { // 사람이 늘어 자리가 모자라면 가짜 폰을 줄입니다
    const b = [...roster.values()].filter((e) => e.bot).pop();
    if (!b) break;
    roster.delete(b.slot);
    need++;
  }
  for (const e of roster.values()) e.color = L.slotColor(e.slot);
}
const present = () => [...roster.values()].filter((e) => e.bot || e.connected);

// ---------- 대기실 ----------
function renderLobby() {
  const box = $('slots');
  if (!box) return;
  const list = [...roster.values()].sort((a, b) => a.slot - b.slot);
  $('playerCount').textContent = `${list.length} / ${MAX}`;
  const html = list.map((e) => {
    const st = e.bot ? 'BOT' : readyNow.has(e.slot) ? '✓' : ''; // 준비 완료
    return `<span class="slot${e.connected ? '' : ' away'}" style="--c:${e.color}"><i></i><b>${esc(e.name)}</b>${st ? `<em>${esc(st)}</em>` : ''}</span>`;
  }).join('');
  box.innerHTML = html || `<span class="slot empty">${esc(tr('QR을 찍고 이름을 적어 주세요'))}</span>`;
  const dt = $('diffTag');
  dt.textContent = tr(DIFF_LABEL[diffNow()] || '어려움');
  dt.dataset.d = diffNow();
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- 장면 준비 ----------
async function loadManifest() {
  if (manifest?.scenes?.length) return manifest;
  try { manifest = await fetch('/spot/scenes/manifest.json').then((r) => r.json()); } catch (e) { return { scenes: [] }; }
  return manifest?.scenes?.length ? manifest : { scenes: [] };
}
function loadImg(src) {
  return new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });
}
const sceneSrc = (s, k) => s.gallery ? `/spot/scenes/gallery/${s.id}.jpg` : `/spot/scenes/${s.id}/${k}.jpg`;
const preload = scene => Promise.all((scene.gallery ? ['a'] : ['a', 'b']).map(k => loadImg(sceneSrc(scene, k))));

// ---------- 시작·진행 ----------
async function startGame() {
  if (starting || game.phase === 'playing') return;
  audio();
  if (!present().length) { toast(tr('폰을 먼저 연결해 주세요. QR을 찍고 들어오면 자리가 생겨요.')); return; }
  starting = true;
  const m = await loadManifest();
  starting = false;
  if (!present().length) return;
  if (!m.scenes.length) { toast(tr('사진을 불러오지 못했어요')); return; }
  settings.lock(true);
  const want = num(params.get('scenes'), num(settings.get('rounds'), 5));
  game.scenes = L.nextScenes(m.scenes, want, settings.get('collection'), historyIds);
  upcoming = null;
  const force = m.scenes.find((x) => x.id === params.get('scene')); // 시험용: ?scene=beach 로 첫 장면을 정함
  if (force) game.scenes = [force, ...game.scenes.filter((x) => x.id !== force.id)].slice(0, Math.max(1, want));
  game.level = diffNow();
  game.roundMs = num(params.get('time'), num(settings.get('time'), 90)) * 1000;
  // 방 시간 제한(약 15분)을 넘기지 않게: 장면 수 × (제한 시간 + 안내·공개 약 8초) 가 14분 안이도록 줄입니다(8장면 × 120초만 해당).
  const cap = Math.floor(14 * 60 * 1000 / game.scenes.length - INTRO_MS - REVEAL_MS);
  if (game.roundMs > cap) { game.roundMs = Math.max(30000, Math.floor(cap / 5000) * 5000); toast(tr('시간이 길어서 장면마다 {n}초로 줄였어요', { n: game.roundMs / 1000 }), 6000); }
  game.idx = -1;
  game.totals = new Map();
  game.results = [];
  game.phase = 'playing';
  $('lobby').classList.add('hidden');
  $('over').classList.add('hidden');
  for (const el of ['hud', 'stageWrap', 'board']) $(el).classList.remove('hidden');
  const dt = $('diffTag');
  dt.textContent = tr(DIFF_LABEL[game.level]);
  dt.dataset.d = game.level;
  layout();
  nextScene();
}
async function nextScene() {
  game.idx += 1;
  if (game.idx >= game.scenes.length) { finish(); return; }
  const scene = game.scenes[game.idx];
  game.sub = 'intro';
  game.round = null;
  foundMarks.length = 0;
  effects.length = 0;
  game.hint = null;
  const scenes = game.scenes;
  const pictures = await (upcoming || preload(scene));
  if (game.phase !== 'playing' || game.scenes !== scenes) return;
  // 다음 장면만 미리 불러옵니다. 112장 전체의 디코딩된 이미지를 계속 들고 있지 않습니다.
  const next = scenes[game.idx + 1];
  upcoming = next ? preload(next) : null;
  if (pictures.includes(null)) {
    toast(tr('사진을 불러오지 못했어요'));
    return nextScene();
  }
  drawPictures($('imgA'), $('imgB'), scene, ...pictures);
  historyIds = [...historyIds.filter(id => id !== scene.id), scene.id].slice(-manifest.scenes.length);
  try { localStorage.setItem('pcg-spot-seen', JSON.stringify(historyIds)); } catch {}
  $('bg').style.setProperty('--bgimg', `url(${sceneSrc(scene, 'a')})`);
  $('hScene').textContent = tr('장면 {n} / {m}', { n: game.idx + 1, m: game.scenes.length });
  const title = ({ ko: scene.title, ja: scene.titleJa, zh: scene.titleZh })[lang()] || scene.titleEn || scene.title;
  $('hTitle').textContent = title;
  game.round = L.createRound(scene, { durationMs: game.roundMs, level: game.level, startAt: simNow + INTRO_MS });
  game.round.turn = displayId + '-' + ++turnNumber;
  for (const e of present()) { L.ensurePlayer(game.round, e.slot); e.hearts = L.HEARTS; flagCache.delete(e.slot); }
  game.subAt = simNow;
  game.subLen = INTRO_MS;
  game.lastFindAt = game.round.startAt;
  game.introText = `${title} · ${tr('차이 {n}개', { n: scene.diffs.length })}`;
  showBanner(tr('장면 {n} / {m}', { n: game.idx + 1, m: game.scenes.length }), game.introText);
  sfx.start();
  send('cue', { text: '장면 {n} / {m}', n: game.idx + 1, m: game.scenes.length });
  pushState(true);
  layout();
}
function startRoundNow() {
  game.sub = 'round';
  game.subAt = simNow;
  hideBanner();
  sfx.count();
  pushState(true);
}
function endRound(reason) {
  const r = game.round;
  game.sub = 'reveal';
  game.subAt = simNow;
  game.subLen = reason === 'all' ? REVEAL_ALL_MS : REVEAL_MS;
  for (const p of r.players.values()) {
    const t = game.totals.get(p.slot) || { score: 0, found: 0 };
    t.score += p.score; t.found += p.found;
    game.totals.set(p.slot, t);
  }
  const left = r.diffs.length - L.foundCount(r);
  if (reason === 'all') { showBanner(tr('모두 찾았어요!'), tr('{n}개 전부', { n: r.diffs.length })); sfx.allFound(); }
  else if (reason === 'dead') { showBanner(tr('모두 하트를 잃었어요'), tr('못 찾은 곳 {n}개', { n: left })); sfx.end(); }
  else { showBanner(tr('시간 끝!'), left ? tr('못 찾은 곳 {n}개를 보여 드려요', { n: left }) : ''); sfx.end(); }
  send('cue', { text: reason === 'all' ? '모두 찾았어요!' : '시간 끝!' });
  pushState(true);
}
function finish() {
  game.sub = null;
  const scenes = game.scenes;
  setTimeout(() => {
    if (game.phase === 'playing' && game.scenes === scenes && game.sub === null) showResults();
  }, FINAL_PAUSE_MS);
}
function ranking() {
  const list = [];
  for (const e of roster.values()) {
    if (!e.bot && !e.connected && !game.totals.has(e.slot)) continue;
    const t = game.totals.get(e.slot) || { score: 0, found: 0 };
    const p = game.round && game.round.players.get(e.slot);
    const live = game.sub === 'round' || game.sub === 'intro' ? p : null;
    list.push({ slot: e.slot, score: t.score + (live ? live.score : 0), found: t.found + (live ? live.found : 0) });
  }
  return L.rankPlayers(list);
}
function showResults() {
  game.phase = 'over';
  game.sub = null;
  game.round = null;
  const rk = ranking();
  game.results = rk;
  const row = (p, big) => {
    const e = roster.get(p.slot);
    const nm = e ? e.name : slotName(p.slot);
    const col = e ? e.color : L.slotColor(p.slot);
    return `<div class="prow${p.rank === 1 ? ' r1' : ''}" style="--c:${col}"><span class="rk">${p.rank}</span><span class="sw"></span><span class="nm">${esc(nm)}</span><span class="fd">${esc(tr('{n}개 발견', { n: p.found }))}</span><span class="pt">${p.score.toLocaleString()}</span></div>`;
  };
  $('podium').innerHTML = rk.slice(0, 10).map((p) => row(p)).join('');
  $('rest').innerHTML = rk.slice(10).map((p) => {
    const e = roster.get(p.slot);
    return `<div style="--c:${e ? e.color : '#888'}"><i>${p.rank}</i><span class="sw"></span><span class="nm">${esc(e ? e.name : slotName(p.slot))}</span><span>${p.score}</span></div>`;
  }).join('');
  $('diffOver').textContent = tr(DIFF_LABEL[game.level]);
  $('diffOver').dataset.d = game.level;
  for (const p of rk) {
    const e = roster.get(p.slot);
    if (e && !e.bot) send('result', { text: '{rank}위 · {score}점', rank: p.rank, of: rk.length, score: p.score, found: p.found }, p.slot);
  }
  settings.lock(false);
  for (const el of ['hud', 'stageWrap', 'board']) $(el).classList.add('hidden');
  hideBanner();
  $('over').classList.remove('hidden');
  sfx.fanfare();
  pushState(true);
}
function backToLobby(why) {
  game.phase = 'lobby';
  game.sub = null;
  game.round = null;
  settings.lock(false);
  for (const el of ['hud', 'stageWrap', 'board']) $(el).classList.add('hidden');
  $('over').classList.add('hidden');
  $('lobby').classList.remove('hidden');
  syncRoster();
  renderLobby();
  if (why) toast(why);
  pushState(true);
}

// ---------- 누르기 ----------
function handleMark(slot, x, y) {
  const r = game.round;
  if (game.phase !== 'playing' || game.sub !== 'round' || !r) return;
  const e = roster.get(slot);
  if (!e?.connected) return;
  const res = L.mark(r, slot, x, y, simNow);
  const p = res.p;
  if (res.kind === 'hit') {
    foundMarks.push({ idx: res.idx, slot, at: simNow });
    game.lastFindAt = simNow;
    effects.push({ k: 'pulse', slot, idx: res.idx, at: simNow });
    effects.push({ k: 'pts', slot, idx: res.idx, at: simNow, text: `+${res.points}` });
    sfx.hit();
    sendStat(slot, 'hit', { p: res.points });
    if (L.checkEnd(r, simNow, present().map((q) => q.slot))) endRound(r.reason);
  } else if (res.kind === 'miss') {
    effects.push({ k: 'break', slot, at: simNow, x, y });
    flagCache.delete(slot);
    sfx.miss();
    if (p.dead) { sfx.dead(); effects.push({ k: 'out', slot, at: simNow, x, y }); }
    sendStat(slot, p.dead ? 'dead' : 'miss');
    if (L.checkEnd(r, simNow, present().map((q) => q.slot))) endRound(r.reason);
  } else if (res.kind === 'dup') {
    // 같은 정답에 몰린 입력은 화면에서는 한 번만, 각 폰에는 개별적으로 알립니다.
    if (!effects.some(f => f.k === 'dup' && f.idx === res.idx && simNow - f.at < 700)) {
      effects.push({ k: 'dup', idx: res.idx, slot, at: simNow, x, y });
      sfx.dup();
    }
    sendStat(slot, 'dup');
  } else if (res.kind === 'dead') sendStat(slot, 'dead');
}
function sendStat(slot, k, extra) {
  const e = roster.get(slot);
  if (!e || e.bot) return;
  const r = game.round;
  send('fb', { k, turn: r.turn, ...L.playerStats(r, game.totals, slot), ...extra }, slot);
}

// ---------- 폰으로 상태 ----------
let lastPush = 0, pushTimer = null;
function buildState() {
  const r = game.round;
  // 재접속 시에도 지금의 하트와 누적 점수를 복원합니다. 장면마다 각 폰에 따로 보낼 필요가 없습니다.
  const stats = {};
  if (r) for (const e of roster.values()) if (!e.bot) stats[e.slot] = L.playerStats(r, game.totals, e.slot);
  if (game.phase === 'over') for (const p of game.results) stats[p.slot] = { r: p.rank, s: p.score, f: p.found };
  const top = game.phase === 'playing' ? ranking().slice(0, 3).map((p) => ({ n: (roster.get(p.slot) || {}).name || slotName(p.slot), s: p.score })) : (game.results || []).slice(0, 3).map((p) => ({ n: (roster.get(p.slot) || {}).name || slotName(p.slot), s: p.score }));
  return {
    phase: game.phase, sub: game.sub, idx: game.idx, n: game.scenes.length, turn: r?.turn ?? null, stats,
    total: r ? r.diffs.length : 0, found: r ? L.foundCount(r) : 0,
    left: r ? Math.max(0, Math.round(L.remainingMs(r, simNow))) : 0, // 폰이 자기 시계로 줄여 갑니다
    starts: r ? Math.max(0, Math.round(r.startAt - simNow)) : 0,
    level: game.level || diffNow(), top, code: roomCode, settings: settings.forState()
  };
}
function pushState(force) {
  const now = performance.now();
  if (!force && now - lastPush < 900) return;
  clearTimeout(pushTimer);
  if (force && now - lastPush < 200) { pushTimer = setTimeout(() => pushState(true), 200); return; }
  lastPush = now;
  send('game_state', buildState());
}

// ---------- 화면 배치 ----------
let stageW = 800, stageH = 266, dpr = 1;
function layout() {
  const sc = game.round ? game.round.aspect : 2 / 3;
  const { hudh, boardh, w, h } = pictureLayout(innerWidth, innerHeight, sc);
  document.documentElement.style.setProperty('--hudh', `${hudh}px`);
  document.documentElement.style.setProperty('--boardh', `${boardh}px`);
  const st = $('stage');
  st.style.width = `${w}px`;
  st.style.height = `${h}px`;
  stageW = w; stageH = h;
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cv = $('fx');
  cv.width = Math.round(stageW * dpr);
  cv.height = Math.round(stageH * dpr);
  flagCache.clear();
}
window.addEventListener('resize', layout);

// ---------- 그리기 ----------
const cv = $('fx');
const g2 = cv.getContext('2d');
const flagCache = new Map(); // slot -> { key, c, w, h }
const dotCache = new Map(); // color -> canvas
const fscale = () => clamp(stageW / 1500, 0.62, 1.5);
function heartPath(c, x, y, s) {
  c.beginPath();
  c.moveTo(x, y + s * 0.35);
  c.bezierCurveTo(x - s * 0.1, y + s * 0.05, x - s * 0.62, y - s * 0.02, x - s * 0.62, y - s * 0.38);
  c.bezierCurveTo(x - s * 0.62, y - s * 0.72, x - s * 0.12, y - s * 0.8, x, y - s * 0.46);
  c.bezierCurveTo(x + s * 0.12, y - s * 0.8, x + s * 0.62, y - s * 0.72, x + s * 0.62, y - s * 0.38);
  c.bezierCurveTo(x + s * 0.62, y - s * 0.02, x + s * 0.1, y + s * 0.05, x, y + s * 0.35);
  c.closePath();
}
function dotSprite(color, dead) {
  const key = color + (dead ? 'x' : '');
  let c = dotCache.get(key);
  if (c && c._dpr === dpr) return c;
  c = document.createElement('canvas');
  c._dpr = dpr;
  const S = 64 * dpr;
  c.width = c.height = S;
  const x = c.getContext('2d');
  x.scale(dpr, dpr);
  const m = 32;
  if (!dead) {
    const gl = x.createRadialGradient(m, m, 2, m, m, 30);
    gl.addColorStop(0, color + 'ee');
    gl.addColorStop(0.3, color + '88');
    gl.addColorStop(1, color + '00');
    x.fillStyle = gl;
    x.beginPath(); x.arc(m, m, 30, 0, 7); x.fill();
  }
  x.lineWidth = 2.4;
  x.strokeStyle = 'rgba(0,0,0,.75)';
  x.beginPath(); x.arc(m, m, 7, 0, 7); x.stroke();
  x.fillStyle = dead ? '#8b909c' : color;
  x.beginPath(); x.arc(m, m, 6.2, 0, 7); x.fill();
  if (!dead) { x.fillStyle = '#fff'; x.beginPath(); x.arc(m, m, 2.6, 0, 7); x.fill(); }
  dotCache.set(key, c);
  return c;
}
function flagSprite(e, hearts, dead) {
  const key = `${e.name}|${hearts}|${dead ? 1 : 0}|${e.color}|${dpr}|${stageW}`;
  const cached = flagCache.get(e.slot);
  if (cached && cached.key === key) return cached;
  const s = fscale();
  const font = Math.round(13 * s * 10) / 10;
  const m = document.createElement('canvas').getContext('2d');
  m.font = `800 ${font}px "Pretendard Variable", sans-serif`;
  const tw = Math.ceil(m.measureText(e.name).width);
  const hs = 7.2 * s, hw = hs * 1.45 * 3 + 2;
  const w = tw + 14 * s + hw, h = font + 8 * s, pole = 24 * s;
  const W = Math.ceil(w + 6), H = Math.ceil(h + pole + 6);
  const c = document.createElement('canvas');
  c.width = Math.ceil(W * dpr); c.height = Math.ceil(H * dpr);
  const x = c.getContext('2d');
  x.scale(dpr, dpr);
  // 깃대: 점(왼쪽 아래 모서리)에서 위로
  x.lineWidth = 1.8 * s; x.strokeStyle = 'rgba(0,0,0,.7)';
  x.beginPath(); x.moveTo(3, H - 3); x.lineTo(3, 3 + 1); x.stroke();
  x.lineWidth = 1.1 * s; x.strokeStyle = dead ? '#9aa0ad' : e.color;
  x.beginPath(); x.moveTo(3, H - 3); x.lineTo(3, 4); x.stroke();
  // 깃발(반투명) + 오른쪽 제비꼬리
  x.beginPath();
  x.moveTo(3, 3); x.lineTo(3 + w, 3); x.lineTo(3 + w - 5 * s, 3 + h / 2); x.lineTo(3 + w, 3 + h); x.lineTo(3, 3 + h); x.closePath();
  x.globalAlpha = dead ? 0.42 : 0.68;
  x.fillStyle = dead ? '#555a66' : e.color;
  x.fill();
  x.globalAlpha = 0.85; x.lineWidth = 1.2; x.strokeStyle = 'rgba(0,0,0,.65)'; x.stroke();
  x.globalAlpha = 1;
  x.font = `800 ${font}px "Pretendard Variable", sans-serif`;
  x.textBaseline = 'middle';
  x.lineJoin = 'round'; x.lineWidth = 3 * s; x.strokeStyle = 'rgba(0,0,0,.75)';
  x.strokeText(e.name, 3 + 6 * s, 3 + h / 2 + 0.5);
  x.fillStyle = dead ? '#cfd3dc' : '#fff';
  x.fillText(e.name, 3 + 6 * s, 3 + h / 2 + 0.5);
  for (let i = 0; i < 3; i++) {
    heartPath(x, 3 + 6 * s + tw + 6 * s + hs * 0.7 + i * hs * 1.45, 3 + h / 2 + hs * 0.12, hs);
    if (i < hearts) { x.fillStyle = '#ff3d5c'; x.fill(); x.lineWidth = 0.8; x.strokeStyle = 'rgba(0,0,0,.7)'; x.stroke(); } else { x.lineWidth = 1; x.strokeStyle = 'rgba(255,255,255,.55)'; x.stroke(); }
  }
  const out = { key, c, w: W, h: H };
  flagCache.set(e.slot, out);
  return out;
}
function ring(c, px, py, rx, color, w, alpha, dash, ry = rx) {
  c.save();
  c.globalAlpha = alpha;
  if (dash) c.setLineDash(dash);
  c.lineWidth = w + 3; c.strokeStyle = 'rgba(0,0,0,.6)';
  c.beginPath(); c.ellipse(px, py, rx, ry, 0, 0, 7); c.stroke();
  c.lineWidth = w; c.strokeStyle = color;
  c.beginPath(); c.ellipse(px, py, rx, ry, 0, 0, 7); c.stroke();
  c.restore();
}
function labelAt(c, text, px, py, color, size) {
  c.save();
  c.font = `800 ${size}px "Pretendard Variable", sans-serif`;
  const w = c.measureText(text).width + 10;
  c.globalAlpha = 0.88;
  c.fillStyle = color;
  c.beginPath(); c.roundRect(px - w / 2, py, w, size + 6, 6); c.fill();
  c.globalAlpha = 1; c.lineWidth = 1; c.strokeStyle = 'rgba(0,0,0,.6)'; c.stroke();
  c.fillStyle = '#0b0d14'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(text, px, py + (size + 6) / 2 + 0.5);
  c.restore();
}
const regionPx = (d, pic) => { const q = L.regionRadii(d); return { px: (pic * 0.5 + d.x * 0.5) * stageW, py: d.y * stageH, rx: Math.max(q.rx, 0.018) * (stageW / 2) * 1.15, ry: Math.max(q.ry, 0.018) * (stageW / 2) * 1.15 }; };
function drawBreak(c, ef, t, e) {
  // 깃발 옆(점 위쪽)에서 하트가 커졌다가 반으로 쪼개져 떨어집니다.
  const age = t / 950;
  if (age >= 1) return;
  const s = fscale();
  const x = ef.x * stageW + 26 * s, y = ef.y * stageH - 46 * s;
  const size = 26 * s;
  c.save();
  c.translate(x, y);
  const split = clamp((age - 0.22) / 0.78, 0, 1);
  const grow = age < 0.22 ? 0.5 + age / 0.22 * 0.7 : 1.2;
  c.globalAlpha = age > 0.7 ? 1 - (age - 0.7) / 0.3 : 1;
  for (const side of [-1, 1]) {
    c.save();
    c.translate(side * split * 18 * s, split * split * 40 * s);
    c.rotate(side * split * 0.9);
    c.beginPath();
    c.rect(side < 0 ? -size * 2 : 0, -size * 2, size * 2, size * 4);
    c.clip();
    heartPath(c, 0, 0, size * grow);
    c.fillStyle = '#ff2f55'; c.fill();
    c.lineWidth = 2.2; c.strokeStyle = 'rgba(0,0,0,.8)'; c.stroke();
    c.restore();
  }
  if (age > 0.1 && age < 0.5) { // 금 간 번개 선
    c.lineWidth = 2.4 * s; c.strokeStyle = '#fff';
    c.beginPath(); c.moveTo(0, -size * 0.6); c.lineTo(size * 0.12, -size * 0.2); c.lineTo(-size * 0.1, size * 0.1); c.lineTo(size * 0.08, size * 0.4); c.stroke();
  }
  c.restore();
}
function draw(now) {
  const c = g2;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, stageW, stageH);
  const r = game.round;
  const s = fscale();
  if (r && (game.sub === 'round' || game.sub === 'reveal' || game.sub === 'intro')) {
    // 못 찾은 곳(판이 끝난 뒤)
    if (game.sub === 'reveal') {
      const pulse = 0.55 + 0.45 * Math.sin(simNow / 160);
      r.diffs.forEach((d, i) => {
        if (r.found[i]) return;
        for (const pic of [0, 1]) { const q = regionPx(d, pic); ring(c, q.px, q.py, q.rx, '#ffffff', 3.2 * s, 0.55 + 0.4 * pulse, [7 * s, 5 * s], q.ry); ring(c, q.px, q.py, q.rx * 1.28, '#ffe066', 2 * s, 0.4 * pulse, null, q.ry * 1.28); }
      });
    }
    // 찾은 곳: 찾은 사람 색 동그라미 + 이름
    for (const m of foundMarks) {
      const d = r.diffs[m.idx];
      const e = roster.get(m.slot);
      const col = e ? e.color : '#fff';
      for (const pic of [0, 1]) {
        const q = regionPx(d, pic);
        ring(c, q.px, q.py, q.rx, col, 3.6 * s, 1, null, q.ry);
        labelAt(c, e ? e.name : slotName(m.slot), q.px, q.py + q.ry + 3 * s, col, Math.round(12 * s));
      }
    }
    // 쉬움 힌트
    if (game.hint && simNow < game.hint.until && !r.found[game.hint.idx]) {
      const h = game.hint;
      const a = 0.25 + 0.2 * Math.sin(simNow / 140);
      const q = { px: (h.pic * 0.5 + h.x * 0.5) * stageW, py: h.y * stageH, rr: h.r * (stageW / 2) };
      c.save(); c.globalAlpha = a; c.lineWidth = 5 * s; c.strokeStyle = '#fff'; c.beginPath(); c.arc(q.px, q.py, q.rr * (0.8 + 0.2 * Math.sin(simNow / 220)), 0, 7); c.stroke(); c.restore();
    }
  }
  // 효과
  for (let i = effects.length - 1; i >= 0; i--) {
    const ef = effects[i];
    const t = simNow - ef.at;
    const e = roster.get(ef.slot);
    if (t > 1100) { effects.splice(i, 1); continue; }
    if (ef.k === 'pulse' && r) {
      const d = r.diffs[ef.idx]; const col = e ? e.color : '#fff';
      for (const pic of [0, 1]) { const q = regionPx(d, pic); ring(c, q.px, q.py, q.rx * (1 + t / 500), col, 3 * s, 1 - t / 900, null, q.ry * (1 + t / 500)); }
    } else if (ef.k === 'pts' && r) {
      const d = r.diffs[ef.idx]; const col = e ? e.color : '#fff';
      for (const pic of [0, 1]) {
        const q = regionPx(d, pic);
        c.save(); c.globalAlpha = 1 - t / 1100; c.font = `900 ${Math.round(22 * s)}px "Pretendard Variable", sans-serif`; c.textAlign = 'center';
        c.lineWidth = 4; c.strokeStyle = 'rgba(0,0,0,.8)'; c.strokeText(ef.text, q.px, q.py - q.ry - t / 18 * s);
        c.fillStyle = col; c.fillText(ef.text, q.px, q.py - q.ry - t / 18 * s); c.restore();
      }
    } else if (ef.k === 'break') drawBreak(c, ef, t, e);
    else if (ef.k === 'dup') {
      c.save(); c.globalAlpha = 1 - t / 1100; c.font = `800 ${Math.round(13 * s)}px "Pretendard Variable", sans-serif`; c.textAlign = 'center';
      c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,.8)'; c.strokeText(tr('이미 찾았어요'), ef.x * stageW, ef.y * stageH - 14 * s - t / 40);
      c.fillStyle = '#fff'; c.fillText(tr('이미 찾았어요'), ef.x * stageW, ef.y * stageH - 14 * s - t / 40); c.restore();
    }
  }
  // 점과 깃발: 살아 있는 사람 위에, 하트를 잃은 사람은 아래에
  const list = [...roster.values()].filter((e) => e.bot || e.connected);
  const alive = [], out = [];
  for (const e of list) { const p = r && r.players.get(e.slot); ((p && p.dead) ? out : alive).push([e, p]); }
  for (const [e, p] of [...out, ...alive]) {
    const dead = Boolean(p && p.dead);
    const hearts = p ? p.hearts : L.HEARTS;
    const px = e.x * stageW, py = e.y * stageH;
    const ds = dotSprite(e.color, dead);
    c.globalAlpha = dead ? 0.7 : 1;
    c.drawImage(ds, px - 32, py - 32, 64, 64);
    const f = flagSprite(e, hearts, dead);
    c.globalAlpha = dead ? 0.55 : 1;
    c.drawImage(f.c, clamp(px - 3, 0, Math.max(0, stageW - f.w)), Math.max(0, py - f.h + 3), f.w, f.h);
    c.globalAlpha = 1;
  }
  // 막 끝난 판의 '0 하트' 표시용 간단 연출은 break 가 맡습니다.
}

// ---------- 배너·알림 ----------
let bannerT = null;
function showBanner(big, small) {
  const b = $('banner');
  b.querySelector('b').textContent = big;
  b.querySelector('span').textContent = small;
  b.classList.add('on');
}
function hideBanner() { $('banner').classList.remove('on'); }
let toastT = null;
function toast(text, ms = 3600) {
  const m = $('msg');
  m.textContent = text;
  m.classList.add('on');
  clearTimeout(toastT);
  toastT = setTimeout(() => m.classList.remove('on'), ms);
}

// ---------- 가짜 폰(시험용) ----------
function botTick(dt) {
  const r = game.round;
  const live = game.phase === 'playing' && r;
  for (const e of roster.values()) {
    if (!e.bot) continue;
    e.wait -= dt;
    if (e.wait <= 0) {
      e.wait = 0.8 + Math.random() * 2.2;
      const open = live ? r.diffs.map((d, i) => i).filter((i) => !r.found[i]) : [];
      if (open.length && Math.random() < e.skill) {
        const i = open[Math.floor(Math.random() * open.length)];
        e.seek = { ...L.botAim(r.diffs[i], r.aspect), press: true };
      } else {
        e.seek = { x: Math.random(), y: Math.random(), press: Math.random() < 0.06 };
      }
      e.tx = e.seek.x; e.ty = e.seek.y;
      e.pressAt = 0.6 + Math.random() * 0.8;
    } else if (e.seek) {
      e.pressAt -= dt;
      if (e.seek.press && e.pressAt <= 0) { e.seek.press = false; if (live && game.sub === 'round') handleMark(e.slot, e.x, e.y); }
    }
  }
}

// ---------- 메인 루프 ----------
let lastT = performance.now();
let frames = 0, fpsAt = performance.now(), fps = 0;
let lastBoard = 0;
let drawMs = 0; // draw() 평균 시간(ms), 성능 확인용
function tick(nowT) {
  const real = Math.min(0.05, (nowT - lastT) / 1000);
  lastT = nowT;
  const dt = real * FAST;
  simNow += dt * 1000;
  frames++;
  if (nowT - fpsAt > 1000) { fps = Math.round(frames * 1000 / (nowT - fpsAt)); frames = 0; fpsAt = nowT; }
  let humans = 0; for (const e of roster.values()) if (!e.bot) humans++;
  const k = 1 - Math.exp(-(humans > 20 ? DOT_LERP_CROWD : DOT_LERP) * real);
  for (const e of roster.values()) { e.x += (e.tx - e.x) * k; e.y += (e.ty - e.y) * k; }
  if (BOTS) botTick(dt);
  if (game.phase === 'playing') {
    const r = game.round;
    if (game.sub === 'intro' && r) {
      if (simNow >= r.startAt) startRoundNow();
      else { const left = Math.ceil((r.startAt - simNow) / 1000); if (left <= 3 && left !== game.lastCount) { game.lastCount = left; sfx.count(); } }
    } else if (game.sub === 'round' && r) {
      const rem = L.remainingMs(r, simNow);
      const reason = L.checkEnd(r, simNow, present().map((q) => q.slot));
      if (reason) endRound(reason);
      else {
        const hint = L.diffCfg(game.level).hintAfter;
        if (hint && simNow - game.lastFindAt > hint * 1000 && simNow > game.nextHintAt) {
          const h = L.hintFor(r);
          if (h) { game.hint = { ...h, pic: Math.random() < 0.5 ? 0 : 1, until: simNow + HINT_SHOW_MS }; game.nextHintAt = simNow + hint * 1000 * 0.6; }
        }
        if (rem < 10000 && Math.ceil(rem / 1000) !== game.lastTick) { game.lastTick = Math.ceil(rem / 1000); sfx.tick(); }
      }
    } else if (game.sub === 'reveal' && simNow - game.subAt >= game.subLen) {
      hideBanner();
      nextScene();
    }
    updateHud(nowT);
  }
  const d0 = performance.now();
  draw(nowT);
  drawMs += (performance.now() - d0 - drawMs) * 0.05;
  requestAnimationFrame(tick);
}
function updateHud(nowT) {
  const r = game.round;
  if (!r) return;
  const rem = game.sub === 'round' ? L.remainingMs(r, simNow) : game.sub === 'intro' ? r.durationMs : 0;
  const sec = Math.ceil(rem / 1000);
  $('hTime').textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  $('hTime').classList.toggle('low', game.sub === 'round' && sec <= 10);
  $('hBar').style.transform = `scaleX(${clamp(rem / r.durationMs, 0, 1)})`;
  $('hFound').textContent = `${L.foundCount(r)} / ${r.diffs.length}`;
  if (game.sub === 'intro') { const left = Math.max(1, Math.ceil((r.startAt - simNow) / 1000)); if (left !== game.shownCount) { game.shownCount = left; $('banner').querySelector('span').textContent = `${game.introText} · ${left}`; } }
  if (nowT - lastBoard > 250) {
    lastBoard = nowT;
    const rk = ranking();
    $('bTop').innerHTML = rk.slice(0, 8).map((p) => {
      const e = roster.get(p.slot);
      return `<div class="bchip" style="--c:${e ? e.color : '#888'}"><i>${p.rank}</i><span class="sw"></span><span class="nm">${esc(e ? e.name : slotName(p.slot))}</span><span class="pt">${p.score}</span></div>`;
    }).join('');
    const pl = present();
    const alive = pl.filter((e) => { const p = r.players.get(e.slot); return !p || !p.dead; }).length;
    $('bInfo').innerHTML = `<span>${esc(tr('참가 {n}명', { n: pl.length }))}</span><span>${esc(tr('하트 남은 사람 {n}명', { n: alive }))}</span><span>${esc(tr('틀린 누르기 {n}번', { n: r.misses }))}</span>`;
    pushState(false);
  }
}

// ---------- 키보드(시험용) ----------
addEventListener('keydown', (e) => {
  if (e.code === 'Enter' && game.phase !== 'playing') startGame();
});
addEventListener('pointerdown', () => audio(), { once: true });

// ---------- 시작 ----------
syncRoster();
renderLobby();
layout();
loadManifest().then((m) => { if (m.scenes[0]) $('bg').style.setProperty('--bgimg', `url(${sceneSrc(m.scenes[0], 'a')})`); });
requestAnimationFrame(tick);
if (AUTOSTART && BOTS > 0) setTimeout(() => { if (!serverPlayers.length) startGame(); }, 1500);
window.__spot = {
  game, roster, settings, startGame, backToLobby, showResults, socket, L, effects, foundMarks, names,
  get fps() { return fps; }, get drawMs() { return drawMs; }, get now() { return simNow; }, get stage() { return { stageW, stageH }; }, handleMark, ranking
};
