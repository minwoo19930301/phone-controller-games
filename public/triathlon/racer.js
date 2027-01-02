// 선수 한 명의 몸: 수영하는 사람 → 말 탄 사람 → 달리는 사람. 규칙(sim.mjs)의 값을 읽어 자세를 만듭니다.
import * as THREE from 'three';
import { rng } from '/common/human.js';
import { makeHuman } from '/common/cast.js';
import { racingKit, contactShadow, swimCap, swimThumbPose } from './kit.js';
import { advanceSwim, swimPose, runPose, stride, transitionLead } from './motion.mjs';
import { place, heading, S_SWIM_END, S_HORSE_END, COURSE } from './course.js';
import { TRANS } from './sim.mjs';

const clamp = THREE.MathUtils.clamp;
const smooth = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);
const SKIN = ['#f0c8a8', '#e8b996', '#d9a47f', '#c08a64', '#9c6a48'];
const HAIRS = ['short', 'short', 'ponytail', 'bun', 'curly'];
const MOUNT_X = 8; // 말은 물가에서 이만큼 앞에 서 있습니다
const RUN_X = 4;

function person(kind, info, number, low) {
  const r = rng(info.seed * 17 + 3);
  const style = HAIRS[Math.floor(r() * HAIRS.length)];
  // 묶은 머리는 여자 얼굴이라 수염 자국을 지웁니다. 남자도 일부만 짙게 남깁니다.
  const stubble = style === 'ponytail' || style === 'bun' ? 0 : info.seed % 3 === 0 ? .8 : .25;
  const common = { tier: 'mid', seed: info.seed, skin: SKIN[info.seed % SKIN.length], hair: { style: low && kind==='swim' ? 'bald' : style, color: ['#1c1410', '#2b1d14', '#5a3a22', '#8a5a32'][info.seed % 4] }, build: { age: 'adult', height: 1.74 } };
  const c = info.color;
  const outfit = kind === 'swim' ? { top: { type: 'tank', color: c }, bottom: { type: 'shorts', color: '#16233c' }, shoes: { type: 'sneakers', color: SKIN[info.seed % SKIN.length] }, socks: SKIN[info.seed % SKIN.length] }
    : kind === 'ride' ? { top: { type: 'jacket', color: c }, bottom: { type: 'trousers', color: '#e9e4d8' }, shoes: { type: 'boots', color: '#231812' }, gloves: { side:'both', color: '#2a2019' }, tie:false }
      : { top: { type: 'tshirt', color: c }, bottom: { type: 'shorts', color: '#161a24' }, shoes: { type: 'sneakers', color: '#f4f4f2' }, number: Math.abs(number) };
  outfit.accent = '#f8fbff';
  const h = makeHuman({ ...common, outfit, shadowBlob:false, face: { expression: 'focused', stubble } });
  // 헬멧 아래로 머리카락이 삐져나오지 않게 정리합니다.
  if (kind !== 'run') {
    h.socket('head').traverse(o => {
      if (!['Sweep', 'Curl', 'Bun', 'Tail'].includes(o.name)) return;
      if (kind === 'swim') o.visible = false;
      else o.scale.set(.90,.78,.92);
    });
  }
  racingKit(h, kind, info);
  return h;
}

// ---------- 자세 ----------
function ridePose(st) {
  return (P) => {
    const sp = st.speed01, air = st.jump, up = st.up;
    const bounce = Math.sin(st.hoof*2*Math.PI)*(.007+.021*sp)*(1-air);
    P.seat = .938*(1-up) + (.682+bounce+.031*sp+.042*air)*up;
    P.hz = -.022-.055*air;
    P.tilt = 12+31*sp+24*air-12*st.pitch+16*(1-up);
    P.ptilt = 5+8*sp;
    P.hands = { L:'grip', R:'grip' };
    P.arms = {};
    P.feet = {};
    for (const [sd,s,held] of [['L',1,st.holdL],['R',-1,st.holdR]]) {
      P.arms[sd] = held ? {
        grip: {
          pos:[s*.134+.24*(1-up), .89+.048*sp-.039*st.pump+bounce+.23*(1-up), .36+.125*st.pump+.098*sp+.13*air],
          axis:[-s*.25,1,.44], dorsal:[s,.18,.27]
        },
        pole:[s*.34,-.5,-.63]
      } : {
        grip: { pos:[s*.42,1.19+.086*Math.sin(st.hoof*6.28),.055], axis:[0,.4,1], dorsal:[s,.3,0] },
        pole:[s,-.4,-.3]
      };
      // 발볼은 등자의 바닥판에 고정하고 뒤꿈치를 내립니다.
      const iron = st.irons[sd];
      const arc = Math.sin(up*Math.PI);
      P.feet[sd] = {
        x: s*.105*(1-up)+(iron.x-s*.015)*up,
        y: (iron.y-.113)*up + (sd==='L' ? .41 : .03)*arc,
        z: (iron.z-.11)*up - (sd==='L' ? .39 : .075)*arc,
        yaw:s*8, pitch:-10*up
      };
      P['knee'+sd] = [s*.74,.25,1];
    }
    P.lookDir = [0,.01+st.pitch*.45,1];
    return P;
  };
}

export function createRacerView(scene, info, horses, fx, low = false) {
  const g = new THREE.Group(); // 선수 자리(길 위)
  const sg = new THREE.Group(); // 말 자리
  scene.add(g, sg);
  const horse = horses.make(info.coat, info.color);
  sg.add(horse.root);
  const floor = contactShadow();
  const contacts = Array.from({length:4}, () => contactShadow());
  g.add(floor, ...contacts);
  const people = {};
  const st = { phase: 0, target: 0, strokes: 0, period: .78, kick: 0, effort: .18, speed01: 0, hoof: 0, pump: 0, jump: 0, holdL: true, holdR: true, up: 1, irons: { L:new THREE.Vector3(), R:new THREE.Vector3() }, runPhase: 0 };
  const poses = {
    swim: (P,rig) => swimPose(P,rig,st),
    ride: ridePose(st),
    run: (P,rig) => runPose(P,rig,st)
  };
  const reins = [0, 1].map(() => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(.009,.009,1,5,8,true), new THREE.MeshStandardMaterial({ color: '#2a170d', roughness: 0.6 }));
    m.frustumCulled = false;
    m.userData.straight = m.geometry.attributes.position.clone();
    scene.add(m);
    return m;
  });
  // 승마 모자: 얼굴은 가리지 않습니다
  const helmet = () => {
    const g2 = new THREE.Group();
    const m = new THREE.MeshStandardMaterial({ color: info.color, roughness: 0.28 });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.121, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.5), m);
    dome.position.set(0, 0.028, -0.012); dome.rotation.x = -0.16; dome.scale.set(.97, 1.04, 1.16);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.016, 24, 1, false, -1.1, 2.2), m);
    brim.position.set(0, 0.035, 0.07); brim.rotation.x = 0.05;
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.121, 0.008, 6, 30), new THREE.MeshStandardMaterial({ color: '#14171c' }));
    band.rotation.x = Math.PI / 2 - 0.16; band.position.copy(dome.position); band.scale.set(.97, 1.16, 1);
    const strap = new THREE.Mesh(new THREE.TorusGeometry(.103,.006,6,24,Math.PI),band.material);
    strap.rotation.z=Math.PI; strap.rotation.x=-.51; strap.position.y=.025;
    g2.add(dome, brim, band, strap);
    return g2;
  };
  function get(kind) {
    if (!people[kind]) {
      const h = person(kind, info, info.slot, low);
      if (kind === 'swim') {
        h.socket('head').add(swimCap(h,info));
        h.swimThumbL = swimThumbPose(h,'L');
        h.swimThumbR = swimThumbPose(h,'R');
      }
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
  st.runPhase = (info.seed * .317) % 1;
  st.phase = st.target = (info.seed%2)*.5;
  st.period = .69+(info.seed*7%17)*.01;
  let lastPumps = 0, pumpT = 9, splashT = 0, fade = 0;
  const palmY = [0,0];
  const spineQ = new THREE.Quaternion(), inverseQ = new THREE.Quaternion(), spineEuler = new THREE.Euler();

  function run(h, speed, dt) {
    st.step = stride(speed);
    st.runPhase += dt*st.step.freq;
    h.pose('run', st.runPhase, { samplePose: poses.run, instant: true });
    h.update(dt);
    // 발끝이 지면을 떠나면 발목을 따라 펴집니다.
    for (const sd of ['L','R']) {
      const lift = h.params.feet[sd].lift;
      h.bones['toe'+sd].quaternion.slerp(identity, smooth(0,.1,lift));
    }
  }
  const identity = new THREE.Quaternion();
  function contact(i, point, width, length, height) {
    const m = contacts[i];
    m.visible = height < .27;
    if (!m.visible) return;
    m.position.set(point.x,.035,point.z);
    m.scale.set(width,1,length);
    m.material.opacity = .75*(1-smooth(.005,.27,height));
  }
  function waterFx(h, dt, r) {
    const i = st.kick % 1;
    const n = 2+Math.round(6*st.effort);
    for (const [j,sd] of ['L','R'].entries()) {
      h.socket('palm.'+sd).getWorldPosition(tmp);
      const y = tmp.y;
      if (palmY[j]*y < 0) {
        const entry = tmp.y < 0;
        fx.splash(tmp.setY(0),entry ? n : 3,.52 + (entry ? .6 : .24)*st.effort);
        if (entry) fx.ripple(tmp,.66);
      }
      palmY[j] = y;
    }
    if ((splashT -= dt) > 0) return;
    splashT = .083;
    h.bones[i < .5 ? 'toeR' : 'toeL'].getWorldPosition(tmp);
    fx.splash(tmp.setY(0),n-2,.58);
    if (Math.random() < .25) fx.ripple(place(r.s,view.lane,tmp),.74+st.effort);
  }

  function placeGroup(grp, s, lat) {
    place(s, lat, grp.position);
    grp.rotation.y = Math.PI / 2 - heading(s);
  }
  function travelSpeed(s,dt,fallback,stage) {
    const v = (s-view.s)/dt;
    return view.shown === stage && v >= 0 && v < 13 ? v : fallback;
  }
  function setReins(on, h) {
    for (let i = 0; i < 2; i++) {
      const m = reins[i];
      m.visible = on && h && (i === 0 ? st.holdL : st.holdR);
      if (!m.visible) continue;
      // 말 +X 쪽 = 사람 왼쪽
      (i === 0 ? horse.bitL : horse.bitR).getWorldPosition(tmp);
      h.socket(i === 0 ? 'hand.L' : 'hand.R').getWorldPosition(tmp2);
      m.position.copy(tmp).lerp(tmp2,.5);
      tmp2.sub(tmp);
      m.scale.set(1,tmp2.length(),1);
      m.quaternion.setFromUnitVectors(tmp.set(0,1,0),tmp2.normalize());
      // 쥐는 힘에 따라 고삐가 가운데에서 조금씩 처집니다.
      tmp.set(0,-.057+.041*st.pump,0).applyQuaternion(inverseQ.copy(m.quaternion).invert());
      const from = m.userData.straight, to = m.geometry.attributes.position;
      for (let j=0; j<to.count; j++) {
        const y = from.getY(j), sag = 1-4*y*y;
        to.setXYZ(j,from.getX(j)+tmp.x*sag,y,from.getZ(j)+tmp.z*sag);
      }
      to.needsUpdate = true;
    }
  }

  view.update = (dt, r, time, race) => {
    // 다시 하는 판: 지난 판에서 쌓인 값을 비웁니다
    if (r.stage !== 'done') view.coast = 0;
    for (const m of contacts) m.visible = false;
    if (r.pumps < lastPumps) lastPumps = 0;
    const lane = view.lane;
    const stage = r.stage;
    let s = r.s, lat = lane;
    let h = null, paddling = false;
    let horseS = S_SWIM_END + MOUNT_X, horseSpeed = 0, riding = false, jumping = -1;
    if (stage === 'swim') {
      h = show('swim');
      paddling = race && race.t - r.lastStroke < 1.6;
      advanceSwim(st,r,dt,paddling);
      // 몸통의 긴 축 주위로 골반과 어깨가 서로 다른 폭으로 회전합니다.
      const pitch = .055 + .24*(1-st.effort);
      const bob = .013*Math.sin(time*2.3+info.seed);
      h.root.rotation.set(Math.PI/2-pitch, 0, 0);
      h.root.position.set(0, -.031+bob-Math.sin(pitch)*1.1, -.95*Math.cos(pitch));
      h.pose('idle', time, { samplePose:poses.swim, instant:true });
      h.update(dt);
      h.bones.thumb1L.quaternion.copy(h.swimThumbL);
      h.bones.thumb1R.quaternion.copy(h.swimThumbR);
      h.bones.toeL.quaternion.identity();
      h.bones.toeR.quaternion.identity();
    } else if (stage === 't1') {
      // 물에서 뛰어나와 말에 올라탑니다
      const k = clamp(r.stageT / (TRANS.t1 - 0.6), 0, 1);
      if (r.stageT < TRANS.t1 - 0.6) {
        h = show('swim');
        s = S_SWIM_END + MOUNT_X * k;
        lat = lane + 0.85 * smooth(0.5, 1, k);
        h.root.rotation.set(0, 0, 0);
        h.root.position.set(0, .024 - .95*(1-smooth(0,.45,k)), 0);
        run(h,MOUNT_X/(TRANS.t1-.6),dt);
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
      const off = stage === 'horse' ? transitionLead(r.s-S_SWIM_END, MOUNT_X) : 0;
      s = r.s + off;
      lat = lane + r.lat * .68;
      horseS = s;
      horseSpeed = stage === 'horse' ? travelSpeed(s,dt,r.v,'horse') : 0;
      jumping = r.jumping ?? -1;
      fade = 1;
    } else if (stage === 't2') {
      h = show('run');
      const k = clamp((r.stageT - 0.9) / (TRANS.t2 - 0.9), 0, 1);
      horseS = S_HORSE_END;
      s = S_HORSE_END + RUN_X * k;
      lat = lane + 0.95;
      h.root.rotation.set(0, 0, 0);
      h.root.position.set(0, .024, 0);
      run(h,RUN_X/(TRANS.t2-.9),dt);
    } else {
      h = show('run');
      horseS = S_HORSE_END;
      const off = transitionLead(r.s-S_HORSE_END, RUN_X);
      lat = lane + .95*off/RUN_X;
      let v = r.v;
      if (stage === 'done') {
        view.coast = Math.min((view.coast || 0) + Math.max(0, v) * dt, 7 + (r.rank % 3) * 2.2);
        if (view.coast >= 6.9 + (r.rank % 3) * 2.2) v = 0;
        s = COURSE + view.coast;
      } else {
        s = r.s + off;
        v = travelSpeed(s,dt,v,'run');
      }
      h.root.rotation.set(0, stage === 'done' && v < 0.4 ? -0.5 : 0, 0);
      h.root.position.set(0,.021,0);
      if (v > .6) run(h,v,dt);
      else {
        h.pose(stage === 'done' ? 'cheer' : 'idle', time + info.seed);
        h.update(dt);
      }
    }

    // 물가에서 기다리는 말과 하차한 말을 멀리서도 매 프레임 그리지 않습니다.
    const hlat = stage === 'horse' ? lat : lane;
    sg.visible = riding || Math.abs(horseS-s) < 38;
    placeGroup(g,s,lat);
    g.updateMatrixWorld(true);
    if (sg.visible) {
      placeGroup(sg,horseS,hlat);
      horse.update(dt,horseSpeed,jumping);
      sg.updateMatrixWorld(true);
    }
    const lift = jumping >= 0 ? Math.sin(Math.PI*clamp(jumping/.85,0,1)) : 0;
    floor.visible = stage !== 'swim' && (stage !== 't1' || s > S_SWIM_END + 3.5);
    floor.scale.set(riding ? 1.65 : .8, 1, riding ? 3.5 : 1.45);
    floor.material.opacity = riding ? .37 - lift*.26 : .32;
    if (riding && h) {
      let beat = false;
      horse.hooves.forEach((hoof,i) => {
        if (hoof.landed && horseSpeed>2) {
          fx.dust(hoof.point, 2+Math.round(horseSpeed*.58));
          beat = true;
        }
        g.worldToLocal(tmp.copy(hoof.point));
        contact(i,tmp,.32,.41,tmp.y-.016);
      });
      if (beat) view.onHoof?.(horseSpeed);
      st.speed01 = clamp((horseSpeed-1.5)/7,0,1);
      st.hoof = horseSpeed>.3 ? horse.phase*(horse.gait === 'gallop' ? 1 : 2) : time*.3;
      st.jump = lift;
      st.holdL = stage !== 'horse' || r.holdL;
      st.holdR = stage !== 'horse' || r.holdR;
      if (r.pumps !== lastPumps) { lastPumps = r.pumps; pumpT = 0; }
      pumpT += dt;
      st.pump = pumpT<.4 ? Math.sin((pumpT/.4)*Math.PI) : 0;
      // 승하차 때 말 옆에서부터 안장으로 체중을 옮깁니다.
      const up = st.up = stage==='t1' ? smooth(0,1,fade) : stage==='t2' ? 1-smooth(.1,.9,r.stageT) : 1;
      g.worldToLocal(horse.saddle.getWorldPosition(seatW));
      horse.saddle.getWorldQuaternion(spineQ);
      spineQ.premultiply(inverseQ.copy(g.quaternion).invert());
      st.pitch = spineEuler.setFromQuaternion(spineQ).x;
      h.root.quaternion.identity().slerp(spineQ,.55*up);
      h.root.position.set(0,-.58,0).applyQuaternion(h.root.quaternion).add(seatW);
      h.root.position.lerp(tmp.set(-.91,.025,0),1-up);
      h.root.position.y += .51*Math.sin(up*Math.PI);
      h.root.updateWorldMatrix(true,false);
      for (const sd of ['L','R']) h.root.worldToLocal(horse.irons[sd].getWorldPosition(st.irons[sd]));
      h.pose('idle',time,{ samplePose:poses.ride });
      h.update(dt);
    }
    g.updateMatrixWorld(true);
    if (paddling) waterFx(h,dt,r);
    if (!riding && floor.visible) {
      for (const [i,sd] of ['L','R'].entries()) {
        h.bones['toe'+sd].getWorldPosition(tmp);
        g.worldToLocal(tmp);
        tmp.z -= .067;
        contact(i,tmp,.31,.51,tmp.y-.042);
      }
    }
    setReins(riding && st.up > .64,h);
    view.s = s; view.lat = lat; view.shown = stage; view.speed = r.v;
    view.pos.copy(g.position);
    h.socket('head').getWorldPosition(view.head);
    view.head.y += stage === 'swim' ? .62 : .30;
  };
  view.prebuild = () => { get('swim'); get('ride'); get('run'); };
  view.dispose = () => {
    for (const h of Object.values(people)) {
      h.dispose();
      // cast.js가 공용 머리 모델을 분리한 뒤에 전용 장비만 회수합니다.
      h.socket('head').traverse(o => {
        if (o.isMesh) { o.geometry.dispose(); o.material.map?.dispose(); o.material.dispose(); }
      });
    }
    horse.dispose();
    floor.material.dispose();
    contacts.forEach(m => m.material.dispose());
    reins.forEach(m => { m.geometry.dispose(); m.material.dispose(); m.removeFromParent(); });
    g.removeFromParent();
    sg.removeFromParent();
  };
  return view;
}
