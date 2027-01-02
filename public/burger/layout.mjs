// 버거 크루 바닥 배치(순수 모듈: DOM·three 없음). 화면(scene.js), 시뮬레이션(sim.mjs), 일꾼 AI(ai.mjs), 단위 시험이 같이 씁니다.
// 단위는 미터. +x 화면 오른쪽, +z 카메라 쪽(화면 아래), -z 뒷벽. 명세 1장 표를 그대로 옮겼습니다.
// 여기에는 좌표·장애물·고리(ring)·발판·줄 자리·길찾기 격자(A*)만 있고 규칙 숫자는 rules.mjs 에 있습니다.

export const WORKER_R = 0.34; // 일꾼 충돌 반지름
export const NAV_CELL = 0.25; // 길찾기 격자 칸
export const NAV_INFLATE = 0.36; // 길찾기용 장애물 부풀림(반지름보다 조금 크게)

// 일꾼이 걸을 수 있는 주방 영역(벽에서 반지름만큼 뺀 값). 이 밖으로는 절대 못 나갑니다(손님 쪽 포함).
export const ZONE = { x0: -10.66, x1: 4.21, z0: -5.2, z1: 6.16 };

// 상자 장애물 [x0, x1, z0, z1]. open 이 있으면 그 시설이 열려 있을 때만 장애물입니다.
const box = (cx, cz, sx, sz) => [cx - sx / 2, cx + sx / 2, cz - sz / 2, cz + sz / 2];
export const OBSTACLES = [
  { id: 'G1', b: box(-8.6, -5.9, 2.0, 1.0), open: 'G1' },
  { id: 'G2', b: box(-6.0, -5.9, 2.0, 1.0), open: 'G2' },
  { id: 'G3', b: box(-3.4, -5.9, 2.0, 1.0), open: 'G3' },
  { id: 'A1', b: box(-5.6, -1.6, 2.4, 1.0), open: 'A1' },
  { id: 'A2', b: box(-5.6, 1.6, 2.4, 1.0), open: 'A2' },
  { id: 'C1', b: box(3.6, -1.6, 1.1, 0.8) },
  { id: 'DT', b: box(-10.75, -1.5, 0.5, 1.6), open: 'DT' },
  { id: 'C2', b: box(-10.55, 0.6, 0.8, 0.9), open: 'DT' },
  { id: 'COUNTER', b: [4.55, 5.45, -5.6, 2.8] },
  { id: 'PARTITION', b: [4.85, 5.15, 2.8, 6.5] },
  { id: 'CABINET', b: [4.2, 5.45, -6.5, -5.6] }
];

// 고리: 이 안에 서 있으면 저절로 집고 내립니다. kind: grill / in / out / reg / hatch / cash
export const RINGS = [
  { id: 'G1', kind: 'grill', st: 'G1', x: -8.6, z: -4.5, r: 0.85 },
  { id: 'G2', kind: 'grill', st: 'G2', x: -6.0, z: -4.5, r: 0.85 },
  { id: 'G3', kind: 'grill', st: 'G3', x: -3.4, z: -4.5, r: 0.85 },
  { id: 'A1in', kind: 'in', st: 'A1', x: -7.6, z: -1.6, r: 0.85 },
  { id: 'A1out', kind: 'out', st: 'A1', x: -3.6, z: -1.6, r: 0.85 },
  { id: 'A2in', kind: 'in', st: 'A2', x: -7.6, z: 1.6, r: 0.85 },
  { id: 'A2out', kind: 'out', st: 'A2', x: -3.6, z: 1.6, r: 0.85 },
  { id: 'R1', kind: 'reg', st: 'R1', x: 3.75, z: -3.6, r: 0.85 },
  { id: 'R2', kind: 'reg', st: 'R2', x: 3.75, z: 0.4, r: 0.85 },
  { id: 'DT', kind: 'hatch', st: 'DT', x: -10.0, z: -1.5, r: 0.85 },
  { id: 'C1', kind: 'cash', st: 'C1', x: 2.9, z: -1.6, r: 0.8 },
  { id: 'C2', kind: 'cash', st: 'DT', x: -9.6, z: 0.6, r: 0.8 }
];
export const RING = Object.fromEntries(RINGS.map((r) => [r.id, r]));

// 시설 중심(화면용). 크기는 x 폭, z 폭, 윗면 높이
export const STATIONS = {
  G1: { x: -8.6, z: -5.9, sx: 2.0, sz: 1.0, top: 0.92, trayZ: -5.25 },
  G2: { x: -6.0, z: -5.9, sx: 2.0, sz: 1.0, top: 0.92, trayZ: -5.25 },
  G3: { x: -3.4, z: -5.9, sx: 2.0, sz: 1.0, top: 0.92, trayZ: -5.25 },
  A1: { x: -5.6, z: -1.6, sx: 2.4, sz: 1.0, top: 0.95 },
  A2: { x: -5.6, z: 1.6, sx: 2.4, sz: 1.0, top: 0.95 },
  R1: { x: 5.0, z: -3.6, sx: 0.5, sz: 0.45, top: 1.0 },
  R2: { x: 5.0, z: 0.4, sx: 0.5, sz: 0.45, top: 1.0 },
  K1: { x: 4.95, z: -2.55, sx: 0.5, sz: 1.44, top: 1.0 },
  K2: { x: 4.95, z: 1.45, sx: 0.5, sz: 1.44, top: 1.0 },
  C1: { x: 3.6, z: -1.6, sx: 1.1, sz: 0.8, top: 0.8 },
  DT: { x: -10.75, z: -1.5, sx: 0.5, sz: 1.6, top: 1.0 },
  C2: { x: -10.55, z: 0.6, sx: 0.8, sz: 0.9, top: 0.8 }
};

// 일꾼 출발 자리(1~8번), 러너 출발(직원 문 앞; 주방 영역 안으로 맞춘 값), 계산원 자리
export const SPAWNS = [
  [-1.8, -0.8], [-0.6, -0.8], [0.6, -0.8], [1.8, -0.8],
  [-1.8, 0.6], [-0.6, 0.6], [0.6, 0.6], [1.8, 0.6]
];
export const RUNNER_SPAWN = [1.6, -5.2]; // 명세는 (1.6, -6.0) 문간. 주방 영역 끝(-5.2)에서 나타나게 맞춤
export const STAFF_DOOR = [1.6, -6.5];
export const CASHIER_POST = { R1: [4.2, -4.15], R2: [4.2, -0.15] };

// 손님 쪽
export const DOOR = [10.6, 5.2];
// 문 안쪽에서는 줄 서러 들어오는 손님과 포장을 받아 나가는 손님이 양쪽으로 다닙니다.
export const AISLE_X = 10.02, EXIT_X = 10.66;
export const DOOR_IN = [AISLE_X, 4.8], DOOR_OUT = [EXIT_X, 4.8];
export const QUEUE_Z = { R1: -3.6, R2: 0.4 };
export const QUEUE_LEN = 5;
export const queueSlot = (reg, i) => [6.1 + 0.8 * i, QUEUE_Z[reg]];
export const LEAVE_Z = { R1: -2.65, R2: 1.35 }; // q0 에서 나가는 통로(안쪽 띠 바로 너머)
// 넘침 대기 자리 6개, 두 줄(z 2.15, 2.85). R2 띠(0.95)와 1.2 m, 나가는 통로(1.35)와 0.8 m, T1 의자(3.6)와 0.75 m 떨어짐.
// 리뷰 2 는 3개로 줄이자고 했지만 재 보니 N 4 봇에서 문에서 돌아가는 손님만 5~9 → 10~13 명으로 늘고 화난 손님은 그대로 0 이라 6 을 지킴(NOTES)
export const OVERFLOW = [[7.6, 2.15], [8.4, 2.15], [9.2, 2.15], [7.6, 2.85], [8.4, 2.85], [9.2, 2.85]];
export const SEATS = [[6.2, 3.6], [7.6, 3.6], [6.2, 5.6], [7.6, 5.6]]; // T1·T2 탁자 양옆 의자
export const CAFE_WAY = [8.4, 4.6];

// 드라이브 스루 차선
export const CAR_STOPS = [[-13.4, -1.5], [-13.4, -6.0], [-13.4, -10.5]]; // 창구, 대기1, 대기2
export const CAR_SPAWN = [-13.4, -13.0];
export const CAR_EXIT = [-13.4, 10];

// 업그레이드 발판(1.3 m 정사각). 건물 발판은 지을 자리 위, 능력·직원 발판은 앞줄(z 5.4)
export const PAD_HALF = 0.65;
export const PADS = [
  { id: 'P_G2', x: -6.0, z: -4.6, building: true, track: 'grill2' },
  { id: 'P_G3', x: -3.4, z: -4.6, building: true, track: 'grill3' },
  { id: 'P_A2', x: -5.6, z: 1.6, building: true, track: 'assembly2' },
  { id: 'P_R2', x: 3.75, z: 0.4, building: true, track: 'register2' },
  { id: 'P_DT', x: -10.0, z: -1.5, building: true, track: 'drive' },
  { id: 'S1', x: -8.8, z: 5.4, building: false, track: 'carry' },
  { id: 'S2', x: -6.6, z: 5.4, building: false, track: 'speed' },
  { id: 'S3', x: -4.4, z: 5.4, building: false, track: 'heat' },
  { id: 'S4', x: -2.2, z: 5.4, building: false, track: 'asm' },
  { id: 'S5', x: 0.0, z: 5.4, building: false, track: 'hire' },
  { id: 'S6', x: 2.2, z: 5.4, building: false, track: 'shop' }
];

// 지금 열린 시설 집합(Set of 'G1','A2','R2','DT'...)으로 장애물 상자 목록을 만듭니다.
export function obstaclesFor(open) {
  return OBSTACLES.filter((o) => !o.open || open.has(o.open)).map((o) => o.b);
}
export function staticLayout(open = new Set(['G1', 'A1', 'R1'])) {
  return { zone: ZONE, boxes: obstaclesFor(open), radius: WORKER_R };
}

// ===== 길찾기 격자 =====
// 칸 중심이 부풀린 상자 안이거나 주방 영역 밖이면 막힘. 노드 좌표 = (x0 + i*cell, z0 + j*cell)
export function buildNav(boxes, zone = ZONE, cell = NAV_CELL, inflate = NAV_INFLATE) {
  const w = Math.floor((zone.x1 - zone.x0) / cell) + 1;
  const h = Math.floor((zone.z1 - zone.z0) / cell) + 1;
  const blocked = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) {
    const z = zone.z0 + j * cell;
    for (let i = 0; i < w; i++) {
      const x = zone.x0 + i * cell;
      for (const b of boxes) {
        if (x > b[0] - inflate && x < b[1] + inflate && z > b[2] - inflate && z < b[3] + inflate) { blocked[j * w + i] = 1; break; }
      }
    }
  }
  return { x0: zone.x0, z0: zone.z0, cell, w, h, blocked, boxes, inflate };
}

const cellOf = (nav, x, z) => [Math.round((x - nav.x0) / nav.cell), Math.round((z - nav.z0) / nav.cell)];
const inGrid = (nav, i, j) => i >= 0 && j >= 0 && i < nav.w && j < nav.h;
export function navFree(nav, x, z) {
  const [i, j] = cellOf(nav, x, z);
  return inGrid(nav, i, j) && !nav.blocked[j * nav.w + i];
}
// (x, z) 에서 가장 가까운 막히지 않은 노드(좌표)
export function nearestFree(nav, x, z) {
  let [ci, cj] = cellOf(nav, x, z);
  ci = Math.max(0, Math.min(nav.w - 1, ci));
  cj = Math.max(0, Math.min(nav.h - 1, cj));
  if (!nav.blocked[cj * nav.w + ci]) return [nav.x0 + ci * nav.cell, nav.z0 + cj * nav.cell];
  let best = null, bd = Infinity;
  for (let rad = 1; rad < 40 && !best; rad++) {
    for (let dj = -rad; dj <= rad; dj++) {
      for (let di = -rad; di <= rad; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== rad) continue;
        const i = ci + di, j = cj + dj;
        if (!inGrid(nav, i, j) || nav.blocked[j * nav.w + i]) continue;
        const px = nav.x0 + i * nav.cell, pz = nav.z0 + j * nav.cell;
        const d = (px - x) ** 2 + (pz - z) ** 2;
        if (d < bd) { bd = d; best = [px, pz]; }
      }
    }
  }
  return best || [x, z];
}
// 두 점 사이가 격자 위에서 트였는지(반 칸 간격으로 표본)
export function lineFree(nav, ax, az, bx, bz) {
  const d = Math.hypot(bx - ax, bz - az);
  const n = Math.max(1, Math.ceil(d / (nav.cell * 0.5)));
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    if (!navFree(nav, ax + (bx - ax) * t, az + (bz - az) * t)) return false;
  }
  return true;
}

// A*(8방향, 모서리 자르기 금지) 뒤 보이는 노드는 건너뛰어 다듬은 경로 [[x,z], ...] (출발점 제외, 끝점 포함)
export function findPath(nav, sx, sz, gx, gz) {
  const [s0x, s0z] = nearestFree(nav, sx, sz);
  const [g0x, g0z] = nearestFree(nav, gx, gz);
  const goalFree = navFree(nav, gx, gz);
  if (lineFree(nav, s0x, s0z, g0x, g0z)) return [goalFree ? [gx, gz] : [g0x, g0z]];
  const [si, sj] = cellOf(nav, s0x, s0z);
  const [gi, gj] = cellOf(nav, g0x, g0z);
  const W = nav.w, N = W * nav.h;
  const g = new Float64Array(N).fill(Infinity);
  const from = new Int32Array(N).fill(-1);
  const closed = new Uint8Array(N);
  const heap = []; // [f, idx]
  const push = (f, idx) => {
    heap.push([f, idx]);
    let c = heap.length - 1;
    while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; }
  };
  const pop = () => {
    const top = heap[0]; const last = heap.pop();
    if (heap.length) {
      heap[0] = last; let c = 0;
      for (;;) {
        const l = 2 * c + 1, r = l + 1; let m = c;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m;
      }
    }
    return top;
  };
  const hfn = (i, j) => { const dx = Math.abs(i - gi), dz = Math.abs(j - gj); return Math.max(dx, dz) + 0.41421356 * Math.min(dx, dz); };
  const start = sj * W + si, goal = gj * W + gi;
  g[start] = 0; push(hfn(si, sj), start);
  const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.41421356], [1, -1, 1.41421356], [-1, 1, 1.41421356], [-1, -1, 1.41421356]];
  let found = false;
  while (heap.length) {
    const [, cur] = pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    if (cur === goal) { found = true; break; }
    const ci = cur % W, cj = (cur - ci) / W;
    for (const [di, dj, cost] of DIRS) {
      const ni = ci + di, nj = cj + dj;
      if (!inGrid(nav, ni, nj)) continue;
      const nIdx = nj * W + ni;
      if (nav.blocked[nIdx] || closed[nIdx]) continue;
      if (di && dj && (nav.blocked[cj * W + ni] || nav.blocked[nj * W + ci])) continue;
      const ng = g[cur] + cost;
      if (ng < g[nIdx]) { g[nIdx] = ng; from[nIdx] = cur; push(ng + hfn(ni, nj), nIdx); }
    }
  }
  if (!found) return [[g0x, g0z]];
  const nodes = [];
  for (let c = goal; c !== -1; c = from[c]) nodes.push([nav.x0 + (c % W) * nav.cell, nav.z0 + Math.floor(c / W) * nav.cell]);
  nodes.reverse();
  if (goalFree) nodes.push([gx, gz]);
  // 다듬기: 지금 점에서 보이는 가장 먼 노드로 바로 갑니다
  const out = [];
  let ax = sx, az = sz, k = 0;
  while (k < nodes.length) {
    let far = k;
    for (let m = nodes.length - 1; m > k; m--) { if (lineFree(nav, ax, az, nodes[m][0], nodes[m][1])) { far = m; break; } }
    out.push(nodes[far]);
    ax = nodes[far][0]; az = nodes[far][1]; k = far + 1;
  }
  return out;
}

// 점 (x, z) 가 들어 있는 고리(열린 것만). 고리끼리는 겹치지 않으므로 하나뿐입니다.
export function ringAt(x, z, openRings) {
  for (const r of openRings) {
    const dx = x - r.x, dz = z - r.z;
    if (dx * dx + dz * dz <= r.r * r.r) return r.id;
  }
  return null;
}
