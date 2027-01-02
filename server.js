const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const joinUrl = require('./join-url').createJoinUrl();

const PORT = process.env.PORT || process.argv[2] || 3000;
const MAX_PLAYERS = 4; // 기본 인원. 종목에 max 가 있으면 그 값(총게임은 10명)
const maxOf = (room) => (room && GAMES[room.game] && GAMES[room.game].max) || MAX_PLAYERS;
// 폰이 잠깐 끊겨도(새로고침, 화면 꺼짐) 같은 자리로 돌아올 수 있게 자리를 잡아 둡니다.
const RESERVE_MS = Number(process.env.RESERVE_MS || 15000);
// 큰 화면이 사라진 방은 이 시간 뒤에 지웁니다. 화면을 새로고침해도 같은 방으로 돌아올 수 있습니다.
const ROOM_TTL_MS = Number(process.env.ROOM_TTL_MS || 10 * 60 * 1000);

// 종목별로 오가는 이벤트 목록. 새 종목은 여기에 추가합니다.
// volatile 은 자주 흘려보내는 값이라 밀리면 버려도 되는 이벤트입니다(최신 값만 의미가 있음).
// play 는 폰이 여는 컨트롤러 주소입니다.
const GAMES = {
  baseball: {
    title: '홈런 더비',
    play: '/play/',
    max: 10,
    fromController: ['swing', 'start_game', 'ready', 'throw', 'mode', 'field_move', 'field_pass', 'steal', 'bunt'],
    fromDisplay: ['game_state', 'turn', 'pitch', 'result', 'role', 'field_frame'],
    volatile: ['field_move'],
    volatileDisplay: ['field_frame']
  },
  basketball: {
    title: '농구',
    play: '/play/basketball/',
    max: 10,
    fromController: ['move','stop','pass','shoot','sprint','defend','pick','calibrate','start_game','unready'],
    fromDisplay: ['game_state','result'],
    volatile: ['move']
  },
  claw: {
    title: '인형 뽑기',
    play: '/play/claw/',
    max: 14,
    fromController: ['move','stop','drop','start_game','unready'],
    fromDisplay: ['game_state','prizes','cue'],
    volatile: ['move'],
    volatileDisplay: ['prizes']
  },
  // 골프: 니어핀·퍼팅·홀 플레이(티샷→어프로치→퍼팅)를 한 종목으로 합쳤습니다. 퍼팅 스트로크와 스윙 분석용 이벤트도 받습니다.
  golf: {
    title: '골프',
    play: '/play/golf/',
    fromController: ['pose', 'aim', 'club', 'address', 'impact', 'stroke', 'swing_data', 'mode', 'course', 'nav', 'pick', 'start_game', 'cancel'],
    fromDisplay: ['game_state', 'result', 'calibrated', 'turn', 'cue', 'analysis', 'picker'],
    volatile: ['pose', 'aim']
  },
  pingpong: {
    title: '탁구',
    play: '/play/pingpong/',
    // 탁구대 하나에 A팀·B팀이 나눠 서서 칩니다. 한쪽에 라켓 4개까지라 8명까지 받습니다.
    max: 8,
    fromController: ['pose', 'swing', 'calibrate', 'start_game'],
    fromDisplay: ['game_state', 'cue', 'result'],
    volatile: ['pose']
  },
  saber: {
    title: '광선검',
    play: '/play/saber/',
    max: 10, // 1~4명은 화면 분할, 5~10명은 한 공간(public/saber/arena.js)
    fromController: ['pose', 'swing', 'calibrate', 'start_game'],
    fromDisplay: ['game_state', 'cue', 'result', 'hit'],
    volatile: ['pose']
  },
  fishing: {
    title: '배스 낚시',
    play: '/play/fishing/',
    max: 30, // 물가를 따라 자리를 늘려 30명까지 함께 낚습니다.
    fromController: ['pose', 'cast', 'hookset', 'reel', 'calibrate'],
    fromDisplay: ['game_state', 'bite', 'tension', 'result', 'cue'],
    volatile: ['pose', 'reel']
  },
  tennis: {
    title: '테니스',
    play: '/play/tennis/',
    max: 4, // 복식 2:2 가 끝. game.js 는 1~4P 자리만 그린다(기본값이 바뀌어도 4명 유지)
    fromController: ['pose', 'swing', 'calibrate', 'start_game'],
    fromDisplay: ['game_state', 'cue', 'result'],
    volatile: ['pose']
  },
  airhockey: {
    title: '에어하키',
    play: '/play/airhockey/',
    max: 10, // 3명부터 정N각형 판(10명이면 십각형), public/airhockey/polytable.js
    fromController: ['move', 'start_game'],
    fromDisplay: ['game_state', 'goal', 'hit'],
    volatile: ['move']
  },
  seoul: {
    title: '광화문 배틀로얄', play: '/play/seoul/', max: 50, gate: false,
    fromController: [], fromDisplay: [], volatile: []
  },
  kart: {
    title: '카트 게임',
    play: '/play/kart/',
    max: 9, // 사람마다 화면 칸이 하나라 3x3 분할까지(9명)
    fromController: ['drive', 'camera', 'kart_setup', 'use_item', 'calibrate', 'start_game'],
    fromDisplay: ['game_state', 'cue', 'result'],
    volatile: ['drive']
  },
  gun: {
    title: '좀비 건 아케이드',
    play: '/play/gun/',
    max: 10,
    fromController: ['aim', 'shoot', 'reload', 'calibrate', 'start_game'],
    fromDisplay: ['game_state', 'cue', 'result', 'hit'],
    volatile: ['aim']
  },
  putting: {
    title: '퍼팅 챌린지',
    play: '/play/putting/',
    max: 4, // 차례대로 치는 종목이라 4명. 큰 화면 자리판·봇도 1~4P 만 그립니다
    fromController: ['pose', 'aim', 'address', 'stroke', 'cancel', 'start_game'],
    fromDisplay: ['game_state', 'result'],
    volatile: ['pose', 'aim']
  },
  rhythm: {
    title: '리듬 스텝',
    play: '/play/rhythm/',
    max: 40,
    fromController: ['step', 'release', 'pose', 'nav', 'pick', 'mode', 'calibrate', 'start_game', 'unready'],
    fromDisplay: ['game_state', 'cue', 'judge', 'result', 'picker'],
    volatile: ['pose']
  },
  orchestra: {
    title: '오케스트라',
    play: '/play/orchestra/',
    max: 50,
    fromController: ['instrument', 'unready', 'play', 'release', 'beat', 'pose', 'level', 'calibrate', 'start_game'],
    fromDisplay: ['game_state', 'cue', 'judge', 'result', 'picker', 'tempo'],
    volatile: ['pose', 'level']
  },
  photobooth: {
    title: '네컷 사진관',
    play: '/play/photobooth/',
    max: 10,
    fromController: ['photo', 'draw', 'sticker', 'undo', 'clear', 'nav', 'pick', 'start_game'],
    fromDisplay: ['game_state', 'countdown', 'shot', 'result', 'picker'],
    volatile: []
  },
  // 볼링: 폰을 뒤로 뺐다가 앞으로 밀어 굴립니다. 차례제 10프레임(짧은 경기는 5프레임).
  bowling: {
    title: '볼링',
    play: '/play/bowling/',
    max: 6, // 한 레인 차례제라 6명이면 5프레임 약 12분. 10프레임은 4명까지(public/bowling/game.js FRAMES10_MAX)
    fromController: ['aim', 'approach', 'throw', 'calibrate', 'start_game'],
    fromDisplay: ['game_state', 'turn', 'result', 'cue'],
    volatile: ['aim', 'approach']
  },
  // 버거 크루: 1~8명이 함께 버거 가게를 꾸립니다. 엄지로 끌어 움직이고 가까이 가면 저절로 집고 내립니다.
  burger: {
    title: '버거 크루',
    play: '/play/burger/',
    max: 8,
    fromController: ['move', 'stop', 'kitchen', 'calibrate', 'start_game'],
    fromDisplay: ['game_state', 'cue', 'result'],
    volatile: ['move']
  },
  // 마피아 게임: 4~20명이 폰으로 역할을 몰래 받고, 밤엔 몰래 행동하고 낮엔 말하거나 채팅해서 마피아를 찾습니다.
  // 사람별 비밀(역할·조사 결과·마피아 채팅)은 화면이 d2c 에 slot 을 붙여 그 폰에만 보냅니다.
  mafia: {
    title: '마피아 게임',
    play: '/play/mafia/',
    max: 20,
    fromController: ['act', 'vote', 'verdict', 'chat', 'seen', 'calibrate', 'start_game', 'profile'],
    fromDisplay: ['game_state', 'you', 'chat', 'check', 'result', 'cue', 'roster'],
    volatile: []
  },
  // 그려서 맞혀요: 한 명이 폰으로 제시어를 그리면 나머지가 채팅(글·말)으로 맞힙니다. 혼자 연습 또는 2~10명 대전.
  // 획(stroke·undo·clear)은 하나라도 잃으면 그림이 어긋나므로 volatile 이 아닙니다(폰이 30 Hz 로 점 묶음을 보냄, 다시 붙으면 통째로 재전송).
  draw: {
    title: '그려서 맞혀요',
    play: '/play/draw/',
    max: 20, // 20명까지 맞히고, 그리는 차례는 인원에 맞춰 줄입니다.
    fromController: ['stroke', 'undo', 'clear', 'pick', 'chat', 'calibrate', 'start_game'],
    fromDisplay: ['game_state', 'cue', 'result', 'word'],
    volatile: []
  },
  // 동네 축구: 6 대 6 축구. 폰 12대까지(두 팀, 자리 고르기), 모자란 자리는 CPU. 스틱은 move(volatile), 놓는 건 stop 으로 따로 보냅니다.
  soccer: {
    title: '동네 축구',
    play: '/play/soccer/',
    max: 12,
    fromController: ['move', 'stop', 'pass', 'tackle', 'slide', 'charge', 'shoot', 'sprint', 'pick', 'calibrate', 'start_game'],
    fromDisplay: ['game_state', 'result'],
    volatile: ['move']
  },
  // 틀린 그림 찾기: 최대 50명이 레이저 포인터 점으로 두 사진의 다른 곳을 눌러 찾습니다. 조준은 volatile(20 Hz, 0~1023 정수 두 개).
  spot: {
    title: '틀린 그림 찾기',
    play: '/play/spot/',
    max: 50,
    fromController: ['aim', 'mark', 'name', 'calibrate', 'start_game'],
    fromDisplay: ['game_state', 'cue', 'fb', 'result'],
    volatile: ['aim']
  },
  // AR 레이저 태그: 폰 뒤 카메라로 실제 상대를 겨눠 쏩니다. 사진은 폰 밖으로 나가지 않고 옷 색 특징값만 오갑니다.
  lasertag: {
    title: 'AR 레이저 태그',
    play: '/play/lasertag/',
    max: 20,
    fromController: ['profile', 'fire', 'reload', 'status', 'team', 'calibrate', 'start_game', 'unready'],
    fromDisplay: ['game_state', 'roster', 'hit', 'fb', 'cue', 'result'],
    volatile: ['status']
  },
  // AR 보물찾기: 한 사람이 현장에 물건을 숨기고 나머지가 폰 카메라로 찾습니다.
  treasure: {
    title: 'AR 보물찾기',
    play: '/play/treasure/',
    max: 20,
    fromController: ['place', 'found', 'hint', 'status', 'pick', 'calibrate', 'start_game', 'unready'],
    fromDisplay: ['game_state', 'anchor', 'fb', 'cue', 'result'],
    volatile: ['status']
  },
  // 철인 3종: 수영(폰 크게 흔들기) → 말 타기(양쪽 버튼을 잡고 고삐처럼 흔들기) → 달리기(빨리 두드리기).
  triathlon: {
    title: '철인 3종',
    play: '/play/triathlon/',
    max: 10,
    fromController: ['stroke', 'rein', 'tap', 'status', 'calibrate', 'start_game', 'unready'],
    fromDisplay: ['game_state', 'cue', 'fb', 'result'],
    volatile: ['status']
  },
  // 산 넘어 산: 앞사람들이 한 동작을 차례대로 다 따라 하고 새 동작을 하나 보탭니다. 동작은 폰을 허공에 그어서 합니다.
  chain: {
    title: '산 넘어 산',
    play: '/play/chain/',
    max: 20,
    fromController: ['motion', 'trace', 'pick', 'calibrate', 'start_game', 'unready'],
    fromDisplay: ['game_state', 'turn', 'fb', 'cue', 'result'],
    volatile: ['trace']
  },
  // 가상 흡연실: 낚시처럼 들어오면 바로 열려 있습니다. 폰에 담배를 올리고, 불을 붙이고, 마이크에 후 불면 연기가 납니다.
  smoke: {
    title: '가상 흡연실',
    play: '/play/smoke/',
    max: 20,
    fromController: ['pose', 'take', 'lighter', 'light', 'inhale', 'exhale', 'ash', 'stub', 'calibrate'],
    fromDisplay: ['game_state', 'cue', 'fb'],
    volatile: ['pose']
  }
};

// 모든 종목에 공통으로 오가는 이벤트입니다.
// settings: 폰에서 난이도·옵션을 바꿈 / tutorial: 폰 튜토리얼 진행 상황
// msg, msg_v: 종목 안에서 자유롭게 쓰는 범용 통로(msg_v 는 밀리면 버려도 되는 값)
// clip: 녹화·사진 임시 다운로드 주소 알림
for (const g of Object.values(GAMES)) {
  g.fromController = [...new Set([...g.fromController, 'settings', 'tutorial', 'msg', 'msg_v'])];
  g.fromDisplay = [...new Set([...g.fromDisplay, 'clip', 'msg', 'msg_v'])];
  g.volatile = [...new Set([...g.volatile, 'msg_v'])];
}

const PLAYER_SLOTS = {
  1: { slot: 1, name: '1P', color: '#ff5a5f' },
  2: { slot: 2, name: '2P', color: '#3ab4ff' },
  3: { slot: 3, name: '3P', color: '#ffc93c' },
  4: { slot: 4, name: '4P', color: '#5ee07a' },
  5: { slot: 5, name: '5P', color: '#c77dff' },
  6: { slot: 6, name: '6P', color: '#ff8fd1' },
  7: { slot: 7, name: '7P', color: '#3ee6d6' },
  8: { slot: 8, name: '8P', color: '#ff9b3d' },
  9: { slot: 9, name: '9P', color: '#b6f03c' },
  10: { slot: 10, name: '10P', color: '#f4f6fa' },
  11: { slot: 11, name: '11P', color: '#88a5ff' },
  12: { slot: 12, name: '12P', color: '#ff965f' },
  13: { slot: 13, name: '13P', color: '#78edbd' },
  14: { slot: 14, name: '14P', color: '#ff77a1' }
};
// Use hex on every seat so renderers can also append an alpha channel.
for (let slot = 15; slot <= 50; slot++) {
  const hue = Math.round((slot * 137.508) % 360);
  const channel = n => {
    const k = (n + hue / 30) % 12;
    return Math.round(255 * (.6 - .4 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0');
  };
  PLAYER_SLOTS[slot] = { slot, name: slot + 'P', color: '#' + channel(0) + channel(8) + channel(4) };
}

// ---------- 모두 준비 · 큰 화면 시작 · 방 시간 제한 ----------
// 시험할 때는 서버 환경 변수로 줄일 수 있습니다. 큰 화면 주소의 ?roomlimit=초 는 운영이 아닐 때만 받습니다.
const IS_PROD = process.env.NODE_ENV === 'production' || Boolean(process.env.RENDER);
const envMs = (key, fallback) => {
  const raw = process.env[key];
  const n = Number(raw);
  return raw != null && raw !== '' && Number.isFinite(n) ? n : fallback;
};
const ROOM_LIMITS = {
  playMs: envMs('ROOM_PLAY_LIMIT_MS', 0), // 운영 기본값은 시간 제한 없음. 비어 있는 방은 기존 TTL로 정리합니다.
  hardMs: envMs('ROOM_HARD_LIMIT_MS', 0), // 명시적으로 설정한 시간만 사용합니다
  warnMs: envMs('ROOM_CLOSE_WARN_MS', 30 * 1000), // 강제로 닫기 전 경고 시간
  resultMs: envMs('ROOM_RESULT_GRACE_MS', 10 * 1000) // 시간이 지난 뒤 결과 화면(over)은 이만큼 보여 주고 닫습니다
};
function roomLimitsFor(payload) {
  const sec = Number(payload && payload.limitSec);
  if (IS_PROD || !Number.isFinite(sec) || sec <= 0) return { ...ROOM_LIMITS };
  const playMs = Math.round(sec * 1000);
  return {
    playMs,
    hardMs: Math.round(playMs * 4 / 3),
    warnMs: Math.min(ROOM_LIMITS.warnMs, Math.round(playMs / 2)),
    resultMs: Math.min(ROOM_LIMITS.resultMs, Math.round(playMs / 4))
  };
}

const app = express();
// 예전 퍼팅 주소는 하나로 합친 골프 입구로 안내합니다. 퍼팅 챌린지는
// 골프 안의 모드로 유지해 기존 그린과 폰 컨트롤러를 그대로 사용할 수 있습니다.
app.get(['/putting', '/putting/', '/putting/index.html'], (req, res) => res.redirect(302, '/golf/'));
app.use(['/archery', '/play/archery'], (req, res) => res.sendStatus(404));
app.use('/golf/putting', express.static(path.join(__dirname, 'public', 'putting')));
app.use(express.static(path.join(__dirname, 'public')));
// 3D 엔진과 글꼴은 npm 패키지에서 바로 내보냅니다. 외부 CDN 에 기대지 않습니다.
const mod = (p) => path.join(__dirname, 'node_modules', p);
const longCache = { maxAge: '7d', immutable: true };
app.use('/vendor/three', express.static(mod('three/build'), longCache));
app.use('/vendor/three-addons', express.static(mod('three/examples/jsm'), longCache));
app.use('/vendor/pretendard', express.static(mod('pretendard/dist/web'), longCache));
app.use('/vendor/anton', express.static(mod('@fontsource/anton'), longCache));
app.get('/healthz', (req, res) => res.json({ ok: true }));

// ---------- 녹화·사진 임시 보관 ----------
// 큰 화면이 끝난 판의 녹화(오케스트라)나 완성 사진(네컷 사진관)을 올리면, 폰들도 잠깐 받을 수 있게 메모리에만 둡니다.
// 디스크에 쓰지 않고, CLIP_TTL_MS 가 지나거나 같은 방이 새로 올리면 바로 지웁니다. 안 받으면 그대로 사라집니다.
const CLIP_TTL_MS = Number(process.env.CLIP_TTL_MS || 10 * 60 * 1000);
const CLIP_MAX_BYTES = 90 * 1024 * 1024; // 한 개
const CLIP_TOTAL_BYTES = 220 * 1024 * 1024; // 전체(무료 서버 메모리 512MB)
const clips = new Map(); // id -> { buf, type, name, room, kind, exp, timer }
function dropClip(id) {
  const c = clips.get(id);
  if (!c) return;
  clearTimeout(c.timer);
  clips.delete(id);
}
function clipBytes() {
  let n = 0;
  for (const c of clips.values()) n += c.buf.length;
  return n;
}
// Reject an invalid room/key before the raw parser buffers a potentially large
// body. Recheck after upload too, in case the display was replaced meanwhile.
function authorizeClipUpload(req, res, next) {
  const room = rooms.get(cleanCode(req.query.room));
  if (!room || !room.displayKey || req.get('x-display-key') !== room.displayKey) return res.status(403).json({ error: 'forbidden' });
  next();
}
app.post('/api/clip', authorizeClipUpload, express.raw({ type: () => true, limit: CLIP_MAX_BYTES }), (req, res) => {
  const room = rooms.get(cleanCode(req.query.room));
  if (!room || !room.displayKey || req.get('x-display-key') !== room.displayKey) return res.status(403).json({ error: 'forbidden' });
  const buf = req.body;
  if (!Buffer.isBuffer(buf) || !buf.length) return res.status(400).json({ error: 'empty' });
  const kind = String(req.query.kind || 'file').replace(/[^a-z0-9_-]/gi, '').slice(0, 20) || 'file';
  // 같은 방·같은 종류의 예전 것은 지웁니다.
  for (const [id, c] of clips) if (c.room === room.code && c.kind === kind) dropClip(id);
  // 전체가 넘치면 오래된 것부터 지웁니다.
  const byAge = [...clips.entries()].sort((a, b) => a[1].exp - b[1].exp);
  while (byAge.length && clipBytes() + buf.length > CLIP_TOTAL_BYTES) dropClip(byAge.shift()[0]);
  const id = require('crypto').randomBytes(9).toString('base64url');
  const type = String(req.get('content-type') || 'application/octet-stream').slice(0, 100);
  const name = String(req.query.name || `${kind}`).replace(/[^\w.가-힣-]/g, '_').slice(0, 80);
  const exp = Date.now() + CLIP_TTL_MS;
  clips.set(id, { buf, type, name, room: room.code, kind, exp, timer: setTimeout(() => dropClip(id), CLIP_TTL_MS) });
  res.json({ id, url: `/api/clip/${id}`, expiresAt: exp });
});
app.get('/api/clip/:id', (req, res) => {
  const c = clips.get(req.params.id);
  if (!c) return res.status(404).send('이미 지워졌어요. 녹화·사진은 잠깐만 보관합니다.');
  res.set('Content-Type', c.type);
  res.set('Cache-Control', 'no-store');
  res.set('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(c.name)}`);
  res.send(c.buf);
});

// ---------- 최고 기록판 ----------
// GET /api/leaderboard/:game 은 상위 20개, POST 는 기록 하나를 올립니다(받는 종목은 leaderboard.js 의 BOARDS).
// LEADERBOARD_FILE=memory 면 파일 없이 메모리에만 둡니다. 서버가 여러 대면 기록판도 서버마다 따로입니다.
const { createLeaderboard, createRateLimit } = require('./leaderboard');
const LB_FILE = process.env.LEADERBOARD_FILE === 'memory' ? null
  : process.env.LEADERBOARD_FILE || path.join(__dirname, 'data', 'leaderboard.json');
const leaderboard = createLeaderboard({
  file: LB_FILE,
  // Turso 주소·토큰이 있으면 모든 서버가 같은 DB 에 기록을 남깁니다(Render 환경 변수로 넣음, 코드에 적지 않음).
  remote: process.env.TURSO_DATABASE_URL && process.env.TURSO_AUTH_TOKEN && process.env.LEADERBOARD_FILE !== 'memory'
    ? { url: process.env.TURSO_DATABASE_URL, token: process.env.TURSO_AUTH_TOKEN } : null
});
// 큰 화면 하나에 30명까지 낚으므로 한 주소에서 1분에 90개까지 받습니다.
const lbPerClient = createRateLimit({ limit: 90, windowMs: 60 * 1000 });
const lbGlobal = createRateLimit({ limit: 240, windowMs: 60 * 1000 });
// 프록시(Cloudflare·Render) 뒤라 소켓 주소는 모두 같을 수 있습니다. 앞단이 붙인 주소를 먼저 봅니다.
// 이 값은 꾸밀 수 있으므로 전체 요청 제한(lbGlobal)을 함께 둡니다.
function clientKey(req) {
  const cf = req.get('cf-connecting-ip');
  const xff = (req.get('x-forwarded-for') || '').split(',')[0].trim();
  return String(cf || xff || req.socket.remoteAddress || '?').slice(0, 64);
}
// DB 정보가 없는 운영 서버(대표·2번)는 DB 를 가진 옆 서버에 물어봅니다. 옆 서버가 자고 있으면 이 서버의 기록으로 답하고, 올린 기록은 뒤에서 다시 보냅니다.
const LB_PEERS = !leaderboard.shared && process.env.RENDER
  ? ['https://phone-controller-games-replica.onrender.com', 'https://phone-controller-games-7.onrender.com'] : [];
// x-pcg-peer: 처음 보낸 쪽 주소. 이 머리글이 붙은 요청은 다시 넘기지 않아 서버끼리 돌고 도는 일이 없습니다.
async function askPeer(game, body, ms, from) {
  for (const base of LB_PEERS) {
    try {
      const r = await fetch(`${base}/api/leaderboard/${game}`, {
        signal: AbortSignal.timeout(ms), headers: { 'content-type': 'application/json', 'x-pcg-peer': from || '1' },
        ...(body ? { method: 'POST', body: JSON.stringify(body) } : {})
      });
      const d = r.ok ? await r.json() : null;
      if (d && Array.isArray(d.entries)) return d;
    } catch (e) {}
  }
  return null;
}
app.get('/api/leaderboard/:game', async (req, res) => {
  const game = String(req.params.game);
  if (!leaderboard.has(game)) return res.status(404).json({ error: 'unknown game' });
  res.set('Cache-Control', 'no-store');
  const peer = LB_PEERS.length && !req.get('x-pcg-peer') ? await askPeer(game, null, 3000) : null;
  if (peer) return res.json({ game, entries: peer.entries, shared: true });
  const entries = await leaderboard.listFresh(game);
  res.json({ game, entries, shared: leaderboard.shared });
});
app.post('/api/leaderboard/:game', express.json({ limit: '2kb' }), async (req, res) => {
  const game = String(req.params.game);
  if (!leaderboard.has(game)) return res.status(404).json({ error: 'unknown game' });
  if (!lbGlobal('all') || !lbPerClient(String(req.get('x-pcg-peer') || clientKey(req)).slice(0, 64))) return res.status(429).json({ error: 'too many requests' });
  const out = await leaderboard.submitFresh(game, req.body);
  if (!out.ok) return res.status(400).json({ error: out.error });
  res.set('Cache-Control', 'no-store');
  if (LB_PEERS.length && !req.get('x-pcg-peer')) {
    const from = clientKey(req);
    const peer = await askPeer(game, req.body, 3000, from);
    if (peer) return res.json({ game, rank: peer.rank, entries: peer.entries });
    askPeer(game, req.body, 90000, from); // 자던 서버가 깨는 데 1분쯤 걸립니다. 같은 id 는 한 줄이라 두 번 가도 괜찮습니다.
  }
  res.json({ game, rank: out.rank, entries: out.entries });
});

// 방 코드는 헷갈리는 글자(0/O, 1/I)를 뺀 4글자입니다.
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const rooms = new Map();
// Anonymous aggregate only: usable by the static selector on a different origin.
// A disconnected display is not counted, even while its room is reserved.
app.get('/api/load', (req, res) => {
  let activeRooms = 0;
  for (const room of rooms.values()) if (room.displayId) activeRooms++;
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Cache-Control', 'no-store');
  res.json({ activeRooms });
});

// 선택창의 '기존 방 참여하기' 목록. 큰 화면이 붙어 있고 자리가 남은 방만 보여 줍니다.
// 방 객체를 그대로 내보내지 않고 공개해도 되는 값만 골라 담습니다(displayKey·토큰 제외).
const ROOM_LIST_MAX = 30;
app.get('/api/rooms', (req, res) => {
  const game = typeof req.query.game === 'string' ? req.query.game.trim().toLowerCase() : '';
  const code = cleanCode(req.query.code);
  const list = [];
  for (const room of rooms.values()) {
    if (list.length >= ROOM_LIST_MAX) break;
    if (!room.displayId || room.closed) continue;
    if (game && room.game !== game) continue;
    if (code && room.code !== code) continue;
    const maxPlayers = maxOf(room);
    const players = room.slots.size;
    // 목록에는 들어갈 수 있는 방만 둡니다. 코드로 찾을 때는 자리를 잡아 둔 사람이 돌아올 수 있게 꽉 찬 방도 알려 줍니다.
    if (!code && (room.closeAt || room.lastRoundNotified || players >= maxPlayers)) continue;
    list.push({ code: room.code, game: room.game, players, maxPlayers, started: !roomResting(room) });
  }
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Cache-Control', 'no-store');
  res.json(list);
});

function newCode() {
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    if (!rooms.has(c) && !expiredCodes.has(c)) return c;
  }
}

function cleanCode(code) {
  return typeof code === 'string' ? code.trim().toUpperCase().slice(0, 8) : '';
}

function cleanToken(token) {
  if (typeof token !== 'string') return null;
  const t = token.trim().slice(0, 64);
  return t.length >= 6 ? t : null;
}

app.get('/api/qr', async (req, res) => {
  const code = cleanCode(req.query.room);
  const room = rooms.get(code);
  if (!room) return res.status(404).json({ error: 'room not found' });
  const { url, proto } = await joinUrl({ headers: req.headers, secure: req.secure, play: GAMES[room.game].play, code });
  const qr = await QRCode.toDataURL(url, { margin: 1, width: 360 });
  res.json({ url, qr, secure: proto === 'https' });
});

const httpServer = http.createServer(app);
// 폰이 조용히 끊긴 것(LTE 음영, 화면 잠금)을 빨리 알아채도록 하트비트를 짧게 둡니다.
// 네컷 사진관은 사진(수백 KB)을 소켓으로 보내서 한 메시지 상한을 4MB 로 올립니다.
const io = new Server(httpServer, { pingInterval: 6000, pingTimeout: 5000, maxHttpBufferSize: 4e6 });
const CODE_RE = /^[A-HJ-NP-Z2-9]{4}$/;

// 폰에서 이름을 넣었으면(선택) 그 이름을, 아니면 '3P' 같은 자리 이름을 씁니다. slotName 은 늘 자리 이름입니다.
function publicPlayer(entry) {
  const base = PLAYER_SLOTS[entry.slot];
  return { ...base, slotName: base.name, ...(entry.name ? { name: entry.name, custom: true } : {}), connected: entry.connected };
}
// 이름은 10글자까지. 제어 문자, 태그·따옴표 글자, 글 방향을 뒤집는 글자, 잘린 이모지를 지우고, 안 보이는 글자뿐이면 빈 이름으로 봅니다.
function cleanName(v) {
  const s = Array.from((typeof v === 'string' ? v : '').replace(/[\u0000-\u001f\u007f<>"'`\\\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\p{Cs}/gu, '').replace(/\s+/g, ' ').trim()).slice(0, 10).join('').trim();
  return /[^\p{Default_Ignorable_Code_Point}\u2800\s]/u.test(s) ? s : '';
}

function playerList(room) {
  return [...room.slots.values()].sort((a, b) => a.slot - b.slot).map(publicPlayer);
}

// 대형 방에서 QR을 같이 찍으면 입장과 이름 입력이 연달아 옵니다.
// 큰 화면은 다음 조작 전에 명단을 알아야 합니다. 폰에는 40ms 동안의
// 마지막 명단과 준비 상태만 순서대로 보냅니다. 조작·판정은 대기하지 않습니다.
function sendPhoneRoster(room, event, payload) {
  const pending = room.pendingRoster;
  if (pending) {
    pending[event] = payload;
    return;
  }
  if (room.slots.size < 8 || maxOf(room) < 30) {
    io.to(`${room.code}:controllers`).emit(event, payload);
    return;
  }
  const batch = room.pendingRoster = { [event]: payload };
  setTimeout(() => {
    room.pendingRoster = null;
    if (room.closed || rooms.get(room.code) !== room) return;
    const phones = io.to(`${room.code}:controllers`);
    if (batch.players) phones.emit('players', batch.players);
    if (batch.ready_state) phones.emit('ready_state', batch.ready_state);
  }, 40);
}

function broadcastPlayers(room) {
  const payload = { players: playerList(room), max: maxOf(room) };
  io.to(`${room.code}:display`).emit('players', payload);
  sendPhoneRoster(room, 'players', payload);
  // 명단이 바뀌면 준비 현황만 갱신합니다.
  if (room.ready) {
    // 자리가 완전히 빠진 사람만 준비 목록에서 지웁니다. 잠깐 끊긴 사람(자리 잡아 둠)은 준비 표시를 그대로 둡니다.
    for (const s of room.ready) if (!room.slots.get(s)) room.ready.delete(s);
    if (room.ready.size) checkReady(room);
    else emitReady(room);
  }
}

// Most games call an active match "playing". The photo booth has several
// consecutive phases for the same session; reserved phone slots must survive
// the entire session so a reconnect cannot inherit another person's photos.
function hasReservedActiveSession(room) {
  const phase = room.lastState && room.lastState.phase;
  return phase === 'playing' || (room.game === 'photobooth' && ['shoot', 'review', 'decorate'].includes(phase));
}

// Unlike shoot/decorate, the photo booth's review phase intentionally uses
// everybody's next ready vote to start decoration. Keep slots reserved in
// review, but do not suppress the normal ready gate in that phase.
function blocksReadyVotes(room) {
  const phase = room.lastState && room.lastState.phase;
  return phase === 'playing' || phase === 'open' || (room.game === 'photobooth' && ['shoot', 'decorate'].includes(phase));
}

// 준비·시작 없이 들어오면 바로 열려 있는 종목.
const OPEN_ON_JOIN = new Set(['fishing', 'smoke']);
// Phones can only vote. The current display is the only client allowed to
// advance a waiting stage. Joining, disconnecting and time cannot trigger it.
function readyState(room) {
  const held = [...room.slots.values()].sort((a, b) => a.slot - b.slot);
  // During photo review, keep the original slot for reconnection without
  // making disconnected guests block "go decorate" forever. Other lobbies
  // retain the existing grace-period behaviour.
  const voters = room.game === 'photobooth' && room.lastState?.phase === 'review'
    ? held.filter((e) => e.connected) : held;
  const players = voters.map((e) => e.slot);
  const away = held.filter((e) => !e.connected).map((e) => e.slot);
  const ready = players.filter((s) => room.ready.has(s));
  return { ready, players, away, need: players.length, startIn: 0, startTotal: 0, hostStart: !OPEN_ON_JOIN.has(room.game) };
}
function emitReady(room) {
  const st = readyState(room);
  io.to(`${room.code}:display`).emit('ready_state', st);
  sendPhoneRoster(room, 'ready_state', st);
  return st;
}
function checkReady(room) {
  if (room.closed) return;
  if (blocksReadyVotes(room)) room.ready.clear();
  emitReady(room);
}
// 폰 전원이 준비를 누르면 시작합니다. 큰 화면의 시작 버튼(host)은 폰 준비 없이도, 붙어 있는 폰이 한 대라도 있으면 바로 시작합니다.
function fireStart(room, host = false) {
  if (room.closed || rooms.get(room.code) !== room || blocksReadyVotes(room)) return;
  const st = readyState(room);
  const online = st.players.filter(slot => room.slots.get(slot)?.connected);
  const ok = host ? online.length > 0 && Boolean(room.displayId)
    : st.need && st.ready.length === st.need && room.displayId && online.length === st.players.length;
  if (!ok) {
    emitReady(room);
    return;
  }
  // 시간 제한이 지났으면 대기실·결과 화면에서 새 판을 시작하지 않고 방을 닫습니다(사진관 꾸미기처럼 판 안의 넘어감은 그대로).
  if (limitReached(room) && roomResting(room)) {
    closeRoom(room);
    return;
  }
  const data = { slot: st.ready[0] || online[0] };
  room.ready.clear();
  room.startingUntil = Date.now() + 3000; // 화면이 'playing' 을 보내기 전 잠깐도 판이 도는 것으로 봅니다
  emitReady(room);
  io.to(`${room.code}:display`).emit('start_game', data);
  markPlayStart(room);
}

// ---------- 방 시간 제한 ----------
// 첫 판이 시작된 때부터 잽니다. 대기실·결과 화면(또는 waiting:true)일 때만 닫아 판 중간에 끊지 않습니다.
// 다만 hardMs 까지도 판이 안 끝나면 warnMs 동안 경고한 뒤 닫습니다.
const expiredCodes = new Map(); // 닫힌 방 코드 → 닫힌 시각. 같은 코드로 다시 열리지 않게 잠깐 기억합니다
function roomResting(room) {
  if (room.startingUntil && Date.now() < room.startingUntil) return false;
  // 사진관의 촬영·확인·꾸미기는 waiting:true 여도 한 판 안이라 쉬는 화면이 아닙니다.
  if (hasReservedActiveSession(room)) return false;
  const s = room.lastState || {};
  return s.phase === 'lobby' || s.phase === 'over' || s.waiting === true;
}
function limitReached(room) {
  return room.limits.playMs > 0 && Boolean(room.playStartedAt) && Date.now() - room.playStartedAt >= room.limits.playMs;
}
function limitNotice(room) {
  return { minutes: Math.max(1, Math.round(room.limits.playMs / 60000)) };
}
function markPlayStart(room) {
  if (room.playStartedAt || room.closed || !(room.limits.playMs > 0)) return;
  room.playStartedAt = Date.now();
  const { playMs, hardMs } = room.limits;
  room.limitTimer = setTimeout(() => checkLimit(room), playMs);
  if (hardMs > 0) room.hardTimer = setTimeout(() => hardLimit(room), Math.max(hardMs, playMs));
  room.limitTimer.unref?.();
  room.hardTimer?.unref?.();
}
function checkLimit(room) {
  if (room.closed || rooms.get(room.code) !== room || !room.playStartedAt) return;
  // Node timers use a monotonic clock. If wall-clock rounding put the callback
  // just before the deadline, keep the remaining delay instead of dropping it.
  const remaining = room.playStartedAt + room.limits.playMs - Date.now();
  if (remaining > 0) {
    clearTimeout(room.limitTimer);
    room.limitTimer = setTimeout(() => checkLimit(room), remaining);
    room.limitTimer.unref?.();
    return;
  }
  if (roomResting(room)) {
    // 결과 화면은 잠깐 보여 준 뒤 닫고(남은 초를 알림), 대기실은 바로 닫습니다.
    const s = room.lastState || {};
    if (s.phase === 'over' && s.waiting !== true && room.limits.resultMs > 0) scheduleClose(room, room.limits.resultMs);
    else closeRoom(room);
    return;
  }
  // 판이 도는 중이면 이번 판이 끝날 때 닫는다고 알립니다.
  if (!room.lastRoundNotified) {
    room.lastRoundNotified = true;
    const p = { ...limitNotice(room), afterRound: true };
    io.to(`${room.code}:display`).emit('room_closing', p);
    io.to(`${room.code}:controllers`).emit('room_closing', p);
  }
}
function hardLimit(room) {
  if (room.closed || rooms.get(room.code) !== room) return;
  if (roomResting(room)) {
    checkLimit(room); // 쉬는 화면이면 평소처럼(결과 화면은 잠깐 보여 준 뒤) 닫습니다
    return;
  }
  scheduleClose(room, room.limits.warnMs);
}
// ms 뒤에 닫는다고 화면·폰에 알리고 닫습니다. 이미 더 이르게 잡혀 있으면 그대로 둡니다.
function scheduleClose(room, ms) {
  if (room.closed) return;
  const at = Date.now() + ms;
  if (room.closeAt && room.closeAt <= at) return;
  clearTimeout(room.warnTimer);
  room.closeAt = at;
  const p = { ...limitNotice(room), ms };
  io.to(`${room.code}:display`).emit('room_closing', p);
  io.to(`${room.code}:controllers`).emit('room_closing', p);
  room.warnTimer = setTimeout(() => closeRoom(room), ms);
  room.warnTimer.unref?.();
}
function closeRoom(room) {
  if (room.closed) return;
  room.closed = true;
  room.arena?.stop();
  for (const t of [room.limitTimer, room.hardTimer, room.warnTimer, room.cleanup]) clearTimeout(t);
  for (const entry of room.slots.values()) clearTimeout(entry.timer);
  const code = room.code;
  const p = limitNotice(room);
  io.to(`${code}:display`).emit('room_expired', p);
  io.to(`${code}:controllers`).emit('room_expired', p);
  if (rooms.get(code) === room) rooms.delete(code);
  const now = Date.now();
  for (const [c, at] of expiredCodes) if (now - at > ROOM_TTL_MS) expiredCodes.delete(c);
  expiredCodes.set(code, now);
  detachRoom(code);
}

function detachRoom(code) {
  // 이 방의 소켓 방(socket.io room)에서 모두 빼서, 혹시 같은 코드가 다시 쓰여도 섞이지 않게 합니다.
  const names = [`${code}:display`, `${code}:controllers`, ...Object.keys(PLAYER_SLOTS).map((s) => `${code}:slot:${s}`)];
  io.in(names).socketsLeave(names);
}

function scheduleRoomCleanup(room) {
  clearTimeout(room.cleanup);
  room.cleanup = setTimeout(() => {
    if (room.displayId || rooms.get(room.code) !== room) return;
    for (const entry of room.slots.values()) clearTimeout(entry.timer);
    for (const t of [room.limitTimer, room.hardTimer, room.warnTimer]) clearTimeout(t);
    room.closed = true;
    room.arena?.stop();
    rooms.delete(room.code);
    io.to(`${room.code}:controllers`).emit('room_closed');
    detachRoom(room.code);
  }, ROOM_TTL_MS);
}

function makeRoom(code, game, limits = { ...ROOM_LIMITS }) {
  // tokens: 방이 살아 있는 동안 폰 토큰 → 자리 번호. 자리를 비운 뒤 돌아와도 원래 자리를 먼저 줍니다.
  // limits: 방 시간 제한(ROOM_LIMITS, 운영이 아니면 큰 화면 ?roomlimit= 로 줄일 수 있음)
  const room = { code, game, slots: new Map(), tokens: new Map(), ready: new Set(), displayId: null, lastState: { phase: 'lobby' }, limits };
  if (game === 'seoul') {
    room.arena = require('./seoul-room')(room, io, phase => {
      room.lastState = { phase };
      if (phase === 'playing') markPlayStart(room);
      else if (limitReached(room)) checkLimit(room);
    });
  }
  rooms.set(code, room);
  return room;
}

function registerDisplay(socket, payload) {
  if (payload.game === 'archery') return socket.emit('no_room');
  const game = typeof payload.game === 'string' && Object.hasOwn(GAMES, payload.game) ? payload.game : 'baseball';
  const saved = cleanCode(payload.room);
  let room = rooms.get(saved);
  let fresh = false;
  // 같은 방 코드로 다시 열면(새로고침) 그 방을 이어받습니다.
  // 서버가 다시 떠서 방이 사라졌으면 같은 코드로 새로 만들어, 폰들이 같은 QR 로 돌아올 수 있게 합니다.
  if (!room || room.game !== game) {
    fresh = true;
    const limits = roomLimitsFor(payload);
    room = !room && CODE_RE.test(saved) && !expiredCodes.has(saved) ? makeRoom(saved, game, limits) : makeRoom(newCode(), game, limits);
  }
  clearTimeout(room.cleanup);
  if (room.displayId && room.displayId !== socket.id) {
    const old = io.sockets.sockets.get(room.displayId);
    if (old) {
      old.leave(`${room.code}:display`);
      old.data.role = 'retired';
      old.emit('display_replaced');
    }
  }
  room.displayId = socket.id;
  if (!room.arena) room.lastState = { phase: 'lobby' };
  // 녹화·사진 올리기용 비밀 키. 큰 화면만 압니다(새로고침하면 새로 받음).
  room.displayKey = require('crypto').randomBytes(12).toString('base64url');
  socket.data = { role: 'display', room: room.code };
  socket.join(`${room.code}:display`);
  socket.emit('room', { code: room.code, game, fresh, players: playerList(room), max: maxOf(room), key: room.displayKey });
  room.arena?.join(socket);
  io.to(`${room.code}:controllers`).emit('display_status', { connected: true });
  checkReady(room);
}

function registerController(socket, payload) {
  const code = cleanCode(payload.room);
  const room = rooms.get(code);
  if (!room) {
    // 시간 제한으로 닫힌 방이면 그 사실을 알려 줍니다(폰 화면에 안내).
    if (expiredCodes.has(code)) socket.emit('room_expired', { minutes: Math.max(1, Math.round(ROOM_LIMITS.playMs / 60000)) });
    else socket.emit('no_room');
    return;
  }
  const token = cleanToken(payload.token);
  let entry = token ? [...room.slots.values()].find((e) => e.token === token) : null;
  let rejoined = false;
  if (entry) {
    rejoined = true;
    clearTimeout(entry.timer);
    if (entry.socketId && entry.socketId !== socket.id) {
      const old = io.sockets.sockets.get(entry.socketId);
      if (old) {
        old.leave(`${room.code}:controllers`);
        old.leave(`${room.code}:slot:${entry.slot}`);
        old.data.role = 'retired';
        old.emit('replaced');
      }
    }
  } else {
    let free = null;
    const before = token ? room.tokens.get(token) : null;
    const available = slot => !room.slots.has(slot) && !room.arena?.keyboardSeat(slot);
    if (before && available(before)) free = before;
    for (let s = 1; s <= maxOf(room) && !free; s++) {
      if (available(s)) free = s;
    }
    if (!free) {
      socket.emit('room_full', { max: maxOf(room) });
      return;
    }
    entry = { slot: free, token: token || `anon-${socket.id}` };
    room.slots.set(free, entry);
    room.tokens.set(entry.token, free);
  }
  entry.socketId = socket.id;
  entry.connected = true;
  entry.timer = null;
  socket.data = { role: 'controller', room: room.code, slot: entry.slot };
  socket.join(`${room.code}:controllers`);
  socket.join(`${room.code}:slot:${entry.slot}`);
  socket.emit('assigned', { ...publicPlayer(entry), rejoined, game: room.game, code: room.code });
  socket.emit('display_status', { connected: Boolean(room.displayId) });
  socket.emit('game_state', room.lastState);
  room.arena?.join(socket);
  if (room.closeAt) socket.emit('room_closing', { ...limitNotice(room), ms: Math.max(0, room.closeAt - Date.now()) });
  else if (room.lastRoundNotified) socket.emit('room_closing', { ...limitNotice(room), afterRound: true });
  broadcastPlayers(room);
  // 늘 열린 종목(낚시)은 첫 폰이 들어와 판이 도는 중이면 그때부터 잽니다.
  if (!roomResting(room)) markPlayStart(room);
}

// 이벤트 처리기 하나가 예외를 던져도 프로세스가 죽지 않게 감쌉니다.
function safe(fn) {
  return (...a) => {
    try {
      fn(...a);
    } catch (err) {
      console.error('[socket handler]', err);
    }
  };
}

io.on('connection', (socket) => {
  // 지연 측정용. 폰과 화면이 각자 서버까지 왕복 시간을 잽니다.
  socket.on('ping_rtt', (t, ack) => typeof ack === 'function' && ack(t));

  socket.on('join', safe((payload) => {
    if (!payload || typeof payload !== 'object') return;
    if (payload.role === 'display') registerDisplay(socket, payload);
    else if (payload.role === 'controller') registerController(socket, payload);
  }));

  // 폰 -> 화면: 보낸 폰의 자리 번호를 붙여서 그 방 화면에만 전달합니다.
  socket.on('arena', safe(msg => {
    const room = rooms.get(socket.data?.room);
    if (room && !room.closed) room.arena?.handle(socket, msg);
  }));

  socket.on('c2d', safe((msg) => {
    const { role, room: code, slot } = socket.data || {};
    const room = rooms.get(code);
    if (role !== 'controller' || !room || !msg) return;
    const entry = room.slots.get(slot);
    if (!entry || entry.socketId !== socket.id) return;
    if (typeof msg.event !== 'string' || !GAMES[room.game].fromController.includes(msg.event)) return;
    const data = msg.data && typeof msg.data === 'object' ? { ...msg.data } : {};
    data.slot = slot;
    if (msg.event === 'start_game' || msg.event === 'unready') {
      if (blocksReadyVotes(room)) {
        socket.emit('game_state', room.lastState);
        return;
      }
      if (msg.event === 'unready') room.ready.delete(slot);
      else room.ready.add(slot);
      checkReady(room);
      return;
    }
    const target = io.to(`${code}:display`);
    (GAMES[room.game].volatile.includes(msg.event) ? target.volatile : target).emit(msg.event, data);
  }));

  // 화면 -> 폰: slot 이 있으면 그 폰에만, 없으면 방 안의 모든 폰에 보냅니다.
  socket.on('d2c', safe((msg) => {
    const { role, room: code } = socket.data || {};
    const room = rooms.get(code);
    if (role !== 'display' || !room || room.displayId !== socket.id || !msg) return;
    if (typeof msg.event !== 'string' || !GAMES[room.game].fromDisplay.includes(msg.event)) return;
    // Only messages with no destination are public. A malformed or stale seat
    // must not fall back to a broadcast or overwrite the shared reconnect state.
    const direct = Object.hasOwn(msg, 'slot');
    let target = `${code}:controllers`;
    if (direct) {
      const slot = typeof msg.slot === 'string' && /^[1-9]\d*$/.test(msg.slot) ? Number(msg.slot) : msg.slot;
      if (!Number.isInteger(slot) || !room.slots.has(slot)) return;
      target = `${code}:slot:${slot}`;
    }
    if (!direct && msg.event === 'game_state' && msg.data && typeof msg.data.phase === 'string') {
      room.lastState = { ...msg.data };
      if (msg.data.phase !== 'lobby' && msg.data.phase !== 'over') room.startingUntil = 0;
      // 경기가 시작되면 준비 표시를 지웁니다(다음 판도 다시 모두 준비).
      if (blocksReadyVotes(room) && room.ready.size) {
        room.ready.clear();
        emitReady(room);
      }
      // 첫 판 시작 시각을 남기고(큰 화면 Enter 로 바로 시작한 판도), 시간이 지났으면 쉬는 화면에서 닫습니다.
      if (!roomResting(room) && (room.slots.size || msg.data.phase === 'playing')) markPlayStart(room);
      if (limitReached(room)) {
        checkLimit(room);
        if (room.closed) return;
      }
    }
    // A delayed position sample is superseded by the next one. Keep state,
    // scores and player actions reliable even when a phone falls behind.
    const out = io.to(target);
    (GAMES[room.game].volatileDisplay?.includes(msg.event) ? out.volatile : out).emit(msg.event, msg.data || {});
  }));

  // 폰이 정한 이름(선택). 자리에 붙여 두므로 다시 접속해도 그대로이고, 명단을 다시 보내 모든 화면이 이름을 씁니다.
  socket.on('set_name', safe((msg) => {
    const { role, room: code, slot } = socket.data || {};
    const room = rooms.get(code);
    if (role !== 'controller' || !room) return;
    const entry = room.slots.get(slot);
    if (!entry || entry.socketId !== socket.id) return;
    const name = cleanName(msg && msg.name);
    if ((entry.name || '') === name) return;
    entry.name = name || undefined;
    broadcastPlayers(room);
  }));

  // 큰 화면에서 시작을 누르는 순간에 방·명단·전원 준비를 다시 확인합니다.
  socket.on('ready_go', safe(() => {
    const { role, room: code } = socket.data || {};
    const room = rooms.get(code);
    if (role !== 'display' || !room || room.displayId !== socket.id) return;
    if (room.game === 'seoul' || OPEN_ON_JOIN.has(room.game)) return;
    fireStart(room, true);
  }));

  socket.on('disconnect', safe(() => {
    const { role, room: code, slot } = socket.data || {};
    const room = rooms.get(code);
    if (!room) return;
    if (role === 'display' && room.displayId === socket.id) {
      room.displayId = null;
      room.arena?.leave(0);
      io.to(`${code}:controllers`).emit('display_status', { connected: false });
      scheduleRoomCleanup(room);
      return;
    }
    if (role !== 'controller') return;
    const entry = room.slots.get(slot);
    if (!entry || entry.socketId !== socket.id) return;
    entry.connected = false;
    entry.socketId = null;
    room.arena?.leave(slot);
    // 경기 중에는 자리를 지우지 않고 계속 잡아 둡니다(화면이 그 차례를 건너뜀). 경기가 끝난 뒤에 비웁니다.
    const release = () => {
      if (entry.connected || room.slots.get(slot) !== entry) return;
      if (hasReservedActiveSession(room) && (!room.arena || room.arena.playing(slot))) {
        entry.timer = setTimeout(release, RESERVE_MS);
        return;
      }
      room.slots.delete(slot);
      room.arena?.status();
      broadcastPlayers(room);
    };
    entry.timer = setTimeout(release, RESERVE_MS);
    broadcastPlayers(room);
  }));
});

if (require.main === module) {
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`phone-controller-games: http://localhost:${httpServer.address().port}`);
  });
}

module.exports = { httpServer, io, rooms };
