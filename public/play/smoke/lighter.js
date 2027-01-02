// 라이터: 둥근 모서리의 두꺼운 금속 몸통(앞뒤 다이아 커팅, 옆면 옻칠), 옆 경첩 뚜껑, 널링 롤러와 가는 노즐.
// 원점 = 몸통 가운데, +z 가 앞. 반사는 여기서 만든 스튜디오 환경을 씁니다. 상표·글자는 없습니다.
import * as THREE from 'three';

export const BW = 1.74, BH = 2.5, BD = 0.86, LH = 0.84;
const RAD = 0.15, BEV = 0.045;

function canvasTex(w, h, draw, srgb) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}
// 다이아 커팅: 작은 사각뿔 격자(법선 지도). 모서리는 살짝 눌러 반짝임이 끊기지 않게 합니다.
function diamondNormal() {
  return canvasTex(256, 256, (g, w, h) => {
    const img = g.createImageData(w, h), cell = 32;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = ((x + y) % cell) / cell - 0.5, v = ((((x - y) % cell) + cell) % cell) / cell - 0.5;
      let du = 0, dv = 0; if (Math.abs(u) > Math.abs(v)) du = Math.sign(u); else dv = Math.sign(v);
      const groove = Math.max(Math.abs(u), Math.abs(v)) > 0.44 ? 0.25 : 1;
      const nx = (du + dv) * 0.36 * groove, ny = (du - dv) * 0.36 * groove, l = Math.hypot(nx, ny, 1), i = (y * w + x) * 4;
      img.data[i] = 128 + 127 * nx / l; img.data[i + 1] = 128 - 127 * ny / l; img.data[i + 2] = 128 + 127 / l; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  });
}
// 반사될 스튜디오: 어두운 방 + 긴 조명 띠. 기울이면 이 띠가 금속 위를 지나갑니다.
function studio(renderer) {
  const sc = new THREE.Scene();
  const sky = new THREE.SphereGeometry(20, 32, 16);
  const col = [], p = sky.attributes.position;
  for (let i = 0; i < p.count; i++) { const k = (p.getY(i) / 20 + 1) / 2; col.push(0.05 + 0.22 * k, 0.03 + 0.16 * k, 0.02 + 0.11 * k); }
  sky.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  sc.add(new THREE.Mesh(sky, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const panel = (w, h, x, y, z, r, g, b) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); sc.add(m); };
  panel(1.3, 16, -8, 2, 7, 7, 6, 4.6);      // 왼쪽 앞 띠
  panel(0.7, 14, 3.4, 1, 10, 4.5, 3.8, 2.9);  // 앞 오른쪽 가는 띠
  panel(2.2, 12, 10, 0, 1, 3.2, 3.4, 4.2);   // 오른쪽 옆(옻칠에 비침)
  panel(12, 4, 0, 11, 4, 3.4, 2.9, 2.2);     // 위 넓은 등
  panel(9, 5, -1, -3, 12, 1.25, 0.98, 0.66); // 카메라 뒤 은은한 벽
  panel(14, 2.5, 0, -10, 2, 1.2, 0.65, 0.3); // 탁자 반사
  panel(1.0, 12, -10, 0, -5, 3, 2.4, 1.8);
  const pm = new THREE.PMREMGenerator(renderer);
  try { return pm.fromScene(sc, 0.008); }
  finally {
    sc.children.forEach(m => { m.geometry.dispose(); m.material.dispose(); });
    pm.dispose();
  }
}

// 둥근 사각 단면을 위아래로 뽑은 몸통. 그룹: 0 다이아 커팅, 1 매끈한 금, 2 옻칠
function profile() {
  const a = BW / 2, b = BD / 2, r = RAD, rim = 0.085, pts = [];
  let s = 0;
  const push = (x, z, nx, nz) => { const last = pts[pts.length - 1]; if (last) s += Math.hypot(x - last.x, z - last.z); pts.push({ x, z, nx, nz, s }); };
  const segs = [];
  const line = (x0, z0, x1, z1, nx, nz, g, bulge = 0) => {
    const from = pts.length;
    for (let i = 0; i <= 12; i++) {
      const k = i / 12, x = x0 + (x1 - x0) * k, z = z0 + (z1 - z0) * k;
      const tx = nz, tz = -nx, c = (k - 0.5) * bulge; // 평평한 면도 법선을 살짝 휘어 빛이 흐르게
      const l = Math.hypot(nx + tx * c, nz + tz * c);
      push(x, z, (nx + tx * c) / l, (nz + tz * c) / l);
    }
    segs.push([from, pts.length - 1, g]);
  };
  const arc = (cx, cz, a0) => { const from = pts.length; for (let i = 0; i <= 8; i++) { const t = a0 - i / 8 * Math.PI / 2; push(cx + Math.cos(t) * r, cz + Math.sin(t) * r, Math.cos(t), Math.sin(t)); } segs.push([from, pts.length - 1, 1]); };
  const fx = a - r, sz = b - r;
  line(-fx, b, -fx + rim, b, 0, 1, 1); line(-fx + rim, b, fx - rim, b, 0, 1, 0, 0.5); line(fx - rim, b, fx, b, 0, 1, 1);
  arc(fx, sz, Math.PI / 2);
  line(a, sz, a, -sz, 1, 0, 2, 0.7);
  arc(fx, -sz, 0);
  line(fx, -b, -fx, -b, 0, -1, 0, 0.5);
  arc(-fx, -sz, -Math.PI / 2);
  line(-a, -sz, -a, sz, -1, 0, 2, 0.7);
  arc(-fx, sz, -Math.PI);
  return { pts, segs };
}
function prism(h) {
  const { pts, segs } = profile();
  // [y, 안으로 들인 양, 법선의 y, 띠인지]
  const rows = [];
  for (let i = 0; i <= 4; i++) { const t = (1 - i / 4) * Math.PI / 2; rows.push([-h / 2 + BEV * (1 - Math.sin(t)), BEV * (1 - Math.cos(t)), -Math.sin(t), 'band']); }
  rows.push([-h / 2 + 0.11, 0, 0, 'band'], [-h / 2 + 0.11, 0, 0, 'mid'], [h / 2 - 0.11, 0, 0, 'mid'], [h / 2 - 0.11, 0, 0, 'band']);
  for (let i = 0; i <= 4; i++) { const t = i / 4 * Math.PI / 2; rows.push([h / 2 - BEV * (1 - Math.sin(t)), BEV * (1 - Math.cos(t)), Math.sin(t), 'band']); }
  const pos = [], nor = [], uv = [], idx = [[], [], []];
  const n = pts.length;
  for (const [y, inset, ny] of rows) for (const p of pts) {
    const cy = Math.sqrt(Math.max(0, 1 - ny * ny));
    pos.push(p.x - p.nx * inset, y, p.z - p.nz * inset); nor.push(p.nx * cy, ny, p.nz * cy); uv.push(p.s, y);
  }
  for (let j = 0; j < rows.length - 1; j++) {
    if (rows[j][0] === rows[j + 1][0]) continue;
    const mid = rows[j][3] === 'mid' && rows[j + 1][3] === 'mid';
    for (const [from, to, g] of segs) for (let i = from; i < to; i++) {
      const q = j * n + i;
      idx[g === 0 && !mid ? 1 : g].push(q, q + 1, q + n + 1, q, q + n + 1, q + n);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx.flat());
  let at = 0; idx.forEach((list, g) => { geo.addGroup(at, list.length, g); at += list.length; });
  return geo;
}
function plate(inset = BEV) {
  const { pts } = profile();
  const sh = new THREE.Shape();
  pts.forEach((p, i) => sh[i ? 'lineTo' : 'moveTo'](p.x - p.nx * inset, -(p.z - p.nz * inset)));
  const g = new THREE.ShapeGeometry(sh); g.rotateX(-Math.PI / 2); return g;
}

// The room only shows the closed case. Share the phone outline, diamond
// cuts and lacquer, with the hall's own reflections and no interior parts.
export function closedLighter(envMap) {
  const body = new THREE.Group();
  const mat = (color, metalness, roughness, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness, envMap, envMapIntensity:1.3, ...extra });
  const gold = mat(0xffdc94,1,.19);
  const finish = [
    mat(0xedc676,.94,.27,{ normalMap:diamondNormal(), normalScale:new THREE.Vector2(.55,.55) }),
    gold,
    mat(0x600e13,.14,.22)
  ];
  const place = (geometry, material, y) => {
    const part = new THREE.Mesh(geometry, material);
    part.position.y = y;
    body.add(part);
    return part;
  };
  const seam = .029;
  const top = (BH + LH + seam)/2;
  place(prism(BH), finish, BH/2 - top);
  place(prism(LH), finish, top - LH/2);
  place(plate(), gold, top-.004);
  place(plate(), gold, .004-top).rotation.x = Math.PI;
  place(new THREE.BoxGeometry(BW-.14,seam+.04,BD-.04), mat(0x301909,.22,.45), top-LH-seam/2);
  const pin = place(new THREE.CylinderGeometry(.052,.052,.61,16),gold,top-LH);
  pin.position.x = -BW/2-.012;
  pin.rotation.x = Math.PI/2;
  body.scale.setScalar(.058/(2*top));
  return body;
}

export function createLighter(renderer) {
  let reflection = studio(renderer);
  const env = reflection.texture;
  const metal = (o) => new THREE.MeshPhysicalMaterial({ color: 0xf8d794, metalness: 1, roughness: 0.15, envMap: env, envMapIntensity: 1.45, ...o });
  const gold = metal({});
  const nMap = diamondNormal(); nMap.repeat.set(1.05, 1.05);
  const cut = metal({ color: 0xf2ca7c, roughness: 0.21, normalMap: nMap, normalScale: new THREE.Vector2(0.85, 0.85) });
  const lacquer = new THREE.MeshPhysicalMaterial({ color: 0x58090f, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.035, envMap: env, envMapIntensity: 1.7, specularIntensity: 1 });
  const deck = metal({ color: 0x9c7a3c, roughness: 0.42 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1a1006, roughness: 0.6, metalness: 0.6 });

  const group = new THREE.Group(), lid = new THREE.Group(), inner = new THREE.Group(), roller = new THREE.Group();
  const add = (parent, geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); parent.add(m); return m; };
  const mats = [cut, gold, lacquer];
  add(group, prism(BH), mats);
  add(group, plate(), deck, 0, BH / 2 - 0.004);
  add(group, plate(), gold, 0, -BH / 2 + 0.004).rotation.x = Math.PI;

  lid.position.set(-BW / 2, BH / 2 + 0.018, 0); group.add(lid);
  add(lid, prism(LH), mats, BW / 2, LH / 2);
  add(lid, plate(), gold, BW / 2, LH - 0.004);
  const under = add(lid, plate(0.11), deck, BW / 2, 0.006); under.rotation.x = Math.PI; under.scale.z = -1;
  add(lid, plate(0.2), dark, BW / 2, 0.003).rotation.x = Math.PI; // 뚜껑 속 오목한 자리
  const rimLid = add(lid, plate(), gold, BW / 2, 0.012); rimLid.rotation.x = Math.PI;
  // 경첩: 옆 모서리의 세 마디 원통
  for (let i = -1; i <= 1; i++) add(group, new THREE.CylinderGeometry(0.052, 0.052, 0.2, 20), gold, -BW / 2 - 0.012, BH / 2 + 0.008, i * 0.215).rotation.x = Math.PI / 2;

  inner.position.y = BH / 2; group.add(inner);
  // 노즐: 낮은 받침 + 가는 관
  const NX = 0.02, RX = BW / 2 - 0.25, RY = 0.21;
  add(inner, new THREE.CylinderGeometry(0.15, 0.17, 0.06, 40), gold, NX, 0.03);
  add(inner, new THREE.TorusGeometry(0.1, 0.022, 12, 40), gold, NX, 0.07).rotation.x = Math.PI / 2;
  add(inner, new THREE.CylinderGeometry(0.042, 0.062, 0.24, 24), gold, NX, 0.18);
  add(inner, new THREE.CircleGeometry(0.028, 16), dark, NX, 0.301).rotation.x = -Math.PI / 2;
  // 옆 롤러: 경첩 반대쪽 모서리, 앞뒤 축. 엄지로 옆을 쓸어내리면 굴러요
  const R = 0.25, rg = new THREE.CylinderGeometry(R, R, 0.46, 56, 12, true);
  { const p = rg.attributes.position; for (let i = 0; i < p.count; i++) { const col = i % 57, row = (i / 57) | 0; const k = (col + row) % 2 ? 0.91 : 1; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); } }
  const knurl = metal({ color: 0xd9ac55, roughness: 0.26, flatShading: true });
  add(roller, rg, knurl).rotation.x = Math.PI / 2;
  for (const s of [-1, 1]) {
    add(roller, new THREE.CylinderGeometry(R * 0.93, R * 0.93, 0.03, 48), gold, 0, 0, s * 0.235).rotation.x = Math.PI / 2;
    add(roller, new THREE.TorusGeometry(R * 0.55, 0.012, 8, 40), deck, 0, 0, s * 0.252);
    add(roller, new THREE.CylinderGeometry(0.055, 0.055, 0.04, 24), deck, 0, 0, s * 0.262).rotation.x = Math.PI / 2;
    add(inner, new THREE.BoxGeometry(0.16, 0.17, 0.04), gold, RX - 0.03, 0.085, s * 0.29); // 축받이
  }
  roller.position.set(RX, RY, 0); inner.add(roller);

  const local = { flame: new THREE.Vector3(NX, BH / 2 + 0.3, 0), roller: new THREE.Vector3(RX, BH / 2 + RY, 0.2) };
  return {
    group, lid, inner, roller,
    restore() {
      reflection.dispose();
      reflection = studio(renderer);
      for (const mat of [gold, cut, lacquer, deck, knurl]) mat.envMap = reflection.texture;
    },
    /** 기울기(gx, gy −1~1)에 따라 몸이 조금 돌고 반사 띠가 지나갑니다 */
    pose(gx, gy, t) {
      const idle = Math.sin(t * 0.6) * 0.035;
      group.rotation.set(0.27 + gy * 0.16, -0.6 + gx * 0.3 + idle, 0);
      for (const m of [gold, cut, lacquer, deck, knurl]) m.envMapRotation.set(-gy * 0.5, -gx * 1.1 - idle * 2, 0);
    },
    /** 부품의 지금 위치(세계 좌표) */
    point(name, out) { group.updateMatrixWorld(); return out.copy(local[name]).applyMatrix4(group.matrixWorld); }
  };
}
