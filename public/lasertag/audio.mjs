import { speaker } from '/common/sound-output.js';
import { createSamples } from '/common/samples.js';

// The host and each phone own one context. A paused tab must not queue
// incoming hits for playback when the screen is unlocked.
export function createEffects(assets) {
  let ctx, master, samples, closed = false, paused = false;
  const ready = () => !closed && !paused && !document.hidden && ctx?.state === 'running';
  function audio() {
    if (closed || paused || document.hidden) return;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try { ctx = new AC(); } catch { return; }
      master = ctx.createDynamicsCompressor();
      master.connect(speaker(ctx));
      samples = createSamples(ctx, master);
      samples.preload(assets);
    }
    if (ctx.state === 'suspended' || ctx.state === 'interrupted') ctx.resume().catch(() => {});
  }
  function pause(next) {
    if (closed || next === paused) return;
    paused = next;
    if (!ctx || ctx.state === 'closed') return;
    (paused ? ctx.suspend() : ctx.resume()).catch(() => {});
  }
  function close() {
    if (closed) return;
    closed = true;
    if (ctx && ctx.state !== 'closed') ctx.close().catch(() => {});
    ctx = master = samples = null;
  }
  function beep(f0, f1, dur, type = 'sawtooth', gain = 0.16) {
    if (!ready()) return;
    const o = ctx.createOscillator(), g = ctx.createGain(), at = ctx.currentTime;
    o.type = type; o.frequency.setValueAtTime(f0, at); o.frequency.exponentialRampToValueAtTime(f1, at + dur);
    g.gain.setValueAtTime(gain, at); g.gain.exponentialRampToValueAtTime(0.001, at + dur);
    o.connect(g); g.connect(master); o.start(at); o.stop(at + dur);
  }
  const play = (name, opts) => ready() && samples.play(name, opts);
  return { audio, play, beep, pause, close };
}
