import { createMotionReader } from '/common/linear-motion.mjs';
import { SHORT_LIFT, FOLLOW_THROUGH_MS, releaseDrop, alignCastMotion, castPower } from '/fishing/casting.mjs';
import { SPECIES, RARITY_NAMES, formatKg, castDist } from '/fishing/logic.js';
import { speaker } from '/common/sound-output.js';
// 배스 낚시 컨트롤러. 폰이 낚싯대입니다. 호수는 늘 열려 있어서 QR 을 찍고 시작을 누르면 바로 낚시합니다.
// 폰을 뒤로 젖혔다가 앞으로 휘두르면 캐스팅, 찌가 들어가면 위로 들어 올려 챔질합니다.
// 화면의 릴 핸들을 돌려 감습니다. 기준 자세는 시작하고 폰이 잠깐 가만히 있을 때 저절로 잡습니다('다시 맞추기'는 선택).
// 좌표는 기준축으로 보냅니다: r = 내 오른쪽, u = 위, f = 폰 윗부분이 TV 를 보던 방향.
// 속도에 따라 거리가 달라지고, 쉬움·보통에서는 큰 화면이 가까운 물고기 쪽으로 방향을 보정합니다.
import { requestMotionPermission } from '/common/motion.js';
import { createPhoneSettings } from '/common/phone-settings.js';
import { createTutorial } from '/common/tutorial.js';
import { createSamples } from '/common/samples.js';
import { SFX } from '/common/sfx/manifest.js';
import { t as T, mountSwitcher } from '/common/i18n.js'; // 이 파일에는 지역 변수 t 가 많아 T 로 부릅니다

{
  const $ = (id) => document.getElementById(id);
  const RD = Math.PI / 180;
  const TAU = Math.PI * 2;
  const params = new URLSearchParams(location.search);
  const ROOM = (params.get('room') || '').toUpperCase();
  const DEBUG = params.has('debug');
  $('room').textContent = ROOM ? T('방 {code}', { code: ROOM }) : '';

  // ---------- 조정 값(실폰 검증 전이라 바뀔 수 있습니다) ----------
  const POSE_MS = 25; // pose 전송 간격, 약 40Hz
  const SENSOR_WAIT_MS = 1800;
  const CAL_GUARD_MS = 600; // 기준 자세를 잡은 직후 흔들림은 무시
  // 높이와 회전은 던지기와 챔질을 구분할 때 씁니다. 거리는 앞으로 휘두르는 동안의 가속도로 정합니다.
  //  hookDps/hookRise/hookNoGyro/biteRot   챔질로 보는 회전 속도·올라가는 속도 / dialLock 처음 몇 라디안으로 방향을 정할지(0 = 양방향)
  const CTRL = {
    easy: { armDeg: 30, armMin: 42, releaseDeg: 24, castMin: 120, hookDps: 110, hookRise: 45, hookNoGyro: 140, biteRot: 180, dialLock: 0, dialDead: 0.08, dialJump: 2.2 },
    normal: { armDeg: 35, armMin: 46, releaseDeg: 23, castMin: 170, hookDps: 150, hookRise: 65, hookNoGyro: 190, biteRot: 250, dialLock: 0.6, dialDead: 0.12, dialJump: 1.8 },
    hard: { armDeg: 40, armMin: 50, releaseDeg: 22, castMin: 220, hookDps: 200, hookRise: 90, hookNoGyro: 250, biteRot: 320, dialLock: 1.05, dialDead: 0.15, dialJump: 1.3 }
  };
  let diff = 'easy';
  let K = CTRL.easy;
  const HOOK_WIN_MS = 90;
  const RECAST_WINDOW_MS = 500; // 입질이 없을 때만, 다시 던지려고 드는 동작인지 기다립니다.
  const NIBBLE_MS = 900;
  const REEL_MS = 66; // 감기 전송 간격(약 15Hz)
  const AIM_MAX = 35;
  const WAIT_HINT_MS = 12000; // 기다림이 이만큼 길면 '다시 던져요'
  // 큰 화면이 낚싯대와 조준선을 늘 그리므로, 조준·대기·파이팅 내내 방향을 보냅니다.
  const STREAM_STAGES = ['ready', 'cast', 'wait', 'bite', 'fight', 'landed', 'lost'];

  let token = null;
  try { token = localStorage.getItem('pcg-token'); } catch (e) {}
  if (!token) {
    token = Math.random().toString(36).slice(2) + Date.now().toString(36);
    try { localStorage.setItem('pcg-token', token); } catch (e) {}
  }

  const socket = io({ autoConnect: false, transports: ['websocket', 'polling'], tryAllTransports: true });
  // 끊긴 동안 보낸 이벤트는 다시 붙을 때 join 보다 먼저 흘러가 버려지므로, 끊겨 있으면 보내지 않습니다.
  function send(event, data, volatile) {
    if (!socket.connected || !me || !displayOnline) return false;
    (volatile ? socket.volatile : socket).emit('c2d', { event, data });
    return true;
  }
  let me = null;
  let state = { phase: 'lobby' };
  let stateAt = performance.now();
  let mode = 'start'; // start | connecting | msg | idle | tut | play
  let gotOri = false;
  let hasGyro = false;
  let tutChecked = false;
  let sensorHelpOn = false;
  let sensorTimer;
  let pendingCal = false;
  let noRoomTries = 0;
  let displayOnline = true;
  let sheetOpen = false;
  let inputSince = -Infinity;

  function show(id) {
    for (const v of document.querySelectorAll('.view')) v.classList.toggle('on', v.id === id);
    $('btnRecal').classList.toggle('hidden', !(id === 'vPlay' && gotOri));
    $('btnSet').classList.toggle('hidden', !(me && id === 'vPlay'));
  }
  function message(t, b) {
    resetControls();
    // 연습 중에 연결 문제가 생기면 연습을 닫고(기록하지 않음) 안내를 보여 줍니다.
    if (tut.isRunning()) tut.cancel();
    closeSheet();
    mode = 'msg';
    $('msgT').textContent = t;
    $('msgB').textContent = b || '';
    $('btnSensor').hidden = true;
    show('vMsg');
  }
  function banner(text) {
    $('banner').textContent = text || '';
    $('banner').classList.toggle('hidden', !text);
  }

  // ---------- 작은 벡터·사원수 ----------
  function qFromEuler(x, y, z) {
    // three.js 의 'YXZ' 순서와 같습니다.
    const c1 = Math.cos(x / 2), c2 = Math.cos(y / 2), c3 = Math.cos(z / 2);
    const s1 = Math.sin(x / 2), s2 = Math.sin(y / 2), s3 = Math.sin(z / 2);
    return [s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 - s1 * s2 * c3, c1 * c2 * c3 + s1 * s2 * s3];
  }
  function qRot(q, v) {
    const [x, y, z, w] = q;
    const ix = w * v[0] + y * v[2] - z * v[1];
    const iy = w * v[1] + z * v[0] - x * v[2];
    const iz = w * v[2] + x * v[1] - y * v[0];
    const iw = -x * v[0] - y * v[1] - z * v[2];
    return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
  }
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const clamp01 = (x) => clamp(x, 0, 1);
  const round = (x, n) => { const k = Math.pow(10, n); return Math.round(x * k) / k; };
  const r3 = (v) => [round(v[0], 3), round(v[1], 3), round(v[2], 3)];
  const wrap = (a) => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };

  // deviceorientation → 세계 좌표(위 = +Y). 폰 윗부분 = (0,0,-1), 화면 바깥 = (0,1,0). 골프와 같은 변환입니다.
  function deviceVectors(alpha, beta, gamma) {
    const q = qFromEuler(beta * RD, alpha * RD, -gamma * RD);
    return { q, top: qRot(q, [0, 0, -1]), face: qRot(q, [0, 1, 0]) };
  }

  // ---------- 기준축 ----------
  let basis = null; // { r, u, f, e0, offset }
  let calAt = -1e9;
  function makeBasis(top, face) {
    const u = [0, 1, 0];
    // 폰 윗부분이 TV 쪽이면 그 수평 방향이 앞. 폰을 세워 화면이 나를 보면 화면 반대쪽이 앞.
    let f = [top[0], 0, top[2]];
    if (Math.hypot(f[0], f[2]) < 0.35) f = [-face[0], 0, -face[2]];
    f = norm(f);
    return { r: norm(cross(f, u)), u, f };
  }
  const inBasis = (b, v) => [dot(v, b.r), dot(v, b.u), dot(v, b.f)];
  // 낚싯대 각도: 0 = TV 쪽 수평, 90 = 하늘, 180 = 내 쪽
  const elevOf = (s) => Math.atan2(s[1], Math.hypot(s[0], s[2]) * (s[2] >= 0 ? 1 : -1)) / RD;
  const yawOf = (s) => Math.atan2(s[0], Math.max(0.05, Math.abs(s[2]))) / RD;

  // ---------- 센서 ----------
  let ori = null;
  const oriBuf = [];
  const eHist = []; // { t, e, yaw }
  let rotNow = 0;
  let gyroAt = -Infinity;
  const rotHist = [];
  const motion = createMotionReader((q, v) => qRot(q, [v[0], v[2], -v[1]]));
  let nextPoseAt = 0;
  let oriCount = 0;
  let motCount = 0;
  function evTime(e) {
    const n = performance.now();
    let ts = e?.timeStamp;
    // 일부 WebView의 epoch 시각도 같은 기준에 맞춰, 잠금 전 큐에 쌓인 표본을 걸러냅니다.
    if (ts > 1e12 && Number.isFinite(performance.timeOrigin)) ts -= performance.timeOrigin;
    return ts > 0 && ts < n + 1000 ? ts : n;
  }

  function myStage() {
    const p = myInfo();
    return p ? p.state || p.stage || null : null;
  }
  function myInfo() {
    if (!me || !state || !state.players) return null;
    return state.players[me.slot] || state.players[String(me.slot)] || null;
  }
  // 큰 화면이 'open'(늘 열린 호수)을 보내고 내 자리가 있으면 바로 낚시합니다.
  const playing = () => socket.connected && displayOnline && (state.phase === 'open' || state.phase === 'playing') && Boolean(myInfo());
  const controlsLive = () => !document.hidden && !sheetOpen && (mode === 'play' || mode === 'tut') && playing();

  function onOrientation(e) {
    if (document.hidden || sheetOpen || !Number.isFinite(e.beta)) return;
    const t = evTime(e);
    if (t < inputSince || t <= oriBuf.at(-1)?.t) return;
    oriCount += 1;
    ori = deviceVectors(Number.isFinite(e.alpha) ? e.alpha : 0, e.beta, Number.isFinite(e.gamma) ? e.gamma : 0);
    oriBuf.push({ t, ...ori });
    while (oriBuf.length && oriBuf[0].t < t - 400) oriBuf.shift();
    if (!gotOri) {
      gotOri = true;
      sensorsChanged();
    }
    if (t - gyroAt > 150) hasGyro = false; // 모션 스트림만 멈추는 기기는 방향 센서로 계속 챕니다.
    maybeAutoBasis(t);
    if (!basis) return;
    const s = inBasis(basis, ori.top);
    let el = elevOf(s) - basis.offset;
    const previous = eHist.at(-1);
    // 폰을 뒤로 젖히다 +179°가 -179°가 되면 실제로는 2° 더 젖힌 것입니다.
    // 한 바퀴를 완전히 돌려 앞쪽으로 돌아온 경우에는 새 자세부터 잽니다.
    if (previous && Math.abs(previous.e - el) > 180) {
      if (s[2] < 0) el += 360 * Math.round((previous.e - el) / 360);
      else {
        eHist.length = 0;
        cast.state = 'idle';
        cast.prevEl = Infinity;
      }
    }
    eHist.push({ t, e: el, yaw: yawOf(s), s });
    while (eHist.length && eHist[0].t < t - 700) eHist.shift();
    // 자이로(rotationRate)가 없는 폰은 방향 값만으로 챔질을 봅니다.
    if (!hasGyro) {
      if (!hookWin) hookCheck(t);
      else if (t - hookWin.t0 <= HOOK_WIN_MS) hookWin.speed = Math.max(hookWin.speed, eRate(t));
    }
    // 약 40Hz 로 줄여 보냅니다(경기 중 필요한 단계에서만).
    if (controlsLive() && STREAM_STAGES.includes(myStage()) && t >= nextPoseAt) {
      nextPoseAt = Math.max(nextPoseAt + POSE_MS, t + POSE_MS * 0.4);
      send('pose', { s: r3(s), fc: r3(inBasis(basis, ori.face)) }, true);
    }
    castCheck(t, el, s);
    motionCrank(t, s);
    if (mode === 'play') drawGauge(el);
  }

  function onMotion(e) {
    const rr = e.rotationRate;
    const t = evTime(e);
    if (document.hidden || sheetOpen || t < inputSince || t <= rotHist.at(-1)?.t) return;
    motCount += 1;
    rotNow = Math.hypot(rr?.alpha || 0, rr?.beta || 0, rr?.gamma || 0);
    if (!Number.isFinite(rotNow)) return;
    if (rotNow > 0) { hasGyro = true; gyroAt = t; }
    // 가만한 동안에는 중력의 부호만 익히고, 스윙은 나중에 같은 시각의 자세와 짝지어요.
    if (ori && rotNow < 60 && e.accelerationIncludingGravity) motion.read(e, ori.q, rotNow);
    rotHist.push({ t, rot: rotNow, acceleration: e.acceleration, accelerationIncludingGravity: e.accelerationIncludingGravity });
    while (rotHist.length && rotHist[0].t < t - 700) rotHist.shift();
    if (hasGyro) hookCheck(t);
  }

  // 낚싯대 끝이 올라가는 속도(도/초). iPhone 은 같은 값이 겹쳐 와서 이웃 표본 대신 60ms 떨어진 두 점으로 잽니다.
  function eRate(t) {
    let i = eHist.length - 1;
    while (i > 0 && eHist[i].t > t) i--;
    if (i < 1) return 0;
    const b = eHist[i];
    let a = eHist[0];
    for (i--; i >= 0; i--) {
      if (b.t - eHist[i].t >= 60) {
        a = eHist[i];
        break;
      }
    }
    const dt = (b.t - a.t) / 1000;
    return dt > 0.02 ? (b.e - a.e) / dt : 0;
  }
  function rotPeak(since, until) {
    let p = 0;
    for (const r of rotHist) if (r.t >= since && r.t <= until) p = Math.max(p, r.rot);
    return p;
  }

  // ---------- 캐스팅: 뒤로 젖혔다가 앞으로 휙 ----------
  const cast = { state: 'idle', eMax: 0, topAt: 0, peak: 0, armedAt: 0, blockUntil: 0, msg: '', prevEl: 0, rejectAt: -1e9 };
  // 막힌 동작에도 반응이 보이게: 짧은 안내
  function hint(text, ms) {
    note(text, null, ms || 1500);
  }
  function canCast(t) {
    const st = myStage();
    const on = mode === 'play' || (mode === 'tut' && TUT_CAST.has(tutStage));
    return controlsLive() && !basisAsk.manual && (st === 'ready' || st === 'wait') && t - calAt > CAL_GUARD_MS && t > cast.blockUntil && on;
  }
  function castCheck(t, el, s) {
    const prevEl = cast.prevEl;
    cast.prevEl = el;
    if (!basis) {
      cast.state = 'idle';
      return;
    }
    if (!canCast(t)) {
      cast.state = 'idle';
      // 던질 수 없는 때(찌가 날아가는 중·물고기를 올린 직후)에 젖히면 조용히 무시하지 말고 알려 줍니다.
      const st = myStage();
      if (mode === 'play' && playing() && (st === 'cast' || st === 'landed' || st === 'lost') && prevEl <= Math.max(basis.e0 + K.armDeg, K.armMin) && el > Math.max(basis.e0 + K.armDeg, K.armMin) && t - cast.rejectAt > 1500) {
        cast.rejectAt = t;
        hint('잠깐만요, 곧 던질 수 있어요');
      }
      return;
    }
    // 기다리는 중(wait)에는 챔질로 폰을 들어 올리는 동작과 겹치지 않게 예전 값(어려움)으로 둡니다.
    const KA = myStage() === 'wait' ? CTRL.hard : K;
    const waiting = myStage() === 'wait';
    const armAt = waiting ? Math.min(Math.max(basis.e0 + KA.armDeg, KA.armMin), 85) : basis.e0 + SHORT_LIFT;
    if (cast.state === 'release') return;
    if (cast.state === 'idle') {
      if (el >= armAt && prevEl < armAt) {
        cast.state = 'armed';
        cast.eMax = el;
        cast.topAt = t;
        cast.peak = 0;
        cast.armedAt = t;
        tick(900);
      }
      return;
    }
    if (el > cast.eMax) {
      cast.eMax = el;
      cast.topAt = t;
      cast.peak = 0;
    }
    // 손목을 비트는 속도 대신 실제로 낚싯대 끝이 내려오는 속도로 동작을 확인합니다.
    cast.peak = Math.max(cast.peak, -eRate(t));
    const lift = cast.eMax - basis.e0;
    if (cast.eMax - el < releaseDrop(lift, waiting, KA.releaseDeg)) return;
    const { topAt, peak } = cast;
    if (peak < (waiting ? KA.castMin : 18) || t - lastHook < 1200) {
      cast.state = 'idle';
      cast.msg = '';
      drawCastHint();
      return;
    }
    const aim = clamp(yawOf(s), -AIM_MAX, AIM_MAX);
    if (waiting && hookWin?.maybeCast && t - nibbleAt > NIBBLE_MS) {
      clearTimeout(hookWin.timer);
      hookWin = null;
    }
    // 자세와 가속도 이벤트의 순서가 다른 폰에서도 손을 뻗는 마지막 구간까지 모읍니다.
    cast.state = 'release';
    cast.timer = setTimeout(() => {
      if (cast.state !== 'release' || cast.topAt !== topAt) return;
      cast.state = 'idle';
      const now = performance.now();
      if (now - t > 500 || !canCast(now) || waiting !== (myStage() === 'wait')) {
        drawCastHint();
        return;
      }
      // 다시 던질 때는 놓는 각도를 일찍 지나도, 세기는 첫 캐스팅과 같은 구간에서 잽니다.
      const drop = releaseDrop(lift, false, KA.releaseDeg);
      const follow = waiting && cast.eMax - el < drop &&
        eHist.find(p => p.t > t && p.t <= t + FOLLOW_THROUGH_MS && cast.eMax - p.e >= drop);
      const speed = follow ? Math.max(peak, -eRate(follow.t)) : peak;
      const samples = alignCastMotion(motion, rotHist.filter(m => m.t <= t + FOLLOW_THROUGH_MS), oriBuf);
      deliverCast(castPower(samples, topAt, follow ? follow.t : t, lift, speed), aim, speed);
    }, FOLLOW_THROUGH_MS);
  }
  function deliverCast(power, aim, peak) {
    if (!send('cast', { power: round(power, 3), near: power < 0.065, aim: round(aim, 1), speed: Math.round(peak), rtt: Math.round(rtt()) })) {
      hint('연결을 확인해 주세요');
      return false;
    }
    const dist = castDist(power);
    cast.msg = `${Math.round(power * 100)}% · ≈ ${dist.toFixed(1)}m`;
    cast.blockUntil = performance.now() + 600;
    whoosh(power);
    debug(`cast power ${power.toFixed(2)} ≈${dist.toFixed(1)}m aim ${aim.toFixed(1)} peak ${Math.round(peak)}`);
    drawCastHint();
    if (mode === 'tut') tut.signal('cast', { power, peak, dist });
    return true;
  }
  // ---------- 챔질: 위로 확 ----------
  let hookWin = null;
  let lastHook = -1e9;
  let weakAt = -1e9;
  function hookCheck(t) {
    if (hookWin || !basis || basisAsk.manual || eHist.length < 2) return;
    if (mode !== 'play' && !(mode === 'tut' && TUT_HOOK.has(tutStage))) return;
    const st = myStage();
    if (!controlsLive() || (st !== 'wait' && st !== 'bite')) return;
    if (t - lastHook < 700 || t - calAt < CAL_GUARD_MS) return;
    let hit;
    let rise;
    if (hasGyro) {
      if (rotNow < K.hookDps) {
        // 입질 중에 움직였는데 모자라면 조용히 넘기지 말고 알려 줍니다.
        if (st === 'bite' && rotNow > K.hookDps * 0.55) weakHook(t);
        return;
      }
      rise = eRate(t);
      hit = rise > K.hookRise || (st === 'bite' && rotNow > K.biteRot && rise > -60);
      if (!hit && st === 'bite') {
        weakHook(t);
        return;
      }
    } else {
      rise = eRate(t);
      hit = rise > K.hookNoGyro;
    }
    if (hit) {
      hookWin = { t0: t, speed: hasGyro ? 0 : rise, maybeCast: st === 'wait' && t - nibbleAt > NIBBLE_MS };
      hookWin.timer = setTimeout(finishHook, HOOK_WIN_MS);
    }
  }
  function weakHook(t) {
    if (t - weakAt < 900) return;
    weakAt = t;
    hint('위로 더 크게 확!', 1100);
  }
  function finishHook() {
    const w = hookWin;
    if (!w) return;
    const now = performance.now();
    const ago = Math.max(0, Math.round(now - w.t0));
    // 큰 동작으로 다시 던질 때 준비 구간을 챔질로 보내면 1.5초 동안 던질 수 없게 됩니다.
    // 예신·입질은 원래 타이밍으로 처리하고, 찌를 당기기만 한 경우엔 기존 툭 동작을 유지합니다.
    if (w.maybeCast && myStage() === 'wait' && now - nibbleAt > NIBBLE_MS) {
      if (cast.state === 'armed') {
        hookWin = null; // 낚싯대를 충분히 젖힌 채 조준 중입니다.
        return;
      }
      if (ago < RECAST_WINDOW_MS && eRate(now) > 0) {
        w.timer = setTimeout(finishHook, 40);
        return;
      }
    }
    hookWin = null;
    if (ago > 700 || !controlsLive() || !['wait', 'bite'].includes(myStage())) return;
    // 자이로가 없으면 회전 기록이 비어 있으니 낚싯대 끝이 올라간 최고 속도를 보냅니다.
    const speed = Math.max(w.speed, rotPeak(w.t0 - 40, w.t0 + HOOK_WIN_MS));
    if (!send('hookset', { speed: Math.round(speed), motion: true, ago, rtt: Math.round(rtt()) })) {
      hint('연결을 확인해 주세요');
      return;
    }
    lastHook = performance.now();
    // 챔질 뒤에 이어지는 동작은 캐스팅으로 보지 않습니다.
    cast.blockUntil = performance.now() + 1500;
    whip();
    debug(`hookset speed ${Math.round(speed)} ago ${ago}`);
  }

  // ---------- 릴 감기(화면 핸들 또는 폰 돌리기) ----------
  const reel = { pending: 0, total: 0, rate: 0, lastMoveAt: 0, lastSend: performance.now(), clickAcc: 0, lastClick: 0, sentZero: true };
  const reelLive = () => controlsLive() && ['wait', 'bite', 'fight'].includes(myStage());
  function addTurns(n) {
    if (!(n > 0)) return;
    reel.pending += n;
    reel.total += n;
    reel.lastMoveAt = performance.now();
    reel.clickAcc += n;
    while (reel.clickAcc >= 0.125) {
      reel.clickAcc -= 0.125;
      const now = performance.now();
      if (now - reel.lastClick > 38) {
        reel.lastClick = now;
        click();
      }
    }
  }
  setInterval(() => {
    const now = performance.now();
    const dt = Math.max(0.02, (now - reel.lastSend) / 1000);
    reel.lastSend = now;
    const inst = reel.pending / dt;
    reel.rate = now - reel.lastMoveAt > 240 ? 0 : reel.rate * 0.45 + inst * 0.55;
    const live = reelLive();
    if (live && (reel.pending > 0 || reel.rate > 0.02)) {
      send('reel', { turns: round(reel.pending, 3), rate: round(reel.rate, 2), total: round(reel.total, 3) }, true);
      reel.sentZero = false;
    } else if (live && !reel.sentZero) {
      send('reel', { turns: 0, rate: 0, total: round(reel.total, 3) }, true);
      reel.sentZero = true;
    }
    reel.pending = 0;
    $('rateT').textContent = reel.rate.toFixed(1);
    $('spool').style.transform = `rotate(${(reel.total * 360) % 360}deg)`;
  }, REEL_MS);

  // 화면 핸들: 손가락으로 원을 그리면 각도를 이어 붙여 바퀴 수를 셉니다. 처음 60° 로 방향을 정하고 그 방향만 셉니다.
  const dial = { active: false, last: 0, acc: 0, lock: 0, wrong: 0, id: null };
  function dialAngle(e) {
    const r = $('dial').getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    return { a: Math.atan2(dy, dx), rr: Math.hypot(dx, dy) / (r.width / 2) };
  }
  function setArm(a) {
    $('arm').style.transform = `rotate(${((a + Math.PI / 2) / RD).toFixed(1)}deg)`;
  }
  $('dial').addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (dial.active || holdReel.on || !reelLive()) return;
    audio();
    try { $('dial').setPointerCapture(e.pointerId); } catch (err) {}
    const { a, rr } = dialAngle(e);
    Object.assign(dial, { active: true, last: rr < K.dialDead ? null : a, acc: 0, lock: 0, wrong: 0, id: e.pointerId });
    if (dial.last != null) setArm(a);
  });
  $('dial').addEventListener('pointermove', (e) => {
    if (!dial.active || e.pointerId !== dial.id || !reelLive()) return;
    // 한 화면 갱신에 여러 점이 묶여 오면 하나씩 읽어 정상 회전을 순간이동으로 버리지 않습니다.
    const points = e.getCoalescedEvents?.();
    if (points?.length) for (const point of points) moveDial(point);
    else moveDial(e);
  });
  function moveDial(e) {
    const { a, rr } = dialAngle(e);
    // 중심점에서는 각도가 정해지지 않습니다. 가장자리로 돌아온 첫 점부터 다시 잽니다.
    if (rr < K.dialDead) { dial.last = null; return; }
    const d = dial.last == null ? 0 : wrap(a - dial.last);
    dial.last = a;
    setArm(a);
    if (!d || Math.abs(d) > K.dialJump) return;
    // 쉬움: 방향을 가리지 않고 어떻게 휘저어도 감깁니다. 보통·어려움: 처음 움직인 방향만 셉니다(보통은 조금만 돌려도 정함).
    if (!K.dialLock) {
      addTurns(Math.abs(d) / TAU);
      return;
    }
    if (!dial.lock) {
      dial.acc += d;
      if (Math.abs(dial.acc) > K.dialLock) {
        dial.lock = Math.sign(dial.acc);
        addTurns(Math.abs(dial.acc) / TAU);
      }
      return;
    }
    if (d * dial.lock > 0) {
      addTurns(Math.abs(d) / TAU);
      dial.wrong = 0;
    } else {
      dial.wrong += Math.abs(d);
      if (dial.wrong > 1.2) {
        $('dialHint').textContent = '한 방향으로 계속 돌려요';
        $('dialHint').classList.add('warn');
      }
    }
  }
  const endDial = (e) => {
    if (!dial.active || (e && e.pointerId !== dial.id)) return;
    dial.active = false;
    dial.id = null;
    $('dialHint').classList.remove('warn');
    drawDialHint();
  };
  $('dial').addEventListener('pointerup', endDial);
  $('dial').addEventListener('pointercancel', endDial);
  $('dial').addEventListener('lostpointercapture', endDial);

  // 폰 돌리기(실험): 폰 끝으로 원을 그리면 그 각도를 이어 붙입니다.
  const mc = { on: false, mean: null, last: null, acc: 0, lock: 0, lastT: 0 };
  function motionCrank(t, s) {
    if (!mc.on) return;
    const st = myStage();
    if (!controlsLive() || holdReel.on || dial.active || (st !== 'wait' && st !== 'fight')) {
      mc.last = null;
      return;
    }
    const k = mc.mean ? Math.min(1, (t - mc.lastT) / 500) : 1;
    mc.lastT = t;
    mc.mean = mc.mean ? mc.mean.map((m, i) => m + (s[i] - m) * k) : s.slice();
    const dr = s[0] - mc.mean[0];
    const du = s[1] - mc.mean[1];
    if (Math.hypot(dr, du) < 0.05) {
      mc.last = null;
      return;
    }
    const a = Math.atan2(du, dr);
    if (mc.last != null) {
      const d = wrap(a - mc.last);
      if (Math.abs(d) < 1.2) {
        if (!mc.lock) {
          mc.acc += d;
          if (Math.abs(mc.acc) > 1.5) mc.lock = Math.sign(mc.acc);
        } else if (d * mc.lock > 0) addTurns(Math.abs(d) / TAU);
      }
    }
    mc.last = a;
  }
  function setMotionCrank(on) {
    mc.on = on;
    Object.assign(mc, { mean: null, last: null, acc: 0, lock: 0 });
    $('btnMotion').classList.toggle('on', mc.on);
    $('btnMotion').textContent = mc.on ? '폰 돌려서 감기 켜짐' : '폰 돌려서 감기 (실험)';
    drawDialHint();
  }
  $('btnMotion').addEventListener('click', () => setMotionCrank(diff === 'hard' && !mc.on));

  // ---------- 서버까지 왕복 시간 ----------
  const rtts = [];
  function measureRtt() {
    if (!socket.connected) return;
    const t0 = performance.now();
    socket.timeout(2000).emit('ping_rtt', t0, (err) => {
      if (err) return;
      rtts.push(performance.now() - t0);
      if (rtts.length > 7) rtts.shift();
    });
  }
  function rtt() {
    if (!rtts.length) return 80;
    const s = [...rtts].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  }
  setInterval(measureRtt, 1500);

  // ---------- 소리 ----------
  let actx = null;
  let noiseBuf = null;
  let smp = null;
  // 폰은 손에 바로 오는 소리 3개만 녹음으로(파일 3개): 던질 때 휙, 감을 때 딸깍(한 벌만), 입질·점프 풍덩. 나머지는 합성음 그대로.
  const PHONE_SFX = {
    'swing/cast': SFX['swing/cast'],
    'swing/reel-click': { file: SFX['swing/reel-click'].files[0], gain: SFX['swing/reel-click'].gain },
    'water/splash-small': SFX['water/splash-small']
  };
  // 시험용 집계
  const sfxStat = (window.__fishingPhoneSfx = { played: {}, synth: {} });
  function P(name, opts) {
    const a = audio();
    const ok = !!(a && smp && a.state === 'running' && smp.play(name, opts));
    const m = ok ? sfxStat.played : sfxStat.synth;
    m[name] = (m[name] || 0) + 1;
    return ok;
  }
  function audio() {
    if (!actx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      actx = new AC();
      smp = createSamples(actx, null, { manifest: PHONE_SFX });
      smp.preload(['swing/', 'water/']);
      noiseBuf = actx.createBuffer(1, actx.sampleRate, actx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (actx.state === 'suspended') actx.resume();
    return actx;
  }
  function tone(freq, dur, gain, type, to, at) {
    const a = audio();
    if (!a) return;
    const t = a.currentTime + (at || 0);
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(speaker(a));
    o.start(t);
    o.stop(t + dur + 0.02);
  }
  function noise(dur, freq, q, gain, opts = {}) {
    const a = audio();
    if (!a) return;
    const t = a.currentTime + (opts.at || 0);
    const src = a.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    const f = a.createBiquadFilter();
    f.type = opts.type || 'bandpass';
    f.frequency.setValueAtTime(freq, t);
    if (opts.sweep) f.frequency.exponentialRampToValueAtTime(opts.sweep, t + dur);
    f.Q.value = q;
    const g = a.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + (opts.attack || 0.004));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(speaker(a));
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }
  const tick = (f) => tone((f || 1000) * 0.78, 0.05, 0.085);
  const click = () => { if (P('swing/reel-click', { gain: 0.44, rate: 1 })) return; noise(0.018, 2600, 3, 0.12); };
  const whoosh = (p) => {
    if (P('swing/cast', { gain: 0.35 + 0.31 * p, rate: 0.94 + 0.14 * p })) return;
    noise(0.4 + p * 0.25, 600, 0.8, 0.16 + p * 0.2, { sweep: 2400, attack: 0.06 });
    for (let i = 0; i < 6; i++) noise(0.025, 2700, 3, 0.04, { at: 0.15 + i * (0.05 + p * 0.03) });
  };
  const whip = () => noise(0.12, 1600, 0.9, 0.22, { sweep: 500 });
  const plop = () => { tone(500, 0.12, 0.16, 'sine', 170); noise(0.3, 900, 0.6, 0.12, { attack: 0.01 }); };
  const nibbleSnd = () => tone(620, 0.06, 0.13, 'sine', 480);
  const biteSnd = () => { if (P('water/splash-small', { gain: 0.88, rate: 0.9 })) return; tone(300, 0.25, 0.25, 'sine', 95); noise(0.5, 700, 0.7, 0.26, { attack: 0.02 }); };
  const hookedSnd = () => { tone(190, 0.25, 0.21, 'triangle', 90); noise(0.12, 1500, 0.7, 0.13, { sweep: 600 }); };
  const snapSnd = () => { noise(0.06, 2500, 0.6, 0.24); tone(990, 0.12, 0.11, 'triangle', 300); };
  const splashSnd = () => { if (P('water/splash-small', { gain: 0.52 })) return; noise(0.5, 900, 0.5, 0.23, { attack: 0.01 }); };
  // 드랙 소리(줄이 풀릴 때 지이익)
  let dragNode = null;
  let dragUntil = 0;
  function dragSound(on, T) {
    const a = audio();
    if (!a) return;
    if (!dragNode) {
      const o = a.createOscillator();
      o.type = 'square';
      o.frequency.value = 50;
      const f = a.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 1900;
      f.Q.value = 0.9;
      const g = a.createGain();
      g.gain.value = 0;
      o.connect(f).connect(g).connect(speaker(a));
      o.start();
      dragNode = { o, g };
    }
    if (on) {
      dragUntil = performance.now() + 220;
      dragNode.o.frequency.setTargetAtTime(40 + T * 40, a.currentTime, 0.05);
      dragNode.g.gain.setTargetAtTime(0.04 + Math.max(0, T - 0.8) * 0.18, a.currentTime, 0.03);
    }
  }
  setInterval(() => {
    if (dragNode && actx && performance.now() > dragUntil) dragNode.g.gain.setTargetAtTime(0, actx.currentTime, 0.05);
  }, 100);
  audio(); // 컨텍스트를 미리 만들어 두어야 녹음 3개를 대기 중에 받아 둘 수 있음(재생은 첫 탭에서 깨움)
  // ---------- 기준 자세: 따로 맞추는 화면 없이, 폰이 잠깐 가만히 있을 때 저절로 잡습니다 ----------
  // 시작하고 처음 가만한 순간(최대 2.5초 기다린 뒤에는 그 자세 그대로)에 잡고, '다시 맞추기'는 0.5초 뒤 가만할 때 다시 잡습니다.
  const basisAsk = { on: true, at: 0, manual: false };
  function maybeAutoBasis(t) {
    // 입장할 때 폰을 세워 화면을 읽었다면, 처음 수평으로 낮춰 멈춘 높이만 다시 잡습니다.
    const settle = !basisAsk.on;
    if (settle && (!basis?.settle || cast.state !== 'idle' || myStage() !== 'ready')) return;
    // 입장 화면을 벗어나면 시작합니다. 입질을 기다리거나 릴을 감다가 재접속해도 기준축이 필요합니다.
    if (!basisAsk.manual && !((mode === 'play' || mode === 'tut') && playing())) {
      basisAsk.at = 0;
      return;
    }
    if (!basisAsk.at) basisAsk.at = t;
    if (t - basisAsk.at < 400 || oriBuf.length < 3) return;
    const ref = oriBuf[oriBuf.length - 1].top;
    if (settle) {
      const angle = elevOf(inBasis(basis, ref));
      if (angle < -10 || angle > 45 || t - oriBuf[0].t < 300) return;
    }
    // 가만히 있고, 폰을 세워 들여다보는 자세(윗부분이 거의 하늘)가 아닐 때
    const still = oriBuf.every((o) => dot(o.top, ref) > 0.997) && (!hasGyro || rotNow < 40) && ref[1] < 0.94;
    if (still || (!settle && t - basisAsk.at > 2500)) captureBasis(settle);
  }
  function captureBasis(keepHeading) {
    const t = performance.now();
    let src = oriBuf.filter((o) => o.t >= t - 250);
    if (!src.length && ori) src = [ori];
    if (!src.length) return;
    const top = norm(src.reduce((a, o) => add(a, o.top), [0, 0, 0]));
    const face = norm(src.reduce((a, o) => add(a, o.face), [0, 0, 0]));
    if (!keepHeading) {
      basis = makeBasis(top, face);
      calAt = t;
    }
    // 화면의 기본 각도는 좁은 범위로 제한하지만, 손이 실제로 들린 높이는
    // 쥐고 있던 자세에서 잽니다. 세워 쥔 폰도 준비선을 아래에서 통과할 수 있습니다.
    const rest = clamp(elevOf(inBasis(basis, top)), -45, 75);
    basis.e0 = clamp(rest, -10, 45);
    basis.offset = rest - basis.e0;
    basis.settle = !keepHeading && !basisAsk.manual && basis.offset > 0;
    nextPoseAt = 0;
    eHist.length = 0;
    rotHist.length = 0;
    cast.prevEl = basis.e0;
    cast.state = 'idle';
    basisAsk.on = false;
    drawCastHint();
    if (mode === 'tut') tutRefresh();
    // 큰 화면은 이 신호로 낚싯대 기준을 다시 잡습니다. 이 뒤의 pose 는 새 기준축 값입니다.
    pendingCal = !send('calibrate', { e0: round(basis.e0, 1) });
    if (basisAsk.manual) {
      basisAsk.manual = false;
      tone(1320, 0.12, 0.3);
      note('맞췄어요');
    }
    debug(`calibrate e0 ${basis.e0.toFixed(1)} f=${basis.f.map((x) => x.toFixed(2))}`);
  }
  // 선택: 머리의 '다시 맞추기' (TV 쪽을 보고 낚싯대처럼 쥔 뒤 누릅니다)
  function recalibrate() {
    resetControls();
    Object.assign(basisAsk, { on: true, at: performance.now() + 500, manual: true });
    note('잠깐 그대로!');
  }

  // ---------- 화면 ----------
  const STAGE_TEXT = {
    ready: ['던지세요', '살짝 들었다 내리면 코앞에, 팔을 뻗으면 멀리!'],
    cast: ['날아가요', ''],
    wait: ['기다려요', ''],
    bite: ['지금! 위로 확!', ''],
    fight: ['핸들을 돌려요', ''],
    landed: ['잡았다!', ''],
    lost: ['다시 던져요', '']
  };
  let lastStage = null;
  let waitSince = 0;
  let waitHinted = false;
  let fight = { value: 0, dist: 0, drag: false, run: false, side: 0, at: 0 };
  let nibbleAt = -1e9;
  function setStatus(t, b, cls) {
    $('stT').textContent = t;
    $('stB').textContent = b || '';
    $('status').className = `status${cls ? ` ${cls}` : ''}`;
  }
  function showPlay() {
    if (!tutChecked && gotOri) {
      tutChecked = true;
      if (tut.firstTime()) {
        startTutorial();
        return;
      }
    }
    mode = 'play';
    show('vPlay');
    updatePlay(true);
  }
  function updatePlay(force) {
    if (mode !== 'play') return;
    const st = myStage() || 'ready';
    const info = myInfo() || {};
    $('myKg').textContent = formatKg(info.total);
    $('myCnt').textContent = info.count || 0;
    $('myBest').textContent = info.best ? formatKg(info.best.weight) : '-';
    if (st !== lastStage || force) {
      const prev = lastStage;
      lastStage = st;
      const [t, b] = STAGE_TEXT[st] || ['', ''];
      setStatus(t, b, st === 'bite' ? 'hot' : st === 'landed' ? 'good' : '');
      $('gauge').classList.toggle('hidden', st !== 'ready');
      $('castHint').classList.toggle('hidden', st !== 'ready' && st !== 'wait');
      $('bob').classList.toggle('hidden', !(st === 'wait' || st === 'bite' || st === 'cast'));
      $('bob').classList.toggle('under', st === 'bite');
      $('tension').classList.toggle('hidden', st !== 'fight');
      $('dialWrap').classList.toggle('hidden', !(st === 'wait' || st === 'bite' || st === 'fight'));
      $('dialWrap').classList.toggle('compact', st !== 'fight');
      $('btnMotion').classList.toggle('hidden', !gotOri || diff !== 'hard');
      const canReel = st === 'wait' || st === 'bite' || st === 'fight';
      $('pads').classList.toggle('hidden', !canReel);
      $('btnReel').disabled = !canReel;
      $('btnTwitch').disabled = st !== 'wait';
      if (!canReel) resetReel();
      if (st === 'wait') waitSince = performance.now();
      waitHinted = false;
      for (const id of ['btnReel', 'btnTwitch']) $(id).style.opacity = $(id).disabled ? 0.4 : 1;
      if (st === 'ready') cast.msg = '';
      // The display can finish lifting the fish before the result timer runs out.
      if ((prev === 'landed' && st === 'ready') || st === 'cast') {
        clearTimeout($('card')._t);
        $('card').classList.remove('on');
      }
      if (prev === 'fight' && st !== 'fight') dragSound(false);
      if (st !== 'fight') fight = { value: 0, dist: 0, drag: false, run: false, side: 0, at: 0 };
      drawCastHint();
      drawDialHint();
      if (st === 'fight') drawTension();
    }
  }
  let castHintKo = false; // 화면 글자는 번역돼 있으므로 글자 비교 대신 이 표시로 '이제 앞으로 휙!' 인지 봅니다
  function drawCastHint() {
    let t = '';
    if (cast.state === 'armed') t = '앞으로 내려 던지세요';
    else if (cast.msg) t = cast.msg;
    else if (myStage() === 'ready') t = basis ? '폰 끝을 살짝 들었다가 앞으로 내리세요.' : '폰 끝을 큰 화면 쪽으로 향하고 잠시 멈추세요.';
    castHintKo = cast.state === 'armed';
    $('castHint').textContent = t;
  }
  function drawDialHint() {
    const h = $('dialHint');
    if (h.classList.contains('warn')) return;
    h.textContent = myStage() === 'fight' ? '원을 그려요' : '';
  }
  function drawGauge(el) {
    if ($('gauge').classList.contains('hidden') || !basis) return;
    const e0 = basis ? basis.e0 : 15;
    const e = clamp(el, -10, 190) * RD;
    $('rodLine').setAttribute('x2', (Math.cos(e) * 88).toFixed(1));
    $('rodLine').setAttribute('y2', (-Math.sin(e) * 88).toFixed(1));
    const a0 = (e0 + SHORT_LIFT) * RD;
    const a1 = 170 * RD;
    $('zoneBack').setAttribute('d', `M ${(Math.cos(a0) * 96).toFixed(1)} ${(-Math.sin(a0) * 96).toFixed(1)} A 96 96 0 0 0 ${(Math.cos(a1) * 96).toFixed(1)} ${(-Math.sin(a1) * 96).toFixed(1)}`);
    $('rodLine').setAttribute('stroke', cast.state === 'armed' ? 'var(--c)' : '#fff');
    if (cast.state === 'armed' && !castHintKo) drawCastHint();
  }
  function drawTension() {
    const v = fight.value;
    $('tfill').style.width = `${(clamp(v, 0, 1.1) / 1.1) * 100}%`;
    $('tbar').classList.toggle('hot', v > 0.85);
    $('tDist').textContent = `${(fight.dist || 0).toFixed(1)}m`;
    let label = '장력';
    let cls = '';
    if (v > 0.92) {
      label = '위험! 멈춰요';
      cls = 'hot';
    } else if (fight.drag || fight.run) {
      label = '달린다! 잠깐 멈춰요';
      cls = v > 0.8 ? 'hot' : '';
    } else if (v < 0.1) {
      label = '느슨해요! 감아요';
    } else label = '좋아요, 감아요';
    $('tLabel').textContent = label;
    setStatus('파이팅!', '', cls);
    const sh = $('sideHint');
    const lean = !fight.side || diff !== 'hard' ? '' : fight.side < 0 ? 'right' : 'left';
    if (sh.dataset.lean !== lean) {
      sh.dataset.lean = lean;
      sh.textContent = lean ? T(lean === 'right' ? '폰을 오른쪽으로 눕혀요' : '폰을 왼쪽으로 눕혀요') : '';
    }
  }

  function showCard(kind, k, n, w, s, ms, species) {
    const fish = Object.hasOwn(SPECIES, species) ? SPECIES[species] : null;
    const rarity = fish?.rarity;
    const img = $('cardFish');
    img.hidden = true;
    img.onload = fish ? () => { img.hidden = false; } : null;
    if (fish) img.src = '/fishing/portraits/' + fish.id + '.webp';
    else img.removeAttribute('src');
    const c = $('card');
    c.className = 'card ' + (kind === 'good' ? 'caught' : kind);
    $('cardK').textContent = k;
    if (RARITY_NAMES[rarity]) {
      const badge = document.createElement('span');
      badge.dataset.rarity = rarity;
      badge.textContent = T(RARITY_NAMES[rarity]);
      $('cardK').prepend(badge);
    }
    $('cardN').textContent = n;
    $('cardW').innerHTML = w || '';
    $('cardS').textContent = s || '';
    void c.offsetWidth;
    c.classList.add('on');
    clearTimeout(c._t);
    c._t = setTimeout(() => c.classList.remove('on'), ms || 2600);
  }

  function showJoining() {
    $('msgT').textContent = '들어가는 중…';
    $('msgB').textContent = '큰 화면과 연결하고 있어요.';
    show('vMsg');
  }

  function render() {
    if (!me) return;
    if (mode === 'start' || mode === 'connecting' || mode === 'msg') return;
    if (mode === 'tut') {
      tutRefresh();
      return;
    }
    if (playing()) {
      if (mode !== 'play') showPlay();
      else updatePlay();
      return;
    }
    // 자리 배정과 그 자리가 포함된 첫 스냅샷 사이에는 입장 화면을 유지합니다.
    mode = 'idle';
    showJoining();
  }
  function sensorsChanged() {
    clearTimeout(sensorTimer);
    sensorHelpOn = false;
    if (mode === 'msg' && !$('btnSensor').hidden) mode = 'idle';
    if (mode === 'play' && !tutChecked) mode = 'idle';
    render();
  }
  function sensorHelp(text) {
    sensorHelpOn = true;
    message('동작 센서를 확인해 주세요', text);
    $('btnSensor').hidden = false;
    $('btnSensor').disabled = false;
  }
  async function connectSensors() {
    clearTimeout(sensorTimer);
    $('btnSensor').disabled = true;
    const permission = await requestMotionPermission();
    if (!window.isSecureContext) {
      sensorHelp('방향 센서를 사용하려면 HTTPS 주소로 열어 주세요.');
    } else if (permission === 'denied') {
      sensorHelp('브라우저의 사이트 설정에서 동작 및 방향 접근을 허용한 뒤 다시 연결하세요.');
    } else if (permission !== 'granted' || !window.DeviceOrientationEvent) {
      sensorHelp('방향 센서가 필요해요. 폰의 Safari 또는 Chrome에서 열어 주세요.');
    } else {
      window.addEventListener('deviceorientation', onOrientation);
      window.addEventListener('devicemotion', onMotion);
      if (sensorHelpOn) $('msgB').textContent = '폰을 살짝 기울여 주세요.';
      sensorTimer = setTimeout(() => {
        if (!gotOri) sensorHelp('방향 값이 없어요. 폰을 기울이거나 동작 권한을 확인하고 다시 연결하세요.');
      }, SENSOR_WAIT_MS);
    }
  }

  setInterval(() => {
    if (mode !== 'play') return;
    if (myStage() === 'wait' && performance.now() - nibbleAt > 600) $('bob').classList.remove('nib');
    // 물고기가 안 오는 자리에 던졌을 때: 한참 기다리게 두지 말고 다시 던지라고 알려 줍니다.
    if (myStage() === 'wait' && !waitHinted && performance.now() - Math.max(waitSince, nibbleAt) > WAIT_HINT_MS) {
      waitHinted = true;
      cast.msg = '안 오네요, 다시 던져요';
      drawCastHint();
    }
  }, 250);

  // ================================================================
  // 난이도(언제든 바꿈) · 설정 시트
  // ================================================================
  const DIFF = { easy: '쉬움', normal: '보통', hard: '어려움' };
  // 누가 바꿨는지 알려고 큰 화면 설정의 '마지막 변경'을 먼저 받아 둡니다(ps 보다 먼저 듣도록 위에서 등록).
  let lastChange = null;
  const keepLast = (st) => { if (st && st.last && st.last.key) lastChange = st.last; };
  socket.on('game_state', (s) => keepLast(s && s.settings));
  socket.on('msg', (m) => { if (m && m.type === 'pcg-settings') keepLast(m.settings); });
  const ps = createPhoneSettings({ socket });
  ps.attach(socket);
  ps.mount($('sheetSet'));
  let knownDiff = null;
  ps.onChange((vals, info) => {
    const d = vals.difficulty;
    if (!d) return;
    $('setLbl').textContent = DIFF[d] || d;
    $('btnSet').dataset.diff = d;
    diff = CTRL[d] ? d : 'easy';
    K = CTRL[diff];
    if (mc.on && diff !== 'hard') setMotionCrank(false);
    if (mode === 'play') updatePlay(true);
    if (knownDiff && knownDiff !== d) {
      const by = info && info.chose ? 'me' : lastChange && lastChange.key === 'difficulty' ? lastChange.by : null;
      const mine = by === 'me' || (me && Number(by) === me.slot);
      // 내가 고른 것은 시트 안에 바로 보이므로 짧게, 남이 바꾼 것은 누가 바꿨는지와 함께 알립니다.
      if (mine) note(T('난이도 {d}', { d: DIFF[d] }), d);
      else if (Number(by) > 0) note(T('{n}P가 난이도를 {d}으로 바꿨어요', { n: Number(by), d: DIFF[d] }), d);
      else note(T('큰 화면에서 난이도를 {d}으로 바꿨어요', { d: DIFF[d] }), d);
    }
    knownDiff = d;
  });
  let noteTimer = null;
  function note(text, level, ms) {
    const n = $('note');
    n.textContent = text;
    if (level) n.dataset.diff = level;
    else delete n.dataset.diff;
    n.classList.add('on');
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => n.classList.remove('on'), ms || 2600);
  }
  function openSheet() {
    sheetOpen = true;
    resetControls();
    audio();
    $('sheet').classList.remove('hidden');
    requestAnimationFrame(() => $('sheet').classList.add('on'));
  }
  function closeSheet() {
    sheetOpen = false;
    const sh = $('sheet');
    if (!sh || sh.classList.contains('hidden')) return;
    sh.classList.remove('on');
    setTimeout(() => sh.classList.add('hidden'), 220);
  }
  $('btnSet').addEventListener('click', openSheet);
  $('btnSheetClose').addEventListener('click', closeSheet);
  $('sheet').addEventListener('click', (e) => { if (e.target === $('sheet')) closeSheet(); });

  // ================================================================
  // 연습(튜토리얼): 저절로 시작하지 않습니다. 설정의 '튜토리얼 다시 하기' 링크(또는 ?tut=1)로만, 2단계 한 줄씩.
  // 같은 호수에서 진짜로 해 봅니다: 던지고 챔질 → 감아 올리기. 큰 화면은 msg {type:'tut', stage} 를 받고
  // 작은 물고기를 데려와 톡톡 두 번 뒤 꼭 물게 합니다.
  // ================================================================
  const TUT_CAST = new Set(['hook', 'reel']);
  const TUT_HOOK = new Set(['hook', 'reel']);
  let tutStage = null;
  let tutView = null; // 단계 안 작은 화면 { bob, cue }
  function sendTutStage() {
    send('msg', { type: 'tut', stage: tut.isRunning() ? tutStage : null });
  }
  function tutCue(text, cls) {
    if (!tutView || !tutView.cue) return;
    tutView.cue.textContent = text;
    tutView.cue.className = `tcue${cls ? ` ${cls}` : ''}`;
  }
  // 게임 상태가 바뀔 때 연습 화면을 맞춥니다.
  function tutRefresh() {
    if (!tutView) return;
    const st = myStage();
    if (tutView.bob) tutView.bob.classList.toggle('under', st === 'bite');
    if (tutView.reel) {
      const live = st === 'fight';
      $('tension').classList.toggle('dim', !live);
      if (!live) tutCue(st === 'bite' ? '지금! 위로 확!' : st === 'wait' ? '물면 위로 확!' : st === 'ready' ? '먼저 던져요' : '…', st === 'bite' ? 'hot' : '');
      else tutCue('', '');
      return;
    }
    if (tutStage !== 'hook') return;
    const t = performance.now();
    if (st === 'ready') tutCue(basis ? '폰 끝을 살짝 들었다가 앞으로 내리세요.' : '폰 끝을 큰 화면 쪽으로 향하고 잠시 멈추세요.');
    else if (st === 'cast') tutCue('날아가요');
    else if (st === 'wait' && t - nibbleAt > NIBBLE_MS) tutCue('찌를 지켜봐요');
    else if (st === 'bite') tutCue('지금! 위로 확!', 'hot');
    else if (st === 'fight') tutCue('걸렸다!', 'good');
  }
  const TUT_STEPS = [
    {
      id: 'hook', title: '던지고 챔질', body: '휙 던지고, 찌가 쑥 들어가면 위로 확!',
      waitFor: 'hooked', okText: '걸렸다!',
      render(stage) {
        const box = document.createElement('div');
        box.className = 'tview';
        // 실제 찌를 옮겨서 연습과 본 게임의 입질 깊이와 타이밍을 맞춥니다.
        const bob = $('bob');
        const home = bob.parentNode;
        const next = bob.nextSibling;
        const cue = document.createElement('div');
        cue.className = 'tcue';
        bob.classList.remove('hidden');
        box.append(bob, cue);
        stage.append(box);
        tutView = { bob, cue };
        tutRefresh();
        return () => {
          home.insertBefore(bob, next && next.parentNode === home ? next : null);
          bob.classList.add('hidden');
          tutView = null;
        };
      }
    },
    {
      id: 'reel', title: '감아 올리기', body: '핸들을 돌려 감아요',
      waitFor: 'landed', okText: '잡았다!',
      render(stage) {
        const dw = $('dialWrap');
        const tn = $('tension');
        const home = [[dw, dw.parentNode, dw.nextSibling], [tn, tn.parentNode, tn.nextSibling]];
        const box = document.createElement('div');
        box.className = 'treel';
        const cue = document.createElement('div');
        cue.className = 'tcue';
        box.append(cue, tn, dw);
        stage.append(box);
        dw.classList.remove('hidden', 'compact');
        tn.classList.remove('hidden');
        tutView = { cue, reel: true };
        if (myStage() === 'fight') drawTension();
        tutRefresh();
        return () => {
          for (const [el, parent, next] of home) parent.insertBefore(el, next && next.parentNode === parent ? next : null);
          tn.classList.remove('dim');
          tutView = null;
        };
      }
    }
  ];
  const tut = createTutorial({
    key: 'fishing',
    socket,
    steps: TUT_STEPS,
    onStep: (i, step) => {
      tutStage = step.id;
      tutRefresh();
      sendTutStage();
    },
    onDone: () => {
      tutStage = null;
      tutView = null;
      sendTutStage();
      mode = 'idle';
      render();
    }
  });
  // 큰 화면이 알려 준 결과를 연습 단계에 맞춰 풉니다.
  function tutResult(r) {
    if (r.fish) {
      tut.signal('landed', r);
      return;
    }
    if (r.kind === 'early') tut.fail('아직이에요!');
    else if (r.kind === 'miss' && r.why === 'early') tut.fail('너무 일찍이에요');
    else if (r.kind === 'miss') tut.fail('조금 늦었어요');
    else if (r.kind === 'unhook' || r.kind === 'break') tut.fail('놓쳤어요');
  }
  function startTutorial() {
    if (tut.isRunning()) return;
    closeSheet();
    mode = 'tut';
    show('vPlay');
    tut.run();
  }
  // 설정 시트의 '튜토리얼 다시 하기'
  tut.link($('sheetLinks'), {
    before: () => {
      closeSheet();
      if (!me || !playing()) {
        note('낚시 화면에서 다시 눌러요');
        return false;
      }
      mode = 'tut';
      show('vPlay');
      return true;
    }
  });

  // ---------- 소켓 ----------
  // 재접속 때 assigned만으로 이전 자리에 조작을 보내지 않습니다.
  // 새 큰 화면에서 내 자리가 담긴 첫 game_state를 받아야 다시 시작합니다.
  function suspendSession() {
    resetControls();
    state = { phase: 'lobby' };
    lastStage = null;
    pendingCal = Boolean(basis);
  }
  socket.on('connect', () => {
    measureRtt();
    banner('');
    socket.emit('join', { role: 'controller', room: ROOM, token });
  });
  socket.on('disconnect', () => {
    if (me) banner('서버 연결이 끊겼어요. 다시 잇는 중…');
    suspendSession();
    me = null;
  });
  socket.on('assigned', (p) => {
    if (!p || p.game !== 'fishing') {
      const code = encodeURIComponent((p && p.code) || ROOM);
      const g = p && p.game;
      location.replace(`${!g || g === 'baseball' ? '/play/' : `/play/${g}/`}?room=${code}`);
      return;
    }
    me = p;
    noRoomTries = 0;
    document.documentElement.style.setProperty('--c', p.color);
    $('me').textContent = p.name;
    if (tut.isRunning()) {
      tut.setColor(p.color);
      sendTutStage();
    }
    if (sensorHelpOn) return;
    if (mode === 'connecting' || mode === 'msg') mode = 'idle';
    render();
  });
  // 들어온 뒤에 이름을 적어도 위쪽 표시가 큰 화면과 같아지게 합니다.
  socket.on('players', (d) => {
    const mine = me && d?.players?.find((p) => p.slot === me.slot);
    if (mine) $('me').textContent = mine.name;
  });
  socket.on('display_status', ({ connected } = {}) => {
    displayOnline = Boolean(connected);
    if (!displayOnline) suspendSession();
    banner(connected ? '' : '큰 화면이 꺼져 있어요. 다시 열리면 이어서 해요.');
    // 큰 화면이 새로고침되면 연습 단계를 다시 알려 줍니다(물고기 데려오기 등).
    if (connected && tut.isRunning()) setTimeout(sendTutStage, 300);
  });
  socket.on('no_room', () => {
    // 서버가 막 다시 떴으면 큰 화면이 같은 코드로 방을 다시 만들 때까지 잠깐 기다립니다.
    if (noRoomTries++ < 15) {
      if (!sensorHelpOn) message('방에 다시 연결하는 중', '잠시만 기다려 주세요.');
      setTimeout(() => socket.connected && socket.emit('join', { role: 'controller', room: ROOM, token }), 2000);
      return;
    }
    message('방을 찾을 수 없어요', '큰 화면의 QR을 다시 찍어 주세요.');
  });
  socket.on('room_full', (d) => message(`${(d && d.max) || 30}명이 꽉 찼어요`, '빈자리가 생기면 다시 찍어 주세요.'));
  socket.on('replaced', () => message('다른 탭에서 열었어요', '마지막으로 연 화면에서 조작해요.'));
  socket.on('room_closed', () => message('방이 닫혔어요', '큰 화면의 새 QR을 찍어 주세요.'));

  socket.on('game_state', (s) => {
    if (!displayOnline || !me) return;
    const prevPhase = state.phase;
    state = s && typeof s === 'object' ? s : { phase: 'lobby' };
    stateAt = performance.now();
    if (pendingCal && basis && playing()) pendingCal = !send('calibrate', { e0: round(basis.e0, 1) });
    const open = (p) => p === 'open' || p === 'playing';
    if (open(state.phase) && !open(prevPhase)) {
      lastStage = null;
      cast.msg = '';
      $('card').classList.remove('on');
    }
    render();
  });

  socket.on('cue', (c) => {
    const kind = c && c.kind;
    if (kind === 'calibrated') return;
    if (kind === 'landed') {
      plop();
      cast.msg = c.dist ? T('약 {d}m', { d: c.dist }) : '';
      drawCastHint();
    } else if (kind === 'nibble') {
      nibbleAt = performance.now();
      const bob = $('bob');
      bob.classList.remove('nib');
      void bob.getBoundingClientRect();
      bob.classList.add('nib');
      nibbleSnd();
      // 마지막 톡톡(쉬움·보통)은 "곧 쑥 들어가요" 로 다음이 입질임을 미리 알려 줍니다.
      if (c.last) {
        setStatus('곧 물어요!', '', '');
        tutCue('곧 물어요!');
      } else {
        setStatus('톡톡… 참아요', '', '');
        tutCue('톡톡… 참아요');
      }
    } else if (kind === 'hooked') {
      hookedSnd();
      setStatus('걸렸다! 돌려요', '', 'good');
      if (mode === 'tut') tut.signal('hooked', c);
    } else if (kind === 'jump') {
      splashSnd();
      setStatus('점프!', '', 'hot');
    } else if (kind === 'slack') {
      setStatus('느슨해요! 감아요', '', 'hot');
    } else if (kind === 'back') {
      cast.msg = '다시 던져요';
      drawCastHint();
    }
  });

  socket.on('bite', () => {
    nibbleAt = performance.now();
    biteSnd();
    setStatus('지금! 위로 확!', '', 'hot');
    $('bob').classList.add('under');
    tutCue('지금! 위로 확!', 'hot');
  });

  socket.on('tension', (d) => {
    if (!d) return;
    if (!d.fish) {
      fight.value = 0;
      dragSound(false);
      return;
    }
    fight = { value: Number(d.value) || 0, dist: Number(d.dist) || 0, drag: Boolean(d.drag), run: Boolean(d.run), side: Number(d.side) || 0, at: performance.now() };
    if ((mode === 'play' || mode === 'tut') && myStage() === 'fight') drawTension();
    dragSound(fight.drag, fight.value);
  });

  socket.on('result', (r) => {
    r = r || {};
    if (r.kind === 'final') return; // 대기 화면에서 순위를 보여 줍니다
    if (mode === 'tut') tutResult(r);
    if (r.kind === 'early' && r.soft) {
      // 쉬운 난이도: 일찍 챘지만 물고기는 그대로(놀라지 않음)
      tone(700, 0.08, 0.15, 'triangle', 520);
      setStatus('아직이에요!', '', '');
      showCard('hold', 'NOT YET', r.text || '아직이에요!', '', r.sub || '', 2200);
      return;
    }
    if (r.kind === 'junk') {
      // 꽝: 장화·깡통·거북이(점수 없음)
      tone(520, 0.12, 0.18, 'triangle', 380);
      setStatus(T('꽝! {item}', { item: T(r.item || '') }), '', '');
      showCard('hold', '꽝!', r.item || '', '', r.text || '', 2600);
      return;
    }
    if (r.fish) {
      splashSnd(); // 조용한 게임이라 팡파르 대신 물소리만 냅니다
      setStatus(T('잡았다! {w}kg {fish}', { w: formatKg(r.weight), fish: T(r.fish) }), r.record ? '오늘의 최대어예요!' : '', 'good');
      showCard('good', r.record ? '오늘의 최대어!' : r.best && r.count > 1 ? '개인 최고!' : '잡았다!', T(r.fish),
        `${formatKg(r.weight)}<small>kg</small>`, `${r.length ? `${Math.round(r.length * 100)}cm · ` : ''}${T('지금까지 {n}마리, 총 {kg}kg', { n: r.count || 1, kg: formatKg(r.total) })}`, 3400, r.species);
    } else {
      if (r.kind === 'break') snapSnd();
      else tone(420, 0.2, 0.2, 'triangle', 300);
      showCard('bad', r.kind === 'break' ? 'LINE BREAK' : 'MISS', r.text || '', '', r.sub || '', 2600);
    }
  });

  // ---------- 버튼 ----------
  $('btnStart').addEventListener('click', async () => {
    if (mode !== 'start') return;
    mode = 'connecting';
    $('btnStart').disabled = true;
    // 화면 꺼짐 방지와 권한 요청은 탭 안에서 await 전에 바로 불러야 iPhone 에서 통합니다.
    if (navigator.wakeLock) navigator.wakeLock.request('screen').catch(() => {});
    audio();
    if (!ROOM) {
      message('방 코드가 없어요', '큰 화면의 QR을 찍어 주세요.');
      return;
    }
    showJoining();
    await connectSensors();
    socket.connect();
  });
  $('btnSensor').addEventListener('click', connectSensors);
  $('btnRecal').addEventListener('click', () => { audio(); recalibrate(); });

  // 감기(누르고 있는 동안 초당 2.4바퀴)
  const holdReel = { on: false, last: 0, source: null, frame: 0 };
  function countHeldTime() {
    const now = performance.now();
    // 잠금이나 브라우저 정지로 건너뛴 시간을 한 프레임에 몰아서 감지 않습니다.
    addTurns(Math.min(now - holdReel.last, 150) * .0024);
    holdReel.last = now;
    setArm((reel.total * TAU) % TAU);
  }
  function holdReelLoop() {
    if (!holdReel.on) return;
    if (!reelLive()) return stopHoldReel();
    countHeldTime();
    holdReel.frame = requestAnimationFrame(holdReelLoop);
  }
  function startHoldReel(source) {
    if ($('btnReel').disabled || holdReel.on || dial.active || !reelLive()) return;
    audio();
    holdReel.on = true;
    holdReel.source = source;
    holdReel.last = performance.now();
    $('btnReel').classList.add('on');
    holdReelLoop();
  }
  function stopHoldReel(source) {
    if (!holdReel.on || (source != null && source !== holdReel.source)) return;
    if (source != null && reelLive()) countHeldTime();
    cancelAnimationFrame(holdReel.frame);
    holdReel.on = false;
    holdReel.source = null;
    $('btnReel').classList.remove('on');
  }
  function resetReel() {
    stopHoldReel();
    endDial();
    Object.assign(mc, { mean: null, last: null, acc: 0, lock: 0 });
    reel.total -= reel.pending;
    if (!reel.sentZero) send('reel', { turns: 0, rate: 0, total: round(reel.total, 3) }, true);
    Object.assign(reel, { pending: 0, rate: 0, lastSend: performance.now(), clickAcc: 0, sentZero: true });
    $('rateT').textContent = '0.0';
  }
  function resetControls() {
    inputSince = performance.now();
    oriBuf.length = eHist.length = rotHist.length = 0;
    ori = null;
    hasGyro = false;
    rotNow = nextPoseAt = 0;
    if (!basisAsk.manual) basisAsk.at = 0;
    clearTimeout(cast.timer);
    cast.state = 'idle';
    cast.prevEl = Infinity; // 다시 들어온 첫 각도는 새 동작의 기준점입니다.
    clearTimeout(hookWin?.timer);
    hookWin = null;
    resetReel();
    if (mode === 'play') drawCastHint();
  }
  // 툭: 핸들을 반 바퀴만 살짝(찌가 톡 움직여 물고기 눈길을 끕니다)
  function padTwitch() {
    if ($('btnTwitch').disabled || !controlsLive() || myStage() !== 'wait') return;
    audio();
    addTurns(0.5);
    tick(1100);
  }
  $('btnTwitch').addEventListener('pointerdown', (e) => { e.preventDefault(); padTwitch(); });
  $('btnReel').addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try { $('btnReel').setPointerCapture(e.pointerId); } catch (err) {}
    startHoldReel(e.pointerId);
  });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    $('btnReel').addEventListener(ev, e => stopHoldReel(e.pointerId));
  }
  // 릴 조작은 핸들, 감기 버튼, 키보드로도 가능합니다.
  document.addEventListener('keydown', (e) => {
    if (mode !== 'play' || e.repeat) return;
    if (e.code === 'KeyR' || e.code === 'KeyJ') startHoldReel(e.code);
    else if (e.code === 'KeyT') padTwitch();
  });
  document.addEventListener('keyup', (e) => {
    if (e.code === 'KeyR' || e.code === 'KeyJ') stopHoldReel(e.code);
  });
  window.addEventListener('blur', resetControls);
  window.addEventListener('pagehide', resetControls);
  window.addEventListener('orientationchange', resetControls);
  window.screen?.orientation?.addEventListener?.('change', resetControls);
  document.addEventListener('visibilitychange', () => {
    resetControls();
    if (!document.hidden && mode !== 'start' && navigator.wakeLock) navigator.wakeLock.request('screen').catch(() => {});
  });
  if (!window.isSecureContext) $('httpNote').classList.remove('hidden');
  mountSwitcher($('langBox'), { reload: true, compact: true }); // 시작 화면에만 있는 언어 고르기(경기 중에는 보이지 않음)

  // 핸들 눈금
  {
    const g = $('ticks');
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU;
      const l = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      l.setAttribute('x1', (Math.cos(a) * 124).toFixed(1));
      l.setAttribute('y1', (Math.sin(a) * 124).toFixed(1));
      l.setAttribute('x2', (Math.cos(a) * (i % 3 ? 132 : 138)).toFixed(1));
      l.setAttribute('y2', (Math.sin(a) * (i % 3 ? 132 : 138)).toFixed(1));
      l.setAttribute('stroke', 'rgba(255,255,255,.25)');
      l.setAttribute('stroke-width', i % 3 ? 2 : 3);
      g.append(l);
    }
  }

  // ---------- 디버그 (&debug) ----------
  function debug(t) {
    if (DEBUG) $('debug').textContent = t;
  }
  if (DEBUG) {
    let lastO = 0;
    let lastM = 0;
    setInterval(() => {
      const el = eHist.length ? eHist[eHist.length - 1].e : 0;
      $('debug').textContent = `ori ${(oriCount - lastO) * 2}Hz motion ${(motCount - lastM) * 2}Hz rtt ${Math.round(rtt())}ms rot ${Math.round(rotNow)} ` +
        `e ${el.toFixed(0)} e0 ${basis ? basis.e0.toFixed(0) : '-'} cast ${cast.state} stage ${myStage()} reel ${reel.rate.toFixed(2)} mode ${mode}`;
      lastO = oriCount;
      lastM = motCount;
    }, 500);
  }
}
