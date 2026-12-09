// 꽝: 가까이 던졌다 감아 올릴 때 가끔 딸려 오는 물건(낡은 장화·빈 깡통·거북이).
// 크기는 m 단위이고 원점 = 줄에 매달린 곳입니다. 크기·매달린 자리는 예전 모형과 같습니다.
// 모양은 단면을 길이 방향으로 쓸어 만든 매끈한 곡면(sweep)·회전체(lathe)로 짓고, 무늬(진흙·물때·상표·등딱지)는 캔버스에 그립니다.
// 모양·재질·텍스처는 종류마다 처음 한 번만 만들어 두고 다시 씁니다(낚을 때마다 새로 만들지 않음). 재질별로 합쳐 그리기 횟수를 줄였습니다.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const JUNK = {
  boot: { name: '낡은 장화', sub: '꽝! 물에 빠진 장화가 올라왔어요', keep: true },
  can: { name: '빈 깡통', sub: '꽝! 누가 버린 깡통이에요', keep: true },
  turtle: { name: '거북이', sub: '거북이가 올라왔어요! 살살 놓아 줄게요', keep: false }
};
const KINDS = Object.keys(JUNK);
export const pickJunk = (rand = Math.random) => KINDS[Math.floor(rand() * KINDS.length) % KINDS.length];

const TAU = Math.PI * 2;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// ---------- 캔버스·난수 ----------
function cv(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  return c;
}
function tex(c, srgb = true, wrap = false) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// 잔 얼룩(밝기 흔들림) — 회색 캔버스. 색 텍스처와 요철 모두에 씁니다.
function grain(g, W, H, seed, n, lo, hi, rad = [1, 3]) {
  const q = rng(seed);
  for (let i = 0; i < n; i++) {
    const l = lo + q() * (hi - lo);
    g.fillStyle = `rgba(${l},${l},${l},${0.25 + q() * 0.35})`;
    const r = rad[0] + q() * (rad[1] - rad[0]);
    g.beginPath();
    g.ellipse(q() * W, q() * H, r, r * (0.5 + q() * 0.8), q() * TAU, 0, TAU);
    g.fill();
  }
}

// ---------- 모양 도우미 ----------
const V = (x, y, z) => new THREE.Vector3(x, y, z);
// 곡선(점 목록, Catmull-Rom)을 따라 단면을 쓸어 만든 관. sec(t) = { w, hu, hd, sq } (반폭, 위·아래 반높이, 초타원 지수)
// 단면 '위' = up 쪽. closed 면 고리. 열린 관의 양 끝은 sec 가 0 으로 줄면 둥글게 닫힙니다.
// uv: u = 둘레(0~1), v = v0 + t * vs. color(p, t, a) 가 있으면 정점 색.
function sweep(pts, sec, { seg = 24, ring = 16, up = V(0, 1, 0), closed = false, v0 = 0, vs = 1, color = null, flip = false } = {}) {
  const curve = new THREE.CatmullRomCurve3(pts, closed, 'centripetal');
  const rows = seg + 1;
  const cols = ring + 1;
  const pos = new Float32Array(rows * cols * 3);
  const uv = new Float32Array(rows * cols * 2);
  const col = color ? new Float32Array(rows * cols * 3) : null;
  const P = new THREE.Vector3();
  const T = new THREE.Vector3();
  const S = new THREE.Vector3();
  const N = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  for (let i = 0; i < rows; i++) {
    const t = i / seg;
    const tt = closed ? t % 1 : t;
    curve.getPointAt(tt, P);
    curve.getTangentAt(tt, T);
    S.crossVectors(T, up);
    if (S.lengthSq() < 1e-8) S.set(1, 0, 0);
    S.normalize();
    N.crossVectors(S, T).normalize();
    const s = sec(t);
    const sq = s.sq || 1;
    for (let j = 0; j < cols; j++) {
      const a = (j / ring) * TAU;
      const c = Math.cos(a);
      const sn = Math.sin(a);
      const cx = Math.sign(c) * Math.pow(Math.abs(c), sq);
      const sy = Math.sign(sn) * Math.pow(Math.abs(sn), sq);
      const h = sy > 0 ? s.hu : s.hd;
      tmp.copy(P).addScaledVector(S, cx * s.w).addScaledVector(N, sy * h);
      if (s.ox) tmp.addScaledVector(S, s.ox);
      if (s.oy) tmp.addScaledVector(N, s.oy);
      const k = i * cols + j;
      pos.set([tmp.x, tmp.y, tmp.z], k * 3);
      uv.set([j / ring, v0 + t * vs], k * 2);
      if (col) col.set(color(tmp, t, a), k * 3);
    }
  }
  const idx = [];
  for (let i = 0; i < seg; i++) {
    for (let j = 0; j < ring; j++) {
      const a = i * cols + j;
      const b = a + cols;
      if (flip) idx.push(a, a + 1, b, b, a + 1, b + 1);
      else idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (col) g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // 둘레 이음매(j = 0 과 j = ring)와 고리 이음매의 노멀을 평균해 줄이 안 보이게
  const n = g.attributes.normal;
  const avg = (p, q) => {
    tmp.set(n.getX(p) + n.getX(q), n.getY(p) + n.getY(q), n.getZ(p) + n.getZ(q)).normalize();
    n.setXYZ(p, tmp.x, tmp.y, tmp.z);
    n.setXYZ(q, tmp.x, tmp.y, tmp.z);
  };
  for (let i = 0; i < rows; i++) avg(i * cols, i * cols + ring);
  if (closed) for (let j = 0; j < cols; j++) avg(j, seg * cols + j);
  return g;
}
// 열린 관 양 끝을 둥글게: 끝에서 e 만큼 안쪽까지 반지름을 원호로 줄입니다.
const capR = (t, e0, e1 = e0) => {
  if (e0 > 0 && t < e0) return Math.sqrt(Math.max(0, 1 - Math.pow((e0 - t) / e0, 2)));
  if (e1 > 0 && t > 1 - e1) return Math.sqrt(Math.max(0, 1 - Math.pow((t - (1 - e1)) / e1, 2)));
  return 1;
};
const lerpK = (keys, t) => {
  // keys: [[t, v], ...] 오름차순, 매끈한 보간
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i][0]) {
      const [t0, a] = keys[i - 1];
      const [t1, b] = keys[i];
      const u = (t - t0) / (t1 - t0);
      return a + (b - a) * u * u * (3 - 2 * u);
    }
  }
  return keys[keys.length - 1][1];
};
function setColor(g, rgb) {
  const n = g.attributes.position.count;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.set(rgb, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
// 합치기 전에 속성을 맞춥니다(uv·color 가 없는 것에는 채워 넣음).
function mergeAll(list, withColor = false) {
  const gs = list.map((g) => {
    const x = g;
    if (!x.attributes.uv) x.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(x.attributes.position.count * 2), 2));
    if (withColor && !x.attributes.color) setColor(x, [1, 1, 1]);
    if (!withColor && x.attributes.color) x.deleteAttribute('color');
    if (!x.index) {
      const n = x.attributes.position.count;
      x.setIndex([...Array(n).keys()]);
    }
    for (const k of Object.keys(x.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) x.deleteAttribute(k);
    return x;
  });
  return mergeGeometries(gs);
}
const linCol = (hex) => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};

// ================================================================
// 낡은 장화: 고무 목(입구 말린 테·안쪽 어둠·뒤 손잡이 고리·옆 조임 띠와 쇠고리), 발등과 둥근 코,
// 굽이 있는 밑창(바닥 홈), 밑동에 진흙, 군데군데 물때, 입구에 걸린 물풀 두 가닥.
// ================================================================
function bootParts() {
  // 고무 잔결 + 긁힌 자국(회색 → 정점 색과 곱함)
  const rubberMap = tex(cv(256, 256, (g, W, H) => {
    g.fillStyle = '#c4c4c4';
    g.fillRect(0, 0, W, H);
    grain(g, W, H, 11, 2600, 150, 225, [0.6, 1.8]);
    const q = rng(12);
    g.lineCap = 'round';
    for (let i = 0; i < 60; i++) {
      const x = q() * W;
      const y = q() * H;
      const l = 140 + q() * 100;
      g.strokeStyle = `rgba(${l},${l},${l},.55)`;
      g.lineWidth = 0.6 + q() * 1.2;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + (q() - 0.5) * 20, y + (q() - 0.5) * 10, x + (q() - 0.5) * 40, y + (q() - 0.5) * 16);
      g.stroke();
    }
  }), true, true);
  const rubberBump = rubberMap;
  // 진흙·물때: 높이·자리에 따른 정점 색
  const olive = linCol('#4b5534');
  const mud = linCol('#4a3a26');
  const algae = linCol('#56662a');
  const mudAt = (p) => {
    const y = p.y;
    const n = 0.5 + 0.5 * Math.sin(p.x * 61 + p.z * 37) * Math.sin(p.y * 53 - p.z * 29);
    const m = smooth(-0.3, -0.38, y) * 0.85 + smooth(-0.2, -0.34, y) * 0.3 * n;
    const a = smooth(0.55, 0.9, n) * smooth(-0.05, -0.2, y) * 0.5;
    const out = [0, 0, 0];
    for (let k = 0; k < 3; k++) out[k] = olive[k] * (1 - m - a) + mud[k] * m + algae[k] * a;
    // 위쪽이 살짝 바래 밝게
    const fade = 1 + smooth(-0.15, -0.02, y) * 0.15;
    return out.map((x) => x * fade);
  };
  const rubber = [];
  // 목: 입구는 타원으로 조금 벌어지고 발목에서 좁아집니다. 뒤쪽(-z)으로 살짝 기울어짐
  const shaftPts = [V(0, -0.016, -0.004), V(0, -0.09, -0.002), V(0, -0.2, 0), V(0, -0.29, 0.004), V(0, -0.33, 0.012)];
  const shaftSec = (t) => {
    const w = lerpK([[0, 0.071], [0.12, 0.066], [0.55, 0.063], [0.85, 0.057], [1, 0.058]], t);
    return { w, hu: w * 1.1, hd: w * 1.1, sq: 0.95 };
  };
  rubber.push(sweep(shaftPts, shaftSec, { seg: 26, ring: 40, up: V(0, 0, 1), vs: 1.5, color: mudAt }));
  // 안쪽 벽(어둡게, 면을 뒤집어 안을 보게) + 바닥 막음
  const innerSec = (t) => {
    const s = shaftSec(t * 0.4);
    return { w: s.w - 0.005, hu: s.hu - 0.005, hd: s.hd - 0.005, sq: 0.95 };
  };
  rubber.push(sweep([V(0, -0.017, -0.004), V(0, -0.08, -0.002), V(0, -0.135, -0.001)], innerSec, { seg: 8, ring: 40, up: V(0, 0, 1), flip: true, color: (p) => {
    const k = 0.06 + 0.12 * smooth(-0.11, -0.02, p.y);
    return [k * 0.9, k, k * 0.75];
  } }));
  {
    const d = new THREE.CircleGeometry(0.06, 32).rotateX(-Math.PI / 2).scale(1, 1, 1.1).translate(0, -0.13, -0.001);
    rubber.push(setColor(d, [0.04, 0.045, 0.035]));
  }
  // 입구 말린 테(고리)
  {
    const L = [];
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * TAU;
      L.push(V(Math.cos(a) * 0.0685, -0.0165, -0.004 + Math.sin(a) * 0.0755));
    }
    rubber.push(sweep(L, () => ({ w: 0.0055, hu: 0.0055, hd: 0.0055 }), { seg: 60, ring: 10, closed: true, up: V(0, 1, 0), color: () => olive.map((x) => x * 1.12) }));
  }
  // 발: 뒤꿈치에서 코까지. 위는 둥글고 아래는 납작
  const footPts = [V(0, -0.343, -0.08), V(0, -0.344, -0.03), V(0, -0.345, 0.04), V(0, -0.348, 0.12), V(0, -0.35, 0.175), V(0, -0.352, 0.222)];
  rubber.push(sweep(footPts, (t) => {
    const c = capR(t, 0.1, 0.16);
    const w = lerpK([[0, 0.05], [0.2, 0.054], [0.5, 0.057], [0.75, 0.057], [1, 0.05]], t) * c;
    const hu = lerpK([[0, 0.05], [0.25, 0.062], [0.45, 0.056], [0.7, 0.04], [1, 0.032]], t) * c;
    return { w, hu, hd: 0.024 * c, sq: 0.8 };
  }, { seg: 34, ring: 32, vs: 1.2, color: mudAt }));
  // 뒤 손잡이 고리(입구 뒤)
  rubber.push(sweep([V(-0.012, -0.03, -0.078), V(-0.011, 0.003, -0.086), V(0, 0.012, -0.088), V(0.011, 0.003, -0.086), V(0.012, -0.03, -0.078)], (t) => ({ w: 0.0042 * capR(t, 0.05), hu: 0.0016, hd: 0.0016, sq: 0.6 }), { seg: 18, ring: 10, up: V(0, 0, -1), color: () => olive }));
  // 옆 조임 띠
  rubber.push(sweep([V(0.069, -0.052, -0.045), V(0.073, -0.056, -0.005), V(0.07, -0.06, 0.035)], (t) => ({ w: 0.0016, hu: 0.009 * capR(t, 0.06), hd: 0.009 * capR(t, 0.06), sq: 0.5 }), { seg: 12, ring: 10, up: V(0, 1, 0), color: () => olive.map((x) => x * 0.8) }));
  const rubberGeo = mergeAll(rubber, true);

  // 밑창: 발 모양 윤곽을 둥근 모서리로 밀어 올림(앞창 + 굽). 바닥 홈은 요철 텍스처
  const solePts = [];
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * TAU;
    const zc = Math.sin(a);
    const z = 0.075 + zc * (zc > 0 ? 0.157 : 0.162);
    const k = (z + 0.087) / 0.32;
    const w = (0.045 + 0.016 * Math.sin(Math.PI * clamp(k * 1.1, 0, 1))) * (0.92 + 0.08 * (1 - Math.abs(zc)));
    solePts.push(new THREE.Vector2(Math.cos(a) * w, z));
  }
  const soleShape = new THREE.Shape(solePts);
  const soleGeo = new THREE.ExtrudeGeometry(soleShape, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 3, curveSegments: 48 });
  soleGeo.rotateX(Math.PI / 2).translate(0, -0.372, 0);
  // 굽(뒤꿈치 아래 한 단)
  const heelShape = new THREE.Shape();
  heelShape.absarc(0, -0.035, 0.046, Math.PI * 0.08, Math.PI * 0.92, true);
  heelShape.lineTo(-0.044, 0.012);
  heelShape.lineTo(0.044, 0.012);
  const heelGeo = new THREE.ExtrudeGeometry(heelShape, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 2, curveSegments: 24 });
  heelGeo.rotateX(Math.PI / 2).translate(0, -0.386, 0);
  // 밑창 둘레 띠(살짝 밝은 갈색)
  const weltPts = solePts.map((p) => V(p.x * 1.015, -0.369, p.y * 1.01));
  const welt = sweep(weltPts, () => ({ w: 0.0042, hu: 0.0042, hd: 0.0042, sq: 0.7 }), { seg: 96, ring: 8, closed: true });
  const soleGeoAll = mergeAll([setColor(soleGeo, [1, 1, 1]), setColor(heelGeo, [1, 1, 1]), setColor(welt, [2.2, 1.6, 1.05])], true);
  const treadTex = tex(cv(128, 128, (g, W, H) => {
    g.fillStyle = '#9a9a9a';
    g.fillRect(0, 0, W, H);
    g.strokeStyle = '#2a2a2a';
    g.lineWidth = 7;
    for (let y = -16; y < H + 32; y += 32) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(W / 2, y + 18);
      g.lineTo(W, y);
      g.stroke();
    }
    grain(g, W, H, 5, 500, 60, 200, [0.5, 1.5]);
  }), false, true);
  treadTex.repeat.set(26, 26);

  // 쇠고리(조임 띠 버클)
  const buckleL = [V(0.071, -0.049, 0.008), V(0.073, -0.049, 0.024), V(0.073, -0.067, 0.024), V(0.071, -0.067, 0.008)];
  const buckle = sweep(buckleL, () => ({ w: 0.0014, hu: 0.0014, hd: 0.0014 }), { seg: 24, ring: 8, closed: true, up: V(1, 0, 0) });

  // 물풀 두 가닥: 입구 테에 걸려 바깥으로 늘어짐
  const weeds = [];
  const wq = rng(77);
  for (const [a0, len] of [[0.6, 0.15], [2.3, 0.1], [0.9, 0.08]]) {
    const ox = Math.cos(a0) * 0.069;
    const oz = -0.004 + Math.sin(a0) * 0.076;
    const nx = Math.cos(a0);
    const nz = Math.sin(a0);
    const pts = [V(ox * 0.85, -0.03, oz * 0.85), V(ox, -0.008, oz)];
    for (let i = 1; i <= 5; i++) {
      const d = i / 5;
      pts.push(V(ox + nx * (0.008 + 0.006 * d) + Math.sin(d * 5 + a0) * 0.006, -0.012 - d * len, oz + nz * (0.008 + 0.006 * d) + Math.cos(d * 4 + a0) * 0.005));
    }
    const wv = wq();
    weeds.push(sweep(pts, (t) => ({ w: (0.0045 + 0.003 * Math.sin(t * 9 + wv * 6)) * capR(t, 0, 0.12), hu: 0.0007, hd: 0.0007, sq: 1 }), { seg: 28, ring: 6, up: V(nx, 0, nz) }));
  }
  const weedGeo = mergeAll(weeds);

  return [
    [rubberGeo, new THREE.MeshPhysicalMaterial({ color: '#ffffff', vertexColors: true, map: rubberMap, bumpMap: rubberBump, bumpScale: 0.6, roughness: 0.62, clearcoat: 0.35, clearcoatRoughness: 0.35 })],
    [soleGeoAll, new THREE.MeshStandardMaterial({ color: '#232220', vertexColors: true, roughness: 0.9, bumpMap: treadTex, bumpScale: 2 })],
    [buckle, new THREE.MeshStandardMaterial({ color: '#8d8a80', metalness: 1, roughness: 0.45 })],
    [weedGeo, new THREE.MeshStandardMaterial({ color: '#4d7a2c', roughness: 0.45, side: THREE.DoubleSide, emissive: '#16300a', emissiveIntensity: 0.4 })]
  ];
}

// ================================================================
// 빈 깡통: 아래가 오목하고 어깨가 좁아지는 회전체 캔, 말린 입구 테, 뚜껑(따개·리벳·열린 구멍),
// 바랜 상표(캔버스), 상표가 벗겨진 긁힘, 찌그러진 두 군데, 아래쪽 물때.
// ================================================================
function canParts() {
  const Y0 = -0.142;
  const Y1 = -0.017;
  // 상표 그림: u = 둘레, v = 높이(아래 0 → 위 1). 색 + 금속도(파랑)·거칠기(초록)
  const LW = 512;
  const LH = 256;
  const q = rng(41);
  const scratches = [];
  for (let i = 0; i < 34; i++) {
    const L = Math.pow(q(), 2) * 70 + 4;
    const a = (q() - 0.5) * 0.7;
    scratches.push([q() * LW, LH * (0.08 + q() * 0.8), Math.cos(a) * L, Math.sin(a) * L, 0.35 + Math.pow(q(), 3) * 1.4]);
  }
  // 물때: 아래쪽으로 갈수록 짙어지는 잔 얼룩(작고 고르지 않게)
  const dot = [];
  for (let i = 0; i < 700; i++) {
    const v = Math.pow(q(), 0.6);
    dot.push([q() * LW, LH * (0.62 + v * 0.38), 0.4 + Math.pow(q(), 2.5) * 3.2]);
  }
  const label = tex(cv(LW, LH, (g, W, H) => {
    // 위·아래 알루미늄
    g.fillStyle = '#c9ccd0';
    g.fillRect(0, 0, W, H);
    const y0 = H * 0.17;
    const y1 = H * 0.92;
    g.fillStyle = '#b3261e';
    g.fillRect(0, H - y1, W, y1 - y0);
    // 흰 물결 띠
    g.fillStyle = '#f3efe6';
    g.beginPath();
    g.moveTo(0, H * 0.52);
    for (let x = 0; x <= W; x += 8) g.lineTo(x, H * 0.5 + Math.sin((x / W) * TAU * 2) * H * 0.07);
    for (let x = W; x >= 0; x -= 8) g.lineTo(x, H * 0.62 + Math.sin((x / W) * TAU * 2 + 0.6) * H * 0.07);
    g.closePath();
    g.fill();
    // 상표 이름(앞뒤 두 번)
    for (const cx of [W * 0.25, W * 0.75]) {
      g.save();
      g.translate(cx, H * 0.36);
      g.fillStyle = '#fbf6ea';
      g.font = '400 58px Anton, Impact, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('PONDA', 0, 0);
      g.font = '700 15px Pretendard, Arial, sans-serif';
      g.fillStyle = '#7a1410';
      g.fillText('SPARKLING · 탄산음료', 0, H * 0.46);
      g.restore();
    }
    // 바코드·작은 글씨·재활용 표시
    g.fillStyle = '#f3efe6';
    g.fillRect(W * 0.47, H * 0.64, 40, 26);
    g.fillStyle = '#222';
    for (let i = 0; i < 26; i++) if (q() > 0.35) g.fillRect(W * 0.47 + 3 + i * 1.3, H * 0.65, 0.9 + (q() > 0.7 ? 0.8 : 0), 18);
    g.fillStyle = 'rgba(250,240,225,.8)';
    g.font = '600 8px Pretendard, Arial, sans-serif';
    for (let i = 0; i < 4; i++) g.fillText('355ml  ·  재활용 캔  ·  CAN 2026', W * 0.02, H * (0.7 + i * 0.045));
    // 바램(위쪽이 해에 바래 분홍빛) + 물때(아래)
    const fade = g.createLinearGradient(0, 0, 0, H);
    fade.addColorStop(0, 'rgba(255,235,225,.25)');
    fade.addColorStop(0.5, 'rgba(255,235,225,.05)');
    fade.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = fade;
    g.fillRect(0, 0, W, H);
    const film = g.createLinearGradient(0, H * 0.6, 0, H);
    film.addColorStop(0, 'rgba(92,88,40,0)');
    film.addColorStop(0.55, 'rgba(92,88,40,.22)');
    film.addColorStop(1, 'rgba(70,62,30,.55)');
    g.fillStyle = film;
    g.fillRect(0, H * 0.6, W, H * 0.4);
    for (const [x, y, r] of dot) {
      const k = (y / H - 0.62) / 0.38;
      g.fillStyle = `rgba(${60 + r * 8},${58 + r * 6},${26},${(0.1 + k * 0.35) * (0.6 + r * 0.15)})`;
      g.beginPath();
      g.ellipse(x, y, r * 1.8, r, 0, 0, TAU);
      g.fill();
    }
    // 페인트 벗겨진 긁힘
    g.strokeStyle = 'rgba(214,216,220,.95)';
    g.lineCap = 'round';
    for (const [x, y, dx, dy, w] of scratches) {
      g.lineWidth = w;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + dx, y + dy);
      g.stroke();
    }
  }));
  const mr = tex(cv(LW, LH, (g, W, H) => {
    // 초록 = 거칠기, 파랑 = 금속도. 인쇄면은 덜 금속, 맨 알루미늄은 금속
    g.fillStyle = 'rgb(0,70,255)';
    g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgb(0,105,90)';
    g.fillRect(0, H - H * 0.92, W, H * 0.75);
    for (const [x, y, r] of dot) {
      g.fillStyle = 'rgba(0,200,40,.35)';
      g.beginPath();
      g.ellipse(x, y, r * 2.2, r, 0, 0, TAU);
      g.fill();
    }
    g.strokeStyle = 'rgb(0,60,255)';
    g.lineCap = 'round';
    for (const [x, y, dx, dy, w] of scratches) {
      g.lineWidth = w;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + dx, y + dy);
      g.stroke();
    }
  }), false);
  // 옆모습(r, y): 바닥 오목 → 디딤 고리 → 몸통 → 어깨 → 목 → 말린 테 → 오목한 뚜껑
  const prof = [[0.0001, -0.133], [0.01, -0.1335], [0.018, -0.136], [0.0235, -0.1405], [0.0262, -0.142], [0.0285, -0.1405], [0.031, -0.1365], [0.033, -0.131], [0.0336, -0.126]];
  for (let y = -0.12; y < -0.038; y += 0.004) prof.push([0.0336, y]);
  prof.push([0.0336, -0.036], [0.0328, -0.031], [0.031, -0.0265], [0.0288, -0.0225], [0.0276, -0.0198], [0.0279, -0.018], [0.0276, -0.0167], [0.0262, -0.0166], [0.0255, -0.0178], [0.0248, -0.0196], [0.023, -0.0201], [0.012, -0.0203], [0.0001, -0.0204]);
  const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 56);
  // uv.y = 높이 비율(상표 자리), 찌그러짐 두 군데(반지름 안쪽으로)
  {
    const p = g.attributes.position;
    const uv = g.attributes.uv;
    const dents = [[0.9, -0.07, 0.0045, 0.016], [3.6, -0.105, 0.003, 0.012]];
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      const z = p.getZ(i);
      const r = Math.hypot(x, z);
      uv.setY(i, (y - Y0) / (Y1 - Y0));
      if (r < 0.03 || y < -0.13 || y > -0.03) continue;
      const a = Math.atan2(z, x);
      let k = 1;
      for (const [da, dy, depth, rad] of dents) {
        let d = a - da;
        d = Math.atan2(Math.sin(d), Math.cos(d)) * r;
        const e = Math.exp(-(d * d + (y - dy) * (y - dy)) / (rad * rad));
        k -= (depth / r) * e * (1 + 0.18 * Math.sin(d * 700 + y * 400) * e);
      }
      p.setXYZ(i, x * k, y, z * k);
    }
    g.computeVertexNormals();
  }
  // 따개(구멍 뚫린 둥근 판) + 리벳 + 열린 구멍(어두운 판)
  const tabShape = new THREE.Shape();
  tabShape.absarc(0, 0.004, 0.0072, 0, Math.PI, false);
  tabShape.lineTo(-0.0072, -0.009);
  tabShape.absarc(0, -0.009, 0.0072, Math.PI, TAU, false);
  tabShape.lineTo(0.0072, 0.004);
  const hole = new THREE.Path();
  hole.absellipse(0, 0.0045, 0.0038, 0.0028, 0, TAU, true);
  tabShape.holes.push(hole);
  const tab = new THREE.ExtrudeGeometry(tabShape, { depth: 0.0006, bevelEnabled: true, bevelThickness: 0.0003, bevelSize: 0.0004, bevelSegments: 2, curveSegments: 20 });
  tab.rotateX(-Math.PI / 2).rotateZ(0.06).translate(0, -0.0192, 0.002);
  const rivet = new THREE.LatheGeometry([[0.0019, -0.02], [0.0019, -0.0193], [0.0016, -0.0187], [0.0001, -0.0186]].map(([r, y]) => new THREE.Vector2(r, y)), 16);
  const metal = mergeAll([tab, rivet]);
  const mouth = new THREE.Shape();
  mouth.moveTo(-0.008, 0.0135);
  mouth.quadraticCurveTo(0, 0.019, 0.008, 0.0135);
  mouth.quadraticCurveTo(0.009, 0.007, 0, 0.0055);
  mouth.quadraticCurveTo(-0.009, 0.007, -0.008, 0.0135);
  const mouthGeo = new THREE.ShapeGeometry(mouth, 12).rotateX(-Math.PI / 2).translate(0, -0.0199, 0);
  // 오목한 뚜껑 안쪽 자국 고리(살짝 솟은 테)
  const ringL = [];
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * TAU;
    ringL.push(V(Math.cos(a) * 0.019, -0.0201, Math.sin(a) * 0.019));
  }
  const lidRing = sweep(ringL, () => ({ w: 0.0007, hu: 0.0005, hd: 0.0005 }), { seg: 48, ring: 6, closed: true });
  const metal2 = mergeAll([metal, lidRing]);
  return [
    [g, new THREE.MeshStandardMaterial({ color: '#ffffff', map: label, metalnessMap: mr, roughnessMap: mr, metalness: 1, roughness: 1 })],
    [metal2, new THREE.MeshStandardMaterial({ color: '#cfd3d8', metalness: 1, roughness: 0.3 })],
    [mouthGeo, new THREE.MeshStandardMaterial({ color: '#0d0d0f', roughness: 0.9 })]
  ];
}

// ================================================================
// 거북이(붉은귀거북): 비늘판 무늬 등딱지(가장자리 판·뒤쪽 톱니), 노란 배딱지, 노란 줄무늬 머리·목과 눈 뒤 붉은 무늬,
// 물갈퀴 발 넷과 발톱, 짧은 꼬리. 갓 물에서 나와 촉촉하게(클리어코트).
// ================================================================
function turtleParts() {
  const RX = 0.14;
  const RZ = 0.168;
  const HT = 0.075;
  // ---- 등·배딱지 텍스처: 왼쪽 절반 = 등(위에서 본 평면), 오른쪽 절반 = 배 ----
  const TW = 1024;
  const TH = 512;
  // 등 좌표(X, Z ∈ -1..1) → 캔버스
  const cX = (X) => (X * 0.5 + 0.5) * 512;
  const cZ = (Z) => (0.5 - Z * 0.5) * 512;
  const SCUTE = { ring: 0.84, vb: [0.66, 0.36, 0.06, -0.26, -0.56, -0.84], vw: 0.24, cs: [0.66, 0.34, 0.02, -0.32, -0.66] };
  const drawShell = (g, forBump) => {
    const q = rng(9);
    const base = forBump ? '#8a8a8a' : '#3f4a22';
    g.fillStyle = base;
    g.fillRect(0, 0, 512, 512);
    // 판마다 가운데가 밝은 그러데이션 + 성장선
    const scutes = [];
    for (let i = 0; i < 5; i++) scutes.push([0, (SCUTE.vb[i] + SCUTE.vb[i + 1]) / 2, SCUTE.vw * 0.9, (SCUTE.vb[i] - SCUTE.vb[i + 1]) / 2]);
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) scutes.push([s * 0.55, (SCUTE.cs[i] + SCUTE.cs[i + 1]) / 2, 0.26, (SCUTE.cs[i] - SCUTE.cs[i + 1]) / 2]);
    for (const [x, z, w, h] of scutes) {
      const px = cX(x);
      const pz = cZ(z);
      const gr = g.createRadialGradient(px, pz, 0, px, pz, Math.max(w, h) * 256);
      if (forBump) {
        gr.addColorStop(0, '#b0b0b0');
        gr.addColorStop(1, '#8a8a8a');
      } else {
        gr.addColorStop(0, '#5e6a30');
        gr.addColorStop(0.7, '#465224');
        gr.addColorStop(1, '#343d1a');
      }
      g.fillStyle = gr;
      g.beginPath();
      g.ellipse(px, pz, w * 256, h * 256, 0, 0, TAU);
      g.fill();
      g.strokeStyle = forBump ? 'rgba(90,90,90,.5)' : 'rgba(30,34,14,.35)';
      g.lineWidth = 1.2;
      for (let k = 1; k <= 4; k++) {
        g.beginPath();
        g.ellipse(px, pz, w * 256 * (1 - k * 0.17), h * 256 * (1 - k * 0.17), 0, 0, TAU);
        g.stroke();
      }
      if (!forBump) {
        // 노란 무늬(붉은귀거북 등 줄)
        g.strokeStyle = 'rgba(214,196,92,.55)';
        g.lineWidth = 2.2;
        for (let k = 0; k < 3; k++) {
          g.beginPath();
          const a0 = q() * TAU;
          g.moveTo(px + Math.cos(a0) * w * 60, pz + Math.sin(a0) * h * 60);
          g.quadraticCurveTo(px + (q() - 0.5) * w * 200, pz + (q() - 0.5) * h * 200, px + Math.cos(a0 + 2.5) * w * 200, pz + Math.sin(a0 + 2.5) * h * 200);
          g.stroke();
        }
      }
    }
    // 이음매(골): 가장자리 고리, 척추판 경계, 갈비판 경계, 가장자리 판 눈금
    const seam = forBump ? '#2c2c2c' : '#1d2210';
    g.strokeStyle = seam;
    g.lineWidth = forBump ? 4 : 2.6;
    g.lineJoin = 'round';
    g.beginPath();
    g.ellipse(256, 256, SCUTE.ring * 256, SCUTE.ring * 256, 0, 0, TAU);
    g.stroke();
    for (const s of [-1, 1]) {
      g.beginPath();
      for (let i = 0; i <= 5; i++) {
        const z = SCUTE.vb[i];
        const w = SCUTE.vw * (i === 0 || i === 5 ? 0.6 : 1);
        if (i === 0) g.moveTo(cX(0), cZ(z));
        g.lineTo(cX(s * w), cZ(z));
        if (i < 5) g.lineTo(cX(s * SCUTE.vw * 1.12), cZ((SCUTE.vb[i] + SCUTE.vb[i + 1]) / 2));
      }
      g.lineTo(cX(0), cZ(SCUTE.vb[5]));
      g.stroke();
      for (let i = 1; i < 5; i++) {
        const z = SCUTE.vb[i];
        g.beginPath();
        g.moveTo(cX(-SCUTE.vw), cZ(z));
        g.lineTo(cX(SCUTE.vw), cZ(z));
        g.stroke();
        const zc = SCUTE.cs[i];
        g.beginPath();
        g.moveTo(cX(s * SCUTE.vw), cZ(z));
        g.lineTo(cX(s * Math.sqrt(Math.max(0, SCUTE.ring * SCUTE.ring - zc * zc))), cZ(zc));
        g.stroke();
      }
    }
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU + 0.13;
      g.beginPath();
      g.moveTo(256 + Math.cos(a) * SCUTE.ring * 256, 256 + Math.sin(a) * SCUTE.ring * 256);
      g.lineTo(256 + Math.cos(a) * 270, 256 + Math.sin(a) * 270);
      g.stroke();
    }
    if (!forBump) {
      // 가장자리 판 아래쪽 노란 테두리
      g.strokeStyle = 'rgba(200,180,90,.45)';
      g.lineWidth = 6;
      g.beginPath();
      g.ellipse(256, 256, 250, 250, 0, 0, TAU);
      g.stroke();
      // 물때·이끼 얼룩
      for (let i = 0; i < 40; i++) {
        const x = q() * 512;
        const y = q() * 512;
        const r = 6 + q() * 22;
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, q() > 0.5 ? 'rgba(80,96,34,.4)' : 'rgba(40,34,20,.35)');
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr;
        g.fillRect(x - r, y - r, r * 2, r * 2);
      }
    }
    grain(g, 512, 512, 3, 1800, forBump ? 110 : 40, forBump ? 170 : 90, [0.5, 1.6]);
  };
  // 배 쪽: 바깥은 등딱지 가장자리 판의 아랫면(노르스름, 판마다 짙은 눈알 무늬), 가운데는 좁고 뒤가 파인 배딱지
  const PLA = [[0, 0.86], [0.42, 0.8], [0.6, 0.52], [0.8, 0.28], [0.8, -0.16], [0.6, -0.46], [0.44, -0.8], [0.14, -0.9], [0, -0.8]];
  const plastronPath = (g) => {
    g.beginPath();
    const pts = [...PLA, ...PLA.slice(1, -1).reverse().map(([x, z]) => [-x, z])];
    pts.forEach(([x, z], i) => (i ? g.lineTo(cX(x), cZ(z)) : g.moveTo(cX(x), cZ(z))));
    g.closePath();
  };
  const drawBelly = (g, forBump) => {
    g.save();
    g.translate(512, 0);
    const q = rng(15);
    g.fillStyle = forBump ? '#8a8a8a' : '#b59f52';
    g.fillRect(0, 0, 512, 512);
    // 가장자리 판 아랫면: 판마다 짙은 고리 무늬, 판 사이 이음매
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU + 0.13 + TAU / 48;
      const x = 256 + Math.cos(a) * 232;
      const y = 256 + Math.sin(a) * 232;
      if (!forBump) {
        g.strokeStyle = 'rgba(50,46,18,.75)';
        g.lineWidth = 3;
        g.beginPath();
        g.ellipse(x, y, 9 + q() * 3, 6 + q() * 3, a, 0, TAU);
        g.stroke();
        g.fillStyle = 'rgba(60,64,24,.55)';
        g.beginPath();
        g.ellipse(x, y, 4, 3, a, 0, TAU);
        g.fill();
      }
      const b = a + TAU / 48;
      g.strokeStyle = forBump ? '#444' : 'rgba(80,66,28,.8)';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(256 + Math.cos(b) * 205, 256 + Math.sin(b) * 205);
      g.lineTo(256 + Math.cos(b) * 262, 256 + Math.sin(b) * 262);
      g.stroke();
    }
    // 배딱지(조금 더 밝고 매끈)
    g.save();
    plastronPath(g);
    g.fillStyle = forBump ? '#a8a8a8' : '#d2bc66';
    g.fill();
    g.clip();
    if (!forBump) {
      // 판마다 고르지 않은 짙은 얼룩(가운데 이음매 쪽으로 몰림)
      for (const z of [0.62, 0.32, 0.02, -0.3, -0.6]) {
        for (const s of [-1, 1]) {
          for (let k = 0; k < 9; k++) {
            const x = 256 + s * (28 + q() * 60);
            const y = cZ(z) + (q() - 0.5) * 44;
            const r = 8 + q() * 20;
            const gr = g.createRadialGradient(x, y, 0, x, y, r);
            gr.addColorStop(0, `rgba(66,48,18,${0.25 + q() * 0.3})`);
            gr.addColorStop(1, 'rgba(66,48,18,0)');
            g.fillStyle = gr;
            g.fillRect(x - r, y - r, r * 2, r * 2);
          }
        }
      }
      // 물때 띠
      for (let i = 0; i < 18; i++) {
        const x = q() * 512;
        const y = q() * 512;
        const r = 10 + q() * 30;
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, 'rgba(90,100,40,.25)');
        gr.addColorStop(1, 'rgba(90,100,40,0)');
        g.fillStyle = gr;
        g.fillRect(x - r, y - r, r * 2, r * 2);
      }
    }
    // 이음매: 가운데 세로줄 + 가로줄(살짝 휘어짐)
    g.strokeStyle = forBump ? '#2e2e2e' : '#5a4820';
    g.lineWidth = forBump ? 4 : 2.4;
    g.beginPath();
    g.moveTo(256, 20);
    for (let y = 20; y <= 492; y += 24) g.lineTo(256 + Math.sin(y * 0.09) * 2, y);
    g.stroke();
    for (const z of [0.76, 0.47, 0.17, -0.15, -0.45, -0.74]) {
      g.beginPath();
      g.moveTo(256 - 220, cZ(z) + 12);
      g.quadraticCurveTo(256, cZ(z) - 8, 256 + 220, cZ(z) + 12);
      g.stroke();
    }
    g.restore();
    // 배딱지 테두리(살짝 골)
    plastronPath(g);
    g.strokeStyle = forBump ? '#3a3a3a' : 'rgba(70,56,24,.9)';
    g.lineWidth = forBump ? 5 : 2.5;
    g.stroke();
    grain(g, 512, 512, 4, 1200, forBump ? 120 : 150, forBump ? 170 : 210, [0.5, 1.5]);
    g.restore();
  };
  const shellTex = tex(cv(TW, TH, (g) => {
    drawShell(g, false);
    drawBelly(g, false);
  }));
  const shellBump = tex(cv(TW, TH, (g) => {
    drawShell(g, true);
    drawBelly(g, true);
  }), false);
  // ---- 등딱지 모양: 방위 θ(0 = 머리 +z) × 위에서 아래로 내려가는 옆모습 ----
  const NA = 72;
  const outline = (th) => {
    // 뒤쪽 가장자리 톱니(가장자리 판 24 칸)
    const rear = smooth(0.2, -0.75, Math.cos(th));
    const saw = rear * 0.025 * Math.pow(Math.abs(Math.sin((th - 0.13) * 12)), 0.6);
    const front = Math.cos(th) > 0 ? 0.985 : 1;
    return 1 + saw - (1 - front);
  };
  // 위쪽 면: s(반지름 비율) 0 → 1.04, y 는 둥근 지붕 → 가장자리에서 살짝 들린 테
  const topRows = [];
  for (let i = 0; i <= 14; i++) {
    const s = (i / 14) * 0.98;
    topRows.push([s, HT * Math.pow(Math.max(0, 1 - Math.pow(s / 1.0, 2.3)), 0.62) + 0.006]);
  }
  topRows.push([1.02, 0.0045], [1.045, 0.0005], [1.04, -0.0045]);
  const botRows = [[1.04, -0.0045], [1.0, -0.0075], [0.9, -0.0105], [0.82, -0.016], [0.74, -0.0195], [0.5, -0.022], [0.25, -0.0232], [0, -0.0235]];
  const shellGrid = (rows, top) => {
    const pos = [];
    const uv = [];
    const idx = [];
    for (let i = 0; i < rows.length; i++) {
      const [s, y] = rows[i];
      for (let j = 0; j <= NA; j++) {
        const th = (j / NA) * TAU;
        const o = outline(th) * s;
        const rz = Math.cos(th) > 0 ? RZ * 0.97 : RZ;
        const x = Math.sin(th) * RX * o;
        const z = Math.cos(th) * rz * o;
        // 척추를 따라 아주 얕은 용골
        const keel = top ? 0.004 * Math.pow(Math.max(0, Math.cos(th * 2) * 0 + 1 - Math.abs(Math.sin(th)) * 3), 2) * (1 - s) : 0;
        pos.push(x, y + keel, z);
        const X = (x / RX) * 0.98;
        const Z = (z / RZ) * 0.98;
        uv.push(top ? (X * 0.5 + 0.5) * 0.5 : 0.5 + (X * 0.5 + 0.5) * 0.5, Z * 0.5 + 0.5);
      }
    }
    for (let i = 0; i < rows.length - 1; i++) {
      for (let j = 0; j < NA; j++) {
        const a = i * (NA + 1) + j;
        const b = a + NA + 1;
        // 아래 면은 줄이 가장자리 → 가운데로 가므로(위 면과 반대) 같은 감김 순서로 아래를 봅니다.
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const n = g.attributes.normal;
    const t = new THREE.Vector3();
    for (let i = 0; i < rows.length; i++) {
      const p0 = i * (NA + 1);
      const p1 = p0 + NA;
      t.set(n.getX(p0) + n.getX(p1), n.getY(p0) + n.getY(p1), n.getZ(p0) + n.getZ(p1)).normalize();
      n.setXYZ(p0, t.x, t.y, t.z);
      n.setXYZ(p1, t.x, t.y, t.z);
    }
    return g;
  };
  const shellGeo = mergeAll([shellGrid(topRows, true), shellGrid(botRows, false)]);

  // ---- 살갗: 올리브색 바탕에 노란 줄(길이 방향), 머리 옆 눈 뒤에 붉은 무늬 ----
  // v 0~0.45 = 다리·꼬리, 0.5~1 = 목·머리(0.86 쯤 눈)
  const skinTex = tex(cv(256, 512, (g, W, H) => {
    g.fillStyle = '#4c5a26';
    g.fillRect(0, 0, W, H);
    const q = rng(21);
    // 배 쪽(u 0.75)은 노르스름하게
    const belly = g.createLinearGradient(0, 0, W, 0);
    belly.addColorStop(0.55, 'rgba(190,175,80,0)');
    belly.addColorStop(0.75, 'rgba(190,175,80,.55)');
    belly.addColorStop(0.95, 'rgba(190,175,80,0)');
    g.fillStyle = belly;
    g.fillRect(0, 0, W, H);
    // 노란 줄(구불구불)
    // 머리·목(캔버스 위 절반)은 굵고 또렷하게, 다리·꼬리(아래 절반)는 가늘고 옅게
    g.strokeStyle = 'rgba(222,206,96,.95)';
    for (let i = 0; i < 14; i++) {
      const u = (i / 14) * W + q() * 6;
      g.lineWidth = 2 + q() * 2.5;
      g.beginPath();
      for (let y = 0; y <= H * 0.5; y += 16) g.lineTo(u + Math.sin(y * 0.03 + i) * 3, y);
      g.stroke();
    }
    g.strokeStyle = 'rgba(214,198,96,.55)';
    for (let i = 0; i < 9; i++) {
      const u = (i / 9) * W + q() * 10;
      g.lineWidth = 0.8 + q() * 1.2;
      g.beginPath();
      for (let y = H * 0.5; y <= H; y += 12) g.lineTo(u + Math.sin(y * 0.05 + i * 2) * 5, y);
      g.stroke();
    }
    // 붉은 귀 무늬: 머리 양옆(u = 0, 0.5) 눈 뒤
    for (const u of [0, 0.5, 1]) {
      const x = u * W;
      const y = (1 - 0.78) * H;
      const gr = g.createRadialGradient(x, y, 0, x, y, 30);
      gr.addColorStop(0, 'rgba(200,40,24,.98)');
      gr.addColorStop(0.7, 'rgba(190,40,24,.9)');
      gr.addColorStop(1, 'rgba(190,40,24,0)');
      g.fillStyle = gr;
      g.beginPath();
      g.ellipse(x, y, 16, 34, 0, 0, TAU);
      g.fill();
    }
    // 입 선(주둥이 끝 가까이, 옆쪽)
    g.strokeStyle = 'rgba(20,22,10,.85)';
    g.lineWidth = 2;
    for (const u of [0.08, 0.42]) {
      g.beginPath();
      g.moveTo(u * W, (1 - 0.985) * H);
      g.lineTo(u * W + (u < 0.25 ? -12 : 12), (1 - 0.9) * H);
      g.stroke();
    }
    // 비늘 결(잔 마름모)
    g.strokeStyle = 'rgba(20,26,8,.25)';
    g.lineWidth = 1;
    for (let y = 0; y < H; y += 7) {
      g.beginPath();
      for (let x = 0; x <= W; x += 7) g.lineTo(x, y + ((x / 7) % 2) * 3.5);
      g.stroke();
    }
  }));
  const skinBump = tex(cv(128, 128, (g, W, H) => {
    g.fillStyle = '#888';
    g.fillRect(0, 0, W, H);
    for (let y = 0; y < H; y += 6) {
      for (let x = 0; x < W; x += 6) {
        g.fillStyle = 'rgba(200,200,200,.7)';
        g.beginPath();
        g.ellipse(x + ((y / 6) % 2) * 3, y, 2.3, 1.8, 0, 0, TAU);
        g.fill();
      }
    }
  }), false, true);
  skinBump.repeat.set(3, 6);
  const skin = [];
  // 목과 머리: 등딱지 안에서 앞으로, 머리는 살짝 아래로 숙임. 주둥이는 뾰족
  const headPts = [V(0, 0.002, 0.1), V(0, 0.004, 0.155), V(0, 0.008, 0.19), V(0, 0.008, 0.218), V(0, 0.004, 0.243)];
  skin.push(sweep(headPts, (t) => {
    const c = capR(t, 0, 0.2);
    const w = lerpK([[0, 0.03], [0.45, 0.026], [0.62, 0.028], [0.78, 0.024], [1, 0.012]], t) * c;
    const hu = lerpK([[0, 0.025], [0.45, 0.021], [0.65, 0.024], [0.85, 0.017], [1, 0.009]], t) * c;
    return { w, hu, hd: hu * 0.85, sq: 0.95 };
  }, { seg: 30, ring: 24, v0: 0.5, vs: 0.5 }));
  // 다리 넷(납작한 물갈퀴, 바깥으로 뻗음)과 꼬리
  // 다리: 몸 쪽은 둥근 살, 끝은 넓고 납작한 물갈퀴
  const limb = (pts, w0, w1, h) => sweep(pts, (t) => {
    const c = capR(t, 0, 0.2);
    const paddle = smooth(0.45, 0.85, t);
    return { w: (w0 + (w1 - w0) * paddle) * c, hu: h * c * (1 - paddle * 0.6), hd: h * 0.8 * c * (1 - paddle * 0.6), sq: 0.9 };
  }, { seg: 20, ring: 14, v0: 0.02, vs: 0.4 });
  const claws = [];
  const clawAt = (p, dir, n) => {
    const side = V(-dir.z, 0, dir.x).normalize();
    for (let i = 0; i < n; i++) {
      const o = (i - (n - 1) / 2) * 0.011;
      const b = p.clone().addScaledVector(side, o);
      const e = b.clone().addScaledVector(dir, 0.016).add(V(0, -0.003, 0));
      claws.push(sweep([b, b.clone().lerp(e, 0.5).add(V(0, 0.001, 0)), e], (t) => ({ w: 0.0022 * (1 - t * 0.9), hu: 0.0018 * (1 - t * 0.9), hd: 0.0016 * (1 - t * 0.9) }), { seg: 6, ring: 6 }));
    }
  };
  for (const s of [-1, 1]) {
    // 앞다리: 앞·바깥으로 젖힘(줄에 매달려 허우적)
    const fp = [V(s * 0.085, -0.002, 0.085), V(s * 0.135, -0.004, 0.11), V(s * 0.18, -0.008, 0.14), V(s * 0.205, -0.01, 0.168)];
    skin.push(limb(fp, 0.017, 0.03, 0.012));
    clawAt(V(s * 0.197, -0.0105, 0.162), V(s * 0.6, 0, 0.8).normalize(), 4);
    // 뒷다리
    const bp = [V(s * 0.08, -0.004, -0.095), V(s * 0.125, -0.006, -0.12), V(s * 0.165, -0.009, -0.15), V(s * 0.182, -0.011, -0.172)];
    skin.push(limb(bp, 0.018, 0.03, 0.011));
    clawAt(V(s * 0.176, -0.0115, -0.166), V(s * 0.6, 0, -0.8).normalize(), 3);
  }
  skin.push(sweep([V(0, -0.004, -0.14), V(0, -0.007, -0.18), V(0.004, -0.012, -0.212)], (t) => {
    const c = capR(t, 0, 0.3);
    return { w: 0.013 * (1 - t * 0.7) * c, hu: 0.009 * (1 - t * 0.7) * c, hd: 0.008 * (1 - t * 0.7) * c };
  }, { seg: 12, ring: 12, v0: 0.05, vs: 0.3 }));
  // 눈꺼풀 테(살갗) + 눈알(반들반들, 금빛 홍채)
  const eyes = [];
  for (const s of [-1, 1]) {
    const c = V(s * 0.0185, 0.016, 0.222);
    const lidL = [];
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * TAU;
      lidL.push(V(c.x + s * 0.0012, c.y + Math.sin(a) * 0.0068, c.z + Math.cos(a) * 0.0074));
    }
    skin.push(sweep(lidL, () => ({ w: 0.0016, hu: 0.0016, hd: 0.0016 }), { seg: 20, ring: 6, closed: true, up: V(s, 0, 0), v0: 0.6, vs: 0.02 }));
    eyes.push(new THREE.SphereGeometry(0.0062, 18, 14).scale(0.8, 1, 1).translate(c.x, c.y, c.z));
  }
  const eyeTex = tex(cv(128, 64, (g, W, H) => {
    // 구 uv: u = 0 은 -x, 0.5 는 +x 쪽 → 눈알이 옆(±x)을 보므로 그 자리에 홍채
    g.fillStyle = '#121208';
    g.fillRect(0, 0, W, H);
    for (const u of [0, 0.5, 1]) {
      const x = u * W;
      const gr = g.createRadialGradient(x, H / 2, 0, x, H / 2, 16);
      gr.addColorStop(0, '#050505');
      gr.addColorStop(0.35, '#050505');
      gr.addColorStop(0.42, '#a88b2a');
      gr.addColorStop(0.8, '#6a5a1e');
      gr.addColorStop(1, '#121208');
      g.fillStyle = gr;
      g.fillRect(x - 18, 0, 36, H);
    }
  }));
  const skinGeo = mergeAll(skin);
  const clawGeo = mergeAll(claws);
  const eyeGeo = mergeAll(eyes);
  return [
    [shellGeo, new THREE.MeshPhysicalMaterial({ color: '#ffffff', map: shellTex, bumpMap: shellBump, bumpScale: 1.6, roughness: 0.5, clearcoat: 0.8, clearcoatRoughness: 0.18 })],
    [skinGeo, new THREE.MeshPhysicalMaterial({ color: '#ffffff', map: skinTex, bumpMap: skinBump, bumpScale: 0.8, roughness: 0.55, clearcoat: 0.6, clearcoatRoughness: 0.25 })],
    [clawGeo, new THREE.MeshStandardMaterial({ color: '#2a2618', roughness: 0.4 })],
    [eyeGeo, new THREE.MeshPhysicalMaterial({ color: '#ffffff', map: eyeTex, roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.03 })]
  ];
}

// ---------- 종류별로 한 번만 짓고 다시 씀 ----------
const BUILT = new Map();
function partsOf(kind) {
  if (!BUILT.has(kind)) BUILT.set(kind, kind === 'boot' ? bootParts() : kind === 'can' ? canParts() : turtleParts());
  return BUILT.get(kind);
}

export function makeJunk(kind) {
  const parts = partsOf(kind);
  const g = new THREE.Group();
  for (const [geo, mat] of parts) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    g.add(m);
  }
  let obj = g;
  if (kind === 'turtle') {
    // 줄에 매달린 모습: 등딱지가 화면을 보게 세웁니다(입에 줄이 걸려 머리가 위)
    const holder = new THREE.Group();
    g.rotation.x = -1.2;
    g.position.y = -0.18;
    holder.add(g);
    obj = holder;
  } else if (kind === 'can') {
    g.rotation.z = 0.5;
  }
  // 모양·재질은 다음 꽝에 다시 쓰므로 지우지 않습니다.
  obj.userData.dispose = () => {};
  return obj;
}

// 첫 꽝이 걸린 순간 모양·텍스처를 짓느라 화면이 멈칫하지 않게(종류마다 15~25ms), 불러온 뒤 한가할 때 하나씩 미리 지어 둡니다.
if (typeof window !== 'undefined') {
  const idle = window.requestIdleCallback ? (f) => window.requestIdleCallback(f, { timeout: 6000 }) : (f) => setTimeout(f, 2500);
  KINDS.forEach((k, i) => setTimeout(() => idle(() => partsOf(k)), 1500 + i * 700));
}
