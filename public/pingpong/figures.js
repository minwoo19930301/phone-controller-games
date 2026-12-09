// 탁구 사람들: 라켓을 쥔 선수, 심판, 관중석 앞줄. 사람 모양은 공통 사람 키트(/common/human.js)로 만듭니다.
// 그림만 바꿉니다. 라켓 자리·방향·판정은 게임(game.js)이 정하고, 몸은 매 프레임 라켓을 따라갑니다.
import * as THREE from 'three';
import { makeHuman } from '/common/human.js';
import { TABLE } from './physics.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export function hashStr(s) {
  let h = 2166136261;
  for (const c of String(s)) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 100000;
}

// 사람 하나를 특정 카메라에서만 안 그리게 합니다(그림자는 그대로 남음).
// 자기 화면에서는 자기 몸이 카메라 바로 앞을 가리므로 그 칸의 카메라에서만 그리기 범위를 0 으로 둡니다.
function hideFromCamera(root, state) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.onBeforeRender = (r, s, cam, geo) => {
      if (cam === state.hideCam) geo.drawRange.count = 0;
    };
    o.onAfterRender = (r, s, cam, geo) => {
      geo.drawRange.count = Infinity;
    };
  });
}

const _v = V();
const _w = V();
const _m = new THREE.Matrix4();

// ================================================================
// 선수: 라켓 손잡이에 손을 IK 로 붙이고, 몸은 라켓 뒤를 부드럽게 따라갑니다.
// ================================================================
const GRIP_Y = -0.118; // 라켓 묶음(원점 = 무리 중심) 안 손잡이 쥐는 자리
const SHIRT_KIND = ['polo', 'tshirt', 'polo'];
const HAIR = ['short', 'short', 'ponytail', 'curly', 'short', 'bun'];
const SHORTS = ['#161b27', '#1d2230', '#f1f1ee', '#141414'];
// 셰이크핸드 쥐기: 중지·약지·새끼는 손잡이를 감고, 검지는 펴서 백핸드(검정) 면 아래쪽에 얹고, 엄지는 포핸드(빨강) 면에 댑니다.
// 키트 'grip' 은 망치 쥐기라 엄지가 손잡이 밑으로 늘어지므로 탁구용 모양을 따로 둡니다. spread 를 크게 줘 검지가 블레이드 쪽으로 눕습니다.
const SHAKEHAND = { f: [[18, 16, 8], [62, 80, 44], [66, 84, 46], [70, 86, 48]], spread: 4, thumb: [0, 0, 0, 0] };

export function makePlayer({ key, color, tier = 'hero', paddle, scene }) {
  const seed = hashStr(key) + 7;
  const pick = (a, k = 0) => a[(seed + k) % a.length];
  const h = makeHuman({
    tier,
    seed,
    build: { bodyType: 'athletic' },
    face: { expression: 'focused', stubble: 0.45 },
    hair: { style: pick(HAIR) },
    outfit: {
      top: { type: pick(SHIRT_KIND, 1), color },
      bottom: { type: 'shorts', color: pick(SHORTS, 2) },
      shoes: 'sneakers',
      accent: '#f4f4f2',
      socks: '#f4f4f2'
    },
    pose: 'idle'
  });
  const k = h.spec && h.spec.S ? h.spec.S.k : 1;
  // 어깨에서 쥔 손 가운데까지 닿는 길이(팔 + 손목~쥔 자리). 조금 덜 뻗게 둡니다.
  const reach = (h.rig.L_UP + h.rig.L_FORE) * 0.93 + 0.06 * k;
  // 쥔 손 자리: +Y 블레이드 쪽(엄지 쪽 막대 방향), +Z 손등 = 검정(백핸드) 면 쪽. 빨강 면이 손바닥 쪽입니다.
  const grip = new THREE.Object3D();
  grip.position.set(0, GRIP_Y, 0);
  grip.rotation.y = Math.PI;
  paddle.add(grip);
  // 몸 묶음: base(바닥, 몸 자리·방향) → pivot(골반 높이에서 앞으로 숙임) → 사람 뿌리.
  // 키트의 setBone 은 IK 뒤에 얹혀 손을 라켓에서 떼므로, 숙임은 골반 축 회전으로 줍니다(발은 IK 로 바닥에 고정).
  const HIP = 0.92 * k;
  const CROUCH = 0.07 * k; // 무릎을 굽히도록 골반을 내림
  const LEAN = 0.2; // 상체 숙임(라디안)
  const base = new THREE.Group();
  base.name = 'player-' + key;
  const pivot = new THREE.Group();
  pivot.position.y = HIP - CROUCH;
  pivot.rotation.x = LEAN;
  base.add(pivot);
  h.root.position.y = -HIP;
  pivot.add(h.root);
  const blob = h.root.children.find((o) => o.isMesh && !o.isSkinnedMesh);
  if (blob) {
    base.add(blob);
    blob.position.y = 0.004;
  }
  // 빈손 자리(몸 뿌리 기준). 받을 때는 몸 앞, 서브 때는 공 아래.
  const free = new THREE.Object3D();
  h.root.add(free);
  // 발 자리(세계 좌표)
  const feet = ['L', 'R'].map(() => {
    const o = new THREE.Object3D();
    scene.add(o);
    return { o, from: V(), to: V(), t: 1, set: false };
  });
  const state = { hideCam: null };
  hideFromCamera(base, state);
  // 경계 구를 몸 둘레로 고정해(뿌리 기준) 화면·그림자 카메라 밖이면 그리지 않습니다.
  h.skin.boundingSphere = new THREE.Sphere(V(0, 0.95 * k, 0.1), 1.25 * k);
  h.skin.frustumCulled = true;

  let dom = 1; // 1 오른손잡이, −1 왼손잡이
  let armSide = null;
  let looking = null;
  let F = 1;
  let back = 0; // 0 포핸드 ~ 1 백핸드(부드럽게)
  let init = false;
  let hold = 0;
  let stepT = 0;
  let freeShape = null;
  let legsOn = false;
  const body = V(); // 몸 자리(세계, 바닥)
  const paddleW = V();
  const ballW = V();
  const shL = V();

  function setHand(d) {
    const side = d > 0 ? 'R' : 'L';
    if (side === armSide) return;
    if (armSide) {
      h.ik('arm' + armSide, null);
      h.hand(armSide, null);
    }
    armSide = side;
    const other = side === 'R' ? 'L' : 'R';
    h.ik('arm' + side, grip);
    h.hand(side, SHAKEHAND);
    h.ik('arm' + other, free, [d * 0.5, -0.8, -0.3]);
    freeShape = null;
    palmRelOk = false;
  }
  // 빈손 손바닥 소켓 → 쥔 손 소켓 변환(같은 손 뼈에 붙어 있어 늘 같음). 공을 손바닥 위에 올릴 때 IK 목표를 손바닥 기준으로 정합니다.
  const palmRel = new THREE.Matrix4();
  let palmRelOk = false;
  const _pm = new THREE.Matrix4();
  const _q1 = new THREE.Quaternion();
  const _q2 = new THREE.Quaternion();
  const _s1 = V();

  function update(dt, info) {
    const vis = paddle.visible;
    base.visible = vis;
    if (!vis) return;
    F = info.fwd;
    const d = info.lefty ? -1 : 1;
    if (d !== dom || !armSide) {
      dom = d;
      setHand(d);
    }
    paddle.updateWorldMatrix(true, false);
    paddleW.setFromMatrixPosition(paddle.matrixWorld);
    const rW = V(-F, 0, 0); // 선수의 오른쪽(세계)
    const fW = V(0, 0, F);
    back += ((info.hand === 'back' ? 1 : 0) - back) * (1 - Math.exp(-dt / 0.12));
    // 라켓이 몸에서 있을 자리(선수 기준 오른쪽·앞): 포핸드는 오른쪽 앞, 백핸드는 몸 앞 조금 왼쪽
    const offR = (0.36 * (1 - back) - 0.06 * back) * dom * k;
    const offF = (0.36 + 0.06 * back) * k;
    const want = V().copy(paddleW).addScaledVector(rW, -offR).addScaledVector(fW, -offF);
    if (!init) {
      body.set(want.x, 0, want.z);
      init = true;
    }
    const a = 1 - Math.exp(-dt / 0.2);
    body.x += (want.x - body.x) * a;
    body.z += (want.z - body.z) * a;
    // 테이블을 뚫지 않게: 늘 자기 쪽 끝줄 뒤
    const minBack = TABLE.halfL + 0.26 * k;
    if (-F * body.z < minBack) body.z = -F * minBack;
    // 어깨 자리: 지난 프레임 어깨 뼈를 몸 묶음 기준으로 읽어 이번 자리에 옮깁니다
    const sb = h.bones['arm' + armSide];
    sb.updateWorldMatrix(true, false);
    base.updateMatrixWorld(true);
    base.worldToLocal(shL.setFromMatrixPosition(sb.matrixWorld));
    // 팔이 닿게: 어깨에서 손잡이까지가 팔 길이를 넘으면 몸을 그쪽으로 당깁니다
    grip.updateWorldMatrix(true, false);
    const gW = V().setFromMatrixPosition(grip.matrixWorld);
    const yaw0 = F > 0 ? 0 : Math.PI;
    // 몸을 라켓 쪽으로 조금 돌립니다(최대 ±20°)
    const rel = V().subVectors(paddleW, body);
    const twist = clamp(rel.dot(rW) * dom * 0.35, -0.35, 0.35) * dom;
    const place = () => {
      base.position.set(body.x, 0, body.z);
      base.rotation.y = yaw0 - twist;
      base.updateMatrixWorld(true);
    };
    place();
    for (let it = 0; it < 2; it++) {
      const sh = base.localToWorld(shL.clone());
      const dist = gW.distanceTo(sh);
      if (dist <= reach) break;
      const dir = V().subVectors(gW, sh);
      dir.y = 0;
      const hl = dir.length();
      if (hl < 1e-4) break;
      body.addScaledVector(dir, Math.min(hl, dist - reach + 0.005) / hl);
      if (-F * body.z < minBack) body.z = -F * minBack;
      place();
    }

    // 빈손: 서브 차례(공이 자기 끝줄 뒤에 떠 있음)면 손바닥 위에 공, 아니면 몸 앞
    const ball = info.ball;
    let holding = false;
    if (ball && ball.visible) {
      ballW.copy(ball.position);
      holding = !info.flying && -F * ballW.z > TABLE.halfL - 0.05 && Math.abs(ballW.x - body.x) < 0.8;
    }
    hold += ((holding ? 1 : 0) - hold) * (1 - Math.exp(-dt / 0.1));
    const s = dom; // 빈손은 오른손잡이면 왼손 = 몸 +X 쪽
    h.root.updateMatrixWorld(true);
    const restP = V(0.2 * s * k, 1.02 * k, 0.26 * k);
    // 받을 때 손 방향(쥔 손 소켓 기준 +Y 엄지 쪽, +Z 손등): 엄지 위·손등 바깥
    const yAx = V(-0.25 * s, 0.85, 0.45).normalize();
    const zAx = V(s, -0.1, -0.35).normalize();
    const xAx = V().crossVectors(yAx, zAx).normalize();
    zAx.crossVectors(xAx, yAx).normalize();
    _q1.setFromRotationMatrix(_m.makeBasis(xAx, yAx, zAx));
    free.position.copy(restP);
    free.quaternion.copy(_q1);
    if (hold > 0.01) {
      const oth = armSide === 'R' ? 'L' : 'R';
      if (!palmRelOk) {
        const ps = h.socket('palm.' + oth);
        const gs = h.socket('hand.' + oth);
        ps.updateWorldMatrix(true, false);
        gs.updateWorldMatrix(true, false);
        palmRel.copy(ps.matrixWorld).invert().multiply(gs.matrixWorld);
        palmRelOk = true;
      }
      // 손바닥: 밖(+Z)이 위, 손가락(+Y)은 앞쪽 바깥. 공 아래 공 반지름만큼, 손바닥 가운데보다 2cm 손가락 쪽에 공이 놓이게.
      const up = V(0, 1, 0).transformDirection(_pm.copy(h.root.matrixWorld).invert());
      const fing = V(0.35 * s, 0, 1).addScaledVector(up, -V(0.35 * s, 0, 1).dot(up)).normalize();
      const px = V().crossVectors(fing, up).normalize();
      const at = h.root.worldToLocal(_w.copy(ballW)).addScaledVector(up, -0.026).addScaledVector(fing, -0.02);
      _pm.makeBasis(px, fing, up).setPosition(at).multiply(palmRel);
      _pm.decompose(_v, _q2, _s1);
      free.position.lerp(_v, hold);
      free.quaternion.slerp(_q2, hold);
    }
    const otherSide = armSide === 'R' ? 'L' : 'R';
    const wantShape = hold > 0.5 ? 'flat' : 'relaxed';
    if (wantShape !== freeShape) {
      freeShape = wantShape;
      h.hand(otherSide, wantShape);
    }

    // 발: 자리에서 멀어지면 한 발씩 옮겨 딛습니다
    const stance = [
      { x: 0.28 * k, z: 0.04 * dom * k },
      { x: -0.28 * k, z: -0.06 * dom * k }
    ];
    stepT = Math.max(0, stepT - dt);
    feet.forEach((f, i) => {
      const tgt = base.localToWorld(V(stance[i].x, 0, stance[i].z));
      tgt.y = 0;
      if (!f.set) {
        f.from.copy(tgt);
        f.to.copy(tgt);
        f.t = 1;
        f.set = true;
      }
      if (f.t >= 1 && stepT <= 0 && f.to.distanceTo(tgt) > 0.12 * k) {
        f.from.copy(f.to);
        f.to.copy(tgt);
        f.t = 0;
        stepT = 0.08;
      } else if (f.t < 1) f.to.lerp(tgt, 0.25);
      f.t = Math.min(1, f.t + dt / 0.15);
      const e = f.t * f.t * (3 - 2 * f.t);
      f.o.position.lerpVectors(f.from, f.to, e);
      f.o.position.y = Math.sin(Math.PI * f.t) * 0.05;
      f.o.updateMatrixWorld();
    });
    if (!legsOn) {
      legsOn = true;
      h.ik('legL', feet[0].o);
      h.ik('legR', feet[1].o);
    }

    // 고개: 공을 봅니다
    const lookT = ball && ball.visible ? ball : null;
    if (lookT !== looking) {
      looking = lookT;
      h.lookAt(lookT);
    }
    h.update(dt);
  }

  return {
    h,
    state,
    update,
    root: base,
    dispose() {
      grip.removeFromParent();
      feet.forEach((f) => f.o.removeFromParent());
      h.dispose();
      base.removeFromParent();
    }
  };
}

// ================================================================
// 심판: 점수판 탁자 뒤 의자에 앉아 공을 봅니다. 점수가 나면 이긴 쪽을 손으로 가리킵니다.
// 선수 화면 옆 가까이(2~3m)에 보이므로 얼굴·손이 또렷한 hero 단계로 만듭니다.
// ================================================================
export function makeUmpire({ seed = 3, tier = 'hero' } = {}) {
  const h = makeHuman({
    tier,
    seed,
    build: { bodyType: 'average' },
    face: { expression: 'neutral', stubble: 0.15 }, // 깎은 얼굴(키트 기본 수염 그늘은 위 조명에서 턱이 검게 보임)
    hair: { style: seed % 2 ? 'short' : 'bun' },
    outfit: {
      top: { type: 'jacket', color: '#1b2a4a' },
      bottom: { type: 'trousers', color: '#20242e' },
      shoes: 'dress',
      tieColor: '#c8a24a',
      inner: '#f3f3ef'
    },
    pose: 'sit'
  });
  h.skin.boundingSphere = new THREE.Sphere(V(0, 0.8, 0.2), 1.1);
  h.skin.frustumCulled = true;
  let point = 0;
  let pointDir = 1;
  let looking = null;
  const seatH = 0.5;
  h.pose('sit', 0, { seatHeight: seatH, arms: 'lap', instant: true });
  return {
    h,
    seatH,
    call(dir) {
      point = 1.6;
      pointDir = dir;
      h.pose('sit', undefined, { seatHeight: seatH, upper: 'point', dir: [dir * 0.9, 0.22, 0.45] });
    },
    update(dt, ball) {
      if (point > 0) {
        point -= dt;
        if (point <= 0) h.pose('sit', undefined, { seatHeight: seatH, arms: 'lap' });
      }
      const lookT = point <= 0 && ball && ball.visible ? ball : null;
      if (lookT !== looking) {
        looking = lookT;
        h.lookAt(lookT);
      }
      h.update(dt);
    },
    get pointDir() {
      return pointDir;
    }
  };
}

// ================================================================
// 관중석 앞줄: 가까이 보이는 자리라 얼굴·손이 있는 mid 사람으로 앉힙니다(그림자 없음).
// 매 프레임 다 풀지 않고 세 묶음으로 나눠 돌아가며 풉니다.
// ================================================================
const FAN_TOPS = ['tshirt', 'hoodie', 'polo', 'jersey', 'shirt', 'tshirt'];
export function makeFrontRow(seats, colours, balls) {
  const group = new THREE.Group();
  group.name = 'front-row';
  const fans = seats.map((s, i) => {
    const seed = 300 + i * 7;
    const h = makeHuman({
      tier: 'mid',
      seed,
      outfit: { top: { type: FAN_TOPS[i % FAN_TOPS.length], color: colours[(i * 5 + 3) % colours.length] }, bottom: i % 3 ? 'jeans' : 'trousers', shoes: 'sneakers' },
      face: { expression: i % 4 === 0 ? 'smile' : 'neutral' },
      shadowBlob: false
    });
    h.skin.castShadow = false;
    // 뼈 텍스처는 자세를 새로 풀었을 때만 올립니다(화면 칸마다 다시 올리지 않게)
    const sk = h.skin.skeleton;
    const skUpdate = sk.update.bind(sk);
    let dirty = true;
    sk.update = () => {
      if (!dirty) return;
      dirty = false;
      skUpdate();
    };
    h.root.position.set(s.x, s.y, s.z);
    h.root.rotation.y = s.yaw;
    const mode = i % 5;
    h.pose('sit', (i * 0.37) % 3, { seatHeight: s.seatH, arms: mode === 1 ? 'lap' : 'knees', upper: mode === 3 ? 'clap' : undefined, instant: true });
    // 앉은 사람은 자리를 거의 안 옮기므로 경계 구를 고정해 화면 밖이면 그리지 않습니다.
    h.skin.boundingSphere = new THREE.Sphere(V(0, 0.75, 0.15), 0.95);
    h.skin.frustumCulled = true;
    group.add(h.root);
    // 가까운 테이블의 공을 봅니다(절반쯤)
    const ball = balls.length ? balls.reduce((b, c) => (Math.abs(c.x - s.x) < Math.abs(b.x - s.x) ? c : b)) : null;
    return { h, acc: 0, ball: i % 2 === 0 ? ball && ball.mesh : null, looking: null, touch: () => (dirty = true) };
  });
  let frame = 0;
  return {
    group,
    count: fans.length,
    update(dt) {
      frame++;
      fans.forEach((f, i) => {
        f.acc += dt;
        if ((i + frame) % 3) return;
        const lt = f.ball && f.ball.visible ? f.ball : null;
        if (lt !== f.looking) {
          f.looking = lt;
          f.h.lookAt(lt);
        }
        f.h.update(f.acc);
        f.touch();
        f.acc = 0;
      });
    }
  };
}
