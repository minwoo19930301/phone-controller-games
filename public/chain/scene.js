// 산 넘어 산 배경(three.js): 새벽에서 밤으로 바뀌는 하늘, 안개 낀 겹겹 산줄기, 그리고 성공한 동작마다 솟는 새 봉우리.
// 산·나무·하늘은 WebGL, 빛나는 길·이름 깃발·별자리는 위에 겹친 2D 캔버스에 그립니다. WebGL 이 없으면 scene2d.js 를 씁니다.
import * as THREE from 'three';
import { strokes, COLORS } from './shapes.mjs';
import { createScene as createFlat } from './scene2d.js';

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const lerp = (a, b, u) => a + (b - a) * u;
const ease = (u) => 1 - Math.pow(1 - u, 3);
const smooth = (u) => { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); };
const back = (u) => 1 + 2.1 * Math.pow(u - 1, 3) + 1.1 * Math.pow(u - 1, 2);
const seeded = (seed) => { let a = seed >>> 0 || 1; return () => { a = (a * 48271) % 2147483647; return a / 2147483647; }; };
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const mix = (a, b, u) => a.map((v, i) => lerp(v, b[i], u));
const css = (c, al = 1) => `rgba(${c.map((v) => Math.round(clamp(v, 0, 1) * 255)).join(',')},${al})`;
const srgb = (target, c) => target.setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);

// 하늘 위·가운데·지평선, 햇빛, 그늘(하늘빛), 빛 세기
const TIMES = [
  ['#1b2a63', '#8c5aa6', '#ffb489', '#ffb48c', '#6d6bb4', 2.3], // 새벽
  ['#2a78cf', '#86c4ee', '#ffe3bb', '#ffe2b0', '#7fa6d6', 2.9], // 아침
  ['#1668c8', '#5db0ee', '#cdeaff', '#fff3d8', '#8dbdea', 3.2], // 낮
  ['#2c2668', '#c84f7c', '#ffb052', '#ff9a58', '#7a5aa8', 2.7], // 노을
  ['#050a24', '#12204f', '#34488c', '#9db4ff', '#3b4f96', 1.35] // 밤
].map((r) => r.map((v) => (typeof v === 'string' ? hex(v) : v)));

// ---------- 잡음 ----------
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
function noise(x, y, wrap = 0) {
  const x0 = Math.floor(x), y0 = Math.floor(y), u = smooth(x - x0), v = smooth(y - y0);
  const h = (i, j) => hash(wrap ? ((i % wrap) + wrap) % wrap : i, j);
  return lerp(lerp(h(x0, y0), h(x0 + 1, y0), u), lerp(h(x0, y0 + 1), h(x0 + 1, y0 + 1), u), v);
}
const ridged = (x, y, wrap) => 1 - Math.abs(noise(x, y, wrap) * 2 - 1);

const GAP = 11.5, RADIUS = 13.5; // 봉우리 사이, 봉우리 밑동 반지름

// 봉우리 하나의 높이 함수. (dx, dz) 는 봉우리 가운데에서 떨어진 거리
function shapeOf(seed, h) {
  const r = seeded(seed), ph = [r() * 6.3, r() * 6.3, r() * 6.3], ox = r() * 90, oz = r() * 90;
  return (dx, dz) => {
    const d = Math.hypot(dx, dz) / RADIUS;
    if (d < 1e-4) return h;
    const a = Math.atan2(dz, dx);
    const rib = 0.17 * Math.cos(3 * a + ph[0]) + 0.13 * Math.cos(5 * a + ph[1]) + 0.08 * Math.cos(9 * a + ph[2]);
    const q = clamp(1 - d * (1 + rib * Math.min(1, d * 4)), 0, 1);
    if (q <= 0) return -0.6 * Math.min(1, (d - 0.7) * 2);
    const crag = (ridged(dx * 0.42 + ox, dz * 0.42 + oz) - 0.55) * h * 0.2 + (noise(dx * 1.3 + ox, dz * 1.3 + oz) - 0.5) * h * 0.09;
    return h * (0.6 * Math.pow(q, 1.2) + 0.4 * Math.pow(q, 3)) + crag * Math.min(1, d * 5) * Math.pow(q, 0.6);
  };
}
// 삼각형마다 한 색(각진 면). colour(높이, 기울기, x, z) → [r,g,b]
function facets(pos, index, colour) {
  const n = index.length, p = new Float32Array(n * 3), c = new Float32Array(n * 3), col = new THREE.Color();
  const A = new THREE.Vector3(), B = new THREE.Vector3(), D = new THREE.Vector3(), N = new THREE.Vector3();
  for (let i = 0; i < n; i += 3) {
    const v = [index[i], index[i + 1], index[i + 2]].map((k) => [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]]);
    A.set(...v[0]); B.set(...v[1]).sub(A); D.set(...v[2]).sub(A);
    N.crossVectors(B, D).normalize();
    srgb(col, colour((v[0][1] + v[1][1] + v[2][1]) / 3, Math.abs(N.y), (v[0][0] + v[1][0] + v[2][0]) / 3, (v[0][2] + v[1][2] + v[2][2]) / 3));
    for (let k = 0; k < 3; k++) { p.set(v[k], (i + k) * 3); c[(i + k) * 3] = col.r; c[(i + k) * 3 + 1] = col.g; c[(i + k) * 3 + 2] = col.b; }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  g.computeVertexNormals();
  return g;
}
const SNOW = hex('#f6f7ff'), ROCK = hex('#7b7694'), ROCK2 = hex('#5a5878'), GRASS = hex('#4d8a5e'), WOOD = hex('#2c5f50');
const ground = (y, up, x, z, h, tint) => {
  const n = noise(x * 0.9 + 7, z * 0.9 + 3);
  const line = h * (0.56 + (n - 0.5) * 0.3);
  if (y > line && up > 0.3) return mix(SNOW, tint, 0.05 + n * 0.06);
  if (y > h * (0.3 + (n - 0.5) * 0.2) || up < 0.42) return mix(mix(ROCK, ROCK2, n), tint, 0.2);
  return mix(mix(GRASS, WOOD, n), tint, 0.08);
};

const SKY_FRAG = `
precision highp float;
varying vec2 vUv;
uniform vec3 c0, c1, c2, sunCol; uniform vec2 sun; uniform float aspect, night, starA, time, shift, sunA;
float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 5; i++) { s += a*vn(p); p = p*2.03 + 17.; a *= .5; } return s; }
void main(){
  float y = vUv.y;                       // 0 아래, 1 위
  float hz = .36;                        // 지평선 높이
  float u = clamp((y - hz) / (1. - hz), 0., 1.);
  vec3 col = u < .42 ? mix(c2, c1, smoothstep(0., 1., u/.42)) : mix(c1, c0, smoothstep(0., 1., (u-.42)/.58));
  vec2 p = vec2(vUv.x*aspect, y);
  // 별
  vec2 g = p*42.; vec2 id = floor(g); float r = h2(id);
  if (r > .8) { vec2 o = vec2(h2(id+3.), h2(id+9.))*.7+.15; float d = length(fract(g)-o); float tw = .6+.4*sin(time*2.+r*90.); col += starA*tw*smoothstep(.09*(r-.72)*3., 0., d)*smoothstep(.1,.5,u)*vec3(.95,.97,1.1); }
  // 오로라
  if (night > .01) { float w = fbm(vec2(p.x*1.6 + time*.03, time*.05)); float b = u - .34 - w*.42; float curtain = smoothstep(0., .05, b)*exp(-max(b,0.)*6.5)*(.55+.45*vn(vec2(p.x*22.+w*9., time*.4))); col += night*curtain*mix(vec3(.1,.75,.5), vec3(.45,.3,.95), clamp(b*4.,0.,1.))*.62; }
  // 해·달
  float d = distance(p, vec2(sun.x*aspect, sun.y));
  col += sunA*sunCol*(.5*exp(-d*4.6) + .32*exp(-d*13.));
  col = mix(col, vec3(1.,.97,.88), sunA*smoothstep(.044,.040,d));
  if (night > .01) { vec2 m = vec2(.2*aspect, .82); float dm = distance(p, m); float moon = smoothstep(.041,.038,dm)*smoothstep(.035,.039,distance(p, m+vec2(.019,.011))); col += night*(vec3(1.,.97,.86)*moon + vec3(.3,.36,.6)*exp(-dm*9.)*.5); }
  // 구름: 햇빛 쪽이 밝고 아래가 그늘집니다
  float band = smoothstep(.1,.32,u)*(1.-smoothstep(.62,.95,u));
  vec2 q = vec2(p.x*1.15 + shift + time*.004, y*3.4);
  float n = fbm(q + fbm(q*1.7)*.45), n2 = fbm(q + vec2(.05,.11) + fbm((q+vec2(.05,.11))*1.7)*.45);
  float dens = smoothstep(.53,.78,n)*band;
  vec3 lit = mix(mix(c1, c2, .7), vec3(1.), .42*(1.-night)), sh = mix(c1, c0, .45);
  vec3 cl = mix(sh, lit, clamp(.5 + (n-n2)*7. , 0., 1.)) + sunA*sunCol*.35*exp(-d*3.5);
  col = mix(col, cl, dens*mix(.8,.32,night));
  col += (h2(gl_FragCoord.xy) - .5)/160.; // 띠 없애기
  gl_FragColor = vec4(col, 1.);
}`;

export function createScene(canvas) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch (e) {
    const plain = canvas.cloneNode(false); // 한 번 WebGL 을 시도한 캔버스는 2D 로 못 씁니다
    canvas.replaceWith(plain);
    return createFlat(plain);
  }
  const over = document.createElement('canvas');
  over.id = 'bgOver';
  canvas.after(over);
  const g = over.getContext('2d');
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xffffff, 34, 175);
  const camera = new THREE.PerspectiveCamera(36, 1, 1, 400);
  const sunLight = new THREE.DirectionalLight(0xffffff, 3), hemi = new THREE.HemisphereLight(0xffffff, 0x223344, 1.5), glow = new THREE.PointLight(0xffffff, 0, 22, 1.4);
  scene.add(sunLight, sunLight.target, hemi, glow);
  let W = 1600, H = 900, dpr = 1, day = 0, dayTarget = 0, cam = 0, count = 0, secret = false, tour = false, tourT = 0;
  const peaks = [], sparks = [];

  // ---------- 하늘 ----------
  const U = { c0: { value: new THREE.Vector3() }, c1: { value: new THREE.Vector3() }, c2: { value: new THREE.Vector3() }, sunCol: { value: new THREE.Vector3() }, sun: { value: new THREE.Vector2() }, aspect: { value: 1.7 }, night: { value: 0 }, starA: { value: 0 }, sunA: { value: 1 }, time: { value: 0 }, shift: { value: 0 } };
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: U, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 1., 1.); }', fragmentShader: SKY_FRAG, depthWrite: false, depthTest: false, fog: false }));
  sky.frustumCulled = false; sky.renderOrder = -10;
  scene.add(sky);

  const land = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  // ---------- 멀리 있는 산줄기(가로로 되풀이) ----------
  const PERIOD = 240;
  const layers = [];
  function strip({ z, depth, h, step, seed, snow, base = -1, tint }) {
    const nx = Math.round((PERIOD * 2) / step), nz = 9, cells = PERIOD / step;
    const pos = [], idx = [];
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      const v = j / nz, k = i % cells, prof = Math.pow(Math.sin(Math.PI * clamp(v, 0.001, 0.999)), 0.9);
      const wide = ridged((k / cells) * 16, seed + v * 0.7, 16), fine = noise((k / cells) * 80, seed + v * 6, 80);
      pos.push(i * step - PERIOD + (j % 2) * step * 0.5, base + h * prof * (0.25 + 0.75 * Math.pow(wide, 1.6)) + (fine - 0.5) * h * 0.22 * prof, (0.5 - v) * -depth);
    }
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
    const mesh = new THREE.Mesh(facets(pos, idx, (y, up, x, zz) => { const n = noise(x * 0.3, zz * 0.3 + seed); return y > h * (snow + (n - 0.5) * 0.24) ? SNOW : mix(y > h * (snow > 0.9 ? 0.72 : 0.3) ? ROCK2 : WOOD, tint, 0.35 + n * 0.25); }), land.clone());
    mesh.material.side = THREE.DoubleSide;
    mesh.position.z = z;
    scene.add(mesh);
    layers.push(mesh);
  }
  strip({ z: -118, depth: 34, h: 31, step: 4, seed: 3, snow: 0.5, tint: hex('#7d7fb0') });
  strip({ z: -68, depth: 26, h: 17.5, step: 3, seed: 11, snow: 0.6, tint: hex('#5f6d96') });
  strip({ z: -30, depth: 20, h: 9.5, step: 2, seed: 19, snow: 0.95, tint: hex('#4b8478') });

  // ---------- 바닥·앞쪽 언덕 ----------
  {
    const pos = [], idx = [], nx = 120, nz = 14, w = PERIOD * 2;
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      const x = (i / nx) * w - PERIOD, k = i % (nx / 2), v = j / nz, z = lerp(-26, 34, v);
      pos.push(x, -0.9 + noise((k / (nx / 2)) * 30, v * 7, 30) * 1.3 - Math.max(0, v - 0.55) * 1.5, z);
    }
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
    const m = new THREE.Mesh(facets(pos, idx, (y, up, x, z) => mix(GRASS, WOOD, 0.35 + noise(x * 0.2, z * 0.4) * 0.65)), land);
    scene.add(m); layers.push(m);
  }
  // 소나무: 세 단 원뿔 + 줄기. 한 덩어리로 합쳐 여러 그루를 한 번에 그립니다
  const pineGeo = (() => {
    const parts = [], add = (geo, y, c, snowy) => {
      const e = geo.toNonIndexed(), p = e.attributes.position, col = new Float32Array(p.count * 3), t = new THREE.Color();
      for (let i = 0; i < p.count; i += 3) { const top = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3; srgb(t, mix(c, SNOW, snowy && i % 9 === 0 && top > -0.2 ? 0.55 : hash(i, y) * 0.12)); for (let k = 0; k < 3; k++) t.toArray(col, (i + k) * 3); }
      e.translate(0, y, 0); e.setAttribute('color', new THREE.BufferAttribute(col, 3)); parts.push(e);
    };
    add(new THREE.CylinderGeometry(0.06, 0.09, 0.4, 5), 0.15, hex('#5a4038'));
    add(new THREE.ConeGeometry(0.44, 0.75, 7), 0.62, hex('#1f5145'));
    add(new THREE.ConeGeometry(0.34, 0.62, 7), 0.98, hex('#27614e'), true);
    add(new THREE.ConeGeometry(0.22, 0.52, 7), 1.32, hex('#2f7159'), true);
    const n = parts.reduce((s, e) => s + e.attributes.position.count, 0), out = new THREE.BufferGeometry();
    for (const k of ['position', 'color']) { const a = new Float32Array(n * 3); let o = 0; for (const e of parts) { a.set(e.attributes[k].array, o); o += e.attributes[k].array.length; } out.setAttribute(k, new THREE.BufferAttribute(a, 3)); }
    out.computeVertexNormals();
    return out;
  })();
  const treeMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), K = new THREE.Vector3();
  const forest = (list) => { const m = new THREE.InstancedMesh(pineGeo, treeMat, list.length); list.forEach(([x, y, z, s, a], i) => m.setMatrixAt(i, M.compose(P.set(x, y, z), Q.setFromAxisAngle(UP, a), K.set(s, s * (0.9 + (a % 1) * 0.4), s)))); m.frustumCulled = false; return m; };
  {
    const r = seeded(77), one = [];
    for (let i = 0; i < 230; i++) { const v = Math.pow(r(), 0.8); one.push([r() * PERIOD, -0.7 - v * 0.4, 9 + v * 13, 0.8 + r() * 1.1, r() * 6]); }
    for (let i = 0; i < 26; i++) one.push([r() * PERIOD, -1.5, 23.5 + r() * 2, 1.5 + r() * 1.1, r() * 6]); // 화면 맨 앞의 큰 나무
    for (let i = 0; i < 190; i++) one.push([r() * PERIOD, -0.4, -11 - r() * 14, 0.9 + r() * 1.2, r() * 6]); // 산 뒤쪽 숲
    const m = forest([...one, ...one.map((t) => [t[0] - PERIOD, ...t.slice(1)])]);
    scene.add(m); layers.push(m);
  }
  // ---------- 안개와 낮은 구름 ----------
  const puff = (() => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 128;
    const x = c.getContext('2d'), r = seeded(5);
    for (let i = 0; i < 46; i++) { const px = 128 + (r() - 0.5) * 150, py = 70 + (r() - 0.5) * 34 - Math.cos((px - 128) / 50) * 8, s = 14 + r() * 26, gr = x.createRadialGradient(px, py, 0, px, py, s); gr.addColorStop(0, 'rgba(255,255,255,.17)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 256, 128); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const veil = (() => {
    const c = document.createElement('canvas'); c.width = 4; c.height = 128; const x = c.getContext('2d'), gr = x.createLinearGradient(0, 0, 0, 128);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.55, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,.95)'); x.fillStyle = gr; x.fillRect(0, 0, 4, 128); return new THREE.CanvasTexture(c);
  })();
  const mists = [[-24, 6.5, 0.42], [-48, 15, 0.62], [-94, 26, 0.7]].map(([z, h, o]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(420, h), new THREE.MeshBasicMaterial({ map: veil, transparent: true, opacity: o, depthWrite: false, fog: false }));
    m.position.set(0, h / 2 - 1, z); scene.add(m); return m;
  });
  const clouds = Array.from({ length: 9 }, (_, i) => {
    const r = seeded(300 + i * 17), s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff, transparent: true, depthWrite: false, fog: false, opacity: 0.75 }));
    const z = -20 - r() * 70; s.userData = { x: r() * 200, v: 0.25 + r() * 0.5 }; s.position.set(0, 5 + r() * 9 - z * 0.1, z); const k = 14 + r() * 16; s.scale.set(k, k * 0.42, 1); scene.add(s); return s;
  });

  // ---------- 봉우리 ----------
  function addPeak({ motion, path, name, color, bare }) {
    const i = count++, r = seeded(977 + i * 131), prev = peaks.length ? peaks[peaks.length - 1].hr : 0.35;
    const hr = clamp(prev + (r() - 0.42) * 0.8, 0.02, 1), h = 7.4 + hr * 3.6;
    const p = { i, bare, motion, path: path && path.length > 3 && motion !== 'stab' && motion !== 'twist' ? path : null, name, color: color || '#ffffff', born: performance.now(), hr, h, x: i * GAP, z: (r() - 0.5) * 3 };
    const f = (p.f = shapeOf(977 + i * 131, h)), tint = hex(COLORS[motion] || '#ffffff');
    const pos = [0, h, 0], idx = [], rings = 24, seg = 46;
    for (let k = 1; k <= rings; k++) for (let s = 0; s < seg; s++) { const a = ((s + (k % 2) * 0.5) / seg) * Math.PI * 2, d = Math.pow(k / rings, 1.15) * RADIUS * 1.25, x = Math.cos(a) * d, z = Math.sin(a) * d; pos.push(x, f(x, z), z); }
    for (let s = 0; s < seg; s++) idx.push(0, 1 + ((s + 1) % seg), 1 + s);
    for (let k = 1; k < rings; k++) for (let s = 0; s < seg; s++) {
      const a = 1 + (k - 1) * seg + s, b = 1 + (k - 1) * seg + ((s + 1) % seg), odd = k % 2;
      const c = 1 + k * seg + s, d = 1 + k * seg + ((s + 1) % seg);
      if (odd) idx.push(a, b, d, a, d, c); else idx.push(a, b, c, b, d, c);
    }
    const mesh = new THREE.Mesh(facets(pos, idx, (y, up, x, z) => ground(y, up, x + i * 31, z, h, tint)), land);
    const trees = [];
    for (let k = 0; k < 400 && trees.length < 74; k++) {
      const a = r() * Math.PI * 2, d = RADIUS * (0.42 + 0.6 * r()), x = Math.cos(a) * d, z = Math.sin(a) * d, y = f(x, z);
      if (z < -3 || y > h * 0.36 || y < -0.4) continue;
      trees.push([x, y - 0.12, z, 0.55 + r() * 0.6, r() * 6]);
    }
    p.group = new THREE.Group();
    p.group.add(mesh, (p.trees = forest(trees)));
    p.group.position.set(p.x, 0, p.z);
    p.group.scale.y = 0.001;
    scene.add(p.group);
    peaks.push(p);
    // 지나온 길(비탈 앞쪽을 따라): 앞 봉우리에서 골짜기를 거쳐 새 봉우리로
    const a = peaks[peaks.length - 2] || null, ax = a ? a.x : p.x - GAP, az = a ? a.z : p.z + 2;
    p.way = Array.from({ length: 33 }, (_, k) => {
      const u = k / 32, x = lerp(ax, p.x, u), z = lerp(az, p.z, u) + Math.sin(Math.PI * u) * 3.6 + Math.sin(u * Math.PI * 5) * 0.55 * Math.sin(Math.PI * u);
      return [x, Math.max(a ? a.f(x - a.x, z - a.z) : -0.5, f(x - p.x, z - p.z), -0.4) + 0.22, z];
    });
    for (let k = 0; k < 34; k++) sparks.push({ peak: p, a: r() * 6.28, v: 60 + r() * 210, s: 2 + r() * 4, t0: performance.now() + 420 });
    if (!bare) { glow.color.set(p.color); glow.position.set(p.x, h + 2.2, p.z + 4); glow.userData.t = performance.now(); }
    while (peaks.length > 18) drop(peaks.shift());
  }
  function drop(p) { scene.remove(p.group); p.group.children[0].geometry.dispose(); p.trees.dispose(); }
  const reset = () => { peaks.splice(0).forEach(drop); sparks.length = 0; count = 0; cam = -GAP * 2; day = dayTarget = 0; tour = false; };
  const setDay = (u) => { dayTarget = clamp(u, 0, 1); };
  const setSecret = (on) => { secret = on; };
  let clear = 0; // 이 폭(px) 안쪽은 참가자 목록 자리라 깃발·별자리를 흐리게 합니다
  const setClear = (px) => { clear = px; };
  const setTour = (on) => { tour = on; tourT = 0; };

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    W = window.innerWidth; H = window.innerHeight;
    renderer.setPixelRatio(dpr);
    renderer.setSize(W, H, false);
    over.width = Math.round(W * dpr); over.height = Math.round(H * dpr);
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    U.aspect.value = W / H;
  }
  resize();
  window.addEventListener('resize', resize);

  // ---------- 화면 좌표 ----------
  const V = new THREE.Vector3();
  const project = (x, y, z) => { V.set(x, y, z).project(camera); return [(V.x * 0.5 + 0.5) * W, (0.5 - V.y * 0.5) * H]; };
  const rise = (p, now) => back(clamp((now - p.born) / 850, 0, 1));
  const topOf = (p, now) => { const [x, y] = project(p.x, p.h * rise(p, now), p.z); return { x, y }; };

  function glowDot(x, y, r, color) {
    const gr = g.createRadialGradient(x, y, 0, x, y, r * 3);
    gr.addColorStop(0, '#fff'); gr.addColorStop(0.25, color); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r * 3, 0, 7); g.fill();
  }
  function trail(now) {
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const p of peaks) {
      const u = ease(clamp((now - p.born - 300) / 800, 0, 1));
      if (u <= 0) continue;
      const pts = p.way.slice(0, Math.max(2, Math.ceil(33 * u))).map(([x, y, z]) => project(x, y, z));
      if (pts[pts.length - 1][0] < -80 || pts[0][0] > W + 80) continue;
      const line = () => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
      g.globalCompositeOperation = 'lighter';
      g.strokeStyle = p.color; g.globalAlpha = 0.16; g.lineWidth = H * 0.017; line();
      g.globalAlpha = 0.3; g.lineWidth = H * 0.008; line();
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 0.95; g.strokeStyle = '#fffdf2'; g.lineWidth = H * 0.0032; line();
      g.globalAlpha = 1;
      const run = u < 1 ? pts[pts.length - 1] : pts[Math.floor(((now / 1700 + p.i * 0.31) % 1) * (pts.length - 1))];
      glowDot(run[0], run[1], u < 1 ? H * 0.012 : H * 0.005, p.color);
    }
  }
  // 봉우리 위의 별자리와 깃발
  function marker(p, now) {
    if (p.bare) return;
    const t = topOf(p, now), age = now - p.born;
    if (t.x < -140 || t.x > W + 140 || age < 480) return;
    const fade = clear && !tour ? smooth((t.x - clear - H * 0.02) / (H * 0.07)) : 1;
    if (fade <= 0) return;
    const s = H * 0.05, flagH = H * 0.052, grow = ease(clamp((age - 480) / 420, 0, 1));
    const px = Math.max(3, H * 0.004);
    g.globalAlpha = fade;
    g.strokeStyle = '#3a2c2c'; g.lineWidth = px + 2; g.lineCap = 'round';
    g.beginPath(); g.moveTo(t.x, t.y + 3); g.lineTo(t.x, t.y - flagH * grow); g.stroke();
    g.strokeStyle = '#f6e9cb'; g.lineWidth = px; g.stroke();
    g.font = `900 ${Math.round(H * 0.02)}px "Pretendard Variable", sans-serif`;
    const name = p.name || '', label = name.length > 8 ? name.slice(0, 7) + '…' : name;
    const w = (g.measureText(label).width + H * 0.03) * grow, fh = H * 0.033, fy = t.y - flagH * grow;
    // 펄럭이는 깃발
    const wave = (u) => Math.sin(now / 210 + p.i - u * 5) * H * 0.0032 * u;
    g.beginPath(); g.moveTo(t.x, fy);
    for (let k = 1; k <= 8; k++) g.lineTo(t.x + (w * k) / 8, fy + wave(k / 8));
    g.lineTo(t.x + w - fh * 0.3, fy + fh / 2 + wave(0.9)); g.lineTo(t.x + w, fy + fh + wave(1));
    for (let k = 7; k >= 0; k--) g.lineTo(t.x + (w * k) / 8, fy + fh + wave(k / 8));
    g.closePath();
    const fl = g.createLinearGradient(t.x, 0, t.x + w, 0); fl.addColorStop(0, p.color); fl.addColorStop(0.5, p.color); fl.addColorStop(1, css(mix(hexAny(p.color), [0, 0, 0], 0.18)));
    g.fillStyle = fl; g.fill();
    g.strokeStyle = 'rgba(10,12,34,.45)'; g.lineWidth = 1.5; g.stroke();
    if (grow > 0.85) { g.fillStyle = '#10142a'; g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillText(label, t.x + H * 0.009, fy + fh / 2 + wave(0.4) + 1); }
    const seen = (secret ? 1 - clamp((age - 1800) / 700, 0, 1) : 1) * fade;
    if (seen <= 0) return;
    // 별자리: 실제 궤적이 있으면 그 모양, 없으면 본보기
    const cy = t.y - flagH - s * 1.35;
    let lines = strokes(p.motion);
    if (p.path) { const m = Math.max(1e-6, ...p.path.map(([x, y]) => Math.max(Math.abs(x), Math.abs(y)))); lines = [p.path.map(([x, y]) => [x / m, y / m])]; }
    const u = clamp((age - 300) / 900, 0, 1), color = COLORS[p.motion] || '#fff';
    g.save();
    g.globalAlpha = seen * 0.5;
    const halo = g.createRadialGradient(t.x, cy, 0, t.x, cy, s * 1.7); halo.addColorStop(0, 'rgba(8,10,40,.75)'); halo.addColorStop(1, 'rgba(8,10,40,0)');
    g.fillStyle = halo; g.fillRect(t.x - s * 2, cy - s * 2, s * 4, s * 4);
    g.globalAlpha = seen; g.lineJoin = 'round'; g.lineCap = 'round';
    for (const line of lines) {
      const n = Math.max(1, Math.floor((line.length - 1) * u)), at = (k) => [t.x + line[k][0] * s, cy + line[k][1] * s];
      g.beginPath(); for (let k = 0; k <= n; k++) g[k ? 'lineTo' : 'moveTo'](...at(k));
      g.strokeStyle = color; g.shadowColor = color; g.shadowBlur = 16; g.lineWidth = H * 0.0042; g.stroke(); g.shadowBlur = 0;
      const every = Math.max(1, Math.round(line.length / 7));
      for (let k = 0; k <= n; k += every) { const [x, y] = at(k), r = H * 0.0045 * (1 + 0.4 * Math.sin(now / 280 + k * 1.7 + p.i)); star(x, y, r); }
    }
    g.restore();
  }
  function star(x, y, r) { g.fillStyle = '#fff'; g.beginPath(); for (let k = 0; k < 8; k++) { const a = (k * Math.PI) / 4, q = k % 2 ? r * 0.45 : r * 1.5; g[k ? 'lineTo' : 'moveTo'](x + Math.cos(a) * q, y + Math.sin(a) * q); } g.fill(); }
  const tmpCol = new THREE.Color();
  const hexAny = (c) => { tmpCol.set(c); const o = tmpCol.getRGB({}, THREE.SRGBColorSpace); return [o.r, o.g, o.b]; };

  function light() {
    const s = clamp(day, 0, 1) * (TIMES.length - 1), i = Math.min(TIMES.length - 2, Math.floor(s)), u = s - i, A = TIMES[i], B = TIMES[i + 1];
    const c = [0, 1, 2, 3, 4].map((k) => mix(A[k], B[k], u)), power = lerp(A[5], B[5], u);
    const night = smooth((day - 0.72) / 0.23), dawn = clamp(1 - day / 0.2, 0, 1), su = clamp(day / 0.82, 0, 1);
    U.c0.value.fromArray(c[0]); U.c1.value.fromArray(c[1]); U.c2.value.fromArray(c[2]); U.sunCol.value.fromArray(c[3]);
    U.sun.value.set(0.13 + 0.76 * su, 0.4 + 0.44 * Math.sin(Math.PI * (0.06 + 0.86 * su)));
    U.night.value = night; U.starA.value = Math.max(night, dawn * 0.5); U.sunA.value = 1 - smooth((day - 0.7) / 0.14);
    srgb(scene.fog.color, mix(c[2], c[1], 0.32));
    srgb(sunLight.color, c[3]); sunLight.intensity = power;
    srgb(hemi.color, mix(c[4], [1, 1, 1], 0.25)); srgb(hemi.groundColor, mix(c[4], [0.05, 0.08, 0.14], 0.6)); hemi.intensity = 1.5;
    for (const [k, m] of mists.entries()) srgb(m.material.color, mix(c[2], c[1], 0.2 + k * 0.12));
    for (const m of clouds) srgb(m.material.color, mix(c[2], [1, 1, 1], 0.3 * (1 - night)));
    return su;
  }

  function draw(dt) {
    const now = performance.now();
    day += (dayTarget - day) * Math.min(1, dt * 0.8);
    const su = light();
    const half = Math.tan((camera.fov * Math.PI) / 360) * 37 * camera.aspect;
    const last = peaks.length ? peaks[peaks.length - 1].x : 0;
    let target = last - half * 0.34;
    if (tour && peaks.length > 3) { tourT += dt; const a = peaks[0].x + half * 0.5, b = last - half * 0.3; if (b > a) target = lerp(b, a, 0.5 - 0.5 * Math.cos(tourT * 0.16)); } // 끝난 뒤: 넘어온 산을 천천히 돌아봅니다
    cam += (target - cam) * Math.min(1, dt * (tour ? 1.1 : 2.1));
    camera.position.set(cam + Math.sin(now / 5200) * 0.35, 7.6 + Math.sin(now / 4100) * 0.12, 36);
    camera.lookAt(cam, 9.6, 0);
    camera.updateMatrixWorld();
    sunLight.position.set(cam - 40 + 80 * su, 16 + 26 * Math.sin(Math.PI * (0.1 + 0.8 * su)), 26);
    sunLight.target.position.set(cam, 3, 0);
    U.time.value = now / 1000; U.shift.value = cam * 0.004;
    for (const m of layers) m.position.x = Math.round(cam / PERIOD) * PERIOD;
    for (const m of mists) m.position.x = cam;
    for (const s of clouds) s.position.x = cam - 100 + ((((s.userData.x + (now / 1000) * s.userData.v - cam) % 200) + 200) % 200);
    for (const p of peaks) { const r = rise(p, now); p.group.scale.y = Math.max(0.001, r); p.group.position.y = (1 - Math.min(1, r)) * -0.6; }
    glow.intensity = glow.userData.t ? 260 * Math.pow(clamp(1 - (now - glow.userData.t - 300) / 2600, 0, 1), 1.5) * smooth((now - glow.userData.t) / 300) : 0;
    renderer.render(scene, camera);

    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    trail(now);
    for (const p of peaks) marker(p, now);
    g.globalAlpha = 1;
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i], age = (now - s.t0) / 1000;
      if (age > 1.2) { sparks.splice(i, 1); continue; }
      if (age < 0) continue;
      const t = topOf(s.peak, now);
      g.globalAlpha = 1 - age / 1.2;
      g.fillStyle = s.s > 4 ? '#ffffff' : s.peak.color;
      star(t.x + Math.cos(s.a) * s.v * ease(age / 1.2), t.y - 12 + Math.sin(s.a) * s.v * ease(age / 1.2) + 130 * age * age, s.s * 0.8);
      g.globalAlpha = 1;
    }
  }
  return { draw, addPeak, reset, setDay, setSecret, setTour, setClear, resize, get count() { return count; }, three: { scene, camera, renderer } };
}
