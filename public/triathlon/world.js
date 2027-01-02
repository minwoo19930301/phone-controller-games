// 코스 배경: 하늘, 호수(직접 만든 물 셰이더), 시골 승마길, 결승 경기장.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeCrowd, rng } from '/common/human.js';
import { centerZ, heading, place, S_SWIM_END, S_HORSE_END, COURSE } from './course.js';
import { FENCES, MAX_PLAYERS } from './sim.mjs';

export const SUN = new THREE.Vector3(-0.64, 0.58, -0.65).normalize();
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
  vec3 col = mix(vec3(0.93,0.88,0.78), vec3(0.20,0.51,0.79), pow(h, 0.45));
  col = mix(col, vec3(0.08,0.26,0.61), smoothstep(0.25, 0.9, h));
  vec2 p = d.xz / (h + 0.14);
  float c = smoothstep(0.51, 0.74, fbm(p * 1.15 + vec2(t * 0.006, 0.0)));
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
  const wakes = Array.from({length: MAX_PLAYERS}, () => new THREE.Vector3());
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uSun: { value: SUN }, uTime: { value: 0 }, uN: { value: waterNormalTex() }, uWakes: { value: wakes }, uCount: { value: 0 } },
    vertexShader: `varying vec3 vW; uniform float uTime;
      void main() {
        vec4 w = modelMatrix * vec4(position,1.);
        w.y += 0.018*sin(w.z*3.2+w.x*1.4-uTime*2.6) + 0.011*sin(w.x*6.4+uTime*3.0);
        vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `varying vec3 vW; uniform vec3 uSun; uniform float uTime; uniform sampler2D uN;
uniform vec3 uWakes[${MAX_PLAYERS}]; uniform int uCount;
${SKY_GLSL}
vec2 normalLayer(vec2 p){return texture2D(uN, p).xy * 2.0 - 1.0;}
void main(){
  vec2 p = vW.xz;
  vec2 a = normalLayer(p / 7.5 + vec2(0.018,0.029)*uTime);
  vec2 b = normalLayer(p.yx / vec2(2.1,3.7) + vec2(-0.04,0.02)*uTime);
  vec2 c = normalLayer(p / 18.0 + vec2(0.01,-0.009)*uTime);
  vec2 d = normalLayer((p + a*0.064)/0.85 + vec2(0.12,-0.16)*uTime);
  float far = smoothstep(12.0, 85.0, length(vW - cameraPosition));
  vec2 s = (a*0.25 + b*0.17 + c*0.25 + d*0.12) * (1.0 - far * 0.75);
  // 손이 닿는 곳과 발 뒤, 양쪽으로 갈라지는 포말. 수영 중인 선수만 좌표를 넘깁니다.
  float wake=0., shade=0.;
  for(int i=0;i<${MAX_PLAYERS};i++){
    if(i>=uCount) break;
    vec2 delta = uWakes[i].xy - p;
    if(abs(delta.y)>1.8 || abs(delta.x-1.8)>3.4) continue;
    float drive = uWakes[i].z;
    shade += 1.-smoothstep(.14,.75,length(delta*vec2(.42,1.)));
    vec2 q = delta + a*.14 + d*.1;
    float width = .26 + max(q.x,0.)*.22;
    float wave = abs(q.y) - width;
    float trail = smoothstep(-1.18,.0,q.x)*(1.-smoothstep(.65,4.7,q.x));
    float churn = (1.-smoothstep(.05,.53,length((q-vec2(.87,0.))*vec2(.7,1.))))*.95;
    float arms = 1.-smoothstep(.04,.36,length(vec2(q.x+.7,abs(q.y)-.32)));
    wake += drive*(trail*(1.-smoothstep(.02,.24,abs(wave))) + churn + arms);
    s += wave*vec2(-.2,sign(q.y))*drive*trail*sin(wave*19.)*(1.-smoothstep(.0,.48,abs(wave)));
  }
  s += wake*d*.48;
  vec3 n = normalize(vec3(s.x, 1., s.y));
  vec3 v = normalize(cameraPosition - vW);
  float fres = .022 + .94 * pow(1. - max(dot(n, v), 0.), 4.6);
  vec3 rd = reflect(-v, n);
  vec3 refl = mix(vec3(0.83,0.90,1.), vec3(.13,.42,.83),smoothstep(.0,.85,rd.y));
  float tree = 0.075 + 0.15 * ns(vec2(atan(rd.z, rd.x) * 38.0, 1.0));
  refl = mix(vec3(.02,.075,.073), refl, smoothstep(tree-.1, tree+.18, rd.y));
  vec3 deep = mix(vec3(.003,.067,.12),vec3(.006,.275,.285),.5+.65*c.x+.26*b.y);
  vec3 col = mix(deep*(1.-min(shade*.76,.86)),refl,clamp(fres*1.13,0.,1.));
  float glint = max(dot(rd, uSun),0.);
  col += vec3(1.,.85,.58)*(pow(glint,560.)*3.6 + pow(glint,44.)*.07);
  float foam = smoothstep(.16,.94,wake*(.25+abs(b.y)+abs(d.x)*1.7));
  col = mix(col, vec3(.85,.98,1.), foam*.73);
  float shore = smoothstep(${(S_SWIM_END - 6).toFixed(1)}, ${(S_SWIM_END + 1).toFixed(1)}, vW.x);
  col = mix(col, vec3(0.25,0.33,0.25), shore * 0.6);
  float alpha = clamp(0.69 + fres * 0.32 - shore * 0.28 + foam * 0.3 - min(shade,.95)*.32, 0.0, 1.0);
  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
}`
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(190, 130, 320, 192), mat);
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
      const half = (6 + k * 108) * tier * (0.78 + .22*Math.sin(y/6)), x = w / 2 + (r() * 2 - 1) * half;
      const edge = Math.abs(x - w / 2) / half;
      g.strokeStyle = `hsl(${112 + r() * 34}, ${22 + r() * 14}%, ${14 + r() * 11 + edge * 11}%)`;
      g.lineWidth = 2.15;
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
  const leaf = new THREE.MeshStandardMaterial({ map: leafTex(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.95, emissive: '#192a16', emissiveIntensity: 0.6 });
  // 잎은 앞·뒷면 모두 원래의 수관 법선으로 빛을 받습니다.
  leaf.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''));
  };
  const barkTex = canvasTex(128,256,(g,w,h)=>{
    const rand=rng(22);
    g.fillStyle='#534536'; g.fillRect(0,0,w,h);
    for(let i=0;i<2200;i++){
      g.fillStyle = rand()<.5 ? '#2b201b6b' : '#c6a58140';
      g.fillRect(rand()*w,rand()*h,rand()*2,rand()*42);
    }
  });
  const bark = new THREE.MeshStandardMaterial({ map:barkTex, roughness: 1 });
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
  root.add(instanced(mergeGeometries(cross), new THREE.MeshBasicMaterial({ map: pineTex(), alphaTest: 0.46, side: THREE.DoubleSide }), pines, (c) => c.setHSL(0.3, 0.1, 0.75 + r() * 0.25), r));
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

// 여러 겹의 능선과 골짜기. 보는 방향에 따라 밝은 바위, 눈, 녹색 숲이 번갈아 드러납니다.
function alpineRidge() {
  const root = new THREE.Group();
  for (let layer = 0; layer < 2; layer++) {
    const radius = layer ? 225 : 340, rows = 30, slices = 640;
    const geo = new THREE.CylinderGeometry(radius, radius, 1, slices, rows, true);
    const p = geo.attributes.position;
    const colors = new Float32Array(p.count * 3), col = new THREE.Color();
    const dark = new THREE.Color(layer ? '#365650' : '#405979');
    const bright = new THREE.Color(layer ? '#789378' : '#8195b2');
    const snow = new THREE.Color('#fff9ec'), mist = new THREE.Color('#c7def2');
    for (let j = 0; j <= rows; j++) for (let k = 0; k <= slices; k++) {
      const i = j * (slices + 1) + k, a = k / slices * Math.PI * 2 + layer, t = j / rows;
      const n = Math.sin(17*a + Math.sin(5*a)) + .6*Math.sin(48*a+1.7) + .3*Math.sin(94*a) + .18*Math.cos(217*a);
      const peak = layer ? 25 + 7*Math.sin(6*a) + 4*n : 60 + 17*Math.sin(5*a+1) + 9*n;
      const crest = a + .049*t + .011*Math.sin(8*t+4*a);
      const spur = Math.sin(39*crest) + .6*Math.sin(93*crest+4*t) + .22*Math.sin(248*crest-6*t);
      const y = peak * (1-t) + (4*spur-9)*t;
      const depth = 1 - t * (.19 + .045*spur);
      p.setXYZ(i,p.getX(i)*depth,y,p.getZ(i)*depth);
      const shade = .48+.23*Math.cos(39*crest)+.19*Math.cos(93*crest+4*t)+.13*Math.cos(248*crest-6*t);
      col.copy(dark).lerp(bright,shade);
      if (!layer) col.lerp(snow, sm(y + 5*spur + 5*n, 51, 66) * (.4+.6*shade));
      col.lerp(mist, (layer ? .28 : .39) + .45*t);
      col.toArray(colors, i*3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors,3));
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({vertexColors:true, side:THREE.BackSide, toneMapped:false, fog:false}));
    root.add(m);
  }
  return root;
}

// 멀리서는 얇은 색 띠로, 가까이서는 개별 풀잎과 들꽃으로 보이는 갓길
function meadow() {
  const r = rng(70);
  const texture = canvasTex(512, 128, (g,w,h) => {
    for (let i=0; i<1500; i++) {
      const x=r()*w, y=24+r()*76, dx=(r()-.5)*50;
      g.fillStyle = `hsl(${65+r()*28} ${26+r()*32}% ${24+r()*35}%)`;
      g.beginPath(); g.moveTo(x-2,h); g.quadraticCurveTo(x,y+20,x+dx,y); g.lineTo(x+2,h); g.fill();
      if (r()<.06) { g.fillStyle = r()<.7 ? '#f9d069' : '#fcf9e6'; g.fillRect(x+dx-2,y-3,5,5); }
    }
  });
  const q = new THREE.PlaneGeometry(3.8,.65);
  q.translate(0,.29,0);
  const list=[];
  for (let s=S_SWIM_END+12; s<S_HORSE_END; s+=1.1) for (const side of [-1,1]) {
    const pt = place(s,side*(TRACK_HALF+.65+r()*2.1),new THREE.Vector3());
    list.push({x:pt.x, y:0, z:pt.z, s:.52+r()*.78, ry:-heading(s)+(r()-.5)*1.3,w:r()});
  }
  return instanced(q, new THREE.MeshBasicMaterial({map:texture,side:THREE.DoubleSide,alphaTest:.46}), list, null, r);
}

// 스탠드마다 고정 구조물을 합치고 가까운 구역에서만 관중을 움직입니다.
function grandstand(scene) {
  const r = rng(8);
  const seats = new THREE.MeshStandardMaterial({vertexColors:true,roughness:.73});
  const roof = new THREE.MeshStandardMaterial({vertexColors:true,roughness:.57,metalness:.21});
  const grandstands = [];
  const audience = canvasTex(1536,512,(g,w,h) => {
    g.fillStyle='#132134'; g.fillRect(0,0,w,h);
    const colors=['#78a0c0','#2683c9','#e85046','#cbd5df','#d29f48','#639084','#f0ede8','#162636'];
    for (let row=0;row<8;row++) {
      const y=row*66;
      for(let j=0;j<32;j++) {
        const x = j*48+24+(r()-.5)*13, top=y+12+r()*9;
        g.fillStyle='#38556e'; g.fillRect(x-21,y+24,42,52);
        if (r()<.09) continue;
        const skin=['#684838','#c38767','#d89e74','#ebb69a'][Math.floor(r()*4)];
        g.strokeStyle=skin; g.lineWidth=7;
        g.beginPath(); g.moveTo(x-20,top+r()*82-23); g.lineTo(x-14,top+25); g.lineTo(x+14,top+25); g.lineTo(x+20,top+r()*82-23);g.stroke();
        g.fillStyle=colors[Math.floor(r()*colors.length)];
        g.beginPath();g.ellipse(x,top+38,19,23,0,0,Math.PI*2);g.fill();
        g.fillStyle=skin;g.beginPath();g.ellipse(x,top+9,8,11,0,0,Math.PI*2);g.fill();
        g.fillStyle=r()<.12?'#b18452':'#35271f';g.beginPath();g.arc(x,top+7,9,Math.PI,6.28);g.fill();
      }
      g.fillStyle='#97b4c436';g.fillRect(0,y+59,w,3);
    }
    const fade=g.createLinearGradient(0,0,0,h);
    fade.addColorStop(0,'#071629ac');fade.addColorStop(1,'#21324824');g.fillStyle=fade;g.fillRect(0,0,w,h);
    for(let j=0;j<8;j++){g.fillStyle='#17202b';g.fillRect(0,j*64,44,64);g.fillStyle='#86959b';g.fillRect(0,j*64,44,8);}
  });
  const back = new THREE.MeshBasicMaterial({map:audience});
  const fascia = new THREE.MeshBasicMaterial({map:textTex('ALPINE   /   TRIATHLON', {bg:'#0c2131',fg:'#ccfc37',font:'400 86px Anton'})});
  for (let s=S_HORSE_END+26;s<=COURSE+42;s+=16) for(const side of [-1,1]){
    const g=at(s,side*(TRACK_HALF+5.5)), out=-side;
    const lower=[],upper=[],crowdPos=[];
    const block=(list,color,x,y,z,w,h,d,angle=0)=>{
      const part=new THREE.BoxGeometry(w,h,d);
      part.rotateZ(angle); part.translate(x*out,y,z);
      const rgb=new THREE.Color(color), data=new Float32Array(part.attributes.position.count*3);
      for(let i=0;i<data.length;i+=3) rgb.toArray(data,i);
      part.setAttribute('color',new THREE.BufferAttribute(data,3));
      list.push(part);
    };
    for(let row=0;row<4;row++){
      const y=.51*(row+1);
      block(lower,'#203549',row,y*.5,0,1,y,16);
      block(lower,'#457293',row-.08,y-.07,0,.98,.14,16);
      block(lower,'#122534',row+.26,y+.19,0,.16,.39,16);
      for(let z=-7.25;z<=7.45;z+=.73) {
        if (r()<.14) continue;
        crowdPos.push({x:out*row,y:y-.02,z,yaw:-out*Math.PI/2});
      }
    }
    const rear=new THREE.Mesh(new THREE.PlaneGeometry(16,6.2),back);
    rear.position.set(out*6.1,4.1,0);
    // 관중석의 경사를 법선 방향에 맞춰 줍니다.
    rear.rotation.set(-.68,-out*Math.PI/2,0,'YXZ');
    g.add(rear);
    for(const k of [-7.75,7.75]){
      block(upper,'#2d3b49',8.4,3.55,k,.18,7.1,.16);
      block(upper,'#485c6c',3.8,6.75,k,10,.16,.16,-out*.068);
      block(upper,'#445363',5.25,6.12,k,6.9,.11,.11,-out*.24);
      for(let x=2.8;x<=8;x+=1.1)block(upper,'#7f8a8e',x,6.3,k,.07,.86,.07);
    }
    block(upper,'#192736',3.8,7.05,0,10,.21,16,-out*.068);
    block(upper,'#dafa4a',-1.17,7.23,0,.11,.15,16);
    block(upper,'#d7eaff',-.68,6.94,0,.18,.12,16);
    for(let z=-7.9;z<=7.9;z+=1.35) block(upper,'#506575',3.8,6.91,z,10,.1,.10,-out*.068);
    block(lower,'#8593a0',-.98,.9,0,.065,.075,16);
    for(let z=-7.9;z<=7.9;z+=1.9)block(lower,'#596f7d',-.98,.45,z,.054,.9,.054);
    const sign=new THREE.Mesh(new THREE.PlaneGeometry(7.4,.62),fascia);
    sign.rotation.y=-out*Math.PI/2; sign.position.set(-out*1.21,7.64,0);
    const benches = new THREE.Mesh(mergeGeometries(lower),seats);
    const canopy = new THREE.Mesh(mergeGeometries(upper),roof);
    benches.receiveShadow=true;
    canopy.castShadow=true;
    const crowd=makeCrowd({seated:true,positions:crowdPos,variants:4,seed:Math.floor(r()*9999)});
    for(const m of crowd.meshes) m.frustumCulled=true;
    g.add(benches,canopy,crowd.root,sign);
    const farRows = new THREE.Mesh(new THREE.PlaneGeometry(16,4.9),back);
    farRows.rotation.set(-.90,-out*Math.PI/2,0,'YXZ');
    farRows.position.set(out*1.45,1.66,0);
    g.add(farRows);
    grandstands.push({g,crowd,farRows});
    scene.add(g);
  }
  return {
    // 공용 crowd 애니메이션은 전체가 하나의 시계를 씁니다.
    update(dt){ grandstands[0].crowd.update(dt); },
    aim(cam){
      for(const {g,crowd,farRows} of grandstands){
        const distance=Math.abs(cam.position.x-g.position.x);
        g.visible=distance<238;
        crowd.root.visible=distance<88;
        farRows.visible=!crowd.root.visible;
      }
    }
  };
}

export function createWorld(scene) {
  const loader = new THREE.TextureLoader();
  const sky = makeSky();
  const water = makeWater();
  scene.add(sky, water, makeGround(loader));
  scene.fog = new THREE.FogExp2('#acc8df', 0.007);
  scene.add(new THREE.HemisphereLight('#d4e9ff', '#c6ae8c', 1.39));
  const bounce = new THREE.DirectionalLight('#fff3e2', 1.02);
  bounce.position.set(0.6, 0.32, 0.8);
  scene.add(bounce);
  const sun = new THREE.DirectionalLight('#ffe4b5', 3.7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 10, far: 130 });
  sun.shadow.bias = -0.00023;
  sun.shadow.normalBias = 0.019;
  scene.add(sun, sun.target);

  // 달리는 길
  const dirt = loader.load('/triathlon/assets/dirt.jpg');
  dirt.colorSpace = THREE.SRGBColorSpace;
  dirt.wrapS = dirt.wrapT = THREE.RepeatWrapping;
  dirt.anisotropy = 8;
  // 고른 모래흙 길: 흙 사진을 잘게 깔고, 써레 자국과 말발굽 자국을 얹습니다
  scene.add(ribbon(S_SWIM_END + 6, S_HORSE_END + 4, TRACK_HALF, 0.015, new THREE.MeshStandardMaterial({ map: dirt, color: '#ffecd7', roughness: 0.87, bumpMap: dirt, bumpScale: .034 }), { uScale: 2.6 }));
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
  const rakeM = ribbon(S_SWIM_END + 8.5, S_HORSE_END, TRACK_HALF, 0.022, new THREE.MeshStandardMaterial({ map: rake, transparent: true, depthWrite: false, roughness: 1, polygonOffset:true, polygonOffsetFactor:-1 }), { uScale: 12 });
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
  // 합성 고무 입자와 도색이 닳은 레인, 50 m마다 번호를 표시합니다.
  const grain = canvasTex(512,512,(g,w,h)=>{
    const r=rng(6),img=g.createImageData(w,h);
    for(let i=0;i<img.data.length;i+=4){
      const k = 32 + r()*215;
      img.data.set([k,k,k,255],i);
    }
    g.putImageData(img,0,0);
  },{repeat:true,srgb:false});
  grain.repeat.set(3,9);
  const tartan = canvasTex(768, 2048, (g, w, h) => {
    const r = rng(3);
    for(let i=0;i<10;i++){
      const top=i*h/10;
      const band = g.createLinearGradient(0,top,0,top+h/10);
      band.addColorStop(0,'#ad362b'); band.addColorStop(.46,i%2?'#c44b38':'#c64b3b'); band.addColorStop(1,'#af392e');
      g.fillStyle=band;g.fillRect(0,top,w,h/10+1);
      g.fillStyle='#f6f2e8'; g.fillRect(0,top,w,5);
      g.fillRect(w*.5,top,6,30);
      g.fillStyle='#e6cf76'; g.fillRect(0,top+5,7,28);
      for(let k=0;k<360;k++){
        g.fillStyle=r()<.5?'#48151c14':'#f5dcba0d';
        g.fillRect(r()*w,top+r()*h/10,3+r()*36,1+r()*3);
      }
    }
    g.fillStyle='#f6f2e8';g.fillRect(0,h-5,w,5);
    const img=g.getImageData(0,0,w,h);
    for(let i=0;i<img.data.length;i+=4){
      const k = .78+r()*.41;
      for(let j=0;j<3;j++) img.data[i+j]*=k;
    }
    g.putImageData(img,0,0);
  }, { repeat: true });
  scene.add(ribbon(S_HORSE_END + 4, COURSE + 45, TRACK_HALF, 0.02, new THREE.MeshStandardMaterial({
    map:tartan, bumpMap:grain, bumpScale:.006, roughness:.81
  }), { uScale:8, vScale:1 }));
  const distance = canvasTex(1024,512,(g,w,h)=>{
    g.fillStyle='#ffffff'; g.textAlign='center'; g.font='320px Anton';
    for (let i=0;i<10;i++) g.fillText(String(i+1),w*(i+.5)/10,h*.75,w*.075);
  });
  for (let s=COURSE-5; s>S_HORSE_END+8; s-=50){
    const g=at(s), m=new THREE.Mesh(new THREE.PlaneGeometry(24,1.8),std('#ffffff',.98,{map:distance,alphaTest:.35}));
    m.rotation.x=-Math.PI/2;m.position.y=.031;g.add(m);scene.add(g);
  }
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
  const hedge = hedgeGeo(), brush = new THREE.MeshStandardMaterial({ map: leafTex(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 1, emissive: '#192a16', emissiveIntensity: 0.6 });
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

  const crowd=grandstand(scene);
  const boards = ['ALPINE  TRI', 'SWIM   /   RIDE   /   RUN', 'ALPINE  TRI'].map((word,i) => {
    const tex=canvasTex(1024,160,(g,w,h) => {
      g.fillStyle=['#10253b','#27476a','#d5fc48'][i];g.fillRect(0,0,w,h);
      g.fillStyle=['#d5fc48','#f1f7fb','#10253b'][i];g.font=i===1?'82px Anton':'102px Anton';
      g.textAlign='center';g.fillText(word,w/2,h*.76,614);
      for(const x of [22,66,110,852,896,940]){
        g.beginPath(); g.moveTo(x,121); g.lineTo(x+32,121); g.lineTo(x+70,39);g.lineTo(x+38,39);g.fill();
      }
      g.fillStyle='#07142424';for(let j=0;j<h;j+=4)g.fillRect(0,j,w,1);
    });
    return new THREE.MeshBasicMaterial({map:tex});
  });
  const panels=boards.map(()=>[]);
  for(let s=S_HORSE_END+14,i=0;s<COURSE+40;s+=5.2,i++) for(const side of [-1,1]){
    const g=at(s,side*(TRACK_HALF+1.1));
    const q=new THREE.PlaneGeometry(5.1,.84);
    q.rotateY(g.rotation.y+side*Math.PI/2);q.translate(g.position.x,.46,g.position.z);
    panels[i%boards.length].push(q);
  }
  panels.forEach((parts,i)=>scene.add(new THREE.Mesh(mergeGeometries(parts),boards[i])));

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
  scene.add(makeTrees(trees), meadow());
  const straw = canvasTex(512,512,(g,w,h)=>{
    const r=rng(74);
    g.fillStyle='#ba8f4c'; g.fillRect(0,0,w,h);
    for(let i=0;i<26000;i++){
      const x=r()*w,y=r()*h;
      g.lineWidth=1.5; g.strokeStyle=r()<.6?'#fff4a95e':'#4b230e7d';
      g.beginPath();g.moveTo(x,y);g.lineTo(x+12+r()*46,y+r()*15-7);g.stroke();
    }
    for (const x of [125,389]) { g.fillStyle='#705532';g.fillRect(0,x,w,5); }
  });
  const wall = std('#d9c3a0', 0.9), barnRed = std('#9a3b2c', 0.85), roofD = std('#4a3a34', 0.8), hay = std('#ffffff', 0.95, {map:straw,bumpMap:straw,bumpScale:.02});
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
  const mountains = alpineRidge();
  scene.add(mountains);

  return {
    sun,
    finishArch,
    update(t, dt, racers) {
      const u = water.material.uniforms;
      let i = 0;
      for (const v of racers) {
        if (v.shown === 'swim') u.uWakes.value[i++].set(v.s, v.lat, clamp(v.speed / 1.65, 0, 1));
      }
      u.uCount.value = i;
      water.material.uniforms.uTime.value = t;
      sky.material.uniforms.uTime.value = t;
      crowd.update(dt);
    },
    // 그림자 상자를 보는 곳으로
    aim(focus, span, camera) {
      sky.position.copy(camera.position);
      crowd.aim(camera);
      mountains.position.set(camera.position.x, 0, camera.position.z);
      sun.target.position.set(focus.x, 0, focus.z);
      sun.position.copy(sun.target.position).addScaledVector(SUN, 60);
      const c = sun.shadow.camera;
      const h = clamp(span, 12, 34);
      if (Math.abs(c.right - h) > 1) { c.left = c.bottom = -h; c.right = c.top = h; c.updateProjectionMatrix(); }
    }
  };
}
const SEGHORSE = S_HORSE_END - S_SWIM_END;
