// 양궁 모델: 리커브 활(리저·림·시위·사이트·스태빌라이저·클리커), 화살, 사수(archer.js), 과녁, 풍향계·깃발, 관중석, 나무.
// 활 좌표(bow space): 그립 중앙이 원점, +Y 위, -Z 과녁 쪽, +Z 사수 쪽(시위가 있는 쪽), +X 오른쪽.
import * as THREE from 'three';
import { RING_COLORS, RING_W, FACE_R, X_R } from './scoring.mjs';
import { makeArcher } from './archer.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Batch, mat, rnd, strawTex, strawFaceTex, woodTex, carbonTex } from './build.js';

const V3 = THREE.Vector3;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;

// ---------- 재질 ----------
export function makeMats() {
  return {
    alu: new THREE.MeshStandardMaterial({ color: '#c3c9d2', metalness: 0.92, roughness: 0.3 }),
    riser: new THREE.MeshPhysicalMaterial({ color: '#d2412b', metalness: 0.85, roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.2 }),
    aluDark: new THREE.MeshStandardMaterial({ color: '#2a2f38', metalness: 0.85, roughness: 0.38 }),
    steel: new THREE.MeshStandardMaterial({ color: '#e5e8ee', metalness: 1, roughness: 0.18 }),
    brass: new THREE.MeshStandardMaterial({ color: '#d7a640', metalness: 1, roughness: 0.28 }),
    carbon: new THREE.MeshPhysicalMaterial({ color: '#16181d', metalness: 0.25, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.12 }),
    limbAccent: new THREE.MeshPhysicalMaterial({ color: '#e0432d', metalness: 0.1, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 }),
    wood: new THREE.MeshStandardMaterial({ color: '#7a4a28', roughness: 0.55, metalness: 0 }),
    woodLight: new THREE.MeshStandardMaterial({ color: '#b98a55', roughness: 0.7 }),
    rubber: new THREE.MeshStandardMaterial({ color: '#17181b', roughness: 0.85 }),
    string: new THREE.MeshStandardMaterial({ color: '#efe4c4', roughness: 0.6, emissive: '#6a5a30', emissiveIntensity: 0.8 }),
    skin: new THREE.MeshStandardMaterial({ color: '#d99c76', roughness: 0.62 }),
    sleeve: new THREE.MeshStandardMaterial({ color: '#1d2a44', roughness: 0.9 }),
    leather: new THREE.MeshStandardMaterial({ color: '#4b3426', roughness: 0.7 }),
    shaft: new THREE.MeshStandardMaterial({ color: '#c9d0da', metalness: 0.9, roughness: 0.28 }),
    pinGlow: new THREE.MeshStandardMaterial({ color: '#7dff9a', emissive: '#4dff7a', emissiveIntensity: 2.2, roughness: 0.4 }),
    straw: new THREE.MeshStandardMaterial({ color: '#c8aa6a', roughness: 1 })
  };
}

// ---------- 림(휘어진 얇은 판): 점 목록을 따라 사각 단면을 쓸어 만듭니다. 시위를 당기면 점을 바꿔 다시 계산 ----------
const LIMB_N = 28;
function makeLimbGeometry() {
  const g = new THREE.BufferGeometry();
  const vcount = LIMB_N * 8; // 단면 4면 × (한 면당 점 2개/마디)
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vcount * 3), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(vcount * 3), 3));
  const idx = [];
  for (let f = 0; f < 4; f++) {
    for (let i = 0; i < LIMB_N - 1; i++) {
      const a = (f * LIMB_N + i) * 2;
      const b = (f * LIMB_N + i + 1) * 2;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  g.setIndex(idx);
  return g;
}
// 림 중심선(+위쪽 림 기준: s 0..1). draw 0..1 이면 끝이 사수 쪽으로 휨
const LIMB_PTS = [[0.0, -0.012], [0.07, 0.01], [0.17, 0.075], [0.3, 0.155], [0.43, 0.215], [0.5, 0.238], [0.57, 0.228], [0.61, 0.205]];
function limbCenterline(draw) {
  // CatmullRom 으로 곡선을 만들어 LIMB_N 개 점으로
  const pts = LIMB_PTS.map(([dy, z], i) => {
    const w = Math.pow(i / (LIMB_PTS.length - 1), 1.6);
    return new V3(0, 0.22 + dy - 0.045 * draw * w, z + 0.13 * draw * w);
  });
  const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.5);
  return curve.getSpacedPoints(LIMB_N - 1);
}
function updateLimb(geo, center, sign, scale = 1) {
  const pos = geo.attributes.position.array;
  const nor = geo.attributes.normal.array;
  const n = center.length;
  const t = new V3();
  const nrm = new V3();
  for (let i = 0; i < n; i++) {
    const c = center[i];
    const a = center[Math.max(0, i - 1)];
    const b = center[Math.min(n - 1, i + 1)];
    t.subVectors(b, a).normalize();
    // 단면 법선: 곡선이 휜 평면(yz) 안에서 접선에 수직
    nrm.set(0, -t.z, t.y).normalize();
    const u = i / (n - 1);
    const hw = lerp(0.034, 0.016, Math.pow(u, 1.2)) * scale; // 반폭(x)
    const ht = lerp(0.011, 0.0042, u) * scale; // 반두께
    // 4모서리: (+x,+n) (-x,+n) (-x,-n) (+x,-n)
    const corners = [[hw, ht], [-hw, ht], [-hw, -ht], [hw, -ht]];
    // 면 f: 모서리 f → f+1. 정점 2개/마디/면
    for (let f = 0; f < 4; f++) {
      const c0 = corners[f];
      const c1 = corners[(f + 1) % 4];
      let nx = 0, ny = 0, nz = 0;
      if (f === 0) { nx = nrm.x; ny = nrm.y; nz = nrm.z; }
      else if (f === 1) { nx = -1; }
      else if (f === 2) { nx = -nrm.x; ny = -nrm.y; nz = -nrm.z; }
      else { nx = 1; }
      const base = (f * n + i) * 2;
      const put = (k, cc) => {
        const o = (base + k) * 3;
        pos[o] = c.x + cc[0];
        pos[o + 1] = (c.y + nrm.y * cc[1]) * sign;
        pos[o + 2] = c.z + nrm.z * cc[1];
        nor[o] = nx;
        nor[o + 1] = ny * sign;
        nor[o + 2] = nz;
      };
      put(0, c0);
      put(1, c1);
    }
  }
  // sign=-1(아래 림)이면 y 가 뒤집혀 감기는 방향이 달라지므로 호출 쪽에서 side: DoubleSide 로 해결
  geo.attributes.position.needsUpdate = true;
  geo.attributes.normal.needsUpdate = true;
  geo.computeBoundingSphere();
}

function cylBetween(mesh, a, b, radius) {
  const d = new V3().subVectors(b, a);
  const len = d.length();
  mesh.position.copy(a).addScaledVector(d, 0.5);
  mesh.quaternion.setFromUnitVectors(new V3(0, 1, 0), d.normalize());
  mesh.scale.set(radius, len, radius);
}

// 화살(활에 메기는 것과 과녁에 꽂히는 것 둘 다). 길이 0.72m, 촉이 -Z 쪽 끝(원점 = 노크 쪽 끝).
export const ARROW_LEN = 0.72;
export function makeArrow(mats, color = '#ff5a5f') {
  const g = new THREE.Group();
  const segs = 18;
  const shaftGeo = new THREE.CylinderGeometry(0.0034, 0.0034, ARROW_LEN - 0.03, 8, segs, false);
  shaftGeo.rotateX(Math.PI / 2); // 축 = Z
  shaftGeo.translate(0, 0, -(ARROW_LEN - 0.03) / 2);
  const base = shaftGeo.attributes.position.array.slice();
  const shaft = new THREE.Mesh(shaftGeo, mats.shaft);
  shaft.castShadow = true;
  g.add(shaft);
  const c = new THREE.Color(color);
  const colMat = new THREE.MeshStandardMaterial({ color: c, roughness: 0.4, metalness: 0.05 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: '#f4f4f0', roughness: 0.4 });
  // 촉
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.0045, 0.03, 10), mats.steel);
  tip.rotation.x = -Math.PI / 2;
  tip.position.z = -(ARROW_LEN - 0.015);
  g.add(tip);
  // 노크(색 플라스틱)
  const nock = new THREE.Mesh(new THREE.CylinderGeometry(0.0052, 0.0044, 0.02, 10), colMat);
  nock.rotation.x = Math.PI / 2;
  nock.position.z = -0.002;
  g.add(nock);
  // 색 띠(랩)
  const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.0041, 0.0041, 0.05, 10, 1, true), colMat);
  wrap.rotation.x = Math.PI / 2;
  wrap.position.z = -0.1;
  g.add(wrap);
  // 깃 3장: 얇은 판, 120° 간격, 살짝 비틀림. 한 장은 흰색(콕 베인)
  const vanes = new THREE.Group();
  for (let k = 0; k < 3; k++) {
    const sh = new THREE.Shape();
    sh.moveTo(0, 0);
    sh.lineTo(0.052, 0);
    sh.quadraticCurveTo(0.062, 0.009, 0.05, 0.017);
    sh.lineTo(0.01, 0.017);
    sh.quadraticCurveTo(0.002, 0.012, 0, 0);
    const vg = new THREE.ShapeGeometry(sh, 6);
    // 도형은 xy 평면: x = 길이(→ -Z), y = 높이(→ 바깥)
    vg.rotateY(Math.PI / 2); // x → -z ... 아래에서 위치 맞춤
    const m = new THREE.Mesh(vg, k === 0 ? whiteMat : colMat);
    m.material = (k === 0 ? whiteMat : colMat).clone();
    m.material.side = THREE.DoubleSide;
    const holder = new THREE.Group();
    holder.rotation.z = (k * 2 * Math.PI) / 3;
    m.position.set(0, 0.0036, -0.018);
    m.rotation.z = 0;
    holder.add(m);
    holder.rotation.z += 0;
    vanes.add(holder);
  }
  g.add(vanes);
  // 비틀림(헬리컬) 흉내: 전체 깃 묶음을 약간 돌림
  vanes.rotation.z = 0.0;
  g.userData = {
    shaft,
    base,
    segs,
    // 축을 따라 휘는 정도(원 좌표 기준 x/y 오프셋). t = 시간, amp = 진폭(m)
    flex(t, amp, freq = 22, decay = 0) {
      const p = shaftGeo.attributes.position.array;
      const L = ARROW_LEN - 0.03;
      const k = Math.exp(-decay);
      for (let i = 0; i < p.length; i += 3) {
        const z = base[i + 2];
        const s = clamp(-z / L, 0, 1);
        const w = Math.sin(Math.PI * s);
        p[i] = base[i] + Math.sin(t * freq) * amp * k * w;
        p[i + 1] = base[i + 1] + Math.sin(t * freq * 0.83 + 1.1) * amp * 0.4 * k * w;
      }
      shaftGeo.attributes.position.needsUpdate = true;
    }
  };
  return g;
}

// 리저 텍스처: 붉은 아노다이징(세로 솔결 + 반짝이), 테두리를 따라 깎은 은색 선, 세로 로고.
// ExtrudeGeometry 의 캡 UV 는 (x, y) 미터 그대로라 offset 0.5 로 원점을 캔버스 가운데에 둡니다(1m = 1024px).
function riserTex(shape) {
  const N = 1024;
  const cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const g = cv.getContext('2d');
  const P = (x, y) => [(x + 0.5) * N, (0.5 - y) * N];
  g.fillStyle = '#b8291c';
  g.fillRect(0, 0, N, N);
  const r = rnd(17);
  for (let i = 0; i < 3000; i++) {
    const l = r();
    g.fillStyle = l < 0.5 ? `rgba(90,10,5,${0.08 + r() * 0.1})` : `rgba(255,120,100,${0.05 + r() * 0.08})`;
    g.fillRect(r() * N, r() * N, 1, 6 + r() * 30);
  }
  const pts = shape.getPoints(40);
  const path = (inset) => {
    g.beginPath();
    pts.forEach((p, i) => { const [x, y] = P(p.x * inset, p.y * (1 - (1 - inset) * 0.3)); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
    g.closePath();
  };
  // 깎인 모서리 하이라이트(바깥선) + 안쪽 홈선
  g.lineJoin = 'round';
  g.strokeStyle = 'rgba(255,215,200,0.85)'; g.lineWidth = 3; path(1); g.stroke();
  g.strokeStyle = 'rgba(60,5,2,0.6)'; g.lineWidth = 2; path(0.8); g.stroke();
  // 세로 로고: 그립(y -0.16 위)과 아래 림 포켓(y -0.23 아래) 사이. 캡 UV 가 (x, y) 그대로라 +Z(사수 쪽) 면에서 캔버스가 뒤집히지 않고 읽힙니다.
  g.save();
  const [lx, ly] = P(0.004, -0.197);
  g.translate(lx, ly);
  g.rotate(-Math.PI / 2);
  g.fillStyle = 'rgba(245,240,235,0.92)';
  g.font = '700 17px Anton, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('PCG ELITE 25', 0, 0, 62);
  g.restore();
  // 그립 위 작은 은색 나사 두 개
  for (const y of [0.2, -0.22]) {
    const [x0, y0] = P(0.005, y);
    g.fillStyle = '#e8e8ea'; g.beginPath(); g.arc(x0, y0, 5, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#444'; g.fillRect(x0 - 3, y0 - 0.8, 6, 1.6);
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.offset.set(0.5, 0.5);
  t.anisotropy = 8;
  return t;
}
// 손톱만 한 다이얼의 널링(가는 세로 홈)
function knurlMat(mats) {
  const cv = document.createElement('canvas');
  cv.width = 128; cv.height = 8;
  const g = cv.getContext('2d');
  for (let x = 0; x < 128; x += 4) { g.fillStyle = '#f2f2f2'; g.fillRect(x, 0, 2, 8); g.fillStyle = '#7a7a7a'; g.fillRect(x + 2, 0, 2, 8); }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  const m = mats.steel.clone();
  m.map = t;
  return m;
}

// ---------- 활 ----------
export function makeBow(mats) {
  const root = new THREE.Group(); // 활 전체(bow space)
  const add = (m, parent = root) => { m.castShadow = true; parent.add(m); return m; };

  // 리저: 알루미늄 판을 깎아 낸 모양(창문 = 왼쪽이 터진 사이트 윈도우)
  const sh = new THREE.Shape();
  sh.moveTo(0.022, 0.265);
  sh.lineTo(-0.022, 0.265);
  sh.bezierCurveTo(-0.03, 0.22, -0.066, 0.19, -0.072, 0.15);
  sh.lineTo(-0.06, 0.128);
  sh.lineTo(0.0, 0.122); // 창문 위 모서리(중앙 쪽)
  sh.lineTo(0.0, 0.02); // 창문 오른쪽 벽 = 화살 레스트가 붙는 곳
  sh.lineTo(-0.058, 0.012);
  sh.bezierCurveTo(-0.075, -0.01, -0.062, -0.05, -0.042, -0.07); // 그립 쪽으로 이어지는 배
  sh.bezierCurveTo(-0.04, -0.14, -0.034, -0.2, -0.026, -0.265);
  sh.lineTo(0.026, -0.265);
  sh.bezierCurveTo(0.036, -0.2, 0.046, -0.12, 0.044, -0.06);
  sh.bezierCurveTo(0.044, 0.0, 0.034, 0.1, 0.03, 0.17);
  sh.bezierCurveTo(0.03, 0.2, 0.028, 0.24, 0.022, 0.265);
  const risGeo = new THREE.ExtrudeGeometry(sh, { depth: 0.04, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 4, curveSegments: 28 });
  risGeo.translate(0, 0, -0.02);
  // 리저 뒷면(사수가 보는 면)·앞면에 아노다이징 결, 테두리 깎은 선, 로고. 캡 UV 가 미터 좌표라 텍스처를 1m 주기로 그립니다.
  const riserMat = mats.riser.clone();
  riserMat.color.set('#ffffff');
  riserMat.map = riserTex(sh);
  riserMat.roughnessMap = null;
  const riser = add(new THREE.Mesh(risGeo, riserMat));
  // 리저 위 장식 홈(어두운 줄)
  const stripe = add(new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.18, 0.042), mats.aluDark));
  stripe.position.set(0.012, 0.07, 0);
  // 림 포켓 + 볼트
  for (const s of [1, -1]) {
    const pocket = add(new THREE.Mesh(new RoundedBoxGeometry(0.062, 0.05, 0.05, 3, 0.008), mats.aluDark));
    pocket.position.set(0, 0.255 * s, 0);
    // 림 볼트: 육각 머리 + 와셔(양옆)
    for (const sx of [-1, 1]) {
      const head = add(new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.006, 6), mats.steel));
      head.rotation.z = Math.PI / 2;
      head.position.set(sx * 0.034, 0.248 * s, 0.0);
      const washer = add(new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.0015, 20), mats.alu));
      washer.rotation.z = Math.PI / 2;
      washer.position.set(sx * 0.0315, 0.248 * s, 0.0);
    }
    // 무게 조절 다이얼(작은 눈금 링)
    const tiller = add(new THREE.Mesh(new THREE.TorusGeometry(0.006, 0.0018, 8, 20), mats.brass));
    tiller.position.set(0, 0.24 * s, 0.026);
  }
  // 그립(호두나무)
  const gripMat = new THREE.MeshPhysicalMaterial({ map: woodTex(), color: '#8a5634', roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.35 });
  const grip = add(new THREE.Mesh(new THREE.CapsuleGeometry(0.02, 0.11, 10, 24), gripMat));
  grip.scale.set(1.25, 1, 1.5);
  grip.position.set(0.0, -0.085, 0.012);
  // 레스트 + 플런저 + 클리커
  const shelf = add(new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.004, 0.05), mats.aluDark));
  shelf.position.set(-0.012, 0.012, -0.008);
  const plunger = add(new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.0042, 0.03, 12), mats.brass));
  plunger.rotation.z = Math.PI / 2;
  plunger.position.set(-0.002, 0.026, -0.016);
  const clickerBase = add(new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.006, 0.014), mats.aluDark));
  clickerBase.position.set(-0.036, 0.1, 0.004);
  const clickerBlade = add(new THREE.Mesh(new THREE.BoxGeometry(0.0012, 0.08, 0.008), mats.steel));
  clickerBlade.position.set(-0.03, 0.062, 0.0);
  clickerBlade.rotation.z = -0.22;

  // 림
  const limbUpGeo = makeLimbGeometry();
  const limbDnGeo = makeLimbGeometry();
  const limbMatSide = mats.carbon.clone();
  limbMatSide.side = THREE.DoubleSide;
  const limbUp = add(new THREE.Mesh(limbUpGeo, limbMatSide));
  const limbDn = add(new THREE.Mesh(limbDnGeo, limbMatSide));
  // 림 위 색 띠(얇은 판): 같은 곡선을 따라가진 않고, 두 림 안쪽 면에 길게 붙임
  const accGeoUp = makeLimbGeometry();
  const accGeoDn = makeLimbGeometry();
  const accSide = mats.limbAccent.clone();
  accSide.side = THREE.DoubleSide;
  const accUp = add(new THREE.Mesh(accGeoUp, accSide));
  const accDn = add(new THREE.Mesh(accGeoDn, accSide));
  // 림 끝(팁) 캡 + 시위 홈
  const tipUp = add(new THREE.Mesh(new THREE.SphereGeometry(0.0095, 14, 10), mats.steel));
  const tipDn = add(new THREE.Mesh(new THREE.SphereGeometry(0.0095, 14, 10), mats.steel));

  // 시위: 위·아래 두 줄 + 서빙(노킹 포인트 둘, 황동)
  const strUp = add(new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 8, 1), mats.string));
  const strDn = add(new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 8, 1), mats.string));
  const knotA = add(new THREE.Mesh(new THREE.SphereGeometry(0.0042, 10, 8), mats.brass));
  const knotB = add(new THREE.Mesh(new THREE.SphereGeometry(0.0042, 10, 8), mats.brass));
  // 시위 뒷줄 두께 다발(서빙): 노크 주변만 조금 굵게
  const serving = add(new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 8, 1), new THREE.MeshStandardMaterial({ color: '#2a2a30', roughness: 0.7 })));

  // 사이트: 확장대 + 블록 + 링(원환) + 핀. 링은 리저 오른쪽 바깥(시선이 지나는 자리)에 둠
  const sight = new THREE.Group();
  root.add(sight);
  const SX = 0.088;
  const bracket = add(new THREE.Mesh(new RoundedBoxGeometry(0.036, 0.04, 0.03, 2, 0.004), mats.aluDark), sight);
  bracket.position.set(0.05, 0.085, -0.004);
  const ext = add(new THREE.Mesh(new THREE.CylinderGeometry(0.0052, 0.0052, 0.16, 12), mats.alu), sight);
  ext.rotation.x = Math.PI / 2;
  ext.position.set(SX - 0.012, 0.085, -0.08);
  const block = add(new THREE.Mesh(new RoundedBoxGeometry(0.02, 0.034, 0.03, 2, 0.003), mats.aluDark), sight);
  // 고정 나사 두 개(블록 옆)
  for (const y of [0.075, 0.095]) {
    const sc = add(new THREE.Mesh(new THREE.CylinderGeometry(0.0028, 0.0028, 0.004, 12), mats.steel), sight);
    sc.rotation.z = Math.PI / 2;
    sc.position.set(SX - 0.023, y, -0.16);
  }
  block.position.set(SX - 0.012, 0.085, -0.16);
  const dial = add(new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.006, 36), knurlMat(mats)), sight);
  dial.rotation.z = Math.PI / 2;
  dial.position.set(SX + 0.004, 0.085, -0.16);
  const ringHolder = new THREE.Group();
  ringHolder.position.set(SX, 0.088, -0.17);
  sight.add(ringHolder);
  const sightMats = { ring: mats.alu.clone(), ring2: mats.aluDark.clone(), pin: mats.pinGlow.clone() };
  const ring = add(new THREE.Mesh(new THREE.TorusGeometry(0.019, 0.0028, 16, 128), sightMats.ring), ringHolder);
  const ring2 = add(new THREE.Mesh(new THREE.TorusGeometry(0.0225, 0.0016, 12, 128), sightMats.ring2), ringHolder);
  ring2.position.z = -0.003;
  const arm = add(new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.03, 0.003), sightMats.ring), ringHolder);
  arm.position.set(0, -0.034, 0);
  const pinDot = add(new THREE.Mesh(new THREE.SphereGeometry(0.0016, 10, 8), sightMats.pin), ringHolder);
  pinDot.position.z = 0.0005;

  // 스태빌라이저: 리저 앞면에서 과녁 쪽으로 긴 막대 + 추 + 댐퍼, 옆으로 V 막대 한 쌍
  const stab = new THREE.Group();
  root.add(stab);
  const weave = new THREE.MeshPhysicalMaterial({ map: carbonTex().clone(), color: '#ffffff', metalness: 0.2, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.08 });
  weave.map.needsUpdate = true;
  weave.map.repeat.set(2, 40);
  const rod = add(new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.6, 18), weave), stab);
  rod.rotation.x = Math.PI / 2;
  rod.position.set(-0.012, -0.06, -0.33);
  const wBase = add(new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.08, 24), mats.aluDark), stab);
  // 추 끝 둥근 캡 + 추 사이 홈 링들
  const wCap = add(new THREE.Mesh(new THREE.SphereGeometry(0.015, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2), mats.aluDark), stab);
  wCap.rotation.x = -Math.PI / 2;
  wCap.position.set(-0.012, -0.06, -0.68);
  for (const z of [-0.625, -0.645, -0.665]) {
    const gr = add(new THREE.Mesh(new THREE.TorusGeometry(0.0151, 0.0012, 6, 28), mats.steel), stab);
    gr.position.set(-0.012, -0.06, z);
  }
  wBase.rotation.x = Math.PI / 2;
  wBase.position.set(-0.012, -0.06, -0.64);
  const wRing = add(new THREE.Mesh(new THREE.CylinderGeometry(0.0155, 0.0155, 0.006, 18), mats.limbAccent), stab);
  wRing.rotation.x = Math.PI / 2;
  wRing.position.set(-0.012, -0.06, -0.605);
  const damper = add(new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.02, 14), mats.rubber), stab);
  damper.rotation.x = Math.PI / 2;
  damper.position.set(-0.012, -0.06, -0.05);
  const vbStart = new V3(-0.012, -0.075, -0.07);
  for (const sx of [-1, 1]) {
    const end = new V3(-0.012 + sx * 0.21, -0.19, -0.3);
    const vb = add(new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 14, 1), weave), stab);
    cylBetween(vb, vbStart, end, 0.0055);
    const dirv = new V3().subVectors(end, vbStart).normalize();
    const vw = add(new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 20, 1), mats.aluDark), stab);
    cylBetween(vw, end.clone().addScaledVector(dirv, -0.01), end.clone().addScaledVector(dirv, 0.045), 0.0105);
    // 추 사이 홈 링(색)
    const vr = add(new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 20, 1), mats.limbAccent), stab);
    cylBetween(vr, end.clone().addScaledVector(dirv, 0.012), end.clone().addScaledVector(dirv, 0.017), 0.0108);
    const vc = add(new THREE.Mesh(new THREE.SphereGeometry(0.0105, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), mats.aluDark), stab);
    vc.position.copy(end).addScaledVector(dirv, 0.045);
    vc.quaternion.setFromUnitVectors(new V3(0, 1, 0), dirv);
  }

  // 사수(공통 사람 키트, mid 단계 몸 둘): 왼손은 그립, 오른손은 시위. 몸은 1인칭 시야 밖에 있습니다(archer.js).
  const archer = makeArcher(root);

  // 메겨진 화살
  const arrow = makeArrow(mats, '#ff5a5f');
  arrow.traverse((o) => { o.castShadow = false; });
  root.add(arrow);

  // 상태 갱신
  const state = { draw: 0, hasArrow: true, loosed: 0, showHand: true };
  const tipUpPos = new V3();
  const tipDnPos = new V3();
  const nockPos = new V3();
  const upPts = [];
  const dnPts = [];
  function layout(draw, opts = {}) {
    state.draw = draw;
    // 림
    const cUp = limbCenterline(draw);
    updateLimb(limbUpGeo, cUp, 1);
    updateLimb(limbDnGeo, cUp, -1);
    const cAcc = cUp.map((p) => p.clone());
    updateLimb(accGeoUp, cAcc, 1, 0.55);
    updateLimb(accGeoDn, cAcc, -1, 0.55);
    // 색띠는 림 표면보다 살짝 앞
    accUp.position.z = 0.0013; accDn.position.z = 0.0013;
    const last = cUp[cUp.length - 1];
    tipUpPos.set(0, last.y, last.z);
    tipDnPos.set(0, -last.y, last.z);
    tipUp.position.copy(tipUpPos);
    tipDn.position.copy(tipDnPos);
    // 시위: 놓았을 때(loosed>0)는 잠깐 떨림
    const brace = last.z;
    const nockZ = brace + draw * 0.64 * 1.0;
    const wob = opts.wobble || 0;
    nockPos.set(0.0, 0.018, nockZ + wob);
    cylBetween(strUp, tipUpPos, new V3(nockPos.x, nockPos.y + 0.012, nockPos.z), 0.003);
    cylBetween(strDn, tipDnPos, new V3(nockPos.x, nockPos.y - 0.012, nockPos.z), 0.003);
    cylBetween(serving, new V3(nockPos.x, nockPos.y - 0.045, nockPos.z), new V3(nockPos.x, nockPos.y + 0.045, nockPos.z), 0.0036);
    knotA.position.set(nockPos.x, nockPos.y + 0.014, nockPos.z);
    knotB.position.set(nockPos.x, nockPos.y - 0.014, nockPos.z);
    // 화살: 노크는 시위에, 촉은 레스트 위를 지나 앞으로
    arrow.visible = state.hasArrow;
    arrow.position.set(nockPos.x, nockPos.y, nockPos.z - 0.0);
    // 화살이 레스트(0,0.018)를 지나도록 아주 살짝 기울임(노크가 낮고 레스트가 높음 정도는 무시)
    state.showHand = opts.showHand !== false;
  }
  layout(0);
  return {
    root,
    layout,
    state,
    sightPoint: new V3(0.088, 0.088, -0.17), // 시선이 지나는 활 좌표(링 중앙)
    sightMats,
    ringHolder,
    nockPos,
    arrow,
    archer,
    dhand: archer.root,
    // 사수 자세 풀기(매 프레임, layout 뒤에). 당김이 멈춰 있어도 숨쉬기는 이어집니다.
    animate(dt) { archer.update(dt, nockPos, state.draw, state.showHand); },
    setArrowColor(c) {
      arrow.traverse((o) => {
        if (o.material && o.material.color && o.material !== mats.shaft && o.material !== mats.steel) {
          const hex = o.material.color.getHex();
          if (hex !== 0xf4f4f0) o.material.color.set(c);
        }
      });
    },
    setArrowVisible(v) { state.hasArrow = v; arrow.visible = v; }
  };
}

// ---------- 과녁 면 텍스처 ----------
export function makeFaceTexture(size = 2048) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const g = cv.getContext('2d');
  const R = size / 2;
  g.fillStyle = '#efefe8';
  g.fillRect(0, 0, size, size);
  const per = R / 10; // 링 폭(px) = 반지름 / 10
  for (let s = 1; s <= 10; s++) {
    g.beginPath();
    g.arc(R, R, per * (11 - s), 0, Math.PI * 2);
    g.fillStyle = RING_COLORS[s];
    g.fill();
    g.lineWidth = Math.max(2, size / 700);
    g.strokeStyle = s <= 2 || s === 5 || s === 6 ? '#1a1a1a' : s === 3 || s === 4 ? '#e8e8e8' : '#222';
    g.stroke();
  }
  // X 링
  g.beginPath();
  g.arc(R, R, per * 0.5, 0, Math.PI * 2);
  g.lineWidth = Math.max(2, size / 900);
  g.strokeStyle = '#3a3000';
  g.stroke();
  // 십자 중심
  g.strokeStyle = '#2a2300';
  g.lineWidth = Math.max(2, size / 1100);
  g.beginPath();
  g.moveTo(R - per * 0.18, R); g.lineTo(R + per * 0.18, R);
  g.moveTo(R, R - per * 0.18); g.lineTo(R, R + per * 0.18);
  g.stroke();
  // 점수 숫자(가로축 위): 읽기 쉬운 링 번호
  g.font = `700 ${Math.round(per * 0.34)}px "Pretendard Variable", sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let s = 1; s <= 9; s++) {
    g.fillStyle = s >= 5 && s <= 6 ? '#fff' : s >= 3 && s <= 4 ? '#ddd' : '#333';
    g.fillStyle = s === 3 || s === 4 ? '#f2f2f2' : s === 7 || s === 8 ? '#ffe3dd' : s === 5 || s === 6 ? '#e8f3ff' : '#2a2a2a';
    const rr = per * (10.5 - s);
    g.fillText(String(s), R + rr, R - per * 0.001);
    g.fillText(String(s), R - rr, R);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
}

// 과녁(받침대 + 짚 + 면). 면 앞쪽 평면 z=0, 중심 (0, cy) 가 면 중심.
// 부품은 재질별로 합쳐 과녁 하나가 그리기 몇 번으로 끝납니다. 옆 레인 과녁 여럿은 makeTargetRow 로 한 덩어리.
const TARGET_CY = 1.3;
const BOSS_R = 0.665;
const BOSS_D = 0.3;
const LABEL_TEX = new Map();
function labelTex(label) {
  if (LABEL_TEX.has(label)) return LABEL_TEX.get(label);
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 256;
  const c = cv.getContext('2d');
  c.fillStyle = '#f4f1e6'; c.fillRect(0, 0, 512, 256);
  // 종이 얼룩·햇빛 바램
  for (let i = 0; i < 400; i++) { c.fillStyle = `rgba(120,110,80,${Math.random() * 0.05})`; c.fillRect(Math.random() * 512, Math.random() * 256, 3 + Math.random() * 12, 2 + Math.random() * 8); }
  c.strokeStyle = '#c8322c'; c.lineWidth = 14; c.strokeRect(10, 10, 492, 236);
  c.fillStyle = '#18202e'; c.font = '700 150px Anton, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(label, 256, 136);
  c.fillStyle = '#c8322c'; c.font = '700 26px "Pretendard Variable", sans-serif';
  c.fillText('ARCHERY · LANE', 256, 40);
  // 나사 구멍 네 귀퉁이
  c.fillStyle = '#8a8f98';
  for (const [x, y] of [[30, 30], [482, 30], [30, 226], [482, 226]]) { c.beginPath(); c.arc(x, y, 7, 0, Math.PI * 2); c.fill(); }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  LABEL_TEX.set(label, tex);
  return tex;
}
let TGEO = null;
function targetGeos() {
  if (TGEO) return TGEO;
  const boss = new THREE.CylinderGeometry(BOSS_R, BOSS_R, BOSS_D, 64, 3, true);
  boss.rotateX(Math.PI / 2);
  boss.translate(0, 0, -BOSS_D / 2 - 0.02);
  const bossFront = new THREE.CircleGeometry(BOSS_R - 0.02, 64);
  const bossBack = new THREE.CircleGeometry(BOSS_R, 48).rotateY(Math.PI).translate(0, 0, -BOSS_D - 0.02);
  const edge = new THREE.TorusGeometry(BOSS_R - 0.022, 0.024, 8, 64); // 앞 모서리를 둥글게
  edge.translate(0, 0, -0.022);
  const hoop = new THREE.CylinderGeometry(BOSS_R + 0.004, BOSS_R + 0.004, 0.035, 64, 1, true).rotateX(Math.PI / 2);
  const face = new THREE.CircleGeometry(FACE_R, 128);
  const pinHead = new THREE.SphereGeometry(0.011, 10, 6);
  pinHead.scale(1, 1, 0.6);
  const pinShaft = new THREE.CylinderGeometry(0.0022, 0.0022, 0.03, 6).rotateX(Math.PI / 2);
  const beam = new RoundedBoxGeometry(1, 1, 1, 2, 0.12);
  const bolt = new THREE.CylinderGeometry(1, 1, 1, 12);
  const plane = new THREE.PlaneGeometry(1, 1);
  TGEO = { boss, bossFront, bossBack, edge, hoop, face, pinHead, pinShaft, beam, bolt, plane };
  return TGEO;
}
function addTarget(B, m0, label, seed) {
  const G = targetGeos();
  const cy = TARGET_CY;
  const M = (...a) => m0.clone().multiply(mat(...a));
  const r = rnd(seed);
  // 짚 덩어리: 옆면 + 앞 테두리(둥근 모서리) + 앞면(면 바깥으로 보이는 짚) + 뒷면 + 묶은 띠
  B.add('straw', G.boss, M(0, cy, 0, 0, 0, r() * 6), '#ffffff', (x, y) => 0.88 + 0.12 * Math.min(1, (y + 0.7) / 1.4));
  B.add('straw', G.edge, M(0, cy, 0), '#f3e6c8');
  B.add('straw', G.bossBack, M(0, cy, 0), '#d8c49a');
  B.add('strawFace', G.bossFront, M(0, cy, -0.004, 0, 0, r() * 6), '#ffffff');
  for (const z of [-0.11, -0.24]) B.add('cloth', G.hoop, M(0, cy, z), '#6a4a2a');
  // 과녁 종이 + 핀 네 개(색 플라스틱 머리)
  B.add('face', G.face, M(0, cy, 0.002));
  const pinCols = ['#ffd43b', '#3ab4ff', '#ffffff', '#ff5a5f'];
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + k * Math.PI / 2 + (r() - 0.5) * 0.12;
    const rr = FACE_R - 0.028;
    B.add('plastic', G.pinHead, M(Math.cos(a) * rr, cy + Math.sin(a) * rr, 0.008), pinCols[(k + seed) % 4]);
    B.add('metal', G.pinShaft, M(Math.cos(a) * rr, cy + Math.sin(a) * rr, -0.008));
  }
  // 나무 받침대(A 자): 앞다리 둘 + 받침 가로대 + 위 가로대 + 뒷다리 + 볼트
  for (const sx of [-1, 1]) {
    B.add('wood', G.beam, M(sx * 0.46, 0.83, -0.33, 0, 0, -sx * 0.08, 0.075, 1.72, 0.062), '#b07a4a');
    for (const y of [0.56, 1.72]) B.add('metal', G.bolt, M(sx * (0.46 + 0.08 * (y - 0.83)), y, -0.29, Math.PI / 2, 0, 0, 0.012, 0.012, 0.012));
    // 발 받침(바닥에 닿는 고무)
    B.add('rubber', G.beam, M(sx * 0.53, 0.015, -0.33, 0, 0, 0, 0.12, 0.03, 0.1));
  }
  B.add('wood', G.beam, M(0, 0.58, -0.3, 0, 0, 0, 1.2, 0.075, 0.08), '#9c6a3e');
  B.add('wood', G.beam, M(0, 1.74, -0.37, 0, 0, 0, 0.98, 0.06, 0.06), '#9c6a3e');
  B.add('wood', G.beam, M(0, 0.86, -0.8, 0.45, 0, 0, 0.065, 1.8, 0.055), '#a4713f');
  B.add('metal', G.bolt, M(0, 1.66, -0.4, 0, 0, Math.PI / 2, 0.016, 0.1, 0.016));
  // 받침대에 짚을 거는 고리 끈(위 가로대 → 과녁 뒤)
  B.add('cloth', G.beam, M(-0.2, 1.84, -0.24, 0.3, 0, 0, 0.03, 0.2, 0.012), '#2b2b2b');
  B.add('cloth', G.beam, M(0.2, 1.84, -0.24, 0.3, 0, 0, 0.03, 0.2, 0.012), '#2b2b2b');
  // 거리 표지판: 판 + 나무 테 + 말뚝 둘
  if (label) {
    B.add('sign', G.plane, M(0, 0.26, 0.02, 0, 0, 0, 0.7, 0.35));
    B.add('wood', G.beam, M(0, 0.26, 0.005, 0, 0, 0, 0.74, 0.39, 0.024), '#7a5232');
    for (const sx of [-0.25, 0.25]) B.add('wood', G.beam, M(sx, 0.2, -0.02, 0, 0, 0, 0.04, 0.42, 0.035), '#6b4528');
  }
}
let TMATS = null;
function targetMats(faceTex, label) {
  if (!TMATS) {
    const straw = new THREE.MeshStandardMaterial({ map: strawTex(), roughness: 1 });
    TMATS = {
      straw,
      strawFace: new THREE.MeshStandardMaterial({ map: strawFaceTex(), roughness: 1 }),
      cloth: new THREE.MeshStandardMaterial({ roughness: 0.9 }),
      plastic: new THREE.MeshStandardMaterial({ roughness: 0.35 }),
      metal: new THREE.MeshStandardMaterial({ color: '#cfd3da', metalness: 1, roughness: 0.3 }),
      wood: new THREE.MeshStandardMaterial({ map: woodTex(), roughness: 0.7 }),
      rubber: new THREE.MeshStandardMaterial({ color: '#202124', roughness: 0.9 })
    };
  }
  return {
    ...TMATS,
    face: TMATS['face:' + faceTex.id] || (TMATS['face:' + faceTex.id] = new THREE.MeshStandardMaterial({ map: faceTex, roughness: 0.85, metalness: 0 })),
    sign: TMATS['sign:' + label] || (TMATS['sign:' + label] = new THREE.MeshStandardMaterial({ map: labelTex(label || ''), roughness: 0.8 }))
  };
}
export function makeTarget(mats, faceTex, label) {
  const g = new THREE.Group();
  const B = new Batch();
  addTarget(B, new THREE.Matrix4(), label, 1);
  g.add(B.build(targetMats(faceTex, label)));
  // 꽂힌 화살: 면 좌표계(원점 = 면 중심, y 위)
  const stuck = new THREE.Group();
  stuck.position.set(0, TARGET_CY, 0);
  g.add(stuck);
  return { group: g, stuck, cy: TARGET_CY };
}
// 옆 레인 과녁들(꽂힐 일이 없음): 전부 한 덩어리로
export function makeTargetRow(xs, faceTex, label) {
  const B = new Batch();
  xs.forEach((x, i) => addTarget(B, mat(x, 0, 0), label, i + 2));
  return B.build(targetMats(faceTex, label));
}

// 꽂힌 화살 하나(촉이 면에 10cm 박힌 모양). dir = 날아온 방향(과녁 안쪽으로 향하는 단위 벡터)
export function makeStuckArrow(mats, color, x, y, dir) {
  const a = makeArrow(mats, color);
  a.position.set(x, y, 0.0);
  // 화살의 -Z 가 날아가는 방향(= dir). 촉 끝이 박힌 곳이므로 위치를 그만큼 뒤로(사수 쪽)
  const target = new V3().copy(dir).normalize();
  const m = new THREE.Matrix4().lookAt(new V3(0, 0, 0), target, new V3(0, 1, 0));
  // lookAt 은 -Z 가 바라보는 쪽(target)을 향하므로, 화살 -Z = 날아간 방향
  a.quaternion.setFromRotationMatrix(m);
  // 촉 위치 = 원점에서 -Z 로 ARROW_LEN → 박힌 깊이 0.08 만큼만 면 안쪽: 촉이 (x,y,-0.08) 에 오도록 노크 쪽을 뒤로
  const tipLocal = new V3(0, 0, -(ARROW_LEN - 0.015)).applyQuaternion(a.quaternion);
  a.position.set(x - tipLocal.x, y - tipLocal.y, -0.08 - tipLocal.z);
  a.traverse((o) => { o.castShadow = true; });
  return a;
}

// ---------- 풍향계(윈드삭) ----------
export function makeWindsock(mats) {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 6.2, 12), mats.alu);
  pole.position.y = 3.1;
  pole.castShadow = true;
  g.add(pole);
  const seamMat = new THREE.MeshStandardMaterial({ color: '#c94a1c', roughness: 0.8 });
  // 기둥 밑 콘크리트 받침 + 볼트, 꼭대기 회전 고리(칼라)
  const base = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.12, 0.42, 2, 0.03), new THREE.MeshStandardMaterial({ color: '#a7a69f', roughness: 0.95 }));
  base.position.y = 0.06;
  base.castShadow = true; base.receiveShadow = true;
  g.add(base);
  for (const [bx, bz] of [[0.14, 0.14], [-0.14, 0.14], [0.14, -0.14], [-0.14, -0.14]]) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.03, 6), mats.steel);
    b.position.set(bx, 0.13, bz);
    g.add(b);
  }
  const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.02, 24), mats.alu);
  flange.position.y = 0.13;
  g.add(flange);
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.12, 16), mats.aluDark);
  collar.position.y = 6.12;
  g.add(collar);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), mats.aluDark);
  cap.position.y = 6.18;
  g.add(cap);
  const ringTop = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.02, 10, 48), mats.steel);
  ringTop.position.y = 6.2;
  g.add(ringTop);
  const swivel = new THREE.Group(); // 바람 방향으로 돌아가는 부분
  swivel.position.y = 6.2;
  g.add(swivel);
  const segs = [];
  const cols = ['#ff6a2a', '#f6f3ea'];
  const N = 6;
  let parent = swivel;
  for (let i = 0; i < N; i++) {
    const r0 = 0.34 * (1 - i * 0.1);
    const r1 = 0.34 * (1 - (i + 1) * 0.1);
    const pivot = new THREE.Group();
    pivot.position.x = i ? 0.42 : 0.0;
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, 0.42, 24, 2, true),
      new THREE.MeshStandardMaterial({ color: cols[i % 2], map: fabricTex(), roughness: 0.85, side: THREE.DoubleSide }));
    // 이음매(박음질 띠)
    const seam = new THREE.Mesh(new THREE.TorusGeometry(r0, 0.007, 5, 24), seamMat);
    seam.rotation.y = Math.PI / 2;
    pivot.add(seam);
    m.rotation.z = Math.PI / 2;
    m.position.x = 0.21;
    m.castShadow = true;
    pivot.add(m);
    parent.add(pivot);
    parent = pivot;
    segs.push(pivot);
  }
  // wind: 월드 방향 벡터(바람이 불어가는 쪽), speed m/s
  function update(wind, t) {
    const sp = wind ? wind.speed : 0;
    const dirx = wind ? Math.cos(wind.dir) : 1;
    const dirz = wind ? -Math.sin(wind.dir) : 0;
    // 삭은 바람이 불어 가는 방향(+X 가 열린 입구→꼬리)으로 향함
    swivel.rotation.y = Math.atan2(-dirz, dirx);
    const lift = clamp(sp / 6.5, 0, 1); // 1 이면 수평
    segs.forEach((s, i) => {
      const droop = (1 - lift) * 1.0;
      s.rotation.z = -droop * (i === 0 ? 0.5 : 0.3) * (1 - lift * 0.0);
      s.rotation.y = Math.sin(t * (3 + sp * 0.5) + i * 0.9) * 0.06 * (0.3 + lift);
      s.rotation.x = Math.cos(t * (2.2 + sp * 0.4) + i) * 0.05 * (0.3 + lift);
    });
  }
  return { group: g, update };
}

let FLAG_POLE_MAT = null;
let FLAG_GOLD = null;
// 천 결(풍향계 천)
let FABRIC = null;
function fabricTex() {
  if (FABRIC) return FABRIC;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 64; i += 2) { g.fillStyle = 'rgba(0,0,0,0.06)'; g.fillRect(0, i, 64, 1); g.fillRect(i, 0, 1, 64); }
  FABRIC = new THREE.CanvasTexture(cv);
  FABRIC.colorSpace = THREE.SRGBColorSpace;
  FABRIC.wrapS = FABRIC.wrapT = THREE.RepeatWrapping;
  FABRIC.repeat.set(6, 2);
  return FABRIC;
}

// ---------- 깃발(바람에 펄럭) ----------
export function makeFlag(color = '#d33', color2 = '#f5f5f5', height = 5) {
  const g = new THREE.Group();
  const poleMat = FLAG_POLE_MAT || (FLAG_POLE_MAT = new THREE.MeshStandardMaterial({ color: '#d7dbe2', metalness: 0.85, roughness: 0.28 }));
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.042, height, 16), poleMat);
  pole.position.y = height / 2;
  pole.castShadow = true;
  g.add(pole);
  // 꼭대기 금색 공, 밑동 받침, 줄(깃발 줄이 기둥을 따라 내려옴), 줄 거는 고리
  const gold = FLAG_GOLD || (FLAG_GOLD = new THREE.MeshStandardMaterial({ color: '#d9b04a', metalness: 1, roughness: 0.25 }));
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), gold);
  ball.position.y = height + 0.05;
  g.add(ball);
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.18, 16), poleMat);
  foot.position.y = 0.09;
  foot.castShadow = true;
  g.add(foot);
  const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, height - 0.3, 4), new THREE.MeshStandardMaterial({ color: '#e9e6dc', roughness: 0.9 }));
  rope.position.set(0.04, height / 2 + 0.1, 0);
  g.add(rope);
  const cleat = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.08, 0.02), poleMat);
  cleat.position.set(0.04, 1.2, 0);
  g.add(cleat);
  const W = 1.5, H = 0.95, SX = 14, SY = 6;
  const geo = new THREE.PlaneGeometry(W, H, SX, SY);
  const cv = document.createElement('canvas');
  cv.width = 128; cv.height = 80;
  const c = cv.getContext('2d');
  c.fillStyle = color; c.fillRect(0, 0, 128, 80);
  c.fillStyle = color2; c.fillRect(0, 26, 128, 28);
  // 천 결(가로·세로 실), 기둥 쪽 보강 천과 쇠고리 둘, 끝단 박음질
  for (let y = 0; y < 80; y += 2) { c.fillStyle = 'rgba(0,0,0,0.05)'; c.fillRect(0, y, 128, 1); }
  for (let x = 0; x < 128; x += 2) { c.fillStyle = 'rgba(255,255,255,0.04)'; c.fillRect(x, 0, 1, 80); }
  c.fillStyle = 'rgba(245,245,240,0.95)'; c.fillRect(0, 0, 7, 80);
  c.fillStyle = '#8c8f96';
  for (const y of [8, 72]) { c.beginPath(); c.arc(3.5, y, 2.6, 0, Math.PI * 2); c.fill(); }
  c.strokeStyle = 'rgba(0,0,0,0.25)'; c.setLineDash([2, 2]); c.lineWidth = 1;
  c.strokeRect(9, 2, 116, 76);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, side: THREE.DoubleSide });
  const cloth = new THREE.Mesh(geo, mat);
  cloth.castShadow = true;
  const holder = new THREE.Group();
  holder.position.y = height - H / 2 - 0.05;
  holder.add(cloth);
  g.add(holder);
  const base = geo.attributes.position.array.slice();
  const phase = Math.random() * 6;
  function update(wind, t) {
    const sp = wind ? wind.speed : 0;
    const dirx = wind ? Math.cos(wind.dir) : 1;
    const dirz = wind ? -Math.sin(wind.dir) : 0;
    holder.rotation.y = Math.atan2(-dirz, dirx);
    const amp = 0.05 + sp * 0.03;
    const droop = clamp(1 - sp / 6, 0, 1) * 0.7;
    const p = geo.attributes.position.array;
    for (let i = 0; i < p.length; i += 3) {
      const u = (base[i] + W / 2) / W; // 0 = 기둥 쪽, 1 = 끝
      const x = base[i] + W / 2;
      p[i] = x * (1 - droop * u * 0.4) + 0;
      p[i + 1] = base[i + 1] - droop * u * u * 0.6;
      p[i + 2] = Math.sin(u * 7 - t * (4 + sp * 0.9) + phase + base[i + 1] * 2) * amp * u;
    }
    geo.attributes.position.needsUpdate = true;
    geo.computeVertexNormals();
  }
  return { group: g, update };
}

// ---------- 잔디 텍스처(깎은 줄무늬) ----------
export function makeGrassTexture() {
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 512;
  const g = cv.getContext('2d');
  for (let i = 0; i < 8; i++) {
    g.fillStyle = i % 2 ? '#4f8a3a' : '#5a9843';
    g.fillRect(0, (i * 512) / 8, 512, 512 / 8);
  }
  // 잔디 결 잡음
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = `rgba(${20 + Math.random() * 60},${70 + Math.random() * 90},${20 + Math.random() * 40},${0.05 + Math.random() * 0.08})`;
    g.fillRect(Math.random() * 512, Math.random() * 512, 1 + Math.random() * 2, 3 + Math.random() * 6);
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

// ---------- 사로(쏘는 길): 짧게 깎은 밝은 잔디 + 밟혀 닳은 흙빛, 가장자리는 부드럽게 사라짐 ----------
let LANE_TEX = null;
export function makeLaneTexture() {
  if (LANE_TEX) return LANE_TEX;
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 512;
  const g = cv.getContext('2d');
  const r = rnd(44);
  g.fillStyle = '#86b46a'; g.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 7000; i++) {
    const l = r();
    g.fillStyle = l < 0.6 ? `rgba(${60 + r() * 50},${110 + r() * 70},${40 + r() * 30},0.35)` : `rgba(${140 + r() * 40},${120 + r() * 30},${70 + r() * 30},${0.12 + r() * 0.15})`;
    g.fillRect(r() * 256, r() * 512, 1 + r() * 2, 2 + r() * 5);
  }
  // 가운데 밟힌 자국(흙빛 얼룩)
  for (let i = 0; i < 60; i++) {
    const x = 128 + (r() - 0.5) * 90, y = r() * 512;
    const gr = g.createRadialGradient(x, y, 1, x, y, 10 + r() * 18);
    gr.addColorStop(0, 'rgba(150,125,80,0.28)'); gr.addColorStop(1, 'rgba(150,125,80,0)');
    g.fillStyle = gr; g.fillRect(x - 30, y - 30, 60, 60);
  }
  // 가장자리 알파(지우개)
  g.globalCompositeOperation = 'destination-in';
  const e = g.createLinearGradient(0, 0, 256, 0);
  e.addColorStop(0, 'rgba(0,0,0,0)'); e.addColorStop(0.18, 'rgba(0,0,0,0.9)'); e.addColorStop(0.82, 'rgba(0,0,0,0.9)'); e.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = e; g.fillRect(0, 0, 256, 512);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  LANE_TEX = t;
  return t;
}
// 잔디에 칠한 흰 선: 가장자리가 살짝 번지고 군데군데 바램
let LINE_TEX = null;
export function makeLineTexture() {
  if (LINE_TEX) return LINE_TEX;
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 64;
  const g = cv.getContext('2d');
  const r = rnd(8);
  g.fillStyle = 'rgba(246,246,238,0.95)'; g.fillRect(0, 6, 256, 52);
  g.fillStyle = 'rgba(246,246,238,0.45)'; g.fillRect(0, 2, 256, 4); g.fillRect(0, 58, 256, 4);
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(0,0,0,${0.2 + r() * 0.5})`; g.fillRect(r() * 256, r() * 64, 1 + r() * 2, 2 + r() * 4); }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  LINE_TEX = t;
  return t;
}

// ---------- 하늘 돔(그라데이션 + 해) ----------
export function makeSky(sunDir) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { uSun: { value: sunDir.clone().normalize() } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `
      varying vec3 vP; uniform vec3 uSun;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
      void main(){
        vec3 d = normalize(vP);
        float h = clamp(d.y, -0.2, 1.0);
        vec3 horizon = vec3(0.80, 0.88, 0.96);
        vec3 zenith = vec3(0.16, 0.42, 0.82);
        vec3 col = mix(horizon, zenith, pow(max(h, 0.0), 0.55));
        float s = max(dot(d, normalize(uSun)), 0.0);
        col += vec3(1.0, 0.92, 0.75) * (pow(s, 600.0) * 3.0 + pow(s, 28.0) * 0.38 + pow(s, 6.0) * 0.12);
        // 구름: 위쪽 평면에 투영한 잡음
        if (d.y > 0.02) {
          vec2 uv = d.xz / (d.y + 0.25) * 1.5;
          float n = noise(uv * 1.6) * 0.55 + noise(uv * 3.4) * 0.3 + noise(uv * 7.0) * 0.15;
          float c = smoothstep(0.52, 0.78, n);
          col = mix(col, vec3(1.0), c * 0.82 * smoothstep(0.02, 0.2, d.y));
        }
        col = mix(col, vec3(0.7, 0.8, 0.7), smoothstep(0.0, -0.2, d.y));
        gl_FragColor = vec4(col, 1.0);
      }`
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), mat);
  mesh.renderOrder = -10;
  return mesh;
}

export { RING_W, X_R };
