// 버거 크루 일꾼 AI(순수 모듈). 봇, 고용한 러너, 폰이 잠긴 사람(자동)이 같이 씁니다.
// 할 일 고르기(명세 5장): 0.4초마다 또는 지금 일이 끝나면 다시 고르고, 새 일은 지금 일보다 25 % 나아야 바꿉니다.
//   점수 = 필요도 / (1 + 거리 / 8) - 1.5 × (같은 곳을 노리는 다른 일꾼 수)
// 길찾기는 layout.mjs 의 A* 격자. 고리 안에 들어가 주고받는 중에는 스틱을 놓아서 서로 밀기만으로 흩어집니다.
// 기억(ai 칸)은 일꾼 객체 안의 평범한 값이라 state 를 JSON 으로 옮기거나 해시할 수 있습니다.
import { RING, SPAWNS, findPath, nearestFree, navFree, lineFree } from './layout.mjs';
import { CFG, pm } from './rules.mjs';

const ZERO = Object.freeze({ x: 0, y: 0 });
export const AI = {
  REEVAL: 0.4, // 다시 고르는 간격(초)
  HYST: 0.25, // 새 일이 이만큼 더 나아야 바꿈
  TOPUP: 1.5, // 원천 고리 안에서 쟁반을 채우며 기다리는 최대 시간
  OFFSET: 0.5, // 고리 중심에서 일꾼마다 비켜 서는 거리
  ARRIVE_SLOW: 0.6, // 목표 이 거리 안에서 스틱을 줄임
  STUCK_T: 1.5, STUCK_D: 0.2, SIDE_T: 0.6, // 끼임: 1.5초에 0.2 m 못 가면 0.6초 옆걸음
  CLUMSY_DELAY: 1.0, // 서툰 봇: 일을 바꿀 때마다 멍하니 있는 시간
  CLUMSY_SPEED: 0.7, // 서툰 봇: 최고 속도의 이 비율로만 걸음
  CASH_MIN: 25, // 탁자 돈이 25 × pm(N) 이상이면 주우러 감
  CASH_DIV: 40,
  CASH_ENABLE: 2, // 주운 돈으로 바로 살 수 있으면 더하는 필요도
  CASH_HIRE: 8, // 혼자·둘: 주운 돈으로 계산원을 들일 수 있으면 더 더함(계산대 지키기 4 + 줄보다 크게)
  SEP_R: 0.9, SEP_K: 1.4 // 비켜 걷기: 이 거리 안의 일꾼에게서 밀려나는 세기(길 방향 1 에 더함)
};
// 병목별로 사는 순서(명세 5장)
export const RELIEF = {
  register: ['cashier1', 'cashier2', 'register2'],
  grill: ['heat1', 'grill2', 'heat2', 'grill3'],
  island: ['asm1', 'assembly2', 'asm2'],
  labour: ['carry1', 'runner1', 'speed1', 'carry2', 'runner2', 'speed2', 'carry3']
};

// 봇이 살 발판(시뮬레이션이 걸음마다 부름). { pick: 발판 id | null, listed: 목록에서 고를 수 있었는지 }
export function botBuyChoice(S) {
  const vis = S.pads.filter((p) => p.risingT <= 0);
  const aff = (p) => S.wallet + 1e-6 >= p.price - p.paid;
  const byUp = (id) => vis.find((p) => p.upgrade === id);
  const c1 = byUp('carry1');
  if (c1) return { pick: aff(c1) ? c1.id : null, listed: true };
  const cats = ['register', 'grill', 'island', 'labour'].filter((k) => S.bn.tot[k] > 0).sort((a, b) => S.bn.tot[b] - S.bn.tot[a]);
  for (const k of cats) {
    for (const id of RELIEF[k]) { const p = byUp(id); if (p && aff(p)) return { pick: p.id, listed: true }; }
  }
  if (S.bn.none >= 30) {
    let best = null;
    for (const p of vis) if (aff(p) && (!best || p.price - p.paid < best.price - best.paid)) best = p;
    if (best) return { pick: best.id, listed: false };
  }
  return { pick: null, listed: false };
}

const allInFull = (S) => S.islands.every((i) => !i.open || i.inBin.length >= i.inCap);
// 버거를 내려놓을 빈자리(열린 랙 + 열린 창구 선반). 꽉 찬 랙 앞에서 버거를 든 채 서 있지 않게 이만큼만 가지러 가고 채웁니다.
export const burgerRoom = (S) => S.registers.reduce((a, r) => a + (r.open ? Math.max(0, r.rackCap - r.rack.length) : 0), 0) +
  (S.drive.open ? Math.max(0, S.drive.shelfCap - S.drive.shelf.length) : 0);
const reg = (S, id) => S.registers.find((r) => r.id === id);
const waitingOrders = (S, r) => r.queue.reduce((s, cid) => { const c = S.customers.find((x) => x.id === cid); return s + (c ? c.order - c.got : 0); }, 0);
// 이 일꾼이 지켜서 팔 수 있는 계산대: 열렸고, 줄과 랙 버거가 있고, 계산원이 없고, 다른 사람·봇이 고리에 없음
const canStaff = (S, w, r) => r.open && r.queue.length > 0 && r.rack.length > 0 && !S.cashiers.some((c) => c.reg === r.id) &&
  !S.workers.some((o) => o !== w && o.ring === r.id && (o.kind === 'player' || o.kind === 'bot'));
// 그중 줄이 가장 긴 곳(같으면 낮은 번호)
const servableFor = (S, w) => S.registers.filter((r) => canStaff(S, w, r)).sort((a, b) => b.queue.length - a.queue.length)[0] || null;
const windowCar = (S) => S.drive.cars.find((c) => c.stop === 0 && (c.state === 'wait' || c.state === 'drive'));
// 다른 일꾼이 이미 나르는 양도 셉니다. 특히 점심 때 같은 주문 한 건을 보고
// 배달원 전원이 드라이브 스루로 가고 두 계산대가 모두 비는 일을 줄입니다.
const inbound = (S, w, target) => S.workers.reduce((n, other) =>
  other !== w && other.task?.target === target && other.task.type === 'deliver' && other.carry.kind === 'burger'
    ? n + other.carry.owners.length : n, 0);

function targetPoint(S, task) {
  if (task.type === 'buy') { const p = S.pads.find((x) => x.id === task.target); return p ? [p.x, p.z] : null; }
  if (task.type === 'idle' || task.type === 'hold') return task.at;
  const R = RING[task.target];
  return R ? [R.x, R.z] : null;
}

// 지금 할 수 있는 일들(필요도 포함)
function candidates(S, w, opts) {
  const out = [];
  const kind = w.carry.kind;
  const n = w.carry.owners.length;
  const P = pm(S.n0);
  const openI = S.islands.filter((i) => i.open);
  const openG = S.grills.filter((g) => g.open);
  const openR = S.registers.filter((r) => r.open);
  const car = S.drive.open ? windowCar(S) : null;
  const hatchShort = car && car.order - car.got > S.drive.shelf.length + inbound(S, w, 'DT') && S.drive.shelf.length < S.drive.shelfCap;
  if (kind === 'burger') {
    let target = null;
    if (hatchShort) target = 'DT';
    else {
      let best = null, bv = Infinity;
      for (const r of openR) {
        const v = r.rack.length + inbound(S, w, r.id) - waitingOrders(S, r) + (r.rack.length >= r.rackCap ? 100 : 0);
        if (v < bv) { bv = v; best = r; }
      }
      target = best ? best.id : 'R1';
      // 가던 계산대에 아직 자리가 있으면 그대로(두 랙 사이를 오가며 둘이 붙어 다니지 않게)
      const cur = w.task && w.task.type === 'deliver' ? reg(S, w.task.target) : null;
      if (cur && cur.open && cur.rack.length < cur.rackCap) target = cur.id;
    }
    // 랙·선반이 모두 꽉 찼으면: 계산대를 지킬 수 있는 일꾼(봇·자동)은 비어 있는 계산대에 서서 팝니다(리뷰 2: 혼자 봇이 꽉 찬 랙 옆에서
    // 버거 하나를 든 채 남은 하루 내내 기다렸음, 랙이 안 비니 기다림도 안 끝남). 러너만 계산대 고리 앞을 막지 않고 통로 옆에서 기다림.
    if (target !== 'DT' && burgerRoom(S) === 0) {
      const sr = opts.serve ? servableFor(S, w) : null;
      if (sr) out.push({ type: 'staff', target: sr.id, need: 9 + sr.queue.length });
      else { const R = RING[target]; out.push({ type: 'hold', target: `hold:${target}`, need: 8, at: [R.x - 2.0, R.z] }); }
    }
    else out.push({ type: 'deliver', target, need: 8 });
  } else if (kind === 'patty') {
    let best = null;
    for (const i of openI) if (i.inBin.length < i.inCap && (!best || i.inBin.length < best.inBin.length)) best = i;
    if (best) out.push({ type: 'feed', target: `${best.id}in`, need: 8 });
    else {
      let g0 = null;
      for (const g of openG) if (g.tray < g.trayCap + CFG.TRAY_RETURN_OVER && (!g0 || g.tray < g0.tray)) g0 = g;
      if (g0) out.push({ type: 'return', target: g0.id, need: 8 });
    }
  } else {
    const racksFull = burgerRoom(S) < Math.min(w.cap, 2) && !hatchShort;
    const waitLow = openR.reduce((s, r) => s + (r.rack.length < 2 ? r.queue.length : 0), 0);
    if (!racksFull) {
      for (const i of openI) {
        if (i.out.length >= Math.min(w.cap, 2)) out.push({ type: 'fetchB', target: `${i.id}out`, need: 3 + (3 * i.out.length) / i.outCap + 0.5 * waitLow + (w.ai.flagB ? 6 : 0) });
      }
    }
    const anyRoom = openI.some((i) => i.inBin.length < i.inCap);
    const lowIn = openI.some((i) => i.inBin.length < 3);
    let fetches = 0;
    if (anyRoom) {
      for (const g of openG) {
        if (g.tray >= Math.min(w.cap, 3)) { out.push({ type: 'fetchP', target: g.id, need: 2 + (3 * g.tray) / g.trayCap + (lowIn ? 1 : 0) }); fetches++; }
      }
      if (!fetches && !out.length) for (const g of openG) if (g.tray >= 1) out.push({ type: 'fetchP', target: g.id, need: 2 + (3 * g.tray) / g.trayCap + (lowIn ? 1 : 0) });
    }
  }
  if (opts.serve) {
    for (const r of openR) {
      if (!canStaff(S, w, r)) continue;
      if (out.some((c) => c.type === 'staff' && c.target === r.id)) continue; // 위에서 이미 넣었음(같은 일 둘이면 첫 것만 쓰임)
      // 마감 후 이미 필요한 버거가 쌓여 있으면 다시 굽기보다 남은 줄을 먼저 처리합니다.
      const closing = S.phase === 'closing' && r.rack.length >= waitingOrders(S, r);
      out.push({ type: 'staff', target: r.id, need: (closing ? 24 : 4) + r.queue.length });
    }
  }
  if (opts.cash) {
    // 사는 봇은 탁자 돈을 합치면 다음 발판을 살 수 있을 때도 주우러 갑니다(첫 큰 쟁반이 일찍 오게; 명세 5장에 보탬)
    let short = Infinity, shortHire = Infinity;
    if (opts.buy) for (const p of S.pads) if (p.risingT <= 0) {
      short = Math.min(short, p.price - p.paid - S.wallet);
      if (/^cashier/.test(p.upgrade)) shortHire = Math.min(shortHire, p.price - p.paid - S.wallet);
    }
    for (const tid of S.drive.open ? ['C1', 'C2'] : ['C1']) {
      const amt = S.cash[tid].amount;
      const enables = short > 0 && amt > 0 && amt >= short;
      // 혼자·둘: 주운 돈으로 계산원을 들일 수 있으면 계산대 지키기보다 먼저(리뷰 2: 혼자 봇이 탁자에 80 을 두고 계산대만 지켜 첫 고용이 하루 0.5~0.65)
      const hire = S.n0 <= 2 && amt > 0 && amt >= shortHire;
      if (amt >= AI.CASH_MIN * P || enables || hire || (S.phase === 'closing' && amt > 0)) out.push({ type: 'cash', target: tid, need: 1.5 + amt / (AI.CASH_DIV * P) + (enables || hire ? AI.CASH_ENABLE : 0) + (hire ? AI.CASH_HIRE : 0) });
    }
  }
  if (opts.buy) {
    let pick = S.bn.pick;
    if (w.profile === 'clumsy') pick = w.ai.buyPick && S.pads.some((p) => p.id === w.ai.buyPick && S.wallet + 1e-6 >= p.price - p.paid) ? w.ai.buyPick : null;
    // 계산원은 지키던 계산대를 풀어 주는 구매라 계산대 지키기(4 + 줄)보다 먼저 사러 감(리뷰 2: 혼자 봇이 돈을 들고도 계산대만 지켜 첫 고용이 늦었음)
    if (pick) { const pp = S.pads.find((p) => p.id === pick); out.push({ type: 'buy', target: pick, need: 6 + (pp && /^cashier/.test(pp.upgrade) ? 6 : 0) }); }
  }
  const sp = w.slot > 0 ? SPAWNS[(w.slot - 1) % SPAWNS.length] : [1.6, -4.4];
  out.push({ type: 'idle', target: `spawn${w.slot}`, need: 0.3, at: sp });
  return out;
}

// 지금 일이 끝났거나 더는 못 하는지
function taskDone(S, w, opts) {
  const t = w.task;
  if (!t) return true;
  const kind = w.carry.kind;
  const n = w.carry.owners.length;
  switch (t.type) {
    case 'deliver': return kind !== 'burger';
    // 지킬 수 있는 일꾼은 비어 있는 계산대가 생기면 바로 기다림을 끝냄(점수 차 25 % 문턱 때문에 그대로 서 있지 않게)
    case 'hold': return kind !== 'burger' || burgerRoom(S) > 0 || Boolean(opts && opts.serve && servableFor(S, w));
    case 'feed': {
      if (kind !== 'patty') return true;
      const isl = S.islands.find((i) => `${i.id}in` === t.target);
      return !isl || isl.inBin.length >= isl.inCap;
    }
    case 'return': return kind !== 'patty' || S.islands.some((i) => i.open && i.inBin.length < i.inCap);
    case 'fetchP': { const g = S.grills.find((x) => x.id === t.target); return n > 0 || !g || (g.tray <= 0 && w.ring !== t.target); }
    case 'fetchB': { const i = S.islands.find((x) => `${x.id}out` === t.target); return n > 0 || !i || (!i.out.length && w.ring !== t.target); }
    case 'staff': {
      const r = reg(S, t.target);
      if (!r || !r.queue.length || !r.rack.length || S.cashiers.some((c) => c.reg === r.id)) return true;
      return t.head != null && r.queue[0] !== t.head;
    }
    case 'cash': return !S.cash[t.target] || S.cash[t.target].bundles.length === 0;
    case 'buy': { const p = S.pads.find((x) => x.id === t.target); return !p || p.upgrade !== t.upgrade || S.wallet <= 1e-6; }
    default: return false;
  }
}

function scoreOf(S, w, c) {
  const pt = targetPoint(S, c);
  const d = pt ? Math.hypot(pt[0] - w.x, pt[1] - w.z) : 0;
  let claims = 0;
  if (c.type !== 'idle') for (const o of S.workers) if (o !== w && o.task && o.task.target === c.target) claims++;
  // 든 것을 내려놓는 일(먹이기·배달·되돌리기)은 손에 든 것이 갈 곳이 거기뿐이라 겹침 벌점을 한 명분까지만.
  // 리뷰 2: 8명에서 패티 8장을 든 봇이 같은 입구를 넷이 노린다는 이유로 1분 가까이 출발 자리에 가서 놀았음
  if (c.type === 'feed' || c.type === 'deliver' || c.type === 'return') claims = Math.min(claims, 1);
  return c.need / (1 + d / 8) - 1.5 * claims;
}

// 목표 고리 안에서 일꾼마다 비켜 설 자리(장애물 밖, 고리 안).
// 리뷰 2: 자리 번호 × 45° 로만 정하면 이웃 번호 넷이 한 고리에 모일 때 0.38 m 간격으로 서서 몸과 더미가 한 덩어리로 겹쳤음.
// 그래서 일을 정할 때 한 번, 같은 곳을 노리는 다른 일꾼의 자리와 이미 고리 안에 선 일꾼에게서 가장 먼 쪽(8방향 중)을 골라 기억합니다.
function aimPoint(S, ctx, w, task, pt) {
  if (task.type === 'idle' || task.type === 'buy') return pt;
  const a = w.ai;
  const key = `${task.type}:${task.target}`;
  if (a.aimKey === key && a.aim && navFree(ctx.nav, a.aim[0], a.aim[1])) return a.aim;
  const base = w.slot > 0 ? w.slot : 3 + (w.id.charCodeAt(w.id.length - 1) % 5);
  const R = task.type === 'hold' ? null : RING[task.target];
  const rad = task.type === 'hold' ? 1.0 : AI.OFFSET; // 기다림 자리는 서로 0.77 m(몸 지름 0.68 보다 넓게) 떨어지게
  const near = [];
  for (const o of S.workers) {
    if (o === w) continue;
    if (o.ai && o.ai.aimKey === key && o.ai.aim) near.push(o.ai.aim);
    else if (R && o.ring === task.target) near.push([o.x, o.z]);
  }
  let best = null, bs = -Infinity;
  for (let k = 0; k < 8; k++) {
    const ang = ((base + k) * Math.PI) / 4;
    let x = pt[0] + Math.cos(ang) * rad, z = pt[1] + Math.sin(ang) * rad;
    if (!navFree(ctx.nav, x, z)) [x, z] = nearestFree(ctx.nav, x, z);
    // 고리 밖으로 밀려났으면 중심 쪽 빈 칸으로
    if (R && Math.hypot(x - R.x, z - R.z) > R.r - 0.15) [x, z] = nearestFree(ctx.nav, R.x, R.z);
    let d = 9;
    for (const q of near) d = Math.min(d, Math.hypot(q[0] - x, q[1] - z));
    // 0.75 m 넘게 떨어지면 다 같음(자기 방향을 지킴)
    const sc = Math.min(d, 0.75) - k * 1e-3;
    if (sc > bs) { bs = sc; best = [x, z]; }
  }
  a.aimKey = key; a.aim = best;
  return best;
}

const arrived = (S, w, t, aim) => {
  if (t.type === 'buy') return w.pad === t.target;
  if (t.type === 'idle') return Math.hypot(w.x - t.at[0], w.z - t.at[1]) < 0.3;
  if (t.type === 'hold') return aim && Math.hypot(w.x - aim[0], w.z - aim[1]) < 0.3; // 자기 기다림 자리(계산대 고리 밖)에서 멈춤
  return w.ring === t.target;
};

// 일꾼 한 명의 스틱 {x, y}(y 위가 +). ctx: { nav, rand, dt, opts }
export function aiInput(S, w, ctx) {
  const a = w.ai;
  const dt = ctx.dt;
  if (a.evalT === undefined) Object.assign(a, { evalT: 0, delayT: 0, chkT: 0, chkX: w.x, chkZ: w.z, sideT: 0, sideX: 0, sideZ: 0, flagB: false, pathKey: null, buyPick: null });
  const clumsy = w.profile === 'clumsy' && w.kind !== 'runner';
  if (w.carry.kind === 'burger') a.flagB = false;
  if (clumsy && ctx.opts.buy && (!a.buyPick || !S.pads.some((p) => p.id === a.buyPick))) {
    const aff = S.pads.filter((p) => p.risingT <= 0 && S.wallet + 1e-6 >= p.price - p.paid);
    a.buyPick = aff.length ? aff[Math.floor(ctx.rand() * aff.length)].id : null;
  }
  if (a.delayT > 0) { a.delayT -= dt; return ZERO; }

  // 쟁반 채우기: 원천 고리 안에서 같은 종류를 들고(또는 빈손) 덜 찼고 원천이 남았으면 1.5초까지 그대로
  const n = w.carry.owners.length;
  if (w.ring) {
    const R = RING[w.ring];
    if (R.kind === 'grill' || R.kind === 'out') {
      const want = R.kind === 'grill' ? 'patty' : 'burger';
      const src = R.kind === 'grill' ? S.grills.find((g) => g.id === R.st).tray : S.islands.find((i) => i.id === R.st).out.length;
      const deadEnd = R.kind === 'grill' && w.carry.kind === 'patty' && allInFull(S);
      const room = R.kind === 'out' ? Math.max(1, burgerRoom(S)) : w.cap; // 버거는 내려놓을 자리만큼만 채움
      if (!deadEnd && (w.carry.kind === null || w.carry.kind === want) && n < Math.min(w.cap, room) && src > 0 && w.xferT < AI.TOPUP && !(clumsy && n >= 1)) {
        a.chkT = 0; a.chkX = w.x; a.chkZ = w.z;
        return ZERO;
      }
    }
  }

  // 할 일 고르기
  a.evalT -= dt;
  const done = taskDone(S, w, ctx.opts);
  if (done && w.task && w.task.type === 'return' && w.carry.kind !== 'patty') a.flagB = true;
  if (!w.task || done || a.evalT <= 0) {
    a.evalT = AI.REEVAL;
    const cands = candidates(S, w, ctx.opts);
    let best = null, bs = -Infinity;
    for (const c of cands) { c.score = scoreOf(S, w, c); if (c.score > bs) { bs = c.score; best = c; } }
    const cur = !done && w.task ? cands.find((c) => c.type === w.task.type && c.target === w.task.target) : null;
    const keep = cur && !(best.score > cur.score + AI.HYST * Math.abs(cur.score));
    if (!keep) {
      const changed = !w.task || w.task.type !== best.type || w.task.target !== best.target;
      w.task = { type: best.type, target: best.target, since: S.t };
      if (best.at) w.task.at = best.at;
      if (best.type === 'staff') { const r = reg(S, best.target); w.task.head = r.queue[0]; }
      if (best.type === 'buy') { const p = S.pads.find((x) => x.id === best.target); w.task.upgrade = p.upgrade; }
      if (changed) { a.pathKey = null; a.aimKey = null; if (clumsy) { a.delayT = AI.CLUMSY_DELAY; return ZERO; } }
    }
  }
  const t = w.task;
  const pt = targetPoint(S, t);
  if (!pt) return ZERO;
  const holdAim = t.type === 'hold' ? aimPoint(S, ctx, w, t, pt) : null;
  if (arrived(S, w, t, holdAim)) { a.chkT = 0; a.chkX = w.x; a.chkZ = w.z; return ZERO; }

  // 끼임 풀기
  if (a.sideT > 0) { a.sideT -= dt; return stick(a.sideX, a.sideZ, 1, clumsy); }
  a.chkT += dt;
  if (a.chkT >= AI.STUCK_T) {
    const moved = Math.hypot(w.x - a.chkX, w.z - a.chkZ);
    a.chkT = 0; a.chkX = w.x; a.chkZ = w.z;
    if (moved < AI.STUCK_D) {
      const hx = pt[0] - w.x, hz = pt[1] - w.z, hl = Math.hypot(hx, hz) || 1;
      const sgn = ctx.rand() < 0.5 ? -1 : 1;
      a.sideX = (-hz / hl) * sgn; a.sideZ = (hx / hl) * sgn;
      a.sideT = AI.SIDE_T; a.pathKey = null;
      return stick(a.sideX, a.sideZ, 1, clumsy);
    }
  }

  // 길 따라가기
  const [ax, az] = aimPoint(S, ctx, w, t, pt);
  const key = `${t.type}:${t.target}:${ax.toFixed(2)}:${az.toFixed(2)}`;
  if (a.pathKey !== key || !w.path || !w.path.length) { w.path = findPath(ctx.nav, w.x, w.z, ax, az); a.pathKey = key; }
  const path = w.path;
  while (path.length > 1 && Math.hypot(path[0][0] - w.x, path[0][1] - w.z) < 0.35) path.shift();
  if (path.length > 1 && lineFree(ctx.nav, w.x, w.z, path[1][0], path[1][1])) path.shift();
  const [px, pz] = path[0];
  const dx = px - w.x, dz = pz - w.z;
  const dl = Math.hypot(dx, dz);
  const rem = Math.hypot(ax - w.x, az - w.z);
  if (dl < 1e-4) return ZERO;
  // 비켜 걷기(리뷰 2): 길은 다른 일꾼을 모르니, 0.85 m 안의 일꾼에게서 조금 밀려나는 방향을 더함. 같은 길을 가거나 고리를 드나들며 서로 뚫고 지나가지 않게
  // 바로 앞(가는 방향)에 있는 일꾼 뒤에서는 속도를 줄여 줄지어 붙어 걷지 않게 함
  let ux = dx / dl, uz = dz / dl, slow = 1;
  const fx = ux, fz = uz;
  for (const o of S.workers) {
    if (o === w) continue;
    const ox = w.x - o.x, oz = w.z - o.z, od = Math.hypot(ox, oz);
    if (od >= AI.SEP_R || od < 1e-4) continue;
    const k = (AI.SEP_K * (AI.SEP_R - od)) / AI.SEP_R / od;
    ux += ox * k; uz += oz * k;
    if (-(ox * fx + oz * fz) > 0.6 * od) {
      slow = Math.min(slow, Math.max(0.35, (od - 0.4) / (AI.SEP_R - 0.4)));
      // 마주 오면 둘 다 자기 오른쪽으로 비킴(같은 손 규칙이라 서로 엇갈려 지나감). 좁은 통로에서 정면으로 1초 넘게 겹치던 것
      ux += -fz * AI.SEP_K * 0.8; uz += fx * AI.SEP_K * 0.8;
    }
  }
  const ul = Math.hypot(ux, uz);
  if (ul < 1e-4) return ZERO;
  return stick(ux / ul, uz / ul, Math.min(1, rem / AI.ARRIVE_SLOW) * slow, clumsy);
}

// 방향(월드 x, z)과 속도 비율(0~1) → 스틱. 속도 비율이 정확히 나오도록 데드존·60 % 규칙을 거꾸로 씁니다.
function stick(dx, dz, frac, clumsy) {
  const f = Math.max(0, Math.min(1, frac)) * (clumsy ? AI.CLUMSY_SPEED : 1);
  if (f <= 0) return ZERO;
  const r = CFG.DEAD + 0.001 + f * (CFG.FULL - CFG.DEAD);
  return { x: dx * r, y: -dz * r };
}
