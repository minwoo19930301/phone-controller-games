// 표시 영역 비율은 화면 배치와 축소 후 가시성 검사에서 함께 씁니다.
export function pictureLayout(width, height, aspect) {
  const hudh = Math.min(300, Math.max(110, height * 0.21));
  const boardh = Math.min(130, Math.max(70, height * 0.13));
  const availH = height - hudh - boardh - 12;
  const w = Math.max(200, Math.min(width - 24, availH * 2 / aspect));
  return { hudh, boardh, w: Math.round(w), h: Math.round(w * aspect / 2) };
}

// 명화는 원본 한 장과 장면별 위치만 전송합니다. 두 캔버스 모두 같은 배율로 한 번만 그립니다.
// 사물의 윤곽은 유지하면서 세부 위치를 바꿉니다. 타원 경계에서 이동량과 기울기가 모두 0입니다.
function shiftDetail(source, target, x, y, rw, rh, [dx, dy], zoom = 0) {
  const w = rw * 2, h = rh * 2;
  const pixels = source.getImageData(x - rw, y - rh, w, h);
  const src = pixels.data.slice();
  for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) {
    const t = 1 - ((u - rw) / rw) ** 2 - ((v - rh) / rh) ** 2;
    if (t <= 0) continue;
    const sx = Math.max(0, Math.min(w - 1.001, u + (dx * rw - zoom * (u - rw)) * t * t));
    const sy = Math.max(0, Math.min(h - 1.001, v + (dy * rh - zoom * (v - rh)) * t * t));
    const i = Math.floor(sx), j = Math.floor(sy);
    const a = sx - i, b = sy - j;
    for (let c = 0; c < 3; c++) {
      const p = (j * w + i) * 4 + c, q = p + w * 4;
      pixels.data[(v * w + u) * 4 + c] =
        (src[p] * (1 - a) + src[p + 4] * a) * (1 - b) + (src[q] * (1 - a) + src[q + 4] * a) * b;
    }
  }
  target.putImageData(pixels, x - rw, y - rh);
}

export function drawPictures(left, right, scene, a, b) {
  const { w, h } = scene;
  for (const canvas of [left, right]) {
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d', { willReadFrequently: canvas === left }).drawImage(canvas === left ? a : b || a, 0, 0, w, h);
  }
  if (!scene.gallery) return;

  const target = right.getContext('2d');
  const patch = document.createElement('canvas');
  for (const { x, y, rx, ry, from, shift, zoom } of scene.diffs) {
    const cx = Math.round(x * w), cy = Math.round(y * h);
    const rw = Math.floor(rx * w), rh = Math.floor(ry * w);
    if (shift) {
      shiftDetail(left.getContext('2d'), target, cx, cy, rw, rh, shift, zoom);
      continue;
    }
    patch.width = 2 * rw;
    patch.height = 2 * rh;
    const ctx = patch.getContext('2d');
    ctx.translate(rw, rh);
    if (from) ctx.drawImage(left, -Math.round(from[0] * w), -Math.round(from[1] * h));
    else {
      ctx.scale(-1, 1);
      ctx.drawImage(left, -cx, -cy);
    }
    // 경계의 붓자국이 이어지도록 안쪽에서 부드럽게 합성하고, 판정 타원 밖은 그대로 둡니다.
    ctx.scale(rw, rh);
    const alpha = ctx.createRadialGradient(0, 0, 0.53, 0, 0, 0.95);
    alpha.addColorStop(0, '#fff');
    alpha.addColorStop(1, 'transparent');
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = alpha;
    ctx.fillRect(-1, -1, 2, 2);
    target.drawImage(patch, cx - rw, cy - rh);
  }
}
