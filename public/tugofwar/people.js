// 줄다리기 사람들: 공통 사람 키트(/common/human.js)로 만든 아이들(줄 당기는 두 팀), 단상 위 북 치는 응원단장, 관중(어른 무리 + 앞줄 의자에 앉은 아이들).
// 몸은 키트의 SkinnedMesh 하나씩이고, 줄은 scene.js 가 그린 밧줄을 기준으로 매 프레임 두 손을 맞춥니다.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeHuman, makeCrowd as makeKitCrowd } from '/common/human.js';

const TAU = Math.PI * 2;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const lerp = (a, b, t) => a + (b - a) * t;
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
const pick = (R, arr) => arr[Math.floor(R() * arr.length) % arr.length];
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
// 둥근 상자(모서리가 빛을 받음)
const RB = (w, h, d, r, s = 3) => new RoundedBoxGeometry(w, h, d, s, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4));
// 기하에 꼭짓점 색을 한 색으로 칠합니다(합칠 때 재질 하나로 여러 색)
function tint(geo, color, jitter = 0, seed = 1) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const n = g.attributes.position.count;
  const c = new THREE.Color(color);
  const R = seeded(seed);
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 3) {
    const k = 1 + (R() - 0.5) * jitter;
    for (let j = 0; j < 3 && i + j < n; j++) {
      arr[(i + j) * 3] = c.r * k;
      arr[(i + j) * 3 + 1] = c.g * k;
      arr[(i + j) * 3 + 2] = c.b * k;
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}
const mergeT = (list) => mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)), false);

// 키는 1.28~1.36m(밧줄 높이 0.64m 는 모두 같아서, 더 큰 아이는 덜 젖혔을 때 앞 손이 줄에 닿지 않습니다)
// 사람 단계: ?kids=hero|mid|far 로 바꿔 볼 수 있습니다(기본 mid: 경기 카메라에서 아이 키가 화면 높이의 1/4 안팎)
const qs = new URLSearchParams(location.search);
export const KID_TIER = ['hero', 'mid', 'far'].includes(qs.get('kids')) ? qs.get('kids') : 'mid';

const KID_SKINS = ['#e8b996', '#e0ac85', '#d9a47f', '#eabf9c', '#d49c74', '#e4b28c'];
const KID_HAIR = ['#15100c', '#1f1510', '#2b1d14', '#3a2819', '#100d0b', '#4a3020'];
// 팀 옷: 청팀은 파란 티·남색 반바지·흰 머리띠, 백팀은 흰 티·짙은 반바지·빨간 머리띠
export const TEAM_KIT = {
  blue: { top: '#2f6fe4', bottom: '#1b2f6b', band: '#ffffff' },
  white: { top: '#f6f3ea', bottom: '#2a2e38', band: '#e0332c' }
};

export function nameSpriteTexture(label, color) {
  return canvasTex(256, 112, (c, w) => {
    c.clearRect(0, 0, w, 112);
    c.fillStyle = 'rgba(8,12,22,.55)';
    c.beginPath();
    c.roundRect(24, 6, w - 48, 64, 30);
    c.fill();
    c.fillStyle = color;
    c.beginPath();
    c.roundRect(28, 10, w - 56, 56, 27);
    c.fill();
    c.lineWidth = 5;
    c.strokeStyle = '#ffffff';
    c.stroke();
    c.beginPath();
    c.moveTo(w / 2 - 14, 70);
    c.lineTo(w / 2 + 14, 70);
    c.lineTo(w / 2, 98);
    c.closePath();
    c.fillStyle = color;
    c.fill();
    c.fillStyle = '#0b0f17';
    c.font = '400 46px Anton, Impact, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(label, w / 2, 40);
  });
}
// 가슴·등 번호표(천에 옷핀 네 개)
function bibTexture(label, color) {
  return canvasTex(160, 128, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.fillStyle = '#fbfaf5';
    c.beginPath();
    c.roundRect(4, 4, w - 8, h - 8, 14);
    c.fill();
    c.fillStyle = color;
    c.beginPath();
    c.roundRect(12, 12, w - 24, h - 24, 9);
    c.fill();
    // 천 결
    for (let y = 14; y < h - 14; y += 3) {
      c.fillStyle = 'rgba(0,0,0,.035)';
      c.fillRect(12, y, w - 24, 1);
    }
    c.fillStyle = '#0b0f17';
    c.font = '400 70px Anton, Impact, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(label, w / 2, h / 2 + 4, w - 34);
    for (const [x, y] of [[14, 14], [w - 14, 14], [14, h - 14], [w - 14, h - 14]]) {
      c.fillStyle = '#9aa2ad';
      c.beginPath();
      c.arc(x, y, 5, 0, TAU);
      c.fill();
      c.fillStyle = '#e8ecf0';
      c.beginPath();
      c.arc(x - 1.5, y - 1.5, 2, 0, TAU);
      c.fill();
    }
  });
}
// 몸에 살짝 감기는 번호표 판(가로로 휜 판)
function bibGeometry(w, h, bend) {
  const g = new THREE.PlaneGeometry(w, h, 8, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / (w / 2);
    p.setZ(i, -bend * x * x);
  }
  g.computeVertexNormals();
  return g;
}

const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// 머리띠 띄우기: mid 단계 머리띠가 머리카락 껍질과 겹쳐 점선처럼 끊겨 보입니다(키트 요청 2).
// 키트가 고쳐질 때까지, 만든 몸 기하에서 '머리 뼈에만 붙고 accent 색이며 머리 가운데보다 위'인 꼭짓점을 머리 가운데에서 바깥으로 mm 만큼 밉니다.
// 눈 흰자(#ffffff)도 머리 뼈에 붙지만 머리 가운데보다 아래라 걸리지 않습니다. 기하는 사람마다 따로라 한 번만 밉니다.
function liftHeadband(h, accent, mm = 0.004) {
  const geo = h.skin && h.skin.geometry;
  if (!geo || geo.userData.bandLifted || !h.rig.HC) return 0;
  const P = geo.attributes.position, C = geo.attributes.color, SI = geo.attributes.skinIndex, SW = geo.attributes.skinWeight;
  if (!P || !C || !SI || !SW) return 0;
  const head = h.skeleton.bones.indexOf(h.bones.head);
  const ac = new THREE.Color(accent);
  const HC = h.rig.HC;
  let n = 0;
  for (let i = 0; i < P.count; i++) {
    if (SI.getX(i) !== head || SW.getX(i) < 0.99) continue;
    if (Math.abs(C.getX(i) - ac.r) + Math.abs(C.getY(i) - ac.g) + Math.abs(C.getZ(i) - ac.b) > 0.004) continue;
    _v.set(P.getX(i), P.getY(i), P.getZ(i));
    if (_v.y < HC.y + 0.01) continue;
    _s.subVectors(_v, HC).normalize();
    _v.addScaledVector(_s, mm);
    P.setXYZ(i, _v.x, _v.y, _v.z);
    n++;
  }
  P.needsUpdate = true;
  geo.userData.bandLifted = n;
  return n;
}
const lerpV = (a, b, t) => V().lerpVectors(a, b, t);
// 오른 다리 반바지 밑단 높이(바인드): 오른쪽(-X)에 있는 바지 색 꼭짓점 중 가장 낮은 것
function hemY(h, color) {
  const P = h.skin.geometry.attributes.position, C = h.skin.geometry.attributes.color;
  const tc = new THREE.Color(color);
  let y = Infinity;
  for (let i = 0; i < P.count; i++) {
    if (P.getX(i) > -0.03) continue;
    if (Math.abs(C.getX(i) - tc.r) + Math.abs(C.getY(i) - tc.g) + Math.abs(C.getZ(i) - tc.b) > 0.004) continue;
    y = Math.min(y, P.getY(i));
  }
  return Number.isFinite(y) ? y : h.rig.BIND.shinR.y + 0.25 * (h.rig.BIND.thighR.y - h.rig.BIND.shinR.y);
}
// 옷 겉면의 한 점(바인드 root 틀): 높이 y 에서, 축 ax(x,z)로부터 앞(+Z)에서 오른쪽(-X)으로 a 라디안 돈 쪽의 가장 바깥 꼭짓점(색이 color 인 것만).
// 번호표를 몸에 딱 붙이려고 실제 만든 기하에서 잽니다(체형·옷마다 둘레가 다름). yaw 는 그 방향을 보게 하는 Y 회전입니다.
function surfacePoint(h, color, a, y, ax, fallback) {
  const dir = V(-Math.sin(a), 0, Math.cos(a));
  const geo = h.skin.geometry;
  const P = geo.attributes.position, C = geo.attributes.color;
  const tc = new THREE.Color(color);
  let best = 0;
  for (let i = 0; i < P.count; i++) {
    if (Math.abs(P.getY(i) - y) > 0.015) continue;
    if (Math.abs(C.getX(i) - tc.r) + Math.abs(C.getY(i) - tc.g) + Math.abs(C.getZ(i) - tc.b) > 0.004) continue;
    const dx = P.getX(i) - ax.x, dz = P.getZ(i) - ax.z;
    const along = dx * dir.x + dz * dir.z;
    const off = Math.abs(dx * dir.z - dz * dir.x); // 그 방향 선에서 옆으로 떨어진 거리
    if (off < 0.02 && along > best) best = along;
  }
  if (!best) best = fallback;
  return { p: V(ax.x, y, ax.z).addScaledVector(dir, best + 0.004), yaw: Math.atan2(dir.x, dir.z) };
}

// ===================== 줄 당기는 아이 =====================
// root(자리) → mir(오른쪽 팀은 x 를 뒤집어 거울상: 두 팀 모두 줄이 카메라 쪽 옆구리를 지남) → tilt(넘어짐) → 사람 root(+Z 가 앞 → 깃발 쪽 +X 로 돌림)
export class Puller {
  // o: { team, seed, slot?, name?, color?, cpu, tier? }
  constructor(o) {
    this.o = o;
    this.team = o.team;
    const R = seeded((o.seed || 1) * 7919);
    const c = TEAM_KIT[o.team];
    const r0 = R();
    const girl = o.girl ?? r0 < 0.5;
    const li = o.look ?? Math.floor(R() * 6);
    const hairStyle = girl ? ['ponytail', 'bun', 'long', 'ponytail'][li % 4] : ['short', 'curly', 'short'][li % 3];
    const h = (this.h = makeHuman({
      tier: o.tier || KID_TIER,
      seed: o.seed || 1,
      build: { age: 'child', height: 1.28 + R() * 0.08, bodyType: R() < 0.2 ? 'heavy' : 'average', headScale: 1.12 },
      skin: pick(R, KID_SKINS),
      hair: { style: hairStyle, color: pick(R, KID_HAIR) },
      face: { expression: 'focused', ex: { open: 0.3 } },
      outfit: {
        top: { type: 'tshirt', color: c.top }, bottom: { type: 'shorts', color: c.bottom }, shoes: 'sneakers',
        headwear: { type: 'headband', color: c.band }, accent: c.band, socks: '#f4f4f2'
      },
      pose: 'idle'
    }));
    liftHeadband(h, c.band);
    const root = (this.root = new THREE.Group());
    this.mir = new THREE.Group();
    root.add(this.mir);
    this.tilt = new THREE.Group();
    this.mir.add(this.tilt);
    h.root.rotation.y = Math.PI / 2;
    this.tilt.add(h.root);
    // 고개: 앞(깃발 쪽)과 카메라 사이를 봄. mir 안이라 오른쪽 팀도 같은 값
    this.lookT = new THREE.Object3D();
    this.lookT.position.set(4.0, 1.0, 1.9);
    this.mir.add(this.lookT);
    h.lookAt(this.lookT);
    // 줄 기본 자리(사람 root 틀). scene.js 가 이 값으로 사람을 줄 뒤에 세웁니다
    h.pose('pull', 0, { instant: true });
    const rp = h.params.rope;
    this.rope0 = { x: rp.x, y: rp.y };
    this.height = h.spec.S.height;
    // 번호표(사람 슬롯만): 오른 허벅지 바깥(육상 선수 엉덩이 번호처럼)과 등.
    // 가슴·옆구리는 줄과 두 팔이 가려서 경기 카메라에서 안 읽혔습니다. 허벅지 바깥은 젖혀도 늘 카메라를 봅니다(두 팀 모두 오른쪽이 카메라 쪽, 거울상).
    this.bibs = [];
    if (!o.cpu && o.name) {
      const tex = bibTexture(o.name, o.color || '#ffffff');
      const k = h.spec.S.torsoT || 1;
      const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, transparent: true, alphaTest: 0.4, polygonOffset: true, polygonOffsetFactor: -3 });
      const B = h.rig.BIND;
      // 반바지 밑단(접힌 단이 튀어나옴)보다 위, 엉덩이 관절 아래 사이에 둡니다
      const hem = hemY(h, c.bottom);
      const top = B.thighR.y;
      const bh = Math.min(0.13 * k, 0.62 * (top - hem));
      const hy = hem + 0.06 * (top - hem) + bh / 2 + 0.01;
      const hp = surfacePoint(h, c.bottom, Math.PI / 2, hy, lerpV(B.thighR, B.shinR, (top - hy) / (top - B.shinR.y)), 0.07 * k);
      const front = new THREE.Mesh(bibGeometry(bh * 1.3, bh, 0.025 * k), m);
      // 허벅지 축을 따라 세우고(+Y = 엉덩이 쪽) 바깥(-X)을 보게
      const up = V().subVectors(B.thighR, B.shinR).normalize();
      const out = V(-1, 0, 0).addScaledVector(up, up.x).normalize();
      const ax = V().crossVectors(up, out);
      front.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(ax, up, out));
      front.position.copy(hp.p).addScaledVector(out, 0.004).sub(B.thighR);
      h.bones.thighR.add(front);
      const back = new THREE.Mesh(bibGeometry(0.26 * k, 0.2 * k, 0.03 * k), m);
      back.position.z = 0.006;
      h.socket('back').add(back);
      for (const b of [front, back]) b.castShadow = false;
      this.bibs.push(front, back);
      this.bibTex = tex;
    }
    // 이름표(머리 위, 항상 보임): 거울을 받지 않게 root 에 답니다
    if (!o.cpu && o.name) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: nameSpriteTexture(o.name, o.color || '#fff'), transparent: true, depthTest: false, fog: false }));
      sp.scale.set(0.82, 0.36, 1);
      sp.renderOrder = 20;
      root.add(sp);
      this.tag = sp;
    } else if (o.cpu) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: nameSpriteTexture('CPU', 'rgba(210,214,222,1)'), transparent: true, depthTest: false, fog: false, opacity: 0.8 }));
      sp.scale.set(0.5, 0.22, 1);
      sp.renderOrder = 20;
      root.add(sp);
      this.tag = sp;
    }
    // 몸을 더 젖히는 기울기(tilt) 위에서도 손은 밧줄, 발은 땅에 있게: 두 손·두 발 IK 표시(mir 틀, 기울지 않음)
    const k = h.spec.S.k;
    this.footT = {};
    for (const [sd, fx, fz] of [['L', 0.12 * k, 0.26 * k], ['R', -0.13 * k, -0.2 * k]]) {
      const o3 = new THREE.Object3D();
      o3.position.set(fz, 0, -fx); // 사람 root 틀 (x, z) → mir 틀 (z, -x)
      this.mir.add(o3);
      this.footT[sd] = o3;
    }
    // 손 표시: +Y 는 줄 방향(앞 = mir +X), +Z 는 손등(키트 pull 의 dorsal 을 mir 틀로)
    this.gripT = {};
    for (const [sd, d] of [['L', [0.25, 0.95, 0.1]], ['R', [-0.9, 0.4, 0]]]) {
      const o3 = new THREE.Object3D();
      const Y = V(1, 0, 0);
      const Z = V(d[2], d[1], -d[0]);
      Z.addScaledVector(Y, -Z.dot(Y)).normalize();
      const X = V().crossVectors(Y, Z);
      o3.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
      this.mir.add(o3);
      this.gripT[sd] = o3;
    }
    this.armLen = h.rig.L_UP + h.rig.L_FORE;
    this.shOff = V().subVectors(h.rig.BIND.armL, h.rig.BIND.chest); // 가슴 틀의 왼 어깨(바인드는 모든 뼈 회전 0)
    this.gap = 0.2 * k;
    this.ikOn = false;
    this.mood = 'pull';
    this.lean = 0;
    this.mirrored = false;
  }
  setIK(on) {
    if (on === this.ikOn) return;
    this.ikOn = on;
    const h = this.h;
    h.ik('armL', on ? this.gripT.L : null);
    h.ik('armR', on ? this.gripT.R : null);
    h.ik('legL', on ? this.footT.L : null);
    h.ik('legR', on ? this.footT.R : null);
  }
  // 오른쪽 팀: x 를 뒤집습니다. 번호표 글자는 다시 뒤집어 바로 읽히게
  setMirror(on) {
    this.mirrored = !!on;
    this.mir.scale.x = on ? -1 : 1;
    if (this.bibTex) {
      this.bibTex.repeat.x = on ? -1 : 1;
      this.bibTex.offset.x = on ? 1 : 0;
    }
  }
  // D: { mood:'pull'|'cheer'|'fall', heave 0..1, rx·ry·rz(두 손 가운데쯤의 밧줄 월드 자리), yAt(x)(밧줄 높이), fall 0..1, hop(m), phase }
  drive(dt, D) {
    const h = this.h;
    const mood = D.mood;
    const f = D.fall || 0;
    const hv = clamp(D.heave, 0.001, 0.999);
    // 키트 pull 의 젖힘(가슴 -8~-18도) 위에 발을 축으로 3~21도 더 젖힙니다
    // 당기는 동안은 바로 따르고, 판이 끝나 줄을 놓을 때는 0.2초쯤에 걸쳐 일어섭니다(키트 자세 섞기와 맞춤)
    const lean = mood === 'pull' ? 0.08 + 0.4 * hv : 0;
    this.lean = mood === 'pull' ? lean : this.lean + (lean - this.lean) * Math.min(1, dt * 12);
    // 진 팀(fall): 앞으로 끌려가며 비틀(앞 쏠림 최대 0.4rad) → 땅에 털썩 주저앉아 무릎에 손, 고개 숙임.
    // 다 앉으면 엉덩이~발끝이 0.7m 안팎이라 0.98m 간격 안에 들어갑니다(예전처럼 통나무로 엎어져 앞 아이 발에 머리가 닿지 않게).
    const SIT_AT = 0.42;
    const stum = f <= 0 ? 0 : f < SIT_AT ? 0.4 * Math.sin((Math.PI / 2) * (f / SIT_AT)) : 0.4 * (1 - clamp((f - SIT_AT) / 0.22, 0, 1));
    this.tilt.rotation.z = this.lean - stum;
    this.tilt.position.set(f * 0.35, D.hop || 0, 0);
    this.lookT.position.set(4.0 - 2.6 * f, 1.0 - 0.95 * f, 1.9 - 1.3 * f);
    if (mood !== 'pull') h.update(dt);
    if (mood === 'pull') {
      this.setIK(true);
      // 줄 자리(기울기 전 사람 root 틀): 줄은 월드 z=0, 높이는 이 사람 앞의 밧줄 높이
      const sg = this.mirrored ? -1 : 1;
      const zr = -this.root.position.z; // mir 틀에서 밧줄의 z
      const ry = D.ry - this.root.position.y;
      // 시각은 dt 만큼 앞에서 주고 아래 update(dt) 로 맞춥니다(풀이 두 번: 자세 → 손 표시 → 다시 풀기)
      h.pose('pull', Math.asin(2 * hv - 1) / (1.6 * Math.PI) - dt, { ropeX: -zr, ropeY: ry });
      // 앞 손(왼손)은 왼 어깨에서 팔 길이 0.95 배 떨어진 밧줄 위, 뒤 손은 그보다 gap 만큼 뒤(팔이 거의 펴진 채 줄을 쥠).
      // 어깨는 가슴 뼈에 붙은 '쇄골을 내밀지 않은' 자리로 잽니다. IK 가 쇄골을 내민 뒤의 어깨로 재면
      // 다음 표시가 더 멀어지고 쇄골이 또 나가는 되먹임이 생겨, 키 큰 아이는 손이 줄에서 3~4cm 떨어졌습니다.
      const sh = h.bones.chest.localToWorld(_s.copy(this.shOff));
      const reach = 0.95 * this.armLen;
      // 깃발 가까이는 줄이 처지므로, 손 자리의 줄 높이로 두 번 고쳐 잽니다(팔 길이를 넘지 않게)
      let xF = sh.x + sg * 0.3;
      for (let it = 0; it < 3; it++) {
        const dy = D.yAt(xF) - sh.y;
        xF = sh.x + sg * Math.sqrt(Math.max(0.01, reach * reach - dy * dy - sh.z * sh.z));
      }
      const xR = xF - sg * this.gap;
      this.gripT.L.position.set(sg * (xF - this.root.position.x), D.yAt(xF) - this.root.position.y, zr);
      this.gripT.R.position.set(sg * (xR - this.root.position.x), D.yAt(xR) - this.root.position.y, zr);
      h.update(dt);
    } else {
      this.setIK(false);
      if (mood === 'cheer') {
        if (h.motion !== 'cheer') h.pose('cheer', D.phase || 0);
      } else if (mood === 'fall') {
        if (f < SIT_AT) {
          if (h.motion !== 'idle') h.pose('idle', 0, { upper: 'lurch', hands: { L: 'open', R: 'open' } }); // 비틀: 팔을 앞으로 뻗어 균형 잡기
        } else if (h.motion !== 'sit') h.pose('sit', 0, { seatHeight: 0.02, arms: 'knees' });
      }
    }
    this.mood = mood;
    if (this.tag) {
      this.headWorld(_v);
      this.tag.position.set(_v.x - this.root.position.x, _v.y - this.root.position.y + 0.44, 0);
    }
  }
  headWorld(target = new THREE.Vector3()) {
    return this.h.socket('head').getWorldPosition(target);
  }
  // 손 소켓의 월드 자리(시험용: 줄과의 거리 재기)
  handWorld(side, target = new THREE.Vector3()) {
    return this.h.socket('hand.' + side).getWorldPosition(target);
  }
  dispose() {
    this.root.removeFromParent();
    this.h.dispose();
    if (this.bibTex) this.bibTex.dispose();
    if (this.bibs.length) {
      for (const b of this.bibs) b.geometry.dispose();
      this.bibs[0].material.dispose();
    }
    if (this.tag) {
      this.tag.material.map.dispose();
      this.tag.material.dispose();
    }
  }
}

// ===================== 단상 · 큰북 · 응원단장 =====================
// 단상: 나무 판 + 앞·옆을 두른 홍백 주름 막. 큰북: 붉은 옻칠 통·북가죽·놋쇠 징·고리, 나무 받침. 응원단장(청소년)이 두 북채로 칩니다.
function plankTexture() {
  const R = seeded(41);
  return canvasTex(512, 256, (c, w, h) => {
    c.fillStyle = '#a9794b';
    c.fillRect(0, 0, w, h);
    const rows = 6;
    for (let r = 0; r < rows; r++) {
      const y0 = (r * h) / rows;
      const base = 150 + R() * 30;
      c.fillStyle = `rgb(${base + 20},${base - 25},${base - 75})`;
      c.fillRect(0, y0, w, h / rows);
      for (let i = 0; i < 60; i++) {
        c.strokeStyle = `rgba(${70 + R() * 30},${40 + R() * 20},${15},${0.12 + R() * 0.18})`;
        c.lineWidth = 0.6 + R() * 1.4;
        const yy = y0 + R() * (h / rows);
        c.beginPath();
        c.moveTo(0, yy);
        c.bezierCurveTo(w * 0.3, yy + (R() - 0.5) * 6, w * 0.7, yy + (R() - 0.5) * 6, w, yy + (R() - 0.5) * 4);
        c.stroke();
      }
      c.fillStyle = 'rgba(40,22,10,.55)';
      c.fillRect(0, y0, w, 2);
      // 못
      for (const x of [w * 0.06, w * 0.5, w * 0.94]) {
        c.fillStyle = 'rgba(50,40,35,.8)';
        c.beginPath();
        c.arc(x, y0 + h / rows / 2, 2.4, 0, TAU);
        c.fill();
      }
    }
  });
}
function skirtTexture() {
  return canvasTex(512, 128, (c, w, h) => {
    const n = 16;
    for (let i = 0; i < n; i++) {
      c.fillStyle = i % 2 ? '#f7f3ea' : '#d8262f';
      c.fillRect((i * w) / n, 0, w / n + 1, h);
    }
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(0,0,0,.18)');
    g.addColorStop(0.12, 'rgba(0,0,0,0)');
    g.addColorStop(0.92, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,.12)');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 2) {
      c.fillStyle = 'rgba(255,255,255,.03)';
      c.fillRect(0, y, w, 1);
    }
  });
}
// 주름진 막(앞이 열린 ㄷ 자 둘레): 사인 주름으로 휜 띠
function pleatGeometry(len, height, folds, depth) {
  const seg = folds * 6;
  const g = new THREE.PlaneGeometry(len, height, seg, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    p.setZ(i, Math.sin(((x / len) * folds + 0.25) * TAU) * depth);
  }
  g.computeVertexNormals();
  return g;
}
function drumSkinTexture() {
  return canvasTex(256, 256, (c, w) => {
    const r = c.createRadialGradient(128, 128, 8, 128, 128, 126);
    r.addColorStop(0, '#f3e4c2');
    r.addColorStop(0.75, '#e8d2a2');
    r.addColorStop(1, '#bf9b62');
    c.fillStyle = r;
    c.fillRect(0, 0, w, w);
    const R = seeded(9);
    for (let i = 0; i < 900; i++) {
      c.fillStyle = `rgba(120,90,50,${R() * 0.06})`;
      c.fillRect(R() * w, R() * w, 1 + R() * 3, 1 + R() * 2);
    }
    // 삼태극(빨강·파랑·노랑): 세 부채꼴 + 경계마다 다음 색의 반원이 파고드는 소용돌이
    const cols = ['#d8262f', '#2a5bc9', '#f1b928'];
    const RR0 = 58;
    c.save();
    c.translate(128, 128);
    for (let k = 0; k < 3; k++) {
      const a0 = (k * TAU) / 3 - Math.PI / 2;
      c.fillStyle = cols[k];
      c.beginPath();
      c.moveTo(0, 0);
      c.arc(0, 0, RR0, a0, a0 + TAU / 3);
      c.closePath();
      c.fill();
    }
    for (let k = 0; k < 3; k++) {
      const a0 = (k * TAU) / 3 - Math.PI / 2;
      c.fillStyle = cols[(k + 2) % 3];
      c.beginPath();
      c.arc(Math.cos(a0) * RR0 * 0.5, Math.sin(a0) * RR0 * 0.5, RR0 * 0.5, a0, a0 + Math.PI);
      c.fill();
    }
    c.strokeStyle = 'rgba(60,30,10,.5)';
    c.lineWidth = 2;
    c.beginPath();
    c.arc(0, 0, RR0, 0, TAU);
    c.stroke();
    c.restore();
    c.strokeStyle = 'rgba(90,60,30,.35)';
    c.lineWidth = 3;
    c.beginPath();
    c.arc(128, 128, 112, 0, TAU);
    c.stroke();
  });
}
function drumBodyTexture() {
  return canvasTex(1024, 256, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#7e1219');
    g.addColorStop(0.5, '#b31f28');
    g.addColorStop(1, '#7e1219');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    // 통 널판 이음매
    for (let i = 0; i < 24; i++) {
      c.fillStyle = 'rgba(40,0,0,.22)';
      c.fillRect((i * w) / 24, 0, 2, h);
    }
    // 금색 띠와 구름 무늬
    c.fillStyle = '#d9a93a';
    c.fillRect(0, h * 0.12, w, 6);
    c.fillRect(0, h * 0.88 - 6, w, 6);
    c.strokeStyle = 'rgba(240,200,90,.8)';
    c.lineWidth = 4;
    for (let i = 0; i < 8; i++) {
      const x = (i + 0.5) * (w / 8);
      c.beginPath();
      c.arc(x - 18, h / 2, 16, Math.PI, 0);
      c.arc(x + 14, h / 2, 12, Math.PI, 0);
      c.moveTo(x - 34, h / 2);
      c.lineTo(x + 26, h / 2);
      c.stroke();
    }
  });
}
// 큰북 그룹(+Y 가 북 축). 반지름 r, 길이 len
function makeDrum(r = 0.34, len = 0.46) {
  const g = new THREE.Group();
  // 배가 볼록한 통(Lathe)
  const pts = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const y = (t - 0.5) * len;
    pts.push(new THREE.Vector2(r * (1 + 0.1 * Math.sin(Math.PI * t)), y));
  }
  const body = new THREE.Mesh(new THREE.LatheGeometry(pts, 48), new THREE.MeshPhysicalMaterial({ map: drumBodyTexture(), roughness: 0.32, clearcoat: 0.8, clearcoatRoughness: 0.18 }));
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);
  const skinM = new THREE.MeshStandardMaterial({ map: drumSkinTexture(), roughness: 0.75 });
  const skinGeo = new THREE.CircleGeometry(r * 1.005, 48);
  for (const s of [1, -1]) {
    const sk = new THREE.Mesh(skinGeo, skinM);
    sk.rotation.x = -s * Math.PI / 2;
    sk.position.y = (s * len) / 2 + s * 0.004;
    sk.receiveShadow = true;
    g.add(sk);
    // 가죽을 누르는 테
    const rim = new THREE.Mesh(new THREE.TorusGeometry(r * 1.01, 0.018, 10, 48), new THREE.MeshStandardMaterial({ color: '#3a1710', roughness: 0.5 }));
    rim.rotation.x = Math.PI / 2;
    rim.position.y = (s * len) / 2;
    g.add(rim);
  }
  // 놋쇠 징(머리 둥근 못) 두 줄: InstancedMesh 하나
  const n = 40;
  const tack = new THREE.InstancedMesh(new THREE.SphereGeometry(0.011, 10, 6, 0, TAU, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#d8b25a', metalness: 0.9, roughness: 0.28 }), n * 2);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  let k = 0;
  for (const s of [1, -1]) {
    const y = s * (len / 2 - 0.035);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      const rr = r * (1 + 0.1 * Math.sin(Math.PI * (0.5 + y / len))) + 0.001;
      q.setFromUnitVectors(V(0, 1, 0), V(Math.cos(a), 0, Math.sin(a)));
      m4.compose(V(Math.cos(a) * rr, y, Math.sin(a) * rr), q, V(1, 1, 1));
      tack.setMatrixAt(k++, m4);
    }
  }
  g.add(tack);
  // 옆 고리 두 개
  for (const s of [1, -1]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.008, 8, 20), new THREE.MeshStandardMaterial({ color: '#c79a44', metalness: 0.9, roughness: 0.3 }));
    ring.position.set(s * (r * 1.1 + 0.03), 0, 0);
    ring.rotation.y = Math.PI / 2;
    g.add(ring);
    const lug = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.03, 10), ring.material);
    lug.rotation.z = Math.PI / 2;
    lug.position.set(s * (r * 1.1 + 0.005), 0, 0);
    g.add(lug);
  }
  return g;
}
function makeStick() {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: '#e2c58f', roughness: 0.55 });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.014, 0.36, 12), wood);
  shaft.position.y = 0.15;
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.02, 14, 10), new THREE.MeshStandardMaterial({ color: '#b9282f', roughness: 0.6 }));
  tip.position.y = 0.335;
  tip.scale.y = 1.2;
  const butt = new THREE.Mesh(new THREE.SphereGeometry(0.0145, 10, 8), wood);
  butt.position.y = -0.03;
  for (const m of [shaft, tip, butt]) {
    m.castShadow = true;
    g.add(m);
  }
  return g;
}

export function makeDrummer() {
  const g = new THREE.Group();
  const PH = 0.5; // 단상 높이
  // 단상: 나무 윗판(모서리 둥글게) + 홍백 주름 막
  const top = new THREE.Mesh(RB(2.4, 0.08, 1.7, 0.025), new THREE.MeshStandardMaterial({ map: plankTexture(), roughness: 0.78 }));
  top.position.y = PH - 0.04;
  top.castShadow = true;
  top.receiveShadow = true;
  g.add(top);
  const frame = new THREE.Mesh(RB(2.3, PH - 0.08, 1.6, 0.02), new THREE.MeshStandardMaterial({ color: '#6b4a2e', roughness: 0.9 }));
  frame.position.y = (PH - 0.08) / 2;
  frame.receiveShadow = true;
  g.add(frame);
  const skTex = skirtTexture();
  skTex.wrapS = THREE.RepeatWrapping;
  const skirtM = new THREE.MeshStandardMaterial({ map: skTex, roughness: 0.92, side: THREE.DoubleSide });
  const sides = [
    { len: 2.44, x: 0, z: 0.86, ry: 0, rep: 3 },
    { len: 1.74, x: 1.23, z: 0, ry: Math.PI / 2, rep: 2 },
    { len: 1.74, x: -1.23, z: 0, ry: -Math.PI / 2, rep: 2 }
  ];
  for (const s of sides) {
    const t = skTex.clone();
    t.needsUpdate = true;
    t.repeat.set(s.rep, 1);
    const m = new THREE.Mesh(pleatGeometry(s.len, PH - 0.06, s.rep * 8, 0.018), skirtM.clone());
    m.material.map = t;
    m.position.set(s.x, (PH - 0.06) / 2 + 0.005, s.z);
    m.rotation.y = s.ry;
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }
  // 막 위 가장자리 띠(흰 천 테이프)
  const tape = new THREE.Mesh(RB(2.46, 0.05, 1.76, 0.012), new THREE.MeshStandardMaterial({ color: '#f4efe4', roughness: 0.9 }));
  tape.position.y = PH - 0.1;
  g.add(tape);
  // 계단(뒤쪽)
  const stepM = new THREE.MeshStandardMaterial({ color: '#8a6040', roughness: 0.85 });
  for (let i = 0; i < 2; i++) {
    const st = new THREE.Mesh(RB(0.8, PH * (i + 1) / 3, 0.3, 0.015), stepM);
    st.position.set(0.6, (PH * (i + 1)) / 6, -0.95 - (1 - i) * 0.3);
    st.castShadow = true;
    st.receiveShadow = true;
    g.add(st);
  }

  // 큰북과 받침
  const drumG = new THREE.Group();
  const drum = makeDrum(0.34, 0.46);
  drumG.add(drum);
  drumG.position.set(0, PH + 0.55, 0.22);
  drumG.rotation.x = -0.8; // 윗면이 북 치는 사람 쪽(-Z)으로 누움
  g.add(drumG);
  const standM = new THREE.MeshStandardMaterial({ color: '#4a2c18', roughness: 0.62 });
  const legGeo = RB(0.05, 0.84, 0.05, 0.012, 2);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const l = new THREE.Mesh(legGeo, standM);
    l.position.set(sx * 0.33, PH + 0.38, 0.22 + sz * 0.2);
    l.rotation.z = sx * 0.16;
    l.rotation.x = sz * -0.18;
    l.castShadow = true;
    g.add(l);
  }
  for (const sx of [-1, 1]) {
    const cradle = new THREE.Mesh(RB(0.06, 0.06, 0.52, 0.015, 2), standM);
    cradle.position.set(sx * 0.4, PH + 0.6, 0.22);
    cradle.castShadow = true;
    g.add(cradle);
    const bar = new THREE.Mesh(RB(0.045, 0.045, 0.46, 0.01, 2), standM);
    bar.position.set(sx * 0.37, PH + 0.18, 0.22);
    g.add(bar);
  }
  // 북 가죽 윗면 가운데(그룹 틀)와 그 면의 법선
  drumG.updateMatrix();
  const headC = V(0, 0.23, 0).applyMatrix4(drumG.matrix);
  const headN = V(0, 1, 0).applyQuaternion(drumG.quaternion);

  // 응원단장: 청소년, 체육복, 빨간 머리띠
  const h = makeHuman({
    tier: KID_TIER === 'hero' ? 'hero' : 'mid', seed: 77,
    build: { age: 'teen', height: 1.6, bodyType: 'average' },
    skin: '#e8b996', hair: { style: 'short', color: '#17110d' },
    face: { expression: 'open' },
    outfit: { top: { type: 'tshirt', color: '#ffd23a' }, bottom: { type: 'tracksuit', color: '#1f3a7a' }, shoes: 'sneakers', headwear: { type: 'headband', color: '#e0332c' }, accent: '#f4f4f2' },
    pose: 'idle'
  });
  liftHeadband(h, '#f4f4f2'); // 키트 머리띠는 accent 색으로 그려집니다
  h.root.position.set(0, PH, -0.42);
  g.add(h.root);
  h.pose('idle', 0, { instant: true });
  const look = new THREE.Object3D();
  look.position.set(0, 1.2, 8);
  g.add(look);
  h.lookAt(look);
  // 북채: 손 소켓(+Y 막대 방향)에 달고, 두 팔을 북 위 표시로 IK
  const sticks = [makeStick(), makeStick()];
  const grips = [new THREE.Object3D(), new THREE.Object3D()];
  ['L', 'R'].forEach((sd, i) => {
    h.socket('hand.' + sd).add(sticks[i]);
    g.add(grips[i]);
    h.ik('arm' + sd, grips[i]);
    h.hand(sd, 'grip');
  });
  const tip = V();
  const dir = V();
  const xb = V();
  const zb = V();
  const up = V(0, 1, 0);
  const shoulder = V();
  const mtx = new THREE.Matrix4();
  function aim(i, hit) {
    const s = i === 0 ? 1 : -1; // 왼손은 사람 왼쪽(+X)
    const lift = 0.015 + 0.22 * Math.pow(1 - clamp(hit, 0, 1), 0.8);
    tip.copy(headC).add(_v.set(s * 0.11, 0, 0)).addScaledVector(headN, lift);
    shoulder.set(s * 0.17, PH + 1.02, -0.42); // 팔꿈치 높이쯤에서 북을 향하는 막대 방향
    dir.subVectors(tip, shoulder).normalize();
    // 손은 막대 끝에서 0.32m 뒤, +Y 가 막대 방향, +Z(손등)는 위·바깥
    const gp = grips[i];
    gp.position.copy(tip).addScaledVector(dir, -0.3);
    xb.crossVectors(dir, up).normalize().multiplyScalar(s);
    zb.crossVectors(xb, dir).normalize();
    xb.crossVectors(dir, zb).normalize();
    mtx.makeBasis(xb, dir, zb);
    gp.quaternion.setFromRotationMatrix(mtx);
  }
  aim(0, 0);
  aim(1, 0);
  g.userData.drummer = h;
  g.userData.drum = drum;
  g.userData.update = (dt, hitL, hitR, pulse) => {
    aim(0, hitL);
    aim(1, hitR);
    h.update(dt);
    drum.scale.setScalar(1 + pulse * 0.025);
  };
  return g;
}

// ===================== 관중 =====================
// 어른(학부모) 무리는 키트 군중(InstancedMesh, 바리에이션 6개), 그 앞줄은 긴 의자에 앉은 아이들(mid). 발밑은 둥근 그늘 판 하나로.
function blobTexture() {
  return canvasTex(64, 64, (c) => {
    const r = c.createRadialGradient(32, 32, 2, 32, 32, 31);
    r.addColorStop(0, 'rgba(0,0,0,.55)');
    r.addColorStop(0.55, 'rgba(0,0,0,.25)');
    r.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = r;
    c.fillRect(0, 0, 64, 64);
  });
}
function makeBench(len) {
  const parts = [];
  const seat = RB(len, 0.045, 0.3, 0.015, 2);
  seat.translate(0, 0.3, 0);
  parts.push(tint(seat, '#b88654', 0.08, 3));
  const n = Math.max(2, Math.round(len / 1.4) + 1);
  for (let i = 0; i < n; i++) {
    const x = -len / 2 + 0.12 + (i * (len - 0.24)) / (n - 1);
    for (const z of [-0.1, 0.1]) {
      const l = RB(0.04, 0.28, 0.04, 0.008, 1);
      l.translate(x, 0.14, z);
      parts.push(tint(l, '#5d6670', 0.05, i));
    }
    const br = RB(0.035, 0.03, 0.24, 0.006, 1);
    br.translate(x, 0.07, 0);
    parts.push(tint(br, '#5d6670', 0.05, i + 9));
  }
  const m = new THREE.Mesh(mergeT(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.1 }));
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
export function makeSpectators() {
  const root = new THREE.Group();
  const R = seeded(31);
  // 어른: 두 줄 × 13명 × 양쪽
  const pos = [];
  for (const side of [-1, 1]) {
    for (let row = 0; row < 3; row++) {
      for (let i = 0; i < 14 - row; i++) {
        const x = side * (9.3 + i * 0.72 + row * 0.36 + (R() - 0.5) * 0.2);
        const z = -6.1 - row * 0.85 + (R() - 0.5) * 0.3;
        pos.push({ x, y: 0, z, yaw: Math.atan2(-x * 0.6, 3 - z) });
      }
    }
  }
  const crowd = makeKitCrowd({ positions: pos, seated: false, seed: 5, colours: ['#e86a5b', '#6fb3d9', '#f2b33d', '#8fc79a', '#f4e9d8', '#b56fa3', '#4f8a7a', '#ffffff', '#3a4b6a', '#e9c46a'] });
  root.add(crowd.root);
  // 앞줄 아이들(양쪽 6명씩, 청·백 응원석) + 긴 의자
  const kids = [];
  const look = new THREE.Object3D();
  look.position.set(0, 1.0, 0);
  root.add(look);
  for (const side of [-1, 1]) {
    const team = side < 0 ? 'blue' : 'white';
    const c = TEAM_KIT[team];
    const n = 6;
    const x0 = side * 10.0;
    const bench = makeBench(n * 0.62 + 0.4);
    bench.position.set(x0 + side * ((n - 1) * 0.62) / 2, 0, -4.92);
    root.add(bench);
    for (let i = 0; i < n; i++) {
      const seed = 300 + i * 11 + (side > 0 ? 100 : 0);
      const KR = seeded(seed);
      const girl = KR() < 0.5;
      const h = makeHuman({
        tier: 'mid', seed,
        build: { age: 'child', height: 1.26 + KR() * 0.1 },
        skin: pick(KR, KID_SKINS), hair: { style: girl ? pick(KR, ['ponytail', 'bun', 'long']) : pick(KR, ['short', 'curly']), color: pick(KR, KID_HAIR) },
        face: { expression: KR() < 0.5 ? 'smile' : 'open' },
        outfit: { top: { type: 'tshirt', color: c.top }, bottom: { type: 'shorts', color: c.bottom }, shoes: 'sneakers', headwear: { type: 'headband', color: c.band }, accent: c.band },
        pose: 'sit'
      });
      liftHeadband(h, c.band);
      h.root.position.set(x0 + side * i * 0.62, 0, -4.85);
      h.root.rotation.y = side * -0.12;
      root.add(h.root);
      h.lookAt(look);
      const ph = KR() * 3;
      h.pose('sit', ph, { seatHeight: 0.325, arms: 'knees', instant: true });
      kids.push({ h, ph, state: 'sit', k: KR() });
    }
  }
  // 발밑 그늘(어른 무리)
  const blob = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.85, 0.85).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, opacity: 0.55, polygonOffset: true, polygonOffsetFactor: -1 }), pos.length);
  const m4 = new THREE.Matrix4();
  pos.forEach((p, i) => blob.setMatrixAt(i, m4.makeTranslation(p.x, 0.012, p.z)));
  blob.renderOrder = 1;
  root.add(blob);
  // 앉은 아이들은 반씩 번갈아 풉니다(한 사람은 두 프레임에 한 번, 시간은 그만큼 모아서)
  let flip = 0;
  function update(dt, cheer) {
    crowd.update(dt * (0.7 + cheer * 0.9));
    flip ^= 1;
    const step = dt * 2;
    kids.forEach((kd, i) => {
      if ((i & 1) !== flip) return;
      // 응원 세기에 따라 무릎 손 → 박수 → 만세
      const want = cheer > 0.55 ? 'cheer' : cheer > 0.3 || kd.k < 0.35 ? 'clap' : 'sit';
      if (want !== kd.state) {
        kd.state = want;
        kd.h.pose('sit', undefined, want === 'sit' ? { seatHeight: 0.325, arms: 'knees' } : { seatHeight: 0.325, upper: want });
      }
      kd.h.update(step);
    });
  }
  return { root, crowd, kids, update };
}
