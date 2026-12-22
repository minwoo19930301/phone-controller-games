// 물건 3D 모델. 스캔 모델(Poly Haven CC0, glb)과 직접 만든 모델(공·마우스·헤드폰·머그·우산·곰 인형).
// 모두 '가장 긴 변 = 1', 바닥 y=0, 가로·앞뒤 가운데로 맞춰 돌려줍니다.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { itemOf } from './items.mjs';

const loader = new GLTFLoader();
const cache = new Map();
let seed = 5;
const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);

function canvasTex(w, h, draw, { srgb = true, repeat } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (repeat) t.repeat.set(...repeat);
  t.anisotropy = 8;
  return t;
}
const grain = (base, amp, n, r = 1.4) => (g, w, h) => {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) {
    const v = rnd() < 0.5 ? 0 : 255;
    g.fillStyle = `rgba(${v},${v},${v},${rnd() * amp})`;
    g.beginPath(); g.arc(rnd() * w, rnd() * h, rnd() * r + 0.4, 0, 7); g.fill();
  }
};
const std = (o) => new THREE.MeshStandardMaterial(o);
const phys = (o) => new THREE.MeshPhysicalMaterial(o);
const mesh = (g, m, p, r, s) => { const x = new THREE.Mesh(g, m); if (p) x.position.set(...p); if (r) x.rotation.set(...r); if (s) x.scale.set(...s); return x; };
const tube = (pts, r, seg = 64, rs = 16) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), seg, r, rs, false);

function ball() {
  const bump = canvasTex(512, 256, grain('#808080', 0.5, 9000, 1.3), { srgb: false, repeat: [3, 3] });
  const m = phys({ color: 0x0b52c9, roughness: 0.38, clearcoat: 0.35, clearcoatRoughness: 0.3, bumpMap: bump, bumpScale: 0.5 });
  return new THREE.Group().add(mesh(new THREE.SphereGeometry(0.5, 96, 64), m));
}

function mouse() {
  // 길이 방향(z, 앞이 -z) 단면을 이어 붙인 곡면
  const NU = 80, NV = 64, pos = [], uv = [], idx = [];
  const widthAt = (u) => 0.31 * Math.pow(Math.sin(Math.PI * (0.001 + u * 0.998)), 0.42) * (1 - 0.1 * Math.exp(-((u - 0.52) ** 2) / 0.03));
  const heightAt = (u) => 0.34 * Math.pow(Math.sin(Math.PI * (0.001 + u * 0.998)), 0.5) * (0.72 + 0.34 * Math.exp(-((u - 0.62) ** 2) / 0.09));
  for (let i = 0; i <= NU; i++) {
    const u = i / NU, w = widthAt(u), h = heightAt(u);
    for (let j = 0; j <= NV; j++) {
      const a = (j / NV) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      const x = w * Math.sign(c) * Math.pow(Math.abs(c), 0.8);
      const y = s > 0 ? h * Math.pow(s, 0.85) : 0.035 * s;
      pos.push(x, y + 0.04, u - 0.5);
      uv.push(0.5 + x / 0.66, u);
    }
  }
  for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
    const a = i * (NV + 1) + j, b = a + NV + 1;
    idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const seams = (base, line) => (x, w, h) => {
    grain(base, 0.05, 5000, 1)(x, w, h);
    const Y = (u) => h * (1 - u); // 캔버스 위 = v 1 = 뒤쪽
    x.strokeStyle = line; x.lineWidth = 5; x.lineCap = 'round';
    x.beginPath(); x.moveTo(w / 2, Y(0)); x.lineTo(w / 2, Y(0.4)); x.stroke();
    x.beginPath(); x.moveTo(w * 0.04, Y(0.36)); x.quadraticCurveTo(w / 2, Y(0.47), w * 0.96, Y(0.36)); x.stroke();
  };
  const body = phys({ map: canvasTex(512, 768, seams('#34373d', '#08090b')), bumpMap: canvasTex(512, 768, seams('#909090', '#000000'), { srgb: false }), bumpScale: 2, roughness: 0.46, clearcoat: 0.25, clearcoatRoughness: 0.45, side: THREE.DoubleSide });
  const group = new THREE.Group().add(mesh(g, body));
  group.rotation.y = 2.45; // 휠 쪽이 보이게
  const rubber = std({ color: 0x0d0e10, roughness: 0.85 });
  const zw = -0.28, yw = heightAt(0.22) + 0.012;
  group.add(mesh(new THREE.BoxGeometry(0.075, 0.03, 0.17), std({ color: 0x07080a, roughness: 0.6 }), [0, yw - 0.005, zw]));
  const wheel = new THREE.Group(); wheel.position.set(0, yw - 0.012, zw);
  wheel.add(mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.045, 40), rubber, null, [0, 0, Math.PI / 2]));
  for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; wheel.add(mesh(new THREE.BoxGeometry(0.047, 0.006, 0.006), std({ color: 0x2b2e33, roughness: 0.6 }), [0, Math.cos(a) * 0.062, Math.sin(a) * 0.062], [a, 0, 0])); }
  group.add(wheel);
  group.add(mesh(new THREE.CapsuleGeometry(0.014, 0.12, 6, 16), std({ color: 0x9aa0aa, metalness: 0.9, roughness: 0.3 }), [-0.292, 0.14, 0.02], [Math.PI / 2, 0, 0]));
  return new THREE.Group().add(group);
}

function mug() {
  const v = (x, y) => new THREE.Vector2(x, y);
  const outer = [v(0, 0.012), v(0.27, 0.012), v(0.285, 0), v(0.31, 0), v(0.325, 0.02), v(0.335, 0.08), v(0.345, 0.4), v(0.352, 0.74), v(0.35, 0.765), v(0.335, 0.775), v(0.318, 0.765), v(0.314, 0.74), v(0.305, 0.4), v(0.295, 0.1), v(0.26, 0.065), v(0, 0.065)];
  const glaze = canvasTex(1024, 512, (g, w, h) => {
    g.fillStyle = '#e8e1d2'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(70,50,35,${0.25 + rnd() * 0.6})`; g.beginPath(); g.ellipse(rnd() * w, rnd() * h, 0.5 + rnd() * 1.8, 0.5 + rnd() * 1.4, rnd() * 3, 0, 7); g.fill(); }
  });
  const m = phys({ map: glaze, roughness: 0.22, clearcoat: 0.9, clearcoatRoughness: 0.12, side: THREE.DoubleSide });
  const g = new THREE.Group();
  g.add(mesh(new THREE.LatheGeometry(outer, 96), m));
  g.add(mesh(tube([[0.33, 0.62, 0], [0.47, 0.63, 0], [0.545, 0.5, 0], [0.52, 0.3, 0], [0.42, 0.2, 0], [0.325, 0.18, 0]], 0.045), m));
  g.add(mesh(new THREE.CircleGeometry(0.306, 64), phys({ color: 0x23100a, roughness: 0.08, clearcoat: 1 }), [0, 0.6, 0], [-Math.PI / 2, 0, 0]));
  const rim = std({ color: 0x8a6a4c, roughness: 0.5 });
  g.add(mesh(new THREE.TorusGeometry(0.335, 0.012, 12, 96), rim, [0, 0.766, 0], [Math.PI / 2, 0, 0]));
  return g;
}

function headphones() {
  const leatherBump = canvasTex(256, 256, grain('#808080', 0.55, 3500, 2), { srgb: false, repeat: [4, 2] });
  const leather = phys({ color: 0x3a2b23, roughness: 0.55, bumpMap: leatherBump, bumpScale: 1.4, sheen: 0.3, sheenColor: 0x806050 });
  const shell = phys({ color: 0xd9d3c7, roughness: 0.32, clearcoat: 0.5 });
  const metal = std({ color: 0xc8c9cc, metalness: 1, roughness: 0.28 });
  const g = new THREE.Group();
  const arc = (r, lift, from = 0.02, to = 0.98) => Array.from({ length: 17 }, (_, i) => { const a = Math.PI * (from + ((to - from) * i) / 16); return [-Math.cos(a) * r, 0.42 + Math.sin(a) * lift, 0]; });
  g.add(mesh(tube(arc(0.4, 0.5), 0.022, 96), metal));
  const pad = mesh(tube(arc(0.395, 0.49, 0.22, 0.78), 0.05, 64, 20), leather, [0, 0, 0], null, [1, 1, 1.35]);
  g.add(pad);
  for (const s of [-1, 1]) {
    const cup = new THREE.Group(); cup.position.set(s * 0.39, 0.26, 0); cup.rotation.z = s * 0.08;
    const prof = [[0, 0.085], [0.12, 0.082], [0.19, 0.065], [0.215, 0.035], [0.22, -0.02], [0.205, -0.05], [0, -0.05]].map(([x, y]) => new THREE.Vector2(x, y));
    cup.add(mesh(new THREE.LatheGeometry(prof, 64), shell, null, [0, 0, -s * Math.PI / 2], [1.15, 1, 1]));
    cup.add(mesh(new THREE.TorusGeometry(0.145, 0.072, 28, 64), leather, [-s * 0.085, 0, 0], [0, Math.PI / 2, 0], [1, 1.14, 0.85]));
    cup.add(mesh(new THREE.CircleGeometry(0.13, 48), std({ color: 0x121212, roughness: 1 }), [-s * 0.075, 0, 0], [0, -s * Math.PI / 2, 0]));
    cup.add(mesh(new THREE.TorusGeometry(0.135, 0.008, 10, 64), metal, [s * 0.086, 0, 0], [0, Math.PI / 2, 0]));
    cup.add(mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.05, 24), metal, [s * 0.02, 0.24, 0]));
    g.add(cup);
    g.add(mesh(tube([[s * 0.4, 0.47, 0], [s * 0.425, 0.4, 0.09], [s * 0.43, 0.28, 0.16]], 0.016, 24, 10), metal));
    g.add(mesh(tube([[s * 0.4, 0.47, 0], [s * 0.425, 0.4, -0.09], [s * 0.43, 0.28, -0.16]], 0.016, 24, 10), metal));
  }
  return g;
}

function umbrella() {
  const N = 8, RINGS = 20, SUB = 12;
  const weave = canvasTex(512, 512, (x, w, h) => {
    x.fillStyle = '#b4232f'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < w; i += 3) { x.fillStyle = `rgba(255,255,255,${rnd() * 0.09})`; x.fillRect(i, 0, 1, h); x.fillStyle = `rgba(0,0,0,${rnd() * 0.12})`; x.fillRect(0, i, w, 1); }
  }, { repeat: [2, 2] });
  const cloth = phys({ map: weave, roughness: 0.55, sheen: 0.5, sheenColor: 0xff8088, side: THREE.DoubleSide });
  const metal = std({ color: 0xbfc2c8, metalness: 1, roughness: 0.3 });
  const wood = std({ map: canvasTex(128, 512, (x, w, h) => { x.fillStyle = '#7a4a24'; x.fillRect(0, 0, w, h); for (let i = 0; i < 90; i++) { x.strokeStyle = `rgba(30,14,4,${rnd() * 0.45})`; x.lineWidth = rnd() * 3; const px = rnd() * w; x.beginPath(); x.moveTo(px, 0); x.bezierCurveTo(px + rnd() * 16 - 8, h / 3, px + rnd() * 16 - 8, h * 0.66, px, h); x.stroke(); } }), roughness: 0.35 });
  const top = new THREE.Group();
  const R = 0.5, H = 0.24;
  const point = (panel, s, t) => { // t: 꼭대기 0 → 가장자리 1
    const a0 = (panel / N) * Math.PI * 2, a1 = ((panel + 1) / N) * Math.PI * 2;
    const x = Math.cos(a0) * (1 - s) + Math.cos(a1) * s, z = Math.sin(a0) * (1 - s) + Math.sin(a1) * s;
    const sag = Math.sin(Math.PI * s);
    const rr = R * Math.sin(t * Math.PI * 0.46) / Math.sin(Math.PI * 0.46);
    const y = H * (1 - Math.pow(t, 1.9)) + sag * 0.035 * t * t * t - sag * 0.012 * Math.sin(Math.PI * t);
    return [x * rr * (1 - sag * 0.025 * t), y, z * rr * (1 - sag * 0.025 * t)];
  };
  for (let p = 0; p < N; p++) {
    const pos = [], uv = [], idx = [];
    for (let i = 0; i <= RINGS; i++) for (let j = 0; j <= SUB; j++) { pos.push(...point(p, j / SUB, i / RINGS)); uv.push(j / SUB, i / RINGS); }
    for (let i = 0; i < RINGS; i++) for (let j = 0; j < SUB; j++) { const a = i * (SUB + 1) + j, b = a + SUB + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    top.add(mesh(g, cloth));
    const rib = Array.from({ length: 9 }, (_, i) => point(p, 0, i / 8));
    top.add(mesh(tube(rib, 0.0045, 32, 8), metal));
    top.add(mesh(new THREE.SphereGeometry(0.01, 12, 8), metal, rib[8]));
  }
  top.add(mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.72, 16), metal, [0, -0.1, 0]));
  top.add(mesh(new THREE.ConeGeometry(0.018, 0.07, 16), metal, [0, H + 0.035, 0]));
  top.add(mesh(tube([[0, -0.38, 0], [0, -0.5, 0], [0.012, -0.55, 0], [0.05, -0.575, 0], [0.09, -0.55, 0], [0.095, -0.5, 0]], 0.022, 48, 20), wood));
  top.add(mesh(new THREE.SphereGeometry(0.022, 16, 12), wood, [0.095, -0.5, 0]));
  top.add(mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.02, 24), metal, [0, -0.385, 0]));
  // 펼친 채 살 끝과 손잡이로 바닥에 비스듬히 누워 있게
  top.rotation.set(0.95, 0, 0.12);
  return new THREE.Group().add(top);
}

function teddy() {
  const parts = [];
  const add = (r, p, s, e = [0, 0, 0]) => {
    const g = new THREE.SphereGeometry(r, 40, 28);
    g.scale(...s); g.rotateX(e[0]); g.rotateY(e[1]); g.rotateZ(e[2]); g.translate(...p);
    parts.push(g);
  };
  add(0.21, [0, 0.27, 0], [1, 1.18, 0.9]);
  add(0.19, [0, 0.62, 0.02], [1.06, 0.96, 0.95]);
  for (const s of [-1, 1]) {
    add(0.075, [s * 0.15, 0.78, 0.0], [1, 1, 0.55]);
    add(0.085, [s * 0.24, 0.33, 0.07], [0.95, 1.75, 0.95], [-0.45, 0, s * 0.55]);
    add(0.105, [s * 0.16, 0.095, 0.19], [0.95, 0.92, 1.7], [0, s * 0.35, 0]);
  }
  const base = mergeGeometries(parts);
  const fur = canvasTex(256, 256, (g, w, h) => { grain('#8d5a2e', 0.35, 3000, 2.2)(g, w, h); }, { repeat: [3, 2] });
  const strands = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 7000; i++) { const v = 70 + rnd() * 185; g.fillStyle = `rgb(${v},${v},${v})`; g.beginPath(); g.arc(rnd() * w, rnd() * h, 0.9 + rnd(), 0, 7); g.fill(); }
  }, { srgb: false, repeat: [5, 3] });
  const g = new THREE.Group();
  g.add(mesh(base, std({ map: fur, roughness: 1 })));
  const SHELLS = 14, LEN = 0.026;
  const P = base.attributes.position, Nn = base.attributes.normal;
  for (let k = 1; k <= SHELLS; k++) {
    const t = k / SHELLS, s = base.clone(), q = s.attributes.position;
    for (let i = 0; i < q.count; i++) q.setXYZ(i, P.getX(i) + Nn.getX(i) * LEN * t, P.getY(i) + Nn.getY(i) * LEN * t - LEN * 0.35 * t * t, P.getZ(i) + Nn.getZ(i) * LEN * t);
    const col = new THREE.Color(0x7d4c24).lerp(new THREE.Color(0xc99663), t);
    g.add(mesh(s, std({ color: col, roughness: 1, alphaMap: strands, alphaTest: 0.25 + t * 0.6 })));
  }
  const muzzle = phys({ color: 0xd9b48a, roughness: 0.9, sheen: 1, sheenColor: 0xfff0d8 });
  g.add(mesh(new THREE.SphereGeometry(0.085, 32, 24), muzzle, [0, 0.575, 0.185], null, [1.1, 0.82, 0.8]));
  const black = phys({ color: 0x120c0a, roughness: 0.12, clearcoat: 1 });
  g.add(mesh(new THREE.SphereGeometry(0.032, 24, 16), black, [0, 0.603, 0.258], null, [1.3, 0.85, 0.8]));
  for (const s of [-1, 1]) {
    g.add(mesh(new THREE.SphereGeometry(0.025, 24, 16), black, [s * 0.078, 0.672, 0.205]));
    g.add(mesh(new THREE.SphereGeometry(0.066, 32, 20), muzzle, [s * 0.219, 0.092, 0.352], [0, s * 0.35, 0], [1, 0.92, 0.5])); // 발바닥
  }
  g.add(mesh(tube([[0, 0.578, 0.255], [0, 0.545, 0.25], [-0.025, 0.532, 0.243]], 0.005, 12, 6), black));
  g.add(mesh(tube([[0, 0.545, 0.25], [0.025, 0.532, 0.243]], 0.005, 8, 6), black));
  const ribbon = phys({ color: 0x1f5f8b, roughness: 0.4, sheen: 0.6 });
  g.add(mesh(new THREE.TorusGeometry(0.145, 0.02, 16, 64), ribbon, [0, 0.47, 0.012], [Math.PI / 2 + 0.12, 0, 0], [1, 0.9, 1]));
  for (const s of [-1, 1]) g.add(mesh(new THREE.ConeGeometry(0.04, 0.09, 20), ribbon, [s * 0.042, 0.455, 0.185], [0, 0, s * Math.PI / 2], [1, 1, 0.45]));
  g.add(mesh(new THREE.SphereGeometry(0.022, 16, 12), ribbon, [0, 0.455, 0.19]));
  return g;
}

/** 책 세 권을 눕혀 비스듬히 쌓습니다 */
function pile(scene) {
  scene.updateMatrixWorld(true);
  const books = [];
  scene.traverse((o) => { if (o.isMesh) books.push(o); });
  const groups = new Map(); // 책 한 권이 여러 조각(표지·종이)일 수 있음
  for (const m of books) { const k = m.parent === scene ? m : m.parent; (groups.get(k) || groups.set(k, []).get(k)).push(m); }
  let y = 0, i = 0;
  const out = new THREE.Group();
  for (const [node] of groups) {
    const b = new THREE.Box3().setFromObject(node, true), c = b.getCenter(new THREE.Vector3()), size = b.getSize(new THREE.Vector3());
    const inner = node.clone(); inner.position.sub(c);
    const flat = new THREE.Group().add(inner); flat.rotation.z = Math.PI / 2; // 옆으로 눕힘
    const turn = new THREE.Group().add(flat); turn.rotation.y = [-0.12, 0.2, -0.32][i++ % 3];
    turn.position.y = y + size.x / 2; y += size.x + 0.001;
    out.add(turn);
  }
  scene.clear(); scene.add(out);
}

const BUILD = { ball, mouse, mug, headphones, umbrella, teddy };

/** 가장 긴 변 1, 바닥 0, 가운데 정렬. userData.half: 가로·높이·깊이의 절반 */
function normalize(obj) {
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj, true), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const k = 1 / Math.max(size.x, size.y, size.z);
  const inner = new THREE.Group().add(obj);
  obj.position.x -= c.x; obj.position.y -= box.min.y; obj.position.z -= c.z;
  inner.scale.setScalar(k);
  const out = new THREE.Group().add(inner);
  out.userData.size = { x: size.x * k, y: size.y * k, z: size.z * k };
  return out;
}

export function loadItem(id) {
  if (!cache.has(id)) {
    const it = itemOf(id);
    const p = it.glb
      ? loader.loadAsync(`/treasure/models/${it.glb}.glb`).then((g) => {
        g.scene.traverse((o) => {
          if (!o.isMesh) return;
          if (o.material.map) o.material.map.anisotropy = 8;
          if (/glass/i.test(o.material.name)) Object.assign(o.material, { transparent: true, opacity: 0.1, depthWrite: false, roughness: 0.05 });
        });
        if (it.id === 'books') pile(g.scene);
        return normalize(g.scene);
      })
      : Promise.resolve().then(() => { seed = 5; return normalize(BUILD[it.id]()); });
    p.catch(() => cache.delete(id));
    cache.set(id, p);
  }
  return cache.get(id).then((t) => { const c = t.clone(); c.userData = t.userData; return c; });
}
