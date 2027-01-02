// 폰 화면의 3D: 호두나무 탁자, 담뱃갑, 담배, 라이터와 불꽃, 황동 테두리 재떨이.
// 화면 세로 = 10 단위(z=0). 상표·글자·로고는 넣지 않습니다.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createLighter, BH, LH } from './lighter.js';

export const CIG = { R: 0.25, FILTER: 1.55, PAPER: 5.15 };

const rnd = (() => { let s = 12345; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
function tex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}
const specks = (g, w, h, n, colors, rw, rh) => { for (let i = 0; i < n; i++) { g.fillStyle = colors[(rnd() * colors.length) | 0]; g.fillRect(rnd() * w, rnd() * h, rw * (0.4 + rnd()), rh * (0.4 + rnd())); } };
// 종이: 아주 옅은 세로 결과 가로 줄무늬, 풀칠한 이음선 하나
const paperTex = () => tex(512, 1024, (g, w, h) => {
  g.fillStyle = '#f0ebe1'; g.fillRect(0, 0, w, h);
  specks(g, w, h, 26000, ['rgba(120,100,80,.07)', 'rgba(255,255,255,.4)'], 1.4, 2.2);
  for (let y = 0; y < h; y += 11) { g.fillStyle = 'rgba(135,120,98,.075)'; g.fillRect(0, y, w, 2.5); g.fillStyle = 'rgba(255,255,255,.22)'; g.fillRect(0, y + 3, w, 2); }
  for (let x = 0; x < w; x += 5) { g.fillStyle = `rgba(135,118,96,${0.02 + rnd() * 0.04})`; g.fillRect(x, 0, 1.4, h); }
  const s = w * 0.9;
  g.fillStyle = 'rgba(110,95,74,.2)'; g.fillRect(s, 0, 2.2, h);
  g.fillStyle = 'rgba(255,255,255,.55)'; g.fillRect(s + 2.2, 0, 2, h);
  g.fillStyle = 'rgba(150,132,105,.06)'; g.fillRect(s - 16, 0, 16, h);
});
// 필터의 코르크 종이: 잘고 옅은 알갱이
const corkTex = () => tex(512, 512, (g, w, h) => {
  const base = g.createLinearGradient(0, 0, 0, h); base.addColorStop(0, '#cd9a62'); base.addColorStop(1, '#c79259'); g.fillStyle = base; g.fillRect(0, 0, w, h);
  specks(g, w, h, 1400, ['rgba(232,190,134,.6)', 'rgba(168,112,60,.42)'], 7, 3);
  specks(g, w, h, 3200, ['rgba(132,80,38,.62)', 'rgba(245,214,164,.7)', 'rgba(110,66,32,.45)'], 2.6, 1.7);
  specks(g, w, h, 9000, ['rgba(120,78,40,.16)', 'rgba(255,230,190,.2)'], 1.3, 1.3);
  g.fillStyle = '#cfae6a'; g.fillRect(0, 20, w, 9); g.fillStyle = '#efd998'; g.fillRect(0, 23, w, 3);
});
// 다이아몬드 커팅: 작은 사각뿔 격자의 법선 지도
const diamondNormal = () => tex(256, 256, (g, w, h) => {
  const img = g.createImageData(w, h), cell = 32;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = ((x + y) % cell) / cell - 0.5, v = (((x - y) % cell) + cell) % cell / cell - 0.5;
    let du = 0, dv = 0; if (Math.abs(u) > Math.abs(v)) du = Math.sign(u); else dv = Math.sign(v);
    const nx = (du + dv) * 0.34, ny = (du - dv) * 0.34, l = Math.hypot(nx, ny, 1), i = (y * w + x) * 4;
    img.data[i] = 128 + 127 * nx / l; img.data[i + 1] = 128 - 127 * ny / l; img.data[i + 2] = 128 + 127 / l; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
}, false);
const radial = (stops, size = 128) => tex(size, size, (g) => { const r = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2); for (const [o, c] of stops) r.addColorStop(o, c); g.fillStyle = r; g.fillRect(0, 0, size, size); });
const puffTex = () => tex(128, 128, (g) => { for (let i = 0; i < 40; i++) { const x = 64 + (rnd() - 0.5) * 60, y = 64 + (rnd() - 0.5) * 60, r = 10 + rnd() * 24; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(235,235,240,.16)'); gr.addColorStop(1, 'rgba(235,235,240,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); } });

let stock;
function buildStock() {
  // ---------- 담배 (원점 = 필터 입 끝, +y 가 불 붙는 쪽) ----------
  const { R, FILTER } = CIG;
  const pTex = paperTex(), cTex = corkTex();
  const paperMat = new THREE.MeshStandardMaterial({ map: pTex, roughness: 0.78, envMapIntensity: 0.22 });
  const filter = new THREE.Mesh(new THREE.CylinderGeometry(R, R, FILTER, 48, 1, true), new THREE.MeshStandardMaterial({ map: cTex, roughness: 0.62 }));
  filter.position.y = FILTER / 2;
  const mouth = new THREE.Mesh(new THREE.CircleGeometry(R, 48), new THREE.MeshStandardMaterial({ color: 0xe8e0cf, roughness: 1 })); mouth.rotation.x = Math.PI / 2;
  const paper = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.992, R * 0.992, 1, 48, 1, true), paperMat);
  const tobacco = new THREE.Mesh(new THREE.CircleGeometry(R * 0.96, 48), new THREE.MeshStandardMaterial({ map: tex(128, 128, (g) => { g.fillStyle = '#6b4a26'; g.fillRect(0, 0, 128, 128); specks(g, 128, 128, 700, ['#3d2812', '#9a7038', '#b98e52', '#55391c'], 8, 3); }), roughness: 1 }));
  tobacco.rotation.x = -Math.PI / 2;
  const ashGeo = new THREE.CylinderGeometry(R * 0.86, R * 0.99, 1, 40, 14, false);
  { const p = ashGeo.attributes.position; for (let i = 0; i < p.count; i++) { const k = 1 + (rnd() - 0.5) * 0.17; p.setXYZ(i, p.getX(i) * k, p.getY(i) + (p.getY(i) > 0.49 ? (rnd() - 0.5) * 0.12 : 0), p.getZ(i) * k); } ashGeo.computeVertexNormals(); }
  const ash = new THREE.Mesh(ashGeo, new THREE.MeshStandardMaterial({ map: tex(256, 256, (g) => { g.fillStyle = '#8d8a85'; g.fillRect(0, 0, 256, 256); specks(g, 256, 256, 3000, ['#4b4845', '#c9c6c0', '#efece6', '#6d6964', '#2e2c2a'], 7, 4); }), roughness: 1, envMapIntensity: 0.3, flatShading: true }));
  const emberMap = tex(256, 32, (g) => { g.fillStyle = '#5a1400'; g.fillRect(0, 0, 256, 32); specks(g, 256, 32, 420, ['#ff5a00', '#ff9a1e', '#ffd36a', '#1a0d08', '#c22d00'], 9, 6); });
  const ember = new THREE.Mesh(new THREE.CylinderGeometry(R * 1.015, R * 1.015, 0.13, 48, 1, true), new THREE.MeshBasicMaterial({ map: emberMap, toneMapped: false }));
  const char = new THREE.Mesh(new THREE.CylinderGeometry(R * 1.004, R * 1.004, 0.11, 48, 1, true), new THREE.MeshBasicMaterial({ color: 0x2a1c12, transparent: true, opacity: 0.82 }));
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: radial([[0, 'rgba(255,190,110,1)'], [0.22, 'rgba(255,110,30,.55)'], [1, 'rgba(255,60,0,0)']]), blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }));
  return {filter, mouth, paper, tobacco, ash, ember, char, glow};
}

export function createCigarette() {
  // Share the paper fibres, cork and baked ash mesh between seats. Each roll
  // keeps its own paper UV transform, ember colour and halo opacity.
  stock ??= buildStock();
  const { R, FILTER, PAPER } = CIG;
  const cig = new THREE.Group(), roll = new THREE.Group();
  const {filter, mouth, paper, tobacco, ash, ember, char, glow} =
    Object.fromEntries(Object.entries(stock).map(([key,part])=>[key,part.clone()]));
  const cTex = filter.material.map;
  paper.material = paper.material.clone();
  const pTex = paper.material.map = paper.material.map.clone();
  ember.material = ember.material.clone();
  const emberMap = ember.material.map;
  glow.material = glow.material.clone();
  cig.add(roll, glow);
  roll.add(filter, mouth, paper, tobacco, ash, ember, char);
  function dispose() {
    pTex.dispose();
    paper.material.dispose();
    ember.material.dispose();
    glow.material.dispose();
  }
  const tip = new THREE.Vector3();
  function setCig({ len, ash: a, lit, heat, t }) {
    const h = Math.max(0.02, len * PAPER), top = FILTER + h, ah = a * PAPER;
    paper.scale.y = h; paper.position.y = FILTER + h / 2; pTex.repeat.y = len; pTex.offset.y = 0;
    const burnt = lit || len < 0.995;
    tobacco.visible = !burnt; tobacco.position.y = top;
    char.visible = burnt; char.position.y = top - 0.05;
    ember.visible = burnt; ember.position.y = top + 0.04;
    const f = 0.85 + 0.15 * Math.sin(t * 11) * Math.sin(t * 6.1);
    ember.material.color.setScalar(lit ? 0.25 + heat * 1.3 * f : 0.12); emberMap.offset.x = Math.sin(t * 0.7) * 0.03;
    ash.visible = burnt; const vis = Math.max(0.06, ah); ash.scale.y = vis; ash.position.y = top + 0.09 + vis / 2;
    glow.position.set(0, top + 0.05, R + 0.05); glow.scale.setScalar(lit ? 0.45 + heat * 1.5 * f : 0.001); glow.material.opacity = Math.min(0.85, heat * 0.8);
    tip.set(0, top + 0.05, 0); cig.updateWorldMatrix(true,false); tip.applyMatrix4(cig.matrixWorld);
    return top;
  }
  return { cig, roll, tip, setCig, cTex, dispose };
}

export function createStage(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(22, 1, 1, 100);
  camera.position.set(0, 0, 5 / Math.tan(11 * Math.PI / 180));
  let reflection;
  function lightRoom() {
    const pm = new THREE.PMREMGenerator(renderer);
    const environment = new RoomEnvironment();
    try {
      reflection?.dispose();
      reflection = pm.fromScene(environment, 0.02);
      scene.environment = reflection.texture;
    } finally {
      environment.dispose();
      pm.dispose();
    }
  }
  lightRoom();
  scene.environmentIntensity = 0.55;
  const key = new THREE.DirectionalLight(0xffdfb0, 1.9); key.position.set(-5, 6, 7); scene.add(key);
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=THREE.PCFShadowMap;
  key.castShadow=true;
  key.shadow.mapSize.set(512,512);
  Object.assign(key.shadow.camera,{left:-6,right:6,top:7,bottom:-7,near:.5,far:26});
  key.shadow.bias=-.00042;
  key.shadow.normalBias=.013;
  key.shadow.radius=2.4;
  const rim = new THREE.DirectionalLight(0x9fb4ff, 0.5); rim.position.set(6, -1, 3); scene.add(rim);
  const flameLight = new THREE.PointLight(0xff9a3c, 0, 9, 1.6); scene.add(flameLight);

  // 탁자
  const wood = (suffix) => new THREE.TextureLoader().load('/burger/finish/kitchen_wood-' + suffix + '.webp');
  const maple = wood('Diffuse');
  maple.colorSpace = THREE.SRGBColorSpace;
  const table = new THREE.Mesh(new THREE.BoxGeometry(1, 1, .26), new THREE.MeshStandardMaterial({
    map: maple, color: 0x9e7454, normalMap: wood('nor_gl'), roughnessMap: wood('Rough'), roughness:.76
  }));
  table.position.z = -1.55; table.receiveShadow=true; scene.add(table);

  const shadowTex = radial([[0, 'rgba(0,0,0,.62)'], [0.55, 'rgba(0,0,0,.34)'], [1, 'rgba(0,0,0,0)']]);
  const shadow = (w, h) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })); m.position.z = -0.9; scene.add(m); return m; };

  const { PAPER, R } = CIG;
  const { cig, roll, tip, cTex, setCig: updateCig } = createCigarette();
  scene.add(cig);
  const cigShadow = shadow(1.5, 8);
  function setCig(state) {
    const top = updateCig(state);
    cigShadow.position.set(cig.position.x + 0.22 - Math.sin(cig.rotation.z) * top / 2, cig.position.y + Math.cos(cig.rotation.z) * top / 2 - 0.2, -0.9); cigShadow.rotation.z = cig.rotation.z; cigShadow.scale.y = (top + 0.6) / 8;
    cigShadow.visible = cig.visible;
  }

  // ---------- 라이터 (lighter.js) ----------
  const lt = createLighter(renderer);
  const lighter = lt.group; scene.add(lighter);
  const lighterShadow = shadow(3.4, 5.2);

  // 불꽃
  const flameMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, uniforms: { uT: { value: 0 }, uSway: { value: 0 }, uA: { value: 0 } },
    vertexShader: 'varying vec2 vUv; uniform float uSway, uT; void main(){ vUv=uv; vec3 p=position; float h=uv.y*uv.y; p.x+=uSway*h*.9+sin(uT*17.+uv.y*7.)*.028*h+sin(uT*29.)*.014*h; p.y*=1.+.06*sin(uT*21.)*sin(uT*8.3); gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.); }',
    fragmentShader: `uniform float uT,uA; varying vec2 vUv;
    void main(){ vec2 p=vec2((vUv.x-.5)*2., vUv.y);
      float w=.62*sqrt(clamp(p.y/.28,0.,1.))*pow(clamp(1.-(p.y-.28)/.72,0.,1.),.95); if(p.y<.02||w<=0.) discard;
      float d=abs(p.x)/w; float body=1.-smoothstep(.55,1.05,d);
      vec3 col=mix(vec3(1.,.42,.05), vec3(1.,.93,.68), (1.-smoothstep(.0,.75,d))*smoothstep(.12,.36,p.y)*(1.-smoothstep(.55,.95,p.y)));
      col=mix(vec3(.12,.32,1.), col, smoothstep(.04,.24,p.y));
      col*=1.-.55*(1.-smoothstep(0.,.5,d))*(1.-smoothstep(.1,.3,p.y));
      gl_FragColor=vec4(col, body*uA*(1.-smoothstep(.82,1.,p.y)*.6)); }` });
  const fg = new THREE.PlaneGeometry(0.62, 1.55, 8, 24); fg.translate(0, 0.775, 0);
  const flame = new THREE.Mesh(fg, flameMat); flame.renderOrder = 5; scene.add(flame); // 불꽃은 라이터가 기울어도 늘 위로
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: radial([[0, 'rgba(255,150,60,.3)'], [1, 'rgba(255,120,30,0)']]), blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }));
  scene.add(halo); halo.scale.setScalar(4);
  const sparks = Array.from({ length: 16 }, () => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: radial([[0, '#fff6c8'], [0.3, 'rgba(255,170,50,.8)'], [1, 'rgba(255,120,0,0)']], 32), blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false })); s.scale.setScalar(0.1); s.visible = false; scene.add(s); return { s, vx: 0, vy: 0, life: 0 }; });

  const v = new THREE.Vector3();
  // 화면에 보이는 자리를 z=0 평면 좌표로
  function anchor(name) { lt.point(name, v); const k = camera.position.z / (camera.position.z - v.z); return { x: v.x * k, y: v.y * k }; }

  // ---------- 담뱃갑 (상표 없음) ----------
  const pack = new THREE.Group(); scene.add(pack);
  const face = tex(512, 720, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#1d2b4a'); gr.addColorStop(0.5, '#0f1830'); gr.addColorStop(1, '#090e1e'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    specks(g, w, h, 5000, ['rgba(255,255,255,.035)', 'rgba(0,0,0,.12)'], 2, 2);
    const foil = g.createLinearGradient(0, 0, w, h); ['#8a6a2c', '#f6dc99', '#a9843c', '#fbe9b4', '#8a6a2c'].forEach((c, i) => foil.addColorStop(i / 4, c));
    g.strokeStyle = foil; g.fillStyle = foil; g.lineWidth = 8; g.strokeRect(30, 30, w - 60, h - 60); g.lineWidth = 2; g.strokeRect(48, 48, w - 96, h - 96);
    g.save(); g.translate(w / 2, h * 0.47);
    for (let i = 0; i < 24; i++) { g.rotate(Math.PI / 12); g.beginPath(); g.moveTo(0, -78); g.lineTo(7, -128 - (i % 2) * 28); g.lineTo(0, -188 + (i % 2) * 50); g.lineTo(-7, -128 - (i % 2) * 28); g.fill(); }
    g.rotate(Math.PI / 4); g.lineWidth = 5; g.strokeRect(-46, -46, 92, 92); g.fillRect(-24, -24, 48, 48); g.restore();
  });
  const packSide = new THREE.MeshPhysicalMaterial({ color: 0x121c36, roughness: 0.4, clearcoat: 0.5 });
  const packFace = new THREE.MeshPhysicalMaterial({ map: face, roughness: 0.34, metalness: 0.15, clearcoat: 0.7 });
  const PW = 3.1, PH = 4.3;
  const body = new THREE.Mesh(new RoundedBoxGeometry(PW, PH, .34, 3, .036), [packSide, packSide, packSide, packSide, packFace, packSide]); body.position.z = 0.48; pack.add(body);
  const foilM = new THREE.MeshStandardMaterial({ color: 0xcfd2d6, metalness: 1, roughness: 0.42, normalMap: diamondNormal(), normalScale: new THREE.Vector2(0.25, 0.25) });
  const foil = new THREE.Mesh(new THREE.PlaneGeometry(PW - 0.08, 1.0), foilM); foil.position.set(0, PH / 2 + 0.2, -0.36); pack.add(foil);
  const flap = new THREE.Mesh(new RoundedBoxGeometry(PW, 1.15, .14, 3, .027), packSide); flap.position.set(0, PH / 2 + 1.05, -0.75); flap.rotation.x = -0.5; pack.add(flap);
  const flapIn = new THREE.Mesh(new THREE.PlaneGeometry(PW - 0.22, 0.95), new THREE.MeshStandardMaterial({ color: 0xd8cdb4, roughness: 0.8 })); flapIn.position.z = 0.075; flap.add(flapIn);
  const others = new THREE.Group(); pack.add(others);
  const capM = new THREE.MeshStandardMaterial({ color: 0xece4d2, roughness: 1 });
  [[-1.18, 0.55, 0.05], [-0.66, 0.62, 0.0], [-0.34, 0.45, -0.28], [0.66, 0.6, 0.02], [1.18, 0.52, 0.04], [0.92, 0.42, -0.28], [-0.92, 0.4, -0.28], [0.34, 0.45, -0.3]].forEach(([x, up, z]) => {
    const g = new THREE.Group();
    const f = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 0.9, 32, 1, false), [new THREE.MeshStandardMaterial({ map: cTex, roughness: 0.62 }), capM, capM]); g.add(f);
    g.position.set(x, PH / 2 + up - 0.45, z); others.add(g);
  });
  const packShadow = shadow(5, 6.4);

  // ---------- 재떨이 ----------
  const tray = new THREE.Group();
  tray.position.z = -.6;
  scene.add(tray);
  const glaze = new THREE.MeshPhysicalMaterial({ color:0x1b2528, roughness:.29, clearcoat:.64 });
  const brass = new THREE.MeshStandardMaterial({color:0xc69a5b,roughness:.27,metalness:.86});
  const profile = [[0,-.42],[1.7,-.42],[1.94,-.28],[2.1,.08],[2.12,.19],[2.05,.26],
    [1.93,.26],[1.85,.19],[1.75,-.04],[1.53,-.14],[.01,-.14],[0,-.14]];
  const bowl = new THREE.Mesh(new THREE.LatheGeometry(profile.map(([x,y])=>new THREE.Vector2(x,y)),72),glaze);
  bowl.rotation.x=Math.PI/2; tray.add(bowl);
  for(const [radius,tube,z] of [[2,.065,.27],[1.51,.019,-.13]]){
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius,tube,12,72),brass);
    ring.position.z=z; tray.add(ring);
  }
  for(let i=0;i<4;i++){
    const rest=new THREE.Mesh(new RoundedBoxGeometry(.23,.38,.13,3,.059),brass);
    const a=i*Math.PI/2+.42;
    rest.position.set(-Math.sin(a)*1.97,Math.cos(a)*1.97,.29);
    rest.rotation.z=a;
    tray.add(rest);
  }
  const trayShadow = shadow(5.8, 5.8);
  // Keep only solid surfaces in the light pass. Smoke, sparks and the
  // translucent contact gradients do not cast rectangular shadows.
  for (const object of [tray,pack,lighter,cig]) object.traverse(part=>{
    if (!part.isMesh || part.material.transparent) return;
    part.castShadow=true;
    part.receiveShadow=true;
  });
  for (const m of [cigShadow,packShadow,lighterShadow,trayShadow]) m.material.opacity=.64;
  const ashBits = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1),
    new THREE.MeshStandardMaterial({roughness:.94,flatShading:true}),84);
  const bit = new THREE.Object3D();
  for(let i=0;i<ashBits.count;i++){
    const angle=rnd()*Math.PI*2, radius=Math.sqrt(rnd())*1.38;
    const s=.012+.044*rnd()**2;
    bit.scale.set(s,s*(.4+rnd()),s*.47);
    bit.position.set(Math.sin(angle)*radius,Math.cos(angle)*radius,-.14+s*.4);
    bit.rotation.set(rnd()*.5,rnd()*.5,angle);
    bit.updateMatrix();
    ashBits.setMatrixAt(i,bit.matrix);
    ashBits.setColorAt(i,new THREE.Color().setScalar(.025+rnd()**2*.34));
  }
  tray.add(ashBits);

  // ---------- 연기·재 ----------
  const pTx = puffTex();
  const puffs = Array.from({ length: 90 }, () => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: pTx, transparent: true, depthWrite: false, depthTest: false })); s.visible = false; s.renderOrder = 4; scene.add(s); return { s, age: 0, life: 0 }; });
  let pi = 0;
  function puff(x, y, { vx = 0, vy = 1, size = 0.3, grow = 0.5, alpha = 0.4, life = 2.4 } = {}) {
    const p = puffs[pi = (pi + 1) % puffs.length];
    Object.assign(p, { age: 0, life, vx, vy, size, grow, alpha, ph: rnd() * 6 });
    p.s.position.set(x, y, 0.5); p.s.material.rotation = rnd() * 6; p.s.visible = true;
  }
  const flakeM = new THREE.MeshStandardMaterial({ color: 0x9a958d, roughness: 1, envMapIntensity: 0.2, flatShading: true });
  const flakeG = new THREE.DodecahedronGeometry(0.06, 0); flakeG.scale(1.2, 0.45, 0.8);
  const flakes = Array.from({ length: 30 }, () => { const m = new THREE.Mesh(flakeG, flakeM); m.visible = false; scene.add(m); return { m, life: 0 }; });
  function dropAsh(amount) {
    const n = Math.min(flakes.length, Math.round(8 + amount * 100));
    for (let i = 0; i < n; i++) { const f = flakes[i]; f.life = 1.1; f.vx = (rnd() - 0.5) * 3; f.vy = rnd() * 1.2; f.m.visible = true; f.m.position.set(tip.x + (rnd() - 0.5) * 0.4, tip.y + rnd() * amount * PAPER, 0.3); f.m.scale.setScalar(0.5 + rnd()); }
  }
  function spark() { for (const p of sparks) { p.life = 0.15 + rnd() * 0.25; const a = rnd() * 2.6 + 0.3; p.vx = Math.cos(a) * (1 + rnd() * 2); p.vy = Math.sin(a) * (1 + rnd() * 2.4); lt.point('roller', v); p.s.position.set(v.x + 0.2, v.y + 0.12, v.z + 0.2); p.s.visible = true; } }

  function resize() {
    const w = innerWidth, h = innerHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    const th = 10 * (camera.position.z + 1.4) / camera.position.z;
    const s = Math.max(th * w / h / (2 / 3), th) * 1.04;
    table.scale.set(s * 2 / 3, s, 1);
  }
  addEventListener('resize', resize); resize();
  /** 화면 px → z=0 평면 좌표 */
  const world = (px, py) => ({ x: (px - innerWidth / 2) / innerHeight * 10, y: (innerHeight / 2 - py) / innerHeight * 10 });

  function update(dt, t, st) {
    key.position.set(-3.8 + st.gx*1.25, 5.7 - st.gy*.8, 8.9);
    pack.rotation.y=st.gx*.09;
    pack.rotation.x=-st.gy*.055;
    const open = st.open; // 0 닫힘 → 1 열림
    lt.lid.rotation.z = open * 2.12; lt.inner.visible = open > 0.02;
    lt.roller.rotation.z = -st.wheel;
    lt.pose(st.gx, st.gy, t);
    lt.point('flame', v);
    flame.position.copy(v); halo.position.set(v.x, v.y + 0.55, v.z + 0.1);
    flameMat.uniforms.uT.value = t; flameMat.uniforms.uSway.value = st.sway; flameMat.uniforms.uA.value = st.flame; flame.visible = st.flame > 0.01 && lighter.visible;
    halo.material.opacity = st.flame * (0.8 + 0.2 * Math.sin(t * 19)); halo.visible = flame.visible;
    flameLight.position.set(v.x, v.y + 0.5, v.z + 1.7); flameLight.intensity = flame.visible ? st.flame * (0.65 + Math.sin(t * 23) * 0.15) : 0;
    lighterShadow.visible = lighter.visible; lighterShadow.position.set(lighter.position.x + 0.3, lighter.position.y - 0.25, -0.9);
    packShadow.visible = pack.visible; packShadow.position.set(pack.position.x + 0.3, pack.position.y - 0.2, -0.95);
    trayShadow.visible = tray.visible; trayShadow.position.set(tray.position.x + 0.2, tray.position.y - 0.25, -0.95);
    for (const p of sparks) if (p.life > 0) { p.life -= dt; p.vy -= dt * 6; p.s.position.x += p.vx * dt; p.s.position.y += p.vy * dt; if (p.life <= 0) p.s.visible = false; }
    for (const p of puffs) if (p.s.visible) {
      p.age += dt; const u = p.age / p.life; if (u >= 1) { p.s.visible = false; continue; }
      p.s.position.x += (p.vx + Math.sin(t * 1.7 + p.ph + p.s.position.y * 1.6) * 0.35 * u) * dt; p.s.position.y += p.vy * dt;
      p.s.scale.setScalar(p.size + p.grow * p.age); p.s.material.opacity = p.alpha * Math.min(1, p.age * 5) * (1 - u) * (1 - u);
    }
    for (const f of flakes) if (f.life > 0) { f.life -= dt; f.vy -= dt * 9; f.m.position.x += f.vx * dt; f.m.position.y += f.vy * dt; f.m.rotation.x += dt * 8; if (f.life <= 0) f.m.visible = false; }
    renderer.render(scene, camera);
  }
  // 렌더 타깃의 반사 지도는 WebGL 컨텍스트가 돌아와도 자동으로 채워지지 않습니다.
  function restore() {
    lightRoom();
    lt.restore();
    resize();
  }
  return { cig, roll, lighter, pack, tray, others, tip, setCig, update, world, anchor, puff, dropAsh, spark, BH, LH, restore };
}
