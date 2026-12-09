// 코스 위 작은 물건(라운드·니어핀 두 화면이 같이 씁니다): 골프공, 깃대와 깃발, 컵, 티 마커.
// 그림만 만듭니다. 크기(공 반지름, 깃대 높이)는 예전 값 그대로라 판정·카메라와 어긋나지 않습니다.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const cache = new Map();
const once = (k, f) => (cache.has(k) ? cache.get(k) : (cache.set(k, f()), cache.get(k)));

function tex(cv, srgb = true) {
  const t = new THREE.CanvasTexture(cv);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
function canvas(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  return c;
}
// 높이 그림(회색) → 법선 그림
function heightToNormal(cv, k, wrapX = true) {
  const w = cv.width;
  const h = cv.height;
  const src = cv.getContext('2d').getImageData(0, 0, w, h).data;
  const H = (x, y) => src[(Math.min(h - 1, Math.max(0, y)) * w + ((x + w) % w)) * 4] / 255;
  return canvas(w, h, (g) => {
    const img = g.createImageData(w, h);
    const d = img.data;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const nx = -(H(x + 1, y) - H(x - 1, y)) * k;
        const ny = (H(x, y + 1) - H(x, y - 1)) * k;
        const L = Math.hypot(nx, ny, 1);
        const i = (y * w + x) * 4;
        d[i] = (nx / L * 0.5 + 0.5) * 255;
        d[i + 1] = (ny / L * 0.5 + 0.5) * 255;
        d[i + 2] = (1 / L * 0.5 + 0.5) * 255;
        d[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
  });
}

// 공 딤플: 위도마다 줄 수를 줄여 극지방에서도 둥근 홈이 고르게 깔립니다(구 UV 기준, 1024x512)
function dimpleNormal() {
  return once('dimpleN', () => {
    const W = 1024;
    const Hh = 512;
    const rows = 26;
    const hcv = canvas(W, Hh, (g) => {
      g.fillStyle = '#fff';
      g.fillRect(0, 0, W, Hh);
      for (let j = 0; j <= rows; j++) {
        const v = j / rows;
        const lat = (v - 0.5) * Math.PI;
        const n = Math.max(1, Math.round(rows * 2 * Math.cos(lat)));
        const y = v * Hh;
        const ry = (Hh / rows) * 0.44;
        const rx = Math.min(W / n * 0.46, ry / Math.max(0.12, Math.cos(lat)));
        for (let i = 0; i < n; i++) {
          const x = ((i + (j % 2) * 0.5) / n) * W;
          for (const ox of [-W, 0, W]) {
            g.save();
            g.translate(x + ox, y);
            g.scale(rx / ry, 1);
            const gr = g.createRadialGradient(0, 0, 0, 0, 0, ry);
            gr.addColorStop(0, '#6a6a6a');
            gr.addColorStop(0.75, '#c4c4c4');
            gr.addColorStop(1, '#ffffff');
            g.fillStyle = gr;
            g.beginPath();
            g.arc(0, 0, ry, 0, Math.PI * 2);
            g.fill();
            g.restore();
          }
        }
      }
    });
    const t = tex(heightToNormal(hcv, 3.2), false);
    t.wrapS = THREE.RepeatWrapping;
    return t;
  });
}
// 공 겉: 흰 바탕에 적도 한쪽에 작은 상표와 번호
function ballPrint() {
  return once('ballPrint', () => {
    const t = tex(canvas(1024, 512, (g, w, h) => {
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#1f2a44';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = '900 30px Anton, Impact, sans-serif';
      g.fillText('PCG TOUR', w * 0.25, h * 0.5);
      g.fillStyle = '#d8312b';
      g.font = '900 34px Anton, Impact, sans-serif';
      g.fillText('1', w * 0.75, h * 0.5);
    }));
    return t;
  });
}
const BALL_MATS = new Map();
export function golfBallMaterial(color = '#ffffff') {
  if (!BALL_MATS.has(color)) {
    BALL_MATS.set(color, new THREE.MeshPhysicalMaterial({
      color, map: color === '#ffffff' ? ballPrint() : null, roughness: 0.42, metalness: 0,
      normalMap: dimpleNormal(), normalScale: new THREE.Vector2(0.9, 0.9), clearcoat: 1, clearcoatRoughness: 0.08
    }));
  }
  return BALL_MATS.get(color);
}
// 골프공(반지름은 부르는 쪽 값 그대로)
export function makeGolfBall(r = 0.0214) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 40, 28), golfBallMaterial());
  m.castShadow = true;
  return m;
}

// ───────── 깃대·깃발 ─────────
// 깃발 천 그림: 앞뒤가 모두 바로 읽히도록 뒷면용은 좌우를 뒤집어 그립니다. 가장자리 박음질·깃대 쪽 슬리브.
function flagCanvas(color, num, flip) {
  return canvas(512, 344, (g, w, h) => {
    if (flip) {
      g.translate(w, 0);
      g.scale(-1, 1);
    }
    g.fillStyle = color;
    g.fillRect(0, 0, w, h);
    // 천 결(가는 가로 실)
    for (let y = 0; y < h; y += 3) {
      g.fillStyle = `rgba(0,0,0,${0.025 + (y % 9 === 0 ? 0.02 : 0)})`;
      g.fillRect(0, y, w, 1);
    }
    // 깃대 쪽 슬리브(두 겹 천, 조금 어둡게)
    g.fillStyle = 'rgba(0,0,0,.16)';
    g.fillRect(0, 0, 34, h);
    g.fillStyle = 'rgba(255,255,255,.14)';
    g.fillRect(30, 0, 3, h);
    // 가장자리 박음질
    g.strokeStyle = 'rgba(255,255,255,.55)';
    g.setLineDash([9, 7]);
    g.lineWidth = 2.5;
    g.strokeRect(44, 12, w - 56, h - 24);
    g.setLineDash([]);
    // 홀 번호
    g.fillStyle = 'rgba(255,255,255,.96)';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '400 230px Anton, Impact, sans-serif';
    g.fillText(String(num), w * 0.56, h * 0.53);
    // 끝단 접힘 그늘
    const gr = g.createLinearGradient(w - 40, 0, w, 0);
    gr.addColorStop(0, 'rgba(0,0,0,0)');
    gr.addColorStop(1, 'rgba(0,0,0,.18)');
    g.fillStyle = gr;
    g.fillRect(w - 40, 0, 40, h);
  });
}
// 깃대(유리섬유, 아래 쇠 페룰, 위 마개) + 깃발. 깃발 천은 pivot 안 clothGeo 로 펄럭입니다.
// 돌려주는 값: { group, pivot, clothGeo, clothBase, dispose }. 깃발 높이(2.06)와 깃대 길이(2.3)는 예전과 같습니다.
export function makeFlagstick({ color = '#e23b3b', num = 1, poleH = 2.3, flagY = 2.06 } = {}) {
  const g = new THREE.Group();
  const own = [];
  const white = new THREE.MeshPhysicalMaterial({ color: '#f6f4ee', roughness: 0.28, clearcoat: 0.7, clearcoatRoughness: 0.2 });
  const band = new THREE.MeshPhysicalMaterial({ color, roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.2 });
  const steel = new THREE.MeshStandardMaterial({ color: '#c9ced4', metalness: 1, roughness: 0.28 });
  own.push(white, band, steel);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.0115, 0.0125, poleH - 0.06, 14).translate(0, poleH / 2 + 0.03, 0), white);
  // 색 띠 두 줄(먼 곳에서도 깃대가 보이게)
  const bands = new THREE.Mesh(mergeGeometries([
    new THREE.CylinderGeometry(0.0128, 0.0128, 0.12, 14).translate(0, 1.15, 0),
    new THREE.CylinderGeometry(0.0128, 0.0128, 0.12, 14).translate(0, 1.45, 0),
    new THREE.SphereGeometry(0.016, 14, 10).translate(0, poleH + 0.004, 0)
  ]), band);
  const ferrule = new THREE.Mesh(mergeGeometries([
    new THREE.CylinderGeometry(0.0125, 0.008, 0.06, 14).translate(0, 0.0, 0),
    new THREE.CylinderGeometry(0.0128, 0.0128, 0.014, 14).translate(0, 0.036, 0)
  ]), steel);
  ferrule.position.y = 0.03;
  for (const m of [pole, bands, ferrule]) {
    m.castShadow = true;
    g.add(m);
  }
  // 깃발 천
  const ft = tex(flagCanvas(color, num, false));
  const bt = tex(flagCanvas(color, num, true));
  own.push(ft, bt);
  const clothGeo = new THREE.PlaneGeometry(0.62, 0.42, 16, 8).translate(0.31, 0, 0);
  const clothBase = clothGeo.attributes.position.array.slice();
  const pivot = new THREE.Group();
  pivot.position.y = flagY;
  const front = new THREE.MeshStandardMaterial({ map: ft, roughness: 0.82, side: THREE.FrontSide });
  const back = new THREE.MeshStandardMaterial({ map: bt, roughness: 0.82, side: THREE.BackSide });
  own.push(front, back);
  const c1 = new THREE.Mesh(clothGeo, front);
  const c2 = new THREE.Mesh(clothGeo, back);
  c1.castShadow = true;
  pivot.add(c1, c2);
  g.add(pivot);
  return {
    group: g, pivot, clothGeo, clothBase,
    dispose() {
      g.traverse((o) => { if (o.isMesh && o.geometry !== clothGeo) o.geometry.dispose(); });
      clothGeo.dispose();
      for (const o of own) o.dispose();
    }
  };
}

// ───────── 컵 ─────────
// 위에서 본 컵(지름 10.8cm): 잘린 잔디 가장자리, 흰 플라스틱 라이너 안벽, 어두운 바닥. 땅 위에 덧그린 판입니다.
function cupCanvas() {
  return once('cupTex', () => tex(canvas(256, 256, (g, w) => {
    const c = w / 2;
    const R = w / 2;
    g.clearRect(0, 0, w, w);
    // 잘린 흙 테두리
    g.fillStyle = 'rgba(58,44,30,.9)';
    g.beginPath();
    g.arc(c, c, R * 0.995, 0, Math.PI * 2);
    g.fill();
    // 라이너 윗테(흰 플라스틱)
    g.fillStyle = '#f1efe9';
    g.beginPath();
    g.arc(c, c, R * 0.9, 0, Math.PI * 2);
    g.fill();
    // 안벽: 아래로 갈수록 어두워짐(한쪽은 빛을 받아 밝음)
    const gr = g.createRadialGradient(c - R * 0.12, c - R * 0.18, R * 0.1, c, c, R * 0.84);
    gr.addColorStop(0, '#050505');
    gr.addColorStop(0.55, '#121212');
    gr.addColorStop(0.82, '#5d5b57');
    gr.addColorStop(1, '#d9d6cf');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(c, c, R * 0.84, 0, Math.PI * 2);
    g.fill();
  })));
}
export function makeCup() {
  const m = new THREE.Mesh(new THREE.CircleGeometry(0.062, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({
    map: cupCanvas(), transparent: true, roughness: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4
  }));
  m.renderOrder = 2;
  m.position.y = 0.004;
  m.receiveShadow = true;
  return m;
}

// ───────── 티 마커 ─────────
// 두 가지: 'ball'(큰 플라스틱 공, 딤플·바닥 테) 과 'block'(모서리를 깎은 나무 토막, 윗면에 색 칠).
const MARKER_GEO = new Map();
function markerGeo(style) {
  if (!MARKER_GEO.has(style)) {
    if (style === 'block') {
      const sh = new THREE.Shape();
      const s = 0.075;
      const r = 0.018;
      sh.absarc(s - r, s - r, r, 0, Math.PI / 2);
      sh.absarc(-s + r, s - r, r, Math.PI / 2, Math.PI);
      sh.absarc(-s + r, -s + r, r, Math.PI, Math.PI * 1.5);
      sh.absarc(s - r, -s + r, r, Math.PI * 1.5, Math.PI * 2);
      const body = new THREE.ExtrudeGeometry(sh, { depth: 0.1, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.01, bevelSegments: 3, curveSegments: 5 });
      body.rotateX(-Math.PI / 2).translate(0, 0.012, 0);
      const cap = new THREE.ExtrudeGeometry(sh, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2, curveSegments: 5 });
      cap.rotateX(-Math.PI / 2).translate(0, 0.124, 0);
      MARKER_GEO.set(style, { body, cap });
    } else {
      const body = new THREE.SphereGeometry(0.085, 36, 24).translate(0, 0.095, 0);
      const cap = new THREE.CylinderGeometry(0.05, 0.06, 0.03, 24).translate(0, 0.012, 0);
      MARKER_GEO.set(style, { body, cap });
    }
  }
  return MARKER_GEO.get(style);
}
function woodGrain() {
  return once('woodGrain', () => {
    const t = tex(canvas(256, 256, (g, w, h) => {
      g.fillStyle = '#7a5434';
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 70; i++) {
        const y = (i / 70) * h;
        g.strokeStyle = `rgba(${40 + (i * 37) % 30},${24 + (i * 11) % 14},10,${0.18 + ((i * 53) % 10) / 40})`;
        g.lineWidth = 1 + ((i * 7) % 3);
        g.beginPath();
        g.moveTo(0, y);
        for (let x = 0; x <= w; x += 16) g.lineTo(x, y + Math.sin(x * 0.04 + i) * 2.4 + Math.sin(x * 0.11 + i * 3) * 1.1);
        g.stroke();
      }
    }));
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  });
}
const MARKER_MAT = new Map();
export function makeTeeMarker(color, style = 'ball') {
  const G = markerGeo(style);
  const key = style + color;
  if (!MARKER_MAT.has(key)) {
    MARKER_MAT.set(key, style === 'block'
      ? [new THREE.MeshStandardMaterial({ map: woodGrain(), roughness: 0.78 }), new THREE.MeshPhysicalMaterial({ color, roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.25 })]
      : [new THREE.MeshPhysicalMaterial({ color, roughness: 0.4, normalMap: dimpleNormal(), normalScale: new THREE.Vector2(0.8, 0.8), clearcoat: 1, clearcoatRoughness: 0.1 }), new THREE.MeshStandardMaterial({ color: '#2a2c30', roughness: 0.6 })]);
  }
  const [mb, mc] = MARKER_MAT.get(key);
  const g = new THREE.Group();
  const a = new THREE.Mesh(G.body, mb);
  const b = new THREE.Mesh(G.cap, mc);
  a.castShadow = b.castShadow = true;
  a.receiveShadow = b.receiveShadow = true;
  g.add(a, b);
  return g;
}

// 접지 그림자(부드러운 원판): 작은 물건 발밑에 깔아 떠 보이지 않게 합니다
export function contactShadowTexture() {
  return once('contact', () => tex(canvas(128, 128, (g, w) => {
    const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    r.addColorStop(0, 'rgba(0,0,0,.55)');
    r.addColorStop(0.5, 'rgba(0,0,0,.25)');
    r.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, w, w);
  })));
}
export function makeContactShadow(rx, rz = rx, opacity = 1) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(rx * 2, rz * 2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
    map: contactShadowTexture(), transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
  }));
  m.renderOrder = 1;
  m.position.y = 0.01;
  return m;
}
