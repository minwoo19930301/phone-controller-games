// 서킷 풍경: 잔디·도로·연석·모래, 콘크리트 방호벽과 철망, 트러스 아치, 코너 표지, 부스트 패드, 관중석(관중·지붕), 깃발 든 진행 요원, 나무, 산.
// 판정에 쓰는 값(도로 폭, 벽 거리 WALL_D, 패드 자리)은 track.js 그대로이고, 여기서는 그림만 만듭니다.
// 같은 재질은 한 메시로 합치고 반복되는 것은 인스턴스로 그려 그리기 호출을 줄입니다. 배치는 씨앗 난수라 매번 같습니다.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { HALF_W, CURB_W, WALL_D } from './track.js';
import { t as tr } from '/common/i18n.js';
import { canvasTex } from './textures.js';
import { makeCrowd, makeHuman } from '/common/human.js';

const TAU = Math.PI * 2;
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

// 모든 조각을 position·normal·uv·color 인덱스 기하로 맞춥니다(합치기 전제).
function prep(geo, color = '#ffffff', shade = null) {
  const g = geo.index ? geo : geo.setIndex([...Array(geo.attributes.position.count).keys()]);
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const p = g.attributes.position;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const k = shade ? shade(p.getX(i), p.getY(i), p.getZ(i)) : 1;
    col[i * 3] = c.r * k; col[i * 3 + 1] = c.g * k; col[i * 3 + 2] = c.b * k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
const merge = (list) => {
  const g = mergeGeometries(list);
  for (const x of list) x.dispose();
  return g;
};
// 두 점을 잇는 원기둥(트러스 부재)
const _up = new THREE.Vector3(0, 1, 0);
function rod(a, b, r, seg = 5) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const len = A.distanceTo(B);
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1, true);
  const q = new THREE.Quaternion().setFromUnitVectors(_up, B.clone().sub(A).normalize());
  g.applyQuaternion(q);
  g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
  return g;
}
const rbox = (w, h, d, r = 0.03, seg = 1) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3));

// 높이 함수에서 노멀맵을 굽습니다(데이터 텍스처, 반복).
function normalTex(size, height, strength = 2, rep = 1) {
  const H = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) H[y * size + x] = height(x, y);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const hx = H[y * size + ((x + 1) % size)] - H[y * size + ((x + size - 1) % size)];
    const hy = H[((y + 1) % size) * size + x] - H[((y + size - 1) % size) * size + x];
    const nx = -hx * strength, ny = hy * strength, nz = 1;
    const l = Math.hypot(nx, ny, nz);
    const k = (y * size + x) * 4;
    img.data[k] = (nx / l * 0.5 + 0.5) * 255;
    img.data[k + 1] = (ny / l * 0.5 + 0.5) * 255;
    img.data[k + 2] = (nz / l * 0.5 + 0.5) * 255;
    img.data[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.repeat.set(rep, rep);
  return t;
}

/**
 * 중심선을 따라 단면(옆 거리 d, 높이 h 점 목록)을 쓸어 만든 띠.
 * 단면을 따라 걸을 때 왼쪽(진행 방향 기준 위·안쪽)이 앞면입니다. flip 이면 반대.
 * u = s / uLen, v = 단면 길이 비율(또는 vs 로 직접).
 */
function sweep(track, prof, { uLen = 8, flip = false, step = 1, vs = null, swap = false } = {}) {
  const N = track.N;
  const n = Math.floor(N / step);
  const P = prof.length;
  // 한 바퀴에 무늬가 정수 번 들어가게 맞춰 출발선에서 이음매가 보이지 않게 합니다.
  const Ltot = n * step * track.ds;
  uLen = Math.sign(uLen) * (Ltot / Math.max(1, Math.round(Ltot / Math.abs(uLen))));
  const pos = [], uv = [], idx = [];
  let vv = vs;
  if (!vv) {
    vv = [0];
    for (let j = 1; j < P; j++) vv.push(vv[j - 1] + Math.hypot(prof[j][0] - prof[j - 1][0], prof[j][1] - prof[j - 1][1]));
    vv = vv.map((x) => x / (vv[P - 1] || 1));
  }
  for (let q = 0; q <= n; q++) {
    const i = (q * step) % N;
    const rx = -Math.sin(track.th[i]), rz = Math.cos(track.th[i]);
    const s = q * step * track.ds;
    for (let j = 0; j < P; j++) {
      const [d, h] = prof[j];
      pos.push(track.x[i] + rx * d, h, track.z[i] + rz * d);
      if (swap) uv.push(vv[j], s / uLen);
      else uv.push(s / uLen, vv[j]);
    }
    if (q < n) {
      for (let j = 0; j < P - 1; j++) {
        const a = q * P + j, b = a + 1, c = a + P, d = c + 1;
        if (!flip) idx.push(a, b, c, b, d, c);
        else idx.push(a, c, b, b, c, d);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const mirror = (prof) => prof.map(([d, h]) => [-d, h]);

// ---------------------------------------------------------------
// 텍스처
// ---------------------------------------------------------------
function asphaltTex(r) {
  return canvasTex(1024, 1024, (g, w, h) => {
    g.fillStyle = '#3a3d44';
    g.fillRect(0, 0, w, h);
    // 골재: 작은 밝고 어두운 알갱이
    for (let i = 0; i < 60000; i++) {
      const v = r();
      g.fillStyle = v < 0.5 ? `rgba(0,0,0,${0.12 + r() * 0.2})` : `rgba(210,210,220,${0.05 + r() * 0.12})`;
      const s = 1 + r() * 2.2;
      g.fillRect(r() * w, r() * h, s, s);
    }
    // 보수한 자국(조금 짙은 사각 띠)
    for (let i = 0; i < 5; i++) {
      g.fillStyle = 'rgba(15,16,20,.22)';
      const x = (0.18 + r() * 0.6) * w, y = r() * h;
      g.fillRect(x, y, (0.06 + r() * 0.12) * w, (0.05 + r() * 0.1) * h);
    }
    // 주행선: 가운데 두 줄이 고무로 짙게
    for (const u of [0.32, 0.68]) {
      const gr = g.createLinearGradient((u - 0.12) * w, 0, (u + 0.12) * w, 0);
      gr.addColorStop(0, 'rgba(0,0,0,0)');
      gr.addColorStop(0.5, 'rgba(8,8,10,.26)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, w, h);
    }
    // 미끄러진 타이어 자국
    g.strokeStyle = 'rgba(10,10,12,.28)';
    for (let i = 0; i < 4; i++) {
      g.lineWidth = 10 + r() * 6;
      const x0 = (0.2 + r() * 0.6) * w, y0 = r() * h;
      g.beginPath();
      g.moveTo(x0, y0);
      g.bezierCurveTo(x0 + (r() - 0.5) * 120, y0 + 120, x0 + (r() - 0.5) * 160, y0 + 240, x0 + (r() - 0.5) * 200, y0 + 340);
      g.stroke();
    }
    // 가장자리 흰 선, 가운데 노란 점선
    g.fillStyle = '#ecebe4';
    g.fillRect(w * 0.012, 0, w * 0.02, h);
    g.fillRect(w * 0.968, 0, w * 0.02, h);
    g.fillStyle = '#e9c844';
    g.fillRect(w * 0.5 - 6, 0, 12, h * 0.34);
    // 칠한 선도 조금 닳게
    for (let i = 0; i < 2500; i++) {
      g.fillStyle = 'rgba(58,61,68,.5)';
      const x = r() < 0.5 ? w * (0.012 + r() * 0.02) : r() < 0.5 ? w * (0.968 + r() * 0.02) : w * 0.5 - 6 + r() * 12;
      g.fillRect(x, r() * h, 2, 2);
    }
  }, { repeat: true });
}

// ---------------------------------------------------------------
// 나무 두 종(침엽수, 활엽수): 꼭짓점 색으로 안쪽 어둡고 끝이 밝음. 축 Y, 바닥 y = 0.
// ---------------------------------------------------------------
function pineGeo(r) {
  const parts = [];
  parts.push(prep(new THREE.CylinderGeometry(0.16, 0.26, 2.0, 6).translate(0, 1.0, 0), '#4e3524'));
  const tiers = 4;
  for (let t = 0; t < tiers; t++) {
    const k = t / (tiers - 1);
    const rad = 2.1 - k * 1.35;
    const h = 2.6 - k * 0.7;
    const y0 = 1.3 + t * 1.45;
    const cone = new THREE.ConeGeometry(rad, h, 14, 3, true);
    const p = cone.attributes.position;
    const jit = [...Array(15)].map(() => 0.08 * (r() - 0.5));
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      const x = p.getX(i), z = p.getZ(i);
      const rr = Math.hypot(x, z);
      if (rr > 1e-3) {
        // 가지 끝: 칸마다 번갈아 튀어나온 톱니(가지 다발) + 들쭉날쭉. 가운데 둘레는 안으로 오목하게, 밑단은 아래로 처짐
        const a = Math.atan2(z, x);
        const seg = Math.round(((a + Math.PI) / (Math.PI * 2)) * 14) % 14;
        const rim = y < -h * 0.4;
        const tooth = rim ? (seg % 2 ? 1.1 : 0.84) : 1;
        const j = (1 + 0.12 * Math.sin(a * 5 + t * 2.1) + jit[seg]) * tooth * (rim ? 1 : 0.9);
        p.setX(i, x * j);
        p.setZ(i, z * j);
        if (rim) p.setY(i, y - (seg % 2 ? 0.3 : 0.12) * j);
      }
    }
    cone.computeVertexNormals();
    cone.translate(0, y0 + h / 2, 0);
    parts.push(prep(cone, '#ffffff', (x, y, z) => {
      const rr = Math.hypot(x, z) / rad;
      return 0.55 + 0.45 * rr + 0.08 * k;
    }));
  }
  const g = merge(parts);
  return g;
}
function broadGeo(r) {
  const parts = [];
  parts.push(prep(new THREE.CylinderGeometry(0.14, 0.24, 2.6, 6).translate(0, 1.3, 0), '#5a3e2a'));
  for (const [x, y, z, s] of [[0, 3.6, 0, 1.9], [0.9, 3.0, 0.4, 1.3], [-0.8, 3.2, -0.5, 1.35], [0.2, 4.6, -0.2, 1.3]]) {
    let ic = new THREE.IcosahedronGeometry(s, s > 1.5 ? 2 : 1);
    ic.deleteAttribute('uv');
    ic.deleteAttribute('normal');
    ic = mergeVertices(ic);
    const p = ic.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
      const n = 1 + 0.13 * Math.sin(vx * 3.1 + vz * 2.3) + 0.1 * Math.sin(vy * 4.1 + vx);
      p.setXYZ(i, vx * n, vy * n * 0.85, vz * n);
    }
    ic.computeVertexNormals();
    ic.translate(x, y, z);
    parts.push(prep(ic, '#ffffff', (px, py, pz) => 0.6 + 0.4 * THREE.MathUtils.clamp((py - (y - s)) / (2 * s), 0, 1)));
  }
  return merge(parts);
}

// ---------------------------------------------------------------
// 현수막 아틀라스(아치 4개 × 앞뒤 같은 그림): 줄 하나 = 2048 x 160
// ---------------------------------------------------------------
function bannerAtlas(items) {
  const W = 2048, H = 160;
  return canvasTex(W, H * items.length, (g) => {
    items.forEach((it, row) => {
      const y0 = row * H;
      const gr = g.createLinearGradient(0, 0, W, 0);
      gr.addColorStop(0, it.bg[0]);
      gr.addColorStop(1, it.bg[1]);
      g.fillStyle = gr;
      g.fillRect(0, y0, W, H);
      g.fillStyle = 'rgba(255,255,255,.1)';
      for (let x = -H; x < W; x += 64) {
        g.beginPath();
        g.moveTo(x, y0 + H);
        g.lineTo(x + 30, y0 + H);
        g.lineTo(x + 30 + H, y0);
        g.lineTo(x + H, y0);
        g.fill();
      }
      // 위아래 테두리 + 체커 띠
      g.fillStyle = 'rgba(0,0,0,.35)';
      g.fillRect(0, y0, W, 10);
      g.fillRect(0, y0 + H - 10, W, 10);
      for (const cx of [60, W - 200]) {
        for (let k = 0; k < 6; k++) for (let m = 0; m < 3; m++) {
          g.fillStyle = (k + m) % 2 ? '#111' : '#f4f4f0';
          g.fillRect(cx + k * 24, y0 + 44 + m * 24, 24, 24);
        }
      }
      g.fillStyle = '#fff';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = '400 96px Anton, Impact, "Pretendard Variable", sans-serif';
      g.shadowColor = 'rgba(0,0,0,.35)';
      g.shadowOffsetY = 4;
      g.fillText(it.text, W / 2, y0 + H / 2 + 4);
      g.shadowColor = 'transparent';
    });
  });
}

// ---------------------------------------------------------------
// 서킷 전체
// ---------------------------------------------------------------
const CROWD_FAR = 140; // 관중석 가운데에서 이보다 멀면 관중을 그리지 않습니다(m)
export function makeTrackMeshes(track) {
  const grp = new THREE.Group();
  const r = rng(20261207);
  const updaters = [];
  const viewers = []; // 칸(카메라)마다 그리기 직전에 부르는 세부 조절

  // ----- 잔디 -----
  const grassTex = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#3f7a38';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 26000; i++) {
      const v = r();
      g.fillStyle = v < 0.45 ? `rgba(20,55,22,${0.1 + r() * 0.25})` : v < 0.9 ? `rgba(110,170,80,${0.08 + r() * 0.2})` : `rgba(170,160,90,${0.1 + r() * 0.2})`;
      g.fillRect(r() * w, r() * h, 1 + r(), 2 + r() * 3);
    }
    for (let i = 0; i < 90; i++) {
      g.fillStyle = r() > 0.5 ? 'rgba(100,160,70,.16)' : 'rgba(25,60,28,.16)';
      g.beginPath();
      g.arc(r() * w, r() * h, 10 + r() * 40, 0, TAU);
      g.fill();
    }
  }, { repeat: true });
  grassTex.repeat.set(160, 160);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(2600, 2600), new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.95 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.06;
  grp.add(ground);

  // ----- 도로 -----
  const roadTex = asphaltTex(r);
  const roadN = normalTex(256, (x, y) => {
    const h = Math.sin(x * 1.7) * Math.sin(y * 2.3) * 0.2 + ((x * 7919 + y * 104729) % 97) / 97;
    return h;
  }, 1.4);
  const road = new THREE.Mesh(
    sweep(track, [[-HALF_W, 0.012], [0, 0.016], [HALF_W, 0.012]], { uLen: 12, vs: [0, 0.5, 1], swap: true }),
    new THREE.MeshStandardMaterial({ map: roadTex, normalMap: roadN, normalScale: new THREE.Vector2(0.35, 0.35), roughness: 0.82 })
  );
  grp.add(road);

  // ----- 연석: 살짝 솟은 둥근 띠(빨강·흰색) -----
  const curbTex = canvasTex(64, 32, (g, w, h) => {
    g.fillStyle = '#d8323a';
    g.fillRect(0, 0, w / 2, h);
    g.fillStyle = '#f2f1ea';
    g.fillRect(w / 2, 0, w / 2, h);
    g.fillStyle = 'rgba(0,0,0,.12)';
    g.fillRect(0, h - 4, w, 4);
    g.fillRect(0, 0, w, 3);
  }, { repeat: true });
  const curbProf = [[HALF_W - 0.02, 0.012], [HALF_W + 0.14, 0.055], [HALF_W + 0.3, 0.075], [HALF_W + CURB_W - 0.3, 0.075], [HALF_W + CURB_W - 0.1, 0.045], [HALF_W + CURB_W + 0.02, 0.008]];
  const curbMat = new THREE.MeshStandardMaterial({ map: curbTex, roughness: 0.6 });
  grp.add(new THREE.Mesh(merge([sweep(track, curbProf, { uLen: 3 }), sweep(track, mirror(curbProf), { uLen: 3, flip: true })]), curbMat));

  // ----- 모래(연석 밖~벽 사이) -----
  const sandTex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#cfb27c';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = r() > 0.5 ? `rgba(255,240,200,${r() * 0.25})` : `rgba(90,60,30,${r() * 0.22})`;
      g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2);
    }
  }, { repeat: true });
  const sandMat = new THREE.MeshStandardMaterial({ map: sandTex, roughness: 1 });
  const sandProf = [[HALF_W + CURB_W, 0.006], [WALL_D + 1.2, 0.006]];
  grp.add(new THREE.Mesh(merge([sweep(track, sandProf, { uLen: 6 }), sweep(track, mirror(sandProf), { uLen: 6, flip: true })]), sandMat));

  // ----- 콘크리트 방호벽: 도로 쪽 면이 WALL_D(예전 벽 자리), 둥근 윗면, 빨강·흰 칠과 이음매·때 -----
  const wallTex = canvasTex(512, 128, (g, w, h) => {
    // v: 0 아래(바닥) → 0.72 칠한 면 끝 → 1 윗면 뒤
    const vy = (v) => (1 - v) * h;
    g.fillStyle = '#b9b5ad';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#d93a3f';
    g.fillRect(0, vy(0.66), w / 2, vy(0.08) - vy(0.66));
    g.fillStyle = '#f1efe8';
    g.fillRect(w / 2, vy(0.66), w / 2, vy(0.08) - vy(0.66));
    // 스폰서 글자(흰 칸)
    g.fillStyle = '#20232b';
    g.font = '800 38px "Pretendard Variable", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('SUNSET', w * 0.75, (vy(0.66) + vy(0.08)) / 2 + 2);
    // 이음매(블록 끝) + 아래 때
    g.fillStyle = 'rgba(0,0,0,.35)';
    g.fillRect(0, 0, 3, h);
    g.fillRect(w / 2 - 1, 0, 2, h);
    const gr = g.createLinearGradient(0, vy(0.25), 0, vy(0));
    gr.addColorStop(0, 'rgba(40,32,24,0)');
    gr.addColorStop(1, 'rgba(40,32,24,.45)');
    g.fillStyle = gr;
    g.fillRect(0, vy(0.25), w, vy(0) - vy(0.25));
    for (let i = 0; i < 1600; i++) {
      g.fillStyle = `rgba(0,0,0,${r() * 0.1})`;
      g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2);
    }
    // 타이어가 스친 검은 자국
    g.fillStyle = 'rgba(15,15,18,.35)';
    g.fillRect(w * 0.12, vy(0.3), w * 0.22, 5);
    g.fillRect(w * 0.6, vy(0.24), w * 0.15, 4);
  }, { repeat: true });
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.78 });
  const D0 = WALL_D;
  const wallProf = [[D0 + 0.04, -0.02], [D0, 0.12], [D0 + 0.03, 0.62], [D0 + 0.07, 0.94], [D0 + 0.14, 1.02], [D0 + 0.36, 1.02], [D0 + 0.44, 0.94], [D0 + 0.5, -0.02]];
  const wallVs = [0, 0.08, 0.5, 0.66, 0.74, 0.86, 0.94, 1];
  grp.add(new THREE.Mesh(merge([
    sweep(track, wallProf, { uLen: -8, vs: wallVs }), // 오른쪽 벽은 도로에서 볼 때 글자가 바로 읽히게 u 를 거꾸로
    sweep(track, mirror(wallProf), { uLen: 8, vs: wallVs, flip: true })
  ]), wallMat));

  // ----- 철망: 벽 위 2.2m, 기둥 6m 마다 -----
  const meshTex = canvasTex(128, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = 'rgba(200,205,212,1)';
    g.lineWidth = 3;
    for (let k = -2; k < 4; k++) {
      g.beginPath();
      g.moveTo(k * w / 2, 0);
      g.lineTo(k * w / 2 + w, h);
      g.stroke();
      g.beginPath();
      g.moveTo(k * w / 2 + w, 0);
      g.lineTo(k * w / 2, h);
      g.stroke();
    }
  }, { repeat: true });
  meshTex.repeat.set(1, 10);
  const fenceMat = new THREE.MeshStandardMaterial({ map: meshTex, alphaTest: 0.45, transparent: false, side: THREE.DoubleSide, roughness: 0.4, metalness: 0.6 });
  const fenceProf = [[D0 + 0.26, 1.0], [D0 + 0.26, 3.2]];
  grp.add(new THREE.Mesh(merge([
    sweep(track, fenceProf, { uLen: 0.25, vs: [0, 1], step: 1 }),
    sweep(track, mirror(fenceProf), { uLen: 0.25, vs: [0, 1], flip: true })
  ]), fenceMat));
  {
    const postGeo = prep(new THREE.CylinderGeometry(0.05, 0.05, 2.35, 6).translate(0, 1.0 + 1.175, 0), '#8b9099');
    const nPer = Math.floor(track.L / 6);
    const posts = new THREE.InstancedMesh(postGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.9 }), nPer * 2);
    const m4 = new THREE.Matrix4();
    let n = 0;
    for (let k = 0; k < nPer; k++) {
      const p = track.at(k * 6);
      for (const sgn of [-1, 1]) {
        const d = sgn * (D0 + 0.26);
        m4.makeTranslation(p.x - Math.sin(p.th) * d, 0, p.z + Math.cos(p.th) * d);
        posts.setMatrixAt(n++, m4);
      }
    }
    posts.count = n;
    posts.computeBoundingSphere();
    grp.add(posts);
    // 철망 윗줄(관)
    const rail = merge([
      sweep(track, [[D0 + 0.29, 3.2], [D0 + 0.26, 3.23], [D0 + 0.23, 3.2], [D0 + 0.26, 3.17], [D0 + 0.29, 3.2]], { uLen: 8, step: 1 }),
      sweep(track, mirror([[D0 + 0.29, 3.2], [D0 + 0.26, 3.23], [D0 + 0.23, 3.2], [D0 + 0.26, 3.17], [D0 + 0.29, 3.2]]), { uLen: 8, flip: true })
    ].map((g) => prep(g, '#9aa0a9')));
    grp.add(new THREE.Mesh(rail, posts.material));
  }

  // ----- 출발선(체커, 진행 방향 2.4m) + 그리드 칸 -----
  const checker = canvasTex(64, 256, (g, w, h) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 4; x++) {
      g.fillStyle = (x + y) % 2 ? '#141414' : '#f2f2ee';
      g.fillRect((x * w) / 4, (y * h) / 16, w / 4, h / 16);
    }
  }, { nearest: true });
  const lineGeo = new THREE.PlaneGeometry(2.4, HALF_W * 2);
  lineGeo.rotateX(-Math.PI / 2);
  const line = new THREE.Mesh(lineGeo, new THREE.MeshStandardMaterial({ map: checker, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 }));
  const p0 = track.at(0);
  line.position.set(p0.x, 0.02, p0.z);
  line.rotation.y = -p0.th;
  grp.add(line);

  // ----- 트러스 아치(출발선·중간·마지막 직선) -----
  const gantries = [
    { s: 0, text: '출발 START', bg: ['#e0343a', '#8f1f27'] },
    { s: track.L * 0.3, text: '노을 해안 서킷', bg: ['#ff8a3d', '#c4421c'] },
    { s: track.L * 0.62, text: '카트 레이스', bg: ['#3ab4ff', '#1b5fa8'] },
    { s: track.L * 0.88, text: '질주 SPEED', bg: ['#5ee07a', '#1f7a3c'] }
  ];
  const bannerTex = bannerAtlas(gantries.map((gi) => ({ text: tr(gi.text), bg: gi.bg }))); // 현수막 글자는 3D 텍스처라 직접 번역합니다(언어를 바꾸면 페이지가 새로 고쳐집니다)
  const truss = [], panels = [], banners = [], lamps = [];
  const half = WALL_D + 1.4;
  gantries.forEach((gi, row) => {
    const p = track.at(gi.s);
    const m = new THREE.Matrix4().makeRotationY(-p.th).setPosition(p.x, 0, p.z);
    const add = (list, geo) => list.push(geo.applyMatrix4(m));
    const W = 0.62, Ht = 8.4;
    // 기둥 두 개: 네 모서리 관 + 지그재그 가새, 아래 콘크리트 받침
    for (const sgn of [-1, 1]) {
      const zc = sgn * half;
      const c = [[-W / 2, -W / 2], [W / 2, -W / 2], [W / 2, W / 2], [-W / 2, W / 2]];
      for (const [x, z] of c) add(truss, prep(rod([x, 0.5, zc + z], [x, Ht, zc + z], 0.045, 6), '#c7ccd4'));
      const bays = 12;
      for (let b = 0; b < bays; b++) {
        const y0 = 0.5 + (b * (Ht - 0.5)) / bays, y1 = 0.5 + ((b + 1) * (Ht - 0.5)) / bays;
        for (let f = 0; f < 4; f++) {
          const a = c[f], bb = c[(f + 1) % 4];
          const [s0, s1] = b % 2 ? [a, bb] : [bb, a];
          add(truss, prep(rod([s0[0], y0, zc + s0[1]], [s1[0], y1, zc + s1[1]], 0.02, 4), '#b9bec7'));
        }
      }
      add(panels, prep(rbox(1.1, 0.5, 1.1, 0.05).translate(0, 0.25, zc), '#9c978e'));
    }
    // 가로 보: 네 줄 관 + 가새
    const y0 = Ht - 1.05, y1 = Ht + 0.95, zw = half + W / 2;
    const chords = [[-0.35, y0], [0.35, y0], [0.35, y1], [-0.35, y1]];
    for (const [x, y] of chords) add(truss, prep(rod([x, y, -zw], [x, y, zw], 0.05, 6), '#c7ccd4'));
    const bays = 22;
    for (let b = 0; b < bays; b++) {
      const z0 = -zw + (b * 2 * zw) / bays, z1 = -zw + ((b + 1) * 2 * zw) / bays;
      for (const x of [-0.35, 0.35]) add(truss, prep(rod([x, b % 2 ? y0 : y1, z0], [x, b % 2 ? y1 : y0, z1], 0.022, 4), '#b9bec7'));
      add(truss, prep(rod([-0.35, y1, z0], [0.35, y1, z1], 0.02, 4), '#b9bec7'));
    }
    // 현수막(앞뒤 두 장, 보 안쪽에 끼움): 오는 쪽(-X)을 보는 판과 반대쪽
    for (const sgn of [-1, 1]) {
      const pl = new THREE.PlaneGeometry(half * 2 - 0.6, 1.75);
      const uv = pl.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (row + 1 - uv.getY(i)) / gantries.length);
      pl.rotateY(sgn < 0 ? -Math.PI / 2 : Math.PI / 2);
      pl.translate(sgn * 0.36, Ht - 0.05, 0);
      add(banners, prep(pl, '#ffffff'));
    }
    // 출발 아치: 신호등 다섯 개(위 보 아래 매달림)
    if (row === 0) {
      add(panels, prep(rbox(0.3, 0.62, 3.4, 0.05).translate(-0.3, Ht - 1.55, 0), '#1c1e23'));
      for (let k = 0; k < 5; k++) {
        const z = (k - 2) * 0.62;
        add(lamps, prep(new THREE.SphereGeometry(0.15, 14, 10).scale(0.6, 1, 1).translate(-0.46, Ht - 1.42, z), '#ff3b30'));
        add(panels, prep(new THREE.SphereGeometry(0.15, 14, 10).scale(0.6, 1, 1).translate(-0.46, Ht - 1.72, z), '#2a0d0b'));
      }
    }
  });
  const metalMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.95 });
  grp.add(new THREE.Mesh(merge(truss), metalMat));
  const concreteMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  grp.add(new THREE.Mesh(merge(panels), concreteMat));
  grp.add(new THREE.Mesh(merge(banners), new THREE.MeshStandardMaterial({ map: bannerTex, roughness: 0.65, side: THREE.DoubleSide })));
  const lampMat = new THREE.MeshBasicMaterial({ color: '#ff4a3a' }); // 켜진 신호등은 빛나 보이게
  grp.add(new THREE.Mesh(merge(lamps), lampMat));

  // ----- 코너 화살표 표지(급한 코너 바깥쪽): 판 앞면은 한 텍스처(좌우는 UV 로 뒤집음), 뒤판·기둥은 금속 -----
  const chevTex = canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = '#16181e';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#ffd23a';
    g.lineWidth = 16;
    for (let i = 0; i < 3; i++) {
      const x = 40 + i * 62;
      g.beginPath();
      g.moveTo(x, 20);
      g.lineTo(x + 40, h / 2);
      g.lineTo(x, h - 20);
      g.stroke();
    }
    g.strokeStyle = '#f2f2ee';
    g.lineWidth = 6;
    g.strokeRect(3, 3, w - 6, h - 6);
  });
  const boards = [], backs = [];
  {
    let lastSign = 0, lastS = -999;
    for (let i = 0; i < track.N; i++) {
      const kp = track.kappa[i];
      if (Math.abs(kp) < 1 / 85) { lastSign = 0; continue; }
      const s = i * track.ds;
      const sign = Math.sign(kp);
      if (sign === lastSign && s - lastS < 22) continue;
      if (s < 12) continue;
      lastSign = sign;
      lastS = s;
      const side = -sign; // 오른쪽 커브면 바깥은 왼쪽(-)
      const th = track.th[i];
      const rx = -Math.sin(th), rz = Math.cos(th);
      const dd = side * (WALL_D + 1.6);
      const px = track.x[i] + rx * dd, pz = track.z[i] + rz * dd;
      const rotY = Math.atan2(-side * rx, -side * rz); // 도로 안쪽을 봄
      const m = new THREE.Matrix4().makeRotationY(rotY).setPosition(px, 0, pz);
      const pl = new THREE.PlaneGeometry(4.2, 2.1);
      if (sign < 0) { const uv = pl.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setX(k, 1 - uv.getX(k)); }
      boards.push(prep(pl.translate(0, 2.3, 0.04).applyMatrix4(m)));
      backs.push(prep(rbox(4.4, 2.3, 0.07, 0.03).translate(0, 2.3, -0.01).applyMatrix4(m), '#2a2d33'));
      for (const o of [-1.4, 1.4]) backs.push(prep(new THREE.CylinderGeometry(0.07, 0.07, 2.4, 6).translate(o, 1.2, -0.08).applyMatrix4(m), '#6f747d'));
    }
  }
  if (boards.length) {
    grp.add(new THREE.Mesh(merge(boards), new THREE.MeshStandardMaterial({ map: chevTex, roughness: 0.5, emissive: '#ffffff', emissiveMap: chevTex, emissiveIntensity: 0.12 })));
    grp.add(new THREE.Mesh(merge(backs), concreteMat));
  }

  // ----- 부스트 패드(한 메시, 텍스처가 흐름) -----
  const padTex = canvasTex(128, 128, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, 0);
    gr.addColorStop(0, '#ff6a1a');
    gr.addColorStop(0.5, '#ffa31f');
    gr.addColorStop(1, '#ff6a1a');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#fff6d6';
    g.lineWidth = 14;
    g.lineJoin = 'round';
    for (let i = 0; i < 3; i++) {
      const y = 10 + i * 42;
      g.beginPath();
      g.moveTo(16, y + 34);
      g.lineTo(w / 2, y);
      g.lineTo(w - 16, y + 34);
      g.stroke();
    }
    g.fillStyle = 'rgba(0,0,0,.25)';
    g.fillRect(0, 0, 5, h);
    g.fillRect(w - 5, 0, 5, h);
  }, { repeat: true });
  const padMat = new THREE.MeshBasicMaterial({ map: padTex, transparent: true, opacity: 0.94, polygonOffset: true, polygonOffsetFactor: -2 });
  {
    const list = [];
    for (const pad of track.pads) {
      const p = track.at(pad.s);
      // 화살표(텍스처 위쪽)가 진행 방향(+X)을 가리키도록 눕힌 뒤 돌립니다.
      const geo = new THREE.PlaneGeometry(pad.w, pad.len);
      geo.rotateX(-Math.PI / 2);
      geo.rotateY(-Math.PI / 2);
      geo.applyMatrix4(new THREE.Matrix4().makeRotationY(-p.th).setPosition(p.x - Math.sin(p.th) * pad.d, 0.03, p.z + Math.cos(p.th) * pad.d));
      list.push(prep(geo));
    }
    grp.add(new THREE.Mesh(merge(list), padMat));
  }

  // ----- 관중석(출발 직선 왼쪽 바깥): 계단식 콘크리트, 의자, 앞 난간판, 지붕 트러스, 관중 -----
  {
    const stand = new THREE.Group();
    const sp = track.at(60);
    stand.position.set(sp.x, 0, sp.z);
    stand.rotation.y = -sp.th; // 틀: x 진행 방향, -z 왼쪽 바깥
    const LEN = 50, ROWS = 6, TREAD = 0.92, RISE = 0.46, Z0 = WALL_D + 4.2, Y0 = 1.25, SEAT = 0.6;
    const conc = [], seats = [], steel = [], boardsS = [];
    const rowZ = (k) => -(Z0 + k * TREAD);
    const rowY = (k) => Y0 + k * RISE;
    // 앞 받침벽 + 각 줄 단(앞 모서리에 노란 띠)
    conc.push(prep(rbox(LEN + 1, Y0, 0.35, 0.04).translate(0, Y0 / 2, rowZ(0) + 0.15), '#a9a59d'));
    for (let k = 0; k < ROWS; k++) {
      const y = rowY(k);
      conc.push(prep(rbox(LEN, y, TREAD + 0.02, 0.03).translate(0, y / 2, rowZ(k) - TREAD / 2), '#b3afa6', (x, yy) => 0.8 + 0.2 * Math.min(1, yy / y)));
      conc.push(prep(new THREE.BoxGeometry(LEN, 0.02, 0.06).translate(0, y + 0.005, rowZ(k) - 0.03), '#e8c33a'));
    }
    // 양 끝 벽 + 계단
    for (const sgn of [-1, 1]) {
      const sh = new THREE.Shape();
      sh.moveTo(Z0 - 0.2, 0);
      sh.lineTo(Z0 - 0.2, Y0 + 0.9);
      sh.lineTo(Z0 + ROWS * TREAD, Y0 + ROWS * RISE + 0.9);
      sh.lineTo(Z0 + ROWS * TREAD + 0.3, Y0 + ROWS * RISE + 0.9);
      sh.lineTo(Z0 + ROWS * TREAD + 0.3, 0);
      const ew = new THREE.ExtrudeGeometry(sh, { depth: 0.3, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 1 });
      ew.rotateY(Math.PI / 2);
      ew.translate(sgn * (LEN / 2 + 0.15) - 0.15, 0, 0);
      conc.push(prep(ew, '#a39f97'));
    }
    // 의자: 앉는 판 + 등판 + 다리(상자 셋을 합친 한 기하), 인스턴스. 관중에 가려 대부분 등판 윗단만 보여서 둥근 모서리는 뺐습니다(의자 500개 x 삼각형).
    const seatGeo = merge([
      prep(new THREE.BoxGeometry(0.46, 0.06, 0.42).translate(0, 0.42, -0.4), '#ffffff'),
      prep(new THREE.BoxGeometry(0.46, 0.4, 0.05).rotateX(-0.12).translate(0, 0.62, -0.6), '#ffffff'),
      prep(new THREE.BoxGeometry(0.06, 0.4, 0.3).translate(0, 0.2, -0.42), '#3a3d44')
    ]);
    const nPerRow = Math.floor(LEN / SEAT);
    const seatCols = ['#2a64c8', '#2a64c8', '#e0343a', '#f4f4f0', '#2a64c8'];
    const seatMesh = new THREE.InstancedMesh(seatGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4 }), nPerRow * ROWS);
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    const crowdPos = [];
    let si = 0;
    for (let k = 0; k < ROWS; k++) {
      for (let c = 0; c < nPerRow; c++) {
        const x = -LEN / 2 + SEAT / 2 + c * SEAT;
        dummy.position.set(x, rowY(k), rowZ(k));
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        seatMesh.setMatrixAt(si, dummy.matrix);
        // 의자 색으로 큰 글자 무늬 대신 띠 무늬
        col.set(seatCols[(Math.floor(c / 8) + k) % seatCols.length]);
        seatMesh.setColorAt(si, col);
        si++;
        // 빈자리도 조금 남깁니다
        if (r() < 0.8) crowdPos.push({ x: x + (r() - 0.5) * 0.06, y: rowY(k), z: rowZ(k) - 0.06, yaw: (r() - 0.5) * 0.25 });
      }
    }
    seatMesh.computeBoundingSphere();
    stand.add(seatMesh);
    // 앞 난간판(스폰서 인쇄) + 손잡이 관
    const railTex = canvasTex(1024, 64, (g, w, h) => {
      const cols = [['#e0343a', 'SUNSET'], ['#1f2a44', 'KART GP'], ['#ffb02e', 'TURBO'], ['#2a64c8', 'RACING']];
      for (let i = 0; i < 8; i++) {
        const [bg, t] = cols[i % cols.length];
        g.fillStyle = bg;
        g.fillRect((i * w) / 8, 0, w / 8, h);
        g.fillStyle = '#fff';
        g.font = '400 40px Anton, Impact, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(t, ((i + 0.5) * w) / 8, h / 2 + 2);
      }
    }, { repeat: true });
    railTex.repeat.set(3, 1);
    const front = new THREE.PlaneGeometry(LEN, 0.8).translate(0, Y0 + 0.4, rowZ(0) + 0.33);
    boardsS.push(prep(front));
    steel.push(prep(rod([-LEN / 2, Y0 + 1.0, rowZ(0) + 0.1], [LEN / 2, Y0 + 1.0, rowZ(0) + 0.1], 0.03, 8), '#c9ced6'));
    for (let x = -LEN / 2; x <= LEN / 2 + 0.01; x += 2.5) steel.push(prep(rod([x, Y0, rowZ(0) + 0.1], [x, Y0 + 1.0, rowZ(0) + 0.1], 0.02, 6), '#c9ced6'));
    // 뒤 벽(스폰서) + 지붕 기둥·트러스·지붕판
    const backZ = rowZ(ROWS - 1) - TREAD - 0.2;
    const topY = rowY(ROWS - 1);
    conc.push(prep(rbox(LEN + 0.6, 2.4, 0.3, 0.04).translate(0, topY + 1.2, backZ), '#8f8b84'));
    const roofY = topY + 4.6;
    const roof = [];
    for (let x = -LEN / 2; x <= LEN / 2 + 0.01; x += LEN / 5) {
      steel.push(prep(rod([x, 0, backZ - 0.4], [x, roofY + 0.4, backZ - 0.4], 0.16, 10), '#d2d6dc'));
      // 앞으로 내민 트러스 보(위·아래 현 + 가새)
      const zF = rowZ(0) + 0.6;
      const top = [[x, roofY + 0.9, backZ - 0.4], [x, roofY + 0.25, zF]];
      const bot = [[x, roofY - 0.2, backZ - 0.4], [x, roofY - 0.05, zF]];
      steel.push(prep(rod(top[0], top[1], 0.07, 6), '#d2d6dc'), prep(rod(bot[0], bot[1], 0.06, 6), '#d2d6dc'));
      const n = 7;
      for (let k = 0; k < n; k++) {
        const t0 = k / n, t1 = (k + 1) / n;
        const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
        steel.push(prep(rod(lerp(...bot, t0), lerp(...top, t1), 0.035, 5), '#c4c9d0'));
      }
      roof.push([x, top]);
    }
    {
      const zF = rowZ(0) + 0.6;
      const L = Math.hypot(zF - (backZ - 0.4), 0.65);
      const slab = rbox(LEN + 2, 0.18, L + 0.6, 0.06, 1);
      slab.rotateX(Math.atan2(0.65, zF - (backZ - 0.4)));
      slab.translate(0, roofY + 0.62 + 0.12, (zF + backZ - 0.4) / 2);
      conc.push(prep(slab, '#e9e9ec', (x, y) => 0.9));
    }
    stand.add(new THREE.Mesh(merge(conc), concreteMat));
    stand.add(new THREE.Mesh(merge(steel), metalMat));
    stand.add(new THREE.Mesh(merge(boardsS), new THREE.MeshStandardMaterial({ map: railTex, roughness: 0.55 })));
    // 관중(앉음): 키트 군중. 앞줄과 도로 사이가 9m 남짓이라 카메라는 대개 12m 밖입니다.
    // 자리 순서를 섞어 두면 화면이 많을 때 인스턴스 수만 줄여도 관중석 전체에 고르게 빈자리가 납니다(아래 view).
    for (let i = crowdPos.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [crowdPos[i], crowdPos[j]] = [crowdPos[j], crowdPos[i]];
    }
    const crowd = makeCrowd({ count: crowdPos.length, positions: crowdPos, colours: ['#e0343a', '#2a64c8', '#ffc93c', '#f4f4f2', '#5ee07a', '#8a4fd8'], seed: 11, seated: true });
    for (const m of crowd.meshes) { m.computeBoundingSphere(); m.frustumCulled = true; }
    stand.add(crowd.root);
    updaters.push((t, dt) => crowd.update(dt));
    // 칸마다: 관중석에서 멀면(사람이 몇 픽셀) 관중을 숨기고, 화면이 3~4칸이면 절반 남짓만 그립니다.
    const full = crowd.meshes.map((m) => m.count);
    const standC = new THREE.Vector3(sp.x, 3, sp.z);
    viewers.push((camPos, low) => {
      const far = camPos.distanceToSquared(standC) > CROWD_FAR * CROWD_FAR;
      crowd.root.visible = !far;
      crowd.meshes.forEach((m, i) => { m.count = low ? Math.ceil(full[i] * 0.55) : full[i]; });
    });
    grp.add(stand);
  }

  // ----- 깃발 든 진행 요원 둘(출발선 옆 벽 뒤 단상): 키트 사람(mid), 깃발은 관 + 흔들리는 천 -----
  {
    const flagTex = canvasTex(64, 64, (g, w, h) => {
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
        g.fillStyle = (x + y) % 2 ? '#111' : '#f4f4f0';
        g.fillRect((x * w) / 8, (y * h) / 8, w / 8, h / 8);
      }
    }, { nearest: true });
    const clothMat = new THREE.MeshStandardMaterial({ map: flagTex, side: THREE.DoubleSide, roughness: 0.8 });
    const platMat = concreteMat;
    const spots = [{ s: -7, d: -(WALL_D + 1.3), seed: 3, top: '#f28c28' }, { s: 9, d: WALL_D + 1.3, seed: 8, top: '#f28c28' }];
    for (const sp of spots) {
      const p = track.at(sp.s);
      const root = new THREE.Group();
      root.position.set(p.x - Math.sin(p.th) * sp.d, 0, p.z + Math.cos(p.th) * sp.d);
      // 도로 쪽을 보게(사람 앞 +Z)
      const toRoad = Math.sign(sp.d);
      root.rotation.y = Math.atan2(Math.sin(p.th) * toRoad, -Math.cos(p.th) * toRoad);
      const plat = new THREE.Mesh(prep(rbox(1.3, 0.9, 1.3, 0.05).translate(0, 0.45, 0), '#a9a59d'), platMat);
      root.add(plat);
      const h = makeHuman({
        tier: 'mid',
        seed: sp.seed,
        build: { age: 'adult', height: 1.76 },
        outfit: { top: { type: 'jacket', color: sp.top }, bottom: { type: 'trousers', color: '#2c3441' }, shoes: 'boots', headwear: { type: 'cap', color: '#f4f4f0' }, gloves: false, accent: '#f4f4f0' },
        face: { expression: 'focused' },
        hair: { style: 'short' }
      });
      h.root.position.y = 0.9;
      h.pose('wave', 0);
      root.add(h.root);
      // 깃발: 오른손에 쥔 막대 + 천
      const flag = new THREE.Group();
      const pole = new THREE.Mesh(prep(new THREE.CylinderGeometry(0.014, 0.014, 0.9, 8).translate(0, 0.3, 0), '#2b2d31'), metalMat);
      flag.add(pole);
      const cloth = new THREE.PlaneGeometry(0.62, 0.42, 8, 4);
      cloth.translate(0.31, 0.52, 0);
      const base = cloth.attributes.position.array.slice();
      const clothMesh = new THREE.Mesh(cloth, clothMat);
      flag.add(clothMesh);
      h.socket('hand.R').add(flag);
      h.hand('R', 'grip');
      grp.add(root);
      updaters.push((t, dt) => {
        h.update(dt);
        const a = cloth.attributes.position;
        for (let i = 0; i < a.count; i++) {
          const x = base[i * 3], y = base[i * 3 + 1];
          const k = x / 0.62;
          a.setZ(i, Math.sin(t * 9 - x * 9 + y * 2) * 0.07 * k);
          a.setY(i, y - k * k * 0.05);
        }
        a.needsUpdate = true;
        cloth.computeVertexNormals();
      });
    }
  }

  // ----- 나무: 침엽수·활엽수 두 종, 구역(부채꼴)마다 인스턴스로 나눠 화면 밖 구역은 건너뜁니다 -----
  {
    const pine = pineGeo(r);
    const broad = broadGeo(r);
    const treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 });
    const SECT = 10;
    const buckets = [...Array(SECT * 2)].map(() => []);
    const near = {};
    let placed = 0, tries = 0;
    while (placed < 560 && tries < 30000) {
      tries++;
      const x = -420 + r() * 820;
      const z = -290 + r() * 620;
      const loc = track.locate(x, z, null, near);
      if (Math.abs(loc.d) < WALL_D + 9) continue;
      if (Math.hypot(x - loc.cx, z - loc.cz) < WALL_D + 9) continue;
      // 관중석 뒤는 비웁니다
      const s = 0.8 + r() * 0.9;
      const kind = r() < 0.62 ? 0 : 1;
      const sec = Math.floor(((Math.atan2(z + 15, x + 10) + Math.PI) / TAU) * SECT) % SECT;
      buckets[kind * SECT + sec].push({ x, z, s, yaw: r() * TAU, c: r() });
      placed++;
    }
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pp = new THREE.Vector3(), col = new THREE.Color();
    buckets.forEach((list, bi) => {
      if (!list.length) return;
      const kind = bi < SECT ? 0 : 1;
      const im = new THREE.InstancedMesh(kind ? broad : pine, treeMat, list.length);
      list.forEach((t, i) => {
        q.setFromAxisAngle(_up, t.yaw);
        sc.set(t.s * (0.9 + t.c * 0.2), t.s, t.s * (0.9 + t.c * 0.2));
        pp.set(t.x, 0, t.z);
        im.setMatrixAt(i, m4.compose(pp, q, sc));
        if (kind) col.setHSL(0.22 + t.c * 0.1, 0.45 + t.c * 0.15, 0.3 + t.c * 0.08);
        else col.setHSL(0.3 + t.c * 0.07, 0.42 + t.c * 0.15, 0.24 + t.c * 0.07);
        im.setColorAt(i, col);
      });
      im.computeBoundingSphere();
      grp.add(im);
    });
  }

  // ----- 멀리 산: 하나로 합친 울퉁불퉁한 봉우리, 아래는 노을 안개색, 위는 빛 받은 바위 -----
  {
    const list = [];
    // 봉우리 하나 = 크고 작은 원뿔 2~3개를 겹치고 능선·골짜기 무늬로 깎은 것
    const peak = (cx, cz, rad, h, ph) => {
      const cone = new THREE.ConeGeometry(rad, h, 22, 8);
      const p = cone.attributes.position;
      for (let k = 0; k < p.count; k++) {
        const x = p.getX(k), y = p.getY(k), z = p.getZ(k);
        const t = (y + h / 2) / h; // 0 바닥 → 1 꼭대기
        const ang = Math.atan2(z, x);
        const ridge = Math.abs(Math.sin(ang * 4 + ph)) * 0.28 + Math.abs(Math.sin(ang * 9 + ph * 1.7)) * 0.12;
        const n = 1 + (ridge - 0.2) * (1 - t * 0.5) + 0.06 * Math.sin(y * 0.08 + ph);
        // 위쪽은 오목하게(뾰족한 원뿔 대신 산다운 어깨)
        const prof = t < 1 ? Math.pow(1 - t, 0.85) / Math.max(1e-3, 1 - t) : 1;
        p.setXYZ(k, x * n * prof, y + Math.sin(ang * 6 + ph) * h * 0.03 * t * (1 - t) * 4, z * n * prof);
      }
      cone.computeVertexNormals();
      cone.rotateY(ph);
      cone.translate(cx, h / 2 - 4, cz);
      return cone;
    };
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * TAU + (r() - 0.5) * 0.2;
      const R = 800 + r() * 180;
      const cx = Math.cos(a) * R - 10, cz = Math.sin(a) * R - 15;
      const h = 100 + r() * 150;
      const base = new THREE.Color().setHSL(0.7 + (r() - 0.5) * 0.06, 0.22, 0.34 + r() * 0.08);
      const top = new THREE.Color().setHSL(0.06, 0.38, 0.64);
      const subs = [[0, 0, 1, 1], [(r() - 0.5) * 160, (r() - 0.5) * 160, 0.7, 0.62 + r() * 0.2], [(r() - 0.5) * 200, (r() - 0.5) * 200, 0.55, 0.45 + r() * 0.2]];
      for (const [dx, dz, rs, hs] of subs) {
        const hh = h * hs;
        const g = prep(peak(cx + dx, cz + dz, (130 + r() * 90) * rs, hh, r() * 10), '#ffffff');
        const cc = g.attributes.color, pz = g.attributes.position, nn = g.attributes.normal;
        for (let k = 0; k < cc.count; k++) {
          const t = THREE.MathUtils.clamp(pz.getY(k) / h, 0, 1);
          const c = base.clone().lerp(top, Math.pow(t, 1.4) * 0.7);
          // 가파른 면은 바위색으로 조금 어둡게, 높은 곳은 눈
          const steep = 1 - Math.abs(nn.getY(k));
          c.multiplyScalar(1 - steep * 0.18);
          if (t > 0.8 && h > 180) c.lerp(new THREE.Color('#f3e6e0'), THREE.MathUtils.smoothstep(t, 0.8, 0.9) * (1 - steep * 0.6));
          cc.setXYZ(k, c.r, c.g, c.b);
        }
        list.push(g);
      }
    }
    grp.add(new THREE.Mesh(merge(list), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })));
  }

  return {
    group: grp,
    update(t, dt = 1 / 60) {
      padTex.offset.y = -((t * 1.4) % 1);
      for (const f of updaters) f(t, dt);
    },
    // 칸마다 그리기 직전: camPos(월드), low = 화면이 3~4칸이라 가볍게
    view(camPos, low) {
      for (const f of viewers) f(camPos, low);
    }
  };
}
