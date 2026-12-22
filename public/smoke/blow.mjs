// "후" 불기 감지. DOM 이 없는 순수 계산이라 폰과 node 시험이 같은 코드를 씁니다.
// 불기 = 마이크에 바람이 직접 닿는 소리: 크고, 낮은 대역에 몰려 있고, 배음(음높이)이 없는 잡음이 0.16초 넘게 이어짐.
// 말소리·노래·음악은 배음이 또렷해 스펙트럼이 뾰족하고(평탄도 낮음), 낮고 거친 목소리는 목소리 높이가 되풀이되고, 툭 치는 소리는 너무 짧고,
// 늘 나는 선풍기 소리는 바닥 소음으로 따라가 빠집니다. 문턱값은 합성 소리로 맞춘 값이라 실폰 검증 전입니다.
// 소리는 폰 안에서만 계산하고 보내거나 저장하지 않습니다.

export const BLOW = {
  frame: 4096,     // 한 번에 보는 표본 수(48kHz 에서 85ms). 짧으면 낮은 목소리의 배음이 뭉개져 바람처럼 보입니다
  absMin: 0.035,   // 이보다 작으면(옆 사람, 멀리서) 무시
  floorK: 3.5,     // 바닥 소음의 몇 배
  lowMin: 0.4,     // 500Hz 아래 에너지 비율
  flatMin: 0.28,   // 잡음다움(스펙트럼 평탄도)
  pitchMax: 5.2,   // 목소리 높이의 뚜렷함(잡음은 3 안팎, 목소리는 5 넘게)
  onMs: 160,       // 이만큼 이어져야 시작
  offMs: 150,      // 이만큼 끊기면 끝
  puffMs: 650,     // 이보다 짧으면 '뻐끔'(고리 연기)
  calMs: 500,      // 처음 바닥 소음 재기
  maxMs: 7000      // 이보다 길면 선풍기 같은 소음으로 보고 바닥에 넣음
};

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j |= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a), half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = i; k < i + half; k++) {
        const xr = re[k + half] * cr - im[k + half] * ci, xi = re[k + half] * ci + im[k + half] * cr;
        re[k + half] = re[k] - xr; im[k + half] = im[k] - xi; re[k] += xr; im[k] += xi;
        const c = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = c;
      }
    }
  }
}

function loudness(frame, n) {
  let mean = 0, sq = 0;
  for (let i = 0; i < n; i++) mean += frame[i];
  mean /= n;
  for (let i = 0; i < n; i++) sq += (frame[i] - mean) ** 2;
  return { mean, rms: Math.sqrt(sq / n) };
}
const pow2 = (len) => 2 ** Math.floor(Math.log2(len));

/** 한 프레임(시간축 파형)의 특징: rms, low(저역 비율), flat(평탄도), pitch()(목소리 높이의 뚜렷함) */
export function features(frame, sampleRate) {
  const n = pow2(frame.length), re = new Float64Array(n), im = new Float64Array(n), { mean, rms } = loudness(frame, n);
  for (let i = 0; i < n; i++) re[i] = (frame[i] - mean) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1)));
  fft(re, im);
  const hz = sampleRate / n;
  const P = (i) => re[i] * re[i] + im[i] * im[i] + 1e-12;
  const sum = (a, b) => { let s = 0; for (let i = Math.max(1, Math.round(a / hz)); i < Math.round(b / hz); i++) s += P(i); return s; };
  const low = sum(20, 500) / (sum(20, 6000) || 1);
  // 대역마다 평탄도를 재서(기울어진 스펙트럼 영향 제거) 에너지로 가중 평균
  let fs = 0, ws = 0;
  for (const [a, b] of [[45, 260], [260, 700], [700, 1600], [1600, 3500]]) {
    let lg = 0, ar = 0, c = 0;
    for (let i = Math.max(1, Math.round(a / hz)); i < Math.round(b / hz); i++) { const p = P(i); lg += Math.log(p); ar += p; c++; }
    if (!c) continue;
    const w = Math.sqrt(ar);
    fs += w * (Math.exp(lg / c) / (ar / c)); ws += w;
  }
  return { rms, low, flat: ws ? fs / ws : 0, pitch: () => pitchiness(re, im, hz) };
}

// 낮고 거친 목소리는 배음 간격이 좁아 평탄도만으로는 바람처럼 보입니다. 기울기를 없앤 스펙트럼의 자기상관에서
// 목소리 높이 자리(60~400Hz)가 얼마나 솟는지 봅니다. re, im 은 덮어씁니다.
function pitchiness(re, im, hz) {
  const n = re.length, a = Math.ceil(50 / hz), b = Math.min(n >> 1, Math.floor(2500 / hz)), w = Math.round(250 / hz);
  const mag = new Float64Array(b), cum = new Float64Array(b + 1);
  for (let i = 0; i < b; i++) { mag[i] = i < a ? 0 : Math.cbrt(re[i] * re[i] + im[i] * im[i]); cum[i + 1] = cum[i] + mag[i]; }
  re.fill(0); im.fill(0);
  let e = 0, peak = 0;
  for (let i = a; i < b; i++) {
    const l = Math.max(a, i - w), r = Math.min(b, i + w), v = mag[i] / ((cum[r] - cum[l]) / (r - l) || 1) - 1;
    re[i] = re[n - i] = v; e += 2 * v * v;
  }
  fft(re, im);
  for (let i = Math.round(n * hz / 400); i < n * hz / 60; i++) peak = Math.max(peak, re[i]);
  return peak / Math.sqrt(e || 1);
}

export function createBlowDetector(sampleRate, opts = {}) {
  const C = { ...BLOW, ...opts };
  let floor = 0.006, age = 0, on = false, okMs = 0, offMs = 0, dur = 0, peak = 0, sumL = 0, frames = 0, level = 0;
  const cal = [];
  /** frame: 최근 파형, dtMs: 지난 호출 뒤 시간 */
  function push(frame, dtMs) {
    const recent = pow2(frame.length) >> 1; // 크기는 최근 절반만: 툭 치는 소리가 긴 창 때문에 길어 보이지 않게
    const f = loudness(frame.subarray(frame.length - recent), recent);
    age += dtMs;
    const out = { on, onset: false, end: null, level: 0, rms: f.rms, floor, thr: 0 };
    if (age <= C.calMs) {
      cal.push(f.rms); cal.sort((a, b) => a - b);
      floor = Math.min(0.08, Math.max(0.002, cal[Math.floor(cal.length * 0.4)]));
      return out;
    }
    const thr = Math.max(C.absMin, floor * C.floorK);
    out.thr = thr;
    // 조용할 때는 크기만 재고, 소리가 있을 때만 스펙트럼을 봅니다. 이미 부는 중이면(loose) 조금 너그럽게 봅니다
    const windy = (loose) => {
      const s = features(frame, sampleRate);
      return s.flat >= C.flatMin * (loose ? 0.7 : 1) && s.low >= C.lowMin * (loose ? 0.75 : 1) && s.pitch() < C.pitchMax * (loose ? 1.2 : 1);
    };
    if (!on) {
      okMs = f.rms > thr && windy(false) ? okMs + dtMs : Math.max(0, okMs - dtMs * 2);
      // 바닥은 내려갈 땐 빠르게, 올라갈 땐 천천히 따라갑니다
      const k = f.rms < floor ? 0.2 : (f.rms > thr ? 0.004 : 0.03);
      floor = Math.min(0.08, Math.max(0.002, floor + (f.rms - floor) * k));
      if (okMs >= C.onMs) { on = true; out.onset = true; dur = okMs; offMs = 0; peak = 0; sumL = 0; frames = 0; }
    }
    if (on) {
      const raw = Math.min(1, Math.max(0.1, 20 * Math.log10(Math.max(f.rms, 1e-6) / thr) / 18));
      const keep = f.rms > thr * 0.6 && windy(true);
      if (keep) { offMs = 0; if (!out.onset) dur += dtMs; peak = Math.max(peak, raw); sumL += raw; frames++; } else offMs += dtMs;
      level += ((keep ? raw : 0) - level) * 0.5;
      if (dur > C.maxMs) { floor = Math.min(0.08, f.rms); }
      if (offMs >= C.offMs || dur > C.maxMs) {
        on = false; okMs = 0;
        out.end = { dur, peak: peak || 0.1, mean: frames ? sumL / frames : 0.1, puff: dur < C.puffMs };
        level = 0;
      }
    }
    out.on = on; out.level = on ? level : 0;
    return out;
  }
  return { push, reset() { on = false; okMs = 0; offMs = 0; level = 0; }, get floor() { return floor; } };
}
