// 탁구 장면: 경기장과 테이블 두 개(A·B)를 한 번 만들고, 화면 분할(뷰포트)마다 다른 카메라로 그립니다.
// 렌더러 하나로 setViewport/setScissor 를 바꿔 가며 그립니다. 그림자는 프레임마다 한 번만 계산합니다.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { TABLE, BALL_R } from './physics.js';
import { makePaddle, makeBall, makeBlob, makeTrail, layoutTrail, makeTable, makeScoreboard, makeArena, glowTex } from './models.js';
import { makePlayer, makeUmpire, makeFrontRow } from './figures.js';
import { makeCrowd } from '/common/human.js';

export const TABLE_X = { A: 0, B: 6 };
export const ARENA_CX = (TABLE_X.A + TABLE_X.B) / 2;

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

  const arena = makeArena([TABLE_X.A, TABLE_X.B]);
  scene.add(arena.group);
  // 관중: 대부분은 사람 키트 관중(인스턴스, 얼굴 없음), 경기장에 가까운 앞줄 가운데는 얼굴·손이 있는 mid 사람
  // 옷 색: 차분한 색 위주에 선수 색을 조금 섞습니다(코트가 눈에 먼저 들어오게)
  const FAN_COLOURS = ['#2b3346', '#3a2c33', '#23303a', '#444a56', '#5b2930', '#1f3a5c', '#6b5a3a', '#8d939b', '#2e4a2e', '#a8443f', '#3a6fb0', '#b8954a', '#d8d8d2', '#ff5a5f', '#3ab4ff'];
  // 관중석(북·남·동·서)마다 따로 만들어 화면 밖 관중석은 통째로 건너뜁니다.
  const crowds = ['N', 'S', 'E', 'W'].map((st, i) => makeCrowd({ positions: arena.people.filter((p) => !p.front && p.stand === st), colours: FAN_COLOURS, seed: 4 + i, seated: true, variants: 6 }));
  // 앞줄 대체: 3~4인 화면 분할(칸이 작음)에서는 얼굴 있는 앞줄 대신 같은 자리에 인스턴스 관중을 앉혀 그리기 부담을 줄입니다.
  const frontCrowd = makeCrowd({ positions: arena.people.filter((p) => p.front), colours: FAN_COLOURS, seed: 9, seated: true, variants: 6 });
  frontCrowd.root.visible = false;
  crowds.push(frontCrowd);
  const crowd = { meshes: crowds.flatMap((c) => c.meshes), update: (dt) => crowds[0].update(dt) };
  // 관중 재질: 키트 관중 셰이더(흔들기·색 칸)를 그대로 쓰되 빛 계산이 가벼운 Lambert 로 바꿔 화면 분할에서도 GPU 부담을 줄입니다.
  const kitCrowdMat = crowds[0].meshes[0] && crowds[0].meshes[0].material;
  const crowdMat = new THREE.MeshLambertMaterial();
  if (kitCrowdMat) {
    crowdMat.onBeforeCompile = kitCrowdMat.onBeforeCompile;
    crowdMat.customProgramCacheKey = () => 'pingpong-crowd-lambert';
  }
  for (const c of crowds) {
    for (const m of c.meshes) {
      if (kitCrowdMat) m.material = crowdMat;
      m.computeBoundingSphere();
      m.boundingSphere.radius += 1.5; // 흔들기·사람 키만큼 여유
      m.frustumCulled = true;
    }
    scene.add(c.root);
  }
  // 랠리 중에는 모두 앉아 지켜보고, 점수가 나면 환호·박수 바리에이션만 잠깐 일어납니다.
  // 키트 관중은 바리에이션마다 자세가 고정(앉기·환호·박수 차례)이라, 환호·박수 묶음에 '앉기' 모양을 따로 만들어 바꿔 끼웁니다.
  const crowdVar = (m) => Number(m.name.split('-')[1]);
  const calmSrc = crowd.meshes.filter((m) => crowdVar(m) % 3 === 0);
  const crowdSwap = [];
  for (const m of crowd.meshes) {
    if (crowdVar(m) % 3 === 0 || !calmSrc.length) continue;
    const src = calmSrc[crowdVar(m) % calmSrc.length].geometry;
    const calm = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(src.attributes)) if (!attr.isInstancedBufferAttribute) calm.setAttribute(name, attr);
    calm.setIndex(src.index);
    for (const [name, attr] of Object.entries(m.geometry.attributes)) {
      if (!attr.isInstancedBufferAttribute) continue;
      if (name !== 'aPhase') calm.setAttribute(name, attr);
      else {
        const still = attr.clone();
        for (let i = 0; i < still.count; i++) still.setY(i, 0);
        calm.setAttribute(name, still);
      }
    }
    crowdSwap.push({ m, live: m.geometry, calm });
    m.geometry = calm;
  }
  let cheerT = 0;
  function crowdCheer(sec) {
    cheerT = Math.max(cheerT, sec);
    for (const c of crowdSwap) c.m.geometry = c.live;
  }

  // ---------- 조명: 테이블마다 위에서 내리꽂는 스포트라이트(그림자) + 넓게 퍼지는 보조광 ----------
  // 하늘색(천장 반사) + 땅색(붉은 코트 바닥에서 튀어 오르는 빛). 위에서만 내리꽂는 조명이라 얼굴·옷 앞면(세로 면)이
  // 검게 죽지 않도록 바닥 반사를 따뜻하게 조금 올립니다.
  scene.add(new THREE.HemisphereLight('#8ea3c8', '#7a4232', 0.42));
  const shadowLights = [];
  const FACE_FILL = 35;
  const faceFills = [];
  for (const tx of Object.values(TABLE_X)) {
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
    shadowLights.push(key);
    const fill = new THREE.SpotLight('#dfe8ff', 70, 0, 0.95, 1, 2);
    fill.position.set(tx, 9.5, 0.5);
    fill.target.position.set(tx, 0, 0);
    scene.add(fill, fill.target);
    // 얼굴 보조광(그림자 없음): 위에서만 비추면 얼굴 아래쪽(눈 밑~턱)이 탈처럼 검게 끊깁니다.
    // 끝줄 뒤 낮은 자리에서 맞은편 선수 머리 높이를 비춥니다. 정면을 보는 카메라 쪽 빛이 테이블에 번쩍이므로
    // 칸마다 카메라 등 뒤 끝의 빛만 켭니다(render). 빛 개수는 늘 같아서 셰이더를 다시 만들지 않습니다.
    for (const s of [-1, 1]) {
      const f = new THREE.SpotLight('#ffe9d6', FACE_FILL, 9, 0.45, 0.6, 2);
      f.position.set(tx, 2.3, s * 2.8);
      f.target.position.set(tx, 1.5, -s * 2.2);
      scene.add(f, f.target);
      faceFills.push({ light: f, s });
    }
    // 심판 얼굴: 테이블 쪽에서 의자를 향해
    const uf = new THREE.SpotLight('#ffe9d6', 24, 5, 0.35, 0.8, 2);
    uf.position.set(tx - 0.4, 2.0, 0.6);
    uf.target.position.set(tx - 2.2, 1.1, 0);
    scene.add(uf, uf.target);
  }
  // 관중석을 은은하게
  for (const sz of [-1, 1]) {
    const s = new THREE.SpotLight('#b9c8ff', 26, 0, 0.8, 1, 2);
    s.position.set(ARENA_CX, 11, sz * 6);
    s.target.position.set(ARENA_CX, 1.5, sz * 12);
    scene.add(s, s.target);
  }

  // ---------- 테이블, 점수판, 공 ----------
  const tables = {};
  for (const [id, tx] of Object.entries(TABLE_X)) {
    const tg = makeTable();
    tg.position.x = tx;
    scene.add(tg);
    const board = makeScoreboard();
    board.group.position.set(tx - 1.62, 0, 0);
    scene.add(board.group);
    board.setNames('1P', '#ff5a5f', '2P', '#3ab4ff');
    board.setScore(0, 0, false);
    // 심판: 점수판 탁자 뒤(바깥쪽) 의자에 앉아 테이블을 봅니다
    // 1~2인 화면은 가까이 보이는 hero, 3~4인 화면 분할(칸이 작음)은 같은 사람을 mid 로 바꿔 그립니다.
    const umps = ['hero', 'mid'].map((tier) => {
      const u = makeUmpire({ seed: id === 'A' ? 5 : 12, tier });
      u.h.root.position.set(tx - 2.2, 0, 0);
      u.h.root.rotation.y = Math.PI / 2;
      // 3~4인 화면 분할(mid)은 그림자를 그리지 않습니다(그림자 그리기 부담 줄이기)
      if (tier === 'mid') u.h.skin.castShadow = false;
      scene.add(u.h.root);
      return u;
    });
    umps[1].h.root.visible = false;
    const ump = {
      call: (d) => umps.forEach((u) => u.call(d)),
      update: (dt, b) => umps.forEach((u) => u.h.root.visible && u.update(dt, b)),
      lite: (on) => {
        umps[0].h.root.visible = !on;
        umps[1].h.root.visible = on;
      },
      get h() {
        return umps[umps[1].h.root.visible ? 1 : 0].h;
      }
    };
    const ball = makeBall();
    ball.visible = false;
    const blob = makeBlob();
    blob.visible = false;
    const trail = makeTrail(18);
    trail.visible = false;
    const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
    flash.visible = false;
    scene.add(ball, blob, trail, flash);
    tables[id] = { group: tg, board, ball, blob, trail, flash, flashT: 0, tx, ump, held: false, score: [0, 0] };
  }
  const frontRow = makeFrontRow(arena.people.filter((p) => p.front), FAN_COLOURS, Object.values(tables).map((t) => ({ x: t.tx, mesh: t.ball })));
  scene.add(frontRow.group);

  // ---------- 라켓 ----------
  const paddles = new Map();
  function setPaddles(list) {
    const keep = new Set(list.map((p) => p.key));
    for (const [k, p] of paddles) {
      if (!keep.has(k)) {
        scene.remove(p.group);
        p.group.userData.dispose();
        if (p.fig) p.fig.dispose();
        paddles.delete(k);
      }
    }
    for (const p of list) {
      const cur = paddles.get(p.key);
      const tier = p.tier || 'hero';
      if (cur && cur.color === p.color && cur.label === p.label && cur.tier === tier) continue;
      if (cur) {
        scene.remove(cur.group);
        cur.group.userData.dispose();
        if (cur.fig) cur.fig.dispose();
      }
      const group = makePaddle(p.color, p.label);
      group.visible = false;
      scene.add(group);
      // 라켓을 쥔 사람(그림만). 라켓 자리는 게임이 정하고 몸이 따라갑니다.
      const fig = makePlayer({ key: p.key, color: p.color, tier, paddle: group, scene });
      fig.root.visible = false;
      scene.add(fig.root);
      paddles.set(p.key, { group, color: p.color, label: p.label, tier, fig, info: null });
    }
  }
  function posePaddle(key, pos, quat, visible = true, info = null) {
    const p = paddles.get(key);
    if (!p) return;
    p.info = info;
    p.group.visible = visible;
    p.group.position.set(pos[0], pos[1], pos[2]);
    p.group.quaternion.copy(quat);
  }

  // ---------- 공 ----------
  const _q = new THREE.Quaternion();
  const _ax = new THREE.Vector3();
  function setBall(id, b) {
    const t = tables[id];
    if (!b || !b.visible) {
      t.held = false;
      t.ball.visible = false;
      t.blob.visible = false;
      t.trail.userData.pts = [];
      t.trail.visible = false;
      return;
    }
    const [x, y, z] = b.pos;
    t.ball.visible = true;
    t.held = !b.spinAxis; // 서브 전 손바닥 위에 떠 있는 공(날아가는 공은 회전축이 있음)
    t.ball.position.set(x, y, z);
    // 회전: 축과 이번 프레임에 돈 각도
    if (b.spinAngle) {
      _ax.set(b.spinAxis[0], b.spinAxis[1], b.spinAxis[2]);
      if (_ax.lengthSq() > 1e-9) {
        _ax.normalize();
        _q.setFromAxisAngle(_ax, b.spinAngle);
        t.ball.quaternion.premultiply(_q);
      }
    }
    // 바로 아래 그림자: 테이블 위면 테이블에, 아니면 바닥에
    const lx = x - t.tx;
    const onTable = Math.abs(lx) <= TABLE.halfW && Math.abs(z) <= TABLE.halfL && y >= TABLE.y;
    const gy = onTable ? TABLE.y : 0;
    const h = Math.max(0, y - BALL_R - gy);
    t.blob.visible = true;
    t.blob.position.set(x, gy + 0.0015, z);
    const s = BALL_R * 2.3 + h * 0.06;
    t.blob.scale.set(s, s, 1);
    t.blob.material.opacity = Math.max(0.12, 0.85 - h * 0.9);
    t.trail.userData.pts = b.trail || [];
  }

  function flash(id, pos, strong) {
    const t = tables[id];
    t.flash.position.set(pos[0], pos[1], pos[2]);
    t.flash.visible = true;
    t.flashT = strong ? 1.25 : 0.8;
  }

  function setScore(id, s0, s1, animate) {
    const t = tables[id];
    t.board.setScore(s0, s1, animate);
    // 심판이 점수 난 쪽(0번 자리 = −z, 심판의 왼쪽)을 가리킵니다
    if (animate && (s0 > t.score[0] || s1 > t.score[1])) {
      t.ump.call(s0 > t.score[0] ? 1 : -1);
      crowdCheer(2.4);
    }
    t.score = [s0, s1];
  }
  function setNames(id, n0, c0, n1, c1) {
    tables[id].board.setNames(n0, c0, n1, c1);
  }

  // ---------- 카메라와 화면 분할 ----------
  const cams = [0, 1, 2, 3, 4].map(() => new THREE.PerspectiveCamera(55, 1, 0.03, 140));
  const rects = [];
  function resize() {
    renderer.setSize(window.innerWidth, window.innerHeight, false);
  }
  window.addEventListener('resize', resize);
  resize();

  /**
   * views: [{ x, y, w, h (CSS px, 왼쪽 위 기준), pos:[..], look:[..], fov, roll }]
   */
  function render(views) {
    const H = window.innerHeight;
    renderer.shadowMap.needsUpdate = true;
    renderer.setScissorTest(true);
    rects.length = 0;
    // 자기 칸에서는 자기 몸을 그리지 않습니다(카메라가 몸 바로 뒤라 화면을 가림). 그림자는 남깁니다.
    for (const p of paddles.values()) p.fig.state.hideCam = null;
    views.forEach((v, i) => {
      const p = v.self != null && paddles.get(v.self);
      if (p) p.fig.state.hideCam = cams[i];
    });
    const lite = views.length > 2;
    frontRow.group.visible = !lite;
    frontCrowd.root.visible = lite;
    for (const t of Object.values(tables)) t.ump.lite(lite);
    views.forEach((v, i) => {
      const cam = cams[i];
      cam.aspect = Math.max(0.1, v.w / Math.max(1, v.h));
      cam.fov = v.fov || 55;
      cam.position.set(v.pos[0], v.pos[1], v.pos[2]);
      cam.up.set(Math.sin(v.roll || 0), Math.cos(v.roll || 0), 0);
      cam.lookAt(v.look[0], v.look[1], v.look[2]);
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      // 얼굴 보조광: 카메라 등 뒤 끝의 빛만(옆에서 보는 카메라는 둘 다 반쯤)
      for (const f of faceFills) f.light.intensity = FACE_FILL * THREE.MathUtils.smoothstep(cam.position.z * f.s, -0.4, 0.4);
      for (const t of Object.values(tables)) if (t.ball.visible) layoutTrail(t.trail, cam.position);
      const y = H - v.y - v.h;
      renderer.setViewport(v.x, y, v.w, v.h);
      renderer.setScissor(v.x, y, v.w, v.h);
      renderer.render(scene, cam);
      rects[i] = v;
    });
    renderer.setScissorTest(false);
  }

  const _p = new THREE.Vector3();
  const _r = new THREE.Vector3();
  /** 뷰포트 i 에서 세계 좌표 p 가 보이는 곳(뷰포트 안 CSS px)과 공 반지름(px) */
  function project(i, p) {
    const cam = cams[i];
    const v = rects[i];
    if (!v) return null;
    _p.set(p[0], p[1], p[2]).project(cam);
    const behind = _p.z > 1;
    _r.setFromMatrixColumn(cam.matrixWorld, 0).multiplyScalar(BALL_R).add(new THREE.Vector3(p[0], p[1], p[2])).project(cam);
    const x = (_p.x * 0.5 + 0.5) * v.w;
    const y = (-_p.y * 0.5 + 0.5) * v.h;
    const rx = (_r.x * 0.5 + 0.5) * v.w;
    const ry = (-_r.y * 0.5 + 0.5) * v.h;
    return { x, y, r: Math.hypot(rx - x, ry - y), behind };
  }

  const tableIds = Object.keys(tables);
  function update(dt, now) {
    arena.update(now / 1000);
    crowd.update(dt);
    if (cheerT > 0) {
      cheerT -= dt;
      if (cheerT <= 0) for (const c of crowdSwap) c.m.geometry = c.calm;
    }
    if (frontRow.group.visible) frontRow.update(dt);
    for (const p of paddles.values()) {
      if (!p.group.visible) {
        p.fig.root.visible = false;
        continue;
      }
      const x = p.group.position.x;
      const id = tableIds.reduce((a, b) => (Math.abs(tables[b].tx - x) < Math.abs(tables[a].tx - x) ? b : a));
      const t = tables[id];
      const info = p.info || {};
      p.fig.update(dt, { fwd: info.fwd || (p.group.position.z < 0 ? 1 : -1), hand: info.hand || 'fore', lefty: !!info.lefty, ball: t.ball, flying: !t.held });
    }
    for (const t of Object.values(tables)) t.ump.update(dt, t.ball);
    for (const t of Object.values(tables)) {
      t.board.update(dt);
      if (t.flash.visible) {
        t.flashT -= dt * 4.5;
        if (t.flashT <= 0) {
          t.flash.visible = false;
        } else {
          t.flash.material.opacity = Math.min(1, t.flashT);
          const s = 0.06 + (1.3 - t.flashT) * 0.22;
          t.flash.scale.set(s, s, 1);
        }
      }
    }
  }

  // 개발용: 라켓을 쥔 사람·심판·관중을 콘솔/캡처 스크립트에서 보기 위한 손잡이
  const debug = { paddles, tables, crowd, frontRow };
  return { render, project, update, setPaddles, posePaddle, setBall, flash, setScore, setNames, renderer, scene, debug };
}
