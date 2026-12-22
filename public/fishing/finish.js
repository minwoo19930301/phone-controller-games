// 낚시터 마감재: 노멀맵 굽기, 물 깊이 텍스처, 땅(풀 사진·얼룩·젖은 물가·물속 일렁임), 선착장 나무, 보트 창고 나무·지붕.
import * as THREE from 'three';

const loader = new THREE.ImageLoader();
const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

function data(t) {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

// 밝기를 높이로 보고 탄젠트 노멀맵을 만듭니다(가장자리는 이어지게).
function paintNormal(src, out, k) {
  const { width: W, height: H } = src;
  const px = src.getContext('2d').getImageData(0, 0, W, H).data;
  const g = out.getContext('2d');
  const img = g.createImageData(W, H);
  const h = (x, y) => px[(((y + H) % H) * W + ((x + W) % W)) * 4] / 255;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const nx = (h(x - 1, y) - h(x + 1, y)) * k;
      const ny = (h(x, y + 1) - h(x, y - 1)) * k; // 텍스처 v 는 캔버스 y 와 반대
      const l = Math.hypot(nx, ny, 1);
      img.data.set([(nx / l) * 127.5 + 127.5, (ny / l) * 127.5 + 127.5, (1 / l) * 127.5 + 127.5, 255], (y * W + x) * 4);
    }
  }
  g.putImageData(img, 0, 0);
}

export function normalFromCanvas(src, k) {
  const out = canvas(src.width, src.height);
  paintNormal(src, out, k);
  return data(new THREE.CanvasTexture(out));
}

// 지형 높이를 한 장에 굽습니다. 물 셰이더가 (x, z) 로 깊이를 읽습니다. 25cm 간격.
export function depthTexture(height, x0, z0, w, d) {
  const nx = w * 4;
  const nz = d * 4;
  const px = new Uint16Array(nx * nz);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) px[j * nx + i] = THREE.DataUtils.toHalfFloat(height(x0 + (i + 0.5) / 4, z0 + (j + 0.5) / 4));
  }
  const t = new THREE.DataTexture(px, nx, nz, THREE.RedFormat, THREE.HalfFloatType);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

export function grassUniforms(renderer) {
  const ready = { value: 0 }; // 사진이 오기 전에는 원래 색 그대로(검게 보였다가 바뀌지 않게)
  const t = new THREE.TextureLoader().load('/golf/nature/leafy_grass.webp', () => { ready.value = 1; });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return { uGrass: { value: t }, uGrassOn: ready };
}

export const GROUND_TIME = { value: 0 };
// 땅 재질: underwater() 앞에 붙입니다(월드 좌표 vUwW 는 underwater 가 선언).
export function groundDetail(mat, uniforms) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.uniforms.uGroundT = GROUND_TIME;
    sh.fragmentShader = 'uniform sampler2D uGrass;\nuniform float uGrassOn;\nuniform float uGroundT;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `
      {
        vec2 uv = vMapUv;
        // 물속은 수면 굴절로 바닥이 천천히 일렁입니다(물가일수록 잘 보임).
        float sub = smoothstep(0.02, -0.45, vUwW.y);
        uv += sub * 0.011 * vec2(sin(vUwW.z * 3.1 + uGroundT * 1.3) + sin(vUwW.x * 5.3 - uGroundT * 1.7), cos(vUwW.x * 2.7 + uGroundT * 1.1) + sin(vUwW.z * 4.7 + uGroundT * 1.5));
        vec4 bed = texture2D(map, uv);
        // 큰 얼룩: 같은 무늬를 다른 크기·방향으로 한 번 더 곱해 반복 자국을 지웁니다.
        float macro = texture2D(map, mat2(0.8, 0.6, -0.6, 0.8) * vMapUv * 0.137).r;
        float macro2 = texture2D(uGrass, vUwW.xz * 0.031).g;
        bed.rgb *= (0.55 + 0.62 * macro) * mix(1.0, 0.7 + 0.95 * macro2, uGrassOn);
        diffuseColor *= bed;
        // 물 위 둑: 풀 사진의 결(정점 색 밝기는 유지)
        float grassy = smoothstep(0.35, 1.2, vUwW.y);
        if (grassy > 0.0) {
          vec3 turf = texture2D(uGrass, vUwW.xz * 0.33).rgb;
          diffuseColor.rgb = mix(diffuseColor.rgb, vColor * turf * vec3(4.3, 4.7, 4.0), grassy * 0.8 * uGrassOn);
        }
        // 물가의 젖은 띠
        float wet = (1.0 - smoothstep(0.03, 0.3, vUwW.y)) * step(-0.05, vUwW.y);
        diffuseColor.rgb *= 1.0 - 0.38 * wet;
      }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor *= 1.0 - 0.55 * (1.0 - smoothstep(0.03, 0.3, vUwW.y)) * step(-0.05, vUwW.y);`);
  };
  return mat;
}

// 선착장 나무: 기존 판자 캔버스(옹이·못) 위에 사진 나뭇결을 겹치고, 거기서 노멀·거칠기를 만듭니다.
export function weatheredWood(map) {
  const base = map.image;
  const { width: W, height: H } = base;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  const nor = canvas(W, H);
  const rough = canvas(W, H);
  const bake = () => {
    paintNormal(base, nor, 2.4);
    const g = rough.getContext('2d');
    g.filter = 'grayscale(1) contrast(1.6)';
    g.drawImage(base, 0, 0);
    g.filter = 'none';
    // 어두운 골은 거칠게, 닳은 밝은 면은 조금 매끈하게
    g.globalCompositeOperation = 'difference';
    g.fillStyle = '#fff';
    g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'screen';
    g.fillStyle = '#777';
    g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'source-over';
  };
  bake();
  const normalMap = data(new THREE.CanvasTexture(nor));
  const roughnessMap = data(new THREE.CanvasTexture(rough));
  normalMap.anisotropy = roughnessMap.anisotropy = 8;
  loader.load('/burger/finish/kitchen_wood-Diffuse.webp', (img) => {
    const g = base.getContext('2d');
    g.save();
    g.rotate(-Math.PI / 2); // 사진의 결(세로)을 판 길이 방향으로
    g.globalAlpha = 0.62;
    g.drawImage(img, 0, 0, 420, img.height, -H, 0, H, W);
    g.globalAlpha = 0.6;
    g.globalCompositeOperation = 'soft-light';
    g.drawImage(img, 520, 0, 260, img.height, -H, 0, H, W);
    g.restore();
    bake();
    map.needsUpdate = normalMap.needsUpdate = roughnessMap.needsUpdate = true;
  });
  return { normalMap, roughnessMap };
}

// 보트 창고: 공용 구조물의 재질만 낚시 쪽에서 갈아 끼웁니다. 인스턴스 색은 그대로 곱해집니다.
// 상자 uv 는 부재 크기에 따라 늘어나므로 월드 좌표로 무늬를 입힙니다(벽=세로 널, 지붕=기와 줄).
export function boathouseFinish(root) {
  const ready = { value: 0 };
  const grain = new THREE.TextureLoader().load('/burger/finish/kitchen_wood-Diffuse.webp', () => { ready.value = 1; });
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  grain.colorSpace = THREE.SRGBColorSpace;
  grain.anisotropy = 8;
  const wood = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0 });
  wood.onBeforeCompile = (sh) => {
    sh.uniforms.uGrain = { value: grain };
    sh.uniforms.uGrainOn = ready;
    sh.vertexShader = 'varying vec3 vBW;\nvarying vec3 vBN;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vBW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
      vBN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);`);
    sh.fragmentShader = 'uniform sampler2D uGrain;\nuniform float uGrainOn;\nvarying vec3 vBW;\nvarying vec3 vBN;\n' + sh.fragmentShader.replace('#include <map_fragment>', `
      {
        vec3 an = abs(vBN);
        bool roof = vBN.y > 0.5 && an.x > 0.2;
        vec2 q = an.y > 0.75 && !roof ? vBW.xz : (an.x > an.z ? vBW.zy : vBW.xy);
        vec3 t = texture2D(uGrain, q * vec2(0.9, 0.45)).rgb;
        float k = mix(1.0, dot(t, vec3(0.3, 0.6, 0.1)) * 4.2 + 0.25, uGrainOn);
        if (roof) {
          float row = vBW.x * 3.4;
          float tile = vBW.z * 2.6 + 0.5 * mod(floor(row), 2.0);
          k *= (0.62 + 0.38 * smoothstep(0.0, 0.3, fract(row))) * (0.82 + 0.3 * fract(sin(floor(row) * 12.9 + floor(tile) * 78.2) * 437.5));
        } else if (an.y < 0.75) {
          float board = q.x * 3.6;
          k *= (0.55 + 0.45 * smoothstep(0.0, 0.09, fract(board))) * (0.85 + 0.25 * fract(sin(floor(board) * 91.7) * 437.5));
          k *= 0.72 + 0.28 * smoothstep(0.0, 0.9, vBW.y); // 물 가까이 젖어 어두움
        }
        diffuseColor.rgb *= k;
      }`);
  };
  wood.customProgramCacheKey = () => 'fishing:boathouse';
  for (const m of root.children) {
    const old = m.material;
    if (old.isMeshBasicMaterial) continue;
    // 기둥(원통)은 나무, 창유리는 어두운 유리
    if (m.geometry.type === 'CylinderGeometry' || old.metalness === 0) m.material = wood;
    else m.material = new THREE.MeshStandardMaterial({ roughness: 0.12, metalness: 0.3 });
  }
}
