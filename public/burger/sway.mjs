// 버거 크루 쌓인 더미 흔들림(순수 모듈: three 없음). 명세 9.4 의 용수철 사슬을 그대로 옮겼습니다.
// 일꾼 몸 기준(옆 sx, 앞 sz) 두 축으로 n 개의 가로 어긋남을 용수철로 잇습니다. 화면(stack 그리기)과 Node 시험이 같이 씁니다.
export const SWAY = {
  K: 400, // 용수철 세기
  C: 40, // 감쇠
  LEAN: 0.02, // 몸 가속 × 높이 → 기울어짐
  BUMP_K: 10, // 밀린 속도(m/s) → 가속(1/s)
  BUMP_MAX: 16, // 부딪힘 가속 상한(m/s²)
  FILTER: 0.06, // 몸 가속을 이만큼(초) 걸러 부드럽게
  CLAMP: 0.25, // 이웃 칸과 어긋남 상한(높이 × 이 값): 안전용, 떨어지지 않게
  SUB: 1 / 120 // 안쪽 적분 간격
};

export function createChain(max = 12) {
  return { n: 0, ox: new Float64Array(max + 1), oz: new Float64Array(max + 1), vx: new Float64Array(max + 1), vz: new Float64Array(max + 1), ax: 0, az: 0, acc: 0, max };
}

// 한 화면만큼 진행. n 개, h 는 한 칸 높이(m), (ax, az) 는 몸 가속(몸 기준, m/s²), (bx, bz) 는 이번 걸음 밀린 거리(m, 몸 기준), stepDt 는 시뮬 걸음 간격
export function stepChain(ch, n, h, ax, az, dt, bx = 0, bz = 0, stepDt = 1 / 30) {
  n = Math.min(n, ch.max);
  if (n !== ch.n) {
    for (let i = ch.n + 1; i <= n; i++) { ch.ox[i] = ch.ox[i - 1]; ch.oz[i] = ch.oz[i - 1]; ch.vx[i] = 0; ch.vz[i] = 0; }
    ch.n = n;
  }
  // 밀림(부딪힘): 이번 걸음에 밀린 속도를 가속으로
  let bumpX = (SWAY.BUMP_K * bx) / stepDt, bumpZ = (SWAY.BUMP_K * bz) / stepDt;
  const bl = Math.hypot(bumpX, bumpZ);
  if (bl > SWAY.BUMP_MAX) { bumpX *= SWAY.BUMP_MAX / bl; bumpZ *= SWAY.BUMP_MAX / bl; }
  const tx = ax + bumpX, tz = az + bumpZ;
  const k = 1 - Math.exp(-dt / SWAY.FILTER);
  ch.ax += (tx - ch.ax) * k; ch.az += (tz - ch.az) * k;
  ch.acc += Math.min(dt, 0.1);
  const lean = -SWAY.LEAN * h;
  while (ch.acc >= SWAY.SUB) {
    ch.acc -= SWAY.SUB;
    const d = SWAY.SUB;
    for (let i = 1; i <= n; i++) {
      const gx = ch.ox[i - 1] + lean * ch.ax, gz = ch.oz[i - 1] + lean * ch.az;
      ch.vx[i] += (SWAY.K * (gx - ch.ox[i]) - SWAY.C * ch.vx[i]) * d;
      ch.vz[i] += (SWAY.K * (gz - ch.oz[i]) - SWAY.C * ch.vz[i]) * d;
      ch.ox[i] += ch.vx[i] * d;
      ch.oz[i] += ch.vz[i] * d;
      const lim = SWAY.CLAMP * h;
      const dx = ch.ox[i] - ch.ox[i - 1], dz = ch.oz[i] - ch.oz[i - 1];
      if (dx > lim) { ch.ox[i] = ch.ox[i - 1] + lim; ch.vx[i] = Math.min(ch.vx[i], 0); }
      else if (dx < -lim) { ch.ox[i] = ch.ox[i - 1] - lim; ch.vx[i] = Math.max(ch.vx[i], 0); }
      if (dz > lim) { ch.oz[i] = ch.oz[i - 1] + lim; ch.vz[i] = Math.min(ch.vz[i], 0); }
      else if (dz < -lim) { ch.oz[i] = ch.oz[i - 1] - lim; ch.vz[i] = Math.max(ch.vz[i], 0); }
    }
  }
  return ch;
}
// 칸 i(1부터)의 기울기(라디안): 아래 칸과의 어긋남 / 높이
export const tiltOf = (ch, i, h) => [Math.atan((ch.ox[i] - ch.ox[i - 1]) / h), Math.atan((ch.oz[i] - ch.oz[i - 1]) / h)];
