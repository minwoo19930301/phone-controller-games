// 탁구 장면: 경기장과 테이블 하나를 만들고, 화면 전체를 카메라 하나로 그립니다. 그림자는 프레임마다 한 번만 계산합니다.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { TABLE, BALL_R } from './physics.js';
import { makePaddle, makeBall, makeBlob, makeTrail, layoutTrail, makeTable, makeScoreboard, makeArena, glowTex } from './models.js';

export function createScene(cv) {
  const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#04060b');
  scene.fog = new THREE.Fog('#05080f', 20, 52);
  // 반짝임(공·러버·테이블 광택)용 주변 반사. 실내라 아주 약하게.
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.16;

  const arena = makeArena([0]);
  scene.add(arena.group);

  // ---------- 조명: 테이블 위에서 내리꽂는 스포트라이트(그림자) + 넓게 퍼지는 보조광 ----------
  scene.add(new THREE.HemisphereLight('#9eb6db', '#785044', 0.6));
  {
    const tx = 0;
    const key = new THREE.SpotLight('#fff2df', 230, 0, 0.5, 0.75, 2);
    key.position.set(tx, 7.2, 0);
    key.target.position.set(tx, TABLE.y, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.near = 3.5;
    key.shadow.camera.far = 9;
    key.shadow.bias = -0.00015;
    key.shadow.normalBias = 0.012;
    scene.add(key, key.target);
    const fill = new THREE.SpotLight('#dfe8ff', 70, 0, 0.95, 1, 2);
    fill.position.set(tx, 9.5, 0.5);
    fill.target.position.set(tx, 0, 0);
    scene.add(fill, fill.target);
  }
  // 관중석을 은은하게
  for (const sz of [-1, 1]) {
    const s = new THREE.SpotLight('#b9c8ff', 26, 0, 0.8, 1, 2);
    s.position.set(0, 11, sz * 6);
    s.target.position.set(0, 1.5, sz * 12);
    scene.add(s, s.target);
  }

  // ---------- 테이블, 점수판, 공 ----------
  const table = makeTable();
  scene.add(table);
  // 점수판은 카메라 맞은편(+x)에서 카메라(−x)를 봅니다.
  const board = makeScoreboard();
  board.group.position.set(1.62, 0, 0);
  board.group.rotation.y = Math.PI / 2;
  scene.add(board.group);
  const ball = makeBall();
  ball.visible = false;
  const blob = makeBlob();
  blob.visible = false;
  const trail = makeTrail(18);
  trail.visible = false;
  const spark = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
  spark.visible = false;
  let sparkT = 0;
  scene.add(ball, blob, trail, spark);

  // ---------- 라켓 ----------
  const paddles = new Map();
  function setPaddles(list) {
    const keep = new Set(list.map((p) => p.key));
    for (const [k, p] of paddles) {
      if (!keep.has(k)) {
        scene.remove(p.group);
        p.group.userData.dispose();
        paddles.delete(k);
      }
    }
    for (const p of list) {
      const cur = paddles.get(p.key);
      if (cur && cur.color === p.color && cur.label === p.label) continue;
      if (cur) {
        scene.remove(cur.group);
        cur.group.userData.dispose();
      }
      const group = makePaddle(p.color, p.label);
      group.visible = false;
      // 옆에서 멀리 보는 중계 화면이라 라켓을 조금 키웁니다(맞는 곳이 원점이라 위치는 그대로).
      group.scale.setScalar(1.3);
      scene.add(group);
      paddles.set(p.key, { group, color: p.color, label: p.label });
    }
  }
  function posePaddle(key, pos, quat) {
    const p = paddles.get(key);
    if (!p) return;
    p.group.visible = true;
    p.group.position.set(pos[0], pos[1], pos[2]);
    p.group.quaternion.copy(quat);
  }

  // ---------- 공 ----------
  const _q = new THREE.Quaternion();
  const _ax = new THREE.Vector3();
  function setBall(b) {
    if (!b || !b.visible) {
      ball.visible = false;
      blob.visible = false;
      trail.userData.pts = [];
      trail.visible = false;
      return;
    }
    const [x, y, z] = b.pos;
    ball.visible = true;
    ball.position.set(x, y, z);
    // 회전: 축과 이번 프레임에 돈 각도
    if (b.spinAngle) {
      _ax.set(b.spinAxis[0], b.spinAxis[1], b.spinAxis[2]);
      if (_ax.lengthSq() > 1e-9) {
        _ax.normalize();
        _q.setFromAxisAngle(_ax, b.spinAngle);
        ball.quaternion.premultiply(_q);
      }
    }
    // 바로 아래 그림자: 테이블 위면 테이블에, 아니면 바닥에
    const onTable = Math.abs(x) <= TABLE.halfW && Math.abs(z) <= TABLE.halfL && y >= TABLE.y;
    const gy = onTable ? TABLE.y : 0;
    const h = Math.max(0, y - BALL_R - gy);
    blob.visible = true;
    blob.position.set(x, gy + 0.0015, z);
    const s = BALL_R * 2.3 + h * 0.06;
    blob.scale.set(s, s, 1);
    blob.material.opacity = Math.max(0.12, 0.85 - h * 0.9);
    trail.userData.pts = b.trail || [];
  }

  function flash(pos, strong) {
    spark.position.set(pos[0], pos[1], pos[2]);
    spark.visible = true;
    sparkT = strong ? 1.25 : 0.8;
  }

  const setScore = (s0, s1, animate) => board.setScore(s0, s1, animate);
  const setNames = (n0, c0, n1, c1) => board.setNames(n0, c0, n1, c1);

  // ---------- 카메라 ----------
  const cam = new THREE.PerspectiveCamera(55, 1, 0.03, 140);
  function resize() {
    renderer.setSize(window.innerWidth, window.innerHeight, false);
  }
  window.addEventListener('resize', resize);
  resize();

  /** v: { pos:[..], look:[..], fov } */
  function render(v) {
    renderer.shadowMap.needsUpdate = true;
    cam.aspect = window.innerWidth / Math.max(1, window.innerHeight);
    cam.fov = v.fov || 55;
    cam.position.set(v.pos[0], v.pos[1], v.pos[2]);
    cam.lookAt(v.look[0], v.look[1], v.look[2]);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    if (ball.visible) layoutTrail(trail, cam.position);
    renderer.render(scene, cam);
  }

  const _p = new THREE.Vector3();
  const _r = new THREE.Vector3();
  /** 세계 좌표 p 가 화면에 보이는 곳(CSS px)과 공 반지름(px) */
  function project(p) {
    const W = window.innerWidth;
    const H = window.innerHeight;
    _p.set(p[0], p[1], p[2]).project(cam);
    const behind = _p.z > 1;
    _r.setFromMatrixColumn(cam.matrixWorld, 0).multiplyScalar(BALL_R).add(new THREE.Vector3(p[0], p[1], p[2])).project(cam);
    const x = (_p.x * 0.5 + 0.5) * W;
    const y = (-_p.y * 0.5 + 0.5) * H;
    const rx = (_r.x * 0.5 + 0.5) * W;
    const ry = (-_r.y * 0.5 + 0.5) * H;
    return { x, y, r: Math.hypot(rx - x, ry - y), behind };
  }

  function update(dt) {
    board.update(dt);
    if (spark.visible) {
      sparkT -= dt * 4.5;
      if (sparkT <= 0) spark.visible = false;
      else {
        spark.material.opacity = Math.min(1, sparkT);
        const s = 0.06 + (1.3 - sparkT) * 0.22;
        spark.scale.set(s, s, 1);
      }
    }
  }

  const debug = { paddles, ball };
  return { render, project, update, setPaddles, posePaddle, setBall, flash, setScore, setNames, renderer, scene, debug };
}
