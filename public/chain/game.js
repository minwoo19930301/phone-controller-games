// 산 넘어 산 큰 화면: 앞사람들이 한 동작을 차례대로 따라 하고 새 동작을 하나 보탭니다.
// 폰 → 화면: motion(한 박의 판정과 궤적) · trace(volatile, 그리는 중인 점) · pick(고를 동작) · calibrate · start_game.
// 화면 → 폰: turn(preview|ready|pick|beat) · fb(그 폰의 판정·점수) · game_state · cue · result.
// 동작 판정은 폰이 하고(recognize.mjs), 진행 규칙은 여기서 합니다(logic.mjs). 서버는 중계만 합니다.
// 시험 주소: ?bots=N&autostart &fast=4 &difficulty=easy &mode=team. window.__chain 으로 상태를 볼 수 있습니다.
import { createSettings, fields, DIFF_LABEL } from '/common/settings.js';
import { createTutorialBoard } from '/common/tutorial-board.js';
import { t as tr, mountSwitcher } from '/common/i18n.js';
import './i18n.js';
import { sfx, music, audio } from './sfx.js';
import { createScene } from './scene.js';
import * as L from './logic.mjs';
import { MOVES, NAMES, COLORS, SHAPES, strokes, iconSvg } from './shapes.mjs';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const BOTS = clamp(parseInt(params.get('bots'), 10) || 0, 0, L.MAX_PLAYERS);
const AUTOSTART = params.has('autostart');
const FAST = clamp(Number(params.get('fast')) || 1, 1, 12);

// ---------- 조정 값 ----------
const INTRO_MS = 3200;
const GRACE_MS = 900; // 박이 끝난 뒤 앞에 선 폰의 판정을 기다리는 시간
const SETTLE_MS = 450; // 앞에 선 사람 판정이 다 와도 따라 한 사람 것을 이만큼 더 기다립니다
const MATCH_CAP_MS = 9 * 60 * 1000; // 방 시간 제한 안에 끝나게
const BOT_OK = { easy: 0.95, normal: 0.9, hard: 0.84 };
const BOT_NAMES = ['봇하나', '봇둘', '봇셋', '봇넷', 'Alex', 'Mina', 'Jun', 'Sora', 'Kai', 'Yuri', 'Leo', 'Nari', 'Ben', 'Hana', 'Noah', 'Doyun', 'Ella', 'Sam', 'Rin', 'Tae'];
const SLOT_COLORS = ['#ff5a5f', '#3ab4ff', '#ffc93c', '#5ee07a', '#c77dff', '#ff8fd1', '#3ee6d6', '#ff9b3d', '#b6f03c', '#f4f6fa', '#88a5ff', '#ff965f', '#78edbd', '#ff77a1'];
const slotColor = (s) => SLOT_COLORS[s - 1] || `hsl(${Math.round((s * 137.508) % 360)} 100% 65%)`;
const TEAM = [{ name: 'A팀', color: '#ff7a6b' }, { name: 'B팀', color: '#5fc4ff' }];
const MODE_NAME = { survival: '서바이벌', team: '편 대결', together: '다 같이' };

// ---------- 상태 ----------
const game = { phase: 'lobby', sub: null, t: 0, len: 0, clock: 0, step: null, mode: 'survival', diff: 'normal', match: null, results: new Map(), traces: new Map(), last: null, previewed: -1, afterFail: true, over: null };
const roster = new Map(); // slot -> { slot, name, color, bot, connected }
let serverPlayers = [], readyNow = new Set(), hadRoom = false, roomCode = '';
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nameOf = (s) => (roster.get(s) || {}).name || `${s}P`;
const crewName = (leads) => (leads.length <= 2 ? leads.map(nameOf).join(' · ') : tr('{name} 외 {n}명', { name: nameOf(leads[0]), n: leads.length - 1 }));
const pace = () => L.timing(game.match ? [...game.match.players.values()].filter((p) => !p.gone).length : 1);
const moveName = (id) => tr(NAMES[id] || '');

const settings = createSettings({
  game: 'chain', keys: true,
  fields: [
    fields.choice('mode', '놀이 방식', [
      { value: 'survival', label: '서바이벌', hint: '끝까지 남으면 이겨요' },
      { value: 'team', label: '편 대결', hint: '긴 줄을 만들면 이겨요' },
      { value: 'together', label: '다 같이', hint: '한 줄로 기록을 세워요' }
    ], { default: 'survival', hotkey: 'm' }),
    fields.difficulty({ default: 'normal', hints: { easy: '모양이 다 보여요', normal: '미리 잠깐 보여요', hard: '기억으로만 해요' } })
  ],
  onChange: () => { renderLobby(); pushState(); }
});

// ---------- 화면 준비 ----------
await Promise.race([Promise.all([document.fonts.load('400 64px Anton'), document.fonts.load('900 24px "Pretendard Variable"')]), new Promise((r) => setTimeout(r, 2000))]).catch(() => {});
mountSwitcher($('langBox'), { reload: true, compact: true });
const view = createScene($('bg'));
$('moves').innerHTML = MOVES.map((id) => `<figure>${iconSvg(id)}<figcaption>${esc(moveName(id))}</figcaption></figure>`).join('');
function demoPeaks() {
  view.reset();
  const demo = ['heart', 'triangle', 'circle', 'star', 'bolt', 'spiral', 'square'];
  demo.forEach((m, i) => view.addPeak({ motion: m, color: slotColor(i + 1), name: '', bare: true }));
  view.setDay(0.02);
}
demoPeaks();

// ---------- 연결 ----------
const socket = io({ transports: ['websocket', 'polling'], tryAllTransports: true });
function send(event, data, slot) { if (socket.connected) socket.emit('d2c', slot != null ? { event, slot, data } : { event, data }); }
settings.attach(socket);
settings.mount($('setBox'));
settings.mount($('setBoxOver'), { compact: true });
const boards = [createTutorialBoard({ mount: $('tutBox') }), createTutorialBoard({ mount: $('tutBoxOver') })];
for (const b of boards) b.attach(socket);
setInterval(() => { if (socket.connected) socket.timeout(2000).emit('ping_rtt', performance.now(), () => {}); }, 4000);
socket.on('connect', () => {
  let saved = null;
  try { saved = sessionStorage.getItem('pcg-chain-room'); } catch (e) {}
  socket.emit('join', { role: 'display', game: 'chain', room: saved });
});
socket.on('room', async (r) => {
  try { sessionStorage.setItem('pcg-chain-room', r.code); } catch (e) {}
  serverPlayers = r.players || [];
  roomCode = r.code;
  syncRoster();
  if (r.fresh && hadRoom && game.phase !== 'lobby') backToLobby(tr('서버가 다시 시작돼서 대기실로 돌아왔어요'));
  hadRoom = true;
  for (const id of ['code', 'codeMini', 'codeOver']) $(id).textContent = r.code;
  try {
    const res = await fetch(`/api/qr?room=${r.code}`).then((x) => x.json());
    for (const id of ['qr', 'qrMini', 'qrOver']) $(id).src = res.qr;
    $('url').textContent = res.url.replace(/^https?:\/\//, '');
    $('warn').classList.toggle('hidden', Boolean(res.secure));
  } catch (e) {}
  renderLobby();
  pushState();
});
socket.on('players', (p) => {
  const before = new Set(serverPlayers.map((x) => x.slot));
  serverPlayers = (p && p.players) || [];
  const joined = serverPlayers.filter((x) => !before.has(x.slot));
  syncRoster();
  if (joined.length) sfx.join();
  if (game.phase === 'playing') setTimeout(() => { for (const x of joined) toast(tr('{name} 합류', { name: nameOf(x.slot) })); }, 700); // 이름이 바로 뒤따라옵니다
  renderLobby();
  renderRoster();
  pushState();
});
socket.on('display_replaced', () => $('replaced').classList.remove('hidden'));
socket.on('ready_state', (st) => { readyNow = new Set(st && Array.isArray(st.ready) ? st.ready : []); renderLobby(); });
socket.on('start_game', () => startGame());
socket.on('motion', (d) => onMotion(d));
socket.on('trace', (d) => {
  if (!d || game.sub !== 'beat' || d.seq !== game.step.seq || !game.step.leads.includes(d.slot)) return;
  const x = Number(d.x), y = Number(d.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  let t = game.traces.get(d.slot);
  if (!t) game.traces.set(d.slot, (t = []));
  if (t.length < 90) t.push([clamp(x, -400, 400), clamp(y, -400, 400)]);
});
socket.on('pick', (d) => {
  if (!d || !game.step || game.step.kind !== 'add' || !game.step.leads.includes(d.slot)) return;
  for (const el of $('offers').children) el.classList.toggle('pick', el.dataset.id === d.id);
});

// ---------- 참가자 ----------
function syncRoster() {
  const humans = new Map(serverPlayers.map((p) => [p.slot, p]));
  for (const [s, e] of roster) {
    if (e.bot) { if (humans.has(s)) roster.delete(s); continue; }
    const p = humans.get(s);
    if (!p) { if (game.phase === 'playing') e.connected = false; else roster.delete(s); }
  }
  for (const [s, p] of humans) {
    const e = roster.get(s);
    const name = p.custom ? p.name : `${s}P`;
    if (!e || e.bot) roster.set(s, { slot: s, name, color: slotColor(s), bot: false, connected: p.connected !== false });
    else { e.name = name; e.connected = p.connected !== false; }
  }
  const humansN = [...roster.values()].filter((e) => !e.bot).length;
  let need = Math.min(BOTS, L.MAX_PLAYERS - humansN) - [...roster.values()].filter((e) => e.bot).length;
  for (let s = L.MAX_PLAYERS; s >= 1 && need > 0; s--) {
    if (roster.has(s)) continue;
    roster.set(s, { slot: s, name: BOT_NAMES[s - 1], color: slotColor(s), bot: true, connected: true });
    need--;
  }
  while (need < 0) { const b = [...roster.values()].filter((e) => e.bot).pop(); if (!b) break; roster.delete(b.slot); need++; }
  const m = game.match;
  if (m && game.phase === 'playing') {
    for (const e of roster.values()) if (e.bot || e.connected) L.addPlayer(m, e.slot);
    for (const s of m.players.keys()) { const e = roster.get(s); if (!e || (!e.bot && !e.connected)) L.removePlayer(m, s); }
  }
}
const present = () => [...roster.values()].filter((e) => e.bot || e.connected).sort((a, b) => a.slot - b.slot);

function renderLobby() {
  const list = [...roster.values()].sort((a, b) => a.slot - b.slot);
  $('playerCount').textContent = `${list.length} / ${L.MAX_PLAYERS}`;
  $('slots').classList.toggle('many', list.length > 10);
  $('slots').innerHTML = list.map((e) => `<span class="slot${e.connected ? '' : ' away'}" style="--c:${e.color}"><b>${esc(e.name)}</b>${e.bot ? '<em>BOT</em>' : readyNow.has(e.slot) ? '<em>✓</em>' : ''}</span>`).join('')
    || `<span class="slot empty">${esc(tr('QR을 찍으면 바로 들어와요'))}</span>`;
}

// ---------- 진행 ----------
function startGame() {
  if (game.phase === 'playing') return;
  audio();
  const who = present();
  if (!who.length) { toast(tr('폰을 먼저 연결해 주세요. QR을 찍고 들어오면 자리가 생겨요.')); return; }
  settings.lock(true);
  for (const b of boards) b.hide(true);
  game.mode = settings.get('mode');
  game.diff = settings.difficulty();
  game.match = L.createMatch({ mode: game.mode, difficulty: game.diff, slots: who.map((e) => e.slot) });
  Object.assign(game, { phase: 'playing', sub: 'intro', t: 0, len: INTRO_MS, clock: 0, step: null, previewed: -1, afterFail: true, over: null, last: null });
  game.traces.clear();
  view.reset();
  view.setDay(0);
  view.setSecret(game.diff !== 'easy'); // 보통·어려움: 봉우리의 모양이 곧 정답이라 잠깐 뒤 감춥니다
  $('lobby').classList.add('hidden');
  $('over').classList.add('hidden');
  $('hud').classList.remove('hidden');
  $('whoName').textContent = '';
  $('whoSub').textContent = '';
  $('next').textContent = '';
  const crew = L.crewSize(who.length);
  banner(tr(MODE_NAME[game.mode]), crew > 1 && game.mode !== 'survival' ? tr('{n}명이 한 조 · {m}명이 맞혀야 넘어가요', { n: crew, m: L.needOf(crew) })
    : tr(game.mode === 'team' ? '틀리면 편의 하트가 줄어요' : game.mode === 'together' ? '함께 가진 하트가 다 떨어지면 끝' : '틀리면 내 하트가 줄어요'));
  sfx.turn();
  music.soft(L.pulseMs(L.ADD_WINDOW) / 1000 / FAST);
  renderAll();
  pushState();
}

function advance() {
  const m = game.match;
  hideBanner();
  $('verdict').textContent = '';
  $('kj').textContent = '';
  $('next').textContent = '';
  if (!m.over && game.clock > MATCH_CAP_MS) m.over = { why: 'time' };
  if (game.clock > L.SUDDEN_MS && L.suddenDeath(m)) toast(tr('막판! 하트가 하나씩만 남아요'), 4200);
  const step = m.over ? null : L.nextStep(m);
  if (!step) { finish(); return; }
  game.step = step;
  game.results = new Map();
  game.traces.clear();
  game.last = null;
  const chain = m.chains[step.team];
  renderAll();
  // 보통: 줄을 처음부터 시작하기 전에 한 번 훑어 보여 줍니다
  if (game.diff === 'normal' && step.lapStart && chain.length && game.previewed !== step.lap) {
    game.previewed = step.lap;
    game.previewMs = L.previewItem([...m.players.values()].filter((p) => !p.gone).length, chain.length);
    setSub('preview', chain.length * game.previewMs + pace().previewTail);
    game.previewAt = -1;
    send('turn', { k: 'preview', list: chain, ms: game.previewMs, leads: step.leads, names: [crewName(step.leads)] });
    head(step, tr('잘 봐 두세요'));
    return;
  }
  if (step.seq === 1 || game.afterFail || (step.lapStart && pace().readyAtLap)) { ready(); return; }
  if (step.kind === 'add') pick(); else beat();
}
function head(step, sub) {
  $('whoName').textContent = tr('{name} 차례', { name: crewName(step.leads) });
  $('who').style.setProperty('--c', game.mode === 'team' ? TEAM[step.team].color : roster.get(step.leads[0]) ? roster.get(step.leads[0]).color : '#fff');
  $('whoSub').textContent = (game.mode === 'team' ? `${tr(TEAM[step.team].name)} · ` : '') + sub;
}
function setSub(sub, len) { game.sub = sub; game.t = 0; game.len = len; pushState(); }
function ready() {
  const step = game.step;
  const n = [...game.match.players.values()].filter((p) => !p.gone).length, win = L.beatMs(game.match, step);
  game.pulses = L.readyPulses(n);
  setSub('ready', L.readyMs(n, win));
  music.soft(L.pulseMs(win) / 1000 / FAST);
  game.afterFail = false;
  $('next').textContent = '';
  game.ticks = 0;
  head(step, step.kind === 'add' && !step.len ? tr('첫 동작을 만들어요') : tr('준비하세요'));
  send('turn', { k: 'ready', leads: step.leads, names: [crewName(step.leads)], index: step.index, len: step.len, kind: step.kind });
  sfx.turn();
}
function pick() {
  const step = game.step;
  setSub('pick', pace().pick);
  music.soft(L.pulseMs(L.ADD_WINDOW) / 1000 / FAST);
  $('next').textContent = '';
  head(step, tr('새 동작을 하나 보태요'));
  $('offers').innerHTML = step.offers.map((id) => `<figure data-id="${id}">${iconSvg(id)}<figcaption>${esc(moveName(id))}</figcaption></figure>`).join('');
  $('offers').classList.remove('hidden');
  $('ringbox').style.visibility = 'hidden';
  send('turn', { k: 'pick', leads: step.leads, names: [crewName(step.leads)], offers: step.offers });
}
// 이번 박 뒤에 앞에 설 사람(바뀔 때만)
function upNext() {
  const m = game.match, step = game.step;
  if (present().length < 2 || (step.kind === 'repeat' && m.left > 1)) return [];
  const list = L.peekCrew(m);
  return list.join() === step.leads.join() ? [] : list;
}
// 모양을 보여 줄지: 쉬움은 늘, 그 밖에는 같은 자리에서 두 번 틀렸을 때만(힌트)
const shown = () => game.step.kind === 'repeat' && (game.diff === 'easy' || game.match.fails >= 2);
function beat() {
  const step = game.step;
  const win = L.beatMs(game.match, step), next = upNext(), need = game.mode === 'survival' ? 1 : L.needOf(step.leads.length);
  $('offers').classList.add('hidden');
  $('ringbox').style.visibility = '';
  game.results = new Map();
  game.traces.clear();
  setSub('beat', win);
  game.pulse = 0;
  head(step, step.kind === 'add' ? tr('새 동작!') : tr('{n}번째 동작', { n: step.index + 1 }) + (shown() ? ` · ${moveName(step.motion)}` : need > 1 ? ` · ${tr(need === step.leads.length ? '{n}명 모두 맞혀야 해요' : '{n}명 중 {m}명이 맞혀야 해요', { n: step.leads.length, m: need })}` : ''));
  send('turn', { k: 'beat', seq: step.seq, win, kind: step.kind, index: step.index, len: step.len, target: step.motion, show: shown(), leads: step.leads, names: [crewName(step.leads)], offers: step.offers, team: step.team, next });
  sfx.beat(L.pulseMs(win) / 1000 / FAST, step.lap);
  kj('쿵');
  // 다음 사람 예고
  $('next').textContent = next.length ? tr('다음: {name}', { name: crewName(next) }) : '';
  for (const li of $('roster').children) li.classList.toggle('nextup', next.includes(Number(li.dataset.s)));
  // 가짜 폰
  game.bots = present().filter((e) => e.bot).map((e) => {
    const lead = step.leads.includes(e.slot);
    const ok = Math.random() < BOT_OK[game.diff];
    const id = step.kind === 'add' ? step.offers[Math.floor(Math.random() * step.offers.length)] : step.motion;
    return { slot: e.slot, lead, ok, id, score: ok ? 68 + Math.round(Math.random() * 30) : 20 + Math.round(Math.random() * 25), path: botPath(ok ? id : MOVES[Math.floor(Math.random() * MOVES.length)]), sent: false };
  });
}
function botPath(id) {
  const line = strokes(id)[id === 'stab' ? 1 : 0];
  const out = [];
  for (let i = 0; i < 32; i++) {
    const u = (i / 31) * (line.length - 1), k = Math.min(line.length - 2, Math.floor(u)), f = u - k;
    out.push([(line[k][0] + (line[k + 1][0] - line[k][0]) * f) * 20 + (Math.random() - 0.5) * 2, (line[k][1] + (line[k + 1][1] - line[k][1]) * f) * 20 + (Math.random() - 0.5) * 2]);
  }
  return out;
}
const cleanPath = (p) => (Array.isArray(p) ? p.slice(0, 40).filter((q) => Array.isArray(q) && Number.isFinite(q[0]) && Number.isFinite(q[1])).map(([x, y]) => [clamp(x, -400, 400), clamp(y, -400, 400)]) : []);
// 늦게 온 따라 하기도 덤 점수를 줍니다(판정이 먼저 끝난 경우)
function lateMirror(d) {
  const p = game.match.players.get(d.slot), step = game.step;
  if (!p || p.gone || !d.ok || step.kind === 'add' || step.leads.includes(d.slot) || game.results.has(d.slot)) return;
  const score = clamp(Math.round(Number(d.score) || 0), 0, 100), bonus = Math.round(score / 5);
  game.results.set(d.slot, { ok: true, score, id: null, path: [] });
  p.score += bonus;
  send('fb', { seq: step.seq, lead: false, ok: true, pass: game.last && game.last.pass, gain: bonus, score: p.score, hearts: heartsOf(p), alive: p.alive }, d.slot);
  const li = $('roster').querySelector(`[data-s="${d.slot}"]`);
  if (li) { li.classList.add('mirror'); li.dataset.bonus = bonus; }
}
function onMotion(d) {
  if (d && game.phase === 'playing' && game.sub === 'show' && game.step && d.seq === game.step.seq) { lateMirror(d); return; }
  if (!d || game.phase !== 'playing' || game.sub !== 'beat' || d.seq !== game.step.seq || !game.match.players.has(d.slot) || game.results.has(d.slot)) return;
  const id = MOVES.includes(d.id) ? d.id : null;
  game.results.set(d.slot, { ok: Boolean(d.ok), score: clamp(Math.round(Number(d.score) || 0), 0, 100), id, saw: MOVES.includes(d.saw) ? d.saw : null, why: String(d.why || ''), path: cleanPath(d.p) });
}

function judgeNow() {
  const m = game.match, step = game.step;
  const out = L.resolve(m, step, game.results);
  if (out.skipped) { game.afterFail = true; advance(); return; }
  const v = $('verdict');
  const leadResults = step.leads.map((s) => ({ s, r: game.results.get(s) }));
  const best = leadResults.filter((x) => x.r && x.r.ok).sort((a, b) => b.r.score - a.r.score)[0];
  game.afterFail = !out.pass;
  const motion = out.added || step.motion;
  // 넘어갔으면 여덟 칸 마디가 끝나는 때에 다음 박을 시작해 박자가 이어지게 합니다
  let title, color, ms = Math.max(pace().ok, L.pulseMs(game.len) * 8 - game.t);
  if (out.pass || out.added) {
    const by = best ? best.s : step.leads[0];
    view.addPeak({ motion, path: best && best.r.path, name: nameOf(by), color: (roster.get(by) || {}).color });
    view.setDay(view.count / 42);
  }
  if (out.added) {
    title = tr('새 동작: {move}', { move: moveName(out.added) });
    color = COLORS[out.added]; ms = pace().added;
    sfx.added(view.count);
  } else if (out.retry) {
    title = tr('한 번 더!'); color = '#ffd86b'; ms = 1100; game.afterFail = false;
    sfx.bad();
  } else if (out.pass) {
    const s = best.r.score;
    title = step.leads.length > 1 ? tr('{m}/{n}명 성공!', { m: out.hits, n: out.leads.length }) : `${tr(s >= 88 ? '완벽해요!' : s >= 74 ? '좋아요!' : '통과!')} ${s}`;
    color = '#9dffb8';
    sfx.good(step.index);
  } else {
    const r = leadResults.map((x) => x.r).find(Boolean);
    title = out.hits ? tr('{m}/{n}명 성공, 아깝다!', { m: out.hits, n: out.leads.length }) : tr(!r || r.why === 'still' ? '안 움직였어요' : r.why === 'small' ? '더 크게 그려요' : '아깝다!');
    color = '#ff8a94'; ms = pace().fail;
    sfx.bad();
    $('whoSub').textContent = tr('정답은 {move}', { move: moveName(step.motion) });
    if (game.mode === 'together' || game.mode === 'team') $('next').textContent = tr('하트가 하나 줄었어요');
    else $('next').textContent = out.out.length ? tr('{name} 탈락', { name: out.out.map(nameOf).join(' · ') }) : tr('하트가 하나 줄었어요');
  }
  v.textContent = title;
  v.style.color = color;
  v.classList.remove('go'); void v.offsetWidth; v.classList.add('go');
  game.last = { out, motion, results: game.results, pass: out.pass || Boolean(out.added) };
  // 폰마다 결과
  for (const e of present()) {
    if (e.bot) continue;
    const p = m.players.get(e.slot);
    if (!p) continue;
    const r = game.results.get(e.slot);
    const lead = step.leads.includes(e.slot);
    const gain = lead ? (out.leads.find((x) => x.slot === e.slot) || {}).gain || 0 : (out.mirrors.find((x) => x.slot === e.slot) || {}).bonus || 0;
    send('fb', { seq: step.seq, lead, ok: Boolean(r && r.ok), pass: out.pass, gain, score: p.score, hearts: heartsOf(p), alive: p.alive, added: out.added || null, retry: out.retry, out: out.out.includes(e.slot) }, e.slot);
  }
  setSub('show', ms);
  renderAll();
  for (const x of out.mirrors) { const li = $('roster').querySelector(`[data-s="${x.slot}"]`); if (li) { li.classList.add('mirror'); li.dataset.bonus = x.bonus; } }
  for (const s of out.lost) { const li = $('roster').querySelector(`[data-s="${s}"]`); if (li) li.classList.add('hurt'); }
  for (const x of out.leads) if (x.ok) { const li = $('roster').querySelector(`[data-s="${x.slot}"]`); if (li) li.classList.add('hit'); }
}

function finish() {
  const m = game.match;
  game.phase = 'over';
  game.sub = null;
  settings.lock(false);
  for (const b of boards) b.hide(false);
  $('hud').classList.add('hidden');
  $('offers').classList.add('hidden');
  hideBanner();
  const rk = L.ranking(m);
  view.setSecret(false);
  view.setTour(true);
  const best = Math.max(...m.best);
  let title, sub = tr('넘은 산 {n}개 · 가장 긴 줄 {m}', { n: view.count, m: best });
  const why = m.over ? m.over.why : 'empty';
  if (why === 'last') title = tr('{name} 우승!', { name: nameOf(m.over.winner) });
  else if (m.mode === 'team') {
    const w = m.over.team !== undefined ? m.over.team : m.best[0] === m.best[1] ? -1 : m.best[0] > m.best[1] ? 0 : 1;
    title = w < 0 ? tr('비겼어요') : tr('{team} 승리!', { team: tr(TEAM[w].name) });
    sub = `${tr(TEAM[0].name)} ${m.best[0]} : ${m.best[1]} ${tr(TEAM[1].name)}`;
  } else if (why === 'time' && m.mode === 'survival' && rk.length > 1) title = tr('{name} 우승!', { name: nameOf(rk[0].slot) });
  else if (why === 'summit') title = tr('정상 정복!');
  else if (m.mode === 'together') {
    let rec = 0;
    try { rec = Number(localStorage.getItem('pcg-chain-record')) || 0; if (best > rec) localStorage.setItem('pcg-chain-record', String(best)); } catch (e) {}
    title = tr(best > rec ? '새 기록 {n}개!' : '이번 기록 {n}개', { n: best });
    if (rec >= best && rec > 0) sub += ` · ${tr('최고 기록 {n}', { n: rec })}`;
  } else title = tr(why === 'time' ? '시간 끝!' : '산에서 내려왔어요');
  $('overTitle').textContent = title;
  $('overSub').textContent = sub;
  const row = (p) => {
    const e = roster.get(p.slot);
    return `<div class="prow${p.rank === 1 ? ' r1' : ''}" style="--c:${e ? e.color : slotColor(p.slot)}"><span class="rk">${p.rank}</span><span class="nm">${esc(nameOf(p.slot))}</span><span class="fd">${m.mode === 'team' ? `${esc(tr(TEAM[p.team].name))} · ` : ''}${esc(tr('{n}동작 성공', { n: p.steps }))}</span><span class="pt">${p.score.toLocaleString()}</span></div>`;
  };
  $('podium').innerHTML = rk.slice(0, 5).map(row).join('');
  $('rest').innerHTML = rk.slice(5).map((p) => `<span style="--c:${slotColor(p.slot)}">${p.rank}. ${esc(nameOf(p.slot))} ${p.score.toLocaleString()}</span>`).join('');
  for (const p of rk) {
    const e = roster.get(p.slot);
    if (e && !e.bot) send('result', { rank: p.rank, of: rk.length, score: p.score, steps: p.steps, best }, p.slot);
  }
  // 끊긴 채 남은 자리는 결과 뒤에 지웁니다
  for (const [s, e] of roster) if (!e.bot && !serverPlayers.some((p) => p.slot === s)) roster.delete(s);
  $('over').classList.remove('hidden');
  sfx.fanfare();
  pushState();
}
function backToLobby(why) {
  Object.assign(game, { phase: 'lobby', sub: null, match: null, step: null });
  settings.lock(false);
  for (const b of boards) b.hide(false);
  $('hud').classList.add('hidden');
  $('offers').classList.add('hidden');
  $('over').classList.add('hidden');
  $('lobby').classList.remove('hidden');
  hideBanner();
  music.stop();
  view.setSecret(false);
  demoPeaks();
  syncRoster();
  renderLobby();
  if (why) toast(why);
  pushState();
}

// ---------- HUD ----------
const HEART = '<svg viewBox="0 0 32 32"><path fill="#ff5470" d="M16 28C8 21 3 16.500 3 11c0-4 3-6.500 6.500-6.500 3 0 5.300 1.500 6.500 4 1.200-2.500 3.500-4 6.500-4C26 4.500 29 7 29 11c0 5.500-5 10-13 17z"/></svg>';
const heartsOf = (p) => (game.mode === 'survival' ? p.hearts : game.mode === 'together' ? game.match.hearts : game.match.teamHearts[p.team]);
function renderRoster() {
  const m = game.match;
  if (!m || game.phase !== 'playing') return;
  const list = [...m.players.values()].filter((p) => !p.gone).sort((a, b) => (game.mode === 'team' ? a.team - b.team : 0) || a.slot - b.slot);
  const ul = $('roster');
  ul.classList.toggle('two', list.length > 10);
  view.setClear(ul.getBoundingClientRect().right);
  const leads = game.step ? game.step.leads : [];
  ul.innerHTML = list.map((p) => {
    const e = roster.get(p.slot);
    const col = game.mode === 'team' ? TEAM[p.team].color : e ? e.color : '#fff';
    const hearts = game.mode === 'survival' ? (p.alive ? (list.length > 10 ? `${p.hearts}${HEART}` : HEART.repeat(p.hearts)) : '×') : '';
    return `<li data-s="${p.slot}" class="${leads.includes(p.slot) ? 'lead' : ''}${p.alive ? '' : ' out'}" style="--c:${col}"><i></i><span>${esc(nameOf(p.slot))}</span><em>${p.score.toLocaleString()}</em>${hearts ? `<u>${hearts}</u>` : ''}</li>`;
  }).join('');
}
function renderStrip() {
  const m = game.match, step = game.step, ol = $('strip');
  if (!m || !step) { ol.innerHTML = ''; return; }
  const chain = m.chains[step.team];
  const judged = game.sub === 'show';
  const at = judged && game.last && game.last.pass ? m.idx[step.team] : step.index;
  const preview = game.sub === 'preview' ? game.previewAt : -1;
  const max = Math.max(6, Math.floor((window.innerWidth * 0.94) / (clamp(window.innerHeight * 0.084, 52, 86) + 6)) - 2);
  const from = clamp((preview >= 0 ? preview : step.index) - Math.floor(max / 2), 0, Math.max(0, chain.length + 1 - max));
  let html = from > 0 ? '<li class="more">…</li>' : '';
  for (let i = from; i < Math.min(chain.length + 1, from + max); i++) {
    if (i === chain.length) { html += `<li class="add${step.kind === 'add' && !judged ? ' now' : ''}">+</li>`; continue; }
    const done = i < step.index || (judged && game.last && game.last.pass && i < at);
    // 쉬움은 전부, 그 밖에는 미리 보기에서만. 마지막에 막 보탠 것은 잠깐 보입니다.
    const open = game.diff === 'easy' || i <= preview || (judged && game.last && i === step.index) || (i === step.index && shown());
    const now = preview >= 0 ? i === preview : i === step.index && !judged;
    html += `<li class="${done ? 'done ' : ''}${now ? 'now ' : ''}${open ? '' : 'q'}"><small>${i + 1}</small>${open ? iconSvg(chain[i]) : '?'}</li>`;
  }
  ol.innerHTML = html;
}
function renderHead() {
  const m = game.match;
  $('hMode').textContent = tr(MODE_NAME[game.mode]);
  $('hDiff').textContent = tr(DIFF_LABEL[game.diff]);
  $('hCount').textContent = view.count;
  $('hHearts').innerHTML = game.mode === 'together' ? `<span>${HEART.repeat(Math.max(0, m.hearts))}</span>`
    : game.mode === 'team' ? [0, 1].map((t) => `<span style="color:${TEAM[t].color}">${esc(tr(TEAM[t].name))} ${m.chains[t].length} ${HEART.repeat(Math.max(0, m.teamHearts[t]))}</span>`).join('') : '';
}
function renderAll() { if (!game.match) return; renderHead(); renderRoster(); renderStrip(); }
function kj(text) { const el = $('kj'); el.textContent = tr(text); el.classList.remove('go'); void el.offsetWidth; el.classList.add('go'); }
let bannerOn = false;
function banner(t, s) { $('bannerT').textContent = t; $('bannerS').textContent = s || ''; $('banner').classList.remove('hidden'); bannerOn = true; }
function hideBanner() { if (bannerOn) { $('banner').classList.add('hidden'); bannerOn = false; } }
function toast(text, ms = 2600) {
  const el = document.createElement('div');
  el.textContent = text;
  $('toasts').appendChild(el);
  while ($('toasts').children.length > 4) $('toasts').firstChild.remove();
  setTimeout(() => el.remove(), ms);
}

// ---------- 가운데 원 ----------
const ring = $('ring'), rg = ring.getContext('2d');
function drawStrokes(lines, cx, cy, s, color, width, dash, upto = 1) {
  rg.save();
  rg.strokeStyle = color; rg.lineWidth = width; rg.lineCap = 'round'; rg.lineJoin = 'round';
  if (dash) rg.setLineDash(dash);
  for (const l of lines) {
    const n = Math.max(1, Math.round((l.length - 1) * upto));
    rg.beginPath();
    for (let i = 0; i <= n; i++) { const [x, y] = l[i]; if (i) rg.lineTo(cx + x * s, cy + y * s); else rg.moveTo(cx + x * s, cy + y * s); }
    rg.stroke();
  }
  rg.restore();
}
function fit(path, cx, cy, R, color, width) {
  if (!path || path.length < 2) return;
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const [x, y] of path) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const s = (R * 1.15) / Math.max(24, x1 - x0, y1 - y0);
  const l = path.map(([x, y]) => [x - (x0 + x1) / 2, y - (y0 + y1) / 2]);
  rg.save();
  rg.shadowColor = color; rg.shadowBlur = width * 2.5;
  drawStrokes([l], cx, cy, s, color, width);
  const [hx, hy] = l[l.length - 1];
  rg.fillStyle = '#fff'; rg.beginPath(); rg.arc(cx + hx * s, cy + hy * s, width * 1.1, 0, 7); rg.fill();
  rg.restore();
}
function drawRing() {
  const step = game.step;
  const px = Math.round(ring.clientWidth * Math.min(2, window.devicePixelRatio || 1));
  if (!px) return;
  if (ring.width !== px) ring.width = ring.height = px;
  const c = px / 2, R = px * 0.44;
  rg.clearRect(0, 0, px, px);
  if (!step) return;
  const fill = rg.createRadialGradient(c, c * 0.8, 0, c, c, R);
  fill.addColorStop(0, 'rgba(38,46,96,.82)'); fill.addColorStop(1, 'rgba(9,12,34,.86)');
  rg.fillStyle = fill; rg.beginPath(); rg.arc(c, c, R, 0, 7); rg.fill();
  rg.lineWidth = px * 0.03; rg.strokeStyle = 'rgba(255,255,255,.16)'; rg.beginPath(); rg.arc(c, c, R, 0, 7); rg.stroke();
  const color = (roster.get(step.leads[0]) || {}).color || '#fff';
  const u = game.sub === 'beat' ? clamp(game.t / game.len, 0, 1) : game.sub === 'show' ? 1 : 0;
  if (game.sub === 'beat') {
    rg.strokeStyle = u > 0.75 ? '#ffd86b' : color; rg.lineCap = 'round'; rg.lineWidth = px * 0.034;
    rg.beginPath(); rg.arc(c, c, R, -Math.PI / 2 + u * Math.PI * 2, Math.PI * 1.5); rg.stroke();
    // 박 점 여섯 개: 쿵 짝 쿵 짝 쿵 짝
    for (let k = 0; k < 6; k++) {
      const a = -Math.PI / 2 + (k * Math.PI) / 3, f = u * 6 - k, on = f >= 0 && f < 1, hit = on ? 1 - f : 0;
      rg.fillStyle = on ? '#ffd86b' : k > u * 6 ? 'rgba(255,255,255,.75)' : 'rgba(255,255,255,.3)';
      rg.beginPath(); rg.arc(c + Math.cos(a) * R, c + Math.sin(a) * R, px * (0.018 + 0.026 * hit + (k % 2 ? 0 : 0.004)), 0, 7); rg.fill();
    }
  }
  rg.textAlign = 'center'; rg.textBaseline = 'middle'; rg.fillStyle = '#fff';
  const big = (text, size, y = c, col = '#fff') => { rg.fillStyle = col; rg.font = `900 ${Math.round(px * size)}px "Pretendard Variable", sans-serif`; rg.fillText(text, c, y); };
  if (game.sub === 'preview') {
    const i = game.previewAt, chain = game.match.chains[step.team];
    if (i >= 0 && i < chain.length) {
      drawStrokes(strokes(chain[i]), c, c - px * 0.03, R * 0.56, COLORS[chain[i]], px * 0.028, null, clamp((game.t % game.previewMs) / (game.previewMs * 0.6), 0, 1));
      big(`${i + 1}. ${moveName(chain[i])}`, 0.07, c + R * 0.74);
    }
  } else if (game.sub === 'ready') {
    const k = Math.min(game.pulses - 1, Math.floor((game.t / game.len) * game.pulses)), left = game.pulses - k, f = (game.t / game.len) * game.pulses - k;
    big(left > 3 ? tr('준비') : String(left), (left > 3 ? 0.17 : 0.36) * (1 + 0.25 * Math.max(0, 1 - f * 4)), c, '#ffd86b');
  } else if (game.sub === 'beat') {
    if (shown()) drawStrokes(strokes(step.motion), c, c, R * 0.6, COLORS[step.motion] + '66', px * 0.045);
    else if (![...game.traces.values()].some((t) => t.length > 3)) {
      big(step.kind === 'add' ? '+' : '?', 0.32, c - px * 0.02, 'rgba(255,255,255,.85)');
      big(step.kind === 'add' ? tr('새 동작') : tr('기억해서!'), 0.06, c + R * 0.62, 'rgba(255,255,255,.7)');
    }
    for (const s of step.leads) fit(game.traces.get(s), c, c, R, (roster.get(s) || {}).color || '#fff', px * 0.018);
  } else if (game.sub === 'show' && game.last) {
    const id = game.last.motion;
    if (id) drawStrokes(strokes(id), c, c - px * 0.04, R * 0.55, COLORS[id] + (game.last.pass ? '59' : 'ee'), px * (game.last.pass ? 0.04 : 0.028));
    for (const s of step.leads) { const r = game.last.results.get(s); if (r) fit(r.path, c, c - px * 0.04, R * 0.93, (roster.get(s) || {}).color || '#fff', px * 0.018); }
  }
}

// ---------- 폰으로 상태 ----------
function pushState() {
  const m = game.match;
  send('game_state', {
    phase: game.phase, sub: game.sub, mode: m ? game.mode : settings.get('mode'), diff: m ? game.diff : settings.difficulty(),
    len: m && game.step ? m.chains[game.step.team].length : 0, peaks: view.count,
    leads: m && game.step && game.phase === 'playing' ? game.step.leads : [],
    players: m && game.phase === 'playing' ? [...m.players.values()].map((p) => [p.slot, p.score, heartsOf(p), p.alive ? 1 : 0, p.team]) : [],
    code: roomCode, settings: settings.forState()
  });
}

// ---------- 고리 ----------
let prevT = performance.now();
function update(dt) {
  if (game.phase !== 'playing') return;
  const ms = dt * 1000 * FAST;
  game.t += ms;
  game.clock += ms;
  if (game.sub === 'intro') { if (game.t >= game.len) advance(); }
  else if (game.sub === 'preview') {
    const i = Math.min(game.match.chains[game.step.team].length - 1, Math.floor(game.t / game.previewMs));
    if (i !== game.previewAt) { game.previewAt = i; sfx.count(i % 5); renderStrip(); }
    if (game.t >= game.len) { game.previewAt = -1; renderStrip(); ready(); }
  } else if (game.sub === 'ready') {
    const n = Math.floor((game.t / game.len) * game.pulses);
    if (n >= game.ticks && n < game.pulses) { game.ticks = n + 1; sfx.count(n); }
    if (game.t >= game.len) { if (game.step.kind === 'add') pick(); else { beat(); renderStrip(); } }
  } else if (game.sub === 'pick') { if (game.t >= game.len) beat(); }
  else if (game.sub === 'beat') {
    const u = game.t / game.len;
    const k = Math.min(5, Math.floor(u * 6));
    if (k > game.pulse) { game.pulse = k; kj(k % 2 ? '짝' : '쿵'); }
    for (const b of game.bots) {
      if (b.lead && u > 0.1 && u < 0.85) {
        const k = Math.floor(((u - 0.1) / 0.75) * b.path.length);
        game.traces.set(b.slot, b.path.slice(0, k + 1));
      }
      if (!b.sent && u >= 0.96) { b.sent = true; onMotion({ slot: b.slot, seq: game.step.seq, ok: b.ok, score: b.score, id: b.ok ? b.id : null, p: b.path }); }
    }
    const need = game.step.leads.filter((s) => { const p = game.match.players.get(s); return p && !p.gone; });
    const leadsIn = u >= 1 && need.every((s) => game.results.has(s));
    // 덤 점수를 놓치지 않게: 모두 왔으면 바로, 아니면 잠깐 더 기다립니다
    const allIn = leadsIn && (game.step.kind === 'add' || present().every((e) => game.results.has(e.slot)));
    if (!need.length || allIn || (leadsIn && game.t >= game.len + SETTLE_MS * FAST) || game.t >= game.len + GRACE_MS * FAST) judgeNow();
  } else if (game.sub === 'show') { if (game.t >= game.len) advance(); }
}
function frame(now) {
  const dt = clamp((now - prevT) / 1000, 0, 0.6); // 화면이 버벅여도 폰의 박과 어긋나지 않게 실제 시간만큼 흘립니다
  prevT = now;
  update(dt);
  view.draw(Math.min(dt, 0.1));
  if (game.phase === 'playing') drawRing();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
// 탭이 가려져 rAF 가 멈춰도 판은 흘러갑니다
setInterval(() => { const now = performance.now(); if (document.hidden && now - prevT > 200) { update(Math.min(0.5, (now - prevT) / 1000)); prevT = now; } }, 250);
window.__chain = { game, roster, start: startGame, settings, view, present };
renderLobby();
if (AUTOSTART) { const tm = setInterval(() => { if (present().length) { clearInterval(tm); startGame(); } }, 600); }
window.addEventListener('keydown', (e) => { if (e.code === 'Enter' && game.phase !== 'playing' && !socket.disconnected && ![...roster.values()].some((r) => !r.bot)) startGame(); });
