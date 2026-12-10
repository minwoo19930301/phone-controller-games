// 에어하키 2D 물리: 원(퍽·말렛)과 벽, 골문 기둥. three.js 없이 돌아가서 node 에서도 시험할 수 있습니다.
// 좌표: x = 화면 왼쪽(−)→오른쪽(+), z = 화면 위(−, 2P 쪽 골)→아래(+, 1P 쪽 골). 단위는 m, 초.
// side: +1 = 아래쪽 팀(1P 쪽, 골문 z = +L/2), −1 = 위쪽 팀(2P 쪽, 골문 z = −L/2).
// 3명 이상은 정N각형 판 개인전입니다(polyGeom). 그때 말렛의 side 자리에는 자리 번호(0..N−1)가 들어갑니다.

export const RINK = {
  W: 1.0, // 판 폭
  L: 2.0, // 판 길이
  PR: 0.04, // 퍽 반지름
  MR: 0.056, // 말렛 반지름
  GOAL: 0.34, // 골문 폭
  TOP: 0.78 // 판 높이(3D 에서 씀)
};
export const MAX_PUCK = 6.5; // 퍽 최고 속도(m/s)
export const MAX_MALLET = 9; // 말렛이 따라갈 수 있는 최고 속도(m/s)
const E_WALL = 0.9; // 벽 반발
const E_MALLET = 0.88; // 말렛 반발
const E_POST = 0.8;
const FRICTION = 0.14; // 초당 감속 비율(공기 부상이라 아주 작음)
// 판마다 정한 퍽 최고 속도(쉬움·보통은 느림)를 넘는 빠르기는 바로 자르지 않고 짧게 줄입니다.
// 바로 자르면 말렛이 퍽보다 빨라서, 다음 계산 단계마다 말렛이 퍽을 다시 따라잡아 '딱' 이 수십 번 겹치고 퍽이 말렛에 붙어 끌려갑니다.
// 그래서 맞은 순간은 말렛 빠르기까지 허용하고(퍽이 말렛보다 앞서 나감), 넘친 몫은 초당 OVER_DECAY 로 빠르게 줄여 최고 속도로 맞춥니다.
const OVER_DECAY = 30; // 0.05초면 넘친 몫의 78% 가 줄어듭니다
const ABS_PUCK = 9.5; // 어떤 경우에도 넘지 않는 빠르기
const RECONTACT = 0.09; // 이 시간(초) 안에 같은 말렛에 다시 닿은 건 같은 타격으로 봅니다(소리·진동·기록 한 번)

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// 말렛 중심이 움직일 수 있는 범위. lane: 'full' | 'left' | 'right'(화면 기준)
export function regionOf(side, lane) {
  const { W, L, MR } = RINK;
  const x0 = lane === 'right' ? MR : -W / 2 + MR;
  const x1 = lane === 'left' ? -MR : W / 2 - MR;
  const z0 = side > 0 ? MR : -L / 2 + MR;
  const z1 = side > 0 ? L / 2 - MR : -MR;
  return { x0, x1, z0, z1 };
}
// 폰 패드가 보여 주는 영역(벽·가운데선까지). move 의 x, y(0..1)는 이 영역 안의 위치입니다.
export function padRegionOf(side, lane) {
  const { W, L } = RINK;
  const x0 = lane === 'right' ? 0 : -W / 2;
  const x1 = lane === 'left' ? 0 : W / 2;
  const z0 = side > 0 ? 0 : -L / 2;
  const z1 = side > 0 ? L / 2 : 0;
  return { x0, x1, z0, z1 };
}

/**
 * 판 하나. cfg 는 난이도에 따라 바뀌는 값입니다(없으면 예전 그대로 = 어려움).
 * cfg: { goal: 골문 폭(m), maxPuck: 퍽 최고 속도(m/s), friction: 초당 감속 비율 }
 */
const newPuck = (i) => ({ i, x: 0, z: 0, vx: 0, vz: 0, spin: 0, angle: 0, live: false, lastTouch: null, lastTouchSpeed: 0 });
// opt: { n: 사람 수(3 이상이면 N각형 판), pucks: 퍽 개수 }
export function createSim(cfg = {}, opt = {}) {
  const count = clamp(Math.round(opt.pucks || 1), 1, 4);
  const pucks = Array.from({ length: count }, (_, i) => newPuck(i));
  const sim = {
    puck: pucks[0],
    pucks,
    geo: null, // N각형 판이면 polyGeom 결과
    mallets: [],
    lastTouch: null, // 마지막으로 친 말렛 id
    lastTouchSpeed: 0,
    t: 0, // 판 시간(초). 같은 타격 묶기에 씁니다
    goal: RINK.GOAL,
    maxPuck: MAX_PUCK,
    friction: FRICTION
  };
  tuneSim(sim, cfg);
  if (opt.n >= 3) sim.geo = polyGeom(opt.n, sim.goal);
  return sim;
}
/** 경기 중이 아닐 때(대기실 데모) 난이도가 바뀌면 같은 판의 값만 바꿉니다. */
export function tuneSim(sim, cfg = {}) {
  if (Number.isFinite(cfg.goal)) sim.goal = clamp(cfg.goal, 0.2, 0.6);
  if (Number.isFinite(cfg.maxPuck)) sim.maxPuck = clamp(cfg.maxPuck, 2, 9);
  if (Number.isFinite(cfg.friction)) sim.friction = clamp(cfg.friction, 0, 1.5);
  return sim;
}

export function addMallet(sim, id, side, lane) {
  if (sim.geo) return addSeatMallet(sim, id, side);
  const r = regionOf(side, lane);
  const home = homeOf(side, lane);
  const m = { id, side, lane, ...r, x: home.x, z: home.z, px: home.x, pz: home.z, vx: 0, vz: 0, tx: home.x, tz: home.z, maxV: MAX_MALLET, assist: 0, hitT: -1 };
  sim.mallets.push(m);
  return m;
}

export function homeOf(side, lane) {
  const { L, W } = RINK;
  const x = lane === 'left' ? -W * 0.22 : lane === 'right' ? W * 0.22 : 0;
  return { x, z: side * (L / 2 - 0.2) };
}

export function placePuck(sim, x, z, p = sim.puck) {
  p.x = x;
  p.z = z;
  p.vx = 0;
  p.vz = 0;
  p.spin = 0;
  p.lastTouch = null;
  p.lastTouchSpeed = 0;
  if (p === sim.puck) {
    sim.lastTouch = null;
    sim.lastTouchSpeed = 0;
  }
}

function capPuck(p, max = MAX_PUCK) {
  const s = Math.hypot(p.vx, p.vz);
  if (s > max) {
    p.vx *= max / s;
    p.vz *= max / s;
  }
}

// 겨냥 도우미(쉬움·보통): 상대 쪽으로 보낸 퍽의 방향을 상대 골문 쪽으로 조금 꺾어 줍니다.
// 곧장 노린 골문과 옆 벽에 비친 골문(벽 맞혀 꺾어 넣기) 중 퍽이 가는 방향에 더 가까운 쪽으로 당기므로, 벽을 노린 슛도 살아 있습니다.
// 골문에서 너무 벗어난(80° 넘게) 패스·걷어내기는 건드리지 않습니다. m.assist = 0..1 (꺾는 비율)
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
function assistAim(sim, m, p) {
  const sp = Math.hypot(p.vx, p.vz);
  if (sp < 0.5 || p.vz * -m.side <= 0) return; // 상대 쪽으로 가는 퍽만
  const gz = -m.side * (RINK.L / 2);
  const span = sim.goal * 0.3;
  const gx = clamp(p.x * 0.35, -span, span); // 골문 안쪽, 퍽이 있는 쪽으로 살짝
  const cur = Math.atan2(p.vx, p.vz);
  let best = null;
  for (const tx of [gx, -RINK.W - gx, RINK.W - gx]) {
    const d = wrapAngle(Math.atan2(tx - p.x, gz - p.z) - cur);
    if (best === null || Math.abs(d) < Math.abs(best)) best = d;
  }
  if (best === null || Math.abs(best) > 1.4) return; // 이전 1.0 → 1.4 rad: 더 넓은 각도까지 도와줍니다
  const a = cur + best * clamp(m.assist, 0, 1);
  p.vx = Math.sin(a) * sp;
  p.vz = Math.cos(a) * sp;
}

// 기둥(점)과 퍽 충돌
function post(p, px, pz, events) {
  const dx = p.x - px;
  const dz = p.z - pz;
  const d = Math.hypot(dx, dz);
  if (d >= RINK.PR || d < 1e-9) return;
  const nx = dx / d;
  const nz = dz / d;
  p.x = px + nx * RINK.PR;
  p.z = pz + nz * RINK.PR;
  const vn = p.vx * nx + p.vz * nz;
  if (vn < 0) {
    p.vx -= (1 + E_POST) * vn * nx;
    p.vz -= (1 + E_POST) * vn * nz;
    if (-vn > 0.15) events.push({ type: 'post', speed: -vn, x: p.x, z: p.z });
  }
}

// 벽, 골문, 기둥. 골이 들어가면 들어간 쪽(side)을 돌려줍니다. N각형 판이면 들어간 자리 번호 + 1 입니다.
function walls(sim, p, events) {
  if (sim.geo) return wallsPoly(sim, p, events);
  const { W, L, PR } = RINK;
  const GOAL = sim.goal;
  const hw = W / 2;
  const hl = L / 2;
  const gh = GOAL / 2;
  // 옆 벽
  if (p.x < -hw + PR) {
    p.x = -hw + PR;
    if (p.vx < 0) {
      if (-p.vx > 0.12) events.push({ type: 'wall', speed: -p.vx, x: p.x, z: p.z });
      p.vx = -p.vx * E_WALL;
      p.vz *= 0.985;
    }
  } else if (p.x > hw - PR) {
    p.x = hw - PR;
    if (p.vx > 0) {
      if (p.vx > 0.12) events.push({ type: 'wall', speed: p.vx, x: p.x, z: p.z });
      p.vx = -p.vx * E_WALL;
      p.vz *= 0.985;
    }
  }
  const inMouth = Math.abs(p.x) < gh;
  for (const s of [1, -1]) {
    const edge = s * hl;
    if (s * p.z > hl - PR) {
      if (!inMouth) {
        p.z = edge - s * PR;
        if (s * p.vz > 0) {
          if (s * p.vz > 0.12) events.push({ type: 'wall', speed: s * p.vz, x: p.x, z: p.z });
          p.vz = -p.vz * E_WALL;
          p.vx *= 0.985;
        }
      } else {
        // 골문 기둥(양쪽 모서리)
        post(p, -gh, edge, events);
        post(p, gh, edge, events);
        if (s * p.z > hl) {
          // 골문 안쪽 벽(퍽이 미끄러져 들어가는 홈)
          p.x = clamp(p.x, -gh + PR, gh - PR);
          return s;
        }
      }
    }
  }
  return 0;
}

// 말렛을 목표 쪽으로 움직입니다(최고 속도 제한). 실제 위치 변화로 속도를 잽니다.
function moveMallets(sim, dt) {
  for (const m of sim.mallets) {
    m.px = m.x;
    m.pz = m.z;
    let tx;
    let tz;
    if (m.seat != null && sim.geo) [tx, tz] = clampSeat(sim.geo, m.seat, m.tx, m.tz);
    else {
      tx = clamp(m.tx, m.x0, m.x1);
      tz = clamp(m.tz, m.z0, m.z1);
    }
    let dx = tx - m.x;
    let dz = tz - m.z;
    const d = Math.hypot(dx, dz);
    const maxD = m.maxV * dt;
    if (d > maxD) {
      dx *= maxD / d;
      dz *= maxD / d;
    }
    m.x += dx;
    m.z += dz;
    // 속도는 조금 부드럽게(프레임 단위 떨림이 타구에 그대로 실리지 않게)
    const k = clamp(dt / 0.02, 0, 1);
    m.vx += (dx / Math.max(dt, 1e-4) - m.vx) * k;
    m.vz += (dz / Math.max(dt, 1e-4) - m.vz) * k;
  }
}

function malletHit(sim, m, mx, mz, events, p = sim.puck) {
  const R = RINK.PR + RINK.MR;
  const dx = p.x - mx;
  const dz = p.z - mz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= R * R) return;
  const d = Math.sqrt(d2) || 1e-6;
  const nx = d2 > 1e-12 ? dx / d : 0;
  const nz = d2 > 1e-12 ? dz / d : m.seat != null ? 0 : -m.side;
  // 겹친 만큼 퍽을 밀어냅니다(말렛은 움직이지 않는 무거운 물체)
  p.x = mx + nx * R;
  p.z = mz + nz * R;
  const rvx = p.vx - m.vx;
  const rvz = p.vz - m.vz;
  const vn = rvx * nx + rvz * nz;
  if (vn < 0) {
    p.vx -= (1 + E_MALLET) * vn * nx;
    p.vz -= (1 + E_MALLET) * vn * nz;
    // 비껴 맞으면 퍽이 돕니다(그림에만 씀)
    const vt = rvx * -nz + rvz * nx;
    p.spin += clamp(vt * 18, -40, 40);
    if (m.assist > 0) assistAim(sim, m, p);
    const shot = Math.hypot(p.vx, p.vz); // 속도 상한을 걸기 전 타구 속도(기록용)
    // 맞은 순간은 말렛 빠르기까지 허용(넘친 몫은 step 에서 곧 줄어듦). 어려움(예전)은 6.5m/s 그대로입니다.
    capPuck(p, Math.min(ABS_PUCK, Math.max(sim.maxPuck, Math.hypot(m.vx, m.vz) * 1.05)));
    const now = Math.hypot(p.vx, p.vz);
    const again = sim.t - m.hitT < RECONTACT && p.lastTouch === m.id; // 같은 타격이 이어지는 중
    if (-vn > 0.05) {
      m.hitT = sim.t;
      if (!again) events.push({ type: 'hit', id: m.id, pi: p.i, rel: -vn, speed: Math.min(now, sim.maxPuck), shot, x: p.x, z: p.z });
      p.lastTouch = m.id;
      p.lastTouchSpeed = now;
      if (p === sim.puck) {
        sim.lastTouch = m.id;
        sim.lastTouchSpeed = now;
      }
    }
  }
}

/**
 * dt 초만큼 진행. events 배열에 hit / wall / post / goal 을 넣습니다.
 * 빠른 말렛이 퍽을 뚫고 지나가지 않게 이동량에 맞춰 잘게 나눠 계산합니다.
 * 직사각형 판(퍽 하나)은 골이 들어가면 그 쪽(side)을 돌려주고 멈춥니다. N각형 판은 들어간 퍽만 꺼지고 나머지는 계속 갑니다.
 */
export function step(sim, dt, events) {
  // 말렛을 먼저 한 번에 옮기고, 작은 단계마다 그 사이를 보간합니다.
  const starts = sim.mallets.map((m) => [m.x, m.z]);
  moveMallets(sim, dt);
  const live = sim.pucks.filter((p) => p.live);
  if (!live.length) return 0;
  let maxMove = 0;
  for (const p of live) maxMove = Math.max(maxMove, Math.hypot(p.vx, p.vz) * dt);
  sim.mallets.forEach((m, i) => {
    maxMove = Math.max(maxMove, Math.hypot(m.x - starts[i][0], m.z - starts[i][1]));
  });
  const n = clamp(Math.ceil(maxMove / (RINK.PR * 0.35)), 2, 40);
  const h = dt / n;
  const fr = Math.exp(-sim.friction * h);
  const R = RINK.PR + RINK.MR;
  const over = Math.exp(-OVER_DECAY * h);
  for (let k = 1; k <= n; k++) {
    const u = k / n;
    sim.t += h;
    sim.mallets.forEach((m, i) => {
      m.cx = starts[i][0] + (m.x - starts[i][0]) * u;
      m.cz = starts[i][1] + (m.z - starts[i][1]) * u;
    });
    for (const p of live) {
      if (!p.live) continue;
      p.vx *= fr;
      p.vz *= fr;
      // 최고 속도를 넘친 몫만 빠르게 줄입니다(위 OVER_DECAY 설명).
      const sp = Math.hypot(p.vx, p.vz);
      if (sp > sim.maxPuck) {
        const k2 = (sim.maxPuck + (sp - sim.maxPuck) * over) / sp;
        p.vx *= k2;
        p.vz *= k2;
      }
      p.x += p.vx * h;
      p.z += p.vz * h;
      p.spin *= Math.exp(-1.2 * h);
      p.angle += p.spin * h;
      for (const m of sim.mallets) malletHit(sim, m, m.cx, m.cz, events, p);
      const g = walls(sim, p, events);
      if (g) {
        p.live = false;
        if (sim.geo) {
          events.push({ type: 'goal', seat: g - 1, pi: p.i, by: p.lastTouch, x: p.x, z: p.z, speed: Math.hypot(p.vx, p.vz) });
          continue;
        }
        events.push({ type: 'goal', side: g, x: p.x, z: p.z, speed: Math.hypot(p.vx, p.vz) });
        return g;
      }
      // 벽에 밀린 뒤에도 말렛과 겹치면 퍽이 벽과 말렛 사이에 낀 것입니다.
      // 퍽은 벽을 뚫을 수 없으니 말렛을 맞닿은 자리에서 멈춥니다(이 프레임 동안).
      sim.mallets.forEach((m, i) => {
        const dx = m.cx - p.x;
        const dz = m.cz - p.z;
        const d2 = dx * dx + dz * dz;
        if (d2 >= R * R * 0.998) return;
        const d = Math.sqrt(d2) || 1e-6;
        let nx;
        let nz;
        if (d2 > 1e-12) {
          nx = dx / d;
          nz = dz / d;
        } else if (m.seat != null && sim.geo) {
          nx = sim.geo.seats[m.seat].nx;
          nz = sim.geo.seats[m.seat].nz;
        } else {
          nx = 0;
          nz = m.side;
        }
        let bx = p.x + nx * R;
        let bz = p.z + nz * R;
        if (m.seat != null && sim.geo) [bx, bz] = clampSeat(sim.geo, m.seat, bx, bz);
        else {
          bx = clamp(bx, m.x0, m.x1);
          bz = clamp(bz, m.z0, m.z1);
        }
        m.x = bx;
        m.z = bz;
        starts[i][0] = bx;
        starts[i][1] = bz;
        m.cx = bx;
        m.cz = bz;
        m.vx *= 0.5;
        m.vz *= 0.5;
      });
    }
    if (live.length > 1) pucksCollide(live, events);
  }
  return 0;
}

// 퍽끼리 부딪힘(같은 무게, 조금 덜 튐). N각형 판에서 퍽이 여러 개일 때만 씁니다.
function pucksCollide(list, events) {
  const D = RINK.PR * 2;
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (!a.live) continue;
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j];
      if (!b.live) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const d2 = dx * dx + dz * dz;
      if (d2 >= D * D) continue;
      const d = Math.sqrt(d2) || 1e-6;
      const nx = d2 > 1e-12 ? dx / d : 1;
      const nz = d2 > 1e-12 ? dz / d : 0;
      const push = (D - d) / 2;
      a.x -= nx * push;
      a.z -= nz * push;
      b.x += nx * push;
      b.z += nz * push;
      const vn = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
      if (vn >= 0) continue;
      const j2 = (-(1 + E_POST) * vn) / 2;
      a.vx -= j2 * nx;
      a.vz -= j2 * nz;
      b.vx += j2 * nx;
      b.vz += j2 * nz;
      if (-vn > 0.2) events.push({ type: 'post', speed: -vn, x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 });
    }
  }
}

// ================================================================
// N각형 판(3명 이상 개인전)
// 자리 k 의 바깥쪽 법선 n_k 와 접선 t_k. 자리 0 은 화면 아래(n = +z), t 는 그 자리 사람이 가운데를 볼 때 오른쪽입니다.
// 자리 좌표 (u, v): u = t 방향(오른쪽 +), v = n 방향(내 골문 쪽 +). 세계 = u·t + v·n. 모든 자리가 같은 손잡이(거울 아님)입니다.
// ================================================================
export function seatFrame(k, n) {
  const a = (-2 * Math.PI * k) / n;
  return { nx: Math.sin(a), nz: Math.cos(a), tx: Math.cos(a), tz: -Math.sin(a) };
}
export const POLY = {
  MIN_APO: 0.75, // 가운데에서 골문 변까지 최소 거리(m). 사람이 적으면(3~5명) 이 값이 이기고, 모서리를 깎아 골문 변 길이를 맞춥니다
  EDGE_K: 2.6, // 골문 변 길이 = 골문 폭 × 2.6
  DEPTH_K: 0.42, // 말렛이 움직이는 영역 = 내 변에서 가운데 쪽으로 42%
  MIN_DEPTH: 0.42
};
/**
 * 정N각형 판 치수. 골문 변 길이는 늘 골문 폭 × 2.6 입니다.
 * 사람이 많으면 판이 커지고(apo = 변 길이에서 나옴), 적으면 MIN_APO 로 판 크기를 지키고 꼭짓점을 깎은 벽(모서리 벽)으로 막습니다.
 * apo: 가운데→골문 변, edge: 골문 변 길이(실제 벽), corner: 가운데→모서리 벽(깎지 않으면 꼭짓점 거리와 같음),
 * circ: 가운데→가장 먼 꼭짓점, inner: 말렛 영역 안쪽 선의 v, outline: 판 테두리 꼭짓점(세계 좌표, 각도 순)
 */
export function polyGeom(n, goal = RINK.GOAL) {
  const th = Math.PI / n;
  const edge = POLY.EDGE_K * goal;
  const apo = Math.max(POLY.MIN_APO, edge / 2 / Math.tan(th));
  const corner = apo * Math.cos(th) + (edge / 2) * Math.sin(th);
  const cut = corner < apo / Math.cos(th) - 1e-6;
  const circ = Math.hypot(apo, edge / 2);
  const depth = Math.min(apo * 0.62, Math.max(POLY.DEPTH_K * apo, POLY.MIN_DEPTH));
  const seats = Array.from({ length: n }, (_, k) => seatFrame(k, n));
  const G = { n, goal, apo, edge, corner, cut, circ, depth, inner: apo - depth, seats, th };
  // 테두리 꼭짓점: 자리마다 골문 변 양 끝(깎지 않았으면 이웃과 겹치므로 하나만)
  const pts = [];
  for (let k = 0; k < n; k++) for (const s of [-1, 1]) pts.push(seatToWorld(G, k, (s * edge) / 2, apo));
  pts.sort((p, q) => Math.atan2(p[1], p[0]) - Math.atan2(q[1], q[0]));
  G.outline = pts.filter((p, i) => {
    const q = pts[(i + 1) % pts.length];
    return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-4;
  });
  // 모서리 벽(이웃한 두 자리 법선의 가운데 방향)
  G.corners = cut
    ? seats.map((f, k) => {
      const g = seats[(k + 1) % n];
      const l = Math.hypot(f.nx + g.nx, f.nz + g.nz);
      return { nx: (f.nx + g.nx) / l, nz: (f.nz + g.nz) / l };
    })
    : [];
  return G;
}
/** 사람 수에 따른 퍽 개수(N각형 판): 4명까지 1개, 5~7명 2개, 8~10명 3개 */
export const puckCountFor = (n) => (n <= 4 ? 1 : n <= 7 ? 2 : 3);
export function seatToWorld(G, k, u, v) {
  const f = G.seats[k];
  return [u * f.tx + v * f.nx, u * f.tz + v * f.nz];
}
export function worldToSeat(G, k, x, z) {
  const f = G.seats[k];
  return [x * f.tx + z * f.tz, x * f.nx + z * f.nz];
}
/** 세계 좌표가 어느 자리 쐐기에 있는지(법선과 가장 가까운 자리) */
export function seatOfPoint(G, x, z) {
  let best = 0;
  let bv = -1e9;
  for (let k = 0; k < G.n; k++) {
    const f = G.seats[k];
    const v = x * f.nx + z * f.nz;
    if (v > bv) {
      bv = v;
      best = k;
    }
  }
  return best;
}
// 자리 영역(자리 좌표 u, v)을 이루는 반평면들: a·u + b·v ≤ c (a, b 는 단위 벡터). wall 은 진짜 벽(퍽이 튕기는 곳)인지.
//  내 골문 변(v ≤ apo), 안쪽 선(v ≥ inner), 이웃과의 경계(가운데에서 꼭짓점 방향으로 그은 선 둘), 모서리 벽 둘(깎았을 때)
export function seatPlanes(G) {
  const c = Math.cos(G.th);
  const s = Math.sin(G.th);
  const out = [
    { a: 0, b: 1, c: G.apo, wall: true, kind: 'goal' },
    { a: 0, b: -1, c: -G.inner, wall: false, kind: 'inner' },
    { a: c, b: -s, c: 0, wall: false, kind: 'side' },
    { a: -c, b: -s, c: 0, wall: false, kind: 'side' }
  ];
  if (G.cut) {
    out.push({ a: s, b: c, c: G.corner, wall: true, kind: 'corner' });
    out.push({ a: -s, b: c, c: G.corner, wall: true, kind: 'corner' });
  }
  return out;
}
/** 볼록 다각형(반평면 목록) 안으로 점을 넣습니다(inset 만큼 더 안쪽). 폰도 같은 함수를 씁니다. */
export function clampPlanes(planes, u, v, inset = 0) {
  for (let it = 0; it < 6; it++) {
    let moved = false;
    for (const P of planes) {
      const d = P.a * u + P.b * v - (P.c - inset);
      if (d > 1e-9) {
        u -= d * P.a;
        v -= d * P.b;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return [u, v];
}
// 자리 좌표에서 말렛 중심이 갈 수 있는 곳(내 영역 안, 말렛 반지름만큼 안쪽)으로 자릅니다.
function clampLocal(G, u, v, inset = RINK.MR) {
  if (!G.planes) G.planes = seatPlanes(G);
  return clampPlanes(G.planes, u, v, inset);
}
export function clampSeat(G, k, x, z, inset = RINK.MR) {
  const [u, v] = worldToSeat(G, k, x, z);
  const [cu, cv] = clampLocal(G, u, v, inset);
  return seatToWorld(G, k, cu, cv);
}
/** 반평면들이 만드는 볼록 다각형의 꼭짓점(자리 좌표). 각 변이 벽인지도 같이 돌려줍니다: [{ u, v, wall }] (wall = 이 꼭짓점→다음 꼭짓점 변) */
export function planesPolygon(planes, R = 10) {
  let poly = [[-R, -R], [R, -R], [R, R], [-R, R]];
  for (const P of planes) {
    const next = [];
    for (let i = 0; i < poly.length; i++) {
      const A = poly[i];
      const B = poly[(i + 1) % poly.length];
      const da = P.a * A[0] + P.b * A[1] - P.c;
      const db = P.a * B[0] + P.b * B[1] - P.c;
      if (da <= 0) next.push(A);
      if ((da <= 0) !== (db <= 0)) {
        const t = da / (da - db);
        next.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]);
      }
    }
    poly = next.filter((A, i) => {
      const B = next[(i + 1) % next.length];
      return Math.hypot(A[0] - B[0], A[1] - B[1]) > 1e-7;
    });
  }
  // 변마다 어느 반평면 위에 있는지(두 끝이 모두 그 선 위)
  return poly.map((A, i) => {
    const B = poly[(i + 1) % poly.length];
    const on = planes.find((P) => Math.abs(P.a * A[0] + P.b * A[1] - P.c) < 1e-6 && Math.abs(P.a * B[0] + P.b * B[1] - P.c) < 1e-6);
    return { u: A[0], v: A[1], wall: Boolean(on && on.wall), kind: on ? on.kind : '' };
  });
}
/** 내 영역 모양(자리 좌표). 폰이 그대로 그립니다. */
export function seatShape(G) {
  if (!G.planes) G.planes = seatPlanes(G);
  return planesPolygon(G.planes);
}
/** 폰 패드가 보여 주는 영역(자리 좌표). x = u, z = v. 내 영역의 바깥 상자입니다. */
export function seatPad(G) {
  const pts = seatShape(G);
  let x0 = 1e9;
  let x1 = -1e9;
  for (const p of pts) {
    x0 = Math.min(x0, p.u);
    x1 = Math.max(x1, p.u);
  }
  return { x0, x1, z0: G.inner, z1: G.apo };
}
/** 자리 좌표의 영역 꼭짓점 [[u, v], ...] (그리기용) */
export function seatTrap(G) {
  return seatShape(G).map((p) => [p.u, p.v]);
}
export function seatHome(G) {
  return { u: 0, v: G.apo - Math.min(0.2, G.depth * 0.45) };
}
/** 퍽을 다시 놓는 자리(그 사람 영역 가운데쯤, 자리 좌표) */
export function seatServe(G) {
  return { u: 0, v: G.inner + G.depth * 0.42 };
}
function addSeatMallet(sim, id, seat) {
  const G = sim.geo;
  const hm = seatHome(G);
  const [x, z] = seatToWorld(G, seat, hm.u, hm.v);
  const big = 1e3;
  const m = { id, seat, side: seat, lane: 'full', x0: -big, x1: big, z0: -big, z1: big, x, z, px: x, pz: z, vx: 0, vz: 0, tx: x, tz: z, maxV: MAX_MALLET, assist: 0, hitT: -1 };
  sim.mallets.push(m);
  return m;
}
function wallsPoly(sim, p, events) {
  const G = sim.geo;
  const { PR } = RINK;
  const gh = sim.goal / 2;
  const lim = G.apo - PR;
  for (let k = 0; k < G.n; k++) {
    const f = G.seats[k];
    const v = p.x * f.nx + p.z * f.nz;
    if (v <= lim) continue;
    const u = p.x * f.tx + p.z * f.tz;
    if (Math.abs(u) >= gh) {
      p.x -= (v - lim) * f.nx;
      p.z -= (v - lim) * f.nz;
      const vn = p.vx * f.nx + p.vz * f.nz;
      if (vn > 0) {
        if (vn > 0.12) events.push({ type: 'wall', speed: vn, x: p.x, z: p.z });
        const vt = (p.vx * f.tx + p.vz * f.tz) * 0.985;
        const nv = -vn * E_WALL;
        p.vx = vt * f.tx + nv * f.nx;
        p.vz = vt * f.tz + nv * f.nz;
      }
    } else {
      const [ax, az] = seatToWorld(G, k, -gh, G.apo);
      const [bx, bz] = seatToWorld(G, k, gh, G.apo);
      post(p, ax, az, events);
      post(p, bx, bz, events);
      const v2 = p.x * f.nx + p.z * f.nz;
      if (v2 > G.apo) {
        const u2 = clamp(p.x * f.tx + p.z * f.tz, -gh + PR, gh - PR);
        [p.x, p.z] = seatToWorld(G, k, u2, v2);
        return k + 1;
      }
    }
  }
  // 모서리 벽(꼭짓점을 깎은 곳)
  const cl = G.corner - PR;
  for (const w of G.corners) {
    const d = p.x * w.nx + p.z * w.nz;
    if (d <= cl) continue;
    p.x -= (d - cl) * w.nx;
    p.z -= (d - cl) * w.nz;
    const vn = p.vx * w.nx + p.vz * w.nz;
    if (vn > 0) {
      if (vn > 0.12) events.push({ type: 'wall', speed: vn, x: p.x, z: p.z });
      const tx = -w.nz;
      const tz = w.nx;
      const vt = (p.vx * tx + p.vz * tz) * 0.985;
      const nv = -vn * E_WALL;
      p.vx = vt * tx + nv * w.nx;
      p.vz = vt * tz + nv * w.nz;
    }
  }
  return 0;
}

/**
 * N각형 판의 CPU·봇 판단(시험용 봇과 연결이 끊긴 자리 자동 수비만 씁니다). 자리 좌표에서 생각하고 세계 좌표로 돌려줍니다.
 * 가장 급한 퍽(내 골 쪽으로 오거나 내 영역에 있는 것)을 골라 막기 · 치기 · 지키기 중 하나를 합니다.
 */
export function aiTargetPoly(sim, m, ai) {
  const G = sim.geo;
  const k = m.seat;
  const { PR, MR } = RINK;
  const out = (u, v) => seatToWorld(G, k, u, v);
  const home = seatHome(G);
  const [mu, mv] = worldToSeat(G, k, m.x, m.z);
  let best = null;
  let bestScore = -1e9;
  for (const p of sim.pucks) {
    if (!p.live) continue;
    const [u, v] = worldToSeat(G, k, p.x, p.z);
    const [vu, vv] = worldToSeat(G, k, p.vx, p.vz);
    const score = v + Math.max(0, vv) * 0.45 - Math.abs(u) * 0.2;
    if (score > bestScore) {
      bestScore = score;
      best = { u, v, vu, vv, p };
    }
  }
  if (!best) {
    ai.state = 'home';
    const [x, z] = out(home.u, home.v);
    return { x, z };
  }
  const { u, v, vu, vv } = best;
  const speed = Math.hypot(vu, vv);
  const h = G.edge / 2;
  // 퍽이 이미 내 말렛보다 내 골 쪽에 있으면 비켜서서 기다립니다(앞에서 치면 내 골문으로 밀어 넣음).
  if (v - mv > -MR * 0.3 && Math.abs(u - mu) < PR + MR + 0.05 && (vv > 0.3 || v > G.apo - 0.25)) {
    ai.state = 'dodge';
    const sx = Math.sign(mu - u) || 1;
    const [x, z] = out(u + sx * (PR + MR + 0.08), mv - 0.04);
    return { x, z };
  }
  // 막기: 내 골 쪽으로 빠르게 오면 지나갈 자리를 예측해 미리 갑니다.
  if (vv > 0.9 && (speed > 1.5 || v < G.inner)) {
    if (ai.state !== 'defend') ai.err = gauss() * ai.defErr;
    ai.state = 'defend';
    const t = clamp((home.v - v) / vv, 0, 1.6);
    let x = clamp(u + vu * t, -h, h);
    x = x * 0.8 + ai.err * clamp(speed / 3, 0.3, 1.5);
    const [wx, wz] = out(x, home.v);
    return { x: wx, z: wz };
  }
  // 치기: 내 영역에 있으면 퍽 뒤로 돌아가서 다른 사람 골문 쪽으로 밀어 칩니다.
  if (v > G.inner - PR) {
    if (ai.state !== 'attack' && ai.state !== 'strike') {
      ai.state = 'attack';
      let tk = Math.floor(Math.random() * (G.n - 1));
      if (tk >= k) tk += 1;
      ai.target = tk;
      ai.aimX = (Math.random() - 0.5) * sim.goal * 0.7 + gauss() * ai.aimErr;
    }
    const dist = Math.hypot(mu - u, mv - v);
    const lead = clamp(dist / (ai.maxV * 1.3), 0, 0.3);
    const qu = u + vu * lead;
    const qv = v + vv * lead;
    const [gx, gz] = seatToWorld(G, ai.target == null ? (k + 1) % G.n : ai.target, ai.aimX || 0, G.apo);
    const [au, av] = worldToSeat(G, k, gx, gz);
    let du = au - qu;
    let dv = av - qv;
    const dl = Math.hypot(du, dv) || 1;
    du /= dl;
    dv /= dl;
    const ru = mu - qu;
    const rv = mv - qv;
    const along = ru * du + rv * dv;
    const off = Math.abs(ru * -dv + rv * du);
    if (ai.state === 'strike' || (along < -(PR + MR) * 0.6 && off < 0.06)) {
      ai.state = 'strike';
      const reach = 0.12 + 0.2 * ai.aggro;
      if (along > 0.03 || dist > 0.4) ai.state = 'attack';
      const [x, z] = out(qu + du * reach, qv + dv * reach);
      return { x, z };
    }
    if (along > -0.01) {
      const clearX = PR + MR + 0.07;
      const sideSign = Math.sign(mu - qu) || 1;
      if (Math.abs(mu - qu) < clearX - 0.025) {
        const [x, z] = out(qu + sideSign * clearX, mv);
        return { x, z };
      }
      const [x, z] = out(qu + sideSign * clearX, qv + (PR + MR + 0.05));
      return { x, z };
    }
    const [x, z] = out(qu - du * (PR + MR + 0.03), qv - dv * (PR + MR + 0.03));
    return { x, z };
  }
  // 지키기: 골문 앞에서 퍽을 따라 좌우로.
  ai.state = 'guard';
  const [x, z] = out(clamp(u * 0.5, -h, h), home.v);
  return { x, z };
}

// ---------- 예측(인공지능용): 벽에 튕기는 직선 운동으로 z = zLine 을 지나는 x 와 시간 ----------
export function predictCross(p, zLine, maxT = 2) {
  const { W, PR } = RINK;
  if (Math.abs(p.vz) < 1e-3) return null;
  const t = (zLine - p.z) / p.vz;
  if (t < 0 || t > maxT) return null;
  // 마찰은 짧은 시간이라 무시. 옆 벽 반사는 접어서 계산합니다.
  const span = W - 2 * PR;
  let x = p.x + p.vx * t * 0.97 + span / 2;
  const period = 2 * span;
  x = ((x % period) + period) % period;
  if (x > span) x = period - x;
  return { x: x - span / 2, t };
}

/**
 * CPU·봇이 함께 쓰는 판단: 말렛 m 이 지금 가려는 곳.
 * ai: { maxV, aimErr, defErr, aggro, state, aimX, bank, err } — 판단 사이에 이어지는 기억.
 */
const gauss = () => (Math.random() + Math.random() + Math.random() + Math.random() - 2) / 0.577;
export function aiTarget(sim, m, ai) {
  const { L, W, PR, MR } = RINK;
  const p = sim.puck;
  const s = m.side;
  const homeZ = s * (L / 2 - 0.17);
  const lanePad = m.lane === 'full' ? 0 : MR;
  const inLane = p.x >= m.x0 - MR - lanePad && p.x <= m.x1 + MR + lanePad;
  const mine = s * p.z > -PR; // 우리 쪽 반(가운데 줄 위의 퍽은 양쪽 다 노림)
  const toward = s * p.vz; // 우리 골 쪽으로 오는 속도(+)
  const speed = Math.hypot(p.vx, p.vz);
  const cx = (lo, hi, v) => clamp(v, lo, hi);

  if (!p.live) {
    ai.state = 'home';
    const h = homeOf(s, m.lane);
    return { x: h.x, z: h.z };
  }
  // 퍽이 이미 말렛보다 우리 골 쪽(뒤)에 있으면 앞에서 건드리지 않게 옆으로 비켜서서 기다립니다.
  // (앞에서 치면 우리 골문으로 밀어 넣게 됩니다)
  const behindMe = s * (p.z - m.z) > -MR * 0.3;
  const near = Math.abs(p.x - m.x) < PR + MR + 0.05;
  if (behindMe && near && (toward > 0.3 || s * p.z > L / 2 - 0.3)) {
    ai.state = 'dodge';
    let sx = Math.sign(m.x - p.x) || 1;
    if (m.x + sx * 0.12 < m.x0 || m.x + sx * 0.12 > m.x1) sx = -sx;
    return { x: cx(m.x0, m.x1, p.x + sx * (PR + MR + 0.08)), z: clamp(m.z - s * 0.04, m.z0, m.z1) };
  }
  // 1) 빠르게 우리 골 쪽으로 오면 막기: 지나갈 자리를 예측해 미리 갑니다(예측에는 실수가 섞입니다).
  if (toward > 0.9 && (speed > 1.6 || !mine)) {
    if (ai.state !== 'defend') ai.err = gauss() * ai.defErr;
    ai.state = 'defend';
    const cross = predictCross(p, homeZ, 1.6);
    let x = cross ? cross.x : p.x;
    // 골문 쪽으로 조금 당겨 서서 각을 좁힙니다.
    x = x * 0.82 + ai.err * clamp(speed / 3, 0.3, 1.5);
    return { x: cx(m.x0, m.x1, x), z: homeZ };
  }
  // 2) 우리 쪽에 있고 내 레인이면 공격: 퍽이 갈 자리 뒤로 돌아가서 상대 골 쪽으로 밀어 칩니다.
  if (mine && inLane) {
    if (ai.state !== 'attack' && ai.state !== 'strike') {
      ai.state = 'attack';
      // 겨냥: 골문 안 아무 데나, 가끔은 옆 벽을 맞혀 꺾어 넣기
      ai.bank = Math.random() < 0.25 ? (Math.random() < 0.5 ? -1 : 1) : 0;
      ai.aimX = (Math.random() - 0.5) * (sim.goal * 0.75) + gauss() * ai.aimErr;
    }
    // 움직이는 퍽은 말렛이 닿을 즈음의 자리를 노립니다.
    const dist = Math.hypot(m.x - p.x, m.z - p.z);
    const lead = clamp(dist / (ai.maxV * 1.3), 0, 0.3);
    const qx = clamp(p.x + p.vx * lead, -W / 2 + PR, W / 2 - PR);
    const qz = p.z + p.vz * lead;
    const gz = -s * (L / 2);
    const ax = ai.bank ? ai.bank * W - ai.aimX : ai.aimX; // 벽 반사: 거울에 비친 골문을 겨냥
    let dx = ax - qx;
    let dz = gz - qz;
    const dl = Math.hypot(dx, dz) || 1;
    dx /= dl;
    dz /= dl;
    const behindX = qx - dx * (PR + MR + 0.03);
    const behindZ = qz - dz * (PR + MR + 0.03);
    // 말렛이 퍽 뒤(겨냥선 뒤쪽)에 있는지
    const rx = m.x - qx;
    const rz = m.z - qz;
    const along = rx * dx + rz * dz; // 음수면 뒤
    const off = Math.abs(rx * -dz + rz * dx);
    if (ai.state === 'strike' || (along < -(PR + MR) * 0.6 && off < 0.06)) {
      ai.state = 'strike';
      // 퍽을 지나쳐 밀어 넣습니다. 세게 칠수록 더 멀리 지나쳐 갑니다.
      const reach = 0.12 + 0.2 * ai.aggro;
      if (along > 0.03 || dist > 0.4) ai.state = 'attack';
      return { x: cx(m.x0, m.x1, qx + dx * reach), z: clamp(qz + dz * reach, m.z0, m.z1) };
    }
    // 레인 경계 때문에 퍽 뒤로 갈 수 없으면(퍽이 가운데 줄 위) 지금 자리에서 그대로 밀어 칩니다.
    if (Math.abs(cx(m.x0, m.x1, behindX) - behindX) > 0.015 && dist < 0.5) {
      ai.state = 'attack';
      const ux = (qx - m.x) / (dist || 1);
      const uz = (qz - m.z) / (dist || 1);
      // 우리 골 쪽으로 밀게 되면 밀지 않고 퍽 뒤쪽(우리 골 쪽)으로 먼저 돌아갑니다.
      if (uz * s > -0.15) {
        return { x: cx(m.x0, m.x1, qx + (Math.sign(m.x - qx) || 1) * (PR + MR + 0.05)), z: clamp(qz + s * (PR + MR + 0.06), m.z0, m.z1) };
      }
      return { x: cx(m.x0, m.x1, qx + ux * 0.15), z: clamp(qz + uz * 0.15, m.z0, m.z1) };
    }
    // 퍽과 상대 골 사이에 끼어 있으면 옆으로 돌아 들어갑니다.
    if (along > -0.01) {
      const clearX = PR + MR + 0.07;
      let sideSign = Math.sign(m.x - qx) || (qx > 0 ? -1 : 1);
      // 벽이나 레인 끝이라 그쪽으로 비켜설 수 없으면 반대쪽으로 돕니다.
      if (qx + sideSign * clearX < m.x0 || qx + sideSign * clearX > m.x1) sideSign = -sideSign;
      const sx = cx(m.x0, m.x1, qx + sideSign * clearX);
      // 먼저 지금 깊이에서 옆으로 비켜선 다음(퍽을 우리 골 쪽으로 밀지 않게) 뒤로 내려갑니다.
      if (Math.abs(m.x - qx) < clearX - 0.025) return { x: sx, z: clamp(m.z, m.z0, m.z1) };
      return { x: sx, z: clamp(qz + s * (PR + MR + 0.05), m.z0, m.z1) };
    }
    return { x: cx(m.x0, m.x1, behindX), z: clamp(behindZ, m.z0, m.z1) };
  }
  // 3) 그 밖에는 골문 앞에서 퍽을 따라 좌우로 지킵니다.
  ai.state = 'guard';
  const gx = p.x * (m.lane === 'full' ? 0.55 : 0.8);
  const fwd = mine ? 0.0 : 0.08 * ai.aggro;
  return { x: cx(m.x0, m.x1, gx), z: homeZ - s * fwd };
}
