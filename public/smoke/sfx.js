// 라운지 소리: 도시 웅웅거림, 환풍기, 느린 재즈풍 패드. 전부 WebAudio 로 만듭니다(녹음 파일 없음).
let ctx = null, master = null, vol = 0.6;
try { const v = parseFloat(localStorage.getItem('pcg-smoke-vol')); if (Number.isFinite(v)) vol = Math.min(1, Math.max(0, v)); } catch (e) {}

function noiseBuf(brown) {
  const b = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate), d = b.getChannelData(0);
  let y = 0;
  for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; if (brown) { y = (y + 0.02 * w) / 1.02; d[i] = y * 3.2; } else d[i] = w; }
  const f = 2000; for (let i = 0; i < f; i++) { const k = i / f; d[i] = d[i] * k + d[d.length - f + i] * (1 - k); }
  return b;
}
function bed(buf, type, freq, q, gain) {
  const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.loopEnd = buf.duration - 2000 / ctx.sampleRate;
  const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = freq; fl.Q.value = q;
  const g = ctx.createGain(); g.gain.value = gain;
  s.connect(fl).connect(g).connect(master); s.start();
  return { fl, g };
}
const hz = (m) => 440 * 2 ** ((m - 69) / 12);
// ii9 · V13 · Imaj9 · vi9
const CHORDS = [[50, 60, 64, 65, 69], [43, 59, 64, 65, 69], [48, 59, 62, 64, 67], [45, 60, 64, 67, 71]];
function note(m, t, dur, gain, type, out) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.value = hz(m); o.detune.value = (Math.random() - 0.5) * 9;
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + Math.min(1.8, dur * 0.4));
  g.gain.setValueAtTime(gain, t + dur * 0.6); g.gain.linearRampToValueAtTime(0.0001, t + dur + 1.2);
  o.connect(g).connect(out); o.start(t); o.stop(t + dur + 1.3);
}
function startPad() {
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
  const g = ctx.createGain(); g.gain.value = 0.8; lp.connect(g).connect(master);
  let next = ctx.currentTime + 0.2, i = 0;
  const step = () => {
    while (next < ctx.currentTime + 2) {
      const c = CHORDS[i % 4];
      note(c[0] - 12, next, 7, 0.05, 'sine', lp);
      for (const m of c.slice(1)) { note(m, next + Math.random() * 0.25, 7, 0.016, 'triangle', lp); note(m, next, 7, 0.01, 'sine', lp); }
      // 가끔 낮게 울리는 건반 한두 음
      if (Math.random() < 0.7) note(c[1 + (Math.random() * 4 | 0)] + 12, next + 2 + Math.random() * 3, 1.6, 0.014, 'sine', lp);
      next += 7.4; i++;
    }
  };
  step(); setInterval(step, 800);
}
export function audio() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!ctx && AC) {
    ctx = new AC(); master = ctx.createGain(); master.gain.value = vol; master.connect(ctx.destination);
    const brown = noiseBuf(true), white = noiseBuf(false);
    bed(brown, 'lowpass', 220, 0.3, 0.16);                  // 도시
    bed(white, 'bandpass', 520, 0.5, 0.012);                // 환풍기 바람
    bed(brown, 'bandpass', 110, 6, 0.12);                   // 환풍기 모터
    startPad();
    ctx.onstatechange = () => api.onState(ctx.state);
  }
  if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
  if (ctx) api.onState(ctx.state);
  return ctx;
}
function burst(dur, freq, q, gain, sweep) {
  if (!ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime, s = ctx.createBufferSource(); s.buffer = noiseBuf.cache || (noiseBuf.cache = noiseBuf(false));
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.setValueAtTime(freq, t); if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, t + dur); f.Q.value = q;
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + Math.min(0.08, dur * 0.3)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(master); s.start(t, Math.random()); s.stop(t + dur + 0.05);
}
export const api = {
  onState: () => {},
  breathe(level) { burst(0.5 + level, 700 + level * 500, 0.7, 0.04 + level * 0.07, 350); },
  flick() { burst(0.04, 4200, 2, 0.12); burst(0.35, 1800, 1.2, 0.05, 700); },
  join() { if (!ctx || ctx.state !== 'running') return; note(76, ctx.currentTime, 0.5, 0.05, 'sine', master); note(83, ctx.currentTime + 0.12, 0.6, 0.04, 'sine', master); },
  clink() { if (!ctx || ctx.state !== 'running') return; const t = ctx.currentTime; for (const [m, d] of [[91, 0], [98, 0.01], [103, 0.1]]) note(m, t + d, 0.25, 0.035, 'sine', master); },
  get volume() { return vol; },
  setVolume(v) { vol = Math.min(1, Math.max(0, v)); if (master) master.gain.setTargetAtTime(vol, ctx.currentTime, 0.05); try { localStorage.setItem('pcg-smoke-vol', vol); } catch (e) {} }
};
