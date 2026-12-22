import { Structure, pool } from '/common/sport-venues.js';
// 볼링 장면: 렌더러(ACES·PCF 부드러운 그림자·RoomEnvironment), 볼링장 건물(조명·벽·천장·카펫·좌석·옆 레인),
// 본 레인(핀 10개·공·핀세터·스윕 바·천장 모니터), 카메라 연출(뒤에서 겨누기 → 공 따라가기 → 핀 카메라 → 결과 → 히어로).
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { C, PIN_SPOTS } from './physics.mjs';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import {
  makeLane, makePinsetter, makePin, makeBall, setBallColor, makeMonitor, drawMonitor, makeSeat, pinGeometryLite, pinMaterial,
  carpetTexture, makeLaneMirror, LANE_LEN, LANE_SPACING, APPROACH
} from './models.js';
import { makeBallReturn, makeBallRack, makeFascia, makeKickbacks, wallTexture, wallNormal, setLayer, mergeStatic, makePoster, ceilingTexture } from './props.js';
import { makeHand } from './hands.js';

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const lerp = (a, b, t) => a + (b - a) * t;
const _d = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _ax = new THREE.Vector3();

export function createScene(canvas, { low = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#07090f');
  scene.fog = new THREE.Fog('#0a0c14', 22, 46);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.42;

  const camera = new THREE.PerspectiveCamera(36, innerWidth / innerHeight, 0.05, 80);
  camera.position.set(0, 1.5, 4.2);
  camera.layers.enable(1); // 어프로치 장비는 레인 거울에서 제외

  // ---------- 건물 ----------
  // 레인 7개(가운데가 본 레인). 옆 벽은 바깥 레인 옆 통로 뒤. 벽은 흡음판, 위는 네온 띠.
  const room = new THREE.Group();
  scene.add(room);
  const NL = 3; // 가운데에서 양쪽으로 레인 몇 개
  const EDGE = NL * LANE_SPACING + LANE_SPACING / 2; // 바깥 레인 바깥 끝
  const W = EDGE + 1.1, WALL_Z = -23.5, CEIL = 5.2;
  const wallSurf = (len) => (low ? {} : { normalMap: wallNormal(len / 2.4, (CEIL + 1) / 2.4) });
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTexture(W * 2 / 2.4, (CEIL + 1) / 2.4), roughness: 0.82, ...wallSurf(W * 2) });
  const sideWallMat = new THREE.MeshStandardMaterial({ map: wallTexture(40 / 2.4, (CEIL + 1) / 2.4), roughness: 0.82, ...wallSurf(40) });
  const back = new THREE.Mesh(new THREE.PlaneGeometry(W * 2, CEIL + 1), wallMat);
  back.position.set(0, CEIL / 2 - 0.5, WALL_Z); room.add(back);
  for (const s of [-1, 1]) {
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(40, CEIL + 1), sideWallMat);
    wall.rotation.y = -s * Math.PI / 2; wall.position.set(s * W, CEIL / 2 - 0.5, -8); room.add(wall);
    // 벽 아래 걸레받이(둥근 띠)
    const base = new THREE.Mesh(new RoundedBoxGeometry(0.04, 0.14, 40, 2, 0.015), new THREE.MeshStandardMaterial({ color: '#0b0d14', roughness: 0.5, metalness: 0.3 }));
    base.position.set(s * (W - 0.02), 0.07, -8); room.add(base);
  }
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W * 2, 50), new THREE.MeshStandardMaterial({ map: ceilingTexture(W * 2 / 1.2, 50 / 1.2), roughness: 0.9 }));
  ceil.rotation.x = Math.PI / 2; ceil.position.set(0, CEIL, -8); room.add(ceil);
  // 바닥(카펫): 어프로치 뒤쪽
  const carpet = new THREE.Mesh(new THREE.PlaneGeometry(W * 2, 22), new THREE.MeshStandardMaterial({ map: carpetTexture(), roughness: 0.9 }));
  carpet.rotation.x = -Math.PI / 2; carpet.position.set(0, -0.012, APPROACH + 11 - 0.01); carpet.receiveShadow = true; room.add(carpet);
  // 레인 아래 바탕(거터 밑으로만 보임)과 바깥 통로(어두운 고무 타일)
  const under = new THREE.Mesh(new THREE.PlaneGeometry(EDGE * 2, LANE_LEN + 4), new THREE.MeshStandardMaterial({ color: '#07080c', roughness: 0.9 }));
  under.rotation.x = -Math.PI / 2; under.position.set(0, -0.16, -LANE_LEN / 2 + 1); room.add(under);
  const walkTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#181c28'; g.fillRect(0, 0, 256, 256);
    let a = 77; const r = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
    for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(255,255,255,${r() * 0.05})`; g.fillRect(r() * 256, r() * 256, 1.5, 1.5); }
    g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = 3; g.strokeRect(0, 0, 256, 256);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, (LANE_LEN + APPROACH + 4) / 0.6); t.anisotropy = 8;
    return t;
  })();
  for (const s of [-1, 1]) {
    const walk = new THREE.Mesh(new THREE.PlaneGeometry(W - EDGE, LANE_LEN + APPROACH + 4), new THREE.MeshPhysicalMaterial({ map: walkTex, roughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.4 }));
    walk.rotation.x = -Math.PI / 2; walk.position.set(s * (EDGE + (W - EDGE) / 2), -0.004, -LANE_LEN / 2 + APPROACH / 2); walk.receiveShadow = true; room.add(walk);
  }
  // 옆 벽: 기둥(둥근 판, 위로 비추는 빛 띠) 사이에 포스터 라이트박스
  const pilMat = new THREE.MeshPhysicalMaterial({ color: '#1c2234', roughness: 0.45, metalness: 0.3, clearcoat: 0.4 });
  const washMat = new THREE.MeshBasicMaterial({ color: '#ffb46a', toneMapped: false, transparent: true, opacity: 0.85 });
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const z = 3.0 - i * 4.4;
      const pil = new THREE.Mesh(new RoundedBoxGeometry(0.22, CEIL, 0.36, 3, 0.05), pilMat);
      pil.position.set(s * (W - 0.11), CEIL / 2, z); room.add(pil);
      const wash = new THREE.Mesh(new THREE.PlaneGeometry(0.03, 1.6), washMat);
      wash.rotation.y = -s * Math.PI / 2; wash.position.set(s * (W - 0.222), 0.95, z); room.add(wash);
      if (i < 5) {
        const p = makePoster((i + (s > 0 ? 1 : 0)) % 3, 1.05, 1.3);
        p.rotation.y = -s * Math.PI / 2; p.position.set(s * (W - 0.035), 1.75, z - 2.2); room.add(p);
      }
    }
  }
  // 벽 네온 띠
  const neonCols = ['#ff4f9a', '#3ee6d6', '#ffb13c'];
  neonCols.forEach((c, i) => {
    const m = new THREE.MeshBasicMaterial({ color: c, toneMapped: false });
    for (const s of [-1, 1]) {
      const strip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 40, 8).rotateX(Math.PI / 2), m);
      strip.position.set(s * (W - 0.05), 2.6 + i * 0.42, -8); room.add(strip);
    }
    const bs = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, W * 2, 8).rotateZ(Math.PI / 2), m);
    bs.position.set(0, 3.4 + i * 0.4, WALL_Z + 0.1); room.add(bs);
  });
  // 네온 관 받침 띠(어두운 금속)
  for (const s of [-1, 1]) {
    const rail = new THREE.Mesh(new RoundedBoxGeometry(0.03, 1.1, 40, 2, 0.01), new THREE.MeshStandardMaterial({ color: '#0e1118', roughness: 0.4, metalness: 0.6 }));
    rail.position.set(s * (W - 0.015), 3.02, -8); room.add(rail);
  }
  // 천장 조명(레인마다): 조명 상자(테두리) + 빛나는 판. 이것들은 레인 거울에 비칩니다.
  const ceilLights = new THREE.Group();
  scene.add(ceilLights);
  const lightMat = new THREE.MeshBasicMaterial({ color: '#fff0cf', toneMapped: false });
  const housingMat = new THREE.MeshStandardMaterial({ color: '#1b2030', roughness: 0.5, metalness: 0.5 });
  for (let k = -NL; k <= NL; k++) {
    for (const z of [-2, -9, -16]) {
      const f = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.28).rotateX(Math.PI / 2), lightMat);
      f.position.set(k * LANE_SPACING, CEIL - 0.111, z); ceilLights.add(f);
      const hsg = new THREE.Mesh(new RoundedBoxGeometry(1.2, 0.08, 0.38, 2, 0.02), housingMat);
      hsg.position.set(k * LANE_SPACING, CEIL - 0.07, z); ceilLights.add(hsg);
    }
    const lamp = new THREE.Mesh(new RoundedBoxGeometry(0.1, 0.05, 40, 2, 0.015), housingMat);
    lamp.position.set(k * LANE_SPACING - 0.8, CEIL - 0.06, -8); ceilLights.add(lamp);
  }
  // 어프로치 뒤 칸막이(낮은 벽)와 좌석
  const seatCols = ['#ff7a3c', '#2fbfb4', '#ff4f9a', '#6a7cff'];
  for (let i = 0; i < 7; i++) {
    const s = makeSeat(seatCols[i % seatCols.length]);
    s.position.set((i - 3) * 1.15, 0, APPROACH + 1.9);
    s.rotation.y = Math.PI + ((i - 3) * 0.06);
    room.add(s);
  }
  const table = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.04, 32), new THREE.MeshPhysicalMaterial({ color: '#10141f', roughness: 0.25, metalness: 0.4, clearcoat: 1 }));
  table.position.set(0, 0.62, APPROACH + 0.95); table.castShadow = true; room.add(table);
  const tleg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.6, 12), new THREE.MeshStandardMaterial({ color: '#aab0be', metalness: 0.9, roughness: 0.3 }));
  tleg.position.set(0, 0.3, APPROACH + 0.95); room.add(tleg);
  // 뒤쪽 바 카운터
  const bar = new THREE.Mesh(new THREE.BoxGeometry(9, 1.05, 0.7), new THREE.MeshPhysicalMaterial({ color: '#1b2236', roughness: 0.3, metalness: 0.2, clearcoat: 0.8 }));
  bar.position.set(0, 0.52, APPROACH + 8); bar.castShadow = true; room.add(bar);
  const barTop = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.06, 0.9), new THREE.MeshPhysicalMaterial({ color: '#3a2a1d', roughness: 0.2, clearcoat: 1 }));
  barTop.position.set(0, 1.07, APPROACH + 8); room.add(barTop);
  const barLight = new THREE.Mesh(new THREE.BoxGeometry(9, 0.05, 0.05), new THREE.MeshBasicMaterial({ color: '#ff9a3c', toneMapped: false }));
  barLight.position.set(0, 1.9, APPROACH + 8.2); room.add(barLight);
  setLayer(room);
  mergeStatic(room);
  mergeStatic(ceilLights);
  const lining = new Structure();
  // 목재 흡음 핀 사이의 간접등. 포스터와 위쪽 네온은 남겨 둔다.
  for (const s of [-1, 1]) {
    for (let bay = 0; bay < 5; ++bay) {
      const z = .8 - bay * 4.4;
      const woods = [0x6c483a, 0x976a53, 0x573f39, 0x7e5a47];
      for (let k = -15; k <= 15; ++k) {
        const h = Math.abs(k) < 6 ? .77 : 2.13;
        lining.box(woods[(k + 15) % 4], s * (W - .055), .21 + h/2, z + k * .126, .095, h, .073);
      }
      lining.beam(0x26303b, s * (W - .11), .24, z, .082, .16, 4.02);
      lining.lamp(0xe6a36f, s * (W - .153), .19, z, .019, .04, 3.81);
      lining.beam(0x454b58, s * (W - .11), 2.4, z, .082, .086, 4.02);
      pool(scene, s * (W - .26), .003, z, 1.5, 4.5, 0xffa065, .26, true);
    }
  }
  for (let k = -44; k <= 44; ++k) {
    lining.beam(k % 5 ? 0x474d60 : 0x826f67, k * W / 45, 2.76, WALL_Z + .08, .064, 1.1, .128);
  }
  lining.build(scene, 'Acoustic fins');

  // ---------- 레인들 ----------
  const lanes = new THREE.Group();
  scene.add(lanes);
  const neighbors = [];
  const nbPins = [];
  const laneNo = (k) => k + NL + 1; // 왼쪽부터 1번
  for (let k = -NL; k <= NL; k++) {
    if (k === 0) continue;
    const cx = k * LANE_SPACING;
    lanes.add(makeLane(cx, { detailed: false, dim: true }));
    lanes.add(makePinsetter(cx));
    for (const sp of PIN_SPOTS) nbPins.push([cx + sp.x, -sp.y]);
    // 이웃 레인 모니터(가까운 두 레인씩)
    if (Math.abs(k) <= 2) {
      const mon = makeMonitor(1.7, 0.95);
      mon.position.set(cx, 3.35, -7.8);
      mon.rotation.x = 0.1;
      lanes.add(mon);
      neighbors.push({ cx, mon, no: laneNo(k) });
    }
  }
  // 옆 레인 핀: 인스턴스 한 번에(그림자는 안 내림)
  const nbPinMesh = new THREE.InstancedMesh(pinGeometryLite(), pinMaterial(), nbPins.length);
  {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
    nbPins.forEach(([x, z], i) => { q.setFromAxisAngle(up, (i * 2.399) % (Math.PI * 2)); m4.compose(new THREE.Vector3(x, 0, z), q, sc); nbPinMesh.setMatrixAt(i, m4); });
  }
  nbPinMesh.receiveShadow = true;
  scene.add(nbPinMesh);
  const mainLane = makeLane(0, { detailed: true });
  lanes.add(mainLane);
  const setter = makePinsetter(0);
  lanes.add(setter);
  const sweep = setter.userData.sweep;
  sweep.userData.keep = true; // 움직이므로 합치지 않음(옆 레인 스윕은 합침)
  // 핀 덱 위 마스킹 간판(모든 레인 한 장) + 킥백(레인 사이 옆판)
  const laneList = [];
  for (let k = -NL; k <= NL; k++) laneList.push({ cx: k * LANE_SPACING, label: laneNo(k), main: k === 0 });
  lanes.add(makeFascia(laneList, { zFront: -LANE_LEN - 0.05 }));
  // 본 레인 양옆 킥백은 물리의 옆벽(넘어진 핀 중심 |x| 0.96, 반지름 0.1)에 맞춰 바깥으로(±1.06, 얇게).
  // 그래서 본 레인과 옆 레인 사이 경계(±0.8)에는 세우지 않습니다(누운 핀이 판을 뚫지 않게).
  const kbX = [{ x: -1.06, w: 0.03 }, { x: 1.06, w: 0.03 }];
  for (let k = -NL; k <= NL + 1; k++) { const x = (k - 0.5) * LANE_SPACING; if (Math.abs(x) > 1) kbX.push(x); }
  lanes.add(makeKickbacks(kbX, { zFrom: -(C.HEAD_Y - 0.55), zTo: -LANE_LEN - 1.45 }));
  mergeStatic(lanes);
  const mirror = makeLaneMirror(C.LANE_W, LANE_LEN, { res: low ? 0.5 : 1 });
  mirror.position.set(0, 0.0012, -LANE_LEN / 2);
  scene.add(mirror);

  // 본 레인 핀 10개
  const pinGroup = new THREE.Group();
  scene.add(pinGroup);
  const pins = [];
  const pinPose = [];
  for (let i = 0; i < 10; i++) {
    const p = makePin();
    p.children[0].rotation.y = i * 2.1; // 로고가 여러 쪽을 보게(안쪽 메시만 돌림. 자세는 바깥 pivot 이 받음)
    pinGroup.add(p);
    pins.push(p);
    pinPose.push({ pitT: -1, lift: 0, dropIn: 0 });
  }
  // 공
  const ball = makeBall('#ff5a5f');
  scene.add(ball);
  ball.visible = false;
  const hand = makeHand();
  scene.add(hand.root);
  hand.root.visible = false;
  setLayer(hand.root);

  // 점수 모니터(본 레인)
  const monitor = makeMonitor(2.3, 1.25);
  monitor.position.set(0, 3.2, -6.5);
  monitor.rotation.x = 0.12;
  scene.add(monitor);
  // 이웃 모니터에 가짜 점수
  neighbors.forEach((n, i) => {
    drawMonitor(n.mon, [
      { name: 'ALEX', color: '#ff7a5c', score: 118 + i * 17, marks: 'X 7/ 9- X', active: false },
      { name: 'JIN', color: '#3ab4ff', score: 96 + i * 11, marks: '8/ X 6- 7/', active: i % 2 === 0 }
    ], { title: `LANE ${n.no}`, right: 'FRAME ' + (4 + i) });
  });

  // 볼 리턴(어프로치 오른쪽) · 볼 랙(왼쪽)
  const ret = makeBallReturn('#d8352f', ['#3ab4ff', '#ffc93c']);
  ret.position.set(1.02, 0, 3.2);
  setLayer(ret);
  scene.add(ret);
  const rack = makeBallRack(['#ff5a5f', '#3ab4ff', '#ffc93c', '#5ee07a', '#c77dff', '#ff8fd1', '#3ee6d6', '#ff9b3d', '#5b3a8c']);
  rack.position.set(-1.28, 0, 3.7);
  rack.rotation.y = 0.25;
  setLayer(rack);
  scene.add(rack);
  mergeStatic(ret);
  mergeStatic(rack);

  // 서는 자리 표시(발밑 링) · 안내선
  const marker = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.2, 40), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, toneMapped: false }));
  marker.rotation.x = -Math.PI / 2; marker.position.set(0, 0.004, 1.6);
  scene.add(marker);
  const markerGlow = new THREE.Mesh(new THREE.CircleGeometry(0.34, 32), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.22, toneMapped: false, depthWrite: false }));
  markerGlow.rotation.x = -Math.PI / 2; markerGlow.position.set(0, 0.003, 1.6);
  scene.add(markerGlow);
  const guide = new THREE.Group();
  scene.add(guide);
  const guideDots = [];
  const dotGeo = new THREE.CircleGeometry(0.03, 12);
  const guideMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.7, toneMapped: false, depthWrite: false });
  for (let i = 0; i < 38; i++) { const d = new THREE.Mesh(dotGeo, guideMat); d.rotation.x = -Math.PI / 2; guide.add(d); guideDots.push(d); }
  guide.visible = false;

  // ---------- 조명 ----------
  scene.add(new THREE.HemisphereLight('#ffe4bf', '#2a1a12', 0.55));
  const mkSpot = (x, y, z, tx, ty, tz, intensity, angle, shadow) => {
    const s = new THREE.SpotLight('#ffe2b8', intensity, 40, angle, 0.85, 1.6);
    s.position.set(x, y, z);
    s.target.position.set(tx, ty, tz);
    if (shadow) {
      s.castShadow = true;
      s.shadow.mapSize.set(low ? 1024 : 2048, low ? 1024 : 2048);
      s.shadow.bias = -0.00015; s.shadow.normalBias = 0.012; s.shadow.radius = 5;
      s.shadow.camera.near = 1; s.shadow.camera.far = 30;
    }
    scene.add(s, s.target);
    return s;
  };
  const spotA = mkSpot(0.0, 4.9, 2.0, 0, 0, -3, 200, 0.62, true); // 어프로치·공
  const spotB = mkSpot(0.0, 4.9, -8.0, 0, 0, -9, 240, 0.42, true); // 레인 가운데
  const spotC = mkSpot(0.0, 4.9, -15.0, 0, 0, -18.3, 420, 0.4, true); // 핀
  const pinFill = new THREE.PointLight('#fff0d8', 5, 6, 1.6);
  pinFill.position.set(0, 1.4, -17.0); scene.add(pinFill);
  const accent1 = new THREE.PointLight('#ff4f9a', 18, 10, 1.6); accent1.position.set(-3.2, 2.4, -19); scene.add(accent1);
  const accent2 = new THREE.PointLight('#3ee6d6', 18, 10, 1.6); accent2.position.set(3.2, 2.4, -19); scene.add(accent2);
  const houseLight = new THREE.PointLight('#ffb36a', 16, 9, 1.8); houseLight.position.set(0, 2.2, -19.8); scene.add(houseLight);

  // ---------- 핀·공 자세 ----------
  function posePin(i, x, y, z, tilt, yaw, state, dt = 0) {
    const g = pins[i];
    const pp = pinPose[i];
    if (state === 3) { g.visible = false; return; }
    g.visible = true;
    if (state === 2) {
      if (pp.pitT < 0) pp.pitT = 0;
      pp.pitT += dt;
      g.position.set(x, -pp.pitT * 2.2, -y);
      g.visible = pp.pitT < 0.7;
      return;
    }
    pp.pitT = -1;
    const s = Math.sin(tilt);
    _d.set(Math.cos(yaw), 0, -Math.sin(yaw));
    const off = 0.17 * s;
    let h = z + 0.05 * s + pp.lift;
    if (Math.abs(x) > C.HALF + 0.02 && Math.abs(x) < C.HALF + 0.47) h -= 0.07 * s; // 거터에 누운 핀은 조금 가라앉음
    g.position.set(x - _d.x * off, h, -y - _d.z * off);
    _ax.set(_d.z, 0, -_d.x).normalize();
    g.quaternion.setFromAxisAngle(_ax, tilt);
    // 누워서 도는 핀은 길이 축을 따라 자전(수평 yaw 는 d 방향으로 이미 반영)
  }
  function setStanding(standing, o = {}) {
    for (let i = 0; i < 10; i++) {
      pinPose[i].pitT = -1; pinPose[i].lift = o.lift || 0;
      pins[i].quaternion.identity();
      if (standing[i]) { pins[i].visible = true; pins[i].position.set(PIN_SPOTS[i].x, o.lift || 0, -PIN_SPOTS[i].y); } else pins[i].visible = false;
    }
  }
  function applyFrame(sim, tp, dt = 0) {
    const f = clamp(tp / C.REC, 0, sim.n - 1);
    const i0 = Math.floor(f), i1 = Math.min(sim.n - 1, i0 + 1), u = f - i0;
    const P = sim.pins;
    for (let i = 0; i < 10; i++) {
      const a = i0 * 60 + i * 6, b = i1 * 60 + i * 6;
      const st = P[a + 5];
      posePin(i, lerp(P[a], P[b], u), lerp(P[a + 1], P[b + 1], u), lerp(P[a + 2], P[b + 2], u), lerp(P[a + 3], P[b + 3], u), lerp(P[a + 4], P[b + 4], u), st, dt);
    }
    const bi = i0 * 5, bj = i1 * 5;
    const bs = sim.ball[bi + 4];
    ball.visible = bs < 2 || sim.ball[bi + 3] > -0.8;
    const bx = lerp(sim.ball[bi], sim.ball[bj], u), by = lerp(sim.ball[bi + 1], sim.ball[bj + 1], u);
    const bz = lerp(sim.ball[bi + 3], sim.ball[bj + 3], u);
    ball.position.set(bx, C.BALL_R + bz + (bs === 2 ? -Math.max(0, (by - C.PIT_Y)) * 6 : 0), -by);
    ball.userData.roll.rotation.x = -lerp(sim.ball[bi + 2], sim.ball[bj + 2], u);
    if (bs === 2) ball.visible = false;
    return { x: bx, y: by };
  }

  // ---------- 스윕 / 새 랙 ----------
  const zb = -LANE_LEN;
  function sweepAt(t, sim, restStanding) {
    // 0~0.45 선 핀 들어올림 + 바 내림, 0.45~1.6 쓸기, 1.6~2.2 바 올림 + 선 핀 내림
    const lift = t < 0.45 ? t / 0.45 : t < 1.7 ? 1 : clamp(1 - (t - 1.7) / 0.5, 0, 1);
    const barDown = t < 0.4 ? t / 0.4 : t < 1.6 ? 1 : clamp(1 - (t - 1.6) / 0.5, 0, 1);
    const barZ = t < 0.45 ? -(C.HEAD_Y - 0.55) : t < 1.6 ? lerp(-(C.HEAD_Y - 0.55), zb - 0.25, (t - 0.45) / 1.15) : zb - 0.25;
    sweep.position.set(0, lerp(0.95, 0.06, barDown), barZ);
    for (let i = 0; i < 10; i++) {
      const pp = pinPose[i];
      if (!pins[i].visible) continue;
      if (restStanding[i]) {
        pins[i].position.y = 0.36 * lift;
      } else {
        // 누운 채 있던 핀: 바 앞으로 밀려 피트에 떨어짐
        const frontZ = barZ - 0.1;
        if (pins[i].position.z > frontZ) pins[i].position.z = frontZ;
        if (pins[i].position.z < zb - 0.05) { pp.pitT = (pp.pitT < 0 ? 0 : pp.pitT) + 0.016; pins[i].position.y = -pp.pitT * 2.4; if (pp.pitT > 0.6) pins[i].visible = false; }
      }
    }
  }
  function resetSweep() { sweep.position.set(0, 0.95, zb + 0.5); }
  function rackDrop(t) { // t 0..1: 새 핀 10개가 위에서 내려앉음
    const h = (1 - clamp(t, 0, 1)) ** 2 * 0.5;
    for (let i = 0; i < 10; i++) { pins[i].visible = true; pins[i].quaternion.identity(); pins[i].position.set(PIN_SPOTS[i].x, h, -PIN_SPOTS[i].y); pinPose[i].pitT = -1; pinPose[i].lift = 0; }
  }

  // ---------- 서는 자리 · 공 · 안내선 ----------
  const stand = { x: 0 };
  function setStand(x, color) {
    stand.x = x;
    marker.position.x = x; markerGlow.position.x = x;
    if (color) { marker.material.color.set(color); markerGlow.material.color.set(color); }
  }
  function ballAtLine(x, color, show = true) {
    setBallColor(ball, color);
    ball.quaternion.identity();
    ball.visible = show;
    ball.position.set(x, C.BALL_R, 0);
    ball.userData.roll.rotation.set(0, 0, 0);
  }
  function setGuide(points, color) {
    if (!points || !points.length) { guide.visible = false; return; }
    guide.visible = true;
    guideMat.color.set(color || '#ffffff');
    // 점선: 곡선을 따라 일정 간격으로 점 배치
    let total = 0; const seg = [0];
    for (let i = 1; i < points.length; i++) { total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y); seg.push(total); }
    guideDots.forEach((d, k) => {
      const target = ((k + 0.5) / guideDots.length) * total;
      let j = 1; while (j < seg.length - 1 && seg[j] < target) j++;
      const u = (target - seg[j - 1]) / Math.max(1e-6, seg[j] - seg[j - 1]);
      d.position.set(lerp(points[j - 1].x, points[j].x, u), 0.004, -lerp(points[j - 1].y, points[j].y, u));
      d.scale.setScalar(0.7 + 0.5 * (1 - target / total));
    });
  }

  // ---------- 카메라 연출 ----------
  const cam = {
    shot: 'hero', pos: new THREE.Vector3(0, 2.1, 9.5), look: new THREE.Vector3(0, 1.0, -12), fov: 40, t: 0, shake: 0,
    tp: new THREE.Vector3(), tl: new THREE.Vector3(), tf: 40, k: 3, side: 1, ballX: 0, ballZ: 0, hold: 0
  };
  function setShot(name, o = {}) {
    if (cam.shot !== name) {
      cam.t = 0;
      cam.followThrough = cam.shot === 'release' && name === 'follow';
      if (cam.followThrough) ball.quaternion.copy(gripQ);
      if (name === 'aim' && cam.shot !== 'release') cam.snap = true;
    }
    cam.shot = name;
    Object.assign(cam, o);
  }
  function cut() { cam.snap = true; }
  const smooth = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);
  const local = new THREE.Vector3();
  const atLine = new THREE.Vector3();
  const gripQ = new THREE.Quaternion();
  // 시점 좌표로 들던 공을 마지막 스텝에서 월드 좌표의 실제 릴리스 지점에 연결한다.
  function poseDelivery(step, release) {
    const follow = cam.shot === 'follow' && cam.followThrough && cam.t < 0.42;
    const ready = cam.shot === 'aim' || cam.shot === 'release';
    hand.root.visible = (ready && ball.visible) || follow;
    if (!hand.root.visible) return;
    if (follow) {
      const t = cam.t / 0.42;
      const reach = Math.sin(Math.PI * t);
      hand.root.position.set(stand.x + 0.34 * t * t, C.BALL_R + 0.71 * reach - t * t * 0.39, -0.4 * reach);
      hand.root.quaternion.copy(gripQ).slerp(camera.quaternion, smooth(0, 0.6, t));
      hand.root.rotateX(-0.44 * reach);
      hand.pose(smooth(0, 0.35, t), 1);
      return;
    }
    const push = Math.sin(Math.PI * smooth(0.08, 0.64, step));
    const back = smooth(0.35, 0.82, step);
    const down = clamp((release - 0.42) / 0.58, 0, 1) ** 2;
    const breathe = Math.sin(tAmb * 1.8) * 0.004 * (1 - step);
    const aspect = Math.min(1, camera.aspect / 1.38);
    local.set(0.192 * aspect + 0.065 * back, -0.06 + breathe - 0.053 * push - 0.53 * back, -0.86 - 0.22 * push + 0.49 * back);
    local.applyQuaternion(camera.quaternion).add(camera.position);
    atLine.set(stand.x, C.BALL_R, 0);
    ball.position.copy(local).lerp(atLine, down);
    // 손목 아래로 공을 보내고 나서 손바닥을 위로 돌려 공을 놓는다.
    ball.position.y = lerp(C.BALL_R, local.y, (1 - down) ** 2);
    _q.setFromAxisAngle(_ax.set(1, 0, 0), -0.99 * back);
    gripQ.copy(camera.quaternion).multiply(_q);
    hand.root.position.copy(ball.position);
    hand.root.quaternion.copy(gripQ);
    hand.pose(0, smooth(0.05, 0.88, step));
    ball.quaternion.copy(gripQ);
  }
  function updateCamera(dt, ctx = {}) {
    cam.t += dt;
    const sx = stand.x;
    const step = clamp(ctx.approach || 0, 0, 1);
    const release = clamp(ctx.release || 0, 0, 1);
    switch (cam.shot) {
      case 'hero': {
        const a = Math.sin(cam.t * 0.12) * 0.5;
        cam.tp.set(a * 1.4 + 0.2, 2.1 + Math.sin(cam.t * 0.17) * 0.12, 6.0);
        cam.tl.set(-a * 0.6, 0.5, -12);
        cam.tf = 42; cam.k = 1.2;
        break;
      }
      case 'aim':
      case 'release': {
        const landing = smooth(0.54, 1, step);
        const stride = Math.sin(Math.PI * step);
        const bob = stride * Math.sin(Math.PI * step * 7);
        cam.tp.set(sx - 0.1 + bob * 0.025, 1.57 - step * 0.12 - landing * 0.58 + bob * 0.025, 4.1 - step * 2.94);
        cam.tl.set(sx * 0.32, 0.12 - landing * 1.15, -6.4 + landing * 2.6);
        cam.tf = 41 + landing * 5; cam.k = cam.shot === 'release' ? 23 : 11;
        break;
      }
      case 'follow': {
        const progress = smooth(0, 0.5, cam.t);
        const z = Math.max(cam.ballZ + lerp(1.16, 3.2, progress), -8.5);
        cam.tp.set(cam.ballX * 0.55, 0.8 + Math.max(0, (cam.ballZ + 3) * 0.02), z);
        cam.tl.set(cam.ballX * 0.3, 0.18, Math.max(cam.ballZ - 9, -19));
        cam.tf = 38; cam.k = 5;
        break;
      }
      case 'pins': {
        const s = cam.side;
        const sw = Math.sin(cam.t * 0.5) * 0.18;
        cam.tp.set(s * (0.9 + sw), 0.95 + cam.t * 0.04, -(C.HEAD_Y - 4.8));
        cam.tl.set(0, 0.02, -(C.HEAD_Y - 0.2));
        cam.tf = 30; cam.k = 6;
        break;
      }
      case 'pins2': { // 결과: 핀 높은 쪽에서 바라보기
        cam.tp.set(cam.side * 0.4, 1.25, -(C.HEAD_Y - 5.6));
        cam.tl.set(0, 0.0, -(C.HEAD_Y - 0.3));
        cam.tf = 30; cam.k = 2.5;
        break;
      }
      case 'celebrate': {
        const a = cam.t * 0.35;
        cam.tp.set(Math.sin(a) * 1.5, 1.2 + 0.3 * Math.sin(a * 1.3), -(C.HEAD_Y - 5.0) + Math.cos(a) * 0.8);
        cam.tl.set(0, 0.0, -(C.HEAD_Y - 0.3));
        cam.tf = 34; cam.k = 2.2;
        break;
      }
      default: break;
    }
    const kk = cam.snap ? 1 : 1 - Math.exp(-dt * cam.k);
    cam.fov = lerp(cam.fov, cam.tf, cam.snap ? 1 : 1 - Math.exp(-dt * 6));
    cam.snap = false;
    cam.pos.lerp(cam.tp, kk);
    cam.look.lerp(cam.tl, kk);
    camera.fov = cam.fov;
    camera.updateProjectionMatrix();
    cam.shake = Math.max(0, cam.shake - dt * 2.5);
    const sh = cam.shake * cam.shake * 0.05;
    camera.position.set(cam.pos.x + (Math.random() - 0.5) * sh, cam.pos.y + (Math.random() - 0.5) * sh, cam.pos.z);
    camera.lookAt(cam.look);
    poseDelivery(step, release);
  }

  function resize() {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);

  // 점광 깜박임(네온 느낌) 등 아주 작은 움직임
  let tAmb = 0;
  function update(dt) {
    tAmb += dt;
    marker.material.opacity = 0.7 + 0.25 * Math.sin(tAmb * 4);
    markerGlow.material.opacity = 0.18 + 0.08 * Math.sin(tAmb * 4);
  }
  function render() { renderer.render(scene, camera); }

  return {
    renderer, scene, camera, pins, ball, monitor, sweep, cam, marker, markerGlow, guide, ret, rack, pinPose,
    posePin, setStanding, applyFrame, sweepAt, resetSweep, rackDrop, setStand, ballAtLine, setGuide, setShot, cut, updateCamera, update, render, resize,
    drawMonitor: (rows, o) => drawMonitor(monitor, rows, o),
    setMarkerVisible(v) { marker.visible = v; markerGlow.visible = v; },
    shake(a) { cam.shake = Math.min(1.4, cam.shake + a); }
  };
}
