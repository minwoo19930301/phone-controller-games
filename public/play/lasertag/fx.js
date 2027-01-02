// 카메라 속 사람에게 입히는 빛: 총구 빛이 옷에 닿는 것, 보호막, 다운 표시, 불꽃과 연기.
// 모두 화면 좌표(CSS px)이고, 매 장면 추적 상자와 윤곽을 받아 몸에 붙어 움직입니다.
import * as THREE from 'three';

const PEOPLE = 4, SPARKS = 96, PUFFS = 18, MAN = 1.7;
const COMMON = `
precision highp float;
float hash(vec2 p){ p = fract(p * vec2(234.34, 435.345)); p += dot(p, p + 34.23); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }`;

const BODY = `${COMMON}
varying vec2 vS, vB;
uniform sampler2D cam, mask;
uniform vec4 camMap;
uniform vec3 color, beam, sceneTint;
uniform vec2 at, foot, cell;
uniform float px, lock, safe, down, flash, burn, armour, age, t, level, grain, tilt;
float M(vec2 p){ return texture2D(mask, p).r; }
// 벌집 무늬 선: 0 칸 안 · 1 선
float hexa(vec2 p){ const vec2 s = vec2(1., 1.7320508); vec4 c = floor(vec4(p, p - vec2(.5, 1.)) / s.xyxy) + .5; vec4 h = vec4(p - c.xy * s, p - (c.zw + .5) * s);
  vec2 q = abs(dot(h.xy, h.xy) < dot(h.zw, h.zw) ? h.xy : h.zw); float d = max(dot(q, s * .5), q.x); return smoothstep(.40, .485, d); }
void main(){
  vec2 e = cell;
  float m = M(vB), wide = 0.;
  for (int i = 0; i < 8; i++) { float a = float(i) * .7853982; wide += M(vB + vec2(cos(a), sin(a)) * e * 2.3); }
  wide = wide / 8.;
  vec2 g = vec2(M(vB + vec2(e.x * 1.5, 0.)) - M(vB - vec2(e.x * 1.5, 0.)), M(vB + vec2(0., e.y * 1.5)) - M(vB - vec2(0., e.y * 1.5)));
  float body = smoothstep(.34, .66, m), rim = body * (1. - smoothstep(.5, .97, wide)), halo = (1. - body) * smoothstep(.04, .6, wide);
  vec3 src = texture2D(cam, vS * camMap.xy + camMap.zw).rgb;
  vec3 n = normalize(vec3(-g * 1.3, .55));
  vec2 rel = (vS - at) / px;
  float d = length(rel);
  vec3 add = vec3(0.); float cover = 0.;

  // 총구 빛이 옷에 닿아 그 옷 색 그대로 밝아집니다.
  float lit = max(dot(n, normalize(vec3(-rel, .28))), 0.) / (1. + d * d * 11.);
  add += (src * 1.5 + .05) * beam * flash * lit * body * 2.3;
  add += beam * flash * .10 * halo / (1. + d * d * 5.);
  // 맞은 자리의 달궈진 점
  float hot = exp(-d * d * 420.);
  add += (beam * .7 + .5) * burn * hot * body;

  // 보호막: 맞은 곳에서 물결처럼 번지고 윤곽에서 진해집니다.
  vec2 hp = (vS - foot) / px * 19.;
  float line = hexa(hp + g * 1.2), ring = exp(-pow((d - age * 2.5) / .10, 2.)), near = exp(-d * 3.4);
  float sheen = .55 + .45 * dot(n, normalize(vec3(-.4, -.7, .6)));
  float cell = (line * (.42 * near + .62 * ring) + ring * .20 + near * .10) * sheen + rim * rim * (.34 + .4 * ring);
  float a1 = armour * body * cell;
  add += mix(color, vec3(1.), .12 + .38 * ring + .3 * near) * a1; cover = max(cover, a1 * .5);
  add += color * armour * halo * halo * .30;
  // 부활 직후: 옅은 막이 계속 둘러 있습니다.
  float sweep = smoothstep(.86, 1., sin(hp.y * .32 - t * 3.2) * .5 + .5);
  float a2 = safe * body * (rim * .85 + line * (.10 + .34 * sweep) + .03);
  add += mix(color, vec3(.75, .95, 1.), .55) * a2; cover = max(cover, a2 * .35);
  add += color * safe * halo * .16;
  // 겨눈 사람의 윤곽
  add += mix(color, vec3(1.), .18) * lock * (rim * rim * .5 + halo * halo * .16);
  // 다운: 옷이 꺼진 색으로 가라앉고 가는 주사선이 흐릅니다.
  if (down > 0.) {
    float grey = dot(src, vec3(.3, .59, .11)), scan = .5 + .5 * sin(vS.y * 2.1 - t * 6.), tear = step(.985, noise(vec2(t * 7., floor(vS.y / 9.))));
    vec3 off = mix(vec3(grey), sceneTint * grey, .6) * .46 + color * (.05 + .05 * scan) + color * .3 * tear;
    float k = down * body * .86;
    add = mix(add, off * k + color * rim * .42 * down, step(.001, k)); cover = max(cover, k);
    // 발밑 바닥의 고리(몸이 가립니다)
    vec2 q = vec2(vS.x - foot.x, (vS.y - foot.y) / tilt) / px;
    float r = length(q), arc = step(0., sin(atan(q.y, q.x) * 6. + t * 1.4) + .35);
    float ground = (exp(-pow((r - .46) / .014, 2.)) + .75 * arc * exp(-pow((r - .54) / .02, 2.)) + .13 * smoothstep(.46, .1, r)) * (1. - body);
    add += color * ground * down * .9; cover = max(cover, ground * down * .3);
  }
  float dim = mix(1.18, .92, level);
  add *= mix(.42, 1., smoothstep(.17, .23, vB.y)); // 얼굴은 알아볼 수 있게 옅게
  // 이미 밝은 살갗이나 흰 옷은 카메라처럼 천천히 하얘집니다.
  add *= 1. - .62 * dot(src, vec3(.3, .59, .11)) * (1. - down);
  add = add * dim * (1. + (hash(floor(vS * 1.5) + fract(t) * 61.) - .5) * grain * 5.);
  gl_FragColor = vec4(add, clamp(cover, 0., 1.));
}`;
const BODY_V = `varying vec2 vS, vB; uniform vec4 quad, rect; void main(){ vec2 p = quad.xy + position.xy * quad.zw; vS = p; vB = (p - rect.xy) / rect.zw; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0., 1.); }`;

export function createFx() {
  const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(0, 1, 0, 1, -1, 1);
  const unit = new THREE.PlaneGeometry(1, 1); unit.translate(0.5, 0.5, 0);
  let cam = null, camSeq = -1, camEl = null;
  const premult = { transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, side: THREE.DoubleSide };

  const bodies = Array.from({ length: PEOPLE }, () => {
    const masks = new Map(); // 윤곽 크기(폭×높이)마다 하나
    const maskFor = (m) => { const k = m.w * 1000 + m.h; let x = masks.get(k); if (!x) { x = new THREE.DataTexture(new Uint8Array(m.w * m.h), m.w, m.h, THREE.RedFormat); x.minFilter = x.magFilter = THREE.LinearFilter; x.unpackAlignment = 1; masks.set(k, x); } return x; };
    const u = (v) => ({ value: v });
    const mat = new THREE.ShaderMaterial({ ...premult, vertexShader: BODY_V, fragmentShader: BODY, uniforms: {
      cam: u(null), mask: u(maskFor({ w: 40, h: 72 })), cell: u(new THREE.Vector2(1 / 40, 1 / 72)), camMap: u(new THREE.Vector4()), color: u(new THREE.Vector3()), beam: u(new THREE.Vector3(1, 1, 1)), sceneTint: u(new THREE.Vector3(1, 1, 1)),
      at: u(new THREE.Vector2()), foot: u(new THREE.Vector2()), px: u(100), lock: u(0), safe: u(0), down: u(0), flash: u(0), burn: u(0), armour: u(0), age: u(9), t: u(0), level: u(1), grain: u(0), tilt: u(0.4),
      quad: u(new THREE.Vector4()), rect: u(new THREE.Vector4())
    } });
    const mesh = new THREE.Mesh(unit, mat); mesh.frustumCulled = false; mesh.visible = false; scene.add(mesh);
    return { mesh, u: mat.uniforms, masks, maskFor };
  });

  // 연기: 장소의 빛을 받는 부드러운 덩이
  const puffMat = new THREE.ShaderMaterial({ ...premult,
    vertexShader: `attribute vec4 spot; attribute vec4 look; varying vec2 vP; varying vec4 vL; void main(){ vP = position.xy * 2. - 1.; vL = look; gl_Position = projectionMatrix * modelViewMatrix * vec4(spot.xy + vP * spot.z, 0., 1.); }`,
    fragmentShader: `${COMMON} varying vec2 vP; varying vec4 vL; uniform vec3 air; void main(){ float r = length(vP); if (r > 1.) discard; float n = noise(vP * 2.3 + vL.y * 17.) * .6 + noise(vP * 5.1 - vL.y * 9.) * .4; float a = vL.x * smoothstep(1., .15, r + (n - .5) * .7) * (.35 + .75 * n); vec3 c = air * (.75 + .5 * n); gl_FragColor = vec4(c * a, a); }`,
    uniforms: { air: { value: new THREE.Vector3(0.6, 0.6, 0.6) } } });
  const puffGeo = new THREE.InstancedBufferGeometry(); puffGeo.index = unit.index; puffGeo.setAttribute('position', unit.attributes.position);
  const spot = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 4), 4), look = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 4), 4);
  puffGeo.setAttribute('spot', spot); puffGeo.setAttribute('look', look); puffGeo.instanceCount = 0;
  const puffMesh = new THREE.Mesh(puffGeo, puffMat); puffMesh.frustumCulled = false; scene.add(puffMesh);

  // 불꽃: 노출 시간만큼 늘어진 밝은 줄
  const sparkMat = new THREE.ShaderMaterial({ ...premult,
    vertexShader: `attribute vec4 seg; attribute vec4 tone; varying vec2 vP; varying vec4 vC; void main(){ vec2 d = seg.zw - seg.xy; float l = max(length(d), .001); vec2 n = d / l, s = vec2(-n.y, n.x); float w = tone.w; vP = position.xy * 2. - 1.; vC = vec4(tone.rgb, 1.); vec2 p = mix(seg.xy - n * w, seg.zw + n * w, position.x) + s * vP.y * w; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0., 1.); }`,
    fragmentShader: `varying vec2 vP; varying vec4 vC; void main(){ float a = exp(-vP.y * vP.y * 4.5) * smoothstep(1., .55, abs(vP.x)); vec3 c = vC.rgb * a + vec3(1.) * max(vC.r, max(vC.g, vC.b)) * .7 * exp(-vP.y * vP.y * 26.) * a; gl_FragColor = vec4(c, a * .25); }` });
  const sparkGeo = new THREE.InstancedBufferGeometry(); sparkGeo.index = unit.index; sparkGeo.setAttribute('position', unit.attributes.position);
  const seg = new THREE.InstancedBufferAttribute(new Float32Array(SPARKS * 4), 4), tone = new THREE.InstancedBufferAttribute(new Float32Array(SPARKS * 4), 4);
  sparkGeo.setAttribute('seg', seg); sparkGeo.setAttribute('tone', tone); sparkGeo.instanceCount = 0;
  const sparkMesh = new THREE.Mesh(sparkGeo, sparkMat); sparkMesh.frustumCulled = false; sparkMesh.renderOrder = 2; scene.add(sparkMesh);

  const sparks = [], puffs = [], hits = new Map(); // track.id -> { pin, at, armour }
  const tmp = new THREE.Color();
  const rand = (a, b) => a + (b - a) * Math.random();

  // 빔이 몸에 닿은 순간. pin: 몸에 붙은 자리(pinTo), power: 무기 세기
  function impact(id, pin, hex, power, now) {
    const h = hits.get(id) || { armourAt: -9e9 };
    Object.assign(h, { pin, at: now, power, beam: tmp.set(hex).clone() });
    hits.set(id, h);
    const n = Math.min(SPARKS - sparks.length, Math.round(12 + 13 * power));
    for (let i = 0; i < n; i++) {
      const a = rand(-Math.PI, Math.PI), v = rand(0.5, 3.4) * (0.7 + power * 0.4);
      sparks.push({ id, pin, free: false, x: 0, y: 0, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.8 - 0.7, born: now + rand(0, 25), life: rand(170, 480), size: rand(0.004, 0.009), warm: Math.random() });
    }
    for (let i = 0; i < Math.round(2 + 2 * power); i++) {
      if (puffs.length >= PUFFS) puffs.shift();
      puffs.push({ id, pin, x: 0, y: 0, free: false, vx: rand(-0.12, 0.12), vy: rand(-0.42, -0.2), born: now + rand(0, 140), life: rand(650, 1150), size: rand(0.05, 0.09), seed: Math.random(), thick: rand(0.16, 0.3) });
    }
  }
  // 큰 화면이 맞았다고 알려 준 순간: 보호막이 맞은 자리에서 번집니다.
  function armour(id, now) { const h = hits.get(id); if (h) h.armourAt = now; }

  function busy(now, people) {
    return sparks.length > 0 || puffs.length > 0 || [...hits.values()].some((h) => now - h.at < 900 || now - h.armourAt < 900) || people.some((p) => p.lock || p.safe || p.down);
  }

  // s: { people, source, seq, map, W, H, shift, field, level }
  function update(now, dt, s) {
    if (camera.right !== s.W || camera.bottom !== s.H) { camera.right = s.W; camera.top = 0; camera.bottom = s.H; camera.updateProjectionMatrix(); }
    const byId = new Map(s.people.map((p) => [p.id, p]));
    const grain = s.field ? s.field.grain : 0.02, level = s.level;
    let need = false;
    bodies.forEach((b, i) => {
      const p = s.people[i];
      b.mesh.visible = false;
      if (!p || !p.mask) return;
      const h = hits.get(p.id), since = h ? now - h.at : 9e9, wave = h ? (now - h.armourAt) / 1000 : 9;
      const flash = h ? h.power * (since < 40 ? 1 : Math.exp(-(since - 40) / 75)) : 0, burn = h ? Math.exp(-since / 330) : 0, shell = wave < 0.62 ? Math.min(1, (0.62 - wave) / 0.4) : 0;
      if (!(p.lock || p.safe || p.down || flash > 0.01 || burn > 0.02 || shell > 0)) return;
      b.mesh.visible = true;
      const u = b.u, r = p.mask.rect, pad = Math.max(0.03 * p.tall, (p.down ? 0.44 : 0.4) * p.tall - r.w / 2), px = p.tall / MAN;
      const mask = b.maskFor(p.mask); mask.image.data.set(p.mask.data); mask.needsUpdate = true; b.u.mask.value = mask;
      // 윤곽 빛의 굵기는 몸 크기를 따릅니다. 진짜 몸 모양이면 더 가늘게 둘러도 됩니다.
      const thin = p.mask.sharp ? 0.0105 : 0.0165; b.u.cell.value.set(thin * p.tall / r.w, thin * p.tall / r.h);
      u.rect.value.set(r.x, r.y, r.w, r.h);
      u.quad.value.set(r.x - pad, r.y - r.h * 0.03, r.w + pad * 2, r.h * (p.down ? 1.12 : 1.06));
      tmp.set(p.color); u.color.value.set(tmp.r ** 0.4545, tmp.g ** 0.4545, tmp.b ** 0.4545);
      if (h) { u.beam.value.set(h.beam.r ** 0.4545, h.beam.g ** 0.4545, h.beam.b ** 0.4545); u.at.value.set(p.x + p.w / 2 + h.pin.u * p.tall, p.y + h.pin.v * p.tall); }
      u.foot.value.set(p.x + p.w / 2, p.y + p.tall * 0.985);
      u.px.value = px; u.tilt.value = Math.min(0.62, 1.4 / Math.hypot(1.4, p.dist || 4));
      u.lock.value = p.lock || 0; u.safe.value = p.safe || 0; u.down.value = p.down || 0;
      u.flash.value = flash; u.burn.value = burn; u.armour.value = shell; u.age.value = wave;
      u.t.value = now / 1000 % 1000; u.level.value = level; u.grain.value = grain;
      if (s.field) u.sceneTint.value.set(...s.field.tint);
      const m = s.map; // 화면 좌표 → 카메라 그림(0~1, 위아래 뒤집힘). m: 화면에서 카메라 그림 전체가 놓인 자리
      if (m.mirrored) u.camMap.value.set(-1 / m.w, -1 / m.h, 1 + m.x / m.w, 1 + m.y / m.h); else u.camMap.value.set(1 / m.w, -1 / m.h, -m.x / m.w, 1 + m.y / m.h);
      need = true;
    });
    if (need && s.source) {
      if (camEl !== s.source) { cam?.dispose(); camEl = s.source; cam = new THREE.Texture(camEl); cam.minFilter = cam.magFilter = THREE.LinearFilter; cam.generateMipmaps = false; camSeq = -1; }
      if (camSeq !== s.seq) { camSeq = s.seq; cam.needsUpdate = true; }
      for (const b of bodies) b.u.cam.value = cam;
    }
    // 불꽃과 연기는 몸에서 떨어지면 그 장소에 남습니다(카메라가 돈 만큼 같이 밀립니다).
    let n = 0;
    for (let i = sparks.length - 1; i >= 0; i--) {
      const q = sparks[i], a = now - q.born;
      if (a > q.life) { sparks.splice(i, 1); continue; }
      const p = byId.get(q.id);
      if (!q.free) {
        if (p) { q.x = p.x + p.w / 2 + q.pin.u * p.tall; q.y = p.y + q.pin.v * p.tall; q.px = p.tall / MAN; } else if (!q.px) { sparks.splice(i, 1); continue; }
        if (a < 0) continue;
        q.free = true;
      } else { q.x += s.shift.x; q.y += s.shift.y; }
      q.vy += 9.8 * dt; q.vx *= 1 - 2.2 * dt; q.vy *= 1 - 1.4 * dt;
      q.x += q.vx * q.px * dt; q.y += q.vy * q.px * dt;
      const k = a / q.life, tail = 1 / 38, c = hits.get(q.id)?.beam || tmp.set(0xffffff), heat = (1 - k) ** 1.4 * (level < 0.5 ? 1 : 1.25);
      seg.setXYZW(n, q.x - q.vx * q.px * tail, q.y - q.vy * q.px * tail, q.x, q.y);
      const w = q.warm * 0.75;
      tone.setXYZW(n, heat * (c.r ** 0.4545 * (1 - w) + w), heat * (c.g ** 0.4545 * (1 - w) + w * 0.72), heat * (c.b ** 0.4545 * (1 - w) + w * 0.36), Math.max(0.8, q.size * q.px));
      n++;
    }
    sparkGeo.instanceCount = n; sparkMesh.visible = n > 0; seg.needsUpdate = tone.needsUpdate = n > 0;
    n = 0;
    for (let i = puffs.length - 1; i >= 0; i--) {
      const q = puffs[i], a = now - q.born;
      if (a > q.life) { puffs.splice(i, 1); continue; }
      const p = byId.get(q.id), k = Math.max(0, a / q.life);
      if (!q.free && p) { q.x = p.x + p.w / 2 + q.pin.u * p.tall; q.y = p.y + q.pin.v * p.tall; q.px = p.tall / MAN; } else { q.x += s.shift.x; q.y += s.shift.y; }
      if (a < 0 || !q.px) continue;
      if (a > 160) q.free = true; // 처음에는 옷에서 피어오르고, 곧 공기 중에 남습니다
      q.x += q.vx * q.px * dt; q.y += q.vy * q.px * dt;
      spot.setXYZW(n, q.x, q.y, q.size * q.px * (0.7 + 2.4 * Math.sqrt(k)), 0);
      look.setXYZW(n, q.thick * Math.min(1, k * 7) * (1 - k) ** 1.3, q.seed, 0, 0);
      n++;
    }
    puffGeo.instanceCount = n; puffMesh.visible = n > 0; spot.needsUpdate = look.needsUpdate = n > 0;
    if (s.field) { const f = Math.min(0.82, 0.14 + s.field.mean / 200), tn = s.field.tint; puffMat.uniforms.air.value.set(f * (0.5 + 0.5 * tn[0]), f * (0.5 + 0.5 * tn[1]), f * (0.5 + 0.5 * tn[2])); }
    for (const [id, h] of hits) if (now - h.at > 1600 && now - h.armourAt > 1600) hits.delete(id);
  }
  return {
    // 첫 발에 화면이 멈칫하지 않게 모든 셰이더를 미리 만들어 둡니다.
    warm(on) { for (const b of bodies) b.mesh.visible = on; puffMesh.visible = sparkMesh.visible = on; puffGeo.instanceCount = sparkGeo.instanceCount = on ? 1 : 0; },
    scene, camera, impact, armour, update, busy,
    get lively() { return sparks.length > 0 || puffs.length > 0; },
    clear() { sparks.length = puffs.length = 0; hits.clear(); },
    dispose() { unit.dispose(); puffGeo.dispose(); sparkGeo.dispose(); puffMat.dispose(); sparkMat.dispose(); cam?.dispose(); for (const b of bodies) { for (const m of b.masks.values()) m.dispose(); b.mesh.material.dispose(); } }
  };
}
