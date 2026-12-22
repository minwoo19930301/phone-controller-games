// HUE CLASH 큰 화면: 체력·탄약·점수·부활의 권한자이고 관중용 중계 화면입니다.
// 폰 → 화면: profile(옷 특징값) · fire · reload · status(volatile) · team · calibrate · start_game
// 화면 → 폰: game_state · roster(이름·색·특징값·상태) · fb · hit · cue · result
// 누가 맞았는지는 폰이 본 특징값을 여기서 다시 비교해 정합니다(logic.mjs). 사진은 오지 않습니다.
// 시험 주소: ?bots=N&autostart (예시 옷을 입은 봇이 서로 쏩니다) &fast=4 &mode=team &time=2  window.__lasertag
import { createSettings, fields } from '/common/settings.js';
import { createSamples } from '/common/samples.js';
import { t, lang, mountSwitcher } from '/common/i18n.js';
import './i18n.js';
import * as L from './logic.mjs';

// 사전이 있는 언어(en·ja·zh)는 브라우저 자동 번역이 다시 건드리지 않게 막습니다(번역된 글을 한 번 더 옮겨 깨뜨립니다).
if (['en', 'ja', 'zh'].includes(lang())) document.documentElement.classList.add('notranslate');
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const BOTS = clamp(parseInt(params.get('bots'), 10) || 0, 0, L.MAX_PLAYERS);
const FAST = clamp(Number(params.get('fast')) || 1, 1, 12);
const INTRO_MS = 3600;
const HSL = (s) => `hsl(${Math.round((s * 137.508) % 360)} 100% 62%)`;

const game = { phase: 'lobby', sub: null, mode: 'ffa', durationMs: 180000, match: null, results: [] };
const roster = new Map(); // slot -> { slot, name, color, bot, connected, team, d, cu, cl, h, w }
let serverPlayers = [], readyNow = new Set(), roomCode = '', hadRoom = false, demo = [];
let simNow = 0;

const settings = createSettings({
  game: 'lasertag', keys: true,
  fields: [
    fields.choice('mode', '방식', [{ value: 'ffa', label: '개인전' }, { value: 'team', label: '팀전' }], { default: 'ffa', hotkey: 'm' }),
    fields.choice('time', '시간', [{ value: '2', label: '2분' }, { value: '3', label: '3분' }, { value: '5', label: '5분' }], { default: '3', hotkey: 't' })
  ],
  onChange: () => { if (game.phase !== 'playing') game.mode = settings.get('mode'); renderLobby(); pushState(); sendRoster(); }
});
game.mode = params.get('mode') || settings.get('mode');

// ---------- 소리 ----------
let actx = null, smp = null;
function audio() {
  if (!actx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    actx = new AC();
    const master = actx.createDynamicsCompressor(); master.connect(actx.destination);
    smp = createSamples(actx, master);
    smp.preload(['scifi/laser-shot', 'gun/impact', 'ui/ding', 'ui/countdown', 'ui/fanfare', 'crowd/ooh', 'crowd/cheer-big', 'ui/pop']);
  }
  if (actx.state === 'suspended') actx.resume();
}
const play = (name, opts) => smp && actx.state === 'running' && smp.play(name, opts);
addEventListener('pointerdown', audio);
addEventListener('keydown', audio);

// ---------- 연결 ----------
mountSwitcher($('langBox'), { reload: true, compact: true });
const socket = io({ transports: ['websocket', 'polling'], tryAllTransports: true });
function send(event, data, slot) { if (socket.connected) socket.emit('d2c', slot != null ? { event, slot, data } : { event, data }); }
settings.attach(socket);
settings.mount($('setBox'));
settings.mount($('setBoxOver'), { compact: true });
socket.on('connect', () => {
  let saved = null; try { saved = sessionStorage.getItem('pcg-lasertag-room'); } catch (e) {}
  socket.emit('join', { role: 'display', game: 'lasertag', room: saved });
});
socket.on('room', async (r) => {
  try { sessionStorage.setItem('pcg-lasertag-room', r.code); } catch (e) {}
  serverPlayers = r.players || []; roomCode = r.code; syncRoster();
  if (r.fresh && hadRoom && game.phase !== 'lobby') backToLobby('서버가 다시 시작돼서 대기실로 돌아왔어요');
  hadRoom = true;
  $('code').textContent = $('codeMini').textContent = r.code;
  try {
    const res = await fetch(`/api/qr?room=${r.code}`).then((x) => x.json());
    $('qr').src = $('qrMini').src = res.qr;
    $('url').textContent = res.url.replace(/^https?:\/\//, '');
    $('warn').classList.toggle('hidden', Boolean(res.secure));
  } catch (e) {}
  renderLobby(); pushState(); sendRoster();
});
socket.on('players', (p) => {
  const before = new Set(serverPlayers.map((x) => x.slot));
  serverPlayers = (p && p.players) || [];
  const joined = serverPlayers.filter((x) => !before.has(x.slot));
  if (joined.length) play('ui/pop', { gain: 0.7 });
  syncRoster();
  if (game.phase === 'playing') for (const x of joined) setTimeout(() => toast(t('{name} 합류', { name: nameOf(x.slot) })), 700);
  renderLobby(); pushState(); sendRoster();
});
socket.on('display_replaced', () => $('replaced').classList.remove('hidden'));
socket.on('ready_state', (st) => { readyNow = new Set(st && Array.isArray(st.ready) ? st.ready : []); renderLobby(); });
socket.on('start_game', () => startGame());
socket.on('profile', (m) => {
  const e = m && roster.get(m.slot);
  if (!e || !L.validDescriptor(m.d)) return;
  const hex = (v) => (/^#[0-9a-f]{6}$/i.test(v) ? v : '#667');
  e.d = { u: m.d.u, l: m.d.l || null }; e.cu = hex(m.cu); e.cl = hex(m.cl);
  if (game.match) { const p = game.match.players.get(e.slot); if (p) { p.d = e.d; p.d0 = e.d; } }
  syncMembers(); renderLobby(); sendRoster(); pushState();
});
socket.on('team', (m) => {
  const e = m && roster.get(m.slot);
  if (!e || (m.team !== 'A' && m.team !== 'B') || game.phase === 'playing') return;
  e.team = m.team; renderLobby(); sendRoster();
});
socket.on('status', (m) => { const e = m && roster.get(m.slot); if (e) e.h = typeof m.h === 'number' && Number.isFinite(m.h) ? m.h : null; });
// 새로 붙거나 다시 붙은 폰은 지금 체력·탄약·점수도 받아야 합니다.
socket.on('calibrate', (m) => { sendRoster(); pushState(); if (m) fb(m.slot, { k: 'st' }); });
socket.on('reload', (m) => {
  if (game.phase !== 'playing' || !m || !L.reload(game.match, m.slot, Number(m.w), simNow)) return;
  dirty = true;
});
socket.on('fire', (m) => { if (m) onFire(m.slot, m); });

// ---------- 참가자 ----------
const nameOf = (s) => (roster.get(s) || {}).name || (serverPlayers.find((p) => p.slot === s) || {}).name || `${s}P`;
const freshTeam = () => { let a = 0, b = 0; for (const e of roster.values()) if (e.team === 'A') a++; else b++; return a <= b ? 'A' : 'B'; };
function syncRoster() {
  const humans = new Map(serverPlayers.map((p) => [p.slot, p]));
  for (const [s, e] of roster) {
    if (e.bot) { if (humans.has(s)) { roster.delete(s); if (game.match) game.match.players.delete(s); } continue; }
    const p = humans.get(s);
    if (!p) { if (game.phase === 'playing') { e.connected = false; continue; } roster.delete(s); continue; }
    e.connected = p.connected !== false; e.name = p.name;
  }
  for (const [s, p] of humans) if (!roster.has(s)) roster.set(s, { slot: s, name: p.name, color: p.color.startsWith('#') ? p.color : HSL(s), bot: false, connected: p.connected !== false, team: freshTeam(), d: null, h: null, w: 0 });
  let need = Math.min(BOTS, L.MAX_PLAYERS - humans.size) - [...roster.values()].filter((e) => e.bot).length;
  for (let s = L.MAX_PLAYERS; s >= 1 && need > 0 && demo.length; s--) {
    if (roster.has(s)) continue;
    const k = [...roster.values()].filter((e) => e.bot).length;
    const d = demo[k % demo.length];
    roster.set(s, { slot: s, name: d.name + (k >= demo.length ? ` ${1 + Math.floor(k / demo.length)}` : ''), color: HSL(k + 1), bot: true, connected: true, team: freshTeam(), d: d.d, cu: d.cu, cl: d.cl, h: null, w: 0, wait: 1 + Math.random() * 2 });
    need--;
  }
  syncMembers();
}
const duel = () => { const m = game.phase === 'playing' ? game.match : null; return L.isDuel([...roster.values()].map((e) => ({ d: e.d, here: e.connected, playing: Boolean(m && m.players.has(e.slot)) }))); };
// 판에 들어가는 사람: 옷을 등록한 사람. 둘이서 하면 등록이 없어도 됩니다.
function syncMembers() {
  const m = game.match;
  if (!m || game.phase !== 'playing') return;
  const present = [...roster.values()].filter((e) => e.connected);
  const two = duel();
  m.anyPerson = two;
  for (const e of roster.values()) {
    let p = m.players.get(e.slot);
    if (p) { p.away = !e.connected; continue; }
    if (!e.connected || (!e.d && !(two && present.length === 2))) continue;
    p = L.addPlayer(m, e.slot, { team: e.team, d: e.d, now: simNow });
    if (game.sub === 'round') { fb(e.slot, { k: 'st' }); dirty = true; }
  }
  if (present.length > 2 && !two && !game.askedReg && present.some((e) => !e.d)) { game.askedReg = true; send('cue', { text: '세 명부터는 옷 등록이 필요해요' }); }
}

// ---------- 대기실 ----------
function figure(e) {
  const u = e.cu || '#3a4157', l = e.cl || '#2b3042';
  return `<svg class="fig" viewBox="0 0 30 46" aria-hidden="true"><circle cx="15" cy="7" r="6" fill="${e.d ? '#e8c9a8' : '#555d75'}"/><path d="M5 17q0-3 4-3h12q4 0 4 3l2 13h-5v-7l-.5 9h-13L8 23v7H3z" fill="${u}"/><path d="M8.5 32h13l-.5 14h-4.6L15 37l-1.4 9H9z" fill="${l}"/></svg>`;
}
function renderLobby() {
  const list = [...roster.values()].sort((a, b) => a.slot - b.slot);
  $('playerCount').textContent = `${list.length} / ${L.MAX_PLAYERS}`;
  const two = list.length === 2;
  $('slots').classList.toggle('many', list.length > 8);
  $('slots').innerHTML = list.map((e) => `<div class="slot${e.connected ? '' : ' away'}" style="--c:${e.color}">${figure(e)}<div class="who"><b translate="no">${esc(e.name)}</b><small class="${e.d ? 'ok' : ''}">${esc(t(e.d ? (readyNow.has(e.slot) ? '준비 완료' : '옷 등록 ✓') : two ? '바로 할 수 있어요' : '옷을 찍어 주세요'))}</small></div>${game.mode === 'team' ? `<em class="team ${e.team}">${e.team}</em>` : ''}</div>`).join('')
    || `<div class="slot empty">${esc(t('QR을 찍고 들어와 주세요'))}</div>`;
  const pairs = list.length > 2 ? L.lookalikes(list) : [];
  const color = pairs.length ? L.suggestColor(list) : null;
  $('warns').innerHTML = pairs.slice(0, 3).map((p) => `<span>${esc(t('{a}·{b} 옷이 비슷해요. {c} 겉옷이나 수건을 두르고 다시 찍어요', { a: nameOf(p.a), b: nameOf(p.b), c: '\u0001' })).replace('\u0001', `<i style="background:${color.color}"></i>${esc(t(color.name))}`)}</span>`).join('');
}

// ---------- 폰으로 상태 ----------
function pushState() {
  const m = game.match;
  send('game_state', {
    phase: game.phase, sub: game.sub, mode: game.mode, code: roomCode,
    left: m && game.phase === 'playing' ? Math.round((m.end - Math.max(simNow, m.start)) / FAST) : 0,
    teams: m && game.mode === 'team' ? m.teamScore : null,
    settings: settings.forState()
  });
}
let rosterTimer = null;
function sendRoster() {
  clearTimeout(rosterTimer);
  rosterTimer = setTimeout(() => {
    const m = game.phase === 'playing' ? game.match : null, two = duel();
    send('roster', {
      list: [...roster.values()].filter((e) => e.connected).map((e) => {
        const p = m && m.players.get(e.slot);
        // x: 옷 등록 없이 하는 두 사람
        return { s: e.slot, x: two && (!m || Boolean(p)), n: e.name, c: e.color, t: p ? p.team : e.team, d: p ? p.d : e.d, down: Boolean(p && L.isDown(p, simNow)), prot: Boolean(p && simNow < p.safeUntil) };
      })
    });
  }, 60);
}
function fb(slot, extra) {
  const e = roster.get(slot), m = game.match;
  const p = m && m.players.get(slot);
  if (!e || e.bot || !p) return;
  send('fb', { hp: Math.max(0, p.hp), ammo: p.ammo, kills: p.kills, down: Math.max(0, Math.round((p.downUntil - simNow) / FAST)), safe: Math.max(0, Math.round((p.safeUntil - simNow) / FAST)), ...extra }, slot);
}

// ---------- 시작·진행·끝 ----------
function startGame() {
  if (game.phase === 'playing') return;
  audio();
  const present = [...roster.values()].filter((e) => e.connected);
  if (!present.length) { toast(t('폰을 먼저 연결해 주세요. QR을 찍고 들어오면 자리가 생겨요.')); return; }
  // 혼자 시작하면 맞힐 사람이 없는 빈 판이 끝까지 흐릅니다.
  if (present.length < 2) { toast(t('두 명부터 할 수 있어요. 친구도 QR을 찍어 주세요'), 4000); return; }
  settings.lock(true);
  game.mode = params.get('mode') || settings.get('mode');
  if (game.mode === 'team' && (present.every((e) => e.team === 'A') || present.every((e) => e.team === 'B'))) present.forEach((e, i) => { e.team = i % 2 ? 'B' : 'A'; });
  game.durationMs = Number(params.get('time') || settings.get('time')) * 60000;
  game.match = L.createMatch({ mode: game.mode, durationMs: game.durationMs, now: simNow + INTRO_MS * FAST });
  game.phase = 'playing'; game.sub = 'intro'; game.askedReg = false; game.results = [];
  $('lobby').classList.add('hidden'); $('over').classList.add('hidden'); $('hud').classList.remove('hidden');
  $('feed').textContent = ''; cardsKey = ''; shots.length = 0;
  syncMembers();
  for (const p of game.match.players.values()) p.safeUntil = game.match.start + L.PROTECT_MS;
  banner('3', t('주변을 보고 천천히 움직여요'));
  pushState(); sendRoster();
  for (const e of roster.values()) fb(e.slot, { k: 'st' });
  renderHud(true);
}
function showResults() {
  if (game.phase !== 'playing') return;
  game.phase = 'over'; game.sub = null;
  const m = game.match, rk = L.ranking(m);
  game.results = rk;
  const win = m.mode === 'team' ? L.winningTeam(m) : null;
  const first = rk.filter((p) => p.rank === 1);
  $('winner').textContent = m.mode === 'team' ? (win ? t('{t}팀 승리! {a} : {b}', { t: win, a: m.teamScore.A, b: m.teamScore.B }) : t('무승부')) : first.length === 1 ? t('{name} 우승!', { name: nameOf(first[0].slot) }) : t('무승부');
  const info = (p) => roster.get(p.slot) || { color: '#889', name: `${p.slot}P` };
  $('podium').innerHTML = rk.slice(0, 3).map((p, i) => { const e = info(p); return `<div class="pod r${i + 1}" style="--c:${e.color}"><div class="rk">${p.rank}</div>${figure(e)}<b translate="no">${esc(e.name)}</b><span>${esc(t('태그 {k} · 당함 {d}', { k: p.kills, d: p.downs }))}</span><span>${esc(t('명중 {n}%', { n: p.shots ? Math.round(100 * p.hits / p.shots) : 0 }))}</span></div>`; }).join('');
  $('rest').innerHTML = rk.slice(3).map((p) => { const e = info(p); return `<div style="--c:${e.color}"><i>${p.rank}</i><b translate="no">${esc(e.name)}</b><span>${p.kills} / ${p.downs}</span></div>`; }).join('');
  for (const p of rk) { const e = roster.get(p.slot); if (e && !e.bot) send('result', { text: '{rank}위 · 태그 {n}', rank: p.rank, kills: p.kills, downs: p.downs }, p.slot); }
  settings.lock(false);
  $('hud').classList.add('hidden'); $('banner').classList.add('hidden'); $('over').classList.remove('hidden');
  shots.length = 0;
  play('ui/fanfare-win'); play('crowd/cheer-big', { gain: 0.7 });
  syncRoster(); pushState(); sendRoster();
}
function backToLobby(why) {
  game.phase = 'lobby'; game.sub = null; game.match = null; settings.lock(false);
  $('hud').classList.add('hidden'); $('over').classList.add('hidden'); $('banner').classList.add('hidden'); $('lobby').classList.remove('hidden');
  syncRoster(); renderLobby(); pushState(); sendRoster();
  if (why) toast(t(why));
}

// ---------- 쏘기 ----------
let dirty = false;
function onFire(slot, m) {
  const match = game.match;
  if (game.phase !== 'playing' || game.sub !== 'round' || !match) return;
  const e = roster.get(slot);
  if (!e) return;
  const res = L.fire(match, slot, { w: m.w, zone: m.z, size: m.s, d: m.d }, simNow);
  if (res.k === 'ignore' || res.k === 'empty' || res.k === 'reloading') { fb(slot, { k: 'st' }); return; }
  e.w = Number(m.w) || 0;
  dirty = true;
  play('scifi/laser-shot', { gain: 0.25, rate: [1.3, 0.8, 0.65][e.w], jitter: 0.05 });
  const v = res.victim != null ? roster.get(res.victim) : null;
  if (res.k === 'miss') { fb(slot, { k: 'miss', why: res.why }); shots.push({ from: slot, to: null, color: e.color, at: performance.now(), w: e.w }); sendRoster(); return; }
  fb(slot, { k: res.k, name: v.name, color: v.color, dmg: res.dmg, half: res.half });
  const tag = res.k === 'tag';
  // 맞은 사람 기준 방향: 쏜 사람을 향하는 방위(쏜 방향 + 180) − 내가 보는 방위
  const dir = typeof m.h === 'number' && typeof v.h === 'number' ? Math.round((m.h + 180 - v.h + 720) % 360) : null;
  if (!v.bot) send('hit', { name: e.name, color: e.color, dmg: res.dmg, hp: res.hp, dir, tag, down: tag ? Math.round(L.RESPAWN_MS / FAST) : 0 }, v.slot);
  shots.push({ from: slot, to: v.slot, color: e.color, at: performance.now(), w: e.w, dmg: res.dmg, tag });
  const card = cardEls.get(v.slot);
  if (card) { card.el.classList.remove('ouch'); void card.el.offsetWidth; card.el.classList.add('ouch'); }
  if (tag) {
    feed(e, v);
    send('cue', { kind: 'feed', text: '{a} ⚡ {b}', a: e.name, b: v.name, color: e.color });
    play('ui/ding', { gain: 0.8 }); play('crowd/ooh', { gain: 0.45 });
    sendRoster(); pushState();
  } else { play('gun/impact', { gain: 0.4 }); sendRoster(); }
}
function feed(a, b) {
  const d = document.createElement('div');
  d.innerHTML = `<b translate="no" style="color:${a.color}">${esc(a.name)}</b><em>⚡</em><b translate="no" style="color:${b.color}">${esc(b.name)}</b>`;
  $('feed').prepend(d);
  while ($('feed').children.length > 7) $('feed').lastChild.remove();
}

// ---------- 경기 화면 ----------
const cardEls = new Map();
let cardsKey = '';
function layoutCards(n) {
  const box = $('cards');
  const W = box.clientWidth || 1200, H = box.clientHeight || 700;
  const gap = n > 12 ? 6 : 12;
  let best = null;
  for (let cols = 1; cols <= 5; cols++) {
    const rows = Math.ceil(n / cols), w = (W - gap * (cols - 1)) / cols, h = Math.min((H - gap * (rows - 1)) / rows, w * 0.55, 260);
    const score = Math.min(w, h * 2.6) * h;
    if (!best || score > best.score) best = { cols, h, score };
  }
  box.style.setProperty('--cols', best.cols); box.style.setProperty('--rowh', `${Math.floor(best.h)}px`); box.style.setProperty('--gap', `${gap}px`);
}
function renderHud() {
  const m = game.match;
  if (!m || game.phase !== 'playing') return;
  const list = [...roster.values()].sort((a, b) => (m.mode === 'team' ? a.team.localeCompare(b.team) : 0) || a.slot - b.slot);
  const key = list.map((e) => `${e.slot}:${e.name}:${e.cu}:${e.team}`).join('|');
  if (key !== cardsKey) {
    cardsKey = key; cardEls.clear();
    $('cards').innerHTML = list.map((e) => `<div class="card" data-s="${e.slot}" style="--c:${e.color}">${figure(e)}<div class="body"><b class="nm" translate="no">${m.mode === 'team' ? `<em class="${e.team}">${e.team}</em>` : ''}${esc(e.name)}</b><div class="hp"><i></i></div><div class="meta"></div></div><div class="kd"><b>0</b><span>${esc(t('태그'))}</span></div><div class="veil"></div></div>`).join('');
    for (const el of $('cards').children) cardEls.set(Number(el.dataset.s), { el, hp: el.querySelector('.hp i'), meta: el.querySelector('.meta'), k: el.querySelector('.kd b'), veil: el.querySelector('.veil') });
    layoutCards(list.length);
  }
  for (const e of list) {
    const c = cardEls.get(e.slot), p = m.players.get(e.slot);
    if (!c) continue;
    const down = p && L.isDown(p, simNow);
    c.el.classList.toggle('down', Boolean(down));
    const wait = !p || (!p.d && !m.anyPerson);
    c.el.classList.toggle('wait', wait);
    c.el.classList.toggle('shield', Boolean(p && !down && game.sub === 'round' && simNow < p.safeUntil));
    c.el.classList.toggle('away', !e.connected);
    c.veil.textContent = wait ? t('옷 등록 중') : down ? t('{n}초 뒤 복귀', { n: Math.ceil((p.downUntil - simNow) / 1000) }) : '';
    const hp = p ? Math.max(0, p.hp) : 0;
    c.hp.style.width = `${hp}%`; c.hp.classList.toggle('low', hp <= 35);
    const w = e.w || 0;
    c.meta.textContent = p ? `${t(L.WEAPONS[w].name)} ${p.reloadW === w ? t('장전 중') : `${p.ammo[w]}/${L.WEAPONS[w].mag}`} · ${t('당함 {d}', { d: p.downs })}` : '';
    c.k.textContent = p ? p.kills : 0;
  }
  const left = Math.max(0, Math.ceil((m.end - Math.max(simNow, m.start)) / 1000));
  $('time').textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  $('time').classList.toggle('low', left <= 15 && game.sub === 'round');
  $('modeTag').textContent = t(m.mode === 'team' ? '팀전' : '개인전');
  $('sideA').classList.toggle('hidden', m.mode !== 'team'); $('sideB').classList.toggle('hidden', m.mode !== 'team');
  $('scoreA').textContent = m.teamScore.A; $('scoreB').textContent = m.teamScore.B;
  $('rankList').innerHTML = L.ranking(m).slice(0, list.length > 8 ? 8 : 6).map((p) => { const e = roster.get(p.slot); return `<li style="--c:${e ? e.color : '#888'}"><i>${p.rank}</i><span class="sw"></span><span class="nm" translate="no">${esc(nameOf(p.slot))}</span><span>${p.kills}</span></li>`; }).join('');
}

// ---------- 배경과 광선 ----------
const bg = $('arena').getContext('2d'), fx = $('beams').getContext('2d');
const shots = [];
let W = 0, H = 0, dpr = 1;
function resize() {
  W = innerWidth; H = innerHeight; dpr = Math.min(devicePixelRatio || 1, 2);
  for (const id of ['arena', 'beams']) { $(id).width = W * dpr; $(id).height = H * dpr; }
  cardsKey = '';
}
addEventListener('resize', resize); resize();
// 관중용 무대: 원근 바닥과 천천히 도는 빛. 실제 위치 지도가 아닙니다.
function drawArena(now) {
  const g = bg; g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = '#070914'; g.fillRect(0, 0, W, H);
  const hz = H * 0.46;
  for (const [x, col, k] of [[0.12, '87,240,255', 1], [0.9, '214,139,255', -1], [0.55, '255,177,61', 0.6]]) {
    const a = Math.sin(now / 4200 * k + x * 9) * 0.34;
    g.save(); g.translate(W * x, -40); g.rotate(a);
    const gr = g.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, `rgba(${col},.2)`); gr.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = gr; g.beginPath(); g.moveTo(-14, 0); g.lineTo(14, 0); g.lineTo(W * 0.11, H); g.lineTo(-W * 0.11, H); g.fill(); g.restore();
  }
  g.lineWidth = 1;
  for (let i = -18; i <= 18; i++) { g.strokeStyle = 'rgba(120,150,255,.14)'; g.beginPath(); g.moveTo(W / 2 + i * W * 0.018, hz); g.lineTo(W / 2 + i * W * 0.16, H); g.stroke(); }
  for (let i = 0; i < 12; i++) {
    const p = ((i + (now / 2600) % 1) / 12) ** 2.2, y = hz + p * (H - hz);
    g.strokeStyle = `rgba(120,150,255,${0.05 + p * 0.22})`; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke();
  }
  const glow = g.createLinearGradient(0, hz - 60, 0, hz + 40);
  glow.addColorStop(0, 'rgba(87,240,255,0)'); glow.addColorStop(0.6, 'rgba(130,120,255,.22)'); glow.addColorStop(1, 'rgba(87,240,255,0)');
  g.fillStyle = glow; g.fillRect(0, hz - 60, W, 100);
}
function cardPoint(slot) {
  const c = cardEls.get(slot);
  if (!c) return null;
  const r = c.el.getBoundingClientRect();
  return { x: r.left + Math.min(r.width * 0.16, 70), y: r.top + r.height / 2, r };
}
function drawBeams(now) {
  const g = fx; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  if (game.phase !== 'playing') return;
  for (let i = shots.length - 1; i >= 0; i--) {
    const s = shots[i], k = (now - s.at) / (s.to == null ? 380 : 900);
    if (k >= 1) { shots.splice(i, 1); continue; }
    const a = cardPoint(s.from);
    if (!a) continue;
    g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
    if (s.to == null) { g.globalAlpha = 1 - k; g.strokeStyle = s.color; g.lineWidth = 3; g.beginPath(); g.arc(a.x, a.y, 14 + k * 46, 0, 7); g.stroke(); g.restore(); continue; }
    const b = cardPoint(s.to);
    if (b) {
      const mx = (a.x + b.x) / 2, my = Math.min(a.y, b.y) - 70 - Math.abs(a.x - b.x) * 0.08;
      const at = (u) => ({ x: (1 - u) ** 2 * a.x + 2 * (1 - u) * u * mx + u * u * b.x, y: (1 - u) ** 2 * a.y + 2 * (1 - u) * u * my + u * u * b.y });
      const head = Math.min(1, k * 4), tail = Math.max(0, k * 2.4 - 0.5);
      for (const [width, color, alpha] of [[s.w === 2 ? 18 : 11, s.color, 0.35], [s.w === 2 ? 6 : 3.5, '#ffffff', 0.95]]) {
        if (tail >= head) break;
        g.strokeStyle = color; g.lineWidth = width; g.globalAlpha = alpha * (1 - k); g.beginPath();
        for (let j = 0; j <= 20; j++) { const q = at(tail + (head - tail) * j / 20); if (j) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y); }
        g.stroke();
      }
      if (head >= 1) {
        g.globalAlpha = 1 - k; g.strokeStyle = s.color; g.lineWidth = 4; g.beginPath(); g.arc(b.x, b.y, 12 + k * (s.tag ? 130 : 60), 0, 7); g.stroke();
        g.globalCompositeOperation = 'source-over'; g.font = `900 ${s.tag ? 44 : 30}px Anton, "Pretendard Variable", sans-serif`; g.textAlign = 'center'; g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,.8)';
        const text = s.tag ? t('태그!') : `-${s.dmg}`;
        g.strokeText(text, b.x + 30, b.y - 24 - k * 40); g.fillStyle = s.tag ? '#ffe066' : '#fff'; g.fillText(text, b.x + 30, b.y - 24 - k * 40);
      }
    }
    g.restore();
  }
}

function banner(big, small) { $('bannerT').textContent = big; $('bannerS').textContent = small || ''; $('banner').classList.remove('hidden'); }
let toastT = null;
function toast(text, ms = 3200) { const m = $('msg'); m.textContent = text; m.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => m.classList.remove('on'), ms); }

// ---------- 루프 ----------
function botTick(dt) {
  const m = game.match;
  for (const e of roster.values()) {
    if (!e.bot) continue;
    const p = m.players.get(e.slot);
    if (!p || L.isDown(p, simNow)) continue;
    e.wait -= dt;
    if (e.wait > 0) continue;
    e.wait = 0.5 + Math.random() * 1.6;
    if (Math.random() < 0.12) e.w = Math.floor(Math.random() * 3);
    if (p.ammo[e.w] <= 0) { L.reload(m, e.slot, e.w, simNow); continue; }
    const foes = [...roster.values()].filter((q) => q !== e && q.connected && (m.mode !== 'team' || q.team !== e.team));
    const q = foes[Math.floor(Math.random() * foes.length)];
    if (!q) continue;
    onFire(e.slot, { w: e.w, z: Math.random() < 0.72 ? (Math.random() < 0.75 ? 'torso' : 'limb') : null, s: 0.25 + Math.random() * 0.4, d: q.d });
  }
}
let last = performance.now(), hudAt = 0, stateAt = 0, lastCount = 0;
function tickGame(now) {
  const m = game.match;
  if (game.phase !== 'playing' || !m) return;
  if (game.sub === 'intro') {
    const left = Math.ceil((m.start - simNow) / FAST / 1000);
    if (simNow >= m.start) { game.sub = 'round'; banner(t('시작!'), ''); setTimeout(() => $('banner').classList.add('hidden'), 700); play('ui/countdown-tick', { rate: 1.6 }); pushState(); sendRoster(); }
    else if (left !== lastCount) { lastCount = left; banner(String(Math.min(3, left)), t('주변을 보고 천천히 움직여요')); play('ui/countdown-tick'); }
  } else {
    for (const ev of L.tick(m, simNow)) { fb(ev.slot, { k: 'st' }); if (ev.k === 'respawn') sendRoster(); dirty = true; }
    // 보호가 끝난 것도 폰에 알려 줘야 조준 표시가 맞습니다
    for (const p of m.players.values()) { const s = simNow < p.safeUntil; if (s !== p.shownSafe) { p.shownSafe = s; sendRoster(); } }
    if (BOTS) botTick((now - last) / 1000 * FAST);
    if (simNow >= m.end) { showResults(); return; }
  }
  if (now - hudAt > 120 || dirty) { hudAt = now; dirty = false; renderHud(); }
  if (now - stateAt > 1000) { stateAt = now; pushState(); }
}
function loop(now) {
  const dt = Math.min(100, now - last);
  simNow += dt * FAST;
  tickGame(now);
  last = now;
  drawArena(now);
  drawBeams(now);
  requestAnimationFrame(loop);
}
// 화면이 가려져도 판은 흘러갑니다
setInterval(() => { if (document.hidden) { const now = performance.now(); simNow += Math.min(1100, now - last) * FAST; tickGame(now); last = now; } }, 1000);

addEventListener('keydown', (e) => { if (e.code === 'Enter' && game.phase !== 'playing') startGame(); });
window.addEventListener('pcg-langchange', () => { cardsKey = ''; renderLobby(); });

await Promise.race([document.fonts.load('400 64px Anton'), new Promise((r) => setTimeout(r, 1500))]).catch(() => {});
if (BOTS) demo = await fetch('/common/ar-person/demo/profiles.json').then((r) => r.json()).catch(() => []);
syncRoster(); renderLobby(); requestAnimationFrame(loop);
if (params.has('autostart') && BOTS > 0) setTimeout(() => { if (!serverPlayers.length || params.has('force')) startGame(); }, Number(params.get('delay')) || 1500);
window.__lasertag = { game, roster, settings, socket, L, startGame, showResults, backToLobby, onFire, get now() { return simNow; }, set now(v) { simNow = v; } };
