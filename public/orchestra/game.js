// 대기실과 결과에서 큰 화면만 곡을 고릅니다. 선곡은 폰의 준비 상태를 바꾸지 않습니다.
// 안 맡은 파트는 큰 화면이 반주하고, 사람이 맡은 파트도 폰 동작을 받아 큰 화면 스피커로 냅니다(폰은 작게).
import { createSettings, fields, PLAYER_COLORS } from '/common/settings.js';
import { SONGS, getSong, bpmAt, songTitle, songComposer } from '/common/music/songs.js';
import { mountSwitcher } from '/common/i18n.js';
import { createSynth, createTransport, playPreview, defaultOrch } from '/common/music/synth.js';
import { createDiscPicker, drawCover } from '/common/disc-picker.js';
import {
  INSTRUMENTS, INST_ORDER, ICONS, buildPart, windowFor, POINTS, gradeOf, GRADE_WORD, PITCH_TOL, dirOk, patternOf, DIFF_LABEL,
  chartStats, isSustain, JUDGE_LABEL, T, MAX_PLAYERS,
} from './parts.js';
import { createScore } from './score.js';
import { createHall } from './hall.js';
import { ensembleMix } from './mix.mjs';
import { loadCast } from '/common/cast.js';
import { createRecorder } from './recorder.js';
import { nextGrid, snapTime, pitchSet, snapPitch } from './assist.mjs';
import { makeSfx, sampleKit, BIG_NAMES, registerChipText, orchVoice } from './sounds.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const BOTS = clamp(parseInt(params.get('bots'), 10) || 0, 0, MAX_PLAYERS);
const AUTOSTART = params.has('autostart');
const BOT_INST = (params.get('botinst') || '').split(',').filter((k) => INSTRUMENTS[k]);
const SKIP_INTRO = params.get('intro') === '0';
const LIMIT_SEC = Number(params.get('seconds')) || 0;
const REC_ON = params.get('rec') !== '0';
// 봇 자리 색(server.js PLAYER_SLOTS 와 같게)
const SLOT_INFO = Object.fromEntries(Object.entries(PLAYER_COLORS).map(([s, color]) => [s, { name: s + 'P', color }]));
const BOT_PREF = ['violin', 'cello', 'flute', 'bass', 'glock', 'drum', 'trumpet', 'piano', 'harp', 'castanets', 'organ', 'horn', 'voice',
  'viola','trombone','timpani','piccolo','clarinet','oboe','marimba','celesta'];
const SECTION_FILL = ['violin','cello','viola','violin','horn','bass','flute','violin','trumpet','trombone','voice','cello'];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** 곡 제목 아래 줄: 한국어는 '작곡가 · 영어 제목', 다른 언어는 그 언어 작곡가 이름만 */
const songSub = (song) => (window.PCG && window.PCG.i18n && window.PCG.i18n.lang() !== 'ko' ? songComposer(song) : `${song.composer} · ${song.en}`);
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

const portraits = loadCast();
await Promise.race([
  Promise.all([document.fonts.load('400 64px Anton'), document.fonts.load('800 64px "Pretendard Variable"')]),
  new Promise((r) => setTimeout(r, 2000)),
]).catch(() => {});

// ═══════════════ 소리 ═══════════════
const synth = createSynth({ acoustic: true, volume: 0.8, reverb: 1 });
let audioOn = false;
// 큰 화면에서 시작을 누르면 오디오를 깨웁니다.
function unlockAudio() { synth.resume().then((s) => { audioOn = s === 'running'; updateSoundChip(); }); }
for (const ev of ['pointerdown', 'pointerup', 'mousedown', 'touchstart', 'click', 'keydown', 'keyup', 'wheel']) window.addEventListener(ev, unlockAudio, { capture: true, passive: true });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { try { synth.allOff(); } catch (e) {} } else if (synth.ctx.state !== 'running') synth.ctx.resume().catch(() => {});
});
// 소리가 아직 막혀 있으면 대기실에 작은 안내 칩을 보여 주고, 열리면 사라집니다.
registerChipText();
function updateSoundChip() {
  const chip = document.getElementById('soundChip');
  if (!chip) return;
  chip.classList.toggle('hidden', synth.ctx.state !== 'suspended' || !game);
}
synth.ctx.addEventListener('statechange', () => { audioOn = synth.ctx.state === 'running'; updateSoundChip(); });
const outLat = () => Math.min(0.2, synth.ctx.outputLatency || synth.ctx.baseLatency || 0.02);
const clickInst = synth.instrument('drums', { gain: 0.8 });
// 실제 녹음(타악기·박수). 대기실에서 미리 받아 두고, 못 받았으면 아래 합성음이 대신 납니다.
const stageSfx = makeSfx(synth.ctx, synth.bus, BIG_NAMES);
Object.defineProperty(window.__orchestraSfx, 'has', { value: (n) => stageSfx.has(n), enumerable: false }); // 시험용: 미리 받았는지

// 박수(관객) — 인사할 때. 짧은 잡음 덩어리를 무작위로 많이 겹칩니다.
function applause(sec = 4, gain = 0.5, cheer = 0) {
  // 녹음이 있으면 관객 박수 녹음(+환호)을 틀고, 없을 때만 합성 박수
  if (stageSfx.play('crowd/applause-long', { gain: gain * 1.5, jitter: 0.02 })) {
    bumpPlayed('crowd/applause-long');
    if (cheer > 0 && stageSfx.play('crowd/cheer-small', { gain: cheer, when: 0.35 })) bumpPlayed('crowd/cheer-small');
    return;
  }
  const ctx = synth.ctx;
  const t0 = ctx.currentTime + 0.05;
  const out = ctx.createGain();
  out.gain.setValueAtTime(0, t0);
  out.gain.linearRampToValueAtTime(gain, t0 + 0.8);
  out.gain.setValueAtTime(gain, t0 + sec - 1.4);
  out.gain.linearRampToValueAtTime(0, t0 + sec);
  out.connect(synth.bus);
  const len = Math.floor(ctx.sampleRate * 0.03);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const n = Math.floor(sec * 70);
  for (let i = 0; i < n; i++) {
    const s = ctx.createBufferSource();
    s.buffer = buf;
    s.playbackRate.value = 0.7 + Math.random() * 0.8;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 900 + Math.random() * 1800;
    f.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.value = 0.25 + Math.random() * 0.5;
    const p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (p) { p.pan.value = Math.random() * 2 - 1; s.connect(f).connect(g).connect(p).connect(out); } else s.connect(f).connect(g).connect(out);
    s.start(t0 + Math.random() * sec);
  }
  setTimeout(() => { try { out.disconnect(); } catch (e) {} }, (sec + 1) * 1000);
}

function bumpPlayed(n) { const st = window.__orchestraSfx; if (st) st.played[n] = (st.played[n] || 0) + 1; }

// ═══════════════ 3D 공연장 ═══════════════
await portraits;
const hall = createHall($('cv'));

// ═══════════════ 연결 ═══════════════
const socket = io({ transports: ['websocket', 'polling'], tryAllTransports: true });
let serverPlayers = [];
let roomCode = null, roomKey = null, hadRoom = false;
const rtts = [];
function displayRtt() { if (!rtts.length) return 40; const s = [...rtts].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; }
setInterval(() => {
  if (!socket.connected) return;
  const t0 = performance.now();
  socket.timeout(2000).emit('ping_rtt', t0, (err) => { if (err) return; rtts.push(performance.now() - t0); if (rtts.length > 7) rtts.shift(); });
}, 1500);
function send(event, data, slot) {
  if (!socket.connected) return;
  socket.emit('d2c', slot != null ? { event, slot, data } : { event, data });
}

// ═══════════════ 설정 ═══════════════
const settings = createSettings({
  game: 'orchestra',
  fields: [fields.difficulty({ perPlayer: true, hints: { easy: '음표 적게 · 넉넉하게', normal: '조금 더 촘촘히', hard: '악보 그대로' } })],
  onChange: () => { if (picker) picker.setDifficulty(settings.get('difficulty')); renderLobby(); renderSelectBar(); pushState(); },
});
settings.attach(socket);
settings.mount($('settingsBox'));
mountSwitcher($('langBox'), { reload: true, compact: true }); // 언어 고르기: 대기실에서만 보임(대기실 화면 안에 있음)

socket.on('connect', () => {
  let saved = null;
  try { saved = sessionStorage.getItem('pcg-orchestra-room'); } catch (e) {}
  socket.emit('join', { role: 'display', game: 'orchestra', room: saved });
});
socket.on('room', async (r) => {
  try { sessionStorage.setItem('pcg-orchestra-room', r.code); } catch (e) {}
  serverPlayers = r.players || [];
  roomCode = r.code;
  roomKey = r.key || null;
  if (r.fresh && hadRoom && game.phase !== 'lobby') backToLobby('서버가 다시 시작돼서 대기실로 돌아왔어요');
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
  syncPlayers();
});
socket.on('players', (p) => {
  serverPlayers = p.players || [];
  syncPlayers();
});
socket.on('ready_state', (st) => { readySt = st; refreshRoster(false); });
let readySt = null;
socket.on('display_replaced', () => $('replaced').classList.remove('hidden'));
socket.on('start_game', () => advance());
socket.on('instrument', (d) => onInstrument(d));
socket.on('play', (d) => onPlay(d));
socket.on('release', (d) => onRelease(d));
socket.on('level', (d) => onLevel(d));
socket.on('beat', (d) => onBeat(d));
socket.on('pose', (d) => onPose(d));

// ═══════════════ 사람들 ═══════════════
// slot → { slot, name, color, connected, bot, inst, act }
const players = new Map();
// 여러 폰이 동시에 들어오거나 악기를 고를 때 무대·명단·상태 전송은 한 프레임에 한 번만.
let rosterFrame = 0, assignSeats = false, rebuildScores = false;
function refreshRoster(seats = true, scores = false) {
  assignSeats ||= seats;
  rebuildScores ||= scores;
  if (rosterFrame) return;
  // 큰 화면 탭이 가려지면 rAF 가 멈추므로, 폰이 상태를 못 받지 않게 타이머를 같이 겁니다.
  let timer = 0;
  const run = () => {
    if (!rosterFrame) return;
    cancelAnimationFrame(rosterFrame);
    clearTimeout(timer);
    rosterFrame = 0;
    if (assignSeats) {
      hall.setPlayers(playerList());
      if (game.phase === 'playing' && game.perf) balanceLive();
    }
    if (rebuildScores && game.phase === 'playing') buildPanels(game.song);
    assignSeats = rebuildScores = false;
    renderLobby(); renderSelectBar(); renderOverReady();
    pushState();
  };
  rosterFrame = requestAnimationFrame(run);
  timer = setTimeout(run, 250);
}
function syncPlayers() {
  const seen = new Set();
  for (const sp of serverPlayers) {
    seen.add(sp.slot);
    const p = players.get(sp.slot) || { slot: sp.slot, inst: null, act: newAct() };
    if (p.bot && game.phase === 'playing') { p.inst = null; p.act = newAct(); }
    Object.assign(p, { name: sp.name, color: sp.color, connected: sp.connected, bot: false });
    players.set(sp.slot, p);
    const P = game.perf && game.perf.players.get(sp.slot);
    if (P && !P.bot) {
      P.name = sp.name;
      const tag = panels.get(sp.slot)?.el.querySelector('.ph > b');
      if (tag) tag.textContent = sp.name;
    }
    if (P && !sp.connected) { silence(P); hall.playerAct(P.slot, 'release', {}); } // 끊긴 폰의 음이 계속 울리지 않게
  }
  // 봇: 빈자리를 채웁니다(사람이 들어오면 비켜 줌)
  let need = BOTS;
  for (let s = 1; s <= MAX_PLAYERS; s++) {
    if (seen.has(s)) continue;
    if (need > 0) {
      need -= 1;
      seen.add(s);
      const p = players.get(s) || { slot: s, act: newAct() };
      const was = p.bot ? p.inst : null;
      Object.assign(p, { name: SLOT_INFO[s].name, color: SLOT_INFO[s].color, connected: true, bot: true });
      p.inst = was || pickBotInst(s);
      players.set(s, p);
    }
  }
  for (const s of [...players.keys()]) if (!seen.has(s)) {
    // 경기 중에 끊긴 사람은 자리를 지킵니다(서버가 자리를 잡아 둠). 완전히 나간 사람만 지웁니다.
    players.delete(s);
  }
  refreshRoster();
}
function pickBotInst(slot) {
  if (BOT_INST.length) return BOT_INST[(slot - 1) % BOT_INST.length];
  const taken = new Set([...players.values()].filter((p) => p.slot !== slot).map((p) => p.inst));
  return BOT_PREF.find((k) => !taken.has(k) && k !== 'conductor') || SECTION_FILL[slot % SECTION_FILL.length];
}
const playerList = () => [...players.values()].sort((a, b) => a.slot - b.slot);
function newAct() { return { level: 0, last: 0, sounding: false }; }
function onInstrument(d) {
  const p = players.get(Number(d.slot));
  if (!p || !Object.hasOwn(INSTRUMENTS, d.inst)) return;
  if (game.phase === 'playing') {
    const current = game.perf && game.perf.players.get(p.slot);
    if (!game.perf || (current && !current.bot && p.inst)) return; // existing player: instrument locked
    p.inst = d.inst;
    p.act = newAct();
    const diff = settings.get('difficulty', p.slot) || 'easy';
    const part = buildPart(game.song, p.inst, diff);
    const joinBeat = Math.max(0, heardBeat() + 0.5);
    const remaining = part.notes.filter((n) => n.b >= joinBeat).length;
    // A performer arriving at the very end cannot be graded 100% for zero
    // notes. Keep their choice for the next song and explain the wait.
    if (game.stage === 'end' || !remaining) {
      p.waitingNext = true;
      hall.setPlayers(playerList());
      pushState();
      return;
    }
    p.waitingNext = false;
    const P = {
      slot:p.slot, inst:p.inst, diff, part, bot:false, color:p.color, name:p.name,
      stats:{ perfect:0, good:0, miss:0, combo:0, maxCombo:0, pts:0 },
      judged:new Uint8Array(part.notes.length), next:0, botNext:0, joinBeat,
      nCount:remaining,
      onsets:[], segs:[], cur:null, pitches:[], voice:null, keys:new Map(), ictus:[]
    };
    if (p.inst !== 'conductor') liveInst(P);
    // 이제 이 파트는 사람이 연주하므로 반주에서 뺍니다(같은 선율이 두 번 들리지 않게).
    if (tr && INSTRUMENTS[p.inst].part) tr.setMute(INSTRUMENTS[p.inst].part, true);
    for (const n of part.notes) if (n.b < joinBeat) P.judged[n.i] = 4;
    game.perf.players.set(p.slot, P);
    if (p.inst === 'conductor' && game.perf.leader == null) game.perf.leader = p.slot;
    refreshRoster(true, true);
    toast(T('{name} 합류', { name: p.name }));
    return;
  }
  const changed = p.inst !== d.inst;
  p.inst = d.inst;
  if (changed) p.act = newAct();
  refreshRoster(changed);
}

// ═══════════════ 진행 ═══════════════
const game = {
  phase: 'lobby', // lobby | playing | over
  stage: null, // intro | count | live | end
  song: null,
  picked: getSong(params.get('song')) || SONGS[0],
  choosing: false,
  perf: null,
  clip: null,
  rec: { on: false, uploading: false },
  results: null,
};
let tr = null; // 박자 스케줄러(연주 중)
let recorder = null;
let localBlobUrl = null;

function setPhase(ph) {
  game.phase = ph;
  game.choosing = false;
  if (picker) picker.setEnabled(false);
  showScreen();
  updateSoundChip();
  hall.setMode(ph === 'playing' ? 'perform' : ph);
  settings.lock(ph === 'playing');
  renderLobby();
  pushState();
}

function showScreen() {
  const screen = game.choosing ? 'select' : game.phase === 'playing' ? 'perform' : game.phase;
  for (const id of ['lobby', 'select', 'perform', 'over']) $(id).classList.toggle('hidden', id !== screen);
  $('join').classList.toggle('hidden', screen === 'lobby');
  document.body.dataset.phase = screen;
  renderKeys();
  renderSongCards();
}

function renderKeys() {
  const phones = playerList().some((p) => !p.bot && p.connected);
  $('keys').innerHTML = !phones && BOTS && game.phase !== 'playing'
    ? '<span><kbd>Enter</kbd> ' + T('연주 시작') + '</span>' : '';
}

/** 서버가 모두의 준비와 큰 화면의 시작 입력을 확인했을 때 한 번만 시작. */
function advance() {
  if (game.phase === 'playing') return;
  if (!players.size) { toast('폰으로 QR을 찍어 들어와요'); return; }
  // 악기를 아직 안 고른 사람은 연주 중에 고르면 바로 합류합니다.
  if (!playerList().some((p) => p.inst)) { toast('아직 악기를 안 고른 사람이 있어요'); return; }
  if (game.choosing && picker) game.picked = picker.song;
  startPerformance(game.picked);
}
function backToLobby(msg) {
  stopPerformance();
  setPhase('lobby');
  if (msg) toast(msg);
}

// ═══════════════ 상태 보내기 ═══════════════
let lastPush = 0;
function pushState() {
  lastPush = performance.now();
  const ps = {};
  for (const p of playerList()) {
    const P = game.perf && game.perf.players.get(p.slot);
    ps[p.slot] = {
      name: p.name, color: p.color, inst: p.inst, bot: p.bot || undefined, connected: p.connected,
      diff: P && game.phase === 'playing' ? P.diff : settings.get('difficulty', p.slot), waitingNext: Boolean(p.waitingNext && game.phase === 'playing'),
      acc: P ? Math.round(accOf(P) * 100) / 100 : undefined, combo: P ? P.stats.combo : undefined,
    };
  }
  const waiting = game.phase !== 'playing';
  const shownSong = waiting ? game.picked : game.song;
  const song = shownSong ? { id: shownSong.id, title: shownSong.title } : null;
  send('game_state', {
    phase: game.phase, waiting, stage: game.stage, players: ps, song,
    clip: game.phase === 'over' && game.clip ? game.clip : null,
    rec: { uploading: game.rec.uploading },
    settings: settings.forState({ lite: game.phase === 'playing' }),
  });
}
setInterval(() => { if (performance.now() - lastPush > 1000) pushState(); }, 500);

function toast(text) {
  const t = $('toast');
  t.textContent = text;
  t.classList.remove('show');
  void t.offsetWidth;
  t.classList.add('show');
}

// ═══════════════ 대기실 ═══════════════
function renderLobby() {
  renderKeys();
  if (game.phase !== 'lobby') return;
  const list = playerList();
  const taken = {};
  for (const p of list) if (p.inst) (taken[p.inst] = taken[p.inst] || []).push(p);
  $('insts').innerHTML = INST_ORDER.map((k) => {
    const I = INSTRUMENTS[k];
    const group = taken[k] || [];
    // 10명까지는 누가 맡았는지 이름으로, 그보다 많으면 인원수로 보여 줍니다.
    const who = !group.length ? '' : list.length <= 10
      ? `<s>${esc(group[0].name)}</s>${group.length > 1 ? `<s>+${group.length - 1}</s>` : ''}`
      : `<s>${group.length}</s>`;
    return `<div class="inst${taken[k] ? ' on' : ''}" style="${taken[k] ? `--pc:${taken[k][0].color}` : ''}"><i>${ICONS[k]}</i><b>${I.label}</b><span>${I.role}</span><em>${who}</em></div>`;
  }).join('');
  const ready = readySt && readySt.ready ? readySt.ready : [];
  // 4명까지는 네 칸, 대규모 합주는 연주자만 표시합니다.
  const shown = Math.min(MAX_PLAYERS, Math.max(4, Math.max(0, ...list.map((p) => p.slot)) + 1));
  const dense = shown > 10;
  $('slots').classList.toggle('dense', dense);
  $('slots').dataset.n = String(shown);
  $('count').textContent = list.length + ' / ' + MAX_PLAYERS;
  $('slots').innerHTML = Array.from({ length: shown }, (_, i) => i + 1).map((s) => {
    const p = players.get(s);
    if (!p && dense) return '';
    if (!p) return `<div class="slot empty"><b>${s}P</b><span>${T('QR로 들어와요')}</span></div>`;
    const I = p.inst ? INSTRUMENTS[p.inst] : null;
    const st = p.bot ? '봇' : !p.connected ? '연결 끊김' : ready.includes(s) ? '준비 ✓' : I ? '준비 전' : '악기 고르는 중';
    return `<div class="slot" style="--pc:${p.color}"><b>${esc(p.name)}</b><i>${I ? ICONS[p.inst] : ''}</i><div><strong>${I ? I.label : '…'}</strong><span class="${ready.includes(s) ? 'ok' : ''}">${st}</span></div><em>${DIFF_LABEL[settings.get('difficulty', s)] || ''}</em></div>`;
  }).join('');
}

// ═══════════════ 큰 화면 전용 선곡 ═══════════════
function renderSongCards() {
  const song = game.picked;
  for (const button of document.querySelectorAll('.song-open')) {
    if (button.dataset.song === song.id) continue;
    button.dataset.song = song.id;
    button.querySelector('img').src = drawCover(song, 128);
    button.querySelector('strong').textContent = songTitle(song);
    button.title = songTitle(song);
  }
}
for (const btn of document.querySelectorAll('.song-open')) btn.addEventListener('click', () => showPicker(true));
$('closePicker').addEventListener('click', () => showPicker(false));

function showPicker(open) {
  if (game.phase === 'playing' || game.choosing === open) return;
  game.choosing = open;
  if (!open && picker) {
    game.picked = picker.song;
    picker.setEnabled(false);
  }
  showScreen();
  if (open) {
    ensurePicker();
    picker.goToId(game.picked.id, { instant: true });
    picker.setEnabled(true);
    picker.el.focus({ preventScroll: true });
    renderSelectBar();
  }
  pushState();
}
let picker = null;
let previewStop = null;
function ensurePicker() {
  if (picker) return picker;
  picker = createDiscPicker($('pickerHost'), {
    songs: SONGS,
    difficulty: settings.get('difficulty'),
    storageKey: 'pcg-orch-picker',
    title: '연주할 곡',
    hint: T('끌어서 넘기기 · 가운데를 누르면 선택'),
    keyboard: false,
    accent: '#e9c47a',
    startId: game.picked.id,
    chartInfo: (s, d) => chartStats(s, d, 'piano'),
    preview: (s) => { previewStop = playPreview(synth, s, { seconds: 12 }); return previewStop; },
    onGesture: () => unlockAudio(),
    onSettle: (song) => {
      if (!game.choosing || game.picked === song) return;
      game.picked = song;
      pushState();
    },
    onSelect: () => showPicker(false),
    onDifficulty: (d) => settings.set('difficulty', d, 'display'),
  });
  return picker;
}
function renderSelectBar() {
  if (!game.choosing) return;
  const ready = readySt && readySt.ready ? readySt.ready : [];
  $('selPlayers').innerHTML = playerList().map((p) => `<div class="sp" style="--pc:${p.color}"><b>${esc(p.name)}</b><i>${ICONS[p.inst] || ''}</i><span>${p.inst ? T(INSTRUMENTS[p.inst].label) + ' · ' : ''}${T(DIFF_LABEL[settings.get('difficulty', p.slot)])}</span>${ready.includes(p.slot) ? '<em>준비 ✓</em>' : ''}</div>`).join('');
}

// ═══════════════ 연주 ═══════════════
const panels = new Map(); // slot → { el, score, pop }
function accOf(P) { const n = P.nCount ?? P.part.notes.length; return n ? P.stats.pts / n : 1; }
function judgedCount(P) { return P.stats.perfect + P.stats.good + P.stats.miss; }

function startPerformance(song) {
  stopPerformance();
  if (previewStop) { try { previewStop(); } catch (e) {} previewStop = null; }
  if (localBlobUrl) { URL.revokeObjectURL(localBlobUrl); localBlobUrl = null; }
  game.clip = null;
  game.recInfo = null;
  game.clipError = false;
  game.song = song;
  synth.setVolume(.8);
  game.results = null;
  // 사람마다 악보
  const parts = new Map();
  const perf = { players: new Map(), startAt: 0, liveAt: 0, rate: 1, dyn: 1, dynWord: 'mf', leader: null, lastIctus: null, ictusAt: 0, ens: 0.85, ensN: 0, endAt: 0, notesAuto: 0, bpm: song.bpm };
  for (const p of playerList()) {
    if (!p.inst) continue;
    p.waitingNext = false;
    const diff = settings.get('difficulty', p.slot);
    const id = p.inst + '/' + diff;
    if (!parts.has(id)) parts.set(id, buildPart(song, p.inst, diff));
    const part = parts.get(id);
    perf.players.set(p.slot, {
      slot: p.slot, inst: p.inst, diff, part, bot: p.bot, color: p.color, name: p.name,
      stats: { perfect: 0, good: 0, miss: 0, combo: 0, maxCombo: 0, pts: 0 },
      judged: new Uint8Array(part.notes.length), next: 0, botNext: 0,
      onsets: [], segs: [], cur: null, pitches: [], voice: null, keys: new Map(), ictus: [],
    });
    if (p.inst === 'conductor' && perf.leader == null && !p.bot) perf.leader = p.slot;
  }
  game.perf = perf;
  // 반주: 사람이 맡은 파트는 소리 없이(이벤트만), 봇이 맡은 파트는 큰 화면에서 소리
  const humanParts = new Set(), botParts = new Set();
  for (const P of perf.players.values()) { const part = INSTRUMENTS[P.inst].part; if (part) (P.bot ? botParts : humanParts).add(part); }
  tr = createTransport(synth);
  const instruments = {};
  for (const part of humanParts) instruments[part] = null;
  // 큰 화면이 반주하는 타악기·캐스터네츠 파트는 녹음으로(못 받은 소리는 합성음). 자리(좌우)는 합성 악기와 같게
  const orch = defaultOrch(song);
  const SEATS = { drums: 0.06, castanets: 0.15 };
  for (const part of ['drums', 'perc']) {
    if (!botParts.has(part)) instruments[part] = null;
    if (humanParts.has(part) || !song.parts[part] || !botParts.has(part)) continue;
    if (part === 'drums' && [...perf.players.values()].some(p => p.bot && p.inst === 'timpani') &&
        ![...perf.players.values()].some(p => p.bot && p.inst === 'drum')) continue;
    const nm = orch[part];
    if (nm !== 'drums' && nm !== 'castanets') continue;
    const k = sampleKit(synth.instrument(nm, { pan: SEATS[nm] }));
    kitInsts.push(k);
    instruments[part] = k;
  }
  const gains = {};
  // 사람이 있으면 큰 화면 반주는 조용히(폰 소리가 잘 들리게)
  const soft = humanParts.size ? 0.62 : 0.85;
  for (const part of ['melody', 'harmony', 'bass', 'chords', 'drums', 'perc']) gains[part] = soft * ({ melody: 1, harmony: 0.62, bass: 0.8, chords: 0.5, drums: 0.62, perc: 0.55 })[part] * (botParts.has(part) ? 1.25 : 1);
  // 새 악기를 맡은 봇의 실제 악보를 사용해 음역과 화면 동작을 일치시킵니다.
  const backing = { ...song.parts };
  for (const P of perf.players.values()) {
    if (!P.bot || !['cello', 'bass', 'flute', 'glock', 'viola', 'trombone', 'timpani', 'piccolo', 'oboe', 'clarinet', 'celesta', 'marimba'].includes(P.inst)) continue;
    const { part, synth: voice } = INSTRUMENTS[P.inst];
    if (part in instruments || !P.part.notes.length) continue;
    instruments[part] = orchVoice(synth, voice);
    kitInsts.push(instruments[part]);
    backing[part] = P.part.notes.map((n) => [n.b, n.d, n.m, n.v ?? .8]);
  }
  tr.load({ ...song, parts: backing }, { instruments, gains });
  tr.on('beat', ({ beat, time }) => queueAt(time, () => hall.beat(beat, song)));
  tr.on('note', ({ track, note, time, dur }) => {
    if (instruments[track] === null) return;
    queueAt(time, () => hall.section(track, note[3] ?? 0.8, dur, note[2]));
  });
  tr.on('end', () => endSong());
  // 사람 파트 악기를 미리 만들어 첫 음이 늦지 않게
  for (const P of perf.players.values()) if (!P.bot && P.inst !== 'conductor') liveInst(P);
  // 패널
  buildPanels(song);
  setPhase('playing');
  $('pCover').src = drawCover(song, 160);
  $('pSong').textContent = songTitle(song);
  $('pComposer').textContent = songSub(song);
  hall.setPlayers(playerList());
  balanceLive();
  // 녹화
  game.rec = { on: false, uploading: false };
  if (REC_ON) {
    try {
      recorder = createRecorder({ synth, delay: 0.04, draw: composeFrame });
      recorder.start();
      game.rec.on = true;
      document.body.classList.add('rec');
    } catch (e) { console.warn('녹화를 시작하지 못했어요', e); recorder = null; }
  }
  // 지휘자 인사 → 줌아웃 → 한 마디 세기 → 연주
  game.stage = 'intro';
  pushState();
  centerText('지휘자 입장', 'Maestro');
  if (SKIP_INTRO) { hall.skipIntro(); countIn(); return; }
  document.body.classList.add('intro'); // 인사하는 동안은 악보 칸을 내려 두고 공연장만 크게
  applause(6.5, 0.32);
  hall.intro().then(() => { if (game.phase === 'playing' && game.stage === 'intro') countIn(); });
  setTimeout(() => { if (game.stage === 'intro') centerText('', ''); }, 2600);
}
function countIn() {
  const song = game.song;
  const perf = game.perf;
  if (!song || !perf) return;
  game.stage = 'count';
  document.body.classList.remove('intro');
  unlockAudio();
  const spb = 60 / song.bpm;
  const pat = patternOf(song);
  const n = song.timeSig.join('/') === '6/8' ? 2 : song.barLen;
  const step = song.timeSig.join('/') === '6/8' ? 1.5 * spb : spb;
  const t0 = synth.ctx.currentTime + 0.35;
  perf.startAt = t0 + n * step;
  for (let i = 0; i < n; i++) {
    const ck = { when: t0 + i * step, vel: i === 0 ? 0.9 : 0.6 };
    if (stageSfx.play('perc/woodblock', { gain: 0.31 * (i === 0 ? 1 : 0.7), rate: i === 0 ? 1.12 : 1, when: Math.max(0, ck.when - synth.ctx.currentTime), jitter: 0 })) bumpPlayed('perc/woodblock');
    else clickInst.play(i === 0 ? 76 : 77, ck);
    queueAt(t0 + i * step, () => { centerText(String(n - i), ''); send('cue', { count: n - i }); hall.countBeat(i); });
  }
  queueAt(perf.startAt, () => { centerText('', ''); send('cue', { go: true }); });
  tr.start({ fromBeat: 0, at: perf.startAt });
  perf.liveAt = perf.startAt;
  setTimeout(() => { if (game.stage === 'count') { game.stage = 'live'; pushState(); } }, Math.max(0, (perf.startAt - synth.ctx.currentTime) * 1000 - 30));
  pushState();
  void pat;
}
/** cut: 곡 끝 전에 멈춤(시험용 ?seconds·finish). 그 뒤 음은 점수에서 뺍니다. */
function endSong(cut = false) {
  if (!game.perf || game.stage === 'end') return;
  game.stage = 'end';
  silenceAll();
  const perf = game.perf;
  const bNow = heardBeat();
  for (const P of perf.players.values()) {
    if (cut) P.nCount = P.part.notes.filter((n) => n.b <= bNow && n.b >= (P.joinBeat || 0)).length;
    // 남은 음은 놓친 것으로
    for (const n of P.part.notes) if (!P.judged[n.i] && (!cut || n.b <= bNow)) judge(P, n, 'miss', true);
  }
  pushState();
  applause(5, 0.42, 0.3);
  hall.outro();
  centerText('브라보!', 'Bravo');
  setTimeout(() => { if (game.perf === perf) finishPerformance(); }, 3600);
}
function finishPerformance() {
  const perf = game.perf;
  if (!perf) return;
  document.body.classList.remove('rec');
  const res = [];
  for (const P of perf.players.values()) {
    const acc = accOf(P);
    res.push({ slot: P.slot, name: P.name, color: P.color, inst: P.inst, diff: P.diff, acc, grade: gradeOf(acc), ...P.stats, notes: P.nCount ?? P.part.notes.length, late: P.joinBeat != null, steady: P.inst === 'conductor' ? steadiness(P) : null, bot: P.bot });
  }
  // Partial performances are shown separately; they must not change the
  // full-song ensemble score earned by players who started from the beginning.
  const full = res.filter((r) => !r.late);
  const graded = full.length ? full : res;
  const ensAcc = graded.length ? graded.reduce((a, r) => a + r.acc, 0) / graded.length : 1;
  const ens = { acc: ensAcc, grade: gradeOf(ensAcc), partial: !full.length && Boolean(res.length) };
  game.results = { list: res, ens, song: game.song };
  for (const r of res) if (!r.bot) send('result', { acc: Math.round(r.acc * 1000) / 1000, grade: r.grade, late:r.late, perfect: r.perfect, good: r.good, miss: r.miss, maxCombo: r.maxCombo, ens }, r.slot);
  silenceAll(); // 인사하는 동안 낸 소리가 결과 화면에 계속 남지 않게
  if (tr) { tr.unload(); tr = null; }
  game.stage = null;
  setPhase('over');
  renderOver();
  // 녹화 마무리 → 내려받기 + 폰에도
  if (recorder) {
    const rc = recorder;
    recorder = null;
    game.rec.uploading = true;
    renderOver();
    rc.stop().then(async (blob) => {
      if (game.perf !== perf) return;
      if (!blob || !blob.size) { game.rec.uploading = false; renderOver(); return; }
      if (localBlobUrl) URL.revokeObjectURL(localBlobUrl);
      localBlobUrl = URL.createObjectURL(blob);
      const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
      const d = new Date();
      const day = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
      const name = `${T('오케스트라')}-${songTitle(game.song).replace(/\s+/g, '')}-${day}.${ext}`;
      game.recInfo = { name, size: blob.size, type: blob.type };
      renderOver();
      try {
        if (!roomKey || !roomCode) throw new Error('no key');
        const res2 = await fetch(`/api/clip?room=${encodeURIComponent(roomCode)}&kind=video&name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'x-display-key': roomKey, 'content-type': blob.type || 'video/webm' }, body: blob });
        if (!res2.ok) throw new Error('upload ' + res2.status);
        const j = await res2.json();
        if (game.perf !== perf) return;
        game.clip = { url: j.url, expiresAt: j.expiresAt, name, size: blob.size };
        send('clip', game.clip);
      } catch (e) { if (game.perf !== perf) return; console.warn('녹화 올리기 실패', e); game.clipError = true; }
      game.rec.uploading = false;
      renderOver();
      pushState();
    });
  }
  pushState();
}
const kitInsts = []; // 반주용 외부 악기(transport 가 대신 치우지 않으므로 여기서 치움)
function stopPerformance() {
  document.body.classList.remove('rec', 'intro');
  if (tr) { tr.unload(); tr = null; }
  silenceAll();
  while (kitInsts.length) { try { kitInsts.pop().dispose(); } catch (e) {} }
  if (recorder) { try { recorder.cancel(); } catch (e) {} recorder = null; }
  animQ.length = 0;
  game.perf = null;
  game.stage = null;
}
function steadiness(P) {
  const t = P.ictus.map((x) => x.t);
  if (t.length < 4) return null;
  const iv = [];
  for (let i = 1; i < t.length; i++) iv.push(t[i] - t[i - 1]);
  const mean = iv.reduce((a, b) => a + b, 0) / iv.length;
  const sd = Math.sqrt(iv.reduce((a, b) => a + (b - mean) ** 2, 0) / iv.length);
  return clamp(1 - sd / mean, 0, 1);
}

// 오디오 시각에 맞춰 화면 일(애니메이션)을 하기
const animQ = [];
function queueAt(time, fn) {
  animQ.push({ time, fn });
  if (animQ.length > 1 && animQ[animQ.length - 2].time > time) animQ.sort((a, b) => a.time - b.time);
}
function runQueue() {
  const now = synth.ctx.currentTime - outLat();
  while (animQ.length && animQ[0].time <= now) { const q = animQ.shift(); try { q.fn(); } catch (e) { console.error(e); } }
}

// ─── 시각 ───
// 폰이 동작을 잡은 실제 순간(오디오 시계) = 도착 − ago − 폰 왕복/2 − 화면 왕복/2, 다시 방에서 들리는 늦음(outLat)만큼 빼서 곡 시각으로
function actionTime(d) {
  const back = (Number(d.ago) || 0) + (Number(d.rtt) || 80) / 2 + displayRtt() / 2;
  return synth.ctx.currentTime - Math.min(0.6, back / 1000) - outLat();
}
const musicNow = () => synth.ctx.currentTime - outLat();
const timeOf = (b) => (tr ? tr.timeAt(b) : 0);
function heardBeat() {
  const perf = game.perf;
  if (!perf || !tr) return -4;
  // 인사·줌아웃 동안은 악보를 첫 음 앞에 세워 둡니다(아직 박이 흐르지 않음)
  if (!perf.startAt) return -4;
  const t = musicNow();
  if (t < perf.startAt) return -((perf.startAt - t) * game.song.bpm) / 60;
  return tr.beatAt(t);
}

// ─── 판정 ───
function judge(P, n, j, silent) {
  if (P.judged[n.i]) return;
  P.judged[n.i] = j === 'perfect' ? 1 : j === 'good' ? 2 : 3;
  const s = P.stats;
  s[j] += 1;
  s.pts += POINTS[j];
  if (j === 'miss') s.combo = 0; else { s.combo += 1; s.maxCombo = Math.max(s.maxCombo, s.combo); }
  if (silent) return;
  const perf = game.perf;
  perf.ens = perf.ens * 0.93 + POINTS[j] * 0.07;
  const pn = panels.get(P.slot);
  if (pn?.score) { pn.score.mark(n.i, j); popJudge(pn, j, s.combo); }
  else if (pn) pn.el.dataset.judge = j;
  hall.judge(P.slot, j);
  if (!P.bot) send('judge', { i: n.i, j, combo: s.combo }, P.slot);
}
function popJudge(pn, j, combo) {
  const e = pn.pop;
  e.className = 'pop';
  void e.offsetWidth;
  e.textContent = JUDGE_LABEL[j];
  e.classList.add('show', j);
  pn.combo.textContent = combo >= 3 ? `${combo} COMBO` : '';
}
function noteMatch(P, n, d) {
  const k = INSTRUMENTS[P.inst].kind;
  if (k === 'keys') {
    if (P.diff !== 'hard') return !n.chord || false; // 쉬움·보통은 아무 건반이나
    return n.m === d.m;
  }
  if (k === 'harp') return P.diff !== 'hard' || d.str == null || n.str === d.str; // 하프: 어려움만 그 줄이어야 함
  return true; // 캐스터네츠: 굴리기 음도 톡 한 번이면 인정(두 손가락은 덤)
}
function judgeTap(P, d, tm) {
  const [wp, wg] = windowFor(P.inst, P.diff);
  const ns = P.part.notes;
  let best = null, bd = 1e9;
  for (let i = P.next; i < ns.length; i++) {
    const n = ns[i];
    const t = timeOf(n.b);
    if (t > tm + wg) break;
    if (P.judged[n.i] || t < tm - wg) continue;
    if (!noteMatch(P, n, d)) continue;
    const dt = Math.abs(t - tm);
    if (dt < bd) { bd = dt; best = n; }
  }
  if (best) judge(P, best, bd <= wp ? 'perfect' : 'good');
}
function isSounding(P, t) {
  for (let i = P.segs.length - 1; i >= 0; i--) {
    const s = P.segs[i];
    if (s.on > t) continue;
    const end = s.off != null ? s.off : s.last + 0.7;
    return end >= t;
  }
  return false;
}
function pitchAt(P, t) {
  for (let i = P.pitches.length - 1; i >= 0; i--) if (P.pitches[i].t <= t + 0.06) return P.pitches[i];
  return null;
}
function pitchOk(P, n, t0) {
  if (P.diff !== 'hard' && P.inst !== 'voice') return true; // 쉬움·보통은 밸브를 안 맞춰도 됨
  if (P.inst === 'voice') {
    const tol = PITCH_TOL[P.diff] || 1.6;
    const t1 = t0 + Math.min(timeOf(n.b + n.d) - t0, 0.8);
    const xs = P.pitches.filter((q) => q.t >= t0 - 0.05 && q.t <= t1 && q.raw != null).map((q) => { const o = n.m + 12 * Math.round((q.raw - n.m) / 12); return Math.abs(q.raw - o); });
    if (!xs.length) { const q = pitchAt(P, t0 + 0.1); if (!q || q.raw == null) return P.diff !== 'hard'; const o = n.m + 12 * Math.round((q.raw - n.m) / 12); return Math.abs(q.raw - o) <= tol; }
    xs.sort((a, b) => a - b);
    return xs[xs.length >> 1] <= tol;
  }
  const q = pitchAt(P, t0 + 0.12);
  return Boolean(q && Math.abs(q.m - n.m) < 0.6);
}
function judgeSustainDue(P, tmNow) {
  const [wp, wg] = windowFor(P.inst, P.diff);
  const ns = P.part.notes;
  while (P.next < ns.length && P.judged[ns[P.next].i]) P.next++;
  for (let i = P.next; i < ns.length; i++) {
    const n = ns[i];
    if (P.judged[n.i]) continue;
    const t0 = timeOf(n.b);
    if (t0 + wg + 0.08 > tmNow) break;
    let bd = 1e9;
    for (const o of P.onsets) { if (!o.art) continue; const dt = Math.abs(o.t - t0); if (dt < bd) bd = dt; }
    const art = bd <= wg;
    const sound = isSounding(P, t0 + Math.min(0.12, (timeOf(n.b + n.d) - t0) * 0.5));
    const ok = pitchOk(P, n, t0);
    let j = 'miss';
    if (P.diff !== 'hard') j = (art || sound) && ok ? (art && bd > wp ? 'good' : 'perfect') : 'miss';
    else if (art && bd <= wp && ok) j = 'perfect';
    else if ((art || sound) && ok) j = 'good';
    judge(P, n, j);
  }
  // 오래된 기록 정리
  const cut = tmNow - 6;
  while (P.onsets.length && P.onsets[0].t < cut) P.onsets.shift();
  while (P.pitches.length > 400) P.pitches.shift();
  while (P.segs.length > 30) P.segs.shift();
}
function expireTaps(P, tmNow) {
  const [, wg] = windowFor(P.inst, P.diff);
  const ns = P.part.notes;
  while (P.next < ns.length) {
    const n = ns[P.next];
    if (P.judged[n.i]) { P.next++; continue; }
    if (timeOf(n.b) + wg < tmNow - 0.03) { judge(P, n, 'miss'); P.next++; continue; }
    break;
  }
}

// ─── 폰 이벤트 ───
// ─── 사람 파트를 큰 화면 스피커로 ───
// 판정은 폰이 보낸 그대로 하고, 들리는 소리만 박자·화음에 살짝 맞춥니다(assist.mjs).
function balanceLive() {
  const ensemble = [...game.perf.players.values()].filter(p => !p.bot && p.live && players.get(p.slot)?.connected);
  const x = new Map(hall.musicians.filter(m => m.slot).map(m => [m.slot, m.g.position.x]));
  const mix = ensembleMix(ensemble.map(p => ({ inst: p.inst, x: x.get(p.slot) ?? 0 })));
  ensemble.forEach((p, i) => {
    p.mix = mix[i];
    p.live.setGain(p.mix.gain, .06);
    p.live.setPan(p.mix.pan);
  });
}
function liveInst(P) {
  if (!P.live) {
    P.live = sampleKit(orchVoice(synth, INSTRUMENTS[P.inst].synth || 'drums', { gain: INSTRUMENTS[P.inst].mic ? 0.6 : 1.15, maxVoices: game.perf.players.size > 10 ? 8 : 24 }));
    kitInsts.push(P.live);
  }
  return P.live;
}
function silence(P) {
  if (P.voice) { P.voice.off(); P.voice = null; }
  for (const v of P.keys.values()) v.off();
  P.keys.clear();
}
function silenceAll() { if (game.perf) for (const P of game.perf.players.values()) silence(P); }
function liveWhen() {
  const now = synth.ctx.currentTime;
  return tr && game.stage === 'live' ? snapTime(now, tr.timeAt(nextGrid(tr.beatAt(now)))) : now;
}
function tune(P, m) {
  if (m == null || !tr || !game.song) return m;
  const beat = tr.beatAt(synth.ctx.currentTime);
  P.written ??= { mine: P.part.notes.map((n) => [n.b, n.d, n.m]) };
  const written = pitchSet(P.written, ['mine'], beat, 0.5);
  return snapPitch(m, pitchSet(game.song.parts, ['chords', 'bass'], beat), written);
}
function playLive(P, d) {
  const ri = liveInst(P);
  const when = liveWhen() + (P.mix?.offset || 0);
  if (d.k === 'hit') { ri.play(d.m, { when, vel: d.vel || 0.8 }); }
  else if (d.k === 'tap') { const n = d.roll ? 5 : 1; for (let i = 0; i < n; i++) ri.play(85, { when: when + i * 0.032, vel: (d.vel || 0.8) - i * 0.06 }); }
  else if (d.k === 'key') {
    // 누른 건반(d.m)으로 기억해야 손을 뗄 때 옮긴 음도 같이 꺼집니다
    const old = P.keys.get(d.m); if (old) old.off();
    P.keys.set(d.m, ri.noteOn(tune(P, d.m), { when, vel: d.vel || 0.75 }));
    if (d.fi != null && P.part.notes[d.fi]) {
      const spb = 60 / (tr ? tr.bpm : game.song.bpm);
      for (const f of P.part.notes[d.fi].fill) {
        const at = when + f[0] * spb, dur = f[1] * spb * .95, vel = (d.vel || .75) * (f[3] || .8);
        ri.play(f[2], { when: at, dur, vel });
        queueAt(at, () => {
          if (game.stage === 'live') hall.playerAct(P.slot, 'fill', { m: f[2], duration: dur, vel });
        });
      }
    }
  } else if (d.k === 'pluck') { if (d.m != null) ri.noteOn(tune(P, d.m), { when, vel: d.vel || 0.75 }); }
  else if (d.k === 'slur') { if (P.voice && d.m != null) P.voice.setPitch(tune(P, d.m), 0.03); }
  else if (['blow', 'bow', 'sing'].includes(d.k)) {
    if (P.voice) P.voice.off();
    P.voice = ri.noteOn(tune(P, d.m), { when, vel: 0.5 + (d.vel || 0.5) * 0.4 });
    if (P.mix?.cents) P.voice.setBend(P.mix.cents);
  }
}
function onPlay(d) {
  if (game.phase !== 'playing' || game.stage === 'end') return;
  const slot = Number(d.slot);
  const p = players.get(slot);
  if (!p) return;
  p.act.last = performance.now();
  if (['blow', 'bow', 'sing', 'slur'].includes(d.k)) {
    p.act.sounding = true;
    p.act.level = Math.max(p.act.level, d.vel || 0.6);
  }
  const perf = game.perf;
  if (game.phase !== 'playing' || !perf) return;
  const P = perf.players.get(slot);
  if (!P || P.inst === 'conductor') return;
  const tm = actionTime(d);
  if (d.k === 'hit') d = { ...d, m: d.tom === 1 ? 45 : d.tom === 2 ? 48 : nearestDrum(P, tm) };
  hall.playerAct(slot, d.k, d);
  playLive(P, d);
  if (game.stage !== 'live' && game.stage !== 'count') return;
  const k = INSTRUMENTS[P.inst].kind;
  if (k === 'strike' || k === 'tap' || k === 'keys' || k === 'harp') { if (game.stage === 'live') judgeTap(P, d, tm); return; }
  if (isSustain(P.inst)) {
    const art = d.k !== 'slur' || Boolean(d.art);
    P.onsets.push({ t: tm, m: d.m, art });
    P.pitches.push({ t: tm, m: d.m, raw: d.raw ?? null });
    if (d.k !== 'slur' || !P.cur) {
      if (P.cur && P.cur.off == null) P.cur.off = tm;
      P.cur = { on: tm, off: null, last: tm };
      P.segs.push(P.cur);
    } else P.cur.last = tm;
  }
}
function nearestDrum(P, tm) {
  let best = 38, bd = 0.25;
  for (let i = Math.max(0, P.next - 2); i < Math.min(P.part.notes.length, P.next + 6); i++) {
    const n = P.part.notes[i];
    const dt = Math.abs(timeOf(n.b) - tm);
    if (dt < bd) { bd = dt; best = n.m; }
  }
  return best;
}
function onRelease(d) {
  if (game.phase !== 'playing') return;
  const slot = Number(d.slot);
  const p = players.get(slot);
  if (!p) return;
  p.act.sounding = false;
  hall.playerAct(slot, 'release', d);
  const P = game.perf && game.perf.players.get(slot);
  if (!P) return;
  if (d.m != null && P.keys.has(d.m)) { P.keys.get(d.m).off(); P.keys.delete(d.m); }
  if (P.voice && d.m == null) { P.voice.off(); P.voice = null; }
  if (P.cur && P.cur.off == null) { P.cur.off = actionTime({ ago: 0, rtt: 80 }); P.cur = null; }
}
function onLevel(d) {
  if (game.phase !== 'playing' || game.stage === 'end') return;
  const slot = Number(d.slot);
  const p = players.get(slot);
  if (!p) return;
  p.act.level = d.lv || 0;
  p.act.sounding = true;
  p.act.last = performance.now();
  hall.playerLevel(slot, d.lv || 0, d.dir);
  const P = game.perf && game.perf.players.get(slot);
  if (!P) return;
  const tm = actionTime({ ago: 0, rtt: d.rtt || 80 });
  P.pitches.push({ t: tm, m: d.m, raw: d.raw ?? null });
  if (P.cur) P.cur.last = tm;
  else { P.cur = { on: tm, off: null, last: tm }; P.segs.push(P.cur); }
  if (P.voice) { P.voice.setLevel(0.35 + (d.lv || 0) * 0.85); if (d.m != null) P.voice.setPitch(tune(P, d.m), 0.04); }
}
function onPose(d) {
  if (game.phase !== 'playing') return;
  const slot = Number(d.slot);
  const p = players.get(slot);
  if (!p) return;
  hall.baton(slot, d.x, d.y);
}
function onBeat(d) {
  if (game.phase !== 'playing') return;
  const slot = Number(d.slot);
  const p = players.get(slot);
  if (!p) return;
  p.act.last = performance.now();
  hall.playerAct(slot, 'beat', d);
  const perf = game.perf;
  if (game.phase !== 'playing' || !perf || game.stage !== 'live') return;
  const P = perf.players.get(slot);
  if (!P) return;
  const tm = actionTime(d);
  P.ictus.push({ t: tm, dir: d.dir });
  // 판정: 가까운 박
  const [wp, wg] = windowFor(P.inst, P.diff);
  let best = null, bd = 1e9;
  for (let i = P.next; i < P.part.notes.length; i++) {
    const n = P.part.notes[i];
    const t = timeOf(n.b);
    if (t > tm + wg) break;
    if (P.judged[n.i] || t < tm - wg) continue;
    const dt = Math.abs(t - tm);
    if (dt < bd) { bd = dt; best = n; }
  }
  if (best) {
    const okDir = dirOk(best.dir, d.dir, P.diff);
    judge(P, best, okDir ? (bd <= wp ? 'perfect' : 'good') : P.diff === 'hard' ? 'miss' : 'good');
  }
  if (perf.leader === slot) steerTempo(P, tm, d);
}
// 지휘자의 박이 곡 빠르기를 정합니다(±15%, 부드럽게). 박점이 늦으면 살짝 늦추고, 빠르면 당깁니다. 크게 저으면 소리가 커집니다.
function steerTempo(P, tm, d) {
  const perf = game.perf;
  const song = game.song;
  const pat = patternOf(song);
  const b = tr.beatAt(tm);
  const bar = Math.floor(b / song.barLen);
  let e = null, bd = 9;
  for (const k of [bar - 1, bar, bar + 1]) for (const [off] of pat) { const x = k * song.barLen + off; if (Math.abs(x - b) < bd) { bd = Math.abs(x - b); e = x; } }
  const spacing = pat.length > 1 ? pat[1][0] - pat[0][0] : song.barLen;
  if (e == null || bd > spacing * 0.45) return;
  const err = (b - e) / spacing;
  const last = perf.lastIctus;
  perf.lastIctus = { e, tm };
  perf.ictusAt = performance.now();
  let target = perf.rate;
  if (last && e > last.e && e - last.e <= song.barLen + 0.01) {
    const bpmC = ((e - last.e) * 60) / Math.max(0.1, tm - last.tm);
    target = clamp(bpmC / bpmAt(song, e), 0.85, 1.15);
  }
  target = clamp(target * (1 - clamp(err, -0.4, 0.4) * 0.22), 0.85, 1.15);
  perf.rate = clamp(perf.rate + (target - perf.rate) * 0.45, 0.85, 1.15);
  tr.setRate(perf.rate);
  const sz = clamp(Number(d.size) || 30, 4, 70);
  const dynT = 0.55 + ((sz - 4) / 66) * 0.65;
  perf.dyn = perf.dyn * 0.6 + dynT * 0.4;
  perf.dynWord = sz < 10 ? 'pp' : sz < 18 ? 'p' : sz < 28 ? 'mp' : sz < 40 ? 'mf' : sz < 56 ? 'f' : 'ff';
  synth.setVolume(0.8 * clamp(perf.dyn, 0.5, 1.2), 0.15);
}
function relaxTempo() {
  const perf = game.perf;
  if (!perf || !tr || perf.leader == null) return;
  if (performance.now() - perf.ictusAt > 2600 && Math.abs(perf.rate - 1) > 0.005) {
    perf.rate += (1 - perf.rate) * 0.04;
    tr.setRate(perf.rate);
  }
}

// ─── 봇: 박에 맞춰 잘 칩니다 ───
function runBots(tmNow) {
  for (const P of game.perf.players.values()) {
    if (!P.bot) continue;
    const ns = P.part.notes;
    while (P.botNext < ns.length && timeOf(ns[P.botNext].b) <= tmNow) {
      const n = ns[P.botNext++];
      if (P.judged[n.i]) continue;
      const r = Math.random();
      const j = r < 0.8 ? 'perfect' : r < 0.95 ? 'good' : 'miss';
      judge(P, n, j);
      if (j !== 'miss') {
        const k = INSTRUMENTS[P.inst].kind;
        const kind = k === 'strike' ? 'hit' : k === 'tap' ? 'tap' : k === 'keys' ? 'key' : k === 'harp' ? 'pluck' : k === 'baton' ? 'beat' : k === 'bow' ? 'bow' : k === 'voice' ? 'sing' : 'blow';
        hall.playerAct(P.slot, kind, { vel: .8, dir: n.dir, m: n.m, str: n.str, vl: n.valves, duration: n.d * 60 / tr.bpm });
        if (isSustain(P.inst)) hall.playerLevel(P.slot, 0.75);
      }
    }
  }
}

// ─── 패널 ───
function buildPanels(song) {
  const box = $('panels');
  box.textContent = '';
  panels.clear();
  const list = [...game.perf.players.values()].sort((a, b) => a.slot - b.slot);
  const dense = list.length > 10;
  box.classList.toggle('dense', dense);
  box.dataset.n = String(list.length);
  document.body.dataset.n = String(list.length);
  for (const P of list) {
    const I = INSTRUMENTS[P.inst];
    const el = document.createElement('div');
    el.className = 'panel';
    el.style.setProperty('--pc', P.color);
    if (dense) {
      el.innerHTML = `<div class="ph"><i title="${T(I.label)}">${ICONS[P.inst]}</i><b>${esc(P.name)}</b><span class="value">–</span></div>`;
      box.appendChild(el);
      panels.set(P.slot, { el, acc: el.querySelector('.value') });
      continue;
    }
    el.innerHTML = `<div class="ph"><b>${esc(P.name)}</b><i>${ICONS[P.inst]}</i><div class="pn"><strong>${I.label}</strong><span>${T(I.role)} · ${T(DIFF_LABEL[P.diff])}${P.bot ? ' · ' + T('봇') : ''}</span></div><div class="pacc"><b>–</b><span>정확도</span></div></div><div class="pbody"><canvas></canvas><div class="pop"></div><div class="pcombo"></div></div>`;
    box.appendChild(el);
    const sc = createScore(el.querySelector('canvas'), { compact: list.length >= 3, ahead: 3.6 });
    sc.setPart(P.part, song, P.inst, P.color, P.diff);
    panels.set(P.slot, { el, score: sc, pop: el.querySelector('.pop'), combo: el.querySelector('.pcombo'), acc: el.querySelector('.pacc b') });
  }
  requestAnimationFrame(() => { for (const pn of panels.values()) pn.score?.resize(); });
}
let panelTick = 0;
function drawPanels() {
  const perf = game.perf;
  if (!perf) return;
  // 7명 넘으면 악보 칸은 두 프레임에 한 번(칸이 작아 눈에 안 띄고, 큰 화면 프레임을 지킴)
  if (panels.size > 6 && panelTick++ % (panels.size > 10 ? 6 : 2)) return;
  const b = heardBeat();
  const bpm = tr ? tr.bpm : game.song.bpm;
  for (const [slot, pn] of panels) {
    const P = perf.players.get(slot);
    const p = players.get(slot);
    const lv = p && p.act.sounding && performance.now() - p.act.last < 600 ? p.act.level : 0;
    pn.score?.draw(b, { bpm, level: lv });
    const jc = judgedCount(P);
    const accuracy = jc ? `${Math.round((P.stats.pts / jc) * 100)}%` : '–';
    if (pn.acc.textContent !== accuracy) pn.acc.textContent = accuracy;
  }
}

// ─── 위 막대(곡 진행·빠르기·셈여림·합주) ───
let lastTempoSend = 0;
function updateTop(nowMs) {
  const perf = game.perf;
  const song = game.song;
  if (!perf || !song) return;
  const b = heardBeat();
  $('pProg').style.width = `${clamp((b / song.beats) * 100, 0, 100).toFixed(2)}%`;
  const pct = Math.round((perf.rate - 1) * 100);
  $('pTempo').textContent = perf.leader != null ? `${Math.round(tr ? tr.bpm : song.bpm)} ${pct ? `(${pct > 0 ? '+' : ''}${pct}%)` : ''}` : `${song.bpm}`;
  $('pDyn').textContent = perf.leader != null ? perf.dynWord : 'mf';
  const ens = clamp(perf.ens, 0, 1);
  $('pEns').textContent = gradeOf(ens);
  $('pEnsBar').style.width = `${(ens * 100).toFixed(1)}%`;
  $('pTime').textContent = `${fmtTime(Math.max(0, (b * 60) / (tr ? tr.bpm : song.bpm)))} / ${fmtTime(song.lengthSec)}`;
  if (nowMs - lastTempoSend > 250 && (game.stage === 'count' || game.stage === 'live' || game.stage === 'end')) {
    lastTempoSend = nowMs;
    send('tempo', { b: Math.round(b * 1000) / 1000, bpm: Math.round((tr ? tr.bpm : song.bpm) * 100) / 100, lat: Math.round(displayRtt() / 2), st: game.stage, dyn: Math.round(perf.dyn * 100) / 100, pct: perf.leader != null ? pct : null });
  }
}
let centerTimer = 0;
function centerText(big, small) {
  const c = $('pCenter');
  c.innerHTML = big ? `<b>${esc(big)}</b>${small ? `<span>${esc(small)}</span>` : ''}` : '';
  c.classList.remove('show');
  c.classList.toggle('num', /^\d$/.test(big || ''));
  void c.offsetWidth;
  if (big) c.classList.add('show');
  clearTimeout(centerTimer);
  if (big && /^\d$/.test(big)) centerTimer = setTimeout(() => { c.innerHTML = ''; }, 700);
}

// ═══════════════ 결과 ═══════════════
function renderOver() {
  const R = game.results;
  if (game.phase !== 'over' || !R) return;
  const song = R.song;
  $('oCover').src = drawCover(song, 220);
  $('oSong').textContent = songTitle(song);
  $('oComposer').textContent = songSub(song);
  $('oGrade').textContent = R.ens.grade;
  $('oWord').textContent = R.list.length ? T(R.ens.partial ? '{grade} · 중간 참가 구간 정확도 {acc}%' : '{grade} · 합주 정확도 {acc}%', { grade: T(GRADE_WORD[R.ens.grade]), acc: Math.round(R.ens.acc * 100) }) : T('자동 연주');
  $('oCards').innerHTML = R.list.map((r) => {
    const I = INSTRUMENTS[r.inst];
    return `<div class="oc" style="--pc:${r.color}"><div class="oc-h"><b>${esc(r.name)}</b><i>${ICONS[r.inst]}</i><strong>${I.label}</strong><em>${T(DIFF_LABEL[r.diff])}${r.late ? ' · ' + T('중간 참가') : ''}</em></div><div class="oc-g">${r.grade}<span>${Math.round(r.acc * 100)}%</span></div><div class="oc-s"><span>PERFECT <b>${r.perfect}</b></span><span>GOOD <b>${r.good}</b></span><span>MISS <b>${r.miss}</b></span><span>콤보 <b>${r.maxCombo}</b></span>${r.steady != null ? `<span>안정감 <b>${Math.round(r.steady * 100)}%</b></span>` : ''}</div></div>`;
  }).join('');
  const btn = $('oDlBtn');
  if (localBlobUrl) {
    btn.href = localBlobUrl;
    btn.setAttribute('download', game.recInfo ? game.recInfo.name : 'orchestra.webm');
    btn.classList.remove('off');
  } else { btn.removeAttribute('href'); btn.classList.add('off'); }
  const info = game.recInfo;
  $('oDlSub').textContent = !REC_ON ? T('녹화를 껐어요') : game.rec.uploading && !localBlobUrl ? T('녹화 마무리하는 중…')
    : game.clip ? (info ? (info.size / 1048576).toFixed(1) + 'MB · ' : '') + T('폰에서도 받을 수 있어요 · 10분 뒤 사라져요')
      : game.rec.uploading ? T('폰으로 보내는 중… · 10분 뒤 사라져요')
        : localBlobUrl ? T('이 화면에서만 받을 수 있어요 · 다음 곡을 시작하면 사라져요') : T('녹화본이 없어요');
  $('oDl').classList.toggle('hidden', !REC_ON);
  renderOverReady();
}
function renderOverReady() {
  if (game.phase !== 'over') return;
  const ready = readySt && readySt.ready ? readySt.ready : [];
  const need = readySt ? readySt.need : 0;
  $('oReady').textContent = need ? T('다시 하기 준비 {a}/{b}', { a: ready.length, b: need }) : '';
}
$('oDlBtn').addEventListener('click', (e) => { if (!localBlobUrl) e.preventDefault(); });
window.addEventListener('pagehide', () => { if (localBlobUrl) URL.revokeObjectURL(localBlobUrl); });

// ═══════════════ 녹화 화면 합성(1280×720) ═══════════════
function composeFrame(g, W, H) {
  const src = hall.canvas;
  const sw = src.width, sh = src.height;
  const s = Math.max(W / sw, H / sh);
  g.drawImage(src, (W - sw * s) / 2, (H - sh * s) / 2, sw * s, sh * s);
  const sx = W / window.innerWidth, sy = H / window.innerHeight;
  // 위 제목
  g.fillStyle = 'rgba(10,6,12,.55)';
  g.fillRect(0, 0, W, 54);
  g.fillStyle = '#f6f1e7';
  g.font = '800 24px "Pretendard Variable", Pretendard, sans-serif';
  if (game.song) g.fillText(`${songTitle(game.song)} · ${songComposer(game.song)}`, 22, 35);
  g.textAlign = 'right';
  g.font = '700 16px "Pretendard Variable", Pretendard, sans-serif';
  g.fillStyle = '#e9c47a';
  g.fillText('PHONE ORCHESTRA', W - 22, 33);
  g.textAlign = 'start';
  // 사람별 악보 칸
  for (const [slot, pn] of panels) {
    const r = pn.el.getBoundingClientRect();
    if (!r.width) continue;
    const x = r.left * sx, y = r.top * sy, w = r.width * sx, h = r.height * sy;
    g.fillStyle = 'rgba(12,9,18,.82)';
    roundRect(g, x, y, w, h, 14);
    g.fill();
    const P = game.perf && game.perf.players.get(slot);
    g.fillStyle = P ? P.color : '#fff';
    g.fillRect(x, y, 5, h);
    if (!pn.score) {
      g.font = '700 ' + Math.min(16, h*.58) + 'px Pretendard, sans-serif';
      g.fillText((P?.name || '') + '  ' + pn.acc.textContent, x + 9, y + h*.7, w-12);
      continue;
    }
    g.font = '400 20px Anton, Impact, sans-serif';
    g.fillText(P ? P.name : '', x + 14, y + 26);
    g.font = '800 15px "Pretendard Variable", Pretendard, sans-serif';
    g.fillStyle = '#f6f1e7';
    if (P) g.fillText(`${T(INSTRUMENTS[P.inst].label)} · ${pn.acc.textContent}`, x + 50, y + 25);
    const cv = pn.score.canvas;
    const cr = cv.getBoundingClientRect();
    if (cv.width && cr.width) g.drawImage(cv, cr.left * sx, cr.top * sy, cr.width * sx, cr.height * sy);
  }
  // 가운데 글(카운트·브라보)
  const c = $('pCenter');
  if (c.textContent) {
    g.textAlign = 'center';
    g.fillStyle = '#fff';
    g.font = '400 96px Anton, Impact, sans-serif';
    g.fillText(c.querySelector('b') ? c.querySelector('b').textContent : '', W / 2, H * 0.42);
    g.textAlign = 'start';
  }
}
function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

// ═══════════════ 키보드 ═══════════════
window.addEventListener('keydown', (e) => {
  if (game.phase === 'playing' || e.defaultPrevented) return;
  if (e.key === 'Escape') {
    if (game.choosing) showPicker(false);
    else if (game.phase === 'over') backToLobby();
    return;
  }
  if (e.target.closest?.('button, a, input, select, textarea')) return;
  if (e.key === 'Enter' && !serverPlayers.length && BOTS) { e.preventDefault(); advance(); return; }
  if (!game.choosing || !picker) return;
  if (e.key === 'ArrowLeft') picker.nudge(-1);
  else if (e.key === 'ArrowRight') picker.nudge(1);
  else if (e.key === ' ') { e.preventDefault(); picker.select(); }
  else if (e.key === 'ArrowUp') picker.cycleDifficulty(-1);
  else if (e.key === 'ArrowDown') picker.cycleDifficulty(1);
});

// ═══════════════ 매 프레임 ═══════════════
let lastT = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;
  runQueue();
  if (game.phase === 'playing' && game.perf && tr) {
    const tmNow = musicNow();
    if (game.stage === 'live') {
      for (const P of game.perf.players.values()) {
        if (P.bot) continue;
        if (isSustain(P.inst)) judgeSustainDue(P, tmNow);
        else expireTaps(P, tmNow);
      }
      runBots(tmNow);
      relaxTempo();
      if (LIMIT_SEC && tmNow - game.perf.startAt > LIMIT_SEC) { tr.stop(); endSong(true); }
    }
    drawPanels();
    updateTop(now);
    hall.setTempo(heardBeat(), game.song, game.perf.leader != null);
  }
  hall.render(dt, now);
  if (recorder) recorder.frame();
}
requestAnimationFrame(frame);

// ═══════════════ 처음 화면 ═══════════════
setPhase('lobby');
syncPlayers();
if (AUTOSTART && BOTS) {
  // 폰이 없는 봇 시험 전용
  setTimeout(() => {
    if (serverPlayers.length || game.phase !== 'lobby') return;
    advance();
  }, 1500);
}

window.__orchestra = {
  get synth() { return synth; },
  get phase() { return game.phase; }, get stage() { return game.stage; }, game, players, settings, hall,
  get picker() { return picker; }, get tr() { return tr; }, get beat() { return heardBeat(); },
  advance,
  pick(id) { if (getSong(id)) { showPicker(true); picker?.goToId(id, { instant: true }); showPicker(false); } },
  setInst(slot, inst) { const p = players.get(slot); if (p && INSTRUMENTS[inst]) { p.inst = inst; hall.setPlayers(playerList()); renderLobby(); pushState(); } },
  finish() { if (tr) tr.stop(); endSong(true); },
  skipIntro() { hall.skipIntro(); },
  sim(slot, ev, data) { const h = { play: onPlay, release: onRelease, level: onLevel, beat: onBeat, pose: onPose, instrument: onInstrument }[ev]; if (h) h({ ...data, slot }); },
  stats() { return game.perf ? [...game.perf.players.values()].map((P) => ({ slot: P.slot, inst: P.inst, ...P.stats, n: P.part.notes.length })) : null; },
  get rec() { return { on: Boolean(recorder), blob: localBlobUrl, clip: game.clip, uploading: game.rec.uploading, info: game.recInfo }; },
};
