// 동네 축구 경기 계산(순수 .mjs, DOM 없음, 씨앗 난수). 공 물리, 선수 움직임, CPU, 골·아웃·재개, 시계, 전·후반을 모두 여기서 합니다.
//
// 좌표: 미터. x = 경기장 긴 쪽(화면 가로), z = 짧은 쪽(+z 가 카메라 쪽), y = 높이. 선수 방향 face 는 (cos, sin) = (x, z).
// 팀 0 은 전반에 +x 쪽 골대를 공격하고 후반에 바뀝니다(dir[]). 사람 조작은 항상 화면 기준(스틱 오른쪽 = +x).
// 오픈소스 엔진은 쓰지 않았습니다(라이선스·크기·DOM 의존 때문). 공 물리는 직접 쓴 것입니다: 중력·바운스·구름 마찰, 골대(기둥·크로스바·그물), 골 판정은 선분 통과 검사.
//
// 쓰는 법: const m = new Match({ seed, difficulty, halfSec, teams: [seats0, seats1] }); 매 1/60초 m.step(1/60);
//   m.setInput(id, { mx, mz, sprint }) 스틱·대시, m.act(id, 'pass'|'shoot'|'tackle'|'slide', power) 단추, m.drain() 으로 이벤트(소리·진동·자막용)를 비웁니다.
export const PITCH = { L: 64, W: 40, HL: 32, HW: 20, GW: 7, GH: 2.4, GD: 2.2, R: 0.22, BOX_D: 8, BOX_HW: 10, SIX_D: 3, SIX_HW: 5, CIRCLE: 5 };
const { HL, HW, GW, GH, GD, R } = PITCH;
const G = 12; // 중력(조금 가볍게: 공이 둥실 떠 보이지 않게)
const ROLL_F = 1.8; // 구름 마찰: 감속 = F + D·속도
const ROLL_D = 0.4;
const AIR_D = 0.12;
const RESTITUTION = 0.55;
const POST_R = 0.08;
const RUN = 6.3; // 달리기 최고 속도(m/s)
const SPRINT_MUL = 1.18;
const ACCEL = 18;
const TACKLE_SEC = 0.30, SLIDE_SEC = 0.58;
const HOLD_DIST = 0.58; // 공 가진 사람 앞 공의 거리
const PICK_R = 0.85;
const GK_R = 1.35;
const HUMAN_STALE = 0.45; // 스틱 값이 이 시간(초) 넘게 안 오면 멈춘 것으로 봄
export const KICKOFF_WAIT = 0.9;
export const GOAL_SEC = 4.2;
export const HALF_BREAK = 4;

/** 난이도: CPU 의 강함(speed 달리기 배율, react 판단 간격, shotErr 슛 오차, gkSave 골키퍼 막기, tackle 뺏기 세기)과 사람 도움(assist 슛 자동 조준, pick 공 줍는 거리 보너스) */
export const DIFF = {
  easy: { speed: 0.84, react: 0.42, shotErr: 0.2, shotRange: 18, gkSave: 0.4, tackle: 0.6, assist: 0.78, pick: 0.3 },
  normal: { speed: 0.93, react: 0.3, shotErr: 0.11, shotRange: 20, gkSave: 0.55, tackle: 0.9, assist: 0.55, pick: 0.12 },
  hard: { speed: 1.02, react: 0.18, shotErr: 0.05, shotRange: 22, gkSave: 0.8, tackle: 1.2, assist: 0.35, pick: 0 }
};

export function mulberry32(a) {
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const hyp = Math.hypot;
const angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 1e-9 ? clamp(((px - ax) * dx + (pz - az) * dz) / l2, 0, 1) : 0;
  return hyp(px - (ax + dx * t), pz - (az + dz * t));
}

// dv/dt = -F - Dv 를 적분한 이동 거리로부터 발사 속도를 역산한다.
// 받는 지점에서도 약 8m/s를 유지하므로 긴 패스가 중간에 멈추지 않는다.
function groundPass(distance) {
  const end = 8, c = ROLL_F / ROLL_D;
  let speed = end + ROLL_D * distance;
  for (let i = 0; i < 3; i++) {
    const time = Math.log((speed + c) / (end + c)) / ROLL_D;
    const traveled = (speed - end) / ROLL_D - c * time;
    speed += (distance - traveled) * (ROLL_D + ROLL_F / speed);
  }
  return { speed, time: Math.log((speed + c) / (end + c)) / ROLL_D };
}

// 포지션별 기본 자리(u: 자기 골대에서 상대 골대까지 0~1, v: 폭 -1~1)
const ROLE_U = { GK: 0.035, DF: 0.24, MF: 0.46, FW: 0.68 };
const ROLE_K = { GK: 0, DF: 0.42, MF: 0.6, FW: 0.5 }; // 공 위치를 따라 라인이 움직이는 정도
function roleV(i, n) {
  if (n <= 1) return 0;
  const s = Math.min(0.55, 0.28 + 0.12 * (n - 1));
  return -s + (2 * s * i) / (n - 1);
}

export class Match {
  constructor(o = {}) {
    this.rng = mulberry32((o.seed ?? 1) >>> 0);
    this.diffName = DIFF[o.difficulty] ? o.difficulty : 'normal';
    this.D = DIFF[this.diffName];
    this.halfSec = o.halfSec ?? 90;
    this.dir = [1, -1];
    this.score = [0, 0];
    this.goals = []; // { team, id, own, half, t }
    this.half = 1;
    this.t = 0; // 이번 반 시계(초)
    this.now = 0; // 흐른 시간 전체(입력 신선도 확인용)
    this.phase = 'kickoff'; // kickoff | live | goal | halftime | fulltime
    this.phaseT = 0;
    this.events = [];
    this.restrict = -1; // 이 팀만 공을 건드릴 수 있음(재개 직후 첫 킥까지)
    this.restrictT = 0;
    this.restart = null; // { kind, team, id }
    this.extra = 0;
    this.lastGoal = null;
    this.inNet = false;
    this.kickoffTeam = o.kickoffTeam ?? 0;
    this.ball = { x: 0, y: R, z: 0, vx: 0, vy: 0, vz: 0, holder: -1, lastTouch: -1, lastTeam: -1, passTo: -1, passT: 0, spin: 0, spinX: 0, spinZ: 0 };
    this.players = [];
    const teams = o.teams || [defaultSeats(), defaultSeats()];
    for (let tm = 0; tm < 2; tm++) {
      const seats = teams[tm];
      const rn = {};
      for (const s of seats) rn[s.role] = (rn[s.role] || 0) + 1;
      const ri = {};
      seats.forEach((s, k) => {
        const i = (ri[s.role] = (ri[s.role] ?? -1) + 1);
        this.players.push({
          id: this.players.length, team: tm, role: s.role, ri: i, rn: rn[s.role], num: s.num ?? k + 1, slot: s.slot ?? null,
          human: s.slot != null, away: false,
          x: 0, z: 0, vx: 0, vz: 0, face: tm === 0 ? 0 : Math.PI,
          in: { mx: 0, mz: 0, sprint: false, at: -9 }, stam: 1, sprinting: false, lock: 0,
          kickT: 0, stunT: 0, noPick: 0, imm: 0, thinkT: this.rng() * 0.3, holdT: 0, kickBuf: null, tx: 0, tz: 0, sprintAI: false,
          dash: 0, tackle: 0, slide: 0, tackleCd: 0, slideCd: 0, challengeWon: false,
          cele: 0, dive: 0, diveDir: 0, saveT: 0, hits: { shots: 0, passes: 0, completed: 0, tackles: 0, goals: 0 }
        });
      });
    }
    this.setupKickoff(this.kickoffTeam);
  }

  // ---------- 보조 ----------
  attackDir(team) { return this.dir[team]; }
  ownGoalX(team) { return -this.dir[team] * HL; }
  oppGoalX(team) { return this.dir[team] * HL; }
  /** 팀 기준 0~1: 자기 골대에서 상대 골대 쪽으로 어디쯤인지 */
  uOf(team, x) { return clamp((x * this.dir[team] + HL) / PITCH.L, 0, 1); }
  emit(e) { this.events.push(e); }
  drain() { const e = this.events; this.events = []; return e; }
  get holder() { return this.ball.holder >= 0 ? this.players[this.ball.holder] : null; }
  mates(p) { return this.players.filter((q) => q.team === p.team && q !== p); }
  foes(p) { return this.players.filter((q) => q.team !== p.team); }
  isHumanCtl(p) { return p.human && !p.away; }

  formPos(p, shift = true) {
    const tm = p.team;
    const b = this.ball;
    const bu = this.uOf(tm, b.x);
    const mine = this.holder && this.holder.team === tm;
    let u = ROLE_U[p.role];
    let v = roleV(p.ri, p.rn);
    if (shift && p.role !== 'GK') {
      u += (bu - 0.5) * ROLE_K[p.role] + (mine ? 0.1 : -0.02);
      if (p.role === 'DF') u = clamp(u, 0.14, 0.52);
      else if (p.role === 'MF') u = clamp(u, 0.28, 0.72);
      else u = clamp(u, 0.36, 0.9);
      v = v * (mine ? 1.15 : 0.9) + (b.z / HW) * 0.25;
      if (mine && this.holder !== p) v -= (this.holder.z / HW) * 0.2;
      v = clamp(v, -0.9, 0.9);
    }
    return { x: this.dir[tm] * (u * PITCH.L - HL), z: v * (HW - 3) };
  }

  // ---------- 킥오프 ----------
  setupKickoff(team) {
    const b = this.ball;
    Object.assign(b, { x: 0, y: R, z: 0, vx: 0, vy: 0, vz: 0, holder: -1, passTo: -1, passT: 0, spin: 0 });
    this.inNet = false;
    for (const p of this.players) {
      const f = this.formPos(p, false);
      const u = Math.min(this.uOf(p.team, f.x), 0.46);
      p.x = this.dir[p.team] * (u * PITCH.L - HL);
      p.z = f.z;
      if (p.team !== team && hyp(p.x, p.z) < PITCH.CIRCLE) p.x = -this.dir[p.team] * PITCH.CIRCLE;
      p.vx = p.vz = 0;
      p.face = this.dir[p.team] > 0 ? 0 : Math.PI;
      p.kickT = p.stunT = p.noPick = p.imm = p.cele = p.dive = 0;
      p.tackle = p.slide = p.tackleCd = p.slideCd = p.dash = 0;
      p.sprinting = p.challengeWon = false;
      p.kickBuf = null;
      p.holdT = 0;
      p.thinkT = this.rng() * 0.3;
    }
    // 킥오프 선수: 그 팀의 가장 앞(FW) 한 명을 공 옆에
    const fw = this.players.filter((p) => p.team === team && p.role !== 'GK').sort((a, c) => ROLE_U[c.role] - ROLE_U[a.role] || a.id - c.id)[0];
    fw.x = -this.dir[team] * 0.7;
    fw.z = 0;
    fw.face = this.dir[team] > 0 ? 0 : Math.PI;
    this.restrict = team;
    this.restrictT = 6;
    this.restart = { kind: 'kickoff', team, id: fw.id };
    this.phase = 'kickoff';
    this.phaseT = 0;
    this.lastTeamTouched = -1;
  }

  startPlay() {
    if (this.phase !== 'kickoff') return;
    this.phase = 'live';
    this.phaseT = 0;
    this.emit({ type: 'whistle', kind: this.t === 0 && this.half === 1 && !this.goals.length ? 'start' : 'short' });
    const r = this.restart;
    if (r) { const p = this.players[r.id]; this.giveBall(p); this.useBufferedKick(p); }
  }

  giveBall(p) {
    const b = this.ball;
    if (b.passTo >= 0 && b.lastTeam === p.team && b.lastTouch !== p.id) {
      this.players[b.lastTouch].hits.completed++;
      this.emit({ type: 'receive', id: p.id, from: b.lastTouch });
    }
    b.passTo = -1; b.passT = 0;
    b.holder = p.id;
    b.lastTouch = p.id;
    b.lastTeam = p.team;
    p.holdT = 0;
    p.imm = 0.3;
    this.placeBallAtHolder(p);
  }
  placeBallAtHolder(p) {
    const b = this.ball;
    b.x = p.x + Math.cos(p.face) * HOLD_DIST;
    b.z = p.z + Math.sin(p.face) * HOLD_DIST;
    b.y = R;
    b.vx = p.vx; b.vz = p.vz; b.vy = 0;
  }

  // ---------- 입력 ----------
  setInput(id, inp) {
    const p = this.players[id];
    if (!p) return;
    const mag = hyp(inp.mx || 0, inp.mz || 0);
    const k = mag > 1 ? 1 / mag : 1;
    p.in = { mx: (inp.mx || 0) * k, mz: (inp.mz || 0) * k, sprint: Boolean(inp.sprint), at: this.now };
  }
  humanAim(p) {
    const fresh = this.now - p.in.at < HUMAN_STALE;
    const mag = fresh ? hyp(p.in.mx, p.in.mz) : 0;
    if (mag > 0.25) return { x: p.in.mx / mag, z: p.in.mz / mag, stick: true };
    return { x: Math.cos(p.face), z: Math.sin(p.face), stick: false };
  }
  // 패스는 미리 눌러 원터치로 연결할 수 있다. 그 순간 겨눈 방향을 보존한다.
  act(id, kind, power = 0.6) {
    const p = this.players[id];
    if (!p || (this.phase !== 'live' && this.phase !== 'kickoff')) return false;
    if (kind === 'tackle' || kind === 'slide') return this.challenge(p, kind);
    if (kind !== 'pass' && kind !== 'shoot') return false;
    if (this.phase === 'kickoff' && this.restart?.id !== id) return false;
    const b = this.ball;
    const ready = p.noPick <= 0 && p.stunT <= 0 && p.slide <= 0.18 && p.tackle <= 0.12;
    const near = b.holder < 0 && b.y < 1.2 && (this.restrict < 0 || this.restrict === p.team)
      && hyp(b.x - p.x, b.z - p.z) < (b.passTo === id ? 1.55 : 1.1 + this.D.pick);
    p.kickBuf = { kind, power, aim: this.humanAim(p), t: kind === 'pass' ? 0.55 : 0.35 };
    if (this.phase !== 'live' || !ready || !(b.holder === id || near)) return false;
    if (near) this.giveBall(p);
    this.useBufferedKick(p);
    return true;
  }

  useBufferedKick(p) {
    const k = p.kickBuf;
    if (!k || p.slide > 0.18 || p.tackle > 0.12 || p.stunT > 0 || p.noPick > 0) return;
    if (k.kind === 'pass') this.doPass(p, null, k.aim);
    else this.doShoot(p, clamp(k.power, 0.15, 1), k.aim, true);
  }

  // 가까운 공은 살짝 앞질러 겨누되, 동작이 시작되면 방향을 고정한다.
  challenge(p, kind) {
    const slide = kind === 'slide';
    if (this.phase !== 'live' || this.restrict >= 0 || this.holder?.team === p.team ||
        p.stunT > 0 || p.noPick > 0 || (slide ? p.slideCd : p.tackleCd) > 0) return false;
    const b = this.ball, aim = this.humanAim(p);
    const dx = b.x - p.x, dz = b.z - p.z, d = hyp(dx, dz);
    const aligned = !aim.stick || aim.x * dx + aim.z * dz > 0.42 * d;
    if (d < (slide ? 5 : 2.8) && aligned && d > 0.01) {
      const lead = clamp((d - 1.2) / 12, 0, slide ? 0.22 : 0.09);
      p.face = Math.atan2(dz + b.vz * lead, dx + b.vx * lead);
    } else p.face = Math.atan2(aim.z, aim.x);
    p.slide = slide ? SLIDE_SEC : 0;
    p.tackle = slide ? 0 : TACKLE_SEC;
    p.tackleCd = Math.max(p.tackleCd, slide ? 0.95 : 0.9);
    p.slideCd = Math.max(p.slideCd, slide ? 1.8 : 0.45);
    p.challengeWon = false;
    p.kickBuf = null;
    this.emit({ type: 'challenge', id: p.id, kind });
    if (this.holder && this.inReach(p)) this.steal(p, this.holder, kind);
    return true;
  }

  inReach(p) {
    const b = this.ball;
    if (p.challengeWon || (p.slide <= 0.12 && p.tackle <= 0.07) || b.y > 0.8 || this.holder?.imm > 0) return false;
    const dx = b.x - p.x, dz = b.z - p.z, d = hyp(dx, dz);
    return d < (p.slide > 0 ? 1.45 : 1.55) &&
      (d < 0.4 || dx * Math.cos(p.face) + dz * Math.sin(p.face) > 0.48 * d);
  }

  steal(p, h, kind) {
    h.noPick = 0.8; h.stunT = 0.45; h.kickBuf = null;
    p.challengeWon = true;
    p.hits.tackles++;
    this.giveBall(p);
    p.imm = 0.6;
    this.emit({ type: 'tackle', id: p.id, from: h.id, kind });
  }

  // ---------- 차기 ----------
  kickBall(p, vx, vz, vy, kind) {
    const b = this.ball;
    b.holder = -1;
    b.vx = vx; b.vz = vz; b.vy = vy;
    if (b.y < R + 0.01) b.y = R;
    p.noPick = 0.45;
    p.kickT = 0.3;
    p.holdT = 0;
    p.kickBuf = null;
    b.lastTouch = p.id;
    b.lastTeam = p.team;
    if (this.restrict === p.team || this.restrictT <= 0) { this.restrict = -1; }
    this.restart = null;
    b.passTo = -1;
    b.passT = 0;
    this.emit({ type: 'kick', id: p.id, kind, power: clamp(hyp(vx, vz) / 26, 0, 1) });
  }

  // 달리는 동료의 도착점과 공의 구르는 시간을 함께 추정한다.
  passPlan(q) {
    const b = this.ball;
    let x = q.x, z = q.z;
    let roll = groundPass(hyp(x - b.x, z - b.z));
    const human = this.isHumanCtl(q);
    const mag = human && this.now - q.in.at < HUMAN_STALE ? hyp(q.in.mx, q.in.mz) : 0;
    // 출발하거나 방향을 바꾸는 순간에도 스틱과 현재 속도 사이의 가속 거리를 반영한다.
    const sprint = q.in.sprint && q.stam > 0.04 && q.lock <= 0;
    const scale = mag > 0.08 ? RUN * (sprint ? SPRINT_MUL : 1) * Math.min(1, mag * 1.15) / mag : 0;
    const vx = human ? scale * q.in.mx : q.vx, vz = human ? scale * q.in.mz : q.vz;
    const turnTime = hyp(vx - q.vx, vz - q.vz) / ACCEL;
    for (let i = 0; i < 3; i++) {
      const t = Math.min(roll.time, human ? 2.4 : 0.75);
      const lag = turnTime > t ? t * (1 - 0.5 * t / turnTime) : turnTime / 2;
      x = clamp(q.x + vx * t + (q.vx - vx) * lag, -HL + 1, HL - 1);
      z = clamp(q.z + vz * t + (q.vz - vz) * lag, -HW + 1, HW - 1);
      roll = groundPass(hyp(x - b.x, z - b.z));
    }
    return { x, z, ...roll };
  }

  doPass(p, target, aim) {
    const b = this.ball;
    if (!target) target = this.pickPassTarget(p, aim);
    // 발밑의 공도 패스할 쪽으로 돌린다. 등진 상대에게 공을 먼저 내주지 않도록 한다.
    if (target && b.holder === p.id) {
      p.face = Math.atan2(target.z - p.z, target.x - p.x);
      this.placeBallAtHolder(p);
    }
    const plan = target ? this.passPlan(target) : groundPass(13);
    const dx = target ? plan.x - b.x : aim.x, dz = target ? plan.z - b.z : aim.z;
    const angle = Math.atan2(dz, dx) + (this.isHumanCtl(p) ? 0 : (0.01 + this.D.shotErr * 0.3) * (this.rng() * 2 - 1));
    const speed = Math.min(30, plan.speed);
    this.kickBall(p, Math.cos(angle) * speed, Math.sin(angle) * speed, 0, 'pass');
    if (target) {
      b.passTo = target.id;
      b.passT = plan.time + 0.65;
      b.passX = plan.x;
      b.passZ = plan.z;
    }
    p.hits.passes++;
  }

  pickPassTarget(p, aim) {
    let best = null, bestS = -Infinity;
    for (const q of this.mates(p)) {
      const dx = q.x - p.x, dz = q.z - p.z, d = hyp(dx, dz);
      if (d < 1 || q.stunT > 0 || q.slide > 0) continue;
      const cos = (dx * aim.x + dz * aim.z) / d;
      const plan = this.passPlan(q);
      const ax = p.x + dx / d * HOLD_DIST, az = p.z + dz / d * HOLD_DIST;
      const laneX = plan.x - ax, laneZ = plan.z - az;
      const length2 = laneX * laneX + laneZ * laneZ;
      if (length2 > 42 * 42) continue;
      let lane = 99, cover = 99;
      for (const o of this.players) {
        if (o.team === p.team) continue;
        const along = ((o.x - ax) * laneX + (o.z - az) * laneZ) / Math.max(length2, 0.01);
        const t = clamp(along * plan.time, 0, 0.4);
        const gap = segDist(o.x + o.vx * t, o.z + o.vz * t, ax, az, plan.x, plan.z);
        if (o.noPick <= t) lane = Math.min(lane, gap);
        cover = Math.min(cover, hyp(o.x - plan.x, o.z - plan.z));
      }
      // 방향이 맞는 열린 길을 우선하고, 정면에 선수가 없으면 가까운 쪽을 찾는다.
      const open = lane >= 1.25 && cover > 1.6;
      const aligned = cos > 0.38 && d <= 34;
      const score = (open ? 4.5 : 0) + (aligned ? 2 : 0) + cos * (aligned ? 2.2 : 0.65)
        - d * (aligned ? 0.043 : 0.09) + Math.min(3, lane) * 0.18 + Math.min(5, cover) * 0.08
        + (this.isHumanCtl(q) ? 0.18 : 0) - (q.role === 'GK' ? 0.75 : 0);
      if (score > bestS) { bestS = score; best = q; }
    }
    return best;
  }
  laneOpen(team, ax, az, bx, bz) {
    for (const o of this.players) {
      if (o.team === team) continue;
      if (segDist(o.x, o.z, ax, az, bx, bz) < 1.1) return false;
    }
    return true;
  }

  /** 슛. aim 은 방향, power 0.15~1. 사람은 상대 골대 쪽을 어느 정도 겨누면 골문 안으로 자동으로 맞춰 줍니다(난이도별 폭). */
  doShoot(p, power, aim, human) {
    const b = this.ball;
    let dx = aim.x, dz = aim.z;
    const gx = this.oppGoalX(p.team);
    const toGoal = Math.atan2(0 - b.z, gx - b.x);
    const a0 = Math.atan2(dz, dx);
    if (human && Math.abs(angDiff(a0, toGoal)) < 0.2 + this.D.assist * 0.9 && Math.sign(dx) === Math.sign(gx - b.x)) {
      // 방향선이 골 라인을 지나는 z 를 구해 골문 폭 안으로 끌어옴
      const t = (gx - b.x) / dx;
      const zc = b.z + dz * t;
      const zt = clamp(zc, -GW / 2 + 0.7, GW / 2 - 0.7);
      const mix = this.D.assist;
      const z2 = zc + (zt - zc) * mix;
      const ex = gx - b.x, ez = z2 - b.z;
      const en = hyp(ex, ez) || 1;
      dx = ex / en; dz = ez / en;
    }
    const sigma = human ? 0.02 + 0.05 * power * power : this.D.shotErr;
    const err = (this.rng() + this.rng() + this.rng() - 1.5) * 0.8 * sigma * 2.2;
    const ca = Math.cos(err), sa = Math.sin(err);
    const ux = dx * ca - dz * sa, uz = dx * sa + dz * ca;
    const sp = 11 + 15 * power;
    const loft = 0.8 + 3.6 * power * (0.4 + this.rng() * 0.6);
    this.kickBall(p, ux * sp, uz * sp, loft, 'shoot');
    p.hits.shots++;
  }

  // ---------- 한 걸음 ----------
  step(dt) {
    this.now += dt;
    this.phaseT += dt;
    const ph = this.phase;
    if (ph === 'fulltime') { this.freeze(dt); return; }
    if (ph === 'halftime') {
      this.freeze(dt);
      if (this.phaseT >= HALF_BREAK) {
        this.half = 2;
        this.t = 0;
        this.dir = [-1, 1];
        this.setupKickoff(1 - this.kickoffTeam);
      }
      return;
    }
    if (ph === 'kickoff') {
      this.freeze(dt, true);
      if (this.phaseT >= KICKOFF_WAIT) this.startPlay();
      return;
    }
    if (ph === 'goal') {
      this.t += 0; // 골 연출 동안 시계는 멈춤
      this.stepPlayers(dt, true);
      this.stepBall(dt);
      if (this.phaseT >= GOAL_SEC) {
        if (this.timeUp()) this.endHalf();
        else this.setupKickoff(1 - this.lastGoal.team);
      }
      return;
    }
    // live
    this.prev = { x: this.ball.x, y: this.ball.y, z: this.ball.z };
    this.t += dt;
    if (this.restrictT > 0) { this.restrictT -= dt; if (this.restrictT <= 0) this.restrict = -1; }
    this.thinkTeams();
    this.stepPlayers(dt, false);
    this.ballPlayers(dt);
    this.stepBall(dt);
    this.checkOut();
    if (this.timeUp() && this.phase === 'live') {
      // 슛이 날아가는 중이면 잠깐 기다림(최대 3초)
      const b = this.ball;
      const hot = b.holder < 0 && hyp(b.vx, b.vz) > 9 && Math.abs(b.x) > HL - 18;
      this.extra += dt;
      if (!hot || this.extra > 3) this.endHalf();
    }
  }
  timeUp() { return this.t >= this.halfSec; }
  endHalf() {
    this.extra = 0;
    if (this.half === 1) {
      this.phase = 'halftime';
      this.phaseT = 0;
      this.emit({ type: 'whistle', kind: 'long' });
      this.emit({ type: 'half' });
    } else {
      this.phase = 'fulltime';
      this.phaseT = 0;
      this.emit({ type: 'whistle', kind: 'long' });
      this.emit({ type: 'full' });
    }
    this.ball.holder = -1;
    this.ball.passTo = -1;
    this.ball.passT = 0;
  }
  freeze(dt, keepKickoff) {
    for (const p of this.players) {
      p.vx = p.vz = 0;
      p.slide = p.tackle = p.dash = 0;
      p.sprinting = false;
      p.kickT = Math.max(0, p.kickT - dt);
      p.cele = Math.max(0, p.cele - dt);
    }
    if (keepKickoff) { const b = this.ball; b.x = 0; b.z = 0; b.y = R; }
  }

  // ---------- 선수 움직임 ----------
  stepPlayers(dt, celebrating) {
    const b = this.ball;
    for (const p of this.players) {
      p.kickT = Math.max(0, p.kickT - dt);
      p.stunT = Math.max(0, p.stunT - dt);
      p.noPick = Math.max(0, p.noPick - dt);
      p.imm = Math.max(0, p.imm - dt);
      p.saveT = Math.max(0, p.saveT - dt);
      p.cele = Math.max(0, p.cele - dt);
      p.dive = Math.max(0, p.dive - dt);
      p.lock = Math.max(0, p.lock - dt);
      p.tackle = Math.max(0, p.tackle - dt);
      p.slide = Math.max(0, p.slide - dt);
      p.tackleCd = Math.max(0, p.tackleCd - dt);
      p.slideCd = Math.max(0, p.slideCd - dt);
      if (p.kickBuf) { p.kickBuf.t -= dt; if (p.kickBuf.t <= 0) p.kickBuf = null; }
      let tx = 0, tz = 0, want = 0, sprint = false;
      if (celebrating) {
        if (p.cele > 0 && this.lastGoal) { /* 득점자는 제자리에서 */ }
        p.vx *= 0.9; p.vz *= 0.9;
        want = 0;
      } else if (this.isHumanCtl(p)) {
        const fresh = this.now - p.in.at < HUMAN_STALE;
        const mx = fresh ? p.in.mx : 0, mz = fresh ? p.in.mz : 0;
        const mag = hyp(mx, mz);
        if (mag > 0.08) { tx = mx / mag; tz = mz / mag; want = Math.min(1, mag * 1.15); }
        sprint = fresh && p.in.sprint;
      } else {
        const a = p.ai || { x: p.x, z: p.z, spd: 0, sprint: false };
        const dx = a.x - p.x, dz = a.z - p.z, d = hyp(dx, dz);
        if (d > 0.25) { tx = dx / d; tz = dz / d; want = Math.min(1, d / 1.2) * (a.spd ?? 1); }
        sprint = a.sprint;
      }
      // 태클은 짧게 내딛고, 슬라이딩은 약 3m 미끄러진다. 공을 따면 일찍 감속한다.
      if (!celebrating && (p.tackle > 0 || p.slide > 0)) {
        const v = (p.slide > 0 ? 10.8 * p.slide / SLIDE_SEC : 3.6 * p.tackle / TACKLE_SEC)
          * (p.challengeWon ? 0.35 : 1);
        p.dash = 0;
        p.sprinting = false;
        p.vx = Math.cos(p.face) * v; p.vz = Math.sin(p.face) * v;
        p.x = clamp(p.x + p.vx * dt, -HL - 2.5, HL + 2.5);
        p.z = clamp(p.z + p.vz * dt, -HW - 2, HW + 2);
        continue;
      }
      // 대시(체력)
      const moving = want > 0.3;
      if (sprint && moving && p.stam > 0.04 && p.lock <= 0) { p.sprinting = true; p.stam = Math.max(0, p.stam - 0.4 * dt); if (p.stam <= 0.04) p.lock = 0.8; }
      else { p.sprinting = false; p.stam = Math.min(1, p.stam + (moving ? 0.12 : 0.28) * dt); }
      const human = this.isHumanCtl(p);
      p.dash = clamp(p.dash + (p.sprinting ? 2.3 : -3.5) * dt, 0, 1);
      let maxV = RUN * (human ? 1 : this.D.speed * (p.role === 'GK' ? 0.9 : 1)) * (1 + p.dash * (SPRINT_MUL - 1));
      if (p.tackleCd > 0 && p.slideCd > 0 && !p.challengeWon) maxV *= 0.45;
      if (p.stunT > 0) maxV *= 0.4;
      if (b.holder === p.id) maxV *= 0.93; // 공 몰기는 살짝 느림
      const dvx = tx * want * maxV - p.vx, dvz = tz * want * maxV - p.vz;
      const dl = hyp(dvx, dvz);
      const maxD = (dvx * p.vx + dvz * p.vz < 0 ? 24 : ACCEL) * dt;
      if (dl > maxD) { p.vx += (dvx / dl) * maxD; p.vz += (dvz / dl) * maxD; } else { p.vx += dvx; p.vz += dvz; }
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      const sp = hyp(p.vx, p.vz);
      if (sp > 0.6) {
        const want = Math.atan2(p.vz, p.vx);
        const d = angDiff(p.face, want);
        p.face += clamp(d, -14 * dt, 14 * dt);
      }
      p.x = clamp(p.x, -HL - 2.5, HL + 2.5);
      p.z = clamp(p.z, -HW - 2, HW + 2);
    }
    // 선수끼리 겹치지 않게(부드럽게 밀어냄)
    const ps = this.players;
    for (let i = 0; i < ps.length; i++) {
      for (let j = i + 1; j < ps.length; j++) {
        const a = ps[i], c = ps[j];
        const dx = c.x - a.x, dz = c.z - a.z;
        const d = hyp(dx, dz);
        if (d < 0.8 && d > 1e-5) {
          const push = (0.8 - d) * 0.5;
          const nx = dx / d, nz = dz / d;
          a.x -= nx * push; a.z -= nz * push; c.x += nx * push; c.z += nz * push;
        }
      }
    }
    // 공 가진 사람: 공이 앞에 붙음
    if (b.holder >= 0) this.placeBallAtHolder(this.players[b.holder]);
    // 킥 예약
    if (!celebrating && this.holder) this.useBufferedKick(this.holder);
  }

  // ---------- 공 ----------
  ballPlayers(dt) {
    const b = this.ball;
    // 패스가 날아가는 중 시간
    if (b.passT > 0) { b.passT -= dt; if (b.passT <= 0) b.passTo = -1; }
    if (b.holder >= 0) {
      const h = this.players[b.holder];
      h.holdT += dt;
      // 재개(킥오프·스로인·코너·골킥)를 사람이 3.5초 넘게 안 하면 알아서 패스해 경기가 멈추지 않게 함
      if (this.restart?.id === h.id && this.isHumanCtl(h) && h.holdT > 3.5 && this.phase === 'live') {
        this.doPass(h, null, this.humanAim(h));
        return;
      }
      // 직접 뻗은 발이 공에 닿으면 즉시 뺏는다. 헛디딘 뒤에는 자동 뺏기도 쉬어 간다.
      const challenger = this.players.find(q => q.team !== h.team && q.stunT <= 0 && q.noPick <= 0
        && this.restrict < 0 && this.inReach(q));
      if (challenger) {
        this.steal(challenger, h, challenger.slide > 0 ? 'slide' : 'tackle');
        return;
      }
      for (const q of this.players) {
        if (q.team === h.team || q.stunT > 0 || q.noPick > 0 || h.imm > 0) continue;
        if (q.tackleCd > 0 || q.slideCd > 0) continue;
        if (this.restrict >= 0 && this.restrict !== q.team) continue;
        const d = hyp(q.x - h.x, q.z - h.z);
        if (d > 1.05) continue;
        let rate = 2.2 * (this.isHumanCtl(q) ? 1.0 + this.D.pick : this.D.tackle);
        if (q.sprinting) rate *= 2;
        if (h.sprinting) rate *= 0.8;
        if (h.role === 'GK') rate *= 0.4;
        if (this.rng() < 1 - Math.exp(-rate * dt)) {
          this.steal(q, h, 'press');
          break;
        }
      }
      return;
    }
    // 주인 없는 공
    let best = null, bd = 9;
    for (const p of this.players) {
      if (p.noPick > 0) continue;
      if (this.restrict >= 0 && this.restrict !== p.team) continue;
      const reachBase = p.role === 'GK' ? GK_R : PICK_R;
      const receiving = b.passTo === p.id;
      let reach = reachBase + (this.isHumanCtl(p) ? this.D.pick : 0) + (receiving ? 0.45 : 0);
      if (b.passTo >= 0 && !receiving && b.lastTeam === p.team) reach = 0.42;
      if (p.slide > 0 || p.tackle > 0) {
        if (!this.inReach(p)) continue;
        reach = 1.55;
      }
      const d = hyp(b.x - p.x, b.z - p.z);
      const hMax = p.role === 'GK' ? 2.3 : 1.15;
      if (d < reach && b.y < hMax && d < bd) { bd = d; best = p; }
    }
    if (!best) return;
    const p = best;
    const s = hyp(b.vx, b.vz);
    if (p.role === 'GK' && p.saveT <= 0 && s > 6 && b.lastTeam !== p.team && this.ballTowardOwnGoal(p)) {
      p.saveT = 0.6;
      const pSave = this.D.gkSave * (this.isHumanCtl(p) ? 0.9 : 1) * clamp(1.3 - s / 44, 0.45, 1);
      if (this.rng() < pSave) {
        if (s < 18) { this.giveBall(p); p.imm = 0.2; this.emit({ type: 'save', id: p.id, catch: true }); p.dive = 0.5; p.diveDir = Math.sign(b.z - p.z) || 1; }
        else {
          // 쳐내기: 옆으로 튕김
          const side = Math.sign(b.z - p.z) || (this.rng() < 0.5 ? -1 : 1);
          const ang = Math.atan2(b.vz, b.vx);
          const na = ang + Math.PI + side * (0.6 + this.rng() * 0.5);
          const ns = s * 0.4;
          b.vx = Math.cos(na) * ns; b.vz = Math.sin(na) * ns; b.vy = 2 + this.rng() * 2;
          p.noPick = 0.35; b.lastTouch = p.id; b.lastTeam = p.team; b.passTo = -1;
          p.dive = 0.6; p.diveDir = side;
          this.emit({ type: 'save', id: p.id, catch: false });
        }
      } else {
        p.noPick = 0.3; // 놓침
        p.dive = 0.5; p.diveDir = Math.sign(b.z - p.z) || 1;
      }
      return;
    }
    if (s < (p.role === 'GK' ? 14 : 15) || b.passTo === p.id || (b.passTo >= 0 && s < 19)) {
      if (p.slide > 0 || p.tackle > 0) p.challengeWon = true;
      this.giveBall(p);
      this.emit({ type: 'trap', id: p.id });
      this.useBufferedKick(p);
    } else {
      // 너무 빠름: 몸에 맞고 튕김
      b.vx *= 0.35; b.vz *= 0.35; b.vx += (this.rng() - 0.5) * 6; b.vz += (this.rng() - 0.5) * 6; b.vy = Math.max(b.vy, 1.5);
      p.noPick = 0.3; b.lastTouch = p.id; b.lastTeam = p.team; b.passTo = -1;
      this.emit({ type: 'block', id: p.id });
    }
  }
  ballTowardOwnGoal(p) {
    const b = this.ball;
    const gx = this.ownGoalX(p.team);
    return (gx - b.x) * b.vx > 0;
  }

  stepBall(dt) {
    const b = this.ball;
    if (b.holder >= 0) { b.spin += hyp(b.vx, b.vz) * dt / R; return; }
    b.vy -= G * dt;
    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
    let hv = hyp(b.vx, b.vz);
    if (b.y <= R) {
      b.y = R;
      if (b.vy < -1.2) {
        const vimp = -b.vy;
        b.vy = vimp * RESTITUTION;
        b.vx *= 0.92; b.vz *= 0.92;
        this.emit({ type: 'bounce', v: clamp(vimp / 14, 0, 1) });
      } else b.vy = 0;
      if (hv > 0) { const nh = Math.max(0, hv - (ROLL_F + ROLL_D * hv) * dt); const k = nh / hv; b.vx *= k; b.vz *= k; hv = nh; }
      if (hv < 0.05) { b.vx = b.vz = 0; }
    } else { const k = Math.max(0, 1 - AIR_D * dt); b.vx *= k; b.vz *= k; }
    b.spin += hv * dt / R;
    this.collideGoals();
    if (this.inNet) this.collideNet(dt);
  }
  collideGoals() {
    const b = this.ball;
    for (const sx of [-1, 1]) {
      const gx = sx * HL;
      // 기둥
      for (const sz of [-1, 1]) {
        const pz = sz * GW / 2;
        const dx = b.x - gx, dz = b.z - pz;
        const d = hyp(dx, dz);
        if (d < R + POST_R && b.y < GH + 0.05 && d > 1e-6) {
          const nx = dx / d, nz = dz / d;
          const vn = b.vx * nx + b.vz * nz;
          if (vn < 0) { b.vx -= 1.6 * vn * nx; b.vz -= 1.6 * vn * nz; this.emit({ type: 'post', v: clamp(-vn / 20, 0.2, 1) }); }
          b.x = gx + nx * (R + POST_R); b.z = pz + nz * (R + POST_R);
        }
      }
      // 크로스바
      if (Math.abs(b.z) < GW / 2) {
        const dx = b.x - gx, dy = b.y - GH;
        const d = hyp(dx, dy);
        if (d < R + POST_R && d > 1e-6) {
          const nx = dx / d, ny = dy / d;
          const vn = b.vx * nx + b.vy * ny;
          if (vn < 0) { b.vx -= 1.6 * vn * nx; b.vy -= 1.6 * vn * ny; this.emit({ type: 'post', v: clamp(-vn / 20, 0.2, 1) }); }
          b.x = gx + nx * (R + POST_R); b.y = GH + ny * (R + POST_R);
        }
      }
    }
  }
  collideNet(dt) {
    const b = this.ball;
    const sx = Math.sign(b.x) || 1;
    const back = HL + GD;
    if (Math.abs(b.x) > back - R) { b.x = sx * (back - R); b.vx *= -0.12; }
    if (Math.abs(b.z) > GW / 2 - R) { b.z = Math.sign(b.z) * (GW / 2 - R); b.vz *= -0.25; }
    if (b.y > GH - R) { b.y = GH - R; b.vy = -Math.abs(b.vy) * 0.2; }
    const k = Math.max(0, 1 - 2.2 * dt);
    b.vx *= k; b.vz *= k;
  }

  // ---------- 아웃 · 골 ----------
  checkOut() {
    const b = this.ball;
    if (this.phase !== 'live') return;
    const pv = this.prev;
    // 골: 골 라인을 선분으로 통과했는지
    for (const sx of [-1, 1]) {
      const gx = sx * HL;
      if ((pv.x - gx) * sx < 0 && (b.x - gx) * sx >= 0) {
        const t = (gx - pv.x) / (b.x - pv.x);
        const zc = pv.z + (b.z - pv.z) * t, yc = pv.y + (b.y - pv.y) * t;
        if (Math.abs(zc) < GW / 2 && yc < GH) { this.scoreGoal(sx); return; }
      }
    }
    if (Math.abs(b.z) > HW) {
      const team = 1 - (b.lastTeam < 0 ? 1 : b.lastTeam);
      this.emit({ type: 'out', kind: 'throw' });
      this.setRestart('throw', team, clamp(b.x, -HL + 2, HL - 2), Math.sign(b.z) * (HW - 0.45));
      return;
    }
    if (Math.abs(b.x) > HL) {
      const sx = Math.sign(b.x);
      // 그 골대를 지키는 팀: dir*(-HL) 이 sx*HL 인 팀
      const defender = this.dir[0] * -1 * HL === sx * HL ? 0 : 1;
      const lt = b.lastTeam < 0 ? 1 - defender : b.lastTeam;
      this.emit({ type: 'out', kind: lt === defender ? 'corner' : 'goalkick' });
      if (lt === defender) this.setRestart('corner', 1 - defender, sx * (HL - 0.6), Math.sign(b.z || 1) * (HW - 0.6));
      else this.setRestart('goalkick', defender, sx * (HL - 3), 0);
    }
  }
  scoreGoal(sx) {
    const b = this.ball;
    const defender = this.dir[0] * -1 * HL === sx * HL ? 0 : 1;
    const scorerTeam = 1 - defender;
    const lt = b.lastTouch >= 0 ? this.players[b.lastTouch] : null;
    const own = lt ? lt.team === defender : false;
    this.score[scorerTeam]++;
    let scorer = lt;
    if (own) { /* 자책골: 기록은 상대 팀 득점, 득점자 표시는 마지막으로 찬 사람 */ }
    if (lt && !own) lt.hits.goals++;
    this.lastGoal = { team: scorerTeam, id: lt ? lt.id : -1, own, half: this.half, t: this.t };
    this.goals.push(this.lastGoal);
    this.phase = 'goal';
    this.phaseT = 0;
    this.inNet = true;
    b.holder = -1;
    b.passTo = -1; b.passT = 0;
    for (const p of this.players) { p.cele = p.team === scorerTeam ? GOAL_SEC : 0; p.kickBuf = null; }
    this.emit({ type: 'goal', team: scorerTeam, id: lt ? lt.id : -1, own, score: [...this.score] });
    return scorer;
  }
  setRestart(kind, team, x, z) {
    const b = this.ball;
    Object.assign(b, { x, z, y: R, vx: 0, vy: 0, vz: 0, holder: -1, passTo: -1, passT: 0 });
    for (const p of this.players) { p.kickBuf = null; p.slide = p.tackle = 0; }
    // 가져갈 사람: 공에 가장 가까운 그 팀 선수(골킥은 골키퍼)
    let taker = null, bd = 1e9;
    for (const p of this.players) {
      if (p.team !== team) continue;
      if (kind === 'goalkick' ? p.role !== 'GK' : p.role === 'GK') continue;
      const d = hyp(p.x - x, p.z - z);
      if (d < bd) { bd = d; taker = p; }
    }
    if (!taker) taker = this.players.find((p) => p.team === team);
    // 공 옆(경기장 안쪽)으로 옮겨 세움
    const inX = -Math.sign(x) * (kind === 'throw' ? 0 : 1), inZ = -Math.sign(z) * (kind === 'throw' ? 1 : kind === 'corner' ? 1 : 0);
    taker.x = x + inX * 0.75;
    taker.z = z + inZ * 0.75;
    taker.vx = taker.vz = 0;
    taker.noPick = taker.stunT = 0;
    taker.face = Math.atan2(inZ || 0, inX || 0) || 0;
    if (kind === 'goalkick') taker.face = this.dir[team] > 0 ? 0 : Math.PI;
    this.giveBall(taker);
    taker.imm = 0;
    this.restrict = team;
    this.restrictT = 5;
    this.restart = { kind, team, id: taker.id };
    this.emit({ type: 'restart', kind, team, id: taker.id });
  }

  // ---------- CPU ----------
  thinkTeams() {
    const b = this.ball;
    // 팀마다 공을 쫓을 사람(가장 가까운 CPU 필드 플레이어)을 정함
    this.chasers = [new Set(), new Set()];
    for (let tm = 0; tm < 2; tm++) {
      const h = this.holder;
      if (h?.team === tm || (b.passTo >= 0 && b.lastTeam === tm)) continue;
      const cand = this.players.filter((p) => p.team === tm && p.role !== 'GK' && !this.isHumanCtl(p));
      const bu = this.uOf(tm, b.x);
      const elig = cand.filter((p) => (p.role === 'DF' ? bu < 0.6 : p.role === 'FW' ? bu > 0.28 : true));
      const list = (elig.length ? elig : cand).sort((a, c) => hyp(a.x - b.x, a.z - b.z) - hyp(c.x - b.x, c.z - b.z));
      // 사람이 이미 공 가까이에 있으면 CPU 는 한 명만 거들기
      const humanNear = this.players.some((p) => p.team === tm && this.isHumanCtl(p) && hyp(p.x - b.x, p.z - b.z) < 4);
      const n = humanNear ? (h ? 1 : 0) : bu < 0.55 && cand.length > 2 ? 2 : 1;
      for (let i = 0; i < Math.min(n, list.length); i++) { this.chasers[tm].add(list[i].id); list[i].chaseRank = i; }
    }
    for (const p of this.players) {
      if (this.isHumanCtl(p)) continue;
      p.thinkT -= 1 / 60;
      this.aiThink(p);
    }
  }

  aiThink(p) {
    const b = this.ball;
    const D = this.D;
    const h = this.holder;
    const tm = p.team;
    const me = h && h.id === p.id;
    const mine = h && h.team === tm;
    if (!p.ai) p.ai = { x: p.x, z: p.z, spd: 1, sprint: false };
    const a = p.ai;
    a.sprint = false;
    a.spd = 1;
    const restricted = this.restrict >= 0 && this.restrict !== tm;

    // 예정된 만남 지점으로 이동한다. 가까워지면 실제 공의 경로에 맞춰 받는다.
    if (b.passTo === p.id) {
      const d = hyp(b.x - p.x, b.z - p.z);
      const t = clamp((d - 0.8) / Math.max(1, hyp(b.vx, b.vz)), 0, 0.25);
      const closing = d < 4 || b.passT < 0.8;
      a.x = closing ? b.x + b.vx * t : b.passX;
      a.z = closing ? b.z + b.vz * t : b.passZ;
      a.sprint = hyp(a.x - p.x, a.z - p.z) > 3;
      return;
    }

    if (me) {
      // 공 가진 CPU: 판단 간격마다 슛·패스·드리블
      a.spd = 1;
      const og = this.oppGoalX(tm);
      const gd = hyp(og - p.x, 0 - p.z);
      const hold = p.holdT;
      const forced = (this.restrict === tm && this.phase === 'live' && this.restart && hold > 1.0 + D.react) || hold > 4.5;
      if (this.restart && this.restart.id === p.id && hold < 0.8 + D.react) { a.x = p.x; a.z = p.z; a.spd = 0; return; }
      // 골 방향으로 드리블: 가까운 상대는 피해서 돌아감
      let dx = og - p.x, dz = (0 - p.z) * 0.5;
      const n0 = hyp(dx, dz) || 1;
      dx /= n0; dz /= n0;
      let avx = 0, avz = 0;
      let nearestFoe = 99;
      for (const o of this.players) {
        if (o.team === tm) continue;
        const ox = o.x - p.x, oz = o.z - p.z;
        const d = hyp(ox, oz);
        nearestFoe = Math.min(nearestFoe, d);
        if (d < 4.5 && ox * dx + oz * dz > -1) { const w = (4.5 - d) / 4.5; avx -= (ox / d) * w * 1.4; avz -= (oz / d) * w * 1.4; }
      }
      let mx = dx + avx, mz = dz + avz;
      // 경기장 옆선에 붙지 않게
      if (Math.abs(p.z) > HW - 3) mz -= Math.sign(p.z) * 0.8;
      const mn = hyp(mx, mz) || 1;
      a.x = p.x + (mx / mn) * 6; a.z = p.z + (mz / mn) * 6;
      a.sprint = nearestFoe > 3 && p.stam > 0.5;
      if (p.role === 'GK') { a.x = p.x; a.z = p.z; a.spd = 0; }
      if (p.thinkT > 0 && !forced) return;
      p.thinkT = D.react * (0.7 + this.rng() * 0.6);
      // 슛
      const inRange = gd < D.shotRange * (p.role === 'FW' ? 1.15 : p.role === 'DF' ? 0.7 : 0.95);
      const laneOk = this.laneOpen(tm, b.x, b.z, og, clamp(p.z, -2.5, 2.5));
      if (inRange && (laneOk || gd < 9) && Math.abs(p.z) < HW - 4 && p.role !== 'GK') {
        const pw = clamp(0.55 + gd / 28 + this.rng() * 0.2, 0.5, 1);
        // 골키퍼가 서 있는 반대쪽 구석을 노림
        const gk = this.players.find((q) => q.team !== tm && q.role === 'GK');
        const zt = (gk ? -Math.sign(gk.z || (this.rng() - 0.5)) : this.rng() < 0.5 ? -1 : 1) * (GW / 2 - 0.9) * (0.55 + this.rng() * 0.45);
        const ex = og - b.x, ez = zt - b.z, en = hyp(ex, ez);
        this.doShoot(p, pw, { x: ex / en, z: ez / en }, false);
        return;
      }
      // 패스(가까이 붙은 상대, 골키퍼, 재개, 오래 들고 있을 때)
      const pressed = nearestFoe < 2.4 || p.role === 'GK' || forced || hold > 2.8;
      if (pressed || (p.role === 'DF' && this.uOf(tm, p.x) < 0.3 && this.rng() < 0.4)) {
        const t = this.bestPass(p, p.role === 'GK' || (this.restart && this.restart.id === p.id));
        if (t) { this.doPass(p, t, null); return; }
        if (p.role === 'GK' || forced) {
          this.doPass(p, null, { x: this.dir[tm], z: (this.rng() - 0.5) * 0.8 });
        }
      }
      return;
    }

    // 공 가진 사람이 아님
    const f = this.formPos(p);
    let tx = f.x, tz = f.z;
    const chaser = this.chasers && this.chasers[tm].has(p.id);

    if (p.role === 'GK') {
      const gx = this.ownGoalX(tm);
      const sgn = Math.sign(-gx) || 1; // 필드 쪽
      const dBall = hyp(b.x - gx, b.z);
      const inBox = Math.abs(b.x - gx) < PITCH.BOX_D + 2 && Math.abs(b.z) < PITCH.BOX_HW + 1;
      // 박스 안에 주인 없는 공이 있고 내가 제일 가깝다면 걷어냄
      if (!h && inBox && !restricted) {
        let near = true;
        for (const o of this.players) if (o !== p && hyp(o.x - b.x, o.z - b.z) < hyp(p.x - b.x, p.z - b.z) * 0.9) near = false;
        if (near && hyp(b.vx, b.vz) < 12) { a.x = b.x + b.vx * 0.2; a.z = b.z + b.vz * 0.2; a.sprint = true; a.spd = 1; return; }
      }
      let zt = clamp(b.z * 0.18, -GW / 2 + 0.4, GW / 2 - 0.4);
      const towards = (gx - b.x) * b.vx > 0 && hyp(b.vx, b.vz) > 6;
      if (towards) {
        const t = (gx - b.x) / b.vx;
        zt = clamp(b.z + b.vz * t, -GW / 2 - 0.8, GW / 2 + 0.8);
        a.sprint = true;
      } else if (h && h.team !== tm && Math.abs(h.x - gx) < 24) {
        // 상대가 공을 몰고 오면 공 쪽으로 각도를 좁힘
        zt = clamp(h.z * 0.42, -GW / 2 - 0.3, GW / 2 + 0.3);
      }
      const out = 1.2 + 2.6 * clamp(1 - dBall / 26, 0, 1) + (h && h.team !== tm && dBall < 16 ? 1.6 : 0);
      a.x = gx + sgn * out;
      a.z = zt;
      a.spd = 1.1;
      return;
    }
    if (restricted && !mine) {
      // 상대 재개 중: 공에서 6m 떨어져 제자리를 지킴
      const d = hyp(tx - b.x, tz - b.z);
      const here = hyp(p.x - b.x, p.z - b.z);
      if (here < 6) { tx = b.x + ((p.x - b.x) / (here || 1)) * 6; tz = b.z + ((p.z - b.z) / (here || 1)) * 6; }
      else if (d < 6) { tx = b.x + ((tx - b.x) / (d || 1)) * 6; tz = b.z + ((tz - b.z) / (d || 1)) * 6; }
      a.x = tx; a.z = tz; return;
    }
    if (mine) {
      // 우리 팀이 가짐: 앞으로 올라가고 공 든 사람과 반대쪽 빈 곳으로
      const hu = this.uOf(tm, h.x);
      if (p.role === 'FW') { tx = this.dir[tm] * (clamp(hu + 0.14 + 0.04 * p.ri, 0.4, 0.9) * PITCH.L - HL); tz = clamp(f.z + (p.ri % 2 ? 1 : -1) * 3 - h.z * 0.2, -HW + 4, HW - 4); }
      else if (p.role === 'MF') { tx = this.dir[tm] * (clamp(hu - 0.02, 0.3, 0.8) * PITCH.L - HL); tz = clamp(-h.z * 0.5 + f.z, -HW + 4, HW - 4); }
      // 공 든 사람과 너무 가깝지 않게
      const dd = hyp(tx - h.x, tz - h.z);
      if (dd < 4) { tz += (tz >= h.z ? 1 : -1) * (4 - dd); }
      a.x = tx; a.z = clamp(tz, -HW + 2, HW - 2);
      a.spd = 0.95;
      return;
    }
    if (chaser) {
      if (h && p.chaseRank === 1) {
        // 두 번째 수비: 공 가진 사람과 자기 골대 사이(골대 쪽)에서 길을 막음
        const gx = this.ownGoalX(tm);
        const dx = gx - h.x, dz = -h.z, dn = hyp(dx, dz) || 1;
        a.x = h.x + (dx / dn) * 1.6 + h.vx * 0.2; a.z = h.z + (dz / dn) * 1.6 + h.vz * 0.2;
      } else if (h) { a.x = h.x + h.vx * 0.25; a.z = h.z + h.vz * 0.25; }
      else {
        const d = hyp(b.x - p.x, b.z - p.z);
        const lead = clamp(d / 8, 0, 0.7);
        a.x = b.x + b.vx * lead; a.z = b.z + b.vz * lead;
      }
      a.sprint = hyp(a.x - p.x, a.z - p.z) > 5 && p.stam > 0.3;
      a.spd = 1.05;
      return;
    }
    // 수비: 상대 공격수 중 가장 가까운 사람 쪽으로 살짝(마크)
    if (h && p.role === 'DF') {
      const hu = this.uOf(tm, h.x);
      if (hu < 0.5) { tz = f.z * 0.6 + h.z * 0.4; tx = Math.min(f.x * 1, h.x) ; tx = this.dir[tm] > 0 ? Math.min(tx, h.x - 3) : Math.max(tx, h.x + 3); tx = clamp(tx, -HL + 3, HL - 3); }
    }
    a.x = tx; a.z = tz;
    a.spd = 0.9;
  }

  bestPass(p, allowGK) {
    const b = this.ball;
    const dir = this.dir[p.team];
    let best = null, bs = 0.05;
    for (const q of this.mates(p)) {
      if (q.role === 'GK' && !allowGK && p.role !== 'DF') continue;
      const dx = q.x - b.x, dz = q.z - b.z;
      const d = hyp(dx, dz);
      if (d < 3 || d > 30) continue;
      if (!this.laneOpen(p.team, b.x, b.z, q.x, q.z)) continue;
      // 받을 사람 주변에 상대가 붙어 있으면 감점
      let cover = 99;
      for (const o of this.players) if (o.team !== p.team) cover = Math.min(cover, hyp(o.x - q.x, o.z - q.z));
      const fwd = (dx * dir) / PITCH.L;
      const s = 0.55 * fwd + 0.35 * Math.min(cover, 6) / 6 - 0.006 * d + (q.human ? 0.12 : 0) + (q.role === 'GK' ? -0.25 : 0) + (this.rng() - 0.5) * 0.1;
      if (s > bs) { bs = s; best = q; }
    }
    return best;
  }
}

function defaultSeats() {
  return [
    { role: 'GK', slot: null, num: 1 }, { role: 'DF', slot: null, num: 4 }, { role: 'DF', slot: null, num: 5 },
    { role: 'MF', slot: null, num: 8 }, { role: 'MF', slot: null, num: 6 }, { role: 'FW', slot: null, num: 9 }
  ];
}
