// 보고 있는 사람의 진짜 몸 모양을 1초에 10번쯤 찾아 추적 상자에 붙여 둡니다. 못 쓰는 폰은 silhouette.mjs 의 어림 윤곽이 대신합니다.
import { BW, BH, WIDE, TOP, TALL, bodyRect } from './body.mjs';
const N = 256, KEEP_MS = 420;

export function createBodies() {
  const bodies = new Map(), wanted = new Map(); // track.id -> { data, at, dx } · { tr, at }
  const crop = document.createElement('canvas'), g = crop.getContext('2d', { alpha: false });
  crop.width = crop.height = N;
  let worker = null, state = 'off', busy = 0, id = 0, askedAt = 0, sent = null, ms = 0;
  function fail(why) { if (state === 'failed') return; console.warn('[ar-person] body', why); state = 'failed'; worker?.terminate(); worker = null; }
  function start() {
    if (state !== 'off') return;
    state = 'loading';
    try { worker = new Worker(new URL('./body-worker.js', import.meta.url), { type: 'module' }); } catch (e) { fail(e.message); return; }
    const timer = setTimeout(() => state === 'loading' && fail('timeout'), 40000);
    worker.onerror = (e) => fail(e.message || 'worker');
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'ready') { clearTimeout(timer); state = 'ready'; return; }
      if (m.type === 'error') { if (m.id === undefined) fail(m.message); if (m.id === busy) busy = 0; return; }
      if (m.id !== busy) return;
      busy = 0; ms += (m.ms - ms) * 0.2;
      if (m.area < 0.45) return; // 몸통 자리가 반도 안 차면 못 찾은 것
      const tr = sent, now = performance.now(), had = bodies.get(tr.id);
      let data = m.data;
      if (had && now - had.at < 300) { data = had.data; for (let i = 0; i < data.length; i++) data[i] += (m.data[i] - data[i]) * 0.7; } // 가장자리가 깜빡이지 않게
      bodies.set(tr.id, { data, at: now });
      // 상자를 몸통 가운데로 조금씩 당깁니다. 효과가 몸 옆에 붙지 않게 합니다.
      const t = tr.box.tall || tr.box.h;
      if (Math.abs(m.off) > 0.012) tr.box.x += Math.max(-0.05, Math.min(0.05, m.off)) * 0.5 * t;
    };
    worker.postMessage({ type: 'init' });
  }
  // el: 지금 장면(상자와 같은 순간), k: 검출 좌표 → 그림 배율
  function ask(el, k, tracks, isFront, now, gap) {
    if (state !== 'ready' || !wanted.size) return;
    if (busy && now - askedAt < 2500) return;
    if (now - askedAt < gap) return;
    let tr = null, oldest = -1;
    for (const [n, q] of wanted) {
      if (now - q.at > 120) { wanted.delete(n); continue; }
      const b = bodies.get(n), age = b ? now - b.at : 5000;
      if (age > oldest) { oldest = age; tr = q.tr; }
    }
    if (!tr) return;
    const b = tr.box, t = b.tall || b.h, s = t * TALL, x = b.x + b.w / 2 - s / 2, y = b.y + t * TOP;
    const rel = (o) => ({ x: (o.x - x) / s, y: (o.y - y) / s, w: o.w / s, h: o.h / s, tall: (o.tall || o.h) / s });
    g.fillStyle = '#777'; g.fillRect(0, 0, N, N);
    g.drawImage(el, x * k, y * k, s * k, s * k, 0, 0, N, N);
    const others = tracks.filter((o) => o !== tr && !o.hidden).map((o) => ({ ...rel(o.box), front: isFront(tr, o) })).filter((o) => o.x < 1 && o.x + o.w > 0 && o.y < 1 && o.y + o.h > 0);
    const mine = busy = ++id; askedAt = now; sent = tr;
    createImageBitmap(crop).then((image) => { if (worker && busy === mine) worker.postMessage({ type: 'frame', id: mine, image, box: rel(b), others }, [image]); else image.close(); }).catch(() => { if (busy === mine) busy = 0; });
  }
  return {
    start, ask,
    want(tr, now) { wanted.set(tr.id, { tr, at: now }); },
    // 최근에 찾은 모양. 없거나 오래됐으면 null
    get(tr, now) { const b = bodies.get(tr.id); return b && now - b.at < KEEP_MS ? { data: b.data, w: BW, h: BH, wide: WIDE, rect: bodyRect(tr.box), sharp: true } : null; },
    prune(ids, now) { for (const [n, b] of bodies) if (!ids.has(n) || now - b.at > 1500) bodies.delete(n); },
    clear() { bodies.clear(); wanted.clear(); busy = 0; },
    get info() { return { state, ms: Math.round(ms) }; },
    stop() { worker?.terminate(); worker = null; state = 'failed'; bodies.clear(); wanted.clear(); }
  };
}
