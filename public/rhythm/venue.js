// 리듬 스텝 큰 화면: 무대 소품(무대 단, 계단, 바닥 모니터 스피커, 서브우퍼 탑, 트러스와 기둥 타워, 무빙 라이트 몸체, LED 벽 틀, LED 기둥 틀, 바닥 그림자).
// 움직이지 않는 것은 재질별로 하나로 합치고, 되풀이되는 것은 InstancedMesh 로 그립니다.
// 무빙 라이트는 몸체·요크·헤드·렌즈를 각각 InstancedMesh 하나로 그리고, stage.js 의 pan/tilt 그룹 행렬을 매 프레임 따라갑니다.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const V1 = new THREE.Vector3();
const S1 = new THREE.Vector3();

// 기하 하나를 (자리·회전·크기, 꼭짓점 색)으로 정리합니다. 합칠 수 있게 index 를 풀고 position·normal·uv·color 만 남깁니다.
function part(geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  let g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  g.applyMatrix4(M.compose(V1.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), S1.set(sx, sy, sz)));
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.groups = [];
  return g;
}
const merge = (list) => mergeGeometries(list, false);

// 꼭짓점 색에 조금씩 얼룩(같은 면 안에서 색이 고르지 않게)
function mottle(geo, amt, scale, seed = 1) {
  const p = geo.attributes.position, c = geo.attributes.color;
  for (let i = 0; i < p.count; i++) {
    const n = Math.sin(p.getX(i) * scale + seed) * Math.sin(p.getY(i) * scale * 1.3 + seed * 2.1) * Math.sin(p.getZ(i) * scale * 0.9 + seed * 0.7);
    const k = 1 + n * amt;
    c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k);
  }
  return geo;
}

function canvasTex(w, h, draw, srgb = true) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(cv);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function prng(seed) { let a = seed; return () => { a = (a * 16807) % 2147483647; return a / 2147483647; }; }

// ---------- 텍스처 ----------
function noiseRough(base, amt, seed) {
  return canvasTex(128, 128, (g, w, h) => {
    const r = prng(seed);
    const img = g.createImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      const v = Math.max(0, Math.min(255, (base + (r() - 0.5) * amt) * 255));
      img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
      img.data[i * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    // 긁힌 자국 몇 줄
    g.strokeStyle = `rgba(${Math.round((base + amt) * 255)},${Math.round((base + amt) * 255)},${Math.round((base + amt) * 255)},0.5)`;
    for (let k = 0; k < 14; k++) { g.beginPath(); const x = r() * w, y = r() * h; g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 40, y + (r() - 0.5) * 8); g.stroke(); }
  }, false);
}

// 무대 바닥 판: 2m x 1m 무대 판(스틸 덱) 이음매, 판마다 다른 색조, 긁힘, 형광 표시 테이프
function deckTop() {
  const PX = 30; // 1m 당 픽셀
  const W = 34, D = 7;
  const map = canvasTex(W * PX, D * PX, (g, w, h) => {
    const r = prng(5);
    g.fillStyle = '#16171c';
    g.fillRect(0, 0, w, h);
    for (let x = 0; x < W; x += 2) for (let y = 0; y < D; y += 1) {
      const v = 18 + Math.floor(r() * 9);
      g.fillStyle = `rgb(${v},${v + 1},${v + 5})`;
      g.fillRect(x * PX + 1, y * PX + 1, 2 * PX - 2, PX - 2);
      // 판 모서리 나사
      g.fillStyle = '#3a3d46';
      for (const [sx, sy] of [[4, 4], [2 * PX - 6, 4], [4, PX - 6], [2 * PX - 6, PX - 6]]) g.fillRect(x * PX + sx, y * PX + sy, 2, 2);
    }
    // 신발 자국·긁힘
    g.globalAlpha = 0.18;
    g.strokeStyle = '#7d808c';
    for (let k = 0; k < 220; k++) { g.beginPath(); const x = r() * w, y = r() * h; g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 26, y + (r() - 0.5) * 6); g.stroke(); }
    g.globalAlpha = 1;
    // 무대 표시 테이프(형광): 바닥 모니터 자리, 가운데 표시
    const tape = (x, y, col) => { g.fillStyle = col; g.fillRect((x + W / 2) * PX - 6, (y) * PX - 1, 12, 3); g.fillRect((x + W / 2) * PX - 1, (y) * PX - 6, 3, 12); };
    tape(0, 5.6, '#e8f06a');
    for (const x of [-9, -3, 3, 9]) tape(x, 6.3, '#ff5ab0');
    // 앞 가장자리 흰 경고선
    g.fillStyle = '#c9c9c2';
    g.fillRect(0, h - 5, w, 3);
  });
  const rough = canvasTex(W * PX / 2, D * PX / 2, (g, w, h) => {
    const r = prng(8);
    g.fillStyle = '#a0a0a0';
    g.fillRect(0, 0, w, h);
    for (let k = 0; k < 500; k++) { const v = 120 + Math.floor(r() * 110); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(r() * w, r() * h, 1 + r() * 6, 1 + r() * 3); }
    g.strokeStyle = '#e0e0e0';
    for (let x = 0; x < W; x += 2) { g.beginPath(); g.moveTo(x * PX / 2, 0); g.lineTo(x * PX / 2, h); g.stroke(); }
  }, false);
  return { map, rough };
}

// 앞 가림막(벨벳 주름)
function skirtTex() {
  const t = canvasTex(128, 64, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, 0);
    for (let i = 0; i <= 8; i++) gr.addColorStop(i / 8, i % 2 ? '#0c0c10' : '#25242c');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    const v = g.createLinearGradient(0, 0, 0, h);
    v.addColorStop(0, 'rgba(0,0,0,0.5)'); v.addColorStop(0.15, 'rgba(0,0,0,0)'); v.addColorStop(0.9, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.6)');
    g.fillStyle = v;
    g.fillRect(0, 0, w, h);
  });
  t.wrapS = THREE.RepeatWrapping;
  t.repeat.set(70, 1);
  return t;
}

// Two panels share one texture. The tall top cabinet has a horn above a
// single driver. The broader subwoofer has two drivers behind its grille.
function grilleTex() {
  return canvasTex(1024, 512, (g) => {
    function driver(x, y, r) {
      const cone = g.createRadialGradient(x, y, 0, x, y, r);
      for (const [t, c] of [[0, '#535865'], [.29, '#282b35'], [.36, '#10111b'],
        [.73, '#353a44'], [.81, '#161922'], [.88, '#555a65'], [.96, '#171924'], [1, '#707788']])
        cone.addColorStop(t, c);
      g.fillStyle = cone;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    for (const tall of [false, true]) {
      const h = tall ? 800 : 260;
      g.save();
      g.translate(tall ? 512 : 0, 0);
      g.scale(1, 512 / h);
      g.fillStyle = '#505867';
      g.fillRect(0, 0, 512, h);
      if (tall) {
        driver(256, 506, 214);
        const horn = g.createRadialGradient(256, 144, 28, 256, 144, 207);
        horn.addColorStop(0, '#08090c'); horn.addColorStop(1, '#333845');
        g.fillStyle = horn;
        g.beginPath(); g.roundRect(38, 33, 436, 215, 32); g.fill();
        g.strokeStyle = '#858996'; g.lineWidth = 4; g.stroke();
      } else {
        driver(133, 122, 108);
        driver(379, 122, 108);
      }
      g.fillStyle = 'rgba(5,6,9,.72)';
      for (let y = 7, row = 0; y < h - 4; y += 9, row++) for (let x = 7 + (row % 2) * 4.5; x < 508; x += 9) {
        g.beginPath(); g.arc(x, y, 3.3, 0, Math.PI * 2); g.fill();
      }
      g.strokeStyle = '#727986';
      g.lineWidth = 6;
      g.strokeRect(3, 3, 506, h - 6);
      g.fillStyle = '#121216'; g.fillRect(196, h - 39, 120, 30);
      g.fillStyle = '#d8dae0'; g.font = 'bold 17px Arial, sans-serif';
      g.textAlign = 'center'; g.fillText('RHYTHM·PA', 256, h - 18);
      g.restore();
    }
  });
}

// 바닥 모니터 뒤판(관객 쪽) 4칸 아틀라스: 손잡이 홈, 스피콘·XLR 단자판, 로고, 흰 테이프에 손글씨 "MON n".
// 칸마다 테이프 번호·위치가 달라 네 대가 똑같아 보이지 않습니다.
function wedgeRearTex() {
  return canvasTex(1024, 128, (g, w, h) => {
    const r = prng(23);
    for (let i = 0; i < 4; i++) {
      const ox = i * 256;
      // 바탕: 거친 검은 도장(얼룩)
      g.fillStyle = '#23242a';
      g.fillRect(ox, 0, 256, 128);
      for (let k = 0; k < 260; k++) { const v = 30 + Math.floor(r() * 22); g.fillStyle = `rgba(${v},${v},${v + 4},0.5)`; g.fillRect(ox + r() * 256, r() * 128, 1 + r() * 3, 1); }
      // 테두리 모서리 마모(밝은 선)
      g.strokeStyle = 'rgba(120,124,136,0.35)';
      g.lineWidth = 2;
      g.strokeRect(ox + 3, 3, 250, 122);
      // 손잡이 홈(왼쪽): 오목하게 보이도록 위는 어둡고 아래는 밝게
      const hx = ox + 22, hy = 26, hw = 64, hh = 26;
      const hg = g.createLinearGradient(0, hy, 0, hy + hh);
      hg.addColorStop(0, '#050506'); hg.addColorStop(0.7, '#101115'); hg.addColorStop(1, '#3a3c44');
      g.fillStyle = hg;
      g.beginPath(); g.roundRect(hx, hy, hw, hh, 12); g.fill();
      // 단자판(오른쪽): 은색 판, 나사 4개, 스피콘(둥근 + 홈) 하나와 XLR 하나
      const px = ox + 150, py = 18, pw = 88, ph = 58;
      const pg = g.createLinearGradient(px, py, px, py + ph);
      pg.addColorStop(0, '#9da2ac'); pg.addColorStop(1, '#5d616b');
      g.fillStyle = pg;
      g.beginPath(); g.roundRect(px, py, pw, ph, 4); g.fill();
      g.fillStyle = '#2b2d33';
      for (const [sx, sy] of [[5, 5], [pw - 8, 5], [5, ph - 8], [pw - 8, ph - 8]]) g.fillRect(px + sx, py + sy, 3, 3);
      const jack = (cx, cy, rad, notch) => {
        g.fillStyle = '#121317'; g.beginPath(); g.arc(cx, cy, rad, 0, Math.PI * 2); g.fill();
        g.strokeStyle = '#c9ccd4'; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, rad - 1, 0, Math.PI * 2); g.stroke();
        g.fillStyle = '#3c3f48'; g.beginPath(); g.arc(cx, cy, rad * 0.45, 0, Math.PI * 2); g.fill();
        if (notch) { g.fillStyle = '#121317'; g.fillRect(cx - 2, cy - rad - 3, 4, 5); }
      };
      jack(px + 24, py + 30, 15, true);
      jack(px + 64, py + 32, 10, false);
      g.fillStyle = '#1b1c20';
      g.font = 'bold 8px Arial, sans-serif';
      g.fillText('IN', px + 18, py + ph - 3);
      g.fillText('LINK', px + 55, py + ph - 3);
      // 로고
      g.fillStyle = '#c8cbd3';
      g.font = 'bold 15px Arial, sans-serif';
      g.textBaseline = 'middle';
      g.fillText('RHYTHM·PA', ox + 22, 74);
      g.fillStyle = '#7d818c';
      g.font = '9px Arial, sans-serif';
      g.fillText('M12 STAGE MONITOR', ox + 22, 90);
      // 흰 테이프(조금 기울고, 칸마다 자리 다름)에 손글씨 번호
      g.save();
      g.translate(ox + 40 + r() * 50, 108);
      g.rotate((r() - 0.5) * 0.12);
      g.fillStyle = '#e4e1d6';
      g.fillRect(-30, -9, 60, 18);
      g.fillStyle = 'rgba(0,0,0,0.12)';
      g.fillRect(-30, 6, 60, 3);
      g.fillStyle = '#16161a';
      g.font = 'italic bold 13px "Comic Sans MS", "Marker Felt", cursive';
      g.textAlign = 'center';
      g.fillText('MON ' + (i + 1), 0, 1);
      g.restore();
      g.textAlign = 'left';
      g.textBaseline = 'alphabetic';
    }
  });
}

// 무빙 라이트 렌즈: 프레넬 고리와 가운데 밝은 점(색은 인스턴스 색으로 곱합니다)
function lensTex() {
  return canvasTex(128, 128, (g, w, h) => {
    const c = w / 2;
    const gr = g.createRadialGradient(c, c, 0, c, c, c);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.35, '#e8e8e8'); gr.addColorStop(0.9, '#9a9a9a'); gr.addColorStop(1, '#202020');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(0,0,0,0.35)';
    g.lineWidth = 1.5;
    for (let r = 10; r < c - 2; r += 7) { g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.stroke(); }
    g.strokeStyle = 'rgba(0,0,0,0.9)';
    g.lineWidth = 5;
    g.beginPath(); g.arc(c, c, c - 3, 0, Math.PI * 2); g.stroke();
  });
}

function blobTex() {
  return canvasTex(64, 64, (g) => {
    const gr = g.createRadialGradient(32, 32, 2, 32, 32, 31);
    gr.addColorStop(0, 'rgba(0,0,0,0.8)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
  });
}
function stripTex() {
  return canvasTex(4, 64, (g) => {
    const gr = g.createLinearGradient(0, 0, 0, 64);
    gr.addColorStop(0, 'rgba(0,0,0,0.85)'); gr.addColorStop(0.4, 'rgba(0,0,0,0.3)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 4, 64);
  });
}

// ---------- 무빙 라이트 기하 ----------
// base 그룹(트러스 아래 매단 몸체) / pan 그룹(요크) / tilt 그룹(헤드, -Y 로 비춤). 자리는 예전 상자 모형과 같습니다.
function headGeos() {
  const dark = '#2a2c34', darker = '#1b1c22', metal = '#8c929e', label = '#9aa3b6';
  const body = [];
  body.push(part(new RoundedBoxGeometry(0.62, 0.26, 0.5, 3, 0.05), dark, 0, 0.05, 0));
  // 옆 손잡이 홈·통풍구
  for (const sx of [-1, 1]) for (let k = 0; k < 4; k++) body.push(part(new THREE.BoxGeometry(0.006, 0.02, 0.3), darker, sx * 0.311, 0.0 + k * 0.035, 0));
  // 앞 표시창과 버튼
  body.push(part(new RoundedBoxGeometry(0.16, 0.07, 0.01, 1, 0.004), label, -0.1, 0.07, 0.25));
  for (let k = 0; k < 3; k++) body.push(part(new THREE.CylinderGeometry(0.008, 0.008, 0.01, 8), '#30333c', 0.04 + k * 0.03, 0.07, 0.252, Math.PI / 2));
  // 오메가 브래킷과 트러스 하프 커플러(아래 두 줄 파이프 높이 = +0.13)
  body.push(part(new RoundedBoxGeometry(0.08, 0.025, 0.78, 1, 0.008), metal, 0, 0.19, 0));
  for (const sz of [-0.32, 0.32]) {
    body.push(part(new THREE.TorusGeometry(0.058, 0.014, 6, 16, Math.PI * 1.3), metal, 0, 0.13, sz, 0, Math.PI / 2, -Math.PI * 0.15));
    body.push(part(new THREE.CylinderGeometry(0.012, 0.012, 0.09, 8), metal, 0.03, 0.17, sz));
  }
  // 안전 줄(고리)
  body.push(part(new THREE.TorusGeometry(0.05, 0.005, 5, 14), metal, 0.2, 0.2, 0.1, Math.PI / 2));

  const yoke = [];
  yoke.push(part(new THREE.CylinderGeometry(0.17, 0.17, 0.05, 28), darker, 0, 0.02, 0));
  yoke.push(part(new RoundedBoxGeometry(0.7, 0.06, 0.22, 2, 0.02), dark, 0, -0.025, 0));
  for (const sx of [-1, 1]) {
    yoke.push(part(new RoundedBoxGeometry(0.07, 0.48, 0.22, 2, 0.025), dark, sx * 0.33, -0.25, 0));
    // 틸트 축 베어링 덮개
    yoke.push(part(new THREE.CylinderGeometry(0.075, 0.075, 0.03, 24), '#2a2d36', sx * 0.37, -0.42, 0, 0, 0, Math.PI / 2));
    yoke.push(part(new THREE.CylinderGeometry(0.03, 0.03, 0.034, 12), metal, sx * 0.375, -0.42, 0, 0, 0, Math.PI / 2));
  }

  // 헤드: 둥근 뒤판, 냉각 핀, 앞 베젤(Lathe)
  const prof = [];
  prof.push(new THREE.Vector2(0.0, 0.29));
  for (let k = 1; k <= 6; k++) { const a = (k / 6) * Math.PI / 2; prof.push(new THREE.Vector2(Math.sin(a) * 0.19, 0.22 + Math.cos(a) * 0.07)); }
  prof.push(new THREE.Vector2(0.235, 0.18));
  for (let k = 0; k < 6; k++) { const y = 0.15 - k * 0.04; prof.push(new THREE.Vector2(0.245, y), new THREE.Vector2(0.245, y - 0.02), new THREE.Vector2(0.226, y - 0.022), new THREE.Vector2(0.226, y - 0.038)); }
  prof.push(new THREE.Vector2(0.236, -0.1), new THREE.Vector2(0.24, -0.3), new THREE.Vector2(0.255, -0.32), new THREE.Vector2(0.255, -0.345), new THREE.Vector2(0.24, -0.36), new THREE.Vector2(0.205, -0.352));
  const head = [];
  head.push(part(new THREE.LatheGeometry(prof.reverse(), 36), dark, 0, 0, 0));
  head.push(part(new THREE.TorusGeometry(0.247, 0.008, 6, 36), metal, 0, -0.33, 0, Math.PI / 2));
  for (const sx of [-1, 1]) head.push(part(new THREE.CylinderGeometry(0.05, 0.05, 0.1, 18), darker, sx * 0.27, 0, 0, 0, 0, Math.PI / 2));
  // 뒤 손잡이
  head.push(part(new THREE.TorusGeometry(0.07, 0.012, 6, 16, Math.PI), darker, 0, 0.28, 0, 0, 0, 0));
  return { body: mottle(merge(body), 0.08, 9, 1), yoke: mottle(merge(yoke), 0.08, 9, 2), head: mottle(merge(head), 0.08, 9, 3) };
}

export function createVenue(scene, opt) {
  const { trussY, trussZ, heads } = opt;
  const out = { meshes: [] };
  const add = (m) => { scene.add(m); out.meshes.push(m); return m; };

  // 공통 재질
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.35, roughnessMap: noiseRough(0.62, 0.35, 3) });
  const alu = new THREE.MeshStandardMaterial({ color: 0xb9bfca, roughness: 0.3, metalness: 0.95, roughnessMap: noiseRough(0.55, 0.4, 11) });

  // ---------------- 무대 단 ----------------
  const deckT = deckTop();
  const deckMat = new THREE.MeshStandardMaterial({ map: deckT.map, roughnessMap: deckT.rough, roughness: 0.62, metalness: 0.35 });
  const deckTopM = new THREE.Mesh(new THREE.PlaneGeometry(34, 7).rotateX(-Math.PI / 2), deckMat);
  deckTopM.position.set(0, 0.601, -6.2);
  add(deckTopM);
  const skirt = new THREE.Mesh(new THREE.PlaneGeometry(34, 0.56), new THREE.MeshStandardMaterial({ map: skirtTex(), roughness: 0.95, metalness: 0 }));
  skirt.position.set(0, 0.3, -2.66);
  add(skirt);

  // 정적인 칠한 것들을 모읍니다(한 번에 그림)
  const P = [];
  const blobs = [];
  // A pleated backcloth closes the sightline past the LED wall. Otherwise
  // the luminous floor beyond the set forms a bright rectangle at the wing.
  const cloth = new THREE.PlaneGeometry(68, 16, 680, 1);
  const verts = cloth.attributes.position;
  for (let i = 0; i < verts.count; i++) {
    const x = verts.getX(i);
    verts.setZ(i, .105 * Math.sin(x * 11) + .046 * Math.cos(x * 5.2));
  }
  cloth.computeVertexNormals();
  P.push(part(cloth, '#14141d', 0, 8, -10.35));
  // 무대 양쪽의 수직 조명탑. 조명과 트러스를 재질별로 묶어 그립니다.
  const tower = [], lampSets = [], brass = [];
  for (const side of [-1, 1]) {
    const LEDs = [], strobes = [];
    for (const [x, h, z] of [[10.65, 9.2, -5.1], [9.46, 6.49, -5.65]]) {
      const xx = x * side;
      P.push(part(new RoundedBoxGeometry(.96, .32, 1.06, 2, .06), '#26262b', xx, .761, z));
      blobs.push([xx, z, 1.67, 1.76, 0, .604]);
      P.push(part(new RoundedBoxGeometry(.73, .1, .61, 1, .023), '#30343e', xx, .79 + h, z));
      P.push(part(new THREE.BoxGeometry(.098, h - .18, .084), '#191922', xx - side * .315, .84 + h / 2, z + .315));
      for (const dx of [-.29, .29]) for (const dz of [-.21, .21])
        tower.push(part(new THREE.CylinderGeometry(.031, .031, h, 8), '#c4c8d4', xx+dx, .77+h/2, z+dz));
      for (let i=0; i < h-.45; i++) {
        tower.push(part(new THREE.CylinderGeometry(.016,.016,1.15,6), '#a7aaba', xx, 1.19+i, z+.19, 0,0, i%2 ? .525:-.525));
        tower.push(part(new THREE.CylinderGeometry(.021,.021,.59,6), '#a0a1ae', xx, .73+i, z+.19, 0,0, Math.PI/2));
        const y = 1.4+i;
        P.push(part(new THREE.BoxGeometry(.68, .12, .16), '#343748', xx, y, z + .244));
        P.push(part(new RoundedBoxGeometry(.48, .49, .32, 1, .04), '#171925', xx, y, z+.31));
        brass.push(part(new THREE.TorusGeometry(.194,.024,6,24), '#84888d', xx, y, z+.48));
        for (let b=0; b<7; b++) {
          const a = b*Math.PI/3;
          strobes.push(part(new THREE.SphereGeometry(.046,9,6), '#fff9ee', xx+(b ? .109*Math.cos(a) : 0), y+(b ? .109*Math.sin(a) : 0), z+.49, 0,0,0,1,1,.54));
        }
        LEDs.push(part(new THREE.BoxGeometry(.043, .86, .061), '#ffffff', xx-side*.315, y, z+.385));
      }
    }
    const strips = new THREE.MeshBasicMaterial(), lenses = new THREE.MeshBasicMaterial();
    add(new THREE.Mesh(merge(LEDs), strips));
    add(new THREE.Mesh(merge(strobes), lenses));
    lampSets.push({ strips, lenses });
  }
  add(new THREE.Mesh(merge([...tower, ...brass]), alu));
  out.wings = (left, right, time, beat, playing) => {
    lampSets.forEach(({ strips, lenses }, i) => {
      const tint = i ? right : left;
      strips.color.copy(tint).multiplyScalar(1.68 + .36*beat);
      lenses.color.copy(tint).lerp(white, .25).multiplyScalar((1.46 + .47*Math.cos(time*1.2+i*Math.PI) + beat*.55)*(1-.39*playing));
    });
  };
  const white = new THREE.Color(0xfff4e2);
  // 무대 단 몸체(둥근 모서리)와 옆면 가림막
  P.push(part(new RoundedBoxGeometry(34.04, 0.6, 7, 3, 0.03), '#1a1b21', 0, 0.3, -6.2));
  // 앞 모서리 LED 알루미늄 채널(빛줄 둘레 틀)
  for (const side of [-1, 1])
    P.push(part(new RoundedBoxGeometry(15.79, .05, .11, 2, .012), '#5d626e', side * 9.155, .6, -2.69));
  // 계단(가운데 앞): 디딤판 3개, 앞 끝 노란 미끄럼 방지 띠, 옆판
  for (let k = 0; k < 3; k++) {
    const z = -1.575 - k * .45;
    P.push(part(new RoundedBoxGeometry(2.4, .2 * (k + 1), .46, 2, .015), '#25262c', 0, .1 * (k + 1), z));
    P.push(part(new THREE.BoxGeometry(2.38, .012, .05), '#c9a531', 0, .2 * (k + 1) + .006, z + .19));
  }
  for (const sx of [-1, 1]) P.push(part(new RoundedBoxGeometry(.06, .66, 1.36, 2, .02), '#24262e', sx * 1.23, .33, -2.025));
  // 계단 손잡이(양쪽): 둥글게 꺾인 알루미늄 관 하나와 바닥 받침판, 가운데 무릎 높이 가로대
  const rails = [];
  {
    const bend = (a, b, c, k = 0.12) => {
      // a→b→c 꺾이는 곳을 반지름 k 정도로 둥글게
      const ab = new THREE.Vector3().subVectors(a, b).normalize().multiplyScalar(k).add(b);
      const cb = new THREE.Vector3().subVectors(c, b).normalize().multiplyScalar(k).add(b);
      return [ab, new THREE.QuadraticBezierCurve3(ab, b, cb), cb];
    };
    for (const sx of [-1, 1]) {
      const X = sx * 1.32;
      const p0 = new THREE.Vector3(X, .016, -1.42), p1 = new THREE.Vector3(X, .98, -1.42);
      const p2 = new THREE.Vector3(X, 1.58, -2.45), p3 = new THREE.Vector3(X, .016, -2.45);
      const [a1, c1, b1] = bend(p0, p1, p2);
      const [a2, c2, b2] = bend(p1, p2, p3);
      const path = new THREE.CurvePath();
      path.add(new THREE.LineCurve3(p0, a1)); path.add(c1); path.add(new THREE.LineCurve3(b1, a2)); path.add(c2); path.add(new THREE.LineCurve3(b2, p3));
      rails.push(new THREE.TubeGeometry(path, 120, 0.022, 12, false));
      // 무릎 가로대(기둥 사이 비스듬히)
      rails.push(new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(X, 0.5, -1.42), new THREE.Vector3(X, 1.1, -2.45)), 8, 0.016, 10, false));
      // 받침판과 기둥 끝 고리
      for (const [y, z] of [[0.008, -1.42], [0.008, -2.45]]) {
        rails.push(new THREE.CylinderGeometry(0.06, 0.065, 0.016, 20).translate(X, y, z));
        rails.push(new THREE.TorusGeometry(0.026, 0.006, 6, 16).rotateX(Math.PI / 2).translate(X, y + 0.06, z));
      }
    }
  }

  // ---------------- 바닥 모니터 스피커(웨지) ----------------
  const wedgeShape = new THREE.Shape();
  // (z, y) 옆모습: 관객 쪽(+z) 이 높고 공연자 쪽(-z) 이 낮은 쐐기
  wedgeShape.moveTo(-0.28, 0); wedgeShape.lineTo(0.28, 0); wedgeShape.lineTo(0.28, 0.36); wedgeShape.lineTo(0.12, 0.38); wedgeShape.lineTo(-0.28, 0.13); wedgeShape.lineTo(-0.28, 0);
  const wedgeGeo = new THREE.ExtrudeGeometry(wedgeShape, { depth: 0.68, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.018, bevelSegments: 2, curveSegments: 4 });
  wedgeGeo.translate(0, 0, -0.34);
  wedgeGeo.rotateY(-Math.PI / 2); // 모양의 x(=깊이)를 월드 z 로(높은 뒤판이 관객 쪽)
  const grilles = [];
  const rears = [];
  const cables = [];
  const wedgeSlope = Math.atan2(0.38 - 0.13, 0.12 + 0.28);
  for (const x of [-9, -3, 3, 9]) {
    P.push(part(wedgeGeo, '#26272d', x, 0.62, -3.45, 0, 0, 0));
    blobs.push([x, -3.45, 1.2, 1, 0, .604]);
    // 뒤판(관객 쪽)의 손잡이 홈·단자판·로고·테이프는 아틀라스 그림(wedgeRearTex)으로. 고무발 4개와 옆 손잡이 홈만 모형.
    for (const fx of [-0.3, 0.3]) for (const fz of [-0.22, 0.22]) P.push(part(new THREE.CylinderGeometry(0.03, 0.03, 0.02, 10), '#07070a', x + fx, 0.61, -3.45 + fz));
    for (const sx of [-1, 1]) P.push(part(new RoundedBoxGeometry(0.012, 0.05, 0.16, 1, 0.005), '#08080a', x + sx * 0.355, 0.62 + 0.2, -3.45 + 0.1));
    const rear = part(new THREE.PlaneGeometry(0.66, 0.33), '#ffffff', x, 0.62 + 0.18, -3.45 + 0.3005);
    const wi = rears.length, uv = rear.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setX(k, (wi + uv.getX(k)) / 4);
    rears.push(rear);
    // 모니터 뒤에서 무대 뒤(LED 벽 아래)로 가는 스피커 선: 바닥에 붙어 조금씩 굽이칩니다
    {
      // 단자(뒤판 오른쪽, 스피콘)에서 늘어져 바닥에 닿고, 모니터 오른쪽을 돌아 뒤로 갑니다
      const cz = -3.45 + 0.3, side = x < 0 ? -1 : 1;
      const pts = [
        new THREE.Vector3(x + 0.12, 0.84, cz + 0.008),
        new THREE.Vector3(x + 0.125, 0.8, cz + 0.05),
        new THREE.Vector3(x + 0.16, 0.66, cz + 0.13),
        new THREE.Vector3(x + 0.3, 0.613, cz + 0.17),
        new THREE.Vector3(x + 0.5, 0.613, cz + 0.02),
        new THREE.Vector3(x + 0.55, 0.613, cz - 0.7),
        new THREE.Vector3(x + 0.5 + 0.25 * side, 0.613, cz - 2.0),
        new THREE.Vector3(x + 0.75 + 0.1 * side, 0.613, cz - 3.4),
        new THREE.Vector3(x + 0.6 + 0.3 * side, 0.613, cz - 4.6),
        new THREE.Vector3(x + 0.8 + 0.3 * side, 0.613, -8.95)
      ];
      cables.push(part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), 90, 0.011, 6, false), '#0b0b0d'));
      // 선을 붙인 검은 테이프 조각 두 개
      for (const t of [0.45, 0.75]) {
        const c = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
        const q = c.getPointAt(t), d = c.getTangentAt(t);
        P.push(part(new THREE.BoxGeometry(0.06, 0.004, 0.14), '#141417', q.x, 0.613 + 0.008, q.z, 0, Math.atan2(d.x, d.z), 0));
      }
    }
    // 경사면 그릴(공연자 쪽을 봄). 면의 법선 (0, 0.85, -0.53)
    const len = Math.hypot(0.4, 0.25);
    const gpl = part(new THREE.PlaneGeometry(0.62, len - 0.04), '#ffffff');
    gpl.rotateX(-(Math.PI / 2 + wedgeSlope));
    gpl.translate(x, 0.62 + 0.255 + 0.85 * 0.021, -3.45 - 0.08 - 0.53 * 0.021);
    grilles.push(gpl);
  }

  // ---------------- 서브우퍼 탑(무대 앞 양쪽) ----------------
  for (const sx of [-1, 1]) {
    const x = sx * 11.2, z = -1.55;
    const yaw = -sx * 0.18;
    const cab = (w, h, d, y, col) => {
      const parts = [];
      parts.push(part(new RoundedBoxGeometry(w, h, d, 3, 0.025), col, 0, y + h / 2, 0));
      // 금속 모서리 덮개 8개
      for (const cx of [-1, 1]) for (const cy of [0, 1]) for (const cz of [-1, 1]) parts.push(part(new RoundedBoxGeometry(.07, .07, .07, 1, .012), '#686b74', cx * (w / 2 - .022), y + .035 + cy * (h - .07), cz * (d / 2 - .022)));
      if (y > 0) for (const cx of [-1, 1]) for (const cz of [-1, 1])
        parts.push(part(new THREE.CylinderGeometry(.04, .04, .01, 8), '#0d0d14', cx * (w / 2 - .09), y - .005, cz * (d / 2 - .09)));
      // 옆 손잡이
      for (const cx of [-1, 1]) parts.push(part(new RoundedBoxGeometry(0.02, 0.07, 0.2, 1, 0.006), '#0a0a0c', cx * (w / 2 + 0.005), y + h * 0.62, 0));
      for (const g of parts) { g.rotateY(yaw); g.translate(x, 0, z); P.push(g); }
      const gr = part(new THREE.PlaneGeometry(w - 0.08, h - 0.08), '#ffffff', 0, y + h / 2, d / 2 + 0.003);
      gr.rotateY(yaw); gr.translate(x, 0, z);
      grilles.push(gr);
    };
    cab(1.15, 0.62, 0.8, 0, '#2a2b31');
    cab(1.15, 0.62, 0.8, 0.63, '#2a2b31');
    cab(0.62, 0.92, 0.52, 1.26, '#2d2e34');
  }

  // ---------------- LED 벽 틀(둥근 모서리, 볼트 줄) ----------------
  for (const [w, h, x, y] of [[37, 0.5, 0, 12.95], [37, 0.5, 0, 0.25], [0.5, 13, -18.2, 6.6], [0.5, 13, 18.2, 6.6]]) {
    P.push(part(new RoundedBoxGeometry(w, h, 0.6, 3, 0.06), '#1d1e25', x, y, -9.45));
    const n = Math.round(Math.max(w, h) / 1.2);
    for (let k = 0; k <= n; k++) {
      const t = k / n - 0.5;
      const bx = w > h ? x + t * (w - 0.6) : x, by = w > h ? y : y + t * (h - 0.6);
      P.push(part(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 10), '#5a5e69', bx, by, -9.14, Math.PI / 2));
    }
  }

  // ---------------- LED 기둥 틀(받침, 덮개, 모서리 레일) ----------------
  for (const x of [-21, -19.6, 19.6, 21]) {
    P.push(part(new RoundedBoxGeometry(0.7, 0.18, 0.7, 2, 0.03), '#1a1b21', x, 0.09, -7.5));
    P.push(part(new RoundedBoxGeometry(0.56, 0.12, 0.56, 2, 0.03), '#1a1b21', x, 11.06, -7.5));
    for (const cx of [-1, 1]) for (const cz of [-1, 1]) P.push(part(new RoundedBoxGeometry(0.05, 10.9, 0.05, 1, 0.012), '#3a3d46', x + cx * 0.215, 5.55, -7.5 + cz * 0.215));
  }

  const painted = add(new THREE.Mesh(mottle(merge(P), 0.06, 3.1, 7), paint));
  painted.name = 'venue-painted';
  const grilleMat = new THREE.MeshStandardMaterial({ map: grilleTex(), roughness: 0.55, metalness: 0.35 });
  for (const g of grilles) {
    g.computeBoundingBox();
    const size = g.boundingBox.getSize(V1);
    const panel = size.y > size.x ? 1 : 0;
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) + panel) / 2);
  }
  const grilleMesh = add(new THREE.Mesh(merge(grilles), grilleMat));
  grilleMesh.name = 'venue-grilles';
  const rearMesh = add(new THREE.Mesh(merge(rears), new THREE.MeshStandardMaterial({ map: wedgeRearTex(), roughness: 0.72, metalness: 0.2 })));
  rearMesh.name = 'venue-wedge-rear';
  const cableMesh = add(new THREE.Mesh(merge(cables), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0 })));
  cableMesh.name = 'venue-cables';
  const railMesh = add(new THREE.Mesh(merge(rails.map((g) => part(g, '#ffffff'))), alu));
  railMesh.name = 'venue-rails';

  // ---------------- 트러스(가로 + 양끝 기둥 타워) ----------------
  // 둥근 파이프(10각)는 InstancedMesh 하나, 이음 고리(스피곳)·받침판은 같은 알루미늄 재질의 다른 InstancedMesh.
  const rods = [];
  const span = 34, seg = 0.85, half = 0.32;
  const corners = [[-half, -half], [half, -half], [-half, half], [half, half]];
  for (const [cy, cz] of corners) rods.push({ a: new THREE.Vector3(-span / 2 - half, cy + trussY, cz + trussZ), b: new THREE.Vector3(span / 2 + half, cy + trussY, cz + trussZ), r: 0.045 });
  for (let x = -span / 2; x < span / 2 - 0.01; x += seg) {
    const x2 = x + seg;
    for (const [c1, c2] of [[0, 1], [2, 3], [0, 2], [1, 3]]) {
      const [y1, z1] = corners[c1], [y2, z2] = corners[c2];
      rods.push({ a: new THREE.Vector3(x, y1 + trussY, z1 + trussZ), b: new THREE.Vector3(x2, y2 + trussY, z2 + trussZ), r: 0.02 });
    }
    // 가로대(사다리)
    for (const [c1, c2] of [[0, 1], [2, 3], [0, 2], [1, 3]]) {
      const [y1, z1] = corners[c1], [y2, z2] = corners[c2];
      rods.push({ a: new THREE.Vector3(x, y1 + trussY, z1 + trussZ), b: new THREE.Vector3(x, y2 + trussY, z2 + trussZ), r: 0.016 });
    }
  }
  const towerX = span / 2 + half;
  const plates = [];
  for (const sx of [-1, 1]) {
    const tx = sx * towerX;
    for (const [cx, cz] of corners) rods.push({ a: new THREE.Vector3(tx + cx, .03, trussZ + cz), b: new THREE.Vector3(tx + cx, trussY + half, trussZ + cz), r: .045 });
    for (let y = 0.12; y < trussY - 0.4; y += seg) {
      const y2 = y + seg;
      for (const [c1, c2] of [[0, 1], [2, 3], [0, 2], [1, 3]]) {
        const [x1, z1] = corners[c1], [x2, z2] = corners[c2];
        rods.push({ a: new THREE.Vector3(tx + x1, y, trussZ + z1), b: new THREE.Vector3(tx + x2, y2, trussZ + z2), r: 0.02 });
      }
    }
    // 받침판, 위 모서리 블록
    plates.push({ p: [tx, 0.015, trussZ], s: [1.1, 0.03, 1.1] });
    plates.push({ p: [tx, trussY, trussZ], s: [0.74, 0.74, 0.74], dark: true });
  }
  // 3m 마다 이음 고리(각 줄 파이프)
  for (let x = -span / 2 + 3; x < span / 2; x += 3) for (const [cy, cz] of corners) rods.push({ a: new THREE.Vector3(x - 0.05, cy + trussY, cz + trussZ), b: new THREE.Vector3(x + 0.05, cy + trussY, cz + trussZ), r: 0.062 });
  for (const sx of [-1, 1]) for (let y = 3; y < trussY - 0.5; y += 3) for (const [cx, cz] of corners) rods.push({ a: new THREE.Vector3(sx * towerX + cx, y - 0.05, trussZ + cz), b: new THREE.Vector3(sx * towerX + cx, y + 0.05, trussZ + cz), r: 0.062 });

  const rodGeo = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true);
  const truss = add(new THREE.InstancedMesh(rodGeo, alu, rods.length));
  const yAxis = new THREE.Vector3(0, 1, 0);
  const d = new THREE.Vector3();
  rods.forEach((r, i) => {
    d.subVectors(r.b, r.a);
    V1.copy(r.a).add(r.b).multiplyScalar(0.5);
    Q.setFromUnitVectors(yAxis, d.clone().normalize());
    S1.set(r.r, d.length(), r.r);
    truss.setMatrixAt(i, M.compose(V1, Q, S1));
  });
  truss.name = 'truss';
  const plateGeo = new RoundedBoxGeometry(1, 1, 1, 2, 0.06);
  const plateM = add(new THREE.InstancedMesh(plateGeo, alu, plates.length));
  plates.forEach((p, i) => plateM.setMatrixAt(i, M.compose(V1.fromArray(p.p), Q.identity(), S1.fromArray(p.s))));

  // ---------------- 무빙 라이트(InstancedMesh 4개) ----------------
  const hg = headGeos();
  const N = heads.length;
  const bodyIM = add(new THREE.InstancedMesh(hg.body, paint, N));
  const yokeIM = add(new THREE.InstancedMesh(hg.yoke, paint, N));
  const headIM = add(new THREE.InstancedMesh(hg.head, paint, N));
  const lensGeo = new THREE.CircleGeometry(0.205, 32).rotateX(Math.PI / 2);
  lensGeo.translate(0, -0.352, 0);
  const lensIM = add(new THREE.InstancedMesh(lensGeo, new THREE.MeshBasicMaterial({ map: lensTex() }), N));
  for (let i = 0; i < N; i++) lensIM.setColorAt(i, new THREE.Color(1, 1, 1));
  for (const m of [bodyIM, yokeIM, headIM, lensIM]) m.frustumCulled = false;
  heads.forEach((h, i) => { h.base.updateWorldMatrix(true, false); bodyIM.setMatrixAt(i, h.base.matrixWorld); });

  // ---------------- 바닥 그림자 ----------------
  for (const sx of [-1, 1]) {
    blobs.push([sx * 11.2, -1.55, 2.0, 1.5, -sx * 0.18]);
    blobs.push([sx * towerX, trussZ, 1.6, 1.6, 0]);
  }
  blobs.push([0, -1.95, 3.0, 1.6, 0]);
  const blobIM = add(new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: blobTex(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }), blobs.length));
  blobs.forEach(([x, z, w, dd, yaw, y = .004], i) => blobIM.setMatrixAt(i, M.compose(V1.set(x, y, z), Q.setFromAxisAngle(yAxis, yaw), S1.set(w, 1, dd))));
  blobIM.renderOrder = -1;
  // 무대 단 앞 바닥에 지는 그늘 띠, 무대 위 LED 벽 아래 그늘 띠
  const stripMat = new THREE.MeshBasicMaterial({ map: stripTex(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
  const strips = merge([
    part(new THREE.PlaneGeometry(34, 1.1), '#ffffff', 0, 0.004, -2.1, -Math.PI / 2, 0, 0),
    part(new THREE.PlaneGeometry(36, 1.4), '#ffffff', 0, 0.606, -8.4, -Math.PI / 2, 0, 0)
  ]);
  const stripM = add(new THREE.Mesh(strips, stripMat));
  stripM.renderOrder = -1;

  function update() {
    for (let i = 0; i < N; i++) {
      const h = heads[i];
      h.pan.updateWorldMatrix(true, true);
      yokeIM.setMatrixAt(i, h.pan.matrixWorld);
      headIM.setMatrixAt(i, h.tilt.matrixWorld);
      lensIM.setMatrixAt(i, h.tilt.matrixWorld);
      lensIM.setColorAt(i, h.lensColor);
    }
    yokeIM.instanceMatrix.needsUpdate = true;
    headIM.instanceMatrix.needsUpdate = true;
    lensIM.instanceMatrix.needsUpdate = true;
    lensIM.instanceColor.needsUpdate = true;
  }
  out.update = update;
  return out;
}
