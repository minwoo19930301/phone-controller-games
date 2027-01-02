// 버거 크루 모형 재료: 캔버스 무늬(바닥 타일·참나무 헤링본·지하철 타일·나무 도마·지폐·메뉴판·간판·발판 그림 …)와
// 절차로 만든 모양(둥근 상자·선반 회전체·패티·버거·돈 뭉치·동전), 그리고 같은 재질끼리 하나로 합치는 Builder.
// 원칙: 맨 상자·맨 원기둥 없음(모서리는 둥글게), 넓은 면은 꼭짓점 색 얼룩으로 색·거칠기를 조금씩 흔듭니다.
// 무작위는 씨앗 고정(seeded)이라 매번 같은 모양이 나옵니다.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

// ---------- 씨앗 무작위·잡음 ----------
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash3 = (x, y, z) => {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
};
// 부드러운 3차원 값 잡음(0..1)
export function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const L = (a, b, t) => a + (b - a) * t;
  const c = (dx, dy, dz) => hash3(xi + dx, yi + dy, zi + dz);
  return L(L(L(c(0, 0, 0), c(1, 0, 0), u), L(c(0, 1, 0), c(1, 1, 0), u), v), L(L(c(0, 0, 1), c(1, 0, 1), u), L(c(0, 1, 1), c(1, 1, 1), u), v), w);
}

// ---------- 모양 손질 ----------
export const RB = (w, h, d, r = 0.02, seg = 2) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4));
export function lathe(pts, segs = 32, phiStart = 0, phiLen = Math.PI * 2) {
  return new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), segs, phiStart, phiLen);
}
// 둥근 모서리 원판·원통(옆선에 필렛). r 반지름, h 높이, f 필렛
export function roundCyl(r, h, f = 0.01, segs = 28) {
  const p = [[0, 0], [r - f, 0], [r - f * 0.3, f * 0.3], [r, f], [r, h - f], [r - f * 0.3, h - f * 0.3], [r - f, h], [0, h]];
  return lathe(p, segs);
}
// 잎 덩어리(생울타리·나무): 꼭짓점을 이어 붙인 뒤 잡음으로 울퉁불퉁하게 → 매끈한 음영. 아래쪽은 어둡게, 위는 밝게(꼭짓점 색)
export function foliageBlob(r, hex, seed = 1, detail = 3, squash = 0.88) {
  let g = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('normal'); g.deleteAttribute('uv');
  g = mergeVertices(g);
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  const c = new THREE.Color(hex);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = vnoise(x * 1.8 + seed, y * 1.8, z * 1.8 - seed) * 0.62 + vnoise(x * 4.6 + seed * 2, y * 4.6, z * 4.6) * 0.38;
    const k = r * (0.82 + 0.34 * n);
    p.setXYZ(i, x * k, y * k * squash, z * k);
    const sh = (0.62 + 0.5 * Math.min(1, Math.max(0, (y + 1) / 2))) * (0.86 + 0.28 * vnoise(x * 9 + seed, y * 9, z * 9));
    col[i * 3] = c.r * sh; col[i * 3 + 1] = c.g * sh; col[i * 3 + 2] = c.b * sh;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}
// 꼭짓점 색 입히기(+ 잡음 얼룩). vary 0.04 = ±4 %, scale = 얼룩 크기(m), grad = 위로 갈수록 밝기(+), seed
export function tint(g, hex, { vary = 0.05, scale = 0.35, grad = 0, seed = 0, dark = null } = {}) {
  const c = new THREE.Color(hex);
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3);
  let ymin = Infinity, ymax = -Infinity;
  if (grad) for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); if (y < ymin) ymin = y; if (y > ymax) ymax = y; }
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    let k = 1 + vary * (vnoise(x / scale + seed, y / scale, z / scale - seed) * 2 - 1);
    if (grad) k *= 1 + grad * ((y - ymin) / Math.max(1e-6, ymax - ymin) - 0.5);
    let r = c.r, gg = c.g, b = c.b;
    if (dark) { const d = dark(x, y, z); r *= d; gg *= d; b *= d; }
    col[i * 3] = r * k; col[i * 3 + 1] = gg * k; col[i * 3 + 2] = b * k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
// 합치기 전 준비: 색인 없애기, uv·색 채우기
export function prep(g) {
  let out = g.index ? g.toNonIndexed() : g;
  if (!out.attributes.normal) out.computeVertexNormals();
  const n = out.attributes.position.count;
  if (!out.attributes.uv) out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  if (!out.attributes.color) { const c = new Float32Array(n * 3).fill(1); out.setAttribute('color', new THREE.BufferAttribute(c, 3)); }
  for (const k of Object.keys(out.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) out.deleteAttribute(k);
  out.morphAttributes = {};
  return out;
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
export function place(g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  _e.set(rx, ry, rz); _q.setFromEuler(_e); _s.set(sx, sy, sz); _p.set(x, y, z);
  _m.compose(_p, _q, _s);
  g.applyMatrix4(_m);
  return g;
}

// 같은 재질 열쇠끼리 하나의 Mesh 로 합치는 모음통
export class Builder {
  constructor() { this.b = new Map(); }
  // key: 재질 열쇠, g: 모양(이미 자리 잡은 것), color: 꼭짓점 색(없으면 흰색), opts: tint 옵션
  add(key, g, color, opts) {
    if (color != null) tint(g, color, opts);
    const p = prep(g);
    if (!this.b.has(key)) this.b.set(key, []);
    this.b.get(key).push(p);
    return p;
  }
  // 자리 잡기까지 한 번에: add(key, RB(...), color, {at:[x,y,z], rot:[..]})
  put(key, g, color, at = [0, 0, 0], rot = [0, 0, 0], opts) {
    place(g, at[0], at[1], at[2], rot[0], rot[1], rot[2]);
    return this.add(key, g, color, opts);
  }
  build(mats, { cast = true, receive = true, noCast = [] } = {}) {
    const grp = new THREE.Group();
    for (const [key, list] of this.b) {
      const mat = mats[key];
      if (!mat) { console.warn('재질 없음', key); continue; }
      const g = mergeGeometries(list, false);
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mat);
      m.castShadow = cast && !noCast.includes(key) && !mat.transparent;
      m.receiveShadow = receive;
      m.name = key;
      grp.add(m);
    }
    this.b.clear();
    return grp;
  }
}

// ---------- 캔버스 무늬 ----------
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function tex(c, { repeat = [1, 1], srgb = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = aniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const hexA = (hex, a) => { const c = new THREE.Color(hex); return `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},${a})`; };
function jitterHex(hex, j, r) { const c = new THREE.Color(hex); const k = 1 + (r() * 2 - 1) * j; c.r = Math.min(1, c.r * k); c.g = Math.min(1, c.g * k); c.b = Math.min(1, c.b * k); return `#${c.getHexString()}`; }
function speckle(x, w, h, n, r, color, size = 1.2, alpha = 0.05) {
  x.fillStyle = color;
  for (let i = 0; i < n; i++) { x.globalAlpha = alpha * (0.4 + r()); x.fillRect(r() * w, r() * h, size * (0.5 + r()), size * (0.5 + r())); }
  x.globalAlpha = 1;
}
// 높이 캔버스 → 법선 지도
function normalFrom(hc, strength = 2) {
  const w = hc.width, h = hc.height;
  const src = hc.getContext('2d').getImageData(0, 0, w, h).data;
  const [c, x] = canvas(w, h);
  const out = x.createImageData(w, h);
  const H = (i, j) => src[(((j + h) % h) * w + ((i + w) % w)) * 4] / 255;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const dx = (H(i + 1, j) - H(i - 1, j)) * strength, dy = (H(i, j + 1) - H(i, j - 1)) * strength;
    const l = Math.hypot(dx, dy, 1);
    const k = (j * w + i) * 4;
    out.data[k] = ((-dx / l) * 0.5 + 0.5) * 255; out.data[k + 1] = ((dy / l) * 0.5 + 0.5) * 255; out.data[k + 2] = ((1 / l) * 0.5 + 0.5) * 255; out.data[k + 3] = 255;
  }
  x.putImageData(out, 0, 0);
  return c;
}

// 주방 바닥 타일(30 cm, 줄눈 3 mm, 타일마다 3 % 밝기 흔들림, 옅은 긁힘). 한 장 = 16×16 타일 = 4.8 m
export function texKitchenFloor() {
  const N = 16, P = 128, S = N * P;
  const [c, x] = canvas(S, S);
  const [rc, rx] = canvas(S, S);
  const r = rng(11);
  x.fillStyle = '#AE9473'; x.fillRect(0, 0, S, S); // 줄눈(리뷰 1: 한 단계 어둡게)
  rx.fillStyle = '#e6e6e6'; rx.fillRect(0, 0, S, S);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const base = (i + j) % 2 ? '#CDB592' : '#DCC9AC';
    const g = 2;
    x.fillStyle = jitterHex(base, 0.03, r);
    x.fillRect(i * P + g, j * P + g, P - 2 * g, P - 2 * g);
    // 타일 안 옅은 구름 무늬
    const gr = x.createRadialGradient(i * P + r() * P, j * P + r() * P, 4, i * P + P / 2, j * P + P / 2, P * 0.8);
    gr.addColorStop(0, 'rgba(255,255,255,0.06)'); gr.addColorStop(1, 'rgba(120,90,50,0.05)');
    x.fillStyle = gr; x.fillRect(i * P + g, j * P + g, P - 2 * g, P - 2 * g);
    // 가장자리 살짝 밝게(유약)
    x.strokeStyle = 'rgba(255,255,255,0.18)'; x.lineWidth = 1.5; x.strokeRect(i * P + g + 1, j * P + g + 1, P - 2 * g - 2, P - 2 * g - 2);
    const rv = Math.round(70 + r() * 30);
    rx.fillStyle = `rgb(${rv},${rv},${rv})`; rx.fillRect(i * P + g, j * P + g, P - 2 * g, P - 2 * g);
  }
  speckle(x, S, S, 9000, r, '#6b5232', 1.4, 0.05);
  // 긁힘·발자국
  x.lineCap = 'round';
  for (let i = 0; i < 140; i++) {
    x.strokeStyle = `rgba(90,70,45,${0.03 + r() * 0.05})`; x.lineWidth = 1 + r() * 2;
    const sx = r() * S, sy = r() * S, a = r() * Math.PI, l = 20 + r() * 90;
    x.beginPath(); x.moveTo(sx, sy); x.quadraticCurveTo(sx + Math.cos(a) * l * 0.5 + r() * 10, sy + Math.sin(a) * l * 0.5, sx + Math.cos(a) * l, sy + Math.sin(a) * l); x.stroke();
  }
  return { map: tex(c, { aniso: 8 }), rough: tex(rc, { srgb: false }), metersPerTile: 4.8 };
}

// 손님 쪽 참나무 헤링본(널 60×10 cm, 45° 로 돌려 V 자). 한 장 = 0.6·√2·2 ≈ 1.697 m 정사각(이음매 없이 반복)
export function texHerringbone() {
  const S = 1024, M = 0.6 * Math.SQRT2 * 2, PX = S / M;
  const [c, x] = canvas(S, S);
  const [rc, rx] = canvas(S, S);
  const r = rng(23);
  const cols = ['#C89462', '#B77F4F', '#D6A574', '#C08A58'];
  x.fillStyle = '#7f5530'; x.fillRect(0, 0, S, S);
  rx.fillStyle = '#999'; rx.fillRect(0, 0, S, S);
  const L = 0.6 * PX, W = 0.1 * PX;
  const plank = (ctx, rctx, px, py, w, h, vertical) => {
    ctx.fillStyle = jitterHex(cols[Math.floor(r() * cols.length)], 0.05, r);
    ctx.fillRect(px + 0.7, py + 0.7, w - 1.4, h - 1.4);
    for (let g = 0; g < 5; g++) {
      ctx.strokeStyle = `rgba(80,45,15,${0.05 + r() * 0.08})`; ctx.lineWidth = 0.8;
      ctx.beginPath();
      const o = 2 + r() * ((vertical ? w : h) - 4);
      for (let s = 0; s <= 10; s++) {
        const q = (s / 10) * (vertical ? h : w);
        const wob = Math.sin(s * 1.3 + g) * 1.1;
        if (vertical) ctx.lineTo(px + o + wob, py + q); else ctx.lineTo(px + q, py + o + wob);
      }
      ctx.stroke();
    }
    const rv = Math.round(95 + r() * 40); rctx.fillStyle = `rgb(${rv},${rv},${rv})`; rctx.fillRect(px + 0.7, py + 0.7, w - 1.4, h - 1.4);
  };
  for (const [ctx, rctx] of [[x, rx]]) {
    ctx.save(); rctx.save();
    ctx.translate(0, 0); ctx.rotate(Math.PI / 4); rctx.rotate(Math.PI / 4);
    // 사슬: 가로 널 (k·W + c·L, k·W − c·L), 세로 널은 그 아래 W
    const span = Math.ceil((S * 1.5) / W);
    for (let cc = -4; cc <= 4; cc++) for (let k = -span; k <= span; k++) {
      const bx = k * W + cc * L, by = k * W - cc * L;
      const rxp = (bx - by) / Math.SQRT2, ryp = (bx + by) / Math.SQRT2; // 돌린 뒤 화면 위치(대충 거르기)
      if (rxp < -L * 2 || rxp > S + L * 2 || ryp < -L * 2 || ryp > S + L * 2) continue;
      plank(ctx, rctx, bx, by, L, W, false);
      plank(ctx, rctx, bx, by + W, W, L, true);
    }
    ctx.restore(); rctx.restore();
  }
  speckle(x, S, S, 3000, r, '#3a220c', 1, 0.05);
  return { map: tex(c), rough: tex(rc, { srgb: false }), meters: M };
}

// 지하철 타일(15×7.5 cm, 엇갈려 쌓기) + 법선 지도. 한 장 = 1.2 m × 0.6 m
export function texSubway() {
  const W = 1024, H = 512, TW = W / 8, TH = H / 8;
  const [c, x] = canvas(W, H);
  const [hc, hx] = canvas(W / 2, H / 2);
  const r = rng(5);
  x.fillStyle = '#D9D2C6'; x.fillRect(0, 0, W, H);
  hx.fillStyle = '#000'; hx.fillRect(0, 0, W / 2, H / 2);
  for (let j = 0; j < 8; j++) for (let i = -1; i < 9; i++) {
    const ox = i * TW + (j % 2 ? TW / 2 : 0), oy = j * TH;
    const g = x.createLinearGradient(0, oy, 0, oy + TH);
    const base = jitterHex('#FFFFFF', 0.025, r);
    g.addColorStop(0, base); g.addColorStop(1, jitterHex('#F3EFE8', 0.02, r));
    x.fillStyle = g;
    x.beginPath(); x.roundRect(ox + 2, oy + 2, TW - 4, TH - 4, 6); x.fill();
    // 높이: 가장자리 경사
    for (let k = 0; k < 6; k++) {
      const v = Math.round((k / 5) * 255);
      hx.fillStyle = `rgb(${v},${v},${v})`;
      hx.beginPath(); hx.roundRect((ox + 2 + k) / 2, (oy + 2 + k) / 2, (TW - 4 - 2 * k) / 2, (TH - 4 - 2 * k) / 2, 3); hx.fill();
    }
  }
  speckle(x, W, H, 1200, r, '#b8ab98', 1, 0.08);
  return { map: tex(c), normal: tex(normalFrom(hc, 3), { srgb: false }), w: 1.2, h: 0.6 };
}

// 회벽(아주 옅은 잡음)
export function texPlaster(hex = '#F4E9D8', seed = 3) {
  const S = 512;
  const [c, x] = canvas(S, S);
  const r = rng(seed);
  x.fillStyle = hex; x.fillRect(0, 0, S, S);
  for (let i = 0; i < 260; i++) {
    const gx = r() * S, gy = r() * S, rad = 20 + r() * 70;
    const g = x.createRadialGradient(gx, gy, 1, gx, gy, rad);
    const dark = r() < 0.5;
    g.addColorStop(0, dark ? 'rgba(150,120,80,0.035)' : 'rgba(255,255,255,0.05)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(gx - rad, gy - rad, rad * 2, rad * 2);
  }
  speckle(x, S, S, 4000, r, '#8a7050', 1, 0.05);
  return tex(c);
}

// 나무 도마(긴 조각 이어 붙임, 색 차이는 작게). 한 장 = 1 m × 0.5 m
export function texButcher() {
  const W = 1024, H = 512;
  const [c, x] = canvas(W, H);
  const r = rng(31);
  let y = 0;
  while (y < H) {
    const h = 28 + r() * 20;
    let xx = 0;
    while (xx < W) {
      const l = 420 + r() * 700;
      x.fillStyle = jitterHex(['#D9A66B', '#D29F63', '#DEAD73', '#CF9A5E'][Math.floor(r() * 4)], 0.035, r);
      x.fillRect(xx, y, l - 1, h - 1);
      for (let g = 0; g < 6; g++) {
        x.strokeStyle = `rgba(110,60,20,${0.05 + r() * 0.08})`; x.lineWidth = 0.8 + r();
        const yy = y + 2 + r() * (h - 4);
        x.beginPath(); x.moveTo(xx, yy);
        for (let s = 1; s <= 10; s++) x.lineTo(xx + (s / 10) * l, yy + Math.sin(s * 0.9 + g * 2) * 1.5);
        x.stroke();
      }
      xx += l;
    }
    y += h;
  }
  speckle(x, W, H, 2000, r, '#5a3010', 1, 0.06);
  return tex(c);
}

// 대리석(카페 탁자)
export function texMarble() {
  const S = 512;
  const [c, x] = canvas(S, S);
  const r = rng(41);
  x.fillStyle = '#F2EEE8'; x.fillRect(0, 0, S, S);
  for (let i = 0; i < 18; i++) {
    x.strokeStyle = `rgba(150,140,130,${0.08 + r() * 0.2})`; x.lineWidth = 0.6 + r() * 2.4;
    let px = r() * S, py = r() * S;
    x.beginPath(); x.moveTo(px, py);
    for (let s = 0; s < 14; s++) { px += (r() - 0.3) * 50; py += (r() - 0.5) * 50; x.lineTo(px, py); }
    x.stroke();
  }
  return tex(c);
}

// 지폐(가짜 무늬: 기요셰 줄, 버거 문장, 가운데 크림색 띠). 띠 색 칸은 왼쪽 위 구석(uv 0.01, 0.99)
export function texBill() {
  const W = 512, H = 256;
  const [c, x] = canvas(W, H);
  x.fillStyle = '#8FC79A'; x.fillRect(0, 0, W, H);
  x.strokeStyle = '#4E8C63'; x.lineWidth = 6; x.strokeRect(10, 10, W - 20, H - 20);
  x.lineWidth = 1.2; x.globalAlpha = 0.55;
  for (let k = 0; k < 26; k++) {
    x.beginPath();
    for (let s = 0; s <= 200; s++) {
      const a = (s / 200) * Math.PI * 2;
      const rr = 70 + 12 * Math.sin(a * 7 + k * 0.4) + k * 1.5;
      const px = 120 + Math.cos(a) * rr * 0.9, py = H / 2 + Math.sin(a) * rr * 0.5;
      if (s) x.lineTo(px, py); else x.moveTo(px, py);
    }
    x.stroke();
  }
  for (let k = 0; k < 18; k++) {
    x.beginPath();
    for (let s = 0; s <= 120; s++) { const px = (s / 120) * W; x.lineTo(px, 30 + k * 11 + Math.sin(px * 0.05 + k) * 5); }
    x.stroke();
  }
  x.globalAlpha = 1;
  // 버거 문장
  const ex = W - 120, ey = H / 2;
  x.fillStyle = '#e9f5e9'; x.beginPath(); x.arc(ex, ey, 62, 0, Math.PI * 2); x.fill();
  x.strokeStyle = '#4E8C63'; x.lineWidth = 4; x.stroke();
  x.fillStyle = '#4E8C63';
  x.beginPath(); x.ellipse(ex, ey - 6, 40, 26, 0, Math.PI, 0); x.fill();
  x.fillRect(ex - 42, ey + 2, 84, 10); x.fillRect(ex - 40, ey + 16, 80, 12);
  // 가운데 띠
  x.fillStyle = '#F3E2B3'; x.fillRect(W / 2 - 34, 0, 68, H);
  x.fillStyle = '#d6c08a'; x.fillRect(W / 2 - 34, 0, 4, H); x.fillRect(W / 2 + 30, 0, 4, H);
  x.fillStyle = '#F3E2B3'; x.fillRect(0, 0, 8, 8);
  return tex(c, { srgb: true });
}

// 메뉴판(칠판 느낌: 그린 버거 그림 + 숫자 값만)
export function texMenu() {
  const W = 1024, H = 512;
  const [c, x] = canvas(W, H);
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#26413e'); g.addColorStop(1, '#1b302d');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  const r = rng(7);
  speckle(x, W, H, 4000, r, '#ffffff', 2, 0.03);
  x.strokeStyle = '#F2B33D'; x.lineWidth = 10; x.strokeRect(14, 14, W - 28, H - 28);
  const burger = (cx, cy, s, cheese2) => {
    x.save(); x.translate(cx, cy); x.scale(s, s);
    x.fillStyle = '#F0C27F'; x.beginPath(); x.roundRect(-70, 34, 140, 26, 12); x.fill();
    x.fillStyle = '#6B3A26'; x.beginPath(); x.roundRect(-74, 6, 148, 28, 12); x.fill();
    x.fillStyle = '#F7C52B'; x.beginPath(); x.moveTo(-72, 4); x.lineTo(72, 4); x.lineTo(60, 20); x.lineTo(40, 6); x.lineTo(0, 22); x.lineTo(-40, 6); x.lineTo(-62, 22); x.closePath(); x.fill();
    if (cheese2) { x.fillStyle = '#ffd95a'; x.fillRect(-70, -4, 140, 9); }
    x.fillStyle = '#7DBA3C'; x.beginPath(); for (let i = 0; i <= 12; i++) x.lineTo(-76 + i * 12.6, -6 + (i % 2 ? 7 : 0)); x.lineTo(76, -12); x.lineTo(-76, -12); x.fill();
    x.fillStyle = '#E0A458'; x.beginPath(); x.ellipse(0, -14, 76, 52, 0, Math.PI, 0); x.fill();
    x.fillStyle = '#F7E8C8'; for (let i = 0; i < 9; i++) { x.beginPath(); x.ellipse(-44 + (i % 5) * 22 + (i > 4 ? 11 : 0), -40 + (i > 4 ? 16 : 0), 5, 2.6, 0.3, 0, Math.PI * 2); x.fill(); }
    x.restore();
  };
  burger(200, 220, 1.2, false);
  burger(520, 220, 1.0, true);
  // 음료 컵
  x.save(); x.translate(800, 210);
  x.fillStyle = '#D8432F'; x.beginPath(); x.moveTo(-48, -70); x.lineTo(48, -70); x.lineTo(36, 70); x.lineTo(-36, 70); x.fill();
  x.fillStyle = '#f4e9d8'; x.fillRect(-44, -20, 86, 26); x.fillStyle = '#fff'; x.fillRect(-52, -82, 104, 14); x.fillRect(8, -130, 8, 50);
  x.restore();
  x.fillStyle = '#F4E9D8'; x.textAlign = 'center'; x.font = '400 110px Anton, Impact, sans-serif';
  x.fillText('6', 200, 430); x.fillText('8', 520, 430); x.fillText('3', 800, 430);
  x.fillStyle = '#F2B33D'; x.beginPath(); x.arc(150, 390, 14, 0, Math.PI * 2); x.arc(470, 390, 14, 0, Math.PI * 2); x.arc(750, 390, 14, 0, Math.PI * 2); x.fill();
  return tex(c);
}

// 가게 간판 CREW BURGERS(별 달린 빵 로고)
export function texSign() {
  const W = 1024, H = 256;
  const [c, x] = canvas(W, H);
  x.clearRect(0, 0, W, H);
  // 로고: 빵 + 별
  const lx = 128, ly = 128;
  x.fillStyle = '#F2B33D'; x.beginPath(); x.arc(lx, ly, 96, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#1F4D49'; x.beginPath(); x.arc(lx, ly, 84, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#F0C27F'; x.beginPath(); x.ellipse(lx, ly + 10, 62, 46, 0, Math.PI, 0); x.fill();
  x.fillStyle = '#6B3A26'; x.beginPath(); x.roundRect(lx - 64, ly + 14, 128, 16, 8); x.fill();
  x.fillStyle = '#F0C27F'; x.beginPath(); x.roundRect(lx - 58, ly + 34, 116, 18, 9); x.fill();
  const star = (cx, cy, R) => { x.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5; const rr = i % 2 ? R * 0.45 : R; x.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); } x.closePath(); x.fill(); };
  x.fillStyle = '#FFF4D6'; star(lx, ly - 4, 22);
  // 글자
  x.textBaseline = 'middle';
  let fs = 150;
  x.font = `400 ${fs}px Anton, Impact, sans-serif`;
  const tw = x.measureText('CREW BURGERS').width;
  if (tw > W - 280) { fs = Math.floor((fs * (W - 280)) / tw); x.font = `400 ${fs}px Anton, Impact, sans-serif`; }
  x.lineJoin = 'round';
  x.lineWidth = 14; x.strokeStyle = '#F2B33D';
  x.strokeText('CREW BURGERS', 250, 136);
  x.fillStyle = '#FFF4D6'; x.fillText('CREW BURGERS', 250, 136);
  return tex(c);
}

// 발판 그림(크림색 그림문자, 투명 바탕). kind: tray sneaker flame hands person bun grill island register car neon
export function texPadIcon(kind) {
  const S = 256;
  const [c, x] = canvas(S, S);
  x.translate(S / 2, S / 2);
  // 뜻에 맞는 색(리뷰 1: 모두 흐린 회색이라 구분이 안 됐음). 안쪽 무늬(청록)는 그대로
  const FILL = { tray: '#FFC76B', sneaker: '#FF6B5B', flame: '#FF8A2A', hands: '#FFD9B0', person: '#8FE6DA', bun: '#F0B060', grill: '#D8DDE2', island: '#8FE6DA', register: '#FFE3A0', car: '#7CC4EC', neon: '#7FF7E6' };
  const fc = FILL[kind] || '#FFF1D2';
  x.shadowColor = 'rgba(0,0,0,0.35)'; x.shadowBlur = 10; x.shadowOffsetY = 4;
  x.fillStyle = fc; x.strokeStyle = fc; x.lineWidth = 14; x.lineCap = 'round'; x.lineJoin = 'round';
  const rr = (a, b, w, h, r) => { x.beginPath(); x.roundRect(a, b, w, h, r); };
  switch (kind) {
    case 'tray': rr(-90, 10, 180, 34, 14); x.fill(); for (let i = 0; i < 3; i++) { rr(-50, -18 - i * 30, 100, 24, 12); x.fill(); } break;
    case 'sneaker': x.beginPath(); x.moveTo(-90, 40); x.lineTo(-90, -10); x.quadraticCurveTo(-60, -50, -20, -40); x.lineTo(20, -10); x.quadraticCurveTo(80, 0, 95, 30); x.lineTo(95, 40); x.closePath(); x.fill(); x.fillStyle = '#1F4D49'; rr(-92, 30, 190, 12, 6); x.fill(); x.strokeStyle = '#1F4D49'; x.lineWidth = 8; for (let i = 0; i < 3; i++) { x.beginPath(); x.moveTo(-40 + i * 18, -30 + i * 8); x.lineTo(-20 + i * 18, -20 + i * 8); x.stroke(); } break;
    case 'flame': x.beginPath(); x.moveTo(0, -100); x.bezierCurveTo(60, -40, 80, 10, 60, 50); x.quadraticCurveTo(30, 95, 0, 95); x.quadraticCurveTo(-30, 95, -60, 50); x.bezierCurveTo(-80, 10, -30, -10, -20, -60); x.quadraticCurveTo(-5, -30, 0, -100); x.fill(); x.shadowColor = 'transparent'; x.fillStyle = '#FFD45A'; x.beginPath(); x.moveTo(0, 10); x.quadraticCurveTo(30, 40, 20, 70); x.quadraticCurveTo(0, 85, -20, 70); x.quadraticCurveTo(-30, 40, 0, 10); x.fill(); break;
    case 'hands': for (const s of [-1, 1]) { x.save(); x.scale(s, 1); rr(14, -30, 60, 100, 26); x.fill(); for (let i = 0; i < 4; i++) { rr(16 + i * 15, -80 + Math.abs(i - 1.5) * 8, 12, 60, 6); x.fill(); } x.restore(); } break;
    case 'person': x.beginPath(); x.arc(0, -50, 36, 0, Math.PI * 2); x.fill(); rr(-62, 0, 124, 96, 40); x.fill(); x.fillStyle = '#1F4D49'; rr(-32, 20, 64, 60, 10); x.fill(); break;
    case 'bun': x.beginPath(); x.ellipse(0, -10, 90, 64, 0, Math.PI, 0); x.fill(); rr(-92, 2, 184, 20, 10); x.fill(); rr(-92, 30, 184, 12, 6); x.fill(); rr(-86, 50, 172, 30, 14); x.fill(); break;
    case 'grill': rr(-90, -30, 180, 110, 16); x.fill(); x.fillStyle = '#1F4D49'; for (let i = 0; i < 4; i++) { x.beginPath(); x.arc(-60 + i * 40, 50, 9, 0, Math.PI * 2); x.fill(); } x.fillStyle = '#FF8A2A'; for (const dx of [-40, 0, 40]) { x.beginPath(); x.moveTo(dx, -50); x.quadraticCurveTo(dx + 16, -70, dx, -96); x.quadraticCurveTo(dx - 16, -70, dx, -50); x.fill(); } break;
    case 'island': rr(-95, -10, 190, 30, 10); x.fill(); rr(-85, 20, 170, 70, 10); x.fill(); x.fillStyle = '#1F4D49'; rr(-70, 34, 60, 44, 6); x.fill(); rr(10, 34, 60, 44, 6); x.fill(); x.fillStyle = '#F0B060'; x.beginPath(); x.ellipse(0, -30, 44, 30, 0, Math.PI, 0); x.fill(); break;
    case 'register': rr(-80, -20, 160, 110, 16); x.fill(); x.beginPath(); x.moveTo(-60, -20); x.lineTo(-40, -80); x.lineTo(40, -80); x.lineTo(60, -20); x.fill(); x.fillStyle = '#1F4D49'; for (let j = 0; j < 2; j++) for (let i = 0; i < 4; i++) { rr(-56 + i * 30, 4 + j * 28, 20, 18, 4); x.fill(); } break;
    case 'car': rr(-100, -10, 200, 60, 22); x.fill(); x.beginPath(); x.moveTo(-60, -10); x.lineTo(-36, -60); x.lineTo(40, -60); x.lineTo(66, -10); x.fill(); x.fillStyle = '#1F4D49'; for (const dx of [-55, 55]) { x.beginPath(); x.arc(dx, 50, 24, 0, Math.PI * 2); x.fill(); } x.fillStyle = '#E3E6E9'; for (const dx of [-55, 55]) { x.beginPath(); x.arc(dx, 50, 10, 0, Math.PI * 2); x.fill(); } break;
    case 'neon': x.lineWidth = 16; x.beginPath(); x.roundRect(-96, -66, 192, 132, 24); x.stroke(); const st = (cx, cy, R) => { x.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5; const q = i % 2 ? R * 0.45 : R; x.lineTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q); } x.closePath(); x.fill(); }; st(0, 0, 46); break;
    default: x.beginPath(); x.arc(0, 0, 60, 0, Math.PI * 2); x.fill();
  }
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// 무쇠 철판(길들인 얼룩)
export function texGriddle() {
  const W = 512, H = 256;
  const [c, x] = canvas(W, H);
  const r = rng(13);
  x.fillStyle = '#3A3532'; x.fillRect(0, 0, W, H);
  for (let i = 0; i < 160; i++) {
    x.strokeStyle = r() < 0.5 ? `rgba(20,14,10,${0.15 + r() * 0.25})` : `rgba(110,90,70,${0.05 + r() * 0.08})`;
    x.lineWidth = 2 + r() * 10;
    const y = r() * H, x0 = r() * W;
    x.beginPath(); x.moveTo(x0, y); x.bezierCurveTo(x0 + 60, y + (r() - 0.5) * 20, x0 + 120, y + (r() - 0.5) * 20, x0 + 200 * r(), y + (r() - 0.5) * 30); x.stroke();
  }
  for (let i = 0; i < 40; i++) { // 기름 반짝 자국
    const gx = r() * W, gy = r() * H, rad = 10 + r() * 40;
    const g = x.createRadialGradient(gx, gy, 1, gx, gy, rad);
    g.addColorStop(0, 'rgba(60,40,25,0.5)'); g.addColorStop(1, 'rgba(60,40,25,0)');
    x.fillStyle = g; x.fillRect(gx - rad, gy - rad, rad * 2, rad * 2);
  }
  return tex(c);
}

// 쓸린 스테인리스 거칠기(가로로 늘인 잡음)
export function texBrushed() {
  const W = 256, H = 256;
  const [c, x] = canvas(W, H);
  const r = rng(17);
  x.fillStyle = '#7a7a7a'; x.fillRect(0, 0, W, H);
  for (let i = 0; i < 900; i++) {
    const v = Math.round(90 + r() * 90);
    x.fillStyle = `rgba(${v},${v},${v},0.35)`;
    x.fillRect(r() * W - 40, r() * H, 40 + r() * 160, 1);
  }
  return tex(c, { srgb: false });
}

// 고무 바닥 매트(구멍 뚫린 무늬)
export function texMat() {
  const S = 256;
  const [c, x] = canvas(S, S);
  x.fillStyle = '#6e4c38'; x.fillRect(0, 0, S, S); // 갈색 고무(리뷰 1: 검은 매트가 바닥 구멍처럼 보였음)
  for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
    const cx = i * 32 + 16 + (j % 2 ? 16 : 0), cy = j * 32 + 16;
    x.fillStyle = '#4a3122'; x.beginPath(); x.ellipse(cx % S, cy, 8, 8, 0, 0, Math.PI * 2); x.fill();
    x.strokeStyle = 'rgba(255,255,255,0.07)'; x.lineWidth = 1.5; x.beginPath(); x.arc(cx % S, cy - 1, 9, Math.PI * 1.1, Math.PI * 1.9); x.stroke();
  }
  return tex(c);
}

// 창 밖 하늘 카드(하늘색 → 옅은 크림, 먼 나무 실루엣)
export function texSky(seed = 1) {
  const W = 512, H = 256;
  const [c, x] = canvas(W, H);
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#BFDDF2'); g.addColorStop(0.65, '#E8F1F2'); g.addColorStop(1, '#FFF7E6');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  const r = rng(seed);
  for (let i = 0; i < 4; i++) { // 구름
    const cx = r() * W, cy = 30 + r() * 60;
    for (let k = 0; k < 5; k++) { const gg = x.createRadialGradient(cx + k * 22, cy + (k % 2) * 6, 2, cx + k * 22, cy, 40); gg.addColorStop(0, 'rgba(255,255,255,0.8)'); gg.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gg; x.fillRect(cx + k * 22 - 40, cy - 40, 80, 80); }
  }
  for (let i = 0; i < 14; i++) { // 나무
    const cx = r() * W, cy = H - 30 - r() * 40, rad = 30 + r() * 40;
    const gg = x.createRadialGradient(cx, cy, 4, cx, cy, rad);
    gg.addColorStop(0, 'rgba(130,165,110,0.75)'); gg.addColorStop(1, 'rgba(150,180,130,0)');
    x.fillStyle = gg; x.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
  }
  x.fillStyle = 'rgba(200,190,170,0.5)'; x.fillRect(0, H - 22, W, 22);
  return tex(c);
}

// 아스팔트(+ 차선 화살표는 따로)
export function texAsphalt() {
  const S = 512;
  const [c, x] = canvas(S, S);
  const r = rng(19);
  x.fillStyle = '#6d6a66'; x.fillRect(0, 0, S, S);
  speckle(x, S, S, 30000, r, '#3a3836', 1.5, 0.25);
  speckle(x, S, S, 9000, r, '#9a958d', 1.2, 0.25);
  for (let i = 0; i < 12; i++) { x.strokeStyle = 'rgba(40,38,36,0.25)'; x.lineWidth = 2 + r() * 3; x.beginPath(); let px = r() * S, py = r() * S; x.moveTo(px, py); for (let s = 0; s < 6; s++) { px += (r() - 0.5) * 50; py += r() * 30; x.lineTo(px, py); } x.stroke(); }
  return tex(c);
}
// 보도 판석
export function texPaving() {
  const S = 512;
  const [c, x] = canvas(S, S);
  const r = rng(29);
  x.fillStyle = '#b9ad9c'; x.fillRect(0, 0, S, S);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
    x.fillStyle = jitterHex('#d8cdbb', 0.05, r);
    x.fillRect(i * 128 + 3, j * 128 + 3, 122, 122);
  }
  speckle(x, S, S, 6000, r, '#7d7363', 1.3, 0.1);
  return tex(c);
}
// 노랑·검정 빗금 띠(지을 자리 테두리)
export function texTape() {
  const [c, x] = canvas(128, 32);
  x.fillStyle = '#F2B33D'; x.fillRect(0, 0, 128, 32);
  x.fillStyle = '#2b2622';
  for (let i = -2; i < 8; i++) { x.beginPath(); x.moveTo(i * 24, 32); x.lineTo(i * 24 + 12, 32); x.lineTo(i * 24 + 44, 0); x.lineTo(i * 24 + 32, 0); x.fill(); }
  return tex(c);
}
// 부드러운 둥근 그림자 얼룩 / 연기·먼지 알갱이
export function texBlob() {
  const [c, x] = canvas(128, 128);
  const g = x.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.45, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  return t;
}
export function texSoft() {
  const [c, x] = canvas(64, 64);
  const g = x.createRadialGradient(32, 32, 1, 32, 32, 31);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.5, 'rgba(255,255,255,0.4)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
// 바깥 땅(가운데에서 바탕색으로 사라짐)
export function texGround() {
  const S = 512;
  const [c, x] = canvas(S, S);
  const r = rng(37);
  // 리뷰 2: 바깥 땅이 주방 바닥과 거의 같은 색(220,206,178 대 219,206,182)이라 가게가 떠 보이지 않았음 → 차갑고 어두운 회녹색
  x.fillStyle = '#8d8c7a'; x.fillRect(0, 0, S, S);
  speckle(x, S, S, 9000, r, '#6a6a58', 2, 0.14);
  speckle(x, S, S, 4000, r, '#5f7452', 2.5, 0.14);
  return tex(c);
}
// 창으로 드는 빛 기둥(아래로 옅어짐)
export function texShaft() {
  const [c, x] = canvas(64, 256);
  const g = x.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, 'rgba(255,244,215,0.9)'); g.addColorStop(1, 'rgba(255,244,215,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 256);
  const h = x.createLinearGradient(0, 0, 64, 0);
  h.addColorStop(0, 'rgba(0,0,0,1)'); h.addColorStop(0.2, 'rgba(0,0,0,0)'); h.addColorStop(0.8, 'rgba(0,0,0,0)'); h.addColorStop(1, 'rgba(0,0,0,1)');
  x.globalCompositeOperation = 'destination-out'; x.fillStyle = h; x.fillRect(0, 0, 64, 256);
  return new THREE.CanvasTexture(c);
}
// 화면 뒤 바탕(위 #F3E4CC → 아래 #E9C9A0)
export function texBackdrop() {
  const [c, x] = canvas(4, 256);
  const g = x.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#F3E4CC'); g.addColorStop(1, '#E9C9A0');
  x.fillStyle = g; x.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
// 바닥 가운데 둥근 가게 문양(칠한 것처럼 조금 닳음): 청록 고리 + 겨자 고리 + 빵과 별. 글자 없음
export function texFloorLogo() {
  const S = 512;
  const [c, x] = canvas(S, S);
  x.translate(S / 2, S / 2);
  x.fillStyle = 'rgba(47,111,106,0.9)'; x.beginPath(); x.arc(0, 0, 250, 0, Math.PI * 2); x.fill();
  x.fillStyle = 'rgba(242,179,61,0.95)'; x.beginPath(); x.arc(0, 0, 214, 0, Math.PI * 2); x.fill();
  x.fillStyle = 'rgba(31,77,73,0.95)'; x.beginPath(); x.arc(0, 0, 196, 0, Math.PI * 2); x.fill();
  // 바깥 고리 점
  x.fillStyle = 'rgba(255,241,210,0.85)';
  for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; x.beginPath(); x.arc(Math.cos(a) * 232, Math.sin(a) * 232, 6, 0, Math.PI * 2); x.fill(); }
  // 빵(위 빵 돔 + 패티 + 아래 빵)
  x.fillStyle = '#E0A458'; x.beginPath(); x.ellipse(0, -10, 120, 92, 0, Math.PI, 0); x.fill();
  x.fillStyle = '#F7C52B'; x.beginPath(); x.roundRect(-128, -4, 256, 22, 10); x.fill();
  x.fillStyle = '#6B3A26'; x.beginPath(); x.roundRect(-124, 18, 248, 34, 16); x.fill();
  x.fillStyle = '#F0C27F'; x.beginPath(); x.roundRect(-116, 58, 232, 40, 18); x.fill();
  x.fillStyle = '#F7E8C8'; for (const [sx, sy] of [[-50, -60], [-10, -78], [30, -64], [64, -40], [-74, -34], [8, -40]]) { x.beginPath(); x.ellipse(sx, sy, 9, 5, 0.4, 0, Math.PI * 2); x.fill(); }
  // 별(빵 위)
  const st = (cx, cy, R) => { x.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5; const q = i % 2 ? R * 0.45 : R; x.lineTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q); } x.closePath(); x.fill(); };
  x.fillStyle = '#FFF1D2'; st(0, -150, 34);
  // 닳은 자국(군데군데 지움)
  x.globalCompositeOperation = 'destination-out';
  const r = rng(77);
  for (let i = 0; i < 260; i++) { x.fillStyle = `rgba(0,0,0,${0.08 + r() * 0.22})`; x.beginPath(); x.arc((r() - 0.5) * 500, (r() - 0.5) * 500, 2 + r() * 9, 0, Math.PI * 2); x.fill(); }
  const t = tex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}
// 문 위 아이콘(열림: 초록 문 그림, 닫힘: 빨간 금지 막대) — 글자 없음
export function texDoorIcon(open) {
  const [c, x] = canvas(256, 256);
  x.fillStyle = '#1c1a1a'; x.beginPath(); x.roundRect(8, 8, 240, 240, 40); x.fill();
  x.lineCap = 'round'; x.lineJoin = 'round';
  const col = open ? '#6dff8e' : '#ff5a4a';
  x.shadowColor = col; x.shadowBlur = 24; x.strokeStyle = col; x.lineWidth = 14;
  if (open) {
    x.strokeRect(70, 50, 116, 160);
    x.beginPath(); x.moveTo(70, 50); x.lineTo(150, 74); x.lineTo(150, 230); x.lineTo(70, 210); x.stroke();
    x.beginPath(); x.arc(132, 140, 6, 0, Math.PI * 2); x.stroke();
  } else {
    x.beginPath(); x.arc(128, 128, 80, 0, Math.PI * 2); x.stroke();
    x.beginPath(); x.moveTo(72, 128); x.lineTo(184, 128); x.stroke();
  }
  return tex(c);
}

// ---------- 아이템 모양(영웅 크기 ≈ 실제 3.3배) ----------
const C = (hex) => new THREE.Color(hex);
// 패티: 지름 0.40, 높이 0.07, 둥근 가장자리, 씨앗 잡음으로 울퉁불퉁, 가장자리 더 짙게. uv 는 위에서 내려다본 평면(굽기 자국용)
export function pattyGeometry(seed = 3, D = 0.4, H = 0.07, raw = false, segs = 24, rimOnly = false) {
  const R = D / 2, f = 0.022;
  const p = rimOnly ? [[R - f, 0], [R - f * 0.25, f * 0.35], [R, H * 0.5], [R - f * 0.25, H - f * 0.35], [R - f * 1.6, H]] : [[0, 0], [R - f, 0], [R - f * 0.25, f * 0.35], [R, H * 0.5], [R - f * 0.25, H - f * 0.35], [R - f, H], [R * 0.6, H * 1.04], [0, H * 1.06]];
  const g = lathe(p, segs);
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const uv = new Float32Array(pos.count * 2);
  const cIn = C(raw ? '#C2574F' : '#6B3A26'), cRim = C(raw ? '#a8443d' : '#4A2A1C');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const rr = Math.hypot(x, z);
    const a = Math.atan2(z, x);
    const k = 1 + 0.06 * (vnoise(Math.cos(a) * 2 + seed, Math.sin(a) * 2, seed) - 0.5) * 2 + 0.03 * Math.sin(a * 9 + seed);
    pos.setX(i, x * k); pos.setZ(i, z * k);
    pos.setY(i, y + 0.006 * (vnoise(x * 18, z * 18, seed) - 0.5) * (y > H * 0.6 ? 1 : 0));
    const t = Math.min(1, rr / R);
    const rim = Math.pow(t, 3) * 0.85 + (y < H * 0.3 ? 0.3 : 0);
    const n = 0.88 + 0.24 * vnoise(x * 30, y * 30, z * 30 + seed);
    const cc = cIn.clone().lerp(cRim, Math.min(1, rim));
    col[i * 3] = cc.r * n; col[i * 3 + 1] = cc.g * n; col[i * 3 + 2] = cc.b * n;
    uv[i * 2] = x / D + 0.5; uv[i * 2 + 1] = z / D + 0.5;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}
// 버거 부분 모양(각각 바닥 y=0 에서 시작). 조립 장면은 부분을 따로 쓰고, 완성 버거는 합칩니다.
export function bunBottomGeometry(D = 0.46, H = 0.07, segs = 24, lite = false) {
  const R = D / 2;
  // lite: 위 뚜껑(패티에 가려짐)을 빼고 둘레만
  const g = lathe(lite ? [[0, 0], [R - 0.03, 0], [R - 0.008, 0.012], [R, H * 0.55], [R - 0.01, H - 0.008], [R - 0.05, H]] : [[0, 0], [R - 0.03, 0], [R - 0.008, 0.012], [R, H * 0.55], [R - 0.01, H - 0.008], [R - 0.03, H], [0, H]], segs);
  return tint(g, '#E1AB62', { vary: 0.12, scale: 0.044, dark: (x, y) => (y < H * 0.4 ? 0.82 : 1) });
}
export function bunTopGeometry(D = 0.47, H = 0.115, seeds = 22, seed = 5, segs = 24) {
  const R = D / 2;
  const pts = [[0, 0], [R - 0.02, 0], [R - 0.004, 0.012]];
  for (let i = 1; i <= 7; i++) { const a = (i / 7) * (Math.PI / 2); pts.push([R * Math.cos(a) * (1 - 0.02 * Math.sin(a)), 0.012 + (H - 0.012) * Math.sin(a)]); }
  pts[pts.length - 1][0] = 0;
  const g = lathe(pts, segs);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) { // 살짝 비대칭
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    pos.setY(i, y * (1 + 0.06 * Math.sin(x * 9 + 1) + 0.04 * Math.cos(z * 11)));
  }
  g.computeVertexNormals();
  tint(g, '#CE7C36', { vary: 0.16, scale: 0.04, dark: (x, y) => (y < 0.02 ? 1.36 : 1.1 - 0.21 * (y / H)) });
  const parts = [g];
  const r = rng(seed);
  for (let k = 0; k < seeds; k++) {
    const a = r() * Math.PI * 2, rr = Math.sqrt(r()) * R * 0.78;
    const sx = Math.cos(a) * rr, sz = Math.sin(a) * rr;
    const yy = 0.012 + (H - 0.012) * Math.sqrt(Math.max(0, 1 - (rr / R) ** 2)) * (1 + 0.06 * Math.sin(sx * 9 + 1) + 0.04 * Math.cos(sz * 11));
    const s = new THREE.SphereGeometry(1, 4, 2);
    s.scale(0.012, 0.006, 0.006);
    place(s, sx, yy + 0.002, sz, 0, r() * Math.PI, (r() - 0.5) * 0.6);
    tint(s, '#F7E8C8', { vary: 0.05 });
    parts.push(s);
  }
  return mergeGeometries(parts.map(prep), false);
}
// 치즈 한 장: 둥근 모서리 네모(초타원), 대각선이 빵 지름보다 조금만 길고 네 귀가 패티 가장자리를 따라 아래로 둥글게 처짐.
// 판을 seg × seg 로 쪼개고 매끈한 법선. 처진 끝은 조금 밝게(녹은 느낌). 리뷰 1: 예전엔 귀가 빵 밖으로 30~40 % 뻗어 가시처럼 보였음
export function cheeseGeometry(W = 0.4, R = 0.195, T = 0.012, seg = 8) {
  const g = new THREE.PlaneGeometry(W, W, seg, seg);
  g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const base = C('#EC8B11'), tip = C('#FFC246');
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), z = pos.getZ(i);
    // 네모 → 둥근 모서리(초타원 p=5)
    const m = Math.max(Math.abs(x), Math.abs(z));
    if (m > 1e-6) { const sp = Math.pow(Math.pow(Math.abs(x), 5) + Math.pow(Math.abs(z), 5), 1 / 5); const k = m / sp; x *= k; z *= k; }
    const rr = Math.hypot(x, z);
    const over = Math.max(0, rr - R); // R = 패티 윗면 둥근 가장자리 시작
    // 패티 윗면까지는 평평하게 두고 그 둘레를 넘어서야 모서리가 녹아내립니다.
    const drop = over * (.12 + 16 * over);
    // 처지는 만큼 바깥으로 덜 나가게: 귀 끝이 패티 옆면(0.22) 바깥, 빵 둘레(0.23)를 4 % 쯤만 넘게 걸림
    const pull = over > 0 ? (R + over * 0.85) / rr : 1;
    pos.setXYZ(i, x * pull, -drop, z * pull);
    const t = Math.min(1, over / 0.04);
    const cc = base.clone().lerp(tip, t * 0.7);
    col[i * 3] = cc.r; col[i * 3 + 1] = cc.g; col[i * 3 + 2] = cc.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  // 아래쪽 면(두께 T)
  const back = g.clone(); back.translate(0, -T, 0);
  const idx = back.index.array; for (let i = 0; i < idx.length; i += 3) { const t0 = idx[i]; idx[i] = idx[i + 2]; idx[i + 2] = t0; }
  back.computeVertexNormals();
  // 양면 사이의 옆선을 이어 가까이에서도 치즈가 두 장으로 갈라지지 않게 합니다.
  const rim = new THREE.BufferGeometry(), coords = [], colors = [], indices = [];
  const n = seg + 1, corners = [0, seg, n * n - 1, seg * n];
  for (let side = 0; side < 4; side++) for (let j = 0; j < seg; j++) {
    const i = corners[side] + [1, n, -1, -n][side] * j;
    const a = coords.length / 3, b = (a + 2) % (8 * seg);
    coords.push(pos.getX(i), pos.getY(i), pos.getZ(i), pos.getX(i), pos.getY(i) - T, pos.getZ(i));
    for (const shade of [1, .76]) colors.push(col[i * 3] * shade, col[i * 3 + 1] * shade, col[i * 3 + 2] * shade);
    indices.push(a, b, b + 1, a, b + 1, a + 1);
  }
  rim.setAttribute('position', new THREE.Float32BufferAttribute(coords, 3));
  rim.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  rim.setIndex(indices);
  rim.computeVertexNormals();
  return mergeGeometries([prep(g), prep(back), prep(rim)], false);
}
// 양상추의 넓은 굴곡 사이에 작은 주름을 둡니다.
export function lettuceGeometry(R = 0.21, seg = 44) {
  const g = new THREE.RingGeometry(R * 0.3, R, seg, 2);
  g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const c1 = C('#4E9D23'), c2 = C('#B3D955');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const a = Math.atan2(z, x), rr = Math.hypot(x, z);
    const t = (rr - R * 0.3) / (R * 0.7);
    const wob = 1 + 0.044 * Math.sin(a * 7) + 0.026 * Math.sin(a * 13 + 1);
    pos.setX(i, x * (t > 0.6 ? wob : 1)); pos.setZ(i, z * (t > 0.6 ? wob : 1));
    pos.setY(i, t * t * (0.011 * Math.sin(a * 8) + .007 * Math.sin(a * 13 + 2) - 0.009));
    const cc = c1.clone().lerp(c2, 0.5 + 0.5 * Math.sin(a * 13 + 0.6) * t);
    col[i * 3] = cc.r; col[i * 3 + 1] = cc.g; col[i * 3 + 2] = cc.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  // 양면처럼 보이게 아래로 살짝 두께
  const back = g.clone(); back.scale(1, 1, 1); back.translate(0, -0.006, 0);
  const idx = back.index.array; for (let i = 0; i < idx.length; i += 3) { const t0 = idx[i]; idx[i] = idx[i + 2]; idx[i + 2] = t0; }
  back.computeVertexNormals();
  return mergeGeometries([prep(g), prep(back)], false);
}
// 조립 장면에서 날아오는 양상추 한 장(리뷰 2: 구멍 난 평평한 별 모양이 빵보다 넓어 파인애플·꽃처럼 보였음).
// 구멍 없는 잎, 가장자리는 잔주름 + 위아래로 크게 물결(둘레 7번), 가운데 밝은 잎맥 색, 반지름은 빵(0.23)보다 작게
export function lettuceLeafGeometry(R = 0.2, seg = 96, rings = 10) {
  const g = new THREE.CircleGeometry(R, seg);
  // CircleGeometry 는 고리가 하나라 안쪽에 점을 더 넣으려고 RingGeometry(안 반지름 아주 작게)를 씀
  const r = new THREE.RingGeometry(R * 0.04, R, seg, rings);
  g.dispose();
  r.rotateX(-Math.PI / 2);
  const pos = r.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const dark = C('#5E9E2C'), mid = C('#8CC545'), light = C('#D2EC9A');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const a = Math.atan2(z, x), rr = Math.hypot(x, z);
    const t = rr / R;
    const rim = t < 0.55 ? 0 : ((t - 0.55) / 0.45) ** 2; // 물결은 가장자리 띠에만(가운데까지 이어지면 별 모양 줄이 생김)
    const ruffle = 1 + (0.025 * Math.sin(a * 11 + 0.4) + 0.015 * Math.sin(a * 19 + 1)) * rim; // 둥근 잔물결 가장자리(밖으로 4 % 안)
    pos.setX(i, x * ruffle * 0.97); pos.setZ(i, z * ruffle * 0.97);
    const wave = 0.022 * Math.sin(a * 11 + 0.4) + 0.01 * Math.sin(a * 4 + 2);
    pos.setY(i, rim * wave + 0.014 * (1 - t * t) - 0.004);
    // 가운데 밝고 가장자리로 갈수록 진한 두 톤(물결 마루가 조금 더 밝음). 뾰족한 잎맥 줄은 별처럼 보여서 뺌
    const crest = 0.5 + 0.5 * Math.sin(a * 11 + 0.4);
    const cc = light.clone().lerp(mid, Math.min(1, t * 1.6)).lerp(dark, Math.max(0, t - 0.55) * 1.6 * (0.6 + 0.4 * (1 - crest)));
    col[i * 3] = cc.r; col[i * 3 + 1] = cc.g; col[i * 3 + 2] = cc.b;
  }
  r.setAttribute('color', new THREE.BufferAttribute(col, 3));
  r.computeVertexNormals();
  const back = r.clone(); back.translate(0, -0.006, 0);
  const idx = back.index.array; for (let i = 0; i < idx.length; i += 3) { const t0 = idx[i]; idx[i] = idx[i + 2]; idx[i + 2] = t0; }
  back.computeVertexNormals();
  return mergeGeometries([prep(r), prep(back)], false);
}
// 조립 중에는 과육과 씨방이 보입니다. 빵으로 덮은 뒤에는 붉은 가장자리만 남깁니다.
function tomatoSlice(lite) {
  const slice = lathe(lite ? [[.20, 0], [.224, .003], [.226, .014], [.22, .018]] :
    [[0, 0], [.20, 0], [.224, .003], [.226, .014], [.22, .018], [0, .018]], lite ? 20 : 32);
  tint(slice, '#e23a21', { vary: .18, scale: .045, dark: (x, y) => .75 + y * 20 });
  if (lite) return slice;
  const parts = [slice];
  for (let k = 0; k < 5; k++) {
    const a = k * Math.PI * .4;
    const pocket = new THREE.SphereGeometry(1, 12, 4);
    parts.push(tint(place(pocket, .13 * Math.cos(a), .018, .13 * Math.sin(a), 0, -a, 0, .054, .003, .069), '#ff8647'));
    for (let i = -1; i <= 1; ++i) {
      const b = a + i * .24;
      const seed = new THREE.SphereGeometry(1, 6, 3);
      parts.push(tint(place(seed, .128 * Math.cos(b), .021, .128 * Math.sin(b), 0, -b, 0, .011, .002, .006), '#ffe2a1'));
    }
  }
  return mergeGeometries(parts.map(prep));
}
// 완성 버거(지름 0.46, 높이 0.27): 아래 빵 → 패티 → 치즈 → 양상추 → 토마토 → 위 빵
// lite: 쌓아 그리는 완성 버거용(수백 개). 둘레 18칸, 가려지는 면 빼기 → 삼각형 약 40 % 덜
export function burgerParts(lite = false) {
  return {
    bottom: bunBottomGeometry(0.46, 0.064, lite ? 18 : 24, lite),
    patty: lite ? pattyRimGeometry(9, 0.44, 0.065) : pattyGeometry(9, 0.44, 0.065),
    cheese: cheeseGeometry(0.415, 0.21, 0.012, lite ? 8 : 12),
    lettuce: lettuceGeometry(0.231, lite ? 40 : 56),
    tomato: tomatoSlice(lite),
    top: bunTopGeometry(0.47, 0.105, 22, 5, lite ? 18 : 24)
  };
}
// 버거 속 패티: 위·아래가 가려지니 둘레 띠만(같은 울퉁불퉁·색)
function pattyRimGeometry(seed, D, H) {
  const g = pattyGeometry(seed, D, H, false, 18, true);
  return g;
}
export const BURGER_STACK = { bottom: 0, patty: 0.062, cheese: 0.14, lettuce: 0.144, tomato: 0.148, top: 0.165 }; // 각 부분 바닥 높이(치즈는 윗면 기준)
// double: 치즈 두 장(치즈 두 장 업그레이드). 두 번째 장은 45° 돌려 귀가 사이사이로 보이게
export function burgerGeometry(double = false) {
  const P = burgerParts(true);
  const list = [];
  const lift = double ? 0.012 : 0;
  for (const [k, g] of Object.entries(P)) { const c = g.clone(); c.translate(0, BURGER_STACK[k] + (BURGER_STACK[k] > BURGER_STACK.cheese ? lift : 0), 0); list.push(prep(c)); }
  if (double) { const c = P.cheese.clone(); c.rotateY(Math.PI / 4); c.translate(0, BURGER_STACK.cheese + lift, 0); list.push(prep(c)); }
  const out = mergeGeometries(list, false);
  out.computeBoundingSphere();
  return out;
}
// 돈 뭉치 0.40 × 0.06 × 0.18(지폐 무늬 uv, 크림색 띠는 uv 구석 한 점)
export function bundleGeometry() {
  const g = prep(RB(0.4, 0.06, 0.18, 0.012, 2));
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) { uv.setXY(i, pos.getX(i) / 0.4 + 0.5, pos.getZ(i) / 0.18 + 0.5); }
  // 옆면은 지폐 끝이 겹친 결(밝기 줄무늬)
  const col = g.attributes.color;
  for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); const k = Math.abs(y) < 0.028 ? 0.9 + 0.1 * Math.sin(y * 900) : 1; col.setXYZ(i, k, k, k); }
  const band = prep(RB(0.075, 0.066, 0.188, 0.006, 1));
  const bu = band.attributes.uv; for (let i = 0; i < bu.count; i++) bu.setXY(i, 0.008, 0.985);
  const out = mergeGeometries([g, band], false);
  out.computeBoundingSphere();
  return out;
}
export function coinGeometry() {
  const g = roundCyl(0.07, 0.018, 0.006, 20);
  g.translate(0, -0.009, 0);
  return prep(tint(g, '#E8B84A', { vary: 0.08, scale: 0.02 }));
}
// 둥근 쟁반(0.8 × 0.6, 들린 테두리)
export function trayGeometry(W = 0.8, D = 0.6) {
  const base = prep(RB(W, 0.035, D, 0.016, 2));
  const parts = [base];
  const lip = 0.03, h = 0.06;
  parts.push(prep(place(RB(W, h, lip, 0.012, 2), 0, h / 2 - 0.005, D / 2 - lip / 2)));
  parts.push(prep(place(RB(W, h, lip, 0.012, 2), 0, h / 2 - 0.005, -D / 2 + lip / 2)));
  parts.push(prep(place(RB(lip, h, D, 0.012, 2), W / 2 - lip / 2, h / 2 - 0.005, 0)));
  parts.push(prep(place(RB(lip, h, D, 0.012, 2), -W / 2 + lip / 2, h / 2 - 0.005, 0)));
  return mergeGeometries(parts, false);
}
