// 철인 3종 경기 규칙(순수 로직). 수영 → 말 → 달리기를 하나의 코스 좌표 s(m)로 이어 갑니다.
// 큰 화면(game.js)과 Node 시험이 같이 씁니다. 시간은 초.

export const SEG = { swim: 100, horse: 470, run: 290 };
export const S_SWIM_END = SEG.swim;
export const S_HORSE_END = SEG.swim + SEG.horse;
export const COURSE = S_HORSE_END + SEG.run;
export const FENCES = [95, 195, 295, 395].map((d) => S_SWIM_END + d);
export const LIFT_EARLY = 1.25; // 울타리까지 이 시간(초)보다 일찍 들면 헛점프
export const BEAT = 0.55; // 말 달리는 박자(고삐 한 번, 초)
export const TRANS = { t1: 4.0, t2: 3.4 }; // 갈아타는 시간
export const LIMIT = 255; // 전체 제한(초)
export const AFTER_FIRST = 45; // 1등이 들어온 뒤 남은 시간(초)
export const MIN_RACERS = 4;
export const MAX_PLAYERS = 10;
export const TAP_MIN_GAP = 0.07; // 달리기 탭 상한(초당 약 14번)

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

export function createRace({ countdown = 3.5 } = {}) {
  return { t: -countdown, racers: new Map(), firstFinish: null, over: false, events: [] };
}

export function addRacer(race, { slot, cpu = false, profile = null, seed = slot }) {
  const r = {
    slot, cpu, profile, seed, rng: mulberry(seed * 2654435761), auto: cpu,
    stage: 'swim', s: 0, v: 0, stageT: 0, lane: 0, lat: 0, finish: null, rank: 0,
    split: {}, stageStart: 0,
    lastStroke: -9, gaps: [], glide: 0, power: 0, strokes: 0,
    holdL: false, holdR: false, drive: 0, stam: 1, lastPump: -9, beatQ: 0, pumps: 0,
    jumpAt: -9, liftLock: -9, fence: 0, fenceHold: -1, jumping: -1, stumble: 0, fenceClean: 0,
    lastTap: -9, lastFoot: -1, breath: 1, taps: 0,
    next: 0, late: false
  };
  // 중간 합류: 맨 뒤 사람 근처, 그 사람이 하는 종목에서 시작
  if (race.t > 0) {
    let last = null;
    for (const q of race.racers.values()) if (q.stage !== 'done' && (!last || q.s < last.s)) last = q;
    if (last) {
      r.s = Math.max(0, last.s - 3);
      r.stage = last.stage;
      r.stageT = last.stage === 't1' || last.stage === 't2' ? last.stageT : 0;
      while (r.fence < FENCES.length && FENCES[r.fence] <= r.s + 12) r.fence++;
      r.late = true;
    }
  }
  race.racers.set(slot, r);
  return r;
}

// ---------- 입력 ----------
// 수영: 한 번 저은 '크기'가 중요합니다. amp = 봉우리 가속도(m/s²), gap = 앞 번과의 간격(초).
// 가속도만 보면 잘게 빨리 떠는 손이 이겨 버립니다. 왕복 운동으로 보고 손이 움직인 거리(m)와 빠르기(m/s)로 바꿔서 곱합니다.
export const strokeReach = (amp, gap) => amp * (clamp(gap, 0.12, 1) / 6.283) ** 2;
export function strokePower(amp, gap) {
  if (!(amp > 4)) return 0;
  const speed = amp * clamp(gap, 0.12, 1) / 6.283;
  return Math.pow(clamp(speed / 2.2, 0, 1), 0.85) * clamp((strokeReach(amp, gap) - 0.02) / 0.13, 0, 1);
}
export function stroke(race, r, amp, gap) {
  if (race.t < 0 || r.stage !== 'swim' || !(amp > 0)) return 0;
  const now = race.t;
  // 화면에서 잰 간격으로 한 번 더 막습니다(폰이 보낸 값만 믿지 않음)
  const real = now - r.lastStroke;
  if (real < 0.12) return 0;
  gap = clamp(Math.min(Number(gap) || real, real + 0.25), 0.12, 3);
  r.lastStroke = now;
  const p = strokePower(amp, gap);
  // 일정한 박자면 미끄러져 나감
  r.gaps.push(gap);
  if (r.gaps.length > 4) r.gaps.shift();
  if (r.gaps.length >= 3) {
    const m = r.gaps.reduce((a, b) => a + b, 0) / r.gaps.length;
    const dev = r.gaps.reduce((a, b) => a + Math.abs(b - m), 0) / r.gaps.length / m;
    r.glide = m >= 0.4 && m <= 1.5 ? clamp((0.3 - dev) / 0.2, 0, 1) : 0;
  }
  r.v = Math.min(2.8, r.v + 0.78 * p);
  r.power = p;
  r.strokes++;
  return r.power;
}

export function grip(r, L, R) { r.holdL = Boolean(L); r.holdR = Boolean(R); }

// 말: 두 손잡이를 다 잡고 있을 때만 고삐질이 먹힙니다.
export const beatQuality = (gap) => clamp(1 - (Math.abs(gap - BEAT) - 0.045) / 0.17, 0, 1);
export function pump(race, r, amp, gap) {
  if (race.t < 0 || r.stage !== 'horse' || !(r.holdL && r.holdR) || !(amp > 0)) return null;
  const real = race.t - r.lastPump;
  if (real < 0.12) return null;
  gap = clamp(Math.min(Number(gap) || real, real + 0.2), 0.12, 3);
  r.lastPump = race.t;
  r.pumps++;
  if (gap < 0.38) { // 정신없이 흔들면 말이 지침
    r.stam = Math.max(0, r.stam - 0.045);
    r.beatQ = 0;
    r.drive += (0.25 - r.drive) * 0.2;
    return 'frantic';
  }
  const q = beatQuality(gap) * clamp((amp - 3) / 9, 0.3, 1);
  r.beatQ = q;
  r.drive += (0.34 + 0.66 * q - r.drive) * 0.34;
  return q > 0.7 ? 'good' : 'off';
}

// 고삐 들어 올리기. ago = 폰에서 든 뒤 지난 시간(초)
// 울타리가 가까울 때만 뜁니다. 너무 일찍(또는 아무 때나) 들면 말이 주춤하고 잠깐 안 뜁니다.
export function lift(race, r, ago = 0) {
  if (race.t < 0 || r.stage !== 'horse') return false;
  const at = race.t - clamp(ago, 0, 0.4);
  const eta = fenceEta(r);
  if (at < r.liftLock || eta == null || eta > LIFT_EARLY) {
    if (at >= r.liftLock) r.drive *= 0.9;
    r.liftLock = at + 1.4; // 계속 눌러 대면 계속 잠깁니다
    r.jumpAt = -9;
    return false;
  }
  r.jumpAt = at;
  return true;
}

export function tap(race, r, foot) {
  if (race.t < 0 || r.stage !== 'run') return false;
  if (race.t - r.lastTap < TAP_MIN_GAP - 1e-6) return false;
  const alt = r.lastFoot !== (foot ? 1 : 0);
  r.lastTap = race.t;
  r.lastFoot = foot ? 1 : 0;
  r.taps++;
  const tired = 0.6 + 0.4 * clamp(r.breath / 0.3, 0, 1);
  r.v = Math.min(8.2, r.v + 0.8 * (alt ? 1 : 0.55) * tired);
  return true;
}

// ---------- 진행 ----------
export function fenceEta(r) {
  if (r.stage !== 'horse' || r.fence >= FENCES.length) return null;
  return (FENCES[r.fence] - r.s) / Math.max(1.5, r.v);
}

function enter(race, r, stage, ev) {
  if (r.stage === 'swim' || r.stage === 'horse' || r.stage === 'run') r.split[r.stage] = race.t - r.stageStart;
  r.stage = stage;
  r.stageT = 0;
  r.stageStart = race.t;
  ev.push({ type: 'stage', slot: r.slot, stage });
}

export function step(race, dt) {
  const ev = race.events = [];
  if (race.over) return ev;
  race.t += dt;
  if (race.t < 0) return ev;
  let lead = 0;
  for (const r of race.racers.values()) lead = Math.max(lead, r.s);
  for (const r of race.racers.values()) {
    if (r.stage === 'done') { r.v = Math.max(0, r.v - 3 * dt); continue; }
    if (r.auto) botStep(race, r);
    r.stageT += dt;
    // 뒤처진 만큼 살짝 밀어 줍니다(최대 +16%). 수영은 같은 거리라도 훨씬 오래 걸려서 짧은 차이에도 붙습니다
    const band = 1 + 0.16 * (r.stage === 'swim' ? clamp((lead - r.s - 4) / 22, 0, 1) : clamp((lead - r.s - 10) / 60, 0, 1));
    if (r.stage === 'swim') {
      r.v *= Math.exp(-(0.8 - 0.25 * r.glide) * dt);
      const paddling = race.t - r.lastStroke < 2.2;
      r.power *= Math.exp(-0.8 * dt);
      r.s += (r.v + (paddling ? 0.7 : 0)) * band * dt;
      if (r.s >= S_SWIM_END) { r.s = S_SWIM_END; r.v = 0; enter(race, r, 't1', ev); }
    } else if (r.stage === 't1') {
      if (r.stageT >= TRANS.t1) { r.v = 2.5; r.drive = 0.15; enter(race, r, 'horse', ev); }
    } else if (r.stage === 'horse') {
      const both = r.holdL && r.holdR;
      if (race.t - r.lastPump > 0.95) r.drive *= Math.exp(-0.6 * dt);
      if (!both) r.drive *= Math.exp(-0.9 * dt);
      if (race.t - r.lastPump > 0.8) r.stam = Math.min(1, r.stam + 0.06 * dt);
      else if (r.beatQ > 0.5) r.stam = Math.min(1, r.stam + 0.02 * dt);
      const tired = 0.55 + 0.45 * clamp(r.stam / 0.45, 0, 1);
      let target = 2.4 + 6.9 * r.drive * tired;
      if (!both) target *= 0.8;
      if (r.stumble > 0) { r.stumble -= dt; target = 1.6; }
      r.v += (target - r.v) * (1 - Math.exp(-(r.stumble > 0 ? 6 : 1.3) * dt));
      // 한쪽만 잡으면 잡은 쪽으로 쏠림(왼손 = -1)
      const pull = r.holdL && !r.holdR ? -1 : r.holdR && !r.holdL ? 1 : 0;
      r.lat += (pull * 1 - r.lat) * (1 - Math.exp(-(pull ? 0.9 : 1.6) * dt));
      r.s += r.v * band * dt;
      if (r.jumping >= 0) { r.jumping += dt; if (r.jumping > 0.85) r.jumping = -1; }
      // 울타리: 0.9초 안쪽에서 들어 올렸으면 넘음. 늦게 온 신호는 0.2초까지 봐 줌
      if (r.fence < FENCES.length) {
        const f = FENCES[r.fence];
        const armed = race.t - r.jumpAt < 0.95;
        if (r.jumping < 0 && armed && f - r.s < Math.max(2.2, r.v * 0.36) && f - r.s > -r.v * 0.2) {
          r.jumping = 0; r.fenceHold = -1; r.fence++; r.fenceClean++; r.jumpAt = -9;
          r.v = Math.min(9.6, r.v + 0.5);
          ev.push({ type: 'jump', slot: r.slot });
        } else if (r.s >= f) {
          if (r.fenceHold < 0) r.fenceHold = race.t;
          else if (race.t - r.fenceHold > 0.2) {
            r.fenceHold = -1; r.fence++; r.stumble = 1.1; r.jumping = 0; r.drive *= 0.7;
            ev.push({ type: 'trip', slot: r.slot });
          }
        }
      }
      if (r.s >= S_HORSE_END) { r.s = S_HORSE_END; r.jumping = -1; r.stumble = 0; r.lat = 0; enter(race, r, 't2', ev); }
    } else if (r.stage === 't2') {
      r.v = 0;
      if (r.stageT >= TRANS.t2) { r.v = 1; enter(race, r, 'run', ev); }
    } else if (r.stage === 'run') {
      r.v *= Math.exp(-1.2 * dt);
      if (r.v > 4) r.breath = Math.max(0, r.breath - (r.v - 4) * 0.024 * dt);
      else r.breath = Math.min(1, r.breath + 0.035 * dt);
      r.s += (r.v + (race.t - r.lastTap < 1.5 ? 0.9 : 0)) * band * dt;
      if (r.s >= COURSE) {
        r.s = COURSE;
        r.split.run = race.t - r.stageStart;
        r.stage = 'done'; r.finish = race.t;
        if (race.firstFinish == null) race.firstFinish = race.t;
        r.rank = [...race.racers.values()].filter((q) => q.finish != null).length;
        ev.push({ type: 'finish', slot: r.slot, rank: r.rank });
      }
    }
  }
  const all = [...race.racers.values()];
  const humans = all.filter((r) => !r.cpu);
  const allDone = all.every((r) => r.stage === 'done');
  // 사람이 다 들어오면 CPU 는 오래 기다리지 않음
  const humansDone = humans.length > 0 && humans.every((r) => r.stage === 'done');
  if (humansDone && race.humansDoneAt == null) race.humansDoneAt = race.t;
  if (allDone || race.t >= LIMIT || (race.firstFinish != null && race.t - race.firstFinish >= AFTER_FIRST)
    || (race.humansDoneAt != null && race.t - race.humansDoneAt > 6)) {
    race.over = true;
    ev.push({ type: 'over' });
  }
  return ev;
}

// 순위: 들어온 순서, 그다음 멀리 간 순서
export function standings(race) {
  return [...race.racers.values()].sort((a, b) => (a.finish != null && b.finish != null ? a.finish - b.finish
    : a.finish != null ? -1 : b.finish != null ? 1 : b.s - a.s || a.slot - b.slot));
}

// ---------- CPU·시험용 손 ----------
export const PROFILES = {
  weak: { amp: 9, sgap: 0.9, sj: 0.3, pgap: 0.58, pj: 0.2, pamp: 8, jump: 0.3, rate: 4.6, alt: 0.75 },
  average: { amp: 13.5, sgap: 0.8, sj: 0.12, pgap: 0.55, pj: 0.14, pamp: 11, jump: 0.7, rate: 6.4, alt: 0.95 },
  strong: { amp: 21, sgap: 0.7, sj: 0.05, pgap: 0.55, pj: 0.04, pamp: 14, jump: 1, rate: 9.2, alt: 1 }
};
export function cpuProfile(rng) {
  const k = rng(); // 0.0 약함 ~ 1.0 평균보다 조금 잘함
  const mix = (a, b) => a + (b - a) * k;
  const half = (p, q) => Object.fromEntries(Object.keys(p).map((key) => [key, (p[key] + q[key]) / 2]));
  // 약함과 평균 사이 ~ 평균과 강함 사이
  const A = half(PROFILES.weak, PROFILES.average), B = half(PROFILES.average, PROFILES.strong);
  return Object.fromEntries(Object.keys(A).map((key) => [key, mix(A[key], B[key])]));
}
function botStep(race, r) {
  const P = r.profile || PROFILES.average;
  const rnd = () => r.rng() * 2 - 1;
  if (r.stage === 'horse') {
    r.holdL = r.holdR = true;
    const eta = fenceEta(r);
    if (eta != null && eta < 0.6 && r.botFence !== r.fence) {
      r.botFence = r.fence;
      if (r.rng() < P.jump) lift(race, r);
    }
  }
  if (race.t < r.next) return;
  if (r.stage === 'swim') {
    const g = P.sgap * (1 + rnd() * P.sj);
    stroke(race, r, P.amp * (1 + rnd() * 0.12), g);
    r.next = race.t + g;
  } else if (r.stage === 'horse') {
    const g = P.pgap + rnd() * P.pj;
    pump(race, r, P.pamp, g);
    r.next = race.t + g;
  } else if (r.stage === 'run') {
    const foot = r.rng() < P.alt ? 1 - Math.max(0, r.lastFoot) : Math.max(0, r.lastFoot);
    tap(race, r, foot);
    // 숨이 차면 조금 쉬었다가 마지막에 다시 몰아칩니다
    const pace = r.breath < 0.25 && r.s < COURSE - 50 ? 0.75 : 1;
    r.next = race.t + (1 / (P.rate * pace)) * (1 + rnd() * 0.15);
  }
}

export function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
