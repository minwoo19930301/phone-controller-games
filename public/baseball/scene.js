import { Structure, surface } from '/common/sport-venues.js';
// 홈런 더비 3D 경기장. 판정은 game.js 가 하고, 여기서는 그리기만 합니다.
// 좌표: 홈플레이트가 원점, +z 가 중견수 쪽, +x 가 좌익수 쪽(포수 뒤에서 보면 왼쪽), 단위는 m.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ZONE } from './duel.js';
import { makePlayer, lerpPose, BAT_KEYS, PITCH_KEYS, READY, LEAD, CATCH } from './players.js';
import { makeEnvironment, bakeCrowd, makePlate, makeBases, makeRubber, makeMound, fenceTexture, makeLightTowers, makeBoardFrame, makeFoulPoles, ballTexture, fasciaTextures } from './props.js';

const RD = Math.PI / 180;
export const fenceDist = (deg) => 98 + 24 * Math.cos(2 * deg * RD);
// 야수 자리 [x, z]: 1루수, 2루수, 유격수, 3루수, 좌익수, 중견수, 우익수
export const FIELD_SPOTS = [[-20, 25], [-8.5, 37], [8.5, 37], [20, 25], [42, 80], [0, 93], [-42, 80]];
const onArc = (deg, r, y = 0) => new THREE.Vector3(r * Math.sin(deg * RD), y, r * Math.cos(deg * RD));

// ---------- 캔버스 텍스처 ----------
function canvasTex(w, h, draw, opts = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (opts.repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(opts.repeat[0], opts.repeat[1]);
  }
  t.userData.canvas = c;
  return t;
}

function speckle(g, w, h, n, colors, size) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = colors[(Math.random() * colors.length) | 0];
    const s = size * (0.5 + Math.random());
    g.fillRect(Math.random() * w, Math.random() * h, s, s);
  }
}

const grassTex = canvasTex(512, 512, (g, w, h) => {
  // 바둑판 모양으로 깎은 잔디. 깎은 방향이 바뀌는 경계는 칼로 자른 듯하지 않게 흐리게 섞습니다.
  // 경계가 타일 끝에서도 이어지게 4x4 칸을 크게 그려 흐린 뒤 가운데 2x2 칸만 잘라 씁니다.
  const a = '#497c41';
  const b = '#416f37';
  const big = document.createElement('canvas');
  big.width = w * 2;
  big.height = h * 2;
  const bg = big.getContext('2d');
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      bg.fillStyle = (i + j) % 2 ? a : b;
      bg.fillRect(i * w / 2, j * h / 2, w / 2, h / 2);
      // 칸 안에서 깎은 방향을 따라 아주 옅은 결
      bg.fillStyle = (i + j) % 2 ? 'rgba(255,255,255,.025)' : 'rgba(0,0,0,.03)';
      for (let k = 0; k < 10; k++) {
        if ((i + j) % 2) bg.fillRect(i * w / 2 + k * 26, j * h / 2, 9, h / 2);
        else bg.fillRect(i * w / 2, j * h / 2 + k * 26, w / 2, 9);
      }
    }
  }
  g.filter = 'blur(7px)';
  g.drawImage(big, -w / 2, -h / 2);
  g.filter = 'none';
  speckle(g, w, h, 14000, ['rgba(20,60,25,.3)', 'rgba(120,190,110,.14)', 'rgba(10,40,15,.2)'], 1.6);
}, { repeat: [100, 100] });
// 내야 잔디는 UV 가 m 단위라 따로 맞춥니다.
const infieldGrassTex = grassTex.clone();
infieldGrassTex.repeat.set(1 / 9, 1 / 9);
infieldGrassTex.needsUpdate = true;

const dirtTex = canvasTex(512, 512, (g, w, h) => {
  g.fillStyle = '#b57f4d';
  g.fillRect(0, 0, w, h);
  speckle(g, w, h, 22000, ['rgba(120,75,40,.35)', 'rgba(210,160,110,.3)', 'rgba(90,55,30,.25)'], 2.2);
}, { repeat: [0.12, 0.12] });

const trackTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#8a5a3a';
  g.fillRect(0, 0, w, h);
  speckle(g, w, h, 6000, ['rgba(60,35,20,.35)', 'rgba(170,120,80,.3)'], 2);
}, { repeat: [0.2, 0.2] });


// 가까이서 보이는 잔결(잔디 잎·흙 알갱이). 회색 0.5 를 기준으로 곱해서, 멀리서는 밉맵이 평균 0.5 가 되어 원래 색 그대로입니다.
function detailTex(draw) {
  const t = canvasTex(512, 512, draw, { repeat: [1, 1] });
  t.colorSpace = THREE.NoColorSpace;
  return t;
}
const grassDetail = detailTex((g, w, h) => {
  g.fillStyle = 'rgb(128,128,128)';
  g.fillRect(0, 0, w, h);
  // 잎: 짧고 가는 선을 위쪽으로 조금씩 기울여 빽빽하게
  for (let i = 0; i < 9000; i++) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    const l = 4 + Math.random() * 7;
    const a = -Math.PI / 2 + (Math.random() - 0.5) * 0.9;
    const v = Math.random() < 0.5 ? 70 + Math.random() * 40 : 160 + Math.random() * 50;
    g.strokeStyle = `rgba(${v},${v},${v},.55)`;
    g.lineWidth = 0.8 + Math.random() * 0.8;
    for (const ox of [0, -w, w]) {
      for (const oy of [0, -h, h]) {
        if ((ox || oy) && x + ox > -12 && x + ox < w + 12 && y + oy > -12 && y + oy < h + 12) {
          g.beginPath();
          g.moveTo(x + ox, y + oy);
          g.lineTo(x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l);
          g.stroke();
        }
      }
    }
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  }
});
const dirtDetail = detailTex((g, w, h) => {
  g.fillStyle = 'rgb(128,128,128)';
  g.fillRect(0, 0, w, h);
  // 고운 흙 알갱이
  for (let i = 0; i < 26000; i++) {
    const v = 90 + Math.random() * 80;
    g.fillStyle = `rgba(${v},${v},${v},.35)`;
    g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random(), 1 + Math.random());
  }
  // 작은 자갈: 밝은 윗면 + 아래 그늘
  for (let i = 0; i < 420; i++) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    const r = 1.2 + Math.random() * 2.6;
    g.fillStyle = 'rgba(40,40,40,.45)';
    g.beginPath();
    g.ellipse(x + 0.8, y + 1.2, r, r * 0.8, 0, 0, Math.PI * 2);
    g.fill();
    const v = 175 + Math.random() * 60;
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.beginPath();
    g.ellipse(x, y, r, r * 0.75, Math.random() * 3, 0, Math.PI * 2);
    g.fill();
  }
  // 뭉친 흙 덩이와 발자국 같은 옅은 얼룩
  for (let i = 0; i < 40; i++) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    const r = g.createRadialGradient(x, y, 0, x, y, 10 + Math.random() * 26);
    const d = Math.random() < 0.5;
    r.addColorStop(0, d ? 'rgba(70,70,70,.22)' : 'rgba(200,200,200,.18)');
    r.addColorStop(1, 'rgba(128,128,128,0)');
    g.fillStyle = r;
    g.fillRect(x - 40, y - 40, 80, 80);
  }
});
// 잔결 그림의 밝기를 높이로 보고 노멀맵을 만듭니다(알갱이·잎과 같은 자리가 튀어나옵니다).
function detailNormal(detail, strength) {
  const src = detail.userData.canvas;
  const S = src.width;
  const px = src.getContext('2d').getImageData(0, 0, S, S).data;
  const at = (x, y) => px[(((y + S) % S) * S + ((x + S) % S)) * 4] / 255;
  const t = canvasTex(S, S, (g) => {
    const img = g.createImageData(S, S);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
        const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
        const l = Math.hypot(dx, dy, 1);
        const k = (y * S + x) * 4;
        img.data[k] = ((-dx / l) * 0.5 + 0.5) * 255;
        img.data[k + 1] = ((dy / l) * 0.5 + 0.5) * 255;
        img.data[k + 2] = ((1 / l) * 0.5 + 0.5) * 255;
        img.data[k + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
  }, { repeat: [1, 1] });
  t.colorSpace = THREE.NoColorSpace;
  return t;
}
const dirtNormal = detailNormal(dirtDetail, 2.6);
const grassNormal = detailNormal(grassDetail, 1.4);
// 노멀맵도 잔결과 같은 칸에 놓습니다(그림은 하나를 같이 쓰고 반복 값만 다름).
function addBump(mat, normal, scale, k) {
  const t = normal.clone();
  t.repeat.copy(mat.map.repeat).multiplyScalar(scale);
  mat.normalMap = t;
  mat.normalScale.set(k, k);
}
// 표준 재질의 기본 그림(map) 위에 잔결 텍스처를 곱합니다. scale 은 vMapUv 한 칸에 잔결이 몇 번 반복되는지, k 는 세기.
// 값은 uniform 으로 넘겨 잔디·흙·트랙이 셰이더 프로그램 하나를 같이 씁니다(처음 그릴 때 컴파일 시간을 줄임).
function addDetail(mat, tex, scale, k) {
  if (tex === dirtDetail) addBump(mat, dirtNormal, scale, 1.4);
  else addBump(mat, grassNormal, scale, 0.8);
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uDetail = { value: tex };
    sh.uniforms.uDetailS = { value: scale };
    sh.uniforms.uDetailK = { value: k };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <map_pars_fragment>', '#include <map_pars_fragment>\nuniform sampler2D uDetail;\nuniform float uDetailS;\nuniform float uDetailK;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        { vec3 dt = texture2D(uDetail, vMapUv * uDetailS).rgb * 2.0; diffuseColor.rgb *= mix(vec3(1.0), dt, uDetailK); }`);
  };
  mat.customProgramCacheKey = () => 'bb-detail';
  return surface(mat, `
    float flecks = dot(grain, vec3(.23,.2,.12)) + dot(weather, vec3(.12,.12,.08));
    float poolDist = min(length(p - vec2(0.,16.)), length(abs(p) - vec2(42.,63.)));
    float spill = smoothstep(13.,59.,poolDist);
    diffuseColor.rgb *= (1.13 - .31*spill + flecks);
    diffuseColor.rgb *= mix(vec3(1.04,1.,.94),vec3(.9,.98,1.07),spill);
  `);
}


const adTex = canvasTex(2048, 96, (g, w, h) => {
  const ads = [
    ['#0f2747', '#ffd23a', 'PHONE CONTROLLER GAMES'],
    ['#c8202f', '#ffffff', 'HOME RUN DERBY'],
    ['#f2efe6', '#0f2747', 'SWING YOUR PHONE'],
    ['#1f6f4a', '#ffffff', 'QR 찍고 바로 참가']
  ];
  const pw = w / ads.length;
  ads.forEach(([bg, fg, text], i) => {
    g.fillStyle = bg;
    g.fillRect(i * pw, 0, pw, h);
    g.fillStyle = fg;
    g.font = '800 46px "Pretendard Variable", Pretendard, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, i * pw + pw / 2, h / 2 + 2);
    g.fillStyle = 'rgba(0,0,0,.35)';
    g.fillRect(i * pw, 0, 3, h);
  });
}, { repeat: [1, 1] });


const glowTex = canvasTex(128, 128, (g, w, h) => {
  const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.25, 'rgba(255,250,230,.55)');
  r.addColorStop(1, 'rgba(255,250,230,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, w, h);
});

const blobTex = canvasTex(128, 128, (g, w, h) => {
  const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  r.addColorStop(0, 'rgba(0,0,0,.55)');
  r.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, w, h);
});

const lampTex = canvasTex(256, 128, (g, w, h) => {
  g.fillStyle = '#20252e';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < 4; j++) {
      const x = 16 + i * 30;
      const y = 16 + j * 30;
      const r = g.createRadialGradient(x + 10, y + 10, 0, x + 10, y + 10, 13);
      r.addColorStop(0, '#ffffff');
      r.addColorStop(0.6, '#fff4cf');
      r.addColorStop(1, '#3a3a30');
      g.fillStyle = r;
      g.fillRect(x, y, 22, 22);
    }
  }
});

// ---------- 재질 ----------
const std = (color, roughness = 0.7, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra });

// 바닥에 겹쳐 까는 평면들이 깜빡이지 않게 순서를 줍니다.
function flat(mat, order) {
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -order;
  mat.polygonOffsetUnits = -order * 4;
  return mat;
}

function shapeXZ(points, holes = []) {
  const s = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)));
  for (const h of holes) s.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z))));
  const geo = new THREE.ShapeGeometry(s, 24);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function stripGeometry(cols, rows, fn) {
  // fn(i, j) -> [x, y, z, u, v]
  const pos = [];
  const uv = [];
  const idx = [];
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const p = fn(i, j);
      pos.push(p[0], p[1], p[2]);
      uv.push(p[3], p[4]);
    }
  }
  for (let i = 0; i < cols - 1; i++) {
    for (let j = 0; j < rows - 1; j++) {
      const a = i * rows + j;
      const b = (i + 1) * rows + j;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// ---------- 장면 ----------
export function createScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog('#18284a', 170, 560);
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 1500);

  // 하늘
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(900, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {},
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: `varying vec3 vP;
        void main(){
          float h = clamp(vP.y, -0.1, 1.0);
          vec3 top = vec3(0.012, 0.025, 0.07);
          vec3 mid = vec3(0.05, 0.09, 0.2);
          vec3 hor = vec3(0.16, 0.18, 0.34);
          vec3 c = mix(hor, mid, smoothstep(0.0, 0.18, h));
          c = mix(c, top, smoothstep(0.18, 0.75, h));
          gl_FragColor = vec4(c, 1.0);
        }`
    })
  );
  scene.add(sky);
  {
    const n = 1400;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(0.15 + Math.random() * 0.85);
      pos.set([Math.sin(ph) * Math.cos(th) * 850, Math.cos(ph) * 850, Math.sin(ph) * Math.sin(th) * 850], i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    scene.add(new THREE.Points(geo, new THREE.PointsMaterial({ color: '#cfd8ff', size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.7 })));
  }

  // 빛
  // 주변광: 밤 경기장 환경 맵(헬멧·방망이·가죽에 비치는 조명탑). 반구광은 그만큼 줄입니다.
  scene.environment = makeEnvironment(renderer);
  scene.environmentIntensity = 0.55;
  scene.add(new THREE.HemisphereLight('#a9bfff', '#24432a', 0.5));
  const key = new THREE.DirectionalLight('#fff3dc', 2.6);
  key.position.set(-30, 70, -40);
  key.target.position.set(0, 0, 12);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -28;
  key.shadow.camera.right = 28;
  key.shadow.camera.top = 30;
  key.shadow.camera.bottom = -14;
  key.shadow.camera.near = 20;
  key.shadow.camera.far = 160;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  scene.add(key, key.target);
  const fill = new THREE.DirectionalLight('#cfe0ff', 0.9);
  fill.position.set(40, 50, 80);
  scene.add(fill);

  // 바닥 잔디
  const grass = new THREE.Mesh(new THREE.PlaneGeometry(900, 900).rotateX(-Math.PI / 2), addDetail(std('#ffffff', 0.95, { map: grassTex }), grassDetail, 14, 0.55));
  grass.receiveShadow = true;
  scene.add(grass);

  // 펜스 앞 경고 트랙
  {
    const cols = 61;
    const geo = stripGeometry(cols, 2, (i, j) => {
      const deg = -46 + (92 * i) / (cols - 1);
      const r = fenceDist(deg) - (j ? 0 : 4.6);
      const p = onArc(deg, r, 0.02);
      return [p.x, p.y, p.z, p.x * 0.2, p.z * 0.2];
    });
    const m = new THREE.Mesh(geo, flat(addDetail(std('#ffffff', 0.95, { map: trackTex }), dirtDetail, 30, 0.6), 1));
    m.receiveShadow = true;
    scene.add(m);
  }

  // 마운드를 중심으로 흙 경계를 휘어 1·2·3루까지 잇는다.
  {
    const pts = [];
    for (let d = -76; d <= 76; d += 2) {
      pts.push([29 * Math.sin(d * RD), 18.44 + 29 * Math.cos(d * RD)]);
    }
    pts.push([21.65, 18.1]);
    // 홈 쪽 둥근 끝
    for (let d = 78; d <= 282; d += 6) pts.push([4.2 * Math.sin(d * RD), 4.2 * Math.cos(d * RD)]);
    pts.push([-21.65, 18.1]);
    const m = new THREE.Mesh(shapeXZ(pts), flat(addDetail(std('#ffffff', 0.95, { map: dirtTex }), dirtDetail, 10, 0.7), 1));
    m.position.y = 0.02;
    m.receiveShadow = true;
    scene.add(m);
    // 내야 잔디 (모서리를 깎은 다이아몬드)
    const ig = shapeXZ([[0, 4.2], [-15.6, 19.4], [-14.2, 21.4], [0, 34.6], [14.2, 21.4], [15.6, 19.4]]);
    const im = new THREE.Mesh(ig, flat(addDetail(std('#ffffff', 0.95, { map: infieldGrassTex }), grassDetail, 14, 0.55), 2));
    im.position.y = 0.03;
    im.receiveShadow = true;
    scene.add(im);
    // 베이스 주변 흙 원
    // 원 uv 는 지름 5.6m 가 0~1 이고 흙 그림은 0.12 배라, 잔결 한 칸이 0.8m 쯤 되게 맞춥니다.
    const ringMat = flat(addDetail(std('#ffffff', 0.95, { map: dirtTex }), dirtDetail, 56, 0.7), 3);
    for (const [x, z] of [[-19.4, 19.4], [19.4, 19.4], [0, 38.8]]) {
      const c = new THREE.Mesh(new THREE.CircleGeometry(2.8, 40).rotateX(-Math.PI / 2), ringMat);
      c.position.set(x, 0.04, z);
      c.receiveShadow = true;
      scene.add(c);
    }
  }

  // 분필 선
  const chalk = std('#f4f2ea', 0.9, { emissive: '#404040' });
  const chalkLine = (a, b, w = 0.09) => {
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, len).rotateX(-Math.PI / 2), flat(chalk.clone(), 4));
    m.position.set((a.x + b.x) / 2, 0.05, (a.z + b.z) / 2);
    m.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
    m.receiveShadow = true;
    scene.add(m);
  };
  chalkLine(new THREE.Vector3(0.25, 0, 0.25), onArc(45, fenceDist(45)));
  chalkLine(new THREE.Vector3(-0.25, 0, 0.25), onArc(-45, fenceDist(45)));
  for (const s of [1, -1]) {
    const x0 = s * 0.45;
    const x1 = s * 1.67;
    const V3 = (x, z) => new THREE.Vector3(x, 0, z);
    chalkLine(V3(x0, -0.92), V3(x0, 0.92), 0.07);
    chalkLine(V3(x1, -0.92), V3(x1, 0.92), 0.07);
    chalkLine(V3(x0, 0.92), V3(x1, 0.92), 0.07);
    chalkLine(V3(x0, -0.92), V3(x1, -0.92), 0.07);
  }

  // 홈플레이트, 베이스, 마운드
  {
    scene.add(makePlate());
    scene.add(makeBases([[-19.4, 19.4], [19.4, 19.4], [0, 38.8]]));
    const mound = makeMound(dirtTex);
    addDetail(mound.material, dirtDetail, 3.85, 0.7);
    mound.position.set(0, 0.0, 18.44);
    scene.add(mound);
    const rubber = makeRubber();
    rubber.position.set(0, 0.255, 18.44);
    scene.add(rubber);
  }

  // 펜스
  {
    const cols = 91;
    const wall = stripGeometry(cols, 2, (i, j) => {
      const deg = -45 + (90 * i) / (cols - 1);
      const p = onArc(deg, fenceDist(deg), j ? 3.0 : 0);
      return [p.x, p.y, p.z, i / 6, j];
    });
    const wm = new THREE.Mesh(wall, std('#ffffff', 0.8, { side: THREE.DoubleSide, map: fenceTexture() }));
    wm.receiveShadow = true;
    scene.add(wm);
    const curve = new THREE.CatmullRomCurve3(Array.from({ length: 31 }, (_, i) => onArc(-45 + i * 3, fenceDist(-45 + i * 3) - 0.05, 3.02)));
    scene.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 120, 0.07, 6), std('#ffd23a', 0.5, { emissive: '#7a5a00' })));
    // 거리 표시
    for (const deg of [-45, -24, 0, 24, 45]) {
      const d = Math.round(fenceDist(deg));
      const tex = canvasTex(256, 128, (g, w, h) => {
        g.clearRect(0, 0, w, h);
        g.fillStyle = '#ffffff';
        g.font = '400 104px Anton, Impact, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(String(d), w / 2, h / 2 + 4);
      });
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 1.7), new THREE.MeshBasicMaterial({ map: tex, transparent: true, fog: true }));
      const p = onArc(deg, fenceDist(deg) - 0.08, 1.6);
      sign.position.copy(p);
      sign.rotation.y = Math.atan2(-p.x, -p.z);
      scene.add(sign);
    }
    // 폴대
    const FP = makeFoulPoles([1, -1].map((s) => onArc(45 * s, fenceDist(45))));
    scene.add(FP.pole, FP.net);
  }

  // 관중석: 외야 펜스에서 시작해 파울 라인 뒤로 홈 근처까지 감싸는 그릇 모양
  const standRin = (deg) => {
    const a = Math.abs(deg);
    if (a <= 45) return fenceDist(deg) + 0.7;
    const u = (a - 45) / 37;
    return fenceDist(45) + 0.7 - (fenceDist(45) - 27) * (1 - Math.pow(1 - u, 1.6));
  };
  // 관중 그림은 한 번 굽고 외야 그릇·백스톱이 같이 씁니다.
  const crowdTile = bakeCrowd(renderer, { colours: ['#b94848', '#dedee0', '#3c6aa9', '#d1a954', '#1e3557', '#b26245', '#90b0cc', '#2f2f38', '#823d5a', '#4b7858'] });
  const BOWL_COLS = 83;
  const bowlDeg = (i) => -82 + (164 * i) / (BOWL_COLS - 1);
  // 가로 uv 는 실제 둘레 길이(가운데 0)로 줍니다. 파울 라인 쪽은 반지름이 작아 고정 반지름으로 재면 그림이 눌립니다.
  const arcAt = (off) => {
    const out = new Float32Array(BOWL_COLS);
    const mid = (BOWL_COLS - 1) / 2;
    for (let i = mid + 1; i < BOWL_COLS; i++) {
      const d0 = bowlDeg(i - 1);
      const d1 = bowlDeg(i);
      const r = standRin((d0 + d1) / 2) + off;
      out[i] = out[i - 1] + (d1 - d0) * RD * r;
      out[BOWL_COLS - 1 - i] = -out[i];
    }
    return out;
  };
  function bowl(prof, uPerM, vAt, mat) {
    const arcs = arcAt((prof[0][0] + prof[prof.length - 1][0]) / 2);
    const geo = stripGeometry(BOWL_COLS, prof.length, (i, j) => {
      const deg = bowlDeg(i);
      const r = standRin(deg) + prof[j][0];
      const p = onArc(deg, r, prof[j][1]);
      return [p.x, p.y, p.z, arcs[i] * uPerM, vAt[j]];
    });
    const m = new THREE.Mesh(geo, mat);
    m.receiveShadow = true;
    scene.add(m);
    return m;
  }
  {
    // 앞벽은 광고판, 그 위로 관중, 맨 뒤는 어두운 벽
    // 가로 uv 는 안에서 보면 오른쪽에서 왼쪽으로 커지므로 음수로 줘야 글씨가 뒤집히지 않습니다.
    bowl([[0, 0.05], [0, 4.2]], -1 / 96, [0, 1], new THREE.MeshBasicMaterial({ map: adTex, side: THREE.DoubleSide, color: new THREE.Color(0.85, 0.85, 0.85) }));
    bowl([[0, 4.2], [1.4, 4.2]], 0, [0, 1], std('#1b2638', 0.8, { side: THREE.DoubleSide }));
    // 한 사람이 가로 0.55m 쯤 되게 맞춥니다.
    // 관중: 공통 키트 관중을 계단 관람석에 앉혀 한 번 구운 그림(props.js bakeCrowd)을 비탈에 바릅니다.
    bowl([[1.4, 4.2], [26, 16.5]], 1 / crowdTile.tileW, [0, Math.hypot(24.6, 12.3) / crowdTile.tileL], new THREE.MeshLambertMaterial({ map: crowdTile.texture, emissive: '#ffffff', emissiveMap: crowdTile.texture, emissiveIntensity: 0.19, side: THREE.DoubleSide }));
    // 맨 위 통로와 스위트 층 벽: 띠 전광판, 불 켜진 유리창, 외벽 판(props.js fasciaTextures)
    const FA = fasciaTextures();
    bowl([[26, 16.5], [27.5, 16.5], [27.5, 24]], FA.uPerM, [0, FA.v, 1], new THREE.MeshStandardMaterial({ map: FA.map, emissiveMap: FA.emissiveMap, emissive: '#ffffff', emissiveIntensity: 0.9, roughness: 0.45, metalness: 0.25, side: THREE.DoubleSide }));
    // 관중석 앞 벽(파울 지역 쪽)
    const lip = new THREE.CatmullRomCurve3(Array.from({ length: 42 }, (_, i) => onArc(-82 + i * 4, standRin(-82 + i * 4) - 0.1, 4.25)));
    scene.add(new THREE.Mesh(new THREE.TubeGeometry(lip, 200, 0.1, 6), std('#2b3a55', 0.6)));
    // 지붕 테두리 불빛
    const rim = new THREE.CatmullRomCurve3(Array.from({ length: 42 }, (_, i) => onArc(-82 + i * 4, standRin(-82 + i * 4) + 27.6, 24.1)));
    scene.add(new THREE.Mesh(new THREE.TubeGeometry(rim, 240, 0.25, 6), new THREE.MeshBasicMaterial({ color: '#9fd0ff', toneMapped: false })));
  }

  // 계단과 난간을 관중석의 실제 경사에 맞춰 방사형으로 배치한다.
  const stairs = new Structure();
  for (let deg = -78; deg < 80; deg += 12) {
    const yaw = deg * RD;
    for (let i = 0; i < 30; ++i) {
      const r = standRin(deg) + 1.81 + i * .82;
      const p = onArc(deg, r, 4.42 + i * .41);
      stairs.box(0x535962, p.x, p.y, p.z, 1.52, .55, .83, yaw);
      if (i % 3 === 0) {
        const f = onArc(deg, r - .43);
        stairs.lamp(0xffdc9a, f.x, p.y + .17, f.z, .51, .065, .07, yaw);
        stairs.pole(0x9eaab3, p.x, p.y + .69, p.z, .045, 1.05);
      }
    }
    const mid = onArc(deg, standRin(deg) + 13.7);
    stairs.beam(0xbfc9d3, mid.x, 11.64, mid.z, .085, .09, 27.5, yaw, -Math.atan(.5));
  }
  // 복층 경계의 띠 광고판과 경관등은 외야 펜스의 실제 곡률을 따라간다.
  for (let d = -82; d < 82; d += 2) {
    const a = onArc(d, standRin(d) + 13.4);
    const b = onArc(d + 2, standRin(d + 2) + 13.4);
    const x = (a.x + b.x) / 2, z = (a.z + b.z) / 2;
    const yaw = Math.atan2(a.z - b.z, b.x - a.x);
    const w = a.distanceTo(b);
    stairs.box(0x142436, x, 10.57, z, w + .08, 1.2, .34, yaw);
    stairs.lamp(d % 8 === 0 ? 0xb68d53 : 0x4587ab, x, 10.67, z, w*.94, .18, .4, yaw);
    stairs.beam(0x90a0b4, x, 11.23, z, w + .08, .13, .4, yaw);
  }
  stairs.build(scene, 'Outfield concourse');
  // 백스톱: 홈 뒤 파울 지역을 두르는 쿠션 벽, 낮은 관람석(구운 관중), 뒷벽, 홈 뒤 그물.
  // 타구를 따라가는 카메라가 홈 뒤로 물러날 때 걸리지 않게 낮게 둡니다(관람석 끝 6.6m, 뒷벽 8.5m).
  {
    const COLS = 61;
    const d0 = 82;
    const d1 = 278;
    const degAt = (i) => d0 + ((d1 - d0) * i) / (COLS - 1);
    const rAt = (deg) => {
      const u = Math.min(1, Math.abs(deg - 180) / 98);
      return 18 + 9 * u * u * (3 - 2 * u);
    };
    const arcs = new Float32Array(COLS);
    for (let i = 1; i < COLS; i++) arcs[i] = arcs[i - 1] + ((degAt(i) - degAt(i - 1)) * RD) * (rAt(degAt(i)) + 3);
    const ring = (prof, uPerM, vAt, mat) => {
      const geo = stripGeometry(COLS, prof.length, (i, j) => {
        const deg = degAt(i);
        const p = onArc(deg, rAt(deg) + prof[j][0], prof[j][1]);
        return [p.x, p.y, p.z, arcs[i] * uPerM, vAt[j]];
      });
      const m = new THREE.Mesh(geo, mat);
      m.receiveShadow = true;
      scene.add(m);
      return m;
    };
    ring([[0, 0], [0, 3.2]], 1 / 11, [0, 1], std('#ffffff', 0.8, { side: THREE.DoubleSide, map: fenceTexture('#1b2c4f') }));
    ring([[0, 3.2], [0.8, 3.2]], 0, [0, 1], std('#1b2638', 0.8, { side: THREE.DoubleSide }));
    ring([[0.8, 3.2], [7.5, 6.6]], 1 / crowdTile.tileW, [0, Math.hypot(6.7, 3.4) / crowdTile.tileL], new THREE.MeshLambertMaterial({ map: crowdTile.texture, emissive: '#ffffff', emissiveMap: crowdTile.texture, emissiveIntensity: 0.19, side: THREE.DoubleSide }));
    ring([[7.5, 6.6], [7.5, 8.5], [8.5, 8.5]], 0, [0, 0.5, 1], std('#121a28', 0.8, { side: THREE.DoubleSide }));
    const lip = new THREE.CatmullRomCurve3(Array.from({ length: 25 }, (_, i) => { const d = d0 + (i * (d1 - d0)) / 24; return onArc(d, rAt(d) - 0.05, 3.25); }));
    scene.add(new THREE.Mesh(new THREE.TubeGeometry(lip, 160, 0.09, 8), std('#ffd23a', 0.45, { emissive: '#5a4400' })));
    // 홈 뒤 그물(150°~210°): 3.2m~8m, 기둥 7개
    const net = canvasTex(64, 64, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      g.strokeStyle = 'rgba(30,32,36,.9)';
      g.lineWidth = 2;
      g.strokeRect(0, 0, w, h);
    });
    net.wrapS = net.wrapT = THREE.RepeatWrapping;
    net.repeat.set(1, 1);
    const NC = 25;
    const nd = (i) => 150 + (60 * i) / (NC - 1);
    const ngeo = stripGeometry(NC, 2, (i, j) => {
      const deg = nd(i);
      const p = onArc(deg, rAt(deg) - 0.3, j ? 8 : 3.3);
      return [p.x, p.y, p.z, (i / (NC - 1)) * 160, j * 40];
    });
    scene.add(new THREE.Mesh(ngeo, new THREE.MeshBasicMaterial({ map: net, transparent: true, depthWrite: false, side: THREE.DoubleSide, alphaTest: 0.02 })));
    const posts = [];
    for (let i = 0; i <= 6; i++) {
      const deg = 150 + i * 10;
      const c = new THREE.CylinderGeometry(0.07, 0.08, 5, 10);
      const p = onArc(deg, rAt(deg) - 0.3, 5.7);
      c.translate(p.x, p.y, p.z);
      posts.push(c);
    }
    const top = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 13 }, (_, i) => { const d = 150 + i * 5; return onArc(d, rAt(d) - 0.3, 8.0); })), 60, 0.04, 6);
    scene.add(new THREE.Mesh(mergeGeometries([...posts.map((g) => g.toNonIndexed()), top.toNonIndexed()].map((g) => { g.deleteAttribute('uv'); return g; })), new THREE.MeshStandardMaterial({ color: '#2a3140', roughness: 0.4, metalness: 0.6 })));
  }

  // 조명탑
  {
    const degs = [-62, -28, 28, 62];
    const bases = degs.map((deg) => onArc(deg, standRin(deg) + 31, 0));
    const steelMat = new THREE.MeshStandardMaterial({ color: '#2a3140', roughness: 0.45, metalness: 0.6 });
    const lampMat = new THREE.MeshBasicMaterial({ map: lampTex, toneMapped: false, color: new THREE.Color(2.2, 2.1, 1.8) });
    const T = makeLightTowers(bases, new THREE.Vector3(0, 0, 30), lampMat, steelMat);
    scene.add(T.steel, T.lamps);
    for (const p of T.glowAt) {
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#fff2cc', transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      glow.scale.set(34, 34, 1);
      glow.position.copy(p);
      scene.add(glow);
    }
  }

  // 전광판
  const boardCanvas = document.createElement('canvas');
  boardCanvas.width = 1024;
  boardCanvas.height = 448;
  const boardTex = new THREE.CanvasTexture(boardCanvas);
  boardTex.colorSpace = THREE.SRGBColorSpace;
  {
    const z = standRin(0) + 31;
    const F = makeBoardFrame(z, new THREE.MeshStandardMaterial({ color: '#161b25', roughness: 0.4, metalness: 0.55 }));
    scene.add(F.steel, F.plate);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(34, 14.9), new THREE.MeshBasicMaterial({ map: boardTex, toneMapped: false, color: new THREE.Color(1.25, 1.25, 1.25) }));
    screen.position.set(0, 30, z - 0.72);
    screen.rotation.y = Math.PI;
    scene.add(screen);
  }
  function drawBoard(info) {
    const g = boardCanvas.getContext('2d');
    const w = boardCanvas.width;
    const h = boardCanvas.height;
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#0b1426');
    bg.addColorStop(1, '#13233f');
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    // LED 격자
    g.fillStyle = 'rgba(0,0,0,.18)';
    for (let x = 0; x < w; x += 4) g.fillRect(x, 0, 1, h);
    for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 1);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (info.big) {
      g.fillStyle = info.color || '#ffd23a';
      g.font = '400 190px Anton, Impact, sans-serif';
      g.fillText(info.big, w / 2, h * 0.42, w - 60);
      g.fillStyle = '#ffffff';
      g.font = '400 70px Anton, Impact, sans-serif';
      g.fillText(info.sub || '', w / 2, h * 0.8);
    } else {
      g.fillStyle = '#ffd23a';
      g.font = '400 64px Anton, Impact, sans-serif';
      g.fillText(info.title || 'HOME RUN DERBY', w / 2, 70, w - 60);
      g.fillStyle = info.color || '#ffffff';
      g.font = '800 150px "Pretendard Variable", Pretendard, sans-serif';
      g.fillText(info.name || 'PLAY BALL', w / 2, h * 0.52, w - 60);
      g.fillStyle = '#c9d6ea';
      g.font = '600 52px "Pretendard Variable", Pretendard, sans-serif';
      g.fillText(info.sub || '', w / 2, h * 0.84);
    }
    boardTex.needsUpdate = true;
  }
  drawBoard({ name: 'PLAY BALL', sub: 'QR을 찍고 참가하세요' });

  // 선수들(공통 사람 키트). 색이 바뀔 때마다 새로 만들면 경기 중에 멈칫하니, 색별로 만들어 두고 보이기만 바꿉니다.
  // 투수는 기본 회색 유니폼이고, 투타 대결에서는 던지는 사람 색으로 바꿉니다.
  const hash = (str) => [...String(str)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const sockOf = (color) => `#${new THREE.Color(color).multiplyScalar(0.55).getHexString()}`;
  const pitcherCache = new Map();
  let pitcher = null;
  let pitcherColor;
  function setPitcher(color) {
    const want = color || null;
    if (pitcher && want === pitcherColor) return;
    pitcherColor = want;
    if (pitcher) pitcher.frame.visible = false;
    const key = want || 'default';
    pitcher = pitcherCache.get(key);
    if (!pitcher) {
      pitcher = makePlayer(want
        ? { kind: 'pitcher', tier: 'mid', seed: 40 + (hash(want) % 50), color: want, cap: want, socks: sockOf(want), number: 1 + (hash(want) % 60) }
        : { kind: 'pitcher', tier: 'mid', seed: 41, color: '#b9bec7', cap: '#1d2e4f', socks: '#1d2e4f', accent: '#1d2e4f', number: 21, numberColor: '#1d2e4f' });
      pitcher.frame.position.set(0, 0.25, 18.6);
      pitcher.frame.rotation.y = Math.PI;
      scene.add(pitcher.frame);
      pitcherCache.set(key, pitcher);
    }
    pitcher.frame.visible = true;
    pitcher.frame.updateMatrixWorld(true);
    pitcher.look(new THREE.Vector3(0, 0.9, 0));
  }
  setPitcher(null);

  const batterCache = new Map();
  let batter = null;
  function setBatter(color) {
    if (batter) batter.frame.visible = false;
    batter = batterCache.get(color);
    if (!batter) {
      batter = makePlayer({ kind: 'batter', tier: 'hero', seed: 7 + (hash(color) % 90), color, socks: sockOf(color), number: 10 + (hash(color) % 80) });
      batter.frame.position.set(0.98, 0, 0.02);
      batter.frame.rotation.y = -Math.PI / 2;
      scene.add(batter.frame);
      batterCache.set(color, batter);
    }
    batter.frame.visible = true;
    batter.frame.updateMatrixWorld(true);
  }
  // 첫 타자(1P 색)는 처음 열 때 바로 만들지 않고 조금 뒤 한가할 때 만듭니다(hero 단계 얼굴 굽기·셰이더 준비가 방 코드 뜨는 것을 늦추지 않게).
  // 그 전에 게임이 setBatter 를 부르면 그때 만들어집니다(그림 틀은 batter 가 없으면 타자를 건너뜀).
  setTimeout(() => {
    const warm = () => { if (!batter) setBatter('#ff5a5f'); };
    if (window.requestIdleCallback) window.requestIdleCallback(warm, { timeout: 1500 });
    else warm();
  }, 1500);

  const fielders = FIELD_SPOTS.map(([x, z], i) => {
    const p = makePlayer({ kind: 'fielder', tier: 'mid', seed: 60 + i * 7, color: '#1f3a66', cap: '#1f3a66', socks: '#14284a', number: [3, 4, 6, 5, 7, 8, 9][i] });
    const f = { p, frame: p.frame, home: new THREE.Vector3(x, 0, z), run: null, running: false };
    f.frame.position.copy(f.home);
    f.frame.rotation.y = Math.atan2(-x, -z);
    scene.add(f.frame);
    f.frame.updateMatrixWorld(true);
    p.look(new THREE.Vector3(0, 1, 0));
    return f;
  });

  // Team defenders share the existing rigs. A ground ring identifies each position.
  const rings=fielders.slice(0,4).map(()=> {
    const ring=new THREE.Mesh(new THREE.RingGeometry(1.32,1.47,42),new THREE.MeshBasicMaterial({
      color:0x56cbff,transparent:true,opacity:.86,depthWrite:false,toneMapped:false,side:THREE.DoubleSide
    }));
    ring.rotation.x=-Math.PI/2; ring.visible=false; scene.add(ring);
    return ring;
  });
  const runnersInPlay=[];
  function movePlayer(f,v,dt){
    const p=f.p;
    if(v.running!==f.running){
      f.running=v.running;
      p.setRun(v.running);
      p.human.pose(v.running?'run':'idle',undefined,{speed:7.5});
    }
    p.frame.position.set(v.x,0,v.z);
    p.frame.rotation.y=v.running?v.yaw:Math.atan2(-v.x,-v.z);
    if(v.running)p.human.update(dt); else p.apply(v.holding?CATCH:READY,dt);
  }

  // 투타 대결: 스트라이크 존 테두리와 지나간 공 자리 표시
  const zone = new THREE.Group();
  {
    const mat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.5, depthWrite: false,
      side: THREE.DoubleSide, toneMapped: false });
    const faint = mat.clone();
    faint.opacity = 0.16;
    const t = 0.012;
    const w = ZONE.x * 2;
    const h = ZONE.hi - ZONE.lo;
    const cy = (ZONE.hi + ZONE.lo) / 2;
    const bar = (bw, bh, x, y, m) => {
      const b = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), m);
      b.position.set(x, y, 0.1);
      zone.add(b);
    };
    bar(w + t, t, 0, ZONE.hi, mat);
    bar(w + t, t, 0, ZONE.lo, mat);
    bar(t, h, -ZONE.x, cy, mat);
    bar(t, h, ZONE.x, cy, mat);
    for (const k of [1, 2]) {
      bar(t * 0.6, h, -ZONE.x + (w * k) / 3, cy, faint);
      bar(w, t * 0.6, 0, ZONE.lo + (h * k) / 3, faint);
    }
  }
  zone.visible = false;
  scene.add(zone);
  const markGeo = new THREE.CircleGeometry(0.037, 20);
  const marks = [];
  function markPitch(x, y, color) {
    const m = new THREE.Mesh(markGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false,
      side: THREE.DoubleSide, toneMapped: false }));
    m.position.set(x, y, 0.09);
    zone.add(m);
    marks.push(m);
  }
  function clearMarks() {
    for (const m of marks.splice(0)) {
      zone.remove(m);
      m.material.dispose();
    }
  }

  // 투타 대결 주자. 베이스에서 다음 베이스 쪽으로 조금 나가 섭니다.
  const BASE_SPOTS = [[-19.4, 19.4], [0, 38.8], [19.4, 19.4], [0, 0]];
  const runners = [null, null, null];
  const runnerCache = new Map();
  function setRunners(bases, color) {
    for (let i = 0; i < 3; i++) {
      const want = bases && bases[i] ? color || '#ffffff' : null;
      const cur = runners[i];
      if (cur && cur.color === want) continue;
      if (cur) cur.p.frame.visible = false;
      runners[i] = null;
      if (!want) continue;
      const key = i + ':' + want;
      let p = runnerCache.get(key);
      if (!p) {
        p = makePlayer({ kind: 'runner', tier: 'mid', seed: 90 + i * 5 + (hash(want) % 40), color: want, socks: sockOf(want), number: 2 + ((hash(want) + i * 17) % 90) });
        const [x, z] = BASE_SPOTS[i];
        const [nx, nz] = BASE_SPOTS[i + 1];
        const d = Math.hypot(nx - x, nz - z);
        p.frame.position.set(x + ((nx - x) / d) * 1.8, 0, z + ((nz - z) / d) * 1.8);
        p.frame.rotation.y = Math.atan2(-p.frame.position.x, -p.frame.position.z);
        scene.add(p.frame);
        p.frame.updateMatrixWorld(true);
        p.look(new THREE.Vector3(0, 1.2, 18.4));
        runnerCache.set(key, p);
      }
      p.frame.visible = true;
      runners[i] = { p, color: want };
    }
  }

  // 공
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.05, 40, 28), new THREE.MeshPhysicalMaterial({ map: ballTexture(), roughness: 0.55, sheen: 0.3, sheenRoughness: 0.5 }));
  ball.castShadow = true;
  scene.add(ball);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#ffffff', transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending }));
  halo.scale.set(0.32, 0.32, 1);
  ball.add(halo);
  const ballShadow = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3).rotateX(-Math.PI / 2),
    flat(new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false }), 7));
  scene.add(ballShadow);

  // 타이밍 링(쉬움·보통): 공이 지나갈 자리에 링이 떠서 줄어들고, 공이 닿는 순간 가운데 작은 원과 겹칩니다. 그때 휘두르면 됩니다.
  // 링 두께가 크기와 상관없이 같게 보이도록 평면 위에 셰이더로 그립니다(단위 m).
  const cueMat = new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { uR: { value: 0.5 }, uW: { value: 0.05 }, uC: { value: new THREE.Color('#ffffff') }, uA: { value: 1 }, uSpot: { value: 1 } },
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uR; uniform float uW; uniform vec3 uC; uniform float uA; uniform float uSpot; varying vec2 vP;
      void main(){
        float d = length(vP);
        float aa = fwidth(d) * 1.3;
        float ring = 1.0 - smoothstep(uW * 0.5 - aa, uW * 0.5 + aa, abs(d - uR));
        float spot = (1.0 - smoothstep(0.011 - aa, 0.011 + aa, abs(d - 0.085))) * uSpot;
        float glow = exp(-pow((d - uR) / (uW * 2.4), 2.0)) * 0.32;
        float a = max(max(ring, spot), glow) * uA;
        if (a < 0.004) discard;
        gl_FragColor = vec4(uC, a);
      }`
  });
  const cue = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.4), cueMat);
  cue.renderOrder = 30;
  cue.visible = false;
  scene.add(cue);
  const cueWhite = new THREE.Color('#ffffff');
  const cueGold = new THREE.Color('#ffd23a');

  // 타구 궤적
  const trailMat = new LineMaterial({ color: '#ffffff', linewidth: 5, transparent: true, opacity: 0.85, toneMapped: false });
  let trail = null;
  const landMark = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.3, 32).rotateX(-Math.PI / 2),
    flat(new THREE.MeshBasicMaterial({ color: '#ffd23a', transparent: true, opacity: 0.9, toneMapped: false }), 8));
  landMark.visible = false;
  scene.add(landMark);

  function startHit(path, opts) {
    if (trail) {
      scene.remove(trail);
      trail.geometry.dispose();
    }
    const flatPts = [];
    for (let i = 0; i < path.length; i += 2) flatPts.push(path[i][0], path[i][1], path[i][2]);
    const geo = new LineGeometry();
    geo.setPositions(flatPts);
    trailMat.color.set(opts.color || '#ffffff');
    trail = new Line2(geo, trailMat);
    trail.computeLineDistances();
    trail.geometry.instanceCount = 0;
    trail.userData.n = flatPts.length / 3;
    scene.add(trail);
    // 떨어질 곳에 가장 가까운 야수가 달려갑니다.
    const last = path[path.length - 1];
    const land = new THREE.Vector3(last[0], 0, last[2]);
    if (!opts.manual && !opts.homer && !opts.foul) {
      let best = null;
      for (const f of fielders) {
        const d = f.home.distanceTo(land);
        if (!best || d < best.d) best = { f, d };
      }
      if (best) best.f.run = { to: land, t0: performance.now() };
    }
  }
  function clearHit() {
    if (trail) {
      scene.remove(trail);
      trail.geometry.dispose();
      trail = null;
    }
    landMark.visible = false;
    for (const f of fielders) {
      f.run = null;
      if (f.running) {
        f.running = false;
        f.p.setRun(false);
        f.p.human.pose('idle');
      }
      f.frame.position.copy(f.home);
      f.frame.rotation.y = Math.atan2(-f.home.x, -f.home.z);
    }
  }

  // 불꽃놀이
  const FW = 1600;
  const fwPos = new Float32Array(FW * 3);
  const fwCol = new Float32Array(FW * 3);
  const fwVel = new Float32Array(FW * 3);
  const fwLife = new Float32Array(FW);
  const fwGeo = new THREE.BufferGeometry();
  fwGeo.setAttribute('position', new THREE.BufferAttribute(fwPos, 3));
  fwGeo.setAttribute('color', new THREE.BufferAttribute(fwCol, 3));
  const fw = new THREE.Points(fwGeo, new THREE.PointsMaterial({ size: 1.4, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, map: glowTex, toneMapped: false, fog: false }));
  fw.frustumCulled = false;
  scene.add(fw);
  let fwNext = 0;
  const fwQueue = [];
  function fireworks(color) {
    const palette = [color || '#ffd23a', '#ffd23a', '#ffffff', '#ff5a5f', '#3ab4ff', '#5ee07a'];
    for (let b = 0; b < 7; b++) fwQueue.push({ at: performance.now() + b * 260, col: new THREE.Color(palette[b % palette.length]) });
  }
  function burst(col) {
    const c = new THREE.Vector3((Math.random() - 0.5) * 120, 45 + Math.random() * 35, 120 + Math.random() * 60);
    for (let i = 0; i < 180; i++) {
      const k = fwNext;
      fwNext = (fwNext + 1) % FW;
      const v = new THREE.Vector3().randomDirection().multiplyScalar(9 + Math.random() * 7);
      fwPos.set([c.x, c.y, c.z], k * 3);
      fwVel.set([v.x, v.y, v.z], k * 3);
      fwCol.set([col.r * 2, col.g * 2, col.b * 2], k * 3);
      fwLife[k] = 1;
    }
  }
  function updateFireworks(dt, now) {
    while (fwQueue.length && fwQueue[0].at <= now) burst(fwQueue.shift().col);
    for (let k = 0; k < FW; k++) {
      if (fwLife[k] <= 0) continue;
      fwLife[k] -= dt * 0.55;
      fwVel[k * 3 + 1] -= 6 * dt;
      for (let a = 0; a < 3; a++) {
        fwVel[k * 3 + a] *= 1 - 1.2 * dt;
        fwPos[k * 3 + a] += fwVel[k * 3 + a] * dt;
      }
      const l = Math.max(0, fwLife[k]);
      if (l <= 0) fwPos[k * 3 + 1] = -999;
      fwCol[k * 3] *= 0.995;
      fwCol[k * 3 + 1] *= 0.993;
      fwCol[k * 3 + 2] *= 0.993;
    }
    fwGeo.attributes.position.needsUpdate = true;
    fwGeo.attributes.color.needsUpdate = true;
  }

  // 화면 효과
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.55, 0.86);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    trailMat.resolution.set(w, h);
  }
  window.addEventListener('resize', resize);
  resize();

  // 카메라
  const camPos = new THREE.Vector3(60, 40, -40);
  const camLook = new THREE.Vector3(0, 0, 50);
  const tPos = new THREE.Vector3();
  const tLook = new THREE.Vector3();
  let tFov = 32;
  // 화면 비율이 좁으면 조금 물러납니다.
  const pitchPos = () => {
    const narrow = Math.max(0, 1.6 - camera.aspect);
    return new THREE.Vector3(-0.8 - narrow * 0.3, 2.7 + narrow * 0.5, -9.5 - narrow * 3);
  };
  const PITCH_LOOK = new THREE.Vector3(0.3, 1.2, 18);
  // 개발용: ?cam=x,y,z,lx,ly,lz[,fov] 로 카메라를 고정해 같은 자리에서 모형을 비교합니다. 없으면 아무것도 바뀌지 않습니다.
  const camArg = (new URLSearchParams(location.search).get('cam') || '').split(',').map(Number);
  const DBG_CAM = (camArg.length === 6 || camArg.length === 7) && camArg.every(Number.isFinite) ? camArg : null;

  let last = performance.now();
  let followY = 0;
  const batterLook = new THREE.Vector3();
  let swingY = 0.98; // 공이 홈플레이트에 들어오는 높이(방망이 그림 맞추기용)

  function frame(now, v) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    // 투수
    const pp = v.pitchP == null ? 0 : v.pitchP;
    const breath = Math.sin(now / 700) * 0.01;
    const ppose = lerpPose(PITCH_KEYS, pp);
    ppose.hipY += breath;
    pitcher.apply(ppose, dt);

    // 타자: 날아오는 공을 보고, 공이 없으면 투수를 봅니다.
    if (batter) {
      let bp;
      if (v.swingT == null) {
        bp = lerpPose(BAT_KEYS, 0);
        const wag = Math.sin(now / 260) * 0.08;
        bp.dir = [bp.dir[0] + wag, bp.dir[1], bp.dir[2] - wag * 0.6];
        bp.hipY += Math.sin(now / 520) * 0.006;
      } else {
        bp = lerpPose(BAT_KEYS, v.swingT);
        // 그림만: 맞는 순간(swingT 0.5) 방망이 높이를 공이 들어오는 높이에 맞춥니다(판정은 game.js 가 따로 함).
        const w = Math.exp(-(((v.swingT - 0.5) / 0.17) ** 2));
        const dy = Math.max(-0.35, Math.min(0.3, swingY - 0.98));
        bp.grip = [bp.grip[0], bp.grip[1] + dy * w, bp.grip[2]];
        bp.hipY += Math.min(0, dy) * 0.25 * w;
      }
      // 맞은 뒤 120ms 동안은 mode 가 아직 'pitch' 라서 v.ball 이 떠오르는 타구입니다. 스윙 앞쪽(0.45 전)에서만 높이를 잽니다.
      if (v.mode === 'pitch' && Array.isArray(v.ball) && v.ball[2] < 4 && (v.swingT == null || v.swingT < 0.45)) swingY = v.ball[1];
      else if (v.swingT == null) swingY = 0.98;
      if (Array.isArray(v.ball) && v.mode === 'pitch') batterLook.set(v.ball[0], v.ball[1], v.ball[2]);
      else batterLook.set(0, 1.75, 18.4);
      batter.look(batterLook);
      batter.apply(bp, dt);
    }

    if(batter)batter.frame.visible=!v.routes;
    for(const r of runnersInPlay)if(r)r.p.frame.visible=false;
    if(v.routes)for(const [i,route] of v.routes.entries()){
      const side=v.team.hi%2, index=side*4+i;
      if(!runnersInPlay[index]){
        const color=side?'#ff6961':'#57bbff';
        const p=makePlayer({kind:'runner',tier:'mid',seed:150+index,color,cap:color,socks:color,number:11+i});
        scene.add(p.frame); runnersInPlay[index]={p,running:false};
      }
      runnersInPlay[index].p.frame.visible=true;
      movePlayer(runnersInPlay[index],route,dt);
    }
    // 야수: 공이 떨어질 곳으로 가장 가까운 야수가 달려가 잡습니다.
    for (const [i,f] of fielders.entries()) {
      if(i<4)rings[i].visible=!!v.team;
      f.frame.visible=!v.team || i<4;
      if(v.team){
        if(i>=4)continue;
        const player=v.team.field[i], holding=player.slot===v.team.play?.holder;
        rings[i].position.set(player.x,.045,player.z);
        rings[i].material.color.set(holding?'#ffda56':v.team.hi%2?'#57bbff':'#ff6961');
        movePlayer(f,{...player,holding},dt);
        continue;
      }
      if (f.run) {
        const to = f.run.to;
        const pos = f.frame.position;
        const d = Math.hypot(to.x - pos.x, to.z - pos.z);
        if (d > 0.6) {
          if (!f.running) {
            f.running = true;
            f.p.setRun(true);
          }
          const step = Math.min(d, 7.5 * dt);
          pos.x += ((to.x - pos.x) / d) * step;
          pos.z += ((to.z - pos.z) / d) * step;
          f.frame.rotation.y = Math.atan2(to.x - pos.x, to.z - pos.z);
          f.p.human.pose('run', undefined, { speed: 7.5 });
          f.p.human.update(dt);
          continue;
        }
        if (f.running) {
          f.running = false;
          f.p.setRun(false);
          f.p.human.pose('idle');
        }
        f.frame.rotation.y = Math.atan2(-pos.x, -pos.z);
        f.frame.updateMatrixWorld(true);
        f.p.look(ball.position);
        f.p.apply(CATCH, dt);
        continue;
      }
      f.p.apply({ ...READY, hipY: READY.hipY + Math.sin(now / 600 + f.home.x) * 0.01 }, dt);
    }

    // 주자
    for (const r of runners) {
      if (r) r.p.apply({ ...LEAD, hipY: LEAD.hipY + Math.sin(now / 500 + r.p.frame.position.x) * 0.01 }, dt);
    }

    // 공
    if (v.ball === 'hand') {
      pitcher.ballPoint(ball.position);
      ball.visible = true;
    } else if (v.ball) {
      ball.position.set(v.ball[0], v.ball[1], v.ball[2]);
      ball.visible = true;
      ball.rotation.x += dt * 40;
    } else {
      ball.visible = false;
    }
    ballShadow.visible = ball.visible && ball.position.y > 0.06;
    ballShadow.position.set(ball.position.x, 0.03, ball.position.z);
    const sh = 1 + ball.position.y * 0.08;
    ballShadow.scale.set(sh, 1, sh);
    halo.material.opacity = v.mode === 'field' ? 1 : v.mode === 'hit' ? 0.8 : 0.45;
    halo.scale.setScalar(v.mode === 'field' ? 2.35 : v.mode === 'hit' ? 1.4 : 0.32);

    // 타이밍 링. v.cue = { x, y, u }: u 는 공을 놓은 순간 0, 홈플레이트를 지나는 순간 1
    if (v.cue && v.mode === 'pitch' && v.cue.u > -0.02 && v.cue.u < 1.3) {
      const u = v.cue.u;
      const k = Math.min(1, Math.max(0, u));
      const near = Math.max(0, 1 - Math.abs(u - 1) / 0.1); // 닿는 순간 번쩍
      cue.visible = true;
      cue.position.set(v.cue.x, v.cue.y, 0.12);
      cueMat.uniforms.uR.value = 0.085 + (1 - k) * 0.86;
      cueMat.uniforms.uW.value = 0.026 + (1 - k) * 0.03 + near * 0.012;
      cueMat.uniforms.uC.value.copy(cueWhite).lerp(cueGold, Math.min(1, k * k * 0.85 + near));
      cueMat.uniforms.uA.value = u > 1 ? Math.max(0, 1 - (u - 1) / 0.3) : 0.35 + 0.65 * k;
      cueMat.uniforms.uSpot.value = 0.7 + near * 0.3;
    } else {
      cue.visible = false;
    }

    if (trail && v.hitI != null) {
      trail.geometry.instanceCount = Math.max(0, Math.min(trail.userData.n - 1, Math.floor(v.hitI / 2)));
    }
    landMark.visible=!!v.landing;
    if (v.landing) {
      landMark.visible = true;
      landMark.position.set(v.landing[0], 0.06, v.landing[1]);
      landMark.scale.setScalar(1 + Math.sin(now / 120) * 0.08);
    }

    // 카메라
    let k = 3;
    if (v.mode === 'pitch') {
      tPos.copy(pitchPos());
      tLook.copy(PITCH_LOOK);
      tFov = 26;
      k = 4;
    } else if(v.mode==='field'){
      const b=ball.position;
      const pull=Math.min(1,b.z/80);
      tLook.set(b.x*.67,Math.max(1,b.y*.44),18+b.z*.52);
      tPos.set(b.x*.42+4,31+pull*13,Math.max(-33,b.z*.58-46));
      tFov=48;
      k=4.3;
    } else if (v.mode === 'hit') {
      const b = ball.position;
      followY += (b.y - followY) * Math.min(1, dt * 3);
      tLook.set(b.x * 0.95, Math.max(1, followY * 0.8), b.z + 4);
      tPos.set(b.x * 0.3, 14 + followY * 0.55, Math.min(b.z - 30, -12 + b.z * 0.4));
      tFov = 42;
      k = 2.2;
    } else {
      const a = now / 9000;
      tPos.set(Math.sin(a) * 52, 30 + Math.sin(a * 0.7) * 5, 48 - Math.cos(a) * 52);
      tLook.set(0, 2, 52);
      tFov = 42;
      k = 1.2;
    }
    if (v.cut) {
      camPos.copy(tPos);
      camLook.copy(tLook);
      camera.fov = tFov;
    }
    const e = 1 - Math.exp(-dt * k);
    camPos.lerp(tPos, e);
    camLook.lerp(tLook, e);
    camera.fov += (tFov - camera.fov) * e;
    if (DBG_CAM) {
      camPos.set(DBG_CAM[0], DBG_CAM[1], DBG_CAM[2]);
      camLook.set(DBG_CAM[3], DBG_CAM[4], DBG_CAM[5]);
      if (DBG_CAM.length > 6) camera.fov = DBG_CAM[6];
    }
    camera.updateProjectionMatrix();
    camera.position.copy(camPos);
    camera.lookAt(camLook);

    updateFireworks(dt, now);
    composer.render();
  }

  return {
    frame,
    setBatter,
    startHit,
    clearHit,
    fireworks,
    drawBoard,
    setPitcher,
    setRunners,
    setZone: (on) => { zone.visible = Boolean(on); },
    markPitch,
    clearMarks,
    resetFollow: () => { followY = 0; }
  };
}
