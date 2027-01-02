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

const TAU = Math.PI * 2;
const G = 9.81;

// A downbeat can launch a jump. Air time is measured in seconds so a tempo
// change never suspends somebody above the floor. Most beats stay planted.
export function updateJump(p, beat, dt, energy, playing) {
  const cycle = Math.floor((beat + .23) / p.period);
  if (playing && cycle === p.cycle + 1 && energy > .16 && !p.jump) {
    const height = (.016 + .046 * energy) * p.c.amp;
    p.jump = Math.sqrt(8 * height / G);
    p.age = 0;
  }
  p.cycle = cycle;
  if (!p.jump) return 0;
  p.age += dt;
  if (p.age >= p.jump) { p.jump = 0; return 0; }
  return .5 * G * p.age * (p.jump - p.age);
}

// Independent timing and lead hands, with continuous wrist targets as the
// weight shifts. The shared body solver keeps the feet still during sways.
export function audiencePose(P, rig, beat, person) {
  const { c, clapper, stick, intensity, playMix } = person;
  const k = rig.S.k;
  const phase = beat * Math.PI * .5 + c.ph * .34;
  const sway = Math.sin(phase);
  const lift = .5 + .5 * Math.cos(TAU * beat);
  const bounce = intensity * (.25 + .75 * playMix);
  P.hx = k * (.012 + .038 * bounce) * sway;
  P.hy = -k * (.021 + .045 * bounce * (1 - lift));
  P.hip = sway * (2 + 6 * bounce);
  P.sh = -sway * (3 + 8 * bounce);
  P.side = -sway * (1 + 3.5 * bounce);
  P.lookUp = 9 + 3 * lift * bounce;
  P.headYaw = 5 * Math.sin(phase * .5 + c.ph);
  P.feet = { L: { x: .13 * k, z: 0, yaw: 9 }, R: { x: -.13 * k, z: -.036 * k, yaw: -9 } };
  P.arms = {};
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? 1 : -1;
    if (c.hands) {
      const up = .63 + .17 * intensity * lift;
      P['clav' + side] = [5, 12 + lift * 6];
      P.arms[side] = {
        wrist: [s * .35 + .145 * sway, up, .2], fingers: [s * .2, 1, .18],
        dorsal: [s * .35, 0, -1], pole: [s, -.55, -.36],
      };
      P.hands[side] = c.ph > Math.PI && side === 'L' ? 'open' : 'fist';
      if (stick && side === 'R') {
        const arm = rig.BIND.armR;
        P.hands.R = 'grip';
        P.arms.R.grip = {
          pos: [arm.x + k * (-.18 + .11 * sway), arm.y + k * (.34 + .108 * lift * intensity) + P.hy, arm.z + .23 * k],
          axis: [-.36 + .35 * sway, 1, -.68], dorsal: [-1, 0, .62],
        };
      }
    } else if (clapper) {
      // Wrists are one palm-width apart at contact on the beat.
      const separation = .03 + (.055 + .083 * bounce) * (1 - lift);
      P.arms[side] = {
        chestPt: [s * separation, .015 + .052 * bounce, .32],
        fingers: [-s * .13, .73, .66], dorsal: [s, .05, -.11], pole: [s, -.6, -.2],
      };
      P.hands[side] = 'flat';
    } else {
      const lead = Math.tanh(1.65 * Math.sin(phase + (c.ph > Math.PI ? Math.PI : 0)));
      const up = (.5 + .5 * s * lead) * playMix;
      P['clav' + side] = [4, -6 + 18 * up];
      P.arms[side] = {
        wrist: [s * (.15 + .19 * up), -.93 + playMix * .54 + up * (.96 + .24 * lift * intensity), .14 + .44 * playMix - .35 * up],
        fingers: [-s * .14, -.88 + 1.2 * playMix + .68 * up, .3 + .51 * playMix - .64 * up],
        dorsal: [s * .8, .15, -.66], pole: [s, -.62, -.4],
      };
      P.hands[side] = playMix < .35 ? 'relaxed' : 'fist';
    }
  }
  return P;
}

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
      off: (c.ph / TAU - .5) * .18,
      clapper: !c.hands && R() < 0.3,
      period: c.amp > .88 ? 2 : 4, jump: 0, lastT: null,
      bounds: new THREE.Sphere(new THREE.Vector3(c.x, 1.24, c.z), 1.66),
    };
    p.pose = { samplePose: (P, rig, t) => audiencePose(P, rig, t, p), instant: true };
    // The default bound is taken in the first standing pose. Include the
    // outstretched arms and glow stick when testing the whole person below.
    if (opts.camera) h.skin.frustumCulled = false;
    if (stick) {
      p.glow = new THREE.Color();
      stickIdx.push(people.length);
    }
    people.push(p);
  });

  // 야광봉: 손 소켓(+Y 엄지 쪽 막대 방향)을 매 프레임 따라갑니다.
  const stickGeo = new THREE.LatheGeometry([
    [0, -.062], [.015, -.06], [.015, .05], [.021, .052], [.021, .067],
    [.017, .071], [.017, .262], [.014, .272], [0, .276],
  ].map(([r, y]) => new THREE.Vector2(r, y)), 10);
  const pos = stickGeo.attributes.position, cols = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i), v = y < .051 ? .018 : y < .07 ? .18 : 1;
    cols.fill(v, i * 3, i * 3 + 3);
  }
  stickGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const sticks = new THREE.InstancedMesh(stickGeo, new THREE.MeshBasicMaterial({ vertexColors: true }), Math.max(1, stickIdx.length));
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
  const frustum = new THREE.Frustum();
  let frameN = 0, lastBeat = null, offset = 0, intensity = .4;
  const api = { people, sticks, blobs, update, halfRate: false };
  function update(dt, o) {
    const { beatPos, energy, moodK, play, palette, motion = 1 } = o;
    if (opts.camera) {
      opts.camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(m4.multiplyMatrices(opts.camera.projectionMatrix, opts.camera.matrixWorldInverse));
    }
    // Song selection, count-in and results use different clocks. Preserve
    // the pose when crossing between them and ease onto the new downbeat.
    if (lastBeat !== null && Math.abs(beatPos - lastBeat) > .5) offset += lastBeat - beatPos;
    lastBeat = beatPos;
    offset += (Math.round(offset) - offset) * (1 - Math.exp(-dt * 3));
    intensity += ((.4 + energy * .6) * motion - intensity) * (1 - Math.exp(-dt * 6));
    frameN++;
    for (let i = 0; i < people.length; i++) {
      const p = people[i];
      const t = motion ? beatPos + offset + p.off : p.c.ph;
      if (p.c.hands) p.h.root.position.y = updateJump(p, t, dt, energy, play && motion && beatPos >= 0);
      p.h.root.visible = !opts.camera || frustum.intersectsSphere(p.bounds);
      if (!p.h.root.visible) { p.lastT = null; continue; }
      if (p.lastT !== null && api.halfRate && (i + frameN) % 2) continue;
      p.intensity = intensity;
      p.playMix = moodK * motion;
      if (p.lastT === null) {
        p.h.pose(p.c.hands ? 'cheer' : p.clapper ? 'clap' : 'dance', t, p.pose);
      } else {
        p.h.update(t - p.lastT);
      }
      p.lastT = t;
    }
    // 야광봉 색: 무대 색(곡 표지·참가자 색)을 돌아가며, 박자에 밝아짐
    let visible = 0;
    for (let k = 0; k < stickIdx.length; k++) {
      const p = people[stickIdx[k]];
      if (!p.h.root.visible) continue;
      const s = stickSockets[k];
      s.updateWorldMatrix(true, false);
      sticks.setMatrixAt(visible, s.matrixWorld);
      const n = palette.length;
      p.glow.lerp(palette[(((k * 3 + Math.floor(beatPos / 8)) % n) + n) % n], 1 - Math.exp(-dt * 6));
      tmpC.copy(p.glow).multiplyScalar(1.68 + .39 * Math.cos(TAU * beatPos) * intensity);
      sticks.setColorAt(visible++, tmpC);
    }
    sticks.count = visible;
    sticks.instanceMatrix.needsUpdate = true;
    if (sticks.instanceColor) sticks.instanceColor.needsUpdate = true;
  }
  return api;
}
