import { register, t } from '/common/i18n.js';
import { speaker } from '/common/sound-output.js';
// 골프 니어핀 큰 화면: 차례, 타구 계산, 점수. 클럽 움직임은 폰에서 오는 방향을 그대로 씁니다.
import { modal, grit, organ, bell } from '/common/voice.js';
import { createScene, CLUBS } from './scene-round.js';
import { COURSES } from './courses/index.js';
import { recommendClub } from './clubs.js';
import { analyzeSwing, summarize, renderPanel } from './analysis.js';
import { displayMayReceiveFollow, displayShowsFollow } from './follow-through.mjs';
import { nextFarthest, nextTeeOrder, skipHole, rankedScores } from './turn-order.mjs';
import { createSettings, fields } from '/common/settings.js';
import { levelOf, shapeAngle, nominalSwing, WIND_MAX, assistSwingPower, assistPutterSpeed, blendPutterSpeed, boostOf, boostField } from './assist.mjs';
import { mountSoundGate } from './sound-gate.js';
import { createGolfSfx } from './real-sfx.js';

const ROUNDS = 3;
const RD = Math.PI / 180;
const $ = (id) => document.getElementById(id);

await Promise.race([
  Promise.all([document.fonts.load('400 64px Anton'), document.fonts.load('800 64px "Pretendard Variable"')]),
  new Promise((r) => setTimeout(r, 2000))
]).catch(() => {});
// 난이도는 공통 설정 알약으로 고르고, 기본은 쉬움입니다.
let selectedCourse = COURSES[0], hole = selectedCourse.holes[0], difficulty = 'easy';
const settings = createSettings({
  game: 'golf',
  fields: [fields.difficulty({ hints: { easy: '가까운 티 · 약한 바람', normal: '보통 티 · 보통 바람', hard: '먼 티 · 센 바람' } }), boostField()],
  onChange: (v, change) => {
    const was = difficulty;
    difficulty = levelOf(settings.difficulty());
    // 세기 보정만 바뀌면 홀을 다시 그리지 않습니다
    if (!change || change.key === 'difficulty' || difficulty !== was) view.setHole(hole, selectedCourse, difficulty);
    pushState();
  }
});
difficulty = levelOf(settings.difficulty());
const view = createScene($('cv'), hole, selectedCourse, difficulty);
const height=(x,z)=>hole.height(x,z), surface=(x,z)=>hole.surface(x,z), slope=(x,z)=>hole.slope(x,z);
const pinDist=()=>Math.round(hole.distToPin(...game.scores[game.order[game.turn]].pos));
const waterY=(x,z)=>hole.waterLevel(x,z) ?? height(x,z);
for(const c of COURSES){const o=document.createElement('option');o.value=c.id;o.textContent=`${c.name} · ${c.blurb}`;$('courseChoice').appendChild(o)}
$('courseChoice').addEventListener('change', e=>{selectedCourse=COURSES.find(c=>c.id===e.target.value)||COURSES[0];hole=selectedCourse.holes[0];view.setHole(hole,selectedCourse,difficulty)});
settings.mount($('setBox'));

// ---------- 소리 ----------
let actx = null;
let real = null; // 실제 녹음 재생기(못 받은 소리는 아래 합성음이 대신 납니다)
function audio() {
  if (!actx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) {
      actx = new AC();
      real = createGolfSfx(actx);
      real.preload(); // 대기실에서 미리 받아 둡니다(소리가 잠겨 있어도 받아 두기는 됩니다)
    }
  }
  if (actx && actx.state === 'suspended') actx.resume().catch(() => {});
  return actx;
}
// 큰 화면은 폰에서 시작해서 클릭이 없을 수 있으니, 어떤 키·포인터 입력이든 소리를 켭니다.
for (const ev of ['pointerdown', 'keydown', 'touchstart', 'mousedown']) window.addEventListener(ev, audio, { capture: true });
audio();
// 소리가 잠겨 있으면(브라우저 자동재생 정책) 대기실에 작은 안내를 띄웁니다.
mountSoundGate(() => actx, audio, () => game.phase === 'lobby');
function noise(sec, freq, q, gain, attack) {
  const a = actx;
  if (!a || a.state !== 'running') return;
  const len = Math.floor(a.sampleRate * sec);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    const t = i / len;
    d[i] = (Math.random() * 2 - 1) * (attack ? Math.min(1, t / attack) * Math.pow(1 - t, 1.5) : Math.pow(1 - t, 8));
  }
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = q;
  const g = a.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(speaker(a));
  src.start();
}
function tone(freq, sec, gain, type = 'sine') {
  const a = actx;
  if (!a || a.state !== 'running') return;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(gain, a.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + sec);
  o.connect(g).connect(speaker(a));
  o.start();
  o.stop(a.currentTime + sec);
}
const sfx = {
  // 티타늄 드라이버 헤드의 높고 쨍한 '팅'(비조화 배음이 길게 남음)
  strike: (q) => { if (!actx || actx.state !== 'running') return; modal(actx, speaker(actx), [[3150, 1, 0.38], [4720, 0.6, 0.3], [7300, 0.35, 0.2], [1880, 0.4, 0.15]], { gain: 0.12 + q * 0.1 }); grit(actx, speaker(actx), { sec: 0.02, freq: 5000, gain: 0.3 + q * 0.2 }); },
  whoosh: () => noise(0.5, 900, 0.5, 0.25, 0.5),
  land: (surface) => { if (real && real.land(surface)) return; noise(0.08, 300, 1, 0.5, 0); },
  splash: () => { if (real && real.splash()) return; noise(0.7, 600, 0.4, 0.6, 0.05); },
  clap: (n, kind) => { if (real && real.clap(kind)) return; for (let i = 0; i < n; i++) setTimeout(() => noise(0.04, 1500 + Math.random() * 800, 1, 0.25, 0), Math.random() * 1600); },
  cup: () => { if (real && real.cup()) return; if (!actx || actx.state !== 'running') return; [0, 0.1, 0.17].forEach((w, i) => modal(actx, speaker(actx), [[1250 - i * 90, 1, 0.08], [2900, 0.4, 0.05]], { gain: 0.25 - i * 0.06, when: w })); bell(actx, speaker(actx), 1568, { when: 0.35, gain: 0.07, ratio: 4, depth: 1.2 }); }
};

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

// ---------- 연결 ----------
const socket = io({ transports: ['websocket', 'polling'], tryAllTransports: true });
settings.attach(socket);
let players = [];
socket.on('connect', () => {
  let saved = null;
  try { saved = sessionStorage.getItem('pcg-golf-room'); } catch (e) {}
  socket.emit('join', { role: 'display', game: 'golf', room: saved });
});
socket.on('room', async (r) => {
  try { sessionStorage.setItem('pcg-golf-room', r.code); } catch (e) {}
  players = r.players;
  // 서버가 다시 떠서 방이 새로 만들어졌으면 진행 중이던 경기는 이어 갈 수 없으니 대기실로 돌아갑니다.
  if (r.fresh && game.phase !== 'lobby') backToLobby('서버가 다시 시작돼서 대기실로 돌아왔어요');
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
  players = p.players;
  // 판 중간에 들어온 폰은 순서 뒤에 붙입니다(다른 사람 점수는 그대로).
  if (game.phase === 'playing') for (const pl of players) {
    if (!pl.connected || game.order.includes(pl.slot)) continue;
    addToOrder(pl.slot);
    joinToast(() => playerInfo(pl.slot).name);
  }
  renderPlayers();
  if (game.phase === 'playing') $('bName').textContent = playerInfo(game.order[game.turn]).name;
  pushState();
});
socket.on('display_replaced', () => $('replaced').classList.remove('hidden'));
socket.on('start_game', () => startGame());
socket.on('cancel', (d) => {
  if (!isTurn(d.slot) || (game.sub !== 'aim' && game.sub !== 'swing')) return;
  game.sub = 'aim';
  game.activity = performance.now();
  view.resetSwing();
  view.setAim(game.aim, pinDist());
  prompt(`${playerInfo(d.slot).name} 차례`, '');
  pushState();
});
socket.on('aim', (d) => {
  if (!isTurn(d.slot) || game.sub !== 'aim') return;
  game.activity = performance.now();
  game.aim = Math.max(-25, Math.min(25, Number(d.yaw) || 0));
  view.setAim(game.aim, pinDist());
  renderShotInfo();
});
socket.on('club', (d) => {
  if (!isTurn(d.slot) || !CLUBS[d.club]) return;
  game.club = d.club;
  view.setGolfer(playerInfo(d.slot).color, game.club);
  renderShotInfo();
});
socket.on('address', (d) => {
  if (d.fake) return;
  if (!isTurn(d.slot) || (game.sub !== 'aim' && game.sub !== 'swing')) return;
  if (CLUBS[d.club] && d.club !== game.club) {
    game.club = d.club;
    view.setGolfer(playerInfo(d.slot).color, game.club);
  }
  if (typeof d.aim === 'number') {
    game.aim = d.aim;
    view.setAim(game.aim, pinDist());
  }
  view.address(d.shaft0 || [0.55, -0.83, 0]);
  game.sub = 'swing';
  game.activity = performance.now();
  pushState();
  prompt('스윙!', '');
  renderShotInfo();
});
socket.on('pose', (d) => {
  const follow = displayMayReceiveFollow(game.sub, game.flight, performance.now());
  if (!isTurn(d.slot) || (game.sub !== 'swing' && !follow) || !Array.isArray(d.s) || !Array.isArray(d.fc)) return;
  game.activity = performance.now(); // 스윙 화면에서 폰이 움직이고 있으면 자리를 비운 것이 아닙니다
  view.pose(d.s, d.fc);
});
let lastAnalysis=null,analysisPanel=null,analysisShot=-1;
// 스윙 분석은 공이 멈추면 바로 띄우고, 다음 사람 차례가 되면 닫습니다(버튼으로 다시 볼 수 있음).
function openAnalysis(){if(!lastAnalysis)return;const dlg=$('analysisDialog');if(!dlg.open)dlg.showModal();if(analysisPanel)analysisPanel.dispose();analysisPanel=renderPanel($('analysisPanel'),lastAnalysis,[],{player:playerInfo(game.lastSlot||game.order[game.turn])});}
function closeAnalysis(){const dlg=$('analysisDialog');if(dlg.open)dlg.close();}
const ANALYSIS_MS = 9000; // 분석을 띄웠을 때 다음 차례까지 기다리는 시간
$('showAnalysis').addEventListener('click',openAnalysis);
$('closeAnalysis').addEventListener('click',()=>$('analysisDialog').close());
$('analysisDialog').addEventListener('close',()=>{if(analysisPanel)analysisPanel.dispose();analysisPanel=null;});
socket.on('swing_data', (d) => {
  if(!isTurn(d.slot) || !d.samples?.length) return;
  try {const analysis=analyzeSwing(d,{club:game.club,impact:game.flight?.shot});lastAnalysis=analysis;analysisShot=game.shot;$('showAnalysis').hidden=false;if(game.sub==='result'){openAnalysis();game.waitUntil=Math.max(game.waitUntil,performance.now()+ANALYSIS_MS-2000);}socket.emit('d2c',{event:'analysis',slot:d.slot,data:{summary:summarize(analysis),score:analysis.score,tips:analysis.tips}});}
  catch(e){console.warn('스윙 분석을 표시하지 못했습니다',e)}
});
socket.on('impact', (d) => {
  if (d.auto || d.fake || !Number.isFinite(d.speed) || d.speed <= 0) return;
  if (!isTurn(d.slot) || game.sub !== 'swing') return;
  hitShot(d);
});

function playerInfo(slot) {
  return players.find((p) => p.slot === slot) || { slot, name: `${slot}P`, color: '#8a96a8', connected: false };
}
function isTurn(slot) {
  return game.phase === 'playing' && slot === game.order[game.turn];
}

function renderPlayers() {
  const box = $('slots');
  box.innerHTML = '';
  for (let s = 1; s <= 4; s++) {
    const p = players.find((x) => x.slot === s);
    const el = document.createElement('div');
    el.className = 'slot' + (p ? ' on' : '') + (p && !p.connected ? ' away' : '');
    if (p) {
      el.style.setProperty('--c', p.color);
      el.innerHTML = `<b>${p.name}</b>`;
    } else {
      el.textContent = `${s}P 비어 있음`;
    }
    box.appendChild(el);
  }
  renderBoard();
}

// ---------- 경기 ----------
const game = {
  phase: 'lobby',
  order: [],
  turn: 0,
  round: 1,
  scores: {},
  sub: 'idle',
  aim: 0,
  club: '7i',
  wind: { x: 0, z: 0 },
  shot: 0,
  flight: null,
  waitUntil: 0
};

function addToOrder(slot, joinedRound = game.phase === 'playing' ? game.round : 1) {
  if (game.order.includes(slot)) return;
  game.order.push(slot);
  const tee=hole.teeByDifficulty[difficulty];
  game.scores[slot] = { best: null, shots: [], strokes: 0, total: 0, joinedRound, pos:[tee.x,tee.z], holed:false };
}

function pushState() {
  const scores = {};
  for (const [s, v] of Object.entries(game.scores)) scores[s] = { best: v.best, joinedRound: v.joinedRound };
  socket.emit('d2c', {
    event: 'game_state',
    data: {
      phase: game.phase, sub: game.sub, turn: game.phase === 'playing' ? game.order[game.turn] : null,
      round: game.round, rounds: ROUNDS, pin: game.phase === 'playing' ? pinDist() : null, scores, shot: game.shot, lastSlot: game.lastSlot, club: game.club, difficulty
    }
  });
}

function newWind() {
  const speed = Math.random() * WIND_MAX[difficulty]; // m/s, 난이도가 낮을수록 약한 바람
  const dir = Math.random() * Math.PI * 2;
  game.wind = { x: Math.sin(dir) * speed, z: Math.cos(dir) * speed, speed, dir };
  const kmh = Math.round(speed * 3.6);
  // 화살표 0도 = 그린 쪽(위). 세계 +x 가 화면 왼쪽이라 부호를 뒤집습니다.
  $('windArrow').style.transform = `rotate(${(-dir / RD).toFixed(0)}deg)`;
  $('windV').textContent = kmh ? `${kmh}` : '0';
}

function startGame() {
  if (game.phase === 'playing') return;
  const connected = players.filter((p) => p.connected).map((p) => p.slot);
  if (!connected.length) {
    callout('폰을 먼저 연결해 주세요', '', 'miss', 2200);
    return;
  }
  audio();
  if(hole!==selectedCourse.holes[0]){hole=selectedCourse.holes[0];view.setHole(hole,selectedCourse,difficulty);}
  settings.lock(true);
  game.phase = 'playing';
  game.order = [];
  game.scores = {};
  connected.forEach((slot) => addToOrder(slot, 1));
  game.turn = 0;
  game.round = 1;
  game.shot = 0;
  $('lobby').classList.add('hidden');
  $('over').classList.add('hidden');
  $('hud').classList.remove('hidden');
  $('join').classList.remove('hidden');
  view.setMarkers([]);
  newWind();
  cutNext = true;
  beginTurn();
}

function beginTurn() {
  const slot = game.order[game.turn];
  const p = playerInfo(slot);
  document.documentElement.style.setProperty('--c', p.color);
  game.sub = 'aim';
  game.aim = 0;
  closeAnalysis();
  const score=game.scores[slot];
  game.club = recommendClub(hole.distToPin(...score.pos), {onGreen:hole.inGreen(...score.pos),tee:score.strokes===0}).toLowerCase();
  game.flight = null;
  game.shot += 1;
  game.activity = performance.now();
  game.awaySince = null;
  view.setBall(...score.pos);
  view.resetSwing();
  view.setGolfer(p.color, game.club);
  view.setAim(0, pinDist());
  view.setTrail(null);
  $('shotPanel').classList.remove('on');
  $('pinTag').classList.remove('on');
  $('bName').textContent = p.name;
  $('bRound').textContent = `${selectedCourse.name} ${game.round}홀 · PAR ${hole.par} · ${score.strokes+1}타`;
  $('bPin').textContent = pinDist();
  renderShotInfo();
  callout(p.name, '', 'player', 2200);
  prompt(`${p.name} 차례`, '');
  cutNext = true;
  pushState();
  renderBoard();
}

function nextTurn() {
  const slot = nextFarthest(game.order, game.scores, hole.distToPin);
  if (slot !== null) { game.turn = game.order.indexOf(slot); beginTurn(); return; }
  if(game.round>=ROUNDS){endGame();return;}
  game.order = nextTeeOrder(game.order, game.scores);
  game.round++;hole=selectedCourse.holes[game.round-1];view.setHole(hole,selectedCourse,difficulty);
  for(const slot of game.order){const sc=game.scores[slot],t=hole.teeByDifficulty[difficulty];sc.pos=[t.x,t.z];sc.strokes=0;sc.holed=false;sc.shots=[];}
  game.turn=0;newWind();beginTurn();
}

function backToLobby(why) {
  settings.lock(false);
  game.phase = 'lobby';
  game.sub = 'idle';
  game.order = [];
  game.scores = {};
  view.setTrail(null);
  view.setMarkers([]);
  $('hud').classList.add('hidden');
  $('join').classList.add('hidden');
  $('shotPanel').classList.remove('on');
  $('pinTag').classList.remove('on');
  $('over').classList.add('hidden');
  $('lobby').classList.remove('hidden');
  prompt('', '');
  if (why) callout(why, '', 'miss', 2600);
  renderPlayers();
  pushState();
}

// 차례인 사람이 사라졌거나 너무 오래 아무것도 안 하면 다음 사람으로 넘깁니다.
function watchTurn(now) {
  if (game.phase !== 'playing' || (game.sub !== 'aim' && game.sub !== 'swing')) return;
  const slot = game.order[game.turn];
  const p = players.find((x) => x.slot === slot);
  if (!players.some((x) => x.connected)) {
    if (!game.allGoneSince) game.allGoneSince = now;
    if (now - game.allGoneSince > 20000) backToLobby('모든 폰의 연결이 끊겨 대기실로 돌아왔어요');
    return;
  }
  game.allGoneSince = null;
  if (!p || !p.connected) {
    if (!game.awaySince) {
      game.awaySince = now;
      prompt(`${playerInfo(slot).name} 연결을 기다려요`, '');
    }
    if (now - game.awaySince > 15000) {
      skipHole(game.scores[slot], hole.par);
      callout(`${playerInfo(slot).name} 건너뜀`, '연결이 끊겼어요', 'miss', 1800);
      nextTurn();
    }
    return;
  }
  if (game.awaySince) {
    game.awaySince = null;
    prompt(`${playerInfo(slot).name} 차례`, '');
  }
  if (now - game.activity > 120000) {
    skipHole(game.scores[slot], hole.par);
    callout(`${playerInfo(slot).name} 건너뜀`, '', 'miss', 1800);
    nextTurn();
  }
}

function endGame() {
  settings.lock(false);
  game.phase = 'over';
  game.sub = 'idle';
  $('hud').classList.add('hidden');
  $('join').classList.add('hidden');
  $('shotPanel').classList.remove('on');
  $('pinTag').classList.remove('on');
  prompt('', '');
  const ranked = rankedScores(game.order, game.scores);
  const box = $('podium');
  box.innerHTML = '';
  ranked.forEach((slot, i) => {
    const p = playerInfo(slot);
    const sc = game.scores[slot];
    const el = document.createElement('div');
    el.className = 'r';
    el.style.setProperty('--c', p.color);
    el.style.animationDelay = `${0.15 + i * 0.12}s`;
    const partial = sc.joinedRound > 1;
    el.innerHTML = `<span class="rank">${partial ? '—' : i + 1}</span><span class="who">${p.name}${partial ? ` · ${sc.joinedRound}홀부터 참가` : ''}</span>` +
      `<span class="num"><b>${sc.total}</b><span>${partial ? '참가 홀 타수' : '총 타수'}</span></span>`;
    box.appendChild(el);
  });
  $('over').classList.remove('hidden');
  sfx.clap(30, 'end');
  pushState();
}

// ---------- 타구 ----------
function surfaceInfo(s) {
  return {
    green: { bounce: 0.22, keep: 0.5, roll: 0.549 },
    fringe: { bounce: 0.25, keep: 0.45, roll: 1.4 },
    fairway: { bounce: 0.3, keep: 0.55, roll: 1.6 },
    tee: { bounce: 0.3, keep: 0.55, roll: 1.6 },
    rough: { bounce: 0.18, keep: 0.3, roll: 4.2 },
    trees: { bounce: 0.15, keep: 0.2, roll: 6 },
    deep: { bounce: 0.15, keep: 0.2, roll: 6 }, waste: { bounce: 0.1, keep: 0.2, roll: 10 }, path: { bounce: .4, keep: .7, roll: 1 }, ob: { bounce: 0, keep: 0, roll: 99 },
    bunker: { bounce: 0.05, keep: 0.05, roll: 20 },
    water: { bounce: 0, keep: 0, roll: 99 }
  }[s] || { bounce: .2, keep: .4, roll: 3 };
}

// 공 궤적: 공기 저항 + 백스핀 양력 + 사이드스핀 휨 + 바람, 땅에 닿으면 튀고 구릅니다.
function simulate(shot) {
  const loft = CLUBS[shot.club].loft;
  const putting = shot.club === 'pt';
  const clubSpeed = putting ? Math.max(.25, Math.min(4.4, shot.speed * RD * .9)) : Math.min(55, Math.max(4, shot.speed * RD * CLUBS[shot.club].lengthM * 1.65));
  const q = Math.max(0.55, Math.min(1, 1 - Math.max(0, shot.miss - 8) / 40));
  const ballSpeed = clubSpeed * CLUBS[shot.club].smash * (putting ? 1.2 : 1) * (0.85 + 0.15 * q);
  const launch = putting ? 0 : loft * 0.72 * (0.94 + Math.random() * 0.12) + (1 - q) * (Math.random() - 0.5) * 12;
  const face = Math.max(-25, Math.min(25, shot.face));
  const path = Math.max(-25, Math.min(25, shot.path));
  const start = shot.aim + 0.8 * face + 0.2 * path; // + 는 오른쪽
  const side = 0.16 * (face - path) * (ballSpeed / 50); // m/s², + 는 오른쪽으로 휨
  const origin=game.scores[game.order[game.turn]].pos, target=hole.aimFrom(...origin);
  const psi = start * RD - Math.atan2(target.x-origin[0],target.z-origin[1]);
  const fwd = [-Math.sin(psi), Math.cos(psi)];
  const right = [-Math.cos(psi), -Math.sin(psi)];
  let x = origin[0];
  let y = height(...origin) + .0214;
  let z = origin[1];
  let vx = fwd[0] * ballSpeed * Math.cos(launch * RD);
  let vz = fwd[1] * ballSpeed * Math.cos(launch * RD);
  let vy = ballSpeed * Math.sin(launch * RD);
  const kd = 0.0045;
  const cl = 0.0028 * (0.7 + loft / 80);
  const dt = 1 / 120;
  const pts = [[x, y, z]];
  let carry = null;
  let landedOn = null;
  let bounces = 0;
  let airborne = !putting;
  let holed = false;
  let t = 0;
  for (; t < 20; t += dt) {
    if (airborne) {
      const rx = vx - game.wind.x;
      const rz = vz - game.wind.z;
      const s = Math.hypot(rx, vy, rz);
      const h = Math.hypot(rx, rz) || 1;
      const lift = bounces ? 0 : cl * s * s;
      vx += (-kd * s * rx + (bounces ? 0 : side * right[0]) - lift * (vy / s) * (rx / h)) * dt;
      vz += (-kd * s * rz + (bounces ? 0 : side * right[1]) - lift * (vy / s) * (rz / h)) * dt;
      vy += (-9.8 - kd * s * vy + lift * (h / s)) * dt;
      x += vx * dt;
      y += vy * dt;
      z += vz * dt;
      const gh = height(x, z);
      if (y <= gh + 0.0214 && vy < 0) {
        const s0 = surface(x, z);
        if (carry == null) {
          carry = Math.hypot(x-origin[0], z-origin[1]);
          landedOn = s0;
        }
        if (s0 === 'water' && y < waterY(x,z) + 0.3) {
          pts.push([x, waterY(x,z), z]);
          return { pts, carry, landedOn: 'water', rest: [x, z], surface: 'water', clubSpeed, ballSpeed, launch, face, path, holed };
        }
        const info = surfaceInfo(s0);
        const spin = Math.max(0, (loft - 20) / 60); // 짧은 클럽일수록 덜 굴러감
        y = gh + 0.0214;
        vy = -vy * info.bounce;
        vx *= info.keep * (1 - spin * (bounces ? 0.2 : 0.6));
        vz *= info.keep * (1 - spin * (bounces ? 0.2 : 0.6));
        bounces += 1;
        if (vy < 0.6 || bounces > 4) airborne = false;
      }
    } else {
      // 굴러가기: 마찰 + 경사
      const s0 = surface(x, z);
      const info = surfaceInfo(s0);
      if (s0 === 'water') {
        pts.push([x, waterY(x,z), z]);
        return { pts, carry, landedOn, rest: [x, z], surface: 'water', clubSpeed, ballSpeed, launch, face, path, holed };
      }
      const sp = Math.hypot(vx, vz);
      const [gx, gz] = slope(x, z);
      vx += -9.8 * gx * 0.6 * dt;
      vz += -9.8 * gz * 0.6 * dt;
      const dec = info.roll * dt;
      if (sp <= dec) {
        vx = 0;
        vz = 0;
      } else {
        vx -= (vx / sp) * dec;
        vz -= (vz / sp) * dec;
      }
      x += vx * dt;
      z += vz * dt;
      y = height(x, z) + 0.0214;
      // 컵에 들어가기
      if (Math.hypot(x - hole.pin.x, z - hole.pin.z) < 0.12 && sp < 1.8) {
        holed = true;
        x = hole.pin.x;
        z = hole.pin.z;
        y = hole.pinHeight() - 0.05;
        pts.push([x, y, z]);
        break;
      }
      if (Math.hypot(vx, vz) < 0.02) break;
    }
    pts.push([x, y, z]);
    if (x < hole.bounds.x0 || x > hole.bounds.x1 || z < hole.bounds.z0 || z > hole.bounds.z1 || surface(x,z) === 'ob') {
      return { pts, carry, landedOn, rest: [x, z], surface: 'ob', clubSpeed, ballSpeed, launch, face, path, holed };
    }
  }
  return { pts, carry: carry || Math.hypot(x-origin[0], z-origin[1]), landedOn, rest: [x, z], surface: surface(x, z), clubSpeed, ballSpeed, launch, face, path, holed };
}

// 퍼터의 이상적인 세기(도/초): 핀까지 거리 + 40cm 를 평지에서 굴러가는 속도(simulate 의 퍼터 공식을 거꾸로 계산)
function idealPuttSwing() {
  const pos = game.scores[game.order[game.turn]].pos;
  const ball = Math.sqrt(2 * 0.549 * (hole.distToPin(...pos) + 0.4));
  // simulate 가 퍼터 스피드를 4.4m/s 로 자르므로 그 위는 의미가 없습니다(멀리서 퍼터로 칠 때 보정이 끝없이 커지지 않게).
  return Math.min(ball / 1.2, 4.4) / (RD * 0.9);
}
// 보정: 약한 스윙은 '세기 보정' 설정만큼 끌어올리고(난이도와 따로), 손목 흔들림(페이스·궤도)은 난이도만큼 작게 반영합니다.
// 퍼터는 자이로 속도와 백스트로크 각도(back)를 섞어 세기를 정합니다. back 이 없는 예전 폰은 자이로 그대로.
function assistShot(d, club) {
  const putter = club === 'pt';
  const level = difficulty;
  const boost = boostOf(settings.get('boost'));
  const nominal = putter ? idealPuttSwing() : nominalSwing(CLUBS[club]);
  const speed = putter
    ? assistPutterSpeed(blendPutterSpeed(d.speed, d.back), nominal, level, boost)
    : assistSwingPower(d.speed, nominal, d.back, boost);
  const face = Number(d.face) || 0;
  const path = Number(d.path) || 0;
  // 시뮬레이터는 0.8·0.2·0.16 계수를 쓰므로 배율만 미리 곱해 넘기고, 화면에 보이는 값은 원래 값으로 되돌립니다.
  return { shown: { face, path }, speed, face: shapeAngle(face, level), path: shapeAngle(path, level) };
}

function hitShot(d) {
  const club = CLUBS[d.club] ? d.club : game.club;
  const a = assistShot(d, club);
  const shot = {
    speed: a.speed,
    face: a.face,
    path: a.path,
    miss: Math.max(0, Number(d.miss) || 0),
    club,
    aim: game.aim
  };
  const r = simulate(shot);
  r.face = a.shown.face; // 칩에는 실제로 잰 페이스·궤도를 보여 줍니다
  r.path = a.shown.path;
  game.sub = 'flight';
  game.flight = { ...r, t0: performance.now(), shot, done: false };
  pushState();
  const p = playerInfo(game.order[game.turn]);
  view.setTrail(r.pts, p.color);
  // 휘두르는 소리 → 타구 순서의 녹음. 못 받은 쪽만 예전 합성음으로 대신합니다.
  const played = real ? real.shot(Math.min(1, r.clubSpeed / 40), (CLUBS[club] || {}).kind) : {};
  if (!played.strike) sfx.strike(Math.min(1, r.clubSpeed / 40));
  if (!played.whoosh) setTimeout(sfx.whoosh, 80);
  prompt('', '');
  // 타구 정보
  const kmh = (v) => `${Math.round(v * 3.6)}`;
  $('sClub').textContent = kmh(r.clubSpeed);
  $('sBall').textContent = kmh(r.ballSpeed);
  $('sLaunch').textContent = `${r.launch.toFixed(1)}°`;
  $('sFace').textContent = faceText(r.face);
  $('sPath').textContent = pathText(r.path);
  $('sCarry').textContent = '-';
  $('shotPanel').classList.add('on');
  cutNext = false;
}

const faceText = (f) => (Math.abs(f) < 1 ? '스퀘어' : f > 0 ? `열림 ${f.toFixed(1)}°` : `닫힘 ${(-f).toFixed(1)}°`);
const pathText = (p) => (Math.abs(p) < 1 ? '스퀘어' : p > 0 ? `인-아웃 ${p.toFixed(1)}°` : `아웃-인 ${(-p).toFixed(1)}°`);

function finishShot(now) {
  const f = game.flight;
  f.done = true;
  const slot = game.order[game.turn];
  const p = playerInfo(slot);
  const sc = game.scores[slot];
  const dist = hole.distToPin(...f.rest);
  let title;
  let note = '';
  let kind = '';
  let counted = null;
  sc.strokes++; sc.total++;
  if (f.holed) {
    sc.holed=true;
    title = sc.strokes===1 ? 'HOLE IN ONE' : '홀인!';
    kind = 'hr';
    counted = 0;
    sfx.cup();
    sfx.clap(60, sc.strokes === 1 ? 'hio' : 'hole');
  } else if (f.surface === 'water') {
    sc.strokes++;sc.total++;
    title = '물에 빠졌어요 · 1벌타';
    kind = 'miss';
    sfx.splash();
  } else if (f.surface === 'ob') {
    sc.strokes++;sc.total++;
    title = 'OB · 1벌타';
    note = '코스 밖으로 나갔어요';
    kind = 'miss';
  } else {
    counted = dist;
    if (f.surface === 'green') {
      title = dist < 3 ? 'NICE SHOT' : '온 그린';
      kind = dist < 3 ? 'hr' : '';
      if (real) real.land('green'); // 그린에 떨어져 튀는 소리(녹음만 있고 합성음은 없음)
      sfx.clap(dist < 3 ? 40 : 18, dist < 3 ? 'near' : 'green');
    } else {
      title = { fringe: '그린 프린지', fairway: '페어웨이', rough: '러프', bunker: '벙커', trees: '숲', tee: '티 근처' }[f.surface] || '';
      kind = '';
      sfx.land(f.surface);
    }
    note = `핀까지 ${dist.toFixed(1)}m`;
  }
  if(counted != null && !f.holed) sc.pos=[...f.rest];
  if(sc.strokes>=hole.par+5&&!sc.holed){sc.holed=true;note='최대 타수 · 다음 차례';}
  if (counted != null && (sc.best == null || counted < sc.best)) sc.best = counted;
  sc.shots.push({ dist: counted, rest: f.rest });
  game.lastSlot = slot;
  $('sCarry').textContent = f.carry ? `${Math.round(f.carry)}m` : '-';
  callout(title, note, kind, 2800);
  socket.emit('d2c', {
    event: 'result',
    slot,
    data: {
      title,
      note,
      great: f.holed || (counted != null && counted < 3),
      chips: [['캐리', f.carry ? `${Math.round(f.carry)}m` : '-'], ['클럽 스피드', `${Math.round(f.clubSpeed * 3.6)}km/h`], ['페이스', faceText(f.face)]]
    }
  });
  // 공이 멈춘 자리 표시
  const marks = [];
  for (const s of game.order) {
    const best = game.scores[s].shots.filter((x) => x.dist != null).at(-1);
    if (best) marks.push({ x: best.rest[0], z: best.rest[1], color: playerInfo(s).color });
  }
  view.setMarkers(marks);
  if (counted != null) {
    $('pinTag').textContent = f.holed ? (sc.strokes===1?'홀인원!':'홀인!') : `${dist.toFixed(1)}m`;
    $('pinTag').classList.add('on');
  }
  game.sub = 'result';
  game.waitUntil = now + 4200;
  if (lastAnalysis && analysisShot === game.shot) { openAnalysis(); game.waitUntil = now + ANALYSIS_MS; }
  renderBoard();
  pushState();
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
  callTimer = setTimeout(() => el.classList.remove('on'), ms || 1500);
}
function prompt(main, sub) {
  $('promptT').textContent = main;
  $('promptB').textContent = sub;
  $('prompt').classList.toggle('on', Boolean(main));
}
function renderShotInfo() {
  $('bClub').textContent = CLUBS[game.club].name;
  $('bAim').textContent = Math.abs(game.aim) < 0.5 ? '핀 방향' : game.aim > 0 ? `오른쪽 ${game.aim.toFixed(1)}°` : `왼쪽 ${(-game.aim).toFixed(1)}°`;
}
function renderBoard() {
  const b = $('leader');
  b.innerHTML = '';
  const rows = rankedScores(game.order, game.scores);
  for (const slot of rows) {
    const p = playerInfo(slot);
    const sc = game.scores[slot];
    const row = document.createElement('div');
    row.className = 'row' + (slot === game.order[game.turn] ? ' now' : '');
    row.innerHTML = `<i style="background:${p.color}"></i><span class="n">${p.name}${sc.joinedRound > 1 ? ` (${sc.joinedRound}홀부터)` : ''}</span>` +
      `<b>${sc.total}</b><small>타</small>`;
    b.appendChild(row);
  }
}

// ---------- 매 프레임 ----------
let cutNext = false;
function tick() {
  const now = performance.now();
  watchTurn(now);
  let mode = 'lobby';
  let ball = null;
  let trailI = null;
  if (game.phase === 'playing') {
    mode = game.sub === 'aim' ? 'aim' : 'swing';
    if (game.sub === 'flight' && game.flight) {
      const f = game.flight;
      const i = Math.min(f.pts.length - 1, Math.floor(((now - f.t0) / 1000) * 120 * 1.25));
      ball = f.pts[i];
      trailI = i;
      const inAir = ball[1] > height(ball[0], ball[2]) + 0.3;
      mode = displayShowsFollow(f, now) ? 'swing' : inAir || ball[2] < 60 ? 'flight' : 'land';
      if (!displayShowsFollow(f, now)) $('live').innerHTML = `${Math.round(Math.hypot(ball[0]-game.scores[game.order[game.turn]].pos[0], ball[2]-game.scores[game.order[game.turn]].pos[1]))}<small>m</small>`;
      if (i >= f.pts.length - 1 && !f.done) {
        $('live').textContent = '';
        finishShot(now);
      }
    } else if (game.sub === 'result' && game.flight) {
      const f = game.flight;
      ball = f.pts[f.pts.length - 1];
      mode = displayShowsFollow(f, now) ? 'swing' : 'land';
      const pt = view.project(ball[0], ball[1] + 0.8, ball[2]);
      const tag = $('pinTag');
      tag.style.left = `${pt.x}px`;
      tag.style.top = `${pt.y}px`;
      if (now >= game.waitUntil) {
        $('pinTag').classList.remove('on');
        nextTurn();
      }
    }
  } else if (game.phase === 'over') {
    mode = 'green';
  }
  document.body.classList.toggle('swing-view', mode === 'swing');
  view.frame(now, { mode, ball, trailI, cut: cutNext, waggle: game.phase !== 'playing' || game.sub === 'aim' });
  cutNext = false;
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

window.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') startGame();
});

// 시험용: 콘솔에서 특정 스윙 각도의 자세를 세워 볼 수 있습니다.
function debugSwing(phiDeg) {
  const n = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
  const s0 = n([0.55, -0.83, 0.02]);
  const at = (phi) => n([s0[0] * Math.cos(phi * RD), s0[1] * Math.cos(phi * RD), s0[2] * Math.cos(phi * RD) + Math.sin(phi * RD)]);
  view.address(s0);
  const step = phiDeg < 0 ? -5 : 5;
  for (let a = 0; Math.abs(a) <= Math.abs(phiDeg); a += step) view.pose(at(a), [0, 0, 1]);
  game.sub = 'swing';
}
window.__golf = { game, simulate, view, debugSwing, get real(){ return real; }, get hole(){ return hole; } };
