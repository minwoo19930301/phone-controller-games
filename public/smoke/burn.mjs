// 담배 한 개비의 상태와 타는 속도. 폰과 큰 화면 봇이 같이 씁니다.
// len 은 남은 종이 길이(1 → 0), ash 는 끝에 붙은 재 길이(같은 단위), charge 는 머금은 연기(0~1).
export const BURN = {
  idle: 1 / 240,   // 가만히 둘 때 초당(한 개비 4분쯤)
  draw: 1 / 36,    // 빨 때 초당
  fill: 0.45,      // 초당 머금는 양
  ashMax: 0.17,    // 이보다 길면 저절로 떨어짐
  butt: 0.12       // 여기까지 타면 꽁초(저절로 꺼짐)
};

export function newCig() { return { lit: false, out: false, len: 1, ash: 0, charge: 0, heat: 0 }; }

export function light(c) { if (c.out) return false; c.lit = true; c.heat = Math.max(c.heat, 0.8); return true; }

/** dt 초 진행. draw: 빨고 있는지. 반환: { fell, died } */
export function tick(c, dt, draw = false) {
  const ev = { fell: 0, died: false };
  const want = c.lit ? (draw ? 1 : 0.28) : 0;
  c.heat += (want - c.heat) * Math.min(1, dt * (want > c.heat ? 5 : 1.6));
  if (!c.lit) return ev;
  const d = Math.min(c.len - BURN.butt, (draw ? BURN.draw : BURN.idle) * dt);
  c.len -= d; c.ash += d;
  if (draw) c.charge = Math.min(1, c.charge + BURN.fill * dt);
  if (c.ash > BURN.ashMax) ev.fell = tap(c);
  if (c.len <= BURN.butt + 1e-9) { c.lit = false; c.out = true; ev.died = true; }
  return ev;
}

/** 재 털기. 떨어진 길이를 돌려줌(아주 짧으면 0) */
export function tap(c) {
  if (c.ash < 0.012) return 0;
  const a = c.ash; c.ash = 0; return a;
}

/** 내쉬기: dt 초 동안 세기 level 로 불 때 나가는 연기 양. 머금은 연기가 없어도 조금은 나옵니다. */
export function exhale(c, dt, level) {
  const use = Math.min(c.charge, dt * (0.18 + level * 0.45));
  c.charge -= use;
  return use * 2.2 + (c.lit ? dt * level * 0.18 : 0);
}

export function stub(c) { c.lit = false; c.out = true; c.heat = 0; }
