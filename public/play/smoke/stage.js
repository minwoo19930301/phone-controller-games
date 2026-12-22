// 폰 화면의 3D: 호두나무 탁자, 담뱃갑, 담배, 라이터와 불꽃, 크리스털 재떨이.
// 화면 세로 = 10 단위(z=0). 상표·글자·로고는 넣지 않습니다.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export const CIG = { R: 0.25, FILTER: 1.55, PAPER: 5.15 };

const rnd = (() => { let s = 12345; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
function tex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}
const specks = (g, w, h, n, colors, rw, rh) => { for (let i = 0; i < n; i++) { g.fillStyle = colors[(rnd() * colors.length) | 0]; g.fillRect(rnd() * w, rnd() * h, rw * (0.4 + rnd()), rh * (0.4 + rnd())); } };
const paperTex = () => tex(256, 1024, (g, w, h) => {
  g.fillStyle = '#f1ece2'; g.fillRect(0, 0, w, h);
  specks(g, w, h, 9000, ['rgba(120,100,80,.08)', 'rgba(255,255,255,.5)', 'rgba(150,130,100,.06)'], 2, 3);
  for (let y = 0; y < h; y += 9) { g.fillStyle = 'rgba(130,115,95,.05)'; g.fillRect(0, y, w, 2); }
  for (let x = 0; x < w; x += 6) { g.fillStyle = 'rgba(130,115,95,.04)'; g.fillRect(x, 0, 2, h); }
  g.fillStyle = 'rgba(120,105,85,.16)'; g.fillRect(w * 0.82, 0, 3, h);
});
const corkTex = () => tex(256, 256, (g, w, h) => {
  g.fillStyle = '#c98f4f'; g.fillRect(0, 0, w, h);
  specks(g, w, h, 1500, ['#a96d33', '#e3b374', '#b97d40', '#8f5a2a', '#efc991'], 7, 4);
  g.fillStyle = '#d9b56a'; g.fillRect(0, 10, w, 7); g.fillStyle = '#f4dc9c'; g.fillRect(0, 12, w, 2);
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

export function createStage(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(22, 1, 1, 100);
  camera.position.set(0, 0, 5 / Math.tan(11 * Math.PI / 180));
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.02).texture;
  scene.environmentIntensity = 0.55;
  const key = new THREE.DirectionalLight(0xffdfb0, 1.9); key.position.set(-5, 6, 7); scene.add(key);
  const rim = new THREE.DirectionalLight(0x9fb4ff, 0.5); rim.position.set(6, -1, 3); scene.add(rim);
  const flameLight = new THREE.PointLight(0xff9a3c, 0, 9, 1.6); scene.add(flameLight);

  // 탁자
  const table = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x8a7a70, toneMapped: false }));
  table.position.z = -1.4; scene.add(table);
  new THREE.TextureLoader().load('/smoke/img/table.webp', (t) => { t.colorSpace = THREE.SRGBColorSpace; table.material.map = t; table.material.needsUpdate = true; });

  const shadowTex = radial([[0, 'rgba(0,0,0,.62)'], [0.55, 'rgba(0,0,0,.34)'], [1, 'rgba(0,0,0,0)']]);
  const shadow = (w, h) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })); m.position.z = -0.9; scene.add(m); return m; };

  // ---------- 담배 (원점 = 필터 입 끝, +y 가 불 붙는 쪽) ----------
  const { R, FILTER, PAPER } = CIG;
  const cig = new THREE.Group(), roll = new THREE.Group(); cig.add(roll); scene.add(cig);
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
  roll.add(filter, mouth, paper, tobacco, ash, ember, char); cig.add(glow);
  const cigShadow = shadow(1.5, 8);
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
    tip.set(0, top + 0.05, 0); cig.updateMatrixWorld(); tip.applyMatrix4(cig.matrixWorld);
    cigShadow.position.set(cig.position.x + 0.22 - Math.sin(cig.rotation.z) * top / 2, cig.position.y + Math.cos(cig.rotation.z) * top / 2 - 0.2, -0.9); cigShadow.rotation.z = cig.rotation.z; cigShadow.scale.y = (top + 0.6) / 8;
    cigShadow.visible = cig.visible;
  }

  // ---------- 라이터 (원점 = 몸통 가운데) ----------
  const BW = 1.9, BH = 2.55, BD = 0.62, LH = 0.86;
  const nMap = diamondNormal(); nMap.repeat.set(3.4, 4.6);
  const lidN = diamondNormal(); lidN.repeat.set(3.4, 1.55);
  const gold = new THREE.MeshPhysicalMaterial({ color: 0xe6b65c, metalness: 1, roughness: 0.14, envMapIntensity: 1.25 });
  const cut = gold.clone(); cut.normalMap = nMap; cut.normalScale.set(0.75, 0.75);
  const lidCut = gold.clone(); lidCut.normalMap = lidN; lidCut.normalScale.set(0.75, 0.75);
  const sheen = tex(256, 420, (g, w, h) => {
    g.fillStyle = '#120406'; g.fillRect(0, 0, w, h);
    const band = g.createLinearGradient(0, 0, w, h * 0.55);
    [[0, 'rgba(90,14,20,.75)'], [0.3, 'rgba(160,50,48,.55)'], [0.36, 'rgba(255,215,190,.34)'], [0.42, 'rgba(120,30,30,.3)'], [0.7, 'rgba(20,0,4,0)'], [0.86, 'rgba(150,60,40,.22)'], [1, 'rgba(20,0,4,0)']].forEach(([o, c]) => band.addColorStop(o, c));
    g.fillStyle = band; g.fillRect(0, 0, w, h);
    specks(g, w, h, 260, ['rgba(255,200,120,.5)', 'rgba(255,235,180,.35)'], 1.6, 1.6);
  });
  const lacquer = new THREE.MeshPhysicalMaterial({ map: sheen, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 0.9 });
  const lighter = new THREE.Group(), lid = new THREE.Group(), roller = new THREE.Group(); scene.add(lighter);
  const box = (w, h, d, r, m, x = 0, y = 0, z = 0, parent = lighter) => { const b = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 4, r), m); b.position.set(x, y, z); parent.add(b); return b; };
  box(BW, BH, BD, 0.08, cut);
  box(1.24, 2.02, 0.05, 0.02, gold, 0, -0.04, BD / 2 + 0.005);
  box(1.13, 1.91, 0.05, 0.02, lacquer, 0, -0.04, BD / 2 + 0.022);
  box(BW + 0.015, 0.09, BD + 0.015, 0.03, gold, 0, BH / 2 - 0.05);
  box(BW + 0.015, 0.09, BD + 0.015, 0.03, gold, 0, -BH / 2 + 0.05);
  lid.position.set(-BW / 2, BH / 2 + 0.015, 0); lighter.add(lid);
  box(BW, LH, BD, 0.08, lidCut, BW / 2, LH / 2, 0, lid);
  box(BW + 0.015, 0.08, BD + 0.015, 0.03, gold, BW / 2, 0.05, 0, lid);
  box(BW + 0.015, 0.09, BD + 0.015, 0.03, gold, BW / 2, LH - 0.04, 0, lid);
  // 뚜껑 속: 노즐, 바람막이, 옆 톱니
  const inner = new THREE.Group(); inner.position.y = BH / 2; lighter.add(inner);
  box(0.72, 0.5, 0.36, 0.06, gold, 0.36, 0.25, 0, inner);
  const holeM = new THREE.MeshBasicMaterial({ color: 0x140d06 });
  for (let i = 0; i < 6; i++) { const c = new THREE.Mesh(new THREE.CircleGeometry(0.052, 20), holeM); c.position.set(0.17 + (i % 3) * 0.19, 0.19 + ((i / 3) | 0) * 0.17, 0.182); inner.add(c); }
  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.16, 24), gold); nozzle.position.set(0.36, 0.54, 0); inner.add(nozzle);
  const gear = new THREE.Shape();
  for (let i = 0; i <= 56; i++) { const a = i / 56 * Math.PI * 2, r = i % 2 ? 0.335 : 0.29; gear[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
  const gm = new THREE.Mesh(new THREE.ExtrudeGeometry(gear, { depth: 0.3, bevelEnabled: false }), new THREE.MeshStandardMaterial({ color: 0x9a8256, metalness: 1, roughness: 0.34, flatShading: true }));
  gm.position.z = -0.15; roller.add(gm);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.36, 24), gold); hub.rotation.x = Math.PI / 2; roller.add(hub);
  for (let i = 0; i < 3; i++) { const d = new THREE.Mesh(new THREE.CircleGeometry(0.026, 10), holeM); const a = i / 3 * Math.PI * 2; d.position.set(Math.cos(a) * 0.19, Math.sin(a) * 0.19, 0.152); roller.add(d); }
  roller.position.set(-0.4, 0.34, 0.02); inner.add(roller);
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
  const flame = new THREE.Mesh(fg, flameMat); flame.renderOrder = 5; inner.add(flame); flame.position.set(0.36, 0.58, 0.1);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: radial([[0, 'rgba(255,150,60,.5)'], [1, 'rgba(255,120,30,0)']]), blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }));
  inner.add(halo); halo.position.set(0.36, 1.1, 0.2); halo.scale.setScalar(4);
  const sparks = Array.from({ length: 16 }, () => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: radial([[0, '#fff6c8'], [0.3, 'rgba(255,170,50,.8)'], [1, 'rgba(255,120,0,0)']], 32), blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false })); s.scale.setScalar(0.14); s.visible = false; inner.add(s); return { s, vx: 0, vy: 0, life: 0 }; });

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
  const body = new THREE.Mesh(new THREE.BoxGeometry(PW, PH, 0.34), [packSide, packSide, packSide, packSide, packFace, packSide]); body.position.z = 0.48; pack.add(body);
  const foilM = new THREE.MeshStandardMaterial({ color: 0xcfd2d6, metalness: 1, roughness: 0.42, normalMap: diamondNormal(), normalScale: new THREE.Vector2(0.25, 0.25) });
  const foil = new THREE.Mesh(new THREE.PlaneGeometry(PW - 0.08, 1.0), foilM); foil.position.set(0, PH / 2 + 0.2, -0.36); pack.add(foil);
  const flap = new THREE.Mesh(new THREE.BoxGeometry(PW, 1.15, 0.14), packSide); flap.position.set(0, PH / 2 + 1.05, -0.75); flap.rotation.x = -0.5; pack.add(flap);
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
  const tray = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.4), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false }));
  tray.position.z = -0.6; scene.add(tray);
  new THREE.TextureLoader().load('/smoke/img/ashtray.webp', (t) => { t.colorSpace = THREE.SRGBColorSpace; tray.material.map = t; tray.material.needsUpdate = true; });
  const trayShadow = shadow(5.8, 5.8);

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
  function spark() { for (const p of sparks) { p.life = 0.15 + rnd() * 0.25; const a = rnd() * 2.6 + 0.3; p.vx = Math.cos(a) * (1 + rnd() * 2); p.vy = Math.sin(a) * (1 + rnd() * 2.4); p.s.position.set(0.05, 0.55, 0.3); p.s.visible = true; } }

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

  const v = new THREE.Vector3();
  function update(dt, t, st) {
    const open = st.open; // 0 닫힘 → 1 열림
    lid.rotation.z = open * 2.05; inner.visible = open > 0.02;
    roller.rotation.z = st.wheel;
    flameMat.uniforms.uT.value = t; flameMat.uniforms.uSway.value = st.sway; flameMat.uniforms.uA.value = st.flame; flame.visible = st.flame > 0.01;
    halo.material.opacity = st.flame * (0.8 + 0.2 * Math.sin(t * 19)); halo.visible = flame.visible;
    lighter.updateMatrixWorld(); v.set(0.36, 1.1, 1.9).applyMatrix4(inner.matrixWorld); flameLight.position.copy(v); flameLight.intensity = st.flame * (1.7 + Math.sin(t * 23) * 0.35) * (lighter.visible ? 1 : 0);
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
  return { cig, roll, lighter, pack, tray, others, tip, setCig, update, world, puff, dropAsh, spark, BH, LH };
}
