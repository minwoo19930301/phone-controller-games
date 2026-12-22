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
function coatMaterial(color, dark, { dapple = 0, rough = 0.52, hair = false, legs = true, scale = 1 } = {}) {
  const m = new THREE.MeshPhysicalMaterial({ color, roughness: rough, sheen: hair ? 0.2 : 0.55, sheenRoughness: 0.45, sheenColor: new THREE.Color(color).lerp(new THREE.Color('#fff0dc'), 0.35), clearcoat: hair ? 0 : 0.08, clearcoatRoughness: 0.5 });
  const uDark = { value: new THREE.Color(dark) };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uDark = uDark;
    sh.uniforms.uDapple = { value: dapple };
    sh.uniforms.uScale = { value: scale };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj; uniform float uScale;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position * uScale;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vObj; uniform vec3 uDark; uniform float uDapple;
float hh(vec3 p){ return fract(sin(dot(p, vec3(127.1,311.7,74.7))) * 43758.5453); }
float vn(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(hh(i),hh(i+vec3(1,0,0)),f.x), mix(hh(i+vec3(0,1,0)),hh(i+vec3(1,1,0)),f.x), f.y),
             mix(mix(hh(i+vec3(0,0,1)),hh(i+vec3(1,0,1)),f.x), mix(hh(i+vec3(0,1,1)),hh(i+vec3(1,1,1)),f.x), f.y), f.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  float blotch = vn(vObj * 3.1) * 0.65 + vn(vObj * 8.0) * 0.35;
  diffuseColor.rgb *= 0.82 + 0.36 * blotch;
  ${hair ? 'diffuseColor.rgb *= 0.62 + 0.76 * vn(vec3(vObj.x * 70.0, vObj.y * 9.0, vObj.z * 22.0));'
    : 'diffuseColor.rgb *= 0.9 + 0.2 * vn(vec3(vObj.x * 55.0, vObj.y * 55.0, vObj.z * 14.0));'}
  ${legs ? 'diffuseColor.rgb = mix(uDark, diffuseColor.rgb, smoothstep(0.28, 0.72, vObj.y + 0.12 * blotch));' : ''}
  float dp = smoothstep(0.56, 0.74, vn(vObj * 11.0)) * uDapple * smoothstep(0.7, 1.1, vObj.y);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.86, 0.84), dp * 0.7);`);
  };
  m.customProgramCacheKey = () => `horsecoat-${hair ? 1 : 0}-${legs ? 1 : 0}`;
  return m;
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
  // 털 무늬 좌표를 m 단위로 맞추는 배율(지오메트리 좌표 → 화면 높이)
  let gy = 0, gn = 0;
  for (const m of skinned) { m.geometry.computeBoundingBox(); const bb = m.geometry.boundingBox; gy = Math.max(gy, bb.max.y); gn = Math.min(gn, bb.min.y); }
  const geomScale = HORSE_HEIGHT / Math.max(1e-6, gy - gn);
  const info = { k, minY: box.min.y, box: box.clone() };

  function make(coatIndex, saddleColor) {
    const c = COATS[coatIndex % COATS.length];
    const obj = cloneSkinned(root);
    const s = geomScale;
    const mats = {
      Main: coatMaterial(c.main, c.dark, { dapple: c.dapple, scale: s }),
      Main_Light: coatMaterial(c.light, c.dark, { dapple: c.dapple, scale: s }),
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

    const horse = { root: holder, bones, mixer, act, coat: c, saddle: null, bit: new THREE.Object3D(), jumpT: -1, gait: 'idle', phase: 0, meshes };
    addTack(horse, saddleColor);

    horse.update = (dt, speed, jumping) => {
      const w = { Idle: 0, Walk: 0, Gallop: 0, Gallop_Jump: 0, Idle_2: 0 };
      let gallop = 0, walk = 0;
      if (speed > 0.25) {
        gallop = THREE.MathUtils.smoothstep(speed, 3.6, 5.0);
        walk = 1 - gallop;
        w.Walk = walk; w.Gallop = gallop;
      } else w.Idle = 1;
      // 걷기 → (빠른 걸음) → 달리기. 속보 클립은 없어서 걷기를 빠르게 돌립니다
      act.Walk.timeScale = THREE.MathUtils.clamp(speed / 1.6, 0.7, 2.3);
      act.Gallop.timeScale = THREE.MathUtils.clamp(0.55 + speed / 11, 0.75, 1.45);
      if (jumping >= 0) {
        for (const n in w) w[n] = 0;
        w.Gallop_Jump = 1;
        const d = clips.Gallop_Jump.duration;
        act.Gallop_Jump.enabled = true;
        act.Gallop_Jump.paused = true;
        act.Gallop_Jump.time = Math.min(d - 1e-3, (jumping / 0.85) * d);
      }
      for (const n in w) {
        const cur = act[n].getEffectiveWeight();
        act[n].setEffectiveWeight(cur + (w[n] - cur) * Math.min(1, dt * (jumping >= 0 ? 14 : 7)));
      }
      mixer.update(dt);
      const main = gallop > 0.5 ? act.Gallop : act.Walk;
      horse.gait = speed <= 0.25 ? 'idle' : gallop > 0.5 ? 'gallop' : speed > 2.6 ? 'trot' : 'walk';
      horse.phase = main.time / main.getClip().duration;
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
    return { top, half };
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
    return mesh;
  };
  const cloth = new THREE.MeshStandardMaterial({ color, roughness: 0.75, side: THREE.DoubleSide });
  const trim = new THREE.MeshStandardMaterial({ color: '#f4f1e8', roughness: 0.7, side: THREE.DoubleSide });
  const tack = new THREE.Group();
  tack.add(shell(zc - 0.36, zc + 0.3, 1.25, 0.016, cloth));
  tack.add(shell(zc - 0.385, zc - 0.36, 1.27, 0.018, trim, 1));
  tack.add(shell(zc + 0.3, zc + 0.325, 1.27, 0.018, trim, 1));
  leather.side = THREE.DoubleSide;
  tack.add(shell(zc - 0.26, zc + 0.2, 0.75, 0.04, leather));
  const girth = shell(zc + 0.08, zc + 0.15, Math.PI, 0.012, leatherDark, 2);
  tack.add(girth);
  const s0 = slice(zc);
  for (const [dz, h] of [[0.18, 0.07], [-0.24, 0.09]]) { // 앞·뒤 안장 턱
    const horn = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 10), leather);
    horn.scale.set(1.15, h / 0.11, 0.55);
    horn.position.set(0, slice(zc + dz).top + 0.035, zc + dz);
    tack.add(horn);
  }
  for (const side of [-1, 1]) {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.42, 0.05), leatherDark);
    strap.position.set(side * (s0.half + 0.05), s0.top - s0.half - 0.14, zc + 0.02);
    const iron = new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.012, 8, 20), steel);
    iron.position.set(side * (s0.half + 0.06), s0.top - s0.half - 0.4, zc + 0.02);
    iron.rotation.y = Math.PI / 2;
    tack.add(strap, iron);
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
  horse.stirrup = { x: s0.half + 0.07, drop: s0.half + 0.46 };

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
}
