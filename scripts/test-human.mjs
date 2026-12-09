// 공통 사람 키트(public/common/human.js) 검사: API 모양, 단계별 삼각형 예산, seed 결정성, 버리기, IK, 관중.
// 브라우저용 ES 모듈이라 임시 폴더에 복사하면서 'three' 를 node_modules 의 three.module.js 경로로 바꿔 읽습니다(캔버스 없이 돕니다).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const threeUrl = pathToFileURL(path.join(repo, 'node_modules/three/build/three.module.js')).href;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pcg-human-'));
fs.writeFileSync(path.join(tmp, 'package.json'), '{"type":"module"}');
const src = fs.readFileSync(path.join(repo, 'public/common/human.js'), 'utf8').replaceAll("from 'three'", `from '${threeUrl}'`);
fs.writeFileSync(path.join(tmp, 'human.js'), src);
const THREE = await import(threeUrl);
const H = await import(pathToFileURL(path.join(tmp, 'human.js')).href);

const TOPS = ['tshirt', 'polo', 'shirt', 'dressshirt', 'jacket', 'hoodie', 'jersey', 'tank', 'tracksuit'];
const BOTTOMS = ['trousers', 'shorts', 'skirt', 'tracksuit'];
const HAIR = ['short', 'long', 'ponytail', 'bun', 'curly', 'bald'];
const finiteQ = (q) => [q.x, q.y, q.z, q.w].every(Number.isFinite);

test('API 모양: 뼈 56개, 소켓, 움직임·손 모양 전부 풀림', () => {
  const h = H.makeHuman({ tier: 'mid', seed: 1 });
  for (const k of ['root', 'skeleton', 'bones', 'pose', 'setBone', 'ik', 'lookAt', 'hand', 'socket', 'update', 'dispose']) assert.ok(k in h, k);
  assert.equal(h.skeleton.bones.length, H.BONE_NAMES.length);
  assert.equal(H.BONE_NAMES.length, 56);
  assert.ok(h.skin.isSkinnedMesh);
  for (const s of ['hand.L', 'hand.R', 'palm.L', 'palm.R', 'head', 'back', 'hip', 'hip.L', 'hip.R']) assert.ok(h.socket(s) && h.socket(s).isObject3D, s);
  assert.equal(h.socket('nope'), null);
  for (const m of H.MOTIONS) {
    h.pose(m, 0.7, m === 'sit' ? { seat: 'kart' } : {});
    h.update(1 / 30);
    for (const n of H.BONE_NAMES) assert.ok(finiteQ(h.bones[n].quaternion), m + ' ' + n);
    assert.ok(Number.isFinite(h.bones.hips.position.y), m);
  }
  for (const s of H.HAND_SHAPES) h.hand('R', s);
  h.hand('R', null);
  h.dispose();
});

test('단계별 삼각형 예산: hero 3만~7만, mid 3천~6천(옷·머리 모든 조합), far 1000 미만', () => {
  const hero = H.makeHuman({ tier: 'hero', seed: 2, outfit: { top: 'polo', headwear: 'cap', gloves: 'L' } });
  const mh = hero.measure();
  assert.ok(mh.triangles > 30000 && mh.triangles < 70000, 'hero ' + mh.triangles);
  hero.dispose();
  let lo = Infinity;
  let hi = 0;
  for (const top of TOPS) {
    for (const bottom of BOTTOMS) {
      const h = H.makeHuman({ tier: 'mid', seed: 3, outfit: { top, bottom, headwear: top === 'jersey' ? 'cap' : top === 'jacket' ? 'helmet' : null, apron: top === 'polo' }, hair: { style: HAIR[(top.length + bottom.length) % HAIR.length] } });
      const m = h.measure();
      lo = Math.min(lo, m.triangles);
      hi = Math.max(hi, m.triangles);
      assert.ok(m.materials <= 3, top + ' materials ' + m.materials);
      h.dispose();
    }
  }
  assert.ok(lo >= 3000 && hi <= 6000, `mid ${lo}..${hi}`);
  for (const [age, style, headwear, apron] of [['adult', 'short', null], ['teen', 'long', 'cap'], ['child', 'ponytail', null], ['adult', 'long', 'helmet'], ['adult', 'long', 'cap', true]]) {
    const f = H.makeHuman({ tier: 'far', seed: 4, build: { age }, hair: { style }, outfit: { headwear, top: apron ? 'polo' : 'hoodie', apron: !!apron } });
    const m = f.measure();
    assert.ok(m.triangles < 1000, 'far ' + m.triangles);
    assert.equal(m.materials, 1);
    f.dispose();
  }
});

test('seed 결정성: 사이에 다른 사람을 만들어도 같은 seed 는 같은 몸', () => {
  const a = H.makeHuman({ tier: 'mid', seed: 42 });
  const pa = Array.from(a.skin.geometry.attributes.position.array);
  const ca = Array.from(a.skin.geometry.attributes.color.array);
  H.makeHuman({ tier: 'hero', seed: 7, outfit: { top: 'hoodie' } }).dispose();
  const b = H.makeHuman({ tier: 'mid', seed: 42 });
  assert.deepEqual(Array.from(b.skin.geometry.attributes.position.array), pa);
  assert.deepEqual(Array.from(b.skin.geometry.attributes.color.array), ca);
  assert.deepEqual(H.resolveHuman({ seed: 42 }), H.resolveHuman({ seed: 42 }));
  const c = H.makeHuman({ tier: 'mid', seed: 43 });
  assert.notDeepEqual(Array.from(c.skin.geometry.attributes.color.array), ca);
  for (const h of [a, b, c]) h.dispose();
});

test('키와 나이: 어른·청소년·어린이 키가 build.height 를 따르고 발바닥이 바닥', () => {
  for (const [age, hgt] of [['adult', 1.8], ['teen', 1.6], ['child', 1.22]]) {
    const h = H.makeHuman({ tier: 'mid', seed: 5, build: { age, height: hgt }, hair: { style: 'bald' }, outfit: { headwear: null } });
    h.skeleton.pose();
    const box = new THREE.Box3().setFromBufferAttribute(h.skin.geometry.attributes.position);
    assert.ok(Math.abs(box.max.y - hgt) / hgt < 0.06, `${age} top ${box.max.y.toFixed(3)} vs ${hgt}`);
    assert.ok(Math.abs(box.min.y) < 0.01, `${age} sole ${box.min.y.toFixed(4)}`);
    h.dispose();
  }
});

test('IK: 손 소켓이 목표점(월드)에 1cm 안으로 붙고, 풀면 움직임으로 돌아감', () => {
  const h = H.makeHuman({ tier: 'mid', seed: 6 });
  h.root.position.set(2, 0, -1);
  h.root.rotation.y = 0.7;
  h.root.updateMatrixWorld(true);
  const target = h.root.localToWorld(new THREE.Vector3(-0.15, 1.15, 0.38));
  h.ik('armR', target);
  h.root.updateMatrixWorld(true);
  const p = h.socket('hand.R').getWorldPosition(new THREE.Vector3());
  assert.ok(p.distanceTo(target) < 0.01, 'dist ' + p.distanceTo(target).toFixed(4));
  // Object3D 목표: 위치와 방향까지
  const marker = new THREE.Object3D();
  marker.position.copy(h.root.localToWorld(new THREE.Vector3(0.2, 1.0, 0.35)));
  marker.quaternion.setFromEuler(new THREE.Euler(0.3, 0.2, 0.1));
  marker.updateMatrixWorld(true);
  h.ik('armL', marker);
  h.root.updateMatrixWorld(true);
  const s = h.socket('hand.L');
  assert.ok(s.getWorldPosition(new THREE.Vector3()).distanceTo(marker.position) < 0.01);
  const q = s.getWorldQuaternion(new THREE.Quaternion());
  assert.ok(Math.abs(q.dot(marker.quaternion)) > 0.995, 'orient');
  h.ik('armR', null);
  h.ik('armL', null);
  h.dispose();
});

test('버리기: 공유 재질은 마지막 사람이 버릴 때만 dispose', () => {
  const a = H.makeHuman({ tier: 'mid', seed: 8, outfit: { top: 'tshirt', bottom: 'trousers' } });
  const b = H.makeHuman({ tier: 'mid', seed: 9, outfit: { top: 'polo', bottom: 'shorts' } });
  const mats = Array.isArray(a.skin.material) ? a.skin.material : [a.skin.material];
  assert.ok(mats.every((m, i) => m === (Array.isArray(b.skin.material) ? b.skin.material[i] : b.skin.material)), '같은 단계는 재질 공유');
  let disposed = 0;
  for (const m of mats) m.addEventListener('dispose', () => disposed++);
  let geoGone = false;
  a.skin.geometry.addEventListener('dispose', () => (geoGone = true));
  a.dispose();
  assert.ok(geoGone);
  assert.equal(disposed, 0);
  assert.equal(a.root.parent, null);
  b.dispose();
  assert.equal(disposed, mats.length);
  H.disposeShared();
  assert.equal(H.sharedStats().materials.length, 0);
});

test('관중: 400명, 사람당 900 삼각형 미만, 인스턴스 색 속성', () => {
  const positions = Array.from({ length: 400 }, (_, i) => ({ x: (i % 40) * 0.6, y: Math.floor(i / 40) * 0.4, z: -Math.floor(i / 40) * 0.8 }));
  const c = H.makeCrowd({ count: 400, positions, seed: 3, colours: ['#ff0000', '#0000ff'] });
  assert.equal(c.meshes.reduce((s, m) => s + m.count, 0), 400);
  assert.ok(c.triangles / 400 < 900, 'per person ' + c.triangles / 400);
  for (const m of c.meshes) for (const a of ['zone', 'aTop', 'aSkin', 'aPhase']) assert.ok(m.geometry.attributes[a], a);
  const c2 = H.makeCrowd({ count: 400, positions, seed: 3, colours: ['#ff0000', '#0000ff'] });
  assert.deepEqual(Array.from(c2.meshes[0].geometry.attributes.aTop.array), Array.from(c.meshes[0].geometry.attributes.aTop.array));
  c.update(0.5);
  c.dispose();
  c2.dispose();
});

test('줄다리기(pull): 두 손이 +Z 수평 줄 하나 위(1.5cm), 간격 18~30cm, 줄이 몸을 뚫지 않음', () => {
  const v = () => new THREE.Vector3();
  const A = v(), B = v(), C = v(), hit = v();
  for (const build of [{}, { age: 'teen' }, { age: 'child' }, { bodyType: 'heavy' }]) {
    const h = H.makeHuman({ tier: 'mid', seed: 11, build });
    const g = h.skin.geometry;
    const si = g.attributes.skinIndex;
    const sw = g.attributes.skinWeight;
    const handBone = new Set(h.skeleton.bones.map((b, i) => (/^(hand|thumb|index|middle|ring|pinky)/.test(b.name) ? i : -1)).filter((i) => i >= 0));
    const isHand = (i) => [0, 1, 2, 3].some((k) => sw.getComponent(i, k) > 0.01 && handBone.has(si.getComponent(i, k)));
    for (const t of [0, 0.31, 0.62, 0.94]) {
      h.pose('pull', t, { instant: true });
      h.root.updateMatrixWorld(true);
      h.skeleton.update();
      const L = h.socket('hand.L').getWorldPosition(v());
      const R = h.socket('hand.R').getWorldPosition(v());
      const tag = JSON.stringify(build) + ' t' + t;
      assert.ok(Math.abs(L.y - R.y) < 0.015 && Math.abs(L.x - R.x) < 0.015, `${tag} 한 줄 위 아님 dx ${(L.x - R.x).toFixed(3)} dy ${(L.y - R.y).toFixed(3)}`);
      const gap = L.z - R.z;
      assert.ok(gap > 0.18 * (build.age === 'child' ? 0.7 : 1) && gap < 0.3, `${tag} 간격 ${gap.toFixed(3)}`);
      const rope = h.params.rope;
      assert.ok(Math.abs(L.y - rope.y) < 0.015 && Math.abs(L.x - rope.x) < 0.015, `${tag} 앞손이 줄에서 떨어짐`);
      // 줄(뒤 손 80cm 뒤 ~ 앞 손 60cm 앞)이 손 말고 다른 삼각형을 뚫지 않음
      const pos = g.attributes.position;
      const P = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) h.skin.applyBoneTransform(i, v().fromBufferAttribute(pos, i)).toArray(P, i * 3);
      const a = v().set(rope.x, rope.y, R.z - 0.8);
      const ray = new THREE.Ray(a, v().set(0, 0, 1));
      const len = L.z + 0.6 - a.z;
      const idx = g.index.array;
      let n = 0;
      for (let k = 0; k < idx.length; k += 3) {
        if (isHand(idx[k]) || isHand(idx[k + 1]) || isHand(idx[k + 2])) continue;
        A.fromArray(P, idx[k] * 3); B.fromArray(P, idx[k + 1] * 3); C.fromArray(P, idx[k + 2] * 3);
        if (ray.intersectTriangle(A, B, C, false, hit) && hit.z - a.z <= len) n++;
      }
      assert.equal(n, 0, `${tag} 줄이 몸을 뚫음 ${n}`);
    }
    // ropeY·ropeX 를 주면 그 줄을 잡음
    const k = h.spec.S.k;
    h.pose('pull', 0.4, { instant: true, ropeY: 1.0 * k, ropeX: -0.18 * k });
    h.root.updateMatrixWorld(true);
    const L2 = h.socket('hand.L').getWorldPosition(v());
    assert.ok(Math.abs(L2.y - 1.0 * k) < 0.015 && Math.abs(L2.x + 0.18 * k) < 0.015, 'ropeY/ropeX ' + L2.toArray().map((x) => x.toFixed(3)));
    h.dispose();
  }
});
