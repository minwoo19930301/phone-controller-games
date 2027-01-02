// 물건을 그리는 three.js 무대.
// AR: 카메라 화면과 물건을 한 캔버스에 같이 그립니다. 자세를 푼 바로 그 화면을 그리므로 물건이 화면에서 밀리지 않습니다.
//     빛은 카메라에 비친 방에서 얻고(주변 그림 → 조명·반사), 흐림·입자·밝기를 카메라 화면에 맞춰 섞습니다.
// 결과 화면: 턴테이블.
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { loadItem } from './models.js';
import { objectAxes } from './pose.mjs';
import { createRoomLight } from './light.js';

const N = 160;
const boxBlur = (a, r) => {
  const t = new Float32Array(N * N), o = new Float32Array(N * N), k = 1 / (2 * r + 1);
  for (let y = 0; y < N; y++) { let s = 0; for (let x = -r; x <= r; x++) s += a[y * N + Math.min(N - 1, Math.max(0, x))]; for (let x = 0; x < N; x++) { t[y * N + x] = s * k; s += a[y * N + Math.min(N - 1, x + r + 1)] - a[y * N + Math.max(0, x - r)]; } }
  for (let x = 0; x < N; x++) { let s = 0; for (let y = -r; y <= r; y++) s += t[Math.min(N - 1, Math.max(0, y)) * N + x]; for (let y = 0; y < N; y++) { o[y * N + x] = s * k; s += t[Math.min(N - 1, y + r + 1) * N + x] - t[Math.max(0, y - r) * N + x]; } }
  return o;
};
/** 바닥에 드리우는 그늘. 맞닿은 곳의 짙은 그늘 + 넓은 주변 그늘 + 빛 방향으로 뻗은 그림자(sun: 물건 좌표의 빛 방향, 세기) */
function contactShadow(renderer, obj, sun = null) {
  const size = obj.userData.size, lean = sun ? Math.min(1.1, Math.hypot(sun.x, sun.z) / Math.max(0.35, sun.y)) : 0;
  const span = Math.max(size.x, size.z) * 1.9 + lean * size.y * 1.1;
  const scene = new THREE.Scene(), c = obj.clone();
  c.position.set(0, 0, 0); c.rotation.set(0, 0, 0); c.scale.set(1, 1, 1);
  scene.add(c);
  const mat = scene.overrideMaterial = new THREE.ShaderMaterial({
    uniforms: { top: { value: Math.max(0.05, size.y) }, lean: { value: new THREE.Vector2() }, mode: { value: 0 } },
    vertexShader: 'uniform vec2 lean; varying float h; void main(){ vec4 w = modelMatrix * vec4(position,1.0); h = w.y; w.xz -= lean * w.y; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: 'uniform float top, mode; varying float h; void main(){ float a = mode < .5 ? pow(clamp(1.0 - h / (top * 0.5), 0.0, 1.0), 1.6) * .85 + .15 : 1. - .55 * clamp(h / top, 0., 1.); gl_FragColor = vec4(vec3(a), 1.0); }',
    side: THREE.DoubleSide
  });
  const cam = new THREE.OrthographicCamera(-span / 2, span / 2, span / 2, -span / 2, 0.01, 20);
  cam.position.set(0, -5, 0); cam.up.set(0, 0, 1); cam.lookAt(0, 0, 0); // 아래에서 올려다봐 가장 낮은 면이 앞에
  const rt = new THREE.WebGLRenderTarget(N, N), prevClear = renderer.getClearAlpha(), prevColor = renderer.getClearColor(new THREE.Color()), prevRt = renderer.getRenderTarget();
  const px = new Uint8Array(N * N * 4);
  const grab = () => { renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 1); renderer.clear(); renderer.render(scene, cam); renderer.readRenderTargetPixels(rt, 0, 0, N, N, px); return Float32Array.from({ length: N * N }, (_, i) => px[i * 4] / 255); };
  const near = grab(), k = N / span; // 텍셀/단위
  const rr = (u) => Math.max(1, Math.round(u * k));
  const tight = boxBlur(boxBlur(near, rr(0.012)), rr(0.014)), mid = boxBlur(boxBlur(near, rr(0.04)), rr(0.05)), wide = boxBlur(boxBlur(near, rr(0.11)), rr(0.14));
  let cast = null;
  if (sun && sun.k > 0.02) { mat.uniforms.mode.value = 1; const q = Math.max(0.35, sun.y); mat.uniforms.lean.value.set(sun.x / q, sun.z / q).clampLength(0, 1.1); cast = boxBlur(boxBlur(grab(), rr(0.035)), rr(0.05)); }
  renderer.setRenderTarget(prevRt); renderer.setClearColor(prevColor, prevClear); rt.dispose(); mat.dispose();
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, edge = Math.min(1, Math.min(x, y, N - 1 - x, N - 1 - y) / 10);
    const open = (1 - 0.62 * Math.min(1, tight[i] * 1.25)) * (1 - 0.48 * Math.min(1, mid[i] * 1.3)) * (1 - 0.42 * Math.min(1, wide[i] * 1.2)) * (cast ? 1 - sun.k * cast[i] : 1);
    data[i * 4 + 3] = 255 * Math.min(0.94, 1 - open) * edge;
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
  const geo = new THREE.PlaneGeometry(span, span).rotateX(Math.PI / 2), uv = geo.attributes.uv, pos = geo.attributes.position;
  // 아래에서 본 카메라(up=+z): 화면 오른쪽 = +x, 화면 위 = +z
  for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / span + 0.5, pos.getZ(i) / span + 0.5);
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  m.position.y = 0.002; m.renderOrder = -1;
  m.userData.free = () => { tex.dispose(); geo.dispose(); m.material.dispose(); };
  return m;
}
/** 바닥 가까운 곳은 빛이 덜 들어와 어두워지게. inv: 카메라 좌표 → 물건 좌표 */
function ground(obj, inv, amount) {
  obj.traverse((o) => {
    if (!o.isMesh || o.material.userData.ground === inv) return;
    const m = o.material = o.material.clone();
    m.userData.ground = inv;
    m.onBeforeCompile = (s) => {
      s.uniforms.uInv = { value: inv }; s.uniforms.uAmt = amount;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 uInv; varying float vLow;').replace('#include <project_vertex>', '#include <project_vertex>\nvLow = (uInv * modelMatrix * vec4(transformed, 1.0)).y;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLow; uniform float uAmt;').replace('#include <aomap_fragment>', `#include <aomap_fragment>
        float low = mix(1.0, smoothstep(-0.03, 0.3, vLow) * 0.62 + 0.38, uAmt);
        reflectedLight.indirectDiffuse *= low; reflectedLight.indirectSpecular *= low * low; reflectedLight.directDiffuse *= mix(1.0, low, .6);`);
    };
    m.customProgramCacheKey = () => 'ground';
  });
}

export function createStage(canvas, { preserve = false, antialias = true } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias, preserveDrawingBuffer: preserve, powerPreference: 'high-performance' });
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.01, 100);
  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(-1.2, 2.4, 1.4);
  const sunRig = new THREE.Group().add(sun, sun.target);
  scene.add(sunRig);
  const pm = new THREE.PMREMGenerator(renderer);
  let studio = null;
  const ready = new HDRLoader().loadAsync('/treasure/models/env.hdr').then((t) => {
    t.mapping = THREE.EquirectangularReflectionMapping;
    studio = pm.fromEquirectangular(t).texture;
    if (!room) { scene.environment = studio; scene.environmentIntensity = 0.95; }
    t.dispose();
  }).catch(() => { scene.add(new THREE.HemisphereLight(0xffffff, 0x665544, 1.6)); });

  const items = new Map(); // key -> { id, group, obj, shadow, alpha }
  const amount = { value: 0 };
  function ensure(key, id) {
    let e = items.get(key);
    if (e && e.id === id) return e;
    if (e) remove(key);
    e = { id, group: new THREE.Group(), obj: null, shadow: null, alpha: 0, inv: new THREE.Matrix4() };
    e.group.matrixAutoUpdate = false;
    e.group.visible = false;
    scene.add(e.group);
    items.set(key, e);
    loadItem(id).then((obj) => {
      if (items.get(key) !== e) return;
      ground(obj, e.inv, amount);
      e.obj = obj;
      e.group.add(obj);
      e.shadow = contactShadow(renderer, obj);
      e.group.add(e.shadow);
      e.onload?.();
    }).catch((err) => { console.error('[treasure model]', id, err); setTimeout(() => { if (items.get(key) === e) remove(key); }, 1500); }); // 다음에 그릴 때 다시 받음
    return e;
  }
  function remove(key) {
    const e = items.get(key);
    if (e) { scene.remove(e.group); e.shadow?.userData.free(); items.delete(key); }
  }
  const M = new THREE.Matrix4();
  /** 평면 자세(pose: 평면→카메라)에 물건을 둡니다. size: 평면 단위에서 가장 긴 변, yaw: 물건 돌림(라디안) */
  function place(key, id, { pose, size, yaw = 0, mode = 'flat', grow = 1 }) {
    const e = ensure(key, id);
    const { up, front } = objectAxes(mode);
    const right = [up[1] * front[2] - up[2] * front[1], up[2] * front[0] - up[0] * front[2], up[0] * front[1] - up[1] * front[0]];
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const ax = [0, 1, 2].map((i) => right[i] * c - front[i] * s), az = [0, 1, 2].map((i) => right[i] * s + front[i] * c);
    const lift = mode === 'wall' && e.obj ? (e.obj.userData.size.z / 2) * size : 0; // 벽 앞이면 깊이 절반만큼 앞으로
    const k = size * grow;
    const R = pose.R, t = pose.t;
    const rot = (v) => [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]];
    const X = rot(ax), Y = rot(up), Z = rot(az), o = rot([0, 0, lift]).map((v, i) => v + t[i]);
    // CV(y 아래, z 앞) → GL(y 위, z 뒤)
    M.set(X[0] * k, Y[0] * k, Z[0] * k, o[0], -X[1] * k, -Y[1] * k, -Z[1] * k, -o[1], -X[2] * k, -Y[2] * k, -Z[2] * k, -o[2], 0, 0, 0, 1);
    e.group.matrix.copy(M);
    e.group.matrixWorldNeedsUpdate = true;
    e.group.visible = true;
    e.inv.copy(M).invert();
    e.up = [Y[0], -Y[1], -Y[2]];
    return e;
  }
  const hide = (key) => { const e = items.get(key); if (e) e.group.visible = false; };

  // ==================== AR 합성 ====================
  let ar = null, room = null;
  const RING = 4;
  // 그림 카드를 잃으면 캔버스를 비켜 뒤에 있는 카메라 영상이 보이게 하고, 돌아오면 다시 만듭니다
  canvas.addEventListener('webglcontextlost', () => { canvas.style.visibility = 'hidden'; });
  canvas.addEventListener('webglcontextrestored', () => { ar = null; for (const k of [...items.keys()]) remove(k); canvas.style.visibility = ''; });
  function startAR() {
    if (ar) return ar;
    const gl = renderer.getContext();
    const slots = Array.from({ length: RING }, () => {
      const t = gl.createTexture();
      renderer.state.bindTexture(gl.TEXTURE_2D, t);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      return { gl: t, tex: new THREE.ExternalTexture(t), seq: -1 };
    });
    // 밝은 빛까지 담는 16비트 대상. 못 쓰는 폰이면 8비트로
    let rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    renderer.setRenderTarget(rt);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { rt.dispose(); rt = new THREE.WebGLRenderTarget(4, 4, { samples: 0 }); }
    renderer.setRenderTarget(null);
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { cam: { value: null }, obj: { value: rt.texture }, px: { value: new THREE.Vector2() }, move: { value: new THREE.Vector2() }, soft: { value: 0.6 }, noise: { value: 0.01 }, seed: { value: 0 }, black: { value: new THREE.Vector3() }, a: { value: 1 }, has: { value: 0 } },
      vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `precision highp float; varying vec2 v; uniform sampler2D cam, obj; uniform vec2 px, move; uniform float soft, noise, seed, a, has; uniform vec3 black;
        vec3 lin(vec3 c){ return mix(c / 12.92, pow((c + .055) / 1.055, vec3(2.4)), step(.04045, c)); }
        vec3 srgb(vec3 c){ return mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, c)); }
        float h(vec2 p){ p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
        float gauss(vec2 p){ return h(p) + h(p + 3.7) + h(p + 9.1) - 1.5; }
        void main(){
          vec3 bg = texture2D(cam, vec2(v.x, 1. - v.y)).rgb;
          vec4 o = vec4(0.);
          if (has > .5) { // 카메라 초점·손떨림만큼 흐리게
            float w = 0.;
            float j = h(gl_FragCoord.xy * .0137 + seed) - .5; // 점마다 조금씩 어긋나게 뽑아 겹친 윤곽이 보이지 않게
            for (int i = -4; i <= 4; i++) { float t = (float(i) + j) / 4.5; vec2 m = v + move * t * .5; float k = 1.;
              o += k * (texture2D(obj, m + px * soft * vec2(.7, .3)) + texture2D(obj, m + px * soft * vec2(-.3, .7)) + texture2D(obj, m - px * soft * vec2(.7, .3)) + texture2D(obj, m - px * soft * vec2(-.3, .7))); w += 4. * k; }
            o *= a / w;
          }
          if (o.a < .002) { gl_FragColor = vec4(bg, 1.); return; }
          vec3 c = o.rgb;
          c = c / (1. + max(vec3(0.), c - .72) * .9); // 카메라처럼 밝은 곳을 눌러 줌
          vec3 s = srgb(lin(bg) * (1. - o.a) + c + black * o.a * .7);
          float g = gauss(floor(v / px / 1.6) + seed), g2 = gauss(floor(v / px / 2.6) + seed * 1.7 + 40.);
          float lum = dot(s, vec3(.3, .59, .11));
          s += (g * .75 + g2 * .5) * noise * o.a * (1.2 - .7 * lum);
          s += vec3(1., -.4, .8) * g2 * noise * .35 * o.a;
          gl_FragColor = vec4(s, 1.);
        }`,
      depthTest: false, depthWrite: false, toneMapped: false
    }));
    quad.frustumCulled = false;
    const qs = new THREE.Scene().add(quad), qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    room = createRoomLight(THREE, pm);
    amount.value = 1;
    ar = { gl, slots, rt, quad, qs, qc, u: quad.material.uniforms, at: 0, vw: 0, vh: 0, prev: null, sunKey: '' };
    return ar;
  }
  /** 카메라 화면 한 장을 그림 카드 메모리에 올려 둡니다(나중에 자세가 나오면 이 화면과 같이 그림) */
  function keep(src, seq, vw, vh) {
    const A = startAR(), s = A.slots[A.at = (A.at + 1) % RING], gl = A.gl;
    renderer.state.activeTexture(gl.TEXTURE0);
    renderer.state.bindTexture(gl.TEXTURE_2D, s.gl);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    s.seq = seq;
    if (A.vw !== vw || A.vh !== vh) {
      A.vw = vw; A.vh = vh;
      const k = Math.min(1, 1280 / Math.max(vw, vh)) * Math.max(1, Math.min(1.5, 960 / Math.max(vw, vh)));
      renderer.setPixelRatio(1);
      renderer.setSize(Math.round(vw * k), Math.round(vh * k), false);
      A.rt.setSize(canvas.width, canvas.height);
      A.u.px.value.set(1 / canvas.width, 1 / canvas.height);
    }
  }
  /** 카메라 화면 크기와 초점거리에 맞춥니다 */
  function setIntrinsics(K) {
    camera.fov = (2 * Math.atan(K.h / 2 / K.f) * 180) / Math.PI;
    camera.aspect = K.w / K.h;
    camera.position.set(0, 0, 0); camera.quaternion.identity();
    camera.updateProjectionMatrix();
  }
  const eu = new THREE.Euler(), S = new THREE.Vector3(), Q = new THREE.Quaternion(), V0 = new THREE.Vector3(), PV = new THREE.Vector3();
  /** seq 화면과 물건을 같이 그립니다. key 의 투명도 alpha, C: 그때의 카메라 방향 */
  function compose(seq, key, alpha, C, still = false) {
    const A = startAR(), s = A.slots.find((x) => x.seq === seq);
    if (!s) return false;
    A.u.cam.value = s.tex;
    const e = items.get(key), on = Boolean(e && e.group.visible && e.obj && alpha > 0.01);
    A.u.has.value = on ? 1 : 0; A.u.a.value = alpha; A.u.seed.value = (seq * 0.6180339) % 7;
    if (e) e.alpha = on ? alpha : 0;
    if (on) {
      const L = room.state;
      scene.environment = room.texture || studio; scene.environmentIntensity = 1;
      // 주변 그림은 세계 좌표(위 = y). 카메라 좌표로 그리므로 그만큼 돌려 줌
      if (C) M.set(C[0], C[1], C[2], 0, C[3], C[4], C[5], 0, C[6], C[7], C[8], 0, 0, 0, 0, 1);
      else M.makeRotationFromQuaternion(Q.setFromUnitVectors(S.set(...e.up).normalize(), V0.set(0, 1, 0)));
      eu.setFromRotationMatrix(M, 'XYZ'); scene.environmentRotation.set(-eu.x, -eu.y, -eu.z, 'XYZ'); // three 가 각 축의 부호를 뒤집어 씀
      S.copy(L.sun).applyQuaternion(Q.setFromRotationMatrix(M).invert());
      sunRig.quaternion.identity(); sun.position.copy(S).multiplyScalar(5); sun.color.copy(L.color); sun.intensity = L.power;
      // 물건 좌표에서 본 빛: 그림자 방향. 많이 바뀌었을 때만 다시 만듦
      PV.copy(S).transformDirection(e.inv); const kx = Math.round(PV.x * 3), kz = Math.round(PV.z * 3), kk = Math.round(L.cast * 8), sk = `${e.id}:${kx}:${kz}:${kk}`;
      if (e.shadow && sk !== e.sunKey && performance.now() - (e.sunAt || -1e9) > 1500) {
        const first = !e.sunKey; e.sunKey = sk; e.sunAt = performance.now();
        const m = contactShadow(renderer, e.obj, { x: PV.x, y: PV.y, z: PV.z, k: L.cast });
        e.group.remove(e.shadow); e.shadow.userData.free(); e.shadow = m; e.group.add(m); m.updateMatrixWorld(true); void first;
      }
      // 화면에서 물건이 움직인 만큼 흐리게(노출 시간 비율은 어두울수록 김)
      V0.setFromMatrixPosition(e.group.matrix).applyMatrix4(camera.projectionMatrix);
      const p = A.prev; A.prev = { x: V0.x, y: V0.y, seq };
      if (p && !still && seq - p.seq <= 3) A.u.move.value.set((V0.x - p.x) / 2 / (seq - p.seq) * L.shutter, (V0.y - p.y) / 2 / (seq - p.seq) * L.shutter).clampLength(0, 0.05); else A.u.move.value.set(0, 0);
      A.u.soft.value = L.soft; A.u.noise.value = L.noise; A.u.black.value.set(...L.black);
      const tm = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping;
      renderer.setRenderTarget(A.rt); renderer.setClearColor(0, 0); renderer.clear(); renderer.render(scene, camera);
      renderer.setRenderTarget(null); renderer.toneMapping = tm;
    } else A.prev = null;
    renderer.render(A.qs, A.qc);
    return true;
  }
  /** 카메라에 비친 방으로 조명을 맞춥니다. spot: 물건 자리의 화면 비율 좌표 */
  function sense(rgba, w, h, K, C, spot) { startAR(); room.sense(rgba, w, h, K, C, spot, renderer); }

  /** 결과 화면: 물건 하나를 받침 위에서 천천히 돌립니다 */
  function turntable(id, t) {
    for (const key of items.keys()) if (key !== 'turn') remove(key);
    const e = ensure('turn', id);
    const w = canvas.clientWidth || 600, h = canvas.clientHeight || 600;
    if (canvas.width !== Math.round(w * devicePixelRatio)) renderer.setSize(Math.round(w * devicePixelRatio), Math.round(h * devicePixelRatio), false);
    camera.aspect = w / h; camera.fov = 30; camera.updateProjectionMatrix();
    const sy = e.obj ? e.obj.userData.size.y : 0.6;
    camera.position.set(0, sy * 0.5 + 0.85, 2.5); camera.lookAt(0, sy * 0.45, 0);
    sunRig.quaternion.identity();
    M.makeRotationY(t * 0.6);
    e.group.matrix.copy(M); e.inv.copy(M).invert(); e.group.matrixWorldNeedsUpdate = true; e.group.visible = true;
    renderer.render(scene, camera);
  }
  return { ready, renderer, scene, camera, place, hide, remove, keep, compose, sense, setIntrinsics, turntable, ensure, items, get room() { return room; } };
}
