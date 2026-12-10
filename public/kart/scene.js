// 카트 장면: 서킷과 하늘을 한 번 만들고, 화면 분할(뷰포트)마다 그 칸 주인의 운전석 카메라로 그립니다.
// 렌더러 하나로 setViewport/setScissor 를 바꿔 가며 그립니다. 칸 주인의 카트 몸통은 그 칸에서만 숨기고 운전석(후드·핸들)을 보여 줍니다.
import * as THREE from 'three';
import { makeSky, makePuffs, makeItemBox, makeBanana, makeMissile, makeBolt } from './models.js';
import { makeTrackMeshes } from './circuit.js';
import { makeKart, makeCockpit, driveKart, disposeKart, disposeDrivers, setDriverLod, ensureHero, LOD_NEAR } from './kartmodel.js';

// 반사용 환경: 노을 하늘 그라데이션 + 낮은 해 + 아래는 아스팔트·잔디 색. 칠한 차체·헬멧·금속이 이 하늘을 비춥니다.
function makeEnvScene() {
  const env = new THREE.Scene();
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 128);
  gr.addColorStop(0, '#3a4f96');
  gr.addColorStop(0.3, '#8a78c4');
  gr.addColorStop(0.46, '#f3a382');
  gr.addColorStop(0.5, '#ffd3a0');
  gr.addColorStop(0.53, '#6d6a5a');
  gr.addColorStop(0.62, '#4a5a3c');
  gr.addColorStop(1, '#2e3036');
  g.fillStyle = gr;
  g.fillRect(0, 0, 4, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  env.add(new THREE.Mesh(new THREE.SphereGeometry(40, 32, 16), new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide })));
  const sun = new THREE.Mesh(new THREE.SphereGeometry(3, 16, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(14, 10, 6.5) }));
  sun.position.set(-300, 160, -240).normalize().multiplyScalar(36);
  env.add(sun);
  // 하늘 쪽 넓고 은은한 빛(구름 판)
  const soft = new THREE.Mesh(new THREE.PlaneGeometry(40, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.3, 1.2), side: THREE.DoubleSide }));
  soft.position.set(0, 30, 0);
  soft.rotation.x = Math.PI / 2;
  env.add(soft);
  return env;
}

export function createScene(cv, track) {
  const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = false;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#ffd9a6');
  scene.matrixWorldAutoUpdate = false; // render() 첫머리에서 한 번 풉니다
  scene.fog = new THREE.Fog('#f4c79a', 160, 1100);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(makeEnvScene(), 0.03, 0.1, 100).texture;
  scene.environmentIntensity = 0.75;
  pmrem.dispose();

  // 노을 햇빛: 낮게 깔리는 따뜻한 직사광 + 하늘색 보조광
  scene.add(new THREE.HemisphereLight('#a9bde8', '#6b5a4a', 1.25));
  const sun = new THREE.DirectionalLight('#ffd2a0', 2.6);
  sun.position.set(-300, 160, -240);
  scene.add(sun);
  scene.add(makeSky());

  const trackMeshes = makeTrackMeshes(track);
  scene.add(trackMeshes.group);
  const puffs = makePuffs(scene);

  // ---------- 카트 모델(자리마다 하나씩) ----------
  const models = new Map(); // id -> { group, cockpit }
  // 바깥 카트의 고급 운전자는 로스터를 만든 뒤 한 프레임에 한 대씩 만듭니다(출발할 때 한꺼번에 만들면 화면이 멈칫해서).
  const heroQueue = [];
  let heroLow = false; // 마지막 프레임이 3~4칸이었는지
  let roster = [];
  function setRoster(list) {
    const t0 = performance.now();
    for (const m of models.values()) {
      scene.remove(m.group);
      if (m.cockpit) scene.remove(m.cockpit);
      disposeKart(m.group);
      disposeKart(m.cockpit);
    }
    models.clear();
    roster = list;
    list.forEach((k, i) => {
      const group = makeKart(k.color, k.num || i + 1);
      const cockpit = makeCockpit(k.color, k.num || i + 1, k.kind);
      group.rotation.order = 'YXZ'; // 먼저 앞 축 기울임(롤), 그다음 방향 회전
      scene.add(group);
      if (cockpit) {
        cockpit.visible = false;
        cockpit.rotation.order = 'YXZ';
        scene.add(cockpit);
      }
      models.set(k.id, { group, cockpit, k });
      heroQueue.push(group);
    });
    stats.rosterMs = Math.round(performance.now() - t0);
  }
  const stats = { rosterMs: 0 };

  // Refresh only the CPU car taken over by a late player. Rebuilding every
  // car on each join leaves GPU resources behind and can interrupt animations.
  function refreshRacer(k) {
    const old = models.get(k.id);
    if (!old) return;
    const group = makeKart(k.color, k.num);
    const cockpit = makeCockpit(k.color, k.num, k.kind);
    group.rotation.order = 'YXZ';
    scene.remove(old.group);
    if (old.cockpit) scene.remove(old.cockpit);
    scene.add(group);
    if (cockpit) {
      cockpit.visible = false;
      cockpit.rotation.order = 'YXZ';
      scene.add(cockpit);
    }
    models.set(k.id, { group, cockpit, k });
    heroQueue.push(group);
    // 운전자(공통 사람 키트)는 키트가 공유 재질을 세어 가며 버립니다. 일반 정리에서 빼려고 먼저 떼어 냅니다.
    for (const root of [old.group, old.cockpit]) if (root) disposeDrivers(root);

    // Materials and geometries such as wheels are shared. Dispose only assets
    // no longer referenced by anything in the live scene, including textures.
    const keepG = new Set(), keepM = new Set(), keepT = new Set();
    const materials = (o) => o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    const textures = (m) => Object.values(m).filter((v) => v && v.isTexture);
    scene.traverse((o) => {
      if (o.geometry) keepG.add(o.geometry);
      for (const m of materials(o)) { keepM.add(m); for (const t of textures(m)) keepT.add(t); }
    });
    const doneG = new Set(), doneM = new Set(), doneT = new Set();
    for (const root of [old.group, old.cockpit]) if (root) root.traverse((o) => {
      if (o.geometry && !keepG.has(o.geometry) && !doneG.has(o.geometry)) { doneG.add(o.geometry); o.geometry.dispose(); }
      for (const m of materials(o)) {
        if (keepM.has(m) || doneM.has(m)) continue;
        doneM.add(m);
        for (const t of textures(m)) if (!keepT.has(t) && !doneT.has(t)) { doneT.add(t); t.dispose(); }
        m.dispose();
      }
    });
  }

  // 미끄러져 도는 각도(처음엔 빠르게, 끝엔 천천히 한 바퀴)
  const spinAngle = (k) => {
    if (!(k.spinT > 0)) return 0;
    const e = 1 - k.spinT / Math.max(0.1, k.spinDur);
    return (1 - (1 - e) * (1 - e)) * Math.PI * 2 * (k.spinDir || 1);
  };
  const BLACK = new THREE.Color('#000000');
  function poseKart(m, k, now, dt) {
    const g = m.group;
    g.position.set(k.x, 0, k.z);
    // 모델 앞이 +X 라 y 회전은 -h. 살짝 옆으로 기울이고(롤), 미끄러질 땐 뒤가 흐름
    g.rotation.set(0, -k.h - spinAngle(k), 0);
    g.rotation.x = -k.steer * Math.min(1, Math.abs(k.vf) / 30) * 0.05;
    g.position.y = Math.sin(now * 0.05 + k.id * 7) * 0.006 * Math.min(1, Math.abs(k.vf) / 10) + (k.offroad ? Math.sin(now * 0.04) * 0.02 : 0);
    // 번개를 맞으면 작아집니다.
    k.vScale = k.vScale || 1;
    k.vScale += ((k.shrinkT > 0 ? 0.58 : 1) - k.vScale) * Math.min(1, dt * 7);
    g.scale.setScalar(k.vScale);
    const ud = g.userData;
    for (const w of ud.wheels) {
      w.spin.rotation.z = -k.wheelSpin;
      if (w.front) w.holder.rotation.y = -k.steer * 0.45;
    }
    ud.flame.material.opacity = k.boostT > 0 ? 0.6 + Math.sin(now * 0.05) * 0.25 : 0;
    ud.flame.scale.setScalar(k.boostT > 0 ? 1.3 + Math.sin(now * 0.07) * 0.25 : 1);
    // 추격 부스트 불꽃: 보정이 클수록 길고 진합니다.
    const ch = Math.min(1, (k.chase || 0) / 0.16);
    ud.chase.visible = ch > 0.12 && !(k.spinT > 0);
    if (ud.chase.visible) {
      const fl = 0.85 + Math.sin(now * 0.045 + k.id) * 0.1 + Math.sin(now * 0.11 + k.id * 3) * 0.08;
      ud.chase.scale.set((0.55 + ch * 0.75) * fl, 0.8 + ch * 0.35, 0.8 + ch * 0.35);
      ud.chaseMat.opacity = 0.35 + ch * 0.5;
      ud.chaseCore.opacity = 0.3 + ch * 0.55;
    }
    // 무적 질주: 무지개빛으로 번쩍이는 차체 + 금빛 후광
    const star = k.starT > 0;
    const fade = star ? Math.min(1, k.starT / 0.8) : 0;
    ud.aura.material.opacity = star ? (0.45 + Math.sin(now * 0.03) * 0.15) * fade : 0;
    if (star) {
      ud.aura.material.color.setHSL((now * 0.0012) % 1, 0.9, 0.7);
      ud.bodyMat.emissive.setHSL((now * 0.0016) % 1, 1, 0.5);
      ud.bodyMat.emissiveIntensity = 0.85 * fade;
      ud.lightMat.emissive.copy(ud.bodyMat.emissive);
      ud.lightMat.emissiveIntensity = 0.6 * fade;
      m.wasStar = true;
    } else if (m.wasStar) {
      ud.bodyMat.emissive.copy(BLACK);
      ud.lightMat.emissive.copy(BLACK);
      m.wasStar = false;
    }
    driveKart(g, k.steer, dt);
    const c = m.cockpit;
    if (!c) return;
    c.position.set(k.x, 0, k.z);
    c.rotation.set(0, -k.h, 0);
    c.rotation.x = g.rotation.x;
    c.scale.setScalar(k.vScale);
    for (const w of c.userData.wheels) {
      w.spin.rotation.z = -k.wheelSpin;
      if (w.front) w.holder.rotation.y = -k.steer * 0.45;
    }
    // 핸들을 돌리고 운전자(두 손이 핸들을 따라감)를 갱신합니다. 칸마다가 아니라 프레임마다 한 번.
    driveKart(c, k.steer, dt);
    const cb = c.userData.bodyMat;
    if (star) { cb.emissive.copy(ud.bodyMat.emissive); cb.emissiveIntensity = 0.55 * fade; }
    else if (cb.emissiveIntensity) { cb.emissive.copy(BLACK); cb.emissiveIntensity = 0; }
  }

  // ---------- 아이템전 소품 ----------
  const boxMeshes = new Map(); // 상자 id -> mesh
  const bananaPool = [];
  const missilePool = [];
  const boltPool = [];
  const itemRoot = new THREE.Group();
  scene.add(itemRoot);
  const pool = (arr, make, n) => {
    while (arr.length < n) {
      const m = make();
      m.visible = false;
      itemRoot.add(m);
      arr.push(m);
    }
    return arr;
  };
  pool(bananaPool, makeBanana, 14);
  pool(missilePool, makeMissile, 6);
  pool(boltPool, makeBolt, 8);
  // 처음 바나나·유도탄이 나올 때 셰이더를 만드느라 끊기지 않게 미리 한 번 컴파일해 둡니다.
  function warm(cam) {
    const all = [...bananaPool, ...missilePool, ...boltPool, makeItemBox()];
    const extra = all[all.length - 1];
    itemRoot.add(extra);
    for (const m of all) { m.visible = true; m.position.set(0, -50, 0); }
    scene.updateMatrixWorld();
    try { renderer.compile(scene, cam); } catch (e) {}
    for (const m of all) m.visible = false;
    itemRoot.remove(extra);
  }
  function syncItems(st, now, dt) {
    itemRoot.visible = Boolean(st && st.on);
    if (!st || !st.on) return;
    for (const b of st.boxes) {
      let m = boxMeshes.get(b.id);
      if (!m) {
        m = makeItemBox();
        m.position.set(b.x, 0, b.z);
        itemRoot.add(m);
        boxMeshes.set(b.id, m);
      }
      m.visible = b.alive;
      if (!b.alive) continue;
      const ud = m.userData;
      const t = now / 1000 + b.id * 0.7;
      ud.spin.rotation.set(0.5 + Math.sin(t * 0.7) * 0.15, t * 1.4, 0.35);
      ud.spin.position.y = 1.15 + Math.sin(t * 2.1) * 0.12;
      ud.core.rotation.y = -t * 3;
      const gs = b.grow < 1 ? 1 - Math.pow(1 - b.grow, 3) : 1;
      ud.spin.scale.setScalar(Math.max(0.01, gs));
      ud.glow.material.opacity = 0.32 + Math.sin(t * 3) * 0.08;
    }
    bananaPool.forEach((m, i) => {
      const bn = st.bananas[i];
      m.visible = Boolean(bn);
      if (!bn) return;
      m.position.set(bn.x, 0, bn.z);
      m.rotation.y = -bn.h + bn.id;
      // 떨어진 직후 살짝 튕깁니다.
      m.position.y = bn.age < 0.35 ? Math.sin((bn.age / 0.35) * Math.PI) * 0.5 : 0;
    });
    missilePool.forEach((m, i) => {
      const ms = st.missiles[i];
      m.visible = Boolean(ms);
      if (!ms) return;
      m.position.set(ms.x, 0.75 + Math.sin(now * 0.02 + ms.id) * 0.05, ms.z);
      m.rotation.set(Math.sin(now * 0.03) * 0.4, -ms.h, 0);
      m.userData.fire.scale.setScalar(0.9 + Math.random() * 0.5);
      if (Math.random() < dt * 40) {
        puffs.spawn(ms.x - Math.cos(ms.h) * 0.9, 0.75, ms.z - Math.sin(ms.h) * 0.9, (Math.random() - 0.5), 0.6, (Math.random() - 0.5), '#e9e6f2', 0.5, 0.7, 0.5, 2.6);
      }
    });
    let bi = 0;
    for (const fx of st.fx) {
      if (fx.kind !== 'bolt') continue;
      const a = 1 - fx.t / fx.max;
      for (const v of fx.victims) {
        const m = boltPool[bi++];
        if (!m) break;
        m.visible = true;
        m.position.set(v.x, 0, v.z);
        m.rotation.y = Math.random() * Math.PI;
        m.userData.mat.opacity = a * (0.6 + Math.random() * 0.4);
        m.userData.flash.material.opacity = a * 0.9;
      }
    }
    for (; bi < boltPool.length; bi++) boltPool[bi].visible = false;
  }

  // ---------- 카메라와 화면 분할 ----------
  // 화면 칸은 최대 9개(3x3, 사람 9명). 칸마다 카메라 하나.
  const cams = Array.from({ length: 9 }, () => new THREE.PerspectiveCamera(65, 1, 0.05, 2600));
  // 칸이 5개 이상이면 한 프레임에 장면을 5~9번 그리므로 픽셀 배율을 1로 낮춥니다(칸이 작아 화질 차이는 거의 안 보임).
  const DPR_FULL = Math.min(window.devicePixelRatio || 1, 1.5);
  let dprNow = DPR_FULL;
  function setDpr(v) {
    if (v === dprNow) return;
    dprNow = v;
    renderer.setPixelRatio(v);
    resize();
  }
  function resize() {
    renderer.setSize(window.innerWidth, window.innerHeight, false);
  }
  window.addEventListener('resize', resize);
  resize();

  /**
   * views: [{ x, y, w, h (CSS px, 왼쪽 위 기준), pos:[..], look:[..], fov, roll, own: 카트 id | null }]
   * own 이 있으면 그 카트의 몸통은 숨기고 운전석을 보여 줍니다.
   */
  function render(views) {
    const H = window.innerHeight;
    const low = views.length >= 3;
    setDpr(views.length >= 5 ? 1 : DPR_FULL);
    // 월드 행렬은 프레임마다 한 번만 풉니다(칸마다 renderer.render 가 장면 전체를 다시 풀지 않게). 칸 사이에는 보이기·떼어 붙이기만 바뀝니다.
    // 운전자 단계: 화면이 1~2칸이면 1인칭은 고급, 바깥 카트는 칸마다 그 카메라에서 가장 가까운 한 대(LOD_NEAR m 안)만 고급.
    // 프레임마다 한 번 정해 칸 사이에 벌을 갈아 끼우지 않습니다. 3~4칸이면 전부 중간 단계, 관중도 절반 남짓만 그립니다.
    heroLow = low;
    const heroes = new Set();
    if (!low) for (const v of views) {
      let best = null, bestD = LOD_NEAR * LOD_NEAR;
      for (const m of models.values()) {
        if (m.k.id === v.own) continue;
        const dx = m.group.position.x - v.pos[0], dz = m.group.position.z - v.pos[2];
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD) { best = m; bestD = d2; }
      }
      if (best) heroes.add(best);
    }
    for (const m of models.values()) setDriverLod(m.group, heroes.has(m));
    scene.updateMatrixWorld();
    renderer.setScissorTest(true);
    renderer.setViewport(0, 0, window.innerWidth, H);
    renderer.setScissor(0, 0, window.innerWidth, H);
    renderer.setClearColor('#05070c', 1);
    renderer.clear();
    views.forEach((v, i) => {
      const cam = cams[i];
      cam.aspect = Math.max(0.1, v.w / Math.max(1, v.h));
      cam.fov = v.fov || 65;
      cam.position.set(v.pos[0], v.pos[1], v.pos[2]);
      cam.up.set(0, 1, 0);
      cam.lookAt(v.look[0], v.look[1], v.look[2]);
      if (v.roll) cam.rotateZ(v.roll);
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      for (const m of models.values()) {
        const mine = m.k.id === v.own;
        m.group.visible = !mine;
        if (m.cockpit) {
          m.cockpit.visible = mine;
          if (mine) setDriverLod(m.cockpit, !low);
        }
      }
      trackMeshes.view(cam.position, low);
      const y = H - v.y - v.h;
      renderer.setViewport(v.x, y, v.w, v.h);
      renderer.setScissor(v.x, y, v.w, v.h);
      renderer.render(scene, cam);
    });
    renderer.setScissorTest(false);
  }

  function update(dt, now, karts, itemsState) {
    while (heroQueue.length && !heroLow) { // 3~4칸이면 고급 벌을 쓰지 않으니 만들지 않습니다
      const g = heroQueue.shift();
      if (g.parent && ensureHero(g)) break; // 장면에서 빠진(버린) 카트는 건너뜁니다
    }
    trackMeshes.update(now / 1000, dt);
    for (const k of karts) {
      const m = models.get(k.id);
      if (m) poseKart(m, k, now, dt);
    }
    syncItems(itemsState, now, dt);
    puffs.update(dt);
  }

  warm(cams[0]);
  return { render, update, setRoster, refreshRacer, puffs, renderer, scene, THREE, stats, dpr: () => dprNow };
}
