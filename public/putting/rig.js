// 퍼터 모델과 퍼팅 자세. 퍼터는 어깨를 축으로 한 진자처럼 흔들고(게임 박자 그대로),
// 사람은 공통 키트(/common/human.js)의 hero 단계를 써서 두 손이 매 프레임 퍼터 그립을 따라가게 합니다.
import * as THREE from 'three';
import { makeHuman } from '/common/human.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const Y = V(0, 1, 0);
const RD = Math.PI / 180;
export const BALL_R = 0.02135;

// ---------- 퍼터 ----------
// 헤드 좌표: X = 토(앞 끝), Y = 위, Z = 뒤(페이스 반대쪽). 페이스 가운데 바닥이 원점.
const DIR_H = V(-0.342, 0.94, -0.06).normalize(); // 헤드에서 그립 쪽(라이각 70°, 손이 살짝 앞)
const NECK = [V(-0.035, 0.019, 0.0045), V(-0.035, 0.033, 0.0045), V(-0.039, 0.041, 0.0), V(-0.046, 0.043, -0.004)];
const HOSEL_TOP = NECK[3].clone().addScaledVector(DIR_H, 0.016);
const SHAFT_LEN = 0.862;
export const GRIP_TOP = HOSEL_TOP.clone().addScaledVector(DIR_H, SHAFT_LEN);
export const HAND_L = GRIP_TOP.clone().addScaledVector(DIR_H, -0.035);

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

function roundRect(s, x, y, w, h, r) {
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

// 위에서 본 모양(x, z)을 높이 h 만큼 세웁니다. 모양 좌표의 y 는 -z 로 넣습니다.
function upExtrude(shape, h, bevel = 0.0014) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: h - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: 3, curveSegments: 14 });
  g.translate(0, 0, bevel);
  g.rotateX(-Math.PI / 2);
  return g;
}

const gripTexCache = new Map();
function gripTexture(color) {
  if (gripTexCache.has(color)) return gripTexCache.get(color);
  const t = canvasTex(512, 128, (g, w, h) => {
    g.fillStyle = '#17191d';
    g.fillRect(0, 0, w, h);
    // 미끄럼 방지 무늬(가는 사선)
    g.strokeStyle = 'rgba(255,255,255,0.06)';
    g.lineWidth = 2;
    for (let x = -h; x < w + h; x += 7) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x + h * 0.7, h);
      g.stroke();
    }
    // 플레이어 색 띠(그립 위아래)
    g.fillStyle = color;
    g.fillRect(0, h * 0.06, w, h * 0.06);
    g.fillRect(0, h * 0.86, w, h * 0.05);
    // 앞면 글자
    g.save();
    g.translate(w * 0.25, h * 0.5);
    g.rotate(-Math.PI / 2);
    g.fillStyle = '#f2f2ee';
    g.font = '900 30px "Pretendard Variable", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('PUTT', 0, 0);
    g.restore();
  });
  t.wrapS = THREE.RepeatWrapping;
  gripTexCache.set(color, t);
  return t;
}

let millTexC = null;
const millTex = () => millTexC || (millTexC = canvasTex(256, 64, (g, w, h) => {
  g.fillStyle = '#9aa0a8';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(40,44,52,0.55)';
  g.lineWidth = 1;
  for (let r = 6; r < 360; r += 5) {
    g.beginPath();
    g.arc(w / 2, h * 2.6, r, 0, Math.PI * 2);
    g.stroke();
  }
}));

// 헤드 결: 토~힐 방향 헤어라인(거칠기 지도). 빛을 받으면 결 방향으로 반사가 번집니다.
let brushTexC = null;
const brushTex = () => brushTexC || (brushTexC = (() => {
  const t = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#8a8a8a';
    g.fillRect(0, 0, w, h);
    let k = 11;
    const r = () => ((k = (k * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 900; i++) {
      const v = Math.floor(115 + r() * 60);
      g.fillStyle = `rgba(${v},${v},${v},0.4)`;
      g.fillRect(r() * w - 40, r() * h, 40 + r() * 160, 1);
    }
  }, false);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(9, 9);
  return t;
})());
// 플랜지 윗면 각인: 플레이어 색 테두리 정렬 홈과 PCG 글자(검게 파고 색을 채운 모양)
const topTexCache = new Map();
function topDecal(color) {
  if (topTexCache.has(color)) return topTexCache.get(color);
  const t = canvasTex(512, 160, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.font = '400 54px Anton, Impact, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const [x, txt] of [[w * 0.24, 'PCG'], [w * 0.76, '350']]) {
      g.fillStyle = 'rgba(20,22,26,0.9)';
      g.fillText(txt, x + 1.5, h * 0.52 + 1.5);
      g.fillStyle = txt === 'PCG' ? color : '#e9ebee';
      g.fillText(txt, x, h * 0.52);
    }
  });
  topTexCache.set(color, t);
  return t;
}

export function makePutter(color) {
  const g = new THREE.Group();
  // 옆면은 거의 땅(초록)만 비춥니다. 금속성이 높으면 옆면이 땅색을 먹어 어둡고 초록빛이 되므로
  // 금속성을 낮추고 기본색을 밝게 해서, 반사보다 해·하늘빛을 받은 밝은 강철 색이 보이게 합니다.
  const steel = new THREE.MeshPhysicalMaterial({ color: '#dfe3e8', metalness: 0.62, roughness: 0.34, roughnessMap: brushTex(), clearcoat: 0.3, clearcoatRoughness: 0.4, envMapIntensity: 1.0 });
  const dark = new THREE.MeshStandardMaterial({ color: '#2a2d33', metalness: 0.7, roughness: 0.45 });
  const chrome = new THREE.MeshStandardMaterial({ color: '#e3e6ea', metalness: 1, roughness: 0.14 });
  const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.1 });
  const white = new THREE.MeshStandardMaterial({ color: '#f4f4f0', roughness: 0.4 });
  const add = (geo, mat, cast = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = cast;
    g.add(m);
    return m;
  };

  // 페이스 판(앞 벽): 토~힐 104mm, 높이 21mm, 두께 9mm
  add(upExtrude(roundRect(new THREE.Shape(), -0.052, -0.009, 0.104, 0.009, 0.0035), 0.021), steel);
  // 뒤쪽 플랜지(바닥판): 뒤 가장자리가 살짝 둥근 모양
  {
    const s = new THREE.Shape();
    s.moveTo(-0.05, -0.006);
    s.lineTo(0.05, -0.006);
    s.lineTo(0.05, -0.024);
    s.quadraticCurveTo(0.049, -0.031, 0.042, -0.031);
    s.bezierCurveTo(0.02, -0.034, -0.02, -0.034, -0.042, -0.031);
    s.quadraticCurveTo(-0.049, -0.031, -0.05, -0.024);
    s.closePath();
    add(upExtrude(s, 0.0095), steel);
  }
  // 힐·토 무게추(가운데가 파인 캐비티를 만듭니다)
  for (const sx of [-1, 1]) {
    const s = roundRect(new THREE.Shape(), sx < 0 ? -0.0525 : 0.0395, -0.029, 0.013, 0.025, 0.004);
    add(upExtrude(s, 0.0195), steel);
  }
  // 무게추 뒷면 나사(텅스텐 플러그: 어두운 원판 + 육각 홈)
  {
    const plug = new THREE.MeshStandardMaterial({ color: '#3a3e45', metalness: 0.9, roughness: 0.3 });
    const hexMat = new THREE.MeshStandardMaterial({ color: '#0e0f12', metalness: 0.5, roughness: 0.6 });
    for (const sx of [-1, 1]) {
      const x = sx < 0 ? -0.046 : 0.046;
      const d = add(new THREE.CylinderGeometry(0.0046, 0.0046, 0.0012, 20).rotateX(Math.PI / 2), plug, false);
      d.position.set(x, 0.0098, 0.0294);
      const hx = add(new THREE.CylinderGeometry(0.0019, 0.0019, 0.0006, 6).rotateX(Math.PI / 2), hexMat, false);
      hx.position.set(x, 0.0098, 0.0302);
    }
  }
  // 플랜지 윗면 각인(글자)
  {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.022).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: topDecal(color), transparent: true, metalness: 0.4, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 }));
    m.position.set(0, 0.00962, 0.0215);
    g.add(m);
  }
  // 캐비티 안쪽 색 띠(플레이어 색)
  {
    const m = add(new THREE.BoxGeometry(0.074, 0.008, 0.0012), paint, false);
    m.position.set(0, 0.0135, 0.0096);
  }
  // 정렬선: 플랜지 위 흰 선과 윗면 점
  {
    const line = add(new THREE.BoxGeometry(0.0016, 0.0006, 0.019), white, false);
    line.position.set(0, 0.0098, 0.02);
    const dot = add(new THREE.CylinderGeometry(0.0013, 0.0013, 0.0006, 12), white, false);
    dot.position.set(0, 0.0212, 0.0045);
  }
  // 페이스 밀링(가는 원호 무늬)
  {
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.096, 0.017), new THREE.MeshStandardMaterial({ map: millTex(), metalness: 0.6, roughness: 0.48, envMapIntensity: 1.4 }));
    face.position.set(0, 0.0105, -0.0002);
    face.rotation.y = Math.PI;
    g.add(face);
  }
  // 플러머 넥: 세로 기둥 → 꺾임 → 샤프트로
  {
    const curve = new THREE.CatmullRomCurve3([...NECK, HOSEL_TOP], false, 'catmullrom', 0.2);
    add(new THREE.TubeGeometry(curve, 24, 0.0043, 12, false), steel);
    const cap = add(new THREE.SphereGeometry(0.0043, 12, 8), steel);
    cap.position.copy(NECK[0]);
  }
  const along = (mesh, from, len) => {
    mesh.quaternion.setFromUnitVectors(Y, DIR_H);
    mesh.position.copy(from).addScaledVector(DIR_H, len / 2);
    return mesh;
  };
  // 페룰과 샤프트
  along(add(new THREE.CylinderGeometry(0.0052, 0.0047, 0.014, 14), dark), HOSEL_TOP, 0.014);
  const shaftLen = SHAFT_LEN - 0.26;
  const shaftStart = HOSEL_TOP.clone().addScaledVector(DIR_H, 0.012);
  along(add(new THREE.CylinderGeometry(0.0058, 0.0044, shaftLen - 0.012, 14), chrome), shaftStart, shaftLen - 0.012);
  // 샤프트 단(스텝) 두 개
  for (const k of [0.32, 0.46]) {
    const ring = add(new THREE.TorusGeometry(0.0052, 0.0006, 6, 16), chrome, false);
    ring.quaternion.setFromUnitVectors(V(0, 0, 1), DIR_H);
    ring.position.copy(HOSEL_TOP).addScaledVector(DIR_H, k);
  }
  // 그립: 아래가 가늘고 위가 굵은 회전체, 앞쪽을 납작하게 눌러 퍼터 그립 모양으로
  {
    const prof = [];
    const L = 0.262;
    for (let k = 0; k <= 16; k++) {
      const t = k / 16;
      prof.push(new THREE.Vector2(0.0098 + 0.0052 * Math.pow(t, 0.85), t * L));
    }
    prof.push(new THREE.Vector2(0.0145, L + 0.002), new THREE.Vector2(0.011, L + 0.006), new THREE.Vector2(0, L + 0.007));
    const geo = new THREE.LatheGeometry(prof, 28);
    geo.scale(1, 1, 0.84);
    const grip = add(geo, new THREE.MeshStandardMaterial({ map: gripTexture(color), roughness: 0.82 }));
    grip.quaternion.setFromUnitVectors(Y, DIR_H);
    grip.position.copy(GRIP_TOP).addScaledVector(DIR_H, -L - 0.004);
    // 그립 끝 캡(플레이어 색)
    const cap = add(new THREE.CylinderGeometry(0.0108, 0.0108, 0.0016, 20), paint, false);
    cap.quaternion.setFromUnitVectors(Y, DIR_H);
    cap.position.copy(GRIP_TOP).addScaledVector(DIR_H, 0.0035);
  }
  return g;
}

// ---------- 퍼팅하는 골퍼 ----------
// 몸 좌표: +x 목표, +y 위, +z 공 쪽. root 의 원점이 공 밑 땅입니다.
// 퍼터 진자(pivot → twist → putter)가 주인이고 사람은 따라갑니다:
//  - 키트에는 상체 숙임을 넘길 길이 없어서, 사람 root 를 엉덩이 축으로 앞으로 기울이고(ADDR.tilt)
//    두 발은 다리 IK 로 땅에 고정, 발바닥은 풀이 뒤에 다시 땅과 평행하게 돌립니다.
//  - 어깨 흔들기(시소)는 풀이 뒤 가슴 뼈를 척추 축으로 돌려 만듭니다. 그래서 손 IK 목표와 시선 목표는
//    그만큼 거꾸로 돌린 대리 점(proxy)으로 주고, 돌린 뒤 손이 그립 위에 정확히 오게 합니다.
export const ADDR = {
  tilt: 32, // 사람 root 앞숙임(도). 키트 idle 의 가슴 3°·골반 6° 가 더해집니다
  side: 10, // 뒤쪽(오른쪽)으로 기울임(도): 오른손이 왼손 아래에 있어 오른 어깨가 낮습니다
  footX: 0.155, // 발목 좌우(몸 좌표 x, 목표 쪽 +)
  footZ: -0.09, // 발목 앞뒤(몸 좌표 z). 아래 fitStance 가 어깨를 진자 축에 맞추며 다시 정합니다
  leadYaw: 10, // 앞발(목표 쪽) 바깥으로
  trailYaw: -5,
  rock: 0.86, // 진자 각 대비 어깨 돌림
  shoulderUp: 0.08, // 어깨 가운데를 진자 축보다 이만큼 위에. 낮을수록 무릎이 굽고(정강이가 앞으로 8~13°) 팔꿈치도 굽습니다
  shoulderBack: 0.06,
  gripL: 0.045, // 그립 끝에서 왼손 가운데까지(m)
  gripGap: 0.094, // 왼손 가운데 → 오른손 가운데
  roll: 20.9, // 손을 샤프트 축으로 돌림(도). 키트 손은 엄지 뿌리가 손등 쪽에 있어, 돌리지 않으면 엄지가 그립 옆으로 빗겨 놓입니다
  // 손을 그립에 비스듬히 쥠(도): 퍼팅 그립처럼 샤프트가 손바닥 쪽으로 눕게 해서 엄지 뿌리를 그립에 가깝게 합니다.
  // roll 만으로는 엄지와 그립 축 사이 거리가 바뀌지 않아(축으로 돌리기 때문) 엄지가 그립 위에 떠 있었습니다.
  pitch: 7.8, // 자리 표시 x 축(그립 윗면 쪽)으로
  cant: 13.5, // 자리 표시 z 축(손등)으로, 좌우 반대
  // 손을 자리 표시 x 축으로 옮김(m, 좌우 반대). 오른손 자리의 그립은 왼손 자리보다 1.7mm 가늘어서
  // 오른손만 엄지 쪽으로 붙입니다(엄지·손바닥과 그립 겉면 사이 틈을 왼손과 맞춤)
  slide: { L: 0, R: -0.0035 }
};
// 퍼팅 그립 손 모양: 손가락은 키트 grip 그대로, 엄지만 샤프트 윗면을 따라 아래로 눕힙니다
// (키트 grip 은 방망이처럼 엄지가 막대를 감아 옆으로 튀어나옵니다). thumb: [맞섬, 굽힘1, 굽힘2, 굽힘3]
// 엄지 값과 ADDR.roll·pitch·cant·slide 는 엄지 스킨 꼭짓점과 그립 겉면 사이 틈으로 node 에서 함께 훑어 골랐습니다.
// 그립 반지름은 손 자리에서 1.1~1.42cm(오른손 쪽이 가늘고 아래로 갈수록 가늚)이고,
// 지금 값에서 엄지 가운데 마디는 겉면에서 2.4~3.8mm, 끝마디는 -0.3~0.8mm(닿음) 떨어져 윗면을 따라 아래를 봅니다
// (네 플레이어 색, 진자 -0.25~0.2 에서 같음). 엄지 끝 두 마디는 뒤로 25~35° 젖혀 그립 윗면에 눕힙니다.
const PUTT_GRIP = { f: [[58, 78, 42], [62, 80, 44], [66, 84, 46], [70, 86, 48]], spread: 0.15, thumb: [47.8, -28.3, -35, -23.7] };
const SKIN = ['#e8b996', '#d9a47f', '#c08a64', '#f0c8a8', '#9c6a48'];
const HAIRC = ['#2b1d14', '#1c1410', '#3b2618', '#5a3a22', '#8a5a32'];
const PANTS = ['#2c3441', '#22262e', '#3d4a63', '#c9b48a', '#5b5f66'];
// 플레이어 색에서 씨앗을 정합니다(같은 색이면 같은 사람)
function seedOf(color) {
  let h = 7;
  for (const ch of String(color)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % 9973;
}
const _blobTex = { t: null };
function blobTexture() {
  if (_blobTex.t) return _blobTex.t;
  _blobTex.t = canvasTex(128, 128, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(0,0,0,0.55)');
    gr.addColorStop(0.5, 'rgba(0,0,0,0.28)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
  }, false);
  return _blobTex.t;
}

export function createPuttingGolfer(color) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const pivot = new THREE.Group();
  const twist = new THREE.Group();
  const putter = makePutter(color);
  pivot.add(twist);
  twist.add(putter);
  body.add(pivot);
  putter.traverse((o) => { if (o.isMesh) o.castShadow = true; });

  // 어드레스: 헤드 좌표(토, 위, 뒤) → 몸 좌표((0,0,1), (0,1,0), (-1,0,0))
  const R0 = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(0, 0, 1), Y, V(-1, 0, 0)));
  const toBody = (v) => v.clone().applyQuaternion(R0);
  // 왼손이 어깨 밑(살짝 목표 쪽)에 오도록 헤드 자리를 정합니다. 헤드 바닥은 땅(y=0)에.
  const HAND_TARGET = V(0.035, toBody(HAND_L).y, 0.165);
  const headPos = HAND_TARGET.clone().sub(toBody(HAND_L));
  headPos.y = 0;
  const ballBody = headPos.clone().add(toBody(V(0, BALL_R, -(BALL_R + 0.0012))));
  body.position.set(-ballBody.x, 0, -ballBody.z);
  const gripBody = headPos.clone().add(toBody(GRIP_TOP));
  // 진자 축: 어깨 가운데(사람 어깨를 여기에 맞춥니다)
  const P = V(0, 0.88 + 0.43 * Math.cos(0.62), -0.06 + 0.43 * Math.sin(0.62));
  const D0 = toBody(DIR_H).negate().normalize(); // 그립 → 헤드
  const A = new THREE.Vector3().crossVectors(D0, V(1, 0, 0)).normalize(); // +각이면 헤드가 목표 쪽으로
  pivot.position.copy(P);
  twist.position.copy(gripBody).sub(P);
  putter.position.copy(headPos).sub(gripBody);
  putter.quaternion.copy(R0);

  // ----- 사람(키트 hero) -----
  const seed = seedOf(color);
  const r = (k) => ((seed * (k * 2654435761)) >>> 0) % 1000 / 1000;
  const h = makeHuman({
    tier: 'hero',
    seed,
    shadowBlob: false,
    build: { age: 'adult', height: 1.74 + r(3) * 0.08, bodyType: r(4) < 0.5 ? 'athletic' : 'average' },
    skin: SKIN[Math.floor(r(5) * SKIN.length)],
    hair: { style: 'short', color: HAIRC[Math.floor(r(6) * HAIRC.length)] },
    // 집중한 얼굴. 키트 focused 그대로면 눈썹이 찡그린 얼굴로 읽히고, 수염 자국이 밝은 피부에서 턱·볼을 탁하게 해서 둘 다 줄입니다
    face: { expression: 'focused', ex: { brow: -0.3, stubble: 0.3 } },
    outfit: {
      top: { type: 'polo', color },
      bottom: { type: 'trousers', color: PANTS[Math.floor(r(7) * PANTS.length)] },
      shoes: { type: 'sneakers', color: '#f4f4f1' },
      headwear: { type: 'cap', color },
      gloves: 'L',
      accent: '#f4f4f1'
    },
    pose: 'idle'
  });
  const man = h.root;
  root.userData.human = h; // 디버그·캡처용 손잡이(콘솔에서 손 모양 등을 바꿔 볼 때)
  body.add(man);
  // 손 자리 표시: 퍼터(헤드 좌표)에 붙입니다. +Y = 그립 → 헤드(엄지가 샤프트를 따라 내려감), +Z = 손등
  // 왼손 손등은 목표 쪽(헤드 좌표 -Z), 오른손 손등은 반대쪽.
  const shaftDown = DIR_H.clone().negate();
  // s: 왼손 1, 오른손 -1(돌림 방향이 좌우 거울)
  const mkGrip = (along, backDir, s, slide) => {
    const o = new THREE.Object3D();
    o.position.copy(GRIP_TOP).addScaledVector(DIR_H, -along);
    const z = backDir.clone().addScaledVector(shaftDown, -backDir.dot(shaftDown)).normalize();
    const x = new THREE.Vector3().crossVectors(shaftDown, z);
    o.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, shaftDown, z));
    o.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(Y, s * ADDR.roll * RD));
    o.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(ADDR.pitch * RD, 0, s * ADDR.cant * RD)));
    o.position.add(V(s * slide, 0, 0).applyQuaternion(o.quaternion));
    putter.add(o);
    return o;
  };
  const gripL = mkGrip(ADDR.gripL, V(0, 0, -1), 1, ADDR.slide.L);
  const gripR = mkGrip(ADDR.gripL + ADDR.gripGap, V(0, 0, 1), -1, ADDR.slide.R);
  // 대리 점(사람 root 아래): 어깨 돌림만큼 거꾸로 돌린 손·시선 목표
  const proxL = new THREE.Object3D();
  const proxR = new THREE.Object3D();
  const proxLook = new THREE.Object3D();
  man.add(proxL, proxR, proxLook);
  // 발 고정 점(몸 좌표 땅 위)
  const footL = new THREE.Object3D();
  const footR = new THREE.Object3D();
  body.add(footL, footR);
  const footY = { L: h.rig.BIND.footL.y, R: h.rig.BIND.footR.y };
  const qTilt = new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), ADDR.side * RD).multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), ADDR.tilt * RD));
  man.quaternion.copy(qTilt);
  // 발목 점 = 땅 점 + 위로 발목 높이. 키트는 목표에 (root 틀의) 발목 높이를 더하므로 그만큼 뺀 점을 줍니다.
  const upTilt = V(0, 1, 0).applyQuaternion(qTilt);
  function setFeet(fz) {
    for (const [o, sd, x] of [[footL, 'L', ADDR.footX], [footR, 'R', -ADDR.footX]]) {
      o.position.set(x, footY[sd], fz).addScaledVector(upTilt, -footY[sd]);
    }
  }
  h.ik('legL', footL, [0.12, 0, 1]);
  h.ik('legR', footR, [-0.12, 0, 1]);
  h.ik('armL', proxL, [0.75, -0.2, -0.65]);
  h.ik('armR', proxR, [-0.75, -0.2, -0.65]);
  h.lookAt(proxLook);
  h.hand('L', PUTT_GRIP);
  h.hand('R', PUTT_GRIP);

  const B = h.bones;
  const tmpV = V();
  const tmpQ = new THREE.Quaternion();
  const tmpQ2 = new THREE.Quaternion();
  const tmpM = new THREE.Matrix4();
  const invMan = new THREE.Matrix4();
  // 가슴 뼈(돌리기 전)의 사람 root 틀 자리와 척추 축. 자세 매개변수가 고정이라 한 번 구하면 됩니다.
  const chestP = V();
  const chestAx = V(0, 1, 0);
  function readChest() {
    man.updateWorldMatrix(true, true);
    invMan.copy(man.matrixWorld).invert();
    tmpM.multiplyMatrices(invMan, B.chest.matrixWorld);
    tmpM.decompose(chestP, tmpQ, tmpV);
    chestAx.set(0, 1, 0).applyQuaternion(tmpQ).normalize();
  }
  const footQ = {
    L: new THREE.Quaternion().setFromAxisAngle(Y, ADDR.leadYaw * RD),
    R: new THREE.Quaternion().setFromAxisAngle(Y, ADDR.trailYaw * RD)
  };
  // 발바닥을 몸 좌표 땅과 평행하게(발끝은 조금 바깥으로)
  function flattenFeet() {
    body.updateMatrixWorld(true);
    body.getWorldQuaternion(tmpQ2);
    for (const sd of ['L', 'R']) {
      B['shin' + sd].getWorldQuaternion(tmpQ);
      B['foot' + sd].quaternion.copy(tmpQ.invert().multiply(tmpQ2.clone().multiply(footQ[sd])));
    }
  }
  // 대리 점: 사람 root 틀에서 가슴 축으로 -rock 만큼 돌린 자리·방향
  const qRockInv = new THREE.Quaternion();
  function toProxy(src, dst, rock) {
    qRockInv.setFromAxisAngle(chestAx, -rock);
    src.updateWorldMatrix(true, false);
    tmpM.multiplyMatrices(invMan, src.matrixWorld);
    tmpM.decompose(dst.position, dst.quaternion, tmpV);
    dst.position.sub(chestP).applyQuaternion(qRockInv).add(chestP);
    dst.quaternion.premultiply(qRockInv);
  }
  const lookW = new THREE.Object3D();
  body.add(lookW);
  const ballLocal = V(ballBody.x, BALL_R, ballBody.z);
  function solveBody(rock) {
    man.updateWorldMatrix(true, true);
    invMan.copy(man.matrixWorld).invert();
    toProxy(gripL, proxL, rock);
    toProxy(gripR, proxR, rock);
    toProxy(lookW, proxLook, rock);
    h.pose('idle', 0);
    flattenFeet();
    // 어깨 시소: 가슴 뼈를 자기 척추 축(지역 +Y)으로
    B.chest.quaternion.multiply(tmpQ.setFromAxisAngle(Y, rock));
  }
  // 어깨 가운데가 진자 축 P 에 오도록 사람을 옮깁니다(발은 땅에 둔 채 다리가 굽혀 맞춤)
  const shoulder = V();
  function fitStance() {
    setFeet(ADDR.footZ);
    man.position.set(0, 0, 0);
    for (let it = 0; it < 6; it++) {
      lookW.position.copy(ballLocal);
      solveBody(0);
      man.updateWorldMatrix(true, true);
      B.armL.getWorldPosition(shoulder);
      shoulder.add(B.armR.getWorldPosition(tmpV)).multiplyScalar(0.5);
      body.worldToLocal(shoulder);
      const d = V(0, ADDR.shoulderUp, -ADDR.shoulderBack).add(P).sub(shoulder);
      man.position.add(d);
    }
    readChest();
  }
  body.updateMatrixWorld(true);
  fitStance();

  // 발밑 그림자(몸 좌표 땅)
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.8).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
  blob.position.set(0, 0.006, ADDR.footZ + 0.12);
  blob.renderOrder = -1;
  body.add(blob);

  const qa = new THREE.Quaternion();
  const qt = new THREE.Quaternion();
  const M = new THREE.Matrix4();
  const state = { theta: 0, face: 0, head: 0, lookUp: 0 };

  // theta: 진자 각(라디안, +면 헤드가 목표 쪽), face: 페이스 열림(라디안, +면 오른쪽)
  // head: 고개 돌림(0 공 → 1 쯤 홀 쪽), lookUp: 들어 올림
  function pose(theta, face, head = 0, lookUp = 0) {
    state.theta = theta;
    state.face = face;
    state.head = head;
    state.lookUp = lookUp;
    pivot.quaternion.copy(qa.setFromAxisAngle(A, theta));
    twist.quaternion.copy(qt.setFromAxisAngle(D0, face));
    pivot.updateMatrix();
    twist.updateMatrix();
    putter.updateMatrix();
    M.copy(pivot.matrix).multiply(twist.matrix).multiply(putter.matrix);
    // 시선: 공에서 목표 쪽(+x)으로, 들면 위로
    const k = Math.min(1.2, Math.max(0, head));
    lookW.position.set(ballLocal.x + k * 3.2, ballLocal.y + lookUp * 2.4, ballLocal.z + k * 0.6);
    solveBody(theta * ADDR.rock);
  }
  pose(0, 0);

  // 헤드 페이스 가운데의 몸 좌표(공 맞는 자리 확인용)
  function headWorld(target) {
    return target.copy(V(0, 0.011, 0)).applyMatrix4(M).add(body.position);
  }

  return { root, pose, state, headWorld, pivotRadius: P.distanceTo(headPos), human: h, putter, grips: { L: gripL, R: gripR } };
}
