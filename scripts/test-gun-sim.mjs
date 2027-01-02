// 좀비 건 균형 시뮬레이션: 크롬 없이 게임과 같은 규칙(public/gun/scale.mjs)으로 판을 돌립니다. 조준만 확률로 흉내 냅니다.
// 사용: node scripts/test-gun-sim.mjs [판수] [skill] [--idle]   → 난이도·인원별 승률과 끝난 웨이브 표
import * as R from '../public/gun/scale.mjs';

const DT = 0.05;

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 한 판. skills: 사람마다 실력 이름(null = 가만히 있는 사람). rules: 다른 규칙 묶음(비교용) */
export function playGame({ diff, skills, seed = 1, rules = R }) {
  const rand = seeded(seed);
  const n = skills.length;
  const D = rules.DIFF[diff];
  const S = rules.scaleFor(n);
  // 팀마다 손이 풀린 정도가 다릅니다.
  // 1.1: 게임 안의 봇(크롬에서 실제로 돌린 판)이 같은 설정의 시뮬레이션보다 그만큼 잘해서 맞춘 보정값
  const form = 1.1 * (0.82 + rand() * 0.36);
  const P = skills.map((s, i) => {
    const sk = s ? R.BOT_SKILL[s] : null;
    const own = form; // 팀 실력 차이만(사람마다 흔들면 인원이 많을수록 평균이 나 버려 비교가 안 됨)
    return { i, sk, hp: R.MAX_HP, down: false, ammo: R.MAG, busy: rand(), target: null, hit: sk ? Math.min(0.95, sk.hit * own) : 0, lastHurt: undefined };
  });
  let t = 0;
  let curStop = 0;
  let zid = 0;
  let zs = [];
  const bite = (kind) => {
    const alive = P.filter((p) => !p.down);
    if (!alive.length) return;
    const count = kind === 'brute' ? S.bruteHits : 1;
    for (const p of R.pickBiteTargets(alive, count, rand)) hurt(p, rules.damageOf(kind, n, diff, curStop));
  };
  const hurt = (p, dmg) => {
    if (p.down) return;
    p.lastHurt = t;
    p.hp -= dmg;
    if (p.hp <= 0) {
      p.hp = 0;
      p.down = true;
    }
  };
  const spawn = (kind, stopIdx) => {
    const st = rules.zombieStats(kind, n, diff, stopIdx, false, rand);
    const dist = kind === 'boss' ? 30 : R.SPAWN_NEAR + rand() * (R.SPAWN_FAR - R.SPAWN_NEAR);
    zs.push({ id: ++zid, kind, dist, ...st, maxHp: st.hp, atkT: rand() * 0.3, biteDone: false, stagger: 0, phase: 0, cool: 3, chargeT: 0, charge: 0, coreDmg: 0, stunned: 0 });
  };
  const hist = [];
  for (let stop = 0; stop < rules.STOPS.length; stop++) {
    const st = rules.STOPS[stop];
    curStop = stop;
    const travel = 2.2 + (stop ? 1.8 : 0);
    t += travel;
    for (const p of P) p.busy = Math.max(0, p.busy - travel);
    zs = [];
    const w = rules.makeWave(stop, n, diff, t, rand);
    let crate = st.crate;
    const t0 = t;
    for (;;) {
      t += DT;
      if (t - t0 > 600) return { win: false, wave: stop + 1, t, why: 'stall', hist };
      const kind = rules.stepSpawn(w, t, zs.length, rand);
      if (kind) spawn(kind, stop);
      const boss = zs.find((z) => z.kind === 'boss');
      if (st.boss && boss && t >= w.nextAdd && zs.length < S.addsCap) {
        w.nextAdd = t + D.adds * S.addsEvery;
        for (const k of rules.bossAdds(n, false, zs.length)) spawn(k, stop);
      }
      let biters = 0;
      for (const z of zs) {
        z.stagger = Math.max(0, z.stagger - DT);
        z.stunned = Math.max(0, z.stunned - DT);
        if (z.dist > z.stop) {
          if (z.stagger <= 0 && z.stunned <= 0) z.dist -= z.speed * DT;
        } else if (z.kind === 'boss') {
          const ev = rules.stepBoss(z, DT, n, diff);
          if (ev === 'slam') for (const p of P) hurt(p, rules.damageOf('boss', n, diff));
          if (ev === 'phase') for (const k of rules.bossAdds(n, true, zs.length)) spawn(k, stop);
        } else if (z.stagger <= 0 && biters++ < (S.biters ?? 99) && rules.stepAttack(z, DT, z.biteEvery)) bite(z.kind);
      }
      // 쏘기
      for (const p of P) {
        if (p.down || !p.sk) continue;
        p.busy -= DT;
        if (p.busy > 0) continue;
        if (p.ammo <= 0) {
          p.ammo = R.MAG;
          p.busy = (D.auto ? 0 : p.sk.notice) + D.reload / 1000; // auto: 비교용 예전 규칙(저절로 장전)
          continue;
        }
        if (crate && zs.length < 4) {
          crate = false;
          p.hp = Math.min(R.MAX_HP, p.hp + D.heal);
          p.ammo -= 1;
          p.busy = p.sk.swap + p.sk.cadence;
          continue;
        }
        if (!p.target || p.target.hp <= 0) {
          if (!zs.length) {
            if (p.ammo < R.MAG - 4) {
              p.ammo = R.MAG;
              p.busy = 0.3 + D.reload / 1000;
            }
            continue;
          }
          // 가까운 것부터 몇 마리 중 하나(사람이 많으면 더 넓게 나눠 잡음)
          const sorted = zs.slice().sort((a, b) => a.dist - b.dist);
          p.target = sorted[Math.floor(rand() * Math.min(2 + n, sorted.length))];
          p.busy = p.sk.swap * (0.6 + rand() * 0.8);
          continue;
        }
        let z = p.target;
        p.ammo -= 1;
        p.busy = (p.sk.cadence * (0.7 + rand() * 0.6)) / form;
        const far = z.kind === 'boss' ? 0 : Math.max(0, z.dist - 9) * 0.012;
        if (rand() >= Math.min(0.97, p.hit + R.AIM_HELP[diff] * S.aim) - far) continue;
        // 앞을 막은 좀비가 대신 맞는 일
        if (z.kind !== 'boss' && zs.length > 1 && rand() < 0.35) z = zs.reduce((m, o) => (o.kind !== 'boss' && o.dist < m.dist ? o : m), z);
        const head = rand() < p.sk.head;
        const core = z.kind === 'boss' && z.chargeT > 0 && rand() < 0.45 + p.sk.head;
        const dmg = core ? R.DMG_CORE : head ? R.STATS[z.kind].head : R.STATS[z.kind].body;
        z.hp -= dmg;
        if (core) z.coreDmg += dmg;
        // 실제 사격과 같이 걷는 동안만 경직됩니다. 이미 시작한 공격은 끊기지 않습니다.
        if (z.dist > z.stop && z.kind !== 'boss') z.stagger = Math.max(z.stagger, head ? 0.45 : 0.22);
        if (z.hp <= 0) {
          zs = zs.filter((o) => o !== z);
          if (z.kind === 'boss') {
            zs = [];
            w.queue.length = 0;
          }
        }
      }
      if (P.every((p) => p.down)) return { win: false, wave: stop + 1, t, hist };
      if (!w.queue.length && !zs.length) break;
    }
    // 웨이브가 끝난 순간의 팀 상태(체력 평균·쓰러진 비율)
    hist.push({ hp: P.reduce((a, p) => a + p.hp, 0) / n, down: P.filter((p) => p.down).length / n });
    for (const p of P) {
      if (p.down) {
        p.down = false;
        p.hp = Math.round(D.revive * S.revive);
      } else p.hp = Math.min(R.MAX_HP, p.hp + D.rest);
    }
    t += 2;
  }
  return { win: true, wave: rules.STOPS.length, t, hist };
}

export function measure({ diff, n, skill = 'average', games = 200, idle = 0, rules = R, seed = 1 }) {
  let wins = 0;
  let wave = 0;
  let secs = 0;
  for (let g = 0; g < games; g++) {
    const skills = Array.from({ length: n }, (_, i) => (i < idle ? null : skill));
    const r = playGame({ diff, skills, seed: seed * 100003 + g * 7919 + n, rules });
    wins += r.win ? 1 : 0;
    wave += r.win ? rules.STOPS.length : r.wave;
    secs += r.t;
  }
  return { win: wins / games, wave: wave / games, min: secs / games / 60 };
}

export function table(rules = R, { games = 200, skill = 'average', ns = [1, 2, 4, 6, 10], idle = 0 } = {}) {
  const rows = [];
  for (const diff of ['easy', 'normal', 'hard']) {
    rows.push(`${diff.padEnd(7)} ${ns.map((n) => {
      const r = measure({ diff, n, skill, games, rules, idle });
      return `${n}p ${String(Math.round(r.win * 100)).padStart(3)}% w${r.wave.toFixed(1)} ${r.min.toFixed(1)}m`;
    }).join(' | ')}`);
  }
  return rows.join('\n');
}

if (process.argv[1] && process.argv[1].endsWith('test-gun-sim.mjs')) {
  const games = Number(process.argv[2]) || 200;
  const skill = process.argv[3] || 'average';
  const rulesArg = process.env.RULES ? await import(process.env.RULES) : R;
  console.log(`skill=${skill} games=${games}`);
  console.log(table(rulesArg, { games, skill }));
}
