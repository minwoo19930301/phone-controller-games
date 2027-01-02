// 검출 사이를 메우는 움직임 추적. 작은 흑백 장면 두 장에서 카메라가 돈 만큼과 사람 상자가 움직인 만큼을 잽니다.
// DOM 이 없는 순수 계산이라 node 시험이 같이 씁니다. 장면은 직전 한 장만 들고 있고 어디에도 남기지 않습니다.
const R = 3; // 7×7 창
const median = (a, n) => { const s = a.subarray(0, n).sort(); return n ? s[n >> 1] : 0; };

export function toGray(rgba, out) {
  for (let i = 0, j = 0; j < out.length; i += 4, j++) out[j] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
  return out;
}
function halve(src, w, h, dst) {
  const W = w >> 1, H = h >> 1;
  for (let y = 0; y < H; y++) for (let x = 0, p = y * 2 * w, q = y * W; x < W; x++, p += 2, q++) dst[q] = (src[p] + src[p + 1] + src[p + w] + src[p + w + 1] + 2) >> 2;
}

export function createFlow(w, h) {
  const size = [[w, h], [w >> 1, h >> 1], [w >> 2, h >> 2]];
  const pyramid = () => size.map(([a, b]) => new Uint8Array(a * b));
  let prev = pyramid(), cur = pyramid(), have = 0;
  const T = new Float32Array(49), GX = new Float32Array(49), GY = new Float32Array(49);
  const out = { x: 0, y: 0 };

  function push(gray) {
    [prev, cur] = [cur, prev];
    cur[0].set(gray);
    halve(cur[0], w, h, cur[1]); halve(cur[1], size[1][0], size[1][1], cur[2]);
    have++;
  }
  // 한 점이 어디로 갔는지(피라미드 Lucas-Kanade). 창 평균을 빼서 자동 노출이 바뀌어도 흔들리지 않습니다.
  function point(px, py, gx, gy) {
    let dx = gx / 4, dy = gy / 4;
    for (let l = 2; l >= 0; l--) {
      const [W, H] = size[l], A = prev[l], B = cur[l], k = 1 << l;
      const x = Math.round(px / k), y = Math.round(py / k);
      if (x < R + 1 || y < R + 1 || x >= W - R - 1 || y >= H - R - 1) { if (l) { dx *= 2; dy *= 2; continue; } return false; }
      let mean = 0, a = 0, b = 0, c = 0, n = 0;
      for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++, n++) {
        const q = (y + j) * W + x + i;
        const sx = (A[q + 1] - A[q - 1]) / 2, sy = (A[q + W] - A[q - W]) / 2;
        T[n] = A[q]; mean += A[q]; GX[n] = sx; GY[n] = sy; a += sx * sx; b += sx * sy; c += sy * sy;
      }
      mean /= 49;
      const det = a * c - b * b, low = (a + c - Math.sqrt((a - c) ** 2 + 4 * b * b)) / 2;
      if (low < 90) { if (l) { dx *= 2; dy *= 2; continue; } return false; } // 민무늬
      let err = 0;
      for (let step = 0; step < (l ? 5 : 6); step++) {
        const X = x + dx, Y = y + dy, ix = Math.floor(X), iy = Math.floor(Y);
        if (ix < R || iy < R || ix >= W - R - 1 || iy >= H - R - 1) return false;
        const fx = X - ix, fy = Y - iy, w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
        let m = 0, ex = 0, ey = 0, sgx = 0, sgy = 0; n = 0; err = 0;
        const I = point.I;
        for (let j = -R; j <= R; j++) for (let i = -R, q = (iy + j) * W + ix - R; i <= R; i++, q++, n++) { const v = B[q] * w00 + B[q + 1] * w10 + B[q + W] * w01 + B[q + W + 1] * w11; I[n] = v; m += v; }
        m = m / 49 - mean;
        for (n = 0; n < 49; n++) { const e = I[n] - T[n] - m; ex += e * GX[n]; ey += e * GY[n]; err += Math.abs(e); }
        const ux = (c * ex - b * ey) / det, uy = (a * ey - b * ex) / det;
        dx -= ux; dy -= uy;
        if (Math.abs(ux) + Math.abs(uy) < 0.03) break;
      }
      if (l) { dx *= 2; dy *= 2; } else if (err / 49 > 20) return false;
    }
    out.x = dx; out.y = dy;
    return true;
  }
  point.I = new Float32Array(49);

  const DX = new Float32Array(64), DY = new Float32Array(64), PX = new Float32Array(64), PY = new Float32Array(64), tmp = new Float32Array(2100);
  const inBox = (b, x, y) => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h;
  function coarse() {
    // 빠르게 휘두를 때: 가장 작은 장면을 통째로 밀어 봅니다.
    const [W, H] = size[2], A = prev[2], B = cur[2], M = 7;
    let best = Infinity, bx = 0, by = 0, sa = 0, sb = 0;
    for (let i = 0; i < A.length; i += 3) { sa += A[i]; sb += B[i]; }
    const lift = (sb - sa) / (A.length / 3);
    for (let v = -M; v <= M; v++) for (let u = -M; u <= M; u++) {
      let s = 0;
      for (let y = M; y < H - M; y += 3) for (let x = M, q = y * W + M; x < W - M; x += 3, q += 3) { const e = B[q + v * W + u] - A[q] - lift; s += e < 0 ? -e : e; }
      s *= 1 + 0.004 * (Math.abs(u) + Math.abs(v));
      if (s < best) { best = s; bx = u; by = v; }
    }
    return [bx * 4, by * 4];
  }
  // 카메라가 돈 만큼. avoid: 사람 상자들(배경만 봅니다)
  function camera(avoid = []) {
    if (have < 2) return { dx: 0, dy: 0, q: 0 };
    const [gx, gy] = coarse();
    let n = 0, asked = 0;
    for (let j = 0; j < 8; j++) for (let i = 0; i < 6; i++) {
      const x = w * (0.09 + 0.164 * i), y = h * (0.06 + 0.125 * j);
      if (avoid.some((b) => inBox(b, x, y))) continue;
      asked++;
      if (point(x, y, gx, gy)) { DX[n] = out.x; DY[n] = out.y; n++; }
    }
    if (n < 5) return { dx: gx, dy: gy, q: 0 };
    tmp.set(DX.subarray(0, n)); const dx = median(tmp, n);
    tmp.set(DY.subarray(0, n)); const dy = median(tmp, n);
    let good = 0;
    for (let i = 0; i < n; i++) if (Math.abs(DX[i] - dx) + Math.abs(DY[i] - dy) < 3) good++;
    return { dx, dy, q: good / Math.max(1, asked) };
  }
  // 상자 속 사람(몸통·머리)이 움직인 만큼. guess: 먼저 짐작한 움직임. front: 앞을 가린 상자들. cam: 카메라가 돈 만큼
  function motion(box, full, guess, front = [], cam = null) {
    if (have < 2) return null;
    let n = 0, asked = 0;
    for (let j = 0; j < 8; j++) for (let i = 0; i < 5; i++) {
      const x = box.x + box.w * (0.26 + 0.12 * i), y = box.y + full * (0.05 + 0.075 * j);
      if (x < 4 || y < 4 || x > w - 5 || y > h - 5 || front.some((b) => inBox(b, x, y))) continue;
      asked++;
      if (point(x, y, guess.dx, guess.dy)) { DX[n] = out.x; DY[n] = out.y; PX[n] = x; PY[n] = y; n++; }
    }
    if (n < 5) return null;
    if (cam) {
      // 옆으로 걷는 사람은 상자보다 좁아 배경 점이 섞입니다. 카메라와 똑같이 움직인 점(배경)과 따로 움직인 점(사람)이 갈리면 사람 쪽만 씁니다.
      let k = 0;
      for (let i = 0; i < n; i++) if (Math.abs(DX[i] - cam.dx) + Math.abs(DY[i] - cam.dy) > 0.75) tmp[k++] = DX[i];
      if (k >= 4 && k < n && k >= n * 0.2) {
        const mx = median(tmp, k);
        let same = 0;
        for (let i = 0; i < n; i++) if (Math.abs(DX[i] - cam.dx) + Math.abs(DY[i] - cam.dy) > 0.75 && Math.abs(DX[i] - mx) < 0.8 + 0.25 * Math.abs(mx - cam.dx)) same++;
        if (same >= k * 0.55 && Math.abs(mx - cam.dx) > 0.7) {
          let m = 0;
          for (let i = 0; i < n; i++) if (Math.abs(DX[i] - cam.dx) + Math.abs(DY[i] - cam.dy) > 0.75) { DX[m] = DX[i]; DY[m] = DY[i]; PX[m] = PX[i]; PY[m] = PY[i]; m++; }
          asked = Math.max(m, asked - (n - m)); n = m;
        }
      }
    }
    tmp.set(DX.subarray(0, n)); let dx = median(tmp, n);
    tmp.set(DY.subarray(0, n)); let dy = median(tmp, n);
    const room = 0.9 + 0.012 * full + 0.12 * Math.hypot(dx - guess.dx, dy - guess.dy);
    let k = 0, sx = 0, sy = 0;
    for (let i = 0; i < n; i++) if (Math.abs(DX[i] - dx) < room && Math.abs(DY[i] - dy) < room) { sx += DX[i]; sy += DY[i]; DX[k] = DX[i]; DY[k] = DY[i]; PX[k] = PX[i]; PY[k] = PY[i]; k++; }
    const q = k / asked;
    if (k < 4) return null;
    dx = sx / k; dy = sy / k;
    let m = 0;
    for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) {
      const d0 = Math.hypot(PX[i] - PX[j], PY[i] - PY[j]);
      if (d0 < full * 0.16) continue;
      tmp[m++] = Math.hypot(PX[i] + DX[i] - PX[j] - DX[j], PY[i] + DY[i] - PY[j] - DY[j]) / d0;
    }
    const s = m > 8 ? Math.max(0.96, Math.min(1.04, median(tmp, m))) : 1;
    // 크기는 점들의 중심을 기준으로 바뀝니다.
    let cx = 0, cy = 0;
    for (let i = 0; i < k; i++) { cx += PX[i]; cy += PY[i]; }
    return { dx, dy, s, q, cx: cx / k, cy: cy / k };
  }
  return { push, camera, motion, w, h, reset() { have = 0; }, get ready() { return have > 1; } };
}
