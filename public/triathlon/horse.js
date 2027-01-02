// 말: CC0 리깅·애니메이션 모델(Quaternius)을 불러와 면을 부드럽게 나누고, 털 무늬·갈기·안장·굴레를 얹습니다.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

export const HORSE_HEIGHT = 2.05; // 귀 끝까지(m)
const COATS = [
  { main: '#7a3f1c', dark: '#3a1d0e', light: '#a4683c', mane: '#17100c', dapple: 0 }, // 밤갈색(검은 갈기)
  { main: '#a35422', dark: '#6b3010', light: '#cf8a50', mane: '#8a3f16', dapple: 0 }, // 밤색
  { main: '#2a2320', dark: '#141110', light: '#4a3d35', mane: '#0c0a09', dapple: 0 }, // 흑마
  { main: '#b9bcc0', dark: '#70747c', light: '#e4e4e2', mane: '#d9d6cf', dapple: 1 }, // 회색 얼룩
  { main: '#c99548', dark: '#94662a', light: '#e8c27c', mane: '#f1e6c8', dapple: 0 }, // 황금색
  { main: '#e9e4da', dark: '#a9a196', light: '#fbf8f2', mane: '#cfc7b8', dapple: 0 }, // 백마
  { main: '#5a2b16', dark: '#1d0f08', light: '#86482a', mane: '#1b0f0a', dapple: 0 }, // 짙은 갈색
  { main: '#8d6a55', dark: '#443026', light: '#b99a84', mane: '#2b1f18', dapple: 0.5 }, // 적회색
  { main: '#b7773a', dark: '#2a1a10', light: '#d9a466', mane: '#19100b', dapple: 0 }, // 담황색
  { main: '#4c4038', dark: '#1f1a17', light: '#73625a', mane: '#141110', dapple: 0.6 }
];

// Phong 방식 면 나누기: 뼈 무게까지 함께 섞어 낮은 폴리곤 모서리를 둥글립니다.
function subdivide(geos, levels = 2, bend = 0.55) {
  for (let lv = 0; lv < levels; lv++) {
    // 재질 경계에서 틈이 안 생기게 모든 조각의 같은 자리는 같은 법선을 씁니다
    const nmap = new Map();
    const key = (p, i) => `${Math.round(p.getX(i) * 2e4)},${Math.round(p.getY(i) * 2e4)},${Math.round(p.getZ(i) * 2e4)}`;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), e = new THREE.Vector3();
    for (const g of geos) {
      const p = g.attributes.position, ix = g.index;
      for (let t = 0; t < ix.count; t += 3) {
        const i = ix.getX(t), j = ix.getX(t + 1), k = ix.getX(t + 2);
        a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, j); c.fromBufferAttribute(p, k);
        n.subVectors(c, b).cross(e.subVectors(a, b));
        for (const v of [i, j, k]) {
          const kk = key(p, v);
          if (!nmap.has(kk)) nmap.set(kk, new THREE.Vector3());
          nmap.get(kk).add(n);
        }
      }
    }
    for (const v of nmap.values()) v.normalize();
    for (let gi = 0; gi < geos.length; gi++) {
      const g = geos[gi];
      const P = g.attributes.position, J = g.attributes.skinIndex, W = g.attributes.skinWeight, ix = g.index;
      const pos = [], joints = [], weights = [], idx = [];
      const normal = [];
      for (let i = 0; i < P.count; i++) {
        pos.push(P.getX(i), P.getY(i), P.getZ(i));
        joints.push(J.getX(i), J.getY(i), J.getZ(i), J.getW(i));
        weights.push(W.getX(i), W.getY(i), W.getZ(i), W.getW(i));
        normal.push(nmap.get(key(P, i)) || new THREE.Vector3(0, 1, 0));
      }
      const mids = new Map();
      const mid = (i, j) => {
        const k = i < j ? `${i}_${j}` : `${j}_${i}`;
        if (mids.has(k)) return mids.get(k);
        a.fromArray(pos, i * 3); b.fromArray(pos, j * 3);
        const m = a.clone().add(b).multiplyScalar(0.5);
        const na = normal[i], nb = normal[j];
        const pa = m.clone().addScaledVector(na, -e.subVectors(m, a).dot(na));
        const pb = m.clone().addScaledVector(nb, -e.subVectors(m, b).dot(nb));
        m.lerp(pa.add(pb).multiplyScalar(0.5), bend);
        const id = pos.length / 3;
        pos.push(m.x, m.y, m.z);
        normal.push(na.clone().add(nb).normalize());
        const inf = new Map();
        for (const v of [i, j]) for (let q = 0; q < 4; q++) if (weights[v * 4 + q] > 0) inf.set(joints[v * 4 + q], (inf.get(joints[v * 4 + q]) || 0) + weights[v * 4 + q] / 2);
        const top = [...inf].sort((x, y) => y[1] - x[1]).slice(0, 4);
        const sum = top.reduce((s, x) => s + x[1], 0) || 1;
        for (let q = 0; q < 4; q++) { joints.push(top[q] ? top[q][0] : 0); weights.push(top[q] ? top[q][1] / sum : 0); }
        mids.set(k, id);
        return id;
      };
      for (let t = 0; t < ix.count; t += 3) {
        const i = ix.getX(t), j = ix.getX(t + 1), k = ix.getX(t + 2);
        const ij = mid(i, j), jk = mid(j, k), ki = mid(k, i);
        idx.push(i, ij, ki, ij, j, jk, ki, jk, k, ij, jk, ki);
      }
      const out = new THREE.BufferGeometry();
      out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      out.setAttribute('normal', new THREE.Float32BufferAttribute(normal.flatMap((v) => [v.x, v.y, v.z]), 3));
      out.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(joints, 4));
      out.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
      out.setIndex(idx);
      geos[gi] = out;
    }
  }
  return geos;
}

// 털 무늬: 모델에 UV 가 없어 바인드 자세 좌표로 얼룩·결·다리 어두움을 칠합니다.
function coatMaterial(color, dark, { dapple = 0, rough = 0.52, hair = false, legs = true, scale = 1, marking = 0 } = {}) {
  const m = new THREE.MeshPhysicalMaterial({ color, roughness: rough, sheen: hair ? 0.2 : 0.55, sheenRoughness: 0.45, sheenColor: new THREE.Color(color).lerp(new THREE.Color('#fff0dc'), 0.35), clearcoat: hair ? 0 : 0.08, clearcoatRoughness: 0.5 });
  const uDark = { value: new THREE.Color(dark) };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uDark = uDark;
    sh.uniforms.uDapple = { value: dapple };
    sh.uniforms.uScale = { value: scale };
    sh.uniforms.uMarking = { value: marking };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj; uniform float uScale;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = vec3(position.x,position.z,-position.y) * uScale;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vObj; uniform vec3 uDark; uniform float uDapple; uniform float uMarking;
float hh(vec3 p){ return fract(sin(dot(p, vec3(127.1,311.7,74.7))) * 43758.5453); }
float vn(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(hh(i),hh(i+vec3(1,0,0)),f.x), mix(hh(i+vec3(0,1,0)),hh(i+vec3(1,1,0)),f.x), f.y),
             mix(mix(hh(i+vec3(0,0,1)),hh(i+vec3(1,0,1)),f.x), mix(hh(i+vec3(0,1,1)),hh(i+vec3(1,1,1)),f.x), f.y), f.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  float blotch = vn(vObj * 3.1) * 0.65 + vn(vObj * 8.0) * 0.35;
  diffuseColor.rgb *= 0.76 + 0.66 * blotch;
  ${hair ? 'diffuseColor.rgb *= 0.62 + 0.76 * vn(vec3(vObj.x * 70.0, vObj.y * 9.0, vObj.z * 22.0));'
    : 'diffuseColor.rgb *= 0.9 + 0.2 * vn(vec3(vObj.x * 55.0, vObj.y * 55.0, vObj.z * 14.0));'}
  ${legs ? `
  vec3 ivory = vec3(.76,.72,.64) * (.73+.49*blotch);
  diffuseColor.rgb = mix(uDark,diffuseColor.rgb,smoothstep(.26,.82,vObj.y+.16*blotch));
  // 양말 무늬와 콧등의 흰 줄은 말마다 다르게 둡니다.
  float sock = .16 + .15*fract(uMarking*.34 + sign(vObj.x)*.25 + sign(vObj.z)*.42);
  float edge = .055*(vn(vObj*25.)-.5);
  float white = (1.-smoothstep(sock-.012,sock+.01,vObj.y+edge))*step(.5,mod(uMarking,3.));
  float blaze = (1.-smoothstep(.012,.05,abs(vObj.x+edge))) * smoothstep(1.07,1.29,vObj.z)
    * smoothstep(1.45,1.58,vObj.y) * step(.5,mod(uMarking,2.));
  diffuseColor.rgb = mix(diffuseColor.rgb,ivory,max(white,blaze));
  ` : ''}
  float dp = smoothstep(0.56, 0.74, vn(vObj * 11.0)) * uDapple * smoothstep(0.7, 1.1, vObj.y);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.86, 0.84), dp * 0.7);`);
  };
  m.customProgramCacheKey = () => `horsecoat-${hair ? 1 : 0}-${legs ? 1 : 0}`;
  return m;
}

// glTF에는 마지막 프레임 다음에서 첫 프레임으로 돌아가는 한 칸이 없습니다.
// 발굽이 한꺼번에 앞으로 튀지 않게 끝에 한 칸을 붙여 보간합니다.
function closeLoop(clip) {
  const duration = clip.duration + 1/24;
  for (const track of clip.tracks) {
    const count = track.getValueSize();
    track.times = new Float32Array([...track.times, duration]);
    track.values = new Float32Array([...track.values, ...track.values.slice(0,count)]);
  }
  clip.duration = duration;
}

// 발굽 앞뒤의 접지점을 한 번만 뼈 좌표로 변환해 둡니다.
function hoofMarkers(bones) {
  return ['FFBL','FFBR','FFL','FFR'].map(name => {
    const bone = bones[name];
    const sole = bone.getWorldPosition(new THREE.Vector3());
    sole.y = 0;
    sole.z += .031;
    return {
      bone,
      center: bone.worldToLocal(sole.clone()),
      toe: bone.worldToLocal(sole.clone().add(new THREE.Vector3(0,0,.059))),
      heel: bone.worldToLocal(sole.clone().add(new THREE.Vector3(0,0,-.059))),
      point:new THREE.Vector3(), anchor:new THREE.Vector3(), offset:new THREE.Vector3(),
      planted:false, locked:false
    };
  });
}
const edge = new THREE.Vector3();
function sampleSole(hoof) {
  const { bone, center, point, toe, heel } = hoof;
  point.copy(center).applyMatrix4(bone.matrixWorld);
  point.y = Math.min(point.y, edge.copy(toe).applyMatrix4(bone.matrixWorld).y,
    edge.copy(heel).applyMatrix4(bone.matrixWorld).y);
  return point;
}

// 두 발이 함께 땅을 딛는 순간 등 클립 하나만으로 정렬되지 않는 몇 cm는
// 발목의 IK 목표로 보정합니다. 발굽이 들리면 원본 궤적으로 돌아갑니다.
function plantHoof(hoof, groundToRig) {
  const { point, anchor, offset, bone } = hoof;
  if (!hoof.locked && point.y<.031) {
    anchor.copy(point);
    anchor.y = .016;
    hoof.locked = true;
  }
  if (point.y>.087) hoof.locked = false;
  if (!hoof.locked) return;
  offset.subVectors(anchor,point);
  if (offset.lengthSq() > .09) { // 재출발이나 구간 건너뛰기
    anchor.copy(point);
    offset.setScalar(0);
    return;
  }
  offset.clampLength(0,.056).multiplyScalar(1-THREE.MathUtils.smoothstep(point.y,.026,.087));
  point.add(offset);
  bone.parent.position.add(offset.applyMatrix3(groundToRig));
}

// 실제 클립에서 발굽이 닿는 동안 뒤로 움직인 거리로 재생 시각을 정합니다.
// 가속할 때 재생 속도만 조절하면 발이 땅 위를 미끄러지기 때문입니다.
function measureStride(horse, action, flightRate) {
  const { act, mixer, hooves, root } = horse;
  const n = 120, d = action.getClip().duration;
  const frames = [], dist = [0];
  act.Idle.setEffectiveWeight(0);
  action.setEffectiveWeight(1);
  for (let i=0; i<=n; i++) {
    action.time = d*i/n;
    mixer.update(0);
    root.updateMatrixWorld(true);
    frames.push(hooves.map(h => sampleSole(h).clone()));
  }
  for (let i=1; i<=n; i++) {
    let sum = 0, weight = 0;
    for (let j=0; j<4; j++) {
      const before = frames[i-1][j], after = frames[i][j];
      const w = 1-THREE.MathUtils.smoothstep((before.y+after.y)*.5,.007,.068);
      weight += w;
      sum += w*THREE.MathUtils.clamp(before.z-after.z,.8/n,4.4/n);
    }
    dist.push(dist[i-1]+(weight > 1 ? sum/weight : sum+(1-weight)*flightRate/n));
  }
  action.time = 0;
  action.setEffectiveWeight(0);
  act.Idle.setEffectiveWeight(1);
  mixer.update(0);
  const span = dist[n];
  return {
    span,
    time(meters) {
      const x = meters % span;
      let a = 0, b = n;
      while (b-a>1) {
        const mid = (a+b)>>1;
        if (dist[mid] < x) a = mid;
        else b = mid;
      }
      return d/n*(a+(x-dist[a])/(dist[b]-dist[a]));
    }
  };
}

export async function loadHorse(url = '/triathlon/assets/horse.glb') {
  const gltf = await new GLTFLoader().loadAsync(url);
  const root = gltf.scene;
  root.updateMatrixWorld(true);
  const skinned = [];
  root.traverse((o) => { if (o.isSkinnedMesh) skinned.push(o); });
  const geos = subdivide(skinned.map((m) => m.geometry), 2);
  skinned.forEach((m, i) => { m.geometry = geos[i]; });
  // 크기와 바닥 맞추기
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  const measure = () => {
    box.makeEmpty();
    for (const m of skinned) {
      const p = m.geometry.attributes.position;
      for (let i = 0; i < p.count; i += 3) box.expandByPoint(m.applyBoneTransform(i, v.fromBufferAttribute(p, i)).applyMatrix4(m.matrixWorld));
    }
  };
  root.updateMatrixWorld(true);
  measure();
  const k = HORSE_HEIGHT / (box.max.y - box.min.y);
  const clips = Object.fromEntries(gltf.animations.map((a) => [a.name, a]));
  closeLoop(clips.Walk);
  closeLoop(clips.Gallop);
  let walkStride, gallopStride;
  // glTF 메시 좌표계의 위쪽은 +Z입니다. 바인드 변환에서 실제 배율을 읽습니다.
  const geomScale = k*skinned[0].matrixWorld.getMaxScaleOnAxis();
  const info = { k, minY: box.min.y, box: box.clone() };

  function make(coatIndex, saddleColor) {
    const c = COATS[coatIndex % COATS.length];
    const obj = cloneSkinned(root);
    const s = geomScale;
    const mats = {
      Main: coatMaterial(c.main, c.dark, { dapple: c.dapple, scale: s, marking:coatIndex+1 }),
      Main_Light: coatMaterial(c.light, c.dark, { dapple: c.dapple, scale: s, marking:coatIndex+1 }),
      Main_Dark: coatMaterial(c.dark, c.dark, { legs: false, scale: s }),
      Hair: coatMaterial(c.mane, c.mane, { hair: true, legs: false, rough: 0.62, scale: s }),
      Muzzle: coatMaterial('#33231d', '#1c130f', { legs: false, rough: 0.6, scale: s }),
      Hooves: new THREE.MeshStandardMaterial({ color: '#241c17', roughness: 0.35 }),
      Eye_Black: new THREE.MeshStandardMaterial({ color: '#0b0705', roughness: 0.08 }),
      Eye_White: new THREE.MeshStandardMaterial({ color: '#efe8de', roughness: 0.2 })
    };
    const meshes = [];
    obj.traverse((o) => {
      if (!o.isSkinnedMesh) return;
      const name = o.material.name;
      o.material = mats[name] || mats.Main;
      o.material.name = name;
      o.castShadow = true;
      o.receiveShadow = true;
      o.frustumCulled = false;
      meshes.push(o);
    });
    const holder = new THREE.Group();
    const scaled = new THREE.Group();
    scaled.scale.setScalar(k);
    scaled.position.y = -info.minY * k;
    scaled.add(obj);
    holder.add(scaled);
    const mixer = new THREE.AnimationMixer(obj);
    const act = {};
    for (const n of ['Idle', 'Walk', 'Gallop', 'Gallop_Jump', 'Idle_2']) {
      act[n] = mixer.clipAction(clips[n]);
      act[n].play();
      act[n].setEffectiveWeight(n === 'Idle' ? 1 : 0);
    }
    act.Gallop_Jump.setLoop(THREE.LoopOnce, 1);
    act.Gallop_Jump.clampWhenFinished = true;
    const bones = {};
    obj.traverse((o) => { if (o.isBone) bones[o.name.replace(/[^A-Za-z0-9]/g, '')] = o; });
    mixer.update(0);
    holder.updateMatrixWorld(true);

    const horse = { root:holder, bones, mixer, act, coat:c, gait:'idle', phase:0, meshes, hooves:hoofMarkers(bones) };
    addTack(horse, saddleColor);
    for (const n of ['Walk','Gallop','Gallop_Jump']) act[n].paused = true;
    walkStride ??= measureStride(horse, act.Walk, 1.55);
    gallopStride ??= measureStride(horse, act.Gallop, 7.2);
    let meters = coatIndex*.491, gallop = 0, moving = 0;
    const groundToRig = new THREE.Matrix3();
    const hoovesParent = horse.hooves[0].bone.parent.parent;

    horse.update = (dt, speed, jumping) => {
      for (const hoof of horse.hooves) {
        hoof.bone.parent.position.sub(hoof.offset);
        hoof.offset.setScalar(0);
      }
      const k = 1-Math.exp(-11*dt);
      moving += (THREE.MathUtils.smoothstep(speed,.1,.55)-moving)*k;
      gallop += (THREE.MathUtils.smoothstep(speed,3.2,4.65)-gallop)*k;
      const t = THREE.MathUtils.clamp(jumping/.85,0,1);
      const stride = gallop>.5 ? gallopStride : walkStride;
      // 착지 자세가 다음 발구름의 시작과 맞도록 공중에서 주기를 맞춥니다.
      meters = t>.5 ? stride.span*(.22+.78*t) : meters+dt*speed;
      act.Walk.time = walkStride.time(meters);
      act.Gallop.time = gallopStride.time(meters);
      // 원본 점프에 이미 몸의 회전과 도약이 있습니다. 전후 다리가 각각
      // 울타리를 지나는 시점에 맞춰 정점 근처의 체공 구간만 늘립니다.
      const jump = THREE.MathUtils.smoothstep(t,0,.13)*(1-THREE.MathUtils.smoothstep(t,.82,1));
      act.Gallop_Jump.time = (t + .09*Math.sin(2*Math.PI*t))*clips.Gallop_Jump.duration;
      act.Gallop_Jump.enabled = true;
      act.Gallop_Jump.paused = true;
      act.Gallop_Jump.setEffectiveWeight(jump);
      act.Idle.setEffectiveWeight((1-moving)*(1-jump));
      act.Walk.setEffectiveWeight(moving*(1-gallop)*(1-jump));
      act.Gallop.setEffectiveWeight(moving*gallop*(1-jump));
      mixer.update(dt);

      const main = gallop>.5 ? act.Gallop : act.Walk;
      horse.gait = speed<=.25 ? 'idle' : gallop>.5 ? 'gallop' : speed>2.6 ? 'trot' : 'walk';
      horse.phase = main.time/main.getClip().duration;
      holder.position.y = 0;
      holder.updateWorldMatrix(true,true);
      let lowest = Infinity;
      for (const hoof of horse.hooves) lowest = Math.min(lowest, sampleSole(hoof).y);
      const air = Math.max(0,Math.sin(Math.PI*(t-.185)/.63));
      const ground = lowest*(1-THREE.MathUtils.smoothstep(lowest,.01,.067));
      holder.position.y = .016-ground+.37*air*air;
      groundToRig.setFromMatrix4(hoovesParent.matrixWorld).invert();
      for (const hoof of horse.hooves) {
        hoof.point.y += holder.position.y;
        plantHoof(hoof,groundToRig);
        hoof.landed = !hoof.planted && hoof.point.y < .048;
        hoof.planted = hoof.point.y < (hoof.planted ? .084 : .048);
      }
    };
    horse.dispose = () => {
      mixer.stopAllAction();
      mixer.uncacheRoot(obj);
      for (const m of Object.values(mats)) m.dispose();
      for (const mesh of meshes) mesh.skeleton.dispose();
      horse.disposeTack();
    };
    return horse;
  }
  return { make, clips, info };
}

// ---------- 안장·굴레 ----------
const leather = new THREE.MeshStandardMaterial({ color: '#3a2014', roughness: 0.45 });
const leatherDark = new THREE.MeshStandardMaterial({ color: '#1c110b', roughness: 0.5 });
const steel = new THREE.MeshStandardMaterial({ color: '#d7dbe0', roughness: 0.25, metalness: 0.9 });

// 바인드 자세(말 +Z 앞)에서 말 몸통 표면 높이·폭을 재서 안장을 얹습니다
function addTack(horse, color) {
  const { root, bones } = horse;
  const pts = [];
  const v = new THREE.Vector3();
  for (const m of horse.meshes) {
    if (m.material.roughness > 0.6) continue; // 갈기·꼬리는 빼고
    const p = m.geometry.attributes.position;
    for (let i = 0; i < p.count; i += 2) pts.push(m.applyBoneTransform(i, v.fromBufferAttribute(p, i)).applyMatrix4(m.matrixWorld).clone());
  }
  const bb = new THREE.Box3().setFromPoints(pts);
  const len = bb.max.z - bb.min.z;
  const zc = bb.min.z + len * 0.47; // 등 가운데 살짝 앞
  const slice = (z) => {
    let top = 0, half = 0, bottom = 9;
    for (const p of pts) {
      if (Math.abs(p.z - z) > 0.09) continue;
      if (Math.abs(p.x) < 0.16) top = Math.max(top, p.y);
      if (p.y > 0.8) { half = Math.max(half, Math.abs(p.x)); bottom = Math.min(bottom, p.y); }
    }
    return { top, half, bottom };
  };
  // 등을 감싸는 휘어진 판
  const shell = (z0, z1, wrap, lift, mat, zn = 8) => {
    const an = 16, pos = [], idx = [];
    for (let i = 0; i <= zn; i++) {
      const z = z0 + ((z1 - z0) * i) / zn;
      const s = slice(z);
      const cy = s.top - s.half;
      for (let j = 0; j <= an; j++) {
        const th = -wrap + (2 * wrap * j) / an;
        pos.push(Math.sin(th) * (s.half + lift), cy + Math.cos(th) * (s.half + lift), z);
      }
    }
    for (let i = 0; i < zn; i++) for (let j = 0; j < an; j++) {
      const a = i * (an + 1) + j, b = a + an + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  };
  const cloth = new THREE.MeshStandardMaterial({ color, roughness: .82, side: THREE.DoubleSide });
  cloth.onBeforeCompile = sh => {
    sh.vertexShader = 'varying vec3 pad;\n'+sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n pad = position;');
    sh.fragmentShader = 'varying vec3 pad;\n'+sh.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      float seams = sin(54.*(pad.y+pad.z))*sin(54.*(pad.y-pad.z));
      diffuseColor.rgb *= .73+.31*smoothstep(0.,.35,abs(seams));`);
  };
  const trim = new THREE.MeshStandardMaterial({ color: '#f4f1e8', roughness: 0.7, side: THREE.DoubleSide });
  const tack = new THREE.Group();
  tack.add(shell(zc - 0.36, zc + 0.3, 1.25, 0.016, cloth));
  tack.add(shell(zc - 0.385, zc - 0.36, 1.27, 0.018, trim, 1));
  tack.add(shell(zc + 0.3, zc + 0.325, 1.27, 0.018, trim, 1));
  leather.side = THREE.DoubleSide;
  tack.add(shell(zc - 0.26, zc + 0.2, 0.75, 0.04, leather));
  // 안장 아래의 복대는 둥근 배 모양에 맞춰 등판보다 깊게 감쌉니다.
  const girth = new THREE.Mesh(new THREE.CylinderGeometry(1,1,.078,32,1,true),leatherDark);
  girth.rotation.x = Math.PI/2;
  const body = slice(zc+.078);
  girth.scale.set(body.half+.014,1,(body.top-body.bottom)*.5+.016);
  girth.position.set(0,(body.top+body.bottom)*.5,zc+.078);
  tack.add(girth);
  const s0 = slice(zc);
  horse.irons = {};
  for (const [dz, h] of [[0.18, 0.045], [-0.24, 0.052]]) { // 앞·뒤 안장 턱
    const horn = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 10), leather);
    horn.scale.set(1.6, h / 0.11, 0.86);
    horn.position.set(0, slice(zc + dz).top + 0.035, zc + dz);
    tack.add(horn);
  }
  for (const side of [-1, 1]) {
    const iron = new THREE.Mesh(new THREE.TorusGeometry(.065,.009,6,24),steel);
    iron.position.set(side*(s0.half+.111),s0.top-.388,zc+.096);
    iron.scale.set(1.12,1.23,1);
    horse.irons[side > 0 ? 'L' : 'R'] = iron;
    const start = new THREE.Vector3(side*(s0.half+.045),s0.top-.1,zc+.048);
    const end = iron.position.clone().add(new THREE.Vector3(0,.078,0));
    const strap = new THREE.Mesh(new THREE.BoxGeometry(.016,start.distanceTo(end),.042),leatherDark);
    strap.position.copy(start).lerp(end,.5);
    strap.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),end.sub(start).normalize());
    tack.add(strap,iron);
  }
  root.add(tack);
  root.updateMatrixWorld(true);
  const spine = bones.Torso2 || bones.Torso || bones.Back;
  spine.attach(tack);
  const seat = new THREE.Object3D();
  seat.position.set(0, s0.top + 0.05, zc - 0.04);
  root.add(seat);
  root.updateMatrixWorld(true);
  spine.attach(seat);
  horse.saddle = seat;


  // 굴레: 머리 뼈 근처 점으로 주둥이 둘레를 잽니다
  const head = bones.Head;
  const hp = head.getWorldPosition(new THREE.Vector3());
  let tip = hp.clone(), zmax = -9;
  for (const p of pts) if (p.z > zmax && p.y > hp.y - 0.55) { zmax = p.z; tip = p.clone(); }
  const dir = tip.clone().sub(hp).normalize();
  const around = (t) => { // 머리→주둥이 축의 t 지점 단면
    const c = hp.clone().lerp(tip, t);
    let r = 0.07, n = 0;
    const acc = new THREE.Vector3(), near = [];
    for (const p of pts) {
      const d = p.clone().sub(c);
      if (Math.abs(d.dot(dir)) < 0.04 && d.length() < 0.3) { near.push(p); acc.add(p); n++; }
    }
    if (n > 3) { c.copy(acc.multiplyScalar(1 / n)); r = near.reduce((m, p) => Math.max(m, p.distanceTo(c)), 0) * 0.9; }
    return { c, r: Math.min(0.17, Math.max(0.07, r)) };
  };
  const bridle = new THREE.Group();
  const bar = (a, b, r = 0.012, mat = leatherDark) => {
    const d = b.clone().sub(a);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 6), mat);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    bridle.add(m);
  };
  const n1 = around(0.72), n2 = around(0.08);
  for (const q of [n1, n2]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(q.r, 0.014, 6, 24), leatherDark);
    ring.position.copy(q.c);
    ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    bridle.add(ring);
  }
  for (const side of [-1, 1]) {
    const a = n1.c.clone().add(new THREE.Vector3(side * n1.r, 0, 0));
    const b = n2.c.clone().add(new THREE.Vector3(side * n2.r, 0, 0));
    bar(a, b);
    const stud = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.009, 6, 14), steel);
    stud.position.copy(a);
    stud.rotation.y = Math.PI / 2;
    bridle.add(stud);
  }
  root.add(bridle);
  root.updateMatrixWorld(true);
  head.attach(bridle);
  horse.bitL = new THREE.Object3D();
  horse.bitR = new THREE.Object3D();
  horse.bitL.position.copy(n1.c).add(new THREE.Vector3(n1.r + 0.01, -0.02, 0));
  horse.bitR.position.copy(n1.c).add(new THREE.Vector3(-n1.r - 0.01, -0.02, 0));
  root.add(horse.bitL, horse.bitR);
  root.updateMatrixWorld(true);
  head.attach(horse.bitL);
  head.attach(horse.bitR);
  horse.disposeTack = () => {
    for (const group of [tack,bridle]) group.traverse(o => o.geometry?.dispose());
    cloth.dispose();
    trim.dispose();
  };
}
