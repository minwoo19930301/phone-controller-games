import { speaker } from '/common/sound-output.js';
// 버거 크루 소리: 실제 녹음(/common/sfx, createSamples)을 먼저 틀고, 아직 없거나 못 받은 소리만 조용한 합성음을 냅니다.
// 이름은 명세 11장 소리 표 그대로입니다(burger/... 는 녹음이 도착하면 manifest 에 들어오고, 그때부터 저절로 녹음이 납니다).
// 이어지는 소리: 그릴 지글(열린 그릴 수), 손님 웅성(손님 수), 마지막 30초 시계. 쪽이 가려지면 멈춥니다.
// 영업 중에만 제 세기로 돌고, 대기실에서는 아주 작은 지글·웅성(그림 속 그릴과 카페 손님)만, 결과 화면에서는 아무 고리도 돌지 않습니다.
// 자주 나는 사건(굽기·뒤집기·조립·손님 들어옴·결제)은 최소 간격을 둬서 8명 가게에서도 소리가 뭉개지지 않게 합니다.
import { createSamples } from '/common/samples.js';

let actx = null, master = null, smp = null, nbuf = null;
const PRELOAD = ['burger/', 'ui/pop', 'ui/coin', 'ui/ding', 'ui/success', 'ui/fanfare-win', 'ui/sting-lose', 'crowd/murmur-loop', 'crowd/cheer-small', 'crowd/aww'];
const dbg = (window.__burgerSfx = {
  played: {}, synth: {}, has: (n) => Boolean(smp && smp.has(n)), state: () => (actx ? actx.state : 'none'),
  loops: () => ({ grill: Boolean(grillLoop || synthGrill), murmur: Boolean(murmur), clock: Boolean(clockLoop) || clockSynth, mode: loopMode })
});
function chipUpdate() {
  const chip = document.getElementById('soundChip');
  if (chip) chip.classList.toggle('hidden', !actx || actx.state === 'running');
}
export function audio() {
  if (!actx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) {
      actx = new AC();
      master = actx.createDynamicsCompressor();
      master.threshold.value = -14; master.ratio.value = 5;
      const g = actx.createGain(); g.gain.value = 0.9;
      master.connect(g); g.connect(speaker(actx));
      smp = createSamples(actx, master);
      actx.addEventListener('statechange', chipUpdate);
      smp.preload(PRELOAD);
    }
  }
  if (actx && actx.state === 'suspended') actx.resume().then(chipUpdate, () => {});
  chipUpdate();
  return actx;
}
for (const ev of ['pointerdown', 'pointerup', 'keydown', 'touchstart', 'click', 'wheel']) addEventListener(ev, audio, { passive: true });
addEventListener('DOMContentLoaded', () => { audio(); const chip = document.getElementById('soundChip'); if (chip) chip.addEventListener('click', audio); });
if (document.readyState !== 'loading') audio();
const ready = () => actx && actx.state === 'running';

function S(name, opts) {
  if (!ready() || !smp) return false;
  const ok = smp.play(name, opts);
  if (ok) dbg.played[name] = (dbg.played[name] || 0) + 1;
  return ok;
}
const mark = (n) => { dbg.synth[n] = (dbg.synth[n] || 0) + 1; };

// ---------- 합성 도구 ----------
function noiseBuf() {
  if (!nbuf) {
    const len = actx.sampleRate * 2;
    nbuf = actx.createBuffer(1, len, actx.sampleRate);
    const d = nbuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }
  return nbuf;
}
function noise(sec, { freq = 2000, q = 0.8, gain = 0.2, type = 'bandpass', delay = 0, attack = 0.003, sweepTo = 0 } = {}) {
  if (!ready()) return;
  const t = actx.currentTime + delay;
  const s = actx.createBufferSource();
  s.buffer = noiseBuf(); s.loop = true;
  const f = actx.createBiquadFilter();
  f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(Math.max(40, sweepTo), t + sec);
  const g = actx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + sec);
  s.connect(f); f.connect(g); g.connect(master);
  s.start(t, Math.random()); s.stop(t + sec + 0.05);
}
function tone(freq, sec, { type = 'sine', gain = 0.12, delay = 0, to = 0, attack = 0.004 } = {}) {
  if (!ready()) return;
  const t = actx.currentTime + delay;
  const o = actx.createOscillator();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + sec);
  const g = actx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + sec);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + sec + 0.05);
}
const bell = (f, d = 0, g = 0.08) => { tone(f, 0.9, { gain: g, delay: d }); tone(f * 2.76, 0.5, { gain: g * 0.35, delay: d }); };

// ---------- 이어지는 소리 ----------
let grillLoop = null, murmur = null, clockLoop = null, synthGrill = null, clockTimer = 0, clockSynth = false, loopMode = 'lobby';
function loopOf(name, cur, gain) {
  if (cur) return cur;
  if (!ready() || !smp) return null;
  const h = smp.loop(name, { gain });
  if (h) dbg.played[name] = (dbg.played[name] || 0) + 1;
  return h;
}
function synthGrillSet(level) {
  if (!ready()) return;
  if (!synthGrill && level > 0) {
    const s = actx.createBufferSource(); s.buffer = noiseBuf(); s.loop = true;
    const f = actx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 4800; f.Q.value = 0.7;
    const g = actx.createGain(); g.gain.value = 0;
    s.connect(f); f.connect(g); g.connect(master); s.start();
    synthGrill = { s, g };
    mark('grill-loop');
  }
  if (synthGrill) synthGrill.g.gain.setTargetAtTime(level * 0.018, actx.currentTime, 0.3);
}
function stopLoops() {
  if (grillLoop) { grillLoop.stop(0.3); grillLoop = null; }
  if (murmur) { murmur.stop(0.5); murmur = null; }
  if (clockLoop) { clockLoop.stop(0.2); clockLoop = null; }
  if (synthGrill) { try { synthGrill.s.stop(); } catch (e) { /* 이미 멈춤 */ } synthGrill = null; }
  clockSynth = false;
}
let swellUntil = 0;
addEventListener('pagehide', stopLoops);
document.addEventListener('visibilitychange', () => { if (document.hidden) stopLoops(); });

// ---------- 한 번 소리 ----------
let coinN = 0, coinWin = 0, lastCoinAt = 0, popN = 0, popWin = 0, lastBills = 0, lastPad = 0;
const nowS = () => (actx ? actx.currentTime : 0);
// 같은 이름 소리의 최소 간격(초). 사건이 이보다 잦으면 그 사이 것은 건너뜁니다(8명 가게: 굽기·뒤집기 초당 4~6번, 조립 4번, 결제 3번).
const GAP = { cook: 0.32, flip: 0.28, assemble: 0.22, cust_in: 0.6, pay: 0.3, pop: 0.045, car: 0.8 };
const lastAt = {};
function gap(k) { const t = nowS(); if (t - (lastAt[k] || -9) < GAP[k]) return false; lastAt[k] = t; return true; }
function pop(index) {
  const t = nowS();
  if (t - popWin > 0.1) { popWin = t; popN = 0; }
  if (++popN > 4 || !gap('pop')) return; // 같은 순간 겹침 제한(초당 약 22번까지)
  const rate = Math.min(1.6, 1 + 0.035 * index);
  // 명세는 0.5 지만 집기·내리기가 8명 가게에서 초당 20번까지 나서 가장 큰 자주 나는 소리가 됨 → 0.4(세기 표: .work/r6/burger/levels.mjs)
  if (!S('ui/pop', { gain: 0.4, rate, jitter: 0.06 })) { mark('pop'); tone(600 * rate, 0.07, { gain: 0.05, to: 900 * rate }); }
}
function coin(burst) {
  const t = nowS();
  if (t - coinWin > 1) { coinWin = t; coinN = 0; }
  if (coinN >= 12 || t - lastCoinAt < 0.06) return; // 초당 12번까지
  coinN++; lastCoinAt = t;
  const rate = 1 + Math.min(0.5, burst * 0.04);
  if (!S('ui/coin', { gain: 0.55, rate, jitter: 0.04 })) { mark('coin'); tone(1320 * rate, 0.12, { gain: 0.04 }); tone(1760 * rate, 0.16, { gain: 0.03, delay: 0.04 }); }
}

export const sfx = {
  join() { if (!S('ui/ding', { gain: 0.5 })) { mark('ding'); bell(880, 0, 0.05); } },
  dayStart() { if (!S('burger/door-bell', { gain: 0.6 })) { mark('door-bell'); bell(1320, 0, 0.05); bell(1760, 0.12, 0.04); } },
  ding(i = 0) { if (!S('ui/ding', { gain: 0.7, rate: 1 + i * 0.12 })) { mark('ding'); bell(880 * (1 + i * 0.12)); } },
  fanfare() { if (!S('ui/fanfare-win', { gain: 0.7 })) { mark('fanfare'); [523, 659, 784, 1047].forEach((f, k) => tone(f, 0.3, { type: 'triangle', gain: 0.07, delay: k * 0.11 })); } },
  sting() { if (!S('ui/sting-lose', { gain: 0.35 })) { mark('sting'); tone(392, 0.4, { type: 'triangle', gain: 0.05, to: 330 }); } },
  stopLoops,
  // 사건 한 묶음(걸음 하나)의 소리
  events(evts, St) {
    if (!ready()) return;
    let collects = 0;
    for (const e of evts) {
      switch (e.type) {
        case 'cook': if (!gap('cook')) break; if (!S('burger/sizzle-burst', { gain: 0.35, jitter: 0.08 })) { mark('sizzle-burst'); noise(0.9, { freq: 5200, type: 'highpass', gain: 0.025, attack: 0.002 }); } break;
        case 'flip': if (!gap('flip')) break; if (!S('burger/spatula', { gain: 0.4, jitter: 0.06 })) { mark('spatula'); noise(0.12, { freq: 3000, gain: 0.03 }); tone(140, 0.08, { gain: 0.05 }); } break;
        case 'pick': case 'drop': pop(e.n || 0); break;
        case 'assemble': if (!gap('assemble')) break; if (!S('burger/paper', { gain: 0.3, jitter: 0.08 })) { mark('paper'); noise(0.3, { freq: 2600, q: 0.6, gain: 0.02 }); } break;
        case 'pay':
          if (!gap('pay')) break;
          if (!S('burger/register', { gain: 0.55 })) { if (!S('ui/ding', { gain: 0.5, rate: 1.2 })) { mark('register'); bell(1568, 0, 0.05); } }
          if (nowS() - lastBills > 0.25) { lastBills = nowS(); if (!S('burger/bills', { gain: 0.4, when: 0.28 })) { mark('bills'); noise(0.25, { freq: 1800, gain: 0.03, delay: 0.3 }); } }
          break;
        case 'collect': collects++; coin(collects); break;
        case 'pad_drain':
          if (nowS() - lastPad > 0.18) { lastPad = nowS(); if (!S('burger/coins', { gain: 0.35, jitter: 0.08 })) { if (!S('ui/coin', { gain: 0.22, rate: 0.9 })) { mark('coins'); tone(1500, 0.08, { gain: 0.02 }); } } }
          break;
        case 'buy':
          if (!S('ui/success', { gain: 0.7 })) { mark('success'); [659, 784, 988, 1319].forEach((f, k) => tone(f, 0.22, { type: 'triangle', gain: 0.06, delay: k * 0.07 })); }
          S('crowd/cheer-small', { gain: 0.25 });
          S('burger/upgrade-chime', { gain: 0.35, when: 0.12 });
          break;
        case 'cust_in': if (!gap('cust_in')) break; if (!S('burger/door-bell', { gain: 0.35, jitter: 0.05 })) { mark('door-bell'); bell(1320, 0, 0.025); } break;
        case 'cust_angry': if (!S('crowd/aww', { gain: 0.22 })) { mark('aww'); tone(420, 0.5, { type: 'triangle', gain: 0.04, to: 260 }); } break;
        case 'car_in': case 'car_leave': if (!gap('car')) break; if (!S('burger/car-roll', { gain: 0.4 })) { mark('car-roll'); noise(1.6, { freq: 220, type: 'lowpass', gain: 0.05, attack: 0.5 }); } break;
        case 'car_angry': if (!S('burger/horn', { gain: 0.45 })) { mark('horn'); tone(420, 0.25, { type: 'square', gain: 0.03 }); } break;
        case 'rush': swellUntil = nowS() + 4; if (!S('burger/door-bell', { gain: 0.5 })) { mark('door-bell'); bell(1320, 0, 0.05); } S('burger/door-bell', { gain: 0.4, when: 0.35 }); break;
        case 'closing':
          if (clockLoop) { clockLoop.stop(0.2); clockLoop = null; }
          if (!S('burger/closing-bell', { gain: 0.7 })) { if (!S('ui/ding', { gain: 0.6 })) mark('closing-bell'); bell(1046, 0.25, 0.06); bell(1046, 0.5, 0.05); }
          break;
        default: break;
      }
    }
  },
  // 매 화면: 이어지는 소리 세기. mode 'play'(St 있음) | 'lobby' | 'over'
  frame(St, dt, mode = St ? 'play' : 'lobby') {
    if (mode !== loopMode) { if (mode === 'over' || loopMode === 'over' || mode === 'play') stopLoops(); loopMode = mode; }
    if (!ready() || document.hidden || mode === 'over') return;
    const grills = St ? St.grills.filter((g) => g.open).length : 1;
    const lobby = mode !== 'play';
    grillLoop = loopOf('burger/grill-loop', grillLoop, 0);
    const gl = lobby ? 0.05 : 0.12 * Math.sqrt(grills);
    if (grillLoop) {
      grillLoop.set({ gain: gl });
      // 녹음이 늦게 도착하면 그동안 돌던 합성 지글은 끕니다(둘이 겹치지 않게)
      if (synthGrill) { synthGrill.g.gain.setTargetAtTime(0, actx.currentTime, 0.2); const old = synthGrill; synthGrill = null; setTimeout(() => { try { old.s.stop(); } catch (e) { /* 이미 멈춤 */ } }, 1200); }
    } else synthGrillSet(lobby ? 0.4 : grills);
    const crowd = St ? St.customers.length : 3;
    murmur = loopOf('crowd/murmur-loop', murmur, 0);
    const swell = !lobby && nowS() < swellUntil ? 0.15 : 0;
    if (murmur) murmur.set({ gain: lobby ? 0.04 : Math.min(0.35, crowd * 0.02) + swell });
    // 마지막 30초 시계: 사건이 아니라 상태로 정함(쪽이 가려졌다 돌아와도 다시 돎). 마감이 되면 멈춤.
    const wantClock = !lobby && St.phase === 'open' && St.dayLength - St.t <= 30;
    if (wantClock) {
      clockLoop = loopOf('burger/clock-tick', clockLoop, 0.5);
      if (!clockLoop) {
        clockSynth = true;
        clockTimer -= dt;
        if (clockTimer <= 0) { clockTimer = 1; mark('clock-tick'); noise(0.02, { freq: 3500, gain: 0.04, attack: 0.001 }); }
      }
    } else if (clockLoop || clockSynth) { if (clockLoop) clockLoop.stop(0.2); clockLoop = null; clockSynth = false; }
  }
};
