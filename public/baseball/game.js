import { register, t } from '/common/i18n.js';
import { teamJoin, TEAM, teamRoster, newTeam, teamRoles, teamNextHalf, assign, teamPitch, stealFrom, beginPlay, moveField, queuePass, fieldStep, runnerCoords } from './team.mjs';
import { speaker } from '/common/sound-output.js';
// 홈런 더비 큰 화면. 서버는 방과 이벤트만 중계하고, 판정은 모두 여기서 합니다.
// 같은 화면에서 투타 대결(한 명은 폰으로 던지고 한 명은 치기)도 돌립니다. 규칙 숫자는 duel.js 에 있습니다.
import { modal, grit, organ, bell } from '/common/voice.js';
import { createSettings, fields, DIFF_LABEL } from '/common/settings.js';
import { createTutorialBoard } from '/common/tutorial-board.js';
import { sendHaptic } from '/common/haptics.js';
import { createSamples } from '/common/samples.js';
import { createScene, fenceDist, FIELD_SPOTS } from './scene.js';
import { duelJoin, RULES, PAD, PITCHES, clamp, aimToPlate, plateToAim, zoneMiss, controlSigma, pitchPoint,
  randomThrow, newDuel, half, nextHalf, applyPitch, battedOutcome, catchPoint, ranking } from './duel.js';

const PITCHES_PER_TURN = 10;
// 폰 조준판에서 스트라이크 존이 차지하는 비율(play/baseball.js 의 ZX·ZY 와 같음)
const SNAP_ZX = 0.25 / 0.6;
const SNAP_ZY = 0.3 / 0.6;
const RD = Math.PI / 180;
const RELEASE = [0.25, 1.95, 17.9];
const PITCH_TYPES = [
  { name: '직구', kmh: [138, 152], brk: 0.06 },
  { name: '체인지업', kmh: [118, 128], brk: 0.3 },
  { name: '커브', kmh: [105, 118], brk: 0.65 }
];
// 난이도별 봐주기. 어려움(hard)이 처음 낸 그대로입니다. 경기 중에는 설정이 잠겨서 한 판 동안 바뀌지 않습니다.
// window: 이 시간(초)보다 어긋나면 헛스윙 / sweet: 이 안이면 정타 / magnet: 타구 계산에 쓰는 타이밍 오차 배수(작을수록 정타 쪽으로 당김)
// qFloor: 맞으면 타구 질이 이 아래로 안 내려감 / sprayK·sprayMax: 좌우로 휘는 정도·최대 각도(파울 줄이기)
// laPull: 발사각을 홈런 각도(27°)로 당기는 비율
// evK: 타구 속도 배수 / speed·brk: 구속·꺾임 배수
// mix: 직구·체인지업·커브 비율 / windup: [최소, 흔들림] ms / reach·control·contact: 투타 대결의 방망이 닿는 거리(m)·제구 오차 배수·구질별 맞히기 어려움 배수
// ring: 타이밍 링(더비·대결)
// zoneSnap: 투타 대결에서 투수가 노린 곳이 존 밖이면 존 쪽으로 이만큼(0~1) 당겨 줍니다(쉬울수록 볼넷이 덜 나옴).
// 쉬움이 가장 넉넉하고, 보통은 예전 쉬움 값(구속·꺾임 포함), 어려움은 처음 값 그대로입니다.
const ASSIST = {
  easy: { window: 0.5, sweet: 0.14, magnet: 0.4, qFloor: 0.65, sprayK: 0.45, sprayMax: 30, laPull: 0.65, evK: 1,
    speed: 0.6, brk: 0.25, mix: [9, 1, 0], windup: [1900, 150], reach: 0.7, control: 0.35, contact: 0.15, zoneSnap: 0.5, ring: [true, true] },
  normal: { window: 0.36, sweet: 0.09, magnet: 0.5, qFloor: 0.55, sprayK: 0.55, sprayMax: 34, laPull: 0.55, evK: 1,
    speed: 0.7, brk: 0.35, mix: [8, 1, 1], windup: [1750, 150], reach: 0.48, control: 0.6, contact: 0.3, zoneSnap: 0.25, ring: [true, true] },
  hard: { window: 0.2, sweet: 0.035, magnet: 1, qFloor: 0, sprayK: 1, sprayMax: 90, laPull: 0, evK: 1,
    speed: 1, brk: 1, mix: [5, 2, 2], windup: [1500, 700], reach: 0.3, control: 1, contact: 1, zoneSnap: 0, ring: [false, false] }
};
// 구속 배수는 폰(투수 화면에 보이는 숫자)과 같은 식을 씁니다.
const pitchKmh = (kmh, A) => clamp(kmh * A.speed, 70, 165);
// 투타 대결: 던진 신호가 오면 바로 와인드업을 시작하고, 폰에서 실제로 던진 때부터 이 시간(ms) 뒤에 공을 놓습니다.
const DUEL_WINDUP = 1050;
const DUEL_MIN_WIND = 600;
// 투수 폰이 끊기면 이 시간 뒤 자동 투구, 붙어 있어도 이 시간 동안 안 던지면 자동 투구합니다.
const AUTO_GONE_MS = 2500;
const AUTO_IDLE_MS = 25000;
// 타자 폰이 끊기면 이 시간 기다렸다가 그 하프 이닝을 넘깁니다.
const BATTER_WAIT_MS = 10000;

// 시험용: 주소에 ?bots=N(최대 3) 을 붙이면 폰 없는 봇이 참가합니다. 봇은 알아서 던지고 칩니다.
const params = new URLSearchParams(location.search);
const BOT_COLORS = ['#b48cff', '#ff8f4a', '#3de0d0'];
const bots = Array.from({ length: clamp(parseInt(params.get('bots'), 10) || 0, 0, 3) }, (_, i) =>
  ({ slot: 101 + i, name: `BOT${i + 1}`, color: BOT_COLORS[i], connected: true, bot: true }));
const isBot = (slot) => slot > 100;

const $ = (id) => document.getElementById(id);
// 캔버스에 글자를 그리기 전에 글꼴을 기다립니다(최대 2초).
await Promise.race([
  Promise.all([document.fonts.load('400 64px Anton'), document.fonts.load('800 64px "Pretendard Variable"')]),
  new Promise((r) => setTimeout(r, 2000))
]).catch(() => {});
const view = createScene($('cv'));

// ---------- 난이도·모드 ----------
// 큰 화면이 값을 갖고(이 화면에 기억), 폰은 대기 화면의 알약 버튼으로 바꿉니다. 경기 중에는 잠급니다.
// 모드도 같은 방식이라 폰에서 바꾸면 "2P가 모드를 투타 대결로 바꿨어요" 가 다른 폰에 뜹니다. 큰 화면의 1·2 키와 모드 카드도 그대로 됩니다.
const settings = createSettings({
  game: 'baseball',
  fields: [
    fields.difficulty({ hints: {
      easy: '느린 공 · 타이밍 아주 넉넉 · 방향 보정',
      normal: '느린 공 · 타이밍 넉넉',
      hard: '빠른 공 · 꺾이는 변화구 · 봐주기 없음'
    } }),
    fields.choice('mode', '모드', [
      { value: 'team', label: '5대5 야구', hint: '두 팀으로 2회 경기 · 빈자리는 AI가 맡아요' },
      { value: 'derby', label: '홈런 더비', hint: '1~10명 · 10구씩 쳐서 홈런 수로 겨뤄요' },
      { value: 'duel', label: '투타 대결', hint: '2~10명 · 한 명은 던지고 한 명은 쳐요' }
    ], { default: 'team' })
  ],
  onChange: (vals, change) => onSettings(vals, change)
});
const assist = () => ASSIST[settings.difficulty()] || ASSIST.easy;
// 연습(튜토리얼) 현황 판: 경기 끝 화면에서 '튜토리얼 다시 하기' 를 누른 사람이 있으면 "2P 연습 중 2/4 · 휘둘러 보기" 가 뜹니다.
// 대기실에서는 같은 내용을 자리 칸 안에 그립니다(renderSlots).
const board = createTutorialBoard({ mount: $('overTut') });

// ---------- 소리 ----------
// 소리 크기(전부 한곳에): 타격음이 가장 크고 관중 바탕은 아주 작게.
const MASTER_GAIN = 0.9;
const CROWD_BED_GAIN = 0.16; // 경기 중 관중 바탕
const PRELOAD = ['ball/bat-', 'ball/mitt-', 'swing/swoosh-', 'crowd/', 'ui/fanfare-win', 'ui/pop', 'ui/click', 'ui/whoosh-ui'];
let actx = null;
let master = null; // 모든 소리가 지나가는 마스터 볼륨
let samples = null; // 실제 녹음 재생기(/common/samples.js)
// 시험용 집계: 이름별로 몇 번 실제 녹음을 틀었는지, 몇 번 합성음으로 대신했는지
window.__baseballSfx = { played: {}, fallback: {} };
function audio() {
  if (!actx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) {
      actx = new AC();
      master = actx.createGain();
      master.gain.value = MASTER_GAIN;
      master.connect(speaker(actx));
      samples = createSamples(actx, master);
      actx.addEventListener('statechange', syncSoundChip);
      // 대기실에서 이 종목의 녹음을 미리 받아 둡니다(멈춘 컨텍스트에서도 디코딩은 됩니다).
      samples.preload(PRELOAD);
    }
  }
  if (actx && actx.state === 'suspended') actx.resume().then(syncSoundChip, () => {});
  syncSoundChip();
  return actx;
}
// 큰 화면은 폰에서 시작하느라 클릭을 못 받는 일이 많습니다. 어떤 키·포인터·터치든 소리를 켭니다.
for (const ev of ['pointerdown', 'pointerup', 'mousedown', 'touchstart', 'click', 'keydown']) window.addEventListener(ev, audio, { passive: true });
// 소리가 막혀 있는 동안만 대기실에 작은 안내 칩을 보여 줍니다.
function syncSoundChip() {
  const chip = document.getElementById('soundChip');
  const on = !!actx && actx.state === 'running';
  if (chip) chip.classList.toggle('hidden', on);
  if (on && typeof game !== 'undefined' && game.phase === 'playing') startCrowd(); // 늦게 켜져도 경기 중이면 관중 바탕을 깝니다
}
// 녹음을 틀고 집계합니다. 못 틀었으면 false(호출한 쪽이 합성음으로 대신합니다).
function play(name, opts) {
  const ok = !!(samples && actx && actx.state === 'running' && samples.play(name, opts));
  const bucket = ok ? window.__baseballSfx.played : window.__baseballSfx.fallback;
  bucket[name] = (bucket[name] || 0) + 1;
  return ok;
}
// 경기 중 깔리는 관중 소리(이어 도는 소리). 경기가 끝나거나 탭이 가려지면 멈춥니다.
let crowdBed = null;
function startCrowd() {
  if (crowdBed || !samples || !actx || actx.state !== 'running') return;
  crowdBed = samples.loop('crowd/murmur-loop', { gain: 0 });
  if (crowdBed) crowdBed.set({ gain: CROWD_BED_GAIN, glide: 0.6 });
}
function stopCrowd(fade = 0.6) {
  if (crowdBed) { crowdBed.stop(fade); crowdBed = null; }
}
// 환호 뒤에 잠깐 관중 바탕을 키웠다 원래대로 돌립니다.
function swellCrowd(amount) {
  if (!crowdBed) return;
  crowdBed.set({ gain: CROWD_BED_GAIN + amount, glide: 0.15 });
  setTimeout(() => { if (crowdBed) crowdBed.set({ gain: CROWD_BED_GAIN, glide: 1.2 }); }, 2200);
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopCrowd(0.2);
  else if (game.phase === 'playing') startCrowd();
});
window.addEventListener('pagehide', () => stopCrowd(0.1));
function noise(sec, freq, q, gain, attack, type) {
  const a = actx;
  if (!a || a.state !== 'running') return;
  const len = Math.floor(a.sampleRate * sec);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    const t = i / len;
    const env = attack ? Math.min(1, t / attack) * Math.pow(1 - t, 1.4) : Math.pow(1 - t, 7);
    d[i] = (Math.random() * 2 - 1) * env;
  }
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = type || 'bandpass';
  f.frequency.value = freq;
  f.Q.value = q;
  const g = a.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(master || speaker(a));
  src.start();
}
function tone(freq, sec, gain) {
  const a = actx;
  if (!a || a.state !== 'running') return;
  const o = a.createOscillator();
  const g = a.createGain();
  o.frequency.value = freq;
  g.gain.setValueAtTime(gain, a.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + sec);
  o.connect(g).connect(master || speaker(a));
  o.start();
  o.stop(a.currentTime + sec);
}
const sfx = {
  // 나무 배트 '딱!': 약하게 스친 타구는 짧은 '틱', 제대로 맞으면 크게 갈라지는 소리. 세기·높이는 타구 질(q)을 따라갑니다.
  crack: (q) => {
    const weak = q < 0.3;
    if (play(weak ? 'ball/bat-tick' : 'ball/bat-crack', { gain: weak ? 0.8 : 0.7 + 0.5 * q, rate: 0.94 + 0.12 * q })) return;
    if (!actx || actx.state !== 'running') return;
    grit(actx, master, { sec: 0.05, freq: 3600, q: 0.5, type: 'highpass', gain: 0.6 + q * 0.4 });
    modal(actx, master, [[240, 1, 0.12], [610, 0.7, 0.08], [1330, 0.5, 0.05], [2170, 0.3, 0.03]], { gain: 0.35 + q * 0.25 });
  },
  // 가죽 미트 '퍽'
  mitt: () => {
    if (play('ball/mitt-pop', { gain: 0.95 })) return;
    if (!actx || actx.state !== 'running') return;
    modal(actx, master, [[110, 1, 0.1], [190, 0.6, 0.07]], { gain: 0.6, drop: 0.3 });
    grit(actx, master, { sec: 0.05, freq: 600, q: 1, type: 'lowpass', gain: 0.7 });
  },
  // 헛스윙 '휙': 방망이 휘두르는 바람 소리
  whiff: () => { if (!play('swing/swoosh-heavy', { gain: 0.7 })) noise(0.32, 700, 0.6, 0.35, 0.45); },
  // 환호: 큰 건 함성, 작은 건 짧은 '와!'. 관중 바탕도 잠깐 키웁니다.
  cheer: (big) => {
    if (play(big ? 'crowd/cheer-big' : 'crowd/cheer-small', { gain: big ? 0.8 : 0.7 })) { swellCrowd(big ? 0.12 : 0.05); return; }
    noise(big ? 3.6 : 1.8, 1000, 0.35, big ? 0.6 : 0.3, 0.12);
  },
  // 경기 끝 박수
  applause: () => play('crowd/applause-long', { gain: 0.55, when: 0.4 }),
  // 삼진 등 아쉬운 순간의 '아~'
  aww: () => play('crowd/aww', { gain: 0.5 }),
  // 트럼펫 팡파르(시작·홈런·경기 끝). 녹음이 없으면 예전 야구장 오르간 가락.
  organ: (gain = 0.7) => {
    if (play('ui/fanfare-win', { gain })) return;
    if (!actx || actx.state !== 'running') return;
    [[0, 0.16], [5, 0.16], [9, 0.16], [12, 0.32], [9, 0.16], [12, 0.6]].reduce((at, [s2, d]) => { organ(actx, master, 392 * Math.pow(2, s2 / 12), d, { when: at }); return at + d + 0.02; }, 0);
  },
  // 투구 순간 공이 손을 떠나는 소리(와인드업이 끝나는 때에 맞춰 예약)
  release: (afterMs) => { play('ui/whoosh-ui', { gain: 0.4, rate: 1.1, when: Math.max(0, afterMs) / 1000 }); },
  // 작은 안내음. 녹음이 없으면 예전 사인파 삐 소리.
  join: () => { if (!play('ui/pop', { gain: 0.6 })) tone(880, 0.12, 0.15); },
  click: (rate, fb) => { if (!play('ui/click', { gain: 0.7, rate })) tone(fb, 0.1, 0.12); }
};

// ---------- 연결 ----------
register({ en: { '{name} 합류': '{name} joined' }, ja: { '{name} 합류': '{name}が参加' }, zh: { '{name} 합류': '{name} 加入' } });
register({ en: { '큰 화면에서 시작하면 바로 들어가요': 'Join in as soon as the big screen starts' }, ja: { '큰 화면에서 시작하면 바로 들어가요': '大画面でスタートするとすぐ参加します' }, zh: { '큰 화면에서 시작하면 바로 들어가요': '大屏开始后立即加入' } });
// 판이 도는 중에 들어온 폰을 큰 화면에 잠깐 알립니다.
function joinToast(getName) {
  let box = document.querySelector('.join-toasts');
  if (!box) { box = document.createElement('div'); box.className = 'join-toasts'; document.body.append(box); }
  const row = document.createElement('div');
  // 폰에 저장해 둔 이름은 합류 직후에 따라오므로 잠깐 뒤에 읽어 적습니다.
  setTimeout(() => {
    row.textContent = t('{name} 합류', { name: getName() });
    box.append(row);
    setTimeout(() => row.remove(), 3200);
  }, 700);
}
const socket = io({ transports: ['websocket', 'polling'], tryAllTransports: true });
settings.attach(socket);
board.attach(socket);
// 모두 준비 현황(서버가 보냄). 대기실 자리 칸에 준비 완료/준비 전/연습 중을 보여 줍니다.
let readySt = null;
socket.on('ready_state', (st) => {
  readySt = st;
  renderSlots();
});
socket.on('tutorial', onTutorial);
// 봇 자리 번호는 서버가 모르는 번호라 방 전체로 퍼지므로 보내지 않습니다.
function haptic(slot, kind, strength) {
  if (slot == null || isBot(slot)) return;
  sendHaptic(socket, slot, kind, strength);
}
// 폰마다 마지막으로 신호가 온 시각과, 스윙이 도착하기까지 걸린 지연(ms) 추정값
const lastSeen = {};
const lagEst = {};
let players = [];
// 방 정원은 서버(GAMES.baseball.max)가 room·players 로 알려 줍니다. 대기실 자리 칸 수가 이 값을 따릅니다.
let roomMax = 10;
const rtts = [];
function displayRtt() {
  if (!rtts.length) return 40;
  const s = [...rtts].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}
setInterval(() => {
  const t0 = performance.now();
  socket.timeout(2000).emit('ping_rtt', t0, (err) => {
    if (err) return;
    rtts.push(performance.now() - t0);
    if (rtts.length > 7) rtts.shift();
  });
}, 1500);

socket.on('connect', () => {
  let saved = null;
  try { saved = sessionStorage.getItem('pcg-room'); } catch (e) {}
  socket.emit('join', { role: 'display', game: 'baseball', room: saved });
});
socket.on('room', async (r) => {
  try { sessionStorage.setItem('pcg-room', r.code); } catch (e) {}
  players = r.players;
  if (r.max) roomMax = r.max;
  // 서버가 다시 떠서 방이 새로 만들어졌으면 진행 중이던 경기는 대기실로 돌립니다.
  if (r.fresh && game.phase !== 'lobby') backToLobby();
  $('code').textContent = r.code;
  $('codeMini').textContent = r.code;
  const res = await fetch(`/api/qr?room=${r.code}`).then((x) => x.json());
  $('qr').src = res.qr;
  $('qrMini').src = res.qr;
  $('url').textContent = res.url.replace(/^https?:\/\//, '');
  $('warn').classList.toggle('hidden', res.secure);
  renderPlayers();
  pushState();
});
socket.on('players', (p) => {
  const before = new Set(players.map((x) => x.slot));
  players = p.players;
  if (p.max) roomMax = p.max;
  // 나간 사람의 연습 표시는 지웁니다.
  for (const s of [...tutInfo.keys()]) if (!players.some((x) => x.slot === s)) tutInfo.delete(s);
  for (const pl of players) {
    if (!before.has(pl.slot)) sfx.join();
    if (game.phase !== 'playing' || !pl.connected) continue;
    // 홈런 더비는 타순 뒤에, 투타 대결은 남은 타석에 바로 붙입니다. 팀 야구는 다음 공에서 AI 자리를 넘겨받습니다(duelNext).
    if (game.mode === 'derby' && !game.order.includes(pl.slot)) {
      addToOrder(pl.slot);
      joinToast(() => playerInfo(pl.slot).name);
      renderBoard();
    } else if (game.mode === 'duel' && game.duel && duelJoin(game.duel, pl.slot)) {
      joinToast(() => playerInfo(pl.slot).name);
      renderDuel();
    }
  }
  renderPlayers();
  // 이름은 판 중간에도 적을 수 있어 점수판을 다시 그립니다.
  if (game.phase === 'playing') {
    if (game.mode === 'derby') $('bName').textContent = playerInfo(batter()).name;
    renderBoard();
  }
  pushState();
});
socket.on('display_replaced', () => $('replaced').classList.remove('hidden'));
socket.on('start_game', (d) => startGame(d && d.slot));
const measuredMotion = (d) => (Number.isFinite(d?.peak) && d.peak > 0) || (Number.isFinite(d?.acc) && d.acc > 0);
socket.on('swing', (d) => {
  if (!measuredMotion(d)) return;
  lastSeen[d.slot] = performance.now();
  onSwing(d, false);
});
socket.on('ready', (d) => { lastSeen[d.slot] = performance.now(); });
socket.on('throw', (d) => {
  if (!measuredMotion(d)) return;
  lastSeen[d.slot] = performance.now();
  onThrow(d, false);
});
for (const event of ['field_move','field_pass','steal','bunt']) socket.on(event, data => {
  const d=game.duel;
  if (!d?.team || game.phase!=='playing' || !data) return;
  const {slot}=data;
  if(event==='field_move'){
    const f=d.field.find(f=>f.slot===slot);
    if(f) f.input={x:clamp(Number(data.x)||0,-1,1),z:clamp(Number(data.z)||0,-1,1),at:performance.now()};
    return;
  }
  if(data.n!==game.pitch?.n) return;
  if(event==='field_pass') { if(!game.hit?.landed)queuePass(d,slot,data.base);return; }
  if(!['await','pitch'].includes(game.sub) || game.pitch?.resolved || performance.now()>game.pitch?.cross)return;
  if(event==='bunt'&&slot===batter())d.bunt=!d.bunt;
  if(event==='steal'){
    const from=stealFrom(d,slot);
    if(from)d.steal=d.steal===from?0:from;
  }
  pushState();
});
socket.on('mode', (d) => setMode(d && d.mode));

// 봇에게는 보내지 않습니다(서버는 모르는 자리 번호를 방 전체로 보내기 때문).
function toSlot(slot, event, data) {
  if (isBot(slot)) return;
  socket.emit('d2c', { event, slot, data });
}

function backToLobby() {
  stopCrowd(0.4);
  game.phase = 'lobby';
  game.sub = 'idle';
  game.pitch = null;
  game.order = [];
  game.scores = {};
  game.duel = null;
  view.clearHit();
  hideDuel();
  $('hud').classList.add('hidden');
  $('join').classList.add('hidden');
  $('over').classList.add('hidden');
  $('stats').classList.remove('on');
  $('timing').classList.remove('on');
  $('lobby').classList.remove('hidden');
  settings.lock(false);
  board.hide(false);
  renderPlayers();
  pushState();
}
// 서버보다 빨리 끊김을 알아채려고, 1초마다 오는 폰 신호가 3.5초 넘게 없으면 끊긴 것으로 봅니다.
function alive(slot) {
  if (!playerInfo(slot).connected) return false;
  const t = lastSeen[slot];
  return t == null || performance.now() - t < 3500;
}

function playerInfo(slot) {
  if (game.duel?.team && game.duel.order.includes(slot)) {
    const side=game.duel.teams[0].includes(slot)?0:1;
    const p=players.find(p=>p.slot===slot);
    return {slot,name:p?.name||'AI '+(slot-110),connected:isBot(slot)||!!p?.connected,color:TEAM[side].color};
  }
  return players.find((p) => p.slot === slot) || bots.find((b) => b.slot === slot) ||
    { slot, name: `${slot}P`, color: '#8a96a8', connected: false };
}

function renderPlayers() {
  renderSlots();
  renderMode();
  renderBoard();
}

// 폰의 연습(튜토리얼) 진행: 자리 번호 → { step, total, title, done, skipped, at }.
// 대기실 자리 칸 안에 "연습 중 2/4 · 휘둘러 보기" 와 진행 막대를 그립니다(떠 있는 판 대신. 4명이 동시에 연습해도 자리가 안 넘칩니다).
// 경기 끝 화면에는 공통 연습 현황 판(board)이 같은 내용을 보여 줍니다.
const tutInfo = new Map();
const TUT_DONE_MS = 4500; // '연습 끝 ✓' 을 보여 주는 시간
const TUT_STALE_MS = 120000; // 이만큼 소식이 없으면(폰을 내려놓음) 연습 중 표시를 지웁니다
function onTutorial(d) {
  if (!d || d.slot == null) return;
  const slot = Number(d.slot);
  const old = tutInfo.get(slot);
  if (old) clearTimeout(old.timer);
  const info = { ...d, at: performance.now() };
  info.timer = setTimeout(() => {
    if (tutInfo.get(slot) !== info) return;
    tutInfo.delete(slot);
    renderSlots();
    if (!d.done && game.phase !== 'playing') pushState();
  }, d.done ? (d.skipped ? 2500 : TUT_DONE_MS) : TUT_STALE_MS);
  tutInfo.set(slot, info);
  renderSlots();
  // 폰의 준비 현황 칩에도 '연습 중' 을 보여 주도록 알립니다(경기 중에는 보내지 않음).
  if (game.phase !== 'playing') pushState();
}
// 지금 연습 중인 자리 번호들
const practicingSlots = () => [...tutInfo].filter(([, t]) => !t.done).map(([s]) => s).sort((a, b) => a - b);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// 대기실 자리 칸: 들어온 사람마다 준비 완료 ✓ / 준비 전 / 연습 중(몇 단계째인지) / 연결 끊김을 보여 줍니다(모두 준비해야 시작).
// 봇(?bots=N)은 빈자리 칸에 들어갑니다.
function renderSlots() {
  const box = $('slots');
  box.innerHTML = '';
  const ready = new Set((readySt && readySt.ready) || []);
  if (game.mode==='team') {
    const sides=teamRoster(players.map(p=>p.slot));
    sides.forEach((row,i)=>row.forEach(slot=>{
      const p=players.find(p=>p.slot===slot), el=document.createElement('div');
      el.className='slot '+(!p?'cpu':'on')+(ready.has(slot)?' ready':'');
      el.style.setProperty('--c',TEAM[i].color);
      const status=!p?'자동':!p.connected?'연결 대기':ready.has(slot)?'준비 완료':tutInfo.get(slot)?.done===false?'연습 중':'준비 전';
      el.innerHTML='<b>'+TEAM[i].name+' · '+(p?p.name:'AI')+'</b><small>'+status+'</small>';
      box.append(el);
    }));
    return;
  }
  const spare = [...bots];
  const cards = [];
  for (let s = 1; s <= roomMax; s++) {
    const p = players.find((x) => x.slot === s);
    if (p) cards.push({ p, slot: s });
    else if (spare.length) cards.push({ p: spare.shift(), bot: true });
    else cards.push({ slot: s });
  }
  for (const b of spare) cards.push({ p: b, bot: true });
  for (const c of cards) {
    const el = document.createElement('div');
    const p = c.p;
    if (!p) {
      el.className = 'slot';
      el.textContent = `${c.slot}P 비어 있음`;
    } else if (c.bot) {
      el.className = 'slot on bot ready';
      el.style.setProperty('--c', p.color);
      el.innerHTML = `<b>${p.name}</b><span class="slot-st">봇</span>`;
    } else {
      const t = tutInfo.get(c.slot);
      const practicing = t && !t.done;
      const st = !p.connected ? 'away' : ready.has(c.slot) ? 'ready' : practicing ? 'practice' : 'wait';
      const label = { away: '연결 끊김', ready: '준비 완료', practice: '연습 중', wait: '준비 전' }[st];
      el.className = `slot on ${st}`;
      el.style.setProperty('--c', p.color);
      let extra = '';
      if (st === 'practice') {
        const total = Math.max(1, Number(t.total) || 1);
        const step = clamp(Number(t.step) || 1, 1, total);
        const bar = Array.from({ length: total }, (_, k) => `<i class="${k < step - 1 ? 'd' : k === step - 1 ? 'c' : ''}"></i>`).join('');
        extra = `<span class="slot-tut">${esc(t.title || '')}</span><span class="slot-bar">${bar}</span>`;
        el.innerHTML = `<b>${p.name}</b><span class="slot-st">${label} <em>${step}/${total}</em></span>${extra}`;
      } else {
        const done = t && t.done && st === 'wait';
        if (done) el.classList.add('tut-done');
        el.innerHTML = `<b>${p.name}</b><span class="slot-st">${st === 'ready' ? '<i>✓</i>' : ''}${label}</span>` +
          (done ? `<span class="slot-tut">${t.skipped ? '연습 건너뜀' : '연습 끝 ✓'}</span>` : '');
      }
    }
    box.appendChild(el);
  }
}

// ---------- 모드 ----------
function renderMode() {
  document.body.dataset.mode = game.mode;
  for (const el of document.querySelectorAll('.mode')) el.classList.toggle('on', el.dataset.mode === game.mode);
}

// 큰 화면 1·2 키·모드 카드, 예전 폰의 'mode' 이벤트. 값은 설정(settings)에 두고 onSettings 가 반영합니다.
function setMode(m) {
  if (!['team','duel','derby'].includes(m) || game.phase === 'playing' || game.mode === m) return;
  settings.set('mode', m, 'display');
}
function applyMode(m) {
  if (!['team','duel','derby'].includes(m) || game.phase === 'playing' || game.mode === m) return;
  // 경기 끝 화면에서 바꾸면 대기실로 돌아갑니다.
  if (game.phase === 'over') backToLobby();
  game.mode = m;
  renderSlots();
  sfx.click(m === 'duel' ? 1.15 : 1, m === 'duel' ? 660 : 520);
  renderMode();
}
function onSettings(vals, change) {
  if (change && change.key === 'mode') applyMode(vals.mode);
  if (change && change.key === 'difficulty') {
    const lv = { easy: 0, normal: 1, hard: 2 }[vals.difficulty] ?? 1;
    sfx.click(1 + lv * 0.18, 520 + lv * 140);
  }
  renderDiff();
  pushState();
}
// 경기 화면 점수판의 난이도 표시
function renderDiff() {
  const lv = settings.difficulty();
  for (const id of ['bDiff', 'dDiff']) {
    const el = $(id);
    if (!el) continue;
    el.textContent = DIFF_LABEL[lv];
    el.dataset.lv = lv;
  }
}
for (const el of document.querySelectorAll('.mode')) {
  el.addEventListener('click', () => {
    audio();
    setMode(el.dataset.mode);
    el.blur();
  });
}

// ---------- 경기 진행 ----------
const game = {
  phase: 'lobby',
  mode: 'team', // 팀 야구 · 홈런 더비 · 투타 대결
  duel: null, // 투타 대결 상태(duel.js 의 newDuel)
  order: [],
  turn: 0,
  left: 0,
  scores: {},
  sub: 'idle',
  pitch: null,
  hit: null,
  waitUntil: 0
};
// 이 화면에서 마지막으로 고른 모드로 엽니다(?mode=duel 로 시험할 수도 있음).
game.mode = settings.get('mode') || 'team';

function addToOrder(slot) {
  if (game.order.includes(slot)) return;
  game.order.push(slot);
  game.scores[slot] = { hr: 0, longest: 0, total: 0, marks: [] };
}

const batter = () => (game.mode !== 'derby' && game.duel ? (half(game.duel) || {}).bat : game.order[game.turn]);

function pushState() {
  if (game.mode !== 'derby' && game.duel && game.phase !== 'lobby') {
    pushDuelState();
    return;
  }
  const scores = {};
  for (const [s, v] of Object.entries(game.scores)) scores[s] = { hr: v.hr, longest: Math.round(v.longest) };
  socket.emit('d2c', {
    event: 'game_state',
    data: { phase: game.phase, mode: game.mode, batter: game.phase === 'playing' ? batter() : null, left: game.left, scores,
      practicing: practicingSlots(), difficulty: settings.difficulty(), settings: settings.forState() }
  });
}

// 경기를 시작할 때: 설정을 잠그고 연습 현황 판을 숨깁니다.
function lockForPlay() {
  settings.lock(true);
  board.hide(true);
  renderDiff();
}

function startGame(fromSlot) {
  if (game.phase === 'playing') return;
  if (game.mode !== 'derby') {
    startDuel(fromSlot);
    return;
  }
  const connected = players.filter((p) => p.connected).map((p) => p.slot).concat(bots.map((b) => b.slot));
  if (!connected.length) {
    callout('폰을 먼저 연결해 주세요', '', 'miss', 2000);
    return;
  }
  audio();
  lockForPlay();
  cutNext = true;
  game.phase = 'playing';
  game.order = [];
  game.scores = {};
  connected.forEach(addToOrder);
  game.turn = 0;
  game.left = PITCHES_PER_TURN;
  hideDuel();
  $('lobby').classList.add('hidden');
  $('over').classList.add('hidden');
  $('hud').classList.remove('hidden');
  $('join').classList.remove('hidden');
  sfx.organ(0.5);
  startCrowd();
  announceBatter();
}

function announceBatter() {
  const p = playerInfo(batter());
  document.documentElement.style.setProperty('--c', p.color);
  $('bName').textContent = p.name;
  $('bPitch').innerHTML = '';
  view.setBatter(p.color);
  view.clearHit();
  $('stats').classList.remove('on');
  $('timing').classList.remove('on');
  callout(p.name, `${PITCHES_PER_TURN}구`, 'player', 1700);
  view.drawBoard({ name: p.name, color: p.color, sub: `HR ${game.scores[batter()].hr} · 남은 공 ${game.left}` });
  game.sub = 'idle';
  game.pitch = null;
  game.waitUntil = performance.now() + 2000;
  pushState();
  renderBoard();
}

function endGame() {
  game.phase = 'over';
  game.sub = 'idle';
  game.pitch = null;
  view.clearHit();
  $('hud').classList.add('hidden');
  $('join').classList.add('hidden');
  $('stats').classList.remove('on');
  $('timing').classList.remove('on');
  const ranked = [...game.order].sort((a, b) => {
    const x = game.scores[a];
    const y = game.scores[b];
    return y.hr - x.hr || y.longest - x.longest;
  });
  const box = $('podium');
  box.innerHTML = '';
  ranked.forEach((slot, i) => {
    const p = playerInfo(slot);
    const sc = game.scores[slot];
    const el = document.createElement('div');
    el.className = 'r';
    el.style.setProperty('--c', p.color);
    el.style.animationDelay = `${0.15 + i * 0.12}s`;
    el.innerHTML = `<span class="rank">${i + 1}</span><span class="who">${p.name}</span>` +
      `<span class="num"><b>${sc.hr}</b><span>홈런</span></span>` +
      `<span class="num"><b>${sc.longest ? Math.round(sc.longest) : '-'}</b><span>최장(m)</span></span>`;
    box.appendChild(el);
  });
  const win = playerInfo(ranked[0]);
  view.drawBoard({ big: `${win.name} WINS`, sub: `${game.scores[ranked[0]].hr} HOME RUNS`, color: win.color });
  view.fireworks(win.color);
  $('over').classList.remove('hidden');
  // 다음 판 전에는 난이도·모드를 다시 바꿀 수 있습니다(다시 하기도 모두 준비해야 시작).
  settings.lock(false);
  board.hide(false);
  stopCrowd(1);
  sfx.cheer(true);
  sfx.applause();
  sfx.organ();
  pushState();
}

// 홈런 더비 투구. 난이도가 낮을수록 느리고 덜 꺾이고 직구가 많습니다.
function pickPitch() {
  const A = assist();
  const total = A.mix.reduce((a, w) => a + w, 0);
  let r = Math.random() * total;
  const i = A.mix.findIndex((w) => (r -= w) < 0);
  const base = PITCH_TYPES[i < 0 ? 0 : i];
  const t = { ...base, brk: base.brk * A.brk };
  const kmh = pitchKmh(base.kmh[0] + Math.random() * (base.kmh[1] - base.kmh[0]), A);
  const dist = Math.hypot(RELEASE[2], RELEASE[1] - 0.9);
  return { type: t, kmh, ms: (dist / (kmh / 3.6)) * 1000, endX: (Math.random() - 0.5) * 0.36, endY: 0.68 + Math.random() * 0.36 };
}

function nextPitch(now) {
  const slot = batter();
  if (!alive(slot)) {
    // 타자 폰이 끊겼으면 잠깐 기다렸다가 다음 타자로 넘깁니다.
    if (!game.pitch || game.pitch.waitingSince == null) {
      game.pitch = { waitingSince: now };
      callout(`${playerInfo(slot).name} 연결을 기다려요`, '', 'miss', 2500);
    }
    if (now - game.pitch.waitingSince > 15000) {
      game.left = 0;
      finishPitch(now);
    }
    return;
  }
  const p = pickPitch();
  const [wMin, wJit] = assist().windup;
  const windup = wMin + Math.random() * wJit;
  game.pitch = { ...p, start: now, release: now + windup, cross: now + windup + p.ms, swing: null, resolved: false };
  game.sub = 'pitch';
  sfx.release(windup);
  view.clearHit();
  $('stats').classList.remove('on');
  $('timing').classList.remove('on');
  setTimeout(() => {
    if (game.pitch && game.pitch.start === now) {
      toSlot(slot, 'pitch', { label: `${p.type.name} ${Math.round(p.kmh)}` });
      $('bPitch').innerHTML = `${p.type.name}<b>${Math.round(p.kmh)} km/h</b>`;
    }
  }, windup);
}

function onSwing(d, local) {
  if (game.phase !== 'playing' || d.slot !== batter() || game.sub !== 'pitch') return;
  const pt = game.pitch;
  if (!pt || pt.resolved || pt.release == null) return;
  const arrived = performance.now();
  // 폰에서 휘두른 순간 = 도착 시각 - 폰 쪽 지연 - 화면 쪽 지연
  const lag = local ? 0 : (Number(d.ago) || 0) + (Number(d.rtt) || 80) / 2 + displayRtt() / 2;
  if (!local) lagEst[d.slot] = Math.min(800, lag);
  const at = arrived - lag;
  // 공을 놓기 전 스윙은 연습 스윙으로 보고 넘깁니다.
  if (at < pt.release) return;
  const err = (at - pt.cross) / 1000;
  const hit = Math.abs(err) <= assist().window;
  // 이미 받은 스윙이 있으면, 공이 오는 순간에 더 가까운 쪽을 씁니다.
  if (pt.swing && Math.abs(pt.swing.err) <= Math.abs(err)) return;
  pt.swing = {
    at, err, hit, shown: arrived,
    power: clamp(Number(d.power) || 0.07, 0.07, 1),
    // 맞은 공은 방망이가 공이 오는 순간 맞닿게, 헛스윙은 실제 휘두른 순간에 맞춰 그립니다.
    anchor: hit ? Math.max(pt.cross, arrived) : Math.max(at, arrived - 120)
  };
}

function gauss() {
  return (Math.random() + Math.random() + Math.random() - 1.5) / 0.5;
}

// 공기 저항을 넣은 타구 궤적. 각도가 높으면 더 빨리 꺾입니다. +spray 가 좌익수 쪽입니다.
function flight(start, evKmh, la, spray) {
  const v = evKmh / 3.6;
  const k = 0.0045 * (1 + Math.max(0, la - 32) / 20);
  const vh = v * Math.cos(la * RD);
  let vx = vh * Math.sin(spray * RD);
  let vz = vh * Math.cos(spray * RD);
  let vy = v * Math.sin(la * RD);
  let [x, y, z] = start;
  const dt = 1 / 120;
  const pts = [[x, y, z]];
  for (let t = 0; t < 9 && y > 0; t += dt) {
    const sp = Math.hypot(vx, vy, vz);
    vx -= k * sp * vx * dt;
    vz -= k * sp * vz * dt;
    vy -= (9.8 + k * sp * vy) * dt;
    x += vx * dt;
    y += vy * dt;
    z += vz * dt;
    pts.push([x, Math.max(0.05, y), z]);
  }
  return pts;
}

function timingFeedback(err) {
  const A = assist();
  const ms = Math.round(err * 1000);
  const pos = Math.max(-1, Math.min(1, err / A.window));
  $('tMark').style.left = `${50 + pos * 46}%`;
  // 가운데 '정타' 칸 너비도 난이도를 따라갑니다.
  $('tGood').style.flex = `0 0 ${Math.round((A.sweet / A.window) * 92)}%`;
  let label;
  if (Math.abs(err) <= A.sweet) label = `완벽한 타이밍 (${ms > 0 ? '+' : ''}${ms}ms)`;
  else if (err < 0) label = `${Math.abs(ms)}ms 빨라요`;
  else label = `${ms}ms 늦어요`;
  $('tLabel').textContent = label;
  $('timing').classList.add('on');
}

// 맞은 공의 타구. 일찍 치면 당겨서(좌측), 늦으면 밀어서(우측) 갑니다.
// mod 는 투타 대결용 보정: q(타구 질 배수), la(발사각 더하기), noSweet(정타 없음). 홈런 더비는 mod 없이 부릅니다.
// 쉬움·보통은 타이밍 오차를 정타 쪽으로 당기고(magnet), 타구 질의 바닥을 올리고,
// 발사각을 홈런 각도로 당기고, 좌우로 너무 휘어 파울이 되는 것을 줄입니다. 어려움은 예전 계산 그대로입니다.
function batted(pt, sw, mod = {}) {
  const A = assist();
  const err = sw.err * A.magnet;
  const q = Math.max(A.qFloor, 1 - Math.abs(err) / A.window) * (mod.q ?? 1);
  const sweet = Math.abs(sw.err) <= A.sweet && !mod.noSweet;
  const spray = clamp((-(err / 0.1) * 32 + (Math.random() - 0.5) * 10) * A.sprayK, -A.sprayMax, A.sprayMax);
  let la = (sweet ? 23 + Math.random() * 11 : 18 + gauss() * (8 + 28 * (1 - q))) + (mod.la || 0);
  la += (27 - la) * A.laPull;
  // 타점과 방향을 보정하되 짧은 스윙과 강한 스윙의 비거리 차이는 그대로 둡니다.
  const P = clamp(sw.power, 0, 1);
  const ev = (70 + 110 * P) * (0.62 + 0.38 * q) * (sweet ? 1.04 : 1) * A.evK;
  const path = flight([pt.endX, pt.endY, 0.1], ev, la, spray);
  const last = path[path.length - 1];
  const dist = Math.hypot(last[0], last[2]);
  const foul = Math.abs(spray) > 45;
  const homer = !foul && dist > fenceDist(spray);
  return { q, spray, la, ev, path, dist, foul, homer };
}

function resolvePitch(now) {
  if (game.mode !== 'derby') {
    resolveDuelPitch(now);
    return;
  }
  const pt = game.pitch;
  pt.resolved = true;
  const sw = pt.swing;
  const slot = batter();
  if (sw) timingFeedback(sw.err);
  if (!sw || !sw.hit) {
    sfx.mitt();
    if (sw) sfx.whiff();
    const text = sw ? '헛스윙' : '스트라이크';
    const sub = sw ? (sw.err < 0 ? '너무 빨랐어요' : '너무 늦었어요') : '';
    callout(text, sub, 'miss', 1300);
    game.scores[slot].marks.push('miss');
    toSlot(slot, 'result', { text, contact: false });
    game.sub = 'after';
    game.waitUntil = now + 1700;
    renderBoard();
    return;
  }
  // 맞았습니다.
  const { q, spray, la, ev, path, dist, foul, homer } = batted(pt, sw);
  let text;
  if (foul) text = '파울';
  else if (homer) text = 'HOME RUN';
  else if (la < 9) text = ev > 150 ? '안타' : '땅볼';
  else if (la > 50) text = '내야 플라이';
  else if (dist > 85) text = '2루타';
  else if (dist > 45) text = '안타';
  else text = '내야 땅볼';
  const sc = game.scores[slot];
  if (!foul) {
    sc.longest = Math.max(sc.longest, dist);
    sc.total += dist;
  }
  if (homer) sc.hr += 1;
  sc.marks.push(homer ? 'hr' : 'used');
  const p = playerInfo(slot);
  game.hit = { path, t0: now, dist, homer, foul, text, ev, la, spray, q, landed: false };
  game.sub = 'hit';
  view.startHit(path, { homer, foul, color: homer ? '#ffd23a' : p.color });
  view.resetFollow();
  const impact = clamp(ev / 180, 0, 1);
  sfx.crack(impact);
  if (homer || dist > 80) sfx.cheer(homer);
  $('sDist').textContent = foul ? '-' : `${Math.round(dist)}m`;
  $('sEv').textContent = `${Math.round(ev)}km/h`;
  $('sLa').textContent = `${Math.round(la)}°`;
  const phoneText = foul ? '파울' : homer ? `홈런! ${Math.round(dist)}m` : `${text} ${Math.round(dist)}m`;
  toSlot(slot, 'result', { text: phoneText, contact: true, homer, quality: impact });
  // 맞힌 폰을 진동(세게 맞을수록 길게). 홈런은 공이 떨어질 때 한 번 더 크게 울립니다.
  haptic(slot, 'hit', 0.2 + 0.8 * impact);
}

function finishPitch(now) {
  if (game.mode !== 'derby') {
    finishDuelPitch(now);
    return;
  }
  game.hit = null;
  game.left -= 1;
  $('live').textContent = '';
  if (game.left <= 0) {
    game.turn += 1;
    if (game.turn >= game.order.length) {
      endGame();
      return;
    }
    game.left = PITCHES_PER_TURN;
    announceBatter();
    return;
  }
  game.pitch = null;
  game.sub = 'idle';
  game.waitUntil = now + 700;
  const p = playerInfo(batter());
  view.drawBoard({ name: p.name, color: p.color, sub: `HR ${game.scores[batter()].hr} · 남은 공 ${game.left}` });
  pushState();
  renderBoard();
}

// ---------- 투타 대결 ----------
// 한 하프 이닝 = 한 사람이 타석에 계속 서고, 다른 한 사람이 던집니다. 3아웃 또는 6타석이면 공수 교대.
// 한 사람당 두 이닝씩 치고, 투수는 이닝마다 바뀝니다(순서는 duel.js 의 makeSchedule).
let sentRoles = {};

function hideDuel() {
  $('duelHud').classList.add('hidden');
  $('tracker').classList.add('hidden');
  view.setZone(false);
  view.clearMarks();
  view.setRunners(null);
  view.setPitcher(null);
  sentRoles = {};
}

function startDuel(fromSlot) {
  const real = players.filter((p) => p.connected).map((p) => p.slot);
  const team=game.mode==='team';
  const order = real.concat(bots.map((b) => b.slot)).slice(0,10);
  if(team&&!order.length){callout('폰을 먼저 연결해 주세요','','miss',1600);return;}
  if (!team && order.length < 2) {
    callout('투타 대결은 2명부터', '', 'miss', 2200);
    if (fromSlot) toSlot(fromSlot, 'result', { text: '2명부터 할 수 있어요' });
    return;
  }
  audio();
  lockForPlay();
  cutNext = true;
  game.phase = 'playing';
  game.order = [];
  game.scores = {};
  game.duel = team ? newTeam(real) : newDuel(order);
  game.pitch = null;
  game.hit = null;
  sentRoles = {};
  $('lobby').classList.add('hidden');
  $('over').classList.add('hidden');
  $('hud').classList.add('hidden');
  $('join').classList.remove('hidden');
  $('duelHud').classList.remove('hidden');
  $('tracker').classList.remove('hidden');
  view.setZone(true);
  sfx.organ(0.5);
  startCrowd();
  announceHalf();
}

function announceHalf() {
  const d = game.duel;
  const h = half(d);
  const b = playerInfo(h.bat);
  const p = playerInfo(h.pit);
  document.documentElement.style.setProperty('--c', b.color);
  view.setBatter(b.color);
  view.setPitcher(p.color);
  view.setRunners(d.bases, b.color);
  view.clearHit();
  view.clearMarks();
  $('stats').classList.remove('on');
  $('timing').classList.remove('on');
  $('dPitch').innerHTML = '';
  callout(b.name, `${h.inning + 1}회 타석 · 투수 ${p.name}`, 'player', 1900);
  setStatus('타석에 들어섭니다');
  game.sub = 'idle';
  game.pitch = null;
  game.waitUntil = performance.now() + 2200;
  drawDuelBoard();
  renderDuel();
  pushState();
}

// 다음 공을 기다립니다. 투수 폰은 game_state 의 sub 'await' 와 n(공 번호)을 보고 던질 준비를 합니다.
function lateTeamJoin(d) {
  let changed = false;
  for (const p of players) {
    if (!p.connected || !teamJoin(d, p.slot)) continue;
    joinToast(() => playerInfo(p.slot).name);
    changed = true;
  }
  if (changed) view.setRunners(d.bases, TEAM[half(d).side].color);
}
function duelNext(now) {
  const d = game.duel;
  if (d.team) lateTeamJoin(d);
  const h = half(d);
  if (!d.team && !alive(h.bat)) {
    if (!game.pitch || game.pitch.waitingSince == null) {
      game.pitch = { waitingSince: now };
      callout(`${playerInfo(h.bat).name} 연결을 기다려요`, '', 'miss', 2500);
      setStatus('타자 연결 대기');
    }
    if (now - game.pitch.waitingSince > BATTER_WAIT_MS) endHalf(now, '타자 연결이 끊겨 넘어가요');
    return;
  }
  if (d.clearTrack) {
    d.track = [];
    d.clearTrack = false;
    view.clearMarks();
  }
  d.n += 1;
  game.pitch = { awaitSince: now, n: d.n, botAt: now + 1200 + Math.random() * 1000 };
  game.sub = 'await';
  view.clearHit();
  $('stats').classList.remove('on');
  $('timing').classList.remove('on');
  const p = playerInfo(h.pit);
  if (isBot(h.pit)) setStatus(`${p.name} 투구 준비`);
  else if (!alive(h.pit)) setStatus(`${p.name} 연결 끊김 · 곧 자동 투구`);
  else setStatus(`${p.name} 투구 차례`, true);
  renderDuel();
  pushState();
}

// 봇·끊긴 투수·오래 안 던지는 투수는 대신 던집니다.
function duelAwait(now) {
  const pt = game.pitch;
  const h = half(game.duel);
  const waited = now - pt.awaitSince;
  let auto = null;
  if (isBot(h.pit)) {
    if (now >= pt.botAt) auto = '';
  } else if (!alive(h.pit)) {
    if (waited > AUTO_GONE_MS) auto = '자동 투구';
  } else if (waited > (game.duel.team ? 10500 : AUTO_IDLE_MS)) {
    auto = '시간 초과 · 자동 투구';
  }
  if (auto == null) return;
  onThrow({ ...randomThrow(), slot: h.pit, n: pt.n, auto: auto || null }, true);
}

// 투수 폰에서 온 공. d = { speed(km/h), type, side, aimX, aimY(-1~1, 포수 시점), ago, rtt, n }
function onThrow(d, local) {
  if (game.phase !== 'playing' || game.mode === 'derby' || game.sub !== 'await' || !game.duel) return;
  const h = half(game.duel);
  const wait = game.pitch;
  if (!h || !wait || d.slot !== h.pit) return;
  // 지난 공에 대한 늦은 신호는 버립니다.
  if (d.n != null && Number(d.n) !== wait.n) return;
  const now = performance.now();
  const kind = Object.hasOwn(PITCHES, d.type) ? d.type : 'fastball';
  const t = PITCHES[kind];
  // 던진 세기(km/h)는 폰이 잰 값, 실제 구속·꺾임은 난이도만큼 줄입니다(폰도 같은 식으로 화면에 보여 줌).
  const A = assist();
  const raw = clamp(Number(d.speed) || (t.kmh[0] + t.kmh[1]) / 2, 80, 165);
  const kmh = pitchKmh(raw, A);
  const side = Number(d.side) < 0 ? -1 : 1;
  // 노린 곳에서 제구 오차만큼 흔들립니다(쉬울수록 덜 흔들림).
  // 쉬움·보통: 노린 곳이 존 밖이면 존 쪽으로 zoneSnap 만큼 당겨 줍니다(폰 조준판의 존 비율 ZX 0.417 · ZY 0.5).
  const snap = (v, z) => (Math.abs(v) > z ? Math.sign(v) * (z + (Math.abs(v) - z) * (1 - A.zoneSnap)) : v);
  const [ax, ay] = aimToPlate(snap(clamp(Number(d.aimX) || 0, -1, 1), SNAP_ZX), snap(clamp(Number(d.aimY) || 0, -1, 1), SNAP_ZY));
  const sig = controlSigma(raw, kind) * A.control;
  const endX = clamp(ax + gauss() * sig, -0.9, 0.9);
  const endY = clamp(ay + gauss() * sig, 0.12, 1.7);
  // 폰에서 실제로 던진 순간부터 DUEL_WINDUP 뒤에 공이 나가도록, 이미 지난 지연만큼 와인드업을 줄입니다.
  const lag = local ? 0 : Math.min(800, (Number(d.ago) || 0) + (Number(d.rtt) || 80) / 2 + displayRtt() / 2);
  const wind = clamp(DUEL_WINDUP - lag, DUEL_MIN_WIND, DUEL_WINDUP);
  const dist = Math.hypot(RELEASE[2], RELEASE[1] - 0.9);
  const ms = (dist / (kmh / 3.6)) * 1000;
  const type = { ...t, brk: [t.brk[0] * A.brk, t.brk[1] * A.brk], contact: 1 - (1 - t.contact) * A.contact };
  game.pitch = { duel: true, kind, type, side, kmh, ms, endX, endY, n: wait.n,
    start: now, wind, release: now + wind, cross: now + wind + ms, swing: null, resolved: false };
  game.sub = 'pitch';
  sfx.release(wind);
  const name = kind === 'slider' && side < 0 ? '역슬라이더' : t.name;
  setStatus(d.auto ? d.auto : '투구!', true);
  toSlot(h.pit, 'result', { text: `${name} ${Math.round(kmh)}km/h` });
  setTimeout(() => {
    if (game.pitch && game.pitch.start === now) {
      toSlot(h.bat, 'pitch', { label: `${name} ${Math.round(kmh)}` });
      $('dPitch').innerHTML = `${name}<b>${Math.round(kmh)} km/h</b>`;
    }
  }, wind);
  pushState();
}

// 봇 타자: 존 안 공은 대부분, 존 밖 공은 가끔 휘두릅니다.
function botSwing(pt, now) {
  const slot = batter();
  if ((!isBot(slot) && !(game.duel?.team && !alive(slot))) || !pt || pt.release == null || now < pt.release || pt.resolved) return;
  if (!pt.bot) {
    const miss = pt.duel ? zoneMiss(pt.endX, pt.endY) : 0;
    const chance = miss === 0 ? 0.85 : miss < 0.15 ? 0.45 : 0.12;
    pt.bot = { at: Math.random() < chance ? pt.cross + gauss() * 55 : Infinity };
  }
  if(game.duel?.team && pt.bot.at!==Infinity && now>=pt.bot.at) {
    const at=pt.bot.at;
    pt.bot.at=Infinity;
    const err=(at-pt.cross)/1000;
    pt.swing={at,err,hit:Math.abs(err)<assist().window,shown:now,power:.27+Math.random()*.48,anchor:Math.max(pt.cross,now)};
    return;
  }
  if (now >= pt.bot.at) {
    pt.bot.at = Infinity;
    onSwing({ slot, power: 0.6 + Math.random() * 0.35 }, true);
  }
}

function resolveDuelPitch(now) {
  const pt = game.pitch;
  pt.resolved = true;
  const d=game.duel;
  if(d.team && d.bunt) pt.swing={at:pt.cross,err:0,hit:true,shown:now,power:.09,anchor:now};
  const sw = pt.swing;
  const h = half(game.duel);
  const miss = zoneMiss(pt.endX, pt.endY);
  const REACH = assist().reach;
  if (sw) timingFeedback(sw.err);
  // 안 휘둘렀거나, 헛스윙이거나, 방망이가 닿지 않을 만큼 먼 공
  if (!sw || !sw.hit || miss > REACH) {
    sfx.mitt();
    if (sw) sfx.whiff();
    const kind = !sw ? (miss === 0 ? 'strike' : 'ball') : 'whiff';
    track(pt, kind === 'ball' ? 'ball' : 'strike');
    view.markPitch(pt.endX, pt.endY, kind === 'ball' ? '#5ee07a' : '#ff7a7e');
    let sub = '';
    if (kind === 'strike') sub = '루킹';
    else if (sw && sw.hit) sub = '공이 너무 멀어요';
    else if (sw) sub = sw.err < 0 ? '너무 빨랐어요' : '너무 늦었어요';
    duelApply({ kind }, now, sub);
    return;
  }
  // 맞았습니다. 존 밖이면 덜 맞고, 늦게 꺾이는 공일수록 정타가 어렵습니다. 높은 공은 뜨고 낮은 공은 굴러갑니다.
  const t = pt.type;
  const weak = 1 - Math.min(0.65, (miss / REACH) * 0.65);
  const b = batted(pt, sw, { q: t.contact * weak, la: t.la + (pt.endY - PAD.cy) * 15, noSweet: miss > 0 });
  if (d.team && d.bunt) {
    b.la=3;b.ev=39+Math.random()*13;b.spray=(Math.random()<.5?-1:1)*(22+Math.random()*26);
    b.path=flight([pt.endX,pt.endY,.1],b.ev,b.la,b.spray);
    const end=b.path.at(-1);b.dist=Math.hypot(end[0],end[2]);b.foul=Math.abs(b.spray)>45;b.homer=false;
  }
  let path = b.path;
  let caught = false;
  if (!d.team && !b.foul && !b.homer && b.la >= 9) {
    const c = catchPoint(path, FIELD_SPOTS);
    if (c.caught || (b.la > 50 && b.dist < 60)) {
      caught = true;
      path = path.slice(0, c.index + 1);
    }
  }
  const out = battedOutcome({ ...b, fence: fenceDist(b.spray), caught });
  track(pt, b.foul ? 'foul' : 'play');
  const end = path[path.length - 1];
  const dist = caught ? Math.hypot(end[0], end[2]) : b.dist;
  const p = playerInfo(h.bat);
  game.hit = { path, t0: now, dist, homer: b.homer, foul: b.foul, text: out.text, ev: b.ev, la: b.la, spray: b.spray,
    q: b.q, landed: false, outcome: out, caught };
  game.sub = 'hit';
  if(d.team&&!b.foul){
    game.hit.bunt=d.bunt;
    game.hit.fence=fenceDist(b.spray);
    beginPlay(d,game.hit);
    view.setRunners(null);
  }
  view.startHit(path, { manual:d.team, homer: b.homer, foul: b.foul, color: b.homer ? '#ffd23a' : p.color });
  view.resetFollow();
  const impact = clamp(b.ev / 180, 0, 1);
  sfx.crack(impact);
  if (b.homer || b.dist > 80) sfx.cheer(b.homer);
  $('sDist').textContent = b.foul ? '-' : `${Math.round(dist)}m`;
  $('sEv').textContent = `${Math.round(b.ev)}km/h`;
  $('sLa').textContent = `${Math.round(b.la)}°`;
  setStatus('타구!', true);
  const phoneText = b.foul ? '파울' : b.homer ? `홈런! ${Math.round(dist)}m` : d.team?'인 플레이':out.text;
  toSlot(h.bat, 'result', { text: phoneText, contact: true, homer: b.homer, quality: impact });
  haptic(h.bat, 'hit', 0.2 + 0.8 * impact);
  if(d.team)pushState();
}

// 친 공이 떨어지거나 잡힌 순간 결과를 반영합니다.
function duelLanded(hit) {
  const now = performance.now();
  const h = half(game.duel);
  const p = playerInfo(h.bat);
  if (hit.homer) {
    view.fireworks(p.color);
    sfx.organ();
    haptic(h.bat, 'strong', 1);
  }
  duelApply(hit.outcome, now, '', hit);
}

const PITCHER_TEXT = { ball: '볼', strike: '스트라이크!', whiff: '헛스윙 유도!', k: '삼진!', walk: '볼넷 허용', foul: '파울' };

// 공 하나의 결과를 반영하고 알립니다. hit 은 친 공일 때만 옵니다.
function duelApply(ev, now, sub, hit) {
  const d = game.duel;
  const h = half(d);
  const bat = playerInfo(h.bat);
  const pit = playerInfo(h.pit);
  const r = d.team ? teamPitch(d,{...ev,stealOut:game.pitch.kmh>95 && Math.random()<.32}) : applyPitch(d, ev);
  const count = `${d.b}볼 ${d.s}스트라이크 · ${d.o}아웃`;
  let line = sub || count;
  let kind = 'miss';
  if (r.tag === 'k') { line = `${pit.name} 탈삼진 · ${d.o}아웃`; sfx.aww(); }
  else if (r.tag === 'walk') line = r.runs ? `밀어내기 ${r.runs}점` : '1루로 걸어 나가요';
  else if (r.tag === 'out') line = `${d.o}아웃`;
  else if (r.tag === 'hit') {
    kind = '';
    line = r.runs ? `${r.runs}점!` : `${Math.round(hit.dist)}m`;
    if (r.runs) sfx.cheer(r.runs >= 2);
  }
  if (hit && hit.homer) callout('HOME RUN', r.runs > 1 ? `${r.runs}점 홈런!` : `${Math.round(hit.dist)}m`, 'hr', 2600);
  else callout(r.text, line, kind, r.paEnd ? 1900 : 1300);
  if (hit && hit.homer) view.drawBoard({ big: 'HOME RUN', sub: `${bat.name} · ${r.runs}점`, color: '#ffd23a' });
  else drawDuelBoard();
  // 폰으로: 타자는 결과와 점수, 투수는 던진 쪽에서 본 결과
  const runs = r.runs ? ` · ${r.runs}점` : '';
  if (hit) {
    if (!hit.foul) toSlot(h.bat, 'result', { text: `${r.text}${runs}` });
  } else {
    toSlot(h.bat, 'result', { text: r.text, contact: false });
  }
  let pText = PITCHER_TEXT[r.tag] || r.text;
  if (r.tag === 'out') pText = `${r.text}!`;
  if (r.tag === 'hit') pText = `${r.text} 허용`;
  toSlot(h.pit, 'result', { text: `${pText}${r.runs ? ` · ${r.runs}실점` : ''}` });
  // 투수 폰: 삼진 잡으면 칭찬 진동
  if (r.tag === 'k') haptic(h.pit, 'success', 1);
  setStatus(r.runs ? `${r.text} · ${r.runs}점` : r.text);
  d.halfOver = r.halfEnd;
  if (r.paEnd) d.clearTrack = true;
  if(!d.play)view.setRunners(d.bases, bat.color);
  if (!hit) {
    game.sub = 'after';
    game.waitUntil = now + (r.paEnd ? 1900 : 1300);
  }
  renderDuel();
  pushState();
}

function finishDuelPitch(now) {
  game.hit = null;
  $('live').textContent = '';
  const d = game.duel;
  if(d.team){
    const rotate=d.clearTrack && !d.halfOver;
    if(rotate)assign(d);
    else { d.play=null;d.bunt=false;d.steal=0; }
    view.clearHit();
    view.setRunners(d.bases,TEAM[half(d).side].color);
    if(rotate&&!d.halfOver) {announceHalf();return;}
  }
  if (d.halfOver) {
    d.halfOver = false;
    endHalf(now);
    return;
  }
  game.pitch = null;
  game.sub = 'idle';
  game.waitUntil = now + 500;
  drawDuelBoard();
  renderDuel();
}

function endHalf(now, why) {
  const d = game.duel;
  const h = half(d);
  const b = playerInfo(h.bat);
  const runs = d.line[d.team?h.side:h.bat][h.inning] || 0;
  const last = d.hi >= d.schedule.length - 1;
  callout(last ? '경기 끝' : '공수 교대', why || `${d.team?TEAM[h.side].name:b.name} 이번 이닝 ${runs}점`, 'miss', 1900);
  setStatus(last ? '경기 끝' : '공수 교대');
  game.sub = 'change';
  game.pitch = null;
  game.hit = null;
  game.waitUntil = now + 2100;
  view.clearHit();
  pushState();
}

function endDuel() {
  clearTimeout(callTimer);
  $('call').classList.remove('on');
  const d = game.duel;
  game.phase = 'over';
  game.sub = 'idle';
  game.pitch = null;
  view.clearHit();
  hideDuel();
  $('join').classList.add('hidden');
  $('stats').classList.remove('on');
  $('timing').classList.remove('on');
  if(d.team){
    const [a,b]=d.totals;
    const win=a.r===b.r?null:TEAM[Number(b.r>a.r)];
    const label=win?win.name+' 승리':'무승부';
    $('podium').innerHTML='<h2>'+label+'</h2>'+d.totals.map((st,i)=>`<div class="r" style="--c:${TEAM[i].color}"><b class="who">${TEAM[i].name}</b><strong>${st.r}점</strong><span>안타 ${st.h} · 홈런 ${st.hr} · 탈삼진 ${st.so}</span></div>`).join('');
    view.drawBoard({big:label,sub:a.r+' : '+b.r,color:win?.color||'#ffcc45'});
    view.fireworks(win?.color||'#ffcc45');
    $('over').classList.remove('hidden');
    settings.lock(false);board.hide(false);stopCrowd(1);sfx.cheer(true);sfx.applause();sfx.organ();pushState();
    return;
  }
  const ranked = ranking(d);
  const box = $('podium');
  box.innerHTML = '';
  const num = (v, label) => `<span class="num"><b>${v}</b><span>${label}</span></span>`;
  ranked.forEach((slot, i) => {
    const p = playerInfo(slot);
    const st = d.stats[slot];
    const el = document.createElement('div');
    el.className = 'r';
    el.style.setProperty('--c', p.color);
    el.style.animationDelay = `${0.15 + i * 0.12}s`;
    el.innerHTML = `<span class="rank">${i + 1}</span><span class="who">${p.name}</span>` +
      num(st.r, '득점') + num(st.h, '안타') + num(st.hr, '홈런') + num(st.so, '탈삼진');
    box.appendChild(el);
  });
  const win = playerInfo(ranked[0]);
  const wr = d.stats[ranked[0]].r;
  view.drawBoard({ big: `${win.name} WINS`, sub: `${wr} RUN${wr === 1 ? '' : 'S'}`, color: win.color });
  view.fireworks(win.color);
  $('over').classList.remove('hidden');
  // 다음 판 전에는 난이도·모드를 다시 바꿀 수 있습니다(다시 하기도 모두 준비해야 시작).
  settings.lock(false);
  board.hide(false);
  stopCrowd(1);
  sfx.cheer(true);
  sfx.applause();
  sfx.organ();
  pushState();
}

function pushDuelState() {
  const d = game.duel;
  const h = game.phase === 'playing' ? half(d) : null;
  const roles = d.team&&h?teamRoles(d):{};
  if(!d.team||!h)for (const s of d.order) roles[s] = !h ? 'wait' : s === h.bat ? 'bat' : s === h.pit ? 'pitch' : 'wait';
  const score = {};
  const names = {};
  for (const s of d.order) {
    const st = d.stats[s];
    score[s] = { r: st.r, h: st.h, hr: st.hr, k: st.so };
    names[s] = playerInfo(s).name;
  }
  socket.emit('d2c', {
    event: 'game_state',
    data: {
      phase: game.phase,
      mode: game.mode,
      team:d.team?{sides:d.teams,runs:d.totals.map(t=>t.r),attack:h?.side,bunt:d.bunt,steal:d.steal,
        slots:d.field.map(f=>[f.slot,f.label]), batNext:h?d.teams[h.side][(d.batIndex[h.side]+1)%5]:null}:null,
      sub: game.sub,
      n: game.pitch && game.pitch.n != null ? game.pitch.n : null,
      batter: h ? h.bat : null,
      pitcher: h ? h.pit : null,
      roles,
      count: { b: d.b, s: d.s, o: d.o },
      bases: d.bases.slice(),
      inning: h ? h.inning + 1 : RULES.INNINGS,
      innings: RULES.INNINGS,
      half: Math.min(d.hi + 1, d.schedule.length),
      halves: d.schedule.length,
      score,
      names,
      scores: {},
      practicing: practicingSlots(),
      difficulty: settings.difficulty(),
      settings: settings.forState()
    }
  });
  // 역할이 바뀐 폰에만 role 을 따로 보냅니다. 다시 붙은 폰은 game_state 의 roles 로 압니다.
  for (const p of players) {
    const role = roles[p.slot] || 'wait';
    if (sentRoles[p.slot] !== role) {
      sentRoles[p.slot] = role;
      toSlot(p.slot, 'role', { role });
    }
  }
}

function setStatus(text, go) {
  const el = $('dStatus');
  el.textContent = text;
  el.classList.toggle('go', Boolean(go));
}

function track(pt, cls) {
  game.duel.track.push({ x: pt.endX, y: pt.endY, cls });
  renderTracker();
}

// 투구 위치판(포수 시점). 왼쪽 위가 조준판의 (-1, 1) 입니다.
function renderTracker() {
  const box = $('tkDots');
  box.innerHTML = '';
  const d = game.duel;
  if (!d) return;
  d.track.forEach((m, i) => {
    const [ax, ay] = plateToAim(m.x, m.y);
    const el = document.createElement('i');
    el.className = m.cls + (i === d.track.length - 1 ? ' last' : '');
    el.style.left = `${50 + clamp(ax, -0.93, 0.93) * 50}%`;
    el.style.top = `${50 - clamp(ay, -0.93, 0.93) * 50}%`;
    el.textContent = i + 1;
    box.appendChild(el);
  });
}

function renderDuel() {
  const d = game.duel;
  if (!d) return;
  const h = half(d) || d.schedule[d.schedule.length - 1];
  const cols = Array.from({ length: RULES.INNINGS }, (_, i) => `<th>${i + 1}</th>`).join('');
  if(d.team){
    $('dHead').innerHTML=`<th class="inn">${h.inning+1}회${h.side?'말':'초'} · 5 VS 5</th>${cols}<th>R</th><th>H</th>`;
    $('dRows').innerHTML=TEAM.map((team,i)=>`<tr class="${h.side===i?'now':''}"><td class="who"><i style="background:${team.color}"></i>${team.name}<em>${i===h.side?'공격':'수비'}</em></td>${d.line[i].map(r=>'<td>'+(r??'−')+'</td>').join('')}<td class="r">${d.totals[i].r}</td><td>${d.totals[i].h}</td></tr>`).join('');
  }else {
  $('dHead').innerHTML = `<th class="inn">${h.inning + 1}회 · ${Math.min(d.pa + 1, RULES.MAX_PA)}번째 타석</th>${cols}<th>R</th><th>H</th>`;
  $('dRows').innerHTML = d.order.map((slot) => {
    const p = playerInfo(slot);
    const st = d.stats[slot];
    const tag = slot === h.bat ? '<em class="bat">타석</em>' : slot === h.pit ? '<em>투구</em>' : '';
    const cells = d.line[slot].map((v) => (v == null ? '<td class="dim">-</td>' : `<td>${v}</td>`)).join('');
    return `<tr class="${slot === h.bat ? 'now' : ''}"><td class="who"><i style="background:${p.color}"></i>${p.name}${tag}</td>` +
      `${cells}<td class="r">${st.r}</td><td>${st.h}</td></tr>`;
  }).join('');
  }
  const dots = (sel, n) => document.querySelectorAll(`.bso .${sel} i`).forEach((el, i) => el.classList.toggle('on', i < n));
  dots('b', d.b);
  dots('s', d.s);
  dots('o', d.o);
  ['dB1', 'dB2', 'dB3'].forEach((id, i) => $(id).classList.toggle('on', d.bases[i]));
  $('dMatch').textContent = `${playerInfo(h.bat).name} 타석 · ${playerInfo(h.pit).name} 투구`;
  renderTracker();
}

function drawDuelBoard() {
  const d = game.duel;
  const h = d && half(d);
  if (!h) return;
  const b = playerInfo(h.bat);
  const p = playerInfo(h.pit);
  view.drawBoard({ title: `INNING ${h.inning + 1} · ${p.name} PITCHING`, name: b.name, color: b.color,
    sub: `${d.b}볼 ${d.s}스트라이크 ${d.o}아웃 · ${d.team?d.totals[h.side].r:d.stats[h.bat].r}점` });
}

// ---------- 화면 글자 ----------
let callTimer = null;
function callout(main, sub, kind, ms) {
  const el = $('call');
  el.className = `call ${kind || ''}`;
  $('callMain').textContent = main;
  $('callSub').textContent = sub || '';
  void el.offsetWidth;
  el.classList.add('on');
  clearTimeout(callTimer);
  callTimer = setTimeout(() => el.classList.remove('on'), ms || 1300);
}

function renderBoard() {
  if (game.mode !== 'derby' && game.duel) {
    renderDuel();
    return;
  }
  const b = $('leader');
  b.innerHTML = '';
  for (const slot of game.order) {
    const p = playerInfo(slot);
    const sc = game.scores[slot];
    const row = document.createElement('div');
    row.className = 'row' + (slot === batter() ? ' now' : '');
    row.innerHTML = `<i style="background:${p.color}"></i><span class="n">${p.name}</span>` +
      `<b>${sc.hr}</b><small>${sc.longest ? Math.round(sc.longest) + 'm' : '-'}</small>`;
    b.appendChild(row);
  }
  const sc = game.scores[batter()];
  if (!sc) return;
  $('bHr').textContent = sc.hr;
  $('bLong').textContent = sc.longest ? `${Math.round(sc.longest)}m` : '-';
  const pips = $('pips');
  pips.innerHTML = '';
  for (let i = 0; i < PITCHES_PER_TURN; i++) {
    const m = sc.marks[i];
    const el = document.createElement('i');
    if (m) el.className = m === 'hr' ? 'hr' : 'used';
    pips.appendChild(el);
  }
}

// ---------- 매 프레임 ----------
function ballAt(now) {
  const pt = game.pitch;
  if (!pt || pt.release == null || now < pt.release) return 'hand';
  const u = (now - pt.release) / pt.ms;
  if (u > 1.12) return null;
  if (pt.duel) return pitchPoint(RELEASE, [pt.endX, pt.endY], pt.type, pt.side, u);
  const x = RELEASE[0] + (pt.endX - RELEASE[0]) * u;
  // 직선에 위로 볼록한 성분을 더하면 끝에서 떨어지는 공이 됩니다.
  const y = RELEASE[1] + (pt.endY - RELEASE[1]) * u + pt.type.brk * (u - u * u);
  const z = RELEASE[2] + (0.1 - RELEASE[2]) * u;
  return [x, y, z];
}

function swingT(now) {
  const sw = game.pitch && game.pitch.swing;
  if (!sw || now < sw.shown) return null;
  if (now < sw.anchor) return Math.max(0, 0.5 - (sw.anchor - now) / 360);
  return Math.min(1, 0.5 + (now - sw.anchor) / 700);
}

function pitcherP(now) {
  const pt = game.pitch;
  if (!pt || pt.release == null) return 0;
  const dt = now - pt.release;
  // 투타 대결은 와인드업 길이(pt.wind)가 공마다 다릅니다.
  const w = pt.wind || 1050;
  if (dt < -w) return 0;
  if (dt < 0) return 1 + dt / w;
  return Math.min(1.4, 1 + dt / 900);
}

// 타이밍 링(쉬움은 더비·대결 모두, 보통은 더비만): 공이 지나갈 자리에서 링이 줄어들어 공이 닿는 순간 겹칩니다.
function cueAt(now) {
  const pt = game.pitch;
  if (game.phase !== 'playing' || game.sub !== 'pitch' || !pt || pt.release == null || pt.cross == null) return null;
  if (!assist().ring[game.mode !== 'derby' ? 1 : 0]) return null;
  return { x: pt.endX, y: pt.endY, u: (now - pt.release) / (pt.cross - pt.release) };
}

let lastTeamFrame=0,lastFieldSync=0;
function stepTeam(d,now){
  const dt=Math.min(.12,(now-lastTeamFrame)/1000);
  lastTeamFrame=now;
  if(!game.hit?.landed)moveField(d,dt,now);
  const p=d.play;
  if(p&&!game.hit.landed){
    const held=p.holder;
    const out=fieldStep(d,game.hit,(now-game.hit.t0)/1000,s=>!isBot(s)&&alive(s));
    if(out){
      game.hit.outcome=out;game.hit.fieldDone=true;
      game.hit.caught=out.kind==='out';
      if(out.outSlot||game.hit.caught)sfx.mitt();
    } else if(!held&&p.holder){
      $('live').textContent='';
      sfx.mitt();setStatus(playerInfo(p.holder).name+' 포구 · 송구!',true);
    }else if(p.passed)setStatus((p.passed.base===4?'홈':p.passed.base+'루')+' 송구!');
  }
  if(now-lastFieldSync>115){
    lastFieldSync=now;
    const snap=v=>Math.round(v*10)/10;
    socket.emit('d2c',{event:'field_frame',data:{n:d.n,field:d.field.map(f=>[f.slot,snap(f.x),snap(f.z)]),
      ball:p?.ball?.map(snap),target:p?[snap(p.x),snap(p.z)]:null,holder:p?.holder,pass:p?.passed?.base}});
  }
}
let cutNext = false;
function tick() {
  const now = performance.now();
  let mode = 'lobby';
  let ball = 'hand';
  let hitI = null;
  let landing = null;
  if (game.phase === 'playing') {
    mode = 'pitch';
    if (game.sub === 'idle' && now >= game.waitUntil) {
      if (game.mode !== 'derby') duelNext(now);
      else nextPitch(now);
    } else if (game.sub === 'await') duelAwait(now);
    else if (game.sub === 'pitch') {
      const pt = game.pitch;
      botSwing(pt, now);
      // 스윙이 늦게 도착할 수 있으니(원거리 서버) 스윙이 없거나 너무 빠른 헛스윙이면 예상 지연만큼 더 기다립니다.
      const grace = assist().window * 1000 + 90 + (lagEst[batter()] ?? 300) + 60;
      const decideAt = game.duel?.bunt ? pt.cross : pt.swing && pt.swing.hit ? Math.max(pt.cross, pt.swing.shown) : pt.cross + grace;
      if (!pt.resolved && now >= decideAt) resolvePitch(now);
    } else if (game.sub === 'after' && now >= game.waitUntil) finishPitch(now);
    else if (game.sub === 'hit' && game.hit && game.hit.landed && now - game.hit.landedAt > 2600) finishPitch(now);
    else if (game.sub === 'change' && now >= game.waitUntil) {
      if (game.duel.team?teamNextHalf(game.duel):nextHalf(game.duel)) announceHalf();
      else endDuel();
    }

    if(game.duel?.team && game.phase==='playing')stepTeam(game.duel,now);
    if (game.sub === 'hit' && game.hit) {
      const h = game.hit;
      mode = now - h.t0 > 120 ? 'hit' : 'pitch';
      hitI = Math.min(h.path.length - 1, Math.floor(((now - h.t0) / 1000) * 120 * 1.15));
      const play=game.duel?.play;
      if(play)hitI=Math.min(h.path.length-1,Math.floor((now-h.t0)*.12));
      ball = play?.ball||h.path[hitI];
      if (!h.foul && !h.landed && !play?.passed && !play?.holder) $('live').innerHTML = `${Math.round(Math.hypot(ball[0], ball[2]))}<small>m</small>`;
      if ((play?h.fieldDone:hitI >= h.path.length-1) && !h.landed) {
        h.landed = true;
        h.landedAt = now;
        $('live').textContent = '';
        const p = playerInfo(batter());
        if (game.mode !== 'derby') {
          duelLanded(h);
        } else if (h.homer) {
          callout('HOME RUN', `${Math.round(h.dist)}m`, 'hr', 2600);
          haptic(batter(), 'strong', 1);
          view.fireworks(p.color);
          view.drawBoard({ big: 'HOME RUN', sub: `${p.name} · ${Math.round(h.dist)}m`, color: '#ffd23a' });
          sfx.organ();
        } else {
          callout(h.text, h.foul ? '' : `${Math.round(h.dist)}m`, h.foul ? 'miss' : '', 2000);
        }
        $('stats').classList.add('on');
        $('timing').classList.add('up');
        renderBoard();
        pushState();
      }
      if(play&&!h.homer){
        mode=now-h.t0>105?'field':'pitch';
        if(!h.landed&&!play.holder&&!play.passed)landing=[play.x,play.z];
      }else if (h.landed && !h.foul && !h.homer && !h.caught) landing = [h.path[h.path.length - 1][0], h.path[h.path.length - 1][2]];
    } else {
      ball = ballAt(now);
      $('timing').classList.remove('up');
    }
  }
  const team=game.duel?.team&&game.phase==='playing'?game.duel:null;
  const play=team?.play;
  const routes=play?play.routes.map(r=>{
    let progress=play.age/3.65;
    if(game.hit.homer) progress=4*play.age/Math.max(1,play.flight);
    if(game.hit.landed) {
      const destination=game.hit.caught?0:r.to-r.from;
      progress+=(destination-progress)*clamp((now-game.hit.landedAt)/1600,0,1);
    }
    return runnerCoords(r,progress);
  }):null;
  view.frame(now, {
    team, routes,
    mode,
    pitchP: game.phase === 'playing' ? pitcherP(now) : 0,
    ball,
    swingT: game.phase === 'playing' ? swingT(now) : null,
    hitI,
    landing,
    cue: cueAt(now),
    cut: cutNext
  });
  cutNext = false;
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
audio(); // 대기실에서 녹음을 미리 받도록 컨텍스트를 먼저 만듭니다(소리는 첫 입력 때 켜집니다)

window.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !players.some(p=>p.connected) && bots.length) startGame();
  if (e.code === 'Digit3' || e.code === 'Numpad3') setMode('team');
  // 한글 입력 상태에서도 되도록 e.code 로 봅니다.
  if (e.code === 'Digit1' || e.code === 'Numpad1') setMode('derby');
  if (e.code === 'Digit2' || e.code === 'Numpad2') setMode('duel');
});

// 대기실·경기 끝 화면의 난이도·모드 패널(모드 줄은 큰 모드 카드가 대신하므로 CSS 로 숨김)
settings.mount($('setBox'));
settings.mount($('overSet'), { compact: true });
renderMode();
renderDiff();

const PRELOAD_CHECK = ['ball/bat-crack', 'ball/bat-tick', 'ball/mitt-pop', 'swing/swoosh-heavy', 'crowd/cheer-big', 'crowd/cheer-small', 'crowd/applause-long', 'crowd/aww', 'crowd/murmur-loop', 'ui/fanfare-win', 'ui/pop', 'ui/click', 'ui/whoosh-ui'];
// 시험용: 콘솔에서 상태를 보고 움직일 수 있게 둡니다.
window.__derby = {
  game,
  sfxState: () => ({ state: actx && actx.state, has: samples ? PRELOAD_CHECK.map((n) => [n, samples.has(n)]) : null }),
  flight,
  bots,
  rules: RULES,
  batter,
  setMode,
  settings,
  board,
  assist,
  ASSIST,
  // 난이도별 타구 계산 시험: __derby.batted({ endX: 0, endY: 0.9 }, { err: 0.05, power: 0.7 })
  batted,
  pickPitch,
  tutInfo,
  // 난이도 바꾸기: __derby.setDifficulty('easy')
  setDifficulty: (lv) => settings.set('difficulty', lv, 'display'),
  start: () => startGame()
};
