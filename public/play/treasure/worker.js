// 특징점 뽑기·맞추기를 화면 밖에서 합니다. 사진은 어디에도 보내지 않습니다.
import { toGray, extract, locate, apply, spotScore, packKey, unpackKey } from '/treasure/vision.mjs';
import { anchorG, heightVotes, voteHeight, votedHeight } from '/treasure/pose.mjs';

const anchors = new Map(); // id -> [{ f, G, h }]
let cap = []; // 숨기는 중에 모으는 키프레임 { f, G, H, from, live }
let votes = heightVotes(), high = 0; // 물건 면과 넓은 평면의 높이 차이(상자·책상 모서리)
let rr = 0; // 돌아가며 확인할 위치
let lock = null; // { id, k } 지난번에 맞은 키프레임

const pose = (k, H, live) => anchorG(k.f, live, H, k.G, k.h);
function settle() { // 높이 차이를 알게 되면 먼저 담은 키프레임의 물건 자리도 다시 맞춥니다
  high = votedHeight(votes);
  for (const k of cap) { k.h = high; if (k.H) k.G = pose({ ...cap[k.from], h: high }, k.H, k.live); }
}
function shift(H, w, h) { // 두 시야가 얼마나 다른지(0 = 같음)
  const pts = [[0.2, 0.2], [0.8, 0.2], [0.8, 0.8], [0.2, 0.8]].map(([x, y]) => [x * w, y * h]);
  const q = pts.map(([x, y]) => apply(H, x, y));
  const move = q.reduce((a, p, i) => a + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0) / 4 / w;
  const zoom = Math.hypot(q[2][0] - q[0][0], q[2][1] - q[0][1]) / Math.hypot(pts[2][0] - pts[0][0], pts[2][1] - pts[0][1]);
  return move + Math.abs(Math.log(zoom || 1));
}
function bestOf(keys, live, order, budget) {
  let best = null, raw = 0, m = 0, used = 0;
  for (const i of order) {
    if (used >= budget) break;
    used++;
    const r = locate(keys[i].f, live);
    raw = Math.max(raw, r.raw);
    m = Math.max(m, r.m);
    if (r.ok && (!best || r.inliers > best.inliers)) { best = { k: i, inliers: r.inliers, H: r.H }; if (r.inliers > 40) break; }
  }
  return { best, raw, m, used };
}

onmessage = ({ data: m }) => {
  if (m.type === 'load') {
    const keys = m.keys.map((k) => { const u = unpackKey(k); return u && { f: u, G: u.G, h: u.z }; }).filter(Boolean);
    if (keys.length) anchors.set(m.id, keys);
    return;
  }
  if (m.type === 'clear') { anchors.clear(); lock = null; return; }
  if (m.type === 'begin') { // 첫 키프레임: 놓은 순간
    const f = extract(toGray(m.rgba, m.w, m.h), 320);
    cap = [{ f, G: m.G, h: 0 }];
    votes = heightVotes(); high = 0;
    postMessage({ type: 'begin', score: spotScore(f, m.u, m.v), count: 1 });
    return;
  }
  if (m.type === 'export') { settle(); postMessage({ type: 'export', keys: cap.slice(0, m.max).map((k) => packKey(k.f.n > m.features ? { ...k.f, n: m.features } : k.f, k.G, k.h)) }); return; }
  if (m.type === 'sweep') {
    const live = extract(toGray(m.rgba, m.w, m.h), 500);
    let best = null, near = Infinity;
    for (let i = cap.length - 1; i >= 0; i--) {
      const r = locate(cap[i].f, live);
      if (!r.ok) continue;
      near = Math.min(near, shift(r.H, m.w, m.h));
      if (!best || r.inliers > best.inliers) best = { ...r, i };
    }
    let added = false;
    if (best) voteHeight(votes, cap[best.i].f, live, best.H, cap[best.i].G);
    if (best && best.inliers >= 24 && near > 0.13 && cap.length < m.max) {
      const f = extract(toGray(m.rgba, m.w, m.h), 320);
      cap.push({ f, G: null, H: best.H, from: best.i, live, h: 0 });
      settle();
      added = true;
    }
    postMessage({ type: 'sweep', seq: m.seq, ok: Boolean(best), G: best ? pose(cap[best.i], best.H, live) : null, inliers: best ? best.inliers : 0, count: cap.length, added });
    return;
  }
  if (m.type === 'find') {
    const t0 = performance.now();
    const live = extract(toGray(m.rgba, m.w, m.h), 500);
    const results = [];
    const want = m.ids.filter((id) => anchors.has(id));
    let budget = 10;
    // 지난번에 맞은 것부터
    if (lock && want.includes(lock.id)) {
      const keys = anchors.get(lock.id);
      const order = [lock.k, ...keys.map((_, i) => i).filter((i) => i !== lock.k)];
      const r = bestOf(keys, live, order, 3);
      budget -= r.used;
      results.push({ id: lock.id, raw: r.raw, m: r.m, ok: Boolean(r.best), G: r.best ? pose(keys[r.best.k], r.best.H, live) : null, inliers: r.best?.inliers || 0 });
      if (r.best) lock.k = r.best.k; else lock = null;
    }
    // 나머지는 (물건, 키프레임) 을 돌아가며
    const flat = [];
    for (const id of want) if (!results.some((r) => r.id === id && r.ok)) anchors.get(id).forEach((_, k) => flat.push([id, k]));
    const got = new Map(results.map((r) => [r.id, r]));
    for (let n = 0; n < Math.min(budget, flat.length); n++) {
      const [id, k] = flat[(rr + n) % flat.length];
      const key = anchors.get(id)[k];
      const r = locate(key.f, live);
      let e = got.get(id);
      if (!e) got.set(id, (e = { id, raw: 0, m: 0, ok: false, G: null, inliers: 0 }));
      e.raw = Math.max(e.raw, r.raw);
      e.m = Math.max(e.m, r.m);
      if (r.ok && r.inliers > e.inliers) { Object.assign(e, { ok: true, G: pose(key, r.H, live), inliers: r.inliers }); if (!lock || r.inliers > 25) lock = { id, k }; }
    }
    rr += Math.max(1, budget);
    postMessage({ type: 'find', seq: m.seq, results: [...got.values()], features: live.n, ms: performance.now() - t0 });
  }
};
