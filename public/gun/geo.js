// 좀비 건 모형용 기하 도우미: 둥근 상자, 가늘어지는 관, 두께 있는 곡면 판, 꼭짓점 색 칠하기, 재질별로 합치기.
// 거리·쇼핑몰·주차장의 움직이지 않는 소품은 재질마다 하나로 합쳐 그리기 호출을 줄입니다.
import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// 씨앗 난수(같은 씨앗이면 같은 거리). Math.random 을 쓰지 않아 화면 비교가 매번 같습니다.
export function seeded(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 값 잡음(꼭짓점 색 얼룩용)
function hash3(x, y, z) {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
}
export function vnoise(x, y, z) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const xf = x - xi;
  const yf = y - yi;
  const zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const w = zf * zf * (3 - 2 * zf);
  const l = (a, b, t) => a + (b - a) * t;
  const c = (i, j, k) => hash3(xi + i, yi + j, zi + k);
  return l(l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), v), l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), v), w);
}

export const rbox = (w, h, d, r = 0.02, seg = 2) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4));

// 곡선을 따라 굵기가 r0 → r1 로 가늘어지는 관(뿔·가시·파이프 손잡이)
export function taperTube(points, r0, r1, tubular = 12, radial = 8, closed = true) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => (p.isVector3 ? p : new THREE.Vector3(...p))));
  const geo = new THREE.TubeGeometry(curve, tubular, 1, radial, false);
  const pos = geo.attributes.position;
  const c = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i <= tubular; i++) {
    const t = i / tubular;
    curve.getPointAt(t, c);
    const r = r0 + (r1 - r0) * t;
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j;
      v.fromBufferAttribute(pos, k).sub(c).multiplyScalar(r).add(c);
      pos.setXYZ(k, v.x, v.y, v.z);
    }
  }
  geo.computeVertexNormals();
  if (!closed || r1 > 0.002) {
    // 끝 막기(납작한 원판)
    const cap = new THREE.CircleGeometry(Math.max(r1, 0.001), radial);
    const end = curve.getPointAt(1);
    const tan = curve.getTangentAt(1);
    cap.lookAt(tan);
    cap.translate(end.x, end.y, end.z);
    return merge([geo, cap]);
  }
  return geo;
}

// 두께가 있는 둥근 판(부채꼴 고리를 높이 방향으로 밀어내고 모서리를 둥글게). 원통 축은 Y, 가운데 각도는 +Z.
export function arcPlate(r, thick, height, angle, bevel = 0.006, segs = 18) {
  const s = new THREE.Shape();
  const a0 = -angle / 2;
  const a1 = angle / 2;
  s.absarc(0, 0, r + thick, a0, a1, false);
  s.absarc(0, 0, r, a1, a0, true);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: height - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: segs });
  // 모양은 XY 평면, 밀어낸 방향은 Z. → 축을 Y 로 세우고 가운데 각도를 +Z 로.
  geo.translate(0, 0, -(height - bevel * 2) / 2);
  geo.rotateX(-Math.PI / 2);
  geo.rotateY(-Math.PI / 2);
  return geo;
}

// 공통 속성(position·normal·uv·color)만 남기고 색인 없는 기하로
export function prep(geo, color, matrix) {
  let g = geo.index ? geo.toNonIndexed() : geo;
  if (g === geo) g = geo.clone();
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  g.morphAttributes = {};
  g.clearGroups();
  if (matrix) g.applyMatrix4(matrix);
  if (!g.attributes.color || color) paint(g, color || '#ffffff');
  return g;
}

const _c = new THREE.Color();
const _p = new THREE.Vector3();
const _n = new THREE.Vector3();
// 꼭짓점 색 칠하기. color 는 색 문자열·Color·또는 (p, n, out) => out(Color) 함수(월드 좌표 기준 얼룩·때·녹)
export function paint(g, color) {
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  let col = g.attributes.color;
  if (!col || col.count !== pos.count) {
    col = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
    g.setAttribute('color', col);
  }
  const fixed = typeof color === 'function' ? null : _c.clone().set(color);
  for (let i = 0; i < pos.count; i++) {
    if (fixed) {
      col.setXYZ(i, fixed.r, fixed.g, fixed.b);
      continue;
    }
    _p.fromBufferAttribute(pos, i);
    _n.fromBufferAttribute(nor, i);
    _c.setRGB(1, 1, 1);
    color(_p, _n, _c);
    col.setXYZ(i, _c.r, _c.g, _c.b);
  }
  return g;
}

export function merge(list) {
  const g = mergeGeometries(list.map((x) => prep(x)), false);
  return g;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _t = new THREE.Vector3();
export function mat4(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx, order = 'XYZ') {
  return new THREE.Matrix4().compose(_t.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz, order)), _s.set(sx, sy, sz));
}

// 재질 이름별로 조각을 모아 두었다가 한 번에 합칩니다. 무리(group) 변환을 걸면 그 아래 좌표로 넣습니다.
export class Batch {
  constructor() {
    this.parts = new Map();
    this.stack = [new THREE.Matrix4()];
  }
  push(m) {
    this.stack.push(this.stack[this.stack.length - 1].clone().multiply(m));
    return this;
  }
  pop() {
    this.stack.pop();
    return this;
  }
  // geo 를 matrix(지역) 로 놓고 color 로 칠해 key 재질 묶음에 넣습니다. 색은 월드 좌표 기준 함수일 수 있습니다.
  add(key, geo, matrix, color) {
    const m = this.stack[this.stack.length - 1].clone();
    if (matrix) m.multiply(matrix);
    const g = prep(geo, null, m);
    paint(g, color || '#ffffff');
    if (!this.parts.has(key)) this.parts.set(key, []);
    this.parts.get(key).push(g);
    return g;
  }
  // mats: key → Material. 합친 메시들을 parent 에 넣고 돌려줍니다.
  build(parent, mats, opts = {}) {
    const out = {};
    for (const [key, list] of this.parts) {
      const mat = mats[key];
      if (!mat) throw new Error('gun: 재질 없음 ' + key);
      // 너무 큰 묶음은 쪼개서 화면 밖은 그리지 않게(구역별)
      const chunks = new Map();
      for (const g of list) {
        g.computeBoundingBox();
        const cz = opts.chunk ? Math.floor((g.boundingBox.min.z + g.boundingBox.max.z) / 2 / opts.chunk) : 0;
        if (!chunks.has(cz)) chunks.set(cz, []);
        chunks.get(cz).push(g);
      }
      out[key] = [];
      for (const arr of chunks.values()) {
        const merged = mergeGeometries(arr, false);
        arr.forEach((g) => g.dispose());
        merged.computeBoundingSphere();
        merged.computeBoundingBox();
        const mesh = new THREE.Mesh(merged, mat);
        mesh.name = 'batch-' + key;
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();
        parent.add(mesh);
        out[key].push(mesh);
      }
    }
    this.parts.clear();
    return out;
  }
}

// 캔버스 질감 하나
export function canvasTex(w, h, draw, srgb = true, rep = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// 두께 있는 곡면 껍질: f(u, v) → 바깥 면의 점(Vector3). 안쪽 면은 바깥 법선 반대로 thick 만큼.
// 가장자리 네 줄을 벽으로 막아 판 두께가 보입니다(가면·가슴판·어깨 덮개·자동차 지붕 같은 곳).
export function shellGeo(f, u0, u1, v0, v1, nu, nv, thick) {
  const P = [];
  const N = [];
  const e = 1e-3;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      const u = u0 + ((u1 - u0) * i) / nu;
      const v = v0 + ((v1 - v0) * j) / nv;
      const p = f(u, v, new THREE.Vector3());
      a.copy(f(u + e, v, new THREE.Vector3())).sub(f(u - e, v, new THREE.Vector3()));
      b.copy(f(u, v + e, new THREE.Vector3())).sub(f(u, v - e, new THREE.Vector3()));
      c.crossVectors(a, b).normalize();
      P.push(p);
      N.push(c.clone());
    }
  }
  const pos = [];
  const quad = (p0, p1, p2, p3) => pos.push(...p0.toArray(), ...p1.toArray(), ...p2.toArray(), ...p0.toArray(), ...p2.toArray(), ...p3.toArray());
  const id = (i, j) => j * (nu + 1) + i;
  const inner = P.map((p, k) => p.clone().addScaledVector(N[k], -thick));
  // 바깥 법선 방향 검사: 법선이 가운데에서 바깥을 보도록(f 의 u·v 순서에 따라 뒤집힘)
  const mid = id(nu >> 1, nv >> 1);
  const flip = N[mid].dot(P[mid].clone().sub(inner[mid])) < 0;
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const o = [P[id(i, j)], P[id(i + 1, j)], P[id(i + 1, j + 1)], P[id(i, j + 1)]];
      const n = [inner[id(i, j)], inner[id(i + 1, j)], inner[id(i + 1, j + 1)], inner[id(i, j + 1)]];
      if (flip) {
        quad(o[0], o[3], o[2], o[1]);
        quad(n[0], n[1], n[2], n[3]);
      } else {
        quad(o[0], o[1], o[2], o[3]);
        quad(n[0], n[3], n[2], n[1]);
      }
    }
  }
  // 가장자리 벽
  const edge = (list) => {
    for (let k = 0; k < list.length - 1; k++) {
      const [x0, x1] = [list[k], list[k + 1]];
      if (flip) quad(P[x0], inner[x0], inner[x1], P[x1]);
      else quad(P[x0], P[x1], inner[x1], inner[x0]);
    }
  };
  const L = [];
  for (let i = 0; i <= nu; i++) L.push(id(i, 0));
  edge(L.slice().reverse());
  L.length = 0;
  for (let i = 0; i <= nu; i++) L.push(id(i, nv));
  edge(L);
  L.length = 0;
  for (let j = 0; j <= nv; j++) L.push(id(0, j));
  edge(L);
  L.length = 0;
  for (let j = 0; j <= nv; j++) L.push(id(nu, j));
  edge(L.slice().reverse());
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  // 면 법선을 매끈하게: 같은 자리 점을 합쳐 법선을 구한 뒤 다시 펼침
  const idx = mergeVerticesSmooth(g);
  return idx;
}
function mergeVerticesSmooth(g) {
  // 겉면은 매끈하게, 벽과 겉면 사이 모서리는 날카롭게(각도 기준 법선)
  g.computeVertexNormals();
  return toCreased(g, Math.PI / 4);
}
const toCreased = (g, a) => toCreasedNormals(g, a);

// 타원체 위 점(u: Y 축 둘레 각, 0 이 +Z / v: 높이 각)
export const ellipsoid = (rx, ry, rz, cx = 0, cy = 0, cz = 0) => (u, v, out) => out.set(cx + rx * Math.cos(v) * Math.sin(u), cy + ry * Math.sin(v), cz + rz * Math.cos(v) * Math.cos(u));
