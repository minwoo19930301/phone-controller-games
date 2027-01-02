// One pair of gloves follows the receiver through every weapon change.
// The dominant palm wraps the angled rear grip. The support hand curls up
// from below the front rail, with the left thumb running along its side.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function weave() {
  const n = 64, pixels = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const warp = ((x >> 2) + (y >> 2)) % 2;
    const v = 169 + [0, 38, 53, 20][(warp ? x : y) % 4] + 19 * Math.random();
    const i = (y * n + x) * 4;
    pixels[i] = pixels[i + 1] = pixels[i + 2] = v;
    pixels[i + 3] = 255;
  }
  const map = new THREE.DataTexture(pixels, n, n);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

export function makeGrip(paint, rubber) {
  const clothMap = weave();
  const cloth = new THREE.MeshStandardMaterial({
    color: 0x26303c, map: clothMap, bumpMap: clothMap, bumpScale: 0.0012, roughness: 0.85
  });
  const trim = new THREE.MeshStandardMaterial({ color: 0x42505e, metalness: 0.14, roughness: 0.58 });
  const parts = new Map(), forearms = [];
  const up = new THREE.Vector3(0, 1, 0);
  function add(mat, geometry) {
    if (!parts.has(mat)) parts.set(mat, []);
    parts.get(mat).push(geometry.index ? geometry.toNonIndexed() : geometry);
  }
  function pad(mat, x, y, z, w, h, depth, rx = 0, ry = 0, rz = 0) {
    add(mat, new RoundedBoxGeometry(w, h, depth, 1, Math.min(w, h, depth) * 0.38)
      .rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z));
  }
  function span(mat, p, q, start, end = start) {
    const a = new THREE.Vector3(...p), b = new THREE.Vector3(...q);
    const axis = b.clone().sub(a), mid = a.lerp(b, 0.5);
    const cylinder = new THREE.CylinderGeometry(end, start, axis.length(), 16);
    cylinder.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, axis.normalize()));
    add(mat, cylinder.translate(mid.x, mid.y, mid.z));
  }
  function joint(mat, x, y, z, r) {
    add(mat, new THREE.SphereGeometry(r, 10, 6).translate(x, y, z));
  }
  function finger(path, radius) {
    const curve = new THREE.CatmullRomCurve3(path.map(p => new THREE.Vector3(...p)));
    add(cloth, new THREE.TubeGeometry(curve, 10, radius, 10));
    joint(cloth, ...path[0], radius);
    joint(cloth, ...path[path.length - 1], radius);
  }
  function sleeve(p, q) {
    const at = t => p.map((v, i) => v + t * (q[i] - v));
    span(cloth, p, at(0.36), 0.089, 0.119);
    span(rubber, at(0.13), at(0.37), 0.112, 0.129);
    for (const t of [0.16, 0.30, 0.36]) {
      span(t === 0.30 ? paint : trim, at(t), at(t + 0.016), 0.104 + t * 0.08);
    }
    span(cloth, at(0.18), at(0.28), 0.122, 0.128);
    joint(cloth, ...at(0.395), 0.132);
    const sleeve = new THREE.Mesh(armShape, cloth);
    sleeve.position.set(...at(0.29));
    forearms.push(sleeve);
  }

  // The cuff follows the wrist. The other end of the sleeve stays below
  // the camera as the player tilts the blaster sideways to reload.
  const profile = [
    [0.116, 0], [0.119, 0.08], [0.14, 0.11], [0.14, 0.135], [0.13, 0.15],
    [0.139, 0.19], [0.132, 0.21], [0.15, 0.28], [0.146, 0.3], [0.154, 0.32],
    [0.159, 0.39], [0.15, 0.42], [0.16, 0.46], [0.192, 0.8], [0.196, 1]
  ];
  const armShape = new THREE.LatheGeometry(profile.map(([r, t]) => new THREE.Vector2(r, t)), 20);
  const colors = new Float32Array(armShape.attributes.position.count * 3);
  for (let i = 0; i < colors.length / 3; i++) {
    const row = i % profile.length;
    const k = row === 4 || row === 6 ? 0.35 : row === 2 || row === 3 ? 1.42 : 0.83;
    colors.fill(k, i * 3, i * 3 + 3);
  }
  armShape.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  // Right wrist and palm, rear strap and reinforced thumb saddle.
  sleeve([0.09, -0.225, 0.31], [0.46, -0.46, 0.7]);
  pad(cloth, 0.061, -0.183, 0.278, 0.214, 0.232, 0.202, -0.31, 0.28, 0.13);
  pad(rubber, 0.093, -0.192, 0.36, 0.16, 0.146, 0.058, -0.23, 0.16, 0.07);
  for (let i = 0; i < 3; i++) {
    pad(trim, 0.054 + i * 0.041, -0.182, 0.392 - i * 0.006, 0.029, 0.077, 0.016, -0.23, 0.16, 0.08);
  }
  finger([[0.031, -0.123, 0.313], [-0.043, -0.102, 0.292], [-0.079, -0.084, 0.226], [-0.088, -0.063, 0.151]], 0.045);
  pad(rubber, 0.063, -0.142, 0.38, 0.136, 0.046, 0.024, -0.3, 0.17, -0.11);
  pad(trim, 0.061, -0.138, 0.393, 0.095, 0.006, 0.003, -0.3, 0.17, -0.11);
  for (let i = 0; i < 4; i++) {
    const y = -0.099 - i * 0.052, z = 0.146 + i * 0.016;
    finger([[0.124, y, z + 0.087], [0.113, y, z], [0.07, y, z - 0.043], [-0.045, y, z - 0.045]], 0.03);
    pad(rubber, 0.138, y, z + 0.039, 0.025, 0.046, 0.063, -0.1, -0.14);
  }

  // Left hand: palm beneath barrel, four curled fingers on the far side.
  sleeve([-0.159, -0.147, -0.114], [-0.46, -0.46, 0.328]);
  pad(cloth, -0.074, -0.129, -0.17, 0.251, 0.166, 0.244, -0.18, -0.14, 0.12);
  pad(cloth, -0.144, -0.116, -0.133, 0.152, 0.197, 0.24, 0.13, -0.12, -0.15);
  pad(rubber, -0.174, -0.081, -0.098, 0.104, 0.072, 0.172, 0.34, -0.28, -0.27);
  finger([[-0.128, -0.085, -0.061], [-0.145, -0.025, -0.132], [-0.128, 0.007, -0.195], [-0.112, 0.022, -0.266]], 0.045);
  pad(rubber, -0.148, 0.009, -0.156, 0.085, 0.033, 0.115, 0.48, -0.2, -0.17);
  for (let i = 0; i < 3; i++) {
    pad(trim, -0.151 + i * 0.004, 0.021 + i * 0.009, -0.14 - i * 0.017, 0.061, 0.009, 0.006, 0.48, -0.18, -0.17);
  }
  pad(rubber, -0.123, 0.05, -0.244, 0.072, 0.031, 0.09, 0.18, -0.18);
  // Protective sport cuff clasp and two rows of reinforcement stitching.
  pad(rubber, -0.23, -0.119, 0.018, 0.134, 0.046, 0.097, 0.61, -0.6, -0.12);
  pad(trim, -0.23, -0.098, 0.035, 0.098, 0.037, 0.063, 0.61, -0.6, -0.12);
  pad(paint, -0.234, -0.084, 0.047, 0.068, 0.009, 0.014, 0.61, -0.6, -0.12);
  for (let i = 0; i < 7; i++) {
    pad(trim, -0.157 - i * 0.009, -0.061 - i * 0.006, -0.064 + i * 0.012, 0.004, 0.004, 0.01, 0.34, -0.48, 0);
  }
  for (let i = 0; i < 4; i++) {
    const z = -0.257 + i * 0.052;
    finger([[-0.013, -0.149, z], [0.095, -0.127, z], [0.127, -0.065, z], [0.123, -0.005 - 0.008 * i, z]], 0.03);
    pad(rubber, 0.129, -0.057, z, 0.054, 0.065, 0.043, 0, 0, -0.08);
  }

  const grip = new THREE.Group();
  for (const [material, geometries] of parts) {
    const merged = mergeGeometries(geometries);
    if (material === cloth) {
      // Bake the contact shadow under the receiver and between the palms.
      const p = merged.getAttribute('position'), tint = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) {
        const edge = Math.abs(p.getX(i)) + Math.max(0, p.getZ(i) - 0.27);
        const k = 0.36 + 0.64 * THREE.MathUtils.smoothstep(edge, 0.04, 0.22);
        tint.fill(k, i * 3, i * 3 + 3);
      }
      merged.setAttribute('color', new THREE.BufferAttribute(tint, 3));
      material.vertexColors = true;
    }
    grip.add(new THREE.Mesh(merged, material));
  }
  grip.add(...forearms);
  const axis = new THREE.Vector3(), inverse = new THREE.Matrix4();
  function follow() {
    grip.updateWorldMatrix(true, false);
    inverse.copy(grip.matrixWorld).invert();
    for (const mesh of forearms) {
      const side = Math.sign(mesh.position.x);
      axis.set(side * 0.4, -0.71, -0.58).applyMatrix4(inverse).sub(mesh.position);
      mesh.scale.y = axis.length();
      mesh.quaternion.setFromUnitVectors(up, axis.normalize());
    }
  }
  return { mesh: grip, follow };
}
