// Shared landscape materials for the round, closest-to-pin and putting scenes.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const textures = new Map();
function texture(name, data = false) {
  if (textures.has(name)) return textures.get(name);
  const url = new URL('./nature/' + name + '.webp', import.meta.url).href;
  const map = new THREE.TextureLoader().load(url);
  map.userData.sharedLandscape = true;
  if (data) {
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = 8;
  } else {
    map.colorSpace = THREE.SRGBColorSpace;
  }
  textures.set(name, map);
  return map;
}

// Each panorama keeps the upper 5/8 of the original sphere. The playable
// terrain extends below the horizon, so the lower part needn't be downloaded.
const skies = {
  links: ['red_hill_curve', 0.539, 1.12],
  pines: ['limpopo_golf_course', 0.395, 1.12],
  canyon: ['kiara_8_sunset', 0.548, 1.45],
  alpine: ['alps_field', 0.338, 1.14],
  blossom: ['kloppenheim_06_puresky', 0.499, 1.48],
  putting: ['alps_field', 0.479, 1.35],
};
export function panorama(parent, course) {
  const [name, turn, gain] = skies[course] || skies.pines;
  // Course rotation is reused by the water reflection shader.
  const map = texture(name);
  map.wrapS = THREE.RepeatWrapping;
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: true,
    uniforms: { pano: { value: map }, turn: { value: turn }, gain: { value: gain },
      elevation: { value: course === 'alpine' || course === 'putting' ? 1.55 : 1.23 } },
    vertexShader: `
      varying vec3 direction;
      void main() {
        direction = position;
        vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
        gl_Position = p.xyww;
      }`,
    fragmentShader: `
      uniform sampler2D pano;
      uniform float turn, gain, elevation;
      varying vec3 direction;
      void main() {
        vec3 d = normalize(direction * vec3(1., elevation, 1.));
        vec2 uv = vec2(turn - atan(d.x, d.z) / 6.2831853, .2 + asin(d.y) * .50929582);
        vec4 sampleSky = texture2D(pano, uv);
        vec3 gradient = mix(vec3(.78,.84,.91), vec3(.14,.35,.69), smoothstep(.0,.72,d.y));
        vec3 distant = mix(gradient, sampleSky.rgb * gain, sampleSky.a);
        float haze = .27 * (1. - smoothstep(-.03,.26,d.y));
        distant = mix(distant, vec3(.60,.72,.79), haze);
        gl_FragColor = vec4(distant, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const sky = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), mat);
  sky.frustumCulled = false;
  sky.renderOrder = -100;
  parent.add(sky);
  return sky;
}

// Keep course-specific masks, pin cutout and baked shade. Sample measured
// ground detail in metres, so grain size remains constant on every hole.
export function enhanceTurf(mat) {
  const patch = mat.onBeforeCompile;
  const key = mat.customProgramCacheKey();
  const grass = texture('leafy_grass', true);
  const sand = texture('sand_02', true);
  mat.customProgramCacheKey = () => key + '-landscape-1';
  mat.onBeforeCompile = (sh, renderer) => {
    patch.call(mat, sh, renderer);
    sh.uniforms.uGrass = { value: grass };
    sh.uniforms.uSand = { value: sand };
    sh.vertexShader = 'varying vec2 turfCoord; varying float turfHeight;\n' + sh.vertexShader.replace('#include <project_vertex>',
      '#include <project_vertex>\nturfCoord = (modelMatrix * vec4(transformed, 1.)).xz; turfHeight = transformed.y;');
    sh.fragmentShader = 'varying vec2 turfCoord; varying float turfHeight; uniform sampler2D uGrass, uSand;\n' +
      sh.fragmentShader.replace('#include <roughnessmap_fragment>', `
        #include <roughnessmap_fragment>
        vec3 turfBase = diffuseColor.rgb;
        float lawn = smoothstep(.95, 1.27, turfBase.g / max(.01, turfBase.r));
        float cut = smoothstep(.10, .28, turfBase.g);
        vec2 rotated = mat2(.8, -.6, .6, .8) * turfCoord;
        float meadow = texture2D(uGrass, turfCoord * .067).g;
        float blade = texture2D(uGrass, rotated * .375).g;
        float fine = texture2D(uGrass, turfCoord * 1.74).g;
        float dust = texture2D(uSand, rotated * .46).g;
        float ripple = texture2D(uSand, turfCoord * vec2(.43, 2.3)).g;
        float grassValue = (meadow - .47) * .61 + (blade - .47) * mix(1.55, .73, cut) + (fine - .47) * 1.63;
        float sandValue = (dust - .31) * 1.45 + (ripple - .31) * 1.07;
        // Project strata onto dry sandstone faces rather than stretching the horizontal sand.
        vec2 cliffUv = vec2(turfCoord.x + .74 * turfCoord.y, turfHeight + .9 * meadow);
        float bed = texture2D(uSand, cliffUv * vec2(.11, .59)).g;
        float cliff = 1. - smoothstep(.28, .75, inverseTransformDirection(normalize(vNormal), viewMatrix).y);
        sandValue += cliff * ((bed - .32) * 2.1 + .105 * sin(cliffUv.y * 7.) - .12);
        float shade = clamp(1. + mix(sandValue, grassValue, lawn), .56, 1.62);
        vec3 green = turfBase * vec3(.78, .67, .69);
        green = mix(green, vec3(dot(green, vec3(.21,.72,.07))), .115);
        green *= mix(vec3(.93,.96,.94),vec3(1.15,1.03,.81),smoothstep(.34,.61,meadow));
        diffuseColor.rgb = mix(turfBase * vec3(.97,.94,.95), green, lawn) * shade;
        roughnessFactor = clamp(roughnessFactor - .09 * (shade - .8), .68, 1.);
      `);
  };
  return mat;
}

// Two planes preserve volume through the orbit camera. The alpha-tested
// canopy and branches come from orthographic Blender renders of real trees.
const plants = {
  tallpine: ['fir', 16.2, .43, .02],
  pine: ['fir', 12.6, .48, .02],
  fir: ['fir', 11.2, .49, .02],
  redpine: ['birch', 10.3, .72, .03],
  oak: ['oak', 8.8, 1.02, .02],
  canopy: ['canopy', 8.1, 1.35, .02],
  cherry: ['blossom', 6.7, 1.39, .02],
  shrub: ['dune', 1.01, 1.54, .18],
  tuft: ['meadow', .73, 2.01, .14],
  grass: ['tuft', .16, 2.18, .10],
  gorse: ['oak', 2.06, 1.47, .46]
};
export function addGrove(parent, kind, entries) {
  if (!plants[kind] || !entries.length) return null;
  const [name, height, ratio, bury] = plants[kind];
  const layer = new THREE.PlaneGeometry(1, 1).translate(0, .5 - bury, 0);
  const geo = mergeGeometries([layer, layer.clone().rotateY(Math.PI / 2)]);
  const mat = new THREE.MeshBasicMaterial({
    map: texture(name), alphaTest: .29, side: THREE.DoubleSide, fog: true,
  });
  const trees = new THREE.InstancedMesh(geo, mat, entries.length);
  const o = new THREE.Object3D();
  const c = new THREE.Color();
  const straw = new THREE.Color(1.48, 1.14, .56), leaf = new THREE.Color(.87, 1.42, .76);
  entries.forEach((t, i) => {
    const h = height * t.s;
    const r = t.r ?? t.rot;
    const cool = (t.tint * 7.45) % 1;
    o.position.set(t.x, t.y - .04, t.z);
    o.rotation.y = r;
    o.scale.set(h * ratio * (.9 + .21 * cool), h, h * ratio * (.87 + .25 * t.tint));
    o.updateMatrix();
    trees.setMatrixAt(i, o.matrix);
    const light = (.82 + t.tint * .64) * (name === 'blossom' ? 1.34 : name === 'dune' ? 3.3 : 1.5);
    c.setRGB(1.12 - .32 * cool, 1.0, .84 + .32 * cool).multiplyScalar(light);
    if (kind === 'tuft') c.multiply(straw);
    if (kind === 'grass' || kind === 'shrub') c.multiply(leaf);
    trees.setColorAt(i, c);
  });
  trees.name = kind;
  parent.add(trees);
  return trees;
}

// Animated normal maps perturb the reflected environment. The view vector
// controls how much of the lake bed is visible from each camera height.
export function reflectSky(water, sky) {
  water.customProgramCacheKey = () => 'golf-water-v1';
  water.onBeforeCompile = sh => {
    const u = sky.material.uniforms;
    sh.uniforms.horizon = u.pano;
    sh.uniforms.seaTurn = u.turn;
    sh.uniforms.seaLift = u.elevation;
    sh.fragmentShader = 'uniform sampler2D horizon; uniform float seaTurn, seaLift;\n' +
      sh.fragmentShader.replace('#include <opaque_fragment>', `
        vec3 eye = normalize(vViewPosition);
        vec3 ray = inverseTransformDirection(reflect(-eye, normal), viewMatrix);
        ray.y = abs(ray.y) * seaLift;
        ray = normalize(ray);
        vec2 uvSky = vec2(seaTurn - atan(ray.x,ray.z) / 6.2831853, .2 + asin(ray.y) * .50929582);
        vec4 skyColor = texture2D(horizon, uvSky);
        float edge = pow(1. - max(0., dot(normal, eye)), 4.);
        vec3 pool = vec3(.012, .048, .065) + .54 * outgoingLight;
        outgoingLight = mix(pool, skyColor.rgb * vec3(.76,.91,1.04), skyColor.a * (.19 + .69 * edge));
        #include <opaque_fragment>
      `);
  };
}
