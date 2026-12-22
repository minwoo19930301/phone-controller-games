// 경기장 재질: 환경광, 마룻널 노멀·거칠기 맵, 니스칠 마루의 선수 반사, 천·콘크리트 보조 맵.
import * as T from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export const REFLECT = 1; // 마루에 비치는 물체의 레이어

export function arenaEnvironment(renderer) {
  const room = new RoomEnvironment();
  // 기본 방 조명에 경기장 천장 조명 줄을 더합니다. 카메라 반대편에 있어야 마루에 비칩니다.
  const panel = new T.PlaneGeometry(1.2, .42);
  const lamp = new T.MeshBasicMaterial({ color: new T.Color(3.4, 3.25, 3), side: T.DoubleSide });
  for (const elevation of [31, 45]) for (let i = -3; i <= 3; i++) {
    const a = elevation * Math.PI / 180, m = new T.Mesh(panel, lamp);
    m.position.set(i * 3.1, 8 * Math.sin(a), -8 * Math.cos(a));
    m.lookAt(0, 0, 0);
    room.add(m);
  }
  const pmrem = new T.PMREMGenerator(renderer);
  const map = pmrem.fromScene(room, .02).texture;
  pmrem.dispose();
  room.dispose();
  return map;
}

function canvas(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'));
  const t = new T.CanvasTexture(c);
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = T.RepeatWrapping;
  return t;
}
let seed = 911;
const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);

// planks 는 hardwood() 가 색 맵에 칠한 것과 같은 널빤지 [x,y,길이] 목록입니다.
export function floorMaps(planks) {
  const k = 32;
  const plane = (ctx) => { ctx.scale(k, k); ctx.translate(16, 9.5); };
  const clip = (ctx) => { ctx.beginPath(); ctx.rect(-14, -7.5, 28, 15); ctx.clip(); };
  const rough = canvas(32 * k, 19 * k, (c) => {
    c.fillStyle = '#d8d8d8'; c.fillRect(0, 0, 32 * k, 19 * k);
    plane(c); clip(c);
    for (const [x, y, w] of planks) {
      const v = 150 + Math.floor(rand() * 90);
      c.fillStyle = `rgb(${v},${v},${v})`; c.fillRect(x, y, w, .15);
      for (let j = 0; j < 3; j++) {
        c.fillStyle = rand() > .5 ? '#ffffff22' : '#00000022';
        c.fillRect(x + rand() * w * .5, y + rand() * .12, w * .5 * rand(), .03);
      }
      c.fillStyle = '#ffffff90'; c.fillRect(x, y, w, .018); c.fillRect(x, y, .018, .15);
    }
  });
  const normal = canvas(32 * k, 19 * k, (c) => {
    c.fillStyle = 'rgb(128,128,255)'; c.fillRect(0, 0, 32 * k, 19 * k);
    plane(c); clip(c);
    for (const [x, y, w] of planks) {
      // 널마다 아주 조금 기울여 반사가 널 단위로 끊기게 합니다.
      const tx = 128 + Math.round((rand() - .5) * 3), ty = 128 + Math.round((rand() - .5) * 6);
      c.fillStyle = `rgb(${tx},${ty},255)`; c.fillRect(x, y, w, .15);
      c.fillStyle = `rgb(${tx},${ty + 22},250)`; c.fillRect(x, y, w, .025);
      c.fillStyle = `rgb(${tx},${ty - 22},250)`; c.fillRect(x, y + .125, w, .025);
      c.fillStyle = `rgb(${tx - 22},${ty},250)`; c.fillRect(x, y, .03, .15);
    }
  });
  return { roughnessMap: rough, normalMap: normal };
}

export function pebbleMap() {
  const t = canvas(512, 256, (c) => {
    c.fillStyle = '#777'; c.fillRect(0, 0, 512, 256);
    for (let x = 0; x < 512; x += 4) for (let y = 0; y < 256; y += 4) {
      c.fillStyle = '#ddd'; c.beginPath(); c.arc(x + 1 + rand() * 2, y + 1 + rand() * 2, 1.3, 0, 7); c.fill();
    }
  });
  return t;
}

export function glassStreaks() {
  const t = canvas(256, 128, (c) => {
    c.fillStyle = '#000'; c.fillRect(0, 0, 256, 128);
    for (const [x, w, a] of [[30, 38, .7], [82, 10, .45], [182, 22, .3]]) {
      c.fillStyle = `rgba(200,235,255,${a})`;
      c.beginPath(); c.moveTo(x + 50, 0); c.lineTo(x + 50 + w, 0); c.lineTo(x + w, 128); c.lineTo(x, 128); c.fill();
    }
  });
  t.colorSpace = T.SRGBColorSpace;
  return t;
}

// 선수·공·골대만 마루 아래에서 한 번 더 찍어 흐리게 비춥니다. 관중은 빼서 비용을 줄입니다.
export function floorReflection(renderer, scene, material) {
  const target = new T.WebGLRenderTarget(4, 4, {
    type: T.HalfFloatType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter,
  });
  const eye = new T.PerspectiveCamera(), matrix = new T.Matrix4(), size = new T.Vector2(), look = new T.Vector3();
  eye.layers.set(REFLECT);
  const uniforms = { uRefl: { value: target.texture }, uReflMatrix: { value: matrix } };
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = 'uniform mat4 uReflMatrix;\nvarying vec4 vRefl;\n' + s.vertexShader.replace(
      '#include <project_vertex>', '#include <project_vertex>\nvRefl=uReflMatrix*modelMatrix*vec4(transformed,1.);');
    s.fragmentShader = 'uniform sampler2D uRefl;\nvarying vec4 vRefl;\n' + s.fragmentShader.replace(
      '#include <opaque_fragment>', `{
        vec2 uv=vRefl.xy/vRefl.w+(normal.xy-nonPerturbedNormal.xy)*.06;
        vec4 r=textureLod(uRefl,uv,1.2)*.5+textureLod(uRefl,uv+vec2(0.,.006),2.6)*.5;
        outgoingLight=outgoingLight*(1.-.3*r.a)+r.rgb*.3;
      }
      #include <opaque_fragment>`);
  };
  return function render(camera, target3) {
    renderer.getDrawingBufferSize(size);
    const w = Math.max(4, size.x >> 1), h = Math.max(4, size.y >> 1);
    if (target.width !== w || target.height !== h) target.setSize(w, h);
    eye.position.set(camera.position.x, -camera.position.y, camera.position.z);
    eye.lookAt(look.copy(target3));
    eye.projectionMatrix.copy(camera.projectionMatrix);
    eye.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    eye.updateMatrixWorld();
    matrix.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1)
      .multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse);
    const background = scene.background, shadows = renderer.shadowMap.autoUpdate, alpha = renderer.getClearAlpha();
    scene.background = null;
    renderer.shadowMap.autoUpdate = false;
    renderer.setClearAlpha(0);
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, eye);
    renderer.setRenderTarget(null);
    renderer.setClearAlpha(alpha);
    renderer.shadowMap.autoUpdate = shadows;
    scene.background = background;
  };
}
