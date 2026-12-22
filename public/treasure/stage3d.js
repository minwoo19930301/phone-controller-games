// 물건을 그리는 three.js 무대: 실내 HDR 조명, 접지 그림자, 카메라 영상에 맞춘 밝기·색, AR 카메라, 턴테이블.
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { loadItem } from './models.js';
import { objectAxes } from './pose.mjs';

/** 위에서 내려다본 모양을 흐려 만든 접지 그림자 */
function contactShadow(renderer, obj) {
  const N = 128, size = obj.userData.size, span = Math.max(size.x, size.z) * 1.7;
  const scene = new THREE.Scene();
  const c = obj.clone();
  c.position.set(0, 0, 0); c.rotation.set(0, 0, 0); c.scale.set(1, 1, 1);
  scene.add(c);
  scene.overrideMaterial = new THREE.ShaderMaterial({
    uniforms: { top: { value: Math.max(0.05, size.y) } },
    vertexShader: 'varying float h; void main(){ vec4 w = modelMatrix * vec4(position,1.0); h = w.y; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: 'uniform float top; varying float h; void main(){ float a = pow(clamp(1.0 - h / (top * 0.55), 0.0, 1.0), 1.5); gl_FragColor = vec4(vec3(a * 0.8 + 0.2), 1.0); }',
    side: THREE.DoubleSide
  });
  const cam = new THREE.OrthographicCamera(-span / 2, span / 2, span / 2, -span / 2, 0.01, 20);
  cam.position.set(0, -5, 0); cam.up.set(0, 0, 1); cam.lookAt(0, 0, 0); // 아래에서 올려다봐 가장 낮은 면이 앞에
  const rt = new THREE.WebGLRenderTarget(N, N);
  const prevClear = renderer.getClearAlpha(), prevColor = renderer.getClearColor(new THREE.Color());
  renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 1); renderer.clear(); renderer.render(scene, cam);
  const px = new Uint8Array(N * N * 4);
  renderer.readRenderTargetPixels(rt, 0, 0, N, N, px);
  renderer.setRenderTarget(null); renderer.setClearColor(prevColor, prevClear); rt.dispose();
  const src = Float32Array.from({ length: N * N }, (_, i) => px[i * 4] / 255);
  const boxBlur = (a, r) => {
    const t = new Float32Array(N * N), o = new Float32Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let s = 0; for (let k = -r; k <= r; k++) s += a[y * N + Math.min(N - 1, Math.max(0, x + k))]; t[y * N + x] = s / (2 * r + 1); }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let s = 0; for (let k = -r; k <= r; k++) s += t[Math.min(N - 1, Math.max(0, y + k)) * N + x]; o[y * N + x] = s / (2 * r + 1); }
    return o;
  };
  const tight = boxBlur(boxBlur(src, 2), 2), wide = boxBlur(boxBlur(src, 9), 7);
  const cv = document.createElement('canvas'); cv.width = cv.height = N;
  const g = cv.getContext('2d'), im = g.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, edge = Math.min(1, Math.min(x, y, N - 1 - x, N - 1 - y) / 10);
    im.data[i * 4 + 3] = 255 * Math.min(0.82, tight[i] * 0.55 + wide[i] * 0.6) * edge;
  }
  g.putImageData(im, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  // 렌더 대상은 아래 줄부터라 뒤집힌 방향을 그대로 평면에 맞춥니다
  tex.flipY = false;
  const geo = new THREE.PlaneGeometry(span, span).rotateX(Math.PI / 2);
  // 아래에서 본 카메라(up=+z): 화면 오른쪽 = +x, 화면 위 = +z
  const uv = geo.attributes.uv, pos = geo.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / span + 0.5, pos.getZ(i) / span + 0.5);
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  m.position.y = 0.002; m.renderOrder = -1;
  return m;
}

export function createStage(canvas, { preserve = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: preserve });
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.01, 100);
  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(-1.2, 2.4, 1.4);
  const sunRig = new THREE.Group().add(sun, sun.target);
  scene.add(sunRig);
  const ready = new HDRLoader().loadAsync('/treasure/models/env.hdr').then((t) => {
    t.mapping = THREE.EquirectangularReflectionMapping;
    const pm = new THREE.PMREMGenerator(renderer);
    scene.environment = pm.fromEquirectangular(t).texture;
    scene.environmentIntensity = 0.95;
    t.dispose(); pm.dispose();
  }).catch(() => { scene.add(new THREE.HemisphereLight(0xffffff, 0x665544, 1.6)); });

  const items = new Map(); // key -> { item, group, shadow, busy }
  function ensure(key, id) {
    let e = items.get(key);
    if (e && e.id === id) return e;
    if (e) remove(key);
    e = { id, group: new THREE.Group(), obj: null };
    e.group.matrixAutoUpdate = false;
    e.group.visible = false;
    scene.add(e.group);
    items.set(key, e);
    loadItem(id).then((obj) => {
      if (items.get(key) !== e) return;
      e.obj = obj;
      e.group.add(obj);
      const sh = contactShadow(renderer, obj);
      e.group.add(sh);
      e.onload?.();
    }).catch((err) => { console.error('[treasure model]', id, err); setTimeout(() => { if (items.get(key) === e) remove(key); }, 1500); }); // 다음에 그릴 때 다시 받음
    return e;
  }
  function remove(key) {
    const e = items.get(key);
    if (e) { scene.remove(e.group); items.delete(key); }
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
    // 조명도 물건이 선 방향을 기준으로
    sunRig.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(Y[0], -Y[1], -Y[2]).normalize());
    return e;
  }
  const hide = (key) => { const e = items.get(key); if (e) e.group.visible = false; };
  /** 카메라 영상 크기와 초점거리에 맞춥니다(영상과 같은 크기로 그리고 CSS 로 똑같이 잘라 냄) */
  function setIntrinsics(K, scale = 1) {
    renderer.setSize(Math.round(K.w * scale), Math.round(K.h * scale), false);
    camera.fov = (2 * Math.atan(K.h / 2 / K.f) * 180) / Math.PI;
    camera.aspect = K.w / K.h;
    camera.position.set(0, 0, 0); camera.quaternion.identity();
    camera.updateProjectionMatrix();
  }
  /** 카메라 영상(작게 줄인 RGBA)의 밝기·색 치우침에 맞춥니다 */
  const light = { e: 1, r: 1, g: 1, b: 1, x: 0 };
  function matchLight(rgba, w, h) {
    let r = 0, g = 0, b = 0, left = 0, right = 0, n = 0;
    for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) {
      const i = (y * w + x) * 4, l = 0.3 * rgba[i] + 0.59 * rgba[i + 1] + 0.11 * rgba[i + 2];
      r += rgba[i]; g += rgba[i + 1]; b += rgba[i + 2]; n++;
      if (x < w / 2) left += l; else right += l;
    }
    r /= n; g /= n; b /= n;
    const lum = (0.3 * r + 0.59 * g + 0.11 * b) / 255, m = Math.max(r, g, b) || 1;
    const k = 0.15;
    light.e += (Math.max(0.35, Math.min(1.45, 0.25 + lum * 1.6)) - light.e) * k;
    light.r += (0.55 + 0.45 * (r / m) - light.r) * k;
    light.g += (0.55 + 0.45 * (g / m) - light.g) * k;
    light.b += (0.55 + 0.45 * (b / m) - light.b) * k;
    light.x += (Math.max(-1, Math.min(1, ((right - left) / (right + left + 1)) * 6)) - light.x) * k;
    renderer.toneMappingExposure = light.e;
    sun.color.setRGB(light.r, light.g, light.b);
    sun.position.set(light.x * 2.2, 2.4, 1.4);
  }
  const render = () => renderer.render(scene, camera);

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
    e.group.matrix.copy(M); e.group.matrixWorldNeedsUpdate = true; e.group.visible = true;
    render();
  }
  return { ready, renderer, scene, camera, place, hide, remove, setIntrinsics, matchLight, render, turntable, ensure, items };
}
