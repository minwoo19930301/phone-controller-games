// Photograph-based materials and outdoor planting for the restaurant.
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const path = file => new URL('./finish/' + file, import.meta.url).href;
const loader = new THREE.TextureLoader();

export function finishRoom(scene, mats, tiles, low, roomEnv) {
  // Keep the procedural material visible until its complete map set is decoded.
  async function surface(material, asset, rough, scale, repeat = 1) {
    const names = low ? ['Diffuse'] : ['Diffuse', 'Rough', 'nor_gl'];
    try {
      const maps = await Promise.all(names.map(k => loader.loadAsync(path(asset + '-' + k + '.webp'))));
      for (const map of maps) {
        map.wrapS = map.wrapT = THREE.RepeatWrapping;
        map.repeat.setScalar(repeat);
        map.anisotropy = low ? 2 : 8;
      }
      maps[0].colorSpace = THREE.SRGBColorSpace;
      for (const key of ['map', 'roughnessMap', 'normalMap']) material[key]?.dispose();
      material.map = maps[0];
      material.roughnessMap = maps[1] || null;
      material.normalMap = maps[2] || null;
      material.roughness = low ? .65 : rough;
      material.normalScale.setScalar(scale);
      material.needsUpdate = true;
    } catch {
      // The canvas materials also cover offline or failed asset requests.
    }
  }

  tiles.kitchen.metersPerTile = 2.44;
  tiles.oak.meters = 3.55;
  tiles.subway.w = tiles.subway.h = 1.88;
  mats.brick = new THREE.MeshStandardMaterial({ color: '#fbe1ca', roughness: .91 });
  surface(mats.brick, 'large_red_bricks', .94, .77);
  surface(mats.floorK, 'floor_tiles_08', .74, .54);
  surface(mats.floorOak, 'herringbone_parquet', .66, .54);
  surface(mats.tile, 'long_white_tiles', .51, .69);
  surface(mats.wood, 'kitchen_wood', .72, .33);
  surface(mats.asphalt, 'clean_asphalt', 1, .72);
  surface(mats.ground, 'concrete_tiles_02', 1, .52, 1.75);
  surface(mats.paving, 'interior_tiles', .95, .54, .55);
  mats.ground.color.setRGB(.71, .84, .95);
  mats.paving.color.setRGB(.86, .94, 1);
  mats.floorK.color.setRGB(1.18, 1.24, 1.25);
  mats.steel.roughness = .53;
  mats.chrome.roughness = .23;
  mats.glass.opacity = .31;

  // Contact shade at the walls and a pool of light spilling through the
  // cafe window. Gameplay arrows and station rings remain separate draws.
  function flooring(mat, exterior) {
    mat.customProgramCacheKey = () => 'floor-shade-' + exterior;
    mat.onBeforeCompile = sh => {
      sh.vertexShader = 'varying vec2 deck;\n' + sh.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\ndeck = position.xz;');
      sh.fragmentShader = 'varying vec2 deck;\n' + sh.fragmentShader.replace('#include <color_fragment>', `
        #include <color_fragment>
        vec2 edge = abs(deck) - vec2(11.3, 6.63);
        float baseDist = max(edge.x, edge.y);
        float wall = min(abs(deck.x - 5.), min(11. - abs(deck.x), 6.5 - abs(deck.y)));
        float shade = ${exterior ? 'baseDist' : 'wall'};
        diffuseColor.rgb *= mix(.48, 1., smoothstep(-.06,.79,shade));
        ${exterior ? '' : `
          vec2 windowUv = vec2(deck.x + .22 * (deck.y + 6.45) - 9.1, deck.y + 6.45);
          float sunPatch = (1. - smoothstep(1.12,1.66,abs(windowUv.x))) * (1. - smoothstep(2.3,4.8,windowUv.y));
          float bar = smoothstep(.01, .16, abs(fract(windowUv.x / .7 + .5) - .5));
          diffuseColor.rgb *= vec3(.82,.86,.92) + vec3(.73,.54,.32) * sunPatch * bar;
        `}
      `);
    };
  }
  flooring(mats.floorK, false);
  flooring(mats.floorOak, false);
  flooring(mats.ground, true);
  if (!low) {
    new HDRLoader().load(path('warm_restaurant.hdr'), env => {
      env.mapping = THREE.EquirectangularReflectionMapping;
      scene.environment = env;
      scene.environmentIntensity = .57;
      roomEnv.dispose();
    });
  }
}

export function plantStreet(group) {
  const hedges = [];
  const line = (ax, az, bx, bz, n) => {
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      hedges.push([ax + (bx - ax) * t, az + (bz - az) * t, .83 + .18 * Math.cos(i * 2.9)]);
    }
  };
  line(-17, -16, -17, 12, 58);
  line(-11.4, 7.2, -11.4, 12, 11);
  line(11.4, 8.2, 11.4, 12, 9);
  line(15.65, -10, 15.65, 9, 39);
  line(-11, -8.1, 11, -8.1, 45);
  function grove(name, points, ratio) {
    const texture = loader.load(path(name + '.webp'));
    texture.colorSpace = THREE.SRGBColorSpace;
    const a = new THREE.PlaneGeometry(1, 1).translate(0, .45, 0);
    const geo = mergeGeometries([a, a.clone().rotateY(Math.PI / 2), a.clone().rotateX(-.59)]);
    const mat = new THREE.MeshBasicMaterial({ map: texture, alphaTest: .3, side: THREE.DoubleSide });
    const plant = new THREE.InstancedMesh(geo, mat, points.length);
    const o = new THREE.Object3D();
    points.forEach(([x, z, h], i) => {
      o.position.set(x, -.5, z);
      o.scale.set(h * ratio, h, h * ratio);
      o.rotation.y = i * 2.34;
      o.updateMatrix();
      plant.setMatrixAt(i, o.matrix);
      plant.setColorAt(i, new THREE.Color(.92, 1.2, .75).multiplyScalar((name === 'dune' ? 3.6 : 1.53) + .32 * Math.cos(i)));
    });
    plant.castShadow = true;
    group.add(plant);
  }
  grove('dune', hedges, 1.55);
  grove('birch', [[-10,-10,5.4],[-3,-10.5,4.2],[4,-10.1,5.2],[11,-11,6.1],[13.7,-6.65,4.5]], .72);
  grove('canopy', [[-17.9,5.5,4],[-7.3,-12,5.1],[7.2,-12,4.4],[16.9,-1.8,4.4],[15,10.1,4.4]], 1.23);
}

// Object-space grain stays attached while a stack is carried or tossed.
// Distinguish the sesame, glazed crust and charred patty by vertex colour.
export function finishFood(mat, grilling = false) {
  const patch = mat.onBeforeCompile;
  const key = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => 'crumb-' + key;
  mat.onBeforeCompile = (sh, renderer) => {
    patch.call(mat, sh, renderer);
    sh.vertexShader = 'varying vec3 foodPoint;\n' +
      sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nfoodPoint = position;');
    sh.fragmentShader = `
      varying vec3 foodPoint;
      float crumbHash(vec3 p) {
        p = fract(p * vec3(.1031, .1030, .0973));
        p += dot(p, p.yzx + 33.33);
        return fract((p.x + p.y) * p.z);
      }
      float crumb(vec3 point) {
        vec3 i = floor(point), f = fract(point);
        f = f * f * (3. - 2. * f);
        vec4 a = vec4(crumbHash(i), crumbHash(i + vec3(1,0,0)), crumbHash(i + vec3(0,1,0)), crumbHash(i + vec3(1,1,0)));
        i.z += 1.;
        vec4 b = vec4(crumbHash(i), crumbHash(i + vec3(1,0,0)), crumbHash(i + vec3(0,1,0)), crumbHash(i + vec3(1,1,0)));
        vec4 c = mix(a, b, f.z);
        return mix(mix(c.x, c.y, f.x), mix(c.z, c.w, f.x), f.y);
      }
    ` + sh.fragmentShader.replace('#include <roughnessmap_fragment>', `
      #include <roughnessmap_fragment>
      vec3 baseFood = diffuseColor.rgb;
      float bread = smoothstep(.32, .58, baseFood.r) * (1. - smoothstep(.39, .65, baseFood.b));
      float charred = 1. - smoothstep(.1, .26, baseFood.r);
      float small = crumb(foodPoint * 146.) - .5;
      float baked = crumb(foodPoint * 29.) - .5;
      float fadeFine = 1. - smoothstep(.006, .035, length(fwidth(foodPoint)));
      float grain = small * fadeFine + .65 * baked;
      diffuseColor.rgb *= vec3(1.) + (bread * vec3(.34,.57,.69) + charred * .89) * grain;
      ${grilling ? `
        // 갈아 만든 고기의 결, 익으면서 녹아드는 지방과 짙어지는 가장자리.
        float fat = smoothstep(.20, .39, grain) * (1. - smoothstep(.15, .8, vCook));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.83, .50, .36), fat * .72);
        diffuseColor.rgb *= 1. + baked * .64;
        float edge = smoothstep(.14, .21, length(foodPoint.xz));
        diffuseColor.rgb *= 1. - edge * smoothstep(.06, .57, vCook) * .29;
      ` : ''}
      roughnessFactor = clamp(roughnessFactor + grain * .27, .29, .82);
    `);
  };
}
