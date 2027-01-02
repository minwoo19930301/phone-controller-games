// 화면 아래 3D 블래스터(직접 만든 모양)와 빛줄기. 카메라에 비친 장소의 빛·색·잡음을 총에도 그대로 입힙니다.
// 사람에게 닿는 빛·보호막·불꽃은 fx.js 가 같은 화면에 먼저 그립니다.
import { buildBlasters } from './blasters.js';
import { createFx } from './fx.js';
import { gripPose } from './optics.mjs';
import * as THREE from 'three';

const BEAM = [0x57f0ff, 0xffb13d, 0xd68bff];

export function createGun(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  renderer.autoClear = false;
  const fx = createFx();
  // 총에 비치는 것은 지금 카메라에 보이는 그 장소입니다. 작은 장면을 앞뒤로 접어 둘러싼 풍경처럼 씁니다.
  const EW = 64, EH = 32, pmrem = new THREE.PMREMGenerator(renderer);
  const around = new Float32Array(EW * EH * 3).fill(0.22), half = new Uint16Array(EW * EH * 4).fill(THREE.DataUtils.toHalfFloat(1));
  const wrap = new THREE.DataTexture(half, EW, EH, THREE.RGBAFormat, THREE.HalfFloatType);
  wrap.mapping = THREE.EquirectangularReflectionMapping; wrap.minFilter = wrap.magFilter = THREE.LinearFilter;
  let environment = null, envAt = -1e9, envFirst = true;
  const linear = Array.from({ length: 256 }, (_, i) => { const v = i / 255; return v < 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  function reflect(pic) {
    const k = envFirst || !pic ? 1 : 0.4;
    for (let y = 0; y < EH; y++) for (let x = 0; x < EW; x++) {
      const n = (y * EW + x) * 3;
      let v = [0.22, 0.22, 0.22];
      if (pic) {
        // 가운데가 정면. 옆과 뒤는 거울처럼 접습니다. 위아래 끝은 장면 끝 색으로 이어집니다.
        let u = Math.abs(((x + 0.5) / EW * 2 + 0.5) % 2 - 1); u = 0.06 + 0.88 * u;
        const w = Math.max(0.03, Math.min(0.97, 0.5 + ((y + 0.5) / EH - 0.5) * 1.5));
        const i = (Math.min(pic.h - 1, w * pic.h | 0) * pic.w + Math.min(pic.w - 1, u * pic.w | 0)) * 4;
        const r = pic.data[i], g = pic.data[i + 1], b = pic.data[i + 2], top = Math.max(r, g, b) / 255;
        const lamp = 1 + 7 * Math.max(0, (top - 0.86) / 0.14) ** 2; // 하얗게 날아간 창·전등은 실제로 훨씬 밝습니다
        const grey = (linear[r] + linear[g] + linear[b]) / 3; // 나뭇잎뿐인 곳에서도 총이 초록 총이 되지 않게 색은 절반만
        v = [r, g, b].map((q) => (grey * 0.5 + linear[q] * 0.5) * lamp);
      }
      for (let c = 0; c < 3; c++) { around[n + c] += (v[c] - around[n + c]) * k; half[((EH - 1 - y) * EW + x) * 4 + c] = THREE.DataUtils.toHalfFloat(around[n + c]); }
    }
    envFirst = !pic;
    wrap.needsUpdate = true;
    environment = pmrem.fromEquirectangular(wrap, environment);
    scene.environment = environment.texture;
  }
  reflect(null);
  const camera = new THREE.PerspectiveCamera(48, 0.5, 0.05, 80);
  const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(-1.5, 2, 1.5); scene.add(key);
  // 가늠자가 몸체에, 총이 손에 드리우는 그림자. 빛이 센 곳에서만 또렷합니다.
  const HELD = new THREE.Vector3(0.03, -0.36, -1.05);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  key.castShadow = true; key.shadow.mapSize.set(768, 768); key.shadow.bias = -0.0006; key.shadow.normalBias = 0.004; key.shadow.radius = 3;
  Object.assign(key.shadow.camera, { left: -0.55, right: 0.55, top: 0.55, bottom: -0.55, near: 0.2, far: 4.5 });
  key.target.position.copy(HELD); scene.add(key.target);
  const rim = new THREE.DirectionalLight(0x8fb8ff, 1.2); rim.position.set(2, 0.5, -1.5); scene.add(rim);

  const { models, grip, glow, paint, setAmmo } = buildBlasters();
  // 카메라 그림과 같은 검정·색조·잡음을 총에도 넣습니다. 그래야 따로 오려 붙인 것처럼 보이지 않습니다.
  const feed = { uLift: { value: 0 }, uTint: { value: new THREE.Vector3(1, 1, 1) }, uGrain: { value: 0.02 }, uTick: { value: 0 } };
  function matchFeed(material) {
    if (material.userData.feed) return;
    material.userData.feed = true;
    material.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, feed);
      sh.fragmentShader = sh.fragmentShader.replace('void main() {', `uniform float uLift, uGrain, uTick; uniform vec3 uTint;
        float feedNoise(vec2 p){ p = fract(p * vec2(234.34, 435.345)); p += dot(p, p + 34.23); return fract(p.x * p.y); }
        void main() {`).replace('#include <dithering_fragment>', `
        vec2 cell = floor(gl_FragCoord.xy / 1.4) + uTick;
        float gr = feedNoise(cell) + feedNoise(cell + 7.7) - 1.;
        float lum = dot(gl_FragColor.rgb, vec3(.3, .59, .11));
        gl_FragColor.rgb = mix(uTint * uLift, vec3(1.), gl_FragColor.rgb) + gr * uGrain * (1.1 - .7 * lum);`);
    };
  }
  rig0(models, grip.mesh);
  function rig0(...roots) { for (const root of roots.flat()) root.traverse((n) => { if (!n.isMesh) return; [n.material].flat().forEach((m) => { matchFeed(m); if (m.metalness > 0.5) { m.roughness *= 0.68; m.envMapIntensity = 1.35; } }); n.castShadow = n.receiveShadow = !n.material.isMeshBasicMaterial; }); }
  const tint = new THREE.Color(), fieldNow = { x: 0, y: 0.5, contrast: 2, low: 10 };
  function ambient(light, dt) {
    if (!light) return;
    const k = 1 - Math.exp(-dt * 4), f = light.field;
    if (f) {
      for (const n of ['x', 'y', 'contrast', 'low']) fieldNow[n] += (f[n] - fieldNow[n]) * k * 0.6;
      tint.setRGB(...f.key, THREE.SRGBColorSpace); key.color.lerp(tint, k);
      // 밝은 곳이 있는 쪽에서 빛이 옵니다. 화면 위쪽이면 머리 위·앞에서.
      key.position.set(fieldNow.x * 3.4 - 0.35, 1.25 + Math.max(-0.4, fieldNow.y) * 1.1, 0.75 - Math.abs(fieldNow.x) * 0.6).normalize().multiplyScalar(2.2).add(HELD);
      key.shadow.intensity = Math.min(0.92, 0.25 + fieldNow.contrast * 0.22);
      rim.position.set(fieldNow.x * 3, 0.9, -2.4); rim.color.lerp(tint, k);
      scene.environmentIntensity += (2.3 + 0.5 * Math.max(0, 1 - light.level / 90) - scene.environmentIntensity) * k;
      key.intensity += (Math.min(4.6, 0.15 + light.level / 80 * (0.5 + fieldNow.contrast * 0.55)) - key.intensity) * k;
      rim.intensity += (Math.max(0.35, light.level / 110 * fieldNow.contrast * 0.7) - rim.intensity) * k;
      feed.uLift.value += (Math.min(0.07, fieldNow.low / 255 * 0.7) - feed.uLift.value) * k;
      feed.uGrain.value += (f.grain - feed.uGrain.value) * k;
      feed.uTint.value.set(...f.tint);
      return;
    }
    tint.setRGB(0.64 + light.r / 370, 0.64 + light.g / 370, 0.64 + light.b / 370);
    key.color.lerp(tint, k);
    key.position.x += (-1.1 + 5 * light.direction - key.position.x) * k;
    key.intensity = light.power * 2.05;
    rim.intensity += (light.rim - rim.intensity) * k;
  }
  const rig = new THREE.Group(); scene.add(rig);
  rig.add(grip.mesh);
  models.forEach((m, i) => { m.visible = i === 0; rig.add(m); });

  // 섬광과 광선
  const dot = document.createElement('canvas'); dot.width = dot.height = 128;
  const dx = dot.getContext('2d'), grad = dx.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.25, 'rgba(255,255,255,.75)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
  dx.fillStyle = grad; dx.fillRect(0, 0, 128, 128);
  const map = new THREE.CanvasTexture(dot);
  const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map, blending: THREE.AdditiveBlending, depthTest: false, transparent: true, opacity: 0 }));
  scene.add(flash);
  const spill = new THREE.PointLight(BEAM[0], 0.015, 0.25);
  spill.position.set(0, 0.14, -0.055); rig.add(spill);
  const flashLight = new THREE.PointLight(0x57f0ff, 0, 2); scene.add(flashLight);
  // 빛줄기: 카메라를 보는 띠. 가운데는 하얗고 가장자리로 번지며, 멀어질수록 원근대로 가늘어집니다.
  const beamGeo = new THREE.PlaneGeometry(2, 1, 1, 12); beamGeo.translate(0, 0.5, 0);
  const beamShader = {
    vertexShader: `uniform vec3 a, b; uniform float wide, thin; varying vec2 vP; void main(){ vP = position.xy; vec3 p = mix(a, b, position.y); vec3 s = normalize(cross(b - a, p)); float w = max(wide, -p.z * thin); gl_Position = projectionMatrix * viewMatrix * vec4(p + s * position.x * w, 1.); }`,
    fragmentShader: `precision highp float; varying vec2 vP; uniform vec3 color; uniform float fade, age, seed, miss, day;
      float h(float n){ return fract(sin(n * 127.1 + seed) * 4375.5); }
      void main(){ float x = abs(vP.x), y = vP.y; float core = exp(-x * x * 90.), body = exp(-x * x * 16.), haze = exp(-x * x * 3.4) * (1. - x);
        float head = smoothstep(0., .06, age * 26. - y + .08), i = floor(y * 34.), flick = .82 + .18 * mix(h(i), h(i + 1.), fract(y * 34.));
        float far = mix(1., 1. - smoothstep(.35, 1., y), miss);
        vec3 c = (vec3(1.) * core * 1.1 + color * body * .85 + color * haze * mix(.34, .12, day)) * fade * head * flick * far;
        gl_FragColor = vec4(c, (core * .55 + body * .2) * fade * head * far); }`
  };
  const beams = [];
  const from = new THREE.Vector3();

  let W = 1, H = 1, cur = 0, kick = 0, kickV = 0, swap = 0, last = performance.now();
  let swayX = 0, swayY = 0, lost = false, drawn = -1, day = 1, shift = { x: 0, y: 0 };
  const shiftBy = { x: 0, y: 0 };
  function onLost() { lost = true; }
  function onRestored() { lost = false; resize(); }
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);
  // 카메라 그림(세로 1280)보다 또렷하면 총만 떠 보입니다. 카메라와 비슷한 촘촘함으로 그립니다.
  function resize() {
    if (lost || !innerWidth || !innerHeight) return;
    W = innerWidth; H = innerHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(860000 / (W * H))));
    renderer.setSize(W, H, false);
    camera.aspect = W / H; camera.updateProjectionMatrix();
    drawn = -1;
  }
  addEventListener('resize', resize); resize();

  function muzzleWorld(v) { rig.updateMatrixWorld(true); return models[cur].localToWorld(v.copy(models[cur].userData.muzzle)); }
  const rayTo = (x, y, depth, out) => out.set(x / W * 2 - 1, 1 - y / H * 2, 0.5).unproject(camera).normalize().multiplyScalar(depth);
  function beam(color, wide, life, end) {
    const u = (value) => ({ value });
    const mat = new THREE.ShaderMaterial({ ...beamShader, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { a: u(new THREE.Vector3()), b: u(new THREE.Vector3()), color: u(new THREE.Color(color).convertLinearToSRGB()), wide: u(wide), thin: u(0.0022), fade: u(1), age: u(0), seed: u(Math.random() * 9), miss: u(end.id == null ? 1 : 0), day: u(day) } });
    const m = new THREE.Mesh(beamGeo, mat); m.frustumCulled = false;
    scene.add(m); beams.push({ m, t: 0, life, end });
  }
  // end: 맞은 사람이면 { id, pin(몸에 붙은 자리), dist(m), x, y }, 허공이면 { x, y }. 화면 좌표(CSS px)
  function fire(w, end = {}) {
    kickV = [2.2, 3.8, 5][w];
    const c = BEAM[w], to = { x: W / 2, y: H / 2, dist: 26, ...end };
    if (w === 1) for (let i = 0; i < 6; i++) {
      const a = i * 1.047 + Math.random() * 0.6, r = H * (0.008 + 0.028 * Math.random());
      beam(c, 0.008, 0.13, { ...to, dx: Math.cos(a) * r, dy: Math.sin(a) * r });
    } else beam(c, w === 2 ? 0.032 : 0.02, w === 2 ? 0.42 : 0.15, to);
    if (to.id != null) fx.impact(to.id, to.pin, c, [0.75, 1.15, 1.35][w], performance.now() + 30);
    flash.material.color.setHex(c); flash.material.opacity = 1; flash.scale.setScalar(w === 1 ? 0.5 : 0.34); flash.material.rotation = Math.random() * 6;
    flashLight.color.setHex(c); flashLight.intensity = 3;
  }
  function warm() {
    fx.warm(true); models.forEach((m) => { m.visible = true; });
    beam(BEAM[0], 0.01, 1, { x: 0, y: 0, dist: 5 });
    renderer.render(fx.scene, fx.camera); renderer.render(scene, camera); renderer.clear();
    const b = beams.pop(); scene.remove(b.m); // 재질은 남겨 둡니다. 버리면 다음 발에 셰이더를 다시 만듭니다
    fx.warm(false); models.forEach((m, i) => { m.visible = i === cur; });
  }
  warm();
  function select(w) {
    cur = w; swap = 1;
    models.forEach((m, i) => { m.visible = i === w; });
    glow.color.setHex(BEAM[w]); spill.color.setHex(BEAM[w]);
  }
  function frame(now, light, reload = 0, world = null) {
    if (lost) return;
    const people = world ? world.people : [];
    if (world) { shiftBy.x += world.shift.x - shift.x; shiftBy.y += world.shift.y - shift.y; shift = { ...world.shift }; }
    const effects = Boolean(world) && fx.busy(now, people);
    // Idle breathing does not need the display's full 90/120 Hz refresh.
    if (!beams.length && !reload && !swap && !(effects && world.seq !== drawn) && !fx.lively && Math.abs(kickV) < 0.03 &&
        Math.abs(swayX) + Math.abs(swayY) < 0.002 && now - last < 31) return;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (world) drawn = world.seq;
    if (light && light.field) day = Math.min(1, light.level / 105);
    feed.uTick.value = Math.floor(now / 33) % 97;
    // 풍경은 1초에 두 번만 새로 비춥니다.
    if (world && world.picture && now - envAt > (envFirst ? 0 : 500)) { envAt = now; reflect(world.picture); }
    kickV += (-kick * 120 - kickV * 14) * dt; kick += kickV * dt;
    swap = Math.max(0, swap - dt * 4);
    // HUD와 같은 시계를 써서 저속 기기나 화면 잠금 뒤에도 제때 복귀합니다.
    const rl = Math.sin(Math.PI * reload);
    const t = now / 1000;
    // 화면 아래 가운데에서 살짝 오른쪽, 총구는 조준점을 향합니다.
    ambient(light, dt);
    swayX *= Math.exp(-8 * dt); swayY *= Math.exp(-8 * dt);
    const pose = gripPose(camera.aspect, t, swayX, swayY);
    rig.position.set(pose.x, pose.y - swap * 0.35 - rl * 0.037, -1.13 + kick * 0.4);
    rig.rotation.set(pose.pitch + kick * 1.3 - rl * 0.54, pose.yaw, -0.024 + rl * 0.58 + swayX, 'YXZ');
    rig.scale.setScalar(pose.scale);
    grip.follow();
    muzzleWorld(from); flash.position.copy(from); flashLight.position.copy(from);
    flash.material.opacity *= Math.pow(0.0001, dt * 4);
    flashLight.intensity *= Math.pow(0.001, dt * 3);
    for (let i = beams.length - 1; i >= 0; i--) {
      const b = beams[i]; b.t += dt;
      const k = b.t / b.life;
      if (k >= 1) { scene.remove(b.m); b.m.material.dispose(); beams.splice(i, 1); continue; }
      const u = b.m.material.uniforms, e = b.end, p = e.id != null && people.find((q) => q.id === e.id);
      // 빛줄기 끝은 화면이 아니라 맞은 몸에 붙어 있습니다.
      if (p) { e.x = p.x + p.w / 2 + e.pin.u * p.tall; e.y = p.y + e.pin.v * p.tall; } else { e.x += shiftBy.x; e.y += shiftBy.y; }
      u.a.value.copy(from); rayTo(e.x + (e.dx || 0), e.y + (e.dy || 0), Math.max(1.6, e.dist), u.b.value);
      u.age.value = b.t; u.fade.value = (1 - k) ** 1.5; u.day.value = day;
    }
    renderer.clear();
    if (effects) {
      fx.update(now, dt, { ...world, W, H, shift: { ...shiftBy }, field: light && light.field, level: day });
      renderer.render(fx.scene, fx.camera);
      renderer.clearDepth();
    }
    shiftBy.x = shiftBy.y = 0;
    renderer.render(scene, camera);
  }
  return {
    fire, select, frame, resize, setAmmo,
    armour: (id) => fx.armour(id, performance.now()),
    clearEffects: () => fx.clear(),
    dispose() {
      removeEventListener('resize', resize);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      fx.dispose(); pmrem.dispose();
      const owned = new Set([beamGeo, environment, wrap]);
      scene.traverse(node => {
        if (!node.isSprite && node.geometry) owned.add(node.geometry);
        if (!node.material) return;
        owned.add(node.material);
        if (node.material.map) owned.add(node.material.map);
      });
      for (const item of owned) item.dispose();
      renderer.dispose();
      lost = true;
    },
    get lost() { return lost; },
    sway(dx, dy) {
      swayX = THREE.MathUtils.clamp(swayX - dx * 0.0012, -0.026, 0.026);
      swayY = THREE.MathUtils.clamp(swayY - dy * 0.0012, -0.02, 0.02);
    },
    setColor(c) { paint.color.set(c); },
    setVisible(v) { rig.visible = v; }
  };
}
