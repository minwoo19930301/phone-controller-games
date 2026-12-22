// 가상 흡연실 단위 시험: node --test scripts/test-smoke.mjs
// 감지율은 합성 소리(시드 고정)로 잰 값입니다. 실제 폰 마이크의 값이 아닙니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createBlowDetector, BLOW } from '../public/smoke/blow.mjs';
import { newCig, light, tick, tap, exhale, stub, BURN } from '../public/smoke/burn.mjs';

const SR = 48000, HOP = 1600, N = BLOW.frame;
const rng = (a) => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const buf = (sec) => new Float32Array(Math.round(SR * sec));
function room(x, r, amp = 0.003) { for (let i = 0; i < x.length; i++) x[i] += (r() * 2 - 1) * amp; return x; }
function lowNoise(x, r, { from, to, rms, cut, hiss = 0.04, wobble = 0.25 }) {
  const a = 1 - Math.exp(-2 * Math.PI * cut / SR);
  const t = new Float32Array(Math.round((to - from) * SR));
  let y = 0, sq = 0;
  for (let i = 0; i < t.length; i++) { const w = r() * 2 - 1; y += (w - y) * a; t[i] = y + w * hiss * Math.sqrt(a); sq += t[i] * t[i]; }
  const g = rms / Math.sqrt(sq / t.length), s = Math.round(from * SR), f = 2 + r() * 5, ph = r() * 6;
  for (let i = 0; i < t.length && s + i < x.length; i++) {
    const env = Math.min(1, i / (SR * 0.04), (t.length - i) / (SR * 0.06));
    x[s + i] += t[i] * g * env * (1 + wobble * Math.sin(ph + 2 * Math.PI * f * i / SR));
  }
  return x;
}
function voiced(x, r, { from, to, rms, f0, vib = 0.03 }) {
  const form = [[300 + r() * 500, 120], [900 + r() * 900, 160], [2500, 300]];
  const s = Math.round(from * SR), n = Math.round((to - from) * SR), ph = [], amp = [];
  for (let h = 1; h * f0 < 4000; h++) { const hz = h * f0; amp.push(form.reduce((m, [c, w]) => m + 1 / (1 + ((hz - c) / w) ** 2), 0.02) / Math.sqrt(h)); ph.push(r() * 6); }
  const t = new Float32Array(n); let sq = 0, acc = 0;
  for (let i = 0; i < n; i++) {
    acc += 2 * Math.PI * f0 * (1 + vib * Math.sin(2 * Math.PI * 4.5 * i / SR)) / SR;
    let v = 0; for (let h = 0; h < amp.length; h++) v += amp[h] * Math.sin(acc * (h + 1) + ph[h]);
    t[i] = v; sq += v * v;
  }
  const g = rms / Math.sqrt(sq / n);
  for (let i = 0; i < n && s + i < x.length; i++) x[s + i] += t[i] * g * Math.min(1, i / (SR * 0.03), (n - i) / (SR * 0.05));
  return x;
}
const KINDS = {
  // 불기(잡혀야 함)
  blow: (r) => lowNoise(room(buf(3), r), r, { from: 1, to: 2.2 + r() * 0.5, rms: 0.09 + r() * 0.3, cut: 120 + r() * 450 }),
  puff: (r) => lowNoise(room(buf(2), r), r, { from: 1, to: 1.3 + r() * 0.2, rms: 0.1 + r() * 0.25, cut: 150 + r() * 350 }),
  blowOverFan: (r) => { const x = lowNoise(room(buf(4), r), r, { from: 0, to: 4, rms: 0.02, cut: 150, wobble: 0.05 }); return lowNoise(x, r, { from: 2, to: 3.2, rms: 0.15 + r() * 0.2, cut: 150 + r() * 300 }); },
  // 아닌 소리(안 잡혀야 함)
  silence: (r) => room(buf(3), r),
  speech: (r) => { const x = room(buf(4), r); for (let t = 0.7; t < 3.6;) { const d = 0.12 + r() * 0.35; voiced(x, r, { from: t, to: t + d, rms: 0.05 + r() * 0.2, f0: 90 + r() * 170 }); t += d + 0.03 + r() * 0.15; } return x; },
  voicedHoo: (r) => voiced(room(buf(3), r), r, { from: 1, to: 2.4, rms: 0.08 + r() * 0.2, f0: 110 + r() * 200, vib: 0.01 }),
  // 낮고 거친 남자 목소리: 높이 60~90Hz, 주기가 조금씩 흔들림. 배음 간격이 좁아 바람으로 잘못 잡히던 소리
  lowVoice: (r) => { const x = room(buf(4), r); for (let t = 0.7; t < 3.5;) { const d = 0.3 + r() * 0.4; voiced(x, r, { from: t, to: t + d, rms: 0.06 + r() * 0.2, f0: 60 + r() * 30, vib: 0.05 }); lowNoise(x, r, { from: t, to: t + d, rms: 0.012, cut: 1500, wobble: 0 }); t += d + 0.05 + r() * 0.1; } return x; },
  music: (r) => { const x = room(buf(4), r); const root = 55 * 2 ** (Math.floor(r() * 12) / 12); for (const m of [1, 2, 2.52, 3, 3.78]) voiced(x, r, { from: 0.6, to: 4, rms: 0.04 + r() * 0.05, f0: root * m, vib: 0.005 }); return x; },
  kick: (r) => { const x = room(buf(4), r); for (let t = 0.7; t < 3.6; t += 0.5) for (let i = 0; i < SR * 0.22; i++) { const s = i / SR; x[Math.round(t * SR) + i] += 0.6 * Math.exp(-s * 16) * Math.sin(2 * Math.PI * (48 * s + 60 * (1 - Math.exp(-s * 30)) / 30)); } return x; },
  thump: (r) => lowNoise(room(buf(3), r), r, { from: 1, to: 1.06 + r() * 0.05, rms: 0.3, cut: 90, wobble: 0 }),
  fanSteady: (r) => lowNoise(room(buf(6), r), r, { from: 0, to: 6, rms: 0.01 + r() * 0.035, cut: 120 + r() * 200, wobble: 0.05 }),
  farBlow: (r) => lowNoise(room(buf(3), r), r, { from: 1, to: 2.4, rms: 0.006 + r() * 0.012, cut: 200 + r() * 300 })
};
const POSITIVE = new Set(['blow', 'puff', 'blowOverFan']);
function run(x) {
  const d = createBlowDetector(SR); const ends = []; let onsets = 0, on = null;
  for (let p = N; p <= x.length; p += HOP) { const o = d.push(x.subarray(p - N, p), HOP / SR * 1000); if (o.onset) { onsets++; on = p / SR; } if (o.end) ends.push(o.end); }
  return { onsets, ends, on };
}

test('불기 감지율과 오검출률(합성 소리)', () => {
  const TRIALS = 40, rows = {};
  for (const [name, make] of Object.entries(KINDS)) {
    let hit = 0, puffs = 0;
    for (let k = 0; k < TRIALS; k++) { const o = run(make(rng(1000 + k * 7 + name.length))); if (o.onsets) hit++; if (o.ends[0]?.puff) puffs++; }
    rows[name] = { rate: hit / TRIALS, puff: puffs / TRIALS };
  }
  console.log(Object.entries(rows).map(([n, v]) => `${POSITIVE.has(n) ? '감지' : '오검출'} ${n} ${(v.rate * 100).toFixed(0)}%${POSITIVE.has(n) ? ` (뻐끔 ${(v.puff * 100).toFixed(0)}%)` : ''}`).join('\n'));
  for (const [n, v] of Object.entries(rows)) {
    if (POSITIVE.has(n)) assert.ok(v.rate >= 0.95, `${n} ${v.rate}`);
    else assert.ok(v.rate <= 0.05, `${n} ${v.rate}`);
  }
  assert.ok(rows.puff.puff >= 0.9);
  assert.ok(rows.blow.puff <= 0.05);
});

test('한 개비: 불 붙이기 전엔 안 타고, 빨면 더 빨리 타고, 재가 쌓이면 떨어지고, 꽁초에서 꺼짐', () => {
  const c = newCig();
  tick(c, 10); assert.equal(c.len, 1);
  assert.ok(light(c));
  const a = { ...c }; tick(a, 1, false);
  const b = { ...c }; tick(b, 1, true);
  assert.ok(1 - b.len > (1 - a.len) * 4);
  assert.ok(b.charge > 0 && a.charge === 0);
  let fell = 0, died = false;
  for (let i = 0; i < 2000 && !died; i++) { const e = tick(c, 0.1, true); if (e.fell) fell++; died = e.died; }
  assert.ok(died && c.out && !c.lit && Math.abs(c.len - BURN.butt) < 1e-6);
  assert.ok(fell >= 3);
  assert.equal(light(c), false);
});

test('털기·내쉬기·비벼 끄기', () => {
  const c = newCig(); light(c);
  assert.equal(tap(c), 0);
  for (let i = 0; i < 20; i++) tick(c, 0.1, true);
  assert.ok(tap(c) > 0.04); assert.equal(c.ash, 0);
  const have = c.charge;
  const big = exhale(c, 1, 0.9), after = c.charge;
  assert.ok(after < have && big > 0.4);
  stub(c); assert.ok(c.out && !c.lit);
  c.charge = 0; assert.equal(exhale(c, 1, 1), 0);
});

test('폰·화면이 보내는 이벤트가 서버 GAMES.smoke 목록에 다 있음', () => {
  const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  const entry = server.slice(server.indexOf('\n  smoke: {'));
  const list = (k) => entry.match(new RegExp(k + ': \\[([^\\]]*)\\]'))[1].match(/\w+/g);
  const common = ['settings', 'tutorial', 'msg', 'msg_v'];
  const phone = readFileSync(new URL('../public/play/smoke/controller.js', import.meta.url), 'utf8');
  const screen = readFileSync(new URL('../public/smoke/game.js', import.meta.url), 'utf8');
  const sentBy = (src) => [...new Set([...src.matchAll(/\bsend\('(\w+)'/g)].map((m) => m[1]))];
  for (const e of sentBy(phone)) assert.ok([...list('fromController'), ...common].includes(e), `폰 ${e}`);
  for (const e of sentBy(screen)) assert.ok([...list('fromDisplay'), 'msg', 'msg_v', 'clip'].includes(e), `화면 ${e}`);
});
