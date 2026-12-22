// 마피아 게임 장면: 가운데 모닥불 광장을 둘러싼 집(사람마다 한 채, 지붕은 자리 색), 낮밤 조명 전환, 달·별·반딧불.
// game.js 가 setPlayers / setPhase / kill / focus / pose 로 알려 주고 매 프레임 tick(dt) 을 부르면 여기서 그립니다.
// 외부 모델 파일 없이 모두 코드로 만듭니다. 사람은 /common/human.js 의 몸을 씁니다.
import * as THREE from 'three';
import { makeHuman } from '/common/human.js';

import { cottageFactory, courtyard, campfire } from './village.js';

const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;
const C = (h) => new THREE.Color(h);
const RING_R = 8.6; // 집이 놓이는 원 반지름
const FIG_R = 5.5; // 사람이 서는 원 반지름
const OUTFITS = ['tshirt', 'hoodie', 'polo', 'jersey', 'shirt'];

// 낮과 밤의 조명표(0 = 밤, 1 = 낮)
const NIGHT = {
  sky: C('#0f2640'), fog: C('#153c4e'), hemiSky: C('#a6d4ff'), hemiGround: C('#4e4868'), hemiI: 1.2,
  dir: C('#a2d9ff'), dirI: 1.75, ground: C('#6a99ae'), exposure: 1.05
};
const DAY = {
  sky: C('#8fc6f2'), fog: C('#cfe6f7'), hemiSky: C('#cfe6ff'), hemiGround: C('#8a7a52'), hemiI: 1.05,
  dir: C('#ffe8b9'), dirI: 2.5, ground: C('#bad8c6'), exposure: 0.95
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
  const meadow = surface('/golf/nature/leafy_grass.webp', 24, .04);
  const gravel = surface('/kart/textures/Gravel.jpg', 4, .033);
  const oak = surface('/orchestra/oak.jpg', 1);
  const plaster = surface('/kart/textures/Concrete.jpg', 1);
  // ---------- 땅 ----------
  const groundMat = new THREE.MeshStandardMaterial({ color: 0x2c4a45, roughness: 1, ...meadow });
  const ground = new THREE.Mesh(new THREE.CircleGeometry(36, 64), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  const outerMat = new THREE.MeshStandardMaterial({ color: 0x1b2a3a, roughness: 1 });
  const outer = new THREE.Mesh(new THREE.RingGeometry(35.9, 90, 64), outerMat);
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
  // 광장 바닥은 인원이 많으면 함께 넓어집니다.
  const court = new THREE.Group();
  scene.add(court);
  const lanterns = courtyard(court, plaster, oak);
  const flame = campfire();
  fire.add(flame);
  const fireGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture('rgba(255,160,60,0.9)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  fireGlow.scale.set(2.4, 2.4, 1);
  fireGlow.position.y = 1.2;
  fire.add(fireGlow);
  scene.add(fire);

  // ---------- 달·해·별 ----------
  const moon = new THREE.Group();
  const moonBody = new THREE.Mesh(new THREE.SphereGeometry(3.2, 32, 24), new THREE.MeshBasicMaterial({ color: 0xfff6d6, fog: false }));
  const moonGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture('rgba(255,244,200,0.8)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  moonGlow.scale.set(19, 19, 1);
  moon.add(moonGlow, moonBody);
  moon.position.set(-8, 13, -60);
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
  const treeSeeds = Array.from({length:nTrees}, (_, i) => {
    const a = i*2.4, r = 14.8 + R1()*14, h = 4 + R1()*5 + (r-15)*.21;
    return {a, r, h, w: 1+R1()*.48, tone: new THREE.Color().setRGB(1+R1()*.5,1.3+R1()*.6,1.2+R1()*.8)};
  });
  // 마을이 커지면 숲을 바깥으로 밀어냅니다(나무 크기는 그대로).
  function placeForest(k) {
    treeSeeds.forEach(({a, r, h, w, tone}, i) => {
      tree.position.set(Math.cos(a)*r*k, h*.41, Math.sin(a)*r*k);
      tree.scale.set(h*w,h,1);
      for (let j=0;j<2;j++) {
        tree.rotation.y = a + Math.PI*.5*j;
        tree.updateMatrix();
        forest.setMatrixAt(i*2+j,tree.matrix);
        forest.setColorAt(i*2+j,tone);
      }
    });
    forest.instanceMatrix.needsUpdate = true;
    forest.computeBoundingSphere();
  }
  placeForest(1);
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
  const cottage = cottageFactory(oak, plaster);
  const lobbyVillage = new THREE.Group();
  const lobbyRoofs = ['#285067','#a14f41','#284656','#ad6339','#345464','#844654','#597477'];
  lobbyRoofs.forEach((color,i) => {
    const a = (i-3)*.55;
    const root = new THREE.Group();
    root.position.set(8.15*Math.sin(a),0,-8.15*Math.cos(a));
    root.rotation.y = -a;
    cottage(root, color);
    lobbyVillage.add(root);
  });
  scene.add(lobbyVillage);
  const stoneGeo = new THREE.BoxGeometry(0.9, 1.0, 0.22);
  const stoneTop = new THREE.CylinderGeometry(0.45, 0.45, 0.22, 14, 1, false, 0, Math.PI);
  const graveMat = new THREE.MeshStandardMaterial({ color: 0xb4bbc2, roughness: 1, ...plaster });
  const houseGroup = new THREE.Group();
  scene.add(houseGroup);
  const houses = new Map(); // slot -> { root, fig, winMats, label, grave, alive, pos }

  let spread = 1; // 인원에 따른 마을 크기 배수
  let inset = 0; // 큰 화면 오른쪽을 가리는 명단 너비(px). 그만큼 마을을 왼쪽으로 옮겨 보여 줍니다.
  function setSpread(n) {
    spread = Math.max(1, (n * 0.62) / RING_R);
    court.scale.set(spread, 1, spread);
    ground.scale.set(spread, spread, 1); outer.scale.set(spread, spread, 1);
    plaza.scale.set(spread, spread, 1); path.scale.set(spread, spread, 1); // 눕힌 원판이라 y 가 앞뒤
    placeForest(spread);
    sc.left = sc.bottom = -17 * spread; sc.right = sc.top = 17 * spread; sc.far = 70 * spread;
    sc.updateProjectionMatrix();
  }

  let labelsOn = true;
  // 죽은 사람 묘비 위에 떠 있는 작은 유령(모두 같은 모양을 나눠 씁니다)
  const ghostGeo = (() => {
    const pts = [[0, 1.5], [.2, 1.46], [.36, 1.34], [.46, 1.12], [.49, .82], [.52, .45], [.6, .1], [.63, 0]].map(([x, y]) => new THREE.Vector2(x, y));
    const g = new THREE.LatheGeometry(pts, 28);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { // 치맛자락 물결
      const y = p.getY(i);
      if (y < .5) { const k = 1 - y / .5, a = Math.atan2(p.getZ(i), p.getX(i)); p.setY(i, y + Math.sin(a * 6) * .1 * k); p.setX(i, p.getX(i) * (1 + Math.sin(a * 6) * .1 * k)); p.setZ(i, p.getZ(i) * (1 + Math.sin(a * 6) * .1 * k)); }
    }
    g.computeVertexNormals();
    return g;
  })();
  const ghostMat = new THREE.MeshStandardMaterial({ color: 0xeaf4ff, emissive: 0x8fb8e8, emissiveIntensity: .45, roughness: .6, transparent: true, opacity: .86, side: THREE.DoubleSide });
  const ghostEye = new THREE.MeshBasicMaterial({ color: 0x14202c });
  const ghostEyeGeo = new THREE.SphereGeometry(.075, 12, 10);
  function makeGhost() {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(ghostGeo, ghostMat));
    for (const x of [-.16, .16]) { const e = new THREE.Mesh(ghostEyeGeo, ghostEye); e.position.set(x, 1.12, .43); e.scale.set(1, 1.5, .6); g.add(e); }
    const m = new THREE.Mesh(ghostEyeGeo, ghostEye); m.position.set(0, .88, .47); m.scale.set(.8, 1, .5); g.add(m);
    return g;
  }

  let manyHouses = false;
  function labelTexture(name, color, sub, dead) {
    const c = document.createElement('canvas');
    c.width = 448;
    c.height = 176;
    const g = c.getContext('2d');
    const rr = (x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
    g.font = '800 62px "Pretendard Variable", Pretendard, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    let shown = name; // 긴 이름은 말줄임
    const MAX_TEXT = manyHouses ? 280 : 396; // 큰 판에서는 이름표를 짧게
    if (g.measureText(shown).width > MAX_TEXT) { while (shown && g.measureText(`${shown}…`).width > MAX_TEXT) shown = shown.slice(0, -1); shown += '…'; }
    const pw = Math.max(170, g.measureText(shown).width + 40);
    g.globalAlpha = dead ? 0.85 : 1;
    rr(224 - pw / 2, 6, pw, 84, 42);
    g.fillStyle = dead ? '#8b90a6' : color;
    g.fill();
    g.lineWidth = 6;
    g.strokeStyle = 'rgba(8,10,24,.85)';
    g.stroke();
    g.fillStyle = '#0b0f17';
    g.fillText(shown, 224, 51);
    let sw = 0;
    if (sub) {
      g.globalAlpha = 1;
      g.font = '800 52px "Pretendard Variable", Pretendard, sans-serif';
      const w = sw = Math.min(420, g.measureText(sub).width + 48);
      rr(224 - w / 2, 102, w, 68, 34);
      g.fillStyle = 'rgba(8,10,24,.9)';
      g.fill();
      g.fillStyle = '#fff';
      g.fillText(sub, 224, 138, 396);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    t.userData.w = Math.max(pw + 6, sub ? Math.min(420, sw) : 0);
    return t;
  }

  function buildHouse(p, i, n) {
    const a = (i / n) * TAU - Math.PI / 2 + Math.PI / n;
    const root = new THREE.Group();
    const x = Math.cos(a) * RING_R * spread;
    const z = Math.sin(a) * RING_R * spread;
    root.position.set(x, 0, z);
    root.rotation.y = Math.atan2(-x, -z); // 문이 가운데(+Z 쪽)를 봄
    const { roofMat, winMats } = cottage(root,p.color);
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
    const ghost = makeGhost();
    ghost.visible = false;
    scene.add(ghost);
    const labelMat = new THREE.SpriteMaterial({ map: labelTexture(p.name, p.color, '', false), transparent: true, depthWrite: false, depthTest: false, fog: false, sizeAttenuation: false, toneMapped: false });
    const label = new THREE.Sprite(labelMat);
    label.renderOrder = 5;
    label.position.set(0, 4.35, 0);
    root.add(label);
    houseGroup.add(root);
    // 사람
    const rand = seeded(p.slot * 97 + 13);
    const fig = makeHuman({
      tier: low || n > 12 ? 'far' : 'mid', seed: p.slot * 31 + 5,
      outfit: { top: { type: OUTFITS[p.slot % OUTFITS.length], color: p.color }, bottom: { type: 'trousers', color: '#2b2f45' }, shoes: 'sneakers', accent: p.color },
      pose: 'idle'
    });
    const fa = a;
    fig.root.position.set(Math.cos(fa) * FIG_R * spread, 0, Math.sin(fa) * FIG_R * spread);
    fig.root.rotation.y = Math.atan2(-Math.cos(fa), -Math.sin(fa));
    fig.root.scale.setScalar(1.24);
    fig.root.traverse((o) => { if (o.isMesh || o.isSkinnedMesh) { o.castShadow = !low; o.frustumCulled = false; } });
    scene.add(fig.root);
    const phase = rand() * 5;
    const rec = { slot: p.slot, i, labelW: labelMat.map.userData.w, lift: 0, ghost, ghostAt: 0, root, fig, winMats, label, labelMat, grave, roofMat, alive: true, pos: new THREE.Vector3(x, 0, z), figBase: fig.root.position.clone(), a, phase, want: 'idle', name: p.name, color: p.color, sub: '', figShown: true, lastKey: '' };
    return rec;
  }

  function clearHouses() {
    for (const h of houses.values()) {
      houseGroup.remove(h.root);
      h.root.traverse((mesh) => { if (mesh.isInstancedMesh) mesh.dispose(); });
      h.fig.dispose();
      scene.remove(h.fig.root, h.ghost);
      h.labelMat.map.dispose();
      h.labelMat.dispose();
      h.roofMat.dispose();
      h.winMats.forEach((m) => m.dispose());
    }
    houses.clear();
  }

  // 참가자 목록으로 집을 다시 짓습니다. list: [{ slot, name, color }]
  function setPlayers(players) {
    lobbyVillage.visible = players.length === 0;
    clearHouses();
    manyHouses = players.length > 13;
    applyInset();
    camera.updateProjectionMatrix();
    setSpread(players.length);
    players.forEach((p, i) => houses.set(p.slot, buildHouse(p, i, players.length)));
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
    h.labelW = h.labelMat.map.userData.w;
    h.labelMat.needsUpdate = true;
  }

  function setAlive(slot, alive) {
    const h = houses.get(slot);
    if (!h) return;
    if (h.alive && !alive) h.ghostAt = t; // 서 있던 자리에서 떠오릅니다
    h.alive = alive;
    h.grave.visible = !alive;
    h.ghost.visible = !alive;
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

  function applyInset() {
    const w = window.innerWidth, h = window.innerHeight;
    // 큰 판은 뒤쪽 이름표가 위 단계 줄에 닿지 않게 마을을 살짝 내려 보여 줍니다.
    if (inset) camera.setViewOffset(w, h, inset / 2, h * (manyHouses ? -0.014 : 0.012), w, h); else camera.clearViewOffset();
  }
  function setInset(px) { if (px === inset) return; inset = px; applyInset(); camera.updateProjectionMatrix(); }
  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w / h < 1.5 ? 54 : 42;
    applyInset();
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  // 이름표가 화면에서 서로 겹치면 뒤쪽 것을 위로 밀어 올립니다(앞쪽·지목된 사람이 먼저 자리를 잡음).
  const tmpV = new THREE.Vector3();
  function spreadLabels(dt) {
    const H = window.innerHeight, W = window.innerWidth;
    camera.updateMatrixWorld();
    const list = [];
    for (const h of houses.values()) {
      h.label.visible = labelsOn;
      h.root.updateWorldMatrix(true, false);
      tmpV.copy(h.label.position).applyMatrix4(h.root.matrixWorld).project(camera);
      const unit = h.label.scale.y * camera.projectionMatrix.elements[5] * H / 2; // 이름표 그림(176칸)의 화면 높이
      const k = unit / 176;
      const x = tmpV.x * W / 2, y = -tmpV.y * H / 2;
      list.push({ h, unit, x, y, hw: h.labelW * k / 2 + 3, top: -88 * k, bot: (h.sub ? 84 : 4) * k });
    }
    list.sort((a, b) => (b.h.slot === focusSlot) - (a.h.slot === focusSlot) || b.y - a.y);
    const placed = [];
    for (const a of list) {
      let up = 0;
      for (let pass = 0; pass < 12; pass++) {
        const hit = placed.find((b) => Math.abs(a.x - b.x) < a.hw + b.hw && a.y - up + a.top < b.y - b.up + b.bot && a.y - up + a.bot > b.y - b.up + b.top);
        if (!hit) break;
        up = a.y + a.bot - (hit.y - hit.up + hit.top) + 2;
      }
      a.up = up;
      placed.push(a);
      const want = up / a.unit;
      a.h.lift += (want - a.h.lift) * Math.min(1, dt * 7);
      a.h.label.center.set(.5, .5 - a.h.lift);
    }
  }
  function setLabelsVisible(v) { labelsOn = v; }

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
    scene.fog.near = lobbyVillage.visible ? 14 : lerp(27, 41, k) * spread;
    scene.fog.far = lobbyVillage.visible ? 47 : lerp(70, 108, k) * spread;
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
    outerMat.color.set(0x1b2a3a).lerp(C('#879460'), k);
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
    fireLight.intensity = lerp(33, 8, k) * flick;
    for (let i=0;i<sparkN;i++) {
      const u = (t*(.35+(i%8)*.07)+i*.618)%1;
      const a = 5*u+2.4*i, r=.14+.31*u;
      trail.setXYZ(i, Math.sin(a)*r+.8*u*u, .48+u*(1.5+.34*(i%6)), Math.cos(a)*r);
    }
    trail.needsUpdate = true;
    embers.material.opacity = lerp(.97,.35,k);
    flame.material.uniforms.time.value = t;
    lanterns.emissiveIntensity = lerp(2.8, .16, k);
    fireGlow.material.opacity = lerp(.73, .3, k);
    // 집 창: 살아 있으면 밤에 따뜻하게, 죽으면 꺼짐
    for (const h of houses.values()) {
      const on = h.alive ? lerp(2.5, 0.08, k) : 0;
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
    // 유령: 서 있던 자리에서 솟아 그 자리에 둥실 떠 있습니다
    for (const h of houses.values()) {
      if (!h.ghost.visible) continue;
      const u = Math.min(1, (t - h.ghostAt) / 1.6), e = 1 - (1 - u) ** 3;
      h.ghost.position.set(h.figBase.x, .35 + e * .55 + Math.sin(t * 1.5 + h.phase) * .16, h.figBase.z);
      h.ghost.scale.setScalar(.3 + e * .8);
      h.ghost.rotation.y = Math.atan2(camera.position.x - h.figBase.x, camera.position.z - h.figBase.z) + Math.sin(t * .8 + h.phase) * .35;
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
    if (lobbyVillage.visible) {
      camera.position.set(.85+1.85*Math.sin(t*.08), 3.35+.22*Math.sin(t*.2), 11.6);
      lookAt.set(-2.75,1.94,0);
    } else {
      const zoom = spread > 1 ? spread * (houses.size > 13 ? 0.94 : 0.91) : 1;
      const R = (camera.aspect < 1.5 ? 23 : 22.5) * zoom;
      camera.position.set(Math.cos(camAngle)*R, (21+12*(spread-1))*zoom+.42*Math.sin(t*.21), Math.sin(camAngle)*R);
      lookAt.set(0, .76, 0);
    }
    // Pull near-side nameplates down the roof, clear of people in the square.
    for (const h of houses.values()) {
      const near = THREE.MathUtils.smoothstep(Math.cos(h.a - camAngle), .42, 1);
      h.label.position.set(0, 4.35-.73*near, -.63*near);
      // 이름표는 거리와 상관없이 화면에서 같은 크기
      const big = houses.size > 14 ? 0.076 : houses.size > 10 ? 0.082 : 0.092;
      const sy = (big * 2) / camera.projectionMatrix.elements[5];
      h.label.scale.set(sy * (448 / 176), sy, 1);
      h.label.renderOrder = h.slot === focusSlot ? 9 : 5; // 지목된 사람 이름표는 맨 위에
    }
    camera.lookAt(lookAt);
    spreadLabels(dt);
    flame.quaternion.copy(camera.quaternion);
    renderer.render(scene, camera);
  }

  return {
    renderer, scene, camera, houses, setInset, setPlayers, setLabel, setLabelsVisible, setAlive, setPhase, setFiguresOut, pose, poseAll, focus, tick, resize,
    get blend() { return blend; },
    get phase() { return phase; },
    stats() { return { houses: houses.size, calls: renderer.info.render.calls, tris: renderer.info.render.triangles }; }
  };
}
