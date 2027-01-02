// 카메라 원본 하나: 진짜 카메라(getUserMedia)와 시험용 가짜 카메라(예시 사진을 천천히 흔들어 그림)가 같은 모양입니다.
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export function createCamera(video) {
  let stream = null, turn = 0, frameAt = 0, seq = 0, lastTime = -1, counting = false, counted = false;
  // 새 장면이 들어온 시각. 그림이 멈춘 것(전화·다른 앱·절전)을 알아차리는 데 씁니다.
  const tick = () => { counted = true; seq++; frameAt = performance.now(); video.requestVideoFrameCallback(tick); };
  const stop = () => { turn++; if (stream) stream.getTracks().forEach((t) => t.stop()); stream = null; video.srcObject = null; };
  return {
    fake: false, el: video, facing: 'environment',
    async open(facing = 'environment') {
      stop(); // iOS 는 앞·뒤를 바꿀 때 먼저 놓아야 합니다
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw Object.assign(new Error('no camera api'), { name: 'NotSupportedError' });
      const mine = turn;
      const got = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
      // 여는 사이에 다시 열었거나 껐으면 이 카메라는 놓습니다.
      if (mine !== turn) { got.getTracks().forEach((t) => t.stop()); return; }
      stream = got; frameAt = performance.now();
      this.facing = facing;
      video.muted = true; video.playsInline = true;
      video.srcObject = stream;
      if (!counting && video.requestVideoFrameCallback) { counting = true; video.requestVideoFrameCallback(tick); }
      await video.play().catch(() => {});
    },
    get mirrored() { return this.facing === 'user'; },
    size() { return { w: video.videoWidth, h: video.videoHeight }; },
    draw(now) { if (!counted && video.currentTime !== lastTime) { lastTime = video.currentTime; frameAt = now; seq++; } },
    get frameAt() { return frameAt; },
    get seq() { return seq; }, // 새 장면이 올 때마다 1씩
    stop
  };
}

// scene: 1 공원 3명 · 2 체육관 2명 · 3 같은 옷 2명. look: 화면 가운데에 둘 사진 위치(0~1). zoom: 확대.
export function createFakeCamera(canvas, { scene = 1, look = [0.5, 0.4], zoom = 1.3 } = {}) {
  let img = null, seq = 0, drawnAt = 0;
  return {
    fake: true, el: canvas, facing: 'environment', mirrored: false, look,
    async open(facing = 'environment') {
      this.facing = facing;
      if (img) return;
      img = new Image();
      img.src = new URL(`./demo/scene${clamp(Number(scene) || 1, 1, 3)}.jpg`, import.meta.url).href;
      await img.decode();
      canvas.width = 720; canvas.height = 1280;
    },
    size() { return { w: canvas.width, h: canvas.height }; },
    get seq() { return seq; },
    draw(now) {
      if (!img || now - drawnAt < 24) return;
      drawnAt = now; seq++;
      const g = canvas.getContext('2d');
      const z = Math.max(1.012, zoom) + Math.sin(now / 2300) * 0.006;
      const x = this.look[0] + Math.sin(now / 1700) * 0.008, y = this.look[1] + Math.sin(now / 2100) * 0.005;
      g.drawImage(img, clamp(360 - x * 720 * z, 720 - 720 * z, 0), clamp(640 - y * 1280 * z, 1280 - 1280 * z, 0), 720 * z, 1280 * z);
    },
    stop() {}
  };
}
