// 에어하키 3D 모델: 오락실 테이블(광택 판·공기 구멍·네온 레일·골문 홈·옆 점수판·캐비닛), 말렛, 퍽, 꼬리,
// 불꽃 입자, 오락실 방(카펫·네온 간판·게임기). 모두 코드로 만듭니다(이미지 파일 없음).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RINK } from './physics.js';
import { makeHuman } from '/common/human.js';

const { W, L, PR, MR, GOAL, TOP } = RINK;
export const RW = 0.075; // 레일 폭
export const RH = 0.05; // 판 위로 올라온 레일 높이
const FONT_D = 'Anton, Impact, "Pretendard Variable", sans-serif';
const FONT_S = '"Pretendard Variable", Pretendard, -apple-system, "Apple SD Gothic Neo", sans-serif';
const V2 = (x, y) => new THREE.Vector2(x, y);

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
function rand(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9;
    s ^= s >>> 13;
    return ((s >>> 0) % 100000) / 100000;
  };
}
export function shade(hex, k) {
  const c = new THREE.Color(hex);
  if (k >= 0) c.lerp(new THREE.Color('#ffffff'), k);
  else c.lerp(new THREE.Color('#000000'), -k);
  return `#${c.getHexString()}`;
}
// ---------- 합치기 도우미 ----------
// 움직이지 않는 작은 부품은 재질별로 한 모양에 모아 그리기 호출을 줄입니다.
// 모든 조각을 색인 없는 모양 + (위치·법선·uv·꼭짓점 색) 네 속성으로 맞춘 뒤 합칩니다.
const _bc = new THREE.Color();
const KEEP = ['position', 'normal', 'uv', 'color'];
function prep(geo, matrix, color) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (matrix) g.applyMatrix4(matrix);
  const n = g.attributes.position.count;
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
  _bc.set(color == null ? '#ffffff' : color);
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    col[i * 3] = _bc.r;
    col[i * 3 + 1] = _bc.g;
    col[i * 3 + 2] = _bc.b;
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  for (const k of Object.keys(g.attributes)) if (!KEEP.includes(k)) g.deleteAttribute(k);
  g.morphAttributes = {};
  g.clearGroups();
  return g;
}
// 재질 묶음(group)마다 따로 떼어 냅니다(ExtrudeGeometry: 0 = 앞뒤 면, 1 = 옆 벽).
function splitGroups(geo) {
  const src = geo.index ? geo.toNonIndexed() : geo;
  const out = {};
  for (const gr of src.groups) {
    const g = new THREE.BufferGeometry();
    for (const k of Object.keys(src.attributes)) {
      const a = src.attributes[k];
      g.setAttribute(k, new THREE.BufferAttribute(a.array.slice(gr.start * a.itemSize, (gr.start + gr.count) * a.itemSize), a.itemSize));
    }
    (out[gr.materialIndex] ||= []).push(g);
  }
  for (const k of Object.keys(out)) out[k] = out[k].length > 1 ? mergeGeometries(out[k]) : out[k][0];
  return out;
}
class Bucket {
  constructor() {
    this.parts = new Map();
  }
  add(key, geo, matrix, color) {
    if (!this.parts.has(key)) this.parts.set(key, []);
    this.parts.get(key).push(prep(geo, matrix, color));
    return this;
  }
  // mats: { key: material } → 키마다 메시 하나
  build(mats, group, opts = {}) {
    // 키 'side@2' 처럼 @ 뒤는 묶음 이름(같은 재질이라도 따로 메시를 만들어 화면 밖이면 통째로 빠지게)
    for (const [key, list] of this.parts) {
      const mk = key.split('@')[0];
      if (!mats[mk]) continue;
      const geo = mergeGeometries(list);
      for (const p of list) p.dispose();
      const m = new THREE.Mesh(geo, mats[mk]);
      m.castShadow = !!(opts.cast && opts.cast.includes(mk));
      m.receiveShadow = opts.receive !== false;
      m.name = key;
      group.add(m);
    }
    this.parts.clear();
    return group;
  }
}
const _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _t = new THREE.Vector3();
// 자리(x,y,z)·회전(rx,ry,rz)·크기(sx,sy,sz)로 행렬 하나
function mat4(x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  return new THREE.Matrix4().compose(_t.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
}
// 바닥에 까는 부드러운 접촉 그림자(네모 끝이 흐린 검은 판)
export const blobTex = tex(canvas(128, 128, (g, w, h) => {
  const img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = Math.abs((x + 0.5) / w - 0.5) * 2;
      const v = Math.abs((y + 0.5) / h - 0.5) * 2;
      const d = Math.pow(Math.pow(u, 4) + Math.pow(v, 4), 0.25); // 둥근 네모
      const a = Math.max(0, Math.min(1, (1 - d) / 0.55));
      const k = (y * w + x) * 4;
      img.data[k] = img.data[k + 1] = img.data[k + 2] = Math.round(a * a * (3 - 2 * a) * 255); // alphaMap 은 초록 채널을 읽습니다
      img.data[k + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
}), false);
export const blobMat = new THREE.MeshBasicMaterial({ color: '#000000', alphaMap: blobTex, transparent: true, opacity: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });

function rgba(hex, a) {
  const c = new THREE.Color(hex);
  return `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},${a})`;
}

export const glowTex = tex(canvas(128, 128, (g, w, h) => {
  const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  gr.addColorStop(0.6, 'rgba(255,255,255,0.12)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
}));
const ringTex = tex(canvas(256, 256, (g, w, h) => {
  const gr = g.createRadialGradient(w / 2, h / 2, w * 0.3, w / 2, h / 2, w / 2);
  gr.addColorStop(0, 'rgba(255,255,255,0)');
  gr.addColorStop(0.62, 'rgba(255,255,255,0.9)');
  gr.addColorStop(0.75, 'rgba(255,255,255,0.35)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
}));
// 레일 네온이 흰 판에 번지는 빛(가장자리 → 안쪽으로 옅어짐)
const spillTex = tex(canvas(8, 128, (g, w, h) => {
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.25, 'rgba(255,255,255,0.45)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
}));

const additive = (map, color, opacity = 1) => new THREE.MeshBasicMaterial({
  map, color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
});
const neonMat = (color, k = 3) => new THREE.MeshStandardMaterial({ color: '#000000', emissive: color, emissiveIntensity: k, roughness: 0.4 });

// ================================================================
// 판(플레이필드): 광택 흰 판 + 공기 구멍 + 선. 팀 색이 바뀌면 다시 그립니다.
// 캔버스 가로 = x(폭), 세로 = z(길이), 캔버스 위쪽 = 먼 쪽(z = −L/2, 위쪽 팀)
// ================================================================
const PX = 1024; // 1m 당 픽셀
function drawField(g, cA, cB) {
  const w = W * PX;
  const h = L * PX;
  const k = PX;
  const X = (x) => (x + W / 2) * k;
  const Z = (z) => (z + L / 2) * k;
  g.fillStyle = '#f1f3f6';
  g.fillRect(0, 0, w, h);
  // 아주 옅은 결(밋밋하지 않게)
  const r = rand(7);
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.35)' : 'rgba(120,130,150,0.035)';
    g.fillRect(r() * w, r() * h, 1 + r() * 3, 1 + r() * 3);
  }
  // 골 크리스(반원)
  const crease = (z, dir, c) => {
    g.beginPath();
    g.arc(X(0), Z(z), 0.24 * k, dir > 0 ? Math.PI : 0, dir > 0 ? 2 * Math.PI : Math.PI);
    g.closePath();
    g.fillStyle = rgba(c, 0.11);
    g.fill();
    g.lineWidth = 9;
    g.strokeStyle = rgba(c, 0.9);
    g.beginPath();
    g.arc(X(0), Z(z), 0.24 * k, dir > 0 ? Math.PI : 0, dir > 0 ? 2 * Math.PI : Math.PI);
    g.stroke();
  };
  crease(L / 2, 1, cA);
  crease(-L / 2, -1, cB);
  // 공격선(팀 색)
  for (const [z, c] of [[0.5, cA], [-0.5, cB]]) {
    g.fillStyle = rgba(c, 0.55);
    g.fillRect(0, Z(z) - 4, w, 8);
    for (const x of [-0.27, 0.27]) {
      g.beginPath();
      g.arc(X(x), Z(z), 0.028 * k, 0, Math.PI * 2);
      g.fillStyle = rgba(c, 0.85);
      g.fill();
    }
  }
  // 가운데 선과 원
  g.fillStyle = '#e2323f';
  g.fillRect(0, Z(0) - 6, w, 12);
  g.beginPath();
  g.arc(X(0), Z(0), 0.165 * k, 0, Math.PI * 2);
  g.fillStyle = 'rgba(226,50,63,0.05)';
  g.fill();
  g.lineWidth = 9;
  g.strokeStyle = '#e2323f';
  g.stroke();
  g.beginPath();
  g.arc(X(0), Z(0), 0.03 * k, 0, Math.PI * 2);
  g.fillStyle = '#e2323f';
  g.fill();
  // 가운데 글자
  g.save();
  g.translate(X(0), Z(0));
  g.font = `400 ${0.05 * k}px ${FONT_D}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = 'rgba(40,48,66,0.28)';
  g.fillText('AIR HOCKEY', 0, -0.075 * k);
  g.font = `800 ${0.022 * k}px ${FONT_S}`;
  g.fillText('PHONE ARCADE', 0, 0.075 * k);
  g.restore();
  // 공기 구멍: 2.5cm 간격
  const step = 0.025 * k;
  for (let y = step / 2; y < h; y += step) {
    for (let x = step / 2; x < w; x += step) {
      g.beginPath();
      g.arc(x, y, 3.1, 0, Math.PI * 2);
      g.fillStyle = 'rgba(120,128,142,0.55)';
      g.fill();
      g.beginPath();
      g.arc(x + 0.4, y + 0.5, 1.9, 0, Math.PI * 2);
      g.fillStyle = 'rgba(46,52,64,0.85)';
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.8)';
      g.fillRect(x - 2.4, y - 3.2, 2, 1);
    }
  }
  // 레일 아래 그늘(접촉 그림자)
  const edge = (x0, y0, x1, y1, gx0, gy0, gx1, gy1) => {
    const gr = g.createLinearGradient(gx0, gy0, gx1, gy1);
    gr.addColorStop(0, 'rgba(10,14,24,0.32)');
    gr.addColorStop(1, 'rgba(10,14,24,0)');
    g.fillStyle = gr;
    g.fillRect(x0, y0, x1 - x0, y1 - y0);
  };
  const s = 22;
  edge(0, 0, s, h, 0, 0, s, 0);
  edge(w - s, 0, w, h, w, 0, w - s, 0);
  edge(0, 0, w, s, 0, 0, 0, s);
  edge(0, h - s, w, h, 0, h, 0, h - s);
}

export function makePlayfield() {
  const c = canvas(W * PX, L * PX, (g) => drawField(g, '#ff5a5f', '#3ab4ff'));
  const map = tex(c);
  map.anisotropy = 16;
  // 거칠기 무늬: 말렛이 많이 지나가는 자리(골문 앞·가운데)에 둥근 닦인 자국, 판 전체에 옅은 얼룩.
  // 값 0.5 = 기본(roughness 0.4 × 0.5 = 0.2), 밝을수록 반사가 흐려집니다.
  const rough = tex(canvas(256, 512, (g, w, h) => {
    const r = rand(23);
    g.fillStyle = 'rgb(128,128,128)';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 60; i++) {
      const c = 110 + Math.floor(r() * 50);
      g.fillStyle = `rgba(${c},${c},${c},0.35)`;
      g.beginPath();
      g.ellipse(r() * w, r() * h, 8 + r() * 30, 6 + r() * 24, r() * 3, 0, Math.PI * 2);
      g.fill();
    }
    g.lineCap = 'round';
    for (const [cy, n] of [[h * 0.84, 70], [h * 0.16, 70], [h * 0.5, 30]]) {
      for (let i = 0; i < n; i++) {
        const cx = w * (0.5 + (r() - 0.5) * 0.7);
        const yy = cy + (r() - 0.5) * h * 0.18;
        const rad = 6 + r() * 26;
        const a0 = r() * Math.PI * 2;
        const c = 150 + Math.floor(r() * 70);
        g.strokeStyle = `rgba(${c},${c},${c},${0.25 + r() * 0.35})`;
        g.lineWidth = 0.8 + r() * 1.6;
        g.beginPath();
        g.arc(cx, yy, rad, a0, a0 + 0.6 + r() * 2.2);
        g.stroke();
      }
    }
  }), false);
  rough.anisotropy = 8;
  const mat = new THREE.MeshPhysicalMaterial({ map, roughness: 0.4, roughnessMap: rough, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.08, clearcoatRoughnessMap: rough, envMapIntensity: 0.25 }); // RoomEnvironment 조명 상자가 판에 하얗게 비치지 않게
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, L), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = TOP;
  mesh.receiveShadow = true;
  return {
    mesh,
    setColors(cA, cB) {
      drawField(c.getContext('2d'), cA, cB);
      map.needsUpdate = true;
    }
  };
}

// ================================================================
// 레일과 네온, 골문 홈
// ================================================================
const railMat = new THREE.MeshPhysicalMaterial({ color: '#0e1117', roughness: 0.3, metalness: 0.25, clearcoat: 1, clearcoatRoughness: 0.08 });
const chromeMat = new THREE.MeshStandardMaterial({ color: '#d9dee6', roughness: 0.18, metalness: 1 });
const darkMetal = new THREE.MeshStandardMaterial({ color: '#1b1f28', roughness: 0.42, metalness: 0.7 });
const blackMat = new THREE.MeshStandardMaterial({ color: '#06070a', roughness: 0.6 });
// 레일 철물: 반짝이는 크롬은 네온 옆에서 블룸으로 번지므로 무광 은색
const hwMat = new THREE.MeshStandardMaterial({ color: '#9aa1ad', roughness: 0.38, metalness: 1 });
const capMat = new THREE.MeshStandardMaterial({ color: '#15171c', roughness: 0.55 });
const cornerMat = new THREE.MeshPhysicalMaterial({ color: '#2a2f39', roughness: 0.34, metalness: 0.85, clearcoat: 0.4, clearcoatRoughness: 0.2 });
const slotMat = new THREE.MeshStandardMaterial({ color: '#06070a', roughness: 0.6, side: THREE.BackSide });
const SLOT_D = RW - 0.01; // 골문 홈 앞뒤 길이(판 끝 ~ 뒤 턱 안쪽 면 바로 앞)
const SLOT_H = 0.07; // 골문 홈 깊이(떨어지는 퍽 −0.06 이 바닥에 안 닿게)

// goal: 골문 폭(m). 난이도마다 달라서 대기실에서 바뀌면 scene.setGoal 이 레일을 새로 만듭니다.
export function makeRails(goalW = RINK.GOAL) {
  const GOAL = goalW; // 아래 코드는 이 판의 골문 폭을 씁니다
  const g = new THREE.Group();
  const yC = TOP + RH / 2 - 0.012;
  const hgt = RH + 0.024;
  const sideLen = L + 2 * RW;
  // 레일·골문 홈·네온 관·번지는 빛을 재질별로 합칩니다(예전 메시 26개 → 8개). 골문 폭이 바뀌면 통째로 다시 만듭니다.
  const RB = new Bucket();
  // 옆 레일
  const sideGeo = new RoundedBoxGeometry(RW, hgt, sideLen, 4, 0.016);
  for (const sx of [-1, 1]) RB.add('rail', sideGeo, mat4(sx * (W / 2 + RW / 2), yC, 0));
  const endLen = (W - GOAL) / 2;
  const endGeo = new RoundedBoxGeometry(endLen, hgt, RW, 4, 0.016);
  const slotGeo = new THREE.BoxGeometry(GOAL - 0.002, SLOT_H, SLOT_D);
  const lipGeo = new THREE.BoxGeometry(GOAL + 0.01, 0.006, 0.008);
  const backGeo = new RoundedBoxGeometry(GOAL + 0.02, hgt * 0.62, 0.03, 3, 0.01);
  for (const sz of [-1, 1]) {
    for (const sx of [-1, 1]) RB.add('rail', endGeo, mat4(sx * (GOAL / 2 + endLen / 2), yC, sz * (L / 2 + RW / 2)));
    // 골문 홈: 레일 사이로 뚫린 검은 구멍과 크롬 테, 안쪽 골 램프
    // 안쪽 면만 그리는 상자(BackSide)라 위에서 보면 윗면·카메라 쪽 벽은 빠지고 바닥과 먼 벽이 보이는 진짜 홈이 됩니다.
    // 캐비닛 윗판은 이 자리를 비워 둡니다(makeCabinet). 뒤 턱(back) 안쪽 면 바로 앞까지, 옆은 레일 끝면보다 1mm 안쪽.
    RB.add('slot', slotGeo, mat4(0, TOP - SLOT_H / 2, sz * (L / 2 + SLOT_D / 2)));
    RB.add('lip', lipGeo, mat4(0, TOP - 0.001, sz * (L / 2 + 0.002)));
    RB.add('rail', backGeo, mat4(0, TOP + 0.004, sz * (L / 2 + RW + 0.006)));
  }
  // 네온 관: 레일 윗면 안쪽 모서리. 판 위로 번지는 빛(평면의 가로 = 레일 길이, 세로 위쪽(진한 쪽) = 레일 쪽)
  const tubeGeoSide = new THREE.CapsuleGeometry(0.0055, L / 2 - 0.02, 4, 10);
  const tubeGeoEnd = new THREE.CapsuleGeometry(0.0055, endLen - 0.03, 4, 10);
  const spillSide = new THREE.PlaneGeometry(L / 2 - 0.01, 0.09);
  const spillEnd = new THREE.PlaneGeometry(endLen - 0.01, 0.09);
  const matA = neonMat('#ff5a5f');
  const matB = neonMat('#3ab4ff');
  const spillA = additive(spillTex, '#ff5a5f', 0.34);
  const spillB = additive(spillTex, '#3ab4ff', 0.34);
  const yTube = TOP + RH + 0.004;
  for (const sx of [-1, 1]) {
    for (const [team, sz] of [['A', 1], ['B', -1]]) {
      RB.add('tube' + team, tubeGeoSide, mat4(sx * (W / 2 + 0.014), yTube, sz * (L / 4), Math.PI / 2));
      RB.add('spill' + team, spillSide, mat4(sx * (W / 2 - 0.045), TOP + 0.0012, sz * (L / 4), -Math.PI / 2, 0, sx > 0 ? -Math.PI / 2 : Math.PI / 2));
    }
  }
  for (const [team, sz] of [['A', 1], ['B', -1]]) {
    for (const sx of [-1, 1]) {
      RB.add('tube' + team, tubeGeoEnd, mat4(sx * (GOAL / 2 + endLen / 2), yTube, sz * (L / 2 + 0.014), 0, 0, Math.PI / 2));
      RB.add('spill' + team, spillEnd, mat4(sx * (GOAL / 2 + endLen / 2), TOP + 0.0012, sz * (L / 2 - 0.045), -Math.PI / 2, 0, sz > 0 ? Math.PI : 0));
    }
  }
  RB.build({ rail: railMat, slot: slotMat, lip: chromeMat, tubeA: matA, tubeB: matB, spillA, spillB }, g, { cast: ['rail'] });
  for (const m of g.children) if (m.name.startsWith('spill')) m.renderOrder = 2;
  for (const geo of [sideGeo, endGeo, slotGeo, lipGeo, backGeo, tubeGeoSide, tubeGeoEnd, spillSide, spillEnd]) geo.dispose();
  // 철물: 네온 관 고정 집게, 관 끝 고무 마개, 레일 윗면 나사, 바깥 모서리 금속 덮개. 재질별로 합칩니다.
  {
    const B = new Bucket();
    const clip = new THREE.TorusGeometry(0.0068, 0.0016, 6, 14, Math.PI);
    const clipFoot = new THREE.BoxGeometry(0.019, 0.002, 0.005);
    const endCap = new THREE.CylinderGeometry(0.0072, 0.0072, 0.01, 14);
    const screw = new THREE.SphereGeometry(0.0042, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    screw.scale(1, 0.45, 1);
    const yTop = TOP + RH - 0.0005;
    // 집게: 관을 덮는 반고리(관 축에 수직) + 레일에 닿는 발
    const clipAt = (x, z, alongZ) => {
      const ry = alongZ ? 0 : Math.PI / 2;
      B.add('hw', clip, mat4(x, yTube, z, 0, ry, 0));
      B.add('hw', clipFoot, mat4(x, yTop + 0.001, z, 0, ry, 0));
    };
    const sideHalf = (L / 2 - 0.02) / 2 + 0.0055;
    for (const sx of [-1, 1]) {
      const x = sx * (W / 2 + 0.014);
      for (const sz of [1, -1]) {
        const c = sz * (L / 4);
        for (const k of [-0.36, 0, 0.36]) clipAt(x, c + k, true);
        for (const e of [-1, 1]) B.add('cap', endCap, mat4(x, yTube, c + e * sideHalf, Math.PI / 2, 0, 0));
      }
      // 나사: 레일 바깥쪽 절반에 30cm 마다
      for (let z = -L / 2 + 0.1; z <= L / 2 - 0.09; z += 0.2) B.add('hw', screw, mat4(sx * (W / 2 + 0.052), yTop, z));
    }
    const endHalf = (endLen - 0.03) / 2 + 0.0055;
    for (const sz of [-1, 1]) {
      const z = sz * (L / 2 + 0.014);
      for (const sx of [-1, 1]) {
        const cx = sx * (GOAL / 2 + endLen / 2);
        clipAt(cx, z, false);
        for (const e of [-1, 1]) B.add('cap', endCap, mat4(cx + e * endHalf, yTube, z, 0, 0, Math.PI / 2));
        B.add('hw', screw, mat4(cx, yTop, sz * (L / 2 + 0.054)));
      }
    }
    // 바깥 네 모서리: 레일보다 조금 큰 금속 덮개(둥근 상자) + 가운데 나사
    const corner = new RoundedBoxGeometry(RW + 0.012, hgt + 0.006, RW + 0.012, 3, 0.012);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const x = sx * (W / 2 + RW / 2 + 0.003);
        const z = sz * (L / 2 + RW / 2 + 0.003);
        B.add('corner', corner, mat4(x, yC + 0.003, z));
        B.add('hw', screw, mat4(x, yC + hgt / 2 + 0.006, z, 0, 0, 0, 1.4, 1, 1.4));
      }
    }
    B.build({ hw: hwMat, cap: capMat, corner: cornerMat }, g, { cast: ['corner'] });
    for (const geo of [clip, clipFoot, endCap, screw, corner]) geo.dispose();
  }
  // 골 램프: 골문 홈 네 안쪽 벽을 두르는 띠(뚜껑 없는 네모 관). 어느 쪽 카메라에서든 먼 벽 쪽 띠가 보입니다.
  // 경기 카메라는 1P 쪽에 있어 가까운 골문은 판 쪽 벽, 먼 골문은 뒤 벽이 보이므로 한 벽에만 붙이면 한쪽이 안 보입니다.
  const goalLamps = {};
  const lampCol = { A: new THREE.Color('#ff5a5f'), B: new THREE.Color('#3ab4ff') };
  const lampGeo = new THREE.CylinderGeometry(Math.SQRT1_2, Math.SQRT1_2, 0.012, 4, 1, true);
  lampGeo.rotateY(Math.PI / 4); // 마름모 → 축에 맞춘 1×1 네모
  lampGeo.scale(GOAL - 0.008, 1, SLOT_D - 0.006);
  for (const [team, sz] of [['A', 1], ['B', -1]]) {
    const lm = neonMat(lampCol[team], 0.6);
    lm.side = THREE.BackSide;
    const lamp = new THREE.Mesh(lampGeo, lm);
    lamp.position.set(0, TOP - 0.012, sz * (L / 2 + SLOT_D / 2));
    g.add(lamp);
    goalLamps[team] = lamp;
  }
  const pulse = { A: 0, B: 0 };
  const base = { A: 3.2, B: 3.2 };
  return {
    group: g,
    goal: goalW,
    // 다시 만들 때 이 판에서만 쓴 모양·재질을 GPU 에서 내립니다(railMat·chromeMat·slotMat 같은 공용 재질은 그대로).
    dispose() {
      g.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
      for (const m of [matA, matB, spillA, spillB, goalLamps.A.material, goalLamps.B.material]) m.dispose();
    },
    setColors(cA, cB) {
      matA.emissive.set(cA);
      matB.emissive.set(cB);
      spillA.color.set(cA);
      spillB.color.set(cB);
      lampCol.A.set(cA);
      lampCol.B.set(cB);
      goalLamps.A.material.emissive.set(cA);
      goalLamps.B.material.emissive.set(cB);
    },
    // 팀 레일을 번쩍(골, 강타)
    flash(team, k = 1) {
      pulse[team] = Math.max(pulse[team], k);
    },
    goalLamp(team, color) {
      goalLamps[team].material.emissive.set(color);
      goalLamps[team].userData.t = 1;
    },
    update(dt, now) {
      for (const team of ['A', 'B']) {
        pulse[team] = Math.max(0, pulse[team] - dt * 1.6);
        const flick = 1 + Math.sin(now * 0.017 + (team === 'A' ? 0 : 2)) * 0.03;
        const p = pulse[team];
        const k = base[team] * flick + p * 7 * (0.6 + 0.4 * Math.abs(Math.sin(now * 0.03)));
        (team === 'A' ? matA : matB).emissiveIntensity = k;
        (team === 'A' ? spillA : spillB).opacity = 0.3 + p * 0.5;
        const lamp = goalLamps[team];
        const lt = lamp.userData.t || 0;
        lamp.userData.t = Math.max(0, lt - dt * 0.45);
        // 번쩍임이 끝나면 넣은 팀 색에서 이 골문 팀 색으로 되돌립니다.
        if (lt > 0 && lamp.userData.t === 0) lamp.material.emissive.copy(lampCol[team]);
        lamp.material.emissiveIntensity = 0.6 + lt * 9 * (0.5 + 0.5 * Math.sign(Math.sin(now * 0.04)));
      }
    }
  };
}

// ================================================================
// 캐비닛(받침): 앞판 그래픽, 크롬 띠, 받침대, 동전 투입구, 바닥 조명
// ================================================================
function drawEnd(g, w, h, color, label) {
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, '#1d2230');
  gr.addColorStop(1, '#0a0c12');
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
  // 탄소 무늬
  for (let y = 0; y < h; y += 6) {
    for (let x = (y / 6) % 2 ? 0 : 6; x < w; x += 12) {
      g.fillStyle = 'rgba(255,255,255,0.025)';
      g.fillRect(x, y, 6, 3);
    }
  }
  // 속도감 줄무늬
  g.save();
  g.translate(w / 2, h / 2);
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      g.beginPath();
      const x0 = sx * (w * 0.2 + i * 46);
      g.moveTo(x0, -h / 2);
      g.lineTo(x0 + sx * 26, -h / 2);
      g.lineTo(x0 + sx * 26 + sx * 60, h / 2);
      g.lineTo(x0 + sx * 60, h / 2);
      g.closePath();
      g.fillStyle = rgba(color, 0.75 - i * 0.22);
      g.fill();
    }
  }
  g.restore();
  g.font = `400 ${h * 0.42}px ${FONT_D}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.shadowColor = color;
  g.shadowBlur = 24;
  g.fillStyle = '#ffffff';
  g.fillText(label, w / 2, h * 0.5);
  g.shadowBlur = 0;
  g.fillStyle = rgba(color, 1);
  g.fillRect(0, h - 10, w, 10);
}
function drawSide(g, w, h, cA, cB) {
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, '#1b2030');
  gr.addColorStop(1, '#08090e');
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
  // 양 끝에서 가운데로 뻗는 팀 색 줄
  for (const [c, dir] of [[cA, 1], [cB, -1]]) {
    for (let i = 0; i < 3; i++) {
      g.beginPath();
      const x0 = dir > 0 ? w * 0.02 + i * 40 : w * 0.98 - i * 40;
      g.moveTo(x0, h * 0.25);
      g.lineTo(x0 + dir * (w * 0.32 - i * 60), h * 0.25);
      g.lineTo(x0 + dir * (w * 0.3 - i * 60), h * 0.36);
      g.lineTo(x0, h * 0.36);
      g.closePath();
      g.fillStyle = rgba(c, 0.8 - i * 0.22);
      g.fill();
    }
  }
  g.font = `400 ${h * 0.34}px ${FONT_D}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#f4f6fa';
  g.fillText('AIR HOCKEY', w / 2, h * 0.58);
  g.font = `800 ${h * 0.11}px ${FONT_S}`;
  g.fillStyle = 'rgba(255,255,255,0.55)';
  g.fillText('PRO  ·  ARCADE  SERIES', w / 2, h * 0.84);
}

export function makeCabinet(goalW = RINK.GOAL) {
  const g = new THREE.Group();
  const OW = W + 2 * RW + 0.03;
  const OL = L + 2 * RW + 0.03;
  const AH = 0.2; // 앞판 높이
  const aTop = TOP - 0.012;
  const endCanvas = [canvas(1024, 200, (c, w, h) => drawEnd(c, w, h, '#ff5a5f', '1P')), canvas(1024, 200, (c, w, h) => drawEnd(c, w, h, '#3ab4ff', '2P'))];
  // 옆면 두 장: 밖에서 볼 때 왼쪽 끝이 +x 면은 아래쪽 팀, −x 면은 위쪽 팀이라 색 순서를 바꿔 그립니다.
  const sideCanvas = [canvas(2048, 200, (c, w, h) => drawSide(c, w, h, '#ff5a5f', '#3ab4ff')), canvas(2048, 200, (c, w, h) => drawSide(c, w, h, '#3ab4ff', '#ff5a5f'))];
  const endTex = endCanvas.map((c) => tex(c));
  const sideTex = sideCanvas.map((c) => tex(c));
  // 앞판 겉칠: 클리어코트를 매끈하게 하면 옆 하늘색 조명이 모서리에 하얀 덩어리로 비쳐 블룸이 번집니다(캐비닛 보기). 반무광으로.
  const face = (map) => new THREE.MeshPhysicalMaterial({ map, roughness: 0.42, metalness: 0.3, clearcoat: 0.35, clearcoatRoughness: 0.45 });
  // 상자 윗면(+y)은 그리지 않고, 골문 홈 두 자리를 비운 윗판으로 따로 덮습니다. 상자 윗면이 있으면 홈 바닥과 골 램프를 가립니다.
  const mats = [face(sideTex[0]), face(sideTex[1]), new THREE.MeshBasicMaterial({ visible: false }), darkMetal, face(endTex[0]), face(endTex[1])];
  const apron = new THREE.Mesh(new THREE.BoxGeometry(OW, AH, OL), mats);
  apron.position.y = aTop - AH / 2;
  apron.castShadow = true;
  apron.receiveShadow = true;
  g.add(apron);
  // 윗판: 골문 폭만큼 두 자리를 비웁니다. 골문 폭이 바뀌면(난이도) 이 모양만 다시 만듭니다.
  const topGeoFor = (gw) => {
    const topShape = new THREE.Shape();
    topShape.moveTo(-OW / 2, -OL / 2);
    topShape.lineTo(OW / 2, -OL / 2);
    topShape.lineTo(OW / 2, OL / 2);
    topShape.lineTo(-OW / 2, OL / 2);
    topShape.closePath();
    for (const sz of [-1, 1]) {
      const z0 = sz * (L / 2);
      const z1 = sz * (L / 2 + RW);
      const hole = new THREE.Path();
      hole.moveTo(-gw / 2, z0);
      hole.lineTo(gw / 2, z0);
      hole.lineTo(gw / 2, z1);
      hole.lineTo(-gw / 2, z1);
      hole.closePath();
      topShape.holes.push(hole);
    }
    const geo = new THREE.ShapeGeometry(topShape);
    geo.rotateX(-Math.PI / 2); // 모양 (x, y) → 바닥 (x, −z), 위를 봅니다. 구멍이 ±z 대칭이라 부호는 상관없음
    return geo;
  };
  const topPlate = new THREE.Mesh(topGeoFor(goalW), darkMetal);
  topPlate.position.y = aTop;
  topPlate.receiveShadow = true;
  g.add(topPlate);
  // 크롬 띠(앞판 위·아래)와 아래 LED 띠(바닥 조명): 각각 한 메시로 합칩니다.
  {
    const CB = new Bucket();
    const bx = new THREE.BoxGeometry(1, 1, 1);
    for (const y of [aTop - 0.004, aTop - AH + 0.004]) {
      for (const sx of [-1, 1]) CB.add('chrome', bx, mat4(sx * (OW / 2 + 0.002), y, 0, 0, 0, 0, 0.012, 0.008, OL + 0.012));
      for (const sz of [-1, 1]) CB.add('chrome', bx, mat4(0, y, sz * (OL / 2 + 0.002), 0, 0, 0, OW + 0.012, 0.008, 0.012));
    }
    for (const sx of [-1, 1]) CB.add('led', bx, mat4(sx * (OW / 2 - 0.02), aTop - AH - 0.006, 0, 0, 0, 0, 0.01, 0.01, OL - 0.06));
    for (const sz of [-1, 1]) CB.add('led', bx, mat4(0, aTop - AH - 0.006, sz * (OL / 2 - 0.02), 0, 0, 0, OW - 0.06, 0.01, 0.01));
    // 거울 크롬이면 위 갓 조명이 긴 띠 하나로 비쳐 블룸에 하얗게 번집니다(경기 화면 오른쪽 위). 솔질한 철로.
    CB.build({ chrome: new THREE.MeshStandardMaterial({ color: '#b4bac4', roughness: 0.36, metalness: 1 }), led: neonMat('#b26bff', 2.4) }, g);
    bx.dispose();
  }
  // 받침대: 사다리꼴 기둥 두 개 + 가운데 들보. 작은 부품은 재질별로 합칩니다(Bucket).
  const pedH = aTop - AH;
  const shape = new THREE.Shape();
  shape.moveTo(-0.5, 0.05);
  shape.lineTo(0.5, 0.05);
  shape.lineTo(0.48, 0.09);
  shape.lineTo(0.36, pedH);
  shape.lineTo(-0.36, pedH);
  shape.lineTo(-0.48, 0.09);
  shape.closePath();
  const pedGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.16, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 3 });
  pedGeo.translate(0, 0, -0.08);
  const pedMat = new THREE.MeshPhysicalMaterial({ color: '#141821', roughness: 0.4, metalness: 0.6, clearcoat: 0.6 });
  for (const sz of [-1, 1]) {
    const p = new THREE.Mesh(pedGeo, pedMat);
    p.position.set(0, 0, sz * 0.66);
    p.castShadow = true;
    p.receiveShadow = true;
    g.add(p);
  }
  const B = new Bucket();
  const PF = 0.092; // 받침대 앞뒤 면(가운데에서)
  // 발: 둥근 받침 보 + 수평 조절 발(크롬 나사 기둥 + 고무 발굽) 네 개씩
  const footBeam = new RoundedBoxGeometry(1.16, 0.05, 0.26, 3, 0.014);
  const stud = new THREE.CylinderGeometry(0.009, 0.009, 0.03, 12);
  const nut = new THREE.CylinderGeometry(0.018, 0.018, 0.01, 6);
  const pad = new THREE.CylinderGeometry(0.032, 0.036, 0.016, 24);
  const boltHead = new THREE.CylinderGeometry(0.009, 0.009, 0.004, 6);
  boltHead.rotateX(Math.PI / 2);
  for (const sz of [-1, 1]) {
    const zc = sz * 0.66;
    B.add('ped', footBeam, mat4(0, 0.051 + 0.025 - 0.002, zc));
    for (const fx of [-0.47, 0.47]) {
      for (const fz of [-0.085, 0.085]) {
        B.add('rubber', pad, mat4(fx, 0.008, zc + fz));
        B.add('chrome', stud, mat4(fx, 0.03, zc + fz));
        B.add('chrome', nut, mat4(fx, 0.044, zc + fz));
      }
    }
    // 받침대 앞뒤 면: 위아래 볼트 줄
    for (const side of [-1, 1]) {
      for (const bx of [-0.3, -0.1, 0.1, 0.3]) B.add('chrome', boltHead, mat4(bx, 0.13, zc + side * (PF + 0.002), 0, side < 0 ? Math.PI : 0));
      for (const bx of [-0.27, 0.27]) B.add('chrome', boltHead, mat4(bx, pedH - 0.05, zc + side * (PF + 0.002), 0, side < 0 ? Math.PI : 0));
    }
    // 바닥 접촉 그림자
    B.add('blob', new THREE.PlaneGeometry(1.4, 0.5).rotateX(-Math.PI / 2), mat4(0, 0.002, zc));
  }
  // 바깥쪽 면 아래: 통풍 망
  const grille = uvRect(new THREE.PlaneGeometry(0.62, 0.12), PR_.grille);
  for (const sz of [-1, 1]) B.add('parts', grille, mat4(0, 0.17, sz * (0.66 + PF + 0.001), 0, sz < 0 ? Math.PI : 0));
  // 먼 받침대 바깥 면: 이름표 판
  B.add('parts', uvRect(new THREE.PlaneGeometry(0.34, 0.128), PR_.plate), mat4(0, 0.33, -(0.66 + PF + 0.001), 0, Math.PI));
  // 가운데 들보(둥근 상자) + 양 끝 덧판
  B.add('ped', new RoundedBoxGeometry(0.17, 0.15, 1.2, 3, 0.02), mat4(0, 0.22, 0));
  for (const sx of [-1, 1]) for (const bz of [-0.4, 0, 0.4]) B.add('chrome', boltHead, mat4(sx * 0.087, 0.22, bz, 0, sx * Math.PI / 2));
  // 앞판 네 모서리: 고무 범퍼(검은 둥근 기둥 + 크롬 모자)
  const bump = new RoundedBoxGeometry(0.05, AH + 0.012, 0.05, 3, 0.018);
  const cap = new THREE.CylinderGeometry(0.014, 0.014, 0.004, 16);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      B.add('rubber', bump, mat4(sx * (OW / 2 - 0.012), aTop - AH / 2, sz * (OL / 2 - 0.012)));
      B.add('chrome', cap, mat4(sx * (OW / 2 - 0.012), aTop + 0.009, sz * (OL / 2 - 0.012)));
    }
  }
  // 동전 투입구(가까운 받침대 앞): 테두리 + 동전 문 그림(빨간 등, 반환구 아래 빛나는 "INSERT COIN" 글씨)
  // 글씨를 문 위에 따로 달면 앞판 아래(받침대 꼭대기)에 묻혀 안 보여서 문 그림 안에 그립니다.
  B.add('ped', new RoundedBoxGeometry(0.25, 0.3, 0.024, 3, 0.008), mat4(0, 0.36, 0.66 + PF + 0.006));
  B.add('parts', uvRect(new THREE.PlaneGeometry(0.21, 0.26), PR_.coin), mat4(0, 0.36, 0.66 + PF + 0.0185));
  B.build({ ped: pedMat, chrome: chromeMat, rubber: new THREE.MeshStandardMaterial({ color: '#0b0c0f', roughness: 0.85 }), parts: getPartsMat(), blob: blobMat }, g, { cast: ['ped'] });
  for (const m of g.children) if (m.material === blobMat) m.renderOrder = 1;
  return {
    group: g,
    setGoal(gw) {
      topPlate.geometry.dispose();
      topPlate.geometry = topGeoFor(gw);
    },
    setColors(cA, cB, nameA, nameB) {
      drawEnd(endCanvas[0].getContext('2d'), 1024, 200, cA, nameA);
      drawEnd(endCanvas[1].getContext('2d'), 1024, 200, cB, nameB);
      endTex[0].needsUpdate = true;
      endTex[1].needsUpdate = true;
      drawSide(sideCanvas[0].getContext('2d'), 2048, 200, cA, cB);
      drawSide(sideCanvas[1].getContext('2d'), 2048, 200, cB, cA);
      sideTex[0].needsUpdate = true;
      sideTex[1].needsUpdate = true;
    }
  };
}

// ================================================================
// 옆 점수판: 긴 옆면 가운데에 붙은 7세그먼트 표시기. 위 = 위쪽 팀, 아래 = 아래쪽 팀
// ================================================================
const SEG = {
  0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg'
};
function seg7(g, x, y, w, h, d, on, off) {
  const t = w * 0.2;
  const lit = SEG[d] || '';
  const bar = (k, x0, y0, horiz, len) => {
    g.beginPath();
    if (horiz) {
      g.moveTo(x0, y0);
      g.lineTo(x0 + t / 2, y0 - t / 2);
      g.lineTo(x0 + len - t / 2, y0 - t / 2);
      g.lineTo(x0 + len, y0);
      g.lineTo(x0 + len - t / 2, y0 + t / 2);
      g.lineTo(x0 + t / 2, y0 + t / 2);
    } else {
      g.moveTo(x0, y0);
      g.lineTo(x0 + t / 2, y0 + t / 2);
      g.lineTo(x0 + t / 2, y0 + len - t / 2);
      g.lineTo(x0, y0 + len);
      g.lineTo(x0 - t / 2, y0 + len - t / 2);
      g.lineTo(x0 - t / 2, y0 + t / 2);
    }
    g.closePath();
    const isOn = lit.includes(k);
    g.fillStyle = isOn ? on : off;
    g.shadowColor = isOn ? on : 'transparent';
    g.shadowBlur = isOn ? 18 : 0;
    g.fill();
  };
  const g2 = 3;
  const hh = h / 2;
  bar('a', x + g2, y, true, w - 2 * g2);
  bar('g', x + g2, y + hh, true, w - 2 * g2);
  bar('d', x + g2, y + h, true, w - 2 * g2);
  bar('f', x, y + g2, false, hh - 2 * g2);
  bar('e', x, y + hh + g2, false, hh - 2 * g2);
  bar('b', x + w, y + g2, false, hh - 2 * g2);
  bar('c', x + w, y + hh + g2, false, hh - 2 * g2);
  g.shadowBlur = 0;
}
function drawBoard(g, w, h, a, b, cA, cB, nA, nB, hl) {
  g.fillStyle = '#05070b';
  g.fillRect(0, 0, w, h);
  // 격자(LED 판 느낌)
  g.fillStyle = 'rgba(255,255,255,0.025)';
  for (let y = 0; y < h; y += 8) g.fillRect(0, y, w, 1);
  const half = (score, c, name, y0, lit) => {
    const dw = w * 0.3;
    const dh = h * 0.27;
    const s = String(Math.min(99, score)).padStart(2, ' ');
    const off = 'rgba(255,255,255,0.05)';
    const on = lit ? '#ffffff' : c;
    seg7(g, w * 0.13, y0, dw, dh, s[0] === ' ' ? -1 : Number(s[0]), on, off);
    seg7(g, w * 0.57, y0, dw, dh, Number(s[1]), on, off);
    g.font = `800 ${h * 0.045}px ${FONT_S}`;
    g.textAlign = 'center';
    g.fillStyle = c;
    g.fillText(name, w / 2, y0 + dh + h * 0.07, w * 0.94);
  };
  half(b, cB, nB, h * 0.05, hl === 'B');
  g.fillStyle = 'rgba(255,255,255,0.18)';
  g.fillRect(w * 0.1, h * 0.5 - 2, w * 0.8, 4);
  half(a, cA, nA, h * 0.56, hl === 'A');
}
export function makeScoreConsole(sx) {
  const g = new THREE.Group();
  const len = 0.5;
  const housing = new THREE.Mesh(new RoundedBoxGeometry(0.15, 0.12, len, 4, 0.02), railMat);
  housing.castShadow = true;
  g.add(housing);
  const c = canvas(256, 512, (x, w, h) => drawBoard(x, w, h, 0, 0, '#ff5a5f', '#3ab4ff', '1P', '2P', null));
  const map = tex(c);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.115, len - 0.05),
    new THREE.MeshStandardMaterial({ color: '#000000', emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 1.6, roughness: 0.2 }));
  screen.rotation.x = -Math.PI / 2;
  screen.position.y = 0.0605;
  g.add(screen);
  // 화면 테두리(얇은 금속 틀) + 네 모서리 나사, 유리 덮개
  {
    const fr = new THREE.Shape();
    fr.moveTo(-0.068, -len / 2 + 0.012);
    fr.lineTo(0.068, -len / 2 + 0.012);
    fr.lineTo(0.068, len / 2 - 0.012);
    fr.lineTo(-0.068, len / 2 - 0.012);
    fr.closePath();
    const hole = new THREE.Path();
    hole.moveTo(-0.057, -len / 2 + 0.026);
    hole.lineTo(0.057, -len / 2 + 0.026);
    hole.lineTo(0.057, len / 2 - 0.026);
    hole.lineTo(-0.057, len / 2 - 0.026);
    hole.closePath();
    fr.holes.push(hole);
    const B = new Bucket();
    B.add('frame', new THREE.ExtrudeGeometry(fr, { depth: 0.002, bevelEnabled: true, bevelThickness: 0.001, bevelSize: 0.0015, bevelSegments: 2 }), mat4(0, 0.0605, 0, -Math.PI / 2));
    const sc = new THREE.SphereGeometry(0.0032, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.5, 1);
    for (const x of [-0.062, 0.062]) for (const z of [-len / 2 + 0.019, len / 2 - 0.019]) B.add('hw', sc, mat4(x, 0.0635, z));
    B.build({ frame: cornerMat, hw: hwMat }, g);
  }
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.116, len - 0.05), new THREE.MeshPhysicalMaterial({
    color: '#ffffff', roughness: 0.05, metalness: 0, transparent: true, opacity: 0.12, clearcoat: 1
  }));
  glass.rotation.x = -Math.PI / 2;
  glass.position.y = 0.0615;
  g.add(glass);
  // 표시기가 판 안쪽(가운데)을 조금 향하게 기울입니다.
  g.rotation.z = sx * 0.22;
  g.position.set(sx * (W / 2 + RW + 0.08), TOP + 0.01, 0);
  // 받침 쇠: 앞판 옆면에 붙은 세운 판 + 표시기 밑을 받치는 팔(두 벌). 기울어진 g 밖(바깥 묶음)에 둡니다.
  const outer = new THREE.Group();
  outer.add(g);
  {
    const B = new Bucket();
    const OW2 = (W + 2 * RW + 0.03) / 2; // 앞판 바깥 면
    // 앞판 옆면 가운데의 'AIR HOCKEY' 글씨(폭 약 0.33m)를 가리지 않게 표시기 양 끝 가까이(±0.22)에 답니다.
    for (const z of [-0.22, 0.22]) {
      B.add('br', new RoundedBoxGeometry(0.014, 0.1, 0.07, 2, 0.004), mat4(sx * (OW2 + 0.009), TOP - 0.075, z));
      B.add('br', new RoundedBoxGeometry(0.09, 0.016, 0.05, 2, 0.005), mat4(sx * (OW2 + 0.05), TOP - 0.048, z, 0, 0, sx * 0.22));
      B.add('br', new RoundedBoxGeometry(0.012, 0.05, 0.03, 2, 0.004), mat4(sx * (OW2 + 0.02), TOP - 0.06, z, 0, 0, sx * -0.6));
      for (const y of [TOP - 0.1, TOP - 0.05]) B.add('hw', new THREE.CylinderGeometry(0.0045, 0.0045, 0.003, 6).rotateZ(Math.PI / 2), mat4(sx * (OW2 + 0.017), y, z));
    }
    B.build({ br: darkMetal, hw: hwMat }, outer, { cast: ['br'] });
  }
  return {
    group: outer,
    draw(a, b, cA, cB, nA, nB, hl) {
      drawBoard(c.getContext('2d'), 256, 512, a, b, cA, cB, nA, nB, hl);
      map.needsUpdate = true;
    }
  };
}

// ================================================================
// 말렛: 회전체(넓은 받침 + 오목한 접시 + 목 + 손잡이)
// ================================================================
const malletBody = (() => {
  const r = MR;
  const pts = [
    [0, 0.0016], [r - 0.006, 0.0016], [r - 0.0018, 0.0032], [r, 0.0075], [r, 0.0165], [r - 0.0016, 0.0205], [r - 0.0052, 0.0222],
    [r - 0.0095, 0.0214], [r - 0.0145, 0.0188], [0.031, 0.0168], [0.0255, 0.0172], [0.0215, 0.0196], [0.0186, 0.0245],
    [0.0172, 0.031], [0.0167, 0.038], [0.0172, 0.0445], [0.019, 0.049], [0.0205, 0.051], [0, 0.051]
  ].map(([a, b]) => V2(a, b));
  const geo = new THREE.LatheGeometry(pts, 56);
  geo.computeVertexNormals();
  return geo;
})();
const malletKnob = (() => {
  const pts = [[0, 0.049], [0.0205, 0.0495], [0.0238, 0.0545], [0.0249, 0.0605], [0.0238, 0.0665], [0.0198, 0.0715], [0.0128, 0.0748], [0.005, 0.0759], [0, 0.076]]
    .map(([a, b]) => V2(a, b));
  return new THREE.LatheGeometry(pts, 48);
})();
const malletRing = new THREE.TorusGeometry(MR - 0.0035, 0.0016, 8, 56);
const felt = new THREE.CircleGeometry(MR - 0.004, 40);

export function makeMallet(color, label) {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshPhysicalMaterial({ color, roughness: 0.32, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.09, sheen: 0.3, sheenColor: new THREE.Color(shade(color, 0.5)) });
  const knobMat = new THREE.MeshPhysicalMaterial({ color: shade(color, -0.25), roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05 });
  const body = new THREE.Mesh(malletBody, bodyMat);
  body.castShadow = true;
  g.add(body);
  const knob = new THREE.Mesh(malletKnob, knobMat);
  knob.castShadow = true;
  g.add(knob);
  const ring = new THREE.Mesh(malletRing, chromeMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.0205;
  g.add(ring);
  const f = new THREE.Mesh(felt, new THREE.MeshStandardMaterial({ color: '#22252c', roughness: 1 }));
  f.rotation.x = Math.PI / 2;
  f.position.y = 0.0012;
  g.add(f);
  // 손잡이 위 번호 표시(자리 색 원 + 숫자)
  const decal = tex(canvas(128, 128, (c, w, h) => {
    c.fillStyle = '#0d0f14';
    c.beginPath();
    c.arc(w / 2, h / 2, w / 2, 0, Math.PI * 2);
    c.fill();
    c.font = `400 ${h * 0.62}px ${FONT_D}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = '#ffffff';
    c.fillText(label, w / 2, h * 0.55);
  }));
  const top = new THREE.Mesh(new THREE.CircleGeometry(0.0125, 32), new THREE.MeshStandardMaterial({ map: decal, emissiveMap: decal, emissive: '#ffffff', emissiveIntensity: 0.35, roughness: 0.3 }));
  top.rotation.x = -Math.PI / 2;
  top.position.y = 0.0762;
  g.add(top);
  // 판 위에 번지는 자기 색 빛
  const puddle = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.26), additive(glowTex, color, 0.45));
  puddle.rotation.x = -Math.PI / 2;
  puddle.position.y = 0.0014;
  puddle.renderOrder = 2;
  g.add(puddle);
  g.userData = {
    puddle,
    dispose() {
      bodyMat.dispose();
      knobMat.dispose();
      decal.dispose();
      puddle.material.dispose();
    }
  };
  return g;
}

// ================================================================
// 퍽: 짙은 원판 + 빛나는 옆띠 + 윗면 링
// ================================================================
export function makePuck() {
  const g = new THREE.Group();
  const H = 0.011;
  const pts = [[0, 0.0008], [PR - 0.0032, 0.0008], [PR - 0.0006, 0.0024], [PR, 0.0042], [PR, H - 0.0042], [PR - 0.0006, H - 0.0024], [PR - 0.0032, H - 0.0008], [0, H - 0.0008]]
    .map(([a, b]) => V2(a, b));
  const body = new THREE.Mesh(new THREE.LatheGeometry(pts, 56), new THREE.MeshPhysicalMaterial({ color: '#16181e', roughness: 0.22, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05 }));
  body.castShadow = true;
  g.add(body);
  const bandMat = neonMat('#7df3ff', 2.6);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(PR + 0.0004, PR + 0.0004, 0.0026, 56, 1, true), bandMat);
  band.position.y = H / 2;
  g.add(band);
  const topTex = tex(canvas(256, 256, (c, w, h) => {
    c.fillStyle = '#000';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = '#ffffff';
    c.lineWidth = 10;
    c.beginPath();
    c.arc(w / 2, h / 2, w * 0.4, 0, Math.PI * 2);
    c.stroke();
    c.lineWidth = 3;
    c.strokeStyle = 'rgba(255,255,255,0.35)';
    for (let r = 0.12; r < 0.34; r += 0.055) {
      c.beginPath();
      c.arc(w / 2, h / 2, w * r, 0, Math.PI * 2);
      c.stroke();
    }
    // 돌아가는 게 보이게 한쪽에 별
    c.fillStyle = '#ffffff';
    c.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
      const r = i % 2 ? w * 0.03 : w * 0.075;
      const x = w * 0.5 + Math.cos(a) * r;
      const y = h * 0.23 + Math.sin(a) * r;
      if (i) c.lineTo(x, y);
      else c.moveTo(x, y);
    }
    c.closePath();
    c.fill();
  }));
  const topMat = new THREE.MeshPhysicalMaterial({ color: '#191c23', emissive: '#7df3ff', emissiveMap: topTex, emissiveIntensity: 1.4, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.04 });
  const top = new THREE.Mesh(new THREE.CircleGeometry(PR - 0.0028, 56), topMat);
  top.rotation.x = -Math.PI / 2;
  top.position.y = H - 0.0007;
  g.add(top);
  const puddle = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), additive(glowTex, '#7df3ff', 0.4));
  puddle.rotation.x = -Math.PI / 2;
  puddle.position.y = 0.0013;
  puddle.renderOrder = 2;
  g.add(puddle);
  g.userData = { band: bandMat, topMat, puddle, H };
  return g;
}

// ================================================================
// 퍽 꼬리: 판 위에 눕힌 띠(가까울수록 굵고 밝게)
// ================================================================
export function makeTrail(n = 28) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 2 * 4), 4));
  const idx = [];
  for (let i = 0; i < n - 1; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  geo.setIndex(idx);
  // 흰 판 위라 더하기 섞기로는 안 보입니다. 보통 섞기로 색 띠를 그립니다.
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  mesh.userData = { n };
  return mesh;
}
// 꼬리 표본 고리 버퍼: 미리 잡아 둔 배열에 {x, z, t(ms)} 를 돌려 씁니다. n 은 makeTrail 의 n 과 같게.
// 길이는 프레임 수가 아니라 시간(win ms)으로 자릅니다. 그래서 30Hz·60Hz·144Hz 화면에서 꼬리 길이가 같습니다.
export function makeTrailBuffer(n, win = 200) {
  return { n, win, minDt: win / (n - 4), x: new Float32Array(n), z: new Float32Array(n), t: new Float64Array(n), head: 0, count: 0 };
}
export function clearTrail(b) {
  b.head = 0;
  b.count = 0;
}
export function pushTrail(b, x, z, t) {
  const { n } = b;
  // 맨 앞 표본이 바로 앞 표본과 minDt 도 안 떨어져 있으면(주사율이 높은 화면) 새 칸을 쓰지 않고 맨 앞 표본만 지금 자리로 옮깁니다.
  // 그래서 굳어진 표본 사이 간격은 늘 minDt 이상이고, 창(win) 안 표본 수가 n 을 넘지 않습니다.
  let i;
  if (b.count >= 2 && b.t[(b.head + b.count - 1) % n] - b.t[(b.head + b.count - 2) % n] < b.minDt) {
    i = (b.head + b.count - 1) % n;
  } else if (b.count < n) {
    i = (b.head + b.count) % n;
    b.count++;
  } else {
    i = b.head;
    b.head = (b.head + 1) % n;
  }
  b.x[i] = x;
  b.z[i] = z;
  b.t[i] = t;
  // 창 밖 표본은 꼬리 끝 하나만 남기고 버립니다(끝이 투명하게 사라지도록 기준점으로 둠).
  while (b.count > 2 && t - b.t[(b.head + 1) % n] > b.win) {
    b.head = (b.head + 1) % n;
    b.count--;
  }
}
// b: makeTrailBuffer 고리 버퍼(오래된 것 → 최근), now: ms. color: THREE.Color, k: 밝기
export function layoutTrail(trail, b, color, k, now) {
  const { n } = trail.userData;
  const count = Math.min(n, b.count);
  const pos = trail.geometry.attributes.position;
  const col = trail.geometry.attributes.color;
  if (count < 2 || k <= 0.01) {
    trail.visible = false;
    return;
  }
  trail.visible = true;
  const y = TOP + 0.003;
  const at = (j) => (b.head + b.count - count + j) % b.n; // 최근 count 개 중 j 번째
  for (let i = 0; i < n; i++) {
    const kk = Math.min(i, count - 1);
    const p = at(kk);
    const q = at(Math.min(count - 1, kk + 1));
    const o = at(Math.max(0, kk - 1));
    let dx = b.x[q] - b.x[o];
    let dz = b.z[q] - b.z[o];
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    const f = Math.max(0, Math.min(1, 1 - (now - b.t[p]) / b.win)); // 1 = 방금, 0 = 창 끝
    const w = PR * (0.1 + 0.75 * f);
    pos.setXYZ(i * 2, b.x[p] - dz * w, y, b.z[p] + dx * w);
    pos.setXYZ(i * 2 + 1, b.x[p] + dz * w, y, b.z[p] - dx * w);
    const a = i < count ? f * f * 0.7 * k : 0;
    col.setXYZW(i * 2, color.r, color.g, color.b, a);
    col.setXYZW(i * 2 + 1, color.r, color.g, color.b, a);
  }
  pos.needsUpdate = true;
  col.needsUpdate = true;
}

// ================================================================
// 효과: 타구 충격 링, 불꽃 입자
// ================================================================
export function makeRings(n = 8) {
  const g = new THREE.Group();
  const list = [];
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), additive(ringTex, '#ffffff', 0));
    m.rotation.x = -Math.PI / 2;
    m.renderOrder = 4;
    m.visible = false;
    g.add(m);
    list.push({ m, t: 0, size: 0.2 });
  }
  let next = 0;
  return {
    group: g,
    spawn(x, z, color, size) {
      const r = list[next];
      next = (next + 1) % n;
      r.m.position.set(x, TOP + 0.004, z);
      r.m.material.color.set(color);
      r.t = 1;
      r.size = size;
      r.m.visible = true;
    },
    update(dt) {
      for (const r of list) {
        if (!r.visible && r.t <= 0) continue;
        r.t -= dt * 3.2;
        if (r.t <= 0) {
          r.m.visible = false;
          r.t = 0;
          continue;
        }
        const s = r.size * (1.25 - r.t);
        r.m.scale.set(s, s, 1);
        r.m.material.opacity = r.t * r.t * 1.4;
      }
    }
  };
}

export function makeSparks(n = 360) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({ size: 0.035, map: glowTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, sizeAttenuation: true });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 5;
  const P = [];
  for (let i = 0; i < n; i++) P.push({ x: 0, y: -10, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, c: new THREE.Color() });
  let next = 0;
  const tmp = new THREE.Color();
  return {
    points: pts,
    burst(x, y, z, color, count, speed, up = 1) {
      for (let i = 0; i < count; i++) {
        const p = P[next];
        next = (next + 1) % n;
        const a = Math.random() * Math.PI * 2;
        const s = speed * (0.3 + Math.random() * 0.7);
        p.x = x;
        p.y = y;
        p.z = z;
        p.vx = Math.cos(a) * s;
        p.vz = Math.sin(a) * s;
        p.vy = up * (0.4 + Math.random()) * speed * 0.9;
        p.max = 0.5 + Math.random() * 0.7;
        p.life = p.max;
        p.c.set(color).lerp(tmp.set('#ffffff'), Math.random() * 0.5);
      }
    },
    update(dt) {
      for (let i = 0; i < n; i++) {
        const p = P[i];
        if (p.life > 0) {
          p.life -= dt;
          p.vy -= 3.2 * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.z += p.vz * dt;
          p.vx *= 0.985;
          p.vz *= 0.985;
          if (p.y < TOP + 0.004 && Math.abs(p.x) < W / 2 && Math.abs(p.z) < L / 2) {
            p.y = TOP + 0.004;
            p.vy = Math.abs(p.vy) * 0.35;
          }
        }
        const k = p.life > 0 ? Math.min(1, (p.life / p.max) * 1.6) : 0;
        pos[i * 3] = p.x;
        pos[i * 3 + 1] = p.life > 0 ? p.y : -50;
        pos[i * 3 + 2] = p.z;
        col[i * 3] = p.c.r * k * 1.6;
        col[i * 3 + 1] = p.c.g * k * 1.6;
        col[i * 3 + 2] = p.c.b * k * 1.6;
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
    }
  };
}

// ================================================================
// 오락실 방: 카펫, 벽, 네온 간판, 게임기, 테이블 위 조명 갓
// ================================================================
function carpetTex() {
  return tex(canvas(512, 512, (g, w, h) => {
    g.fillStyle = '#0c0b1d';
    g.fillRect(0, 0, w, h);
    const r = rand(42);
    const cols = ['#ff3fb4', '#29d7ff', '#ffd23a', '#7c5cff', '#36f0a0'];
    // 이음매 없이 반복되게 가장자리를 넘는 도형은 반대편에도 그립니다.
    const draw = (fn) => {
      for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) { g.save(); g.translate(ox, oy); fn(); g.restore(); }
    };
    for (let i = 0; i < 70; i++) {
      const x = r() * w;
      const y = r() * h;
      const c = cols[Math.floor(r() * cols.length)];
      const kind = Math.floor(r() * 4);
      const s = 8 + r() * 16;
      const a = r() * Math.PI * 2;
      draw(() => {
        g.save();
        g.translate(x, y);
        g.rotate(a);
        g.globalAlpha = 0.3;
        g.strokeStyle = c;
        g.fillStyle = c;
        g.lineWidth = 3;
        if (kind === 0) {
          g.beginPath();
          g.moveTo(0, -s);
          g.lineTo(s * 0.9, s * 0.6);
          g.lineTo(-s * 0.9, s * 0.6);
          g.closePath();
          g.stroke();
        } else if (kind === 1) {
          g.beginPath();
          g.arc(0, 0, s * 0.55, 0, Math.PI * 2);
          g.stroke();
        } else if (kind === 2) {
          g.beginPath();
          g.moveTo(-s, 0);
          for (let k = 1; k <= 4; k++) g.lineTo(-s + (k * s) / 2, k % 2 ? -s * 0.4 : s * 0.4);
          g.stroke();
        } else {
          g.fillRect(-s * 0.15, -s * 0.15, s * 0.3, s * 0.3);
        }
        g.restore();
      });
    }
    // 카펫 결
    const img = g.getImageData(0, 0, w, h);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (r() - 0.5) * 18;
      d[i] = Math.max(0, d[i] + n);
      d[i + 1] = Math.max(0, d[i + 1] + n);
      d[i + 2] = Math.max(0, d[i + 2] + n);
    }
    g.putImageData(img, 0, 0);
  }), true, true);
}
function wallTex() {
  return tex(canvas(512, 512, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#120f22');
    gr.addColorStop(1, '#1b1630');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,255,255,0.05)';
    g.lineWidth = 3;
    for (let x = 0; x <= w; x += 128) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, h);
      g.stroke();
    }
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(0, h * 0.82, w, h * 0.18);
  }), true, true);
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
// 카펫: 짧은 털 뭉치의 노멀맵
function carpetPile() {
  const r = rand(17);
  const height = canvas(256, 256, (g, w, h) => {
    g.fillStyle = '#505050';
    g.fillRect(0, 0, w, h);
    g.lineCap = 'round';
    for (let i = 0; i < 2600; i++) {
      const x = r() * w, y = r() * h, a = r() * Math.PI * 2, l = 3 + r() * 5;
      const v = Math.floor(90 + r() * 165);
      g.strokeStyle = `rgb(${v},${v},${v})`;
      g.lineWidth = 2.5 + r() * 2;
      for (const ox of [-w, 0, w]) {
        for (const oy of [-h, 0, h]) {
          g.beginPath();
          g.moveTo(x + ox, y + oy);
          g.lineTo(x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l);
          g.stroke();
        }
      }
    }
  });
  // 거칠기(G)는 0.85~1.0 로만 흔들어 평균은 예전 값 근처입니다.
  const rough = canvas(256, 256, (g, w, h) => {
    g.drawImage(height, 0, 0);
    g.globalCompositeOperation = 'screen';
    g.fillStyle = 'rgb(217,217,217)';
    g.fillRect(0, 0, w, h);
  });
  return { normalMap: heightNormal(height, 1.6), roughnessMap: tex(rough, false, true) };
}
// 벽: 색 그림의 128px 판 이음(홈)과 아래 굽도리 턱, 고운 도장 알갱이
function wallPanelNormal() {
  const r = rand(23);
  return heightNormal(canvas(512, 512, (g, w, h) => {
    g.fillStyle = '#909090';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      const v = Math.floor(128 + r() * 32);
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(r() * w, r() * h, 2, 2);
    }
    for (let x = 0; x <= w; x += 128) {
      for (const [half, v] of [[7, 112], [5, 80], [2.5, 32]]) {
        g.fillStyle = `rgb(${v},${v},${v})`;
        g.fillRect(x - half, 0, half * 2, h * 0.82);
      }
    }
    for (const [off, hh, v] of [[-6, 6, 190], [0, 8, 230], [8, 5, 60]]) {
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(0, h * 0.82 + off, w, hh);
    }
  }), 2.4);
}
function neonSign(text, color, w, h, font) {
  const c = canvas(1024, Math.round((1024 * h) / w), (g, cw, ch) => {
    g.clearRect(0, 0, cw, ch);
    g.font = font.replace('{s}', `${ch * 0.62}`);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    for (const [blur, lw, a] of [[40, 16, 0.6], [16, 8, 0.9], [0, 3.5, 1]]) {
      g.shadowColor = color;
      g.shadowBlur = blur;
      g.strokeStyle = a < 1 ? color : '#ffffff';
      g.globalAlpha = a;
      g.lineWidth = lw;
      g.strokeText(text, cw / 2, ch * 0.54);
    }
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), additive(tex(c), '#ffffff', 1));
  m.material.color.setScalar(1.6);
  return m;
}
function drawScreen(g, w, h, kind, seed) {
  {
    const r = rand(seed);
    g.fillStyle = '#04030c';
    g.fillRect(0, 0, w, h);
    if (kind === 0) {
      // 우주 슈팅
      for (let i = 0; i < 80; i++) {
        g.fillStyle = `rgba(255,255,255,${0.3 + r() * 0.7})`;
        g.fillRect(r() * w, r() * h, 2, 2);
      }
      const cols = ['#ff4fd8', '#39e6ff', '#ffe14a'];
      for (let row = 0; row < 3; row++) {
        for (let i = 0; i < 6; i++) {
          g.fillStyle = cols[row];
          const x = 30 + i * 36;
          const y = 40 + row * 34;
          g.fillRect(x, y, 22, 10);
          g.fillRect(x + 4, y + 10, 4, 6);
          g.fillRect(x + 14, y + 10, 4, 6);
        }
      }
      g.fillStyle = '#7dff7a';
      g.fillRect(w / 2 - 16, h - 40, 32, 10);
      g.fillRect(w / 2 - 4, h - 50, 8, 10);
    } else if (kind === 1) {
      // 미로
      g.strokeStyle = '#3d6bff';
      g.lineWidth = 6;
      for (let i = 0; i < 14; i++) {
        g.beginPath();
        const x = Math.floor(r() * 8) * 32;
        const y = Math.floor(r() * 10) * 32;
        g.moveTo(x, y);
        if (r() < 0.5) g.lineTo(x + 64, y);
        else g.lineTo(x, y + 64);
        g.stroke();
      }
      g.fillStyle = '#ffd23a';
      for (let i = 0; i < 40; i++) g.fillRect(16 + Math.floor(r() * 7) * 32, 16 + Math.floor(r() * 9) * 32, 4, 4);
      g.beginPath();
      g.arc(120, 160, 14, 0.4, Math.PI * 2 - 0.4);
      g.lineTo(120, 160);
      g.fill();
    } else if (kind === 2) {
      // 레이싱
      g.fillStyle = '#1a0b3a';
      g.fillRect(0, 0, w, h * 0.45);
      const sun = g.createLinearGradient(0, h * 0.15, 0, h * 0.45);
      sun.addColorStop(0, '#ffd23a');
      sun.addColorStop(1, '#ff3fb4');
      g.fillStyle = sun;
      g.beginPath();
      g.arc(w / 2, h * 0.45, 60, Math.PI, 0);
      g.fill();
      g.strokeStyle = '#ff3fb4';
      g.lineWidth = 2;
      for (let i = 0; i < 9; i++) {
        const y = h * 0.45 + Math.pow(i / 8, 2) * h * 0.55;
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(w, y);
        g.stroke();
      }
      for (let i = -5; i <= 5; i++) {
        g.beginPath();
        g.moveTo(w / 2 + i * 6, h * 0.45);
        g.lineTo(w / 2 + i * 60, h);
        g.stroke();
      }
      g.fillStyle = '#39e6ff';
      g.fillRect(w / 2 - 20, h - 50, 40, 22);
    } else {
      // 블록 쌓기
      const cols = ['#ff4f6a', '#39e6ff', '#ffe14a', '#7dff7a', '#b26bff'];
      for (let y = 0; y < 10; y++) {
        for (let x = 0; x < 8; x++) {
          if (y < 4 + r() * 3) continue;
          g.fillStyle = cols[Math.floor(r() * cols.length)];
          g.fillRect(16 + x * 28, 20 + y * 28, 26, 26);
        }
      }
    }
    // 화면 주사선
    g.fillStyle = 'rgba(0,0,0,0.25)';
    for (let y = 0; y < h; y += 3) g.fillRect(0, y, w, 1);
  }
}
// ---------- 게임기 ----------
// 한 대 = 옆판 두 장(옆 그림 + 둥근 테두리 띠), 그 사이로 1.5cm 들어간 검은 몸통, 볼록한 브라운관 화면 + 테두리 + 유리,
// 빛나는 위 간판(틀 포함), 스피커 망, 조작판(인쇄 그림 + 조이스틱 + 버튼 여덟 개), 동전 문, 아래 발판, 바닥 접촉 그림자·화면 빛.
// 모든 게임기를 재질별로 합쳐 그립니다(10대 = 그리기 13번 안팎, 예전엔 대당 9번).
// 옆모양(깊이 z, 높이 y): 앞쪽이 z = 0
const CAB_W = 0.62;
const SIDE_T = 0.02;
const CAB_OUT = [[0, 0], [0, 0.86], [0.15, 0.92], [0.12, 0.99], [-0.1, 1.04], [-0.2, 1.52], [-0.05, 1.6], [-0.05, 1.88], [-0.72, 1.88], [-0.72, 0]];
const CAB_IN = [[-0.015, 0.012], [-0.015, 0.855], [0.135, 0.912], [0.107, 0.978], [-0.113, 1.028], [-0.213, 1.508], [-0.063, 1.588], [-0.063, 1.866], [-0.71, 1.866], [-0.71, 0.012]];
function shapeOf(P) {
  const s = new THREE.Shape();
  s.moveTo(P[0][0], P[0][1]);
  for (const p of P.slice(1)) s.lineTo(p[0], p[1]);
  s.closePath();
  return s;
}
// 화면 기울기(조작판 뒤 ~ 간판 아래)
const SLANT = { z: -0.163, y: 1.268, rx: -(Math.PI / 2 - Math.atan2(0.48, 0.1)) };
// 조작판 윗면
const CP = { z: -0.003, y: 1.003, rx: Math.atan2(0.05, 0.22) };
// 스피커 망(간판 아랫면, 아래·앞을 봄)
const GRILLE = { z: -0.138, y: 1.548, rx: Math.atan2(0.15, 0.08) };
// 부품 그림 모음(한 장): 조작판 인쇄, 동전 문, 스피커 망, 발판. 빛나는 부분은 같은 자리의 발광 그림에.
const PARTS_W = 1024;
const PARTS_H = 512;
const PR_ = {
  cp: [0, 0, 640, 256],
  coin: [640, 0, 896, 320],
  grille: [0, 256, 512, 384],
  kick: [0, 384, 512, 512],
  plate: [512, 320, 1024, 512]
};
function partsCanvases() {
  const alb = canvas(PARTS_W, PARTS_H, () => {});
  const emi = canvas(PARTS_W, PARTS_H, (g, w, h) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, w, h);
  });
  const a = alb.getContext('2d');
  const e = emi.getContext('2d');
  const r = rand(91);
  // 조작판: 검은 판 위 인쇄(버튼 테 원, 글자, 대각 줄)
  {
    const [x0, y0, x1, y1] = PR_.cp;
    const w = x1 - x0;
    const h = y1 - y0;
    a.save();
    a.translate(x0, y0);
    const gr = a.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#1a1c26');
    gr.addColorStop(1, '#0c0d13');
    a.fillStyle = gr;
    a.fillRect(0, 0, w, h);
    a.fillStyle = 'rgba(255,255,255,0.05)';
    for (let i = 0; i < 900; i++) a.fillRect(r() * w, r() * h, 1, 1);
    a.strokeStyle = 'rgba(255,255,255,0.12)';
    a.lineWidth = 10;
    for (let i = 0; i < 3; i++) {
      a.beginPath();
      a.moveTo(w * 0.62 + i * 26, h);
      a.lineTo(w * 0.78 + i * 26, 0);
      a.stroke();
    }
    a.font = `800 18px ${FONT_S}`;
    a.fillStyle = 'rgba(255,255,255,0.55)';
    a.textAlign = 'center';
    a.fillText('1P', w * 0.26, h * 0.9);
    a.fillText('START', w * 0.86, h * 0.2);
    // 조이스틱 자리 동그라미
    a.strokeStyle = 'rgba(255,255,255,0.28)';
    a.lineWidth = 3;
    a.beginPath();
    a.arc(w * 0.26, h * 0.5, 52, 0, Math.PI * 2);
    a.stroke();
    a.fillStyle = '#08090d';
    a.fillRect(0, 0, w, 6);
    a.fillRect(0, h - 6, w, 6);
    a.restore();
  }
  // 동전 문: 솔질한 철판 + 두 투입구(빨간 등) + 반환 버튼 + 열쇠 구멍
  {
    const [x0, y0, x1, y1] = PR_.coin;
    const w = x1 - x0;
    const h = y1 - y0;
    a.save();
    a.translate(x0, y0);
    a.fillStyle = '#5b606b';
    a.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y++) {
      a.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${0.03 + r() * 0.05})`;
      a.fillRect(0, y, w, 1);
    }
    a.strokeStyle = 'rgba(0,0,0,0.6)';
    a.lineWidth = 6;
    a.strokeRect(6, 6, w - 12, h - 12);
    for (const cx of [w * 0.3, w * 0.7]) {
      a.fillStyle = '#1b1d22';
      a.fillRect(cx - 30, 34, 60, 96);
      a.fillStyle = '#c9ccd2';
      a.fillRect(cx - 26, 38, 52, 88);
      a.fillStyle = '#2a0a0a';
      a.fillRect(cx - 18, 46, 36, 44);
      a.fillStyle = '#07080a';
      a.fillRect(cx - 3, 98, 6, 22); // 동전 구멍
      e.fillStyle = '#ff2a1f';
      e.fillRect(x0 + cx - 16, y0 + 48, 32, 40);
      e.fillStyle = '#ffb3a8';
      e.fillRect(x0 + cx - 8, y0 + 58, 16, 20);
      a.fillStyle = '#ff6a5a';
      a.fillRect(cx - 16, 48, 32, 40);
      a.fillStyle = '#1b1d22';
      a.font = `900 16px ${FONT_S}`;
      a.textAlign = 'center';
      a.fillText('25¢', cx, 74);
      // 반환 버튼
      a.fillStyle = '#9ea3ad';
      a.beginPath();
      a.arc(cx, 156, 13, 0, Math.PI * 2);
      a.fill();
      a.fillStyle = '#41454d';
      a.fillRect(cx - 18, 178, 36, 26); // 반환구
    }
    // 반환구 아래: 검은 띠에 빛나는 "INSERT COIN"(발광 그림에도 같은 글씨)
    a.fillStyle = '#0b0d12';
    a.fillRect(22, 214, w - 44, 40);
    a.font = `900 25px ${FONT_S}`;
    a.textAlign = 'center';
    a.textBaseline = 'middle';
    a.fillStyle = '#ffd23a';
    a.fillText('INSERT COIN', w / 2, 235);
    e.font = `900 25px ${FONT_S}`;
    e.textAlign = 'center';
    e.textBaseline = 'middle';
    e.fillStyle = '#c99a1c';
    e.fillText('INSERT COIN', x0 + w / 2, y0 + 235);
    a.textBaseline = 'alphabetic';
    // 열쇠 구멍(글씨 아래로 내림)
    a.fillStyle = '#c9ccd2';
    a.beginPath();
    a.arc(w * 0.5, h * 0.88, 11, 0, Math.PI * 2);
    a.fill();
    a.fillStyle = '#25272c';
    a.fillRect(w * 0.5 - 2, h * 0.88 - 7, 4, 14);
    for (const [sx, sy] of [[16, 16], [w - 16, 16], [16, h - 16], [w - 16, h - 16]]) {
      a.fillStyle = '#2a2c31';
      a.beginPath();
      a.arc(sx, sy, 5, 0, Math.PI * 2);
      a.fill();
    }
    a.restore();
  }
  // 스피커 망
  {
    const [x0, y0, x1, y1] = PR_.grille;
    a.fillStyle = '#121318';
    a.fillRect(x0, y0, x1 - x0, y1 - y0);
    a.fillStyle = '#020203';
    for (let y = y0 + 8; y < y1 - 4; y += 9) for (let x = x0 + 8 + ((y / 9) % 2) * 4; x < x1 - 4; x += 9) {
      a.beginPath();
      a.arc(x, y, 3, 0, Math.PI * 2);
      a.fill();
    }
  }
  // 발판: 줄무늬 철판
  {
    const [x0, y0, x1, y1] = PR_.kick;
    a.fillStyle = '#7a7f89';
    a.fillRect(x0, y0, x1 - x0, y1 - y0);
    for (let x = x0; x < x1; x++) {
      a.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${0.04 + r() * 0.06})`;
      a.fillRect(x, y0, 1, y1 - y0);
    }
    a.fillStyle = 'rgba(0,0,0,0.35)';
    for (let i = 0; i < 160; i++) a.fillRect(x0 + r() * 512, y0 + 70 + r() * 58, 2 + r() * 10, 1); // 신발 자국
  }
  // 이름표 판(옆 점수판·받침대 공용): 솔질한 철판 + 나사 네 개
  {
    const [x0, y0, x1, y1] = PR_.plate;
    a.fillStyle = '#8d929c';
    a.fillRect(x0, y0, x1 - x0, y1 - y0);
    for (let y = y0; y < y1; y++) {
      a.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${0.04 + r() * 0.06})`;
      a.fillRect(x0, y, x1 - x0, 1);
    }
    a.font = `400 76px ${FONT_D}`;
    a.textAlign = 'center';
    a.textBaseline = 'middle';
    a.fillStyle = '#1a1c22';
    a.fillText('AIR HOCKEY', (x0 + x1) / 2, y0 + 78);
    a.font = `800 24px ${FONT_S}`;
    a.fillText('PRO ARCADE SERIES  ·  MODEL PA-7', (x0 + x1) / 2, y0 + 140);
    for (const [sx, sy] of [[x0 + 18, y0 + 18], [x1 - 18, y0 + 18], [x0 + 18, y1 - 18], [x1 - 18, y1 - 18]]) {
      const gr = a.createRadialGradient(sx - 2, sy - 2, 1, sx, sy, 9);
      gr.addColorStop(0, '#e9ecf1');
      gr.addColorStop(1, '#4a4e57');
      a.fillStyle = gr;
      a.beginPath();
      a.arc(sx, sy, 9, 0, Math.PI * 2);
      a.fill();
      a.strokeStyle = '#2a2c31';
      a.lineWidth = 2;
      a.beginPath();
      a.moveTo(sx - 6, sy);
      a.lineTo(sx + 6, sy);
      a.stroke();
    }
  }
  return { alb, emi };
}
let partsMat = null;
export function getPartsMat() {
  if (partsMat) return partsMat;
  const { alb, emi } = partsCanvases();
  const map = tex(alb);
  const em = tex(emi);
  partsMat = new THREE.MeshStandardMaterial({ map, emissiveMap: em, emissive: '#ffffff', emissiveIntensity: 1.6, roughness: 0.45, metalness: 0.35 });
  return partsMat;
}
// PlaneGeometry 의 uv(0~1)를 부품 그림의 한 칸으로
function uvRect(geo, [x0, y0, x1, y1], W_ = PARTS_W, H_ = PARTS_H) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (x0 + uv.getX(i) * (x1 - x0)) / W_, 1 - (y1 - uv.getY(i) * (y1 - y0)) / H_);
  }
  return geo;
}
function screenCanvas(kind, seed) {
  return canvas(256, 320, (g, w, h) => {
    drawScreen(g, w, h, kind, seed);
    // 브라운관 가장자리 어둡게
    const v = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.7);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,0.6)');
    g.fillStyle = v;
    g.fillRect(0, 0, w, h);
  });
}
function sideArt(g, w, h, color, title, seed) {
  const r = rand(seed);
  const gr = g.createLinearGradient(0, 0, w * 0.4, h);
  gr.addColorStop(0, shade(color, 0.12));
  gr.addColorStop(0.55, color);
  gr.addColorStop(1, shade(color, -0.55));
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
  // 큰 사선 띠(앞쪽 아래 → 뒤쪽 위)
  for (let i = 0; i < 4; i++) {
    g.fillStyle = i % 2 ? 'rgba(0,0,0,0.22)' : 'rgba(255,255,255,0.14)';
    g.beginPath();
    const y = h * (0.35 + i * 0.09);
    g.moveTo(0, y + 60);
    g.lineTo(w, y - 60);
    g.lineTo(w, y - 60 + 16);
    g.lineTo(0, y + 60 + 16);
    g.fill();
  }
  // 별·점
  for (let i = 0; i < 40; i++) {
    g.fillStyle = `rgba(255,255,255,${0.15 + r() * 0.4})`;
    const s = 1 + r() * 3;
    g.fillRect(r() * w, r() * h * 0.5, s, s);
  }
  // 세로 제목(위에서 아래로 읽힘)
  g.save();
  g.translate(w * 0.42, h * 0.33);
  g.rotate(Math.PI / 2);
  g.font = `400 ${w * 0.3}px ${FONT_D}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 8;
  g.strokeStyle = 'rgba(10,10,20,0.85)';
  g.strokeText(title, 0, 0);
  g.fillStyle = '#ffffff';
  g.fillText(title, 0, 0);
  g.restore();
  // 아래쪽은 검은 띠(발에 닳는 부분), 닳은 자국
  g.fillStyle = '#0d0e13';
  g.fillRect(0, h * 0.94, w, h * 0.06);
  for (let i = 0; i < 120; i++) {
    g.fillStyle = `rgba(0,0,0,${0.08 + r() * 0.15})`;
    g.fillRect(r() * w, h * (0.8 + r() * 0.14), 1 + r() * 6, 1);
  }
}
function marqueeDraw(g, w, h, title, color) {
  const gr = g.createLinearGradient(0, 0, w, 0);
  gr.addColorStop(0, shade(color, -0.6));
  gr.addColorStop(0.5, color);
  gr.addColorStop(1, shade(color, -0.6));
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(255,255,255,0.18)';
  for (let i = 0; i < 6; i++) g.fillRect(0, h * 0.12 + i * 4, w, 1);
  g.font = `400 ${h * 0.62}px ${FONT_D}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 6;
  g.strokeStyle = '#0b0b16';
  g.strokeText(title, w / 2, h * 0.54);
  g.fillStyle = '#ffffff';
  g.fillText(title, w / 2, h * 0.54);
}
const BTN_COL = ['#ff3b3b', '#ffd23a', '#39e6ff', '#36f0a0', '#ff4fd8', '#f4f4f2'];
// list: [{ x, z, ry, title, color, kind, seed }]
function makeArcadeRow(list) {
  const N = list.length;
  const COLS = 5;
  const ROWS = Math.ceil(N / COLS);
  // 화면·간판·옆 그림 모음 그림
  const scrAtlas = canvas(256 * COLS, 320 * ROWS, (g) => list.forEach((m, i) => g.drawImage(screenCanvas(m.kind, m.seed), (i % COLS) * 256, Math.floor(i / COLS) * 320)));
  const mqAtlas = canvas(512 * 2, 128 * Math.ceil(N / 2), (g) => list.forEach((m, i) => {
    g.save();
    g.translate((i % 2) * 512, Math.floor(i / 2) * 128);
    marqueeDraw(g, 512, 128, m.title, m.color);
    g.restore();
  }));
  const SAW = 256;
  const SAH = 540;
  const sideAtlas = canvas(SAW * COLS, SAH * ROWS, (g) => list.forEach((m, i) => {
    g.save();
    g.translate((i % COLS) * SAW, Math.floor(i / COLS) * SAH);
    sideArt(g, SAW, SAH, m.color, m.title, m.seed);
    g.restore();
  }));
  const B = new Bucket();
  // 공통 모양(한 번만 만들고 행렬만 바꿔 넣음)
  const sideGeo = splitGroups(new THREE.ExtrudeGeometry(shapeOf(CAB_OUT), { depth: SIDE_T - 0.006, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.004, bevelSegments: 3, curveSegments: 1 }));
  const bodyGeo = splitGroups(new THREE.ExtrudeGeometry(shapeOf(CAB_IN), { depth: CAB_W - 2 * SIDE_T, bevelEnabled: false }))[1];
  const rot = new THREE.Matrix4().makeRotationY(-Math.PI / 2);
  // 화면 테두리(구멍 뚫린 판)
  const bez = (ow, oh, iw, ih, d, rr = 0.012) => {
    const s = new THREE.Shape();
    s.moveTo(-ow / 2, -oh / 2);
    s.lineTo(ow / 2, -oh / 2);
    s.lineTo(ow / 2, oh / 2);
    s.lineTo(-ow / 2, oh / 2);
    s.closePath();
    const hole = new THREE.Path();
    const x0 = -iw / 2;
    const y0 = -ih / 2;
    hole.moveTo(x0 + rr, y0);
    hole.lineTo(-x0 - rr, y0);
    hole.quadraticCurveTo(-x0, y0, -x0, y0 + rr);
    hole.lineTo(-x0, -y0 - rr);
    hole.quadraticCurveTo(-x0, -y0, -x0 - rr, -y0);
    hole.lineTo(x0 + rr, -y0);
    hole.quadraticCurveTo(x0, -y0, x0, -y0 - rr);
    hole.lineTo(x0, y0 + rr);
    hole.quadraticCurveTo(x0, y0, x0 + rr, y0);
    s.holes.push(hole);
    return new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 2, curveSegments: 4 });
  };
  const bezelGeo = bez(0.54, 0.46, 0.33, 0.39, 0.004);
  const mqFrameGeo = bez(0.572, 0.27, 0.53, 0.212, 0.008, 0.004);
  // 볼록한 화면(브라운관)
  const crt = new THREE.PlaneGeometry(0.34, 0.4, 14, 14);
  {
    const p = crt.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) / 0.17;
      const v = p.getY(i) / 0.2;
      p.setZ(i, 0.007 * (1 - u * u * 0.7) * (1 - v * v * 0.7));
    }
    crt.computeVertexNormals();
  }
  const glassGeo = new THREE.PlaneGeometry(0.535, 0.455);
  const mqGeo = new THREE.PlaneGeometry(0.54, 0.22);
  const cpGeo = uvRect(new THREE.PlaneGeometry(CAB_W - 2 * SIDE_T, 0.224), PR_.cp);
  const coinGeo = uvRect(new THREE.PlaneGeometry(0.2, 0.25), PR_.coin);
  const coinFrame = new RoundedBoxGeometry(0.236, 0.286, 0.02, 2, 0.006);
  const grilleGeo = uvRect(new THREE.PlaneGeometry(0.52, 0.13), PR_.grille);
  const kickGeo = uvRect(new THREE.PlaneGeometry(CAB_W - 2 * SIDE_T, 0.11), PR_.kick);
  const shaft = new THREE.CylinderGeometry(0.0055, 0.0065, 0.062, 10);
  const ballGeo = new THREE.SphereGeometry(0.019, 18, 12);
  const washer = new THREE.CylinderGeometry(0.028, 0.03, 0.004, 24);
  const btnRing = new THREE.CylinderGeometry(0.0175, 0.0185, 0.006, 20);
  const btnCap = new THREE.CylinderGeometry(0.0125, 0.0135, 0.01, 20);
  btnCap.translate(0, 0.006, 0);
  const startGeo = new THREE.CylinderGeometry(0.008, 0.009, 0.006, 14);
  const blobGeo = new THREE.PlaneGeometry(1, 1);
  blobGeo.rotateX(-Math.PI / 2);
  const glowGeo = new THREE.PlaneGeometry(1, 1);
  glowGeo.rotateX(-Math.PI / 2);
  const tmp = new THREE.Matrix4();
  const nrm = new THREE.Vector3();
  list.forEach((m, i) => {
    const K = (k) => `${k}@${m.wall || 0}`; // 벽마다 따로 합쳐 화면 밖 벽은 빠지게
    const Wm = new THREE.Matrix4().compose(_t.set(m.x, 0, m.z), _q.setFromEuler(_e.set(0, m.ry || 0, 0)), _s.set(1, 1, 1));
    const at = (local) => new THREE.Matrix4().multiplyMatrices(Wm, local);
    const cu = i % COLS;
    const cv = Math.floor(i / COLS);
    // 옆판: 바깥 면에 옆 그림, 테두리(옆 벽·둥근 모서리)는 몸 색보다 밝은 띠
    for (const sx of [-1, 1]) {
      const local = new THREE.Matrix4().makeTranslation(sx > 0 ? CAB_W / 2 - 0.003 : -CAB_W / 2 + SIDE_T - 0.003, 0, 0).multiply(rot);
      const cap = prep(sideGeo[0], at(local));
      // 바깥을 보는 면만 그림 칸으로, uv 는 자리에서 다시 계산(반대쪽 옆판은 좌우를 뒤집어 글자가 바로 읽히게)
      const P = cap.attributes.position;
      const Nn = cap.attributes.normal;
      const UV = cap.attributes.uv;
      const inv = new THREE.Matrix4().copy(Wm).invert();
      const v3 = new THREE.Vector3();
      const nInv = new THREE.Matrix3().getNormalMatrix(inv);
      for (let k = 0; k < P.count; k++) {
        v3.fromBufferAttribute(P, k).applyMatrix4(inv);
        nrm.fromBufferAttribute(Nn, k).applyMatrix3(nInv);
        let u = (v3.z + 0.735) / 0.9;
        const v = (v3.y + 0.01) / 1.9;
        if (nrm.x > 0) u = 1 - u;
        UV.setXY(k, (cu + u) / COLS, 1 - (cv + 1 - v) / ROWS);
      }
      (B.parts.get(K('side')) || B.parts.set(K('side'), []).get(K('side'))).push(cap);
      B.add(K('trim'), sideGeo[1], at(local), shade(m.color, 0.2));
    }
    B.add(K('body'), bodyGeo, at(new THREE.Matrix4().makeTranslation(CAB_W / 2 - SIDE_T, 0, 0).multiply(rot)));
    // 화면 쪽: 기울어진 면 기준
    const S = (dz) => new THREE.Matrix4().compose(_t.set(0, SLANT.y, SLANT.z), _q.setFromEuler(_e.set(SLANT.rx, 0, 0)), _s.set(1, 1, 1)).multiply(tmp.makeTranslation(0, 0, dz));
    B.add(K('bezel'), bezelGeo, at(S(0.0005)));
    const scr = prep(crt, at(S(0.002)));
    {
      const UV = scr.attributes.uv;
      for (let k = 0; k < UV.count; k++) UV.setXY(k, (cu + UV.getX(k)) / COLS, 1 - (cv + 1 - UV.getY(k)) / ROWS);
    }
    (B.parts.get(K('screen')) || B.parts.set(K('screen'), []).get(K('screen'))).push(scr);
    B.add(K('glass'), glassGeo, at(S(0.0105)));
    // 간판
    const mqz = -0.063;
    B.add(K('bezel'), mqFrameGeo, at(mat4(0, 1.727, mqz)));
    const mq = prep(mqGeo, at(mat4(0, 1.727, mqz + 0.004)));
    {
      const UV = mq.attributes.uv;
      const rows = Math.ceil(N / 2);
      const qu = i % 2;
      const qv = Math.floor(i / 2);
      for (let k = 0; k < UV.count; k++) UV.setXY(k, (qu + UV.getX(k)) / 2, 1 - (qv + 1 - UV.getY(k)) / rows);
    }
    (B.parts.get(K('marquee')) || B.parts.set(K('marquee'), []).get(K('marquee'))).push(mq);
    B.add(K('parts'), grilleGeo, at(mat4(0, GRILLE.y, GRILLE.z).multiply(tmp.makeRotationX(GRILLE.rx)).multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.0015))));
    // 조작판
    const C = (x, h, z, rx = 0) => at(mat4(0, CP.y, CP.z, CP.rx).multiply(mat4(x, h, z, rx)));
    B.add(K('parts'), cpGeo, C(0, 0.0012, 0, -Math.PI / 2));
    B.add(K('chrome'), shaft, C(-0.13, 0.033, 0.005));
    B.add(K('plastic'), ballGeo, C(-0.13, 0.07, 0.005), m.ball || '#e8302a');
    B.add(K('plastic'), washer, C(-0.13, 0.003, 0.005), '#15161b');
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < 3; c++) {
        const col = BTN_COL[(r * 3 + c + i) % BTN_COL.length];
        const bx = -0.02 + c * 0.052 + r * 0.012;
        const bz = r ? 0.034 : -0.026;
        B.add(K('plastic'), btnRing, C(bx, 0.003, bz), '#111216');
        B.add(K('plastic'), btnCap, C(bx, 0.003, bz), col);
      }
    }
    for (const bx of [0.19, 0.225]) B.add(K('plastic'), startGeo, C(bx, 0.003, -0.07), '#f4f4f2');
    // 동전 문·발판
    B.add(K('bezel'), coinFrame, at(mat4(0, 0.46, -0.015 + 0.01)));
    B.add(K('parts'), coinGeo, at(mat4(0, 0.46, -0.015 + 0.0205)));
    B.add(K('parts'), kickGeo, at(mat4(0, 0.067, -0.015 + 0.0015)));
    // 바닥: 접촉 그림자와 화면 빛
    B.add(K('blob'), blobGeo, at(mat4(0, 0.003, -0.33, 0, 0, 0, CAB_W + 0.22, 1, 1.02)));
    B.add(K('glow'), glowGeo, at(mat4(0, 0.005, 0.55, 0, 0, 0, 1.3, 1, 1.0)), shade(m.color, 0.35));
  });
  const scrTex = tex(scrAtlas);
  const mqTex = tex(mqAtlas);
  const sideTex = tex(sideAtlas);
  const lam = tex(canvas(128, 128, (g, w, h) => {
    const r = rand(5);
    g.fillStyle = '#808080';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1400; i++) {
      const c = 118 + Math.floor(r() * 26);
      g.fillStyle = `rgb(${c},${c},${c})`;
      g.fillRect(r() * w, r() * h, 1 + r() * 3, 1);
    }
  }), false, true);
  lam.repeat.set(3, 3);
  const mats = {
    side: new THREE.MeshPhysicalMaterial({ map: sideTex, roughness: 0.42, metalness: 0, clearcoat: 0.5, clearcoatRoughness: 0.25 }),
    trim: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.1 }),
    body: new THREE.MeshStandardMaterial({ color: '#0f1016', roughness: 1.25, roughnessMap: lam, metalness: 0 }),
    bezel: new THREE.MeshStandardMaterial({ color: '#07080b', roughness: 0.5, metalness: 0, envMapIntensity: 0.35 }),
    screen: new THREE.MeshBasicMaterial({ map: scrTex, color: new THREE.Color(1.25, 1.25, 1.25) }),
    glass: new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.04, metalness: 0, transparent: true, opacity: 0.06, depthWrite: false, envMapIntensity: 0.6 }),
    marquee: new THREE.MeshBasicMaterial({ map: mqTex, color: new THREE.Color(1.1, 1.1, 1.1) }),
    parts: getPartsMat(),
    chrome: chromeMat,
    plastic: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.3, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.12 }),
    blob: blobMat,
    glow: new THREE.MeshBasicMaterial({ map: glowTex, vertexColors: true, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false })
  };
  const g = new THREE.Group();
  B.build(mats, g, { cast: [] });
  for (const geo of [sideGeo[0], sideGeo[1], bodyGeo, bezelGeo, mqFrameGeo, crt, glassGeo, mqGeo, cpGeo, coinGeo, coinFrame, grilleGeo, kickGeo, shaft, ballGeo, washer, btnRing, btnCap, startGeo, blobGeo, glowGeo]) geo.dispose();
  for (const m of g.children) if (m.material.transparent) m.renderOrder = 1;
  return g;
}

export function makeRoom() {
  const g = new THREE.Group();
  const carpet = carpetTex();
  carpet.repeat.set(9, 9);
  const pile = carpetPile();
  pile.normalMap.repeat.set(30, 30); // 한 칸 0.6m
  pile.roughnessMap.repeat.set(30, 30);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(18, 18), new THREE.MeshStandardMaterial({ map: carpet, color: '#8a86a0', roughness: 1, metalness: 0, ...pile, normalScale: new THREE.Vector2(0.8, 0.8) }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  g.add(floor);
  const wt = wallTex();
  wt.repeat.set(4, 1);
  const seamMap = wallPanelNormal();
  seamMap.repeat.set(4, 1);
  const wallMat = new THREE.MeshStandardMaterial({ map: wt, roughness: 0.68, normalMap: seamMap });
  const WALL = 7;
  const HGT = 4.6;
  for (const [x, z, ry] of [[0, -WALL, 0], [-WALL, 0, Math.PI / 2], [WALL, 0, -Math.PI / 2], [0, WALL, Math.PI]]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(WALL * 2, HGT), wallMat);
    m.position.set(x, HGT / 2, z);
    m.rotation.y = ry;
    g.add(m);
  }
  // 벽 아래·위 네온 띠
  const tubeMat = (c) => neonMat(c, 2.2);
  for (const [x, z, ry, c] of [[0, -WALL + 0.03, 0, '#ff3fb4'], [-WALL + 0.03, 0, Math.PI / 2, '#29d7ff'], [WALL - 0.03, 0, -Math.PI / 2, '#29d7ff']]) {
    for (const y of [0.32, 3.9]) {
      const t = new THREE.Mesh(new THREE.BoxGeometry(WALL * 2 - 0.2, 0.025, 0.025), tubeMat(y > 1 ? '#7c5cff' : c));
      t.position.set(x, y, z);
      t.rotation.y = ry;
      g.add(t);
    }
  }
  // 네온 간판
  const s1 = neonSign('AIR HOCKEY', '#ff3fb4', 4.2, 1.0, `400 {s}px ${FONT_D}`);
  s1.position.set(0, 2.85, -WALL + 0.05);
  g.add(s1);
  const s2 = neonSign('GAME ZONE', '#29d7ff', 2.8, 0.7, `400 {s}px ${FONT_D}`);
  s2.position.set(-WALL + 0.05, 2.9, -2.2);
  s2.rotation.y = Math.PI / 2;
  g.add(s2);
  const s3 = neonSign('★ HIGH SCORE ★', '#ffd23a', 3.0, 0.6, `900 {s}px ${FONT_S}`);
  s3.position.set(WALL - 0.05, 2.9, -1.6);
  s3.rotation.y = -Math.PI / 2;
  g.add(s3);
  const s4 = neonSign('PLAY!', '#36f0a0', 1.6, 0.6, `400 {s}px ${FONT_D}`);
  s4.position.set(-WALL + 0.05, 2.7, 2.6);
  s4.rotation.y = Math.PI / 2;
  g.add(s4);
  // 게임기: 뒷벽에 줄지어, 옆벽에도 몇 대(모두 한 번에 합쳐 만듦)
  const machines = [];
  const titles = [['GALAXY RAID', '#7c5cff', 0], ['TURBO LANE', '#ff3fb4', 2], ['MAZE RUN', '#29a8ff', 1], ['BLOCK DROP', '#ff8a3d', 3], ['STAR SHOT', '#36c27a', 0], ['NEON DRIFT', '#e23b6e', 2]];
  titles.forEach(([title, color, kind], i) => machines.push({ x: -2.6 + i * 1.04, z: -WALL + 0.78, ry: 0, title, color, kind, seed: 11 + i * 7, wall: i < 3 ? 0 : 3 }));
  for (const [x, ry, list, wall] of [[-WALL + 0.78, Math.PI / 2, [[0.4, 'SKY ACE', '#29d7ff', 0], [1.45, 'PIXEL CAT', '#ffd23a', 1]], 1], [WALL - 0.78, -Math.PI / 2, [[0.6, 'ROCK BLAST', '#ff4f6a', 3], [1.65, 'NITRO', '#7c5cff', 2]], 2]]) {
    for (const [z, title, color, kind] of list) machines.push({ x, z, ry, title, color, kind, seed: Math.round(z * 100) + 3, wall });
  }
  const arcade = makeArcadeRow(machines);
  g.add(arcade);
  // 게임기 앞 손님 둘(사람 키트 hero, 경기 중에는 숨기므로 대기실에서만 비용이 듭니다). 왼손은 조이스틱, 오른손은 버튼 위, 눈은 화면. 대기실·결과 화면에서만 보입니다.
  const patrons = [];
  for (const [mi, opt] of [
    [4, { seed: 31, build: { height: 1.78, bodyType: 'average' }, skin: '#c98e6b', hair: { style: 'short', color: '#1d1713' }, outfit: { top: { type: 'hoodie', color: '#2c3550' }, bottom: { type: 'jeans', color: '#33425e' }, shoes: { type: 'sneakers', color: '#e9e9e4' } } }],
    [7, { seed: 47, build: { height: 1.66, bodyType: 'slim' }, skin: '#e7bf9f', hair: { style: 'ponytail', color: '#3a2417' }, outfit: { top: { type: 'tshirt', color: '#c23a5b' }, bottom: { type: 'jeans', color: '#262c3c' }, shoes: { type: 'sneakers', color: '#f2f2f0' } } }]
  ]) {
    const m = machines[mi];
    const Wm = mat4(m.x, 0, m.z, 0, m.ry, 0);
    const cpF = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(mat4(0, CP.y, CP.z, CP.rx)).applyMatrix4(Wm);
    const h = makeHuman({ tier: 'hero', face: { expression: 'focused' }, pose: 'idle', ...opt });
    h.root.position.copy(new THREE.Vector3(0.02, 0, 0.5).applyMatrix4(Wm));
    h.root.rotation.y = m.ry + Math.PI; // 게임기를 봄
    // 그림자를 드리우는 빛은 테이블 위 조명 하나뿐이고 손님은 그 빛 밖(6m)이라 그림자 그리기에서 뺍니다.
    h.skin.castShadow = false;
    g.add(h.root);
    // 손 목표: 소켓 축(+Y 엄지 쪽, +Z 손등)에 맞춘 물체
    const stick = new THREE.Object3D();
    stick.position.copy(cpF(-0.13, 0.072, 0.012));
    {
      // +Y 위(엄지가 손잡이 꼭대기), +Z 손등 = 사람 왼쪽에서 조금 게임기 쪽
      const sy = new THREE.Vector3(0, 1, 0);
      const sz = new THREE.Vector3(-1, 0, 0).applyAxisAngle(sy, m.ry - 0.5);
      stick.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(sy.clone().cross(sz), sy, sz));
    }
    const btn = new THREE.Object3D();
    btn.position.copy(cpF(0.05, 0.05, 0.01));
    const bx = new THREE.Vector3(-1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), m.ry);
    const bz = new THREE.Vector3(0, 1, 0);
    btn.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(bx.clone().cross(bz).negate(), bx, bz));
    g.add(stick, btn);
    h.ik('armL', stick);
    h.ik('armR', btn);
    h.hand('L', 'grip');
    h.hand('R', 'relaxed');
    h.lookAt(new THREE.Vector3(0, 1.27, -0.12).applyMatrix4(Wm));
    patrons.push({ h, stick, btn, s0: stick.position.clone(), b0: btn.position.clone(), side: bx, fwd: new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), m.ry), ph: mi });
  }
  // 매 프레임(scene.frame): 조이스틱을 흔들고 버튼을 두드립니다.
  // 경기 카메라에는 테이블과 카펫만 보입니다(21:9 보다 넓은 화면도 확인). 그래서 경기 중에는 게임기 줄과 손님을 숨기고 손님 움직임 계산도 건너뜁니다.
  // (재 보니 경기 화면에서는 이미 화면 밖 판정으로 그려지지 않던 것이라 삼각형 수는 그대로입니다. 안전장치로 둡니다.)
  // 다만 대기실에서 경기로 카메라가 내려오는 동안에는 아직 보이므로, scene 이 "카메라가 자리를 잡았다(settled)"고
  // 알려 줄 때 숨깁니다. 한 번 숨기면 경기 화면이 끝날 때까지 그대로 둡니다.
  let pt = 0;
  let hidden = false;
  g.userData.update = (dt, mode, settled = true) => {
    if (mode !== 'play') hidden = false;
    else if (settled) hidden = true;
    const show = !hidden;
    arcade.visible = show;
    for (const p of patrons) p.h.root.visible = show;
    if (!show) return;
    pt += dt;
    for (const p of patrons) {
      const t = pt * 1.7 + p.ph;
      p.stick.position.copy(p.s0).addScaledVector(p.side, Math.sin(t * 2.3) * 0.012).addScaledVector(p.fwd, Math.sin(t * 1.3 + 1) * 0.01);
      const tap = Math.max(0, Math.sin(t * 5.1)) ** 4;
      p.btn.position.copy(p.b0).y -= tap * 0.03;
      p.h.update(dt);
    }
  };
  // 테이블 위 조명 갓(긴 상자 + 빛나는 아랫면 + 매단 줄)
  const lampY = 4.12; // 천장 가까이(경기 카메라보다 위라 화면을 가리지 않음)
  const hood = new THREE.Mesh(new RoundedBoxGeometry(0.62, 0.14, 2.1, 3, 0.03), darkMetal);
  hood.position.set(0, lampY, 0);
  g.add(hood);
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 2.0), new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff6e8').multiplyScalar(2.4) }));
  panel.rotation.x = Math.PI / 2;
  panel.position.set(0, lampY - 0.071, 0);
  g.add(panel);
  for (const z of [-0.8, 0.8]) {
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, HGT - lampY, 6), blackMat);
    cable.position.set(0, lampY + (HGT - lampY) / 2, z);
    g.add(cable);
  }
  // 테이블 아래 바닥 빛(보라·하늘 섞임)
  const under = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 3.6), additive(glowTex, '#9a5cff', 0.55));
  under.rotation.x = -Math.PI / 2;
  under.position.y = 0.004;
  g.add(under);
  return g;
}
