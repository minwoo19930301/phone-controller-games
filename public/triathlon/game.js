// 철인 3종 큰 화면: 수영(폰 크게 흔들기) → 말 타기(두 손잡이를 잡고 고삐질) → 달리기(두 발 버튼)를 한 코스로.
// 폰 → 화면: stroke {a,g} · rein {k:'pump'|'grip'|'jump', a,g,l,r,ago} · tap {f} · status(volatile {l,r}) · calibrate · start_game.
// 화면 → 폰: game_state · fb(그 폰의 순위·힘·체력·울타리) · cue · result. 판정은 전부 sim.mjs 에서 합니다.
// 시험 주소: ?bots=N&autostart  &fast=4  &low   window.__triathlon.jump('horse') 로 구간 건너뛰기.
import { createScene } from './scene.js';
import { TRACK_HALF } from './world.js';
import { layoutLabels, layoutDots } from './labels.mjs';
import * as L from './sim.mjs';
import { sfx, audio } from './sfx.js';
import { createSettings, fields } from '/common/settings.js';
import { createTutorialBoard } from '/common/tutorial-board.js';
import { t, mountSwitcher } from '/common/i18n.js';
import './i18n.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const BOTS = clamp(parseInt(params.get('bots'), 10) || 0, 0, L.MAX_PLAYERS);
const AUTOSTART = params.has('autostart');
const FAST = clamp(Number(params.get('fast')) || 1, 1, 12);
const CPU_COLORS = ['#25b8ee', '#ff6845', '#d4ef34', '#ae82ff', '#25caae', '#f698b4', '#ffbf36', '#7399ff', '#56d985', '#f48722'];
const STAGE_KO = { swim: '수영', horse: '말', run: '달리기' };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clock = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
const lapTime = (s) => { if (s == null) return ''; const c = Math.round(s * 100); return `${Math.floor(c / 6000)}:${((c % 6000) / 100).toFixed(2).padStart(5, '0')}`; };

const game = { phase: 'lobby', race: null, demo: null, results: [], photo: null, endAt: 0, stageSeen: new Set() };
const infos = new Map(); // key(slot, CPU 는 음수) -> { slot, name, color, coat, seed, cpu }
let serverPlayers = [], readyNow = new Set(), roomCode = '', hadRoom = false;
const lanes = new Map();

const settings = createSettings({
  game: 'triathlon', keys: true,
  fields: [fields.difficulty({ default: 'normal', hints: { easy: 'CPU가 느려요', normal: 'CPU가 보통이에요', hard: 'CPU가 빨라요' } })],
  onChange: () => { pushState(true); }
});

await Promise.race([Promise.all([document.fonts.load('400 64px Anton'), document.fonts.load('800 32px "Pretendard Variable"')]), new Promise((r) => setTimeout(r, 2000))]).catch(() => {});
mountSwitcher($('langBox'), { reload: true, compact: true });
const view = await createScene($('cv'), { low: params.has('low') });
$('loading').classList.add('hidden');

const socket = io({ transports: ['websocket', 'polling'], tryAllTransports: true });
function send(event, data, slot) { if (socket.connected) socket.emit('d2c', slot != null ? { event, slot, data } : { event, data }); }
settings.attach(socket);
settings.mount($('setBox'));
settings.mount($('setBoxOver'), { compact: true });
const board = createTutorialBoard({ mount: $('tutBox') });
board.attach(socket);
setInterval(() => { if (socket.connected) socket.timeout(2000).emit('ping_rtt', performance.now(), () => {}); }, 4000);

function toast(text) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  $('toasts').appendChild(el);
  while ($('toasts').children.length > 4) $('toasts').firstChild.remove();
  setTimeout(() => el.remove(), 3400);
}
let bannerT = 0;
function banner(big, small = '', ms = 1800) {
  const b = $('banner');
  b.querySelector('b').textContent = big;
  b.querySelector('span').textContent = small;
  b.classList.remove('on'); void b.offsetWidth; b.classList.add('on');
  clearTimeout(bannerT);
  bannerT = setTimeout(() => b.classList.remove('on'), ms);
}

// ---------- 명단 ----------
const humans = () => serverPlayers.filter((p) => p.slot <= L.MAX_PLAYERS);
const online = () => humans().filter((p) => p.connected !== false);
function infoFor(slot, p) {
  return { slot, name: p.name, color: p.color, coat: (slot + 9) % 10, seed: slot, cpu: false };
}
function cpuInfo(i) {
  return { slot: -i, name: `CPU ${i}`, color: CPU_COLORS[(i - 1) % CPU_COLORS.length], coat: (30 - i * 3) % 10, seed: 20 + i, cpu: true };
}
function laneFor(n, i) {
  const first = Math.floor((L.MAX_PLAYERS-n)/2);
  return (first+i+.5)*(2*TRACK_HALF/L.MAX_PLAYERS)-TRACK_HALF;
}
function assignLanes() {
  lanes.clear();
  const keys = [...infos.keys()].sort((a, b) => (a < 0) - (b < 0) || Math.abs(a) - Math.abs(b));
  keys.forEach((k, i) => lanes.set(k, laneFor(keys.length, i)));
}
function lateLane() {
  let best = 0, bd = -1;
  const used = [...lanes.values()];
  for (let i=0; i<L.MAX_PLAYERS; i++) {
    const x = laneFor(L.MAX_PLAYERS,i);
    const d = Math.min(20, ...used.map((u) => Math.abs(u - x))) - Math.abs(x) * 0.02;
    if (d > bd) { bd = d; best = x; }
  }
  return best;
}

// ---------- 대기실 ----------
function buildDemo() {
  infos.clear();
  const list = humans().map((p) => infoFor(p.slot, p));
  for (let i = 1; list.length < L.MIN_RACERS; i++) list.push(cpuInfo(i));
  for (const i of list) infos.set(i.slot, i);
  assignLanes();
  for (const [k, v] of lanes) lanes.set(k, v * 0.85);
  view.sync([...infos.values()], lanes);
  const race = L.createRace({ countdown: 0 });
  [...infos.keys()].forEach((slot, i) => {
    const r = L.addRacer(race, { slot, cpu: true, profile: L.PROFILES.average, seed: i + 3 });
    r.stage = 'horse'; r.stageT = 20; r.s = L.S_SWIM_END + 40 + i * .27; r.v = 6; r.drive = 0.6;
  });
  game.demo = race;
}
function stepDemo(dt) {
  const race = game.demo;
  if (!race) return;
  race.t += dt;
  let i = 0;
  for (const r of race.racers.values()) {
    r.holdL = r.holdR = true;
    r.v = 6.4 + Math.sin(race.t * 0.4 + i * 2) * 0.5;
    r.s += r.v * dt;
    if (race.t - r.lastPump > L.BEAT) { r.lastPump = race.t; r.pumps++; }
    // 대기실 말들도 울타리를 넘습니다
    if (r.jumping >= 0 && (r.jumping += dt) > 0.85) r.jumping = -1;
    const f = L.FENCES.find((x) => x > r.s && x - r.s < r.v * 0.36);
    if (f && r.jumping < 0) r.jumping = 0;
    i++;
  }
  if (Math.min(...[...race.racers.values()].map((r) => r.s)) > L.S_HORSE_END - 60) { for (const r of race.racers.values()) r.s -= 330; view.resetCameras(); }
}
function renderLobby() {
  const ps = humans();
  $('playerCount').textContent = `${ps.length} / ${L.MAX_PLAYERS}`;
  $('slots').innerHTML = ps.map((p) => `<span class="slot${p.connected === false ? ' away' : ''}" style="--c:${p.color}"><i></i><b>${esc(p.name)}</b>${readyNow.has(p.slot) ? '<em>✓</em>' : ''}</span>`).join('')
    || `<span class="slot empty">${esc(t('QR을 찍으면 선수가 돼요'))}</span>`;
}

// ---------- 시작 · 끝 ----------
function startGame() {
  if (game.phase === 'playing') return;
  if (!online().length && !BOTS) { toast(t('폰을 먼저 연결해 주세요.')); return; }
  audio();
  settings.lock(true);
  board.hide(true);
  infos.clear();
  // 끊긴 폰은 빼고 시작합니다. 돌아오면 중간 합류로 들어옵니다
  for (const p of online()) infos.set(p.slot, infoFor(p.slot, p));
  // 시험용 CPU(?bots) 와 최소 4명을 채우는 CPU
  const n = Math.min(L.MAX_PLAYERS - infos.size, Math.max(BOTS, L.MIN_RACERS - infos.size));
  for (let i = 1; i <= n; i++) infos.set(-i, cpuInfo(i));
  assignLanes();
  view.sync([...infos.values()], lanes);
  for (const v of view.views.values()) v.prebuild(); // 출발 뒤에 끊기지 않게 미리 만듭니다
  view.resetCameras();
  const race = L.createRace({ countdown: 3.5 });
  const level = settings.difficulty();
  for (const info of infos.values()) {
    const rng = L.mulberry(info.seed * 991 + (Date.now() & 0xffff));
    const profile = info.cpu ? L.cpuProfile(rng) : L.PROFILES.average;
    if (info.cpu) {
      const k = level === 'easy' ? 0.82 : level === 'hard' ? 1.18 : 1;
      profile.amp = 4 + (profile.amp - 4) * k; profile.rate *= k; profile.pj /= k;
    }
    L.addRacer(race, { slot: info.slot, cpu: info.cpu, profile, seed: info.seed });
  }
  game.race = race;
  game.phase = 'playing';
  game.photo = null;
  game.countShown = 9;
  game.stageSeen = new Set();
  $('lobby').classList.add('hidden');
  $('over').classList.add('hidden');
  document.body.classList.remove('results');
  $('hud').classList.remove('hidden');
  sfx.ambience(true);
  banner(t('수영 · 말 · 달리기'), t('준비'), 1500);
  pushState(true);
}

function showResults() {
  const race = game.race;
  const order = L.standings(race);
  game.phase = 'over';
  $('toasts').textContent = '';
  settings.lock(false);
  board.hide(false);
  const left = (r) => Math.max(0, Math.round(L.COURSE - r.s));
  game.results = order.map((r, i) => ({ rank: i + 1, slot: r.slot, info: infos.get(r.slot), time: r.finish, left: left(r), split: r.split }));
  const row = (x) => `<div class="res${x.rank <= 3 ? ' p' + x.rank : ''}" style="--c:${x.info.color}">
    <span class="rk">${x.rank <= 3 ? `<i class="medal m${x.rank}">${x.rank}</i>` : x.rank}</span><b>${esc(x.info.name)}</b>
    <span class="sp">${['swim', 'horse', 'run'].map((k) => `<em>${esc(t(STAGE_KO[k]))} ${x.split[k] != null ? lapTime(x.split[k]) : '·'}</em>`).join('')}</span>
    <strong>${x.time != null ? lapTime(x.time) : esc(t('{m}m 남음', { m: x.left }))}</strong></div>`;
  $('podium').innerHTML = game.results.slice(0, 3).map(row).join('');
  $('rest').innerHTML = game.results.slice(3).map(row).join('');
  document.querySelector('#over .over-box').classList.toggle('many', game.results.length > 5);
  $('photo').classList.toggle('hidden', !game.photo);
  if (game.photo) $('photoImg').src = game.photo;
  for (const x of game.results) {
    if (x.slot > 0) send('result', { rank: x.rank, of: game.results.length, time: x.time != null ? lapTime(x.time) : null, left: x.left }, x.slot);
  }
  $('over').classList.remove('hidden');
  document.body.classList.add('results');
  $('hud').classList.add('hidden');
  $('tags').innerHTML = '';
  tagEls.clear();
  sfx.ambience(false);
  sfx.result();
  pushState(true);
}
function backToLobby(why) {
  game.phase = 'lobby';
  game.race = null;
  settings.lock(false);
  board.hide(false);
  $('lobby').classList.remove('hidden');
  $('over').classList.add('hidden');
  document.body.classList.remove('results');
  $('hud').classList.add('hidden');
  $('tags').innerHTML = '';
  tagEls.clear();
  buildDemo();
  view.resetCameras();
  renderLobby();
  if (why) toast(why);
  pushState(true);
}

// ---------- 폰 상태 ----------
function pushState(force) {
  const race = game.race;
  send('game_state', {
    phase: game.phase,
    stages: race ? Object.fromEntries([...race.racers.values()].filter((r) => r.slot > 0).map((r) => [r.slot, r.stage])) : {},
    code: roomCode,
    settings: settings.forState()
  });
}
function sendFb() {
  const race = game.race;
  const order = L.standings(race);
  const span = { swim: [0, L.S_SWIM_END], horse: [L.S_SWIM_END, L.S_HORSE_END], run: [L.S_HORSE_END, L.COURSE] };
  order.forEach((r, i) => {
    if (r.slot <= 0 || r.auto) return;
    const [a, b] = span[r.stage] || [0, 1];
    const eta = L.fenceEta(r);
    send('fb', {
      st: r.stage, p: span[r.stage] ? clamp((r.s - a) / (b - a), 0, 1) : 1, rank: i + 1, of: order.length, cd: race.t < 0 ? Math.ceil(-race.t) : 0,
      v: +r.v.toFixed(1), pow: +r.power.toFixed(2), glide: +r.glide.toFixed(1), stam: +(r.stage === 'run' ? r.breath : r.stam).toFixed(2),
      drive: +r.drive.toFixed(2), q: +r.beatQ.toFixed(2), fence: eta != null && eta < 2.6 ? +eta.toFixed(2) : null
    }, r.slot);
  });
}

// ---------- 소켓 ----------
socket.on('connect', () => {
  let saved = null;
  try { saved = sessionStorage.getItem('pcg-triathlon-room'); } catch (e) {}
  socket.emit('join', { role: 'display', game: 'triathlon', room: saved });
});
socket.on('room', async (r) => {
  try { sessionStorage.setItem('pcg-triathlon-room', r.code); } catch (e) {}
  serverPlayers = r.players || [];
  roomCode = r.code;
  if (r.fresh && hadRoom && game.phase !== 'lobby') backToLobby(t('서버가 다시 시작돼서 대기실로 돌아왔어요'));
  hadRoom = true;
  $('code').textContent = r.code;
  $('codeMini').textContent = r.code;
  $('codeOver').textContent = r.code;
  if (game.phase === 'lobby') buildDemo();
  renderLobby();
  pushState(true);
  try {
    const res = await fetch(`/api/qr?room=${r.code}`).then((x) => x.json());
    $('qr').src = res.qr; $('qrMini').src = res.qr; $('qrOver').src = res.qr;
    $('url').textContent = res.url.replace(/^https?:\/\//, '');
    $('warn').classList.toggle('hidden', Boolean(res.secure));
  } catch (e) {}
});
socket.on('players', (p) => {
  const before = new Map(serverPlayers.map((x) => [x.slot, x]));
  serverPlayers = (p && p.players) || [];
  const joined = serverPlayers.filter((x) => !before.has(x.slot));
  if (joined.length) sfx.join();
  // 이름이 늦게 오므로 반영
  for (const x of serverPlayers) { const i = infos.get(x.slot); if (i) i.name = x.name; const v = view.views.get(x.slot); if (v) v.info.name = x.name; }
  if (game.phase === 'playing') {
    const race = game.race;
    let added = false;
    for (const x of humans()) {
      const r = race.racers.get(x.slot);
      if (!r) {
        if (x.connected === false) continue;
        infos.set(x.slot, infoFor(x.slot, x));
        lanes.set(x.slot, lateLane());
        L.addRacer(race, { slot: x.slot, profile: L.PROFILES.average });
        added = true;
        setTimeout(() => toast(t('{name} 합류', { name: (infos.get(x.slot) || x).name })), 600);
      } else r.auto = x.connected === false;
    }
    // 나간 사람은 CPU 가 이어서 달립니다
    for (const r of race.racers.values()) if (!r.cpu && !humans().some((x) => x.slot === r.slot)) r.auto = true;
    if (added) view.sync([...infos.values()], lanes);
  } else if (game.phase === 'lobby') {
    if (joined.length || before.size !== serverPlayers.length) buildDemo();
  }
  renderLobby();
  pushState(true);
});
socket.on('ready_state', (st) => { readyNow = new Set(st && Array.isArray(st.ready) ? st.ready : []); renderLobby(); });
socket.on('start_game', () => startGame());
socket.on('display_replaced', () => $('replaced').classList.remove('hidden'));
const racer = (d) => (game.phase === 'playing' && d ? game.race.racers.get(d.slot) : null);
socket.on('stroke', (d) => {
  const r = racer(d);
  if (!r) return;
  r.auto = false;
  const p = L.stroke(game.race, r, Number(d.a), Number(d.g) / 1000);
  if (p > 0.55) sfx.splash(false);
});
socket.on('rein', (d) => {
  const r = racer(d);
  if (!r) return;
  r.auto = false;
  if (d.k === 'grip') L.grip(r, d.l, d.r);
  else if (d.k === 'pump') { L.grip(r, d.l !== 0, d.r !== 0); const q = L.pump(game.race, r, Number(d.a), Number(d.g) / 1000); if (q === 'frantic' && Math.random() < 0.15) sfx.snort(); }
  else if (d.k === 'jump') L.lift(game.race, r, (Number(d.ago) || 0) / 1000 + 0.08);
});
socket.on('tap', (d) => { const r = racer(d); if (r) { r.auto = false; L.tap(game.race, r, Number(d.f) ? 1 : 0); } });
socket.on('status', (d) => { const r = racer(d); if (r && r.stage === 'horse') L.grip(r, d.l, d.r); });

// ---------- 경기 진행 ----------
const nameOf = (slot) => (infos.get(slot) || {}).name || '';
function onEvent(e) {
  const race = game.race;
  const name = nameOf(e.slot);
  const human = e.slot > 0;
  const few = race.racers.size <= 5; // 여럿이면 알림이 화면을 덮어서 순위판에 맡깁니다
  if (e.type === 'stage') {
    if (e.stage === 't1') { sfx.splash(true); if (human && few) toast(t('{name} 물에서 나왔어요', { name })); if (human) send('cue', { text: '말에 올라타요! 폰을 가로로 쥐어요', kind: 'good' }, e.slot); }
    if (e.stage === 't2') { sfx.stage(); if (human && few) toast(t('{name} 말에서 내려 달려요', { name })); if (human) send('cue', { text: '이제 뛰어요! 두 발을 번갈아 눌러요', kind: 'good', st: 't2' }, e.slot); }
    if (!game.stageSeen.has(e.stage) && e.stage === 'horse') { game.stageSeen.add(e.stage); banner(t('말 타기'), t('박자에 맞춰 고삐를 흔들어요')); sfx.snort(); }
    if (!game.stageSeen.has(e.stage) && e.stage === 'run') { game.stageSeen.add(e.stage); banner(t('달리기'), t('왼발 오른발 번갈아')); }
    pushState(true);
  } else if (e.type === 'jump') { sfx.jump(); setTimeout(() => sfx.land(), 750); if (human) send('cue', { text: '멋지게 넘었어요', kind: 'good' }, e.slot); }
  else if (e.type === 'trip') { sfx.trip(); if (human) send('cue', { text: '울타리에 걸렸어요', kind: 'bad' }, e.slot); }
  else if (e.type === 'finish') {
    sfx.finish(e.rank === 1);
    view.fx.confetti({ x: L.COURSE + 1, y: 4.5, z: lanes.get(e.slot) || 0 });
    if (e.rank === 1) { banner(t('{name} 1등!', { name }), '', 2600); game.shootAt = 0.02; game.shootLane = lanes.get(e.slot) || 0; }
    else toast(t('{name} {rank}등', { name, rank: e.rank }));
    if (human) send('cue', { text: '결승선을 지났어요!', kind: 'good' }, e.slot);
    pushState(true);
  } else if (e.type === 'over') game.endAt = performance.now() + 3200 / FAST;
}

// ---------- 화면 글자 ----------
const tagEls = new Map();
function drawTags(shots) {
  const seen = new Set();
  const race = game.race;
  const blockers = [$('ranks'),$('hud').querySelector('.join'),$('hud').querySelector('.top')].map(el => el.getBoundingClientRect());
  for (const shot of shots) {
    const tags = [];
    for (const v of shot.list) {
      const key = v.info.slot;
      if (seen.has(key)) continue;
      const p = view.project(shot, v.head);
      if (!p) continue;
      // 작은 화면에 가려진 선수의 이름은 띄우지 않습니다
      if (shot.main && shots.some((s) => !s.main && p.x > s.rect.x - 50 && p.y > s.rect.y - 6 && p.y < s.rect.y + s.rect.h + 30)) continue;
      seen.add(key);
      let el = tagEls.get(key);
      if (!el) { el = document.createElement('div'); el.className = 'tag'; el.innerHTML = '<b></b><em></em>'; $('tags').appendChild(el); tagEls.set(key, el); }
      el.style.setProperty('--c', v.info.color);
      el.classList.toggle('cpu', v.info.cpu);
      el.classList.toggle('small', !shot.main);
      const name = el.querySelector('b'), hint = el.querySelector('em');
      // 작은 화면에 여러 무리를 함께 보여 줄 때는 하단 지도와 같은 배번을 씁니다.
      const label = !shot.main && shot.list.length>3 ? (v.info.cpu ? 'C'+Math.abs(key) : String(key)) : v.info.name;
      if (name.textContent !== label) name.textContent = label;
      el.classList.toggle('dense',shot.list.length > 6);
      const r = race.racers.get(key);
      let note = '';
      const eta = r && L.fenceEta(r);
      if (r && r.stage === 'horse' && eta != null && eta < 1.1 && r.jumping < 0) note = t('점프!');
      else if (r && r.stage === 'horse' && !(r.holdL && r.holdR)) note = t('두 손 잡기');
      if (hint.textContent !== note) hint.textContent = note;
      el.style.display = '';
      tags.push({ el, x:p.x, y:p.y });
    }
    for (const tag of tags) {
      tag.w = tag.el.offsetWidth;
      tag.h = tag.el.offsetHeight;
    }
    const {x,y} = shot.rect;
    layoutLabels(tags, shot.rect, shot.main ? blockers : [{left:x,top:y,right:x+87,bottom:y+24}]);
    for (const {el,x,y,cx,bottom} of tags) {
      el.style.transform = `translate(${cx.toFixed(1)}px, ${bottom.toFixed(1)}px) translate(-50%, -100%)`;
      const offset = Math.hypot(x-cx,y-bottom);
      el.style.setProperty('--line',offset>6 ? offset.toFixed(1)+'px' : '0px');
      el.style.setProperty('--angle',offset>6 ? Math.atan2(cx-x,y-bottom).toFixed(3)+'rad' : '0rad');
    }
  }
  for (const [k, el] of tagEls) if (!seen.has(k)) el.style.display = 'none';
  // 작은 화면 테두리
  const insets = shots.filter((s) => !s.main);
  while ($('frames').children.length < insets.length) { const f = document.createElement('div'); f.className = 'frame'; f.innerHTML = '<span></span>'; $('frames').appendChild(f); }
  [...$('frames').children].forEach((f, i) => {
    const s = insets[i];
    f.style.display = s ? '' : 'none';
    if (!s) return;
    Object.assign(f.style, { left: `${s.rect.x}px`, top: `${s.rect.y}px`, width: `${s.rect.w}px`, height: `${s.rect.h}px` });
    const top = L.standings(race).findIndex((r) => s.list.some((v) => v.info.slot === r.slot)) + 1;
    f.querySelector('span').textContent = t('{rank}위 무리', { rank: top });
  });
}
let hudAt = 0;
const mapDots = new Map();
function drawHud(now) {
  const race = game.race;
  $('time').textContent = clock(race.t);
  if (now - hudAt < 160) return;
  hudAt = now;
  const order = L.standings(race);
  const lead = order[0];
  const stageNow = lead.stage === 'swim' || lead.stage === 't1' ? '1 / 3 · 수영' : lead.stage === 'horse' || lead.stage === 't2' ? '2 / 3 · 말 타기' : '3 / 3 · 달리기';
  $('stageName').textContent = t(stageNow);
  $('hud').dataset.stage = lead.stage === 'swim' || lead.stage === 't1' ? 'swim' : lead.stage === 'horse' || lead.stage === 't2' ? 'horse' : 'run';
  const left = race.firstFinish != null ? Math.ceil(L.AFTER_FIRST - (race.t - race.firstFinish)) : null;
  $('limit').textContent = left != null && left > 0 ? t('마감까지 {s}초', { s: left }) : '';
  $('ranks').innerHTML = order.map((r, i) => {
    const info = infos.get(r.slot);
    const behind = lead.s-r.s;
    const gap = r.finish != null ? lapTime(r.finish) : i === 0 ? `${Math.round(L.COURSE - r.s)}m` : `+${behind < 5 ? behind.toFixed(1) : Math.round(behind)}m`;
    const st = r.stage === 'swim' || r.stage === 't1' ? '수영' : r.stage === 'horse' || r.stage === 't2' ? '말' : r.stage === 'run' ? '달리기' : '결승';
    return `<li class="${info.cpu ? 'cpu' : ''}" style="--c:${info.color}"><span>${i + 1}</span><b>${esc(info.name)}</b><em>${esc(t(st))}</em><i>${gap}</i></li>`;
  }).join('');
  const dots = [], width = $('map').clientWidth;
  for (const [i, r] of order.entries()) {
    let d = mapDots.get(r.slot);
    if (!d || !d.isConnected) { d = document.createElement('i'); d.className = 'dot'; $('map').appendChild(d); mapDots.set(r.slot, d); }
    const info = infos.get(r.slot);
    d.style.setProperty('--c', info.color);
    if (info.cpu) d.style.left = `${(r.s / L.COURSE) * 100}%`;
    else dots.push({ el:d, x:r.s/L.COURSE*width });
    d.style.zIndex = String(30 - i);
    d.textContent = info.cpu ? '' : String(r.slot);
    d.classList.toggle('cpu', info.cpu);
  }
  layoutDots(dots,width);
  for (const {el,x,cx} of dots) {
    el.style.left = cx+'px';
    el.style.setProperty('--dx',(x-cx)+'px');
    el.style.setProperty('--length',Math.hypot(x-cx,25)+'px');
    el.style.setProperty('--angle',Math.atan2(cx-x,25)+'rad');
  }
  for (const [k, d] of mapDots) if (!race.racers.has(k)) { d.remove(); mapDots.delete(k); }
}
$('map').querySelector('.sw').style.width = `${(L.S_SWIM_END / L.COURSE) * 100}%`;
$('map').querySelector('.ho').style.width = `${((L.S_HORSE_END - L.S_SWIM_END) / L.COURSE) * 100}%`;

// ---------- 루프 ----------
let last = performance.now(), fbAt = 0, simT = 0, breathAt = 0;
const perf = { frames: 0, ms: 0 };
function tick(now) {
  requestAnimationFrame(tick);
  const real = Math.min(0.1, (now - last) / 1000);
  last = now;
  perf.frames++; perf.ms += real * 1000;
  const dt = Math.min(0.05, real);
  simT += dt;
  if (game.phase === 'lobby') {
    stepDemo(dt);
    view.update(dt, simT, game.demo);
    view.render(dt, simT, { demo: true });
    return;
  }
  const race = game.race;
  if (game.phase === 'playing') {
    let todo = real * FAST;
    while (todo > 1e-4 && !race.over) {
      const h = Math.min(1 / 30, todo);
      todo -= h;
      for (const e of L.step(race, h)) onEvent(e);
    }
    if (race.t < 0) {
      const n = Math.ceil(-race.t);
      if (n < game.countShown && n <= 3) { game.countShown = n; banner(String(n), '', 800); sfx.tick(); }
    } else if (game.countShown > 0) { game.countShown = 0; banner(t('출발!'), t('폰을 크게 저어요'), 1400); sfx.go(); }
    if (now - fbAt > 180) { fbAt = now; sendFb(); }
    if (race.t > 0 && now - breathAt > 1100) { breathAt = now; if ([...race.racers.values()].some((r) => r.slot > 0 && r.stage === 'run' && r.breath < 0.35)) sfx.breath(0.14); }
  }
  view.update(dt * (game.phase === 'playing' ? Math.min(FAST, 2) : 1), simT, race);
  const who = new Set([...race.racers.values()].filter((r) => r.slot > 0 && !r.auto).map((r) => r.slot));
  // 1등이 결승선에 닿는 순간은 반드시 큰 화면으로 보여 줍니다
  let focusSlot = null;
  if (race.firstFinish == null || race.t - race.firstFinish < 2.6) {
    const lead = L.standings(race)[0];
    if (lead.stage === 'done' || (lead.stage === 'run' && lead.s > L.COURSE - 26)) focusSlot = lead.slot;
  }
  const shots = view.render(dt, simT, { humans: who, focusSlot });
  if (game.phase === 'playing') {
    drawTags(shots);
    drawHud(now);
    if (game.shootAt != null) { game.shootAt -= dt; if (game.shootAt <= 0) { game.shootAt = null; game.photo = view.photo(game.shootLane); } }
    if (race.over && game.endAt && now >= game.endAt) { game.endAt = 0; showResults(); }
  }
}

addEventListener('keydown', (e) => { if (e.code === 'Enter' && game.phase !== 'playing') startGame(); });
addEventListener('pointerdown', () => { audio(); $('soundChip').classList.add('hidden'); });
if (!params.has('autostart')) $('soundChip').classList.remove('hidden');

buildDemo();
renderLobby();
requestAnimationFrame(tick);
for (const v of view.views.values()) v.prebuild();
if (AUTOSTART && BOTS > 0) setTimeout(() => { if (!serverPlayers.length) startGame(); }, 1500);
for (const v of view.views.values()) v.horse && (v.onHoof = (sp) => sfx.hoof(sp));
const hookHoof = () => { for (const v of view.views.values()) v.onHoof = (sp) => sfx.hoof(sp); };
setInterval(hookHoof, 1000);

window.__triathlon = {
  game, infos, view, settings, startGame, backToLobby, showResults, socket, perf, L,
  get players() { return serverPlayers; },
  // 시험용: 모두를 그 구간 앞으로
  jump(stage, spread = 3) {
    const race = game.race;
    if (!race) return;
    if (race.t < 0) race.t = 0;
    const at = { swim: 30, t1: L.S_SWIM_END, horse: L.S_SWIM_END + 60, t2: L.S_HORSE_END, run: L.S_HORSE_END + 40, finish: L.COURSE - 14 }[stage];
    [...race.racers.values()].forEach((r, i) => {
      r.s = at - i * spread; r.stage = stage === 'finish' ? 'run' : stage; r.stageT = stage === 'horse' || stage === 'run' ? 10 : 0; r.stageStart = race.t;
      if (stage === 't1' || stage === 't2') r.s = at;
      r.fence = L.FENCES.filter((f) => f < r.s + 3).length; r.v = stage === 'run' || stage === 'finish' ? 5 : stage === 'horse' ? 7 : 1.5;
      r.drive = 0.7; r.holdL = r.holdR = true;
    });
    view.resetCameras();
  }
};
