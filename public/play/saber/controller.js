import { speaker } from '/common/sound-output.js';
// 광선검 컨트롤러. 폰이 칼자루입니다.
// 폰 방향(pose)을 경기 중에만 큰 화면으로 흘려보내고, 빠른 휘두르기는 폰에서 직접 잡아 swing 으로 보냅니다.
// 칼날 소리(윙 소리 · 부딪는 소리)는 모두 이 폰 스피커에서 냅니다.
// 좌표는 자세를 맞출 때 정한 기준축으로 보냅니다: u = 위, f = TV 쪽(화면이 나를 보던 방향의 반대), r = f × u = 오른쪽.
// 대기 화면: 모드(로봇 검투 · 드론 훈련)·난이도(큰 화면이 정한 값, 공통 phone-settings), 준비(모두 준비하면 시작), 연습은 링크로만(공통 tutorial).
// 칼자루 자세는 따로 맞추지 않습니다: 준비를 누를 때 한 번, 시작 연출(3.4초) 끝 무렵에 한 번 저절로 잡습니다. '다시 맞추기'는 선택입니다.
// 진동: 휘두르는 순간 폰이 가볍게 울리고, 큰 화면이 막기·베기·피격을 판정하면 d2c haptic 으로 울립니다(겹치면 한 번만).
import { haptics } from '/common/haptics.js';
import { createPhoneSettings } from '/common/phone-settings.js';
import { createTutorial } from '/common/tutorial.js';
import { requestMotionPermission, hasRotation } from '/common/motion.js';
import { createSamples } from '/common/samples.js';
import { SFX } from '/common/sfx/manifest.js';
import { t as tr, mountSwitcher } from '/common/i18n.js';

(() => {
  const $ = (id) => document.getElementById(id);
  const RD = Math.PI / 180;
  const params = new URLSearchParams(location.search);
  const ROOM = (params.get('room') || '').toUpperCase();
  const DEBUG = params.has('debug');
  function isTouchDev() { return navigator.maxTouchPoints > 0 || 'ontouchstart' in window; }
  $('room').textContent = ROOM ? tr('방 {room}', { room: ROOM }) : '';
  mountSwitcher($('langBox'), { reload: true, compact: true }); // 시작 화면에서만 보임

  // ---------- 조정 값 (실폰 검증 전이라 바뀔 수 있습니다) ----------
  const POSE_MS = 25; // pose 전송 간격, 약 40Hz
  const TRIGGER_DPS = 200; // 회전 속도(도/초)가 이 값을 넘으면 휘두르기 시작 (예전 280)
  const COOLDOWN_MS = 180; // 휘두르기 사이 최소 간격 (예전 260)
  const WINDOW_MS = 80; // 시작 뒤 최고값을 모으는 시간
  const HUM_FULL_DPS = 900; // 이 회전 속도면 웅웅 소리가 가장 높고 큼
  const CAL_GUARD_MS = 250; // 자세를 맞춘 직후 흔들림은 휘두르기로 보지 않음 (예전 400)
  const SENSOR_WAIT_MS = isTouchDev() ? 3000 : 1500; // 이 시간 안에 동작 센서 값이 없으면 권한 안내
  const TILT_SIDE = 12; // 연습·막기 표시: 칼끝이 이만큼(도) 기울면 그쪽 막기 (예전 22)
  const TILT_HOLD_MS = 150; // 연습: 그 자세로 이만큼 버티면 인정 (예전 260)
  const WEAK_DPS = 140; // 빈틈에 이만큼은 휘둘렀는데 휘두르기로 안 잡히면 '더 크게!' (조용히 실패하지 않게)
  const AUTO_CAL_MS = 2900; // 시작 연출 시작 뒤 이만큼 지나면 칼자루 자세를 다시 잡음(연출 3.4초 끝나기 직전)
  const PLAY_URL = (g) => (g === 'baseball' ? '/play/' : `/play/${g}/`);

  let token = null;
  try { token = localStorage.getItem('pcg-token'); } catch (e) {}
  if (!token) {
    token = Math.random().toString(36).slice(2) + Date.now().toString(36);
    try { localStorage.setItem('pcg-token', token); } catch (e) {}
  }

  const socket = io({ autoConnect: false, transports: ['websocket', 'polling'], tryAllTransports: true });
  // 끊긴 동안 보낸 이벤트는 다시 붙을 때 join 보다 먼저 흘러가 버려지므로, 끊겨 있으면 보내지 않습니다.
  function send(event, data, volatile) {
    if (!socket.connected) return false;
    (volatile ? socket.volatile : socket).emit('c2d', { event, data });
    return true;
  }
  let me = null;
  let state = { phase: 'lobby' };
  let roster = [];
  let mode = 'start'; // start | connecting | msg | wait | play | idle
  let gotOri = false;
  let gotMotion = false;
  let permDenied = false;
  let pendingCal = false;
  let basisGood = false; // 폰을 세워 든 채로 잡은 기준이면 true
  let noRoomTries = 0;
  let displayOn = true; // 큰 화면이 방에 붙어 있음

  function show(id) {
    for (const v of document.querySelectorAll('.view')) v.classList.toggle('on', v.id === id);
    $('btnRecal').classList.toggle('hidden', !(id === 'vPlay' && gotOri));
    document.body.classList.toggle('lit', id === 'vPlay');
  }
  function message(t, b, btn) {
    mode = 'msg';
    // 경기 화면을 떠나니 칼을 끄고 웅웅 소리도 멈춥니다.
    humSet(false);
    $('blade').style.setProperty('--len', '0');
    $('msgT').textContent = t;
    $('msgB').textContent = b || '';
    $('btnMsg').classList.toggle('hidden', !btn);
    if (btn) {
      $('btnMsg').textContent = btn.label;
      $('btnMsg').onclick = btn.onClick;
    }
    show('vMsg');
  }
  function banner(text) {
    $('banner').textContent = text || '';
    $('banner').classList.toggle('hidden', !text);
  }

  // ---------- 작은 벡터·사원수 계산 ----------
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
  const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const r3 = (v) => [Math.round(v[0] * 1000) / 1000, Math.round(v[1] * 1000) / 1000, Math.round(v[2] * 1000) / 1000];

  // deviceorientation 값을 세계 좌표(위 = +Y)의 방향으로 바꿉니다. 골프와 같은 변환입니다.
  // 이 좌표에서 폰 윗부분 = (0,0,-1), 화면 바깥 = (0,1,0) 입니다.
  function deviceVectors(alpha, beta, gamma) {
    const q = qFromEuler(beta * RD, alpha * RD, -gamma * RD);
    return { top: qRot(q, [0, 0, -1]), face: qRot(q, [0, 1, 0]) };
  }

  // ---------- 기준축 ----------
  let basis = null; // { r, u, f }
  let calAt = -1e9;
  function makeBasis(top, face) {
    const u = [0, 1, 0];
    // 화면이 나를 보게 쥐었으니, 화면 방향의 반대(수평 성분)가 TV 쪽입니다.
    let f = [-face[0], 0, -face[2]];
    // 화면이 위·아래를 보면(폰을 눕혀 쥠) 폰 윗부분이 TV 쪽입니다.
    if (Math.hypot(f[0], f[2]) < 0.25) f = [top[0], 0, top[2]];
    f = norm(f);
    return { r: norm(cross(f, u)), u, f };
  }
  const inBasis = (b, v) => [dot(v, b.r), dot(v, b.u), dot(v, b.f)];

  // ---------- 센서 ----------
  let ori = null;
  const oriBuf = [];
  let nextPoseAt = 0;
  let oriCount = 0;
  let motCount = 0;
  function evTime(e) {
    const n = performance.now();
    const ts = e && e.timeStamp;
    return ts > 0 && Math.abs(n - ts) < 1000 ? ts : n;
  }
  const streaming = () => basis && state.phase === 'playing' && myInfo() && mode === 'play';
  function streamPose(top, face, t) {
    if (!streaming() || t < nextPoseAt) return;
    // 다음 보낼 시각을 정해 두는 방식이라 60Hz 이벤트에서도 약 40Hz 가 나옵니다.
    nextPoseAt = Math.max(nextPoseAt + POSE_MS, t + POSE_MS * 0.4);
    send('pose', { s: r3(inBasis(basis, top)), fc: r3(inBasis(basis, face)) }, true);
  }
  function onOrientation(e) {
    if (e.alpha == null && e.beta == null) return;
    const t = evTime(e);
    oriCount += 1;
    ori = deviceVectors(e.alpha || 0, e.beta || 0, e.gamma || 0);
    oriBuf.push({ t, top: ori.top, face: ori.face });
    while (oriBuf.length && oriBuf[0].t < t - 1500) oriBuf.shift();
    if (!gotOri) {
      gotOri = true;
      sensorsChanged();
    }
    autoBasis(t);
    streamPose(ori.top, ori.face, t);
    feedTilt(performance.now());
  }
  // 자세를 따로 맞추지 않습니다: 아직 기준이 없거나 눕힌 채 잡았으면, 폰을 세워 든 채 가만히 있는 첫 순간에 저절로 잡습니다.
  let lastAutoChk = 0;
  function autoBasis(t) {
    if (basisGood || t - lastAutoChk < 120 || mode === 'start' || mode === 'connecting' || mode === 'msg') return;
    lastAutoChk = t;
    const recent = oriBuf.filter((o) => o.t >= t - 450);
    const last = recent[recent.length - 1];
    if (!last || recent.length < 4 || last.top[1] < 0.35) return;
    for (const o of recent) if (Math.acos(clamp(dot(o.top, last.top), -1, 1)) / RD > 6) return;
    captureBasis(true, true);
  }

  // ---------- 칼 기울기(막기 방향) ----------
  // 칼 방향을 앞에서 본 기울기 th(도): 0 = 똑바로 위, - 왼쪽, + 오른쪽. 큰 화면의 판정과 같은 식입니다.
  function curTilt() {
    let s = null;
    if (ori && basis) s = inBasis(basis, ori.top);
    if (!s) return null;
    return { th: Math.atan2(s[0], s[1]) / RD, up: s[1] };
  }
  function zoneOf(t) {
    if (!t) return null;
    if (t.th <= -TILT_SIDE) return 'left';
    if (t.th >= TILT_SIDE) return 'right';
    if (Math.abs(t.th) <= 12 && t.up > 0.3) return 'center';
    return null;
  }
  const blk = { zone: null, since: 0, fired: false, t: null };
  function feedTilt(now) {
    const t = curTilt();
    blk.t = t;
    const z = zoneOf(t);
    // 예고된 쪽에 칼이 가 있으면 카드가 초록으로 빛남(눈을 큰 화면으로 돌려도 됨)
    if (cueOn && cueKind && cueKind !== 'open') $('dcue').classList.toggle('ok', z === cueKind);
    if (z !== blk.zone) {
      blk.zone = z;
      blk.since = now;
      blk.fired = false;
    } else if (z && !blk.fired && now - blk.since >= TILT_HOLD_MS) {
      blk.fired = true;
      if (tut.isRunning()) tut.signal('block', { dir: z, th: t.th });
    }
  }

  // 휘두르기: rotationRate 크기(도/초)의 최고값. 방향 표본 차이로 속도를 재지 않습니다(iPhone 은 같은 값이 겹쳐 와서 두 배로 튐).
  let rotNow = 0;
  let weakTimer = null;
  let lastWeakAt = 0;
  // 너무 약한 휘두르기: 짧은 글 + 진동 한 번(1초에 한 번만)
  function weakHint() {
    const n = performance.now();
    if (n - lastWeakAt < 1000) return;
    lastWeakAt = n;
    haptics.tick();
    const st = $('status');
    st.textContent = '더 크게!';
    st.className = 'status warn';
  }
  let swingWin = null;
  let lastTrig = -1e9;
  let lastSwing = null;
  function onMotion(e) {
    const rr = e.rotationRate;
    if (!hasRotation(e)) return;
    const t = evTime(e);
    motCount += 1;
    if (!gotMotion) {
      gotMotion = true;
      sensorsChanged();
    }
    const rot = Math.hypot(rr.alpha || 0, rr.beta || 0, rr.gamma || 0);
    rotNow = rot;
    humDrive(rot);
    if (swingWin) {
      if (rot > swingWin.peak) {
        swingWin.peak = rot;
        swingWin.peakT = t;
      }
      return;
    }
    if (rot > WEAK_DPS && rot <= TRIGGER_DPS && cueKind === 'open' && cueOn && !weakTimer) {
      // 휘두르기로 못 잡을 만큼 약하면 잠깐 뒤 알려 줍니다(곧 진짜 휘두르기가 되면 취소).
      weakTimer = setTimeout(() => {
        weakTimer = null;
        if (mode === 'play' && cueKind === 'open' && cueOn) weakHint();
      }, 220);
    }
    if (rot > TRIGGER_DPS && t - lastTrig > COOLDOWN_MS && t - calAt > CAL_GUARD_MS && me) {
      lastTrig = t;
      clearTimeout(weakTimer);
      weakTimer = null;
      swingWin = { t0: t, peak: rot, peakT: t };
      setTimeout(finishSwing, WINDOW_MS);
    }
  }
  function finishSwing() {
    const w = swingWin;
    swingWin = null;
    if (!w) return;
    deliverSwing({ speed: Math.round(w.peak), ago: Math.max(0, Math.round(performance.now() - w.peakT)), rtt: Math.round(rtt()) });
  }
  function deliverSwing(data) {
    lastSwing = { data, at: performance.now() };
    debug(`swing ${JSON.stringify(data)}`);
    const k = clamp((data.speed - 200) / 1000, 0.25, 0.8);
    // 연습 중이면 게임으로 보내지 않고 연습 판정에만 씁니다.
    if (tut.isRunning()) {
      haptics.hit(k);
      tut.signal('swing', data);
      return;
    }
    if (state.phase === 'playing' && myInfo()) {
      send('swing', data);
      // 휘두르는 순간 가볍게(지연 없음). 큰 화면이 막기·베기로 판정하면 그 진동이 한 번 더 옵니다.
      if (mode === 'play') haptics.hit(k * 0.6);
    } else if (mode === 'wait') {
      haptics.tick();
      $('practice').textContent = tr('연습 휘두르기 · {speed}°/s', { speed: data.speed });
    }
  }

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

  // ================================================================
  // 휘두를 때도 처음부터 이어진 윙 소리의 높이와 크기만 바꿉니다.
  // ================================================================
  let actx = null;
  let out = null;
  let samples = null;
  const dbg = { played: {}, fallback: {}, has: (n) => !!(samples && samples.has(n)) };
  window.__saberSfx = dbg;
  const PHONE_SFX = {
    'scifi/clash': { ...SFX['scifi/clash'], files: [SFX['scifi/clash'].files[0]] },
  };
  // 녹음 재생: 컨텍스트가 돌고 있을 때만(멈춘 채 쌓였다가 한꺼번에 터지는 것 방지). 틀었으면 true.
  function S(name, opts) {
    if (!samples || !actx || actx.state !== 'running') return false;
    const ok = samples.play(name, opts);
    if (ok) dbg.played[name] = (dbg.played[name] || 0) + 1;
    else dbg.fallback[name] = (dbg.fallback[name] || 0) + 1;
    return ok;
  }
  function audio() {
    if (!actx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      // iPhone 은 기본값(ambient)이면 무음 스위치를 따라 칼 소리가 전부 꺼집니다. 재생 종류로 바꿔 둡니다(iOS 17+).
      if (navigator.audioSession) {
        try { navigator.audioSession.type = 'playback'; } catch (e) {}
      }
      if (AC) {
        actx = new AC();
        out = actx.createDynamicsCompressor();
        out.threshold.value = -10;
        out.ratio.value = 3;
        out.connect(speaker(actx));
        samples = createSamples(actx, out, { manifest: PHONE_SFX });
        samples.preload();
      }
    }
    // iOS 는 전화·Siri 뒤 'interrupted' 상태로 둘 수 있어 'running' 이 아니면 모두 다시 켭니다.
    if (actx && actx.state !== 'running') Promise.resolve(actx.resume()).catch(() => {});
    return actx;
  }
  let noiseBuf = null;
  function noiseBuffer() {
    if (noiseBuf) return noiseBuf;
    const a = actx;
    const len = Math.floor(a.sampleRate * 1.5);
    noiseBuf = a.createBuffer(1, len, a.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return noiseBuf;
  }
  function noise(sec, f0, f1, q, gain, type = 'bandpass', attack = 0.005) {
    const a = audio();
    if (!a) return;
    const t = a.currentTime;
    const src = a.createBufferSource();
    src.buffer = noiseBuffer();
    const f = a.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t + sec);
    const g = a.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + sec);
    src.connect(f).connect(g).connect(out);
    src.start(t, Math.random() * 0.5);
    src.stop(t + sec + 0.05);
  }
  function tone(freq, sec, gain, type = 'sine', glide = 0, delay = 0) {
    const a = audio();
    if (!a) return;
    const t = a.currentTime + delay;
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (glide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * glide), t + sec);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + sec);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + sec + 0.03);
  }

  // 웅웅 소리: 살짝 어긋난 톱니파 둘 + 낮은 사인 + 윙윙 떨림. 회전이 빠를수록 높고 크고 밝아집니다.
  const hum = { on: false, nodes: null };
  function buildHum() {
    const a = audio();
    if (!a || hum.nodes) return;
    const master = a.createGain();
    master.gain.value = 0.0001;
    const lp = a.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    lp.Q.value = 5;
    const o1 = a.createOscillator();
    o1.type = 'sawtooth';
    o1.frequency.value = 88;
    const o2 = a.createOscillator();
    o2.type = 'sawtooth';
    o2.frequency.value = 88;
    o2.detune.value = 14;
    const o3 = a.createOscillator();
    o3.type = 'sine';
    o3.frequency.value = 44;
    const g3 = a.createGain();
    g3.gain.value = 0.9;
    // 전기적인 떨림(약 6Hz 진폭 변조)
    const lfo = a.createOscillator();
    lfo.frequency.value = 6.3;
    const lfoG = a.createGain();
    lfoG.gain.value = 0.18;
    const am = a.createGain();
    am.gain.value = 0.82;
    lfo.connect(lfoG).connect(am.gain);
    // 지직거림(아주 작은 대역 잡음)
    const nsrc = a.createBufferSource();
    nsrc.buffer = noiseBuffer();
    nsrc.loop = true;
    const nbp = a.createBiquadFilter();
    nbp.type = 'bandpass';
    nbp.frequency.value = 1800;
    nbp.Q.value = 1.2;
    const ng = a.createGain();
    ng.gain.value = 0.05;
    o1.connect(lp);
    o2.connect(lp);
    o3.connect(g3).connect(lp);
    nsrc.connect(nbp).connect(ng).connect(lp);
    lp.connect(am).connect(master).connect(out);
    for (const o of [o1, o2, o3, lfo]) o.start();
    nsrc.start();
    hum.nodes = { master, lp, o1, o2, o3, ng };
  }
  function humSet(on) {
    if (on === hum.on) return;
    hum.on = on;
    buildHum();
    const n = hum.nodes;
    if (!n) return;
    const t = actx.currentTime;
    n.master.gain.cancelScheduledValues(t);
    n.master.gain.setTargetAtTime(on ? 0.2 : 0.0001, t, on ? 0.08 : 0.12);
  }
  let humSmooth = 0;
  function humDrive(rot) {
    const k = clamp(rot / HUM_FULL_DPS, 0, 1);
    // 올라갈 땐 빠르게, 내려올 땐 천천히
    humSmooth += (k - humSmooth) * (k > humSmooth ? 0.5 : 0.12);
    document.documentElement.style.setProperty('--glow', humSmooth.toFixed(3));
    const n = hum.nodes;
    if (!n || !hum.on) return;
    const t = actx.currentTime;
    const f = 88 * (1 + 0.38 * humSmooth);
    n.o1.frequency.setTargetAtTime(f, t, 0.03);
    n.o2.frequency.setTargetAtTime(f, t, 0.03);
    n.o3.frequency.setTargetAtTime(f / 2, t, 0.03);
    n.lp.frequency.setTargetAtTime(420 + 2800 * humSmooth, t, 0.03);
    n.ng.gain.setTargetAtTime(0.05 + 0.25 * humSmooth, t, 0.04);
    n.master.gain.setTargetAtTime(0.2 + 0.24 * humSmooth, t, 0.04);
  }
  // 센서가 쉬어도(가만히 있어도) 웅웅 소리가 천천히 가라앉게
  setInterval(() => {
    if (performance.now() - lastMotionT() > 120) humDrive(0);
  }, 60);
  let lastMot = 0;
  const lastMotionT = () => lastMot;
  window.addEventListener('devicemotion', () => { lastMot = performance.now(); });

  function ignite() {
    noise(0.55, 280, 2400, 1.4, 0.4, 'bandpass', 0.02);
    tone(60, 0.6, 0.22, 'sawtooth', 1.5);
    tone(120, 0.5, 0.1, 'sawtooth', 1.45);
  }
  function retract() {
    noise(0.45, 2200, 260, 1.2, 0.3, 'bandpass', 0.01);
    tone(130, 0.5, 0.15, 'sawtooth', 0.4);
  }
  function clash(big) {
    if (S('scifi/clash', { gain: big ? 0.95 : 0.6, rate: big ? 1 : 1.12 })) return;
    // '츠캉': 높은 금속성 배음 + 지직거리는 잔향. 칼끼리 부딪히면(big) 더 길고 낮은 울림까지
    noise(0.1, 5200, 5200, 0.7, 0.55, 'highpass', 0.002);
    for (const [f, g] of [[1870, 0.09], [2630, 0.07], [3410, 0.05], [990, 0.07]]) tone(f * (0.97 + Math.random() * 0.06), (big ? 0.45 : 0.28) + Math.random() * 0.1, g, 'sawtooth', 0.9);
    for (let i = 0; i < (big ? 9 : 6); i++) setTimeout(() => noise(0.035, 2500 + Math.random() * 3000, 0, 2, 0.18, 'bandpass', 0.002), 20 + Math.random() * (big ? 360 : 220));
    tone(big ? 90 : 150, big ? 0.3 : 0.12, big ? 0.3 : 0.2, 'sine', 0.5);
  }
  function zap() {
    tone(75, 0.34, 0.3, 'square', 0.6);
    tone(52, 0.3, 0.22, 'sawtooth', 0.8);
    noise(0.3, 2800, 400, 0.8, 0.4, 'bandpass', 0.003);
  }
  function boom() {
    noise(0.9, 1200, 90, 0.6, 0.6, 'lowpass', 0.004);
    tone(110, 0.7, 0.3, 'sine', 0.3);
    [1047, 1319, 1568].forEach((f, i) => tone(f, 0.25, 0.08, 'triangle', 1, 0.12 + i * 0.07));
  }
  function fanfare() {
    boom();
    [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.4, 0.12, 'triangle', 1, 0.25 + i * 0.12));
  }
  const beep = () => tone(1760, 0.07, 0.18, 'square');
  const tick = () => tone(1320, 0.09, 0.25, 'triangle');

  // ---------- 칼자루 자세(기준축) ----------
  // 따로 맞추는 화면은 없습니다. 준비를 누를 때, 시작 연출 끝 무렵, 폰을 세워 가만히 든 첫 순간에 저절로 잡습니다.
  // quiet: 화면을 바꾸지 않고 성공 여부만 돌려줌. silent: 소리도 없음.
  function captureBasis(quiet, silent) {
    const t = performance.now();
    let src = oriBuf.filter((o) => o.t >= t - 250);
    if (!src.length && ori) src = [ori];
    if (!src.length) return false;
    const top = norm(src.reduce((a, o) => add(a, o.top), [0, 0, 0]));
    const face = norm(src.reduce((a, o) => add(a, o.face), [0, 0, 0]));
    basis = makeBasis(top, face);
    basisGood = top[1] >= 0.35;
    calAt = t;
    nextPoseAt = 0;
    announceCal();
    if (!silent) tone(1320, 0.12, 0.3);
    debug(`calibrate f=${basis.f.map((x) => x.toFixed(2))} top=${top.map((x) => x.toFixed(2))} face=${face.map((x) => x.toFixed(2))}`);
    return true;
  }
  // 큰 화면은 이 신호로 칼 기준을 다시 잡습니다. 이 뒤의 pose 는 새 기준축 값입니다.
  function announceCal() {
    if (!send('calibrate', {})) pendingCal = true;
  }
  // 시작 연출 끝 무렵: 칼을 세워 들고 있으면 그 자세로 다시 잡습니다(눕혀 있으면 그대로 둠).
  let introCalTimer = null;
  function scheduleAutoCal() {
    clearTimeout(introCalTimer);
    introCalTimer = setTimeout(() => {
      if (!gotOri || !ori || mode !== 'play') return;
      if (ori.top[1] >= 0.3) captureBasis(true, true);
    }, AUTO_CAL_MS);
  }
  // 선택: '다시 맞추기'. 경기 중에는 600ms 길게 눌러야 해서 실수로 눌리지 않습니다.
  function recalNow() {
    audio();
    if (!gotOri) return;
    if (captureBasis(true)) {
      haptics.play('success');
      const st = $('status');
      st.textContent = '지금 자세로 맞췄어요';
      st.className = 'status';
      const pr = $('practice');
      if (pr) pr.textContent = '지금 자세로 맞췄어요';
    }
  }

  // ---------- 화면 상태 ----------
  function myInfo() {
    if (!me || !state || !state.players) return null;
    return state.players[me.slot] || state.players[String(me.slot)] || null;
  }
  const curMode = () => (state && (state.mode === 'drone' || state.mode === 'duel') ? state.mode : 'drone');
  function setChips(list, target) {
    const box = $(target);
    box.textContent = '';
    for (const [k, v, cls] of list) {
      const c = document.createElement('span');
      c.className = `chip${cls ? ` ${cls}` : ''}`;
      if (k) c.append(k);
      if (v != null && v !== '') {
        const b = document.createElement('b');
        b.textContent = v;
        c.append(b);
      }
      box.append(c);
    }
  }
  const fmtTime = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const RESULT_TEXT = { win: '협동 성공', ko: '협동 실패' };

  let lastStage = null;
  let lastResult = null;
  function showPlay(info) {
    mode = 'play';
    const duel = curMode() === 'duel';
    const live = state.stage === 'live' && !info.down && displayOn;
    // 칼날: 경기가 진행 중이면 켜짐, 쓰러지거나 끝나거나 큰 화면이 꺼지면 꺼짐
    $('blade').style.setProperty('--len', live ? '1' : '0');
    humSet(live && !document.hidden);
    $('score').textContent = Number(info.score || 0).toLocaleString('ko-KR');
    const hp = clamp(Number(info.hp ?? 100), 0, 100);
    $('hpT').textContent = String(hp);
    $('hpFill').style.width = `${hp}%`;
    $('hpBar').classList.toggle('low', hp <= 30 && hp > 0);
    const robot = duel ? info.robot : null;
    $('robotRow').classList.toggle('hidden', !robot);
    if (robot) {
      $('rName').textContent = tr('공동 보스');
      $('rHp').textContent = Math.max(0, robot.hp) + '%';
      $('rFill').style.width = `${clamp(robot.hp, 0, 100)}%`;
      $('robotRow').classList.toggle('open', Boolean(robot.open));
    }
    if (duel) setChips([['막기', info.parries || 0], ['베기', info.strikes || 0], ['남은 시간', fmtTime(state.t || 0)]], 'stats');
    else setChips([['막기', info.deflects || 0], ['팀 격추', (state.team?.kills || 0) + ' / ' + (state.team?.target || 0)], ['남은 시간', fmtTime(state.t || 0)]], 'stats');
    const st = $('status');
    st.className = 'status';
    if (info.result) st.textContent = RESULT_TEXT[info.result];
    else if (info.down) st.textContent = duel ? '팀을 응원해 주세요!' : '보스전에 진입하면 복귀해요.';
    else if (state.stage === 'intro') st.textContent = duel ? '보스 등장' : '칼을 세워 들고 기다려요';
    else if (state.stage === 'end') st.textContent = '끝! 큰 화면을 보세요';
    else if (!cueOn) {
      st.textContent = duel ? '예고된 쪽으로 막고, 비틀거리면 베요' : '광탄에 칼을 대고 휘둘러요';
    }
    show('vPlay');
  }

  // ---------- 준비(모두 준비하면 시작) ----------
  let readySt = null; // 서버 ready_state { ready, players, away, need }
  let readySent = false; // 눌렀고 서버의 ready_state 를 아직 못 받음(바로 '준비 완료'로 보이게)
  const iAmReady = () => readySent || Boolean(me && readySt && Array.isArray(readySt.ready) && readySt.ready.includes(me.slot));
  function sendReady() {
    if (!send('start_game', {})) {
      // 연결이 끊겨 있으면 조용히 무시하지 않고 알려 줍니다.
      haptics.play('fail');
      banner('서버 연결이 끊겼어요. 다시 잇는 중…');
      return;
    }
    readySent = true;
    haptics.tick();
    if (mode === 'wait') paintReady();
  }
  const COLORS = { 1: '#ff5a5f', 2: '#3ab4ff', 3: '#ffc93c', 4: '#5ee07a', 5: '#c77dff', 6: '#ff8fd1', 7: '#3ee6d6', 8: '#ff9b3d', 9: '#b6f03c', 10: '#f4f6fa' }; // 공통 팔레트(1~10P)
  // 준비 버튼과 그 위 '누가 아직 준비 전인지' 줄
  function paintReady() {
    const btn = $('btnGo');
    const over = state.phase === 'over';
    const done = iAmReady();
    btn.classList.toggle('done', done);
    if (done) btn.innerHTML = '준비 완료 ✓<small>다른 사람을 기다려요</small>';
    else btn.textContent = over ? '다시 하기' : '준비';
    const row = $('readyRow');
    const st = readySt;
    const list = st && Array.isArray(st.players) ? st.players : [];
    if (!me || list.length < 2 || state.phase === 'playing') {
      row.classList.add('hidden');
      return;
    }
    const away = st.away || [];
    const notYet = list.filter((x) => !st.ready.includes(x));
    row.innerHTML = list.map((x) => {
      const on = st.ready.includes(x);
      return `<span class="rp${on ? ' on' : ''}${away.includes(x) ? ' off' : ''}${x === me.slot ? ' mine' : ''}" style="--pc:${COLORS[x] || '#fff'}">${x}P${on ? ' ✓' : ''}</span>`;
    }).join('') + `<span class="rt">${notYet.length ? tr('아직 준비 전: {who}', { who: notYet.map((x) => `${x}P`).join(' · ') }) : '모두 준비 완료'}</span>`;
    row.classList.remove('hidden');
  }

  function showWait(info) {
    mode = 'wait';
    humSet(false);
    const phase = state.phase;
    const chips = [];
    if (roster.length) chips.push(['참가자', tr('{n}명', { n: roster.length })]);
    $('btnGo').style.display = '';
    $('setBox').classList.remove('hidden');
    if (phase === 'over') {
      const r = lastResult || info;
      $('waitT').textContent = r?.result ? RESULT_TEXT[r.result] : '경기 끝';
      $('waitB').textContent = r?.teamScore != null
        ? tr('팀 점수') + ' ' + r.teamScore.toLocaleString('ko-KR')
        : '큰 화면에서 결과를 확인해요.';
      if (r) chips.push(['격추', r.kills || 0], ['베기', r.strikes || 0]);
    } else if (phase === 'playing') {
      $('waitT').textContent = '관전 중';
      $('waitB').textContent = '지금 판이 끝나면 함께할 수 있어요.';
      $('btnGo').style.display = 'none';
      $('setBox').classList.add('hidden');
    } else {
      $('waitT').textContent = '대기실';
      $('waitB').textContent = '드론을 막고 보스 체력을 함께 깎아요.';
    }
    paintReady();
    setChips(chips, 'waitChips');
    const canCal = gotOri;
    $('btnCalLobby').classList.toggle('hidden', !canCal || phase === 'playing');
    const recent = lastSwing && performance.now() - lastSwing.at < 4000;
    if (!recent && $('practice').textContent !== '지금 자세로 맞췄어요') $('practice').textContent = '';
    tut.setLinkVisible(!(phase === 'playing' && myInfo()));
    show('vWait');
  }

  function render() {
    if (!me) return;
    if (mode === 'start' || mode === 'connecting' || mode === 'msg') return;
    const info = myInfo();
    if (state.phase === 'playing' && info) {
      if (tut.isRunning()) tut.cancel(); // 다시 하기로 연습하던 중에 경기가 시작됨
      if (!basis && gotOri) captureBasis(true, true); // 준비 뒤에 센서가 늦게 살아난 경우
      showPlay(info);
      return;
    }
    showWait(info);
  }

  // Only join once the phone can both aim and swing. A denied permission must not occupy a seat.
  let waitingForMotion = false;
  function sensorsChanged() {
    if (waitingForMotion && gotMotion && gotOri) {
      waitingForMotion = false;
      join();
    }
  }
  function sensorHelp() {
    message('동작 센서가 꺼져 있어요', '동작과 방향 접근을 허용하고 폰을 세워 주세요.',
      { label: '다시 해 보기', onClick: retrySensor });
  }
  async function retrySensor() {
    const permission = await requestMotionPermission();
    if (permission !== 'granted') return sensorHelp();
    message('동작 센서 확인 중', '폰을 세워 주세요.');
    awaitSensors();
  }
  function awaitSensors() {
    waitingForMotion = true;
    sensorsChanged();
    setTimeout(() => { if (waitingForMotion) sensorHelp(); }, SENSOR_WAIT_MS);
  }
  function keepAwake() {
    if (navigator.wakeLock) navigator.wakeLock.request('screen').catch(() => {});
  }

  // ---------- 모드·난이도(큰 화면이 정하고, 아무 폰이나 바꿀 수 있음) ----------
  const ps = createPhoneSettings();
  ps.attach(socket);
  ps.mount($('setBox'));
  ps.bindReady($('btnGo'));
  // 큰 화면이 판정한 막기·베기·피격 진동(내 자리 것만)
  haptics.listen(socket, { slot: () => (me ? me.slot : null) });

  // ================================================================
  // 연습(튜토리얼): 저절로 시작하지 않고 대기실의 '튜토리얼 다시 하기' 링크로만 합니다. 두 단계, 한 줄씩.
  //   1) 칼끝을 왼쪽으로 기울이기  2) 크게 휘두르기
  // ================================================================
  let tutChecked = false;
  let tutLive = null; // 연습 단계 안의 '지금: …' 줄
  // 막기 그림: 칼끝을 왼쪽으로 기울이고, 그쪽에서 로봇 칼(적 색)이 들어옴
  function blockArt() {
    return '<svg class="pcgt-svg" viewBox="0 0 200 160" aria-hidden="true">' +
      '<path d="M14 96 Q44 50 86 44" fill="none" stroke="#ff3ddf" stroke-width="5" stroke-linecap="round" stroke-dasharray="6 7"><animate attributeName="stroke-dashoffset" values="26;0" dur=".7s" repeatCount="indefinite"/></path>' +
      '<g><animateTransform attributeName="transform" type="rotate" values="0 100 128;-38 100 128;-38 100 128;0 100 128" keyTimes="0;.3;.75;1" dur="2.2s" repeatCount="indefinite"/>' +
      '<rect x="96" y="22" width="8" height="74" rx="4" fill="var(--pcgt-c)" opacity=".55"/><rect x="98" y="24" width="4" height="70" rx="2" fill="#fff"/>' +
      '<g transform="translate(100 120)"><rect x="-13" y="-24" width="26" height="50" rx="6" class="pcgt-ph"/><rect x="-16" y="4" width="32" height="20" rx="9" class="pcgt-hand"/></g></g></svg>';
  }
  // 칼 기울기 계기판: 반원 위에 지금 칼 방향, 원하는 쪽이 칠해짐
  function gaugeStage(want) {
    return (stage) => {
      if (!basis && ori) captureBasis(true, true); // 지금 자세를 기준으로
      const arc = (a0, a1, r = 70) => {
        const p = (a) => [100 + r * Math.sin(a * RD), 104 - r * Math.cos(a * RD)];
        const [x0, y0] = p(a0);
        const [x1, y1] = p(a1);
        return `M${x0.toFixed(1)} ${y0.toFixed(1)} A${r} ${r} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
      };
      stage.insertAdjacentHTML('beforeend',
        '<svg class="tut-gauge" viewBox="0 0 200 124">' +
        `<path class="zone l${want === 'left' ? ' want' : ''}" d="${arc(-88, -TILT_SIDE)}"/>` +
        `<path class="zone r${want === 'right' ? ' want' : ''}" d="${arc(TILT_SIDE, 88)}"/>` +
        '<line class="bl" x1="100" y1="104" x2="100" y2="40"/><rect class="hl" x="94" y="100" width="12" height="20" rx="3"/>' +
        '<text x="22" y="122" text-anchor="middle">왼쪽</text><text x="178" y="122" text-anchor="middle">오른쪽</text></svg><div class="tut-live"></div>');
      tutLive = stage.querySelector('.tut-live');
      const bl = stage.querySelector('.bl');
      const zl = stage.querySelector('.zone.l');
      const zr = stage.querySelector('.zone.r');
      let raf = 0;
      const frame = () => {
        raf = requestAnimationFrame(frame);
        const t = blk.t || curTilt();
        if (!t) return;
        const a = clamp(t.th, -95, 95);
        const x = 100 + 64 * Math.sin(a * RD);
        const y = 104 - 64 * Math.cos(a * RD);
        bl.setAttribute('x2', x.toFixed(1));
        bl.setAttribute('y2', y.toFixed(1));
        const z = zoneOf(t);
        zl.classList.toggle('in', z === 'left');
        zr.classList.toggle('in', z === 'right');
        tutLive.textContent = z === want ? '좋아요!' : '';
      };
      raf = requestAnimationFrame(frame);
      return () => {
        cancelAnimationFrame(raf);
        tutLive = null;
      };
    };
  }
  function strikeStage(stage) {
    stage.insertAdjacentHTML('beforeend', '<div class="tut-live"></div>');
    tutLive = stage.querySelector('.tut-live');
    return () => { tutLive = null; };
  }
  const tut = createTutorial({
    key: 'saber',
    socket,
    steps: [
      {
        title: '칼끝을 왼쪽으로 기울여요',
        svg: blockArt, waitFor: 'block', hint: '왼쪽으로', okText: '막았어요!',
        check: (d) => d.dir === 'left' || '왼쪽으로!',
        render: gaugeStage('left')
      },
      {
        title: '비틀거리면 크게 휘둘러요',
        svg: 'swing', waitFor: 'swing', hint: '크게 휘둘러요', okText: '베기 성공!',
        check: (d) => d.speed >= TRIGGER_DPS || '더 크게!',
        render: strikeStage
      }
    ],
    onDone: () => {
      tutLive = null;
      render();
    }
  });
  tut.link($('tutLink'), {
    // 내가 싸우는 중에는 열지 않습니다(대기 화면에만 있는 링크라 보통은 안 보임).
    before: () => {
      if (state.phase === 'playing' && myInfo()) return false;
      humSet(false);
      return true;
    }
  });
  // 처음이면(이 폰 브라우저에 기록이 없으면) 자리를 받고 센서 여부가 정해진 뒤 연습을 띄웁니다.
  function maybeTutorial() {
    if (tutChecked || !me || !gotOri) return;
    if (mode === 'start' || mode === 'connecting' || mode === 'msg') return;
    tutChecked = true;
    if (!tut.firstTime()) return;
    // 경기 중인 내 자리로 다시 들어온 경우는 건너뜁니다(대기 화면의 링크로 언제든 할 수 있음).
    if (state.phase === 'playing' && myInfo()) return;
    humSet(false);
    tut.run();
  }

  // ---------- 경기 중 큰 표시: 공격 예고·빈틈 ----------
  const CUE_ICON = {
    left: '<svg viewBox="0 0 96 70"><path d="M52 8L22 35l30 27"/><path d="M78 8L48 35l30 27"/></svg>',
    right: '<svg viewBox="0 0 96 70"><path d="M44 8l30 27-30 27"/><path d="M18 8l30 27-30 27"/></svg>',
    overhead: '<svg viewBox="0 0 96 70"><path d="M20 40L48 12l28 28"/><path d="M20 62L48 34l28 28"/></svg>',
    thrust: '<svg viewBox="0 0 96 70"><circle cx="48" cy="35" r="27"/><circle cx="48" cy="35" r="14"/><circle cx="48" cy="35" r="4" class="dot"/></svg>',
    open: '<svg viewBox="0 0 96 70"><path d="M16 60L80 10"/><path d="M70 6l14 14"/><path d="M24 30l-10-6M34 20l-4-10" /></svg>'
  };
  // 카드는 아이콘 + 짧은 한 줄만
  const CUE_TEXT = {
    left: ['왼쪽 막기', ''],
    right: ['오른쪽 막기', ''],
    overhead: ['위 막기', ''],
    thrust: ['찌르기!', '']
  };
  let cueOn = false;
  let cueKind = null;
  let cueTimer = null;
  function showBigCue(kind, ms, combo) {
    const box = $('dcue');
    const open = kind === 'open';
    const [t, b] = open ? ['지금 베기!', ''] : CUE_TEXT[kind] || CUE_TEXT.left;
    $('dcIc').innerHTML = CUE_ICON[kind] || '';
    $('dcT').textContent = t;
    $('dcB').textContent = b;
    $('dcCb').textContent = combo || '';
    box.className = `dcue${open ? ' open' : ''}`;
    box.style.setProperty('--ms', `${Math.max(200, ms)}ms`);
    void box.offsetWidth;
    box.classList.add('on', 'go');
    cueKind = kind;
    cueOn = true;
    clearTimeout(cueTimer);
    cueTimer = setTimeout(hideBigCue, Math.max(400, ms) + 250);
  }
  function hideBigCue() {
    clearTimeout(cueTimer);
    cueOn = false;
    $('dcue').classList.remove('on', 'go');
    cueKind = null;
    if (mode === 'play') render();
  }

  // ---------- 소켓 ----------
  function join() {
    mode = 'connecting';
    $('msgT').textContent = '들어가는 중…';
    $('msgB').textContent = '';
    $('btnMsg').classList.add('hidden');
    show('vMsg');
    if (socket.connected) socket.emit('join', { role: 'controller', room: ROOM, token });
    else socket.connect();
  }
  socket.on('connect', () => {
    measureRtt();
    banner('');
    socket.emit('join', { role: 'controller', room: ROOM, token });
  });
  socket.on('disconnect', () => {
    if (me) banner('서버 연결이 끊겼어요. 다시 잇는 중…');
  });
  socket.on('assigned', (p) => {
    if (!p || p.game !== 'saber') {
      const code = encodeURIComponent((p && p.code) || ROOM);
      location.replace(`${PLAY_URL(p && p.game ? p.game : 'baseball')}?room=${code}`);
      return;
    }
    me = p;
    noRoomTries = 0;
    document.documentElement.style.setProperty('--c', p.color);
    tut.setColor(p.color);
    $('me').textContent = p.name;
    if (pendingCal && basis) {
      pendingCal = false;
      send('calibrate', {});
    }
    if (mode === 'connecting' || mode === 'msg') mode = 'idle';
    render();
    maybeTutorial();
  });
  socket.on('players', (payload) => {
    roster = payload && Array.isArray(payload.players) ? payload.players : [];
    if (mode === 'wait') render();
  });
  socket.on('ready_state', (st) => {
    readySt = st || null;
    readySent = false;
    if (mode === 'wait') paintReady();
  });
  socket.on('display_status', ({ connected } = {}) => {
    displayOn = Boolean(connected);
    banner(connected ? '' : '큰 화면이 꺼져 있어요. 다시 열리면 이어서 해요.');
    // 경기 화면이면 showPlay 가 칼날과 웅웅 소리를 끄거나 다시 켭니다.
    render();
  });
  socket.on('no_room', () => {
    // 서버가 막 다시 떴으면 큰 화면이 같은 코드로 방을 다시 만들 때까지 잠깐 기다립니다.
    if (noRoomTries++ < 15) {
      message('방에 다시 연결하는 중', '잠시만 기다려 주세요.');
      setTimeout(() => socket.connected && socket.emit('join', { role: 'controller', room: ROOM, token }), 2000);
      return;
    }
    message('방을 찾을 수 없어요', '큰 화면의 QR을 다시 찍어 주세요.');
  });
  socket.on('room_full', (d) => message(tr('{n}명이 꽉 찼어요', { n: (d && d.max) || 10 }), '빈자리가 생기면 다시 찍어 주세요.'));
  socket.on('replaced', () => message('다른 탭에서 열었어요', '마지막으로 연 화면에서 조작해요.'));
  socket.on('room_closed', () => message('방이 닫혔어요', '큰 화면의 새 QR을 찍어 주세요.'));

  socket.on('game_state', (s) => {
    const prev = state;
    state = s && typeof s === 'object' ? s : { phase: 'lobby' };
    const info = myInfo();
    const prevInfo = prev.players && me ? prev.players[me.slot] : null;
    // 점화·꺼짐 소리
    const stage = state.phase === 'playing' ? state.stage : null;
    if (info && stage !== lastStage) {
      if (stage === 'live' && !info.down) {
        if (curMode() === 'drone') ignite();
        haptics.buzz([60]);
      } else if (lastStage === 'live' && stage !== 'intro') retract();
    }
    if (info && prevInfo && info.down && !prevInfo.down) {
      retract();
      haptics.buzz([200, 80, 300], { color: '#ff3a5a' });
    }
    if (stage !== 'live' && cueOn) hideBigCue();
    // 시작 연출이 시작되면, 끝나기 직전에 칼자루 자세를 한 번 더 잡습니다(그때 칼을 세워 들고 있어요)
    if (stage === 'intro' && lastStage !== 'intro' && curMode() === 'drone') scheduleAutoCal();
    else if (stage !== 'intro') clearTimeout(introCalTimer);
    lastStage = stage;
    if (state.phase === 'playing' && prev.phase !== 'playing') lastResult = null;
    render();
  });

  socket.on('cue', (c) => {
    const kind = c && c.kind;
    if (kind === 'duel') {
      // 로봇이 칼을 들어 올림: 막을 쪽 큰 표시 + 경고 진동
      const combo = c.of > 1 ? tr('연속 {n}/{c}', { n: Number(c.n || 0) + 1, c: c.of }) : '';
      if (mode === 'play') showBigCue(c.dir, Number(c.ms) || 1000, combo);
      beep();
      haptics.play('warn', 0.8);
      return;
    }
    if (kind === 'open') {
      if (mode === 'play') showBigCue('open', Number(c.ms) || 1200, '');
      tone(1568, 0.12, 0.2, 'triangle');
      haptics.buzz([16, 30, 16], { color: '#ffd23a' });
      return;
    }
    // 드론 훈련: 광탄이 곧 몸에 닿음
    cueOn = true;
    clearTimeout(cueTimer);
    cueTimer = setTimeout(() => {
      cueOn = false;
      if (mode === 'play') render();
    }, 700);
    if (mode === 'play') {
      const st = $('status');
      st.textContent = '막아요!';
      st.className = 'status warn';
      const cel = $('cue');
      cel.classList.remove('on');
      void cel.offsetWidth;
      cel.classList.add('on');
    }
    beep();
    haptics.play('warn', 0.6);
  });

  // 결과 소리. 진동은 큰 화면이 같이 보내는 d2c haptic 이 맡습니다.
  socket.on('hit', (h) => {
    const kind = h && h.kind;
    const st = $('status');
    const say = (t, cls) => {
      if (mode !== 'play') return;
      st.textContent = t;
      st.className = `status${cls ? ` ${cls}` : ''}`;
    };
    if (kind === 'deflect') clash(false);
    else if (kind === 'hurt') {
      zap();
      say(curMode() === 'duel' ? '베였어요!' : '맞았어요!', 'warn');
    } else if (kind === 'kill') boom();
    else if (kind === 'parry') {
      clash(true);
      say('막았다!');
    } else if (kind === 'strike') {
      say(h.n >= 2 ? tr('{n}연타!', { n: h.n }) : '베기!');
    } else if (kind === 'weak') {
      // 너무 약한 휘두르기: 알려 주고 진동 한 번
      lastWeakAt = performance.now();
      haptics.tick();
      say('더 크게!', 'warn');
    } else if (kind === 'blocked') {
      clash(false);
      say('막혔어요', 'warn');
    } else if (kind === 'win') {
      fanfare();
      hideBigCue();
      say('협동 성공');
    }
  });

  socket.on('result', (r) => {
    lastResult = r || null;
    if (r?.result === 'win') haptics.play('success');
    render();
  });

  // ---------- 버튼 ----------
  $('btnStart').addEventListener('click', async () => {
    if (mode !== 'start') return;
    mode = 'connecting';
    $('btnStart').disabled = true;
    // iPhone 은 탭 안에서, await 전에 화면 꺼짐 방지·소리·권한을 함께 요청해야 합니다(권한은 한 번에 묻습니다).
    keepAwake();
    audio();
    buildHum();
    haptics.unlock();
    const perm = await requestMotionPermission();
    permDenied = perm === 'denied';
    window.addEventListener('deviceorientation', onOrientation);
    window.addEventListener('devicemotion', onMotion);
    if (!ROOM) {
      message('방 코드가 없어요', '큰 화면의 QR을 찍어 주세요.');
      return;
    }
    if (permDenied || !window.isSecureContext) return sensorHelp();
    message('동작 센서 확인 중', '폰을 세워 주세요.');
    awaitSensors();
  });
  $('btnGo').addEventListener('click', () => {
    audio();
    keepAwake();
    if (iAmReady()) return;
    // 칼자루 자세는 준비를 누르는 지금 자세로 일단 잡습니다(시작 연출 끝 무렵에 한 번 더 잡음).
    if (!basis && gotOri && state.phase !== 'playing') captureBasis(true, true);
    sendReady();
  });
  $('btnCalLobby').addEventListener('click', recalNow);
  // 경기 중 '다시 맞추기': 길게 눌러야 동작
  let recalTimer = null;
  const recalCancel = () => {
    if (recalTimer) {
      clearTimeout(recalTimer);
      recalTimer = null;
      if (mode === 'play') {
        const st = $('status');
        st.textContent = '길게 눌러요';
        st.className = 'status';
      }
    }
  };
  $('btnRecal').addEventListener('pointerdown', (e) => {
    e.preventDefault();
    clearTimeout(recalTimer);
    recalTimer = setTimeout(() => {
      recalTimer = null;
      recalNow();
    }, 600);
  });
  $('btnRecal').addEventListener('pointerup', recalCancel);
  $('btnRecal').addEventListener('pointerleave', () => { clearTimeout(recalTimer); recalTimer = null; });
  $('btnRecal').addEventListener('pointercancel', () => { clearTimeout(recalTimer); recalTimer = null; });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      humSet(false);
      return;
    }
    if (mode !== 'start') keepAwake();
    if (actx && actx.state !== 'running') Promise.resolve(actx.resume()).catch(() => {});
    render();
  });
  // iOS 는 소리가 잠깐 멈췄다가 다음 터치에서 다시 켜질 수 있습니다.
  document.addEventListener('touchend', () => { if (actx && actx.state !== 'running') actx.resume(); }, { passive: true });

  if (!window.isSecureContext) $('httpNote').classList.remove('hidden');

  // ---------- 디버그 (&debug) ----------
  function debug(t) {
    if (DEBUG) $('debug').textContent = t;
  }
  if (DEBUG) {
    let lastO = 0;
    let lastM = 0;
    setInterval(() => {
      if (lastSwing && performance.now() - lastSwing.at < 4000) return;
      debug(`ori ${(oriCount - lastO) * 2}Hz motion ${(motCount - lastM) * 2}Hz rot ${Math.round(rotNow)}°/s rtt ${Math.round(rtt())}ms ` +
        `basis ${basis ? 'Y' : 'N'} mode ${mode} hum ${hum.on ? 'on' : 'off'}`);
      lastO = oriCount;
      lastM = motCount;
    }, 500);
  }
  // 시험용: 상태 보기, 연습 신호
  window.__saberPhone = {
    get state() { return state; }, get mode() { return mode; }, get basis() { return basis; }, get tilt() { return curTilt(); },
    get ready() { return iAmReady(); }, get basisGood() { return basisGood; }, tut, ps,
    // 센서 흉내: 폰 윗부분 방향 top(세계 좌표, 위 +Y), 화면 방향 face 를 그대로 넣습니다.
    feedOri(top, face) {
      ori = { top: norm(top), face: norm(face) };
      const t = performance.now();
      oriBuf.push({ t, top: ori.top, face: ori.face });
      while (oriBuf.length && oriBuf[0].t < t - 1500) oriBuf.shift();
      if (!gotOri) { gotOri = true; sensorsChanged(); }
      autoBasis(t);
      streamPose(ori.top, ori.face, t);
      feedTilt(t);
    }
  };
  // 녹음을 대기 화면에서 미리 받아 두려고 컨텍스트만 먼저 만듭니다(소리는 시작/준비 탭에서 켜집니다).
  try { audio(); } catch (e) {}
})();
