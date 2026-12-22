// 보물찾기 소리: 전부 WebAudio 합성(녹음 파일 없음).
let ctx = null;
export function audio() {
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
  } catch (e) { return null; }
  return ctx;
}
function note(f, at, dur, gain = 0.12, type = 'sine') {
  if (!ctx) return;
  const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.value = f;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(ctx.destination);
  o.start(t); o.stop(t + dur + 0.05);
}
const seq = (list, step, dur, gain, type) => { if (audio()) list.forEach((f, i) => note(f, i * step, dur, gain, type)); };
export const sfx = {
  join: () => seq([660, 990], 0.08, 0.25, 0.08),
  hide: () => seq([523, 659, 784], 0.1, 0.5, 0.09, 'triangle'),
  start: () => seq([392, 523, 784], 0.12, 0.6, 0.12, 'triangle'),
  found: () => seq([784, 1047, 1319, 1568], 0.07, 0.6, 0.11),
  tick: () => seq([880], 0, 0.09, 0.05, 'square'),
  end: () => seq([523, 659, 784, 1047], 0.15, 0.9, 0.12, 'triangle')
};
