// 카메라로 상대를 겨눠 누구인지 알아보기. 게임 규칙은 없습니다. 쓰는 법은 README.md.
// 사진·영상은 이 폰에서만 처리하고, 밖으로 나갈 수 있는 값은 옷 색 특징값(숫자)과 색 두 개뿐입니다.
import { createCamera, createFakeCamera } from './camera.js';
import { createDetector } from './detector.js';
import { createTracker } from './track.mjs';
import { createFlow, toGray } from './flow.mjs';
import { createSilhouette } from './silhouette.mjs';
import { createBodies } from './body.js';
import * as P from './person.mjs';

const DETECT_GAP_MS = 55; // 초당 18번까지만(배터리)
const STALL_MS = 2000; // 이만큼 새 장면이 없으면 카메라가 멈춘 것
const FLOW_SIDE = 320; // 움직임을 재는 작은 장면의 긴 변
const FULL_RATE_MS = 5 * 60000; // 발열: 이 뒤로는 검출 간격을 늘립니다(사이는 움직임 추적이 메웁니다)

// view: 화면에 보일 <canvas>(선택). 추적에 쓴 바로 그 장면이 여기에 그려집니다. <video> 는 효과보다 한두 장면 앞서 보이므로 숨기고 이것을 보이세요.
// outline: 몸에 빛을 입히는 게임은 true. 진짜 몸 모양을 찾는 작은 모델(약 250KB)을 하나 더 씁니다(ap.silhouette).
export function createArPerson({ video, canvas, fake = null, view = null, outline = false }) {
  const camera = fake ? createFakeCamera(canvas, fake) : createCamera(video);
  const pad = () => { const c = document.createElement('canvas'); return [c, c.getContext('2d', { willReadFrequently: true })]; };
  const [work, wg] = pad(), [small, sg] = pad(), [swatch, cg] = pad();
  swatch.width = swatch.height = 12;
  const mid = document.createElement('canvas'), mg = mid.getContext('2d', { alpha: false });
  const tiny = document.createElement('canvas'), tg = tiny.getContext('2d', { alpha: false });
  const full = view || document.createElement('canvas'), fg = full.getContext('2d', { alpha: false });
  const tracker = createTracker();
  let detector = null, busy = false, lastAt = 0, ms = 0, count = 0, fps = 0, fpsAt = performance.now(), startedAt = 0;
  let roster = [], self = null, anyPerson, reg = null, raf = 0, closed = false, seenAt = 0;
  let flow = null, gray = null, seq = -1, shift = { x: 0, y: 0 }, gain = null, blown = 0, flowMs = 0, picture = null, followedAt = 0, jolted = false, workSeq = -1, pictureSeq = -1, thrifty = false, skipped = 0, pan = { dx: 0, dy: 0 };
  const bodies = outline ? createBodies() : null;
  const outlines = new Map(); // track.id -> { maker, seq }
  const listeners = new Set();
  const isolated = () => anyPerson ?? roster.length === 2;

  // 옷 부위를 12×12 로 줄여 읽습니다. 어두운 곳의 잡음이 색으로 잡히지 않습니다.
  const grab = (r) => {
    if (r.w < 3 || r.h < 3) return null;
    cg.drawImage(work, r.x, r.y, r.w, r.h, 0, 0, 12, 12);
    return cg.getImageData(0, 0, 12, 12).data;
  };
  function sample(box) {
    const rg = P.regions(box, work.width, work.height);
    const up = grab(rg.upper);
    if (!up) return null;
    const lows = rg.lower && rg.lower.map(grab).filter(Boolean);
    const low = lows && lows.length ? lows : null;
    const cu = P.meanColor(up), cl = P.meanColor(low ? low[0] : up); // 보여 줄 색은 보정하지 않습니다
    const lit = (k) => {
      if (!gain) return P.makeDescriptor(up, low);
      const g = gain.map((v) => v * k), turn = (p) => P.applyGain(new Uint8ClampedArray(p), g);
      return P.makeDescriptor(turn(up), low && low.map(turn));
    };
    const d = gain && blown > P.BACKLIT ? P.bestLift(lit, roster.filter((p) => p.d && p.slot !== self).map((p) => p.d)) : lit(1);
    return { d, cu, cl };
  }
  const stalled = () => !camera.fake && camera.frameAt > 0 && performance.now() - camera.frameAt > STALL_MS;
  function resize(w, h) {
    const k = 800 / Math.max(w, h), W = Math.round(w * k), H = Math.round(h * k);
    if (work.width === W && work.height === H) return;
    work.width = W; work.height = H;
    const f = FLOW_SIDE / Math.max(W, H), a = Math.round(W * f / 4) * 4, b = Math.round(H * f / 4) * 4;
    small.width = a; small.height = b;
    flow = createFlow(a, b); gray = new Uint8Array(a * b); gain = null;
    tracker.size(W, H);
  }
  // 새 장면마다: 카메라와 사람이 움직인 만큼 상자를 옮깁니다. 그래서 상자는 늘 화면에 보이는 그 장면의 자리입니다.
  function follow(now) {
    const { w, h } = camera.size();
    if (!w || !h) return;
    resize(w, h);
    // 카메라 그림은 여기서 한 번만 꺼냅니다. 움직임·검출·화면이 저마다 꺼내면 그 사이 다음 장면으로 넘어가 서로 어긋납니다.
    const s = Math.min(1, 1280 / Math.max(w, h)), W = Math.round(w * s), H = Math.round(h * s);
    if (full.width !== W || full.height !== H) { full.width = W; full.height = H; }
    fg.drawImage(camera.el, 0, 0, W, H);
    if (followedAt && now - followedAt > 170) { flow.reset(); tracker.jolt(); jolted = busy; skipped = 0; }
    followedAt = now;
    // 느리거나 뜨거워진 폰: 한 장면 걸러 재고, 사이 장면은 속도로 옮깁니다. 카메라 그림은 매번 그립니다.
    thrifty = now - startedAt > FULL_RATE_MS || flowMs > (thrifty ? 5 : 8);
    if (thrifty && !skipped && flow.ready && !due(now)) { skipped = 1; tracker.glide(pan); shift.x += pan.dx; shift.y += pan.dy; return; }
    const t0 = performance.now(), a = small.width, b = small.height, kx = work.width / a, ky = work.height / b;
    // 그림을 GPU 에서 되읽는 것이 가장 비쌉니다. 검출할 장면이면 검출용 그림을 먼저 읽고 거기서 줄여 한 번만 읽습니다.
    if (due(now)) { wg.drawImage(full, 0, 0, work.width, work.height); workSeq = seq; sg.drawImage(work, 0, 0, a, b); } else {
      // 네 배를 한 번에 줄이면 점이 깜빡여(계단) 움직임이 틀어집니다. 두 번에 나눠 줄인 뒤 작은 것만 읽습니다.
      if (mid.width !== a * 2 || mid.height !== b * 2) { mid.width = a * 2; mid.height = b * 2; tiny.width = a; tiny.height = b; }
      mg.drawImage(full, 0, 0, a * 2, b * 2);
      tg.drawImage(mid, 0, 0, a, b);
      sg.drawImage(tiny, 0, 0);
    }
    const px = sg.getImageData(0, 0, a, b).data;
    picture = { data: px, w: a, h: b }; pictureSeq = seq;
    const g = P.lightGain(px, 4 * 61);
    const b0 = P.blownOut(px, 4 * 61);
    blown = gain ? blown + (b0 - blown) * 0.12 : b0;
    gain = gain ? gain.map((v, i) => v + (g[i] - v) * 0.12) : g;
    flow.push(toGray(px, gray));
    if (!flow.ready) return;
    const lower = (o) => ({ x: o.x / kx, y: o.y / ky, w: o.w / kx, h: o.h / ky });
    const cam = flow.camera(tracker.all.map((tr) => lower(tr.box)));
    const span = skipped + 1;
    shift.x += cam.dx * kx - pan.dx * skipped; shift.y += cam.dy * ky - pan.dy * skipped;
    pan = { dx: cam.dx * kx / span, dy: cam.dy * ky / span }; skipped = 0;
    tracker.advance(now, { dx: cam.dx * kx, dy: cam.dy * ky }, (box, full, guess, front) => {
      const m = flow.motion(lower(box), full / ky, { dx: guess.dx / kx, dy: guess.dy / ky }, front.map(lower), cam);
      return m && { dx: m.dx * kx, dy: m.dy * ky, s: m.s, q: m.q, cx: m.cx * kx, cy: m.cy * ky };
    }, span);
    flowMs += (performance.now() - t0 - flowMs) * 0.05;
  }
  function silhouette(tr) {
    if (!picture) return null;
    if (bodies) { const now = performance.now(); bodies.want(tr, now); const b = bodies.get(tr, now); if (b) return { ...b, seq }; }
    let o = outlines.get(tr.id);
    if (!o) {
      for (const id of outlines.keys()) if (!tracker.all.some((t) => t.id === id)) outlines.delete(id);
      outlines.set(tr.id, o = { maker: createSilhouette(), seq: -1 });
    }
    const kx = picture.w / work.width, ky = picture.h / work.height, lower = (b) => ({ x: b.x * kx, y: b.y * ky, w: b.w * kx, h: b.h * ky, tall: (b.tall || b.h) * ky });
    if (o.seq !== pictureSeq) {
      o.seq = pictureSeq;
      // 옷 색이 몰린 쪽으로 상자를 조금씩 당깁니다. 옆으로 걷는 사람에게도 효과가 몸 가운데에 붙어 있습니다.
      const lean = o.maker.update(picture, lower(tr.box), tracker.inFront(tr).map((t) => lower(t.box)), tracker.alone(tr)) / kx;
      tr.box.x += lean;
    }
    return { data: o.maker.data, w: o.maker.w, h: o.maker.h, rect: o.maker.rect(tr.box), seq };
  }
  const due = (now) => Boolean(detector) && !busy && !closed && now - lastAt >= (now - startedAt > FULL_RATE_MS ? DETECT_GAP_MS * 2 : DETECT_GAP_MS);
  async function step(now) {
    if (!due(now) || document.hidden || stalled() || !flow) return;
    busy = true; lastAt = now;
    if (workSeq !== seq) wg.drawImage(full, 0, 0, work.width, work.height);
    const at = tracker.snapshot();
    try {
      const res = await detector.detect(work);
      ms += (res.ms - ms) * 0.2; count++;
      if (!closed) {
        seenAt = performance.now();
        // 멈칫하기 전에 찍은 장면의 결과로는 자리를 맞추지 않습니다.
        if (jolted) jolted = false; else tracker.observe(res.boxes, at, sample, seenAt);
        if (reg) collect(seenAt);
      }
    } catch (e) { console.warn('[ar-person] detect', e.message); }
    busy = false;
  }
  function loop(now) {
    camera.draw(now);
    if (camera.seq !== seq && !document.hidden) { seq = camera.seq; follow(now); bodies?.ask(full, full.width / (work.width || 1), tracker.all, (a, b) => tracker.inFront(a).includes(b), now, thrifty ? 150 : 90); }
    step(now);
    // 멈춘 그림 속 사람을 계속 겨누지 않게 합니다.
    if (tracker.all.length && (stalled() || performance.now() - seenAt > STALL_MS)) { tracker.clear(); bodies?.clear(); }
    if (now - fpsAt > 1000) { fps = count * 1000 / (now - fpsAt); count = 0; fpsAt = now; }
    if (reg) progress(now);
    for (const fn of listeners) fn(now);
    if (!closed) raf = requestAnimationFrame(loop);
  }

  // ---------- 옷 등록 ----------
  // 화면 가운데 가까이에 크게 보이는 사람
  function mainTrack() {
    let best = null, score = 0;
    for (const tr of tracker.tracks) {
      if (!tr.d || tr.box.h <= work.height * 0.3) continue;
      const v = tr.box.w * tr.box.h * (1 - Math.abs(tr.box.x + tr.box.w / 2 - work.width / 2) / work.width);
      if (v > score) { best = tr; score = v; }
    }
    return best;
  }
  function collect(now) {
    if (now < reg.from) return;
    // 방금 검출한 그 장면에서 읽은 옷 색을 씁니다. 지금 상자로 읽으면 검출하는 동안 움직인 만큼 배경이 섞입니다.
    const tr = mainTrack(), seen = tr && tr.sightAt === now ? tr.sight : null;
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
    start() { startedAt = performance.now(); bodies?.start(); if (!raf && !closed) raf = requestAnimationFrame(loop); },
    onFrame(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    // 명단: [{ slot, d, ...아무 값 }]. self: 내 slot. anyPerson 을 생략하면 명단이 2명일 때 켜집니다.
    setRoster(list, opts = {}) { roster = list; if ('self' in opts) self = opts.self; anyPerson = opts.anyPerson; tracker.setRoster(list, { self, anyPerson: isolated() }); },
    // seconds 뒤부터 모아 { d, cu, cl } 을 돌려줍니다. 취소·시간 초과면 null.
    register({ seconds = 4, timeoutMs = 15000, onState = () => {} } = {}) {
      finish(null);
      return new Promise((done) => { reg = { from: performance.now() + seconds * 1000, frames: [], timeout: timeoutMs, onState, done }; });
    },
    cancelRegister: () => finish(null),
    registrationTarget: () => (reg ? mainTrack() : null),
    // 지금 조준점(화면 가운데)의 사람. pad: 상자 폭에 대한 여유 비율. 아무도 없으면 null.
    // hold: 이미 겨누던 사람(track.id). 조준점이 상자 밖으로 조금(holdPad) 벗어나도 놓지 않습니다. only: 그 사람만 봅니다.
    aim({ pad = 0, hold = null, holdPad = 0.16, only = false } = {}) {
      if (!work.width) return null;
      const look = (list, p) => P.aimAt(list, work.width, work.height, { pad: p, roster, self, anyPerson: isolated() });
      let hit = only ? null : look(tracker.tracks, pad);
      if (!hit && hold != null) { const tr = tracker.tracks.find((t) => t.id === hold); if (tr) hit = look([tr], Math.max(pad, holdPad)); }
      // 한 장면이 아니라 여러 번 보고 정한 답을 씁니다.
      return hit && { ...hit, slot: hit.track.slot ?? null, confidence: hit.track.confidence, why: hit.track.why };
    },
    get tracks() { return tracker.tracks; },
    // 카메라가 돈 만큼을 더해 온 값(검출 좌표). 허공에 남는 효과를 실제 장소에 붙여 둘 때 씁니다.
    get shift() { return shift; },
    // 카메라 장면 번호와 지금 장면의 작은 사본(긴 변 320, RGBA). 빛을 재는 데 씁니다. 폰 밖으로 보내지 마세요.
    get seq() { return seq; },
    get picture() { return picture; },
    // 사람의 부드러운 윤곽 { data(0~255), w, h, rect(검출 좌표) }. 장면마다 한 번만 계산합니다.
    silhouette,
    // 카메라 그림이 2초 넘게 멈췄는지. true 면 openCamera 를 다시 부르세요.
    get cameraStalled() { return stalled(); },
    get frame() { return { w: work.width, h: work.height }; },
    // 검출 좌표 상자를 화면(viewW×viewH, object-fit: cover) 좌표로
    toScreen(b, viewW, viewH) {
      const s = Math.max(viewW / (work.width || viewW), viewH / (work.height || viewH));
      const x = (viewW - work.width * s) / 2 + b.x * s, w = b.w * s;
      return { x: camera.mirrored ? viewW - x - w : x, y: (viewH - work.height * s) / 2 + b.y * s, w, h: b.h * s };
    },
    get info() { return { fps: +fps.toFixed(1), ms: Math.round(ms), where: detector && detector.where, delegate: detector && detector.delegate, flowMs: +flowMs.toFixed(1), thrifty, ...(bodies && { body: bodies.info }), work: [work.width, work.height] }; },
    stop() { closed = true; cancelAnimationFrame(raf); raf = 0; finish(null); camera.stop(); if (detector) detector.close(); detector = null; bodies?.stop(); tracker.clear(); }
  };
}
