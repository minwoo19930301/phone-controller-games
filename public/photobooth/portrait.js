// 가짜 셀카 봇 사진(3D): 사람 키트(hero)로 만든 사람을 사진관 벨벳 커튼 앞에 세우고, 폰 셀카처럼 찍어 2D 캔버스에 옮깁니다.
// avatar.js 가 처음 쓰일 때 불러옵니다(봇 ?bots=N, 폰 시험 카메라 ?fakecam=1 에서만). 진짜 카메라 사진에는 손대지 않습니다.
//
// 자리(1~10P)마다 생김새가 정해져 있고, 포즈 미션(브이·볼하트·꽃받침·엄지 척·파이팅·단체 손하트 …)은 팔 IK·손 모양·소품(선글라스·혀)으로 만듭니다.
// 표정은 키트가 만들 때 정하므로 표정별로 한 사람씩 따로 만듭니다(웃음 → 놀람 → 무표정 순서로 한가할 때 하나씩).
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { makeHuman, rng } from '/common/human.js';

// ---------- 자리별 생김새 ----------
// 2P 는 후드티면 후드 테두리 밑으로 살색 틈이 보여(kit/requests-photobooth.md 6번) 세운 깃 트레이닝 상의로.
const LOOK = {
  1: { skin: '#e2b190', hair: { style: 'long', color: '#3b2a24' }, top: { type: 'tshirt', color: '#ff5a5f' }, bottom: { type: 'jeans', color: '#3d4f73' }, body: 'slim', height: 1.66, stubble: 0, curtain: '#e08a9c', yaw: 0.12 },
  2: { skin: '#e2b08c', hair: { style: 'short', color: '#16141a' }, top: { type: 'tracksuit', color: '#3ab4ff' }, bottom: { type: 'trousers', color: '#2c3441' }, body: 'average', height: 1.78, stubble: 0.25, curtain: '#7fb0d8', yaw: -0.1 },
  3: { skin: '#d9a585', hair: { style: 'curly', color: '#9a4f26' }, top: { type: 'shirt', color: '#ffc93c' }, bottom: { type: 'jeans', color: '#4a5f86' }, body: 'slim', height: 1.64, stubble: 0, curtain: '#b58ac9', yaw: 0.16 },
  4: { skin: '#c99068', hair: { style: 'bun', color: '#2a1e1a' }, top: { type: 'polo', color: '#5ee07a' }, bottom: { type: 'trousers', color: '#3a3f4a' }, body: 'average', height: 1.7, stubble: 0, curtain: '#7cc0a0', yaw: -0.14 },
  // 5~10P: 윗옷은 자리 색(/common/settings.js PLAYER_COLORS)
  5: { skin: '#e8bc9a', hair: { style: 'ponytail', color: '#2b201b' }, top: { type: 'tshirt', color: '#c77dff' }, bottom: { type: 'jeans', color: '#34405e' }, body: 'slim', height: 1.63, stubble: 0, curtain: '#a98fd0', yaw: 0.1 },
  6: { skin: '#d6a080', hair: { style: 'short', color: '#3a2a20' }, top: { type: 'polo', color: '#ff8fd1' }, bottom: { type: 'trousers', color: '#30343d' }, body: 'average', height: 1.75, stubble: 0.15, curtain: '#e3a0c4', yaw: -0.12 },
  7: { skin: '#c4906c', hair: { style: 'curly', color: '#1c1613' }, top: { type: 'tshirt', color: '#3ee6d6' }, bottom: { type: 'jeans', color: '#3f4c6b' }, body: 'average', height: 1.72, stubble: 0, curtain: '#78c4c0', yaw: 0.14 },
  8: { skin: '#e4b896', hair: { style: 'long', color: '#5a3a26' }, top: { type: 'shirt', color: '#ff9b3d' }, bottom: { type: 'trousers', color: '#2f3540' }, body: 'slim', height: 1.65, stubble: 0, curtain: '#e0a878', yaw: -0.1 },
  9: { skin: '#dcaa88', hair: { style: 'short', color: '#121014' }, top: { type: 'tracksuit', color: '#b6f03c' }, bottom: { type: 'trousers', color: '#2c3038' }, body: 'slim', height: 1.8, stubble: 0.3, curtain: '#a6c87a', yaw: 0.12 },
  10: { skin: '#cf9a76', hair: { style: 'bun', color: '#3a2620' }, top: { type: 'shirt', color: '#f4f6fa' }, bottom: { type: 'jeans', color: '#384868' }, body: 'average', height: 1.68, stubble: 0, curtain: '#a8b0c0', yaw: -0.15 }
};
const LOOKS = Object.keys(LOOK).length;
const slotOf = (slot) => ((Number(slot) || 1) - 1) % LOOKS + 1;
const lookOf = (slot) => LOOK[slotOf(slot)];
// 5P 부터는 웃는 얼굴 하나만 만듭니다(봇 10명이 표정마다 따로 만들어지면 hero 30명이라 화면이 멈춤).
const faceFor = (slot, face) => (slot > 4 ? 'smile' : face);
// 표정(키트 face.ex 값)
const FACES = {
  smile: { smile: 3, open: 0.4 }, // 키트 기본(1)은 작은 칸에서 안 보여 입꼬리를 더 올리고 입을 벌려 윗니가 보이게(3 넘게는 더 달라지지 않음)
  open: { open: 1, smile: 0.35, brow: 1, wide: 1 },
  calm: { smile: 0.12 }
};

// ---------- 포즈(손 자리는 머리 가운데 기준, 사람 뿌리 틀: +X 사람 왼쪽, +Y 위, +Z 앞) ----------
// arm: { p: 손바닥 가운데, f: 손가락이 향하는 쪽, n: 손바닥이 보는 쪽, pole: 팔꿈치 방향, shape }
const V_SIGN = { f: [[0, 4, 2], [0, 4, 2], [88, 100, 62], [90, 102, 60]], spread: 1.9, thumb: [50, 30, 36, 26] };
// 파이팅 주먹: 엄지를 굽힌 손가락 앞으로 가로질러 덮음(키트 fist 는 엄지 끝이 아래로 비어져 나와 '엄지 내림'처럼 보임)
const FIST_FIGHT = { f: [[88, 100, 62], [90, 102, 62], [92, 104, 62], [94, 104, 60]], spread: 0, thumb: [70, 0, 40, 40] };
const THUMB_UP = { f: [[88, 100, 62], [90, 102, 62], [92, 104, 62], [94, 104, 60]], spread: 0, thumb: [-10, -8, 0, 0] };
const SELFIE = { p: [-0.21, -0.46, 0.5], f: [0.25, 0.55, 0.8], n: [0.75, 0.1, -0.3], pole: [-0.8, -0.6, -0.2], shape: 'grip' }; // 오른손으로 폰을 들고 찍음
const GESTURES = {
  smile: { face: 'smile', R: SELFIE, close: true }, // close: 얼굴이 미션이라 머리·어깨로 바짝(작은 칸에서도 표정이 보이게)
  v: { face: 'smile', R: SELFIE, L: { p: [0.17, 0.0, 0.11], f: [0.18, 1, 0.12], n: [-0.1, 0, 1], pole: [0.3, -1, 0.3], shape: V_SIGN } }, // 팔꿈치는 아래·앞(손 밑에서 팔이 올라옴)
  cheek: {
    face: 'smile',
    L: { p: [0.088, -0.05, 0.075], f: [-0.15, 1, 0.2], n: [-0.85, 0, 0.35], pole: [0.7, -0.8, 0], shape: 'fist' },
    R: { p: [-0.088, -0.05, 0.075], f: [0.15, 1, 0.2], n: [0.85, 0, 0.35], pole: [-0.7, -0.8, 0], shape: 'fist' },
    heart: true
  },
  wow: {
    face: 'open', close: true,
    // 엄지가 관자놀이를 뚫지 않게 손을 얼굴 옆으로 조금 더 벌리고 앞으로
    L: { p: [0.168, 0.0, 0.14], f: [0.22, 1, 0.05], n: [-0.05, 0, 1], pole: [0.8, -0.7, 0], shape: 'open' },
    R: { p: [-0.168, 0.0, 0.14], f: [-0.22, 1, 0.05], n: [0.05, 0, 1], pole: [-0.8, -0.7, 0], shape: 'open' }
  },
  flower: {
    face: 'smile',
    // 손목(손바닥 뿌리)끼리 맞대고 손가락은 꽃잎처럼 바깥으로(팔뚝이 턱 밑에서 X 로 엇갈리지 않게 팔꿈치는 바깥)
    L: { p: [0.07, -0.12, 0.09], f: [0.45, 0.89, 0.05], n: [-0.3, 0.2, 0.93], pole: [0.8, -1, 0.2], shape: 'open' },
    R: { p: [-0.07, -0.12, 0.09], f: [-0.45, 0.89, 0.05], n: [0.3, 0.2, 0.93], pole: [-0.8, -1, 0.2], shape: 'open' }
  },
  // 브이는 눈 옆에서 손가락이 위·바깥으로(이마·머리카락을 뚫지 않게), 왼눈은 눈꺼풀로 감음
  wink: { face: 'smile', R: SELFIE, L: { p: [0.12, -0.02, 0.16], f: [0.4, 1, 0.1], n: [0, 0, 1], pole: [0.5, -1, 0.3], shape: V_SIGN }, tilt: 1, wink: 'L' },
  tongue: { face: 'open', R: SELFIE, tongue: true, close: true },
  thumbs: { face: 'smile', R: SELFIE, L: { p: [0.14, -0.15, 0.22], f: [-0.25, 0, 1], n: [-1, 0, -0.1], pole: [0.45, -1, 0.1], shape: THUMB_UP } },
  cool: { face: 'calm', glasses: true, R: SELFIE, chin: 1, close: true },
  fight: {
    face: 'smile',
    // 주먹을 턱 옆까지(사진 안에 들어오게). 손바닥 쪽(말아 쥔 손가락과 그 위를 덮은 엄지)이 렌즈를 봄
    L: { p: [0.17, -0.09, 0.2], f: [0, 1, 0.1], n: [-0.2, 0.1, 0.95], pole: [0.6, -1, 0], shape: FIST_FIGHT },
    R: { p: [-0.17, -0.09, 0.2], f: [0, 1, 0.1], n: [0.2, 0.1, 0.95], pole: [-0.6, -1, 0], shape: FIST_FIGHT }
  },
  heart: {
    face: 'smile',
    L: { p: [0.07, 0.235, 0.03], f: [-0.62, -0.72, 0.05], n: [-0.55, 0.45, 0.25], pole: [1, 0.55, -0.1], shape: 'flat' },
    R: { p: [-0.07, 0.235, 0.03], f: [0.62, -0.72, 0.05], n: [0.55, 0.45, 0.25], pole: [-1, 0.55, -0.1], shape: 'flat' },
    frame: 'tall'
  }
};
const gestureOf = (pose) => GESTURES[pose] || GESTURES.smile;

// ---------- 무대 ----------
let R = null; // { renderer, scene, camera, curtain, lights }
const SIZE = 1024;
const stats = { renders: 0, ms: 0, built: 0, buildMs: 0, calls: 0, tris: 0 };

function fabricTexture() {
  // 벨벳 결: 세로 실결 + 아주 옅은 얼룩(결정적)
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d');
  const img = g.createImageData(256, 256);
  const r = rng(91);
  const col = new Float32Array(256);
  for (let x = 0; x < 256; x++) col[x] = (r() - 0.5) * 0.09;
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const i = (y * 256 + x) * 4;
      const blot = 0.04 * Math.sin(x * 0.07 + Math.sin(y * 0.05) * 2) * Math.sin(y * 0.031 + x * 0.013);
      const v = Math.max(0, Math.min(255, 228 + 255 * (col[x] + blot + (r() - 0.5) * 0.05)));
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(10, 6);
  t.anisotropy = 4;
  return t;
}

function makeCurtain() {
  // 주름진 벨벳 커튼: 주름 골은 꼭짓점 색으로 어둡게, 아래로 갈수록 주름이 깊어짐
  const W = 4.4;
  const H = 3.2;
  const g = new THREE.PlaneGeometry(W, H, 260, 18);
  const pos = g.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const deep = 0.75 + 0.25 * (0.5 - y / H);
    const ph = x * 31 + 0.9 * Math.sin(x * 4.3) + 0.25 * Math.sin(x * 11.7 + y * 0.6);
    const f = Math.sin(ph);
    const z = (0.05 * f + 0.018 * Math.sin(x * 9.1 + 1.3)) * deep;
    pos.setZ(i, z);
    const shade = 0.31 + 0.51 * (0.5 + 0.5 * f) ** 0.8;
    colors[i * 3] = colors[i * 3 + 1] = colors[i * 3 + 2] = shade;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.computeVertexNormals();
  const m = new THREE.MeshPhysicalMaterial({ color: '#e98fa0', map: fabricTexture(), vertexColors: true, roughness: 0.96, sheen: 0.58, sheenRoughness: 0.5, sheenColor: new THREE.Color('#e1adc3'), envMapIntensity: 0.4 });
  const mesh = new THREE.Mesh(g, m);
  m.bumpMap = m.map;
  m.bumpScale = 0.0015;
  mesh.receiveShadow = true;
  mesh.position.set(0, 1.45, -0.78);
  return mesh;
}

function init() {
  if (R) return R;
  const cv = document.createElement('canvas');
  cv.width = SIZE;
  cv.height = SIZE;
  const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: false, powerPreference: 'default' });
  renderer.setPixelRatio(1);
  renderer.setSize(SIZE, SIZE, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // Neutral 톤: ACES 는 살색을 회색빛으로 빼서(채도↓) 사람이 석고상처럼 보였습니다. 색을 지키는 쪽으로.
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 0.935;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.info.autoReset = false;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#2a1d22');
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.2;
  pmrem.dispose();
  // 사진관 조명: 앞 위 큰 소프트박스(키) + 반대편 채움 + 뒤 테두리 빛 + 아래 반사판
  scene.add(new THREE.HemisphereLight('#fff3ea', '#4a3038', 0.16));
  const key = new THREE.DirectionalLight('#ffe7d9', 2.32); // 얼굴에 입체감이 생기게 키:채움 비를 크게
  key.position.set(-1.55, 2.52, 2.03);
  key.target.position.set(0, 1.35, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -1.4, right: 1.4, top: 1.2, bottom: -1.0, near: 0.5, far: 8 });
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.015;
  key.shadow.radius = 6;
  scene.add(key, key.target);
  const fill = new THREE.DirectionalLight('#c4dcff', 0.49);
  fill.position.set(2.2, 1.5, 1.6);
  scene.add(fill);
  const rim = new THREE.DirectionalLight('#ffbc9e', 2.4);
  rim.position.set(0.9, 2.5, -2.2);
  rim.target.position.set(0, 1.4, 0);
  scene.add(rim, rim.target);
  const bounce = new THREE.DirectionalLight('#fff2e6', 0.20);
  bounce.position.set(0, -1, 2);
  scene.add(bounce);
  const curtain = makeCurtain();
  scene.add(curtain);
  // 카메라 초점 뒤 커튼 가장자리에 맺힌 작은 전구의 빛망울.
  const lens = document.createElement('canvas'); lens.width = lens.height = 96;
  const pen = lens.getContext('2d');
  const glow = pen.createRadialGradient(48, 48, 0, 48, 48, 48);
  for (const [offset, opacity] of [[0, .7], [.3, .61], [.38, .88], [.45, .2], [1, 0]])
    glow.addColorStop(offset, 'rgba(255,238,193,' + opacity + ')');
  pen.fillStyle = glow; pen.fillRect(0, 0, 96, 96);
  const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(lens), transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, color: 0xffc79e, opacity: .87,
  }), 40);
  const noise = rng(423), transform = new THREE.Matrix4();
  for (let i = 0; i < pools.count; i++) {
    const x = (i % 2 ? 1 : -1) * (.27 + noise() * .38), size = .032 + noise() * .089;
    transform.makeScale(size, size, 1).setPosition(x, 1.06 + noise() * 1.08, -.69);
    pools.setMatrixAt(i, transform);
  }
  scene.add(pools);
  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 20);
  R = { renderer, scene, camera, curtain, cv };
  return R;
}

// ---------- 소품 ----------
let propGeo = null;
function props() {
  if (propGeo) return propGeo;
  // 선글라스: 둥근 사각 렌즈 두 장(모서리 굴림 압출) + 다리 + 코받침 다리
  const lensShape = new THREE.Shape();
  const w = 0.054;
  const h = 0.038;
  const r = 0.014;
  lensShape.moveTo(-w / 2 + r, -h / 2);
  lensShape.lineTo(w / 2 - r, -h / 2);
  lensShape.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
  lensShape.lineTo(w / 2 + 0.002, h / 2 - r);
  lensShape.quadraticCurveTo(w / 2 + 0.002, h / 2, w / 2 - r, h / 2);
  lensShape.lineTo(-w / 2 + r, h / 2);
  lensShape.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
  lensShape.lineTo(-w / 2, -h / 2 + r);
  lensShape.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
  const ext = 1.18;
  const outer = new THREE.Shape(lensShape.getPoints(24).map((p) => new THREE.Vector2(p.x * ext, p.y * (1 + (ext - 1) * 1.4))));
  outer.holes.push(new THREE.Path(lensShape.getPoints(24)));
  const frameG = new THREE.ExtrudeGeometry(outer, { depth: 0.004, bevelEnabled: true, bevelThickness: 0.0016, bevelSize: 0.0012, bevelSegments: 3, curveSegments: 16 });
  const lensG = new THREE.ShapeGeometry(lensShape, 16);
  // 렌즈를 살짝 볼록하게
  const lp = lensG.attributes.position;
  for (let i = 0; i < lp.count; i++) lp.setZ(i, 0.003 * (1 - (lp.getX(i) / (w / 2)) ** 2 - (lp.getY(i) / (h / 2)) ** 2 * 0.6));
  lensG.computeVertexNormals();
  const bridgeG = new THREE.TorusGeometry(0.011, 0.0022, 8, 20, Math.PI);
  const templeG = new THREE.BoxGeometry(0.004, 0.006, 0.1, 1, 1, 6);
  // 혀: 납작한 둥근 덩어리, 가운데 홈
  const tongueG = new THREE.SphereGeometry(0.019, 24, 16);
  const tp = tongueG.attributes.position;
  for (let i = 0; i < tp.count; i++) {
    const x = tp.getX(i);
    const y = tp.getY(i);
    const z = tp.getZ(i);
    tp.setXYZ(i, x * 1.05, y * 0.45 - 0.0025 * Math.exp(-(x * x) / 0.00004) * (y > 0 ? 1 : 0), z * 1.25);
  }
  tongueG.computeVertexNormals();
  // 볼하트용 작은 하트(압출, 둥근 모서리)
  const hs = new THREE.Shape();
  hs.moveTo(0, -0.03);
  hs.bezierCurveTo(-0.05, 0.0, -0.032, 0.04, 0, 0.02);
  hs.bezierCurveTo(0.032, 0.04, 0.05, 0.0, 0, -0.03);
  const heartG = new THREE.ExtrudeGeometry(hs, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.005, bevelSegments: 5, curveSegments: 24 });
  heartG.center();
  const acetate = new THREE.MeshPhysicalMaterial({ color: '#141216', roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.08 });
  const glass = new THREE.MeshPhysicalMaterial({ color: '#0d0f14', roughness: 0.04, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.6 });
  const tongueM = new THREE.MeshPhysicalMaterial({ color: '#e0707e', roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.25 });
  const heartM = new THREE.MeshPhysicalMaterial({ color: '#ff3d6e', roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.1, sheen: 0.4 });
  propGeo = { frameG, lensG, bridgeG, templeG, tongueG, heartG, acetate, glass, tongueM, heartM };
  return propGeo;
}
function makeGlasses() {
  const P = props();
  const g = new THREE.Group();
  for (const s of [1, -1]) {
    const f = new THREE.Mesh(P.frameG, P.acetate);
    f.position.set(s * 0.0325, 0, -0.002);
    f.rotation.y = s * 0.12;
    const l = new THREE.Mesh(P.lensG, P.glass);
    l.position.set(s * 0.0325, 0, 0.0005);
    l.rotation.y = s * 0.12;
    const t = new THREE.Mesh(P.templeG, P.acetate);
    t.position.set(s * 0.071, 0.008, -0.05);
    t.rotation.y = -s * 0.07;
    g.add(f, l, t);
  }
  const b = new THREE.Mesh(P.bridgeG, P.acetate);
  b.position.set(0, 0.006, 0.002);
  g.add(b);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  // 머리 소켓 기준 눈 앞(키트 머리 가운데에서 눈 높이 약 +3cm, 얼굴 앞 약 +9.6cm)
  g.position.set(0, 0.006, 0.096); // 렌즈 가운데가 눈동자 높이
  g.rotation.x = -0.06;
  g.scale.setScalar(0.9);
  return g;
}

// 윙크 눈꺼풀: 키트 표정에 눈 감기가 없어(kit/requests-photobooth.md 1번) 감은 눈꺼풀을 눈 위에 덮습니다.
// 자리는 키트 눈알 가운데(머리 소켓 기준, 꼭짓점에서 잰 값), 색은 그 사람 눈꺼풀 꼭짓점 색을 그대로 씁니다.
function makeLid(h, side) {
  const s = side === 'L' ? 1 : -1;
  const k = h.rig.S.headS || 1;
  const c = new THREE.Vector3(s * 0.0325 * k, 0.0207 * k, 0.0729 * k);
  // 피부 재질 꼭짓점 중 눈 둘레(눈꺼풀)의 색 평균
  const g = h.skin.geometry;
  const mats = Array.isArray(h.skin.material) ? h.skin.material : [h.skin.material];
  const pos = g.attributes.position;
  const col = g.attributes.color;
  const eyeW = new THREE.Vector3().copy(c).add(h.rig.HC);
  const sum = [0, 0, 0];
  let n = 0;
  const v = new THREE.Vector3();
  let skinMat = null;
  for (const gr of g.groups) {
    const m = mats[gr.materialIndex];
    if (!m || !/:skin$/.test(m.name)) continue;
    skinMat = m;
    for (let i = gr.start; i < gr.start + gr.count; i += 3) {
      const vi = g.index ? g.index.getX(i) : i;
      v.fromBufferAttribute(pos, vi);
      if (v.distanceToSquared(eyeW) > 0.016 * 0.016) continue;
      sum[0] += col.getX(vi);
      sum[1] += col.getY(vi);
      sum[2] += col.getZ(vi);
      n++;
    }
  }
  const lidC = n ? new THREE.Color().setRGB(sum[0] / n, sum[1] / n, sum[2] / n, THREE.LinearSRGBColorSpace) : new THREE.Color('#d9a585');
  const grp = new THREE.Group();
  grp.position.copy(c);
  // 감은 눈꺼풀: 눈알 앞 반구를 키트 눈꺼풀보다 조금 크게 덮음(가장자리는 얼굴 살 속으로 묻힘)
  const shell = new THREE.SphereGeometry(1, 28, 14, 0, Math.PI, 0, Math.PI);
  // (phi 0~π 반쪽이 곧 +Z 쪽 반구)
  shell.scale(0.0128 * k, 0.0099 * k, 0.0086 * k);
  const shellM = skinMat
    ? new THREE.MeshPhysicalMaterial({ color: lidC, roughness: 0.78, sheen: 0.12, sheenColor: new THREE.Color('#ffb49c'), sheenRoughness: 0.8 })
    : new THREE.MeshStandardMaterial({ color: lidC, roughness: 0.78 });
  const lidMesh = new THREE.Mesh(shell, shellM);
  grp.add(lidMesh);
  // 속눈썹 선: 아래로 볼록하게 휜 선(웃으며 감은 눈)
  const pts = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const a = (t - 0.5) * 2; // -1..1
    const x = a * 0.0118 * k;
    const y = (-0.0016 - 0.0024 * (1 - a * a)) * k;
    const zz = Math.sqrt(Math.max(0, 1 - (x / (0.0128 * k)) ** 2 - (y / (0.0099 * k)) ** 2)) * 0.0086 * k + 0.0003;
    pts.push(new THREE.Vector3(x, y, zz));
  }
  const lash = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.0006 * k, 5, false), new THREE.MeshStandardMaterial({ color: '#1a120e', roughness: 0.85 }));
  grp.add(lash);
  // 키트 눈알·눈꺼풀이 앞으로 더 나와 있어 그대로면 눈알에 묻힘: 앞뒤로 키워 눈알을 덮음(가로·세로는 조금만)
  grp.scale.set(1.06, 1.06, 1.45);
  grp.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  return grp;
}

// ---------- 사람 ----------
const people = new Map(); // `${slot}:${face}` -> person
const queue = [];
let building = false;
let gate = null; // 게임이 '지금 만들어도 됨'을 알려 주는 함수(촬영 카운트다운 중엔 멈춤). 없으면 언제나
function wantPerson(slot, face, front) {
  const k = `${slot}:${face}`;
  if (people.has(k)) return;
  const i = queue.indexOf(k);
  if (i >= 0) {
    if (front && i > 0) { queue.splice(i, 1); queue.unshift(k); }
    return;
  }
  if (front) queue.unshift(k);
  else queue.push(k);
  pump();
}
function pump() {
  if (building || !queue.length) return;
  building = true;
  // 한 사람씩 쉬는 틈에 만듭니다(hero 한 명 0.2~0.6초, 그동안 화면이 멈춤).
  const go = () => {
    if (gate && !gate()) { setTimeout(go, 150); return; }
    const k = queue.shift();
    if (k) {
      try { buildPerson(k); } catch (e) { console.warn('portrait build', e); }
    }
    building = false;
    pump();
  };
  setTimeout(go, people.size ? 120 : 0);
}
/** 만들기 허락 함수. fn() 이 false 면 만들기를 미룹니다(화면 멈춤이 눈에 띄는 때). */
export function setBuildGate(fn) {
  gate = typeof fn === 'function' ? fn : null;
}
/** 이 판에서 쓸 포즈들의 표정을 미리 만들어 둡니다(웃음 먼저). 필요 없는 표정은 만들지 않습니다. */
export function prewarm(slots, poses) {
  for (const slot of slots) wantPerson(slotOf(slot), 'smile');
  const faces = [...new Set((poses || []).map((p) => gestureOf(p).face))].filter((f) => f !== 'smile');
  for (const f of faces) for (const slot of slots) if (faceFor(slotOf(slot), f) === f) wantPerson(slotOf(slot), f);
}
function buildPerson(k) {
  const [slotS, face] = k.split(':');
  const slot = Number(slotS);
  const L = lookOf(slot);
  const { scene } = init();
  const t0 = performance.now();
  const h = makeHuman({
    tier: 'hero', seed: 40 + slot,
    build: { age: 'adult', height: L.height, bodyType: L.body },
    skin: L.skin, hair: L.hair,
    face: { expression: 'neutral', ex: { ...FACES[face], stubble: L.stubble } },
    outfit: { top: L.top, bottom: L.bottom, shoes: 'sneakers' },
    shadowBlob: false
  });
  stats.built += 1;
  stats.buildMs += performance.now() - t0;
  h.root.rotation.y = L.yaw;
  h.root.visible = false;
  scene.add(h.root);
  // 손바닥 자리 → 손(쥔 자리) 소켓 변환: IK 목표는 손 소켓 기준이라 손바닥으로 겨눌 수 있게 미리 구해 둡니다.
  const rel = {};
  for (const sd of ['L', 'R']) {
    const palm = h.socket('palm.' + sd);
    const grip = h.socket('hand.' + sd);
    const mp = new THREE.Matrix4().compose(palm.position, palm.quaternion, new THREE.Vector3(1, 1, 1));
    const mg = new THREE.Matrix4().compose(grip.position, grip.quaternion, new THREE.Vector3(1, 1, 1));
    rel[sd] = mp.invert().multiply(mg);
  }
  const head = h.socket('head');
  const glasses = makeGlasses();
  glasses.visible = false;
  head.add(glasses);
  const P = props();
  const tongue = new THREE.Mesh(P.tongueG, P.tongueM);
  tongue.position.set(0, -0.047, 0.093); // 작은 칸에서도 보이게 1.3배, 입술 앞으로 조금
  tongue.rotation.x = 0.55;
  tongue.scale.setScalar(1.3);
  tongue.visible = false;
  head.add(tongue);
  const lid = makeLid(h, 'L');
  lid.visible = false;
  head.add(lid);
  const heart = new THREE.Mesh(P.heartG, P.heartM);
  heart.visible = false;
  heart.castShadow = true;
  h.root.add(heart);
  const tg = {};
  for (const sd of ['L', 'R']) {
    const palmT = new THREE.Object3D();
    const gripT = new THREE.Object3D();
    rel[sd].decompose(gripT.position, gripT.quaternion, gripT.scale);
    palmT.add(gripT);
    h.root.add(palmT);
    tg[sd] = { palmT, gripT, from: null, to: null };
  }
  const look = new THREE.Object3D();
  scene.add(look);
  h.lookAt(look);
  people.set(k, { h, slot, face, glasses, tongue, lid, heart, tg, look, gesture: null, gt0: 0, HC: h.rig.HC.clone() });
}

const _v = new THREE.Vector3();
const _m = new THREE.Matrix4();
function armPose(HC, a) {
  // 손바닥 목표 자세(사람 뿌리 틀)
  const p = new THREE.Vector3(a.p[0], a.p[1], a.p[2]).add(HC);
  const f = new THREE.Vector3(...a.f).normalize();
  const n = new THREE.Vector3(...a.n);
  n.addScaledVector(f, -n.dot(f)).normalize();
  const x = new THREE.Vector3().crossVectors(f, n);
  const q = new THREE.Quaternion().setFromRotationMatrix(_m.makeBasis(x, f, n));
  return { p, q };
}
const ease = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));

function applyGesture(P, pose, t, still) {
  const G = gestureOf(pose);
  const { h } = P;
  if (P.gesture !== pose) {
    P.gesture = pose;
    P.gt0 = t;
    for (const sd of ['L', 'R']) {
      const a = G[sd];
      const T = P.tg[sd];
      if (!a) {
        h.ik('arm' + sd, null);
        h.hand(sd, null);
        T.to = null;
        continue;
      }
      // 지금 손바닥 자리에서 출발
      const palm = h.socket('palm.' + sd);
      h.root.updateWorldMatrix(true, true);
      palm.updateWorldMatrix(true, false);
      _m.copy(h.root.matrixWorld).invert().multiply(palm.matrixWorld);
      const fp = new THREE.Vector3();
      const fq = new THREE.Quaternion();
      _m.decompose(fp, fq, _v);
      T.from = { p: fp, q: fq };
      T.to = armPose(P.HC, a);
      h.hand(sd, a.shape);
      h.ik('arm' + sd, T.gripT, new THREE.Vector3(...a.pole));
    }
    P.glasses.visible = Boolean(G.glasses);
    P.tongue.visible = Boolean(G.tongue);
    P.lid.visible = Boolean(G.wink);
    P.heart.visible = Boolean(G.heart);
  }
  const k = still ? 1 : ease((t - P.gt0) / 0.45);
  const wob = still ? 0 : 1;
  for (const sd of ['L', 'R']) {
    const T = P.tg[sd];
    if (!T.to) continue;
    const s = sd === 'L' ? 1 : -1;
    T.palmT.position.copy(T.from.p).lerp(T.to.p, k);
    // 살아 있게: 아주 작은 흔들림(사진 순간은 멈춤)
    T.palmT.position.x += wob * 0.004 * Math.sin(t * 1.7 + s);
    T.palmT.position.y += wob * 0.005 * Math.sin(t * 2.1 + s * 0.7);
    T.palmT.quaternion.copy(T.from.q).slerp(T.to.q, k);
  }
  if (P.heart.visible) {
    // 볼하트: 오른쪽 주먹 위로 작은 하트가 떠오름
    const up = still ? 1 : ease((t - P.gt0) / 0.8);
    P.heart.position.set(-0.17, P.HC.y + 0.07 + 0.04 * up + (still ? 0 : 0.006 * Math.sin(t * 3)), P.HC.z + 0.12);
    P.heart.rotation.set(0, 0.25, 0.32);
    P.heart.scale.setScalar(0.4 + 0.6 * up);
  }
  return G;
}

// 장면 틀: 머리·손이 다 들어오게(가로·세로 어느 비율이든)
function frameCamera(P, G, aspect) {
  const { camera } = R;
  const HC = P.HC;
  const tall = G.frame === 'tall';
  const close = Boolean(G.close); // 얼굴만 보는 미션: 머리·어깨(머리가 칸 높이의 40~45%)
  const top = HC.y + (tall ? 0.36 : close ? 0.17 : 0.2);
  const bottom = HC.y - (tall ? 0.42 : close ? 0.31 : 0.44);
  const cy = (top + bottom) / 2;
  const hh = (top - bottom) / 2;
  const hw = tall ? 0.34 : close ? 0.2 : 0.26;
  const fov = 30;
  const tan = Math.tan((fov * Math.PI) / 360);
  // 가로가 긴 칸은 위아래가 잘리므로 얼굴 쪽으로 조금 당깁니다.
  const need = Math.max(hh * (aspect > 1.15 ? 0.9 : 1), hw / aspect);
  const dist = need / tan + 0.12;
  const cyA = aspect > 1.15 && !tall ? cy + hh * 0.08 : cy;
  camera.fov = fov;
  camera.aspect = aspect;
  camera.position.set(0.03, cyA + 0.1, dist);
  camera.lookAt(0, cyA, 0);
  camera.updateProjectionMatrix();
  // 눈은 렌즈를 봄(멋 부리는 포즈는 살짝 옆·아래)
  P.look.position.copy(camera.position);
  if (G.chin) P.look.position.add(_v.set(0.35, -0.25, 0));
  if (G.tilt) P.look.position.add(_v.set(-0.25, 0.08, 0));
}

/** 이 자리의 사람이 다 만들어졌는지(pose 를 주면 그 포즈 표정까지) */
export function ready(slot, pose) {
  const s = slotOf(slot);
  if (!people.has(`${s}:smile`)) return false;
  return pose ? people.has(`${s}:${faceFor(s, gestureOf(pose).face)}`) : true;
}

/**
 * 셀카 한 장을 ctx 의 (0,0,w,h) 에 그립니다. 사람이 아직 없으면 만들기를 부탁하고 false.
 * o: { slot, t(초), pose, still }
 */
export function drawPortrait(ctx, w, h, o = {}) {
  const slot = slotOf(o.slot);
  const G = gestureOf(o.pose);
  const face = faceFor(slot, G.face);
  // 지금 그릴 표정만 부탁합니다(예전엔 놀람·무표정까지 미리 만들어 hero 12명을 만들며 화면이 멈췄음).
  wantPerson(slot, face, true);
  wantPerson(slot, 'smile', true);
  const P = people.get(`${slot}:${face}`) || people.get(`${slot}:smile`);
  if (!P) return false;
  const t0 = performance.now();
  const { renderer, scene, curtain, camera, cv } = init();
  for (const Q of people.values()) Q.h.root.visible = Q === P;
  const L = lookOf(slot);
  curtain.material.color.set(L.curtain);
  const t = o.t || 0;
  const Gp = applyGesture(P, o.pose || 'smile', t, Boolean(o.still));
  frameCamera(P, Gp, w / h);
  P.h.pose('idle', t + slot * 1.7);
  // 그릴 크기: 1024 안에 맞춤
  const s = Math.min(1, SIZE / Math.max(w, h));
  const rw = Math.max(1, Math.round(w * s));
  const rh = Math.max(1, Math.round(h * s));
  renderer.setViewport(0, 0, rw, rh);
  renderer.setScissor(0, 0, rw, rh);
  renderer.setScissorTest(true);
  renderer.info.reset();
  renderer.render(scene, camera);
  stats.calls = renderer.info.render.calls;
  stats.tris = renderer.info.render.triangles;
  ctx.drawImage(cv, 0, SIZE - rh, rw, rh, 0, 0, w, h);
  // 사진관 '뽀샤시' 빛 번짐: 흐린 사본을 screen 으로 살짝 겹쳐 밝은 곳(얼굴·조명)이 부드럽게 번지게(진짜 네컷 기계의 보정 느낌).
  if (ctx.filter !== undefined) {
    ctx.save();
    ctx.filter = `blur(${Math.max(2, Math.round(Math.min(w, h) * 0.012))}px)`;
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = 0.075;
    ctx.drawImage(cv, 0, SIZE - rh, rw, rh, 0, 0, w, h);
    ctx.restore();
  }
  // 폰 렌즈 비네팅(가장자리 살짝 어둡게)
  const vg = ctx.createRadialGradient(w / 2, h * 0.45, Math.min(w, h) * 0.32, w / 2, h * 0.45, Math.hypot(w, h) * 0.62);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(10,4,8,.18)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, w, h);
  stats.renders += 1;
  const dt = performance.now() - t0;
  stats.ms += dt;
  stats.ema = stats.renders < 2 ? dt : stats.ema * 0.9 + dt * 0.1;
  return true;
}

export function portraitStats() {
  return { renders: stats.renders, avgRenderMs: stats.renders ? +(stats.ms / stats.renders).toFixed(2) : 0, recentRenderMs: +(stats.ema || 0).toFixed(2), lastCalls: stats.calls, lastTris: stats.tris, people: people.size, avgBuildMs: stats.built ? Math.round(stats.buildMs / stats.built) : 0, queued: queue.length };
}

/** 시험·튜닝용(.work 스크립트가 포즈 값을 바꿔 가며 찍어 봄). 게임은 쓰지 않습니다. */
export function portraitDebug() {
  return { people, GESTURES, FACES, LOOK, R };
}
