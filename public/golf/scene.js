// 골프 니어핀 3D 장면: 낮 하늘, 파3 코스, 골퍼(golfer.js, 라운드와 같은 사람), 공, 깃발.
// 개발용: ?cam=x,y,z,lx,ly,lz[,fov] 로 카메라를 고정합니다(스크린샷 비교용). 없으면 아무것도 바뀌지 않습니다.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { PIN, TEE_H, AREA, WATER_Y, height, surface, treeSpots, pinHeight } from './course.js';
import { makeGolfer } from './golfer.js';
import { treeParts, mountainGeo, farTreeGeo, foliageMaterial } from './courses/models.js';
import { detailCanvas, waterNormalCanvas, cloudCanvas } from './courses/paint.js';
import { terrainMaterial } from './courses/build.js';
import { makeGolfBall, makeFlagstick, makeCup, makeTeeMarker } from './course-props.js';
import { makeGolfBag, makeHoleSign, makeTeePeg } from './tee-props.js';
import { makeCaddie } from './caddie.js';

const RD = Math.PI / 180;
const Y = new THREE.Vector3(0, 1, 0);
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const QS = new URLSearchParams(location.search);
const PIN_CAM = QS.has('cam') ? QS.get('cam').split(',').map(Number) : null;
const PIN_OK = !!PIN_CAM && PIN_CAM.length >= 6 && PIN_CAM.every(Number.isFinite);
// 품질: 라운드 화면(scene-round.js)과 같은 판단. 느린 기기·?q=medium|low 면 캐디를 가벼운 단계(mid)로 만듭니다
const LEVEL = ['high', 'medium', 'low'].includes(QS.get('q')) ? QS.get('q')
  : (navigator.hardwareConcurrency || 4) >= 8 && (navigator.deviceMemory === undefined || navigator.deviceMemory >= 8) && !/Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) ? 'high' : 'medium';
// 씨앗 난수: 산·먼 숲·구름 자리가 열 때마다 같도록
function seeded(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const CLUBS = {
  '5i': { name: '5번 아이언', len: 0.965, loft: 24, smash: 1.36 },
  '7i': { name: '7번 아이언', len: 0.94, loft: 32, smash: 1.33 },
  '9i': { name: '9번 아이언', len: 0.915, loft: 41, smash: 1.28 },
  pw: { name: '피칭 웨지', len: 0.905, loft: 46, smash: 1.24 }
};

// 어드레스 기준(골퍼 몸 좌표: +x 목표, +y 위, +z 공 쪽)
export const ADDR_SHAFT = V(0.06, -0.78, 0.62).normalize();
const BACK_AXIS = new THREE.Vector3().crossVectors(ADDR_SHAFT, V(-1, 0, 0)).normalize();

// ---------- 텍스처 ----------
function canvas(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  return c;
}
function tex(c, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function hash(x, y) {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// 코스 바닥 그림. 표면 종류마다 색과 깎은 무늬를 칠하고 나무 그림자를 굽습니다.
function paintCourse(trees, sunDir) {
  const N = 2048;
  const c = document.createElement('canvas');
  c.width = N;
  c.height = N;
  const g = c.getContext('2d');
  const img = g.createImageData(N, N);
  const d = img.data;
  const sx = (AREA.x1 - AREA.x0) / N;
  const sz = (AREA.z1 - AREA.z0) / N;
  const col = {
    rough: [72, 116, 48], trees: [58, 96, 40], fairway: [104, 168, 74], fairway2: [92, 156, 64],
    fringe: [100, 168, 72], green: [118, 190, 88], green2: [113, 185, 85], tee: [106, 172, 76], tee2: [96, 160, 68],
    bunker: [233, 215, 168], water: [40, 78, 66]
  };
  for (let j = 0; j < N; j++) {
    const z = AREA.z1 - (j + 0.5) * sz;
    for (let i = 0; i < N; i++) {
      const x = AREA.x0 + (i + 0.5) * sx;
      const s = surface(x, z);
      let c0;
      if (s === 'fairway') c0 = Math.floor(z / 6) % 2 ? col.fairway : col.fairway2;
      else if (s === 'green') c0 = (Math.floor(z / 2.5) + Math.floor(x / 2.5)) % 2 ? col.green : col.green2;
      else if (s === 'tee') c0 = Math.floor(z / 2) % 2 ? col.tee : col.tee2;
      else c0 = col[s];
      const n = hash(i, j);
      const amp = s === 'bunker' ? 16 : s === 'green' ? 6 : s === 'rough' || s === 'trees' ? 22 : 10;
      const k = (j * N + i) * 4;
      // 큰 얼룩 + 잔 노이즈
      const big = Math.sin(x * 0.11 + Math.sin(z * 0.07) * 2) * Math.cos(z * 0.09) * (s === 'rough' || s === 'trees' ? 10 : 4);
      d[k] = c0[0] + (n - 0.5) * amp + big;
      d[k + 1] = c0[1] + (n - 0.5) * amp + big;
      d[k + 2] = c0[2] + (n - 0.5) * amp * 0.6 + big * 0.5;
      d[k + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  // 벙커 테두리를 어둡게(잔디 턱)
  // 나무 그림자: 해 반대 방향으로 비켜 난 부드러운 타원
  const toPx = (x, z) => [((x - AREA.x0) / (AREA.x1 - AREA.x0)) * N, ((AREA.z1 - z) / (AREA.z1 - AREA.z0)) * N];
  g.globalCompositeOperation = 'multiply';
  for (const t of trees) {
    const len = (t.pine ? 9 : 7) * t.s;
    const ox = -sunDir.x / Math.max(0.3, sunDir.y) * len * 0.5;
    const oz = -sunDir.z / Math.max(0.3, sunDir.y) * len * 0.5;
    const [px, pz] = toPx(t.x + ox, t.z + oz);
    const r = ((t.pine ? 2.6 : 3.6) * t.s) / sx;
    const gr = g.createRadialGradient(px, pz, 0, px, pz, r * 1.6);
    gr.addColorStop(0, 'rgba(40,60,40,0.6)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.ellipse(px, pz, r * 1.6, r * 1.3, 0, 0, Math.PI * 2);
    g.fill();
  }
  g.globalCompositeOperation = 'source-over';
  // 티잉 그라운드: 둘레 잔디 깃(조금 짙게), 디벗 자국(모래를 메운 홈)
  {
    const [ax, az] = toPx(5, 7);
    const [bx, bz] = toPx(-5, -6);
    g.strokeStyle = 'rgba(30,60,22,.35)';
    g.lineWidth = 2.5;
    g.strokeRect(Math.min(ax, bx), Math.min(az, bz), Math.abs(bx - ax), Math.abs(bz - az));
    const r = seeded(77);
    for (let i = 0; i < 26; i++) {
      const x = (r() - 0.5) * 8.4;
      const z = -4.5 + r() * 10.5;
      if (Math.hypot(x, z) < 1.2) continue;
      const [px, pz] = toPx(x, z);
      const w = (0.08 + r() * 0.1) / sx;
      const h = (0.16 + r() * 0.16) / sz;
      g.fillStyle = r() < 0.55 ? 'rgba(186,170,128,.55)' : 'rgba(92,70,44,.35)';
      g.beginPath();
      g.ellipse(px, pz, w, h, (r() - 0.5) * 0.5, 0, Math.PI * 2);
      g.fill();
    }
  }
  const t = tex(c);
  t.generateMipmaps = true;
  return t;
}

const glowTex = tex(canvas(128, 128, (g, w, h) => {
  const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.3, 'rgba(255,255,255,.5)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, w, h);
}));
const blobTex = tex(canvas(128, 128, (g, w, h) => {
  const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  r.addColorStop(0, 'rgba(0,0,0,.5)');
  r.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, w, h);
}));
// ---------- 재질 ----------
const std = (color, roughness = 0.6, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra });

// ---------- 골퍼 ----------
export function createScene(cv) {
  const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.62;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog('#b9cfe2', 380, 1600);
  const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 6000);

  // 하늘과 해
  const sun = V().setFromSphericalCoords(1, (90 - 32) * RD, 205 * RD);
  const sky = new Sky();
  sky.scale.setScalar(5000);
  const su = sky.material.uniforms;
  su.turbidity.value = 5.5;
  su.rayleigh.value = 1.4;
  su.mieCoefficient.value = 0.004;
  su.mieDirectionalG.value = 0.82;
  su.sunPosition.value.copy(sun);
  scene.add(sky);
  // 하늘로 주변광(반사) 만들기
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const sky2 = new Sky();
  sky2.scale.setScalar(5000);
  for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG']) sky2.material.uniforms[k].value = su[k].value;
  sky2.material.uniforms.sunPosition.value.copy(sun);
  envScene.add(sky2);
  scene.environment = pmrem.fromScene(envScene, 0.02).texture;
  scene.environmentIntensity = 0.75;

  const hemi = new THREE.HemisphereLight('#d8ecff', '#4d6b35', 0.9);
  scene.add(hemi);
  const sunLight = new THREE.DirectionalLight('#fff1d6', 3.2);
  sunLight.position.copy(sun).multiplyScalar(80);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.bias = -0.0003;
  sunLight.shadow.normalBias = 0.015;
  scene.add(sunLight, sunLight.target);
  // 그림자 상자는 지금 보는 곳(티 또는 그린) 둘레만 덮어 선명하게 둡니다.
  function shadowFocus(x, y, z, r) {
    sunLight.target.position.set(x, y, z);
    sunLight.position.copy(sun).multiplyScalar(80).add(sunLight.target.position);
    const c = sunLight.shadow.camera;
    c.left = -r;
    c.right = r;
    c.top = r;
    c.bottom = -r;
    c.near = 1;
    c.far = 220;
    c.updateProjectionMatrix();
  }
  shadowFocus(0, TEE_H, 0, 6);

  // 구름(구름 그림 세 장을 돌려 씁니다)
  const rnd = seeded(20261207);
  const cloudTexs = [11, 12, 13].map((k) => tex(cloudCanvas(k)));
  for (let i = 0; i < 16; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTexs[i % 3], transparent: true, opacity: 0.8 + rnd() * 0.18, depthWrite: false, fog: false }));
    const a = (rnd() * 1.4 - 0.7) + (rnd() < 0.2 ? Math.PI : 0);
    const r = 900 + rnd() * 900;
    s.position.set(Math.sin(a) * r, 220 + rnd() * 260, Math.cos(a) * r + 150);
    const w = 500 + rnd() * 700;
    s.scale.set(w, w * 0.42, 1);
    scene.add(s);
  }

  // 먼 산: 능선이 비틀린 바위 봉우리(눈·바위·산자락 숲 정점 색). 한 재질로 묶어 그리기 한 번
  {
    const geos = [];
    for (let i = 0; i < 11; i++) {
      const a = -1.25 + (i / 10) * 2.5 + (rnd() - 0.5) * 0.14;
      const r = 1050 + rnd() * 500;
      const g = mountainGeo(40 + i * 7, 200 + rnd() * 200, 170 + rnd() * 190);
      g.rotateY(rnd() * 6.28);
      g.translate(Math.sin(a) * r, -14, Math.cos(a) * r + 120);
      geos.push(g);
    }
    const mtn = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }));
    geos.forEach((g) => g.dispose());
    scene.add(mtn);
  }

  // 코스
  const trees = treeSpots();
  const courseTex = paintCourse(trees, sun);
  const detailTex = tex(detailCanvas(), false);
  detailTex.wrapS = detailTex.wrapT = THREE.RepeatWrapping;
  {
    const W = AREA.x1 - AREA.x0;
    const D = AREA.z1 - AREA.z0;
    const geo = new THREE.PlaneGeometry(W, D, 220, 240);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) + (AREA.x0 + AREA.x1) / 2;
      const z = pos.getZ(i) + (AREA.z0 + AREA.z1) / 2;
      pos.setXYZ(i, x, height(x, z), z);
      uv.setXY(i, (x - AREA.x0) / W, (z - AREA.z0) / D);
    }
    geo.computeVertexNormals();
    // 칠한 바닥 + 가까울수록 잔디 결(라운드 지형과 같은 셰이더)
    const ground = new THREE.Mesh(geo, terrainMaterial(courseTex, [], detailTex));
    ground.receiveShadow = true;
    scene.add(ground);
    // 바깥 들판
    const outer = new THREE.Mesh(new THREE.RingGeometry(150, 3000, 64, 1).rotateX(-Math.PI / 2), std('#355f2c', 1));
    outer.position.set(0, 4, 80);
    scene.add(outer);
    // 코스 바깥 숲: 지평선까지 나무 띠를 채웁니다(침엽수 두 겹 원뿔 + 둥근 활엽수)
    const n = 1400;
    const farMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
    // 150m 밖이라 화면에서 몇 픽셀이므로 줄기 없는 가벼운 모양을 씁니다
    const cone = new THREE.InstancedMesh(farTreeGeo('cone', true), farMat, n);
    const round = new THREE.InstancedMesh(farTreeGeo('round', true), farMat, n);
    const o = new THREE.Object3D();
    const c = new THREE.Color();
    let kc = 0;
    let kr = 0;
    for (let i = 0; i < n * 3 && kc + kr < n; i++) {
      const a = rnd() * Math.PI * 2;
      const r = 150 + Math.pow(rnd(), 0.7) * 380;
      const x = Math.sin(a) * r;
      const z = 80 + Math.cos(a) * r;
      if (z < -60 && Math.abs(x) < 120) continue; // 티 뒤쪽은 비워 둡니다
      o.position.set(x, 3.5, z);
      o.scale.setScalar(0.9 + rnd() * 1.1);
      o.rotation.y = rnd() * 6;
      o.updateMatrix();
      const isCone = rnd() < 0.58;
      const m = isCone ? cone : round;
      const k = isCone ? kc++ : kr++;
      m.setMatrixAt(k, o.matrix);
      m.setColorAt(k, isCone ? c.setHSL(0.34 + rnd() * 0.04, 0.42, 0.13 + rnd() * 0.06) : c.setHSL(0.24 + rnd() * 0.06, 0.45, 0.2 + rnd() * 0.07));
    }
    cone.count = kc;
    round.count = kr;
    scene.add(cone, round);
  }

  // 연못: 물결 법선이 흐르는 물(라운드 코스 물과 같은 결)
  const waterN = tex(waterNormalCanvas(), false);
  waterN.wrapS = waterN.wrapT = THREE.RepeatWrapping;
  waterN.repeat.set(4, 4);
  {
    const water = new THREE.Mesh(new THREE.CircleGeometry(30, 64).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: '#2a5f6a', roughness: 0.05, metalness: 0.05, normalMap: waterN, normalScale: new THREE.Vector2(0.22, 0.22), transparent: true, opacity: 0.9, envMapIntensity: 1.1 }));
    water.position.set(13, WATER_Y, 100);
    water.receiveShadow = true;
    scene.add(water);
  }

  // 나무: 라운드 코스의 소나무·전나무·참나무 모델(정점 색 + 인스턴스 색)을 그대로 씁니다
  {
    // 참나무는 티~깃발 길에서 50m 넘게 떨어지면 잎 덩어리가 적은 모델(oaklite)로 그립니다(카메라가 가까이 가지 않는 숲)
    const L2 = PIN.x * PIN.x + PIN.z * PIN.z;
    const lane = (x, z) => {
      const u = Math.max(0, Math.min(1, (x * PIN.x + z * PIN.z) / L2));
      return Math.hypot(x - u * PIN.x, z - u * PIN.z);
    };
    const groups = { pine: [], fir: [], oak: [], oaklite: [] };
    for (const t of trees) groups[t.pine ? (t.tint < 0.35 ? 'fir' : 'pine') : lane(t.x, t.z) > 50 ? 'oaklite' : 'oak'].push(t);
    const size = { pine: 0.85, fir: 0.62, oak: 0.8, oaklite: 0.8 };
    const o = new THREE.Object3D();
    const c = new THREE.Color();
    for (const [kind, list] of Object.entries(groups)) {
      if (!list.length) continue;
      for (const part of treeParts(kind)) {
        const m = new THREE.InstancedMesh(part.geo, part.tint ? foliageMaterial({ roughness: 0.86 }) : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0 }), list.length);
        list.forEach((t, i) => {
          o.position.set(t.x, t.y - 0.12, t.z);
          o.rotation.set(0, t.r, 0);
          o.scale.setScalar(t.s * size[kind]);
          o.updateMatrix();
          m.setMatrixAt(i, o.matrix);
          if (part.tint) m.setColorAt(i, c.setRGB(0.84 + t.tint * 0.18, 0.88 + ((t.tint * 3.7) % 1) * 0.14, 0.84 + ((t.tint * 5.3) % 1) * 0.14));
        });
        // 나무 그림자는 바닥 그림에 구워 두었습니다(그림자 지도는 티·그린 둘레만 덮어서 나무를 다시 그릴 필요가 없음)
        m.castShadow = false;
        m.receiveShadow = true;
        scene.add(m);
      }
    }
  }

  // 티 마커(큰 공 모양)와 티 꽂이
  for (const sgn of [-1, 1]) {
    const mk = makeTeeMarker('#1f6fd1', 'ball');
    mk.position.set(sgn * 2.4, TEE_H, 1.2);
    scene.add(mk);
  }
  const peg = makeTeePeg();
  peg.position.set(0, TEE_H, 0);
  scene.add(peg);

  // 티 옆 소품: 골프백(골퍼 등 뒤), 홀 안내판(티 앞 오른쪽, 조준 화면에 보이게)
  const bag = makeGolfBag('#ff5a5f');
  bag.position.set(3.4, height(3.4, -2.3), -2.3);
  bag.rotation.y = -2.2;
  scene.add(bag);
  // 캐디(공통 사람 키트): 골프백 옆에서 골퍼를 봅니다
  const caddie = makeCaddie({ tier: LEVEL === 'high' ? 'hero' : 'mid' });
  scene.add(caddie.root);
  caddie.place(4.25, height(4.25, -1.45), -1.45, 0.9, 0, V(0.9, TEE_H + 1.45, 0));
  {
    const sign = makeHoleSign({ no: 1, par: 3, meters: Math.hypot(PIN.x, PIN.z), name: '니어핀' });
    const sx = -5.7;
    const sz = 4.6;
    sign.position.set(sx, height(sx, sz) - 0.04, sz);
    sign.rotation.y = 2.8;
    scene.add(sign);
  }

  // 깃발과 컵(course-props.js)
  const pinY = pinHeight();
  const stick = makeFlagstick({ color: '#e23b3b', num: 1 });
  stick.group.position.set(PIN.x, pinY, PIN.z);
  stick.pivot.rotation.y = 0.6;
  scene.add(stick.group);
  const flagCloth = stick.clothGeo;
  const flagBase = stick.clothBase;
  {
    const cup = makeCup();
    cup.position.set(PIN.x, pinY + 0.004, PIN.z);
    scene.add(cup);
  }

  // 조준선
  const aimMat = new LineMaterial({ color: '#ffffff', linewidth: 3, transparent: true, opacity: 0.85, dashed: true, dashSize: 1.2, gapSize: 0.9, worldUnits: false });
  const aimGeo = new LineGeometry();
  aimGeo.setPositions([0, 0, 0, 0, 0, 1]);
  const aimLine = new Line2(aimGeo, aimMat);
  scene.add(aimLine);

  // 골퍼(조준에 따라 공을 중심으로 함께 돕니다)
  const stance = new THREE.Group();
  stance.position.set(0, TEE_H, 0);
  scene.add(stance);
  // 라운드 화면과 같은 골퍼(golfer.js: 한 몸 스킨 메시, 손가락·얼굴·옷). stance 안에서 공(티 위)에 맞춰 섭니다.
  let golfer = null;
  let clubId = '7i';
  let golferColor = '#ff5a5f';
  const BALL_AT = V(0, 0.05 + 0.0214, 0); // stance 좌표의 공(티 꽂이 위)
  const gAlign = new THREE.Quaternion(); // 폰 기준축 → 골퍼 몸 좌표(어드레스 샤프트를 맞춤)

  function setGolfer(color, id) {
    const c = color || golferColor;
    clubId = id || clubId;
    // 색이 같으면 사람은 두고 클럽만 바꿉니다(다시 만들 때의 끊김을 피함)
    if (!golfer || c !== golferColor) {
      if (golfer) golfer.dispose();
      golferColor = c;
      golfer = makeGolfer({ color: c });
      stance.add(golfer.root);
      bag.userData.setColor(c);
    }
    golfer.setClub(clubId.toUpperCase());
    golfer.placeAtBall(BALL_AT, V(0, 0, 1), 0);
  }
  setGolfer();

  // 공
  const ball = makeGolfBall(0.0214);
  scene.add(ball);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  halo.scale.setScalar(0.5);
  ball.add(halo);
  const ballShadow = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.12).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6 }));
  scene.add(ballShadow);

  // 궤적
  const trailMat = new LineMaterial({ color: '#ffffff', linewidth: 4, transparent: true, opacity: 0.9, toneMapped: false });
  let trail = null;
  function setTrail(path, color) {
    if (trail) {
      scene.remove(trail);
      trail.geometry.dispose();
      trail = null;
    }
    if (!path) return;
    const pts = [];
    for (let i = 0; i < path.length; i += 2) pts.push(path[i][0], path[i][1], path[i][2]);
    const geo = new LineGeometry();
    geo.setPositions(pts);
    trailMat.color.set(color || '#ffffff');
    trail = new Line2(geo, trailMat);
    trail.geometry.instanceCount = 0;
    trail.userData.n = pts.length / 3;
    scene.add(trail);
  }

  // 공이 멈춘 자리 표시(사람마다 색)
  const markers = new THREE.Group();
  scene.add(markers);
  function setMarkers(list) {
    markers.clear();
    for (const m of list) {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.03, 24), new THREE.MeshBasicMaterial({ color: m.color, toneMapped: false }));
      disc.position.set(m.x, height(m.x, m.z) + 0.03, m.z);
      markers.add(disc);
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.2, 8), new THREE.MeshBasicMaterial({ color: m.color, toneMapped: false }));
      pin.position.set(m.x, height(m.x, m.z) + 0.6, m.z);
      markers.add(pin);
    }
  }

  // 화면 효과(약하게)
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.25, 0.4, 0.95));
  composer.addPass(new OutputPass());

  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    trailMat.resolution.set(w, h);
    aimMat.resolution.set(w, h);
  }
  window.addEventListener('resize', resize);
  resize();

  // 카메라
  const camPos = V(0, 30, -40);
  const camLook = V(0, 0, 80);
  const tPos = V();
  const tLook = V();
  let tFov = 40;
  let last = performance.now();
  let follow = V();

  // 스윙 표시용 상태
  const shaftTarget = ADDR_SHAFT.clone();
  const faceTarget = V(1, 0, 0);
  let phi = 0;
  let prevShaft = null;
  let align = new THREE.Quaternion();

  function address(shaft0) {
    // 폰을 쥔 각도가 사람마다 달라서, 어드레스 방향을 기준 어드레스로 돌려 맞춥니다.
    const s0 = V(shaft0[2], shaft0[1], shaft0[0]).normalize();
    align = new THREE.Quaternion().setFromUnitVectors(s0, ADDR_SHAFT);
    phi = 0;
    prevShaft = null;
    shaftTarget.copy(ADDR_SHAFT);
    faceTarget.set(1, 0, 0);
    // 그림: 골퍼 몸 좌표의 어드레스 샤프트로 맞춥니다(라운드 화면과 같은 방식)
    gAlign.setFromUnitVectors(s0, golfer.addressFor(clubId.toUpperCase()).shaft);
    golfer.resetSwing();
  }
  // 폰 기준축(r, u, f) → 몸 좌표(x=f, y=u, z=r)
  function pose(s, fc) {
    const sv = V(s[2], s[1], s[0]).normalize().applyQuaternion(align);
    const fv = V(fc[2], fc[1], fc[0]).normalize().applyQuaternion(align);
    if (prevShaft) {
      const step = prevShaft.angleTo(sv) / RD;
      const dir = Math.sign(new THREE.Vector3().crossVectors(prevShaft, sv).dot(BACK_AXIS)) || 0;
      phi -= dir * step;
    }
    prevShaft = sv.clone();
    shaftTarget.copy(sv);
    faceTarget.copy(fv);
    const gs = V(s[2], s[1], s[0]).normalize().applyQuaternion(gAlign);
    const gf = V(fc[2], fc[1], fc[0]).normalize().applyQuaternion(gAlign);
    golfer.poseFromClub(gs, undefined, { local: true, face: gf });
  }
  function resetSwing() {
    phi = 0;
    prevShaft = null;
    shaftTarget.copy(ADDR_SHAFT);
    faceTarget.set(1, 0, 0);
    if (golfer) golfer.pose('address');
  }

  function setAim(yawDeg, dist) {
    // + 는 오른쪽(세계 -x 쪽)
    stance.rotation.y = -yawDeg * RD;
    const d = V(Math.sin(-yawDeg * RD), 0, Math.cos(-yawDeg * RD));
    const pts = [];
    for (let i = 0; i <= 40; i++) {
      const t = (i / 40) * dist;
      const x = d.x * t;
      const z = d.z * t;
      pts.push(x, Math.max(height(x, z), i < 3 ? TEE_H : -10) + 0.15, z);
    }
    aimGeo.setPositions(pts);
    aimLine.computeLineDistances();
  }

  function frame(now, v) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    // 깃발 펄럭임(끝으로 갈수록 크게, 아래로 살짝 처짐)
    const fp = flagCloth.attributes.position;
    for (let i = 0; i < fp.count; i++) {
      const x = flagBase[i * 3];
      const y = flagBase[i * 3 + 1];
      const k = x / 0.62;
      fp.setXYZ(i, x * (1 - 0.05 * k), y - k * k * 0.06, Math.sin(now / 230 - x * 9 + y * 2) * 0.05 * k + Math.sin(now / 410 - x * 4) * 0.015 * k);
    }
    fp.needsUpdate = true;
    flagCloth.computeVertexNormals();
    waterN.offset.x += dt * 0.008;
    waterN.offset.y += dt * 0.005;

    // 골퍼: 조준 중에는 왜글, 스윙 중에는 pose() 가 준 자세 그대로
    if (v.waggle) golfer.pose('waggle');
    golfer.update(dt);
    caddie.update(dt);

    aimLine.visible = v.mode === 'aim';

    // 공
    if (v.ball) {
      ball.position.set(v.ball[0], v.ball[1], v.ball[2]);
      ball.visible = true;
    } else {
      ball.position.set(0, TEE_H + 0.05 + 0.0214, 0);
      ball.visible = true;
    }
    peg.visible = !v.ball;
    const flying = v.mode === 'flight';
    halo.material.opacity = flying ? 0.7 : 0;
    halo.scale.setScalar(flying ? 0.5 + camera.position.distanceTo(ball.position) * 0.008 : 0.5);
    const gy = height(ball.position.x, ball.position.z);
    ballShadow.position.set(ball.position.x, gy + 0.02, ball.position.z);
    ballShadow.scale.setScalar(1 + Math.max(0, ball.position.y - gy) * 0.05);
    if (trail && v.trailI != null) trail.geometry.instanceCount = Math.max(0, Math.min(trail.userData.n - 1, Math.floor(v.trailI / 2)));

    // 카메라
    let kc = 3;
    const aimYaw = stance.rotation.y;
    const rot = (x, y, z) => V(x, y, z).applyAxisAngle(Y, aimYaw);
    if (v.mode === 'aim') {
      // 뒤에서 목표를 봅니다
      tPos.copy(rot(-1.3, TEE_H + 2.5, -7.4));
      tLook.copy(rot(-2.5, TEE_H - 1.5, 90));
      tFov = 34;
      shadowFocus(0, TEE_H, -1, 8.5);
    } else if (v.mode === 'swing') {
      // 정면(공 너머)에서 골퍼 전체를 봅니다. 목표는 화면 오른쪽.
      tPos.copy(rot(-3.5, TEE_H + 1.0, 0.05));
      tLook.copy(rot(0.9, TEE_H + 0.92, 0.05));
      tFov = 36;
      kc = 5;
      shadowFocus(0, TEE_H, -1, 8.5);
    } else if (v.mode === 'flight') {
      const b = ball.position;
      follow.lerp(b, Math.min(1, dt * 4));
      const dir = V(b.x, 0, b.z).normalize();
      if (!isFinite(dir.x)) dir.set(0, 0, 1);
      const back = Math.min(28, 8 + b.z * 0.25);
      tPos.set(follow.x - dir.x * back, Math.max(TEE_H + 2.5, follow.y + 4 + b.z * 0.02), follow.z - dir.z * back);
      tLook.copy(b);
      tFov = 42;
      kc = 3.2;
      if (b.z > 60) shadowFocus(b.x, height(b.x, b.z), b.z, 14);
    } else if (v.mode === 'land') {
      const b = ball.position;
      // 공과 핀이 함께 보이게
      const mid = V((b.x + PIN.x) / 2, pinY, (b.z + PIN.z) / 2);
      const span = Math.max(8, Math.hypot(b.x - PIN.x, b.z - PIN.z));
      tPos.set(mid.x + span * 0.35, pinY + 4 + span * 0.55, mid.z - 8 - span * 0.9);
      tLook.copy(mid);
      tFov = 40;
      kc = 1.6;
      shadowFocus(mid.x, pinY, mid.z, Math.max(10, span));
    } else if (v.mode === 'green') {
      tPos.set(PIN.x + 14, pinY + 22, PIN.z - 30);
      tLook.set(PIN.x, pinY, PIN.z - 2);
      tFov = 38;
      kc = 1.5;
      shadowFocus(PIN.x, pinY, PIN.z, 18);
    } else {
      const a = now / 14000;
      tPos.set(Math.sin(a) * 60 - 10, 32 + Math.sin(a * 0.7) * 6, 70 - Math.cos(a) * 80);
      tLook.set(-3, 2, 120);
      tFov = 45;
      kc = 1;
      shadowFocus(-3, 0, 120, 40);
    }
    if (v.cut) {
      camPos.copy(tPos);
      camLook.copy(tLook);
      camera.fov = tFov;
      follow.copy(ball.position);
    }
    const e = 1 - Math.exp(-dt * kc);
    camPos.lerp(tPos, e);
    camLook.lerp(tLook, e);
    camera.fov += (tFov - camera.fov) * e;
    // 카메라가 땅속으로 들어가지 않게
    camPos.y = Math.max(camPos.y, height(camPos.x, camPos.z) + 1.2);
    camera.position.copy(camPos);
    camera.lookAt(camLook);
    if (PIN_OK) {
      camera.position.set(PIN_CAM[0], PIN_CAM[1], PIN_CAM[2]);
      camera.lookAt(PIN_CAM[3], PIN_CAM[4], PIN_CAM[5]);
      if (PIN_CAM[6] > 0) camera.fov = PIN_CAM[6];
    }
    camera.updateProjectionMatrix();
    if (compiled) composer.render();
  }

  function project(x, y, z) {
    const p = V(x, y, z).project(camera);
    return { x: (p.x * 0.5 + 0.5) * window.innerWidth, y: (-p.y * 0.5 + 0.5) * window.innerHeight, on: p.z < 1 };
  }

  // 처음 셰이더(골퍼·캐디·나무·지형)는 비동기로 컴파일하고 끝난 뒤부터 그립니다. 첫 그림에서 메인 스레드가 몇 초씩 멈춰 방 코드 연결이 늦어지지 않게
  let compiled = false;
  renderer.compileAsync(scene, camera).catch(() => {}).finally(() => { compiled = true; });
  return { frame, setGolfer, address, pose, resetSwing, setAim, setTrail, setMarkers, project, getPhi: () => phi, pinY };
}
