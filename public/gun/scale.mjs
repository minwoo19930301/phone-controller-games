// 좀비 건 아케이드 규칙: 난이도·인원에 따른 값, 웨이브 편성, 좀비·보스의 움직임 규칙, 봇 실력.
// DOM·three.js 를 쓰지 않아 큰 화면(game.js)과 node 균형 시뮬레이션(scripts/test-gun-sim.mjs)이 같은 코드를 씁니다.
// 원칙: 인원이 늘면 한 사람 몫이 늘어납니다(마릿수·체력·속도·무는 빠르기·특수 좀비·보스 단계).
export const MAX_N = 10;
export const MAX_HP = 100;
export const MAG = 12; // 탄창
export const DMG_CORE = 55;
export const SPAWN_NEAR = 12; // 새 좀비가 나오는 거리(카메라 앞 m)
export const SPAWN_FAR = 21;
export const MAX_ALIVE = 40; // 화면이 60fps 로 그릴 수 있는 수. 넘치는 몫은 대기열과 체력으로 갑니다
export const BREATH_S = 3.2; // 몰아치기 사이 숨 돌리는 시간
export const BREATH_MAX_WAIT_S = 7; // 앞 무리를 못 치워도 이만큼 지나면 다음 무리
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const between = (rand, a, b) => a + rand() * (b - a);

// 종류별 기본값(모양은 zombie.js). bite: 무는 간격(초)
export const STATS = {
  walker: { hp: 60, speed: [0.9, 1.5], dmg: 10, bite: 1.35, body: 20, head: 60 },
  runner: { hp: 40, speed: [2.8, 3.8], dmg: 8, bite: 1.0, body: 20, head: 60 },
  brute: { hp: 300, speed: [0.7, 0.95], dmg: 22, bite: 1.9, body: 12, head: 40 },
  boss: { hp: 1600, speed: [1.3, 1.3], dmg: 18, bite: 6, body: 9, head: 34 }
};

// 멈춰 서는 곳(웨이브). 마릿수는 혼자 할 때 기준이고 인원·난이도에 따라 늘어납니다. surges: 몰아치는 무리 수
export const STOPS = [
  { z: -12, x: 0, stage: 0, surges: 1, wave: { walker: 6 } },
  { z: -30, x: -1.0, stage: 0, surges: 2, wave: { walker: 6, runner: 2 } },
  { z: -50, x: 1.0, stage: 0, surges: 2, wave: { walker: 6, runner: 2, brute: 1 }, crate: true },
  { z: -74, x: 0, stage: 0, surges: 2, wave: { walker: 10, runner: 5 } },
  { z: -102, x: 0, stage: 1, surges: 2, wave: { walker: 10, runner: 6, brute: 1 } },
  { z: -122, x: -1.2, stage: 1, surges: 3, wave: { walker: 9, runner: 6, brute: 2 }, crate: true },
  { z: -142, x: 1.2, stage: 1, wave: { walker: 8, runner: 4, brute: 1 }, surges: 3 },
  { z: -170, x: 0, stage: 2, surges: 3, wave: { walker: 8, runner: 5, brute: 2 }, crate: true },
  { z: -196, x: 0, stage: 2, surges: 1, boss: true, wave: { walker: 4, runner: 2 } }
];

// 난이도. speed·count·hp: 좀비 속도·마릿수·체력 배율, bite: 무는 간격 배율(클수록 느리게)
//   interval: 나오는 간격 배율, maxK: 한꺼번에 나오는 마릿수 배율, hitbox: 맞는 범위를 넓히는 비율
//   pack: 무리 선발대의 기본 마릿수, size·mobHp: 실전에서 걷거나 뛰는 좀비의 크기와 웨이브별 체력 배율
//   magnet·pull: 조준 자석 거리·세기, snap: 빗나가도 이 거리 안이면 맞힘, reload: 장전 시간(ms)
//   revive: 부활 체력, heal: 구급상자 회복, rest: 웨이브를 넘기면 회복
//   bossHp·slam·coreNeed: 보스 체력·내려치기 피해(고정값)·공격을 끊는 코어 피해 배율, charge: 힘 모으는 시간(초), coreR: 코어 판정, adds: 졸개 간격(초)
//   dmg: 한 번 물 때의 피해 배율(인원과 무관하게 같은 아픔)
//   load: 인원(1~10명)별 압박. 웨이브 마릿수에 그대로, 좀비·보스 체력과 한꺼번에 나오는 수에 제곱근으로 곱합니다.
//     인원별 부담은 scripts/test-gun-sim.mjs 에서 각 난이도의 진행 웨이브와 승률로 점검합니다.
export const DIFF = {
  easy: {
    speed: 0.85, count: 0.66, hp: 0.7, bite: 1.65, interval: 1, maxK: 0.90, hitbox: 0.4, magnet: 0.15, pull: 0.62, snap: 0.095,
    pack: 2, size: 0.94, mobHp: [1.01, 1.02, 1.03, 1.04],
    reload: 500, revive: 70, heal: 45, rest: 8, bossHp: 0.52, slam: 8, coreNeed: 0.45, charge: 3.4, coreR: 0.26, adds: 12,
    dmg: 0.6, load: [1.115, 1.425, 1.45, 1.48, 1.425, 1.38, 1.36, 1.37, 1.38, 1.39]
  },
  normal: {
    speed: 1, count: 1.05, hp: 0.85, bite: 1.4, interval: 0.71, maxK: 1.25, hitbox: 0.24, magnet: 0.095, pull: 0.42, snap: 0.06,
    pack: 3, size: 0.86, mobHp: [1.06, 1.09, 1.12, 1.15],
    reload: 700, revive: 60, heal: 40, rest: 6, bossHp: 0.65, slam: 10, coreNeed: 0.65, charge: 2.8, coreR: 0.22, adds: 10,
    dmg: 0.7, load: [0.776, 0.9, 0.92, 0.95, 0.93, 0.91, 0.90, 0.91, 0.92, 0.93]
  },
  hard: {
    speed: 1.1, count: 1.22, hp: 1, bite: 1.15, interval: 0.57, maxK: 1.45, hitbox: 0.08, magnet: 0, pull: 0, snap: 0,
    pack: 3, size: 0.8, mobHp: [1.06, 1.12, 1.17, 1.22],
    reload: 1200, revive: 45, heal: 30, rest: 4, bossHp: 0.65, slam: 13, coreNeed: 1, charge: 2.0, coreR: 0.16, adds: 8,
    dmg: 0.8, load: [0.87, 0.91, 0.92, 0.93, 0.915, 0.905, 0.9, 0.905, 0.91, 0.915]
  }
};

/**
 * n명 판의 값.
 *  k: 웨이브 마릿수 배율, max: 한꺼번에 나와 있는 최대 마릿수(화면이 60fps 로 그릴 수 있게 40 까지), interval: 나오는 간격(초)
 *  hp: 일반 좀비 체력 배율, speed: 속도 배율, biteK: 무는 간격 배율, runnerShare: 걷는 좀비 중 달리는 좀비로 바뀌는 비율
 *  extraBrute: 덩치가 나오는 웨이브에 더해지는 덩치 수, bossHp, coreNeed, phases: 보스가 분노하는 횟수
 *  addsEvery: 보스전 졸개 간격 배율, addsPer: 한 번에 나오는 졸개, addsCap: 졸개가 더 안 나오는 살아 있는 수
 *  aim: 조준 보조 배율, revive: 부활 체력 배율, bruteHits: 덩치 한 번에 맞는 사람 수
 */
export function scaleFor(players) {
  const n = clamp(Math.round(Number(players) || 1), 1, MAX_N);
  const m = n - 1;
  return {
    n,
    k: 1 + 0.8 * m,
    max: clamp(Math.round(7 + 3.7 * m), 7, 40),
    interval: Math.max(0.14, 1 / (1 + 0.75 * m)),
    hp: 1 + 0.42 * (1 - Math.exp(-m / 2.5)), // 둘셋만 모여도 바로 단단해지고, 큰 무리에서는 마릿수가 맡습니다
    speed: 1 + 0.026 * m,
    biteK: 1 / (1 + 0.035 * m),
    runnerShare: Math.min(0.3, 0.033 * m),
    extraBrute: Math.floor(m / 2),
    // 1~2명은 장전 중 공격을 대신해 줄 동료가 부족하고, 셋부터는 집중 사격이 가능하다.
    bossHp: 1050 + 1140 * m + 220 * Math.max(0, m - 1),
    coreNeed: 130 + 68 * m,
    phases: 1 + Math.floor(m / 4),
    addsEvery: 1 / (1 + 0.12 * m),
    addsPer: 2 + Math.floor(m / 2),
    addsCap: Math.min(36, 9 + 3 * m),
    aim: Math.max(0.4, 1 - 0.07 * m),
    revive: n >= 6 ? 0.8 : 1,
    bruteHits: n >= 6 ? 2 : 1,
    biters: 1 + Math.ceil(n * 0.55) // 한꺼번에 팔을 휘두를 수 있는 좀비 수(나머지는 뒤에서 밀고 기다림)
  };
}

const loadOf = (n, diff) => (DIFF[diff] || DIFF.easy).load[scaleFor(n).n - 1];

/** 웨이브 편성: 나올 순서대로. '|' 는 숨 돌리는 자리(몰아치기 사이). */
export function buildQueue(stopIdx, n, diff, rand = Math.random) {
  const st = STOPS[stopIdx];
  const S = scaleFor(n);
  const D = DIFF[diff] || DIFF.easy;
  const many = D.count * loadOf(n, diff);
  const list = [];
  for (const [kind, c] of Object.entries(st.wave)) {
    let cnt = st.boss ? c : Math.max(1, Math.round(c * S.k * many));
    if (stopIdx === 0 && kind === 'walker') cnt += D.pack;
    // 혼자 장전할 때는 덩치를 두 번 연달아 상대하지 않아도 되게 한 웨이브에 한 마리만 둡니다.
    if (kind === 'brute' && !st.boss) cnt = S.n === 1 ? 1 : Math.max(1, Math.round(c * (0.5 + 0.5 * S.k) * many)) + S.extraBrute;
    for (let j = 0; j < cnt; j++) list.push(kind === 'walker' && rand() < S.runnerShare ? 'runner' : kind);
  }
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  // 덩치는 뒤 무리에
  const early = list.filter((k) => k !== 'brute');
  const brutes = list.filter((k) => k === 'brute');
  for (const b of brutes) early.splice(Math.floor(early.length * (0.4 + 0.6 * rand())), 0, b);
  const surges = st.surges || 1;
  const out = [];
  // 뒤로 갈수록 큰 무리
  const total = (surges * (surges + 1)) / 2 + surges;
  let from = 0;
  for (let s = 1; s <= surges; s++) {
    const to = s === surges ? early.length : from + Math.round((early.length * (s + 1)) / total);
    out.push(...early.slice(from, to));
    if (s < surges) out.push('|');
    from = to;
  }
  if (st.boss) out.unshift('boss');
  return out;
}

export function makeWave(stopIdx, n, diff, now, rand = Math.random) {
  const S = scaleFor(n);
  const D = DIFF[diff] || DIFF.easy;
  const queue = buildQueue(stopIdx, n, diff, rand);
  const pack = STOPS[stopIdx].boss ? 0 : D.pack + Math.floor(S.n / 2);
  return {
    queue,
    pack, packLeft: pack,
    nextSpawn: now + 0.4,
    breathFrom: null,
    max: clamp(Math.round(S.max * D.maxK * Math.sqrt(loadOf(n, diff))), 5, MAX_ALIVE),
    interval: S.interval * D.interval,
    total: queue.filter((k) => k !== '|').length,
    nextAdd: now + 8
  };
}
export const queued = (w) => (w ? w.queue.reduce((a, k) => a + (k === '|' ? 0 : 1), 0) : 0);

/** 이번 틱에 나올 좀비 종류(없으면 null). alive: 살아 있는 좀비 수 */
export function stepSpawn(w, now, alive, rand = Math.random) {
  if (!w.queue.length) return null;
  if (w.queue[0] === '|') {
    // 앞 무리를 대부분 치웠거나 오래 끌면 숨 돌리기를 시작
    if (w.breathFrom == null) w.breathFrom = now;
    if (alive <= w.max * 0.25 || now - w.breathFrom >= BREATH_MAX_WAIT_S) {
      w.queue.shift();
      w.breathFrom = null;
      w.nextSpawn = now + BREATH_S;
      w.packLeft = w.pack;
    }
    return null;
  }
  if (now < w.nextSpawn || alive >= w.max) return null;
  // 무리마다 처음 몇 마리가 먼저 쏟아지고 나머지가 뒤따릅니다. 한 틱에 한 마리만 만듭니다.
  if (w.packLeft > 0) w.packLeft--;
  const interval = w.packLeft > 0 ? Math.min(0.14, w.interval * 0.45) : w.interval;
  w.nextSpawn = now + interval * between(rand, 0.6, 1.3);
  return w.queue.shift();
}

/** 좀비 하나의 값. practice: 대기실 연습 좀비(인원·난이도 마릿수와 무관) */
export function zombieStats(kind, n, diff, stopIdx, practice = false, rand = Math.random) {
  const S = scaleFor(n);
  const D = DIFF[diff] || DIFF.easy;
  const base = STATS[kind];
  const tough = practice ? 1 : Math.sqrt(loadOf(n, diff));
  const mob = !practice && (kind === 'walker' || kind === 'runner');
  const hpBase = kind === 'boss' ? S.bossHp * D.bossHp : base.hp * D.hp * (practice ? 1 : S.hp);
  // 4웨이브까지 체력이 점점 오릅니다. 먼저 파고드는 러너는 정확한 머리 한 발로 막을 수 있습니다.
  const bonus = mob ? D.mobHp[clamp(stopIdx, 0, D.mobHp.length - 1)] : 1;
  const hp = Math.round(hpBase * tough * bonus);
  const boost = kind === 'boss' ? D.speed : (1 + 0.035 * Math.max(0, stopIdx)) * D.speed * (practice ? 1 : S.speed);
  const stop = kind === 'boss' ? 11 : kind === 'brute' ? 2.6 + rand() : 1.7 + rand() * 1.5;
  return {
    hp: kind === 'runner' ? Math.min(hp, base.head) : hp,
    size: mob ? D.size : 1,
    speed: between(rand, base.speed[0], base.speed[1]) * boost,
    stop,
    biteEvery: base.bite * D.bite * S.biteK
  };
}

// 웨이브별 물기 세기(뒤로 갈수록 조금씩 셈)와 한 번 물 때의 상한. 위험은 주로 마릿수·속도·간격에서 옵니다.
export const BITE_RAMP = [0.8, 0.9, 1, 1.05, 1.1, 1.15, 1.2, 1.25, 1.3];
export const BITE_CAP = { walker: 22, runner: 18, brute: 40 };
/** 좀비가 주는 피해(난이도 × 웨이브) */
export function damageOf(kind, n, diff, stopIdx = 0) {
  const D = DIFF[diff] || DIFF.easy;
  const S = scaleFor(n);
  return kind === 'boss' ? D.slam : Math.min(BITE_CAP[kind], STATS[kind].dmg * D.dmg * (BITE_RAMP[stopIdx] ?? 1)); // 소수 그대로(화면은 올림)
}

export const BITE_POINT = 0.55;
/** 붙어서 무는 좀비의 팔 휘두르기. 이번 틱에 물면 true */
export function stepAttack(zb, dt, biteEvery) {
  zb.atkT += dt / biteEvery;
  let bit = false;
  if (zb.atkT >= BITE_POINT && !zb.biteDone) {
    zb.biteDone = true;
    bit = true;
  }
  if (zb.atkT >= 1) {
    zb.atkT = 0;
    zb.biteDone = false;
  }
  return bit;
}

/**
 * 보스 한 틱. zb: { hp, maxHp, phase, cool, chargeT, charge, coreDmg, stunned }
 * 돌려주는 값: null | 'phase'(분노: 졸개 몰림) | 'charge'(힘 모으기 시작) | 'blocked'(코어로 끊음) | 'slam'(모두 맞음)
 */
export function stepBoss(zb, dt, n, diff) {
  const S = scaleFor(n);
  const D = DIFF[diff] || DIFF.easy;
  const done = zb.phase || 0;
  if (done < S.phases && zb.hp <= zb.maxHp * (1 - (done + 1) / (S.phases + 1))) {
    zb.phase = done + 1;
    zb.cool = Math.min(zb.cool, 1.2);
    return 'phase';
  }
  if (zb.stunned > 0) {
    zb.charge = 0;
    return null;
  }
  const chargeFor = D.charge * Math.pow(0.9, zb.phase || 0);
  if (zb.chargeT <= 0) {
    zb.cool -= dt;
    zb.charge = Math.max(0, zb.charge - dt * 2);
    if (zb.cool <= 0) {
      zb.chargeT = chargeFor;
      zb.coreDmg = 0;
      return 'charge';
    }
    return null;
  }
  zb.chargeT -= dt;
  zb.charge = clamp(1 - zb.chargeT / chargeFor, 0, 1);
  if (zb.coreDmg >= Math.round(S.coreNeed * D.coreNeed)) {
    zb.chargeT = 0;
    zb.charge = 0;
    zb.cool = 2.5;
    zb.stunned = 2.4;
    return 'blocked';
  }
  if (zb.chargeT <= 0) {
    zb.chargeT = 0;
    zb.charge = 0;
    zb.cool = 4.2 - 0.6 * (zb.phase || 0);
    return 'slam';
  }
  return null;
}

/** 보스도 생존 수에 포함합니다. 분노 시에는 평소 졸개 한도를 넘을 수 있지만 화면 상한은 지킵니다. */
export function bossAdds(n, burst = false, alive = 0) {
  const S = scaleFor(n);
  const room = Math.max(0, (burst ? MAX_ALIVE : S.addsCap) - alive);
  const count = Math.min(room, S.addsPer + (burst ? 2 : 0));
  return Array.from({ length: count }, (_, i) => (i % 2 ? 'runner' : 'walker'));
}

// 봇 실력(?bots=N&skill=…, 시뮬레이션과 같음). cadence: 쏘는 간격(초), hit: 맞힐 확률, head: 맞힌 것 중 머리·코어 비율,
// swap: 다음 과녁으로 옮기는 시간(초), notice: 빈 총을 알아채고 장전 동작을 하기까지(초)
// 조준 보조가 봇의 맞힐 확률에 더해 주는 몫(난이도별, 인원이 많으면 aim 배율만큼 줄어듦)
export const AIM_HELP = { easy: 0.115, normal: 0.055, hard: 0 };
export const BOT_SKILL = {
  poor: { cadence: 0.49, hit: 0.54, head: 0.16, swap: 0.62, notice: 1.25 },
  average: { cadence: 0.42, hit: 0.62, head: 0.22, swap: 0.5, notice: 0.95 },
  good: { cadence: 0.36, hit: 0.7, head: 0.3, swap: 0.42, notice: 0.75 },
  expert: { cadence: 0.235, hit: 0.8, head: 0.4, swap: 0.3, notice: 0.45 }
};

/**
 * 물 사람 고르기: 가장 오래전에 맞은 사람부터(같으면 아무나). 한 사람만 계속 맞거나 누군가 아예 안 맞는 일이 없게 합니다.
 * list: [{ lastHurt }] (lastHurt 가 없으면 아직 안 맞은 사람), count: 몇 명을 물지. 서로 다른 사람을 돌려줍니다.
 */
export function pickBiteTargets(list, count = 1, rand = Math.random) {
  const withKey = list.map((p) => ({ p, k: (Number.isFinite(p.lastHurt) ? p.lastHurt : -1e9) + rand() * 1e-3 }));
  withKey.sort((a, b) => a.k - b.k);
  return withKey.slice(0, Math.max(0, count)).map((x) => x.p);
}

// 경기 중에 들어온 사람은 SPAWN_SAFE_S 초 동안 물리지 않습니다.
export const SPAWN_SAFE_S = 3;
export const biteable = (list, now) => list.filter((p) => now >= (p.safeUntil || 0));
