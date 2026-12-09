// 1인칭 사수: 공통 사람 키트(mid 단계, 기본값) 몸이 활 좌표(bow space) 안에서 활을 잡고 시위를 당깁니다.
// 카메라(눈)는 활 그립에서 1.14m 뒤에 있어 실제 팔 길이(0.65m)로는 닿지 않습니다. 그래서 몸은 화면 아래(시야 밖)에 두고,
// 왼팔은 그립 표시에, 오른팔은 시위 표시에 IK 로 붙입니다. 1인칭에서는 머리 뼈를 접어 숨기고, 화면에는 두 팔과 손만 보입니다.
// 활 좌표: 그립 중앙이 원점, +Y 위, -Z 과녁 쪽, +Z 사수 쪽, +X 오른쪽(models.js 와 같음).
import * as THREE from 'three';
import { makeHuman } from '/common/human.js';

const V3 = THREE.Vector3;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// 시위 거는 손(지중해식): 검지는 화살 위, 중지·약지는 아래. 첫마디는 덜, 둘째·끝마디를 굽혀 갈고리로 겁니다.
// 소지와 엄지는 손바닥 쪽으로 말아 넣습니다.
const HOOK = { f: [[18, 72, 52], [16, 76, 54], [20, 78, 52], [62, 96, 60]], spread: 0.05, thumb: [44, 34, 46, 30] };
// 활 잡은 손: 쥐기보다 느슨하게(손바닥으로 밀고 손가락은 리저 앞면을 가로질러 오른쪽 모서리를 감음).
// 둘째·끝마디를 많이 굽히면 손끝이 리저 뒷면(사수 쪽, z +0.024)을 뚫고 나와 조각처럼 보입니다.
// 그래서 마디를 펴서 손끝이 리저 오른쪽 옆면(x 0.05~0.07, z -0.01~+0.01) 밖에 걸치게 합니다(실측).
const BOWHAND = { f: [[40, 40, 20], [44, 42, 22], [48, 44, 24], [52, 46, 26]], spread: 0.12, thumb: [26, 28, 36, 26] };
// 밖에서 볼 때(bowdbg)는 팔이 다르게 풀려 손가락이 그립 위를 감아 보이므로, 예전처럼 더 굽힌 모양을 씁니다.
const BOWHAND_OUT = { f: [[48, 62, 58], [52, 66, 60], [56, 70, 62], [60, 74, 64]], spread: 0.12, thumb: [26, 28, 36, 26] };

// 쇄골·팔 뿌리 자리(활 좌표). 몸은 이 두 점에서 거꾸로 정합니다.
const SHOULDER_L = new V3(-0.25, -0.36, 0.5);
const SHOULDER_R_DIR = new V3(0.87, 0, 0.49).normalize(); // 왼어깨 → 오른어깨

function basis(y, z) {
  const Y = y.clone().normalize();
  const Z = z.clone().addScaledVector(Y, -z.dot(Y)).normalize();
  const X = new V3().crossVectors(Y, Z);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
}

// 가죽 결 텍스처(암가드·탭): 잔 무늬 + 바느질 줄
let LEATHER_TEX = null;
function leatherTex() {
  if (LEATHER_TEX) return LEATHER_TEX;
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 256;
  const g = cv.getContext('2d');
  g.fillStyle = '#5a3a26';
  g.fillRect(0, 0, 256, 256);
  let s = 11;
  const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 0; i < 2600; i++) {
    const l = 30 + r() * 40;
    g.fillStyle = `rgba(${l + 40},${l + 18},${l},${0.08 + r() * 0.1})`;
    g.fillRect(r() * 256, r() * 256, 1 + r() * 3, 1 + r() * 2);
  }
  // 가장자리 바느질(밝은 실)
  g.strokeStyle = 'rgba(236,214,170,0.9)';
  g.lineWidth = 3;
  g.setLineDash([9, 7]);
  g.strokeRect(12, 12, 232, 232);
  g.setLineDash([]);
  // 가장자리 어둡게(눌린 테두리)
  const grd = g.createLinearGradient(0, 0, 0, 256);
  grd.addColorStop(0, 'rgba(0,0,0,0.35)'); grd.addColorStop(0.06, 'rgba(0,0,0,0)');
  grd.addColorStop(0.94, 'rgba(0,0,0,0)'); grd.addColorStop(1, 'rgba(0,0,0,0.35)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  LEATHER_TEX = t;
  return t;
}

// 암가드: 팔뚝 안쪽을 감싸는 휜 가죽판(두께 있음) + 고무 끈 두 줄 + 끈 고리
function makeArmGuard(len, r0, r1) {
  const g = new THREE.Group();
  const leather = new THREE.MeshPhysicalMaterial({ map: leatherTex(), roughness: 0.62, metalness: 0, clearcoat: 0.25, clearcoatRoughness: 0.5 });
  const edge = new THREE.MeshStandardMaterial({ color: '#2b1a10', roughness: 0.7 });
  const strapM = new THREE.MeshStandardMaterial({ color: '#15171b', roughness: 0.8 });
  const metal = new THREE.MeshStandardMaterial({ color: '#c9ccd2', metalness: 1, roughness: 0.3 });
  const arc = Math.PI * 0.95;
  // 바깥면 + 안쪽면 + 두 옆 모서리를 한 기하로(가장자리가 두꺼워 보이게)
  const outer = new THREE.CylinderGeometry(r1 + 0.004, r0 + 0.004, len, 28, 6, true, -arc / 2, arc);
  const inner = new THREE.CylinderGeometry(r1, r0, len, 28, 1, true, -arc / 2, arc);
  inner.scale(-1, 1, 1); // 안쪽을 보게 뒤집기
  g.add(new THREE.Mesh(outer, leather), new THREE.Mesh(inner, edge));
  // 둥근 테두리(위·아래 끝 + 옆 끝): 얇은 원환 조각
  for (const [y, r] of [[len / 2, r1 + 0.002], [-len / 2, r0 + 0.002]]) {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(r, 0.0028, 6, 28, arc), edge);
    rim.rotation.x = Math.PI / 2;
    rim.rotation.z = -Math.PI / 2 - arc / 2;
    rim.position.y = y;
    g.add(rim);
  }
  for (const sgn of [-1, 1]) {
    const a = sgn * arc / 2;
    const side = new THREE.Mesh(new THREE.CylinderGeometry(0.0028, 0.0028, len, 6), edge);
    const rr = (r0 + r1) / 2 + 0.002;
    side.position.set(Math.sin(a) * rr, 0, Math.cos(a) * rr);
    g.add(side);
  }
  // 끈: 판 위를 가로지르는 고무 띠 두 줄(판보다 살짝 도드라짐) + 판 가장자리의 버클
  for (const y of [len * 0.28, -len * 0.3]) {
    const rr = r0 + (r1 - r0) * (0.5 + y / len) + 0.0062;
    const strap = new THREE.Mesh(new THREE.CylinderGeometry(rr, rr, 0.016, 32, 1, true, -arc / 2 - 0.05, arc + 0.1), strapM);
    strap.position.y = y;
    g.add(strap);
    for (const sgn of [-1, 1]) {
      const a = sgn * (arc / 2 + 0.02);
      const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.02, 0.012), metal);
      buckle.position.set(Math.sin(a) * (rr + 0.001), y, Math.cos(a) * (rr + 0.001));
      buckle.rotation.y = a;
      g.add(buckle);
    }
  }
  // 가운데 로고 판(얇게 눌린 무늬): 원 하나
  const logo = new THREE.Mesh(new THREE.CircleGeometry(0.014, 24), new THREE.MeshStandardMaterial({ color: '#c7a24a', metalness: 0.9, roughness: 0.35 }));
  const rm = (r0 + r1) / 2 + 0.0045;
  logo.position.set(0, 0.01, rm);
  g.add(logo);
  g.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  return g;
}

// 손가락 탭: 손가락 안쪽을 덮는 가죽판 + 검지·중지 사이 홈 + 금속 받침판
function makeTab() {
  const g = new THREE.Group();
  const leather = new THREE.MeshPhysicalMaterial({ map: leatherTex(), color: '#3a2a20', roughness: 0.7, clearcoat: 0.2 });
  const plateM = new THREE.MeshStandardMaterial({ color: '#b9bec7', metalness: 1, roughness: 0.28 });
  const sh = new THREE.Shape();
  sh.moveTo(-0.028, 0);
  sh.lineTo(0.028, 0);
  sh.quadraticCurveTo(0.034, 0.03, 0.03, 0.06);
  sh.quadraticCurveTo(0.012, 0.074, 0.002, 0.062);
  sh.lineTo(-0.002, 0.062);
  sh.quadraticCurveTo(-0.014, 0.074, -0.03, 0.06);
  sh.quadraticCurveTo(-0.034, 0.03, -0.028, 0);
  const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.003, bevelEnabled: true, bevelSize: 0.0012, bevelThickness: 0.0012, bevelSegments: 2, curveSegments: 10 });
  g.add(new THREE.Mesh(geo, leather));
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.02, 0.004), plateM);
  plate.position.set(0, 0.01, -0.003);
  g.add(plate);
  for (const x of [-0.016, 0.016]) {
    const screw = new THREE.Mesh(new THREE.CylinderGeometry(0.0026, 0.0026, 0.002, 10), plateM);
    screw.rotation.x = Math.PI / 2;
    screw.position.set(x, 0.01, -0.0055);
    g.add(screw);
  }
  return g;
}

const LOOK = {
  build: { age: 'adult', height: 1.78, bodyType: 'athletic' },
  skin: '#d9a47f',
  hair: { style: 'short', color: '#2b1d14' },
  face: { expression: 'focused' },
  outfit: { top: { type: 'polo', color: '#1d2a44' }, bottom: { type: 'trousers', color: '#e8e6df' }, shoes: 'sneakers', accent: '#d2412b' },
  shadowBlob: false,
  pose: 'idle'
};
const Y_AX = new V3(0, 1, 0);
// 몸 하나를 활 좌표에 세움: 팔 뿌리(armL 또는 armR) 한 점과 몸 +X(왼쪽)가 향할 방향으로 뿌리 자리를 거꾸로 구합니다.
function placeBody(h, boneName, at, leftDir) {
  const lat = leftDir.clone().setY(0).normalize();
  const yaw = Math.atan2(-lat.z, lat.x);
  h.root.rotation.set(0, yaw, 0);
  h.root.position.copy(at).sub(h.rig.BIND[boneName].clone().applyAxisAngle(Y_AX, yaw));
  return yaw;
}

// 1인칭 배치(활 좌표). A 는 활 팔(왼팔)만, B 는 당기는 팔(오른팔)만 화면에 들어옵니다. 몸통·머리·다른 팔은 시야 아래·옆 밖.
const FP_A = { bone: 'armL', at: new V3(-0.25, -0.36, 0.5), left: new V3(-0.87, 0, -0.49) };
const FP_B = { bone: 'armR', at: new V3(0.3, -0.24, 0.8), left: new V3(1, 0, 0.3) };
// 밖에서 볼 때(bowdbg) 배치: 왼어깨를 과녁 쪽으로 돌려 옆으로 서고, 만궁에서 시위가 턱 앞에 오도록 목(머리 뼈 뿌리)을 노크 옆에 둡니다.
const GUARD_OUT_SPIN = Math.PI / 2;
const OUT_A = { bone: 'head', at: new V3(-0.1, 0.03, 0.86), left: new V3(0.06, 0, -1) };
// B 의 어깨는 손을 따라 움직입니다: 손에서 오른쪽 뒤 아래(팔꿈치가 화면 오른쪽 밖으로 빠지고 팔뚝이 카메라 쪽으로 줄어 보이게)
const B_SHOULDER_FROM_HAND = new V3(0.27, -0.34, 0.42);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export function makeArcher(bowRoot) {
  const A = makeHuman({ ...LOOK, seed: 41 });
  const Bd = makeHuman({ ...LOOK, seed: 41 });
  for (const h of [A, Bd]) {
    h.skin.castShadow = false;
    h.skin.receiveShadow = false;
    bowRoot.add(h.root);
  }
  A.root.name = 'archer';
  Bd.root.name = 'archer-draw-arm';
  let yawA = placeBody(A, FP_A.bone, FP_A.at, FP_A.left);
  const yawB = placeBody(Bd, FP_B.bone, FP_B.at, FP_B.left);
  const toRoot = (v, yaw) => v.clone().normalize().applyAxisAngle(Y_AX, -yaw);

  // 그립 표시(왼손): 막대 = 그립 세로(엄지 위), 손등은 바깥 왼쪽·조금 앞. 손가락은 팔뚝을 이어 앞 오른쪽으로 감깁니다.
  const gripMark = new THREE.Object3D();
  gripMark.position.set(-0.002, -0.086, 0.019);
  gripMark.quaternion.copy(basis(new V3(0, 1, 0.05), new V3(-0.89, 0, -0.45)));
  bowRoot.add(gripMark);
  // 시위 표시(오른손): 막대 = 시위(검지 위), 손등은 오른쪽. 손가락은 앞 왼쪽으로 뻗어 시위에 걸립니다.
  const hookMark = new THREE.Object3D();
  hookMark.quaternion.copy(basis(new V3(0, 1, 0), new V3(0.9, 0, -0.4)));
  bowRoot.add(hookMark);
  // 키트의 grip 소켓은 손바닥 안 막대 자리라, 표시를 노크에 그대로 두면 시위가 손바닥을 지나갑니다.
  // 손을 이만큼(활 좌표, 크기 1 기준) 옮겨 시위가 중지 둘째·끝마디 사이 갈고리에 걸리고 검지는 화살 위에 오게 합니다(실측).
  const HOOK_SHIFT = new V3(0.0227, -0.03, 0.048);
  const _o = new V3();

  A.hand('L', BOWHAND);
  A.lookAt(new V3(0, 0, -40));
  A.ik('armL', gripMark, toRoot(new V3(-1, -0.6, 0.2), yawA));
  Bd.hand('R', HOOK);
  Bd.hand('L', 'relaxed');
  const poleB = toRoot(new V3(0.75, 0.1, 0.65), yawB);
  Bd.ik('armR', hookMark, poleB);
  // B 는 오른팔만 씁니다. 머리·왼팔·다리는 뼈째 접어 둡니다(시야 밖이지만 혹시 걸리지 않게).
  for (const n of ['head', 'clavL', 'thighL', 'thighR']) Bd.bones[n].scale.setScalar(1e-4);
  // 암가드: 왼 팔뚝(foreL 뼈) 안쪽
  const BIND = A.rig.BIND;
  const foreDir = new V3().subVectors(BIND.handL, BIND.foreL);
  const foreLen = foreDir.length();
  foreDir.normalize();
  const guard = makeArmGuard(foreLen * 0.6, 0.028, 0.036);
  guard.position.copy(foreDir).multiplyScalar(foreLen * 0.56);
  guard.quaternion.setFromUnitVectors(new V3(0, 1, 0), foreDir.clone().negate());
  const guardSpin = new THREE.Group();
  guardSpin.add(guard);
  A.bones.foreL.add(guardSpin);
  // 판의 가운데를 팔뚝 안쪽(바인드에서 몸 앞쪽)으로 돌림
  guard.rotateY(Math.PI * 0.42);

  // 손가락 탭: 오른손 중지 첫마디 안쪽(바인드에서 손바닥은 +X)에 붙여 손가락과 같이 굽습니다
  const tabFor = (h) => {
    const t = makeTab();
    const B2 = h.rig.BIND;
    const fd = new V3().subVectors(B2.middle2R, B2.middle1R);
    const L = fd.length();
    fd.normalize();
    t.position.copy(fd).multiplyScalar(L * 0.1).add(new V3(0.0105, 0, 0));
    // 탭 판: 판의 +Y = 손가락 방향, 판의 +Z(바깥면) = 손바닥 쪽(+X)
    t.quaternion.copy(basis(fd, new V3(1, 0, 0)));
    t.scale.set(1, 0.8, 1);
    h.bones.middle1R.add(t);
    return t;
  };
  tabFor(Bd);
  tabFor(A);

  let fp = null;
  let drawHand = true;
  // 1인칭: A 는 머리를 뼈째 접고(머리카락 포함) 오른팔을 내려 둡니다. 당기는 팔은 B 가 맡습니다.
  // 밖에서 볼 때(bowdbg): A 가 머리를 펴고 두 손을 다 쓰며, B 는 숨깁니다.
  function setFirstPerson(on) {
    if (fp === on) return;
    fp = on;
    // 1인칭: 머리·오른팔·다리를 접습니다(오른팔은 B 가 맡음)
    for (const n of ['head', 'clavR', 'thighL', 'thighR']) A.bones[n].scale.setScalar(on ? 1e-4 : 1);
    Bd.root.visible = on;
    const P = on ? FP_A : OUT_A;
    yawA = placeBody(A, P.bone, P.at, P.left);
    A.ik('armL', gripMark, toRoot(new V3(-1, -0.6, 0.2), yawA));
    A.ik('armR', on ? null : hookMark, on ? null : toRoot(new V3(0.35, 0.1, 1), yawA));
    // 옆에서 선 자세는 팔뚝이 덜 비틀려서, 암가드를 팔뚝 축으로 돌려 시위 쪽(안쪽)에 오게 맞춥니다
    guardSpin.quaternion.setFromAxisAngle(foreDir, on ? 0 : GUARD_OUT_SPIN);
    A.hand('R', on ? 'relaxed' : HOOK);
    A.hand('L', on ? BOWHAND : BOWHAND_OUT);
  }
  setFirstPerson(true);

  // 매 프레임: 시위 자리(노크)·당김에 맞춰 오른손 표시를 옮기고 자세를 풉니다.
  const _s = new V3();
  function update(dt, nock, draw, showHand) {
    // 가까이 올수록 조금 작게(1인칭 화면에서 손이 화면을 덮지 않게 하는 뷰모델 보정)
    // 대기 자세에서도 0.88 로 시작해 팔뚝이 화면에서 가장 큰 물건이 되지 않게 합니다
    const k = fp ? 0.88 - 0.24 * smooth(0.15, 0.85, draw) : 1;
    // 손은 당기는 내내 노크에 걸려 있습니다(만궁에서 시위를 놓은 것처럼 보이지 않게). 옮김도 손 크기만큼 줄입니다.
    hookMark.position.copy(nock).addScaledVector(HOOK_SHIFT, k);
    // 1인칭 만궁 직전(노크가 화면 아래로 빠진 뒤)에는 손을 시위 서빙(노크 위아래 4.5cm 검은 감개)을 따라 조금 올려,
    // 화면에 남은 시위·깃 옆에 손이 계속 보이게 합니다. 손가락 갈고리는 그대로 서빙 위에 걸려 있습니다.
    if (fp) hookMark.position.y += 0.04 * k * smooth(0.95, 1, draw);
    if (fp) {
      Bd.root.scale.setScalar(k);
      _s.copy(B_SHOULDER_FROM_HAND).multiplyScalar(k).add(hookMark.position);
      Bd.root.position.copy(_s).sub(BIND.armR.clone().multiplyScalar(k).applyAxisAngle(Y_AX, yawB));
    }
    if (showHand !== drawHand) {
      drawHand = showHand;
      Bd.ik('armR', showHand ? hookMark : null, showHand ? poleB : null);
      Bd.hand('R', showHand ? HOOK : 'relaxed');
    }
    A.update(dt);
    if (Bd.root.visible) Bd.update(dt);
  }
  return { human: A, drawArm: Bd, root: A.root, update, setFirstPerson, gripMark, hookMark, get firstPerson() { return fp; } };
}
