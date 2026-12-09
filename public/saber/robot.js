// 로봇 검객(로봇 검투 모드의 상대)과 공격 예고 빛 줄.
// 몸: 아이보리 장갑판 + 건메탈 골격 + 크롬 관절 + 적 색(마젠타) 빛(눈 띠·가슴 코어·팔다리 줄), 두 손으로 광선검을 쥡니다.
// 뼈대: 골반 → 허리 → 가슴 → 목 → 머리. 팔다리는 두 마디 IK 로 손(칼자루)과 발(바닥)에 맞춥니다.
// 자세(pose) = 골반 위치·회전, 허리·가슴·머리 회전, 칼자루 위치·칼날 방향, 두 발 위치. 모두 로봇 기준 좌표이고
// 로봇은 +Z(선수 쪽)를 봅니다. 로봇 오른손 쪽 = -X = 선수가 보기에 왼쪽입니다.
// 칼날·칼자루·잔상은 models.js 의 광선검을 그대로 쓰고 색만 적 색으로 바꿉니다(세계 좌표로 그림).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeHilt, makeBlade, makeTrail, smoothProfile, hdr, tex, canvas, pixels, fbm, vnoise, hash2, glowTex, brushedTex, normalFromCanvas, HILT, BLADE_LEN, ENEMY } from './models.js';

export const R_HILT = 1.3; // 로봇 손이 커서 칼자루도 크게
export const R_BLADE = BLADE_LEN * 1.08;
export const ROBOT_Z = -1.75; // 스테이션 원점에서 로봇이 서는 곳(선수 앞)
const L_UP = 0.3;
const L_FORE = 0.29;
const L_THIGH = 0.45;
const L_SHIN = 0.45;
const ANKLE_H = 0.085;
const SPINE_Y = 0.1;
const CHEST_Y = 0.2;
const NECK_Y = 0.335;
const HEAD_Y = 0.1;
const SHOULDER = [0.235, 0.27, 0]; // 가슴 기준(x 는 ±)
const HIP = [0.1, -0.06, 0]; // 골반 기준(x 는 ±)
const HAND_R = 0.028 * R_HILT; // 칼자루 원점에서 오른손(위 손)까지(칼날 방향)
const HAND_L = -0.078 * R_HILT; // 왼손(아래 손)

// ================================================================
// 지오메트리 도구
// ================================================================
const _e = new THREE.Euler();
const _mm = new THREE.Matrix4();
function place(g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  if (rx || ry || rz) g.applyMatrix4(_mm.makeRotationFromEuler(_e.set(rx, ry, rz, 'YXZ')));
  g.translate(x, y, z);
  return g;
}
function rb(w, h, d, r, x, y, z, rx, ry, rz) {
  const rr = Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4);
  // 모서리 마디 수는 크기에 맞춰(큰 판만 매끈하게, 작은 조각은 깎은 모서리로 충분)
  return place(new RoundedBoxGeometry(w, h, d, rr > 0.018 ? 3 : rr > 0.008 ? 2 : 1, rr), x, y, z, rx, ry, rz);
}
function cyl(rt, rbm, h, seg, x, y, z, rx, ry, rz) {
  return place(new THREE.CylinderGeometry(rt, rbm, h, seg), x, y, z, rx, ry, rz);
}
function sph(r, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, ws = 24, hs = 14) {
  const g = new THREE.SphereGeometry(r, ws, hs);
  g.scale(sx, sy, sz);
  g.translate(x, y, z);
  return g;
}
function lathe(pts, seg = 32, steps = 3) {
  return new THREE.LatheGeometry(smoothProfile(pts, steps), seg);
}
function extrude(points, depth, bevel = 0.01) {
  const s = new THREE.Shape();
  points.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 12 });
  g.translate(0, 0, -depth / 2);
  return g;
}
function torus(r, t, rs, ts, arc = Math.PI * 2) {
  return new THREE.TorusGeometry(r, t, rs, ts, arc);
}
// 무늬 좌표(uv) 다듬기. 장갑 무늬는 "면 하나 = 판 하나"(가장자리 홈 + 모서리 나사)라서 uv 0~1 이 판 한 장입니다.
// 둥근 상자는 면마다 0~1 이라 그대로 두고, 회전체는 둘레를 n 장으로 나누고, 압출판은 크기에 맞춰 0~1 로 폅니다.
function uvRep(g, su = 1, sv = 1) {
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  return g;
}
function uvFit(g) {
  const uv = g.attributes.uv;
  let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
  for (let i = 0; i < uv.count; i++) {
    u0 = Math.min(u0, uv.getX(i)); u1 = Math.max(u1, uv.getX(i));
    v0 = Math.min(v0, uv.getY(i)); v1 = Math.max(v1, uv.getY(i));
  }
  const du = Math.max(1e-6, u1 - u0), dv = Math.max(1e-6, v1 - v0);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) - u0) / du, (uv.getY(i) - v0) / dv);
  return g;
}
// 조각마다 색을 조금씩 다르게(같은 흰 장갑이라도 판마다 톤이 다름). 합칠 때 정점 색으로 들어갑니다.
function tint(g, k) {
  g.userData.tint = k;
  return g;
}
// 재질별로 모아 하나로 합칩니다(그리기 호출 줄이기). 색인 있는 것·없는 것이 섞여 있어 모두 색인 없이 맞춥니다.
// 정점 색: 조각 톤 × 아래를 향한 면은 조금 어둡게(틈새에 빛이 덜 드는 느낌).
let tintSeed = 1;
function merge(list) {
  const flat = list.map((g) => {
    const k = g.userData.tint ?? 0.94 + hash2(tintSeed++, 3, 11) * 0.1;
    const n = g.index ? g.toNonIndexed() : g;
    for (const a of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(a)) n.deleteAttribute(a);
    if (!n.attributes.uv) n.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n.attributes.position.count * 2), 2));
    const nr = n.attributes.normal;
    const col = new Float32Array(nr.count * 3);
    for (let i = 0; i < nr.count; i++) {
      const ao = 0.8 + 0.2 * (0.5 + 0.5 * nr.getY(i));
      col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = k * ao;
    }
    n.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    n.clearGroups();
    return n;
  });
  const m = mergeGeometries(flat, false);
  m.computeBoundingSphere();
  return m;
}
// 같은 재질로 합칠 목록 이름(부위 정의에서 뜻을 나눠 적은 것)
const ALIAS = { frame2: 'frame', dark2: 'dark' };
function part(spec) {
  // 나사처럼 다른 재질로 보낼 조각은 userData.to 를 따릅니다.
  const lists = {};
  for (const [k, list] of Object.entries(spec)) for (const g of list) (lists[g.userData.to || ALIAS[k] || k] ||= []).push(g);
  const out = {};
  for (const [k, list] of Object.entries(lists)) if (list.length) out[k] = merge(list);
  return out;
}
// 나사 머리(+Z 로 나온 납작한 원기둥) 여럿. pts: [[x, y, z, rx, ry]]
function bolts(pts, r = 0.0055, h = 0.004) {
  return pts.map(([x, y, z, rx = 0, ry = 0]) => {
    const g = new THREE.CylinderGeometry(r, r * 1.05, h, 10);
    g.rotateX(Math.PI / 2);
    g.userData.to = 'armor';
    g.userData.tint = 0.8;
    return place(g, x, y, z, rx, ry);
  });
}
// 축(Y) 둘레 나사 고리: 반지름 R, 높이 y, n 개(바깥을 향함)
function boltRing(n, R, y, r = 0.005, a0 = 0) {
  const out = [];
  for (let k = 0; k < n; k++) {
    const a = a0 + (k / n) * Math.PI * 2;
    const g = new THREE.CylinderGeometry(r, r, 0.006, 8);
    g.rotateZ(Math.PI / 2);
    g.rotateY(-a);
    g.translate(Math.cos(a) * R, y, Math.sin(a) * R);
    out.push(g);
  }
  return out;
}
// 유압 실린더: a → b (몸통 길이 비율 k), 몸통은 frame, 막대는 chrome 로 돌려줍니다.
function piston(a, b, r = 0.012, k = 0.55) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const d = B.clone().sub(A);
  const L = d.length();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
  const seg = (rad, y0, y1, s = 10) => {
    const g = new THREE.CylinderGeometry(rad, rad, y1 - y0, s);
    g.translate(0, (y0 + y1) / 2, 0);
    g.applyQuaternion(q);
    g.translate(A.x, A.y, A.z);
    return g;
  };
  const eye = (y) => {
    const g = new THREE.SphereGeometry(r * 1.25, 8, 6);
    g.translate(0, y, 0);
    g.applyQuaternion(q);
    g.translate(A.x, A.y, A.z);
    return g;
  };
  return {
    body: [seg(r, 0, L * k), seg(r * 1.18, L * k - 0.008, L * k), seg(r * 1.18, 0, 0.01), eye(0)],
    rod: [seg(r * 0.55, L * k, L, 8), eye(L)]
  };
}
// 관 다발(케이블): 점들을 지나는 매끈한 관
function tube(pts, r = 0.006, seg = 16) {
  const c = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
  return new THREE.TubeGeometry(c, seg, r, 6, false);
}

// ================================================================
// 부위별 지오메트리(로봇마다 같은 것을 나눠 씁니다)
// ================================================================
let geoCache = null;
function robotGeometries() {
  if (geoCache) return geoCache;
  const P = Math.PI;

  // ---------- 골반 ----------
  const skirtF = uvFit(extrude([[-0.115, 0.045], [0.115, 0.045], [0.08, -0.13], [-0.08, -0.13]], 0.022, 0.008));
  const skirtB = uvFit(extrude([[-0.11, 0.045], [0.11, 0.045], [0.085, -0.12], [-0.085, -0.12]], 0.022, 0.008));
  const skirtS = () => uvFit(extrude([[-0.06, 0.045], [0.06, 0.045], [0.048, -0.12], [-0.048, -0.12]], 0.02, 0.007));
  const ring = torus(0.1, 0.013, 10, 44);
  ring.rotateX(P / 2);
  ring.scale(1.25, 1, 0.86);
  ring.translate(0, 0.085, 0);
  // 앞치마 판 나사(판이 -0.22 기울어 있어 z 가 아래로 갈수록 앞으로 나옴)
  const skirtBolts = bolts([[-0.085, 0.02, 0.122, -0.22], [0.085, 0.02, 0.122, -0.22], [-0.06, -0.1, 0.149, -0.22], [0.06, -0.1, 0.149, -0.22]], 0.006);
  // 엉덩이 관절 축(좌우로 뻗은 원통) + 덮개
  const hipAx = (s) => [cyl(0.045, 0.045, 0.05, 24, s * 0.118, -0.06, 0, 0, 0, P / 2)];
  const pelvis = part({
    frame: [rb(0.27, 0.13, 0.18, 0.04, 0, 0, 0), ...hipAx(1), ...hipAx(-1), rb(0.1, 0.03, 0.03, 0.01, 0, 0.032, 0.094)],
    chrome: [ring, ...skirtBolts, ...bolts([[-0.035, 0.032, 0.11], [0.035, 0.032, 0.11]], 0.005)],
    armor: [place(skirtF, 0, -0.02, 0.105, -0.22), place(skirtB, 0, -0.02, -0.1, 0.22, P), place(skirtS(), 0.148, -0.02, 0, -0.2, P / 2), place(skirtS(), -0.148, -0.02, 0, -0.2, -P / 2)],
    dark: [rb(0.09, 0.09, 0.1, 0.03, 0, -0.07, 0), rb(0.28, 0.022, 0.19, 0.008, 0, 0.055, 0)],
    glow: [rb(0.1, 0.012, 0.01, 0.004, 0, 0.032, 0.091), ...[-1, 1].flatMap((s) => [0, 1, 2].map((k) => rb(0.012, 0.012, 0.006, 0.003, s * (0.1 + k * 0.022), 0.055, 0.096)))]
  });

  // ---------- 허리(배 장갑 세 겹 + 뒤쪽 주름관·케이블) ----------
  const bellows = [];
  for (let k = 0; k < 6; k++) {
    const t = torus(0.079 - Math.abs(k - 2.5) * 0.002, 0.009, 6, 20);
    t.rotateX(P / 2);
    t.translate(0, -0.03 + k * 0.03, -0.012);
    bellows.push(t);
  }
  const spine = part({
    dark: [cyl(0.072, 0.076, 0.2, 20, 0, 0.05, -0.01), ...bellows,
      tube([[0.045, -0.06, -0.075], [0.05, 0.05, -0.098], [0.042, 0.17, -0.09]], 0.008, 12), tube([[-0.045, -0.06, -0.075], [-0.05, 0.05, -0.098], [-0.042, 0.17, -0.09]], 0.008, 12)],
    armor: [rb(0.2, 0.05, 0.15, 0.022, 0, -0.005, 0.02), rb(0.215, 0.05, 0.158, 0.022, 0, 0.05, 0.022), rb(0.232, 0.05, 0.166, 0.022, 0, 0.105, 0.024)],
    chrome: [cyl(0.009, 0.009, 0.16, 8, 0.118, 0.05, -0.03, 0, 0, 0.12), cyl(0.009, 0.009, 0.16, 8, -0.118, 0.05, -0.03, 0, 0, -0.12),
      ...bolts([[-0.085, 0.105, 0.108], [0.085, 0.105, 0.108], [-0.08, 0.05, 0.102], [0.08, 0.05, 0.102]], 0.0045)],
    dark2: [rb(0.12, 0.012, 0.03, 0.005, 0, 0.0225, 0.09), rb(0.13, 0.012, 0.03, 0.005, 0, 0.0775, 0.094)]
  });

  // ---------- 가슴 ----------
  const body = uvFit(extrude([[-0.19, -0.05], [-0.235, 0.1], [-0.215, 0.26], [-0.11, 0.315], [0.11, 0.315], [0.215, 0.26], [0.235, 0.1], [0.19, -0.05], [0.1, -0.085], [-0.1, -0.085]], 0.2, 0.025));
  const pecR = uvFit(extrude([[0.02, 0.035], [0.165, 0.045], [0.195, 0.2], [0.105, 0.272], [0.02, 0.255]], 0.02, 0.008));
  const pecL = uvFit(extrude([[-0.02, 0.035], [-0.02, 0.255], [-0.105, 0.272], [-0.195, 0.2], [-0.165, 0.045]], 0.02, 0.008));
  const coreRing = torus(0.052, 0.011, 12, 40);
  coreRing.translate(0, 0.14, 0.152);
  const coreCup = cyl(0.046, 0.046, 0.02, 32, 0, 0.14, 0.142, P / 2);
  const coreDisc = new THREE.CircleGeometry(0.037, 32);
  coreDisc.translate(0, 0.14, 0.154);
  const coreLens = sph(0.022, 0, 0.14, 0.152, 1, 1, 0.5, 20, 10);
  // 코어 둘레 나사 8개(코어 고리 바깥)
  const coreBolts = [];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * P * 2 + P / 8;
    coreBolts.push(...bolts([[Math.cos(a) * 0.075, 0.14 + Math.sin(a) * 0.075, 0.152]], 0.005, 0.005));
  }
  const pauldron = (s, sc = 1, dy = 0) => {
    const g = new THREE.SphereGeometry(0.1, 30, 14, 0, P * 2, 0, P * 0.5);
    uvRep(g, 4, 1);
    g.scale(1.12 * sc, 0.78 * sc, 1.06 * sc);
    return place(g, s * 0.258, 0.3 + dy, 0, 0, 0, -s * 0.42);
  };
  const pauldronBase = (s) => {
    const g = new THREE.CircleGeometry(0.1, 30);
    g.rotateX(P / 2);
    g.scale(1.12, 1, 1.06);
    return place(g, s * 0.258, 0.3, 0, 0, 0, -s * 0.42);
  };
  const pauldronRim = (s) => {
    const g = torus(0.1, 0.009, 6, 36);
    g.rotateX(P / 2);
    g.scale(1.12, 1, 1.06);
    return place(g, s * 0.258, 0.3, 0, 0, 0, -s * 0.42);
  };
  // 어깨 덮개 위 나사 고리(덮개 기울기에 맞춤)
  const pauldronBolts = (s) => {
    const out = [];
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * P * 2;
      const g = sph(0.0065, Math.cos(a) * 0.098, 0.022, Math.sin(a) * 0.092, 1, 0.6, 1, 8, 6);
      out.push(place(g, s * 0.258, 0.3, 0, 0, 0, -s * 0.42));
    }
    return out;
  };
  const exhaust = (s) => cyl(0.026, 0.034, 0.06, 16, s * 0.075, -0.005, -0.2);
  const exhaustGlow = (s) => {
    const g = new THREE.CircleGeometry(0.022, 20);
    g.rotateX(P / 2);
    g.translate(s * 0.075, -0.037, -0.2);
    return g;
  };
  // 등 방열판(세로 지느러미 7장)
  const fins = [];
  for (let k = 0; k < 7; k++) fins.push(rb(0.012, 0.17, 0.045, 0.004, -0.09 + k * 0.03, 0.15, -0.222));
  // 어깨 관절 축
  const shAx = (s) => cyl(0.052, 0.052, 0.07, 24, s * 0.205, 0.27, 0, 0, 0, P / 2);
  const chest = part({
    armor: [body, place(pecR, 0, 0, 0.137, -0.08), place(pecL, 0, 0, 0.137, -0.08), pauldron(1), pauldron(-1), pauldron(1, 0.9, -0.035), pauldron(-1, 0.9, -0.035),
      rb(0.17, 0.045, 0.035, 0.014, 0, 0.012, 0.128, 0.15)],
    chrome: [coreRing, exhaust(1), exhaust(-1), ...coreBolts, ...pauldronBolts(1), ...pauldronBolts(-1),
      ...[-1, 1].flatMap((sx) => [0, 1, 2].map((k) => rb(0.04, 0.008, 0.01, 0.003, sx * 0.176, 0.04 + k * 0.035, 0.136, 0, -sx * 0.35))),
      ...bolts([[-0.04, 0.06, 0.152], [0.04, 0.06, 0.152], [-0.17, 0.07, 0.152], [0.17, 0.07, 0.152], [-0.175, 0.19, 0.142], [0.175, 0.19, 0.142], [-0.1, 0.245, 0.137], [0.1, 0.245, 0.137]].map(([x, y, z]) => [x, y, z, -0.08]), 0.0055)],
    dark: [coreCup, rb(0.26, 0.24, 0.1, 0.03, 0, 0.13, -0.155), sph(0.058, 0.235, 0.27, 0), sph(0.058, -0.235, 0.27, 0), pauldronBase(1), pauldronBase(-1),
      rb(0.2, 0.19, 0.012, 0.005, 0, 0.15, -0.205)],
    // 가슴 위 띠의 환기 홈(양옆 4줄씩)
    dark2: [-1, 1].flatMap((sx) => [0, 1, 2, 3].map((k) => rb(0.07, 0.007, 0.008, 0.003, sx * 0.15, 0.272 + k * 0.011, 0.123))),
    frame: [rb(0.22, 0.05, 0.15, 0.02, 0, 0.318, -0.005), rb(0.05, 0.2, 0.05, 0.015, 0.14, 0.13, -0.2), rb(0.05, 0.2, 0.05, 0.015, -0.14, 0.13, -0.2),
      rb(0.05, 0.1, 0.026, 0.01, 0, 0.258, 0.146, -0.12), rb(0.045, 0.11, 0.024, 0.008, 0.172, 0.075, 0.122, 0, -0.35), rb(0.045, 0.11, 0.024, 0.008, -0.172, 0.075, 0.122, 0, 0.35),
      ...fins, shAx(1), shAx(-1), place(torus(0.062, 0.014, 10, 32), 0, 0.33, -0.005, P / 2)],
    stripe: [pauldronRim(1), pauldronRim(-1), rb(0.012, 0.16, 0.008, 0.004, 0.072, 0.2, 0.156, -0.08, 0, 0.5), rb(0.012, 0.16, 0.008, 0.004, -0.072, 0.2, 0.156, -0.08, 0, -0.5)],
    core: [coreDisc, coreLens],
    glow: [rb(0.008, 0.13, 0.012, 0.003, 0.212, 0.12, 0.118), rb(0.008, 0.13, 0.012, 0.003, -0.212, 0.12, 0.118), exhaustGlow(1), exhaustGlow(-1),
      ...[0, 1, 2, 3].map((k) => rb(0.16, 0.006, 0.006, 0.002, 0, 0.09 + k * 0.035, -0.2125))]
  });
  // 가슴 표지(번호·경고 줄무늬): 판 위에 살짝 띄운 얇은 판
  const decalChest = (() => {
    const a = new THREE.PlaneGeometry(0.072, 0.072);
    uvRep(a, 0.5, 1);
    place(a, 0.128, 0.098, 0.155 - 0.08 * 0.098 + 0.0015, -0.08);
    const b = new THREE.PlaneGeometry(0.064, 0.064);
    const uv = b.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, 0.5 + uv.getX(i) * 0.5);
    place(b, -0.122, 0.1, 0.155 - 0.08 * 0.1 + 0.0015, -0.08);
    return mergeGeometries([a, b]);
  })();

  // ---------- 목 ----------
  const neck = part({
    chrome: [cyl(0.036, 0.042, 0.1, 16, 0, 0.03, 0)],
    dark: [cyl(0.01, 0.01, 0.11, 6, 0.032, 0.03, -0.026), cyl(0.01, 0.01, 0.11, 6, -0.032, 0.03, -0.026),
      ...[0, 1, 2].map((k) => place(torus(0.043, 0.006, 6, 24), 0, 0.0 + k * 0.03, 0, P / 2))]
  });

  // ---------- 머리 ----------
  const helmet = new THREE.SphereGeometry(0.122, 36, 18, P / 2 + 0.78, P * 2 - 1.56, 0, P * 0.62);
  uvRep(helmet, 3, 1);
  helmet.scale(1, 1.05, 1.08);
  helmet.translate(0, 0.015, -0.004);
  const visor = new THREE.SphereGeometry(0.113, 34, 8, P / 2 - 0.98, 1.96, P * 0.34, P * 0.24);
  visor.scale(1, 1.02, 1.1);
  const slit = new THREE.SphereGeometry(0.1145, 34, 2, P / 2 - 0.74, 1.48, P * 0.445, P * 0.05);
  slit.scale(1, 1.02, 1.1);
  const jaw = new THREE.SphereGeometry(0.116, 26, 6, P / 2 - 0.82, 1.64, P * 0.58, P * 0.2);
  jaw.scale(0.95, 1, 1.07);
  // 얼굴창 위아래 테(크롬)
  const bezel = (t0, dt) => {
    const g = new THREE.SphereGeometry(0.1165, 34, 2, P / 2 - 0.98, 1.96, t0, dt);
    g.scale(1, 1.02, 1.1);
    return g;
  };
  const crest = uvFit(extrude([[0.07, 0.0], [-0.1, 0.0], [-0.14, 0.032], [-0.02, 0.045], [0.05, 0.018]], 0.016, 0.005));
  const antTip = new THREE.Vector3(0, 0.07, 0).applyEuler(new THREE.Euler(-0.55, 0, -0.32, 'YXZ')).add(new THREE.Vector3(0.08, 0.075, -0.05));
  const earGlow = (s) => {
    const g = torus(0.025, 0.004, 6, 24);
    g.rotateY(P / 2);
    g.translate(s * 0.138, 0, -0.006);
    return g;
  };
  // 볼 환기구: 턱 양옆의 가는 홈 3줄
  const cheek = (s) => [0, 1, 2].map((k) => rb(0.006, 0.034 - k * 0.006, 0.012, 0.002, s * (0.093 - k * 0.003), -0.045 - k * 0.0, 0.05 + k * 0.016, 0, s * 0.75));
  const head = part({
    frame: [sph(0.104, 0, 0.005, 0, 0.95, 1.05, 1.0, 28, 16), rb(0.05, 0.06, 0.07, 0.012, 0, -0.01, -0.105)],
    armor: [helmet, jaw, place(crest, 0, 0.122, 0, 0, -P / 2), tint(rb(0.016, 0.07, 0.05, 0.006, 0, 0.06, -0.12, 0.5), 0.9)],
    visor: [visor],
    eye: [slit],
    chrome: [cyl(0.038, 0.038, 0.034, 22, 0.12, 0, -0.006, 0, 0, P / 2), cyl(0.038, 0.038, 0.034, 22, -0.12, 0, -0.006, 0, 0, P / 2),
      place(new THREE.CylinderGeometry(0.004, 0.006, 0.14, 6), 0.08, 0.075, -0.05, -0.55, 0, -0.32), bezel(P * 0.335, P * 0.012), bezel(P * 0.575, P * 0.012)],
    frame2: [...cheek(1), ...cheek(-1)],
    glow: [earGlow(1), earGlow(-1), sph(0.009, antTip.x, antTip.y, antTip.z, 1, 1, 1, 10, 8)]
  });

  // ---------- 팔(위팔·아래팔·손). 뼈 원점에서 -Y 로 뻗고, +Z 가 팔꿈치 바깥 ----------
  const sleeve = uvRep(lathe([[0, -0.225], [0.048, -0.22], [0.057, -0.17], [0.059, -0.08], [0.051, -0.04], [0, -0.035]], 28), 3, 1);
  const triPis = piston([0, -0.07, 0.07], [0, -0.27, 0.05], 0.011, 0.6);
  const elbowAx = cyl(0.036, 0.036, 0.11, 20, 0, -L_UP, 0, 0, 0, P / 2);
  const upper = part({
    chrome: [sph(0.05, 0, 0, 0, 1, 1, 1, 20, 12), sph(0.044, 0, -L_UP, 0, 1, 1, 1, 18, 12), ...triPis.rod,
      cyl(0.022, 0.022, 0.116, 16, 0, -L_UP, 0, 0, 0, P / 2), ...boltRing(6, 0.056, -0.05, 0.0045)],
    frame: [cyl(0.036, 0.032, L_UP, 16, 0, -L_UP / 2, 0), ...triPis.body, elbowAx, rb(0.03, 0.03, 0.03, 0.008, 0, -0.07, 0.06)],
    armor: [sleeve],
    dark: [cyl(0.048, 0.048, 0.022, 20, 0, -L_UP + 0.04, 0), cyl(0.06, 0.06, 0.012, 24, 0, -0.04, 0)]
  });
  const gaunt = uvRep(lathe([[0, -0.262], [0.047, -0.256], [0.063, -0.22], [0.061, -0.12], [0.047, -0.05], [0, -0.045]], 28), 3, 1);
  const wrist = torus(0.034, 0.007, 8, 24);
  wrist.rotateX(P / 2);
  wrist.translate(0, -L_FORE + 0.02, 0);
  const fore = part({
    frame: [cyl(0.03, 0.028, L_FORE, 14, 0, -L_FORE / 2, 0), rb(0.03, 0.1, 0.022, 0.008, 0.063, -0.15, 0)],
    armor: [gaunt],
    chrome: [wrist, ...boltRing(6, 0.05, -0.06, 0.0042, P / 6), ...bolts([[0.075, -0.115, 0, 0, P / 2], [0.075, -0.185, 0, 0, P / 2]], 0.0045)],
    frame2: [...[0, 1, 2, 3].map((k) => place(torus(0.05 - k * 0.001, 0.004, 4, 18), 0, -0.235 + k * 0.009, 0, P / 2))],
    glow: [rb(0.009, 0.13, 0.012, 0.004, 0, -0.15, 0.062), rb(0.009, 0.13, 0.012, 0.004, 0, -0.15, -0.062),
      ...[0, 1, 2].map((k) => sph(0.0045, 0.076, -0.13 + k * 0.02, 0, 0.6, 1, 1, 8, 6))]
  });
  // 손: 원점 = 칼자루 쥔 곳, +Y = 칼날 방향, +Z = 아래팔이 뻗은 쪽(손목은 -Z).
  // 손바닥은 +X 쪽 판, 네 손가락은 +Z(손가락 뿌리)에서 칼자루를 -X 쪽으로 감아 -Z 까지 돌아옵니다. 엄지는 위에서 감습니다.
  const RG = 0.0245; // 칼자루 그립 반지름(로봇 칼자루 크기 기준)
  const fingerSeg = [];
  const knuckle = [];
  const segA = [[0.2, 0.75], [0.95, 1.6], [1.8, 2.45]]; // 마디별 감는 각도(라디안, +Z 에서 -X 쪽으로)
  for (let f = 0; f < 4; f++) {
    const y = -0.0315 + f * 0.021;
    const w = 0.0175 - Math.abs(f - 1.5) * 0.001;
    const rr = RG + 0.0105;
    for (const [a0, a1] of segA) {
      const L = (a1 - a0) * rr;
      const g = new RoundedBoxGeometry(0.019, w, L + 0.004, 1, 0.005);
      const am = (a0 + a1) / 2;
      g.rotateY(-am - P / 2);
      g.translate(-Math.sin(am) * rr, y, Math.cos(am) * rr);
      fingerSeg.push(g);
    }
    for (const a of [0.08, 0.85, 1.7]) {
      const g = new THREE.CylinderGeometry(0.0072, 0.0072, w + 0.002, 12);
      g.translate(-Math.sin(a) * rr, y, Math.cos(a) * rr);
      knuckle.push(g);
    }
  }
  const thumb = [];
  {
    // 엄지: 손바닥 위쪽에서 칼자루 위를 -X 쪽으로 넘어감
    const y = 0.046;
    for (const [a0, a1] of [[-1.35, -0.7], [-0.62, 0.0]]) {
      const rr = RG + 0.011;
      const L = (a1 - a0) * rr;
      const g = new RoundedBoxGeometry(0.02, 0.019, L + 0.004, 1, 0.005);
      const am = (a0 + a1) / 2;
      g.rotateY(-am - P / 2);
      g.translate(-Math.sin(am) * rr, y, Math.cos(am) * rr);
      thumb.push(g);
    }
  }
  const hand = part({
    frame: [rb(0.026, 0.092, 0.084, 0.009, RG + 0.016, 0, -0.004), ...thumb, rb(0.03, 0.03, 0.04, 0.01, 0.02, 0.042, -0.035)],
    armor: [tint(rb(0.016, 0.086, 0.07, 0.006, RG + 0.034, 0, 0.002), 0.98), rb(0.028, 0.09, 0.02, 0.007, 0.014, 0, RG + 0.012)],
    dark: [...fingerSeg],
    frame2: [...knuckle], chrome: [...bolts([[RG + 0.043, 0.028, 0.02, 0, P / 2], [RG + 0.043, -0.028, 0.02, 0, P / 2], [RG + 0.043, 0.028, -0.02, 0, P / 2], [RG + 0.043, -0.028, -0.02, 0, P / 2]], 0.004)]
  });

  // ---------- 다리 ----------
  const thighA = uvRep(lathe([[0, -0.4], [0.06, -0.39], [0.079, -0.3], [0.089, -0.14], [0.081, -0.06], [0, -0.05]], 30), 3, 1);
  const thPis = piston([0.06, -0.08, -0.088], [0.055, -0.39, -0.07], 0.012, 0.58);
  const thPis2 = piston([-0.06, -0.08, -0.088], [-0.055, -0.39, -0.07], 0.012, 0.58);
  const thigh = part({
    chrome: [sph(0.06, 0, 0, 0, 1, 1, 1, 20, 12), sph(0.05, 0, -L_THIGH, 0, 1, 1, 1, 18, 12), ...thPis.rod, ...thPis2.rod,
      cyl(0.026, 0.026, 0.15, 16, 0, -L_THIGH, 0, 0, 0, P / 2), ...boltRing(8, 0.082, -0.07, 0.005, P / 8)],
    frame: [cyl(0.048, 0.04, L_THIGH, 16, 0, -L_THIGH / 2, 0), ...thPis.body, ...thPis2.body, cyl(0.046, 0.046, 0.13, 22, 0, -L_THIGH, 0, 0, 0, P / 2)],
    armor: [thighA, rb(0.096, 0.12, 0.05, 0.02, 0, -L_THIGH - 0.004, 0.056, -0.16)],
    stripe: [rb(0.012, 0.2, 0.03, 0.005, 0.087, -0.2, 0), rb(0.012, 0.2, 0.03, 0.005, -0.087, -0.2, 0)],
    frame2: [cyl(0.088, 0.088, 0.014, 28, 0, -0.06, 0)]
  });
  const calf = uvRep(lathe([[0, -0.42], [0.05, -0.415], [0.058, -0.36], [0.082, -0.18], [0.075, -0.08], [0.055, -0.04], [0, -0.035]], 30), 3, 1);
  const shPis = piston([0, -0.06, -0.093], [0, -0.33, -0.078], 0.011, 0.55);
  const shin = part({
    frame: [cyl(0.04, 0.034, L_SHIN, 14, 0, -L_SHIN / 2, 0), ...shPis.body, cyl(0.032, 0.032, 0.1, 18, 0, -L_SHIN, 0, 0, 0, P / 2)],
    armor: [calf, rb(0.072, 0.3, 0.04, 0.016, 0, -0.2, 0.062, 0.06)],
    chrome: [sph(0.04, 0, -L_SHIN, 0, 1, 1, 1, 16, 10), ...shPis.rod, ...bolts([[-0.026, -0.065, 0.091, 0.06], [0.026, -0.065, 0.091, 0.06], [-0.026, -0.335, 0.075, 0.06], [0.026, -0.335, 0.075, 0.06]], 0.0045)],
    frame2: [...[0, 1, 2].map((k) => place(torus(0.06, 0.005, 4, 20), 0, -0.375 + k * 0.012, 0, P / 2))],
    glow: [rb(0.013, 0.16, 0.01, 0.004, 0, -0.2, 0.085, 0.06)]
  });
  // 발: 원점 = 발목, +Z = 앞. 뒤꿈치·발등·두 마디 발가락·접지 밑창
  const foot = part({
    frame: [rb(0.115, 0.07, 0.2, 0.026, 0, -0.045, 0.015), rb(0.11, 0.05, 0.075, 0.02, 0, -0.056, 0.158), rb(0.09, 0.06, 0.05, 0.018, 0, -0.05, -0.1),
      cyl(0.02, 0.02, 0.118, 14, 0, -0.06, 0.118, 0, 0, P / 2)],
    armor: [rb(0.122, 0.052, 0.1, 0.02, 0, -0.024, 0.085, 0.12), rb(0.116, 0.03, 0.06, 0.012, 0, -0.03, 0.16, 0.18), rb(0.1, 0.05, 0.03, 0.012, 0, -0.035, -0.115)],
    frame2: [cyl(0.03, 0.03, 0.135, 18, 0, 0, 0, 0, 0, P / 2)], chrome: [...bolts([[0.0625, -0.045, 0.0, 0, P / 2], [-0.0625, -0.045, 0.0, 0, -P / 2], [0.0625, -0.045, 0.05, 0, P / 2], [-0.0625, -0.045, 0.05, 0, -P / 2]], 0.005)],
    dark: [rb(0.122, 0.014, 0.17, 0.006, 0, -0.077, 0.0), rb(0.114, 0.014, 0.08, 0.006, 0, -0.077, 0.16)]
  });

  geoCache = { pelvis, spine, chest, neck, head, upper, fore, hand, thigh, shin, foot, decalChest };
  return geoCache;
}

// ================================================================
// 재질
// ================================================================
// 장갑판 무늬 한 장(256): 가장자리 홈(먼지가 낌) + 모서리 나사 자국 + 가운데 가는 이음매 하나 + 잔 긁힘.
function panelTextures() {
  const S = 256;
  const B = 12; // 홈 위치(가장자리에서)
  const edge = (x, y) => Math.min(x, y, S - 1 - x, S - 1 - y);
  const groove = (x, y) => {
    const d = Math.abs(edge(x, y) - B);
    const seam = y > S * 0.58 && y < S * 0.58 + 3 && x > B + 20 && x < S - B - 60 ? 1 : 0;
    return Math.max(d < 1.6 ? 1 : d < 3 ? 0.4 : 0, seam);
  };
  const screw = (x, y) => {
    for (const [cx, cy] of [[B + 14, B + 14], [S - B - 14, B + 14], [B + 14, S - B - 14], [S - B - 14, S - B - 14]]) {
      const r = Math.hypot(x - cx, y - cy);
      if (r < 6) return Math.abs(x - cx + (y - cy) * 0.4) < 1.1 ? -0.6 : 1;
      if (r < 7.5) return -0.5;
    }
    return 0;
  };
  const height = pixels(S, S, (x, y, c) => {
    let h = 0.6 - groove(x, y) * 0.6 + screw(x, y) * 0.25;
    // 판 바깥 테두리는 살짝 낮게(겹친 판 느낌)
    if (edge(x, y) < B - 1) h -= 0.12;
    c[0] = c[1] = c[2] = Math.max(0, Math.min(1, h)) * 255;
    c[3] = 255;
  });
  const map = pixels(S, S, (x, y, c) => {
    const gr = groove(x, y);
    const n = fbm(x / 40, y / 40, 17, 4, S / 40, S / 40);
    const grime = Math.pow(Math.max(0, 1 - Math.abs(edge(x, y) - B) / 9), 2) * 0.22;
    const scratch = hash2(x >> 2, y, 77) > 0.9975 || hash2(x, y >> 2, 78) > 0.9975 ? 0.07 : 0;
    const v = (0.93 + n * 0.08 - grime - gr * 0.5 + scratch) * 255;
    c[0] = Math.min(255, v);
    c[1] = Math.min(255, v * 0.995);
    c[2] = Math.min(255, v * 0.985);
    c[3] = 255;
  });
  const rough = pixels(S, S, (x, y, c) => {
    const n = fbm(x / 30, y / 30, 31, 4, S / 30, S / 30);
    let v = 70 + n * 70;
    v += groove(x, y) * 120;
    if (hash2(x >> 1, y, 5) > 0.996) v += 70;
    c[0] = c[1] = c[2] = Math.min(255, v);
    c[3] = 255;
  });
  const normal = tex(normalFromCanvas(height, 4), false, true);
  return { map: tex(map, true, true), rough: tex(rough, false, true), normal };
}
// 표지 그림(512×256): 왼쪽 = 가슴 표지(KR 계열 훈련 로봇, 번호는 화면 위 이름표가 따로 보여 줌), 오른쪽 = 경고 줄무늬 + 작은 글씨
function decalTexture() {
  return tex(canvas(512, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = 'rgba(30,32,38,0.92)';
    g.font = `400 168px Anton, Impact, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('KR', 128, 140);
    g.fillRect(24, 22, 208, 10);
    g.font = `700 26px "Pretendard Variable", sans-serif`;
    g.fillText('TRAINING UNIT', 128, 238);
    // 오른쪽: 노랑·검정 사선
    g.save();
    g.beginPath();
    g.rect(276, 20, 216, 100);
    g.clip();
    g.fillStyle = '#e9b21c';
    g.fillRect(276, 20, 216, 100);
    g.fillStyle = '#16181c';
    for (let x = 200; x < 520; x += 36) {
      g.beginPath();
      g.moveTo(x, 20); g.lineTo(x + 18, 20); g.lineTo(x + 18 + 100, 120); g.lineTo(x + 100, 120);
      g.fill();
    }
    g.restore();
    g.fillStyle = 'rgba(30,32,38,0.9)';
    g.textAlign = 'left';
    g.font = `800 30px "Pretendard Variable", sans-serif`;
    g.fillText('CAUTION', 280, 156);
    g.font = `600 20px "Pretendard Variable", sans-serif`;
    g.fillText('HIGH ENERGY CORE', 280, 190);
    g.fillText('SER. 4471-B', 280, 220);
  }));
}
let kit = null;
function robotKit() {
  if (kit) return kit;
  const T = panelTextures();
  kit = {
    armor: new THREE.MeshPhysicalMaterial({
      color: '#ece9e3', map: T.map, metalness: 0.1, roughness: 0.6, roughnessMap: T.rough, normalMap: T.normal, normalScale: new THREE.Vector2(0.9, 0.9),
      clearcoat: 0.8, clearcoatRoughness: 0.2, clearcoatNormalMap: T.normal, clearcoatNormalScale: new THREE.Vector2(0.7, 0.7), vertexColors: true
    }),
    frame: new THREE.MeshPhysicalMaterial({ color: '#2a2f37', metalness: 0.9, roughness: 0.4, roughnessMap: brushedTex, clearcoat: 0.35, clearcoatRoughness: 0.3, vertexColors: true }),
    chrome: new THREE.MeshPhysicalMaterial({ color: '#e2e7ef', metalness: 1, roughness: 0.16, vertexColors: true }),
    dark: new THREE.MeshStandardMaterial({ color: '#111318', metalness: 0.5, roughness: 0.55, vertexColors: true }),
    visor: new THREE.MeshPhysicalMaterial({ color: '#06070b', metalness: 0.7, roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.03 }),
    stripe: new THREE.MeshPhysicalMaterial({ color: '#b3197f', metalness: 0.35, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.1, vertexColors: true }),
    decal: new THREE.MeshStandardMaterial({ map: decalTexture(), alphaTest: 0.5, roughness: 0.5, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  };
  return kit;
}

// ================================================================
// 자세
// ================================================================
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
/** 자세 하나: pel 골반 위치, pr 골반 회전, sp 허리, ch 가슴, hd 머리, g 칼자루, d 칼날 방향, fl/fr 왼발·오른발 [x, z] */
export function pose(o) {
  return {
    pel: o.pel || [0, 0.94, 0], pr: o.pr || [0, 0, 0], sp: o.sp || [0, 0, 0], ch: o.ch || [0, 0, 0], hd: o.hd || [0, 0, 0],
    g: o.g || [0, 1.2, 0.35], d: o.d || [0, 1, 0], fl: o.fl || [0.16, -0.1], fr: o.fr || [-0.15, 0.14]
  };
}
export function copyPose(a, out = pose({})) {
  for (const k of ['pel', 'pr', 'sp', 'ch', 'hd', 'g', 'd', 'fl', 'fr']) out[k] = a[k].slice();
  return out;
}
const _da = V();
const _db = V();
function slerpDir(a, b, t, out) {
  _da.set(a[0], a[1], a[2]).normalize();
  _db.set(b[0], b[1], b[2]).normalize();
  const dot = Math.max(-1, Math.min(1, _da.dot(_db)));
  const ang = Math.acos(dot);
  if (ang < 1e-4) {
    out[0] = _db.x; out[1] = _db.y; out[2] = _db.z;
    return out;
  }
  const s = Math.sin(ang);
  const wa = Math.sin((1 - t) * ang) / s;
  const wb = Math.sin(t * ang) / s;
  out[0] = _da.x * wa + _db.x * wb;
  out[1] = _da.y * wa + _db.y * wb;
  out[2] = _da.z * wa + _db.z * wb;
  return out;
}
/** a → b 사이 t 만큼(칼날 방향은 구면 보간). out 에 씁니다. */
export function mixPose(a, b, t, out) {
  for (const k of ['pel', 'pr', 'sp', 'ch', 'hd', 'g', 'fl', 'fr']) {
    const x = a[k];
    const y = b[k];
    const o = out[k];
    for (let i = 0; i < x.length; i++) o[i] = x[i] + (y[i] - x[i]) * t;
  }
  slerpDir(a.d, b.d, t, out.d);
  return out;
}
const mirrorX = (p) => pose({
  pel: [-p.pel[0], p.pel[1], p.pel[2]], pr: [p.pr[0], -p.pr[1], -p.pr[2]], sp: [p.sp[0], -p.sp[1], -p.sp[2]], ch: [p.ch[0], -p.ch[1], -p.ch[2]],
  hd: [p.hd[0], -p.hd[1], -p.hd[2]], g: [-p.g[0], p.g[1], p.g[2]], d: [-p.d[0], p.d[1], p.d[2]], fl: [-p.fr[0], p.fr[1]], fr: [-p.fl[0], p.fl[1]]
});

// 공격 방향 이름은 선수 기준입니다: left = 선수의 왼쪽으로 들어오는 베기(로봇 오른손 쪽에서 출발).
export const POSES = (() => {
  const guard = pose({ pel: [0, 0.92, 0], sp: [0.06, 0, 0], ch: [0.02, -0.08, 0], hd: [0.1, 0.06, 0], g: [-0.06, 1.18, 0.33], d: [0.3, 0.4, 0.87], fl: [0.17, -0.12], fr: [-0.15, 0.17] });
  const windLeft = pose({ pel: [0.03, 0.9, -0.05], pr: [0, -0.32, 0], sp: [0, -0.14, 0.04], ch: [-0.05, -0.3, 0.06], hd: [0.1, 0.5, -0.04], g: [-0.3, 1.72, 0.1], d: [-0.3, 0.85, -0.43], fl: [0.19, -0.1], fr: [-0.17, 0.15] });
  const hitLeft = pose({ pel: [-0.04, 0.87, 0.14], pr: [0, 0.22, 0], sp: [0.1, 0.12, 0], ch: [0.08, 0.3, -0.05], hd: [0.1, -0.45, 0], g: [-0.02, 1.3, 0.42], d: [-0.6, 0.08, 0.8], fl: [0.19, -0.12], fr: [-0.15, 0.3] });
  const followLeft = pose({ pel: [-0.02, 0.86, 0.16], pr: [0, 0.36, 0], sp: [0.12, 0.16, 0], ch: [0.08, 0.5, -0.06], hd: [0.1, -0.6, 0], g: [0.16, 1.12, 0.36], d: [0.55, -0.12, 0.82], fl: [0.19, -0.12], fr: [-0.15, 0.32] });
  const windOver = pose({ pel: [0, 0.93, -0.07], sp: [-0.12, 0, 0], ch: [-0.14, 0, 0], hd: [0.22, 0, 0], g: [0.01, 1.98, 0.04], d: [0, 0.55, -0.84], fl: [0.18, -0.14], fr: [-0.17, 0.12] });
  const hitOver = pose({ pel: [0, 0.83, 0.18], sp: [0.2, 0, 0], ch: [0.18, 0, 0], hd: [-0.05, 0, 0], g: [0.02, 1.42, 0.46], d: [0, -0.2, 0.98], fl: [0.18, -0.14], fr: [-0.16, 0.36] });
  const followOver = pose({ pel: [0, 0.8, 0.2], sp: [0.28, 0, 0], ch: [0.24, 0, 0], hd: [-0.1, 0, 0], g: [0.02, 1.06, 0.42], d: [0, -0.74, 0.67], fl: [0.18, -0.14], fr: [-0.16, 0.38] });
  const windThrust = pose({ pel: [0.02, 0.86, -0.12], pr: [0, -0.34, 0], sp: [0.04, -0.1, 0], ch: [0, -0.22, 0], hd: [0.1, 0.5, 0], g: [-0.22, 1.24, -0.04], d: [0.12, 0.12, 0.98], fl: [0.2, -0.12], fr: [-0.17, 0.1] });
  const hitThrust = pose({ pel: [0, 0.85, 0.32], pr: [0, 0.08, 0], sp: [0.1, 0.06, 0], ch: [0.1, 0.1, 0], hd: [0.05, -0.1, 0], g: [-0.03, 1.33, 0.66], d: [0.02, 0.03, 1], fl: [0.18, -0.08], fr: [-0.15, 0.5] });
  const followThrust = pose({ pel: [0, 0.84, 0.36], pr: [0, 0.1, 0], sp: [0.12, 0.08, 0], ch: [0.12, 0.12, 0], hd: [0.05, -0.12, 0], g: [-0.03, 1.33, 0.76], d: [0.02, 0.0, 1], fl: [0.18, -0.08], fr: [-0.15, 0.52] });
  const staggerL = pose({ pel: [0.04, 0.9, -0.22], sp: [-0.22, 0.05, 0], ch: [-0.26, -0.22, 0.08], hd: [-0.25, 0.18, 0.1], g: [-0.44, 1.7, -0.06], d: [-0.68, 0.68, -0.26], fl: [0.18, -0.3], fr: [-0.16, -0.02] });
  const salute = pose({ pel: [0, 0.95, 0], hd: [0.08, 0, 0], g: [0, 1.48, 0.28], d: [0, 1, 0.08], fl: [0.14, 0], fr: [-0.14, 0] });
  const victory = pose({ pel: [0, 0.96, 0], sp: [-0.06, 0, 0], ch: [-0.08, -0.12, 0], hd: [-0.12, 0.1, 0], g: [-0.24, 1.96, 0.06], d: [-0.12, 0.98, 0.12], fl: [0.17, -0.06], fr: [-0.17, 0.06] });
  const down = pose({ pel: [0.02, 0.5, -0.08], sp: [0.36, 0.05, 0], ch: [0.32, 0.1, 0.12], hd: [0.55, 0.25, 0.1], g: [-0.32, 0.52, 0.22], d: [-0.25, -0.94, 0.22], fl: [0.18, -0.36], fr: [-0.16, 0.24] });
  const carry = pose({ pel: [0, 0.95, 0], hd: [0.05, 0, 0], g: [-0.26, 0.9, 0.12], d: [0.1, -0.5, 0.86], fl: [0.13, 0], fr: [-0.13, 0] });
  const blockL = pose({ pel: [0, 0.9, -0.04], sp: [0.04, 0, 0], ch: [0, 0.12, 0], hd: [0.1, -0.1, 0], g: [0.0, 1.36, 0.36], d: [-0.9, 0.36, 0.24], fl: [0.17, -0.14], fr: [-0.15, 0.14] });
  return {
    guard, salute, victory, down, carry,
    wind: { left: windLeft, right: mirrorX(windLeft), overhead: windOver, thrust: windThrust },
    hit: { left: hitLeft, right: mirrorX(hitLeft), overhead: hitOver, thrust: hitThrust },
    follow: { left: followLeft, right: mirrorX(followLeft), overhead: followOver, thrust: followThrust },
    stagger: { left: staggerL, right: mirrorX(staggerL) },
    block: { left: blockL, right: mirrorX(blockL) }
  };
})();

// ================================================================
// 두 마디 IK 와 뼈 방향 맞추기
// ================================================================
const _d = V();
const _p = V();
const _n = V();
/** 어깨 S 에서 목표 T 로 두 마디(L1, L2). 팔꿈치는 pole 쪽으로 굽습니다. outE: 팔꿈치, outT: 실제로 닿은 끝 */
function ik(S, T, L1, L2, pole, outE, outT) {
  _d.subVectors(T, S);
  let d = _d.length();
  const maxD = L1 + L2 - 1e-3;
  const minD = Math.abs(L1 - L2) + 0.02;
  if (d < 1e-5) {
    _d.set(0, -1, 0);
    d = 1e-5;
  }
  _n.copy(_d).divideScalar(d);
  d = Math.max(minD, Math.min(maxD, d));
  outT.copy(S).addScaledVector(_n, d);
  const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  _p.subVectors(pole, S);
  _p.addScaledVector(_n, -_p.dot(_n));
  if (_p.lengthSq() < 1e-8) _p.set(0, 0, 1).addScaledVector(_n, -_n.z);
  _p.normalize();
  outE.copy(S).addScaledVector(_n, a).addScaledVector(_p, h);
}
const _bx = V();
const _by = V();
const _bz = V();
const _bm = new THREE.Matrix4();
/** 뼈 obj 를 from 에 두고 로컬 -Y 가 to 를 향하게, 로컬 +Z 는 front 쪽으로 */
function orientBone(obj, from, to, front) {
  _by.subVectors(from, to);
  if (_by.lengthSq() < 1e-10) _by.set(0, 1, 0);
  _by.normalize();
  _bz.copy(front).addScaledVector(_by, -front.dot(_by));
  if (_bz.lengthSq() < 1e-8) _bz.set(0, 0, 1).addScaledVector(_by, -_by.z);
  if (_bz.lengthSq() < 1e-8) _bz.set(1, 0, 0);
  _bz.normalize();
  _bx.crossVectors(_by, _bz);
  obj.position.copy(from);
  obj.quaternion.setFromRotationMatrix(_bm.makeBasis(_bx, _by, _bz));
}

// ================================================================
// 로봇 한 대
// ================================================================
const UP = V(0, 1, 0);
export function makeRobot() {
  const K = robotKit();
  const G = robotGeometries();
  const glowM = new THREE.MeshBasicMaterial({ color: hdr(ENEMY, 1.8) });
  const coreM = new THREE.MeshBasicMaterial({ color: hdr(ENEMY, 3) });
  const eyeM = new THREE.MeshBasicMaterial({ color: hdr(ENEMY, 4) });
  const mats = { ...K, glow: glowM, core: coreM, eye: eyeM };
  const glowKinds = new Set(['glow', 'core', 'eye']);
  const root = new THREE.Group();
  root.name = 'robot';
  function build(name) {
    const g = new THREE.Group();
    for (const [m, geo] of Object.entries(G[name])) {
      const mesh = new THREE.Mesh(geo, mats[m]);
      mesh.castShadow = !glowKinds.has(m) && m !== 'stripe' && m !== 'visor';
      mesh.receiveShadow = m === 'armor';
      g.add(mesh);
    }
    return g;
  }
  const pelvis = build('pelvis');
  root.add(pelvis);
  const spine = build('spine');
  spine.position.y = SPINE_Y;
  pelvis.add(spine);
  const chest = build('chest');
  chest.position.y = CHEST_Y;
  spine.add(chest);
  const neck = build('neck');
  neck.position.y = NECK_Y;
  chest.add(neck);
  const decal = (geo) => {
    return new THREE.Mesh(geo, K.decal);
  };
  chest.add(decal(G.decalChest));
  const head = build('head');
  head.position.y = HEAD_Y;
  head.scale.setScalar(1.12);
  neck.add(head);
  // 0 = 로봇 오른쪽(-X), 1 = 왼쪽(+X)
  const sh = [-1, 1].map((s) => {
    const o = new THREE.Object3D();
    o.position.set(s * SHOULDER[0], SHOULDER[1], SHOULDER[2]);
    chest.add(o);
    return o;
  });
  const hips = [-1, 1].map((s) => {
    const o = new THREE.Object3D();
    o.position.set(s * HIP[0], HIP[1], HIP[2]);
    pelvis.add(o);
    return o;
  });
  const limbs = (name) => [build(name), build(name)];
  const upper = limbs('upper');
  const fore = limbs('fore');
  const hand = limbs('hand');
  const thigh = limbs('thigh');
  const shin = limbs('shin');
  const foot = limbs('foot');
  for (const list of [upper, fore, hand, thigh, shin, foot]) for (const o of list) root.add(o);

  // 칼(세계 좌표에 직접 그림)
  const hilt = makeHilt(ENEMY);
  hilt.scale.setScalar(R_HILT);
  const blade = makeBlade(ENEMY);
  const trail = makeTrail(ENEMY, 18);
  // 가슴 코어 빛(약점이 드러날 때 크게)
  const coreFlare = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: hdr(ENEMY, 2), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  coreFlare.scale.set(0.2, 0.2, 1);
  coreFlare.position.set(0, 0.14, 0.17);
  chest.add(coreFlare);
  const eyeFlare = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: hdr(ENEMY, 2), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  eyeFlare.scale.set(0.001, 0.001, 1);
  eyeFlare.position.set(0, 0.005, 0.13);
  head.add(eyeFlare);

  const cur = copyPose(POSES.guard);
  const w = {
    S: V(), T: V(), E: V(), R: V(), pole: V(), front: V(), grip: V(), dir: V(0, 1, 0), handR: V(), handL: V(),
    emitter: V(), tip: V(), prevTip: V(), prevIn: V(), wpos: V(), lift: [0, 0]
  };
  const state = { power: 0, flick: 1, trailK: 0, visible: true, trailInit: false };
  const _q = new THREE.Quaternion();
  const _hz = V();
  const _tmp = V();

  /** 자세를 몸에 적용합니다. now(초)는 깜빡임용. */
  function apply(p, dt = 1 / 60) {
    copyPose(p, cur);
    pelvis.position.set(p.pel[0], p.pel[1], p.pel[2]);
    pelvis.rotation.set(p.pr[0], p.pr[1], p.pr[2], 'YXZ');
    spine.rotation.set(p.sp[0], p.sp[1], p.sp[2], 'YXZ');
    chest.rotation.set(p.ch[0], p.ch[1], p.ch[2], 'YXZ');
    head.rotation.set(p.hd[0], p.hd[1], p.hd[2], 'YXZ');
    neck.rotation.set(p.hd[0] * 0.3, p.hd[1] * 0.3, 0, 'YXZ');
    root.updateMatrixWorld(true);
    const rp = root.position;

    // 칼자루·칼날 방향
    w.dir.set(p.d[0], p.d[1], p.d[2]).normalize();
    w.grip.set(p.g[0], p.g[1], p.g[2]);
    // 오른손(위 손) 먼저: 닿지 않으면 칼자루를 손이 닿은 곳으로 옮깁니다(손과 칼이 떨어져 보이지 않게).
    for (let s = 0; s < 2; s++) {
      const sx = s === 0 ? -1 : 1;
      sh[s].getWorldPosition(w.S).sub(rp);
      if (s === 0) w.T.copy(w.grip).addScaledVector(w.dir, HAND_R);
      else w.T.copy(w.grip).addScaledVector(w.dir, HAND_L);
      w.pole.copy(w.S).add(_tmp.set(sx * 0.6, -0.9, -0.55));
      ik(w.S, w.T, L_UP, L_FORE, w.pole, w.E, w.R);
      if (s === 0) {
        // 칼자루 위치를 오른손이 실제로 닿은 곳에 맞춤
        w.grip.copy(w.R).addScaledVector(w.dir, -HAND_R);
      }
      // 팔꿈치 바깥 방향 = 어깨-손 선분에서 팔꿈치 쪽
      w.front.addVectors(w.S, w.R).multiplyScalar(0.5);
      w.front.subVectors(w.E, w.front);
      if (w.front.lengthSq() < 1e-6) w.front.set(sx, -0.3, -0.3);
      orientBone(upper[s], w.S, w.E, w.front);
      orientBone(fore[s], w.E, w.R, w.front);
      // 손: +Y = 칼날 방향, +Z(손등) = 아래팔에서 바깥쪽
      _hz.subVectors(w.R, w.E).normalize();
      _hz.addScaledVector(w.dir, -_hz.dot(w.dir));
      if (_hz.lengthSq() < 1e-6) _hz.set(sx, 0, 0);
      _hz.normalize();
      _bx.crossVectors(w.dir, _hz);
      hand[s].position.copy(w.R);
      hand[s].quaternion.setFromRotationMatrix(_bm.makeBasis(_bx, w.dir, _hz));
    }
    // 다리
    for (let s = 0; s < 2; s++) {
      const sx = s === 0 ? -1 : 1;
      hips[s].getWorldPosition(w.S).sub(rp);
      const f = s === 0 ? p.fr : p.fl;
      w.T.set(f[0], ANKLE_H + w.lift[s], f[1]);
      w.pole.copy(w.S).add(_tmp.set(sx * 0.18, -0.2, 1));
      ik(w.S, w.T, L_THIGH, L_SHIN, w.pole, w.E, w.R);
      w.front.set(sx * 0.12, 0, 1);
      orientBone(thigh[s], w.S, w.E, w.front);
      orientBone(shin[s], w.E, w.R, w.front);
      foot[s].position.copy(w.R);
      foot[s].rotation.set(0, p.pr[1] * 0.4 + sx * 0.14, 0);
    }

    // 칼(세계 좌표)
    w.wpos.copy(w.grip).add(rp);
    hilt.position.copy(w.wpos);
    _hz.set(0, 0, 1).addScaledVector(w.dir, -w.dir.z);
    if (_hz.lengthSq() < 1e-6) _hz.set(1, 0, 0);
    _hz.normalize();
    _bx.crossVectors(w.dir, _hz);
    hilt.quaternion.setFromRotationMatrix(_bm.makeBasis(_bx, w.dir, _hz));
    hilt.visible = state.visible;
    hilt.userData.setPower(state.power);
    w.prevTip.copy(w.tip);
    w.emitter.copy(w.wpos).addScaledVector(w.dir, HILT.emitter * R_HILT);
    const e = state.power;
    const len = R_BLADE * (e < 1 ? 1 - Math.pow(1 - e, 3) : 1);
    w.tip.copy(w.emitter).addScaledVector(w.dir, Math.max(0.0001, len));
    blade.setVisible(state.visible);
    blade.set(w.emitter, w.dir, len, e, state.flick);
    // 로봇 칼빛은 몸(아이보리 장갑)을 너무 물들이지 않게 약하게
    blade.light.intensity *= 0.22;
    // 잔상: 칼끝이 빠르게 움직일 때. 순간 이동(자리 옮김)은 잔상을 지웁니다.
    const jump = w.tip.distanceTo(w.prevTip);
    if (jump > 0.9 || !state.trailInit) {
      trail.clear();
      state.trailInit = true;
      return;
    }
    const sp = jump / Math.max(0.008, dt);
    const k = Math.min(1, Math.max(0, (sp - 2) / 6)) * (e > 0.5 ? 1 : 0) + state.trailK;
    w.prevIn.copy(w.emitter).addScaledVector(w.dir, len * 0.3);
    trail.push(w.prevIn, w.tip, state.visible ? Math.min(1, k) : 0);
  }

  function setGlow(eye, core, strips) {
    eyeM.color.set(ENEMY).multiplyScalar(eye);
    coreM.color.set(ENEMY).multiplyScalar(core);
    glowM.color.set(ENEMY).multiplyScalar(strips);
    coreFlare.material.opacity = Math.min(1, Math.max(0, (core - 1.5) / 6));
    const cs = 0.12 + Math.max(0, core - 2) * 0.05;
    coreFlare.scale.set(cs, cs, 1);
    const es = 0.02 + Math.max(0, eye - 4) * 0.02;
    eyeFlare.scale.set(es * 2.4, es, 1);
    eyeFlare.material.opacity = Math.min(1, Math.max(0, (eye - 3.5) / 5));
  }

  function addTo(scene) {
    scene.add(root, hilt, blade.group, blade.refl, blade.reflCore, trail.mesh);
  }
  function setVisible(v) {
    state.visible = v;
    root.visible = v;
    hilt.visible = v;
    // 칼날 묶음(점광원 포함)은 장면에 그대로 두고 빛만 끕니다(빛 개수가 바뀌면 셰이더를 다시 만듦).
    if (!v) {
      blade.set(w.emitter, w.dir, 0.0001, 0, 1);
      trail.clear();
    }
  }
  apply(cur);
  return {
    root, pelvis, chest, head, hilt, blade, trail, w, state, cur,
    apply, setGlow, addTo, setVisible,
    /** 몸통 표면 근처 점(로봇 기준 → 세계). 맞은 곳 불꽃용 */
    bodyPoint(local, out) {
      return chest.localToWorld(out.copy(local));
    },
    headPos(out) { return head.getWorldPosition(out); }
  };
}

// ================================================================
// 공격 예고 빛 줄: 선수 앞에 칼이 들어올 길을 곡선 띠로 그리고, 칠 때까지 남은 시간만큼 앞에서부터 차오릅니다.
// 찌르기는 가슴 앞에 좁아지는 고리 셋으로 보여 줍니다. 좌표는 스테이션 원점 기준(선수는 -Z 를 봄).
// ================================================================
const TEL_VS = /* glsl */`
attribute float aT;
attribute float aS;
varying float vT;
varying float vS;
void main() {
  vT = aT;
  vS = aS;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const TEL_FS = /* glsl */`
uniform vec3 uColor;
uniform float uProg;
uniform float uAlpha;
uniform float uTime;
varying float vT;
varying float vS;
void main() {
  float core = exp(-vS * vS * 5.0);
  float edge = smoothstep(1.0, 0.55, abs(vS));
  float filled = smoothstep(uProg + 0.025, uProg - 0.025, vT);
  float dash = 0.45 + 0.55 * step(0.5, fract(vT * 8.0 - uTime * 2.2));
  float head = exp(-pow((vT - uProg) * 12.0, 2.0)) * 1.4;
  float a = (0.22 * dash * edge + filled * (0.8 * core + 0.3 * edge) + head * core) * uAlpha;
  gl_FragColor = vec4(uColor * a, 1.0);
}`;
const TEL_PATHS = {
  left: [[-1.12, 2.02, -1.24], [-0.94, 1.74, -1.05], [-0.62, 1.5, -0.9], [-0.24, 1.36, -0.82]],
  right: [[1.12, 2.02, -1.24], [0.94, 1.74, -1.05], [0.62, 1.5, -0.9], [0.24, 1.36, -0.82]],
  overhead: [[0.02, 2.06, -1.18], [0.02, 1.86, -1.02], [0.01, 1.64, -0.9], [0, 1.44, -0.82]]
};
let telGeo = null;
function ribbon(points, w0, w1) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => V(...p)));
  const N = 56;
  const pos = [];
  const aT = [];
  const aS = [];
  const view = V(0, 0, 1);
  const side = V();
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const p = curve.getPointAt(t);
    const tan = curve.getTangentAt(t);
    side.crossVectors(tan, view).normalize();
    const wd = w0 + (w1 - w0) * t;
    for (const s of [-1, 1]) {
      pos.push(p.x + side.x * wd * s, p.y + side.y * wd * s, p.z + side.z * wd * s);
      aT.push(t);
      aS.push(s);
    }
  }
  const idx = [];
  for (let i = 0; i < N; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  // 화살촉
  const end = curve.getPointAt(1);
  const tan = curve.getTangentAt(1);
  side.crossVectors(tan, view).normalize();
  const base = pos.length / 3;
  const hw = w1 * 2.6;
  pos.push(end.x + side.x * hw, end.y + side.y * hw, end.z + side.z * hw);
  pos.push(end.x - side.x * hw, end.y - side.y * hw, end.z - side.z * hw);
  pos.push(end.x + tan.x * 0.16, end.y + tan.y * 0.16, end.z + tan.z * 0.16);
  aT.push(0.985, 0.985, 0.985);
  aS.push(-0.4, 0.4, 0);
  idx.push(base, base + 1, base + 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aT', new THREE.Float32BufferAttribute(aT, 1));
  g.setAttribute('aS', new THREE.Float32BufferAttribute(aS, 1));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}
function rings() {
  // 찌르기: 바깥에서 안으로 좁아지는 고리 셋(aT 0, .5, 1)
  const pos = [];
  const aT = [];
  const aS = [];
  const idx = [];
  const c = V(0, 1.38, -1.2);
  const R = [0.25, 0.16, 0.075];
  const N = 48;
  R.forEach((r, k) => {
    const base = pos.length / 3;
    const wd = 0.02 - k * 0.003;
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      for (const s of [-1, 1]) {
        const rr = r + wd * s;
        pos.push(c.x + Math.cos(a) * rr, c.y + Math.sin(a) * rr, c.z);
        aT.push(k / 2);
        aS.push(s);
      }
    }
    for (let i = 0; i < N; i++) {
      const a = base + i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aT', new THREE.Float32BufferAttribute(aT, 1));
  g.setAttribute('aS', new THREE.Float32BufferAttribute(aS, 1));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}
function telGeometries() {
  if (telGeo) return telGeo;
  telGeo = {
    left: ribbon(TEL_PATHS.left, 0.035, 0.05),
    right: ribbon(TEL_PATHS.right, 0.035, 0.05),
    overhead: ribbon(TEL_PATHS.overhead, 0.035, 0.05),
    thrust: rings()
  };
  return telGeo;
}
export function makeTelegraph() {
  const G = telGeometries();
  const mat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: hdr(ENEMY, 2.4) }, uProg: { value: 0 }, uAlpha: { value: 0 }, uTime: { value: 0 } },
    vertexShader: TEL_VS,
    fragmentShader: TEL_FS,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide
  });
  const mesh = new THREE.Mesh(G.left, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  mesh.visible = false;
  return {
    mesh,
    /** kind: left|right|overhead|thrust, prog 0~1(찰수록 칠 때가 가까움), alpha 0~1 */
    set(kind, prog, alpha, t, x) {
      if (!kind || alpha <= 0.001) {
        mesh.visible = false;
        return;
      }
      mesh.visible = true;
      mesh.geometry = G[kind] || G.left;
      mesh.position.set(x, 0, 0);
      mat.uniforms.uProg.value = prog;
      mat.uniforms.uAlpha.value = alpha;
      mat.uniforms.uTime.value = t;
    },
    hide() { mesh.visible = false; }
  };
}
