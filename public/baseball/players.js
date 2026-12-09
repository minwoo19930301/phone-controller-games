// 홈런 더비 선수. 공통 사람 키트(/common/human.js)의 매끈한 한 덩어리 몸에 야구 자세를 입힙니다.
// 키트 움직임에는 타격·투구가 없어서, 몸 전체(root)를 돌리고 숙이고, 발·손·눈은 표시 물체(Object3D)에 IK 로 붙입니다.
// 표시 물체는 한 번만 걸고 매 프레임 자리만 옮깁니다(ik() 를 다시 부르면 매번 자세를 새로 풀어서 느려짐).
// 좌표: 선수 틀(frame) 안에서 +z 가 몸 앞, +x 가 몸 왼쪽, 단위 m. 게임은 틀의 자리·방향만 정합니다.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeHuman } from '/common/human.js';

const Y = new THREE.Vector3(0, 1, 0);
const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _m = new THREE.Matrix4();

// y 축과 z 축(대략)으로 회전을 만듭니다. z 는 y 에 수직하게 다듬습니다.
function basisQ(y, z, out = new THREE.Quaternion()) {
  const yy = _v.copy(y).normalize();
  const zz = _v2.copy(z).addScaledVector(yy, -z.dot(yy));
  if (zz.lengthSq() < 1e-8) zz.set(1, 0, 0).addScaledVector(yy, -yy.x);
  zz.normalize();
  const xx = new THREE.Vector3().crossVectors(yy, zz);
  _m.makeBasis(xx, yy, zz);
  return out.setFromRotationMatrix(_m);
}

// ---------- 키프레임 ----------
export function lerpPose(keys, t) {
  let i = 0;
  while (i < keys.length - 2 && t > keys[i + 1].t) i++;
  const a = keys[i];
  const b = keys[i + 1];
  let u = (t - a.t) / (b.t - a.t);
  u = Math.max(0, Math.min(1, u));
  u = u * u * (3 - 2 * u);
  const out = {};
  for (const k of Object.keys(a)) {
    if (k === 't') continue;
    const va = a[k];
    const vb = b[k];
    out[k] = Array.isArray(va) ? va.map((x, j) => x + (vb[j] - x) * u) : va + (vb - va) * u;
  }
  return out;
}

function fillKeys(keys) {
  for (let i = 1; i < keys.length; i++) {
    for (const k of Object.keys(keys[i - 1])) if (!(k in keys[i])) keys[i][k] = keys[i - 1][k];
  }
  return keys;
}

// 우타자. 몸 앞(+z)이 홈플레이트, 왼쪽(+x)이 투수 쪽입니다.
// hipY 는 서 있을 때(0.95)보다 얼마나 낮은지만 씁니다. foot 는 발목 자리(바닥 + 0.07), grip 은 아래 손(왼손), dir 은 방망이 방향.
// fyL·fyR 은 발끝 방향(라디안, 왼쪽으로 돌면 +), toeR 은 뒷발 뒤꿈치 들기(라디안).
export const BAT_KEYS = fillKeys([
  { t: 0, hipY: 0.85, hipYaw: 0, torsoYaw: -0.2, lean: 0.2, headYaw: 1.35,
    footL: [0.38, 0.07, 0.04], footR: [-0.33, 0.07, 0], grip: [-0.2, 1.4, 0.16], dir: [-0.28, 0.88, -0.38], fyL: 0.15, fyR: 0, toeR: 0 },
  { t: 0.3, hipYaw: -0.22, torsoYaw: -0.45, footL: [0.3, 0.2, 0.04], grip: [-0.3, 1.42, 0.06], dir: [-0.12, 0.72, -0.68] },
  { t: 0.5, hipY: 0.82, hipYaw: 0.95, torsoYaw: 0.8, lean: 0.24, headYaw: 0.9,
    footL: [0.5, 0.07, 0.06], grip: [0.04, 1.08, 0.36], dir: [-0.1, -0.16, 0.98], fyL: 0.5, fyR: 0.7, toeR: 0.35 },
  { t: 0.66, hipYaw: 1.2, torsoYaw: 1.3, grip: [0.3, 1.14, 0.3], dir: [0.86, 0.02, 0.5], fyR: 1.0, toeR: 0.6 },
  { t: 1, hipY: 0.87, hipYaw: 1.35, torsoYaw: 1.75, lean: 0.06, headYaw: 0.6,
    footR: [-0.25, 0.12, 0.08], grip: [0.08, 1.55, -0.08], dir: [-0.55, 0.38, -0.74], fyL: 0.7, fyR: 1.25, toeR: 0.9 }
]);

// 우완 투수. 몸 앞(+z)이 홈 쪽입니다. 손은 [자리], 손가락 방향 f, 손등 방향 d.
export const PITCH_KEYS = fillKeys([
  { t: 0, hipY: 0.95, hipYaw: 0, torsoYaw: 0, lean: 0.06, headYaw: 0,
    footL: [0.17, 0.07, 0.08], footR: [-0.15, 0.07, 0], handR: [-0.04, 1.22, 0.22], handL: [0.06, 1.22, 0.24],
    fR: [0.45, 0.2, 1], dR: [-1, 0, 0.3], fL: [-0.1, 1, 0.3], dL: [1, 0, 0.2], fyL: 0.2, fyR: -0.1, toeR: 0 },
  { t: 0.35, hipYaw: -1.25, torsoYaw: -1.35, headYaw: 0,
    footL: [0.02, 0.62, 0.12], handR: [0.0, 1.38, 0.05], handL: [0.06, 1.38, 0.08], fyL: -1.2, fyR: -1.3 },
  { t: 0.65, hipY: 0.84, hipYaw: -0.9, torsoYaw: -1.3,
    footL: [0.05, 0.09, 0.72], footR: [-0.1, 0.07, -0.05], handR: [-0.18, 1.5, -0.62], handL: [0.12, 1.45, 0.55],
    fR: [-0.3, -0.1, -1], dR: [0, 1, 0], fL: [0, 0.3, 1], dL: [1, 0.2, 0], fyL: -0.3, fyR: -1.3 },
  { t: 0.86, hipYaw: 0.15, torsoYaw: -0.35, lean: 0.18, handR: [-0.4, 1.85, -0.25], handL: [0.24, 1.36, 0.52],
    fR: [0, 1, -0.25], dR: [0, 0.25, 1], fL: [0.05, 0.3, 1], dL: [0.25, 1, -0.3], fyL: -0.1, fyR: -0.9 },
  { t: 1, hipY: 0.82, hipYaw: 0.4, torsoYaw: 0.5, lean: 0.45,
    footL: [0.05, 0.07, 0.8], footR: [-0.1, 0.24, -0.1], handR: [-0.25, 1.72, 0.62], handL: [0.3, 1.1, 0.15],
    fR: [0, 0.8, 0.6], dR: [0, 0.6, -0.8], fL: [-0.2, 1, 0], dL: [1, 0, 0], fyL: 0, fyR: -0.6, toeR: 0.7 },
  { t: 1.4, hipY: 0.8, hipYaw: 0.6, torsoYaw: 0.95, lean: 0.75,
    footR: [-0.05, 0.12, 0.35], handR: [0.35, 0.75, 0.55], handL: [0.3, 1.0, 0.0],
    fR: [0.4, -1, 0.2], dR: [0, 0, 1], fL: [0, 1, 0.2], dL: [1, 0, -0.2], fyR: 0.2, toeR: 1.0 }
]);

// 야수 준비 자세(무릎 굽히고 글러브를 무릎 앞에)
export const READY = { hipY: 0.74, hipYaw: 0, torsoYaw: 0, lean: 0.55, headYaw: 0,
  footL: [0.32, 0.07, 0.08], footR: [-0.32, 0.07, 0], handR: [-0.16, 0.6, 0.48], handL: [0.15, 0.56, 0.5],
  fR: [0, -1, 0.35], dR: [-0.3, 0, -1], fL: [0, -0.6, 1], dL: [0, 0.6, -1], fyL: 0.3, fyR: -0.3, toeR: 0 };
// 주자: 두 손을 무릎 위에 얹고 리드
export const LEAD = { hipY: 0.78, hipYaw: 0, torsoYaw: 0, lean: 0.5, headYaw: 0,
  footL: [0.36, 0.07, 0.02], footR: [-0.36, 0.07, 0], handR: [-0.19, 0.56, 0.3], handL: [0.19, 0.56, 0.3],
  fR: [0, -1, 0.4], dR: [-0.2, 0.3, 1], fL: [0, -1, 0.4], dL: [0.2, 0.3, 1], fyL: 0.4, fyR: -0.4, toeR: 0 };
// 잡으러 달려간 뒤 두 손 위로
export const CATCH = { ...READY, hipY: 0.92, lean: 0.1, handL: [0.15, 1.95, 0.32], handR: [-0.05, 1.88, 0.34],
  fL: [0, 1, 0.2], dL: [0, 0.2, -1], fR: [0, 1, 0.1], dR: [0, 0, -1], fyL: 0.1, fyR: -0.1 };

// ---------- 캔버스 텍스처 ----------
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
// 결정적 난수(사진마다 같은 무늬)
function rnd(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

// ---------- 방망이 ----------
// 손잡이 끝(노브)이 원점, +y 가 배럴 쪽. 길이 0.86m.
const BAT_LEN = 0.862;
let BAT_SHARED = null;
function batShared() {
  if (BAT_SHARED) return BAT_SHARED;
  // 옆모습(반지름, 높이). 길이를 따라 고르게 다시 찍어 텍스처 v 가 길이와 같게 합니다.
  const prof = [[0, 0], [0.012, 0.0], [0.026, 0.002], [0.0305, 0.008], [0.03, 0.014], [0.022, 0.021], [0.0165, 0.03], [0.0143, 0.06],
    [0.0137, 0.2], [0.0142, 0.26], [0.0165, 0.34], [0.0205, 0.42], [0.025, 0.5], [0.0295, 0.58], [0.0322, 0.66],
    [0.0335, 0.74], [0.0337, 0.8], [0.0333, 0.835], [0.0318, 0.85], [0.0285, 0.858], [0.018, 0.8615], [0, 0.862]];
  const pts = [];
  for (let i = 0; i < prof.length - 1; i++) {
    const a = prof[i];
    const b = prof[i + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.012));
    for (let k = 0; k < n; k++) pts.push(new THREE.Vector2(a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n));
  }
  pts.push(new THREE.Vector2(0, BAT_LEN));
  const geo = new THREE.LatheGeometry(pts, 48);
  // uv.v 를 높이로 바꿉니다(0=노브, 1=끝)
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setY(i, pos.getY(i) / BAT_LEN);
  // 나뭇결·손잡이 테이프·상표 도장
  const W = 512;
  const H = 1024;
  const map = canvasTex(W, H, (g) => {
    const r = rnd(11);
    const base = g.createLinearGradient(0, 0, W, 0);
    base.addColorStop(0, '#c9935a');
    base.addColorStop(0.5, '#dcae74');
    base.addColorStop(1, '#c9935a');
    g.fillStyle = base;
    g.fillRect(0, 0, W, H);
    // 결: 길이 방향 가는 줄이 조금씩 흔들림
    for (let i = 0; i < 90; i++) {
      const x0 = r() * W;
      g.strokeStyle = `rgba(${110 + r() * 40},${62 + r() * 25},${28 + r() * 20},${0.12 + r() * 0.22})`;
      g.lineWidth = 0.6 + r() * 2.2;
      g.beginPath();
      for (let y = 0; y <= H; y += 16) {
        const x = x0 + Math.sin(y * 0.006 + i) * 6 + Math.sin(y * 0.021 + i * 3) * 2;
        y ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.stroke();
    }
    // 배럴 쪽 어두운 그을림(관목 무늬)
    const tip = g.createLinearGradient(0, H * 0.02, 0, H * 0.45);
    tip.addColorStop(0, 'rgba(70,35,15,.28)');
    tip.addColorStop(1, 'rgba(70,35,15,0)');
    g.fillStyle = tip;
    g.fillRect(0, 0, W, H * 0.45);
    // 공 맞은 자국(희미한 흰 점)
    for (let i = 0; i < 16; i++) {
      g.fillStyle = 'rgba(245,240,230,.25)';
      g.beginPath();
      g.ellipse(W * (0.15 + r() * 0.3), H * (0.12 + r() * 0.12), 3 + r() * 5, 2 + r() * 3, 0, 0, Math.PI * 2);
      g.fill();
    }
    // 손잡이 테이프(아래 0.03~0.27m): 감은 줄
    const y0 = H * (1 - 0.27 / BAT_LEN);
    const y1 = H * (1 - 0.028 / BAT_LEN);
    g.fillStyle = '#1b1c20';
    g.fillRect(0, y0, W, y1 - y0);
    g.strokeStyle = 'rgba(255,255,255,.09)';
    g.lineWidth = 3;
    for (let y = y0 - W; y < y1; y += 22) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(W, y + W * 0.35);
      g.stroke();
    }
    g.fillStyle = 'rgba(0,0,0,.5)';
    g.fillRect(0, y0 - 3, W, 4);
    // 노브 둘레 띠
    g.fillStyle = '#8a1d22';
    g.fillRect(0, H * (1 - 0.02 / BAT_LEN), W, H * (0.02 / BAT_LEN));
    // 상표 도장(배럴 아래쪽)
    g.save();
    g.translate(W * 0.25, H * (1 - 0.6 / BAT_LEN));
    g.rotate(-Math.PI / 2);
    g.fillStyle = 'rgba(20,14,10,.85)';
    g.font = '800 34px Anton, Impact, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('HRD PRO', 0, 0);
    g.strokeStyle = 'rgba(20,14,10,.8)';
    g.lineWidth = 2.5;
    g.beginPath();
    g.ellipse(0, 0, 92, 30, 0, 0, Math.PI * 2);
    g.stroke();
    g.font = '600 14px sans-serif';
    g.fillText('MAPLE  ·  271', 0, 44);
    g.restore();
  });
  map.flipY = true;
  // 거칠기: 테이프는 거칠고 나무는 매끈(초록 채널)
  const rough = canvasTex(32, 256, (g, w, h) => {
    g.fillStyle = 'rgb(0,90,0)';
    g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgb(0,235,0)';
    g.fillRect(0, h * (1 - 0.27 / BAT_LEN), w, h * (0.25 / BAT_LEN));
  }, false);
  const mat = new THREE.MeshPhysicalMaterial({ map, roughnessMap: rough, roughness: 1, metalness: 0, clearcoat: 0.55, clearcoatRoughness: 0.25 });
  BAT_SHARED = { geo, mat };
  return BAT_SHARED;
}
export function makeBat() {
  const { geo, mat } = batShared();
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  m.name = 'bat';
  return m;
}

// ---------- 글러브(야수 미트) ----------
// 손 뼈 틀에 맞춰 만듭니다: +y 손가락 방향, +z 손등, 엄지는 -x(왼손 기준). 원점은 손목.
let MITT_SHARED = null;
function mittShared() {
  if (MITT_SHARED) return MITT_SHARED;
  const parts = [];
  const lace = [];
  // 손바닥 주머니: 납작한 타원체, 손바닥 쪽(-z)은 오목
  {
    const g = new THREE.SphereGeometry(1, 28, 20);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i);
      const y = p.getY(i);
      let z = p.getZ(i);
      if (z < 0) z *= 0.35 + 0.65 * (x * x + y * y); // 주머니 오목
      x *= 1 + 0.12 * y; // 위로 갈수록 넓게
      p.setXYZ(i, x * 0.068, y * 0.09 + 0.07, z * 0.034 + 0.004);
    }
    g.computeVertexNormals();
    parts.push(g);
  }
  // 손가락 네 개: 살짝 벌어지고 손바닥 쪽으로 굽음
  const fingers = [[-0.03, 0.165, 0.118, -0.1], [0.002, 0.172, 0.13, 0.0], [0.032, 0.165, 0.122, 0.1], [0.058, 0.15, 0.1, 0.2]];
  for (const [x, y0, len, spread] of fingers) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(x, y0 - 0.05, 0.004),
      new THREE.Vector3(x + spread * 0.04, y0 + len * 0.45, -0.002),
      new THREE.Vector3(x + spread * 0.08, y0 + len * 0.85, -0.016),
      new THREE.Vector3(x + spread * 0.085, y0 + len, -0.03)
    ]);
    const tube = new THREE.TubeGeometry(curve, 14, 0.0205, 12, false);
    // 납작하게(손등 쪽 두께 줄임)
    const tp = tube.attributes.position;
    const c = new THREE.Vector3();
    for (let i = 0; i < tp.count; i++) {
      const t = Math.floor(i / 13) / 14;
      curve.getPoint(t, c);
      tp.setZ(i, c.z + (tp.getZ(i) - c.z) * 0.72);
    }
    tube.computeVertexNormals();
    parts.push(tube);
    const tipC = new THREE.SphereGeometry(0.0205, 12, 8);
    tipC.scale(1, 1, 0.72);
    const tp2 = curve.getPoint(1);
    tipC.translate(tp2.x, tp2.y, tp2.z);
    parts.push(tipC);
    // 끝 쪽 가죽끈
    const lc = new THREE.TorusGeometry(0.019, 0.0035, 6, 16);
    lc.rotateX(Math.PI / 2);
    const lp = curve.getPoint(0.86);
    lc.scale(1, 1, 0.72);
    lc.translate(lp.x, lp.y, lp.z);
    lace.push(lc);
  }
  // 엄지: 손바닥 옆에서 위로
  {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.055, 0.03, -0.004),
      new THREE.Vector3(-0.078, 0.09, -0.012),
      new THREE.Vector3(-0.085, 0.16, -0.022),
      new THREE.Vector3(-0.08, 0.205, -0.03)
    ]);
    parts.push(new THREE.TubeGeometry(curve, 14, 0.024, 12, false));
    const tip = new THREE.SphereGeometry(0.024, 12, 8);
    const tp = curve.getPoint(1);
    tip.translate(tp.x, tp.y, tp.z);
    parts.push(tip);
    const lc = new THREE.TorusGeometry(0.023, 0.0035, 6, 16);
    lc.rotateX(Math.PI / 2);
    const lp = curve.getPoint(0.8);
    lc.translate(lp.x, lp.y, lp.z);
    lace.push(lc);
  }
  // 손목 띠(손등 쪽)와 상표 단추
  {
    const band = new THREE.CylinderGeometry(0.052, 0.054, 0.034, 24, 1, true);
    band.scale(1.12, 1, 0.62);
    band.translate(0.004, 0.0, 0.006);
    parts.push(band);
    const btn = new THREE.CylinderGeometry(0.011, 0.011, 0.006, 16);
    btn.rotateX(Math.PI / 2);
    btn.translate(0.02, 0.0, 0.04);
    lace.push(btn);
  }
  // 가장자리 엮은 끈(검지~엄지 사이 망)
  const webPts = [];
  for (let i = 0; i <= 6; i++) {
    const u = i / 6;
    webPts.push(new THREE.Vector3(-0.034 - 0.044 * u, 0.12 + 0.07 * Math.sin(u * Math.PI * 0.9) + 0.05 * u, -0.018 - 0.006 * u));
  }
  const web = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(webPts), 18, 0.016, 8, false);
  web.scale(1, 1, 0.5);
  lace.push(web);
  for (let i = 0; i < 4; i++) {
    const y = 0.12 + i * 0.028;
    const s = new THREE.CylinderGeometry(0.0028, 0.0028, 0.05, 6);
    s.rotateZ(Math.PI / 2);
    s.translate(-0.058, y, -0.02);
    lace.push(s);
  }
  const strip = (gs) => gs.map((g) => {
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    return g.index ? g.toNonIndexed() : g;
  });
  const leatherGeo = mergeGeometries(strip(parts));
  const laceGeo = mergeGeometries(strip(lace));
  // 가죽 결(작은 주름 점)과 바늘땀
  const leatherMap = canvasTex(256, 256, (g, w, h) => {
    const r = rnd(5);
    g.fillStyle = '#8a4b22';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = r() < 0.5 ? 'rgba(60,28,10,.18)' : 'rgba(190,120,70,.12)';
      g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2);
    }
    g.strokeStyle = 'rgba(240,220,180,.55)';
    g.setLineDash([4, 4]);
    g.lineWidth = 1.5;
    for (let x = 16; x < w; x += 64) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, h);
      g.stroke();
    }
  });
  leatherMap.wrapS = leatherMap.wrapT = THREE.RepeatWrapping;
  const leather = new THREE.MeshPhysicalMaterial({ map: leatherMap, roughness: 0.55, metalness: 0, sheen: 0.4, sheenRoughness: 0.6, sheenColor: new THREE.Color('#c88a5a'), clearcoat: 0.25, clearcoatRoughness: 0.5 });
  const laceMat = new THREE.MeshStandardMaterial({ color: '#4a2410', roughness: 0.7 });
  MITT_SHARED = { leatherGeo, laceGeo, leather, laceMat };
  return MITT_SHARED;
}
function makeMitt(color) {
  const S = mittShared();
  const g = new THREE.Group();
  const mat = color ? S.leather.clone() : S.leather;
  if (color) mat.color.set(color);
  const a = new THREE.Mesh(S.leatherGeo, mat);
  const b = new THREE.Mesh(S.laceGeo, S.laceMat);
  a.castShadow = true;
  g.add(a, b);
  g.name = 'mitt';
  return g;
}

// ---------- 타자 헬멧 ----------
// 머리 소켓 틀(+z 얼굴 앞, +x 몸 왼쪽). 우타자는 투수 쪽 왼쪽 귀를 덮습니다.
const HELMET_GEO = {};
function helmetGeo(r) {
  const key = r.toFixed(3);
  if (HELMET_GEO[key]) return HELMET_GEO[key];
  // 껍질: 구의 위쪽 60% 를 앞뒤로 늘리고 뒤쪽은 조금 더 내림
  const shell = new THREE.SphereGeometry(r, 48, 28, 0, Math.PI * 2, 0, Math.PI * 0.62);
  {
    const p = shell.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      let y = p.getY(i);
      const z = p.getZ(i);
      const back = Math.max(0, -z / r);
      const side = Math.abs(x) / r;
      if (y < r * 0.4) y -= r * (0.22 * back * back + 0.1 * side * side) * (1 - y / (r * 0.4));
      p.setXYZ(i, x * 1.0, y, z * 1.1);
    }
    shell.computeVertexNormals();
  }
  // 아래 가장자리 말린 테두리
  const rimPts = [];
  {
    const p = shell.attributes.position;
    const ring = 48 + 1;
    const last = p.count - ring;
    for (let i = 0; i < 48; i++) rimPts.push(new THREE.Vector3(p.getX(last + i), p.getY(last + i), p.getZ(last + i)));
  }
  const rim = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rimPts, true), 96, r * 0.045, 8, true);
  // 귀 덮개(왼쪽 +x): 귀 옆에서 바깥으로 볼록한 조각
  const flap = new THREE.SphereGeometry(r * 0.6, 28, 18, Math.PI * 0.62, Math.PI * 0.76, Math.PI * 0.22, Math.PI * 0.62);
  flap.scale(0.62, 1.0, 1.0);
  flap.translate(r * 0.56, -r * 0.6, -r * 0.08);
  // 챙: 앞쪽 짧은 초승달 판, 앞으로 조금 숙임
  const brimS = new THREE.Shape();
  const bw = r * 0.92;
  brimS.moveTo(-bw, 0);
  brimS.quadraticCurveTo(0, r * 0.95, bw, 0);
  brimS.quadraticCurveTo(0, r * 0.3, -bw, 0);
  const brim = new THREE.ExtrudeGeometry(brimS, { depth: r * 0.03, bevelEnabled: true, bevelThickness: r * 0.018, bevelSize: r * 0.018, bevelSegments: 2, curveSegments: 24 });
  brim.rotateX(Math.PI / 2 + 0.18);
  brim.translate(0, -r * 0.1, r * 0.82);
  const strip = (g) => {
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    return g.index ? g.toNonIndexed() : g;
  };
  const geo = mergeGeometries([strip(shell), strip(flap), strip(brim)]);
  // 상표 조각: 오른쪽 옆(-x)을 가운데로 한 구면 조각, uv 0~1 이 조각 하나
  const decal = new THREE.SphereGeometry(r * 1.004, 12, 12, -Math.PI * 0.14, Math.PI * 0.28, Math.PI * 0.27, Math.PI * 0.26);
  HELMET_GEO[key] = { geo, rim: strip(rim), decal, r };
  return HELMET_GEO[key];
}
const helmetDecalTex = {};
function helmetDecal(color) {
  if (helmetDecalTex[color]) return helmetDecalTex[color];
  const t = canvasTex(128, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(w / 2, h / 2, w * 0.42, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = color;
    g.font = '400 78px Anton, Impact, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('H', w / 2, h / 2 + 4);
  });
  helmetDecalTex[color] = t;
  return t;
}
function makeHelmet(color, r) {
  const G = helmetGeo(r);
  const g = new THREE.Group();
  g.name = 'helmet';
  const shellMat = new THREE.MeshPhysicalMaterial({ color, roughness: 0.22, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.06 });
  const shell = new THREE.Mesh(G.geo, shellMat);
  shell.castShadow = true;
  const rim = new THREE.Mesh(G.rim, new THREE.MeshStandardMaterial({ color: '#141518', roughness: 0.6 }));
  g.add(shell, rim);
  // 상표: 껍질 위에 붙는 구면 조각(평면 스티커가 뜨지 않게). 오른쪽 옆(포수 쪽)과 뒤.
  const dmat = new THREE.MeshPhysicalMaterial({ map: helmetDecal(color), transparent: true, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.06, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const side = new THREE.Mesh(G.decal, dmat);
  side.scale.set(1, 1, 1.1);
  g.add(side);
  const back = new THREE.Mesh(G.decal, dmat);
  back.rotation.y = -Math.PI / 2;
  back.scale.set(1.1, 1, 1);
  back.position.y = r * 0.08;
  g.add(back);
  return g;
}

// ---------- 등번호 ----------
// 야구 상의(바지에 넣어 입고 벨트가 보이는 polo)에는 키트 등번호가 없어서, 등 소켓에 등 곡면을 따라 휜 얇은 조각을 붙입니다.
// 소켓(가슴 뼈, 높이 1.33m 의 등 겉, +z 뒤쪽) 아래 8cm 가 번호 가운데입니다.
let NUM_GEO = null;
const NUM_TEX = new Map();
function numberGeo() {
  if (NUM_GEO) return NUM_GEO;
  const R = 0.21;
  const g = new THREE.CylinderGeometry(R, R, 0.2, 14, 1, true, -0.58, 1.16);
  g.translate(0, 0, -R);
  NUM_GEO = g;
  return g;
}
function numberTex(num, fill, edge) {
  const key = num + fill + edge;
  if (NUM_TEX.has(key)) return NUM_TEX.get(key);
  const t = canvasTex(256, 208, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.font = '400 186px Anton, Impact, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineWidth = 16;
    g.strokeStyle = edge;
    g.strokeText(String(num), w / 2, h / 2 + 6);
    g.fillStyle = fill;
    g.fillText(String(num), w / 2, h / 2 + 6);
  });
  NUM_TEX.set(key, t);
  return t;
}
function addBackNumber(h, num, fill, edge) {
  const mat = new THREE.MeshStandardMaterial({ map: numberTex(num, fill, edge), alphaTest: 0.45, roughness: 0.62, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const m = new THREE.Mesh(numberGeo(), mat);
  m.name = 'back-number';
  m.position.set(0, -0.085, 0.006);
  m.rotation.x = 0.06; // 등 아래쪽이 조금 앞으로 들어감
  h.socket('back').add(m);
  return m;
}

// ---------- 무릎 아래 양말(야구 바지) ----------
// 키트 바지(trousers)는 발목까지 덮어 팀 색 양말이 안 보입니다. 바인드 기하에서 무릎 아래 바지 꼭짓점을
// 다리 축 쪽으로 좁혀(맨다리 + 양말 두께) 양말 색으로 칠합니다. 위쪽 바지가 그대로 넓어서 무릎 밑에 바지 끝이 접혀 내려온 모양이 됩니다.
// 맨다리 반지름(앞, 옆) 표는 키트(human.js LEG_BARE)와 같은 값입니다. s 는 고관절에서 다리 축을 따라 잰 거리(m).
const LEG_BARE = [[0.42, 0.0465, 0.047], [0.47, 0.047, 0.0475], [0.53, 0.0515, 0.049], [0.6, 0.048, 0.044], [0.66, 0.04, 0.036],
  [0.71, 0.033, 0.03], [0.74, 0.031, 0.029], [0.79, 0.031, 0.03], [0.811, 0.033, 0.032]];
const LEG_PANTS = [[0.42, 0.058, 0.0595], [0.47, 0.0575, 0.0585], [0.53, 0.0585, 0.0578], [0.6, 0.057, 0.0556], [0.66, 0.0552, 0.0542],
  [0.71, 0.0545, 0.0538], [0.74, 0.0562, 0.0552], [0.765, 0.0566, 0.0558], [0.79, 0.0578, 0.057], [0.806, 0.0585, 0.0578], [0.811, 0.0585, 0.0578]];
function tableAt(T, s, c) {
  if (s <= T[0][0]) return T[0][c];
  for (let i = 0; i < T.length - 1; i++) {
    if (s <= T[i + 1][0]) return T[i][c] + (T[i + 1][c] - T[i][c]) * ((s - T[i][0]) / (T[i + 1][0] - T[i][0]));
  }
  return T[T.length - 1][c];
}
function smoothstep(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
function sockLegs(h, pantsHex, sockHex) {
  const g = h.skin.geometry;
  const pos = g.attributes.position;
  const col = g.attributes.color;
  const si = g.attributes.skinIndex;
  const sw = g.attributes.skinWeight;
  const bones = h.skeleton.bones;
  const bindPos = (b) => new THREE.Vector3().setFromMatrixPosition(h.skeleton.boneInverses[bones.indexOf(b)].clone().invert());
  const pants = new THREE.Color(pantsHex); // 선형
  const sock = new THREE.Color(sockHex);
  const S0 = 0.5; // 양말 윗단(무릎 아래)
  const legs = ['L', 'R'].map((sd) => {
    const A = bindPos(h.bones['thigh' + sd]);
    const d = bindPos(h.bones['foot' + sd]).sub(A).normalize();
    const e1 = new THREE.Vector3(0, 0, 1).addScaledVector(d, -d.z).normalize();
    const e2 = new THREE.Vector3().crossVectors(d, e1);
    return { A, d, e1, e2, shin: bones.indexOf(h.bones['shin' + sd]), foot: [bones.indexOf(h.bones['foot' + sd]), bones.indexOf(h.bones['toe' + sd])] };
  });
  const p = new THREE.Vector3();
  const c = new THREE.Color();
  // 양말 윗단 바로 위 바지 고리를 윗단 7mm 위로 끌어내려 색 경계를 날카롭게 합니다(그 사이 삼각형이 색을 섞는 폭).
  const ringAbove = legs.map(() => -1);
  const ringBelow = legs.map(() => 9);
  const legOf = new Int8Array(pos.count).fill(-1);
  const sOf = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    c.fromBufferAttribute(col, i);
    if (Math.abs(c.r - pants.r) + Math.abs(c.g - pants.g) + Math.abs(c.b - pants.b) > 0.3) continue;
    for (let li = 0; li < 2; li++) {
      const L = legs[li];
      let wShin = 0;
      let wFoot = 0;
      for (let k = 0; k < 4; k++) {
        const b = si.getComponent(i, k);
        const w = sw.getComponent(i, k);
        if (b === L.shin) wShin += w;
        else if (b === L.foot[0] || b === L.foot[1]) wFoot += w;
      }
      if (wShin < 0.5 || wFoot > 0.25) continue;
      const s = p.fromBufferAttribute(pos, i).sub(L.A).dot(L.d);
      if (s < S0 - 0.08) continue;
      legOf[i] = li;
      sOf[i] = s;
      if (s < S0) ringAbove[li] = Math.max(ringAbove[li], s);
      else ringBelow[li] = Math.min(ringBelow[li], s);
      break;
    }
  }
  for (let i = 0; i < pos.count; i++) {
    const li = legOf[i];
    if (li < 0) continue;
    const L = legs[li];
    const s0 = sOf[i];
    const isSock = s0 >= S0;
    // 윗단 바로 위 고리(1cm 안쪽으로 같은 고리로 봄)는 첫 양말 고리 7mm 위로 내립니다.
    const top = ringBelow[li] - 0.007;
    const s = !isSock && s0 > ringAbove[li] - 0.01 ? Math.max(s0, top) : s0;
    p.fromBufferAttribute(pos, i).sub(L.A);
    const c1 = p.dot(L.e1);
    const c2 = p.dot(L.e2);
    const a = Math.atan2(c2, c1);
    const cs = Math.cos(a);
    const sn = Math.sin(a);
    let k;
    if (isSock) {
      // 양말: 맨다리 + 4.5mm
      const rB = Math.hypot(cs * (tableAt(LEG_BARE, s, 1) + 0.0045), sn * (tableAt(LEG_BARE, s, 2) + 0.0045));
      const rP = Math.hypot(cs * tableAt(LEG_PANTS, s, 1), sn * tableAt(LEG_PANTS, s, 2));
      k = rB / rP;
    } else {
      // 바지 끝은 양말 위로 살짝 부풀어 덮습니다.
      k = 1 + 0.05 * Math.exp(-(((s - top) / 0.035) ** 2));
    }
    p.copy(L.A).addScaledVector(L.d, s).addScaledVector(L.e1, c1 * k).addScaledVector(L.e2, c2 * k);
    pos.setXYZ(i, p.x, p.y, p.z);
    if (isSock) col.setXYZ(i, sock.r, sock.g, sock.b);
  }
  pos.needsUpdate = true;
  col.needsUpdate = true;
  g.computeVertexNormals();
}

// ---------- 가슴 글씨 ----------
// 앞가슴에 팀 글씨를 붙입니다. 바인드 기하의 앞가슴 면에 격자를 쏘아 붙인 얇은 판이고,
// 꼭짓점마다 가장 가까운 셔츠 꼭짓점의 뼈 가중치를 받아 몸과 같이 휩니다(SkinnedMesh, 같은 뼈대).
const SCRIPT_TEX = new Map();
function scriptTex(fill, edge) {
  const key = fill + edge;
  if (SCRIPT_TEX.has(key)) return SCRIPT_TEX.get(key);
  const t = canvasTex(512, 192, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.save();
    g.translate(w / 2, h * 0.5);
    g.transform(1, 0, -0.18, 1, 0, 0); // 기울임
    g.font = '700 158px "Brush Script MT", "Segoe Script", "Snell Roundhand", Georgia, serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    // 꼬리 밑줄(스워시)
    const swash = () => {
      g.beginPath();
      g.moveTo(-200, 56);
      g.quadraticCurveTo(10, 32, 235, 48);
      g.quadraticCurveTo(30, 57, -200, 65);
      g.closePath();
    };
    g.lineWidth = 14;
    g.strokeStyle = edge;
    g.strokeText('Derby', 0, -8);
    swash();
    g.stroke();
    g.fillStyle = fill;
    g.fillText('Derby', 0, -8);
    swash();
    g.fill();
    g.restore();
  });
  SCRIPT_TEX.set(key, t);
  return t;
}
function addChestScript(h, fill, edge) {
  const g = h.skin.geometry;
  const pos = g.attributes.position;
  const idx = g.index;
  // 키트 등 소켓(표준 키 1.33m)의 바인드 높이로 키에 맞춰 늘립니다.
  const chest = h.bones.chest;
  const chestBind = new THREE.Vector3().setFromMatrixPosition(h.skeleton.boneInverses[h.skeleton.bones.indexOf(chest)].clone().invert());
  const kY = (chestBind.y + h.socket('back').position.y) / 1.33;
  const X0 = -0.145 * kY;
  const X1 = 0.145 * kY;
  const Y0 = 1.252 * kY;
  const Y1 = 1.357 * kY;
  // 앞가슴 둘레 삼각형만 골라 둡니다.
  const tris = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const n = idx ? idx.count / 3 : pos.count / 3;
  const vi = (t, k) => (idx ? idx.getX(t * 3 + k) : t * 3 + k);
  for (let t = 0; t < n; t++) {
    const i0 = vi(t, 0);
    const i1 = vi(t, 1);
    const i2 = vi(t, 2);
    a.fromBufferAttribute(pos, i0);
    if (a.z < 0.02 || Math.abs(a.x) > 0.2 || a.y < Y0 - 0.08 || a.y > Y1 + 0.08) continue;
    b.fromBufferAttribute(pos, i1);
    c.fromBufferAttribute(pos, i2);
    tris.push([a.clone(), b.clone(), c.clone(), i0, i1, i2]);
  }
  const NX = 22;
  const NY = 6;
  const P = [];
  const UV = [];
  const SI = [];
  const SW = [];
  const ray = new THREE.Ray();
  const hit = new THREE.Vector3();
  for (let j = 0; j <= NY; j++) {
    for (let i = 0; i <= NX; i++) {
      const x = X0 + ((X1 - X0) * i) / NX;
      const y = Y0 + ((Y1 - Y0) * j) / NY;
      ray.origin.set(x, y, 1);
      ray.direction.set(0, 0, -1);
      let best = null;
      let bz = -1;
      for (const T of tris) {
        if (!ray.intersectTriangle(T[0], T[1], T[2], false, hit)) continue;
        if (hit.z > bz) {
          bz = hit.z;
          // 가장 가까운 꼭짓점의 뼈 가중치
          const d0 = hit.distanceToSquared(T[0]);
          const d1 = hit.distanceToSquared(T[1]);
          const d2 = hit.distanceToSquared(T[2]);
          best = d0 <= d1 && d0 <= d2 ? T[3] : d1 <= d2 ? T[4] : T[5];
        }
      }
      if (best == null) return null; // 앞가슴을 못 찾으면 붙이지 않습니다
      P.push(x, y, bz + 0.0028);
      UV.push(i / NX, j / NY);
      for (let k = 0; k < 4; k++) {
        SI.push(g.attributes.skinIndex.getComponent(best, k));
        SW.push(g.attributes.skinWeight.getComponent(best, k));
      }
    }
  }
  const I = [];
  for (let j = 0; j < NY; j++) {
    for (let i = 0; i < NX; i++) {
      const q = j * (NX + 1) + i;
      I.push(q, q + 1, q + NX + 1, q + 1, q + NX + 2, q + NX + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
  geo.setIndex(I);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ map: scriptTex(fill, edge), alphaTest: 0.4, roughness: 0.58, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const m = new THREE.SkinnedMesh(geo, mat);
  m.name = 'chest-script';
  m.frustumCulled = false;
  m.castShadow = false;
  h.skin.parent.add(m);
  m.bind(h.skin.skeleton, h.skin.bindMatrix);
  return m;
}

// ---------- 그림자 얼룩 ----------
let BLOB = null;
function blobShared() {
  if (BLOB) return BLOB;
  const tex = canvasTex(128, 128, (g, w, h) => {
    const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    r.addColorStop(0, 'rgba(0,0,0,.5)');
    r.addColorStop(0.5, 'rgba(0,0,0,.22)');
    r.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, w, h);
  });
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -24 });
  BLOB = { geo: new THREE.PlaneGeometry(1.1, 1.1).rotateX(-Math.PI / 2), mat };
  return BLOB;
}

// ---------- 선수 ----------
// o: { kind: 'batter'|'pitcher'|'fielder'|'runner', tier, seed, color, pants, socks, number, skin, hair }
export function makePlayer(o) {
  const frame = new THREE.Group();
  frame.name = 'player-' + o.kind;
  const glove = o.kind === 'pitcher' || o.kind === 'fielder';
  const h = makeHuman({
    tier: o.tier || 'mid',
    seed: o.seed ?? 3,
    build: { height: o.height || 1.84, bodyType: 'athletic' },
    skin: o.skin,
    hair: { style: o.hairStyle || 'short', color: o.hairColor },
    face: { expression: o.kind === 'batter' ? 'focused' : 'neutral' },
    outfit: {
      // 야구 상의: 바지에 넣어 입고 벨트가 보이게(polo). 등번호는 아래 addBackNumber 가 붙입니다.
      top: { type: 'polo', color: o.color },
      bottom: { type: 'trousers', color: o.pants || '#eeede6' },
      shoes: { type: 'sneakers', color: '#17191e' },
      headwear: o.kind === 'batter' || o.kind === 'runner' ? null : { type: 'cap', color: o.cap || o.color },
      gloves: o.kind === 'batter' ? { side: 'both', color: o.gloveColor || '#f4f4f2' } : false,
      accent: o.accent || '#f4f4f2',
      socks: o.socks || o.color,
      number: o.number,
      numberColor: o.numberColor || '#ffffff'
    },
    shadowBlob: false
  });
  frame.add(h.root);
  const edgeCol = o.numberEdge || '#' + new THREE.Color(o.color).multiplyScalar(0.45).getHexString();
  if (o.number != null) addBackNumber(h, o.number, o.numberColor || '#ffffff', edgeCol);
  // 무릎 아래 팀 색 양말, 앞가슴 글씨
  sockLegs(h, o.pants || '#eeede6', o.socks || o.color);
  const scriptFill = o.numberColor || '#ffffff';
  const darkFill = new THREE.Color(scriptFill).getHSL({}).l < 0.3;
  const script = addChestScript(h, scriptFill, darkFill ? '#eef0f2' : edgeCol);
  h.update(0);
  const HIP0 = h.bones.hips.position.y; // 키트 골반 높이(서 있을 때)

  // 그림자 얼룩은 바닥에 그대로 둡니다(몸을 숙여도 따라 기울지 않게).
  const B = blobShared();
  const blob = new THREE.Mesh(B.geo, B.mat);
  blob.position.y = 0.012;
  blob.renderOrder = -1;
  frame.add(blob);

  // 표시 물체(틀 안 좌표). 발은 바닥 점, 손은 소켓 자리·방향.
  const mk = (name) => {
    const t = new THREE.Object3D();
    t.name = name;
    frame.add(t);
    return t;
  };
  const tg = { footL: mk('footL'), footR: mk('footR'), handL: mk('handL'), handR: mk('handR'), look: mk('look') };
  h.ik('legL', tg.footL);
  h.ik('legR', tg.footR);
  h.lookAt(tg.look);

  // 손 틀: 손 뼈(바인드 = root 틀)에서 손가락·손등 방향을 재 두고, 원하는 방향으로 돌리는 회전을 만듭니다.
  const handInfo = {};
  for (const sd of ['L', 'R']) {
    const so = h.socket('hand.' + sd);
    const fingers = h.bones['middle1' + sd].position.clone().normalize();
    const dorsal = new THREE.Vector3(0, 0, 1).applyQuaternion(so.quaternion);
    const q0 = basisQ(fingers, dorsal);
    handInfo[sd] = { sockP: so.position.clone(), sockQ: so.quaternion.clone(), q0inv: q0.clone().invert(), fingers, dorsal };
  }
  // 틀 안 방향 f(손가락)·d(손등)로 손 표시의 회전을 정합니다. 자리는 소켓(쥔 손 가운데) 자리.
  function aimHand(sd, pos, f, d) {
    const I = handInfo[sd];
    const t = tg['hand' + sd];
    basisQ(V(f), V(d), _q).multiply(I.q0inv); // 손 뼈 회전
    t.quaternion.copy(_q).multiply(I.sockQ);
    t.position.copy(V(pos));
  }

  let bat = null;
  let gripL = null;
  let gripR = null;
  let mitt = null;
  let helmet = null;
  if (o.kind === 'batter') {
    bat = makeBat();
    frame.add(bat);
    gripL = new THREE.Object3D();
    gripL.position.set(0, 0.075, 0);
    gripR = new THREE.Object3D();
    gripR.position.set(0, 0.165, 0);
    gripR.rotation.y = Math.PI; // 오른손은 손등이 반대쪽
    bat.add(gripL, gripR);
    h.ik('armL', gripL, [0.3, -1, 0.4]);
    h.ik('armR', gripR, [-1, -0.7, -0.2]);
    h.hand('L', 'grip');
    h.hand('R', 'grip');
  } else {
    h.ik('armL', tg.handL, o.kind === 'pitcher' ? [1, -0.6, 0.1] : [0.6, -0.5, -1]);
    h.ik('armR', tg.handR, o.kind === 'pitcher' ? [-1, -0.25, -0.5] : [-0.6, -0.5, -1]);
    h.hand('R', o.kind === 'pitcher' ? 'pinch' : 'relaxed');
    if (o.kind === 'runner') h.hand('L', 'relaxed');
  }
  if (glove) {
    // 미트는 왼손 뼈에 바로 답니다(손 뼈 틀 = 바인드 root 틀).
    mitt = makeMitt(o.mittColor);
    const I = handInfo.L;
    // 미트 틀(+y 손가락, +z 손등, -x 엄지)을 손 뼈의 손가락·손등 방향에 맞춥니다.
    basisQ(I.fingers, I.dorsal, mitt.quaternion);
    const thumb = h.bones.thumb1L.position.clone().applyQuaternion(mitt.quaternion.clone().invert());
    if (thumb.x > 0) mitt.scale.x = -1;
    mitt.position.copy(I.fingers).multiplyScalar(-0.012);
    h.bones.handL.add(mitt);
    h.hand('L', 'open');
  }
  if (o.kind === 'batter' || o.kind === 'runner') {
    const hs = h.socket('head');
    helmet = makeHelmet(o.helmetColor || o.color, 0.128 * (h.spec.S.headS || 1));
    helmet.position.set(0, 0.03, -0.004);
    hs.add(helmet);
  }

  const S = { yaw: 0 };
  // 자세 하나를 몸에 입힙니다. p 는 위 키프레임 모양.
  function apply(p, dt) {
    // 몸 전체 회전: 골반·어깨 비틀기를 나눌 수 없어 둘을 섞습니다.
    const yaw = 0.45 * p.hipYaw + 0.55 * p.torsoYaw;
    S.yaw = yaw;
    const lean = p.lean;
    _q.setFromAxisAngle(Y, yaw);
    _q2.setFromAxisAngle(new THREE.Vector3(1, 0, 0), lean);
    h.root.quaternion.copy(_q).multiply(_q2);
    // 골반은 디딘 발들 사이 위로 옮기고(든 발은 덜 셈), 골반을 축으로 숙입니다.
    const wL = 1 / (1 + 25 * Math.max(0, p.footL[1] - 0.08));
    const wR = 1 / (1 + 25 * Math.max(0, p.footR[1] - 0.08));
    const cx = ((p.footL[0] * wL + p.footR[0] * wR) / (wL + wR)) * 0.7;
    const cz = ((p.footL[2] * wL + p.footR[2] * wR) / (wL + wR)) * 0.7 + (p.hz || 0);
    const hipY = HIP0 - (0.95 - p.hipY) * 1.05;
    _v.set(0, HIP0, 0).applyQuaternion(h.root.quaternion);
    h.root.position.set(cx - _v.x, hipY - _v.y, cz - _v.z);
    tg.footL.position.set(p.footL[0], p.footL[1] - 0.07, p.footL[2]);
    tg.footR.position.set(p.footR[0], p.footR[1] - 0.07, p.footR[2]);
    if (p.grip && bat) {
      const dir = V(p.dir).normalize();
      // 왼손 손등은 투수 쪽(+x)을 보게, 방망이 축에 수직으로
      const dors = new THREE.Vector3(1, 0.15, 0.1);
      basisQ(dir, dors, bat.quaternion);
      bat.position.copy(V(p.grip)).addScaledVector(dir, -0.075);
    } else if (p.handL) {
      aimHand('L', p.handL, p.fL, p.dL);
      aimHand('R', p.handR, p.fR, p.dR);
    }
    h.update(dt);
    // 발: 바닥에 평평하게, 정한 방향으로(뒤꿈치 들기는 발끝 내리기)
    h.root.updateMatrixWorld(true);
    frame.getWorldQuaternion(_q2);
    for (const sd of ['L', 'R']) {
      const fy = (sd === 'L' ? p.fyL : p.fyR) || 0;
      const lift = (p['foot' + sd][1] - 0.07);
      let pitch = sd === 'R' ? p.toeR || 0 : 0;
      if (lift > 0.06 && sd === 'L') pitch = Math.min(0.5, lift * 0.8);
      const want = _q.copy(_q2).multiply(new THREE.Quaternion().setFromAxisAngle(Y, fy)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), pitch));
      const shinW = h.bones['shin' + sd].getWorldQuaternion(new THREE.Quaternion());
      h.setBone('foot' + sd, shinW.invert().multiply(want));
    }
  }

  return {
    frame,
    group: frame,
    human: h,
    bat,
    mitt,
    helmet,
    tg,
    HIP0,
    apply,
    // 머리가 볼 곳(월드)
    look(worldPoint) {
      tg.look.position.copy(frame.worldToLocal(_v.copy(worldPoint)));
    },
    // 공을 쥔 자리(월드): 오른손 소켓에서 손바닥 쪽으로 조금
    ballPoint(out = new THREE.Vector3()) {
      h.socket('palm.R').getWorldPosition(out);
      const n = new THREE.Vector3(0, 0, 1).applyQuaternion(h.socket('palm.R').getWorldQuaternion(new THREE.Quaternion()));
      return out.addScaledVector(n, 0.035);
    },
    setRun(on) {
      if (on) {
        h.ik('legL', null);
        h.ik('legR', null);
        h.ik('armL', null);
        h.ik('armR', null);
        h.setBone('footL', null);
        h.setBone('footR', null);
        h.root.position.set(0, 0, 0);
        h.root.quaternion.identity();
      } else {
        h.ik('legL', tg.footL);
        h.ik('legR', tg.footR);
        h.ik('armL', tg.handL, [0.6, -0.5, -1]);
        h.ik('armR', tg.handR, [-0.6, -0.5, -1]);
      }
    },
    dispose() {
      if (script) {
        script.geometry.dispose();
        script.material.dispose();
        script.removeFromParent();
      }
      h.dispose();
      frame.removeFromParent();
    }
  };
}
