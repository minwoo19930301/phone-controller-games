// 옆 레인 사람들: 공통 사람 키트(/common/human.js)로 만듭니다. 본 레인(가운데)은 비워 두어 겨누는 화면을 가리지 않습니다.
// - 왼쪽 옆 레인(x = -1.6) 파울 라인 앞: 방금 굴리고 자기 레인을 바라보는 볼러(hero). 겨누기 화면 왼쪽에 뒷모습으로 보입니다.
//   내 공이 구르면 고개를 돌려 따라 보고, 스트라이크·스페어가 나면 박수·환호합니다.
// - 오른쪽 두 번째 레인(x = 3.2): 공을 두 손으로 가슴 앞에 들고 자세를 잡는 볼러(mid). 대기실·볼링장 전체 화면에 보입니다.
// 판정·물리와는 아무 관계가 없습니다(그림만).
import * as THREE from 'three';
import { makeHuman } from '/common/human.js';

const LAYER_NO_MIRROR = 1; // 레인 거울(Reflector)이 그리지 않는 층

function onLayer(o) { o.traverse((c) => { c.layers.set(LAYER_NO_MIRROR); }); }

export function createFigures(scene, { low = false, makeBallMesh } = {}) {
  const list = [];

  // ---------- 왼쪽 옆 레인: 방금 굴린 볼러 ----------
  const A = makeHuman({
    tier: 'hero', // 낮은 품질(?low)에서도 hero: mid 는 이 크기(화면 높이 70%)에서 각이 보임. 대신 그림자를 끔
    seed: 41,
    build: { age: 'adult', height: 1.79, bodyType: 'athletic' },
    skin: '#d9a47f',
    hair: { style: 'short', color: '#2b1d14' },
    face: { expression: 'smile' },
    outfit: {
      top: { type: 'polo', color: '#2a8f88' },
      bottom: { type: 'trousers', color: '#2a2c33' },
      shoes: { type: 'sneakers', color: '#7b2a24' },
      accent: '#f2c14e'
    },
    pose: 'idle'
  });
  A.root.position.set(-1.6, 0, 0.85);
  A.root.rotation.y = Math.PI + 0.08; // 사람 앞(+Z)을 레인 쪽(-Z)으로
  if (low) A.skin.castShadow = false;
  scene.add(A.root);
  onLayer(A.root);
  list.push(A);

  // ---------- 오른쪽 두 번째 레인: 공을 들고 자세 잡는 볼러 ----------
  const B = makeHuman({
    tier: 'mid',
    seed: 77,
    build: { age: 'adult', height: 1.66, bodyType: 'slim' },
    skin: '#e8b996',
    hair: { style: 'ponytail', color: '#4a2e1c' },
    face: { expression: 'focused' },
    outfit: {
      top: { type: 'polo', color: '#c9415a' },
      bottom: { type: 'jeans' },
      shoes: { type: 'sneakers', color: '#24364f' },
      accent: '#f4f1ea'
    },
    pose: 'idle'
  });
  B.root.position.set(3.2, 0, 1.15);
  B.root.rotation.y = Math.PI - 0.05;
  B.skin.castShadow = false;
  scene.add(B.root);
  // 가슴 앞에 든 공: 사람 root 에 달고, 두 손은 공 양옆 아래 표시를 IK 로 따라갑니다.
  let heldBall = null;
  if (makeBallMesh) {
    heldBall = makeBallMesh('#3a6fd8');
    heldBall.position.set(-0.05, 1.08, 0.25);
    B.root.add(heldBall);
    const R = 0.1085;
    // 손 표시(소켓과 같은 축: +Y = 엄지 쪽 막대 방향, +Z = 손등). 오른손은 공 밑을 손바닥으로 받치고(손가락 앞),
    // 왼손은 공 왼쪽 옆을 감쌉니다(엄지 위). 사람 root 틀: +X 사람 왼쪽, +Z 앞.
    const mk = (pos, yAx, zAx) => {
      const m = new THREE.Object3D();
      m.position.copy(pos);
      const y = yAx.clone().normalize(), z = zAx.clone().normalize();
      const x = new THREE.Vector3().crossVectors(y, z);
      m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
      heldBall.add(m);
      return m;
    };
    const handR = mk(new THREE.Vector3(-0.015, -R + 0.012, 0.01), new THREE.Vector3(-1, 0, 0.15), new THREE.Vector3(0, -1, 0));
    const handL = mk(new THREE.Vector3(R - 0.012, 0.0, 0.0), new THREE.Vector3(0, 1, 0.2), new THREE.Vector3(1, 0, 0));
    B.ik('armR', handR, [-0.6, -1, -0.4]);
    B.ik('armL', handL, [1, -0.7, -0.3]);
    B.hand('L', 'relaxed'); B.hand('R', 'relaxed');
  }
  onLayer(B.root);
  list.push(B);

  // ---------- 상태 ----------
  const st = { t: 0, reactT: 0, react: null, watch: null, idleNext: 7 };
  const look = new THREE.Object3D();
  scene.add(look);
  look.position.set(-1.6, 0.2, -12);

  // 결과 반응: 'strike'|'turkey' → 환호 뒤 박수, 'spare' → 박수
  function react(kind) {
    if (kind === 'strike' || kind === 'turkey') { st.react = 'cheer'; st.reactT = 2.6; A.pose('cheer'); }
    else if (kind === 'spare') { st.react = 'clap'; st.reactT = 2.2; A.pose('clap'); }
  }
  // 내 공 따라 보기(null 이면 자기 레인)
  function watch(p) { st.watch = p ? p.clone() : null; }

  function update(dt) {
    st.t += dt;
    if (st.reactT > 0) {
      st.reactT -= dt;
      if (st.reactT <= 0) {
        if (st.react === 'cheer') { st.react = 'clap'; st.reactT = 1.6; A.pose('clap'); }
        else { st.react = null; A.pose('idle'); }
      }
    }
    // 고개: 내 공이 구르면 그 공, 아니면 자기 레인 끝
    if (st.watch) look.position.lerp(st.watch, 1 - Math.exp(-dt * 4));
    else look.position.lerp(_home, 1 - Math.exp(-dt * 2));
    A.lookAt(look);
    for (const h of list) h.update(dt);
  }
  const _home = new THREE.Vector3(-1.6, 0.4, -14);

  // 캡처·시험용: 시각을 정해 같은 자세로
  function freeze(t = 1.2) {
    st.react = null; st.reactT = 0; st.watch = null;
    look.position.copy(_home);
    A.pose('idle', t, { instant: true });
    B.pose('idle', t + 0.7, { instant: true });
    A.lookAt(look);
    A.update(0); B.update(0);
  }

  return { list, A, B, heldBall, update, react, watch, freeze, LAYER_NO_MIRROR };
}
