// 사람 하나의 진짜 몸 모양을 찾는 워커(MediaPipe Selfie Segmenter, 약 250KB, Apache-2.0). 그림은 이 폰 안에서만 오가고, 돌려주는 것은 모양뿐입니다.
import { MP } from './detect-core.js';
import { cutBody } from './body.mjs';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite';
let seg = null;
async function init(delegate) {
  const { FilesetResolver, ImageSegmenter } = await import(`${MP}/vision_bundle.mjs`);
  const files = await FilesetResolver.forVisionTasks(`${MP}/wasm`, true);
  seg = await ImageSegmenter.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'IMAGE', outputCategoryMask: false, outputConfidenceMasks: true });
}
self.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.type === 'init') {
      try { await init('GPU'); } catch (err) { await init('CPU'); }
      self.postMessage({ type: 'ready' }); return;
    }
    const t0 = performance.now(), res = seg.segment(m.image), c = res.confidenceMasks[0];
    const r = cutBody(c.getAsFloat32Array(), c.width, c.height, m.box, m.others);
    res.close(); m.image.close();
    self.postMessage({ type: 'body', id: m.id, ...r, ms: performance.now() - t0 }, [r.data.buffer]);
  } catch (err) { self.postMessage({ type: 'error', id: m.id, message: String((err && err.message) || err) }); }
};
