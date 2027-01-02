// 버거 크루 하루 시뮬레이션(순수 모듈: DOM·three·Math.random·Date 없음).
// 화면(game.js)과 단위 시험(scripts/test-burger.mjs)이 같이 씁니다. 고정 간격 DT(1/30초)로만 움직입니다.
// 들어가는 것: 일꾼별 스틱 {x, y}(화면 기준, y 위가 +). 나오는 것: state(JSON 으로 옮길 수 있는 객체)와 걸음마다 events[].
// 한 걸음 순서(명세 4.3): 입력 → 움직임·충돌 → 고리 안 주고받기 → 발판 → 그릴·조립 → 계산대 → 드라이브 스루 → 손님 → 시계.
// 무작위는 state.rng 안의 정수 상태(손님 도착·주문·생김새·차·일꾼별 AI)로만 나오므로, 사람 스틱이 바뀌어도 도착·주문 순서는 같습니다.
import {
  WORKER_R, ZONE, RINGS, RING, SPAWNS, RUNNER_SPAWN, PADS, PAD_HALF, DOOR, DOOR_IN, AISLE_X, EXIT_X, DOOR_OUT, QUEUE_Z, queueSlot, LEAVE_Z,
  OVERFLOW, SEATS, CAFE_WAY, CAR_STOPS, CAR_SPAWN, CAR_EXIT, obstaclesFor, buildNav, ringAt
} from './layout.mjs';
import {
  DT, CFG, DIFF, UP, UPGRADES, TRACKS, BUILD_STATION, dem, sup, pm, curve, RUSH, arrivalTick, lambdaAt, drawOrder,
  openAtStart, ownedAtStart, priceOf, shownAfter, starTarget, starsFor, shopLevelOf, STRIP_MAX
} from './rules.mjs';
import { aiInput, botBuyChoice } from './ai.mjs';
import { newKitchen, orderMenu, sidePrice, canPack, pack, startBatch, tickKitchen, trafficFor,
  EQUIPMENT, specialAt, applySpecial, bellReady, serviceTraffic } from './kitchen.mjs';

export { DT };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const EPS = 1e-9;

// ===== 무작위 =====
// 상태 객체 h 의 열쇠 k 에 든 정수를 한 걸음 돌리고 0~1 을 돌려줍니다(mulberry32).
export function rnd(h, k) {
  const a = (h[k] + 0x6d2b79f5) >>> 0;
  h[k] = a;
  let t = a;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export function mulberry32(seed) {
  const h = { s: seed >>> 0 };
  return () => rnd(h, 's');
}
export function hashStr(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
const SALT = { arrive: 0x9e3779b9, order: 0x85ebca6b, look: 0xc2b2ae35, car: 0x27d4eb2f, ai: 0x165667b1 };

// ===== 움직임(명세 3장). 로비 연습도 이것만 씁니다 =====
// workers: [{id, x, z, vx, vz, speed, heading}], inputs: {id: {x, y}}, layout: {zone, boxes, radius}
export function stepMovement(workers, inputs, layout, dt = DT) {
  const want = new Array(workers.length);
  for (let wi = 0; wi < workers.length; wi++) {
    const w = workers[wi];
    w.px = w.x; w.pz = w.z;
    const inp = inputs && inputs[w.id];
    const sx = inp ? Number(inp.x) || 0 : 0;
    const sy = inp ? Number(inp.y) || 0 : 0;
    const r = Math.hypot(sx, sy);
    const released = r < CFG.DEAD;
    let tvx = 0, tvz = 0;
    if (!released) {
      const m = clamp((r - CFG.DEAD) / (CFG.FULL - CFG.DEAD), 0, 1);
      tvx = (sx / r) * m * w.speed;
      tvz = (-sy / r) * m * w.speed;
    }
    want[wi] = [tvx, tvz];
    let dvx = tvx - w.vx, dvz = tvz - w.vz;
    const dl = Math.hypot(dvx, dvz);
    const lim = (released ? CFG.BRAKE : CFG.ACCEL) * dt;
    if (dl > lim) { dvx *= lim / dl; dvz *= lim / dl; }
    w.vx += dvx; w.vz += dvz;
    w.x += w.vx * dt; w.z += w.vz * dt;
    const sp = Math.hypot(w.vx, w.vz);
    if (sp > 0.1) {
      const want = Math.atan2(w.vx, w.vz);
      let d = want - (w.heading || 0);
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      const st = CFG.TURN * dt;
      w.heading = (w.heading || 0) + clamp(d, -st, st);
      if (w.heading > Math.PI) w.heading -= 2 * Math.PI;
      if (w.heading < -Math.PI) w.heading += 2 * Math.PI;
    }
    w.pushX = 0; w.pushZ = 0;
  }
  // 마주 달리는 일꾼도 몸통이 깊게 겹치지 않도록 큰 침범은 먼저 바로잡습니다.
  const R = layout.radius || WORKER_R;
  for (let i = 0; i < workers.length; i++) {
    for (let j = i + 1; j < workers.length; j++) {
      const a = workers[i], b = workers[j];
      let dx = b.x - a.x, dz = b.z - a.z;
      let d = Math.hypot(dx, dz);
      const ov = 2 * R - d;
      if (ov <= 0) continue;
      if (d < 1e-6) { dx = 1; dz = 0; d = 1; } else { dx /= d; dz /= d; }
      const mv = Math.max(ov - 0.12, Math.min(ov, Math.min(ov * CFG.PUSH_K, CFG.PUSH_MAX) * dt)) / 2;
      a.x -= dx * mv; a.z -= dz * mv; a.pushX -= dx * mv; a.pushZ -= dz * mv;
      b.x += dx * mv; b.z += dz * mv; b.pushX += dx * mv; b.pushZ += dz * mv;
    }
  }
  pushOut(workers, layout, want);
}

// 정면으로 상자 면을 밀면 그 자리에 서 버리는 대신 가까운 모서리 쪽으로 미끄러질 수 있는지.
// 일하려고 서 있는 고리(그릴·계산대·돈 탁자, 패티를 든 조립대 입구, 버거 받는 출구) 안에서는 미끄러지지 않습니다.
// AI(봇·러너·자동)는 A* 길로 다니고 자기 끼임 풀기가 있어서 미끄러짐은 사람 손에만 줍니다.
function maySlide(w) {
  if (w.kind && (w.kind !== 'player' || w.auto)) return false;
  if (!w.ring) return true;
  const R = RING[w.ring];
  if (!R) return true;
  if (R.kind === 'in') return w.carry.kind !== 'patty';
  if (R.kind === 'out') return w.carry.kind === 'patty' || w.carry.owners.length >= w.cap;
  return false;
}

// 장애물 밀어내기(가장 짧은 축으로, 그 방향 속도는 없앰) → 주방 영역 안으로. 시설을 새로 지은 직후에도 부릅니다.
// want[i] = 그 일꾼이 가려던 속도. 거의 정면(옆 성분 35 % 아래)으로 막히면 옆으로 미끄러지는 속도를 줍니다(명세 3장 보탬).
export function pushOut(workers, layout, want) {
  const R = layout.radius || WORKER_R;
  const zone = layout.zone || ZONE;
  for (let wi = 0; wi < workers.length; wi++) {
    const w = workers[wi];
    const tv = want && want[wi];
    let blocked = false;
    for (const bx of layout.boxes) {
      const x0 = bx[0] - R, x1 = bx[1] + R, z0 = bx[2] - R, z1 = bx[3] + R;
      if (w.x <= x0 || w.x >= x1 || w.z <= z0 || w.z >= z1) continue;
      const pen = [w.x - x0, x1 - w.x, w.z - z0, z1 - w.z];
      let k = 0;
      for (let q = 1; q < 4; q++) if (pen[q] < pen[k]) k = q;
      // The gaps between grills are narrower than a runner. Eject toward
      // the aisle if pushing sideways would move them into the next grill.
      if (k <= 1 && z0 < zone.z0 && z1 > zone.z0) {
        const x = k === 0 ? x0 : x1;
        if (layout.boxes.some(b => b !== bx && x > b[0] - R && x < b[1] + R &&
            w.z > b[2] - R && w.z < b[3] + R)) k = 3;
      }
      if (k === 0) { w.x = x0; if (w.vx > 0) w.vx = 0; }
      else if (k === 1) { w.x = x1; if (w.vx < 0) w.vx = 0; }
      else if (k === 2) { w.z = z0; if (w.vz > 0) w.vz = 0; }
      else { w.z = z1; if (w.vz < 0) w.vz = 0; }
      if (!tv) continue;
      const sp = Math.hypot(tv[0], tv[1]);
      if (sp < 0.5 || !maySlide(w)) continue;
      const xFace = k <= 1; // x 면에 막힘 → z 로 미끄러짐
      const nIn = xFace ? (k === 0 ? tv[0] : -tv[0]) : (k === 2 ? tv[1] : -tv[1]);
      const tan = xFace ? tv[1] : tv[0];
      if (nIn <= 0 || Math.abs(tan) > CFG.SLIDE_HEADON * sp) continue;
      blocked = true;
      if (!w.slideDir) {
        if (Math.abs(tan) > 0.1 * sp) w.slideDir = Math.sign(tan);
        else { const mid = xFace ? (bx[2] + bx[3]) / 2 : (bx[0] + bx[1]) / 2; w.slideDir = (xFace ? w.z : w.x) >= mid ? 1 : -1; }
        // 그쪽 모서리가 주방 밖(벽·카운터 쪽)이면 반대쪽으로: 돈 탁자 오른쪽 끝처럼 모서리가 막힌 곳에서 제자리걸음 안 하게
        const lo = xFace ? z0 : x0, hi = xFace ? z1 : x1;
        const zlo = xFace ? zone.z0 : zone.x0, zhi = xFace ? zone.z1 : zone.x1;
        if (w.slideDir > 0 && hi > zhi - 0.02) w.slideDir = -1;
        else if (w.slideDir < 0 && lo < zlo + 0.02) w.slideDir = 1;
      }
      const v = w.slideDir * CFG.SLIDE_SPEED * sp;
      if (xFace) { if (Math.abs(w.vz) < Math.abs(v)) w.vz = v; } else if (Math.abs(w.vx) < Math.abs(v)) w.vx = v;
    }
    if (!blocked && w.slideDir) w.slideDir = 0;
    if (w.x < zone.x0) { w.x = zone.x0; if (w.vx < 0) w.vx = 0; }
    if (w.x > zone.x1) { w.x = zone.x1; if (w.vx > 0) w.vx = 0; }
    if (w.z < zone.z0) { w.z = zone.z0; if (w.vz < 0) w.vz = 0; }
    if (w.z > zone.z1) { w.z = zone.z1; if (w.vz > 0) w.vz = 0; }
  }
}

// ===== 보존 검사(시험·디버그용): 패티·버거·돈이 생기거나 사라지지 않았는지 =====
export function conservation(S) {
  let pHands = 0, bHands = 0;
  for (const w of S.workers) { if (w.carry.kind === 'patty') pHands += w.carry.owners.length; else if (w.carry.kind === 'burger') bHands += w.carry.owners.length; }
  const trays = S.grills.reduce((s, g) => s + g.tray, 0);
  const bins = S.islands.reduce((s, i) => s + i.inBin.length, 0);
  const outs = S.islands.reduce((s, i) => s + i.out.length, 0);
  const racks = S.registers.reduce((s, r) => s + r.rack.length, 0);
  const shelf = S.drive.shelf.length;
  const custHeld = S.customers.reduce((s, c) => s + c.gotOwners.length, 0) + S.drive.cars.reduce((s, c) => s + c.gotOwners.length, 0);
  const C = S.count;
  const table = S.cash.C1.amount + S.cash.C2.amount;
  return {
    patty: { in: C.openPatties + C.cooked, out: trays + pHands + bins + C.made + C.discardedPatty },
    burger: { in: C.openBurgers + C.made, out: outs + bHands + racks + shelf + custHeld + C.sold + C.discardedBurger },
    money: { in: S.startWallet + S.sales, out: S.wallet + table + S.drained },
    spent: { workers: S.workers.reduce((s, w) => s + w.stats.spent, 0) + S.spentGone, drained: S.drained }
  };
}

const newStats = () => ({
  patties: 0, burgers: 0, served: 0, counter: 0, cash: 0, spent: 0, dist: 0, ringT: 0, maxStack: 0, firstSale: false,
  idleT: 0, starvedT: 0, ringCrowdT: 0
});

// ===== 하루 만들기 =====
// opts: { seed, dayLength(초), difficulty, workers: [{id, slot, kind: 'player'|'bot', profile?}], carry?: {day, owned, wallet} }
export function createSim(opts = {}) {
  const seed = (opts.seed ?? 1) >>> 0;
  const dayLength = opts.dayLength || 240;
  const diff = DIFF[opts.difficulty] ? opts.difficulty : 'easy';
  const D = DIFF[diff];
  const carry = opts.carry || null;
  const crewSpecs = (opts.workers || []).filter((w) => w.kind === 'player' || w.kind === 'bot');
  const n0 = Math.max(1, crewSpecs.length);
  const owned0 = carry && Array.isArray(carry.owned) ? carry.owned.filter((id) => UP[id]) : [];

  const S = {
    t: 0, steps: 0, day: carry && carry.day ? carry.day : 1, dayLength, difficulty: diff, phase: 'open', closingT: 0,
    seed, n0,
    rng: { arrive: (seed ^ SALT.arrive) >>> 0, order: (seed ^ SALT.order) >>> 0, look: (seed ^ SALT.look) >>> 0, car: (seed ^ SALT.car) >>> 0, ai: {} },
    wallet: carry && carry.wallet ? carry.wallet : 0, startWallet: 0,
    sales: 0, servedBurgers: 0, servedCustomers: 0, angry: 0, lost: 0, turnedAway: 0, pop: CFG.POP_START, purchases: 0, price: CFG.PRICE,
    drained: 0, spentGone: 0,
    kitchen: newKitchen(), reputation: carry?.reputation ?? 60, review: 0, reviewUntil: 0, helpers: 0,
    equipment: {}, regulars: carry?.regulars ?? 0, special: null, tips: 0,
    bellUntil: CFG.FIRST_ARRIVAL, bellOrders: 0, bellNext: 0,
    nAvgAcc: 0,
    workers: [],
    cashiers: [],
    grills: ['G1', 'G2', 'G3'].map((id) => ({ id, open: false, timer: 0, spots: [0, 0, 0, 0], tray: 0, trayCap: CFG.TRAY_CAP })),
    islands: ['A1', 'A2'].map((id) => ({ id, open: false, inBin: [], inCap: CFG.IN_CAP, out: [], outCap: CFG.OUT_CAP, timer: 0, building: 0 })),
    registers: ['R1', 'R2'].map((id) => ({ id, open: false, rack: [], rackCap: CFG.RACK_CAP, staffed: false, queue: [], serveT: 0 })),
    drive: { open: false, shelf: [], shelfCap: CFG.SHELF_CAP, cars: [] },
    cash: { C1: { amount: 0, bundles: [] }, C2: { amount: 0, bundles: [] } },
    customers: [],
    seats: [0, 0, 0, 0], // 카페 자리를 쓰는 손님 id(0 = 빔)
    pads: [],
    paid: {}, // 업그레이드별 이미 낸 돈(반만 낸 것도 남음)
    owned: {}, // 산 업그레이드(이어서 영업이면 전날 것 포함)
    ownedStart: owned0.length,
    prices: {},
    upgrades: { carry: 0, speed: 0, heat: 0, asm: 0 },
    openStart: openAtStart(n0),
    firstForced: false, ids: { customer: 0, car: 0, load: 0 },
    rush: { lunch: false, evening: false, last30: false },
    tutorial: { step: 0, done: false },
    firstSale: false,
    count: { openPatties: 0, cooked: 0, openBurgers: 0, made: 0, sold: 0, discardedPatty: 0, discardedBurger: 0 },
    crowd: {}, crowdMax: {},
    bn: { cur: { register: 0, grill: 0, island: 0, labour: 0 }, hist: [], acc: 0, none: 0, pick: null, tot: { register: 0, grill: 0, island: 0, labour: 0 } },
    arr: { acc: 0, next: 0 }, // 도착 일정(쌓인 λ·dt 와 다음 문턱)
    overflow: OVERFLOW.map(() => 0) // 넘침 대기 자리의 손님 id
  };
  S.startWallet = S.wallet;
  for (const { id, at } of EQUIPMENT) if (S.regulars >= at) S.equipment[id] = true;
  for (const id of UPGRADES.map((u) => u.id)) S.prices[id] = priceOf(id, n0, dayLength);
  // 가게 수준(이어서 영업 목표 배율): 이 N 에서 발판으로 나오는 업그레이드 중 산 비율
  const atStart = new Set(ownedAtStart(n0));
  const total = UPGRADES.filter((u) => !atStart.has(u.id)).length;
  const ownedCounted = owned0.filter((id) => !atStart.has(id)).length;
  S.shopLevel = shopLevelOf(total ? ownedCounted / total : 0, S.day);

  let nav = null;
  let boxes = [];
  let openRings = [];
  const layoutNow = () => ({ zone: ZONE, boxes, radius: WORKER_R });
  const openSet = () => {
    const s = new Set(['C1']);
    for (const g of S.grills) if (g.open) s.add(g.id);
    for (const i of S.islands) if (i.open) s.add(i.id);
    for (const r of S.registers) if (r.open) s.add(r.id);
    if (S.drive.open) s.add('DT');
    return s;
  };
  function rebuild() {
    const os = openSet();
    boxes = obstaclesFor(os);
    nav = buildNav(boxes);
    openRings = RINGS.filter((r) => os.has(r.st));
    for (const w of S.workers) { w.path = null; if (w.ai) w.ai.pathKey = null; }
    pushOut(S.workers, layoutNow());
  }
  const has = (id) => !!S.owned[id] || atStart.has(id);
  const ownedCount = () => Object.keys(S.owned).length;
  const crewN = () => S.workers.reduce((s, w) => s + (w.kind === 'player' || w.kind === 'bot' ? 1 : 0), 0);
  const nAvg = () => (S.t > 0 ? S.nAvgAcc / S.t : Math.max(1, crewN()));
  const popCap = () => CFG.POP_CAP + (has('neon') ? CFG.NEON_CAP : 0);
  const workerBySlot = (slot) => S.workers.find((w) => w.slot === slot && w.slot > 0);
  const playerSpeed = () => CFG.SPEEDS[S.upgrades.speed];
  const capNow = () => CFG.CARRY_LEVELS[S.upgrades.carry];

  let events = [];
  const emit = (type, f) => { events.push(Object.assign({ type }, f)); };

  // ----- 시설 열기 -----
  function openStation(st, stock) {
    const g = S.grills.find((x) => x.id === st);
    if (g) { g.open = true; if (stock) { g.tray = CFG.OPEN_PATTIES; S.count.openPatties += CFG.OPEN_PATTIES; g.spots = [0.2, 0.45, 0.7, 0.9]; } }
    const i = S.islands.find((x) => x.id === st);
    if (i) { i.open = true; if (stock) { for (let k = 0; k < CFG.OPEN_BURGERS; k++) i.out.push(0); S.count.openBurgers += CFG.OPEN_BURGERS; } }
    const r = S.registers.find((x) => x.id === st);
    if (r) r.open = true;
    if (st === 'DT') S.drive.open = true;
  }

  // ----- 일꾼 -----
  function makeWorker(spec, x, z) {
    const kind = spec.kind === 'bot' ? 'bot' : spec.kind === 'runner' ? 'runner' : 'player';
    const w = {
      id: String(spec.id), slot: kind === 'runner' ? 0 : spec.slot | 0, kind, auto: false,
      x, z, px: x, pz: z, vx: 0, vz: 0, pushX: 0, pushZ: 0, heading: 0,
      cap: capNow(), speed: kind === 'runner' ? playerSpeed() * CFG.RUNNER_SPEED : playerSpeed(),
      profile: spec.profile === 'clumsy' ? 'clumsy' : 'normal',
      carry: { kind: null, owners: [] }, load: 0,
      xferT: 0, xferNext: CFG.XFER_FIRST, visitCash: 0, ring: null, ringStep: 0, wrongShown: false,
      padT: 0, pad: null, task: null, path: null, ai: {}, loop: 0,
      stats: newStats()
    };
    S.rng.ai[w.id] = (seed ^ SALT.ai ^ hashStr(w.id)) >>> 0;
    return w;
  }
  function freeSpawn(slot) {
    const want = SPAWNS[(Math.max(1, slot) - 1) % SPAWNS.length];
    const taken = (p) => S.workers.some((w) => Math.hypot(w.x - p[0], w.z - p[1]) < 2 * WORKER_R);
    if (!taken(want)) return want;
    let best = null, bd = Infinity;
    for (const p of SPAWNS) {
      if (taken(p)) continue;
      const d = Math.hypot(p[0] - want[0], p[1] - want[1]);
      if (d < bd) { bd = d; best = p; }
    }
    return best || [want[0] + 0.1 * slot, want[1]];
  }
  function addRunner(n) {
    const w = makeWorker({ id: `runner${n}`, kind: 'runner' }, RUNNER_SPAWN[0] + [0, 0.8, -0.8, -1.6][n - 1], RUNNER_SPAWN[1]);
    S.workers.push(w);
    emit('staff', { role: 'runner', id: w.id });
  }

  // ----- 업그레이드 효과 -----
  function applyUpgrade(id, silent) {
    S.owned[id] = true;
    switch (id) {
      case 'carry1': case 'carry2': case 'carry3': S.upgrades.carry = Number(id.slice(-1)); for (const w of S.workers) w.cap = capNow(); break;
      case 'speed1': case 'speed2':
        S.upgrades.speed = Number(id.slice(-1));
        for (const w of S.workers) w.speed = w.kind === 'runner' ? playerSpeed() * CFG.RUNNER_SPEED : playerSpeed();
        break;
      case 'heat1': case 'heat2': S.upgrades.heat = Number(id.slice(-1)); break;
      case 'asm1': case 'asm2': S.upgrades.asm = Number(id.slice(-1)); break;
      case 'cashier1': S.cashiers.push({ reg: 'R1' }); if (!silent) emit('staff', { role: 'cashier', id: 'R1' }); break;
      case 'cashier2': S.cashiers.push({ reg: 'R2' }); if (!silent) emit('staff', { role: 'cashier', id: 'R2' }); break;
      case 'runner1': addRunner(1); break;
      case 'runner2': addRunner(2); break;
      case 'recipe': S.price = CFG.RECIPE_PRICE; break;
      case 'neon': if (!silent) S.pop = Math.min(popCap(), S.pop + CFG.NEON_NOW); break;
      default: {
        const st = BUILD_STATION[id];
        if (st) { openStation(st, false); rebuild(); }
      }
    }
  }

  // ----- 발판 -----
  function unlocked(id) {
    if (S.owned[id] || atStart.has(id)) return false;
    if (!UP[id].pre.every(has)) return false;
    return shownAfter(id, has, ownedCount(), n0, S.day);
  }
  function refreshPads(rising) {
    const keep = new Map(S.pads.map((p) => [p.id, p]));
    const out = [];
    // 앞줄 발판은 STRIP_MAX 장까지: 이미 보이던 줄을 먼저 지키고, 남는 자리에 PADS 순서로 새 줄
    let strip = 0;
    const want = [];
    for (const P of PADS) {
      const list = P.id === 'S5' ? (n0 >= 5 ? TRACKS.S5_BIG : TRACKS.S5) : TRACKS[P.id];
      const up = list.find(unlocked);
      if (up) want.push([P, up]);
    }
    // 빈자리는 고용 줄(S5)이 먼저: 계산원·러너가 다른 줄에 밀려 늦게 나오지 않게(명세 2.6·2.11, N>=5 두 번째 계산원)
    const allowed = new Set();
    for (const [P] of want) if (P.building || keep.has(P.id)) { allowed.add(P.id); if (!P.building) strip++; }
    const fresh = want.filter(([P]) => !P.building && !keep.has(P.id)).sort((a, b) => (b[0].id === 'S5') - (a[0].id === 'S5'));
    for (const [P] of fresh) { if (strip >= STRIP_MAX) break; allowed.add(P.id); strip++; }
    for (const [P, up] of want) {
      const old = keep.get(P.id);
      if (!allowed.has(P.id)) continue;
      if (old && old.upgrade === up) { out.push(old); continue; }
      const pad = { id: P.id, upgrade: up, price: S.prices[up], paid: S.paid[up] || 0, risingT: rising ? CFG.RISE : 0, x: P.x, z: P.z, building: P.building };
      out.push(pad);
      if (rising) emit('reveal', { pad: P.id, upgrade: up });
    }
    S.pads = out;
  }

  // ----- 하루 준비 -----
  for (const st of S.openStart) openStation(st, true);
  for (const id of owned0) {
    const st = BUILD_STATION[id];
    if (st && !S.openStart.includes(st)) openStation(st, true);
  }
  for (const spec of crewSpecs) {
    const [x, z] = freeSpawn(spec.slot);
    S.workers.push(makeWorker(spec, x, z));
  }
  for (const id of owned0) if (!BUILD_STATION[id]) applyUpgrade(id, true); else S.owned[id] = true;
  S.pop = Math.min(popCap(), CFG.POP_START + CFG.POP_STEP * owned0.length);
  rebuild();
  refreshPads(false);
  events = [];
  // 튜토리얼 손님: R1 맨 앞에 이미 서 있고 2개 주문, 첫 판매 전까지 기다림
  {
    const c = newCustomer(CFG.TUTORIAL_ORDER, true);
    const [qx, qz] = queueSlot('R1', 0);
    c.x = qx; c.z = qz; c.state = 'queue'; c.reg = 'R1'; c.qi = 0; c.path = [];
    S.registers[0].queue.push(c.id);
    S.customers.push(c);
  }

  function newCustomer(order, tut, bell = false) {
    const look = Math.floor(rnd(S.rng, 'look') * 1e9);
    const id = ++S.ids.customer;
    const menu = tut ? { order, fries: 0, drink: 0, party: false } :
      applySpecial(bell ? { order: 1, party: false, fries: 0, drink: 1 } : orderMenu(id, order, look), S.special);
    const pat = D.patience + (menu.party ? 12 : 0) + (S.equipment.pager ? 12 : 0);
    return {
      id, look, tut: !!tut, state: 'enter', reg: null, qi: -1, spot: -1, seat: -1, ...menu, got: 0, gotOwners: [],
      patience: pat, patienceMax: pat, x: DOOR[0], z: DOOR[1], tx: DOOR[0], tz: DOOR[1], path: [],
      speed: CFG.WALK_MIN + (CFG.WALK_MAX - CFG.WALK_MIN) * ((look % 1000) / 1000), eatT: 0, takeT: 0
    };
  }

  function review(change) {
    const previous = S.reputation;
    S.reputation = Math.max(0, Math.min(100, previous + change));
    S.review = Math.sign(S.reputation - previous);
    S.reviewUntil = S.t + 3;
  }
  function kitchen(slot, action, load) {
    const w = workerBySlot(slot);
    if (!w || w.kind !== 'player' || S.phase === 'done') return false;
    if (action === 'bell') {
      if (!bellReady(S)) return false;
      S.bellUntil = S.t + 20;
      S.bellOrders = 2;
      S.bellNext = S.t;
      return true;
    }
    if (action !== 'discard') return startBatch(S, action);
    const n = w.carry.owners.length;
    if (!n || (load !== undefined && load !== w.load)) return false;
    if (w.carry.kind === 'patty') S.count.discardedPatty += n;
    else S.count.discardedBurger += n;
    w.carry.kind = null;
    w.carry.owners.length = 0;
    // Do not immediately refill the emptied tray until the player leaves.
    w.skipRing = w.auto ? null : ringAt(w.x, w.z, openRings);
    return true;
  }
  // ===== 한 걸음 =====
  function step(inputs = {}) {
    if (S.phase === 'done') return [];
    events = [];
    const N = crewN();
    const u = S.t / S.dayLength;
    const special = specialAt(S);
    if (S.special !== special) {
      S.special = special;
      if (special) emit('special', { special });
    }

    // 1) 입력
    const sticks = {};
    for (const w of S.workers) {
      if (w.auto || w.kind !== 'player') {
        sticks[w.id] = aiInput(S, w, {
          nav, rings: openRings, rand: () => rnd(S.rng.ai, w.id), dt: DT,
          opts: w.kind === 'runner' ? { cash: false, buy: false, serve: false } : w.auto ? { cash: true, buy: false, serve: true } : { cash: true, buy: w.kind === 'bot', serve: true }
        });
      } else sticks[w.id] = inputs[w.id] || null;
    }

    // 2) 움직임
    stepMovement(S.workers, sticks, layoutNow(), DT);
    for (const w of S.workers) w.stats.dist += Math.hypot(w.x - w.px, w.z - w.pz);

    // 3) 고리 안 주고받기
    stepRings();

    // 4) 발판
    stepPads();

    // 5) 그릴·조립
    stepStations();
    tickKitchen(S, DT);

    // 6) 계산대
    stepRegisters();

    // 7) 드라이브 스루
    stepDrive(N);

    // 8) 손님
    stepCustomers(N, u);
    // Add two shifts as sales grow. Small crews need more equipment or
    // enough sales to keep extra couriers busy. Large crews start with it.
    const firstShift = N >= 5 ? 5 : S.owned.grill2 ? 6 : 28;
    const secondShift = N >= 5 ? 18 : S.owned.drive ? 28 : Infinity;
    if ((S.helpers === 0 && S.t >= 25 && S.servedCustomers >= firstShift) ||
        (S.helpers === 1 && S.t >= 85 && S.servedCustomers >= secondShift)) {
      addRunner(3 + S.helpers++);
      emit('helper', { n: S.helpers });
    }

    // 병목 기록(봇 구매용)
    stepBottleneck();

    // 9) 시계
    S.nAvgAcc += N * DT;
    S.t += DT;
    S.steps++;
    const u2 = S.t / S.dayLength;
    if (!S.rush.lunch && curve(u) < RUSH.lunch && curve(u2) >= RUSH.lunch && u2 < 0.5) { S.rush.lunch = true; emit('rush', { which: 'lunch' }); }
    if (!S.rush.evening && u2 > RUSH.eveningAfter && curve(u) < RUSH.evening && curve(u2) >= RUSH.evening) { S.rush.evening = true; emit('rush', { which: 'evening' }); }
    if (!S.rush.last30 && S.phase === 'open' && S.dayLength - S.t <= 30 + EPS && S.dayLength > 40) { S.rush.last30 = true; emit('last30', {}); }
    if (S.phase === 'open' && S.t >= S.dayLength - EPS) { S.phase = 'closing'; emit('closing', {}); }
    else if (S.phase === 'closing') {
      S.closingT += DT;
      const waiting = S.customers.some((c) => c.state === 'queue' || c.state === 'overflow' || c.state === 'enter') || S.drive.cars.some((c) => c.state === 'drive' || c.state === 'wait');
      if (!waiting || S.closingT >= CFG.CLOSE_GRACE - EPS) finishDay();
    }
    return events;
  }

  // 결제 전에 돌아간 버거: 진열대·선반으로(상한을 넘어도) 되돌리고 건넨 수·배달 기록도 되돌립니다
  function giveBack(c, sink) {
    for (const owner of c.gotOwners) {
      sink.push(owner);
      S.servedBurgers--;
      const ow = workerBySlot(owner);
      if (ow) ow.stats.served--;
    }
    c.gotOwners = []; c.got = 0;
  }

  function finishDay() {
    // 남은 손님·차는 집으로(놓친 손님으로 세지 않음). 받아 둔 버거는 선반·진열대로 돌려 보존을 지킵니다.
    for (const c of S.customers) {
      if (c.gotOwners.length && c.reg) { const r = S.registers.find((x) => x.id === c.reg); giveBack(c, r.rack); }
    }
    for (const car of S.drive.cars) if (car.gotOwners.length) giveBack(car, S.drive.shelf);
    for (const r of S.registers) r.queue = [];
    S.customers = [];
    S.drive.cars = [];
    S.overflow = OVERFLOW.map(() => 0);
    S.seats = S.seats.map(() => 0);
    S.phase = 'done';
    emit('done', { sales: S.sales, stars: summary().stars });
  }

  // ----- 3) 고리 -----
  function stepRings() {
    for (const w of S.workers) {
      const r = ringAt(w.x, w.z, openRings);
      if (w.skipRing && w.skipRing !== r) w.skipRing = null;
      if (r !== w.ring) {
        w.ring = r; w.ringStep = S.steps; w.wrongShown = false; w.xferT = 0; w.xferNext = CFG.XFER_FIRST; w.visitCash = 0;
      } else if (r) w.xferT += DT;
      if (r) w.stats.ringT += DT;
    }
    const isReady = (w) => w.ring && w.skipRing !== w.ring && w.xferT + EPS >= w.xferNext;
    const moved = new Set();
    const byRing = {};
    for (const w of S.workers) if (w.ring) (byRing[w.ring] || (byRing[w.ring] = [])).push(w);
    const dropOrder = (a, b) => a.ringStep - b.ringStep || a.slot - b.slot || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    const pickOrder = (a, b) => a.carry.owners.length - b.carry.owners.length || dropOrder(a, b);
    // 다른 종류를 들고 지나가기만 하면 꾸중하지 않음: 고리 안에 0.4초 넘게 있거나 1 m/s 아래로 느려졌을 때만(들어갈 때마다 한 번)
    const lingering = (w) => w.xferT + EPS >= CFG.WRONG_DWELL || Math.hypot(w.vx, w.vz) < CFG.WRONG_SLOW;
    const wrong = (w, ring) => { if (!w.wrongShown && lingering(w)) { w.wrongShown = true; emit('wrong', { worker: w.id, slot: w.slot, ring }); } };
    const giveTo = (w, kind, owner, from) => {
      // 빈 쟁반을 다시 채우면, 이전 쟁반에 대해 길게 누른 버리기는 무효입니다.
      if (!w.carry.owners.length) w.load = ++S.ids.load;
      w.carry.kind = kind; w.carry.owners.push(w.slot);
      const n = w.carry.owners.length;
      w.stats.maxStack = Math.max(w.stats.maxStack, n);
      if (kind === 'patty') { w.stats.patties++; w.loop |= 1; } else { w.stats.burgers++; w.loop |= 4; }
      emit('pick', { worker: w.id, slot: w.slot, from, kind, n });
      if (n >= w.cap) emit('full', { worker: w.id, slot: w.slot });
      tutorialOn(kind === 'patty' ? 0 : 2);
      void owner;
    };
    const takeFrom = (w, to) => {
      const owner = w.carry.owners.pop();
      const kind = w.carry.kind;
      if (!w.carry.owners.length) w.carry.kind = null;
      emit('drop', { worker: w.id, slot: w.slot, to, kind, n: w.carry.owners.length });
      return owner;
    };
    const ringIds = Object.keys(byRing).sort();
    const allInFull = () => S.islands.every((i) => !i.open || i.inBin.length >= i.inCap);
    for (const rid of ringIds) {
      const R = RING[rid];
      const here = byRing[rid].slice().sort(dropOrder);
      const ready = here.filter(isReady);
      if (R.kind === 'grill') {
        const g = S.grills.find((x) => x.id === R.st);
        for (const w of here) if (w.carry.kind === 'burger') wrong(w, rid);
        const full = allInFull();
        const droppers = ready.filter((w) => w.carry.kind === 'patty' && full);
        for (const w of droppers) { if (g.tray >= g.trayCap + CFG.TRAY_RETURN_OVER) break; takeFrom(w, rid); g.tray++; moved.add(w); }
        const pickers = ready.filter((w) => !moved.has(w) && (w.carry.kind === null || (w.carry.kind === 'patty' && !full)) && w.carry.owners.length < w.cap).sort(pickOrder);
        for (const w of pickers) { if (g.tray <= 0) break; g.tray--; giveTo(w, 'patty', 0, rid); moved.add(w); }
      } else if (R.kind === 'in') {
        const isl = S.islands.find((x) => x.id === R.st);
        for (const w of here) if (w.carry.kind === 'burger') wrong(w, rid);
        for (const w of ready) {
          if (w.carry.kind !== 'patty') continue;
          if (isl.inBin.length >= isl.inCap) break;
          isl.inBin.push(takeFrom(w, rid)); w.loop |= 2; moved.add(w); tutorialOn(1);
        }
      } else if (R.kind === 'out') {
        const isl = S.islands.find((x) => x.id === R.st);
        for (const w of here) if (w.carry.kind === 'patty') wrong(w, rid);
        const pickers = ready.filter((w) => (w.carry.kind === null || w.carry.kind === 'burger') && w.carry.owners.length < w.cap).sort(pickOrder);
        for (const w of pickers) { if (!isl.out.length) break; giveTo(w, 'burger', isl.out.pop(), rid); moved.add(w); }
      } else if (R.kind === 'reg' || R.kind === 'hatch') {
        const sink = R.kind === 'reg' ? S.registers.find((x) => x.id === R.st).rack : S.drive.shelf;
        const cap = R.kind === 'reg' ? CFG.RACK_CAP : CFG.SHELF_CAP;
        for (const w of here) if (w.carry.kind === 'patty') wrong(w, rid);
        for (const w of ready) {
          if (w.carry.kind !== 'burger') continue;
          if (sink.length >= cap) break;
          sink.push(takeFrom(w, rid)); w.loop |= 8; moved.add(w);
        }
      } else if (R.kind === 'cash') {
        const table = S.cash[rid];
        const collectors = ready.filter((w) => w.kind !== 'runner')
          .sort((a, b) => a.visitCash - b.visitCash || dropOrder(a, b));
        for (const w of collectors) {
          if (!table.bundles.length) break;
          const v = table.bundles.pop();
          table.amount -= v; S.wallet += v; w.stats.cash += v; w.visitCash++; w.loop |= 16;
          moved.add(w);
          emit('collect', { worker: w.id, slot: w.slot, table: rid, amount: v });
          tutorialOn(4);
        }
      }
      // 옮긴 사람은 다음 간격, 준비됐는데 못 옮긴 사람은 밀린 몫 없이 대기
      for (const w of ready) {
        if (moved.has(w)) w.xferNext += R.kind === 'cash' ? CFG.CASH_XFER : CFG.XFER;
        else w.xferNext = w.xferT;
      }
      // 활용도: 원천 고리에서 빈 원천을 기다림
      if (R.kind === 'grill' || R.kind === 'out') {
        const empty = R.kind === 'grill' ? S.grills.find((x) => x.id === R.st).tray <= 0 : S.islands.find((x) => x.id === R.st).out.length <= 0;
        const want = R.kind === 'grill' ? 'patty' : 'burger';
        if (empty) for (const w of here) if ((w.carry.kind === null || w.carry.kind === want) && w.carry.owners.length < w.cap) w.stats.starvedT += DT;
        const run = here.length > 3 ? (S.crowd[rid] || 0) + DT : 0;
        S.crowd[rid] = run;
        S.crowdMax[rid] = Math.max(S.crowdMax[rid] || 0, run);
        for (const w of here) w.stats.ringCrowdT = Math.max(w.stats.ringCrowdT, run);
      }
    }
    for (const rid of Object.keys(S.crowd)) if (!byRing[rid]) S.crowd[rid] = 0;
    // 쉬는 시간: 봇은 할 일 없음(idle), 사람은 고리·발판 밖에서 가만히
    for (const w of S.workers) {
      if (w.auto || w.kind !== 'player') { if (w.task && w.task.type === 'idle') w.stats.idleT += DT; }
      else if (!w.ring && !w.pad && Math.hypot(w.vx, w.vz) < 0.1) w.stats.idleT += DT;
    }
  }

  // 튜토리얼 화살표 단계(모두가 함께 쓰는 첫 한 바퀴). 사건이 끝내는 단계 step 까지 단계가 안 왔으면 그 다음으로 건너뜁니다.
  // 예: 그릴로 가다가 개점 버거를 먼저 집으면(단계 0) 바로 3(카운터)으로. 예전엔 단계가 정확히 같을 때만 넘어가서 0 에 멈춰 있었습니다.
  function tutorialOn(step) {
    const T = S.tutorial;
    if (T.done || T.step > step) return;
    T.step = step + 1;
    emit('tutorial', { step: T.step });
  }

  // ----- 4) 발판 -----
  function stepPads() {
    for (const p of S.pads) if (p.risingT > 0) p.risingT = Math.max(0, p.risingT - DT);
    for (const w of S.workers) {
      const buyer = (w.kind === 'player' || w.kind === 'bot') && !w.auto;
      let on = null;
      if (buyer) for (const p of S.pads) if (p.risingT <= 0 && Math.abs(w.x - p.x) <= PAD_HALF && Math.abs(w.z - p.z) <= PAD_HALF) { on = p.id; break; }
      if (on !== w.pad) { w.pad = on; w.padT = 0; }
      if (!on) continue;
      const pad = S.pads.find((p) => p.id === on);
      // 리뷰 2: 둘 이상이 발판 가운데로 계속 밀면 서로 밀려 1.2 m/s 로 떨려서 영영 못 샀음.
      // 길 위의 건물 발판은 예전 속도 규칙 그대로, 다만 속도는 서로 밀린 몫을 뺀 실제 이동으로 잼.
      if (!pad.building) {
        // 앞줄 발판: 실제 이동(밀린 몫 포함)이 STRIP_SLOW 이하일 때만 쌓이고, 빨라도 0 으로 되돌리지 않음(내려서야 0).
        // 둘 이상이 가운데로 밀어 1.2 m/s 로 떨려도 사지만, 걸어서 가로지르면(2.5 m/s 넘게) 안 쌓임
        if (Math.hypot(w.x - w.px, w.z - w.pz) / DT <= CFG.STRIP_SLOW) w.padT += DT;
        continue;
      }
      const sp = Math.hypot(w.x - w.px - w.pushX, w.z - w.pz - w.pushZ) / DT;
      if (sp > CFG.PAD_FAST) w.padT = 0;
      else if (sp <= CFG.PAD_SLOW) w.padT += DT;
    }
    const bought = [];
    for (const p of S.pads) {
      if (p.risingT > 0) continue;
      const dwell = p.building ? CFG.DWELL_BUILD : CFG.DWELL_STRIP;
      const on = S.workers.filter((w) => w.pad === p.id && w.padT >= dwell - EPS).sort((a, b) => a.slot - b.slot);
      if (!on.length || S.wallet <= EPS) continue;
      const rate = Math.max(p.price / CFG.DRAIN_TIME, CFG.DRAIN_MIN);
      const amt = Math.min(rate * DT, p.price - p.paid, S.wallet);
      if (amt <= 0) continue;
      S.wallet -= amt; p.paid += amt; S.paid[p.upgrade] = p.paid; S.drained += amt;
      for (const w of on) { w.stats.spent += amt / on.length; emit('pad_drain', { pad: p.id, worker: w.id, slot: w.slot, amount: amt / on.length }); }
      if (S.wallet < 1e-7) S.wallet = 0;
      if (p.paid >= p.price - 1e-7) bought.push([p, on.map((w) => w.slot)]);
    }
    for (const [p, slots] of bought) buy(p, slots);
  }
  function buy(p, slots) {
    S.paid[p.upgrade] = p.price;
    S.purchases++;
    applyUpgrade(p.upgrade, false);
    S.pop = Math.min(popCap(), S.pop + CFG.POP_STEP);
    emit('buy', { pad: p.id, upgrade: p.upgrade, slots });
    if (!S.tutorial.done) { S.tutorial.done = true; S.tutorial.step = 6; emit('tutorial', { step: 6 }); }
    S.pads = S.pads.filter((x) => x !== p);
    refreshPads(true);
  }

  // ----- 5) 그릴·조립 -----
  function stepStations() {
    const k = sup(n0);
    for (const g of S.grills) {
      if (!g.open) continue;
      const interval = (CFG.COOK / k) * CFG.HEAT_MUL[S.upgrades.heat];
      const room = g.tray < g.trayCap;
      for (let i = 0; i < 4; i++) {
        const before = g.spots[i];
        g.spots[i] = Math.min(1, g.spots[i] + DT / (4 * interval));
        if (before < 0.5 && g.spots[i] >= 0.5) emit('flip', { grill: g.id, spot: i });
      }
      if (!room) { g.timer = Math.min(g.timer, interval); continue; }
      g.timer += DT;
      if (g.timer >= interval - EPS) {
        g.timer -= interval;
        g.tray++; S.count.cooked++;
        let best = 0;
        for (let i = 1; i < 4; i++) if (g.spots[i] > g.spots[best]) best = i;
        g.spots[best] = 0;
        emit('tray', { grill: g.id, n: g.tray });
        emit('cook', { grill: g.id, spot: best });
      }
    }
    for (const isl of S.islands) {
      if (!isl.open) continue;
      const interval = (CFG.ASM / k) * CFG.ASM_MUL[S.upgrades.asm];
      if (!isl.inBin.length || isl.out.length >= isl.outCap) { isl.building = isl.inBin.length ? isl.timer / interval : 0; continue; }
      isl.timer += DT;
      if (isl.timer >= interval - EPS) {
        isl.timer -= interval;
        isl.out.push(isl.inBin.shift());
        S.count.made++;
        emit('assemble', { island: isl.id, n: isl.out.length });
      }
      isl.building = isl.timer / interval;
    }
  }

  // ----- 6) 계산대 -----
  const crewInRing = (rid) => S.workers.filter((w) => w.ring === rid && (w.kind === 'player' || w.kind === 'bot'));
  function stepRegisters() {
    for (const r of S.registers) {
      if (!r.open) { r.staffed = false; continue; }
      const inRing = crewInRing(r.id);
      r.staffed = S.cashiers.some((c) => c.reg === r.id) || inRing.length > 0;
      const head = r.queue.length ? S.customers.find((c) => c.id === r.queue[0]) : null;
      const atHead = head && head.state === 'queue' && head.qi === 0 && head.path.length === 0;
      if (!(r.staffed && atHead && r.rack.length && head.got < head.order && canPack(S, head))) { r.serveT = 0; continue; }
      r.serveT += DT;
      const interval = CFG.SERVE / (S.equipment.packer ? 1.5 : 1);
      while (r.serveT >= interval - EPS && r.rack.length && head.got < head.order) {
        r.serveT -= interval;
        const owner = r.rack.pop();
        head.gotOwners.push(owner); head.got++;
        head.patience += CFG.PATIENCE_PER_BURGER; head.patienceMax = Math.max(head.patienceMax, head.patience);
        S.servedBurgers++;
        const ow = workerBySlot(owner);
        if (ow) ow.stats.served++;
        emit('take', { customer: head.id, reg: r.id });
      }
      if (head.got >= head.order) payCustomer(r, head, inRing);
    }
  }
  function creditFirstSale(owners) {
    if (S.firstSale) return;
    S.firstSale = true;
    const ow = workerBySlot(owners[0]);
    if (ow) ow.stats.firstSale = true;
  }
  // 계산대와 드라이브 스루 모두 결제가 완료된 한 주문마다 장비 실적을 한 번만 올립니다.
  function recordPayment(c, receipt) {
    pack(S, c);
    S.sales += receipt.amount;
    S.count.sold += c.gotOwners.length;
    creditFirstSale(c.gotOwners);
    c.gotOwners = [];
    S.servedCustomers++;
    S.regulars++;
    emit('pay', receipt);
    const device = EQUIPMENT.find(e => e.at === S.regulars);
    if (device) {
      S.equipment[device.id] = true;
      emit('equipment', { id: device.id });
    }
  }
  function payCustomer(r, c, inRing) {
    const tip = S.special === 'tips' && c.patience >= c.patienceMax * .7 ? 3 : 0;
    S.tips += tip;
    const amount = c.order * S.price + sidePrice(c) + tip;
    review(c.party ? 4 : c.patience >= .45 * c.patienceMax ? 2 : 1);
    const bundles = [];
    for (let i = 0; i < c.order; i++) bundles.push(S.price);
    if (sidePrice(c)) bundles.push(sidePrice(c));
    if (tip) bundles.push(tip);
    S.cash.C1.bundles.push(...bundles); S.cash.C1.amount += amount;
    for (const w of inRing) w.stats.counter++;
    recordPayment(c, { customer: c.id, reg: r.id, table: 'C1', amount, bundles: bundles.length, tip });
    tutorialOn(3);
    removeFromQueue(r, c);
    // 나가는 길: 안쪽 띠 너머 → 통로 → (25 % 는 빈자리가 있으면 카페) → 문
    const lz = LEAVE_Z[r.id];
    const seat = rnd(S.rng, 'look') < CFG.EAT_CHANCE ? S.seats.indexOf(0) : -1;
    if (seat >= 0) {
      S.seats[seat] = c.id; c.seat = seat; c.state = 'eat'; c.eatT = CFG.EAT_SEC;
      c.path = [[6.1, lz], [EXIT_X, lz], [EXIT_X, 4.6], CAFE_WAY, SEATS[seat]];
    } else {
      c.state = 'leave';
      c.path = [[6.1, lz], [EXIT_X, lz], DOOR_OUT, DOOR];
    }
    emit('cust_leave', { customer: c.id, happy: true });
  }
  function removeFromQueue(r, c) {
    const i = r.queue.indexOf(c.id);
    if (i < 0) return;
    r.queue.splice(i, 1);
    for (let k = i; k < r.queue.length; k++) {
      const o = S.customers.find((x) => x.id === r.queue[k]);
      o.qi = k;
      const slot = queueSlot(r.id, k);
      if (o.path.length) o.path[o.path.length - 1] = slot; else o.path = [slot];
    }
  }

  // ----- 7) 드라이브 스루 -----
  function stepDrive(N) {
    const Dr = S.drive;
    if (!Dr.open) return;
    // 도착(문 닫기 전까지, 차선에 3대까지)
    const lane = Dr.cars.filter((c) => c.state === 'drive' || c.state === 'wait');
    const pCar = ((1 + 0.3 * (nAvg() - 1)) / CFG.CAR_GAP) * trafficFor(S.reputation) * DT;
    const draw = rnd(S.rng, 'car');
    if (S.phase === 'open' && draw < pCar && lane.length < 3) {
      const order = CFG.CAR_ORDER_MIN + Math.floor(rnd(S.rng, 'car') * (CFG.CAR_ORDER_MAX - CFG.CAR_ORDER_MIN + 1));
      const pat = D.carPatience;
      const car = { id: ++S.ids.car, look: Math.floor(rnd(S.rng, 'car') * 1e9), stop: lane.length, order, got: 0, gotOwners: [], patience: pat, patienceMax: pat,
        x: CAR_SPAWN[0], z: CAR_SPAWN[1], v: 0, state: 'drive', takeT: 0 };
      Object.assign(car, orderMenu(car.id, order, car.look, true));
      Dr.cars.push(car); lane.push(car);
      emit('car_in', { car: car.id });
    }
    const acc = CFG.CAR_SPEED / CFG.CAR_EASE;
    lane.forEach((c, k) => { c.stop = k; });
    for (const c of Dr.cars) {
      const tz = c.state === 'leave' || c.state === 'angry' ? CAR_EXIT[1] : CAR_STOPS[c.stop][1];
      const dz = tz - c.z;
      if (Math.abs(dz) < 0.02) { c.z = tz; c.v = 0; if (c.state === 'drive') c.state = 'wait'; }
      else {
        c.v = Math.min(c.v + acc * DT, CFG.CAR_SPEED, Math.sqrt(2 * acc * Math.abs(dz)));
        c.z += Math.sign(dz) * Math.min(Math.abs(dz), c.v * DT);
        if (c.state === 'wait') c.state = 'drive';
      }
      if (c.state === 'drive' || c.state === 'wait') {
        c.patience -= DT;
        if (c.patience <= 0) {
          c.state = 'angry';
          giveBack(c, Dr.shelf);
          S.angry++; S.lost++; review(-6); S.pop = Math.max(CFG.POP_FLOOR, S.pop - CFG.POP_ANGRY);
          emit('car_angry', { car: c.id });
          continue;
        }
      }
      if (c.state === 'wait' && c.stop === 0) {
        if (!canPack(S,c)) { c.takeT = 0; continue; }
        c.takeT += DT;
        const interval = CFG.CAR_TAKE / (S.equipment.packer ? 1.5 : 1);
        while (c.takeT >= interval - EPS && Dr.shelf.length && c.got < c.order) {
          c.takeT -= interval;
          const owner = Dr.shelf.pop();
          c.gotOwners.push(owner); c.got++;
          c.patience += CFG.PATIENCE_PER_BURGER; c.patienceMax = Math.max(c.patienceMax, c.patience);
          S.servedBurgers++;
          const ow = workerBySlot(owner);
          if (ow) ow.stats.served++;
          emit('take', { car: c.id, reg: 'DT' });
        }
        if (!Dr.shelf.length) c.takeT = Math.min(c.takeT, interval);
        if (c.got >= c.order) {
          const amount = Math.ceil((c.order * S.price + sidePrice(c)) * CFG.CAR_BONUS);
          review(c.party ? 4 : 2);
          const base = Math.floor(amount / c.order);
          let extra = amount - base * c.order;
          const bundles = [];
          for (let i = 0; i < c.order; i++) { bundles.push(base + (extra > 0 ? 1 : 0)); extra--; }
          S.cash.C2.bundles.push(...bundles); S.cash.C2.amount += amount;
          c.state = 'leave';
          recordPayment(c, { car: c.id, reg: 'DT', table: 'C2', amount, bundles: bundles.length });
          emit('car_leave', { car: c.id });
          tutorialOn(3);
        }
      }
    }
    Dr.cars = Dr.cars.filter((c) => !((c.state === 'leave' || c.state === 'angry') && Math.abs(c.z - CAR_EXIT[1]) < 0.05));
  }

  // ----- 8) 손님 -----
  function chooseQueue() {
    let best = null, delay = Infinity;
    for (const r of S.registers) {
      if (!r.open || r.queue.length >= CFG.QUEUE_LEN) continue;
      // 한 칸씩 앞으로 걷는 시간과 아직 건네지 못한 버거 수를 함께 셉니다.
      // 단체 주문 한 팀 앞에 모두 몰리거나 맨 앞 손님이 계속 기다리지 않게 합니다.
      const left = r.queue.reduce((sum, id) => {
        const c = S.customers.find(x => x.id === id);
        return sum + (c ? c.order - c.got : 0);
      }, 0);
      const seconds = r.queue.length * .6 + left * CFG.SERVE / (S.equipment.packer ? 1.5 : 1);
      if (seconds < delay) { best = r; delay = seconds; }
    }
    return best;
  }
  function joinQueue(c, r, fromSpot) {
    c.state = 'queue'; c.reg = r.id; c.qi = r.queue.length;
    r.queue.push(c.id);
    const zq = QUEUE_Z[r.id];
    const slot = queueSlot(r.id, c.qi);
    c.path = fromSpot ? [[AISLE_X, fromSpot[1]], [AISLE_X, zq], slot] : [DOOR_IN, [AISLE_X, zq], slot];
    emit('cust_queue', { customer: c.id, reg: r.id });
  }
  function stepCustomers(N, u) {
    // 같은 걸음에 결제와 새 손님 도착이 겹쳐도 먼저 온 대기 손님부터 줄에 섭니다.
    for (const id of S.overflow.filter(Boolean).sort((a, b) => a - b)) {
      const r = chooseQueue();
      if (!r) break;
      const c = S.customers.find(x => x.id === id);
      S.overflow[c.spot] = 0;
      const spot = OVERFLOW[c.spot];
      c.spot = -1;
      joinQueue(c, r, spot);
    }
    // 도착: 걸음마다 arrive 줄에서 한 번 뽑음(문 열려 있을 때)
    if (S.phase === 'open') {
      const lam = lambdaAt(u, nAvg(), N, diff, S.pop * serviceTraffic(S));
      // 벨로 부른 손님과 일반 손님은 동시에 문에 겹치지 않게 합니다.
      const bell = S.bellOrders > 0 && S.t >= S.bellNext;
      let come = false;
      if (bell) { S.bellOrders--; S.bellNext = S.t + 1.5; come = true; }
      else if (!S.firstForced) { if (S.t + EPS >= CFG.FIRST_ARRIVAL) { S.firstForced = true; come = true; } }
      else come = arrivalTick(S.arr, () => rnd(S.rng, 'arrive'), lam, DT);
      if (come) {
        const order = drawOrder(rnd(S.rng, 'order'), N);
        if (S.customers.length >= CFG.MAX_LIVE) {
          S.lost++; S.turnedAway++; S.ids.customer++; review(-1);
          emit('cust_turnaway', { customer: S.ids.customer, full: true });
        } else {
          const c = newCustomer(order, false, bell);
          const r = chooseQueue();
          const spot = r ? -1 : S.overflow.indexOf(0);
          if (r) { S.customers.push(c); joinQueue(c, r, null); emit('cust_in', { customer: c.id }); }
          else if (spot >= 0) {
            S.customers.push(c);
            c.state = 'overflow'; c.spot = spot; S.overflow[spot] = c.id;
            const p = OVERFLOW[spot];
            c.path = [DOOR_IN, [AISLE_X, p[1]], p];
            emit('cust_in', { customer: c.id });
          } else {
            S.lost++; S.turnedAway++; review(-1);
            emit('cust_turnaway', { customer: c.id });
          }
        }
      }
    }
    // 인내심
    for (const c of S.customers) {
      if (c.state !== 'queue' && c.state !== 'overflow') continue;
      if (c.tut && !S.firstSale) continue;
      c.patience -= c.state === 'overflow' ? DT * CFG.OVERFLOW_PATIENCE : DT;
      if (c.patience > 0) continue;
      // 화나서 나감: 받은 버거는 진열대로(상한을 넘어도)
      S.angry++; S.lost++; review(-6); S.pop = Math.max(CFG.POP_FLOOR, S.pop - CFG.POP_ANGRY);
      if (c.state === 'queue') {
        const r = S.registers.find((x) => x.id === c.reg);
        giveBack(c, r.rack);
        const zq = QUEUE_Z[r.id];
        if (c.qi === 0 && c.path.length === 0) c.path = [[6.1, LEAVE_Z[r.id]], [EXIT_X, LEAVE_Z[r.id]], DOOR_OUT, DOOR];
        else c.path = [[EXIT_X, zq], DOOR_OUT, DOOR];
        removeFromQueue(r, c);
      } else {
        const p = OVERFLOW[c.spot];
        S.overflow[c.spot] = 0; c.spot = -1;
        c.path = [[EXIT_X, p[1]], DOOR_OUT, DOOR];
      }
      c.state = 'angry'; c.qi = -1;
      emit('cust_angry', { customer: c.id });
    }
    // 걷기(곧은 길을 따라)
    const gone = [];
    for (const c of S.customers) {
      let step = c.speed * DT;
      while (step > 0 && c.path.length) {
        const [tx, tz] = c.path[0];
        const d = Math.hypot(tx - c.x, tz - c.z);
        if (d <= step) { c.x = tx; c.z = tz; step -= d; c.path.shift(); }
        else { c.x += ((tx - c.x) / d) * step; c.z += ((tz - c.z) / d) * step; step = 0; }
      }
      if (c.path.length) { c.tx = c.path[0][0]; c.tz = c.path[0][1]; } else { c.tx = c.x; c.tz = c.z; }
      if (c.state === 'eat' && !c.path.length) {
        c.eatT -= DT;
        if (c.eatT <= 0) { S.seats[c.seat] = 0; c.seat = -1; c.state = 'leave'; c.path = [CAFE_WAY, DOOR_OUT, DOOR]; }
      }
      if ((c.state === 'leave' || c.state === 'angry') && !c.path.length) gone.push(c);
    }
    if (gone.length) S.customers = S.customers.filter((c) => !gone.includes(c));
  }

  // ----- 병목 창(2초마다, 20초 창) -----
  function stepBottleneck() {
    const B = S.bn;
    const hauling = (target) => S.workers.some((w) => w.task && w.task.target === target);
    // 넘침 자리에서 기다리는 손님도 계산대가 모자란 신호로 셉니다(명세에 없는 보탬: 줄이 꽉 차 돌아가는 손님을 계산대 쪽 구매로 풀게)
    B.cur.register += S.overflow.filter(Boolean).length * DT;
    for (const r of S.registers) {
      if (!r.open) continue;
      const cashier = S.cashiers.some((c) => c.reg === r.id);
      if (!cashier && crewInRing(r.id).length === 0) B.cur.register += r.queue.length * DT;
      // 혼자·둘: 일꾼이 계산대를 지키느라 묶여 있는 시간도 계산대 병목(리뷰 2: 혼자 봇이 운동화를 먼저 사서 첫 고용이 하루 0.65 까지 밀림)
      else if (!cashier && n0 <= 2 && r.queue.length) B.cur.register += r.queue.length * DT;
      if (!r.rack.length && r.queue.length && !hauling(r.id)) B.cur.labour += DT;
    }
    for (const g of S.grills) {
      if (!g.open) continue;
      if (g.tray <= 0 && S.workers.some((w) => w.ring === g.id && w.carry.kind !== 'burger')) B.cur.grill += DT;
      if (g.tray >= g.trayCap && !hauling(g.id)) B.cur.labour += DT;
    }
    for (const i of S.islands) {
      if (!i.open) continue;
      const out = `${i.id}out`;
      if (!i.out.length && S.workers.some((w) => w.ring === out && w.carry.kind !== 'patty')) B.cur.island += DT;
      if (i.out.length >= i.outCap && !hauling(out)) B.cur.labour += DT;
    }
    B.acc += DT;
    if (B.acc >= 2 - EPS) {
      B.acc = 0;
      B.hist.push(B.cur);
      if (B.hist.length > 10) B.hist.shift();
      B.cur = { register: 0, grill: 0, island: 0, labour: 0 };
      const tot = { register: 0, grill: 0, island: 0, labour: 0 };
      for (const h of B.hist) for (const k in tot) tot[k] += h[k];
      B.tot = tot;
    }
    const ch = botBuyChoice(S);
    B.none = ch.listed ? 0 : B.none + DT;
    B.pick = ch.pick;
  }

  // ===== 바깥 손잡이 =====
  function summary() {
    const target = starTarget(S.dayLength, nAvg(), diff, S.shopLevel);
    const stars = starsFor(S.sales, target, S.angry, S.servedCustomers, S.turnedAway);
    const perWorker = {};
    for (const w of S.workers) perWorker[w.id] = Object.assign({ slot: w.slot, kind: w.kind }, w.stats);
    return {
      sales: S.sales, served: S.servedBurgers, servedCustomers: S.servedCustomers, lost: S.lost, angry: S.angry, turnedAway: S.turnedAway,
      stars, ratio: target > 0 ? S.sales / target : 0, target, nAvg: nAvg(), purchases: S.purchases, owned: Object.keys(S.owned), perWorker
    };
  }
  function addWorker(spec) {
    if (S.workers.some((w) => w.id === String(spec.id))) return null;
    const [x, z] = freeSpawn(spec.slot);
    const w = makeWorker(spec, x, z);
    S.workers.push(w);
    return w;
  }
  function removeWorker(id) {
    const i = S.workers.findIndex((w) => w.id === String(id));
    if (i < 0) return;
    const w = S.workers[i];
    // 들고 있던 것은 사라지지 않게 그릴 쟁반·진열대로 돌려 둡니다(상한을 넘어도)
    if (w.carry.kind === 'patty') S.grills.find((g) => g.open).tray += w.carry.owners.length;
    else if (w.carry.kind === 'burger') S.registers[0].rack.push(...w.carry.owners);
    S.spentGone += w.stats.spent;
    S.workers.splice(i, 1);
  }
  function setAuto(id, on) {
    const w = S.workers.find((x) => x.id === String(id));
    if (!w || w.kind === 'runner') return;
    if (on) w.skipRing = null;
    if (w.auto !== !!on) { w.auto = !!on; w.task = null; w.ai = {}; w.path = null; }
  }
  function takeOver(slot, id) {
    const w = S.workers.find((x) => x.slot === slot && x.kind !== 'runner');
    if (!w) return null;
    const nid = String(id);
    if (w.id !== nid) { S.rng.ai[nid] = S.rng.ai[w.id]; delete S.rng.ai[w.id]; w.id = nid; }
    w.kind = 'player'; w.auto = false; w.task = null; w.ai = {}; w.path = null; w.profile = 'normal';
    return w;
  }
  function hash() {
    const s = JSON.stringify(S);
    return hashStr(s).toString(16).padStart(8, '0');
  }
  // 이어서 영업: 다음 날 createSim 에 넘길 carry(지갑 + 탁자 위 돈, 단 아직 안 산 것 중 가장 비싼 값까지 + 반만 낸 발판 환불).
  // 쓸 곳이 없는 돈이 끝없이 쌓이지 않게 상한을 둡니다(리뷰 1). 다 산 가게는 환불만 넘어갑니다.
  function unownedLeft() { return UPGRADES.filter((u) => !S.owned[u.id] && !atStart.has(u.id)).map((u) => u.id); }
  function carryOut() {
    let refund = 0;
    for (const [id, v] of Object.entries(S.paid)) if (!S.owned[id]) refund += v;
    const cap = unownedLeft().reduce((m, id) => Math.max(m, S.prices[id]), 0);
    const have = S.wallet + S.cash.C1.amount + S.cash.C2.amount;
    // dropped: 상한 때문에 넘어가지 않는 돈(결과 화면이 한 줄로 알림). createSim 은 이 칸을 안 씀
    return { day: S.day + 1, owned: Object.keys(S.owned), reputation: S.reputation, regulars: S.regulars, wallet: Math.min(cap, have) + refund, dropped: Math.max(0, have - cap) };
  }
  const shopComplete = () => unownedLeft().length === 0;

  return {
    state: S,
    step, kitchen,
    addWorker, removeWorker, setAuto, takeOver,
    hash, summary, carryOut, shopComplete,
    get nav() { return nav; },
    get rings() { return openRings; },
    layout: layoutNow,
    nAvg,
    // 시험·디버그용: 업그레이드를 바로 적용(돈 안 씀)
    debugGrant(id) { if (!UP[id] || S.owned[id]) return; applyUpgrade(id, false); S.pads = S.pads.filter((p) => p.upgrade !== id); refreshPads(false); },
    debugEvents() { return events; }
  };
}
