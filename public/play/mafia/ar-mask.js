// 몸 모양 가림판 관리: 필요한 사람만 번갈아 워커에 맡기고, 결과를 그 사람 상자에 붙여 둡니다.
// 추적 상자는 팔을 뺀 몸통 폭이라, 모양은 상자보다 넓게 찾고 옆 사람 쪽은 두 사람 사이에서 자릅니다.
// 모양 찾기가 안 되는 폰은 상자로 만든 부드러운 사람 모양을 씁니다(기능은 같습니다).
const N = 256, M = 192, KEEP_MS = 1400;

// 상자만으로 만든 대략의 상반신 모양
function softShape() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  for (let i = 0; i < 9; i++) { // 여러 겹으로 겹쳐 가장자리를 흐리게
    const k = 1 + (8 - i) * 0.018;
    g.globalAlpha = 0.24; g.fillStyle = '#fff';
    g.beginPath(); g.ellipse(64, 22, 17 * k, 21 * k, 0, 0, 7); g.fill();
    g.beginPath(); g.moveTo(64 - 12 * k, 34); g.bezierCurveTo(64 - 46 * k, 42, 64 - 54 * k, 60, 64 - 56 * k, 128); g.lineTo(64 + 56 * k, 128); g.bezierCurveTo(64 + 54 * k, 60, 64 + 46 * k, 42, 64 + 12 * k, 34); g.fill();
  }
  return c;
}

// 높이마다 몸 끝이 얼마나 다른지(몸통 폭에 대한 평균)
function unlike(a, b) {
  let sum = 0, n = 0;
  a.forEach((r, i) => { const q = b[i]; if (!r && !q) return; n++; sum += r && q ? Math.min(1, (Math.abs(r[0] - q[0]) + Math.abs(r[1] - q[1])) / 2) : 0.5; });
  return n ? sum / n : 0;
}

export function createMasks() {
  const masks = new Map(); // 추적 번호 -> { c, at, rows, rel, good }
  const crop = document.createElement('canvas'), cg = crop.getContext('2d');
  crop.width = crop.height = N;
  let worker = null, state = 'off', busy = false, id = 0, asked = 0, waiting = null, soft = null, ms = 0;
  function start() {
    if (state !== 'off') return;
    state = 'loading';
    const fail = (why) => { if (state === 'failed') return; console.warn('[mafia-ar] mask', why); state = 'failed'; if (worker) worker.terminate(); worker = null; busy = false; };
    try { worker = new Worker(new URL('./ar-mask-worker.js', import.meta.url), { type: 'module' }); } catch (e) { fail(e.message); return; }
    const timer = setTimeout(() => state === 'loading' && fail('timeout'), 30000);
    worker.onerror = (e) => fail(e.message || 'worker');
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'ready') { clearTimeout(timer); state = 'ready'; return; }
      if (m.type === 'error') { if (m.id === undefined) fail(m.message); busy = false; return; }
      busy = false; ms += (m.ms - ms) * 0.2;
      if (m.type !== 'mask' || !waiting || waiting.id !== m.id) return;
      // 사람 상자의 15%도 안 차면 못 찾은 것으로 봅니다
      if (m.area < 0.15) return;
      const w = waiting, img = new ImageData(new Uint8ClampedArray(m.pixels), M, M);
      let k = masks.get(w.track);
      if (!k) { const c = document.createElement('canvas'), n = document.createElement('canvas'); c.width = c.height = n.width = n.height = M; k = { c, n, at: 0, rows: null, rel: w.rel }; masks.set(w.track, k); }
      // 밝은 창이나 벽이 한 장면 섞여 들어온 모양은 건너뜁니다. 두 번 이어지면 정말 자세가 바뀐 것입니다.
      if (k.rows && performance.now() - k.at < 500 && !k.odd && unlike(k.rows, m.rows) > 0.22) { k.odd = true; return; }
      k.odd = false;
      k.n.getContext('2d').putImageData(img, 0, 0);
      const g = k.c.getContext('2d');
      const fresh = performance.now() - k.at > 500;
      // 새 모양을 섞어 가장자리가 깜빡이지 않게
      if (fresh) g.clearRect(0, 0, M, M); else { g.globalCompositeOperation = 'destination-out'; g.globalAlpha = 0.62; g.fillStyle = '#000'; g.fillRect(0, 0, M, M); g.globalCompositeOperation = 'lighter'; }
      g.globalAlpha = fresh ? 1 : 0.62; g.drawImage(k.n, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      k.at = performance.now(); k.rows = m.rows; k.rel = w.rel;
    };
    worker.postMessage({ type: 'init' });
  }
  return {
    start,
    get info() { return { state, ms: Math.round(ms) }; },
    get ready() { return state === 'ready'; },
    // 폰을 홱 돌리면 앞서 찾은 모양은 버립니다(앞사람 모양이 옆 사람 위에 남지 않게).
    drop() { masks.clear(); waiting = null; },
    // 보고 싶은 사람들(앞이 더 중요). el: 카메라 그림, sx·sy: 검출 좌표 → 카메라 그림 배율
    want(tracks, el, sx, sy, now, all = [], gap = 100) {
      for (const [t, k] of masks) if (now - k.at > KEEP_MS) masks.delete(t);
      if (state !== 'ready' || busy || now - asked < gap || !tracks.length) return;
      const age = (t) => (masks.has(t.id) ? now - masks.get(t.id).at : 1e6);
      const t = tracks.slice().sort((a, b) => age(b) - age(a))[0];
      const b = t.box, s = Math.max(b.w * 2.3, b.h * 1.22), x = b.x + b.w / 2 - s / 2, y = b.y + b.h / 2 - s / 2 - b.h * 0.03;
      const rel = (o) => ({ x: (o.x - x) / s, y: (o.y - y) / s, w: o.w / s, h: o.h / s });
      cg.fillStyle = '#777'; cg.fillRect(0, 0, N, N);
      cg.drawImage(el, x * sx, y * sy, s * sx, s * sy, 0, 0, N, N);
      busy = true; asked = now;
      const mine = ++id, others = all.filter((o) => o !== t).map((o) => rel(o.box)).filter((o) => o.x < 1 && o.x + o.w > 0 && o.y < 1 && o.y + o.h > 0);
      waiting = { id: mine, track: t.id, rel: { x: (x - b.x) / b.w, y: (y - b.y) / b.h, w: s / b.w, h: s / b.h } };
      createImageBitmap(crop).then((image) => { if (worker) worker.postMessage({ type: 'frame', id: mine, image, box: rel(b), others }, [image]); else image.close(); }).catch(() => { busy = false; });
      setTimeout(() => { if (busy && waiting && waiting.id === mine) busy = false; }, 3000);
    },
    // 이 사람의 모양. rel: 그림이 놓일 자리(사람 상자에 대한 비율), rows: 높이마다 몸의 좌우 끝
    get(t) {
      const k = masks.get(t.id);
      if (k) return { c: k.c, rel: k.rel, rows: k.rows, sharp: true };
      if (!soft) soft = softShape();
      return { c: soft, rel: { x: 0, y: 0, w: 1, h: 1 }, rows: null, sharp: false };
    },
    stop() { if (worker) worker.terminate(); worker = null; state = 'off'; busy = false; masks.clear(); }
  };
}
