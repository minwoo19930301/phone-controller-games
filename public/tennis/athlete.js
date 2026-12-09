// 테니스 선수: 공통 사람 키트(/common/human.js)의 한 장짜리 몸(SkinnedMesh)에 테니스 동작(motion.js)을 입힙니다.
// 키트의 움직임(idle·walk…)은 쓰지 않고, 동작 키(골반 높이·몸통 비틀기·발·라켓 그립·왼손)를 이 파일이
// 직접 뼈 회전으로 풉니다. 키트의 ik 는 몸통을 비튼 뒤에 팔을 풀 수 없어서입니다(요청은 .work/r6/kit/requests-tennis.md).
// 라켓은 예전처럼 동작 키의 손 자리(handR)·방향(dir)·면(face)에 놓이고, 손이 라켓 손잡이를 쥐러 갑니다.
// 몸 좌표: +x = 선수 왼쪽, +y = 위, +z = 앞(네트 쪽). 키트 root 좌표와 같습니다.
import * as THREE from 'three';
import { makeHuman } from '/common/human.js';
import { makeRacket } from './models.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const X = V(1, 0, 0);
const Y = V(0, 1, 0);
const Z = V(0, 0, 1);
const RD = Math.PI / 180;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const qAx = (axis, rad) => new THREE.Quaternion().setFromAxisAngle(axis, rad);

// 예전 막대 인형의 다리 치수. 동작 키의 골반 높이(hipY)는 이 치수 기준이라 키트 다리 길이에 맞게 옮깁니다.
const OLD_LEG = 0.89; // 엉덩이 관절~발목
const OLD_STRAIGHT = 1.03; // 다리를 곧게 폈을 때 hipY
const OLD_ANKLE = 0.08; // 동작 키의 발목 높이

function frame(dir, up) {
  const a = dir.clone().normalize();
  let b = up.clone().addScaledVector(a, -up.dot(a));
  if (b.lengthSq() < 1e-10) b = (Math.abs(a.y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0)).addScaledVector(a, -(Math.abs(a.y) < 0.9 ? a.y : a.x));
  b.normalize();
  return [a, b, V().crossVectors(a, b)];
}
const _m1 = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
function aimQ(rDir, rUp, dir, up) {
  const [a1, b1, c1] = frame(rDir, rUp);
  const [a2, b2, c2] = frame(dir, up);
  _m1.makeBasis(a1, b1, c1).transpose();
  _m2.makeBasis(a2, b2, c2).multiply(_m1);
  return new THREE.Quaternion().setFromRotationMatrix(_m2);
}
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

// 자리(slot)마다 다른 사람. 색은 팀 색(윗옷), CPU 는 흰 옷(생김새는 자리마다 다름).
const LOOKS = [
  { skin: '#e8b996', hair: { style: 'short', color: '#3b2618' }, head: 'headband', height: 1.84, ex: 'focused' },
  { skin: '#c08a64', hair: { style: 'ponytail', color: '#1c1410' }, head: 'cap', height: 1.76, ex: 'neutral' },
  { skin: '#f0c8a8', hair: { style: 'short', color: '#8a5a32' }, head: 'cap', height: 1.86, ex: 'neutral' },
  { skin: '#9c6a48', hair: { style: 'curly', color: '#1c1410' }, head: 'headband', height: 1.82, ex: 'focused' },
  { skin: '#d9a47f', hair: { style: 'bun', color: '#5a3a22' }, head: 'headband', height: 1.78, ex: 'neutral' }
];

// 자리가 없는 선수(CPU·대기실 데모)는 키 끝 두 자리(팀·순번)로 생김새를 고릅니다.
// 같은 경기의 사람 자리(1P~4P = LOOKS[1..4])와 겹치지 않게 CPU 자리(cpu10·cpu11)는 0번과 4번입니다.
const NOSLOT_LOOK = { '00': 2, '01': 3, '10': 0, '11': 4 };
function lookIndex(o) {
  if (o.slot != null) return o.slot % LOOKS.length;
  const m = /(\d\d)$/.exec(String(o.key || ''));
  return (m && NOSLOT_LOOK[m[1]]) ?? 0;
}

export function makeAthlete(o) {
  const g = new THREE.Group();
  const color = o.color;
  const li = lookIndex(o);
  const look = LOOKS[li];
  const cpu = !!o.cpu;
  const h = makeHuman({
    tier: o.tier === 'mid' ? 'mid' : 'hero',
    seed: 40 + li * 7 + (cpu ? 3 : 0),
    build: { height: look.height, bodyType: 'athletic' },
    skin: look.skin,
    hair: look.hair,
    face: { expression: look.ex },
    outfit: {
      top: { type: 'polo', color: cpu ? '#f4f4f2' : color },
      bottom: { type: 'shorts', color: cpu ? '#1b2a4a' : '#f4f4f2' },
      shoes: { type: 'sneakers', color: '#f3f3f1' },
      headwear: { type: look.head, color: cpu ? '#f4f4f2' : look.head === 'cap' ? '#f4f4f2' : color },
      accent: cpu ? '#1b2a4a' : color,
      socks: '#f6f6f4'
    }
  });
  g.add(h.root);
  const racket = makeRacket(color);
  g.add(racket);
  // 오른손 손목 밴드(팀 색)
  const bandMat = new THREE.MeshStandardMaterial({ color: cpu ? '#f4f4f2' : color, roughness: 0.92 });
  const bandGeo = new THREE.CylinderGeometry(0.036, 0.034, 0.055, 18, 1, true);
  const band = new THREE.Mesh(bandGeo, bandMat);
  band.castShadow = true;
  {
    // 아래팔 뼈(foreR)에 붙여 손목이 꺾여도 팔목에 남습니다. 손목 마디에서 4cm 위.
    const B0 = h.rig.BIND;
    const fd = V().subVectors(B0.handR, B0.foreR);
    const len = fd.length();
    fd.normalize();
    band.quaternion.setFromUnitVectors(Y, fd);
    band.position.copy(fd).multiplyScalar(len - 0.04);
    h.bones.foreR.add(band);
  }

  const R = h.rig;
  const B = R.BIND;
  const bones = h.bones;
  const PARENT = {};
  for (const n in bones) if (bones[n].parent && bones[n].parent.isBone) PARENT[n] = bones[n].parent.name;
  const BODY = ['hips', 'spine', 'chest', 'neck', 'head', 'clavL', 'armL', 'foreL', 'twistL', 'handL', 'deltL', 'clavR', 'armR', 'foreR', 'twistR', 'handR', 'deltR', 'thighL', 'shinL', 'footL', 'toeL', 'thighR', 'shinR', 'footR', 'toeR'];
  const SOCK = {};
  for (const n of ['hand.L', 'hand.R', 'palm.L', 'palm.R']) {
    const s = h.socket(n);
    SOCK[n] = { p: s.position.clone(), q: s.quaternion.clone(), qi: s.quaternion.clone().invert() };
  }
  const ARM = R.L_UP + R.L_FORE;
  const LEG = R.L_THIGH + R.L_SHIN;
  const legK = LEG / OLD_LEG;
  h.hand('R', 'grip');
  let handL = 'relaxed';
  h.hand('L', handL);
  const sign = { R: 1, L: 1 };

  let W;
  function place(n, q) {
    const pn = PARENT[n];
    const par = W[pn];
    const p = V().subVectors(B[n], B[pn]).applyQuaternion(par.q).add(par.p);
    W[n] = { p, q: q || par.q.clone() };
    return W[n];
  }
  function solveArm(sd, wrist, qH, pole) {
    const S = W['arm' + sd].p;
    const plv = pole.clone().normalize();
    const sw = V().subVectors(wrist, S).normalize();
    const hH = R.REST['fore' + sd].up.clone().applyQuaternion(qH);
    const ph = V().crossVectors(sw, hH);
    if (ph.lengthSq() > 1e-6) plv.lerp(ph.normalize(), 0.25).normalize();
    const { E, T } = ik2(S, wrist, R.L_UP, R.L_FORE, plv);
    const a = V().subVectors(E, S).normalize();
    const f = V().subVectors(T, E).normalize();
    let hh = V().crossVectors(a, f);
    if (hh.lengthSq() < 1e-7) hh = V().crossVectors(a, plv.clone().negate());
    hh.normalize();
    W['arm' + sd].q = aimQ(R.REST['arm' + sd].dir, R.REST['arm' + sd].up, a, hh);
    place('fore' + sd, aimQ(R.REST['fore' + sd].dir, R.REST['fore' + sd].up, f, hh));
    place('hand' + sd, qH);
    const rel = W['fore' + sd].q.clone().invert().multiply(qH);
    const tw = twistAngle(rel, R.REST['fore' + sd].dir);
    place('twist' + sd, W['fore' + sd].q.clone().multiply(qAx(R.REST['fore' + sd].dir, tw * 0.62)));
    place('delt' + sd, W['clav' + sd].q.clone().slerp(W['arm' + sd].q, 0.5));
    return { tw, miss: V().subVectors(T, wrist) };
  }
  function clavReach(sd, wrist) {
    const need = wrist.distanceTo(W['arm' + sd].p) - ARM * 0.997;
    if (need <= 0) return;
    const C = W['clav' + sd].p;
    const v1 = V().subVectors(W['arm' + sd].p, C);
    const v2 = V().subVectors(wrist, C);
    const ax = V().crossVectors(v1, v2);
    if (ax.lengthSq() < 1e-10) return;
    ax.normalize();
    const ang = Math.min(v1.angleTo(v2), 18 * RD, (need / v1.length()) * 1.15);
    W['clav' + sd].q = qAx(ax, ang).multiply(W['clav' + sd].q);
    place('arm' + sd, null);
  }
  // 소켓(hand.X / palm.X) 이 world 틀 (pos, q) 에 오도록 하는 손 뼈 자세
  function handFromSocket(name, pos, q) {
    const so = SOCK[name];
    const qH = q.clone().multiply(so.qi);
    return { wrist: pos.clone().sub(so.p.clone().applyQuaternion(qH)), qH };
  }
  // 쥔 손: 손등(소켓 +Z)을 면 법선의 +/− 중 팔이 덜 비틀리는 쪽으로. 한 번 정한 쪽은 25° 넘게 나아야 바꿉니다.
  const _flip = qAx(Y, Math.PI);
  function gripArm(sd, pos, qR, pole) {
    const snapW = { clav: W['clav' + sd], arm: W['arm' + sd] };
    const tries = [];
    for (const sg of [1, -1]) {
      for (const k in snapW) W[k + sd] = { p: snapW[k].p.clone(), q: snapW[k].q.clone() };
      const q = sg > 0 ? qR.clone() : qR.clone().multiply(_flip);
      const { wrist, qH } = handFromSocket('hand.' + sd, pos, q);
      clavReach(sd, wrist);
      const r = solveArm(sd, wrist, qH, pole);
      const saved = {};
      for (const k of ['clav', 'arm', 'fore', 'hand', 'twist', 'delt']) saved[k] = W[k + sd];
      tries.push({ sg, tw: Math.abs(r.tw), miss: r.miss, saved });
    }
    const cur = tries.find((t) => t.sg === sign[sd]);
    const other = tries.find((t) => t.sg !== sign[sd]);
    const pick = other.tw < cur.tw - 25 * RD ? other : cur;
    sign[sd] = pick.sg;
    for (const k in pick.saved) W[k + sd] = pick.saved[k];
    return pick.miss;
  }

  const _x = V();
  const _y = V();
  const _z = V();
  const _m = new THREE.Matrix4();
  const qRacket = new THREE.Quaternion();
  let last = null;
  let ballW = null; // 지금 공 위치(월드), 서버가 손에 들고 있는지 보려고
  const _inv = new THREE.Matrix4();

  function solve(p) {
    W = { root: { p: V(), q: new THREE.Quaternion() } };
    const hipsQ = qAx(Y, p.hipYaw).multiply(qAx(X, p.lean * 0.25));
    const chestQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(p.lean, p.torsoYaw, p.bend || 0, 'YXZ'));
    let hy = B.hips.y + (p.hipY - OLD_STRAIGHT) * legK;
    // 발목 목표
    const ank = {};
    for (const sd of ['L', 'R']) {
      const f = p['foot' + sd];
      ank[sd] = V(f[0], f[1] - OLD_ANKLE + B['foot' + sd].y, f[2] + B['foot' + sd].z);
    }
    // 다리가 닿도록 골반을 낮춥니다
    for (let it = 0; it < 4; it++) {
      let worst = 0;
      for (const sd of ['L', 'R']) {
        const hj = V().subVectors(B['thigh' + sd], B.hips).applyQuaternion(hipsQ).add(V(B.hips.x, hy, B.hips.z));
        worst = Math.max(worst, hj.distanceTo(ank[sd]) - LEG * 0.985);
      }
      if (worst <= 0) break;
      hy -= worst * 1.05;
    }
    W.hips = { p: V(B.hips.x, hy, B.hips.z), q: hipsQ };
    place('spine', hipsQ.clone().slerp(chestQ, 0.45));
    place('chest', chestQ);
    place('clavL', chestQ.clone().multiply(qAx(Z, -6 * RD)));
    place('clavR', chestQ.clone().multiply(qAx(Z, 6 * RD)));
    place('armL', null);
    place('armR', null);
    place('neck', chestQ);

    // 라켓 자세(예전과 같음): +y = dir, +z = face(직교화)
    _y.set(p.dir[0], p.dir[1], p.dir[2]).normalize();
    _z.set(p.face[0], p.face[1], p.face[2]);
    _z.addScaledVector(_y, -_z.dot(_y));
    if (_z.lengthSq() < 1e-6) _z.set(0, 0, 1).addScaledVector(_y, -_y.z);
    _z.normalize();
    _x.crossVectors(_y, _z);
    qRacket.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
    const hR = V(p.handR[0], p.handR[1], p.handR[2]);
    const poleR = V(-0.55, -1, -0.35).applyQuaternion(chestQ);
    const missR = gripArm('R', hR, qRacket, poleR);
    racket.position.copy(hR).add(missR);
    racket.quaternion.copy(qRacket);

    // 왼손: 라켓 위(투핸드·목)인지, 따로(토스·균형)인지
    const hL = V(p.handL[0], p.handL[1], p.handL[2]);
    const rel = V().subVectors(hL, hR);
    const s = rel.dot(_y);
    const off = rel.clone().addScaledVector(_y, -s).length();
    let shapeL;
    const poleL = V(0.55, -1, -0.35).applyQuaternion(chestQ);
    if (off < 0.06 && s > 0.04 && s < 0.34) {
      const at = racket.position.clone().addScaledVector(_y, s);
      gripArm('L', at, qRacket, poleL);
      shapeL = s < 0.17 ? 'grip' : 'relaxed';
    } else {
      // 손바닥 가운데를 목표에. 공을 들고 있으면 손바닥이 위를 봅니다.
      // 목표가 등 뒤 오른쪽이면(한 손 슬라이스의 왼팔) 팔이 몸을 뚫지 않게 왼쪽 옆으로 밀어 둡니다.
      // 등 뒤인지는 몸(root) 좌표로 정합니다. 서브처럼 상체가 크게 돌면 앞쪽 토스 자리도 가슴 좌표로는 뒤로 읽혀
      // 손이 공에서 70cm 넘게 뒤로 밀렸기 때문입니다.
      if (hL.z < 0.15) {
        const cq = W.chest.q;
        const lc = hL.clone().sub(W.chest.p).applyQuaternion(cq.clone().invert());
        if (lc.z < 0.15) {
          const need = 0.24 + Math.max(0, 0.15 - lc.z) * 0.4;
          if (lc.x < need) lc.x = need;
          hL.copy(lc.applyQuaternion(cq).add(W.chest.p));
        }
      }
      let holding = false;
      if (ballW) {
        g.updateWorldMatrix(true, false);
        _inv.copy(g.matrixWorld).invert();
        const bl = ballW.clone().applyMatrix4(_inv);
        holding = bl.distanceTo(hL) < 0.14;
      }
      const up = holding ? 1 : sstep(1.25, 1.7, hL.y) * 0.8;
      const pos = holding ? hL.clone().add(V(0, -0.004, 0)) : hL;
      const snapL = { clav: { p: W.clavL.p.clone(), q: W.clavL.q.clone() }, arm: { p: W.armL.p.clone(), q: W.armL.q.clone() } };
      // 손가락 방향: 처음엔 어깨→목표로 한 번 풀고, 그 아래팔(팔꿈치→손목) 방향으로 손을 다시 맞춰 한 번 더 풉니다.
      // 팔꿈치가 굽으면 어깨→목표 방향은 아래팔과 크게 어긋나 손목이 꺾여 보이기 때문입니다.
      let fingers = V().subVectors(hL, W.armL.p).normalize();
      for (let pass = 0; pass < 2; pass++) {
        if (pass === 1) {
          const fa = V().subVectors(W.handL.p, W.foreL.p).normalize();
          // 손목은 아래팔에서 조금만 꺾입니다(바깥 목표 쪽으로 15%)
          fingers = fa.lerp(fingers, 0.15).normalize();
          W.clavL = snapL.clav;
          W.armL = snapL.arm;
        }
        const f = fingers.clone();
        if (holding) f.lerp(V(0, 0.15, 1), 0.6).normalize();
        const palmOut = V(-0.55, -0.8, 0.1).normalize().lerp(Y, up).normalize();
        palmOut.addScaledVector(f, -palmOut.dot(f)).normalize();
        const qP = new THREE.Quaternion().setFromRotationMatrix(_m.makeBasis(V().crossVectors(f, palmOut), f, palmOut));
        const { wrist, qH } = handFromSocket('palm.L', pos, qP);
        clavReach('L', wrist);
        solveArm('L', wrist, qH, poleL);
      }
      shapeL = holding ? 'open' : 'relaxed';
    }
    if (shapeL !== handL) {
      handL = shapeL;
      h.hand('L', handL);
    }

    // 머리
    const qHead = new THREE.Quaternion().setFromEuler(new THREE.Euler(p.lean * 0.5 + (p.headPitch || 0), p.torsoYaw + (p.headYaw || 0), 0, 'YXZ'));
    place('neck', chestQ.clone().slerp(qHead, 0.45));
    place('head', qHead);

    // 다리
    for (const [sd, sx] of [['L', 1], ['R', -1]]) {
      place('thigh' + sd, null);
      const Hj = W['thigh' + sd].p;
      const pole = V(sx * 0.12, 0, 1).applyQuaternion(hipsQ);
      const { E, T } = ik2(Hj, ank[sd], R.L_THIGH, R.L_SHIN, pole);
      const a = V().subVectors(E, Hj).normalize();
      const f = V().subVectors(T, E).normalize();
      let hh = V().crossVectors(a, f);
      if (hh.lengthSq() < 1e-7) hh = V().crossVectors(a, pole.clone().negate());
      hh.normalize();
      W['thigh' + sd].q = aimQ(R.REST['thigh' + sd].dir, R.REST['thigh' + sd].up, a, hh);
      place('shin' + sd, aimQ(R.REST['shin' + sd].dir, R.REST['shin' + sd].up, f, hh));
      const yaw = p.hipYaw * 0.6 + sx * 0.12;
      // 발이 떠 있으면(달리기) 발끝을 살짝 내립니다
      const lift = clamp((p['foot' + sd][1] - OLD_ANKLE) / 0.12, 0, 1);
      place('foot' + sd, qAx(Y, yaw).multiply(qAx(X, lift * 0.45)));
      place('toe' + sd, qAx(Y, yaw).multiply(qAx(X, -lift * 0.25)));
    }

    // 뼈에 쓰기(손가락은 키트가 손 모양으로 둔 그대로)
    for (const n of BODY) {
      const w = W[n];
      if (!w) continue;
      const pq = W[PARENT[n]].q;
      bones[n].quaternion.copy(pq).invert().multiply(w.q);
    }
    bones.hips.position.copy(W.hips.p);
  }

  return {
    group: g,
    racket,
    human: h,
    // 동작 키만 받아 두고, 그릴 때(apply) 한 번 풉니다. 빨리 감기 중에는 풀지 않습니다.
    pose(p) {
      last = p;
    },
    get last() {
      return last;
    },
    setBall(pos) {
      ballW = pos;
    },
    apply() {
      if (last) solve(last);
    },
    dispose() {
      bandGeo.dispose();
      bandMat.dispose();
      racket.traverse((m) => {
        if (m.geometry) m.geometry.dispose();
      });
      for (const m of racket.userData.mats) {
        if (m.map && !racket.userData.shared.includes(m.map)) m.map.dispose();
        m.dispose();
      }
      h.dispose();
    }
  };
}
