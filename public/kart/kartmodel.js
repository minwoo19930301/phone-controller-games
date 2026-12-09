// 카트와 운전자: 바깥에서 보이는 카트(운전자 포함)와 1인칭 운전석.
// 차체는 단면을 이어 붙인(로프트) 매끈한 껍질이고, 재질별로 한 메시로 합쳐 그리기 호출을 줄입니다.
// 운전자는 공통 사람 키트(/common/human.js)로 만든 사람 하나이고, 두 손이 실제 핸들 손잡이를 IK 로 잡습니다.
// 좌표: 카트 앞 +X, 오른쪽 +Z, 위 +Y, 바닥 y = 0. 바퀴 자리·크기는 예전 모델과 같습니다.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { makeHuman } from '/common/human.js';
import { canvasTex, glowTex, flameTex } from './textures.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

// ---------------------------------------------------------------
// 기하 도우미
// ---------------------------------------------------------------
// 모든 조각을 position·normal·uv·color 네 속성의 인덱스 기하로 맞춥니다(합치기 전제).
function prep(geo, color = '#ffffff', { rect = null, ao = null } = {}) {
  let g = geo.index ? geo : geo.setIndex([...Array(geo.attributes.position.count).keys()]);
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  if (rect) {
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, rect[0] + uv.getX(i) * (rect[2] - rect[0]), rect[1] + uv.getY(i) * (rect[3] - rect[1]));
  }
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  const p = g.attributes.position;
  for (let i = 0; i < n; i++) {
    const k = ao ? ao(p.getX(i), p.getY(i), p.getZ(i)) : 1;
    col[i * 3] = c.r * k;
    col[i * 3 + 1] = c.g * k;
    col[i * 3 + 2] = c.b * k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
const place = (geo, { p = [0, 0, 0], r = [0, 0, 0], s = null } = {}) => {
  const m = new THREE.Matrix4().compose(V3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0], r[1], r[2], 'YXZ')), s ? V3(...s) : V3(1, 1, 1));
  return geo.applyMatrix4(m);
};
// 바닥에 가까울수록 조금 어둡게(차체 아래 그늘)
const groundAO = (x, y) => 0.55 + 0.45 * THREE.MathUtils.smoothstep(y, 0.06, 0.4);

/**
 * 로프트: 축을 따라 놓인 단면(초타원)을 이어 매끈한 껍질을 만듭니다.
 * sections: [{ a, c1, c2, w, h, n }] — a 축 위치, c1 옆 축 가운데, c2 높이 가운데, w 반폭, h 반높이, n 모서리(2 = 타원, 클수록 각짐)
 * axis 'x' 면 옆 축은 Z, 'z' 면 옆 축은 X. 둘레 v 는 바닥(0) → +옆(0.25) → 위(0.5) → -옆(0.75).
 */
function loft(sections, { axis = 'x', seg = 32, sub = 3 } = {}) {
  // 단면 사이를 부드럽게 보간(Catmull-Rom)해 촘촘히 만듭니다.
  const S = [];
  const keys = ['a', 'c1', 'c2', 'w', 'h', 'n'];
  for (let i = 0; i < sections.length - 1; i++) {
    const p0 = sections[Math.max(0, i - 1)], p1 = sections[i], p2 = sections[i + 1], p3 = sections[Math.min(sections.length - 1, i + 2)];
    for (let k = 0; k < sub; k++) {
      const t = k / sub;
      const o = {};
      for (const key of keys) {
        const a0 = p0[key] ?? 2.6, a1 = p1[key] ?? 2.6, a2 = p2[key] ?? 2.6, a3 = p3[key] ?? 2.6;
        o[key] = 0.5 * (2 * a1 + (-a0 + a2) * t + (2 * a0 - 5 * a1 + 4 * a2 - a3) * t * t + (-a0 + 3 * a1 - 3 * a2 + a3) * t * t * t);
      }
      o.w = Math.max(0.002, o.w);
      o.h = Math.max(0.002, o.h);
      S.push(o);
    }
  }
  S.push({ n: 2.6, ...sections[sections.length - 1] });
  const amin = S[0].a, amax = S[S.length - 1].a;
  const pos = [], uv = [], idx = [];
  const se = (v, n) => Math.sign(v) * Math.pow(Math.abs(v), 2 / n);
  for (let i = 0; i < S.length; i++) {
    const s = S[i];
    for (let j = 0; j <= seg; j++) {
      const ph = -Math.PI / 2 + (j / seg) * Math.PI * 2;
      const side = s.c1 + s.w * se(Math.cos(ph), s.n);
      const up = s.c2 + s.h * se(Math.sin(ph), s.n);
      if (axis === 'x') pos.push(s.a, up, side);
      else pos.push(side, up, s.a);
      uv.push((s.a - amin) / (amax - amin || 1), j / seg);
    }
  }
  const row = seg + 1;
  const flip = axis === 'z' ? 1 : 0;
  for (let i = 0; i < S.length - 1; i++) {
    for (let j = 0; j < seg; j++) {
      const a = i * row + j, b = (i + 1) * row + j, c = i * row + j + 1, d = (i + 1) * row + j + 1;
      if (!flip) idx.push(a, b, c, b, d, c);
      else idx.push(a, c, b, b, c, d);
    }
  }
  // 양 끝 마개(끝이 거의 점으로 모이게 단면을 줄여 두므로 작습니다)
  for (const [i, dir] of [[0, -1], [S.length - 1, 1]]) {
    const s = S[i];
    const ci = pos.length / 3;
    if (axis === 'x') pos.push(s.a, s.c2, s.c1);
    else pos.push(s.c1, s.c2, s.a);
    uv.push(i ? 1 : 0, 0.5);
    for (let j = 0; j < seg; j++) {
      const a = i * row + j, c = i * row + j + 1;
      const fwd = (dir > 0) !== Boolean(flip);
      if (fwd) idx.push(ci, a, c);
      else idx.push(ci, c, a);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// 관(파이프): 점들을 지나는 매끈한 관
function tube(pts, r, { seg = 12, radial = 6 } = {}) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => V3(...p)), false, 'centripetal');
  return new THREE.TubeGeometry(curve, seg, r, radial, false);
}
// 양 끝이 둥근 원기둥(캡슐 비슷): 축 Y
const cyl = (r1, r2, h, seg = 16) => new THREE.CylinderGeometry(r1, r2, h, seg, 1);
const rbox = (w, h, d, rad = 0.02, seg = 2) => new RoundedBoxGeometry(w, h, d, seg, Math.min(rad, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3));

// ---------------------------------------------------------------
// 공유 재질(모든 카트가 나눠 씀). 색은 꼭짓점 색으로 줍니다.
// ---------------------------------------------------------------
const grainTex = canvasTex(128, 128, (g, w, h) => {
  // 거칠기 얼룩(초록 채널): 플라스틱·금속 표면의 미세한 결
  g.fillStyle = 'rgb(0,150,0)';
  g.fillRect(0, 0, w, h);
  let s = 7;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 1400; i++) {
    const v = 110 + r() * 90;
    g.fillStyle = `rgba(0,${v | 0},0,0.35)`;
    g.fillRect(r() * w, r() * h, 1 + r() * 3, 1 + r() * 2);
  }
}, { repeat: true, linear: true });
grainTex.repeat.set(3, 3);
const darkMat = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.62, metalness: 0.15, roughnessMap: grainTex, side: THREE.DoubleSide });
const metalMat = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.3, metalness: 1, roughnessMap: grainTex });

// 바퀴 한 장 텍스처: 왼쪽 절반 타이어(접지면 홈 + 옆면 글자), 오른쪽 절반 휠(무광 금속).
// 색(map)과 거칠기·금속(G·B)을 같은 UV 로 읽어 한 재질·한 그리기로 고무와 금속을 함께 그립니다.
const TIRE_RECT = [0, 0, 0.5, 1];
const RIM_RECT = [0.5, 0, 1, 1];
const wheelTex = canvasTex(1024, 256, (g, w, h) => {
  const hw = w / 2;
  g.fillStyle = '#26282c';
  g.fillRect(0, 0, hw, h);
  // 접지면(v 0.3~0.7): 비스듬한 홈
  const t0 = h * 0.3, t1 = h * 0.7;
  g.fillStyle = '#1d1f22';
  g.fillRect(0, t0, hw, t1 - t0);
  g.strokeStyle = '#101113';
  g.lineWidth = 5;
  for (let x = -40; x < hw + 40; x += 22) {
    g.beginPath();
    g.moveTo(x, t0 + 6);
    g.lineTo(x + 14, (t0 + t1) / 2);
    g.lineTo(x, t1 - 6);
    g.stroke();
  }
  g.fillStyle = '#121315';
  g.fillRect(0, (t0 + t1) / 2 - 3, hw, 6);
  // 옆면 글자(양쪽)
  g.fillStyle = '#8d9096';
  g.font = '400 30px Anton, Impact, sans-serif';
  g.textBaseline = 'middle';
  // 회전 방향과 v 방향이 양쪽 다 '글자 위 = 바퀴 가운데 쪽'이 되어 뒤집지 않아도 바로 읽힙니다.
  for (const y of [h * 0.13, h * 0.87]) {
    for (let k = 0; k < 2; k++) {
      g.save();
      g.translate(k * hw * 0.5 + 40, y);
      g.fillText('SUNSET RACING  •  R13', 0, 0);
      g.restore();
    }
  }
  // 휠: 밝은 금속, 가장자리 가공 줄
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, '#e9ecf1');
  gr.addColorStop(0.5, '#cfd4dc');
  gr.addColorStop(1, '#eef0f4');
  g.fillStyle = gr;
  g.fillRect(hw, 0, hw, h);
  g.fillStyle = 'rgba(0,0,0,.18)';
  for (let y = 0; y < h; y += 9) g.fillRect(hw, y, hw, 2);
});
const wheelRM = canvasTex(64, 16, (g, w, h) => {
  g.fillStyle = 'rgb(0,235,0)'; // 고무: 거칠고 금속 아님
  g.fillRect(0, 0, w / 2, h);
  g.fillStyle = 'rgb(0,90,255)'; // 휠: 반들, 금속
  g.fillRect(w / 2, 0, w / 2, h);
}, { linear: true });
const wheelMat = new THREE.MeshStandardMaterial({ color: '#ffffff', map: wheelTex, roughnessMap: wheelRM, metalnessMap: wheelRM, roughness: 1, metalness: 1, vertexColors: true });

// 바퀴 하나(타이어 + 휠 + 너트): 축 Z. 한 기하 = 한 그리기.
function wheelGeo(r, w, rimColor) {
  const parts = [];
  // 타이어 단면(회전체 옆모습): 안쪽 테두리에서 둥근 어깨를 지나 접지면으로
  const ri = r * 0.62;
  const prof = [];
  const hw = w / 2;
  const sh = Math.min(r * 0.22, hw * 0.55);
  prof.push(new THREE.Vector2(ri, -hw * 0.92));
  prof.push(new THREE.Vector2(r - sh * 1.2, -hw));
  for (let k = 0; k <= 3; k++) {
    const a = (k / 3) * (Math.PI / 2);
    prof.push(new THREE.Vector2(r - sh + Math.sin(a) * sh, -hw + sh - Math.cos(a) * sh));
  }
  for (let k = 0; k <= 3; k++) {
    const a = (k / 3) * (Math.PI / 2);
    prof.push(new THREE.Vector2(r - sh + Math.cos(a) * sh, hw - sh + Math.sin(a) * sh));
  }
  prof.push(new THREE.Vector2(r - sh * 1.2, hw));
  prof.push(new THREE.Vector2(ri, hw * 0.92));
  const tire = new THREE.LatheGeometry(prof, 30);
  // 레이드는 Y 축 회전체. v 를 단면 길이로 다시 매겨 접지면이 텍스처 가운데에 오게 합니다.
  parts.push(prep(tire.rotateX(Math.PI / 2), '#ffffff', { rect: TIRE_RECT }));
  // 휠: 바깥 테(통) + 안쪽 접시 + 다섯 살 + 가운데 허브
  for (const sgn of [1, -1]) {
    const lip = new THREE.TorusGeometry(ri * 0.98, r * 0.035, 4, 24);
    parts.push(prep(place(lip, { p: [0, 0, sgn * hw * 0.86] }), rimColor, { rect: RIM_RECT }));
  }
  const barrel = new THREE.CylinderGeometry(ri * 0.97, ri * 0.97, w * 0.86, 24, 1, true);
  parts.push(prep(place(barrel, { r: [Math.PI / 2, 0, 0] }), '#9aa0aa', { rect: RIM_RECT }));
  const face = new THREE.CylinderGeometry(ri * 0.9, ri * 0.9, 0.012, 24);
  parts.push(prep(place(face, { p: [0, 0, hw * 0.55], r: [Math.PI / 2, 0, 0] }), '#5c616b', { rect: RIM_RECT }));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const m = new THREE.Matrix4().makeRotationZ(a);
    const sp2 = new THREE.BoxGeometry(ri * 0.82, r * 0.12, 0.034).translate(ri * 0.45, 0, hw * 0.62).applyMatrix4(m);
    parts.push(prep(sp2, rimColor, { rect: RIM_RECT }));
  }
  const hub = cyl(r * 0.2, r * 0.24, w * 0.3, 16);
  parts.push(prep(place(hub, { p: [0, 0, hw * 0.62], r: [Math.PI / 2, 0, 0] }), '#d6d9de', { rect: RIM_RECT }));
  const nut = cyl(r * 0.09, r * 0.09, w * 0.42, 6);
  parts.push(prep(place(nut, { p: [0, 0, hw * 0.62], r: [Math.PI / 2, 0, 0] }), '#f2c14a', { rect: RIM_RECT }));
  return mergeGeometries(parts);
}

// ---------------------------------------------------------------
// 칠(카트마다 하나): 카트 색 바탕에 줄무늬·번호. 로프트 조각마다 아틀라스의 다른 칸을 씁니다.
// ---------------------------------------------------------------
const R = {
  nose: [0, 0, 0.5, 0.5],
  podR: [0.5, 0, 1, 0.25],
  podL: [0.5, 0.25, 1, 0.5],
  bumper: [0, 0.5, 0.5, 0.75],
  front: [0.5, 0.5, 0.75, 0.75],
  helmet: [0.75, 0.5, 1, 0.75],
  solid: [0, 0.75, 0.25, 1],
  white: [0.25, 0.75, 0.5, 1],
  plate: [0.5, 0.75, 0.75, 1],
  wing: [0.75, 0.75, 1, 1]
};
function liveryTex(color, num) {
  const base = new THREE.Color(color);
  const hsl = {};
  base.getHSL(hsl);
  const deep = new THREE.Color().setHSL(hsl.h, Math.min(1, hsl.s * 1.05), hsl.l * 0.55).getStyle();
  const light = new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.3).getStyle();
  const W = 1024;
  return canvasTex(W, W, (g) => {
    const box = (r) => [r[0] * W, (1 - r[3]) * W, (r[2] - r[0]) * W, (r[3] - r[1]) * W]; // 캔버스 좌표(위가 v=1)
    const fill = (r, c) => { const [x, y, w, h] = box(r); g.fillStyle = c; g.fillRect(x, y, w, h); };
    const vy = (r, v) => (1 - (r[1] + v * (r[3] - r[1]))) * W; // v → 캔버스 y
    const ux = (r, u) => (r[0] + u * (r[2] - r[0])) * W;
    // 바탕: 카트 색 + 아주 옅은 금속 입자
    g.fillStyle = color;
    g.fillRect(0, 0, W, W);
    let s = 11;
    const rr = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = rr() > 0.5 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.05)';
      g.fillRect(rr() * W, rr() * W, 1.5, 1.5);
    }
    // 노즈: 위(v 0.5)에 흰 두 줄 + 가는 짙은 줄, 아래쪽은 짙은 색으로 갈라짐
    {
      const r = R.nose;
      const [x, , w] = box(r);
      const gy = (v) => vy(r, v);
      g.fillStyle = deep;
      g.fillRect(x, gy(0.16), w, gy(0) - gy(0.16));
      g.fillRect(x, gy(1), w, gy(0.84) - gy(1));
      for (const c of [0.5]) {
        g.fillStyle = '#f7f7f4';
        g.fillRect(x, gy(c + 0.05), w, gy(c + 0.025) - gy(c + 0.05));
        g.fillRect(x, gy(c - 0.025), w, gy(c - 0.05) - gy(c - 0.025));
        g.fillStyle = '#16181d';
        g.fillRect(x, gy(c + 0.006), w, gy(c - 0.006) - gy(c + 0.006));
      }
      // 옆면 사선 무늬
      g.fillStyle = light;
      for (const c of [0.25, 0.75]) {
        g.beginPath();
        g.moveTo(ux(r, 0.15), gy(c - 0.07));
        g.lineTo(ux(r, 0.7), gy(c - 0.07));
        g.lineTo(ux(r, 0.82), gy(c + 0.05));
        g.lineTo(ux(r, 0.27), gy(c + 0.05));
        g.fill();
      }
    }
    // 옆 포드: 아래 짙게, 옆면 가운데 흰 띠 + 번호 원
    for (const [r, flip] of [[R.podR, false], [R.podL, true]]) {
      const [x, , w] = box(r);
      const gy = (v) => vy(r, v);
      g.fillStyle = deep;
      g.fillRect(x, gy(0.14), w, gy(0) - gy(0.14));
      g.fillRect(x, gy(1), w, gy(0.86) - gy(1));
      g.fillStyle = light;
      g.fillRect(x, gy(0.5), w, gy(0.44) - gy(0.5));
      const cy = gy(flip ? 0.75 : 0.25);
      const cx = ux(r, 0.5);
      g.save();
      g.translate(cx, cy);
      if (flip) g.scale(-1, -1);
      g.fillStyle = '#f7f7f4';
      g.beginPath();
      g.roundRect(-150, -46, 300, 92, 22);
      g.fill();
      g.fillStyle = '#16181d';
      g.font = '400 70px Anton, Impact, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(num), -88, 3);
      g.fillStyle = deep;
      g.font = '800 34px "Pretendard Variable", sans-serif';
      g.fillText('SUNSET', 40, 3);
      g.restore();
    }
    // 뒤 범퍼(축 z): 뒤쪽 면은 v 0.75. 가운데 번호판
    {
      const r = R.bumper;
      const gy = (v) => vy(r, v);
      const [x, , w] = box(r);
      g.fillStyle = deep;
      g.fillRect(x, gy(0.12), w, gy(0) - gy(0.12));
      g.fillStyle = '#f7f7f4';
      g.fillRect(x, gy(0.64), w, gy(0.6) - gy(0.64));
      g.save();
      g.translate(ux(r, 0.5), gy(0.75));
      g.scale(1, -1);
      g.fillStyle = '#f7f7f4';
      g.beginPath();
      g.roundRect(-70, -40, 140, 80, 16);
      g.fill();
      g.fillStyle = '#16181d';
      g.font = '400 66px Anton, Impact, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(num), 0, 4);
      g.restore();
    }
    // 앞 스포일러(축 z): 앞면 v 0.25
    {
      const r = R.front;
      const gy = (v) => vy(r, v);
      const [x, , w] = box(r);
      g.fillStyle = deep;
      g.fillRect(x, gy(0.1), w, gy(0) - gy(0.1));
      g.fillStyle = '#f7f7f4';
      g.fillRect(x, gy(0.5), w, gy(0.46) - gy(0.5));
      g.save();
      g.translate(ux(r, 0.5), gy(0.25));
      g.fillStyle = '#f7f7f4';
      g.beginPath();
      g.roundRect(-34, -34, 68, 68, 12);
      g.fill();
      g.fillStyle = '#16181d';
      g.font = '400 50px Anton, Impact, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(num), 0, 3);
      g.restore();
    }
    // 헬멧(구 UV): u 0.25 = 얼굴 앞, 0.75 = 뒤, v 1 = 정수리. 앞에 짙은 바이저, 위로 흰·짙은 줄, 옆에 번호
    {
      const r = R.helmet;
      const gy = (v) => vy(r, v);
      const [x, , w] = box(r);
      g.fillStyle = color;
      g.fillRect(x, gy(1), w, gy(0) - gy(1));
      // 정수리를 지나는 앞뒤 줄
      for (const u0 of [0.25, 0.75]) {
        g.fillStyle = '#f7f7f4';
        g.fillRect(ux(r, u0 - 0.035), gy(1), ux(r, u0 + 0.035) - ux(r, u0 - 0.035), gy(u0 === 0.25 ? 0.66 : 0.3) - gy(1));
        g.fillStyle = '#16181d';
        g.fillRect(ux(r, u0 - 0.008), gy(1), ux(r, u0 + 0.008) - ux(r, u0 - 0.008), gy(u0 === 0.25 ? 0.66 : 0.3) - gy(1));
      }
      // 옆 사선 띠
      g.fillStyle = deep;
      for (const u0 of [0.0, 0.5, 1.0]) {
        g.beginPath();
        g.moveTo(ux(r, u0 - 0.09), gy(0.3));
        g.lineTo(ux(r, u0 + 0.09), gy(0.3));
        g.lineTo(ux(r, u0 + 0.03), gy(0.52));
        g.lineTo(ux(r, u0 - 0.15), gy(0.52));
        g.fill();
      }
      // 바이저: 둥근 사각, 아래로 짙고 위로 노을빛이 비치는 그라데이션 + 테두리
      const vx0 = ux(r, 0.25 - 0.125), vx1 = ux(r, 0.25 + 0.125);
      const vg = g.createLinearGradient(0, gy(0.645), 0, gy(0.44));
      vg.addColorStop(0, '#3d3352');
      vg.addColorStop(0.45, '#14161d');
      vg.addColorStop(1, '#07080b');
      g.fillStyle = '#16181d';
      g.beginPath();
      g.roundRect(vx0 - 4, gy(0.655), vx1 - vx0 + 8, gy(0.43) - gy(0.655), 14);
      g.fill();
      g.fillStyle = vg;
      g.beginPath();
      g.roundRect(vx0, gy(0.645), vx1 - vx0, gy(0.44) - gy(0.645), 11);
      g.fill();
      g.fillStyle = 'rgba(255,220,190,.18)';
      g.fillRect(vx0 + 8, gy(0.63), (vx1 - vx0) * 0.55, 3);
      // 턱 아래 숨구멍
      g.fillStyle = '#16181d';
      for (let i = -2; i <= 2; i++) g.fillRect(ux(r, 0.25 + i * 0.018) - 2, gy(0.37), 4, gy(0.33) - gy(0.37));
      // 아래 테두리(고무)
      g.fillStyle = '#121317';
      g.fillRect(x, gy(0.235), w, gy(0) - gy(0.235));
    }
    fill(R.solid, color);
    fill(R.white, '#f4f4f1');
    // 번호판(평면 UV): 흰 판에 번호
    {
      const [x, y, w, h] = box(R.plate);
      g.fillStyle = '#f4f4f1';
      g.fillRect(x, y, w, h);
      g.fillStyle = color;
      g.fillRect(x, y, w, h * 0.16);
      g.fillStyle = '#16181d';
      g.font = '400 170px Anton, Impact, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(num), x + w / 2, y + h * 0.6);
    }
    // 날개 윗면: 카트 색 + 흰 가장자리 띠 + 글자
    {
      const [x, y, w, h] = box(R.wing);
      g.fillStyle = color;
      g.fillRect(x, y, w, h);
      g.fillStyle = '#f4f4f1';
      g.fillRect(x, y, w, h * 0.12);
      g.fillRect(x, y + h * 0.88, w, h * 0.12);
      g.fillStyle = '#16181d';
      g.font = '800 40px "Pretendard Variable", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('SUNSET KART', x + w / 2, y + h / 2);
    }
  });
}

// ---------------------------------------------------------------
// 카트 본체 만들기
// ---------------------------------------------------------------
const FRONT_X = 0.78, REAR_X = -0.7;
const FRONT_R = 0.24, REAR_R = 0.29;
// 운전자 자리: 사람 뿌리(엉덩이 아래 좌석면) 위치. 사람 앞(+Z)이 카트 앞(+X)이 되게 돌립니다.
const DRIVER_X = 0.0, DRIVER_Y = 0.12;
// 핸들: 사람 몸 좌표(+Z 앞, +X 사람 왼쪽) 기준 가운데와 기울기
const WHEEL_C = [0, 0.62, 0.32];
const WHEEL_R = 0.14;
const WHEEL_TILT = 0.55; // 핸들 면이 수평 뒤쪽에서 위로 든 각도(rad)
// 1인칭 눈 위치(카트 좌표, 머리 가운데보다 조금 앞·위: 어깨보다 앞이라 위팔이 화면을 덜 가립니다). 게임 카메라(앞 0.08, 높이 0.95)에 이 점이 오도록 운전석 전체를 옮깁니다.
const EYE = [DRIVER_X - 0.235 + 0.14, DRIVER_Y + 0.786 + 0.12];
const CAM = [0.08, 0.95];

function buildBody(color, num, fpv) {
  const paint = [], dark = [], metal = [];
  const P = (geo, rect, opt) => paint.push(prep(geo, '#ffffff', { rect, ao: groundAO, ...opt }));
  const D = (geo, c = '#24272e', opt) => dark.push(prep(geo, c, { ao: groundAO, ...opt }));
  const M = (geo, c = '#c9ced6', opt) => metal.push(prep(geo, c, opt));

  // 바닥판(탄소 무늬 대신 짙은 판, 모서리 둥글림)
  const sh = new THREE.Shape();
  const fr = (x, z) => [x, z];
  const pts = [fr(0.98, -0.2), fr(0.98, 0.2), fr(0.55, 0.34), fr(-0.9, 0.34), fr(-0.98, 0.26), fr(-0.98, -0.26), fr(-0.9, -0.34), fr(0.55, -0.34)];
  sh.moveTo(pts[0][0], -pts[0][1]);
  for (const p of pts.slice(1)) sh.lineTo(p[0], -p[1]);
  sh.closePath();
  const floor = new THREE.ExtrudeGeometry(sh, { depth: 0.025, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.01, bevelSegments: 2, curveSegments: 4 });
  floor.rotateX(-Math.PI / 2);
  floor.translate(0, 0.1, 0);
  D(floor, '#1b1d22');
  // 뼈대 관: 양옆 레일, 앞 범퍼 고리, 옆 보호대(너프 바)
  for (const s of [1, -1]) {
    M(tube([[0.95, 0.14, s * 0.2], [0.6, 0.14, s * 0.3], [-0.2, 0.14, s * 0.32], [-0.9, 0.15, s * 0.3]], 0.016), '#b9bec7');
    M(tube([[0.42, 0.16, s * 0.3], [0.5, 0.17, s * 0.5], [0.3, 0.18, s * 0.64], [-0.25, 0.18, s * 0.64], [-0.4, 0.17, s * 0.5], [-0.45, 0.16, s * 0.32]], 0.014), '#b9bec7');
    // 앞 차축 받침(킹핀)과 조향 막대
    M(tube([[0.72, 0.2, s * 0.3], [0.78, 0.23, s * 0.52]], 0.014, { seg: 4 }), '#9da3ad');
    M(cyl(0.022, 0.022, 0.12, 12).translate(FRONT_X, FRONT_R, s * 0.52), '#d9dce1');
    M(tube([[0.56, 0.22, 0], [0.6, 0.22, s * 0.25], [0.66, 0.23, s * 0.5]], 0.008, { seg: 6, radial: 6 }), '#d9dce1');
  }
  // 뒤 차축 + 브레이크 원판 + 체인 톱니
  M(cyl(0.022, 0.022, 1.25, 14).rotateX(Math.PI / 2).translate(REAR_X, REAR_R, 0), '#c3c8cf');
  M(cyl(0.11, 0.11, 0.012, 28).rotateX(Math.PI / 2).translate(REAR_X, REAR_R, -0.2), '#aab0b9');
  D(cyl(0.085, 0.085, 0.01, 24).rotateX(Math.PI / 2).translate(REAR_X, REAR_R, 0.3), '#3a3d44');
  // 좌석: 뒤로 기운 통 모양 껍질 + 받침대
  {
    const prof = [];
    for (let k = 0; k <= 8; k++) {
      const t = k / 8;
      prof.push(new THREE.Vector2(0.16 + 0.07 * Math.pow(t, 1.4), 0.03 + t * 0.44));
    }
    const shell = new THREE.LatheGeometry(prof, 28, Math.PI * 0.18, Math.PI * 1.64);
    // 레이드 0 각도는 +Z. 트인 쪽이 앞(+X)에 오게 돌린 뒤 뒤로 기울입니다.
    shell.rotateY(Math.PI / 2);
    const pan = cyl(0.165, 0.15, 0.04, 28).translate(0, 0.03, 0);
    for (const g of [shell, pan]) {
      g.rotateZ(0.3);
      g.translate(DRIVER_X - 0.03, DRIVER_Y - 0.02, 0);
      D(g, '#1e2126');
    }
    // 좌석 받침(금속 띠)
    for (const s of [1, -1]) M(tube([[DRIVER_X - 0.3, 0.14, s * 0.12], [DRIVER_X - 0.32, 0.36, s * 0.15], [DRIVER_X - 0.4, 0.5, s * 0.13]], 0.01, { seg: 6, radial: 6 }), '#9da3ad');
  }
  // 노즈 덮개: 다리를 덮으며 앞으로 낮아지는 매끈한 껍질
  P(loft([
    { a: 0.34, c1: 0, c2: 0.33, w: 0.1, h: 0.1, n: 3 },
    { a: 0.4, c1: 0, c2: 0.33, w: 0.2, h: 0.15, n: 3 },
    { a: 0.58, c1: 0, c2: 0.32, w: 0.25, h: 0.16, n: 3.2 },
    { a: 0.8, c1: 0, c2: 0.3, w: 0.26, h: 0.15, n: 3.2 },
    { a: 0.98, c1: 0, c2: 0.26, w: 0.24, h: 0.11, n: 3 },
    { a: 1.1, c1: 0, c2: 0.23, w: 0.19, h: 0.075, n: 2.8 },
    { a: 1.17, c1: 0, c2: 0.21, w: 0.1, h: 0.04, n: 2.4 },
    { a: 1.19, c1: 0, c2: 0.21, w: 0.02, h: 0.01, n: 2 }
  ], { seg: 30, sub: 3 }), R.nose);
  // 앞 스포일러: 두 앞바퀴 앞을 가로지르는 넓은 판(축 z)
  P(loft([
    { a: -0.78, c1: 1.06, c2: 0.15, w: 0.02, h: 0.02, n: 2 },
    { a: -0.76, c1: 1.04, c2: 0.16, w: 0.1, h: 0.06, n: 2.6 },
    { a: -0.6, c1: 1.13, c2: 0.15, w: 0.12, h: 0.055, n: 2.8 },
    { a: 0, c1: 1.2, c2: 0.14, w: 0.12, h: 0.05, n: 2.8 },
    { a: 0.6, c1: 1.13, c2: 0.15, w: 0.12, h: 0.055, n: 2.8 },
    { a: 0.76, c1: 1.04, c2: 0.16, w: 0.1, h: 0.06, n: 2.6 },
    { a: 0.78, c1: 1.06, c2: 0.15, w: 0.02, h: 0.02, n: 2 }
  ], { axis: 'z', seg: 24, sub: 3 }), R.front);
  // 옆 포드: 앞뒤 바퀴 사이, 끝이 둥근 유선형
  for (const [s, rect] of [[1, R.podR], [-1, R.podL]]) {
    P(loft([
      { a: -0.42, c1: s * 0.47, c2: 0.21, w: 0.02, h: 0.02, n: 2 },
      { a: -0.39, c1: s * 0.47, c2: 0.22, w: 0.1, h: 0.08, n: 3 },
      { a: -0.25, c1: s * 0.48, c2: 0.23, w: 0.13, h: 0.1, n: 3.4 },
      { a: 0.25, c1: s * 0.48, c2: 0.22, w: 0.13, h: 0.095, n: 3.4 },
      { a: 0.45, c1: s * 0.46, c2: 0.2, w: 0.1, h: 0.07, n: 3 },
      { a: 0.5, c1: s * 0.45, c2: 0.19, w: 0.02, h: 0.02, n: 2 }
    ], { seg: 28, sub: 3 }), rect);
  }
  // 뒤 범퍼(축 z): 뒷바퀴 뒤를 감싸는 넓은 판
  P(loft([
    { a: -0.8, c1: -1.04, c2: 0.2, w: 0.02, h: 0.02, n: 2 },
    { a: -0.78, c1: -1.04, c2: 0.21, w: 0.09, h: 0.1, n: 2.6 },
    { a: -0.6, c1: -1.08, c2: 0.21, w: 0.1, h: 0.11, n: 3 },
    { a: 0, c1: -1.1, c2: 0.21, w: 0.1, h: 0.11, n: 3 },
    { a: 0.6, c1: -1.08, c2: 0.21, w: 0.1, h: 0.11, n: 3 },
    { a: 0.78, c1: -1.04, c2: 0.21, w: 0.09, h: 0.1, n: 2.6 },
    { a: 0.8, c1: -1.04, c2: 0.2, w: 0.02, h: 0.02, n: 2 }
  ], { axis: 'z', seg: 24, sub: 3 }), R.bumper);
  // 뒤 날개: 날개꼴 단면을 옆으로 뽑고, 양끝 판에 번호
  {
    const af = new THREE.Shape();
    const c = 0.3, t = 0.045;
    af.moveTo(c / 2, 0);
    af.bezierCurveTo(c * 0.2, t * 0.6, -c * 0.3, t, -c / 2, t * 0.35);
    af.lineTo(-c / 2, -t * 0.1);
    af.bezierCurveTo(-c * 0.3, -t * 0.25, c * 0.2, -t * 0.25, c / 2, 0);
    const wing = new THREE.ExtrudeGeometry(af, { depth: 1.12, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2, curveSegments: 10 });
    wing.translate(0, 0, -0.56);
    // 윗면 UV 를 평면으로 다시 매깁니다(x→u, z→v)
    const p = wing.attributes.position, uv = wing.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getZ(i) + 0.57) / 1.14, (p.getX(i) + c / 2) / c); // 뒤에서 읽히게: u = 오른쪽(+Z), v = 앞(+X)
    wing.rotateZ(0.12);
    wing.translate(-0.98, 0.8, 0);
    P(wing, [R.wing[0], R.wing[1], R.wing[2], R.wing[3]], { ao: null });
    for (const s of [1, -1]) {
      const plate = rbox(0.36, 0.3, 0.018, 0.012, 2);
      const pp = plate.attributes.position, pu = plate.attributes.uv;
      for (let i = 0; i < pp.count; i++) {
        const u = (pp.getX(i) + 0.18) / 0.36;
        pu.setXY(i, s > 0 ? u : 1 - u, (pp.getY(i) + 0.15) / 0.3);
      }
      plate.translate(-0.99, 0.74, s * 0.575);
      P(plate, R.plate, { ao: null });
      D(tube([[-0.92, 0.22, s * 0.42], [-0.95, 0.5, s * 0.45], [-0.97, 0.78, s * 0.46]], 0.012, { seg: 6, radial: 6 }), '#2a2d33');
    }
  }
  // 엔진(운전자 오른쪽 뒤): 크랭크 상자, 냉각 핀 달린 실린더, 플러그, 흡기 필터, 배기관과 소음기
  {
    const ex = -0.42, ez = 0.37;
    D(rbox(0.22, 0.17, 0.16, 0.03).translate(ex, 0.27, ez), '#3b3f47');
    D(cyl(0.065, 0.065, 0.17, 20).rotateX(Math.PI / 2).translate(ex - 0.02, 0.24, ez), '#2f333a');
    for (let i = 0; i < 7; i++) {
      const fin = new THREE.BoxGeometry(0.16, 0.012, 0.15).translate(0, i * 0.024, 0).rotateZ(0.2).translate(ex + 0.06 + i * 0.005, 0.36, ez);
      M(fin, '#a8adb6');
    }
    D(cyl(0.012, 0.012, 0.05, 8).rotateZ(0.2).translate(ex + 0.02, 0.55, ez), '#d8d8d8');
    D(cyl(0.02, 0.016, 0.05, 10).rotateZ(0.2).translate(ex + 0.015, 0.59, ez), '#c62f2f');
    // 흡기: 빨간 원통 필터(안쪽으로)
    D(cyl(0.06, 0.06, 0.12, 18).rotateX(Math.PI / 2).translate(ex + 0.02, 0.35, ez - 0.15), '#c8333a');
    for (const dz of [-0.04, 0, 0.04]) D(new THREE.TorusGeometry(0.061, 0.006, 6, 18).translate(ex + 0.02, 0.35, ez - 0.15 + dz), '#1b1d21');
    // 배기: 실린더 앞에서 나와 바깥으로 돌아 뒤로, 소음기(뒤 범퍼 위)로
    M(tube([[ex + 0.13, 0.42, ez], [ex + 0.2, 0.36, ez + 0.06], [ex + 0.12, 0.3, ez + 0.14], [ex - 0.12, 0.32, ez + 0.16], [ex - 0.32, 0.4, ez + 0.08], [-0.8, 0.46, ez - 0.1]], 0.022, { seg: 24, radial: 8 }), '#c9b38f');
    M(cyl(0.055, 0.055, 0.3, 20).rotateZ(Math.PI / 2 - 0.12).translate(-0.96, 0.48, ez - 0.12), '#d4d8de');
    for (const dx of [-0.84, -1.08]) M(new THREE.TorusGeometry(0.056, 0.006, 6, 20).rotateY(Math.PI / 2).rotateZ(-0.12).translate(dx, 0.48 + (dx + 0.96) * 0.12, ez - 0.12), '#8e939b');
    D(cyl(0.025, 0.025, 0.04, 12).rotateZ(Math.PI / 2 - 0.12).translate(-1.12, 0.5, ez - 0.12), '#2b2d31');
    // 체인
    D(tube([[ex - 0.02, 0.2, 0.3], [-0.6, 0.2, 0.3], [REAR_X, REAR_R - 0.08, 0.3]], 0.008, { seg: 6, radial: 5 }), '#4a4d52');
  }
  // 연료통(다리 사이, 반투명 대신 흰 플라스틱) + 핸들 기둥
  D(rbox(0.16, 0.1, 0.16, 0.035).translate(0.22, 0.2, 0), '#e9e4d6');
  D(cyl(0.022, 0.022, 0.04, 12).translate(0.22, 0.27, 0), '#c8333a');
  return { paint, dark, metal };
}

// 헬멧: 머리 소켓 틀(+Z 얼굴 앞). 아래가 트인 구 껍질 + 뒤 작은 날개 + 아래 고무 테
function helmetGeo() {
  const parts = [];
  const sph = new THREE.SphereGeometry(1, 32, 18, 0, Math.PI * 2, 0, Math.PI * 0.8);
  // 턱 쪽(앞 아래)을 조금 더 내리고 뒤통수는 둥글게
  const p = sph.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (y < 0) y *= 1 + 0.25 * Math.max(0, z);
    p.setXYZ(i, x * 0.128, y * 0.15 + 0.03, z * 0.155 + 0.005);
  }
  sph.computeVertexNormals();
  parts.push(prep(sph, '#ffffff', { rect: R.helmet }));
  const rim = new THREE.TorusGeometry(1, 0.11, 8, 32).rotateX(Math.PI / 2);
  const rp = rim.attributes.position;
  const yb = Math.cos(Math.PI * 0.8);
  for (let i = 0; i < rp.count; i++) {
    const x = rp.getX(i), y = rp.getY(i), z = rp.getZ(i);
    const r0 = Math.sin(Math.PI * 0.8);
    const yy = yb * (1 + 0.25 * Math.max(0, z * r0));
    rp.setXYZ(i, x * r0 * 0.128, (yy + y * 0.6) * 0.15 + 0.03, z * r0 * 0.155 + 0.005);
  }
  rim.computeVertexNormals();
  parts.push(prep(rim, '#ffffff', { rect: [R.helmet[0] + 0.01, R.helmet[1] + 0.005, R.helmet[2] - 0.01, R.helmet[1] + 0.02] }));
  const spoiler = rbox(0.12, 0.02, 0.05, 0.009, 2).rotateX(-0.25).translate(0, 0.13, -0.135);
  parts.push(prep(spoiler, '#ffffff', { rect: [R.solid[0] + 0.02, R.solid[1] + 0.02, R.solid[2] - 0.02, R.solid[3] - 0.02] }));
  return mergeGeometries(parts);
}

// 바이저: 칠한 바이저 자리(구 UV u 0.125~0.375, v 0.43~0.655) 위에 2.5% 띄운 매끈한 검은 유리 껍질. 노을 하늘을 비춥니다.
function visorGeo() {
  const t0 = (1 - 0.66) * Math.PI * 0.8, t1 = (1 - 0.425) * Math.PI * 0.8;
  const g = new THREE.SphereGeometry(1.025, 28, 8, Math.PI / 4 - 0.04, Math.PI / 2 + 0.08, t0, t1 - t0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (y < 0) y *= 1 + 0.25 * Math.max(0, z);
    p.setXYZ(i, x * 0.128, y * 0.15 + 0.03, z * 0.155 + 0.005);
  }
  g.computeVertexNormals();
  return g;
}
const visorMat = new THREE.MeshPhysicalMaterial({ color: '#0d0f14', roughness: 0.04, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.4 });
let sharedVisor = null;

// 핸들(돌아가는 부분만): 사람 몸 좌표 기준. 림·손잡이·세 살·가운데 판
function steeringGeo(color) {
  const parts = [];
  const rim = new THREE.TorusGeometry(WHEEL_R, 0.012, 10, 48);
  parts.push(prep(rim, '#1d1f24'));
  for (const s of [1, -1]) {
    const grip = new THREE.TorusGeometry(WHEEL_R, 0.018, 12, 20, 1.1).rotateZ(s > 0 ? -0.35 : Math.PI - 0.75);
    parts.push(prep(grip, '#2a2d33'));
  }
  // 살: 가운데에서 3시·9시·6시로
  for (const a of [0, Math.PI, -Math.PI / 2]) {
    const sp = rbox(WHEEL_R * 0.95, 0.03, 0.012, 0.008, 2).translate(WHEEL_R * 0.48, 0, -0.012).applyMatrix4(new THREE.Matrix4().makeRotationZ(a));
    parts.push(prep(sp, '#b6bbc4'));
  }
  parts.push(prep(cyl(0.045, 0.05, 0.03, 24).rotateX(Math.PI / 2).translate(0, 0, -0.02), '#2a2d33'));
  parts.push(prep(cyl(0.036, 0.036, 0.008, 24).rotateX(Math.PI / 2).translate(0, 0, -0.003), color));
  // 맨 위 표시(노랑)와 작은 계기판
  parts.push(prep(rbox(0.03, 0.022, 0.026, 0.006, 2).translate(0, WHEEL_R, 0), '#ffd23a'));
  parts.push(prep(rbox(0.1, 0.045, 0.02, 0.008, 2).translate(0, 0.06, -0.028), '#15171b'));
  return mergeGeometries(parts);
}

const HEAD_ONLY = new Set(['face', 'eye', 'dark', 'hair']);
const hiddenMat = new THREE.MeshBasicMaterial({ visible: false });

function makeDriver(color, num, tier) {
  const h = makeHuman({
    tier,
    seed: 40 + num * 7,
    build: { age: 'adult', height: 1.74, bodyType: 'athletic' },
    face: { expression: 'focused' },
    hair: { style: 'bald' },
    outfit: {
      top: { type: 'tracksuit', color },
      bottom: { type: 'tracksuit', color: '#1c1f26' },
      shoes: 'sneakers',
      headwear: null, // 헬멧은 카트 칠로 따로 씌웁니다(아래 helmetGeo)
      gloves: { side: 'both', color: '#4a4e58' }, // 짙은 레이싱 장갑
      accent: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.25).getStyle()
    },
    pose: 'sit',
    shadowBlob: false
  });
  h.pose('sit', 0, { seat: 'kart', seatHeight: 0.1, wheelY: WHEEL_C[1], wheelZ: WHEEL_C[2], instant: true });
  return h;
}

/**
 * 카트 하나. fpv 면 1인칭 운전석용(머리 숨김, 고급 단계 사람, 눈이 카메라 자리에 오게 옮김).
 * userData: wheels[{holder, spin, front}], wheel(핸들 회전), flame, chase, chaseMat, chaseCore, aura, bodyMat, lightMat, driver
 */
function buildKart(color, num, fpv) {
  const g = new THREE.Group();
  const inner = new THREE.Group(); // 1인칭이면 눈 자리를 카메라에 맞춰 옮기는 틀
  if (fpv) inner.position.set(CAM[0] - EYE[0], CAM[1] - EYE[1], 0);
  g.add(inner);
  const livery = liveryTex(color, num);
  const bodyMat = new THREE.MeshPhysicalMaterial({ color: '#ffffff', map: livery, vertexColors: true, roughness: 0.36, metalness: 0.12, clearcoat: 1, clearcoatRoughness: 0.1, roughnessMap: grainTex });
  const parts = buildBody(color, num, fpv);
  const add = (list, mat) => {
    const m = new THREE.Mesh(mergeGeometries(list), mat);
    for (const p of list) p.dispose();
    inner.add(m);
    return m;
  };
  add(parts.paint, bodyMat);
  add(parts.dark, darkMat);
  add(parts.metal, metalMat);
  // 바퀴
  const rimCol = new THREE.Color(color).lerp(new THREE.Color('#2a2d33'), 0.35).getStyle();
  const wheels = [];
  const wf = wheelGeo(FRONT_R, 0.2, rimCol);
  const wr = wheelGeo(REAR_R, 0.3, rimCol);
  const wheelAt = (x, z, r, geo, front) => {
    const holder = new THREE.Group();
    holder.position.set(x, r, z);
    const spin = new THREE.Group();
    const m = new THREE.Mesh(geo, wheelMat);
    if (z < 0) m.rotation.y = Math.PI; // 휠 면이 바깥을 보게
    spin.add(m);
    holder.add(spin);
    inner.add(holder);
    wheels.push({ holder, spin, front });
  };
  wheelAt(FRONT_X, 0.68, FRONT_R, wf, true);
  wheelAt(FRONT_X, -0.68, FRONT_R, wf, true);
  wheelAt(REAR_X, 0.7, REAR_R, wr, false);
  wheelAt(REAR_X, -0.7, REAR_R, wr, false);

  // 운전자 틀: 사람 몸 좌표(+Z 앞) → 카트 좌표(+X 앞)
  const dframe = new THREE.Group();
  dframe.position.set(DRIVER_X, DRIVER_Y, 0);
  dframe.rotation.y = Math.PI / 2;
  inner.add(dframe);
  // 핸들 기둥(고정) + 돌아가는 핸들
  const steerBase = new THREE.Group();
  steerBase.position.set(WHEEL_C[0], WHEEL_C[1], WHEEL_C[2]);
  {
    // 핸들 틀: +Z = 핸들 면이 운전자 쪽 위를 봄, +Y = 운전자가 보는 12시, +X = 운전자 오른쪽
    const b = WHEEL_TILT;
    const zL = V3(0, Math.sin(b), -Math.cos(b));
    const yL = V3(0, Math.cos(b), Math.sin(b));
    const xL = new THREE.Vector3().crossVectors(yL, zL);
    steerBase.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xL, yL, zL));
  }
  dframe.add(steerBase);
  const col = new THREE.Mesh(prep(cyl(0.016, 0.016, 0.32, 12).rotateX(Math.PI / 2).translate(0, 0, -0.18), '#2a2d33'), darkMat);
  steerBase.add(col);
  const wheelSpin = new THREE.Group();
  steerBase.add(wheelSpin);
  wheelSpin.add(new THREE.Mesh(steeringGeo(color), darkMat));
  // 손잡이 표시: +Y 엄지 쪽(핸들 위쪽으로 도는 접선), +Z 손등(앞·바깥)
  const grips = {};
  for (const [side, s] of [['L', 1], ['R', -1]]) {
    const a = s > 0 ? Math.PI - 0.32 : 0.32; // 9시·3시보다 조금 위. 왼손은 핸들 틀 -X(운전자 왼쪽)
    const mk = new THREE.Object3D();
    mk.position.set(Math.cos(a) * WHEEL_R, Math.sin(a) * WHEEL_R, 0);
    const radial = V3(Math.cos(a), Math.sin(a), 0);
    const tangentUp = V3(-Math.sin(a), Math.cos(a), 0).multiplyScalar(s > 0 ? -1 : 1); // 위쪽으로 향하는 접선
    const dorsal = V3(0, 0, 1).multiplyScalar(-1).multiplyScalar(0.8).add(radial.clone().multiplyScalar(0.45)).normalize();
    const x = new THREE.Vector3().crossVectors(tangentUp, dorsal).normalize();
    const z = new THREE.Vector3().crossVectors(x, tangentUp).normalize();
    mk.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, tangentUp, z));
    wheelSpin.add(mk);
    grips[side] = mk;
  }

  // 운전자: 두 벌(고급 hero, 중간 mid)을 두고 칸마다 고릅니다.
  // 1인칭은 화면이 1~2칸이면 hero, 3~4칸이면 mid. 바깥 카트는 그 칸 카메라에서 가장 가까운 한 대만(LOD_NEAR m 안) hero.
  // 화면에 그리는 것은 한 벌이고, 숨은 벌은 매 프레임 갱신하지 않습니다(보일 때 바로 한 번 풉니다).
  const look = new THREE.Object3D();
  look.position.set(8, 0.8, 0);
  g.add(look);
  const helmet = helmetGeo();
  const buildDriver = (tier) => {
    const d = makeDriver(color, num, tier);
    // 헬멧: 머리 소켓에 붙은 매끈한 칠 껍질(카트와 같은 재질·무늬) + 바깥 카트는 검은 유리 바이저
    d.socket('head').add(new THREE.Mesh(helmet, bodyMat));
    if (!fpv) d.socket('head').add(new THREE.Mesh(sharedVisor || (sharedVisor = visorGeo()), visorMat));
    d.ik('armL', grips.L);
    d.ik('armR', grips.R);
    d.hand('L', 'grip');
    d.hand('R', 'grip');
    d.lookAt(look);
    if (fpv) {
      d.bones.head.scale.setScalar(0.001); // 1인칭: 머리(헬멧)는 카메라 자리라 숨깁니다
      // 머리에만 쓰이는 재질(얼굴·눈·눈썹·머리카락)은 그리지 않습니다(그리기 호출·삼각형 절약).
      // 눈앞 50cm 에서는 키트 니트 결(노멀맵)이 물결무늬로 번져 보여, 이 운전자 것만 결을 옅게 한 복제 재질로 바꿉니다.
      const mats = Array.isArray(d.skin.material) ? d.skin.material : [d.skin.material];
      const own = mats.map((m) => {
        const cls = (m.name || '').split(':')[1];
        if (HEAD_ONLY.has(cls)) return hiddenMat;
        if (!m.normalMap || !m.sheen) return m;
        const c = m.clone();
        c.normalScale = new THREE.Vector2(0.12, 0.12);
        c.userData.kartOwned = true;
        return c;
      });
      d.skin.material = Array.isArray(d.skin.material) ? own : own[0];
    }
    return d;
  };
  // 1인칭은 두 벌을 바로 만들고, 바깥 카트는 중간 벌만 만든 뒤 고급 벌은 ensureHero 로 나중에(출발 카운트다운 동안 한 프레임에 하나씩) 만듭니다.
  // 숨은 벌은 장면에서 떼어 둡니다(보이지 않아도 매 프레임 뼈 56개의 행렬을 다시 계산하지 않게).
  const drivers = fpv ? [buildDriver('hero'), buildDriver('mid')] : [buildDriver('mid'), null];
  const driver = drivers[0];
  dframe.add(driver.root);

  // 접지 그림자: 차체 윤곽 + 바퀴 자리 진한 얼룩
  const blob = new THREE.Mesh(shadowGeo, shadowMat);
  blob.position.y = 0.02;
  blob.renderOrder = -1;
  inner.add(blob);

  // 부스트 불꽃(뒤쪽)
  const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#ffb347', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
  flame.position.set(-1.25, 0.5, 0.25);
  flame.scale.set(1.3, 1.3, 1);
  inner.add(flame);
  // 추격 부스트 불꽃(파랑·보라): 소음기 끝에서 길게 흔들립니다. 바깥 불꽃 + 안쪽 흰 심지.
  const chase = new THREE.Group();
  chase.position.set(-1.15, 0.5, 0.25);
  const chaseMat = new THREE.MeshBasicMaterial({ map: flameTex, color: '#8a7dff', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, side: THREE.DoubleSide });
  const chaseCore = new THREE.MeshBasicMaterial({ map: flameTex, color: '#d8f0ff', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, side: THREE.DoubleSide });
  for (const [m, w, len] of [[chaseMat, 0.62, 1.7], [chaseCore, 0.3, 1.0]]) {
    for (const rot of [0, Math.PI / 2]) {
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(len, w), m);
      pl.position.x = -len / 2;
      pl.rotation.x = rot;
      chase.add(pl);
    }
  }
  chase.visible = false;
  inner.add(chase);
  // 무적 질주: 카트를 감싸는 금빛 후광
  const aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#ffe680', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
  aura.position.set(0, 0.6, 0);
  aura.scale.set(4.2, 3.2, 1);
  if (!fpv) inner.add(aura);

  g.userData = { wheels, wheel: wheelSpin, flame, chase, chaseMat, chaseCore, aura, bodyMat, lightMat: bodyMat, driver, drivers, look, livery, grips, fpv, helmet, hero: fpv, buildDriver };
  return g;
}

// 접지 그림자 텍스처: 둥근 직사각형 그늘 + 네 바퀴 자리
const shadowTex = canvasTex(256, 192, (g, w, h) => {
  // 기하 3.0 x 2.0m: x(앞) → 캔버스 x, z(오른쪽) → 캔버스 y
  const X = (x) => ((x + 1.5) / 3.0) * w;
  const Z = (z) => ((z + 1.0) / 2.0) * h;
  g.filter = 'blur(10px)';
  g.fillStyle = 'rgba(0,0,0,.42)';
  g.beginPath();
  g.roundRect(X(-1.1), Z(-0.55), X(1.15) - X(-1.1), Z(0.55) - Z(-0.55), 30);
  g.fill();
  g.filter = 'blur(5px)';
  g.fillStyle = 'rgba(0,0,0,.75)';
  for (const [x, z, rx, rz] of [[0.78, 0.68, 0.2, 0.12], [0.78, -0.68, 0.2, 0.12], [-0.7, 0.7, 0.24, 0.17], [-0.7, -0.7, 0.24, 0.17]]) {
    g.beginPath();
    g.ellipse(X(x), Z(z), (rx / 3) * w, (rz / 2) * h, 0, 0, Math.PI * 2);
    g.fill();
  }
});
const shadowGeo = new THREE.PlaneGeometry(3.0, 2.0).rotateX(-Math.PI / 2);
const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, color: '#000000', transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
// 위에서 본 캔버스(x→u, z→v)와 눕힌 평면 UV 를 맞춥니다: 평면 u 는 +x, v 는 -z 방향이라 v 를 뒤집습니다.
{
  const uv = shadowGeo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
  shadowTex.flipY = false;
}

export function makeKart(color, num) {
  return buildKart(color, num, false);
}
// 1인칭 운전석: 화면 칸을 가진 카트(사람·봇)만 만듭니다. CPU 는 null.
export function makeCockpit(color, num = 1, kind = 'human') {
  return kind === 'cpu' ? null : buildKart(color, num, true);
}

// 매 프레임: 핸들을 돌리고 운전자 시선·자세를 갱신합니다(위치를 정한 뒤, 칸마다가 아니라 한 번).
export function driveKart(g, steer, dt) {
  const ud = g.userData;
  ud.wheel.rotation.z = -steer * (ud.fpv ? 0.95 : 1.25); // 오른쪽 조향이면 운전자가 보기에 시계 방향(1인칭은 팔이 덜 엇갈리게 조금 덜)
  ud.look.position.set(8, 0.7, steer * 3.5);
  g.updateMatrixWorld(true);
  for (const d of ud.drivers) if (d && d.root.parent) d.update(dt);
}

// 운전자 단계 고르기(칸마다). hero = true 면 고급 벌을 보입니다.
// 바깥 카트: drivers = [mid, hero], 1인칭: drivers = [hero, mid].
export const LOD_NEAR = 3.5;
export function setDriverLod(g, hero) {
  const ud = g.userData;
  if (!ud.drivers || ud.drivers.length < 2 || ud.hero === hero) return;
  const [a, b] = ud.fpv ? [ud.drivers[0], ud.drivers[1]] : [ud.drivers[1], ud.drivers[0]];
  if (!a || !b) return; // 고급 벌을 아직 안 만들었으면 중간 벌 그대로
  ud.hero = hero;
  const [on, off] = hero ? [a, b] : [b, a];
  const frame = off.root.parent || on.root.parent;
  frame.remove(off.root);
  frame.add(on.root);
  // 떼어 두었던 벌은 자세가 멈춰 있으니 붙이자마자 한 번 풉니다(이 칸 그리기 직전).
  on.root.updateMatrixWorld(true);
  on.update(0);
}

// 바깥 카트의 고급 운전자를 아직 안 만들었으면 만듭니다(떼어 둔 채). 만들었으면 true.
export function ensureHero(g) {
  const ud = g && g.userData;
  if (!ud || ud.fpv || !ud.drivers || ud.drivers[1]) return false;
  ud.drivers[1] = ud.buildDriver('hero');
  return true;
}

// 운전자(키트)를 떼어 버립니다. 키트가 공유 재질을 세어 가며 정리합니다.
export function disposeDrivers(g) {
  const ud = g.userData;
  for (const d of ud.drivers || []) {
    if (!d) continue;
    for (const m of [].concat(d.skin.material)) if (m.userData.kartOwned) m.dispose();
    d.root.parent && d.root.parent.remove(d.root);
    d.dispose();
  }
  ud.drivers = [];
  ud.driver = null;
}

export function disposeKart(g) {
  if (!g) return;
  const ud = g.userData;
  disposeDrivers(g);
  g.traverse((o) => {
    if (o.isMesh && o.geometry && o.geometry !== shadowGeo && o.geometry !== sharedVisor) o.geometry.dispose();
  });
  ud.helmet && ud.helmet.dispose();
  ud.bodyMat && ud.bodyMat.dispose();
  ud.livery && ud.livery.dispose();
  for (const m of [ud.chaseMat, ud.chaseCore, ud.flame && ud.flame.material, ud.aura && ud.aura.material]) m && m.dispose();
}
