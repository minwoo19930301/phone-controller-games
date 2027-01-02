// 오케스트라 폰 동작 읽기(DOM 없음, node 시험에서도 씁니다).
//  - createFlick: 캐스터네츠. 손목을 탁 털면(회전 속도가 확 튀고 가속도가 따라옴) 딸깍 한 번, 빠르게 흔들면 드르륵.
//  - createHarpTracker: 하프. 손가락이 지나간 줄을 하나씩 한 번만 뜯습니다(줄 위에 손가락을 올려 둔 채 떨려도 다시 안 울림).

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// ───────── 캐스터네츠: 손목 털기 ─────────
// 들어오는 값: { t(ms), lin:[x,y,z] 중력 뺀 가속도(m/s²), rot:[a,b,g] 회전 속도(도/초) }
// 회전이 문턱(rot)을 넘어야만 시작합니다. 폰 진동(햅틱)은 가속도만 살짝 흔들고 회전은 거의 없어서, 친 뒤 진동이 다시 치지 않습니다.
export const FLICK_TH = {
  easy: { rot: 160, score: 0.75 },
  normal: { rot: 220, score: 0.95 },
  hard: { rot: 280, score: 1.15 },
};
export const FLICK_REFRACTORY = 110; // 한 번 친 뒤 쉬는 시간(ms). 흔들기 반 왕복(약 100ms)마다 한 번까지
export const ROLL_WINDOW = 430; // 이 안에 세 번 넘게 치면 드르륵(ms)
export const ROLL_GAP = 240; // 계속 흔드는 동안 드르륵 사이 간격(ms)

/** 세기 점수: 회전(도/초)과 가속도(m/s²)를 함께 봅니다 */
export function flickScore(d) {
  const a = Math.hypot(d.lin[0], d.lin[1], d.lin[2]);
  const r = Math.hypot(d.rot[0], d.rot[1], d.rot[2]);
  return { a, r, s: a / 16 + r / 420 };
}

/**
 * opts.diff(): 'easy'|'normal'|'hard' (불릴 때마다 읽음)
 * opts.gyro(): 회전 센서(자이로)가 있는지. 없는 폰(일부 안드로이드)은 가속도만으로 봅니다(회전 ≈ 가속도 × 30 으로 셈).
 * feed(d) → null | { type: 'click'|'roll', vel, t }
 */
export function createFlick({ diff = () => 'easy', gyro = () => true } = {}) {
  let inPeak = false, peak = 0, peakT = 0, lastHit = -1e9, lastRoll = -1e9;
  const hits = [];
  function finish() {
    inPeak = false;
    const th = FLICK_TH[diff()] || FLICK_TH.easy;
    const t = peakT;
    lastHit = t;
    const vel = clamp(0.45 + (peak - th.score) * 0.45, 0.35, 1);
    while (hits.length && t - hits[0] > ROLL_WINDOW) hits.shift();
    hits.push(t);
    // 계속 흔드는 중: 드르륵을 이어 가고, 그 사이 작은 털기는 드르륵에 묻습니다
    if (t - lastRoll < ROLL_GAP + 80) {
      if (t - lastRoll >= ROLL_GAP) { lastRoll = t; return { type: 'roll', vel, t }; }
      return null;
    }
    if (hits.length >= 3) { lastRoll = t; return { type: 'roll', vel, t }; }
    return { type: 'click', vel, t };
  }
  return {
    feed(d) {
      const th = FLICK_TH[diff()] || FLICK_TH.easy;
      const sc = gyro() ? flickScore(d) : flickScore({ lin: d.lin, rot: [Math.hypot(d.lin[0], d.lin[1], d.lin[2]) * 30, 0, 0] });
      const { r, s } = sc;
      if (!inPeak) {
        if (r > th.rot && s > th.score && d.t - lastHit > FLICK_REFRACTORY) { inPeak = true; peak = s; peakT = d.t; }
        return null;
      }
      if (s > peak) { peak = s; peakT = d.t; return null; }
      if (s < peak * 0.55 || d.t - peakT > 60) return finish();
      return null;
    },
    reset() { inPeak = false; hits.length = 0; lastRoll = -1e9; },
  };
}

// ───────── 하프: 줄 지나가기 ─────────
// xs: 줄 다섯 개의 x(px, 왼쪽 → 오른쪽). 손가락마다 마지막 x 와 '방금 뜯어 손가락이 올라가 있는 줄(rest)'을 기억합니다.
//  - 누르면 가장 가까운 줄 하나를 뜯습니다.
//  - 움직이면 지난 x → 지금 x 사이에 있는 줄을 지나간 순서대로 하나씩 뜯습니다(빠르게 쓸어도 건너뛰지 않음).
//  - rest 줄은 손가락이 그 줄에서 rearm(줄 간격의 0.3배) 넘게 떨어지기 전에는 다시 안 뜯습니다(떨림 두 번 울림 막기).
//    누른 자리가 줄에서 떨어져 있었으면 그 거리보다 더 멀어져야 합니다(누르고 그 줄을 지나 끌 때 두 번 울림 막기).
export function createHarpTracker({ xs = [], rearm = 0.3 } = {}) {
  let X = xs.slice();
  let gap = 60;
  const fingers = new Map(); // id → { x, rest }
  const relayout = (n) => { X = n.slice(); gap = X.length > 1 ? (X[X.length - 1] - X[0]) / (X.length - 1) : 60; };
  relayout(X);
  function nearest(x) {
    let k = 0, bd = Infinity;
    X.forEach((xx, i) => { const d = Math.abs(x - xx); if (d < bd) { bd = d; k = i; } });
    return k;
  }
  function rearmCheck(f) {
    if (f.rest != null && Math.abs(f.x - X[f.rest]) > f.arm) f.rest = null;
  }
  return {
    setLayout(n) { relayout(n); },
    get xs() { return X.slice(); },
    down(id, x) {
      if (!X.length) return [];
      const k = nearest(x);
      // 줄 옆을 눌렀다가 그 줄을 지나가며 끌어도 두 번 울리지 않게, 처음 거리만큼은 더 떨어져야 다시 뜯깁니다
      fingers.set(id, { x, rest: k, arm: Math.max(gap * rearm, Math.abs(x - X[k]) + gap * 0.15) });
      return [k];
    },
    move(id, x) {
      const f = fingers.get(id);
      if (!f || !X.length) return [];
      const x0 = f.x, x1 = x;
      const out = [];
      if (x1 !== x0) {
        const dir = Math.sign(x1 - x0);
        const idx = X.map((_, i) => i);
        if (dir < 0) idx.reverse();
        for (const j of idx) {
          const xj = X[j];
          const crossed = dir > 0 ? x0 < xj && x1 >= xj : x0 > xj && x1 <= xj;
          if (!crossed) continue;
          if (j === f.rest) continue;
          out.push(j);
          f.rest = j;
          f.arm = gap * rearm;
        }
      }
      f.x = x1;
      rearmCheck(f);
      return out;
    },
    up(id) { fingers.delete(id); },
    get active() { return fingers.size; },
  };
}

// Seven trombone positions. Keep the current stop while the finger is within
// 8% of a step of a boundary, but allow deliberate multi-step slides.
export function slidePosition(fraction, previous) {
  const x = clamp(fraction * 7, 0, 7);
  if (Number.isInteger(previous) && previous >= 0 && previous < 7 &&
      x >= previous - .08 && x <= previous + 1.08) return previous;
  return clamp(Math.floor(x), 0, 6);
}
