// Local stage assets. All lengths are in metres, with Y up, +Z facing the audience.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const pi = Math.PI;
const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const color = (hex, strength) => new T.Color(hex).multiplyScalar(strength);

// Capture the overhead softboxes, cool work lights and rows of practicals once.
// The reflected strips should be visible even on a curved bell or violin rib.
export function concertProbe(renderer) {
  const room = new T.Scene();
  room.background = new T.Color(0x251715);
  const plane = new T.PlaneGeometry(1, 1);
  const sources = [];
  function card(x, y, z, w, h, tint, strength) {
    const mat = new T.MeshBasicMaterial({ color: color(tint, strength), side: T.DoubleSide });
    const mesh = new T.Mesh(plane, mat);
    sources.push(mat);
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, 1);
    mesh.lookAt(0, 0, 0);
    room.add(mesh);
  }
  card(0, -3, 0, 28, 22, 0xc99463, 0.33);
  card(0, 10, 1, 19, 17, 0xd0e2ff, 0.25);
  for (const side of [-1, 1]) {
    card(side * 11, 4, 1, 7, 11, 0xa27858, 0.78);
    for (const z of [-6, -3, 0, 3, 6]) card(side * 10, 1.3, z, 0.42, 6.4, 0xffdeac, 3.6);
    card(side * 7, 7, -8, 3.1, 1.5, 0xbddafe, 10);
    card(side * 4, 8, 4, 2.6, 1.85, 0xfff2cd, 17);
    card(side * 8, 2, 7, 0.8, 5, 0xffdead, 6.3);
    card(side * 5, 0.1, 10, 8, 0.25, 0xffc685, 4);
  }
  card(0, 3, 10, 3.8, 1.5, 0xffeed7, 5.2);
  for (let i = -8; i <= 8; i++) card(i * 0.92, 2.7, -10, 0.41, 7, 0xffcb8a, 1.9);
  const gen = new T.PMREMGenerator(renderer);
  const result = gen.fromScene(room, 0.022, 0.1, 45);
  gen.dispose();
  plane.dispose();
  for (const m of sources) m.dispose();
  return result.texture;
}

function poolTexture(type) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 192;
  const ctx = cv.getContext('2d');
  const grad = ctx.createRadialGradient(96, 96, 0, 96, 96, 96);
  const stops =
    type === 'bloom'
      ? [
          [0, 1],
          [0.055, 0.65],
          [0.17, 0.24],
          [0.5, 0.055],
          [1, 0],
        ]
      : [
          [0, 1],
          [0.33, 0.7],
          [0.72, 0.17],
          [1, 0],
        ];
  for (const [t, a] of stops) grad.addColorStop(t, 'rgba(255,255,255,' + a + ')');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 192, 192);
  return new T.CanvasTexture(cv);
}

// A recessed positive organ above the percussion row. The three cases sit along
// the arc of the existing shell; each bank has real flue pipes, ranks and carving.
export function buildSalon(scene, CZ, M) {
  const group = new T.Group();
  group.name = 'Walnut gallery · organ and lamps';
  scene.add(group);
  const mat = (hex, roughness, metalness = 0, envMapIntensity = 1) =>
    new T.MeshStandardMaterial({ color: hex, roughness, metalness, envMapIntensity });
  const dark = mat(0x211210, 0.83),
    body = mat(0x512718, 0.53),
    gold = mat(0xdfaf60, 0.27, 0.89, 1.45);
  const fillet = mat(0xb08245, 0.37, 0.91, 1.3),
    lead = mat(0xd1c8b9, 0.284, 0.87, 1.35);
  const tin = mat(0xa88c60, 0.33, 0.87, 1.24),
    flue = mat(0x21191a, 0.62, 0.27),
    silk = mat(0x461925, 0.91);
  const warm = new T.MeshBasicMaterial({ color: color(0xffcd83, 2.55) });
  const lens = new T.MeshBasicMaterial({ color: color(0xffdeac, 5.7) });
  const halo = new T.MeshBasicMaterial({
    map: poolTexture('bloom'),
    color: 0xff9b38,
    transparent: true,
    opacity: 0.47,
    depthWrite: false,
    blending: T.AdditiveBlending,
  });
  const wash = new T.MeshBasicMaterial({
    map: poolTexture('wash'),
    color: 0xff9638,
    transparent: true,
    opacity: 0.13,
    depthWrite: false,
    blending: T.AdditiveBlending,
  });
  const cube = new T.BoxGeometry(1, 1, 1),
    cylinder = new T.CylinderGeometry(1, 1, 1, 20);
  const cone = new T.CylinderGeometry(1, 0.27, 1, 20),
    ball = new T.SphereGeometry(1, 12, 8);
  const plane = new T.PlaneGeometry(1, 1);
  const batches = new Map(),
    profiles = new Map();
  let base = new T.Matrix4();
  function bay(angle, radius) {
    base.makeRotationY(-angle).setPosition(radius * Math.sin(angle), 0, CZ - radius * Math.cos(angle));
  }
  function part(g, m, x, y, z, w, h, d, a = 0) {
    if (!batches.has(g)) batches.set(g, new Map());
    const byMaterial = batches.get(g);
    if (!byMaterial.has(m)) byMaterial.set(m, []);
    const mx = new T.Matrix4()
      .makeRotationZ(a)
      .scale(v(w, h, d))
      .setPosition(x, y, z);
    byMaterial.get(m).push(mx.premultiply(base));
  }
  const box = (m, ...args) => part(cube, m, ...args);
  function arc(m, x, y, z, r, thickness, scaleY = 1) {
    const pts = Array.from({ length: 41 }, (_, i) =>
      v(x + r * Math.cos((i * pi) / 40), y + scaleY * r * Math.sin((i * pi) / 40), z).applyMatrix4(base),
    );
    const tube = new T.TubeGeometry(new T.CatmullRomCurve3(pts), 48, thickness, 7);
    if (!profiles.has(m)) profiles.set(m, []);
    profiles.get(m).push(tube);
  }
  for (const i of [-1, 0, 1]) {
    bay(i * 0.351, 11.98);
    const w = i ? 3.44 : 4.78;
    const seat = i ? 3.98 : 4.32;
    const top = i ? 6.81 : 7.56;
    const h = top - seat,
      r = w / 2 - 0.28;
    box(body, 0, (seat + top) / 2, -0.043, w, h + 0.18, 0.29);
    box(dark, 0, (seat + top) / 2, 0.14, w - 0.34, h, 0.115);
    // The interior arch is dark velvet. The satin pipes stand proud of it.
    const fan = new T.Shape();
    fan.moveTo(-r, 0);
    fan.absarc(0, 0, r, pi, 0, true);
    fan.closePath();
    part(new T.ShapeGeometry(fan, 32), dark, 0, top, 0.155, 1, 0.69, 1);
    arc(body, 0, top, 0.172, r + 0.125, 0.14, 0.69);
    arc(gold, 0, top, 0.293, r + 0.17, 0.037, 0.69);
    arc(fillet, 0, top, 0.303, r + 0.021, 0.024, 0.69);
    for (let a = 0; a <= 24; a++) {
      const phi = (a * pi) / 24;
      part(ball, gold, Math.cos(phi) * (r + 0.096), top + Math.sin(phi) * (r + 0.096) * 0.69, 0.304, 0.038, 0.038, 0.034);
    }
    for (const [dy, d, wOff, m] of [
      [-0.22, 0.18, 0.2, body],
      [-0.34, 0.044, 0.2, fillet],
      [-0.104, 0.053, 0.3, gold],
      [-0.04, 0.081, 0.17, dark],
      [0.015, 0.034, 0.15, gold],
    ]) {
      box(m, 0, seat + dy, 0.204, w + wOff, d, 0.62);
    }
    box(warm, 0, seat - 0.118, 0.521, w - 0.32, 0.015, 0.022);
    for (const side of [-1, 1]) {
      const x = side * (w / 2 - 0.14);
      box(body, x, (top + seat) / 2, 0.204, 0.36, h, 0.35);
      for (let j = -2; j <= 2; j++)
        part(cylinder, j % 2 ? dark : fillet, x + j * 0.065, (top + seat) / 2, 0.386, 0.021, h - 0.32, 0.021);
      for (const k of [0, 1])
        for (const [offset, width, mat] of [
          [0.04, 0.49, fillet],
          [0.113, 0.43, body],
          [0.18, 0.38, gold],
        ]) {
          box(mat, x, (k ? top : seat) + (k ? -1 : 1) * offset, 0.24, width, 0.058, 0.42);
        }
      part(ball, gold, x, top + 0.1, 0.29, 0.103, 0.18, 0.103);
    }
    const count = i ? 15 : 21;
    for (let k = 0; k < count; k++) {
      const s = (k / (count - 1)) * 2 - 1,
        x = s * (r - 0.151);
      const radius = (i ? 0.079 : 0.091) * (1.12 - 0.23 * Math.abs(s));
      const wave = 0.24 + 0.76 * Math.pow(Math.cos(1.38 * pi * s), 2);
      const ph = h - 0.56 + 1.04 * Math.sqrt(1 - s * s) * wave;
      const y = seat + 0.29,
        z = 0.374 + 0.045 * Math.cos(s * 4.1);
      const metal = Math.abs(s) > 0.7 ? tin : lead;
      part(cylinder, metal, x, y + ph * 0.5, z, radius, ph, radius);
      part(cone, metal, x, y - 0.148, z, radius, 0.3, radius);
      part(cylinder, gold, x, y + 0.024, z, radius * 1.07, 0.046, radius * 1.07);
      for (const dy of [ph - 0.026, ph - 0.104]) part(cylinder, fillet, x, y + dy, z, radius * 1.038, 0.021, radius * 1.038);
      box(flue, x, y + 0.16, z + radius * 0.933, radius * 1.17, 0.082, 0.028);
      box(gold, x, y + 0.21, z + radius, radius * 1.23, 0.022, 0.032);
      if (k % 2 === 0) box(gold, x, y + ph + 0.108, 0.212, radius * 0.24, 0.32, radius * 0.2);
    }
    // Central anthem: gilded fan leaves and a small rosette.
    for (let j = -5; j <= 5; j++) {
      const a = j * 0.22,
        x = 0.207 * Math.sin(a),
        y = top + r * 0.69 + 0.09 + 0.207 * Math.cos(a);
      part(ball, fillet, x, y, 0.31, 0.038, 0.19, 0.028, -a);
    }
    part(ball, gold, 0, top + r * 0.69 + 0.102, 0.335, 0.128, 0.132, 0.064);
  }
  // Scalloped fabric panels between the side columns. Small bulbs and the
  // surrounding pool are separate so the material stays readable in a wide shot.
  for (const side of [-1, 1]) {
    for (let n = 0; n < 5; n++) {
      const angle = side * (0.595 + n * 0.168);
      bay(angle, 12.26);
      box(dark, 0, 5.04, -0.044, 1.79, 7.72, 0.138);
      box(silk, 0, 5.03, 0.05, 1.635, 7.57, 0.092);
      for (let j = -6; j <= 6; j++) part(cylinder, M.velvet, j * 0.12, 5.06, 0.106, 0.071, 7.53, 0.086);
      for (const y of [3.13, 6.71, 8.72]) {
        box(body, 0, y, 0.19, 1.92, 0.126, 0.26);
        box(fillet, 0, y + 0.07, 0.22, 1.91, 0.023, 0.24);
      }
      const x = 0.929 * side;
      part(cylinder, body, x, 5, 0.128, 0.163, 7.89, 0.16);
      for (let j = -2; j <= 2; j++) part(cylinder, fillet, x + j * 0.05, 5, 0.282 - 0.012 * j * j, 0.014, 7.69, 0.015);
      for (const y of [1.22, 3.13, 6.71, 8.83]) part(cylinder, gold, x, y, 0.127, 0.195, 0.105, 0.191);
      for (const y of [3.89, 7.45]) {
        box(dark, 0, y, 0.221, 0.23, 0.86, 0.082);
        part(ball, fillet, 0, y - 0.17, 0.345, 0.142, 0.144, 0.117);
        for (const dx of [-0.185, 0, 0.185]) {
          const yy = y + (dx ? 0.015 : 0.185);
          part(cylinder, gold, dx, yy, 0.456, 0.031, 0.43, 0.031);
          part(cone, fillet, dx, yy + 0.184, 0.459, 0.083, 0.092, 0.083);
          part(ball, lens, dx, yy + 0.323, 0.46, 0.054, 0.121, 0.054);
          part(plane, halo, dx, yy + 0.323, 0.536, 1.37, 1.51, 1);
        }
        part(plane, wash, 0, y + 0.55, 0.545, 1.86, 3.37, 1);
      }
    }
  }
  // Faceted upper gallery continues above the acoustic shell in high balcony shots.
  for (let i = -12; i <= 12; i++) {
    bay(i * 0.116, 12.69);
    box(dark, 0, 12, -0.032, 1.51, 6.3, 0.3);
    box(body, 0, 10.27, 0.161, 1.3, 1.9, 0.091);
    box(dark, 0, 10.27, 0.215, 1.155, 1.753, 0.084);
    box(fillet, 0.689, 10.3, 0.22, 0.035, 1.97, 0.041);
    if (i % 2 === 0) {
      part(ball, warm, 0, 9.71, 0.381, 0.054, 0.054, 0.054);
      part(plane, wash, 0, 10.07, 0.435, 1.1, 1.9, 1);
    }
    for (const y of [9.3, 11.24]) {
      box(body, 0, y, 0.124, 1.514, 0.212, 0.396);
      box(gold, 0, y + 0.044, 0.334, 1.51, 0.038, 0.07);
    }
  }
  // Two pairs of velvet legs. The pleats contract around each braided tieback
  // and open out towards the floor. Merge the static panels and trims by material.
  const cloth = [], piping = [];
  const velvet = new T.MeshPhysicalMaterial({
    vertexColors: true, roughness: .9, side: T.DoubleSide, sheen: .73, sheenRoughness: .58,
    sheenColor: new T.Color(0x961737),
  });
  for (const side of [-1,1]) for (const wing of [0,1]) {
    const angle = side * (.616 + wing * .49);
    const length = wing ? 8.42 : 8.18;
    bay(angle, 11.52);
    const panel = new T.PlaneGeometry(1,1,80,52);
    const attr = panel.attributes.position, uv = panel.attributes.uv;
    const colors = [];
    const pleat = (u,t) => {
      const gather = Math.exp(-Math.pow((t-.316)/.178, 2));
      const width = (wing ? 2.37 : 1.88) + t*t*.8 - gather * 1.01;
      const phase = 2*pi * (5.8*u + .081*Math.sin(t*13+2*u) + .16*u*t);
      const fold = Math.cos(phase) + .24*Math.cos(phase*2.02);
      const x = side * (.18 + .2*gather + (u-.5)*width - t*t*.36);
      const y = 1.81 + t*length + .075*fold*Math.pow(1-t, 9);
      const z = (.145-.067*gather)*fold + .13*Math.sin(t*pi) + .18;
      return v(x,y,z);
    };
    for (let i = 0; i < attr.count; ++i) {
      const u = uv.getX(i), t = uv.getY(i);
      const q = pleat(u,t);
      attr.setXYZ(i,q.x,q.y,q.z);
      const tone = color(0x8a1026, .41 + Math.max(0, q.z) * 1.7);
      colors.push(tone.r,tone.g,tone.b);
    }
    panel.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    panel.computeVertexNormals();
    cloth.push(panel.applyMatrix4(base));
    const cord = (points, radius) => {
      const line = new T.CatmullRomCurve3(points);
      piping.push(new T.TubeGeometry(line,points.length*2,radius,6).applyMatrix4(base));
    };
    for (const edge of [0,.022]) {
      cord(Array.from({length:53},(_,i)=>pleat(edge,i/52)),edge ? .008 : .014);
    }
    for (const y of [0,.052]) {
      cord(Array.from({length:13},(_,i)=>{
        const u = i/12;
        const pt = pleat(u,.316);
        return v(pt.x,pt.y + y - .095*Math.sin(pi*u),.36+.058*Math.sin(pi*u));
      }), .025);
    }
    const bob = pleat(.32,.316);
    cord([v(bob.x,bob.y-.05,.406),v(bob.x-side*.064,bob.y-.2,.46),v(bob.x-side*.1,bob.y-.45,.5)],.015);
    const tip = new T.CylinderGeometry(.036,.088,.228,14).translate(bob.x-side*.1,bob.y-.56,.5);
    piping.push(tip.applyMatrix4(base));
  }
  const drapes = new T.Mesh(mergeGeometries(cloth),velvet);
  drapes.receiveShadow = true;
  scene.add(drapes,new T.Mesh(mergeGeometries(piping),fillet));
  // Footlights, chamfered stage trim and a dim aisle leading up to the stage.
  base.identity();
  for (let i = -24; i <= 24; i++) {
    const x = i * 0.54,
      z = 2.45 - 0.85 * (x / 13.5) ** 2;
    box(dark, x, 0.665, z, 0.471, 0.395, 0.024);
    box(body, x, 0.662, z + 0.019, 0.418, 0.326, 0.015);
    if (i % 3 === 0) box(warm, x, 0.887, z + 0.042, 0.195, 0.021, 0.043);
  }
  for (let j = 0; j < 14; j++) {
    const z = 4.74 + j * 1.05,
      y = Math.max(0, (z - 5) * 0.3) + 0.01;
    for (const side of [-1, 1]) {
      box(dark, 0.615 * side, y + 0.103, z, 0.116, 0.2, 0.83);
      box(warm, 0.615 * side, y + 0.213, z, 0.039, 0.022, 0.217);
    }
  }
  for (const [g, sets] of batches)
    for (const [m, transforms] of sets) {
      const mesh = new T.InstancedMesh(g, m, transforms.length);
      transforms.forEach((mx, i) => mesh.setMatrixAt(i, mx));
      mesh.receiveShadow = !m.isMeshBasicMaterial;
      group.add(mesh);
    }
  for (const [m, parts] of profiles) {
    const mesh = new T.Mesh(mergeGeometries(parts), m);
    parts.forEach((g) => g.dispose());
    group.add(mesh);
  }
  // The visible haze is strongest along the beam axis and vanishes close
  // to the camera. A single mesh covers all four overhead light paths.
  const haze = new T.ShaderMaterial({
    transparent: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
    uniforms: { power: { value: 1 } },
    vertexShader: `
      varying vec3 normalView;
      varying vec3 eye;
      varying vec2 coord;
      void main(){
        vec4 mv = modelViewMatrix*vec4(position,1.0);
        eye = -mv.xyz; normalView = normalMatrix*normal; coord = uv;
        gl_Position = projectionMatrix*mv;
      }
    `,
    fragmentShader: `
      varying vec3 normalView;
      varying vec3 eye;
      varying vec2 coord;
      uniform float power;
      void main(){
        float axis = max(0.,dot(normalize(normalView),normalize(eye)));
        float fade = smoothstep(.0,.34,coord.y)*(1.-smoothstep(.79,1.,coord.y));
        float fog = pow(axis,2.65)*fade*smoothstep(1.,6.,length(eye));
        gl_FragColor = vec4(vec3(1.,.79,.56),fog*power*.046);
      }
    `,
  });
  const beams = [],
    dustPositions = [];
  for (const side of [-1, 1])
    for (const outer of [false, true]) {
      const start = v(side * (outer ? 10.2 : 6.81), 10.6, outer ? -7.2 : -4.6);
      const end = v(side * (outer ? 6.12 : 1.64), 1, outer ? -2.08 : -0.12);
      const beam = new T.CylinderGeometry(0.263, 1.99, end.distanceTo(start), 40, 1, true);
      beam.applyQuaternion(new T.Quaternion().setFromUnitVectors(v(0, 1, 0), start.clone().sub(end).normalize()));
      beam.translate(...start.clone().lerp(end, 0.5).toArray());
      beams.push(beam);
      for (let i = 1; i <= 95; i++) {
        const t = 0.14 + 0.84 * ((i * 0.618) % 1),
          q = end.clone().lerp(start, t);
        const r = (1.63 - 1.28 * t) * Math.sqrt((i * 0.37) % 1);
        dustPositions.push(q.x + Math.cos(2.4 * i) * r, q.y, q.z + Math.sin(2.4 * i) * r);
      }
    }
  group.add(new T.Mesh(mergeGeometries(beams), haze));
  beams.forEach((g) => g.dispose());
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(dustPositions, 3));
  const dust = new T.Points(
    geo,
    new T.PointsMaterial({
      color: 0xffdfa3,
      map: wash.map,
      size: 0.052,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      opacity: 0.25,
    }),
  );
  group.add(dust);
  return {
    update(time, power) {
      dust.position.set(0.21 * Math.sin(time * 0.32), 0.235 * Math.sin(time * 0.25), 0.11 * Math.cos(time * 0.21));
      dust.material.opacity = 0.25 * power;
      haze.uniforms.power.value = power;
    },
  };
}

// Each stage tier has its own UV origin, but the actual chair and stand
// positions are known. Bake their soft occlusion in the same X/Z plane as
// the stage floor. This avoids per-seat transparent draw calls and z fighting.
export function finishStage(stageTop, musicians, CZ) {
  const loader = new T.TextureLoader();
  const floor = (name, srgb = false, onLoad) => {
    const texture = loader.load(new URL('./' + name, import.meta.url).href, onLoad);
    texture.wrapS = texture.wrapT = T.RepeatWrapping;
    texture.repeat.set(0.344, 0.344);
    texture.anisotropy = 8;
    if (srgb) texture.colorSpace = T.SRGBColorSpace;
    return texture;
  };
  // Keep the generated board texture until the albedo image is ready.
  floor('oak.jpg', true, (texture) => {
    stageTop.map.dispose();
    stageTop.map = texture;
  });
  stageTop.color.set(0x99785b);
  stageTop.normalMap = floor('oak-normal.jpg');
  stageTop.normalScale.set(0.49, 0.49);
  stageTop.roughnessMap = floor('oak-rough.jpg');
  stageTop.roughness = 0.84;
  stageTop.envMapIntensity = 0.84;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 1536;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, 1536, 1536);
  ctx.translate(768, 768);
  ctx.scale(48, 48);
  const falloff = ctx.createRadialGradient(0, CZ, 5.5, 0, CZ, 12.4);
  falloff.addColorStop(0, 'rgba(0,0,0,0)');
  falloff.addColorStop(0.63, 'rgba(0,0,0,.23)');
  falloff.addColorStop(1, 'rgba(0,0,0,.82)');
  ctx.fillStyle = falloff;
  ctx.fillRect(-16, -16, 32, 32);
  function oval(x, z, w, h, density) {
    ctx.save();
    ctx.translate(x, z);
    ctx.scale(w, h);
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    grad.addColorStop(0, 'rgba(0,0,0,' + density + ')');
    grad.addColorStop(0.42, 'rgba(0,0,0,' + density * 0.66 + ')');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
  for (const m of musicians) {
    if (!m.g.visible || m.kind === 'conductor') continue;
    const { x, z } = m.g.position;
    ctx.save();
    ctx.translate(x, z);
    ctx.rotate(-m.g.rotation.y);
    oval(0, 0.11, 0.79, 0.81, 0.71);
    if (m.chair) {
      oval(0, -0.15, 0.47, 0.52, 0.81);
      for (const i of [-1, 1]) for (const j of [-1, 1]) oval(i * 0.204, j * 0.193, 0.115, 0.129, 0.96);
      oval(0, 0.76, 0.31, 0.285, 0.87);
    }
    for (const i of [-1, 1]) oval(i * 0.14, m.p.stand ? 0.06 : 0.47, 0.154, 0.267, 0.86);
    ctx.restore();
  }
  for (const [x, z, w, h] of [
    [0, CZ, 0.93, 0.96],
    [-7.05, 0.03, 1.9, 1.21],
    [6.46, 0.96, 0.94, 0.63],
    [0.7, -8.8, 2, 1],
    [3.9, -8.6, 1.39, 0.92],
    [-8.65, -4.82, 1.12, 0.88],
    [8.68, -4.5, 1.02, 0.72],
  ])
    oval(x, z, w, h, 0.89);
  for (const radius of [4.9, 6.9, 8.8, 12.1]) {
    for (let k = 0; k < 8; k++) {
      ctx.beginPath();
      ctx.arc(0, CZ, radius, -pi - 0.119, 0.119);
      ctx.strokeStyle = 'rgba(0,0,0,.106)';
      ctx.lineWidth = 0.042 + k * 0.078;
      ctx.stroke();
    }
  }
  const texture = new T.CanvasTexture(cv);
  texture.flipY = false;
  texture.anisotropy = 4;
  stageTop.onBeforeCompile = (shader) => {
    shader.uniforms.contact = { value: texture };
    shader.vertexShader =
      'varying vec2 floorAnchor;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n floorAnchor=position.xz/32.+.5;');
    shader.fragmentShader =
      'varying vec2 floorAnchor;uniform sampler2D contact;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        'outgoingLight*=texture2D(contact,floorAnchor).rgb;\n#include <opaque_fragment>',
      );
  };
}
