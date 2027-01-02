// 오케스트라 폰 악기 22가지: 화면·감지기·소리·튜토리얼 단계(오르간은 피아노 건반을, 하프는 가로 화면 다섯 줄을 씁니다).
// 모든 소리는 이 폰 스피커에서 납니다(공용 synth.js). 판정은 큰 화면이 하고, 폰은 동작을 잡자마자 소리·진동을 냅니다.
//
// createInstrument(inst, env) → { el, kind, frame(now), tutorial(), destroy(), test }
// env: { inst, color(), synth, voice(name), part(), diff(), clock(), send(ev, data, vol), signal(name, data), noSensor(), rtt(),
//        dyn(), openMic(voice), debug(text), action(kind, data) }
//   clock() → { song: 곡 진행 중인지, beat, bpm, live: 판정 중인지 }
import {
  INSTRUMENTS, ICONS, targetAt, valvesFor, pitchForValves, valveLabel, FREE_VALVE_NOTE, FLUTE_NOTES, fluteKeys, flutePitch, slideFor, slidePitch, stringFor,
  solfa, noteName, patternOf, PATTERNS, DIR_ARROW, DIR_KO, VOICE_FIX, PITCH_TOL, T, harpStrings, HARP_N,
} from '/orchestra/parts.js';
import { createFlick, createHarpTracker, slidePosition } from '/orchestra/gesture.js';
import { warmHarp } from '/orchestra/sounds.js';
import { createBreath, createPitch } from './audio-in.js';
import { sensors } from './sensors.js';
import { haptics } from '/common/haptics.js';

const DEBUG = new URLSearchParams(location.search).has('debug');
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const r2 = (x) => Math.round(x * 100) / 100;
const now = () => performance.now();
function div(cls, html) { const e = document.createElement('div'); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
const isBlack = (m) => [1, 3, 6, 8, 10].includes(((m % 12) + 12) % 12);

// Keep the note readout stable while a tone is sustained. Recreating its
// children every frame also triggered the page translation observer.
function readout(host, title, detail) {
  if (!host.firstElementChild) host.append(document.createElement('b'), document.createElement('span'));
  const top = host.firstElementChild, bottom = host.lastElementChild;
  if (top.textContent !== title) top.textContent = title;
  if (bottom.textContent !== detail) bottom.textContent = detail;
}

// A captured thumb can keep blowing while another finger changes a key.
// Leaving the button bounds should not end a note by accident.
function holdButton(button, change) {
  const fingers = new Set();
  const set = active => { button.classList.toggle('on', active); change(active); };
  button.addEventListener('pointerdown', e => {
    e.preventDefault();
    try { button.setPointerCapture(e.pointerId); } catch {}
    fingers.add(e.pointerId);
    if (fingers.size === 1) set(true);
  });
  const up = e => { if (fingers.delete(e.pointerId) && !fingers.size) set(false); };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(type, up);
  return () => { fingers.clear(); set(false); };
}

// 액션 공통 꼬리표: 감지한 뒤 지난 시간(ago), 폰 왕복 시간(rtt), 폰이 본 박(pb)
function stamp(env, t, extra) {
  const c = env.clock();
  return { ...extra, ago: Math.max(0, Math.round(now() - t)), rtt: Math.round(env.rtt()), pb: c.song ? r2(c.beat) : null };
}
// 곡 진행 중이면 그 시점 가까운 악보 음
function nearNote(env, sec = 0.3) {
  const c = env.clock(), p = env.part();
  if (!c.song || !p) return null;
  let best = null, bd = 1e9;
  for (const n of p.notes) {
    const dt = Math.abs((n.b - c.beat) * 60 / c.bpm);
    if (dt < bd) { bd = dt; best = n; }
    if (n.b > c.beat + 4) break;
  }
  return bd <= sec ? best : null;
}
// 입력이 안 먹었을 때 짧게 알려 주는 한 줄(진동 한 번 + 글자). 같은 말이 너무 자주 뜨지 않게 쉽니다.
function createNudge(el) {
  const n = div('ins-nudge', '');
  el.appendChild(n);
  let at = -1e9, tm = 0;
  return (text, gap = 2200) => {
    const t = now();
    if (t - at < gap) return;
    at = t;
    n.textContent = text;
    n.classList.add('show');
    clearTimeout(tm);
    tm = setTimeout(() => n.classList.remove('show'), 1300);
    haptics.tick({ noFlash: true });
  };
}
// 지금 불러야/불어야 할 음이 시작한 지 ms 넘게 소리가 없으면 true (곡 진행 중일 때만)
function dueSilent(env, t, on, ms = 700) {
  const c = env.clock(), p = env.part();
  if (!c.song || !c.live || !p || on) return false;
  const tg = targetAt(p, c.beat);
  if (!tg || tg.rest || !tg.note) return false;
  const since = ((c.beat - tg.note.b) * 60) / c.bpm * 1000;
  return since > ms && since < ms + 500;
}
function metronome(env, ms = 600) {
  const drums = env.voice('drums');
  const id = setInterval(() => { try { drums.play(37, { vel: 0.45 }); } catch (e) {} }, ms);
  return () => clearInterval(id);
}

// ═════════════════════ 드럼(막대기처럼 아래로 톡) ═════════════════════
function createDrum(env) {
  const el = div('ins drum ' + env.inst, `
    <div class="drum-stage" id="drumStage">
      <div class="drum-shell"></div>
      <div class="drum-head"><i class="drum-logo">${ICONS[env.inst]}</i></div>
      <div class="drum-ripple"></div>
      <div class="stick l"></div><div class="stick r"></div>
      <div class="drum-pow"></div>
    </div>
    <div class="ins-hint"><b>아래로 톡! 화면을 눌러도 돼요</b></div>
    <div class="ins-note hidden" id="drumFb">센서가 없어요 · 화면을 눌러요</div>`);
  const stage = el.querySelector('.drum-stage');
  // 쉬움은 살짝만 흔들어도, 보통은 예전 쉬움 정도, 어려움은 예전 그대로
  const TH = { easy: 6, normal: 9, hard: 13.5 };
  let inPeak = false, peak = 0, peakT = 0, lastHit = -1e9, peakGrav = null, lastAny = -1e9, weakAt = 0;
  const nudge = createNudge(el);
  const drums = env.voice(INSTRUMENTS[env.inst].synth);
  const off = sensors.onMotion((d) => {
    if (env.active && !env.active()) return;
    const a = Math.hypot(d.lin[0], d.lin[1], d.lin[2]);
    const r = Math.hypot(d.rot[0], d.rot[1], d.rot[2]);
    const s = a + r * 0.01;
    const thr = TH[env.diff()] || TH.easy;
    if (!inPeak) {
      if (s > thr && d.t - lastHit > 90 && d.t - lastAny > 90) { inPeak = true; peak = s; peakT = d.t; peakGrav = d.grav; weakAt = 0; }
      // 흔들다 문턱을 못 넘고 멈추면 조용히 넘기지 않고 알려 줍니다
      else if (s > thr * 0.6) weakAt = weakAt || d.t;
      else if (weakAt && s < thr * 0.3) { if (d.t - weakAt < 600 && lastAny < weakAt) nudge('더 크게!'); weakAt = 0; }
    } else if (s > peak) { peak = s; peakT = d.t; peakGrav = d.grav; }
    else if (s < peak * 0.6 || d.t - peakT > 70) {
      inPeak = false;
      lastHit = peakT;
      const vel = clamp((peak - thr) / 24 + 0.4, 0.3, 1);
      const gx = peakGrav ? peakGrav[0] / 9.8 : 0;
      hit(vel, Math.abs(gx) > 0.62 ? (gx > 0 ? 1 : 2) : 0, peakT);
    }
  });
  function hit(vel, tom, t = now()) {
    lastAny = Math.max(lastAny, t);
    const near = !tom ? nearNote(env, 0.25) : null;
    let note = tom === 1 ? 45 : tom === 2 ? 48 : near ? near.m : 38;
    drums.play(note, { vel });
    // 폰 스피커는 킥(낮은 북)이 잘 안 들려서 낮은 탐을 살짝 겹칩니다.
    if (env.inst === 'drum' && (note === 36 || note === 35)) drums.play(43, { vel: vel * 0.55 });
    if (note === 49) drums.play(38, { vel: vel * 0.6 });
    stage.classList.remove('hit', 'tom');
    void stage.offsetWidth;
    stage.classList.add('hit');
    if (tom) stage.classList.add('tom');
    stage.style.setProperty('--pow', vel.toFixed(2));
    haptics.hit(vel, { silent: true, noFlash: true });
    env.send('play', stamp(env, t, { k: 'hit', vel: r2(vel), tom }));
    env.action('hit', { vel });
    env.signal('hit', { vel, tom: Boolean(tom) });
  }
  stage.addEventListener('pointerdown', (e) => {
    // 화면을 눌러도 늘 칩니다(센서와 겹쳐 두 번 울리지 않게 60ms 쉼)
    e.preventDefault();
    if (now() - lastAny < 60) return;
    const r = stage.getBoundingClientRect();
    const side = (e.clientX - r.left) / r.width;
    hit(0.85, side < 0.18 ? 2 : side > 0.82 ? 1 : 0);
  });
  return {
    el, kind: 'strike',
    frame() { el.querySelector('#drumFb').classList.toggle('hidden', !env.noSensor()); },
    tutorial() {
      // 센서가 없거나 막혀도 화면 버튼으로 칠 수 있게
      const fb = (stage2) => {
        if (!env.noSensor() && !DEBUG) return null;
        const b = document.createElement('button');
        b.className = 'tut-btn';
        b.textContent = '눌러서 치기';
        b.onclick = () => hit(0.8, 0);
        stage2.appendChild(b);
        return () => b.remove();
      };
      return [
        { title: '아래로 톡!', svg: 'strike', waitFor: 'hit', okText: '좋은 소리!', render: fb },
        { title: '딸깍에 맞춰 네 번', svg: 'strike', waitFor: 'hit', count: 4, hint: '네 번 쳐요',
          render: (s, api) => { const stop = metronome(env, 640); const c = fb(s); return () => { stop(); if (c) c(); }; } },
      ];
    },
    destroy() { off(); },
    test: { hit },
  };
}

// ═════════════════════ 캐스터네츠(손목을 탁! 털기 · 빠르게 흔들면 드르륵) ═════════════════════
// 폰을 쥐고 손목을 탁 털면(회전 속도가 확 튐) 딸깍. 빠르게 흔들면 드르륵. 감지는 /orchestra/gesture.js 의 createFlick.
// 손목 동작과 화면 터치를 모두 받습니다.
function createCastanets(env) {
  const el = div('ins cast', `
    <div class="cast-stage">
      <div class="cast-glow"></div>
      <div class="shell top"><i></i></div><div class="shell bot"><i></i></div>
      <div class="cast-cord"></div>
    </div>
    <div class="cast-flick" aria-hidden="true"><i class="cf-phone"></i><i class="cf-arc"></i></div>
    <div class="ins-hint"><b id="castHow">손목을 탁! 털어요</b><span id="castSub">빠르게 흔들면 드르륵</span></div>`);
  const stage = el.querySelector('.cast-stage');
  const cast = env.voice('castanets');
  function anim(roll) {
    stage.classList.remove('clap', 'roll');
    void stage.offsetWidth;
    stage.classList.add(roll ? 'roll' : 'clap');
  }
  function tap(vel = 0.8, t = now()) {
    cast.play(85 + Math.round((Math.random() - 0.5) * 2), { vel });
    anim(false);
    haptics.play('tick', 1, { silent: true });
    env.send('play', stamp(env, t, { k: 'tap', vel: r2(vel) }));
    env.action('hit', { vel });
    env.signal('tap', { vel });
  }
  function roll(t = now(), vel = 0.85) {
    for (let k = 0; k < 6; k++) cast.play(85, { when: env.synth.now() + k * 0.032, vel: vel - k * 0.07 });
    anim(true);
    haptics.buzz([12, 18, 12, 18, 12], { silent: true });
    env.send('play', stamp(env, t, { k: 'tap', vel: r2(vel), roll: 1 }));
    env.action('roll', {});
    env.signal('roll', {});
    env.signal('tap', { vel, roll: true });
  }
  // 자이로(회전 속도)가 없는 폰: 움직임 값은 오는데 회전이 1.5초 넘게 늘 0 이면 가속도만으로 보고, 화면 톡톡도 받습니다
  let firstMotion = 0, sawRot = false;
  const noGyro = () => !sawRot && firstMotion && now() - firstMotion > 1500;
  const flick = createFlick({ diff: () => env.diff(), gyro: () => !noGyro() });
  const off = sensors.onMotion((d) => {
    if (env.active && !env.active()) return;
    if (!firstMotion) firstMotion = now();
    if (!sawRot && (d.rot[0] || d.rot[1] || d.rot[2])) sawRot = true;
    const e = flick.feed(d);
    if (!e) return;
    if (e.type === 'roll') roll(e.t, Math.max(0.6, e.vel));
    else tap(e.vel, e.t);
  });
  // 두 손가락을 거의 같이 대면 드르륵.
  const tapsOk = () => env.noSensor() || DEBUG || noGyro();
  function bindPad(pad) {
    const active = new Map();
    let lastRoll = -1e9;
    const down = (e) => {
      e.preventDefault();
      const t = now();
      let two = false;
      for (const [id, t0] of active) if (id !== e.pointerId && t - t0 < 120) two = true;
      active.set(e.pointerId, t);
      if (two && t - lastRoll > 200) { lastRoll = t; roll(t); }
      else if (!two) {
        const r = pad.getBoundingClientRect();
        const dy = (e.clientY - r.top) / r.height;
        tap(clamp(1.05 - dy * 0.4, 0.55, 1), t);
      }
    };
    const up = (e) => active.delete(e.pointerId);
    pad.addEventListener('pointerdown', down);
    pad.addEventListener('pointerup', up);
    pad.addEventListener('pointercancel', up);
    return () => { pad.removeEventListener('pointerdown', down); pad.removeEventListener('pointerup', up); pad.removeEventListener('pointercancel', up); };
  }
  const unbind = bindPad(el);
  // 튜토리얼: 센서가 없으면 화면 톡 버튼, 있으면 털어 보라는 그림만. 센서 확인(1.5초)이 끝나기 전에 열릴 수 있어
  // 톡을 받을지는 누를 때마다, 글자는 조금씩 다시 봅니다.
  const tutStage = (label, tapLabel) => (s) => {
    const p = div('tut-pad', `<div class="cast-stage mini"><div class="shell top"><i></i></div><div class="shell bot"><i></i></div></div><span></span>`);
    s.appendChild(p);
    const sp = p.querySelector('span');
    const relabel = () => { sp.textContent = T(tapsOk() ? tapLabel : label); };
    relabel();
    const tm = setInterval(relabel, 400);
    const u = bindPad(p);
    return () => { clearInterval(tm); u(); p.remove(); };
  };
  return {
    el, kind: 'tap',
    frame() {
      const fb = env.noSensor();
      el.classList.toggle('taps', fb);
      el.querySelector('#castHow').textContent = fb ? T('화면을 톡톡!') : T('손목을 탁! 털어요');
      el.querySelector('#castSub').textContent = fb ? T('센서가 없어요 · 두 손가락 = 드르륵') : T('빠르게 흔들면 드르륵');
    },
    tutorial() {
      return [
        { title: '폰을 쥐고 손목을 탁!', waitFor: 'tap', count: 3, hint: '세 번 털어요', render: tutStage('탁!', '톡!') },
        { title: '빠르게 흔들면 드르륵', waitFor: 'roll', okText: '드르륵!', render: tutStage('빠르게 흔들어요', '두 손가락 = 드르륵') },
      ];
    },
    destroy() { off(); unbind(); },
    test: { tap, roll, flick: (d) => sensors.inject(d) },
  };
}

// ═════════════════════ 피아노(진짜 건반) ═════════════════════
function mountKeyboard(host, { lo, hi, mini = false, big = false, bars = false, onDown, onUp }) {
  // 흰 건반 경계(C·F)로 넓히고, 최소 1.5옥타브(18반음)를 보장합니다.
  let a = Math.floor(lo), b = Math.ceil(hi);
  while (b - a < 18) { a -= 1; b += 1; }
  while (isBlack(a) || ![0, 5].includes(((a % 12) + 12) % 12)) a--;
  while (isBlack(b) || ![4, 11].includes(((b % 12) + 12) % 12)) b++;
  const whites = [];
  for (let m = a; m <= b; m++) if (!isBlack(m)) whites.push(m);
  const root = div('kb' + (mini ? ' mini' : ''));
  const view = div('kb-view');
  const track = div('kb-track');
  view.appendChild(track);
  const bar = div('kb-bar', `<button type="button" class="kb-z" data-z="-1">－</button><div class="kb-map"><div class="kb-win"></div></div><button type="button" class="kb-z" data-z="1">＋</button>`);
  for (const btn of bar.querySelectorAll('.kb-z'))
    btn.setAttribute('aria-label', T(btn.dataset.z === '1' ? '건반 확대' : '건반 축소'));
  if (!mini) root.appendChild(bar);
  root.appendChild(view);
  host.appendChild(root);
  const keys = new Map();
  const labels = [];
  for (let m = a; m <= b; m++) {
    const rootNote = m % 12 === 0;
    const name = rootNote ? solfa(m) + (Math.floor(m / 12) - 1) : solfa(m);
    const label = rootNote || (!mini && (big || bars)) ? '<span>' + name + '</span>' : '';
    const k = div('key ' + (isBlack(m) ? 'blk' : 'wht'), label);
    if (label) labels.push({ span: k.firstChild, center: isBlack(m) ? whites.indexOf(m - 1) + 1 : whites.indexOf(m) + .5 });
    k.dataset.m = m;
    track.appendChild(k);
    keys.set(m, k);
  }
  const horizontal = matchMedia('(orientation: landscape)');
  const visible = () => mini ? whites.length : Math.min(whites.length, big ? (horizontal.matches ? 12 : 7) : (horizontal.matches ? 17 : 10));
  let vis = visible();
  let landscape = horizontal.matches;
  let off = 0, ww = 40, userAt = 0;
  function layout() {
    if (landscape !== horizontal.matches) {
      landscape = horizontal.matches;
      const mid = off + vis / 2;
      vis = visible();
      off = mid - vis / 2;
    }
    const W = view.clientWidth || 360;
    ww = W / vis;
    const bw = ww * (bars ? .96 : ww < 39 ? .68 : .6);
    root.style.setProperty('--key-width', ww + 'px');
    track.style.width = `${whites.length * ww}px`;
    whites.forEach((m, i) => { const k = keys.get(m); k.style.left = `${i * ww}px`; k.style.width = `${ww}px`; });
    for (let m = a; m <= b; m++) {
      if (!isBlack(m)) continue;
      const i = whites.indexOf(m - 1);
      const k = keys.get(m);
      k.style.left = `${(i + 1) * ww - bw / 2}px`;
      k.style.width = `${bw}px`;
    }
    setOff(off);
  }
  function setOff(x) {
    off = clamp(x, 0, Math.max(0, whites.length - vis));
    // Keep the partly visible key playable, but avoid cutting the name of
    // a note in half at the edge of the keyboard as the score scrolls.
    for (const { span, center } of labels) {
      const clipped = center - off < .29 || center - off > vis - .29;
      if (span.hidden !== clipped) span.hidden = clipped;
    }
    track.style.transform = `translateX(${(-off * ww).toFixed(1)}px)`;
    const map = bar.querySelector('.kb-win');
    map.style.left = `${(off / whites.length) * 100}%`;
    map.style.width = `${(vis / whites.length) * 100}%`;
  }
  const whiteIdx = (m) => { const i = whites.indexOf(m); return i >= 0 ? i : whites.indexOf(m - 1) + 0.5; };
  /** 건반 가운데 x(보이는 칸 기준 px) */
  const keyX = (m) => (isBlack(m) ? whites.indexOf(m - 1) + 1 : whites.indexOf(m) + 0.5) * ww - off * ww;
  // 누르기: 손가락마다 지금 건반을 기억(미끄러지면 옆 건반으로)
  const held = new Map();
  function keyAt(x, y) {
    const e = document.elementFromPoint(x, y);
    const k = e && e.closest ? e.closest('.key') : null;
    return k && track.contains(k) ? Number(k.dataset.m) : null;
  }
  function velAt(m, y) {
    const k = keys.get(m);
    if (!k) return 0.75;
    const r = k.getBoundingClientRect();
    return clamp(0.45 + ((y - r.top) / r.height) * 0.55, 0.4, 1);
  }
  view.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try { view.setPointerCapture(e.pointerId); } catch (err) {}
    const m = keyAt(e.clientX, e.clientY);
    if (m == null) return;
    held.set(e.pointerId, m);
    keys.get(m).classList.add('on');
    onDown(m, e.pointerId, velAt(m, e.clientY));
  });
  view.addEventListener('pointermove', (e) => {
    if (!held.has(e.pointerId)) return;
    const m = keyAt(e.clientX, e.clientY);
    const prev = held.get(e.pointerId);
    if (m == null || m === prev) return;
    // Absorb small touch jitter near the edge of a raised key.
    const r = keys.get(m).getBoundingClientRect();
    const inset = Math.min(3, r.width * .12);
    if (e.clientX < r.left + inset || e.clientX > r.right - inset) return;
    held.set(e.pointerId, m);
    if (![...held.values()].includes(prev)) keys.get(prev).classList.remove('on');
    onUp(prev, e.pointerId);
    keys.get(m).classList.add('on');
    onDown(m, e.pointerId, velAt(m, e.clientY));
  });
  const up = (e) => {
    const m = held.get(e.pointerId);
    if (m == null) return;
    held.delete(e.pointerId);
    if (![...held.values()].includes(m)) keys.get(m).classList.remove('on');
    onUp(m, e.pointerId);
  };
  view.addEventListener('pointerup', up);
  view.addEventListener('pointercancel', up);
  view.addEventListener('lostpointercapture', up);
  const release = () => { for (const pointerId of held.keys()) up({ pointerId }); };
  // 위쪽 작은 지도: 끌어서 옮기기, －/＋ 로 보이는 건반 수
  const mapEl = bar.querySelector('.kb-map');
  let dragMap = false;
  const mapMove = (e) => {
    const r = mapEl.getBoundingClientRect();
    setOff(((e.clientX - r.left) / r.width) * whites.length - vis / 2);
    userAt = now();
  };
  mapEl.addEventListener('pointerdown', (e) => { e.preventDefault(); dragMap = true; try { mapEl.setPointerCapture(e.pointerId); } catch (err) {} mapMove(e); });
  mapEl.addEventListener('pointermove', (e) => { if (dragMap) mapMove(e); });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
    mapEl.addEventListener(type, () => { dragMap = false; });
  bar.querySelectorAll('.kb-z').forEach((btn) => btn.addEventListener('click', () => {
    const c = off + vis / 2;
    vis = clamp(vis - Number(btn.dataset.z) * 2, 7, Math.max(7, whites.length));
    layout();
    setOff(c - vis / 2);
    userAt = now();
  }));
  const ro = new ResizeObserver(() => layout());
  ro.observe(view);
  layout();
  return {
    root, keys, lo: a, hi: b,
    keyX, get ww() { return ww; }, get width() { return view.clientWidth; },
    highlight(map) {
      for (const [m, k] of keys) {
        const v = map.get(m);
        k.classList.toggle('next', v === 'next');
        k.classList.toggle('soon', v === 'soon');
        k.classList.toggle('tgt', v === 'tgt');
      }
    },
    flash(m) { const k = keys.get(m); if (!k) return; k.classList.remove('flash'); void k.offsetWidth; k.classList.add('flash'); },
    follow(m) {
      if (m == null || now() - userAt < 650 || mini || held.size || dragMap) return;
      const i = whiteIdx(m);
      if (i < off + 1.5 || i > off + vis - 2.5) setOff(off + ((i - vis / 2) - off) * 0.18);
    },
    centerOn(m) { setOff(whiteIdx(m) - vis / 2); },
    release,
    destroy() { release(); ro.disconnect(); root.remove(); },
  };
}

// 오르간도 같은 건반을 씁니다. 다른 점: 누르고 있는 동안 소리가 이어지고(파이프 오르간), 묶인 빠른 음(fill)은 치지 않고 한 음을 길게 끕니다.
function createPiano(env) {
  const organ = env.inst === 'organ';
  const glock = env.inst === 'glock';
  const bars = glock || env.inst === 'marimba';
  const el = div('ins piano ' + env.inst + (bars ? ' glock' : ''), `<canvas class="fall" id="fallCv"></canvas><div class="kb-host"></div><div class="ins-mini-hint" id="pianoHint"></div>`);
  const piano = env.voice(env.inst);
  const nudge = createNudge(el);
  const voices = new Map(); // pointerId -> { v, m }
  const played = new Set();
  let partRef = null;
  let kb = null;
  const fall = el.querySelector('#fallCv');
  const fg = fall.getContext('2d');
  function rebuild() {
    const p = env.part();
    partRef = p;
    played.clear();
    if (kb) kb.destroy();
    const lo = p && p.notes.length ? p.lo : glock ? 79 : 60;
    const hi = p && p.notes.length ? p.hi : glock ? 98 : 76;
    const big = env.diff() !== 'hard';
    kb = mountKeyboard(el.querySelector('.kb-host'), { lo, hi, big, bars, onDown: (m, id, vel) => down(m, id, vel), onUp: (m, id) => up(m, id) });
    const first = p && p.notes[0] ? p.notes[0].m : glock ? 84 : 64;
    kb.centerOn(first);
  }
  function target(beat, bpm) {
    const p = env.part();
    if (!p) return null;
    const d0 = env.diff();
    const win = d0 === 'easy' ? 0.55 : d0 === 'normal' ? 0.45 : 0.32;
    for (const n of p.notes) {
      if (played.has(n.i) || n.chord) continue;
      const dt = (n.b - beat) * 60 / bpm;
      if (dt < -win) { played.add(n.i); continue; }
      if (dt <= (d0 === 'hard' ? win : d0 === 'easy' ? 1.4 : 1.1)) return n;
      return null;
    }
    return null;
  }
  function down(key, id, vel = 0.8, t = now()) {
    const c = env.clock();
    const diff = env.diff();
    let m = key, tgt = null;
    if (c.song && env.part()) {
      tgt = target(c.beat, c.bpm);
      if (tgt && diff !== 'hard') {
        m = tgt.m; // 쉬움·보통은 아무 건반이나 눌러도 맞는 음
        played.add(tgt.i);
        // 묶인 음을 이어서 칩니다(빠른 대목을 한 번에). 오르간은 한 음을 길게 끕니다.
        const spb = 60 / c.bpm;
        if (!organ) for (const f of tgt.fill) piano.play(f[2], { when: env.synth.now() + f[0] * spb, dur: Math.max(0.12, f[1] * spb * 0.95), vel: vel * (f[3] || 0.8) });
      } else if (tgt && diff === 'hard') {
        const chord = env.part().notes.filter((n) => Math.abs(n.b - tgt.b) < 0.01 && n.m === key);
        if (chord.length) played.add(chord[0].i);
        else if (tgt.m !== key) nudge(`${solfa(tgt.m)} 건반!`, 1500); // 다른 건반이면 어느 건반인지 알려 줌
      }
    }
    const v = piano.noteOn(m, { vel: vel * env.dyn() });
    const prev = voices.get(id);
    if (prev) prev.v.off();
    voices.set(id, { v, m });
    if (m !== key && kb) kb.flash(m);
    haptics.play('tick', 1, { silent: true });
    env.send('play', stamp(env, t, { k: 'key', m, km: key, vel: r2(vel), fi: !organ && tgt && m === tgt.m && diff !== 'hard' ? tgt.i : undefined }));
    env.action('key', { m });
    env.signal('key', { m, key });
    if (voices.size >= 2) env.signal('chord', { ms: [...voices.values()].map((x) => x.m) });
  }
  function up(key, id) {
    const h = voices.get(id);
    if (!h) return;
    voices.delete(id);
    h.v.off();
    // Easy mode can map two different fingers to the same written note.
    if (![...voices.values()].some(other => other.m === h.m)) env.send('release', { m: h.m });
  }
  rebuild();
  let partSeen = env.part();
  function frame() {
    if (env.part() !== partSeen) { partSeen = env.part(); rebuild(); }
    const c = env.clock();
    const p = env.part();
    const diff = env.diff();
    const map = new Map();
    // 떨어지는 막대(쉬움·보통)
    const r = fall.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
    if (fall.width !== W || fall.height !== H) { fall.width = W; fall.height = H; }
    fg.clearRect(0, 0, W, H);
    const showFall = c.song && p && diff !== 'hard';
    el.classList.toggle('hard', diff === 'hard' || !c.song);
    el.querySelector('#pianoHint').textContent = c.song && diff !== 'hard' ? T(bars ? '음판을 톡톡 쳐요' : organ ? '아무 건반이나 꾹 누르고 있어요' : '아무 건반이나 톡') : organ && !c.song ? T('누르고 있는 동안 울려요') : '';
    if (showFall) {
      const ahead = 2.4;
      const col = env.color();
      let nextDone = false;
      for (const n of p.notes) {
        const dt = (n.b - c.beat) * 60 / c.bpm;
        if (dt < -0.3) continue;
        if (dt > ahead) break;
        const x = kb.keyX(n.m) * dpr;
        const w = (isBlack(n.m) ? kb.ww * 0.5 : kb.ww * 0.78) * dpr;
        const y = H - (dt / ahead) * H;
        const h = Math.max(8 * dpr, (n.d * 60 / c.bpm / ahead) * H * 0.9);
        const done = played.has(n.i);
        fg.globalAlpha = done ? 0.25 : 1;
        fg.fillStyle = col;
        fg.shadowColor = col;
        fg.shadowBlur = done ? 0 : 12 * dpr;
        rr(fg, x - w / 2, y - h, w, h, 6 * dpr);
        fg.fill();
        fg.shadowBlur = 0;
        fg.globalAlpha = 1;
        if (!done && !n.chord) {
          if (!nextDone) { map.set(n.m, 'next'); nextDone = true; kb.follow(n.m); }
          else if (!map.has(n.m) && dt < 1.4) map.set(n.m, 'soon');
        }
      }
      // 판정선
      fg.fillStyle = 'rgba(255,255,255,.35)';
      fg.fillRect(0, H - 2 * dpr, W, 2 * dpr);
    }
    if (c.song && p && diff === 'hard') {
      // Exact-note mode still has to keep upcoming keys reachable. No
      // automatic note substitution or highlights in this mode.
      const next = p.notes.find(n => !n.chord && !played.has(n.i) && n.b >= c.beat - .25);
      if (next && (kb.keyX(next.m) < kb.ww / 2 || kb.keyX(next.m) > kb.width - kb.ww / 2)) kb.follow(next.m);
    }
    if (kb) kb.highlight(map);
  }
  return {
    el, kind: 'keys', frame,
    tutorial() {
      const seq = glock ? [84, 88, 91] : [60, 64, 67];
      let k = 0;
      return [
        { title: bars ? '빛나는 음판을 톡 쳐요' : organ ? '빛나는 건반을 꾹 눌러요' : '빛나는 건반을 눌러요', waitFor: 'key', count: 3, hint: '도 · 미 · 솔',
          check: (d) => (d.key === seq[k] ? (k++, true) : `${solfa(seq[k])} 건반이 빛나요`),
          render: (s) => {
            k = 0;
            const box = div('tut-kb');
            s.appendChild(box);
            const mk = mountKeyboard(box, { lo: seq[0], hi: seq[0] + 12, mini: true, onDown: (m, id, vel) => down(m, 'tut' + id, vel), onUp: (m, id) => up(m, 'tut' + id) });
            const tm = setInterval(() => mk.highlight(new Map([[seq[Math.min(k, 2)], 'next']])), 120);
            return () => { clearInterval(tm); mk.destroy(); box.remove(); };
          } },
      ];
    },
    release() { kb.release(); },
    destroy() { kb.destroy(); for (const h of voices.values()) h.v.off(); },
    test: { down: (m) => { down(m, 'test', 0.8); setTimeout(() => up(m, 'test'), 220); }, get kb() { return kb; } },
  };
}
function rr(g, x, y, w, h, r) {
  const q = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + q, y); g.arcTo(x + w, y, x + w, y + h, q); g.arcTo(x + w, y + h, x, y + h, q); g.arcTo(x, y + h, x, y, q); g.arcTo(x, y, x + w, y, q);
  g.closePath();
}

// ═════════════════════ 관악기(트럼펫·호른): 마이크에 "후" + 밸브 ═════════════════════
function ringMeter(cls = '') {
  const e = div('ring ' + cls, `<svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="52" class="ring-bg"/><circle cx="60" cy="60" r="52" class="ring-fg" pathLength="100"/></svg><div class="ring-txt"><b></b><span></span></div>`);
  const title = e.querySelector('b'), subtitle = e.querySelector('span');
  return {
    el: e,
    set(level, big, small) {
      e.style.setProperty('--lv', clamp(level, 0, 1).toFixed(3));
      e.classList.toggle('on', level > 0.04);
      if (big != null && title.textContent !== big) title.textContent = big;
      if (small != null && subtitle.textContent !== small) subtitle.textContent = small;
    },
  };
}
function mountValves(host, onChange, cls = '') {
  const box = div('valves ' + cls, [1, 2, 3].map((k) => `<button type="button" class="valve" data-v="${k}"><i></i><b>${k}</b></button>`).join(''));
  host.appendChild(box);
  const press = new Map(); // pointerId -> valve
  const btns = [...box.querySelectorAll('.valve')];
  const mask = () => { let m = 0; for (const v of press.values()) m |= 1 << (v - 1); return m; };
  const paint = () => { const m = mask(); btns.forEach((b, i) => b.classList.toggle('on', Boolean(m & (1 << i)))); onChange(m); };
  btns.forEach((b) => {
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch (err) {} press.set(e.pointerId, Number(b.dataset.v)); paint(); });
  });
  const up = (e) => { if (press.delete(e.pointerId)) paint(); };
  box.addEventListener('pointerup', up);
  box.addEventListener('pointercancel', up);
  box.addEventListener('lostpointercapture', up);
  box.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') up(e); });
  return {
    el: box,
    hint(m) { btns.forEach((b, i) => b.classList.toggle('want', m != null && Boolean(m & (1 << i)))); },
    set(m) { press.clear(); [1, 2, 3].forEach((v) => { if (m & (1 << (v - 1))) press.set('k' + v, v); }); paint(); },
    destroy() { box.remove(); },
  };
}
function mountSlide(host, onChange, cls = '') {
  const box = div('brass-slide ' + cls, '<div class="rail"></div><div class="handle"></div>' + [1,2,3,4,5,6,7].map(n => '<b>' + n + '</b>').join(''));
  host.appendChild(box);
  const stops = [...box.querySelectorAll('b')];
  let position = -1, finger = null;
  box.setAttribute('role', 'slider');
  box.setAttribute('aria-label', T('트롬본'));
  box.setAttribute('aria-valuemin', '1');
  box.setAttribute('aria-valuemax', '7');
  box.tabIndex = 0;
  function set(pos) {
    if (position === pos) return;
    position = pos;
    box.setAttribute('aria-valuenow', String(pos + 1));
    box.style.setProperty('--slide', String(pos));
    stops.forEach((stop, i) => stop.classList.toggle('active', i === pos));
    onChange(pos);
  }
  function move(e) {
    if (finger !== e.pointerId) return;
    const r = box.getBoundingClientRect();
    const pos = slidePosition((e.clientX - r.left) / Math.max(1, r.width), e.type === 'pointerdown' ? null : position);
    if (pos !== position) haptics.tick({ noFlash: true });
    set(pos);
  }
  box.addEventListener('pointerdown', e => {
    e.preventDefault();
    if (finger != null) return;
    finger = e.pointerId;
    try { box.setPointerCapture(finger); } catch {}
    move(e);
  });
  box.addEventListener('pointermove', move);
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
    box.addEventListener(type, e => { if (finger === e.pointerId) finger = null; });
  box.addEventListener('keydown', e => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    set(clamp(position + (e.key === 'ArrowRight' ? 1 : -1), 0, 6));
  });
  set(0);
  return {
    set, destroy() { box.remove(); },
    hint(pos) { stops.forEach((stop, i) => stop.classList.toggle('want', i === pos)); },
  };
}
function createWind(env) {
  const horn = env.inst === 'horn', flute = INSTRUMENTS[env.inst].woodwind;
  const slide = env.inst === 'trombone';
  const mount = slide ? mountSlide : mountValves;
  const shift = { piccolo: 12, clarinet: -24, oboe: -12 }[env.inst] || 0;
  const fingering = slide ? slideFor : flute ? fluteKeys : valvesFor;
  const el = div('ins wind' + (horn ? ' horn' : flute ? ' flute' : ''), `
    <div class="wind-top"><div class="wind-meter"></div><div class="wind-side"><div class="wind-now" id="windNow"></div><div class="wind-next" id="windNext"></div></div></div>
    <div class="valve-host"></div>
    <button type="button" class="blowbtn" id="blowBtn">눌러서 불기</button>
    <div class="ins-hint" id="windHint"><b>후~ 불어요</b></div>
    <div class="ins-note hidden" id="micNote"></div>`);
  const synthInst = env.voice(env.inst);
  const nudge = createNudge(el);
  const meter = ringMeter();
  el.querySelector('.wind-meter').appendChild(meter.el);
  let mask = 0, lastMask = 0, voice = null, curM = null, lastSend = 0, button = false;
  const valveSrc = { main: 0, tut: 0 };
  const setMask = (src, m) => {
    valveSrc[src] = m;
    mask = slide ? m : valveSrc.main | valveSrc.tut;
    // 숨을 넣지 않고 키만 누르면 음을 미리 듣습니다. 이 소리는 채점하지 않습니다.
    if (src === 'main' && m && !voice && !button)
      synthInst.play(pitchNow().m, { vel: 0.62, dur: 0.2 });
  };
  const valves = mount(el.querySelector('.valve-host'), (m) => setMask('main', m));
  let breath = null, micState = 'opening';
  const meters = new Set();
  env.openMic(false).then((mic) => {
    if (!mic) { micState = 'denied'; return; }
    breath = createBreath(mic);
    micState = mic.sim ? 'sim' : 'on';
  });
  let breathUntil = 0;
  const blowBtn = el.querySelector('#blowBtn');
  const stopBlow = holdButton(blowBtn, held => {
    button = held;
    if (held) breathUntil = now() + 115;
  });
  let wasOn = false;
  function pitchNow() {
    const c = env.clock();
    const p = env.part();
    if (c.song && p && p.notes.length) {
      const tg = targetAt(p, c.beat);
      const t = tg ? tg.m : 67;
      return { m: env.diff() !== 'hard' ? t : slide ? slidePitch(mask, t) : flute ? flutePitch(mask, t) : pitchForValves(mask, t), want: tg ? fingering(tg.m) : null, tg };
    }
    const base = FREE_VALVE_NOTE[mask] ?? 67;
    return { m: slide ? 53 - mask : flute ? FLUTE_NOTES[mask] + shift : horn ? base - 7 : base, want: null, tg: null };
  }
  function frame(t = now()) {
    const pressed = button || t < breathUntil;
    let st = breath && (!env.active || env.active()) ? breath.read(t) : { on: false, level: 0 };
    if (pressed && !st.on) st = { on: true, onset: !wasOn, level: 0.8 };
    // 큰 버튼은 마이크와 똑같이 먹습니다(늘 보임)
    const note = el.querySelector('#micNote');
    note.classList.toggle('hidden', micState !== 'denied');
    note.textContent = T('버튼으로 불어요');
    // 불 차례인데 소리가 안 나면 알려 줍니다(시끄러운 방·마이크 막힘)
    if (dueSilent(env, t, st.on)) nudge(micState === 'denied' ? '버튼을 눌러요' : '더 세게 후~');
    const pn = pitchNow();
    const lv = st.level;
    const d = env.diff();
    // 밸브 안내: 보통은 눌러야 할 밸브를 밝혀 주고, 어려움은 악보 숫자만
    valves.hint(env.clock().song && d === 'normal' && pn.want != null ? pn.want : null);
    readout(el.querySelector('#windNow'), solfa(pn.m), noteName(pn.m));
    const nx = pn.tg && pn.tg.next;
    el.querySelector('#windNext').textContent = env.clock().song && nx ? (d !== 'hard' ? T('다음 {n}', { n: solfa(nx.m) }) : T(slide ? '다음 {n} · 위치 {v}' : flute ? '다음 {n} · 키 {v}' : '다음 {n} · 밸브 {v}', { n: solfa(nx.m), v: slide ? fingering(nx.m) + 1 : valveLabel(fingering(nx.m)) })) : '';
    meter.set(lv, st.on ? T('후~') : '', st.on ? '' : T('불어요'));
    for (const f of meters) f(lv, st.on, pn.m);
    if (st.on) {
      if (!voice || st.onset) {
        if (voice) voice.off();
        voice = synthInst.noteOn(pn.m, { vel: 0.5 + lv * 0.4 });
        curM = pn.m;
        env.send('play', stamp(env, t, { k: 'blow', m: pn.m, vl: mask, vel: r2(lv) }));
        env.action('blow', { lv });
        env.signal('blow', { mask });
        lastMask = mask;
      } else if (pn.m !== curM || mask !== lastMask) {
        voice.setPitch(pn.m, 0.025);
        const art = mask !== lastMask;
        curM = pn.m;
        env.send('play', stamp(env, t, { k: 'slur', m: pn.m, vl: mask, art: art ? 1 : 0 }));
        if (art) env.signal('valve', { mask });
        lastMask = mask;
      }
      voice.setLevel((0.35 + lv * 0.85) * env.dyn());
      if (t - lastSend > 80) { lastSend = t; env.send('level', { lv: r2(lv), m: curM, vl: mask }, true); }
    } else if (voice) {
      voice.off();
      voice = null;
      env.send('release', {});
      env.action('rest', {});
    }
    wasOn = st.on;
    el.classList.toggle('blowing', st.on);
  }
  return {
    el, kind: 'wind', frame,
    tutorial() {
      const meterStage = (s, withValves) => {
        const box = div('tut-wind');
        const m2 = ringMeter('mini');
        box.appendChild(m2.el);
        let v2 = null;
        if (withValves) v2 = mount(box, (m) => setMask('tut', m), 'mini');
        const st = div('tut-mic');
        box.appendChild(st);
        const b2 = document.createElement('button');
        b2.className = 'tut-btn ghost';
        b2.textContent = '눌러서 불기';
        holdButton(b2, held => { button = held; });
        box.appendChild(b2);
        s.appendChild(box);
        const f = (lv, on, m) => {
          m2.set(lv, on ? solfa(m) : '', on ? noteName(m) : T('후~'));
          st.textContent = micState === 'denied' ? T('버튼으로 불어요') : micState === 'opening' ? T('마이크 여는 중…') : '';
        };
        meters.add(f);
        return () => { meters.delete(f); setMask('tut', slide ? valveSrc.main : 0); button = false; if (v2) v2.destroy(); box.remove(); };
      };
      return [
        { title: '마이크에 후~ 불어요', waitFor: 'blow', okText: '소리가 났어요!', render: (s) => meterStage(s, false) },
        { title: slide ? '불며 슬라이드 이동' : flute ? '키를 누르며 불어요' : '밸브를 누르며 불어요', waitFor: ['valve', 'blow'],
          check: (d) => (d.mask ? true : slide ? '슬라이드를 움직여요' : flute ? '키를 눌러요' : '밸브를 눌러요'), render: (s) => meterStage(s, true) },
      ];
    },
    release() {
      stopBlow(); breathUntil = 0; wasOn = false;
      if (!slide) valves.set(0);
      if (voice) { voice.off(); voice = null; env.send('release', {}); }
    },
    destroy() { if (voice) voice.off(); valves.destroy(); },
    test: { blow(level = 0.8) { if (breath) breath.sim.level = level; else button = level > 0; }, valves: (m) => valves.set(m), get mic() { return micState; } },
  };
}

// ═════════════════════ 바이올린(옆으로 들고 활 긋기) ═════════════════════
// 활 패드: 손가락을 대자마자 한 음(터치만 해도 됨), 방향을 바꿀 때마다 새 음. minSpeed 는 새 방향으로 인정하는 빠르기(px/초).
function mountBowPad(host, { onStroke, onMove, onStop, minSpeed = () => 140 }, cls = '') {
  const pad = div('bowpad ' + cls, `<div class="bow"><i class="bow-stick"></i><i class="bow-hair"></i></div><div class="bowpad-hint">← 쓱쓱 →</div>`);
  host.appendChild(pad);
  const board = div('fingerboard', '<i></i><i></i><i></i><i></i>');
  pad.prepend(board);
  const bow = pad.querySelector('.bow');
  const strings = [...pad.querySelectorAll('.fingerboard i')];
  let id = null, lx = 0, ly = 0, lt = 0, vx = 0, vy = 0, dir = 0, axis = null, moved = 0, speed = 0, stopTimer = null, touched = false, tdir = 1;
  function trace(e) {
    const r = pad.getBoundingClientRect();
    const x = clamp((e.clientX - r.left) / r.width, 0, 1);
    const y = clamp((e.clientY - r.top) / r.height, 0, 1);
    bow.style.setProperty('--bx', ((x - .5) * 42) + '%');
    bow.style.top = (39 + y * 22) + '%';
  }
  pad.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (id != null) return;
    id = e.pointerId;
    try { pad.setPointerCapture(id); } catch (err) {}
    lx = e.clientX; ly = e.clientY; lt = e.timeStamp || now(); vx = vy = 0; dir = 0; axis = null; moved = 0;
    trace(e);
    // 대자마자 첫 음(움직임을 기다리지 않음)
    touched = true;
    tdir = -tdir; // 연습 음계가 한쪽으로만 가지 않게 번갈아
    onStroke(tdir, 0.6, lt);
  });
  pad.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    const t = e.timeStamp || now();
    const dt = Math.max(4, t - lt);
    const dx = e.clientX - lx, dy = e.clientY - ly;
    lx = e.clientX; ly = e.clientY; lt = t;
    vx = vx * 0.5 + (dx / dt) * 1000 * 0.5;
    vy = vy * 0.5 + (dy / dt) * 1000 * 0.5;
    moved += Math.hypot(dx, dy);
    if (!axis && moved > 14) axis = Math.abs(vx) >= Math.abs(vy) ? 'x' : 'y';
    trace(e);
    if (!axis) return;
    const v = axis === 'x' ? vx : vy;
    speed = Math.hypot(vx, vy);
    const sgn = Math.sign(v);
    let firstDirection;
    if (speed > minSpeed() && sgn && sgn !== dir) {
      dir = sgn;
      // 방금 터치로 낸 첫 음이 있으면 첫 움직임은 새 음으로 세지 않음
      if (touched) { touched = false; firstDirection = dir; }
      else onStroke(dir, clamp(speed / 1600, 0.25, 1), t);
    }
    if (dir) onMove(clamp(speed / 1500, .12, 1), firstDirection);
    clearTimeout(stopTimer);
    stopTimer = setTimeout(() => { if (dir) { dir = 0; onStop(); touched = false; } }, 160);
  });
  const up = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    clearTimeout(stopTimer);
    if (dir || touched) { dir = 0; touched = false; onStop(); }
  };
  pad.addEventListener('pointerup', up);
  pad.addEventListener('pointercancel', up);
  pad.addEventListener('lostpointercapture', up);
  const release = () => { if (id != null) up({ pointerId: id }); };
  let index = null;
  return {
    el: pad, release,
    string(i) {
      if (i === index) return;
      index = i;
      strings.forEach((s, j) => s.classList.toggle('playing', i === j));
    },
    destroy() { release(); clearTimeout(stopTimer); pad.remove(); },
  };
}
function createBowed(env) {
  const inst = env.inst;
  const { strings: STRINGS, open: OPEN_STRING } = INSTRUMENTS[inst];
  const el = div(inst === 'violin' ? 'ins violin' : 'ins violin ' + inst, `
    <div class="vio-top">
      <div class="vio-body"><i class="vio-f l"></i><i class="vio-f r"></i><div class="vio-strings">${STRINGS.map((s) => `<i data-s="${s}"></i>`).join('')}</div><i class="vio-bridge"></i></div>
      <div class="vio-info"><div class="wind-now" id="vioNow"></div><div class="wind-next" id="vioNext"></div></div>
    </div>
    <div class="vio-strbtns">${STRINGS.map((s, i) => `<button type="button" class="strbtn" data-i="${i}">${s}</button>`).join('')}</div>
    <div class="bow-host"></div>`);
  const vio = env.voice(inst);
  let voice = null, curM = null, level = 0, strHeld = null, scaleI = 4, lastSend = 0, bowing = false;
  const SCALE = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17].map(offset => OPEN_STRING[1] + offset);
  const strBtns = [...el.querySelectorAll('.strbtn')];
  const strSrc = new Map();
  const strPaint = () => { const v = [...strSrc.values()]; strHeld = v.length ? v[v.length - 1] : null; strBtns.forEach((b, i) => b.classList.toggle('on', strHeld === i)); };
  strBtns.forEach((b) => b.addEventListener('pointerdown', (e) => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch (err) {} strSrc.set(e.pointerId, Number(b.dataset.i)); strPaint(); if (!bowing) vio.play(OPEN_STRING[strHeld], { vel: 0.55, dur: 0.22 }); }));
  const strUp = (e) => { if (strSrc.delete(e.pointerId)) strPaint(); };
  el.querySelector('.vio-strbtns').addEventListener('pointerup', strUp);
  el.querySelector('.vio-strbtns').addEventListener('pointercancel', strUp);
  el.querySelector('.vio-strbtns').addEventListener('lostpointercapture', strUp);
  function pitchNow(newStroke, dir) {
    const c = env.clock(), p = env.part();
    if (c.song && p && p.notes.length) {
      const tg = targetAt(p, c.beat);
      const t = tg ? tg.m : 69;
      if (env.diff() !== 'hard') return { m: t, tg };
      // 어려움: 고른 현이 맞아야 그 음. 틀린 현이면 같은 손가락 자리로 다른 현 음(5도 어긋남)
      const want = stringFor(t, inst);
      if (strHeld == null) return { m: OPEN_STRING[want] === t ? t : OPEN_STRING[want], tg };
      return { m: strHeld === want ? t : t + (OPEN_STRING[strHeld] - OPEN_STRING[want]), tg };
    }
    if (strHeld != null) return { m: OPEN_STRING[strHeld], tg: null };
    if (newStroke) scaleI = clamp(scaleI + (dir > 0 ? 1 : -1), 0, SCALE.length - 1);
    return { m: SCALE[scaleI], tg: null };
  }
  function stroke(dir, vel, t = now()) {
    const pn = pitchNow(true, dir);
    if (voice) voice.off(env.synth.now() + 0.02);
    voice = vio.noteOn(pn.m, { vel: 0.4 + vel * 0.5 });
    curM = pn.m;
    level = vel;
    bowing = true;
    el.classList.add('bowing');
    el.classList.toggle('up', dir < 0);
    env.send('play', stamp(env, t, { k: 'bow', m: pn.m, dir, str: strHeld, vel: r2(vel) }));
    env.action('bow', { dir });
    env.signal('stroke', { dir, str: strHeld });
    if (strHeld != null) env.signal('string', { str: strHeld });
    strokeAt = t;
  }
  let strokeAt = 0;
  function move(lv, firstDirection) {
    level = level * .6 + lv * .4;
    // Onset happens on touch. Once the direction is known, update the bow
    // without scoring a second note for this same gesture.
    if (firstDirection) env.send('level', { lv: r2(level), m: curM, str: strHeld, dir: firstDirection });
  }
  function stop() {
    bowing = false;
    el.classList.remove('bowing');
    if (voice) { voice.off(); voice = null; env.send('release', {}); env.action('rest', {}); }
    if (strokeAt && now() - strokeAt > 900) env.signal('long', {});
  }
  const minSpeed = () => (env.diff() === 'hard' ? 140 : env.diff() === 'easy' ? 70 : 90);
  const pad = mountBowPad(el.querySelector('.bow-host'), { onStroke: stroke, onMove: move, onStop: stop, minSpeed });
  function frame(t = now()) {
    const c = env.clock();
    const hard = env.diff() === 'hard';
    el.classList.toggle('hard', hard || !c.song);
    if (voice && bowing) {
      const pn = pitchNow(false);
      if (pn.m !== curM) { voice.setPitch(pn.m, 0.03); curM = pn.m; env.send('play', stamp(env, t, { k: 'slur', m: pn.m, str: strHeld })); }
      voice.setLevel((0.3 + level * 0.9) * env.dyn());
      if (strokeAt && t - strokeAt > 1000) env.signal('long', {});
      if (t - lastSend > 80) { lastSend = t; env.send('level', { lv: r2(level), m: curM, str: strHeld }, true); }
    }
    const pn = c.song && env.part() ? targetAt(env.part(), c.beat) : null;
    const showM = voice ? curM : pn ? pn.m : strHeld != null ? OPEN_STRING[strHeld] : SCALE[scaleI];
    pad.string(bowing ? strHeld ?? stringFor(showM, inst) : strHeld);
    const wanted = hard && pn ? stringFor(pn.m, inst) : -1;
    strBtns.forEach((btn,i) => btn.classList.toggle('want', i === wanted));
    readout(el.querySelector('#vioNow'), solfa(showM), noteName(showM) + (hard && pn ? ' · ' + T('{s}현', { s: STRINGS[wanted] }) : ''));
    el.querySelector('#vioNext').textContent = !c.song ? '' : pn && pn.next ? (hard ? T('다음 {n} · {s}현', { n: solfa(pn.next.m), s: STRINGS[stringFor(pn.next.m, inst)] }) : T('다음 {n}', { n: solfa(pn.next.m) })) : '';
  }
  return {
    el, kind: 'bow', frame,
    tutorial() {
      const mini = (s) => {
        const box = div('tut-bow');
        s.appendChild(box);
        const pp = mountBowPad(box, { onStroke: stroke, onMove: move, onStop: stop, minSpeed }, 'mini');
        return () => { pp.destroy(); box.remove(); };
      };
      return [
        { title: inst === 'violin' ? '화면을 좌우로 쓱쓱' : INSTRUMENTS[inst].how, waitFor: 'stroke', count: 3, hint: '세 번 그어요', render: mini },
      ];
    },
    release() { pad.release(); strSrc.clear(); strPaint(); if (voice) stop(); },
    destroy() { pad.destroy(); if (voice) voice.off(); },
    test: {
      stroke: (dir = 1, ms = 600) => { stroke(dir, 0.8); const iv = setInterval(() => move(0.7), 50); setTimeout(() => { clearInterval(iv); stop(); }, ms); },
      string(i) { strSrc.clear(); if (i != null) strSrc.set('test', i); strPaint(); },
    },
  };
}

// ═════════════════════ 성악가(진짜 목소리 + 음정 보정) ═════════════════════
// 보정 방식: 마이크로 들은 음높이를 목표 음 쪽으로 끌어당긴 '합창 아~' 소리를 폰 스피커로 냅니다(목소리 크기를 그대로 따라감).
// 날목소리를 스피커로 다시 내보내지 않는 까닭: 폰 마이크와 스피커가 붙어 있어 되울림(하울링)이 납니다.
// 방 안 사람들은 노래하는 사람의 진짜 목소리와, 그 목소리를 따라 맞는 음으로 부르는 합창을 함께 듣습니다.
function createVoice(env) {
  const el = div('ins voice', `
    <canvas class="pitch-cv"></canvas>
    <div class="voice-top"><div class="wind-now" id="voNow"></div><div class="fixbadge" id="voFix"></div></div>
    <div class="voice-lv"><i></i></div>
    <button type="button" class="blowbtn hidden" id="humBtn">눌러서 노래</button>
    <div class="ins-hint"><b>노래해요</b><span id="voHint"></span></div>`);
  const choir = env.voice('choir');
  const nudge = createNudge(el);
  const cv = el.querySelector('.pitch-cv');
  const g = cv.getContext('2d');
  let pitch = null, micState = 'opening', voice = null, curM = null, unv = 0, lastSend = 0, hum = false;
  const trace = []; // { t, raw, fix, target }
  const meters = new Set();
  env.openMic(true).then((mic) => {
    if (!mic) { micState = 'denied'; return; }
    pitch = createPitch(mic);
    micState = mic.sim ? 'sim' : 'on';
  });
  let humUntil = 0;
  const humBtn = el.querySelector('#humBtn');
  const stopHum = holdButton(humBtn, held => {
    hum = held;
    if (held) humUntil = now() + 115;
  });
  let matchSince = 0, voicedSince = 0;
  let tutTarget = null;
  const voiced0 = (rd) => rd.midi != null && rd.midi > 35 && rd.midi < 96;
  function correct(raw, target, diff) {
    if (target == null) return Math.round(raw);
    const tOct = target + 12 * Math.round((raw - target) / 12);
    const dev = raw - tOct;
    const tol = PITCH_TOL[diff] || 1.6;
    if (Math.abs(dev) > tol * 2.4) return Math.round(raw); // 너무 멀면 가까운 반음으로만
    const fix = VOICE_FIX[diff] ?? 0.75;
    return raw - dev * fix;
  }
  const C_MAJOR = [0, 2, 4, 5, 7, 9, 11];
  function snapScale(raw) {
    let best = Math.round(raw), bd = 99;
    for (let m = Math.floor(raw) - 2; m <= Math.ceil(raw) + 2; m++) if (C_MAJOR.includes(((m % 12) + 12) % 12) && Math.abs(m - raw) < bd) { bd = Math.abs(m - raw); best = m; }
    return best;
  }
  function frame(t = now()) {
    const c = env.clock(), p = env.part(), diff = env.diff();
    let rd = pitch && (!env.active || env.active()) ? pitch.read() : { midi: null, level: 0 };
    const tg = c.song && p && p.notes.length ? targetAt(p, c.beat) : null;
    const target = tutTarget != null ? tutTarget : tg ? tg.m : null;
    if ((hum || t < humUntil) && rd.midi == null) rd = { midi: target != null ? target : 67, level: 0.75 };
    // 쉬움·보통은 큰 버튼이 늘 보이고 마이크와 똑같이 먹습니다. 어려움은 마이크를 못 쓸 때만(버튼은 음정이 늘 맞아서)
    humBtn.classList.toggle('hidden', c.song && diff === 'hard' && (micState === 'on' || micState === 'sim'));
    if (dueSilent(env, t, voiced0(rd))) nudge(micState === 'denied' ? '버튼을 눌러요' : '더 크게 불러요');
    const voiced = voiced0(rd);
    let fix = null;
    if (voiced) {
      unv = 0;
      fix = target != null ? correct(rd.midi, target, tutTarget != null ? 'normal' : diff) : snapScale(rd.midi);
      if (!voice) {
        voice = choir.noteOn(fix, { vel: 0.5 + rd.level * 0.4 });
        curM = fix;
        env.send('play', stamp(env, t, { k: 'sing', m: Math.round(fix), raw: r2(rd.midi), vel: r2(rd.level) }));
        env.action('sing', {});
        voicedSince = t;
      } else {
        voice.setPitch(fix, 0.04);
        if (Math.round(fix) !== Math.round(curM)) env.send('play', stamp(env, t, { k: 'slur', m: Math.round(fix), raw: r2(rd.midi) }));
        curM = fix;
      }
      voice.setLevel((0.3 + rd.level * 0.9) * env.dyn());
      if (t - lastSend > 80) { lastSend = t; env.send('level', { lv: r2(rd.level), m: r2(fix), raw: r2(rd.midi) }, true); }
      if (t - voicedSince > 1200) env.signal('voiced', { m: rd.midi });
      if (target != null) {
        const tOct = target + 12 * Math.round((rd.midi - target) / 12);
        if (Math.abs(rd.midi - tOct) <= 1.6) { if (!matchSince) matchSince = t; if (t - matchSince > 700) env.signal('match', {}); }
        else matchSince = 0;
      }
    } else if (voice) {
      if (!unv) unv = t;
      if (t - unv > 160) { voice.off(); voice = null; env.send('release', {}); env.action('rest', {}); matchSince = 0; }
    }
    trace.push({ t, raw: voiced ? rd.midi : null, fix: voiced ? fix : null, target });
    while (trace.length && trace[0].t < t - 4200) trace.shift();
    el.style.setProperty('--lv', (voiced ? rd.level : 0).toFixed(2));
    for (const f of meters) f(voiced ? rd.midi : null, fix, target);
    const pitchLabel = target ?? (voiced ? fix : null);
    readout(el.querySelector('#voNow'), pitchLabel == null ? T('아~') : solfa(pitchLabel), pitchLabel == null ? T('편하게 불러 봐요') : noteName(pitchLabel));
    el.querySelector('#voFix').textContent = c.song ? T('보정 {n}%', { n: Math.round((VOICE_FIX[diff] ?? 0.75) * 100) }) : T('보정 켜짐');
    el.querySelector('#voHint').textContent = micState === 'denied' ? T('버튼으로 노래해요') : micState === 'opening' ? T('마이크 여는 중…') : '';
    drawPitch(cv, g, trace, t, env.color());
  }
  return {
    el, kind: 'voice', frame,
    tutorial() {
      const meterStage = (s, tgt) => {
        tutTarget = tgt;
        const box = div('tut-voice', `<div class="tv-row"><div class="tv-k">내 목소리</div><b class="tv-raw">–</b></div><div class="tv-row"><div class="tv-k">맞춘 음</div><b class="tv-fix">–</b></div>${tgt != null ? `<div class="tv-row"><div class="tv-k">목표</div><b class="tv-tgt">${solfa(tgt)} · ${noteName(tgt)}</b></div><div class="tv-bar"><i></i><em></em></div>` : ''}<div class="tut-mic"></div>`);
        const b2 = document.createElement('button');
        b2.className = 'tut-btn ghost';
        b2.textContent = '눌러서 노래';
        holdButton(b2, held => { hum = held; });
        box.appendChild(b2);
        s.appendChild(box);
        const f = (raw, fix, target) => {
          box.querySelector('.tv-raw').textContent = raw != null ? `${solfa(raw)} ${noteName(raw)}` : '–';
          box.querySelector('.tv-fix').textContent = fix != null ? `${solfa(fix)} ${noteName(fix)}` : '–';
          box.querySelector('.tut-mic').textContent = micState === 'denied' ? T('버튼으로 노래해요') : micState === 'opening' ? T('마이크 여는 중…') : '';
          if (tgt != null) {
            const bar = box.querySelector('.tv-bar em');
            const dev = raw != null ? clamp(raw - (tgt + 12 * Math.round((raw - tgt) / 12)), -4, 4) : null;
            bar.style.left = dev == null ? '50%' : `${50 + dev * 11}%`;
            bar.style.opacity = dev == null ? '0.25' : '1';
            box.classList.toggle('near', dev != null && Math.abs(dev) <= 1.6);
          }
        };
        meters.add(f);
        return () => { meters.delete(f); tutTarget = null; hum = false; box.remove(); };
      };
      return [
        { title: '마이크에 아~ 불러요', waitFor: 'voiced', okText: '잘 들려요!', render: (s) => meterStage(s, null) },
      ];
    },
    release() {
      stopHum(); humUntil = 0; matchSince = 0;
      if (voice) { voice.off(); voice = null; env.send('release', {}); }
    },
    destroy() { if (voice) voice.off(); },
    test: { sing(midi, level = 0.7) { if (pitch) { pitch.sim.midi = midi; pitch.sim.level = midi == null ? 0 : level; } else hum = midi != null; }, get mic() { return micState; } },
  };
}
function drawPitch(cv, g, trace, t, color) {
  const r = cv.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
  if (!W || !H) return;
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  g.clearRect(0, 0, W, H);
  const last = trace[trace.length - 1];
  const center = last && last.target != null ? last.target : last && last.fix != null ? last.fix : 67;
  const span = 14;
  const yOf = (m) => H / 2 - ((m - center) / span) * H;
  // 반음 줄
  for (let m = Math.floor(center - span / 2); m <= center + span / 2; m++) {
    const y = yOf(m);
    const white = ![1, 3, 6, 8, 10].includes(((m % 12) + 12) % 12);
    g.fillStyle = white ? 'rgba(255,255,255,.06)' : 'rgba(0,0,0,.18)';
    g.fillRect(0, y - H / span / 2, W, H / span);
    if (white) { g.fillStyle = 'rgba(255,255,255,.35)'; g.font = `600 ${11 * dpr}px Pretendard, system-ui`; g.fillText(solfa(m), 6 * dpr, y + 4 * dpr); }
  }
  const xOf = (tt) => W - ((t - tt) / 4200) * W * 0.8 - W * 0.2;
  // 목표 띠
  g.fillStyle = color;
  g.globalAlpha = 0.35;
  for (const p of trace) if (p.target != null) { const y = yOf(p.target); g.fillRect(xOf(p.t), y - H / span / 2 + 2 * dpr, 3 * dpr, H / span - 4 * dpr); }
  g.globalAlpha = 1;
  // 내 목소리(흰 선, 목표와 같은 옥타브로 옮겨 그림)와 맞춘 음(내 색)
  const line = (key, style, w) => {
    g.strokeStyle = style; g.lineWidth = w * dpr; g.lineJoin = 'round';
    g.beginPath();
    let pen = false;
    for (const p of trace) {
      if (p[key] == null) { pen = false; continue; }
      let m = p[key];
      const ref = p.target != null ? p.target : center;
      m = m + 12 * Math.round((ref - m) / 12);
      const x = xOf(p.t), y = yOf(m);
      if (!pen) { g.moveTo(x, y); pen = true; } else g.lineTo(x, y);
    }
    g.stroke();
  };
  line('raw', 'rgba(255,255,255,.75)', 2.5);
  line('fix', color, 4);
  g.fillStyle = 'rgba(255,255,255,.5)';
  g.fillRect(W * 0.8, 0, 2 * dpr, H);
}

// ═════════════════════ 하프(가로 화면 · 세로 줄 다섯 개) ═════════════════════
// 줄 1~5 는 왼쪽(낮은 음) → 오른쪽(높은 음). 음은 곡의 지금 화음에서 저절로 고릅니다(parts.js harpStrings).
// 줄을 톡 치거나, 손가락으로 여러 줄을 쓸면 지나간 줄이 하나씩 한 번만 울립니다(gesture.js createHarpTracker).
const HARP_COL = ['#e0463c', '#f3efe4', '#f3efe4', '#3a7bd5', '#f3efe4']; // 진짜 하프처럼 도(빨강)·파(파랑) 줄 색을 섞어 둠(번호로 구분)
function mountHarpPad(host, { onPluck, notes, color, next, mini = false }) {
  const pad = div('harp-pad' + (mini ? ' mini' : ''), `<canvas class="harp-cv"></canvas><div class="harp-turn">${T('폰을 가로로 돌려요')}</div>`);
  host.appendChild(pad);
  const cv = pad.querySelector('canvas');
  const g = cv.getContext('2d');
  const amp = new Float32Array(HARP_N), at = new Float64Array(HARP_N);
  let W = 0, H = 0, dpr = 1, xs = [];
  const tr = createHarpTracker({ xs: [] });
  function layout() {
    const r = cv.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = Math.round(r.width * dpr); H = Math.round(r.height * dpr);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    // 줄 x(화면 px): 양 끝에 반 칸씩 여유
    xs = Array.from({ length: HARP_N }, (_, i) => r.left + ((i + 0.5) / HARP_N) * r.width);
    tr.setLayout(xs);
  }
  const ro = new ResizeObserver(layout);
  ro.observe(cv);
  function pluck(list, vel, t) {
    for (const i of list) { amp[i] = 1; at[i] = t; onPluck(i, vel, t); }
  }
  const down = (e) => {
    e.preventDefault();
    try { cv.setPointerCapture(e.pointerId); } catch (err) {}
    layout();
    const t = e.timeStamp && Math.abs(now() - e.timeStamp) < 1000 ? e.timeStamp : now();
    pluck(tr.down(e.pointerId, e.clientX), 0.8, t);
  };
  const move = (e) => {
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    const list = evs.length ? evs : [e];
    let n = 0;
    for (const ev of list) {
      const got = tr.move(e.pointerId, ev.clientX);
      n += got.length;
      pluck(got, 0.72, now());
    }
    return n;
  };
  const up = (e) => tr.up(e.pointerId);
  cv.addEventListener('pointerdown', down);
  cv.addEventListener('pointermove', move);
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);
  cv.addEventListener('lostpointercapture', up);
  layout();
  function draw(t) {
    if (!W || !H) { layout(); if (!W || !H) return; }
    g.clearRect(0, 0, W, H);
    const ns = notes();
    const nx = next ? next() : null;
    const top = (mini ? 26 : 34) * dpr, bot = H - (mini ? 34 : 46) * dpr;
    // 위·아래 나무 틀
    g.fillStyle = 'rgba(190,140,70,.22)';
    g.fillRect(0, top - 10 * dpr, W, 6 * dpr);
    g.fillRect(0, bot + 4 * dpr, W, 6 * dpr);
    for (let i = 0; i < HARP_N; i++) {
      const x = ((i + 0.5) / HARP_N) * W;
      const age = (t - at[i]) / 1000;
      const a = amp[i] * Math.exp(-age * 2.6);
      if (a < 0.01) amp[i] = 0;
      const hot = nx === i;
      // 다음에 뜯을 줄: 내 색 빛
      if (hot) {
        const gr = g.createLinearGradient(x - 40 * dpr, 0, x + 40 * dpr, 0);
        gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, hexA(color(), 0.28)); gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr;
        g.fillRect(x - 40 * dpr, top, 80 * dpr, bot - top);
      }
      // 떨리는 줄: 가운데가 가장 크게, 점점 잦아듦
      const w = (3.4 - i * 0.45) * dpr;
      const A = a * Math.min(26 * dpr, W / HARP_N * 0.28);
      const ph = age * (13 + i * 2.2) * Math.PI * 2;
      g.strokeStyle = a > 0.05 ? color() : HARP_COL[i];
      g.lineWidth = w;
      g.lineCap = 'round';
      g.shadowColor = color();
      g.shadowBlur = a > 0.05 ? 16 * dpr * a : 0;
      g.beginPath();
      const seg = 24;
      for (let k = 0; k <= seg; k++) {
        const u = k / seg;
        const y = top + (bot - top) * u;
        const dx = Math.sin(Math.PI * u) * A * Math.sin(ph) + Math.sin(Math.PI * 2 * u) * A * 0.25 * Math.sin(ph * 2.1);
        if (k === 0) g.moveTo(x + dx, y); else g.lineTo(x + dx, y);
      }
      g.stroke();
      g.shadowBlur = 0;
      // 번호(아래)와 음 이름(위)
      const R = (mini ? 13 : 17) * dpr;
      g.fillStyle = hot || a > 0.3 ? color() : 'rgba(255,255,255,.14)';
      g.beginPath(); g.arc(x, bot + R + 12 * dpr, R, 0, Math.PI * 2); g.fill();
      g.fillStyle = hot || a > 0.3 ? '#0b1220' : '#fff';
      g.font = `400 ${Math.round(R * 1.25)}px Anton, Impact, sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(String(i + 1), x, bot + R + 12 * dpr + dpr);
      if (ns && ns[i] != null) {
        g.fillStyle = a > 0.3 ? '#fff' : 'rgba(255,255,255,.6)';
        g.font = `800 ${Math.round((mini ? 11 : 13) * dpr)}px Pretendard, system-ui, sans-serif`;
        g.fillText(solfa(ns[i]), x, top - 22 * dpr);
      }
    }
    g.textAlign = 'start'; g.textBaseline = 'alphabetic';
  }
  return { el: pad, draw, flash(i) { amp[i] = 1; at[i] = now(); }, destroy() { ro.disconnect(); pad.remove(); }, get xs() { return xs.slice(); } };
}
function hexA(hex, a) {
  const h = String(hex).replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
function createHarp(env) {
  const el = div('ins harp', `<div class="harp-host"></div><div class="ins-mini-hint" id="harpHint"></div>`);
  const harp = env.voice('harp');
  const nudge = createNudge(el);
  const ringing = new Array(HARP_N).fill(null);
  let lastStrings = '', glissN = 0, glissAt = 0;
  const played = new Set();
  function stringsNow() {
    const c = env.clock();
    const song = env.song ? env.song() : null;
    return harpStrings(c.song && song ? song : null, c.song ? c.beat : 0);
  }
  // 다음에 뜯을 줄(곡 진행 중): 아직 안 친 가장 가까운 악보 음의 줄
  function nextString() {
    const c = env.clock(), p = env.part();
    if (!c.song || !p) return null;
    for (const n of p.notes) {
      if (played.has(n.i)) continue;
      const dt = (n.b - c.beat) * 60 / c.bpm;
      if (dt < -0.25) continue;
      return dt < 1.6 ? n.str : null;
    }
    return null;
  }
  function pluck(i, vel = 0.8, t = now()) {
    const ms = stringsNow();
    const m = ms[i];
    // 같은 줄을 다시 뜯으면 앞 울림을 살짝 누르고 새로
    if (ringing[i]) ringing[i].off(env.synth.now() + 0.005);
    ringing[i] = harp.noteOn(m, { vel: vel * env.dyn() });
    haptics.play('tick', 1, { silent: true, noFlash: true });
    // 곡 중이면 가까운 악보 음을 친 것으로 표시(다음 줄 안내가 넘어가게)
    const near = nearNote(env, 0.35);
    if (near) played.add(near.i);
    env.send('play', stamp(env, t, { k: 'pluck', m, str: i, vel: r2(vel) }));
    env.action('pluck', { m });
    env.signal('pluck', { str: i });
    if (t - glissAt > 450) glissN = 0;
    glissAt = t;
    if (++glissN >= 3) env.signal('gliss', { n: glissN });
  }
  const pad = mountHarpPad(el.querySelector('.harp-host'), { onPluck: (i, v, t) => pluck(i, v, t), notes: stringsNow, color: env.color, next: nextString });
  let partSeen = null;
  function frame(t = now()) {
    const ms = stringsNow();
    const key = ms.join(',');
    if (key !== lastStrings) { lastStrings = key; warmHarp(env.synth.ctx, ms); }
    if (env.part() !== partSeen) { partSeen = env.part(); played.clear(); }
    const c = env.clock();
    const diff = env.diff();
    el.querySelector('#harpHint').textContent = c.song ? (diff === 'hard' ? T('빛나는 줄을 뜯어요') : T('아무 줄이나 톡 · 쓸어도 돼요')) : T('줄을 톡 · 여러 줄을 쓸어요');
    el.classList.toggle('portrait', window.innerHeight > window.innerWidth);
    pad.draw(t);
  }
  return {
    el, kind: 'harp', frame,
    tutorial() {
      const mini = (s) => {
        const box = div('tut-harp');
        s.appendChild(box);
        const pp = mountHarpPad(box, { onPluck: (i, v, t) => pluck(i, v, t), notes: stringsNow, color: env.color, mini: true });
        let raf = 0;
        const loop = () => { pp.draw(now()); raf = requestAnimationFrame(loop); };
        loop();
        return () => { cancelAnimationFrame(raf); pp.destroy(); box.remove(); };
      };
      return [
        { title: '줄을 톡 뜯어요', waitFor: 'pluck', count: 3, hint: '1~5번 줄 아무거나', render: mini },
        { title: '손가락으로 여러 줄을 쓸어요', waitFor: 'gliss', okText: '아름다운 소리!', render: mini },
      ];
    },
    destroy() { for (const v of ringing) if (v) v.off(); pad.destroy(); },
    test: {
      pluck: (i, vel = 0.8) => pluck(i, vel),
      /** 손가락으로 x 비율(0~1) a → b 를 쓸기(가짜 포인터 이벤트) */
      gliss(a = 0.02, b = 0.98, steps = 12) {
        const cv = el.querySelector('.harp-cv');
        const r = cv.getBoundingClientRect();
        const y = r.top + r.height * 0.5;
        const fire = (type, x) => cv.dispatchEvent(new PointerEvent(type, { pointerId: 77, clientX: r.left + r.width * x, clientY: y, bubbles: true, cancelable: true }));
        fire('pointerdown', a);
        for (let k = 1; k <= steps; k++) fire('pointermove', a + (b - a) * (k / steps));
        fire('pointerup', b);
      },
      get strings() { return stringsNow(); },
      get xs() { return pad.xs; },
    },
  };
}

// ═════════════════════ 지휘자(폰 = 지휘봉) ═════════════════════
// deviceorientation 으로 폰 윗부분(지휘봉 끝)이 가리키는 방향을 좌우·위아래 각도로 바꾸고, 빠르게 움직이다 멈칫하는 순간(박점)을 잡습니다.
// 박점 직전 움직임 방향으로 아래(1)·왼쪽(2)·오른쪽(3)·위(4)를 가립니다.
const RD = Math.PI / 180;
function qFromEuler(x, y, z) {
  const c1 = Math.cos(x / 2), c2 = Math.cos(y / 2), c3 = Math.cos(z / 2);
  const s1 = Math.sin(x / 2), s2 = Math.sin(y / 2), s3 = Math.sin(z / 2);
  return [s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 - s1 * s2 * c3, c1 * c2 * c3 + s1 * s2 * s3];
}
function qRot(q, v) {
  const [x, y, z, w] = q;
  const ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2], iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2];
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
}
function topVector(o) { return qRot(qFromEuler(o.beta * RD, o.alpha * RD, -o.gamma * RD), [0, 0, -1]); }

function createBaton(env) {
  const el = div('ins baton', `
    <canvas class="bat-cv"></canvas>
    <div class="bat-info"><div><span>빠르기</span><b id="batTempo">–</b></div><div><span>셈여림</span><b id="batDyn">mf</b></div><div><span>박</span><b id="batBeat">–</b></div></div>
    <button type="button" class="recal" id="batRecal">다시 맞추기</button>
    <div class="ins-hint"><b>박자를 저어요</b><span id="batHint">화면을 톡 쳐도 박이에요</span></div>`);
  const cv = el.querySelector('.bat-cv');
  const g = cv.getContext('2d');
  let yaw0 = null;
  let last = null; // { t, x, y }
  let vx = 0, vy = 0, sp = 0;
  let inStroke = false, peak = 0, peakV = [0, 0], lastIctus = -1e9, recent = [], strokeLen = 0;
  const trail = []; // { t, x, y }
  const hits = []; // { t, dir, n }
  let lastPose = 0, beatInBar = 0, dynWord = 'mf', tempoPct = null;
  const tick = env.voice('drums');
  const nudge = createNudge(el);
  let wasSong = false;
  // 쉬움·보통은 살짝만 저어도 박으로 잡습니다(시작 문턱, 최소 세기). 어려움은 예전 그대로
  const thr = () => (env.diff() === 'hard' ? { start: 55, peak: 85 } : { start: 38, peak: 55 });
  function pos(o) {
    const top = topVector(o);
    const yaw = Math.atan2(top[0], -top[2]) / RD;
    const pitch = Math.asin(clamp(top[1], -1, 1)) / RD;
    if (yaw0 == null) yaw0 = yaw;
    let x = yaw - yaw0;
    if (x > 180) x -= 360;
    if (x < -180) x += 360;
    // 기준 방향이 아주 천천히 따라오게(오래 지휘하면 몸이 조금씩 돌아가므로)
    yaw0 += x * 0.0015;
    return { x: -x, y: pitch };
  }
  const offO = sensors.onOrient((o) => {
    if (env.active && !env.active()) return;
    const p = pos(o);
    const t = o.t;
    if (last && p.x === last.x && p.y === last.y) return; // 같은 값이 겹쳐 오는 폰
    if (last) {
      const dt = Math.max(8, t - last.t) / 1000;
      vx = vx * 0.45 + ((p.x - last.x) / dt) * 0.55;
      vy = vy * 0.45 + ((p.y - last.y) / dt) * 0.55;
      strokeLen += Math.hypot(p.x - last.x, p.y - last.y);
    }
    last = { t, ...p };
    trail.push({ t, x: p.x, y: p.y });
    while (trail.length && trail[0].t < t - 1400) trail.shift();
    feed(t);
    if (t - lastPose > 50) { lastPose = t; env.send('pose', { x: r2(p.x), y: r2(p.y) }, true); }
  });
  function feed(t) {
    sp = Math.hypot(vx, vy);
    const c = env.clock();
    const beatMs = c.song ? (60000 / c.bpm) : 600;
    const refr = Math.max(170, beatMs * 0.42);
    if (!inStroke) {
      if (sp > thr().start && t - lastIctus > refr * 0.6) { inStroke = true; peak = sp; peakV = [vx, vy]; strokeLen = 0; }
    } else {
      if (sp > peak) { peak = sp; peakV = [vx, vy]; }
      else if (sp < peak * 0.38 && peak <= thr().peak) {
        // 저었는데 모자라서 박으로 못 잡았을 때: 조용히 넘기지 않고 알려 줍니다
        inStroke = false;
        if (peak > thr().start * 0.8) nudge('더 크게 저어요');
      } else if (sp < peak * 0.38) {
        inStroke = false;
        if (t - lastIctus < refr) return;
        const avg = recent.length ? recent.reduce((a, b) => a + b, 0) / recent.length : peak;
        if (peak < avg * 0.42) return; // 작은 되튐은 박이 아님
        lastIctus = t;
        recent.push(peak);
        if (recent.length > 6) recent.shift();
        ictus(t, dirOf(peakV), strokeLen);
      } else if (sp < 25) inStroke = false;
    }
  }
  function dirOf([x, y]) {
    const a = Math.atan2(y, x) / RD; // 0 오른쪽, 90 위
    if (a > 45 && a < 135) return 'up';
    if (a < -45 && a > -135) return 'down';
    return Math.abs(a) <= 45 ? 'right' : 'left';
  }
  function ictus(t, dir, size) {
    hits.push({ t, dir });
    while (hits.length > 8) hits.shift();
    const sz = clamp(size, 2, 120);
    dynWord = sz < 10 ? 'pp' : sz < 18 ? 'p' : sz < 28 ? 'mp' : sz < 40 ? 'mf' : sz < 56 ? 'f' : 'ff';
    tick.play(dir === 'down' ? 76 : 77, { vel: dir === 'down' ? 0.75 : 0.45 });
    haptics.hit(dir === 'down' ? 0.55 : 0.3, { silent: true, noFlash: true });
    env.send('beat', stamp(env, t, { dir, size: Math.round(sz) }));
    env.action('beat', { dir });
    env.signal('beat', { dir, size: sz });
    // 한 마디(무늬 순서대로 4번)
    const pat = PATTERNS['4/4'].map((x) => x[1]);
    const seq = hits.slice(-4).map((h) => h.dir);
    if (seq.length === 4 && seq.every((d2, i) => d2 === pat[i])) env.signal('bar', {});
  }
  // 센서 없는 폰·PC: 화면을 밀면 그 방향 박
  let sw = null;
  cv.addEventListener('pointerdown', (e) => { e.preventDefault(); sw = { x: e.clientX, y: e.clientY, t: now() }; });
  cv.addEventListener('pointerup', (e) => {
    if (!sw) return;
    const dx = e.clientX - sw.x, dy = sw.y - e.clientY;
    const len = Math.hypot(dx, dy);
    sw = null;
    if (len < 18) {
      // 톡 치기: 쉬움·보통은 화면을 톡 쳐도 박(아래)으로 인정. 어려움은 방향이 있어야 해서 안 먹음
      if (env.diff() !== 'hard') { trail.push({ t: now(), x: 0, y: -6 }); ictus(now(), 'down', 30); } else { tick.play(76, { vel: 0.55 }); nudge('저어요'); }
      return;
    }
    const d = dirOf([dx, dy]);
    trail.push({ t: now(), x: dx / 6, y: dy / 6 });
    ictus(now(), d, len / 5);
  });
  el.querySelector('#batRecal').addEventListener('click', () => { yaw0 = null; trail.length = 0; });
  function frame(t = now()) {
    const c = env.clock();
    // 곡이 시작될 때마다 기준 방향을 저절로 다시 잡습니다(따로 맞추는 단계 없음)
    if (c.song && !wasSong) { yaw0 = null; trail.length = 0; }
    wasSong = c.song;
    const song = env.song && env.song();
    const pat = c.song && song ? patternOf(song) : PATTERNS['4/4'];
    if (c.song) {
      const barLen = song ? song.barLen : 4;
      const pos = ((c.beat % barLen) + barLen) % barLen;
      let k = 0;
      pat.forEach(([off], i) => { if (pos + 0.5 >= off) k = i; });
      beatInBar = k + 1;
    }
    el.querySelector('#batTempo').textContent = tempoPct == null ? (c.song ? `${Math.round(c.bpm)}` : '–') : `${tempoPct > 0 ? '+' : ''}${tempoPct}%`;
    el.querySelector('#batDyn').textContent = dynWord;
    el.querySelector('#batBeat').textContent = c.song ? `${beatInBar}/${pat.length}` : hits.length ? DIR_ARROW[hits[hits.length - 1].dir] : '–';
    el.querySelector('#batHint').textContent = env.diff() === 'hard' ? '' : T('화면을 톡 쳐도 박이에요');
    drawBaton(cv, g, pat, trail, hits, t, env.color(), c.song ? beatInBar : null);
  }
  return {
    el, kind: 'baton', frame,
    setTempo(pct) { tempoPct = pct; },
    calibrate() { yaw0 = null; trail.length = 0; },
    tutorial() {
      const swipe = (s) => {
        if (!env.noSensor() && !DEBUG) return null;
        const p = div('tut-swipe', '<span>여기를 밀어요</span>');
        s.appendChild(p);
        let st = null;
        p.addEventListener('pointerdown', (e) => { e.preventDefault(); st = { x: e.clientX, y: e.clientY }; });
        p.addEventListener('pointerup', (e) => { if (!st) return; const dx = e.clientX - st.x, dy = st.y - e.clientY; st = null; if (Math.hypot(dx, dy) > 18) ictus(now(), dirOf([dx, dy]), Math.hypot(dx, dy) / 5); });
        return () => p.remove();
      };
      return [
        { title: '위에서 아래로 툭!', svg: 'conduct', waitFor: 'beat', check: (d) => (env.diff() !== 'hard' || d.dir === 'down' ? true : `${DIR_KO[d.dir]} 움직였어요. 아래로 툭!`), render: swipe },
        { title: '아래 · 왼쪽 · 오른쪽 · 위', svg: 'conduct', waitFor: 'bar', okText: '멋진 지휘!', render: swipe },
      ];
    },
    destroy() { offO(); },
    test: { beat: (dir, size = 30) => ictus(now(), dir, size), get trail() { return trail; } },
  };
}
const PAT_POS = {
  4: { down: [0, -0.62], left: [-0.62, -0.25], right: [0.66, -0.28], up: [0.02, 0.62] },
  3: { down: [0, -0.62], right: [0.62, -0.3], up: [0.02, 0.62] },
  2: { down: [0, -0.62], up: [0.02, 0.6] },
};
function drawBaton(cv, g, pat, trail, hits, t, color, beatNow) {
  const r = cv.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
  if (!W || !H) return;
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  g.clearRect(0, 0, W, H);
  const cx = W / 2, cy = H * 0.5, R = Math.min(W, H) * 0.4;
  const P = PAT_POS[pat.length] || PAT_POS[4];
  const pts = pat.map(([, d]) => [cx + P[d][0] * R, cy - P[d][1] * R]);
  // 무늬 길(점선)
  g.setLineDash([4 * dpr, 7 * dpr]);
  g.strokeStyle = 'rgba(255,255,255,.28)';
  g.lineWidth = 2.5 * dpr;
  g.beginPath();
  pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2 - R * 0.28; g.moveTo(p[0], p[1]); g.quadraticCurveTo(mx, my, q[0], q[1]); });
  g.stroke();
  g.setLineDash([]);
  pts.forEach((p, i) => {
    const on = beatNow === i + 1;
    g.fillStyle = on ? color : 'rgba(255,255,255,.12)';
    g.beginPath(); g.arc(p[0], p[1], (on ? 26 : 20) * dpr, 0, Math.PI * 2); g.fill();
    g.fillStyle = on ? '#0b1220' : 'rgba(255,255,255,.75)';
    g.font = `400 ${(on ? 24 : 19) * dpr}px Anton, Impact, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(i + 1), p[0], p[1] + dpr);
  });
  g.textAlign = 'start'; g.textBaseline = 'alphabetic';
  // 지휘봉 자국
  if (trail.length > 1) {
    const last = trail[trail.length - 1];
    const k = R / 45;
    g.lineCap = 'round';
    for (let i = 1; i < trail.length; i++) {
      const a = trail[i - 1], b = trail[i];
      const age = (t - b.t) / 1400;
      g.strokeStyle = color;
      g.globalAlpha = Math.max(0, 1 - age);
      g.lineWidth = (2 + 7 * (1 - age)) * dpr;
      g.beginPath();
      g.moveTo(cx + (a.x - last.x * 0.3) * k, cy - (a.y - last.y * 0.3) * k);
      g.lineTo(cx + (b.x - last.x * 0.3) * k, cy - (b.y - last.y * 0.3) * k);
      g.stroke();
    }
    g.globalAlpha = 1;
  }
  // 최근 박점
  const h = hits[hits.length - 1];
  if (h && t - h.t < 500) {
    const a = 1 - (t - h.t) / 500;
    g.fillStyle = `rgba(255,255,255,${a})`;
    g.font = `800 ${Math.round(44 * dpr)}px Pretendard, system-ui`;
    g.textAlign = 'center';
    g.fillText(DIR_ARROW[h.dir], cx, cy + 14 * dpr);
    g.textAlign = 'start';
  }
}

export function createInstrument(inst, env) {
  switch (INSTRUMENTS[inst] ? INSTRUMENTS[inst].kind : '') {
    case 'strike': return createDrum(env);
    case 'tap': return createCastanets(env);
    case 'keys': return createPiano(env);
    case 'wind': return createWind(env);
    case 'bow': return createBowed(env);
    case 'voice': return createVoice(env);
    case 'baton': return createBaton(env);
    case 'harp': return createHarp(env);
    default: return createCastanets(env);
  }
}
