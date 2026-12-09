// 줄다리기 모델: 운동회 운동장(흙·분필선·학교·체육관·천막·나무·울타리·만국기 풍 깃발), 밧줄, 가운데 깃발·리본.
// 전부 코드로 만든 도형 + 캔버스 무늬입니다(외부 파일 없음). 사람(아이들·응원단장·관중)은 people.js 가 공통 키트로 만듭니다.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { t } from '/common/i18n.js';

const TAU = Math.PI * 2;
export const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
export const lerp = (a, b, t) => a + (b - a) * t;
// 모양이 매번 같도록 쓰는 가짜 난수(운동장 무늬·관중 배치)
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const mat = (color, rough = 0.7, metal = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
export const TEAM_COLOR = { blue: '#2f6fe4', white: '#fff3dc' };
export const TEAM_NAME = { blue: '청팀', white: '백팀' };

function canvasTex(w, h, draw, opts = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (opts.repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(opts.repeat[0], opts.repeat[1]);
  }
  return t;
}

// ===================== 바닥 · 분필선 =====================
export function makeGround() {
  const g = new THREE.Group();
  const R = seeded(11);
  const dirt = canvasTex(1024, 1024, (c, w, h) => {
    c.fillStyle = '#b8895a';
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 26000; i++) {
      const v = R();
      c.fillStyle = v < 0.5 ? `rgba(120,80,45,${0.05 + R() * 0.16})` : `rgba(235,200,150,${0.04 + R() * 0.14})`;
      const s = 1 + R() * 3.2;
      c.fillRect(R() * w, R() * h, s, s * (0.6 + R()));
    }
    // 고무래 자국(가로줄)
    for (let i = 0; i < 90; i++) {
      c.strokeStyle = `rgba(110,72,40,${0.05 + R() * 0.07})`;
      c.lineWidth = 1 + R() * 2;
      const y = R() * h;
      c.beginPath();
      c.moveTo(0, y);
      c.bezierCurveTo(w * 0.3, y + R() * 8 - 4, w * 0.6, y + R() * 8 - 4, w, y + R() * 6 - 3);
      c.stroke();
    }
    // 작은 돌멩이
    for (let i = 0; i < 160; i++) {
      c.fillStyle = `rgba(${150 + R() * 70},${130 + R() * 50},${100 + R() * 40},.55)`;
      c.beginPath();
      c.ellipse(R() * w, R() * h, 1.5 + R() * 2.5, 1 + R() * 1.6, R() * 3, 0, TAU);
      c.fill();
    }
  }, { repeat: [10, 4] });
  const field = new THREE.Mesh(new THREE.PlaneGeometry(90, 36), mat(0xffffff, 0.96, 0, { map: dirt, bumpMap: dirt, bumpScale: 1.1 }));
  field.rotation.x = -Math.PI / 2;
  field.position.set(0, 0, 6);
  field.receiveShadow = true;
  g.add(field);

  const grassTex = canvasTex(512, 512, (c, w, h) => {
    c.fillStyle = '#5b9440';
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 16000; i++) {
      c.fillStyle = R() < 0.5 ? `rgba(40,100,30,${0.08 + R() * 0.2})` : `rgba(160,210,90,${0.06 + R() * 0.16})`;
      c.fillRect(R() * w, R() * h, 1 + R() * 2, 2 + R() * 5);
    }
  }, { repeat: [24, 10] });
  const grass = new THREE.Mesh(new THREE.PlaneGeometry(260, 110), mat(0xffffff, 1, 0, { map: grassTex }));
  grass.rotation.x = -Math.PI / 2;
  grass.position.set(0, -0.012, -34);
  grass.receiveShadow = true;
  g.add(grass);
  // 흙 운동장과 잔디 사이의 풀 가장자리
  const edge = new THREE.Mesh(new THREE.PlaneGeometry(90, 1.6), mat(0x4d8236, 1));
  edge.rotation.x = -Math.PI / 2;
  edge.position.set(0, 0.004, -11.6);
  edge.receiveShadow = true;
  g.add(edge);
  return g;
}

// 분필 가루 무늬(거친 흰 선)
function chalkTexture() {
  const R = seeded(5);
  return canvasTex(512, 32, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) {
      c.fillStyle = `rgba(255,255,255,${0.35 + R() * 0.65})`;
      const y = h * (0.1 + R() * 0.8);
      c.fillRect(R() * w, y, 1 + R() * 5, 1 + R() * 2.4);
    }
    c.fillStyle = 'rgba(255,255,255,.9)';
    c.fillRect(0, h * 0.34, w, h * 0.32);
  });
}
export function makeChalk(lineX = 3.2) {
  const g = new THREE.Group();
  const tex = chalkTexture();
  tex.wrapS = THREE.RepeatWrapping;
  const mk = (w, d, tint = 0xffffff, rep = 1) => {
    const t = tex.clone();
    t.needsUpdate = true;
    t.wrapS = THREE.RepeatWrapping;
    t.repeat.set(rep, 1);
    return new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ map: t, color: tint, transparent: true, roughness: 1, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  };
  const place = (m, x, z, rot = 0) => {
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = rot;
    m.position.set(x, 0.01, z);
    m.receiveShadow = true;
    g.add(m);
    return m;
  };
  // 가운데 선과 두 팀 선(세로), 줄 양쪽의 긴 레인 선
  place(mk(6.4, 0.2, 0xffffff, 3), 0, 0, Math.PI / 2);
  for (const sx of [-1, 1]) place(mk(6.4, 0.2, 0xfff6c8, 3), sx * lineX, 0, Math.PI / 2);
  for (const z of [-3.2, 3.2]) place(mk(46, 0.18, 0xffffff, 14), 0, z);
  // 시작선(발 놓는 자리)
  for (const sx of [-1, 1]) {
    const m = mk(5, 0.14, 0xffffff, 2);
    place(m, sx * (lineX + 7.8), 0, Math.PI / 2);
  }
  return g;
}

// ===================== 하늘 =====================
export function makeSkyTexture() {
  return canvasTex(8, 512, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#2f78d2');
    g.addColorStop(0.45, '#6fb2ee');
    g.addColorStop(0.78, '#bfe2fb');
    g.addColorStop(1, '#eaf5ff');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  });
}
// 반사(환경 맵)용 작은 하늘 장면: 하늘색 반구 + 해 + 흙색 바닥
export function makeEnvScene() {
  const s = new THREE.Scene();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.MeshBasicMaterial({ map: makeSkyTexture(), side: THREE.BackSide }));
  sky.rotation.y = 0;
  s.add(sky);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(50, 32), new THREE.MeshBasicMaterial({ color: 0x9a7b55, side: THREE.DoubleSide }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -1;
  s.add(ground);
  const sun = new THREE.Mesh(new THREE.SphereGeometry(5, 16, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(14, 12, 9) }));
  sun.position.set(-18, 30, 20);
  s.add(sun);
  return s;
}
export function makeClouds() {
  const g = new THREE.Group();
  const tex = canvasTex(256, 128, (c, w, h) => {
    for (let i = 0; i < 9; i++) {
      const x = w * (0.2 + Math.random() * 0.6), y = h * (0.45 + Math.random() * 0.2), r = 22 + Math.random() * 28;
      const rg = c.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, 'rgba(255,255,255,.95)');
      rg.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = rg;
      c.fillRect(0, 0, w, h);
    }
  });
  const R = seeded(77);
  for (let i = 0; i < 9; i++) {
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0.85, depthWrite: false, fog: false }));
    m.scale.set(34 + R() * 20, 15 + R() * 8, 1);
    m.position.set(-90 + i * 24 + R() * 10, 32 + R() * 14, -95 - R() * 30);
    m.userData.v = 0.15 + R() * 0.25;
    g.add(m);
  }
  return g;
}

// ===================== 학교 · 체육관 · 천막 · 나무 =====================
// 학교 벽 무늬: 타일 줄눈, 창 아래 빗물 얼룩, 창(하늘 반사·안쪽 어둠·커튼·알루미늄 틀·미닫이 가운데 틀)
function facadeTexture(rows, cols, wall = '#eadfc6', frame = '#c9ced4', seed = 1) {
  const R = seeded(seed * 31 + 7);
  return canvasTex(2048, 384 * rows, (c, w, h) => {
    c.fillStyle = wall;
    c.fillRect(0, 0, w, h);
    // 타일 줄눈과 얼룩
    for (let y = 0; y < h; y += 22) { c.fillStyle = 'rgba(0,0,0,.045)'; c.fillRect(0, y, w, 2); }
    for (let y = 0; y < h; y += 22) for (let x = (y / 22) % 2 ? 0 : 22; x < w; x += 44) { c.fillStyle = 'rgba(0,0,0,.03)'; c.fillRect(x, y, 2, 22); }
    for (let i = 0; i < 600; i++) { c.fillStyle = `rgba(${R() < 0.5 ? '0,0,0' : '255,255,255'},${R() * 0.04})`; c.fillRect(R() * w, R() * h, 20 + R() * 80, 6 + R() * 30); }
    const cw = w / cols, rh = h / rows;
    const curtains = ['#f3e3a6', '#bcd7ef', '#f2c1c1', '#e8e8e2', '#cfe6c2'];
    for (let r = 0; r < rows; r++) {
      for (let k = 0; k < cols; k++) {
        const x = k * cw + cw * 0.14, y = r * rh + rh * 0.2, ww = cw * 0.72, hh = rh * 0.56;
        // 빗물 얼룩(창 아래)
        const st = c.createLinearGradient(0, y + hh, 0, y + hh + rh * 0.3);
        st.addColorStop(0, 'rgba(90,80,70,.16)');
        st.addColorStop(1, 'rgba(90,80,70,0)');
        c.fillStyle = st;
        c.fillRect(x + ww * 0.1, y + hh, ww * 0.8, rh * 0.3);
        // 창 안: 위는 하늘 반사, 아래는 교실 안쪽 그늘
        const gr = c.createLinearGradient(0, y, 0, y + hh);
        gr.addColorStop(0, '#b9dcf4');
        gr.addColorStop(0.45, '#7fa9cf');
        gr.addColorStop(1, '#2f4a66');
        c.fillStyle = gr;
        c.fillRect(x, y, ww, hh);
        // 커튼(반쯤 걷힘)
        if (R() < 0.55) {
          const cc = curtains[Math.floor(R() * curtains.length)];
          const cwid = ww * (0.12 + R() * 0.22);
          for (const side of R() < 0.5 ? [0] : [0, 1]) {
            const cx = side ? x + ww - cwid : x;
            c.fillStyle = cc;
            c.fillRect(cx, y, cwid, hh);
            for (let f = 0; f < cwid; f += 9) { c.fillStyle = 'rgba(0,0,0,.12)'; c.fillRect(cx + f, y, 3, hh); }
          }
        }
        // 형광등 줄
        c.fillStyle = 'rgba(255,255,240,.35)';
        c.fillRect(x + ww * 0.15, y + hh * 0.08, ww * 0.7, 3);
        // 유리 반사 사선
        c.fillStyle = 'rgba(255,255,255,.22)';
        c.beginPath();
        c.moveTo(x + 6, y + hh - 6);
        c.lineTo(x + ww * 0.42, y + 6);
        c.lineTo(x + ww * 0.55, y + 6);
        c.lineTo(x + 26, y + hh - 6);
        c.fill();
        // 알루미늄 틀
        c.strokeStyle = frame;
        c.lineWidth = 10;
        c.strokeRect(x, y, ww, hh);
        c.fillStyle = frame;
        c.fillRect(x + ww / 2 - 4, y, 8, hh);
        c.fillRect(x, y + hh * 0.62, ww, 7);
        c.fillStyle = 'rgba(0,0,0,.25)';
        c.fillRect(x + ww / 2 + 4, y, 2, hh);
      }
    }
  });
}
function bannerTexture(text, bg, fg, w = 1024, h = 160) {
  return canvasTex(w, h, (c) => {
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(255,255,255,.7)';
    c.lineWidth = 6;
    c.strokeRect(8, 8, w - 16, h - 16);
    c.fillStyle = fg;
    c.font = `800 ${Math.floor(h * 0.56)}px "Pretendard Variable", Pretendard, sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, w / 2, h / 2 + 4, w - 40); // 영어는 길어서 폭에 맞춰 줄임
  });
}
export function makeSchool() {
  const g = new THREE.Group();
  const trims = [];
  const TR = seeded(73);
  const wing = (w, h, d, x, rows, cols, seed) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [
      mat(0xe6dbc2, 0.9), mat(0xe6dbc2, 0.9), mat(0x6f7b8a, 0.8), mat(0x6f7b8a, 0.8),
      mat(0xffffff, 0.85, 0, { map: facadeTexture(rows, cols, '#eadfc6', '#c9ced4', seed) }), mat(0xe6dbc2, 0.9)
    ]);
    m.position.set(x, h / 2, 0);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
    // 처마(옥상 난간 갓돌)
    const eave = RBox(w + 0.8, 0.5, d + 0.8, 0.08);
    eave.translate(x, h + 0.2, 0);
    trims.push(paint(eave, '#5b6774', 0.04, TR));
    // 층 띠·밑동·창턱(앞면에서 튀어나온 콘크리트)
    const fz = d / 2;
    for (let r = 1; r < rows; r++) {
      const band = RBox(w + 0.1, 0.32, 0.26, 0.05);
      band.translate(x, (h * r) / rows, fz + 0.1);
      trims.push(paint(band, '#d8ccb2', 0.04, TR));
    }
    const base = RBox(w + 0.2, 0.7, 0.3, 0.05);
    base.translate(x, 0.35, fz + 0.1);
    trims.push(paint(base, '#8d8f8c', 0.06, TR));
    const cw = w / cols, rh = h / rows;
    for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
      const sill = RBox(cw * 0.78, 0.09, 0.26, 0.03, 1);
      sill.translate(x - w / 2 + k * cw + cw * 0.5, h - (r + 0.76) * rh - 0.04, fz + 0.1);
      trims.push(paint(sill, '#efe9dc', 0.05, TR));
    }
    // 세로 기둥 띠(세 칸마다)
    for (let k = 0; k <= cols; k += 3) {
      const pil = RBox(0.42, h - 0.7, 0.18, 0.05);
      pil.translate(x - w / 2 + k * cw, 0.7 + (h - 0.7) / 2, fz + 0.06);
      trims.push(paint(pil, '#e1d4b8', 0.03, TR));
    }
    return m;
  };
  wing(26, 11, 9, -17, 3, 9, 1);
  wing(26, 11, 9, 17, 3, 9, 2);
  // 가운데 현관 탑
  const towerTex = canvasTex(640, 1024, (c, w, h) => {
    c.fillStyle = '#efe5cd';
    c.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 16) { c.fillStyle = 'rgba(0,0,0,.04)'; c.fillRect(0, y, w, 2); }
    // 양옆 세로 창 줄(가운데는 시계·현수막 자리)
    for (const x0 of [40, w - 140]) {
      for (let r = 0; r < 6; r++) {
        const y = 330 + r * 72;
        if (y + 50 > h - 300) break;
        const gr = c.createLinearGradient(0, y, 0, y + 52);
        gr.addColorStop(0, '#b9dcf4');
        gr.addColorStop(1, '#35506d');
        c.fillStyle = gr;
        c.fillRect(x0, y, 100, 52);
        c.strokeStyle = '#c9ced4';
        c.lineWidth = 6;
        c.strokeRect(x0, y, 100, 52);
        c.fillStyle = '#c9ced4';
        c.fillRect(x0 + 48, y, 5, 52);
      }
    }
    // 학교 이름판
    c.fillStyle = '#2b3a55';
    c.fillRect(w * 0.18, 64, w * 0.64, 70);
    c.fillStyle = '#f3e7c4';
    c.font = '800 44px "Pretendard Variable", Pretendard, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(t('한빛초등학교'), w / 2, 100, w * 0.6);
  });
  const tower = new THREE.Mesh(new THREE.BoxGeometry(10, 16, 10), [
    mat(0xefe5cd, 0.9), mat(0xefe5cd, 0.9), mat(0x6f7b8a, 0.8), mat(0x6f7b8a, 0.8), mat(0xffffff, 0.88, 0, { map: towerTex }), mat(0xefe5cd, 0.9)
  ]);
  tower.position.set(0, 8, 1.6);
  tower.castShadow = true;
  tower.receiveShadow = true;
  g.add(tower);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(8, 3.4, 4, 3), new THREE.MeshPhysicalMaterial({ color: 0x3d6a9c, roughness: 0.45, clearcoat: 0.4 }));
  roof.rotation.y = Math.PI / 4;
  roof.position.set(0, 17.7, 1.6);
  roof.castShadow = true;
  g.add(roof);
  // 현관: 유리 미닫이문(틀·손잡이), 차양, 기둥(밑동·머리 띠), 계단
  const door = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 4.2), new THREE.MeshStandardMaterial({
    map: canvasTex(540, 420, (c, w, h) => {
      const gr = c.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, '#9cc3e0'); gr.addColorStop(0.5, '#4d6f8f'); gr.addColorStop(1, '#22344a');
      c.fillStyle = gr; c.fillRect(0, 0, w, h);
      c.strokeStyle = '#b7bec6'; c.lineWidth = 14; c.strokeRect(7, 7, w - 14, h - 14);
      for (const x of [w * 0.25, w * 0.5, w * 0.75]) { c.fillStyle = '#b7bec6'; c.fillRect(x - 5, 0, 10, h); }
      c.fillRect(0, h * 0.28, w, 8);
      c.fillStyle = '#e8ecf0'; for (const x of [w * 0.5 - 22, w * 0.5 + 14]) c.fillRect(x, h * 0.5, 8, 60);
      c.fillStyle = 'rgba(255,255,255,.18)'; c.beginPath(); c.moveTo(30, h - 20); c.lineTo(w * 0.3, 20); c.lineTo(w * 0.38, 20); c.lineTo(60, h - 20); c.fill();
    }), roughness: 0.25, metalness: 0.1
  }));
  door.position.set(0, 2.1, 6.62);
  g.add(door);
  {
    const porch = RBox(7.4, 0.5, 2.4, 0.08);
    porch.translate(0, 4.5, 7.4);
    trims.push(paint(porch, '#6f7b8a', 0.03, TR));
    const step = RBox(7.6, 0.18, 1.2, 0.05);
    step.translate(0, 0.09, 7.6);
    trims.push(paint(step, '#a3a39d', 0.04, TR));
    const step2 = RBox(7.0, 0.18, 0.8, 0.05);
    step2.translate(0, 0.27, 7.3);
    trims.push(paint(step2, '#b0b0aa', 0.04, TR));
    for (const sx of [-3.3, 3.3]) {
      const p = new THREE.CylinderGeometry(0.22, 0.24, 4.25, 20);
      p.translate(sx, 0.36 + 2.125, 8.4);
      trims.push(paint(p, '#f2ebdc', 0.02, TR));
      for (const [y, r] of [[0.46, 0.32], [4.5, 0.3]]) {
        const ring = RBox(r * 2, 0.22, r * 2, 0.05);
        ring.translate(sx, y, 8.4);
        trims.push(paint(ring, '#e2d8c3', 0.03, TR));
      }
    }
    // 탑 모서리 띠
    const tcap = RBox(10.6, 0.5, 10.6, 0.1);
    tcap.translate(0, 16.1, 1.6);
    trims.push(paint(tcap, '#5b6774', 0.03, TR));
  }
  // 시계
  const clock = new THREE.Mesh(new THREE.CircleGeometry(1.5, 32), new THREE.MeshStandardMaterial({
    map: canvasTex(128, 128, (c) => {
      c.fillStyle = '#fffdf4'; c.beginPath(); c.arc(64, 64, 62, 0, TAU); c.fill();
      c.strokeStyle = '#2b3442'; c.lineWidth = 5; c.stroke();
      for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; c.beginPath(); c.moveTo(64 + Math.sin(a) * 50, 64 - Math.cos(a) * 50); c.lineTo(64 + Math.sin(a) * 58, 64 - Math.cos(a) * 58); c.stroke(); }
      c.lineWidth = 6; c.beginPath(); c.moveTo(64, 64); c.lineTo(64, 24); c.stroke();
      c.lineWidth = 4; c.beginPath(); c.moveTo(64, 64); c.lineTo(92, 78); c.stroke();
    }), roughness: 0.4
  }));
  clock.position.set(0, 13.2, 6.65);
  g.add(clock);
  // 현수막
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(15, 2.3), new THREE.MeshStandardMaterial({ map: bannerTexture(t('가을 대운동회 · 청백 대항전'), '#1f4fa8', '#fff6dc', 1536, 236), roughness: 0.9 }));
  banner.position.set(0, 9.2, 6.75);
  g.add(banner);
  // 국기 게양대(기둥만, 천은 추상 무늬)
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 15, 16), mat(0xdedede, 0.3, 0.7));
  pole.position.set(-8.5, 7.5, 9);
  pole.castShadow = true;
  g.add(pole);
  const cloth = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.5), new THREE.MeshStandardMaterial({
    map: canvasTex(64, 40, (c) => { c.fillStyle = '#ffffff'; c.fillRect(0, 0, 64, 40); c.fillStyle = '#e0332c'; c.fillRect(0, 0, 64, 13); c.fillStyle = '#2f6fe4'; c.fillRect(0, 27, 64, 13); }),
    side: THREE.DoubleSide, roughness: 0.9
  }));
  cloth.position.set(-7.2, 13.6, 9);
  cloth.userData.flutter = true;
  g.add(cloth);
  g.userData.cloth = cloth;
  // 튀어나온 띠·창턱·기둥·계단: 합쳐 그리기 1번
  const trimMesh = new THREE.Mesh(mergeAll(trims), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
  trimMesh.castShadow = true;
  trimMesh.receiveShadow = true;
  g.add(trimMesh);
  return g;
}
// 체육관: 벽(가로 판·높은 창 띠·옆문), 둥근 금속 지붕(골 이음·양끝 박공벽·물받이), 앞 야외 무대(나무 단·주름 막·술 달린 휘장·간판)
function pleatGeo(len, height, folds, depth, seg = 6) {
  const g = new THREE.PlaneGeometry(len, height, folds * seg, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(((p.getX(i) / len) * folds + 0.25) * TAU) * depth);
  g.computeVertexNormals();
  return g;
}
export function makeGym() {
  const g = new THREE.Group();
  const R = seeded(88);
  const wallTex = canvasTex(1024, 448, (c, w, h) => {
    c.fillStyle = '#d9d2c0';
    c.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 16) { c.fillStyle = 'rgba(0,0,0,.06)'; c.fillRect(0, y, w, 2); c.fillStyle = 'rgba(255,255,255,.08)'; c.fillRect(0, y + 2, w, 2); }
    // 높은 창 띠
    for (let k = 0; k < 10; k++) {
      const x = 24 + k * 100, y = 40;
      const gr = c.createLinearGradient(0, y, 0, y + 70);
      gr.addColorStop(0, '#b9dcf4'); gr.addColorStop(1, '#3d5a78');
      c.fillStyle = gr; c.fillRect(x, y, 80, 70);
      c.strokeStyle = '#eef0f2'; c.lineWidth = 5; c.strokeRect(x, y, 80, 70);
      c.fillStyle = '#eef0f2'; c.fillRect(x + 38, y, 4, 70);
    }
    // 밑동 띠와 빗물 얼룩
    c.fillStyle = '#8d8f8c'; c.fillRect(0, h - 40, w, 40);
    for (let i = 0; i < 30; i++) { c.fillStyle = `rgba(90,80,70,${R() * 0.07})`; c.fillRect(R() * w, 120, 8 + R() * 30, 200 + R() * 80); }
  });
  const body = new THREE.Mesh(new THREE.BoxGeometry(16, 7, 11), [
    mat(0xd9d2c0, 0.85), mat(0xd9d2c0, 0.85), mat(0xd9d2c0, 0.85), mat(0xd9d2c0, 0.85), mat(0xffffff, 0.85, 0, { map: wallTex }), mat(0xffffff, 0.85, 0, { map: wallTex })
  ]);
  body.position.y = 3.5;
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);
  // 지붕: 골이 진 금속판 무늬
  const seam = canvasTex(512, 64, (c, w, h) => {
    c.fillStyle = '#8e9ca9'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 48; i++) { const x = (i * w) / 48; c.fillStyle = 'rgba(255,255,255,.22)'; c.fillRect(x, 0, 2, h); c.fillStyle = 'rgba(0,0,0,.2)'; c.fillRect(x + 3, 0, 2, h); }
  });
  const arch = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 5.6, 16, 48, 1, true, 0, Math.PI), new THREE.MeshStandardMaterial({ map: seam, roughness: 0.38, metalness: 0.6, side: THREE.DoubleSide }));
  arch.rotation.z = Math.PI / 2;
  arch.rotation.x = Math.PI / 2;
  arch.position.set(0, 7, 0);
  arch.scale.set(1, 1, 0.5);
  arch.castShadow = true;
  g.add(arch);
  const parts = [];
  // 박공(양끝 반원 벽)
  for (const sx of [-8, 8]) {
    const cap = new THREE.CircleGeometry(5.5, 32, 0, Math.PI);
    cap.scale(1, 0.5, 1);
    cap.rotateY(sx > 0 ? Math.PI / 2 : -Math.PI / 2);
    cap.translate(sx * 0.995, 7, 0);
    parts.push(paint(cap, '#cfc7b3', 0.03, R));
  }
  // 물받이
  for (const sz of [-5.6, 5.6]) {
    const gut = new THREE.CylinderGeometry(0.09, 0.09, 16.3, 10);
    gut.rotateZ(Math.PI / 2);
    gut.translate(0, 7.02, sz);
    parts.push(paint(gut, '#7d8893', 0.03, R));
  }
  // 무대: 나무 단(모서리 둥글게) + 계단 + 옆벽 + 위 처마
  const stage = RBox(11, 1.1, 4, 0.06);
  stage.translate(0, 0.55, 7.6);
  parts.push(paint(stage, '#8a5b3a', 0.05, R));
  for (let i = 0; i < 3; i++) {
    const st = RBox(2.4, 0.36 * (i + 1), 0.4, 0.04);
    st.translate(0, 0.18 * (i + 1), 10.2 - i * 0.4);
    parts.push(paint(st, '#9b6a44', 0.05, R));
  }
  for (const sx of [-5.8, 5.8]) {
    const side = RBox(0.6, 6, 4.2, 0.08);
    side.translate(sx, 3, 7.5);
    parts.push(paint(side, '#cfc7b3', 0.03, R));
  }
  const lintel = RBox(12.2, 0.6, 4.4, 0.08);
  lintel.translate(0, 6.3, 7.5);
  parts.push(paint(lintel, '#bfb7a3', 0.03, R));
  const pm = new THREE.Mesh(mergeAll(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }));
  pm.castShadow = true;
  pm.receiveShadow = true;
  g.add(pm);
  // 주름 휘장(빨강) + 위 짧은 휘장(금술)
  const velvet = canvasTex(256, 256, (c, w, h) => {
    const gr = c.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#9a1d26'); gr.addColorStop(1, '#c42f38');
    c.fillStyle = gr; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 4000; i++) { c.fillStyle = `rgba(0,0,0,${Math.random() * 0.05})`; c.fillRect(Math.random() * w, Math.random() * h, 1, 3); }
  });
  const curtain = new THREE.Mesh(pleatGeo(11, 5.0, 26, 0.12), new THREE.MeshStandardMaterial({ map: velvet, roughness: 0.92 }));
  curtain.position.set(0, 3.6, 5.75);
  curtain.receiveShadow = true;
  g.add(curtain);
  const valG = pleatGeo(11.2, 0.7, 40, 0.06);
  const val = new THREE.Mesh(valG, new THREE.MeshStandardMaterial({ map: velvet, roughness: 0.9 }));
  val.position.set(0, 5.75, 5.9);
  g.add(val);
  const fringe = new THREE.Mesh(new THREE.BoxGeometry(11.2, 0.08, 0.05), new THREE.MeshStandardMaterial({ color: '#d9a93a', metalness: 0.7, roughness: 0.35 }));
  fringe.position.set(0, 5.4, 5.95);
  g.add(fringe);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(7, 0.9), new THREE.MeshStandardMaterial({ map: bannerTexture(t('체육관 무대'), '#f4e6bc', '#6b2a1a', 1024, 132), roughness: 0.9 }));
  sign.position.set(0, 6.3, 9.72);
  g.add(sign);
  return g;
}
// 본부석 천막: 처진 지붕 천(청백 줄무늬)·물결 가장자리·기둥 받침·흰 천 덮은 책상·접이 의자·점수판
export function makeTent() {
  const g = new THREE.Group();
  const R = seeded(19);
  const stripe = canvasTex(512, 128, (c, w, h) => {
    for (let i = 0; i < 8; i++) { c.fillStyle = i % 2 ? '#f7f5ef' : '#2f6fe4'; c.fillRect((i * w) / 8, 0, w / 8 + 1, h); }
    for (let y = 0; y < h; y += 3) { c.fillStyle = 'rgba(0,0,0,.03)'; c.fillRect(0, y, w, 1); }
  });
  stripe.wrapS = THREE.RepeatWrapping;
  const cloth = new THREE.MeshStandardMaterial({ map: stripe, roughness: 0.85, side: THREE.DoubleSide });
  // 지붕: 네모뿔, 면 가운데가 살짝 처짐
  const roofG = new THREE.ConeGeometry(2.9, 1.4, 4, 6, true);
  {
    const p = roofG.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const r = Math.hypot(x, z);
      const a = Math.atan2(z, x);
      const mid = Math.abs(Math.cos(2 * a)); // 모서리=1, 면 가운데=0
      p.setY(i, y - (1 - mid) * 0.08 * Math.sin(Math.PI * clamp(r / 2.9, 0, 1)));
    }
    roofG.computeVertexNormals();
  }
  const roof = new THREE.Mesh(roofG, cloth);
  roof.rotation.y = Math.PI / 4;
  roof.position.y = 3.35;
  roof.castShadow = true;
  g.add(roof);
  // 가장자리 물결 천(네 면)
  const W = 2.05 * 2;
  const vt = stripe.clone();
  vt.needsUpdate = true;
  vt.repeat.set(2, 1);
  const valM = new THREE.MeshStandardMaterial({ map: vt, roughness: 0.85, side: THREE.DoubleSide });
  const scallop = (() => {
    const shp = new THREE.Shape();
    shp.moveTo(-W / 2, 0);
    shp.lineTo(W / 2, 0);
    shp.lineTo(W / 2, -0.28);
    const n = 8;
    for (let i = n; i > 0; i--) {
      const x1 = -W / 2 + (i * W) / n, x0 = -W / 2 + ((i - 1) * W) / n;
      shp.quadraticCurveTo((x0 + x1) / 2, -0.5, x0, -0.28);
    }
    shp.closePath();
    const sg = new THREE.ShapeGeometry(shp, 6);
    const uv = sg.attributes.uv, p = sg.attributes.position;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + W / 2) / W, (p.getY(i) + 0.5) / 0.5);
    return sg;
  })();
  for (let k = 0; k < 4; k++) {
    const v = new THREE.Mesh(scallop, valM);
    const a = (k * Math.PI) / 2;
    v.position.set(Math.sin(a) * 2.05, 2.68, Math.cos(a) * 2.05);
    v.rotation.y = a;
    v.castShadow = true;
    g.add(v);
  }
  const parts = [];
  for (const [x, z] of [[-1.95, -1.95], [1.95, -1.95], [-1.95, 1.95], [1.95, 1.95]]) {
    const p = new THREE.CylinderGeometry(0.045, 0.05, 2.7, 14);
    p.translate(x, 1.35, z);
    parts.push(paint(p, '#d9dde2', 0.03, R));
    const foot = RBox(0.3, 0.03, 0.3, 0.01, 1);
    foot.translate(x, 0.015, z);
    parts.push(paint(foot, '#5c6168', 0.03, R));
    const joint = RBox(0.14, 0.14, 0.14, 0.03, 1);
    joint.translate(x, 2.68, z);
    parts.push(paint(joint, '#3b4048', 0.03, R));
  }
  // 책상(흰 천이 앞으로 늘어짐) + 접이 의자 셋
  const top = RBox(2.6, 0.05, 0.9, 0.015, 1);
  top.translate(0, 0.78, 0.2);
  parts.push(paint(top, '#f6f6f1', 0.02, R));
  const skirt = new THREE.PlaneGeometry(2.6, 0.74, 24, 1);
  {
    const p = skirt.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 14) * 0.012);
  }
  skirt.translate(0, 0.41, 0.66);
  parts.push(paint(skirt, '#f2f1ea', 0.03, R));
  for (const x of [-0.8, 0, 0.8]) {
    const seat = RBox(0.42, 0.04, 0.4, 0.012, 1);
    seat.translate(x, 0.45, -0.45);
    parts.push(paint(seat, '#2f6fe4', 0.05, R));
    const back = RBox(0.42, 0.3, 0.035, 0.012, 1);
    back.translate(x, 0.78, -0.66);
    parts.push(paint(back, '#2f6fe4', 0.05, R));
    for (const lx of [-0.18, 0.18]) for (const lz of [-0.28, -0.62]) {
      const l = new THREE.CylinderGeometry(0.012, 0.012, lz < -0.5 ? 0.95 : 0.45, 8);
      l.translate(x + lx, lz < -0.5 ? 0.475 : 0.225, lz);
      parts.push(paint(l, '#8d939a', 0.03, R));
    }
  }
  const pm = new THREE.Mesh(mergeAll(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.2 }));
  pm.castShadow = true;
  pm.receiveShadow = true;
  g.add(pm);
  // 점수판 틀
  const frame = new THREE.Mesh(RBox(1.92, 1.02, 0.06, 0.02), mat(0x3b4048, 0.4, 0.5));
  frame.position.set(0, 1.4, 0.85);
  frame.rotation.x = -0.22;
  frame.castShadow = true;
  g.add(frame);
  // 점수판(두 면, 글자는 setScore 로 바꿈)
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 256;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const board = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.9), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }));
  board.position.set(0, 1.4, 0.85);
  board.rotation.x = -0.22;
  board.translateZ(0.032);
  g.add(board);
  g.userData.setScore = (b, w) => {
    const c = cv.getContext('2d');
    c.fillStyle = '#fbf4de';
    c.fillRect(0, 0, 512, 256);
    c.fillStyle = '#2f6fe4';
    c.fillRect(0, 0, 256, 256);
    c.fillStyle = '#e0332c';
    c.fillRect(256, 0, 256, 40);
    c.fillStyle = '#fff';
    c.font = '800 40px "Pretendard Variable", Pretendard, sans-serif';
    c.textAlign = 'center';
    c.fillText(t('청'), 128, 40);
    c.fillStyle = '#fff';
    c.fillText(t('백'), 384, 34);
    c.fillStyle = '#fff';
    c.font = '400 150px Anton, Impact, sans-serif';
    c.fillText(String(b), 128, 200);
    c.fillStyle = '#c92a22';
    c.fillText(String(w), 384, 200);
    tex.needsUpdate = true;
  };
  g.userData.setScore(0, 0);
  return g;
}
// ---------- 합치기 도우미: 꼭짓점 색을 칠해 재질 하나로 묶습니다 ----------
function paint(geo, color, jitter = 0, R = Math.random, shade = null) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const n = g.attributes.position.count;
  const c = new THREE.Color(color);
  const arr = new Float32Array(n * 3);
  const p = g.attributes.position;
  for (let i = 0; i < n; i += 3) {
    const k = 1 + (R() - 0.5) * jitter;
    for (let j = 0; j < 3; j++) {
      const s = shade ? shade(p.getX(i + j), p.getY(i + j), p.getZ(i + j)) : 1;
      arr[(i + j) * 3] = c.r * k * s;
      arr[(i + j) * 3 + 1] = c.g * k * s;
      arr[(i + j) * 3 + 2] = c.b * k * s;
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}
const mergeAll = (list) => mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)), false);
const RBox = (w, h, d, r, s = 2) => new RoundedBoxGeometry(w, h, d, s, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4));
// 값 잡음(나무 덩어리를 울퉁불퉁하게)
function vnoise3(x, y, z) {
  return Math.sin(x * 1.7 + y * 3.1) * 0.5 + Math.sin(y * 2.3 - z * 1.9 + 1.3) * 0.3 + Math.sin(z * 2.9 + x * 1.1 + 2.1) * 0.2;
}

// ===================== 나무(모두 합쳐 줄기 1번 + 잎 1번 그리기) =====================
// 줄기: 휘어 올라가는 관 + 가지 서너 개(껍질 무늬). 잎: 울퉁불퉁한 속 덩어리 + 바깥에 잎 뭉치 카드 수백 장(잎 그림 알파).
function barkTexture() {
  const R = seeded(61);
  return canvasTex(128, 256, (c, w, h) => {
    c.fillStyle = '#6a4a30';
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 140; i++) {
      const x = R() * w;
      c.strokeStyle = R() < 0.5 ? `rgba(40,26,16,${0.25 + R() * 0.35})` : `rgba(150,120,90,${0.12 + R() * 0.2})`;
      c.lineWidth = 1 + R() * 3;
      c.beginPath();
      c.moveTo(x, 0);
      for (let y = 0; y <= h; y += 16) c.lineTo(x + Math.sin(y * 0.05 + i) * 3, y);
      c.stroke();
    }
  });
}
function leafTexture() {
  const R = seeded(62);
  return canvasTex(128, 128, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    for (let i = 0; i < 26; i++) {
      const a = R() * TAU;
      const d = R() * 40;
      const x = w / 2 + Math.cos(a) * d, y = h / 2 + Math.sin(a) * d;
      const L = 16 + R() * 12;
      c.save();
      c.translate(x, y);
      c.rotate(R() * TAU);
      const v = 0.75 + R() * 0.35;
      c.fillStyle = `rgb(${Math.floor(200 * v)},${Math.floor(235 * v)},${Math.floor(170 * v)})`;
      c.beginPath();
      c.moveTo(0, -L / 2);
      c.quadraticCurveTo(L * 0.42, 0, 0, L / 2);
      c.quadraticCurveTo(-L * 0.42, 0, 0, -L / 2);
      c.fill();
      c.strokeStyle = 'rgba(60,90,40,.45)';
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(0, -L / 2);
      c.lineTo(0, L / 2);
      c.stroke();
      c.restore();
    }
  });
}
// 관(굽은 줄기·가지): 점 목록을 따라 반지름 r0→r1
function branchGeo(pts, r0, r1, radial = 9) {
  const curve = new THREE.CatmullRomCurve3(pts);
  const seg = Math.max(4, pts.length * 3);
  const g = new THREE.TubeGeometry(curve, seg, 1, radial, false);
  const p = g.attributes.position;
  // 굵기를 위로 갈수록 줄임: 고리마다 중심에서 다시 늘림
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    const ctr = curve.getPointAt(t);
    const r = lerp(r0, r1, t);
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j;
      const v = new THREE.Vector3(p.getX(k), p.getY(k), p.getZ(k)).sub(ctr).multiplyScalar(r).add(ctr);
      p.setXYZ(k, v.x, v.y, v.z);
    }
  }
  g.computeVertexNormals();
  return g;
}
// list: [[x, z, scale], ...]
export function makeTrees(list) {
  const barkParts = [];
  const leafParts = [];
  const greens = ['#4f8f3a', '#5c9e45', '#447f34', '#6aa84c', '#3f7a33'];
  list.forEach(([x, z, s], ti) => {
    const R = seeded(ti * 97 + 3);
    const lean = (R() - 0.5) * 0.35;
    const top = new THREE.Vector3(x + lean * s, 3.1 * s, z + (R() - 0.5) * 0.3 * s);
    const trunk = branchGeo([new THREE.Vector3(x, -0.05, z), new THREE.Vector3(x + lean * 0.2 * s, 1.2 * s, z), new THREE.Vector3(x + lean * 0.6 * s, 2.3 * s, z), top], 0.36 * s, 0.17 * s, 11);
    barkParts.push(paint(trunk, '#ffffff', 0.1, R));
    // 뿌리 벌어짐
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * TAU + R();
      const root = branchGeo([new THREE.Vector3(x, 0.45 * s, z), new THREE.Vector3(x + Math.cos(a) * 0.35 * s, 0.1 * s, z + Math.sin(a) * 0.35 * s), new THREE.Vector3(x + Math.cos(a) * 0.6 * s, -0.04, z + Math.sin(a) * 0.6 * s)], 0.13 * s, 0.04 * s, 6);
      barkParts.push(paint(root, '#ffffff', 0.1, R));
    }
    // 덩어리 자리
    const n = 6 + Math.floor(R() * 3);
    const clumps = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + R() * 0.6;
      const d = (i === 0 ? 0 : 0.9 + R() * 0.9) * s;
      clumps.push({ c: new THREE.Vector3(top.x + Math.cos(a) * d, top.y + (0.6 + R() * 1.8) * s, top.z + Math.sin(a) * d * 0.8), r: (1.05 + R() * 0.7) * s, col: greens[Math.floor(R() * greens.length)] });
    }
    // 가지: 줄기 끝에서 덩어리 쪽으로
    for (let i = 1; i < Math.min(5, n); i++) {
      const c = clumps[i].c;
      const b = branchGeo([top.clone(), top.clone().lerp(c, 0.5).add(new THREE.Vector3(0, 0.3 * s, 0)), top.clone().lerp(c, 0.85)], 0.12 * s, 0.035 * s, 6);
      barkParts.push(paint(b, '#ffffff', 0.1, R));
    }
    const yTop = top.y + 2.6 * s, yBot = top.y - 0.2 * s;
    const ao = (px, py) => 0.55 + 0.5 * clamp((py - yBot) / (yTop - yBot), 0, 1);
    for (const cl of clumps) {
      const ico = new THREE.IcosahedronGeometry(cl.r * 0.9, 3);
      const p = ico.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const v = new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i));
        const k = 1 + 0.16 * vnoise3(v.x * 2.2 / s + ti, v.y * 2.2 / s, v.z * 2.2 / s);
        v.multiplyScalar(k);
        v.y *= 0.82;
        p.setXYZ(i, v.x + cl.c.x, v.y + cl.c.y, v.z + cl.c.z);
      }
      ico.computeVertexNormals();
      leafParts.push(paint(ico, new THREE.Color(cl.col).multiplyScalar(0.8), 0.12, R, (px, py) => ao(px, py)));
      // 바깥 잎 뭉치 카드(덩어리 면 근처, 바깥을 향함)
      const cards = Math.round(58 * cl.r * cl.r / (s * s));
      for (let i = 0; i < cards; i++) {
        const u = R() * 2 - 1, th = R() * TAU;
        const dir = new THREE.Vector3(Math.sqrt(1 - u * u) * Math.cos(th), u * 0.82, Math.sqrt(1 - u * u) * Math.sin(th));
        if (dir.y < -0.55) continue;
        const pos = cl.c.clone().addScaledVector(dir, cl.r * (0.82 + R() * 0.18));
        const sz = (0.85 + R() * 0.55) * s;
        const pl = new THREE.PlaneGeometry(sz, sz);
        pl.rotateZ(R() * TAU);
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.clone().add(new THREE.Vector3((R() - 0.5) * 0.8, (R() - 0.5) * 0.8, (R() - 0.5) * 0.8)).normalize());
        pl.applyQuaternion(q);
        pl.translate(pos.x, pos.y, pos.z);
        // 노멀은 덩어리 바깥 방향(둥근 빛)
        const nn = pl.attributes.normal;
        for (let k = 0; k < nn.count; k++) nn.setXYZ(k, dir.x, dir.y, dir.z);
        leafParts.push(paint(pl, cl.col, 0.25, R, (px, py) => ao(px, py) * 1.05));
      }
    }
  });
  const g = new THREE.Group();
  const bark = barkTexture();
  bark.wrapS = bark.wrapT = THREE.RepeatWrapping;
  const trunks = new THREE.Mesh(mergeAll(barkParts), new THREE.MeshStandardMaterial({ map: bark, vertexColors: true, roughness: 0.95 }));
  trunks.castShadow = true;
  trunks.receiveShadow = true;
  g.add(trunks);
  const leaves = new THREE.Mesh(mergeAll(leafParts), new THREE.MeshStandardMaterial({ map: leafTexture(), vertexColors: true, roughness: 0.85, alphaTest: 0.45, side: THREE.DoubleSide }));
  leaves.castShadow = true;
  leaves.receiveShadow = true;
  g.add(leaves);
  return g;
}
// 울타리: 둥근 머리 흰 기둥 + 빨간 난간 두 줄 + 볼트(합쳐서 그리기 1번)
export function makeFence(len) {
  const n = Math.round(len / 1.6);
  const R = seeded(Math.round(len * 13));
  const parts = [];
  for (let i = 0; i <= n; i++) {
    const x = -len / 2 + (i * len) / n;
    const post = new THREE.CylinderGeometry(0.045, 0.05, 1.04, 14);
    post.translate(x, 0.52, 0);
    parts.push(paint(post, '#f2f2ee', 0.06, R));
    const cap = new THREE.SphereGeometry(0.055, 14, 8, 0, TAU, 0, Math.PI / 2);
    cap.translate(x, 1.04, 0);
    parts.push(paint(cap, '#e0332c', 0.05, R));
    const foot = new THREE.CylinderGeometry(0.07, 0.08, 0.05, 14);
    foot.translate(x, 0.025, 0);
    parts.push(paint(foot, '#9aa0a6', 0.05, R));
    for (const y of [0.55, 0.95]) {
      const b = new THREE.CylinderGeometry(0.018, 0.018, 0.02, 8);
      b.rotateX(Math.PI / 2);
      b.translate(x, y, 0.05);
      parts.push(paint(b, '#c9ced4', 0.05, R));
    }
  }
  for (const y of [0.55, 0.95]) {
    const r = new THREE.CylinderGeometry(0.022, 0.022, len, 10);
    r.rotateZ(Math.PI / 2);
    r.translate(0, y, 0.03);
    parts.push(paint(r, '#e0332c', 0.04, R));
  }
  const m = new THREE.Mesh(mergeAll(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.15 }));
  m.castShadow = true;
  m.receiveShadow = true;
  const g = new THREE.Group();
  g.add(m);
  return g;
}

// ===================== 만국기 풍 깃발 줄(추상 색 삼각 깃발) =====================
export function makeBunting() {
  const g = new THREE.Group();
  const shape = new THREE.Shape();
  shape.moveTo(-0.26, 0);
  shape.lineTo(0.26, 0);
  shape.lineTo(0, -0.62);
  shape.closePath();
  const geo = new THREE.ShapeGeometry(shape);
  const palette = ['#e0332c', '#ffd23a', '#2f6fe4', '#4cc36a', '#ffffff', '#ff8f3a', '#ff7fb5', '#7a5cff'];
  const strings = [
    { a: [-24, 6.4, -4.6], b: [24, 6.4, -4.6], sag: 1.0, n: 58 },
    { a: [-24, 8.0, -10], b: [24, 8.4, -10], sag: 1.3, n: 58 },
    { a: [-24, 5.4, 6.6], b: [-6, 7.1, 6.6], sag: 0.6, n: 20 },
    { a: [24, 5.4, 6.6], b: [6, 7.1, 6.6], sag: 0.6, n: 20 }
  ];
  const total = strings.reduce((s, x) => s + x.n, 0);
  const inst = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.85 }), total);
  inst.castShadow = true;
  const flags = [];
  const col = new THREE.Color();
  let k = 0;
  for (const s of strings) {
    const pts = [];
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      pts.push(new THREE.Vector3(lerp(s.a[0], s.b[0], t), lerp(s.a[1], s.b[1], t) - Math.sin(t * Math.PI) * s.sag, lerp(s.a[2], s.b[2], t)));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 48, 0.018, 4, false), mat(0x4a4a4a, 0.8)));
    for (let i = 0; i < s.n; i++) {
      const t = (i + 0.5) / s.n;
      const p = curve.getPoint(t);
      flags.push({ p, ph: Math.random() * 6, idx: k });
      inst.setColorAt(k++, col.set(palette[(i * 3 + Math.floor(i / 5)) % palette.length]));
    }
  }
  g.add(inst);
  g.userData.inst = inst;
  g.userData.flags = flags;
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _e = new THREE.Euler();
  const _s = new THREE.Vector3(1, 1, 1);
  g.userData.update = (t) => {
    for (const f of flags) {
      _e.set(Math.sin(t * 2.1 + f.ph) * 0.12, Math.sin(t * 0.7 + f.ph) * 0.1, Math.sin(t * 2.6 + f.ph * 1.3) * 0.09);
      _q.setFromEuler(_e);
      _m.compose(f.p, _q, _s);
      inst.setMatrixAt(f.idx, _m);
    }
    inst.instanceMatrix.needsUpdate = true;
  };
  g.userData.update(0);
  // 기둥
  for (const [x, z] of [[-24, -4.6], [24, -4.6], [-24, -10], [24, -10]]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 9, 8), mat(0xdedede, 0.4, 0.6));
    p.position.set(x, 4.5, z);
    p.castShadow = true;
    g.add(p);
  }
  return g;
}

// ===================== 밧줄 · 깃발 =====================
// 세 가닥 꼰 밧줄 무늬: u 는 줄 길이(꼬임 한 바퀴), v 는 둘레. 가닥마다 둥글게 솟은 높이로 색과 노멀 맵을 함께 만듭니다.
function ropeMaps() {
  const W = 128, H = 128;
  const R = seeded(23);
  const height = new Float32Array(W * H);
  const fib = new Float32Array(W * H);
  for (let i = 0; i < 2400; i++) {
    // 가닥 방향으로 짧은 섬유 줄
    const x0 = R() * W, y0 = R() * H, len = 6 + R() * 14, v = (R() - 0.5) * 0.5;
    for (let k = 0; k < len; k++) {
      const x = Math.floor(x0 + k) % W, y = Math.floor(y0 - k * (H / W) * 1.0 + H) % H;
      fib[y * W + x] += v;
    }
  }
  const col = document.createElement('canvas');
  col.width = W; col.height = H;
  const g = col.getContext('2d');
  const img = g.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const ph = ((y / H + x / W) * 3) % 1; // 세 가닥이 대각선으로 감김
      const bulge = Math.sin(Math.PI * ph);
      const hgt = Math.pow(bulge, 0.6) + fib[y * W + x] * 0.25;
      height[y * W + x] = hgt;
      // 가닥 사이 골을 조금 더 어둡게, 바탕은 흙보다 살짝 짙고 노랗게: 경기 카메라에서 밧줄이 흙에 묻히지 않게
      const shade = 0.36 + 0.64 * Math.pow(bulge, 0.7) + fib[y * W + x] * 0.35;
      const i = (y * W + x) * 4;
      img.data[i] = clamp(200 * shade + 8, 0, 255);
      img.data[i + 1] = clamp(160 * shade + 4, 0, 255);
      img.data[i + 2] = clamp(92 * shade, 0, 255);
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const nrm = document.createElement('canvas');
  nrm.width = W; nrm.height = H;
  const gn = nrm.getContext('2d');
  const ni = gn.createImageData(W, H);
  const hAt = (x, y) => height[((y + H) % H) * W + ((x + W) % W)];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = (hAt(x + 1, y) - hAt(x - 1, y)) * 1.6, dy = (hAt(x, y + 1) - hAt(x, y - 1)) * 1.6;
      const l = Math.hypot(dx, dy, 1);
      const i = (y * W + x) * 4;
      ni.data[i] = (-dx / l * 0.5 + 0.5) * 255;
      ni.data[i + 1] = (dy / l * 0.5 + 0.5) * 255;
      ni.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
      ni.data[i + 3] = 255;
    }
  }
  gn.putImageData(ni, 0, 0);
  const map = new THREE.CanvasTexture(col);
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = new THREE.CanvasTexture(nrm);
  for (const t of [map, normalMap]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; }
  return { map, normalMap };
}
// 밧줄 한 줄(관 하나, 그리기 1번). update(xL, xR, yAt) 로 매 프레임 모양을 다시 잡습니다.
// 가운데는 두 팀 사이 xL..xR 를 yAt(x) 높이로, 양 끝은 땅으로 처져 흙 위에 늘어지고 끝은 검은 테이프로 감겨 오므라듭니다.
export function makeRope(radius = 0.026, rings = 320, radial = 12) {
  const n = rings * (radial + 1);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), colr = new Float32Array(n * 3);
  const idx = [];
  for (let i = 0; i < rings - 1; i++) for (let j = 0; j < radial; j++) {
    const a = i * (radial + 1) + j, b = a + radial + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setIndex(idx);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('color', new THREE.BufferAttribute(colr, 3).setUsage(THREE.DynamicDrawUsage));
  const { map, normalMap } = ropeMaps();
  const m = new THREE.MeshStandardMaterial({ map, normalMap, normalScale: new THREE.Vector2(0.9, 0.9), vertexColors: true, roughness: 0.92 });
  const mesh = new THREE.Mesh(geo, m);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  const P = Array.from({ length: rings }, () => new THREE.Vector3());
  const T = new THREE.Vector3(), U = new THREE.Vector3(), Wv = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1);
  const TAIL = 1.9, LAY = 0.1; // 끝 늘어짐 길이, 꼬임 한 바퀴 길이
  const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const tape = new THREE.Color('#2b2b2e'), plain = new THREE.Color('#ffffff'), mark = new THREE.Color('#ffffff');
  function update(xL, xR, yAt) {
    const yl = yAt(xL), yr = yAt(xR);
    for (let i = 0; i < rings; i++) {
      const x = lerp(xL - TAIL, xR + TAIL, i / (rings - 1));
      let y, z = 0;
      if (x < xL) {
        const d = xL - x;
        const s = sm(0, 1.0, d);
        y = radius + (yl - radius) * (1 - s) * (1 - s);
        z = 0.32 * Math.pow(sm(0.9, TAIL, d), 1.5);
      } else if (x > xR) {
        const d = x - xR;
        const s = sm(0, 1.0, d);
        y = radius + (yr - radius) * (1 - s) * (1 - s);
        z = -0.26 * Math.pow(sm(0.9, TAIL, d), 1.5);
      } else y = yAt(x);
      P[i].set(x, Math.max(radius, y), z);
    }
    let s = 0;
    const total = (() => { let t = 0; for (let i = 1; i < rings; i++) t += P[i].distanceTo(P[i - 1]); return t; })();
    for (let i = 0; i < rings; i++) {
      if (i > 0) s += P[i].distanceTo(P[i - 1]);
      const a = P[Math.max(0, i - 1)], b = P[Math.min(rings - 1, i + 1)];
      T.subVectors(b, a).normalize();
      U.crossVectors(T, Z).normalize();
      Wv.crossVectors(U, T).normalize();
      const end = Math.min(s, total - s);
      const r = radius * (end < 0.03 ? 0.55 + 0.45 * (end / 0.03) : 1) * (end < 0.004 ? 0.2 : 1);
      const c = end < 0.12 ? tape : plain;
      for (let j = 0; j <= radial; j++) {
        const th = (j / radial) * TAU;
        const cx = Math.cos(th), sy = Math.sin(th);
        const nx = U.x * cx + Wv.x * sy, ny = U.y * cx + Wv.y * sy, nz = U.z * cx + Wv.z * sy;
        const k = i * (radial + 1) + j;
        pos[k * 3] = P[i].x + nx * r;
        pos[k * 3 + 1] = P[i].y + ny * r;
        pos[k * 3 + 2] = P[i].z + nz * r;
        nor[k * 3] = nx; nor[k * 3 + 1] = ny; nor[k * 3 + 2] = nz;
        uv[k * 2] = s / LAY;
        uv[k * 2 + 1] = j / radial;
        colr[k * 3] = c.r; colr[k * 3 + 1] = c.g; colr[k * 3 + 2] = c.b;
      }
    }
    for (const k of ['position', 'normal', 'uv', 'color']) geo.attributes[k].needsUpdate = true;
  }
  mesh.userData.update = update;
  mesh.userData.radius = radius;
  void mark;
  return mesh;
}
// 깃발·리본 천 무늬(올 결)
function weave(c, w, h, a = 0.05) {
  for (let y = 0; y < h; y += 2) { c.fillStyle = `rgba(0,0,0,${a})`; c.fillRect(0, y, w, 1); }
  for (let x = 0; x < w; x += 2) { c.fillStyle = `rgba(255,255,255,${a * 0.8})`; c.fillRect(x, 0, 1, h); }
}
// 줄 가운데 깃발: 매듭(줄을 감은 고리 두 개) + 아래로 늘어진 천(가장자리 단 박음질). 천은 scene.js 가 흔듭니다.
export function makeCenterFlag(ropeR = 0.021) {
  const g = new THREE.Group();
  const W = 0.36, H = 0.44;
  const clothG = new THREE.PlaneGeometry(W, H, 12, 10);
  clothG.translate(0, -H / 2 - ropeR - 0.012, 0);
  const cloth = new THREE.Mesh(clothG, new THREE.MeshStandardMaterial({
    map: canvasTex(256, 320, (c, w, h) => {
      c.fillStyle = '#d9262e'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#fbf8f0'; c.fillRect(0, h * 0.4, w, h * 0.2);
      c.fillStyle = '#f2c02e'; c.beginPath(); c.arc(w / 2, h * 0.5, 30, 0, TAU); c.fill();
      c.strokeStyle = '#d9262e'; c.lineWidth = 4; c.beginPath(); c.arc(w / 2, h * 0.5, 20, 0, TAU); c.stroke();
      weave(c, w, h, 0.045);
      // 박음질 단
      c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 2; c.setLineDash([7, 5]);
      c.strokeRect(9, 9, w - 18, h - 18);
      c.setLineDash([]);
      c.fillStyle = 'rgba(0,0,0,.18)'; c.fillRect(0, 0, w, 7);
    }), roughness: 0.88, side: THREE.DoubleSide
  }));
  cloth.castShadow = true;
  g.add(cloth);
  const knotM = mat(0xb81f27, 0.75);
  // 천을 줄에 감아 묶은 띠(양 끝) + 가운데 매듭
  const sleeve = new THREE.CylinderGeometry(ropeR + 0.0045, ropeR + 0.0045, 0.05, 20);
  sleeve.rotateZ(Math.PI / 2);
  for (const sx of [-1, 1]) {
    const k = new THREE.Mesh(sleeve, knotM);
    k.position.x = sx * (W / 2 - 0.03);
    k.castShadow = true;
    g.add(k);
  }
  const tie = new THREE.Mesh(new THREE.SphereGeometry(0.03, 14, 10), knotM);
  tie.scale.set(1.3, 0.8, 0.9);
  tie.position.set(0, -ropeR - 0.012, 0.012);
  g.add(tie);
  g.userData.cloth = cloth;
  g.userData.base = clothG.attributes.position.array.slice();
  g.userData.H = H;
  return g;
}
// 팀 표시 리본: 줄을 감은 매듭 + 두 갈래 끈(끝을 V 자로 자름)
export function makeRibbon(team, ropeR = 0.021) {
  const g = new THREE.Group();
  const col = team === 'blue' ? '#2f6fe4' : '#e0332c';
  const m = new THREE.MeshStandardMaterial({ color: col, roughness: 0.6, side: THREE.DoubleSide });
  const knot = new THREE.Mesh(new THREE.CylinderGeometry(ropeR + 0.004, ropeR + 0.004, 0.04, 20).rotateZ(Math.PI / 2), m);
  g.add(knot);
  const bow = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 8), m);
  bow.scale.set(1, 0.7, 0.8);
  bow.position.set(0, -ropeR - 0.008, 0.008);
  g.add(bow);
  const shape = new THREE.Shape();
  const w = 0.045, L = 0.34;
  shape.moveTo(-w / 2, 0); shape.lineTo(w / 2, 0); shape.lineTo(w / 2, -L); shape.lineTo(0, -L + 0.03); shape.lineTo(-w / 2, -L); shape.closePath();
  const tg = new THREE.ShapeGeometry(shape, 6);
  // 천이 살짝 말리게
  const p = tg.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getY(i) * 9) * 0.012);
  tg.computeVertexNormals();
  for (const sx of [-1, 1]) {
    const t = new THREE.Mesh(tg, m);
    t.position.set(sx * 0.018, -ropeR - 0.01, 0.01);
    t.rotation.z = sx * 0.16;
    t.rotation.y = sx * 0.3;
    t.castShadow = true;
    g.add(t);
  }
  return g;
}
