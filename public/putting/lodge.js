// Timber and fieldstone clubhouse. Merge the repeated joinery into one
// vertex-coloured mesh, keeping reflective glass in a separate draw.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function clubhouseSite(hole) {
  const s = Math.sin(hole.axis);
  const c = Math.cos(hole.axis);
  const x = hole.center.x + 43 * s - 17 * c;
  const z = hole.center.z + 43 * c + 17 * s;
  return { x, z, y: hole.height(x, z), turn: hole.axis - .36 };
}

export function clubhouse(site) {
  const house = new THREE.Group();
  house.position.set(site.x, site.y, site.z);
  house.rotation.y = site.turn;
  const wall = [], glass = [];
  const oak = 0x965635, dark = 0x422e22, lintel = 0xd4b78b, metal = 0x29343c;
  function piece(color, x, y, z, w, h, d, pitch = 0, pane = false) {
    const g = new THREE.BoxGeometry(w, h, d);
    g.rotateX(pitch).translate(x, y, z);
    const paint = new THREE.Color(color);
    // Deep eaves shade the recessed lobby and the lower floor.
    if (z > -5.5 && y < 6) paint.multiplyScalar(y < 3.3 ? .54 : .70);
    const a = new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3);
    for (let i = 0; i < a.count; i++) a.setXYZ(i, paint.r, paint.g, paint.b);
    g.setAttribute('color', a);
    (pane ? glass : wall).push(g);
  }
  piece(0x60554a, 0, -.8, 0, 16, 2.9, 9);
  piece(dark, 0, 3.48, .45, 15.8, 5.7, 7.5);
  for (const level of [0, 2.85]) {
    piece(oak, 0, .67 + level, -.3, 16.8, .25, 10.4);
    piece(lintel, 0, .75 + level, -.3, 16.9, .09, 10.5);
    for (let i = -7; i <= 7; i++) {
      const c = [0x33434a, 0x50656a, 0x344d52, 0x3f4c56][(i + 7) % 4];
      piece(c, i, 2.07 + level, -3.36, .97, 2.49, .15, 0, true);
      piece(oak, i - .5, 2.07 + level, -3.51, .09, 2.58, .24);
    }
    piece(dark, 0, 2.78 + level, -3.53, 15, .09, .18);
    for (let x = -8; x <= 8; x += 2) {
      piece(dark, x, 2.05 + level, -5.1, .25, 2.82, .25);
      piece(lintel, x, 3.23 + level, -5.1, .48, .18, .47);
      piece(0x877768, x, 1.03 + level, -5.1, .42, .58, .42);
    }
    for (const x of [-4.5, 4.5]) {
      for (const y of [1.04, 1.37, 1.62]) piece(dark, x, y + level, -5.23, 7, .064, .064);
      piece(oak, x, 1.73 + level, -5.23, 7, .09, .15);
    }
  }
  // Standing-seam roof, chimney, stone steps and projecting entrance.
  for (const sign of [-1, 1]) {
    piece(metal, 0, 7.23, sign * 3, 18.2, .24, 6.47, sign * .342);
    for (let x = -9; x <= 9; x += .6) {
      piece(0x536161, x, 7.34, sign * 3, .05, .09, 6.47, sign * .342);
    }
    piece(lintel, 0, 6.16, sign * 6.05, 18.25, .18, .22);
  }
  piece(metal, 0, 8.35, 0, 18.36, .18, .3);
  piece(0x928672, 5.62, 6.45, 1, 1.23, 5.4, 1.5);
  piece(metal, 5.62, 9.17, 1, 1.54, .25, 1.72);
  for (let i = 0; i < 10; i++) piece(0x907661, 0, .68 - i * .17, -5.7 - i * .32, 2.98, .24, .4);
  for (const x of [-1.53, 1.53]) {
    piece(oak, x, 2.08, -5.57, .19, 2.62, .19);
    piece(0x7f482f, x, 1.03, -5.57, .45, .55, .45);
  }
  piece(metal, 0, 3.22, -5.42, 3.86, .18, 2.56, -.16);
  for (const batch of [wall, glass]) {
    const geometry = mergeGeometries(batch);
    const material = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: batch === glass ? .14 : .76,
      metalness: batch === glass ? .67 : .03
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    house.add(mesh);
  }
  return house;
}
