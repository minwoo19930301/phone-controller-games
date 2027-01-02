import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';

// Load browser modules with the same Three.js version, without starting a GL context.
const dir = await mkdtemp(join(tmpdir(), 'pcg-rhythm-'));
after(() => rm(dir, { recursive: true, force: true }));
const three = new URL('../node_modules/three/', import.meta.url);
for (const name of ['common/human', 'rhythm/crowd', 'rhythm/venue', 'rhythm/stage']) {
  const src = await readFile(new URL('../public/' + name + '.js', import.meta.url), 'utf8');
  const module = src.replaceAll("'three'", "'" + new URL('build/three.module.js', three) + "'")
    .replaceAll("'three/addons/", "'" + new URL('examples/jsm/', three))
    .replace("'/common/human.js'", "'./human.mjs'")
    .replace("'./crowd.js'", "'./crowd.mjs'").replace("'./venue.js'", "'./venue.mjs'");
  await writeFile(join(dir, name.split('/')[1] + '.mjs'), module);
}
const load = name => import(pathToFileURL(join(dir, name + '.mjs')).href);
const { makeHuman } = await load('human');
const { audiencePose, updateJump, createCrowd } = await load('crowd');
const { aimHead, updateEnvelope } = await load('stage');
const { createVenue } = await load('venue');
const V = (...xyz) => new THREE.Vector3(...xyz);
const world = obj => obj.getWorldPosition(V());

test('fixture pans on the fork and tilts on its bearings, including at cue changes', () => {
  const dt = 1 / 30;
  for (let i = 0; i < 8; i++) {
    const head = { pan: new THREE.Group(), tilt: new THREE.Group() };
    head.pan.add(head.tilt);
    for (let frame = -8; frame < 810; frame++) {
      const t = frame * dt, beat = 2.5 * t;
      const x = head.tilt.rotation.x, y = head.pan.rotation.y;
      aimHead(head, i, t, beat, dt);
      if (frame > -8) {
        assert.ok(Math.abs(head.pan.rotation.y - y) <= 2.401 * dt);
        assert.ok(Math.abs(head.tilt.rotation.x - x) <= 1.451 * dt);
      }
      assert.ok(V(1, 0, 0).applyQuaternion(head.tilt.quaternion).distanceTo(V(1, 0, 0)) < 1e-6);
      const ray = V(0, -1, 0).applyQuaternion(head.tilt.quaternion).applyQuaternion(head.pan.quaternion);
      assert.ok(ray.y < -.75 && ray.z > 0);
    }
  }
});

test('beat lights rise gradually and a run of combo flashes fades to black', () => {
  for (const fps of [30, 60, 120]) {
    const env = { beat: 0, pulse: 0, accent: 0, flash: 0 };
    let peak = 0;
    for (let i = 0; i < fps * 4; i++) {
      if (i < fps) env.accent = .62;
      const prev = env.pulse;
      updateEnvelope(env, 1 / fps, i < fps && i % (fps / 3) === 0 ? 1 : 0);
      assert.ok(Math.abs(env.pulse - prev) < 24 / fps);
      assert.ok(env.flash >= 0 && env.flash < .62);
      peak = Math.max(peak, env.pulse);
    }
    assert.ok(peak > .6 && peak < .86);
    assert.ok(env.pulse < .00001 && env.flash < .00001);
  }
});

test('jump has a gravity-driven flight and a planted interval between takeoffs', () => {
  const p = { c: { amp: 1 }, period: 2 };
  const dt = 1 / 120;
  for (let i = 0; i < 120; i++) assert.equal(updateJump(p, i / 60, dt, 1, false), 0);
  const y = Array.from({ length: 240 }, (_, i) => updateJump(p, 2 + i / 60, dt, 1, true));
  assert.ok(Math.abs(Math.max(...y) - .062) < .001);
  assert.ok(y.filter(v => v === 0).length > 180);
  for (let i = 1; i < y.length - 1; i++) {
    if (y[i - 1] > 0 && y[i] > 0 && y[i + 1] > 0)
      assert.ok(Math.abs((y[i + 1] - 2 * y[i] + y[i - 1]) / dt ** 2 + 9.81) < .001);
  }
});

test('dance wrists switch smoothly, claps land on the beat, and the wand follows its grip', () => {
  for (const height of [1.53, 1.84]) {
    const h = makeHuman({ tier: 'mid', seed: 321, rigOnly: true, build: { height } });
    for (const name of ['dance', 'clap', 'wand']) {
      const p = { c: { hands: name === 'wand', ph: .1 }, clapper: name === 'clap',
        stick: name === 'wand', intensity: 1, playMix: 1 };
      h.pose('dance', 0, { instant: true, samplePose: (P, rig, beat) => audiencePose(P, rig, beat, p) });
      let prev;
      for (let i = 0; i <= 160; i++) {
        if (i) h.update(.025);
        const right = world(h.socket('hand.R'));
        if (prev) assert.ok(prev.distanceTo(right) < .04);
        prev = right;
        if (p.clapper) {
          const gap = world(h.socket('palm.L')).distanceTo(world(h.socket('palm.R')));
          if (i % 40 === 0) assert.ok(gap < .005);
          if (i % 40 === 20) assert.ok(gap > .22);
        }
        if (p.stick) {
          assert.ok(right.distanceTo(V(...h.params.arms.R.grip.pos)) < .001);
          const wrist = world(h.bones.handR);
          const bend = wrist.clone().sub(world(h.bones.foreR)).angleTo(world(h.bones.middle1R).sub(wrist));
          assert.ok(bend < Math.PI / 4);
        }
      }
    }
    h.dispose();
  }
});

// Only geometry, sockets and visibility are tested. Stub canvas drawing calls.
function canvasStub(t) {
  const gradient = () => ({ addColorStop() {} });
  const ctx = new Proxy({
    createRadialGradient: gradient, createLinearGradient: gradient,
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  }, { get: (obj, name) => obj[name] ?? (() => {}) });
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  t.after(() => { delete globalThis.document; });
}

test('the deck meets the last tread, uprights meet their footplates and both wings have a backdrop', t => {
  canvasStub(t);
  const scene = new THREE.Scene();
  createVenue(scene, { heads: [], trussY: 10.4, trussZ: -1.5 });
  scene.updateMatrixWorld(true);
  const shell = scene.getObjectByName('venue-painted');
  for (const z of [-2.53, -2.61, -2.695, -2.72]) {
    const [hit] = new THREE.Raycaster(V(0, 2, z), V(0, -1, 0)).intersectObject(shell);
    assert.ok(hit && Math.abs(hit.point.y - .6) < .012);
  }
  for (const x of [-19, 19]) {
    const [hit] = new THREE.Raycaster(V(x, 4, 0), V(0, 0, -1)).intersectObject(shell);
    assert.ok(hit && hit.point.z < -10 && hit.point.z > -11);
  }
  const truss = scene.getObjectByName('truss');
  const m = new THREE.Matrix4();
  let legs = 0;
  for (let i = 0; i < truss.count; i++) {
    truss.getMatrixAt(i, m);
    const bottom = V(0, -.5, 0).applyMatrix4(m), top = V(0, .5, 0).applyMatrix4(m);
    if (top.y - bottom.y < 10) continue;
    assert.ok(Math.abs(bottom.y - .03) < .001);
    legs++;
  }
  assert.equal(legs, 8);
});

test('off-camera audience poses resume immediately even when rendering at half rate', t => {
  canvasStub(t);
  const camera = new THREE.PerspectiveCamera(42, 16 / 9, .1, 200);
  camera.position.set(0, 3.42, 18.4);
  camera.lookAt(0, 4.11, -2);
  const spots = [0, 12].map(x => ({ x, z: 10.6, s: 1, ph: .1, hands: true, amp: 1 }));
  const crowd = createCrowd(new THREE.Scene(), spots, { camera });
  const update = beatPos => crowd.update(.016, { beatPos, energy: .7, moodK: 1, play: true, palette: [new THREE.Color()] });
  crowd.halfRate = true;
  update(0);
  assert.ok(crowd.people[0].h.root.visible && !crowd.people[1].h.root.visible);
  camera.lookAt(12, 1.5, 10.6);
  update(.05);
  assert.ok(crowd.people[1].h.root.visible && crowd.people[1].lastT !== null);
  for (const person of crowd.people) person.h.dispose();
});
