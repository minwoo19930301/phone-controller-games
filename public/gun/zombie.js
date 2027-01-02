// 좀비 모형: 공통 사람 키트(/common/human.js)로 만든 한 덩어리 피부 몸 + 찢어진 옷·때·좀비 얼굴, 비틀거리는 걸음(lurch).
// 일반 좀비 판정은 game.js에서 현재 보이는 몸의 관절을 따라갑니다.
// 덩치·보스와 몸 애니메이션을 생략한 균형 측정은 별도의 간이 뼈대(anchors)를 사용합니다.
import * as THREE from 'three';
import { makeHuman } from '/common/human.js';
import { taperTube, shellGeo, ellipsoid, merge, paint, prep, mat4, canvasTex, vnoise, seeded } from './geo.js';
import { STATS } from './scale.mjs';

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

// 체력·속도·피해·무는 간격은 scale.mjs 의 STATS(시뮬레이션과 같이 씀), 여기는 모양과 점수.
export const KINDS = {
  walker: { ...STATS.walker, scale: 1, pts: 100, radius: 1 },
  runner: { ...STATS.runner, scale: 0.96, pts: 150, radius: 1 },
  brute: { ...STATS.brute, scale: 1.32, pts: 400, radius: 1.3 },
  boss: { ...STATS.boss, scale: 3.1, pts: 3000, radius: 3.1 }
};

// 잿빛 초록 피부, 바랜 옷
const SKIN = ['#8a9a78', '#7d8c7a', '#9aa58a', '#6f7d6b', '#a39b86', '#7b8f86', '#94a08f'];
const SHIRT = ['#6b3b34', '#2f4a5a', '#4b4f3a', '#5a5a60', '#7a6a3a', '#3a3447', '#6a6e72', '#5b2f2f', '#8a8272', '#4a5560'];
const PANTS = ['#262b3a', '#2f2a25', '#3b3f46', '#1f2a2a', '#3a3128', '#41506a'];
const HAIR = ['#2a2018', '#3b2f25', '#1b1712', '#4a3c30', '#3a3632', '#4a3a2a']; // 밝은 회색은 손전등에 하얗게 떠서 뺌
const LOW_Q = typeof location !== 'undefined' && new URLSearchParams(location.search).get('q') === 'low';
// 키트 키(m). 예전 좀비 머리 판정 가운데(약 1.75·s)에 보이는 머리가 오도록 조금 큰 사람으로 만듭니다.
const BASE_H = 1.93;

// 같은 오염 지도를 공유하되 몸마다 시작 좌표를 다르게 잡는다.
// 이음새·주름의 기존 법선 지도는 보존하고 천에 밴 빗물·기름 자국에만 쓴다.
function weathering() {
  const rr = seeded(61293);
  const map = canvasTex(384, 384, (g, w, h) => {
    g.fillStyle = '#fff';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 105; i++) {
      const x = rr() * w, y = rr() * h, r = 4 + rr() * 27;
      const stain = g.createRadialGradient(x, y, 0, x, y, r);
      stain.addColorStop(0, 'rgba(59,39,19,.28)');
      stain.addColorStop(.68, 'rgba(81,58,44,.12)');
      stain.addColorStop(1, 'rgba(71,41,15,0)');
      g.fillStyle = stain;
      g.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
    for (let i = 0; i < 64; i++) {
      const x = rr() * w, y = rr() * h;
      g.fillStyle = i % 3 === 0 ? 'rgba(81,24,14,.64)' : 'rgba(43,38,22,.41)';
      for (let j = 0; j < 28; j++) {
        const r = Math.max(.5, (1 - j / 28) * rr() * 3.1);
        g.beginPath();
        g.ellipse(x + (rr() - .5) * j * 1.6, y + rr() * j * 1.8, r, r * (1 + rr()), 0, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.fillStyle = 'rgba(34,29,23,.24)';
    for (let i = 0; i < 9000; i++) g.fillRect(rr() * w, rr() * h, rr() * 2.5, 1);
  });
  map.channel = 1;
  map.anisotropy = 2;
  return map;
}

// ---------- 좀비끼리 나눠 쓰는 재질·기하 ----------
let SH = null;
function shared() {
  if (SH) return SH;
  SH = { weathering: LOW_Q ? null : weathering() };
  // 녹·긁힘이 있는 강판(덩치 가면·가슴판·어깨)
  const metalTex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#a7abb1';
    g.fillRect(0, 0, w, h);
    // 벗겨진 공업용 경고 띠. 이후의 흠집과 녹이 도장까지 가로지른다.
    g.save();
    g.beginPath();
    g.rect(0, 163, w, 41);
    g.clip();
    g.fillStyle = '#272420';
    g.fillRect(0, 163, w, 41);
    g.transform(1, 0, -.63, 1, 110, 0);
    g.fillStyle = '#eab046';
    for (let x = -46; x < w + 46; x += 46) g.fillRect(x, 166, 23, 35);
    g.restore();
    // 철판의 통풍구는 아랫변에만 빛이 걸린다.
    for (let i = -3; i <= 3; i++) {
      const x = w / 2 + i * 16;
      g.fillStyle = '#d7dbda';
      g.fillRect(x - 4, 101, 8, 28);
      g.fillStyle = '#181a1b';
      g.fillRect(x - 4, 99, 8, 28);
    }
    for (let i = 0; i < 2600; i++) {
      const v = 100 + Math.random() * 60;
      g.fillStyle = `rgba(${v},${v},${v + 4},0.25)`;
      g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1);
    }
    g.strokeStyle = 'rgba(220,225,230,0.35)';
    for (let i = 0; i < 40; i++) {
      g.lineWidth = Math.random() * 1.2 + 0.3;
      g.beginPath();
      const x = Math.random() * w;
      const y = Math.random() * h;
      g.moveTo(x, y);
      g.lineTo(x + (Math.random() - 0.5) * 60, y + (Math.random() - 0.5) * 20);
      g.stroke();
    }
    for (let i = 0; i < 23; i++) {
      const x = Math.random() * w;
      const y = Math.random() * h * 0.7;
      const gr = g.createLinearGradient(x, y, x, y + 90);
      gr.addColorStop(0, 'rgba(120,52,20,0.49)');
      gr.addColorStop(1, 'rgba(120,52,20,0)');
      g.fillStyle = gr;
      for (let j = 0; j < 18; j++) {
        g.beginPath();
        g.ellipse(x + (Math.random() - .5) * 11, y + Math.random() * 11, 1 + Math.random() * 2, 1 + Math.random() * 4, 0, 0, 7);
        g.fill();
      }
      g.fillRect(x - 1, y + 4, 1 + Math.random() * 3, 76);
    }
  });
  SH.metal = new THREE.MeshStandardMaterial({ map: metalTex, roughness: 0.51, metalness: 0.48, vertexColors: true });
  SH.leather = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.7, metalness: 0, vertexColors: true });
  SH.bone = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0, vertexColors: true });
  SH.gore = new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.05, vertexColors: true });
  SH.glow = new THREE.MeshBasicMaterial({ color: '#ffd76a', toneMapped: false, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending });
  SH.glowRed = new THREE.MeshBasicMaterial({ color: '#ff4a2a', toneMapped: false, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending });
  SH.blobTex = canvasTex(128, 128, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(0,0,0,0.6)');
    gr.addColorStop(0.55, 'rgba(0,0,0,0.3)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
  }, false, false);
  SH.blob = new THREE.MeshBasicMaterial({ map: SH.blobTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
  SH.blobGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  // 눈빛: 작은 빛 방울(어둠 속에서도 좀비가 보이게)
  SH.eyeGeo = new THREE.SphereGeometry(1, 10, 8);
  // 잘린 목·팔: 피 묻은 살 + 뼈 끝
  const goreCol = (p, n, c) => {
    const k = vnoise(p.x * 60, p.y * 60, p.z * 60);
    c.setRGB(0.32 + 0.12 * k, 0.03 + 0.03 * k, 0.04);
  };
  const disc = new THREE.SphereGeometry(1, 14, 6, 0, Math.PI * 2, 0, Math.PI * 0.5);
  SH.stump = (r) => {
    const flesh = paint(prep(disc, null, mat4(0, 0, 0, 0, 0, 0, r, r * 0.45, r)), goreCol);
    const boneG = paint(prep(new THREE.CylinderGeometry(r * 0.28, r * 0.34, r * 1.2, 8), null, mat4(0, r * 0.4, 0)), '#d8cfb8');
    return { flesh, bone: boneG };
  };
  return SH;
}

// 덩치 장비: 용접한 철가면(눈 틈), 가슴판과 가죽끈, 어깨 덮개. 모두 사람 키트 뼈 기준 자리.
// 덩치는 모두 같은 키·체형이라 장비 기하는 한 번 만들어 나눠 씁니다.
const GEAR = {};
function bruteGearGeo(k) {
  const key = k.toFixed(3);
  if (GEAR[key]) return GEAR[key];
  const rust = (p, n, c) => {
    const v = vnoise(p.x * 30, p.y * 30, p.z * 30);
    const w = vnoise(p.x * 90 + 3, p.y * 90, p.z * 90);
    c.setRGB(1 - 0.28 * v - 0.08 * w, 1 - 0.34 * v - 0.08 * w, 1 - 0.4 * v - 0.08 * w);
  };
  const K = (x) => x * k;
  const out = {};
  // shellGeo 로 만든 판은 uv 가 없다. 각 부품의 실제 치수에 맞춰 펼쳐 놓아야
  // 가면·갑옷에 브러시 결이 보이고 리벳까지 같은 위치에 흠집이 이어진다.
  const steel = (pieces, width, height, yCenter, vMin, vSize) => {
    const g = paint(merge(pieces), rust);
    const { position, uv } = g.attributes;
    for (let i = 0; i < position.count; i++) {
      const u = .5 + position.getX(i) / K(width);
      const v = .5 + (position.getY(i) - K(yCenter)) / K(height);
      uv.setXY(i, u, vMin + v * vSize);
    }
    return g;
  };
  // 가면(머리 가운데 기준): 위판·아래판 사이가 눈 틈. 가운데 용접 줄, 가장자리 리벳, 뒤로 두른 가죽끈.
  const mf = ellipsoid(K(0.094), K(0.12), K(0.12), 0, K(0.018), K(-0.007));
  const upper = shellGeo(mf, -1.2, 1.2, 0.07, 0.66, 22, 7, K(0.008));
  const lower = shellGeo(mf, -1.12, 1.12, -0.98, -0.085, 22, 10, K(0.008));
  const bits = [upper, lower];
  const pt = (u, v, push) => {
    const q = mf(u, v, new THREE.Vector3());
    const c0 = new THREE.Vector3(0, K(0.018), K(-0.007));
    return q.add(q.clone().sub(c0).normalize().multiplyScalar(push));
  };
  const seam = [];
  for (let i = 0; i <= 6; i++) seam.push(pt(0, -0.95 + i * 0.14, K(0.002)));
  bits.push(taperTube(seam, K(0.0042), K(0.0035), 12, 5));
  for (let i = 0; i < 9; i++) {
    const u = -1.0 + (i / 8) * 2.0;
    for (const v of [0.13, -0.15, -0.9]) {
      if (v === -0.9 && i % 2) continue;
      const g = new THREE.SphereGeometry(K(0.0052), 6, 4);
      const q = pt(u, v, K(0.001));
      g.translate(q.x, q.y, q.z);
      bits.push(g);
    }
  }
  out.mask = steel(bits, .19, .205, .006, .425, .56);
  const strapPts = [];
  for (let i = 0; i <= 10; i++) strapPts.push(pt(1.15 + (i / 10) * (Math.PI * 2 - 2.3), 0.3, K(-0.004)));
  out.maskStrap = paint(taperTube(strapPts, K(0.008), K(0.008), 20, 6), '#2a2119');
  // 가슴판(가슴 뼈 기준)
  const cf = ellipsoid(K(0.222), K(0.2), K(0.17), 0, K(0.13), K(0.0));
  const plate = shellGeo(cf, -1.08, 1.08, -0.52, 0.55, 22, 12, K(0.012));
  const cb = [plate];
  const cpt = (u, v, push) => {
    const q = cf(u, v, new THREE.Vector3());
    const n = new THREE.Vector3(q.x / (K(0.222) ** 2), (q.y - K(0.13)) / (K(0.2) ** 2), q.z / (K(0.17) ** 2)).normalize();
    return q.addScaledVector(n, push);
  };
  for (let i = 0; i < 7; i++) {
    const u = -0.95 + (i / 6) * 1.9;
    for (const v of [0.46, -0.43]) {
      const g = new THREE.SphereGeometry(K(0.007), 6, 4);
      const q = cpt(u, v, K(0.011));
      g.translate(q.x, q.y, q.z);
      cb.push(g);
    }
  }
  // 가운데 덧댄 철판(용접 자국 줄 두 개)
  cb.push(shellGeo(ellipsoid(K(0.226), K(0.2), K(0.175), 0, K(0.13), K(0.0)), -0.35, 0.3, -0.2, 0.34, 8, 6, K(0.008)));
  out.chest = steel(cb, .41, .22, .13, 0, 1);
  const straps = [];
  for (const sx of [-1, 1]) {
    straps.push(taperTube([cpt(sx * 0.8, 0.5, K(0.004)), [sx * K(0.13), K(0.262), K(0.07)], [sx * K(0.14), K(0.272), K(-0.03)], [sx * K(0.12), K(0.2), K(-0.122)], [sx * K(0.08), K(0.08), K(-0.13)]], K(0.011), K(0.011), 16, 5));
  }
  // 등 쪽 가로끈
  straps.push(taperTube([[K(-0.2), K(0.06), K(-0.03)], [K(-0.12), K(0.07), K(-0.12)], [0, K(0.075), K(-0.135)], [K(0.12), K(0.07), K(-0.12)], [K(0.2), K(0.06), K(-0.03)]], K(0.012), K(0.012), 16, 5));
  out.straps = paint(merge(straps), '#2a2119');
  // 어깨 덮개(위팔 뼈 기준, 둥근 판 두 겹 + 리벳)
  const pf = ellipsoid(K(0.088), K(0.07), K(0.094), 0, K(0.008), 0);
  const pf2 = ellipsoid(K(0.098), K(0.062), K(0.1), 0, K(-0.022), 0);
  const pad = [shellGeo(pf, -Math.PI, Math.PI, 0.12, 1.45, 24, 7, K(0.008)), shellGeo(pf2, -Math.PI, Math.PI, -0.28, 0.22, 24, 3, K(0.008))];
  for (let i = 0; i < 6; i++) {
    const g = new THREE.SphereGeometry(K(0.0055), 6, 4);
    const q = pf((i / 6) * Math.PI * 2, 0.35, new THREE.Vector3());
    g.translate(q.x * 1.07, q.y + K(0.003), q.z * 1.07);
    pad.push(g);
  }
  out.pad = steel(pad, .21, .125, .019, 0, 1);
  GEAR[key] = out;
  return out;
}
function bruteGear(h) {
  const S = shared();
  const k = h.spec.S.k;
  const G = bruteGearGeo(k);
  const headSock = h.socket('head');
  headSock.add(new THREE.Mesh(G.mask, S.metal), new THREE.Mesh(G.maskStrap, S.leather));
  // 눈 틈 사이로 보이는 노란 눈빛
  for (const sx of [-1, 1]) {
    const e = new THREE.Mesh(S.eyeGeo, S.glow);
    e.scale.set(0.012 * k, 0.0055 * k, 0.004 * k);
    e.position.set(sx * 0.033 * k, 0.017 * k, 0.098 * k);
    headSock.add(e);
  }
  h.bones.chest.add(new THREE.Mesh(G.chest, S.metal), new THREE.Mesh(G.straps, S.leather));
  for (const sd of ['L', 'R']) {
    const sx = sd === 'L' ? 1 : -1;
    const pad = new THREE.Mesh(G.pad, S.metal);
    pad.rotation.z = -sx * 0.5;
    pad.position.set(sx * 0.012 * k, 0.012 * k, 0);
    h.bones['arm' + sd].add(pad);
  }
}

// 보스(변이체): 굽은 뿔, 등뼈 가시, 가슴의 빛나는 코어(뼈 갈비가 감쌈), 큰 오른팔
function bossGear(h, coreMat) {
  const S = shared();
  const k = h.spec.S.k;
  const boneCol = (p, n, c) => {
    // 뿌리 쪽 어둡고 끝은 상아색
    const v = vnoise(p.x * 40, p.y * 40, p.z * 40);
    c.setRGB(0.83 - 0.15 * v, 0.78 - 0.16 * v, 0.66 - 0.14 * v);
  };
  const headSock = h.socket('head');
  const horns = [];
  for (const sx of [-1, 1]) {
    const pts = [[sx * 0.06, 0.07, 0.02], [sx * 0.13, 0.12, -0.03], [sx * 0.17, 0.2, -0.1], [sx * 0.15, 0.27, -0.2]].map((p) => p.map((x) => x * k));
    horns.push(taperTube(pts, 0.03 * k, 0.003 * k, 18, 12));
  }
  // 뿔 마디: 길이 방향 고리 무늬를 색으로(뿌리 어둡고 끝은 상아)
  const hornCol = (p, n, c) => {
    const d = Math.hypot(p.x, p.y - 0.07 * k, p.z) / (0.3 * k);
    const ring = 0.85 + 0.15 * Math.sin(d * 48);
    c.setRGB((0.45 + 0.4 * d) * ring, (0.4 + 0.38 * d) * ring, (0.32 + 0.33 * d) * ring);
  };
  const hornM = new THREE.Mesh(paint(merge(horns), hornCol), S.bone);
  headSock.add(hornM);
  for (const sx of [-1, 1]) {
    const e = new THREE.Mesh(S.eyeGeo, S.glowRed);
    e.scale.set(0.011 * k, 0.006 * k, 0.004 * k);
    e.position.set(sx * 0.03 * k, 0.026 * k, 0.094 * k);
    headSock.add(e);
  }
  // 등뼈 가시: 등 소켓에서 뒤·위로
  const spikes = [];
  for (let i = 0; i < 6; i++) {
    const y = (0.12 - i * 0.07) * k;
    const sx = (i % 2 ? 1 : -1) * 0.035 * k;
    const len = (0.16 + 0.05 * Math.sin(i * 1.7)) * k;
    spikes.push(taperTube([[sx, y, -0.01 * k], [sx * 1.4, y + len * 0.35, len * 0.6], [sx * 1.6, y + len * 0.8, len]], 0.028 * k, 0.002 * k, 10, 8));
  }
  const spikeM = new THREE.Mesh(paint(merge(spikes), boneCol), S.bone);
  h.socket('back').add(spikeM);
  // 코어: 가슴 앞 빛나는 구 + 둘레 갈비 네 개
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.075 * k, 20, 14), coreMat);
  core.scale.set(1, 1, 0.75);
  core.position.set(0, 0.0, 0.14 * k);
  h.bones.chest.add(core);
  const ribs = [];
  for (let i = 0; i < 4; i++) {
    const sx = i < 2 ? -1 : 1;
    const yy = (i % 2 ? -0.05 : 0.05) * k;
    ribs.push(taperTube([[sx * 0.1 * k, yy * 1.6, 0.1 * k], [sx * 0.07 * k, yy * 1.2, 0.17 * k], [sx * 0.015 * k, yy * 0.6, 0.2 * k]], 0.016 * k, 0.003 * k, 10, 6));
  }
  const flesh = (p, n, c) => {
    const v = vnoise(p.x * 50, p.y * 50, p.z * 50);
    c.setRGB(0.5 - 0.12 * v, 0.2 - 0.08 * v, 0.2 - 0.06 * v);
  };
  // 코어 둘레 벌어진 살
  const lips = new THREE.TorusGeometry(0.085 * k, 0.018 * k, 8, 24);
  lips.scale(1, 1.1, 0.6);
  lips.translate(0, 0, 0.13 * k);
  const ribM = new THREE.Mesh(paint(merge(ribs), boneCol), S.bone);
  const lipM = new THREE.Mesh(paint(prep(lips), flesh), S.gore);
  h.bones.chest.add(ribM, lipM);
  // 코어에서 퍼지는 빛나는 핏줄(코어 재질을 같이 써서 충전할 때 같이 밝아짐)
  const veins = [];
  const vr = seeded(7);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + vr() * 0.4;
    const pts = [];
    let x = Math.cos(a) * 0.08;
    let y = Math.sin(a) * 0.08;
    for (let j = 0; j < 6; j++) {
      // 가슴 겉면(대략 타원)을 따라 바깥으로
      const zz = Math.sqrt(Math.max(0, 1 - (x / 0.23) ** 2 - ((y - 0.1) / 0.32) ** 2)) * 0.158 + 0.004;
      pts.push(new THREE.Vector3(x * k, y * k, zz * k));
      x += Math.cos(a + (vr() - 0.5) * 0.9) * 0.035;
      y += Math.sin(a + (vr() - 0.5) * 0.9) * 0.035;
    }
    veins.push(taperTube(pts, 0.007 * k, 0.002 * k, 12, 5));
  }
  const veinM = new THREE.Mesh(merge(veins), coreMat);
  h.bones.chest.add(veinM);
  return core;
}

// 피·때 칠하기: 키트가 만든 이 사람 몸의 꼭짓점 색을 고칩니다(몸마다 기하가 따로라 다른 사람에게 번지지 않음).
// 입가에서 턱·가슴으로 흘러내린 피, 손·팔뚝의 핏자국, 옷에 튄 얼룩, 아래로 갈수록 흙때.
function bloodify(h, amount, rr, runner) {
  const g = h.skin.geometry;
  const col = g.attributes.color;
  const pos = g.attributes.position;
  if (!col) return;
  const k = h.spec.S.k;
  const hc = h.rig.HC;
  const ox = rr() * 50;
  const blood = [0.085, 0.008, 0.01];
  const sm = (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const side = rr() < 0.5 ? -1 : 1;
  const uv = LOW_Q ? null : new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2);
  if (uv) g.setAttribute('uv1', uv);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (uv) uv.setXY(i, (x + .4 * z) / k + ox % 1, (y - .3 * z) / k + (ox * .61) % 1);
    let m = 0;
    // 입가·턱 아래로 흐른 줄기
    const dy = (hc.y - y) / k;
    if (z > 0.02 * k && Math.abs(x) < 0.07 * k && dy > 0.04 && dy < 0.42) {
      const streak = vnoise(x * 60 / k + ox, y * 5 / k, 0);
      m = Math.max(m, sm(0.42, 0.62, streak + 0.25 * (1 - dy / 0.42)) * sm(0.0, 0.03 * k, z) * (dy < 0.09 ? 1.2 : 1));
    }
    // 가슴 한쪽 큰 얼룩
    const cy = hc.y - 0.38 * k;
    const dc = Math.hypot((x - side * 0.07 * k) / 1.0, (y - cy) / 1.3) / k;
    if (z > 0) m = Math.max(m, sm(0.16, 0.05, dc + 0.08 * vnoise(x * 30 + ox, y * 30, z * 30)) * 0.9);
    // 손·팔뚝
    if (y < hc.y - 0.45 * k && y > hc.y - 0.95 * k && Math.abs(x) > 0.2 * k) m = Math.max(m, sm(0.5, 0.75, vnoise(x * 25 / k + ox, y * 25 / k, z * 25 / k)));
    // 여기저기 튄 얼룩
    m = Math.max(m, sm(0.74, 0.86, vnoise(x * 9 / k + ox, y * 9 / k, z * 9 / k)) * 0.8);
    m *= amount;
    // 아래로 갈수록 흙때
    const dirt = sm(0.55 * k, 0.0, y) * 0.35;
    let r = col.getX(i) * (1 - dirt);
    let gg = col.getY(i) * (1 - dirt);
    let b = col.getZ(i) * (1 - dirt * 1.1);
    // 빠른 적은 낡은 주황색 조끼와 역 V자 반사띠로 멀리서도 구별할 수 있다.
    if (runner && Math.abs(x) < .185 * k && dy > .22 && dy < .67) {
      const stripe = Math.abs(dy - .37 - .68 * Math.abs(x / k));
      const line = sm(.06, .015, stripe);
      r += (.85 - r) * line;
      gg += (.82 - gg) * line;
      b += (.58 - b) * line;
    }
    r += (blood[0] - r) * m;
    gg += (blood[1] - gg) * m;
    b += (blood[2] - b) * m;
    col.setXYZ(i, r, gg, b);
  }
  col.needsUpdate = true;
}

function cloneKitMats(h) {
  const src = Array.isArray(h.skin.material) ? h.skin.material : [h.skin.material];
  const out = src.map((m) => {
    const c = m.clone();
    // 같은 셰이더를 쓰도록 키트 재질의 패치·캐시 키를 그대로 둡니다.
    c.onBeforeCompile = m.onBeforeCompile;
    c.customProgramCacheKey = m.customProgramCacheKey;
    if (!LOW_Q && /:(knit|twill|body|skin)$/.test(m.name)) {
      c.map = shared().weathering;
      if (c.isMeshPhysicalMaterial) c.roughnessMap = c.map;
    }
    if (!c.emissive) c.emissive = new THREE.Color(0);
    return c;
  });
  h.skin.material = Array.isArray(h.skin.material) ? out : out[0];
  return out;
}

const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _lk = new THREE.Vector3();
const _qs = new THREE.Quaternion();
const qx = (a) => _q.clone().setFromEuler(_e.set(a, 0, 0));

function buildZombie(kind, size = 1) {
  const cfg = KINDS[kind];
  const root = new THREE.Group();
  const body = new THREE.Group();
  const baseScale = cfg.scale * rnd(0.95, 1.05);
  const wide = kind === 'brute' ? 1.28 : kind === 'boss' ? 1.15 : kind === 'runner' ? 0.9 : 1;
  root.add(body);

  // ---------- 판정용 뼈대(예전과 같은 피벗, 메시 없음, 보이지 않음) ----------
  const rig = new THREE.Group();
  rig.name = 'hit-rig';
  body.add(rig);
  const parts = {};
  const pivot = (parent, x, y, z) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  };
  const hips = pivot(rig, 0, 0.93, 0);
  parts.hips = hips;
  for (const sx of [-1, 1]) {
    const leg = pivot(hips, sx * 0.1, -0.02, 0);
    const knee = pivot(leg, 0, -0.46, 0);
    parts[sx < 0 ? 'legL' : 'legR'] = leg;
    parts[sx < 0 ? 'kneeL' : 'kneeR'] = knee;
  }
  const spine = pivot(hips, 0, 0.08, 0);
  parts.spine = spine;
  const head = pivot(spine, 0, 0.64, 0);
  parts.head = head;
  const jaw = pivot(head, 0, 0.03, 0.035);
  parts.jaw = jaw;
  if (kind === 'brute') head.scale.setScalar(0.85);
  if (kind === 'boss') head.scale.setScalar(0.8);
  for (const sx of [-1, 1]) {
    const sh = pivot(spine, sx * 0.26, 0.5, 0);
    const el = pivot(sh, 0, -0.28, 0);
    parts[sx < 0 ? 'armL' : 'armR'] = sh;
    parts[sx < 0 ? 'foreL' : 'foreR'] = el;
  }
  if (kind === 'brute') parts.spine.scale.set(1.0, 1.05, 1.1);
  const anchors = {};
  anchors.head = new THREE.Object3D();
  anchors.head.position.set(0, 0.1, 0.02);
  head.add(anchors.head);
  anchors.chest = new THREE.Object3D();
  anchors.chest.position.set(0, 0.3, 0.05);
  spine.add(anchors.chest);
  anchors.hip = new THREE.Object3D();
  hips.add(anchors.hip);
  let coreMat = null;
  if (kind === 'boss') {
    coreMat = new THREE.MeshStandardMaterial({ color: '#ff7a2a', emissive: '#ff5a10', emissiveIntensity: 1.6, roughness: 0.25, metalness: 0 });
    anchors.core = new THREE.Object3D();
    anchors.core.position.set(0, 0.32, 0.16);
    spine.add(anchors.core);
  }

  // ---------- 보이는 몸(사람 키트) ----------
  // 생김새는 한 번 정해 두고(look), 같은 생김새로 mid 몸과 hero 몸(가까이 왔을 때 쓰는 대역)을 만듭니다.
  // seed·옷·피 칠 씨앗이 같아서 바꿔 끼워도 같은 사람으로 보입니다.
  const look = {
    seed: Math.floor(Math.random() * 1e9),
    bloodSeed: Math.floor(Math.random() * 1e9),
    skin: kind === 'boss' ? '#5f665a' : '#' + new THREE.Color(pick(SKIN)).multiplyScalar(rnd(0.72, 0.9)).getHexString(),
    top: kind === 'boss' ? 'none' : pick(kind === 'runner' ? ['tank', 'tshirt', 'tshirt'] : kind === 'brute' ? ['tank', 'tshirt'] : ['tshirt', 'shirt', 'dressshirt', 'hoodie', 'polo', 'jacket', 'tshirt']),
    bottom: kind === 'runner' ? pick(['shorts', 'jeans', 'tracksuit']) : kind === 'boss' ? 'trousers' : pick(['jeans', 'trousers', 'jeans']),
    hair: kind === 'brute' || kind === 'boss' ? 'bald' : pick(['short', 'short', 'long', 'curly', 'bald', 'ponytail']),
    hairCol: pick(HAIR),
    body: kind === 'brute' || kind === 'boss' ? 'heavy' : kind === 'runner' ? 'slim' : pick(['average', 'average', 'slim', 'heavy']),
    topCol: kind === 'boss' ? '#3a2a38' : kind === 'runner' ? pick(['#c25e26', '#b44b1b', '#dc722b']) : pick(SHIRT),
    botCol: kind === 'boss' ? '#2a2530' : pick(PANTS),
    shoes: kind === 'brute' || kind === 'boss' ? 'boots' : pick(['sneakers', 'dress', 'boots', 'sneakers']),
    dirt: kind === 'boss' ? 0.9 : rnd(0.55, 0.85),
    accent: pick(['#8a2a22', '#6a6a60', '#2f4a5a']),
    blood: kind === 'boss' ? 0.5 : rnd(0.7, 1),
    poseT: rnd(0, 20)
  };
  const HEAD_S = kind === 'boss' ? 1.2 : 1;
  // 왼팔이 없는 걷는 좀비(예전과 같은 확률)
  const missing = kind === 'walker' && Math.random() < 0.18;
  const S = shared();
  const extra = [];

  // 몸 하나(사람 + 피 칠 + 눈빛 + 장비 + 잘린 목·팔 + 손 닿을 자리)
  const dress = (tier) => {
    const hh = makeHuman({
      tier,
      seed: look.seed,
      build: { age: 'adult', height: kind === 'brute' ? BASE_H + 0.05 : BASE_H, bodyType: look.body },
      skin: look.skin,
      hair: { style: look.hair, color: look.hairCol },
      face: { expression: 'zombie' },
      outfit: {
        top: { type: look.top, color: look.topCol },
        bottom: { type: look.bottom, color: look.botCol },
        shoes: look.shoes,
        torn: true,
        dirt: look.dirt,
        accent: look.accent
      },
      pose: 'lurch',
      poseOpts: { speed: 0.4 },
      shadowBlob: false
    });
    hh.pose('lurch', look.poseT, { speed: 0.4 });
    // 비틀걸음은 머리를 한쪽으로 기울입니다. 보이는 머리·가슴이 판정 구 가운데에 오도록 몸을 조금 옮깁니다(판정 구는 그대로).
    hh.root.position.set(0.06, 0, kind === 'runner' ? 0.07 : kind === 'brute' ? -0.03 : 0);
    const v = { h: hh, tier, mats: cloneKitMats(hh), core: null };
    bloodify(hh, look.blood, seeded(look.bloodSeed), kind === 'runner');
    const kk = hh.spec.S.k;
    // 눈빛(노란 점). 키트 눈 자리(머리 소켓에서 좌우 3.1cm, 위 3.1cm, 앞 7.5cm, 머리 크기 배율)에 작게.
    // 덩치·보스는 가면·장비에서 따로 붙입니다.
    if (kind === 'walker' || kind === 'runner') {
      const hs = hh.spec.S.headS;
      for (const sx of [-1, 1]) {
        const e = new THREE.Mesh(S.eyeGeo, S.glow);
        e.scale.set(0.0062 * hs, 0.004 * hs, 0.003 * hs);
        e.position.set(sx * 0.031 * hs, 0.031 * hs, (tier === 'hero' ? 0.0775 : 0.08) * hs);
        hh.socket('head').add(e);
      }
    }
    if (kind === 'brute') bruteGear(hh);
    if (kind === 'boss') {
      v.core = bossGear(hh, coreMat);
      // 오른팔을 키운 변이(예전 모형도 오른팔이 1.55배 굵었음). 왼팔·허벅지도 굵게, 머리는 1.2배로 키워
      // 늘린 보통 사람이 아니라 덩어리진 거인으로 보이게 합니다. 머리 크기는 판정 구 반지름(0.47m)에 맞춘 값입니다.
      hh.bones.armR.scale.set(1.3, 1.12, 1.3);
      hh.bones.armL.scale.set(1.16, 1.05, 1.16);
      hh.bones.thighL.scale.set(1.3, 1, 1.3);
      hh.bones.thighR.scale.set(1.3, 1, 1.3);
      hh.bones.head.scale.setScalar(HEAD_S);
    }
    if (missing) {
      hh.bones.foreL.scale.setScalar(0.001);
      const st = S.stump(0.045 * kk);
      const dir = hh.bones.foreL.position.clone().normalize();
      const flesh = new THREE.Mesh(st.flesh, S.gore);
      const boneM = new THREE.Mesh(st.bone, S.bone);
      for (const m of [flesh, boneM]) {
        m.position.copy(hh.bones.foreL.position).multiplyScalar(0.92);
        m.quaternion.setFromUnitVectors(_v.set(0, 1, 0), dir);
        hh.bones.armL.add(m);
      }
      extra.push(st.flesh, st.bone);
    }
    // 머리가 날아갔을 때 드러나는 목
    const neckSt = S.stump(0.05 * kk);
    v.neck = new THREE.Group();
    v.neck.add(new THREE.Mesh(neckSt.flesh, S.gore), new THREE.Mesh(neckSt.bone, S.bone));
    v.neck.position.set(0, (hh.rig.BIND.head.y - hh.rig.BIND.neck.y) * 0.55, 0.005);
    v.neck.visible = false;
    hh.bones.neck.add(v.neck);
    extra.push(neckSt.flesh, neckSt.bone);
    // 물기에서 손이 닿을 자리(사람 root 기준)
    v.reachL = new THREE.Object3D();
    v.reachR = new THREE.Object3D();
    hh.root.add(v.reachL, v.reachR);
    body.add(hh.root);
    return v;
  };

  // ?q=low(느린 노트북): 덩치는 mid, 걷는·달리는 좀비는 far 단계(삼각형 약 1/6)로
  const tier = kind === 'boss' ? 'hero' : kind === 'brute' ? (LOW_Q ? 'mid' : 'hero') : LOW_Q ? 'far' : 'mid';
  const base = dress(tier);
  let cur = base;
  let h = base.h;
  let hero = null; // 가까이 왔을 때 쓰는 hero 대역(걷는·달리는 좀비만, 대기실에서 미리 만듦)
  const k = h.spec.S.k;

  // 발밑 그림자(쓰러질 때 몸과 같이 돌지 않게 root 에)
  const blob = new THREE.Mesh(S.blobGeo, S.blob);
  blob.position.y = 0.02;
  blob.renderOrder = -1;
  root.add(blob);

  const z = {
    kind, root, body, parts, anchors, coreMat, cfg, core: base.core,
    radii: {}, phase: Math.random() * 10, blob,
    limp: Math.random() < 0.3 ? rnd(0.15, 0.35) : 0,
    armPose: kind === 'runner' ? rnd(-0.3, 0.2) : rnd(-1.55, -1.1),
    sway: rnd(0.8, 1.3),
    headGone: false
  };
  // 재사용할 때 이전 판의 배율이 누적되지 않게 원래 체격에서 계산합니다.
  // 발을 원점에 둔 body 아래에 보이는 몸과 판정 뼈대가 함께 있습니다.
  function resize(factor) {
    const s = baseScale * factor;
    body.scale.set(s * wide, s, s * wide);
    blob.scale.set(0.95 * s * wide, 1, 0.8 * s);
    z.scale = s;
    z.height = 1.78 * s;
    z.radii.head = 0.17 * s * (kind === 'brute' || kind === 'boss' ? 0.9 : 1);
    z.radii.chest = 0.3 * s * wide;
    z.radii.hip = 0.27 * s * wide;
  }
  resize(size);
  Object.defineProperty(z, 'human', { get: () => h });
  Object.defineProperty(z, 'mats', { get: () => (hero ? base.mats.concat(hero.mats) : base.mats) });
  Object.defineProperty(z, 'tier', { get: () => cur.tier });
  Object.defineProperty(z, 'hasHero', { get: () => Boolean(hero) });
  Object.defineProperty(z, 'heroRoot', { get: () => (hero ? hero.h.root : null) });

  // 대역 만들기(대기실에서만 부릅니다. hero 하나에 70~100ms)
  z.addHero = () => {
    if (hero || z.disposed || kind === 'brute' || kind === 'boss' || LOW_Q) return false;
    hero = dress('hero');
    hero.h.root.visible = false;
    // 키트 hero 옷은 천 광택(sheen)이 더해져 같은 색이라도 mid 보다 밝고 흐리게(채도 낮게) 그려집니다.
    // 바꿔 끼울 때 튀지 않게 옷 광택을 줄이고 밝기를 조금 내립니다(같은 거리에서 재어 맞춘 값).
    for (const m of hero.mats) {
      if (m.sheen > 0.2) m.sheen *= 0.3;
      if (m.color) m.color.multiplyScalar(HERO_DIM);
    }
    HERO.built++;
    if (z.headGone) {
      hero.h.bones.head.scale.setScalar(0.001);
      hero.neck.visible = true;
    }
    return true;
  };
  // 그리는 몸 바꾸기. 자세 시각·움직임을 그대로 넘기고, 덧씌운 자세(손 뻗기·움찔)는 다음 animate 가 다시 겁니다.
  const use = (v) => {
    if (v === cur) return;
    const prev = cur;
    cur = v;
    h = v.h;
    h.ik('armL', null).ik('armR', null).setBone('spine', null).setBone('chest', null).hand('L', null).hand('R', null).lookAt(null);
    h.pose(prev.h.motion, prev.h.time, Object.assign({}, lastOpts, { instant: true }));
    looking = false;
    h.update(0);
    prev.h.root.visible = false;
    h.root.visible = true;
    reaching = false;
    if (v.tier === 'hero' && v !== base) HERO.live++;
    if (prev.tier === 'hero' && prev !== base) HERO.live--;
  };

  // 맞았을 때 쏜 사람 색으로 번쩍(이 좀비 재질만)
  z.flash = (color, kk) => {
    // 멀리 있거나 맞지 않은 몸의 모든 재질을 매 프레임 다시 쓰지 않는다.
    if (!kk && !cur.lit) return;
    for (const m of cur.mats) {
      if (color !== cur.litColor) m.emissive.set(color);
      m.emissiveIntensity = kk;
    }
    cur.lit = kk > 0;
    cur.litColor = color;
  };
  z.hideHead = () => {
    head.scale.setScalar(0.001);
    for (const v of [base, hero]) {
      if (!v) continue;
      v.h.bones.head.scale.setScalar(0.001);
      v.neck.visible = true;
    }
    z.headGone = true;
  };
  z.destroy = () => {
    if (z.disposed) return;
    use(base);
    z.disposed = true;
    for (const v of [base, hero]) {
      if (!v) continue;
      v.mats.forEach((m) => m.dispose());
      v.h.dispose();
    }
    if (hero) HERO.built--;
    extra.forEach((g) => g.dispose());
    if (coreMat) coreMat.dispose();
  };
  // 게임에서 빠질 때: 버리지 않고 같은 종류 대기열에 넣어 다음에 다시 씁니다(만드는 시간 10~70ms 를 아낌).
  z.recycle = () => {
    root.removeFromParent();
    use(base);
    const q = POOL[kind];
    if (q.length >= POOL_MAX || z.disposed) z.destroy();
    else if (!q.includes(z)) q.push(z);
  };
  z.dispose = z.recycle;
  z.reset = (size = 1) => {
    resize(size);
    use(base);
    root.position.set(0, 0, 0);
    root.rotation.set(0, 0, 0);
    body.rotation.set(0, 0, 0);
    body.position.set(0, 0, 0);
    head.scale.setScalar(kind === 'brute' ? 0.85 : kind === 'boss' ? 0.8 : 1);
    for (const v of [base, hero]) {
      if (!v) continue;
      v.h.bones.head.scale.setScalar(HEAD_S);
      v.neck.visible = false;
      for (const m of v.mats) m.emissiveIntensity = 0;
    }
    z.headGone = false;
    z.phase = Math.random() * 10;
    wasDead = false;
    looking = false;
    h.lookAt(null);
    reaching = false;
    mode = '';
    h.ik('armL', null).ik('armR', null).setBone('spine', null).setBone('chest', null).hand('L', null).hand('R', null);
    h.pose('lurch', rnd(0, 20), { speed: 0.4, instant: true });
    z.flash('#000000', 0);
    z.animate(0, { speed: 0.5, atk: -1, flinch: 0, dead: 0 });
  };

  let mode = '';
  let looking = false;
  let camD = 99;
  let lastOpts = { speed: 0.4 };
  let reaching = false;
  let wasDead = false;
  const setMode = (name, opts, dt) => {
    const key = name + (opts.upper || '');
    if (dt === 0 || key !== mode) opts.instant = dt === 0;
    mode = key;
    lastOpts = opts;
    h.pose(name, undefined, opts);
  };
  // 카메라와의 거리로 mid ↔ hero 바꾸기(동시에 HERO.max 마리까지). 5m 안에 들어오면 hero, 6.5m 밖으로 나가면 mid.
  const lod = () => {
    if (!LOD_CAM) return;
    root.getWorldPosition(_v);
    const d = Math.hypot(_v.x - LOD_CAM.position.x, _v.z - LOD_CAM.position.z);
    camD = d;
    if (!hero) return;
    if (cur === base && d < 5 && HERO.live < HERO.max) use(hero);
    else if (cur === hero && d > 6.5) use(base);
  };

  // 걷기·물기·쓰러짐. st: { speed(0~1), atk(물기 진행 0~1, <0 이면 안 함), flinch(0~1), dead(0~1) }
  z.animate = (dt, st) => {
    const p = parts;
    // --- 판정 뼈대: 예전 그대로 ---
    if (st.dead > 0) {
      const kk = Math.min(1, st.dead * 3);
      p.armL.rotation.x += (0.3 - p.armL.rotation.x) * kk * 0.2;
      p.armR.rotation.x += (0.2 - p.armR.rotation.x) * kk * 0.2;
      p.foreL.rotation.x += (-0.3 - p.foreL.rotation.x) * 0.2;
      p.foreR.rotation.x += (-0.3 - p.foreR.rotation.x) * 0.2;
      p.jaw.rotation.x = 0.5;
      if (st.lite) return;
      // 보이는 몸: 힘이 빠져 늘어짐(쓰러지는 회전은 게임이 body 에 줍니다)
      if (!wasDead) {
        wasDead = true;
        h.ik('armL', null).ik('armR', null).lookAt(null);
        looking = false;
        h.setBone('spine', null).setBone('chest', null);
        h.pose('idle', undefined, {});
        h.hand('L', 'relaxed').hand('R', 'relaxed');
        mode = 'idle';
      }
      h.update(dt);
      return;
    }
    lod();
    const sp = st.speed;
    z.phase += dt * (1.6 + sp * 9) * z.sway;
    const w = Math.sin(z.phase);
    const w2 = Math.sin(z.phase + Math.PI);
    const stride = 0.25 + sp * 0.35;
    p.legL.rotation.x = w * stride - z.limp * 0.3;
    p.legR.rotation.x = w2 * stride;
    p.kneeL.rotation.x = Math.max(0, -w) * (0.5 + z.limp);
    p.kneeR.rotation.x = Math.max(0, -w2) * 0.5;
    p.hips.position.y = 0.93 + Math.abs(Math.cos(z.phase)) * 0.025 * (1 + sp);
    p.hips.rotation.y = w * 0.1;
    const lean = (kind === 'runner' ? 0.38 : kind === 'brute' ? 0.14 : 0.2) + st.flinch * -0.55;
    p.spine.rotation.x = lean;
    p.spine.rotation.z = w * 0.07;
    p.spine.rotation.y = -w * 0.12;
    p.head.rotation.x = -lean * 0.6 + Math.sin(z.phase * 0.5) * 0.08 + st.flinch * 0.7;
    p.head.rotation.z = Math.sin(z.phase * 0.7 + 1) * 0.16;
    p.jaw.rotation.x = 0.2 + Math.max(0, Math.sin(z.phase * 0.9)) * 0.3 + (st.atk >= 0 ? 0.3 : 0);
    const bob = Math.sin(z.phase * 0.5) * 0.12;
    let armX = z.armPose + bob;
    if (kind === 'runner') armX = -0.5 + w * 0.9;
    let a = 0;
    if (st.atk >= 0) {
      a = Math.sin(st.atk * Math.PI);
      armX = -1.45 + a * 0.9;
      p.spine.rotation.x = lean + a * 0.35;
      p.head.rotation.x = a * 0.5;
      p.jaw.rotation.x = 0.55 + a * 0.4;
    }
    p.armL.rotation.x = armX;
    p.armR.rotation.x = armX + (kind === 'runner' ? -w * 1.8 : 0.08);
    p.armL.rotation.z = 0.12;
    p.armR.rotation.z = -0.12;
    p.foreL.rotation.x = -0.3 + Math.sin(z.phase * 0.6) * 0.15;
    p.foreR.rotation.x = -0.3 - Math.sin(z.phase * 0.6) * 0.15;
    if (coreMat) coreMat.emissiveIntensity = 1.2 + (st.charge || 0) * 4 + Math.sin(z.phase * 3) * 0.3;

    if (st.lite) return; // 균형 측정(그리지 않음): 판정 뼈대까지만
    // --- 보이는 몸 ---
    // 게임 속도(0~1)는 초속/3.6. 사람 키트는 몸 크기(s) 기준 초속을 받습니다.
    const mps = (sp * 3.6) / z.scale;
    if (kind === 'runner' && sp > 0.3) setMode('run', { speed: Math.max(2.2, mps), upper: 'lurch' }, dt);
    else setMode('lurch', { speed: Math.max(0.15, Math.min(1.6, mps)) }, dt);
    // 물기: 몸을 앞으로 숙이며 두 손을 얼굴 높이로 뻗어 할퀴기
    if (a > 0.02) {
      // 숙이기: 움직임이 정한 척추 회전 위에 앞으로 더 숙인 만큼만 얹습니다(척추 고정은 팔 풀이 뒤에 적용됨).
      // 덩치는 플레이어보다 커서 숙이지 않고 가슴 높이로 팔을 뻗습니다(예전 자세 그대로, 거꾸로 돌리기 없음).
      const big = kind === 'brute';
      const lunge = big ? 0 : 0.06 + a * 0.4;
      h.setBone('spine', null);
      h.setBone('spine', big ? qx(0.15 + a * 0.45) : _qs.copy(h.bones.spine.quaternion).multiply(qx(lunge)));
      const reach = (0.42 + a * 0.2) * k;
      // 그래서 손 목표를 척추 둘레로 그만큼 거꾸로 돌려 둬야 숙인 뒤 손이 얼굴 높이에 옵니다.
      const piv = h.rig.BIND.spine;
      const unlean = (o, x, y, zz) => {
        const dy = y - piv.y;
        const dz = zz - piv.z;
        const c = Math.cos(-lunge);
        const sn = Math.sin(-lunge);
        o.position.set(x, piv.y + dy * c - dz * sn, piv.z + dy * sn + dz * c);
      };
      unlean(cur.reachL, 0.22 * k, (1.22 + a * 0.16) * k, reach);
      unlean(cur.reachR, -0.22 * k, (1.26 + a * 0.12) * k, reach * 0.96);
      h.ik('armL', cur.reachL.getWorldPosition(_v)).ik('armR', cur.reachR.getWorldPosition(_v));
      if (!reaching) h.hand('L', 'relaxed').hand('R', 'relaxed');
      reaching = true;
    } else if (reaching) {
      reaching = false;
      h.ik('armL', null).ik('armR', null).setBone('spine', null);
      h.hand('L', null).hand('R', null);
    }
    // 가까이 오면 플레이어(카메라)를 노려봅니다. 보이는 머리만 돌고 판정 구는 그대로입니다.
    // 물 때 몸을 앞으로 숙이는 각(척추 고정)만큼 시선 목표를 올려, 숙여도 얼굴이 카메라를 향하게 합니다.
    const look = camD < 7 && kind !== 'boss' && !z.headGone;
    if (look) {
      _lk.copy(LOD_CAM.position);
      if (a > 0.02 && kind !== 'brute') _lk.y += camD * Math.tan(0.06 + a * 0.4);
      h.lookAt(_lk);
    } else if (looking) h.lookAt(null);
    looking = look;
    // 맞아서 움찔(뒤로 젖힘)
    if (st.flinch > 0.02) h.setBone('chest', qx(-0.55 * st.flinch));
    else h.setBone('chest', null);
    h.update(dt);
  };
  z.animate(0, { speed: 0.5, atk: -1, flinch: 0, dead: 0 });
  return z;
}

// 가까이 온 좀비를 hero 로 그리기: 대역 수와 지금 쓰는 수.
const HERO = { built: 0, live: 0, max: 3, cap: 10 };
const HERO_DIM = 0.9;
let LOD_CAM = null;
// 대기실·결과 화면처럼 한가할 때만 hero 대역을 만듭니다(싸움 중에 만들면 70~100ms 멈칫).
let IDLE = true;
let stepTimer = 0;
export function setZombieIdle(idle) {
  IDLE = Boolean(idle);
  if (IDLE && !stepTimer && RESERVE) stepTimer = setTimeout(step, 600);
}
export function zombieLodStats() {
  return { built: HERO.built, live: HERO.live, max: HERO.max, pool: Object.fromEntries(Object.entries(POOL).map(([kd, q]) => [kd, q.length])), heroPooled: POOL.walker.concat(POOL.runner).filter((z) => z.hasHero).length };
}

const POOL = { walker: [], runner: [], brute: [], boss: [] };
const POOL_MAX = 40; // 10명이면 한꺼번에 40마리
export function makeZombie(kind = 'walker', size = 1) {
  if (!KINDS[kind]) kind = 'walker';
  const q = POOL[kind];
  // 대역이 있는 좀비부터 꺼냅니다(가까이 올 가능성이 있는 먼저 나온 좀비가 hero 로 그려지게)
  let i = q.length - 1;
  for (let j = q.length - 1; j >= 0; j--) {
    if (q[j].hasHero) {
      i = j;
      break;
    }
  }
  const z = i >= 0 ? q.splice(i, 1)[0] : null;
  if (z) {
    z.reset(size);
    return z;
  }
  return buildZombie(kind, size);
}

// 처음 나올 때 멈칫하지 않게: 첫 웨이브에 필요한 만큼 미리 만들어 셰이더를 컴파일하고 대기열에 넣어 둡니다.
// 하나씩(종류별)은 끝까지 대기열 밖에 들고 있어 좀비가 다 사라져도 셰이더 프로그램이 버려지지 않습니다.
let RESERVE = null;
let REND = null;
const UP = { scene: null, cam: null };
const _vp = new THREE.Vector4();
const _sc = new THREE.Vector4();
// 처음 보일 때 기하(hero 하나 2~3MB)를 GPU 로 올리느라 멈칫하지 않게, 실제 장면에 넣어 1x1 픽셀 칸에 한 번 그려 미리 올립니다.
// 같은 장면·조명·톤 매핑으로 그려야 셰이더 프로그램이 따로 늘지 않습니다. 다음 프레임이 화면 전체를 다시 그립니다.
function upload(obj, show) {
  if (!REND || !UP.scene) return;
  const was = show ? show.visible : true;
  if (show) show.visible = true;
  const parent = obj.parent;
  const culled = [];
  obj.traverse((o) => {
    if (o.frustumCulled) {
      culled.push(o);
      o.frustumCulled = false;
    }
  });
  UP.scene.add(obj);
  REND.getViewport(_vp);
  REND.getScissor(_sc);
  const sct = REND.getScissorTest();
  REND.setViewport(0, 0, 1, 1);
  REND.setScissor(0, 0, 1, 1);
  REND.setScissorTest(true);
  try {
    REND.render(UP.scene, UP.cam);
  } catch (e) {
    /* 못 올려도 그릴 때 올립니다 */
  }
  REND.setViewport(_vp);
  REND.setScissor(_sc);
  REND.setScissorTest(sct);
  UP.scene.remove(obj);
  culled.forEach((o) => {
    o.frustumCulled = true;
  });
  if (parent) parent.add(obj);
  if (show) show.visible = was;
}
// 대기실에서 하나씩 더 만들 것: 8명 판에는 덩치가 4마리까지 나옵니다(hero 하나에 70~100ms).
const MORE = ['brute', 'walker', 'brute', 'walker', 'runner', 'walker', 'runner', ...Array.from({ length: 22 }, (_, i) => (i % 3 ? 'walker' : 'runner')), 'brute', 'brute'];
function step() {
  stepTimer = 0;
  if (!IDLE) return;
  const kd = MORE.shift();
  if (kd) {
    if (POOL[kd].length < POOL_MAX) POOL[kd].push(buildZombie(kd));
  } else {
    // 대기열의 걷는·달리는 좀비에 hero 대역을 하나씩
    if (HERO.built >= HERO.cap || LOW_Q) return;
    const z = POOL.walker.find((q) => !q.hasHero) || POOL.runner.find((q) => !q.hasHero);
    if (!z) return;
    if (z.addHero()) upload(z.root, z.heroRoot);
  }
  // hero 대역은 하나에 70~100ms 라 대기실 화면이 덜 끊기게 띄엄띄엄 만듭니다.
  stepTimer = setTimeout(step, kd ? 250 : 600);
}
let WARM = false;
export function warmZombies(renderer, scene, camera) {
  if (WARM) return;
  WARM = true;
  LOD_CAM = LOD_CAM || camera;
  REND = renderer;
  UP.scene = scene;
  UP.cam = camera;
  // 첫 화면과 방 코드(소켓 연결)가 늦지 않게 조각내 만듭니다. 한 조각은 50ms 안팎이고 사이사이 다른 일(소켓·그리기)이 돕니다.
  const plan = [];
  for (const [kd, n] of [['walker', 7], ['runner', 3], ['brute', 2], ['boss', 1]]) for (let i = 0; i < n; i++) plan.push(kd);
  const resKinds = ['walker', 'runner', 'brute', 'boss'];
  const list = [];
  const res = [];
  const later = (fn) => setTimeout(fn, 0);
  const build = () => {
    const t0 = performance.now();
    while ((plan.length || resKinds.length) && performance.now() - t0 < 50) {
      if (plan.length) list.push(buildZombie(plan.shift()));
      else res.push(buildZombie(resKinds.shift()));
    }
    if (plan.length || resKinds.length) later(build);
    // 바로 시작하는 판(?autostart)에도 가까운 좀비가 hero 로 보이게 둘은 지금 대역을 만듭니다(셰이더도 같이 컴파일).
    else if (LOW_Q) later(finish);
    else later(() => {
      list[6].addHero();
      later(() => {
        list[9].addHero();
        later(finish);
      });
    });
  };
  const finish = () => {
    RESERVE = res;
    const g = new THREE.Group();
    g.position.set(0, -60, 0);
    [...list, ...RESERVE].forEach((z) => g.add(z.root));
    const hidden = [];
    g.traverse((o) => {
      if (!o.visible) {
        hidden.push(o);
        o.visible = true;
      }
    });
    scene.add(g);
    try {
      renderer.compile(scene, camera);
    } catch (e) {
      /* 컴파일 실패해도 그릴 때 다시 합니다 */
    }
    upload(g, null);
    scene.remove(g);
    hidden.forEach((o) => {
      o.visible = false;
    });
    RESERVE.forEach((z) => z.root.removeFromParent());
    list.forEach((z) => z.recycle());
    // 대기실에서 하나씩 더 만들어 둬 싸움 중에 새로 만들며 멈칫하지 않게 합니다.
    if (!stepTimer) stepTimer = setTimeout(step, 2500);
  };
  later(build);
}
