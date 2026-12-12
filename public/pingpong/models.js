import { Structure, surface } from '/common/sport-venues.js';
// 탁구 3D 모델: 라켓(블레이드·러버·손잡이·엣지 테이프·배지), 공, 테이블·네트, 넘김식 점수판, 경기장.
// 라켓은 모든 화면에서 가까이 보이는 주인공 소품이라 겹판 나무 옆면, 러버 돌기 결, 스펀지 단면까지 만듭니다.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { TABLE, BALL_R } from './physics.js';
import { t as tr } from '/common/i18n.js'; // 경기장 글자판은 만들 때 지금 언어로 그립니다(언어를 바꾸면 페이지가 새로 열립니다)

const V = (x, y, z) => new THREE.Vector3(x, y, z);
// 색인 있는 기하·없는 기하를 섞어 한 덩어리로(같은 재질끼리 묶어 그리기 호출을 줄일 때)
export const mergeAll = (geos) => mergeGeometries(geos.map((g) => (g.index ? g.toNonIndexed() : g)));
const FONT_D = 'Anton, Impact, "Pretendard Variable", sans-serif';
const FONT_S = '"Pretendard Variable", Pretendard, -apple-system, "Apple SD Gothic Neo", sans-serif';

// ---------- 텍스처 도구 ----------
export function canvas(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  return c;
}
export function tex(c, srgb = true, repeat = false) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
function hash2(x, y, s) {
  let h = (x * 374761393 + y * 668265263 + s * 982451653) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
// 값 잡음(px, py 는 주기 — 반복 텍스처가 이음매 없이 이어지게)
function vnoise(x, y, s, px = 1e9, py = 1e9) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const m = (a, p) => ((a % p) + p) % p;
  const x0 = m(xi, px), x1 = m(xi + 1, px), y0 = m(yi, py), y1 = m(yi + 1, py);
  const a = hash2(x0, y0, s), b = hash2(x1, y0, s), c = hash2(x0, y1, s), d = hash2(x1, y1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, s, oct = 4, px = 1e9, py = 1e9) {
  let f = 0;
  let amp = 0.5;
  let k = 1;
  for (let o = 0; o < oct; o++) {
    f += vnoise(x * k, y * k, s + o * 17, px * k, py * k) * amp;
    amp *= 0.5;
    k *= 2;
  }
  return f;
}
const mix = (a, b, t) => a + (b - a) * t;
function pixels(w, h, fn) {
  return canvas(w, h, (g) => {
    const img = g.createImageData(w, h);
    const d = img.data;
    const c = [0, 0, 0, 255];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        fn(x, y, c);
        const k = (y * w + x) * 4;
        d[k] = c[0];
        d[k + 1] = c[1];
        d[k + 2] = c[2];
        d[k + 3] = c[3];
      }
    }
    g.putImageData(img, 0, 0);
  });
}
// 높이 함수 → 법선 맵
function normalMap(w, h, height, strength) {
  const H = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) H[y * w + x] = height(x, y);
  return pixels(w, h, (x, y, c) => {
    const l = H[y * w + ((x - 1 + w) % w)];
    const r = H[y * w + ((x + 1) % w)];
    const u = H[((y - 1 + h) % h) * w + x];
    const d = H[((y + 1) % h) * w + x];
    let nx = (l - r) * strength;
    let ny = (d - u) * strength;
    const nz = 1;
    const len = Math.hypot(nx, ny, nz);
    c[0] = ((nx / len) * 0.5 + 0.5) * 255;
    c[1] = ((ny / len) * 0.5 + 0.5) * 255;
    c[2] = ((nz / len) * 0.5 + 0.5) * 255;
    c[3] = 255;
  });
}

// 나뭇결(결 방향 = 세로)
function woodCanvas(w, h, light, dark, seed, rings = 9) {
  return pixels(w, h, (x, y, c) => {
    const n = fbm(x / 48, y / 260, seed, 4, w / 48, h / 260);
    const t = (x / w) * rings + n * 3.2 + Math.sin(y / 90 + seed) * 0.2;
    const ring = Math.pow(0.5 + 0.5 * Math.sin(t * Math.PI * 2), 3);
    const fine = vnoise(x / 1.6, y / 40, seed + 5, w / 1.6, h / 40);
    const k = ring * 0.42 + fine * 0.14;
    c[0] = mix(light[0], dark[0], k);
    c[1] = mix(light[1], dark[1], k);
    c[2] = mix(light[2], dark[2], k);
    c[3] = 255;
  });
}

// ---------- 공용 텍스처 ----------
const glowTex = tex(canvas(128, 128, (g, w, h) => {
  const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.25, 'rgba(255,255,255,.55)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, w, h);
}));
const blobTex = tex(canvas(128, 128, (g, w, h) => {
  const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  r.addColorStop(0, 'rgba(0,0,0,.85)');
  r.addColorStop(0.35, 'rgba(0,0,0,.5)');
  r.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, w, h);
}));
export { glowTex };

// ================================================================
// 라켓
// ================================================================
// 블레이드 좌표: 손잡이와 만나는 목 아래가 원점, +y 가 블레이드 끝, +z 가 포핸드(빨강) 면.
const BLADE_T = 0.006;
const BLADE_BEVEL = 0.0004;
const RUB_T = 0.0019;
const RUB_BEVEL = 0.0003;
const SWEET_Y = 0.098; // 라켓 무리 중심(공이 맞는 곳)

function cleanPts(pts) {
  const out = [];
  for (const p of pts) {
    const q = out[out.length - 1];
    if (!q || q.distanceTo(p) > 1e-6) out.push(p);
  }
  if (out.length > 2 && out[0].distanceTo(out[out.length - 1]) < 1e-6) out.pop();
  return out;
}

// 블레이드 윤곽: 폭 0.15, 머리 높이 약 0.158, 목은 손잡이 속으로 들어갑니다.
function bladePoints() {
  const s = new THREE.Shape();
  s.moveTo(0.0155, 0);
  s.lineTo(0.0155, 0.012);
  s.bezierCurveTo(0.0165, 0.024, 0.036, 0.027, 0.054, 0.037);
  s.bezierCurveTo(0.0665, 0.0442, 0.0752, 0.064, 0.0752, 0.091);
  s.bezierCurveTo(0.0752, 0.1395, 0.0448, 0.1705, 0, 0.1705);
  s.bezierCurveTo(-0.0448, 0.1705, -0.0752, 0.1395, -0.0752, 0.091);
  s.bezierCurveTo(-0.0752, 0.064, -0.0665, 0.0442, -0.054, 0.037);
  s.bezierCurveTo(-0.036, 0.027, -0.0165, 0.024, -0.0155, 0.012);
  s.lineTo(-0.0155, 0);
  s.lineTo(0.0155, 0);
  return cleanPts(s.getPoints(28));
}
const rubberCut = (x) => 0.0295 + 0.0065 * (x / 0.05) * (x / 0.05);

// 러버 윤곽: 블레이드 머리를 따라가다가 손잡이 쪽은 완만한 호로 잘립니다.
function rubberPoints(blade) {
  const c = V(0, 0.091, 0);
  const inset = (p) => {
    const d = new THREE.Vector2(p.x - c.x, p.y - c.y);
    const l = d.length();
    return new THREE.Vector2(p.x - (d.x / l) * 0.0001, p.y - (d.y / l) * 0.0001);
  };
  const keep = [];
  let started = false;
  for (const p of blade) {
    const ok = p.y >= rubberCut(p.x) && p.y > 0.02;
    if (ok) {
      keep.push(inset(p));
      started = true;
    } else if (started && keep.length > 10) break;
  }
  const xl = keep[keep.length - 1].x;
  const xr = keep[0].x;
  for (let i = 1; i < 24; i++) {
    const x = xl + ((xr - xl) * i) / 24;
    keep.push(new THREE.Vector2(x, rubberCut(x)));
  }
  return cleanPts(keep);
}

// ExtrudeGeometry 의 UV 는 모양 좌표(m) 그대로라서 직접 다시 매깁니다.
// 앞뒷면(그룹 0)은 윤곽 상자에 0~1, 옆면(그룹 1)은 v = 두께 방향 0~1, u = 둘레 방향 길이 × uScale.
function remapUV(geo, box, uScale) {
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  geo.computeBoundingBox();
  const zMin = geo.boundingBox.min.z;
  const zMax = geo.boundingBox.max.z;
  const [g0, g1] = geo.groups;
  for (let i = g0.start; i < g0.start + g0.count; i++) {
    uv.setXY(i, (pos.getX(i) - box.minX) / (box.maxX - box.minX), (pos.getY(i) - box.minY) / (box.maxY - box.minY));
  }
  if (g1) {
    for (let i = g1.start; i < g1.start + g1.count; i++) {
      uv.setXY(i, uv.getX(i) * uScale, (pos.getZ(i) - zMin) / (zMax - zMin));
    }
  }
  uv.needsUpdate = true;
}

// 손잡이: 둥근 직사각형 단면을 위아래로 이어 붙인 플레어(FL) 손잡이. 위쪽은 얇아지며 블레이드에 붙습니다.
const HANDLE_PROFILE = [
  // y, 반폭(x), 반두께(z)
  [0.0345, 0.0157, 0.0030],
  [0.0265, 0.0166, 0.0052],
  [0.0165, 0.0172, 0.0082],
  [0.0040, 0.0168, 0.0104],
  [-0.0150, 0.0151, 0.0113],
  [-0.0350, 0.0139, 0.0116],
  [-0.0580, 0.0146, 0.0118],
  [-0.0780, 0.0163, 0.0120],
  [-0.0900, 0.0172, 0.0120],
  [-0.0960, 0.0168, 0.0113],
  [-0.0990, 0.0150, 0.0096],
  [-0.1005, 0.0112, 0.0066]
];
const HANDLE_N = 3.0;
function catmull(rows, t) {
  const n = rows.length - 1;
  const f = Math.min(n - 1e-9, Math.max(0, t * n));
  const i = Math.floor(f);
  const u = f - i;
  const p0 = rows[Math.max(0, i - 1)], p1 = rows[i], p2 = rows[Math.min(n, i + 1)], p3 = rows[Math.min(n, i + 2)];
  return p1.map((_, k) => {
    const a = p0[k], b = p1[k], c = p2[k], d = p3[k];
    return 0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (-a + 3 * b - 3 * c + d) * u * u * u);
  });
}
const superXZ = (phi, hw, hd) => {
  const c = Math.cos(phi);
  const s = Math.sin(phi);
  return [hw * Math.sign(c) * Math.pow(Math.abs(c), 2 / HANDLE_N), hd * Math.sign(s) * Math.pow(Math.abs(s), 2 / HANDLE_N)];
};
// 손잡이 단면 위의 겉면 높이(배지를 붙일 때 씁니다)
export function handleSurfaceZ(y, x) {
  const yTop = HANDLE_PROFILE[0][0];
  const yBot = HANDLE_PROFILE[HANDLE_PROFILE.length - 1][0];
  const [, hw, hd] = catmull(HANDLE_PROFILE, (yTop - y) / (yTop - yBot));
  const r = Math.min(0.999, Math.abs(x) / hw);
  return hd * Math.pow(1 - Math.pow(r, HANDLE_N), 1 / HANDLE_N);
}
function handleGeometry() {
  const M = 48;
  const S = 64;
  const pos = [];
  const uv = [];
  const idx = [];
  const yTop = HANDLE_PROFILE[0][0];
  const yBot = HANDLE_PROFILE[HANDLE_PROFILE.length - 1][0];
  for (let j = 0; j <= S; j++) {
    const [y, hw, hd] = catmull(HANDLE_PROFILE, j / S);
    for (let k = 0; k <= M; k++) {
      const [x, z] = superXZ((k / M) * Math.PI * 2, hw, hd);
      pos.push(x, y, z);
      uv.push(k / M, (y - yBot) / (yTop - yBot));
    }
  }
  for (let j = 0; j < S; j++) {
    for (let k = 0; k < M; k++) {
      const a = j * (M + 1) + k;
      const b = a + M + 1;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  // 손잡이 끝을 막습니다.
  const center = pos.length / 3;
  pos.push(0, yBot - 0.0004, 0);
  uv.push(0.5, 0);
  const last = S * (M + 1);
  for (let k = 0; k < M; k++) idx.push(last + k, last + k + 1, center);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // UV 이음매 양쪽 법선을 맞춰 음영이 끊기지 않게 합니다.
  const n = geo.attributes.normal;
  for (let j = 0; j <= S; j++) {
    const a = j * (M + 1);
    const b = a + M;
    const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b);
    const l = Math.hypot(x, y, z) || 1;
    n.setXYZ(a, x / l, y / l, z / l);
    n.setXYZ(b, x / l, y / l, z / l);
  }
  return geo;
}

// 엣지 테이프: 블레이드 위쪽 둘레를 감싸는 띠(양면 러버 가장자리까지 살짝 덮음)
function tapeGeometry(blade) {
  const pts = blade.filter((p) => p.y >= 0.074);
  // 윤곽은 반시계 방향: 오른쪽 아래 → 위 → 왼쪽. 위쪽 구간만 이어진 순서로 남깁니다.
  const prof = [[-0.0011, -0.0057], [0.0001, -0.0059], [0.00055, -0.0046], [0.00072, -0.0016], [0.00072, 0.0016], [0.00055, 0.0046], [0.0001, 0.0059], [-0.0011, 0.0057]];
  const pos = [];
  const uv = [];
  const idx = [];
  let len = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    const tx = b.x - a.x;
    const ty = b.y - a.y;
    const tl = Math.hypot(tx, ty) || 1;
    const nx = ty / tl;
    const ny = -tx / tl;
    if (i > 0) len += p.distanceTo(pts[i - 1]);
    for (let k = 0; k < prof.length; k++) {
      const [o, z] = prof[k];
      pos.push(p.x + nx * (o + BLADE_BEVEL), p.y + ny * (o + BLADE_BEVEL), z);
      uv.push(len * 30, k / (prof.length - 1));
    }
  }
  const P = prof.length;
  for (let i = 0; i < pts.length - 1; i++) {
    for (let k = 0; k < P - 1; k++) {
      const a = i * P + k;
      const b = a + P;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// 라켓 재료(한 번만 만들어 모든 라켓이 같이 씁니다)
let paddleKit = null;
function buildPaddleKit() {
  const blade = bladePoints();
  const xs = blade.map((p) => p.x);
  const ys = blade.map((p) => p.y);
  const bbox = { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
  const bladeGeo = new THREE.ExtrudeGeometry(new THREE.Shape(blade), {
    depth: BLADE_T - BLADE_BEVEL * 2, bevelEnabled: true, bevelThickness: BLADE_BEVEL, bevelSize: BLADE_BEVEL, bevelSegments: 2, curveSegments: 1
  });
  bladeGeo.translate(0, 0, -(BLADE_T - BLADE_BEVEL * 2) / 2);
  remapUV(bladeGeo, bbox, 22);

  const rub = rubberPoints(blade);
  const rxs = rub.map((p) => p.x);
  const rys = rub.map((p) => p.y);
  const rbox = { minX: Math.min(...rxs), maxX: Math.max(...rxs), minY: Math.min(...rys), maxY: Math.max(...rys) };
  const rubberGeo = new THREE.ExtrudeGeometry(new THREE.Shape(rub), {
    depth: RUB_T - RUB_BEVEL * 2, bevelEnabled: true, bevelThickness: RUB_BEVEL, bevelSize: RUB_BEVEL, bevelSegments: 3, curveSegments: 1
  });
  remapUV(rubberGeo, rbox, 26);
  rubberGeo.translate(0, 0, BLADE_T / 2 + RUB_BEVEL);

  // 겹판 옆면: 바깥 코토 / 접착선 / 림바 / 아유스 심재 / 림바 / 코토 (v = 두께 방향)
  const plies = [
    [0.0, 0.07, [236, 214, 166]], [0.07, 0.085, [92, 62, 34]], [0.085, 0.24, [214, 176, 118]], [0.24, 0.255, [96, 66, 36]],
    [0.255, 0.745, [228, 196, 140]], [0.745, 0.76, [96, 66, 36]], [0.76, 0.915, [214, 176, 118]], [0.915, 0.93, [92, 62, 34]], [0.93, 1.0, [236, 214, 166]]
  ];
  const plyTex = tex(pixels(256, 64, (x, y, c) => {
    const v = 1 - (y + 0.5) / 64;
    const ply = plies.find((p) => v >= p[0] && v <= p[1]) || plies[4];
    const g = vnoise(x / 3, y / 30, 3, 256 / 3, 64 / 30) * 0.18 + fbm(x / 20, y, 9, 2, 256 / 20, 64) * 0.08;
    c[0] = ply[2][0] * (0.88 + g);
    c[1] = ply[2][1] * (0.88 + g);
    c[2] = ply[2][2] * (0.88 + g);
    c[3] = 255;
  }), true, true);
  const faceWood = tex(woodCanvas(512, 512, [232, 206, 158], [180, 132, 80], 11, 7));
  const bladeMats = [
    new THREE.MeshStandardMaterial({ map: faceWood, roughness: 0.62 }),
    new THREE.MeshStandardMaterial({ map: plyTex, roughness: 0.7 })
  ];

  // 러버 표면: 아주 고운 결 + 안쪽 돌기가 비치는 육각 무늬(법선 맵)
  const grain = normalMap(512, 512, (x, y) => {
    const fine = vnoise(x / 1.3, y / 1.3, 21, 512 / 1.3, 512 / 1.3) * 0.5 + vnoise(x / 3.5, y / 3.5, 22, 512 / 3.5, 512 / 3.5) * 0.35;
    // 육각 배열 돌기(지름 약 1.5mm 가 512px 에 32개)
    const cs = 16;
    const row = Math.floor(y / (cs * 0.866));
    const ox = row % 2 ? cs / 2 : 0;
    const cx = (Math.floor((x - ox) / cs) + 0.5) * cs + ox;
    const cy = (row + 0.5) * cs * 0.866;
    const d = Math.hypot(x - cx, y - cy) / (cs * 0.5);
    const pip = d < 1 ? Math.cos(d * Math.PI * 0.5) * 0.12 : 0;
    return fine + pip;
  }, 2.2);
  const grainTex = tex(grain, false, true);
  grainTex.repeat.set(3, 3);
  function rubberFace(base, ink, gold, sheenColor) {
    const map = tex(canvas(1024, 1024, (g, w, h) => {
      g.fillStyle = base;
      g.fillRect(0, 0, w, h);
      // 아주 옅은 얼룩(고무 반죽 결)
      const img = g.getImageData(0, 0, w, h);
      const d = img.data;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const n = (fbm(x / 90, y / 90, 31, 3) - 0.5) * 14 + (hash2(x, y, 7) - 0.5) * 6;
          const k = (y * w + x) * 4;
          d[k] += n;
          d[k + 1] += n * 0.6;
          d[k + 2] += n * 0.6;
        }
      }
      g.putImageData(img, 0, 0);
      // 손잡이 쪽 상표 인쇄
      g.save();
      g.translate(w / 2, h * 0.86);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = ink;
      g.font = `400 86px ${FONT_D}`;
      g.fillText('PCG', 0, -40);
      g.font = `800 34px ${FONT_S}`;
      g.fillStyle = gold;
      g.fillText('TENSION  40+', 0, 26);
      g.strokeStyle = gold;
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(-150, 56);
      g.lineTo(150, 56);
      g.stroke();
      g.restore();
    }));
    return new THREE.MeshPhysicalMaterial({
      map, normalMap: grainTex, normalScale: new THREE.Vector2(0.32, 0.32), roughness: 0.52,
      sheen: 0.55, sheenRoughness: 0.42, sheenColor: new THREE.Color(sheenColor),
      clearcoat: 0.22, clearcoatRoughness: 0.42
    });
  }
  // 러버 옆면: 스펀지(구멍 숭숭) + 윗시트
  function rubberEdge(sponge, top) {
    return new THREE.MeshStandardMaterial({
      roughness: 0.85,
      map: tex(pixels(256, 32, (x, y, c) => {
        const v = 1 - (y + 0.5) / 32;
        const isTop = v > 0.74;
        const base = isTop ? top : sponge;
        const pore = isTop ? 1 : 0.75 + vnoise(x / 1.5, y / 1.5, 41, 256 / 1.5, 32 / 1.5) * 0.4;
        c[0] = base[0] * pore;
        c[1] = base[1] * pore;
        c[2] = base[2] * pore;
        c[3] = 255;
      }), true, true)
    });
  }
  const red = [rubberFace('#c8141d', 'rgba(40,0,0,.55)', 'rgba(255,214,120,.8)', '#ff8a8a'), rubberEdge([238, 170, 58], [176, 16, 22])];
  const black = [rubberFace('#17181b', 'rgba(255,255,255,.18)', 'rgba(230,196,110,.75)', '#8890a0'), rubberEdge([230, 160, 50], [22, 22, 26])];

  // 손잡이 나무: 밝은 물푸레나무 + 좁은 옆면의 호두나무 띠
  const handleTex = tex(pixels(256, 1024, (x, y, c) => {
    const u = x / 256;
    const n = fbm(x / 40, y / 300, 51, 4, 256 / 40, 1024 / 300);
    const t = u * 10 + n * 3;
    const ring = Math.pow(0.5 + 0.5 * Math.sin(t * Math.PI * 2), 3);
    const fine = vnoise(x / 1.2, y / 50, 52, 256 / 1.2, 1024 / 50);
    let col = [226, 196, 146];
    let dark = [176, 130, 78];
    const du = Math.min(Math.abs(u - 0), Math.abs(u - 0.5), Math.abs(u - 1));
    if (du < 0.045) {
      col = [112, 70, 40];
      dark = [70, 40, 22];
    } else if (du < 0.055) {
      col = [240, 220, 180];
      dark = [210, 186, 140];
    }
    const k = ring * 0.4 + fine * 0.16;
    c[0] = mix(col[0], dark[0], k);
    c[1] = mix(col[1], dark[1], k);
    c[2] = mix(col[2], dark[2], k);
    c[3] = 255;
  }));
  const handleMat = new THREE.MeshPhysicalMaterial({ map: handleTex, roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.5 });

  // 배지 모양(둥근 방패)
  const bs = new THREE.Shape();
  bs.moveTo(-0.0085, 0.012);
  bs.lineTo(0.0085, 0.012);
  bs.quadraticCurveTo(0.0095, 0.012, 0.0095, 0.009);
  bs.lineTo(0.0095, -0.004);
  bs.quadraticCurveTo(0.0095, -0.011, 0, -0.0145);
  bs.quadraticCurveTo(-0.0095, -0.011, -0.0095, -0.004);
  bs.lineTo(-0.0095, 0.009);
  bs.quadraticCurveTo(-0.0095, 0.012, -0.0085, 0.012);
  const badgeGeo = new THREE.ExtrudeGeometry(bs, { depth: 0.0004, bevelEnabled: true, bevelThickness: 0.00015, bevelSize: 0.0002, bevelSegments: 1, curveSegments: 10 });
  remapUV(badgeGeo, { minX: -0.0095, maxX: 0.0095, minY: -0.0145, maxY: 0.012 }, 1);
  // 손잡이 겉면 곡률을 따라 휘게
  const BADGE_Y = -0.046;
  {
    const p = badgeGeo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + handleSurfaceZ(BADGE_Y + p.getY(i), p.getX(i)) - 0.00005);
    badgeGeo.computeVertexNormals();
  }

  paddleKit = {
    bladeGeo, rubberGeo, red, black, bladeMats, handleGeo: handleGeometry(), handleMat,
    tapeGeo: tapeGeometry(blade), badgeGeo, BADGE_Y
  };
  return paddleKit;
}

function badgeMaterial(color, label) {
  const map = tex(canvas(160, 220, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, h);
    gr.addColorStop(0, color);
    gr.addColorStop(1, shade(color, -0.35));
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,255,255,.85)';
    g.lineWidth = 8;
    g.strokeRect(10, 10, w - 20, h - 20);
    g.fillStyle = '#ffffff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `400 ${label.length > 2 ? 58 : 84}px ${FONT_D}`;
    g.fillText(label, w / 2, h * 0.47);
  }));
  return new THREE.MeshPhysicalMaterial({ map, metalness: 0.35, roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.15 });
}

export function shade(hex, k) {
  const c = new THREE.Color(hex);
  if (k < 0) c.multiplyScalar(1 + k);
  else c.lerp(new THREE.Color('#ffffff'), k);
  return `#${c.getHexString()}`;
}

/**
 * 라켓 하나. 묶음의 원점이 무리 중심(공이 맞는 곳), +y = 블레이드 끝, +z = 빨강(포핸드) 면 법선.
 */
export function makePaddle(color, label) {
  const kit = paddleKit || buildPaddleKit();
  const group = new THREE.Group();
  const inner = new THREE.Group();
  inner.position.y = -SWEET_Y;
  group.add(inner);
  const add = (geo, mat) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    inner.add(m);
    return m;
  };
  add(kit.bladeGeo, kit.bladeMats);
  add(kit.rubberGeo, kit.red);
  const back = add(kit.rubberGeo, kit.black);
  back.rotation.y = Math.PI; // 좌우 대칭이라 뒤집으면 뒷면 러버가 됩니다.
  add(kit.handleGeo, kit.handleMat);
  const tapeMat = new THREE.MeshPhysicalMaterial({ color, roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.2 });
  add(kit.tapeGeo, tapeMat);
  const badgeMat = badgeMaterial(color, label);
  const b1 = add(kit.badgeGeo, badgeMat);
  b1.position.y = kit.BADGE_Y;
  const b2 = add(kit.badgeGeo, badgeMat);
  b2.position.y = kit.BADGE_Y;
  b2.rotation.y = Math.PI;
  group.userData.dispose = () => {
    tapeMat.dispose();
    badgeMat.map.dispose();
    badgeMat.dispose();
  };
  return group;
}

// ================================================================
// 공
// ================================================================
export function makeBall() {
  const map = tex(canvas(512, 256, (g, w, h) => {
    g.fillStyle = '#f6f5f0';
    g.fillRect(0, 0, w, h);
    // 반구 이음선
    g.strokeStyle = 'rgba(190,190,180,.55)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(0, h / 2);
    g.lineTo(w, h / 2);
    g.stroke();
    // 옅게 인쇄된 상표: 별 세 개와 40+
    g.save();
    g.translate(w * 0.25, h * 0.5);
    g.fillStyle = 'rgba(232,120,40,.62)';
    for (let i = -1; i <= 1; i++) star(g, i * 26, -20, 11);
    g.font = `400 30px ${FONT_D}`;
    g.textAlign = 'center';
    g.fillStyle = 'rgba(60,60,60,.45)';
    g.fillText('40+', 0, 26);
    g.restore();
    g.save();
    g.translate(w * 0.75, h * 0.5);
    g.font = `800 20px ${FONT_S}`;
    g.textAlign = 'center';
    g.fillStyle = 'rgba(60,60,60,.32)';
    g.fillText('PCG', 0, 8);
    g.restore();
  }));
  const mat = new THREE.MeshPhysicalMaterial({
    map, color: '#ffffff', roughness: 0.38, clearcoat: 0.55, clearcoatRoughness: 0.28,
    emissive: '#ffffff', emissiveIntensity: 0.06
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 40, 28), mat);
  mesh.castShadow = false;
  return mesh;
}
function star(g, x, y, r) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath();
  g.fill();
}

// 공 그림자(바로 아래로 떨어지는 동그란 그림자)
export function makeBlob() {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  );
  m.rotation.x = -Math.PI / 2;
  m.renderOrder = 2;
  return m;
}

// 공 꼬리(카메라를 향하는 띠, 뒤로 갈수록 흐려짐). 화면마다 카메라 쪽으로 다시 펼칩니다.
export function makeTrail(n = 18) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3));
  const col = new Float32Array(n * 2 * 4);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
  const idx = [];
  for (let i = 0; i < n - 1; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  mesh.userData = { n, pts: [], count: 0 };
  return mesh;
}
const _t1 = new THREE.Vector3();
const _t2 = new THREE.Vector3();
const _t3 = new THREE.Vector3();
export function layoutTrail(trail, camPos) {
  const { n, pts } = trail.userData;
  const count = Math.min(n, pts.length);
  const pos = trail.geometry.attributes.position;
  const col = trail.geometry.attributes.color;
  if (count < 2) {
    trail.visible = false;
    return;
  }
  trail.visible = true;
  for (let i = 0; i < n; i++) {
    const k = Math.min(i, count - 1);
    const p = pts[k];
    const q = pts[Math.min(count - 1, k + 1)];
    const o = pts[Math.max(0, k - 1)];
    _t1.set(q[0] - o[0], q[1] - o[1], q[2] - o[2]);
    _t2.set(p[0] - camPos.x, p[1] - camPos.y, p[2] - camPos.z);
    _t3.crossVectors(_t1, _t2).normalize();
    const f = k / (count - 1); // 0 = 가장 오래된 점, 1 = 공
    const w = BALL_R * (0.25 + 0.75 * f);
    pos.setXYZ(i * 2, p[0] + _t3.x * w, p[1] + _t3.y * w, p[2] + _t3.z * w);
    pos.setXYZ(i * 2 + 1, p[0] - _t3.x * w, p[1] - _t3.y * w, p[2] - _t3.z * w);
    const a = i < count ? f * f * 0.55 : 0;
    col.setXYZW(i * 2, 1, 1, 1, a);
    col.setXYZW(i * 2 + 1, 1, 1, 1, a);
  }
  pos.needsUpdate = true;
  col.needsUpdate = true;
}

// ================================================================
// 테이블과 네트
// ================================================================
const metal = (color, r = 0.42, m = 0.6) => new THREE.MeshStandardMaterial({ color, roughness: r, metalness: m });

// 윗면 재질은 테이블 A·B 가 함께 씁니다. 픽셀마다 잡음을 그리는 큰 캔버스라 한 번만 만듭니다.
let tableTopMat = null;
function tableTopMaterial() {
  if (tableTopMat) return tableTopMat;
  const L = TABLE.halfL * 2;
  const W = TABLE.halfW * 2;
  // 윗면: 파란 바탕 + 2cm 흰 선(가장자리) + 3mm 가운데 선. 캔버스 가로 = x(폭), 세로 = z(길이)
  const topTex = tex(canvas(1024, 1840, (c, w, h) => {
    c.fillStyle = '#1c4a85';
    c.fillRect(0, 0, w, h);
    const img = c.getImageData(0, 0, w, h);
    const d = img.data;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const n = (fbm(x / 140, y / 140, 61, 3) - 0.5) * 9 + (hash2(x, y, 62) - 0.5) * 5;
        const k = (y * w + x) * 4;
        d[k] += n * 0.5;
        d[k + 1] += n * 0.7;
        d[k + 2] += n;
      }
    }
    c.putImageData(img, 0, 0);
    const ex = (0.02 / W) * w;
    const ey = (0.02 / L) * h;
    c.fillStyle = '#f4f6f8';
    c.fillRect(0, 0, ex, h);
    c.fillRect(w - ex, 0, ex, h);
    c.fillRect(0, 0, w, ey);
    c.fillRect(0, h - ey, w, ey);
    c.fillRect(w / 2 - 1.1, 0, 2.2, h);
    // 두 쪽 테이블이 만나는 이음매(네트 아래)
    c.fillStyle = 'rgba(8,20,48,.55)';
    c.fillRect(0, h / 2 - 1, w, 2);
  }));
  topTex.anisotropy = 16;
  tableTopMat = new THREE.MeshPhysicalMaterial({ map: topTex, roughness: 0.48, clearcoat: 0.18, clearcoatRoughness: 0.32 });
  return surface(tableTopMat, `
    float chalk = dot(grain,vec3(.10,.04,.04));
    float edge = smoothstep(.9,1.37,abs(p.y));
    diffuseColor.rgb *= 1. + chalk - .09*edge;
  `);
}

// 기하 조각 도우미: 둥근 상자·원기둥을 만들어 돌리고 옮긴 뒤 같은 재질끼리 mergeAll 로 합칩니다.
const _e = new THREE.Euler();
const _mq = new THREE.Matrix4();
function place(geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  if (rx || ry || rz) geo.applyMatrix4(_mq.makeRotationFromEuler(_e.set(rx, ry, rz)));
  return geo.translate(x, y, z);
}
// 작은 조각은 모서리 한 단(빛을 받는 모따기), 크게 보이는 조각만 rbox2 로 두 단.
export const rbox = (w, h, d, r, x, y, z, rx, ry, rz) => place(new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4)), x, y, z, rx, ry, rz);
export const rbox2 = (w, h, d, r, x, y, z, rx, ry, rz) => place(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4)), x, y, z, rx, ry, rz);
export const cyl = (r0, r1, h, seg, x, y, z, rx, ry, rz) => place(new THREE.CylinderGeometry(r0, r1, h, seg), x, y, z, rx, ry, rz);
function solid(list, mat, shadow = true) {
  const m = new THREE.Mesh(mergeAll(list), mat);
  m.castShadow = shadow;
  m.receiveShadow = true;
  return m;
}

// 다리 바퀴 하나(타이어·휠·포크·회전판). 같은 재질끼리 넣을 배열에 조각을 더합니다.
function caster(x, z, out) {
  const y = 0.05;
  out.rubber.push(cyl(0.05, 0.05, 0.03, 28, x, y, z, 0, 0, Math.PI / 2));
  out.rubber.push(place(new THREE.TorusGeometry(0.046, 0.008, 8, 28), x - 0.015, y, z, 0, Math.PI / 2, 0));
  out.rubber.push(place(new THREE.TorusGeometry(0.046, 0.008, 8, 28), x + 0.015, y, z, 0, Math.PI / 2, 0));
  out.hub.push(cyl(0.024, 0.024, 0.036, 18, x, y, z, 0, 0, Math.PI / 2));
  out.hub.push(cyl(0.006, 0.006, 0.07, 8, x, y, z, 0, 0, Math.PI / 2));
  // 포크(양옆 판) + 윗판 + 회전축
  for (const s of [-1, 1]) out.dark.push(rbox(0.006, 0.07, 0.05, 0.002, x + s * 0.026, y + 0.03, z));
  out.dark.push(rbox(0.06, 0.008, 0.06, 0.003, x, y + 0.066, z));
  out.hub.push(cyl(0.018, 0.018, 0.012, 16, x, y + 0.076, z));
}

export function makeTable() {
  const g = new THREE.Group();
  const L = TABLE.halfL * 2;
  const W = TABLE.halfW * 2;
  const T = TABLE.thick;
  const topMat = tableTopMaterial();
  const edgeMat = new THREE.MeshStandardMaterial({ color: '#173c80', roughness: 0.42 });
  const underMat = new THREE.MeshStandardMaterial({ color: '#2a2e36', roughness: 0.85 });
  // 윗판: 모서리를 5mm 둥글린 판(옆면은 짙은 파랑, 윗면은 무늬, 아랫면은 회색)
  const topGeo = new RoundedBoxGeometry(W, T, L, 3, 0.005);
  const top = new THREE.Mesh(topGeo, [edgeMat, edgeMat, topMat, underMat, edgeMat, edgeMat]);
  top.position.y = TABLE.y - T / 2;
  top.castShadow = true;
  top.receiveShadow = true;
  g.add(top);

  // 다리와 틀: 철제 각관(모서리 둥근 관), 반쪽마다 다리틀 하나, 가운데 긴 들보, 바퀴.
  const steel = metal('#2a2f37', 0.36, 0.7);
  const darkSteel = metal('#17191d', 0.48, 0.55);
  const rubber = new THREE.MeshStandardMaterial({ color: '#0d0e10', roughness: 0.92 });
  const hub = metal('#9aa2ac', 0.28, 0.9);
  const out = { steel: [], dark: [], rubber: [], hub: [] };
  const yUnder = TABLE.y - T;
  // 윗판 아래 테두리 틀(앞치마): 둥근 각관 + 모서리 이음판
  out.dark.push(rbox(W - 0.16, 0.05, 0.03, 0.008, 0, yUnder - 0.025, TABLE.halfL - 0.1));
  out.dark.push(rbox(W - 0.16, 0.05, 0.03, 0.008, 0, yUnder - 0.025, -TABLE.halfL + 0.1));
  out.dark.push(rbox(0.03, 0.05, L - 0.2, 0.008, TABLE.halfW - 0.08, yUnder - 0.025, 0));
  out.dark.push(rbox(0.03, 0.05, L - 0.2, 0.008, -TABLE.halfW + 0.08, yUnder - 0.025, 0));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    out.hub.push(rbox(0.07, 0.004, 0.07, 0.0015, sx * (TABLE.halfW - 0.1), yUnder - 0.002, sz * (TABLE.halfL - 0.12)));
    // 모서리 보호대(검은 플라스틱, 윗판 모서리를 감쌈)
    out.rubber.push(rbox(0.05, T + 0.008, 0.05, 0.006, sx * (TABLE.halfW - 0.019), TABLE.y - T / 2 - 0.004, sz * (TABLE.halfL - 0.019)).scale(1, 1, 1));
  }
  for (const sz of [-1, 1]) {
    const z = sz * 0.92;
    for (const sx of [-1, 1]) {
      // 기울어진 다리(각관) + 위아래 이음쇠 + 볼트
      const legH = yUnder - 0.12;
      out.steel.push(rbox2(0.055, legH, 0.055, 0.01, sx * 0.58, legH / 2 + 0.11, z, 0, 0, sx * 0.06));
      out.dark.push(rbox(0.075, 0.05, 0.075, 0.01, sx * 0.585 + sx * 0.03, yUnder - 0.05, z));
      for (const by of [0.16, yUnder - 0.07]) {
        out.hub.push(cyl(0.007, 0.007, 0.012, 10, sx * (0.58 - (by - 0.4) * 0.06 * sx * sx) + sx * 0.0, by, z + sz * 0.031, Math.PI / 2, 0, 0));
      }
      // 바퀴 받침(다리 아래 발판) + 바퀴 + 수평 맞추는 발
      out.dark.push(rbox(0.09, 0.025, 0.16, 0.008, sx * 0.6, 0.135, z + sz * 0.03));
      caster(sx * 0.62, z + sz * 0.07, out);
      out.rubber.push(cyl(0.028, 0.034, 0.02, 18, sx * 0.58, 0.01, z - sz * 0.05));
      out.hub.push(cyl(0.008, 0.008, 0.11, 10, sx * 0.58, 0.07, z - sz * 0.05));
    }
    // 가로대(아래·위)와 브레이크 발판
    out.steel.push(rbox2(1.2, 0.05, 0.05, 0.01, 0, 0.16, z));
    out.steel.push(rbox2(1.12, 0.04, 0.04, 0.009, 0, yUnder - 0.07, z));
    out.dark.push(rbox(0.12, 0.012, 0.06, 0.005, 0.5, 0.2, z + sz * 0.06, -sz * 0.2, 0, 0));
    out.hub.push(rbox(0.12, 0.004, 0.05, 0.002, 0.5, 0.208, z + sz * 0.06, -sz * 0.2, 0, 0));
  }
  // 가운데 긴 들보
  out.steel.push(rbox2(0.07, 0.07, 1.9, 0.012, 0, 0.36, 0));
  out.steel.push(rbox2(0.05, 0.05, 1.84, 0.01, 0, yUnder - 0.07, 0));
  // 들보와 가로대를 잇는 접이 경첩
  for (const sz of [-1, 1]) {
    out.dark.push(rbox(0.1, 0.1, 0.06, 0.012, 0, 0.36, sz * 0.92));
    out.hub.push(cyl(0.012, 0.012, 0.11, 14, 0, 0.36, sz * 0.92, 0, 0, Math.PI / 2));
  }
  g.add(solid(out.steel, steel), solid(out.dark, darkSteel), solid(out.rubber, rubber), solid(out.hub, hub));
  // 상표 판(양쪽 가로대)
  const plates = [];
  for (const sz of [-1, 1]) plates.push(place(new THREE.PlaneGeometry(0.36, 0.09), 0, 0.16, sz * 0.92 + sz * 0.026, 0, sz < 0 ? Math.PI : 0, 0));
  const plate = new THREE.Mesh(mergeAll(plates), new THREE.MeshStandardMaterial({ map: brandPlate(), roughness: 0.35, metalness: 0.4 }));
  g.add(plate);

  g.add(makeNet());
  return g;
}
function brandPlate() {
  return tex(canvas(512, 128, (g, w, h) => {
    g.fillStyle = '#101317';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#e8ecf2';
    g.font = `400 64px ${FONT_D}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('PCG  TOURNAMENT 25', w / 2, h / 2 + 4);
  }));
}

function makeNet() {
  const g = new THREE.Group();
  const span = (TABLE.halfW + TABLE.netOver) * 2;
  const tapeH = 0.015;
  const meshH = TABLE.netH - tapeH;
  // 그물: 한 칸(약 14mm)짜리 무늬를 반복합니다.
  const cell = canvas(64, 64, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.strokeStyle = 'rgba(14,22,46,1)';
    c.lineWidth = 7;
    c.beginPath();
    c.moveTo(0, 3.5);
    c.lineTo(w, 3.5);
    c.moveTo(3.5, 0);
    c.lineTo(3.5, h);
    c.stroke();
  });
  const netTex = tex(cell, true, true);
  netTex.repeat.set(span / 0.014, meshH / 0.014);
  const netMat = new THREE.MeshStandardMaterial({ map: netTex, transparent: true, alphaTest: 0.04, side: THREE.DoubleSide, roughness: 0.9, depthWrite: true });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(span, meshH), netMat);
  mesh.position.y = TABLE.y + meshH / 2;
  mesh.castShadow = true;
  g.add(mesh);
  // 흰 윗줄 테이프(둥근 단면), 아래 줄, 양끝 세로 줄: 한 덩어리
  const tapeMat = new THREE.MeshStandardMaterial({ color: '#f3f3ef', roughness: 0.55 });
  const tapes = [rbox(span, tapeH, 0.005, 0.002, 0, TABLE.y + TABLE.netH - tapeH / 2, 0)];
  for (const s of [-1, 1]) tapes.push(cyl(0.0016, 0.0016, TABLE.netH, 6, s * (span / 2 - 0.002), TABLE.y + TABLE.netH / 2, 0));
  const tape = solid(tapes, tapeMat);
  g.add(tape);
  const cordMat = new THREE.MeshStandardMaterial({ color: '#0e1630', roughness: 0.8 });
  const bottom = new THREE.Mesh(cyl(0.0018, 0.0018, span, 6, 0, TABLE.y + 0.003, 0, 0, 0, Math.PI / 2), cordMat);
  g.add(bottom);
  // 지주와 죔쇠: 쇠 몸통(지주·팔·턱·등판), 파란 손잡이와 머리, 밝은 나사. 재질별로 합칩니다.
  const postMat = metal('#1a1d22', 0.32, 0.75);
  const accent = new THREE.MeshPhysicalMaterial({ color: '#2d5fc4', roughness: 0.3, metalness: 0.1, clearcoat: 0.6, clearcoatRoughness: 0.25 });
  const bright = metal('#a9b1bb', 0.25, 0.95);
  const P = [];
  const A = [];
  const B = [];
  for (const s of [-1, 1]) {
    const x = (s * span) / 2;
    P.push(cyl(0.0055, 0.0065, TABLE.netH + 0.012, 16, x + s * 0.004, TABLE.y + (TABLE.netH + 0.012) / 2, 0));
    // 그물 끈을 거는 지주 위 고리와 머리
    A.push(place(new THREE.SphereGeometry(0.0095, 16, 12), x + s * 0.004, TABLE.y + TABLE.netH + 0.014, 0));
    B.push(place(new THREE.TorusGeometry(0.007, 0.0016, 6, 14), x + s * 0.004, TABLE.y + TABLE.netH - 0.006, 0, Math.PI / 2, 0, 0));
    // 테이블 가장자리를 위아래로 무는 죔쇠
    const armLen = span / 2 - TABLE.halfW + 0.035;
    P.push(rbox(armLen, 0.012, 0.03, 0.004, s * (TABLE.halfW - 0.035 + armLen / 2), TABLE.y + 0.006, 0));
    P.push(rbox(0.075, 0.012, 0.034, 0.004, s * (TABLE.halfW - 0.02), TABLE.y - TABLE.thick - 0.006, 0));
    P.push(rbox(0.012, TABLE.thick + 0.024, 0.032, 0.004, s * (TABLE.halfW + 0.012), TABLE.y - TABLE.thick / 2, 0));
    // 아래 죔 손잡이(골 파인 원기둥 + 나사)
    A.push(cyl(0.015, 0.015, 0.016, 20, s * (TABLE.halfW - 0.03), TABLE.y - TABLE.thick - 0.024, 0));
    for (let i = 0; i < 8; i++) {
      const an = (i / 8) * Math.PI * 2;
      A.push(rbox(0.004, 0.016, 0.004, 0.0015, s * (TABLE.halfW - 0.03) + Math.cos(an) * 0.0152, TABLE.y - TABLE.thick - 0.024, Math.sin(an) * 0.0152));
    }
    B.push(cyl(0.003, 0.003, 0.03, 8, s * (TABLE.halfW - 0.03), TABLE.y - TABLE.thick - 0.012, 0));
    // 윗팔 볼트 두 개
    for (const dz of [-0.008, 0.008]) B.push(cyl(0.003, 0.003, 0.002, 10, s * (TABLE.halfW + 0.01), TABLE.y + 0.0125, dz));
  }
  g.add(solid(P, postMat), solid(A, accent), solid(B, bright, false));
  return g;
}

// ================================================================
// 넘김식 점수판(심판석 위). 양면이라 양쪽 선수가 각자 자기 점수를 왼쪽에서 봅니다.
// ================================================================
const digitCache = new Map();
function digitTex(n) {
  if (digitCache.has(n)) return digitCache.get(n);
  const c = canvas(256, 320, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#1b2a52');
    gr.addColorStop(0.5, '#111c3a');
    gr.addColorStop(1, '#0c1530');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#f7f6f0';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `400 ${n >= 10 ? 210 : 250}px ${FONT_D}`;
    g.fillText(String(n), w / 2, h / 2 + 14);
    // 위아래 반쪽이 갈라지는 틈
    g.fillStyle = 'rgba(0,0,0,.65)';
    g.fillRect(0, h / 2 - 3, w, 6);
    g.fillStyle = 'rgba(255,255,255,.08)';
    g.fillRect(0, h / 2 + 3, w, 2);
  });
  const top = tex(c);
  top.repeat.set(1, 0.5);
  top.offset.set(0, 0.5);
  const bot = tex(c);
  bot.repeat.set(1, 0.5);
  bot.offset.set(0, 0);
  const r = { top, bot };
  digitCache.set(n, r);
  return r;
}
function labelTex(name, color) {
  return tex(canvas(256, 56, (g, w, h) => {
    g.fillStyle = color;
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#0b0f17';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `400 40px ${FONT_D}`;
    g.fillText(name, w / 2, h / 2 + 2);
  }));
}
function flipCard(w, h) {
  const g = new THREE.Group();
  const halfGeo = new THREE.PlaneGeometry(w, h / 2);
  const mk = () => new THREE.MeshStandardMaterial({ roughness: 0.42, emissive: '#ffffff', emissiveIntensity: 0.22 });
  const top = new THREE.Mesh(halfGeo, mk());
  top.position.y = h / 4;
  const bot = new THREE.Mesh(halfGeo, mk());
  bot.position.y = -h / 4;
  const leaf = new THREE.Group();
  const front = new THREE.Mesh(halfGeo, mk());
  front.position.set(0, h / 4, 0.002);
  const backGeo = halfGeo.clone().rotateX(Math.PI).translate(0, h / 4, -0.002);
  const backM = new THREE.Mesh(backGeo, mk());
  leaf.add(front, backM);
  leaf.visible = false;
  g.add(top, bot, leaf);
  let value = null;
  let flip = null;
  function show(n) {
    const d = digitTex(n);
    top.material.map = d.top;
    top.material.emissiveMap = d.top;
    bot.material.map = d.bot;
    bot.material.emissiveMap = d.bot;
    top.material.needsUpdate = true;
    bot.material.needsUpdate = true;
  }
  return {
    group: g,
    set(n, animate) {
      if (n === value) return;
      const old = value;
      value = n;
      if (!animate || old == null) {
        show(n);
        leaf.visible = false;
        flip = null;
        return;
      }
      const o = digitTex(old);
      const d = digitTex(n);
      top.material.map = d.top;
      top.material.emissiveMap = d.top;
      top.material.needsUpdate = true;
      front.material.map = o.top;
      front.material.emissiveMap = o.top;
      backM.material.map = d.bot;
      backM.material.emissiveMap = d.bot;
      front.material.needsUpdate = true;
      backM.material.needsUpdate = true;
      leaf.rotation.x = 0;
      leaf.visible = true;
      flip = { t: 0, n };
    },
    update(dt) {
      if (!flip) return;
      flip.t += dt / 0.36;
      const t = Math.min(1, flip.t);
      leaf.rotation.x = Math.PI * t * t; // 떨어지듯 빨라짐
      if (t >= 1) {
        show(flip.n);
        leaf.visible = false;
        flip = null;
      }
    }
  };
}
export function makeScoreboard() {
  const g = new THREE.Group();
  // 심판석 탁자: 둥근 모서리 상판, 앞뒤 인쇄 가림판(둥근 틀), 쇠 다리와 발
  const wood = new THREE.MeshStandardMaterial({ color: '#1d2433', roughness: 0.5 });
  const legM = metal('#3a404a', 0.35, 0.75);
  const deskTop = solid([rbox2(0.64, 0.035, 0.48, 0.012, 0, 0.72, 0)], wood);
  g.add(deskTop);
  const skirtMat = new THREE.MeshStandardMaterial({ map: skirtTex(), roughness: 0.5 });
  const skirtFaces = [];
  const frame = [];
  const legs = [];
  for (const s of [-1, 1]) {
    skirtFaces.push(place(new THREE.PlaneGeometry(0.58, 0.3), 0, 0.54, s * 0.232, 0, s < 0 ? Math.PI : 0, 0));
    frame.push(rbox(0.62, 0.34, 0.016, 0.006, 0, 0.54, s * 0.222));
    for (const t of [-1, 1]) {
      legs.push(cyl(0.015, 0.015, 0.7, 12, t * 0.28, 0.35, s * 0.2));
      legs.push(cyl(0.02, 0.022, 0.014, 12, t * 0.28, 0.007, s * 0.2));
    }
  }
  legs.push(cyl(0.01, 0.01, 0.56, 8, 0, 0.12, 0.2, 0, 0, Math.PI / 2), cyl(0.01, 0.01, 0.56, 8, 0, 0.12, -0.2, 0, 0, Math.PI / 2));
  g.add(new THREE.Mesh(mergeAll(skirtFaces), skirtMat), solid(frame, wood), solid(legs, legM));
  // 심판 의자(탁자 바깥 −x 쪽, 테이블을 봄). 좌판 윗면 0.5m 는 심판 키트 자세의 앉은 높이와 맞춥니다.
  const chairShell = new THREE.MeshStandardMaterial({ color: '#273a6e', roughness: 0.55 });
  const cx = -0.58;
  g.add(solid([
    rbox2(0.44, 0.05, 0.44, 0.02, cx, 0.475, 0),
    rbox2(0.045, 0.42, 0.42, 0.02, cx - 0.24, 0.76, 0, 0, 0, 0.12),
    rbox(0.03, 0.03, 0.4, 0.01, cx - 0.27, 0.99, 0, 0, 0, 0.12)
  ], chairShell));
  const chairLegs = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) chairLegs.push(cyl(0.013, 0.013, 0.46, 10, cx + sx * 0.18, 0.225, sz * 0.18, sz * 0.05, 0, -sx * 0.05));
  chairLegs.push(place(new THREE.TorusGeometry(0.19, 0.008, 6, 24), cx, 0.18, 0, Math.PI / 2, 0, 0));
  g.add(solid(chairLegs, legM));
  // 탁자 위 기록지(집게판)와 펜
  const sheet = new THREE.Mesh(place(new THREE.PlaneGeometry(0.16, 0.22), -0.2, 0.7385, 0.12, -Math.PI / 2, 0, 0.1), new THREE.MeshStandardMaterial({ map: sheetTex(), roughness: 0.8 }));
  g.add(sheet);
  g.add(solid([rbox(0.17, 0.004, 0.235, 0.002, -0.2, 0.737, 0.12, 0, 0.1, 0), rbox(0.05, 0.008, 0.02, 0.003, -0.2, 0.741, 0.015, 0, 0.1, 0)], metal('#59606a', 0.3, 0.8), false));
  g.add(solid([cyl(0.004, 0.004, 0.14, 8, -0.08, 0.742, 0.13, Math.PI / 2, 0.4, 0)], new THREE.MeshStandardMaterial({ color: '#c33', roughness: 0.4 }), false));
  // 점수판 몸통(둥근 틀), 받침과 목, 위쪽 넘김 고리. 재질별로 합칩니다.
  const bodyMat = new THREE.MeshStandardMaterial({ color: '#0d1426', roughness: 0.42, metalness: 0.25 });
  g.add(solid([rbox2(0.52, 0.38, 0.06, 0.012, 0, 0.96, 0), rbox2(0.56, 0.03, 0.2, 0.01, 0, 0.752, 0), rbox(0.06, 0.06, 0.06, 0.01, 0, 0.78, 0)], bodyMat));
  const rings = [];
  for (let i = 0; i < 6; i++) rings.push(place(new THREE.TorusGeometry(0.012, 0.0025, 8, 16), -0.2 + i * 0.08, 1.15, 0, 0, Math.PI / 2, 0));
  rings.push(cyl(0.003, 0.003, 0.46, 8, 0, 1.15, 0, 0, 0, Math.PI / 2));
  g.add(solid(rings, metal('#c9ced6', 0.25, 0.95), false));
  const faces = [];
  for (const s of [-1, 1]) {
    const face = new THREE.Group();
    face.position.set(0, 0.95, s * 0.031);
    if (s < 0) face.rotation.y = Math.PI;
    const cards = [];
    const labels = [];
    for (const x of [-0.12, 0.12]) {
      const card = flipCard(0.2, 0.26);
      card.group.position.set(x, -0.01, 0.002);
      face.add(card.group);
      cards.push(card);
      const lab = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.044), new THREE.MeshStandardMaterial({ roughness: 0.5, emissive: '#ffffff', emissiveIntensity: 0.25 }));
      lab.position.set(x, 0.155, 0.003);
      face.add(lab);
      labels.push(lab);
    }
    g.add(face);
    faces.push({ cards, labels });
  }
  // faces[0] 은 −z(0번 자리 선수 쪽), faces[1] 은 +z(1번 자리 선수 쪽)
  let names = null;
  return {
    group: g,
    setNames(n0, c0, n1, c1) {
      const key = `${n0}${c0}${n1}${c1}`;
      if (names === key) return;
      names = key;
      const t0 = labelTex(n0, c0);
      const t1 = labelTex(n1, c1);
      const put = (m, t) => {
        if (m.material.map) m.material.map.dispose();
        m.material.map = t;
        m.material.emissiveMap = t;
        m.material.needsUpdate = true;
      };
      put(faces[0].labels[0], t0);
      put(faces[0].labels[1], t1);
      put(faces[1].labels[0], t1);
      put(faces[1].labels[1], t0);
    },
    setScore(s0, s1, animate) {
      faces[0].cards[0].set(s0, animate);
      faces[0].cards[1].set(s1, animate);
      faces[1].cards[0].set(s1, animate);
      faces[1].cards[1].set(s0, animate);
    },
    update(dt) {
      for (const f of faces) for (const c of f.cards) c.update(dt);
    }
  };
}
function sheetTex() {
  return tex(canvas(160, 220, (g, w, h) => {
    g.fillStyle = '#f4f3ee';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#1a2a5a';
    g.fillRect(0, 0, w, 22);
    g.strokeStyle = 'rgba(30,40,70,.45)';
    g.lineWidth = 1;
    for (let y = 34; y < h - 8; y += 12) {
      g.beginPath();
      g.moveTo(8, y);
      g.lineTo(w - 8, y);
      g.stroke();
    }
    for (const x of [44, 84, 122]) {
      g.beginPath();
      g.moveTo(x, 28);
      g.lineTo(x, h - 8);
      g.stroke();
    }
    g.fillStyle = 'rgba(20,20,60,.7)';
    for (let i = 0; i < 6; i++) g.fillRect(52 + (i % 2) * 40, 38 + i * 12, 14, 5);
  }));
}
function skirtTex() {
  return tex(canvas(512, 256, (g, w, h) => {
    g.fillStyle = '#13204a';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffffff';
    g.font = `400 70px ${FONT_D}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('UMPIRE', w / 2, h / 2);
    stripes(g, w, h - 18, 10);
  }));
}
const PLAYER_COLORS = ['#ff5a5f', '#3ab4ff', '#ffc93c', '#5ee07a'];
function stripes(g, w, y, hgt) {
  const sw = w / 4;
  PLAYER_COLORS.forEach((c, i) => {
    g.fillStyle = c;
    g.fillRect(i * sw, y, sw, hgt);
  });
}

// ================================================================
// 경기장: 바닥, 코트, 펜스, 관중석, LED 띠, 천장 조명틀
// ================================================================
export function makeArena(tableXs) {
  const g = new THREE.Group();
  const cx = (tableXs[0] + tableXs[tableXs.length - 1]) / 2;
  const courtW = 5.9;
  const courtL = 12;
  // 홀 바닥(코트 바깥): 어두운 회청색
  const hallTex = tex(pixels(512, 512, (x, y, c) => {
    const n = fbm(x / 60, y / 60, 71, 4, 512 / 60, 512 / 60);
    const v = 26 + n * 18 + (hash2(x, y, 72) - 0.5) * 6;
    c[0] = v;
    c[1] = v + 3;
    c[2] = v + 9;
    c[3] = 255;
  }), true, true);
  hallTex.repeat.set(14, 10);
  const hall = new THREE.Mesh(new THREE.PlaneGeometry(70, 52), new THREE.MeshStandardMaterial({ map: hallTex, roughness: 0.75 }));
  hall.rotation.x = -Math.PI / 2;
  hall.position.set(cx, 0, 0);
  hall.receiveShadow = true;
  g.add(hall);
  // 코트: 적갈색 스포츠 바닥(고운 알갱이 무늬, 은은한 광택)
  const courtTex = tex(pixels(512, 512, (x, y, c) => {
    const n = fbm(x / 70, y / 70, 81, 4, 512 / 70, 512 / 70);
    const fleck = hash2(x, y, 82);
    let r = 112 + (n - 0.5) * 16;
    let gg = 38 + (n - 0.5) * 7;
    let b = 31 + (n - 0.5) * 5;
    if (fleck > 0.985) {
      r += 30;
      gg += 18;
      b += 14;
    } else if (fleck < 0.015) {
      r -= 30;
      gg -= 12;
      b -= 10;
    }
    c[0] = r;
    c[1] = gg;
    c[2] = b;
    c[3] = 255;
  }), true, true);
  courtTex.repeat.set(4, 8);
  const courtMat = new THREE.MeshPhysicalMaterial({ map: courtTex, roughness: .66, clearcoat: .24, clearcoatRoughness: .41 });
  surface(courtMat, `
    float scuff = dot(grain, vec3(.23,.11,.04)) + dot(weather, vec3(.12,.06,.06));
    float spill = smoothstep(1.6,5.8,abs(p.y));
    float seam = smoothstep(.486,.5,abs(fract(p.x/1.5)-.5));
    diffuseColor.rgb *= 1. + scuff - .19*spill - seam*.051;
  `);
  for (const tx of tableXs) {
    const court = new THREE.Mesh(new THREE.PlaneGeometry(courtW, courtL), courtMat);
    court.rotation.x = -Math.PI / 2;
    court.position.set(tx, 0.002, 0);
    court.receiveShadow = true;
    g.add(court);
  }
  // 펜스: 남색 낮은 칸막이에 글자 인쇄
  const fenceTexA = fenceTex('PHONE CONTROLLER GAMES');
  const fenceTexB = fenceTex(tr('TABLE TENNIS · 탁구'));
  const fenceMats = [fenceTexA, fenceTexB].map((t) => new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 }));
  const edgeM = new THREE.MeshStandardMaterial({ color: '#0e1838', roughness: 0.45, metalness: 0.2 });
  const footM = metal('#2a2e35', 0.42, 0.65);
  // 칸막이 하나 = 둥근 틀(재질 하나) + 앞뒤 인쇄면(글자 두 종류) + 받침발·윗테. 재질별로 모아 합칩니다.
  const frameGeo = new RoundedBoxGeometry(1.98, 0.7, 0.025, 2, 0.009);
  const faceGeo = new THREE.PlaneGeometry(1.92, 0.64);
  const fence = { frame: [], face: [[], []], foot: [] };
  const fm = new THREE.Matrix4();
  const fq = new THREE.Quaternion();
  const put = (list, geo, x, z, rotY, lx = 0, ly = 0, lz = 0, flip = false) => {
    const c = geo.clone();
    if (flip) c.rotateY(Math.PI);
    c.translate(lx, ly, lz);
    fq.setFromAxisAngle(V(0, 1, 0), rotY);
    list.push(c.applyMatrix4(fm.compose(V(x, 0, z), fq, V(1, 1, 1))));
  };
  const footGeo = mergeAll([rbox(0.05, 0.03, 0.36, 0.01, 0, 0.015, 0), rbox(0.04, 0.12, 0.03, 0.008, 0, 0.07, 0.02), cyl(0.012, 0.012, 0.004, 10, 0, 0.032, 0.15), cyl(0.012, 0.012, 0.004, 10, 0, 0.032, -0.15)]);
  const capGeo = rbox(1.98, 0.012, 0.034, 0.005, 0, 0, 0);
  let k = 0;
  const placed = new Set();
  const panel = (x, z, rotY) => {
    const key = `${x.toFixed(2)},${z.toFixed(2)}`;
    if (placed.has(key)) return;
    placed.add(key);
    const fi = k++ % 2;
    put(fence.frame, frameGeo, x, z, rotY, 0, 0.37, 0);
    put(fence.face[fi], faceGeo, x, z, rotY, 0, 0.37, 0.0131);
    put(fence.face[fi], faceGeo, x, z, rotY, 0, 0.37, -0.0131, true);
    put(fence.foot, capGeo, x, z, rotY, 0, 0.726, 0);
    for (const sx of [-0.75, 0.75]) put(fence.foot, footGeo, x, z, rotY, sx, 0, 0);
  };
  for (const tx of tableXs) {
    for (let i = 0; i < 3; i++) {
      const x = tx - 2 + i * 2;
      panel(x, courtL / 2, 0);
      panel(x, -courtL / 2, Math.PI);
    }
    for (let i = 0; i < 6; i++) {
      const z = -5 + i * 2;
      panel(tx - courtW / 2 - 0.05, z, -Math.PI / 2);
      panel(tx + courtW / 2 + 0.05, z, Math.PI / 2);
    }
  }
  g.add(solid(fence.frame, edgeM), solid(fence.face[0], fenceMats[0], false), solid(fence.face[1], fenceMats[1], false), solid(fence.foot, footM));
  // 관중석: 계단식 단 + 의자 + 사람 실루엣(인스턴스)
  const standMat = new THREE.MeshStandardMaterial({ color: '#141a26', roughness: 0.9 });
  const seats = [];
  const xMin = tableXs[0] - 9;
  const xMax = tableXs[tableXs.length - 1] + 9;
  const tiers = 8;
  const standGeo = [];
  const nosing = [];
  // 통로(의자 없는 세로 길): 관중석을 몇 덩어리로 나눕니다
  const aisles = [xMin + 5.2, (xMin + xMax) / 2, xMax - 5.2];
  const rails = new Structure();
  for (const side of [-1, 1]) for (const x of aisles) {
    for (let i = 0; i < tiers; ++i) {
      const z = side * (8.9 + i * .85);
      const y = .45 + i * .42;
      rails.lamp(0xffcb82, x, y - .09, z - side * .44, .31, .034, .03);
      if (i % 2 === 0) rails.pole(0x8f9eac, x, y + .47, z, .022, .94);
      rails.beam(0xb8c8d7, x, y + .94, z, .044, .055, .96, 0, -side * Math.atan(.42 / .85));
    }
  }
  rails.build(g, 'Aisle lighting');
  const inAisle = (x) => aisles.some((ax) => Math.abs(x - ax) < 0.5);
  for (const sz of [-1, 1]) {
    for (let i = 0; i < tiers; i++) {
      const z = sz * (8.9 + i * 0.85);
      const h = 0.45 + i * 0.42;
      standGeo.push(new THREE.BoxGeometry(xMax - xMin, h, 0.86).translate((xMin + xMax) / 2, h / 2, z));
      // 단 앞 모서리 논슬립 띠(밝은 알루미늄) + 통로 계단 표시
      nosing.push(rbox(xMax - xMin, 0.022, 0.05, 0.008, (xMin + xMax) / 2, h + 0.001, z - sz * 0.41));
      for (const ax of aisles) nosing.push(rbox(0.9, 0.006, 0.8, 0.003, ax, h + 0.004, z));
      for (let x = xMin + 0.4; x < xMax - 0.3; x += 0.56) if (!inAisle(x)) seats.push({ x: x + (hash2(i, Math.round(x * 10), 5) - 0.5) * 0.04, y: h, z: z + sz * 0.1, rot: sz > 0 ? 0 : Math.PI, row: i, stand: sz > 0 ? 'N' : 'S', front: i === 0 && tableXs.some((tx) => Math.abs(x - tx) < 2.5) });
    }
  }
  for (const sx of [-1, 1]) {
    const x0 = sx < 0 ? xMin - 0.2 : xMax + 0.2;
    for (let i = 0; i < tiers - 2; i++) {
      const x = x0 + sx * i * 0.85;
      const h = 0.45 + i * 0.42;
      standGeo.push(new THREE.BoxGeometry(0.86, h, 16.6).translate(x, h / 2, 0));
      nosing.push(rbox(0.05, 0.022, 16.6, 0.008, x - sx * 0.41, h + 0.001, 0));
      for (let z = -7.6; z < 7.7; z += 0.56) seats.push({ x: x + sx * 0.1, y: h, z, rot: sx > 0 ? Math.PI / 2 : -Math.PI / 2, row: i, stand: sx > 0 ? 'E' : 'W' });
    }
  }
  // 수건 상자: 테이블마다 두 끝 쪽 펜스 앞(선수가 점수 사이에 땀을 닦는 상자). 몸통 + 위에 걸친 수건.
  const boxGeo = [];
  const towelGeo = [];
  for (const tx of tableXs) {
    for (const sz of [-1, 1]) {
      const bx = tx + 2.35;
      const bz = sz * 4.6;
      boxGeo.push(rbox2(0.42, 0.62, 0.32, 0.02, bx, 0.31, bz, 0, sz < 0 ? Math.PI : 0, 0));
      towelGeo.push(rbox2(0.36, 0.035, 0.28, 0.012, bx + 0.01, 0.633, bz, 0, 0.08, 0));
      towelGeo.push(rbox(0.34, 0.2, 0.025, 0.01, bx + 0.01, 0.54, bz - sz * 0.165, -sz * 0.08, 0, 0));
    }
  }
  g.add(solid(boxGeo, new THREE.MeshStandardMaterial({ map: towelBoxTex(), roughness: 0.45 })), solid(towelGeo, new THREE.MeshStandardMaterial({ map: towelTex(), roughness: 0.95 })));
  const stands = new THREE.Mesh(mergeAll(standGeo), standMat);
  stands.receiveShadow = true;
  g.add(stands, solid(nosing, metal('#8a929c', 0.35, 0.8), false));
  // 의자: 경기장 좌석(둥근 좌판 + 살짝 누운 등판 + 받침 쇠). 좌판 윗면 0.445m 는 사람 키트의 앉은 높이에 맞춥니다.
  // 가까이 보이는 앞 두 줄만 모서리를 둥글리고, 뒷줄은 같은 꼴의 낮은 다각형으로 그립니다.
  const shellHi = mergeAll([
    rbox(0.44, 0.05, 0.42, 0.02, 0, 0.42, -0.05),
    rbox(0.44, 0.4, 0.045, 0.02, 0, 0.68, 0.19, -0.16, 0, 0),
    cyl(0.014, 0.014, 0.4, 8, 0, 0.885, 0.23, 0, 0, Math.PI / 2)
  ]);
  const shellLo = mergeAll([new THREE.BoxGeometry(0.44, 0.05, 0.42).translate(0, 0.42, -0.05), place(new THREE.BoxGeometry(0.44, 0.4, 0.045), 0, 0.68, 0.19, -0.16, 0, 0)]);
  const bracketHi = mergeAll([
    cyl(0.022, 0.026, 0.4, 8, 0, 0.2, 0.08),
    rbox(0.2, 0.012, 0.16, 0.005, 0, 0.006, 0.08),
    rbox(0.06, 0.03, 0.36, 0.01, 0, 0.385, 0.0)
  ]);
  const bracketLo = cyl(0.024, 0.024, 0.4, 5, 0, 0.2, 0.08);
  const near = seats.filter((s) => s.row < 1);
  const far = seats.filter((s) => s.row >= 1);
  const shellMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.45, metalness: 0.05 });
  const bracketMat = metal('#30343b', 0.45, 0.7);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const seatCols = ['#1f3274', '#243a86', '#7a1f2c'].map((c) => new THREE.Color(c));
  for (const [list, sg, bg] of [[near, shellHi, bracketHi], [far, shellLo, bracketLo]]) {
    const shellMesh = new THREE.InstancedMesh(sg, shellMat, list.length);
    const bracketMesh = new THREE.InstancedMesh(bg, bracketMat, list.length);
    list.forEach((s, i) => {
      q.setFromAxisAngle(V(0, 1, 0), s.rot);
      m4.compose(V(s.x, s.y, s.z), q, one);
      shellMesh.setMatrixAt(i, m4);
      bracketMesh.setMatrixAt(i, m4);
      shellMesh.setColorAt(i, seatCols[Math.abs(Math.round(s.x * 3 + s.z)) % 7 === 0 ? 2 : Math.abs(s.row + Math.round(s.x * 1.8)) % 2]);
    });
    shellMesh.receiveShadow = true;
    g.add(shellMesh, bracketMesh);
  }
  // 사람: 의자마다 68% 가 앉습니다. 모양은 scene.js 가 사람 키트(관중·앞줄)로 만듭니다.
  // 사람 앞(+Z)은 의자 앞(의자 rot 0 이면 −z)을 봅니다.
  // 옆 관중석(화면 옆쪽, 거의 안 보임)은 덜 채웁니다.
  const people = seats.filter((s, i) => hash2(i, 3, 9) < (s.stand === 'E' || s.stand === 'W' ? 0.5 : 0.68) || (s.front && hash2(i, 4, 2) < 0.85)).map((s) => ({ x: s.x, y: s.y, z: s.z, yaw: s.rot + Math.PI, front: !!s.front, stand: s.stand, seatH: 0.445 }));
  const crowdUpdate = () => {};
  // 관중석 앞 LED 띠(빛나는 광고판)
  const ledTex = tex(canvas(2048, 128, (c, w, h) => {
    c.fillStyle = '#05070c';
    c.fillRect(0, 0, w, h);
    const items = [['PHONE CONTROLLER GAMES', '#ffffff'], ['TABLE TENNIS', '#3ab4ff'], [tr('탁구 · 1~4인'), '#ffc93c'], ['SLOW · TIMING · SPIN', '#ff5a5f'], ['PCG ARENA', '#5ee07a']];
    c.textBaseline = 'middle';
    let x = 30;
    let i = 0;
    while (x < w) {
      const [t, col] = items[i++ % items.length];
      c.font = `400 76px ${FONT_D}`;
      c.fillStyle = col;
      c.fillText(t, x, h / 2 + 4);
      x += c.measureText(t).width + 70;
      c.fillStyle = 'rgba(255,255,255,.4)';
      c.fillRect(x - 42, h / 2 - 6, 12, 12);
    }
    // LED 점 격자
    c.fillStyle = 'rgba(0,0,0,.35)';
    for (let y = 0; y < h; y += 4) c.fillRect(0, y, w, 1);
    for (let xx = 0; xx < w; xx += 4) c.fillRect(xx, 0, 1, h);
  }), true, true);
  const ledMat = new THREE.MeshStandardMaterial({ color: '#000000', emissive: '#ffffff', emissiveMap: ledTex, emissiveIntensity: 1.35, roughness: 0.4 });
  for (const sz of [-1, 1]) {
    const len = xMax - xMin;
    const t = ledTex.clone();
    t.repeat.set(len / 9, 1);
    const mat = ledMat.clone();
    mat.emissiveMap = t;
    const led = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.62), mat);
    led.position.set((xMin + xMax) / 2, 0.36, sz * 8.44);
    led.rotation.y = sz > 0 ? Math.PI : 0;
    g.add(led);
  }
  // 벽과 천장
  const wallMat = new THREE.MeshStandardMaterial({ color: '#0a0f1a', roughness: 1, side: THREE.BackSide });
  // 상자 바닥 면이 홀 바닥(y = 0)과 겹치면 바닥을 덮고 깜박이므로(z-fighting) 바닥 아래로 20cm 내립니다.
  const walls = new THREE.Mesh(new THREE.BoxGeometry(72, 20.2, 54), wallMat);
  walls.position.set(cx, 9.9, 0);
  g.add(walls);
  // 위쪽 벽에 걸린 대형 현수막
  const banTex = bannerTex();
  const banMat = new THREE.MeshStandardMaterial({ map: banTex, roughness: 0.8, emissive: '#ffffff', emissiveMap: banTex, emissiveIntensity: 0.25 });
  for (const sz of [-1, 1]) {
    const ban = new THREE.Mesh(new THREE.PlaneGeometry(14, 2.6), banMat);
    ban.position.set(cx, 8.6, sz * 26.8);
    ban.rotation.y = sz > 0 ? Math.PI : 0;
    g.add(ban);
  }
  // 천장 조명틀: 삼각 트러스(세 가닥 관 + 지그재그 살) 와 등기구(갓·요크·렌즈). 재질별로 합칩니다.
  const trussM = metal('#1b1f26', 0.5, 0.6);
  const lensM = new THREE.MeshStandardMaterial({ color: '#000', emissive: '#fff6e8', emissiveIntensity: 3 });
  const truss = [];
  const lenses = [];
  const TL = 4.4;
  const tri = [[0, 0.17, 0], [0, 0, -0.15], [0, 0, 0.15]];
  for (const tx of tableXs) {
    for (const sz of [-1, 1]) {
      const y0 = 7.5;
      const z0 = sz * 1.1;
      for (const [, dy, dz] of tri) truss.push(cyl(0.022, 0.022, TL, 8, tx, y0 + dy, z0 + dz, 0, 0, Math.PI / 2));
      const n = 14;
      for (let i = 0; i < n; i++) {
        const xa = tx - TL / 2 + (i * TL) / n;
        const xb = xa + TL / n;
        for (let e = 0; e < 3; e++) {
          const p0 = tri[e];
          const p1 = tri[(e + 1) % 3];
          const A = V(i % 2 ? xb : xa, y0 + p0[1], z0 + p0[2]);
          const B = V(i % 2 ? xa : xb, y0 + p1[1], z0 + p1[2]);
          const d = B.clone().sub(A);
          const c = new THREE.CylinderGeometry(0.009, 0.009, d.length(), 5);
          c.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.clone().normalize()));
          c.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
          truss.push(c);
        }
      }
      for (const sx of [-1, 1]) {
        const lx = tx + sx * 0.9;
        truss.push(cyl(0.2, 0.26, 0.42, 20, lx, 7.2, z0), cyl(0.205, 0.205, 0.05, 20, lx, 7.42, z0));
        truss.push(rbox(0.5, 0.02, 0.03, 0.008, lx, 7.48, z0), rbox(0.02, 0.32, 0.03, 0.008, lx - 0.25, 7.32, z0), rbox(0.02, 0.32, 0.03, 0.008, lx + 0.25, 7.32, z0));
        truss.push(place(new THREE.TorusGeometry(0.26, 0.012, 6, 24), lx, 6.99, z0, Math.PI / 2, 0, 0));
        lenses.push(place(new THREE.CircleGeometry(0.22, 24), lx, 6.985, z0, Math.PI / 2, 0, 0));
      }
    }
    // 빛기둥(아주 옅은 가산 원뿔)
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 3.2, 6.6, 40, 1, true), new THREE.MeshBasicMaterial({
      map: shaftTex(), transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, color: '#fff3dd'
    }));
    shaft.position.set(tx, 3.95, 0);
    g.add(shaft);
  }
  g.add(solid(truss, trussM, false), new THREE.Mesh(mergeAll(lenses), lensM));
  // 천장의 작은 조명 점들
  const dotGeo = new THREE.CircleGeometry(0.16, 12);
  const dotMat = new THREE.MeshStandardMaterial({ color: '#000', emissive: '#cfe0ff', emissiveIntensity: 1.6 });
  const dots = new THREE.InstancedMesh(dotGeo, dotMat, 60);
  let di = 0;
  for (let i = 0; i < 10; i++) {
    for (let j = 0; j < 6; j++) {
      q.setFromAxisAngle(V(1, 0, 0), Math.PI / 2);
      m4.compose(V(cx - 27 + i * 6, 15.5, -20 + j * 8), q, one);
      dots.setMatrixAt(di++, m4);
    }
  }
  g.add(dots);
  return { group: g, update: crowdUpdate, courtW, courtL, people };
}
function towelBoxTex() {
  return tex(canvas(256, 256, (g, w, h) => {
    g.fillStyle = '#13204a';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffffff';
    g.font = `400 64px ${FONT_D}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('PCG', w / 2, h / 2 - 8);
    g.font = `400 22px ${FONT_D}`;
    g.fillText('TOWEL', w / 2, h / 2 + 40);
    stripes(g, w, h - 26, 10);
  }));
}
function towelTex() {
  const t = tex(pixels(128, 128, (x, y, c) => {
    const v = 236 + (hash2(x >> 1, y, 91) - 0.5) * 22 - ((x + y) % 4 === 0 ? 8 : 0);
    c[0] = v;
    c[1] = v;
    c[2] = v - 4;
    c[3] = 255;
  }), true, true);
  t.repeat.set(3, 3);
  return t;
}
function fenceTex(text) {
  return tex(canvas(1024, 362, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#1a2a5e');
    gr.addColorStop(1, '#101b42');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffffff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    let size = 120;
    g.font = `400 ${size}px ${FONT_D}`;
    while (g.measureText(text).width > w * 0.86 && size > 40) {
      size -= 4;
      g.font = `400 ${size}px ${FONT_D}`;
    }
    g.fillText(text, w / 2, h / 2 + 6);
    stripes(g, w, h - 22, 12);
    g.fillStyle = 'rgba(255,255,255,.12)';
    g.fillRect(0, 10, w, 3);
  }));
}
function bannerTex() {
  return tex(canvas(1400, 260, (g, w, h) => {
    g.fillStyle = '#0f1b40';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffffff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `400 150px ${FONT_D}`;
    g.fillText('PCG TABLE TENNIS OPEN', w / 2, h / 2 + 8);
    stripes(g, w, h - 20, 12);
  }));
}
let _shaft = null;
function shaftTex() {
  if (_shaft) return _shaft;
  _shaft = tex(canvas(16, 256, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, 'rgba(255,255,255,0.9)');
    gr.addColorStop(0.5, 'rgba(255,255,255,0.35)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
  }));
  return _shaft;
}
