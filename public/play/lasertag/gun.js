// 화면 아래 3D 블래스터(직접 만든 모양): 무기마다 생김새가 다르고, 반동·총구 섬광·깊이로 뻗는 광선을 그립니다.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const BEAM = [0x57f0ff, 0xffb13d, 0xd68bff];

export function createGun(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  const camera = new THREE.PerspectiveCamera(48, 0.5, 0.05, 80);
  const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(-1.5, 2, 1.5); scene.add(key);
  const rim = new THREE.DirectionalLight(0x8fb8ff, 1.2); rim.position.set(2, 0.5, -1.5); scene.add(rim);

  const metal = new THREE.MeshStandardMaterial({ color: 0x8d97aa, metalness: 0.92, roughness: 0.34 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1b1f2a, metalness: 0.65, roughness: 0.46 });
  const grip = new THREE.MeshStandardMaterial({ color: 0x14161d, metalness: 0.1, roughness: 0.82 });
  const accent = new THREE.MeshStandardMaterial({ color: 0x2a3550, metalness: 0.8, roughness: 0.28 });
  const glow = new THREE.MeshStandardMaterial({ color: 0x0a0c10, emissive: 0x57f0ff, emissiveIntensity: 2.4, roughness: 0.3 });
  const team = new THREE.MeshStandardMaterial({ color: 0xff5a5f, emissive: 0xff5a5f, emissiveIntensity: 0.9, metalness: 0.3, roughness: 0.4 });

  // 옆모습(z-y 평면)을 그려 두께를 준 덩어리. z 는 앞(-)쪽이 총구입니다.
  function slab(points, width, mat, bevel = 0.012) {
    const s = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(-z, y)));
    const g = new THREE.ExtrudeGeometry(s, { depth: width, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 4 });
    g.translate(0, 0, -width / 2);
    g.rotateY(Math.PI / 2);
    return new THREE.Mesh(g, mat);
  }
  const tube = (r, len, mat, x, y, z, seg = 28) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), mat); m.rotation.x = Math.PI / 2; m.position.set(x, y, z); return m; };
  const ring = (r, t, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.TorusGeometry(r, t, 12, 32), mat); m.position.set(x, y, z); return m; };
  const box = (w, h, d, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); return m; };

  function common(g) {
    g.add(slab([[0.06, -0.04], [0.2, -0.05], [0.34, -0.34], [0.23, -0.37], [0.11, -0.13], [0.02, -0.1]], 0.085, grip, 0.018));
    g.add(slab([[-0.08, -0.06], [0.07, -0.06], [0.05, -0.15], [-0.05, -0.15]], 0.03, dark, 0.006));
  }
  function pulse() {
    const g = new THREE.Group(); common(g);
    g.add(slab([[-0.46, 0.0], [-0.4, 0.11], [-0.1, 0.13], [0.18, 0.1], [0.24, -0.02], [0.12, -0.07], [-0.4, -0.06]], 0.11, metal));
    g.add(slab([[-0.42, 0.11], [-0.36, 0.17], [-0.05, 0.17], [0.08, 0.13]], 0.065, dark));
    for (const x of [-0.067, 0.067]) { g.add(box(0.012, 0.028, 0.34, glow, x, 0.04, -0.17)); g.add(box(0.014, 0.05, 0.12, team, x, -0.018, 0.05)); }
    g.add(tube(0.042, 0.14, dark, 0, 0.04, -0.52));
    g.add(ring(0.045, 0.009, glow, 0, 0.04, -0.59));
    for (let i = 0; i < 4; i++) g.add(box(0.072, 0.006, 0.018, accent, 0, 0.19, -0.3 + i * 0.06));
    g.add(box(0.018, 0.04, 0.02, dark, 0, 0.21, -0.36));
    g.userData.muzzle = new THREE.Vector3(0, 0.04, -0.61);
    return g;
  }
  function burst() {
    const g = new THREE.Group(); common(g);
    g.add(slab([[-0.34, -0.07], [-0.34, 0.14], [-0.2, 0.17], [0.2, 0.13], [0.3, -0.02], [0.12, -0.08]], 0.17, metal, 0.02));
    for (const [x, y] of [[-0.052, 0.07], [0.052, 0.07], [0, -0.012]]) { g.add(tube(0.047, 0.2, dark, x, y, -0.42)); g.add(ring(0.047, 0.01, glow, x, y, -0.525)); }
    g.add(box(0.2, 0.03, 0.07, accent, 0, 0.165, -0.14));
    for (let i = 0; i < 3; i++) for (const x of [-0.098, 0.098]) g.add(box(0.012, 0.11, 0.022, glow, x, 0.035, -0.14 + i * 0.07));
    g.add(box(0.16, 0.07, 0.15, team, 0, -0.085, -0.2));
    g.userData.muzzle = new THREE.Vector3(0, 0.045, -0.54);
    return g;
  }
  function lance() {
    const g = new THREE.Group(); common(g);
    g.add(slab([[-0.2, -0.05], [-0.14, 0.11], [0.24, 0.11], [0.42, 0.03], [0.4, -0.08], [0.18, -0.06]], 0.095, metal));
    g.add(tube(0.03, 0.62, dark, 0, 0.035, -0.46));
    for (let i = 0; i < 6; i++) g.add(ring(0.052, 0.012, i % 2 ? glow : accent, 0, 0.035, -0.26 - i * 0.085));
    for (const x of [-0.055, 0.055]) g.add(slab([[-0.82, 0.02], [-0.2, 0.0], [-0.2, 0.06], [-0.82, 0.05]], 0.012, team, 0.004).translateX(x));
    g.add(tube(0.035, 0.26, dark, 0, 0.19, -0.02)); g.add(ring(0.035, 0.008, glow, 0, 0.19, -0.152)); g.add(box(0.03, 0.06, 0.05, dark, 0, 0.14, -0.02));
    g.userData.muzzle = new THREE.Vector3(0, 0.035, -0.8);
    return g;
  }

  const rig = new THREE.Group(); scene.add(rig);
  const models = [pulse(), burst(), lance()];
  models.forEach((m, i) => { m.visible = i === 0; rig.add(m); });

  // 섬광과 광선
  const dot = document.createElement('canvas'); dot.width = dot.height = 128;
  const dx = dot.getContext('2d'), grad = dx.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.25, 'rgba(255,255,255,.75)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
  dx.fillStyle = grad; dx.fillRect(0, 0, 128, 128);
  const map = new THREE.CanvasTexture(dot);
  const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map, blending: THREE.AdditiveBlending, depthTest: false, transparent: true, opacity: 0 }));
  scene.add(flash);
  const flashLight = new THREE.PointLight(0x57f0ff, 0, 2); scene.add(flashLight);
  const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true); beamGeo.translate(0, 0.5, 0); beamGeo.rotateX(Math.PI / 2);
  const beams = [];
  const up = new THREE.Vector3(), from = new THREE.Vector3(), to = new THREE.Vector3();

  let W = 1, H = 1, cur = 0, kick = 0, kickV = 0, swap = 0, reloadT = 0, reloadLen = 0, last = performance.now();
  const baseY = -0.33;
  function resize() {
    W = canvas.clientWidth || innerWidth; H = canvas.clientHeight || innerHeight;
    renderer.setSize(W, H, false);
    camera.aspect = W / H; camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize); resize();

  function muzzleWorld(v) { rig.updateMatrixWorld(true); return models[cur].localToWorld(v.copy(models[cur].userData.muzzle)); }
  function beam(a, b, color, radius, life) {
    const mat = new THREE.MeshBasicMaterial({ color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const m = new THREE.Mesh(beamGeo, mat);
    m.position.copy(a); m.lookAt(b); m.scale.set(radius, radius, a.distanceTo(b));
    scene.add(m); beams.push({ m, t: 0, life, radius });
  }
  // aim: 화면 좌표(-1~1). 맞은 곳이 있으면 그 지점까지.
  function fire(w, aim = { x: 0, y: 0 }) {
    kickV = [2.2, 3.8, 5][w];
    muzzleWorld(from);
    const depth = 14;
    up.set(aim.x, aim.y, 0.5).unproject(camera).normalize();
    to.copy(up).multiplyScalar(depth);
    const c = BEAM[w];
    if (w === 1) for (let i = 0; i < 6; i++) beam(from, to.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2.4, (Math.random() - 0.5) * 2.4, 0)), c, 0.006, 0.13);
    else { beam(from, to, 0xffffff, w === 2 ? 0.008 : 0.004, w === 2 ? 0.32 : 0.12); beam(from, to, c, w === 2 ? 0.028 : 0.014, w === 2 ? 0.4 : 0.14); }
    flash.position.copy(from); flash.material.color.setHex(c); flash.material.opacity = 1; flash.scale.setScalar(w === 1 ? 0.55 : 0.38);
    flashLight.position.copy(from); flashLight.color.setHex(c); flashLight.intensity = 3;
  }
  function select(w) {
    cur = w; swap = 1;
    models.forEach((m, i) => { m.visible = i === w; });
    glow.emissive.setHex(BEAM[w]);
  }
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    kickV += (-kick * 120 - kickV * 14) * dt; kick += kickV * dt;
    swap = Math.max(0, swap - dt * 4);
    if (reloadT > 0) reloadT = Math.max(0, reloadT - dt);
    const rl = reloadLen ? Math.sin(Math.PI * (1 - reloadT / reloadLen)) * (reloadT > 0 ? 1 : 0) : 0;
    const t = now / 1000;
    // 화면 아래 가운데에서 살짝 오른쪽, 총구는 조준점을 향합니다.
    const halfW = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.05 * camera.aspect;
    rig.position.set(Math.min(0.15, halfW * 0.4) + Math.sin(t * 1.3) * 0.003, baseY - swap * 0.35 - rl * 0.12 + Math.sin(t * 2.1) * 0.004, -1.2 + kick * 0.5);
    rig.rotation.set(0.1 + kick * 1.3 - rl * 0.7, 0.13, rl * 0.6);
    rig.scale.setScalar(0.52);
    flash.material.opacity *= Math.pow(0.0001, dt * 4);
    flashLight.intensity *= Math.pow(0.001, dt * 3);
    for (let i = beams.length - 1; i >= 0; i--) {
      const b = beams[i]; b.t += dt;
      const k = b.t / b.life;
      if (k >= 1) { scene.remove(b.m); b.m.material.dispose(); beams.splice(i, 1); continue; }
      b.m.material.opacity = 1 - k;
      b.m.scale.x = b.m.scale.y = b.radius * (1 - k * 0.6);
    }
    renderer.render(scene, camera);
  }
  return {
    fire, select, frame, resize,
    reload(sec) { reloadT = reloadLen = sec; },
    setColor(c) { team.color.set(c); team.emissive.set(c); },
    setVisible(v) { rig.visible = v; }
  };
}
