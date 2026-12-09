// 리듬 스텝 큰 화면: 무대 앞 관객(공통 사람 키트, mid 단계).
// 카메라 바로 앞 두 줄에 서서 무대를 보고, 박자(beatPos)에 맞춰 춤추거나 두 손을 들고 뜁니다.
// 손 든 사람 몇은 오른손에 야광봉을 듭니다(야광봉은 한 번에 그리는 InstancedMesh).
// 발밑 그림자도 한 번에 그립니다(사람마다 따로 그리지 않음).
import * as THREE from 'three';
import { makeHuman } from '/common/human.js';

// tank(민소매)는 키트 겨드랑이 둘레가 가까이서 계단처럼 보여 빼고 polo 로(배열 길이는 그대로)
const TOPS = ['tshirt', 'hoodie', 'polo', 'jacket', 'shirt', 'tshirt', 'tracksuit', 'polo', 'hoodie', 'tshirt'];
const BOTTOMS = ['jeans', 'jeans', 'trousers', 'shorts', 'jeans', 'skirt', 'trousers'];
// 클럽 옷: 어두운 바탕에 밝은 색 몇 벌
const TOP_COLS = ['#1d1f26', '#e8e6e1', '#ff4f7a', '#2b3a63', '#3ab4ff', '#141518', '#8a4fd8', '#ffc93c', '#2f2a2a', '#5ee0b2', '#d63c6b', '#40444f'];
const BOT_COLS = ['#22262e', '#2e3b57', '#3d4f73', '#141518', '#5b5f66', '#1b2a4a'];
const SKINS = ['#f0c8a8', '#e8b996', '#d9a47f', '#c08a64', '#9c6a48', '#6e4630'];
const HAIRS = ['short', 'long', 'ponytail', 'curly', 'bun', 'short', 'long'];
const HAIR_COLS = ['#1c1410', '#2b1d14', '#3b2618', '#5a3a22', '#b88a52', '#d9c08a', '#1c1410'];

// 움직임마다 "박자 → 키트 시각" 비율: 한 박에 한 번 들썩이도록 맞춥니다.
const BEAT_T = { dance: 1, cheer: Math.PI / 5.2, clap: 1 / 2.1, idle: 0.55 };

function blobTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  gr.addColorStop(0, 'rgba(0,0,0,0.75)');
  gr.addColorStop(0.55, 'rgba(0,0,0,0.35)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * spots: [{ x, z, s, ph, hands, amp }] (예전 실루엣 관객 자리 그대로)
 * 돌려주는 update(dt, { beatPos, energy, moodK, play, palette })
 */
export function createCrowd(scene, spots, opts = {}) {
  const tier = opts.tier || 'mid';
  const R = (() => { let a = 91; return () => { a = (a * 16807) % 2147483647; return a / 2147483647; }; })();
  const pick = (arr) => arr[Math.floor(R() * arr.length) % arr.length];
  const people = [];
  const stickIdx = [];
  spots.forEach((c, i) => {
    const top = pick(TOPS);
    let bottom = pick(BOTTOMS);
    const hair = pick(HAIRS);
    if (bottom === 'skirt' && (top === 'jacket' || top === 'tracksuit')) bottom = 'jeans';
    // 예전 실루엣 키(1.30~1.65m)보다 조금 크게, 실제 사람 키(1.52~1.84m)로
    const height = 1.52 + Math.max(0, Math.min(1, (c.s - 0.82) / 0.22)) * 0.32;
    const h = makeHuman({
      tier,
      seed: 400 + i * 7,
      build: { height, bodyType: pick(['slim', 'average', 'average', 'athletic', 'heavy']) },
      skin: pick(SKINS),
      hair: { style: hair, color: pick(HAIR_COLS) },
      outfit: {
        top: { type: top, color: pick(TOP_COLS) },
        bottom: { type: bottom, color: pick(BOT_COLS) },
        shoes: R() < 0.3 ? 'boots' : 'sneakers',
        headwear: R() < 0.14 ? { type: 'cap', color: pick(TOP_COLS) } : null,
        accent: pick(TOP_COLS)
      },
      shadowBlob: false,
      pose: 'idle'
    });
    // 무대 가운데(0, -8)를 보도록. 키트 사람의 앞은 +Z 입니다.
    h.root.position.set(c.x, 0, c.z);
    h.root.rotation.y = Math.atan2(-c.x * 0.35, -8 - c.z) + (R() - 0.5) * 0.25;
    scene.add(h.root);
    const stick = c.hands && R() < 0.55;
    const p = {
      h, c, stick,
      off: (c.ph / (Math.PI * 2) - 0.5) * 0.22,  // 박자에서 조금씩 어긋나게(사람마다 다름)
      clapper: !c.hands && R() < 0.3,
      name: null, lastT: null
    };
    if (stick) {
      h.hand('R', 'grip');
      stickIdx.push(people.length);
    }
    people.push(p);
  });

  // 야광봉: 손 소켓(+Y 엄지 쪽 막대 방향)을 매 프레임 따라갑니다.
  const stickGeo = new THREE.CapsuleGeometry(0.013, 0.2, 4, 10);
  stickGeo.translate(0, 0.07, 0);
  const sticks = new THREE.InstancedMesh(stickGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), Math.max(1, stickIdx.length));
  sticks.count = stickIdx.length;
  sticks.frustumCulled = false;
  for (let k = 0; k < stickIdx.length; k++) sticks.setColorAt(k, new THREE.Color(1, 1, 1));
  scene.add(sticks);
  const stickSockets = stickIdx.map((i) => people[i].h.socket('hand.R'));

  // 발밑 그림자(한 번에)
  const blobs = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }),
    people.length
  );
  const m4 = new THREE.Matrix4();
  people.forEach((p, i) => {
    m4.compose(new THREE.Vector3(p.c.x, 0.005, p.c.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.h.root.rotation.y), new THREE.Vector3(0.95, 1, 0.75));
    blobs.setMatrixAt(i, m4);
  });
  blobs.renderOrder = -1;
  blobs.frustumCulled = false;
  scene.add(blobs);

  const tmpC = new THREE.Color();
  let frameN = 0;
  const api = { people, sticks, blobs, update, halfRate: false };
  function update(dt, o) {
    const { beatPos, energy, moodK, play, palette } = o;
    const bp = beatPos - Math.floor(beatPos);
    frameN++;
    for (let i = 0; i < people.length; i++) {
      const p = people[i];
      // 낮은 화질: 자세 풀이를 프레임마다 절반씩(짝·홀) 번갈아 합니다. 시각은 박자에서 바로 오므로 밀리지 않습니다.
      if (api.halfRate && (i + frameN) % 2) continue;
      // 경기 중: 손 든 사람은 환호, 나머지는 춤(몇은 박수). 고르는 중: 손 든 사람만 환호, 나머지는 가볍게 박수·대기.
      const want = p.c.hands ? 'cheer' : play ? (p.clapper ? 'clap' : 'dance') : (p.clapper ? 'clap' : 'idle');
      const t = (beatPos + p.off) * BEAT_T[want];
      const opts = want === 'dance' ? { bpm: 60 } : undefined;
      if (want !== p.name || p.lastT == null || t < p.lastT || t - p.lastT > 0.5) {
        // 움직임이 바뀌었거나 박자가 건너뛰었으면 시각을 맞춥니다(바뀔 때만 0.3초 섞기)
        p.h.pose(want, t, opts);
        p.name = want;
      } else {
        p.h.update(t - p.lastT);
      }
      p.lastT = t;
      // 손 든 사람: 센 곡일수록 제자리에서 살짝 뜁니다(예전 실루엣의 들썩임 크기의 절반)
      if (p.c.hands) {
        const hop = Math.pow(Math.abs(Math.sin((bp + p.c.ph * 0.05) * Math.PI)), 2) * 0.08 * p.c.amp * (0.4 + energy * 0.9) * (0.35 + moodK * 0.65);
        p.h.root.position.y = hop;
      }
    }
    // 야광봉 색: 무대 색(곡 표지·참가자 색)을 돌아가며, 박자에 밝아짐
    for (let k = 0; k < stickIdx.length; k++) {
      const s = stickSockets[k];
      s.updateWorldMatrix(true, false);
      sticks.setMatrixAt(k, s.matrixWorld);
      const n = palette.length;
      tmpC.copy(palette[(((k * 3 + Math.floor(beatPos / 8)) % n) + n) % n]).multiplyScalar(1.6 + 0.9 * Math.exp(-bp * 5) * (0.4 + moodK * 0.6));
      sticks.setColorAt(k, tmpC);
    }
    sticks.instanceMatrix.needsUpdate = true;
    if (sticks.instanceColor) sticks.instanceColor.needsUpdate = true;
  }
  return api;
}
