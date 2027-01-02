// 3D 공연장: 나무 무대·반원 단(라이저)·뒤 음향판과 파이프 오르간·붉은 막·객석 실루엣, 절차적으로 만든 단원과 악기.
// 연주를 시작하면 지휘자가 걸어 들어와 관객에게 인사하고, 카메라가 줌아웃하며 관현악단 전체가 드러납니다.
// 1~50P 가 맡은 단원은 그 사람 색 조명·바닥 고리·이름표로 표시되고, 폰 동작에 맞춰 움직입니다.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildSalon, concertProbe, finishStage } from './salon.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { bowNote, moveBow, malletGap, pianoFingering, pianoSide, noteStrength } from './motion.mjs';
import { INSTRUMENTS, patternOf, T, MAX_PLAYERS, fluteKeys, slideFor, valvesFor } from './parts.js';
const PSLOTS = Array.from({ length: MAX_PLAYERS }, (_, i) => i + 1);
import { props, glockBar } from './props.js';
import { aimRod, aimOpen, holdStick, aimStick, bowStroke, fluteGrip } from './grips.js';
import { perform, stagePortrait } from './performer.js';
import { makeHuman as spectator } from '/common/human.js';
import { makeHuman } from '/common/cast.js';

const STAGE_Y = 1.0;
const CZ = 1.05; // 지휘자 자리 z
const RISERS = [[4.9, 6.9, .28], [6.9, 8.8, .56], [8.8, 11.2, .84]];
const PODIUM_H = 0.24;
const R = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => (t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t));
const easeIO = (t) => (t < 0 ? 0 : t > 1 ? 1 : t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const rand = (() => { let s = 20251108; return () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff); })();

export function createHall(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.99;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x060407);
  scene.fog = new THREE.FogExp2(0x1c1923, 0.0125);
  scene.environment = concertProbe(renderer);
  scene.environmentIntensity = 0.75;
  const camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 200);
  camera.position.set(2.2, 5.28, 15.8);
  const camLook = new THREE.Vector3(-3.1, 2.61, -3.2);

  // ───────── 재질 ─────────
  const M = {
    woodDark: new THREE.MeshStandardMaterial({ color: 0x3a1d0c, roughness: 0.6 }),
    brass: new THREE.MeshStandardMaterial({ color: 0xd9a63c, metalness: 1, roughness: 0.26, envMapIntensity: 1.6 }),
    stand: new THREE.MeshStandardMaterial({ color: 0x0f0f12, metalness: 0.6, roughness: 0.4 }),
    velvet: new THREE.MeshStandardMaterial({ color: 0x4d0815, roughness: 0.9, side: THREE.DoubleSide }),
    carpet: new THREE.MeshStandardMaterial({ color: 0x5e0d18, roughness: 0.95 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xc89b45, metalness: 0.9, roughness: 0.35, envMapIntensity: 1.2 }),
    wall: new THREE.MeshStandardMaterial({ color: 0x2a1016, roughness: 0.85 }),
    seat: new THREE.MeshPhysicalMaterial({ color: 0x5a0e1a, roughness: 0.88, sheen: 0.6, sheenColor: new THREE.Color(0xc23a4e), sheenRoughness: 0.5 }), // 객석 벨벳
    seatWood: new THREE.MeshStandardMaterial({ color: 0x3b2112, roughness: 0.45 }),
  };

  // ───────── 무대 ─────────
  const plank = makePlankTexture();
  plank.wrapS = plank.wrapT = THREE.RepeatWrapping;
  plank.repeat.set(0.09, 0.09);
  plank.colorSpace = THREE.SRGBColorSpace;
  const stageTop = new THREE.MeshStandardMaterial({ map: plank, roughness: 0.42, metalness: 0, envMapIntensity: 0.5 });
  // 무대·단 옆면: 세로 이음매가 있는 짙은 나무 판(옆면 UV 는 미터 단위라 반복으로 판 너비를 맞춤)
  const sideTex = makePanelTexture();
  sideTex.wrapS = sideTex.wrapT = THREE.RepeatWrapping;
  sideTex.repeat.set(1 / 1.6, 1 / 1.2);
  sideTex.colorSpace = THREE.SRGBColorSpace;
  const sideBump = sideTex.userData.bump;
  sideBump.wrapS = sideBump.wrapT = THREE.RepeatWrapping;
  sideBump.repeat.copy(sideTex.repeat);
  const stageSide = new THREE.MeshStandardMaterial({ color: 0x8a6a58, map: sideTex, bumpMap: sideBump, bumpScale: 1.2, roughness: 0.55, envMapIntensity: 0.6 });
  {
    const sh = new THREE.Shape();
    sh.moveTo(-13.5, -1.6);
    sh.quadraticCurveTo(0, -3.3, 13.5, -1.6);
    sh.lineTo(13.5, 13);
    sh.lineTo(-13.5, 13);
    sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: STAGE_Y, bevelEnabled: false, curveSegments: 40 });
    g.rotateX(-Math.PI / 2);
    const stage = new THREE.Mesh(g, [stageTop, stageSide]);
    stage.receiveShadow = true;
    scene.add(stage);
    // 앞쪽 금색 띠
    const lip = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(-13.5, STAGE_Y - 0.05, 1.6), new THREE.Vector3(0, STAGE_Y - 0.05, 3.3), new THREE.Vector3(13.5, STAGE_Y - 0.05, 1.6)), 60, 0.04, 6), M.gold);
    scene.add(lip);
  }
  // 반원 단(라이저)
  const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
  const nosing = [];
  const nosingMat = new THREE.MeshPhysicalMaterial({ color: 0x6a3416, roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.2 });
  for (const [r1, r2, h] of RISERS) {
    const sh = new THREE.Shape();
    // 앞줄 양옆은 단을 끊어 그랜드 피아노와 하프가 평평한 바닥에 놓이게 합니다.
    const a0 = -80, a1 = 80;
    for (let a = a0; a <= a1; a += 4) { const x = r2 * Math.sin(a * R), y = r2 * Math.cos(a * R) - CZ; if (a === a0) sh.moveTo(x, y); else sh.lineTo(x, y); }
    for (let a = a1; a >= a0; a -= 4) sh.lineTo(r1 * Math.sin(a * R), r1 * Math.cos(a * R) - CZ);
    sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false });
    g.rotateX(-Math.PI / 2);
    g.translate(0, STAGE_Y, 0);
    const m = new THREE.Mesh(g, [stageTop, stageSide]);
    m.receiveShadow = true;
    m.castShadow = true;
    scene.add(m);
    // 단 앞 모서리 손잡이(둥근 나무 턱): 모서리가 빛을 받아 단이 또렷해집니다
    const pts = [];
    for (let a = a0; a <= a1; a += 2) pts.push(V3(r1 * Math.sin(a * R), STAGE_Y + h - 0.012, CZ - r1 * Math.cos(a * R)));
    nosing.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 120, 0.022, 8));
  }
  scene.add(new THREE.Mesh(mergeGeometries(nosing), nosingMat));
  // 지휘대
  const podium = new THREE.Group();
  {
    // 몸통: 아래 굽(받침)·둥근 윗모서리가 있는 나무 원통(옆면 UV 에 판 무늬)
    const P = PODIUM_H;
    const prof = [[0, 0.655], [0.03, 0.665], [0.045, 0.648], [0.06, 0.632], [P - 0.03, 0.622], [P - 0.012, 0.628], [P, 0.615], [P, 0]].map(([y, r]) => new THREE.Vector2(r, y));
    const base = new THREE.Mesh(new THREE.LatheGeometry(prof, 64), new THREE.MeshPhysicalMaterial({ color: 0x4a2410, roughness: 0.4, clearcoat: 0.7, clearcoatRoughness: 0.25 }));
    base.position.y = STAGE_Y;
    // 윗면 카펫(가장자리가 둥글게 말림)과 금색 띠 두 줄
    const cprof = [[0, 0], [0.592, 0], [0.602, 0.006], [0.6, 0.016], [0.585, 0.02], [0, 0.02]].map(([r, y]) => new THREE.Vector2(r, y));
    const top = new THREE.Mesh(new THREE.LatheGeometry(cprof, 64), new THREE.MeshPhysicalMaterial({ color: 0x4a0713, roughness: 0.95, sheen: 0.8, sheenColor: new THREE.Color(0xab2e4f), sheenRoughness: 0.6 }));
    top.position.y = STAGE_Y + P;
    const band1 = new THREE.Mesh(new THREE.TorusGeometry(0.626, 0.007, 6, 64), M.gold);
    band1.rotation.x = Math.PI / 2;
    band1.position.y = STAGE_Y + P - 0.045;
    const band2 = band1.clone();
    band2.position.y = STAGE_Y + 0.075;
    band2.scale.setScalar(1.018);
    const rail = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.022, 10, 48, Math.PI), M.gold);
    rail.rotation.x = Math.PI / 2;
    rail.position.y = STAGE_Y + P + 0.92;
    // 기둥: 받침 원반·가는 기둥·위 구슬, 난간 끝은 둥근 마개
    const postG = mergeGeometries([
      new THREE.CylinderGeometry(0.035, 0.042, 0.02, 16).translate(0, 0.01, 0),
      new THREE.CylinderGeometry(0.016, 0.018, 0.9, 12).translate(0, 0.46, 0),
      new THREE.SphereGeometry(0.026, 14, 10).translate(0, 0.905, 0),
    ]);
    for (const a of [0, 45, 90, 135, 180]) {
      const post = new THREE.Mesh(postG, M.gold);
      post.position.set(Math.cos(a * R) * 0.58, STAGE_Y + P, Math.sin(a * R) * 0.58);
      post.castShadow = true;
      podium.add(post);
    }
    podium.add(base, top, band1, band2, rail);
    top.receiveShadow = true;
    base.castShadow = true;
    base.receiveShadow = true;
    podium.position.set(0, 0, CZ);
    scene.add(podium);
    // 지휘 보면대
    const st = makeStand(1.25);
    st.position.set(0, STAGE_Y + PODIUM_H, CZ - 0.55);
    st.rotation.y = Math.PI;
    scene.add(st);
  }

  // ───────── 뒤 음향판·오르간 ─────────
  {
    const n = 36;
    // 둥근 모서리 판(판 사이 틈에 그늘), 무늬목 결·가로 홈은 캔버스 텍스처와 범프로
    const geo = new RoundedBoxGeometry(0.97, 8.2, 0.2, 2, 0.035);
    const vTex = makeVeneerTexture();
    vTex.colorSpace = THREE.SRGBColorSpace;
    const im = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0xffffff, map: vTex, bumpMap: vTex.userData.bump, bumpScale: 1.5, roughness: 0.62, envMapIntensity: 0.45 }), n);
    const m4 = new THREE.Matrix4();
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const a = lerp(-80, 80, i / (n - 1)) * R;
      const r = 12.6;
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a);
      m4.compose(new THREE.Vector3(r * Math.sin(a), STAGE_Y + 4.1, CZ - r * Math.cos(a)), q, new THREE.Vector3(1, 1, 1));
      im.setMatrixAt(i, m4);
      c.setHSL(0.065 + rand() * 0.02, 0.46, 0.141 + rand() * 0.045, THREE.SRGBColorSpace); // 나무 음향판(판마다 결이 조금씩 다름)
      im.setColorAt(i, c);
    }
    im.receiveShadow = true;
    scene.add(im);
    for (const y of [STAGE_Y + 0.35, STAGE_Y + 8.15, STAGE_Y + 4.4]) {
      const pts = [];
      for (let a = -80; a <= 80; a += 4) pts.push(new THREE.Vector3(12.45 * Math.sin(a * R), y, CZ - 12.45 * Math.cos(a * R)));
      scene.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 80, y > STAGE_Y + 5 ? 0.09 : 0.05, 8), M.gold));
    }
    // 아래 따뜻한 빛줄
    const strip = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 41 }, (_, i) => { const a = lerp(-80, 80, i / 40) * R; return new THREE.Vector3(12.3 * Math.sin(a), STAGE_Y + 0.12, CZ - 12.3 * Math.cos(a)); })), 80, 0.035, 6),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb066).multiplyScalar(2.2) })); // 빛 번짐 문턱보다 밝게
    scene.add(strip);
  }
  // 파이프 오르간과 무대 조명
  const salon = buildSalon(scene, CZ, M);
  // 무대 위 음향 반사판: 천장에 매달린 휜 나무판과 그 사이 작은 조명
  {
    const pg = new THREE.CylinderGeometry(9, 9, 3.1, 24, 1, true, Math.PI / 2 - 0.19, 0.38);
    pg.rotateZ(Math.PI / 2);
    pg.translate(0, -9, 0); // 아래로 볼록한 얇은 판(원통의 윗조각을 뒤집어 씀)
    const pm = new THREE.MeshStandardMaterial({ color: 0xb9753a, roughness: 0.45, side: THREE.DoubleSide, envMapIntensity: 0.5 });
    const lamp = new THREE.SphereGeometry(0.09, 10, 8), lm = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffe1b0).multiplyScalar(2.5) });
    const wire = new THREE.CylinderGeometry(0.012, 0.012, 4, 5);
    // 판 15장을 재질별로 한 메시씩 합칩니다(판·줄·전구 = 그리기 3번)
    const parts = { panel: [], wire: [], lamp: [] };
    const gm = new THREE.Matrix4(), lm4 = new THREE.Matrix4(), e = new THREE.Euler();
    for (let r = 0; r < 3; r++) for (let c = -2; c <= 2; c++) {
      e.set(-0.16 - r * 0.07, 0, -c * 0.06);
      gm.compose(new THREE.Vector3(c * 4.3, STAGE_Y + 11.6 + r * 0.9 + Math.abs(c) * 0.25, CZ - 8.5 + r * 4.4), new THREE.Quaternion().setFromEuler(e), new THREE.Vector3(1, 1, 1));
      parts.panel.push(pg.clone().applyMatrix4(lm4.makeRotationX(Math.PI).setPosition(0, 0.05, 0)).applyMatrix4(gm));
      for (const dx of [-1.35, 1.35]) parts.wire.push(wire.clone().translate(dx, 2.1, 0).applyMatrix4(gm));
      parts.lamp.push(lamp.clone().translate(0, -0.12, 0).applyMatrix4(gm));
    }
    scene.add(new THREE.Mesh(mergeGeometries(parts.panel), pm), new THREE.Mesh(mergeGeometries(parts.wire), M.stand), new THREE.Mesh(mergeGeometries(parts.lamp), lm));
  }
  // 옆벽·발코니·막
  for (const sx of [-1, 1]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(1.2, 18, 26), M.wall);
    wall.position.set(sx * 15.2, 8, -4);
    scene.add(wall);
    for (let k = 0; k < 4; k++) {
      const pil = new THREE.Mesh(new THREE.BoxGeometry(0.3, 16, 0.5), M.gold);
      pil.position.set(sx * 14.55, 8, -14 + k * 5.5);
      scene.add(pil);
    }
    for (const y of [5.4, 8.8]) {
      const bal = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 0.9, 24, 1, true, sx > 0 ? Math.PI : 0, Math.PI), M.wall);
      bal.material = M.wall;
      bal.position.set(sx * 14.6, y, 6);
      bal.scale.set(0.45, 1, 1.4);
      scene.add(bal);
      const trim = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.05, 6, 30, Math.PI), M.gold);
      trim.rotation.x = Math.PI / 2;
      trim.rotation.z = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
      trim.position.set(sx * 14.6, y + 0.45, 6);
      trim.scale.set(0.45, 1.4, 1);
      scene.add(trim);
      for (const dz of [4.6, 7.4]) {
        const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd79a).multiplyScalar(2.5) }));
        lamp.position.set(sx * 13.9, y + 0.9, dz);
        scene.add(lamp);
      }
    }
    // 막(주름)
    const cg = new THREE.PlaneGeometry(3.6, 15, 60, 1);
    const pos = cg.attributes.position;
    for (let i = 0; i < pos.count; i++) { const x = pos.getX(i); pos.setZ(i, Math.sin(x * 7.5) * 0.16 + Math.sin(x * 2.3) * 0.08); }
    cg.computeVertexNormals();
    const cur = new THREE.Mesh(cg, M.velvet);
    cur.position.set(sx * 12.6, 7.5, 3.4);
    scene.add(cur);
  }
  {
    const vg = new THREE.PlaneGeometry(30, 2.6, 160, 6);
    const pos = vg.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i);
      pos.setZ(i, Math.sin(x * 6) * 0.12);
      if (y < -1.2) pos.setY(i, y + Math.abs(Math.sin(x * 0.75)) * 0.55);
    }
    vg.computeVertexNormals();
    const val = new THREE.Mesh(vg, M.velvet);
    val.position.set(0, 14.6, 3.4);
    scene.add(val);
    const beam = new THREE.Mesh(new THREE.BoxGeometry(31, 0.4, 0.5), M.gold);
    beam.position.set(0, 15.9, 3.5);
    scene.add(beam);
  }
  // 샹들리에
  const chandeliers = [];
  for (const [x, y, z] of [[-7.5, 14.2, 10], [0, 15, 13], [7.5, 14.2, 10]]) {
    const g = new THREE.Group();
    const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffe2b0 }), 36);
    const m4 = new THREE.Matrix4();
    let k = 0;
    for (const [rr, yy, n] of [[1.0, 0, 16], [0.65, -0.45, 12], [0.32, -0.85, 8]]) for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; m4.makeTranslation(Math.cos(a) * rr, yy, Math.sin(a) * rr); bulbs.setMatrixAt(k++, m4); }
    g.add(bulbs);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.03, 6, 40), M.gold);
    ring.rotation.x = Math.PI / 2;
    g.add(ring);
    const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 3, 6), M.gold);
    chain.position.y = 1.5;
    g.add(chain);
    g.position.set(x, y, z);
    scene.add(g);
    chandeliers.push(bulbs);
  }

  // ───────── 객석 ─────────
  const crowdMats = []; // 객석 조명(house)에 맞춰 밝기를 바꿀 관객 재질
  // 관객: 사람 키트(far 단계)로 앉은 사람 여러 벌을 만들어 뼈 자세를 꼭짓점에 굳힌 뒤(옷·피부·머리 색은 꼭짓점 색), 같은 벌끼리 인스턴스로 그립니다.
  // 의자: 둥근 모서리 등받이·쿠션·팔걸이를 합친 모양 하나를 인스턴스로(벨벳·나무 두 묶음). 그림자는 드리우지 않습니다.
  {
    const rows = 17;
    const people = [];
    for (let r = 0; r < rows; r++) {
      const z = 4.6 + r * 1.05;
      const y = Math.max(0, (z - 5) * 0.3);
      const half = 11 + r * 0.25;
      for (let x = -half; x <= half; x += 0.64) {
        if (Math.abs(x) < 0.7) continue;
        people.push({ x: x + (rand() - 0.5) * 0.08, y, z, sit: rand() < 0.86 });
      }
    }
    const n = people.length;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
    // 의자(좌석 가운데 바닥이 원점, 앞이 -z = 무대 쪽)
    const velvetGeo = mergeGeometries([
      new RoundedBoxGeometry(0.5, 0.56, 0.09, 1, 0.03).rotateX(-0.12).translate(0, 0.74, 0.27),
      new RoundedBoxGeometry(0.47, 0.1, 0.44, 1, 0.035).translate(0, 0.42, 0.02),
    ]);
    const armGeo = mergeGeometries([-1, 1].flatMap((s) => [
      new RoundedBoxGeometry(0.06, 0.045, 0.44, 1, 0.018).translate(s * 0.28, 0.64, 0.06),
      new THREE.BoxGeometry(0.045, 0.62, 0.05).toNonIndexed().translate(s * 0.28, 0.31, 0.22),
    ]));
    const seatVel = new THREE.InstancedMesh(velvetGeo, M.seat, n);
    const seatArm = new THREE.InstancedMesh(armGeo, M.seatWood, n);
    people.forEach((p, i) => {
      m4.compose(new THREE.Vector3(p.x, p.y, p.z + 0.06), q, one);
      seatVel.setMatrixAt(i, m4);
      seatArm.setMatrixAt(i, m4);
    });
    scene.add(seatVel, seatArm);
    // 관객 옷차림 여러 벌(앉아서 무릎에 손)
    const LOOKS = [
      { w: 0, top: ['jacket', '#2a2c33'], bottom: ['trousers', '#22232a'], hair: ['short', '#2b1d14'], skin: 1 },
      { w: 1, top: ['jacket', '#5a1626'], bottom: ['skirt', '#3a1420'], hair: ['long', '#3b2618'], skin: 0 },
      { w: 0, top: ['dressshirt', '#dcd8cf'], bottom: ['trousers', '#2e3440'], hair: ['short', '#1c1410'], skin: 3 },
      { w: 1, top: ['shirt', '#c9b79a'], bottom: ['skirt', '#2a2a30'], hair: ['bun', '#5a3a22'], skin: 2 },
      { w: 0, top: ['jacket', '#3d3428'], bottom: ['trousers', '#2a241e'], hair: ['bald', '#6b6b6b'], skin: 4 },
      { w: 1, top: ['jacket', '#1f2a44'], bottom: ['trousers', '#1b2133'], hair: ['ponytail', '#1c1410'], skin: 1 },
      { w: 0, top: ['shirt', '#7d93b3'], bottom: ['jeans', '#2e3b57'], hair: ['curly', '#2b1d14'], skin: 5 },
      { w: 1, top: ['shirt', '#2a2630'], bottom: ['skirt', '#3a2a40'], hair: ['long', '#b88a52'], skin: 0 },
    ];
    // 앞 두 줄은 지휘자 쪽 카메라에서 5~7m 라 얼굴이 있는 mid 단계로, 나머지는 far 단계로 굽습니다
    const bake = (L, i, tier = 'far') => {
      const h = spectator({
        tier, seed: 900 + i, shadowBlob: false, skin: ['#f0c8a8', '#e8b996', '#d9a47f', '#c08a64', '#9c6a48', '#6e4630'][L.skin],
        build: { height: L.w ? 1.65 : 1.76, bodyType: i % 3 === 2 ? 'heavy' : 'average' },
        hair: { style: L.hair[0], color: L.hair[1] },
        outfit: { top: { type: L.top[0], color: L.top[1] }, bottom: { type: L.bottom[0], color: L.bottom[1] }, shoes: 'dress', tie: L.w ? false : undefined, tieColor: '#2a2330', tights: L.w ? '#1d1a1f' : null },
        pose: 'sit', poseOpts: { seatHeight: 0.46, arms: tier === 'far' ? 'lap' : 'knees' }, // 앞 두 줄(mid)은 모은 손가락이 갈퀴처럼 보여 두 손을 무릎에 따로 둡니다
      });
      h.root.updateMatrixWorld(true);
      h.skeleton.update();
      // 뼈 가중치로 섞은 행렬로 점과 법선을 굳힙니다(법선을 다시 계산하면 머리카락·이음매가 얼룩짐)
      const src = h.skin.geometry, pos = src.attributes.position, nor = src.attributes.normal, si = src.attributes.skinIndex, sw = src.attributes.skinWeight;
      const bm = h.skeleton.boneMatrices, cnt = pos.count;
      const P = new Float32Array(cnt * 3), N = new Float32Array(cnt * 3);
      const acc = new THREE.Matrix4(), bmk = new THREE.Matrix4(), nm = new THREE.Matrix3(), v = new THREE.Vector3(), nn = new THREE.Vector3();
      for (let k = 0; k < cnt; k++) {
        acc.elements.fill(0);
        for (let c = 0; c < 4; c++) {
          const w = sw.getComponent(k, c);
          if (w <= 0) continue;
          bmk.fromArray(bm, si.getComponent(k, c) * 16);
          for (let e = 0; e < 16; e++) acc.elements[e] += bmk.elements[e] * w;
        }
        v.fromBufferAttribute(pos, k).applyMatrix4(acc).toArray(P, k * 3);
        nn.fromBufferAttribute(nor, k).applyMatrix3(nm.getNormalMatrix(acc)).normalize().toArray(N, k * 3);
      }
      // far 단계는 머리카락 껍질 사이로 두피(피부색 꼭짓점)가 비쳐 뒤에서 보면 머리에 구멍이 난 것처럼 보입니다.
      // 정수리·뒤통수 자리의 피부색 꼭짓점을 머리색으로 칠합니다(얼굴·귀·목은 그대로).
      const col = src.attributes.color.clone();
      if (L.hair[0] !== 'bald') {
        const hc = h.socket('head').getWorldPosition(new THREE.Vector3());
        const sk = new THREE.Color(h.spec?.skin || '#d9a47f'), hr = new THREE.Color(L.hair[1]), c = new THREE.Color();
        const skl = Math.hypot(sk.r, sk.g, sk.b);
        for (let k = 0; k < cnt; k++) {
          const dx = P[k * 3] - hc.x, dy = P[k * 3 + 1] - hc.y, dz = P[k * 3 + 2] - hc.z;
          if (dx * dx + dy * dy + dz * dz > 0.17 * 0.17) continue;
          if (!((dz < -0.03 && dy > -0.07) || (dz <= 0.04 && dy > 0.04) || dy > 0.09)) continue;
          c.fromBufferAttribute(col, k);
          if (Math.hypot(c.r - sk.r, c.g - sk.g, c.b - sk.b) > 0.3 * skl) continue;
          col.setXYZ(k, hr.r, hr.g, hr.b);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(P, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
      g.setAttribute('color', col);
      if (src.attributes.uv) g.setAttribute('uv', src.attributes.uv.clone());
      g.setIndex(src.index.clone());
      for (const gr of src.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
      // 재질: 몸은 꼭짓점 색 하나(crowdMat), 얼굴 텍스처가 있는 재질은 그 텍스처를 쓰는 관객용 재질로
      const mats = [].concat(h.skin.material).map((mt) => {
        if (!mt.map) return crowdMat;
        const fm = new THREE.MeshStandardMaterial({ vertexColors: true, map: mt.map, roughness: 0.8 });
        crowdMats.push(fm);
        return fm;
      });
      if (tier === 'far') h.dispose();
      else h.skin.geometry.dispose(); // mid 는 얼굴 텍스처를 계속 쓰므로 키트 재질 참조를 놓지 않습니다(기하만 버림)
      return { geo: g, mat: mats.length > 1 ? mats : mats[0] };
    };
    const crowdMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, side: THREE.DoubleSide }); // 머리카락 판은 양면(키트 재질과 같게)
    crowdMats.push(crowdMat);
    const geos = LOOKS.map((L, i) => bake(L, i));
    const geosNear = LOOKS.map((L, i) => bake(L, i, 'mid'));
    const buckets = geos.map(() => []), bucketsNear = geos.map(() => []);
    // (rand 를 부르는 횟수·순서는 예전과 같게 두어 뒤에 만드는 단원 모습이 바뀌지 않게 합니다)
    for (const p of people) if (p.sit) (p.z < 6 ? bucketsNear : buckets)[Math.floor(rand() * geos.length) % geos.length].push(p);
    [...buckets.map((l, vi) => [l, geos[vi]]), ...bucketsNear.map((l, vi) => [l, geosNear[vi]])].forEach(([list, B]) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(B.geo, B.mat, list.length);
      list.forEach((p, j) => {
        const s = 0.95 + rand() * 0.08;
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI + (rand() - 0.5) * 0.25);
        m4.compose(new THREE.Vector3(p.x + (rand() - 0.5) * 0.04, p.y, p.z + 0.06), q, new THREE.Vector3(s, s, s));
        im.setMatrixAt(j, m4);
      });
      im.computeBoundingSphere();
      scene.add(im);
    });
    // 객석 바닥(계단)
    const fl = new THREE.Mesh(new THREE.PlaneGeometry(34, 24), new THREE.MeshStandardMaterial({ color: 0x120a0c, roughness: 1 }));
    fl.rotation.x = -Math.PI / 2 - Math.atan(0.3); // 무대 쪽으로 내려가는 계단식 객석
    fl.position.set(0, 2.6, 14);
    scene.add(fl);
  }

  // ───────── 사람 ─────────
  // 단원·지휘자·독창자는 공통 사람 키트(/common/human.js)로 만듭니다. 사람마다 SkinnedMesh 하나(뼈 56개, 손가락 포함)에 얼굴·머리카락·옷이 붙어 있습니다.
  // 지휘자와 앞줄 수석, 사람이 맡은 단원은 가까이 찍히므로 hero 단계로 바꿔 끼웁니다(setTier).
  // 악기는 단원 그룹(g)에 두고, 손은 악기에 붙인 표시(Object3D)를 IK 로 따라갑니다(손이 악기를 따라가야 고리가 생기지 않음).
  // 채·지휘봉·캐스터네츠처럼 손에 쥐는 것만 손 소켓에 답니다.
  // 사람 모양 고르기는 따로 굴리는 난수(무대 배치 난수 순서를 흐트리지 않게)
  const rand2 = (() => { let s = 77031; return () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff); })();
  const CHAIR_SEAT = 0.48; // props.chair 쿠션 윗면
  const BENCH_SEAT = 0.51; // 피아노 의자 쿠션 윗면
  // 무대 조명이 세서 아주 밝은 피부는 흰 마네킹처럼 뜹니다. 가장 밝은 톤을 한 단계 낮춥니다
  const SKIN_TONES = ['#d1997c', '#cd896c', '#bc8263', '#a97356', '#89583e', '#704732'];
  const HAIR_C = ['#1c1410', '#2b1d14', '#3b2618', '#5a3a22', '#8a5a32', '#b88a52'];
  const CONCERT = '#17171c'; // 연주복 검정(아주 조금 푸른 기)
  // 연주복: 남자는 검은 재킷·흰 셔츠·검은 나비넥타이, 여자 연주자는 검은 재킷·검은 블라우스(선 사람은 치마), 여자 독창자는 붉은 드레스
  function personSpec({ kind, woman, stand, skin, hair, seed }) {
    const r = rand2;
    const singer = kind === 'voice', cond = kind === 'conductor';
    const bodyType = ['slim', 'average', 'average', 'athletic', 'heavy'][Math.floor(r() * 5)];
    const height = woman ? 1.63 + r() * 0.09 : 1.73 + r() * 0.1;
    // 밝은 갈색 머리(#8a5a32·#b88a52)는 밝은 피부와 명도가 비슷해 멀리서 대머리처럼 보입니다. 밝은·중간 피부(0~3)에는 짙은 갈색으로 바꿉니다
    const hi = hair % HAIR_C.length;
    let style, color = HAIR_C[skin % SKIN_TONES.length <= 3 && hi >= 4 ? hi - 2 : hi];
    if (cond && !woman) { style = 'short'; color = '#b9b4ab'; } // 은발 지휘자
    else if (woman) style = ['bun', 'long', 'ponytail', 'bun', 'long'][Math.floor(r() * 5)];
    else style = ['short', 'short', 'curly', 'short', 'short', 'curly', 'short', 'short', 'short', 'bald'][Math.floor(r() * 10)]; // 대머리는 열에 하나
    if (singer && woman) style = 'bun';
    const shoes = { type: 'dress', color: '#0f0d0d' };
    let outfit;
    if (singer && woman) outfit = { top: { type: 'tshirt', color: '#810e22' }, bottom: { type: 'trousers', color: '#5e0c1a' }, shoes: { type: 'dress', color: '#2a0d12' } }; // 아래는 긴 드레스 치마(addGown)가 덮음
    else if (woman) outfit = { top: { type: 'jacket', color: CONCERT }, inner: '#1d1c22', tie: false, bottom: { type: stand ? 'skirt' : 'trousers', color: CONCERT }, tights: stand ? '#1b1a1d' : null, shoes };
    else outfit = { top: { type: 'jacket', color: CONCERT }, inner: '#bdb8ae', tieColor: '#0e0e11', bottom: { type: 'trousers', color: CONCERT }, shoes };
    // 독창자: 웃는 얼굴에 입만 조금 벌립니다(입 둘레가 어둡던 원인은 표정이 아니라 윗조명이라 아래 soloFills 가 채웁니다)
    const expression = singer ? 'smile' : cond ? 'smile' : r() < 0.15 ? 'focused' : 'neutral'; // focused 는 가까이 보면 찌푸린 얼굴이라 조금만
    const face = { expression, stubble: woman ? 0 : r() < 0.4 ? 0.6 : 0 };
    if (singer) face.ex = { open: 0.3 };
    return { seed, kit: singer && woman ? 'solo' : 'formal', build: { height, bodyType }, skin: SKIN_TONES[skin % SKIN_TONES.length], hair: { style, color }, face, outfit };
  }
  // hero 옷감(knit)은 흰 광택(sheen)이 있어 검은 연주복이 무대 조명 아래 회색으로 뜹니다. 광택을 어둡게 눌러 검정을 지킵니다.
  // (재질은 키트 안에서 hero 사람끼리 같이 쓰므로 한 번 바꾸면 이 화면의 hero 모두에 적용됩니다)
  function darkCloth(h) {
    if (h.tier !== 'hero') return;
    for (const mt of [].concat(h.skin.material)) {
      if (mt.userData.orchDark || !mt.sheen) continue;
      if (!mt.normalMap || mt.roughness < 0.8) continue; // 옷감(knit·twill)만. 피부 광택은 그대로
      mt.userData.orchDark = true;
      mt.sheen = 0.22;
      mt.sheenColor.set('#34343c');
    }
  }
  // 사람 하나. 키트 사람(h)을 감싸고, 걸어 둔 IK·손 모양·뼈·소켓 물건을 기억해 두었다가 단계를 바꿀 때 다시 겁니다.
  function makePerson(spec, stand, tier = 'mid') {
    const p = { spec, stand, tier: null, h: null, wrap: new THREE.Group(), motion: stand ? ['idle', {}] : ['sit', { seatHeight: CHAIR_SEAT }], ik: {}, hands: {}, bones: {}, look: null, held: [] };
    p.setTier = (t) => {
      if (p.tier === t) return;
      const old = p.h;
      const h = makeHuman({ ...spec, tier: t, pose: p.motion[0], poseOpts: p.motion[1] });
      if (old) h.pose(p.motion[0], old.time, { ...p.motion[1], instant: true });
      for (const [limb, v] of Object.entries(p.ik)) h.ik(limb, v.target, v.pole);
      for (const [sd, s] of Object.entries(p.hands)) h.hand(sd, s);
      for (const [n, q] of Object.entries(p.bones)) h.setBone(n, q);
      if (p.look) h.lookAt(p.look);
      for (const it of p.held) (it.bone ? h.bones[it.bone] : h.socket(it.socket)).add(it.obj);
      if (old) old.dispose();
      darkCloth(h);
      p.expression = stagePortrait(h);
      p.wrap.add(h.root);
      h.skin.receiveShadow = true;
      p.h = h;
      p.tier = t;
    };
    const sameOpts = (a, b) => { const ka = Object.keys(a), kb = Object.keys(b); return ka.length === kb.length && ka.every((k) => a[k] === b[k]); };
    // 같은 움직임·같은 옵션이면 다시 풀지 않습니다(매 프레임 불러도 됨)
    p.pose = (name, t, o = {}) => {
      if (t === undefined && p.motion[0] === name && sameOpts(p.motion[1], o)) return;
      p.motion = [name, o];
      p.h.pose(name, t, o);
    };
    p.setIK = (limb, target, pole = null) => {
      const cur = p.ik[limb];
      if (cur ? cur.target === target : !target) return;
      if (target) p.ik[limb] = { target, pole }; else delete p.ik[limb];
      p.h.ik(limb, target || null, pole);
    };
    p.setHand = (sd, shape) => {
      if ((p.hands[sd] || null) === (shape || null)) return;
      if (shape) p.hands[sd] = shape; else delete p.hands[sd];
      p.h.hand(sd, shape || null);
    };
    // 뼈 고정(지역 회전). 매 프레임 바꿔도 됩니다(뼈 회전만 덮어씀).
    p.setBone = (name, q) => {
      if (q) { (p.bones[name] || (p.bones[name] = new THREE.Quaternion())).copy(q); p.h.setBone(name, p.bones[name]); }
      else if (p.bones[name]) { delete p.bones[name]; p.h.setBone(name, null); }
    };
    p.lookAt = (o) => { if (p.look === o) return; p.look = o || null; p.h.lookAt(o || null); };
    p.hold = (socket, obj) => { p.held.push({ socket, obj }); p.h.socket(socket).add(obj); };
    p.holdBone = (bone, obj) => { p.held.push({ bone, obj }); p.h.bones[bone].add(obj); };
    p.setTier(tier);
    return p;
  }
  // 앉거나 선 자세에서 머리 가운데·어깨 자리(단원 그룹 좌표). 악기 자리를 사람 몸에 맞춰 정할 때 씁니다.
  function measure(p, g) {
    g.updateMatrixWorld(true);
    const at = (o) => g.worldToLocal(o.getWorldPosition(V3()));
    return { head: at(p.h.socket('head')), shL: at(p.h.bones.armL), shR: at(p.h.bones.armR), chest: at(p.h.bones.chest) };
  }
  const marker = (parent, x = 0, y = 0, z = 0) => { const o = new THREE.Object3D(); o.position.set(x, y, z); parent.add(o); return o; };
  const qEuler = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
  // 매 프레임 쓰는 임시 값
  const _wp = V3(), _v1 = V3(), _v2 = V3(), _v3 = V3();
  const _q1 = new THREE.Quaternion(), _e1 = new THREE.Euler();
  const UPV = V3(0, 1, 0);

  // 의자·보면대·악기 모형은 props.js 에서 만듭니다(재질별로 합친 메시를 복제해서 씀)
  function makeChair() { return props.chair(); }
  function makeStand(h = 0.82) { return props.stand(h); }

  // 여자 독창자의 바닥까지 끌리는 공단 드레스 치마. 키트에는 긴 드레스가 없어(요청함) 골반 뼈에 다는 치마를 따로 만듭니다.
  // 허리에서 바닥까지 넓어지고, 아래로 갈수록 주름(세로 골)이 깊어집니다. 골반을 따라 살짝 흔들립니다.
  const gownMat = new THREE.MeshPhysicalMaterial({ color: 0x750d20, roughness: 0.4, sheen: 1, sheenColor: new THREE.Color(0xed566b), sheenRoughness: 0.32, side: THREE.DoubleSide });
  const sashMat = new THREE.MeshPhysicalMaterial({ color: 0x5e0c1a, roughness: 0.3, sheen: 0.8, sheenColor: new THREE.Color(0xff8a9a), clearcoat: 0.3 });
  function addGown(p) {
    p.h.root.updateMatrixWorld(true);
    const hips = p.h.root.worldToLocal(p.h.bones.hips.getWorldPosition(V3()));
    const H = hips.y;
    // [높이, 반지름] 허리 → 밑단. 밑단은 안쪽으로 조금 접어 두께를 줍니다
    const prof = [[H + 0.14, 0.118], [H + 0.08, 0.135], [H, 0.162], [H - 0.12, 0.185], [H - 0.32, 0.215], [H - 0.55, 0.255], [0.22, 0.32], [0.06, 0.37], [0.012, 0.385], [0.004, 0.37], [0.03, 0.352]];
    const pts = [];
    for (let i = prof.length - 1; i >= 0; i--) pts.push(new THREE.Vector2(prof[i][1], prof[i][0]));
    const geo = new THREE.LatheGeometry(pts, 72);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const a = Math.atan2(z, x), u = clamp((H + 0.1 - y) / (H + 0.1), 0, 1); // u: 허리 0 → 밑단 1
      const fold = 1 + (Math.sin(a * 11 + 0.6) * 0.6 + Math.sin(a * 5 + 1.3) * 0.4) * 0.07 * u * u;
      const zs = lerp(0.8, 0.95, u) * (z > 0 ? 1.08 + 0.3 * Math.exp(-(((y - 0.5) / 0.2) ** 2)) : 1); // 앞뒤로 납작하게, 앞은 무릎 자리만큼 더
      pos.setXYZ(i, x * fold, y, z * fold * zs + (z < 0 ? -0.05 * u * u : 0)); // 뒤는 살짝 끌리게
    }
    geo.computeVertexNormals();
    geo.translate(-hips.x, -hips.y, -hips.z);
    const gown = new THREE.Mesh(geo, gownMat);
    gown.castShadow = true;
    // 허리 띠(공단)
    const sash = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.014, 8, 48), sashMat);
    sash.rotation.x = Math.PI / 2;
    sash.scale.set(1, 0.81, 1.4);
    sash.position.set(0, 0.1, 0);
    const g = new THREE.Group();
    g.add(gown, sash);
    p.holdBone('hips', g);
    return g;
  }

  // 금속 안경과 귀걸이는 머리 소켓에 연결해 고개를 돌릴 때도 얼굴을 따라갑니다.
  const frames = [], lenses = [], earrings = [];
  for (const side of [-1, 1]) {
    frames.push(
      new THREE.TorusGeometry(0.023, 0.00115, 7, 32).scale(1.14, 0.8, 1).rotateY(side * 0.13).translate(side * 0.033, 0.014, 0.102),
      new THREE.SphereGeometry(0.002, 8, 5).scale(1, 1.6, 1).translate(side * 0.059, 0.021, 0.098),
      new THREE.SphereGeometry(0.0017, 8, 5).scale(1, 2.1, 1).translate(side * 0.009, 0.012, 0.104),
      new THREE.CylinderGeometry(0.00125, 0.00125, 0.112, 6).rotateX(Math.PI / 2).rotateY(-side * 0.183).translate(side * 0.068, 0.021, 0.044),
    );
    lenses.push(new THREE.SphereGeometry(0.023, 24, 10).scale(1.13, 0.8, 0.07).rotateY(side * 0.13).translate(side * 0.033, 0.014, 0.102));
    earrings.push(
      new THREE.SphereGeometry(0.0042, 10, 7).translate(side * 0.075, -0.022, -0.002),
      new THREE.CylinderGeometry(0.0009, 0.0009, 0.022, 6).translate(side * 0.075, -0.033, -0.002),
      new THREE.SphereGeometry(0.0054, 10, 7).scale(1, 1.47, 1).translate(side * 0.075, -0.045, -0.002),
    );
  }
  frames.push(new THREE.CylinderGeometry(0.0013, 0.0013, 0.016, 6).rotateZ(Math.PI / 2).translate(0, 0.018, 0.105));
  const glasses = new THREE.Mesh(mergeGeometries(frames), new THREE.MeshStandardMaterial({ color: 0x8c6649, roughness: 0.21, metalness: 0.86 }));
  glasses.add(new THREE.Mesh(mergeGeometries(lenses), new THREE.MeshStandardMaterial({ color: 0xa7c4d8, roughness: 0.09, transparent: true, depthWrite: false, opacity: 0.044 })));
  const drops = new THREE.Mesh(mergeGeometries(earrings), new THREE.MeshPhysicalMaterial({ color: 0xf9debb, metalness: 0.45, roughness: 0.25, clearcoat: 1 }));

  // ───────── 단원 배치 ─────────
  const musicians = [];
  const polar = (r, deg, riser) => ({ x: r * Math.sin(deg * R), y: STAGE_Y + riser, z: CZ - r * Math.cos(deg * R) });
  // Keep the music stands and keyboard legs fully on the same step as
  // their players. On the floor, allow room for cello knees and moving bows.
  const row = (number, angle) => {
    if (number === 1) return polar(3.43, angle, 0);
    const [inside, , rise] = RISERS[number - 2];
    return polar(inside + (number === 4 ? 1.2 : 1.12), angle, rise);
  };
  let seedN = 0;
  // 첫 줄과 독주자는 카메라가 가까이 지나가므로 손과 얼굴을 세밀하게 그립니다.
  function isPrincipal(kind, pos) {
    if (kind === 'conductor') return pos.x === 0;
    if (kind === 'voice') return pos.x === 2.5;
    if (kind === 'flute' || kind === 'harp') return true;
    if (kind === 'trumpet') return pos.x === 0;
    return pos.y === STAGE_Y && (kind === 'piano' || kind === 'violin' ||
      kind === 'cello' && Math.abs(pos.x) < 2.33);
  }
  function seat(instrument, pos, opts = {}) {
    const kind = ({ clarinet:'flute', oboe:'flute', piccolo:'flute', marimba:'glock', celesta:'piano', organ:'piano', drum:'kit' })[instrument] || instrument;
    const stand = Boolean(opts.stand);
    const skin = Math.floor(rand() * SKIN_TONES.length), hair = Math.floor(rand() * HAIR_C.length);
    const woman = opts.woman ?? rand() < 0.45;
    const spec = personSpec({ kind, woman, stand, skin, hair, seed: 101 + 7 * seedN++ });
    const p = makePerson(spec, stand, !opts.compact && isPrincipal(instrument, pos) ? 'hero' : 'mid');
    if (kind === 'voice' && woman) addGown(p);
    if (kind === 'conductor' || (kind !== 'voice' && spec.seed % 5 === 1)) p.hold('head', glasses.clone());
    else if (woman && (kind === 'voice' || spec.seed % 2)) p.hold('head', drops.clone());
    if (stand) p.pose('idle', rand() * 20);
    else p.pose('sit', rand() * 20, { seatHeight: opts.seatH ?? CHAIR_SEAT });
    const g = new THREE.Group();
    g.position.set(pos.x, pos.y, pos.z);
    // 지휘자 쪽(또는 opts.face)을 봅니다
    const fx = opts.faceX ?? 0, fz = opts.faceZ ?? CZ + 1.2;
    g.rotation.y = opts.rotY ?? Math.atan2(fx - pos.x, fz - pos.z);
    let chair = null;
    if (!stand && !opts.noChair) { chair = makeChair(); g.add(chair); }
    g.add(p.wrap);
    if (opts.stand2 !== false && (!stand || opts.withStand) && !['piano', 'timpani', 'kit', 'harp', 'bassdrum'].includes(kind)) {
      const st = makeStand(stand ? 1.1 : 0.82);
      const standX = kind === 'trombone' ? -.33 : opts.standX ?? 0;
      st.position.set(standX, 0, stand ? 0.85 : 0.78);
      st.rotation.y = Math.PI;
      g.add(st);
    }
    const m = { instrument, kind, g, p, chair, pos, section: opts.section || null, level: 0, lvT: 0, hitT: -1e6, hitArm: 1, initialReach: rand(), touch: { L: {}, R: {} }, ready: 0, slot: null, phase: rand() * 6, extra: {} };
    attachInstrument(m, opts);
    if (kind !== 'conductor') addSway(m);
    scene.add(g);
    musicians.push(m);
    return m;
  }
  // 음악에 맞춘 몸 흔들기. 키트 setBone 은 IK 를 푼 뒤 뼈를 덮어써 손이 악기에서 떨어지므로, 사람(wrap)을 통째로 엉덩이(선 사람은 발) 둘레로 기울입니다.
  // 손 표시가 단원 그룹에 있으면 IK 가 매 프레임 다시 손을 악기에 붙입니다(피아노·하프·북·첼로).
  // 턱·입술에 붙은 악기(바이올린·비올라·관악기)와 손 표시가 몸을 따라가는 독창자·캐스터네츠는 악기·표시까지 같이 기울입니다.
  function addSway(m) {
    const p = m.p, g = m.g, X = m.extra;
    g.updateMatrixWorld(true);
    const pivot = p.stand ? V3(0, 0, p.wrap.position.z) : g.worldToLocal(p.h.bones.hips.getWorldPosition(V3()));
    const sw = new THREE.Group(), inner = new THREE.Group();
    sw.position.copy(pivot);
    inner.position.copy(pivot).negate();
    sw.add(inner);
    g.add(sw);
    const carry = [p.wrap];
    if (m.kind === 'violin' || m.kind === 'viola') carry.push(X.inst, X.bow, X.gripR, X.gripL);
    else if (X.horn) carry.push(X.horn);
    else if (m.kind === 'voice' || m.kind === 'castanets') carry.push(X.h.R, X.h.L);
    for (const o of carry) inner.add(o);
    m.sw = sw;
    m.swayK = m.kind === 'timpani' || m.kind === 'bass' || p.stand ? 0.5 : 1; // 선 사람은 발 둘레라 머리가 크게 움직여 반만
  }
  function attachInstrument(m, opts) {
    const p = m.p, g = m.g, X = m.extra;
    // 북 뒤로 물러서기(채 길이만큼 띄움): 팀파니는 선 채로, 드럼 세트는 의자째로
    if (m.kind === 'timpani') p.wrap.position.z = -0.42;
    if (m.kind === 'bass') p.wrap.rotation.y = .52;
    if (m.kind === 'glock') p.wrap.position.z = -.14;
    if (m.kind === 'kit') {
      p.wrap.position.z = opts.variant === 'bassdrum' ? -.13 : -.23;
      if (m.chair) m.chair.position.z = p.wrap.position.z;
    }
    // In the inner arc, keyboards and tuned bars lie closer together than
    // their players do. Fit the case and the matching touch points together.
    const width = opts.compact && Math.hypot(m.pos.x, m.pos.z - CZ) < 4 ? .73 : 1;
    const B = measure(p, g);
    m.body = B;
    const portrait = p.h.socket('head').getObjectByName('Blender portrait');
    const lips = portrait ? g.worldToLocal(portrait.localToWorld(V3(0, -.054, .095)))
      : B.head.clone().add(V3(0, -.058, .1));
    switch (m.kind) {
      case 'violin': case 'viola': case 'cello': case 'bass': {
        const v = props[m.kind]();
        const s = v.scale.x;
        if (m.kind === 'violin' || m.kind === 'viola') {
          // 왼쪽 빗장뼈 위, 턱받침(악기 아래 끝 앞판 위)이 왼쪽 턱 밑에 오게. 머리(스크롤)는 왼쪽 앞, 앞판은 활 쪽(오른쪽 위)으로 기울임
          aimRod(v, V3(0.68, 0.14, 0.72), V3(-0.62, 0.78, 0.0));
          p.setBone('neck', qEuler(0.12, 0.2, 0.06));
          p.setBone('head', qEuler(0.14, 0.3, 0.2));
          p.h.update(0);
          const jaw = portrait ? g.worldToLocal(portrait.localToWorld(V3(.005, -.1015, .078)))
            : B.head.clone().add(V3(.054, -.127, .066));
          v.position.copy(jaw).sub(v.userData.chin.clone().multiplyScalar(s).applyQuaternion(v.quaternion));
          X.neckY = .235;
        } else if (m.kind === 'cello') {
          // 무릎 사이에 세우고 목이 왼쪽 어깨 옆으로
          X.neckY = .24;
          // 무릎을 벌려 악기를 낍니다(발을 바깥으로)
          X.footL = marker(g, .47, 0, .20); X.footR = marker(g, -.47, 0, .20);
          p.setIK('legL', X.footL); p.setIK('legR', X.footR);
          X.look = marker(g, 0.35, 1.0, 2.5);
          p.lookAt(X.look);
        } else {
          // 콘트라베이스: 선 연주자 왼쪽 앞에 기대어 세움(끝핀이 바닥에 닿는 높이)
          // A shorter player uses a smaller bass. Scale about the stage floor
          // so both hands can reach and the endpin stays planted.
          const fit = Math.min(1, B.shL.y / 1.42);
          v.scale.multiplyScalar(fit);
          v.position.multiplyScalar(fit);
          X.neckY = .24;
          X.look = marker(g, 0.6, 0.6, 2.2);
          p.lookAt(X.look);
        }
        g.add(v);
        v.updateMatrix();
        X.inst = v;
        X.handScale = p.h.spec.S.handS;
        X.bow = props.bow(m.kind === 'bass' ? 0.68 : m.kind === 'cello' ? 0.7 : 0.72);
        g.add(X.bow);
        X.gripR = marker(g); X.gripL = marker(g);
        const upright = m.kind === 'bass' || m.kind === 'cello';
        p.setIK('armR', X.gripR, upright ? V3(-1, -.27, .64) : V3(-1, -.5, -.4));
        p.setIK('armL', X.gripL, m.kind === 'bass' ? V3(1, .9, -.23)
          : m.kind === 'cello' ? V3(1, -.18, .03) : V3(-.2, -1, .1));
        p.setHand('R', 'grip'); p.setHand('L', 'grip');
        X.stroke = { note: { across: 0, shift: 0, finger: -1 }, long: upright, bass: m.kind === 'bass',
          across: 0, shift: 0, velocity: 0, distance: .24 + m.initialReach * .055, dir: 1 };
        bowStroke(m, 0);
        break;
      }
      case 'trumpet': case 'trombone': case 'horn': case 'flute': {
        const reed = m.instrument === 'oboe' || m.instrument === 'clarinet';
        const t = props[m.instrument]();
        const holder = new THREE.Group();
        holder.add(t);
        g.add(holder);
        X.horn = holder;
        let qp;
        if (m.kind === 'trumpet' || m.kind === 'trombone') {
          t.position.z = 0.28; // 마우스피스 끝이 입술 자리(holder 원점)
          qp = qEuler(0.12, 0, 0);
          if (m.kind === 'trumpet') {
            // 왼손은 밸브 통을 감싸 쥐고(엄지 위), 오른손 손가락이 밸브 단추 위에
            X.hL = aimRod(marker(t, 0.012, -0.045, -0.03), V3(0, 1, 0), V3(1, 0, 0.2));
            X.valves = [t.userData.v0, t.userData.v1, t.userData.v2];
            X.hR = aimOpen(marker(t, -.076, .041, -.019), 'R', V3(.85, .5, 0), V3(-.5, .85, 0));
            p.setHand('L', 'grip'); p.setHand('R', 'relaxed');
          } else {
            X.slide = t.userData.slide;
            // 왼손은 안쪽 버팀대, 오른손은 슬라이드 버팀대
            X.hL = aimRod(marker(t, 0.0, -0.044, -0.185), V3(0, 1, 0), V3(.14, 0, 1));
            X.hR = aimRod(marker(X.slide, 0.0, -0.044, 0.02), V3(0, 1, 0), V3(-1, 0, 0.3));
            p.setHand('L', 'grip'); p.setHand('R', 'grip');
          }
        } else if (m.kind === 'horn') {
          // 마우스피스(-0.085, 0.3, -0.085)가 입술에, 감긴 관은 가슴 앞, 벨은 오른쪽 무릎 위 뒤로
          t.position.set(0.085, -0.3, 0.085);
          qp = qEuler(-0.35, 0.6, 0);
          // Left fingers curl onto the three levers. The right wrist remains
          // outside the rim with the fingers extending into the bell.
          X.hL = aimOpen(marker(t, -.023, .003, .085), 'L', V3(-1, .22, .07), V3(.1, 0, 1));
          X.hR = aimOpen(marker(t, -.222, -.195, -.24), 'R', V3(.4, -.16, .9), V3(.28, .9, -.34));
          p.setHand('L', 'relaxed'); p.setHand('R', 'flat');
        } else if (reed) {
          qp = qEuler(m.instrument === 'oboe' ? -.98 : -.68, 0, .02);
          X.hL = aimRod(marker(t,.009,-.195,.004), V3(0,1,0), V3(.9,0,.1));
          X.hR = aimRod(marker(t,-.009,-.395,.004), V3(0,1,0), V3(-.9,0,.1));
          p.setHand('L','grip'); p.setHand('R','grip');
        } else {
          // 플루트: 입술판 구멍(0.22, 0.013, 0)이 아랫입술 밑에, 관은 오른쪽으로 조금 앞·아래
          t.position.set(-.22 * t.scale.x, -.017 * t.scale.x, .007);
          qp = qEuler(0, 0.28, 0.12);
          X.hL = fluteGrip(t, 'L');
          X.hR = fluteGrip(t, 'R');
          p.setHand('L', 'grip'); p.setHand('R', 'grip');
        }
        X.play = { p: lips.clone(), q: qp };
        // 쉴 때: 무릎 위로 내려 벨(관 끝)을 아래로
        X.rest = { p: lips.clone().add(V3(m.kind === 'flute' ? 0.05 : -0.04, m.kind === 'horn' ? -0.3 : -0.4, m.kind === 'horn' ? 0.02 : 0.1)), q: qp.clone().premultiply(qEuler(m.kind === 'flute' ? 0.25 : m.kind === 'horn' ? 0.35 : 1.2, 0, 0)) };
        holder.position.copy(X.rest.p);
        holder.quaternion.copy(X.rest.q);
        p.setIK('armL', X.hL, m.kind === 'flute' ? V3(0.5, -1, -0.4) : V3(0.8, -1, -0.2));
        p.setIK('armR', X.hR, m.kind === 'flute' ? V3(-0.8, -1, -0.2) : V3(-1, -1.2, -0.2));
        break;
      }
      case 'glock': case 'timpani': case 'kit': {
        const bassdrum = opts.variant === 'bassdrum';
        const inst = m.kind === 'glock' ? props[m.instrument]() : m.kind === 'timpani' ? props.timpani(opts.compact) : bassdrum ? props.bassDrum() : props.kit(opts.compact);
        g.add(inst);
        X.cym = inst.userData.cym || null;
        const sticks = bassdrum ? ['R'] : ['R', 'L'];
        const kind = m.kind === 'glock' ? 'glock' : m.kind === 'timpani' ? 'mallet' : bassdrum ? 'beater' : 'stick';
        const tip = { glock: V3(0, -0.168, 0.252), mallet: V3(0, -0.168, 0.252), beater: V3(0, -0.185, 0.275), stick: V3(0, -0.174, 0.277) }[kind];
        X.tip = { glock: .016, mallet: .026, stick: .008, beater: .048 }[kind];
        X.h = {};
        for (const sd of sticks) {
          X.h[sd] = marker(g);
          const butt = kind === 'stick' ? V3(0, .035, -.06) : V3(0, .03, -.05);
          const w = holdStick(p, sd, X.h[sd], props.stick(kind), butt, tip, .06);
          X.len = w.userData.len;
          p.setIK('arm' + sd, X.h[sd], V3(sd === 'R' ? -.62 : .62, -.8, -.65));
          p.setHand(sd, 'grip');
        }
        // 채가 닿는 자리(단원 그룹 좌표)
        if (m.kind === 'glock') {
          inst.scale.x = X.width = width;
          X.strike = { R: V3(-.102,.926,.426), L: V3(.102,.926,.426) };
          X.glint = new THREE.Mesh(new THREE.BoxGeometry(.043,.003,1), new THREE.MeshBasicMaterial({ color: 0xffe398, transparent: true, depthWrite: false }));
          X.glint.scale.x = width;
          X.glint.visible = false;
          g.add(X.glint);
        } else if (m.kind === 'timpani') X.strike = opts.compact
          ? { R: V3(-.08, .802, .174), L: V3(.08, .802, .174) }
          : { R: V3(-.4, .802, .12), L: V3(.4, .802, .14) };
        else if (bassdrum) {
          // 기울인 큰북 면(연주자 쪽 위를 봄)
          X.normal = V3(0, Math.sin(0.95), -Math.cos(0.95));
          X.strike = { R: V3(-0.06, 0.82, 0.62).addScaledVector(X.normal, 0.228) };
          X.h.L = aimOpen(marker(g, .294, .96, .296), 'L', V3(.38, -.44, 1), V3(.25, 1, -.2));
          p.setIK('armL', X.h.L, V3(1, -0.8, -0.3));
          p.setHand('L', 'relaxed');
        } else X.strike = { R: V3(-.06, .727, .4), L: V3(.07, .727, .41) };
        break;
      }
      case 'castanets': {
        for (const sd of ['R', 'L']) {
          const w = new THREE.Group();
          const c = props.castanet();
          c.rotation.x = Math.PI; // 예전 손 틀(손가락 -y) → 손바닥 소켓(손가락 +Y)
          c.position.set(0, -0.01, 0.026);
          w.add(c);
          p.hold('palm.' + sd, w);
          p.setHand(sd, 'relaxed');
        }
        X.h = { R: marker(g), L: marker(g) };
        p.setIK('armR', X.h.R, V3(-1, -0.7, -0.3));
        p.setIK('armL', X.h.L, V3(1, -0.7, -0.3));
        break;
      }
      case 'voice': {
        X.h = { R: marker(g), L: marker(g) };
        p.setIK('armR', X.h.R, V3(-1, -0.8, -0.3));
        p.setIK('armL', X.h.L, V3(1, -0.8, -0.3));
        p.setHand('R', 'open'); p.setHand('L', 'open');
        break;
      }
      case 'piano': {
        // 건반 앞 끝(opts.keys: 단원 그룹 좌표 y·z)에 손을 얹습니다
        if (!opts.keys) {
          m.organ = m.instrument === 'organ';
          const cabinet = props.cabinet(m.organ);
          cabinet.scale.x = width;
          cabinet.rotation.y = Math.PI;
          cabinet.position.z = .62;
          g.add(cabinet);
        }
        X.keys = opts.keys || { y: .73, z: .451, width: .77 * width };
        m.held = new Set();
        X.h = { R: marker(g), L: marker(g) };
        p.setIK('armR', X.h.R, V3(-0.9, -0.8, -0.5));
        p.setIK('armL', X.h.L, V3(0.9, -0.8, -0.5));
        p.setHand('R', 'relaxed'); p.setHand('L', 'relaxed');
        X.look = marker(g, 0, X.keys.y - 0.1, X.keys.z + 0.4);
        p.lookAt(X.look);
        break;
      }
      case 'harp': {
        if (opts.compact) {
          const small = props.harp();
          small.position.set(-.04,0,.72);
          small.rotation.y = -Math.PI / 2;
          g.add(small);
          X.pluck = [V3(-.10,1.095,.48), V3(.02,1.005,.51)];
          X.hN = V3(-1,0,0);
          X.hF = V3(0,0,1);
        }
        // 뜯는 자리(X.pluck)·현 평면 법선(X.hN)·현 쪽 방향(X.hF)은 하프를 놓은 뒤 채웁니다
        X.h = { R: marker(g), L: marker(g) };
        p.setIK('armR', X.h.R, V3(-1, -0.8, -0.2));
        p.setIK('armL', X.h.L, V3(1, -0.8, -0.2));
        p.setHand('R', 'relaxed'); p.setHand('L', 'relaxed');
        break;
      }
      case 'conductor': {
        X.cR = marker(g); X.cL = marker(g);
        X.baton = holdStick(p, 'R', X.cR, props.baton(), V3(), V3(0, 0, .4), .035);
        X.chestR = aimOpen(marker(g, B.chest.x - 0.04, B.chest.y + 0.02, B.chest.z + 0.17), 'R', V3(1, 0.15, 0.1), V3(0, 0.1, 1));
        X.wide = { R: marker(g), L: marker(g) };
        p.setHand('R', 'grip'); p.setHand('L', 'open');
        break;
      }
      default: break;
    }
  }
  // 1열: 제1바이올린(왼쪽) · 첼로(오른쪽)
  const S = {};
  S.vio1 = [-24, -42, -60, -78].map((a, i) => seat('violin', row(1, a), { section: 'melody', woman: i % 2 === 0 }));
  S.cello = [24, 42, 60, 78].map((a) => seat('cello', row(1, a), { section: 'harmony', standX: -.38 }));
  // 2열: 제2바이올린 · 플루트 · 비올라
  S.vio2 = [-30, -43, -56, -69].map((a) => seat('violin', row(2, a), { section: 'harmony' }));
  S.glock = [seat('glock', row(2, -19.5), { section: 'chords', stand: true })];
  S.flute = [-8, 8].map((a) => seat('flute', row(2, a), { section: 'melody' }));
  S.viola = [30, 43, 56, 69].map((a) => seat('viola', row(2, a), { section: 'harmony' }));
  S.piccolo = [seat('piccolo', row(2, 19.5), { section: 'melody' })];
  S.clarinet = [seat('clarinet', row(3, -45), { section: 'harmony' })];
  S.oboe = [seat('oboe', row(3, -54), { section: 'melody' })];
  S.marimba = [seat('marimba', row(3, -65), { section: 'chords', stand: true })];
  S.celesta = [seat('celesta', row(3, 39), { section: 'harmony' })];
  // 3열: 호른 · 트럼펫 · 트롬본
  S.horn = [-36, -28, -20].map((a) => seat('horn', row(3, a), { section: 'harmony' }));
  S.trumpet = [-8, 0, 8].map((a) => seat('trumpet', row(3, a), { section: 'melody' }));
  S.trombone = [20, 28].map((a) => seat('trombone', row(3, a), { section: 'bass' }));
  // 3열 오른쪽 끝: 콘트라베이스(서서 연주)
  S.dbass = [50, 62, 74].map((a) => seat('bass', row(3, a), { section: 'bass', stand: true, woman: false, withStand: true, standX: -0.35 }));
  // 4열: 타악기
  S.timp = [seat('timpani', row(4, 4), { section: 'drums', noChair: true, stand: true })];
  S.kit = [seat('kit', row(4, 22), { section: 'drums' })];
  S.bass = [seat('kit', row(4, -16), { section: 'drums', variant: 'bassdrum', stand: true, woman: false })];
  S.cast = [36, -30, 46, -40].map(a => seat('castanets', row(4, a), { section: 'perc', stand: true }));
  // 3·4번째 캐스터네츠는 사람이 맡을 때만 보입니다
  S.cast.forEach((m, i) => { if (i > 1) m.g.visible = false; });
  // 그랜드 피아노(왼쪽 앞): 뚜껑이 객석 쪽으로 열리고 연주자 옆모습이 보이게 놓습니다
  const GRAND = { x: -7.15, z: 1.12, rot: -Math.PI / 2 - .27 };
  const grand = props.grand();
  grand.position.set(GRAND.x, STAGE_Y, GRAND.z);
  grand.rotation.y = GRAND.rot;
  scene.add(grand);
  S.piano = [seat('piano', { x: GRAND.x + Math.sin(GRAND.rot) * 0.66, y: STAGE_Y, z: GRAND.z + Math.cos(GRAND.rot) * 0.66 }, { rotY: GRAND.rot + Math.PI, noChair: true, stand2: false, section: 'chords', seatH: BENCH_SEAT, keys: { y: 0.872, z: 0.66 - 0.215 } })];
  // 업라이트 피아노(오른쪽 뒤 맨 윗단)
  const UPR = { x: 8.6, z: -4.4, rot: Math.PI / 2 };
  const upright = props.upright();
  upright.position.set(UPR.x, STAGE_Y + 0.84, UPR.z);
  upright.rotation.y = UPR.rot;
  scene.add(upright);
  S.piano.push(seat('piano', { x: UPR.x + Math.sin(UPR.rot) * 0.66, y: STAGE_Y + 0.84, z: UPR.z + Math.cos(UPR.rot) * 0.66 }, { rotY: UPR.rot + Math.PI, noChair: true, stand2: false, section: 'chords', seatH: BENCH_SEAT, keys: { y: 0.725, z: 0.66 - 0.18 } }));
  // 오르간 연주대(왼쪽 뒤 맨 윗단): 연주자가 뒤 벽 파이프 쪽을 비스듬히 보고 앉아, 객석에서 옆·뒷모습과 건반이 보입니다
  const ORG = { x: -8.4, z: -4.6, rot: -0.6 };
  const organ = props.organ();
  organ.position.set(ORG.x, STAGE_Y + 0.84, ORG.z);
  organ.rotation.y = ORG.rot;
  scene.add(organ);
  S.organ = [seat('piano', { x: ORG.x + Math.sin(ORG.rot) * 0.66, y: STAGE_Y + 0.84, z: ORG.z + Math.cos(ORG.rot) * 0.66 }, { rotY: ORG.rot + Math.PI, noChair: true, stand2: false, section: 'harmony', seatH: 0.63, keys: { y: 0.74, z: 0.66 - 0.2 } })];
  // 하프(오른쪽 앞): 현이 객석에서 옆으로 보이게, 연주자는 울림통 뒤에 앉아 지휘자 쪽을 봅니다
  const harp = props.harp();
  harp.position.set(6.4, STAGE_Y, 0.9);
  harp.rotation.y = Math.PI - 0.35;
  scene.add(harp);
  harp.updateMatrixWorld(true);
  {
    const sp = harp.localToWorld(V3(-0.72, 0, -0.04)), fw = harp.localToWorld(V3(0.3, 0, -0.04));
    const hm = seat('harp', { x: sp.x, y: STAGE_Y, z: sp.z }, { rotY: Math.atan2(fw.x - sp.x, fw.z - sp.z), section: 'chords', stand2: false, woman: true });
    hm.g.updateMatrixWorld(true);
    const toG = (q) => hm.g.worldToLocal(harp.localToWorld(q));
    hm.extra.pluck = [V3(-.24, 1.095, .06), V3(-.21, 1.005, -.06)].map(toG);
    const o = toG(V3(0, 0, 0));
    hm.extra.hN = toG(V3(0, 0, 1)).sub(o).normalize(); // 현 평면 법선(오른손 쪽)
    hm.extra.hF = toG(V3(1, 0, 0)).sub(o).normalize(); // 현 쪽(기둥 방향)
    S.harpist = [hm];
  }
  // 독창자(서서 관객을 봄)
  S.voice = [[2.5, 1.9], [3.5, 1.7], [-2.5, 1.9], [-3.5, 1.7]].map(([x, z], i) => seat('voice', { x, y: STAGE_Y, z }, { stand: true, woman: i % 2 === 0, faceX: x * 0.3, faceZ: 20, section: 'melody' }));
  S.voice.forEach((m, i) => { if (i > 0) m.g.visible = false; });
  // 지휘자(입장 전에는 숨김)
  const conductor = seat('conductor', { x: 0, y: STAGE_Y + PODIUM_H, z: CZ }, { stand: true, woman: false, rotY: Math.PI });
  conductor.g.visible = false;
  const conductor2 = seat('conductor', { x: -1.3, y: STAGE_Y + PODIUM_H * 0.7, z: 1.4 }, { stand: true, woman: true, rotY: Math.PI * 0.85 });
  conductor2.g.visible = false;
  const assistantPodium = podium.clone();
  assistantPodium.scale.setScalar(0.7);
  assistantPodium.position.set(-1.3, STAGE_Y * 0.3, 1.4); // 0.7배로 줄인 지휘대 바닥이 무대 위에 오게
  assistantPodium.visible = false;
  scene.add(assistantPodium);

  // 사람(1~50P)이 맡을 자리: 악기마다 우선순위
  const SEATS = {
    violin: [...S.vio1, ...S.vio2], viola: S.viola, trombone: S.trombone, timpani: S.timp,
    piccolo: S.piccolo, clarinet: S.clarinet, oboe: S.oboe, marimba: S.marimba, celesta: S.celesta,
    piano: [S.piano[0], S.piano[1]],
    cello: S.cello, bass: S.dbass, flute: S.flute, glock: S.glock,
    voice: S.voice,
    trumpet: [S.trumpet[1], S.trumpet[0], S.trumpet[2]],
    horn: [S.horn[1], S.horn[0], S.horn[2]],
    drum: [S.kit[0], S.bass[0]],
    castanets: S.cast,
    conductor: [conductor, conductor2],
    organ: S.organ,
    harp: S.harpist,
  };
  // 같은 악기 50명도 서로 다른 자리에 배정합니다. 고정된 악기는 마지막에 교체합니다.
  const SPARE = [...S.vio2, ...S.viola, ...S.vio1, ...S.cello, ...S.flute, ...S.horn, ...S.trumpet, ...S.trombone, ...S.dbass,
    ...S.clarinet, ...S.oboe, ...S.piccolo, ...S.cast, ...S.glock, ...S.marimba, ...S.celesta, ...S.kit, ...S.timp, ...S.bass,
    ...S.voice, ...S.piano, ...S.organ, ...S.harpist];
  const fixedProps = new Map([[S.piano[0], grand], [S.piano[1], upright], [S.organ[0], organ], [S.harpist[0], harp]]);
  S.organ[0].organ = true;
  finishStage(stageTop, musicians, CZ);
  // ───────── 조명 ─────────
  const hemi = new THREE.HemisphereLight(0xb9caff, 0x592c1d, 0.27);
  scene.add(hemi);
  const keys = [];
  for (const [x, y, z, c] of [[-12, 14, 5, 0xb7ceff], [-4, 16, 8, 0xffe8cb], [12, 13, 4, 0xffc581]]) {
    const s = new THREE.SpotLight(c, 0, 0, x === -4 ? 0.555 : 0.447, 0.64, 0.9);
    s.position.set(x, y, z);
    s.target.position.set(x === -4 ? 0 : x * 0.43, STAGE_Y, -2.4);
    scene.add(s, s.target);
    keys.push(s);
  }
  keys[1].castShadow = true;
  keys[1].shadow.mapSize.set(2048, 2048);
  keys[1].shadow.bias = -0.00012;
  keys[1].shadow.normalBias = 0.012;
  keys[1].shadow.camera.near = 6;
  keys[1].shadow.camera.far = 50;
  const rim = new THREE.SpotLight(0xb1caff, 0, 0, 0.99, 0.52, 0.9);
  rim.position.set(1.5, 9, -10.32);
  rim.target.position.set(0, STAGE_Y, 0);
  scene.add(rim, rim.target);
  const follow = new THREE.SpotLight(0xfff4e0, 0, 0, 0.13, 0.55, 0.8);
  follow.position.set(0, 16, 14);
  scene.add(follow, follow.target);
  // 독창자 정면 보조광(그림자 없음). 무대 조명이 높이 있어 서서 관객을 보는 얼굴의 인중·입 둘레·턱이 수염처럼 어둡게 남습니다.
  // 객석 뒤 위(관객 머리 위)에서 좌우 독창자 자리(x ±2.5~3.5)만 좁게 비춥니다(넓게 비추면 무대 앞 바닥이 번쩍이고 관객 뒤통수가 밝아짐).
  const soloFills = [1, -1].map((sx) => {
    const l = new THREE.SpotLight(0xffeedd, 0, 0, 0.085, 0.45, 0.9);
    l.position.set(sx * 3.0, 5.5, 18);
    l.target.position.set(sx * 3.0, STAGE_Y + 1.5, 1.8);
    scene.add(l, l.target);
    return l;
  });
  const organGlow = new THREE.PointLight(0xffaf68, 0, 8, 1.65);
  organGlow.position.set(0, STAGE_Y + 6.4, CZ - 8.8);
  scene.add(organGlow);
  // 조명 수는 참가 인원과 무관하게 고정합니다. 색은 악보와 자리 테두리로만 구분합니다.
  const rings = PSLOTS.map(() => {
    const r = new THREE.Mesh(new THREE.RingGeometry(.49, .505, 48), new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide,
    }));
    r.rotation.x = -Math.PI / 2;
    scene.add(r);
    return r;
  });
  const tags = PSLOTS.map(() => {
    const cv = document.createElement('canvas');
    cv.width = 256; cv.height = 96;
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    sp.scale.set(2.1, 0.79, 1);
    sp.visible = false;
    sp.renderOrder = 10;
    scene.add(sp);
    return { sp, cv, tex, key: '' };
  });
  // 반짝(PERFECT)
  const sparks = PSLOTS.map(() => {
    const n = 16;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffd23a, size: 0.09, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    scene.add(pts);
    return { pts, vel: new Float32Array(n * 3), t: 9, origin: new THREE.Vector3() };
  });

  // ───────── 후처리(은은한 빛 번짐) ─────────
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  // 문턱을 1 위로 둬서 조명 받은 얼굴·흰 셔츠는 번지지 않고, 전구·금관 반짝임만 번집니다
  const bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), .21, .32, 1.24);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const aa = new ShaderPass(FXAAShader);
  composer.addPass(aa);

  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    aa.uniforms.resolution.value.set(1 / (w * renderer.getPixelRatio()), 1 / (h * renderer.getPixelRatio()));
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  // ───────── 상태 ─────────
  let mode = 'lobby';
  let playersBySlot = new Map(); // slot -> musician
  const sect = { melody: 0, harmony: 0, bass: 0, chords: 0, drums: 0, perc: 0 };
  let intro = null; // { t0, resolve }
  let outro = null;
  let beatPos = 0, songRef = null, humanLeader = false;
  const batonPose = new Map(); // slot -> { x, y, t }
  let lightMix = { key: 0.6, house: 1, rim: 0.4 };
  let t0 = performance.now();
  const camState = { pos: camera.position.clone(), look: camLook.clone() };
  let countPrep = 0;

  // Additional players sharing a part still need the right instrument and hand targets.
  const alternates = new Map();
  function alternatePosition(original, instrument) {
    // At the stage lip, singers stand side by side facing the audience.
    // An instrument facing the conductor there would point into its neighbour.
    const singer = S.voice.indexOf(original);
    const pos = singer < 0 ? original.pos : row(4, [-49, 68, -5.5, 13][singer]);
    if (pos.y === STAGE_Y) return pos;
    const [inside, outside, rise] = RISERS.find(([, , h]) => STAGE_Y + h === pos.y);
    const front = instrument === 'harp' ? 1.4 : 1.04;
    const radius = clamp(Math.hypot(pos.x, pos.z - CZ), inside + front, outside - .54);
    return polar(radius, Math.atan2(pos.x, CZ - pos.z) / R, rise);
  }
  function setPlayers(list) {
    for (const [original, m] of alternates) {
      original.g.visible = true;
      m.g.visible = false;
    }
    const previous = playersBySlot;
    for (const m of musicians) m.slot = null;
    playersBySlot = new Map();
    // 먼저 제 악기 자리를 모두 채우고, 넘친 사람만 남은 단원 자리(SPARE)로 보냅니다
    const seatOf = new Map();
    for (const p of list) {
      if (!p.inst || !SEATS[p.inst]) continue;
      const m = SEATS[p.inst].find((x) => x.slot == null);
      if (m) { m.slot = p.slot; seatOf.set(p.slot, m); }
    }
    const used = new Set(seatOf.values());
    for (const p of list) {
      if (!p.inst || !SEATS[p.inst] || seatOf.has(p.slot)) continue;
      const original = SPARE.find(x => !used.has(x));
      if (!original) continue;
      used.add(original);
      original.g.visible = false;
      let m = alternates.get(original);
      if (m && m.instrument !== p.inst) {
        // One replacement per chair. All props are cached clones except the mallet glint.
        scene.remove(m.g);
        m.p.h.dispose();
        m.extra.glint?.geometry.dispose();
        m.extra.glint?.material.dispose();
        musicians.splice(musicians.indexOf(m), 1);
        m = null;
      }
      if (!m) {
        m = seat(p.inst, alternatePosition(original, p.inst), {
          section: SEATS[p.inst][0].section, compact: true,
          stand: ['bass','glock','marimba','voice','conductor','timpani','castanets'].includes(p.inst),
          standX: p.inst === 'cello' ? -.38 : 0, faceZ: p.inst === 'voice' ? 20 : undefined,
        });
        alternates.set(original, m);
      }
      m.g.visible = true;
      m.slot = p.slot;
      seatOf.set(p.slot, m);
    }
    for (const [m, prop] of fixedProps) prop.visible = m.g.visible;
    for (const p of list) {
      const m = seatOf.get(p.slot);
      if (!m) continue;
      if (previous.get(p.slot) !== m || mode !== 'perform') {
        m.held?.clear();
        m.level = m.lvT = 0;
        m.hitT = -1e6;
        m.touch = { L: {}, R: {} };
      }
      m.bot = p.bot;
      m.color = p.color;
      playersBySlot.set(p.slot, m);
      if (p.inst === 'voice') m.g.visible = true;
      if (list.length <= 10) updateTag(p.slot - 1, p);
    }
    // 앞줄 수석과 플레이어는 더 세밀한 손과 얼굴을 씁니다.
    for (const m of musicians) {
      if (!m.g.visible && !m.slot) continue;
      const lead = isPrincipal(m.instrument, m.pos) && (list.length <= 10 || m.kind === 'conductor' || m.kind === 'voice');
      m.p.setTier(lead || (m.slot && list.length <= 10) ? 'hero' : 'mid');
    }
    // 독창자는 맡은 사람이 없으면 첫 사람만 보입니다
    S.voice.forEach((m, i) => { m.g.visible = (i === 0 && !used.has(m)) || m.slot != null; });
    S.cast.forEach((m, i) => { m.g.visible = (i < 2 && !used.has(m)) || m.slot != null; });
    conductor2.g.visible = conductor2.slot != null && (mode === 'perform' || mode === 'over');
    assistantPodium.visible = conductor2.g.visible;
    for (let i = 0; i < PSLOTS.length; i++) {
      const slot = i + 1;
      const m = playersBySlot.get(slot);
      const p = list.find((x) => x.slot === slot);
      const ring = rings[i], tag = tags[i];
      tag.sp.visible = false;
      ring.visible = Boolean(m && p);
      if (!m || !p) continue;
      ring.material.color.set(p.color);
      const wp = m.g.position;
      ring.position.set(wp.x, wp.y + .02, wp.z);
      tag.y = wp.y + (m.p.stand ? 2.34 : 1.94);
      tag.sp.position.set(wp.x, tag.y, wp.z);
    }
  }
  function updateTag(i, p) {
    const t = tags[i];
    const label = T(INSTRUMENTS[p.inst].label); // 이름표 글자: 지금 언어로(언어를 바꾸면 페이지를 새로 고침)
    const key = `${p.name}|${p.inst}|${p.color}|${label}`;
    if (t.key === key) return;
    t.key = key;
    const g = t.cv.getContext('2d');
    g.clearRect(0, 0, 256, 96);
    g.fillStyle = 'rgba(10,8,14,.82)';
    rr(g, 4, 18, 248, 62, 30);
    g.fill();
    g.fillStyle = p.color;
    rr(g, 10, 24, 70, 50, 25);
    g.fill();
    g.fillStyle = '#0b0f17';
    g.font = '400 34px Anton, Impact, sans-serif';
    g.textAlign = 'center';
    let who = String(p.name);
    let ns = 34;
    while (ns > 20 && g.measureText(who).width > 62) { ns -= 2; g.font = `400 ${ns}px Anton, "Pretendard Variable", sans-serif`; }
    if (g.measureText(who).width > 62) { while (who.length > 1 && g.measureText(who + '…').width > 62) who = who.slice(0, -1); who += '…'; }
    g.fillText(who, 45, 62);
    g.fillStyle = '#fff';
    let fs = 30;
    g.font = `800 ${fs}px "Pretendard Variable", Pretendard, sans-serif`;
    while (fs > 16 && g.measureText(label).width > 160) { fs -= 2; g.font = `800 ${fs}px "Pretendard Variable", Pretendard, sans-serif`; } // 영어 악기 이름이 길면 줄여 맞춤
    g.fillText(label, 165, 61);
    t.tex.needsUpdate = true;
  }

  function setMode(m) {
    mode = m;
    if (m !== 'perform') {
      intro = null;
      for (const seat of musicians) {
        seat.level = 0;
        seat.held?.clear();
        seat.touch.R.down = seat.touch.L.down = false;
      }
    }
    if (m === 'lobby' || m === 'practice' || m === 'select') { conductor.g.visible = false; outro = null; }
    conductor2.g.visible = conductor2.slot != null && (m === 'perform' || m === 'over');
    assistantPodium.visible = conductor2.g.visible;
  }
  function introP() {
    return new Promise((resolve) => {
      conductor.g.visible = true;
      intro = { t0: performance.now(), resolve };
    });
  }
  function skipIntro() {
    conductor.g.visible = true;
    if (intro) { const r = intro.resolve; intro = null; r(); }
    conductor.g.position.set(0, STAGE_Y + PODIUM_H, CZ);
    conductor.g.rotation.y = Math.PI;
    for (const m of musicians) m.ready = 1;
  }
  function outroP() { outro = { t0: performance.now() }; }

  // ───────── 움직임 ─────────
  // 몸 자세(앉기·서기·걷기·숨쉬기)는 사람 키트가 풀고, 여기서는 손이 따라갈 표시와 머리·허리 기울기만 움직입니다.
  const WALK = 2.9, TURN1 = 0.45, BOW = 1.7, TURN2 = 0.55;
  const WALK_Z = 1.5; // 앞줄 보면대보다 앞
  const INTRO_T = WALK + TURN1 + BOW + TURN2 + 2.3; // 줌아웃 마무리까지
  // 허리 숙이기(인사): 척추·가슴 뼈를 앞으로. 팔은 가슴과 같이 돕니다
  function bend(p, b) {
    if (b < 0.004) { p.setBone('spine', null); p.setBone('chest', null); p.setBone('neck', null); return; }
    p.setBone('spine', _q1.setFromEuler(_e1.set(b * 0.42, 0, 0)));
    p.setBone('chest', _q1.setFromEuler(_e1.set(b * 0.36, 0, 0)));
    p.setBone('neck', _q1.setFromEuler(_e1.set(b * 0.25, 0, 0)));
  }
  // 지휘자가 서서 팔을 내린 자세(IK 풀기)
  function conductorFree(p) { p.setIK('armR', null); p.setIK('armL', null); }
  function animConductor(m, t, dt) {
    const p = m.p, g = m.g, X = m.extra, B = m.body;
    // 인사 전 입장
    if (intro && m === conductor) {
      const e = (performance.now() - intro.t0) / 1000;
      const sx = -9.5;
      if (e < WALK) {
        const u = e / WALK;
        _wp.copy(g.position);
        g.position.set(lerp(sx, 0, easeIO(u)), STAGE_Y + (u > 0.88 ? PODIUM_H * ease((u - 0.88) / 0.12) : 0), lerp(WALK_Z, CZ, ease((u - 0.74) / 0.24)));
        g.rotation.y = Math.PI / 2;
        const sp = dt > 0 ? Math.hypot(g.position.x - _wp.x, g.position.z - _wp.z) / dt : 0;
        conductorFree(p);
        bend(p, 0);
        if (sp > 0.12 && u < 0.97) p.pose('walk', undefined, { speed: clamp(sp, 0.4, 2.3) });
        else p.pose('idle');
      } else if (e < WALK + TURN1) {
        const u = (e - WALK) / TURN1;
        g.position.set(0, STAGE_Y + PODIUM_H, CZ);
        g.rotation.y = lerp(Math.PI / 2, 0, easeIO(u));
        p.pose('idle');
        conductorFree(p);
      } else if (e < WALK + TURN1 + BOW) {
        const u = (e - WALK - TURN1) / BOW;
        g.rotation.y = 0;
        const b = Math.sin(clamp(u * 1.25, 0, 1) * Math.PI);
        // 오른손은 가슴에 얹고 허리를 숙여 인사
        p.setIK('armR', b > 0.05 ? X.chestR : null);
        p.setIK('armL', null);
        bend(p, b);
      } else if (e < WALK + TURN1 + BOW + TURN2) {
        const u = (e - WALK - TURN1 - BOW) / TURN2;
        g.rotation.y = lerp(0, Math.PI, easeIO(u));
        bend(p, 0);
        conductPose(m, 0, 0.3, ease(u), dt);
      } else {
        g.rotation.y = Math.PI;
        conductPose(m, 0, 0.3, 1, dt);
        if (e > INTRO_T) { const r = intro.resolve; intro = null; r(); }
      }
      return;
    }
    if (outro && m === conductor) {
      const e = (performance.now() - outro.t0) / 1000;
      if (e < 0.6) { g.rotation.y = lerp(Math.PI, 0, easeIO(e / 0.6)); conductPose(m, 0, 0, 1 - e / 0.6, dt); }
      else {
        g.rotation.y = 0;
        const b = Math.sin(clamp((e - 0.6) / 1.6, 0, 1) * Math.PI);
        // 두 팔을 벌렸다가 숙여 인사
        for (const [sd, s, sh] of [['R', -1, B.shR], ['L', 1, B.shL]]) {
          const mk = X.wide[sd];
          mk.position.set(sh.x + s * lerp(0.42, 0.18, b), sh.y - lerp(0.2, 0.5, b), sh.z + lerp(0.25, 0.12, b));
          aimOpen(mk, sd, _v1.set(s * 0.8, -0.3 - b * 0.5, 0.3), _v2.set(s * 0.1, -1, 0.2));
          p.setIK('arm' + sd, mk);
        }
        p.setHand('L', 'open');
        bend(p, b * 0.9);
      }
      return;
    }
    if (!g.visible) return;
    bend(p, 0);
    // 지휘: 사람이 하면 그 사람 지휘봉, 아니면 박에 맞춘 무늬
    const pose = m.slot != null ? batonPose.get(m.slot) : null;
    let bx, by;
    if (pose && performance.now() - pose.t < 600) { bx = clamp(pose.x / 45, -1, 1); by = clamp(pose.y / 45, -1, 1); }
    else if (songRef && mode === 'perform') { [bx, by] = patternPoint(beatPos, songRef); }
    else { bx = Math.sin(t * 0.8) * 0.1; by = 0.3 + countPrep * 0.4; }
    X.bx = lerp(X.bx ?? 0, bx, clamp(dt * 14, 0, 1));
    X.by = lerp(X.by ?? 0, by, clamp(dt * 14, 0, 1));
    conductPose(m, X.bx, X.by, 1, dt);
    m.level *= Math.exp(-dt * 3);
  }
  // 지휘 팔: 오른손(지휘봉)은 어깨 앞에서 bx·by(-1~1)를 따라 그리고, 왼손은 손바닥을 아래로 박을 받칩니다. k: 0 이면 팔을 내림
  function conductPose(m, bx, by, k, dt) {
    const p = m.p, X = m.extra, B = m.body;
    p.pose('idle');
    p.setHand('L', 'open');
    const sR = B.shR, sL = B.shL;
    X.cR.position.set(sR.x + lerp(-0.06, -0.1 + bx * 0.27, k), sR.y + lerp(-0.5, 0.1 + by * 0.24, k), sR.z + lerp(0.14, 0.44 - Math.abs(bx) * 0.06, k));
    aimStick(X.cR, _v1.set(0.18 - bx * 0.15, lerp(-0.6, 0.3 + by * 0.25, k), lerp(0.4, 1, k)));
    X.cL.position.set(sL.x + lerp(0.08, 0.1 + bx * 0.06, k), sL.y + lerp(-0.52, -0.12 + by * 0.08 + m.level * 0.15, k), sL.z + lerp(0.12, 0.36, k));
    aimOpen(X.cL, 'L', _v1.set(lerp(0.1, -0.15, k), lerp(-1, 0.05, k), lerp(0.1, 1, k)), _v2.set(lerp(1, 0.1, k), lerp(0, 1, k), -0.1));
    p.setIK('armR', X.cR, _v3.set(-1, -0.7, -0.2));
    p.setIK('armL', X.cL, _v3.set(1, -0.8, -0.2));
  }
  // 박 위치 → 지휘봉 끝(무늬). x 오른쪽, y 위(-1~1)
  const PATH = {
    4: [[0, 0.75], [0, -0.75], [-0.75, -0.35], [0.85, -0.4], [0.05, 0.8]],
    3: [[0, 0.75], [0, -0.75], [0.8, -0.38], [0.05, 0.8]],
    2: [[0, 0.75], [0, -0.75], [0.05, 0.8]],
  };
  function patternPoint(beat, song) {
    const pat = patternOf(song);
    const n = pat.length;
    const pos = ((beat % song.barLen) + song.barLen) % song.barLen;
    let k = 0;
    for (let i = 0; i < n; i++) if (pos >= pat[i][0]) k = i;
    const a = pat[k][0], b = k + 1 < n ? pat[k + 1][0] : song.barLen;
    const u = clamp((pos - a) / (b - a), 0, 1);
    const P = PATH[n] || PATH[4];
    // 박점(k+1) → 다음 박점: 튀어 올랐다 떨어지는 곡선
    const from = P[k + 1], to = P[(k + 1) % n + 1] || P[1];
    const x = lerp(from[0], to[0], easeIO(u));
    const y = lerp(from[1], to[1], u) + Math.sin(u * Math.PI) * 0.45;
    return [x, y];
  }

  function animMusician(m, t, dt) {
    const p = m.p, X = m.extra;
    const isP = m.slot != null;
    const now = performance.now();
    const note = noteStrength(m.level, (now - m.lvT) / 1000, m.held?.size ? 15 : m.hold || .15);
    const target = isP ? note : Math.max(note, sect[m.section] || 0);
    m.act = lerp(m.act || 0, target, 1 - Math.exp(-dt * (target > m.act ? 17 : 11)));
    const a = m.act * m.ready;
    const hitAge = (now - m.hitT) / 1000;
    const hit = hitAge < .25 ? Math.sin(hitAge / .25 * Math.PI) : 0;
    for (const sd of ['R', 'L']) {
      const hand = m.touch[sd];
      hand.age = hand.t != null ? (now - hand.t) / 1000 : Infinity;
      hand.press = hand.down || hand.age < (hand.duration || .085) ? 1 : Math.max(0, 1 - (hand.age - (hand.duration || .085)) / .12);
    }
    // 음악 세기만큼 좌우로 흔들기(예전 툰 단원과 같은 크기), 북은 칠 때 앞으로 살짝 숙입니다
    if (m.sw) {
      m.sw.rotation.z = Math.sin(t * 1.6 + m.phase) * 0.04 * (0.3 + a) * m.swayK;
      m.sw.rotation.x = m.kind === 'timpani' || m.kind === 'kit' || m.kind === 'glock' ? hit * 0.035 * m.ready : 0;
    }
    switch (m.kind) {
      case 'violin': case 'viola': case 'cello': case 'bass': {
        moveBow(X.stroke, dt, a);
        bowStroke(m, a, t);
        break;
      }
      case 'harp': {
        // Reach the selected string, close the fingers, then release away
        // from the plane. Each hand finishes its gesture independently.
        for (let i = 0; i < 2; i++) {
          const sd = i ? 'L' : 'R', side = i ? -1 : 1;
          const hand = m.touch[sd], age = hand.age;
          const pull = age < .34 ? Math.sin(age * Math.PI / .34) * Math.exp(-age * 3) : 0;
          const mk = X.h[sd];
          hand.reach = lerp(hand.reach || 0, hand.goal || 0, 1 - Math.exp(-dt * 20));
          mk.position.copy(X.pluck[i]).addScaledVector(X.hF, hand.reach)
            .addScaledVector(UPV, -.37 * hand.reach + .046 * pull)
            .addScaledVector(X.hN, side * (.01 + .089 * pull));
          aimOpen(mk, sd, _v1.copy(X.hF).addScaledVector(UPV, .27), _v2.copy(X.hN).multiplyScalar(side));
        }
        break;
      }
      case 'trumpet': case 'trombone': case 'horn': case 'flute': {
        // 연주가 시작되면 무릎 위에서 입술로 올립니다. 세게 불수록 벨을 조금 듭니다
        const u = ease(m.ready);
        // A seat can switch between the full and simplified performer.
        // Refresh the embouchure reference when the rig changes, then follow
        // small head motions in the same space as both hands and the horn.
        if (X.rig !== p.h) {
          X.rig = p.h;
          X.face = p.h.socket('head').getObjectByName('Blender portrait');
        }
        if (X.face && u > 0) {
          X.play.p.set(0, -.054, .095);
          X.horn.parent.worldToLocal(X.face.localToWorld(X.play.p));
        }
        X.horn.position.lerpVectors(X.rest.p, X.play.p, u);
        X.horn.quaternion.slerpQuaternions(X.rest.q, X.play.q, u);
        const breath = a * (.8 + .2 * Math.sin(4 * t + m.phase));
        if (m.kind === 'flute' && !['oboe','clarinet'].includes(m.instrument)) X.horn.rotateZ(-breath * .068);
        else X.horn.rotateX(-breath * (m.kind === 'horn' ? .06 : .108));
        if (X.valves) X.valves.forEach((v, i) => {
          const press = (X.mask & (1 << i)) && a > .02 ? 1 : 0;
          v.position.y = lerp(v.position.y, -.014 * press, 1 - Math.exp(-dt * 45));
        });
        if (X.slide) {
          const extension = X.position ?? 0;
          X.slide.position.z = lerp(X.slide.position.z, (.025 + .024 * extension) * Math.min(1, a * 3), Math.min(1, dt * 16));
        }
        break;
      }
      case 'glock': case 'timpani': case 'kit': {
        for (const sd of ['R', 'L']) {
          const target = X.strike[sd];
          if (!target) continue;
          const hand = m.touch[sd], s = sd === 'R' ? -1 : 1;
          // Back rows update every 2-3 frames. Preserve the contact pose if
          // the whole brief strike fell between two of those updates.
          const age = hand.pending && hand.age >= .035 ? .04 : hand.age;
          if (age >= .035) hand.pending = false;
          const travel = ease(age / .035);
          const arc = hand.from && travel < 1 ? Math.min(.06, hand.from.distanceTo(target) * .18) * 4 * travel * (1 - travel) : 0;
          const gap = malletGap(age, hand.vel) + arc;
          const mk = X.h[sd], normal = X.normal || UPV;
          const reach = m.kind === 'timpani' ? -.86 : hand.cym ? -.15 : -.45;
          if (hand.from) _v2.lerpVectors(hand.from, target, travel);
          else _v2.copy(target);
          // Open the elbows for the outer bars, keeping the wrists apart
          // when both mallets meet near the centre of a drum.
          _v1.set(hand.cym ? -.29 : (_v2.x - s * .28) * 1.95, reach + gap * 2.1, 1).normalize();
          if (X.normal) _v1.set(.45, -.4 + gap, 1).normalize();
          mk.position.copy(_v2).addScaledVector(normal, gap + X.tip).addScaledVector(_v1, -X.len);
          aimStick(mk, _v1);
        }
        if (X.glint) {
          const age = hitAge - .035;
          X.glint.visible = age >= 0 && age < .24;
          X.glint.material.opacity = .51 * Math.max(0, 1 - age / .24);
        }
        if (X.cym) {
          const age = Math.max(0, (now - (X.cymT ?? -1e6)) / 1000 - .035);
          X.cym.rotation.z = age < .75 ? Math.sin(45 * age) * .125 * Math.exp(-5 * age) : 0;
        }
        break;
      }
      case 'piano': {
        const K = X.keys;
        for (const sd of ['R', 'L']) {
          const s = sd === 'R' ? -1 : 1, hand = m.touch[sd];
          const mk = X.h[sd];
          const x = hand.key?.palm ?? s * .155;
          const k = 1 - Math.exp(-dt * 26);
          hand.x = lerp(hand.x ?? x, x, k);
          const press = hand.press * m.ready;
          // The middle fingers extend farther when curled. Reach behind the
          // white-key fronts for accidentals and ease into contact on attack.
          const detailed = p.tier === 'hero';
          const long = hand.finger === 1 || hand.finger === 2;
          const height = detailed ? (long ? .065 : .05) : .047;
          const raised = hand.key?.black ? 1 : 0;
          const depth = raised * (detailed ? .045 : .018) + (detailed && hand.finger === 3 ? .018 : 0);
          const lift = hand.age < .06 ? .009 * (1 - hand.age / .06) ** 2 : 0;
          hand.depth = lerp(hand.depth ?? depth, depth, k);
          hand.height = lerp(hand.height ?? height, height + .012 * raised, k);
          mk.position.set(hand.x, K.y + hand.height + .021 * (1 - press) + lift, K.z - .04 + hand.depth);
          aimOpen(mk, sd, _v1.set(-s * .155, -.29, 1), _v2.set(s * .14, 1, .29));
        }
        break;
      }
      case 'castanets': {
        const c = hit, u = ease(m.ready);
        for (const [sd, s, sh] of [['R', -1, m.body.shR], ['L', 1, m.body.shL]]) {
          const mk = X.h[sd];
          // 머리 높이 앞 양옆으로 손을 들고, 칠 때 안으로 모읍니다
          mk.position.set(sh.x + s * lerp(0.06, 0.2 - c * 0.07, u), sh.y + lerp(-0.6, 0.26, u), sh.z + lerp(0.1, 0.24, u));
          aimOpen(mk, sd, _v1.set(s * 0.15 * u, lerp(-1, 1, u), lerp(0.1, 0.25, u)), _v2.set(s * lerp(1, 0.55, u), 0, lerp(0, -0.85, u)));
        }
        break;
      }
      case 'voice': {
        const open = clamp(a * 1.4, 0, 1);
        const lift = open * (.64 + .12 * Math.sin(t * 1.6 + m.phase));
        m.sing = open;
        const vowel = .84 + .16 * Math.cos(beatPos * Math.PI * 3 + m.phase);
        m.p.h.sing?.(open * vowel);
        const B = m.body;
        for (const [sd, s, sh] of [['R', -1, B.shR], ['L', 1, B.shL]]) {
          const mk = X.h[sd];
          // 가슴 앞에서 모은 손 → 노래할수록 앞 양옆으로 벌리며 손바닥을 위로
          // (쉴 때 두 손을 4cm 띄워 둡니다. 손가락을 깍지 끼듯 겹치면 멀리서 갈퀴처럼 보입니다)
          mk.position.set(lerp(B.chest.x + s * 0.07, sh.x + s * .19, lift), lerp(B.chest.y - 0.2, sh.y - .16 + .05*s, lift), lerp(B.chest.z + 0.25, sh.z + .33, lift));
          aimOpen(mk, sd, _v1.set(lerp(-s * 0.5, s * 0.5, open), lerp(0.4, 0.1, open), lerp(0.5, 0.85, open)), _v2.set(lerp(s * 0.2, 0, open), lerp(0, -1, open), lerp(1, 0.1, open)));
        }
        break;
      }
      default: break;
    }
    perform(m, t, beatPos, a, hit);
  }

  // ───────── 카메라 ─────────
  // 연주 화면: 위 막대와 아래 악보 칸 사이에 악단이 꽉 차게(객석 가운데 높은 자리에서)
  const WIDE = { pos: new THREE.Vector3(0, 5.32, 16.2), look: new THREE.Vector3(0, 1.96, -3.2) };
  const _p = new THREE.Vector3(), _l = new THREE.Vector3();
  // [시작 x,y,z, 끝 x,y,z, 보는 곳 x,y,z]
  const SECTION_SHOTS = [
    [-1.16, 2.92, 2.84, -1.31, 2.86, 1.72, -2.39, 1.91, -0.72], // 바이올린
    [-2.6, 3.9, -1.6, 2.6, 3.9, -1.6, 0, 2.5, -6.6], // 금관
    [6.6, 3.0, 4.0, 4.4, 2.8, 3.4, 6.4, 2.1, -1.0], // 하프·첼로·베이스
    [-1.5, 4.4, -3.4, 2.2, 4.4, -3.6, 1.2, 2.8, -8.8], // 타악
    [-10.2, 2.9, 3.6, -8.4, 2.7, 4.4, -7.0, 1.9, 0.2], // 피아노
  ];
  function closePlayerFor(t) {
    if (mode !== 'perform' || intro || outro || playersBySlot.size > 10) return null;
    // In larger groups split the section and solo shots among the players.
    const crowded = playersBySlot.size >= 4;
    const start = crowded ? 6 : 14, cycle = crowded ? 16 : 28;
    if (t % cycle < start || t % cycle >= (crowded ? 12 : 22)) return null;
    const players = [...playersBySlot.values()].filter((m) => m && m.g.visible);
    return players.length ? players[Math.floor(t / cycle) % players.length] : null;
  }
  // 개발용: ?cam=x,y,z,lx,ly,lz 로 카메라를 고정해 같은 자리에서 모형을 비교합니다
  const DBG_CAM = (new URLSearchParams(location.search).get('cam') || '').split(',').map(Number);
  function cameraFor(t) {
    if (DBG_CAM.length >= 6 && DBG_CAM.every(Number.isFinite)) {
      _p.set(DBG_CAM[0], DBG_CAM[1], DBG_CAM[2]); _l.set(DBG_CAM[3], DBG_CAM[4], DBG_CAM[5]);
      if (DBG_CAM[6] && camera.fov !== DBG_CAM[6]) { camera.fov = DBG_CAM[6]; camera.updateProjectionMatrix(); }
      return;
    }
    if (intro) {
      const e = (performance.now() - intro.t0) / 1000;
      const cp = conductor.g.position;
      const zoomStart = WALK + TURN1 + BOW * 0.55;
      const close = { pos: new THREE.Vector3(cp.x * 0.85 + 1.1, STAGE_Y + 1.75, cp.z + 4.4), look: new THREE.Vector3(cp.x + 0.15, STAGE_Y + 1.25, cp.z) };
      if (e < zoomStart) { _p.copy(close.pos); _l.copy(close.look); }
      else {
        const u = easeIO((e - zoomStart) / (INTRO_T - zoomStart));
        _p.lerpVectors(close.pos, WIDE.pos, u);
        _p.y += Math.sin(u * Math.PI) * 1.4;
        _l.lerpVectors(close.look, WIDE.look, u);
      }
      return;
    }
    if (mode === 'perform') {
      if (playersBySlot.size > 10) {
        _p.set(Math.sin(t*.075) * 2.8, 6.34 + Math.sin(t*.07)*.35, 17.1);
        _l.set(0,1.86,-3.2);
        return;
      }
      _p.set(WIDE.pos.x + Math.sin(t * 0.07) * 1.6, WIDE.pos.y + Math.sin(t * 0.05) * 0.3, WIDE.pos.z - 0.8);
      _l.copy(WIDE.look);
      // Brief, gentle cutaways show the active player's performance; the score
      // HUD stays in its fixed screen-space position and keeps animating.
      // 사이사이 악기군을 천천히 훑는 장면(현 → 금관 → 타악 → 하프·베이스 → 피아노)
      const c28 = t % 28;
      if (playersBySlot.size < 4 && !outro && c28 >= 3 && c28 < 9) {
        const S0 = SECTION_SHOTS[Math.floor(t / 28) % SECTION_SHOTS.length], u = (c28 - 3) / 6;
        _p.set(lerp(S0[0], S0[3], u), lerp(S0[1], S0[4], u), lerp(S0[2], S0[5], u));
        _l.set(S0[6], S0[7], S0[8]);
      }
      const m = closePlayerFor(t);
      if (m) {
        // 연주자 앞쪽 위에서 내려다봅니다. 옆으로는 객석 쪽으로 비켜서 지휘자·앞줄 단원·보면대에 가리지 않게 합니다
        const facing = m.g.rotation.y, fx = Math.sin(facing), fz = Math.cos(facing);
        const sg = -Math.sin(facing) >= 0 ? 1 : -1, sx = Math.cos(facing) * sg, sz = -Math.sin(facing) * sg;
        const front = { piano: 1.5, bass: 3.25, glock: 3.12, cello: 2.91, flute: 2.26 }[m.kind] ?? 1.9;
        const side = { piano: 1.7, flute: .36, bass: 1.24, glock: .36, cello: .62 }[m.kind] ?? 1.25;
        const drift = Math.sin(t * .35) * .2;
        _p.set(m.g.position.x + fx * front + sx * (side + drift), m.g.position.y + (m.kind === 'glock' ? 3.38 : m.p.stand ? 2.18 : 1.9), m.g.position.z + fz * front + sz * (side + drift));
        const focus = { glock: .79, flute: .96, bass: .99, cello: .68 }[m.kind] ?? (m.p.stand ? 1.3 : 1.02);
        _l.set(m.g.position.x + fx * .15, m.g.position.y + focus, m.g.position.z + fz * .15);
      }
      return;
    }
    if (mode === 'over') {
      _p.set(Math.sin(t * 0.1) * 3, 5.2, 15.5);
      _l.set(0, 2.6, -1.5);
      return;
    }
    // 대기실: 천천히 돌아보기
    const a = Math.sin(t * 0.05) * 0.235;
    _p.set(Math.sin(a) * 17 + 2.2, 5.28, Math.cos(a) * 17.4 - 1.6);
    _l.set(mode === 'lobby' ? -2.55 : 0, 2.4, -3.2);
  }

  // ───────── 그리기 ─────────
  let frameN = 0, stageEnergy = 0;
  const _frus = new THREE.Frustum(), _pm = new THREE.Matrix4(), _sph = new THREE.Sphere(new THREE.Vector3(), 1.6);
  function render(dt, now) {
    const t = (now - t0) / 1000;
    // 조명 분위기
    const want = mode === 'perform' ? { key: 1, house: 0.18, rim: 1 } : mode === 'over' ? { key: 1.05, house: 0.55, rim: 0.9 } : { key: 0.82, house: 0.77, rim: 0.72 };
    for (const k of Object.keys(lightMix)) lightMix[k] = lerp(lightMix[k], want[k], clamp(dt * 1.6, 0, 1));
    let level = 0, sections = 0;
    for (const m of musicians) {
      if (!m.g.visible || m.kind === 'conductor') continue;
      level += m.act || 0;
      sections++;
    }
    const volume = Math.min(1, 2.9 * level / Math.max(1, sections));
    stageEnergy = lerp(stageEnergy, volume, 1 - Math.exp(-dt * (volume > stageEnergy ? 1.8 : .7)));
    salon.update(t, lightMix.key);
    keys.forEach((s, i) => { s.intensity = (i === 1 ? 33 : i === 2 ? 19 : 23) * lightMix.key * (1 + .09 * stageEnergy); });
    rim.intensity = (37 + 13 * stageEnergy) * lightMix.rim;
    soloFills.forEach((l, k) => { l.intensity = S.voice.some((m) => m.g.visible && (m.g.position.x > 0) === (k === 0)) ? 10 * lightMix.key : 0; });
    hemi.intensity = 0.18 + 0.18 * lightMix.house;
    // 사람이 오르간을 치면 뒤 벽 파이프가 그 세기만큼 더 밝아집니다
    organGlow.intensity = 1.4 + 3.5 * lightMix.key + (S.organ[0].slot != null ? 12 * clamp(S.organ[0].act || 0, 0, 1) : 0);
    for (const c of chandeliers) c.material.color.setRGB(1, 0.886, 0.69).multiplyScalar(0.8 + 2.2 * lightMix.house); // 1 넘는 밝기라 빛 번짐
    for (const cm of crowdMats) cm.color.setScalar(0.007 + 0.13 * Math.pow(lightMix.house, 1.8)); // 연주 중엔 객석 조명을 내려 관객은 무대 빛에 비친 윤곽만
    const closePlayer = closePlayerFor(t);
    // Use the same follow spot for the soloist, keeping the light count fixed.
    if (intro || outro) {
      follow.intensity = lerp(follow.intensity, 23, clamp(dt * 3, 0, 1));
      follow.target.position.copy(conductor.g.position);
    } else if (closePlayer) {
      follow.target.position.copy(closePlayer.g.position);
      follow.target.position.y += closePlayer.p.stand ? 1.35 : 1.08;
      follow.intensity = lerp(follow.intensity, 11 + stageEnergy * 3, 1 - Math.exp(-dt * 3));
    } else follow.intensity = lerp(follow.intensity, 0, clamp(dt * 2, 0, 1));
    // 구역 소리 세기 줄이기
    for (const k of Object.keys(sect)) sect[k] *= Math.exp(-dt * 2.4);
    // 단원 준비 자세(연주 시작 전엔 악기를 내리고 있음)
    const ready = mode === 'perform' ? (intro ? ease(((performance.now() - intro.t0) / 1000 - (WALK + TURN1 + BOW)) / 1.5) : 1) : mode === 'over' ? 0.4 : 0.15;
    // 사람 자세 풀기는 CPU 를 씁니다. hero는 매 프레임, 나머지는 두 프레임에 한 번(번갈아),
    // 화면 밖에 있는 사람은 건너뜁니다(쌓인 시간은 다음에 한꺼번에). 악기·활도 그 사람과 같은 박자로 움직여 손과 어긋나지 않습니다.
    frameN++;
    _frus.setFromProjectionMatrix(_pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (let i = 0; i < musicians.length; i++) {
      const m = musicians[i];
      if (!m.g.visible) continue;
      m.dtAcc = Math.min(0.25, (m.dtAcc || 0) + dt);
      const hero = m.p.tier === 'hero';
      if (!hero && (frameN + i) % (playersBySlot.size > 18 ? 3 : 2)) continue;
      if (!hero && m.g.visible) {
        _sph.center.set(0, 1.0, 0).applyMatrix4(m.g.matrixWorld);
        if (!_frus.intersectsSphere(_sph)) continue;
      }
      const d = m.dtAcc;
      m.dtAcc = 0;
      if (m.kind === 'conductor') {
        animConductor(m, t, d);
        perform(m, t, beatPos, m.level, 0);
      } else {
        m.ready = lerp(m.ready, ready, clamp(d * 3, 0, 1));
        animMusician(m, t, d);
      }
      // 손 표시를 옮긴 뒤 자세를 풉니다(숨은 사람은 건너뜀)
      if (m.g.visible) {
        m.p.h.update(d);
        // 지휘봉을 움직일 때 시선도 악기군 쪽으로 옮깁니다. 인사·입퇴장 자세는 보존합니다.
        if (m.kind === 'conductor' && mode === 'perform' && !intro && !outro) {
          const turn = (m.extra.bx || 0) * .17 + Math.sin(t * .83) * .065;
          m.p.h.bones.head.quaternion.multiply(_q1.setFromEuler(_e1.set(.025 - (m.extra.by || 0) * .042, turn, -.18 * turn)));
        }
        // 독창자: 노래 세기만큼 고개·가슴을 뒤로 젖힙니다. 풀린 자세 위에 곱하므로(update 가 매번 새로 씀) 쌓이지 않고 IK 도 그대로입니다
        if (m.kind === 'voice' && m.sing > 0.01) {
          const B = m.p.h.bones;
          B.head.quaternion.multiply(_q1.setFromEuler(_e1.set(-m.sing * 0.15, 0, 0)));
          B.chest.quaternion.multiply(_q1.setFromEuler(_e1.set(-m.sing * 0.06, 0, 0)));
        }
      }
    }
    // 사람 자리 조명·고리
    const cutaway = playersBySlot.size < 4 && mode === 'perform' && !outro && t % 28 >= 3 && t % 28 < 9;
    for (let i = 0; i < PSLOTS.length; i++) {
      const m = playersBySlot.get(i + 1);
      if (!m) continue;
      const lv = clamp(m.act || 0, 0, 1);
      const wide = m.g.visible && !intro && !closePlayer && !cutaway && mode === 'perform';
      const ring = rings[i];
      ring.visible = wide && playersBySlot.size <= 10;
      ring.material.opacity = .23 + .44 * lv;
      tags[i].sp.visible = wide && playersBySlot.size <= 10;
      tags[i].sp.position.y = tags[i].y ?? tags[i].sp.position.y;
    }
    // 반짝
    for (const s of sparks) {
      s.t += dt;
      const a = s.pts.geometry.attributes.position;
      if (s.t > 1.2) { s.pts.visible = false; continue; }
      s.pts.visible = true;
      for (let k = 0; k < a.count; k++) {
        a.array[k * 3] += s.vel[k * 3] * dt;
        a.array[k * 3 + 1] += s.vel[k * 3 + 1] * dt;
        a.array[k * 3 + 2] += s.vel[k * 3 + 2] * dt;
        s.vel[k * 3 + 1] -= dt * 1.2;
      }
      a.needsUpdate = true;
      s.pts.material.opacity = 1 - s.t / 1.2;
    }
    cameraFor(t);
    // 카메라가 단원 몸을 통과하지 않도록 장면이 멀리 떨어졌을 때는 직접 전환합니다.
    const cut = camState.pos.distanceToSquared(_p) > 24;
    const k = cut || intro || DBG_CAM.length >= 6 ? 1 : 1 - Math.exp(-dt * 2.8);
    camState.pos.lerp(_p, k);
    camState.look.lerp(_l, k);
    camera.position.copy(camState.pos);
    camera.lookAt(camState.look);
    // 카메라가 단원을 스칠 때 이름표가 화면을 가리지 않게 폭을 제한합니다.
    camera.updateMatrixWorld();
    const placed = []; // 먼저 놓은 이름표의 화면 자리. 겹치면 위로 올립니다.
    const tanHalf = Math.tan(camera.fov * Math.PI / 360);
    for (const tag of tags) {
      if (!tag.sp.visible) continue;
      const depth = -_v1.copy(tag.sp.position).applyMatrix4(camera.matrixWorldInverse).z;
      const width = Math.min(2.1, depth * 0.148);
      tag.sp.visible = depth > 5;
      if (!tag.sp.visible) continue;
      tag.sp.scale.set(width, width * 3 / 8, 1);
      const hw = width * .5 / (depth * tanHalf * camera.aspect), hh = width * .13 / (depth * tanHalf);
      for (let lift = 0; lift < 10; lift++) {
        _v1.copy(tag.sp.position).project(camera);
        if (!placed.some((q) => Math.abs(q.x - _v1.x) < q.hw + hw && Math.abs(q.y - _v1.y) < q.hh + hh)) break;
        tag.sp.position.y += width * .14;
      }
      _v1.copy(tag.sp.position).project(camera);
      placed.push({ x: _v1.x, y: _v1.y, hw, hh });
    }
    composer.render(dt);
  }

  // ───────── 바깥에서 부르는 것 ─────────
  function reachKey(m, midi) {
    const hand = m.touch[pianoSide(midi)];
    hand.key = pianoFingering(midi, m.extra.keys.width || 1.224, hand.x);
    hand.finger = hand.key.finger;
  }
  function playMotion(m, kind, d, now) {
    const X = m.extra;
    const midi = Number.isFinite(d.m) ? d.m : 60;
    const vel = clamp(d.vel || .7, .2, 1);
    if (kind !== 'slur') {
      m.hitT = now;
      m.hitArm = -m.hitArm;
    }
    if (X.stroke) {
      X.stroke.note = bowNote(INSTRUMENTS[m.instrument].open, midi, d.str);
      if (kind !== 'slur') X.stroke.dir = d.dir === 1 || d.dir === -1 ? d.dir : -X.stroke.dir;
    } else if (X.horn) {
      const mask = m.kind === 'flute' ? fluteKeys(midi) : valvesFor(midi);
      X.mask = Number.isFinite(d.vl) ? d.vl : mask;
      if (X.slide) X.position = Number.isFinite(d.vl) ? clamp(d.vl, 0, 6) : slideFor(midi);
    } else if (X.strike) {
      let bar;
      if (m.kind === 'glock') {
        const key = m.instrument === 'marimba' ? 79 + (midi - 43) % 24 : midi;
        bar = glockBar(key);
        m.hitArm = bar.x <= 0 ? 1 : -1;
      }
      const cym = X.cym && [42, 44, 46, 49, 51, 55, 57, 59].includes(midi);
      if (cym || X.normal) m.hitArm = 1;
      if (m.kind === 'timpani') m.hitArm = midi < 42 ? 1 : -1;
      const sd = m.hitArm > 0 ? 'R' : 'L';
      const hand = m.touch[sd], point = X.strike[sd];
      hand.t = now;
      hand.pending = true;
      hand.vel = vel;
      hand.cym = cym;
      if (bar || X.cym) {
        hand.from ??= V3();
        hand.from.copy(point);
      }
      if (bar) {
        const top = bar.y + (m.instrument === 'marimba' ? .006 : 0);
        point.set(bar.x * X.width, top, bar.z);
        X.glint.position.set(point.x, top + .002, bar.z);
        X.glint.scale.z = bar.length;
      } else if (cym) {
        X.cymT = now;
        point.set(-.318, 1.252, .348);
      } else if (X.cym) {
        point.set(sd === 'R' ? -.055 : .055, .727, .365);
      }
    } else if (m.kind === 'piano' || m.kind === 'harp') {
      const sd = m.kind === 'piano' ? pianoSide(midi) : midi >= 60 ? 'R' : 'L';
      const hand = m.touch[sd];
      hand.t = now;
      hand.duration = d.duration;
      if (m.kind === 'piano') {
        if (m.slot != null && !m.bot && kind === 'key') {
          m.held.add(midi);
          hand.down = true;
        }
        reachKey(m, midi);
      } else {
        hand.finger = Math.abs(Math.round(midi) - 60) % 4;
        hand.goal = clamp((60 - midi) * .0065, -.065, .067);
      }
    }
    if (kind !== 'slur') m.level = vel;
    m.hold = d.duration ?? (kind === 'bow' || kind === 'blow' || kind === 'sing' || kind === 'slur' ? .38 : .13);
    m.lvT = now;
  }
  function playerAct(slot, kind, d) {
    const m = playersBySlot.get(slot);
    if (!m) return;
    if (kind === 'release') {
      if (m.held) {
        if (d.m == null) m.held.clear();
        else m.held.delete(d.m);
        m.touch.R.down = m.touch.L.down = false;
        // Releasing the last key in a chord can leave an earlier key held
        // by the same hand. Move back to it without producing another note.
        let remaining;
        for (const key of m.held) {
          const side = pianoSide(key);
          m.touch[side].down = true;
          if (side === pianoSide(d.m)) remaining = key;
        }
        if (remaining != null) reachKey(m, remaining);
        if (m.held.size) return;
      }
      m.level = m.lvT = 0;
      return;
    }
    const now = performance.now();
    if (kind === 'beat') { m.level = Math.min(1, d.size ? d.size / 40 : .6); m.lvT = now; return; }
    playMotion(m, kind, d, now);
  }
  function playerLevel(slot, lv, direction) {
    const m = playersBySlot.get(slot);
    if (!m) return;
    if (m.extra.stroke && (direction === 1 || direction === -1)) m.extra.stroke.dir = direction;
    m.level = clamp(lv, 0, 1);
    m.lvT = performance.now();
  }
  function judgeFx(slot, j) {
    if (j !== 'perfect' || playersBySlot.size > 10) return;
    const m = playersBySlot.get(slot);
    if (!m) return;
    const s = sparks[slot - 1];
    if (!s || s.t < 0.15) return;
    s.t = 0;
    const wp = new THREE.Vector3();
    m.g.getWorldPosition(wp);
    const a = s.pts.geometry.attributes.position;
    for (let k = 0; k < a.count; k++) {
      a.array[k * 3] = wp.x; a.array[k * 3 + 1] = wp.y + 1.5; a.array[k * 3 + 2] = wp.z;
      const th = rand() * Math.PI * 2, sp = 0.6 + rand() * 1.4;
      s.vel[k * 3] = Math.cos(th) * sp; s.vel[k * 3 + 1] = 1 + rand() * 1.6; s.vel[k * 3 + 2] = Math.sin(th) * sp;
    }
    s.pts.material.color.set(m.color || 0xffd23a).lerp(new THREE.Color(0xffd23a), 0.5);
  }
  function section(track, vel = 0.8, dur, midi) {
    if (!(track in sect)) return;
    sect[track] = Math.max(sect[track], .35 + vel * .65);
    const now = performance.now();
    // Backing players follow the same note targets as a live phone. Fold
    // parts into the playable register of the section doubling the melody.
    for (const m of musicians) {
      if (m.section !== track || m.slot != null || !m.g.visible) continue;
      let note = midi;
      if (Number.isFinite(note)) {
        if (m.kind === 'glock' && m.instrument !== 'marimba') note = 85 + note % 12;
        else if (m.kind === 'cello' && note >= 60) note -= 12;
        else if (m.kind === 'timpani') note = 36 + note % 12;
      }
      playMotion(m, m.kind, { m: note, vel, duration: dur }, now);
    }
  }

  return {
    canvas,
    renderer,
    resize,
    render,
    setMode,
    setPlayers,
    intro: introP,
    skipIntro,
    outro: outroP,
    beat() {},
    countBeat(i) { countPrep = 1; conductor.level = 0.6 + (i === 0 ? 0.3 : 0); },
    section,
    playerAct,
    playerLevel,
    baton(slot, x, y) { batonPose.set(slot, { x, y, t: performance.now() }); },
    judge: judgeFx,
    setTempo(b, song, lead) { beatPos = b; songRef = song; humanLeader = lead; },
    get musicians() { return musicians; },
    // 개발용: 카메라를 바로 옮김(?cam= 과 같은 값). 빈 배열이면 원래 카메라로
    debugCam(a) { DBG_CAM.length = 0; if (a) DBG_CAM.push(...a); },
    get introLength() { return INTRO_T; },
  };
}

function rr(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

// 무대 나무 판자 무늬(캔버스)
function makePlankTexture() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 1024;
  const g = cv.getContext('2d');
  const n = 24;
  const w = 1024 / n;
  let s = 7;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < n; i++) {
    let y = -r() * 400;
    while (y < 1024) {
      const len = 260 + r() * 420;
      const l = 30 + r() * 10;
      g.fillStyle = `hsl(${24 + r() * 8}, ${48 + r() * 12}%, ${l}%)`;
      g.fillRect(i * w, y, w, len);
      g.strokeStyle = 'rgba(0,0,0,.25)';
      g.lineWidth = 2;
      g.strokeRect(i * w + 1, y, w - 2, len);
      for (let k = 0; k < 6; k++) {
        g.strokeStyle = `rgba(40,18,6,${0.08 + r() * 0.1})`;
        g.lineWidth = 1;
        g.beginPath();
        const x = i * w + 4 + r() * (w - 8);
        g.moveTo(x, y);
        g.bezierCurveTo(x + (r() - 0.5) * 6, y + len * 0.3, x + (r() - 0.5) * 6, y + len * 0.6, x + (r() - 0.5) * 4, y + len);
        g.stroke();
      }
      y += len;
    }
  }
  return new THREE.CanvasTexture(cv);
}

// 음향판 무늬목: 세로 결(밝은 바탕이라 판마다 인스턴스 색이 곱해짐)과 판마다 세로 골 셋. bump 는 골이 어두운 회색 그림
function makeVeneerTexture() {
  const W = 128, H = 1024;
  const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
  const cv = mk(), bv = mk();
  const g = cv.getContext('2d'), b = bv.getContext('2d');
  let s = 911;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.fillStyle = '#e9e2da'; g.fillRect(0, 0, W, H);
  b.fillStyle = '#b4b4b4'; b.fillRect(0, 0, W, H);
  // 결: 물결치는 세로 줄 여러 겹
  for (let k = 0; k < 70; k++) {
    const x0 = r() * W, amp = 2 + r() * 5, f = 0.004 + r() * 0.01, ph = r() * 6;
    const dark = r() < 0.5;
    g.strokeStyle = dark ? `rgba(70,35,15,${0.05 + r() * 0.12})` : `rgba(255,240,220,${0.05 + r() * 0.1})`;
    g.lineWidth = 0.6 + r() * 2.2;
    g.beginPath();
    for (let y = 0; y <= H; y += 16) { const x = x0 + Math.sin(y * f + ph) * amp; if (y) g.lineTo(x, y); else g.moveTo(x, y); }
    g.stroke();
  }
  // 세로 골(판 하나에 셋): 범프로만 둥글게 파고 색은 아주 조금
  for (const u of [0.25, 0.5, 0.75]) {
    const x = u * W;
    const gr = b.createLinearGradient(x - 6, 0, x + 6, 0);
    gr.addColorStop(0, '#b4b4b4'); gr.addColorStop(0.35, '#6a6a6a'); gr.addColorStop(0.5, '#4a4a4a'); gr.addColorStop(0.65, '#8a8a8a'); gr.addColorStop(1, '#b4b4b4');
    b.fillStyle = gr; b.fillRect(x - 6, 0, 12, H);
    g.fillStyle = 'rgba(60,28,10,.12)'; g.fillRect(x - 2, 0, 4, H);
  }
  const t = new THREE.CanvasTexture(cv);
  t.anisotropy = 4;
  t.userData.bump = new THREE.CanvasTexture(bv);
  return t;
}

// 무대·단 옆면 판: 짙은 나무 바탕에 가로 결, 1.6m 마다 세로 이음매, 위쪽 걸레받이 띠
function makePanelTexture() {
  const W = 512, H = 384;
  const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
  const cv = mk(), bv = mk();
  const g = cv.getContext('2d'), b = bv.getContext('2d');
  let s = 4242;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.fillStyle = '#5a3a2a'; g.fillRect(0, 0, W, H);
  b.fillStyle = '#9a9a9a'; b.fillRect(0, 0, W, H);
  for (let k = 0; k < 90; k++) {
    const y0 = r() * H, amp = 1 + r() * 3, f = 0.01 + r() * 0.02, ph = r() * 6;
    g.strokeStyle = r() < 0.6 ? `rgba(25,10,4,${0.08 + r() * 0.15})` : `rgba(180,120,80,${0.05 + r() * 0.08})`;
    g.lineWidth = 0.6 + r() * 2;
    g.beginPath();
    for (let x = 0; x <= W; x += 16) { const y = y0 + Math.sin(x * f + ph) * amp; if (x) g.lineTo(x, y); else g.moveTo(x, y); }
    g.stroke();
  }
  // 세로 이음매(양끝)
  for (const x of [0, W]) { g.fillStyle = 'rgba(10,4,2,.8)'; g.fillRect(x - 3, 0, 6, H); b.fillStyle = '#1a1a1a'; b.fillRect(x - 3, 0, 6, H); }
  const t = new THREE.CanvasTexture(cv);
  t.anisotropy = 4;
  t.userData.bump = new THREE.CanvasTexture(bv);
  return t;
}
