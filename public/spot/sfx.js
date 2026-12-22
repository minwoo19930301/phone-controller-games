// 틀린 그림 찾기 소리: 전부 WebAudio 합성입니다(녹음 파일 없음). 50명이 한꺼번에 눌러도 귀가 아프지 않게 종류마다 최소 간격을 둡니다.
let ctx = null;
let master = null;
const played = [];
const lastAt = {};
export function audio() {
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.5;
      const comp = ctx.createDynamicsCompressor();
      master.connect(comp);
      comp.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
  } catch (e) { return null; }
  return ctx;
}
function gate(name, gapMs) {
  const now = performance.now();
  if (now - (lastAt[name] || -1e9) < gapMs) return false;
  lastAt[name] = now;
  played.push(name);
  if (played.length > 200) played.shift();
  return true;
}
function tone(freq, t0, dur, { type = 'sine', gain = 0.2, slideTo = null, attack = 0.005 } = {}) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g);
  g.connect(master);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}
function noise(t0, dur, { gain = 0.2, hp = 1200 } = {}) {
  const n = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const s = ctx.createBufferSource();
  s.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = 'highpass';
  f.frequency.value = hp;
  const g = ctx.createGain();
  g.gain.value = gain;
  s.connect(f);
  f.connect(g);
  g.connect(master);
  s.start(t0);
}
const run = (name, gap, fn) => () => { if (!audio() || !gate(name, gap)) return; fn(ctx.currentTime + 0.01); };
export const sfx = {
  join: run('join', 120, (t) => { tone(660, t, 0.12, { gain: 0.12 }); tone(990, t + 0.07, 0.16, { gain: 0.1 }); }),
  // 맞힘: 밝은 두 음이 올라갑니다
  hit: run('hit', 70, (t) => { tone(784, t, 0.14, { type: 'triangle', gain: 0.22 }); tone(1175, t + 0.08, 0.28, { type: 'triangle', gain: 0.2 }); tone(2350, t + 0.08, 0.2, { gain: 0.05 }); }),
  // 틀림: 낮은 버저 + 하트가 깨지는 짧은 파열음
  miss: run('miss', 90, (t) => { tone(190, t, 0.22, { type: 'sawtooth', gain: 0.12, slideTo: 90 }); noise(t + 0.02, 0.09, { gain: 0.16, hp: 2500 }); }),
  dup: run('dup', 120, (t) => { tone(520, t, 0.08, { gain: 0.08 }); }),
  dead: run('dead', 200, (t) => { tone(300, t, 0.5, { type: 'triangle', gain: 0.14, slideTo: 70 }); }),
  tick: run('tick', 400, (t) => { tone(1400, t, 0.05, { gain: 0.1 }); }),
  start: run('start', 300, (t) => { [523, 659, 784].forEach((f, i) => tone(f, t + i * 0.09, 0.2, { type: 'triangle', gain: 0.16 })); }),
  count: run('count', 300, (t) => { tone(880, t, 0.12, { gain: 0.14 }); }),
  end: run('end', 400, (t) => { tone(392, t, 0.25, { type: 'triangle', gain: 0.15 }); tone(294, t + 0.15, 0.4, { type: 'triangle', gain: 0.15 }); }),
  allFound: run('all', 400, (t) => { [523, 659, 784, 1047].forEach((f, i) => tone(f, t + i * 0.08, 0.3, { type: 'triangle', gain: 0.17 })); }),
  fanfare: run('fan', 800, (t) => { [523, 659, 784, 659, 784, 1047].forEach((f, i) => tone(f, t + i * 0.13, 0.32, { type: 'triangle', gain: 0.17 })); })
};
window.__spotSfx = { played, has: () => Boolean(ctx), state: () => (ctx ? ctx.state : 'none') };
