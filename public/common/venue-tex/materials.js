// 구조물 재질(목재·콘크리트·도장 금속·금속·플라스틱·도장면). 무늬는 처음 쓸 때 한 번 만들고 모든 경기장이 공유한다.
// 알베도는 인스턴스 색에 곱하는 명암 무늬라서 평균 밝기를 material.color 로 되돌린다.
import * as THREE from 'three';

const N = 256;

// 가로세로 칸 수를 따로 주는 이음새 없는 값 노이즈. 결 방향(u)으로 길게 늘일 때 쓴다.
function noise(seed, cx, cy) {
  let s = seed >>> 0;
  const g = Float32Array.from({ length: cx * cy }, () => (s = (Math.imul(1664525, s) + 1013904223) >>> 0) / 4294967296);
  const at = (i, j) => g[(i % cx) + (j % cy) * cx];
  return (u, v) => {
    const x = (u - Math.floor(u)) * cx, y = (v - Math.floor(v)) * cy;
    const i = Math.floor(x), j = Math.floor(y);
    let a = x - i, b = y - j;
    a *= a * (3 - 2 * a);
    b *= b * (3 - 2 * b);
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
  };
}

function texture(data) {
  const t = new THREE.DataTexture(data, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

// sample(u, v) → [알베도, 높이, 거칠기] (0..1)
function maps(sample, bump) {
  const albedo = new Uint8Array(N * N * 4), normal = new Uint8Array(N * N * 4), rough = new Uint8Array(N * N * 4);
  const height = new Float32Array(N * N);
  let albedoSum = 0, roughSum = 0;
  for (let y = 0; y < N; ++y) {
    for (let x = 0; x < N; ++x) {
      const i = x + y * N;
      const [a, h, r] = sample(x / N, y / N);
      const av = Math.round(255 * Math.min(1, Math.max(0, a)));
      const rv = Math.round(255 * Math.min(1, Math.max(0, r)));
      albedo.set([av, av, av, 255], 4 * i);
      rough.set([rv, rv, rv, 255], 4 * i);
      height[i] = h;
      albedoSum += av / 255;
      roughSum += rv / 255;
    }
  }
  const at = (x, y) => height[((x + N) % N) + ((y + N) % N) * N];
  for (let y = 0; y < N; ++y) {
    for (let x = 0; x < N; ++x) {
      const dx = (at(x - 1, y) - at(x + 1, y)) * bump, dy = (at(x, y - 1) - at(x, y + 1)) * bump;
      const l = Math.hypot(dx, dy, 1);
      normal.set([127.5 + 127.5 * dx / l, 127.5 + 127.5 * dy / l, 127.5 + 127.5 / l, 255], 4 * (x + y * N));
    }
  }
  return {
    map: texture(albedo), normalMap: texture(normal), roughnessMap: texture(rough),
    albedoMean: albedoSum / (N * N), roughMean: roughSum / (N * N)
  };
}

// tile: 무늬 한 장이 덮는 실제 크기(m). [결 방향, 가로지르는 방향]
const KINDS = {
  wood: {
    tile: [1.8, .55], roughness: .68, metalness: 0, bump: 1.1,
    make() {
      const warp = noise(11, 4, 5), fine = noise(12, 7, 96), pore = noise(13, 48, 160), tone = noise(14, 3, 14), knot = noise(15, 9, 4);
      return (u, v) => {
        const w = v + (warp(u, v) - .5) * .16 + Math.max(0, knot(u, v) - .72) * .3;
        const ring = Math.pow(.5 + .5 * Math.sin(2 * Math.PI * (w * 11 + tone(u, w) * 1.6)), 3);
        const f = fine(u, w) - .5, p = Math.max(0, pore(u, w) - .66);
        return [
          .82 - ring * .2 + f * .2 - p * .55 + (tone(u, v) - .5) * .24,
          f * .7 - ring * .35 - p,
          .86 + ring * -.14 + f * .2 + p * .4
        ];
      };
    }
  },
  concrete: {
    tile: [1.4, 1.4], roughness: .86, metalness: 0, bump: .7,
    make() {
      const big = noise(21, 5, 5), mid = noise(22, 19, 19), fine = noise(23, 96, 96), pit = noise(24, 64, 64);
      return (u, v) => {
        const b = big(u, v) - .5, m = mid(u, v) - .5, f = fine(u, v) - .5, p = Math.max(0, pit(u, v) - .76);
        return [.82 + b * .2 + m * .14 + f * .14 - p * .9, m * .35 + f * .55 - p * 2.2, .9 + f * .2 - b * .12];
      };
    }
  },
  // 사출 성형 플라스틱: 색 얼룩 없이 매끈하게, 아주 약한 미세 요철만.
  plastic: {
    tile: [.3, .3], roughness: .4, metalness: 0, bump: .05,
    make() {
      const fine = noise(31, 64, 64);
      return (u, v) => [.9 + (fine(u, v) - .5) * .01, fine(u, v), .82];
    }
  },
  paint: {
    tile: [.9, .9], roughness: .62, metalness: 0, bump: .25,
    make() {
      const peel = noise(41, 40, 40), dirt = noise(42, 4, 4), speck = noise(43, 110, 110);
      return (u, v) => [
        .86 + (dirt(u, v) - .5) * .14 + (speck(u, v) - .5) * .07,
        peel(u, v) * .7 + speck(u, v) * .2,
        .84 + (dirt(u, v) - .5) * -.28
      ];
    }
  },
  // 맨 금속: 길이 방향 헤어라인.
  steel: {
    tile: [.9, .3], roughness: .34, metalness: .66, bump: .35,
    make() {
      const line = noise(51, 5, 128), thin = noise(52, 12, 256), spot = noise(53, 9, 4);
      return (u, v) => {
        const l = line(u, v) - .5, t = thin(u, v) - .5;
        return [.88 + l * .12 + t * .08 + (spot(u, v) - .5) * .1, l * .6 + t * .4, .76 + l * .3 + t * .2 + (spot(u, v) - .5) * .22];
      };
    }
  },
  painted: {
    tile: [.8, .8], roughness: .44, metalness: .42, bump: .18,
    make() {
      const peel = noise(61, 48, 48), wear = noise(62, 7, 7);
      return (u, v) => [.88 + (wear(u, v) - .5) * .13, peel(u, v), .82 + (wear(u, v) - .5) * .34];
    }
  }
};

// 호출부는 색만 넘기므로 색, 부재 종류, 가장 긴 변(m)으로 재질을 고른다.
const hsl = {};
export function materialKind(kind, color, size = 0) {
  const { h, s, l } = color.getHSL(hsl, THREE.SRGBColorSpace);
  // 갈색 판재와 기둥은 나무. 갈색 금속 보는 그대로 도장 금속, 붉은 좌석은 플라스틱.
  // 플라스틱은 좌석 크기의 부재만. 같은 색이라도 지붕·벽·차양은 도장면이다.
  const brown = h >= .03 && h <= .12 && s >= .18 && l >= .12 && l <= .6 && (h >= .045 || s < .48);
  if (kind !== 'metal' && brown) return 'wood';
  if (kind === 'panel') {
    if (s < .2 && l >= .28 && l <= .68) return 'concrete';
    return s >= .35 && l < .72 && size < .7 ? 'plastic' : 'paint';
  }
  if (kind === 'round' && s >= .45 && l > .65) return 'plastic';
  return l >= .5 && s < .3 ? 'steel' : 'painted';
}

const textures = new Map(), materials = new Map();

// 단위 형상을 늘여 쓰므로 UV 는 셰이더에서 실제 치수(m)로 다시 만든다. 결은 면의 긴 쪽을 따른다.
function worldUv(material, [tu, tv], round) {
  const scale = `vec2(${tu.toFixed(3)}, ${tv.toFixed(3)})`;
  material.onBeforeCompile = program => {
    program.vertexShader = program.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
    {
      vec3 size = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
      vec3 p = position * size, face = abs(normal);
      vec2 q;
      ${round ? `if (face.y > .5) q = p.xz;
      else {
        float wraps = max(1., floor(6.2832 * size.x / ${tv.toFixed(3)} + .5));
        q = vec2(p.y, uv.x * wraps * ${tv.toFixed(3)});
      }` : `vec2 e;
      if (face.x > .5) { q = p.zy; e = size.zy; }
      else if (face.y > .5) { q = p.xz; e = size.xz; }
      else { q = p.xy; e = size.xy; }
      if (e.y > e.x) q = q.yx;`}
      // 부재마다 다른 곳을 잘라 써서 같은 무늬가 나란히 반복되지 않게 한다.
      float shift = fract(dot(instanceMatrix[3].xyz, vec3(.7131, .5317, .3793)));
      vec2 at = q / ${scale} + vec2(shift * 3.17, shift * 7.31);
      vMapUv = at;
      vNormalMapUv = at;
      vRoughnessMapUv = at;
    }`);
  };
  material.customProgramCacheKey = () => `venue-uv:${tu}:${tv}:${round}`;
}

export function venueMaterial(name, round) {
  const key = name + (round ? ':round' : '');
  if (materials.has(key)) return materials.get(key);
  const spec = KINDS[name];
  if (!textures.has(name)) textures.set(name, maps(spec.make(), spec.bump));
  const { map, normalMap, roughnessMap, albedoMean, roughMean } = textures.get(name);
  const material = new THREE.MeshStandardMaterial({
    map, normalMap, roughnessMap,
    roughness: spec.roughness / roughMean,
    metalness: spec.metalness
  });
  material.color.setScalar(1 / albedoMean);
  material.name = 'venue-' + name;
  worldUv(material, spec.tile, round);
  materials.set(key, material);
  return material;
}
