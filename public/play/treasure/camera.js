// 카메라 영상 + 방향. 실제 폰(getUserMedia + deviceorientation) 또는 ?fakecam=1 (방 사진 위를 움직이는 가상 카메라).
import { camToWorld, intrinsics, makePlane, upForPitch, Kmat } from '/treasure/pose.mjs';
import { mul3, inv3 } from '/treasure/vision.mjs';

export const PROC = 560; // 처리할 영상의 긴 변
/** 새 영상 프레임이 왔는지. requestVideoFrameCallback 이 없으면 재생 시각으로 알아봅니다 */
function freshness(video) {
  let n = 0, seen = -1, lastT = -1;
  const rv = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
  let at = 0;
  const on = () => { n++; at = performance.now(); video.requestVideoFrameCallback(on); };
  const out = () => {
  if (rv) video.requestVideoFrameCallback(on);
    if (rv && performance.now() - at < 600) { if (n === seen) return false; seen = n; return true; }
    if (video.currentTime === lastT) return false; // 프레임 알림이 멈춘 기기
    lastT = video.currentTime; at = performance.now(); return true;
  };
  out.time = () => at; // 이 화면이 도착한 때(센서 값과 맞추는 데 씀)
  return out;
}

export async function realCamera(video) {
  let track = null, wakeAt = 0;
  async function open() {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
    track = stream.getVideoTracks()[0];
    video.srcObject = stream;
    await video.play();
  }
  /** 화면을 껐다 켜거나 전화를 받으면 영상이 멈추거나 카메라가 끊깁니다. 2초에 한 번 다시 켜 봅니다 */
  function wake() {
    const dead = !track || track.readyState === 'ended';
    if (document.hidden || (!dead && !video.paused) || performance.now() < wakeAt) return;
    wakeAt = performance.now() + 2000;
    (dead ? open() : video.play()).catch(() => {});
  }
  await open();
  let C = null;
  const turns = []; // 센서 값 묶음. 화면마다 워커로 보내 카메라와 센서의 시간 차이를 맞춥니다
  const angle = () => (screen.orientation && screen.orientation.angle) || window.orientation || 0;
  window.addEventListener('deviceorientation', (e) => {
    if (e.beta == null && e.alpha == null) return;
    C = camToWorld(e.alpha || 0, e.beta || 0, e.gamma || 0, angle());
    const t = performance.now(); if (!turns.length || t - turns.at(-1).t > 6) turns.push({ t, C });
    if (turns.length > 60) turns.splice(0, 30);
  });
  const cv = document.createElement('canvas');
  const g = cv.getContext('2d', { willReadFrequently: true });
  const fresh = freshness(video);
  return {
    el: video,
    size: () => [video.videoWidth, video.videoHeight],
    fresh() { wake(); return video.readyState >= 2 && fresh(); },
    get orientation() { return C; },
    turns: () => turns.splice(0),
    frame() {
      wake();
      const vw = video.videoWidth, vh = video.videoHeight;
      if (!vw) return null;
      const k = PROC / Math.max(vw, vh), w = Math.round(vw * k), h = Math.round(vh * k);
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      g.drawImage(video, 0, 0, w, h);
      return { w, h, rgba: g.getImageData(0, 0, w, h).data, C, t: fresh.time() };
    }
  };
}

// ---------- 가상 카메라 ----------
const rot = (ax, deg) => {
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
  return ax === 'x' ? [1, 0, 0, 0, c, -s, 0, s, c] : ax === 'y' ? [c, 0, s, 0, 1, 0, -s, 0, c] : [c, -s, 0, s, c, 0, 0, 0, 1];
};
export async function fakeCamera(canvas, scene = 'desk') {
  const W = 420, H = 560; // 세로 폰
  const K = intrinsics(W, H);
  canvas.width = W; canvas.height = H;
  const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, antialias: false });
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const pg = gl.createProgram();
  gl.attachShader(pg, sh(gl.VERTEX_SHADER, 'attribute vec2 p; void main(){ gl_Position = vec4(p,0.,1.); }'));
  gl.attachShader(pg, sh(gl.FRAGMENT_SHADER, `precision highp float; uniform mat3 Hi; uniform sampler2D tx; uniform vec2 ref; uniform float t; uniform float H;
    void main(){ vec3 q = Hi * vec3(gl_FragCoord.x - .5, H - gl_FragCoord.y - .5, 1.); vec2 uv = q.xy / q.z / ref;
      vec2 m = abs(fract(uv * .5) * 2. - 1.); // 사진 밖은 거울처럼 이어 붙임
      vec3 c = texture2D(tx, m).rgb; if (uv.x < 0. || uv.y < 0. || uv.x > 1. || uv.y > 1.) c *= .72;
      c += (fract(sin(dot(gl_FragCoord.xy + t, vec2(12.9898, 78.233))) * 43758.5453) - .5) * .025; gl_FragColor = vec4(c, 1.); }`));
  gl.linkProgram(pg); gl.useProgram(pg);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const REF = { w: 960, h: 720 };
  const Kr = intrinsics(REF.w, REF.h);
  const plane = makePlane(Kr, REF.w / 2, REF.h / 2, upForPitch(45), 'flat');
  async function load(name) {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 1024;
    if (name === 'plain') { const x = c.getContext('2d'); x.fillStyle = '#b9b2a6'; x.fillRect(0, 0, 1024, 1024); } // 밋밋한 자리 시험
    else if (name === 'check') { const x = c.getContext('2d'); for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) { x.fillStyle = (i + j) & 1 ? '#d8d2c6' : '#40464e'; x.fillRect(i * 64, j * 64, 64, 64); } } // 되풀이 무늬 시험
    else {
      const img = new Image();
      img.src = `/treasure/scenes/${name}.jpg`;
      await img.decode();
      c.getContext('2d').drawImage(img, 0, 0, 1024, 1024);
    }
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, c);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  }
  await load(scene);
  const pose = { az: 0, el: 0, dist: 0.8, dx: 0, dy: 0, roll: 0 };
  let manual = null, C = null;
  const t0 = performance.now();
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d', { willReadFrequently: true });
  function draw() {
    const t = (performance.now() - t0) / 1000;
    const want = manual || { az: 24 * Math.sin(t * 0.55), el: 9 * Math.sin(t * 0.41), dist: 0.8 + 0.14 * Math.sin(t * 0.27), dx: 0.06 * Math.sin(t * 0.33), dy: 0, roll: 3 * Math.sin(t * 0.7) };
    Object.assign(pose, { az: 0, el: 0, dist: 0.8, dx: 0, dy: 0, roll: 0 }, want);
    const R = mul3(rot('z', pose.roll), mul3(plane.R, mul3(rot('z', pose.az), rot('x', pose.el))));
    const c0 = rot('z', pose.roll);
    const tv = [0, 1, 2].map((i) => c0[i * 3] * plane.t[0] + c0[i * 3 + 1] * plane.t[1] + c0[i * 3 + 2] * plane.t[2]);
    const tt = [tv[0] * pose.dist + pose.dx, tv[1] * pose.dist + pose.dy, tv[2] * pose.dist];
    const G = mul3(Kmat(K), [R[0], R[1], tt[0], R[3], R[4], tt[1], R[6], R[7], tt[2]]);
    const Hi = inv3(mul3(G, inv3(plane.G)));
    // 평면 좌표를 세계(x=e1, y=법선, z=-e2)로: C = P Rᵀ FLIP
    const P = [1, 0, 0, 0, 0, 1, 0, -1, 0], Rt = [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]];
    C = mul3(mul3(P, Rt), [1, 0, 0, 0, -1, 0, 0, 0, -1]);
    gl.viewport(0, 0, W, H);
    gl.uniformMatrix3fv(gl.getUniformLocation(pg, 'Hi'), false, [Hi[0], Hi[3], Hi[6], Hi[1], Hi[4], Hi[7], Hi[2], Hi[5], Hi[8]]);
    gl.uniform2f(gl.getUniformLocation(pg, 'ref'), REF.w, REF.h);
    gl.uniform1f(gl.getUniformLocation(pg, 't'), (t % 10) * 7);
    gl.uniform1f(gl.getUniformLocation(pg, 'H'), H);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  const loop = () => { draw(); requestAnimationFrame(loop); };
  loop();
  return {
    el: canvas,
    fake: true,
    size: () => [W, H],
    fresh() { const n = performance.now(); if (n - (this.at || 0) < 30) return false; this.at = n; return true; },
    get orientation() { return C; },
    turns: () => [],
    set(p) { manual = p; },
    async scene(name) { await load(name); },
    frame() { draw(); g.drawImage(canvas, 0, 0); return { w: W, h: H, rgba: g.getImageData(0, 0, W, H).data, C }; }
  };
}
