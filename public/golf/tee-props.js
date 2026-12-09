// 티잉 구역 소품: 스탠드 골프백(클럽·헤드커버·수건), 골프 카트, 홀 안내판, 티 꽂이.
// 경기 화면(scene-round.js)과 니어핀 화면(scene.js)이 티 옆에 놓아 스윙 화면 배경이 비어 보이지 않게 합니다.
// 같은 재질끼리 한 메시로 합쳐(Kit) 소품 하나가 그리기 호출 몇 번으로 끝납니다. 크기·바닥 원점은 예전과 같습니다.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const S = THREE.MeshStandardMaterial, P = THREE.MeshPhysicalMaterial;
const TAU = Math.PI * 2;

// 재질별로 지오메트리를 모아 메시 하나로 합칩니다
class Kit {
  constructor() { this.bins = new Map(); }
  add(mat, geo, p, r, s) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone(); // 같은 모양을 여러 번 놓아도 원본은 그대로
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (p || r || s) {
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(r ? r[0] : 0, r ? r[1] : 0, r ? r[2] : 0));
      const sc = s == null ? V3(1, 1, 1) : typeof s === 'number' ? V3(s, s, s) : V3(s[0], s[1], s[2]);
      g.applyMatrix4(new THREE.Matrix4().compose(p ? V3(p[0], p[1], p[2]) : V3(), q, sc));
    }
    if (!this.bins.has(mat)) this.bins.set(mat, []);
    this.bins.get(mat).push(g);
    return this;
  }
  // 다른 Kit 을 행렬 m4 로 옮겨 붙입니다
  merge(other, m4) {
    for (const [mat, list] of other.bins) for (const g of list) { if (m4) g.applyMatrix4(m4); if (!this.bins.has(mat)) this.bins.set(mat, []); this.bins.get(mat).push(g); }
    return this;
  }
  build(shadow = true) {
    const grp = new THREE.Group();
    for (const [mat, list] of this.bins) { const m = new THREE.Mesh(mergeGeometries(list, false), mat); m.castShadow = shadow && !mat.transparent; m.receiveShadow = true; grp.add(m); }
    return grp;
  }
}
const cyl = (r1, r2, h, n = 14, open = false) => new THREE.CylinderGeometry(r1, r2, h, n, 1, open);
const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const sph = (r, a = 14, b = 10) => new THREE.SphereGeometry(r, a, b);
const tor = (R, r, a = 8, b = 24, arc = TAU) => new THREE.TorusGeometry(R, r, a, b, arc);
function rod(a, b, r1, r2 = r1, n = 8) {
  const A = V3(...a), B = V3(...b), d = B.clone().sub(A);
  const g = cyl(r2, r1, d.length(), n);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), d.clone().normalize()));
  g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
  return g;
}
// 점들을 잇는 관(굽은 손잡이·다리·지붕 기둥)
function tube(pts, r, seg = 16, rad = 8) {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => V3(...p))), seg, r, rad);
}
// 회전체(r, y) 목록
function lathe(pr, n = 24) { return new THREE.LatheGeometry(pr.map(([r, y]) => new THREE.Vector2(r, y)), n); }
// 모서리가 둥근 상자(가방 주머니·카트 몸체)
function rbox(x, y, z, r = 0.03) {
  const sh = new THREE.Shape();
  const w = x / 2 - r, h = y / 2 - r;
  sh.absarc(w, h, r, 0, Math.PI / 2); sh.absarc(-w, h, r, Math.PI / 2, Math.PI); sh.absarc(-w, -h, r, Math.PI, Math.PI * 1.5); sh.absarc(w, -h, r, Math.PI * 1.5, Math.PI * 2);
  const g = new THREE.ExtrudeGeometry(sh, { depth: Math.max(0.001, z - r * 2), bevelEnabled: true, bevelThickness: r, bevelSize: r * 0.9, bevelSegments: 3, curveSegments: 6 });
  g.translate(0, 0, -(z - r * 2) / 2);
  return g;
}
// 옆모습(z, y) 다각형을 폭 w 로 밀어 낸 몸체. 모서리는 둥글게 깎습니다(카트 덮개). +x 가 폭 방향.
function profileBody(pts, w, bevel = 0.045) {
  const sh = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(sh, { depth: w - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, curveSegments: 12 });
  g.translate(0, 0, -(w - bevel * 2) / 2);
  g.rotateY(-Math.PI / 2);
  return g;
}
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
// 나뭇결(반복)
let GRAIN = null;
function grainTex() {
  if (GRAIN) return GRAIN;
  GRAIN = canvasTex(256, 512, (g, w, h) => {
    g.fillStyle = '#8a6440';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 90; i++) {
      const x = (i / 90) * w;
      g.strokeStyle = `rgba(${50 + (i * 37) % 40},${28 + (i * 13) % 20},12,${0.16 + ((i * 53) % 10) / 45})`;
      g.lineWidth = 0.8 + ((i * 7) % 3) * 0.7;
      g.beginPath();
      g.moveTo(x, 0);
      for (let y = 0; y <= h; y += 16) g.lineTo(x + Math.sin(y * 0.02 + i * 1.7) * 3 + Math.sin(y * 0.07 + i) * 1.2, y);
      g.stroke();
    }
    // 옹이 두 개
    for (const [x, y] of [[70, 140], [190, 380]]) {
      const r = g.createRadialGradient(x, y, 1, x, y, 14);
      r.addColorStop(0, 'rgba(40,22,10,.75)');
      r.addColorStop(1, 'rgba(40,22,10,0)');
      g.fillStyle = r;
      g.beginPath();
      g.ellipse(x, y, 8, 15, 0, 0, TAU);
      g.fill();
    }
  });
  GRAIN.wrapS = GRAIN.wrapT = THREE.RepeatWrapping;
  return GRAIN;
}
// 천 결 법선(가방 나일론): 가는 격자
let WEAVE = null;
function weaveNormal() {
  if (WEAVE) return WEAVE;
  WEAVE = canvasTex(128, 128, (g, w, h) => {
    const img = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const a = Math.sin((x / w) * TAU * 32) * 0.5;
      const b = Math.sin((y / h) * TAU * 32) * 0.5;
      const i = (y * w + x) * 4;
      img.data[i] = 128 + a * 34;
      img.data[i + 1] = 128 + b * 34;
      img.data[i + 2] = 255;
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }, false);
  WEAVE.wrapS = WEAVE.wrapT = THREE.RepeatWrapping;
  WEAVE.repeat.set(6, 6);
  return WEAVE;
}

// ───────── 스탠드 골프백 ─────────
// 몸통은 허리가 살짝 들어간 회전체, 위 테는 말린 가죽 테와 칸막이, 아래는 고무 받침. 앞 큰 주머니(상표·지퍼),
// 옆 공 주머니, 위 작은 주머니, 멜빵(어깨 패드), 손잡이, 수건, 두 다리(경첩·고무 발). 클럽: 헤드커버 우드 둘, 아이언 다섯, 퍼터.
export function makeGolfBag(color = '#ff5a5f') {
  const M = {
    body: new S({ color: 0x1b2433, roughness: 0.72, normalMap: weaveNormal(), normalScale: new THREE.Vector2(0.35, 0.35) }),
    accent: new S({ color, roughness: 0.6, normalMap: weaveNormal(), normalScale: new THREE.Vector2(0.3, 0.3) }),
    trim: new S({ color: 0x0c0e12, roughness: 0.55 }),
    white: new S({ color: 0xf3f1ea, roughness: 0.9 }),
    steel: new S({ color: 0xcfd3d9, metalness: 1, roughness: 0.22 }),
    shaft: new S({ color: 0xb4bac2, metalness: 1, roughness: 0.25 }),
    rubber: new S({ color: 0x101012, roughness: 0.92 }),
    logo: new S({ map: canvasTex(256, 256, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      g.fillStyle = '#ffffff';
      g.font = '400 92px Anton, Impact, sans-serif';
      g.textAlign = 'center';
      g.fillText('PCG', w / 2, 120);
      g.font = '700 26px Pretendard, sans-serif';
      g.fillText('TOUR STAFF', w / 2, 162);
      g.fillRect(40, 186, w - 80, 6);
    }), transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 }),
  };
  const K = new Kit();
  const H = 0.88;
  // 몸통(회전체)과 색 띠, 띠 테두리 실선
  K.add(M.body, lathe([[0.0, 0.03], [0.1, 0.03], [0.116, 0.06], [0.112, 0.3], [0.118, 0.6], [0.126, H - 0.02], [0.128, H + 0.02]], 30), [0, 0, 0]);
  K.add(M.accent, lathe([[0.1155, H * 0.44], [0.12, H * 0.55], [0.1225, H * 0.68]], 30));
  for (const y of [H * 0.44, H * 0.68]) K.add(M.trim, tor(y > 0.5 ? 0.1228 : 0.1158, 0.004, 6, 32), [0, y, 0], [Math.PI / 2, 0, 0]);
  // 위 테(말린 가죽)와 칸막이 넷, 아래 고무 받침(홈 세 줄)
  K.add(M.trim, tor(0.126, 0.02, 10, 32), [0, H + 0.025, 0], [Math.PI / 2, 0, 0]);
  K.add(M.trim, rod([-0.115, H + 0.03, 0], [0.115, H + 0.03, 0], 0.008, 0.008, 6));
  K.add(M.trim, rod([0, H + 0.03, -0.115], [0, H + 0.03, 0.115], 0.008, 0.008, 6));
  K.add(M.rubber, lathe([[0.0, 0.0], [0.1, 0.0], [0.12, 0.01], [0.122, 0.04], [0.116, 0.06]], 30));
  for (const y of [0.018, 0.03, 0.042]) K.add(M.trim, tor(0.1225, 0.0025, 4, 30), [0, y, 0], [Math.PI / 2, 0, 0]);
  // 앞 큰 주머니(색), 지퍼 테두리와 손잡이, 상표
  K.add(M.accent, rbox(0.19, 0.4, 0.08, 0.035), [0, 0.3, 0.112]);
  K.add(M.trim, tube([[-0.085, 0.13, 0.152], [-0.09, 0.3, 0.155], [-0.085, 0.47, 0.152], [0, 0.49, 0.154], [0.085, 0.47, 0.152]], 0.0035, 24, 5));
  K.add(M.steel, box(0.012, 0.03, 0.005), [0.085, 0.45, 0.156]);
  K.add(M.logo, new THREE.PlaneGeometry(0.15, 0.15), [0, 0.3, 0.1525]);
  // 위 작은 주머니(흰 줄), 옆 공 주머니 둘(지퍼)
  K.add(M.body, rbox(0.13, 0.19, 0.06, 0.025), [0, 0.68, 0.118]);
  K.add(M.white, rbox(0.11, 0.022, 0.006, 0.003), [0, 0.7, 0.149]);
  K.add(M.body, rbox(0.05, 0.28, 0.1, 0.024), [0.112, 0.33, 0.01]);
  K.add(M.body, rbox(0.05, 0.22, 0.09, 0.022), [-0.112, 0.3, 0.01]);
  K.add(M.trim, rod([0.138, 0.21, 0.01], [0.138, 0.45, 0.01], 0.003, 0.003, 4));
  K.add(M.trim, rod([-0.138, 0.21, 0.01], [-0.138, 0.39, 0.01], 0.003, 0.003, 4));
  // 멜빵(어깨 패드는 넓게 눌린 관), 버클, 손잡이
  K.add(M.trim, tube([[0.03, H - 0.02, -0.12], [0.06, H - 0.12, -0.21], [0.06, 0.62, -0.235], [0.05, 0.45, -0.22], [0.03, 0.3, -0.13]], 0.011, 20, 6));
  K.add(M.body, tube([[0.055, H - 0.13, -0.205], [0.062, 0.7, -0.236], [0.058, 0.56, -0.232]], 0.022, 12, 8), null, null, [1, 1, 0.5]);
  K.add(M.steel, box(0.03, 0.02, 0.006), [0.035, 0.31, -0.135]);
  K.add(M.trim, tube([[-0.045, H - 0.07, 0.122], [-0.02, H - 0.01, 0.168], [0.02, H - 0.01, 0.168], [0.045, H - 0.07, 0.122]], 0.012, 12, 6));
  // 수건(주름 진 천, 색 줄), 걸이 고리
  {
    const tw = new THREE.PlaneGeometry(0.13, 0.32, 8, 12);
    const q = tw.attributes.position;
    for (let i = 0; i < q.count; i++) q.setZ(i, Math.sin(q.getX(i) * 90) * 0.006 + Math.sin(q.getY(i) * 25) * 0.003);
    tw.computeVertexNormals();
    K.add(M.white, tw, [-0.135, 0.6, 0.075], [0, -1.1, 0.05]);
    K.add(M.accent, box(0.132, 0.025, 0.012), [-0.135, 0.49, 0.075], [0, -1.1, 0.05]);
    K.add(M.steel, tor(0.012, 0.0025, 5, 12), [-0.128, 0.78, 0.07], [0, -1.1, 0]);
  }
  // 클럽: 헤드커버 우드 둘(방울), 아이언 다섯(날·호젤·홈), 퍼터(말렛)
  const clubs = [
    { x: -0.06, z: -0.06, len: 0.34, kind: 'cover', tilt: [-0.1, 0, 0.12] },
    { x: 0.05, z: -0.07, len: 0.28, kind: 'cover', tilt: [-0.14, 0, -0.1] },
    { x: -0.07, z: 0.03, len: 0.2, kind: 'iron', tilt: [0.04, 0, 0.1], yaw: 0.3 },
    { x: -0.02, z: 0.06, len: 0.18, kind: 'iron', tilt: [0.1, 0, 0.03], yaw: 0.1 },
    { x: 0.04, z: 0.05, len: 0.17, kind: 'iron', tilt: [0.09, 0, -0.06], yaw: -0.2 },
    { x: 0.08, z: 0.0, len: 0.15, kind: 'iron', tilt: [0.02, 0, -0.12], yaw: -0.4 },
    { x: 0.0, z: -0.01, len: 0.14, kind: 'iron', tilt: [0, 0, 0], yaw: 0.6 },
    { x: 0.02, z: 0.09, len: 0.1, kind: 'putter', tilt: [0.14, 0, -0.02], yaw: 0 },
  ];
  const blade = (() => {
    const sh = new THREE.Shape();
    sh.moveTo(0, 0); sh.lineTo(0.074, 0.004); sh.quadraticCurveTo(0.082, 0.006, 0.08, 0.03); sh.quadraticCurveTo(0.074, 0.05, 0.05, 0.05); sh.lineTo(0.006, 0.036); sh.quadraticCurveTo(-0.004, 0.02, 0, 0);
    return new THREE.ExtrudeGeometry(sh, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.002, bevelSegments: 2, curveSegments: 6 });
  })();
  for (const c of clubs) {
    const sub = new Kit(), top = c.len;
    sub.add(M.shaft, cyl(0.0045, 0.005, top + 0.25, 10), [0, (top - 0.25) / 2, 0]);
    if (c.kind === 'cover') {
      // 니트 헤드커버: 둥근 머리 + 목 + 줄무늬 + 방울
      sub.add(M.accent, sph(1, 18, 12), [0, top + 0.02, 0.012], null, [0.052, 0.062, 0.064]);
      sub.add(M.white, lathe([[0.022, top - 0.11], [0.03, top - 0.06], [0.036, top - 0.02]], 16));
      sub.add(M.accent, tor(0.031, 0.006, 6, 16), [0, top - 0.06, 0], [Math.PI / 2, 0, 0]);
      sub.add(M.white, sph(0.022, 10, 8), [0, top + 0.09, 0.012], null, [1, 0.85, 1]);
    } else if (c.kind === 'putter') {
      sub.add(M.steel, rbox(0.1, 0.022, 0.05, 0.01), [0.02, top + 0.016, 0]);
      sub.add(M.white, box(0.002, 0.004, 0.03), [0.02, top + 0.028, 0]);
      sub.add(M.steel, cyl(0.006, 0.006, 0.03, 8), [0, top + 0.0, 0]);
    } else {
      sub.add(M.steel, cyl(0.0075, 0.0058, 0.045, 10), [0, top + 0.012, 0]);
      sub.add(M.steel, blade, [-0.004, top + 0.024, -0.004], [0, 0, -0.08]);
      sub.add(M.rubber, cyl(0.0058, 0.0058, 0.008, 10), [0, top - 0.012, 0]);
    }
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(c.tilt[0], c.yaw || 0, c.tilt[2]));
    K.merge(sub, new THREE.Matrix4().compose(V3(c.x, H + 0.03, c.z), q, V3(1, 1, 1)));
  }
  const body = K.build();
  // 뒤로 기대어 두 다리로 섭니다(가방 좌표의 −z 가 다리 쪽)
  const tilt = 0.36;
  const pivot = new THREE.Group();
  body.rotation.x = -tilt;
  pivot.add(body);
  const L = new Kit();
  const topP = V3(0, (H - 0.08) * Math.cos(tilt), -(H - 0.08) * Math.sin(tilt) - 0.1);
  L.add(M.trim, cyl(0.022, 0.022, 0.16, 12), [0, topP.y, topP.z + 0.01], [0, 0, Math.PI / 2]);
  for (const sx of [-1, 1]) {
    const foot = [sx * 0.26, 0.012, topP.z - 0.42];
    L.add(M.steel, rod([sx * 0.07, topP.y, topP.z], foot, 0.0075, 0.0068, 10));
    L.add(M.rubber, cyl(0.016, 0.019, 0.03, 10), [foot[0], 0.016, foot[2]]);
    // 다리를 펴는 철사(바닥 받침에서 다리까지)
    L.add(M.steel, rod([sx * 0.04, 0.05, -0.06], [sx * 0.2, 0.2, topP.z - 0.3], 0.0032, 0.0032, 5));
  }
  pivot.add(L.build());
  pivot.userData.setColor = (c) => M.accent.color.set(c);
  pivot.userData.dispose = () => { pivot.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); Object.values(M).forEach((m) => m.dispose()); M.logo.map.dispose(); };
  return pivot;
}

// ───────── 골프 카트 ─────────
// 옆모습을 밀어 낸 둥근 덮개(앞·뒤), 바닥 고무 매트, 두 칸 의자(박음질), 엉덩이 받이 손잡이, 계기판(컵걸이·점수판 집게),
// 운전대, 지붕(물받이 테)과 굽은 기둥, 앞 유리 틀, 전조등(크롬 테)·후미등, 번호·상표 스티커, 바퀴(트레드·5살 휠), 뒤 가방 둘.
let CART_DECAL = null;
export function makeGolfCart() {
  const M = {
    paint: new P({ color: 0xf2efe6, roughness: 0.32, clearcoat: 0.9, clearcoatRoughness: 0.15 }),
    trim: new S({ color: 0x1d3b2a, roughness: 0.45 }),
    seat: new S({ color: 0xd9c9a8, roughness: 0.78, normalMap: weaveNormal(), normalScale: new THREE.Vector2(0.25, 0.25) }),
    dark: new S({ color: 0x17191c, roughness: 0.65 }),
    tire: new S({ color: 0x101011, roughness: 0.93 }),
    hub: new S({ color: 0xd8dade, metalness: 1, roughness: 0.25 }),
    glass: new P({ color: 0xcfe6f0, roughness: 0.04, transparent: true, opacity: 0.28, metalness: 0, clearcoat: 1 }),
    light: new S({ color: 0xfff6d8, emissive: 0x6a5a30, roughness: 0.2 }),
    red: new S({ color: 0xb3161b, emissive: 0x3a0505, roughness: 0.3 }),
    bag: new S({ color: 0x26314a, roughness: 0.75, normalMap: weaveNormal(), normalScale: new THREE.Vector2(0.3, 0.3) }),
    steel: new S({ color: 0xcfd3d9, metalness: 1, roughness: 0.22 }),
    paper: new S({ color: 0xf4f1e6, roughness: 0.9 }),
  };
  if (!CART_DECAL) {
    CART_DECAL = canvasTex(512, 256, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      g.fillStyle = '#1d3b2a';
      g.font = '400 150px Anton, Impact, sans-serif';
      g.textAlign = 'center';
      g.fillText('07', w * 0.27, 175);
      g.font = '700 40px Pretendard, sans-serif';
      g.fillText('PCG', w * 0.72, 118);
      g.font = '600 26px Pretendard, sans-serif';
      g.fillText('GOLF CLUB', w * 0.72, 156);
      g.fillRect(w * 0.55, 172, w * 0.34, 5);
    });
  }
  M.decal = new S({ map: CART_DECAL, transparent: true, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -2 });
  const K = new Kit();
  // 바닥판과 고무 매트(가로 골)
  K.add(M.dark, rbox(1.1, 0.1, 2.2, 0.03), [0, 0.3, 0]);
  for (let i = 0; i < 9; i++) K.add(M.dark, box(0.9, 0.012, 0.018), [0, 0.356, 0.12 + i * 0.045]);
  // 앞 덮개: 옆모습(z, y) — 계기판 아래에서 둥근 코로 내려옵니다
  K.add(M.paint, profileBody([[0.5, 0.34], [1.16, 0.34], [1.24, 0.42], [1.25, 0.56], [1.18, 0.7], [0.98, 0.8], [0.74, 0.86], [0.5, 0.88]], 1.16, 0.05));
  // 뒤 몸체(짐칸)
  K.add(M.paint, profileBody([[-0.34, 0.34], [-1.18, 0.34], [-1.25, 0.42], [-1.24, 0.66], [-1.16, 0.74], [-0.42, 0.74], [-0.34, 0.66]], 1.16, 0.05));
  K.add(M.trim, box(1.18, 0.045, 2.32), [0, 0.37, 0]);
  // 범퍼(고무 + 크롬 띠)
  for (const z of [1.27, -1.27]) {
    K.add(M.dark, rbox(1.16, 0.11, 0.08, 0.035), [0, 0.38, z]);
    K.add(M.steel, box(1.0, 0.012, 0.01), [0, 0.39, z + Math.sign(z) * 0.042]);
  }
  // 전조등(크롬 테 + 렌즈), 후미등
  for (const sx of [-1, 1]) {
    K.add(M.steel, tor(0.062, 0.011, 8, 22), [sx * 0.36, 0.6, 1.235], [0, 0.18 * sx, 0]);
    K.add(M.light, sph(0.058, 18, 10), [sx * 0.36, 0.6, 1.222], null, [1, 1, 0.45]);
    K.add(M.red, rbox(0.12, 0.06, 0.02, 0.008), [sx * 0.42, 0.6, -1.245]);
  }
  // 의자: 두 칸 방석과 등받이(가장자리 심), 의자 밑 덮개, 엉덩이 받이 손잡이
  for (const sx of [-1, 1]) {
    K.add(M.seat, rbox(0.49, 0.13, 0.5, 0.05), [sx * 0.255, 0.79, -0.2]);
    K.add(M.trim, rod([sx * 0.255 - 0.23, 0.857, 0.04], [sx * 0.255 + 0.23, 0.857, 0.04], 0.006, 0.006, 5));
    K.add(M.seat, rbox(0.49, 0.4, 0.11, 0.05), [sx * 0.255, 1.06, -0.47], [-0.14, 0, 0]);
    K.add(M.steel, tube([[sx * 0.55, 0.78, -0.42], [sx * 0.57, 0.95, -0.4], [sx * 0.57, 0.95, -0.1], [sx * 0.55, 0.8, -0.04]], 0.012, 16, 8));
  }
  K.add(M.dark, box(1.04, 0.36, 0.44), [0, 0.56, -0.2]);
  // 계기판: 컵걸이 둘, 점수판 집게, 열쇠
  K.add(M.dark, rbox(1.0, 0.16, 0.12, 0.045), [0, 0.88, 0.52]);
  for (const sx of [0.18, 0.32]) K.add(M.trim, cyl(0.035, 0.03, 0.02, 14), [sx, 0.962, 0.53]);
  K.add(M.steel, box(0.16, 0.012, 0.03), [0.0, 0.97, 0.5], [0.3, 0, 0]);
  K.add(M.paper, box(0.14, 0.004, 0.2), [0.0, 1.02, 0.48], [1.1, 0, 0]);
  K.add(M.steel, cyl(0.008, 0.008, 0.03, 8), [-0.06, 0.92, 0.585], [Math.PI / 2, 0, 0]);
  // 운전대(테·살 셋·가운데), 기둥
  K.add(M.dark, rod([-0.26, 0.88, 0.5], [-0.26, 1.07, 0.31], 0.018));
  {
    const sw = new Kit();
    sw.add(M.dark, tor(0.15, 0.017, 10, 32));
    for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU + Math.PI / 2; sw.add(M.dark, rod([0, 0, 0], [Math.cos(a) * 0.14, Math.sin(a) * 0.14, 0], 0.01, 0.01, 6)); }
    sw.add(M.dark, cyl(0.04, 0.04, 0.035, 16), [0, 0, 0], [Math.PI / 2, 0, 0]);
    sw.add(M.steel, cyl(0.022, 0.022, 0.037, 16), [0, 0, 0], [Math.PI / 2, 0, 0]);
    K.merge(sw, new THREE.Matrix4().compose(V3(-0.26, 1.09, 0.29), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.9, 0, 0)), V3(1, 1, 1)));
  }
  // 지붕: 둥근 판(물받이 테), 굽은 앞 기둥·곧은 뒤 기둥
  K.add(M.paint, rbox(1.24, 0.06, 1.72, 0.028), [0, 1.87, -0.05]);
  K.add(M.trim, box(1.27, 0.025, 1.75), [0, 1.835, -0.05]);
  for (const sx of [-1, 1]) {
    K.add(M.dark, tube([[sx * 0.53, 0.82, 0.55], [sx * 0.55, 1.3, 0.64], [sx * 0.56, 1.7, 0.68], [sx * 0.56, 1.83, 0.66]], 0.02, 16, 8));
    K.add(M.dark, tube([[sx * 0.53, 0.72, -0.62], [sx * 0.55, 1.3, -0.74], [sx * 0.56, 1.83, -0.82]], 0.02, 12, 8));
  }
  // 앞 유리와 틀
  K.add(M.glass, box(1.04, 0.9, 0.008), [0, 1.36, 0.64], [-0.1, 0, 0]);
  K.add(M.dark, tube([[-0.53, 0.92, 0.6], [-0.535, 1.81, 0.69], [0.535, 1.81, 0.69], [0.53, 0.92, 0.6]], 0.01, 24, 5));
  K.add(M.dark, rod([-0.53, 0.92, 0.6], [0.53, 0.92, 0.6], 0.01, 0.01, 5));
  // 번호·상표 스티커(양옆·앞)
  for (const sx of [-1, 1]) K.add(M.decal, new THREE.PlaneGeometry(0.5, 0.25), [sx * 0.586, 0.6, 0.9], [0, sx * Math.PI / 2, 0]);
  K.add(M.decal, new THREE.PlaneGeometry(0.36, 0.18), [0, 0.7, 1.262], [-0.45, 0, 0]);
  // 뒤 가방 걸이: 가로대, 가방 둘(위 테·헤드커버·끈)
  K.add(M.steel, rod([-0.52, 1.02, -1.02], [0.52, 1.02, -1.02], 0.014));
  for (const sx of [-1, 1]) {
    const b = new Kit();
    b.add(M.bag, lathe([[0, 0], [0.11, 0], [0.122, 0.04], [0.118, 0.5], [0.13, 0.9]], 20));
    b.add(M.dark, tor(0.13, 0.018, 8, 22), [0, 0.9, 0], [Math.PI / 2, 0, 0]);
    b.add(M.dark, tor(0.124, 0.012, 6, 22), [0, 0.52, 0], [Math.PI / 2, 0, 0]);
    for (let i = 0; i < 4; i++) b.add(M.steel, cyl(0.005, 0.005, 0.32, 6), [(i - 1.5) * 0.045, 1.02, (i % 2) * 0.04 - 0.02], [0, 0, (i - 1.5) * 0.06]);
    for (let i = 0; i < 2; i++) b.add(i ? M.red : M.trim, sph(0.05, 14, 10), [(i - 0.5) * 0.1, 1.2, -0.03], null, [1, 1.15, 1.2]);
    K.merge(b, new THREE.Matrix4().compose(V3(sx * 0.27, 0.48, -0.98), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.2, 0, 0)), V3(1, 1, 1)));
  }
  // 바퀴: 둥근 어깨 타이어 + 트레드 블록, 접시 휠 + 살 다섯 + 가운데 마개
  const tireG = lathe([[0.13, -0.1], [0.19, -0.1], [0.222, -0.085], [0.232, -0.05], [0.232, 0.05], [0.222, 0.085], [0.19, 0.1], [0.13, 0.1]], 32);
  for (const sx of [-1, 1]) for (const z of [0.8, -0.78]) {
    const w = new Kit();
    w.add(M.tire, tireG);
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * TAU;
      for (const s2 of [-1, 1]) w.add(M.tire, box(0.012, 0.034, 0.042), [Math.cos(a) * 0.235, s2 * (0.03 + (i % 2) * 0.016), Math.sin(a) * 0.235], [0, -a, 0]);
    }
    w.add(M.hub, lathe([[0.0, 0.102], [0.06, 0.1], [0.12, 0.09], [0.135, 0.07], [0.135, 0.02]], 24));
    for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU; w.add(M.dark, box(0.075, 0.012, 0.028), [Math.cos(a) * 0.075, 0.1, Math.sin(a) * 0.075], [0, -a, 0]); }
    w.add(M.dark, cyl(0.03, 0.035, 0.02, 16), [0, 0.106, 0]);
    K.merge(w, new THREE.Matrix4().compose(V3(sx * 0.56, 0.235, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, -sx * Math.PI / 2)), V3(1, 1, 1)));
  }
  const g = K.build();
  g.userData.dispose = () => { g.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); Object.values(M).forEach((m) => m.dispose()); };
  return g;
}

// ───────── 홀 안내판 ─────────
// 모서리를 깎은 나무 기둥(피라미드 머리), 테 두른 판, 박공 지붕, 볼트, 기둥 밑 돌 받침. 판 그림은 캔버스(코스·번호·파·거리·티 색).
// canvas 를 주면(4:3) 그 그림을 판에 씁니다(코스 안내판: 작은 지도 포함).
export function makeHoleSign({ no = 1, par = 4, meters = 0, name = '', canvas = null } = {}) {
  const cv = canvas || document.createElement('canvas');
  if (!canvas) { cv.width = 1024; cv.height = 768; }
  const g = cv.getContext('2d');
  if (!canvas) {
  const bg = g.createLinearGradient(0, 0, 0, 768);
  bg.addColorStop(0, '#24553d'); bg.addColorStop(1, '#1a4230');
  g.fillStyle = bg; g.fillRect(0, 0, 1024, 768);
  // 파 낸 홈 테두리(밝은 선 + 그늘 선)
  g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 10; g.strokeRect(36, 36, 952, 696);
  g.strokeStyle = '#e9dfc0'; g.lineWidth = 7; g.strokeRect(30, 30, 952, 696);
  g.fillStyle = '#f3ecd2'; g.textAlign = 'center';
  g.font = '700 70px Pretendard, "Apple SD Gothic Neo", sans-serif';
  if (name) g.fillText(name, 512, 132);
  g.fillRect(140, 162, 744, 4);
  g.font = '400 400px Anton, Impact, sans-serif';
  g.fillText(String(no), 292, 600);
  g.font = '700 120px Pretendard, "Apple SD Gothic Neo", sans-serif';
  g.fillText(`PAR ${par}`, 730, 400);
  if (meters) { g.font = '700 98px Pretendard, "Apple SD Gothic Neo", sans-serif'; g.fillText(`${Math.round(meters)} m`, 730, 545); }
  // 티 색 점 셋
  [['#2a63d8', 640], ['#f4f4f0', 730], ['#e8433b', 820]].forEach(([c, x]) => { g.fillStyle = c; g.beginPath(); g.arc(x, 640, 22, 0, TAU); g.fill(); g.strokeStyle = 'rgba(0,0,0,.4)'; g.lineWidth = 3; g.stroke(); });
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const gt = grainTex();
  const wood = new S({ color: 0x9a6a42, map: gt, roughness: 0.82 });
  const dark = new S({ color: 0x3a2616, map: gt, roughness: 0.85 });
  const steel = new S({ color: 0x55585e, metalness: 0.9, roughness: 0.45 });
  const stone = new S({ color: 0x8d8a84, roughness: 0.95 });
  const K = new Kit();
  // 기둥: 모서리를 깎은 각재(돌출 + 모서리 깎기), 피라미드 머리
  const post = (() => {
    const sh = new THREE.Shape();
    const s = 0.045, c = 0.012;
    sh.moveTo(-s + c, -s); sh.lineTo(s - c, -s); sh.lineTo(s, -s + c); sh.lineTo(s, s - c); sh.lineTo(s - c, s); sh.lineTo(-s + c, s); sh.lineTo(-s, s - c); sh.lineTo(-s, -s + c);
    const e = new THREE.ExtrudeGeometry(sh, { depth: 1.5, bevelEnabled: false });
    e.rotateX(-Math.PI / 2);
    const uv = e.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * 0.7);
    return e;
  })();
  for (const sx of [-1, 1]) {
    K.add(wood, post, [sx * 0.55, 0, 0]);
    K.add(dark, cyl(0.001, 0.068, 0.07, 4), [sx * 0.55, 1.535, 0], [0, Math.PI / 4, 0]);
    K.add(stone, rbox(0.2, 0.08, 0.2, 0.025), [sx * 0.55, 0.02, 0]);
    for (const y of [0.74, 1.3]) K.add(steel, cyl(0.011, 0.011, 0.012, 10), [sx * 0.55, y, 0.05], [Math.PI / 2, 0, 0]);
  }
  // 판: 뒤판 + 네 변 테(둥근 모서리)
  K.add(dark, box(1.0, 0.72, 0.04), [0, 1.02, -0.005]);
  K.add(wood, rbox(1.12, 0.07, 0.07, 0.018), [0, 1.415, 0.0]);
  K.add(wood, rbox(1.12, 0.07, 0.07, 0.018), [0, 0.625, 0.0]);
  for (const sx of [-1, 1]) K.add(wood, rbox(0.07, 0.86, 0.07, 0.018), [sx * 0.5, 1.02, 0]);
  // 박공 지붕(두 장)과 용마루
  for (const s2 of [-1, 1]) K.add(dark, rbox(1.32, 0.022, 0.13, 0.008), [0, 1.54, s2 * 0.058], [s2 * 0.42, 0, 0]);
  K.add(dark, rbox(1.34, 0.03, 0.03, 0.01), [0, 1.565, 0]);
  const grp = K.build();
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.94, 0.705), new S({ map: tex, roughness: 0.55 }));
  face.position.set(0, 1.02, 0.017);
  face.receiveShadow = true;
  grp.add(face);
  grp.userData.dispose = () => { grp.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); tex.dispose(); [wood, dark, steel, stone].forEach((m) => m.dispose()); face.material.dispose(); };
  return grp;
}

// ───────── 티 꽂이 ─────────
export function makeTeePeg() {
  const m = new THREE.Mesh(new THREE.LatheGeometry([[0.0001, 0], [0.002, 0.004], [0.0024, 0.03], [0.004, 0.04], [0.0085, 0.046], [0.0095, 0.05], [0.006, 0.0495]].map(([r, y]) => new THREE.Vector2(r, y)), 16),
    new S({ color: 0xf2e9d0, roughness: 0.6 }));
  m.castShadow = true;
  return m;
}
export const TEE_PEG_H = 0.05;
