// 버거 크루 3D 장면: 그리는 쪽만 맡습니다(규칙은 sim.mjs). sim 상태를 매 화면 읽고, 걸음마다 나온 사건(events)으로 날아가는 아이템·효과를 만듭니다.
// 렌더러: ACES 톤 매핑, sRGB, PCF 부드러운 그림자, RoomEnvironment 반사. 반복 아이템(패티·버거·돈 뭉치·동전)은 InstancedMesh 하나씩.
// 사람은 actors.js API 로만 다룹니다. 개발용: ?cam=x,y,z,lx,ly,lz[,fov] 로 카메라 고정, ?low 는 가벼운 그림.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as M from './models.js';
import { finishRoom, plantStreet, finishFood } from './finish.js';
import { buildRoom, buildEquipment, buildOutside, buildGrill, buildGrillSite, buildIsland, buildIslandSite, buildRegister, buildCashTable, buildDrive, buildDriveSite } from './shop.js';
import { createActorSystem } from './actors.js';
import { createChain, stepChain } from './sway.mjs';
import { STATIONS, PADS, RING, SPAWNS, CASHIER_POST, DOOR, SEATS, CAR_STOPS } from './layout.mjs';
import { PLAYER_COLORS } from '/common/settings.js';

const PI = Math.PI;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const H = { patty: 0.08, burger: 0.27, bundle: 0.06 }; // 쌓는 간격(영웅 크기)
const SLOT_COLOR = (s) => PLAYER_COLORS[s] || '#ffffff';
const PAD_ICON = { carry: 'tray', speed: 'sneaker', heat: 'flame', asm: 'hands', hire: 'person', shop: 'bun' };
const iconOf = (up) => (up === 'neon' ? 'neon' : up.startsWith('carry') ? 'tray' : up.startsWith('speed') ? 'sneaker' : up.startsWith('heat') ? 'flame' : up.startsWith('asm') ? 'hands' : up.startsWith('cashier') || up.startsWith('runner') ? 'person' : up === 'recipe' ? 'bun' : up.startsWith('grill') ? 'grill' : up === 'assembly2' ? 'island' : up === 'register2' ? 'register' : up === 'drive' ? 'car' : 'tray');
const ZERO_M = new THREE.Matrix4().makeScale(0, 0, 0);
const BUILD_OF = { grill2: 'G2', grill3: 'G3', assembly2: 'A2', register2: 'R2', drive: 'DT' };
void PAD_ICON;

export function createScene(canvas, { low = false } = {}) {
  const params = new URLSearchParams(location.search);
  // ================================================================
  // 렌더러·카메라·빛
  // ================================================================
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(low ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.9; // 하루가 지나며 0.8 까지(updateLight)
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.info.autoReset = false;
  const scene = new THREE.Scene();
  // 바탕: 위·아래 두 색 그라데이션(하루가 지나며 노을 쪽으로; updateLight). 화면 전체 사각형 하나, 맨 먼저 그림
  scene.background = null;
  const bgU = { uTop: { value: new THREE.Color('#F3E4CC') }, uBot: { value: new THREE.Color('#E9C9A0') } };
  const bg = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: bgU, depthTest: false, depthWrite: false, toneMapped: false,
    vertexShader: 'varying float vY; void main(){ vY = position.y * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.9999, 1.0); }',
    fragmentShader: 'uniform vec3 uTop; uniform vec3 uBot; varying float vY; void main(){ gl_FragColor = vec4(mix(uBot, uTop, vY), 1.0); }'
  }));
  bg.frustumCulled = false; bg.renderOrder = -100;
  scene.fog = new THREE.Fog(new THREE.Color('#ecd3ae'), 38, 75);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const roomLights = new RoomEnvironment();
  const roomEnv = pmrem.fromScene(roomLights, 0.04);
  scene.environment = roomEnv.texture;
  roomLights.dispose();
  pmrem.dispose();
  scene.environmentIntensity = 0.35; // 리뷰 1: 0.5 는 바닥·벽이 하얗게 떠 보였음

  const FOV = 40;
  const camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.5, 120);
  const CAM = { pos: new THREE.Vector3(-0.8, 20, 15.5), look: new THREE.Vector3(-0.8, 0, -0.3) };
  const DBG = (params.get('cam') || '').split(',').map(Number);
  let pinned = DBG.length >= 6 && DBG.slice(0, 6).every(Number.isFinite);
  let pinnedFov = pinned && Number.isFinite(DBG[6]) ? DBG[6] : null;
  let camArr = pinned ? DBG : null;
  camera.position.copy(CAM.pos);
  camera.lookAt(CAM.look);

  scene.add(bg);
  const hemi = new THREE.HemisphereLight('#FFF6E8', '#C79F7A', 0.3); // 채우는 빛은 낮추고 키 빛을 올려 그림자·깊이를 살림
  scene.add(hemi);
  const KEY_I = 2.09;
  const key = new THREE.DirectionalLight('#FFF1DC', KEY_I);
  key.position.set(-9, 13, 5);
  key.target.position.set(0, 0, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(low ? 1024 : 2048, low ? 1024 : 2048);
  const sc = key.shadow.camera;
  sc.left = -16; sc.right = 16; sc.top = 12; sc.bottom = -12; sc.near = 2; sc.far = 40;
  key.shadow.bias = -0.0004; key.shadow.normalBias = 0.03; key.shadow.radius = 2; // 바닥에 닿는 그림자를 진하게
  scene.add(key, key.target);
  const pend = new THREE.PointLight('#FFC98A', 3.1, 6, 2); pend.position.set(5.0, 2.3, -1.0); scene.add(pend);
  if (!low) {
    for (const [x, y, z, watts, tint] of [
      [-6, 2.03, -5.2, 6.7, '#ffd099'], [-4.8, 3.8, -.6, 7.4, '#fff5dc'],
      [8, 3.3, 3.7, 7.6, '#ffbf76'], [8.7, 2.6, -5.8, 6.1, '#fff0c6']
    ]) {
      const light = new THREE.PointLight(tint, watts, 5.8, 2);
      light.position.set(x, y, z);
      scene.add(light);
    }
  }
  const grillLights = ['G1', 'G2', 'G3'].map((id) => { const l = new THREE.PointLight('#FF9A4A', 0.7, 3.5, 2); l.position.set(STATIONS[id].x, 1.4, -5.6); scene.add(l); return l; });

  // ================================================================
  // 무늬·재질
  // ================================================================
  const T = {
    kitchen: M.texKitchenFloor(), oak: M.texHerringbone(), subway: M.texSubway(), plaster: M.texPlaster(), butcher: M.texButcher(), marble: M.texMarble(),
    bill: M.texBill(), menu: M.texMenu(), sign: M.texSign(), griddle: M.texGriddle(), brushed: M.texBrushed(), mat: M.texMat(), sky: M.texSky(4),
    asphalt: M.texAsphalt(), paving: M.texPaving(), tape: M.texTape(), blob: M.texBlob(), soft: M.texSoft(), ground: M.texGround(), shaft: M.texShaft()
  };
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const MAT = {
    slab: std({ vertexColors: true, roughness: 0.85 }),
    slabEdge: std({ vertexColors: true, roughness: 0.9 }),
    paint: std({ vertexColors: true, roughness: 0.55 }),
    awning: std({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide }),
    pot: std({ vertexColors: true, roughness: 0.7 }),
    soil: std({ vertexColors: true, roughness: 1 }),
    cloth: std({ vertexColors: true, roughness: 0.95 }),
    floorK: std({ map: T.kitchen.map, roughnessMap: T.kitchen.rough, roughness: 0.55 }),
    floorOak: std({ map: T.oak.map, roughnessMap: T.oak.rough, roughness: 0.5 }),
    rubber: std({ map: T.mat, roughness: 0.92 }),
    plaster: std({ map: T.plaster, vertexColors: true, roughness: 0.92 }),
    tile: std({ map: T.subway.map, normalMap: T.subway.normal, normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.18 }),
    steel: std({ vertexColors: true, metalness: 1, roughness: 0.34, roughnessMap: T.brushed }),
    chrome: std({ vertexColors: true, metalness: 1, roughness: 0.14 }),
    iron: std({ vertexColors: true, metalness: 0.5, roughness: 0.55 }),
    brass: std({ vertexColors: true, metalness: 1, roughness: 0.26 }),
    wood: std({ map: T.butcher, vertexColors: true, roughness: 0.55 }),
    woodDark: std({ vertexColors: true, roughness: 0.5 }),
    griddle: std({ map: T.griddle, roughness: 0.42, metalness: 0.55 }),
    gloss: std({ vertexColors: true, roughness: 0.22 }),
    paper: std({ vertexColors: true, roughness: 0.95 }),
    dark: std({ vertexColors: true, roughness: 0.6 }),
    glass: new THREE.MeshPhysicalMaterial({ color: '#dff0f2', transparent: true, opacity: 0.2, roughness: 0.04, metalness: 0, envMapIntensity: 1.4, depthWrite: false }),
    emis: new THREE.MeshBasicMaterial({ vertexColors: true }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
    sky: new THREE.MeshBasicMaterial({ map: T.sky, fog: false }),
    menu: std({ map: T.menu, roughness: 0.7, emissive: '#ffffff', emissiveMap: T.menu, emissiveIntensity: 0.12 }),
    marble: std({ map: T.marble, roughness: 0.22 }),
    leaf: std({ vertexColors: true, roughness: 0.72, side: THREE.DoubleSide }),
    tape: std({ map: T.tape, roughness: 0.6 }),
    ground: std({ map: T.ground, roughness: 1 }),
    asphalt: std({ map: T.asphalt, roughness: 0.92 }),
    lanePaint: std({ vertexColors: true, roughness: 0.8 }),
    paving: std({ map: T.paving, roughness: 0.9 })
  };
  T.kitchen.map.wrapS = T.kitchen.map.wrapT = THREE.RepeatWrapping;

  // ================================================================
  // 정적 가게
  // ================================================================
  finishRoom(scene, MAT, T, low, roomEnv);
  const room = buildRoom(T, MAT);
  scene.add(room);
  const equipment = buildEquipment(MAT, low);
  scene.add(equipment.root);
  // 바닥 가운데 앞쪽 둥근 가게 문양(빈 바닥 채우기, 칠한 듯 닳음)
  {
    const logo = new THREE.Mesh(new THREE.CircleGeometry(1.05, 48).rotateX(-PI / 2), std({ map: M.texFloorLogo(), transparent: true, roughness: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    logo.position.set(0.0, 0.004, 2.75); logo.receiveShadow = true; logo.renderOrder = 1;
    scene.add(logo);
  }
  const outside = buildOutside(T, MAT);
  scene.add(outside);
  plantStreet(outside);
  // 간판(빛나는 글자) + 뒤 은은한 빛
  const signMat = new THREE.MeshBasicMaterial({ map: T.sign, transparent: true, toneMapped: false, color: new THREE.Color(1.15, 1.1, 1.0) });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.65), signMat);
  sign.position.set(-0.8, 2.915, -6.41);
  scene.add(sign);
  const haloMat = new THREE.MeshBasicMaterial({ map: T.soft, color: '#ffcf70', transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false });
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 1.3), haloMat);
  halo.position.set(-0.8, 2.9, -6.43);
  scene.add(halo);
  // 네온 간판(업그레이드): 간판 둘레 청록 네온관 + 안쪽 겨자색 관 + 벽에 번지는 청록·겨자 빛. 살 때 꺼졌다 켜지며 들어옴
  const neon = new THREE.Group();
  const neonTubeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.55, 1.6, 1.45), toneMapped: false });
  const neonTube2Mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.7, 1.15, 0.35), toneMapped: false });
  {
    const rrCurve = (w, h, r, z) => {
      const pts = [];
      const cs = [[w / 2 - r, h / 2 - r, 0], [-w / 2 + r, h / 2 - r, PI / 2], [-w / 2 + r, -h / 2 + r, PI], [w / 2 - r, -h / 2 + r, PI * 1.5]];
      for (const [cx, cy, a0] of cs) for (let k = 0; k <= 6; k++) { const a = a0 + (k / 6) * (PI / 2); pts.push(new THREE.Vector3(cx + Math.cos(a) * r, cy + Math.sin(a) * r, z)); }
      return new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.1);
    };
    const outer = new THREE.Mesh(new THREE.TubeGeometry(rrCurve(2.86, 0.86, 0.16, 0), 120, 0.024, 6, true), neonTubeMat);
    const inner = new THREE.Mesh(new THREE.TubeGeometry(rrCurve(2.64, 0.6, 0.1, 0.01), 120, 0.014, 5, true), neonTube2Mat);
    // 관을 벽에 붙이는 작은 받침
    const clipG = new THREE.CylinderGeometry(0.012, 0.012, 0.05, 6).rotateX(PI / 2);
    const clips = new THREE.InstancedMesh(clipG, new THREE.MeshStandardMaterial({ color: '#cfd3d7', metalness: 1, roughness: 0.3 }), 10);
    const mm = new THREE.Matrix4();
    for (let k = 0; k < 10; k++) { const x = -1.3 + (k % 5) * 0.65, y = k < 5 ? 0.43 : -0.43; mm.makeTranslation(x, y, -0.025); clips.setMatrixAt(k, mm); }
    neon.add(outer, inner, clips);
  }
  const neonGlowMat = new THREE.MeshBasicMaterial({ map: T.soft, color: '#3ee6d6', transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
  const neonGlow2Mat = new THREE.MeshBasicMaterial({ map: T.soft, color: '#f2b33d', transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false });
  {
    const gw = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 2.2), neonGlowMat); gw.position.set(0, -0.1, -0.03);
    const gw2 = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 1.4), neonGlow2Mat); gw2.position.set(0, 0, -0.025);
    // 바닥 쪽으로 번지는 빛(뒷벽 밑 바닥)
    const fg = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.6).rotateX(-PI / 2), neonGlowMat); fg.position.set(0, -2.9, 0.9);
    neon.add(gw, gw2, fg);
  }
  neon.position.set(-0.8, 2.915, -6.36);
  neon.visible = false;
  scene.add(neon);
  let neonOn = false, neonBootT = -9, turnPuffAt = -9;
  // 치즈 두 장(업그레이드): 쌓아 그리는 버거 모양을 치즈 두 겹으로 바꿈
  const burgerGeoOne = M.burgerGeometry(false), burgerGeoTwo = M.burgerGeometry(true);
  let recipeOn = false;
  function updateShopLook(St) {
    const own = (id) => Boolean(St && St.owned && St.owned[id]);
    const r = own('recipe');
    if (r !== recipeOn) { recipeOn = r; items.burger.geometry = r ? burgerGeoTwo : burgerGeoOne; }
    const n = own('neon');
    if (n !== neonOn) { neonOn = n; if (!n) neonBootT = -9; }
    neon.visible = neonOn;
    if (!neonOn) { haloMat.color.set('#ffcf70'); return; }
    // 켜질 때 1.2초 동안 깜박깜박, 그 뒤 1 Hz 로 아주 살짝 숨쉼
    const bt = clock - neonBootT;
    let k = 0.92 + 0.08 * Math.sin(clock * PI * 2);
    if (bt >= 0 && bt < 1.2) k = [0.1, 1, 0.15, 0.9, 0.05, 1, 0.6, 1][Math.floor(bt / 0.15)] || 1;
    const closed = St && St.phase !== 'open';
    if (closed) k *= 0.35;
    neonTubeMat.color.setRGB(0.55 * k + 0.1, 1.6 * k + 0.1, 1.45 * k + 0.1);
    neonTube2Mat.color.setRGB(1.7 * k + 0.1, 1.15 * k + 0.08, 0.35 * k + 0.05);
    neonGlowMat.opacity = 0.55 * k;
    neonGlow2Mat.opacity = 0.35 * k;
    haloMat.color.set('#ffe0a0');
    haloMat.opacity = closed ? 0.2 : 0.7 * (0.8 + 0.2 * k);
  }
  // 문 위 열림/닫힘 그림 표시
  const doorIcons = { open: M.texDoorIcon(true), closed: M.texDoorIcon(false) };
  const doorSign = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.46), new THREE.MeshBasicMaterial({ map: doorIcons.open, toneMapped: false }));
  doorSign.position.set(11.0, 2.68, 5.2); doorSign.rotation.y = -PI / 2 + 0.55;
  scene.add(doorSign);
  // 손님 문(유리, 경첩 z 6.0)
  const doorPivot = new THREE.Group(); doorPivot.position.set(11.1, 0, 6.0); scene.add(doorPivot);
  {
    const B = new M.Builder();
    B.add('paint', M.place(M.RB(0.06, 2.2, 1.55, 0.02), 0, 1.12, -0.8), '#2F6F6A');
    B.add('brass', M.place(M.RB(0.1, 0.04, 0.5, 0.015), -0.05, 1.05, -1.3), '#c9a24f');
    const g = B.build(MAT);
    const glass = new THREE.Mesh(M.place(M.RB(0.07, 1.8, 1.3, 0.005), 0, 1.15, -0.8), MAT.glass);
    doorPivot.add(g, glass);
  }
  // 창 빛 기둥 + 바닥 따뜻한 빛
  const shaftMat = new THREE.MeshBasicMaterial({ map: T.shaft, color: '#ffe9c4', transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const floorLightMat = new THREE.MeshBasicMaterial({ map: T.blob, color: '#ffe2b0', transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false });
  const floorLights = [];
  for (const [x0, x1, y1] of [[7.7, 10.5, 2.75], [-10.85, -10.1, 2.55]]) {
    const w = x1 - x0;
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(w, 3.6), shaftMat);
    sh.position.set((x0 + x1) / 2, y1 - 1.4, -5.6); sh.rotation.x = -0.75;
    scene.add(sh);
    const fl = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.1, 2.6).rotateX(-PI / 2), floorLightMat);
    fl.position.set((x0 + x1) / 2, 0.01, -4.6);
    fl.geometry.translate(0, 0, 0); scene.add(fl); floorLights.push(fl);
  }

  // ---------- 시설 ----------
  const ST = {};
  const addStation = (id, built, site) => { scene.add(built.group); if (site) scene.add(site); ST[id] = { group: built.group, site, open: true, popT: 9, popS: 1 }; };
  addStation('G1', buildGrill('G1', T, MAT), null);
  addStation('G2', buildGrill('G2', T, MAT), buildGrillSite('G2', T, MAT));
  addStation('G3', buildGrill('G3', T, MAT), buildGrillSite('G3', T, MAT));
  addStation('A1', buildIsland('A1', T, MAT), null);
  addStation('A2', buildIsland('A2', T, MAT), buildIslandSite('A2', T, MAT));
  addStation('R1', buildRegister('R1', T, MAT), null);
  addStation('R2', buildRegister('R2', T, MAT), null);
  addStation('C1', buildCashTable('C1', T, MAT), null);
  addStation('DT', buildDrive(T, MAT), buildDriveSite(T, MAT));
  // 시설 묶음 원점을 바닥 가운데로(튀어나오는 애니메이션이 제자리에서 커지게)
  for (const [id, s] of Object.entries(ST)) {
    const st = STATIONS[id === 'DT' ? 'DT' : id] || { x: 0, z: 0 };
    const pivot = new THREE.Group(); pivot.position.set(st.x, 0, st.z);
    s.group.position.set(-st.x, 0, -st.z);
    pivot.add(s.group); scene.add(pivot); s.pivot = pivot;
  }
  // 등록기 서랍·숫자 깃발(움직임)
  const regParts = {};
  for (const id of ['R1', 'R2']) {
    const S = STATIONS[id];
    const B = new M.Builder();
    B.add('gloss', M.place(M.RB(0.3, 0.07, 0.38, 0.015), 0, 0, 0), '#f4e9d8');
    B.add('brass', M.place(M.RB(0.02, 0.025, 0.12, 0.008), -0.16, 0, 0), '#c9a24f');
    const drawer = B.build(MAT);
    drawer.position.set(S.x - 0.12, 1.035, S.z);
    ST[id].pivot.add(drawer); drawer.position.sub(ST[id].pivot.position);
    const fB = new M.Builder();
    fB.add('paint', M.place(M.RB(0.012, 0.12, 0.16, 0.01), 0, 0.06, 0), '#F2B33D');
    fB.add('dark', M.place(M.RB(0.014, 0.05, 0.09, 0.005), 0, 0.07, 0), '#2b2016');
    const flag = fB.build(MAT);
    flag.position.set(S.x + 0.12, 1.42, S.z);
    ST[id].pivot.add(flag); flag.position.sub(ST[id].pivot.position);
    regParts[id] = { drawer, flag, t: 9, base: drawer.position.x };
  }
  // 드라이브 스루 미닫이 유리
  const hatchGlass = new THREE.Mesh(M.place(M.RB(0.04, 1.25, 1.05, 0.01), 0, 0, 0), MAT.glass);
  hatchGlass.position.set(-11.12 - STATIONS.DT.x, 1.6, -2.05 - STATIONS.DT.z);
  ST.DT.pivot.add(hatchGlass);
  let hatchOpen = 0;

  // ---------- 바닥 그림자 얼룩(시설·탁자: 고정) ----------
  const blobMat = new THREE.MeshBasicMaterial({ map: T.blob, color: '#2e1c0a', transparent: true, opacity: 0.5, depthWrite: false }); // 접지 그림자(AO 대신) 진하게
  const blobGeo = new THREE.PlaneGeometry(1, 1).rotateX(-PI / 2);
  const staticBlobs = new THREE.InstancedMesh(blobGeo, blobMat, 40);
  {
    const list = [];
    for (const id of ['G1', 'G2', 'G3', 'A1', 'A2']) list.push([STATIONS[id].x, STATIONS[id].z, STATIONS[id].sx + 0.9, STATIONS[id].sz + 0.9, id]);
    list.push([3.6, -1.6, 1.8, 1.4, 'C1'], [-10.55, 0.6, 1.4, 1.6, 'DT'], [6.9, 3.6, 1.6, 1.2, null], [6.9, 5.6, 1.6, 1.2, null], [5.0, -1.4, 1.6, 9.2, null]);
    // 바짝 붙은 진한 그림자(발 닿는 곳): 시설 발자국보다 조금만 크게 한 번 더
    for (const id of ['G1', 'G2', 'G3', 'A1', 'A2']) list.push([STATIONS[id].x, STATIONS[id].z, STATIONS[id].sx + 0.3, STATIONS[id].sz + 0.3, id]);
    list.push([3.6, -1.6, 1.25, 0.95, 'C1'], [3.2, -6.1, 2.0, 1.2, null], [4.8, -6.05, 1.7, 1.3, null], [-0.5, -6.3, 2.6, 0.7, null]);
    // 벽·카운터 밑 길게 어두운 띠(구석이 바닥에 붙어 보이게)
    list.push([-3.35, -6.42, 15.4, 0.7, null], [-10.92, 0, 0.7, 13.2, null], [4.45, -1.4, 0.55, 8.6, null], [10.92, 0, 0.7, 13.2, null], [8.2, -6.42, 5.6, 0.7, null]);
    const m = new THREE.Matrix4();
    list.forEach(([x, z, w, d, id], i) => { m.makeScale(w, 1, d); m.setPosition(x, 0.006 + i * 0.0002, z); staticBlobs.setMatrixAt(i, m); });
    staticBlobs.count = list.length;
    staticBlobs.userData.ids = list.map((q) => q[4]);
    staticBlobs.userData.mats = list.map((q, i) => { const mm = new THREE.Matrix4(); staticBlobs.getMatrixAt(i, mm); return mm; });
  }
  staticBlobs.renderOrder = 1;
  scene.add(staticBlobs);
  const stainMat = new THREE.MeshBasicMaterial({ map: T.blob, color: '#7a5530', transparent: true, opacity: 0.1, depthWrite: false });
  const stains = new THREE.InstancedMesh(blobGeo, stainMat, 40);
  {
    const r = M.rng(91); const m = new THREE.Matrix4(); const q = new THREE.Quaternion(); let n = 0;
    const spot = (x, z, s) => { q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * PI); m.compose(new THREE.Vector3(x, 0.005, z), q, new THREE.Vector3(s * (0.7 + r() * 0.6), 1, s * (0.5 + r() * 0.5))); stains.setMatrixAt(n++, m); };
    for (const gx of [-8.6, -6.0, -3.4]) for (let k = 0; k < 3; k++) spot(gx + (r() - 0.5) * 1.6, -4.9 + r() * 0.8, 0.8 + r() * 0.6);
    for (const [x, z] of [[-7.6, -1.6], [-3.6, -1.6], [-7.6, 1.6], [-3.6, 1.6], [3.75, -3.6], [3.75, 0.4], [2.9, -1.6]]) for (let k = 0; k < 2; k++) spot(x + (r() - 0.5) * 0.8, z + (r() - 0.5) * 0.8, 1.0 + r() * 0.8);
    for (let k = 0; k < 6; k++) spot(-9 + r() * 12, -3 + r() * 7, 1.2 + r());
    stains.count = n;
  }
  stains.renderOrder = 1;
  scene.add(stains);
  // 움직이는 그림자 얼룩(사람·차)
  const dynBlobs = new THREE.InstancedMesh(blobGeo, blobMat, 64);
  dynBlobs.instanceMatrix.setUsage(THREE.DynamicDrawUsage); dynBlobs.frustumCulled = false; dynBlobs.renderOrder = 1;
  scene.add(dynBlobs);

  // ================================================================
  // 아이템(Instanced)
  // ================================================================
  const itemMat = {
    burger: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.45, clearcoat: 0.3, clearcoatRoughness: 0.4 }),
    patty: (() => {
      // 익은 패티(쟁반·손·조립대 통): 윗면 그릴 자국 + 둘레 겉면을 살짝 밝게(기름 윤기). 리뷰 1: 매끈한 갈색 원판이라 과자처럼 보였음
      const m = std({ vertexColors: true, roughness: 0.5, metalness: 0.0 });
      m.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vUp;\nvarying vec2 vPUv;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvUp = normal.y; vPUv = uv;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vUp;\nvarying vec2 vPUv;')
          .replace('#include <color_fragment>', `#include <color_fragment>
            float stripe = abs(fract((vPUv.x + vPUv.y) * 4.5) - 0.5);
            float mark = (1.0 - smoothstep(0.035, 0.1, stripe)) * step(0.6, vUp);
            float rim = (1.0 - smoothstep(0.35, 0.75, abs(vUp))) * 0.22;
            diffuseColor.rgb = diffuseColor.rgb * (1.0 - 0.6 * mark) + vec3(0.30, 0.17, 0.09) * rim;`);
      };
      return m;
    })(),
    bundle: std({ map: T.bill, roughness: 0.75 }),
    coin: std({ vertexColors: true, metalness: 1, roughness: 0.25 }),
    part: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.45, clearcoat: 0.25 })
  };
  if (!low) {
    for (const food of [itemMat.burger, itemMat.part, itemMat.patty]) finishFood(food);
  }
  const mkInst = (geo, mat, n, shadow = true) => { const m = new THREE.InstancedMesh(geo, mat, n); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.castShadow = shadow; m.receiveShadow = true; m.count = 0; scene.add(m); return m; };
  const items = {
    burger: mkInst(M.burgerGeometry(), itemMat.burger, 420),
    patty: mkInst(M.pattyGeometry(3), itemMat.patty, 420),
    bundle: mkInst(M.bundleGeometry(), itemMat.bundle, 200),
    coin: mkInst(M.coinGeometry(), itemMat.coin, 140, false)
  };
  const BP = M.burgerParts();
  BP.lettuce = M.lettuceLeafGeometry(0.236);
  const parts = {};
  for (const k of Object.keys(BP)) parts[k] = mkInst(BP[k], itemMat.part, 4);
  // 그릴 위 패티(굽기 정도 aCook → 날것 색에서 익은 색, 위쪽에 그릴 자국)
  const gPattyGeo = M.pattyGeometry(7, 0.4, 0.07, false);
  {
    const c = gPattyGeo.attributes.color, p = gPattyGeo.attributes.position;
    for (let i = 0; i < c.count; i++) { const rr = Math.hypot(p.getX(i), p.getZ(i)) / 0.2; const sh = 1 - 0.35 * Math.pow(Math.min(1, rr), 3) - (p.getY(i) < 0.02 ? 0.15 : 0); c.setXYZ(i, sh, sh, sh); }
  }
  const aCook = new THREE.InstancedBufferAttribute(new Float32Array(12), 1);
  aCook.setUsage(THREE.DynamicDrawUsage);
  gPattyGeo.setAttribute('aCook', aCook);
  const gPattyMat = std({ vertexColors: true, roughness: 0.45 });
  gPattyMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aCook;\nvarying float vCook;\nvarying float vUp;\nvarying vec2 vPUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCook = aCook; vUp = normal.y; vPUv = uv;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vCook;\nvarying float vUp;\nvarying vec2 vPUv;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 rawC = vec3(0.54, 0.10, 0.08); vec3 midC = vec3(0.15, 0.045, 0.02); vec3 doneC = vec3(0.065, 0.022, 0.011);
        float ck = clamp(vCook, 0.0, 1.0);
        vec3 meat = ck < 0.5 ? mix(rawC, midC, ck * 2.0) : mix(midC, doneC, (ck - 0.5) * 2.0);
        float stripe = abs(fract((vPUv.x + vPUv.y) * 4.5) - 0.5);
        float mark = (1.0 - smoothstep(0.03, 0.1, stripe)) * step(0.6, vUp) * smoothstep(0.45, 0.7, ck);
        diffuseColor.rgb = meat * vColor.r * (1.0 - 0.75 * mark);`);
  };
  if (!low) finishFood(gPattyMat, true);
  const gPatty = mkInst(gPattyGeo, gPattyMat, 12);

  // ================================================================
  // 바닥 원판(일꾼 색) · 찾기 신호
  // ================================================================
  const discTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
    // 속은 자리 색(가운데 조금 옅게), 바깥 3 cm 는 같은 색을 한 단계 어둡게(회색 × 자리 색) → 밝은 바닥에서도 테두리가 보임(리뷰 1)
    const g = x.createRadialGradient(64, 64, 6, 64, 64, 57);
    g.addColorStop(0, 'rgba(255,255,255,0.72)'); g.addColorStop(0.75, 'rgba(255,255,255,0.88)'); g.addColorStop(1, 'rgba(255,255,255,1)');
    x.fillStyle = g; x.beginPath(); x.arc(64, 64, 57, 0, PI * 2); x.fill();
    x.strokeStyle = 'rgb(120,120,120)'; x.lineWidth = 6; x.beginPath(); x.arc(64, 64, 59.5, 0, PI * 2); x.stroke();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const discs = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.9, 0.9).rotateX(-PI / 2), new THREE.MeshBasicMaterial({ map: discTex, transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false }), 16);
  discs.frustumCulled = false; discs.renderOrder = 2; discs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  discs.setColorAt(0, new THREE.Color()); scene.add(discs);
  const pingTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
    x.strokeStyle = '#fff'; x.lineWidth = 9; x.beginPath(); x.arc(64, 64, 56, 0, PI * 2); x.stroke();
    return new THREE.CanvasTexture(c);
  })();
  const pings = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-PI / 2), new THREE.MeshBasicMaterial({ map: pingTex, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }), 16);
  pings.frustumCulled = false; pings.renderOrder = 3; pings.setColorAt(0, new THREE.Color()); scene.add(pings);
  const pingAt = new Map(); // slot → 시작 시각(초)

  // 고리 표시: 서면 저절로 주고받는 곳(옅은 점선 원 + 가운데 작은 그림)
  const ringTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
    x.strokeStyle = 'rgba(255,255,255,0.95)'; x.lineWidth = 10; x.setLineDash([22, 16]); x.lineCap = 'round';
    x.beginPath(); x.arc(128, 128, 118, 0, PI * 2); x.stroke();
    const g = x.createRadialGradient(128, 128, 60, 128, 128, 118); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(255,255,255,0.22)');
    x.fillStyle = g; x.beginPath(); x.arc(128, 128, 118, 0, PI * 2); x.fill();
    return new THREE.CanvasTexture(c);
  })();
  const ringMarks = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-PI / 2), new THREE.MeshBasicMaterial({ map: ringTex, transparent: true, opacity: 0.5, depthWrite: false, toneMapped: false }), 16);
  ringMarks.frustumCulled = false; ringMarks.renderOrder = 2; ringMarks.setColorAt(0, new THREE.Color()); scene.add(ringMarks);
  const RING_COL = { grill: '#ff9a4a', in: '#ffd36a', out: '#ffd36a', reg: '#7fe0c8', hatch: '#7fe0c8', cash: '#9ee68a' };
  function updateRings(St) {
    let i = 0;
    const col = new THREE.Color();
    const open = (st) => (St ? (st === 'C1' ? true : st === 'DT' ? St.drive.open : [...St.grills, ...St.islands, ...St.registers].some((x) => x.id === st && x.open)) : ['G1', 'A1', 'R1', 'C1'].includes(st));
    for (const r of Object.values(RING)) {
      if (!open(r.st)) continue;
      const pulse = 1 + 0.02 * Math.sin(clock * 3 + r.x);
      dummy.position.set(r.x, 0.018, r.z); dummy.rotation.set(0, clock * 0.15, 0); dummy.scale.set(r.r * 2 * pulse, 1, r.r * 2 * pulse); dummy.updateMatrix();
      ringMarks.setMatrixAt(i, dummy.matrix); col.set(RING_COL[r.kind] || '#ffffff'); ringMarks.setColorAt(i, col); i++;
    }
    ringMarks.count = i; ringMarks.instanceMatrix.needsUpdate = true; if (ringMarks.instanceColor) ringMarks.instanceColor.needsUpdate = true;
  }

  // ================================================================
  // 업그레이드 발판
  // ================================================================
  const padTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
    // 판 면(겨자색 테는 따로 도드라진 테두리 모양으로): 짙은 청록, 가장자리로 갈수록 어둡게(파인 느낌) + 점선
    x.fillStyle = '#1F4D49'; x.fillRect(0, 0, 256, 256);
    const gr = x.createRadialGradient(128, 128, 60, 128, 128, 190); gr.addColorStop(0, 'rgba(255,255,255,0.06)'); gr.addColorStop(1, 'rgba(0,0,0,0.35)');
    x.fillStyle = gr; x.fillRect(0, 0, 256, 256);
    x.setLineDash([16, 12]); x.lineWidth = 4; x.strokeStyle = 'rgba(242,179,61,0.8)'; x.beginPath(); x.roundRect(22, 22, 212, 212, 20); x.stroke();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  })();
  const padGeo = (() => { const g = M.prep(M.RB(1.3, 0.06, 1.3, 0.04, 3)); const p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / 1.3 + 0.5, 0.5 - p.getZ(i) / 1.3); return g; })();
  const padMat = std({ map: padTex, roughness: 0.45, metalness: 0.1 });
  const padPlates = new THREE.InstancedMesh(padGeo, padMat, 24);
  padPlates.frustumCulled = false; padPlates.receiveShadow = true; padPlates.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(padPlates);
  // 겨자색 테(경사면에 빛이 맺히게 둥근 모서리 금속): 판보다 3 cm 높아서 판이 바닥에 파인 것처럼 보임
  const padRimGeo = (() => {
    const bars = [];
    for (const sz of [-1, 1]) { const b = M.RB(1.42, 0.035, 0.13, 0.016, 3); b.translate(0, 0, sz * 0.645); bars.push(M.prep(b)); }
    for (const sx of [-1, 1]) { const b = M.RB(0.13, 0.035, 1.16, 0.016, 3); b.translate(sx * 0.645, 0, 0); bars.push(M.prep(b)); }
    return mergeGeometries(bars, false);
  })();
  const padRims = new THREE.InstancedMesh(padRimGeo, std({ color: '#F2B33D', metalness: 0.55, roughness: 0.28 }), 24);
  padRims.frustumCulled = false; padRims.receiveShadow = true; padRims.castShadow = false; padRims.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(padRims);
  const iconTex = {};
  for (const k of ['tray', 'sneaker', 'flame', 'hands', 'person', 'bun', 'grill', 'island', 'register', 'car', 'neon']) iconTex[k] = M.texPadIcon(k);
  const padVis = new Map(); // pad id → { icon, ring, rise, sink }
  const sinking = []; // { x, z, t }
  function padView(id) {
    let v = padVis.get(id);
    if (!v) {
      // 못 사는 발판은 흐리게(불투명도) 대신 채도만 낮춤(리뷰 1: 앞줄 전체가 칙칙했음)
      const im = new THREE.MeshBasicMaterial({ map: iconTex.tray, transparent: true, depthWrite: false, toneMapped: false });
      const uDesat = { value: 0 };
      im.onBeforeCompile = (sh) => { sh.uniforms.uDesat = uDesat; sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uDesat;').replace('#include <map_fragment>', '#include <map_fragment>\n  float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));\n  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lum) * 0.9, uDesat);'); };
      const icon = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.7).rotateX(-PI / 2), im);
      icon.renderOrder = 4; icon.userData.uDesat = uDesat;
      const rg = new THREE.RingGeometry(0.5, 0.58, 64, 1).rotateX(-PI / 2);
      rg.scale(-1, 1, 1);
      const ring = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ color: '#F2B33D', transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
      ring.renderOrder = 5;
      scene.add(icon, ring);
      v = { icon, ring, up: null };
      padVis.set(id, v);
    }
    return v;
  }

  // ================================================================
  // 안내 화살표 + 바닥 고리
  // ================================================================
  const arrow = new THREE.Group();
  {
    const sh = new THREE.Shape();
    sh.moveTo(-0.16, 0.5); sh.lineTo(0.16, 0.5); sh.lineTo(0.16, 0.05); sh.lineTo(0.36, 0.05); sh.lineTo(0, -0.42); sh.lineTo(-0.36, 0.05); sh.lineTo(-0.16, 0.05); sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.14, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 3, curveSegments: 4 });
    g.translate(0, 0, -0.07);
    const body = new THREE.Mesh(g, std({ color: '#F2B33D', roughness: 0.35, emissive: '#7a4a00', emissiveIntensity: 0.35 }));
    const outline = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: '#3b2a14', side: THREE.BackSide }));
    outline.scale.setScalar(1.1);
    body.castShadow = true;
    arrow.add(outline, body);
    arrow.scale.setScalar(1.25);
  }
  arrow.visible = false;
  scene.add(arrow);
  const arrowRing = new THREE.Mesh(new THREE.RingGeometry(0.88, 1.0, 64).rotateX(-PI / 2), new THREE.MeshBasicMaterial({ color: '#F2B33D', transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false }));
  arrowRing.renderOrder = 6; arrowRing.visible = false;
  scene.add(arrowRing);
  let arrowT = null, arrowPos = new THREE.Vector3(), arrowShown = 0;

  // ================================================================
  // 불꽃·연기·반짝이·색종이
  // ================================================================
  // 불꽃: 그릴마다 14장(겹친 물방울 모양 혀), 값 잡음이 위로 흐르고 위로 갈수록 좁아짐. 가운데는 밝은 노랑, 가장자리는 주황
  const FLAMES_PER = 14;
  const flameGeo = new THREE.PlaneGeometry(0.24, 0.36, 1, 4); flameGeo.translate(0, 0.18, 0);
  const flameMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uBlue: { value: 0 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute float aSeed; varying vec2 vUv; varying float vSeed; uniform float uTime;
      void main(){ vUv = uv; vSeed = aSeed; vec3 p = position; p.x += sin(uTime*6.0 + aSeed*6.0 + p.y*8.0) * 0.035 * uv.y * uv.y;
      gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p,1.0); }`,
    fragmentShader: `varying vec2 vUv; varying float vSeed; uniform float uTime; uniform float uBlue;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
      void main(){ vec2 uv=vUv; float t=uTime*2.3+vSeed*10.0;
        float n1 = n(vec2(uv.x*3.0+vSeed*7.0, uv.y*2.2 - t*1.2));
        float n2 = n(vec2(uv.x*7.0-vSeed*3.0, uv.y*4.5 - t*2.0));
        float x = uv.x - 0.5 + (n1 - 0.5) * 0.3 * uv.y;
        float hw = 0.44 * pow(max(0.0, 1.0 - uv.y), 0.7) * (0.8 + 0.4 * n2);
        float body = 1.0 - smoothstep(hw * 0.35, hw, abs(x));
        float tip = 1.0 - smoothstep(0.45 + 0.35 * n1, 1.0, uv.y);
        float a = body * tip * smoothstep(0.0, 0.06, uv.y);
        float core = (1.0 - smoothstep(0.0, hw * 0.6, abs(x))) * (1.0 - smoothstep(0.15, 0.75, uv.y));
        vec3 c = mix(vec3(1.0, 0.36, 0.07), vec3(1.0, 0.72, 0.26), clamp(core * 1.2 + n2 * 0.2, 0.0, 1.0));
        c = mix(c, vec3(1.0, 0.93, 0.7), core * (1.0 - smoothstep(0.05, 0.4, uv.y)) * 0.75);
        c = mix(c, vec3(0.25, 0.45, 1.0), uBlue * (1.0 - smoothstep(0.0, 0.22, uv.y)));
        gl_FragColor = vec4(c * a * 1.15, a * 0.9); }`
  });
  const flames = new THREE.InstancedMesh(flameGeo, flameMat, FLAMES_PER * 3);
  flames.geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: FLAMES_PER * 3 }, (_, i) => (i * 0.618) % 1), 1));
  flames.frustumCulled = false; flames.renderOrder = 7; scene.add(flames);

  function makePoints(max, additive) {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(max * 3), col = new Float32Array(max * 3), size = new Float32Array(max), alpha = new Float32Array(max);
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTex: { value: T.soft }, uScale: { value: 400 } },
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `attribute vec3 aColor; attribute float aSize; attribute float aAlpha; varying vec3 vC; varying float vA; uniform float uScale;
        void main(){ vC = aColor; vA = aAlpha; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = aSize * uScale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D uTex; varying vec3 vC; varying float vA; void main(){ vec4 t = texture2D(uTex, gl_PointCoord); gl_FragColor = vec4(vC, t.a * vA); }`
    });
    const pts = new THREE.Points(g, mat);
    pts.frustumCulled = false; pts.renderOrder = 8;
    scene.add(pts);
    const P = { pts, max, list: [], pos, col, size, alpha, g };
    return P;
  }
  const soft = makePoints(700, false);
  const glowP = makePoints(400, true);
  function emit(P, o) {
    if (P.list.length >= P.max) return;
    P.list.push({ x: o.x, y: o.y, z: o.z, vx: o.vx || 0, vy: o.vy || 0, vz: o.vz || 0, life: 0, max: o.life || 1, s0: o.s0 ?? 0.2, s1: o.s1 ?? 0.4, a0: o.a ?? 0.5, c: new THREE.Color(o.color || '#ffffff'), g: o.g || 0, drag: o.drag ?? 0.5, curl: o.curl || 0, seed: Math.random() * 10 });
  }
  function stepPoints(P, dt, t) {
    let n = 0;
    for (let i = P.list.length - 1; i >= 0; i--) {
      const p = P.list[i];
      p.life += dt;
      if (p.life >= p.max) { P.list[i] = P.list[P.list.length - 1]; P.list.pop(); continue; }
      p.vy -= p.g * dt;
      const d = Math.exp(-p.drag * dt);
      p.vx *= d; p.vz *= d; if (!p.g) p.vy *= d;
      if (p.curl) { p.vx += Math.sin(t * 1.3 + p.seed + p.y * 2) * p.curl * dt; p.vz += Math.cos(t * 1.1 + p.seed * 2) * p.curl * dt * 0.6; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    }
    for (const p of P.list) {
      const u = p.life / p.max;
      P.pos[n * 3] = p.x; P.pos[n * 3 + 1] = p.y; P.pos[n * 3 + 2] = p.z;
      P.col[n * 3] = p.c.r; P.col[n * 3 + 1] = p.c.g; P.col[n * 3 + 2] = p.c.b;
      P.size[n] = lerp(p.s0, p.s1, u);
      P.alpha[n] = p.a0 * Math.min(1, u * 6) * (1 - u) * (1 - u * 0.3);
      n++;
    }
    P.g.setDrawRange(0, n);
    for (const k of ['position', 'aColor', 'aSize', 'aAlpha']) P.g.attributes[k].needsUpdate = true;
  }
  // 색종이(사각 카드). 리뷰 2: 9 × 5 cm 는 3 m 밖 TV 에서 1~3 px 이라 안 보였음 → 16 × 11 cm 양면, 겨자·청록·크림 위주
  const confGeo = new THREE.PlaneGeometry(0.2, 0.13);
  const confetti = new THREE.InstancedMesh(confGeo, new THREE.MeshStandardMaterial({ roughness: 0.55, side: THREE.DoubleSide, emissive: '#ffffff', emissiveIntensity: 0.18 }), 260);
  confetti.frustumCulled = false; confetti.setColorAt(0, new THREE.Color()); confetti.count = 0; scene.add(confetti);
  const conf = [];
  function burstConfetti(x, y, z, n = 40, power = 1) {
    const cols = ['#F2B33D', '#2F6F6A', '#fff4d6', '#F2B33D', '#3ee6d6', '#D8432F'];
    for (let i = 0; i < n && conf.length < 260; i++) {
      const a = Math.random() * PI * 2, sp = (1.2 + Math.random() * 2.4) * power;
      conf.push({ x: x + Math.cos(a) * 0.25, y, z: z + Math.sin(a) * 0.25, vx: Math.cos(a) * sp, vy: (3.5 + Math.random() * 3.5) * power, vz: Math.sin(a) * sp, rx: Math.random() * 6, ry: Math.random() * 6, wx: (Math.random() - 0.5) * 16, wy: (Math.random() - 0.5) * 16, life: 0, max: 1.4 + Math.random() * 0.6, c: new THREE.Color(cols[i % cols.length]) });
    }
  }
  // 산 순간(리뷰 2): 바닥에 퍼지는 겨자색 충격파 고리(2.5 m 까지) + 짧은 빛기둥(1.6 m, 0.45초). 둘 다 더하기 섞기라 바닥이 밝아도 보임
  const fxRingGeo = new THREE.RingGeometry(0.82, 1, 64, 1).rotateX(-PI / 2);
  const fxPillarTex = (() => {
    const c = document.createElement('canvas'); c.width = 4; c.height = 128;
    const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 0, 128);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,1)');
    g.fillStyle = gr; g.fillRect(0, 0, 4, 128);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const fxPillarGeo = new THREE.CylinderGeometry(0.62, 0.72, 1.6, 32, 1, true); fxPillarGeo.translate(0, 0.8, 0);
  const fxPool = [];
  function buildFx(x, z, big) {
    let f = fxPool.find((q) => !q.on);
    if (!f) {
      const ring = new THREE.Mesh(fxRingGeo, new THREE.MeshBasicMaterial({ color: '#FFC54A', transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
      const ring2 = new THREE.Mesh(fxRingGeo, new THREE.MeshBasicMaterial({ color: '#E89A1C', transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
      const pillar = new THREE.Mesh(fxPillarGeo, new THREE.MeshBasicMaterial({ color: '#FFD86B', map: fxPillarTex, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
      ring.renderOrder = 6; ring2.renderOrder = 5; pillar.renderOrder = 7;
      scene.add(ring, ring2, pillar);
      f = { ring, ring2, pillar, on: false, t: 0 };
      fxPool.push(f);
    }
    Object.assign(f, { on: true, t: 0, x, z, big: Boolean(big) });
    for (const m of [f.ring, f.ring2, f.pillar]) { m.visible = true; m.position.set(x, 0.03, z); }
    f.ring2.position.y = 0.025;
  }
  function stepBuildFx(dt) {
    for (const f of fxPool) {
      if (!f.on) continue;
      f.t += dt;
      const R = f.big ? 3.2 : 2.5;
      const u = clamp(f.t / 0.75, 0, 1);
      const r = 0.5 + (R - 0.5) * (1 - (1 - u) ** 3);
      f.ring.scale.setScalar(r); f.ring.material.opacity = 0.95 * (1 - u) ** 1.4;
      const u2 = clamp((f.t - 0.08) / 0.8, 0, 1);
      f.ring2.scale.setScalar(0.4 + (R * 0.8 - 0.4) * (1 - (1 - u2) ** 3)); f.ring2.material.opacity = u2 > 0 ? 0.55 * (1 - u2) ** 1.6 : 0;
      const up = clamp(f.t / 0.45, 0, 1);
      f.pillar.scale.set(1 - 0.35 * up, 0.35 + 0.9 * Math.sin(Math.min(1, f.t / 0.18) * PI / 2), 1 - 0.35 * up);
      f.pillar.material.opacity = 1.0 * (1 - up) ** 1.1;
      f.pillar.visible = up < 1;
      if (f.t < 0.4 && Math.random() < dt * 40) emit(glowP, { x: f.x + (Math.random() - 0.5) * 1.0, y: 0.2 + Math.random() * 0.6, z: f.z + (Math.random() - 0.5) * 1.0, vx: 0, vy: 2.5 + Math.random() * 2, vz: 0, life: 0.55, s0: 0.32, s1: 0.06, a: 1, color: '#ffe27a', drag: 1.5 });
      if (u >= 1 && u2 >= 1 && up >= 1) { f.on = false; f.ring.visible = f.ring2.visible = f.pillar.visible = false; }
    }
  }
  function puff(x, y, z, color = '#e8dcc6', n = 14, size = 0.6) {
    for (let i = 0; i < n; i++) { const a = (i / n) * PI * 2; emit(soft, { x: x + Math.cos(a) * 0.3, y: y + Math.random() * 0.2, z: z + Math.sin(a) * 0.3, vx: Math.cos(a) * 1.6, vy: 0.4 + Math.random() * 0.6, vz: Math.sin(a) * 1.6, life: 0.9 + Math.random() * 0.4, s0: size * 0.5, s1: size * 1.5, a: 0.55, color, drag: 3 }); }
  }
  function sparkle(x, y, z, color = '#ffe07a', n = 2) {
    for (let i = 0; i < n; i++) emit(glowP, { x: x + (Math.random() - 0.5) * 0.2, y: y + Math.random() * 0.2, z: z + (Math.random() - 0.5) * 0.2, vx: (Math.random() - 0.5) * 1.2, vy: 1 + Math.random() * 1.2, vz: (Math.random() - 0.5) * 1.2, life: 0.45, s0: 0.18, s1: 0.04, a: 1, color, g: 3, drag: 1 });
  }

  // ================================================================
  // 사람
  // ================================================================
  const actors = createActorSystem(scene, { quality: low ? 'low' : 'high', shadows: true, maxActors: 56 });
  const crew = new Map(); // key(s<slot> | runner id) → { A, chain, vx, vz, ax, az, slot, kind, id }
  const custs = new Map(); // customer id → { A, x, z, h, gone }
  const cashiers = new Map(); // reg → A
  const lobbyCust = [];

  // ================================================================
  // 차
  // ================================================================
  const carTrim = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.45, side: THREE.DoubleSide });
  const carTpl = (() => {
    // 아래 몸통(허리선까지): 둥근 앞코·보닛·트렁크(곡선) + 바퀴 자리 아치를 판 옆모양, 굵은 모따기로 통통하게
    const sh = new THREE.Shape();
    const arch = (cx, rr = 0.5, cy = 0.3) => { for (let k = 0; k <= 14; k++) { const a = PI - (k / 14) * PI; sh.lineTo(cx + rr * Math.cos(a), cy + rr * Math.sin(a)); } };
    sh.moveTo(-1.98, 0.3); arch(-1.3); sh.lineTo(0.8, 0.3); arch(1.3); sh.lineTo(1.9, 0.3);
    sh.quadraticCurveTo(2.12, 0.32, 2.1, 0.56); sh.quadraticCurveTo(2.07, 0.8, 1.72, 0.85);
    sh.lineTo(1.02, 0.93); sh.lineTo(-1.5, 0.97); sh.lineTo(-1.86, 0.95);
    sh.quadraticCurveTo(-2.1, 0.9, -2.1, 0.62); sh.quadraticCurveTo(-2.1, 0.32, -1.98, 0.3);
    const body = new THREE.ExtrudeGeometry(sh, { depth: 1.56, bevelEnabled: true, bevelThickness: 0.09, bevelSize: 0.08, bevelSegments: 6, curveSegments: 24 });
    body.rotateY(-PI / 2); body.translate(0.78, 0, 0);
    // 유리 칸(반투명, 안의 운전자가 보임) + 그 위 지붕 덮개
    const win = new THREE.Shape();
    win.moveTo(1.06, 0.9); win.quadraticCurveTo(0.78, 1.0, 0.5, 1.28); win.quadraticCurveTo(0.38, 1.36, 0.15, 1.37); win.lineTo(-0.85, 1.36); win.quadraticCurveTo(-1.12, 1.34, -1.48, 0.94); win.closePath();
    const side = new THREE.ExtrudeGeometry(win, { depth: 1.46, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2, curveSegments: 8 });
    side.rotateY(-PI / 2); side.translate(0.73, 0, 0);
    // 지붕: 유리 칸 윗선을 따라 앞뒤로 굽어 내려가는 얇은 판(앞뒤 기둥과 이어짐), 모서리 모따기
    const rs = new THREE.Shape();
    rs.moveTo(0.46, 1.27); rs.quadraticCurveTo(0.34, 1.385, 0.12, 1.4); rs.lineTo(-0.84, 1.395); rs.quadraticCurveTo(-1.08, 1.385, -1.2, 1.27);
    rs.lineTo(-1.15, 1.25); rs.quadraticCurveTo(-1.05, 1.335, -0.84, 1.345); rs.lineTo(0.12, 1.35); rs.quadraticCurveTo(0.3, 1.335, 0.41, 1.25); rs.closePath();
    const roof = new THREE.ExtrudeGeometry(rs, { depth: 1.4, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.02, bevelSegments: 3, curveSegments: 10 });
    roof.rotateY(-PI / 2); roof.translate(0.7, 0, 0);
    const pill = [];
    for (const px of [0.72, -0.72]) { for (const [pz, py, ang, len] of [[0.78, 1.09, -0.97, 0.66], [-1.17, 1.15, 0.98, 0.76]]) { const q = M.RB(0.06, len, 0.06, 0.02, 1); M.place(q, px, py, pz, ang); pill.push(q); } const bp = M.RB(0.06, 0.4, 0.07, 0.02, 1); M.place(bp, px, 1.15, -0.32); pill.push(bp); }
    const ws = mergeGeometries([roof, ...pill].map(M.prep), false);
    // 장식(모든 차 같음, 한 번만 만듦): 둥근 전조등·크롬 테, 그릴, 크롬 범퍼, 번호판, 미등, 허리 크롬 띠, 문 틈·손잡이, 거울, 바퀴집 안감
    const B = new M.Builder();
    for (const lx of [0.58, -0.58]) {
      const lens = M.lathe([[0, 0.05], [0.07, 0.045], [0.105, 0.03], [0.115, 0.0], [0, 0]], 20); lens.rotateX(PI / 2); M.place(lens, lx, 0.62, 2.14); B.add('t', lens, '#fff3c8');
      const bz = new THREE.TorusGeometry(0.118, 0.018, 8, 22); M.place(bz, lx, 0.62, 2.15); B.add('t', bz, '#e3e7ea');
      const tl = M.RB(0.28, 0.1, 0.06, 0.03, 2); M.place(tl, lx, 0.66, -2.17); B.add('t', tl, '#d42f22');
      const tl2 = M.RB(0.1, 0.1, 0.062, 0.03, 2); M.place(tl2, lx * 0.62, 0.66, -2.172); B.add('t', tl2, '#f0eee6');
    }
    B.add('t', M.place(M.RB(0.6, 0.18, 0.06, 0.04, 2), 0, 0.5, 2.16), '#2b2c30');
    for (let k = 0; k < 4; k++) B.add('t', M.place(M.RB(0.54, 0.018, 0.03, 0.008, 1), 0, 0.435 + k * 0.042, 2.19), '#dfe3e6');
    for (const [bz, rz] of [[2.17, 0], [-2.21, PI]]) {
      const bp = M.RB(1.82, 0.13, 0.16, 0.06, 3); M.place(bp, 0, 0.34, bz, 0, rz); B.add('t', bp, '#dfe3e6');
      B.add('t', M.place(M.RB(0.4, 0.12, 0.02, 0.012, 1), 0, 0.35, bz + (rz ? -0.085 : 0.085)), '#f6f3ea');
      B.add('t', M.place(M.RB(0.36, 0.016, 0.022, 0.006, 1), 0, 0.35, bz + (rz ? -0.09 : 0.09)), '#3a6f6a');
    }
    for (const sx of [0.865, -0.865]) {
      const s = Math.sign(sx);
      B.add('t', M.place(M.RB(0.022, 0.03, 2.5, 0.01, 1), sx - s * 0.08, 0.955, -0.22), '#e3e7ea'); // 허리 크롬 띠
      B.add('t', M.place(M.RB(0.012, 0.5, 0.02, 0.005, 1), sx, 0.62, -0.05), '#2a2a2e'); // 문 틈
      B.add('t', M.place(M.RB(0.012, 0.012, 1.3, 0.005, 1), sx + s * 0.002, 0.42, -0.05), '#2a2a2e'); // 문 아래 틈
      B.add('t', M.place(M.RB(0.03, 0.03, 0.14, 0.01, 1), sx, 0.82, 0.25), '#d0d4d8'); // 손잡이
      B.add('t', M.place(M.RB(0.03, 0.03, 0.14, 0.01, 1), sx, 0.82, -0.6), '#d0d4d8');
      const mr = M.RB(0.07, 0.09, 0.16, 0.03, 2); M.place(mr, sx + s * 0.03, 1.0, 0.85); B.add('t', mr, '#3a3a3e'); // 거울
      for (const wz of [1.3, -1.3]) {
        const lip = new THREE.TorusGeometry(0.43, 0.035, 6, 20, PI); M.place(lip, sx - s * 0.02, 0.3, wz, 0, PI / 2, 0); B.add('t', lip, '#2a2a2e');
      }
    }
    for (const wz of [1.3, -1.3]) { const liner = new THREE.CylinderGeometry(0.44, 0.44, 1.6, 18, 1, true, 0, PI); liner.rotateZ(PI / 2); M.place(liner, 0, 0.3, wz); B.add('t', liner, '#151517'); }
    const trimGrp = B.build({ t: carTrim });
    const trim = trimGrp.children[0].geometry;
    const wheel = (() => { const tire = M.lathe([[0.2, -0.11], [0.3, -0.12], [0.34, -0.08], [0.35, 0], [0.34, 0.08], [0.3, 0.12], [0.2, 0.11]], 24); tire.rotateZ(PI / 2); return M.tint(tire, '#26262a', { vary: 0.05 }); })();
    const hub = (() => { const h = M.lathe([[0, 0.125], [0.05, 0.125], [0.07, 0.115], [0.16, 0.11], [0.19, 0.1], [0.215, 0.07], [0.21, 0.05], [0, 0.06]], 20); h.rotateZ(-PI / 2); return M.tint(h, '#d9dde0', { vary: 0.02 }); })();
    return { body, side, ws, trim, wheel, hub };
  })();
  const carCols = ['#E86A5B', '#F2B33D', '#6FB3D9', '#8FC79A', '#F4E9D8', '#3A3F4A'];
  const carMats = carCols.map((c) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.32, metalness: 0.15, clearcoat: 0.8, clearcoatRoughness: 0.15 }));
  // 유리는 반투명(안에 앉은 운전자가 보이게)
  const carGlass = new THREE.MeshStandardMaterial({ color: '#33505e', roughness: 0.08, metalness: 0.2, envMapIntensity: 1.0, transparent: true, opacity: 0.5 });
  const tireMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  const cars = new Map(); // car id → { g, wheels, A, z, x, gone }
  function makeCar(c) {
    const g = new THREE.Group();
    const mat = carMats[c.look % carMats.length];
    const body = new THREE.Mesh(carTpl.body, mat); body.castShadow = true; body.receiveShadow = true;
    const side = new THREE.Mesh(carTpl.side, carGlass);
    const roof = new THREE.Mesh(carTpl.ws, mat); roof.castShadow = true;
    g.add(body, side, roof);
    const trim = new THREE.Mesh(carTpl.trim, carTrim);
    g.add(trim);
    const wheels = [];
    for (const [wx, wz] of [[0.8, 1.3], [-0.8, 1.3], [0.8, -1.3], [-0.8, -1.3]]) {
      const w = new THREE.Group(); w.position.set(wx, 0.35, wz);
      const t = new THREE.Mesh(carTpl.wheel, tireMat); t.castShadow = true;
      const h = new THREE.Mesh(carTpl.hub, carTrim); h.scale.x = wx > 0 ? 1 : -1;
      w.add(t, h); g.add(w); wheels.push(w);
    }
    const A = actors.createDriver({ id: `d${c.id}`, seed: c.look });
    A.root.position.set(0.38, 0.12, -0.15);
    A.scale = 0.82;
    g.add(A.root);
    A.setSeated(true, 0.4);
    scene.add(g);
    return { g, wheels, A, x: c.x, z: c.z, waved: false, gone: 0 };
  }

  // ================================================================
  // 상태
  // ================================================================
  let mode = 'lobby';
  let S = null; // 마지막으로 그린 sim 상태
  let clock = 0;
  let overT = 0;
  const flights = [];
  const pending = new Map(); // 목적지 열쇠 → 날아오는 중인 개수
  const landT = new Map(); // 목적지 열쇠 → 마지막 착지 시각
  const flipT = new Map(); // `G1:2` → 뒤집기 시작 시각
  const coinGate = new Map(); // 발판 → 다음 동전 시각
  const drainUntil = new Map();
  const custBag = new Set();
  const lobbyGrill = [0.1, 0.35, 0.6, 0.85];

  // ---------- 자리 계산 ----------
  const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
  // 그릴 쟁반 더미 둘은 쟁반 가운데로 모음(리뷰 1: 쟁반 밖으로 걸쳐 보였음)
  const trayPos = (gid, i) => { const s = STATIONS[gid]; const pile = i < 5 ? 0 : i < 10 ? 1 : (i - 10) % 2; const lvl = i < 10 ? i % 5 : 5 + Math.floor((i - 10) / 2); return v3(s.x + (pile ? 0.21 : -0.21), 0.935 + lvl * H.patty, s.trayZ); };
  // 보온통 안 패티는 0.85 배·간격 0.07 로 작게(6장 더미가 통 지붕·유리 밖으로 안 나오게)
  const IN_S = 0.85, IN_H = 0.07;
  const inPos = (iid, i) => { const s = STATIONS[iid]; const pile = i < 6 ? 0 : 1; const lvl = i % 6; return v3(s.x - 1.2 + 0.375, 0.985 + lvl * IN_H, s.z + (pile ? 0.18 : -0.18)); };
  const outPos = (iid, i) => { const s = STATIONS[iid]; const p = Math.floor(i / 3) % 4; const lvl = i % 3 + (i >= 12 ? 3 : 0); return v3(s.x + 1.2 - 0.48 + (p % 2 ? 0.235 : -0.235), 0.97 + lvl * H.burger, s.z + (p >= 2 ? 0.235 : -0.235)); };
  const rackPos = (rid, i) => { const k = STATIONS[rid === 'R1' ? 'K1' : 'K2']; let pile, lvl; if (i < 14) { pile = i < 5 ? 0 : i < 10 ? 1 : 2; lvl = i < 10 ? i % 5 : i - 10; } else { pile = (i - 14) % 3; lvl = (pile === 2 ? 4 : 5) + Math.floor((i - 14) / 3); } return v3(k.x, 1.04 + lvl * H.burger, k.z + (pile - 1) * 0.48); };
  const shelfPos = (i) => { const pile = i < 4 ? 0 : i < 8 ? 1 : (i - 8) % 2; const lvl = i < 8 ? i % 4 : 4 + Math.floor((i - 8) / 2); return v3(-10.75, 1.0 + lvl * H.burger, -1.5 + (pile ? 0.42 : -0.42)); };
  const cashPos = (tb, i) => {
    const s = STATIONS[tb];
    const layer = Math.floor(i / 6), k = i % 6, c = k % 2, r = Math.floor(k / 2);
    const jx = Math.sin(i * 12.9898) * 0.01, jz = Math.sin(i * 78.233) * 0.01, ry = Math.sin(i * 39.17) * 0.07;
    const y = s.top + 0.02 + 0.03 + layer * H.bundle;
    if (tb === 'C2') return [v3(s.x + (r - 1) * 0.2 + jx, y, s.z + (c - 0.5) * 0.42 + jz), PI / 2 + ry];
    return [v3(s.x + (c - 0.5) * 0.42 + jx, y, s.z + (r - 1) * 0.2 + jz), ry];
  };
  const spotPos = (gid, j) => v3(STATIONS[gid].x - 0.66 + j * 0.44, 0.92, STATIONS[gid].z - 0.08);
  const buildPos = (iid) => v3(STATIONS[iid].x - 0.25, 0.975, STATIONS[iid].z);
  const regPos = (rid) => v3(STATIONS[rid].x, 1.35, STATIONS[rid].z);

  // ---------- 일꾼 쌓기 자리(흔들림 사슬) ----------
  const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Euler();
  const ax = new THREE.Vector3(), ay = new THREE.Vector3(), az = new THREE.Vector3();
  function stackSlot(C, i) {
    // i 번째(0부터) 칸의 세계 위치와 기울기
    if (!C.anchorOk) return null;
    const h = C.kind === 'burger' ? H.burger : H.patty;
    const ox = C.chain.ox[i + 1] || 0, oz = C.chain.oz[i + 1] || 0;
    const p = C.anchor.clone().addScaledVector(C.up, i * h).addScaledVector(C.side, ox).addScaledVector(C.fwd, oz);
    const tx = Math.atan(((C.chain.ox[i + 1] || 0) - (C.chain.ox[i] || 0)) / h), tz = Math.atan(((C.chain.oz[i + 1] || 0) - (C.chain.oz[i] || 0)) / h);
    return { p, tx, tz };
  }
  const C_of = (key) => crew.get(key);
  function workerKey(S2, wid) { const w = S2.workers.find((x) => x.id === wid); return w ? (w.slot > 0 && w.kind !== 'runner' ? `s${w.slot}` : w.id) : null; }

  // ---------- 날기 ----------
  function addPending(k, d) { pending.set(k, Math.max(0, (pending.get(k) || 0) + d)); }
  function fly(kind, from, dest, opts = {}) {
    const dist = opts.to ? from.distanceTo(opts.to) : 2;
    const dur = opts.dur || clamp(0.16 + 0.03 * dist, 0.16, 0.32);
    const f = { kind, from: from.clone(), to: opts.to ? opts.to.clone() : null, toFn: opts.toFn || null, dest, t: -(opts.delay || 0), dur, h: opts.h ?? 0.6 + 0.15 * dist, spin: opts.spin ?? (kind === 'burger' ? PI : 0), flip: kind === 'patty' && opts.flip !== false, ry0: opts.ry0 || 0, ry1: opts.ry1 ?? opts.ry0 ?? 0, onLand: opts.onLand || null, scale: opts.scale || 1 };
    if (dest) addPending(dest, 1);
    flights.push(f);
    return f;
  }
  const crewTop = (key, idx) => () => { const C = C_of(key); if (!C) return null; const sl = stackSlot(C, idx); return sl ? sl.p : C.headW.clone().add(v3(0, -0.6, 0)); };
  const crewChest = (key) => () => { const C = C_of(key); if (!C) return null; return C.chest.clone(); };

  function onEvents(evts, St) {
    S = St;
    const now = clock;
    // 같은 걸음 안에서 같은 곳을 여러 번 쓴 횟수(쌓는 칸 계산)
    const cnt = new Map();
    for (const e of evts) {
      let k = null;
      if (e.type === 'pick') k = `src:${e.from}`;
      else if (e.type === 'drop') k = `dst:${e.to}`;
      else if (e.type === 'take') k = `take:${e.reg}`;
      else if (e.type === 'collect') k = `col:${e.table}`;
      else if (e.type === 'pay') k = `pay:${e.table}`;
      if (k) cnt.set(k, (cnt.get(k) || 0) + (e.type === 'pay' ? e.bundles : 1));
    }
    const used = new Map();
    const nth = (k, add = 1) => { const u = used.get(k) || 0; used.set(k, u + add); return u; };
    for (const e of evts) {
      switch (e.type) {
        case 'pick': {
          const key = workerKey(St, e.worker); if (!key) break;
          const m = cnt.get(`src:${e.from}`), j = nth(`src:${e.from}`);
          let from = null;
          if (/^G\d$/.test(e.from)) { const g = St.grills.find((x) => x.id === e.from); from = trayPos(e.from, g.tray + (m - 1 - j)); }
          else if (/out$/.test(e.from)) { const id = e.from.slice(0, 2); const isl = St.islands.find((x) => x.id === id); from = outPos(id, isl.out.length + (m - 1 - j)); }
          if (!from) break;
          fly(e.kind, from, `w:${key}`, { toFn: crewTop(key, e.n - 1), onLand: () => { landT.set(`w:${key}`, clock); const C = C_of(key); if (C) C.A.play('pickup'); } });
          break;
        }
        case 'drop': {
          const key = workerKey(St, e.worker); if (!key) break;
          const C = C_of(key);
          const m = cnt.get(`dst:${e.to}`), j = nth(`dst:${e.to}`);
          const sl = C ? stackSlot(C, e.n) : null;
          const from = sl ? sl.p : C ? C.headW.clone() : regPos('R1');
          let to = null, dest = null;
          if (/in$/.test(e.to)) { const id = e.to.slice(0, 2); const isl = St.islands.find((x) => x.id === id); to = inPos(id, isl.inBin.length - m + j); dest = `in:${id}`; }
          else if (/^R\d$/.test(e.to)) { const r = St.registers.find((x) => x.id === e.to); to = rackPos(e.to, r.rack.length - m + j); dest = `rack:${e.to}`; }
          else if (e.to === 'DT') { to = shelfPos(St.drive.shelf.length - m + j); dest = 'shelf'; }
          else if (/^G\d$/.test(e.to)) { const g = St.grills.find((x) => x.id === e.to); to = trayPos(e.to, g.tray - m + j); dest = `tray:${e.to}`; }
          if (!to) break;
          if (C) C.A.play('drop');
          fly(e.kind, from, dest, { to, onLand: () => landT.set(dest, clock) });
          break;
        }
        case 'cook': {
          const g = St.grills.find((x) => x.id === e.grill);
          const sp = spotPos(e.grill, e.spot);
          fly('patty', sp, `tray:${e.grill}`, { to: trayPos(e.grill, g.tray - 1), h: 0.4, flip: false, onLand: () => landT.set(`tray:${e.grill}`, clock) });
          flipT.set(`${e.grill}:${e.spot}:new`, clock);
          for (let i = 0; i < 5; i++) emit(soft, { x: sp.x + (Math.random() - 0.5) * 0.3, y: 1.0, z: sp.z, vy: 0.8 + Math.random() * 0.5, life: 1.4, s0: 0.25, s1: 0.8, a: 0.22, color: '#f4efe6', curl: 0.8, drag: 0.6 });
          break;
        }
        case 'flip': flipT.set(`${e.grill}:${e.spot}`, clock); break;
        case 'assemble': {
          const isl = St.islands.find((x) => x.id === e.island);
          fly('burger', buildPos(e.island), `out:${e.island}`, { to: outPos(e.island, isl.out.length - 1), h: 0.25, spin: 0, dur: 0.24, onLand: () => landT.set(`out:${e.island}`, clock) });
          break;
        }
        case 'take': {
          if (e.car) {
            const m = cnt.get(`take:DT`), j = nth('take:DT');
            const from = shelfPos(St.drive.shelf.length + (m - 1 - j));
            const car = cars.get(e.car);
            fly('burger', from, null, { toFn: () => (car ? car.g.position.clone().add(v3(0.6, 1.1, 0)) : null), h: 0.7 });
          } else {
            const m = cnt.get(`take:${e.reg}`), j = nth(`take:${e.reg}`);
            const r = St.registers.find((x) => x.id === e.reg);
            const from = rackPos(e.reg, r.rack.length + (m - 1 - j));
            const cid = e.customer;
            fly('burger', from, null, { toFn: () => { const c = custs.get(cid); return c ? c.A.head.clone().add(v3(0, -0.85, 0)) : null; }, h: 0.7, onLand: () => { custBag.add(cid); const c = custs.get(cid); if (c) c.A.play('take'); } });
          }
          break;
        }
        case 'pay': {
          if (St.equipment.packer) equipment.sale(clock);
          const tb = e.table;
          const m = cnt.get(`pay:${tb}`), j0 = nth(`pay:${tb}`, e.bundles);
          const total = St.cash[tb].bundles.length;
          const from = e.car ? v3(-11.3, 1.3, -1.5) : regPos(e.reg);
          for (let k = 0; k < e.bundles; k++) {
            const idx = total - m + j0 + k;
            const [to, ry] = cashPos(tb, idx);
            fly('bundle', from, `table:${tb}`, { to, delay: k * 0.06, dur: 0.3, h: 0.8, spin: 0, ry0: 0, ry1: ry, onLand: () => landT.set(`table:${tb}`, clock) });
          }
          if (!e.car && regParts[e.reg]) regParts[e.reg].t = 0;
          if (!e.car) { const c = custs.get(e.customer); if (c) c.A.play('pay'); const ca = cashiers.get(e.reg); if (ca) ca.play('wave'); }
          break;
        }
        case 'collect': {
          const key = workerKey(St, e.worker); if (!key) break;
          const m = cnt.get(`col:${e.table}`), j = nth(`col:${e.table}`);
          const [from] = cashPos(e.table, St.cash[e.table].bundles.length + (m - 1 - j));
          fly('bundle', from, null, { toFn: crewChest(key), dur: 0.18, h: 0.4, spin: 0, onLand: () => { const C = C_of(key); if (C) sparkle(C.chest.x, C.chest.y, C.chest.z, '#ffe07a', 2); } });
          break;
        }
        case 'pad_drain': {
          const key = workerKey(St, e.worker); if (!key) break;
          drainUntil.set(e.pad, clock + 0.3);
          const gate = coinGate.get(e.pad) || 0;
          if (now < gate) break;
          coinGate.set(e.pad, now + 1 / 12);
          const P = PADS.find((p) => p.id === e.pad);
          const C = C_of(key);
          if (!P || !C) break;
          // 동전은 돈 뭉치만큼 크게(지름 약 0.25 m) 날려서 내는 순간도 보이게(리뷰 2)
          fly('coin', C.chest.clone(), null, { to: v3(P.x + (Math.random() - 0.5) * 0.3, 0.14, P.z + (Math.random() - 0.5) * 0.3), dur: 0.34, h: 0.9, spin: PI * 2, scale: 1.8, onLand: () => sparkle(P.x, 0.2, P.z, '#ffe07a', 1) });
          break;
        }
        case 'buy': {
          if (e.upgrade === 'neon') { neonBootT = clock + 0.3; const p0 = neon.position; burstConfetti(p0.x, p0.y - 0.4, p0.z + 0.4, 60); }
          const P = PADS.find((p) => p.id === e.pad);
          if (P) {
            sinking.push({ x: P.x, z: P.z, t: clock });
            puff(P.x, 0.2, P.z, '#e8dcc6', 16, 0.7);
            burstConfetti(P.x, 0.8, P.z, 40);
            buildFx(P.x, P.z, false);
          }
          const st = BUILD_OF[e.upgrade];
          if (st && ST[st]) {
            ST[st].popT = 0;
            const s2 = STATIONS[st] || STATIONS.DT;
            puff(s2.x, 0.3, s2.z, '#efe4d0', 22, 1.0);
            burstConfetti(s2.x, 1.6, s2.z, 50, 1.15);
            if (!P || Math.hypot(P.x - s2.x, P.z - s2.z) > 1.5) buildFx(s2.x, s2.z, true);
            for (const C of crew.values()) C.A.play('cheer');
          }
          break;
        }
        case 'staff': {
          if (e.role === 'cashier') { const A = cashiers.get(e.id); if (A) A.play('spawn'); const p = CASHIER_POST[e.id]; if (p) puff(p[0], 0.3, p[1], '#efe4d0', 12, 0.6); }
          break;
        }
        case 'cust_angry': {
          const c = custs.get(e.customer);
          if (c) { c.A.setMood('angry'); c.A.play('stomp'); const hp = c.A.head; puff(hp.x, hp.y - 0.2, hp.z, '#e5533d', 10, 0.45); }
          break;
        }
        case 'cust_leave': { const c = custs.get(e.customer); if (c) { c.A.setMood('happy'); c.A.play('wave'); } break; }
        case 'cust_turnaway': { if (mode === 'play' && clock - turnPuffAt > 0.4) { turnPuffAt = clock; puff(DOOR[0] - 0.35, 1.1, DOOR[1], '#c9b8a0', 10, 0.55); } break; } // 문에서 돌아간 손님: 문간에 작은 먼지
        case 'car_angry': { const car = cars.get(e.car); if (car) { puff(car.g.position.x, 1.6, car.g.position.z, '#e5533d', 12, 0.6); car.A.setMood('angry'); } break; }
        default: break;
      }
    }
  }

  // ================================================================
  // 하루 시작·모드
  // ================================================================
  function clearDay() {
    equipment.reset();
    flights.length = 0; pending.clear(); landT.clear(); flipT.clear(); custBag.clear(); sinking.length = 0;
    for (const f of fxPool) { f.on = false; f.ring.visible = f.ring2.visible = f.pillar.visible = false; }
    for (const c of custs.values()) actors.remove(c.A);
    custs.clear();
    for (const car of cars.values()) { actors.remove(car.A); scene.remove(car.g); }
    cars.clear();
    for (const A of cashiers.values()) actors.remove(A);
    cashiers.clear();
    for (const [k, C] of crew) if (!/^s\d$/.test(k)) { actors.remove(C.A); crew.delete(k); }
    for (const v of padVis.values()) { v.icon.visible = false; v.ring.visible = false; }
  }
  function lobbyCafe(on) {
    if (on && !lobbyCust.length) {
      [[0, 101], [1, 202], [3, 303]].forEach(([si, seed]) => {
        const A = actors.createCustomer({ id: `lc${si}`, seed });
        const [x, z] = SEATS[si];
        const tx = 6.9, tz = si < 2 ? 3.6 : 5.6;
        A.setPlacement(x, z, Math.atan2(tx - x, tz - z));
        A.setSeated(true, 0.46); A.play('eat'); A.setMood('happy');
        A.setCarry('none');
        lobbyCust.push(A);
      });
    } else if (!on) { for (const A of lobbyCust) actors.remove(A); lobbyCust.length = 0; }
  }
  function setOpen(id, open, instant) {
    const s = ST[id];
    if (!s) return;
    if (s.open === open) return;
    s.open = open;
    s.pivot.visible = open;
    if (s.site) s.site.visible = !open;
    if (open && !instant) s.popT = 0; else s.popT = 9;
    // 바닥 그림자: 조립대·드라이브 스루는 짓기 전엔 바닥에 테이프뿐이라 그림자를 숨김(그릴 자리는 덮개 받침이 있어 그대로)
    if (!id.startsWith('G')) staticBlobs.userData.ids.forEach((bid, i) => { if (bid !== id) return; staticBlobs.setMatrixAt(i, open ? staticBlobs.userData.mats[i] : ZERO_M); staticBlobs.instanceMatrix.needsUpdate = true; });
  }
  function openFromState(St, instant) {
    St.grills.forEach((g) => setOpen(g.id, g.open, instant));
    St.islands.forEach((i) => setOpen(i.id, i.open, instant));
    St.registers.forEach((r) => setOpen(r.id, r.open, instant));
    setOpen('DT', St.drive.open, instant);
  }
  function lobbyOpen() { for (const id of ['G2', 'G3', 'A2', 'R2', 'DT']) setOpen(id, false, true); for (const id of ['G1', 'A1', 'R1']) setOpen(id, true, true); }

  // ================================================================
  // 매 화면
  // ================================================================
  const dummy = new THREE.Object3D();
  const cursor = { burger: 0, patty: 0, bundle: 0, coin: 0 };
  function putItem(kind, p, rx = 0, ry = 0, rz = 0, s = 1, sy = s) {
    const m = items[kind];
    const i = cursor[kind]++;
    if (i >= m.instanceMatrix.count) return;
    dummy.position.copy(p); dummy.rotation.set(rx, ry, rz); dummy.scale.set(s, sy, s);
    dummy.updateMatrix();
    m.setMatrixAt(i, dummy.matrix);
  }
  const popScale = (key, top) => { const t = clock - (landT.get(key) ?? -9); if (!top || t > 0.12) return 1; return 1 + 0.25 * Math.exp(-t * 25) * Math.cos(t * 20); };
  function drawPile(kind, key, count, posFn, sc = 1) {
    const shown = Math.max(0, count - (pending.get(key) || 0));
    const comp = 1 - 0.03 * Math.max(0, 1 - (clock - (landT.get(key) ?? -9)) / 0.12);
    let base = null;
    for (let i = 0; i < shown; i++) {
      const r = posFn(i);
      const [p, ry] = Array.isArray(r) ? r : [r, (i * 2.399) % (PI * 2)];
      if (i === 0) base = p.y;
      const pp = p.clone(); pp.y = base + (p.y - base) * comp;
      const s = popScale(key, i === shown - 1) * sc;
      putItem(kind, pp, 0, kind === 'bundle' ? ry : ry, 0, s);
    }
  }
  const prevHead = new Map();

  function updateCrew(St, alpha, dt, practiceList) {
    const seen = new Set();
    const list = St ? St.workers : practiceList || [];
    let di = 0;
    const col = new THREE.Color();
    for (const w of list) {
      const isRunner = w.kind === 'runner';
      const slot = w.slot || 0;
      const key = !isRunner && slot > 0 ? `s${slot}` : w.id;
      seen.add(key);
      let C = crew.get(key);
      if (!C) {
        const A = actors.createWorker({ id: key, seed: (slot || 17) * 7919 + (isRunner ? 31 : 0), color: isRunner ? null : SLOT_COLOR(slot), role: isRunner ? 'runner' : 'player', name: `${slot}P` });
        A.play(isRunner ? 'wave' : 'spawn');
        C = { A, chain: createChain(12), key, kind: null, n: 0, svx: 0, svz: 0, ax: 0, az: 0, anchor: new THREE.Vector3(), up: new THREE.Vector3(), side: new THREE.Vector3(), fwd: new THREE.Vector3(), anchorOk: false, headW: new THREE.Vector3(), chest: new THREE.Vector3(), x: w.x, z: w.z, slot, runner: isRunner, walkIn: isRunner ? 1 : 0 };
        crew.set(key, C);
      }
      // 보간 위치
      const x = lerp(w.px ?? w.x, w.x, alpha), z = lerp(w.pz ?? w.z, w.z, alpha);
      let yx = x, yz = z;
      if (C.walkIn > 0) { C.walkIn = Math.max(0, C.walkIn - dt / 0.8); yz = lerp(z, -6.2, C.walkIn); } // 러너: 직원 문에서 걸어 들어옴
      C.x = yx; C.z = yz;
      C.A.setPlacement(yx, yz, w.heading || 0);
      const sp = Math.hypot(w.vx || 0, w.vz || 0);
      C.A.setLocomotion(C.walkIn > 0 ? 1.6 : sp);
      // 몸 가속(몸 기준) → 흔들림 사슬
      const k = 1 - Math.exp(-dt / 0.05);
      const nvx = C.svx + ((w.vx || 0) - C.svx) * k, nvz = C.svz + ((w.vz || 0) - C.svz) * k;
      const axW = dt > 0 ? (nvx - C.svx) / dt : 0, azW = dt > 0 ? (nvz - C.svz) / dt : 0;
      C.svx = nvx; C.svz = nvz;
      const h = w.heading || 0, ch = Math.cos(h), sh = Math.sin(h);
      const aLx = axW * ch - azW * sh, aLz = axW * sh + azW * ch;
      const bLx = (w.pushX || 0) * ch - (w.pushZ || 0) * sh, bLz = (w.pushX || 0) * sh + (w.pushZ || 0) * ch;
      const kind = w.carry ? w.carry.kind : null;
      const n = w.carry ? w.carry.owners.length : 0;
      const shownN = Math.max(0, n - (pending.get(`w:${key}`) || 0));
      if (kind) C.kind = kind;
      const hh = (C.kind === 'burger' ? H.burger : H.patty);
      stepChain(C.chain, Math.max(shownN, 1), hh, aLx, aLz, dt, bLx, bLz);
      C.n = n;
      const hasStack = n > 0 || (pending.get(`w:${key}`) || 0) > 0;
      C.A.setCarry(hasStack ? 'stack' : 'none', clamp(n / 10, 0, 1) * (kind === 'burger' ? 1 : 0.4));
      const top = C.chain.ox[shownN] || 0, topz = C.chain.oz[shownN] || 0;
      C.A.setLean(-top * 0.25, -topz * 0.25);
      // 바닥 원판(사람·봇 일꾼만)
      if (!isRunner && slot > 0) {
        const pt = pingAt.get(slot);
        const pu = pt != null ? clock - pt : 9;
        const pulse = pu < 1.2 ? 1 + 0.25 * Math.max(0, Math.sin(pu * PI * 2 / 0.6)) : 1;
        dummy.position.set(yx, 0.012, yz); dummy.rotation.set(0, 0, 0); dummy.scale.set(pulse, 1, pulse); dummy.updateMatrix();
        discs.setMatrixAt(di, dummy.matrix); col.set(SLOT_COLOR(slot)); discs.setColorAt(di, col); di++;
      }
      // 계산원 같은 일꾼은 없음. 서는 동작: 고리 안에서 멈추면 살짝 숙이는 것은 pickup/drop 이 함
    }
    for (const [k2, C] of crew) if (!seen.has(k2)) { actors.remove(C.A); crew.delete(k2); }
    discs.count = di; discs.instanceMatrix.needsUpdate = true; if (discs.instanceColor) discs.instanceColor.needsUpdate = true;
  }

  function updateCustomers(St, dt) {
    const seen = new Set();
    for (const c of St.customers) {
      seen.add(c.id);
      let V = custs.get(c.id);
      if (!V) {
        const A = actors.createCustomer({ id: `c${c.id}`, seed: c.look });
        V = { A, x: c.x, z: c.z, h: -PI / 2, state: c.state, gone: 0 };
        A.play('spawn');
        custs.set(c.id, V);
        if (c.tut) { V.x = c.x; V.z = c.z; }
      }
      const kx = 1 - Math.exp(-dt * 18);
      const dx = c.x - V.x, dz = c.z - V.z;
      V.x += dx * kx; V.z += dz * kx;
      const moving = Math.hypot(dx, dz) > 0.02;
      V.moving = moving; V.c = c;
      let want = V.h;
      if (moving) want = Math.atan2(dx, dz);
      else if (c.state === 'queue' || c.state === 'overflow') want = -PI / 2;
      else if (c.state === 'eat' && c.seat >= 0) { const tz = c.seat < 2 ? 3.6 : 5.6; want = Math.atan2(6.9 - c.x, tz - c.z); }
      let d = want - V.h; while (d > PI) d -= 2 * PI; while (d < -PI) d += 2 * PI;
      V.h += d * Math.min(1, dt * 10);
      V.A.setLocomotion(moving ? c.speed : 0);
      const seated = c.state === 'eat' && c.path.length === 0;
      if (seated !== V.seated) { V.seated = seated; V.A.setSeated(seated, 0.46); if (seated) V.A.play('eat'); else V.A.stop('eat'); }
      const waiting = c.state === 'queue' || c.state === 'overflow';
      const pr = c.patienceMax > 0 ? c.patience / c.patienceMax : 1;
      if (c.state === 'angry') V.A.setMood('angry');
      else if (c.state === 'leave' || c.state === 'eat') V.A.setMood('happy');
      else if (waiting && pr < 0.4 && !(c.tut && !St.firstSale)) { V.A.setMood('impatient'); if (!moving) V.A.play('tap-foot'); }
      else { V.A.setMood(waiting ? 'waiting' : 'neutral'); V.A.stop('tap-foot'); }
      if (!waiting) V.A.stop('tap-foot');
      V.A.setPhone(Boolean(V.A.phoneUser && waiting && !moving && pr > 0.4));
      V.A.setCarry(custBag.has(c.id) && !seated ? 'bag' : 'none');
    }
    // 그리기만 하는 비켜 서기: 걷는 손님끼리 0.6 m 안이면 서로 옆으로 최대 0.35 m 밀어 몸이 겹치지 않게(sim 위치는 그대로, 리뷰 1)
    const live = [...custs.entries()].filter(([id]) => seen.has(id)).map(([, V]) => V);
    for (const V of live) {
      let px = 0, pz = 0;
      if (V.moving) {
        for (const O of live) {
          if (O === V) continue;
          let ex = V.x - O.x, ez = V.z - O.z, d = Math.hypot(ex, ez);
          if (d > 0.6) continue;
          if (d < 1e-3) { const sg = V.c.id > O.c.id ? 1 : -1; ex = Math.cos(V.h) * sg; ez = -Math.sin(V.h) * sg; d = 1e-3; } else { ex /= d; ez /= d; }
          px += ex * (0.6 - d); pz += ez * (0.6 - d);
        }
      }
      const pl = Math.hypot(px, pz), cap = 0.35;
      if (pl > cap) { px *= cap / pl; pz *= cap / pl; }
      const k = Math.min(1, dt * 6);
      V.ox = (V.ox || 0) + (px - (V.ox || 0)) * k; V.oz = (V.oz || 0) + (pz - (V.oz || 0)) * k;
      V.A.setPlacement(V.x + V.ox, V.z + V.oz, V.h);
    }
    for (const [id, V] of custs) if (!seen.has(id)) {
      V.gone += dt;
      V.A.setLocomotion(0);
      if (V.gone > 0.3) { actors.remove(V.A); custs.delete(id); custBag.delete(id); }
      else V.A.setPlacement(V.x, V.z, V.h);
    }
  }

  function updateCars(St, dt) {
    const seen = new Set();
    for (const c of St.drive.cars) {
      seen.add(c.id);
      let V = cars.get(c.id);
      if (!V) { V = makeCar(c); cars.set(c.id, V); }
      // 화난 차는 바깥 차선으로 비켜 지나감(앞차를 뚫지 않게)
      const tx = c.state === 'angry' ? -15.4 : CAR_STOPS[0][0];
      V.x += (tx - V.x) * Math.min(1, dt * 2.5);
      const dzv = c.z - V.z;
      V.z = c.z;
      V.g.position.set(V.x, -0.49, V.z);
      V.g.rotation.y = c.state === 'angry' ? clamp((tx - V.x) * -0.15, -0.25, 0.25) : 0;
      for (const w of V.wheels) w.rotation.x += dzv / 0.35;
      if (c.stop === 0 && c.state === 'wait' && !V.waved) { V.waved = true; V.A.play('wave'); }
    }
    for (const [id, V] of cars) if (!seen.has(id)) {
      V.gone += dt;
      V.z += 4 * dt; V.g.position.z = V.z;
      if (V.gone > 1.2) { actors.remove(V.A); scene.remove(V.g); cars.delete(id); }
    }
    const atWin = St.drive.cars.some((c) => c.stop === 0 && c.state === 'wait');
    hatchOpen += ((atWin ? 1 : 0) - hatchOpen) * Math.min(1, dt * 4);
    hatchGlass.position.z = -2.05 - STATIONS.DT.z + hatchOpen * 0.95;
  }

  function updateCashiers(St) {
    const want = new Set(St ? St.cashiers.map((c) => c.reg) : []);
    for (const reg of want) {
      if (cashiers.has(reg)) continue;
      const A = actors.createWorker({ id: `cash${reg}`, seed: reg === 'R1' ? 4242 : 5151, role: 'cashier' });
      const [x, z] = CASHIER_POST[reg];
      A.setPlacement(x, z, PI / 2);
      A.play('spawn');
      cashiers.set(reg, A);
    }
    for (const [reg, A] of cashiers) if (!want.has(reg)) { actors.remove(A); cashiers.delete(reg); }
  }

  // 다 산 앞줄 발판 자리에 남는 작은 기념 소품(리뷰 1: 발판을 다 사면 앞쪽 띠가 비어 썰렁했음). 바닥에 낮게, 길을 막지 않는 장식
  const TRACK_OF = { S1: ['carry1', 'carry2', 'carry3'], S2: ['speed1', 'speed2'], S3: ['heat1', 'heat2'], S4: ['asm1', 'asm2'], S5: ['cashier1', 'runner1', 'cashier2', 'runner2'], S6: ['recipe', 'neon'] };
  const mementos = {};
  {
    const cyl = (r0, r1, h, n = 14) => new THREE.CylinderGeometry(r0, r1, h, n);
    const mk = {
      S1: (B) => { const cs = ['#ff5a5f', '#3ab4ff', '#ffc93c', '#5ee07a']; cs.forEach((c, k) => B.add('gloss', M.place(M.trayGeometry(0.8, 0.6), 0.03 * (k % 2 ? 1 : -1), 0.02 + k * 0.07, 0.02 * k, 0, 0.12 * (k - 1.5), 0), c)); },
      S2: (B) => {
        B.add('wood', M.place(M.RB(1.0, 0.05, 0.36, 0.02, 2), 0, 0.3, 0), '#c48a52');
        for (const sx of [-0.44, 0.44]) B.add('woodDark', M.place(M.RB(0.06, 0.3, 0.32, 0.015, 2), sx, 0.15, 0), '#7a5530');
        const shoe = (x, c) => { for (const dz of [-0.07, 0.07]) { B.add('gloss', M.place(M.RB(0.12, 0.08, 0.26, 0.035, 1), x, 0.365, dz), c); B.add('paint', M.place(M.RB(0.13, 0.02, 0.27, 0.01, 1), x, 0.33, dz), '#f4efe6'); } };
        shoe(-0.22, '#FF6B5B'); shoe(0.22, '#3ab4ff');
      },
      S3: (B) => {
        B.add('gloss', M.place(M.lathe([[0, 0], [0.11, 0], [0.12, 0.02], [0.12, 0.5], [0.09, 0.58], [0.04, 0.62], [0, 0.62]], 18), 0, 0.04, 0), '#D8432F');
        B.add('dark', M.place(cyl(0.025, 0.025, 0.08, 8), 0, 0.7, 0), '#2b2622');
        B.add('dark', M.place(M.RB(0.16, 0.03, 0.04, 0.01, 1), 0.06, 0.74, 0), '#2b2622');
        B.add('chrome', M.place(new THREE.CircleGeometry(0.035, 12), 0.0, 0.55, 0.125), '#e3e6e9');
        B.add('paint', M.place(M.RB(0.5, 0.04, 0.5, 0.015, 2), 0, 0.02, 0), '#F2B33D');
      },
      S4: (B) => {
        B.add('wood', M.place(M.RB(0.8, 0.28, 0.5, 0.02, 2), 0, 0.14, 0), '#c9925a');
        for (const sx of [-0.36, 0.36]) B.add('woodDark', M.place(M.RB(0.06, 0.3, 0.52, 0.01, 1), sx, 0.15, 0), '#8a5a30');
        for (const [bx, bz] of [[-0.2, -0.08], [0.05, 0.08], [0.22, -0.06]]) B.add('gloss', M.place(M.lathe([[0, 0], [0.14, 0], [0.15, 0.02], [0.12, 0.08], [0.06, 0.11], [0, 0.115]], 14), bx, 0.28, bz), '#E0A458');
      },
      S5: (B) => {
        // 직원 사물함(청록 두 칸 문, 통풍 홈, 놋쇠 손잡이) + 위에 접힌 앞치마
        B.add('paint', M.place(M.RB(0.74, 0.92, 0.42, 0.03, 2), 0, 0.46, 0), '#2F6F6A');
        for (const sx of [-0.18, 0.18]) {
          B.add('paint', M.place(M.RB(0.34, 0.84, 0.02, 0.015, 2), sx, 0.47, 0.215), '#3a8079');
          for (let k = 0; k < 4; k++) B.add('dark', M.place(M.RB(0.2, 0.014, 0.01, 0.004, 1), sx, 0.78 - k * 0.04, 0.228), '#1F4D49');
          B.add('brass', M.place(M.RB(0.025, 0.1, 0.03, 0.008, 1), sx + (sx < 0 ? 0.12 : -0.12), 0.48, 0.235), '#c9a24f');
        }
        B.add('cloth', M.place(M.RB(0.44, 0.06, 0.3, 0.02, 2), 0, 0.95, 0), '#f7f1e6');
        B.add('cloth', M.place(M.RB(0.44, 0.03, 0.3, 0.015, 2), 0.02, 0.995, 0.01, 0, 0.1, 0), '#2F6F6A');
      },
      S6: (B) => {
        for (const sz of [-1, 1]) { B.add('paint', M.place(M.RB(0.6, 0.78, 0.03, 0.02, 2), 0, 0.4, sz * 0.13, sz * -0.32), '#1F4D49'); B.add('paint', M.place(M.RB(0.5, 0.06, 0.035, 0.01, 1), 0, 0.68, sz * 0.105, sz * -0.32), '#F2B33D'); }
        B.add('glow', M.place(new THREE.CircleGeometry(0.12, 5), 0, 0.42, 0.26, -0.32), '#F2B33D');
      }
    };
    for (const P of PADS) {
      if (P.building || !mk[P.id]) continue;
      const B = new M.Builder();
      mk[P.id](B);
      // 받침(리뷰 2: 소화기·사물함이 바닥에 놓고 간 물건처럼 보였음): 낮은 청록 받침 + 크림 윗판 + 겨자 앞 테. 소품은 그 위(8 cm)
      const B2 = new M.Builder();
      B2.add('paint', M.place(M.RB(1.08, 0.07, 1.08, 0.025, 2), 0, 0.035, 0), '#2F6F6A');
      B2.add('paint', M.place(M.RB(0.98, 0.012, 0.98, 0.01, 1), 0, 0.074, 0), '#f3e6cc');
      B2.add('paint', M.place(M.RB(1.1, 0.03, 0.05, 0.01, 1), 0, 0.05, 0.53), '#F2B33D');
      const props = B.build(MAT, { noCast: ['dark', 'chrome', 'brass'] });
      props.position.y = 0.08;
      const g = new THREE.Group();
      g.add(B2.build(MAT, { cast: false }), props); // 받침은 그림자 지도에서 뺌(그림자 패스 호출 수)
      g.position.set(P.x, 0, P.z); g.visible = false;
      scene.add(g);
      mementos[P.id] = g;
    }
  }
  function updateMementos(St) {
    for (const [id, g] of Object.entries(mementos)) {
      const done = Boolean(St && mode !== 'lobby' && St.owned && TRACK_OF[id].every((u) => St.owned[u]) && !St.pads.some((p) => p.id === id));
      if (done && !g.visible) { g.visible = true; g.userData.t = clock; }
      if (!done) g.visible = false;
      if (g.visible) { const u = clamp((clock - (g.userData.t || 0)) / 0.5, 0, 1); const sp = 1 + 0.15 * Math.sin(u * PI) ; g.scale.setScalar(Math.max(0.01, ease(u) * sp)); }
    }
  }
  function updatePads(St, dt) {
    let pi = 0;
    const live = new Set();
    if (St && mode === 'play') {
      for (const p of St.pads) {
        live.add(p.id);
        const v = padView(p.id);
        if (v.up !== p.upgrade) { v.up = p.upgrade; v.icon.material.map = iconTex[iconOf(p.upgrade)]; v.icon.material.needsUpdate = true; }
        const rise = p.risingT > 0 ? 1 - p.risingT / 1.2 : 1;
        const ok = St.wallet + 1e-6 >= p.price - p.paid;
        const draining = (drainUntil.get(p.id) || 0) > clock;
        const pulse = ok ? 1 + 0.025 * Math.sin(clock * 5) : 1;
        // 새 발판은 0.6 배에서 용수철로 튀어 오름(0.35초에 한 번 넘쳤다 자리 잡음, 리뷰 2: 그냥 나타나서 보상 같지 않았음)
        // 산 발판이 가라앉고 충격파가 퍼진 뒤(0.5초) 나타남. 그 전엔 안 그림
        const el = (1 - rise) > 0 ? (1.2 - p.risingT) - 0.5 : 9;
        if (el < 0) { v.icon.visible = false; v.ring.visible = false; continue; }
        const spring = el < 0.7 ? 1 - 0.4 * Math.exp(-el * 7) * Math.cos(el * 15) : 1;
        const sc = pulse * spring;
        const y = -0.08 + 0.065 * ease(clamp(el / 0.3, 0, 1)) + (draining ? -0.008 : 0); // 판 윗면이 바닥과 같은 높이(테가 3 cm 위)
        dummy.position.set(p.x, y, p.z); dummy.rotation.set(0, 0, 0); dummy.scale.set(sc, 1 + 0.6 * (spring - 1), sc); dummy.updateMatrix();
        padPlates.setMatrixAt(pi, dummy.matrix);
        dummy.position.set(p.x, y + 0.045, p.z); dummy.updateMatrix();
        padRims.setMatrixAt(pi, dummy.matrix); pi++;
        v.icon.visible = true; v.ring.visible = true;
        v.icon.position.set(p.x, y + 0.036, p.z - 0.1); v.icon.scale.setScalar(Math.max(0.01, spring)); // 아이콘은 판 위쪽으로(이름표는 아래 가장자리 밖에)
        v.icon.userData.uDesat.value = ok ? 0 : 0.5;
        v.ring.position.set(p.x, y + 0.04, p.z);
        const fr = p.price > 0 ? clamp(p.paid / p.price, 0, 1) : 0;
        v.ring.geometry.setDrawRange(0, Math.floor(fr * 64) * 6);
      }
    }
    for (const [id, v] of padVis) if (!live.has(id)) { v.icon.visible = false; v.ring.visible = false; }
    for (let i = sinking.length - 1; i >= 0; i--) {
      const s = sinking[i];
      const u = (clock - s.t) / 0.5;
      if (u >= 1) { sinking.splice(i, 1); continue; }
      dummy.position.set(s.x, -0.015 - 0.12 * ease(u), s.z); dummy.rotation.set(0, 0, 0); dummy.scale.set(1 - 0.3 * u, 1, 1 - 0.3 * u); dummy.updateMatrix();
      padPlates.setMatrixAt(pi, dummy.matrix);
      dummy.position.y += 0.045; dummy.updateMatrix(); padRims.setMatrixAt(pi, dummy.matrix); pi++;
    }
    padPlates.count = pi; padPlates.instanceMatrix.needsUpdate = true;
    padRims.count = pi; padRims.instanceMatrix.needsUpdate = true;
  }

  function updateStations(St, dt) {
    for (const s of Object.values(ST)) {
      if (s.popT < 2) {
        s.popT += dt;
        const u = s.popT;
        // 0.6 에서 용수철로 1 까지
        const sc = 1 - 0.4 * Math.exp(-u * 7) * Math.cos(u * 16);
        s.pivot.scale.setScalar(Math.max(0.01, sc));
      } else s.pivot.scale.setScalar(1);
    }
    // 등록기 서랍·깃발
    for (const [id, R] of Object.entries(regParts)) {
      R.t += dt;
      const out = R.t < 0.9 ? Math.sin(Math.min(1, R.t / 0.12) * PI / 2) * (R.t > 0.6 ? 1 - (R.t - 0.6) / 0.3 : 1) : 0;
      R.drawer.position.x = R.base - out * 0.08;
      R.flag.position.y = 1.42 + (R.t < 1.2 ? Math.min(1, R.t / 0.1) * 0.1 * (R.t > 0.9 ? 1 - (R.t - 0.9) / 0.3 : 1) : 0);
    }
    void St;
  }

  // 그릴 위 패티·불꽃·연기, 조립 장면
  const gcol = new THREE.Color();
  function updateCooking(St, dt) {
    let gi = 0, fi = 0;
    if (St?.kitchen.fries.remaining && Math.random() < dt * (low ? 4 : 10)) {
      const x = (St.equipment.fryer && Math.random() > .5 ? -.97 : -1.73) + (Math.random() - .5) * .37;
      emit(soft, { x, y: 1.14, z: -6.02, vy: .55, life: 1.18, s0: .14, s1: .58, a: .25, color: '#fff6d8', curl: .17, drag: .35 });
      emit(glowP, { x, y: 1.13, z: -5.95, vy: 1.4, life: .31, s0: .048, s1: .019, a: .8, color: '#ffe9a3', g: 9.8, drag: .6 });
    }
    const grills = St ? St.grills : [{ id: 'G1', open: true, spots: lobbyGrill, tray: 5, trayCap: 10 }];
    if (!St) for (let i = 0; i < 4; i++) lobbyGrill[i] = (lobbyGrill[i] + dt / 9.6) % 1;
    const heat = St ? (St.upgrades.heat || 0) : 0;
    for (const g of grills) {
      if (!g.open) { grillLights[['G1', 'G2', 'G3'].indexOf(g.id)].intensity = 0; continue; }
      const gx = STATIONS[g.id].x;
      for (let j = 0; j < 4; j++) {
        const p = spotPos(g.id, j);
        const ft = flipT.get(`${g.id}:${j}`);
        const nt = flipT.get(`${g.id}:${j}:new`);
        let rx = 0, lift = 0, s = 1;
        if (ft != null && clock - ft < 0.35) {
          const u = (clock - ft) / 0.35;
          rx = u * PI;
          lift = .96 * u * (1 - u) + .035 * (1 - Math.cos(rx));
        }
        if (nt != null && clock - nt < 0.2) s = 0.6 + 2 * (clock - nt);
        dummy.position.set(p.x, p.y + lift, p.z); dummy.rotation.set(rx, j * 1.3, 0); dummy.scale.set(s, 1, s); dummy.updateMatrix();
        gPatty.setMatrixAt(gi, dummy.matrix);
        aCook.setX(gi, g.spots[j]);
        gi++;
        // 기름 튐
        if (Math.random() < dt * 1.5) emit(glowP, { x: p.x + (Math.random() - 0.5) * 0.3, y: 0.97, z: p.z + (Math.random() - 0.5) * 0.3, vx: (Math.random() - 0.5) * 0.8, vy: 1.2 + Math.random(), vz: (Math.random() - 0.5) * 0.8, life: 0.35, s0: 0.05, s1: 0.02, a: 0.9, color: '#ffd27a', g: 6, drag: 0.5 });
      }
      // 불꽃(앞 구멍)
      const flick = 0.6 + 0.3 * (0.5 + 0.5 * Math.sin(clock * 13 + gx) * Math.sin(clock * 7.3 + gx * 2));
      for (let k = 0; k < FLAMES_PER; k++) {
        const fx = gx - 0.84 + k * (1.68 / (FLAMES_PER - 1)) + 0.025 * Math.sin(k * 7.1);
        const hgt = (0.62 + 0.26 * Math.sin(clock * 8 + k * 1.7 + gx) + 0.12 * Math.sin(clock * 13.7 + k * 2.9)) * (1 + 0.2 * heat);
        dummy.position.set(fx, 0.3, STATIONS[g.id].z + 0.51 + (k % 2) * 0.012); dummy.rotation.set(0, 0, 0); dummy.scale.set(0.9 + 0.2 * ((k * 0.37) % 1), hgt, 1); dummy.updateMatrix();
        flames.setMatrixAt(fi++, dummy.matrix);
      }
      grillLights[['G1', 'G2', 'G3'].indexOf(g.id)].intensity = flick;
      // 연기: 쟁반이 차 있으면 더
      const rate = (g.tray >= g.trayCap ? 7 : 4.5) * (low ? 0.45 : 1);
      if (Math.random() < dt * rate) {
        const sx = gx + (Math.random() - 0.5) * 1.5;
        emit(soft, { x: sx, y: 1.0, z: -5.95 + Math.random() * 0.3, vx: (Math.random() - 0.5) * 0.1, vy: 0.4, vz: -0.08, life: 3.0, s0: 0.3, s1: 1.0, a: 0.28, color: '#8f8478', curl: 0.35, drag: 0.05 }); // 흰 타일 앞에서도 보이게 짙게(리뷰 1)
      }
    }
    gPatty.count = gi; gPatty.instanceMatrix.needsUpdate = true; aCook.needsUpdate = true;
    flames.count = fi; flames.instanceMatrix.needsUpdate = true;
    flameMat.uniforms.uTime.value = clock;
    flameMat.uniforms.uBlue.value = heat >= 1 ? 1 : 0;
    // 뒤 선반의 실제 재료통에서 한 장씩 꺼냅니다. 업그레이드 뒤에는 치즈도 두 번 올립니다.
    for (const k of Object.keys(parts)) parts[k].count = 0;
    const isls = St ? St.islands : [{ id: 'A1', open: true, building: (clock / 1.8) % 1, inBin: [1] }];
    for (const isl of isls) {
      if (!isl.open || !(isl.inBin.length || isl.building > 0)) continue;
      const b = clamp(isl.building, 0, 1);
      const bp = buildPos(isl.id);
      const steps = [['bottom', 0, -.06], ['patty', .14], ['cheese', .28, .29],
        ['lettuce', .49, .49], ['tomato', .62, .71], ['top', .75, .09]];
      if (recipeOn) steps.splice(3, 0, ['cheese', .385, .29, PI / 4]);
      for (const [part, t0, x, yaw = 0] of steps) {
        if (b < t0) continue;
        const u = clamp((b - t0) / .15, 0, 1);
        const h = M.BURGER_STACK[part] + (recipeOn && t0 > .28 ? .012 : 0);
        const from = part === 'patty' ? inPos(isl.id, 0).add(v3(0, .42, .35)) : v3(bp.x + x, 2.04, bp.z - .35);
        const p = from.lerp(bp.clone().add(v3(0, h, 0)), ease(u));
        const arc = 4 * u * (1 - u);
        p.y += arc * .31;
        dummy.position.copy(p);
        dummy.rotation.set(.26 * arc, yaw + (1 - u) * 1.45, (part === 'lettuce' ? .55 : -.19) * arc);
        dummy.scale.setScalar(.54 + .46 * Math.min(1, u * 3.5));
        dummy.updateMatrix();
        const m = parts[part]; m.setMatrixAt(m.count++, dummy.matrix);
      }
    }
    for (const k of Object.keys(parts)) parts[k].instanceMatrix.needsUpdate = true;
  }

  function updateItems(St, dt) {
    for (const k of Object.keys(cursor)) cursor[k] = 0;
    if (St) {
      for (const g of St.grills) if (g.open) drawPile('patty', `tray:${g.id}`, g.tray, (i) => trayPos(g.id, i));
      for (const isl of St.islands) if (isl.open) {
        drawPile('patty', `in:${isl.id}`, isl.inBin.length, (i) => inPos(isl.id, i), IN_S);
        drawPile('burger', `out:${isl.id}`, isl.out.length, (i) => outPos(isl.id, i));
      }
      for (const r of St.registers) if (r.open) drawPile('burger', `rack:${r.id}`, r.rack.length, (i) => rackPos(r.id, i));
      if (St.drive.open) drawPile('burger', 'shelf', St.drive.shelf.length, (i) => shelfPos(i));
      for (const tb of ['C1', 'C2']) if (tb === 'C1' || St.drive.open) drawPile('bundle', `table:${tb}`, Math.min(48, St.cash[tb].bundles.length), (i) => cashPos(tb, i));
    } else {
      // 대기실: 그릴 쟁반·조립대에 조금 쌓아 둠
      for (let i = 0; i < 6; i++) putItem('patty', trayPos('G1', i), 0, i * 2.4, 0);
      for (let i = 0; i < 3; i++) putItem('burger', outPos('A1', i), 0, i * 2.4, 0);
      for (let i = 0; i < 5; i++) putItem('burger', rackPos('R1', i), 0, i * 2.4, 0);
      for (let i = 0; i < 8; i++) { const [p, ry] = cashPos('C1', i); putItem('bundle', p, 0, ry, 0); }
    }
    // 일꾼 쌓기
    for (const C of crew.values()) {
      if (!C.anchorOk || !C.kind) continue;
      const shownN = Math.max(0, C.n - (pending.get(`w:${C.key}`) || 0));
      const pop = popScale(`w:${C.key}`, true);
      for (let i = 0; i < shownN; i++) {
        const sl = stackSlot(C, i);
        if (!sl) break;
        const s = i === shownN - 1 ? pop : 1;
        // 기울기: 몸 기준 축 → 세계 회전
        _e.set(sl.tz, 0, -sl.tx);
        _q.setFromEuler(_e);
        const qBody = new THREE.Quaternion().setFromRotationMatrix(_m4.makeBasis(C.side, C.up, C.fwd));
        qBody.multiply(_q);
        qBody.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), i * 2.399));
        _s.set(s, s, s);
        _m4.compose(sl.p, qBody, _s);
        const m = items[C.kind]; const ii = cursor[C.kind]++;
        if (ii < m.instanceMatrix.count) m.setMatrixAt(ii, _m4);
      }
    }
    // 날아가는 것
    for (let i = flights.length - 1; i >= 0; i--) {
      const f = flights[i];
      f.t += dt;
      if (f.t < 0) continue;
      const u = clamp(f.t / f.dur, 0, 1);
      const to = f.toFn ? f.toFn() || f.to || f.from : f.to;
      if (f.toFn && to) f.to = to.clone();
      const e = ease(u);
      const p = f.from.clone().lerp(to, e);
      p.y += Math.sin(u * PI) * f.h * (1 - Math.abs(f.from.y - to.y) * 0.1);
      const ry = lerp(f.ry0, f.ry1, e) + f.spin * e;
      const rx = f.flip ? e * PI * 2 : 0;
      putItem(f.kind, p, rx, ry, 0, f.scale);
      if (u >= 1) {
        if (f.dest) addPending(f.dest, -1);
        if (f.onLand) f.onLand();
        flights.splice(i, 1);
      }
    }
    for (const k of Object.keys(items)) { const m = items[k]; m.count = Math.min(cursor[k], m.instanceMatrix.count); m.instanceMatrix.needsUpdate = true; }
  }

  function updateBlobs() {
    let bi = 0;
    const put = (x, z, w, d = w, h = 0) => { dummy.position.set(x, 0.008, z); dummy.rotation.set(0, h, 0); dummy.scale.set(w, 1, d); dummy.updateMatrix(); dynBlobs.setMatrixAt(bi++, dummy.matrix); };
    for (const C of crew.values()) put(C.x, C.z, 0.9);
    for (const V of custs.values()) put(V.x, V.z, V.A.scale < 1 ? 0.6 : 0.8);
    for (const A of cashiers.values()) put(A.root.position.x, A.root.position.z, 0.8);
    for (const A of lobbyCust) put(A.root.position.x, A.root.position.z, 0.8);
    for (const V of cars.values()) { dummy.position.set(V.x, -0.475, V.z); dummy.rotation.set(0, 0, 0); dummy.scale.set(2.3, 1, 4.8); dummy.updateMatrix(); dynBlobs.setMatrixAt(bi++, dummy.matrix); }
    dynBlobs.count = bi; dynBlobs.instanceMatrix.needsUpdate = true;
  }

  function updatePings() {
    let i = 0;
    const col = new THREE.Color();
    for (const [slot, t0] of pingAt) {
      const u = clock - t0;
      if (u > 1.2) continue;
      const C = crew.get(`s${slot}`);
      if (!C) continue;
      for (const off of [0, 0.6]) {
        const v = (u - off) / 0.6;
        if (v < 0 || v > 1) continue;
        dummy.position.set(C.x, 0.02, C.z); dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(0.8 + v * 1.6); dummy.updateMatrix();
        pings.setMatrixAt(i, dummy.matrix); col.set(SLOT_COLOR(slot)).multiplyScalar(1 - v); pings.setColorAt(i, col); i++;
      }
    }
    pings.count = i; pings.instanceMatrix.needsUpdate = true; if (pings.instanceColor) pings.instanceColor.needsUpdate = true;
  }

  function updateArrow(dt) {
    dt = Math.max(0, dt);
    if (!arrowT || mode !== 'play') { arrowShown = clamp(arrowShown - dt * 4, 0, 1); }
    else {
      const tgt = v3(arrowT.x, 0, arrowT.z);
      if (arrowShown <= 0) arrowPos.copy(tgt); else arrowPos.lerp(tgt, Math.min(1, dt * 8));
      arrowShown = clamp(arrowShown + dt * 4, 0, 1);
    }
    arrow.visible = arrowShown > 0.01; arrowRing.visible = arrow.visible;
    if (!arrow.visible) return;
    const r = (arrowT ? arrowT.r : 0.85) + 0.15;
    const bobY = Math.sin(clock * PI * 2 * 1.6) * 0.12;
    arrow.position.set(arrowPos.x, 2.35 + bobY, arrowPos.z);
    arrow.rotation.set(0, Math.sin(clock * 1.3) * 0.35, 0); // 늘 카메라 쪽을 보고 ±20° 만 흔듦(돌면 옆모습이 판때기처럼 보였음)
    arrow.scale.setScalar(1.25 * arrowShown);
    arrowRing.position.set(arrowPos.x, 0.03, arrowPos.z);
    const pul = 1 + 0.06 * Math.sin(clock * 6);
    arrowRing.scale.setScalar((r / 1.0) * pul);
    arrowRing.material.opacity = 0.75 * arrowShown;
  }

  // 하루 흐름에 따라 빛이 따뜻해지고 조금 어두워짐
  const keyA = new THREE.Color('#FFF1DC'), keyB = new THREE.Color('#FFB86E');
  const hemiSkyA = new THREE.Color('#FFF6E8'), hemiSkyB = new THREE.Color('#FFC98A');
  const bgTopA = new THREE.Color('#F3E4CC'), bgTopB = new THREE.Color('#F7B98A');
  const bgBotA = new THREE.Color('#E9C9A0'), bgBotB = new THREE.Color('#D98C6A');
  const floorLightA = new THREE.Color('#ffe2b0'), floorLightB = new THREE.Color('#ff9a4a');
  function updateLight(St) {
    const u = St ? clamp(St.t / St.dayLength, 0, 1) : 0.15;
    // 저녁 쪽(u 0.55 부터)이 한눈에 금빛이 되게: 키 빛 색·세기, 노출, 반구 하늘색, 창 빛줄기, 바닥 빛 자국, 바탕 노을
    const d = clamp((u - 0.45) / 0.55, 0, 1);
    const dd = d * d * (3 - 2 * d);
    key.color.copy(keyA).lerp(keyB, dd);
    key.intensity = KEY_I * (1 - 0.12 * dd);
    renderer.toneMappingExposure = 0.9 - 0.1 * dd;
    hemi.color.copy(hemiSkyA).lerp(hemiSkyB, dd);
    MAT.sky.color.setRGB(1, 1 - 0.22 * dd, 1 - 0.45 * dd);
    shaftMat.color.set('#ffe9c4').lerp(new THREE.Color('#ffae5a'), dd);
    shaftMat.opacity = 0.12 + 0.2 * dd;
    floorLightMat.color.copy(floorLightA).lerp(floorLightB, dd);
    floorLightMat.opacity = 0.16 + 0.24 * dd;
    for (const fl of floorLights) fl.scale.set(1, 1, 1 + 0.6 * dd);
    bgU.uTop.value.copy(bgTopA).lerp(bgTopB, dd);
    bgU.uBot.value.copy(bgBotA).lerp(bgBotB, dd);
    const closed = St && St.phase !== 'open';
    const want = closed ? doorIcons.closed : doorIcons.open;
    if (doorSign.material.map !== want) { doorSign.material.map = want; doorSign.material.needsUpdate = true; }
    signMat.color.setScalar(closed ? 0.6 : 1.12);
    haloMat.opacity = closed ? 0.12 : 0.32 + 0.03 * Math.sin(clock * 2);
    // 손님 문: 문 가까이 손님이 있으면 열림
    let near = 0;
    for (const V of custs.values()) near = Math.max(near, 1 - clamp(Math.hypot(V.x - DOOR[0], V.z - DOOR[1]) / 1.4, 0, 1));
    doorPivot.rotation.y += ((near > 0 ? -1.1 * Math.min(1, near * 2) : 0) - doorPivot.rotation.y) * 0.15;
  }

  // ---------- 카메라 ----------
  let fovNow = FOV;
  const _pv = new THREE.Vector2();
  function updateCamera(dt) {
    const w = window.innerWidth, h = window.innerHeight;
    const aspect = w / Math.max(1, h);
    let fov = aspect < 16 / 9 ? (2 * Math.atan(Math.tan((20 * PI) / 180) * (16 / 9) / aspect) * 180) / PI : FOV;
    if (mode === 'over') { overT += dt; fov *= lerp(1, 37 / 40, ease(clamp(overT / 1.2, 0, 1))); }
    if (pinnedFov) fov = pinnedFov;
    fovNow += (fov - fovNow) * (mode === 'over' ? 1 : Math.min(1, dt * 8));
    if (Math.abs(camera.fov - fovNow) > 1e-3 || camera.aspect !== aspect) { camera.fov = fovNow; camera.aspect = aspect; camera.updateProjectionMatrix(); }
    // 점 입자 크기: 세계 크기(m) → 화소(그리는 버퍼 높이 / (2 tan(fov/2)))
    const ps = renderer.getDrawingBufferSize(_pv).y / (2 * Math.tan((camera.fov * PI) / 360));
    soft.pts.material.uniforms.uScale.value = ps; glowP.pts.material.uniforms.uScale.value = ps;
    if (pinned) { camera.position.set(camArr[0], camArr[1], camArr[2]); camera.lookAt(camArr[3], camArr[4], camArr[5]); return; }
    const breathe = mode === 'lobby' ? 1 + 0.015 * Math.sin(clock * 0.35) : 1;
    camera.position.copy(CAM.look).addScaledVector(_v.copy(CAM.pos).sub(CAM.look), breathe);
    camera.lookAt(CAM.look);
  }
  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    const P = camera.projectionMatrix.elements[5];
    const ph = h * renderer.getPixelRatio();
    soft.pts.material.uniforms.uScale.value = (ph * P) / 2;
    glowP.pts.material.uniforms.uScale.value = (ph * P) / 2;
  }
  addEventListener('resize', resize);
  resize();

  // ================================================================
  // 바깥 손잡이
  // ================================================================
  const proj = new THREE.Vector3();
  const api = {
    renderer, scene, camera, actors,
    // 개발용: 카메라 고정 [x,y,z,lx,ly,lz,fov?] 또는 null
    setCam(a) { if (a && a.length >= 6) { camArr = a; pinned = true; pinnedFov = Number.isFinite(a[6]) ? a[6] : null; } else { pinned = false; pinnedFov = null; } fovNow = pinnedFov || fovNow; updateCamera(0); renderer.render(scene, camera); },
    setMode(m) {
      mode = m;
      if (m === 'lobby') { S = null; clearDay(); lobbyOpen(); lobbyCafe(true); overT = 0; arrowT = null; }
      if (m === 'over') { overT = 0; arrowT = null; for (const C of crew.values()) C.A.play('cheer'); }
    },
    beginDay(sim) {
      mode = 'play';
      lobbyCafe(false);
      clearDay();
      S = sim.state;
      openFromState(S, true);
      for (const C of crew.values()) { C.chain = createChain(12); C.n = 0; C.kind = null; }
    },
    onEvents,
    ping(slot) { pingAt.set(slot, clock); const C = crew.get(`s${slot}`); if (C) C.A.play('wave'); },
    pinged(slot) { const t0 = pingAt.get(slot); return t0 != null && clock - t0 < 1.2; },
    setArrow(t) { arrowT = t; },
    update(dt, St, alpha = 1, practiceList) {
      clock += dt;
      const live = mode === 'play' ? St || S : mode === 'over' ? S : null;
      equipment.update(live, clock);
      if (mode === 'play' && St) { S = St; openFromState(St, false); }
      updateStations(live, dt);
      if (mode === 'lobby') updateCrew(null, 1, dt, practiceList);
      else if (live) updateCrew(live, mode === 'over' ? 1 : alpha, dt);
      updateCashiers(live);
      if (live) { updateCustomers(live, dt); updateCars(live, dt); }
      for (const A of lobbyCust) void A;
      // 사람 자세(손 기준점이 여기서 정해짐)
      actors.update(dt, camera);
      for (const C of crew.values()) {
        C.anchorOk = C.A.getHandAnchor(_m4);
        if (C.anchorOk) {
          _m4.decompose(C.anchor, _q, _s);
          _m4.extractBasis(ax, ay, az);
          C.side.copy(ax).normalize(); C.up.copy(ay).normalize(); C.fwd.copy(az).normalize();
        }
        C.A.getHeadAnchor(C.headW);
        C.chest.copy(C.headW).add(_v.set(0, -0.85, 0));
      }
      updateCooking(live, dt);
      updateItems(live, dt);
      updatePads(live, dt);
      updateBlobs();
      updateRings(live);
      updatePings();
      updateArrow(dt);
      updateLight(live);
      updateShopLook(live);
      updateMementos(live);
      stepBuildFx(dt);
      stepPoints(soft, dt, clock);
      stepPoints(glowP, dt, clock);
      // 색종이
      let ci = 0;
      for (let i = conf.length - 1; i >= 0; i--) {
        const c = conf[i];
        c.life += dt;
        if (c.life > c.max || c.y < 0.02) { conf.splice(i, 1); continue; }
        c.vy -= 9 * dt; c.vx *= Math.exp(-1.8 * dt); c.vz *= Math.exp(-1.8 * dt); c.vy = Math.max(c.vy, -1.6);
        c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt; c.rx += c.wx * dt; c.ry += c.wy * dt;
      }
      for (const c of conf) { dummy.position.set(c.x, c.y, c.z); dummy.rotation.set(c.rx, c.ry, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); confetti.setMatrixAt(ci, dummy.matrix); confetti.setColorAt(ci, c.c); ci++; }
      confetti.count = ci; confetti.instanceMatrix.needsUpdate = true; if (confetti.instanceColor) confetti.instanceColor.needsUpdate = true;
      updateCamera(dt);
    },
    render() {
      renderer.info.reset();
      renderer.render(scene, camera);
    },
    project(x, y, z) {
      proj.set(x, y, z).project(camera);
      const w = window.innerWidth, h = window.innerHeight;
      return { x: (proj.x * 0.5 + 0.5) * w, y: (-proj.y * 0.5 + 0.5) * h, visible: proj.z < 1 && proj.z > -1 };
    },
    headOf(key) {
      if (key.startsWith('c')) { const V = custs.get(Number(key.slice(1))); return V ? api.project(V.A.head.x, V.A.head.y, V.A.head.z) : null; }
      const C = crew.get(key);
      if (!C) return null;
      // 쌓기가 머리보다 높으면 이름표를 쌓기 위로 올리지 않음(머리 위 고정)
      return api.project(C.headW.x, C.headW.y, C.headW.z);
    },
    stackTopOf(key) {
      const C = crew.get(key);
      if (!C || !C.anchorOk || !C.n) return null;
      const sl = stackSlot(C, Math.max(0, C.n - 1));
      return sl ? sl.p : null;
    },
    info() { return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, actors: actors.count() }; },
    // 그림자 패스를 빼고 한 번 그려서 본 패스와 그림자 패스 호출 수를 나눠 잽니다
    measure() {
      renderer.info.reset(); renderer.render(scene, camera);
      const total = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
      renderer.shadowMap.autoUpdate = false;
      renderer.info.reset(); renderer.render(scene, camera);
      const main = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
      renderer.shadowMap.autoUpdate = true;
      return { total, main, shadow: { calls: total.calls - main.calls, triangles: total.triangles - main.triangles } };
    },
    debug: { ST, crew, custs, cars, flights, pending, items, arrow, get mode() { return mode; }, get arrowShown() { return arrowShown; } }
  };
  lobbyOpen();
  lobbyCafe(true);
  void RING; void SPAWNS; void gcol;
  return api;
}
