// 마피아 게임 장면: 가운데 모닥불 광장을 둘러싼 집(사람마다 한 채, 지붕은 자리 색), 낮밤 조명 전환, 달·별·반딧불.
// game.js 가 setPlayers / setPhase / kill / focus / pose 로 알려 주고 매 프레임 tick(dt) 을 부르면 여기서 그립니다.
// 외부 모델 파일 없이 모두 코드로 만듭니다. 사람은 /common/human.js 의 몸을 씁니다.
import * as THREE from 'three';
import { makeHuman } from '/common/human.js';

const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;
const C = (h) => new THREE.Color(h);
const RING_R = 8.6; // 집이 놓이는 원 반지름
const FIG_R = 5.5; // 사람이 서는 원 반지름
const OUTFITS = ['tshirt', 'hoodie', 'polo', 'jersey', 'shirt'];

// 낮과 밤의 조명표(0 = 밤, 1 = 낮)
const NIGHT = {
  sky: C('#0a1033'), fog: C('#101a45'), hemiSky: C('#5a74c8'), hemiGround: C('#1a1f3a'), hemiI: 0.9,
  dir: C('#9db6ff'), dirI: 1.5, ground: C('#a2b6b3'), exposure: 1.05
};
const DAY = {
  sky: C('#8fc6f2'), fog: C('#cfe6f7'), hemiSky: C('#cfe6ff'), hemiGround: C('#8a7a52'), hemiI: 1.05,
  dir: C('#fff1d2'), dirI: 3.1, ground: C('#e8e3c9'), exposure: 0.95
};

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function glowTexture(color = '#fff', inner = 0.0) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  gr.addColorStop(inner, color);
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createScene(canvas, { low = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !low, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, low ? 1 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = !low;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.background = C('#0a1033').clone();
  scene.fog = new THREE.Fog(0x101a45, 30, 85);
  const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 300);

  // ---------- 빛 ----------
  const hemi = new THREE.HemisphereLight(0x5a74c8, 0x1a1f3a, 0.9);
  scene.add(hemi);
  const dir = new THREE.DirectionalLight(0x9db6ff, 1.5);
  dir.castShadow = !low;
  dir.shadow.mapSize.set(2048, 2048);
  const sc = dir.shadow.camera;
  sc.left = -17; sc.right = 17; sc.top = 17; sc.bottom = -17; sc.near = 1; sc.far = 70;
  dir.shadow.bias = -0.0005;
  dir.shadow.normalBias = 0.04;
  scene.add(dir, dir.target);
  const fireLight = new THREE.PointLight(0xff9a3c, 60, 22, 1.6);
  fireLight.position.set(0, 1.6, 0);
  scene.add(fireLight);

  // CC0 scans shared with the circuit, concert hall and golf landscapes.
  function surface(url, repeat, bump = .012) {
    const map = new THREE.TextureLoader().load(url);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.colorSpace = THREE.SRGBColorSpace;
    map.repeat.set(repeat,repeat);
    map.anisotropy = 4;
    return {map, bumpMap:map, bumpScale:bump};
  }
  const meadow = surface('/golf/nature/leafy_grass.webp', 16, .04);
  const gravel = surface('/kart/textures/Gravel.jpg', 4, .033);
  const oak = surface('/orchestra/oak.jpg', 1);
  const plaster = surface('/kart/textures/Concrete.jpg', 1);
  // ---------- 땅 ----------
  const groundMat = new THREE.MeshStandardMaterial({ color: 0x2c4a45, roughness: 1, ...meadow });
  const ground = new THREE.Mesh(new THREE.CircleGeometry(24, 64), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  const outerMat = new THREE.MeshStandardMaterial({ color: 0x1b2a3a, roughness: 1 });
  const outer = new THREE.Mesh(new THREE.RingGeometry(23.9, 90, 64), outerMat);
  outer.rotation.x = -Math.PI / 2;
  outer.position.y = -0.05;
  scene.add(outer);
  const dirtMat = new THREE.MeshStandardMaterial({ color: 0xcca883, roughness: 1, ...gravel });
  const plaza = new THREE.Mesh(new THREE.CircleGeometry(3.3, 128), dirtMat);
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.y = 0.012;
  plaza.receiveShadow = true;
  scene.add(plaza);
  const path = new THREE.Mesh(new THREE.RingGeometry(FIG_R - 1.1, FIG_R + 1.1, 160, 8), dirtMat);
  path.rotation.x = -Math.PI / 2;
  path.position.y = 0.01;
  path.receiveShadow = true;
  scene.add(path);

  // ---------- 모닥불 ----------
  const fire = new THREE.Group();
  const logMat = new THREE.MeshStandardMaterial({ color: 0x966032, roughness: 1, ...oak });
  for (let i = 0; i < 6; i++) {
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 1.3, 7), logMat);
    log.rotation.z = Math.PI / 2 - 0.5;
    log.position.y = 0.32;
    const holder = new THREE.Group();
    holder.rotation.y = (i / 6) * TAU;
    log.position.x = 0.3;
    holder.add(log);
    fire.add(holder);
  }
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0xa4a2a0, roughness: 1, ...plaster });
  for (let i = 0; i < 12; i++) {
    const st = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 0), stoneMat);
    const a = (i / 12) * TAU;
    st.position.set(Math.cos(a) * 1.15, 0.12, Math.sin(a) * 1.15);
    st.scale.set(1, 0.7, 1);
    st.castShadow = true;
    fire.add(st);
  }
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, opacity: 0.92 });
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.5, 9), flameMat);
  flame.position.y = 1.0;
  const flame2 = new THREE.Mesh(new THREE.ConeGeometry(0.3, 1.0, 8), new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.95 }));
  flame2.position.y = 0.8;
  fire.add(flame, flame2);
  const fireGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture('rgba(255,160,60,0.9)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  fireGlow.scale.set(3.7, 3.7, 1);
  fireGlow.position.y = 1.2;
  fire.add(fireGlow);
  scene.add(fire);

  // ---------- 달·해·별 ----------
  const moon = new THREE.Group();
  const moonBody = new THREE.Mesh(new THREE.SphereGeometry(3.2, 32, 24), new THREE.MeshBasicMaterial({ color: 0xfff6d6, fog: false }));
  const moonGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture('rgba(255,244,200,0.8)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  moonGlow.scale.set(26, 26, 1);
  moon.add(moonGlow, moonBody);
  moon.position.set(-30, 30, -60);
  scene.add(moon);
  const sunBody = new THREE.Group();
  const sunDisc = new THREE.Mesh(new THREE.SphereGeometry(3.6, 24, 16), new THREE.MeshBasicMaterial({ color: 0xfff0a0, fog: false }));
  const sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture('rgba(255,230,150,0.8)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  sunGlow.scale.set(30, 30, 1);
  sunBody.add(sunGlow, sunDisc);
  sunBody.position.set(34, 32, -58);
  scene.add(sunBody);
  const R0 = seeded(77);
  const starPos = new Float32Array(260 * 3);
  for (let i = 0; i < 260; i++) {
    const a = R0() * TAU;
    const e = 0.15 + R0() * 0.75;
    const r = 120;
    starPos[i * 3] = Math.cos(a) * Math.cos(e) * r;
    starPos[i * 3 + 1] = Math.sin(e) * r;
    starPos[i * 3 + 2] = Math.sin(a) * Math.cos(e) * r - 20;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 1, fog: false, depthWrite: false }));
  scene.add(stars);
  const flyN = 46;
  const flyPos = new Float32Array(flyN * 3);
  const flySeed = Array.from({ length: flyN }, () => [R0() * TAU, 4 + R0() * 17, R0() * TAU, 0.5 + R0() * 1.5]);
  const flyGeo = new THREE.BufferGeometry();
  flyGeo.setAttribute('position', new THREE.BufferAttribute(flyPos, 3));
  const flies = new THREE.Points(flyGeo, new THREE.PointsMaterial({ color: 0xd8ff7a, size: 5, sizeAttenuation: false, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, map: glowTexture('rgba(220,255,120,1)', 0.1) }));
  scene.add(flies);

  // ---------- 나무 ----------
  // A ring of layered firs. Each tree uses crossed planes so the canopy holds
  // its silhouette when the camera orbits and catches both the sun and fire.
  const R1 = seeded(5);
  const pine = new THREE.TextureLoader().load('/kart/textures/Pine.png');
  pine.colorSpace = THREE.SRGBColorSpace;
  pine.anisotropy = 4;
  const leafMat = new THREE.MeshLambertMaterial({map:pine, alphaTest:.32, side:THREE.DoubleSide});
  const nTrees = low ? 85 : 180;
  const forest = new THREE.InstancedMesh(new THREE.PlaneGeometry(.42,1),leafMat,nTrees*2);
  const tree = new THREE.Object3D();
  for(let i=0;i<nTrees;i++){
    const a = i*2.4, r = 14.8 + R1()*14, h = 4 + R1()*5 + (r-15)*.21;
    tree.position.set(Math.cos(a)*r, h*.41, Math.sin(a)*r);
    tree.scale.set(h*(1+R1()*.48),h,1);
    const tone = new THREE.Color().setRGB(1+R1()*.5,1.3+R1()*.6,1.2+R1()*.8);
    for (let j=0;j<2;j++) {
      tree.rotation.y = a + Math.PI*.5*j;
      tree.updateMatrix();
      forest.setMatrixAt(i*2+j,tree.matrix);
      forest.setColorAt(i*2+j,tone);
    }
  }
  forest.castShadow = !low;
  scene.add(forest);
  // Irregular, feathered borders for the trail and the clearing.
  for (const mesh of [path,plaza]) {
    const g = mesh.geometry, pos=g.attributes.position;
    const fade = new Float32Array(pos.count*4);
    for (let i=0; i<pos.count; i++) {
      const x=pos.getX(i), y=pos.getY(i), a=Math.atan2(y,x);
      const r = Math.hypot(x,y);
      const d = .18*Math.sin(a*13)+.14*Math.cos(a*21)+.09*Math.sin(a*37);
      if(r>0)pos.setXYZ(i,x*(1+d/r),y*(1+d/r),0);
      g.attributes.uv.setXY(i,x*.065+.5,y*.065+.5);
      const rim=mesh===plaza?false:Math.abs(r-FIG_R)>.93;
      fade.set([1,1,1,rim?0:.96],i*4);
    }
    g.setAttribute('color',new THREE.BufferAttribute(fade,4));
  }
  dirtMat.transparent = dirtMat.vertexColors = true;
  dirtMat.depthWrite=false;
  const sparkN = low?32:85;
  const sparks = new THREE.BufferGeometry();
  const trail = new THREE.BufferAttribute(new Float32Array(sparkN*3),3);
  sparks.setAttribute('position',trail);
  const embers = new THREE.Points(sparks, new THREE.PointsMaterial({
    color:0xffab46, size:.12, depthWrite:false, transparent:true, blending:THREE.AdditiveBlending,
    map:glowTexture('rgba(255,150,68,1)')
  }));
  embers.frustumCulled = false;
  fire.add(embers);

  // ---------- 집·사람 ----------
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xffead0, roughness: 0.95, ...plaster });
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x97643c, roughness: 0.9, ...oak });
  const stoneGeo = new THREE.BoxGeometry(0.9, 1.0, 0.22);
  const stoneTop = new THREE.CylinderGeometry(0.45, 0.45, 0.22, 14, 1, false, 0, Math.PI);
  const graveMat = new THREE.MeshStandardMaterial({ color: 0xb4bbc2, roughness: 1, ...plaster });
  const winGeo = new THREE.PlaneGeometry(0.62, 0.62);
  const houseGroup = new THREE.Group();
  scene.add(houseGroup);
  const houses = new Map(); // slot -> { root, fig, winMats, label, grave, alive, pos }
  let list = [];
  const disposables = [];

  function labelTexture(name, color, sub, dead) {
    const c = document.createElement('canvas');
    c.width = 384;
    c.height = 160;
    const g = c.getContext('2d');
    const rr = (x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
    g.globalAlpha = dead ? 0.55 : 1;
    rr(70, 8, 244, 76, 38);
    g.fillStyle = color;
    g.fill();
    g.lineWidth = 6;
    g.strokeStyle = 'rgba(8,10,24,.85)';
    g.stroke();
    g.fillStyle = '#0b0f17';
    g.font = '800 56px "Pretendard Variable", Pretendard, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(name, 192, 48);
    if (sub) {
      g.globalAlpha = 1;
      g.font = '800 44px "Pretendard Variable", Pretendard, sans-serif';
      const w = Math.min(360, g.measureText(sub).width + 44);
      rr(192 - w / 2, 96, w, 56, 28);
      g.fillStyle = 'rgba(8,10,24,.88)';
      g.fill();
      g.fillStyle = '#fff';
      g.fillText(sub, 192, 126);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }

  function buildHouse(p, i, n) {
    const a = (i / n) * TAU - Math.PI / 2 + Math.PI / n;
    const root = new THREE.Group();
    const x = Math.cos(a) * RING_R;
    const z = Math.sin(a) * RING_R;
    root.position.set(x, 0, z);
    root.rotation.y = Math.atan2(-x, -z); // 문이 가운데(+Z 쪽)를 봄
    const body = new THREE.Mesh(new THREE.BoxGeometry(3.0, 2.1, 2.6), wallMat);
    body.position.y = 1.05;
    body.castShadow = body.receiveShadow = true;
    const roofMat = new THREE.MeshStandardMaterial({ color: p.color, roughness: 0.7, ...plaster });
    const roof = new THREE.Mesh(new THREE.ConeGeometry(2.35, 1.5, 4), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1.18, 1, 1.02);
    roof.position.y = 2.1 + 0.75;
    roof.castShadow = true;
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.3, 0.1), doorMat);
    door.position.set(0, 0.65, 1.31);
    const winMats = [];
    for (const sx of [-0.95, 0.95]) {
      const wm = new THREE.MeshStandardMaterial({ color: 0x223, emissive: 0xffc860, emissiveIntensity: 1.2, roughness: 0.4 });
      const w = new THREE.Mesh(winGeo, wm);
      w.position.set(sx, 1.25, 1.31);
      root.add(w);
      winMats.push(wm);
    }
    const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1, 0.4), new THREE.MeshStandardMaterial({ color: 0x8a6a52, roughness: 1, ...plaster }));
    chimney.position.set(0.8, 3.1, -0.3);
    chimney.castShadow = true;
    root.add(body, roof, door, chimney);
    const timber = (x,y,z,w,h,d) => {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(w,h,d),doorMat);
      beam.position.set(x,y,z);
      beam.castShadow = true;
      root.add(beam);
    };
    timber(0,2.06,0,3.25,.15,2.84);
    timber(0,.11,0,3.12,.22,2.7);
    for (const x of [-.95,.95]) {
      timber(x,1.25,1.34,.042,.68,.055);
      timber(x,1.25,1.34,.68,.042,.055);
      timber(x,.91,1.38,.82,.09,.2);
      timber(1.52*x,1.06,1.28,.12,2.08,.15);
    }
    timber(.8,3.59,-.3,.53,.1,.53);
    timber(0,.065,1.59,1,.13,.48);
    // 묘비(죽으면 보임)
    const grave = new THREE.Group();
    const gb = new THREE.Mesh(stoneGeo, graveMat);
    gb.position.y = 0.5;
    const gt = new THREE.Mesh(stoneTop, graveMat);
    gt.rotation.x = Math.PI / 2;
    gt.rotation.z = Math.PI / 2;
    gt.position.y = 1.0;
    gb.castShadow = gt.castShadow = true;
    grave.add(gb, gt);
    grave.position.set(2.5, 0, 2.2);
    grave.rotation.y = 0.2;
    grave.visible = false;
    root.add(grave);
    const labelMat = new THREE.SpriteMaterial({ map: labelTexture(p.name, p.color, '', false), transparent: true, depthWrite: false, fog: false });
    const label = new THREE.Sprite(labelMat);
    label.scale.set(4.2, 1.75, 1);
    label.position.set(0, 5.1, 0);
    root.add(label);
    houseGroup.add(root);
    // 사람
    const rand = seeded(p.slot * 97 + 13);
    const fig = makeHuman({
      tier: low ? 'far' : 'mid', seed: p.slot * 31 + 5,
      outfit: { top: { type: OUTFITS[p.slot % OUTFITS.length], color: p.color }, bottom: { type: 'trousers', color: '#2b2f45' }, shoes: 'sneakers', accent: p.color },
      pose: 'idle'
    });
    const fa = a;
    fig.root.position.set(Math.cos(fa) * FIG_R, 0, Math.sin(fa) * FIG_R);
    fig.root.rotation.y = Math.atan2(-Math.cos(fa), -Math.sin(fa));
    fig.root.scale.setScalar(1.18);
    fig.root.traverse((o) => { if (o.isMesh || o.isSkinnedMesh) { o.castShadow = !low; o.frustumCulled = false; } });
    scene.add(fig.root);
    const phase = rand() * 5;
    const rec = { slot: p.slot, root, fig, winMats, label, labelMat, grave, roofMat, alive: true, pos: new THREE.Vector3(x, 0, z), figBase: fig.root.position.clone(), a, phase, want: 'idle', name: p.name, color: p.color, sub: '', figShown: true, lastKey: '' };
    return rec;
  }

  function clearHouses() {
    for (const h of houses.values()) {
      houseGroup.remove(h.root);
      h.fig.dispose();
      scene.remove(h.fig.root);
      h.labelMat.map.dispose();
      h.labelMat.dispose();
      h.roofMat.dispose();
      h.winMats.forEach((m) => m.dispose());
    }
    houses.clear();
  }

  // 참가자 목록으로 집을 다시 짓습니다. list: [{ slot, name, color }]
  function setPlayers(players) {
    list = players.slice();
    clearHouses();
    list.forEach((p, i) => houses.set(p.slot, buildHouse(p, i, list.length)));
    applyFigVisibility();
  }

  function setLabel(slot, { sub = '', dead = false } = {}) {
    const h = houses.get(slot);
    if (!h) return;
    const key = `${sub}|${dead}`;
    if (h.lastKey === key) return;
    h.lastKey = key;
    h.sub = sub;
    h.labelMat.map.dispose();
    h.labelMat.map = labelTexture(h.name, h.color, sub, dead);
    h.labelMat.needsUpdate = true;
  }

  function setAlive(slot, alive) {
    const h = houses.get(slot);
    if (!h) return;
    h.alive = alive;
    h.grave.visible = !alive;
    applyFigVisibility();
  }

  let phase = 'night'; // 'night' | 'day'
  let blend = 0; // 0 밤 → 1 낮
  let target = 0;
  let figsOut = false; // 낮에만 사람이 밖에 나와 있음
  function applyFigVisibility() {
    for (const h of houses.values()) {
      h.figShown = figsOut && h.alive;
      h.fig.root.visible = h.figShown;
    }
  }
  function setPhase(p, { instant = false } = {}) {
    phase = p;
    target = p === 'day' ? 1 : 0;
    if (instant) blend = target;
    figsOut = p === 'day';
    applyFigVisibility();
  }
  function setFiguresOut(v) { figsOut = v; applyFigVisibility(); }

  // 사람 몸짓: 'idle' | 'wave' | 'point' | 'cheer' | 'clap' | 'sit' 등
  function pose(slot, name) {
    const h = houses.get(slot);
    if (h) h.want = name;
  }
  function poseAll(name) { for (const h of houses.values()) h.want = name; }

  // 빛기둥: 한 집을 비춥니다
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.5, 2.3, 9, 24, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false })
  );
  beam.visible = false;
  scene.add(beam);
  let focusSlot = null;
  let beamTo = 0;
  function focus(slot, color = '#ffffff') {
    focusSlot = slot;
    if (slot == null || !houses.has(slot)) { beamTo = 0; return; }
    beam.material.color.set(color);
    const h = houses.get(slot);
    beam.position.set(h.pos.x, 4.6, h.pos.z);
    beamTo = 0.38;
  }

  // 카메라: 광장 위에서 천천히 흔들리는 시선. focus 가 있으면 그 집 쪽으로 살짝 돈다.
  let camAngle = 0.0;
  let camTarget = 0.0;
  let t = 0;
  const lookAt = new THREE.Vector3(0, 1.8, 0);

  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w / h < 1.5 ? 54 : 42;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  const tmpC = new THREE.Color();
  function mixColor(out, a, b, k) { out.copy(a).lerp(b, k); return out; }

  function tick(dt) {
    t += dt;
    blend += (target - blend) * Math.min(1, dt * 1.6);
    if (Math.abs(target - blend) < 0.002) blend = target;
    const k = blend;
    // 조명
    mixColor(scene.background, NIGHT.sky, DAY.sky, k);
    mixColor(scene.fog.color, NIGHT.fog, DAY.fog, k);
    scene.fog.near = lerp(26, 45, k);
    scene.fog.far = lerp(80, 140, k);
    hemi.color.copy(mixColor(tmpC, NIGHT.hemiSky, DAY.hemiSky, k));
    hemi.groundColor.copy(mixColor(tmpC, NIGHT.hemiGround, DAY.hemiGround, k));
    hemi.intensity = lerp(NIGHT.hemiI, DAY.hemiI, k);
    dir.color.copy(mixColor(tmpC, NIGHT.dir, DAY.dir, k));
    dir.intensity = lerp(NIGHT.dirI, DAY.dirI, k);
    // 해/달 방향
    const ang = lerp(Math.PI * 0.62, Math.PI * 0.38, k);
    dir.position.set(Math.cos(ang) * 22 * (k > 0.5 ? 1 : -1), 26, 12);
    dir.target.position.set(0, 0, 0);
    mixColor(groundMat.color, NIGHT.ground, DAY.ground, k);
    outerMat.color.set(0x1b2a3a).lerp(C('#4f8f4a'), k);
    renderer.toneMappingExposure = lerp(NIGHT.exposure, DAY.exposure, k);
    moon.visible = k < 0.85;
    moonBody.material.opacity = 1;
    moonGlow.material.opacity = 1 - k;
    sunBody.visible = k > 0.15;
    sunGlow.material.opacity = k;
    stars.material.opacity = Math.max(0, 1 - k * 1.6);
    stars.visible = stars.material.opacity > 0.01;
    flies.material.opacity = Math.max(0, 0.9 - k * 1.4);
    flies.visible = flies.material.opacity > 0.01;
    // 모닥불은 밤에 더 밝게
    const flick = 1 + Math.sin(t * 17) * 0.08 + Math.sin(t * 9.3) * 0.06;
    fireLight.intensity = lerp(49, 15, k) * flick;
    for (let i=0;i<sparkN;i++) {
      const u = (t*(.35+(i%8)*.07)+i*.618)%1;
      const a = 5*u+2.4*i, r=.14+.31*u;
      trail.setXYZ(i, Math.sin(a)*r+.8*u*u, .48+u*(1.5+.34*(i%6)), Math.cos(a)*r);
    }
    trail.needsUpdate = true;
    embers.material.opacity = lerp(.97,.35,k);
    flame.scale.set(1 + Math.sin(t * 11) * 0.08, 1 + Math.sin(t * 13 + 1) * 0.14, 1 + Math.cos(t * 12) * 0.08);
    flame2.scale.set(1, 1 + Math.sin(t * 15) * 0.18, 1);
    fireGlow.material.opacity = lerp(1, 0.45, k);
    // 집 창: 살아 있으면 밤에 따뜻하게, 죽으면 꺼짐
    for (const h of houses.values()) {
      const on = h.alive ? lerp(1.5, 0.12, k) : 0;
      for (const m of h.winMats) m.emissiveIntensity = on;
    }
    // 반딧불
    for (let i = 0; i < flyN; i++) {
      const s = flySeed[i];
      const a = s[0] + t * 0.05 * s[3];
      const r = s[1] * 1.15;
      flyPos[i * 3] = Math.cos(a) * r + Math.sin(t * s[3] + s[2]) * 0.8;
      flyPos[i * 3 + 1] = 0.8 + Math.abs(Math.sin(t * 0.7 * s[3] + s[2])) * 2.2;
      flyPos[i * 3 + 2] = Math.sin(a) * r + Math.cos(t * s[3] * 0.8 + s[2]) * 0.8;
    }
    flyGeo.attributes.position.needsUpdate = true;
    // 사람
    for (const h of houses.values()) {
      if (!h.figShown) continue;
      if (h.fig.motion !== h.want) h.fig.pose(h.want, h.phase);
      h.fig.update(dt);
    }
    // 빛기둥
    const bm = beam.material;
    bm.opacity += (beamTo - bm.opacity) * Math.min(1, dt * 5);
    beam.visible = bm.opacity > 0.01;
    // 카메라
    if (focusSlot != null && houses.has(focusSlot)) {
      const h = houses.get(focusSlot);
      camTarget = Math.atan2(h.pos.z, h.pos.x) + Math.PI; // 집 반대편에서 마주 보게
    } else camTarget = Math.sin(t * 0.07) * 0.6 + Math.PI * 0.5;
    const dA = ((camTarget - camAngle + Math.PI * 3) % TAU) - Math.PI;
    camAngle += dA * Math.min(1, dt * (focusSlot != null ? 0.9 : 0.25));
    const R = camera.aspect < 1.5 ? 25 : 20;
    camera.position.set(Math.cos(camAngle) * R, 18 + Math.sin(t * 0.21) * 0.5, Math.sin(camAngle) * R);
    lookAt.set(0, 0.2, 0);
    camera.lookAt(lookAt);
    renderer.render(scene, camera);
  }

  return {
    renderer, scene, camera, houses, setPlayers, setLabel, setAlive, setPhase, setFiguresOut, pose, poseAll, focus, tick, resize,
    get blend() { return blend; },
    get phase() { return phase; },
    stats() { return { houses: houses.size, calls: renderer.info.render.calls, tris: renderer.info.render.triangles }; }
  };
}
