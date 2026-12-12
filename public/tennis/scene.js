import { Structure, surface, pool } from '/common/sport-venues.js';
// 테니스 장면: 늦은 오후 하늘(Sky), 해 그림자, 경기장 조명, 코트·네트·관중석, 선수들, 공(그림자·꼬리·타구 섬광·바운드 자국).
// 중계 카메라 하나로 한 화면에 그립니다.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { COURT } from './physics.js';
import { makeCourt, makeNet, makeStadium, makeBall, makeBlob, makeTrail, layoutTrail, glowTex, BALL_VIS } from './models.js';
import { makeAthlete } from './athlete.js';

const RD = Math.PI / 180;

export function createScene(cv) {
  const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.64;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog('#c9b9a4', 90, 420);
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 3000);

  // ---------- 하늘과 해(늦은 오후, 왼쪽 뒤에서 비스듬히) ----------
  const sun = new THREE.Vector3().setFromSphericalCoords(1, (90 - 27) * RD, 215 * RD);
  const sky = new Sky();
  sky.scale.setScalar(2500);
  const su = sky.material.uniforms;
  su.turbidity.value = 6.5;
  su.rayleigh.value = 1.6;
  su.mieCoefficient.value = 0.005;
  su.mieDirectionalG.value = 0.84;
  su.sunPosition.value.copy(sun);
  scene.add(sky);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const sky2 = new Sky();
  sky2.scale.setScalar(2500);
  for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG']) sky2.material.uniforms[k].value = su[k].value;
  sky2.material.uniforms.sunPosition.value.copy(sun);
  envScene.add(sky2);
  scene.environment = pmrem.fromScene(envScene, 0.02).texture;
  scene.environmentIntensity = 0.58;

  const hemi = new THREE.HemisphereLight('#cfe0ff', '#4a5a48', 0.75);
  scene.add(hemi);
  const sunLight = new THREE.DirectionalLight('#ffe7c4', 3.0);
  sunLight.position.copy(sun).multiplyScalar(60);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(4096, 4096);
  sunLight.shadow.bias = -0.0002;
  sunLight.shadow.normalBias = 0.02;
  const sc = sunLight.shadow.camera;
  sc.left = -24;
  sc.right = 24;
  sc.top = 24;
  sc.bottom = -24;
  sc.near = 10;
  sc.far = 140;
  sc.updateProjectionMatrix();
  scene.add(sunLight, sunLight.target);
  // 경기장 조명(그림자 없이 코트를 고르게 밝힘)
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const l = new THREE.SpotLight('#fff1dc', 520, 0, 0.42, 0.8, 2);
      l.position.set(sx * 19, 34, sz * 29);
      l.target.position.set(sx * 2, 0, sz * 4);
      scene.add(l, l.target);
    }
  }

  // ---------- 코트·네트·경기장 ----------
  const court = makeCourt();
  surface(court.children[0].material, `
    float edge = max(smoothstep(6.7,10.5,abs(p.x)), smoothstep(15.,20.5,abs(p.y)));
    float rubber = dot(grain,vec3(.21,.14,.06)) + dot(weather,vec3(.14,.08,.07));
    float baseline = 1.-smoothstep(0.,2.1,abs(abs(p.y)-12.2)+weather.g);
    diffuseColor.rgb *= 1. + rubber - .26*edge + .08*baseline;
  `);
  scene.add(court);
  // 벤치 차양과 지지대, 물통, 라켓 수납함.
  const shelter = new Structure();
  const bx = COURT.wallX - .75;
  for (const side of [-1, 1]) {
    const bz = side * 2.2;
    for (const z of [bz - 1.42, bz + 1.42]) {
      shelter.pole(0x9ba9b2, bx + .45, 1.14, z, .037, 2.28);
      shelter.beam(0xb8bfc6, bx - .25, 2.26, z, 1.52, .064, .05, 0, 0, -.08);
      shelter.beam(0xb8bfc6, bx + .13, 2.01, z, .87, .045, .045, 0, 0, -.72);
    }
    shelter.box(0x12374f, bx - .26, 2.35, bz, 1.61, .047, 3.22, 0, 0, -.08);
    shelter.box(0xebe7da, bx - 1.06, 2.36, bz, .04, .12, 3.22);
    shelter.box(0xe5e5df, bx, .23, bz + side * 1.77, .59, .46, .46);
    shelter.box(0x256671, bx, .47, bz + side * 1.77, .62, .08, .49);
    shelter.pole(0xafcce7, bx, .64, bz + side * 1.77, .05, .26);
    pool(scene, bx - .08, .006, bz, 2.7, 5, 0x080d16, .64);
  }
  shelter.build(scene, 'Player shelters', true);
  scene.add(makeNet());
  const stadium = makeStadium();
  scene.add(stadium.group);
  stadium.group.traverse((m) => {
    if (m.isMesh && !m.material.transparent) m.receiveShadow = true;
  });

  // ---------- 품질 ----------
  // high: 선수는 키트 hero 단계, 관중 가득. low: 선수 mid 단계, 관중 40%, 그림자 지도 2048.
  // ?quality=high|low 로 고정할 수 있고, 주지 않으면 프레임이 자주 느릴 때(150프레임 중 30% 넘게 20ms 넘음) 한 번 low 로 내려갑니다.
  // 60Hz 화면은 프레임이 16.7ms 아니면 33ms 로 떨어지므로 중간값 대신 느린 프레임의 비율을 봅니다.
  // 처음 한 구간(셰이더 준비·선수 만들기)과 0.25초 넘는 큰 멈춤(탭 전환 등)은 세지 않습니다.
  // 20fps 아래(0.05초 넘는 프레임)는 느린 프레임으로 셉니다.
  const qParam = new URLSearchParams(location.search).get('quality');
  let quality = qParam === 'low' ? 'low' : 'high';
  const autoQuality = qParam !== 'low' && qParam !== 'high';
  let qFrames = 0;
  let qSlow = 0;
  let qWarm = 1; // 버릴 구간 수
  function applyQuality(q) {
    stadium.setCrowdDensity(q === 'low' ? 0.4 : 1);
    sunLight.shadow.mapSize.set(q === 'low' ? 2048 : 4096, q === 'low' ? 2048 : 4096);
    if (sunLight.shadow.map) {
      sunLight.shadow.map.dispose();
      sunLight.shadow.map = null;
    }
  }
  if (quality === 'low') applyQuality('low');
  function setQuality(q) {
    if (q === quality) return;
    quality = q;
    applyQuality(q);
    // 선수는 다음 그림부터 새 단계로 다시 만듭니다.
    for (const a of athletes.values()) a.tier = null;
    if (lastList) setAthletes(lastList);
  }

  // ---------- 선수 ----------
  const athletes = new Map();
  let lastList = null;
  function setAthletes(list) {
    lastList = list;
    const tier = quality === 'low' ? 'mid' : 'hero';
    const keep = new Set(list.map((p) => p.key));
    for (const [k, a] of athletes) {
      if (!keep.has(k)) {
        scene.remove(a.model.group);
        a.model.dispose();
        athletes.delete(k);
      }
    }
    for (const p of list) {
      const cur = athletes.get(p.key);
      if (cur && cur.color === p.color && cur.cpu === p.cpu && cur.tier === tier) continue;
      if (cur) {
        scene.remove(cur.model.group);
        cur.model.dispose();
      }
      const model = makeAthlete({ ...p, tier });
      // 새 선수를 만든 직후 구간은 셰이더 준비로 느릴 수 있어 품질 판단에서 뺍니다.
      qWarm = 1;
      qFrames = 0;
      qSlow = 0;
      model.group.visible = cur ? cur.model.group.visible : false;
      if (cur) {
        model.group.position.copy(cur.model.group.position);
        model.group.rotation.copy(cur.model.group.rotation);
        if (cur.model.last) model.pose(cur.model.last);
      }
      scene.add(model.group);
      athletes.set(p.key, { model, color: p.color, cpu: p.cpu, tier });
      fpKey = undefined; // 새 모델에도 1인칭 숨김을 다시 적용합니다
    }
  }
  // 1인칭: 이 선수는 몸을 숨기고 라켓만 보입니다(탁구처럼).
  let fpKey = null;
  function setFirstPerson(key) {
    if (key === fpKey) return;
    for (const [k, a] of athletes) {
      const fp = k === key;
      for (const c of a.model.group.children) c.visible = fp ? c === a.model.racket : true;
    }
    fpKey = key;
  }
  function poseAthlete(key, x, z, yaw, pose, visible = true) {
    const a = athletes.get(key);
    if (!a) return;
    a.model.group.visible = visible;
    a.model.group.position.set(x, 0, z);
    a.model.group.rotation.y = yaw;
    if (pose) a.model.pose(pose);
  }

  // ---------- 공 ----------
  const ball = makeBall();
  ball.visible = false;
  const blob = makeBlob();
  blob.visible = false;
  const trail = makeTrail(16);
  trail.visible = false;
  const flashS = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#fff8d8', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
  flashS.visible = false;
  let flashT = 0;
  scene.add(ball, blob, trail, flashS);
  const _q = new THREE.Quaternion();
  const _ax = new THREE.Vector3();
  function setBall(b) {
    if (!b) {
      ball.visible = false;
      blob.visible = false;
      trail.visible = false;
      trail.userData.pts = [];
      return;
    }
    const [x, y, z] = b.pos;
    ball.visible = true;
    ball.position.set(x, Math.max(BALL_VIS, y), z);
    if (b.spinAngle) {
      _ax.set(b.spinAxis[0], b.spinAxis[1], b.spinAxis[2]);
      if (_ax.lengthSq() > 1e-9) {
        _ax.normalize();
        _q.setFromAxisAngle(_ax, b.spinAngle);
        ball.quaternion.premultiply(_q);
      }
    }
    const h = Math.max(0, y - BALL_VIS);
    blob.visible = true;
    blob.position.set(x, 0.004, z);
    const s = BALL_VIS * 3 + h * 0.08;
    blob.scale.set(s, 1, s);
    blob.material.opacity = Math.max(0.15, 0.8 - h * 0.25);
    trail.userData.pts = b.trail || [];
  }
  function flash(pos, strong) {
    flashS.position.set(pos[0], pos[1], pos[2]);
    flashS.visible = true;
    flashT = strong ? 1.3 : 0.85;
  }

  // ---------- 바운드 자국(호크아이처럼 잠깐 남는 타원) ----------
  const marks = [];
  const markGeo = new THREE.RingGeometry(0.06, 0.1, 32).rotateX(-Math.PI / 2);
  const markFill = new THREE.CircleGeometry(0.06, 32).rotateX(-Math.PI / 2);
  for (let i = 0; i < 6; i++) {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(markGeo, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -8 }));
    const fill = new THREE.Mesh(markFill, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, depthWrite: false, opacity: 0.3, polygonOffset: true, polygonOffsetFactor: -8 }));
    g.add(ring, fill);
    g.visible = false;
    g.renderOrder = 4;
    g.scale.set(1.2, 1, 1.9);
    scene.add(g);
    marks.push({ g, ring, fill, t: 0, hold: 0 });
  }
  let markI = 0;
  function mark(x, z, color) {
    const mk = marks[markI++ % marks.length];
    mk.g.position.set(x, 0.006, z);
    mk.g.visible = true;
    mk.t = 1;
    mk.hold = color ? 1.8 : 0.5;
    const c = color || '#e9f7ff';
    mk.ring.material.color.set(c);
    mk.fill.material.color.set(c);
  }

  // ---------- 카메라·크기 ----------
  function resize() {
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();
  function setCamera(v) {
    camera.position.set(v.pos[0], v.pos[1], v.pos[2]);
    camera.lookAt(v.look[0], v.look[1], v.look[2]);
    if (Math.abs(camera.fov - v.fov) > 0.01) {
      camera.fov = v.fov;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
  }

  function render() {
    if (ball.visible) layoutTrail(trail, camera.position);
    else trail.visible = false;
    // 선수 자세는 그릴 때 한 번만 풉니다(빨리 감기 중 매 걸음 풀지 않게).
    for (const a of athletes.values()) {
      if (!a.model.group.visible) continue;
      a.model.setBall(ball.visible ? ball.position : null);
      a.model.apply();
    }
    renderer.render(scene, camera);
  }

  const _p = new THREE.Vector3();
  const _r = new THREE.Vector3();
  /** 세계 좌표 p 가 화면(CSS px)에서 어디인지, 공 반지름(px) */
  function project(p) {
    _p.set(p[0], p[1], p[2]).project(camera);
    const behind = _p.z > 1;
    _r.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(BALL_VIS).add(new THREE.Vector3(p[0], p[1], p[2])).project(camera);
    const W = window.innerWidth;
    const H = window.innerHeight;
    const x = (_p.x * 0.5 + 0.5) * W;
    const y = (-_p.y * 0.5 + 0.5) * H;
    const rx = (_r.x * 0.5 + 0.5) * W;
    const ry = (-_r.y * 0.5 + 0.5) * H;
    return { x, y, r: Math.hypot(rx - x, ry - y), behind };
  }

  // rawDt: 자르기 전 실제 프레임 간격(초). game.js 는 dt 를 0.05 로 자르므로 20fps 아래 기기는 rawDt 로 봐야 느린 프레임으로 셉니다.
  function update(dt, now, rawDt = dt) {
    if (autoQuality && quality === 'high' && rawDt > 0 && rawDt <= 0.25 && !document.hidden) {
      qFrames++;
      if (rawDt > 0.02) qSlow++;
      if (qFrames >= 150) {
        const slow = qSlow / qFrames;
        qFrames = 0;
        qSlow = 0;
        if (qWarm > 0) qWarm--;
        else if (slow > 0.3) setQuality('low');
      }
    }
    stadium.update(now / 1000, ball.visible ? ball.position : null);
    if (flashS.visible) {
      flashT -= dt * 4.2;
      if (flashT <= 0) flashS.visible = false;
      else {
        flashS.material.opacity = Math.min(1, flashT);
        const s = 0.25 + (1.3 - flashT) * 0.9;
        flashS.scale.set(s, s, 1);
      }
    }
    for (const mk of marks) {
      if (!mk.g.visible) continue;
      if (mk.hold > 0) mk.hold -= dt;
      else mk.t -= dt * 1.4;
      if (mk.t <= 0) mk.g.visible = false;
      else {
        mk.ring.material.opacity = Math.min(1, mk.t) * 0.95;
        mk.fill.material.opacity = Math.min(1, mk.t) * 0.3;
      }
    }
  }

  return {
    renderer, scene, camera, setAthletes, setFirstPerson, poseAthlete, setBall, flash, mark, setCamera, render, project, update, setQuality,
    get quality() {
      return quality;
    },
    setBoard: stadium.setBoard, COURT
  };
}
