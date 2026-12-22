import { Structure, surface } from '/common/sport-venues.js';
// 동네 축구 3D 장면: 잔디 경기장(줄무늬·선), 골대와 그물, 광고판, 관중석과 관중(공통 키트), 선수 12명(공통 사람 키트 mid 단계), 공, 중계 카메라.
// 그림만 맡습니다. 경기 계산은 sim.mjs 가 하고, 이 파일은 frame(스냅샷) 을 받아 자리·자세를 그립니다.
import * as THREE from 'three';
import { makeHuman, makeCrowd } from '/common/human.js';
import { PITCH } from './sim.mjs';
import { grassNormal, stripeRoughness, trackMaterial, lawnMaterial, concreteMaterial, boxUV, skyEnvironment } from './ground.js';
import { addGrove } from '/golf/nature.js';

const { HL, HW, GW, GH, GD, R } = PITCH;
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
function canvasTex(w, h, draw, opts = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = opts.aniso ?? 8;
  if (opts.repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(opts.repeat[0], opts.repeat[1]); }
  return t;
}

/** 가상의 두 팀: 새벽별(파랑) · 노을(주황). 실제 팀·브랜드와 무관한 색입니다. */
export const TEAMS = [
  { name: '새벽별', color: '#2f6fe8', short: '#f4f6fb', accent: '#ffffff', gk: '#ffd23a', css: '#2f6fe8' },
  { name: '노을', color: '#ff7a2e', short: '#262b38', accent: '#ffe7c2', gk: '#6fe0a2', css: '#ff7a2e' }
];
const HAIR = ['short', 'short', 'curly', 'ponytail', 'short', 'bun', 'long', 'short', 'curly', 'short'];
const SKINS = ['#f1c9a5', '#d9a47f', '#b9835c', '#8d5a3b', '#e8b890', '#c68e66', '#f4d3b5', '#a8714a', '#e0ac85', '#74482f'];

export function createScene(canvas, opts = {}) {
  const LOW = Boolean(opts.low);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, LOW ? 1 : 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  const scene = new THREE.Scene();
  scene.background = canvasTex(4, 256, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#4f93e0');
    gr.addColorStop(0.45, '#9ccaf2');
    gr.addColorStop(0.7, '#e6f1fb');
    gr.addColorStop(1, '#f5ead8');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
  }, { aniso: 1 });
  scene.fog = new THREE.Fog('#cfe3f3', 120, 260);
  const camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.5, 400);
  camera.position.set(0, 16, 30);

  // ---------- 빛 ----------
  scene.add(new THREE.HemisphereLight('#d6e9ff', '#58803f', 0.8));
  // 환경맵: 반사와 은은한 하늘빛. 반구광을 줄인 만큼 채워 밝기는 유지합니다.
  scene.environment = skyEnvironment(renderer, new THREE.Vector3(-20, 34, 29));
  scene.environmentIntensity = 0.27;
  const sun = new THREE.DirectionalLight('#fff0d2', 2.4);
  sun.position.set(-20, 34, 29);
  sun.castShadow = true;
  sun.shadow.mapSize.set(LOW ? 1024 : 2048, LOW ? 1024 : 2048);
  const sc = sun.shadow.camera;
  sc.left = -24; sc.right = 24; sc.top = 20; sc.bottom = -20; sc.near = 5; sc.far = 120;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.04;
  scene.add(sun);
  scene.add(sun.target);

  // ---------- 잔디 + 선 ----------
  const PW = PITCH.L + 14, PH = PITCH.W + 12; // 그림이 덮는 범위(m)
  const PPM = 30;
  const grassTex = canvasTex(PW * PPM, PH * PPM, (g, w, h) => {
    const R2 = seeded(5);
    const stripes = 14;
    for (let i = 0; i < stripes; i++) {
      g.fillStyle = i % 2 ? '#397440' : '#487e43';
      g.fillRect((i * w) / stripes, 0, w / stripes + 1, h);
    }
    // 잔디 결
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = `rgba(${R2() < 0.5 ? '20,70,25' : '170,230,120'},${0.04 + R2() * 0.05})`;
      g.fillRect(R2() * w, R2() * h, 2 + R2() * 3, 6 + R2() * 14);
    }
    // 선
    const sx = (x) => (x + PW / 2) * PPM;
    const sz = (z) => (z + PH / 2) * PPM;
    g.strokeStyle = '#f7f9f4';
    g.fillStyle = '#f7f9f4';
    g.lineWidth = 0.14 * PPM;
    g.lineCap = 'butt';
    const line = (x1, z1, x2, z2) => { g.beginPath(); g.moveTo(sx(x1), sz(z1)); g.lineTo(sx(x2), sz(z2)); g.stroke(); };
    g.strokeRect(sx(-HL), sz(-HW), PITCH.L * PPM, PITCH.W * PPM);
    line(0, -HW, 0, HW);
    g.beginPath(); g.arc(sx(0), sz(0), PITCH.CIRCLE * PPM, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(sx(0), sz(0), 0.22 * PPM, 0, Math.PI * 2); g.fill();
    for (const s of [-1, 1]) {
      g.strokeRect(s > 0 ? sx(HL - PITCH.BOX_D) : sx(-HL), sz(-PITCH.BOX_HW), PITCH.BOX_D * PPM, PITCH.BOX_HW * 2 * PPM);
      g.strokeRect(s > 0 ? sx(HL - PITCH.SIX_D) : sx(-HL), sz(-PITCH.SIX_HW), PITCH.SIX_D * PPM, PITCH.SIX_HW * 2 * PPM);
      g.beginPath(); g.arc(sx(s * (HL - 5.5)), sz(0), 0.2 * PPM, 0, Math.PI * 2); g.fill();
      // 페널티 아크
      g.beginPath();
      const cx = s * (HL - 5.5);
      const a0 = s > 0 ? Math.PI - 0.93 : -0.93;
      const a1 = s > 0 ? Math.PI + 0.93 : 0.93;
      g.arc(sx(cx), sz(0), 4.2 * PPM, a0, a1);
      g.stroke();
    }
    for (const cx of [-1, 1]) for (const cz of [-1, 1]) {
      g.beginPath();
      const a = cx > 0 ? (cz > 0 ? Math.PI : Math.PI * 1.5) : (cz > 0 ? Math.PI * 0.5 : 0);
      g.arc(sx(cx * HL), sz(cz * HW), 1 * PPM, a, a + Math.PI / 2);
      g.stroke();
    }
  });
  const pitch = new THREE.Mesh(new THREE.PlaneGeometry(PW, PH), new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.97 }));
  if (!LOW) {
    pitch.material.normalMap = grassNormal(PW, PH, 3.4);
    pitch.material.normalScale.set(0.75, 0.75);
    pitch.material.roughnessMap = stripeRoughness(14);
  }
  pitch.rotation.x = -Math.PI / 2;
  pitch.receiveShadow = true;
  surface(pitch.material, `
    // 잔디 결, 골문 앞과 킥오프 지점의 마모. 경기장 선은 흰색을 유지한다.
    float field = smoothstep(.01, .055, diffuseColor.g - diffuseColor.r);
    float wear = min(length(p*vec2(1.1,1.4)), length((abs(p)-vec2(30.,0.))*vec2(.86,.7)));
    float divot = 1.-smoothstep(.3, 3.65, wear + dot(weather,vec3(.7,2.4,1.5)) + grain.g);
    float turf = dot(grain,vec3(.27,.30,.14)) + dot(weather,vec3(.17,.13,.12));
    float shade = smoothstep(16.,25.,abs(p.y))*.2;
    vec3 lawn = diffuseColor.rgb*(1.+turf-shade) + vec3(.076,.004,-.008)*divot;
    diffuseColor.rgb = mix(diffuseColor.rgb, lawn, field);
  `);
  scene.add(pitch);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(500, 500), lawnMaterial(500, LOW));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.02;
  ground.receiveShadow = true;
  scene.add(ground);
  // 경기장 둘레 트랙
  const track = new THREE.Mesh(new THREE.PlaneGeometry(PW + 14, PH + 14), trackMaterial(PW + 14, PH + 14, 7, LOW));
  track.rotation.x = -Math.PI / 2;
  track.position.y = -0.01;
  track.receiveShadow = true;
  scene.add(track);

  // ---------- 골대 ----------
  const white = new THREE.MeshStandardMaterial({ color: '#f6f7f8', roughness: 0.4, metalness: 0.35 });
  const netTex = canvasTex(64, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,255,255,0.95)';
    g.lineWidth = 3;
    g.strokeRect(0, 0, w, h);
  }, { repeat: [1, 1], aniso: 4 });
  const netMat = (rx, ry) => {
    const t = netTex.clone();
    t.needsUpdate = true;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rx, ry);
    return new THREE.MeshBasicMaterial({ map: t, transparent: true, side: THREE.DoubleSide, depthWrite: false, opacity: 0.85 });
  };
  const goals = [];
  for (const sx of [-1, 1]) {
    const g = new THREE.Group();
    g.position.x = sx * HL;
    const post = (x, y, z, h, rad = 0.08) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, h, 10), white);
      m.position.set(x, y, z);
      m.castShadow = true;
      g.add(m);
      return m;
    };
    post(0, GH / 2, -GW / 2, GH);
    post(0, GH / 2, GW / 2, GH);
    const bar = post(0, GH, 0, GW + 0.16);
    bar.rotation.x = Math.PI / 2;
    // 뒤 틀
    const bx = sx * GD;
    post(bx, GH / 2 - 0.4, -GW / 2, GH - 0.8, 0.04);
    post(bx, GH / 2 - 0.4, GW / 2, GH - 0.8, 0.04);
    const bb = post(bx, GH - 0.8, 0, GW, 0.04);
    bb.rotation.x = Math.PI / 2;
    for (const sz of [-1, 1]) {
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, GD * 1.0, 6), white);
      top.rotation.z = Math.PI / 2;
      top.position.set(bx / 2, GH - 0.4, sz * GW / 2);
      g.add(top);
    }
    // 그물
    const back = new THREE.Mesh(new THREE.PlaneGeometry(GW, GH - 0.8), netMat(GW / 0.25, (GH - 0.8) / 0.25));
    back.rotation.y = Math.PI / 2;
    back.position.set(bx, (GH - 0.8) / 2, 0);
    const top = new THREE.Mesh(new THREE.PlaneGeometry(GD, GW), netMat(GD / 0.25, GW / 0.25));
    top.rotation.x = -Math.PI / 2;
    top.position.set(bx / 2, GH - 0.4, 0);
    const sideGeo = new THREE.PlaneGeometry(GD, GH - 0.4);
    const s1 = new THREE.Mesh(sideGeo, netMat(GD / 0.25, GH / 0.25));
    s1.position.set(bx / 2, (GH - 0.4) / 2, -GW / 2);
    const s2 = s1.clone();
    s2.position.z = GW / 2;
    g.add(back, top, s1, s2);
    g.userData = { back, sx, baseX: bx };
    scene.add(g);
    goals.push(g);
  }

  // ---------- 광고판 ----------
  const ADS = [['별빛마트', '#1f4fd8', '#fff'], ['새벽치킨', '#ffcf3a', '#2b2f3a'], ['GOAL PARTY', '#e8412c', '#fff'], ['한강라면', '#ffffff', '#c22'], ['SOLBIT', '#14b8a6', '#fff'], ['동네약국', '#7bd36a', '#173'], ['오늘의 빵', '#f4a03c', '#fff'], ['PICNIC', '#6d3bd8', '#fff']];
  const adTex = canvasTex(2048, 64, (g, w, h) => {
    const n = ADS.length * 2;
    const bw = w / n;
    for (let i = 0; i < n; i++) {
      const [txt, bg, fg] = ADS[i % ADS.length];
      g.fillStyle = bg;
      g.fillRect(i * bw, 0, bw, h);
      g.fillStyle = fg;
      g.font = '800 30px "Pretendard Variable", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(txt, i * bw + bw / 2, h / 2 + 2);
    }
  }, { aniso: 4 });
  const board = (len, x, z, ry) => {
    const t = adTex.clone();
    t.needsUpdate = true;
    t.wrapS = THREE.RepeatWrapping;
    t.repeat.set(len / 40, 1);
    const m = new THREE.Mesh(new THREE.BoxGeometry(len, 0.9, 0.2), new THREE.MeshStandardMaterial({ map: t, roughness: 0.38, metalness: 0.08 }));
    m.position.set(x, 0.45, z);
    m.rotation.y = ry;
    m.castShadow = true;
    scene.add(m);
  };
  board(PITCH.L + 8, 0, -(HW + 3), 0);
  board(PITCH.L + 8, 0, HW + 3, Math.PI);
  board(PITCH.W + 6, -(HL + GD + 2.4), 0, Math.PI / 2);
  board(PITCH.W + 6, HL + GD + 2.4, 0, -Math.PI / 2);

  // ---------- 관중석 + 관중 ----------
  const concrete = concreteMaterial('#dce4f0', LOW);
  const seatMats = ['#2d4fa6', '#d65a2a', '#e8e8ea'].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 }));
  const stand = new Structure();
  const aisles = [-30, -18, -6, 6, 18, 30];
  const crowdPos = [];
  const R3 = seeded(21);
  function tiers(count, step, run, w, centerX, centerZ, yaw, along, cols) {
    // along: 'x' 이면 폭이 x 방향(긴 쪽 스탠드), 'z' 이면 z 방향(골대 뒤)
    for (let k = 0; k < count; k++) {
      const floorY = 0.5 + k * 0.85;
      const off = k * step;
      const mesh = new THREE.Mesh(boxUV(along === 'x' ? w : step, floorY, along === 'x' ? step : w), concrete);
      const seat = new THREE.Mesh(new THREE.BoxGeometry(along === 'x' ? w : 0.5, 0.06, along === 'x' ? 0.5 : w), seatMats[k % 3]);
      if (along === 'x') {
        const z = centerZ + yaw * off;
        mesh.position.set(centerX, floorY / 2, z);
        seat.position.set(centerX, floorY + 0.03, z - yaw * 0.12);
        const n = Math.floor(w / run);
        for (let i = 0; i < n; i++) {
          const x = centerX - w / 2 + (i + .5) * run;
          if (aisles.some(aisle => Math.abs(aisle - x) < .9)) continue;
          const c = Math.abs(x) < 18 ? 0x204b74 : 0x713324;
          stand.box(c, x, floorY + .6, z - .24, .58, .47, .1, 0, -.1);
          stand.box(c, x, floorY + .39, z + .03, .59, .09, .52);
          if (R3() > .08) crowdPos.push({ x: x + (R3() - .5) * .12, y: floorY, z: z - yaw * .1, yaw: yaw > 0 ? Math.PI : 0 });
        }
        for (const x of aisles) {
          stand.box(0x777e8a, x, floorY + .06, z, 1.18, .13, 1.05);
          stand.box(0xe0bc68, x, floorY + .13, z + .48, 1.18, .026, .078);
          stand.beam(0x9eadba, x, floorY + 1.04, z, .054, .05, 1.37, 0, Math.atan(.85 / step));
          stand.pole(0x8998a3, x, floorY + .56, z, .028, .97);
        }
      } else {
        const x = centerX + (centerX > 0 ? 1 : -1) * off;
        mesh.position.set(x, floorY / 2, centerZ);
        seat.position.set(x, floorY + 0.03, centerZ);
        const n = Math.floor(w / run);
        for (let i = 0; i < n; i++) if (R3() > 0.15) crowdPos.push({ x: x - Math.sign(centerX) * 0.1, y: floorY, z: centerZ - w / 2 + (i + 0.5) * run + (R3() - 0.5) * 0.16, yaw: centerX > 0 ? -Math.PI / 2 : Math.PI / 2 });
      }
      mesh.receiveShadow = true;
      scene.add(mesh, seat);
    }
  }
  // 먼 쪽(−z) 긴 스탠드, 양 끝 골대 뒤 스탠드
  tiers(LOW ? 5 : 8, 1.05, LOW ? 1.15 : 0.83, PITCH.L + 14, 0, -(HW + 5.2), -1, 'x');
  tiers(LOW ? 3 : 6, 1.05, LOW ? 1.2 : 0.92, PITCH.W + 4, -(HL + GD + 4.4), 0, 0, 'z');
  tiers(LOW ? 3 : 6, 1.05, LOW ? 1.2 : 0.92, PITCH.W + 4, HL + GD + 4.4, 0, 0, 'z');
  const crowd = makeCrowd({
    positions: crowdPos, seated: true, seed: 9, variants: 6,
    colours: ['#3059a1', '#265ec2', '#ef742e', '#b0572f', '#ecebec', '#f4f6fb', '#d2ad45', '#2b2f3a', '#23334d', '#acb7c8']
  });
  scene.add(crowd.root);
  // 먼 스탠드 뒤 벽과 지붕 그림자 띠
  const wall = new THREE.Mesh(boxUV(PITCH.L + 14, 14, 0.6, 3.5), concreteMaterial('#a9b6d6', LOW));
  wall.receiveShadow = true;
  wall.position.set(0, 7, -(HW + 5.2) - 8 * 1.05 - 0.6);
  scene.add(wall);
  // 맨 앞 난간과 단층 관람석 뒤 중계석 창, 차양 및 조명.
  for (let x = -39; x <= 39; x += 1.5) {
    stand.pole(0xaab5c1, x, .6, -HW - 4.45, .036, 1.2);
    stand.beam(0x5f6a77, x, 10.5, -HW - 13.34, .12, 4.9, .26);
    if (x < 39) {
      stand.beam(0x263e55, x + .75, 10.55, -HW - 13.55, 1.49, 4.7, .25);
      if (x % 4.5 === 0) stand.lamp(0xe9e8db, x + .75, 12, -HW - 13.32, 1.25, .075, .09);
    }
  }
  for (const y of [.48, .83, 1.23]) stand.beam(0xa8b4c2, 0, y, -HW - 4.45, 78, .055, .07);
  stand.box(0x1b2b3b, 0, .28, -HW - 4.54, 78, .5, .16);
  stand.beam(0x303e4e, 0, 8.22, -HW - 13, 78, .48, .75);
  stand.beam(0x334457, 0, 13.2, -HW - 11.6, 78, .36, 4.5);
  for (let x = -36; x <= 36; x += 6) {
    stand.beam(0x516374, x, 12.44, -HW - 11.68, .15, .25, 4.7, 0, -.28);
    stand.lamp(0xfff1da, x, .39, -HW - 4.42, .46, .09, .07);
  }
  stand.build(scene, 'Grandstand');
  // 조명탑
  for (const [x, z] of [[-(HL + 10), -(HW + 12)], [HL + 10, -(HW + 12)], [-(HL + 14), HW + 8], [HL + 14, HW + 8]]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 24, 8), new THREE.MeshStandardMaterial({ color: '#c9ced8', roughness: 0.35, metalness: 0.7 }));
    pole.position.set(x, 12, z);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(5, 3, 0.5), new THREE.MeshBasicMaterial({ color: '#fffbe8' }));
    lamp.position.set(x, 25, z);
    lamp.lookAt(0, 8, 0);
    scene.add(pole, lamp);
  }
  // 멀리 숲: 골프 코스와 같은 나무 그림을 씁니다(스탠드 뒤와 양옆).
  const R4 = seeded(77);
  const groves = { pine: [], oak: [] };
  for (let i = 0; i < (LOW ? 90 : 220); i++) {
    const side = i % 5;
    const x = side === 3 ? -62 - R4() * 45 : side === 4 ? 62 + R4() * 45 : -115 + R4() * 230;
    const z = side < 3 ? -(HW + 27) - R4() * 45 : -(HW + 25) + R4() * 70;
    groves[R4() < 0.55 ? 'pine' : 'oak'].push({ x, z, y: 0, s: 0.75 + R4() * 0.55, r: R4() * Math.PI, tint: R4() });
  }
  // 나무 색은 노출이 낮은 골프 코스에 맞춰져 있어, 여기서는 어둡게 눌러 바래 보이지 않게 합니다.
  for (const [kind, list] of Object.entries(groves)) addGrove(scene, kind, list)?.material.color.setScalar(0.55);

  // ---------- 공 ----------
  const ballTex = canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = '#f7f7f4';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#20232b';
    const R5 = seeded(3);
    for (let i = 0; i < 14; i++) {
      const x = (i / 14) * w + R5() * 6, y = h * (0.2 + (i % 3) * 0.3);
      g.beginPath();
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2 - Math.PI / 2;
        g.lineTo(x + Math.cos(a) * 13, y + Math.sin(a) * 13);
      }
      g.closePath();
      g.fill();
    }
  });
  const BALL_VIS = R * 1.18;
  const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(BALL_VIS, 24, 16), new THREE.MeshStandardMaterial({ map: ballTex, roughness: 0.45 }));
  ballMesh.castShadow = true;
  scene.add(ballMesh);
  const blob = new THREE.Mesh(new THREE.CircleGeometry(0.27, 20), new THREE.MeshBasicMaterial({ color: '#0b1a0c', transparent: true, opacity: 0.3, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.025;
  scene.add(blob);

  // ---------- 선수 ----------
  const kq = new THREE.Quaternion();
  const kEuler = new THREE.Euler();
  const actors = [];
  const marks = new Map();
  function circleTex(label, color, ring) {
    return canvasTex(128, 128, (g, w, h) => {
      g.beginPath(); g.arc(64, 60, 50, 0, Math.PI * 2);
      g.fillStyle = color; g.fill();
      g.lineWidth = 8; g.strokeStyle = '#fff'; g.stroke();
      g.beginPath(); g.moveTo(44, 104); g.lineTo(84, 104); g.lineTo(64, 126); g.closePath(); g.fillStyle = '#fff'; g.fill();
      g.fillStyle = '#10131b';
      g.font = '900 64px Anton, "Pretendard Variable", sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(label, 64, 64);
    }, { aniso: 4 });
  }
  // 이름을 적은 사람은 번호 대신 이름표(길면 말줄임)
  function nameTex(name, color) {
    return canvasTex(384, 128, (g) => {
      g.font = '900 52px "Pretendard Variable", sans-serif';
      let text = name;
      if (g.measureText(text).width > 330) { while (text && g.measureText(`${text}…`).width > 330) text = text.slice(0, -1); text += '…'; }
      const w = g.measureText(text).width + 40;
      g.beginPath(); g.roundRect(192 - w / 2, 20, w, 82, 30); g.fillStyle = color; g.fill();
      g.lineWidth = 7; g.strokeStyle = '#fff'; g.stroke();
      g.beginPath(); g.moveTo(172, 104); g.lineTo(212, 104); g.lineTo(192, 126); g.closePath(); g.fillStyle = '#fff'; g.fill();
      g.fillStyle = '#10131b'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(text, 192, 63);
    }, { aniso: 4 });
  }
  function clearActors() {
    for (const a of actors) { scene.remove(a.h.root); a.h.dispose(); scene.remove(a.ring, a.tag, a.bar); }
    actors.length = 0;
  }
  /** defs = [{ id, team, role, num }] */
  function setPlayers(defs) {
    clearActors();
    for (const d of defs) {
      const kit = TEAMS[d.team];
      const gk = d.role === 'GK';
      const K = seeded(300 + d.id * 17);
      const h = makeHuman({
        tier: 'mid', seed: 40 + d.id * 3,
        build: { age: 'adult', height: 1.66 + K() * 0.14, bodyType: gk ? 'average' : 'athletic' },
        skin: SKINS[(d.id * 3 + 1) % SKINS.length],
        hair: { style: HAIR[d.id % HAIR.length], color: ['#1a1410', '#3a2618', '#6b4a2b', '#101010', '#2b1d14'][d.id % 5] },
        face: { expression: 'focused' },
        outfit: { top: { type: 'jersey', color: gk ? kit.gk : kit.color }, bottom: { type: 'shorts', color: gk ? '#262b38' : kit.short }, shoes: 'sneakers', accent: kit.accent, number: d.num, socks: gk ? '#262b38' : kit.color },
        pose: 'idle'
      });
      h.root.traverse((o) => { if (o.isMesh || o.isSkinnedMesh) { o.castShadow = true; o.frustumCulled = false; } });
      scene.add(h.root);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.86, 40), new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.04;
      ring.visible = false;
      const tag = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false }));
      tag.scale.set(1.15, 1.15, 1);
      tag.renderOrder = 20;
      tag.visible = false;
      const bar = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.12), new THREE.MeshBasicMaterial({ color: '#fff', depthTest: false, transparent: true }));
      bar.renderOrder = 21;
      bar.visible = false;
      scene.add(ring, tag, bar);
      actors.push({ def: d, h, ring, tag, bar, stride: K(), kickIk: false, spd: 0, yaw: 0, tagKey: '' });
    }
    applyMarks();
  }
  /** 사람이 조작하는 선수 표시: [{ id, slot, color }] */
  function setMarks(list) {
    marks.clear();
    for (const m of list) marks.set(m.id, m);
    applyMarks();
  }
  function applyMarks() {
    for (const a of actors) {
      const m = marks.get(a.def.id);
      a.ring.visible = Boolean(m);
      a.tag.visible = Boolean(m);
      if (m) {
        a.ring.material.color.set(m.color);
        const key = `${m.slot}${m.color}${m.name || ''}`;
        if (a.tagKey !== key) {
          a.tagKey = key;
          if (a.tag.material.map) a.tag.material.map.dispose();
          a.tag.material.map = m.name ? nameTex(m.name, m.color) : circleTex(String(m.slot), m.color);
          a.wide = m.name ? 3 : 1;
          a.tag.material.needsUpdate = true;
        }
        a.bar.material.color.set(m.color);
      }
    }
  }

  // ---------- 카메라 ----------
  const cam = { fx: 0, fz: 0, h: 16, d: 30, fov: 36, shake: 0, mode: 'play', t: 0, ox: 0 };
  const look = new THREE.Vector3();
  function updateCamera(frame, dt, ctx) {
    const b = frame.ball;
    let tx, tz, th, td, tf;
    if (ctx.cam === 'goal' && ctx.focus) {
      tx = ctx.focus.x; tz = ctx.focus.z * 0.6;
      th = 8.5; td = 17; tf = 32;
    } else if (ctx.cam === 'lobby') {
      cam.t += dt;
      tx = Math.sin(cam.t * 0.12) * 18; tz = 0;
      th = 17; td = 32; tf = 36;
    } else if (ctx.cam === 'kickoff') {
      tx = 0; tz = 0; th = 15; td = 28; tf = 36;
    } else {
      tx = clamp(b.x + (b.vx || 0) * 0.3, -HL + 12, HL - 12);
      tz = clamp(b.z * 0.2, -4, 4);
      th = 13.5; td = 25; tf = 35;
    }
    const k = 1 - Math.exp(-(ctx.cam === 'goal' ? 2.2 : 3.2) * dt);
    cam.fx = lerp(cam.fx, tx, k);
    cam.fz = lerp(cam.fz, tz, k);
    cam.h = lerp(cam.h, th, k);
    cam.d = lerp(cam.d, td, k);
    cam.fov = lerp(cam.fov, tf, k);
    cam.shake = Math.max(0, cam.shake - dt * 2.5);
    const sh = cam.shake * 0.35;
    camera.fov = cam.fov;
    camera.position.set(cam.fx * 0.9 + (Math.random() - 0.5) * sh, cam.h + (Math.random() - 0.5) * sh, cam.fz + cam.d);
    look.set(cam.fx, 0.5, cam.fz - 3.5);
    camera.lookAt(look);
    camera.updateProjectionMatrix();
    sun.position.set(cam.fx - 20, 34, cam.fz + 29);
    sun.target.position.set(cam.fx, 0, cam.fz);
    sun.target.updateMatrixWorld();
  }

  // ---------- 프레임 그리기 ----------
  const tmp = new THREE.Vector3();
  let netPulse = [0, 0];
  let crowdBump = 0;
  // Use the character's current stride as a starting point. The slide
  // extends the leading foot, folds the back leg and braces on the far arm.
  const challengePose = (x, y = 0, z = 0) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
  const slidePose = {
    thighR: challengePose(-1.52, .04, -.12), shinR: challengePose(.12), footR: challengePose(-.18),
    thighL: challengePose(-2.01, -.19, .38), shinL: challengePose(1.31), footL: challengePose(.35),
    spine: challengePose(-.58, -.2, -.17), chest: challengePose(-.11, .18), head: challengePose(.38),
    armL: challengePose(.6, 0, .89), armR: challengePose(-.78, .02, -.65)
  };
  const tacklePose = {
    thighR: challengePose(-1.09, -.15, -.09), shinR: challengePose(.34),
    thighL: challengePose(-.18), shinL: challengePose(.75), spine: challengePose(.36, .25, -.14),
    armL: challengePose(-.8, 0, .68), armR: challengePose(.8, 0, -.66)
  };
  function challenge(actor, player) {
    const slide = player.slide > 0;
    const t = clamp(1 - (slide ? player.slide / .58 : player.tackle / .30), 0, 1);
    const weight = THREE.MathUtils.smoothstep(t, 0, .22) * (1 - THREE.MathUtils.smoothstep(t, .63, 1));
    const pose = slide ? slidePose : tacklePose;
    const { bones, root } = actor.h;
    for (const bone in pose) bones[bone].quaternion.slerp(pose[bone], weight);
    root.position.y -= (slide ? .66 : .12) * weight;
  }
  const receiver = new THREE.Mesh(new THREE.RingGeometry(.95, 1.06, 48),
    new THREE.MeshBasicMaterial({ color: 0xffffaa, side: THREE.DoubleSide, transparent: true, opacity: .92, depthWrite: false }));
  receiver.rotation.x = -Math.PI / 2;
  scene.add(receiver);
  function render(frame, dt, ctx = {}) {
    const b = frame.ball;
    ballMesh.position.set(b.x, Math.max(BALL_VIS, b.y + (BALL_VIS - R)), b.z);
    ballMesh.rotation.z -= (b.vx / R) * dt * 0.9;
    ballMesh.rotation.x += (b.vz / R) * dt * 0.9;
    blob.position.x = b.x; blob.position.z = b.z;
    const hgt = Math.max(0, b.y - R);
    blob.scale.setScalar(clamp(1 - hgt * 0.12, 0.3, 1));
    blob.material.opacity = clamp(0.3 - hgt * 0.06, 0.06, 0.3);
    receiver.visible = false;
    for (let i = 0; i < actors.length; i++) {
      const a = actors[i];
      const p = frame.players[i];
      if (!p) continue;
      const root = a.h.root;
      root.position.set(p.x, 0, p.z);
      const sp = Math.hypot(p.vx, p.vz);
      a.spd = lerp(a.spd, sp, 1 - Math.exp(-12 * dt));
      // 몸 방향: 달리는 방향(없으면 서 있던 방향)
      const want = Math.atan2(Math.cos(p.face), Math.sin(p.face));
      let dy = want - a.yaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      a.yaw += dy * (1 - Math.exp(-14 * dt));
      root.rotation.y = a.yaw;
      let mode = 'idle';
      let opts = {};
      if (ctx.celebrate && p.cele > 0) { mode = 'cheer'; }
      else if (a.spd > .4 && !p.slide) {
        // Keep phase continuous. Multiplying the match clock by a changing
        // speed makes the legs jump ahead every time dash is pressed.
        mode = a.spd < 2.1 ? 'walk' : 'run';
        const cadence = mode === 'walk' ? .7 + .21 * a.spd : 1.03 + .084 * a.spd;
        a.stride = (a.stride + dt * Math.min(1.65, cadence)) % 1;
        opts = { speed: a.spd, gaitPhase: a.stride };
      }
      a.h.pose(mode, undefined, opts);
      // 킥: 오른 다리를 뒤로 당겼다가 앞으로 휘두름(뼈 두 개를 잠깐 덮어씀. IK 는 달리는 몸과 어긋나 쓰지 않음)
      const kicking = p.kickT > 0.02 && !ctx.celebrate;
      if (kicking) {
        const t = clamp(1 - p.kickT / 0.3, 0, 1);
        let th, sh;
        if (t < 0.3) { const u = t / 0.3; th = 0.55 * u; sh = 1.0 * u; }
        else { const u = (t - 0.3) / 0.7; const e = 1 - (1 - u) * (1 - u); th = 0.55 + (-1.15 - 0.55) * Math.min(1, e * 1.4); sh = 1.0 - 0.85 * e; if (u > 0.7) { const r = (u - 0.7) / 0.3; th = th * (1 - r) ; sh = sh * (1 - r); } }
        kq.setFromEuler(kEuler.set(th, 0, 0)); a.h.setBone('thighR', kq);
        kq.setFromEuler(kEuler.set(sh, 0, 0)); a.h.setBone('shinR', kq);
        a.kickIk = true;
      } else if (a.kickIk) { a.kickIk = false; a.h.setBone('thighR', null); a.h.setBone('shinR', null); }
      // 골키퍼 다이빙: 옆으로 눕기
      if (p.dive > 0) {
        const f = Math.sin(Math.min(1, p.dive / 0.6) * Math.PI);
        root.rotation.z = -p.diveDir * f * 1.25;
        root.position.y = 0.0 + f * 0.25;
        root.position.z += p.diveDir * f * 0.5;
      } else root.rotation.z = 0;
      a.h.update(dt);
      if (!ctx.celebrate && (p.slide > 0 || p.tackle > 0)) challenge(a, p);
      if (p.receiving) {
        receiver.visible = true;
        receiver.position.set(p.x, .055, p.z);
      }
      const m = marks.get(a.def.id);
      if (m) {
        a.ring.position.set(p.x, 0.04, p.z);
        a.tag.position.set(p.x, 2.55, p.z);
        const pulse = p.charge > 0 ? 1 + p.charge * 0.35 : 1;
        a.ring.scale.setScalar(pulse);
        { const k = 1.15 * (1 + (p.hasBall ? 0.12 : 0)); a.tag.scale.set(k * (a.wide || 1), k, 1); }
        a.bar.visible = p.charge > 0.02;
        if (a.bar.visible) {
          a.bar.position.set(p.x, 2.0, p.z);
          a.bar.quaternion.copy(camera.quaternion);
          a.bar.scale.set(Math.max(0.05, p.charge * 1.3), 1, 1);
        }
      }
    }
    // 그물 출렁임·관중 들썩임
    for (let i = 0; i < 2; i++) {
      netPulse[i] = Math.max(0, netPulse[i] - dt * 2.2);
      const g = goals[i];
      g.userData.back.position.x = g.userData.baseX + g.userData.sx * Math.sin(netPulse[i] * 14) * netPulse[i] * 0.4;
    }
    crowdBump = Math.max(0, crowdBump - dt * 1.4);
    crowd.root.position.y = Math.abs(Math.sin(performance.now() / 110)) * crowdBump * 0.12;
    crowd.update(dt * (1 + crowdBump * 2.5));
    updateCamera(frame, dt, ctx);
    renderer.render(scene, camera);
  }
  function resize() {
    const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  return {
    renderer, scene, camera, setPlayers, setMarks, render, resize, actors, TEAMS,
    goalNet(sx) { netPulse[sx > 0 ? 1 : 0] = 1; },
    cheer(v = 1) { crowdBump = Math.max(crowdBump, v); },
    shake(v) { cam.shake = Math.max(cam.shake, v); },
    snapCamera(x = 0) { cam.fx = x; cam.fz = 0; },
    get crowdCount() { return crowd.count; },
    stats() { return { calls: renderer.info.render.calls, tris: renderer.info.render.triangles, crowd: crowd.count }; }
  };
}
