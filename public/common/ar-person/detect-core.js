// 사람 찾기(MediaPipe ObjectDetector, EfficientDet-Lite0). 워커와 메인 스레드가 같이 씁니다.
// 버전을 0.10.35 로 고정합니다. 1.x 묶음에는 외부로 사용 기록을 보내는 주소가 들어 있어 쓰지 않습니다.
export const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35';
const MODELS = 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0';
export const VARIANTS = [
  // GPU 가 되면 float16, 안 되면 CPU int8(더 작고 느림). int8 은 GPU 에서 아무것도 못 찾아 짝을 고정합니다.
  { delegate: 'GPU', url: `${MODELS}/float16/1/efficientdet_lite0.tflite`, bytes: 7254339 },
  { delegate: 'CPU', url: `${MODELS}/int8/1/efficientdet_lite0.tflite`, bytes: 4602795 }
];

const STALL_MS = 15000; // 한 바이트도 안 오면 끊고 알립니다(막대만 멈춘 채 기다리지 않게)
export async function download(url, bytes, onProgress, stallMs = STALL_MS) {
  const ctl = new AbortController();
  let stalled = false, timer = 0;
  const beat = () => { clearTimeout(timer); timer = setTimeout(() => { stalled = true; ctl.abort(); }, stallMs); };
  beat();
  try { return await receive(url, bytes, onProgress, ctl.signal, beat); } catch (e) {
    throw stalled ? Object.assign(new Error(`stalled ${url}`), { stalled: true }) : e;
  } finally { clearTimeout(timer); }
}
async function receive(url, bytes, onProgress, signal, beat) {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  if (!res.body || !res.body.getReader) return new Uint8Array(await res.arrayBuffer());
  const reader = res.body.getReader(), parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    beat();
    parts.push(value); got += value.length;
    onProgress(Math.min(1, got / bytes));
  }
  const out = new Uint8Array(got);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

export async function createCore(variant, model, asModule) {
  const { FilesetResolver, ObjectDetector } = await import(/* 고정 버전 */ `${MP}/vision_bundle.mjs`);
  const files = await FilesetResolver.forVisionTasks(`${MP}/wasm`, asModule);
  const od = await ObjectDetector.createFromOptions(files, {
    baseOptions: { modelAssetBuffer: model, delegate: variant.delegate },
    runningMode: 'IMAGE', categoryAllowlist: ['person'], scoreThreshold: 0.35, maxResults: 8
  });
  return (image) => od.detect(image).detections.map((d) => ({ x: d.boundingBox.originX, y: d.boundingBox.originY, w: d.boundingBox.width, h: d.boundingBox.height, score: d.categories[0].score }));
}
