// 사람 하나의 몸 모양(가림판)을 찾는 워커. 그림은 이 폰 안에서만 오가고, 돌려주는 것은 모양뿐입니다.
import { MP } from '/common/ar-person/detect-core.js';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite'; // 250KB, Apache-2.0
const N = 192, ROWS = 32;
let seg = null;
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
async function init(delegate) {
  const { FilesetResolver, ImageSegmenter } = await import(`${MP}/vision_bundle.mjs`);
  const files = await FilesetResolver.forVisionTasks(`${MP}/wasm`, true);
  seg = await ImageSegmenter.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'IMAGE', outputCategoryMask: false, outputConfidenceMasks: true });
}
// box: 잘라 낸 정사각형 안에서 몸통 상자(0~1), others: 같이 보이는 다른 사람 상자.
// 몸통에서 이어진 곳만 이 사람으로 봅니다. 상자는 팔을 뺀 폭이라 옆으로 넉넉히 퍼지게 두고, 옆 사람과는 가까운 쪽으로 나눕니다.
const mark = new Uint8Array(N * N), queue = new Int32Array(N * N), soft = new Float32Array(N * N);
function shape(m, w, h, box, others) {
  const out = new Uint8ClampedArray(N * N * 4), rows = [], cx = box.x + box.w / 2;
  const reach = Math.max(box.w * 1.15, box.h * 0.36); // 가운데에서 옆으로 이만큼까지
  for (let y = 0; y < N; y++) {
    const v = (y + 0.5) / N, fy = smooth(box.y - box.h * 0.12, box.y - box.h * 0.06, v) * (1 - smooth(box.y + box.h, box.y + box.h + 0.05, v));
    const near = others.filter((o) => v > o.y - 0.02 && v < o.y + o.h + 0.02);
    for (let x = 0; x < N; x++) {
      const u = (x + 0.5) / N, d = Math.abs(u - cx) / box.w;
      let a = smooth(0.5, 0.9, m[Math.floor(v * h) * w + Math.floor(u * w)]) * fy * (1 - smooth(reach * 0.9, reach, Math.abs(u - cx)));
      for (const o of near) if (a > 0) { const e = Math.abs(u - o.x - o.w / 2) / o.w; a *= smooth(-0.10, 0.14, e - d); }
      soft[y * N + x] = a;
    }
  }
  mark.fill(0);
  let head = 0, tail = 0, area = 0;
  const add = (i) => { if (!mark[i] && soft[i] > 0.12) { mark[i] = 1; queue[tail++] = i; } };
  for (let y = Math.floor((box.y + box.h * 0.2) * N); y < (box.y + box.h * 0.6) * N; y++) for (let x = Math.floor((cx - box.w * 0.22) * N); x < (cx + box.w * 0.22) * N; x++) if (x >= 0 && y >= 0 && x < N && y < N && soft[y * N + x] > 0.6) add(y * N + x);
  while (head < tail) { const i = queue[head++], x = i % N; if (x > 0) add(i - 1); if (x < N - 1) add(i + 1); if (i >= N) add(i - N); if (i < N * (N - 1)) add(i + N); }
  for (let i = 0; i < N * N; i++) {
    out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = 255;
    if (!mark[i]) continue;
    out[i * 4 + 3] = soft[i] * 255;
    const u = (i % N + 0.5) / N;
    if (u > box.x && u < box.x + box.w) area += soft[i];
  }
  // 높이마다 몸의 왼쪽·오른쪽 끝(사람 상자 비율, 0보다 작거나 1보다 클 수 있음). 끈이 몸 폭에 맞게 감기게 합니다.
  const mid = Math.round(cx * N);
  for (let k = 0; k < ROWS; k++) {
    const y = Math.max(0, Math.min(N - 1, Math.round((box.y + box.h * (k + 0.5) / ROWS) * N)));
    const on = (x) => out[(y * N + x) * 4 + 3] > 110;
    let l = Math.max(0, Math.min(N - 1, mid)), r = l;
    if (!on(l)) { let d = 1; while (d < N / 5 && !(on(Math.max(0, l - d)) || on(Math.min(N - 1, l + d)))) d++; l = on(Math.max(0, l - d)) ? l - d : l + d; l = r = Math.max(0, Math.min(N - 1, l)); }
    if (!on(l)) { rows.push(null); continue; }
    while (l > 0 && on(l - 1)) l--;
    while (r < N - 1 && on(r + 1)) r++;
    rows.push([(l / N - box.x) / box.w, ((r + 1) / N - box.x) / box.w]);
  }
  return { out, rows, area: area / (box.w * box.h * N * N || 1) };
}
self.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.type === 'init') {
      try { await init('GPU'); } catch (err) { await init('CPU'); }
      self.postMessage({ type: 'ready' }); return;
    }
    const t0 = performance.now(), res = seg.segment(m.image), c = res.confidenceMasks[0];
    const r = shape(c.getAsFloat32Array(), c.width, c.height, m.box, m.others || []);
    res.close(); m.image.close();
    self.postMessage({ type: 'mask', id: m.id, pixels: r.out.buffer, rows: r.rows, area: r.area, ms: performance.now() - t0 }, [r.out.buffer]);
  } catch (err) { self.postMessage({ type: 'error', id: m.id, message: String((err && err.message) || err) }); }
};
