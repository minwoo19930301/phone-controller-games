// 1인칭 오른손. 공 중심이 원점이고 손등이 카메라를 향한다.
// 손가락마다 단면을 이어 관절의 폭·두께와 공 표면을 감싸는 곡률을 따로 잡는다.
import * as THREE from 'three';
import { C } from './physics.mjs';

export const gripRotation = new THREE.Euler(-0.04, 0.42, 0.82, 'ZXY');
export const gripHoles = [
  { radius: 0.0125, axis: new THREE.Vector3(-71, -21, 83) },
  { radius: 0.011, axis: new THREE.Vector3(-13, 25, 103) },
  { radius: 0.011, axis: new THREE.Vector3(15, 18, 104) }
];

// 손의 그림자는 잡는 동안만 공의 곡면에 붙는다. 레인의 넓은 그림자 맵보다 작은 지공까지 표현한다.
function contactShadow() {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 256;
  const c = canvas.getContext('2d');
  c.lineCap = c.lineJoin = 'round';
  c.strokeStyle = 'rgba(36, 11, 8, 0.55)';
  c.shadowColor = 'rgba(30, 5, 4, .98)'; c.shadowBlur = 7;
  const lines = [
    [18, -43, 14, -34, -41], [18, -13, 22, -11, -44],
    [17, 14, 15, 12, -44], [14, 43, -5, 31, -44],
    [20, -68, -22, -43, -79], [64, -4, -64, 2, -88]
  ];
  for (const [width, x, y, x2, y2] of lines) {
    c.lineWidth = width;
    c.beginPath();
    for (let i = 0; i <= 8; i++) {
      const px = x + (x2 - x) * i / 8, py = y + (y2 - y) * i / 8;
      const pz = Math.sqrt(118 ** 2 - px ** 2 - py ** 2);
      c.lineTo(Math.atan2(pz, -px) * 256 / Math.PI, Math.acos(py / 118) * 256 / Math.PI);
    }
    c.stroke();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0.64, depthWrite: false });
  return new THREE.Mesh(new THREE.SphereGeometry(C.BALL_R * 1000 + 0.25, 96, 64), mat);
}

function skinGrain() {
  const data = new Uint8Array(128 * 128 * 4);
  let seed = 831;
  for (let i = 0; i < data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const value = seed >>> 24;
    data[i] = data[i + 1] = data[i + 2] = value < 3 ? 172 : 229 + value % 27;
    data[i + 3] = 255;
  }
  const map = new THREE.DataTexture(data, 128, 128);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

function knit() {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 64;
  const c = canvas.getContext('2d');
  c.fillStyle = '#151b2c'; c.fillRect(0, 0, 256, 64);
  for (let x = 0; x < 256; x += 2) {
    c.fillStyle = '#232c3c'; c.fillRect(x, 0, 1, 64);
  }
  c.fillStyle = '#e4eaf7'; c.fillRect(0, 4, 256, 3); c.fillRect(0, 55, 256, 2);
  c.fillStyle = '#fb5838'; c.fillRect(0, 9, 256, 3);
  c.translate(62, 34); c.rotate(Math.PI); c.transform(1, 0, -0.18, 1, 0, 0);
  c.fillStyle = '#f7f5ef'; c.font = '900 23px sans-serif'; c.textAlign = 'center';
  c.fillText('300', 0, 8);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// 각 단면은 [높이, 가로 중심, 앞뒤 중심, 반폭, 반두께, 명도]. 단위는 mm.
function surface(rows, arch = 0, blendJoint = false) {
  const positions = [], uv = [], colors = [], indices = [];
  const n = 32;
  for (let i = 0; i < rows.length; i++) {
    const [y, x, z, w, h, light = 1] = rows[i];
    for (let j = 0; j <= n; j++) {
      const angle = 2 * Math.PI * j / n;
      const dx = Math.cos(angle) * w;
      positions.push(x + dx, y, z + Math.sin(angle) * h - dx * dx * arch);
      uv.push(j / n, i / (rows.length - 1));
      const lum = light * (0.86 + 0.14 * Math.sin(angle));
      colors.push(lum, lum * (0.94 + 0.06 * light), lum * (0.93 + 0.07 * light));
      if (i > 0 && j > 0) {
        const k = i * (n + 1) + j;
        indices.push(k - n - 2, k - 1, k, k - n - 2, k, k - n - 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  if (blendJoint) {
    // 손등과 손가락이 이어지는 부분의 법선을 섞어 관절 그림자가 끊어지지 않게 한다.
    const normal = geo.getAttribute('normal');
    const dir = new THREE.Vector3(), knuckle = new THREE.Vector3(0, -0.42, 0.91);
    for (let i = 0; i < normal.count; i++) {
      const t = Math.min(1, Math.floor(i / (n + 1)) / 5);
      dir.fromBufferAttribute(normal, i).lerp(knuckle, 0.92 * (1 - t * t)).normalize();
      normal.setXYZ(i, dir.x, dir.y, dir.z);
    }
  }
  return geo;
}

export function makeHand() {
  const hand = new THREE.Group();
  hand.name = 'Bowling grip';
  const grip = new THREE.Group();
  hand.add(grip);
  grip.scale.setScalar(0.001);
  const grain = skinGrain();
  const skin = new THREE.MeshStandardMaterial({ color: '#e5a480', map: grain, bumpMap: grain, bumpScale: 0.00008, roughness: 0.59, vertexColors: true });
  const nail = new THREE.MeshPhysicalMaterial({ color: '#efb7a0', roughness: 0.39, clearcoat: 0.25 });
  const skinBase = skin.color.clone(), nailBase = nail.color.clone();
  const shadow = contactShadow();
  grip.add(shadow);
  const fabric = new THREE.MeshStandardMaterial({ map: knit(), roughness: 0.94, vertexColors: true });
  function add(parent, geometry, material) {
    const mesh = new THREE.Mesh(geometry, material);
    parent.add(mesh);
    return mesh;
  }

  // 팔뚝에서부터 수근부와 손등, 손가락 사이까지 하나의 곡면.
  add(grip, surface([
    [-1130, 140, 625, 67, 65], [-650, 70, 295, 52, 49],
    [-425, 42, 164, 55, 50], [-290, 20, 113, 47, 43], [-205, 6, 84, 36, 32],
    [-174, 3, 74, 31, 26], [-156, 2, 67, 30, 23], [-144, 1, 65, 31, 22, 0.82],
    [-136, 1, 65, 32, 22, 0.82], [-126, 0, 66, 34, 21], [-114, -1, 70, 38, 22],
    [-96, -2, 78, 43, 24], [-80, -2, 88, 44, 23], [-66, -1, 95, 44, 20],
    [-57, 0, 100, 44, 17], [-51, 0, 101, 42, 14, 0.91], [-45, 0, 100, 37, 10, 0.77],
    [-41, 0, 97, 27, 4, 0.52], [-40, 0, 96, 0, 0]
  ], 0.0046), skin);
  // 리브 짜임 손목 밴드
  const band = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20, edge = i === 0 || i === 20 ? -3 : 0;
    band.push([-174 + 36 * t, 3 - 2 * t, 74 - 9 * t, 35 + edge, 31 - 3 * t + edge]);
  }
  add(grip, surface(band, 0.003), fabric);

  // 중지와 약지는 지공 위치로, 검지와 소지는 양쪽으로 펼친다.
  const digits = [];
  function finger(x, spread, length, width, offset, curl) {
    const root = new THREE.Group();
    const base = -57 + offset;
    root.position.set(x, base, 100 - x * x * 0.004);
    grip.add(root);
    const skinAt = (u) => {
      const dx = spread * (u * 0.8 + u * u * 0.2);
      const y = base + u * length;
      const z = Math.sqrt(Math.max(0, 117.5 ** 2 - (x + dx) ** 2 - y ** 2)) - curl * Math.max(0, (u - 0.69) / 0.31) ** 2;
      return [u * length, dx, z - root.position.z];
    };
    const profile = [
      [-0.13, 0.18], [-0.06, 0.98], [0, 1.14], [0.09, 1.1], [0.2, 0.96], [0.36, 0.95],
      [0.405, 1.01], [0.431, 0.99, 0.78], [0.45, 1.03], [0.475, 1, 0.83],
      [0.51, 0.98], [0.64, 0.88], [0.696, 0.90], [0.71, 0.88, 0.78],
      [0.74, 0.91], [0.79, 0.86], [0.86, 0.85], [0.91, 0.8], [0.96, 0.63],
      [0.99, 0.37], [1, 0]
    ];
    const rings = profile.map(([u, s, light]) => [...skinAt(u), width * s, width * s * 0.93, light]);
    add(root, surface(rings, 0, true), skin);
    const plate = add(root, new THREE.SphereGeometry(1, 20, 12), nail);
    const a = skinAt(0.78), b = skinAt(0.94), ctr = skinAt(0.865);
    plate.scale.set(width * 0.60, length * 0.092, 1.4);
    plate.position.set(ctr[1], ctr[0], ctr[2] + width * 0.74);
    plate.rotation.set(Math.atan2(b[2] - a[2], b[0] - a[0]), 0, -Math.atan2(b[1] - a[1], b[0] - a[0]));
    digits.push(root);
  }
  finger(-31, -10, 75, 10.6, 0, 1);
  finger(-9.8, -3, 82, 10.8, 1, 11);
  finger(12, 3, 77, 10.3, -2, 11);
  finger(31, 13, 61, 9.1, -5, 1);

  const thumb = new THREE.Group();
  grip.add(thumb);
  add(thumb, surface([
    [-114, -24, 65, 8, 10], [-105, -29, 69, 14, 14], [-88, -38, 78, 17, 19],
    [-75, -48, 83, 16, 16], [-66, -55, 85, 14, 14], [-54, -62, 86, 13, 13],
    [-46, -66, 86, 13, 12], [-43, -67, 87, 12, 11.7, 0.76], [-40, -68, 87, 12, 12],
    [-33, -70, 88, 11, 11], [-26, -71, 88, 10.3, 10], [-21, -71, 87, 8, 8],
    [-18, -71, 86, 5, 5], [-17, -71, 85, 0, 0]
  ], 0, true), skin);
  const plate = add(thumb, new THREE.SphereGeometry(1, 20, 12), nail);
  plate.position.set(-74, -30, 97.7); plate.scale.set(7, 8, 1.8);
  plate.rotation.set(0.08, -0.45, 0.16);

  return {
    root: hand,
    pose(open, lane = 0) {
      shadow.visible = open === 0;
      skin.color.copy(skinBase).multiplyScalar(1 - lane * 0.61);
      nail.color.copy(nailBase).multiplyScalar(1 - lane * 0.61);
      grip.rotation.copy(gripRotation);
      grip.rotation.x += open * 0.42;
      grip.rotation.z -= open * 0.43;
      digits.forEach((part, i) => {
        part.rotation.x = open * (0.42 + i * 0.05);
        part.rotation.z = open * (1.5 - i) * 0.12;
      });
      thumb.rotation.y = -open * 0.16;
    }
  };
}
