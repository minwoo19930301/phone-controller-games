// 경기장 전용 재질과 정적 구조물. 단위는 m. 공과 선수의 충돌에는 관여하지 않는다.
import * as THREE from 'three';
import { materialKind, venueMaterial } from './venue-tex/materials.js';

export function seeded(seed) {
  let state = seed >>> 0;
  return () => ((state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296);
}

// 같은 형상의 부재는 한 번만 그린다. 색 차이는 인스턴스 속성으로 보낸다.
export class Structure {
  constructor() {
    this.parts = new Map();
    this.part = new THREE.Object3D();
  }

  add(kind, color, x, y, z, w, h, d, yaw = 0, pitch = 0, roll = 0) {
    const p = this.part;
    p.position.set(x, y, z);
    p.rotation.set(pitch, yaw, roll, 'YXZ');
    p.scale.set(w, h, d);
    p.updateMatrix();
    if (!this.parts.has(kind)) this.parts.set(kind, []);
    this.parts.get(kind).push([p.matrix.clone(), new THREE.Color(color)]);
  }

  box(...args) { this.add('panel', ...args); }
  beam(...args) { this.add('metal', ...args); }
  lamp(...args) { this.add('light', ...args); }
  pole(color, x, y, z, radius, h, pitch = 0, roll = 0) {
    this.add('round', color, x, y, z, radius, h, radius, 0, pitch, roll);
  }

  build(scene, name, castShadow = false) {
    const root = new THREE.Group();
    root.name = name;
    for (const [kind, parts] of this.parts) {
      // 색과 크기로 재질을 나눠 같은 재질끼리 한 번에 그린다.
      const groups = new Map();
      for (const part of parts) {
        const finish = kind === 'light' ? 'light' : materialKind(kind, part[1], new THREE.Vector3().setFromMatrixScale(part[0]).toArray().reduce((a, b) => Math.max(a, b)));
        if (!groups.has(finish)) groups.set(finish, []);
        groups.get(finish).push(part);
      }
      const geo = kind === 'round' ? new THREE.CylinderGeometry(1, 1, 1, 12) : new THREE.BoxGeometry();
      for (const [finish, list] of groups) {
        const mat = finish === 'light' ? new THREE.MeshBasicMaterial({ toneMapped: false })
          : venueMaterial(finish, kind === 'round');
        const mesh = new THREE.InstancedMesh(geo, mat, list.length);
        list.forEach(([matrix, color], i) => { mesh.setMatrixAt(i, matrix); mesh.setColorAt(i, color); });
        mesh.receiveShadow = kind !== 'light';
        mesh.castShadow = castShadow && kind !== 'light';
        mesh.computeBoundingSphere();
        root.add(mesh);
      }
    }
    scene.add(root);
    return root;
  }
}

// 불규칙한 지면의 입자. 주기적으로 연결된 서로 다른 세 크기의 노이즈를 한 장에 담는다.
let grain;
function surfaceGrain() {
  if (grain) return grain;
  const rand = seeded(422), n = 256, data = new Uint8Array(n * n * 4);
  const smooth = t => t * t * (3 - 2 * t);
  for (let i = 0; i < n * n; ++i) {
    data[4 * i] = rand() * 256;
    data[4 * i + 3] = 255;
  }
  for (const [channel, cells] of [[1, 32], [2, 8]]) {
    const values = Float32Array.from({ length: cells * cells }, () => rand());
    const sample = (x, y) => values[(x % cells) + (y % cells) * cells];
    for (let y = 0; y < n; ++y) {
      const v = cells * y / n, j = Math.floor(v), fy = smooth(v - j);
      for (let x = 0; x < n; ++x) {
        const u = cells * x / n, i = Math.floor(u), fx = smooth(u - i);
        const a = (1 - fx) * sample(i, j) + fx * sample(i + 1, j);
        const b = (1 - fx) * sample(i, j + 1) + fx * sample(i + 1, j + 1);
        data[4 * (x + y * n) + channel] = 255 * (a + (b - a) * fy);
      }
    }
  }
  grain = new THREE.DataTexture(data, n, n);
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  grain.magFilter = THREE.LinearFilter;
  grain.minFilter = THREE.LinearMipmapLinearFilter;
  grain.generateMipmaps = true;
  grain.anisotropy = 4;
  grain.needsUpdate = true;
  return grain;
}

// 기존 코트 선과 로고, 원래의 onBeforeCompile 재질을 유지하면서 마모와 조명 편차를 월드 좌표로 적용한다.
export function surface(material, finish) {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = function (program, renderer) {
    before.call(this, program, renderer);
    program.uniforms.uVenueGrain = { value: surfaceGrain() };
    program.vertexShader = 'varying vec3 vVenueWorld;\n' + program.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n vVenueWorld = (modelMatrix * vec4(position, 1.)).xyz;'
    );
    program.fragmentShader = 'varying vec3 vVenueWorld; uniform sampler2D uVenueGrain;\n' + program.fragmentShader.replace(
      '#include <color_fragment>', `#include <color_fragment>
      {
        vec2 p = vVenueWorld.xz;
        vec3 grain = texture2D(uVenueGrain, p * .215).rgb - .5;
        vec3 weather = texture2D(uVenueGrain, mat2(.91,.41,-.41,.91)*p * .027).rgb - .5;
        ${finish}
      }`
    );
  };
  material.customProgramCacheKey = () => key + ':venue:' + finish;
  return material;
}

// 경기장 바닥에 퍼지는 보조광이나 소품 하부 접촉 그림자.
let radial;
export function pool(parent, x, y, z, width, depth, color, intensity, additive = false) {
  if (!radial) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, '#fff');
    g.addColorStop(.4, '#ffffffaf');
    g.addColorStop(.8, '#ffffff15');
    g.addColorStop(1, '#ffffff00');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    radial = new THREE.CanvasTexture(c);
  }
  const m = new THREE.MeshBasicMaterial({
    map: radial, color, opacity: intensity, transparent: true, depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -1
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), m);
  mesh.position.set(x, y, z);
  mesh.rotation.x = -Math.PI / 2;
  parent.add(mesh);
  return mesh;
}

// 멀리 있는 침엽수. 같은 앱의 카트 경기장과 CC0 수목 렌더를 공유한다.
// Poly Haven, Fir Tree 01, https://polyhaven.com/a/fir_tree_01
export function firTrees(scene, points, seed) {
  const rand = seeded(seed);
  new THREE.TextureLoader().load('/kart/textures/Pine.png', map => {
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    const material = new THREE.MeshBasicMaterial({
      map, alphaTest: .3, side: THREE.DoubleSide
    });
    const geometry = new THREE.PlaneGeometry(.4, 1);
    const trees = new THREE.InstancedMesh(geometry, material, points.length * 2);
    const dummy = new THREE.Object3D();
    for (const [i, [x, y, z, h]] of points.entries()) {
      const yaw = rand() * Math.PI;
      const tone = new THREE.Color().setRGB(.74 + rand() * .37, 1., .82 + rand() * .44)
        .multiplyScalar(1.37 + rand() * 1.39);
      dummy.position.set(x, y + h * .41, z);
      dummy.scale.set(h * (.9 + rand() * .53), h, 1);
      for (let j = 0; j < 2; ++j) {
        dummy.rotation.y = yaw + j * Math.PI / 2;
        dummy.updateMatrix();
        trees.setMatrixAt(i * 2 + j, dummy.matrix);
        trees.setColorAt(i * 2 + j, tone);
      }
    }
    trees.computeBoundingSphere();
    scene.add(trees);
  });
}
