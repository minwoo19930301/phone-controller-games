// 사람 찾기를 따로 돌리는 워커. 그림은 이 폰 안에서만 오갑니다.
import { createCore } from './detect-core.js';
let detect = null;
self.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.type === 'init') { detect = await createCore(m.variant, m.model, true); self.postMessage({ type: 'ready' }); return; }
    const t0 = performance.now();
    const boxes = detect(m.image);
    if (m.image.close) m.image.close();
    self.postMessage({ type: 'boxes', id: m.id, boxes, ms: performance.now() - t0 });
  } catch (err) {
    self.postMessage({ type: 'error', id: m.id, message: String((err && err.message) || err) });
  }
};
