// 1인칭 소품: 선착장 끝(마지막 판자·기둥), 태클박스와 뜰채, 사람마다의 낚싯대(휘는 블랭크·가이드·스피닝 릴), 찌와 미끼.
// 몸과 손은 그리지 않습니다. 낚싯대는 화면 아래에서 올라옵니다.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { DOCK, SEAT_GAP, MAX_SEATS } from './logic.js';
import { underwater } from './underwater.js';
import { weatheredWood } from './finish.js';

const TAU = Math.PI * 2;

// ---------- 캔버스 텍스처 ----------
function cv(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  return c;
}
function tex(c, srgb = true, rep = null) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (rep) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rep[0], rep[1]);
  }
  return t;
}
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// 비바람에 바랜 나무 판: 결, 옹이, 못 자국
const woodTex = (() => {
  const r = rng(7);
  const c = cv(1024, 128, (g, W, H) => {
    g.fillStyle = '#93806a';
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 150; i++) {
      const y = r() * H;
      g.strokeStyle = `rgba(${40 + r() * 40},${30 + r() * 25},${20 + r() * 20},${0.14 + r() * 0.24})`;
      g.lineWidth = 0.6 + r() * 2.2;
      g.beginPath();
      g.moveTo(0, y);
      for (let x = 0; x <= W; x += 32) g.lineTo(x, y + Math.sin(x * 0.01 + i) * (1 + r() * 2));
      g.stroke();
    }
    for (let i = 0; i < 5; i++) {
      const x = r() * W;
      const y = H * (0.2 + r() * 0.6);
      const gr = g.createRadialGradient(x, y, 0, x, y, 14);
      gr.addColorStop(0, 'rgba(50,32,20,.85)');
      gr.addColorStop(1, 'rgba(50,32,20,0)');
      g.fillStyle = gr;
      g.beginPath();
      g.ellipse(x, y, 16, 8, 0, 0, TAU);
      g.fill();
    }
    g.fillStyle = 'rgba(200,195,185,.14)';
    g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(30,26,22,.8)';
    for (const x of [18, W - 18]) for (const y of [H * 0.3, H * 0.7]) { g.beginPath(); g.arc(x, y, 3, 0, TAU); g.fill(); }
  });
  return tex(c);
})();
// 사진 나뭇결·노멀·거칠기를 얹습니다(makeDock 이 씀).
const woodMaps = weatheredWood(woodTex);
// 기둥 마구리: 나이테(가운데에서 조금 비낀 고리), 바깥으로 갈라진 틈, 가장자리 회색 바램
const endGrainTex = (() => {
  const r = rng(19);
  return tex(cv(256, 256, (g, W, H) => {
    const cx = W * 0.47;
    const cy = H * 0.53;
    g.fillStyle = '#9c8a70';
    g.fillRect(0, 0, W, H);
    for (let k = 1; k < 26; k++) {
      const rad = k * 5.2 + r() * 1.5;
      g.strokeStyle = `rgba(${70 + r() * 20},${52 + r() * 14},${36},${0.35 + r() * 0.3})`;
      g.lineWidth = 0.8 + r() * 1.6;
      g.beginPath();
      for (let i = 0; i <= 48; i++) {
        const a = (i / 48) * TAU;
        const w = 1 + 0.04 * Math.sin(a * 3 + k * 0.3);
        const px = cx + Math.cos(a) * rad * w;
        const py = cy + Math.sin(a) * rad * w;
        if (i) g.lineTo(px, py);
        else g.moveTo(px, py);
      }
      g.stroke();
    }
    g.strokeStyle = 'rgba(30,22,16,.85)';
    g.lineCap = 'round';
    for (let i = 0; i < 5; i++) {
      const a = r() * TAU;
      g.lineWidth = 1.5 + r() * 2.5;
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * (40 + r() * 40), cy + Math.sin(a) * (40 + r() * 40));
      g.lineTo(cx + Math.cos(a + (r() - 0.5) * 0.1) * 130, cy + Math.sin(a + (r() - 0.5) * 0.1) * 130);
      g.stroke();
    }
    const edge = g.createRadialGradient(W / 2, H / 2, W * 0.3, W / 2, H / 2, W * 0.5);
    edge.addColorStop(0, 'rgba(150,145,135,0)');
    edge.addColorStop(1, 'rgba(150,145,135,.55)');
    g.fillStyle = edge;
    g.fillRect(0, 0, W, H);
  }));
})();
const std = (color, roughness = 0.7, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra });
// 여러 부품을 한 재질끼리 합쳐 그리기 횟수를 줄입니다. parts: [geometry, matrix?][]
function merged(parts) {
  const gs = parts.map(([g, m]) => {
    const x = g.index ? g.toNonIndexed() : g.clone();
    if (m) x.applyMatrix4(m);
    // 합치려면 속성이 같아야 합니다(위치·노멀·uv).
    for (const k of Object.keys(x.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') x.deleteAttribute(k);
    if (!x.attributes.uv) x.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(x.attributes.position.count * 2), 2));
    return x;
  });
  return mergeGeometries(gs);
}
const M4 = () => new THREE.Matrix4();

// 맞은편 선착장에 묶인 카누. 물 아래 용골부터 짙은 적색 선체, 크림색 테두리까지
// 같은 단면을 따라 올려 뱃머리와 꼬리가 수면 위로 부드럽게 휘도록 합니다.
export function makeCanoe() {
  const boat = new THREE.Group();
  const xyz = [], rgb = [], idx = [];
  const profile = [
    [-0.21, 0], [-0.05, 0.76, 0x521e1d], [0.29, 0.98, 0xba3925],
    [0.36, 1, 0xe3c493], [0.4, 1, 0x5b2f18], [0.4, 0.91, 0xc19761],
    [0.02, 0.68, 0x684833], [0.02, 0, 0x69422a]
  ];
  for (const side of [-1, 1]) for (let row = 1; row < profile.length; row++) {
    const color = new THREE.Color(profile[row][2]);
    for (let i = 0; i <= 36; ++i) {
      const u = i / 18 - 1;
      const j = xyz.length / 3;
      for (const [y, radius] of [profile[row - 1], profile[row]]) {
        xyz.push(u * (2.62 + y * 0.28), y + 0.23 * u ** 4, side * radius * 0.6 * (1 - u * u));
        rgb.push(color.r, color.g, color.b);
      }
      if (i) idx.push(j - 2, j, j + 1, j + 1, j - 1, j - 2);
    }
  }
  const hull = new THREE.BufferGeometry();
  hull.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  hull.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
  hull.setIndex(idx);
  hull.computeVertexNormals();
  boat.add(new THREE.Mesh(hull, std(0xffffff, 0.49, { vertexColors: true, side: THREE.DoubleSide })));
  const seats = [-1.47, 0, 1.47].map(x => [
    new THREE.BoxGeometry(0.35, 0.065, x ? 0.76 : 1.1).translate(x, 0.315, 0)
  ]);
  const rope = new THREE.CatmullRomCurve3([
    new THREE.Vector3(2.56, 0.56, 0), new THREE.Vector3(3.1, 0.51, 0.46), new THREE.Vector3(3.52, 0.83, 1.4)
  ]);
  seats.push([new THREE.TubeGeometry(rope, 14, 0.023, 5)]);
  boat.add(new THREE.Mesh(merged(seats), std(0xffd299, 0.82, { map: woodTex })));
  return boat;
}

// 사람 색과 상관없는 재질은 낚싯대 4벌이 한 개씩 같이 씁니다(재질 수·유니폼 올리기를 줄임). 지우지 않습니다.
const SHARED = new Map();
function shared(key, make) {
  let m = SHARED.get(key);
  if (!m) {
    m = make();
    m.userData.shared = true;
    SHARED.set(key, m);
  }
  return m;
}

// 바닥에 놓인 물건 밑 접촉 그림자(가운데 짙고 가장자리로 사라짐)
const contactTex = tex(cv(128, 128, (g, W, H) => {
  const gr = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W / 2);
  gr.addColorStop(0, 'rgba(0,0,0,.62)');
  gr.addColorStop(0.55, 'rgba(0,0,0,.32)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, W, H);
}));
function contactShadow(w, d, opacity = 0.75) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: contactTex, transparent: true, depthWrite: false, opacity, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  m.renderOrder = 1;
  return m;
}
// 꼰 밧줄 결(세 가닥이 비스듬히): 색 + 요철
const ropeTex = (() => {
  const t = tex(cv(64, 256, (g, W, H) => {
    g.fillStyle = '#cdb88c';
    g.fillRect(0, 0, W, H);
    for (let k = -4; k < 12; k++) {
      const y0 = k * 32;
      const gr = g.createLinearGradient(0, y0, 0, y0 + 32);
      gr.addColorStop(0, 'rgba(70,52,28,.55)');
      gr.addColorStop(0.25, 'rgba(255,245,215,.25)');
      gr.addColorStop(0.6, 'rgba(120,96,60,.1)');
      gr.addColorStop(1, 'rgba(70,52,28,.55)');
      g.save();
      g.transform(1, 0.5, 0, 1, 0, 0);
      g.fillStyle = gr;
      g.fillRect(0, y0, W, 32);
      g.restore();
    }
    const r = rng(8);
    for (let i = 0; i < 700; i++) {
      g.fillStyle = `rgba(${90 + r() * 60},${70 + r() * 40},${40 + r() * 30},${0.2 + r() * 0.3})`;
      g.fillRect(r() * W, r() * H, 1, 2 + r() * 4);
    }
  }));
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
})();
// 둥근 모서리 사각형(눕힌 판, 테두리 등에 씀)
function rrectShape(w, d, r, hole = null) {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -d / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + d - r);
  s.quadraticCurveTo(x + w, y + d, x + w - r, y + d);
  s.lineTo(x + r, y + d);
  s.quadraticCurveTo(x, y + d, x, y + d - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  if (hole) s.holes.push(rrectShape(hole[0], hole[1], hole[2]));
  return s;
}
// 둥근 상자에서 윗면(뚜껑 자리)을 떼어 냅니다. inside 면 안쪽을 보게 뒤집습니다.
function openBox(w, h, d, r, inside = false) {
  const g = new RoundedBoxGeometry(w, h, d, 3, r);
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const keep = [];
  for (let i = 0; i < p.count; i += 3) {
    let top = true;
    for (let k = 0; k < 3; k++) if (p.getY(i + k) < h / 2 - r * 0.6) top = false;
    if (!top) keep.push(i);
  }
  const out = new THREE.BufferGeometry();
  const P = new Float32Array(keep.length * 9);
  const N = new Float32Array(keep.length * 9);
  const U = new Float32Array(keep.length * 6);
  keep.forEach((i, t) => {
    for (let k = 0; k < 3; k++) {
      const src = inside ? i + (2 - k) : i + k;
      const s = inside ? -1 : 1;
      P.set([p.getX(src), p.getY(src), p.getZ(src)], t * 9 + k * 3);
      N.set([n.getX(src) * s, n.getY(src) * s, n.getZ(src) * s], t * 9 + k * 3);
      U.set([g.attributes.uv.getX(src), g.attributes.uv.getY(src)], t * 6 + k * 2);
    }
  });
  out.setAttribute('position', new THREE.BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  return out;
}

// ================================================================
// 선착장 끝: 모서리를 둥글린 판자(판마다 색·결 자리 다름)와 못, 테두리 보, 이끼 낀 기둥, 밧줄 감긴 기둥
// ================================================================
export function makeDock() {
  const g = new THREE.Group();
  const r = rng(11);
  const deckY = DOCK.y;
  const boardW = 0.142;
  const gap = 0.012;
  const thick = 0.045;
  const boards = [];
  for (let z = DOCK.z1 - boardW / 2; z > DOCK.z0; z -= boardW + gap) {
    let x = DOCK.x0;
    let first = true;
    const off = r() * 1.6;
    while (x < DOCK.x1 - 0.05) {
      const len = Math.min(DOCK.x1 - x, first ? 0.8 + off : 2.2 + r() * 0.6);
      boards.push({ x: x + len / 2, z, lx: len, lz: boardW, deck: true });
      x += len + 0.006;
      first = false;
    }
  }
  for (let z = DOCK.z0 - boardW / 2 - gap; z > DOCK.shoreZ; z -= boardW + gap) boards.push({ x: 0, z, lx: DOCK.walkW, lz: boardW, deck: false });
  // 단체용 양쪽 확장판도 본 선착장과 같은 결·모따기·못을 씁니다.
  // 카메라가 멀어질 때 텍스처가 늘어나지 않도록 실제 길이로 한 번만 만듭니다.
  const extension = new THREE.Group();
  extension.name = 'deckExtension';
  g.add(extension);
  const endX = (MAX_SEATS - 1) * SEAT_GAP / 2 + 1.25;
  const wingRand = rng(112);
  for (const sign of [-1, 1]) {
    for (let z = DOCK.z1 - boardW / 2; z > DOCK.z0; z -= boardW + gap) {
      let x = DOCK.x1 + .006;
      while (x < endX - .05) {
        let len = x < DOCK.x1 + .01 ? .9 + wingRand() * 1.6 : 2.2 + wingRand() * .45;
        if (x + len > endX - .42) len = endX - x;
        boards.push({ x: sign * (x + len / 2), z, lx: len, lz: boardW, deck: true, wing: true });
        x += len + .006;
      }
    }
  }
  // 판자: 판마다 둥근 상자 하나. 결 텍스처는 판 길이를 따라, 판마다 뒤집거나 밀어서 같은 무늬가 줄지어 보이지 않게
  const mainBoards = [], wingBoards = [], mainNails = [], wingNails = [];
  const joists = [];
  for (let x = DOCK.x0 + 0.5; x < DOCK.x1; x += 1.2) joists.push(x);
  for (let x = DOCK.x1 + .6; x < endX; x += 1.2) joists.push(-x, x);
  const nailHead = new THREE.SphereGeometry(0.0062, 6, 2, 0, TAU, 0, Math.PI / 2).scale(1, 0.4, 1).toNonIndexed();
  for (const b of boards) {
    const nails = b.wing ? wingNails : mainNails;
    const near = b.z > DOCK.z0 - 0.5;
    // 맨 앞 줄(화면 아래에 크게 보임)만 둥근 모서리를 촘촘히, 나머지는 모따기 한 번
    const bg = b.wing && b.z < -2.7 ? new THREE.BoxGeometry(b.lx, thick, b.lz).toNonIndexed()
      : new RoundedBoxGeometry(b.lx, thick, b.lz, b.z > -0.3 ? 2 : 1, 0.009);
    const uv = bg.attributes.uv;
    const flip = r() < 0.5;
    const du = r() * 0.3;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (flip ? 1 - uv.getX(i) : uv.getX(i)) * 0.7 + du, uv.getY(i));
    const k = 0.78 + r() * 0.3;
    const cr = k * (0.98 + r() * 0.06);
    const cg = k * (0.92 + r() * 0.05);
    const cb = k * (0.86 + r() * 0.06);
    const col = new Float32Array(bg.attributes.position.count * 3);
    const p = bg.attributes.position;
    for (let i = 0; i < p.count; i++) {
      // 판 끝은 조금 더 어둡고(물 먹은 마구리), 위 모서리는 닳아 밝게
      const end = Math.abs(p.getX(i)) > b.lx / 2 - 0.02 ? 0.78 : 1;
      col[i * 3] = cr * end;
      col[i * 3 + 1] = cg * end;
      col[i * 3 + 2] = cb * end;
    }
    bg.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const ry = (r() - 0.5) * 0.004;
    bg.rotateZ((r() - 0.5) * 0.008);
    bg.rotateX((r() - 0.5) * 0.01);
    bg.translate(b.x, deckY - thick / 2 + (r() - 0.5) * 0.006, b.z);
    void ry;
    (b.wing ? wingBoards : mainBoards).push(bg);
    if (b.deck || near) {
      for (const jx of joists) {
        if (jx < b.x - b.lx / 2 + 0.03 || jx > b.x + b.lx / 2 - 0.03) continue;
        for (const s of [-1, 1]) {
          const n = nailHead.clone();
          n.rotateY(r() * 3);
          n.translate(jx + (r() - 0.5) * 0.012, deckY + 0.0003, b.z + s * b.lz * 0.28);
          nails.push(n);
        }
      }
      // 판 끝 못(가장자리 보 위)
      for (const ex of [b.x - b.lx / 2 + 0.03, b.x + b.lx / 2 - 0.03]) {
        if (!b.wing && (ex < DOCK.x0 + 0.06 || ex > DOCK.x1 - 0.06)) continue;
        for (const s of [-1, 1]) nails.push(nailHead.clone().translate(ex, deckY + 0.0003, b.z + s * b.lz * 0.28));
      }
    }
  }
  const boardMat = std('#ffffff', 1, { map: woodTex, vertexColors: true, ...woodMaps });
  boardMat.color.setScalar(1.3); // 사진 나뭇결을 겹치며 어두워진 만큼 올림
  const nailMat = std('#9a948c', 0.42, { metalness: 0.85 });
  g.add(new THREE.Mesh(mergeGeometries(mainBoards), boardMat));
  g.add(new THREE.Mesh(mergeGeometries(mainNails), nailMat));
  extension.add(new THREE.Mesh(mergeGeometries(wingBoards), boardMat));
  extension.add(new THREE.Mesh(mergeGeometries(wingNails), nailMat));
  const wingBeams = [];
  for (const sign of [-1, 1]) {
    const x = sign * (endX + DOCK.x1) / 2;
    wingBeams.push(new THREE.BoxGeometry(endX - DOCK.x1, .18, DOCK.z1 - DOCK.z0)
      .translate(x, deckY - thick - .095, (DOCK.z0 + DOCK.z1) / 2));
  }
  extension.add(new THREE.Mesh(mergeGeometries(wingBeams), std('#302317', .93, { map: woodTex })));

  // 테두리 보와 장선(둥근 모서리)
  const beamMat = std('#6a5644', 1, { map: woodTex, ...woodMaps });
  const beams = [];
  const fy = deckY - thick - 0.11;
  const box = (x, y, z, lx, ly, lz) => beams.push([new RoundedBoxGeometry(lx, ly, lz, 2, 0.008), M4().makeTranslation(x, y, z)]);
  box(0, fy, DOCK.z1 + 0.03, DOCK.x1 - DOCK.x0 + 0.08, 0.22, 0.05);
  box(DOCK.x0 - 0.03, fy, (DOCK.z0 + DOCK.z1) / 2, 0.05, 0.22, DOCK.z1 - DOCK.z0 + 0.1);
  box(DOCK.x1 + 0.03, fy, (DOCK.z0 + DOCK.z1) / 2, 0.05, 0.22, DOCK.z1 - DOCK.z0 + 0.1);
  for (let x = DOCK.x0 + 0.5; x < DOCK.x1; x += 1.2) box(x, fy - 0.02, (DOCK.z0 + DOCK.z1) / 2, 0.07, 0.18, DOCK.z1 - DOCK.z0);
  for (const s of [-1, 1]) box(s * (DOCK.walkW / 2 + 0.03), fy, (DOCK.z0 + DOCK.shoreZ) / 2, 0.05, 0.22, DOCK.z0 - DOCK.shoreZ);
  g.add(new THREE.Mesh(merged(beams), beamMat));
  // 판자 밑 그늘: 판자 틈·판 끝 틈으로 밝은 물이 비치지 않고 어둡게 보이도록 판 바로 밑에 어두운 판을 깝니다.
  {
    const under = [
      new THREE.PlaneGeometry(DOCK.x1 - DOCK.x0 + 0.02, DOCK.z1 - DOCK.z0 + 0.02).rotateX(-Math.PI / 2).translate(0, 0, (DOCK.z0 + DOCK.z1) / 2),
      new THREE.PlaneGeometry(DOCK.walkW + 0.02, DOCK.z0 - DOCK.shoreZ).rotateX(-Math.PI / 2).translate(0, 0, (DOCK.z0 + DOCK.shoreZ) / 2)
    ];
    const shade = new THREE.Mesh(mergeGeometries(under), new THREE.MeshBasicMaterial({ color: '#17120d' }));
    shade.position.y = deckY - thick - 0.004;
    shade.name = 'deckShade';
    g.add(shade);
  }

  // 기둥: 물속 바닥까지. 결은 세로로, 단면은 살짝 고르지 않고 세로로 갈라진 틈 두세 줄. 위끝은 둥글게 닳고 나이테 마구리.
  // 물에 닿는 선 바로 위는 마른 물때 자국(밝게), 아래는 짙은 이끼.
  const postMat = underwater(std('#ffffff', 1, { map: woodTex, vertexColors: true, ...woodMaps }), 'dock-post');
  const posts = [];
  const caps = [];
  const bolts = [];
  const post = (x, z, top) => {
    const bottom = -2.2;
    const H = top - bottom;
    const R0 = 0.1;
    // 옆모습: 아래가 조금 굵고, 위끝 2.5cm 는 둥글게 닳아 안쪽으로 굽음(원점 = 기둥 가운데 높이)
    const prof = [];
    for (let k = 0; k <= 14; k++) {
      const y = -H / 2 + ((H - 0.03) * k) / 14;
      prof.push(new THREE.Vector2(R0 * (1.1 - 0.1 * (k / 14)), y));
    }
    prof.push(new THREE.Vector2(R0 * 0.985, H / 2 - 0.012), new THREE.Vector2(R0 * 0.95, H / 2 - 0.003), new THREE.Vector2(R0 * 0.9, H / 2));
    const geo = new THREE.LatheGeometry(prof, 64).toNonIndexed();
    // 결이 세로로 가게 uv 를 돌림(텍스처 가로 = 기둥 길이)
    const uv = geo.attributes.uv;
    const sh = r();
    for (let i = 0; i < uv.count; i++) uv.setXY(i, ((geo.attributes.position.getY(i) + H / 2) / H) * (H / 1.6) + sh, uv.getX(i) * 0.9 + sh);
    const cracks = [r() * TAU, r() * TAU, r() * TAU].slice(0, 2 + (r() < 0.5 ? 1 : 0));
    const ph = r() * 6;
    const p0 = geo.attributes.position;
    for (let i = 0; i < p0.count; i++) {
      const y = p0.getY(i);
      const a = Math.atan2(p0.getZ(i), p0.getX(i));
      // 고르지 않은 둘레 + 갈라진 틈(좁은 골)
      let k = 1 + 0.025 * Math.sin(a * 3 + ph) + 0.012 * Math.sin(a * 7 - ph);
      for (const ca of cracks) {
        let d = a - ca;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        k -= 0.07 * Math.exp(-(d * d) / 0.0035) * (0.6 + 0.4 * Math.sin(y * 3 + ca));
      }
      p0.setX(i, p0.getX(i) * k);
      p0.setZ(i, p0.getZ(i) * k);
    }
    geo.computeVertexNormals();
    geo.translate(0, (top + bottom) / 2, 0);
    const rot = r() * 6;
    geo.rotateY(rot);
    geo.translate(x, 0, z);
    const p = geo.attributes.position;
    const c = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      // 세로 빗물 자국(둘레 따라 밝기 흔들림) + 틈 속은 어둡게
      // rotateY(rot) 뒤의 각도에서 깎을 때의 각도로 되돌림
      const a = Math.atan2(p.getZ(i) - z, p.getX(i) - x) + rot;
      let crack = 0;
      for (const ca of cracks) {
        let d = a - ca;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        crack = Math.max(crack, Math.exp(-(d * d) / 0.0025));
      }
      const streak = (0.9 + 0.1 * Math.sin(a * 11 + ph) * Math.sin(a * 5 - y * 0.7)) * (1 - 0.55 * crack);
      const moss = y < 0.02 ? 1 : y < 0.2 ? (0.2 - y) / 0.18 : 0;
      // 물 높이가 오르내린 자국: 수면 위 4~14cm 가 하얗게 바램
      const dry = Math.max(0, 1 - Math.abs(y - 0.09) / 0.06) * 0.35;
      const topDark = y > top - 0.015 ? 0.72 : 1;
      const deep = y < -0.4 ? 0.75 : 1;
      c[i * 3] = ((1 - 0.6 * moss) * (1 + dry)) * topDark * deep * streak;
      c[i * 3 + 1] = ((1 - 0.32 * moss) * (1 + dry)) * topDark * deep * streak;
      c[i * 3 + 2] = ((1 - 0.66 * moss) * (1 + dry * 1.1)) * topDark * deep * streak;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
    posts.push(geo);
    // 마구리(나이테): 위끝 원판
    const cap = new THREE.CircleGeometry(R0 * 0.9, 28).rotateX(-Math.PI / 2);
    const cp = cap.attributes.position;
    for (let i = 0; i < cp.count; i++) cp.setY(i, 0.012 * (1 - (cp.getX(i) ** 2 + cp.getZ(i) ** 2) / (R0 * R0 * 0.81)) * 0.4);
    cap.computeVertexNormals();
    cap.rotateY(rot).translate(x, top - 0.0005, z);
    caps.push(cap);
    // 보에 박은 볼트(와셔 + 육각 머리): 수면 위 기둥만, 보 높이에서 바깥쪽
    if (top > DOCK.y - 0.1) {
      for (const dy of [-0.05, 0.05]) {
        const w = new THREE.CylinderGeometry(0.016, 0.016, 0.003, 18).rotateX(Math.PI / 2);
        const h = new THREE.CylinderGeometry(0.0095, 0.0095, 0.008, 6).rotateX(Math.PI / 2).translate(0, 0, 0.005);
        const e = new THREE.CylinderGeometry(0.0045, 0.0045, 0.012, 10).rotateX(Math.PI / 2).translate(0, 0, 0.012);
        for (const b of [w, h, e]) {
          b.translate(x, DOCK.y - 0.045 - 0.11 + dy, z + R0 + 0.002);
          bolts.push(b.toNonIndexed());
        }
      }
    }
  };
  for (const s of [-1, 1]) post(s * (DOCK.x1 - 0.05), DOCK.z1 + 0.05, deckY + 0.3);
  post(0.7, DOCK.z1 + 0.06, deckY - 0.06);
  post(-0.7, DOCK.z1 + 0.06, deckY - 0.06);
  for (const s of [-1, 1]) post(s * (DOCK.x1 - 0.05), DOCK.z0 + 0.1, deckY - 0.06);
  for (const geo of posts) for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) geo.deleteAttribute(k);
  g.add(new THREE.Mesh(mergeGeometries(posts), postMat));
  g.add(new THREE.Mesh(mergeGeometries(caps), std('#ffffff', 0.92, { map: endGrainTex, bumpMap: endGrainTex, bumpScale: 1.2 })));
  for (const b of bolts) for (const k of Object.keys(b.attributes)) if (!['position', 'normal', 'uv'].includes(k)) b.deleteAttribute(k);
  g.add(new THREE.Mesh(mergeGeometries(bolts), std('#7f7d77', 0.5, { metalness: 0.9, color: '#8a8478' })));

  // 밧줄: 오른쪽 모서리 기둥에 나선으로 네 바퀴 반, 끝은 판자 위로 늘어뜨림
  {
    const cx = DOCK.x0 + 0.05;
    const cz = DOCK.z1 + 0.05;
    const pts = [];
    const turns = 4.5;
    const N = 120;
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const a = u * turns * TAU + 0.6;
      const rr = 0.124 + 0.003 * Math.sin(a * 3.1);
      pts.push(new THREE.Vector3(cx + Math.cos(a) * rr, deckY + 0.055 + u * 0.17, cz + Math.sin(a) * rr));
    }
    // 끝: 기둥에서 풀려 판자 위로 처짐
    const last = pts[pts.length - 1];
    const a1 = turns * TAU + 0.6;
    const ox = Math.cos(a1);
    const oz = Math.sin(a1);
    pts.push(new THREE.Vector3(last.x + ox * 0.08 + 0.05, last.y - 0.06, last.z + oz * 0.08 - 0.08));
    pts.push(new THREE.Vector3(last.x + 0.16, deckY + 0.025, last.z - 0.22));
    pts.push(new THREE.Vector3(last.x + 0.34, deckY + 0.02, last.z - 0.3));
    const curve = new THREE.CatmullRomCurve3(pts);
    const tube = new THREE.TubeGeometry(curve, 360, 0.0185, 10, false);
    // uv: 길이 방향으로 많이 반복(가닥이 촘촘히)
    const uv = tube.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), uv.getX(i) * 150);
    // 끝: 풀린 실밥 뭉치(관 끝이 비어 보이지 않게)
    const endP = curve.getPointAt(1);
    const endT = curve.getTangentAt(1);
    const tuft = new THREE.SphereGeometry(0.021, 12, 8).scale(1, 1, 1.5);
    tuft.lookAt(endT);
    tuft.translate(endP.x, endP.y, endP.z);
    const ropeMat = std('#ffffff', 0.95, { map: ropeTex, bumpMap: ropeTex, bumpScale: 2 });
    g.add(new THREE.Mesh(mergeGeometries([tube.toNonIndexed(), tuft.toNonIndexed()]), ropeMat));
  }
  return g;
}

// ================================================================
// 손잡이가 화면에 다 보이는 거리에서는 선착장에 볼트로 고정된 받침대를 둡니다.
// 발판은 고정한 채 윗부분만 그립의 움직임을 따르고, 모든 자리를 한 번에 그립니다.
export function makeRodRests() {
  const parts = [];
  function add(geo, tint) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const col = new THREE.Color(tint);
    const rgb = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < rgb.length; i += 3) col.toArray(rgb, i);
    g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    parts.push(g);
  }
  function tube(r, y0, y1, tint) {
    add(new THREE.CylinderGeometry(r, r, y1 - y0, 12).translate(0, (y0 + y1) / 2, 0), tint);
  }
  add(new RoundedBoxGeometry(.18, .026, .14, 1, .009).translate(0, .013, 0), '#34404a');
  for (const x of [-.065, .065]) for (const z of [-.048, .048]) {
    add(new THREE.CylinderGeometry(.011, .011, .009, 6).translate(x, .03, z), '#b5bdc3');
  }
  tube(.051, .02, .081, '#65737b');
  tube(.029, .08, .58, '#253239');
  tube(.035, .55, .62, '#b68848');
  tube(.018, .61, .966, '#b3c0c6');
  tube(.026, .92, .973, '#26343a');
  add(new THREE.TorusGeometry(.031, .012, 6, 12, Math.PI).rotateZ(Math.PI).translate(0, 1, 0), '#182226');
  const mesh = new THREE.InstancedMesh(mergeGeometries(parts), std('#ffffff', .48, { metalness: .5, vertexColors: true }), MAX_SEATS);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = true;
  const mat = new THREE.Matrix4();
  function place(hand, dir) {
    const h = hand.y - .22 * dir.y - DOCK.y;
    mat.set(1, -.22 * dir.x, 0, hand.x,
      0, h, 0, DOCK.y,
      0, .2 - .22 * dir.z, 1, hand.z - .2,
      0, 0, 0, 1);
    mesh.setMatrixAt(mesh.count++, mat);
  }
  mesh.count = 0;
  return { mesh, place };
}

// 화면 아래 구석 소품: 뚜껑 열린 태클박스(왼쪽), 기대 둔 뜰채(오른쪽)
// ================================================================
const tackleLabelTex = tex(cv(256, 96, (g, W, H) => {
  g.fillStyle = '#f2ede2';
  g.beginPath();
  g.roundRect(2, 2, W - 4, H - 4, 14);
  g.fill();
  g.fillStyle = '#1f5a5e';
  g.beginPath();
  g.roundRect(8, 8, W - 16, H - 16, 10);
  g.fill();
  g.fillStyle = '#f2ede2';
  g.font = '400 44px Anton, Impact, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('TACKLE', W / 2 - 18, H / 2 + 2);
  g.fillStyle = '#ffc93c';
  g.beginPath();
  g.moveTo(W - 46, H / 2 - 12);
  g.quadraticCurveTo(W - 26, H / 2 - 22, W - 18, H / 2);
  g.quadraticCurveTo(W - 26, H / 2 + 22, W - 46, H / 2 + 12);
  g.lineTo(W - 40, H / 2);
  g.closePath();
  g.fill();
}));
const rulerTex = tex(cv(512, 40, (g, W, H) => {
  g.fillStyle = '#f7f1dc';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#1b1b1b';
  for (let i = 0; i <= 40; i++) {
    const x = 8 + i * ((W - 16) / 40);
    const h = i % 10 === 0 ? 18 : i % 5 === 0 ? 13 : 8;
    g.fillRect(x - 0.7, 0, 1.4, h);
    if (i % 10 === 0) {
      g.font = '700 13px Pretendard, Arial, sans-serif';
      g.textAlign = 'center';
      g.fillText(String(i), x, 33);
    }
  }
  g.fillStyle = '#d8402f';
  g.fillRect(0, H - 4, W, 4);
}));
// 태클박스 플라스틱 결: 고운 성형 무늬 + 쓸린 자국(거칠기·요철에 씀, 색은 그대로)
const plasticTex = tex(cv(256, 256, (g, W, H) => {
  g.fillStyle = 'rgb(200,200,200)';
  g.fillRect(0, 0, W, H);
  const r = rng(41);
  for (let i = 0; i < 2600; i++) {
    const v = 170 + r() * 60;
    g.fillStyle = `rgba(${v},${v},${v},.5)`;
    g.fillRect(r() * W, r() * H, 1, 1);
  }
  g.lineCap = 'round';
  for (let i = 0; i < 40; i++) {
    const x = r() * W;
    const y = r() * H;
    const a = (r() - 0.5) * 0.8;
    const l = 8 + r() * 40;
    g.strokeStyle = `rgba(255,255,255,${0.25 + r() * 0.4})`;
    g.lineWidth = 0.6 + r() * 1.4;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
}), false, [2, 2]);
export function makeTackle() {
  const g = new THREE.Group();
  const W = 0.46;
  const D = 0.26;
  const H = 0.17;
  const LH = 0.05; // 뚜껑 깊이
  const shellMat = new THREE.MeshPhysicalMaterial({ color: '#2f7176', roughness: 0.5, roughnessMap: plasticTex, bumpMap: plasticTex, bumpScale: 0.35, clearcoat: 0.5, clearcoatRoughness: 0.35 });
  const trayMat = std('#ebe5d8', 0.55);
  const metal = new THREE.MeshStandardMaterial({ color: '#cdd2d6', metalness: 1, roughness: 0.25 });
  // 몸통(바깥 + 안쪽 + 위 테) + 열린 뚜껑(같은 재질로 합침)
  const parts = [];
  parts.push([openBox(W, H, D, 0.018), M4().makeTranslation(0, H / 2, 0)]);
  parts.push([openBox(W - 0.012, H - 0.006, D - 0.012, 0.013, true), M4().makeTranslation(0, H / 2 + 0.003, 0)]);
  const rim = new THREE.ShapeGeometry(rrectShape(W - 0.002, D - 0.002, 0.017, [W - 0.013, D - 0.013, 0.012]), 6).rotateX(-Math.PI / 2);
  parts.push([rim, M4().makeTranslation(0, H, 0)]);
  // 아래 받침 테(바닥에서 살짝 들림)
  parts.push([new RoundedBoxGeometry(W - 0.03, 0.012, D - 0.03, 2, 0.005), M4().makeTranslation(0, 0.006, 0)]);
  // 뚜껑: 뒤쪽 경첩(z = -D/2, y = H)에서 110도 열림. 닫혔을 때 겉면이 위로 오도록 열린 상자를 뒤집어 둡니다
  const lidRot = M4().makeTranslation(0, H, -D / 2).multiply(M4().makeRotationX(-1.92)).multiply(M4().makeTranslation(0, 0, D / 2));
  const lidOut = openBox(W, LH, D, 0.018).rotateX(Math.PI).translate(0, LH / 2, 0);
  const lidIn = openBox(W - 0.012, LH - 0.006, D - 0.012, 0.013, true).rotateX(Math.PI).translate(0, LH / 2 - 0.003, 0);
  const lidRim = new THREE.ShapeGeometry(rrectShape(W - 0.002, D - 0.002, 0.017, [W - 0.013, D - 0.013, 0.012]), 6).rotateX(Math.PI / 2);
  parts.push([lidOut, lidRot]);
  parts.push([lidIn, lidRot]);
  parts.push([lidRim, lidRot]);
  // 뚜껑 겉면: 길게 솟은 보강 골 두 줄, 손잡이 받침 두 개
  for (const z of [-0.075, 0.075]) parts.push([new RoundedBoxGeometry(W - 0.07, 0.008, 0.014, 2, 0.003), lidRot.clone().multiply(M4().makeTranslation(0, LH + 0.002, z))]);
  for (const x of [-0.06, 0.06]) parts.push([new RoundedBoxGeometry(0.024, 0.012, 0.026, 2, 0.004), lidRot.clone().multiply(M4().makeTranslation(x, LH + 0.004, 0))]);
  g.add(new THREE.Mesh(merged(parts), shellMat));
  // 칸막이 트레이: 바닥판 + 칸막이(둥근 얇은 판)
  const trayParts = [[new RoundedBoxGeometry(W - 0.03, 0.008, D - 0.03, 2, 0.003), M4().makeTranslation(0, H - 0.035, 0)]];
  for (let i = 1; i < 5; i++) trayParts.push([new RoundedBoxGeometry(0.005, 0.03, D - 0.032, 1, 0.002), M4().makeTranslation(-W / 2 + (i * W) / 5, H - 0.018, 0)]);
  trayParts.push([new RoundedBoxGeometry(W - 0.032, 0.03, 0.005, 1, 0.002), M4().makeTranslation(0, H - 0.018, 0)]);
  trayParts.push([openBox(W - 0.026, 0.034, D - 0.026, 0.008), M4().makeTranslation(0, H - 0.022, 0)]);
  g.add(new THREE.Mesh(merged(trayParts), trayMat));
  // 칸마다 루어: 크랭크베이트(몸통 + 립 + 바늘 두 벌), 고무 웜(꼬불), 지그 머리, 봉돌
  const r = rng(5);
  const pal = ['#ff6a3d', '#f6d743', '#7ad0ff', '#c0ff6a', '#ff8ad0', '#ffffff', '#e04040', '#5ee07a', '#3f6fd8'];
  const bodies = [];
  const hooks = [];
  const worms = [];
  const colorize = (geo, hex, hex2 = null) => {
    const c1 = new THREE.Color(hex);
    const c2 = new THREE.Color(hex2 || hex);
    const p = geo.attributes.position;
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const k = hex2 ? THREE.MathUtils.clamp(p.getY(i) / 0.008 + 0.5, 0, 1) : 0;
      const cc = c1.clone().lerp(c2, k);
      col.set([cc.r, cc.g, cc.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return geo;
  };
  const treble = (x, y, z, s) => {
    for (let k = 0; k < 3; k++) {
      const h = new THREE.TorusGeometry(0.0034 * s, 0.0005, 4, 10, Math.PI * 1.25).rotateZ(Math.PI * 0.85).translate(0, -0.004 * s, 0).rotateY((k / 3) * TAU);
      hooks.push(h.translate(x, y, z));
    }
    hooks.push(new THREE.CylinderGeometry(0.0006, 0.0006, 0.006 * s, 5).translate(x, y - 0.002 * s, z));
  };
  const cell = (i) => [-W / 2 + ((i % 5) + 0.5) * (W / 5), H - 0.022, (i < 5 ? -1 : 1) * D * 0.23];
  const LS = 1.35; // 루어 크기(실물 5~7cm)
  for (let i = 0; i < 10; i++) {
    const [cx, cy, cz] = cell(i);
    const kind = i % 4;
    const yaw = (r() - 0.5) * 1.2;
    const m = M4().makeTranslation(cx, cy, cz).multiply(M4().makeRotationY(yaw + Math.PI / 2)).multiply(M4().makeScale(LS, LS, LS));
    if (kind === 0 || kind === 2) {
      // 크랭크베이트: 물고기 꼴 회전체(머리 +z), 등 짙고 배 밝게, 투명 립
      const b = latheZ([[0, -0.024], [0.004, -0.021], [0.0072, -0.012], [0.0078, 0.0], [0.0068, 0.012], [0.004, 0.019], [0, 0.021]], 14).scale(0.8, 1.1, 1);
      colorize(b, '#f4f1e8', pal[i % pal.length]);
      const lip = new THREE.CylinderGeometry(0.006, 0.006, 0.0008, 10, 1, false, 0, Math.PI).rotateX(-0.5).translate(0, -0.004, 0.022);
      colorize(lip, '#d8e8f0');
      bodies.push(b.applyMatrix4(m), lip.applyMatrix4(m));
      const v1 = new THREE.Vector3(0, -0.008, 0.006).applyMatrix4(m);
      const v2 = new THREE.Vector3(0, -0.006, -0.016).applyMatrix4(m);
      treble(v1.x, v1.y, v1.z, LS);
      treble(v2.x, v2.y, v2.z, LS);
    } else if (kind === 1) {
      // 고무 웜: 꼬불꼬불, 끝이 가는 관
      const pts = [];
      for (let k = 0; k <= 10; k++) pts.push(new THREE.Vector3(Math.sin(k * 0.9 + i) * 0.008, 0, -0.03 + k * 0.006).applyMatrix4(m));
      const tg = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 30, 0.0032 * LS, 6, false);
      worms.push(colorize(tg, pal[(i + 3) % pal.length]));
      const pts2 = [];
      for (let k = 0; k <= 8; k++) pts2.push(new THREE.Vector3(0.012 + Math.cos(k * 0.8) * 0.006, 0.001, -0.02 + k * 0.005 + Math.sin(k) * 0.003).applyMatrix4(m));
      worms.push(colorize(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts2), 24, 0.0026 * LS, 6, false), pal[(i + 5) % pal.length]));
    } else {
      // 지그 머리(납 + 고무 치마) 두 개
      for (const dz of [-0.012, 0.012]) {
        const head = new THREE.SphereGeometry(0.0055, 12, 8).translate(0, 0, dz + 0.008);
        colorize(head, pal[(i + 1) % pal.length]);
        bodies.push(head.applyMatrix4(m));
        for (let k = 0; k < 7; k++) {
          const a = (k / 7) * TAU;
          const st = new THREE.CylinderGeometry(0.0008, 0.0004, 0.018, 3).rotateX(Math.PI / 2).translate(Math.cos(a) * 0.003, Math.sin(a) * 0.003, dz - 0.004);
          worms.push(colorize(st, pal[(i + 2 + k) % pal.length]).applyMatrix4(m));
        }
        const hv = new THREE.Vector3(0, 0, dz + 0.008).applyMatrix4(m);
        hooks.push(new THREE.TorusGeometry(0.005 * LS, 0.0006, 4, 10, Math.PI * 1.2).rotateY(Math.PI / 2 + yaw).translate(hv.x, hv.y - 0.003, hv.z));
      }
    }
  }
  g.add(new THREE.Mesh(mergeGeometries(bodies.map((x) => (x.index ? x.toNonIndexed() : x)).map((x) => { for (const k of Object.keys(x.attributes)) if (!['position', 'normal', 'color'].includes(k)) x.deleteAttribute(k); return x; })),
    new THREE.MeshPhysicalMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05 })));
  g.add(new THREE.Mesh(mergeGeometries(worms.map((x) => (x.index ? x.toNonIndexed() : x)).map((x) => { for (const k of Object.keys(x.attributes)) if (!['position', 'normal', 'color'].includes(k)) x.deleteAttribute(k); return x; })),
    new THREE.MeshPhysicalMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.4, transmission: 0, sheen: 0.5, sheenColor: new THREE.Color('#ffffff') })));
  // 쇠붙이: 경첩(뒤 모서리 막대 + 마디), 걸쇠 두 개, 루어 바늘, 손잡이 고정쇠
  const hinge = latheZ([[0.0042, -W / 2 + 0.03], [0.0042, W / 2 - 0.03]], 12).rotateY(Math.PI / 2).translate(0, H + 0.001, -D / 2 - 0.002);
  const knuckles = [];
  for (let k = 0; k < 6; k++) {
    const x = -W / 2 + 0.05 + k * ((W - 0.1) / 5);
    knuckles.push([latheZ([[0.0058, -0.012], [0.0062, -0.01], [0.0062, 0.01], [0.0058, 0.012]], 14).rotateY(Math.PI / 2).translate(x, H + 0.001, -D / 2 - 0.002)]);
  }
  const latch = (x) => {
    const base = new RoundedBoxGeometry(0.034, 0.03, 0.006, 2, 0.002).translate(x, H - 0.014, D / 2 + 0.004);
    const flip = new RoundedBoxGeometry(0.028, 0.022, 0.004, 2, 0.0015).rotateX(0.25).translate(x, H - 0.02, D / 2 + 0.009);
    return [[base], [flip]];
  };
  g.add(new THREE.Mesh(merged([[hinge], ...knuckles, ...latch(-0.13), ...latch(0.13), ...hooks.map((h) => [h])]), metal));
  // 앞면 상표 스티커
  const label = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.049), new THREE.MeshPhysicalMaterial({ map: tackleLabelTex, roughness: 0.5, clearcoat: 0.6 }));
  label.position.set(0, H * 0.48, D / 2 + 0.0008);
  g.add(label);
  // 뚜껑 안쪽에 붙인 자(잡은 고기 재는 줄자 스티커)
  const ruler = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.05, 0.034).rotateX(Math.PI / 2).translate(0, LH - 0.0068, 0.05).applyMatrix4(lidRot),
    new THREE.MeshStandardMaterial({ map: rulerTex, roughness: 0.62, polygonOffset: true, polygonOffsetFactor: -1 }));
  g.add(ruler);
  // 뚜껑 손잡이(검은 고무, 뚜껑 겉면 가운데 = 열면 뒤쪽): 뚜껑 회전을 그대로 따릅니다
  const handle = sweep([new THREE.Vector3(-0.06, 0, 0), new THREE.Vector3(-0.05, 0.022, 0), new THREE.Vector3(0, 0.03, 0), new THREE.Vector3(0.05, 0.022, 0), new THREE.Vector3(0.06, 0, 0)],
    () => 0.007, () => 0.005, { seg: 20, ring: 10, up: new THREE.Vector3(0, 0, 1) });
  handle.translate(0, LH, 0);
  handle.applyMatrix4(lidRot);
  g.add(new THREE.Mesh(handle, std('#1d2226', 0.75)));
  // 바닥 접촉 그림자
  const sh = contactShadow(W * 1.35, D * 1.55, 0.8);
  sh.position.y = 0.002;
  g.add(sh);
  return g;
}

// 뜰채 그물코: 비스듬한 마름모 그물(검은 고무 코팅 줄)과 매듭. 투명한 바탕에 그려 alphaTest 로 구멍을 냅니다.
const netMeshTex = (() => {
  const t = tex(cv(128, 128, (g, W, H) => {
    g.clearRect(0, 0, W, H);
    g.lineCap = 'round';
    // 마름모 한 칸 = 타일 1/2. 대각선 두 방향 줄
    for (const [w, col] of [[6.5, 'rgba(12,14,13,.95)'], [3.2, 'rgba(58,64,58,1)']]) {
      g.lineWidth = w;
      g.strokeStyle = col;
      for (let k = -2; k <= 2; k++) {
        g.beginPath(); g.moveTo(k * (W / 2), 0); g.lineTo(k * (W / 2) + W, H); g.stroke();
        g.beginPath(); g.moveTo(k * (W / 2) + W, 0); g.lineTo(k * (W / 2), H); g.stroke();
      }
    }
    // 매듭: 줄이 엇갈리는 자리마다 작은 혹
    for (const [x, y] of [[0, 0], [W / 2, 0], [W, 0], [0, H / 2], [W / 2, H / 2], [W, H / 2], [0, H], [W / 2, H], [W, H], [W / 4, H / 4], [(3 * W) / 4, H / 4], [W / 4, (3 * H) / 4], [(3 * W) / 4, (3 * H) / 4]]) {
      const gr = g.createRadialGradient(x - 1.5, y - 1.5, 0, x, y, 7);
      gr.addColorStop(0, 'rgba(92,98,90,1)');
      gr.addColorStop(0.6, 'rgba(22,24,22,1)');
      gr.addColorStop(1, 'rgba(10,10,10,0)');
      g.fillStyle = gr;
      g.beginPath(); g.arc(x, y, 7, 0, TAU); g.fill();
    }
  }), true);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
})();
// EVA 손잡이 결(잔 구멍 + 얼룩)
const evaTex = tex(cv(128, 128, (g, W, H) => {
  g.fillStyle = '#9a9a9a';
  g.fillRect(0, 0, W, H);
  const r = rng(31);
  for (let i = 0; i < 900; i++) {
    const v = 110 + r() * 60;
    g.fillStyle = `rgba(${v},${v},${v},${0.25 + r() * 0.4})`;
    g.fillRect(r() * W, r() * H, 1 + r() * 1.5, 1 + r() * 1.5);
  }
  for (let i = 0; i < 260; i++) {
    g.fillStyle = `rgba(40,40,40,${0.25 + r() * 0.35})`;
    g.beginPath(); g.arc(r() * W, r() * H, 0.6 + r() * 0.9, 0, TAU); g.fill();
  }
}), false, [3, 6]);

// 선착장 왼쪽 구석에 세워 둔 뜰채: 두 마디 알루미늄 대(조임 고리), EVA 손잡이와 고무 마개,
// 물방울꼴 테와 이음쇠(요크), 테에서 처진 마름모 그물 자루. 재질별로 합쳐 4번에 그립니다.
export function makeNet() {
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: '#2b3036', metalness: 0.75, roughness: 0.32 });
  const rubber = std('#1c1e20', 0.85);
  // 대: 한 회전체(아래 굵은 마디 → 조임 고리 → 위 가는 마디 → 요크). 축 = y
  const Y_HOOP = 1.69; // 테 아래 끝
  const poleProf = [
    [0.0001, 0.0], [0.019, 0.0], [0.0215, 0.008], [0.022, 0.03], [0.0205, 0.045], // 고무 마개
    [0.0178, 0.05], [0.0178, 0.42], // 손잡이 속
    [0.0172, 0.44], [0.0172, 0.93], // 아래 마디
    [0.0205, 0.935], [0.0215, 0.945], [0.0215, 0.99], [0.0205, 1.0], [0.0145, 1.004], // 조임 고리(돌림 마디)
    [0.0142, 1.01], [0.0142, Y_HOOP - 0.09], // 위 마디
    [0.016, Y_HOOP - 0.085], [0.017, Y_HOOP - 0.06], [0.0215, Y_HOOP - 0.025], [0.027, Y_HOOP], [0.0235, Y_HOOP + 0.012], [0.0001, Y_HOOP + 0.016] // 요크
  ];
  const pole = new THREE.LatheGeometry(poleProf.map(([r, y]) => new THREE.Vector2(r, y)), 28);
  // 조임 고리 둘레의 잔 골(손으로 돌리는 미끄럼 막이)
  {
    const p = pole.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      if (y < 0.94 || y > 0.995) continue;
      const a = Math.atan2(p.getZ(i), p.getX(i));
      const k = 1 - 0.06 * (0.5 - 0.5 * Math.cos(14 * a));
      p.setX(i, p.getX(i) * k);
      p.setZ(i, p.getZ(i) * k);
    }
    pole.computeVertexNormals();
  }
  // 테: 물방울꼴(위가 넓고 아래 끝이 요크로 모임), 세로 평면(xy)
  const A = 0.235;
  const B = 0.29;
  const hc = Y_HOOP + B;
  const rim = (th) => new THREE.Vector3(A * Math.sin(th) * (0.42 + 0.58 * (1 + Math.cos(th)) / 2) * 1.12, hc - B * Math.cos(th), 0);
  const hoopPts = [];
  for (let i = 0; i < 64; i++) hoopPts.push(rim(Math.PI + (i / 64) * TAU));
  const hoop = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hoopPts, true), 140, 0.0072, 10, true);
  g.add(new THREE.Mesh(merged([[pole], [hoop]]), metal));
  // 손잡이: EVA(살짝 볼록한 두 토막) + 위 고무 띠
  const gripProf = [[0.0179, 0.045], [0.0235, 0.05], [0.0255, 0.08], [0.026, 0.2], [0.0245, 0.228], [0.0235, 0.232], [0.0245, 0.236], [0.026, 0.26], [0.0255, 0.39], [0.0235, 0.405], [0.0185, 0.41]];
  const grip = new THREE.LatheGeometry(gripProf.map(([r, y]) => new THREE.Vector2(r, y)), 28);
  const guv = grip.attributes.uv;
  for (let i = 0; i < guv.count; i++) guv.setY(i, grip.attributes.position.getY(i) * 2.4);
  g.add(new THREE.Mesh(grip, std('#3a3c3e', 0.95, { map: evaTex, bumpMap: evaTex, bumpScale: 1.5 })));
  // 그물 자루: 테 가장자리에서 시작해 테 면 바깥(+z)과 아래로 처집니다. u = 테 둘레, v = 깊이
  const NU = 56;
  const NV = 18;
  const pos = [];
  const uv = [];
  const idx = [];
  const C = new THREE.Vector3(0, hc, 0);
  const P = new THREE.Vector3();
  for (let j = 0; j <= NV; j++) {
    const t = j / NV;
    for (let i = 0; i <= NU; i++) {
      const th = Math.PI + (i / NU) * TAU;
      const R = rim(th);
      // 테에서 가운데로 모이며(끝은 둥근 바닥), 바깥으로 나오고, 무게로 아래로 처짐
      const shrink = 1 - Math.pow(t, 1.6) * 0.92;
      P.copy(R).sub(C).multiplyScalar(shrink).add(C);
      P.z += 0.34 * Math.sin(t * Math.PI * 0.5) * (1 - 0.15 * t);
      P.y -= 0.3 * t * t + 0.05 * t;
      // 천이 고르지 않게 주름
      const w = Math.sin(th * 5 + t * 3) * 0.012 * Math.sin(t * Math.PI);
      P.x += w;
      P.z += Math.cos(th * 3 - t * 2) * 0.01 * t;
      pos.push(P.x, P.y, P.z);
      uv.push((i / NU) * 18, t * 7);
    }
  }
  for (let j = 0; j < NV; j++) {
    for (let i = 0; i < NU; i++) {
      const a = j * (NU + 1) + i;
      idx.push(a, a + NU + 1, a + 1, a + 1, a + NU + 1, a + NU + 2);
    }
  }
  const bag = new THREE.BufferGeometry();
  bag.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  bag.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  bag.setIndex(idx);
  bag.computeVertexNormals();
  g.add(new THREE.Mesh(bag, new THREE.MeshStandardMaterial({ map: netMeshTex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.8, color: '#ffffff' })));
  // 요크 나사 + 바닥 고무 마개 테(쇠붙이와 다른 고무)
  const screw = new THREE.CylinderGeometry(0.006, 0.006, 0.006, 12).rotateX(Math.PI / 2).translate(0, Y_HOOP - 0.035, 0.019);
  const footRing = new THREE.TorusGeometry(0.0205, 0.0025, 6, 24).rotateX(Math.PI / 2).translate(0, 0.012, 0);
  g.add(new THREE.Mesh(merged([[screw], [footRing]]), rubber));
  // 바닥 접촉 그림자(마개 자리)
  const sh = contactShadow(0.16, 0.16, 0.7);
  sh.position.y = 0.002;
  g.add(sh);
  return g;
}

// ================================================================
// 낚싯대 + 릴 + 찌 (1인칭)
// ================================================================
export const ROD = { butt: -0.4, blank0: 0.15, tip: 1.85 };
const GUIDES = [0.04, 0.17, 0.32, 0.48, 0.64, 0.8, 0.92];
const GUIDE_R = [0.018, 0.012, 0.0085, 0.0068, 0.0056, 0.0048, 0.0042];
const GOFF = 1.75; // 가이드 고리 가운데가 블랭크 중심에서 떨어진 거리(고리 반지름 배)
const TIP_R = 0.0032; // 초릿대 끝 톱 가이드 고리
const NS = 40; // 블랭크 마디
const BLANK_R0 = 0.0095;
const BLANK_R1 = 0.003;
const NR = 12;
const Y0 = -0.085; // 릴 스풀 축 높이(릴 좌표)

// ---------- 모양 도우미 ----------
// 축이 z 인 회전체. prof: [[반지름, z], ...]. uv: u = 둘레, v = z(m) * vs (길이에 비례해 무늬가 늘어나지 않게)
function latheZ(prof, segs = 32, vs = 10) {
  const g = new THREE.LatheGeometry(prof.map(([r, z]) => new THREE.Vector2(Math.max(r, 1e-5), z)), segs);
  const p = g.attributes.position;
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, p.getY(i) * vs);
  g.rotateX(Math.PI / 2);
  // rotateX 로 z 가 위아래로 뒤집히지 않았는지: (r, z) 점이 z 자리에 그대로 옵니다.
  return g;
}
// 둘레 방향 골(널링·홈): z0~z1 사이 정점의 반지름을 n 번 출렁이게 합니다.
function knurl(g, n, depth, z0, z1, cx = 0, cy = 0) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i);
    if (z < z0 || z > z1) continue;
    const x = p.getX(i) - cx;
    const y = p.getY(i) - cy;
    const a = Math.atan2(y, x);
    const k = 1 - depth * (0.5 - 0.5 * Math.cos(n * a));
    p.setXY(i, cx + x * k, cy + y * k);
  }
  g.computeVertexNormals();
  return g;
}
// 곡선을 따라 둥근 사각(초타원) 단면을 쓸어 만든 부품. fw·fh(t) = 단면 반폭·반높이, up = 단면 '높이' 방향 기준
function sweep(pts, fw, fh, { seg = 16, ring = 14, up = new THREE.Vector3(0, 1, 0), sq = 0.55, caps = true } = {}) {
  const curve = new THREE.CatmullRomCurve3(pts);
  const pos = [];
  const uv = [];
  const idx = [];
  const T = new THREE.Vector3();
  const N = new THREE.Vector3();
  const B = new THREE.Vector3();
  const P = new THREE.Vector3();
  const ends = [];
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    curve.getPointAt(t, P);
    curve.getTangentAt(t, T);
    B.crossVectors(T, up);
    if (B.lengthSq() < 1e-10) B.set(1, 0, 0);
    B.normalize();
    N.crossVectors(B, T).normalize();
    const w = fw(t);
    const h = fh(t);
    if (i === 0 || i === seg) ends.push(P.clone());
    for (let j = 0; j <= ring; j++) {
      const a = (j / ring) * TAU;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const cx = Math.sign(c) * Math.pow(Math.abs(c), sq) * w;
      const sy = Math.sign(s) * Math.pow(Math.abs(s), sq) * h;
      pos.push(P.x + B.x * cx + N.x * sy, P.y + B.y * cx + N.y * sy, P.z + B.z * cx + N.z * sy);
      uv.push(j / ring, t);
    }
  }
  const W = ring + 1;
  for (let i = 0; i < seg; i++) {
    for (let j = 0; j < ring; j++) {
      const a = i * W + j;
      idx.push(a, a + W, a + 1, a + 1, a + W, a + W + 1);
    }
  }
  if (caps) {
    for (const [k, at] of [[0, 0], [1, seg]]) {
      const c = pos.length / 3;
      pos.push(ends[k].x, ends[k].y, ends[k].z);
      uv.push(0.5, k);
      for (let j = 0; j < ring; j++) {
        const a = at * W + j;
        if (k === 0) idx.push(c, a + 1, a);
        else idx.push(c, a, a + 1);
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
// 부품 uv 를 텍스처의 한 칸(u0~u1, v0~v1)으로 몰아 넣습니다(한 재질·한 텍스처로 여러 부품을 그리려고).
function uvInto(g, u0, u1, v0, v1) {
  const uv = g.attributes.uv;
  let a = Infinity;
  let b = -Infinity;
  let c = Infinity;
  let d = -Infinity;
  for (let i = 0; i < uv.count; i++) {
    a = Math.min(a, uv.getX(i));
    b = Math.max(b, uv.getX(i));
    c = Math.min(c, uv.getY(i));
    d = Math.max(d, uv.getY(i));
  }
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, u0 + ((uv.getX(i) - a) / (b - a || 1)) * (u1 - u0), v0 + ((uv.getY(i) - c) / (d - c || 1)) * (v1 - v0));
  }
  return g;
}

// ---------- 릴·대 텍스처 ----------
// 릴 몸통 도장: 왼쪽 절반은 짙은 건메탈(잔결), 오른쪽 절반은 옆판 로고(원형 배지)
const reelPaintTex = (() => {
  const r = rng(91);
  const c = cv(512, 256, (g, W, H) => {
    g.fillStyle = '#3b4049';
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 2600; i++) {
      const v = 44 + r() * 34;
      g.fillStyle = `rgba(${v},${v + 3},${v + 8},${0.35 + r() * 0.4})`;
      g.fillRect(r() * W * 0.5, r() * H, 1 + r() * 2, 1);
    }
    // 배지: 가는 은색 테, 가운데 이름, 아래 번호
    const cx = W * 0.75;
    const cy = H / 2;
    const gr = g.createRadialGradient(cx - 20, cy - 30, 10, cx, cy, 120);
    gr.addColorStop(0, '#4a515b');
    gr.addColorStop(1, '#2c3037');
    g.fillStyle = gr;
    g.fillRect(W / 2, 0, W / 2, H);
    g.strokeStyle = '#b9c0c8';
    g.lineWidth = 5;
    g.beginPath();
    g.arc(cx, cy, 108, 0, TAU);
    g.stroke();
    g.strokeStyle = 'rgba(185,192,200,.35)';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(cx, cy, 96, 0, TAU);
    g.stroke();
    g.fillStyle = '#e8ecf0';
    g.font = '400 50px Anton, Impact, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('RIPPLE', cx, cy - 8);
    g.font = '700 24px Pretendard, Arial, sans-serif';
    g.fillStyle = '#c9a24a';
    g.fillText('2500 · 6BB', cx, cy + 36);
    g.fillStyle = '#c9a24a';
    g.fillRect(cx - 64, cy + 16, 128, 3);
  });
  return tex(c);
})();
// 스풀에 감긴 줄: 가는 사선 줄무늬
const lineSpoolTex = (() => {
  const r = rng(17);
  return tex(cv(64, 256, (g, W, H) => {
    g.fillStyle = '#e9e5da';
    g.fillRect(0, 0, W, H);
    for (let y = 0; y < H; y += 2) {
      g.strokeStyle = `rgba(${150 + r() * 40},${145 + r() * 40},${130 + r() * 40},${0.25 + r() * 0.3})`;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(W, y + 6);
      g.stroke();
    }
  }), true, [1, 1]);
})();
// 코르크 손잡이: 링 이음매, 구멍(메움 자국), 결
const corkTex2 = (() => {
  const r = rng(3);
  const t = tex(cv(256, 512, (g, W, H) => {
    g.fillStyle = '#c9a36e';
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 5000; i++) {
      const v = r();
      g.fillStyle = `rgba(${110 + v * 70},${78 + v * 50},${40 + v * 30},${0.18 + r() * 0.35})`;
      g.fillRect(r() * W, r() * H, 1 + r() * 2.5, 1 + r() * 2);
    }
    // 메운 구멍(짙은 점)
    for (let i = 0; i < 140; i++) {
      const x = r() * W;
      const y = r() * H;
      const rr = 1 + Math.pow(r(), 2) * 5;
      g.fillStyle = `rgba(${70 + r() * 30},${45 + r() * 20},${22 + r() * 10},${0.55 + r() * 0.35})`;
      g.beginPath();
      g.ellipse(x, y, rr * (1 + r()), rr, r() * 3, 0, TAU);
      g.fill();
    }
    // 코르크 링 이음매(1.2cm 마다: v 1 = 10cm 기준 512px → 61px)
    for (let y = 0; y < H; y += 61.4) {
      g.fillStyle = 'rgba(95,64,34,.55)';
      g.fillRect(0, y, W, 1.5);
      g.fillStyle = 'rgba(255,235,200,.18)';
      g.fillRect(0, y + 1.5, W, 1);
    }
  }));
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
})();

// 블랭크 무늬(대마다): 카본 바탕, 가이드 자리 실감기(그 사람 색 + 금색 테), 손잡이 앞 이름 글씨
function blankTexture(color) {
  const W = 64;
  const H = 1024;
  const c = cv(W, H, (g) => {
    const v2y = (u) => (1 - u) * H;
    const base = g.createLinearGradient(0, 0, W, 0);
    base.addColorStop(0, '#20263a');
    base.addColorStop(0.5, '#1a1f2e');
    base.addColorStop(1, '#20263a');
    g.fillStyle = base;
    g.fillRect(0, 0, W, H);
    // 아주 옅은 카본 결
    g.strokeStyle = 'rgba(120,140,190,.07)';
    g.lineWidth = 1;
    for (let y = -W; y < H; y += 3) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(W, y + W * 0.6);
      g.stroke();
    }
    const band = (u, half, trim) => {
      const y0 = v2y(u + half);
      const y1 = v2y(u - half);
      g.fillStyle = color;
      g.fillRect(0, y0, W, y1 - y0);
      // 실 결(가로 줄)
      g.fillStyle = 'rgba(0,0,0,.18)';
      for (let y = y0; y < y1; y += 2) g.fillRect(0, y, W, 0.7);
      g.fillStyle = 'rgba(255,255,255,.12)';
      for (let y = y0 + 1; y < y1; y += 2) g.fillRect(0, y, W, 0.5);
      if (trim) {
        g.fillStyle = '#d6b25a';
        g.fillRect(0, y0 - 2, W, 1.6);
        g.fillRect(0, y1 + 0.4, W, 1.6);
      }
    };
    // 손잡이 쪽 장식 감기(블랭크 시작) + 가이드마다 감기
    band(0.012, 0.012, true);
    band(0.034, 0.004, true);
    for (const u of GUIDES) band(u, 0.0085, true);
    band(0.995, 0.006, false);
    // 이름 글씨: 둘레 u = 0(위쪽)에 세로로. 이음매를 넘어가므로 양쪽에 반씩 그립니다.
    for (const x0 of [0, W]) {
      g.save();
      g.translate(x0, v2y(0.095));
      g.rotate(-Math.PI / 2);
      // 블랭크 둘레 방향(u)이 화면에서 뒤집혀 보이므로 글자 높이 방향을 뒤집어 그립니다(낚시꾼 쪽에서 바로 읽힘).
      g.scale(1, -1);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = '#e9dcb4';
      g.font = '400 13px Anton, Impact, sans-serif';
      g.fillText('RIPPLE  BASS  SPECIAL', 0, 0);
      g.font = '600 9px Pretendard, Arial, sans-serif';
      g.fillStyle = 'rgba(233,220,180,.8)';
      g.fillText("6'2\"  M  10-20lb", 0, 13);
      g.restore();
    }
  });
  const t = tex(c);
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

// ---------- 공유 재질(색과 상관없는 것, 8벌이 같이 씀) ----------
const reelPaint = () => shared('reel-paint', () => new THREE.MeshPhysicalMaterial({ color: '#ffffff', map: reelPaintTex, metalness: 0.45, roughness: 0.36, clearcoat: 1, clearcoatRoughness: 0.12 }));
const chrome = () => shared('chrome', () => new THREE.MeshStandardMaterial({ color: '#e2e6ea', metalness: 1, roughness: 0.14 }));
const gunmetal = () => shared('gunmetal2', () => new THREE.MeshStandardMaterial({ color: '#3a3f47', metalness: 0.85, roughness: 0.27 }));
const insertMat = () => shared('guide-insert', () => new THREE.MeshStandardMaterial({ color: '#2b2f36', metalness: 0.3, roughness: 0.14 }));
const accentMat = (color) => new THREE.MeshStandardMaterial({ color, metalness: 0.7, roughness: 0.24 });

// 가이드 한 개(고리 반지름 1 기준, 크기는 인스턴스 배율로). 블랭크 중심 = 원점, 고리는 -y 쪽, z = 블랭크 방향
// 프레임(크롬): 바깥 고리 + 앞뒤 다리 + 블랭크 위에 눕는 발. 인서트(짙은 세라믹): 안쪽 고리.
const GUIDE_FRAME = (() => {
  const parts = [];
  parts.push([new THREE.TorusGeometry(1.0, 0.15, 6, 22).translate(0, -GOFF, 0)]);
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const legW = () => 0.13;
  // 고리 위쪽 양옆에서 뒤(손잡이 쪽) 발로 내려가는 두 다리, 앞쪽으로 짧은 다리 하나
  parts.push([sweep([V(0.42, -GOFF + 0.9, 0), V(0.3, -0.95, -0.55), V(0.12, -0.62, -1.25)], legW, legW, { seg: 5, ring: 5, sq: 1, caps: false })]);
  parts.push([sweep([V(-0.42, -GOFF + 0.9, 0), V(-0.3, -0.95, -0.55), V(-0.12, -0.62, -1.25)], legW, legW, { seg: 5, ring: 5, sq: 1, caps: false })]);
  parts.push([sweep([V(0, -GOFF + 1.0, 0.05), V(0, -0.85, 0.55), V(0, -0.62, 1.05)], legW, legW, { seg: 4, ring: 5, sq: 1, caps: false })]);
  // 발(납작한 판)
  const foot = (z0, z1) => sweep([V(0, -0.6, z0), V(0, -0.6, (z0 + z1) / 2), V(0, -0.6, z1)], (t) => 0.34 * Math.min(1, Math.sin(t * Math.PI) * 2.2), () => 0.07, { seg: 5, ring: 6, sq: 0.4 });
  parts.push([foot(-1.95, -1.05)]);
  parts.push([foot(0.95, 1.6)]);
  const g = merged(parts);
  g.userData.shared = true;
  return g;
})();
const GUIDE_INSERT = (() => {
  const g = new THREE.TorusGeometry(0.84, 0.1, 5, 22).translate(0, -GOFF, 0);
  g.userData.shared = true;
  return g;
})();

function makeReel(color) {
  const g = new THREE.Group(); // 로컬 z = 낚싯대 앞쪽, y = 위, x = 왼쪽
  const paint = reelPaint();
  const accent = accentMat(color);
  const metal = chrome();
  const T = (x, y, z) => M4().makeTranslation(x, y, z);
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const P = [0.02, 0.48, 0.02, 0.98]; // 도장 텍스처의 민무늬 칸
  const plain = (geo) => uvInto(geo, P[0], P[1], P[2], P[3]);

  // 기어 몸통: 옆으로 납작한 달걀꼴(회전체를 x 로 눌러서), 뒤 마개
  const body = latheZ([[0, -0.043], [0.008, -0.0428], [0.015, -0.041], [0.021, -0.037], [0.0262, -0.03], [0.0292, -0.02], [0.0304, -0.008],
    [0.0301, 0.004], [0.029, 0.012], [0.0268, 0.018], [0.0248, 0.021]], 32);
  body.scale(0.8, 1, 1);
  body.translate(0, Y0, 0);
  // 옆판: 살짝 볼록한 원판(왼쪽 = 핸들 반대쪽에 로고)
  const plate = (side) => {
    const c = new THREE.CircleGeometry(0.0205, 32);
    const p = c.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const rr = Math.hypot(p.getX(i), p.getY(i)) / 0.0205;
      p.setZ(i, 0.0026 * (1 - rr * rr));
    }
    c.computeVertexNormals();
    if (side > 0) {
      c.rotateY(Math.PI / 2);
      plain(c);
    } else {
      c.rotateY(-Math.PI / 2);
      // 로고 칸(오른쪽 절반). 바깥에서 보면 글씨가 바로 서도록
      const uv = c.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, 0.5 + uv.getX(i) * 0.5);
    }
    c.translate(side * 0.0236, Y0 + 0.001, -0.009);
    return c;
  };
  // 다리(몸통 위 → 릴 발): 몸통에서 넓게 올라와 좁아지며 앞으로 살짝 굽음
  const stem = sweep([V(0, Y0 + 0.02, -0.012), V(0, Y0 + 0.042, -0.009), V(0, -0.03, -0.004), V(0, -0.0165, 0.0)],
    (t) => 0.0062 - t * 0.0018, (t) => 0.0125 - t * 0.0055, { seg: 14, ring: 14, up: new THREE.Vector3(0, 0, 1), sq: 0.5 });
  // 릴 발(시트에 끼우는 판): 양 끝이 얇아지는 판
  const foot = sweep([V(0, -0.0138, -0.036), V(0, -0.0132, 0), V(0, -0.0138, 0.036)],
    (t) => 0.0062 * Math.min(1, 0.45 + Math.sin(t * Math.PI) * 1.2), (t) => 0.0016 + 0.0008 * Math.sin(t * Math.PI), { seg: 16, ring: 12, sq: 0.45 });
  // 로터: 몸통 앞 컵 + 양옆 팔
  const rotor = latheZ([[0.0236, 0.02], [0.0252, 0.022], [0.0258, 0.03], [0.0252, 0.037], [0.0232, 0.04], [0.016, 0.041], [0.0075, 0.042]], 32);
  rotor.translate(0, Y0, 0);
  const arm = (s) => sweep([V(s * 0.0245, Y0, 0.024), V(s * 0.03, Y0 + 0.002, 0.036), V(s * 0.0318, Y0 + 0.002, 0.05), V(s * 0.0322, Y0, 0.058)],
    (t) => 0.0034 - t * 0.0012, (t) => 0.0068 - t * 0.0026, { seg: 14, ring: 12, up: new THREE.Vector3(1, 0, 0), sq: 0.5 });
  // 드랙 손잡이: 홈 파인 둥근 마개
  const drag = knurl(latheZ([[0.0158, 0.0785], [0.0142, 0.0795], [0.0138, 0.081], [0.0138, 0.091], [0.0128, 0.094], [0.0085, 0.0957], [0, 0.096]], 36), 18, 0.12, 0.081, 0.0915);
  drag.translate(0, Y0, 0);
  g.add(new THREE.Mesh(merged([
    [plain(body)], [plate(1)], [plate(-1)], [plain(stem)], [plain(foot)], [plain(rotor)], [plain(arm(1))], [plain(arm(-1))], [plain(drag)]
  ]), paint));

  // 스풀(그 사람 색 알루미늄): 스커트 + 앞 턱. 감긴 줄은 따로
  const skirt = latheZ([[0.0242, 0.033], [0.0283, 0.0345], [0.0292, 0.038], [0.0292, 0.0455], [0.0286, 0.048], [0.0262, 0.0495], [0.0222, 0.0505]], 32);
  // 스커트에 가는 홈 두 줄
  {
    const p = skirt.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const z = p.getZ(i);
      if (Math.abs(z - 0.04) < 0.0006 || Math.abs(z - 0.0435) < 0.0006) {
        p.setXY(i, p.getX(i) * 0.985, p.getY(i) * 0.985);
      }
    }
    skirt.computeVertexNormals();
  }
  skirt.translate(0, Y0, 0);
  const lip = latheZ([[0.0222, 0.0725], [0.0258, 0.0731], [0.0266, 0.0748], [0.026, 0.077], [0.0175, 0.0785], [0.0158, 0.0786]], 32);
  lip.translate(0, Y0, 0);
  // 핸들 반대쪽 나사 마개
  const cap = latheZ([[0, 0], [0.0062, 0], [0.0068, 0.0022], [0.006, 0.0042], [0, 0.0046]], 28).rotateY(-Math.PI / 2).translate(-0.0236, Y0 - 0.0005, -0.009);
  // 옆판 둘레 장식 고리
  const trim = (s) => new THREE.TorusGeometry(0.0207, 0.0008, 4, 32).rotateY(Math.PI / 2).translate(s * 0.0238, Y0 + 0.001, -0.009);
  g.add(new THREE.Mesh(merged([[skirt], [lip], [cap], [trim(1)], [trim(-1)]]), accent));
  g.add(new THREE.Mesh(latheZ([[0.0212, 0.0505], [0.0224, 0.052], [0.0228, 0.062], [0.0224, 0.071], [0.0214, 0.0726]], 32, 1).translate(0, Y0, 0),
    shared('spool-line2', () => new THREE.MeshStandardMaterial({ color: '#ffffff', map: lineSpoolTex, roughness: 0.38 }))));

  // 베일(크롬 철사): 오른팔 끝에서 스풀 앞쪽 위를 돌아 왼팔 끝으로. 오른쪽 끝에 라인 롤러
  const bailPts = [];
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * Math.PI;
    bailPts.push(V(Math.cos(a) * 0.0335, Y0 + Math.sin(a) * 0.0335, 0.058 + Math.sin(a) * 0.0185));
  }
  const bail = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(bailPts), 32, 0.00135, 6, false);
  const roller = latheZ([[0.0032, -0.0045], [0.0036, -0.004], [0.0028, 0], [0.0036, 0.004], [0.0032, 0.0045]], 18).rotateY(0.35).translate(0.0334, Y0 - 0.0005, 0.0585);
  const pivot = (s) => latheZ([[0, -0.0022], [0.0042, -0.0022], [0.0045, 0], [0.0042, 0.0022], [0, 0.0022]], 20).rotateY(Math.PI / 2).translate(s * 0.0335, Y0, 0.058);
  // 옆판 나사(작은 둥근 머리 셋씩)
  const screws = [];
  for (const s of [1, -1]) {
    for (let k = 0; k < 3; k++) {
      const a = 0.9 + k * 2.1;
      screws.push([new THREE.SphereGeometry(0.0016, 10, 4, 0, TAU, 0, Math.PI / 2).scale(1, 0.5, 1).rotateZ(-s * Math.PI / 2).translate(s * 0.0249, Y0 + 0.001 + Math.sin(a) * 0.0172, -0.009 + Math.cos(a) * 0.0172)]);
    }
  }
  g.add(new THREE.Mesh(merged([[bail], [roller], [pivot(1)], [pivot(-1)], ...screws]), metal));

  // 핸들: 몸통 오른쪽(+x)으로 나온 축 → 납작한 팔 → 손잡이(그 사람 색). crank 의 x 축으로 돕니다.
  const crank = new THREE.Group();
  crank.position.set(0.034, Y0, -0.004);
  const shaft = latheZ([[0.0058, 0], [0.0062, 0.002], [0.0046, 0.004], [0.0042, 0.012], [0.0048, 0.0135]], 24).rotateY(Math.PI / 2).translate(-0.0105, 0, 0);
  const crankArm = sweep([V(0.004, 0, 0), V(0.0085, 0.02, 0), V(0.0128, 0.042, 0), V(0.0142, 0.058, 0)],
    () => 0.0026, (t) => 0.0058 - t * 0.0022, { seg: 14, ring: 12, up: new THREE.Vector3(0, 0, 1), sq: 0.5 });
  const knobPin = latheZ([[0.0024, 0], [0.0024, 0.006]], 12).rotateY(Math.PI / 2).translate(0.0142, 0.058, 0);
  crank.add(new THREE.Mesh(merged([[plain(shaft)], [plain(crankArm)], [plain(knobPin)]]), paint));
  // 손잡이: 둥근 T 손잡이(가운데 잘록)
  const knob = latheZ([[0.0028, 0], [0.0072, 0.0008], [0.0098, 0.004], [0.0104, 0.009], [0.0094, 0.0135], [0.0098, 0.018], [0.0102, 0.022],
    [0.0088, 0.0255], [0.004, 0.0272], [0, 0.0274]], 24).scale(1, 0.62, 1).rotateY(Math.PI / 2).translate(0.0182, 0.058, 0);
  crank.add(new THREE.Mesh(knob, accent));
  g.add(crank);
  g.userData.crank = crank;
  g.userData.spoolFront = new THREE.Vector3(0, Y0, 0.085);
  return g;
}

// 찌: 윗부분이 그 사람 색, 아랫부분 흰색, 가운데 검은 띠, 위로 솟은 안테나
export function makeBobber(color) {
  const g = new THREE.Group();
  const R = 0.042;
  const top = new THREE.MeshPhysicalMaterial({ color, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.06, emissive: color, emissiveIntensity: 0.12 });
  const white = shared('bobber-white', () => new THREE.MeshPhysicalMaterial({ color: '#f6f3ee', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 }));
  // 위 반구 + 안테나 끝(형광 꼭지)
  g.add(new THREE.Mesh(merged([
    [new THREE.SphereGeometry(R, 36, 14, 0, TAU, 0, Math.PI / 2)],
    [latheZ([[0.0062, -0.02], [0.0068, -0.017], [0.0068, 0.014], [0.0056, 0.019], [0, 0.0205]], 16).rotateX(-Math.PI / 2), M4().makeTranslation(0, R + 0.122, 0)]
  ]), top));
  // 아래 반구 + 안테나 대 + 아래 꼬리
  g.add(new THREE.Mesh(merged([
    [new THREE.SphereGeometry(R, 36, 14, 0, TAU, Math.PI / 2, Math.PI / 2)],
    [latheZ([[0.0058, -0.004], [0.0046, 0.0], [0.0044, 0.1], [0.0052, 0.104]], 14).rotateX(-Math.PI / 2), M4().makeTranslation(0, R + 0.004, 0)],
    [latheZ([[0.0062, 0], [0.0044, 0.008], [0.0026, 0.05], [0.0016, 0.054]], 12).rotateX(Math.PI / 2), M4().makeTranslation(0, -R + 0.004, 0)]
  ]), white));
  // 가운데 띠와 위·아래 황동 고리
  g.add(new THREE.Mesh(merged([
    [new THREE.CylinderGeometry(R * 1.014, R * 1.014, R * 0.16, 36, 1, true)],
    [new THREE.TorusGeometry(0.0062, 0.0011, 6, 14).rotateY(Math.PI / 2), M4().makeTranslation(0, -R - 0.056, 0)]
  ]), shared('bobber-band', () => std('#151515', 0.4))));
  g.userData.R = R;
  return g;
}

// 미끼: 바늘에 꿴 지렁이(물속에서 물고기가 코를 대는 것)
export function makeBait() {
  const g = new THREE.Group();
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.012, -0.018, 0.004), new THREE.Vector3(-0.004, -0.036, -0.006),
    new THREE.Vector3(0.014, -0.05, 0.002), new THREE.Vector3(0.004, -0.066, 0.01)
  ]);
  const worm = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.0042, 6, false), shared('bait', () => underwater(new THREE.MeshStandardMaterial({ color: '#b0473f', roughness: 0.45 }), 'bait')));
  const hook = new THREE.Mesh(new THREE.TorusGeometry(0.009, 0.0011, 5, 12, Math.PI * 1.3).rotateZ(-Math.PI * 0.8).translate(0, -0.03, 0),
    shared('bait-metal', () => underwater(new THREE.MeshStandardMaterial({ color: '#c9ced3', metalness: 1, roughness: 0.3 }), 'bait-metal')));
  g.add(worm, hook);
  return g;
}

// 한 사람 낚싯대. pose() 가 매 프레임 손 위치·방향·휨으로 블랭크를 다시 짓습니다(새 객체를 만들지 않음).
export function makeRod(color) {
  const root = new THREE.Group();
  const rod = new THREE.Group(); // 손잡이 쪽(곧은 부분). 로컬 z = 낚싯대 방향, x = 왼쪽, y = 위
  const accent = accentMat(color);
  const cork = shared('cork2', () => new THREE.MeshStandardMaterial({ color: '#ffffff', map: corkTex2, bumpMap: corkTex2, bumpScale: 0.5, roughness: 0.8 }));
  const seat = gunmetal();
  // 코르크: 뒤 손잡이(가운데가 살짝 불룩) + 앞 손잡이. v = z(m) * 5 → 텍스처 한 장 = 20cm
  rod.add(new THREE.Mesh(merged([
    [latheZ([[0.0134, -0.376], [0.0145, -0.362], [0.0151, -0.32], [0.0149, -0.24], [0.0139, -0.15], [0.0129, -0.085], [0.0124, -0.052]], 32, 5)],
    [latheZ([[0.0104, 0.066], [0.0114, 0.078], [0.0114, 0.12], [0.0104, 0.146], [0.0092, 0.156]], 32, 5)]
  ]), cork));
  // 릴 시트·끝마개(건메탈): 고무 끝마개, 뒤 후드, 몸통, 나사, 널링 고정 너트, 후크 키퍼
  const butt = latheZ([[0, -0.4015], [0.0085, -0.401], [0.0128, -0.399], [0.0146, -0.394], [0.0151, -0.386], [0.0148, -0.378], [0.0138, -0.376]], 32);
  const hoodR = latheZ([[0.0124, -0.052], [0.0131, -0.05], [0.0134, -0.044], [0.0128, -0.036], [0.0119, -0.031]], 32);
  const barrel = latheZ([[0.0115, -0.031], [0.0115, 0.022]], 32);
  const thread = knurl(latheZ([[0.0112, 0.022], [0.0116, 0.023], [0.0116, 0.034]], 40), 2, 0, 0, 0);
  const nut = knurl(latheZ([[0.0118, 0.034], [0.0131, 0.0355], [0.0134, 0.038], [0.0134, 0.052], [0.0131, 0.0555], [0.0122, 0.058], [0.0113, 0.0605], [0.0106, 0.066]], 48), 24, 0.05, 0.0385, 0.0515);
  const keeper = sweep([new THREE.Vector3(0, -0.0095, 0.196), new THREE.Vector3(0, -0.0145, 0.199), new THREE.Vector3(0, -0.0145, 0.207), new THREE.Vector3(0, -0.0092, 0.212)],
    () => 0.0009, () => 0.0009, { seg: 10, ring: 6, sq: 1, up: new THREE.Vector3(1, 0, 0) });
  rod.add(new THREE.Mesh(merged([[butt], [hoodR], [barrel], [thread], [nut], [keeper]]), seat));
  // 그 사람 색 장식 고리: 끝마개 띠, 뒤 손잡이 끝, 너트 앞, 감김 마개
  rod.add(new THREE.Mesh(merged([
    [latheZ([[0.0152, -0.389], [0.0154, -0.387], [0.0154, -0.383], [0.0152, -0.381]], 32)],
    [latheZ([[0.0126, -0.0545], [0.0129, -0.0535], [0.0129, -0.0505], [0.0126, -0.0495]], 32)],
    [latheZ([[0.0108, 0.0655], [0.0111, 0.0665], [0.0111, 0.0685], [0.0108, 0.0695]], 32)],
    [latheZ([[0.0094, 0.1555], [0.0098, 0.157], [0.0092, 0.166], [0.0084, 0.172]], 32)]
  ]), accent));
  const reel = makeReel(color);
  reel.position.z = 0.012;
  rod.add(reel);
  root.add(rod);

  // 블랭크: 휜 척추를 따라 다시 짓는 가는 관. 무늬(실감기·글씨)는 대마다 텍스처로.
  const blankGeo = new THREE.BufferGeometry();
  const RW = NR + 1; // 이음매를 위해 한 줄 더
  const bpos = new Float32Array((NS + 1) * RW * 3);
  const bnor = new Float32Array((NS + 1) * RW * 3);
  const buv = new Float32Array((NS + 1) * RW * 2);
  const bidx = [];
  for (let i = 0; i < NS; i++) {
    for (let j = 0; j < NR; j++) {
      const a = i * RW + j;
      const b = a + 1;
      const c = a + RW;
      const d = c + 1;
      bidx.push(a, c, b, b, c, d);
    }
  }
  for (let i = 0; i <= NS; i++) {
    for (let j = 0; j <= NR; j++) {
      const k = (i * RW + j) * 2;
      buv[k] = j / NR;
      buv[k + 1] = i / NS;
    }
  }
  blankGeo.setAttribute('position', new THREE.BufferAttribute(bpos, 3));
  blankGeo.setAttribute('normal', new THREE.BufferAttribute(bnor, 3));
  blankGeo.setAttribute('uv', new THREE.BufferAttribute(buv, 2));
  blankGeo.setIndex(bidx);
  const blank = new THREE.Mesh(blankGeo, new THREE.MeshPhysicalMaterial({ color: '#ffffff', map: blankTexture(color), roughness: 0.3, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05 }));
  blank.frustumCulled = false;
  root.add(blank);
  // 가이드 7개 + 톱 가이드: 프레임·인서트를 인스턴스 두 벌로(대 하나에 그리기 두 번)
  const NG = GUIDES.length + 1;
  const gFrame = new THREE.InstancedMesh(GUIDE_FRAME, chrome(), NG);
  const gIns = new THREE.InstancedMesh(GUIDE_INSERT, insertMat(), NG);
  for (const m of [gFrame, gIns]) {
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    root.add(m);
  }

  const st = {
    spine: Array.from({ length: NS + 1 }, () => new THREE.Vector3()),
    fr: Array.from({ length: NS + 1 }, () => ({ t: new THREE.Vector3(), n: new THREE.Vector3(), b: new THREE.Vector3() })),
    tip: new THREE.Vector3(),
    guideP: GUIDES.map(() => new THREE.Vector3()),
    spoolW: new THREE.Vector3(),
    side: new THREE.Vector3(), up: new THREE.Vector3(), d: new THREE.Vector3(),
    pull: new THREE.Vector3(), perp: new THREE.Vector3(), tip0: new THREE.Vector3(),
    m: new THREE.Matrix4(), s: new THREE.Vector3(), q: new THREE.Quaternion()
  };
  const Y = new THREE.Vector3(0, 1, 0);

  function setBasis(obj, x, y, z, pos) {
    st.m.makeBasis(x, y, z);
    obj.quaternion.setFromRotationMatrix(st.m);
    obj.position.copy(pos);
  }
  function guideAt(i, f, p, r) {
    st.m.makeBasis(f.b, f.n, f.t);
    st.q.setFromRotationMatrix(st.m);
    st.m.compose(p, st.q, st.s.setScalar(r));
    gFrame.setMatrixAt(i, st.m);
    gIns.setMatrixAt(i, st.m);
  }

  // hand: 손(릴 시트) 위치, dir: 낚싯대 방향(단위), bend: 휨(0~1.25), pullTo: 줄이 당기는 점(없으면 아래), spin: 릴 핸들 각
  function pose(hand, dir, bend, pullTo, spin) {
    const d = st.d.copy(dir).normalize();
    const side = st.side.crossVectors(Y, d);
    if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
    side.normalize();
    const up = st.up.crossVectors(d, side).normalize();
    setBasis(rod, side, up, d, hand);
    const Lb = ROD.tip - ROD.blank0;
    const tip0 = st.tip0.copy(hand).addScaledVector(d, ROD.tip);
    if (pullTo) st.pull.subVectors(pullTo, tip0).normalize();
    else st.pull.set(0, -1, 0);
    const perp = st.perp.copy(st.pull).addScaledVector(d, -st.pull.dot(d));
    const amt = Math.min(1.25, Math.max(0, bend));
    for (let i = 0; i <= NS; i++) {
      const u = i / NS;
      const s = ROD.blank0 + Lb * u;
      const p = st.spine[i].copy(hand).addScaledVector(d, s);
      p.addScaledVector(perp, amt * 0.62 * u * u);
      p.addScaledVector(up, -0.02 * u * u);
      p.addScaledVector(d, -amt * amt * 0.1 * u * u * u);
    }
    for (let i = 0; i <= NS; i++) {
      const f = st.fr[i];
      f.t.subVectors(st.spine[Math.min(NS, i + 1)], st.spine[Math.max(0, i - 1)]).normalize();
      f.n.copy(up).addScaledVector(f.t, -up.dot(f.t)).normalize();
      f.b.crossVectors(f.n, f.t);
    }
    for (let i = 0; i <= NS; i++) {
      const u = i / NS;
      const rad = BLANK_R0 * (1 - u) + BLANK_R1 * u;
      const f = st.fr[i];
      const c = st.spine[i];
      for (let j = 0; j <= NR; j++) {
        const a = (j / NR) * TAU;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const nx = f.n.x * ca + f.b.x * sa;
        const ny = f.n.y * ca + f.b.y * sa;
        const nz = f.n.z * ca + f.b.z * sa;
        const k = (i * RW + j) * 3;
        bpos[k] = c.x + nx * rad;
        bpos[k + 1] = c.y + ny * rad;
        bpos[k + 2] = c.z + nz * rad;
        bnor[k] = nx;
        bnor[k + 1] = ny;
        bnor[k + 2] = nz;
      }
    }
    blankGeo.attributes.position.needsUpdate = true;
    blankGeo.attributes.normal.needsUpdate = true;
    st.tip.copy(st.spine[NS]);
    for (let gi = 0; gi < GUIDES.length; gi++) {
      const fi = Math.round(GUIDES[gi] * NS);
      const f = st.fr[fi];
      guideAt(gi, f, st.spine[fi], GUIDE_R[gi]);
      st.guideP[gi].copy(st.spine[fi]).addScaledVector(f.n, -GUIDE_R[gi] * GOFF);
    }
    // 톱 가이드: 초릿대 끝에 아주 작은 고리
    guideAt(GUIDES.length, st.fr[NS], st.spine[NS], TIP_R);
    gFrame.instanceMatrix.needsUpdate = true;
    gIns.instanceMatrix.needsUpdate = true;
    reel.userData.crank.rotation.x = -spin;
    rod.updateMatrixWorld(true);
    st.spoolW.copy(reel.userData.spoolFront).applyMatrix4(reel.matrixWorld);
  }

  function dispose() {
    root.traverse((o) => {
      if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
      if (o.material && !o.material.userData.shared) {
        if (o.material.map && o.material === blank.material) o.material.map.dispose();
        o.material.dispose();
      }
    });
  }
  return { root, rod, reel, blank, st, pose, dispose };
}
