// 선수 한 명의 몸: 수영하는 사람 → 말 탄 사람 → 달리는 사람. 규칙(sim.mjs)의 값을 읽어 자세를 만듭니다.
import * as THREE from 'three';
import { makeHuman, rng } from '/common/human.js';
import { place, heading, S_SWIM_END, S_HORSE_END, COURSE } from './course.js';
import { TRANS } from './sim.mjs';

const clamp = THREE.MathUtils.clamp;
const smooth = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);
const HIP = 0.95;
const SKIN = ['#f0c8a8', '#e8b996', '#d9a47f', '#c08a64', '#9c6a48'];
const HAIRS = ['short', 'short', 'ponytail', 'bun', 'curly'];
const MOUNT_X = 8; // 말은 물가에서 이만큼 앞에 서 있습니다
const RUN_X = 4;

function person(kind, info, number) {
  const r = rng(info.seed * 17 + 3);
  const common = { tier: 'mid', seed: info.seed, skin: SKIN[info.seed % SKIN.length], hair: { style: HAIRS[Math.floor(r() * HAIRS.length)], color: ['#1c1410', '#2b1d14', '#5a3a22', '#8a5a32'][info.seed % 4] }, build: { age: 'adult', height: 1.74 } };
  const c = info.color;
  const outfit = kind === 'swim' ? { top: { type: 'tank', color: c }, bottom: { type: 'shorts', color: '#16233c' }, shoes: { type: 'sneakers', color: SKIN[info.seed % SKIN.length] }, socks: SKIN[info.seed % SKIN.length] }
    : kind === 'ride' ? { top: { type: 'jacket', color: c }, bottom: { type: 'trousers', color: '#e9e4d8' }, shoes: { type: 'boots', color: '#231812' }, gloves: { color: '#2a2019' } }
      : { top: { type: 'jersey', color: c }, bottom: { type: 'shorts', color: '#161a24' }, shoes: { type: 'sneakers', color: '#f4f4f2' }, number };
  return makeHuman({ ...common, outfit, face: { expression: 'focused' } });
}

// ---------- 자세 ----------
function swimPose(st) {
  return (P) => {
    const th = st.phase;
    P.tilt = 2; P.ptilt = 0; P.hy = 0; P.hz = 0; P.hip = 0; P.side = 0;
    P.sh = 24 * Math.sin(th) * st.effort;
    P.hands = { L: 'flat', R: 'flat' };
    P.arms = {};
    for (const [sd, s, off] of [['L', 1, 0], ['R', -1, Math.PI]]) {
      const a = th + off;
      const under = Math.sin(a); // + 물속(몸 앞), - 물 위
      const fwd = Math.cos(a);
      const recover = Math.max(0, -under);
      P.arms[sd] = {
        wrist: [s * (0.14 + 0.42 * recover), fwd * 0.93, under * (under > 0 ? 0.62 : 0.34)],
        fingers: [0, fwd >= 0 ? 1 : -0.6, under * 0.6 + 0.01], dorsal: [s * 0.3, 0, -1],
        pole: [s, 0, -0.4 - recover]
      };
    }
    const k = Math.sin(st.kick);
    P.feet = { L: { x: 0.11, z: k * 0.17, y: 0.02, pitch: 58 }, R: { x: -0.11, z: -k * 0.17, y: 0.02, pitch: 58 } };
    // 숨쉬기: 가끔 고개를 돌려 올립니다
    const br = Math.max(0, Math.sin(th * 0.5));
    P.lookDir = [-0.9 * br, 1, -0.15 - 0.4 * br];
    P.headRoll = -20 * br;
    return P;
  };
}
function ridePose(st) {
  return (P) => {
    const sp = st.speed01;
    const bounce = Math.sin(st.hoof * Math.PI * 2) * (0.02 + 0.035 * sp);
    const air = st.jump;
    P.seat = 0.78 + bounce + 0.14 * sp + 0.06 * air;
    P.hy = 0; P.hz = -0.02;
    P.tilt = 8 + 24 * sp + 22 * air; P.ptilt = 4 + 6 * sp;
    P.hands = { L: 'grip', R: 'grip' };
    const pump = st.pump;
    P.arms = {};
    for (const [sd, s, held] of [['L', 1, st.holdL], ['R', -1, st.holdR]]) {
      P.arms[sd] = held
        ? { grip: { pos: [s * 0.11, 0.99 + 0.1 * sp - 0.05 * pump + bounce, 0.34 + 0.17 * pump + 0.1 * sp + 0.12 * air], axis: [-s * 0.3, 1, 0.4], dorsal: [s, 0.2, 0.3] }, pole: [s, -0.6, -0.5] }
        : { grip: { pos: [s * 0.42, 1.25 + 0.1 * Math.sin(st.hoof * 6.3), 0.05], axis: [0, 0.4, 1], dorsal: [s, 0.3, 0] }, pole: [s, -0.4, -0.3] };
    }
    const x = st.stirrupX, y = 0.27 + bounce * 0.3;
    P.feet = { L: { x, z: 0.12, y, yaw: 10, pitch: -12 }, R: { x: -x, z: 0.12, y, yaw: -10, pitch: -12 } };
    P.kneeL = [0.9, 0.2, 0.9]; P.kneeR = [-0.9, 0.2, 0.9];
    P.lookDir = [0, -0.02, 1];
    return P;
  };
}

export function createRacerView(scene, info, horses, fx) {
  const g = new THREE.Group(); // 선수 자리(길 위)
  const sg = new THREE.Group(); // 말 자리
  scene.add(g, sg);
  const horse = horses.make(info.coat, info.color);
  sg.add(horse.root);
  const people = {};
  const st = { phase: 0, kick: 0, effort: 0.3, speed01: 0, hoof: 0, pump: 0, jump: 0, holdL: true, holdR: true, stirrupX: horse.stirrup.x + 0.04, runPhase: 0 };
  const poses = { swim: swimPose(st), ride: ridePose(st) };
  const reins = [0, 1].map(() => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 1, 5), new THREE.MeshStandardMaterial({ color: '#2a170d', roughness: 0.6 }));
    m.frustumCulled = false;
    scene.add(m);
    return m;
  });
  const swimCap = () => {
    const cap = new THREE.Group();
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.128, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.52), new THREE.MeshStandardMaterial({ color: info.color, roughness: 0.3 }));
    dome.rotation.x = -0.45; dome.position.set(0, 0.012, -0.012); dome.scale.set(1.02, 1.04, 1.1);
    const goggle = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.014, 8, 28), new THREE.MeshStandardMaterial({ color: '#0b1a2e', roughness: 0.15, metalness: 0.6 }));
    goggle.rotation.x = Math.PI / 2; goggle.position.y = 0.012; goggle.scale.set(1, 1.08, 1);
    cap.add(dome, goggle);
    return cap;
  };
  // 승마 모자: 얼굴은 가리지 않습니다
  const helmet = () => {
    const g2 = new THREE.Group();
    const m = new THREE.MeshStandardMaterial({ color: info.color, roughness: 0.28 });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.142, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.5), m);
    dome.position.set(0, 0.028, -0.012); dome.rotation.x = -0.16; dome.scale.set(1.04, 1, 1.12);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.016, 24, 1, false, -1.1, 2.2), m);
    brim.position.set(0, 0.035, 0.07); brim.rotation.x = 0.05;
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.143, 0.008, 6, 30), new THREE.MeshStandardMaterial({ color: '#14171c' }));
    band.rotation.x = Math.PI / 2 - 0.16; band.position.copy(dome.position); band.scale.set(1.04, 1.12, 1);
    g2.add(dome, brim, band);
    return g2;
  };
  function get(kind) {
    if (!people[kind]) {
      const h = person(kind, info, info.slot);
      if (kind === 'swim') h.socket('head').add(swimCap());
      if (kind === 'ride') h.socket('head').add(helmet());
      h.root.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
      people[kind] = h;
      g.add(h.root);
      h.root.visible = false;
    }
    return people[kind];
  }
  const show = (kind) => {
    for (const k in people) people[k].root.visible = k === kind;
    const h = get(kind);
    h.root.visible = true;
    return h;
  };
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), seatW = new THREE.Vector3();
  const view = { info, group: g, horseGroup: sg, horse, pos: new THREE.Vector3(), head: new THREE.Vector3(), s: 0, lat: 0, shown: '', lane: 0 };
  let strokeTarget = 0, lastStrokes = 0, lastPumps = 0, pumpT = 9, splashT = 0, dustT = 0, lastHoof = 0, fade = 0;

  function placeGroup(grp, s, lat) {
    place(s, lat, grp.position);
    grp.rotation.y = Math.PI / 2 - heading(s);
  }
  function setReins(on, h) {
    for (let i = 0; i < 2; i++) {
      const m = reins[i];
      m.visible = on && h && (i === 0 ? st.holdL : st.holdR);
      if (!m.visible) continue;
      // 말 +X 쪽 = 사람 왼쪽
      (i === 0 ? horse.bitL : horse.bitR).getWorldPosition(tmp);
      h.socket(i === 0 ? 'hand.L' : 'hand.R').getWorldPosition(tmp2);
      const d = tmp2.clone().sub(tmp);
      m.position.copy(tmp).add(tmp2).multiplyScalar(0.5);
      m.scale.set(1, d.length(), 1);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    }
  }

  view.update = (dt, r, time, race) => {
    // 다시 하는 판: 지난 판에서 쌓인 값을 비웁니다
    if (r.stage !== 'done') view.coast = 0;
    if (r.strokes < lastStrokes) { lastStrokes = 0; st.phase = strokeTarget = 0; }
    if (r.pumps < lastPumps) lastPumps = 0;
    const lane = view.lane;
    const stage = r.stage;
    let s = r.s, lat = lane;
    let h = null;
    let horseS = S_SWIM_END + MOUNT_X, horseSpeed = 0, riding = false, jumping = -1;
    if (stage === 'swim') {
      h = show('swim');
      if (r.strokes !== lastStrokes) { strokeTarget += Math.PI * Math.min(2, r.strokes - lastStrokes); lastStrokes = r.strokes; }
      if (strokeTarget - st.phase > Math.PI * 1.5) st.phase = strokeTarget - Math.PI * 1.5;
      const paddling = race && race.t - r.lastStroke < 1.6;
      // 저은 만큼 팔이 따라가고, 조금씩은 늘 움직입니다
      const rate = Math.max(paddling ? 0.8 : 0.0, (strokeTarget - st.phase) * 5);
      st.phase += Math.min(rate, 9) * dt;
      if (strokeTarget < st.phase) strokeTarget = st.phase;
      st.effort = clamp(0.25 + r.v / 2.6, 0.25, 1);
      st.kick += dt * (paddling ? 6 + r.v * 3 : 2.2);
      h.root.rotation.set(Math.PI / 2 - 0.06 - (paddling ? 0 : 0.22), 0, Math.sin(st.phase) * 0.22 * st.effort);
      h.root.position.set(0, 0.05 + Math.sin(time * 2.3 + info.seed) * 0.03 - (paddling ? 0 : 0.1), -HIP * 1.0);
      h.pose('idle', time, { samplePose: poses.swim });
      h.update(dt);
      splashT -= dt;
      if (paddling && splashT <= 0) {
        splashT = 0.09;
        const front = r.s + 0.7;
        const side = Math.sin(st.phase) > 0 ? -0.35 : 0.35;
        if (Math.abs(Math.cos(st.phase)) > 0.45) fx.splash(place(front, lane + side, tmp), 2 + Math.round(5 * st.effort), 0.7 + st.effort);
        fx.splash(place(r.s - 0.95, lane + (Math.random() - 0.5) * 0.3, tmp), 1 + Math.round(3 * st.effort), 0.55);
        if (Math.random() < 0.3) fx.ripple(place(r.s, lane, tmp), 0.8 + st.effort);
      }
    } else if (stage === 't1') {
      // 물에서 뛰어나와 말에 올라탑니다
      const k = clamp(r.stageT / (TRANS.t1 - 0.6), 0, 1);
      if (r.stageT < TRANS.t1 - 0.6) {
        h = show('swim');
        s = S_SWIM_END + MOUNT_X * k;
        lat = lane + 0.85 * smooth(0.5, 1, k);
        st.runPhase += dt * 2.3;
        h.root.rotation.set(0, 0, 0);
        h.root.position.set(0, -0.95 * (1 - smooth(0, 0.45, k)), 0);
        h.pose('run', st.runPhase, { speed: 3.6, gaitPhase: st.runPhase % 1 });
        h.update(dt);
        if (k < 0.35 && (splashT -= dt) <= 0) { splashT = 0.08; fx.splash(place(s, lat, tmp), 9, 1.3); }
      } else {
        s = S_SWIM_END + MOUNT_X;
        h = show('ride');
        riding = true;
        fade = clamp((r.stageT - (TRANS.t1 - 0.6)) / 0.6, 0, 1);
      }
    } else if (stage === 'horse' || (stage === 't2' && r.stageT < 0.9)) {
      h = show('ride');
      riding = true;
      const off = stage === 'horse' ? MOUNT_X * Math.max(0, 1 - r.stageT / 7) : 0;
      s = r.s + off;
      lat = lane + r.lat * 1.1;
      horseS = s;
      horseSpeed = stage === 'horse' ? r.v + (off > 0.1 ? 1 : 0) : 0;
      jumping = r.jumping ?? -1;
      fade = 1;
    } else if (stage === 't2') {
      h = show('run');
      const k = clamp((r.stageT - 0.9) / (TRANS.t2 - 0.9), 0, 1);
      horseS = S_HORSE_END;
      s = S_HORSE_END + RUN_X * k;
      lat = lane + 0.95 * smooth(0, 0.35, k);
      st.runPhase += dt * 2.3;
      h.root.rotation.set(0, 0, 0);
      h.root.position.set(0, 0, 0);
      h.pose('run', st.runPhase, { speed: 3.4, gaitPhase: st.runPhase % 1 });
      h.update(dt);
    } else {
      h = show('run');
      horseS = S_HORSE_END;
      const off = Math.max(0, 1 - r.stageT / 5);
      lat = lane + 0.95 * off;
      let v = r.v;
      if (stage === 'done') {
        view.coast = Math.min((view.coast || 0) + Math.max(0, v) * dt, 7 + (r.rank % 3) * 2.2);
        if (view.coast >= 6.9 + (r.rank % 3) * 2.2) v = 0;
        s = COURSE + view.coast;
      } else s = r.s + RUN_X * off;
      h.root.rotation.set(0, stage === 'done' && v < 0.4 ? -0.5 : 0, 0);
      h.root.position.set(0, 0, 0);
      if (v > 0.6) {
        st.runPhase += dt * (1.1 + 0.19 * v);
        h.pose('run', st.runPhase, { speed: clamp(v, 1.5, 7), gaitPhase: st.runPhase % 1 });
        dustT -= dt;
      } else h.pose(stage === 'done' ? 'cheer' : 'idle', time + info.seed);
      h.update(dt);
    }

    // 말
    const hlat = stage === 'horse' ? lat : lane;
    sg.visible = true;
    placeGroup(sg, horseS, hlat);
    horse.update(dt, horseSpeed, jumping);
    const lift = jumping >= 0 ? Math.sin(Math.PI * clamp(jumping / 0.85, 0, 1)) : 0;
    horse.root.position.y = lift * 1.0 + (horse.gait === 'trot' ? Math.abs(Math.sin(horse.phase * Math.PI * 4)) * 0.05 : 0);
    horse.root.rotation.x = jumping >= 0 ? -Math.sin(2 * Math.PI * clamp(jumping / 0.85, 0, 1)) * 0.2 : 0;
    if (r.stumble > 0 && stage === 'horse') horse.root.rotation.x = 0.16 * Math.sin(clamp(1.1 - r.stumble, 0, 0.5) * 6.28);
    if (horseSpeed > 3 && jumping < 0) {
      const beat = Math.floor(horse.phase * 4);
      if (beat !== lastHoof) {
        lastHoof = beat;
        fx.dust(place(horseS - 0.5, hlat + (Math.random() - 0.5) * 0.5, tmp), 3 + Math.round(horseSpeed / 3), 1);
        view.onHoof?.(horseSpeed);
      }
    }

    placeGroup(g, s, lat);
    if (riding && h) {
      st.speed01 = clamp((horseSpeed - 1.5) / 7, 0, 1);
      st.hoof = horseSpeed > 0.3 ? horse.phase * (horse.gait === 'gallop' ? 1 : 2) : time * 0.3;
      st.jump = lift;
      st.holdL = stage !== 'horse' || r.holdL;
      st.holdR = stage !== 'horse' || r.holdR;
      if (r.pumps !== lastPumps) { lastPumps = r.pumps; pumpT = 0; }
      pumpT += dt;
      st.pump = pumpT < 0.4 ? Math.sin((pumpT / 0.4) * Math.PI) : 0;
      sg.updateMatrixWorld(true);
      horse.saddle.getWorldPosition(seatW);
      g.updateMatrixWorld(true);
      g.worldToLocal(seatW);
      // 올라타기: 옆에서 안장 위로
      const up = stage === 't1' ? smooth(0, 1, fade) : 1;
      h.root.rotation.set(horse.root.rotation.x, 0, 0);
      h.pose('idle', time, { samplePose: poses.ride });
      const seatH = 0.78 + 0.14 * st.speed01;
      h.root.position.set(seatW.x, seatW.y + 0.1 - seatH - (1 - up) * 0.5 + Math.sin(up * Math.PI) * 0.35, seatW.z);
      h.update(dt);
    }
    g.updateMatrixWorld(true);
    sg.updateMatrixWorld(true);
    setReins(riding && (stage === 'horse' || fade > 0.9), h);
    view.s = s; view.lat = lat; view.shown = stage;
    view.pos.copy(g.position);
    view.head.copy(g.position);
    view.head.y += riding ? 3.0 + horse.root.position.y : stage === 'swim' ? 1.0 : 2.15;
  };
  view.prebuild = () => { get('swim'); get('ride'); get('run'); };
  view.dispose = () => {
    for (const h of Object.values(people)) h.dispose();
    reins.forEach((m) => m.removeFromParent());
    g.removeFromParent();
    sg.removeFromParent();
  };
  return view;
}
