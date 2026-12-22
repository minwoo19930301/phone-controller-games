import { seeded as venueRand } from '/common/sport-venues.js';
// 볼링장 모델: 핀(선반 가공 단면 + 목 부분 빨간 줄), 공(손가락 구멍·소용돌이 무늬), 레인(나무 결·기름 광택·화살표·점),
// 핀세터 하우징(스윕 바), 볼 리턴·볼 랙, 천장 점수 모니터, 옆 레인, 좌석, 카펫.
// 3D 좌표: x = 가로, y = 위, z = -(파울 라인에서 핀 쪽 거리). 물리 좌표 (x, y) → three (x, 0, -y).
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { C, PIN_SPOTS } from './physics.mjs';
import { holeGeometry, capGeometry, capMaterial, makeFoulSensor, makeCurtain, canvasTexture } from './props.js';
import { gripRotation, gripHoles } from './hands.js';

export const PIN_H = 0.381;
export const LANE_LEN = C.PIT_Y; // 파울 라인에서 데크 끝까지
export const LANE_SPACING = 1.6;
export const APPROACH = 5.2;
const TAU = Math.PI * 2;

const rnd = (() => { let a = 12345; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; })();
const canvasTex = (w, h, draw, { repeat, srgb = true, aniso = 8 } = {}) => {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
};

// ---------- 핀 ----------
const PIN_PROFILE = [
  [0, 0], [0.0255, 0], [0.0287, 0.006], [0.0345, 0.025], [0.045, 0.055], [0.0545, 0.085], [0.060, 0.112], [0.0605, 0.125], [0.0575, 0.15],
  [0.05, 0.185], [0.04, 0.215], [0.03, 0.24], [0.0235, 0.262], [0.0228, 0.275], [0.0245, 0.292], [0.029, 0.312], [0.0318, 0.33], [0.0305, 0.352],
  [0.0245, 0.37], [0.012, 0.379], [0, 0.381]
];
let pinGeo = null;
let pinGeoLite = null;
function buildPinGeometry(steps, segs) {
  const curve = new THREE.SplineCurve(PIN_PROFILE.map(([r, h]) => new THREE.Vector2(r, h)));
  const pts = curve.getPoints(steps).map((p) => new THREE.Vector2(Math.max(0, p.x), p.y));
  pts[0].x = 0; pts[pts.length - 1].x = 0;
  const g = new THREE.LatheGeometry(pts, segs);
  // 높이에 따라 빨간 줄(목 부분 두 줄)과 밑동 살짝 어둡게. uv 는 (둘레, 높이) 로 다시 펴서 무늬 그림이 높이를 따르게.
  const pos = g.attributes.position, uv = g.attributes.uv;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const h = pos.getY(i);
    let r = 0.97, gr = 0.96, b = 0.92;
    const stripe = (a, b2) => h > a && h < b2;
    if (stripe(0.2575, 0.2645) || stripe(0.2755, 0.2825)) { r = 0.78; gr = 0.06; b = 0.07; }
    if (h < 0.012) { r = gr = b = 0.55; }
    col[i * 3] = r; col[i * 3 + 1] = gr; col[i * 3 + 2] = b;
    uv.setY(i, h / PIN_H);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}
export function pinGeometry() {
  if (!pinGeo) pinGeo = buildPinGeometry(70, 40);
  return pinGeo;
}
// 옆 레인 핀(인스턴스)용 가벼운 모양
export function pinGeometryLite() {
  if (!pinGeoLite) pinGeoLite = buildPinGeometry(34, 20);
  return pinGeoLite;
}
// 핀 무늬: 목 아래 왕관 로고·글자, 몸통의 옅은 긁힘·공 맞은 자국(둘레 u, 높이 v)
function pinTexture() {
  return canvasTexture(1024, 512, (g, w, h) => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
    const Y = (hm) => (1 - hm / PIN_H) * h;
    const r = rnd;
    // 몸통 긁힘(배 쪽에 많이)
    for (let i = 0; i < 260; i++) {
      const y = Y(0.04 + r() * 0.14), x = r() * w;
      g.strokeStyle = `rgba(${120 + r() * 60},${110 + r() * 50},${100 + r() * 40},${0.08 + r() * 0.16})`;
      g.lineWidth = 0.6 + r() * 1.2;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 26, y + (r() - 0.5) * 6); g.stroke();
    }
    // 공에 맞은 회색 얼룩 몇 개
    for (let i = 0; i < 6; i++) {
      const x = r() * w, y = Y(0.07 + r() * 0.08), rad = 8 + r() * 16;
      const gr = g.createRadialGradient(x, y, 1, x, y, rad);
      gr.addColorStop(0, 'rgba(110,100,95,.22)'); gr.addColorStop(1, 'rgba(110,100,95,0)');
      g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    // 앞뒤 두 곳(u 0.0, 0.5)에 왕관 로고 + 글자(목 줄 아래, 높이 0.215~0.25)
    for (const u of [0.0, 0.5, 1.0]) {
      const cx = u * w, cy = Y(0.236);
      g.fillStyle = '#c4161c';
      g.beginPath();
      const cw = 34, chh = 20;
      g.moveTo(cx - cw / 2, cy + chh / 2); g.lineTo(cx - cw / 2, cy - chh / 4); g.lineTo(cx - cw / 4, cy + chh / 8); g.lineTo(cx, cy - chh / 2); g.lineTo(cx + cw / 4, cy + chh / 8); g.lineTo(cx + cw / 2, cy - chh / 4); g.lineTo(cx + cw / 2, cy + chh / 2); g.closePath(); g.fill();
      g.font = '900 15px Anton, Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('STRIKE CLUB', cx, Y(0.205));
      g.font = '700 9px "Pretendard Variable", sans-serif'; g.fillStyle = '#7a1a1c';
      g.fillText('TENPIN · USBC', cx, Y(0.192));
    }
  });
}
let pinMat = null;
export function pinMaterial() {
  if (!pinMat) {
    pinMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, map: pinTexture(), roughness: 0.3, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.1 });
  }
  return pinMat;
}
export function makePin() {
  const pivot = new THREE.Group(); // 핀 밑동 중심이 원점
  const m = new THREE.Mesh(pinGeometry(), pinMaterial());
  m.castShadow = true; m.receiveShadow = true;
  pivot.add(m);
  return pivot;
}

// ---------- 공 ----------
// 구 표면의 3차원 좌표로 수지의 소용돌이를 만든다. 색이 바뀌어도 결은 한 번만 계산한다.
const TEX_W = 1024, TEX_H = 512;
let resin = null;
function makeResin() {
  const values = new Float32Array(TEX_W * TEX_H * 2);
  const random = venueRand(935);
  const grid = Float32Array.from({ length: 32 ** 3 }, () => random());
  const blend = (a, b, t) => a + (b - a) * t;
  function noise(x, y, z) {
    const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
    x -= i; y -= j; z -= k;
    x *= x * (3 - 2 * x); y *= y * (3 - 2 * y); z *= z * (3 - 2 * z);
    const a = i & 31, b = (i + 1) & 31, c = (j & 31) * 32, d = ((j + 1) & 31) * 32;
    const u = (k & 31) * 1024, v = ((k + 1) & 31) * 1024;
    return blend(
      blend(blend(grid[u+c+a], grid[u+c+b], x), blend(grid[u+d+a], grid[u+d+b], x), y),
      blend(blend(grid[v+c+a], grid[v+c+b], x), blend(grid[v+d+a], grid[v+d+b], x), y), z);
  }
  for (let row = 0; row < TEX_H; row++) {
    const theta = Math.PI * row / TEX_H;
    const r = Math.sin(theta), y = Math.cos(theta);
    for (let col = 0; col < TEX_W; col++) {
      const phi = TAU * col / TEX_W, x = -Math.cos(phi) * r, z = Math.sin(phi) * r;
      const s = 4 * noise(2*x, 2*y, 2*z) + 0.7 * noise(6*x, 6*y, 6*z);
      const w = 2.8 * noise(1.7*x + s, 2*y - 0.35*s, z - 1);
      const f = 4 * y + 2 * x + s + w + 0.15 * noise(12*x, 12*y, 12*z);
      const shimmer = Math.sin(37 * f + 4 * w);
      const vein = Math.sin(5 * f + 0.32 * shimmer);
      const dust = random();
      const idx = (row * TEX_W + col) * 2;
      values[idx] = 0.52 + 0.35 * Math.sin(2.7 * f) + 0.12 * vein + 0.04 * shimmer + 0.055 * dust;
      values[idx + 1] = 0.32 * (0.5 + 0.5 * vein) ** 13 + (dust > 0.991 ? 0.65 : 0);
    }
  }
  return values;
}

export function ballTexture(color) {
  if (!resin) resin = makeResin();
  const tint = new THREE.Color(color).convertLinearToSRGB().toArray();
  return canvasTex(TEX_W, TEX_H, (g, w, h) => {
    const img = g.createImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      const tone = resin[i * 2], pearl = resin[i * 2 + 1];
      for (let c = 0; c < 3; c++) {
        img.data[4*i + c] = (8 + 5*c) + tint[c] * (37 + 195 * tone) + 140 * pearl;
      }
      img.data[4*i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    // 금박으로 누른 궤도와 별 로고
    g.save();
    g.translate(w * 0.172, h * 0.47); g.rotate(-0.3);
    g.strokeStyle = '#ffdf9f'; g.fillStyle = '#fff0c6';
    g.lineWidth = 2.6;
    g.beginPath(); g.ellipse(0, 0, 41, 11, 0, 0, TAU); g.stroke();
    g.beginPath(); g.arc(0, 0, 25, 0.32, 2.82); g.stroke();
    g.beginPath(); g.arc(0, 0, 25, 3.5, 5.96); g.stroke();
    g.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4, radius = k % 2 === 0 ? 20 : 6;
      g.lineTo(Math.cos(a) * radius, Math.sin(a) * radius);
    }
    g.closePath(); g.fill();
    g.beginPath(); g.arc(24, -19, 3, 0, TAU); g.fill();
    g.restore();
  });
}
export function makeBall(color = '#ff5a5f') {
  const g = new THREE.Group();
  const roll = new THREE.Group(); // 굴러가는 회전(구멍도 같이 돎)
  g.add(roll);
  const mat = new THREE.MeshPhysicalMaterial({ color: '#ffffff', map: ballTexture(color), roughness: 0.16, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.3 });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(C.BALL_R, 96, 64), mat);
  mesh.castShadow = true; mesh.receiveShadow = true;
  roll.add(mesh);
  // 구멍 셋(엄지 하나·손가락 둘): 깊이 있는 지공 구멍(안쪽 어둠 + 둥근 턱)
  const holes = new THREE.Group();
  const inset = new THREE.MeshStandardMaterial({ vertexColors: true, color: '#514451', roughness: 0.75 });
  holes.rotation.copy(gripRotation);
  for (const { radius, axis } of gripHoles) {
    const d = new THREE.Mesh(holeGeometry(), inset);
    const dir = axis.clone().normalize();
    d.position.copy(dir).multiplyScalar(C.BALL_R + 0.0001);
    d.scale.setScalar(radius);
    d.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    holes.add(d);
  }
  roll.add(holes);
  g.userData = { roll, mat, mesh, color };
  return g;
}
export function setBallColor(ball, color) {
  if (ball.userData.color === color) return;
  ball.userData.color = color;
  ball.userData.mat.map.dispose();
  ball.userData.mat.map = ballTexture(color);
  ball.userData.mat.needsUpdate = true;
}

// ---------- 레인 ----------
function laneTexture() {
  // 나무 판 39장: 앞 4.3m 는 소나무(진한 색), 뒤는 단풍나무(밝은 색). 세로 1024, 가로 512.
  return canvasTex(512, 2048, (g, w, h) => {
    const boards = 39, bw = w / boards;
    const pineEnd = h * (4.3 / LANE_LEN);
    for (let b = 0; b < boards; b++) {
      const tone = rnd();
      for (const [y0, y1, pine] of [[0, pineEnd, true], [pineEnd, h, false]]) {
        const hue = pine ? 30 : 34, sat = pine ? 58 : 66, lum = pine ? 38 + tone * 6 : 53 + tone * 7;
        g.fillStyle = `hsl(${hue + tone * 4},${sat}%,${lum}%)`;
        g.fillRect(b * bw, y0, bw, y1 - y0);
        // 나뭇결
        for (let k = 0; k < 14; k++) {
          g.strokeStyle = `hsla(${hue - 4},${sat}%,${lum - 14 + rnd() * 8}%,${0.12 + rnd() * 0.12})`;
          g.lineWidth = 0.6 + rnd() * 1.2;
          const x = b * bw + rnd() * bw;
          g.beginPath(); g.moveTo(x, y0); g.lineTo(x + (rnd() - 0.5) * 3, y1); g.stroke();
        }
      }
      // 판 사이 이음매
      g.fillStyle = 'rgba(70,40,15,.45)'; g.fillRect(b * bw, 0, 0.9, h);
    }
    // 판 끝 이음(옆으로 가는 선)
    for (let k = 0; k < 26; k++) {
      const x = Math.floor(rnd() * boards) * bw, y = rnd() * h;
      g.fillStyle = 'rgba(70,40,15,.35)'; g.fillRect(x, y, bw, 1.2);
    }
    // 소나무와 단풍나무 사이 이음
    g.fillStyle = 'rgba(60,35,10,.5)'; g.fillRect(0, pineEnd - 1, w, 2);
  });
}
function laneRoughness() {
  // 기름 칠한 앞 2/3 는 거울처럼, 뒤쪽은 거칠게(드라이)
  return canvasTex(256, 1024, (g, w, h) => {
    const grd = g.createLinearGradient(0, 0, 0, h);
    const oil = C.OIL_END / LANE_LEN;
    const v = (r) => `rgb(${Math.round(r * 255)},${Math.round(r * 255)},${Math.round(r * 255)})`;
    grd.addColorStop(0, v(0.5)); grd.addColorStop(0.03, v(0.2)); grd.addColorStop(oil * 0.9, v(0.18)); grd.addColorStop(oil + 0.08, v(0.4)); grd.addColorStop(1, v(0.5));
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    // 오일이 밀린 긴 자국과 건조한 양 가장자리 때문에 광택이 고르게 이어지지 않는다.
    const r = venueRand(1334);
    for (let x = 0; x < w; ++x) {
      const edge = Math.abs(2*x/w - 1);
      g.fillStyle = `rgba(189,189,189,${.03 + .23*edge**4 + .084*r()})`;
      g.fillRect(x, 0, 1, h);
    }
    for (let i = 0; i < 650; ++i) {
      g.fillStyle = r() < .5 ? 'rgba(255,255,255,.09)' : 'rgba(25,25,25,.12)';
      g.fillRect(r()*w, r()*h, .35 + r()*.55, 12 + r()*145);
    }
  }, { srgb: false });
}
const SHARED = {};
function shared() {
  if (SHARED.ok) return SHARED;
  SHARED.laneTex = laneTexture();
  SHARED.laneRough = laneRoughness();
  SHARED.laneMat = new THREE.MeshPhysicalMaterial({ map: SHARED.laneTex, roughnessMap: SHARED.laneRough, roughness: 1, metalness: 0, clearcoat: .93, clearcoatRoughness: .34, clearcoatRoughnessMap: SHARED.laneRough, envMapIntensity: .84 });
  SHARED.approachTex = canvasTex(1024, 512, (g, w, h) => {
    for (let b = 0; b < 48; b++) {
      const bw = w / 48, tone = rnd();
      g.fillStyle = `hsl(${34 + tone * 5},${55 + tone * 12}%,${50 + tone * 8}%)`; g.fillRect(b * bw, 0, bw, h);
      for (let k = 0; k < 6; k++) { g.strokeStyle = `hsla(30,60%,35%,${0.1 + rnd() * 0.1})`; g.lineWidth = 0.8; const x = b * bw + rnd() * bw; g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 2, h); g.stroke(); }
      g.fillStyle = 'rgba(70,40,15,.4)'; g.fillRect(b * bw, 0, 0.9, h);
    }
  });
  SHARED.approachMat = new THREE.MeshPhysicalMaterial({ map: SHARED.approachTex, roughness: 0.4, clearcoat: 0.6, clearcoatRoughness: 0.2, envMapIntensity: 0.7 });
  SHARED.dark = new THREE.MeshStandardMaterial({ color: '#2a1a12', roughness: 0.5, metalness: 0.1 });
  SHARED.inlay = new THREE.MeshStandardMaterial({ color: '#2b1608', roughness: 0.45, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  SHARED.gutterMat = new THREE.MeshPhysicalMaterial({ color: '#1b1d24', roughness: 0.25, metalness: 0.6, clearcoat: 0.6, side: THREE.DoubleSide, envMapIntensity: 0.8 });
  SHARED.ok = true;
  return SHARED;
}

function arrowShape(len = 0.18, wid = 0.045) {
  const s = new THREE.Shape();
  s.moveTo(0, 0); s.lineTo(wid / 2, -len); s.lineTo(-wid / 2, -len); s.closePath();
  return new THREE.ShapeGeometry(s);
}

// 레인 하나(바닥·거터·핀 데크 가장자리·표식). 중심 x = cx.
export function makeLane(cx, { detailed = true, dim = false } = {}) {
  const S = shared();
  let laneMat = S.laneMat;
  if (dim) { if (!S.laneDim) { S.laneDim = S.laneMat.clone(); S.laneDim.color.set('#8a8a8a'); } laneMat = S.laneDim; }
  const g = new THREE.Group();
  g.position.x = cx;
  const lane = new THREE.Mesh(new THREE.PlaneGeometry(C.LANE_W, LANE_LEN), laneMat);
  lane.rotation.x = -Math.PI / 2;
  lane.position.set(0, 0, -LANE_LEN / 2);
  lane.receiveShadow = true;
  g.add(lane);
  // 접근 구역(어프로치)
  const ap = new THREE.Mesh(new THREE.PlaneGeometry(LANE_SPACING, APPROACH), S.approachMat);
  ap.rotation.x = -Math.PI / 2;
  ap.position.set(0, -0.0005, APPROACH / 2);
  ap.receiveShadow = true;
  g.add(ap);
  // 파울 라인
  const foul = new THREE.Mesh(new THREE.PlaneGeometry(C.LANE_W + 0.5, 0.025), new THREE.MeshStandardMaterial({ color: '#1a0f08', roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
  foul.rotation.x = -Math.PI / 2; foul.position.set(0, 0.001, 0.0125);
  g.add(foul);
  // 거터(반원통)
  for (const side of [-1, 1]) {
    // 아래 반쪽만 쓰는 원통(오목한 쪽이 위): y축이 길이 방향이므로 눕힘
    const geo = new THREE.CylinderGeometry(0.117, 0.117, LANE_LEN, 24, 1, true, -Math.PI / 2, Math.PI);
    geo.rotateX(Math.PI / 2);
    const gut = new THREE.Mesh(geo, S.gutterMat);
    gut.position.set(side * (C.HALF + 0.117), 0, -LANE_LEN / 2);
    gut.receiveShadow = true;
    g.add(gut);
    // 거터 바깥 덮개(카핑): 둥근 윗면 몰딩
    const cap = new THREE.Mesh(capGeometry(LANE_LEN + 0.4), capMaterial());
    cap.position.set(side * (C.HALF + 0.235 + 0.03), -0.002, -LANE_LEN / 2 + 0.2);
    cap.receiveShadow = true;
    g.add(cap);
    // 파울 라인 센서(양옆)
    const fs = makeFoulSensor();
    fs.position.set(side * (C.HALF + 0.235 + 0.03), 0.03, 0.06);
    g.add(fs);
  }
  if (detailed) {
    // 점(어프로치 앞 7개) · 화살표(파울 라인에서 4.5m 정도, 7개)
    const dotGeo = new THREE.CircleGeometry(0.0095, 14);
    for (let k = 0; k < 7; k++) {
      const x = (k - 3) * (C.LANE_W / 8.6);
      const d = new THREE.Mesh(dotGeo, S.inlay);
      d.rotation.x = -Math.PI / 2; d.position.set(x, 0.0015, 1.2);
      g.add(d);
      const d2 = d.clone(); d2.position.z = 1.55; if (k % 2 === 0) g.add(d2);
    }
    const arGeo = arrowShape(0.2, 0.05);
    const lens = [0.12, 0.17, 0.22, 0.27, 0.22, 0.17, 0.12];
    for (let k = 0; k < 7; k++) {
      const x = (k - 3) * (C.LANE_W / 8.6);
      const z = -4.32 - (3 - Math.abs(k - 3)) * 0.25 + 0.15 - 0.2;
      const a = new THREE.Mesh(arrowShape(lens[k] + 0.14, 0.05), S.inlay);
      a.rotation.x = -Math.PI / 2;
      a.position.set(x, 0.0015, -4.32 - (3 - Math.abs(k - 3)) * 0.22);
      void z; void arGeo;
      g.add(a);
    }
    // 핀 자리 표시(데크 위 작은 원 열 개)
    const spotGeo = new THREE.CircleGeometry(0.03, 20);
    for (const sp of PIN_SPOTS) {
      const d = new THREE.Mesh(spotGeo, S.inlay);
      d.rotation.x = -Math.PI / 2; d.position.set(sp.x, 0.0012, -sp.y);
      g.add(d);
    }
    // 레인 중간 근접 표식 (유도 점 2열)
    for (let k = 0; k < 5; k++) {
      const row = new THREE.Mesh(new THREE.CircleGeometry(0.008, 10), S.inlay);
      row.rotation.x = -Math.PI / 2; row.position.set((k - 2) * 0.09, 0.0015, -2.4 - (k % 2) * 0.12);
      g.add(row);
    }
  }
  return g;
}

// 핀세터 아래: 피트(데크 뒤 낮은 바닥) + 주름 커튼 + 턱 + 스윕 바. 간판·처마는 scene 이 모든 레인에 한 장(props.makeFascia)으로.
const PS = {};
function pinsetterShared() {
  if (PS.ok) return PS;
  PS.pitMat = new THREE.MeshStandardMaterial({ color: '#0b0c10', roughness: 0.8 });
  PS.lipMat = new THREE.MeshStandardMaterial({ color: '#16110f', roughness: 0.6 });
  PS.curtain = makeCurtain(1.6, 1.5);
  PS.plate = new THREE.MeshPhysicalMaterial({
    color: '#ffffff', roughness: 0.35, metalness: 0.6, clearcoat: 0.6, envMapIntensity: 1.1,
    map: canvasTexture(512, 64, (c, w, h) => {
      c.fillStyle = '#2b303b'; c.fillRect(0, 0, w, h);
      // 노랑·검정 사선(경고 띠) 가운데, 양 끝은 금속
      c.save(); c.beginPath(); c.rect(w * 0.08, h * 0.22, w * 0.84, h * 0.56); c.clip();
      for (let x = -h; x < w + h; x += 22) { c.fillStyle = (x / 22) % 2 ? '#f2c230' : '#15161a'; c.beginPath(); c.moveTo(x, h); c.lineTo(x + 11, h); c.lineTo(x + 11 + h, 0); c.lineTo(x + h, 0); c.closePath(); c.fill(); }
      c.restore();
      c.fillStyle = 'rgba(255,255,255,.25)'; c.fillRect(0, 2, w, 2); c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(0, h - 4, w, 3);
    })
  });
  PS.cap = new THREE.MeshStandardMaterial({ color: '#f4f4f4', roughness: 0.35, metalness: 0.1 });
  PS.arm = new THREE.MeshStandardMaterial({ color: '#4a4f5a', metalness: 0.7, roughness: 0.35 });
  PS.ok = true;
  return PS;
}
export function makePinsetter(cx) {
  const P = pinsetterShared();
  const g = new THREE.Group();
  g.position.x = cx;
  const zb = -LANE_LEN;
  const pit = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.1, 1.5), P.pitMat);
  pit.position.set(0, -0.5, zb - 0.75);
  g.add(pit);
  // 피트 뒤 커튼(주름진 천)
  const curtain = new THREE.Mesh(P.curtain.geometry, P.curtain.material);
  curtain.position.set(0, 0.2, zb - 1.42);
  curtain.receiveShadow = true;
  g.add(curtain);
  // 데크 끝 턱(피트 쪽)
  const lip = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.5, 0.04), P.lipMat);
  lip.position.set(0, -0.25, zb - 0.02);
  g.add(lip);
  // 스윕 바: 경고 띠를 칠한 둥근 판 + 양 끝 흰 캡 + 위로 가는 팔
  const sweep = new THREE.Group();
  const bar = new THREE.Mesh(new RoundedBoxGeometry(1.46, 0.15, 0.028, 3, 0.012), P.plate);
  bar.castShadow = true;
  sweep.add(bar);
  for (const s2 of [-1, 1]) {
    const cap = new THREE.Mesh(new RoundedBoxGeometry(0.05, 0.17, 0.05, 3, 0.018), P.cap);
    cap.position.x = s2 * 0.74;
    sweep.add(cap);
    const arm = new THREE.Mesh(new RoundedBoxGeometry(0.035, 0.5, 0.045, 2, 0.012), P.arm);
    arm.position.set(s2 * 0.74, 0.32, 0);
    sweep.add(arm);
  }
  sweep.position.set(0, 0.9, zb + 0.5);
  g.add(sweep);
  g.userData.sweep = sweep;
  g.userData.zb = zb;
  return g;
}

// 핀 랙(옆 레인 장식·본 레인 기본 위치 공용)
export function makePinRack(parent, cx) {
  const pins = [];
  for (let i = 0; i < 10; i++) {
    const p = makePin();
    p.position.set(cx + PIN_SPOTS[i].x, 0, -PIN_SPOTS[i].y);
    parent.add(p);
    pins.push(p);
  }
  return pins;
}

// ---------- 점수 모니터(천장) ----------
const MON = (() => {
  const c = {};
  const once = (k, f) => () => c[k] || (c[k] = f());
  return {
    frame: once('frame', () => new THREE.MeshPhysicalMaterial({ color: '#0e1118', roughness: 0.35, metalness: 0.5, clearcoat: 0.6, clearcoatRoughness: 0.2 })),
    bezel: once('bezel', () => new THREE.MeshStandardMaterial({ color: '#3a404c', roughness: 0.3, metalness: 0.8 })),
    led: once('led', () => new THREE.MeshBasicMaterial({ color: '#3ee6d6', toneMapped: false })),
    rod: once('rod', () => new THREE.MeshStandardMaterial({ color: '#2a2f3a', metalness: 0.8, roughness: 0.35 }))
  };
})();
export function makeMonitor(w = 1.9, h = 1.1) {
  const g = new THREE.Group();
  const frame = new THREE.Mesh(new RoundedBoxGeometry(w + 0.12, h + 0.12, 0.1, 3, 0.03), MON.frame());
  g.add(frame);
  // 화면 둘레 안쪽 테(살짝 밝은 금속)와 아래 상표 점
  const bezel = new THREE.Mesh(new RoundedBoxGeometry(w + 0.03, h + 0.03, 0.02, 2, 0.008), MON.bezel());
  bezel.position.z = 0.043;
  g.add(bezel);
  const led = new THREE.Mesh(new THREE.CircleGeometry(0.008, 10), MON.led());
  led.position.set(w / 2 - 0.04, -h / 2 - 0.035, 0.0505);
  g.add(led);
  const canvas = document.createElement('canvas');
  canvas.width = 1024; canvas.height = Math.round(1024 * h / w);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
  screen.position.z = 0.0545;
  g.add(screen);
  // 매다는 봉 + 위아래 고정쇠
  for (const s of [-1, 1]) {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 3, 12), MON.rod());
    rod.position.set(s * (w / 2 - 0.1), h / 2 + 1.5, -0.02);
    g.add(rod);
    const clamp = new THREE.Mesh(new RoundedBoxGeometry(0.06, 0.05, 0.06, 2, 0.012), MON.rod());
    clamp.position.set(s * (w / 2 - 0.1), h / 2 + 0.07, -0.02);
    g.add(clamp);
  }
  g.userData = { canvas, tex, ctx: canvas.getContext('2d') };
  return g;
}
// 모니터 그리기: 이름·프레임 점수 요약
export function drawMonitor(mon, rows, o = {}) {
  const { canvas, ctx: g, tex } = mon.userData;
  const w = canvas.width, h = canvas.height;
  const bg = g.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#0b1230'); bg.addColorStop(1, '#190c2a');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(255,255,255,.04)';
  for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 1);
  g.textBaseline = 'middle';
  g.font = '800 44px "Pretendard Variable", sans-serif';
  g.fillStyle = '#9fb3d9'; g.textAlign = 'left';
  g.fillText(o.title || 'LANE', 36, 54);
  g.textAlign = 'right'; g.fillText(o.right || '', w - 36, 54);
  const n = Math.max(1, rows.length);
  const rh = Math.min(150, (h - 130) / n);
  rows.forEach((r, i) => {
    const y = 110 + i * rh;
    g.fillStyle = r.active ? 'rgba(255,255,255,.12)' : 'rgba(255,255,255,.04)';
    g.fillRect(24, y, w - 48, rh - 8);
    g.fillStyle = r.color; g.fillRect(24, y, 10, rh - 8);
    g.font = `900 ${Math.min(64, rh * 0.5)}px Anton, Impact, sans-serif`;
    g.textAlign = 'left'; g.fillStyle = r.color; g.fillText(r.name, 54, y + (rh - 8) / 2, w * 0.36);
    g.textAlign = 'right'; g.fillStyle = '#fff'; g.font = `900 ${Math.min(96, rh * 0.7)}px Anton, Impact, sans-serif`;
    g.fillText(String(r.score), w - 50, y + (rh - 8) / 2 + 2);
    g.font = `700 ${Math.min(40, rh * 0.32)}px "Pretendard Variable", sans-serif`;
    g.fillStyle = '#c3cce2'; g.fillText(r.marks || '', w - 250, y + (rh - 8) / 2);
  });
  tex.needsUpdate = true;
}

// ---------- 좌석 · 카펫 ----------
export function makeSeat(color) {
  const g = new THREE.Group();
  const mat = new THREE.MeshPhysicalMaterial({ color, roughness: 0.55, clearcoat: 0.3, sheen: 0.4 });
  const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.14, 28), mat);
  seat.position.y = 0.46; seat.castShadow = true; seat.receiveShadow = true;
  g.add(seat);
  const back = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.34, 28, 1, true, -Math.PI * 0.55, Math.PI * 1.1), mat);
  back.material = mat.clone(); back.material.side = THREE.DoubleSide;
  back.position.set(0, 0.74, 0.02); back.castShadow = true;
  g.add(back);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.42, 12), new THREE.MeshStandardMaterial({ color: '#c8cdd8', metalness: 0.9, roughness: 0.25 }));
  pole.position.y = 0.21; g.add(pole);
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.03, 20), new THREE.MeshStandardMaterial({ color: '#c8cdd8', metalness: 0.9, roughness: 0.25 }));
  foot.position.y = 0.015; g.add(foot);
  return g;
}
export function carpetTexture() {
  return canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#10142a'; g.fillRect(0, 0, w, h);
    const cols = ['#ff4f9a', '#3ee6d6', '#ffd23a', '#7a5cff', '#ff8a3c'];
    for (let k = 0; k < 46; k++) {
      g.fillStyle = cols[k % cols.length]; g.globalAlpha = 0.85;
      const x = rnd() * w, y = rnd() * h, s = 14 + rnd() * 26, a = rnd() * TAU;
      g.save(); g.translate(x, y); g.rotate(a);
      g.beginPath();
      if (k % 3 === 0) { g.moveTo(0, -s); g.lineTo(s, s); g.lineTo(-s, s); g.closePath(); g.fill(); }
      else if (k % 3 === 1) { g.arc(0, 0, s * 0.55, 0, TAU); g.fill(); }
      else { g.fillRect(-s * 1.2, -2.5, s * 2.4, 5); }
      g.restore();
    }
    g.globalAlpha = 1;
  }, { repeat: [5, 5] });
}

// ---------- 반사: 레인 위에 덧씌우는 거울(밝기만 더함) ----------
export function makeLaneMirror(w, len, { res = 1 } = {}) {
  const shader = {
    name: 'LaneMirror',
    uniforms: { color: { value: new THREE.Color(0xffffff) }, tDiffuse: { value: null }, textureMatrix: { value: null }, oilEnd: { value: C.OIL_END } },
    vertexShader: `
      uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vW;
      void main() { vUv = textureMatrix * vec4(position, 1.0); vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform vec3 color; uniform sampler2D tDiffuse; uniform float oilEnd; varying vec4 vUv; varying vec3 vW;
      void main() {
        vec4 base = texture2DProj(tDiffuse, vUv);
        vec3 v = normalize(cameraPosition - vW);
        float fres = 0.22 + 0.9 * pow(1.0 - clamp(v.y, 0.0, 1.0), 2.0);
        float oil = 1.0 - smoothstep(oilEnd - 1.0, oilEnd + 3.5, -vW.z) * 0.75;
        gl_FragColor = vec4(base.rgb * fres * oil * 1.1 * color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  };
  const geo = new THREE.PlaneGeometry(w, len);
  const mir = new Reflector(geo, { textureWidth: Math.round(1024 * res), textureHeight: Math.round(1024 * res), clipBias: 0.002, shader, multisample: 2 });
  mir.rotation.x = -Math.PI / 2;
  mir.material.transparent = true;
  mir.material.blending = THREE.AdditiveBlending;
  mir.material.depthWrite = false;
  mir.renderOrder = 2;
  return mir;
}
