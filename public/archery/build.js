// 정적 기하 합치기와 작은 캔버스 텍스처(나뭇결·짚·잎·금속결). 사격장 소품이 같이 씁니다.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

// 위치·회전(라디안)·크기로 행렬
export function mat(px = 0, py = 0, pz = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  _e.set(rx, ry, rz);
  _q.setFromEuler(_e);
  return new THREE.Matrix4().compose(_p.set(px, py, pz), _q, _s.set(sx, sy, sz));
}

// 재질 이름별로 기하를 모아 한 메시로. 꼭짓점 색(색 흔들기·아래쪽 어둡게)을 같이 굽습니다.
export class Batch {
  constructor() { this.parts = new Map(); }
  // color: THREE.Color|string|null, shade: 아래쪽(로컬 y<0.. ) 어둡게 할 정도 대신 함수 (pos)=>밝기
  add(key, geo, m, color = null, shade = null) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (m) g.applyMatrix4(m);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    const c = new THREE.Color(color || '#ffffff');
    const p = g.attributes.position;
    for (let i = 0; i < n; i++) {
      const k = shade ? shade(p.getX(i), p.getY(i), p.getZ(i)) : 1;
      col[i * 3] = c.r * k; col[i * 3 + 1] = c.g * k; col[i * 3 + 2] = c.b * k;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.morphAttributes = {};
    if (!this.parts.has(key)) this.parts.set(key, []);
    this.parts.get(key).push(g);
    return this;
  }
  // mats: { key: Material }. 재질에 vertexColors 를 켭니다.
  build(mats, { castShadow = true, receiveShadow = true } = {}) {
    const group = new THREE.Group();
    for (const [key, list] of this.parts) {
      const geo = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      const m = mats[key];
      if (!m) throw new Error('Batch: no material ' + key);
      m.vertexColors = true;
      const mesh = new THREE.Mesh(geo, m);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      mesh.name = 'batch-' + key;
      group.add(mesh);
    }
    this.parts.clear();
    return group;
  }
}

// 씨앗 난수
export function rnd(seed) {
  let a = seed >>> 0;
  return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
}

function canvasTex(w, h, draw, { repeat = true, srgb = true } = {}) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
const TEX = {};
function once(key, make) { return TEX[key] || (TEX[key] = make()); }

// 나뭇결(세로 결). 밝은 바탕에 결 줄과 옹이 몇 개. 색은 재질 color 로 곱합니다.
export function woodTex() {
  return once('wood', () => canvasTex(256, 512, (g, w, h) => {
    const r = rnd(5);
    g.fillStyle = '#c9a27a'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) {
      const x0 = r() * w;
      g.strokeStyle = `rgba(${90 + r() * 40},${55 + r() * 30},${30 + r() * 20},${0.12 + r() * 0.25})`;
      g.lineWidth = 0.6 + r() * 2.2;
      g.beginPath();
      for (let y = 0; y <= h; y += 16) {
        const x = x0 + Math.sin(y * 0.02 + i) * 4 + Math.sin(y * 0.05 + i * 3) * 1.5;
        if (y === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.stroke();
    }
    for (let k = 0; k < 3; k++) {
      const x = r() * w, y = r() * h;
      const gr = g.createRadialGradient(x, y, 1, x, y, 14);
      gr.addColorStop(0, 'rgba(70,40,20,0.7)'); gr.addColorStop(1, 'rgba(70,40,20,0)');
      g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, 7, 16, 0, 0, Math.PI * 2); g.fill();
    }
  }));
}

// 짚 과녁 옆면: 가로로 눌린 짚 줄기 + 묶은 끈
export function strawTex() {
  return once('straw', () => canvasTex(512, 256, (g, w, h) => {
    const r = rnd(9);
    g.fillStyle = '#c7a866'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) {
      const x = r() * w, y = r() * h, l = 10 + r() * 40;
      const c = 150 + r() * 80;
      g.strokeStyle = `rgba(${c},${c * 0.82},${c * 0.45},${0.25 + r() * 0.4})`;
      g.lineWidth = 0.8 + r() * 1.4;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + l, y + (r() - 0.5) * 4); g.stroke();
    }
    for (let i = 0; i < 500; i++) {
      g.fillStyle = `rgba(80,55,20,${0.1 + r() * 0.2})`;
      g.fillRect(r() * w, r() * h, 2 + r() * 6, 1);
    }
    // 묶은 끈 두 줄(위아래로 감음): 진한 줄
    for (const x of [w * 0.25, w * 0.75]) {
      g.fillStyle = 'rgba(70,48,24,0.85)';
      g.fillRect(x - 5, 0, 10, h);
      g.fillStyle = 'rgba(255,230,170,0.25)';
      for (let y = 0; y < h; y += 8) g.fillRect(x - 5, y, 10, 2);
    }
  }));
}

// 짚 과녁 앞면(면 바깥으로 보이는 둥근 테): 둥글게 감긴 짚
export function strawFaceTex() {
  return once('strawFace', () => canvasTex(512, 512, (g, w, h) => {
    const r = rnd(12);
    g.fillStyle = '#c4a463'; g.fillRect(0, 0, w, h);
    const cx = w / 2, cy = h / 2;
    for (let i = 0; i < 1800; i++) {
      const rad = r() * w * 0.5, a = r() * Math.PI * 2, l = 0.05 + r() * 0.2;
      const c = 140 + r() * 90;
      g.strokeStyle = `rgba(${c},${c * 0.8},${c * 0.45},${0.3 + r() * 0.4})`;
      g.lineWidth = 0.8 + r() * 1.6;
      g.beginPath(); g.arc(cx, cy, rad, a, a + l); g.stroke();
    }
  }, { repeat: false }));
}

// 잎(울타리·나무): 작은 잎 모양을 겹쳐 찍음. 흰색 계열로 만들어 꼭짓점 색으로 물들입니다.
export function leafTex() {
  return once('leaf', () => canvasTex(512, 512, (g, w, h) => {
    const r = rnd(21);
    g.fillStyle = '#5b7a4a'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 5200; i++) {
      const x = r() * w, y = r() * h, s = 3 + r() * 7, a = r() * Math.PI;
      const l = 0.45 + r() * 0.75;
      g.fillStyle = `rgb(${Math.round(70 * l)},${Math.round(130 * l)},${Math.round(60 * l)})`;
      g.save(); g.translate(x, y); g.rotate(a);
      g.beginPath(); g.ellipse(0, 0, s, s * 0.45, 0, 0, Math.PI * 2); g.fill();
      g.restore();
      // 가장자리가 반복될 때 이음매가 덜 보이게 반대편에도
      if (x < 10) { g.save(); g.translate(x + w, y); g.rotate(a); g.beginPath(); g.ellipse(0, 0, s, s * 0.45, 0, 0, Math.PI * 2); g.fill(); g.restore(); }
      if (y < 10) { g.save(); g.translate(x, y + h); g.rotate(a); g.beginPath(); g.ellipse(0, 0, s, s * 0.45, 0, 0, Math.PI * 2); g.fill(); g.restore(); }
    }
    // 잎 사이 그늘
    for (let i = 0; i < 900; i++) {
      g.fillStyle = `rgba(10,30,10,${0.15 + r() * 0.25})`;
      g.beginPath(); g.arc(r() * w, r() * h, 1 + r() * 3, 0, Math.PI * 2); g.fill();
    }
  }));
}

// 솔질한 금속(가로 결)
export function brushedTex() {
  return once('brushed', () => canvasTex(256, 256, (g, w, h) => {
    const r = rnd(3);
    g.fillStyle = '#d8d8d8'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) {
      const c = 180 + r() * 75;
      g.fillStyle = `rgba(${c},${c},${c},0.35)`;
      g.fillRect(0, r() * h, w, 0.6 + r());
    }
  }));
}

// 카본 직조(스태빌라이저·림 옆면)
export function carbonTex() {
  return once('carbon', () => canvasTex(64, 64, (g, w, h) => {
    g.fillStyle = '#1a1c21'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 8) {
      for (let x = 0; x < w; x += 8) {
        const odd = ((x + y) / 8) % 2;
        const gr = odd ? g.createLinearGradient(x, y, x + 8, y) : g.createLinearGradient(x, y, x, y + 8);
        gr.addColorStop(0, '#15171b'); gr.addColorStop(0.5, '#3a3e47'); gr.addColorStop(1, '#15171b');
        g.fillStyle = gr; g.fillRect(x, y, 8, 8);
      }
    }
  }));
}

// 그림자 얼룩(접지): 가운데 진하고 바깥으로 사라짐
export function blobTex() {
  return once('blob', () => canvasTex(128, 128, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(0.5, 'rgba(0,0,0,0.25)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  }, { repeat: false, srgb: false }));
}
