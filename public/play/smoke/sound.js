// 폰 소리(전부 합성): 라이터 '팅—', 톱니 긁기, 불꽃, 딸깍, 종이 스치기, 타는 소리, 재.
import { modal, grit } from '/common/voice.js';
let ctx = null, out = null;
export let quietUntil = 0; // 내 효과음이 마이크에 들어가 '후'로 잡히지 않게 잠깐 무시
export function unlock() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!ctx && AC) { ctx = new AC(); out = ctx.createDynamicsCompressor(); out.threshold.value = -8; out.connect(ctx.destination); }
  if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {});
  return ctx;
}
const ok = (ms = 0) => { if (!ctx || ctx.state !== 'running') return false; if (ms) quietUntil = Math.max(quietUntil, performance.now() + ms); return true; };
export const snd = {
  // 뚜껑 열기: 가장 중요한 소리. 맑은 금속 울림이 길게 남습니다(살짝 어긋난 두 음이 맥놀이를 만듭니다).
  open() {
    if (!ok(900)) return;
    grit(ctx, out, { sec: 0.02, freq: 5200, q: 1.2, gain: 0.5 });
    modal(ctx, out, [[2489, 0.55, 2.9], [2496, 0.45, 2.7], [3951, 0.22, 2.0], [5589, 0.2, 1.4], [6645, 0.14, 1.1], [8870, 0.1, 0.7], [1244, 0.12, 0.5]], { gain: 0.55, when: 0.012 });
    modal(ctx, out, [[610, 0.5, 0.07], [1830, 0.3, 0.05]], { gain: 0.4 });
  },
  close() {
    if (!ok(500)) return;
    grit(ctx, out, { sec: 0.025, freq: 2600, q: 0.9, gain: 0.8 });
    modal(ctx, out, [[420, 0.8, 0.09], [1180, 0.5, 0.07], [2489, 0.2, 0.35], [3951, 0.08, 0.2]], { gain: 0.6, when: 0.004 });
  },
  spark() {
    if (!ok(600)) return;
    for (let i = 0; i < 9; i++) grit(ctx, out, { sec: 0.012, freq: 3000 + Math.random() * 3500, q: 2, gain: 0.35, when: i * 0.017 + Math.random() * 0.006 });
    grit(ctx, out, { sec: 0.5, freq: 500, q: 0.6, gain: 0.25, when: 0.13, attack: 0.06, sweep: 1100 });
  },
  slide() { if (!ok(500)) return; grit(ctx, out, { sec: 0.35, freq: 2400, q: 0.6, gain: 0.16, attack: 0.1, sweep: 4200 }); },
  catch() { if (!ok(600)) return; grit(ctx, out, { sec: 0.6, freq: 1800, q: 0.5, gain: 0.12, attack: 0.15 }); for (let i = 0; i < 14; i++) grit(ctx, out, { sec: 0.01, freq: 1500 + Math.random() * 4000, q: 3, gain: 0.14, when: Math.random() * 0.8 }); },
  crackle() { if (!ok()) return; grit(ctx, out, { sec: 0.008 + Math.random() * 0.01, freq: 1800 + Math.random() * 4200, q: 3, gain: 0.04 + Math.random() * 0.07 }); },
  ash() { if (!ok(300)) return; grit(ctx, out, { sec: 0.12, freq: 900, q: 0.8, gain: 0.22 }); modal(ctx, out, [[3100, 0.15, 0.3], [4700, 0.08, 0.2]], { gain: 0.5, when: 0.05 }); },
  stub() { if (!ok(900)) return; grit(ctx, out, { sec: 0.7, freq: 3200, q: 0.5, gain: 0.2, attack: 0.03, sweep: 1200 }); modal(ctx, out, [[2100, 0.2, 0.4], [3300, 0.1, 0.3]], { gain: 0.5 }); }
};
