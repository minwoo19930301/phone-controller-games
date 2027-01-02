// 버거 크루 사람 모형 어댑터(명세 10장). 게임의 다른 곳은 사람을 이 파일의 API 로만 다룹니다.
// 지금은 깔끔한 임시 사람: 부위 종류마다 InstancedMesh 하나(몸통·앞치마·머리·머리카락·모자 셋·팔다리·손·신발·눈·입·쟁반·종이봉투·안경·가방·폰)
// 라서 사람이 39명이어도 그리기 호출은 20개 안팎입니다. 나중에 /common/human.js 키트로 바꿔도 다른 파일은 그대로입니다.
// 약속: 미터, 발 사이가 원점, +Y 위, +Z 가 보는 쪽, +X 는 그 사람의 왼쪽. 씨앗으로만 정해지고 Math.random·Date 없음.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const ACTORS_API = 1;

const SKIN = ['#f6d2b8', '#eebf9b', '#d9a27c', '#b97f57', '#8d5a3b', '#f3c7a5'];
const HAIR = ['#2b1d14', '#4a3020', '#6b4a2a', '#1b1b1f', '#a8743c', '#d8c3a0', '#8a8a8a'];
// 손님 옷 14벌: 윗옷, 바지, 신발, 겉옷(조끼·재킷, null 이면 없음), 모자 색
const PALETTES = [
  { shirt: '#e86a5b', pants: '#3a4b6a', shoe: '#f2efe8', vest: null }, // 평상복
  { shirt: '#6fb3d9', pants: '#4a4036', shoe: '#2b2622', vest: null },
  { shirt: '#f4e9d8', pants: '#2f3440', shoe: '#1d1b1b', vest: '#3a3f4a' }, // 사무실(짙은 재킷)
  { shirt: '#dfe7ef', pants: '#5a5f6a', shoe: '#3a2a20', vest: '#7a5a3a' },
  { shirt: '#8fc79a', pants: '#2d2d33', shoe: '#e8e8e8', vest: null }, // 운동복
  { shirt: '#f2b33d', pants: '#3a3f4a', shoe: '#ffffff', vest: null },
  { shirt: '#ffffff', pants: '#26324f', shoe: '#1d1b1b', vest: '#26324f' }, // 교복 느낌
  { shirt: '#f7f2e6', pants: '#6b2f35', shoe: '#2a2020', vest: '#6b2f35' },
  { shirt: '#5f6f8a', pants: '#3b3127', shoe: '#6b4a2a', vest: '#ff7a1f' }, // 공사 조끼
  { shirt: '#b56fa3', pants: '#2c2c35', shoe: '#cfc6b8', vest: null },
  { shirt: '#4f8a7a', pants: '#c9b89a', shoe: '#5a4030', vest: null },
  { shirt: '#c94f4f', pants: '#24242a', shoe: '#e9e2d4', vest: '#e8dcc6' },
  { shirt: '#e9c46a', pants: '#40536b', shoe: '#2b2b2b', vest: null },
  { shirt: '#9bb5c9', pants: '#545454', shoe: '#c9c1b2', vest: '#2f6f6a' }
];
const STAFF = { shirt: '#f4e9d8', apron: '#2f6f6a', pants: '#3a3f4a', shoe: '#2b2622', cap: '#2f6f6a' };

function srand(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const RB = (w, h, d, r, s = 2) => new RoundedBoxGeometry(w, h, d, s, r);
const merge = (list) => mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)), false);

const blushCache = new Map();
function blushOf(skin) {
  if (!blushCache.has(skin)) blushCache.set(skin, '#' + new THREE.Color(skin).lerp(new THREE.Color('#e4574a'), 0.34).getHexString());
  return blushCache.get(skin);
}

// ---------- 부위 모양(1.75 m 사람 기준) ----------
function makeGeoms() {
  const G = {};
  // 몸통: 엉덩이→허리(살짝 잘록)→가슴→둥근 어깨→목둘레 옆모양을 돌린 것 + 옷깃 고리. 가슴 쪽 넓게는 행렬로
  G.torso = (() => {
    const pr = [[0, -0.31], [0.1, -0.305], [0.155, -0.28], [0.172, -0.22], [0.166, -0.12], [0.162, -0.05], [0.178, 0.06], [0.19, 0.15], [0.188, 0.21], [0.172, 0.255], [0.135, 0.29], [0.085, 0.307], [0, 0.31]];
    const body = new THREE.LatheGeometry(pr.map(([r, y]) => new THREE.Vector2(r, y)), 18);
    const collar = new THREE.TorusGeometry(0.078, 0.018, 6, 16); collar.rotateX(Math.PI / 2); collar.translate(0, 0.3, 0.005);
    const hem = new THREE.TorusGeometry(0.163, 0.012, 5, 22); hem.rotateX(Math.PI / 2); hem.translate(0, -0.27, 0);
    return merge([body, collar, hem]);
  })();
  G.apron = (() => { const a = RB(0.3, 0.5, 0.035, 0.015); const strap = RB(0.045, 0.14, 0.02, 0.008); strap.translate(0.1, 0.29, -0.01); const s2 = strap.clone(); s2.translate(-0.2, 0, 0); return merge([a, strap, s2]); })();
  // 머리·코·귀는 같은 살색이라 한 덩어리로 묶습니다(그리기 호출이 늘지 않음).
  G.head = (() => {
    const skull = new THREE.SphereGeometry(0.155, 22, 16);
    const nose = new THREE.SphereGeometry(0.022, 10, 8); nose.scale(0.9, 1.15, 1); nose.translate(0, -0.012, 0.154);
    const ears = [1, -1].map((sd) => { const e = new THREE.SphereGeometry(0.034, 10, 8); e.scale(0.5, 1, 0.75); e.translate(sd * 0.155, -0.004, -0.004); return e; });
    return merge([skull, nose, ...ears]);
  })();
  G.hair = (() => { const h = new THREE.SphereGeometry(0.1615, 28, 12, 0, Math.PI * 2, 0, Math.PI * 0.55); h.rotateX(-0.64); return h; })();
  G.cap = (() => {
    const dome = new THREE.SphereGeometry(0.168, 16, 7, 0, Math.PI * 2, 0, Math.PI * 0.44);
    const brim = RB(0.24, 0.02, 0.16, 0.01); brim.translate(0, 0.032, 0.19); // 챙을 키움(위에서도 모자 색이 보이게)
    const btn = new THREE.SphereGeometry(0.02, 8, 6); btn.translate(0, 0.16, 0);
    return merge([dome, brim, btn]);
  })();
  G.beanie = (() => { const d = new THREE.SphereGeometry(0.166, 18, 9, 0, Math.PI * 2, 0, Math.PI * 0.52); const rim = new THREE.TorusGeometry(0.158, 0.025, 6, 22); rim.rotateX(Math.PI / 2); rim.translate(0, 0.02, 0); const pom = new THREE.SphereGeometry(0.045, 10, 8); pom.translate(0, 0.18, 0); return merge([d, rim, pom]); })();
  G.sunhat = (() => { const crown = new THREE.CylinderGeometry(0.13, 0.15, 0.12, 18); crown.translate(0, 0.07, 0); const brim = new THREE.CylinderGeometry(0.29, 0.3, 0.018, 24); const band = new THREE.CylinderGeometry(0.152, 0.152, 0.035, 18); band.translate(0, 0.03, 0); return merge([crown, brim, band]); })();
  G.limb = new THREE.CapsuleGeometry(0.062, 0.18, 3, 8); // 팔(길이 0.3)
  G.leg = new THREE.CapsuleGeometry(0.088, 0.244, 3, 9); // 다리 마디(길이 0.42)
  G.hand = (() => { const h = new THREE.SphereGeometry(0.066, 10, 8); h.scale(1, 0.9, 1.15); const th = new THREE.CapsuleGeometry(0.022, 0.04, 2, 6); th.rotateX(1.1); th.translate(0, 0.012, 0.06); return merge([h, th]); })();
  G.shoe = (() => { const s = RB(0.125, 0.085, 0.25, 0.035, 1); s.translate(0, 0.0425, 0.04); const sole = RB(0.13, 0.025, 0.255, 0.01, 1); sole.translate(0, 0.012, 0.04); return merge([s, sole]); })();
  // 눈동자와 눈썹은 한 덩어리, 눈빛(흰 점)과 볼은 따로
  G.eye = (() => {
    const ball = new THREE.SphereGeometry(0.022, 12, 10); ball.scale(1, 1.25, 0.65);
    const brow = new THREE.CapsuleGeometry(0.0065, 0.036, 2, 6); brow.rotateZ(Math.PI / 2); brow.translate(0, 0.04, 0.002);
    return merge([ball, brow]);
  })();
  G.glint = new THREE.SphereGeometry(0.007, 6, 5);
  G.blush = (() => merge([1, -1].map((sd) => {
    const c = new THREE.SphereGeometry(0.026, 10, 8); c.scale(1, 0.65, 0.2); c.rotateY(sd * 0.6); c.translate(sd * 0.087, -0.03, 0.125); return c;
  })))();
  G.mouth = new THREE.TorusGeometry(0.035, 0.009, 5, 12, Math.PI); // 웃는 호(뒤집으면 찡그림)
  G.tray = (() => {
    const W = 0.8, D = 0.6, lip = 0.03, h = 0.06;
    const base = RB(W, 0.035, D, 0.016);
    const parts = [base];
    const p = (g, x, y, z) => { g.translate(x, y, z); parts.push(g); };
    p(RB(W, h, lip, 0.012), 0, h / 2 - 0.005, D / 2 - lip / 2);
    p(RB(W, h, lip, 0.012), 0, h / 2 - 0.005, -D / 2 + lip / 2);
    p(RB(lip, h, D, 0.012), W / 2 - lip / 2, h / 2 - 0.005, 0);
    p(RB(lip, h, D, 0.012), -W / 2 + lip / 2, h / 2 - 0.005, 0);
    const g = merge(parts); g.translate(0, -0.0175, 0); return g;
  })();
  G.bag = (() => { const b = RB(0.2, 0.25, 0.13, 0.015); b.translate(0, -0.15, 0); const fold = RB(0.205, 0.03, 0.135, 0.008); fold.translate(0, -0.03, 0); const handle = new THREE.TorusGeometry(0.05, 0.008, 4, 10, Math.PI); handle.translate(0, -0.03, 0); return merge([b, fold, handle]); })();
  G.glasses = (() => { const l = new THREE.TorusGeometry(0.032, 0.007, 5, 14); l.translate(0.055, 0, 0); const r = l.clone(); r.translate(-0.11, 0, 0); const br = RB(0.04, 0.008, 0.008, 0.003, 1); return merge([l, r, br]); })();
  G.pack = (() => { const b = RB(0.3, 0.36, 0.14, 0.05); const p2 = RB(0.22, 0.14, 0.06, 0.03); p2.translate(0, -0.08, -0.08); return merge([b, p2]); })();
  G.phone = RB(0.075, 0.14, 0.014, 0.008);
  G.blob = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  return G;
}

const PARTS = ['torso', 'apron', 'head', 'hair', 'cap', 'beanie', 'sunhat', 'limb', 'leg', 'hand', 'shoe', 'eye', 'glint', 'blush', 'mouth', 'tray', 'bag', 'glasses', 'pack', 'phone'];
const PER = { torso: 1, apron: 1, head: 1, hair: 1, cap: 1, beanie: 1, sunhat: 1, limb: 5, leg: 5, hand: 2, shoe: 2, eye: 2, glint: 2, blush: 1, mouth: 1, tray: 1, bag: 1, glasses: 1, pack: 1, phone: 1 };

export function createActorSystem(scene, opts = {}) {
  const max = Math.max(8, opts.maxActors || 48);
  const shadows = opts.shadows !== false;
  const G = makeGeoms();
  const mats = {
    cloth: new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0 }),
    skin: new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0 }),
    gloss: new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0 }),
    dark: new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.1 }),
    paper: new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 })
  };
  const matOf = { torso: 'cloth', apron: 'cloth', head: 'skin', hair: 'cloth', cap: 'cloth', beanie: 'cloth', sunhat: 'cloth', limb: 'cloth', leg: 'cloth', hand: 'skin', shoe: 'gloss', eye: 'dark', glint: 'gloss', blush: 'skin', mouth: 'dark', tray: 'gloss', bag: 'paper', glasses: 'dark', pack: 'cloth', phone: 'dark' };
  const mesh = {};
  for (const p of PARTS) {
    const m = new THREE.InstancedMesh(G[p], mats[matOf[p]], max * PER[p]);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.setColorAt(0, new THREE.Color(1, 1, 1));
    m.instanceColor.setUsage(THREE.DynamicDrawUsage);
    m.count = 0;
    m.frustumCulled = false;
    m.castShadow = shadows && !['eye', 'glint', 'blush', 'mouth', 'glasses', 'phone'].includes(p);
    m.receiveShadow = true;
    m.name = `actor-${p}`;
    scene.add(m);
    mesh[p] = m;
  }
  const actors = new Set();
  let idSeq = 0;

  // ---------- 행렬 도구 ----------
  const M = () => new THREE.Matrix4();
  const tmp = { a: M(), b: M(), c: M(), d: M(), q: new THREE.Quaternion(), v: new THREE.Vector3(), s: new THREE.Vector3(), e: new THREE.Euler() };
  const cursor = {};
  const col = new THREE.Color();
  function put(part, mat, color) {
    const m = mesh[part];
    const i = cursor[part]++;
    if (i >= m.instanceMatrix.count) return;
    m.setMatrixAt(i, mat);
    col.set(color);
    m.setColorAt(i, col);
  }
  // m = parent × T(x,y,z) × R(rx,ry,rz)
  function child(parent, x, y, z, rx = 0, ry = 0, rz = 0, out = M()) {
    tmp.e.set(rx, ry, rz, 'YXZ');
    tmp.q.setFromEuler(tmp.e);
    tmp.v.set(x, y, z);
    tmp.s.set(1, 1, 1);
    out.compose(tmp.v, tmp.q, tmp.s);
    return out.premultiply(parent);
  }
  const scaled = (m, sx, sy, sz, out = M()) => out.copy(m).multiply(tmp.d.makeScale(sx, sy, sz));

  // ---------- 사람 하나 ----------
  function makeActor(kind, o) {
    const r = srand(o.seed || ++idSeq * 7919);
    const root = new THREE.Object3D();
    root.name = `actor-root-${o.id}`;
    scene.add(root);
    const A = {
      id: o.id, role: kind, root, height: 1.75,
      // 모양
      skin: SKIN[Math.floor(r() * SKIN.length)], hairC: HAIR[Math.floor(r() * HAIR.length)], hairStyle: r(),
      shirt: '#ffffff', pants: '#3a3f4a', shoe: '#2b2622', apron: null, vest: null, capC: null, hat: null, hatC: '#ffffff', glasses: false, pack: null, packC: '#555',
      scale: 1, build: 'adult', elder: false,
      // 움직임 상태
      speed: 0, phase: r() * Math.PI * 2, carry: 'none', load: 0, leanX: 0, leanZ: 0, mood: 'neutral', seated: false, seatH: 0.46,
      act: null, actT: 0, actDur: 0, loops: new Set(), visible: true, appear: 1, look: null, phone: false, highlight: null,
      bob: 0, hand: M(), handOk: false, head: new THREE.Vector3(), breathe: r() * 10, driver: kind === 'driver', fidget: r() * 10
    };
    A.setPlacement = (x, z, heading) => { root.position.set(x, 0, z); root.rotation.set(0, heading, 0); };
    A.setLocomotion = (s) => { A.speed = s; };
    A.setCarry = (mode, load = 0) => { A.carry = mode; A.load = load; };
    A.setLean = (x, z) => { A.leanX = Math.max(-0.15, Math.min(0.15, x)); A.leanZ = Math.max(-0.15, Math.min(0.15, z)); };
    A.play = (action) => {
      const dur = { pickup: 0.22, drop: 0.22, pay: 0.7, take: 0.6, cheer: 1.3, wave: 1.2, stomp: 0.9, 'tap-foot': 1e9, eat: 1e9, spawn: 0.45, clap: 1.2 }[action] || 0.5;
      if (action === 'tap-foot' || action === 'eat') { A.loops.add(action); return dur; }
      if (A.act && A.actT < A.actDur && ['cheer', 'wave'].includes(A.act) && ['pickup', 'drop'].includes(action)) return dur; // 큰 동작 우선
      A.act = action; A.actT = 0; A.actDur = dur;
      if (action === 'spawn') A.appear = 0;
      return dur;
    };
    A.stop = (action) => { A.loops.delete(action); if (A.act === action) A.act = null; };
    A.setMood = (m) => { A.mood = m; };
    A.setSeated = (s, h = 0.46) => { A.seated = s; A.seatH = h; };
    A.lookAt = (t) => { A.look = t; };
    A.getHandAnchor = (out) => { if (!A.handOk || A.carry === 'none') return false; out.copy(A.hand); return true; };
    A.getHeadAnchor = (out) => out.copy(A.head);
    A.setHighlight = (c) => { A.highlight = c; };
    A.setVisible = (v) => { A.visible = v; };
    A.setPhone = (v) => { A.phone = v; };
    A.dispose = () => sys.remove(A);
    actors.add(A);
    return A;
  }

  // ---------- 매 화면: 자세 → 부위 행렬 ----------
  function pose(A, dt) {
    A.root.updateWorldMatrix(true, false);
    if (!A.visible) return;
    A.appear = Math.min(1, A.appear + dt / 0.3);
    const ap = A.appear < 1 ? 0.6 + 0.4 * (1 - Math.pow(1 - A.appear, 3)) + Math.sin(A.appear * Math.PI) * 0.08 : 1;
    const s = A.scale * (A.height / 1.75) * ap;
    const base = tmp.a.copy(A.root.matrixWorld).multiply(tmp.b.makeScale(s, s, s));
    const W = M().copy(base);
    // 걸음
    const sp = A.speed;
    const walkK = Math.min(1, sp / 1.4);
    const runK = Math.max(0, Math.min(1, (sp - 2.6) / 1.2));
    A.phase += dt * (sp > 0.15 ? 2.2 + sp * 1.45 : 0);
    A.breathe += dt;
    const ph = A.phase;
    const sw = Math.sin(ph);
    const amp = (0.42 + 0.22 * runK) * walkK;
    let bob = Math.abs(Math.cos(ph)) * 0.035 * walkK;
    // 동작
    let a = A.act ? A.act : null;
    let at = 0;
    if (a) { A.actT += dt; at = A.actT / A.actDur; if (at >= 1) { A.act = null; a = null; } }
    const env = a ? Math.sin(Math.min(1, at) * Math.PI) : 0;
    let hop = 0;
    if (a === 'cheer') hop = Math.max(0, Math.sin(at * Math.PI * 3)) * 0.14;
    if (a === 'stomp') hop = Math.max(0, Math.sin(at * Math.PI * 2)) * 0.06;
    if (A.mood === 'happy' && !A.seated && sp < 0.2 && !a) hop = Math.max(0, Math.sin(A.breathe * 9)) * 0.04;
    const dip = (a === 'pickup' || a === 'drop') ? -Math.sin(at * Math.PI) * 0.05 : 0;
    // 몸 기울기: 속도·쌓인 짐(뒤로)·흔들림 반대
    const lean = 0.1 * walkK + 0.12 * runK - (A.carry === 'stack' ? 0.05 + 0.08 * A.load : 0) + A.leanZ + (A.elder ? 0.16 : 0);
    const side = A.leanX;
    const breath = Math.sin(A.breathe * 1.6) * 0.008;
    // 서 있는 사람 무게 옮기기
    const sway = sp < 0.2 && !A.seated ? Math.sin(A.breathe * 0.7 + A.fidget) * (A.mood === 'waiting' || A.mood === 'impatient' ? 0.05 : 0.02) : 0;
    const legLen = 0.42;
    let hipY = A.seated ? A.seatH + 0.06 : 0.9 + bob + hop;
    if (A.driver) hipY = 0.45;
    const hip = child(W, 0, hipY, 0, 0, 0, sway * 0.5);
    // 다리
    const tap = A.loops.has('tap-foot') && sp < 0.2;
    const legs = [];
    for (const sd of [1, -1]) {
      let th = 0, kn = 0;
      if (A.seated || A.driver) { th = -1.45; kn = 1.45; }
      else if (sp > 0.15) { th = -sd * sw * amp; kn = Math.max(0, sd * Math.cos(ph + 0.6)) * (0.6 + 0.6 * runK) * walkK + 0.05; }
      if (a === 'stomp' && sd === 1) { th = -Math.max(0, Math.sin(at * Math.PI * 2)) * 0.7; kn = -th * 1.2; }
      if (tap && sd === -1) { const tt = Math.max(0, Math.sin(A.breathe * 9)); kn = tt * 0.25; th = -tt * 0.12; }
      if (a === 'cheer' && hop > 0.02) { kn = 0.5; th = -0.25; }
      const hj = child(hip, sd * 0.095, 0, 0, th - sway * sd * 0.2, 0, 0);
      const thigh = child(hj, 0, -legLen / 2, 0);
      const knee = child(hj, 0, -legLen, 0, kn);
      const shin = child(knee, 0, -legLen / 2, 0);
      const foot = child(child(knee, 0, -legLen, 0, -kn - th), 0, -0.06, 0);
      legs.push({ thigh, shin, foot });
    }
    // 몸통
    const spine = child(hip, 0, 0, 0, lean, 0, side);
    const torso = child(spine, 0, 0.28 + breath, 0);
    const chest = scaled(torso, 1.12, 1, 0.86);
    // 머리
    const neck = child(spine, 0, 0.58, 0);
    let headTilt = 0, headYaw = 0;
    if (A.phone) headTilt = 0.45;
    if (A.mood === 'impatient' && !a) headYaw = Math.sin(A.breathe * 0.9) * 0.4;
    if (a === 'eat' || A.loops.has('eat')) headTilt = 0.1;
    if (A.mood === 'angry') headTilt = -0.1;
    const head = child(neck, 0, 0.17, 0, headTilt - lean * 0.6, headYaw, 0);
    // 팔
    const arms = [];
    for (const sd of [1, -1]) {
      let ua = 0, fa = 0.15, spread = 0.08; // ua: 앞으로(+) 올림, fa: 팔꿈치 굽힘
      if (sp > 0.15) { ua = sd * sw * amp * 0.9; fa = 0.25 + 0.6 * runK; }
      if (A.carry === 'stack') { ua = 0.2; fa = 1.2; spread = 0.22; }
      if (A.carry === 'bag' && sd === -1) { ua = 0.05; fa = 0.1; }
      if (A.driver) { ua = 0.9; fa = 0.7; }
      if (A.seated && !A.driver) { ua = 0.3; fa = 0.9; }
      if (A.loops.has('eat') && sd === 1) { const e = Math.max(0, Math.sin(A.breathe * 1.5)); ua = 0.4 + e * 0.6; fa = 1.4 + e * 0.9; }
      if (A.mood === 'angry' && sp > 0.15 && A.carry === 'none') { ua = 0.35; fa = 1.9; spread = -0.05; } // 팔짱
      if (a === 'cheer') { ua = ua + (2.9 - ua) * env; fa = fa * (1 - env); spread = 0.25 * env; }
      if (a === 'wave' && sd === -1) { ua = ua + (2.6 - ua) * env; fa = 0.3 + Math.sin(at * Math.PI * 8) * 0.4 * env; spread = 0.3 * env; }
      if (a === 'pay' && sd === -1) { ua = ua + (1.2 - ua) * env; fa = fa * (1 - env) + 0.2 * env; }
      if (a === 'take') { ua = ua + (0.9 - ua) * env; fa = fa + (0.6 - fa) * env; }
      if (a === 'clap') { ua = 0.9; fa = 0.9; spread = -0.18 - Math.abs(Math.sin(at * Math.PI * 7)) * 0.1; }
      if (a === 'stomp' && A.carry === 'none') { ua = 0.3; fa = 1.8; spread = -0.05; }
      const sh = child(spine, sd * 0.215, 0.5, 0, -ua, 0, sd * spread);
      const up = child(sh, 0, -0.15, 0);
      const el = child(sh, 0, -0.29, 0, -fa);
      const lo = child(el, 0, -0.14, 0);
      const hd = child(el, 0, -0.3, 0);
      arms.push({ up, lo, hd, sd });
    }
    // 손 기준점(쌓기): (0, 1.02, 0.45) × 키/1.75, 걸음 출렁·담기 숙임
    if (A.carry === 'stack') {
      const tr = child(W, 0, 1.02 + bob * 0.6 + hop + dip, 0.45, -lean * 0.3, 0, 0);
      A.hand.copy(tr);
      A.handOk = true;
      put('tray', tr, A.trayC || A.apron || '#f4e9d8');
    } else if (A.carry === 'bag') {
      const hd = arms[1].hd;
      A.hand.copy(hd);
      A.handOk = true;
      put('bag', child(hd, 0, -0.02, 0, 0, 0, 0), '#c9a77a');
    } else A.handOk = false;
    // 머리 위 기준점
    tmp.v.set(0, 0.42, 0).applyMatrix4(head);
    A.head.copy(tmp.v);
    // ---- 부위 쓰기 ----
    put('torso', chest, A.shirt);
    if (A.apron) put('apron', child(spine, 0, 0.16, 0.166, -0.06), A.apron);
    if (A.vest) put('apron', scaled(child(spine, 0, 0.3, 0.13, -0.03), 1.18, 0.82, 1), A.vest);
    put('head', head, A.skin);
    put('limb', scaled(child(spine, 0, 0.53, 0), 1.1, 0.4, 1.1), A.skin); // 목
    const hat = A.hat;
    if (hat === 'cap') put('cap', child(head, 0, 0.062, -0.006, -0.04), A.hatC);
    else if (hat === 'beanie') put('beanie', child(head, 0, 0.066, -0.01, -0.16), A.hatC);
    else if (hat === 'sunhat') put('sunhat', child(head, 0, 0.08, 0, -0.1), A.hatC);
    // 모자 쓴 사람은 머리카락을 모자 안쪽(0.95 배, 조금 아래·뒤)으로: 모자를 뚫고 나오지 않게(리뷰 1)
    if (hat === 'cap') put('hair', scaled(child(head, 0, 0.002, -0.012), 0.98, 0.98, 0.99), A.hairC);
    else if (hat !== 'beanie' && hat !== 'sunhat') put('hair', scaled(child(head, 0, 0.005, -0.012), 1, A.hairStyle > 0.6 ? 1.08 : 1, A.hairStyle > 0.6 ? 1.12 : 1), A.hairC);
    for (const sd of [1, -1]) {
      // 화나면 눈썹 안쪽이 내려갑니다
      put('eye', child(head, sd * 0.056, 0.018, 0.141, 0, sd * 0.3, A.mood === 'angry' ? sd * 0.34 : 0), '#2b1d14');
      put('glint', child(head, sd * 0.056 + 0.007, 0.028, 0.157), '#ffffff');
    }
    put('blush', head, blushOf(A.skin));
    // 입: 기분(웃음 = 호, 화남 = 뒤집은 호, 보통 = 납작)
    const mood = A.mood;
    const mouthBase = child(head, 0, -0.056, 0.144, 0, 0, mood === 'angry' ? 0 : Math.PI);
    put('mouth', scaled(mouthBase, mood === 'happy' ? 1.1 : mood === 'angry' ? 0.9 : 0.85, mood === 'happy' ? 1 : mood === 'angry' ? 0.7 : 0.45, 1), mood === 'happy' ? '#7a2a20' : '#3b2016');
    if (A.glasses) put('glasses', child(head, 0, 0.018, 0.166), '#222');
    if (A.pack) put('pack', child(spine, 0, 0.3, -0.2), A.packC);
    if (!A.driver && !A.seated) put('leg', scaled(child(hip, 0, -0.02, 0), 2.05, 0.42, 1.45), A.pants); // 엉덩이(바지 색)
    for (const L of legs) {
      if (!A.driver) {
        put('leg', L.thigh, A.pants);
        put('leg', scaled(L.shin, 0.92, 1, 0.92), A.pants);
        put('shoe', L.foot, A.shoe);
      }
    }
    for (const R of arms) {
      put('limb', R.up, A.sleeve || A.shirt);
      put('limb', scaled(R.lo, 0.92, 1, 0.92), A.forearm || A.skin);
      put('hand', R.hd, A.skin);
    }
    if (A.phone && A.carry !== 'bag') put('phone', child(arms[1].hd, 0, 0.03, 0.04, 0.9), '#1d1d22');
  }

  const sys = {
    createWorker({ id, seed, color, accent, role = 'player', name }) {
      const A = makeActor(role, { id, seed });
      const staff = role === 'runner' || role === 'cashier';
      A.name = name;
      // 놀이 거리에서 누가 누구인지 보이게 사람·봇은 셔츠·소매를 자리 색으로, 앞치마는 크림(리뷰 1). 직원은 크림 셔츠 + 청록 앞치마 그대로
      A.shirt = staff ? STAFF.shirt : color || '#ff5a5f';
      A.apron = staff ? STAFF.apron : '#f7f1e6';
      A.trayC = staff ? '#efe4cf' : color || '#ff5a5f';
      A.pants = staff ? STAFF.pants : '#3d4250';
      A.shoe = staff ? STAFF.shoe : '#f2efe8';
      A.hat = 'cap'; A.hatC = staff ? STAFF.cap : color || '#ff5a5f';
      A.sleeve = staff ? STAFF.shirt : accent || color || '#ff5a5f';
      A.height = 1.72 + (srand(seed || 3)() - 0.5) * 0.08;
      return A;
    },
    createCustomer({ id, seed, build, palette }) {
      const A = makeActor('customer', { id, seed });
      const r = srand((seed || 1) ^ 0x5bd1e995);
      const b = build || (() => { const v = r(); return v < 0.75 ? 'adult' : v < 0.85 ? 'elder' : v < 0.95 ? 'teen' : 'kid'; })();
      const P = PALETTES[(palette ?? Math.floor(r() * PALETTES.length)) % PALETTES.length];
      A.build = b;
      A.shirt = P.shirt; A.pants = P.pants; A.shoe = P.shoe; A.vest = P.vest;
      A.height = b === 'kid' ? 1.75 : b === 'teen' ? 1.58 + r() * 0.12 : b === 'elder' ? 1.6 + r() * 0.08 : 1.64 + r() * 0.2;
      A.scale = b === 'kid' ? 0.72 : 1;
      A.elder = b === 'elder';
      if (A.elder) A.hairC = r() < 0.5 ? '#d8d4cc' : '#9a9a9a';
      const h = r();
      A.hat = h < 0.16 ? 'cap' : h < 0.26 ? 'beanie' : h < 0.33 ? 'sunhat' : null;
      A.hatC = ['#2f6f6a', '#d8432f', '#f2b33d', '#3a3f4a', '#e8dcc6', '#6fb3d9'][Math.floor(r() * 6)];
      A.glasses = r() < (A.elder ? 0.6 : 0.22);
      A.pack = r() < (b === 'teen' || b === 'kid' ? 0.6 : 0.15) ? 'pack' : null;
      A.packC = ['#3a3f4a', '#d8432f', '#2f6f6a', '#c9a77a'][Math.floor(r() * 4)];
      A.phoneUser = r() < 0.4 && b !== 'kid';
      return A;
    },
    createDriver({ id, seed }) {
      const A = makeActor('driver', { id, seed });
      const r = srand((seed || 1) ^ 0x1234567);
      const P = PALETTES[Math.floor(r() * PALETTES.length)];
      A.shirt = P.shirt; A.pants = P.pants; A.vest = P.vest;
      A.hat = r() < 0.3 ? 'cap' : null;
      A.glasses = r() < 0.3;
      A.driver = true;
      A.root.removeFromParent();
      return A;
    },
    update(dt) {
      for (const p of PARTS) cursor[p] = 0;
      for (const A of actors) pose(A, dt);
      for (const p of PARTS) {
        const m = mesh[p];
        m.count = Math.min(cursor[p], m.instanceMatrix.count);
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
    },
    remove(A) { if (!actors.has(A)) return; actors.delete(A); A.root.removeFromParent(); },
    count: () => actors.size,
    dispose() {
      for (const A of [...actors]) sys.remove(A);
      for (const p of PARTS) { mesh[p].removeFromParent(); mesh[p].dispose(); G[p].dispose(); }
      for (const m of Object.values(mats)) m.dispose();
    },
    meshes: mesh
  };
  return sys;
}
