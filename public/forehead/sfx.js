import { speaker, whenSoundReady } from '/common/sound-output.js';
// 마르코폴로 게임 소리: 전부 합성음(WebAudio). 녹음 파일을 새로 들이지 않습니다.
let actx = null;
let master = null;
const chip = document.getElementById('soundChip');
const dbg = (window.__foreheadSfx = { played: {}, state: () => (actx ? actx.state : 'none') });
function chipUpdate() { if (chip) chip.classList.toggle('hidden', !actx || actx.state === 'running'); }
function initAudio() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC || actx) return;
  try { actx = new AC(); } catch { return; }
  master = actx.createDynamicsCompressor();
  const g = actx.createGain();
  g.gain.value = 0.8;
  master.connect(g); g.connect(speaker(actx));
  actx.addEventListener('statechange', chipUpdate);
  chipUpdate();
}
// 준비 카운트다운 중 Enter는 공통 코드에서 먼저 처리하므로 대기실에서 출력에 연결합니다.
initAudio();
export function audio() {
  initAudio();
  if (actx && actx.state === 'suspended') actx.resume().catch(() => {});
  return actx;
}
for (const ev of ['pointerdown', 'keydown', 'touchstart', 'click']) addEventListener(ev, audio, { passive: true });
const ok = () => actx && actx.state === 'running';
function note(freq, at, dur, { type = 'sine', gain = 0.3, slide = 0 } = {}) {
  if (!ok()) return;
  const t0 = actx.currentTime + at;
  const o = actx.createOscillator();
  const g = actx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(master);
  o.start(t0); o.stop(t0 + dur + 0.03);
}
const mark = (n) => { dbg.played[n] = (dbg.played[n] || 0) + 1; };
export const sfx = {
  pop() { mark('pop'); note(520, 0, 0.09, { type: 'triangle', slide: 1.8 }); },
  join() { mark('join'); note(660, 0, 0.1, { type: 'triangle' }); note(880, 0.09, 0.14, { type: 'triangle' }); },
  turn() {
    mark('turn');
    whenSoundReady(actx, () => {
      note(440, 0, 0.12, { type: 'square', gain: 0.12 });
      note(660, 0.1, 0.18, { type: 'square', gain: 0.12 });
    });
  },
  vote() { mark('vote'); note(760, 0, 0.06, { type: 'sine', gain: 0.18 }); },
  yes() { mark('yes'); note(660, 0, 0.14, { type: 'triangle' }); note(990, 0.12, 0.22, { type: 'triangle' }); },
  no() { mark('no'); note(330, 0, 0.16, { type: 'sawtooth', gain: 0.15, slide: 0.7 }); note(247, 0.14, 0.24, { type: 'sawtooth', gain: 0.15, slide: 0.7 }); },
  maybe() { mark('maybe'); note(500, 0, 0.12, { type: 'triangle' }); note(500, 0.16, 0.12, { type: 'triangle' }); },
  tick() { mark('tick'); note(1200, 0, 0.04, { type: 'square', gain: 0.07 }); },
  correct() { mark('correct'); [523, 659, 784, 1047].forEach((f, i) => note(f, i * 0.09, 0.28, { type: 'triangle', gain: 0.28 })); },
  wrong() { mark('wrong'); note(220, 0, 0.35, { type: 'sawtooth', gain: 0.2, slide: 0.5 }); },
  fanfare() { mark('fanfare'); [523, 523, 659, 784, 659, 784, 1047].forEach((f, i) => note(f, i * 0.13, 0.3, { type: 'triangle', gain: 0.26 })); }
};
