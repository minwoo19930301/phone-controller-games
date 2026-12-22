// 테니스 3D 모델: 하드 코트(선 표시), 네트, 경기장(벽·광고 없는 보드·관중석과 관중·조명탑·심판석과 심판·볼 키즈·벤치·전광판),
// 라켓, 공(보송한 노란 공 + 솔기), 그림자, 꼬리. 사람은 공통 키트(/common/human.js), 선수는 athlete.js.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { makeHuman, makeCrowd, rng as kitRng } from '/common/human.js';
import { COURT, BALL_R, netH } from './physics.js';
import { HAND_TO_HEAD } from './motion.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const BALL_VIS = BALL_R * 1.7; // 중계 화면에서 잘 보이게 조금 키워 그립니다

// ---------- 텍스처 도우미 ----------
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
function hash(x, y, s = 0) {
  let h = (x * 374761393 + y * 668265263 + s * 982451653) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const std = (color, roughness = 0.6, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra });
export function shade(hex, k) {
  const c = new THREE.Color(hex);
  if (k >= 0) c.lerp(new THREE.Color('#ffffff'), k);
  else c.lerp(new THREE.Color('#000000'), -k);
  return `#${c.getHexString()}`;
}

export const glowTex = tex(canvas(128, 128, (g, w, h) => {
  const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.25, 'rgba(255,255,255,.55)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, w, h);
}));
const blobTex = tex(canvas(128, 128, (g, w, h) => {
  const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  r.addColorStop(0, 'rgba(0,0,0,.6)');
  r.addColorStop(0.5, 'rgba(0,0,0,.3)');
  r.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, w, h);
}));

// 작은 잡음 타일(아크릴 코트 표면의 미세한 알갱이)로 노멀맵을 만듭니다.
function grainNormal(size, strength, seed) {
  const hgt = new Float32Array(size * size);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) hgt[j * size + i] = hash(i, j, seed);
  // 살짝 흐리게
  const blur = new Float32Array(size * size);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      let s = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) s += hgt[((j + dj + size) % size) * size + ((i + di + size) % size)];
      blur[j * size + i] = s / 9;
    }
  }
  const c = canvas(size, size, (g) => {
    const img = g.createImageData(size, size);
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        const h = (x, y) => blur[((y + size) % size) * size + ((x + size) % size)];
        const dx = (h(i + 1, j) - h(i - 1, j)) * strength;
        const dy = (h(i, j + 1) - h(i, j - 1)) * strength;
        const l = Math.hypot(dx, dy, 1);
        const k = (j * size + i) * 4;
        img.data[k] = ((-dx / l) * 0.5 + 0.5) * 255;
        img.data[k + 1] = ((dy / l) * 0.5 + 0.5) * 255;
        img.data[k + 2] = ((1 / l) * 0.5 + 0.5) * 255;
        img.data[k + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
  });
  return tex(c, false, true);
}

// 회색 높이 그림(밝을수록 튀어나옴)을 이음매 없는 노멀맵으로 바꿉니다.
function heightNormal(c, strength) {
  const { width: w, height: h } = c;
  const src = c.getContext('2d').getImageData(0, 0, w, h).data;
  const at = (x, y) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  return tex(canvas(w, h, (g) => {
    const img = g.createImageData(w, h);
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const dx = (at(i + 1, j) - at(i - 1, j)) * strength;
        const dy = (at(i, j + 1) - at(i, j - 1)) * strength;
        const l = Math.hypot(dx, dy, 1);
        const k = (j * w + i) * 4;
        img.data[k] = ((-dx / l) * 0.5 + 0.5) * 255;
        img.data[k + 1] = ((dy / l) * 0.5 + 0.5) * 255;
        img.data[k + 2] = ((1 / l) * 0.5 + 0.5) * 255;
        img.data[k + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
  }), false, true);
}

// 뒷벽: 색 그림과 같은 64px 간격의 콘크리트 판(이음 홈, 거푸집 구멍, 잔 알갱이)
function wallSurface() {
  const r = rng(11);
  const height = canvas(256, 320, (g, w, h) => {
    g.fillStyle = '#808080';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 7000; i++) {
      const v = Math.floor(90 + r() * 76);
      g.fillStyle = `rgba(${v},${v},${v},.55)`;
      const s = 1 + r() * 2.5;
      g.fillRect(r() * w, r() * h, s, s);
    }
    for (let x = 0; x <= w; x += 64) {
      for (const [half, v] of [[4, 100], [3, 66], [1.5, 30]]) {
        g.fillStyle = `rgb(${v},${v},${v})`;
        g.fillRect(x - half, 0, half * 2, h);
      }
      for (const y of [40, h - 56]) {
        g.fillStyle = '#303030';
        for (const dx of [13, 51]) {
          g.beginPath();
          g.arc(x + dx, y, 3, 0, Math.PI * 2);
          g.fill();
        }
      }
    }
    g.fillStyle = '#404040';
    g.fillRect(0, h - 16, w, 2);
  });
  const rough = canvas(128, 128, (g, w, h) => {
    g.fillStyle = 'rgb(200,200,200)';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) {
      const v = Math.floor(165 + r() * 75);
      g.fillStyle = `rgba(${v},${v},${v},.5)`;
      g.fillRect(r() * w, r() * h, 1 + r() * 5, 1 + r() * 5);
    }
  });
  return { normalMap: heightNormal(height, 2.4), roughnessMap: tex(rough, false, true) };
}

// ================================================================
// 코트
// ================================================================
const PX = 100; // 1m = 100px
export const GROUND = { w: 20.48, l: 40.96 }; // 옆벽~옆벽, 뒷벽~뒷벽

function paintCourt() {
  const W = Math.round(GROUND.w * PX);
  const H = Math.round(GROUND.l * PX);
  return canvas(W, H, (g) => {
    const X = (x) => (x + GROUND.w / 2) * PX;
    const Z = (z) => (z + GROUND.l / 2) * PX;
    // 바깥(초록)
    const out = g.createLinearGradient(0, 0, W, 0);
    out.addColorStop(0, '#315f4b');
    out.addColorStop(0.5, '#386d54');
    out.addColorStop(1, '#315f4b');
    g.fillStyle = out;
    g.fillRect(0, 0, W, H);
    // 안쪽(파랑): 복식 사이드라인 바깥 가장자리까지
    const hwD = COURT.halfWD;
    const hl = COURT.halfL;
    const inG = g.createLinearGradient(X(-hwD), 0, X(hwD), 0);
    inG.addColorStop(0, '#234f77');
    inG.addColorStop(0.5, '#296690');
    inG.addColorStop(1, '#234f77');
    g.fillStyle = inG;
    g.fillRect(X(-hwD), Z(-hl), hwD * 2 * PX, hl * 2 * PX);
    // 잔 알갱이와 롤러 자국
    const r = rng(7);
    for (let i = 0; i < 26000; i++) {
      const x = r() * W;
      const y = r() * H;
      const a = 0.025 + r() * 0.05;
      g.fillStyle = r() < 0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`;
      g.fillRect(x, y, 1 + r() * 2, 1 + r() * 2);
    }
    g.globalAlpha = 0.014;
    for (let i = 0; i < 70; i++) {
      g.fillStyle = r() < 0.5 ? '#ffffff' : '#000000';
      g.fillRect(r() * W, 0, 18 + r() * 60, H);
    }
    g.globalAlpha = 1;
    // 많이 밟는 곳(베이스라인 뒤 가운데)은 조금 밝게 닳았습니다.
    for (const z of [hl + 1.0, -hl - 1.0]) {
      const gr = g.createRadialGradient(X(0), Z(z), 0, X(0), Z(z), 3.4 * PX);
      gr.addColorStop(0, 'rgba(255,255,255,0.07)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(X(-5), Z(z - 4), 10 * PX, 8 * PX);
    }
    // 선(바깥 가장자리가 코트 경계): 사이드·서비스 5cm, 베이스라인 10cm
    g.fillStyle = '#f4f6f2';
    const lw = 0.05 * PX;
    const bw = 0.1 * PX;
    const vline = (x, z0, z1, w = lw) => g.fillRect(X(x) - (x > 0 ? w : x < 0 ? 0 : w / 2), Z(z0), w, (z1 - z0) * PX);
    const hline = (z, x0, x1, w = lw) => g.fillRect(X(x0), Z(z) - (z > 0 ? w : 0), (x1 - x0) * PX, w);
    for (const s of [-1, 1]) {
      vline(s * COURT.halfWD, -hl, hl);
      vline(s * COURT.halfWS, -hl, hl);
      hline(s * hl, -hwD, hwD, bw);
      // 서비스 라인(바깥 가장자리가 6.40m)
      const sz = s * COURT.svc;
      g.fillRect(X(-COURT.halfWS), Z(sz) - (s > 0 ? lw : 0), COURT.halfWS * 2 * PX, lw);
      // 센터 마크(베이스라인에서 안쪽으로 10cm)
      g.fillRect(X(0) - lw / 2, s > 0 ? Z(hl) - bw - 0.1 * PX : Z(-hl) + bw, lw, 0.1 * PX);
    }
    // 센터 서비스 라인
    g.fillRect(X(0) - lw / 2, Z(-COURT.svc), lw, COURT.svc * 2 * PX);
    // 베이스라인 뒤 대회 표시(광고 없음)
    g.save();
    g.fillStyle = 'rgba(255,255,255,0.13)';
    g.font = `400 ${Math.round(1.25 * PX)}px Anton, Impact, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const s of [-1, 1]) {
      g.save();
      g.translate(X(0), Z(s * (hl + 4.6)));
      g.fillText('PCG OPEN', 0, 0);
      g.restore();
    }
    g.restore();
  });
}

export function makeCourt() {
  const group = new THREE.Group();
  const map = tex(paintCourt());
  map.anisotropy = 16;
  const normalMap = grainNormal(256, 2.2, 3);
  normalMap.repeat.set(GROUND.w / 2.5, GROUND.l / 2.5);
  const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.82, metalness: 0, normalMap, normalScale: new THREE.Vector2(0.35, 0.35) });
  const geo = new THREE.PlaneGeometry(GROUND.w, GROUND.l, 1, 1).rotateX(-Math.PI / 2);
  const ground = new THREE.Mesh(geo, mat);
  ground.receiveShadow = true;
  group.add(ground);
  return group;
}

// ================================================================
// 네트
// ================================================================
const netTex = (() => {
  const t = tex(canvas(64, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = 'rgba(24,26,28,0.95)';
    g.lineWidth = 5;
    g.strokeRect(0, 0, w, h);
    // 매듭
    g.fillStyle = 'rgba(14,16,18,1)';
    for (const [x, y] of [[0, 0], [w, 0], [0, h], [w, h]]) {
      g.beginPath();
      g.arc(x, y, 4.5, 0, Math.PI * 2);
      g.fill();
    }
  }), true, true);
  return t;
})();

export function makeNet() {
  const group = new THREE.Group();
  const span = COURT.postX + 0.03;
  // 그물: 위 가장자리가 네트 높이 곡선을 따라가는 띠
  const seg = 80;
  const pos = [];
  const uv = [];
  const idx = [];
  const cell = 0.045;
  for (let i = 0; i <= seg; i++) {
    const x = -span + (2 * span * i) / seg;
    const top = netH(x) - 0.035;
    pos.push(x, 0.03, 0, x, top, 0);
    uv.push((x + span) / cell, 0.03 / cell, (x + span) / cell, top / cell);
    if (i < seg) {
      const a = i * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const ngeo = new THREE.BufferGeometry();
  ngeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  ngeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  ngeo.setIndex(idx);
  ngeo.computeVertexNormals();
  const mesh = new THREE.Mesh(ngeo, new THREE.MeshStandardMaterial({
    map: netTex, transparent: true, side: THREE.DoubleSide, roughness: 0.9, depthWrite: false, alphaTest: 0.02
  }));
  mesh.renderOrder = 2;
  group.add(mesh);
  // 윗 테이프(흰 띠, 앞뒤로 감쌈)와 아래 끈
  const band = (y0f, y1f, color, thick, rough) => {
    const p = [];
    const ix = [];
    const n = [];
    for (let i = 0; i <= seg; i++) {
      const x = -span + (2 * span * i) / seg;
      const y0 = y0f(x);
      const y1 = y1f(x);
      for (const z of [thick, -thick]) {
        p.push(x, y0, z, x, y1, z);
        n.push(0, 0, Math.sign(z), 0, 0, Math.sign(z));
      }
    }
    for (let i = 0; i < seg; i++) {
      const a = i * 4;
      const b = a + 4;
      ix.push(a, b, a + 1, a + 1, b, b + 1);
      ix.push(a + 2, a + 3, b + 2, a + 3, b + 3, b + 2);
      ix.push(a + 1, b + 1, a + 3, a + 3, b + 1, b + 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
    geo.setIndex(ix);
    const m = new THREE.Mesh(geo, std(color, rough));
    m.castShadow = true;
    return m;
  };
  group.add(band((x) => netH(x) - 0.06, (x) => netH(x) + 0.006, '#f5f5f0', 0.012, 0.6));
  group.add(band(() => 0.0, () => 0.035, '#20262c', 0.008, 0.9));
  // 센터 스트랩
  const strap = new THREE.Mesh(new THREE.BoxGeometry(0.05, COURT.netC, 0.03), std('#f5f5f0', 0.6));
  strap.position.set(0, COURT.netC / 2, 0);
  strap.castShadow = true;
  group.add(strap);
  const anchor = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.02, 0.12), std('#30353a', 0.5, { metalness: 0.6 }));
  anchor.position.set(0, 0.01, 0);
  group.add(anchor);
  // 포스트: 둥근 기둥 + 윗마개 + 줄감개
  const postMat = new THREE.MeshPhysicalMaterial({ color: '#1f4a35', roughness: 0.35, metalness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.3 });
  for (const s of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.042, COURT.netP + 0.02, 18), postMat);
    post.position.set(s * (COURT.postX + 0.04), (COURT.netP + 0.02) / 2, 0);
    post.castShadow = true;
    group.add(post);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.044, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), postMat);
    cap.position.set(post.position.x, COURT.netP + 0.02, 0);
    group.add(cap);
    if (s > 0) {
      const wind = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.09, 0.07), std('#b8bcc2', 0.3, { metalness: 0.9 }));
      wind.position.set(post.position.x + 0.05, 0.75, 0);
      group.add(wind);
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.12, 8).rotateZ(Math.PI / 2), std('#b8bcc2', 0.3, { metalness: 0.9 }));
      handle.position.set(post.position.x + 0.12, 0.75, 0.03);
      group.add(handle);
    }
  }
  // 네트 줄(케이블)
  const cablePts = [];
  for (let i = 0; i <= 40; i++) {
    const x = -span + (2 * span * i) / 40;
    cablePts.push(V(x, netH(x) - 0.012, 0));
  }
  const cable = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cablePts), 80, 0.0045, 6), std('#d7d9dc', 0.4, { metalness: 0.7 }));
  group.add(cable);
  return group;
}

// ================================================================
// 경기장
// ================================================================
// 글자 네 개(글자 + 50px + 점 + 50px 씩)를 먼저 재서 캔버스 폭을 그 길이에 맞춥니다.
// 반복해서 흐를 때 이음매에서 단어가 잘리지 않고, 마지막 점 뒤 간격도 다른 곳과 같습니다.
// 폭이 2048 이 아니므로 쓰는 쪽은 image.width 로 반복 수를 맞춥니다(mkBoard).
const BOARD_FONT = '400 74px Anton, Impact, sans-serif';
function boardTex(text, sub, hue) {
  const items = [text, sub, text, sub];
  const mg = document.createElement('canvas').getContext('2d');
  mg.font = BOARD_FONT;
  const widths = items.map((t) => mg.measureText(t).width);
  const W = Math.ceil(widths.reduce((a, w) => a + w + 100, 0));
  const c = canvas(W, 128, (g, w, h) => {
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, `hsl(${hue},55%,16%)`);
    bg.addColorStop(1, `hsl(${hue},60%,9%)`);
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    // LED 점
    g.fillStyle = 'rgba(255,255,255,0.03)';
    for (let y = 2; y < h; y += 5) for (let x = 2; x < w; x += 5) g.fillRect(x, y, 2, 2);
    g.textBaseline = 'middle';
    g.font = BOARD_FONT;
    let x = 0;
    items.forEach((t, i) => {
      g.fillStyle = i % 2 ? `hsl(${hue},80%,70%)` : '#f4f6fb';
      g.fillText(t, x, h / 2 + 4);
      x += widths[i] + 50;
      g.fillStyle = `hsl(${(hue + 40) % 360},90%,62%)`;
      g.beginPath();
      g.arc(x, h / 2, 9, 0, Math.PI * 2);
      g.fill();
      x += 50;
    });
  });
  const t = tex(c, true, true);
  return t;
}

function scoreboardCanvas() {
  return canvas(1024, 512, () => {});
}
function drawScoreboard(c, info) {
  const g = c.getContext('2d');
  const w = c.width;
  const h = c.height;
  g.fillStyle = '#05070c';
  g.fillRect(0, 0, w, h);
  const grad = g.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#0d1424');
  grad.addColorStop(1, '#070a12');
  g.fillStyle = grad;
  g.fillRect(12, 12, w - 24, h - 24);
  g.fillStyle = '#c9f24a';
  g.font = '400 54px Anton, Impact, sans-serif';
  g.textBaseline = 'middle';
  g.fillText('PCG OPEN', 44, 70);
  g.fillStyle = '#7d8aa6';
  g.font = '800 34px "Pretendard Variable", sans-serif';
  g.textAlign = 'right';
  g.fillText(info && info.status ? info.status : 'TENNIS', w - 44, 70);
  g.textAlign = 'left';
  // 두 팀 줄
  const rows = info ? [0, 1] : [];
  g.font = '400 30px Anton, Impact, sans-serif';
  g.fillStyle = '#7d8aa6';
  g.textAlign = 'center';
  g.fillText('GAMES', w - 290, 132);
  g.fillText('POINTS', w - 120, 132);
  g.textAlign = 'left';
  for (const t of rows) {
    const y = 210 + t * 150;
    g.fillStyle = 'rgba(255,255,255,0.05)';
    g.fillRect(30, y - 62, w - 60, 124);
    g.fillStyle = info.colors[t];
    g.fillRect(30, y - 62, 14, 124);
    if (info.serve === t) {
      g.fillStyle = '#d9f24a';
      g.beginPath();
      g.arc(84, y, 15, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = '#f4f6fb';
    g.font = '400 76px Anton, Impact, sans-serif';
    g.fillText(info.names[t], 120, y + 4, w - 480);
    g.textAlign = 'center';
    g.fillText(String(info.games[t]), w - 290, y + 4);
    g.fillStyle = '#ffd23a';
    g.fillText(String(info.points[t]), w - 120, y + 4);
    g.textAlign = 'left';
  }
  if (!info) {
    g.fillStyle = '#f4f6fb';
    g.textAlign = 'center';
    g.font = '400 120px Anton, Impact, sans-serif';
    g.fillText('TENNIS', w / 2, h / 2 + 40);
    g.textAlign = 'left';
  }
}

// 계단식 관중석 한 덩이. 로컬 좌표: x 를 따라 늘어서고, +z 가 코트 쪽, 위로 올라갈수록 −z 로 물러납니다.
// 계단 몸통(콘크리트, 꼭짓점 색으로 얼룩), 계단 코 끝의 밝은 띠, 통로(계단·난간), 앞 난간 유리, 뒤 벽·지붕 테.
// 좌석과 관중은 여기서 자리만 정하고(seats), 경기장 전체를 한 번에 인스턴스로 깝니다.
// 합치기 전에 색인 없는 기하로(합칠 기하가 섞여 있어도 되게)
const ni = (g) => (g.index ? g.toNonIndexed() : g);
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const STEP_D = 0.9;
const STEP_H = 0.46;
const SEAT_W = 0.56;
function makeStands(len, rows, seed, aisleEvery = 9.6) {
  const group = new THREE.Group();
  const r = rng(seed);
  const steps = [];
  const nosing = [];
  const rails = [];
  // 통로 자리(x)
  const nA = Math.max(1, Math.round(len / aisleEvery));
  const aisles = [];
  for (let i = 1; i < nA; i++) aisles.push(-len / 2 + (len * i) / nA);
  const AW = 1.1;
  const inAisle = (x) => aisles.some((a) => Math.abs(x - a) < AW / 2 + 0.18);
  const conc = new THREE.Color('#4a5163');
  for (let i = 0; i < rows; i++) {
    const g = new THREE.BoxGeometry(len, STEP_H * (i + 1), STEP_D, 1, 1, 1);
    g.translate(0, (STEP_H * (i + 1)) / 2, -i * STEP_D - STEP_D / 2);
    // 꼭짓점 색: 줄마다 아주 조금 다른 콘크리트 톤
    const c = conc.clone().offsetHSL(0, 0, (r() - 0.5) * 0.03);
    const col = [];
    for (let k = 0; k < g.attributes.position.count; k++) col.push(c.r, c.g, c.b);
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    steps.push(g);
    // 계단 코 끝 띠(밝은 회색, 살짝 둥근)
    const n = new THREE.CylinderGeometry(0.025, 0.025, len, 6, 1).rotateZ(Math.PI / 2);
    n.translate(0, STEP_H * (i + 1) - 0.02, -i * STEP_D - 0.02);
    nosing.push(n);
  }
  // 통로: 가운데 작은 계단(한 줄에 두 칸)과 양옆 난간
  for (const ax of aisles) {
    for (let i = 0; i < rows; i++) {
      const y0 = STEP_H * i;
      const g = new THREE.BoxGeometry(AW, STEP_H / 2, STEP_D / 2);
      g.translate(ax, y0 + STEP_H * 0.75, -i * STEP_D - STEP_D * 0.25);
      const col = [];
      for (let k = 0; k < g.attributes.position.count; k++) col.push(conc.r * 1.08, conc.g * 1.08, conc.b * 1.08);
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      steps.push(g);
    }
    for (const sx of [-1, 1]) {
      const x = ax + sx * (AW / 2 - 0.04);
      const a = V(x, 0.95, 0.2);
      const b = V(x, STEP_H * rows + 0.95, -rows * STEP_D + 0.3);
      rails.push(new THREE.TubeGeometry(new THREE.LineCurve3(a, b), 1, 0.022, 8));
      for (let i = 0; i < rows; i += 3) {
        const t = i / rows;
        const p = a.clone().lerp(b, t);
        rails.push(new THREE.CylinderGeometry(0.018, 0.018, 0.95, 6).translate(p.x, p.y - 0.475, p.z));
      }
    }
  }
  // 앞 난간(유리판 + 윗 손잡이)
  const glass = new THREE.BoxGeometry(len, 0.9, 0.03).translate(0, 0.45 + 0.02, 0.14);
  rails.push(new THREE.CylinderGeometry(0.03, 0.03, len, 10).rotateZ(Math.PI / 2).translate(0, 0.94, 0.14));
  const stepMat = std('#ffffff', 0.92, { vertexColors: true });
  const stepMesh = new THREE.Mesh(mergeGeometries(steps), stepMat);
  stepMesh.receiveShadow = true;
  group.add(stepMesh);
  const noseMesh = new THREE.Mesh(mergeGeometries(nosing), std('#b9bec7', 0.55));
  group.add(noseMesh);
  const railMesh = new THREE.Mesh(mergeGeometries(rails), std('#c9ced6', 0.3, { metalness: 0.85 }));
  group.add(railMesh);
  const glassMesh = new THREE.Mesh(glass, new THREE.MeshPhysicalMaterial({ color: '#a9c4d6', roughness: 0.08, metalness: 0, transmission: 0, transparent: true, opacity: 0.22, depthWrite: false }));
  group.add(glassMesh);
  // 맨 뒤 벽과 지붕 테(테 아래 LED 줄)
  const back = new THREE.Mesh(new THREE.BoxGeometry(len, 2.6, 0.4), std('#1c2232', 0.8));
  back.position.set(0, STEP_H * rows + 1.3, -rows * STEP_D - 0.2);
  group.add(back);
  const fascia = new THREE.Mesh(new THREE.BoxGeometry(len, 0.5, 1.2), std('#262e42', 0.6, { metalness: 0.3 }));
  fascia.position.set(0, STEP_H * rows + 2.85, -rows * STEP_D + 0.2);
  group.add(fascia);
  const led = new THREE.Mesh(new THREE.BoxGeometry(len, 0.06, 0.04), new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#e8f1ff', emissiveIntensity: 1.6 }));
  led.position.set(0, STEP_H * rows + 2.58, -rows * STEP_D + 0.82);
  group.add(led);
  // 좌석 자리(로컬): 좌석 판 가운데(x, 높이, z)와 사람 발 높이
  const seats = [];
  const nS = Math.floor(len / SEAT_W);
  for (let i = 0; i < rows; i++) {
    for (let k = 0; k < nS; k++) {
      const x = -len / 2 + SEAT_W * (k + 0.5);
      if (inAisle(x)) continue;
      seats.push({ x, y: STEP_H * (i + 1), z: -i * STEP_D - 0.52, row: i });
    }
  }
  return { group, height: STEP_H * rows, depth: rows * STEP_D, seats };
}

// 좌석 하나(플라스틱 의자: 기둥 + 받침 + 기운 등판). 바닥(계단 디딤판)이 y=0, 앞이 +z. 받침 윗면 높이 0.425.
// 3천 개 가까이 깔리므로 상자 셋(36 삼각형)으로 둡니다.
function seatGeo() {
  const pan = new THREE.BoxGeometry(0.44, 0.05, 0.4).translate(0, 0.4, 0.0);
  const back = new THREE.BoxGeometry(0.44, 0.4, 0.04).rotateX(-0.16).translate(0, 0.64, -0.2);
  const leg = new THREE.BoxGeometry(0.08, 0.38, 0.3).translate(0, 0.19, -0.04);
  return mergeGeometries([ni(pan), ni(back), ni(leg)]);
}

// 심판석: 둥근 관 뼈대(초록 도장), 사다리, 발판, 쿠션 의자, 옆 판에 대회 이름, 작은 책상(태블릿)·마이크
function labelTex(text, bg, fg, w = 512, h = 128) {
  return tex(canvas(w, h, (g) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,0.06)';
    g.fillRect(0, 0, w, h * 0.45);
    g.fillStyle = fg;
    g.font = `400 ${Math.round(h * 0.56)}px Anton, Impact, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 3);
  }));
}
function makeUmpireChair() {
  const g = new THREE.Group();
  const frameMat = new THREE.MeshPhysicalMaterial({ color: '#1f4a35', roughness: 0.38, metalness: 0.35, clearcoat: 0.5, clearcoatRoughness: 0.25 });
  const tubes = [];
  const T = (a, b, r = 0.028) => tubes.push(new THREE.TubeGeometry(new THREE.LineCurve3(a, b), 1, r, 12));
  const H = 2.0;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    T(V(sx * 0.4, 0, sz * 0.4), V(sx * 0.36, H, sz * 0.36), 0.032);
    tubes.push(new THREE.SphereGeometry(0.034, 12, 8).translate(sx * 0.36, H, sz * 0.36));
    tubes.push(new THREE.CylinderGeometry(0.05, 0.055, 0.03, 14).translate(sx * 0.4, 0.015, sz * 0.4)); // 발 받침
  }
  // 가로대(옆·뒤 X 자 보강)
  for (const sz of [-1, 1]) {
    T(V(-0.39, 0.6, sz * 0.39), V(0.38, 1.4, sz * 0.38), 0.018);
    T(V(0.39, 0.6, sz * 0.39), V(-0.38, 1.4, sz * 0.38), 0.018);
  }
  T(V(0.39, 0.6, -0.39), V(0.38, 1.4, 0.38), 0.018);
  // 사다리(코트 쪽 −x 면)
  for (const sz of [-1, 1]) T(V(-0.58, 0, sz * 0.24), V(-0.4, H, sz * 0.24), 0.02);
  for (let i = 1; i < 7; i++) {
    const t = i / 7;
    const x = -0.58 + 0.18 * t;
    T(V(x, H * t, -0.24), V(x, H * t, 0.24), 0.016);
  }
  // 손잡이 난간(발판 둘레)
  for (const sz of [-1, 1]) T(V(-0.44, H + 0.35, sz * 0.44), V(0.44, H + 0.35, sz * 0.44), 0.018);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) T(V(sx * 0.44, H, sz * 0.44), V(sx * 0.44, H + 0.35, sz * 0.44), 0.016);
  const frame = new THREE.Mesh(mergeGeometries(tubes.map(ni)), frameMat);
  frame.castShadow = true;
  g.add(frame);
  // 발판(둥근 상자) + 미끄럼 방지 판
  const deck = new THREE.Mesh(new RoundedBoxGeometry(0.96, 0.07, 0.96, 2, 0.02), frameMat);
  deck.position.set(0, H + 0.035, 0);
  deck.castShadow = deck.receiveShadow = true;
  g.add(deck);
  // 의자: 받침(쿠션), 등판, 팔걸이
  const white = std('#eceef2', 0.45);
  const cushion = std('#203a5c', 0.85);
  const seatBase = new THREE.Mesh(new RoundedBoxGeometry(0.56, 0.08, 0.52, 2, 0.025), white);
  seatBase.position.set(0.08, H + 0.4, 0);
  const seatPad = new THREE.Mesh(new RoundedBoxGeometry(0.5, 0.06, 0.46, 2, 0.025), cushion);
  seatPad.position.set(0.08, H + 0.46, 0);
  const backRest = new THREE.Mesh(new RoundedBoxGeometry(0.07, 0.62, 0.52, 2, 0.03), white);
  backRest.position.set(0.37, H + 0.72, 0);
  const backPad = new THREE.Mesh(new RoundedBoxGeometry(0.04, 0.46, 0.42, 2, 0.018), cushion);
  backPad.position.set(0.325, H + 0.74, 0);
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.36, 12), frameMat);
  post.position.set(0.08, H + 0.2, 0);
  for (const m of [seatBase, seatPad, backRest, backPad, post]) {
    m.castShadow = true;
    g.add(m);
  }
  // 옆 판(대회 이름)
  const lab = labelTex('PCG OPEN', '#1f4a35', '#e9f3ec');
  const sideMat = new THREE.MeshStandardMaterial({ map: lab, roughness: 0.5 });
  for (const sz of [-1, 1]) {
    const pnl = new THREE.Mesh(new RoundedBoxGeometry(0.86, 0.26, 0.025, 2, 0.01), [frameMat, frameMat, frameMat, frameMat, sideMat, sideMat]);
    pnl.position.set(0, H + 0.2, sz * 0.455);
    if (sz < 0) pnl.rotation.y = Math.PI;
    pnl.castShadow = true;
    g.add(pnl);
  }
  // 작은 책상(코트 쪽)과 태블릿·마이크
  const desk = new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.03, 0.5, 2, 0.01), white);
  desk.position.set(-0.36, H + 0.62, 0);
  desk.rotation.z = -0.25;
  desk.castShadow = true;
  g.add(desk);
  const tablet = new THREE.Mesh(new RoundedBoxGeometry(0.13, 0.012, 0.2, 2, 0.006), std('#15181d', 0.3, { metalness: 0.4 }));
  tablet.position.set(-0.355, H + 0.64, 0.08);
  tablet.rotation.z = -0.25;
  g.add(tablet);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.18), new THREE.MeshBasicMaterial({ color: '#7fb6ff' }));
  screen.rotation.set(-Math.PI / 2, 0, 0);
  screen.rotation.order = 'ZXY';
  screen.rotation.z = -0.25;
  screen.position.set(-0.354, H + 0.648, 0.08);
  g.add(screen);
  const micPts = [V(-0.36, H + 0.63, -0.14), V(-0.38, H + 0.78, -0.13), V(-0.32, H + 0.9, -0.1), V(-0.24, H + 0.95, -0.08)];
  const mic = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(micPts), 16, 0.006, 6), std('#202226', 0.4, { metalness: 0.6 }));
  g.add(mic);
  const micHead = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.03, 4, 10).rotateZ(Math.PI / 2 - 0.3), std('#111214', 0.7));
  micHead.position.copy(micPts[3]);
  g.add(micHead);
  // 위 그늘막(얇은 둥근 판 + 기둥)
  const shade = new THREE.Mesh(new RoundedBoxGeometry(1.0, 0.04, 1.0, 2, 0.015), std('#1f4a35', 0.6));
  shade.position.set(0.12, H + 1.72, 0);
  shade.castShadow = true;
  g.add(shade);
  const shadePole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.36, 10), frameMat);
  shadePole.position.set(0.44, H + 1.04, 0);
  g.add(shadePole);
  g.userData.seat = { x: 0.08, y: H + 0.49, deck: H + 0.07 };
  return g;
}

// 선수 벤치: 둥근 플라스틱 의자 둘, 팀 색 수건(접힌 자국), 물병, 라켓 가방
function makeBench(color) {
  const g = new THREE.Group();
  const frame = std('#2b3240', 0.45, { metalness: 0.6 });
  const shell = std('#eef0f3', 0.4);
  const towelMat = new THREE.MeshStandardMaterial({ color, roughness: 0.98, map: towelTex });
  const parts = [];
  const legs = [];
  for (let i = 0; i < 2; i++) {
    const z = (i - 0.5) * 0.7;
    parts.push(ni(new RoundedBoxGeometry(0.5, 0.06, 0.5, 2, 0.025).translate(0, 0.46, z)));
    parts.push(ni(new RoundedBoxGeometry(0.06, 0.48, 0.5, 2, 0.025).rotateZ(-0.08).translate(0.25, 0.72, z)));
    for (const dx of [-0.2, 0.2]) for (const dz of [-0.2, 0.2]) legs.push(ni(new THREE.CylinderGeometry(0.016, 0.014, 0.44, 8).translate(dx, 0.22, z + dz)));
    legs.push(ni(new THREE.TubeGeometry(new THREE.LineCurve3(V(-0.2, 0.08, z - 0.2), V(-0.2, 0.08, z + 0.2)), 1, 0.012, 6)));
    legs.push(ni(new THREE.TubeGeometry(new THREE.LineCurve3(V(0.2, 0.08, z - 0.2), V(0.2, 0.08, z + 0.2)), 1, 0.012, 6)));
  }
  const shellM = new THREE.Mesh(mergeGeometries(parts), shell);
  const legM = new THREE.Mesh(mergeGeometries(legs), frame);
  shellM.castShadow = legM.castShadow = true;
  g.add(shellM, legM);
  // 수건: 등판 위를 넘어 앞(짧게)·뒤(길게)로 늘어진 천. 폭 방향으로 잔주름, 끝은 조금 벌어집니다.
  const towels = [];
  for (let i = 0; i < 2; i++) {
    const z = (i - 0.5) * 0.7 + (i ? 0.03 : -0.02);
    const W = 0.36;
    const nu = 10;
    const nv = 18;
    const pos = [];
    const uvs = [];
    const idx = [];
    for (let iv = 0; iv <= nv; iv++) {
      const v = iv / nv; // 0 = 앞 끝, 1 = 뒤 끝
      // 경로: 앞 아래(0.78) → 등판 위(0.985) 둥글게 → 뒤 아래(0.62)
      const a = v * Math.PI;
      const front = v < 0.5;
      const yTop = 0.985;
      const drop = front ? 0.2 : 0.36;
      const k = Math.abs(Math.cos(a));
      const y = yTop - k * k * drop - (1 - Math.sin(a)) * 0.012;
      const x = 0.25 - Math.cos(a) * 0.04;
      for (let iu = 0; iu <= nu; iu++) {
        const u = iu / nu;
        const flare = 1 + k * 0.08;
        const zz = z + (u - 0.5) * W * flare;
        const wav = Math.sin(u * Math.PI * 3 + v * 1.7) * 0.006 * k;
        pos.push(x - Math.sign(Math.cos(a)) * wav, y, zz);
        uvs.push(u, v);
      }
    }
    for (let iv = 0; iv < nv; iv++) for (let iu = 0; iu < nu; iu++) {
      const q = iv * (nu + 1) + iu;
      idx.push(q, q + nu + 1, q + 1, q + 1, q + nu + 1, q + nu + 2);
    }
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    tg.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    tg.setIndex(idx);
    tg.computeVertexNormals();
    towels.push(tg);
  }
  const towel = new THREE.Mesh(mergeGeometries(towels), towelMat);
  towelMat.side = THREE.DoubleSide;
  towel.castShadow = true;
  g.add(towel);
  // 물병 둘(옆판·뚜껑·라벨 색)
  const bottleProf = [[0, 0], [0.034, 0], [0.036, 0.01], [0.036, 0.16], [0.03, 0.19], [0.016, 0.21], [0.016, 0.235], [0, 0.235]].map(([x, y]) => new THREE.Vector2(x, y));
  const bottleMat = new THREE.MeshPhysicalMaterial({ color: '#cfe6ff', roughness: 0.1, transmission: 0, transparent: true, opacity: 0.75 });
  const capMat = std(color, 0.5);
  for (const [bx, bz] of [[-0.1, 0.62], [0.0, 0.7]]) {
    const b = new THREE.Mesh(new THREE.LatheGeometry(bottleProf, 16), bottleMat);
    b.position.set(bx, 0, bz);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.025, 12), capMat);
    cap.position.set(bx, 0.247, bz);
    g.add(b, cap);
  }
  // 라켓 가방: 둥근 몸통(팀 색), 짙은 양 끝판, 윗면 지퍼(손잡이 당김쇠), 손잡이 둘, 옆면 로고 판.
  const bagMat = new THREE.MeshStandardMaterial({ color: shade(color, -0.35), roughness: 0.62, normalMap: bagWeave, normalScale: new THREE.Vector2(0.35, 0.35) });
  const bag = new THREE.Group();
  const body = new THREE.Mesh(new RoundedBoxGeometry(0.32, 0.25, 0.8, 4, 0.1), bagMat);
  body.position.y = 0.125;
  body.castShadow = true;
  bag.add(body);
  const darkMat = std('#1b1f27', 0.55);
  const trimG = [];
  for (const sz of [-1, 1]) trimG.push(ni(new RoundedBoxGeometry(0.336, 0.266, 0.07, 4, 0.1).translate(0, 0.125, sz * 0.375)));
  // 손잡이 둘(윗면 가운데 양옆으로 휜 띠)
  for (const sz of [-1, 1]) trimG.push(ni(new THREE.TorusGeometry(0.06, 0.009, 6, 16, Math.PI).rotateY(Math.PI / 2).translate(0, 0.25, sz * 0.09)));
  const trim = new THREE.Mesh(mergeGeometries(trimG), darkMat);
  trim.castShadow = true;
  bag.add(trim);
  const zipMat = std('#d9dce0', 0.3, { metalness: 0.8 });
  const zipG = [ni(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(0.075, 0.249, -0.33), V(0.08, 0.252, 0), V(0.075, 0.249, 0.33)]), 24, 0.005, 5))];
  zipG.push(ni(new RoundedBoxGeometry(0.018, 0.008, 0.04, 1, 0.003).translate(0.08, 0.256, 0.2)));
  bag.add(new THREE.Mesh(mergeGeometries(zipG), zipMat));
  const logo = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.1), new THREE.MeshStandardMaterial({ map: bagLogoTex, transparent: true, roughness: 0.5 }));
  logo.rotation.y = -Math.PI / 2;
  logo.position.set(-0.161, 0.13, 0);
  bag.add(logo);
  bag.position.set(-0.12, 0, 1.0);
  bag.rotation.y = 0.12;
  g.add(bag);
  return { group: g, towelMats: [towelMat, capMat], bagMat };
}
// 가방 천(나일론 짜임) 노멀과 옆면 로고
const bagWeave = grainNormal(64, 1.2, 17);
bagWeave.repeat.set(4, 4);
const bagLogoTex = tex(canvas(256, 86, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  g.fillStyle = 'rgba(255,255,255,0.92)';
  g.font = '700 46px Anton, Impact, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('PCG', w * 0.38, h * 0.54);
  g.fillStyle = '#c9f24a';
  g.beginPath();
  g.arc(w * 0.74, h * 0.5, 18, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.9)';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(w * 0.74 - 22, h * 0.5, 20, -0.7, 0.7);
  g.stroke();
  g.beginPath();
  g.arc(w * 0.74 + 22, h * 0.5, 20, Math.PI - 0.7, Math.PI + 0.7);
  g.stroke();
}));
const towelTex = tex(canvas(128, 256, (g, w, h) => {
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, w, h);
  // 테리 결(가는 가로줄)과 끝단 줄무늬
  for (let y = 0; y < h; y += 2) {
    g.fillStyle = `rgba(0,0,0,${0.04 + ((y * 7) % 5) * 0.008})`;
    g.fillRect(0, y, w, 1);
  }
  g.fillStyle = 'rgba(255,255,255,0.75)';
  for (const y of [14, 22, h - 26, h - 18]) g.fillRect(0, y, w, 4);
}), true, true);

// 조명탑: 위로 가늘어지는 기둥(이음 띠·볼트 테·사다리), 둥근 램프 틀 + 램프 18개(반사갓·앞유리), 뒤 배선함.
// 강철 부품은 하나로 합치고 램프는 InstancedMesh 둘(갓, 유리)로 그립니다.
const towerSteel = () => new THREE.MeshStandardMaterial({ color: '#6b7484', roughness: 0.42, metalness: 0.75 });
function makeLightTower(h) {
  const g = new THREE.Group();
  const steel = towerSteel();
  const parts = [];
  parts.push(new THREE.CylinderGeometry(0.2, 0.36, h, 20, 1, true).translate(0, h / 2, 0));
  for (let i = 0; i < 4; i++) {
    const y = 1 + (i * (h - 2)) / 3;
    const r = 0.36 - (0.16 * y) / h;
    parts.push(new THREE.TorusGeometry(r + 0.012, 0.025, 6, 24).rotateX(Math.PI / 2).translate(0, y, 0));
  }
  parts.push(new THREE.CylinderGeometry(0.62, 0.66, 0.12, 24).translate(0, 0.06, 0)); // 바닥 판
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    parts.push(new THREE.CylinderGeometry(0.03, 0.03, 0.06, 8).translate(Math.cos(a) * 0.52, 0.15, Math.sin(a) * 0.52));
  }
  // 사다리(뒤쪽)
  for (const sx of [-1, 1]) parts.push(new THREE.CylinderGeometry(0.016, 0.016, h - 1, 6).translate(sx * 0.16, h / 2, -0.4));
  for (let y = 1; y < h - 0.5; y += 0.45) parts.push(new THREE.CylinderGeometry(0.012, 0.012, 0.32, 6).rotateZ(Math.PI / 2).translate(0, y, -0.4));
  const pole = new THREE.Mesh(mergeGeometries(parts.map(ni)), steel);
  g.add(pole);
  const head = new THREE.Group();
  head.position.y = h;
  const hp = [];
  hp.push(new RoundedBoxGeometry(4.4, 0.16, 0.36, 2, 0.05).translate(0, 1.22, 0));
  hp.push(new RoundedBoxGeometry(4.4, 0.16, 0.36, 2, 0.05).translate(0, -1.22, 0));
  for (const sx of [-1, 1]) hp.push(new RoundedBoxGeometry(0.16, 2.6, 0.36, 2, 0.05).translate(sx * 2.2, 0, 0));
  for (let r = 0; r < 2; r++) hp.push(new THREE.BoxGeometry(4.3, 0.06, 0.08).translate(0, -0.38 + r * 0.76, -0.12));
  hp.push(new RoundedBoxGeometry(0.9, 0.6, 0.4, 2, 0.06).translate(0, -0.5, -0.45)); // 배선함
  hp.push(new THREE.CylinderGeometry(0.12, 0.12, 1.2, 12).translate(0, -1.4, -0.2)); // 목
  head.add(new THREE.Mesh(mergeGeometries(hp.map(ni)), steel));
  // 램프: 반사갓(바깥 둥근 통) + 앞유리(빛나는 원판)
  const housing = new THREE.LatheGeometry([[0.0, -0.18], [0.2, -0.18], [0.27, -0.06], [0.3, 0.08], [0.31, 0.1], [0.0, 0.1]].map(([x, y]) => new THREE.Vector2(x, y)), 18).rotateX(Math.PI / 2);
  const lens = new THREE.CircleGeometry(0.27, 18).translate(0, 0, 0.105);
  const lampMat = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#fff4dc', emissiveIntensity: 2.6, roughness: 0.2 });
  const hs = new THREE.InstancedMesh(housing, steel, 18);
  const ls = new THREE.InstancedMesh(lens, lampMat, 18);
  const d = new THREE.Object3D();
  let i = 0;
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 6; c++) {
      d.position.set(-1.7 + c * 0.68, -0.76 + r * 0.76, 0.12);
      d.rotation.set((r - 1) * 0.06, (c - 2.5) * 0.03, 0);
      d.updateMatrix();
      hs.setMatrixAt(i, d.matrix);
      ls.setMatrixAt(i, d.matrix);
      i++;
    }
  }
  head.add(hs, ls);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#fff2d6', transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  glow.scale.set(9, 6, 1);
  glow.position.z = 0.6;
  head.add(glow);
  g.add(head);
  g.userData.head = head;
  return g;
}
// 모서리 건물 벽: 짙은 판(이음매)과 가로 창 띠(살짝 빛남)
const facadeTex = (() => {
  const c = canvas(512, 512, (g, w, h) => {
    g.fillStyle = '#1b2232';
    g.fillRect(0, 0, w, h);
    const r = rng(17);
    for (let y = 0; y < h; y += 64) {
      for (let x = 0; x < w; x += 128) {
        g.fillStyle = `rgba(255,255,255,${0.015 + r() * 0.03})`;
        g.fillRect(x + 2, y + 2, 124, 60);
      }
    }
    g.fillStyle = 'rgba(0,0,0,0.45)';
    for (let y = 0; y < h; y += 64) g.fillRect(0, y, w, 2);
    for (let x = 0; x < w; x += 128) g.fillRect(x, 0, 2, h);
    // 창 띠(두 줄)
    for (const y of [150, 406]) {
      g.fillStyle = '#0c1018';
      g.fillRect(0, y, w, 36);
      for (let x = 8; x < w; x += 32) {
        const lit = r() < 0.55;
        g.fillStyle = lit ? `rgba(255,214,150,${0.5 + r() * 0.4})` : 'rgba(60,80,110,0.5)';
        g.fillRect(x, y + 6, 22, 24);
      }
    }
  });
  const t = tex(c, true, true);
  return t;
})();

// 관중석 좌석(인스턴스 하나)과 관중(키트 makeCrowd, 앉은 자세 바리에이션 인스턴스).
// seats: 경기장 좌표의 좌석 판 자리와 방향. 빈자리는 의자만 보입니다.
function makeStandsPeople(seats) {
  const group = new THREE.Group();
  const r = rng(99);
  const geo = seatGeo();
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.05 });
  const im = new THREE.InstancedMesh(geo, mat, seats.length);
  const d = new THREE.Object3D();
  const cA = new THREE.Color('#22324f');
  const cB = new THREE.Color('#1f4a35');
  const cC = new THREE.Color('#c9d2dc');
  const col = new THREE.Color();
  const people = [];
  seats.forEach((s, i) => {
    d.position.set(s.x, s.y, s.z);
    d.rotation.set(0, s.yaw, 0);
    d.updateMatrix();
    im.setMatrixAt(i, d.matrix);
    // 줄마다 띠 무늬: 대부분 남색, 몇 줄은 초록, 가끔 흰 의자(얼룩)
    col.copy(s.row % 5 === 2 ? cB : cA);
    if (r() < 0.03) col.copy(cC);
    col.offsetHSL(0, 0, (r() - 0.5) * 0.03);
    im.setColorAt(i, col);
    if (r() < 0.9 && !s.empty) {
      const fx = Math.sin(s.yaw);
      const fz = Math.cos(s.yaw);
      people.push({ x: s.x + fx * 0.06, y: s.y, z: s.z + fz * 0.06, yaw: s.yaw });
    }
  });
  im.instanceMatrix.needsUpdate = true;
  im.receiveShadow = true;
  group.add(im);
  // 자리 순서를 섞어 둡니다(아래 setDensity 가 인스턴스 뒤쪽부터 줄여도 한 관중석만 비지 않게).
  const rs = rng(77);
  for (let i = people.length - 1; i > 0; i--) {
    const j = Math.floor(rs() * (i + 1));
    [people[i], people[j]] = [people[j], people[i]];
  }
  // 경기 중 관중은 대부분 앉아서 봅니다. 키트는 바리에이션을 (앉기, 환호, 박수) 순서로 돌려 쓰고 사람마다
  // 씨앗 난수로 고르므로, 같은 난수를 미리 굴려 환호 바리에이션에 걸린 자리는 몇 명만 남기고(앞쪽 번호부터)
  // 나머지는 바닥 아래에 둔 뒤 그 인스턴스 수를 줄입니다(그리지 않음). 요청: .work/r6/kit/requests-tennis.md
  const NV = 12;
  const SEED = 5;
  const rr = kitRng(SEED);
  const positions = [];
  const keep = new Array(NV).fill(0);
  const cheerQuota = Math.round(people.length * 0.035);
  let si = 0;
  let cheerKept = 0;
  while (si < people.length) {
    const vi = Math.floor(rr() * NV) % NV;
    const cheer = vi % 3 === 1;
    if (!cheer || cheerKept < cheerQuota) {
      positions.push(people[si++]);
      keep[vi]++;
      if (cheer) cheerKept++;
    } else positions.push({ x: 0, y: -500, z: 0, yaw: 0 });
  }
  const crowd = makeCrowd({
    count: positions.length, positions, seated: true, seed: SEED, variants: NV,
    colours: ['#dadcdb', '#bebbb8', '#2d3e66', '#a34242', '#bb9559', '#4f7666', '#1e1f24', '#613f6b', '#ab6a4c', '#9fb8c6', '#5a6b7d', '#974c64']
  });
  for (const m of crowd.meshes) {
    const vi = Number(String(m.name).split('-')[1]);
    if (vi % 3 === 1 && Number.isFinite(vi)) m.count = Math.min(m.count, keep[vi]);
  }
  group.add(crowd.root);
  group.userData.count = { seats: seats.length, people: people.length };
  const base = crowd.meshes.map((m) => m.count);
  // 관중 밀도(0..1): 느린 기기에서 줄입니다. 빈 자리는 의자만 남습니다.
  function setDensity(k) {
    crowd.meshes.forEach((m, i) => {
      m.count = Math.round(base[i] * clamp01(k));
    });
  }
  return { group, update: (dt) => crowd.update(dt), crowd, setDensity };
}

export function makeStadium() {
  const group = new THREE.Group();
  const wz = COURT.wallZ;
  const wx = COURT.wallX;
  // 뒷벽(3m)과 옆 보드(1m): 짙은 남색 + LED 띠(광고 없이 대회 이름)
  // 벽: 패딩 판(이음매·살짝 다른 톤)을 캔버스로, 위에 둥근 마감 띠
  const wallTex = tex(canvas(256, 128, (g, w, h) => {
    const r = rng(3);
    g.fillStyle = '#152238';
    g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 64) {
      g.fillStyle = `rgba(255,255,255,${0.01 + r() * 0.025})`;
      g.fillRect(x + 2, 2, 60, h - 4);
      g.fillStyle = 'rgba(0,0,0,0.35)';
      g.fillRect(x, 0, 2, h);
    }
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(0, h - 6, w, 6);
    // 콘크리트 얼룩과 알갱이
    for (let i = 0; i < 1400; i++) {
      g.fillStyle = r() < 0.5 ? 'rgba(170,190,225,0.07)' : 'rgba(0,0,0,0.14)';
      const s = 1 + r() * 3;
      g.fillRect(r() * w, r() * h, s, s);
    }
  }), true, true);
  wallTex.repeat.set(8, 1);
  const wallSurf = wallSurface();
  wallSurf.normalMap.repeat.set(8, 1);
  wallSurf.roughnessMap.repeat.set(8, 1);
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.82, ...wallSurf, normalScale: new THREE.Vector2(1.1, 1.1) });
  // 옆 보드는 40.8m×1.2m 라 반복을 따로 둬야 판 폭과 구멍이 늘어나지 않습니다.
  const sideMat = wallMat.clone();
  for (const [key, ry] of [['map', 1], ['normalMap', 1.2 / 3.2], ['roughnessMap', 1.2 / 3.2]]) {
    sideMat[key] = wallMat[key].clone();
    sideMat[key].repeat.set(16, ry);
  }
  const trimMat = std('#2c3a58', 0.5, { metalness: 0.3 });
  const boards = [];
  const mkBoard = (len, h, hue, text, sub) => {
    const t = boardTex(text, sub, hue);
    // 2048px 가 22m 이던 글자 크기를 그대로 둡니다.
    t.repeat.set(len / (22 * (t.image.width / 2048)), 1);
    const m = new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: '#ffffff', emissiveIntensity: 0.55, roughness: 0.5 });
    boards.push(t);
    return new THREE.Mesh(new THREE.PlaneGeometry(len, h), m);
  };
  for (const s of [-1, 1]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(wx * 2 + 0.6, 3.2, 0.3), wallMat);
    wall.position.set(0, 1.6, s * (wz + 0.15));
    wall.receiveShadow = true;
    group.add(wall);
    const wcap = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, wx * 2 + 0.6, 12, 1).rotateZ(Math.PI / 2).scale(1, 0.5, 1), trimMat);
    wcap.position.set(0, 3.2, s * (wz + 0.15));
    group.add(wcap);
    const b = mkBoard(wx * 2, 1.05, 212, 'PHONE CONTROLLER GAMES', 'TENNIS');
    b.position.set(0, 0.62, s * (wz - 0.012));
    b.rotation.y = s > 0 ? Math.PI : 0;
    group.add(b);
    const side = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.2, wz * 2), sideMat);
    side.position.set(s * (wx + 0.15), 0.6, 0);
    side.receiveShadow = true;
    group.add(side);
    const scap = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, wz * 2, 12, 1).rotateX(Math.PI / 2).scale(1, 0.5, 1), trimMat);
    scap.position.set(s * (wx + 0.15), 1.2, 0);
    group.add(scap);
    const sb = mkBoard(wz * 2, 0.9, 150, 'PCG OPEN', 'SMASH · SLICE · TOPSPIN');
    sb.position.set(s * (wx - 0.012), 0.55, 0);
    sb.rotation.y = s > 0 ? -Math.PI / 2 : Math.PI / 2;
    group.add(sb);
  }
  // 관중석: 옆 두 곳(길게)과 뒤 두 곳. 좌석·관중은 모아서 한 번에 깝니다.
  const seatsW = [];
  const _sp = new THREE.Vector3();
  const addStand = (st, x, y, z, ry, emptyRows = 0) => {
    st.group.rotation.y = ry;
    st.group.position.set(x, y, z);
    st.group.updateMatrix();
    group.add(st.group);
    for (const s of st.seats) {
      _sp.set(s.x, s.y, s.z).applyMatrix4(st.group.matrix);
      seatsW.push({ x: _sp.x, y: _sp.y, z: _sp.z, yaw: ry, row: s.row, empty: s.row < emptyRows });
    }
  };
  for (const s of [1, -1]) addStand(makeStands(wz * 2 - 2, 16, s > 0 ? 11 : 23), s * (wx + 0.3), 1.2, 0, s > 0 ? -Math.PI / 2 : Math.PI / 2);
  // 가까운 쪽 뒤 관중석의 앞 두 줄은 중계 카메라 바로 아래라 머리가 화면 아래 끝에 걸립니다. 그 두 줄은 비워 둡니다.
  for (const s of [-1, 1]) addStand(makeStands(wx * 2 + 0.6, 14, s > 0 ? 37 : 41, 7.2), 0, 3.2, s * (wz + 0.3), s > 0 ? Math.PI : 0, s > 0 ? 2 : 0);
  const people = makeStandsPeople(seatsW);
  group.add(people.group);
  // 모서리 받침 구조물(관중석 사이 빈 곳)
  {
    const cg = [];
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const b = new RoundedBoxGeometry(16, 10, 16, 2, 0.25);
        // 벽 텍스처 반복(1장 = 8m)
        const uv = b.attributes.uv;
        for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * 2, uv.getY(k) * 1.25);
        b.translate(sx * (wx + 8.3), 5, sz * (wz + 8.3));
        cg.push(ni(b));
        // 지붕 테(밝은 띠)
        cg.push(ni(new RoundedBoxGeometry(16.3, 0.4, 16.3, 1, 0.08).translate(sx * (wx + 8.3), 10.1, sz * (wz + 8.3))));
      }
    }
    const cornerMat = new THREE.MeshStandardMaterial({ map: facadeTex, emissiveMap: facadeTex, emissive: '#ffffff', emissiveIntensity: 0.25, roughness: 0.7, metalness: 0.1 });
    const corners = new THREE.Mesh(mergeGeometries(cg), cornerMat);
    corners.receiveShadow = true;
    group.add(corners);
  }
  // 조명탑 네 개
  const towers = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const t = makeLightTower(24);
      t.position.set(sx * (wx + 9), 10, sz * (wz + 9));
      t.userData.head.rotation.set(0, Math.atan2(-t.position.x, -t.position.z), 0);
      t.userData.head.rotateX(0.45);
      group.add(t);
      towers.push(t);
    }
  }
  // 심판석(오른쪽 포스트 옆)과 앉은 심판
  const chair = makeUmpireChair();
  chair.position.set(COURT.postX + 1.0, 0, 0);
  group.add(chair);
  const ump = makeHuman({
    tier: 'mid', seed: 501, build: { height: 1.78, bodyType: 'average' }, skin: '#e8b996',
    hair: { style: 'short', color: '#6b6b6b' }, face: { expression: 'neutral' },
    outfit: { top: { type: 'jacket', color: '#1f2a44' }, bottom: { type: 'trousers', color: '#3a3f48' }, shoes: 'dress', tieColor: '#1f4a35', inner: '#f4f4f2' },
    shadowBlob: false
  });
  {
    const st = chair.userData.seat;
    ump.root.position.set(chair.position.x + st.x - 0.02, st.deck, 0);
    ump.root.rotation.y = -Math.PI / 2;
    ump.pose('sit', 0, { seatHeight: st.y - st.deck, arms: 'lap' });
  }
  group.add(ump.root);
  // 볼 키즈: 뒤쪽 네 모서리와 네트 왼쪽 끝 둘(코트 밖, 판정과 무관). 같은 옷(남색·초록 모자).
  const kids = [];
  const kidSpots = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) kidSpots.push([sx * (COURT.halfWD + 2.4), sz * (wz - 0.9)]);
  kidSpots.push([-(COURT.postX + 1.1), 1.0], [-(COURT.postX + 1.1), -1.0]);
  kidSpots.forEach(([x, z], i) => {
    const k = makeHuman({
      tier: 'mid', seed: 600 + i * 13, build: { age: 'teen', bodyType: 'slim' },
      hair: { style: i % 2 ? 'ponytail' : 'short' },
      outfit: { top: { type: 'polo', color: '#1d3557' }, bottom: { type: 'shorts', color: '#1d3557' }, shoes: 'sneakers', headwear: { type: 'cap', color: '#2a9d8f' }, accent: '#2a9d8f' }
    });
    k.root.position.set(x, 0, z);
    k.root.rotation.y = Math.atan2(-x * 0.3, -z);
    k.pose('idle', i * 1.7);
    group.add(k.root);
    kids.push(k);
  });
  const benches = [];
  for (const s of [-1, 1]) {
    const b = makeBench('#ffffff');
    b.group.position.set(wx - 0.75, 0, s * 2.2);
    group.add(b.group);
    benches.push(b);
  }
  // 전광판(먼 쪽 관중석 위)
  const sbCanvas = scoreboardCanvas();
  drawScoreboard(sbCanvas, null);
  const sbTex = tex(sbCanvas);
  const sb = new THREE.Group();
  const frame = new THREE.Mesh(new RoundedBoxGeometry(10.6, 5.6, 0.6, 3, 0.12), std('#0b0f18', 0.45, { metalness: 0.5 }));
  sb.add(frame);
  const bezel = new THREE.Mesh(new RoundedBoxGeometry(10.3, 0.12, 0.08, 2, 0.03), std('#c9f24a', 0.4, { emissive: '#c9f24a', emissiveIntensity: 0.4 }));
  bezel.position.set(0, -2.66, 0.3);
  sb.add(bezel);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(10, 5), new THREE.MeshBasicMaterial({ map: sbTex, toneMapped: false }));
  screen.position.z = 0.31;
  sb.add(screen);
  {
    // 다리: 사각 기둥 둘 + 사이 트러스(가새)
    const lg = [];
    for (const sx of [-1, 1]) lg.push(ni(new RoundedBoxGeometry(0.4, 6, 0.4, 2, 0.05).translate(sx * 3.5, -5.5, -0.2)));
    for (let i = 0; i < 4; i++) {
      const y0 = -8.2 + i * 1.3;
      lg.push(ni(new THREE.TubeGeometry(new THREE.LineCurve3(V(-3.4, y0, -0.2), V(3.4, y0 + 1.3, -0.2)), 1, 0.05, 8)));
      lg.push(ni(new THREE.TubeGeometry(new THREE.LineCurve3(V(-3.4, y0, -0.2), V(3.4, y0, -0.2)), 1, 0.04, 8)));
    }
    sb.add(new THREE.Mesh(mergeGeometries(lg), std('#2a3140', 0.45, { metalness: 0.6 })));
  }
  sb.position.set(0, 14.2, -(wz + 12.4));
  group.add(sb);

  function setBoard(info) {
    drawScoreboard(sbCanvas, info);
    sbTex.needsUpdate = true;
    if (info) {
      for (let t = 0; t < 2; t++) {
        benches[t].towelMats.forEach((m) => m.color.set(info.colors[t]));
        benches[t].bagMat.color.set(shade(info.colors[t], -0.35));
      }
    }
  }
  let lastT = null;
  const _look = new THREE.Vector3();
  function update(t, ballPos) {
    for (const b of boards) b.offset.x = (t * 0.035) % 1;
    const dt = lastT == null ? 0 : Math.min(0.1, Math.max(0, t - lastT));
    lastT = t;
    people.update(dt);
    ump.update(dt);
    // 심판은 공을 눈으로 따라갑니다(공이 없으면 코트 가운데)
    if (ballPos) _look.copy(ballPos);
    else _look.set(0, 0.6, 0);
    ump.lookAt(_look);
    for (const k of kids) k.update(dt);
  }
  return { group, update, setBoard, setCrowdDensity: people.setDensity };
}

// ================================================================
// 라켓: 손(그립) 원점, +y = 헤드 쪽, +z = 줄 면 법선
// 테(헤드 고리·목 두 갈래)는 둥근 직사각형 단면을 경로를 따라 쓸어 만듭니다(줄 홈 쪽이 얇고 앞뒤가 두꺼운 빔).
// 색은 꼭짓점 색: 팀 색 바탕, 3·9시와 목은 검정 카본, 가는 흰 줄. 줄은 캔버스(주줄·횡줄 음영, 가운데 로고)로 alphaTest.
// ================================================================
const R_AX = 0.132; // 헤드 반폭
const R_AY = 0.17; // 헤드 반길이
function headPt(t) {
  // t: 0 = 헤드 끝(위), 시계 방향. 위가 조금 더 넓은 달걀꼴.
  const s = Math.sin(t);
  const c = Math.cos(t);
  return V(R_AX * s * (1 + 0.05 * c), HAND_TO_HEAD + R_AY * c, 0);
}
// 경로(점 목록)를 둥근 직사각형 단면(폭 w: 면 안 방향, 깊이 d: z)으로 쓸기. colorAt(u) 로 꼭짓점 색.
function sweep(pts, closed, w, d, colorAt, nSec = 14) {
  const sec = [];
  const rr = Math.min(w, d) * 0.45;
  for (let i = 0; i < nSec; i++) {
    const a = (i / nSec) * Math.PI * 2;
    // 둥근 직사각형(초타원)
    const cx = Math.sign(Math.cos(a)) * Math.pow(Math.abs(Math.cos(a)), 0.55) * (w / 2);
    const cz = Math.sign(Math.sin(a)) * Math.pow(Math.abs(Math.sin(a)), 0.55) * (d / 2);
    sec.push([cx, cz]);
  }
  void rr;
  const n = pts.length;
  const pos = [];
  const col = [];
  const idx = [];
  const Zv = V(0, 0, 1);
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const a = pts[closed ? (i - 1 + n) % n : Math.max(0, i - 1)];
    const b = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    const T = V().subVectors(b, a).normalize();
    const N = V().crossVectors(T, Zv).normalize(); // 면 안 바깥쪽
    const c = colorAt(i / (closed ? n : n - 1), p);
    for (const [cx, cz] of sec) {
      pos.push(p.x + N.x * cx, p.y + N.y * cx, p.z + cz);
      col.push(c.r, c.g, c.b);
    }
  }
  const rings = closed ? n : n - 1;
  for (let i = 0; i < rings; i++) {
    const i2 = (i + 1) % n;
    for (let k = 0; k < nSec; k++) {
      const k2 = (k + 1) % nSec;
      const a = i * nSec + k;
      const b = i2 * nSec + k;
      const c = i2 * nSec + k2;
      const dd = i * nSec + k2;
      idx.push(a, b, dd, b, c, dd);
    }
  }
  if (!closed) {
    // 끝 마개
    for (const [ring, flip] of [[0, true], [n - 1, false]]) {
      const ci = pos.length / 3;
      const p = pts[ring];
      pos.push(p.x, p.y, p.z);
      col.push(col[ring * nSec * 3], col[ring * nSec * 3 + 1], col[ring * nSec * 3 + 2]);
      for (let k = 0; k < nSec; k++) {
        const k2 = (k + 1) % nSec;
        if (flip) idx.push(ci, ring * nSec + k2, ring * nSec + k);
        else idx.push(ci, ring * nSec + k, ring * nSec + k2);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const stringTex = (() => {
  const t = tex(canvas(512, 640, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const mains = 16;
    const crosses = 19;
    // 횡줄 먼저(아래), 주줄이 위로 지나가며 교차점에 그늘
    for (let i = 1; i < crosses + 1; i++) {
      const y = (i / (crosses + 1)) * h;
      const gr = g.createLinearGradient(0, y - 3, 0, y + 3);
      gr.addColorStop(0, 'rgba(150,150,140,1)');
      gr.addColorStop(0.5, 'rgba(250,250,242,1)');
      gr.addColorStop(1, 'rgba(140,140,130,1)');
      g.fillStyle = gr;
      g.fillRect(0, y - 2.6, w, 5.2);
    }
    for (let i = 1; i < mains + 1; i++) {
      const x = (i / (mains + 1)) * w;
      g.fillStyle = 'rgba(0,0,0,0.35)';
      g.fillRect(x - 4.5, 0, 9, h);
      const gr = g.createLinearGradient(x - 3, 0, x + 3, 0);
      gr.addColorStop(0, 'rgba(160,160,150,1)');
      gr.addColorStop(0.5, 'rgba(255,255,248,1)');
      gr.addColorStop(1, 'rgba(150,150,140,1)');
      g.fillStyle = gr;
      g.fillRect(x - 2.8, 0, 5.6, h);
    }
    // 가운데 로고(줄에 칠한 글자 P): 줄 위에만 보이도록 source-atop
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = 'rgba(20,20,24,0.9)';
    g.font = '400 300px Anton, Impact, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('P', w / 2, h / 2 + 10);
    g.globalCompositeOperation = 'source-over';
  }));
  t.anisotropy = 8;
  return t;
})();
const gripTex = (color) => tex(canvas(64, 256, (g, w, h) => {
  g.fillStyle = '#f4f4f0';
  g.fillRect(0, 0, w, h);
  // 오버그립 감은 자리(사선 겹침 그늘)와 구멍 무늬
  for (let y = -h; y < h * 2; y += 22) {
    const gr = g.createLinearGradient(0, y, 0, y + 22);
    gr.addColorStop(0, 'rgba(0,0,0,0.22)');
    gr.addColorStop(0.25, 'rgba(0,0,0,0.0)');
    gr.addColorStop(1, 'rgba(0,0,0,0.06)');
    g.save();
    g.transform(1, 0.34, 0, 1, 0, 0);
    g.fillStyle = gr;
    g.fillRect(0, y, w, 22);
    g.restore();
  }
  g.fillStyle = 'rgba(0,0,0,0.05)';
  for (let y = 3; y < h; y += 6) for (let x = 3; x < w; x += 6) g.fillRect(x, y, 1.5, 1.5);
  // 끝 테이프(팀 색)
  g.fillStyle = color;
  g.fillRect(0, h - 22, w, 22);
  g.fillStyle = 'rgba(255,255,255,0.35)';
  g.fillRect(0, h - 22, w, 3);
}));
const buttTex = tex(canvas(128, 128, (g, w, h) => {
  g.fillStyle = '#16181d';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(255,255,255,0.5)';
  g.lineWidth = 4;
  g.beginPath();
  g.arc(w / 2, h / 2, w * 0.38, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = '#f4f4f0';
  g.font = '400 64px Anton, Impact, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('P', w / 2, h / 2 + 3);
}));

export function makeRacket(color) {
  const g = new THREE.Group();
  const team = new THREE.Color(color);
  const black = new THREE.Color('#15171c');
  const white = new THREE.Color('#f2f2ee');
  const frameMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.12 });
  // 헤드 고리: 3·9시 근처 검정, 위 끝 범퍼 검정, 가는 흰 줄 두 개
  const N = 112;
  const head = [];
  for (let i = 0; i < N; i++) head.push(headPt((i / N) * Math.PI * 2));
  const headCol = (u) => {
    const a = u * Math.PI * 2;
    const side = Math.abs(Math.sin(a));
    if (Math.cos(a) > 0.93) return black; // 범퍼
    if (side > 0.97) return black;
    if (Math.abs(side - 0.9) < 0.012) return white;
    return team;
  };
  const geos = [sweep(head, true, 0.012, 0.026, headCol)];
  // 목: 헤드 아래 옆(±150°)에서 손잡이 위(0.13)로 내려오는 두 갈래
  for (const s of [-1, 1]) {
    const p0 = headPt(Math.PI - s * 0.62);
    const pts = [];
    const c = new THREE.CatmullRomCurve3([p0, V(s * 0.07, 0.25, 0), V(s * 0.03, 0.17, 0), V(s * 0.012, 0.125, 0)]);
    for (let i = 0; i <= 20; i++) pts.push(c.getPoint(i / 20));
    geos.push(sweep(pts, false, 0.013, 0.024, (u) => (u > 0.55 ? black : u < 0.08 ? team : team.clone().lerp(black, (u - 0.08) / 0.47))));
  }
  const frame = new THREE.Mesh(mergeGeometries(geos), frameMat);
  frame.castShadow = true;
  g.add(frame);
  // 줄: 헤드 안쪽 모양 그대로 판(알파 테스트)
  const shape = new THREE.Shape();
  for (let i = 0; i <= 64; i++) {
    const p = headPt((i / 64) * Math.PI * 2);
    const q = V(p.x * 0.94, HAND_TO_HEAD + (p.y - HAND_TO_HEAD) * 0.955, 0);
    if (i === 0) shape.moveTo(q.x, q.y);
    else shape.lineTo(q.x, q.y);
  }
  const sg = new THREE.ShapeGeometry(shape, 24);
  {
    const p = sg.attributes.position;
    const uv = sg.attributes.uv;
    for (let k = 0; k < p.count; k++) uv.setXY(k, (p.getX(k) + R_AX) / (2 * R_AX), (p.getY(k) - (HAND_TO_HEAD - R_AY)) / (2 * R_AY));
  }
  const stringMat = new THREE.MeshStandardMaterial({ map: stringTex, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.55 });
  const strings = new THREE.Mesh(sg, stringMat);
  g.add(strings);
  // 손잡이: 팔각 기둥(오버그립) + 아래 퍼짐 + 끝마개 로고, 위 목 이음(팀 색)
  const gripMat = new THREE.MeshStandardMaterial({ map: gripTex(color), roughness: 0.85 });
  const gp = [[0.0, -0.072], [0.0172, -0.072], [0.0178, -0.064], [0.0158, -0.052], [0.0152, 0.0], [0.0148, 0.1], [0.0145, 0.118]].map(([r, y]) => new THREE.Vector2(r, y));
  const gripG = new THREE.LatheGeometry(gp, 8);
  const grip = new THREE.Mesh(gripG, gripMat);
  grip.castShadow = true;
  g.add(grip);
  const capMat = new THREE.MeshStandardMaterial({ map: buttTex, roughness: 0.5 });
  const cap = new THREE.Mesh(new THREE.CircleGeometry(0.0172, 16).rotateX(Math.PI / 2), capMat);
  cap.position.y = -0.0722;
  g.add(cap);
  const collarMat = new THREE.MeshPhysicalMaterial({ color, roughness: 0.3, metalness: 0.2, clearcoat: 1 });
  const cp = [[0.0, 0.114], [0.0152, 0.114], [0.0158, 0.122], [0.0135, 0.14], [0.0, 0.14]].map(([r, y]) => new THREE.Vector2(r, y));
  const collar = new THREE.Mesh(new THREE.LatheGeometry(cp, 16), collarMat);
  g.add(collar);
  // 선수 dispose() 가 함께 풀 재질(줄·끝마개 텍스처는 공유라 남깁니다)
  g.userData.mats = [frameMat, stringMat, gripMat, capMat, collarMat];
  g.userData.shared = [stringTex, buttTex];
  return g;
}

// ================================================================
// 공
// ================================================================
const ballTex = (() => {
  const W = 512;
  const H = 256;
  const c = canvas(W, H, (g) => {
    g.fillStyle = '#d8ef3a';
    g.fillRect(0, 0, W, H);
    // 보송한 털: 밝고 어두운 잔점
    for (let i = 0; i < 9000; i++) {
      const a = 0.05 + Math.random() * 0.12;
      g.fillStyle = Math.random() < 0.5 ? `rgba(255,255,200,${a})` : `rgba(110,130,10,${a})`;
      g.fillRect(Math.random() * W, Math.random() * H, 1 + Math.random() * 2, 1 + Math.random() * 2);
    }
    // 솔기: 구 위의 테니스공 곡선을 경위도 그림으로 옮겨 그립니다(three SphereGeometry UV 와 같은 방식).
    const a = 0.72;
    const b = 0.28;
    const cz = 2 * Math.sqrt(a * b);
    g.fillStyle = '#f7f9ee';
    const N = 2400;
    for (let i = 0; i < N; i++) {
      const t = (i / N) * Math.PI * 2;
      const x = a * Math.cos(t) + b * Math.cos(3 * t);
      const y = a * Math.sin(t) - b * Math.sin(3 * t);
      const z = cz * Math.sin(2 * t);
      // 공의 위(+y)를 곡선의 z 로 돌려 솔기가 적도를 감싸게 합니다.
      const px = x;
      const py = z;
      const pz = y;
      const th = Math.acos(Math.max(-1, Math.min(1, py)));
      let ph = Math.atan2(pz, -px);
      if (ph < 0) ph += Math.PI * 2;
      const u = ph / (Math.PI * 2);
      const cx = u * W;
      const cy = (th / Math.PI) * H;
      const rr = 3.2 / Math.max(0.35, Math.sin(th));
      g.beginPath();
      g.ellipse(cx, cy, rr, 3.2, 0, 0, Math.PI * 2);
      g.fill();
      if (cx < rr) {
        g.beginPath();
        g.ellipse(cx + W, cy, rr, 3.2, 0, 0, Math.PI * 2);
        g.fill();
      }
      if (cx > W - rr) {
        g.beginPath();
        g.ellipse(cx - W, cy, rr, 3.2, 0, 0, Math.PI * 2);
        g.fill();
      }
    }
  });
  return tex(c);
})();

export function makeBall() {
  const m = new THREE.Mesh(new THREE.SphereGeometry(BALL_VIS, 28, 18), new THREE.MeshPhysicalMaterial({
    map: ballTex, roughness: 0.92, sheen: 1, sheenColor: new THREE.Color('#f6ff9e'), sheenRoughness: 0.45,
    emissive: '#3a4400', emissiveIntensity: 0.25
  }));
  m.castShadow = true;
  return m;
}
export function makeBlob() {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6 }));
  m.renderOrder = 2;
  return m;
}

// 꼬리: 카메라를 향하는 띠
const _t1 = new THREE.Vector3();
const _t2 = new THREE.Vector3();
const _t3 = new THREE.Vector3();
export function makeTrail(n = 16) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 2 * 4), 4));
  const idx = [];
  for (let i = 0; i < n - 1; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  mesh.userData = { n, pts: [] };
  return mesh;
}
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
    _t3.crossVectors(_t1, _t2);
    if (_t3.lengthSq() < 1e-12) _t3.set(0, 1, 0);
    _t3.normalize();
    const f = k / (count - 1);
    const w = BALL_VIS * (0.2 + 0.8 * f);
    pos.setXYZ(i * 2, p[0] + _t3.x * w, p[1] + _t3.y * w, p[2] + _t3.z * w);
    pos.setXYZ(i * 2 + 1, p[0] - _t3.x * w, p[1] - _t3.y * w, p[2] - _t3.z * w);
    const a = i < count ? f * f * 0.6 : 0;
    col.setXYZW(i * 2, 1, 1, 0.75, a);
    col.setXYZW(i * 2 + 1, 1, 1, 0.75, a);
  }
  pos.needsUpdate = true;
  col.needsUpdate = true;
}
