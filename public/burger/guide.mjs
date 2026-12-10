// 버거 크루 안내(순수 모듈: DOM·three 없음). 큰 화면 안내 화살표(명세 7.4)와 폰 안내 한 줄(명세 8.4)을 sim 상태만 보고 정합니다.
// game.js 와 단위 시험(scripts/test-burger.mjs)이 같이 씁니다. 그래서 초보가 화살표·안내 줄만 따라가도 하루가 굴러가는지 Node 에서 볼 수 있습니다.
import { RING } from './layout.mjs';
import { pm } from './rules.mjs';

export const HINT_HOLD = 1.5; // 폰 안내 한 줄이 바뀌지 않는 최소 시간
export const NUDGE = {
  SHOW: 3, // 한 번 밀어 주면 이만큼 보여 줌
  COOL: 10, // 그 뒤 쉬는 시간
  CASH: 12, // 탁자 돈이 40 × pm(N) 이상으로 이만큼 쌓여 있으면
  REG: 8, // 계산대에 2명 이상 기다리는데 지키는 사람이 없고 랙에 버거가 있으면
  EMPTY_RACK: 6, // 랙이 비었는데 2명 이상 기다리면(버거를 가져와야 함)
  OUT: 10, // 조립대 출구가 꽉 찼는데 랙이 모두 비었으면
  DEAD: 0.5, // 조립대 입구가 모두 찼는데 누가 패티를 들고 있으면
  PAD: 20 // 살 수 있는 발판에 아무도 안 가면
};

export const ringT = (id) => { const r = RING[id]; return r ? { x: r.x, z: r.z, r: r.r } : null; };
const cashierAt = (S, rid) => S.cashiers.some((c) => c.reg === rid);
// 계산대를 지켜서 팔 수 있는 곳: 열렸고, 줄이 있고, 랙에 버거가 있고, 계산원이 없음
const servable = (S, r) => r.open && r.queue.length > 0 && r.rack.length > 0 && !cashierAt(S, r.id);

// 앞선 사람: 가장 낮은 사람 자리, 사람이 없으면 가장 낮은 자리(러너 빼고)
export function leaderOf(S) {
  const crew = S.workers.filter((w) => w.kind !== 'runner')
    .sort((a, b) => (a.kind === 'player' ? 0 : 1) - (b.kind === 'player' ? 0 : 1) || a.slot - b.slot);
  return crew[0] || null;
}

function cheapestPad(S, need) {
  // 혼자·둘: 계산원이 없고 계산원 고용을 살 수 있으면 그것부터(리뷰 2: 가장 싼 운동화로 안내해서 혼자 초보의 첫 고용이 하루 0.63 에야 왔음)
  if (S.n0 <= 2 && !S.cashiers.length && S.owned.carry1) { // 큰 쟁반(첫 구매, 발판을 가르침)은 그대로 먼저
    const c = S.pads.find((p) => p.risingT <= 0 && /^cashier/.test(p.upgrade) && (!need || S.wallet + 1e-6 >= p.price - p.paid));
    if (c) return c;
  }
  let best = null;
  for (const p of S.pads) {
    if (p.risingT > 0) continue;
    const left = p.price - p.paid;
    if (need && S.wallet + 1e-6 < left) continue;
    if (!best || left < best.left) best = { p, left };
  }
  return best ? best.p : null;
}
const fullestOut = (S) => S.islands.filter((i) => i.open).sort((a, b) => b.out.length - a.out.length)[0];
const fullestGrill = (S) => S.grills.filter((g) => g.open).sort((a, b) => b.tray - a.tray)[0];
const roomiestIn = (S) => S.islands.filter((i) => i.open).sort((a, b) => (b.inCap - b.inBin.length) - (a.inCap - a.inBin.length))[0];
const shortestRack = (S) => S.registers.filter((x) => x.open).sort((a, b) => a.rack.length - b.rack.length)[0];

// 든 것에 맞춘 다음 고리(빈손이면 버거가 있으면 조립대 출구, 없으면 그릴)
function byCarry(S, w) {
  const k = w ? w.carry.kind : null;
  if (k === 'patty') return ringT(`${roomiestIn(S).id}in`);
  if (k === 'burger') return ringT(shortestRack(S).id);
  return null;
}
function loopTarget(S) {
  const w = leaderOf(S);
  if (!w) return ringT('G1');
  const c = byCarry(S, w);
  if (c) return c;
  if (S.cash.C1.amount > 0) return ringT('C1');
  if (S.drive.open && S.cash.C2.amount > 0) return ringT('C2');
  const out = fullestOut(S);
  if (out && out.out.length && w.loop & 1) return ringT(`${out.id}out`);
  return ringT(fullestGrill(S).id);
}

// 안내 화살표. target(S, dt) → { x, z, r, pad? } 또는 null. dt 는 sim 시간(초).
export function createArrow() {
  let nudge = null; // { target, until }
  let cooldown = 0;
  const timers = {};
  const hold = (k, cond, dt) => { timers[k] = cond ? (timers[k] || 0) + dt : 0; return timers[k]; };
  return {
    reset() { nudge = null; cooldown = 0; for (const k in timers) timers[k] = 0; },
    target(S, dt) {
      const T = S.tutorial;
      if (!T.done) {
        // 0~2단계(그릴 → 조립대 입구 → 조립대 출구)는 앞선 사람이 든 것을 따라갑니다.
        // 출발 자리에서 그릴로 가는 길에 개점 버거를 집으면 화살표가 바로 카운터로 옮겨 갑니다(예전엔 그릴에 멈춰 있었음).
        if (T.step <= 2) {
          const c = byCarry(S, leaderOf(S));
          if (c) return c;
          return T.step === 2 ? ringT('A1out') : ringT('G1');
        }
        switch (T.step) {
          case 3: {
            // 튜토리얼 손님이 있는 R1. 다만 R1 랙이 비었고 앞선 사람이 버거를 안 들었으면 든 것·버거 있는 곳으로
            const L = leaderOf(S);
            const r1 = S.registers.find((r) => r.id === 'R1');
            if ((L && L.carry.kind === 'burger') || (r1 && r1.rack.length)) return ringT('R1');
            const c = byCarry(S, L);
            if (c) return c;
            const o = fullestOut(S);
            return o && o.out.length ? ringT(`${o.id}out`) : ringT(fullestGrill(S).id);
          }
          // 셋 이상은 첫 결제 뒤 화살표 하나가 모두를 한 고리로 몰아서(리뷰 2: 8명 중 여섯이 C1 고리에 겹침) 돈 줍기와 첫 발판만 가리킴.
          // 각자 다음 할 일은 폰 안내 줄(명세 8.4)이 사람마다 알려 줌
          case 4: return S.cash.C1.amount > 0 ? ringT('C1') : S.n0 >= 3 ? null : loopTarget(S);
          default: {
            const p = cheapestPad(S, true);
            if (p) return { x: p.x, z: p.z, r: 0.75, pad: true };
            return S.n0 >= 3 ? null : loopTarget(S);
          }
        }
      }
      if (S.phase !== 'open') return null;
      const now = S.t;
      if (nudge && now < nudge.until) return nudge.target;
      if (nudge && now >= nudge.until) { nudge = null; cooldown = now + NUDGE.COOL; }
      const n = S.n0;
      const tCash = hold('cash', S.cash.C1.amount >= 40 * pm(n), dt);
      // 계산대 지키기는 랙에 버거가 있을 때만(빈 랙 앞에 서 있으면 아무도 못 받음)
      const regs = S.registers.filter((r) => servable(S, r) && r.queue.length >= 2 && !r.staffed);
      const tReg = hold('reg', regs.length > 0, dt);
      // 랙이 비었는데 손님이 2명 이상 기다림: 버거를 가져와야 함
      const dry = S.registers.filter((r) => r.open && r.rack.length === 0 && r.queue.length >= 2);
      const tDry = hold('dry', dry.length > 0, dt);
      const racksEmpty = S.registers.filter((r) => r.open).every((r) => r.rack.length === 0);
      const fullOut = S.islands.find((i) => i.open && i.out.length >= i.outCap);
      const tOut = hold('out', Boolean(fullOut) && racksEmpty, dt);
      const allIn = S.islands.filter((i) => i.open).every((i) => i.inBin.length >= i.inCap) && S.workers.some((w) => w.carry.kind === 'patty');
      const tDead = hold('dead', allIn, dt);
      const pad = cheapestPad(S, true);
      const near = pad && S.workers.some((w) => Math.hypot(w.x - pad.x, w.z - pad.z) < 2.5);
      const tPad = hold('pad', Boolean(pad) && !near, dt);
      if (now < cooldown) return null;
      let target = null;
      if (tDead > NUDGE.DEAD) {
        // 앞선 사람이 패티를 들었으면 먼저 그릴 쟁반에 되돌려야 버거를 집을 수 있음(명세 2.1). 빈손이면 꽉 찬 출구로
        const L = leaderOf(S);
        if (L && L.carry.kind === 'patty') { const g = S.grills.filter((x) => x.open).sort((a, b) => a.tray - b.tray)[0]; target = ringT(g.id); }
        else target = ringT(`${fullestOut(S).id}out`);
      }
      else if (tReg >= NUDGE.REG) target = ringT(regs[0].id);
      else if (tDry >= NUDGE.EMPTY_RACK) {
        const leader = leaderOf(S);
        if (leader && leader.carry.kind === 'burger') target = ringT(dry[0].id);
        else { const o = fullestOut(S); target = o && o.out.length ? ringT(`${o.id}out`) : ringT(fullestGrill(S).id); }
      } else if (tOut >= NUDGE.OUT) target = ringT(`${fullOut.id}out`);
      else if (tCash >= NUDGE.CASH) target = ringT('C1');
      else if (tPad >= NUDGE.PAD) target = { x: pad.x, z: pad.z, r: 0.75, pad: true };
      if (target) { nudge = { target, until: now + NUDGE.SHOW }; for (const k in timers) timers[k] = 0; }
      return target;
    }
  };
}

// 폰 안내 한 줄(명세 8.4, 위에서부터 먼저 맞는 줄). wrongAt: slot → { at, kind } (game.js 가 wrong 사건으로 채움)
export function hintFor(S, w, wrongAt) {
  const k = w.carry.kind;
  const n = w.carry.owners.length;
  const openIsl = S.islands.filter((i) => i.open);
  const wr = wrongAt && wrongAt.get(w.slot);
  if (w.auto) return [1, '자동으로 일하는 중이에요'];
  if (wr && S.t - wr.at < 1.5) return [2, wr.kind === 'patty' ? '패티부터 내려요' : '버거부터 내려요'];
  if (k === 'patty' && openIsl.every((i) => i.inBin.length >= i.inCap)) return [3, '조립대가 가득 찼어요'];
  if (n > 0 && n >= w.cap) return [4, '가득 찼어요'];
  if (S.phase !== 'open') return [5, '곧 문을 닫아요'];
  if (!k && !(w.loop & 1)) return [6, '그릴로 가서 패티를 받아요'];
  if (k === 'patty') return [7, '조립대에 패티를 내려요'];
  if (k === 'burger') {
    const car = S.drive.open && S.drive.cars.find((c) => c.stop === 0 && c.state === 'wait' && c.got < c.order);
    return [8, car && S.drive.shelf.length < car.order - car.got ? '드라이브 스루로 가져가요' : '카운터로 가져가요'];
  }
  // 계산대 고리 안: 랙에 버거가 있고 계산원이 없을 때만 "서 있으면 받아요"(빈 랙이나 계산원 옆에서 기다리게 하지 않음)
  const reg = w.ring && S.registers.find((r) => r.id === w.ring);
  if (reg && servable(S, reg)) return [9, '여기 서 있으면 손님을 받아요'];
  const cash = S.cash.C1.amount + S.cash.C2.amount;
  if (cash >= 25 * pm(S.n0) || (!(w.loop & 16) && cash > 0)) return [10, '돈을 주워요'];
  if (S.pads.some((p) => p.risingT <= 0 && S.wallet + 1e-6 >= p.price - p.paid)) return [11, '발판에 서서 사요'];
  if (!k && openIsl.some((i) => i.out.length)) return [12, '버거를 받아 가요'];
  return [13, '그릴로 가서 패티를 받아요'];
}

// 한 줄을 HINT_HOLD 초 동안은 유지(더 높은 줄이 오면 바로 바꿈)
export function createHints() {
  const cur = new Map(); // slot → { h, rank, at }
  return {
    clear() { cur.clear(); },
    get(S, w, wrongAt) {
      const [rank, h] = hintFor(S, w, wrongAt);
      const c = cur.get(w.slot);
      if (!c) { cur.set(w.slot, { h, rank, at: S.t }); return h; }
      if (c.h === h) return h;
      if (rank < c.rank || S.t - c.at >= HINT_HOLD) { cur.set(w.slot, { h, rank, at: S.t }); return h; }
      return c.h;
    }
  };
}
