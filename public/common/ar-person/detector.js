// 사람 찾기 준비: 워커를 먼저 시도하고, 안 되면 메인 스레드. 준비할 때 예시 사진으로 정말 찾는지 확인합니다.
import { VARIANTS, MP, download, createCore } from './detect-core.js';

async function inWorker(variant, model) {
  const w = new Worker(new URL('./detect-worker.js', import.meta.url), { type: 'module' });
  let id = 0, warm = false;
  const waiting = new Map();
  await new Promise((res, rej) => {
    const timer = setTimeout(() => rej(new Error('worker timeout')), 15000);
    w.onerror = (e) => { clearTimeout(timer); rej(new Error(e.message || 'worker error')); };
    w.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'ready') { clearTimeout(timer); res(); return; }
      if (m.type === 'error' && m.id === undefined) { clearTimeout(timer); rej(new Error(m.message)); return; }
      const p = waiting.get(m.id);
      if (!p) return;
      waiting.delete(m.id);
      if (m.type === 'boxes') p.res(m); else p.rej(new Error(m.message));
    };
    w.postMessage({ type: 'init', variant, model: model.slice() });
  }).catch((err) => { w.terminate(); throw err; });
  return {
    where: 'worker',
    async detect(canvas) {
      const image = await createImageBitmap(canvas);
      const n = ++id;
      return new Promise((res, rej) => {
        const timer = setTimeout(() => { waiting.delete(n); rej(new Error('detect timeout')); }, warm ? 4000 : 15000); // 첫 번은 GPU 준비가 오래 걸립니다
        waiting.set(n, { res: (m) => { warm = true; clearTimeout(timer); res(m); }, rej: (e) => { clearTimeout(timer); rej(e); } });
        w.postMessage({ type: 'frame', id: n, image }, [image]);
      });
    },
    close: () => w.terminate()
  };
}
async function onMain(variant, model) {
  const run = await createCore(variant, model.slice(), false);
  return { where: 'main', async detect(canvas) { const t0 = performance.now(); const boxes = run(canvas); return { boxes, ms: performance.now() - t0 }; }, close() {} };
}

async function selfTest(det) {
  const img = new Image();
  img.src = new URL('./demo/scene3.jpg', import.meta.url).href;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = 360; c.height = 640;
  c.getContext('2d').drawImage(img, 0, 0, 360, 640);
  const r = await det.detect(c);
  if (!r.boxes.length) throw new Error('self test found nobody');
}

export async function createDetector(onProgress = () => {}, { delegate } = {}) {
  onProgress(0.02);
  // wasm 은 MediaPipe 가 다시 받지만 브라우저 캐시에서 나옵니다. 여기서는 진행 막대를 위해 먼저 받습니다.
  await download(`${MP}/wasm/vision_wasm_module_internal.wasm`, 11153641, (p) => onProgress(0.02 + p * 0.4)).catch((e) => { if (e.stalled) throw e; });
  let lastError = null;
  for (const variant of VARIANTS.filter((v) => !delegate || v.delegate === delegate)) {
    let model;
    try { model = await download(variant.url, variant.bytes, (p) => onProgress(0.42 + p * 0.5)); } catch (e) { if (e.stalled) throw e; lastError = e; continue; }
    for (const make of [inWorker, onMain]) {
      let det = null;
      try {
        det = await make(variant, model);
        await selfTest(det);
        onProgress(1);
        det.delegate = variant.delegate;
        return det;
      } catch (e) { lastError = e; if (det) det.close(); console.warn('[ar-person] detector', variant.delegate, make.name, e.message); }
    }
  }
  throw lastError || new Error('no detector');
}
