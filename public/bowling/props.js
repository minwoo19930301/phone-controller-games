// 볼링장 소품(12/7 다듬기): 볼 리턴, 하우스 볼 랙, 장식 공(인스턴스), 핀 덱 위 마스킹 간판(전 레인 한 장),
// 킥백(레인 사이 옆판), 피트 커튼, 레인 사이 캡, 파울 라인 센서, 벽 흡음판, 바닥 접지 그림자, 정적 메시 합치기.
// 그림만 바꿉니다. 판정·물리(physics.mjs)는 이 파일의 크기·자리에 기대지 않습니다.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { C } from './physics.mjs';

const TAU = Math.PI * 2;
export const NO_MIRROR = 1; // 레인 거울에는 안 비치는 층(카메라는 0·1 층을 다 봄)

// 씨앗 난수(장식 배치가 매번 같게)
function mkRng(seed) { let a = seed >>> 0; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; }

export function canvasTexture(w, h, draw, { repeat, srgb = true, aniso = 8 } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}
export function setLayer(o, layer = NO_MIRROR) { o.traverse((c) => c.layers.set(layer)); return o; }

// ---------- 정적 메시 합치기: 재질·그림자·층이 같은 것끼리 한 메시로 ----------
// userData.keep 이 있는 메시(또는 그 조상)는 그대로 둡니다(움직이는 것).
export function mergeStatic(root) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map();
  const drop = [];
  const m = new THREE.Matrix4();
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || Array.isArray(o.material) || o.material.isShaderMaterial) return;
    for (let p = o; p && p !== root.parent; p = p.parent) if (p.userData.keep) return;
    if (!o.visible) return;
    const key = [o.material.uuid, o.castShadow, o.receiveShadow, o.layers.mask, o.renderOrder].join('|');
    let b = buckets.get(key);
    if (!b) { b = { mat: o.material, cast: o.castShadow, recv: o.receiveShadow, layers: o.layers.mask, ro: o.renderOrder, geos: [] }; buckets.set(key, b); }
    m.multiplyMatrices(inv, o.matrixWorld);
    let g = o.geometry.index ? o.geometry.clone() : o.geometry.clone();
    if (!g.index) { const n = g.attributes.position.count; const idx = new (n > 65535 ? Uint32Array : Uint16Array)(n); for (let i = 0; i < n; i++) idx[i] = i; g.setIndex(new THREE.BufferAttribute(idx, 1)); }
    g.applyMatrix4(m);
    if (m.determinant() < 0) { const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } }
    g.clearGroups();
    b.geos.push(g);
    drop.push(o);
  });
  for (const o of drop) o.removeFromParent();
  for (const b of buckets.values()) {
    if (!b.geos.length) continue;
    const names = Object.keys(b.geos[0].attributes).filter((n) => b.geos.every((g) => g.attributes[n] && g.attributes[n].itemSize === b.geos[0].attributes[n].itemSize));
    for (const g of b.geos) for (const n of Object.keys(g.attributes)) if (!names.includes(n)) g.deleteAttribute(n);
    for (const g of b.geos) for (const n of names) if (g.attributes[n].isInterleavedBufferAttribute) g.setAttribute(n, g.attributes[n].clone());
    // 색 속성은 같은 개수(3)로 맞춤
    const merged = mergeGeometries(b.geos, false);
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, b.mat);
    mesh.castShadow = b.cast; mesh.receiveShadow = b.recv; mesh.layers.mask = b.layers; mesh.renderOrder = b.ro;
    mesh.name = 'merged';
    root.add(mesh);
  }
  return root;
}

// ---------- 공용 재질 ----------
const MAT = {};
function mats() {
  if (MAT.ok) return MAT;
  MAT.chrome = new THREE.MeshStandardMaterial({ color: '#e6e9ef', metalness: 1, roughness: 0.16, envMapIntensity: 1.6 });
  MAT.brushed = new THREE.MeshStandardMaterial({ color: '#9aa1ad', metalness: 0.9, roughness: 0.34, envMapIntensity: 1.2, map: brushedTex() });
  MAT.gunmetal = new THREE.MeshPhysicalMaterial({ color: '#23272f', metalness: 0.55, roughness: 0.38, clearcoat: 0.5, clearcoatRoughness: 0.25, envMapIntensity: 1.0, map: speckleTex('#3a3f49', '#1c2027') });
  MAT.rubber = new THREE.MeshStandardMaterial({ color: '#121316', roughness: 0.85 });
  MAT.black = new THREE.MeshStandardMaterial({ color: '#050506', roughness: 0.9 });
  MAT.blob = new THREE.MeshBasicMaterial({ alphaMap: blobTex(), transparent: true, depthWrite: false, color: '#000000', opacity: 0.55, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  MAT.ok = true;
  return MAT;
}
function brushedTex() {
  return canvasTexture(256, 64, (g, w, h) => {
    const r = mkRng(7);
    g.fillStyle = '#c9cdd4'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '40,44,52'},${0.05 + r() * 0.09})`; g.fillRect(0, r() * h, w, 0.6 + r()); }
  }, { repeat: [2, 1] });
}
function speckleTex(a, b) {
  return canvasTexture(256, 256, (g, w, h) => {
    const r = mkRng(11);
    g.fillStyle = b; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { g.fillStyle = r() < 0.5 ? a : 'rgba(255,255,255,0.05)'; g.globalAlpha = 0.25 + r() * 0.4; g.fillRect(r() * w, r() * h, 1.2, 1.2); }
    g.globalAlpha = 1;
  }, { repeat: [3, 3] });
}
function blobTex() {
  return canvasTexture(128, 128, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  }, { srgb: false });
}
// 바닥 접지 그림자(물건 아래 부드러운 어둠). alphaMap 대신 흰 원을 검정색으로 곱합니다.
export function contactShadow(w, d, opacity = 0.55) {
  const M = mats();
  const mat = opacity === 0.55 ? M.blob : M.blob.clone();
  mat.opacity = opacity;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), mat);
  mesh.position.y = 0.002;
  mesh.renderOrder = 1;
  return mesh;
}

// 굽은 관(크롬 레일 등)
function tube(points, r, seg = 48, closed = false) {
  const curve = new THREE.CatmullRomCurve3(points, closed, 'catmullrom', 0.2);
  return new THREE.TubeGeometry(curve, seg, r, 12, closed);
}
function rbox(w, h, d, r, seg = 3) { return new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4)); }

// ---------- 공(장식용 인스턴스): 회색 소용돌이 + 사람마다 색, 지공 구멍 ----------
let decoBallTex = null;
function grayBallTexture() {
  if (decoBallTex) return decoBallTex;
  decoBallTex = canvasTexture(512, 256, (g, w, h) => {
    g.fillStyle = '#7a7a7a'; g.fillRect(0, 0, w, h);
    const r = mkRng(91);
    for (let k = 0; k < 30; k++) {
      const y0 = r() * h, amp = 10 + r() * 44, ph = r() * TAU, wd = 5 + r() * 26;
      g.strokeStyle = k % 3 === 0 ? '#ffffff' : k % 3 === 1 ? '#b8b8b8' : '#3c3c3c';
      g.globalAlpha = 0.22 + r() * 0.4; g.lineWidth = wd;
      g.beginPath();
      for (let x = 0; x <= w; x += 8) { const y = y0 + Math.sin(x / w * TAU * (1 + (k % 3)) + ph) * amp; if (x === 0) g.moveTo(x, y); else g.lineTo(x, y); }
      g.stroke();
    }
    g.globalAlpha = 1;
    for (let i = 0; i < 1800; i++) { g.fillStyle = `rgba(255,255,255,${r() * 0.18})`; g.fillRect(r() * w, r() * h, 1, 1); }
  });
  return decoBallTex;
}
// 지공 구멍 하나: 공 겉면에 붙는 어두운 원판(가운데로 갈수록 깊어 보이게 꼭짓점 색) + 가장자리 둥근 턱(빛을 받음).
// 공은 속이 찬 메시라 진짜 구멍은 못 파므로, 원판의 명암으로 깊이를 그립니다. 반지름 1, 법선 +Y.
let holeGeo = null;
export function holeGeometry() {
  if (holeGeo) return holeGeo;
  const disc = new THREE.RingGeometry(0.0, 1, 28, 5).rotateX(-Math.PI / 2);
  const dp = disc.attributes.position;
  const dc = new Float32Array(dp.count * 3);
  for (let i = 0; i < dp.count; i++) {
    const r = Math.hypot(dp.getX(i), dp.getZ(i));
    // 바닥은 거의 검정, 벽(가장자리 쪽)은 빛이 조금 들어 밝게. 한쪽(+x)이 더 밝아 비스듬한 빛처럼.
    const wall = Math.max(0, (r - 0.5) / 0.5) ** 1.6;
    const side = 0.75 + 0.25 * (dp.getX(i) / Math.max(r, 1e-3));
    const v = 0.015 + 0.22 * wall * side;
    dc[i * 3] = dc[i * 3 + 1] = dc[i * 3 + 2] = v;
  }
  disc.setAttribute('color', new THREE.BufferAttribute(dc, 3));
  disc.deleteAttribute('uv');
  const lip = new THREE.TorusGeometry(1.0, 0.065, 6, 28).rotateX(Math.PI / 2).scale(1, 0.5, 1);
  lip.setAttribute('color', new THREE.BufferAttribute(new Float32Array(lip.attributes.position.count * 3).fill(0.42), 3));
  lip.deleteAttribute('uv');
  holeGeo = mergeGeometries([disc.toNonIndexed(), lip.toNonIndexed()]);
  return holeGeo;
}
let holeMatShared = null;
export function holeMaterial() {
  if (!holeMatShared) holeMatShared = new THREE.MeshStandardMaterial({ vertexColors: true, color: '#ffffff', roughness: 0.45, metalness: 0.0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  return holeMatShared;
}
// 공 반지름 R 위 한 방향(th: 북극에서 각, ph: 경도)에 구멍 놓는 행렬
export function holeMatrix(R, r, th, ph, base = new THREE.Matrix4()) {
  const dir = new THREE.Vector3(Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph));
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  const m = new THREE.Matrix4().compose(dir.clone().multiplyScalar(R * 1.0012), q, new THREE.Vector3(r, r, r));
  return base.clone().multiply(m);
}
export const HOLES = [[0.0125, 0.5, 0.2], [0.0105, 0.34, 1.35], [0.0105, 0.34, 1.9]];

// 장식 공 묶음: 자리(행렬)와 색 목록 → 공 인스턴스 1개 + 구멍 인스턴스 1개
export function makeDecoBalls(items) {
  const R = C.BALL_R;
  const ballMat = new THREE.MeshPhysicalMaterial({ color: '#ffffff', map: grayBallTexture(), roughness: 0.14, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.3 });
  const balls = new THREE.InstancedMesh(new THREE.SphereGeometry(R, 40, 28), ballMat, items.length);
  const holes = new THREE.InstancedMesh(holeGeometry(), holeMaterial(), items.length * 3);
  const col = new THREE.Color();
  items.forEach((it, i) => {
    balls.setMatrixAt(i, it.matrix);
    col.set(it.color).convertSRGBToLinear();
    // 회색 무늬에 곱하므로 조금 밝게
    balls.setColorAt(i, col.multiplyScalar(1.5));
    HOLES.forEach(([r, th, ph], k) => holes.setMatrixAt(i * 3 + k, holeMatrix(R, r, th, ph, it.matrix)));
  });
  balls.castShadow = true; balls.receiveShadow = true;
  const g = new THREE.Group();
  g.add(balls, holes);
  return g;
}
// 공 자리 행렬(중심, 임의 회전)
export function ballAt(x, y, z, seed) {
  const r = mkRng(seed);
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(r() * TAU, r() * TAU, r() * TAU));
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1));
}

// ---------- 볼 리턴(어프로치 옆, 두 레인 사이) ----------
// 원점 = 바닥 가운데, 긴 쪽이 z. -z 끝(핀 쪽)에 공이 나오는 후드, +z 끝(볼러 쪽)으로 크롬 레일이 이어지고 공이 멈춤.
export function makeBallReturn(color = '#d8352f', ballColors = ['#3ab4ff', '#ffc93c']) {
  const M = mats();
  const g = new THREE.Group();
  const L = 1.34, W = 0.56, H = 0.4;
  // 받침 몸통(둥근 모서리) + 아래 크롬 걸레받이 + 옆 판(안쪽으로 들어간 패널)
  const body = new THREE.Mesh(rbox(W, H, L, 0.045, 4), M.gunmetal);
  body.position.set(0, H / 2 + 0.02, 0); body.castShadow = true; body.receiveShadow = true;
  g.add(body);
  const kick = new THREE.Mesh(rbox(W + 0.012, 0.045, L + 0.012, 0.012, 2), M.rubber);
  kick.position.set(0, 0.0225, 0); g.add(kick);
  const trimMat = M.brushed;
  for (const s of [-1, 1]) {
    // 옆 패널: 얇게 튀어나온 판 + 둘레 크롬 띠
    const panel = new THREE.Mesh(rbox(0.012, H * 0.62, L * 0.78, 0.005, 2), new THREE.MeshPhysicalMaterial({ color, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.08, metalness: 0.1 }));
    panel.position.set(s * (W / 2 + 0.004), H * 0.55, 0.02); panel.castShadow = false;
    g.add(panel);
    const band = new THREE.Mesh(rbox(0.006, 0.018, L * 0.98, 0.003, 1), trimMat);
    band.position.set(s * (W / 2 + 0.002), H + 0.005, 0); g.add(band);
  }
  // 로고 판(볼러 쪽 끝면)
  const logo = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.16), new THREE.MeshStandardMaterial({
    roughness: 0.35, metalness: 0.2, emissive: '#ffffff', emissiveIntensity: 0.35,
    map: canvasTexture(512, 196, (c, w, h) => {
      c.fillStyle = '#121620'; c.fillRect(0, 0, w, h);
      c.strokeStyle = '#c8ced8'; c.lineWidth = 6; c.strokeRect(6, 6, w - 12, h - 12);
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.font = '900 92px Anton, Impact, sans-serif'; c.fillStyle = '#ffd23a'; c.fillText('STRIKE', w / 2 - 4, h / 2 - 8);
      c.font = '700 30px "Pretendard Variable", sans-serif'; c.fillStyle = '#3ee6d6'; c.fillText('BALL RETURN · CLUB', w / 2, h - 30);
    }),
    emissiveMap: null
  }));
  logo.material.emissiveMap = logo.material.map;
  logo.position.set(0, H * 0.52, L / 2 + 0.003);
  g.add(logo);
  // 위 덮개(어두운 판) — 레일 사이로 보이는 바닥
  const deck = new THREE.Mesh(rbox(W - 0.06, 0.02, L - 0.36, 0.008, 2), M.rubber);
  deck.position.set(0, H + 0.03, 0.12); g.add(deck);
  // 후드(아치): 둥근 아치 단면을 z 로 밀어 둥근 모서리(bevel)
  const hood = new THREE.Group();
  const aw = W / 2, ah = 0.32;
  const sh = new THREE.Shape();
  sh.moveTo(-aw, 0); sh.lineTo(-aw, ah * 0.45);
  sh.bezierCurveTo(-aw, ah * 1.02, aw, ah * 1.02, aw, ah * 0.45);
  sh.lineTo(aw, 0); sh.lineTo(aw - 0.04, 0); sh.lineTo(aw - 0.04, ah * 0.43);
  sh.bezierCurveTo(aw - 0.04, ah * 0.9, -aw + 0.04, ah * 0.9, -aw + 0.04, ah * 0.43);
  sh.lineTo(-aw + 0.04, 0); sh.closePath();
  const hoodGeo = new THREE.ExtrudeGeometry(sh, { depth: 0.44, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.018, bevelSegments: 4, curveSegments: 28 });
  hoodGeo.translate(0, 0, -0.22);
  const hoodMat = new THREE.MeshPhysicalMaterial({ color, roughness: 0.18, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.25 });
  const shell = new THREE.Mesh(hoodGeo, hoodMat);
  shell.castShadow = true; shell.receiveShadow = true;
  hood.add(shell);
  // 후드 안(어두운 구멍) + 뒤 막음
  const mouthSh = new THREE.Shape();
  mouthSh.moveTo(-aw + 0.04, 0); mouthSh.lineTo(-aw + 0.04, ah * 0.43);
  mouthSh.bezierCurveTo(-aw + 0.04, ah * 0.9, aw - 0.04, ah * 0.9, aw - 0.04, ah * 0.43);
  mouthSh.lineTo(aw - 0.04, 0); mouthSh.closePath();
  const back = new THREE.Mesh(new THREE.ShapeGeometry(mouthSh, 20), M.black);
  back.position.z = -0.2; hood.add(back);
  // 후드 앞 가장자리 크롬 테
  const rim = [];
  for (let i = 0; i <= 24; i++) {
    const u = i / 24, a = Math.PI * u;
    rim.push(new THREE.Vector3(-Math.cos(a) * (aw + 0.006), ah * 0.45 + Math.sin(a) * ah * 0.42, 0));
  }
  rim.unshift(new THREE.Vector3(-aw - 0.006, 0.0, 0)); rim.push(new THREE.Vector3(aw + 0.006, 0.0, 0));
  const rimMesh = new THREE.Mesh(tube(rim, 0.011, 60), M.chrome);
  rimMesh.position.z = 0.245; hood.add(rimMesh);
  hood.position.set(0, H + 0.02, -L / 2 + 0.24);
  g.add(hood);
  // 송풍구(손 말리는 바람): 후드 위 둥근 그릴
  const vent = new THREE.Group();
  const ventBase = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.092, 0.025, 36), M.brushed);
  vent.add(ventBase);
  const grille = new THREE.Mesh(new THREE.CircleGeometry(0.075, 36).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({
    metalness: 0.8, roughness: 0.4, transparent: false,
    map: canvasTexture(128, 128, (c, w, h) => {
      c.fillStyle = '#8d94a0'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#0a0b0d';
      for (let r2 = 10; r2 < 60; r2 += 9) for (let k = 0; k < 360; k += 15) { c.save(); c.translate(w / 2, h / 2); c.rotate((k + r2) * Math.PI / 180); c.fillRect(r2, -1.6, 6, 3.2); c.restore(); }
    })
  }));
  grille.position.y = 0.0135; vent.add(grille);
  vent.position.set(0, H + 0.02 + ah + 0.01, -L / 2 + 0.24);
  g.add(vent);
  // 레일: 크롬 관 두 줄이 후드 입구에서 볼러 쪽 끝까지, 끝은 U 자로 돌아 막음
  const RY = H + 0.075, RX = 0.075, z0 = -L / 2 + 0.36, z1 = L / 2 - 0.1;
  const rail = [new THREE.Vector3(-RX, RY, z0), new THREE.Vector3(-RX, RY, z1 - 0.06), new THREE.Vector3(-RX * 0.7, RY + 0.01, z1), new THREE.Vector3(0, RY + 0.015, z1 + 0.035),
    new THREE.Vector3(RX * 0.7, RY + 0.01, z1), new THREE.Vector3(RX, RY, z1 - 0.06), new THREE.Vector3(RX, RY, z0)];
  const railMesh = new THREE.Mesh(tube(rail, 0.012, 80), M.chrome);
  railMesh.castShadow = true;
  g.add(railMesh);
  // 레일 받침 기둥
  for (const z of [z0 + 0.05, (z0 + z1) / 2, z1 - 0.12]) for (const s of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.01, 0.05, 10), M.chrome);
    post.position.set(s * RX, RY - 0.03, z); g.add(post);
  }
  // 레일 위에 쉬는 공 두 개
  const R = C.BALL_R;
  const cy = RY + Math.sqrt((R + 0.012) ** 2 - RX ** 2);
  const items = ballColors.map((c2, i) => ({ color: c2, matrix: ballAt(0, cy, z1 - 0.03 - R - i * (2 * R + 0.004), 300 + i) }));
  g.add(makeDecoBalls(items));
  // 접지 그림자
  const sh2 = contactShadow(W + 0.5, L + 0.45, 0.6);
  g.add(sh2);
  return g;
}

// ---------- 하우스 볼 랙(두 단, 크롬 레일) ----------
export function makeBallRack(colors, { width = 1.5 } = {}) {
  const M = mats();
  const g = new THREE.Group();
  const R = C.BALL_R;
  const hw = width / 2;
  // 양 끝 틀: 둥근 관을 구부린 옆 틀(앞 다리·뒤 다리·위 손잡이)
  for (const s of [-1, 1]) {
    const x = s * hw;
    const frame = [new THREE.Vector3(x, 0.02, 0.2), new THREE.Vector3(x, 0.34, 0.18), new THREE.Vector3(x, 0.58, 0.05), new THREE.Vector3(x, 0.63, -0.1), new THREE.Vector3(x, 0.46, -0.2), new THREE.Vector3(x, 0.02, -0.22)];
    const f = new THREE.Mesh(tube(frame, 0.018, 64), M.chrome);
    f.castShadow = true; g.add(f);
    for (const z of [0.2, -0.22]) {
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.034, 0.02, 18), M.rubber);
      foot.position.set(x, 0.01, z); g.add(foot);
    }
    // 옆 판(색 패널, 랙 이름)
    const plate = new THREE.Mesh(rbox(0.014, 0.24, 0.26, 0.006, 2), M.gunmetal);
    plate.position.set(x, 0.27, -0.01); plate.castShadow = true; g.add(plate);
  }
  // 단: 레일 두 줄(공이 사이에 앉음)
  const tiers = [{ y: 0.23, z: 0.08, n: 5 }, { y: 0.44, z: -0.1, n: 4 }];
  const items = [];
  let k = 0;
  const gap = 0.072;
  for (const t of tiers) {
    for (const dz of [-gap, gap]) {
      const r = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, width, 16).rotateZ(Math.PI / 2), M.chrome);
      r.position.set(0, t.y, t.z + dz); r.castShadow = true; g.add(r);
    }
    // 레일 아래 받침대(가로 띠)
    const bar = new THREE.Mesh(rbox(width, 0.03, 0.05, 0.01, 2), M.gunmetal);
    bar.position.set(0, t.y - 0.05, t.z); g.add(bar);
    const cy = t.y + Math.sqrt((R + 0.013) ** 2 - gap ** 2);
    for (let i = 0; i < t.n; i++) {
      const x = (i - (t.n - 1) / 2) * ((width - 0.18) / (t.n - 0.5));
      items.push({ color: colors[k % colors.length], matrix: ballAt(x, cy, t.z, 40 + k) });
      k++;
    }
  }
  g.add(makeDecoBalls(items));
  g.add(contactShadow(width + 0.5, 0.9, 0.55));
  g.userData.count = items.length;
  return g;
}

// ---------- 마스킹 간판(핀 덱 위, 모든 레인을 한 장으로) ----------
// lanes: [{ cx, label, main }], 중심 z = zFront(앞면). 아래 끝 y0, 높이 h.
export function makeFascia(lanes, { zFront, y0 = 0.92, h = 1.12, spacing = 1.6 } = {}) {
  const g = new THREE.Group();
  const xs = lanes.map((l) => l.cx);
  const x0 = Math.min(...xs) - spacing / 2, x1 = Math.max(...xs) + spacing / 2;
  const W = x1 - x0;
  const px = 360; // 1m 당 픽셀
  const cw = Math.min(4096, Math.round(W * px)), ch = Math.round(h * (cw / W));
  const tex = canvasTexture(cw, ch, (c, w, hh) => {
    const sx = w / W;
    const X = (x) => (x - x0) * sx;
    // 바탕: 깊은 남색 → 보라, 별 반짝이, 대각선 띠
    const bg = c.createLinearGradient(0, 0, 0, hh);
    bg.addColorStop(0, '#0d1330'); bg.addColorStop(1, '#1b0f2e');
    c.fillStyle = bg; c.fillRect(0, 0, w, hh);
    const r = mkRng(5);
    for (let i = 0; i < 900; i++) { c.fillStyle = `rgba(255,255,255,${0.05 + r() * 0.25})`; const s = r() < 0.08 ? 2.2 : 1.1; c.fillRect(r() * w, r() * hh, s, s); }
    // 물결 네온 띠 세 줄(왼쪽에서 오른쪽까지 이어짐)
    const waves = [['#ff4f9a', 0.72, 0.05], ['#3ee6d6', 0.8, 0.04], ['#ffb13c', 0.88, 0.035]];
    for (const [col, yy, amp] of waves) {
      c.strokeStyle = col; c.lineWidth = hh * 0.018; c.shadowColor = col; c.shadowBlur = hh * 0.04;
      c.beginPath();
      for (let x = 0; x <= w; x += 6) { const y = hh * (yy + Math.sin(x / w * TAU * 3.5 + yy * 9) * amp); if (x === 0) c.moveTo(x, y); else c.lineTo(x, y); }
      c.stroke();
    }
    c.shadowBlur = 0;
    // 레인마다: 번호 원판 + 이름 / 본 레인은 로고
    for (const l of lanes) {
      const cx = X(l.cx);
      if (l.main) {
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.font = `900 ${Math.round(hh * 0.34)}px Anton, Impact, sans-serif`;
        c.shadowColor = '#ff9a3c'; c.shadowBlur = hh * 0.06; c.fillStyle = '#ffd23a';
        c.fillText('STRIKE', cx, hh * 0.3);
        c.shadowColor = '#3ee6d6'; c.fillStyle = '#3ee6d6';
        c.font = `900 ${Math.round(hh * 0.2)}px Anton, Impact, sans-serif`;
        c.fillText('C L U B', cx, hh * 0.56);
        c.shadowBlur = 0;
      } else {
        const rr = hh * 0.17;
        c.fillStyle = 'rgba(8,10,24,.85)'; c.beginPath(); c.arc(cx, hh * 0.36, rr, 0, TAU); c.fill();
        c.lineWidth = hh * 0.016; c.strokeStyle = '#ffb13c'; c.stroke();
        c.lineWidth = hh * 0.008; c.strokeStyle = '#3ee6d6'; c.beginPath(); c.arc(cx, hh * 0.36, rr * 0.82, 0, TAU); c.stroke();
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.font = `900 ${Math.round(hh * 0.2)}px Anton, Impact, sans-serif`; c.fillStyle = '#ffffff';
        c.fillText(String(l.label), cx, hh * 0.37);
        c.font = `700 ${Math.round(hh * 0.06)}px "Pretendard Variable", sans-serif`; c.fillStyle = '#9fb3d9';
        c.fillText('LANE', cx, hh * 0.6);
      }
      // 레인 사이 세로 칸막이 선(옅게)
      c.fillStyle = 'rgba(255,255,255,.08)'; c.fillRect(X(l.cx + spacing / 2) - 1, 0, 2, hh);
    }
  });
  tex.anisotropy = 8;
  const panelMat = new THREE.MeshStandardMaterial({ map: tex, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.75, roughness: 0.55, metalness: 0.05 });
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(W, h), panelMat);
  panel.position.set((x0 + x1) / 2, y0 + h / 2, zFront + 0.002);
  g.add(panel);
  // 위·아래 둥근 테(크롬 띠) + 뒤 상자(핀세터 기계를 가림)
  const M = mats();
  for (const [yy, th] of [[y0 - 0.02, 0.05], [y0 + h + 0.02, 0.05]]) {
    const trim = new THREE.Mesh(rbox(W + 0.04, th, 0.08, 0.02, 3), M.brushed);
    trim.position.set((x0 + x1) / 2, yy, zFront - 0.02);
    trim.castShadow = false;
    g.add(trim);
  }
  // 아래 처마(핀 위 어두운 덮개): 앞으로 살짝 내민 둥근 판, 밑면에 작은 조명창
  const eave = new THREE.Mesh(rbox(W, 0.06, 0.5, 0.025, 3), new THREE.MeshStandardMaterial({ color: '#0b0d14', roughness: 0.6, metalness: 0.2 }));
  eave.position.set((x0 + x1) / 2, y0 - 0.07, zFront + 0.18);
  g.add(eave);
  const housing = new THREE.Mesh(new THREE.BoxGeometry(W, h + 0.3, 1.5), new THREE.MeshStandardMaterial({ color: '#10131c', roughness: 0.8 }));
  housing.position.set((x0 + x1) / 2, y0 + h / 2, zFront - 0.78);
  g.add(housing);
  // 처마 밑 핀 조명(레인마다 작은 밝은 띠)
  const lampMat = new THREE.MeshBasicMaterial({ color: '#fff3dc', toneMapped: false });
  for (const l of lanes) {
    const lamp = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.03).rotateX(Math.PI / 2), lampMat);
    lamp.position.set(l.cx, y0 - 0.101, zFront + 0.3);
    g.add(lamp);
  }
  return g;
}

// ---------- 킥백: 핀 덱 양옆 세로 판(레인 사이) ----------
export function makeKickbacks(xs, { zFrom, zTo, h = 0.92 } = {}) {
  const g = new THREE.Group();
  const len = zFrom - zTo;
  const tex = canvasTexture(512, 128, (c, w, hh) => {
    const bg = c.createLinearGradient(0, 0, 0, hh);
    bg.addColorStop(0, '#1a1e2a'); bg.addColorStop(1, '#0e1018');
    c.fillStyle = bg; c.fillRect(0, 0, w, hh);
    const r = mkRng(3);
    for (let i = 0; i < 400; i++) { c.fillStyle = `rgba(255,255,255,${r() * 0.05})`; c.fillRect(r() * w, r() * hh, 1, 1); }
    // 가로 줄무늬(오렌지·청록) + 긁힌 자국(공·핀이 친 자리)
    c.fillStyle = '#ffb13c'; c.fillRect(0, hh * 0.18, w, hh * 0.045);
    c.fillStyle = '#3ee6d6'; c.fillRect(0, hh * 0.26, w, hh * 0.025);
    for (let i = 0; i < 40; i++) { c.strokeStyle = `rgba(200,210,230,${0.04 + r() * 0.08})`; c.lineWidth = 1; const x = r() * w, y = hh * (0.55 + r() * 0.4); c.beginPath(); c.moveTo(x, y); c.lineTo(x + 6 + r() * 30, y + (r() - 0.5) * 4); c.stroke(); }
  });
  const mat = new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.42, metalness: 0.2, clearcoat: 0.4, clearcoatRoughness: 0.3, envMapIntensity: 0.8 });
  // xs: 숫자(두께 0.05) 또는 { x, w }(두께 w)
  for (const it of xs) {
    const x = typeof it === 'number' ? it : it.x, tw = typeof it === 'number' ? 0.05 : it.w;
    const m = new THREE.Mesh(rbox(tw, h, len, Math.min(0.018, tw * 0.4), 3), mat);
    m.position.set(x, h / 2, (zFrom + zTo) / 2);
    m.receiveShadow = true;
    g.add(m);
    // 위 크롬 캡
    const cap = new THREE.Mesh(rbox(tw + 0.02, 0.03, len + 0.02, 0.01, 2), mats().brushed);
    cap.position.set(x, h + 0.012, (zFrom + zTo) / 2);
    g.add(cap);
  }
  return g;
}

// ---------- 피트 커튼(핀 뒤 어두운 천, 주름) ----------
export function makeCurtain(width, height, { folds = 26, depth = 0.03 } = {}) {
  const geo = new THREE.PlaneGeometry(width, height, folds * 6, 6);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    p.setZ(i, Math.sin((x / width) * folds * TAU) * depth * (0.8 + 0.2 * Math.sin(y * 3 + x)));
  }
  geo.computeVertexNormals();
  const tex = canvasTexture(256, 256, (c, w, h) => {
    c.fillStyle = '#1a1414'; c.fillRect(0, 0, w, h);
    const r = mkRng(17);
    for (let i = 0; i < 3000; i++) { c.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${r() * 0.06})`; c.fillRect(r() * w, r() * h, 1, 2); }
    // 공이 맞은 자리 닳음
    const gr = c.createRadialGradient(w / 2, h * 0.75, 4, w / 2, h * 0.75, w * 0.35);
    gr.addColorStop(0, 'rgba(90,70,60,.35)'); gr.addColorStop(1, 'rgba(90,70,60,0)');
    c.fillStyle = gr; c.fillRect(0, 0, w, h);
  });
  const mat = new THREE.MeshStandardMaterial({ map: tex, color: '#ffffff', roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
  const m = new THREE.Mesh(geo, mat);
  m.receiveShadow = true;
  return m;
}

// ---------- 레인 사이 캡(둥근 윗면 몰딩) ----------
let capGeoCache = null;
export function capGeometry(len) {
  if (capGeoCache && capGeoCache.len === len) return capGeoCache.geo;
  const s = new THREE.Shape();
  const w = 0.032, h = 0.034, r = 0.014;
  s.moveTo(-w, -0.03); s.lineTo(-w, h - r); s.quadraticCurveTo(-w, h, -w + r, h); s.lineTo(w - r, h); s.quadraticCurveTo(w, h, w, h - r); s.lineTo(w, -0.03); s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: false, curveSegments: 6 });
  geo.translate(0, 0, -len / 2);
  capGeoCache = { len, geo };
  return geo;
}
let capMatShared = null;
export function capMaterial() {
  if (!capMatShared) capMatShared = new THREE.MeshPhysicalMaterial({ color: '#2a1a12', roughness: 0.32, metalness: 0.1, clearcoat: 0.7, clearcoatRoughness: 0.2, envMapIntensity: 0.9 });
  return capMatShared;
}

// ---------- 파울 라인 센서(레인 양옆 작은 상자 + 빨간 렌즈) ----------
export function makeFoulSensor() {
  const M = mats();
  const g = new THREE.Group();
  const box = new THREE.Mesh(rbox(0.06, 0.07, 0.09, 0.012, 2), M.gunmetal);
  box.position.y = 0.035; box.castShadow = true; g.add(box);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.012, 16), new THREE.MeshBasicMaterial({ color: '#ff3b30', toneMapped: false }));
  lens.position.set(0, 0.04, 0.0451); g.add(lens);
  return g;
}

// ---------- 벽 흡음판 텍스처(천 질감 + 판 이음) ----------
export function wallTexture(repeatX, repeatY) {
  return canvasTexture(512, 512, (c, w, h) => {
    c.fillStyle = '#151a2b'; c.fillRect(0, 0, w, h);
    const r = mkRng(29);
    for (let i = 0; i < 9000; i++) { c.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${r() * 0.05})`; c.fillRect(r() * w, r() * h, 1, 1); }
    // 판 이음(가로 2·세로 2) + 판 가장자리 그늘
    c.fillStyle = 'rgba(0,0,0,.55)';
    for (const x of [0, w / 2]) c.fillRect(x, 0, 4, h);
    for (const y of [0, h / 2]) c.fillRect(0, y, w, 4);
    c.fillStyle = 'rgba(255,255,255,.035)';
    for (const x of [6, w / 2 + 6]) c.fillRect(x, 0, 2, h);
  }, { repeat: [repeatX, repeatY] });
}

// 벽 노멀맵: 색 그림의 2×2 흡음판(모서리가 둥글게 눕는 판)과 천 결
let wallBump = null;
export function wallNormal(repeatX, repeatY) {
  if (!wallBump) {
    const S = 256, H = new Float32Array(S * S), half = S / 2;
    const r = mkRng(31);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const edge = Math.min(x % half, half - (x % half), y % half, half - (y % half));
        const k = Math.min(1, edge / 7);
        H[y * S + x] = Math.sqrt(k * (2 - k)) * 3.2 + r() * 0.55 + ((x + y) % 4 < 2 ? 0.12 : 0);
      }
    }
    const c = document.createElement('canvas'); c.width = c.height = S;
    const g = c.getContext('2d'), img = g.createImageData(S, S);
    const at = (x, y) => H[((y + S) % S) * S + ((x + S) % S)];
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const dx = (at(x + 1, y) - at(x - 1, y)) * 0.6, dy = (at(x, y + 1) - at(x, y - 1)) * 0.6;
        const l = Math.hypot(dx, dy, 1), k = (y * S + x) * 4;
        img.data[k] = (-dx / l * 0.5 + 0.5) * 255; img.data[k + 1] = (dy / l * 0.5 + 0.5) * 255;
        img.data[k + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[k + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    wallBump = new THREE.CanvasTexture(c);
    wallBump.wrapS = wallBump.wrapT = THREE.RepeatWrapping;
    wallBump.anisotropy = 8;
  }
  const t = wallBump.clone();
  t.repeat.set(repeatX, repeatY);
  return t;
}

// ---------- 벽 장식: 레트로 볼링 포스터 라이트박스(세 가지 그림을 한 장에) ----------
let posterAtlas = null;
function posterTexture() {
  if (posterAtlas) return posterAtlas;
  posterAtlas = canvasTexture(1536, 640, (c, w, h) => {
    const pw = w / 3;
    const designs = [
      { bg: ['#2a0f3a', '#0f1840'], a: '#ff4f9a', b: '#ffd23a', title: 'BOWL', sub: 'NIGHT LEAGUE · FRI' },
      { bg: ['#06262c', '#0d1330'], a: '#3ee6d6', b: '#ff9a3c', title: '300', sub: 'PERFECT GAME CLUB' },
      { bg: ['#2b1208', '#1b0f2e'], a: '#ffb13c', b: '#3ee6d6', title: 'STRIKE', sub: 'COSMIC BOWLING · 9PM' }
    ];
    designs.forEach((d, i) => {
      const x0 = i * pw;
      const gr = c.createLinearGradient(x0, 0, x0, h);
      gr.addColorStop(0, d.bg[0]); gr.addColorStop(1, d.bg[1]);
      c.fillStyle = gr; c.fillRect(x0, 0, pw, h);
      // 햇살 무늬
      c.save(); c.translate(x0 + pw / 2, h * 0.42);
      for (let k = 0; k < 24; k++) { c.rotate(TAU / 24); c.fillStyle = k % 2 ? 'rgba(255,255,255,.04)' : 'rgba(255,255,255,0)'; c.beginPath(); c.moveTo(0, 0); c.lineTo(pw, -30); c.lineTo(pw, 30); c.closePath(); c.fill(); }
      c.restore();
      // 핀 셋과 공 실루엣
      const px = x0 + pw / 2, py = h * 0.43;
      c.fillStyle = '#f4f1ea';
      for (const [dx, s] of [[-58, 0.85], [58, 0.85], [0, 1]]) {
        const x = px + dx, y = py + (1 - s) * 60, k = s * 1.15;
        c.beginPath();
        c.ellipse(x, y - 70 * k, 15 * k, 17 * k, 0, 0, TAU); c.fill();
        c.beginPath(); c.moveTo(x - 9 * k, y - 56 * k); c.quadraticCurveTo(x - 30 * k, y + 10 * k, x - 16 * k, y + 52 * k); c.lineTo(x + 16 * k, y + 52 * k); c.quadraticCurveTo(x + 30 * k, y + 10 * k, x + 9 * k, y - 56 * k); c.closePath(); c.fill();
        c.fillStyle = '#d7262c'; c.fillRect(x - 10 * k, y - 50 * k, 20 * k, 4 * k); c.fillRect(x - 11 * k, y - 43 * k, 22 * k, 4 * k); c.fillStyle = '#f4f1ea';
      }
      c.fillStyle = d.a; c.beginPath(); c.arc(px + 90, py + 40, 38, 0, TAU); c.fill();
      c.fillStyle = 'rgba(0,0,0,.6)'; for (const [hx, hy] of [[78, 26], [96, 22], [90, 44]]) { c.beginPath(); c.arc(px + hx, py + hy, 5, 0, TAU); c.fill(); }
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.font = '900 118px Anton, Impact, sans-serif'; c.fillStyle = d.b; c.shadowColor = d.a; c.shadowBlur = 18;
      c.fillText(d.title, px, h * 0.8);
      c.shadowBlur = 0;
      c.font = '700 28px "Pretendard Variable", sans-serif'; c.fillStyle = '#e8ecf5';
      c.fillText(d.sub, px, h * 0.93);
      c.strokeStyle = d.a; c.lineWidth = 8; c.strokeRect(x0 + 12, 12, pw - 24, h - 24);
    });
  });
  return posterAtlas;
}
// 포스터 하나: 테(둥근 금속) + 빛나는 그림. kind 0..2
export function makePoster(kind, w = 1.0, h = 1.25) {
  const g = new THREE.Group();
  const M = mats();
  if (!MAT.poster) {
    const t = posterTexture();
    MAT.poster = new THREE.MeshStandardMaterial({ map: t, emissive: '#ffffff', emissiveMap: t, emissiveIntensity: 0.55, roughness: 0.4 });
  }
  const geo = new THREE.PlaneGeometry(w - 0.06, h - 0.06);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, (kind + uv.getX(i)) / 3);
  const pic = new THREE.Mesh(geo, MAT.poster);
  pic.position.z = 0.031;
  g.add(pic);
  const frame = new THREE.Mesh(rbox(w, h, 0.06, 0.02, 3), M.gunmetal);
  g.add(frame);
  return g;
}
// 천장 흡음 타일
export function ceilingTexture(rx, ry) {
  return canvasTexture(256, 256, (c, w, h) => {
    c.fillStyle = '#141826'; c.fillRect(0, 0, w, h);
    const r = mkRng(55);
    for (let i = 0; i < 2600; i++) { c.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${r() * 0.08})`; c.fillRect(r() * w, r() * h, 1.2, 1.2); }
    c.fillStyle = '#05060a'; c.fillRect(0, 0, w, 5); c.fillRect(0, 0, 5, h);
    c.fillStyle = 'rgba(255,255,255,.05)'; c.fillRect(0, 6, w, 1); c.fillRect(6, 0, 1, h);
  }, { repeat: [rx, ry] });
}
