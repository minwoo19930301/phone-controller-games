// 카메라로 상대를 겨눠 누구인지 알아보기. 게임 규칙은 없습니다. 쓰는 법은 README.md.
// 사진·영상은 이 폰에서만 처리하고, 밖으로 나갈 수 있는 값은 옷 색 특징값(숫자)과 색 두 개뿐입니다.
import { createCamera, createFakeCamera } from './camera.js';
import { createDetector } from './detector.js';
import * as P from './person.mjs';

const DETECT_GAP_MS = 55; // 초당 18번까지만(배터리)
const STALL_MS = 2000; // 이만큼 새 장면이 없으면 카메라가 멈춘 것
const iou = (a, b) => {
  const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)), y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return x * y / (a.w * a.h + b.w * b.h - x * y || 1);
};

export function createArPerson({ video, canvas, fake = null }) {
  const camera = fake ? createFakeCamera(canvas, fake) : createCamera(video);
  const work = document.createElement('canvas');
  const wg = work.getContext('2d', { willReadFrequently: true });
  let detector = null, tracks = [], nextId = 1, busy = false, lastAt = 0, ms = 0, count = 0, fps = 0, fpsAt = performance.now();
  let roster = [], self = null, anyPerson, reg = null, raf = 0, closed = false, seenAt = 0;
  const listeners = new Set();

  const grab = (r) => (r.w >= 3 && r.h >= 3 ? wg.getImageData(Math.round(r.x), Math.round(r.y), Math.round(r.w), Math.round(r.h)).data : null);
  function sample(box) {
    const rg = P.regions(box, work.width, work.height);
    const up = grab(rg.upper);
    if (!up) return null;
    const lows = rg.lower && rg.lower.map(grab).filter(Boolean);
    const low = lows && lows.length ? lows : null;
    return { d: P.makeDescriptor(up, low), cu: P.meanColor(up), cl: P.meanColor(low ? low[0] : up) };
  }
  function identify(tr) {
    const r = P.identifyIn(tr.d, roster, self, { anyPerson: anyPerson ?? roster.length === 2 });
    tr.slot = r.slot; tr.confidence = r.conf; tr.why = r.why;
  }
  function update(boxes, now) {
    const free = new Set(tracks);
    for (const b of boxes) {
      if (b.w < 14 || b.h < 40) continue;
      let best = null, top = 0.25;
      for (const tr of free) { const v = iou(tr.box, b); if (v > top) { top = v; best = tr; } }
      if (best) { free.delete(best); for (const k of ['x', 'y', 'w', 'h']) best.box[k] += (b[k] - best.box[k]) * 0.6; } else { best = { id: nextId++, box: { x: b.x, y: b.y, w: b.w, h: b.h }, hist: [] }; tracks.push(best); }
      best.seen = now;
      const seen = sample(best.box);
      if (seen) {
        best.hist.push(seen.d); if (best.hist.length > 6) best.hist.shift();
        best.d = P.averageDescriptors(best.hist); best.cu = seen.cu; best.cl = seen.cl;
      }
      identify(best);
    }
    tracks = tracks.filter((tr) => now - tr.seen < 320);
    if (reg) collect(now);
  }
  const stalled = () => !camera.fake && camera.frameAt > 0 && performance.now() - camera.frameAt > STALL_MS;
  async function step(now) {
    if (!detector || busy || closed || now - lastAt < DETECT_GAP_MS || document.hidden || stalled()) return;
    const { w, h } = camera.size();
    if (!w || !h) return;
    busy = true; lastAt = now;
    const k = 800 / Math.max(w, h), W = Math.round(w * k), H = Math.round(h * k);
    if (work.width !== W || work.height !== H) { work.width = W; work.height = H; tracks = []; }
    wg.drawImage(camera.el, 0, 0, W, H);
    try {
      const res = await detector.detect(work);
      ms += (res.ms - ms) * 0.2; count++;
      if (!closed) { seenAt = performance.now(); update(res.boxes, seenAt); }
    } catch (e) { console.warn('[ar-person] detect', e.message); }
    busy = false;
  }
  function loop(now) {
    camera.draw(now);
    step(now);
    // 멈춘 그림 속 사람을 계속 겨누지 않게 합니다.
    if (tracks.length && (stalled() || performance.now() - seenAt > STALL_MS)) tracks = [];
    if (now - fpsAt > 1000) { fps = count * 1000 / (now - fpsAt); count = 0; fpsAt = now; }
    if (reg) progress(now);
    for (const fn of listeners) fn(now);
    if (!closed) raf = requestAnimationFrame(loop);
  }

  // ---------- 옷 등록 ----------
  // 화면 가운데 가까이에 크게 보이는 사람
  function mainTrack() {
    let best = null, score = 0;
    for (const tr of tracks) {
      if (!tr.d || tr.box.h <= work.height * 0.3) continue;
      const v = tr.box.w * tr.box.h * (1 - Math.abs(tr.box.x + tr.box.w / 2 - work.width / 2) / work.width);
      if (v > score) { best = tr; score = v; }
    }
    return best;
  }
  function collect(now) {
    if (now < reg.from) return;
    const tr = mainTrack(), seen = tr && sample(tr.box);
    if (!seen) return;
    reg.frames.push(seen);
    if (reg.frames.length >= 8) finish({ d: P.averageDescriptors(reg.frames.map((f) => f.d)), cu: seen.cu, cl: seen.cl });
  }
  function progress(now) {
    const left = Math.max(0, Math.ceil((reg.from - now) / 1000));
    reg.onState({ left, visible: Boolean(mainTrack()) });
    if (now - reg.from > reg.timeout) finish(null);
  }
  function finish(profile) { const r = reg; reg = null; if (r) r.done(profile); }

  return {
    camera,
    openCamera: (facing) => camera.open(facing),
    // 모델 받기. 처음 한 번 약 11MB. 실패하면 던집니다.
    async load(onProgress, opts) { if (!detector) detector = await createDetector(onProgress, opts); if (closed) detector.close(); },
    start() { if (!raf && !closed) raf = requestAnimationFrame(loop); },
    onFrame(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    // 명단: [{ slot, d, ...아무 값 }]. self: 내 slot. anyPerson 을 생략하면 명단이 2명일 때 켜집니다.
    setRoster(list, opts = {}) { roster = list; if ('self' in opts) self = opts.self; anyPerson = opts.anyPerson; for (const tr of tracks) identify(tr); },
    // seconds 뒤부터 모아 { d, cu, cl } 을 돌려줍니다. 취소·시간 초과면 null.
    register({ seconds = 4, timeoutMs = 15000, onState = () => {} } = {}) {
      finish(null);
      return new Promise((done) => { reg = { from: performance.now() + seconds * 1000, frames: [], timeout: timeoutMs, onState, done }; });
    },
    cancelRegister: () => finish(null),
    registrationTarget: () => (reg ? mainTrack() : null),
    // 지금 조준점(화면 가운데)의 사람. pad: 상자 폭에 대한 여유 비율. 아무도 없으면 null.
    aim({ pad = 0 } = {}) {
      if (!work.width) return null;
      return P.aimAt(tracks, work.width, work.height, { pad, roster, self, anyPerson: anyPerson ?? roster.length === 2 });
    },
    get tracks() { return tracks; },
    // 카메라 그림이 2초 넘게 멈췄는지. true 면 openCamera 를 다시 부르세요.
    get cameraStalled() { return stalled(); },
    get frame() { return { w: work.width, h: work.height }; },
    // 검출 좌표 상자를 화면(viewW×viewH, object-fit: cover) 좌표로
    toScreen(b, viewW, viewH) {
      const s = Math.max(viewW / (work.width || viewW), viewH / (work.height || viewH));
      const x = (viewW - work.width * s) / 2 + b.x * s, w = b.w * s;
      return { x: camera.mirrored ? viewW - x - w : x, y: (viewH - work.height * s) / 2 + b.y * s, w, h: b.h * s };
    },
    get info() { return { fps: +fps.toFixed(1), ms: Math.round(ms), where: detector && detector.where, delegate: detector && detector.delegate, work: [work.width, work.height] }; },
    stop() { closed = true; cancelAnimationFrame(raf); raf = 0; finish(null); camera.stop(); if (detector) detector.close(); detector = null; tracks = []; }
  };
}
