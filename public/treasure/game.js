// AR 보물찾기 큰 화면: 차례·시간·점수를 맡는 심판입니다. 숨긴 자리는 화면에 절대 보이지 않아요.
// 폰 → 화면: place(특징점·물건·힌트) · pick{need} · found{id} · hint{kind,id} · start_game
// 화면 → 폰: game_state · anchor(그 폰에게만) · fb · cue · result
// 판 순서: hide(숨기기) → ready(물러나기) → seek(찾기) → reveal(공개) → 다음 판 또는 over
// 시험: ?fast=4(시간 4배)  &time=40  &ready=2
import { createSettings, fields } from '/common/settings.js';
import { t as tr, mountSwitcher } from '/common/i18n.js';
import './i18n.js';
import { sfx, audio } from './sfx.js';
import * as L from './logic.mjs';
import { ITEMS, itemOf } from './items.mjs';
import { createStage } from './stage3d.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const num = (v, d) => (v !== null && Number.isFinite(Number(v)) ? Number(v) : d);
const FAST = Math.max(1, Math.min(8, num(params.get('fast'), 1)));
const READY_MS = num(params.get('ready'), L.READY_MS / 1000) * 1000;
const MAX = 20;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const game = {
  phase: 'lobby', sub: null, round: 0, rounds: 0, endAt: 0, len: 1,
  hiders: [], done: new Set(), objects: [], totals: new Map(), hid: new Map(), pending: new Map(),
  hints: new Set(), mode: 'one', count: 1, seekMs: 180000, foundAt: 0, nextId: 1, awaySince: new Map()
};
let now = 0; // 배속을 반영한 게임 시계
let players = [];
let readyNow = new Set();
const names = new Map();

const settings = createSettings({
  game: 'treasure', keys: true,
  fields: [
    fields.choice('mode', '숨기는 사람', [{ value: 'one', label: '한 명씩' }, { value: 'all', label: '모두 함께' }], { default: 'one', hotkey: 'm' }),
    fields.choice('time', '찾는 시간', [{ value: '120', label: '2분' }, { value: '180', label: '3분' }, { value: '300', label: '5분' }], { default: '180', hotkey: 't' }),
    fields.choice('count', '숨길 개수', [{ value: '1', label: '1개' }, { value: '2', label: '2개' }, { value: '3', label: '3개' }], { default: '1', hotkey: 'n' }),
    fields.choice('rounds', '판 수', [{ value: '1', label: '1판' }, { value: '3', label: '3판' }, { value: '5', label: '5판' }], { default: '3', hotkey: 'r' })
  ],
  onChange: () => push()
});

const socket = io({ transports: ['websocket', 'polling'], tryAllTransports: true });
const send = (event, data, slot) => { if (socket.connected) socket.emit('d2c', slot != null ? { event, slot, data } : { event, data }); };
settings.attach(socket);
settings.mount($('setBox'));
settings.mount($('setBoxOver'), { compact: true });
mountSwitcher($('langBox'), { reload: true, compact: true });

const player = (s) => players.find((p) => p.slot === s);
const nameOf = (s) => player(s)?.name || names.get(s) || `${s}P`;
const colorOf = (s) => player(s)?.color || '#c9bda6';
const here = () => players.filter((p) => p.connected !== false).map((p) => p.slot);
const total = (s) => { if (!game.totals.has(s)) game.totals.set(s, { score: 0, found: 0, survived: 0 }); return game.totals.get(s); };

let toastT = 0;
function toast(text, ms = 2600) { const el = $('msg'); el.textContent = text; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), ms); }
function feed(text) {
  const li = document.createElement('li');
  li.textContent = text;
  $('feed').prepend(li);
  while ($('feed').children.length > 9) $('feed').lastChild.remove();
}
function screen(id) { for (const s of ['lobby', 'play', 'reveal', 'over']) $(s).classList.toggle('hidden', s !== id); }

// ---------- 폰에 알리기 ----------
function stateData() {
  return {
    phase: game.phase, sub: game.sub, round: game.round, rounds: game.rounds, mode: game.mode, count: game.count,
    left: Math.max(0, Math.round(game.endAt - now) / FAST), players: players.length,
    hiders: game.hiders, hiderName: game.hiders.length === 1 ? nameOf(game.hiders[0]) : '', done: [...game.done],
    objects: game.objects.map((o) => ({ id: o.id, owner: o.owner, item: o.item, found: o.found.map((f) => f.slot) })),
    settings: settings.forState()
  };
}
let lastPush = 0;
function push() { lastPush = performance.now(); send('game_state', stateData()); render(); }

// ---------- 진행 ----------
function startGame() {
  if (game.phase === 'playing') return;
  audio();
  if (here().length < 2) { toast(tr('폰이 두 대 이상 있어야 해요')); return; }
  settings.lock(true);
  Object.assign(game, { phase: 'playing', round: 0, rounds: num(settings.get('rounds'), 3), mode: settings.get('mode') || 'one', count: num(settings.get('count'), 1), seekMs: num(params.get('time'), num(settings.get('time'), 180)) * 1000 });
  if (game.mode === 'all' && here().length > 8 && game.count > 1) { game.count = 1; toast(tr('사람이 많아서 하나씩만 숨겨요')); }
  game.totals = new Map(); // hid(숨긴 횟수)는 남겨 둬서 다시 해도 안 숨겨 본 사람부터 숨깁니다
  $('feed').innerHTML = '';
  nextRound();
}
function nextRound(again = false) { // again: 숨길 사람이 나가 버린 판은 다음 사람이 이어받음
  if (!again) game.round += 1;
  if (game.round > game.rounds || here().length < 2) return finish();
  Object.assign(game, { objects: [], done: new Set(), hints: new Set(), pending: new Map() });
  game.awaySince.clear();
  game.hiders = game.mode === 'all' ? here() : [L.nextHider(here(), game.hid)];
  setSub('hide', L.HIDE_LIMIT_MS + (game.count - 1) * 75000);
  feed(game.mode === 'all' ? tr('{n}판: 모두 숨겨요', { n: game.round }) : tr('{n}판: {name} 님이 숨겨요', { n: game.round, name: nameOf(game.hiders[0]) }));
  sfx.hide();
}
function setSub(sub, ms) {
  game.sub = sub; game.len = ms; game.endAt = now + ms;
  push();
}
function maybeHidden() {
  if (game.sub !== 'hide' || !game.hiders.every((s) => game.done.has(s))) return;
  if (!game.objects.length) return nextRound(game.hiders.every((s) => game.awaySince.has(s)));
  for (const s of new Set(game.objects.map((o) => o.owner))) game.hid.set(s, (game.hid.get(s) || 0) + 1);
  setSub('ready', READY_MS);
}
function hideTimeout() {
  for (const s of game.hiders) if (!game.done.has(s)) { game.hid.set(s, (game.hid.get(s) || 0) + 1); game.done.add(s); }
  if (!game.objects.length) feed(tr('시간 안에 숨기지 못했어요'));
  maybeHidden();
}
function startSeek() {
  setSub('seek', game.seekMs);
  for (const s of here()) sendAnchors(s, game.objects.map((o) => o.id));
  sfx.start();
  feed(tr('찾기 시작! 보물 {n}개', { n: game.objects.length }));
}
function sendAnchors(slot, ids) {
  for (const o of game.objects) if (ids.includes(o.id) && o.owner !== slot) send('anchor', { id: o.id, meta: o.meta, keys: o.keys }, slot);
}
function seekersOf(o) { return [...new Set([...here().filter((s) => s !== o.owner), ...o.found.map((f) => f.slot)])]; }
function endSeek(reason) {
  if (game.sub !== 'seek') return;
  for (const o of game.objects) {
    const n = seekersOf(o).length;
    o.ownerPoints = Math.round(L.hidePoints(o.found.length, n) / game.count);
    total(o.owner).score += o.ownerPoints;
    if (n && !o.found.length) total(o.owner).survived += 1;
  }
  for (const [s, cost] of game.pending) total(s).score = Math.max(0, total(s).score - cost); // 못 찾은 채 쓴 힌트값
  const why = reason === 'all' ? '모두 찾았어요!' : reason === 'empty' ? '찾는 사람이 없어서 끝내요' : '시간 끝!';
  feed(tr(why));
  sfx.end();
  send('cue', { text: why });
  setSub('reveal', Math.min(L.REVEAL_MS * game.objects.length, 36000));
}
function finish() {
  Object.assign(game, { phase: 'over', sub: null, objects: [], hiders: [] });
  settings.lock(false);
  const rk = L.rank(game.totals);
  for (const p of rk) send('result', { rank: p.rank, score: p.score, found: p.found }, p.slot);
  $('ranking').className = rk.length > 8 ? 'two' : '';
  $('ranking').innerHTML = rk.map((p) => `<li style="--c:${colorOf(p.slot)}"><span class="rk">${p.rank}</span><i class="dot"></i><span class="nm">${esc(nameOf(p.slot))}</span><em>${esc(tr('발견 {a} · 지켜냄 {b}', { a: p.found, b: p.survived }))}</em><b>${p.score}</b></li>`).join('');
  sfx.end();
  push();
}

// ---------- 그리기 ----------
let cardsKey = '', revealStage = null, revealShown = -1;
function render() {
  if (game.phase === 'lobby') { screen('lobby'); renderLobby(); return; }
  if (game.phase === 'over') { screen('over'); return; }
  if (game.sub === 'reveal') { screen('reveal'); revealShown = -1; return; }
  screen('play');
  $('hRound').textContent = tr('{n} / {m} 판', { n: game.round, m: game.rounds });
  const title = game.sub === 'hide' ? (game.mode === 'all' ? tr('모두 숨기는 중') : tr('{name} 님이 숨기는 중', { name: nameOf(game.hiders[0]) })) : game.sub === 'ready' ? tr('숨기기 끝! 곧 찾아요') : tr('보물을 찾아요');
  $('hTitle').textContent = title;
  $('hSub').textContent = game.sub === 'hide' ? (game.mode === 'all' ? tr('다 숨긴 사람 {a} / {b}', { a: game.done.size, b: game.hiders.length }) : tr('나머지는 눈을 감고 기다려요'))
    : game.sub === 'ready' ? (game.mode === 'all' ? tr('숨긴 사람은 그 자리에서 물러나 주세요') : tr('숨긴 사람은 물러나고, 나머지는 아직 눈을 감아요')) : tr('폰 카메라로 방을 비춰 보세요');
  const key = JSON.stringify([game.sub, game.objects.map((o) => [o.id, o.found.length]), game.hiders, [...game.done], players.map((p) => p.name)]);
  if (key !== cardsKey) {
    cardsKey = key;
    $('cards').className = `cards${Math.max(game.objects.length, game.hiders.length) > 4 ? ' many' : ''}`;
    $('cards').innerHTML = game.sub === 'hide'
      ? game.hiders.map((s) => `<div class="card${game.done.has(s) ? ' done' : ''}" style="--c:${colorOf(s)}"><div class="secret">${game.done.has(s) ? '✓' : '?'}</div><div class="by"><i class="dot"></i><span class="nm">${esc(nameOf(s))}</span></div></div>`).join('')
      : game.objects.map((o) => `<div class="card${o.found.length ? ' done' : ''}" style="--c:${colorOf(o.owner)}"><img src="/treasure/thumbs/${o.item}.webp" alt=""><h4>${esc(tr(itemOf(o.item).name))}</h4><div class="by"><i class="dot"></i><span class="nm">${esc(tr('{name} 님이 숨김', { name: nameOf(o.owner) }))}</span></div><div class="finders">${game.objects.length > 4 ? (o.found.length ? `<span style="--c:var(--gold)">${esc(tr('{n}명 발견', { n: o.found.length }))}</span>` : '') : o.found.slice(0, 8).map((f) => `<span style="--c:${colorOf(f.slot)}">${esc(nameOf(f.slot))}</span>`).join('')}</div></div>`).join('');
  }
  renderScores();
}
function renderScores() {
  const list = players.map((p) => ({ slot: p.slot, score: total(p.slot).score })).sort((a, b) => b.score - a.score || a.slot - b.slot);
  $('scores').className = list.length > 10 ? 'two' : '';
  $('scores').innerHTML = list.map((p) => `<li style="--c:${colorOf(p.slot)}"><i class="dot"></i><span class="nm">${esc(nameOf(p.slot))}</span><b>${p.score}</b></li>`).join('');
}
function renderLobby() {
  $('playerCount').textContent = `${players.length} / ${MAX}`;
  $('slots').innerHTML = players.length
    ? players.map((p) => `<span class="slot${p.connected === false ? ' away' : ''}" style="--c:${p.color}"><i></i><b>${esc(p.name)}</b>${readyNow.has(p.slot) ? '<em>✓</em>' : ''}</span>`).join('')
    : `<span class="slot empty">${esc(tr('QR을 찍고 들어오면 자리가 생겨요'))}</span>`;
}
$('shelf').innerHTML = ['teddy', 'succulent', 'ball', 'headphones', 'duck', 'sneaker', 'clock', 'mug', 'apple'].map((id) => `<figure><img src="/treasure/thumbs/${id}.webp" alt=""></figure>`).join('');

function renderClue() {
  const half = game.sub === 'seek' && game.endAt - now < game.len / 2;
  const list = half ? game.objects.filter((o) => !o.found.length && (o.meta.area || o.meta.words)) : [];
  $('clue').classList.toggle('hidden', !list.length);
  if (list.length) {
    const o = list[Math.floor(now / 6000) % list.length];
    $('clue').textContent = tr('힌트 · {name}: {hint}', { name: tr(itemOf(o.item).name), hint: [o.meta.area ? tr(o.meta.area) : '', o.meta.words].filter(Boolean).join(' · ') });
  }
}
function renderReveal(t) {
  const n = game.objects.length;
  const i = Math.min(n - 1, Math.floor((1 - (game.endAt - now) / game.len) * n));
  const o = game.objects[Math.max(0, i)];
  if (!o) return;
  if (!revealStage) revealStage = createStage($('turn'));
  if (revealShown !== i) {
    revealShown = i;
    $('rOwner').textContent = tr('{name} 님이 숨긴 물건', { name: nameOf(o.owner) });
    $('rName').textContent = tr(itemOf(o.item).name);
    $('rVerdict').textContent = o.found.length ? tr('{n}명이 찾았어요 · 숨긴 사람 +{p}', { n: o.found.length, p: o.ownerPoints }) : tr('아무도 못 찾았어요! 숨긴 사람 +{p}', { p: o.ownerPoints });
    $('rList').innerHTML = o.found.slice(0, 8).map((f, k) => `<li style="--c:${colorOf(f.slot)}"><span class="rk">${k + 1}</span><i class="dot"></i><span class="nm">${esc(nameOf(f.slot))}</span><b>+${f.points}</b></li>`).join('');
  }
  revealStage.turntable(o.item, t / 1000);
}

// ---------- 반복 ----------
let last = performance.now(), lastSec = 0;
function loop() {
  const real = performance.now();
  now += Math.min(1000, real - last) * FAST;
  last = real;
  if (game.phase !== 'playing') return;
  const left = game.endAt - now;
  if (game.sub === 'hide') {
    // 숨기는 사람이 12초 넘게 끊기면 건너뜁니다
    for (const s of game.hiders) {
      if (here().includes(s)) { game.awaySince.delete(s); continue; }
      if (!game.awaySince.has(s)) game.awaySince.set(s, real);
      else if (real - game.awaySince.get(s) > 12000 && !game.done.has(s)) { game.done.add(s); game.hid.set(s, (game.hid.get(s) || 0) + 1); feed(tr('{name} 님이 나가서 건너뛰어요', { name: nameOf(s) })); maybeHidden(); push(); }
    }
    if (game.sub === 'hide' && left <= 0) hideTimeout();
  } else if (game.sub === 'ready' && left <= 0) startSeek();
  else if (game.sub === 'seek') {
    if (left <= 0) endSeek('time');
    else if (L.allFound(game.objects, here()) && real - game.foundAt > 2200) endSeek('all'); // 마지막 사람이 '찾았어요'를 볼 시간
    else if (!L.nobodyLooking(game.objects, here())) game.awaySince.delete('all');
    else if (!game.awaySince.has('all')) game.awaySince.set('all', real);
    else if (real - game.awaySince.get('all') > 12000) endSeek('empty'); // 찾는 사람이 모두 나감
  } else if (game.sub === 'reveal' && left <= 0) nextRound();
  if (game.phase !== 'playing') return;
  const rem = Math.max(0, game.endAt - now);
  const sec = Math.ceil(rem / 1000);
  $('hTime').textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  $('hTime').classList.toggle('low', game.sub === 'seek' && sec <= 10);
  $('hBar').style.transform = `scaleX(${Math.min(1, rem / game.len)})`;
  if (game.sub === 'seek' && sec !== lastSec && sec <= 10 && sec > 0) sfx.tick();
  lastSec = sec;
  renderClue();
  if (real - lastPush > 2000) push();
}
setInterval(loop, 100);
(function frame(t) { if (game.sub === 'reveal') renderReveal(t || 0); requestAnimationFrame(frame); })();

// ---------- 받기 ----------
socket.on('connect', () => {
  let saved = null;
  try { saved = sessionStorage.getItem('pcg-treasure-room'); } catch (e) {}
  socket.emit('join', { role: 'display', game: 'treasure', room: saved });
});
let hadRoom = false;
socket.on('room', async (r) => {
  try { sessionStorage.setItem('pcg-treasure-room', r.code); } catch (e) {}
  players = r.players || [];
  if (r.fresh && hadRoom && game.phase !== 'lobby') { game.phase = 'lobby'; game.sub = null; settings.lock(false); toast(tr('서버가 다시 시작돼서 대기실로 돌아왔어요')); }
  hadRoom = true;
  $('code').textContent = r.code;
  $('codeMini').textContent = r.code;
  try {
    const res = await fetch(`/api/qr?room=${r.code}`).then((x) => x.json());
    $('qr').src = res.qr; $('qrMini').src = res.qr;
    $('url').textContent = res.url.replace(/^https?:\/\//, '');
    $('warn').classList.toggle('hidden', Boolean(res.secure));
  } catch (e) {}
  push();
});
socket.on('players', (p) => {
  const before = new Set(players.map((x) => x.slot));
  players = (p && p.players) || [];
  for (const x of players) names.set(x.slot, x.name);
  const joined = players.filter((x) => !before.has(x.slot));
  if (joined.length) sfx.join();
  // 이름은 들어온 직후에 따로 오므로 잠깐 뒤에 알립니다
  if (game.phase === 'playing') for (const x of joined) setTimeout(() => { const text = tr('{name} 합류', { name: nameOf(x.slot) }); toast(text); feed(text); send('cue', { text: '{name} 합류', name: nameOf(x.slot) }); }, 700);
  cardsKey = '';
  push();
});
socket.on('display_replaced', () => $('replaced').classList.remove('hidden'));
socket.on('ready_state', (st) => { readyNow = new Set(st?.ready || []); if (game.phase === 'lobby') renderLobby(); });
socket.on('start_game', startGame);
socket.on('place', (d) => {
  const s = d && d.slot;
  if (game.phase !== 'playing' || game.sub !== 'hide' || !game.hiders.includes(s) || game.done.has(s)) return;
  const m = d.meta, keys = d.keys;
  if (!m || !ITEMS.some((i) => i.id === m.item) || !Array.isArray(keys) || !keys.length || keys.length > 8 || !Number.isFinite(m.size) || JSON.stringify(keys).length > 300000) { send('fb', { k: 'bad', text: '전송에 실패했어요. 다시 놓아 주세요.' }, s); return; }
  const meta = { item: m.item, mode: m.mode === 'wall' ? 'wall' : 'flat', size: m.size, yaw: Number(m.yaw) || 0, pitch: Number.isFinite(m.pitch) ? m.pitch : null, g: m.g !== false, area: L.AREAS.includes(m.area) ? m.area : '', words: String(m.words || '').replace(/[<>]/g, '').slice(0, 20), level: m.level };
  game.objects.push({ id: game.nextId++, owner: s, item: meta.item, meta, keys, found: [] });
  if (game.objects.filter((o) => o.owner === s).length >= game.count) game.done.add(s);
  sfx.hide();
  feed(tr('{name} 님이 하나 숨겼어요', { name: nameOf(s) }));
  push();
  maybeHidden();
});
socket.on('pick', (d) => { if (d && Array.isArray(d.need) && (game.sub === 'ready' || game.sub === 'seek')) sendAnchors(d.slot, d.need.slice(0, 60)); });
socket.on('found', (d) => {
  if (game.sub !== 'seek' || !d) return;
  const o = game.objects.find((x) => x.id === d.id), s = d.slot;
  if (!o || o.owner === s || o.found.some((f) => f.slot === s)) return;
  const points = L.findPoints(o.found.length, game.endAt - now, game.len, game.pending.get(s) || 0);
  game.pending.delete(s);
  o.found.push({ slot: s, points });
  game.foundAt = performance.now();
  total(s).score += points; total(s).found += 1;
  send('fb', { k: 'found', points }, s);
  feed(tr('{name} 님이 찾았어요: {item} +{p}', { name: nameOf(s), item: tr(itemOf(o.item).name), p: points }));
  toast(tr('{name} 님이 찾았어요!', { name: nameOf(s) }));
  sfx.found();
  push();
});
socket.on('hint', (d) => {
  if (game.sub !== 'seek' || !d || !L.HINT_COST[d.kind]) return;
  const key = `${d.slot}:${d.kind}:${d.id}`;
  const o = game.objects.find((x) => x.id === d.id);
  if (!o || (d.kind === 'area' && !o.meta.area && !o.meta.words) || (d.kind === 'side' && o.meta.pitch == null)) return; // 알려 줄 것이 없으면 값을 받지 않음
  if (d.kind !== 'radar' && game.hints.has(key)) return;
  game.hints.add(key);
  game.pending.set(d.slot, (game.pending.get(d.slot) || 0) + L.HINT_COST[d.kind]);
  feed(tr('{name} 님이 힌트를 썼어요', { name: nameOf(d.slot) }));
});
render();
window.__treasure = { game, get players() { return players; }, startGame, settings };
