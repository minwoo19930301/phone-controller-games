// 오케스트라 실제 녹음 소리: 공용 라이브러리(/common/sfx)의 타악기·박수 녹음을 씁니다.
// 큰 화면(game.js)과 폰(controller.js)이 같이 씁니다. 악기 하나를 감싸 play(midi) 가 녹음을 먼저 시도하게 만듭니다.
import { createSamples } from '/common/samples.js';
import { SFX } from '/common/sfx/manifest.js';

// 시험용 카운터: window.__orchestraSfx.played[이름] = 튼 횟수, missed[이름] = 녹음을 틀지 못한 횟수
const G = typeof window !== 'undefined' ? window : globalThis;
export const stats = (G.__orchestraSfx = G.__orchestraSfx || { played: {}, missed: {} });
const bump = (k, n) => { stats[k][n] = (stats[k][n] || 0) + 1; };

// GM 타악기 번호 → [녹음 이름, 속도(음높이), 기본 세기]. 녹음은 모두 거의 꽉 찬 크기라 종류마다 낮춰 곡 소리 위에 얹습니다.
export const KIT = {
  35: ['perc/kick', 1, 0.8], 36: ['perc/kick', 1, 0.8],
  37: ['perc/snare-rim', 1, 0.55],
  38: ['perc/snare', 1, 0.6], 40: ['perc/snare', 1.06, 0.6],
  39: ['perc/clap', 1, 0.5],
  42: ['perc/hat-closed', 1, 0.35], 44: ['perc/hat-closed', 0.94, 0.3],
  46: ['perc/hat-open', 1, 0.3],
  41: ['perc/tom-low', 0.85, 0.55], 43: ['perc/tom-low', 0.95, 0.55], 45: ['perc/tom-low', 1.05, 0.55],
  47: ['perc/tom-high', 0.85, 0.55], 48: ['perc/tom-high', 1, 0.55], 50: ['perc/tom-high', 1.15, 0.55],
  49: ['perc/crash', 1, 0.35], 55: ['perc/crash', 1.1, 0.3], 57: ['perc/crash', 0.92, 0.35],
  51: ['perc/ride', 1, 0.5], 59: ['perc/ride', 0.92, 0.5],
  54: ['perc/tambourine', 1, 0.4],
  80: ['perc/triangle', 1.12, 0.3], 81: ['perc/triangle', 1, 0.3],
  76: ['perc/woodblock', 1.12, 0.7], 77: ['perc/woodblock', 1, 0.6],
  85: ['perc/castanet', 1, 0.55],
};
const CAST_GAIN = 0.55;

// 큰 화면이 미리 받아 둘 것(대기실에서). 폰은 고른 악기에 필요한 소리만.
const PERC_NAMES = [...new Set(Object.values(KIT).map(k => k[0]))];
export const BIG_NAMES = [...PERC_NAMES, 'crowd/applause-long', 'crowd/cheer-small'];
export const PHONE_NAMES = {
  drum: PERC_NAMES,
  castanets: ['perc/castanet', 'perc/snare-rim'],
  conductor: ['perc/woodblock', 'perc/snare-rim'],
};

const subset = (names) => Object.fromEntries(names.filter((n) => SFX[n]).map((n) => [n, SFX[n]]));

/** 이름 목록만 아는 재생기. 만들자마자 미리 받기 시작합니다. */
export function makeSfx(ctx, dest, names) {
  const sfx = createSamples(ctx, dest, { manifest: subset(names) });
  const loading = sfx.preload();
  return Object.assign(sfx, { loading });
}

const velGain = (vel) => Math.pow(0.25 + 0.75 * Math.min(1, Math.max(0, vel)), 1.3);

/**
 * 타악기(drums)·캐스터네츠 악기의 play 를 녹음 우선으로 바꿉니다. 악기를 만든 곳(큰 화면 반주·폰·녹화 길)이 그대로 쓰면 됩니다.
 * 녹음은 악기의 출력 노드로 들어가므로 악기 크기·자리(좌우)·잔향이 합성음과 똑같이 따라옵니다.
 * names: 이 악기가 쓸 녹음 이름(폰은 일부만). 없으면 가능한 전부.
 */
export function sampleKit(inst, names = BIG_NAMES) {
  if (!inst || (inst.name !== 'drums' && inst.name !== 'castanets')) return inst;
  const sfx = makeSfx(inst.ctx, inst.out, names);
  inst.ready = Promise.all([inst.ready, sfx.loading]);
  const base = inst.play;
  const isCast = inst.name === 'castanets';
  inst.play = function play(midi, o = {}) {
    let name, rate, g;
    if (isCast) { name = 'perc/castanet'; rate = Math.pow(2, (((midi % 12) + 12) % 12 - 6) / 48); g = CAST_GAIN; }
    else { const k = KIT[midi]; if (k) [name, rate, g] = k; }
    if (name) {
      const when = o.when ?? inst.ctx.currentTime;
      const play = () => sfx.play(name, {
        gain: g * velGain(o.vel ?? 0.8) * (inst.acoustic ? 0.69 : 1),
        rate, when: Math.max(0, when - inst.ctx.currentTime),
      });
      if (play()) { bump('played', name); return null; }
      if (inst.acoustic) {
        sfx.loading.then(() => bump(inst.ctx.currentTime - when < 0.09 && play() ? 'played' : 'missed', name));
        return null;
      }
      bump('missed', name);
    }
    return inst.acoustic ? null : base.call(inst, midi, o);
  };
  inst.sfx = sfx;
  return inst;
}

/** 소리 켜기 칩에 쓸 글(영어·일본어·중국어). 이 영역 사전(i18n.js)과 따로 있어도 같은 키면 같은 번역이라 겹쳐도 됩니다. */
export function registerChipText() {
  import('/common/i18n.js').then((m) => m.register({
    en: { '화면을 한 번 눌러 소리 켜기': 'Tap the screen once to turn on sound' },
    ja: { '화면을 한 번 눌러 소리 켜기': '画面を一度タップして音を出す' },
    zh: { '화면을 한 번 눌러 소리 켜기': '点一下屏幕打开声音' },
  })).catch(() => {});
}

// ───────── 오르간·하프 음색(공용 synth.js 를 건드리지 않고 여기서 만듦) ─────────
// 실제 녹음(CC0)을 아직 받지 못해 합성으로 냅니다. 악기 출력(out)·잔향·좌우 자리는 공용 악기 틀을 그대로 빌려 씁니다.
//  - organ: 파이프 오르간 드로바(16'·8'·4'·2⅔'·2') 합성. 두 겹을 살짝 어긋나게 겹치고(코러스) 느린 떨림, 부드럽게 열고 닫음.
//    누르고 있는 동안 계속 울립니다(noteOn → off).
//  - harp: 카플러스-스트롱 줄 뜯기를 음마다 한 번 미리 계산해 두고(버퍼) 틉니다. 낮은 음은 길게, 높은 음은 짧게 울립니다.
const ORGAN_STOPS = [[1, 0.55], [2, 1], [4, 0.6], [6, 0.32], [8, 0.3], [10, 0.08], [12, 0.12]]; // [배음(16' 기준), 세기]
const organWaves = new WeakMap();
function organWave(ctx) {
  let w = organWaves.get(ctx);
  if (!w) {
    const n = 13;
    const real = new Float32Array(n), imag = new Float32Array(n);
    for (const [h, a] of ORGAN_STOPS) imag[h] = a;
    w = ctx.createPeriodicWave(real, imag);
    organWaves.set(ctx, w);
  }
  return w;
}
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
function organVoice(inst, midi, t, vel) {
  const { ctx } = inst;
  const amp = ctx.createGain(), level = ctx.createGain();
  level.gain.value = 1;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = Math.min(9000, 2600 + mtof(midi) * 4);
  lp.Q.value = 0.4;
  lp.connect(amp).connect(level).connect(inst.out);
  const f16 = mtof(midi) / 2; // 16' 기준음(한 옥타브 아래)
  const oscs = [];
  // 두 겹(±4센트) + 아주 느린 떨림(오르간 트레뮬런트 대신 살짝만)
  const lfo = ctx.createOscillator(), lfoG = ctx.createGain();
  lfo.frequency.value = 5.6;
  lfoG.gain.value = 5; // 센트
  lfo.connect(lfoG);
  for (const [cents, g] of [[-4, 0.5], [4, 0.5]]) {
    const o = ctx.createOscillator();
    o.setPeriodicWave(organWave(ctx));
    o.frequency.value = f16;
    o.detune.value = cents;
    if (cents > 0) lfoG.connect(o.detune);
    const og = ctx.createGain();
    og.gain.value = g;
    o.connect(og).connect(lp);
    o.start(t);
    oscs.push(o);
  }
  lfo.start(t);
  // 파이프가 열릴 때 잠깐 '칙' 하는 바람 소리
  try {
    const len = Math.floor(ctx.sampleRate * 0.06);
    const b = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
    const ns = ctx.createBufferSource();
    ns.buffer = b;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = Math.min(8000, mtof(midi) * 3); bp.Q.value = 2.5;
    const ng = ctx.createGain();
    ng.gain.value = 0.05 * vel;
    ns.connect(bp).connect(ng).connect(amp);
    ns.start(t);
  } catch (e) {}
  const peak = 0.22 * (0.55 + 0.45 * Math.min(1, vel));
  amp.gain.setValueAtTime(0, t);
  amp.gain.linearRampToValueAtTime(peak, t + 0.035);
  let ended = false;
  const v = {
    midi, stopAt: Infinity,
    off(when) {
      if (ended) return;
      ended = true;
      const at = Math.max(when ?? ctx.currentTime, t + 0.04);
      if (amp.gain.cancelAndHoldAtTime) amp.gain.cancelAndHoldAtTime(at); else amp.gain.cancelScheduledValues(at);
      amp.gain.setTargetAtTime(0, at, 0.05);
      v.stopAt = at + 0.4;
      for (const o of oscs) { try { o.stop(v.stopAt); } catch (e) {} }
      try { lfo.stop(v.stopAt); } catch (e) {}
    },
    setPitch(m, glide = 0.02) { for (const o of oscs) o.frequency.setTargetAtTime(mtof(m) / 2, ctx.currentTime, glide); v.midi = m; },
    setBend(c) { oscs[0].detune.setTargetAtTime(-4 + c, ctx.currentTime, 0.02); },
    setLevel(x, tc = 0.03) { level.gain.setTargetAtTime(Math.max(0, x), ctx.currentTime, tc); },
  };
  return v;
}

const harpBufs = new WeakMap();
/** 카플러스-스트롱: 잡음으로 채운 한 주기를 되먹이며 평균(저역 통과)해 줄 울림을 만듭니다. 한 음에 한 번만 계산. */
function harpBuffer(ctx, midi) {
  let m = harpBufs.get(ctx);
  if (!m) { m = new Map(); harpBufs.set(ctx, m); }
  const key = Math.round(midi);
  if (m.has(key)) return m.get(key);
  const sr = ctx.sampleRate;
  const f = mtof(key);
  const P = Math.max(8, Math.floor(sr / f - 0.5));
  const dur = clampN(4.2 - (key - 48) * 0.05, 1.6, 4.4);
  const len = Math.floor(sr * dur);
  const out = new Float32Array(len);
  const ring = new Float32Array(P + 1);
  // 손가락 살로 뜯은 부드러운 시작: 잡음을 한 번 부드럽게 다듬고, 줄 가운데쯤을 뜯은 것처럼(빗살 걸러내기)
  let seed = key * 9301 + 49297;
  const rnd = () => { seed = (seed * 233280 + 49297) % 2147483647; return (seed / 2147483647) * 2 - 1; };
  let prev = 0;
  for (let i = 0; i <= P; i++) { const x = rnd(); prev = prev * 0.45 + x * 0.55; ring[i] = prev; }
  const pick = Math.max(1, Math.round(P * 0.22));
  const tmp = ring.slice();
  for (let i = 0; i <= P; i++) ring[i] = tmp[i] - 0.7 * tmp[(i + pick) % (P + 1)];
  // 울림 길이: 한 주기마다 줄어드는 비율(낮은 음일수록 오래)
  const t60 = clampN(6.5 - (key - 48) * 0.08, 1.4, 7);
  const loss = Math.pow(0.001, 1 / (t60 * f));
  const bright = clampN(0.5 + (key - 60) * 0.004, 0.42, 0.56);
  let idx = 0, last = ring[0];
  for (let i = 0; i < len; i++) {
    const cur = ring[idx];
    const nxt = ring[(idx + 1) % (P + 1)];
    const y = (cur * bright + nxt * (1 - bright)) * loss;
    out[i] = cur;
    ring[idx] = y;
    last = y;
    idx = (idx + 1) % (P + 1);
  }
  void last;
  // 끝을 부드럽게 닫고, 크기를 맞춥니다
  let peak = 0;
  for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(out[i]));
  const fadeN = Math.floor(sr * 0.25);
  for (let i = 0; i < len; i++) { let g = 0.9 / (peak || 1); if (i > len - fadeN) g *= (len - i) / fadeN; out[i] *= g; }
  const buf = ctx.createBuffer(1, len, sr);
  buf.getChannelData(0).set(out);
  // 만든 음높이 = sr/(P+0.5) → 재생 속도로 정확히 맞춤
  const item = { buf, rate: f / (sr / (P + 0.5)) };
  m.set(key, item);
  return item;
}
function clampN(x, a, b) { return Math.max(a, Math.min(b, x)); }
function harpVoice(inst, midi, t, vel) {
  const { ctx } = inst;
  const it = harpBuffer(ctx, midi);
  const src = ctx.createBufferSource();
  src.buffer = it.buf;
  src.playbackRate.value = it.rate * Math.pow(2, (midi - Math.round(midi)) / 12);
  // 울림통: 낮은 쪽을 조금 두껍게, 날카로운 고역은 세기에 따라
  const body = ctx.createBiquadFilter();
  body.type = 'peaking'; body.frequency.value = 220; body.Q.value = 0.8; body.gain.value = 3;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass'; lp.frequency.value = 2600 + vel * 3800; lp.Q.value = 0.3;
  const amp = ctx.createGain();
  const strength = inst.acoustic ? 0.52 : 0.8;
  amp.gain.value = strength * (0.35 + 0.65 * Math.min(1, vel));
  src.connect(body).connect(lp).connect(amp).connect(inst.out);
  src.start(t);
  const natural = t + it.buf.duration / src.playbackRate.value;
  let ended = false;
  const v = {
    midi, stopAt: natural,
    off(when) {
      // 하프는 손을 떼도 울립니다. 같은 줄을 다시 뜯을 때만 짧게 멈춤(손바닥으로 누르듯)
      if (ended) return;
      ended = true;
      const at = Math.max(when ?? ctx.currentTime, t + 0.01);
      if (at >= natural) return;
      amp.gain.cancelScheduledValues(at);
      amp.gain.setTargetAtTime(0, at, 0.04);
      v.stopAt = at + 0.3;
      try { src.stop(v.stopAt); } catch (e) {}
    },
    setPitch() {}, setBend() {}, setLevel(x) { amp.gain.setTargetAtTime(Math.max(0, x) * strength, ctx.currentTime, 0.03); },
  };
  return v;
}
/** 미리 계산(첫 뜯기가 늦지 않게). 줄 음이 정해지면 불러 둡니다. */
export function warmHarp(ctx, midis) { for (const m of midis) { try { harpBuffer(ctx, m); } catch (e) {} } }

// 실제 파이프 오르간 녹음이 없어, 플루트 녹음으로 8·4·16피트 관의 조합을 만듭니다.
// 원 악기의 음량·패닝·allOff를 공유하고 전자 발진기나 인위적인 떨림은 넣지 않습니다.
function pipeOrgan(synth, opts) {
  const inst = synth.instrument('flute', { reverb: 0.48, maxVoices: 54, ...opts });
  const pipe = inst.noteOn.bind(inst);
  inst.name = 'organ';
  inst.noteOn = (midi, { when = inst.ctx.currentTime, vel = 0.8 } = {}) => {
    const ranks = [[0, 0.78], [12, 0.19], [-12, 0.29]].filter(([d]) => !d || (midi + d >= 46 && midi + d <= 94));
    const voices = ranks.map(([d, gain]) => pipe(midi + d, { when, vel: vel * gain }));
    return {
      midi,
      get stopAt() { return Math.max(...voices.map(v => v.stopAt)); },
      off(at) { for (const v of voices) v.off(at); },
      setPitch(note, glide) { this.midi = note; voices.forEach((v, i) => v.setPitch(note + ranks[i][0], glide)); },
      setBend(cents) { for (const v of voices) v.setBend(cents); },
      setLevel(level, tc) { for (const v of voices) v.setLevel(level, tc); },
    };
  };
  return inst;
}

// 음색별 배음 세기·어택·비브라토. 주기파는 같은 AudioContext 안에서 공유합니다.
const WINDS_AND_STRINGS = {
  clarinet: [[1,.07,.57,.06,.32,.03,.16,.02,.09], .032, 2],
  oboe: [[.58,1,.77,.68,.53,.32,.18,.16,.09,.04], .028, 8],
  piccolo: [[1,.23,.07,.035], .022, 5],
  viola: [[1,.78,.7,.26,.47,.37,.21,.23,.14,.12,.08,.06,.04,.02], .068, 15],
  trombone: [[1,.79,.65,.5,.37,.24,.15,.1,.07], .046, 3],
};
const waves = new WeakMap();
function sustainedVoice(inst, midi, t, vel) {
  const { ctx, name } = inst;
  const [spectrum, attack, depth] = WINDS_AND_STRINGS[name];
  if (!waves.has(ctx)) waves.set(ctx, {});
  const bank = waves.get(ctx);
  bank[name] ??= ctx.createPeriodicWave(new Float32Array(spectrum.length + 1), Float32Array.of(0, ...spectrum));
  const osc = ctx.createOscillator(), vib = ctx.createOscillator(), amount = ctx.createGain();
  const tone = ctx.createBiquadFilter(), env = ctx.createGain(), level = ctx.createGain();
  const freq = mtof(midi);
  osc.setPeriodicWave(bank[name]);
  osc.frequency.setValueAtTime(freq * (name === 'trombone' ? .968 : .996), t);
  osc.frequency.exponentialRampToValueAtTime(freq, t + attack);
  vib.frequency.value = 5.1 + Math.random() * .6;
  amount.gain.setValueAtTime(0, t);
  amount.gain.setTargetAtTime(depth, t + .1, .12);
  vib.connect(amount).connect(osc.detune);
  tone.type = 'lowpass';
  tone.frequency.setValueAtTime(freq * 1.7, t);
  tone.frequency.exponentialRampToValueAtTime(1900 + 3000 * vel, t + attack);
  tone.frequency.setTargetAtTime(1400 + 2200 * vel, t + attack, .18);
  const gain = (name === 'piccolo' ? .12 : .26) * velGain(vel);
  env.gain.setValueAtTime(0, t);
  env.gain.linearRampToValueAtTime(gain, t + attack);
  env.gain.setTargetAtTime(gain * .85, t + attack, .08);
  osc.connect(tone).connect(env).connect(level).connect(inst.out);
  osc.start(t); vib.start(t);
  return {
    midi, stopAt: Infinity,
    off(when = ctx.currentTime) {
      const end = Math.max(t + .008, when, ctx.currentTime);
      if (this.stopAt <= end + .32) return;
      this.stopAt = end + .32;
      if (env.gain.cancelAndHoldAtTime) env.gain.cancelAndHoldAtTime(end);
      else env.gain.cancelScheduledValues(end);
      env.gain.setTargetAtTime(.00001, end, .05);
      osc.stop(this.stopAt); vib.stop(this.stopAt);
    },
    setPitch(note, glide = .025) { this.midi = note; osc.frequency.setTargetAtTime(mtof(note), ctx.currentTime, glide); },
    setLevel(x, tc = .03) { level.gain.setTargetAtTime(Math.max(0, x), ctx.currentTime, tc); },
    setBend(cents) { osc.detune.setTargetAtTime(cents, ctx.currentTime, .025); },
  };
}

// 충격을 받은 막·나무·금속은 부분음마다 다른 속도로 감쇠합니다. [주파수 비율, 세기, 감쇠 시간]
const MALLETS = {
  timpani: [[1,.9,.38],[1.5,.72,.27],[2.01,.54,.16],[2.46,.27,.095],[3.34,.22,.045]],
  marimba: [[1,.94,.19],[4,.37,.053],[10.08,.14,.021],[17.36,.05,.01]],
  celesta: [[1,.82,.42],[2.01,.23,.21],[3.97,.16,.12],[5.44,.33,.052],[9.29,.18,.02]],
};
function struckVoice(inst, midi, t, vel) {
  const { ctx, name } = inst;
  const out = ctx.createGain();
  const strength = (name === 'timpani' ? .32 : .22) * velGain(vel);
  out.connect(inst.out);
  let stopAt = t;
  for (const [ratio, amp, decay] of MALLETS[name]) {
    const freq = mtof(midi) * ratio;
    if (freq > ctx.sampleRate * .45) break;
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.frequency.setValueAtTime(freq * (name === 'timpani' ? 1.09 : 1), t);
    osc.frequency.setTargetAtTime(freq, t, .023);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(strength * amp, t + .003);
    g.gain.setTargetAtTime(0, t + .003, decay);
    osc.connect(g).connect(out);
    osc.start(t);
    osc.stop(t + decay * 7);
    stopAt = Math.max(stopAt, t + decay * 7);
  }
  return {
    midi, stopAt,
    off(when = ctx.currentTime) { out.gain.setTargetAtTime(0, Math.max(t + .045, when), .08); },
    setPitch() {}, setLevel() {}, setBend() {},
  };
}

export const CUSTOM_VOICES = ['organ', 'harp', ...Object.keys(WINDS_AND_STRINGS), ...Object.keys(MALLETS)];
// 공용 synth의 출력·잔향·좌우 자리를 빌려 합주 전용 음색을 만듭니다.
export function orchVoice(synth, name, opts = {}) {
  if (!CUSTOM_VOICES.includes(name)) return synth.instrument(name, opts);
  if (synth.acoustic && name === 'organ') return pipeOrgan(synth, opts);
  // 잔향: 오르간은 성당처럼 넉넉히, 하프는 맑게
  const base = synth.instrument(name === 'organ' ? 'choir' : 'celesta', { reverb: name === 'organ' ? 0.5 : 0.34, ...opts });
  const ctx = base.ctx;
  const voices = [];
  const make = name === 'organ' ? organVoice : name === 'harp' ? harpVoice
    : MALLETS[name] ? struckVoice : sustainedVoice;
  const inst = Object.assign(base, {
    name,
    noteOn(midi, { when, vel = 0.8 } = {}) {
      const t = Math.max(when ?? ctx.currentTime, ctx.currentTime);
      const now = ctx.currentTime;
      for (let i = voices.length - 1; i >= 0; i--) if (voices[i].stopAt < now) voices.splice(i, 1);
      if (voices.length >= (opts.maxVoices || 24)) { const old = voices.shift(); old.off(t); }
      const v = make(inst, midi, t, vel);
      voices.push(v);
      return v;
    },
    play(midi, { when, dur = 0.4, vel = 0.8 } = {}) {
      const t = Math.max(when ?? ctx.currentTime, ctx.currentTime);
      const v = inst.noteOn(midi, { when: t, vel });
      if (name === 'organ' || WINDS_AND_STRINGS[name]) v.off(t + Math.max(0.05, dur));
      return v;
    },
    allOff(when) { for (const v of voices) v.off(when ?? ctx.currentTime); },
  });
  return inst;
}
