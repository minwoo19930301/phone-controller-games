// 철인 3종 흔들기 판정. DOM 없이 가속도 표본만 받습니다(폰 컨트롤러와 Node 시험이 같이 씀).
// 수영·말 고삐 모두 "한 번 갔다 오기 = 1번". 흔드는 축은 폰을 쥔 모양에 따라 달라서 표본에서 스스로 찾습니다.

export const SHAKE = {
  threshold: 4.5, // m/s². 이보다 작은 흔들림은 무시
  release: 0.45, // 봉우리의 이 비율 아래로 내려오면 한 번으로 침
  gravityTau: 0.4, // 중력 빼기(고역 통과) 시간 상수(초)
  minGap: 0.12 // 이보다 빠른 반복은 손떨림으로 보고 버림(초)
};

export function createShake(opts = {}) {
  const o = { ...SHAKE, ...opts };
  let g = null, last = null, lastT = -1;
  const axis = [0, 1, 0];
  let armed = true, peak = 0, above = false;
  return {
    // t: 초. (ax,ay,az): 가속도. 중력이 섞여 있어도 됩니다. 한 번 갔다 오면 {amp, gap} 를 돌려줍니다.
    feed(t, ax, ay, az) {
      const dt = lastT < 0 ? 0.016 : Math.min(0.1, Math.max(0.001, t - lastT));
      lastT = t;
      if (!g) g = [ax, ay, az];
      const k = dt / (o.gravityTau + dt);
      g[0] += (ax - g[0]) * k; g[1] += (ay - g[1]) * k; g[2] += (az - g[2]) * k;
      const l = [ax - g[0], ay - g[1], az - g[2]];
      const mag = Math.hypot(l[0], l[1], l[2]);
      // 주축: 같은 방향으로 접어서 천천히 평균
      if (mag > o.threshold) {
        const s = l[0] * axis[0] + l[1] * axis[1] + l[2] * axis[2] < 0 ? -1 : 1;
        for (let i = 0; i < 3; i++) axis[i] = axis[i] * 0.9 + (s * l[i] / mag) * 0.1;
        const n = Math.hypot(...axis) || 1;
        for (let i = 0; i < 3; i++) axis[i] /= n;
      }
      const p = l[0] * axis[0] + l[1] * axis[1] + l[2] * axis[2];
      let out = null;
      if (p < -o.threshold * 0.6) armed = true; // 반대쪽을 다녀와야 다음 번을 셈
      if (armed && p > o.threshold) { above = true; peak = Math.max(peak, mag); }
      if (above && p < peak * o.release) {
        above = false; armed = false;
        const gap = last == null ? 1 : t - last;
        if (gap >= o.minGap) { out = { amp: Math.min(45, peak), gap: Math.min(3, gap) }; last = t; }
        peak = 0;
      }
      return out;
    },
    reset() { g = null; last = null; lastT = -1; above = false; armed = true; peak = 0; }
  };
}

// 고삐 들어 올리기: 폰을 몸 쪽으로 휙 젖히면(회전) 점프. 축 이름이 브라우저마다 달라 세 축 크기만 봅니다.
export const LIFT = { deg: 45, tau: 0.3, cooldown: 0.7 };
export function createLift(opts = {}) {
  const o = { ...LIFT, ...opts };
  const a = [0, 0, 0];
  let lastT = -1, lastFire = -9;
  return {
    // (ra,rb,rg): rotationRate, 도/초
    feed(t, ra = 0, rb = 0, rg = 0) {
      const dt = lastT < 0 ? 0.016 : Math.min(0.1, Math.max(0.001, t - lastT));
      lastT = t;
      const keep = Math.exp(-dt / o.tau);
      a[0] = a[0] * keep + ra * dt; a[1] = a[1] * keep + rb * dt; a[2] = a[2] * keep + rg * dt;
      if (Math.hypot(...a) > o.deg && t - lastFire > o.cooldown) { lastFire = t; a.fill(0); return true; }
      return false;
    },
    reset() { a.fill(0); lastT = -1; lastFire = -9; }
  };
}
