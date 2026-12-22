// 코스 배경: 하늘, 호수(직접 만든 물 셰이더), 시골 승마길, 결승 경기장.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeCrowd, rng } from '/common/human.js';
import { centerZ, heading, place, S_SWIM_END, S_HORSE_END, COURSE } from './course.js';
import { FENCES } from './sim.mjs';

export const SUN = new THREE.Vector3(-0.35, 0.56, 0.75).normalize();
export const TRACK_HALF = 12;
const clamp = THREE.MathUtils.clamp;
const sm = THREE.MathUtils.smoothstep;

function canvasTex(w, h, draw, { repeat = false, srgb = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

const SKY_GLSL = `
float hs(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
float ns(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(hs(i),hs(i+vec2(1,0)),f.x), mix(hs(i+vec2(0,1)),hs(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float a=0.5, s=0.0; for(int i=0;i<5;i++){ s+=a*ns(p); p*=2.07; a*=0.5; } return s; }
vec3 skyColor(vec3 d, vec3 sun, float t){
  float h = max(d.y, 0.0);
  vec3 col = mix(vec3(0.78,0.85,0.90), vec3(0.36,0.57,0.85), pow(h, 0.45));
  col = mix(col, vec3(0.19,0.36,0.70), smoothstep(0.25, 0.9, h));
  vec2 p = d.xz / (h + 0.14);
  float c = smoothstep(0.52, 0.86, fbm(p * 1.15 + vec2(t * 0.006, 0.0)));
  col = mix(col, vec3(1.0, 0.97, 0.93), c * smoothstep(0.015, 0.14, h) * 0.85);
  float sd = max(dot(d, sun), 0.0);
  col += vec3(1.0, 0.82, 0.55) * (pow(sd, 700.0) * 3.0 + pow(sd, 14.0) * 0.16);
  return col;
}`;

function makeSky() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uSun: { value: SUN }, uTime: { value: 0 } },
    vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }',
    fragmentShader: `varying vec3 vD; uniform vec3 uSun; uniform float uTime; ${SKY_GLSL}
      void main(){ gl_FragColor = vec4(skyColor(normalize(vD), uSun, uTime), 1.0); #include <colorspace_fragment> }`
  });
  mat.fragmentShader = mat.fragmentShader.replace('#include <colorspace_fragment> }', '\n#include <colorspace_fragment>\n}');
  const m = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 18), mat);
  m.frustumCulled = false;
  m.renderOrder = -10;
  return m;
}

// ---------- 호수 물 ----------
function waterNormalTex() {
  const N = 256;
  const waves = [];
  const r = rng(5);
  for (let i = 0; i < 26; i++) {
    const kx = Math.round((r() - 0.5) * 14), ky = Math.round((r() - 0.5) * 14);
    if (!kx && !ky) continue;
    waves.push([kx, ky, r() * 6.283, 1 / (1 + Math.hypot(kx, ky) * 0.55)]);
  }
  return canvasTex(N, N, (g) => {
    const img = g.createImageData(N, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let dx = 0, dy = 0;
      for (const [kx, ky, p, a] of waves) {
        const c = Math.cos(6.283 * (kx * x + ky * y) / N + p) * a * 0.16;
        dx += c * kx * 0.35; dy += c * ky * 0.35;
      }
      const n = new THREE.Vector3(-dx, -dy, 1).normalize();
      const i = (y * N + x) * 4;
      img.data[i] = (n.x * 0.5 + 0.5) * 255; img.data[i + 1] = (n.y * 0.5 + 0.5) * 255; img.data[i + 2] = (n.z * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }, { repeat: true, srgb: false });
}
function makeWater() {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uSun: { value: SUN }, uTime: { value: 0 }, uN: { value: waterNormalTex() } },
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `varying vec3 vW; uniform vec3 uSun; uniform float uTime; uniform sampler2D uN; ${SKY_GLSL}
void main(){
  vec2 p = vW.xz;
  vec3 a = texture2D(uN, p / 9.0 + vec2(uTime * 0.021, uTime * 0.013)).xyz * 2.0 - 1.0;
  vec3 b = texture2D(uN, p / 3.7 + vec2(-uTime * 0.034, uTime * 0.027)).xyz * 2.0 - 1.0;
  vec3 c = texture2D(uN, p / 27.0 + vec2(uTime * 0.008, -uTime * 0.006)).xyz * 2.0 - 1.0;
  float far = smoothstep(20.0, 140.0, length(vW - cameraPosition));
  vec2 s = (a.xy * 0.55 + b.xy * 0.42 + c.xy * 0.22) * (1.0 - far * 0.7);
  vec3 n = normalize(vec3(s.x * 0.55, 1.0, s.y * 0.55));
  vec3 v = normalize(cameraPosition - vW);
  float fres = 0.03 + 0.97 * pow(1.0 - max(dot(n, v), 0.0), 4.6);
  vec3 rd = reflect(-v, n); rd.y = abs(rd.y);
  vec3 refl = skyColor(rd, uSun, uTime);
  // 건너편 숲 그림자가 수평선 가까이에 비침
  float tree = 0.075 + 0.05 * ns(vec2(atan(rd.z, rd.x) * 38.0, 1.0));
  refl = mix(refl, vec3(0.17,0.25,0.24), (1.0 - smoothstep(tree * 0.3, tree * 2.6, rd.y)) * 0.75);
  vec3 deep = mix(vec3(0.010,0.10,0.135), vec3(0.016,0.16,0.18), 0.5 + 0.5 * c.x);
  vec3 col = mix(deep, refl, clamp(fres * 1.15 + 0.06, 0.0, 1.0));
  col += vec3(1.0,0.85,0.6) * pow(max(dot(rd, uSun), 0.0), 180.0) * 1.6;
  float shore = smoothstep(${(S_SWIM_END - 6).toFixed(1)}, ${(S_SWIM_END + 1).toFixed(1)}, vW.x);
  col = mix(col, vec3(0.25,0.33,0.25), shore * 0.6);
  float alpha = clamp(0.8 + fres * 0.4 - shore * 0.35, 0.0, 1.0);
  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
}`
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(190, 130), mat);
  m.rotation.x = -Math.PI / 2;
  m.position.set(S_SWIM_END + 6 - 95, 0, 0);
  m.renderOrder = 4;
  return m;
}

// ---------- 땅 ----------
function hillNoise(x, z) {
  return Math.sin(x * 0.043 + 1.7) * Math.sin(z * 0.051 - 0.4) + 0.5 * Math.sin(x * 0.11 - z * 0.07) + 0.35 * Math.sin(z * 0.13 + x * 0.031);
}
const inLake = (x, z) => sm(S_SWIM_END + 3.5 - x, 0, 9) * (1 - sm(Math.abs(z), 38, 54)) * sm(x + 62, 0, 12);
export function groundY(x, z) {
  const d = Math.abs(z - centerZ(x));
  const hills = Math.max(0, hillNoise(x, z) + 0.45) * 3.2 * sm(d, TRACK_HALF + 8, TRACK_HALF + 40);
  const lake = inLake(x, z);
  return hills * (1 - lake) - 3.0 * lake;
}
function makeGround(loader) {
  const x0 = -130, x1 = COURSE + 180, z0 = -150, z1 = 150;
  const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, Math.round((x1 - x0) / 2.6), Math.round((z1 - z0) / 2.6));
  g.rotateX(-Math.PI / 2);
  g.translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  const grass = new THREE.Color('#dfe8c8'), wheat = new THREE.Color('#ffe3a0'), sand = new THREE.Color('#e9d2a4'), bed = new THREE.Color('#3b3a28'), lush = new THREE.Color('#b6d79a');
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    const y = groundY(x, z) - 0.02;
    p.setY(i, y);
    c.copy(grass).lerp(lush, clamp(0.5 + 0.6 * Math.sin(x * 0.07) * Math.cos(z * 0.09), 0, 1));
    const field = x > S_SWIM_END + 30 && x < S_HORSE_END - 30 && Math.abs(z - centerZ(x)) > 24 && Math.sin(x * 0.045) * Math.sin(z * 0.058) > 0.35;
    if (field) c.copy(wheat);
    const beach = sm(x, S_SWIM_END - 14, S_SWIM_END - 2) * (1 - sm(x, S_SWIM_END + 7, S_SWIM_END + 12)) * (1 - sm(Math.abs(z), 30, 40));
    c.lerp(sand, beach);
    if (y < -0.4) c.lerp(bed, clamp(-y - 0.4, 0, 1));
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  const map = loader.load('/triathlon/assets/grass.jpg');
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set((x1 - x0) / 7, (z1 - z0) / 7);
  map.anisotropy = 8;
  const mat = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.95 });
  // 사진 잔디를 살짝 밝고 푸르게
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
  float lum = dot(diffuseColor.rgb, vec3(0.299,0.587,0.114));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.17,0.235,0.085) * (lum * 5.0), 0.6) * 1.3;`);
  };
  const m = new THREE.Mesh(g, mat);
  m.receiveShadow = true;
  return m;
}
function ribbon(s0, s1, half, y, mat, { uScale = 6, vScale = null, step = 2, lat0 = 0, flip = false } = {}) {
  const pos = [], uv = [], idx = [], nor = [];
  const n = Math.ceil((s1 - s0) / step);
  const v = new THREE.Vector3();
  for (let i = 0; i <= n; i++) {
    const s = s0 + ((s1 - s0) * i) / n;
    for (const [j, lat] of [[0, -half], [1, half]]) {
      place(s, lat0 + lat, v);
      pos.push(v.x, y, v.z);
      nor.push(0, 1, 0);
      uv.push(s / uScale, vScale ? (flip ? j : 1 - j) * vScale : lat / uScale);
    }
    if (i < n) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const m = new THREE.Mesh(g, mat);
  m.receiveShadow = true;
  return m;
}

// ---------- 나무 ----------
function leafTex() {
  return canvasTex(256, 256, (g) => {
    const r = rng(11);
    // 안쪽은 어둡게, 바깥·위쪽은 밝게 겹쳐 잎이 뭉친 느낌을 냅니다
    for (let i = 0; i < 1500; i++) {
      const k = i / 1500, a = r() * 6.283, d = Math.sqrt(r()) * (70 + 48 * k) * (0.86 + 0.14 * Math.sin(a * 5 + 1));
      const x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d;
      const l = 14 + 22 * k + r() * 10 + (128 - y) * 0.06;
      g.fillStyle = `hsl(${74 + r() * 30}, ${26 + r() * 18}%, ${l}%)`;
      g.beginPath();
      g.ellipse(x, y, 3.5 + r() * 4.5, 1.8 + r() * 2.2, r() * 6.283, 0, 6.283);
      g.fill();
    }
  });
}
// 울타리 밑에 까는 낮은 생울타리(가로로 긴 잎 뭉치)
function hedgeGeo() {
  const r = rng(47), cards = [];
  for (let x = -TRACK_HALF + 0.3; x <= TRACK_HALF - 0.3; x += 0.2) {
    const q = new THREE.PlaneGeometry(0.75, 0.62);
    q.rotateX((r() - 0.5) * 1.1); q.rotateY((r() - 0.5) * 2.2);
    q.translate(x + (r() - 0.5) * 0.2, 0.2 + r() * 0.14, (r() - 0.5) * 0.22);
    const n = q.attributes.normal;
    for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 0.8, -0.6);
    cards.push(q);
  }
  return mergeGeometries(cards);
}
function pineTex() {
  return canvasTex(256, 512, (g, w, h) => {
    const r = rng(17);
    g.fillStyle = '#3d2e22';
    g.fillRect(w / 2 - 5, 60, 10, h - 60);
    for (let i = 0; i < 5200; i++) {
      const k = r(), y = 14 + k * (h - 70);
      const tier = 0.72 + 0.28 * ((y / 34) % 1);
      const half = (6 + k * 108) * tier, x = w / 2 + (r() * 2 - 1) * half;
      const edge = Math.abs(x - w / 2) / half;
      g.strokeStyle = `hsl(${112 + r() * 34}, ${22 + r() * 14}%, ${14 + r() * 11 + edge * 11}%)`;
      g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.sign(x - w / 2) * (4 + r() * 8), y + 5 + r() * 8); g.stroke();
    }
  });
}
function instanced(geo, mat, list, tint, r, sx = 0.15) {
  const m = new THREE.InstancedMesh(geo, mat, list.length);
  const d = new THREE.Object3D(), col = new THREE.Color();
  list.forEach((t, i) => {
    d.position.set(t.x, t.y, t.z);
    d.rotation.set(0, t.ry, 0);
    d.scale.set(t.s * (1 + (t.w - 0.5) * 2 * sx), t.s, t.s * (1 + (0.5 - t.w) * sx));
    d.updateMatrix();
    m.setMatrixAt(i, d.matrix);
    if (tint) m.setColorAt(i, tint(col));
  });
  return m;
}
function makeTrees(all) {
  const r = rng(23);
  for (const t of all) { t.ry = r() * 6.283; t.w = r(); t.kind = t.far && r() < 0.55 ? 'pine' : r() < 0.5 ? 'a' : 'b'; }
  const root = new THREE.Group();
  const leaf = new THREE.MeshStandardMaterial({ map: leafTex(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.95, emissive: '#1a2410', emissiveIntensity: 0.5 });
  const bark = new THREE.MeshStandardMaterial({ color: '#4e4034', roughness: 1 });
  // 가지마다 잎 뭉치를 나눠 달아 둥근 사탕 모양을 피합니다
  const crownOf = (lobes) => {
    const cards = [], v = new THREE.Vector3(), mid = new THREE.Vector3(0, 3.4, 0);
    for (const [lx, ly, lz, rad, n] of lobes) for (let i = 0; i < n; i++) {
      const q = new THREE.PlaneGeometry(rad * 1.7, rad * 1.7);
      const th = r() * 6.283, u = r() * 2 - 1, k = rad * 0.55 * Math.cbrt(r());
      q.rotateX((r() - 0.5) * 1.5); q.rotateY(r() * 6.283);
      q.translate(lx + Math.sqrt(1 - u * u) * Math.cos(th) * k, ly + u * k * 0.8, lz + Math.sqrt(1 - u * u) * Math.sin(th) * k);
      const p = q.attributes.position, nn = q.attributes.normal;
      for (let j = 0; j < p.count; j++) {
        v.fromBufferAttribute(p, j).sub(new THREE.Vector3(lx, ly - 0.3, lz)).normalize().multiplyScalar(0.7).add(new THREE.Vector3(lx, ly, lz).sub(mid).multiplyScalar(0.3)).normalize();
        nn.setXYZ(j, v.x, v.y, v.z);
      }
      cards.push(q);
    }
    return mergeGeometries(cards);
  };
  const trunkOf = (h, lean) => {
    const parts = [];
    const t = new THREE.CylinderGeometry(0.1, 0.24, h, 7); t.translate(0, h / 2, 0); parts.push(t);
    for (const a of [0.4, 2.5, 4.4]) { const b = new THREE.CylinderGeometry(0.035, 0.09, 1.5, 5); b.translate(0, 0.75, 0); b.rotateZ(-0.75 * lean); b.rotateY(a); b.translate(0, h * 0.72, 0); parts.push(b); }
    return mergeGeometries(parts);
  };
  const kinds = {
    a: [crownOf([[0, 4.4, 0, 1.15, 9], [0.95, 3.5, 0.3, 0.95, 7], [-0.85, 3.7, -0.35, 1.0, 7], [0.1, 3.3, -0.95, 0.85, 6], [-0.15, 3.1, 0.95, 0.85, 6]]), trunkOf(3.4, 1)],
    b: [crownOf([[0, 5.3, 0, 0.9, 7], [0.4, 4.4, 0.25, 1.0, 8], [-0.45, 4.0, -0.2, 1.0, 8], [0.15, 3.1, 0.35, 1.05, 8]]), trunkOf(4, 0.6)]
  };
  for (const k of ['a', 'b']) {
    const list = all.filter((t) => t.kind === k);
    const cm = instanced(kinds[k][0], leaf, list, (c) => c.setHSL(0.12 + r() * 0.14, 0.12 + r() * 0.25, 0.7 + r() * 0.22), r);
    cm.castShadow = true;
    const tm = instanced(kinds[k][1], bark, list, null, r);
    tm.castShadow = true;
    root.add(cm, tm);
  }
  const pines = all.filter((t) => t.kind === 'pine');
  const cross = [0, 1, 2].map((i) => { const q = new THREE.PlaneGeometry(3.6, 7.4); q.translate(0, 3.6, 0); q.rotateY(i * 1.047); const n = q.attributes.normal; for (let j = 0; j < n.count; j++) n.setXYZ(j, 0.2, 0.85, 0.45); return q; });
  root.add(instanced(mergeGeometries(cross), new THREE.MeshStandardMaterial({ map: pineTex(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 1, emissive: '#0e1a12', emissiveIntensity: 0.6 }), pines, (c) => c.setHSL(0.3, 0.1, 0.75 + r() * 0.25), r));
  return root;
}

function textTex(text, { w = 1024, h = 160, bg = '#10202e', fg = '#ffffff', font = '400 118px Anton' } = {}) {
  return canvasTex(w, h, (g) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    g.fillStyle = fg;
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 6);
  });
}
const std = (color, roughness = 0.7, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, ...extra });
function box(w, h, d, mat, x, y, z, ry = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.rotation.y = ry;
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
// 코스 위 한 점에 진행 방향을 보는 묶음
function at(s, lat = 0) {
  const g = new THREE.Group();
  place(s, lat, g.position);
  g.rotation.y = Math.PI / 2 - heading(s); // 안에서 +Z 가 진행 방향, -X 가 오른쪽
  return g;
}

export function createWorld(scene) {
  const loader = new THREE.TextureLoader();
  const sky = makeSky();
  const water = makeWater();
  scene.add(sky, water, makeGround(loader));
  scene.fog = new THREE.Fog('#bfd2e0', 90, 330);
  scene.add(new THREE.HemisphereLight('#cfe4ff', '#6c6440', 1.15));
  const sun = new THREE.DirectionalLight('#ffe6bd', 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 10, far: 130 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);

  // 달리는 길
  const dirt = loader.load('/triathlon/assets/dirt.jpg');
  dirt.colorSpace = THREE.SRGBColorSpace;
  dirt.wrapS = dirt.wrapT = THREE.RepeatWrapping;
  dirt.anisotropy = 8;
  // 고른 모래흙 길: 흙 사진을 잘게 깔고, 써레 자국과 말발굽 자국을 얹습니다
  scene.add(ribbon(S_SWIM_END + 6, S_HORSE_END + 4, TRACK_HALF, 0.015, new THREE.MeshStandardMaterial({ map: dirt, color: '#ffe9cb', roughness: 0.97, emissive: '#6b5236', emissiveIntensity: 0.6 }), { uScale: 2.6 }));
  const rake = canvasTex(1024, 1024, (g, w, h) => {
    const r = rng(29);
    g.clearRect(0, 0, w, h);
    for (let y = 0; y < h; y += 5) {
      const a = 0.05 + r() * 0.1, k = Math.round(1 + r() * 2), ph = r() * 6.283;
      g.strokeStyle = (y / 5) % 2 ? `rgba(58,36,18,${a})` : `rgba(255,232,196,${a})`;
      g.lineWidth = 2 + r() * 1.5;
      g.beginPath();
      for (let x = 0; x <= w; x += 32) g.lineTo(x, y + Math.sin((x / w) * 6.283 * k + ph) * 1.6);
      g.stroke();
    }
    for (let i = 0; i < 240; i++) { // 말발굽
      const x = r() * w, y = r() * h, q = 6 + r() * 3;
      g.strokeStyle = `rgba(44,27,14,${0.16 + r() * 0.2})`;
      g.lineWidth = 4;
      g.beginPath(); g.arc(x, y, q, 0.9, 5.4); g.stroke();
    }
  }, { repeat: true });
  const rakeM = ribbon(S_SWIM_END + 8.5, S_HORSE_END, TRACK_HALF, 0.022, new THREE.MeshStandardMaterial({ map: rake, transparent: true, depthWrite: false, roughness: 1 }), { uScale: 12 });
  rakeM.renderOrder = 1;
  scene.add(rakeM);
  // 길 가장자리: 풀이 흙 위로 들쭉날쭉 올라옵니다
  const verge = canvasTex(1024, 128, (g, w, h) => {
    const r = rng(31);
    for (let i = 0; i < 5200; i++) {
      const x = r() * w, y = h * (0.12 + 0.88 * Math.pow(r(), 0.7)), len = 8 + r() * 16;
      g.strokeStyle = `hsl(${70 + r() * 26}, ${28 + r() * 16}%, ${17 + r() * 17}%)`;
      g.lineWidth = 2 + r() * 1.5;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 9, y - len); g.stroke();
    }
  });
  verge.wrapS = THREE.RepeatWrapping;
  for (const sd of [-1, 1]) {
    const e = ribbon(S_SWIM_END + 9, S_HORSE_END - 1, 0.9, 0.03, new THREE.MeshStandardMaterial({ map: verge, alphaTest: 0.35, roughness: 1 }), { uScale: 7, vScale: 1, lat0: sd * (TRACK_HALF + 0.25), flip: sd < 0 });
    scene.add(e);
  }
  const tartan = canvasTex(512, 1024, (g, w, h) => {
    g.fillStyle = '#b2462f';
    g.fillRect(0, 0, w, h);
    const r = rng(3);
    for (let i = 0; i < 14000; i++) { g.fillStyle = r() < 0.5 ? 'rgba(255,190,160,.2)' : 'rgba(70,20,10,.22)'; g.fillRect(r() * w, r() * h, 2, 2); }
    g.fillStyle = '#f3eee6';
    for (let i = 0; i <= 11; i++) g.fillRect(0, Math.min(h - 6, (i * h) / 11), w, 5);
  }, { repeat: true });
  scene.add(ribbon(S_HORSE_END + 4, COURSE + 45, TRACK_HALF, 0.02, new THREE.MeshStandardMaterial({ map: tartan, roughness: 0.85 }), { vScale: 1 }));
  // 갈아타는 곳 바닥
  const mat2 = std('#2f6f8f', 0.9);
  for (const s of [S_SWIM_END + 6, S_HORSE_END + 1]) scene.add(ribbon(s - 1.5, s + 2.5, TRACK_HALF, 0.03, mat2, { step: 1 }));

  // 흰 목장 울타리
  const rail = std('#efe9dc', 0.8);
  const posts = [], rails = [];
  const v = new THREE.Vector3(), d = new THREE.Object3D();
  for (let s = S_SWIM_END + 14; s < S_HORSE_END + 10; s += 3) for (const side of [-1, 1]) {
    place(s, side * (TRACK_HALF + 1), v);
    posts.push([v.x, v.z]);
    const n = new THREE.Vector3(); place(s + 3, side * (TRACK_HALF + 1), n);
    rails.push([v.x, v.z, n.x, n.z]);
  }
  const pm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.14, 1.15, 0.14), rail, posts.length);
  posts.forEach(([x, z], i) => { d.position.set(x, 0.55, z); d.rotation.set(0, 0, 0); d.scale.set(1, 1, 1); d.updateMatrix(); pm.setMatrixAt(i, d.matrix); });
  const rm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.1, 0.05), rail, rails.length * 2);
  rails.forEach(([x, z, x2, z2], i) => {
    for (let k = 0; k < 2; k++) {
      d.position.set((x + x2) / 2, 0.55 + k * 0.42, (z + z2) / 2);
      d.rotation.set(0, -Math.atan2(z2 - z, x2 - x), 0);
      d.scale.set(Math.hypot(x2 - x, z2 - z), 1, 1);
      d.updateMatrix();
      rm.setMatrixAt(i * 2 + k, d.matrix);
    }
  });
  pm.castShadow = rm.castShadow = true;
  scene.add(pm, rm);

  // 넘는 울타리(장애물)
  const red = std('#d63b32', 0.6), white = std('#f6f2ea', 0.6);
  const hedge = hedgeGeo(), brush = new THREE.MeshStandardMaterial({ map: leafTex(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 1, emissive: '#1a2410', emissiveIntensity: 0.5 });
  for (const f of FENCES) {
    const g = at(f);
    for (let i = 0; i < 16; i++) {
      const x = -TRACK_HALF + 0.75 + i * 1.5;
      g.add(box(1.5, 0.11, 0.11, i % 2 ? red : white, x, 0.92, 0), box(1.5, 0.11, 0.11, i % 2 ? white : red, x, 0.62, 0));
    }
    for (const z of [-0.28, 0.28]) { const b = new THREE.Mesh(hedge, brush); b.position.z = z; b.rotation.y = z > 0 ? Math.PI : 0; b.castShadow = true; g.add(b); }
    for (const x of [-TRACK_HALF, TRACK_HALF]) g.add(box(0.22, 1.5, 0.22, white, x, 0.75, 0), box(0.3, 0.12, 0.3, red, x, 1.55, 0));
    scene.add(g);
  }

  // 수영: 출발 부두, 부표 줄
  const wood = std('#8a6a45', 0.85);
  const planks = [std('#8a6a45', 0.85), std('#9a7a52', 0.85), std('#74573a', 0.85)];
  for (let z = -14, i = 0; z <= 14; z += 0.5, i++) scene.add(box(1.8, 0.12, 0.45, planks[(i * 7) % 3], -3.2, 0.24, z));
  for (const x of [-3.9, -2.5]) scene.add(box(0.16, 0.16, 29, wood, x, 0.12, 0));
  for (let z = -14; z <= 14; z += 4) for (const x of [-4.2, -2.2]) scene.add(box(0.22, 2.4, 0.22, wood, x, -0.9, z));
  const buoyGeo = new THREE.SphereGeometry(0.16, 10, 8);
  const buoys = new THREE.InstancedMesh(buoyGeo, std('#ffffff', 0.4), 3 * 50);
  const bc = new THREE.Color();
  let bi = 0;
  for (const z of [-13, 0, 13]) for (let i = 0; i < 50; i++) {
    d.position.set(i * 2, 0.06, z); d.rotation.set(0, 0, 0); d.scale.set(1, z === 0 ? 0.001 : 1, 1); if (z === 0) d.scale.setScalar(0.001); d.updateMatrix();
    buoys.setMatrixAt(bi, d.matrix);
    buoys.setColorAt(bi++, bc.set(i % 5 === 0 ? '#ff6a2b' : '#ffe14a'));
  }
  scene.add(buoys);
  const orange = std('#ff6a2b', 0.45);
  for (const s of [35, 68]) for (const z of [-16, 16]) {
    const b = new THREE.Mesh(new THREE.ConeGeometry(1, 2.4, 18), orange);
    b.position.set(s, 1.1, z); b.castShadow = true; scene.add(b);
  }

  // 갈아타는 곳 아치
  const arch = (s, label, color) => {
    const g = at(s);
    const m = std(color, 0.55);
    for (const x of [-TRACK_HALF - 0.6, TRACK_HALF + 0.6]) g.add(box(0.36, 9, 0.36, m, x, 4.5, 0));
    const sign = new THREE.Mesh(new THREE.BoxGeometry(TRACK_HALF * 2 + 1.9, 1.3, 0.4), [m, m, m, m, new THREE.MeshBasicMaterial({ map: textTex(label, { w: 2048, bg: color }) }), new THREE.MeshBasicMaterial({ map: textTex(label, { w: 2048, bg: color }) })]);
    sign.position.y = 9.2;
    g.add(sign);
    scene.add(g);
    return g;
  };
  arch(S_SWIM_END + 5, 'SWIM  ▸  RIDE', '#14506a');
  arch(S_HORSE_END + 1.5, 'RIDE  ▸  RUN', '#5a3418');
  const finishArch = arch(COURSE, 'FINISH', '#a3172a');
  // 결승선 바둑무늬
  const checker = canvasTex(256, 32, (g) => { for (let i = 0; i < 32; i++) for (let j = 0; j < 4; j++) { g.fillStyle = (i + j) % 2 ? '#111' : '#fff'; g.fillRect(i * 8, j * 8, 8, 8); } });
  const line = new THREE.Mesh(new THREE.PlaneGeometry(TRACK_HALF * 2, 1.5), new THREE.MeshStandardMaterial({ map: checker }));
  line.rotation.x = -Math.PI / 2;
  const lg = at(COURSE);
  line.position.y = 0.035;
  lg.add(line);
  scene.add(lg);

  // 경기장 관중석(양옆)
  const stone = std('#c9ced6', 0.85), seatM = std('#2d5a86', 0.7), roof = std('#eef1f4', 0.5);
  const crowdPos = [];
  for (let s = S_HORSE_END + 70; s <= COURSE + 42; s += 16) for (const side of [-1, 1]) {
    const lat = side * (TRACK_HALF + 6);
    const g = at(s, lat);
    const out = -side; // 안 좌표: -X 가 진행 방향 오른쪽
    for (let row = 0; row < 4; row++) {
      g.add(box(1.0, 0.55 * (row + 1), 16, row % 2 ? stone : seatM, out * row * 1.0, 0.275 * (row + 1), 0));
      for (let k = -7.4; k <= 7.4; k += 0.9) {
        const q = new THREE.Vector3(out * row * 1.0, 0.55 * (row + 1), k).applyAxisAngle(new THREE.Vector3(0, 1, 0), g.rotation.y).add(g.position);
        crowdPos.push({ x: q.x, y: q.y - 0.02, z: q.z, yaw: g.rotation.y - out * Math.PI / 2 });
      }
    }
    for (const k of [-7.6, 7.6]) g.add(box(0.2, 7, 0.2, stone, out * 5.2, 3.5, k));
    const rf = box(5.6, 0.18, 16, roof, out * 3, 6.9, 0);
    rf.rotation.z = -out * 0.1;
    g.add(rf);
    scene.add(g);
  }
  const rr = rng(8);
  const crowd = makeCrowd({ seated: true, positions: crowdPos.filter(() => rr() < 0.3), variants: 4, seed: 4 });
  scene.add(crowd.root);
  // 길 옆 광고판(상표 없는 문구)
  const words = ['GO GO GO', 'SWIM · RIDE · RUN', 'KEEP GOING', 'ALMOST THERE', 'LAKE TRIATHLON'];
  const boards = words.map((w, i) => new THREE.MeshBasicMaterial({ map: textTex(w, { bg: ['#123a5e', '#a3172a', '#1d5a3a', '#4a2a6e', '#7a4a0c'][i], font: '400 108px Anton' }) }));
  for (let s = S_HORSE_END + 14, i = 0; s < COURSE + 40; s += 5.2, i++) for (const side of [-1, 1]) {
    const g = at(s, side * (TRACK_HALF + 0.8));
    const b = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 0.85), boards[(i + (side > 0 ? 2 : 0)) % boards.length]);
    b.position.y = 0.5;
    b.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
    b.material.side = THREE.DoubleSide;
    g.add(b);
    scene.add(g);
  }

  // 나무·집·건초
  const tr = rng(91);
  const trees = [];
  const addTree = (x, z, s) => { if (inLake(x, z) > 0.05) return; trees.push({ x, z, y: groundY(x, z) - 0.15, s, far: Math.abs(z - centerZ(x)) > 40 || x < -60 }); };
  for (let x = -110; x < COURSE + 150; x += 3.1) {
    const cz = centerZ(x);
    const stadium = x > S_HORSE_END + 55 && x < COURSE + 55;
    for (const side of [-1, 1]) {
      if (x > S_SWIM_END + 12 && !stadium && tr() < 0.34) addTree(x + tr() * 3, cz + side * (TRACK_HALF + 6 + tr() * 16), 0.8 + tr() * 0.6);
      if (tr() < 0.75) addTree(x + tr() * 3, cz + side * (46 + tr() * 22), 1.1 + tr() * 0.9);
      if (tr() < 0.55) addTree(x + tr() * 3, cz + side * (70 + tr() * 50), 1.6 + tr() * 1.2);
    }
  }
  for (let z = -52; z <= 52; z += 3.4) addTree(-68 - tr() * 10, z, 1.4 + tr());
  scene.add(makeTrees(trees));
  const wall = std('#d9c3a0', 0.9), barnRed = std('#9a3b2c', 0.85), roofD = std('#4a3a34', 0.8), hay = std('#d4ab4e', 0.95);
  for (const [s, lat, w] of [[170, 30, barnRed], [255, -34, wall], [345, 27, wall], [430, -28, barnRed], [60, 58, wall]]) {
    const g = at(s, lat);
    g.position.y = groundY(g.position.x, g.position.z);
    g.add(box(6, 3.4, 8, w, 0, 1.7, 0));
    const r = new THREE.Mesh(new THREE.ConeGeometry(5.6, 2.6, 4), roofD);
    r.position.y = 4.7; r.rotation.y = Math.PI / 4; r.scale.set(0.82, 1, 1.05); r.castShadow = true;
    g.add(r, box(1.2, 2, 0.1, roofD, 0, 1, 4.02));
    scene.add(g);
  }
  const bale = new THREE.CylinderGeometry(0.75, 0.75, 1.3, 16);
  bale.rotateZ(Math.PI / 2);
  for (let i = 0; i < 40; i++) {
    const s = S_SWIM_END + 30 + tr() * (SEGHORSE - 50), side = tr() < 0.5 ? -1 : 1;
    const m = new THREE.Mesh(bale, hay);
    place(s, side * (TRACK_HALF + 3 + tr() * 4), m.position);
    m.position.y = groundY(m.position.x, m.position.z) + 0.72;
    m.rotation.y = tr() * 3;
    m.castShadow = true;
    scene.add(m);
  }
  // 먼 산
  const ring = new THREE.CylinderGeometry(300, 300, 1, 160, 1, true);
  const rp = ring.attributes.position;
  for (let i = 0; i < rp.count; i++) {
    const a = Math.atan2(rp.getZ(i), rp.getX(i));
    rp.setY(i, rp.getY(i) > 0 ? 22 + 15 * Math.abs(Math.sin(a * 5 + 1)) + 9 * Math.sin(a * 13) + 4 * Math.sin(a * 41) : -6);
  }
  const mountains = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ color: '#7e9bb8', side: THREE.BackSide, fog: false }));
  scene.add(mountains);

  return {
    sun,
    finishArch,
    update(t, dt, focus) {
      water.material.uniforms.uTime.value = t;
      sky.material.uniforms.uTime.value = t;
      crowd.update(dt);
      mountains.position.set(focus.x, 0, 0);
    },
    // 그림자 상자를 보는 곳으로
    aim(focus, span, camera) {
      sky.position.copy(camera.position);
      sun.target.position.set(focus.x, 0, focus.z);
      sun.position.copy(sun.target.position).addScaledVector(SUN, 60);
      const c = sun.shadow.camera;
      const h = clamp(span, 12, 34);
      if (Math.abs(c.right - h) > 1) { c.left = c.bottom = -h; c.right = c.top = h; c.updateProjectionMatrix(); }
    }
  };
}
const SEGHORSE = S_HORSE_END - S_SWIM_END;
