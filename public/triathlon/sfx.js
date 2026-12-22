// 큰 화면 소리: 물보라·환호는 공통 녹음, 말발굽·숨소리는 합성.
import { createSamples } from '/common/samples.js';
import { speaker } from '/common/sound-output.js';

let ctx = null, out = null, rec = null, noiseBuf = null, lake = null;
export function audio() {
  if (!ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ctx = new C();
    out = ctx.createGain();
    out.gain.value = 0.9;
    out.connect(speaker(ctx));
    rec = createSamples(ctx, out);
    rec.preload(['water/', 'crowd/', 'ui/']);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}
function noise(freq, q, gain, dur, when = 0, type = 'bandpass') {
  if (!ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime + when;
  const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f); f.connect(g); g.connect(out);
  s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
}
function thud(freq, gain, dur, when = 0) {
  if (!ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime + when;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(freq * 0.45, t + dur);
  g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.02);
}
const play = (name, o) => Boolean(rec && rec.play(name, o));
let hoofAt = 0;
export const sfx = {
  hoof(speed) {
    if (!ctx || ctx.currentTime - hoofAt < 0.07) return; // 여러 마리가 겹쳐도 적당히
    hoofAt = ctx.currentTime;
    const g = 0.16 + Math.min(0.2, speed * 0.02);
    thud(120 + Math.random() * 30, g, 0.09); noise(900, 1.2, g * 0.5, 0.05);
  },
  splash(big) { play(big ? 'water/splash-big' : 'water/splash-small', { gain: big ? 0.8 : 0.25 }); },
  snort() { noise(520, 0.8, 0.22, 0.35, 0, 'lowpass'); noise(380, 0.8, 0.16, 0.3, 0.18, 'lowpass'); },
  jump() { if (!play('ui/whoosh-ui', { gain: 0.7 })) noise(700, 0.6, 0.2, 0.3); },
  land() { thud(90, 0.4, 0.2); },
  trip() { thud(70, 0.5, 0.3); noise(300, 0.7, 0.3, 0.35); play('crowd/aww', { gain: 0.5 }); },
  breath(g = 0.12) { noise(1400, 0.6, g, 0.3); },
  join() { play('ui/pop', { gain: 0.6 }); },
  tick() { if (!play('ui/countdown-tick', { gain: 0.8 })) thud(600, 0.2, 0.1); },
  go() { if (!play('ui/beep-high', { gain: 0.9 })) thud(900, 0.3, 0.3); },
  stage() { play('ui/ding', { gain: 0.5 }); },
  finish(first) { play(first ? 'crowd/cheer-big' : 'crowd/cheer-small', { gain: first ? 0.9 : 0.5 }); if (first) play('ui/fanfare-win', { gain: 0.6 }); },
  result() { play('crowd/applause-long', { gain: 0.7 }); },
  ambience(on) {
    if (!rec) return;
    if (on && !lake) lake = rec.loop('water/lake-loop', { gain: 0.25 });
    if (!on && lake) { lake.stop(0.6); lake = null; }
  }
};
