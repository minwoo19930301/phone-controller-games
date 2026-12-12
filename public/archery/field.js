// 사격장 큰 소품: 양옆 관람석(알루미늄 계단식 좌석 + 지붕 + 관중), 과녁 뒤 생울타리, 숲 나무.
// 관중은 공통 사람 키트 makeCrowd(앉은 자세)입니다. 관람석 좌석 높이(0.45m)와 발판은 키트의 앉기 자세에 맞췄습니다.
import * as THREE from 'three';
import { addGrove } from '/golf/nature.js';
import { Structure, pool, surface } from '/common/sport-venues.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { makeCrowd } from '/common/human.js';
import { Batch, mat, rnd, brushedTex, leafTex, woodTex } from './build.js';

const RISE = 0.45; // 한 줄 높이 = 키트 앉기 좌석 높이
const DEPTH = 0.8; // 한 줄 깊이
export const CROWD_LAYER = 1; // 관중은 주 카메라만 그립니다(조준경·클로즈업 패스는 건너뜀)

// 관람석 하나(지역 좌표: 맨 앞줄 좌석 앞이 z=0 근처, 뒤로 갈수록 -z·위). 관중 자리(발 바닥 = 발판 위)를 같이 돌려줍니다.
function addBleacher(M, rows, len, seed, seats) {
  const r = rnd(seed);
  const plank = new RoundedBoxGeometry(1, 1, 1, 2, 0.12);
  const box = new THREE.BoxGeometry(1, 1, 1);
  const pipe = new THREE.CylinderGeometry(1, 1, 1, 10);
  const footY = (i) => 0.06 + i * RISE;
  const zSeat = (i) => -i * DEPTH;
  const bays = Math.max(2, Math.round(len / 3.2));
  for (let i = 0; i < rows; i++) {
    const fy = footY(i);
    const zs = zSeat(i);
    // 좌석 널 두 장(사이 틈), 발판 널 두 장
    for (const [dz, d] of [[-0.1, 0.13], [0.05, 0.13]]) M.add('alu', plank, mat(0, fy + RISE - 0.02, zs + dz, 0, 0, 0, len, 0.04, d), '#d9dde3');
    for (const [dz, d] of [[0.31, 0.19], [0.52, 0.19]]) M.add('alu', plank, mat(0, fy - 0.02, zs + dz, 0, 0, 0, len, 0.035, d), '#b9bec6');
    // 좌석 앞 수직판(가림판) + 아래 받침
    M.add('panel', box, mat(0, fy + RISE / 2 - 0.02, zs + 0.15, 0, 0, 0, len, RISE - 0.04, 0.012), '#56657a', (x, y) => 0.75 + 0.25 * clamp01((y - fy) / RISE));
    // 좌석 번호 칸 표시(색 띠): 일정 간격으로 작은 판
    for (let k = 0; k < Math.floor(len / 0.55); k++) {
      const x = -len / 2 + 0.3 + k * 0.55;
      M.add('panel', box, mat(x, fy + RISE - 0.05, zs + 0.123, 0, 0, 0, 0.06, 0.03, 0.01), '#f2f2f2');
    }
    // 관중 자리
    for (let k = 0; k < 16; k++) {
      if (r() < 0.3) continue;
      const x = (k / 15 - 0.5) * (len - 1.2) + (r() - 0.5) * 0.18;
      seats.push({ x, y: fy, z: zs + 0.03 });
    }
  }
  // 옆 틀(양 끝과 칸마다): 비스듬한 보 + 세로 기둥 + 가로대
  const topY = footY(rows - 1) + RISE;
  const backZ = zSeat(rows - 1) - 0.25;
  for (let b = 0; b <= bays; b++) {
    const x = -len / 2 + (b / bays) * len;
    const ang = Math.atan2(topY - 0.05, -(backZ - 0.6));
    const L = Math.hypot(topY - 0.05, backZ - 0.6);
    M.add('steel', box, mat(x, (topY + 0.05) / 2 - 0.12, (backZ + 0.6) / 2, ang, 0, 0, 0.08, 0.14, L), '#7c8796');
    for (let i = 0; i < rows; i += 2) {
      const h = footY(i) + RISE - 0.06;
      M.add('steel', box, mat(x, h / 2, zSeat(i) - 0.1, 0, 0, 0, 0.07, h, 0.07), '#6d7787');
    }
    M.add('steel', box, mat(x, topY / 2, backZ, 0, 0, 0, 0.09, topY, 0.09), '#6d7787');
  }
  // 바닥 쪽 수평 가로대(뒤)
  M.add('steel', box, mat(0, 0.25, backZ, 0, 0, 0, len, 0.08, 0.08), '#6d7787');
  // 뒤·옆 난간(관)
  const railY = topY + 1.0;
  M.add('rail', pipe, mat(0, railY, backZ, 0, 0, Math.PI / 2, 0.025, len, 0.025), '#cfd5dd');
  M.add('rail', pipe, mat(0, railY - 0.5, backZ, 0, 0, Math.PI / 2, 0.018, len, 0.018), '#cfd5dd');
  for (let b = 0; b <= bays * 2; b++) {
    const x = -len / 2 + (b / (bays * 2)) * len;
    M.add('rail', pipe, mat(x, (topY + railY) / 2, backZ, 0, 0, 0, 0.02, railY - topY, 0.02), '#cfd5dd');
  }
  for (const sx of [-1, 1]) {
    const x = sx * len / 2;
    const ang = Math.atan2(topY, -backZ);
    const L = Math.hypot(topY, backZ);
    M.add('rail', pipe, mat(x, topY / 2 + 0.95, backZ / 2, ang - Math.PI / 2, 0, 0, 0.022, L, 0.022), '#cfd5dd');
  }
  // 지붕: 얇은 판(앞으로 살짝 내려감) + 앞 처마 띠 + 뒤·앞 기둥 + 아래 트러스
  const roofY = topY + 2.6;
  const roofD = rows * DEPTH + 2.2;
  const roofZ = backZ + roofD / 2 - 0.4;
  M.add('roof', plank, mat(0, roofY, roofZ, -0.06, 0, 0, len + 1.2, 0.1, roofD), '#eef0f3', (x, y) => (y < roofY ? 0.82 : 1));
  M.add('panel', box, mat(0, roofY - 0.12 - Math.sin(0.06) * roofD / 2, roofZ + roofD / 2, -0.06, 0, 0, len + 1.25, 0.3, 0.05), '#2c6fb7');
  for (let b = 0; b <= bays; b++) {
    const x = -len / 2 + (b / bays) * len;
    M.add('steel', pipe, mat(x, roofY / 2, backZ - 0.1, 0, 0, 0, 0.07, roofY, 0.07), '#8d96a4');
    if (b % 2 === 0) M.add('steel', pipe, mat(x, (roofY - 0.2) / 2, roofZ + roofD / 2 - 0.5, 0, 0, 0, 0.06, roofY - 0.2, 0.06), '#8d96a4');
    M.add('steel', box, mat(x, roofY - 0.18, roofZ, -0.06, 0, 0, 0.06, 0.16, roofD - 0.3), '#8d96a4');
  }
  // 바닥 콘크리트 판(접지)
  M.add('concrete', box, mat(0, 0.015, (backZ + 0.8) / 2, 0, 0, 0, len + 1.4, 0.03, -backZ + 1.6), '#a9aaa2');
}
const clamp01 = (x) => Math.max(0, Math.min(1, x));

// 양옆 관람석 한 쌍(가운데 x=0, 과녁 쪽 z 는 호출하는 쪽이 group.position.z 로 정함)
export function makeStandsPair({ rows = 6, len = 22, gap = 19 } = {}) {
  const group = new THREE.Group();
  group.name = 'stands';
  const M = new Batch();
  const seats = [];
  for (const s of [-1, 1]) {
    const local = [];
    const sub = new Batch();
    addBleacher(sub, rows, len, 5 + s, local);
    // 이 관람석 좌표 → 쌍 좌표: y 축으로 -s·90° 돌리고 x=±gap
    const yaw = -s * Math.PI / 2;
    const m = mat(s * gap, 0, 0, 0, yaw, 0);
    for (const [key, list] of sub.parts) for (const g of list) { g.applyMatrix4(m); if (!M.parts.has(key)) M.parts.set(key, []); M.parts.get(key).push(g); }
    const c = Math.cos(yaw), sn = Math.sin(yaw);
    for (const p of local) seats.push({ x: s * gap + p.x * c + p.z * sn, y: p.y, z: -p.x * sn + p.z * c, yaw });
  }
  const alu = new THREE.MeshStandardMaterial({ map: brushedTex(), metalness: 0.35, roughness: 0.45 });
  alu.map.repeat.set(6, 1);
  const mats = {
    alu,
    panel: new THREE.MeshStandardMaterial({ metalness: 0.15, roughness: 0.6 }),
    steel: new THREE.MeshStandardMaterial({ metalness: 0.7, roughness: 0.42 }),
    rail: new THREE.MeshStandardMaterial({ metalness: 0.9, roughness: 0.25 }),
    roof: new THREE.MeshStandardMaterial({ metalness: 0.1, roughness: 0.55 }),
    concrete: new THREE.MeshStandardMaterial({ roughness: 0.95 })
  };
  group.add(M.build(mats));
  // 관중(앉은 사람, 바리에이션 6개 = 그리기 6번)
  const crowd = makeCrowd({
    count: seats.length,
    positions: seats,
    colours: ['#2c6fb7', '#e0a526', '#d24a3b', '#3a9d63', '#f4f4f2', '#1d2a44', '#ff8a3c'],
    seed: 3,
    seated: true
  });
  crowd.root.traverse((o) => o.layers.set(CROWD_LAYER));
  group.add(crowd.root);
  return {
    group,
    crowd,
    update(dt) { crowd.update(dt); },
    dispose() {
      crowd.dispose();
      group.traverse((o) => { if (o.isMesh && o.geometry && !o.isInstancedMesh) o.geometry.dispose(); });
      group.removeFromParent();
    }
  };
}

// 과녁 뒤 생울타리: 잎 텍스처, 윗면이 들쭉날쭉, 아래로 갈수록 어두움(그늘). 폭 w, 높이 h.
export function makeHedge(w = 70, h = 7, depth = 1.6) {
  const g = new THREE.Group();
  const r = rnd(31);
  const n1 = (x) => Math.sin(x * 0.9) * 0.18 + Math.sin(x * 2.3 + 1.7) * 0.1 + Math.sin(x * 5.1 + 0.3) * 0.05;
  // 앞면: 격자 평면을 잎 덩어리처럼 울퉁불퉁하게
  const SX = 280, SY = 28;
  const front = new THREE.PlaneGeometry(w, h, SX, SY);
  const p = front.attributes.position;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i) + h / 2;
    const bump = Math.sin(x * 3.1 + y * 2.2) * 0.06 + Math.sin(x * 7.7 - y * 5.3) * 0.035 + Math.sin(x * 1.3 + y * 0.7) * 0.08;
    const top = y > h - 0.05 ? n1(x) : (y / h) * n1(x);
    p.setXYZ(i, x, y + top, bump + (y < 0.3 ? 0.06 * (1 - y / 0.3) : 0));
    const k = 0.55 + 0.45 * clamp01(y / (h * 0.6)) + (r() - 0.5) * 0.06;
    const tint = 0.9 + 0.1 * Math.sin(x * 0.21);
    col[i * 3] = 0.78 * k * tint; col[i * 3 + 1] = 0.95 * k; col[i * 3 + 2] = 0.72 * k * tint;
  }
  front.setAttribute('color', new THREE.BufferAttribute(col, 3));
  front.computeVertexNormals();
  const tex = cachedTex('hedge', leafTex, w / 2.2, h / 2.2);
  const leafMat = new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: 0.9, color: '#9bc08a' });
  surface(leafMat, `
    vec3 leaves = texture2D(uVenueGrain, vVenueWorld.xy * .088).rgb - .5;
    float variation = dot(leaves,vec3(.32,.50,.28));
    diffuseColor.rgb *= vec3(1.18,.85,1.13) * (1.+variation);
  `);
  const fm = new THREE.Mesh(front, leafMat);
  fm.position.z = depth / 2;
  fm.receiveShadow = false; // 잎 덩어리 위 그림자 얼룩이 지저분해서 받지 않음(아래 그늘은 꼭짓점 색)
  g.add(fm);
  // 윗면: 둥근 덮개(반원 기둥)를 들쭉날쭉하게
  const topG = new THREE.CylinderGeometry(depth / 2, depth / 2, w, 14, SX, true, 0, Math.PI);
  const tp = topG.attributes.position;
  const tcol = new Float32Array(tp.count * 3);
  for (let i = 0; i < tp.count; i++) {
    const along = tp.getY(i);
    const bump = 1 + Math.sin(along * 3.7 + tp.getX(i) * 4) * 0.08;
    tp.setXYZ(i, tp.getX(i) * bump + n1(along), along, tp.getZ(i) * bump);
    const k = 0.95 + Math.sin(along * 0.4) * 0.05;
    tcol[i * 3] = 0.82 * k; tcol[i * 3 + 1] = 1.0 * k; tcol[i * 3 + 2] = 0.75 * k;
  }
  topG.setAttribute('color', new THREE.BufferAttribute(tcol, 3));
  topG.computeVertexNormals();
  const tm = new THREE.Mesh(topG, leafMat);
  // 기둥 축을 x 로 눕히면 반원(θ 0..π)이 위를 봅니다
  tm.rotation.z = Math.PI / 2;
  tm.position.set(0, h, 0);
  g.add(tm);
  // 뒷면(멀리서 하늘이 비치지 않게)과 몸통
  const back = new THREE.Mesh(new THREE.BoxGeometry(w, h, depth * 0.9), new THREE.MeshStandardMaterial({ color: '#2a4a2c', roughness: 1 }));
  back.position.set(0, h / 2, -0.05);
  back.castShadow = true;
  g.add(back);
  // 앞 발치의 그늘 띠(땅과 닿는 곳)
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(w, 1.6), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.22, depthWrite: false }));
  shade.rotation.x = -Math.PI / 2;
  shade.position.set(0, 0.012, depth / 2 + 0.6);
  shade.material.map = groundFadeTex();
  g.add(shade);
  return g;
}
// 반복 수만 다른 텍스처 복제본(거리를 바꿔 세계를 다시 지어도 새로 만들지 않음)
const TEXC = {};
function cachedTex(key, make, rx, ry) {
  if (!TEXC[key]) {
    const t = make().clone();
    t.needsUpdate = true;
    t.repeat.set(rx, ry);
    TEXC[key] = t;
  }
  return TEXC[key];
}
let FADE = null;
function groundFadeTex() {
  if (FADE) return FADE;
  const cv = document.createElement('canvas');
  cv.width = 4; cv.height = 64;
  const c = cv.getContext('2d');
  const gr = c.createLinearGradient(0, 0, 0, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = gr; c.fillRect(0, 0, 4, 64);
  FADE = new THREE.CanvasTexture(cv);
  return FADE;
}

// 나무: 줄기(가지 둘) + 울퉁불퉁한 잎 덩어리 세 개. 인스턴스로 그리고, 잎은 아래가 어둡고 위가 밝습니다.
const TREE_GEO = {};
function treeGeos(detail) {
  if (TREE_GEO[detail]) return TREE_GEO[detail];
  const B = new Batch();
  const trunk = new THREE.CylinderGeometry(0.2, 0.38, 4.4, 9, 4);
  trunk.translate(0, 2.2, 0);
  B.add('t', trunk, null, '#ffffff', (x, y) => 0.75 + 0.25 * Math.min(1, y / 4));
  const br = new THREE.CylinderGeometry(0.07, 0.14, 1.8, 6);
  br.translate(0, 0.9, 0);
  B.add('t', br, mat(0.1, 2.6, 0, 0, 0, -0.75));
  B.add('t', br, mat(-0.1, 3.0, 0.05, 0.3, 0, 0.8, 0.85));
  const trunkGeo = mergeList(B.parts.get('t'));
  // 잎 덩어리: 세분한 정이십면체를 잡음으로 부풀림
  const crown = new THREE.IcosahedronGeometry(1, detail);
  const p = crown.attributes.position;
  const col = new Float32Array(p.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const n = 1 + Math.sin(v.x * 5.1 + v.y * 3.3) * 0.08 + Math.sin(v.y * 7.9 - v.z * 6.1) * 0.06 + Math.sin(v.z * 11.3 + v.x * 9.2) * 0.04;
    p.setXYZ(i, v.x * n, v.y * n * 0.9, v.z * n);
    const k = 0.55 + 0.45 * (v.y * 0.5 + 0.5);
    col[i * 3] = k; col[i * 3 + 1] = k; col[i * 3 + 2] = k;
  }
  crown.setAttribute('color', new THREE.BufferAttribute(col, 3));
  crown.computeVertexNormals();
  TREE_GEO[detail] = { trunk: trunkGeo, crown };
  return TREE_GEO[detail];
}
function mergeList(list) {
  // Batch.parts 의 기하는 모두 같은 속성이라 바로 합칩니다
  const pos = [], nor = [], uv = [], col = [];
  for (const x of list) {
    pos.push(...x.attributes.position.array); nor.push(...x.attributes.normal.array);
    uv.push(...x.attributes.uv.array); col.push(...x.attributes.color.array);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}
// 나무는 주 카메라·조준경만 그립니다(과녁 클로즈업에는 울타리에 가려 안 보임). 그림자 지도는 조준경이나 주 패스에서 먼저 그려집니다.
export const TREE_LAYER = 2;
export function makeTrees(count, rangeFn, seed = 7, { detail = 3, shadow = true } = {}) {
  const g = new THREE.Group();
  const r = rnd(seed);
  const G = treeGeos(detail);
  const bark = cachedTex('bark', woodTex, 2, 3);
  const trunks = new THREE.InstancedMesh(G.trunk, new THREE.MeshStandardMaterial({ map: bark, color: '#6b5440', roughness: 1, vertexColors: true }), count);
  const lt = cachedTex('crown', leafTex, 3, 3);
  const crowns = new THREE.InstancedMesh(G.crown, new THREE.MeshStandardMaterial({ map: lt, roughness: 0.95, vertexColors: true }), count * 3);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const col = new THREE.Color();
  const V3 = THREE.Vector3;
  let ci = 0;
  for (let i = 0; i < count; i++) {
    const [x, z] = rangeFn(r);
    const s = 0.8 + r() * 1.6;
    q.setFromAxisAngle(new V3(0, 1, 0), r() * Math.PI * 2);
    m.compose(new V3(x, 0, z), q, new V3(s, s, s));
    trunks.setMatrixAt(i, m);
    for (let k = 0; k < 3; k++) {
      const cs = (2.1 + r() * 1.2) * s;
      q.setFromAxisAngle(new V3(0, 1, 0), r() * Math.PI * 2);
      m.compose(new V3(x + (r() - 0.5) * 1.6 * s, (3.8 + k * 1.1 + r()) * s, z + (r() - 0.5) * 1.6 * s), q, new V3(cs, cs * 0.85, cs));
      crowns.setMatrixAt(ci, m);
      col.setHSL(0.25 + r() * 0.07, 0.35 + r() * 0.2, 0.42 + r() * 0.12);
      crowns.setColorAt(ci, col);
      ci++;
    }
  }
  trunks.castShadow = shadow; crowns.castShadow = shadow;
  crowns.receiveShadow = shadow;
  trunks.layers.set(TREE_LAYER); crowns.layers.set(TREE_LAYER);
  g.add(trunks, crowns);
  return g;
}


// 경기장 뒤쪽 능선과 좌우 가로수. 거리 변경 시 같은 숲을 이동시켜 재사용한다.
export function makePark() {
  const park = new THREE.Group();
  const rand = rnd(398);
  const stands = new Structure();
  const groves = { tallpine: [], oak: [], redpine: [], gorse: [] };
  const plant = (kind, x, z, s) => {
    groves[kind].push({ x, y: 0, z, s, r: rand() * Math.PI, tint: rand() });
  };
  for (let i = 0; i < 160; ++i) {
    const x = (rand() - .5) * 240;
    const z = -20 - rand() * 54;
    plant(i % 4 === 0 ? 'oak' : 'tallpine', x, z, .68 + rand() * .77);
  }
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 41; ++i) {
      const z = -10 + 3.1 * i;
      plant(i % 3 ? 'redpine' : 'oak', sign * (32 + rand() * 12), z, .88 + rand() * .9);
      plant('gorse', sign * (27 + rand() * 4), z, 1.1 + rand());
    }
    // 잔디 바깥쪽 벤치와 목제 플랜터.
    for (let i = 0; i < 4; ++i) {
      const x = sign * (13.8 + 3.7 * i);
      stands.box(0x7a5a43, x, .34, -10.5, 3.54, .68, 1.4);
      stands.beam(0x414843, x, .67, -10.5, 3.59, .085, 1.46);
      for (let k = -1; k <= 1; ++k) plant('gorse', x + k, -10.5, .92 + .13 * rand());
      for (const dx of [-1.1, 1.1]) stands.beam(0x56635c, x + dx, .21, -9.29, .08, .43, .66);
      for (let k = 0; k < 4; ++k) stands.box(0xb18d66, x, .46, -9.06 - k * .15, 3.12, .065, .13);
    }
    pool(park, sign*19.35, .012, -10.35, 22, 6.2, 0x17251c, .76);
  }
  stands.build(park, 'Garden seating', true);
  for (const [kind, trees] of Object.entries(groves)) addGrove(park, kind, trees).layers.set(TREE_LAYER);
  return park;
}
