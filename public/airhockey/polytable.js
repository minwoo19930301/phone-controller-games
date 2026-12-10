// 3명 이상 개인전용 정N각형 에어하키 테이블. 변마다 가운데에 골문이 있고, 레일 네온·골문 램프·영역 칠은 그 자리 주인 색입니다.
// 좌표와 치수는 physics.js polyGeom 을 그대로 씁니다(자리 k 의 바깥 법선 n_k, 접선 t_k).
import * as THREE from 'three';
import { RINK, seatToWorld, seatTrap } from './physics.js';
import { canvas, tex, RW, RH, glowTex } from './models.js';

const { TOP } = RINK;
const railMat = new THREE.MeshPhysicalMaterial({ color: '#0e1117', roughness: 0.3, metalness: 0.25, clearcoat: 1, clearcoatRoughness: 0.08 });
const postMat = new THREE.MeshPhysicalMaterial({ color: '#2a2f39', roughness: 0.34, metalness: 0.85, clearcoat: 0.4, clearcoatRoughness: 0.2 });
const bodyMat = new THREE.MeshStandardMaterial({ color: '#141821', roughness: 0.5, metalness: 0.55 });
const chromeMat = new THREE.MeshStandardMaterial({ color: '#d9dee6', roughness: 0.2, metalness: 1 });
const holeMat = new THREE.MeshStandardMaterial({ color: '#030305', roughness: 0.8 });

function rgba(hex, a) {
  const c = new THREE.Color(hex);
  return `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},${a})`;
}

// 판 윗면 그림(위에서 본 그대로, 캔버스 x = 세계 x, 캔버스 y = 세계 z)
function drawTop(g, size, span, G, colors) {
  const k = size / (2 * span);
  const P = (x, z) => [(x + span) * k, (z + span) * k];
  const S = (seat, u, v) => P(...seatToWorld(G, seat, u, v));
  g.fillStyle = '#0b0a12';
  g.fillRect(0, 0, size, size);
  // 판 바탕
  g.beginPath();
  G.outline.forEach(([wx, wz], i) => {
    const [x, y] = P(wx, wz);
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  });
  g.closePath();
  g.fillStyle = '#f1f3f6';
  g.fill();
  g.save();
  g.clip();
  // 공기 구멍
  g.fillStyle = 'rgba(90,100,120,0.22)';
  const step = 0.05 * k;
  for (let x = step / 2; x < size; x += step) for (let y = step / 2; y < size; y += step) g.fillRect(x - 1, y - 1, 2, 2);
  // 자리마다 영역(사다리꼴) 옅은 칠 + 안쪽 선 + 골 크리스
  const trap = seatTrap(G);
  for (let i = 0; i < G.n; i++) {
    const c = colors[i] || '#ffffff';
    g.beginPath();
    trap.forEach(([u, v], j) => {
      const [x, y] = S(i, u, v);
      if (j === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    });
    g.closePath();
    g.fillStyle = rgba(c, 0.12);
    g.fill();
    // 안쪽 선(여기까지 말렛이 와요)
    const [a0x, a0y] = S(i, trap[3][0], trap[3][1]);
    const [a1x, a1y] = S(i, trap[2][0], trap[2][1]);
    g.strokeStyle = rgba(c, 0.85);
    g.lineWidth = Math.max(3, 0.012 * k);
    g.setLineDash([0.04 * k, 0.03 * k]);
    g.beginPath();
    g.moveTo(a0x, a0y);
    g.lineTo(a1x, a1y);
    g.stroke();
    g.setLineDash([]);
    // 골 크리스(반원)
    const [cx, cy] = S(i, 0, G.apo);
    const f = G.seats[i];
    const base = Math.atan2(-f.nz, -f.nx); // 가운데 쪽 방향
    g.beginPath();
    g.arc(cx, cy, 0.22 * k, base - Math.PI / 2, base + Math.PI / 2);
    g.closePath();
    g.fillStyle = rgba(c, 0.2);
    g.fill();
    g.strokeStyle = c;
    g.lineWidth = Math.max(3, 0.01 * k);
    g.stroke();
  }
  // 가운데 원과 점
  const [cx, cy] = P(0, 0);
  g.strokeStyle = '#e2323f';
  g.lineWidth = Math.max(4, 0.014 * k);
  g.beginPath();
  g.arc(cx, cy, 0.2 * k, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = '#e2323f';
  g.beginPath();
  g.arc(cx, cy, 0.025 * k, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

/**
 * G: polyGeom 결과, colors: 자리마다 색(길이 n).
 * 돌려주는 것: { group, flash(seat), update(dt), dispose() }
 */
export function makePolyTable(G, colors) {
  const group = new THREE.Group();
  const disposables = [];
  const keep = (x) => {
    disposables.push(x);
    return x;
  };
  const n = G.n;
  const gh = G.goal / 2;
  const span = G.circ + 0.02;
  const size = 2048;
  // ---------- 윗면 ----------
  const cv = canvas(size, size, (g) => drawTop(g, size, span, G, colors));
  const map = keep(tex(cv));
  map.anisotropy = 8;
  const topMat = keep(new THREE.MeshPhysicalMaterial({ map, roughness: 0.35, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.1, envMapIntensity: 0.25 }));
  const pos = [];
  const uv = [];
  const vtx = G.outline; // 판 테두리 꼭짓점(각도 순). 모서리를 깎았으면 자리마다 둘
  const nv = vtx.length;
  const uvOf = (x, z) => [(x + span) / (2 * span), 1 - (z + span) / (2 * span)];
  for (let i = 0; i < nv; i++) {
    const a = vtx[i];
    const b = vtx[(i + 1) % nv];
    for (const [x, z] of [[0, 0], b, a]) {
      pos.push(x, TOP, z);
      uv.push(...uvOf(x, z));
    }
  }
  const topGeo = keep(new THREE.BufferGeometry());
  topGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  topGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  topGeo.computeVertexNormals();
  // 위에서 보이도록 앞면 방향 맞추기(법선이 +y)
  const nrm = topGeo.getAttribute('normal');
  if (nrm.getY(0) < 0) {
    const idx = [];
    for (let i = 0; i < nv; i++) idx.push(i * 3, i * 3 + 2, i * 3 + 1);
    topGeo.setIndex(idx);
    topGeo.computeVertexNormals();
  }
  const top = new THREE.Mesh(topGeo, topMat);
  top.receiveShadow = true;
  group.add(top);

  // ---------- 몸통 ----------
  const outApo = G.apo + RW + 0.015;
  const grow = outApo / G.apo; // 테두리를 레일 폭만큼 바깥으로(모든 변이 가운데에서 거의 같은 거리라 비율로 키웁니다)
  const outR = G.circ * grow;
  const shape = new THREE.Shape();
  for (let i = 0; i < nv; i++) {
    const x = vtx[i][0] * grow;
    const z = vtx[i][1] * grow;
    if (i === 0) shape.moveTo(x, -z);
    else shape.lineTo(x, -z);
  }
  shape.closePath();
  const bodyGeo = keep(new THREE.ExtrudeGeometry(shape, { depth: TOP - 0.03, bevelEnabled: false }));
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.rotation.x = -Math.PI / 2;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);
  const bandGeo = keep(new THREE.ExtrudeGeometry(shape, { depth: 0.02, bevelEnabled: false }));
  const band = new THREE.Mesh(bandGeo, chromeMat);
  band.rotation.x = -Math.PI / 2;
  band.scale.set(1.012, 1.012, 1);
  band.position.y = TOP - 0.07;
  group.add(band);

  // ---------- 레일·골문·램프 ----------
  const lamps = [];
  const railH = RH + 0.06;
  const railY = TOP + RH - railH / 2;
  for (let i = 0; i < n; i++) {
    const c = colors[i] || '#ffffff';
    const rotY = (-2 * Math.PI * i) / n;
    const segLen = G.edge / 2 - gh;
    const neonMat = keep(new THREE.MeshStandardMaterial({ color: '#000000', emissive: c, emissiveIntensity: 2.2, roughness: 0.4 }));
    for (const sgn of [-1, 1]) {
      const uc = sgn * (gh + segLen / 2);
      const rail = new THREE.Mesh(keep(new THREE.BoxGeometry(segLen + 0.01, railH, RW)), railMat);
      const [x, z] = seatToWorld(G, i, uc, G.apo + RW / 2);
      rail.position.set(x, railY, z);
      rail.rotation.y = rotY;
      rail.castShadow = true;
      group.add(rail);
      // 안쪽 위 모서리 네온(주인 색)
      const neon = new THREE.Mesh(keep(new THREE.BoxGeometry(segLen - 0.02, 0.008, 0.012)), neonMat);
      const [nx, nz] = seatToWorld(G, i, uc, G.apo + 0.008);
      neon.position.set(nx, TOP + RH + 0.002, nz);
      neon.rotation.y = rotY;
      group.add(neon);
      // 골문 기둥
      const post = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.018, 0.018, railH + 0.012, 18)), chromeMat);
      const [px, pz] = seatToWorld(G, i, sgn * gh, G.apo + RW / 2);
      post.position.set(px, railY + 0.006, pz);
      group.add(post);
    }
    // 골문 홈(검은 구멍)과 뒤 턱
    const hole = new THREE.Mesh(keep(new THREE.BoxGeometry(G.goal, 0.02, RW)), holeMat);
    const [hx, hz] = seatToWorld(G, i, 0, G.apo + RW / 2);
    hole.position.set(hx, TOP - 0.05, hz);
    hole.rotation.y = rotY;
    group.add(hole);
    const back = new THREE.Mesh(keep(new THREE.BoxGeometry(G.goal + 0.02, railH * 0.7, 0.014)), railMat);
    const [bx, bz] = seatToWorld(G, i, 0, G.apo + RW - 0.007);
    back.position.set(bx, TOP - 0.02, bz);
    back.rotation.y = rotY;
    group.add(back);
    // 골문 램프(골 때 번쩍)
    const lampMat = keep(new THREE.MeshStandardMaterial({ color: '#000000', emissive: c, emissiveIntensity: 1.4, roughness: 0.4 }));
    const lamp = new THREE.Mesh(keep(new THREE.BoxGeometry(G.goal - 0.02, 0.014, 0.016)), lampMat);
    const [lx, lz] = seatToWorld(G, i, 0, G.apo + RW - 0.018);
    lamp.position.set(lx, TOP + railH * 0.3, lz);
    lamp.rotation.y = rotY;
    group.add(lamp);
    // 옆면 띠(주인 색)
    const sideMat = keep(new THREE.MeshStandardMaterial({ color: '#000000', emissive: c, emissiveIntensity: 1.1, roughness: 0.5 }));
    const side = new THREE.Mesh(keep(new THREE.PlaneGeometry(G.edge * 0.7, 0.035)), sideMat);
    const sApo = outApo + 0.002;
    const [sx, sz] = seatToWorld(G, i, 0, sApo);
    side.position.set(sx, TOP - 0.16, sz);
    side.rotation.y = rotY;
    group.add(side);
    lamps.push({ mat: lampMat, neon: neonMat, pulse: 0 });
  }
  // 모서리 벽(꼭짓점을 깎은 곳, 사람이 적을 때): 골문 변이 아닌 테두리 변에 레일
  const neutralNeon = keep(new THREE.MeshStandardMaterial({ color: '#000000', emissive: '#c9d2ff', emissiveIntensity: 1.2, roughness: 0.4 }));
  for (let i = 0; i < nv; i++) {
    const a = vtx[i];
    const b = vtx[(i + 1) % nv];
    const mx = (a[0] + b[0]) / 2;
    const mz = (a[1] + b[1]) / 2;
    const isGoalEdge = G.seats.some((f) => Math.abs(mx * f.nx + mz * f.nz - G.apo) < 1e-4);
    if (isGoalEdge) continue;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.02) continue;
    const ml = Math.hypot(mx, mz) || 1;
    const ox = mx / ml;
    const oz = mz / ml;
    const rot = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
    const rail = new THREE.Mesh(keep(new THREE.BoxGeometry(len + 0.01, railH, RW)), railMat);
    rail.position.set(mx + ox * (RW / 2), railY, mz + oz * (RW / 2));
    rail.rotation.y = rot;
    rail.castShadow = true;
    group.add(rail);
    const neon = new THREE.Mesh(keep(new THREE.BoxGeometry(Math.max(0.01, len - 0.02), 0.008, 0.012)), neutralNeon);
    neon.position.set(mx + ox * 0.008, TOP + RH + 0.002, mz + oz * 0.008);
    neon.rotation.y = rot;
    group.add(neon);
  }
  // 꼭짓점 기둥(이웃한 두 레일 사이 틈 메우기)
  for (let i = 0; i < nv; i++) {
    const [vx, vz] = vtx[i];
    const l = Math.hypot(vx, vz);
    const r = l + RW * 0.55;
    const cap = new THREE.Mesh(keep(new THREE.CylinderGeometry(RW * 0.62, RW * 0.62, railH + 0.004, 20)), postMat);
    cap.position.set((vx / l) * r, railY + 0.002, (vz / l) * r);
    cap.castShadow = true;
    group.add(cap);
  }
  // 테이블 아래 바닥 빛
  const glowMat = keep(new THREE.MeshBasicMaterial({ map: glowTex, color: '#9a5cff', transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
  const glow = new THREE.Mesh(keep(new THREE.PlaneGeometry(outR * 3.2, outR * 3.2)), glowMat);
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = 0.006;
  group.add(glow);

  return {
    group,
    flash(seat) {
      if (lamps[seat]) lamps[seat].pulse = 1;
    },
    update(dt, now) {
      for (const l of lamps) {
        l.pulse = Math.max(0, l.pulse - dt * 0.7);
        const blink = l.pulse > 0 ? 0.6 + 0.4 * Math.sin(now * 0.03) : 1;
        l.mat.emissiveIntensity = 1.4 + l.pulse * 7 * blink;
        l.neon.emissiveIntensity = 2.2 + l.pulse * 4 * blink;
      }
    },
    dispose() {
      for (const d of disposables) d.dispose && d.dispose();
    }
  };
}
