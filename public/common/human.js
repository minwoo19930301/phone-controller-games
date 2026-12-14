// 공통 사람 키트(큰 화면 전용, three 필요). 골프 골퍼(golf/golfer.js)의 만드는 법을 옮겨 와 여러 게임이 같이 씁니다.
// 외부 모델 파일 없이 모두 코드로 만듭니다. 한 장으로 이어진 피부(SkinnedMesh)와 진짜 뼈대(손가락 마디까지 56개).
// - makeHuman(opts): 단계 hero(골퍼 수준) · mid(3~6천 삼각형, 재질 2~3개) · far(수백 삼각형).
//   체형(키·나이·몸집·머리 크기), 피부·머리 모양·표정, 옷(상의·하의·신발·모자·장갑·포인트 색)을 고릅니다.
// - 같이 쓰는 움직임: idle·walk·run·sit·carry·cheer·clap·pull·point·wave(+lurch·dance·conduct·give),
//   손 모양: grip·open·fist·point·relaxed(+flat). ik·lookAt·setBone 은 움직임 위에 매 프레임 다시 얹힙니다.
// - makeCrowd(opts): 먼 단계 몸을 몇 가지 자세로 구워 인스턴스로 깔고, 옷 색만 사람마다 바꾸고 셰이더로 흔듭니다.
// 좌표(사람 root 안): +Z 앞(사람이 보는 쪽), +X 사람의 왼쪽, +Y 위, 원점은 두 발 가운데 바닥. 길이는 m.
// 결정적: Math.random·Date 를 쓰지 않습니다. 같은 seed 면 같은 사람이 나옵니다.
import * as THREE from 'three';

const RD = Math.PI / 180;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const gauss = (x, w) => Math.exp(-(x * x) / (w * w));
const sgnpow = (x, p) => Math.sign(x) * Math.pow(Math.abs(x), p);
const X = V(1, 0, 0);
const Y = V(0, 1, 0);
const Z = V(0, 0, 1);
const qAxis = (axis, deg) => new THREE.Quaternion().setFromAxisAngle(axis, deg * RD);
const qMul = (...qs) => {
  const r = new THREE.Quaternion();
  for (const q of qs) r.multiply(q);
  return r;
};
const toV = (a) => (a == null ? null : a.isVector3 ? a.clone() : V(a[0], a[1], a[2]));
const centroid = (pts) => pts.reduce((a, p) => a.add(p), V()).multiplyScalar(1 / pts.length);

// 씨앗 난수(mulberry32)
export function rng(seed) {
  let a = (typeof seed === 'string' ? hashStr(seed) : seed | 0) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
function hash(x, y) {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
// 3차원 값 잡음(얼룩·곱슬 머리용, 0..1)
function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const s = (t) => t * t * (3 - 2 * t);
  const h3 = (a, b, c) => hash(a * 7 + c * 131, b * 13 - c * 17);
  let r = 0;
  for (let dz = 0; dz < 2; dz++) for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
    const w = (dx ? s(xf) : 1 - s(xf)) * (dy ? s(yf) : 1 - s(yf)) * (dz ? s(zf) : 1 - s(zf));
    r += w * h3(xi + dx, yi + dy, zi + dz);
  }
  return r;
}

// 두 축(방향, 위)으로 직교 기저를 만듭니다.
function frame(dir, up) {
  const a = dir.clone().normalize();
  let b = up.clone().addScaledVector(a, -up.dot(a));
  if (b.lengthSq() < 1e-10) b = (Math.abs(a.y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0)).addScaledVector(a, -(Math.abs(a.y) < 0.9 ? a.y : a.x));
  b.normalize();
  return [a, b, V().crossVectors(a, b)];
}
const _m1 = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
// 쉬는 자세의 (방향, 위)를 새 (방향, 위)로 돌리는 회전
function aimQ(rDir, rUp, dir, up) {
  const [a1, b1, c1] = frame(rDir, rUp);
  const [a2, b2, c2] = frame(dir, up);
  _m1.makeBasis(a1, b1, c1).transpose();
  _m2.makeBasis(a2, b2, c2).multiply(_m1);
  return new THREE.Quaternion().setFromRotationMatrix(_m2);
}
// 두 마디 IK: 뿌리 A 에서 목표 T 로, 관절은 pole 쪽으로 튀어나옵니다.
function ik2(A, T, l1, l2, pole) {
  const d = V().subVectors(T, A);
  const len0 = d.length();
  const len = clamp(len0, Math.abs(l1 - l2) + 1e-3, (l1 + l2) * 0.9995);
  d.multiplyScalar(1 / (len0 || 1));
  const x = (l1 * l1 - l2 * l2 + len * len) / (2 * len);
  const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  let p = pole.clone().addScaledVector(d, -pole.dot(d));
  if (p.lengthSq() < 1e-8) p = V(0, -1, 0).addScaledVector(d, d.y);
  p.normalize();
  return { E: A.clone().addScaledVector(d, x).addScaledVector(p, h), T: A.clone().addScaledVector(d, len) };
}
function twistAngle(q, axis) {
  const p = q.x * axis.x + q.y * axis.y + q.z * axis.z;
  let a = 2 * Math.atan2(p, q.w);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a < -Math.PI) a += Math.PI * 2;
  return a;
}
const crs = (p0, p1, p2, p3, t) => {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
};
function pl(table, x) {
  if (x <= table[0][0]) return table[0][1];
  for (let i = 0; i < table.length - 1; i++) {
    if (x <= table[i + 1][0]) {
      const t = (x - table[i][0]) / (table[i + 1][0] - table[i][0]);
      return lerp(table[i][1], table[i + 1][1], t * t * (3 - 2 * t));
    }
  }
  return table[table.length - 1][1];
}

// ---------- 기준 뼈대(어른 1.78m, 바인드 자세에서 모든 뼈 회전은 0) ----------
// 골퍼와 같은 이름·자리. 손가락 마디(엄지·검지·중지·약지·소지 × 3)를 더했습니다.
const SA = Math.sin(40 * RD);
const CA = Math.cos(40 * RD);
const L_UP0 = 0.315;
const L_FORE0 = 0.262;
const armS = (s) => (s <= 0.3 ? (s * L_UP0) / 0.3 : L_UP0 + ((s - 0.3) * L_FORE0) / 0.26);
const HAND_K = 1.1;
// 손 기준틀(왼손): +Y 손가락 쪽, +X 엄지 쪽, +Z 손등. 오른손은 X 를 뒤집은 거울상.
const FINGER_DEF = [
  { n: 'index', k: [0.028, 0.091, 0.001], seg: [0.044, 0.027, 0.022], r: 0.0098, spread: 5 },
  { n: 'middle', k: [0.009, 0.095, 0.001], seg: [0.048, 0.03, 0.024], r: 0.0101, spread: 0 },
  { n: 'ring', k: [-0.0105, 0.091, 0.0], seg: [0.045, 0.028, 0.023], r: 0.0096, spread: -4 },
  { n: 'pinky', k: [-0.0285, 0.081, -0.001], seg: [0.035, 0.022, 0.02], r: 0.0085, spread: -9 }
];
const THUMB_DEF = { k: [0.024, 0.008, -0.01], dir: [0.66, 0.6, -0.45], seg: [0.042, 0.032, 0.027], r: 0.0122 };
const DIGITS = ['thumb', 'index', 'middle', 'ring', 'pinky'];
const HANDQ = {};
for (const [sd, s] of [['L', 1], ['R', -1]]) {
  const d = V(s * SA, -CA, 0);
  const dorsal = V(s * CA, SA, 0);
  const xb = s > 0 ? Z.clone() : Z.clone().negate();
  const Qb = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xb, d, dorsal));
  HANDQ[sd] = { Qb, QbInv: Qb.clone().invert(), s };
}
function digitLocal(sd) {
  // 손 기준틀에서 손가락 마디 자리(왼손 값에 s 를 곱해 거울)
  const s = sd === 'L' ? 1 : -1;
  const out = {};
  for (const f of FINGER_DEF) {
    const dir = V(0, 1, 0).applyAxisAngle(Z, -f.spread * RD * s);
    let p = V(s * f.k[0] * HAND_K, f.k[1], f.k[2]);
    out[f.n] = [p.clone()];
    for (const l of f.seg) {
      p = p.clone().addScaledVector(dir, l);
      out[f.n].push(p.clone());
    }
    out[f.n].dir = dir;
    out[f.n].r = f.r * HAND_K;
  }
  const tdir = V(s * THUMB_DEF.dir[0], THUMB_DEF.dir[1], THUMB_DEF.dir[2]).normalize();
  let p = V(s * THUMB_DEF.k[0] * HAND_K, THUMB_DEF.k[1], THUMB_DEF.k[2]);
  out.thumb = [p.clone()];
  for (const l of THUMB_DEF.seg) {
    p = p.clone().addScaledVector(tdir, l);
    out.thumb.push(p.clone());
  }
  out.thumb.dir = tdir;
  out.thumb.r = THUMB_DEF.r * HAND_K;
  return out;
}
const DIGIT_LOCAL = { L: digitLocal('L'), R: digitLocal('R') };

const BIND0 = (() => {
  const P = {
    root: V(0, 0, 0),
    hips: V(0, 0.965, -0.01),
    spine: V(0, 1.065, -0.015),
    chest: V(0, 1.245, -0.02),
    neck: V(0, 1.468, -0.026),
    head: V(0, 1.562, -0.01)
  };
  for (const [sd, s] of [['L', 1], ['R', -1]]) {
    const d = V(s * SA, -CA, 0);
    const sh = V(s * 0.172, 1.425, -0.022);
    P['clav' + sd] = V(s * 0.028, 1.418, -0.006);
    P['arm' + sd] = sh;
    P['delt' + sd] = sh.clone();
    P['fore' + sd] = sh.clone().addScaledVector(d, L_UP0);
    P['twist' + sd] = sh.clone().addScaledVector(d, L_UP0 + L_FORE0 * 0.55);
    P['hand' + sd] = sh.clone().addScaledVector(d, L_UP0 + L_FORE0);
    P['thigh' + sd] = V(s * 0.088, 0.905, -0.006);
    P['shin' + sd] = V(s * 0.088, 0.485, 0.0);
    P['foot' + sd] = V(s * 0.088, 0.083, -0.014);
    P['toe' + sd] = V(s * 0.088, 0.022, 0.128);
    const wrist = P['hand' + sd];
    const toBind = (p) => p.clone().applyQuaternion(HANDQ[sd].Qb).add(wrist);
    for (const dg of DIGITS) {
      const pts = DIGIT_LOCAL[sd][dg];
      for (let k = 1; k <= 3; k++) P[dg + k + sd] = toBind(pts[k - 1]);
    }
  }
  return P;
})();
const PARENT = {
  hips: 'root', spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck',
  clavL: 'chest', armL: 'clavL', foreL: 'armL', twistL: 'foreL', handL: 'foreL', deltL: 'clavL',
  clavR: 'chest', armR: 'clavR', foreR: 'armR', twistR: 'foreR', handR: 'foreR', deltR: 'clavR',
  thighL: 'hips', shinL: 'thighL', footL: 'shinL', toeL: 'footL',
  thighR: 'hips', shinR: 'thighR', footR: 'shinR', toeR: 'footR'
};
for (const sd of ['L', 'R']) for (const dg of DIGITS) for (let k = 1; k <= 3; k++) PARENT[dg + k + sd] = k === 1 ? 'hand' + sd : dg + (k - 1) + sd;
export const BONE_NAMES = ['root', ...Object.keys(PARENT)];
const BI = Object.fromEntries(BONE_NAMES.map((n, i) => [n, i]));
const HC0 = V(0, 1.668, 0.012); // 머리 가운데(머리 키우기 전)
// 목 마디(neck→head, 0.094) 길이 배율. 골퍼 비율은 목이 길어 보여 줄이고, 그만큼 몸통을 늘려 키를 맞춥니다.
const NECK_K = 0.7;

// ---------- 체형: 나이·키·몸집에서 뼈마다 늘림 ----------
// 머리(뼈 head 원점 위) 0.218, 몸통(골반→머리 원점) 0.597, 다리(바닥→골반) 0.965 를 나눠 늘립니다.
const AGE = {
  adult: { height: 1.76, head: 1.0, legRatio: 1.62, width: 1.0, limb: 1.0, hand: 1.0 },
  teen: { height: 1.62, head: 0.96, legRatio: 1.6, width: 0.9, limb: 0.9, hand: 0.92 },
  child: { height: 1.26, head: 0.9, legRatio: 1.34, width: 1.06, limb: 1.02, hand: 0.98 }
};
const BODY = {
  slim: { torso: 0.92, limb: 0.9, shoulder: 0.97, belly: 0 },
  average: { torso: 1.0, limb: 1.0, shoulder: 1.0, belly: 0.15 },
  athletic: { torso: 1.03, limb: 1.06, shoulder: 1.07, belly: 0 },
  heavy: { torso: 1.14, limb: 1.12, shoulder: 1.04, belly: 1 }
};
export function buildScales(build = {}) {
  const age = AGE[build.age] ? build.age : 'adult';
  const A = AGE[age];
  const Bt = BODY[build.bodyType] || BODY.average;
  const H = build.height || A.height;
  const headS = A.head * (build.headScale || 1) * Math.pow(H / 1.76, age === 'adult' ? 0.35 : 0.2);
  const headH = 0.218 * headS;
  const rest = H - headH;
  const trunk = rest / (1 + A.legRatio);
  const legs = rest - trunk;
  const trunkS = trunk / (0.503 + 0.094 * NECK_K);
  const legS = legs / 0.965;
  const k = rest / (0.597 + 0.965); // 전체 크기
  return {
    age, bodyType: build.bodyType || 'average', height: H,
    headS, trunkS, legS,
    armS: k * (age === 'child' ? 0.96 : 1),
    torsoT: k * A.width * Bt.torso,
    shoulderS: k * A.width * Bt.shoulder,
    limbT: k * A.limb * Bt.limb,
    legT: k * A.limb * Bt.limb * (age === 'child' ? 1.04 : 1),
    handS: k * A.hand,
    footS: k * (age === 'child' ? 1.04 : 1),
    belly: Bt.belly * (age === 'child' ? 0.4 : 1),
    k
  };
}
// 뼈마다 늘림 규칙: 뼈 원점에서 축(축 길이 L배, 굵기 T배). 피부 점은 가중치로 섞어 옮겨 이음매가 이어집니다.
function boneRule(n, S) {
  const side = n.endsWith('L') ? 'L' : n.endsWith('R') ? 'R' : '';
  if (n === 'root') return { L: S.legS, T: 1, axis: Y };
  if (n === 'hips' || n === 'spine' || n === 'chest') return { L: S.trunkS, T: S.torsoT, axis: Y };
  if (n === 'neck') return { L: S.trunkS * NECK_K, T: lerp(S.torsoT, S.headS, 0.5), axis: Y };
  if (n === 'head') return { L: S.headS, T: S.headS, axis: Y };
  if (n.startsWith('clav')) return { L: S.shoulderS, T: S.torsoT, axis: V().subVectors(BIND0['arm' + side], BIND0['clav' + side]).normalize() };
  if (/^(arm|fore|twist|delt)/.test(n)) return { L: S.armS, T: S.limbT, axis: V(side === 'L' ? SA : -SA, -CA, 0) };
  if (n.startsWith('thigh') || n.startsWith('shin')) return { L: S.legS, T: S.legT, axis: V().subVectors(BIND0['foot' + side], BIND0['thigh' + side]).normalize() };
  if (n.startsWith('foot') || n.startsWith('toe')) return { L: S.footS, T: S.footS, axis: Y };
  return { L: S.handS, T: S.handS, axis: Y }; // 손과 손가락
}
// 이 사람의 뼈대(바인드 자리, 마디 길이, 손 틀)
function makeRig(S) {
  const rules = {};
  const B = { root: V() };
  for (const n of BONE_NAMES) rules[n] = boneRule(n, S);
  const xf = (n, p) => {
    const r = rules[n];
    const o = BIND0[n];
    const d = V().subVectors(p, o);
    const a = d.dot(r.axis);
    const perp = d.clone().addScaledVector(r.axis, -a);
    return B[n].clone().addScaledVector(r.axis, a * r.L).addScaledVector(perp, r.T);
  };
  for (const n of BONE_NAMES) if (n !== 'root') B[n] = xf(PARENT[n], BIND0[n]);
  // 발바닥이 바닥(y=0)에 닿게 전체를 올리거나 내립니다
  const shift = -(B.footL.y - S.footS * BIND0.footL.y);
  for (const n of BONE_NAMES) B[n].y += shift;
  const rig = { S, BIND: B, rules, shift };
  rig.xf = xf; // B 는 이미 바닥에 맞췄으므로 xf 결과도 맞춘 자리
  rig.L_UP = B.armL.distanceTo(B.foreL);
  rig.L_FORE = B.foreL.distanceTo(B.handL);
  rig.L_THIGH = B.thighL.distanceTo(B.shinL);
  rig.L_SHIN = B.shinL.distanceTo(B.footL);
  rig.REST = {};
  for (const [sd, s] of [['L', 1], ['R', -1]]) {
    const d = V(s * SA, -CA, 0);
    const up = V().crossVectors(d, Z).normalize();
    rig.REST['arm' + sd] = { dir: d, up };
    rig.REST['fore' + sd] = { dir: d, up };
    rig.REST['thigh' + sd] = { dir: V().subVectors(B['shin' + sd], B['thigh' + sd]).normalize(), up: X };
    rig.REST['shin' + sd] = { dir: V().subVectors(B['foot' + sd], B['shin' + sd]).normalize(), up: X };
  }
  rig.HC = xf('head', HC0.clone().sub(V(0, 0.018, 0)));
  rig.toeOff = { L: V().subVectors(B.toeL, B.footL), R: V().subVectors(B.toeR, B.footR) };
  return rig;
}
// 쥐는 자리(손 기준틀, 왼손 값; 손 크기 1 기준). 쥔 손(grip) 손가락이 감싸는 막대 가운데와 방향.
const GRIP_LOCAL = { p: V(0.0, 0.074, -0.03), axis: V(0.96, 0.28, 0) };

// ---------- 메시 쌓기 ----------
// 점마다 뼈 가중치(최대 4), 매끈함 묶음(sg). 삼각형마다 '논리 재질'(shirt·pants·skin...)을 붙이고,
// 만들 때 단계별 표로 (셰이더 묶음, 꼭짓점 색)을 정합니다. 재질이 바뀌는 자리는 점을 복제하되 sg 는 같아 법선은 매끈합니다.
class Builder {
  constructor() {
    this.pos = [];
    this.uv = [];
    this.si = [];
    this.sw = [];
    this.sg = [];
    this.groups = new Map();
    this.SG = 1;
  }
  nsg() {
    return this.SG++;
  }
  v(p, u, v, w, sg) {
    const list = [];
    for (const k in w) if (w[k] > 1e-4) list.push([BI[k], w[k]]);
    if (!list.length) list.push([BI.root, 1]);
    list.sort((a, b) => b[1] - a[1]);
    if (list.length > 4) list.length = 4;
    let s = 0;
    for (const e of list) s += e[1];
    for (let i = 0; i < 4; i++) {
      const e = list[i];
      this.si.push(e ? e[0] : 0);
      this.sw.push(e ? e[1] / s : 0);
    }
    this.pos.push(p.x, p.y, p.z);
    this.uv.push(u, v);
    this.sg.push(sg);
    return this.sg.length - 1;
  }
  t(mat, a, b, c) {
    let g = this.groups.get(mat);
    if (!g) this.groups.set(mat, (g = []));
    g.push(a, b, c);
  }
  // 이 사람 몸에 맞춰 점 옮기기(가중치로 뼈마다 늘림을 섞음)
  remap(rig, from = 0) {
    const p = V();
    const acc = V();
    for (let i = from; i < this.sg.length; i++) {
      p.set(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]);
      acc.set(0, 0, 0);
      for (let k = 0; k < 4; k++) {
        const w = this.sw[i * 4 + k];
        if (w <= 0) continue;
        acc.addScaledVector(rig.xf(BONE_NAMES[this.si[i * 4 + k]], p), w);
      }
      this.pos[i * 3] = acc.x;
      this.pos[i * 3 + 1] = acc.y;
      this.pos[i * 3 + 2] = acc.z;
    }
  }
  // look[mat] = { cls, color: THREE.Color, vary?(p) → 배율 }. classOrder: 묶음 순서.
  build(look, classOrder) {
    const newIdx = new Map();
    const P = [], U = [], SI = [], SW = [], C = [], SGs = [];
    const byCls = new Map();
    const c = new THREE.Color();
    const pp = V();
    for (const [mat, list] of this.groups) {
      const L = look[mat] || look._default;
      if (!L) throw new Error('human: 재질 표에 없음 ' + mat);
      if (L.skip) continue;
      let out = byCls.get(L.cls);
      if (!out) byCls.set(L.cls, (out = []));
      for (const i of list) {
        const key = i * 64 + (L.id ?? 0);
        let j = newIdx.get(key);
        if (j == null) {
          j = SGs.length;
          newIdx.set(key, j);
          P.push(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]);
          U.push(this.uv[i * 2], this.uv[i * 2 + 1]);
          for (let k = 0; k < 4; k++) {
            SI.push(this.si[i * 4 + k]);
            SW.push(this.sw[i * 4 + k]);
          }
          SGs.push(this.sg[i]);
          c.copy(L.color);
          if (L.vary) {
            pp.set(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]);
            c.multiplyScalar(L.vary(pp));
          }
          C.push(c.r, c.g, c.b);
        }
        out.push(j);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
    const idx = [];
    const classes = [];
    const order = [...classOrder.filter((k) => byCls.has(k)), ...[...byCls.keys()].filter((k) => !classOrder.includes(k))];
    for (const k of order) {
      const list = byCls.get(k);
      geo.addGroup(idx.length, list.length, classes.length);
      classes.push(k);
      for (const i of list) idx.push(i);
    }
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const n = geo.attributes.normal;
    const map = new Map();
    for (let i = 0; i < SGs.length; i++) {
      const key = `${Math.round(P[i * 3] * 2e4)},${Math.round(P[i * 3 + 1] * 2e4)},${Math.round(P[i * 3 + 2] * 2e4)},${SGs[i]}`;
      let e = map.get(key);
      if (!e) map.set(key, (e = { x: 0, y: 0, z: 0, ids: [] }));
      e.x += n.getX(i);
      e.y += n.getY(i);
      e.z += n.getZ(i);
      e.ids.push(i);
    }
    for (const e of map.values()) {
      if (e.ids.length < 2) continue;
      const l = Math.hypot(e.x, e.y, e.z) || 1;
      for (const i of e.ids) n.setXYZ(i, e.x / l, e.y / l, e.z / l);
    }
    geo.computeBoundingSphere();
    return { geo, classes };
  }
}

// 고리(링)들을 이어 관을 만듭니다. rows[i] = { pts, v, mat, split }. 띠 i→i+1 의 재질은 rows[i].mat.
function loft(B, rows, o) {
  const N = rows[0].pts.length;
  const uLen = o.uLen ?? 1;
  const weight = o.weight;
  const matOf = o.matOf || ((i) => rows[i].mat);
  const mid = Math.max(0, Math.min(rows.length - 2, Math.floor(rows.length / 2)));
  const c = centroid(rows[mid].pts);
  let flip = false;
  {
    const p0 = rows[mid].pts[0];
    const p1 = rows[mid].pts[1];
    const p2 = rows[mid + 1].pts[1];
    const nn = V().subVectors(p1, p0).cross(V().subVectors(p2, p0));
    flip = nn.dot(V().subVectors(p0, c)) < 0;
    if (o.inside) flip = !flip;
  }
  let sg = B.nsg();
  let prev = null;
  let first = null;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const make = (g) => {
      const ids = [];
      for (let j = 0; j <= N; j++) {
        const p = r.pts[j % N];
        ids.push(B.v(p, (j / N) * uLen, r.v, weight(p, i, j % N, r), g));
      }
      return ids;
    };
    let cur = make(sg);
    if (!first) first = cur;
    if (prev) {
      for (let j = 0; j < N; j++) {
        const mat = matOf(i - 1, j);
        if (!mat) continue;
        const a = prev[j];
        const b = prev[j + 1];
        const cc = cur[j + 1];
        const d = cur[j];
        if (flip) {
          B.t(mat, a, cc, b);
          B.t(mat, a, d, cc);
        } else {
          B.t(mat, a, b, cc);
          B.t(mat, a, cc, d);
        }
      }
    }
    if (r.split && i < rows.length - 1) {
      sg = B.nsg();
      cur = make(sg);
    }
    prev = cur;
  }
  const cap = (row, other, mat) => {
    const cc = centroid(row.pts);
    const away = V().subVectors(cc, centroid(other.pts));
    const gi = B.nsg();
    const ci = B.v(cc, 0.5 * uLen, row.v, weight(cc, -1, 0, row), gi);
    const cid = [];
    for (let j = 0; j <= N; j++) cid.push(B.v(row.pts[j % N], (j / N) * uLen, row.v, weight(row.pts[j % N], -1, j % N, row), gi));
    const nn = V().subVectors(row.pts[0], cc).cross(V().subVectors(row.pts[1], cc));
    const f = nn.dot(away) < 0;
    for (let j = 0; j < N; j++) {
      if (f) B.t(mat, ci, cid[j + 1], cid[j]);
      else B.t(mat, ci, cid[j], cid[j + 1]);
    }
  };
  if (o.capA) cap(rows[0], rows[1], o.capA);
  if (o.capB) cap(rows[rows.length - 1], rows[rows.length - 2], o.capB);
}

// 매개변수 곡면 격자(u 는 돌아서 닫힘 가능). fn(u,v) → V3. 방향은 center 에서 바깥을 보게 맞춥니다.
function grid(B, nu, nv, fn, o) {
  const sg = o.sg ?? B.nsg();
  const ids = [];
  const pts = [];
  for (let j = 0; j <= nv; j++) {
    const row = [];
    const prow = [];
    for (let i = 0; i <= nu; i++) {
      const u = i / nu;
      const v = j / nv;
      const p = fn(o.closed && i === nu ? 0 : u, v);
      prow.push(p);
      const uv = o.uv ? o.uv(u, v) : [u, v];
      row.push(B.v(p, uv[0], uv[1], o.weight(p, u, v), sg));
    }
    ids.push(row);
    pts.push(prow);
  }
  const jm = Math.floor(nv / 2);
  const im = Math.floor(nu / 3);
  const p0 = pts[jm][im];
  const nn = V().subVectors(pts[jm][im + 1], p0).cross(V().subVectors(pts[Math.min(nv, jm + 1)][im], p0));
  const out = o.outward ? o.outward(p0) : V().subVectors(p0, o.center);
  let flip = nn.dot(out) < 0;
  if (o.inside) flip = !flip;
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const mat = o.matOf ? o.matOf((i + 0.5) / nu, (j + 0.5) / nv, pts[j][i]) : o.mat;
      if (!mat) continue;
      const a = ids[j][i];
      const b = ids[j][i + 1];
      const c = ids[j + 1][i + 1];
      const d = ids[j + 1][i];
      if (flip) {
        B.t(mat, a, c, b);
        B.t(mat, a, d, c);
      } else {
        B.t(mat, a, b, c);
        B.t(mat, a, c, d);
      }
    }
  }
  return pts;
}

// 점들을 따라가는 관(손가락·눈썹·꽁지머리·넥타이). radius(t), 끝은 둥글게.
function tube(B, mat, pts, radius, o = {}) {
  const N = o.N || 10;
  const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.5);
  const M = o.M || Math.max(6, pts.length * 4);
  const frames = curve.computeFrenetFrames(M, false);
  const rows = [];
  const flat = o.flat || 1;
  for (let k = 0; k <= M; k++) {
    const t = k / M;
    const c = curve.getPointAt(t);
    let n1 = frames.normals[k];
    let n2 = frames.binormals[k];
    if (o.up) {
      const tg = frames.tangents[k];
      const up = typeof o.up === 'function' ? o.up(t, c) : o.up;
      n1 = up.clone().addScaledVector(tg, -up.dot(tg)).normalize();
      n2 = V().crossVectors(tg, n1);
    }
    const r = radius(t);
    const ring = [];
    for (let j = 0; j < N; j++) {
      const a = (j / N) * Math.PI * 2 + (o.phase || 0);
      ring.push(c.clone().addScaledVector(n1, Math.cos(a) * r * flat).addScaledVector(n2, Math.sin(a) * r));
    }
    rows.push({ pts: ring, v: t, mat, t });
  }
  const addEnd = (atEnd) => {
    const k = atEnd ? M : 0;
    const tg = frames.tangents[k].clone().multiplyScalar(atEnd ? 1 : -1);
    const c = curve.getPointAt(atEnd ? 1 : 0);
    const r = radius(atEnd ? 1 : 0) * (o.endK ?? 1);
    const base = rows[atEnd ? rows.length - 1 : 0].pts;
    const extra = [];
    const steps = o.endSteps || [0.5, 0.8, 0.95];
    for (const f of steps) {
      const ang = (f * Math.PI) / 2;
      extra.push({ pts: base.map((p) => c.clone().add(V().subVectors(p, c).multiplyScalar(Math.cos(ang))).addScaledVector(tg, Math.sin(ang) * r)), v: atEnd ? 1 : 0, mat, t: atEnd ? 1 : 0 });
    }
    if (atEnd) rows.push(...extra);
    else rows.unshift(...extra.reverse());
  };
  if (o.roundEnd !== false) addEnd(true);
  if (o.roundStart) addEnd(false);
  loft(B, rows, { weight: o.weight, capA: o.roundStart ? mat : o.capStart, capB: o.roundEnd === false ? o.capEnd : mat, uLen: 1 });
}

// 상자(작은 버클 등, 평면 법선)
function box(B, mat, center, size, q, w) {
  const half = { x: size[0] / 2, y: size[1] / 2, z: size[2] / 2 };
  const faces = [
    [X, Y, Z], [X.clone().negate(), Y, Z.clone().negate()], [Y, Z, X], [Y.clone().negate(), Z, X.clone().negate()], [Z, X, Y], [Z.clone().negate(), X, Y.clone().negate()]
  ];
  for (const [n, a, b] of faces) {
    const sg = B.nsg();
    const ext = (vv) => Math.abs(vv.x) * half.x + Math.abs(vv.y) * half.y + Math.abs(vv.z) * half.z;
    const en = ext(n);
    const ea = ext(a);
    const eb = ext(b);
    const ids = [];
    for (const [sa, sb] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p = V().addScaledVector(n, en).addScaledVector(a, sa * ea).addScaledVector(b, sb * eb).applyQuaternion(q).add(center);
      ids.push(B.v(p, (sa + 1) / 2, (sb + 1) / 2, w, sg));
    }
    const crossAB = V().crossVectors(a, b);
    if (crossAB.dot(n) > 0) {
      B.t(mat, ids[0], ids[1], ids[2]);
      B.t(mat, ids[0], ids[2], ids[3]);
    } else {
      B.t(mat, ids[0], ids[2], ids[1]);
      B.t(mat, ids[0], ids[3], ids[2]);
    }
  }
}
// 닫히지 않은 띠(행렬)를 면으로. outFn(p) 쪽이 겉.
function openStrip(B, rows, mat, wfn, outFn, uvFn) {
  const sg = B.nsg();
  const ids = rows.map((r, i) => r.map((p, j) => {
    const uv = uvFn ? uvFn(j / (r.length - 1), i / (rows.length - 1)) : [j / (r.length - 1), i / (rows.length - 1)];
    return B.v(p, uv[0], uv[1], wfn(p), sg);
  }));
  for (let i = 0; i < rows.length - 1; i++) {
    for (let j = 0; j < rows[i].length - 1; j++) {
      const a = ids[i][j];
      const b = ids[i][j + 1];
      const c = ids[i + 1][j + 1];
      const d = ids[i + 1][j];
      const p0 = rows[i][j];
      const nn = V().subVectors(rows[i][j + 1], p0).cross(V().subVectors(rows[i + 1][j], p0));
      const out = outFn ? outFn(p0) : V(p0.x, 0, p0.z + 0.02);
      const m = typeof mat === 'function' ? mat(i, j) : mat;
      if (!m) continue;
      if (nn.dot(out) >= 0) {
        B.t(m, a, b, c);
        B.t(m, a, c, d);
      } else {
        B.t(m, a, c, b);
        B.t(m, a, d, c);
      }
    }
  }
  return ids;
}
// 얇은 원판(단추·로고). q 는 +Y 를 원판 법선으로 돌리는 회전
function disc(B, mat, center, r, h, q, w, N = 16) {
  const rows = [];
  for (const [yy, rr] of [[0, r], [h, r], [h, r * 0.6]]) {
    rows.push({ pts: Array.from({ length: N }, (_, j) => { const a = (j / N) * Math.PI * 2; return V(Math.cos(a) * rr, yy, Math.sin(a) * rr).applyQuaternion(q).add(center); }), v: yy, mat, split: yy === h && rr === r });
  }
  loft(B, rows, { weight: () => w, capB: mat });
}
// 표에서 n 개쯤 고르기(갈라지는 줄·첫줄·끝줄은 꼭 남김)
function pickRows(list, step) {
  if (step <= 1) return list;
  return list.filter((r, i) => i === 0 || i === list.length - 1 || r[4] || (list[i - 1] && list[i - 1][4]) || i % step === 0);
}

// ---------- 몸통 ----------
// y, 반폭, 앞 깊이, 뒤 깊이, 모서리 지수, 중심 z (골퍼와 같은 표)
const TORSO = [
  [0.8, 0.04, 0.035, 0.035, 2.0, -0.012],
  [0.835, 0.118, 0.07, 0.085, 2.2, -0.014],
  [0.875, 0.152, 0.083, 0.104, 2.3, -0.016],
  [0.925, 0.165, 0.089, 0.112, 2.4, -0.018],
  [0.975, 0.161, 0.09, 0.103, 2.4, -0.016],
  [1.02, 0.152, 0.092, 0.094, 2.4, -0.012],
  [1.075, 0.147, 0.096, 0.088, 2.4, -0.008],
  [1.14, 0.151, 0.101, 0.09, 2.5, -0.006],
  [1.21, 0.159, 0.109, 0.095, 2.5, -0.006],
  [1.28, 0.167, 0.115, 0.1, 2.6, -0.008],
  [1.345, 0.172, 0.112, 0.1, 2.7, -0.012],
  [1.395, 0.173, 0.099, 0.096, 2.8, -0.016],
  [1.43, 0.167, 0.083, 0.088, 2.7, -0.02],
  [1.452, 0.151, 0.07, 0.079, 2.5, -0.024],
  [1.468, 0.13, 0.064, 0.076, 2.3, -0.026],
  [1.482, 0.104, 0.06, 0.07, 2.15, -0.027],
  [1.502, 0.078, 0.058, 0.066, 2.0, -0.025],
  [1.545, 0.065, 0.056, 0.063, 2.0, -0.021],
  [1.585, 0.062, 0.051, 0.066, 2.1, -0.017],
  [1.625, 0.056, 0.038, 0.07, 2.1, -0.014]
];
function torsoAt(y) {
  const T = TORSO;
  let i = 0;
  while (i < T.length - 2 && y > T[i + 1][0]) i++;
  const k0 = T[Math.max(0, i - 1)];
  const k1 = T[i];
  const k2 = T[i + 1];
  const k3 = T[Math.min(T.length - 1, i + 2)];
  const t = clamp((y - k1[0]) / (k2[0] - k1[0]), 0, 1);
  const out = [];
  for (let c = 1; c < 6; c++) out.push(crs(k0[c], k1[c], k2[c], k3[c], t));
  return out;
}
// F.belly(배), F.chestK(가슴 볼륨), F.cloth(천 주름 세기: 0 맨살·1 셔츠)
function torsoPt(y, th, extra = 0, F = null) {
  const [a, bf, bb, n, cz] = torsoAt(y);
  const s = Math.sin(th);
  const c = Math.cos(th);
  const e = 2 / n;
  const x = a * sgnpow(s, e);
  const z = (c >= 0 ? bf : bb) * sgnpow(c, e);
  const nx = x / (a * a);
  const nz = z / Math.pow(c >= 0 ? bf : bb, 2);
  const nl = Math.hypot(nx, nz) || 1;
  const ax = Math.abs(x);
  let d = extra;
  if (c > 0) d += 0.011 * gauss(y - 1.31, 0.045) * gauss(ax - 0.075, 0.05) * c; // 가슴
  if (c < 0) d += 0.008 * gauss(y - 1.36, 0.05) * gauss(ax - 0.08, 0.045) * -c; // 날개뼈
  if (c < 0) d -= 0.005 * gauss(y - 1.2, 0.17) * gauss(x, 0.02) * -c; // 등골
  if (c < 0) d += 0.022 * gauss(y - 0.905, 0.05) * gauss(ax - 0.07, 0.06) * -c; // 엉덩이
  const belly = F ? F.belly || 0 : 0;
  if (belly && c > 0) d += 0.03 * belly * gauss(y - 1.1, 0.1) * Math.pow(c, 1.5); // 배
  if (belly) d += 0.008 * belly * gauss(y - 1.06, 0.12); // 옆구리 살
  const cloth = F ? F.cloth ?? 1 : 1;
  if (cloth > 0) {
    const tuckY = F && F.tuckY ? F.tuckY : 1.075;
    const tuck = gauss(y - tuckY, 0.045) * (y > tuckY - 0.065 ? 1 : 0);
    d += 0.004 * cloth * tuck * Math.sin(th * 7 + Math.sin(th * 3) * 1.6 + y * 60);
    const flank = gauss(Math.abs(s) - 0.93, 0.12) * smooth(1.08, 1.16, y) * smooth(1.37, 1.27, y);
    d += 0.002 * cloth * flank * Math.sin((y + c * 0.25) * 52 + (s > 0 ? 0 : 1.7)) * (0.6 + 0.4 * Math.sin(y * 23 + th));
    if (c > 0) d -= 0.0035 * cloth * gauss(y - 1.235, 0.03) * gauss(ax - 0.06, 0.07) * c;
  }
  if (F?.portrait && F.topKind !== 'none') {
    // Draw tension at the armholes, diagonal folds off the waist and a narrower neck.
    const stretch = smooth(.035,.13,ax) * gauss(y - 1.33, .096);
    d += .0036 * stretch * Math.sin(y * 78 + ax * 38);
    d += .0036 * gauss(y - 1.045, .095) * Math.cos(th*6 - y*52 + 1.4 * Math.sin(th*3));
    d -= .0083 * smooth(1.46,1.538,y);
  }
  return V(x + (nx / nl) * d, y, z + (nz / nl) * d + cz);
}
function torsoW(p) {
  const y = p.y;
  const ax = Math.abs(p.x);
  const sd = p.x >= 0 ? 'L' : 'R';
  const a1 = smooth(0.985, 1.13, y);
  const a2 = smooth(1.13, 1.3, y);
  const a3 = smooth(1.45, 1.515, y);
  const a4 = smooth(1.55, 1.605, y);
  const w = { hips: 1 - a1, spine: a1 * (1 - a2), chest: a2 * (1 - a3), neck: a3 * (1 - a4), head: a4 };
  const sh = smooth(0.08, 0.165, ax) * smooth(1.26, 1.42, y) * (1 - a3);
  if (sh > 0) {
    const k = w.chest;
    w.chest = k * (1 - 0.65 * sh);
    w['clav' + sd] = k * 0.4 * sh;
    w['delt' + sd] = k * 0.3 * sh * smooth(0.12, 0.175, ax);
  }
  const th = smooth(0.95, 0.82, y) * smooth(0.02, 0.11, ax);
  if (th > 0) {
    const k = w.hips;
    w.hips = k * (1 - 0.55 * th);
    w['thigh' + sd] = k * 0.55 * th;
  }
  return w;
}
function torsoSurface(y, th, off = 0, F = null) {
  const p = torsoPt(y, th, off, F);
  const e = 0.004;
  const a = torsoPt(y, th + e, off, F);
  const b = torsoPt(y + e, th, off, F);
  const n = V().subVectors(a, p).cross(V().subVectors(b, p)).normalize();
  if (n.dot(V(p.x, 0, p.z - torsoAt(y)[4])) < 0) n.negate();
  return { p, n };
}
const azim = (ph) => Math.abs(((((ph + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI); // 앞에서 떨어진 각

// 윗옷 모양 표: 밑단(hem, null=바지에 넣어 입음), 품(ease), 소매(sleeve: 'short'|'long'|'none'), 목(neck)
const TOPS = {
  tshirt: { hem: 0.905, ease: 0.006, sleeve: 'short', neck: 'crew', sleeveEnd: 0.2 },
  polo: { hem: null, ease: 0, sleeve: 'short', neck: 'polo', sleeveEnd: 0.16 },
  shirt: { hem: 0.9, ease: 0.006, sleeve: 'long', neck: 'collar', buttons: 6 },
  dressshirt: { hem: null, ease: 0, sleeve: 'long', neck: 'collar', buttons: 6, tie: true },
  jacket: { hem: 0.87, ease: 0.013, sleeve: 'long', neck: 'lapel', inner: 'white', buttons: 2, thick: true },
  hoodie: { hem: 0.885, ease: 0.014, sleeve: 'long', neck: 'hood', band: true, thick: true, pocket: true },
  jersey: { hem: 0.895, ease: 0.008, sleeve: 'short', neck: 'vneck', number: true, sleeveEnd: 0.19 },
  tank: { hem: 0.9, ease: 0.004, sleeve: 'none', neck: 'scoop' },
  tracksuit: { hem: 0.885, ease: 0.012, sleeve: 'long', neck: 'stand', band: true, zip: true, stripes: true, thick: true },
  none: { hem: null, ease: 0, sleeve: 'none', neck: 'bare' }
};
const BOTTOMS = {
  trousers: { len: 'long', belt: true },
  shorts: { len: 'short', belt: false, cut: 0.34 },
  skirt: { len: 'skirt', belt: false },
  tracksuit: { len: 'long', belt: false, stripes: true, cuff: true },
  jeans: { len: 'long', belt: true }
};
// 목둘레 높이(앞에서 떨어진 각 a 에서)
function necklineY(neck, a) {
  const front = Math.max(0, Math.cos(a));
  switch (neck) {
    case 'crew': return 1.478 - 0.024 * front * front; // 옆·뒤는 승모근 위로 올라 목이 짧아 보이게
    case 'vneck': return 1.478 - 0.075 * Math.max(0, 1 - a / 0.5) - 0.01 * front;
    case 'scoop': return 1.45 - 0.06 * Math.pow(front, 2);
    case 'gown': return 1.455 - .046*front*front;
    case 'hood': return 1.478 - 0.018 * front;
    case 'lapel': case 'collar': case 'polo': case 'stand': return 1.478;
    default: return 1.47;
  }
}
// 재킷 앞이 터진 각(앞에서 떨어진 각, y 에서). 안 셔츠·라펠·몸통 색이 같은 선을 씁니다.
const jacketOpen = (y) => 0.07 + 0.42 * smooth(1.13, 1.478, y);
// 몸통 고리의 품(밑단 위로 넉넉함). buildTorso 와 같은 식(안 셔츠 띠가 겉면 바로 위에 얹히도록)
function topEase(T, y) {
  return T.hem ? (T.ease + 0.008 * smooth(1.02, 0.93, y)) * smooth(T.hem - 0.01, T.hem + 0.02, y) * smooth(1.46, 1.3, y) : T.ease * smooth(1.46, 1.3, y);
}
function buildTorso(B, F) {
  const R = F.R;
  const T = F.top;
  const ys = [];
  for (let y = 0.8; y <= 1.625 + 1e-6; y += R.torsoDy) ys.push(y);
  ys.push(1.625);
  const marks = R.detail || R.bits ? [1.005, 1.478, 1.43, 1.452, 1.468] : [1.005, 1.478];
  if (T.hem) marks.push(T.hem);
  if (F.top.neck === 'vneck') marks.push(1.4, 1.44);
  const minGap = Math.min(0.006, R.torsoDy * 0.4);
  const list = ys.filter((y) => marks.every((b) => Math.abs(y - b) > minGap)).concat(marks.filter((m) => m <= 1.625)).sort((a, b) => a - b);
  const N = R.torsoN;
  const ease = (y) => (T.hem ? (T.ease + 0.008 * smooth(1.02, 0.93, y)) * smooth(T.hem - 0.01, T.hem + 0.02, y) * smooth(1.46, 1.3, y) : T.ease * smooth(1.46, 1.3, y));
  const rows = [];
  for (const y of list) {
    const mk = (extra) => Array.from({ length: N }, (_, j) => torsoPt(y, (j / N) * Math.PI * 2, extra, F));
    if (T.hem && Math.abs(y - T.hem) < 1e-6) {
      // 밑단 턱: 겉감 → 안감 → 바지(같은 높이에서 세 고리)
      rows.push({ pts: mk(T.ease + 0.008 + (T.band ? 0.003 : 0)), v: y, split: true, y, layer: 'top' });
      rows.push({ pts: mk(0.0015), v: y, split: true, y, layer: 'in' });
      rows.push({ pts: mk(0), v: y, y, layer: 'under' });
    } else rows.push({ pts: mk(ease(y)), v: y, y });
  }
  const isTop = (y, a, x) => {
    if (F.topKind === 'none') return false;
    const nY = necklineY(T.neck, a);
    if (y > nY) return false;
    if (T.neck === 'scoop' && Math.abs(Math.sin(a)) > 0.62 && y > 1.33 + 0.08 * (1 - Math.abs(Math.sin(a)))) return false;
    if (T.hem) return y > T.hem - 1e-4;
    return y > 1.005;
  };
  const matOf = (i, j) => {
    const r0 = rows[i];
    const r1 = rows[i + 1];
    if (r0.layer === 'top' && r1.layer === 'in') return 'topIn';
    if (r0.layer === 'in' && r1.layer === 'under') return null; // 감춤(같은 높이)
    const y = (r0.y + r1.y) / 2;
    const th = ((j + 0.5) / N) * Math.PI * 2;
    const a = azim(th);
    if (isTop(y, a)) {
      if (T.inner && r0.y > 1.13 && !F.portrait) {
        // 면 전체가 터진 자리 안일 때만 안 셔츠 색. 가장자리 계단은 buildTopBits 의 안 셔츠 띠가 덮습니다.
        const a0 = azim((j / N) * Math.PI * 2);
        const a1 = azim(((j + 1) / N) * Math.PI * 2);
        if (Math.max(a0, a1) < jacketOpen(Math.min(r0.y, r1.y)) - 0.02) return 'inner';
      }
      if (T.band && y < T.hem + 0.05) return 'topBand';
      if (T.zip && a < 0.012) return 'zip';
      if (T.stripes && Math.abs(Math.sin(th)) > 0.985 && y > 1.15) return 'accent';
      return 'top';
    }
    if (y > 1.4) return 'skin';
    if (F.topKind !== 'none' && y > 1.05 && y > (T.hem || 1.005)) return 'skin';
    if (y >= 1.005 && F.topKind === 'none') return 'skin';
    return F.bottomKind === 'skirt' ? 'skirt' : 'pants';
  };
  loft(B, rows, { weight: (p) => torsoW(p), matOf, capA: F.bottomKind === 'skirt' ? 'skirt' : 'pants', capB: 'skin', uLen: 1.0 });
}

// 목 장식(옷깃·띠·후드·넥타이·단추·벨트)
function buildTopBits(B, F) {
  const R = F.R;
  const T = F.top;
  const hero = R.detail;
  const chestW = () => ({ chest: 0.6, neck: 0.4 });
  const NC = hero ? 40 : 14;
  // 목둘레 띠(라운드·브이·스쿱·후드 아래): 겉에 얹힌 둥근 테
  const trimRing = (neck, mat, h, off) => {
    const N = hero ? 48 : 16;
    const rows = [];
    for (const [dy, o2] of [[-h, off * 0.3], [-h * 0.3, off], [h * 0.4, off * 0.9], [h, off * 0.25]]) {
      rows.push({ pts: Array.from({ length: N }, (_, j) => { const th = (j / N) * Math.PI * 2; const y = necklineY(neck, azim(th)); return torsoPt(y + dy, th, o2 + 0.001, F); }), v: dy, mat });
    }
    loft(B, rows, { weight: (p) => torsoW(p), uLen: 1 });
  };
  if (T.neck === 'gown') {
    trimRing('gown','trim',.012,.005);
    // Matching embroidery on both sides of a scalloped velvet neckline.
    for(const side of [-1,1]) {
      const curve=[];
      for(let i=0;i<=20;i++){
        const a=i/20*1.32;
        const dy=.003*Math.sin(i*1.26);
        const y=necklineY('gown',a)-.016+dy;
        curve.push(torsoPt(y,side*a,topEase(T,y)+.004,F));
      }
      tube(B,'accent',curve,()=>.0012,{N:5,M:34,weight:p=>torsoW(p)});
      for(let i=0;i<8;i++){
        const a=.09+i*.14;
        const y=necklineY('gown',a)-.027-.004*Math.sin(i*1.24);
        const {p,n}=torsoSurface(y,side*a,topEase(T,y)+.001,F);
        disc(B,'accent',p,.002,.0013,new THREE.Quaternion().setFromUnitVectors(Y,n),torsoW(p),7);
      }
    }
  }
  if (T.neck === 'crew') trimRing('crew', 'trim', 0.006, 0.0035);
  if (T.neck === 'vneck') trimRing('vneck', 'accent', 0.008, 0.0035);
  if (T.neck === 'scoop') trimRing('scoop', 'trim', 0.004, 0.0025);
  if (T.neck === 'polo' || T.neck === 'collar') {
    const pointy = T.neck === 'collar';
    const gap = pointy ? 0.1 : 0.26;
    const angs = [];
    for (let j = 0; j <= NC; j++) angs.push(gap + (j / NC) * (Math.PI * 2 - gap * 2));
    const standRows = [];
    for (const [y, off] of [[1.468, 0.004], [1.476, 0.009], [1.514, 0.0095], [1.519, 0.006]]) {
      standRows.push(angs.map((th) => {
        const p = torsoPt(y, th, 0, F);
        const c = V(0, y, torsoAt(y)[4]);
        return p.add(V().subVectors(p, c).setY(0).normalize().multiplyScalar(off));
      }));
    }
    const fall = [];
    const NF = hero ? 4 : 2;
    for (let k = 0; k <= NF; k++) {
      const f = k / NF;
      fall.push(angs.map((th) => {
        const a = azim(th);
        const front = smooth(1.3, 0.38, a);
        // 셔츠 깃은 앞 끝이 뾰족하게 더 내려옵니다
        const tip = pointy ? 0.03 * smooth(0.5, 0.1, a) : 0;
        const y = lerp(1.52, 1.476 - 0.024 * front - tip, Math.pow(f, 0.85));
        const off = lerp(0.0115, 0.0042, Math.pow(f, 0.6));
        return torsoPt(Math.min(1.517, y), th, off, F).add(V(0, lerp(0.002, 0.0035, f), 0));
      }));
    }
    openStrip(B, standRows, 'top', chestW, null);
    openStrip(B, fall, 'collar', chestW, null);
    // 앞섶과 단추
    const nBtn = T.buttons || 2;
    const yTop = 1.445;
    const yBot = T.buttons > 2 ? (T.hem ? T.hem + 0.03 : 1.04) : 1.412;
    if (hero) {
      for (let k = 0; k < nBtn; k++) {
        const y = lerp(yTop, yBot, nBtn > 1 ? k / (nBtn - 1) : 0);
        if (T.tie && k > 0 && y > 1.06) continue; // 넥타이에 가림
        const { p, n } = torsoSurface(y, 0, 0.002 + T.ease * 0.5, F);
        disc(B, 'button', p.addScaledVector(n, 0.002), 0.0055, 0.003, new THREE.Quaternion().setFromUnitVectors(Y, n), torsoW(p));
      }
      const rows = [];
      for (let y = yBot - 0.02; y <= 1.476; y += 0.03) rows.push(y);
      rows.push(1.476);
      openStrip(B, rows.map((y) => [-0.016, 0.016].map((x) => {
        const th = Math.asin(clamp(x / torsoAt(y)[0], -1, 1));
        const { p, n } = torsoSurface(y, th, 0.0018 + T.ease * 0.4, F);
        return p.addScaledVector(n, 0.0005);
      })), 'top', (p) => torsoW(p), null);
    }
    if (T.neck === 'polo' && hero) {
      const th = 0.62;
      const { p, n } = torsoSurface(1.345, th, 0.0015, F);
      disc(B, 'button', p, 0.011, 0.0015, new THREE.Quaternion().setFromUnitVectors(Y, n), { chest: 1 });
      const { p: p2, n: n2 } = torsoSurface(1.345, th, 0.003, F);
      disc(B, 'accent', p2, 0.0055, 0.0012, new THREE.Quaternion().setFromUnitVectors(Y, n2), { chest: 1 });
    }
  }
  if (T.tie) buildTie(B, F, 0.004);
  if (T.neck === 'lapel') {
    if (F.portrait) {
      // Turned-down shirt collar, folded through the clavicles as the player leans.
      const N=hero?36:18;
      const band=[];
      for(const [h,d] of [[1.46,.006],[1.483,.012],[1.512,.012],[1.52,.008]]) {
        band.push(Array.from({length:N+1},(_,i)=>torsoPt(h,i/N*Math.PI*2,d,F)));
      }
      openStrip(B,band,'inner',chestW,null);
      for(const sign of [-1,1]){
        const fold=[];
        for(let i=0;i<=6;i++){
          const t=i/6;
          fold.push(Array.from({length:6},(_,j)=>{
            const a=j/5,y=lerp(1.514,1.391+a*.065,t);
            return torsoPt(y,sign*lerp(.075+a*.63,.36+a*.065,t),.017+.008*Math.sin(t*Math.PI),F)
          }));
        }
        openStrip(B,fold,'inner',torsoW,null);
      }
    }
    // 재킷 깃: 뒤 목을 두르는 띠 + 앞으로 내려오는 접힌 라펠(양쪽)
    const NL = F.portrait ? (hero ? 24 : 11) : (hero ? 10 : 4);
    for (const s of [1, -1]) {
      const rows = [];
      for (let k = 0; k <= NL; k++) {
        const f = k / NL;
        const y = lerp(F.portrait ? 1.496 : 1.49, 1.14, f);
        const inner = F.portrait ? jacketOpen(y)*smooth(1.14,1.23,y) : jacketOpen(y); // 앞 터진 각
        const width = F.portrait ? .061*(1-.68*smooth(.41,1,f)) - .026*gauss(f-.25,.03)
          : lerp(0.05, 0.1, Math.sin(Math.min(1, f * 1.4) * Math.PI * 0.5)) * (1 - 0.6 * smooth(0.75, 1, f));
        const row = [];
        const M2 = hero ? 6 : 2;
        for (let m = 0; m <= M2; m++) {
          const g = m / M2;
          const th = s * (inner + (width / torsoAt(y)[0]) * g * 0.9);
          row.push(torsoPt(y, th, T.ease + 0.004 + 0.002 * Math.sin(g * Math.PI), F));
        }
        rows.push(row);
      }
      openStrip(B, rows, 'collar', (p) => torsoW(p), null);
    }
    // 안 셔츠: 터진 자리 전체를 덮는 매끈한 띠(몸통 면마다 색을 고르면 가장자리가 계단처럼 끊깁니다)
    {
      const NYi = hero ? 18 : 10;
      const NXi = hero ? 10 : 4;
      const rows = [];
      for (let k = 0; k <= NYi; k++) {
        const y = lerp(F.portrait ? 1.145 : 1.125, 1.476, k / NYi);
        const lim = F.portrait ? (.02+jacketOpen(y))*smooth(1.143,1.236,y) : jacketOpen(y)+.015;
        const row = [];
        for (let m = 0; m <= NXi; m++) row.push(torsoPt(y, lerp(-lim, lim, m / NXi), topEase(T, y) + (F.portrait ? .004 : (hero ? 0.0012 : 0.003)), F));
        rows.push(row);
      }
      openStrip(B, rows, 'inner', (p) => torsoW(p), null);
    }
    const N = hero ? 40 : 14;
    const rows = [];
    for (const [y, off] of [[1.462, 0.006], [1.49, 0.012], [1.505, 0.01]]) rows.push(Array.from({ length: N + 1 }, (_, j) => torsoPt(y, 0.45 + (j / N) * (Math.PI * 2 - 0.9), T.ease + off, F)));
    openStrip(B, rows, 'collar', chestW, null);
    if (T.tie !== false && F.outfit.tie !== false) buildTie(B, F, 0.0015);
    if (F.portrait) {
      for(const [off,h,d] of [[0,.013,.005],[.013,.007,.001]]) {
        const pocket=[];
        for(const v of [0,1])pocket.push(Array.from({length:7},(_,j)=>{
          const y=1.304+.012*j/6+v*h+off;
          return torsoPt(y,.532+.494*j/6,T.ease+d+.005,F)
        }));
        openStrip(B,pocket,off?'inner':'collar',torsoW,null)
      }
    }
    if (hero) {
      for (const y of [1.12, 1.03]) {
        const { p, n } = torsoSurface(y, -0.09, T.ease + 0.003, F);
        disc(B, 'button', p, 0.008, 0.003, new THREE.Quaternion().setFromUnitVectors(Y, n), torsoW(p));
      }
    }
  }
  if (T.neck === 'stand') {
    // 운동복 세운 깃(지퍼 앞)
    const N = hero ? 44 : 14;
    const rows = [];
    for (const [y, off] of [[1.46, 0.012], [1.475, 0.016], [1.53, 0.014], [1.535, 0.008]]) rows.push(Array.from({ length: N + 1 }, (_, j) => torsoPt(y, 0.05 + (j / N) * (Math.PI * 2 - 0.1), off, F)));
    openStrip(B, rows, 'top', chestW, null);
  }
  if (T.neck === 'hood') buildHood(B, F);
  if (T.pocket) {
    // 캥거루 주머니: 배 앞에 얹힌 한 겹(가장자리 도톰)
    const NP = hero ? 12 : 4;
    const rows = [];
    for (let k = 0; k <= NP; k++) {
      const y = lerp(0.93, 1.08, k / NP);
      const half = lerp(0.13, 0.085, k / NP);
      const row = [];
      for (let m = 0; m <= NP; m++) {
        const x = lerp(-half, half, m / NP);
        const th = Math.asin(clamp(x / torsoAt(y)[0], -1, 1));
        const edge = Math.min(k, NP - k, m, NP - m) === 0 ? 0 : 0.003;
        row.push(torsoPt(y, th, T.ease + 0.003 + edge, F));
      }
      rows.push(row);
    }
    openStrip(B, rows, 'topBand', (p) => torsoW(p), null);
  }
  if (F.top.number && R.decals) buildNumber(B, F);
  if (F.bottom.belt && !F.outfit.apron && (!T.hem || F.topKind === 'none')) {
    const N2 = R.torsoN;
    const mk = (y, off) => Array.from({ length: N2 }, (_, j) => torsoPt(y, (j / N2) * Math.PI * 2, off, F));
    const rows = [
      { pts: mk(0.983, 0.0), v: 0, mat: 'belt', split: true },
      { pts: mk(0.983, 0.006), v: 0.006, mat: 'belt', split: true },
      { pts: mk(1.024, 0.006), v: 0.047, mat: 'belt', split: true },
      { pts: mk(1.024, 0.0), v: 0.053, mat: 'belt' }
    ];
    loft(B, rows, { weight: () => ({ hips: 0.85, spine: 0.15 }), uLen: 1 });
    if (hero) {
      const { p, n } = torsoSurface(1.0035, 0, 0.006, F);
      const q = new THREE.Quaternion().setFromUnitVectors(Z, n);
      box(B, 'metal', p.clone().addScaledVector(n, 0.003), [0.05, 0.034, 0.006], q, { hips: 1 });
      box(B, 'belt', p.clone().addScaledVector(n, 0.0062), [0.032, 0.018, 0.002], q, { hips: 1 });
    }
  }
  if (F.outfit.apron) buildApron(B, F);
}
// 넥타이: 매듭에서 셔츠 앞을 따라 내려오는 납작한 띠(끝은 뾰족)
function buildTie(B, F, off0) {
  const hero = F.R.detail;
  const pts = [];
  const n = [];
  const yEnd = 1.02;
  for (let k = 0; k <= 8; k++) {
    const y = lerp(1.47, yEnd, k / 8);
    const { p, n: nn } = torsoSurface(y, 0, off0 + F.top.ease + 0.004 + 0.004 * smooth(1.3, 1.1, y) * (F.belly || 0), F);
    pts.push(p);
    n.push(nn);
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const M = hero ? 24 : 6;
  const rows = [];
  for (let k = 0; k <= M; k++) {
    const t = k / M;
    const c = curve.getPointAt(t);
    const nn = n[Math.min(8, Math.round(t * 8))];
    const side = V().crossVectors(curve.getTangentAt(t), nn).normalize();
    const w = t < 0.07 ? lerp(0.018, 0.011, t / 0.07) : lerp(0.011, 0.04, smooth(0.07, 0.85, t)) * (t > 0.93 ? lerp(1, 0.05, (t - 0.93) / 0.07) : 1);
    const th = 0.004;
    const ring = [];
    const NR = 8;
    for (let j = 0; j < NR; j++) {
      const a = (j / NR) * Math.PI * 2;
      ring.push(c.clone().addScaledVector(side, Math.cos(a) * w).addScaledVector(nn, Math.sin(a) * th + th * (t < 0.07 ? 1.6 : 0)));
    }
    rows.push({ pts: ring, v: t, mat: 'tie' });
  }
  loft(B, rows, { weight: (p) => torsoW(p), capA: 'tie', capB: 'tie' });
}
// 후드: 목 뒤에 접혀 내려앉은 두꺼운 천(뒤로 갈수록 두툼) + 앞 끈 두 가닥
function buildHood(B, F) {
  const hero = F.R.detail;
  const N = hero ? 40 : 12;
  const T = F.top;
  const rows = [];
  const prof = [[0.0, 0.003, 0], [0.16, 0.024, 0.026], [0.36, 0.07, 0.006], [0.56, 0.088, -0.06], [0.76, 0.07, -0.13], [0.9, 0.034, -0.16], [1.0, 0.006, -0.155]];
  for (const [f, off, dy] of prof) {
    rows.push({ pts: Array.from({ length: N }, (_, j) => {
      const th = (j / N) * Math.PI * 2;
      const a = azim(th);
      // 뒤 가운데로 모읍니다: 옆(어깨 쪽)은 목둘레 테만, 아래 끝은 등 가운데에서 둥근 U 자로 처집니다(어깨 끝까지 퍼진 방석처럼 보이지 않게)
      const back = smooth(1.0, 2.85, a);
      const y = 1.476 + dy * Math.pow(back, 1.1) + 0.016 * (1 - back) * Math.sin(Math.PI * Math.min(1, f * 1.6));
      return torsoPt(Math.min(1.52, y), th, T.ease + off * (0.1 + 1.0 * back * back), F);
    }), v: f, mat: 'top' });
  }
  loft(B, rows, { weight: (p) => ({ chest: 0.7, neck: 0.3 }), uLen: 1, capA: 'topIn' });
  // 끈
  for (const s of [1, -1]) {
    const pts = [];
    for (let k = 0; k <= 4; k++) {
      const y = lerp(1.462, 1.3, k / 4);
      pts.push(torsoPt(y, s * 0.11, T.ease + 0.006, F));
    }
    tube(B, 'lace', pts, () => 0.0032, { N: hero ? 6 : 3, M: hero ? 10 : 3, weight: () => ({ chest: 1 }) });
  }
}
// 앞치마: 가슴 판 + 허리 아래 넓은 판(허벅지 앞으로 곧게 떨어짐) + 목끈 + 허리끈
// 두 판은 허리끈(1.04) 자리에서 만나고 끈이 이음매를 덮습니다. 아래 판은 허벅지 앞보다 1cm 넘게 떠 있어 다리가 뚫고 나오지 않습니다.
function buildApron(B, F) {
  const hero = F.R.detail;
  const T = F.top;
  const off = T.ease + 0.008 + 0.003 * F.belly + (T.thick ? 0.003 : 0);
  const yTop = 1.36;
  const yWaist = 1.04;
  const yBot = 0.52;
  const onTorso = (x, y) => {
    const a = torsoAt(y)[0];
    return torsoPt(y, Math.asin(clamp(x / (a + off), -1, 1)), off, F);
  };
  // 가슴 판: 상의 겉면을 따라(줄 간격이 촘촘해야 가슴 볼륨이 판을 뚫지 않습니다)
  const far = !F.R.bits;
  const NXb = hero ? 10 : far ? 2 : 4;
  const NYb = hero ? 14 : far ? 3 : 8;
  const bib = [];
  for (let k = 0; k <= NYb; k++) {
    const y = lerp(yTop, yWaist, k / NYb);
    const half = lerp(0.1, 0.115, k / NYb);
    const row = [];
    for (let m = 0; m <= NXb; m++) row.push(onTorso(lerp(-half, half, m / NXb), y));
    bib.push(row);
  }
  // 아래 판: 허리에서는 몸에 붙고, 아래로는 허벅지 앞을 스치는 평평한 천(가운데가 살짝 앞)
  const zc = Math.max(0.11, onTorso(0, 0.98).z + 0.014, onTorso(0, 1.0).z + 0.006);
  const NXl = hero ? 14 : far ? 2 : 6;
  const ysl = hero ? [1.04, 1.02, 1.0, 0.98, 0.96, 0.94, 0.92, 0.9, 0.87, 0.84, 0.8, 0.75, 0.7, 0.65, 0.6, 0.56, 0.52] : far ? [1.04, 0.96, 0.8, 0.52] : [1.04, 1.0, 0.96, 0.9, 0.8, 0.66, 0.52];
  const lower = ysl.map((y) => {
    const half = lerp(0.165, 0.2, smooth(1.04, 0.6, y));
    const row = [];
    for (let m = 0; m <= NXl; m++) {
      const x = lerp(-half, half, m / NXl);
      const u = x / half;
      const hug = onTorso(x, Math.max(y, 0.98));
      const sheet = zc - 0.014 * u * u + (hero ? 0.0025 * Math.sin(u * 9) * smooth(0.95, 0.7, y) : 0);
      const w = smooth(0.99, 0.9, y);
      row.push(V(x * lerp(1, 0.97, w) + (hug.x - x) * (1 - w), y, lerp(hug.z, Math.max(sheet, hug.z), w)));
    }
    return row;
  });
  const apronW = (p) => {
    if (p.y > 1.0) return torsoW(p);
    // 아래로 갈수록 골반(앞으로 기울어 밑단을 다리 속으로 밀어 넣음) 대신 두 허벅지에.
    // 가운데는 두 다리 반반(끊기지 않게), 다리 앞은 그 다리를 따라가 걸을 때 무릎이 뚫고 나오지 않게.
    const t = smooth(0.98, 0.72, p.y);
    const side = clamp(p.x / 0.09, -1, 1);
    return { hips: 1 - t, thighL: t * (0.5 + 0.4 * side), thighR: t * (0.5 - 0.4 * side) };
  };
  for (const rows of [bib, lower]) {
    openStrip(B, rows, 'apron', apronW, (p) => V(p.x * 0.3, 0, 1));
    // 뒤판(얇은 두 번째 면, 안감)
    openStrip(B, rows.map((r) => r.map((p) => p.clone().add(V(0, 0, -0.0025)))), 'apronIn', apronW, (p) => V(-p.x * 0.3, 0, -1));
  }
  // 목끈과 허리끈(판보다 바깥)
  for (const s of [1, -1]) {
    const pts = [];
    for (let k = 0; k <= 4; k++) {
      const f = k / 4;
      const y = lerp(yTop, 1.47, f);
      const th = s * lerp(0.6, 1.6, f);
      pts.push(torsoPt(y, th, off + 0.001, F));
    }
    tube(B, 'apron', pts, () => 0.005, { N: hero ? 6 : 3, M: hero ? 8 : 3, flat: 0.4, weight: (p) => torsoW(p), roundEnd: false });
    const w = [];
    for (let k = 0; k <= 6; k++) w.push(torsoPt(yWaist, s * lerp(0.0, Math.PI - 0.15, k / 6), off + 0.0035, F));
    tube(B, 'apron', w, () => 0.008, { N: hero ? 6 : 3, M: hero ? 14 : 4, flat: 0.3, up: (t, c) => V(c.x, 0, c.z + 0.012).normalize(), weight: (p) => torsoW(p), roundEnd: false });
  }
}
// 등번호: 등판 위에 얹힌 얇은 판, 숫자 지도(0~9)에서 칸을 골라 씁니다.
function buildNumber(B, F) {
  const num = String(F.outfit.number ?? 7).slice(0, 2);
  const digits = num.split('');
  const NX = 4;
  const NY = 5;
  const T = F.top;
  const place = (yC, hgt, wid, back) => {
    digits.forEach((dg, di) => {
      const cx = (di - (digits.length - 1) / 2) * wid * 1.05;
      const rows = [];
      for (let k = 0; k <= NY; k++) {
        const y = yC + hgt * (0.5 - k / NY);
        const row = [];
        for (let m = 0; m <= NX; m++) {
          const off = cx + wid * (m / NX - 0.5);
          const a0 = torsoAt(y)[0];
          const th = back ? Math.PI - Math.asin(clamp(-off / a0, -1, 1)) : Math.asin(clamp(off / a0, -1, 1));
          row.push(torsoPt(y, th, T.ease + 0.0022, F));
        }
        rows.push(row);
      }
      const d = +dg;
      openStrip(B, rows, 'decal', (p) => torsoW(p), (p) => V(p.x, 0, p.z - torsoAt(p.y)[4]), (u, v) => [(d + u) / 10, 1 - v]);
    });
  };
  place(1.25, 0.17, 0.095, true);
  if (F.R.detail) place(1.34, 0.055, 0.032, false);
}

// ---------- 팔 ----------
// 맨살 팔 반지름(앞·옆). 골퍼 팔의 맨살 부분 + 어깨(삼각근)를 이어 만든 표. s 는 골퍼 표 단위(위팔 0.30·아래팔 0.26).
const ARM_BARE = [
  [0.02, 0.054, 0.055], [0.06, 0.0525, 0.053], [0.1, 0.0495, 0.0492], [0.14, 0.0468, 0.0458],
  [0.1635, 0.0455, 0.0445], [0.2, 0.0465, 0.0435], [0.245, 0.0425, 0.0402], [0.285, 0.0388, 0.0398],
  [0.315, 0.0408, 0.0402], [0.36, 0.0405, 0.0365], [0.42, 0.0355, 0.031], [0.48, 0.0298, 0.0248],
  [0.525, 0.0268, 0.0208], [0.56, 0.025, 0.0195]
];
function armBareAt(s0) {
  for (let i = 0; i < ARM_BARE.length - 1; i++) {
    if (s0 <= ARM_BARE[i + 1][0]) {
      const t = clamp((s0 - ARM_BARE[i][0]) / (ARM_BARE[i + 1][0] - ARM_BARE[i][0]), 0, 1);
      return [lerp(ARM_BARE[i][1], ARM_BARE[i + 1][1], t), lerp(ARM_BARE[i][2], ARM_BARE[i + 1][2], t)];
    }
  }
  const l = ARM_BARE[ARM_BARE.length - 1];
  return [l[1], l[2]];
}
// 소매 종류에 따라 팔 고리 표를 만듭니다: [s, 앞, 옆, 재질, 끊음]
function armRings(F) {
  const T = F.top;
  const rings = [];
  const sleeve = F.topKind === 'none' ? 'none' : T.sleeve;
  const R = F.R;
  const step = R.armStep;
  const bare = ARM_BARE.map((r) => r[0]);
  if (sleeve === 'none') {
    for (const s of bare) rings.push([s, ...armBareAt(s), 'skin']);
  } else if (sleeve === 'short') {
    const e = T.sleeveEnd || 0.16;
    const ease = 0.0075 + (T.ease || 0) * 0.5;
    for (const s of [0.02, 0.06, 0.1, 0.14, e - 0.025].filter((x) => x < e - 0.01)) {
      const [a, b] = armBareAt(s);
      rings.push([s, a + (ease + 0.003) * smooth(0.02, 0.12, s) + 0.0015, b + (ease + 0.003) * smooth(0.02, 0.12, s) + 0.0015, 'top']);
    }
    const [a, b] = armBareAt(e);
    rings.push([e, a + ease + 0.002, b + ease + 0.002, F.top.number ? 'accent' : 'top', true]);
    rings.push([e + 0.0035, a + ease - 0.001, b + ease - 0.001, 'topIn', true]);
    rings.push([e + 0.0035, a, b, 'skin']);
    for (const s of bare.filter((x) => x > e + 0.02)) rings.push([s, ...armBareAt(s), 'skin']);
  } else {
    const ease = 0.008 + (T.ease || 0) * 0.6;
    const e = 0.535;
    const list = F.portrait ? [.02,.04,.06,.1,.14,.19,.23,.245,.261,.275,.285,.298,.315,.33,.35,.36,.39,.42,.46,.48,.501,.51]
      : [0.02, 0.06, 0.1, 0.14, 0.2, 0.245, 0.285, 0.315, 0.36, 0.42, 0.48, 0.51];
    for (const s of list) {
      const [a, b] = armBareAt(s);
      const elbowFold = Math.abs(s - 0.31) < 0.03 ? 0.002 : 0;
      // 소매 윗머리는 몸에 붙게(넉넉함을 어깨 끝에서 0.4 배부터 늘림): 어깨가 패드처럼 솟지 않게
      const capEase = 0.4 + 0.6 * smooth(0.02, 0.16, s);
      rings.push([s, a + ease * capEase * (1 - 0.35 * smooth(0.3, 0.5, s)) + elbowFold, b + ease * capEase * (1 - 0.35 * smooth(0.3, 0.5, s)), 'top']);
    }
    const [a, b] = armBareAt(e);
    const cuff = T.band || T.thick ? 0.0035 : 0.002;
    rings.push([e - 0.012, a + ease * 0.6 + cuff, b + ease * 0.6 + cuff, T.band ? 'topBand' : 'top']);
    rings.push([e, a + ease * 0.6 + cuff, b + ease * 0.6 + cuff, T.band ? 'topBand' : 'top', true]);
    rings.push([e + 0.0035, a + ease * 0.4, b + ease * 0.4, 'topIn', true]);
    if(F.portrait&&T.neck==='lapel'){
      rings.push([e+.0035,a+.005,b+.004,'inner',true]);
      rings.push([e+.016,a+.004,b+.004,'inner',true]);
      rings.push([e+.018,a,b,'skin']);
    }else rings.push([e + 0.0035, a, b, 'skin']);
    rings.push([0.56, ...armBareAt(0.56), 'skin']);
  }
  if (step > 1) return rings.filter((r, i) => i === 0 || i === rings.length - 1 || r[4] || (rings[i - 1] && rings[i - 1][4]) || i % step === 0);
  return rings;
}
function armW(s, sd) {
  const L_UP = L_UP0;
  const L_FORE = L_FORE0;
  const c = 1 - smooth(-0.075, 0.0, s);
  const a = smooth(-0.01, 0.1, s);
  const dl = (1 - c) * (1 - a);
  const e = smooth(L_UP - 0.055, L_UP + 0.035, s);
  const t = smooth(L_UP + 0.045, L_UP + 0.2, s);
  const h = smooth(L_UP + L_FORE - 0.025, L_UP + L_FORE, s) * 0.5;
  return {
    ['clav' + sd]: c * 0.65,
    chest: c * 0.35,
    ['delt' + sd]: dl,
    ['arm' + sd]: (1 - c - dl) * (1 - e),
    ['fore' + sd]: e * (1 - t),
    ['twist' + sd]: e * t * (1 - h),
    ['hand' + sd]: e * t * h
  };
}
function buildArm(B, sd, F) {
  const s = sd === 'L' ? 1 : -1;
  const S = BIND0['arm' + sd];
  const d = V(s * SA, -CA, 0);
  const N = F.R.armN;
  const torn = F.outfit.torn;
  const ringAt = (c, n, rf, rs, ss, hemTorn) => {
    const e1 = Z.clone().addScaledVector(n, -Z.dot(n)).normalize();
    const e2 = V().crossVectors(n, e1);
    const pts = [];
    for (let j = 0; j < N; j++) {
      const a = (j / N) * Math.PI * 2;
      const back = Math.max(0, -Math.cos(a));
      const bump = 0.006 * gauss(ss - L_UP0 + 0.008, 0.022) * Math.pow(back, 3);
      const top = Math.max(0, -s * Math.sin(a));
      const squash = 1 - 0.42 * smooth(0.15, -0.02, ss) * top * top;
      const under = Math.max(0, s * Math.sin(a));
      const fold = F.R.detail && ss < 0.165 && ss > 0.02 && F.top.sleeve !== 'none' ? 0.0022 * under * Math.sin(ss * 120 + a * 2) : 0;
      const crease = F.portrait && F.top.sleeve === 'long'
        ? .0036 * gauss(ss - L_UP0,.093) * Math.cos(ss*172+4*Math.sin(a+.45))
          + .002 * gauss(ss-.48,.045) * Math.cos(ss*142+a*2) : 0;
      let pp = c.clone().addScaledVector(e1, Math.cos(a) * (rf + bump + fold + crease)).addScaledVector(e2, Math.sin(a) * (rs + bump + fold + crease) * squash);
      if (hemTorn) pp.addScaledVector(n, 0.018 * (Math.abs(((j * 0.37 + (sd === 'L' ? 0.2 : 0.7)) % 1) - 0.5) * 2) - 0.006);
      pts.push(pp);
    }
    return pts;
  };
  const rows = [];
  const n0 = V(s, -0.25, 0).normalize();
  const n1 = V(s, 0, 0).add(d).normalize();
  const rings = armRings(F);
  const m0 = rings[0][3];
  rows.push({ pts: ringAt(V(s * 0.112, 1.398, -0.022), n0, 0.046, 0.04, -0.07), v: -0.07, mat: m0, s: -0.07 });
  rows.push({ pts: ringAt(V(s * 0.148, 1.418, -0.022), n1, m0 === 'skin' ? 0.052 : 0.056, m0 === 'skin' ? 0.052 : 0.056, -0.03), v: -0.03, mat: m0, s: -0.03 });
  for (const [s0, rf, rs, mat, split] of rings) {
    const ss = armS(s0);
    rows.push({ pts: ringAt(S.clone().addScaledVector(d, ss), d, rf, rs, ss, torn && split && mat !== 'topIn' && mat !== 'skin'), v: ss, mat, split, s: ss });
  }
  // 어깨 위쪽 점은 팔을 내릴 때 팔과 함께 돌아 어깨 끝이 상자 모서리처럼 꺾입니다.
  // 소매 윗머리(s < 0.22)의 위쪽 절반을 쇄골(0.75)·삼각근(0.25) 쪽으로 넘겨, 팔을 내려도 어깨 위가 둥글게 이어지게 합니다.
  const longSleeve = F.topKind !== 'none' && F.top.sleeve === 'long';
  const capK = longSleeve ? 1 : 0.6;
  loft(B, rows, {
    weight: (p, i, j, r) => {
      const w = armW(r.s, sd);
      const a = (j / N) * Math.PI * 2;
      const top = Math.max(0, -s * Math.sin(a));
      const k = capK * Math.pow(top, 0.7) * smooth(0.22, 0.05, r.s) * smooth(-0.08, -0.02, r.s);
      if (k <= 0) return w;
      const cap = { ['clav' + sd]: 0.5, ['delt' + sd]: 0.5 };
      const out = {};
      for (const key in w) out[key] = w[key] * (1 - k);
      for (const key in cap) out[key] = (out[key] || 0) + cap[key] * k;
      return out;
    },
    capA: m0,
    uLen: 0.36
  });
}

// ---------- 다리 ----------
// 바지 표(골퍼): 엉덩이·허벅지 넉넉, 무릎에서 좁아지고 밑단은 신발 위에서 한 번 접힘.
const LEG_PANTS = [
  [-0.06, 0.07, 0.07], [-0.02, 0.088, 0.091], [0.04, 0.093, 0.095], [0.12, 0.087, 0.088], [0.22, 0.076, 0.077],
  [0.31, 0.066, 0.067], [0.37, 0.0605, 0.0615], [0.42, 0.058, 0.0595], [0.47, 0.0575, 0.0585], [0.53, 0.0585, 0.0578],
  [0.6, 0.057, 0.0556], [0.66, 0.0552, 0.0542], [0.71, 0.0545, 0.0538], [0.74, 0.0562, 0.0552], [0.765, 0.0566, 0.0558],
  [0.79, 0.0578, 0.057], [0.806, 0.0585, 0.0578]
];
// 맨다리(허벅지·무릎·종아리·발목)
const LEG_BARE = [
  [-0.06, 0.068, 0.068], [-0.02, 0.084, 0.087], [0.04, 0.086, 0.088], [0.12, 0.077, 0.079], [0.22, 0.066, 0.066],
  [0.31, 0.056, 0.055], [0.37, 0.049, 0.049], [0.42, 0.0465, 0.047], [0.47, 0.047, 0.0475], [0.53, 0.0515, 0.049],
  [0.6, 0.048, 0.044], [0.66, 0.04, 0.036], [0.71, 0.033, 0.03], [0.74, 0.031, 0.029], [0.79, 0.031, 0.03], [0.811, 0.033, 0.032]
];
const tableAt = (T, s, c) => {
  for (let i = 0; i < T.length - 1; i++) if (s <= T[i + 1][0]) return lerp(T[i][c], T[i + 1][c], clamp((s - T[i][0]) / (T[i + 1][0] - T[i][0]), 0, 1));
  return T[T.length - 1][c];
};
function legRings(F) {
  const Bt = F.bottom;
  const out = [];
  const step = F.R.legStep;
  if (Bt.len === 'long') {
    const cuff = Bt.cuff;
    for (const r of LEG_PANTS) {
      if (cuff && r[0] > 0.74) continue;
      out.push([r[0], r[1] * (cuff ? lerp(1, 0.82, smooth(0.55, 0.74, r[0])) : 1), r[2] * (cuff ? lerp(1, 0.82, smooth(0.55, 0.74, r[0])) : 1), 'pants']);
    }
    if (cuff) {
      out.push([0.765, 0.044, 0.043, 'topBand']);
      out.push([0.78, 0.042, 0.041, 'topBand', true]);
      out.push([0.784, 0.039, 0.038, 'pantsIn', true]);
      out.push([0.784, 0.033, 0.032, 'sock']);
      out.push([0.811, 0.035, 0.034, 'sock']);
    } else {
      out[out.length - 1][4] = true;
      out.push([0.811, 0.0555, 0.0548, 'pantsIn', true]);
      out.push([0.811, 0.036, 0.034, 'pantsIn']);
    }
  } else {
    const cut = Bt.len === 'short' ? Bt.cut || 0.34 : -1;
    for (const r of LEG_BARE) {
      const s = r[0];
      if (cut > 0 && s <= cut) {
        const ease = 0.012 + 0.006 * smooth(0.1, cut, s);
        out.push([s, tableAt(LEG_PANTS, s, 1) + ease * 0.3, tableAt(LEG_PANTS, s, 2) + ease * 0.3, 'pants']);
        continue;
      }
      if (cut > 0 && out.length && out[out.length - 1][3] === 'pants') {
        const a = tableAt(LEG_PANTS, cut, 1) + 0.008;
        const b = tableAt(LEG_PANTS, cut, 2) + 0.008;
        out.push([cut, a, b, 'pants', true]);
        out.push([cut + 0.004, a - 0.003, b - 0.003, 'pantsIn', true]);
        out.push([cut + 0.004, tableAt(LEG_BARE, cut, 1), tableAt(LEG_BARE, cut, 2), F.legsMat]);
      }
      const sock = s > 0.715;
      out.push([s, r[1] + (sock ? 0.002 : 0), r[2] + (sock ? 0.002 : 0), sock ? 'sock' : F.legsMat]);
    }
  }
  if (step > 1) return out.filter((r, i) => i === 0 || i === out.length - 1 || r[4] || (out[i - 1] && out[i - 1][4]) || i % step === 0 || Math.abs(r[0] - 0.42) < 0.03);
  return out;
}
function legW(s, sd) {
  const h = 1 - smooth(-0.07, 0.11, s);
  const k = smooth(0.36, 0.48, s);
  return { hips: h * 0.6, ['thigh' + sd]: (1 - h * 0.6) * (1 - k), ['shin' + sd]: k };
}
function buildLeg(B, sd, F) {
  const s = sd === 'L' ? 1 : -1;
  const H = BIND0['thigh' + sd];
  const d = V().subVectors(BIND0['foot' + sd], H).normalize();
  const e1 = Z.clone().addScaledVector(d, -Z.dot(d)).normalize();
  const e2 = V().crossVectors(d, e1);
  const N = F.R.legN;
  const hero = F.R.detail;
  const rings = legRings(F);
  const torn = F.outfit.torn;
  // 윗옷을 밖으로 내어 입으면 밑단 위 다리 윗부분을 조금 가늘게(셔츠 밖으로 비죽 나오지 않게)
  const tuckOut = F.top.hem && F.topKind !== 'none' ? 1 : F.bottomKind === 'skirt' ? 1 : 0;
  const rows = rings.map(([ss, rf0, rs0, mat, split]) => {
    const thin = 1 - 0.13 * tuckOut * smooth(0.12, -0.02, ss);
    const rf = rf0 * thin;
    const rs = rs0 * thin;
    const pts = [];
    const cloth = mat === 'pants';
    for (let j = 0; j < N; j++) {
      const a = (j / N) * Math.PI * 2;
      const crease = cloth && F.bottom.len === 'long' ? 0.0035 * gauss(Math.atan2(Math.sin(a), Math.cos(a)), 0.22) * smooth(0.1, 0.25, ss) * (ss < 0.79 ? 1 : 0) : 0;
      const inner = Math.max(0, -Math.sin(a) * s) * 0.006 * smooth(0.25, 0.0, ss);
      const ca = Math.cos(a);
      let bulge = 0;
      bulge += 0.0045 * gauss(ss - 0.43, 0.035) * Math.pow(Math.max(0, ca), 4);
      bulge -= 0.003 * gauss(ss - 0.43, 0.02) * Math.pow(Math.max(0, -ca), 2);
      bulge += 0.006 * gauss(ss - 0.54, 0.06) * Math.pow(Math.max(0, -ca), 2);
      bulge += 0.0035 * gauss(ss - 0.06, 0.08) * Math.pow(Math.max(0, -ca), 2) * (1 - inner * 100);
      let hem = 0;
      if (cloth && F.bottom.len === 'long' && !F.bottom.cuff) {
        const brk = gauss(ss - 0.755, 0.03) * (0.6 + 0.4 * Math.max(0, ca));
        if (hero) bulge += 0.0028 * brk * Math.sin(a * 2 + ss * 210 + s);
        hem = smooth(0.72, 0.8, ss) * (0.011 * Math.max(0, -ca) - 0.004 * Math.max(0, ca));
      }
      if (torn && split && cloth) hem += 0.03 * Math.abs(((j * 0.41 + (sd === 'L' ? 0.1 : 0.6)) % 1) - 0.5) - 0.01;
      // 줄무늬(운동복 바지 옆선)
      pts.push(H.clone().addScaledVector(d, ss + hem).addScaledVector(e1, ca * (rf + crease + bulge)).addScaledVector(e2, Math.sin(a) * (rs - inner + bulge * 0.6)));
    }
    return { pts, v: ss, mat, split, s: ss };
  });
  const stripes = F.bottom.stripes;
  // 윗옷 밑단·치마 안쪽으로 들어간 다리 윗부분은 겉옷 색으로(자세에 따라 살짝 비쳐도 티 나지 않게)
  const coverY = F.bottomKind === 'skirt' ? 0.6 : F.top.hem && F.topKind !== 'none' ? F.top.hem + 0.004 : -1;
  const coverMat = F.bottomKind === 'skirt' ? 'skirt' : F.top.band ? 'topBand' : 'top';
  const matOf = (i, j) => {
    const m0 = rows[i].mat;
    if (coverY > 0) {
      // 띠(고리 둘) 전체의 평균 높이로 정해 이빨 모양 경계가 생기지 않게
      // 면의 가장 낮은 점이 밑단보다 2cm 넘게 위일 때만 겉옷 색. 경계(이빨 모양)는 윗옷 안에 숨고,
      // 자세를 잡아 다리가 돌아도 밑단 아래로 겉옷 색 조각이 삐져나오지 않습니다.
      const lo = Math.min(rows[i].pts[j].y, rows[i].pts[(j + 1) % N].y, rows[i + 1].pts[j].y, rows[i + 1].pts[(j + 1) % N].y);
      if (lo > coverY + 0.02) return coverMat;
    }
    const m = m0;
    if (stripes && m === 'pants') {
      const a = ((j + 0.5) / N) * Math.PI * 2;
      if (Math.abs(Math.sin(a) * s - 1) < 0.02 + 2 / N) return 'accent';
    }
    return m;
  };
  loft(B, rows, { weight: (p, i, j, r) => legW(r.s, sd), matOf, capA: rows[0].mat, capB: rows[rows.length - 1].mat, uLen: 0.36 });
}
// 치마·앞치마가 다리(바인드 자세 맨다리)를 덮도록 점을 다리 축에서 바깥으로 밀어냅니다(허벅지가 천을 뚫어 얼룩처럼 보이지 않게).
function clearLegs(p, margin) {
  for (const sd of ['L', 'R']) {
    const Hj = BIND0['thigh' + sd];
    const d = V().subVectors(BIND0['foot' + sd], Hj).normalize();
    const ss = V().subVectors(p, Hj).dot(d);
    if (ss < -0.1 || ss > 0.5) continue;
    const c = Hj.clone().addScaledVector(d, ss);
    const r = V().subVectors(p, c);
    const len = r.length();
    const thin = 1 - 0.13 * smooth(0.12, -0.02, ss);
    const need = Math.max(tableAt(LEG_BARE, ss, 1), tableAt(LEG_BARE, ss, 2)) * thin + 0.006 + margin;
    if (len < need && len > 1e-6) p = c.addScaledVector(r, need / len);
  }
  return p;
}
// 치마: 허리에서 무릎 위까지 퍼지는 천(골반·양 허벅지에 나눠 붙어 걸을 때 따라 흔들림)
function buildSkirt(B, F) {
  const N = F.R.torsoN;
  const hem = F.topKind !== 'none' && F.top.hem ? F.top.hem : 0;
  const NY = F.R.detail ? 14 : 5;
  const rows = [];
  for (let k = 0; k <= NY; k++) {
    const f = k / NY;
    const y = lerp(hem ? Math.min(1.0, hem + 0.004) : 1.0, 0.56, f);
    rows.push({ pts: Array.from({ length: N }, (_, j) => {
      const th = (j / N) * Math.PI * 2;
      let p;
      if (y > 0.84) {
        // 윗옷을 밖으로 내어 입으면 치마는 밑단 바로 위(윗옷 안쪽)에서 시작합니다(두 천이 같은 자리에서 겹쳐 톱니처럼 보이지 않게)
        let off = 0.006 + 0.03 * smooth(1.0, 0.86, y);
        if (hem) off = Math.min(off, 0.004 + Math.max(0, hem - y) * 1.2);
        p = torsoPt(y, th, off, F);
      }
      else {
        const top = torsoPt(0.84, th, 0.036, F);
        const c = V(0, 0.84, torsoAt(0.84)[4]);
        const r = V().subVectors(top, c);
        const flare = 1 + 0.38 * smooth(0.84, 0.56, y);
        const pleat = F.R.detail ? 0.006 * Math.sin(th * 14) * smooth(0.82, 0.6, y) : 0;
        p = V(c.x + r.x * flare, y, c.z + r.z * flare).addScaledVector(r.clone().normalize(), pleat);
      }
      return clearLegs(p, 0.014 + (F.R.detail ? 0 : 0.006));
    }), v: f, mat: 'skirt', y });
  }
  rows[rows.length - 1].split = true;
  const last = rows[rows.length - 1];
  rows.push({ pts: last.pts.map((p) => V(p.x * 0.97, p.y + 0.004, p.z * 0.97 + torsoAt(0.84)[4] * 0.03)), v: 1, mat: 'skirtIn' });
  // 위쪽은 바로 밑 몸통과 같은 가중치(골반이 앞으로 기울 때 몸통 앞 허벅지 자리가 치마를 뚫고 둥근 얼룩으로 보이지 않게),
  // 아래로 가며 허벅지를 따라 흔들리는 가중치로 넘어갑니다.
  const skirtW = (p) => {
    const ax = Math.abs(p.x);
    const sd = p.x >= 0 ? 'L' : 'R';
    const side = smooth(0.0, 0.1, ax);
    void side;
    const sx = clamp(p.x / 0.1, -1, 1);
    const hang = { hips: 0.2, thighL: 0.4 * (1 + 0.75 * sx), thighR: 0.4 * (1 - 0.75 * sx) };
    const u = smooth(0.86, 0.62, p.y);
    const tw = torsoW(V(p.x, Math.max(0.8, p.y), p.z));
    const w = {};
    for (const k in tw) w[k] = (w[k] || 0) + tw[k] * (1 - u);
    for (const k in hang) w[k] = (w[k] || 0) + hang[k] * u;
    return w;
  };
  loft(B, rows, { weight: (p) => skirtW(p), uLen: 1 });
}

// ---------- 신발 ----------
const SHOE_W = [[-0.083, 0.008], [-0.08, 0.02], [-0.074, 0.029], [-0.05, 0.036], [0, 0.041], [0.06, 0.047], [0.12, 0.0525], [0.16, 0.05], [0.19, 0.043], [0.21, 0.031], [0.219, 0.017], [0.222, 0.006]];
const SHOE_H = [[-0.083, 0.036], [-0.08, 0.046], [-0.074, 0.056], [-0.05, 0.076], [-0.02, 0.082], [0.02, 0.09], [0.06, 0.082], [0.1, 0.066], [0.14, 0.055], [0.18, 0.046], [0.21, 0.035], [0.219, 0.026], [0.222, 0.018]];
const DRESS_H = [[-0.083, 0.03], [-0.08, 0.04], [-0.074, 0.05], [-0.05, 0.07], [-0.02, 0.078], [0.02, 0.084], [0.06, 0.07], [0.1, 0.052], [0.14, 0.043], [0.18, 0.037], [0.21, 0.03], [0.222, 0.016], [0.228, 0.01]];
function buildShoe(B, sd, F) {
  const A = BIND0['foot' + sd];
  const s = sd === 'L' ? 1 : -1;
  const dress = F.outfit.shoes === 'dress';
  const boot = F.outfit.shoes === 'boots';
  const hero = F.R.detail;
  const zsAll = [-0.083, -0.081, -0.078, -0.074, -0.066, -0.055, -0.04, -0.02, 0, 0.02, 0.04, 0.06, 0.08, 0.1, 0.12, 0.14, 0.16, 0.175, 0.19, 0.2, 0.208, 0.214, 0.218, 0.221, 0.2225];
  const zs = F.R.shoeStep > 8 ? [0, 4, 13, 20, 24].map((i) => zsAll[i]) : F.R.shoeStep > 1 ? zsAll.filter((z, i) => i < 3 || i > zsAll.length - 5 || i % F.R.shoeStep === 0) : zsAll;
  const M = F.R.shoeM;
  const ground = -A.y;
  const HT = dress ? DRESS_H : SHOE_H;
  const rows = zs.map((zr) => {
    const w = pl(SHOE_W, zr) * (dress ? 0.93 : 1);
    const h = pl(HT, zr) + (boot ? 0.06 * smooth(0.06, -0.02, zr) : 0);
    const pts = [];
    for (let j = 0; j < M; j++) {
      const psi = (j / M) * Math.PI * 2;
      const sn = Math.sin(psi);
      const cs = Math.cos(psi);
      const lower = cs > 0;
      const x = w * sgnpow(sn, lower ? 0.3 : 0.75);
      const yy = h * 0.5 * (1 - sgnpow(cs, lower ? 0.25 : 0.9));
      const zz = zr + (zr > 0.15 ? -0.012 * smooth(0.15, 0.222, zr) * (1 + x * s * 18) : 0) + (dress ? 0.006 * smooth(0.15, 0.222, zr) : 0);
      pts.push(V(A.x + x + s * 0.004, A.y + ground + yy, A.z + zz));
    }
    return { pts, v: zr, mat: 'shoe', zr };
  });
  const matOf = (i, j) => {
    const p = rows[i].pts[j];
    const yy = p.y - (A.y + ground);
    if (yy < (dress ? 0.009 : 0.014)) return 'sole';
    if (!dress && yy < 0.02 && rows[i].zr > -0.07 && rows[i].zr < 0.2) return 'shoeTrim';
    return 'shoe';
  };
  const w = (zr) => {
    const t = smooth(0.09, 0.16, zr);
    return { ['foot' + sd]: 1 - t, ['toe' + sd]: t };
  };
  loft(B, rows, { weight: (p, i, j, r) => w(r ? r.zr ?? 0 : 0), matOf, capA: 'shoe', capB: 'shoe', uLen: 0.3 });
  if (hero && !dress) {
    for (let k = 0; k < 4; k++) {
      const zr = 0.012 + k * 0.022;
      const h = pl(SHOE_H, zr);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.32, 0, 0));
      box(B, 'lace', V(A.x + s * 0.004, A.y + ground + h + 0.0015, A.z + zr), [0.034, 0.003, 0.006], q, w(zr));
    }
  }
}

// ---------- 손 ----------
// 바인드는 편 손(손가락 곧게, 살짝 벌림). 손가락마다 마디 뼈 3개라 쥔 손·주먹·가리키기를 자세로 만듭니다.
function palmRing(y, N, s, cuff, mitten) {
  const wx = HAND_K * pl([[-0.03, 0.03], [-0.005, 0.0275], [0, 0.025], [0.02, 0.033], [0.045, 0.0375], [0.07, 0.0398], [0.09, 0.0405], [0.13, 0.037], [0.17, 0.02]], y) + (cuff ? 0.004 : 0);
  const tz = HAND_K * pl([[-0.03, 0.024], [-0.005, 0.0215], [0, 0.0195], [0.02, 0.0172], [0.045, 0.0148], [0.07, 0.0136], [0.09, 0.0128], [0.13, 0.011], [0.17, 0.007]], y) + (cuff ? 0.0035 : 0);
  const sq = smooth(0.0, 0.025, y);
  const pts = [];
  for (let j = 0; j < N; j++) {
    const a = (j / N) * Math.PI * 2;
    const e = lerp(1, 2 / 3, sq);
    let x = wx * sgnpow(Math.cos(a), e);
    let z = -tz * sgnpow(Math.sin(a), e);
    if (z < 0) z -= 0.0075 * gauss(y - 0.026, 0.02) * gauss(x - 0.02, 0.015); // 엄지 두덩
    if (z > 0) z += 0.002 * Math.cos(a * 0.5) ** 2 * sq; // 손등 볼록
    if (mitten) z *= 1.1;
    pts.push(V(s * x, y, z));
  }
  return pts;
}
function buildHand(B, sd, F) {
  const s = sd === 'L' ? 1 : -1;
  const gloved = F.outfit.gloves[sd];
  const R = F.R;
  const H = HANDQ[sd];
  const wrist = BIND0['hand' + sd];
  const toBind = (p) => p.clone().applyQuaternion(H.Qb).add(wrist);
  const mat = gloved ? 'glove' : 'skin';
  const handW = (yc) => {
    if (yc >= 0.02) return { ['hand' + sd]: 1 };
    const base = armW(L_UP0 + L_FORE0 + Math.min(0, yc), sd);
    const k = smooth(0, 0.02, yc);
    const out = {};
    for (const key in base) out[key] = base[key] * (1 - k);
    out['hand' + sd] = (out['hand' + sd] || 0) + k;
    return out;
  };
  const N = R.palmN;
  const mitten = !R.fingers;
  let ys = gloved ? [-0.034, -0.03, -0.012, -0.008, 0.0, 0.01, 0.02, 0.035, 0.05, 0.065, 0.078, 0.088, 0.094] : [0, 0.01, 0.02, 0.035, 0.05, 0.065, 0.078, 0.088, 0.094];
  if (mitten) ys = [0, 0.05, 0.11, 0.16];
  else if (R.palmStep > 1) ys = ys.filter((y, i) => i === 0 || i === ys.length - 1 || i % R.palmStep === 0 || (gloved && y <= -0.008));
  const rows = ys.map((y) => {
    const cuff = gloved && y <= -0.008;
    let pts = palmRing(y, N, s, cuff, mitten);
    if (F.portrait && !gloved) {
      // Shape the knuckles and the arc of the palm in the same continuous skin.
      const progress = smooth(.012,.094,y);
      for (const p of pts) {
        if (p.z > 0) {
          for (const finger of FINGER_DEF) {
            const x = finger.k[0] * HAND_K * s * lerp(.56,1,progress);
            p.z += gauss(p.x-x,.0048) * (.0016*progress+.0028*gauss(y-finger.k[1],.009));
          }
          p.z -= .0045*progress*(p.x/.042)**2;
        } else {
          p.z += .003*gauss(p.x,.016)*gauss(y-.052,.028);
        }
      }
    }
    if (!mitten && y > 0.088) pts = pts.map((p) => V(p.x * 0.92, p.y, p.z * 0.75));
    return { pts: pts.map(toBind), v: y, mat: gloved && y >= -0.012 && y < -0.008 ? 'glove' : mat, split: gloved && (y === -0.012 || y === -0.008), yc: y };
  });
  const mittenW = (yc) => (yc < 0.09 ? handW(yc) : { ['hand' + sd]: 0.4, ['middle1' + sd]: 0.6 });
  loft(B, rows, { weight: (p, i, j, r) => (mitten ? mittenW(r ? r.yc : 0.12) : handW(r ? r.yc : 0.09)), capB: mat, capA: gloved ? mat : undefined, uLen: 0.12 });
  if (mitten) {
    // 먼 단계: 엄지만 작은 혹으로
    return; // 먼 단계는 엄지 없이 벙어리장갑 모양
  }
  const local = DIGIT_LOCAL[sd];
  const toLocal = (p) => p.clone().sub(wrist).applyQuaternion(H.QbInv);
  for (const dg of DIGITS) {
    const D = local[dg];
    const thumb = dg === 'thumb';
    const segs = thumb ? THUMB_DEF.seg : FINGER_DEF.find((f) => f.n === dg).seg;
    const j1 = segs[0];
    const j2 = segs[0] + segs[1];
    const total = segs[0] + segs[1] + segs[2];
    const r0 = D.r * (gloved ? 1.06 : 1);
    const pts = [D[0].clone().addScaledVector(D.dir, thumb ? -0.006 : -0.012)];
    // 마디 사이 점(관절 자리에 점을 두어 굽힐 때 모양이 유지되게)
    const steps = R.fingerPts;
    for (let k = 0; k <= steps; k++) pts.push(D[0].clone().addScaledVector(D.dir, (total * k) / steps));
    const wf = (p) => {
      const q = toLocal(p);
      const sAlong = V().subVectors(q, D[0]).dot(D.dir);
      const r = r0;
      const a = smooth(j1 - r * 0.9, j1 + r * 0.5, sAlong);
      const b = smooth(j2 - r * 0.8, j2 + r * 0.4, sAlong);
      const base = thumb ? 1 - smooth(-0.004, 0.022, sAlong) : 1 - smooth(-0.014, 0.004, sAlong);
      const w = { ['hand' + sd]: base * (thumb ? 0.55 : 1) };
      w[dg + '1' + sd] = (1 - base * (thumb ? 0.55 : 1)) * (1 - a);
      w[dg + '2' + sd] = (1 - base) * a * (1 - b);
      w[dg + '3' + sd] = (1 - base) * a * b;
      return w;
    };
    const rad = thumb
      ? (t) => (gloved ? 1.06 : 1) * HAND_K * lerp(0.0142, 0.0088, t) * (1 + 0.05 * gauss(t - 0.55, 0.08))
      : (t) => r0 * lerp(1, 0.8, t) * (1 + 0.06 * gauss(t - j1 / total, 0.06) + 0.05 * gauss(t - j2 / total, 0.05));
    tube(B, mat, pts.map(toBind), rad, { N: R.fingerN, M: R.fingerM, weight: wf, roundStart: thumb, flat: thumb ? 0.9 : 0.92, up: (t) => Z.clone().applyQuaternion(H.Qb) });
    if (!gloved && (R.detail || F.portrait)) {
      const tip = D[3].clone().addScaledVector(D.dir, -0.009);
      const nrm = Z.clone();
      if (thumb) nrm.copy(V(s * -0.3, 0, 1).applyAxisAngle(D.dir, 0).normalize());
      const q = new THREE.Quaternion().setFromUnitVectors(Y, nrm.clone().applyQuaternion(H.Qb));
      disc(B, 'nail', toBind(tip.clone().addScaledVector(nrm, rad(0.92) * 0.9)), D.r * 0.55, 0.0008, q, { [dg + '3' + sd]: 1 }, 12);
    }
  }
  if (gloved && R.detail) {
    const q = new THREE.Quaternion().setFromUnitVectors(Y, Z.clone().applyQuaternion(H.Qb));
    disc(B, 'glove', toBind(V(s * -0.004, 0.012, 0.0215)), 0.016, 0.0022, q, { ['hand' + sd]: 1 });
    disc(B, 'accent', toBind(V(s * -0.004, 0.012, 0.0238)), 0.006, 0.0008, q, { ['hand' + sd]: 1 });
  }
}

// ---------- 머리 ----------
// ex: 표정 { smile 0..1, open 0..1 }
function headLocal(th, ph, ex) {
  const st = Math.sin(th);
  const dy = Math.cos(th);
  const dz = st * Math.cos(ph);
  const full = smooth(0.0, 0.55, dy);
  const stF = st + 0.32 * full * st * (1 - st);
  let x = stF * Math.sin(ph) * 0.0745;
  let y = dy * (dy > 0 ? 0.116 : 0.106);
  let z = stF * Math.cos(ph) * (dz > 0 ? 0.094 : 0.104);
  if (z < 0) z -= 0.006 * gauss(y - 0.02, 0.045) * -dz;
  const low = smooth(0.0, -0.1, y);
  x *= 1 - 0.18 * low * smooth(-0.02, 0.07, z) - 0.1 * low * smooth(0.0, -0.06, z);
  const open = ex ? ex.open || 0 : 0;
  const smile = ex ? ex.smile || 0 : 0;
  if (y < -0.045) {
    const jaw = lerp(-0.108, -0.075, smooth(0.07, 0.0, z)) + 0.022 * smooth(0.0, -0.03, z) + 0.008 * smooth(0.03, 0.065, Math.abs(x)) * smooth(0.06, 0.0, z) - 0.008 * open * smooth(0.0, 0.07, z);
    const k = 0.012;
    y = 0.5 * (y + jaw + Math.sqrt((y - jaw) * (y - jaw) + k * k));
  }
  if (z > 0) {
    const zf = pl([[-0.112, 0.058], [-0.102, 0.08], [-0.089, 0.089], [-0.07, 0.091], [-0.051, 0.094], [-0.03, 0.092], [0.0, 0.088], [0.012, 0.086], [0.03, 0.092], [0.05, 0.09], [0.075, 0.078], [0.1, 0.05]], y) - x * x * 6.2;
    const k = 0.007;
    z = 0.5 * (z + zf - Math.sqrt((z - zf) * (z - zf) + k * k));
    const f = smooth(0.02, 0.07, z);
    const ax = Math.abs(x);
    let dzf = 0;
    dzf += 0.0055 * gauss(y - 0.028, 0.011) * gauss(x, 0.055);
    dzf -= 0.0105 * gauss(y - 0.013, 0.0125) * gauss(ax - 0.031, 0.0165);
    const nb = smooth(0.022, -0.03, y);
    const young = ex ? ex.young || 0 : 0;
    let np = lerp(0.002, 0.0175, nb) * (1 - 0.42 * young);
    np *= 1 - 0.86 * smooth(-0.029, -0.043, y);
    const nw = lerp(0.008, 0.0135, nb) * (1 - 0.15 * young);
    dzf += 0.004 * young * gauss(y + 0.025, 0.025) * gauss(ax - 0.045, 0.022); // 통통한 볼
    dzf += np * gauss(x, nw) * (y < 0.03 ? 1 : 0) * smooth(-0.05, -0.04, y);
    dzf += 0.0065 * gauss(y + 0.034, 0.0075) * gauss(ax - 0.0135, 0.0068);
    const my = -0.0537 + 0.0055 * smile * smooth(0.006, 0.021, ax) ** 1.5; // 입꼬리 올림
    dzf += 0.0042 * gauss(y + 0.0465, 0.006) * gauss(x, 0.02);
    dzf += 0.0048 * gauss(y + 0.0605 + 0.008 * open, 0.0056) * gauss(x, 0.019);
    dzf -= (0.0032 + 0.004 * open) * gauss(y - my + 0.004 * open, 0.0022 + 0.004 * open) * gauss(x, 0.024);
    dzf -= 0.0022 * gauss(y + 0.054 - 0.003 * smile, 0.006) * gauss(ax - 0.026, 0.005);
    dzf -= 0.0022 * gauss(y + 0.072, 0.006) * gauss(x, 0.025);
    dzf += 0.0085 * gauss(y + 0.089 + 0.006 * open, 0.012) * gauss(x, 0.026);
    dzf += (0.0055 + 0.003 * smile) * gauss(y + 0.002 - 0.004 * smile, 0.018) * gauss(ax - 0.052, 0.018);
    z += dzf * f;
    x += Math.sign(x) * 0.004 * gauss(y + 0.002, 0.02) * gauss(z - 0.055, 0.03);
  }
  return V(x, y, z);
}
function headPoint(th, ph, off = 0, ex = null) {
  const p = headLocal(th, ph, ex);
  if (off) {
    const e = 0.003;
    const a = headLocal(th + e, ph, ex);
    const b = headLocal(th, ph + e, ex);
    const n = V().subVectors(a, p).cross(V().subVectors(b, p)).normalize();
    if (n.dot(p) < 0) n.negate();
    p.addScaledVector(n, off);
  }
  return p.add(HC0);
}
const headW = (p) => {
  const ly = p.y - HC0.y;
  const lz = p.z - HC0.z;
  const nape = smooth(-0.05, -0.085, ly) * smooth(-0.02, -0.06, lz);
  return { head: 1 - 0.45 * nape, neck: 0.45 * nape };
};
const capBand = (ph) => (0.305 + 0.15 * (1 - Math.cos(azim(ph))) * 0.5) * Math.PI;
const hairLineCap = (ph) => pl([[0.8, 0.4], [1.0, 0.545], [1.14, 0.55], [1.3, 0.44], [1.72, 0.455], [2.1, 0.57], [Math.PI, 0.635]], azim(ph)) * Math.PI;
// 모자 없는 머리선(이마·관자놀이·귀 위·목덜미)
const hairLineFull = (ph, style) => {
  const a = azim(ph);
  const t = pl([[0, 0.262], [0.35, 0.272], [0.62, 0.33], [0.9, 0.4], [1.12, 0.45], [1.35, 0.42], [1.65, 0.44], [2.05, 0.56], [2.6, 0.625], [Math.PI, 0.64]], a);
  return (style === 'long' || style === 'curly' ? t + 0.03 * smooth(0.6, 1.4, a) : t) * Math.PI;
};
function buildHead(B, F) {
  const R = F.R;
  const ex = F.ex;
  const hero = R.detail;
  grid(B, R.headU, R.headV, (u, v) => headPoint(v * Math.PI, u * Math.PI * 2, 0, ex), { closed: true, mat: 'face', weight: headW, center: HC0, uv: (u, v) => [u, 1 - v] });
  if (R.earU) {
    for (const s of [1, -1]) {
      const c = HC0.clone().add(V(s * 0.071, -0.001, -0.008));
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.2, s * 0.32, s * 0.06, 'YXZ'));
      grid(B, R.earU, R.earV, (u, v) => {
        const th = v * Math.PI;
        const ph = u * Math.PI * 2;
        const dy = Math.cos(th);
        const dz = Math.sin(th) * Math.cos(ph);
        const dx = Math.sin(th) * Math.sin(ph);
        const y = dy * 0.027;
        const zz = dz * 0.0165 * (1 - 0.35 * smooth(0, -1, dy)) * (1 + 0.1 * smooth(0, 1, dy));
        let x = dx * 0.0085;
        const r2 = (y / 0.025) ** 2 + (zz / 0.0145) ** 2;
        if (dx > 0 && hero) x -= 0.0092 * Math.max(0, 1 - r2);
        return V(s * x, y, zz).applyQuaternion(q).add(c);
      }, { closed: true, mat: 'skin', weight: () => ({ head: 1 }), outward: (p) => V().subVectors(p, c) });
    }
  }
  if (hero) {
    for (const s of [1, -1]) {
      const c = HC0.clone().add(V(s * 0.031, 0.0135, 0.0695));
      const eyeShape = V(0.011, 0.0083, 0.007).multiplyScalar(1 + 0.1 * (ex.young || 0));
      grid(B, 24, 16, (u, v) => {
        const th = v * Math.PI;
        const ph = u * Math.PI * 2;
        return c.clone().add(V(Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph), Math.cos(th)).multiply(eyeShape));
      }, { closed: true, mat: 'eye', weight: () => ({ head: 1 }), center: c, uv: (u, v) => [u, 1 - v] });
      const lidShape = V(0.012, 0.0093, 0.0079);
      const lid = (upper) => {
        const pts = grid(B, 18, 7, (u, v) => {
          const b = (u - 0.5) * 2 * 1.92;
          const smileLift = upper ? 0 : 6 * (ex.smile || 0);
          const edge = (upper ? 60 - 8 * (ex.wide || 0) : 70 + smileLift) + (upper ? 16 : 10) * (b / 1.92) ** 2;
          const a = v * edge * RD;
          const r = v > 0.99 ? 0.94 : 1;
          const yy = Math.cos(a) * (upper ? 1 : -1);
          return c.clone().add(V(Math.sin(a) * Math.sin(b), yy, Math.sin(a) * Math.cos(b)).multiply(lidShape).multiplyScalar(r));
        }, { mat: 'skin', weight: () => ({ head: 1 }), center: c });
        return pts[pts.length - 1];
      };
      const edgeU = lid(true);
      lid(false);
      tube(B, 'lash', edgeU.filter((_, i) => i % 2 === 0).map((p) => p.clone().addScaledVector(V().subVectors(p, c).normalize(), 0.0003)), () => 0.00035, { N: 5, weight: () => ({ head: 1 }), roundEnd: false });
      const brow = [];
      const browUp = ex.brow || 0;
      for (let k = 0; k <= 6; k++) {
        const t = k / 6;
        const xx = s * lerp(0.013, 0.054, t);
        const yy = 0.031 + 0.007 * Math.sin(t * Math.PI * 0.9) - 0.004 * t + browUp * 0.004 * (1 - t);
        const th = Math.acos(clamp(yy / 0.116, -1, 1));
        const ph = Math.asin(clamp(xx / (0.0745 * Math.sin(th)), -1, 1));
        brow.push(headPoint(th, ph, 0.0015, ex));
      }
      tube(B, 'brow', brow, (t) => lerp(0.0019, 0.0008, t), { N: 6, flat: 0.42, up: V(0, 0, 1), weight: () => ({ head: 1 }), roundStart: true });
    }
  }
  buildHair(B, F);
  buildHeadwear(B, F);
}
// 머리카락: 두피를 덮는 껍질(앞머리선·옆·목덜미) + 모양별 덧붙임
function buildHair(B, F) {
  const R = F.R;
  const style = F.hairStyle;
  const hw = F.outfit.headwear;
  if (style === 'bald' || hw === 'helmet') return;
  const capped = hw === 'cap';
  const ex = F.ex;
  const thick = style === 'curly' ? 0.017 : style === 'short' ? 0.0085 : 0.0105;
  const curly = style === 'curly';
  const shell = (u, v) => {
    const ph = u * Math.PI * 2;
    const tb = capped ? hairLineCap(ph) : hairLineFull(ph, style);
    const th0 = capped ? 0.1 * Math.PI : 0;
    const th = lerp(th0, tb, v);
    const a = azim(ph);
    let off = thick * (1 - smooth(0.72, 1.0, v)) * (1 + 0.35 * smooth(1.2, 2.6, a) * smooth(0.2, 0.7, v)) + 0.0008;
    if (!capped) off += 0.004 * (1 - v) * (style === 'short' ? 1 : 0.6); // 정수리 볼륨
    if (curly) {
      const p0 = headLocal(th, ph);
      off += 0.007 * (vnoise(p0.x * 90, p0.y * 90, p0.z * 90) - 0.35) * (1 - smooth(0.85, 1, v));
    }
    if (!capped && style !== 'curly') {
      // 앞머리: 이마 쪽 가장자리에 결(살짝 내려온 끝)
      const fr = smooth(0.9, 0.3, a) * smooth(0.75, 1.0, v);
      off += 0.003 * fr;
    }
    return headPoint(th, ph, off, ex);
  };
  const NU = capped ? R.hairU : R.hairU;
  if (capped) {
    const a0 = 0.8;
    grid(B, NU, R.hairV, (u, v) => {
      const ph = a0 + u * (Math.PI * 2 - a0 * 2);
      const tb = hairLineCap(ph);
      const th = lerp(0.1 * Math.PI, tb, v);
      const off = (style === 'curly' ? 0.008 : 0.0048) * (1 - smooth(0.7, 1.0, v)) + 0.0008;
      return headPoint(th, ph, off, ex);
    }, { mat: 'hair', weight: headW, outward: (p) => V().subVectors(p, HC0), uv: (u, v) => [u * 6, v] });
  } else {
    grid(B, NU, R.hairV, shell, { closed: true, mat: 'hair', weight: headW, center: HC0, uv: (u, v) => [u * 8, v * 1.5] });
  }
  if (style === 'long') {
    const hooded = F.topKind !== 'none' && F.top.neck === 'hood';
    // 어깨까지 내려오는 머리(옆·뒤): 머리선에서 아래로 늘어뜨린 두 겹 판
    const NU2 = R.bits ? Math.max(6, Math.round(R.hairU * 0.7)) : 5;
    const NV2 = R.bits ? Math.max(4, Math.round(R.hairV * 1.1)) : 3;
    const a0 = 0.95;
    const rows = [];
    for (let k = 0; k <= NV2; k++) {
      const f = k / NV2;
      const row = [];
      for (let m = 0; m <= NU2; m++) {
        const ph = a0 + (m / NU2) * (Math.PI * 2 - a0 * 2);
        const tb = capped ? hairLineCap(ph) : hairLineFull(ph, style);
        const SPLIT = 0.3; // 이 앞까지는 머리통을 덮고, 뒤로는 아래로 늘어뜨림
        if (f <= SPLIT && !capped) {
          const th = lerp(0.16 * Math.PI, tb, f / SPLIT);
          row.push(headPoint(th, ph, thick + 0.0035, ex));
          continue;
        }
        const g = capped ? f : (f - SPLIT) / (1 - SPLIT);
        const top = headPoint(tb, ph, thick + 0.0035, ex);
        const rad = V(top.x - HC0.x, 0, top.z - HC0.z);
        const r0 = rad.length();
        rad.normalize();
        // 끝선은 뒤 가운데가 내려간 U 자(옆·앞은 짧게): 어깨에서 수평으로 잘린 판처럼 보이지 않게
        const aa = azim(ph);
        const endY = HC0.y - 0.235 + 0.035 * Math.pow(smooth(2.9, 1.1, aa), 1.4) + (hooded ? 0.07 * smooth(0.9, 1.9, aa) : 0); // 후드가 있으면 뒤 머리끝은 후드 위에 얹힘
        const y = lerp(top.y, endY, Math.pow(g, 0.9));
        // 아래로 갈수록 바깥·뒤로(목과 어깨를 비켜), 끝 몇 cm 는 바깥으로 살짝 뻗침
        const out = r0 + 0.006 * smooth(0, 0.3, g) + 0.03 * smooth(0.25, 1.0, g) + 0.012 * smooth(0.8, 1.0, g) + 0.022 * smooth(0.45, 0.9, g) * smooth(1.2, 2.2, aa) + 0.004 * Math.sin(m * 2.3 + g * 4) * (R.detail ? 1 : 0) * smooth(0, 0.3, g);
        const p = V(HC0.x + rad.x * out, y, HC0.z + rad.z * out - (0.035 + 0.03 * smooth(0.55, 1, g) * Math.max(0, -rad.z)) * smooth(0.3, 1, g) * Math.max(0.3, Math.abs(rad.x), -rad.z));
        row.push(p);
      }
      rows.push(row);
    }
    const lw = (p) => {
      const t = smooth(HC0.y - 0.06, HC0.y - 0.2, p.y);
      return { head: 1 - t * 0.7, neck: t * 0.4, chest: t * 0.3 };
    };
    const inner = rows.map((r, k) => r.map((p) => { const d = V(p.x - HC0.x, 0, p.z - HC0.z).normalize(); return p.clone().addScaledVector(d, -0.009 + 0.0065 * smooth(0.6, 1, k / NV2)); })); // 끝으로 갈수록 얇게
    openStrip(B, rows, 'hair', lw, (p) => V(p.x - HC0.x, 0, p.z - HC0.z), (u, v) => [u * 8, v * 2]);
    openStrip(B, inner, 'hair', lw, (p) => V(HC0.x - p.x, 0, HC0.z - p.z), (u, v) => [u * 8, v * 2]);
    // 끝선(아래)과 양옆 가장자리를 이어 두께가 보이게
    const last = rows.length - 1;
    openStrip(B, [rows[last], inner[last]], 'hair', lw, () => V(0, -1, 0), (u, v) => [u * 8, v]);
    for (const m of [0, NU2]) {
      const edge = [rows.map((r) => r[m]), inner.map((r) => r[m])];
      openStrip(B, edge, 'hair', lw, () => V(0, 0, 1), (u, v) => [u, v]); // 머리 재질은 양면
    }
  }
  if (style === 'ponytail') {
    const P0 = headPoint(0.5 * Math.PI, Math.PI, thick, ex);
    const pts = [P0.clone().add(V(0, 0.01, 0.02)), P0.clone().add(V(0, 0.0, -0.03)), P0.clone().add(V(0, -0.045, -0.06)), P0.clone().add(V(0, -0.1, -0.066)), P0.clone().add(V(0, -0.16, -0.055))];
    const pw = (p) => {
      const t = smooth(P0.y - 0.02, P0.y - 0.18, p.y);
      return { head: 1 - t * 0.6, neck: t * 0.35, chest: t * 0.25 };
    };
    tube(B, 'hair', pts, (t) => 0.03 * (1 - 0.55 * t) * (1 + 0.3 * gauss(t - 0.32, 0.16)), { N: R.detail ? 14 : 5, M: R.detail ? 26 : 6, weight: pw, endK: 0.6 });
    tube(B, 'accent', [P0.clone().add(V(0, 0.0, -0.022)), P0.clone().add(V(0, -0.002, -0.034))], () => 0.0175, { N: R.detail ? 14 : 5, M: 2, weight: () => ({ head: 1 }), roundStart: true });
  }
  if (style === 'bun') {
    const c = headPoint(0.33 * Math.PI, Math.PI, 0.03, ex);
    const NU3 = R.detail ? 28 : 8;
    grid(B, NU3, Math.round(NU3 * 0.6), (u, v) => {
      const th = v * Math.PI;
      const ph = u * Math.PI * 2;
      const r = 0.038 * (1 + 0.06 * Math.sin(ph * 3 + th * 4));
      return c.clone().add(V(Math.sin(th) * Math.sin(ph) * r * 1.05, Math.cos(th) * r * 0.85, Math.sin(th) * Math.cos(ph) * r * 0.9));
    }, { closed: true, mat: 'hair', weight: () => ({ head: 1 }), center: c, uv: (u, v) => [u * 4 + v * 2, v] });
  }
}
function buildHeadwear(B, F) {
  const R = F.R;
  const hw = F.outfit.headwear;
  const ex = F.ex;
  if (hw === 'cap') {
    const CU = R.capU;
    const CV = R.capV;
    const crown = (u, v) => {
      const ph = u * Math.PI * 2;
      const tc = capBand(ph);
      const th = v * tc;
      const a = azim(ph);
      const off = 0.0085 + 0.0085 * (1 - v * v) * (1 + 0.35 * ((1 + Math.cos(a)) / 2) ** 2 * Math.sin((v * Math.PI) / 2)) + (F.hairStyle === 'curly' ? 0.006 : 0);
      return headPoint(th, ph, off, ex);
    };
    grid(B, CU, CV, crown, { closed: true, mat: 'cap', weight: () => ({ head: 1 }), center: HC0, uv: (u, v) => [u, 1 - v] });
    const rows = [];
    for (const [off, inward] of [[0.009, 0], [0.0045, 0.001], [0.0005, 0.002]]) {
      rows.push({ pts: Array.from({ length: CU }, (_, i) => { const ph = (i / CU) * Math.PI * 2; return headPoint(capBand(ph) + inward, ph, off, ex); }), v: 0, mat: 'capUnder' });
    }
    loft(B, rows, { weight: () => ({ head: 1 }), inside: false });
    if (R.detail) disc(B, 'cap', headPoint(0, 0, 0.0185, ex).add(V(0, -0.002, 0)), 0.0085, 0.004, new THREE.Quaternion(), { head: 1 });
    const NB = R.detail ? 26 : R.bits ? 8 : 5;
    const NK = R.detail ? 4 : R.bits ? 2 : 1;
    const inner = [];
    const outer = [];
    for (let i = 0; i <= NB; i++) {
      const ph = (-1 + (2 * i) / NB) * 0.98;
      const I = headPoint(capBand(ph) + 0.01, ph, 0.006, ex);
      const rad = V(I.x - HC0.x, 0, I.z - HC0.z).normalize();
      const len = 0.06 * Math.pow(Math.cos(ph * 0.98), 0.7) + 0.004;
      const droop = -0.004 + 0.02 * Math.sin(ph) ** 2;
      inner.push(I);
      outer.push(I.clone().addScaledVector(rad, len).add(V(0, -droop, 0)));
    }
    const brimRows = (dy) => {
      const out = [];
      for (let k = 0; k <= NK; k++) {
        const f = k / NK;
        out.push(inner.map((p, i) => p.clone().lerp(outer[i], f).add(V(0, dy - 0.006 * Math.sin(f * Math.PI) * 0.6, 0))));
      }
      return out;
    };
    const topR = brimRows(0.0025);
    const botR = brimRows(-0.0025);
    openStrip(B, topR, 'cap', () => ({ head: 1 }), () => V(0, 1, 0));
    openStrip(B, botR, 'capUnder', () => ({ head: 1 }), () => V(0, -1, 0));
    openStrip(B, [topR[NK], botR[NK]], 'cap', () => ({ head: 1 }), (p) => V().subVectors(p, HC0).setY(0));
  } else if (hw === 'headband') {
    const N = R.capU;
    const rows = [];
    const band = (ph) => lerp(0.24, 0.36, (1 - Math.cos(azim(ph))) / 2) * Math.PI;
    for (const [dt, off] of [[-0.035, 0.002], [-0.03, 0.006], [0.03, 0.006], [0.035, 0.002]]) {
      rows.push({ pts: Array.from({ length: N }, (_, i) => { const ph = (i / N) * Math.PI * 2; return headPoint(band(ph) + dt, ph, off + (F.hairStyle === 'bald' ? 0 : 0.008) + (F.hairStyle === 'curly' ? 0.008 : 0), ex); }), v: dt, mat: 'accent' });
    }
    loft(B, rows, { weight: () => ({ head: 1 }) });
  } else if (hw === 'helmet') {
    // 레이싱 헬멧: 머리보다 3cm 큰 껍질, 얼굴 창(바이저)과 턱막이
    const HU = R.capU;
    const HV = Math.round(R.capV * 1.4);
    const helm = (th, ph, extra = 0) => {
      const p = headLocal(Math.min(th, Math.PI * 0.8), ph);
      const d = V(p.x, p.y, p.z);
      const l = d.length() || 1;
      const r = l + 0.032 + extra + 0.01 * smooth(0.5, 0.8, th / Math.PI);
      const q = d.multiplyScalar(r / l);
      q.z += 0.008;
      return q.add(HC0);
    };
    const winA = 0.95;
    const inWin = (u, v) => {
      const ph = u * Math.PI * 2;
      const a = azim(ph);
      const th = v * Math.PI * 0.8;
      return a < winA && th > 0.36 * Math.PI && th < 0.56 * Math.PI;
    };
    grid(B, HU, HV, (u, v) => helm(v * Math.PI * 0.8, u * Math.PI * 2), { closed: true, matOf: (u, v) => (inWin(u, v) ? null : v > 0.95 ? 'helmetIn' : 'helmet'), weight: () => ({ head: 1 }), center: HC0, uv: (u, v) => [u, v] });
    // 아래 테두리 안쪽
    const rows = [];
    for (const [extra, dth] of [[0, 0], [-0.014, 0.01], [-0.026, 0.0]]) rows.push({ pts: Array.from({ length: HU }, (_, i) => helm(Math.PI * 0.8 - dth, (i / HU) * Math.PI * 2, extra)), v: 0, mat: 'helmetIn' });
    loft(B, rows, { weight: () => ({ head: 1 }) });
    // 바이저(살짝 튀어나온 검은 유리)
    const VU = R.detail ? 30 : 8;
    const VV = R.detail ? 8 : 2;
    grid(B, VU, VV, (u, v) => {
      const ph = (u - 0.5) * 2 * (winA + 0.06);
      const th = lerp(0.34, 0.58, v) * Math.PI;
      return helm(th, ph, 0.004);
    }, { mat: 'visor', weight: () => ({ head: 1 }), outward: (p) => V().subVectors(p, HC0), uv: (u, v) => [u, v] });
    // 가운데 줄무늬(포인트 색)
    const SU = R.detail ? 24 : 6;
    const sr = [];
    for (let k = 0; k <= SU; k++) {
      const th = lerp(0.0, 0.34, k / SU) * Math.PI;
      sr.push([-0.016, 0.016].map((x) => helm(th, x / Math.max(0.2, Math.sin(th + 0.2)), 0.0008)));
    }
    openStrip(B, sr, 'accent', () => ({ head: 1 }), (p) => V().subVectors(p, HC0));
  }
}

// ---------- 텍스처(공유, 캔버스 없이 DataTexture 로 만들어 노드에서도 돕니다) ----------
const TEX = {};
// flip: 채운 줄 순서를 뒤집어 '0번 줄 = 텍스처 위(v=1)'로 맞춥니다(캔버스 텍스처와 같은 방향).
function dataTex(w, h, fill, srgb, repeat, flip) {
  let data = new Uint8Array(w * h * 4);
  fill(data, w, h);
  if (flip) {
    const out = new Uint8Array(data.length);
    for (let j = 0; j < h; j++) out.set(data.subarray(j * w * 4, (j + 1) * w * 4), (h - 1 - j) * w * 4);
    data = out;
  }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.flipY = false;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}
function normalTex(size, hfn, strength) {
  const H = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) H[y * size + x] = hfn(x / size, y / size, x, y);
  return dataTex(size, size, (d) => {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = H[y * size + ((x + 1) % size)] - H[y * size + ((x - 1 + size) % size)];
        const dy = H[((y + 1) % size) * size + x] - H[((y - 1 + size) % size) * size + x];
        const nx = -dx * strength;
        const ny = dy * strength;
        const l = Math.hypot(nx, ny, 1);
        const k = (y * size + x) * 4;
        d[k] = ((nx / l) * 0.5 + 0.5) * 255;
        d[k + 1] = ((ny / l) * 0.5 + 0.5) * 255;
        d[k + 2] = ((1 / l) * 0.5 + 0.5) * 255;
        d[k + 3] = 255;
      }
    }
  }, false, true);
}
function sharedTex(name) {
  if (TEX[name]) return TEX[name];
  let t;
  if (name === 'knit') {
    t = normalTex(128, (u, v) => {
      const a = Math.cos(u * Math.PI * 2 * 16) * Math.cos(v * Math.PI * 2 * 16);
      const b = Math.cos((u + 1 / 32) * Math.PI * 2 * 16) * Math.cos((v + 1 / 32) * Math.PI * 2 * 16);
      return Math.max(a, b * 0.8);
    }, 1.6);
    t.repeat.set(30, 30);
  } else if (name === 'twill') {
    t = normalTex(128, (u, v, x, y) => Math.sin((u + v) * Math.PI * 2 * 24) * 0.6 + (hash(x, y) - 0.5) * 0.25, 1.2);
    t.repeat.set(18, 18);
  } else if (name === 'leather') {
    t = normalTex(128, (u, v, x, y) => {
      let s = 0;
      for (const k of [1, 2, 4]) s += (hash(Math.floor(x / k), Math.floor(y / k)) - 0.5) / k;
      return s;
    }, 0.9);
    t.repeat.set(30, 30);
  } else if (name === 'hairN') {
    t = normalTex(128, (u, v, x, y) => Math.sin(u * Math.PI * 2 * 40 + Math.sin(v * 9) * 2) * 0.5 + (hash(x, 0) - 0.5) * 0.8, 1.4);
  } else if (name === 'eye') {
    t = dataTex(256, 128, (d, w, h) => {
      for (let j = 0; j < h; j++) {
        const v = (j + 0.5) / h; // 0 = 앞(눈동자)
        for (let i = 0; i < w; i++) {
          const u = (i + 0.5) / w;
          let c;
          if (v < 0.062) c = [12, 10, 9];
          else if (v < 0.175) {
            const tt = (v - 0.062) / 0.113;
            const streak = 0.85 + 0.3 * hash(Math.floor(u * 90), 3);
            c = [lerp(58, 96, tt) * streak, lerp(38, 62, tt) * streak, lerp(22, 34, tt) * streak];
          } else if (v < 0.19) c = [40, 30, 24];
          else {
            const tt = smooth(0.19, 0.5, v);
            c = [lerp(236, 214, tt), lerp(230, 196, tt), lerp(222, 190, tt)];
          }
          const k = (j * w + i) * 4;
          d[k] = c[0];
          d[k + 1] = c[1];
          d[k + 2] = c[2];
          d[k + 3] = 255;
        }
      }
    }, true, false, true);
    t.wrapS = THREE.RepeatWrapping;
  } else if (name === 'digits') {
    t = digitAtlas();
  } else if (name === 'blob') {
    t = dataTex(64, 64, (d, w, h) => {
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const r = Math.hypot((i + 0.5) / w - 0.5, (j + 0.5) / h - 0.5) * 2;
        const k = (j * w + i) * 4;
        d[k] = d[k + 1] = d[k + 2] = 0;
        d[k + 3] = 255 * 0.32 * (1 - smooth(0, 1, r));
      }
    }, false, false);
  }
  TEX[name] = t;
  return t;
}
// 등번호 지도: 0~9 를 가로로 10칸. 캔버스가 있으면 굵은 글꼴로, 없으면(노드) 막대 숫자로.
function digitAtlas() {
  const W = 640;
  const H = 128;
  if (typeof document !== 'undefined' && document.createElement) {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext && c.getContext('2d');
    if (g && g.fillText) {
      g.clearRect(0, 0, W, H);
      g.fillStyle = '#ffffff';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = '900 112px "Arial Black", Impact, Anton, sans-serif';
      for (let i = 0; i < 10; i++) {
        g.save();
        g.translate(i * 64 + 32, H / 2 + 4);
        g.scale(0.86, 1);
        g.fillText(String(i), 0, 0);
        g.restore();
      }
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      return t;
    }
  }
  const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };
  return dataTex(W, H, (d, w, h) => {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const dg = Math.floor(i / 64);
      const x = ((i % 64) + 0.5) / 64;
      const y = (j + 0.5) / h;
      const on = (s) => {
        const t = 0.14;
        if (s === 'a') return y < 0.1 + t && x > 0.2 && x < 0.8 && y > 0.1;
        if (s === 'g') return Math.abs(y - 0.5) < t / 2 && x > 0.2 && x < 0.8;
        if (s === 'd') return y > 0.9 - t && y < 0.9 && x > 0.2 && x < 0.8;
        if (s === 'f') return x > 0.2 && x < 0.2 + t * 1.3 && y > 0.1 && y < 0.5;
        if (s === 'b') return x < 0.8 && x > 0.8 - t * 1.3 && y > 0.1 && y < 0.5;
        if (s === 'e') return x > 0.2 && x < 0.2 + t * 1.3 && y > 0.5 && y < 0.9;
        if (s === 'c') return x < 0.8 && x > 0.8 - t * 1.3 && y > 0.5 && y < 0.9;
        return false;
      };
      const lit = [...SEG[dg]].some(on);
      const k = (j * w + i) * 4;
      d[k] = d[k + 1] = d[k + 2] = 255;
      d[k + 3] = lit ? 255 : 0;
    }
  }, true, false, true);
}
// 얼굴 텍스처: RGB 는 피부색에 곱하는 색조(알파 1), 그린 부분(눈·눈썹·입속)은 알파 0 에 그 색 그대로.
// paint: 'none'(가까운 단계: 눈은 모형) | 'eyes'(중간 단계: 눈·눈썹·입술을 그림)
function faceTex(paint, exKey, ex) {
  const key = 'face:' + paint + ':' + exKey;
  if (TEX[key]) return TEX[key];
  const w = paint === 'eyes' ? 512 : 1024;
  const h = paint === 'eyes' ? 320 : 640;
  const zombie = !!ex.zombie;
  const t = dataTex(w, h, (d) => {
    for (let j = 0; j < h; j++) {
      const th = ((j + 0.5) / h) * Math.PI;
      for (let i = 0; i < w; i++) {
        const u = (i + 0.5) / w;
        const p = headLocal(th, u * Math.PI * 2, ex);
        const ax = Math.abs(p.x);
        let r = 1;
        let gg = 1;
        let b = 1;
        let abs = null;
        if (p.z > 0.04) {
          const yy = p.y + 0.0537 - 0.0055 * (ex.smile || 0) * smooth(0.006, 0.021, ax) ** 1.5;
          const open = ex.open || 0;
          const bow = 0.0016 * gauss(ax - 0.006, 0.004) - 0.0012 * gauss(ax, 0.0025);
          const halfW = 0.0205 + 0.002 * (ex.smile || 0);
          const sideU = smooth(halfW, halfW - 0.006, ax);
          const upTop = 0.0037 * sideU + bow * 0.35;
          const lowBot = 0.0045 * smooth(halfW - 0.002, halfW - 0.01, ax) + 0.006 * open;
          const upper = smooth(upTop + 0.0007, upTop - 0.0007, yy) * smooth(-0.0004, 0.0006, yy) * smooth(halfW + 0.0005, halfW - 0.001, ax);
          const lower = smooth(-lowBot - 0.0008, -lowBot + 0.0008, yy) * smooth(0.0004, -0.0006, yy) * smooth(halfW + 0.0005, halfW - 0.001, ax);
          const lip = Math.min(1, upper * 0.9 + lower) * (paint === 'eyes' ? 1.6 : 1.35);
          r -= (zombie ? 0.08 : 0.018) * lip;
          gg -= (zombie ? 0.05 : 0.065) * lip;
          b -= (zombie ? 0.0 : 0.05) * lip;
          // 입선: hero 도 골퍼처럼 또렷한 선 하나(너무 가늘면 1024 텍스처에서 흐린 얼룩으로 보입니다)
          const line = gauss(yy, paint === 'eyes' ? 0.0012 : 0.0008) * smooth(halfW + 0.002, halfW - 0.005, ax);
          r -= 0.11 * line * (paint === 'eyes' ? 2 : 1.9);
          gg -= 0.12 * line * (paint === 'eyes' ? 2 : 1.9);
          b -= 0.105 * line * (paint === 'eyes' ? 2 : 1.9);
          let cov = 0;
          let col = null;
          const put = (c, k) => {
            if (k <= 0.001) return;
            col = col ? col.map((x, q) => lerp(x, c[q], k)) : c;
            cov = Math.max(cov, k);
          };
          if (open > 0) {
            // 벌린 입 속(어두운 입안 + 윗니)
            const mh = 0.0075 * open;
            const m2 = ((yy + 0.0005) / mh) ** 2 + (ax / (halfW * 0.8)) ** 2;
            const k = smooth(1.15, 0.85, m2) * smooth(0.0016, 0.0004, yy);
            put(yy > -0.0022 ? [0.86, 0.84, 0.8] : [0.18, 0.06, 0.06], k);
          }
          const blush = gauss(p.y + 0.012, 0.022) * gauss(ax - 0.047, 0.022) + (paint === 'eyes' ? 0.6 : 0.2) * gauss(p.y + 0.028, 0.01) * gauss(p.x, 0.012);
          gg -= (zombie ? -0.02 : 0.06) * blush;
          b -= (zombie ? -0.02 : 0.05) * blush;
          const lidS = gauss(p.y - 0.022, 0.009) * gauss(ax - 0.031, 0.02);
          r -= (zombie ? 0.3 : 0.08) * lidS;
          gg -= (zombie ? 0.3 : 0.1) * lidS;
          b -= (zombie ? 0.22 : 0.08) * lidS;
          if (zombie) {
            const sock = gauss(p.y - 0.01, 0.014) * gauss(ax - 0.031, 0.022);
            r -= 0.25 * sock;
            gg -= 0.28 * sock;
            b -= 0.18 * sock;
          }
          if (paint === 'eyes') {
            // 코 그늘(낮은 단계 머리는 코가 납작해 그림으로 보탭니다)
            const nose = 0.07 * gauss(p.y + 0.036, 0.005) * gauss(ax - 0.009, 0.009) + 0.05 * gauss(ax - 0.017, 0.006) * smooth(0.02, -0.01, p.y) * smooth(-0.04, -0.02, p.y);
            r -= nose;
            gg -= nose * 1.1;
            b -= nose * 1.05;
            // 눈: 흰자(아몬드꼴), 홍채, 동공. 눈썹: 짙은 활
            const ex0 = ax - 0.031;
            const ey = p.y - 0.0135;
            const hh = Math.max(0.0012, 0.0054 - 0.0022 * (ex0 / 0.012) ** 2);
            const al = (ex0 / 0.0122) ** 2 + (ey / hh) ** 2;
            const kE = smooth(1.25, 0.8, al);
            if (kE > 0) {
              const ir = Math.hypot(ex0 + Math.sign(p.x) * 0.0006, ey);
              // mid 는 8~10m 에서 보므로 흰자를 줄이고 홍채를 키워 눈이 점으로 남게 합니다
              let c = zombie ? [0.78, 0.76, 0.66] : [0.8, 0.77, 0.74];
              const ki = smooth(0.0068, 0.0058, ir);
              c = c.map((x, q) => lerp(x, zombie ? [0.62, 0.62, 0.55][q] : [0.3, 0.19, 0.11][q], ki));
              const kp = smooth(0.0031, 0.0024, ir) * (zombie ? 0 : 1);
              c = c.map((x, q) => lerp(x, [0.04, 0.03, 0.03][q], kp));
              if (!zombie) c = c.map((x) => x * lerp(1, 0.72, smooth(0.0015, 0.004, ey)));
              // 윗눈꺼풀 선
              const kl = smooth(0.0011, 0.0003, Math.abs(ey - hh * 0.92 * Math.sqrt(Math.max(0, 1 - (ex0 / 0.0122) ** 2))));
              c = c.map((x, q) => lerp(x, 0.08, kl));
              put(c, kE);
            }
            const tB = clamp((ax - 0.013) / 0.041, 0, 1);
            const byC = 0.031 + 0.007 * Math.sin(tB * Math.PI * 0.9) - 0.004 * tB + (ex.brow || 0) * 0.004 * (1 - tB);
            const bt = lerp(0.0029, 0.0014, tB) * 1.35;
            const kb = smooth(bt + 0.0007, bt - 0.0005, Math.abs(p.y - byC)) * smooth(0.0105, 0.0135, ax) * smooth(0.057, 0.052, ax);
            put(zombie ? [0.2, 0.2, 0.17] : [0.09, 0.06, 0.045], kb);
          }
          if (cov > 0) abs = { col, cov };
        }
        const beard = smooth(-0.035, -0.06, p.y) * smooth(-0.02, 0.03, p.z) * (1 - smooth(-0.075, -0.1, p.y) * 0.3);
        const lipMask = gauss(p.y + 0.054, 0.014) * smooth(0.03, 0.02, ax);
        const bd = beard * (1 - lipMask) * (paint === 'eyes' ? 0.6 : 0.3) * (ex.stubble ?? 1);
        r -= 0.035 * bd;
        gg -= 0.03 * bd;
        b -= 0.012 * bd;
        const n = (hash(i, j) - 0.5) * 0.025 + (zombie ? (vnoise(u * 40, th * 6, 0) - 0.5) * 0.14 : 0);
        const k = (j * w + i) * 4;
        if (abs) {
          // 덮인 만큼 그린 색 쪽으로(가장자리 부드럽게)
          const c = abs.cov;
          d[k] = clamp(lerp(r + n, abs.col[0], c), 0, 1) * 255;
          d[k + 1] = clamp(lerp(gg + n, abs.col[1], c), 0, 1) * 255;
          d[k + 2] = clamp(lerp(b + n, abs.col[2], c), 0, 1) * 255;
          d[k + 3] = (1 - c) * 255;
        } else {
          d[k] = clamp(r + n, 0, 1) * 255;
          d[k + 1] = clamp(gg + n, 0, 1) * 255;
          d[k + 2] = clamp(b + n, 0, 1) * 255;
          d[k + 3] = 255;
        }
      }
    }
  }, true, false, true);
  // 색조·그린 색 모두 sRGB 로 저장(골퍼 얼굴 텍스처와 같은 세기). 셰이더에서 알파로 섞습니다.
  t.wrapS = THREE.RepeatWrapping;
  t.userData.faceTex = true;
  TEX[key] = t;
  return t;
}

// ---------- 재질(공유, 참조 수를 세어 마지막 사람이 버릴 때 정리) ----------
const MATS = new Map();
function acquireMat(key, make) {
  let e = MATS.get(key);
  if (!e) {
    e = { mat: make(), n: 0 };
    e.mat.name = key;
    MATS.set(key, e);
  }
  e.n++;
  return e.mat;
}
function releaseMat(key) {
  const e = MATS.get(key);
  if (!e) return;
  e.n--;
  if (e.n <= 0) {
    e.mat.dispose();
    MATS.delete(key);
  }
}
// 얼굴: 알파로 '색조 곱하기'와 '그린 색'을 섞는 셰이더 조각
function patchFace(m) {
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <map_fragment>', 'vec4 faceTx = texture2D( map, vMapUv );')
      .replace('#include <color_fragment>', 'diffuseColor.rgb = mix( faceTx.rgb, diffuseColor.rgb * vColor * faceTx.rgb, faceTx.a );');
  };
  m.customProgramCacheKey = () => 'human-face';
  return m;
}
const N2 = (k) => new THREE.Vector2(k, k);
// 단계별 셰이더 묶음. 색은 모두 꼭짓점 색이라 사람마다 재질을 만들지 않습니다.
function makeClassMat(tier, cls, variant) {
  const vc = { vertexColors: true };
  if (tier === 'hero') {
    switch (cls) {
      case 'skin': return new THREE.MeshPhysicalMaterial({ ...vc, roughness: 0.78, sheen: 0.12, sheenColor: new THREE.Color('#ffb49c'), sheenRoughness: 0.8, clearcoat: 0.01, clearcoatRoughness: 0.8 });
      case 'face': return patchFace(new THREE.MeshPhysicalMaterial({ ...vc, map: variant, roughness: 0.78, sheen: 0.12, sheenColor: new THREE.Color('#ffb49c'), sheenRoughness: 0.8, clearcoat: 0.01, clearcoatRoughness: 0.8 }));
      case 'eye': return new THREE.MeshPhysicalMaterial({ map: sharedTex('eye'), roughness: 0.3, clearcoat: 0.35, clearcoatRoughness: 0.2 });
      case 'dark': return new THREE.MeshStandardMaterial({ ...vc, roughness: 0.85 });
      case 'hair': return new THREE.MeshStandardMaterial({ ...vc, roughness: 0.72, normalMap: sharedTex('hairN'), normalScale: N2(0.6), side: THREE.DoubleSide });
      case 'knit': return new THREE.MeshPhysicalMaterial({ ...vc, roughness: 0.92, sheen: 0.35, sheenColor: new THREE.Color('#ffffff'), sheenRoughness: 0.75, normalMap: sharedTex('knit'), normalScale: N2(0.6), side: THREE.DoubleSide });
      case 'twill': return new THREE.MeshPhysicalMaterial({ ...vc, roughness: 0.82, sheen: 0.4, sheenColor: new THREE.Color('#9aa3b3'), sheenRoughness: 0.65, normalMap: sharedTex('twill'), normalScale: N2(0.35), side: THREE.DoubleSide });
      case 'leather': return new THREE.MeshPhysicalMaterial({ ...vc, roughness: 0.4, clearcoat: 0.4, clearcoatRoughness: 0.3, normalMap: sharedTex('leather'), normalScale: N2(0.25) });
      case 'gloss': return new THREE.MeshPhysicalMaterial({ ...vc, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.08 });
      case 'metal': return new THREE.MeshStandardMaterial({ ...vc, roughness: 0.2, metalness: 1 });
      case 'decal': return new THREE.MeshStandardMaterial({ ...vc, map: sharedTex('digits'), transparent: true, alphaTest: 0.4, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 });
      default: return new THREE.MeshStandardMaterial({ ...vc, roughness: 0.6 });
    }
  }
  switch (cls) {
    case 'face': return patchFace(new THREE.MeshStandardMaterial({ ...vc, map: variant, roughness: 0.75 }));
    case 'decal': return new THREE.MeshStandardMaterial({ ...vc, map: sharedTex('digits'), transparent: true, alphaTest: 0.4, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 });
    default: return new THREE.MeshStandardMaterial({ ...vc, roughness: tier === 'far' ? 0.85 : 0.78, side: THREE.DoubleSide });
  }
}
// 논리 재질 → 셰이더 묶음
const CLASS_OF = {
  hero: {
    skin: 'skin', nail: 'skin', face: 'face', eye: 'eye', lash: 'dark', brow: 'dark', hair: 'hair',
    top: 'knit', topIn: 'knit', topBand: 'knit', collar: 'knit', trim: 'knit', accent: 'knit', inner: 'knit', cap: 'knit', capUnder: 'knit', apron: 'knit', apronIn: 'knit', sock: 'knit', tights: 'knit',
    pants: 'twill', pantsIn: 'twill', skirt: 'twill', skirtIn: 'twill', tie: 'twill',
    shoe: 'leather', belt: 'leather', glove: 'leather',
    sole: 'matte', shoeTrim: 'matte', lace: 'matte', button: 'matte', zip: 'metal', metal: 'metal',
    helmet: 'gloss', helmetIn: 'matte', visor: 'gloss', decal: 'decal'
  },
  mid: { face: 'face', decal: 'decal', _: 'body' },
  far: { _: 'body' }
};
const CLASS_ORDER = ['skin', 'face', 'knit', 'twill', 'leather', 'matte', 'hair', 'dark', 'eye', 'gloss', 'metal', 'body', 'decal'];

// ---------- 손 모양 ----------
// f: 검지·중지·약지·소지의 [첫마디, 둘째, 끝] 굽힘(도), spread: 바인드 벌림 배율, thumb: [맞섬, 굽힘1, 굽힘2, 굽힘3]
const SHAPES = {
  relaxed: { f: [[14, 26, 14], [17, 30, 16], [20, 34, 18], [24, 38, 20]], spread: 0.15, thumb: [26, 10, 12, 14] },
  open: { f: [[2, 3, 2], [2, 3, 2], [3, 4, 2], [4, 5, 3]], spread: 1.6, thumb: [-4, -6, 0, 2] },
  flat: { f: [[0, 2, 1], [0, 2, 1], [0, 2, 1], [0, 2, 1]], spread: 0.15, thumb: [14, 4, 6, 6] },
  fist: { f: [[88, 100, 62], [90, 102, 62], [92, 104, 62], [94, 104, 60]], spread: 0, thumb: [20, 40, 60, 50] }, // 엄지를 손가락 밑으로 말아 넣음(아래로 곧게 뻗지 않게)
  grip: { f: [[58, 78, 42], [62, 80, 44], [66, 84, 46], [70, 86, 48]], spread: 0.15, thumb: [30, 35, 45, 35] }, // 엄지 끝이 막대 반대편 검지 끝 쪽으로 감김
  point: { f: [[0, 4, 2], [86, 100, 60], [90, 102, 60], [92, 104, 58]], spread: 0.3, thumb: [50, 30, 36, 26] },
  pinch: { f: [[42, 46, 28], [30, 40, 22], [34, 44, 24], [38, 48, 26]], spread: 0.4, thumb: [44, 16, 18, 16] }
};
export const HAND_SHAPES = Object.keys(SHAPES);
function shapeOf(name) {
  if (name && typeof name === 'object') return name;
  return SHAPES[name] || SHAPES.relaxed;
}
function mixShape(a, b, t) {
  const A = shapeOf(a);
  const B = shapeOf(b);
  return {
    f: A.f.map((r, i) => r.map((x, j) => lerp(x, B.f[i][j], t))),
    spread: lerp(A.spread, B.spread, t),
    thumb: A.thumb.map((x, i) => lerp(x, B.thumb[i], t))
  };
}

// ---------- 움직임(매개변수 P 를 만드는 함수들) ----------
// P: 골반(hip 회전·ptilt·pside, hx/hy/hz m), 가슴(sh·tilt·side·breath), 쇄골, 발(feet), 앉기(seat),
//    팔(arms.L/R: wrist(팔 길이 단위, 가슴 틀) 또는 grip(쥔 자리, 뿌리 틀)), 머리(look), 손 모양(hands).
const sin = Math.sin;
const cos = Math.cos;
const TAU = Math.PI * 2;
function standFeet(k, half = 0.1, out = 8) {
  return { L: { x: half * k, z: 0, yaw: out }, R: { x: -half * k, z: 0, yaw: -out } };
}
// 걷기·뛰기 다리(제자리, 몸이 앞으로 간다고 보고 발이 뒤로 흐름)
function gait(P, t, o, rig) {
  const k = rig.S.legS;
  const speed = Math.max(0.05, o.speed ?? 1.3);
  const run = !!o.run;
  const freq = (run ? 1.25 + 0.06 * speed : 0.78 + 0.26 * speed) / Math.sqrt(Math.max(0.5, k));
  const duty = run ? 0.36 : 0.6;
  const a = Math.min((speed / freq) * duty * 0.5, (run ? 0.55 : 0.4) * k);
  const ph = (o.phase ?? t * freq) % 1;
  const lift = (run ? 0.2 : 0.075) * k * Math.min(1, speed / (run ? 3 : 1.2));
  const drag = o.drag || 0; // 끄는 다리(오른발) 0..1
  P.feet = {};
  for (const [sd, off, s] of [['L', 0, 1], ['R', 0.5, -1]]) {
    const p = (ph + off) % 1;
    const f = { x: s * (run ? 0.06 : 0.075) * k, yaw: s * 5 };
    const lim = sd === 'R' ? 1 - drag * 0.8 : 1;
    if (p < duty) {
      const u = p / duty;
      f.z = a - 2 * a * u;
      f.heel = (run ? 40 : 30) * smooth(0.62, 1, u) * lim;
      f.pitch = -14 * (1 - smooth(0, 0.18, u)) * lim;
      f.lift = 0;
    } else {
      const u = (p - duty) / (1 - duty);
      f.z = -a + 2 * a * smooth(0, 1, u);
      f.lift = lift * Math.pow(sin(Math.PI * u), run ? 0.8 : 1.4) * lim + (run ? 0.06 * k * sin(Math.PI * u) : 0);
      f.pitch = lerp(run ? 55 : 32, -14, smooth(0.1, 0.95, u)) * lim + (sd === 'R' ? drag * 25 : 0);
      if (run) f.lift += 0.1 * k * smooth(0.0, 0.4, u) * (1 - smooth(0.5, 1, u));
    }
    P.feet[sd] = f;
  }
  const c = cos(ph * TAU);
  P.hip = (run ? 9 : 6) * c * Math.min(1, speed);
  P.sh = -P.hip * (run ? 1.2 : 0.9);
  P.pside = 3 * sin(ph * TAU * 2);
  P.hx = 0.01 * k * sin(ph * TAU);
  P.hy = (run ? -0.06 : -0.025) * k - (run ? 0.03 : 0.012) * k * cos(ph * TAU * 2);
  P.tilt = (run ? 13 : 4) + (o.lean || 0);
  P.ptilt = run ? 10 : 5;
  P.swing = c; // 팔 흔들기용(+면 왼다리가 앞)
  P.kneeL = [0.05, 0.1, 1];
  P.kneeR = [-0.05, 0.1, 1];
  P.gaitPh = ph;
  return P;
}
// 팔을 아래로 늘어뜨린 손목(팔 길이 단위, 가슴 틀)
const hangArm = (s, fwd = 0.06, out = 0.1) => ({ wrist: [s * out, -0.96, fwd], fingers: [s * 0.06, -1, 0.1], dorsal: [s, 0, 0.55], pole: [s * 0.3, -0.3, -1] });
function upperFor(name, P, t, o, rig) {
  const L = {};
  const R = {};
  const sw = P.swing || 0;
  switch (name) {
    case 'carry': {
      const box = o.item === 'box';
      const y = box ? -0.5 : -0.56;
      const z = box ? 0.6 : 0.5;
      const w = box ? 0.27 : 0.08;
      L.wrist = [w * 0.55 - 0.05, y, z];
      R.wrist = [-(w * 0.55 - 0.05), y, z];
      if (box) {
        L.fingers = [0, -0.1, 1];
        L.dorsal = [1, 0.1, 0];
        R.fingers = [0, -0.1, 1];
        R.dorsal = [-1, 0.1, 0];
      } else {
        L.fingers = [0.15, 0.05, 1];
        L.dorsal = [0, -1, 0];
        R.fingers = [-0.15, 0.05, 1];
        R.dorsal = [0, -1, 0];
      }
      L.pole = [0.6, -0.6, -0.3];
      R.pole = [-0.6, -0.6, -0.3];
      P.hands = { L: box ? 'flat' : 'flat', R: box ? 'flat' : 'flat' };
      P.tilt = (P.tilt || 0) - 2;
      break;
    }
    case 'cheer': {
      const b = Math.abs(sin(t * 5.2));
      for (const [H, s] of [[L, 1], [R, -1]]) {
        H.wrist = [s * (0.42 + 0.05 * b), 0.72 + 0.16 * b, 0.12];
        H.fingers = [s * 0.25, 1, 0.1];
        H.dorsal = [s * 0.2, 0, -1];
        H.pole = [s, -0.4, -0.2];
      }
      P.hands = { L: 'fist', R: 'fist' };
      P.clavL = [6, 16 + 6 * b];
      P.clavR = [6, 16 + 6 * b];
      P.hy = (P.hy || 0) + 0.025 * rig.S.k * b - 0.02 * rig.S.k;
      P.lookUp = 14;
      break;
    }
    case 'clap': {
      const c = 0.5 + 0.5 * cos(t * TAU * 2.1);
      const sep = 0.075 * c * c;
      for (const [H, s] of [[L, 1], [R, -1]]) {
        H.grip = null;
        H.chestPt = [s * (0.03 + sep), 0.02, 0.33];
        H.fingers = [-s * 0.15, 0.75, 0.6];
        H.dorsal = [s, 0.05, -0.1];
        H.pole = [s, -0.6, -0.2];
      }
      P.hands = { L: 'flat', R: 'flat' };
      break;
    }
    case 'pull': {
      // 줄다리기: 줄은 몸 오른쪽 옆(ropeX)을 지나 +Z 로 수평(ropeY). 앞 손이 왼손, 뒤 손이 오른손.
      // 몸이 뒤로 가장 많이 누웠을 때(heave=1) 왼 어깨에서 팔 길이 0.9 배가 되는 자리에 앞 손을 둡니다.
      // 그래서 두 손은 늘 같은 줄 위에 있고, 덜 누운 때는 팔꿈치가 굽습니다.
      const k = rig.S.k;
      const BD = rig.BIND;
      const ropeX = o.ropeX ?? -(0.15 * rig.S.torsoT + 0.035);
      const ropeY = o.ropeY ?? BD.hips.y + 0.04 * k;
      const lean = (h) => ({ tilt: -8 - 10 * h, ptilt: -12 - 4 * h, hy: -0.11 * k - 0.03 * h * k, hz: -0.14 * k - 0.06 * h * k, hip: -20, sh: -14 });
      const shoulder = (h, sd) => {
        const B2 = lean(h);
        const hipsQ = qMul(qAxis(Y, B2.hip), qAxis(X, B2.ptilt));
        const chestQ = qMul(qAxis(Y, B2.hip), qAxis(X, B2.tilt), qAxis(Y, B2.sh));
        const spineQ = hipsQ.clone().slerp(chestQ, 0.45);
        const hp = V(BD.hips.x, BD.hips.y + B2.hy, BD.hips.z + B2.hz);
        const sp = hp.add(V().subVectors(BD.spine, BD.hips).applyQuaternion(hipsQ));
        const cp = sp.add(V().subVectors(BD.chest, BD.spine).applyQuaternion(spineQ));
        return cp.add(V().subVectors(BD['arm' + sd], BD.chest).applyQuaternion(chestQ));
      };
      const reach = 0.93 * (rig.L_UP + rig.L_FORE);
      const S1 = shoulder(1, 'L');
      const side2 = (ropeX - S1.x) ** 2 + (ropeY - S1.y) ** 2;
      const zF = S1.z + Math.sqrt(Math.max(0.0025, reach * reach - side2));
      const zR = zF - (o.gap ?? 0.24 * k);
      const heave = 0.5 + 0.5 * sin(t * TAU * 0.8);
      Object.assign(P, lean(heave));
      L.grip = { pos: [ropeX, ropeY, zF], axis: [0, 0, 1], dorsal: [0.25, 0.95, 0.1] };
      R.grip = { pos: [ropeX, ropeY, zR], axis: [0, 0, 1], dorsal: [-0.9, 0.4, 0] };
      L.pole = [0.2, -1, -0.1];
      R.pole = [-1, -0.1, -0.35];
      P.hands = { L: 'grip', R: 'grip' };
      P.feet = { L: { x: 0.12 * k, z: 0.26 * k, yaw: 10, pitch: -12 }, R: { x: -0.13 * k, z: -0.2 * k, yaw: -14, heel: 0 } };
      P.kneeL = [0.2, 0.2, 1];
      P.kneeR = [-0.2, 0.2, 1];
      P.look = [ropeX * 0.5, 1.3, 6];
      P.rope = { x: ropeX, y: ropeY, zF, zR };
      break;
    }
    case 'point': {
      const dir = toV(o.dir || [0.25, 0.18, 1]).normalize();
      R.wrist = dir.clone().multiplyScalar(0.97).toArray();
      R.space = 'root';
      R.fingers = dir.toArray();
      R.dorsal = [0, 1, 0];
      R.pole = [-0.6, -1, -0.2];
      Object.assign(L, hangArm(1));
      P.hands = { L: 'relaxed', R: 'point' };
      P.lookDir = dir.toArray();
      P.clavR = [8, 4];
      break;
    }
    case 'wave': {
      const w = sin(t * TAU * 1.9);
      R.wrist = [-0.4 - 0.12 * w, 0.42, 0.18];
      R.fingers = [-0.18 * w - 0.05, 1, 0.05];
      R.dorsal = [0, 0.05, -1];
      R.pole = [-1, -0.6, 0];
      Object.assign(L, hangArm(1));
      P.hands = { L: 'relaxed', R: 'open' };
      P.clavR = [0, 10];
      P.side = (P.side || 0) + 3;
      break;
    }
    case 'give': {
      R.wrist = [0.05, -0.3, 0.85];
      R.fingers = [0.1, 0.1, 1];
      R.dorsal = [-0.2, 0.9, 0.1];
      R.pole = [-0.8, -1, 0];
      Object.assign(L, hangArm(1));
      P.hands = { L: 'relaxed', R: 'pinch' };
      P.tilt = (P.tilt || 0) + 6;
      P.clavR = [10, 0];
      break;
    }
    case 'conduct': {
      const bpm = o.bpm || 90;
      const beat = (t * bpm) / 60;
      const b = beat % 4;
      const f = b % 1;
      const ease = smooth(0, 1, f);
      const pts = [[-0.02, 0.32], [-0.02, 0.02], [0.2, 0.12], [-0.3, 0.12]];
      const p0 = pts[Math.floor(b)];
      const p1 = pts[(Math.floor(b) + 1) % 4];
      const bounce = 0.06 * sin(Math.PI * f);
      R.chestPt = [lerp(p0[0], p1[0], ease) - 0.16, lerp(p0[1], p1[1], ease) + bounce - 0.04, 0.34];
      R.fingers = [-0.25, 0.55, 0.8];
      R.dorsal = [-0.3, 0.6, -0.4];
      R.pole = [-1, -0.7, -0.1];
      L.chestPt = [0.2, -0.02 + 0.05 * sin(beat * Math.PI * 0.5), 0.3];
      L.fingers = [0.1, 0.25, 1];
      L.dorsal = [0.1, 1, -0.2];
      L.pole = [1, -0.8, 0];
      P.hands = { L: 'open', R: 'grip' };
      P.tilt = 6;
      P.sh = 6 * sin(beat * 0.5);
      break;
    }
    case 'dance': {
      const bpm = o.bpm || 120;
      const beat = (t * bpm) / 60;
      const bb = Math.abs(sin(Math.PI * beat));
      const sideA = Math.floor(beat / 2) % 2 ? 1 : -1;
      for (const [H, s] of [[L, 1], [R, -1]]) {
        const up = s === sideA;
        H.wrist = up ? [s * 0.3, 0.62 + 0.18 * bb, 0.2] : [s * 0.18, -0.35, 0.45 + 0.1 * bb];
        H.fingers = up ? [s * 0.2, 1, 0.2] : [-s * 0.4, 0.5, 0.6];
        H.dorsal = up ? [0, 0, -1] : [s * 0.3, 0.9, 0];
        H.pole = [s, -0.6, -0.4];
      }
      P.hands = { L: 'fist', R: 'fist' };
      P.hy = (P.hy || 0) - 0.04 * rig.S.k * bb;
      P.hx = 0.04 * rig.S.k * sin(Math.PI * beat * 0.5);
      P.hip = 10 * sin(Math.PI * beat * 0.5);
      P.side = -5 * sin(Math.PI * beat * 0.5);
      P.headYaw = 10 * sin(Math.PI * beat * 0.25);
      break;
    }
    case 'lurch': {
      for (const [H, s] of [[L, 1], [R, -1]]) {
        const a = 0.08 * sin(t * 1.4 + (s > 0 ? 0 : 2));
        H.wrist = [s * 0.18, -0.12 + a, 0.9];
        H.fingers = [s * 0.05, -0.9, 0.5];
        H.dorsal = [0, 0.4, 0.9];
        H.pole = [s * 0.6, -1, -0.1];
      }
      P.hands = { L: 'relaxed', R: 'relaxed' };
      P.clavL = [14, 6];
      P.clavR = [14, 2];
      P.headRoll = 16;
      P.headPitch = 10;
      P.side = (P.side || 0) + 7;
      break;
    }
    case 'sit': {
      if (o.seat === 'kart') {
        // 핸들(뿌리 틀): 가슴 앞 위
        const k = rig.S.k;
        const wy = (o.wheelY ?? 0.58) * k;
        const wz = (o.wheelZ ?? 0.42) * k;
        L.grip = { pos: [0.17 * k, wy, wz], axis: [-0.3, 1, -0.35], dorsal: [0.4, 0.1, 0.9] };
        R.grip = { pos: [-0.17 * k, wy, wz], axis: [0.3, 1, -0.35], dorsal: [-0.4, 0.1, 0.9] };
        L.pole = [1, -0.6, -0.4];
        R.pole = [-1, -0.6, -0.4];
        P.hands = { L: 'grip', R: 'grip' };
      } else if (o.arms === 'lap') {
        L.rootPt = [0.06, null, 0.2];
        R.rootPt = [-0.06, null, 0.2];
      } else {
        for (const [H, s] of [[L, 1], [R, -1]]) {
          H.rootPt = [s * 0.12, null, 0.3];
          H.fingers = [s * 0.1, -0.35, 1];
          H.dorsal = [s * 0.2, 1, 0.1];
          H.pole = [s * 0.6, -0.4, -1];
        }
        P.hands = { L: 'relaxed', R: 'relaxed' };
      }
      break;
    }
    default: {
      const ws = P.swing != null && P.moving ? P.swing : 0;
      const run = P.running;
      const amp = run ? 0.45 : 0.32 * Math.min(1, (o.speed ?? 1.3) / 1.3);
      for (const [H, s] of [[L, 1], [R, -1]]) {
        Object.assign(H, hangArm(s));
        if (P.moving) {
          const fw = -s * ws * amp;
          if (run) {
            H.wrist = [s * 0.16, -0.5 + 0.12 * fw, 0.42 + fw];
            H.fingers = [-s * 0.3, 0.3, 1];
            H.dorsal = [s, 0.2, 0];
          } else {
            H.wrist = [s * 0.1, -0.95 + 0.06 * Math.abs(fw), 0.06 + fw];
            H.fingers = [s * 0.08, -1, 0.15 + fw * 0.6];
          }
        } else {
          const br = 0.012 * sin(t * 1.3 + (s > 0 ? 0 : 0.7));
          H.wrist[2] += br;
        }
      }
      if (P.running) P.hands = { L: 'fist', R: 'fist' };
    }
  }
  P.arms = { L, R };
  return P;
}
// 이름 → P (아래 몸 + 위 몸)
function motionParams(name, t, o, rig) {
  const k = rig.S.k;
  let P = { hip: 0, sh: 0, tilt: 3, side: 0, ptilt: 6, pside: 0, hx: 0, hy: -0.012 * k, hz: -0.01 * k, clavL: [0, -6], clavR: [0, -6], hands: { L: 'relaxed', R: 'relaxed' } };
  // 게임별 보행은 같은 자세를 IK가 여러 번 풀어도 시간이 진행되지 않도록 샘플링만 합니다.
  if (typeof o.samplePose === 'function') return o.samplePose(P, rig, t);
  const moveSpeed = name === 'walk' ? o.speed ?? 1.3 : name === 'run' ? o.speed ?? 3.5 : name === 'lurch' ? o.speed ?? 0.5 : o.speed || 0;
  const sitting = name === 'sit';
  if (sitting) {
    const kart = o.seat === 'kart';
    const seatY = o.seatHeight ?? (kart ? 0.1 : 0.45 * rig.S.legS);
    P.seat = seatY + 0.118 * rig.S.trunkS;
    P.hz = (kart ? -0.05 : -0.04) * k;
    P.tilt = kart ? -16 : 4;
    P.ptilt = kart ? -22 : -8;
    if (kart) {
      P.feet = { L: { x: 0.11 * k, z: 0.72 * rig.S.legS, yaw: 6, pitch: -30, y: seatY + 0.02 }, R: { x: -0.11 * k, z: 0.72 * rig.S.legS, yaw: -6, pitch: -30, y: seatY + 0.02 } };
      P.kneeL = [0.15, 1, 0.3];
      P.kneeR = [-0.15, 1, 0.3];
    } else {
      P.feet = { L: { x: 0.13 * k, z: 0.38 * rig.S.legS, yaw: 6 }, R: { x: -0.13 * k, z: 0.38 * rig.S.legS, yaw: -6 } };
      P.kneeL = [0.15, 0.4, 1];
      P.kneeR = [-0.15, 0.4, 1];
    }
    P.breath = 1.0 * sin(t * 2.0);
  } else if (moveSpeed > 0.05) {
    gait(P, t, { speed: moveSpeed, phase: o.gaitPhase, run: name === 'run' || (o.speed || 0) > 2.6, drag: name === 'lurch' ? 1 : 0, lean: name === 'lurch' ? 14 : name === 'carry' ? -2 : 0 }, rig);
    P.moving = true;
    P.running = name === 'run' || (o.speed || 0) > 2.6;
  } else {
    P.feet = standFeet(k, name === 'pull' ? 0.12 : 0.1);
    // 숨쉬기·무게 옮기기
    const sway = sin(t * 0.55);
    P.hx = 0.016 * k * sway;
    P.pside = -2.2 * sway;
    P.side = 1.2 * sway;
    P.hip = 2 * sin(t * 0.55 + 0.6);
    P.breath = 1.2 * sin(t * 2.1);
    P.headYaw = 7 * sin(t * 0.37);
    P.kneeL = [0.05, 0, 1];
    P.kneeR = [-0.05, 0, 1];
    if (sway > 0) P.feet.R.heel = 4 * sway;
    else P.feet.L.heel = -4 * sway;
  }
  upperFor(o.upper || (sitting ? 'sit' : name), P, t, o, rig);
  if (o.hands) P.hands = { ...P.hands, ...o.hands };
  return P;
}
export const MOTIONS = ['idle', 'walk', 'run', 'sit', 'carry', 'cheer', 'clap', 'pull', 'point', 'wave', 'lurch', 'dance', 'conduct', 'give'];

// ---------- 사람 ----------
export const SKIN_TONES = ['#f0c8a8', '#e8b996', '#d9a47f', '#c08a64', '#9c6a48', '#6e4630'];
const HAIR_COLORS = ['#1c1410', '#2b1d14', '#3b2618', '#5a3a22', '#8a5a32', '#b88a52', '#d9c08a', '#6b6b6b'];
const TOP_COLORS = ['#ff5a5f', '#3ab4ff', '#ffc93c', '#5ee07a', '#f4f4f2', '#2c3e66', '#8a4fd8', '#ff8a3c', '#1d1f24', '#d63c6b'];
const BOTTOM_COLORS = ['#2c3441', '#22262e', '#3d4a63', '#5b5f66', '#c9b48a', '#1b2a4a'];
const EXPRESSIONS = {
  neutral: {},
  smile: { smile: 1 },
  open: { open: 1, smile: 0.5, brow: 1 },
  focused: { brow: -0.6, stubble: 1 },
  zombie: { open: 0.45, zombie: 1, brow: -0.4 }
};
const TIER_R = {
  hero: { detail: true, decals: true, bits: true, torsoN: 56, torsoDy: 0.0155, armN: 26, armStep: 1, legN: 28, legStep: 1, palmN: 26, palmStep: 1, fingers: true, fingerN: 12, fingerM: 30, fingerPts: 6, headU: 96, headV: 72, earU: 28, earV: 20, hairU: 64, hairV: 18, capU: 64, capV: 18, shoeM: 30, shoeStep: 1 },
  mid: { detail: false, decals: true, bits: true, torsoN: 16, torsoDy: 0.058, armN: 10, armStep: 2, legN: 10, legStep: 2, palmN: 8, palmStep: 3, fingers: true, fingerN: 4, fingerM: 4, fingerPts: 3, headU: 22, headV: 16, earU: 6, earV: 4, hairU: 20, hairV: 6, capU: 16, capV: 5, shoeM: 10, shoeStep: 3 },
  far: { detail: false, decals: false, bits: false, torsoN: 7, torsoDy: 0.2, armN: 5, armStep: 6, legN: 5, legStep: 7, palmN: 4, palmStep: 9, fingers: false, fingerN: 3, fingerM: 2, fingerPts: 1, headU: 8, headV: 5, earU: 0, earV: 0, hairU: 7, hairV: 2, capU: 7, capV: 2, shoeM: 4, shoeStep: 12 }
};
const pick = (r, list) => list[Math.floor(r() * list.length) % list.length];
const asType = (v, d) => (v == null ? d : typeof v === 'string' ? v : v.type || d);
const asColor = (v) => (v && typeof v === 'object' && v.color ? v.color : null);
// 옵션을 정리합니다(빠진 것은 seed 로 고름). 같은 opts → 같은 결과.
export function resolveHuman(opts = {}) {
  const r = rng(opts.seed ?? 1);
  const tier = TIER_R[opts.tier] ? opts.tier : 'mid';
  const build = { ...(opts.build || {}) };
  const jitter = 1 + (r() - 0.5) * 0.06;
  const age = AGE[build.age] ? build.age : 'adult';
  if (!build.height) build.height = AGE[age].height * jitter;
  else r();
  const S = buildScales(build);
  const o = opts.outfit || {};
  const topDef = pick(r, ['tshirt', 'tshirt', 'polo', 'hoodie', 'jersey', 'shirt', 'tank']);
  const botDef = pick(r, ['trousers', 'jeans', 'jeans', 'shorts', 'trousers']);
  const topKind = TOPS[asType(o.top, topDef)] ? asType(o.top, topDef) : 'tshirt';
  const bottomKind = BOTTOMS[asType(o.bottom, botDef)] ? asType(o.bottom, botDef) : 'trousers';
  const topColor = asColor(o.top) || o.topColor || pick(r, TOP_COLORS);
  const bottomColor = asColor(o.bottom) || o.bottomColor || (bottomKind === 'jeans' ? pick(r, ['#3d4f73', '#2e3b57', '#4a5f86']) : pick(r, BOTTOM_COLORS));
  const skin = opts.skin || pick(r, SKIN_TONES);
  const hairIn = opts.hair || {};
  const hairStyle = hairIn.style || pick(r, age === 'child' ? ['short', 'ponytail', 'bun', 'curly'] : ['short', 'short', 'long', 'ponytail', 'curly', 'bun']);
  const hairColor = hairIn.color || pick(r, HAIR_COLORS.slice(0, age === 'adult' ? 8 : 6));
  const accent = o.accent || pick(r, TOP_COLORS);
  const shoes = asType(o.shoes, 'sneakers');
  const gl = o.gloves;
  const gloves = { L: gl === true || gl === 'both' || gl === 'L' || (gl && gl.side && gl.side !== 'R'), R: gl === 'both' || gl === 'R' || (gl && (gl.side === 'R' || gl.side === 'both')) };
  if (gl === true) gloves.R = true;
  const exName = (opts.face && opts.face.expression) || 'neutral';
  const ex = { ...(EXPRESSIONS[exName] || EXPRESSIONS.neutral), ...(opts.face && opts.face.ex) };
  if (age !== 'adult') ex.stubble = 0;
  ex.young = age === 'child' ? 1 : age === 'teen' ? 0.35 : 0;
  if (opts.face && opts.face.stubble != null) ex.stubble = opts.face.stubble;
  return {
    seed: opts.seed ?? 1, tier, S, skin, hairStyle, hairColor, ex, exName,
    topKind, bottomKind, top: TOPS[topKind], bottom: BOTTOMS[bottomKind],
    colors: {
      top: topColor, bottom: bottomColor, accent,
      shoe: asColor(o.shoes) || (shoes === 'dress' ? '#1d1714' : shoes === 'boots' ? '#4a3626' : '#f3f3f1'),
      headwear: asColor(o.headwear) || o.headwearColor || accent,
      glove: (gl && gl.color) || '#f6f6f2',
      inner: o.inner || '#f4f4f2',
      tie: o.tieColor || accent,
      apron: (o.apron && o.apron.color) || (typeof o.apron === 'string' ? o.apron : '#f4f1ea'),
      socks: o.socks || '#f2f2f0',
      tights: o.tights || null,
      number: o.numberColor || '#ffffff'
    },
    outfit: {
      top: topKind, bottom: bottomKind, shoes, headwear: asType(o.headwear, null), gloves,
      apron: !!o.apron, tie: o.tie, number: o.number ?? (topKind === 'jersey' ? 1 + Math.floor(r() * 98) : null), torn: !!o.torn, dirt: o.dirt ?? (o.torn ? 0.6 : 0)
    }
  };
}
// 논리 재질 → (셰이더 묶음, 색)
function lookTable(F, tier) {
  const C = F.colors;
  const col = (c) => new THREE.Color(c);
  const mul = (c, k) => new THREE.Color(c).multiplyScalar(k);
  const light = (c, k) => new THREE.Color(c).lerp(new THREE.Color('#ffffff'), k);
  const dirt = F.outfit.dirt;
  const vary = dirt ? (p) => 1 - dirt * 0.55 * smooth(0.45, 0.8, vnoise(p.x * 18, p.y * 18, p.z * 18)) : null;
  const zombie = F.ex.zombie;
  const skinC = col(F.skin);
  const shoeDress = F.outfit.shoes === 'dress';
  const table = {
    skin: skinC, face: skinC, nail: light(F.skin, 0.35), eye: col('#ffffff'), lash: col('#16100c'), brow: mul(F.hairColor === '#6b6b6b' ? '#3a3330' : F.hairColor, 0.8), hair: col(F.hairColor),
    top: col(C.top), topIn: mul(C.top, 0.55), topBand: mul(C.top, 0.86), collar: col(F.topKind === 'jacket' ? mul(C.top, 0.9) : C.top), trim: mul(C.top, 0.82),
    accent: col(C.accent), inner: col(C.inner), zip: col('#c8ccd2'), button: col(F.topKind === 'jacket' ? '#22201e' : '#f1f1ec'), decal: col(C.number), tie: col(C.tie),
    pants: col(C.bottom), pantsIn: mul(C.bottom, 0.5), skirt: col(C.bottom), skirtIn: mul(C.bottom, 0.6), belt: col('#17181b'), metal: col('#dfe2e6'),
    sock: col(C.socks), tights: col(C.tights || F.skin), shoe: col(C.shoe), sole: col(shoeDress ? '#121110' : '#2b2e33'), shoeTrim: col(shoeDress ? C.shoe : C.accent), lace: col('#f6f6f4'),
    glove: col(C.glove), cap: col(C.headwear), capUnder: mul(C.headwear, 0.4), helmet: col(C.headwear), helmetIn: col('#1a1a1c'), visor: col('#14171c'),
    apron: col(C.apron), apronIn: mul(C.apron, 0.85)
  };
  if (zombie) {
    table.nail = mul(F.skin, 0.7);
  }
  const out = {};
  let id = 0;
  for (const k in table) {
    const cls = CLASS_OF[tier][k] || CLASS_OF[tier]._ || 'matte';
    const cloth = !['skin', 'face', 'nail', 'eye', 'lash', 'brow', 'hair', 'metal', 'zip', 'visor', 'helmet', 'helmetIn', 'decal'].includes(k);
    out[k] = { cls: tier === 'hero' ? cls : k === 'face' ? (tier === 'far' ? 'body' : 'face') : k === 'decal' && tier === 'mid' ? 'decal' : 'body', color: table[k], id: id++, vary: cloth ? vary : null };
  }
  return out;
}
// 거울 뒤집힘 없는 기본 버퍼(사람마다 재질 슬롯만 다름)
function buildGeometry(F, rig) {
  const B = new Builder();
  const R = F.R;
  buildTorso(B, F);
  if (R.bits) buildTopBits(B, F);
  else if (F.outfit.apron) buildApron(B, F);
  if (F.bottomKind === 'skirt') buildSkirt(B, F);
  buildArm(B, 'L', F);
  buildArm(B, 'R', F);
  buildHand(B, 'L', F);
  buildHand(B, 'R', F);
  buildLeg(B, 'L', F);
  buildLeg(B, 'R', F);
  buildShoe(B, 'L', F);
  buildShoe(B, 'R', F);
  const h0 = B.pos.length;
  if (!F.portrait) buildHead(B, F);
  {
    // 머리는 턱 아래를 축으로 조금 키우고 내립니다(골퍼와 같음)
    const k = 1.07;
    const py = HC0.y - 0.095;
    const pz = HC0.z;
    for (let i = h0; i < B.pos.length; i += 3) {
      B.pos[i] = B.pos[i] * k;
      B.pos[i + 1] = py + (B.pos[i + 1] - py) * k - 0.018;
      B.pos[i + 2] = pz + (B.pos[i + 2] - pz) * k;
    }
  }
  B.remap(rig);
  return B;
}

export function makeHuman(opts = {}) {
  const F = resolveHuman(opts);
  const tier = F.tier;
  F.portrait = !!opts.portrait;
  F.gown = F.portrait && opts.kit === 'solo';
  if (F.gown) F.top={ ...F.top, sleeveEnd:.092, neck:'gown' };
  F.R = TIER_R[tier];
  if (F.portrait && tier === 'mid') F.R = { ...F.R, torsoN: 22, torsoDy: .037, armN: 12, palmN: 12, fingerN: 6, fingerM: 8 };
  if (F.portrait && tier === 'hero') F.R = { ...F.R, palmN: 34, fingerN: 9, fingerM: 16 };
  F.belly = F.S.belly;
  F.cloth = F.portrait ? 1.4 : 1;
  F.legsMat = F.colors.tights ? 'tights' : 'skin';
  if (F.bottomKind === 'skirt' && !F.colors.tights) F.legsMat = 'skin';
  const rig = makeRig(F.S);
  // A retargeted character supplies its own skin. Keep the identical rig,
  // solvers and sockets without building a second, permanently hidden mesh.
  const rigOnly = opts.rigOnly === true;
  const B = rigOnly ? null : buildGeometry(F, rig);
  const look = rigOnly ? null : lookTable(F, tier);
  if (F.portrait && look) {
    // Ambient contact under the jaw and subtle contrast in folds.
    look.skin.vary = p => 1-.35*smooth(F.S.height-.32,F.S.height-.17,p.y);
    look.collar.color.multiplyScalar(1.55);
    if (F.gown) look.accent.color.set('#d7ac6e');
    look.trim.color.multiplyScalar(.72);
    look.top.vary = p => .97+.051*Math.sin(114*p.y+Math.sin(36*p.x));
    look.pants.vary = p => .96+.055*Math.sin(67*p.y+1.7*Math.sin(26*p.z));
  }
  const { geo, classes } = B ? B.build(look, CLASS_ORDER) : { geo: null, classes: [] };
  const faceKey = Object.entries(F.ex).filter(([, v]) => v).map(([k2, v]) => k2 + v).join(',') || 'n';
  const matKeys = [];
  const materials = classes.map((cls) => {
    let variant = null;
    let key = tier + ':' + cls;
    if (cls === 'face') {
      variant = faceTex(tier === 'hero' ? 'none' : 'eyes', faceKey, F.ex);
      key += ':' + faceKey;
    }
    matKeys.push(key);
    return acquireMat(key, () => makeClassMat(tier, cls, variant));
  });

  const root = new THREE.Group();
  root.name = 'human';
  const bones = {};
  for (const n of BONE_NAMES) {
    const b = new THREE.Bone();
    b.name = n;
    bones[n] = b;
  }
  const BIND = rig.BIND;
  for (const n of BONE_NAMES) {
    if (n === 'root') continue;
    const p = PARENT[n];
    bones[p].add(bones[n]);
    bones[n].position.subVectors(BIND[n], BIND[p]);
  }
  const boneList = BONE_NAMES.map((n) => bones[n]);
  const inverses = BONE_NAMES.map((n) => new THREE.Matrix4().makeTranslation(-BIND[n].x, -BIND[n].y, -BIND[n].z));
  const skeleton = new THREE.Skeleton(boneList, inverses);
  const skin = rigOnly ? new THREE.Group() : new THREE.SkinnedMesh(geo, materials.length === 1 ? materials[0] : materials);
  skin.name = 'human-' + tier;
  skin.castShadow = tier !== 'far';
  skin.receiveShadow = tier === 'hero';
  skin.frustumCulled = false;
  skin.add(bones.root);
  if (!rigOnly) skin.bind(skeleton, new THREE.Matrix4());
  root.add(skin);
  let blob = null;
  if (opts.shadowBlob !== false) {
    blob = new THREE.Mesh(blobGeo(), acquireMat('blob', () => new THREE.MeshBasicMaterial({ map: sharedTex('blob'), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 })));
    blob.scale.setScalar(F.S.k);
    blob.position.y = 0.004;
    blob.renderOrder = -1;
    root.add(blob);
  }

  // ----- 자세 풀이 -----
  const L_UP = rig.L_UP;
  const L_FORE = rig.L_FORE;
  const ARM = L_UP + L_FORE;
  const handS = F.S.handS;
  function place(W, name, q) {
    const par = W[PARENT[name]];
    const p = V().subVectors(BIND[name], BIND[PARENT[name]]).applyQuaternion(par.q).add(par.p);
    W[name] = { p, q };
    return W[name];
  }
  function torsoFK(P) {
    const W = { root: { p: V(), q: new THREE.Quaternion() } };
    const hipsQ = qMul(qAxis(Y, P.hip || 0), qAxis(X, P.ptilt || 0), qAxis(Z, P.pside || 0));
    W.hips = { p: V(BIND.hips.x + (P.hx || 0), P.seat != null ? P.seat : BIND.hips.y + (P.hy || 0), BIND.hips.z + (P.hz || 0)), q: hipsQ };
    let chestQ = qMul(qAxis(Y, P.hip || 0), qAxis(Z, P.side || 0), qAxis(X, P.tilt || 0), qAxis(Y, P.sh || 0));
    if (P.breath) chestQ = qMul(chestQ, qAxis(X, P.breath));
    place(W, 'spine', hipsQ.clone().slerp(chestQ, 0.45));
    place(W, 'chest', chestQ);
    const cL = P.clavL || [0, 0];
    const cR = P.clavR || [0, 0];
    place(W, 'clavL', qMul(chestQ, qAxis(Y, -cL[0]), qAxis(Z, cL[1])));
    place(W, 'clavR', qMul(chestQ, qAxis(Y, cR[0]), qAxis(Z, -cR[1])));
    place(W, 'armL', null);
    place(W, 'armR', null);
    place(W, 'neck', chestQ);
    return W;
  }
  // 발: 발끝을 내리는 쪽(+)은 발가락 관절(볼)을, 발끝을 드는 쪽(-)은 뒤꿈치를 축으로 돌리고, 들기(lift)는 그 위에 더합니다.
  // 디딤 끝(뒤꿈치 들기)과 흔들기 시작(발끝 내림)이 같은 축이라 발이 튀지 않습니다.
  function footOf(sd, f) {
    const toeOff = rig.toeOff[sd];
    const yaw = f.yaw || 0;
    const footY = BIND['foot' + sd].y;
    const A0 = V(f.x, (f.y != null ? f.y : 0) + footY, (f.z || 0) + BIND['foot' + sd].z);
    const ang = (f.heel || 0) + (f.pitch || 0);
    const q = qMul(qAxis(Y, yaw), qAxis(X, ang), qAxis(Z, f.roll || 0));
    let ankle;
    if (ang >= 0) {
      const toe = A0.clone().add(toeOff.clone().applyAxisAngle(Y, yaw * RD));
      ankle = toe.sub(toeOff.clone().applyQuaternion(q));
    } else {
      const heelP = V(0, -footY, -0.07 * F.S.footS);
      ankle = A0.clone().add(heelP.clone().applyAxisAngle(Y, yaw * RD)).sub(heelP.clone().applyQuaternion(q));
    }
    ankle.y += f.lift || 0;
    return { q, ankle, yaw };
  }
  function solveLeg(W, sd, foot, pole) {
    place(W, 'thigh' + sd, null);
    const Hj = W['thigh' + sd].p;
    const plv = toV(pole || [0, 0, 1]).normalize();
    const { E, T } = ik2(Hj, foot.ankle, rig.L_THIGH, rig.L_SHIN, plv);
    const a = V().subVectors(E, Hj).normalize();
    const f = V().subVectors(T, E).normalize();
    let h = V().crossVectors(a, f);
    if (h.lengthSq() < 1e-7) h = V().crossVectors(a, plv.clone().negate());
    h.normalize();
    W['thigh' + sd].q = aimQ(rig.REST['thigh' + sd].dir, rig.REST['thigh' + sd].up, a, h);
    place(W, 'shin' + sd, aimQ(rig.REST['shin' + sd].dir, rig.REST['shin' + sd].up, f, h));
    place(W, 'foot' + sd, foot.q);
    place(W, 'toe' + sd, qAxis(Y, foot.yaw));
  }
  function solveArm(W, sd, wrist, qHand, pole, fromHand) {
    const S = W['arm' + sd].p;
    const plv = toV(pole).normalize();
    const sw = V().subVectors(wrist, S).normalize();
    if (fromHand > 0) {
      const hH = rig.REST['fore' + sd].up.clone().applyQuaternion(qHand);
      const ph = V().crossVectors(sw, hH);
      if (ph.lengthSq() > 1e-6) plv.lerp(ph.normalize(), fromHand).normalize();
    }
    const { E, T } = ik2(S, wrist, L_UP, L_FORE, plv);
    const a = V().subVectors(E, S).normalize();
    const f = V().subVectors(T, E).normalize();
    let h = V().crossVectors(a, f);
    if (h.lengthSq() < 1e-7) h = V().crossVectors(a, plv.clone().negate());
    h.normalize();
    W['arm' + sd].q = aimQ(rig.REST['arm' + sd].dir, rig.REST['arm' + sd].up, a, h);
    place(W, 'fore' + sd, aimQ(rig.REST['fore' + sd].dir, rig.REST['fore' + sd].up, f, h));
    place(W, 'hand' + sd, qHand);
    const rel = W['fore' + sd].q.clone().invert().multiply(qHand);
    const tw = twistAngle(rel, rig.REST['fore' + sd].dir);
    place(W, 'twist' + sd, W['fore' + sd].q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(rig.REST['fore' + sd].dir, tw * 0.62)));
    place(W, 'delt' + sd, W['clav' + sd].q.clone().slerp(W['arm' + sd].q, 0.5));
  }
  function clavReach(W, sd, wrist, need) {
    const C = W['clav' + sd].p;
    const v1 = V().subVectors(W['arm' + sd].p, C);
    const v2 = V().subVectors(wrist, C);
    const ax = V().crossVectors(v1, v2);
    if (ax.lengthSq() < 1e-10) return;
    ax.normalize();
    const ang = Math.min(v1.angleTo(v2), 18 * RD, (need / v1.length()) * 1.15);
    W['clav' + sd].q = new THREE.Quaternion().setFromAxisAngle(ax, ang).multiply(W['clav' + sd].q);
    place(W, 'arm' + sd, null);
  }
  // 손 기준틀 방향(손가락, 손등) → 손 뼈 자세
  function handFree(sd, fingers, dorsal) {
    const f = fingers.clone().normalize();
    const dd = dorsal.clone().addScaledVector(f, -dorsal.dot(f)).normalize();
    const xx = V().crossVectors(f, dd);
    const qH = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xx, f, dd));
    return qH.multiply(HANDQ[sd].QbInv);
  }
  // 소켓(손 뼈 기준, 바인드 몸 좌표)
  const SOCK = {};
  for (const [sd, s] of [['L', 1], ['R', -1]]) {
    const Qb = HANDQ[sd].Qb;
    const gp = V(s * GRIP_LOCAL.p.x, GRIP_LOCAL.p.y, GRIP_LOCAL.p.z).multiplyScalar(handS);
    const ga = V(s * GRIP_LOCAL.axis.x, GRIP_LOCAL.axis.y, GRIP_LOCAL.axis.z).normalize();
    const [yy, zz, xx] = frame(ga, Z);
    void xx;
    const qLoc = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V().crossVectors(yy, zz), yy, zz));
    SOCK['hand' + sd] = { p: gp.clone().applyQuaternion(Qb), q: Qb.clone().multiply(qLoc) };
    const pp = V(0, 0.055, -0.022).multiplyScalar(handS);
    const qPalm = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(-1, 0, 0), Y, V(0, 0, -1)));
    SOCK['palm' + sd] = { p: pp.applyQuaternion(Qb), q: Qb.clone().multiply(qPalm) };
  }
  // 쥔 자리 목표(뿌리 틀) → 손목·손 자세
  function gripToHand(sd, pos, qSocketWorld) {
    const so = SOCK['hand' + sd];
    const qH = qSocketWorld.clone().multiply(so.q.clone().invert());
    const wrist = pos.clone().sub(so.p.clone().applyQuaternion(qH));
    return { wrist, q: qH };
  }
  function gripFrame(axis, dorsal) {
    const [yy, zz] = frame(toV(axis), toV(dorsal));
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V().crossVectors(yy, zz), yy, zz));
  }
  function headLook(W, target, P) {
    const cq = W.chest.q;
    const eye = W.neck.p.clone().add(V(0, 0.2 * F.S.headS, 0.085 * F.S.headS).applyQuaternion(cq));
    const g = V().subVectors(target, eye).normalize();
    const upRef = V(0, 1, 0).applyQuaternion(cq).lerp(Y, 0.55).normalize();
    const ax = V().crossVectors(g, upRef);
    const f = g.clone();
    if (ax.lengthSq() > 1e-6) f.applyAxisAngle(ax.normalize(), 34 * RD * smooth(0, -0.9, g.y));
    if (P.headYaw) f.applyAxisAngle(Y, P.headYaw * RD);
    if (P.headPitch) f.applyAxisAngle(V().crossVectors(f, Y).normalize(), -P.headPitch * RD);
    let qHead = aimQ(Z, Y, f, upRef);
    if (P.headRoll) qHead = qMul(qHead, qAxis(Z, P.headRoll));
    const rel = cq.clone().invert().multiply(qHead);
    const ang = 2 * Math.acos(clamp(Math.abs(rel.w), 0, 1));
    const lim = 80 * RD;
    if (ang > lim) qHead = cq.clone().slerp(qHead, lim / ang);
    place(W, 'neck', cq.clone().slerp(qHead, 0.45));
    place(W, 'head', qHead);
  }
  const over = { ik: {}, look: null, bones: {}, hands: {} };
  const _inv = new THREE.Matrix4();
  const _m = new THREE.Matrix4();
  function toRoot(v) {
    root.updateWorldMatrix(true, false);
    _inv.copy(root.matrixWorld).invert();
    return v.clone().applyMatrix4(_inv);
  }
  function compose(P) {
    let W = torsoFK(P);
    const feet = {};
    const fs = P.feet || standFeet(F.S.k);
    for (const sd of ['L', 'R']) {
      const ov = over.ik['leg' + sd];
      if (ov) {
        const tp = ov.target.isObject3D ? toRoot(ov.target.getWorldPosition(V())) : toRoot(ov.target);
        feet[sd] = { q: qAxis(Y, 0), ankle: tp.add(V(0, BIND['foot' + sd].y, 0)), yaw: 0 };
      } else feet[sd] = footOf(sd, fs[sd]);
    }
    if (P.seat == null) {
      // 다리가 닿도록 골반을 낮춥니다
      let drop = 0;
      for (let it = 0; it < 4; it++) {
        let worst = 0;
        for (const sd of ['L', 'R']) {
          const hj = V().subVectors(BIND['thigh' + sd], BIND.hips).applyQuaternion(W.hips.q).add(W.hips.p);
          worst = Math.max(worst, hj.distanceTo(feet[sd].ankle) - (rig.L_THIGH + rig.L_SHIN) * 0.985);
        }
        if (worst <= 0) break;
        W.hips.p.y -= worst * 1.05;
        drop += worst * 1.05;
      }
      if (drop > 0) W = torsoFK({ ...P, hy: (P.hy || 0) - drop });
    }
    // 팔
    const chestQ = W.chest.q;
    const targets = {};
    for (const [sd, s] of [['L', 1], ['R', -1]]) {
      const A = (P.arms && P.arms[sd]) || hangArm(s);
      const ov = over.ik['arm' + sd];
      let wrist;
      let qH;
      const space = (v) => (A.space === 'root' ? toV(v) : toV(v).applyQuaternion(chestQ));
      if (ov) {
        if (ov.target.isObject3D) {
          ov.target.updateWorldMatrix(true, false);
          root.updateWorldMatrix(true, false);
          _m.copy(root.matrixWorld).invert().multiply(ov.target.matrixWorld);
          const pos = V();
          const qq = new THREE.Quaternion();
          _m.decompose(pos, qq, V());
          ({ wrist, q: qH } = gripToHand(sd, pos, qq));
        } else {
          const pos = toRoot(toV(ov.target));
          const qMot = A.grip ? gripFrame(A.grip.axis, A.grip.dorsal) : null;
          qH = qMot ? qMot.clone().multiply(SOCK['hand' + sd].q.clone().invert()) : handFree(sd, space(A.fingers || [0, -1, 0]), space(A.dorsal || [s, 0, 0]));
          wrist = pos.clone().sub(SOCK['hand' + sd].p.clone().applyQuaternion(qH));
        }
      } else if (A.grip) {
        const qs = gripFrame(A.grip.axis, A.grip.dorsal);
        ({ wrist, q: qH } = gripToHand(sd, toV(A.grip.pos), qs));
      } else {
        qH = handFree(sd, space(A.fingers || [0, -1, 0]), space(A.dorsal || [s, 0, 0]));
        if (A.chestPt) wrist = W.chest.p.clone().add(toV(A.chestPt).multiplyScalar(F.S.k).applyQuaternion(chestQ));
        else if (A.rootPt) {
          const rp = A.rootPt;
          wrist = V(rp[0] * F.S.k, rp[1] != null ? rp[1] : W.hips.p.y + 0.09 * F.S.legS, W.hips.p.z + rp[2] * F.S.legS);
        } else wrist = W['arm' + sd].p.clone().add(space(A.wrist).multiplyScalar(ARM));
      }
      targets[sd] = { wrist, qH, pole: (ov && ov.pole) || A.pole || [s * 0.3, -0.3, -1], A };
    }
    for (const sd of ['L', 'R']) {
      const tg = targets[sd];
      const need = tg.wrist.distanceTo(W['arm' + sd].p) - ARM * 0.997;
      if (need > 0) clavReach(W, sd, tg.wrist, need);
    }
    for (const [sd] of [['L'], ['R']]) {
      const tg = targets[sd];
      const pole = toV(tg.pole);
      solveArm(W, sd, tg.wrist, tg.qH, tg.A.space === 'root' || tg.A.grip || over.ik['arm' + sd] ? pole : pole.applyQuaternion(chestQ), 0.25);
    }
    // 머리
    let lookT;
    if (over.look) lookT = toRoot(over.look.isObject3D ? over.look.getWorldPosition(V()) : toV(over.look));
    else if (P.lookDir) lookT = W.neck.p.clone().addScaledVector(toV(P.lookDir).normalize(), 5);
    else if (P.look) lookT = toV(P.look);
    else lookT = W.neck.p.clone().add(V(0, 0.2 + (P.lookUp ? Math.tan(P.lookUp * RD) * 6 : 0), 6).applyAxisAngle(Y, (P.hip || 0) * RD * 0.5));
    headLook(W, lookT, P);
    for (const sd of ['L', 'R']) solveLeg(W, sd, feet[sd], P['knee' + sd] || [0, 0, 1]);
    return W;
  }
  // 손가락 뼈 지역 회전
  const _fq = new THREE.Quaternion();
  function fingerQuats(sd, shape, out) {
    const sh = shapeOf(shape);
    const s = sd === 'L' ? 1 : -1;
    const Qb = HANDQ[sd].Qb;
    const QbInv = HANDQ[sd].QbInv;
    const conj = (q) => Qb.clone().multiply(q).multiply(QbInv);
    const curlAx = V(-1, 0, 0);
    FINGER_DEF.forEach((fd, i) => {
      const c = sh.f[i];
      const spread = qAxis(Z, -s * fd.spread * (sh.spread - 1));
      out[fd.n + '1' + sd] = conj(qMul(spread, qAxis(curlAx, c[0])));
      out[fd.n + '2' + sd] = conj(qAxis(curlAx, c[1]));
      out[fd.n + '3' + sd] = conj(qAxis(curlAx, c[2]));
    });
    const td = DIGIT_LOCAL[sd].thumb.dir;
    const flexAx = V().crossVectors(Z, td).normalize();
    const [opp, f1, f2, f3] = sh.thumb;
    out['thumb1' + sd] = conj(qMul(qAxis(Y, s * opp), qAxis(flexAx, f1)));
    out['thumb2' + sd] = conj(qAxis(flexAx, f2));
    out['thumb3' + sd] = conj(qAxis(flexAx, f3));
    void _fq;
  }
  // ----- 적용과 섞기 -----
  const cur = { q: BONE_NAMES.map(() => new THREE.Quaternion()), hips: BIND.hips.clone() };
  let from = null;
  let blendT = 1;
  const BLEND = 0.3;
  let target = null;
  function writeBones(W, P) {
    const t = { q: [], hips: W.hips.p.clone() };
    const fq = {};
    fingerQuats('L', over.hands.L || P.hands.L, fq);
    fingerQuats('R', over.hands.R || P.hands.R, fq);
    for (let i = 0; i < BONE_NAMES.length; i++) {
      const n = BONE_NAMES[i];
      if (n === 'root') t.q.push(new THREE.Quaternion());
      else if (fq[n]) t.q.push(fq[n]);
      else t.q.push(W[PARENT[n]].q.clone().invert().multiply(W[n].q));
    }
    target = t;
    render();
  }
  function render() {
    if (!target) return;
    const e = blendT >= 1 || !from ? 1 : smooth(0, 1, blendT);
    for (let i = 1; i < BONE_NAMES.length; i++) {
      const b = bones[BONE_NAMES[i]];
      if (e >= 1) b.quaternion.copy(target.q[i]);
      else b.quaternion.copy(from.q[i]).slerp(target.q[i], e);
      cur.q[i].copy(b.quaternion);
    }
    if (e >= 1) bones.hips.position.copy(target.hips);
    else bones.hips.position.copy(from.hips).lerp(target.hips, e);
    cur.hips.copy(bones.hips.position);
    for (const n in over.bones) bones[n].quaternion.copy(over.bones[n]);
  }
  let motion = { name: 'idle', opts: {} };
  let clock = 0;
  let lastP = null;
  function solve() {
    const P = motionParams(motion.name, clock, motion.opts, rig);
    lastP = P;
    const W = compose(P);
    writeBones(W, P);
  }
  const sockets = {};
  const api = {
    root, skeleton, skin, bones, rig, spec: F, tier,
    get motion() {
      return motion.name;
    },
    get time() {
      return clock;
    },
    // 이름 자세: MOTIONS 중 하나. t 는 그 움직임의 시각(초), opts 는 { speed, seat, item, dir, bpm, hands } 등.
    pose(name, t, o) {
      if (!MOTIONS.includes(name)) name = 'idle';
      // 이름이나 구조(upper·seat·item·arms)가 바뀔 때만 섞기를 새로 시작합니다. speed·bpm·dir 같은 숫자는 매 프레임 바꿔도 됩니다.
      const kind = (x) => [x.upper || '', x.seat || '', x.item || '', x.arms || ''].join('|');
      const changed = name !== motion.name || kind(o || {}) !== kind(motion.opts);
      if (changed && target) {
        from = { q: cur.q.map((q) => q.clone()), hips: cur.hips.clone() };
        blendT = o && o.instant ? 1 : 0;
      }
      motion = { name, opts: o || {} };
      if (t != null) clock = t;
      solve();
      return api;
    },
    // 뼈 하나를 지역 회전으로 고정(null 이면 풀기). 움직임 위에 매 프레임 덮어씁니다.
    setBone(name, q) {
      if (!bones[name]) return api;
      if (q == null) delete over.bones[name];
      else over.bones[name] = q.isQuaternion ? q.clone() : new THREE.Quaternion().setFromEuler(q);
      render();
      return api;
    },
    // 팔·다리 IK: limb 'armL'|'armR'|'legL'|'legR', target 은 월드 Vector3 또는 Object3D(움직여도 매 프레임 따라감).
    // Object3D 를 주면 손 소켓(hand.L/R)이 그 물체의 위치·방향과 겹치게 손을 돌립니다. null 이면 풀기.
    ik(limb, tgt, pole) {
      if (tgt == null) delete over.ik[limb];
      else over.ik[limb] = { target: tgt.isObject3D ? tgt : toV(tgt), pole: pole ? toV(pole) : null };
      solve();
      return api;
    },
    // 머리가 볼 곳(월드 점 또는 Object3D). null 이면 움직임 기본.
    lookAt(p) {
      over.look = p == null ? null : p.isObject3D ? p : toV(p);
      solve();
      return api;
    },
    // 손 모양: 'grip'|'open'|'fist'|'point'|'relaxed'|'flat'|'pinch' 또는 null(움직임 기본)
    hand(side, shape) {
      const sd = side === 'R' || side === 'right' ? 'R' : 'L';
      if (shape == null) delete over.hands[sd];
      else over.hands[sd] = shape;
      solve();
      return api;
    },
    // 물건 다는 자리: 'hand.L'|'hand.R'(쥔 손 막대 가운데, +Y 엄지 쪽 막대 방향, +Z 손등),
    // 'palm.L'|'palm.R'(손바닥 가운데, +Z 손바닥 밖), 'head'(머리 가운데, +Z 얼굴 앞), 'back'(등, +Z 뒤), 'hip'|'hip.L'|'hip.R'
    socket(name) {
      if (sockets[name]) return sockets[name];
      const o3 = new THREE.Object3D();
      o3.name = 'socket-' + name;
      const m = /^(hand|palm)\.(L|R)$/.exec(name);
      if (m) {
        const so = SOCK[m[1] + m[2]];
        o3.position.copy(so.p);
        o3.quaternion.copy(so.q);
        bones['hand' + m[2]].add(o3);
      } else if (name === 'head') {
        o3.position.copy(rig.HC).sub(BIND.head);
        bones.head.add(o3);
      } else if (name === 'back') {
        o3.position.copy(rig.xf('chest', V(0, 1.33, -0.118))).sub(BIND.chest);
        o3.quaternion.setFromAxisAngle(Y, Math.PI);
        bones.chest.add(o3);
      } else if (name === 'hip' || name === 'hip.R' || name === 'hip.L') {
        const s = name === 'hip.L' ? 1 : -1;
        o3.position.copy(rig.xf('hips', V(s * 0.175, 0.94, 0.0))).sub(BIND.hips);
        o3.quaternion.setFromAxisAngle(Y, (s * Math.PI) / 2);
        bones.hips.add(o3);
      } else return null;
      sockets[name] = o3;
      return o3;
    },
    // dt 초만큼 진행(움직임 시각·섞기). 매 프레임 부르세요.
    update(dt = 0) {
      clock += dt;
      if (blendT < 1) blendT = Math.min(1, blendT + dt / BLEND);
      solve();
    },
    // 지금 자세의 매개변수(시험·디버그용)
    get params() {
      return lastP;
    },
    measure() {
      if (rigOnly) return { triangles: 0, vertices: 0, materials: 0, bones: BONE_NAMES.length, groups: 0 };
      const idx = geo.index.count / 3;
      return { triangles: idx, vertices: geo.attributes.position.count, materials: materials.length, bones: BONE_NAMES.length, groups: geo.groups.length };
    },
    dispose() {
      geo?.dispose();
      matKeys.forEach(releaseMat);
      if (blob) {
        releaseMat('blob');
        blob.removeFromParent();
      }
      for (const k2 in sockets) sockets[k2].removeFromParent();
      skeleton.dispose();
      root.removeFromParent();
      api.disposed = true;
    }
  };
  api.pose(opts.pose || 'idle', 0, opts.poseOpts);
  return api;
}
let BLOB_GEO = null;
function blobGeo() {
  if (!BLOB_GEO) BLOB_GEO = new THREE.PlaneGeometry(1.1, 0.9).rotateX(-Math.PI / 2);
  return BLOB_GEO;
}
// 공유 텍스처·재질을 모두 버립니다(게임을 완전히 떠날 때). 살아 있는 사람이 있으면 다시 만들어집니다.
export function disposeShared() {
  for (const [, e] of MATS) e.mat.dispose();
  MATS.clear();
  for (const k in TEX) {
    TEX[k].dispose();
    delete TEX[k];
  }
  if (BLOB_GEO) {
    BLOB_GEO.dispose();
    BLOB_GEO = null;
  }
}
export function sharedStats() {
  return { materials: [...MATS.entries()].map(([k, e]) => [k, e.n]), textures: Object.keys(TEX) };
}

// ---------- 관중 ----------
// 먼 단계 사람을 몇 가지 옷·자세로 만들어 CPU 에서 한 번 구워(뼈 없이) 인스턴스로 깝니다.
// 꼭짓점마다 '구역'(피부·윗옷·아래옷·머리·신발·포인트·흰색)을 적어 두고, 사람마다 색은 인스턴스 속성으로 줍니다.
// 흔들기·환호 튀기는 정점 셰이더에서(시간 uniform 하나).
const ZONE = {
  skin: 0, face: 0, nail: 0,
  top: 1, topIn: 1, topBand: 1, collar: 1, trim: 1, apron: 1, apronIn: 1,
  pants: 2, pantsIn: 2, skirt: 2, skirtIn: 2, belt: 2, tights: 2,
  hair: 3, brow: 3, lash: 3,
  shoe: 4, sole: 4, shoeTrim: 4, metal: 4, zip: 4, visor: 4, helmetIn: 4,
  accent: 5, cap: 5, capUnder: 5, helmet: 5, tie: 5, decal: 5,
  inner: 6, sock: 6, lace: 6, button: 6, glove: 6, eye: 6
};
function bakeVariant(spec) {
  const h = makeHuman({ ...spec, tier: 'far', shadowBlob: false });
  // 구역을 색 r 에 담아 다시 만듭니다
  const F = h.spec;
  const B = buildGeometry(F, h.rig);
  const look = {};
  let id = 0;
  for (const k in ZONE) look[k] = { cls: 'body', color: new THREE.Color().setRGB((ZONE[k] + 0.5) / 10, 0, 0, THREE.LinearSRGBColorSpace), id: id++ };
  look._default = { cls: 'body', color: new THREE.Color().setRGB(0.05, 0, 0, THREE.LinearSRGBColorSpace), id: id++ };
  const { geo } = B.build(look, ['body']);
  h.pose(spec.pose || 'idle', spec.t ?? 0.4, { ...(spec.poseOpts || {}), instant: true });
  h.root.updateMatrixWorld(true);
  h.skeleton.update();
  const bm = h.skeleton.boneMatrices;
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const si = geo.attributes.skinIndex;
  const sw = geo.attributes.skinWeight;
  const col = geo.attributes.color;
  const n = pos.count;
  const P = new Float32Array(n * 3);
  const N = new Float32Array(n * 3);
  const Zn = new Float32Array(n);
  const m = new THREE.Matrix4();
  const acc = new THREE.Matrix4();
  const v = V();
  const nn = V();
  const nm = new THREE.Matrix3();
  for (let i = 0; i < n; i++) {
    acc.elements.fill(0);
    for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(i, k);
      if (w <= 0) continue;
      m.fromArray(bm, si.getComponent(i, k) * 16);
      for (let e = 0; e < 16; e++) acc.elements[e] += m.elements[e] * w;
    }
    v.fromBufferAttribute(pos, i).applyMatrix4(acc);
    nm.getNormalMatrix(acc);
    nn.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
    P.set([v.x, v.y, v.z], i * 3);
    N.set([nn.x, nn.y, nn.z], i * 3);
    Zn[i] = Math.floor(col.getX(i) * 10);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  out.setAttribute('zone', new THREE.BufferAttribute(Zn, 1));
  out.setIndex(geo.index.clone());
  out.computeBoundingSphere();
  geo.dispose();
  h.dispose();
  return out;
}
const CROWD_POSES = {
  seated: [['sit', { arms: 'knees' }, 1.1], ['cheer-sit', {}, 0.6], ['clap-sit', {}, 0.3]],
  standing: [['idle', {}, 0.8], ['cheer', {}, 0.6], ['clap', {}, 0.3]]
};
const CROWD_OUTFITS = [
  { top: 'tshirt', hair: 'short' },
  { top: 'hoodie', hair: 'long' },
  { top: 'jersey', hair: 'short', headwear: 'cap' },
  { top: 'polo', hair: 'ponytail' }
];
// 앉은 환호·박수: 다리는 앉기, 팔은 환호·박수
function crowdSpec(kind, outfit, seated, seed) {
  const sitArms = kind === 'cheer-sit' ? 'cheer' : kind === 'clap-sit' ? 'clap' : null;
  return {
    seed,
    build: { age: 'adult', height: 1.74 },
    hair: { style: outfit.hair, color: '#2b1d14' },
    outfit: { top: outfit.top, bottom: 'trousers', headwear: outfit.headwear || null, shoes: 'sneakers' },
    pose: seated ? 'sit' : kind,
    poseOpts: seated ? { upper: sitArms } : {},
    t: 0.37
  };
}
const CROWD_CACHE = new Map();
export function makeCrowd(opts = {}) {
  const r = rng(opts.seed ?? 7);
  const seated = opts.seated !== false;
  const positions = opts.positions || [];
  const count = opts.count ?? positions.length;
  const colours = (opts.colours || opts.colors || TOP_COLORS).map((c) => new THREE.Color(c));
  const nVar = Math.max(1, Math.min(opts.variants || 6, 12));
  const poses = CROWD_POSES[seated ? 'seated' : 'standing'];
  // 바리에이션(옷 × 자세)
  const varSpecs = [];
  for (let i = 0; i < nVar; i++) {
    const pz = poses[i % poses.length];
    const ou = CROWD_OUTFITS[i % CROWD_OUTFITS.length];
    varSpecs.push({ pose: pz, outfit: ou });
  }
  const geos = varSpecs.map((vs, i) => {
    const key = (seated ? 's' : 'p') + ':' + vs.pose[0] + ':' + vs.outfit.top + vs.outfit.hair + (vs.outfit.headwear || '');
    if (!CROWD_CACHE.has(key)) CROWD_CACHE.set(key, { geo: bakeVariant(crowdSpec(vs.pose[0], vs.outfit, seated, 11 + i)), n: 0 });
    const e = CROWD_CACHE.get(key);
    e.n++;
    return { key, geo: e.geo, bounce: vs.pose[0].includes('cheer') ? 1 : vs.pose[0].includes('clap') ? 0.4 : 0 };
  });
  // 사람마다 바리에이션 고르기
  const buckets = geos.map(() => []);
  const P = (i) => {
    const p = positions[i];
    if (!p) return { x: (i % 20) * 0.6, y: 0, z: Math.floor(i / 20) * 0.8, yaw: 0 };
    return { x: p.x ?? p[0], y: p.y ?? p[1] ?? 0, z: p.z ?? p[2], yaw: p.yaw ?? opts.yaw ?? 0 };
  };
  for (let i = 0; i < count; i++) {
    const vi = Math.floor(r() * geos.length) % geos.length;
    buckets[vi].push(i);
  }
  const uTime = { value: 0 };
  const mat = acquireMat('crowd', () => {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.85 });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = CROWD_TIME;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
attribute float zone; attribute vec3 aTop; attribute vec3 aBottom; attribute vec3 aSkin; attribute vec3 aHair; attribute vec3 aAccent; attribute vec2 aPhase;
uniform float uTime; varying vec3 vCrowd;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
  float cph = aPhase.x * 6.2831 + uTime * (0.9 + aPhase.x * 0.5);
  float hgt = max(transformed.y - 0.45, 0.0);
  transformed.x += sin(cph) * 0.018 * hgt;
  transformed.z += cos(cph * 0.7) * 0.01 * hgt;
  transformed.y += aPhase.y * max(0.0, sin(uTime * 5.2 + aPhase.x * 6.2831)) * 0.05 * smoothstep(0.3, 1.2, transformed.y);
  vCrowd = zone < 0.5 ? aSkin : zone < 1.5 ? aTop : zone < 2.5 ? aBottom : zone < 3.5 ? aHair : zone < 4.5 ? vec3(0.06) : zone < 5.5 ? aAccent : vec3(0.85);`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vCrowd;')
        .replace('#include <color_fragment>', 'diffuseColor.rgb *= vCrowd;');
    };
    m.customProgramCacheKey = () => 'human-crowd';
    return m;
  });
  const group = new THREE.Group();
  group.name = 'crowd';
  const meshes = [];
  const dummy = new THREE.Object3D();
  const skinC = SKIN_TONES.map((c) => new THREE.Color(c));
  const hairC = HAIR_COLORS.map((c) => new THREE.Color(c));
  const botC = BOTTOM_COLORS.map((c) => new THREE.Color(c));
  geos.forEach((g, vi) => {
    const ids = buckets[vi];
    if (!ids.length) return;
    const geo = g.geo.clone();
    const n = ids.length;
    const A = (k) => new Float32Array(n * k);
    const aTop = A(3), aBottom = A(3), aSkin = A(3), aHair = A(3), aAccent = A(3), aPhase = A(2);
    const im = new THREE.InstancedMesh(geo, mat, n);
    ids.forEach((id, j) => {
      const p = P(id);
      const sc = 0.93 + r() * 0.14;
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.yaw + (r() - 0.5) * 0.3, 0);
      dummy.scale.set(sc * (0.95 + r() * 0.1), sc, sc);
      dummy.updateMatrix();
      im.setMatrixAt(j, dummy.matrix);
      colours[Math.floor(r() * colours.length) % colours.length].toArray(aTop, j * 3);
      botC[Math.floor(r() * botC.length) % botC.length].toArray(aBottom, j * 3);
      skinC[Math.floor(r() * skinC.length) % skinC.length].toArray(aSkin, j * 3);
      hairC[Math.floor(r() * hairC.length) % hairC.length].toArray(aHair, j * 3);
      colours[Math.floor(r() * colours.length) % colours.length].toArray(aAccent, j * 3);
      aPhase[j * 2] = r();
      aPhase[j * 2 + 1] = g.bounce * (0.5 + r() * 0.5);
    });
    for (const [name, arr, k] of [['aTop', aTop, 3], ['aBottom', aBottom, 3], ['aSkin', aSkin, 3], ['aHair', aHair, 3], ['aAccent', aAccent, 3], ['aPhase', aPhase, 2]]) geo.setAttribute(name, new THREE.InstancedBufferAttribute(arr, k));
    im.instanceMatrix.needsUpdate = true;
    im.castShadow = false;
    im.receiveShadow = false;
    im.frustumCulled = false;
    im.name = 'crowd-' + vi;
    group.add(im);
    meshes.push(im);
  });
  const tris = meshes.reduce((s, m) => s + (m.geometry.index.count / 3) * m.count, 0);
  return {
    root: group,
    meshes,
    count,
    triangles: tris,
    // 시간(초)을 주면 흔들기를 그 시각으로. 모든 관중이 같은 시계(CROWD_TIME)를 씁니다.
    update(dt = 0) {
      CROWD_TIME.value += dt;
      uTime.value = CROWD_TIME.value;
    },
    dispose() {
      meshes.forEach((m) => {
        m.geometry.dispose();
        m.dispose && m.dispose();
      });
      releaseMat('crowd');
      geos.forEach((g) => {
        const e = CROWD_CACHE.get(g.key);
        if (e && --e.n <= 0) {
          e.geo.dispose();
          CROWD_CACHE.delete(g.key);
        }
      });
      group.removeFromParent();
    }
  };
}
const CROWD_TIME = { value: 0 };
