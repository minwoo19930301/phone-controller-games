// "후" 불기 감지. DOM 이 없는 순수 계산이라 폰과 node 시험이 같은 코드를 씁니다.
// 불기 = 마이크에 바람이 직접 닿는 소리: 크고, 낮은 대역에 몰려 있고, 배음(음높이)이 없는 잡음이 0.16초 넘게 이어짐.
// 말소리·노래·음악은 배음이 또렷해 스펙트럼이 뾰족하고(평탄도 낮음), 툭 치는 소리는 너무 짧고,
// 늘 나는 선풍기 소리는 바닥 소음으로 따라가 빠집니다. 문턱값은 합성 소리로 맞춘 값이라 실폰 검증 전입니다.
// 소리는 폰 안에서만 계산하고 보내거나 저장하지 않습니다.

export const BLOW = {
  absMin: 0.035,   // 이보다 작으면(옆 사람, 멀리서) 무시
  floorK: 3.5,     // 바닥 소음의 몇 배
  lowMin: 0.4,     // 500Hz 아래 에너지 비율
  flatMin: 0.28,   // 잡음다움(스펙트럼 평탄도)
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

/** 한 프레임(시간축 파형)의 특징: rms, low(저역 비율), flat(평탄도) */
export function features(frame, sampleRate) {
  let n = 1; while (n * 2 <= frame.length) n *= 2;
  const re = new Float64Array(n), im = new Float64Array(n);
  let mean = 0; for (let i = 0; i < n; i++) mean += frame[i]; mean /= n;
  let sq = 0;
  for (let i = 0; i < n; i++) {
    const v = frame[i] - mean; sq += v * v;
    re[i] = v * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1)));
  }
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
  return { rms: Math.sqrt(sq / n), low, flat: ws ? fs / ws : 0 };
}

export function createBlowDetector(sampleRate, opts = {}) {
  const C = { ...BLOW, ...opts };
  let floor = 0.006, age = 0, on = false, okMs = 0, offMs = 0, dur = 0, peak = 0, sumL = 0, frames = 0, level = 0;
  const cal = [];
  /** frame: 최근 파형, dtMs: 지난 호출 뒤 시간 */
  function push(frame, dtMs) {
    const f = features(frame, sampleRate);
    age += dtMs;
    const out = { on, onset: false, end: null, level: 0, ...f, floor, thr: 0 };
    if (age <= C.calMs) {
      cal.push(f.rms); cal.sort((a, b) => a - b);
      floor = Math.min(0.08, Math.max(0.002, cal[Math.floor(cal.length * 0.4)]));
      return out;
    }
    const thr = Math.max(C.absMin, floor * C.floorK);
    out.thr = thr;
    const noisy = f.flat >= C.flatMin && f.low >= C.lowMin;
    if (!on) {
      okMs = f.rms > thr && noisy ? okMs + dtMs : Math.max(0, okMs - dtMs * 2);
      // 바닥은 내려갈 땐 빠르게, 올라갈 땐 천천히 따라갑니다
      const k = f.rms < floor ? 0.2 : (f.rms > thr ? 0.004 : 0.03);
      floor = Math.min(0.08, Math.max(0.002, floor + (f.rms - floor) * k));
      if (okMs >= C.onMs) { on = true; out.onset = true; dur = okMs; offMs = 0; peak = 0; sumL = 0; frames = 0; }
    }
    if (on) {
      const raw = Math.min(1, Math.max(0.1, 20 * Math.log10(Math.max(f.rms, 1e-6) / thr) / 18));
      const keep = f.rms > thr * 0.6 && f.flat >= C.flatMin * 0.7 && f.low >= C.lowMin * 0.75;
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
