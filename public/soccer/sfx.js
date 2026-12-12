import { speaker } from '/common/sound-output.js';
// 동네 축구 소리: 실제 녹음(/common/sfx, createSamples)을 먼저 틀고, 못 받았으면 조용한 합성음으로 대신합니다.
// 호루라기(perc/whistle-*), 킥(soccer/kick), 바운스(ball/tennis-bounce), 관중 함성·탄식(crowd/*)과 경기장 웅성거림 고리(crowd/murmur-loop, 실제 축구장 녹음).
import { createSamples } from '/common/samples.js';

let actx = null, master = null, smp = null, nbuf = null;
let murmur = null;
const PRELOAD = ['soccer/', 'perc/whistle', 'crowd/murmur-loop', 'crowd/cheer-big', 'crowd/ooh', 'crowd/aww', 'ball/tennis-bounce', 'ui/countdown-tick', 'ui/beep'];
const dbg = (window.__soccerSfx = { played: {}, synth: {}, has: (n) => Boolean(smp && smp.has(n)), state: () => (actx ? actx.state : 'none') });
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

function noiseBuf() {
  if (!nbuf) {
    const len = actx.sampleRate * 2;
    nbuf = actx.createBuffer(1, len, actx.sampleRate);
    const d = nbuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }
  return nbuf;
}
function noise(sec, { freq = 2000, q = 0.8, gain = 0.2, type = 'bandpass', delay = 0, attack = 0.003 } = {}) {
  if (!ready()) return;
  const t = actx.currentTime + delay;
  const s = actx.createBufferSource();
  s.buffer = noiseBuf(); s.loop = true;
  const f = actx.createBiquadFilter();
  f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = actx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + sec);
  s.connect(f); f.connect(g); g.connect(master);
  s.start(t); s.stop(t + sec + 0.05);
}
function tone(freq, sec, { gain = 0.15, type = 'sine', delay = 0, to = 0 } = {}) {
  if (!ready()) return;
  const t = actx.currentTime + delay;
  const o = actx.createOscillator();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + sec);
  const g = actx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + sec);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + sec + 0.05);
}
let lastKick = 0, lastBounce = 0, lastTackle = 0;
export const sfx = {
  audio,
  /** 경기장 웅성거림(실제 축구장 녹음 고리). 켜고 끄기 */
  crowd(on, gain = 0.5) {
    if (!ready() || !smp) return;
    if (on) {
      if (!murmur) murmur = smp.loop('crowd/murmur-loop', { gain });
      if (murmur) murmur.set({ gain });
    } else if (murmur) { murmur.stop(0.4); murmur = null; }
  },
  crowdLevel(g) { if (murmur) murmur.set({ gain: g }); },
  /** 고리가 아직 안 켜졌으면(소리 잠금·녹음 로딩 중) 다시 시도, 켜져 있으면 세기만 맞춤 */
  crowdEnsure(g) { if (!ready() || !smp) return; if (murmur) murmur.set({ gain: g }); else this.crowd(true, g); },
  whistle(kind = 'short') {
    const name = kind === 'long' ? 'perc/whistle-long' : 'perc/whistle-short';
    if (!S(name, { gain: kind === 'long' ? 0.8 : 0.9 })) { mark('whistle'); tone(2900, kind === 'long' ? 0.9 : 0.35, { gain: 0.1, type: 'triangle', to: 3100 }); }
  },
  kick(power = 0.5) {
    const now = performance.now();
    if (now - lastKick < 70) return;
    lastKick = now;
    if (!S('soccer/kick', { gain: 0.45 + power * 0.55, jitter: 0.08, rate: 0.9 + power * 0.2 })) { mark('kick'); noise(0.1, { freq: 220, q: 0.7, gain: 0.3 + power * 0.3, type: 'lowpass' }); tone(120, 0.1, { gain: 0.25, to: 60 }); }
  },
  bounce(v = 0.5) {
    const now = performance.now();
    if (now - lastBounce < 120 || v < 0.12) return;
    lastBounce = now;
    if (!S('ball/tennis-bounce', { gain: 0.25 + v * 0.5, jitter: 0.1, rate: 0.85 })) { mark('bounce'); tone(160, 0.08, { gain: 0.15 * v, to: 90 }); }
  },
  post() {
    if (!S('ball/golf-iron', { gain: 0.5, rate: 0.8 })) { mark('post'); tone(900, 0.4, { gain: 0.12, type: 'triangle' }); }
  },
  tackle() {
    const now = performance.now();
    if (now - lastTackle < 200) return;
    lastTackle = now;
    if (!S('perc/clap', { gain: 0.35, rate: 0.7 })) { mark('tackle'); noise(0.12, { freq: 500, gain: 0.2 }); }
  },
  save() { if (!S('ball/mitt-pop', { gain: 0.8 })) { mark('save'); noise(0.1, { freq: 900, gain: 0.25 }); } },
  goal() {
    if (!S('crowd/cheer-big', { gain: 1 })) { mark('goal'); noise(2, { freq: 1500, q: 0.4, gain: 0.3, attack: 0.5 }); }
    S('ui/party-horn', { gain: 0.35 });
  },
  ooh() { if (!S('crowd/ooh', { gain: 0.8 })) mark('ooh'); },
  aww() { if (!S('crowd/aww', { gain: 0.7 })) mark('aww'); },
  count(n) {
    if (!S(n > 0 ? 'ui/countdown-tick' : 'ui/beep-high', { gain: 0.7 })) { mark('count'); tone(n > 0 ? 660 : 990, 0.18, { gain: 0.14 }); }
  },
  join() { if (!S('ui/pop', { gain: 0.7 })) { mark('join'); tone(720, 0.12, { gain: 0.12 }); } },
  fanfare() { if (!S('ui/fanfare-win', { gain: 0.8 })) { mark('fanfare'); tone(523, 0.3, { gain: 0.12 }); tone(784, 0.5, { gain: 0.12, delay: 0.25 }); } }
};
addEventListener('pagehide', () => sfx.crowd(false));
document.addEventListener('visibilitychange', () => { if (document.hidden) sfx.crowd(false); });
