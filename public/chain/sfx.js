// 산 넘어 산 소리. 배경 음악은 공용 악기(/common/music/synth.js)로 한 마디 8박씩 연주하고, 동작을 하는 6박에는 북·박수 녹음으로 쿵 짝을 칩니다.
// 한 박(동작)이 시작될 때 마디를 처음부터 다시 맞추므로 화면·폰의 시간과 어긋나지 않습니다.
import { createSamples } from '/common/samples.js';
import { speaker } from '/common/sound-output.js';
import { createSynth } from '/common/music/synth.js';

let ctx = null, master = null, smp = null, band = null;
const played = [];
export function audio() {
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.7;
      const comp = ctx.createDynamicsCompressor();
      master.connect(comp);
      comp.connect(speaker(ctx));
      smp = createSamples(ctx, master);
      smp.preload(['perc/big-drum', 'perc/clap', 'perc/snare-rim', 'perc/tambourine', 'perc/crash', 'crowd/cheer-small', 'crowd/cheer-big', 'crowd/aww']);
      try {
        const bus = ctx.createGain(); bus.gain.value = 0.95; bus.connect(master);
        const synth = createSynth({ ctx, destination: bus, volume: 0.9, reverb: 0.2 });
        const I = (n, o) => synth.instrument(n, o);
        band = { bus, drums: I('drums', { gain: 0.9 }), bass: I('bass', { gain: 1 }), strings: I('strings', { gain: 0.6 }), piano: I('piano', { gain: 0.65, pan: -0.2 }), flute: I('flute', { gain: 0.8, pan: 0.15 }), horn: I('horn', { gain: 0.55, pan: 0.1 }), glock: I('glock', { gain: 0.5, pan: 0.25 }) };
      } catch (e) { band = null; }
    }
    if (ctx.state === 'suspended') ctx.resume();
  } catch (e) { return null; }
  return ctx;
}
function tone(freq, t, dur, { type = 'sine', gain = 0.2, to = null } = {}) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.03);
}
const rec = (name, opts, fallback) => { if (!smp.play(name, opts)) fallback(ctx.currentTime + (opts.when || 0) + 0.01); };
const kung = (when = 0, gain = 0.9) => rec('perc/big-drum', { when, gain }, (t) => tone(130, t, 0.28, { gain: 0.5 * gain, to: 45 }));
const jjak = (when = 0, gain = 0.8) => rec('perc/clap', { when, gain }, (t) => tone(900, t, 0.07, { type: 'square', gain: 0.16 * gain, to: 300 }));
// 오음계(도 레 미 솔 라)
const SCALE = [261.6, 293.7, 329.6, 392, 440];
const note = (i) => SCALE[((i % 5) + 5) % 5] * Math.pow(2, Math.floor(i / 5));
const run = (name, fn) => (...a) => { played.push(name); if (played.length > 200) played.shift(); if (audio()) fn(...a); };

// ---------- 배경 음악 ----------
// 한 마디 = 8박. 앞 4박과 뒤 4박의 화음(가단조·바장조·다장조·사장조 돌림)
const CHORDS = [[45, 57, 60, 64], [41, 57, 60, 65], [48, 55, 60, 64], [43, 55, 59, 62], [45, 57, 60, 64], [41, 57, 60, 65], [38, 57, 62, 65], [40, 56, 59, 64]];
// 마디마다 8박 가락(미디, 0 은 쉼)
const LEAD = [[76, 0, 74, 72, 69, 0, 72, 74], [79, 0, 76, 74, 71, 0, 74, 76], [81, 0, 79, 76, 77, 76, 74, 72], [74, 0, 77, 81, 80, 0, 76, 0]];
const m = { on: false, q: 0.45, next: 0, i: 0, bar: 0, mode: 'soft', level: 0 };
function pulse(i, t) {
  if (!band) return;
  const q = m.q, full = m.mode === 'beat', c = CHORDS[(m.bar * 2 + (i >= 4 ? 1 : 0)) % 8], hot = m.level;
  const v = (a) => a * (full ? 1 : 0.72);
  if (i % 4 === 0) for (const n of c.slice(1)) band.strings.play(n, { when: t, dur: q * 3.9, vel: v(0.5) });
  band.bass.play(c[0], { when: t, dur: q * 0.85, vel: v(i % 2 ? 0.55 : 0.8) });
  if (full || i % 2 === 0) band.bass.play(c[0] + (i % 2 ? 12 : 0), { when: t + q / 2, dur: q * 0.4, vel: v(0.45) });
  const arp = [c[1], c[2], c[3], c[2]];
  for (let k = 0; k < 2; k++) band.piano.play(arp[(i * 2 + k) % 4] + 12, { when: t + (q * k) / 2, dur: q * 0.5, vel: v(k ? 0.32 : 0.45) });
  if (full) {
    const n = LEAD[m.bar % 4][i];
    if (n) { band.flute.play(n, { when: t, dur: q * 0.95, vel: 0.62 }); if (hot > 3) band.glock.play(n + 12, { when: t, dur: q, vel: 0.35 }); }
    if (hot > 6 && i % 4 === 0) for (const k of [c[1], c[3]]) band.horn.play(k, { when: t, dur: q * 2.6, vel: 0.55 });
    if (i % 2 === 0) band.drums.play(36, { when: t, vel: 0.95 }); else band.drums.play(38, { when: t, vel: 0.6 });
    for (let k = 0; k < (hot > 2 ? 2 : 1); k++) band.drums.play(42, { when: t + q / 2 + (k * q) / 4, vel: k ? 0.25 : 0.42 });
  } else band.drums.play(42, { when: t + q / 2, vel: 0.3 });
}
setInterval(() => {
  if (!m.on || !ctx || ctx.state !== 'running') return;
  const now = ctx.currentTime;
  if (m.next < now - 0.3) m.next = now + 0.03; // 탭이 가려졌다 돌아오면 밀린 것을 몰아 치지 않습니다
  while (m.next < now + 0.16) { pulse(m.i, m.next); m.next += m.q; if (++m.i >= 8) { m.i = 0; m.bar++; m.mode = 'soft'; } }
}, 50);

export const music = {
  // 사이 시간(준비·고르기·미리 보기)의 잔잔한 반주
  soft(q) { if (!audio()) return; if (!m.on) { m.on = true; m.i = 0; m.next = ctx.currentTime + 0.05; } if (q) m.q = q; m.mode = 'soft'; },
  stop() { m.on = false; }
};
export const sfx = {
  // 동작 한 박: q 초 간격으로 쿵 짝 쿵 짝 쿵 짝(6박), 나머지 두 박은 판정
  beat: run('beat', (q, lap = 0) => {
    const t = ctx.currentTime + 0.02;
    if (m.i) m.bar++;
    Object.assign(m, { on: true, q, i: 0, next: t, mode: 'beat', level: lap });
    for (let i = 0; i < 6; i++) (i % 2 ? jjak : kung)(i * q, i === 0 ? 1 : 0.8);
    if (lap >= 3) for (let i = 1; i < 12; i += 2) rec('perc/tambourine', { when: (q * i) / 2, gain: 0.22 }, () => {});
  }),
  count: run('count', (n) => { kung(0, 0.6); tone(note(5 + n), ctx.currentTime + 0.01, 0.18, { type: 'triangle', gain: 0.18 }); }),
  // 성공: 몇 번째 산인지에 따라 한 음씩 올라가는 종
  good: run('good', (n) => {
    if (n % 4 === 3) rec('perc/crash', { gain: 0.4 }, () => {});
    const t = ctx.currentTime + 0.01, k = 5 + Math.min(n, 12);
    jjak(0, 0.7);
    tone(note(k), t, 0.5, { gain: 0.22 }); tone(note(k + 2), t + 0.07, 0.55, { gain: 0.16 }); tone(note(k) * 4, t, 0.25, { gain: 0.04 });
  }),
  bad: run('bad', () => { m.mode = 'soft'; m.bar = 0; const t = ctx.currentTime + 0.01; tone(196, t, 0.45, { type: 'sawtooth', gain: 0.13, to: 80 }); rec('crowd/aww', { gain: 0.7 }, () => {}); }),
  added: run('added', (n) => { const t = ctx.currentTime + 0.01; for (let i = 0; i < 6; i++) tone(note(5 + i + (n % 3)), t + i * 0.055, 0.4, { type: 'triangle', gain: 0.14 }); rec('perc/tambourine', { gain: 0.8 }, () => {}); rec('crowd/cheer-small', { gain: 0.5 }, () => {}); }),
  turn: run('turn', () => { const t = ctx.currentTime + 0.01; tone(note(7), t, 0.16, { type: 'triangle', gain: 0.18 }); tone(note(9), t + 0.11, 0.3, { type: 'triangle', gain: 0.18 }); }),
  join: run('join', () => { const t = ctx.currentTime + 0.01; tone(660, t, 0.12, { gain: 0.12 }); tone(990, t + 0.07, 0.16, { gain: 0.1 }); }),
  fanfare: run('fanfare', () => {
    m.on = false;
    const t = ctx.currentTime + 0.01;
    [0, 2, 3, 5, 3, 5, 7].forEach((n, i) => tone(note(n + 5), t + i * 0.13, 0.4, { type: 'triangle', gain: 0.18 }));
    kung(0, 1); kung(0.39, 1); kung(0.78, 1);
    rec('crowd/cheer-big', { gain: 0.8, when: 0.3 }, () => {});
  })
};
window.__chainSfx = { played, m, band: () => Boolean(band), level: () => { if (!ctx) return 0; const a = ctx.createAnalyser(); band && band.bus.connect(a); return new Promise((r) => setTimeout(() => { const d = new Float32Array(2048); a.getFloatTimeDomainData(d); r(Math.sqrt(d.reduce((x, y) => x + y * y, 0) / 2048)); }, 300)); }, state: () => (ctx ? ctx.state : 'none') };
